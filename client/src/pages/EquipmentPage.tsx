import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useLanguage } from '../contexts/LanguageContext'
import { i18n } from '../data/i18n'
import { useEquipment, useEquipmentRentals } from '../hooks/useEquipment'
import { useLessons } from '../hooks/useLessons'
import { useInstructors } from '../hooks/useInstructors'
import { useTable } from '../hooks/useSupabase'
import { getLessonClientRate, getInstructorRate } from '../components/accounting/utils'
import type {
  Equipment, EquipmentRental, EquipmentCategory, EquipmentCondition, Lesson, RentalSlot,
  Instructor, PriceItem, LessonRateOverride, EquipmentPricingDefaults, Expense, ExpenseCategory, Lang,
} from '../types/database'
import { todayISO } from '../utils/dates'
import { useTrackTab } from '../hooks/useTrackTab'
import Modal from '../components/common/Modal'
import { notifyError, notifyInfo } from '../lib/notify'

// ─── Helpers ──────────────────────────────────────────────────────────────────

// No duration is recorded on a rental (just a slot) — hours are an estimate.
const RENTAL_SLOT_HOURS: Record<RentalSlot, number> = { morning: 3, afternoon: 3, full_day: 6 }

// A lesson doesn't bill gear separately, so its "equipment value" is a share of
// what's left once the instructor is paid — split kite / board / everything else
// we don't track a fiche for (bar, helmet, harness, vest, radio). Tunable from
// the CA tab (equipment_pricing_defaults); these are only the pre-migration /
// not-yet-saved fallback, matching what gui validated in the mockup.
const DEFAULT_EQUIPMENT_SHARE  = 0.35  // of the lesson's margin (client price − instructor pay)
const DEFAULT_OTHER_GEAR_SHARE = 0.30  // of that share, reserved for untracked accessories
const DEFAULT_KITE_BOARD_RATIO = 2     // kite weighs ~2× a board in the split

// A lesson only carries two gear slots (kite_id, board_id) — surfboard/foilboard
// piggyback on the board slot, but a bar has no slot at all: it stays out of the
// per-lesson revenue estimate entirely (decision gui, 2026-09-07 — see
// migration 2026-09-07_equipment_category_bar.sql).
// Category 'wing' = the sails only (since 2026-12-04: the wing board went to
// foilboard, the paddles to paddle). A kite or a wing is the kite slot, every
// board — paddles included — is the board slot. Checked on PROD before the move:
// no sail had ever been put in board_id, nor a board in kite_id.
type GearSlot = 'kite_id' | 'board_id'
const slotsFor = (eq: Equipment): GearSlot[] =>
  eq.category === 'kite' || eq.category === 'wing' ? ['kite_id'] : ['board_id']

// Group lessons can carry one pair of gear PER RIDER (rider_gear). Without any,
// the lesson's own kite_id/board_id apply, exactly as before.
function lessonsFor(eq: Equipment, lessons: Lesson[]): Lesson[] {
  if (eq.category === 'bar') return []
  const slots = slotsFor(eq)
  return lessons.filter(l => l.rider_gear?.length
    ? l.rider_gear.some(g => slots.some(s => g[s] === eq.id))
    : slots.some(s => l[s] === eq.id))
}

/** How many riders of this lesson used this piece, and how many riders share the
 *  lesson's margin. A lesson with no per-rider rows is 1 of 1, as before. */
function riderShare(eq: Equipment, lesson: Lesson): { kiteUsed: number; boardUsed: number; riders: number } {
  const count = (slot: GearSlot) => !slotsFor(eq).includes(slot) ? 0
    : lesson.rider_gear?.length ? lesson.rider_gear.filter(g => g[slot] === eq.id).length
    : lesson[slot] === eq.id ? 1 : 0
  return {
    kiteUsed: count('kite_id'),
    boardUsed: count('board_id'),
    riders: lesson.rider_gear?.length ? Math.max(1, lesson.participant_ids.length) : 1,
  }
}

/** A Full carries two pieces of gear: the kite (equipment_id) and the board. */
const usesGear = (r: EquipmentRental, eq: Equipment) => r.equipment_id === eq.id || r.board_equipment_id === eq.id

function getUseCount(eq: Equipment, rentals: EquipmentRental[], lessons: Lesson[]): number {
  return rentals.filter(r => usesGear(r, eq)).length + lessonsFor(eq, lessons).length
}

function getUseHours(eq: Equipment, rentals: EquipmentRental[], lessons: Lesson[]): number {
  const rentalHours = rentals.filter(r => usesGear(r, eq)).reduce((sum, r) => sum + RENTAL_SLOT_HOURS[r.slot], 0)
  const lessonHours = lessonsFor(eq, lessons).reduce((sum, l) => sum + l.duration_hours, 0)
  return rentalHours + lessonHours
}

interface EquipmentPricingModel {
  equipmentShare: number
  otherGearShare: number
  kiteBoardRatio: number
}

/** €/h attributed to the kite and to the board (or surf/foilboard — same slot as
 *  board in the lesson form) for one lesson, from its real client price and real
 *  instructor pay. */
function lessonEquipmentRates(
  lesson: Lesson, instructors: Instructor[], priceItems: PriceItem[], overrides: LessonRateOverride[],
  model: EquipmentPricingModel
): { kite: number; board: number } {
  const instructor = instructors.find(i => i.id === lesson.instructor_id)
  if (!instructor) return { kite: 0, board: 0 }
  const margin = Math.max(0, getLessonClientRate(lesson, priceItems) - getInstructorRate(lesson, instructor, overrides))
  const kiteBoardPool = margin * model.equipmentShare * (1 - model.otherGearShare)
  return {
    kite:  kiteBoardPool * model.kiteBoardRatio / (model.kiteBoardRatio + 1),
    board: kiteBoardPool / (model.kiteBoardRatio + 1),
  }
}

/** What a piece of gear earned from one rental. A Full pays two pieces: its price
 *  is split between kite and board in the proportion of their own half-day rates,
 *  so neither is credited the whole. Without a board (or without both rates) the
 *  rental credits `equipment_id` alone, as it always did. */
function rentalShare(eq: Equipment, r: EquipmentRental, priceItems: PriceItem[]): number {
  if (!usesGear(r, eq)) return 0
  if (!r.board_equipment_id) return r.equipment_id === eq.id ? r.price : 0
  const rate = (t: 'rental_kite' | 'rental_board') => priceItems.find(p => p.billable_type === t)?.price ?? 0
  const kite = rate('rental_kite'), board = rate('rental_board')
  if (kite + board === 0) return r.equipment_id === eq.id ? r.price : 0
  return (r.equipment_id === eq.id ? kite : 0) * r.price / (kite + board)
    + (r.board_equipment_id === eq.id ? board : 0) * r.price / (kite + board)
}

/** Real rental revenue + estimated lesson-attributed value for one piece of gear. */
function getEquipmentRevenue(
  eq: Equipment, rentals: EquipmentRental[], lessons: Lesson[],
  instructors: Instructor[], priceItems: PriceItem[], overrides: LessonRateOverride[],
  model: EquipmentPricingModel
): { real: number; est: number; total: number; hours: number; perHour: number } {
  const real = rentals.reduce((sum, r) => sum + rentalShare(eq, r, priceItems), 0)
  const est = lessonsFor(eq, lessons).reduce((sum, l) => {
    const rates = lessonEquipmentRates(l, instructors, priceItems, overrides, model)
    // With gear per rider the lesson's margin is split between its riders, so a
    // group of three does not credit each kite with the whole lesson.
    // The kite share goes to what sat in the kite slot, the board share to the board slot.
    const { kiteUsed, boardUsed, riders } = riderShare(eq, l)
    return sum + (rates.kite * kiteUsed + rates.board * boardUsed) * l.duration_hours / riders
  }, 0)
  const hours = getUseHours(eq, rentals, lessons)
  return { real, est, total: real + est, hours, perHour: hours > 0 ? (real + est) / hours : 0 }
}

function getRecentUsage(eq: Equipment, rentals: EquipmentRental[], lessons: Lesson[]): Array<{ date: string; type: 'rental' | 'lesson'; hours: number }> {
  const rentalEvents = rentals
    .filter(r => usesGear(r, eq))
    .map(r => ({ date: r.date, type: 'rental' as const, hours: RENTAL_SLOT_HOURS[r.slot] }))
  const lessonEvents = lessonsFor(eq, lessons)
    .map(l => ({ date: l.date, type: 'lesson' as const, hours: l.duration_hours }))
  return [...rentalEvents, ...lessonEvents]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5)
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr + 'T00:00:00')
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
}

function getConditionColor(condition: EquipmentCondition): string {
  switch (condition) {
    case 'new':     return 'bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-300'
    case 'good':    return 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400'
    case 'fair':    return 'bg-yellow-50 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400'
    case 'damaged': return 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400'
    case 'retired': return 'bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-400'
  }
}

function getConditionLabel(condition: EquipmentCondition, lang: Lang): string {
  const labels: Record<EquipmentCondition, string> = {
    new:     i18n.equipment.condition_new[lang],
    good:    i18n.equipment.condition_good[lang],
    fair:    i18n.equipment.condition_fair[lang],
    damaged: i18n.equipment.condition_damaged[lang],
    retired: i18n.equipment.condition_retired[lang],
  }
  return labels[condition]
}

function getCategoryLabel(category: EquipmentCategory, lang: Lang): string {
  const labels: Record<EquipmentCategory, string> = {
    kite:      i18n.equipment.category_kite[lang],
    board:     i18n.equipment.category_board[lang],
    surfboard: i18n.equipment.category_surfboard[lang],
    foilboard: i18n.equipment.category_foilboard[lang],
    bar:       i18n.equipment.category_bar[lang],
    wing:      i18n.equipment.category_wing[lang],
    paddle:    i18n.equipment.category_paddle[lang],
  }
  return labels[category]
}

const CATEGORY_ICON: Record<EquipmentCategory, string> = {
  kite: '🪂', board: '🏄', surfboard: '🌊', foilboard: '🦈', bar: '🕹️', wing: '🌬️', paddle: '🛶',
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface EditModalState {
  open: boolean
  equipment: Equipment | null
  formData: Partial<Equipment>
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function EquipmentPage() {
  const { lang } = useLanguage()
  const { data: equipment, refresh: refreshEquipment } = useEquipment()
  const { data: rentals, refresh: refreshRentals } = useEquipmentRentals()
  const { data: lessons } = useLessons()
  const { data: instructors } = useInstructors()
  const { data: priceItems } = useTable<PriceItem>('price_items')
  const { data: rateOverrides } = useTable<LessonRateOverride>('lesson_rate_overrides')
  const { data: pricingRows, refresh: refreshPricingDefaults } =
    useTable<EquipmentPricingDefaults>('equipment_pricing_defaults', { order: 'updated_at', ascending: false })
  const pricingDefaults = pricingRows[0] ?? null
  const { data: expenses, refresh: refreshExpenses } = useTable<Expense>('expenses', { order: 'date', ascending: false })
  const { data: expenseCategories } = useTable<ExpenseCategory>('expense_categories', { order: 'sort_order' })

  const [activeTab, setActiveTab]           = useState<'inventory' | 'rentals' | 'revenue' | 'assets'>('inventory')
  useTrackTab('equipment', activeTab)

  // ── Equipment pricing model (CA tab) — percent in the UI, fraction in the model ──
  const [equipmentSharePct, setEquipmentSharePct] = useState(DEFAULT_EQUIPMENT_SHARE * 100)
  const [otherGearSharePct, setOtherGearSharePct] = useState(DEFAULT_OTHER_GEAR_SHARE * 100)
  const [kiteBoardRatio,    setKiteBoardRatio]    = useState(DEFAULT_KITE_BOARD_RATIO)
  const [pricingDirty,      setPricingDirty]      = useState(false)
  const [pricingSaving,     setPricingSaving]     = useState(false)

  useEffect(() => {
    if (pricingDefaults) {
      setEquipmentSharePct(pricingDefaults.equipment_share * 100)
      setOtherGearSharePct(pricingDefaults.other_gear_share * 100)
      setKiteBoardRatio(pricingDefaults.kite_board_ratio)
      setPricingDirty(false)
    }
  }, [pricingDefaults?.id, pricingDefaults?.updated_at])  // eslint-disable-line react-hooks/exhaustive-deps

  const pricingModel: EquipmentPricingModel = {
    equipmentShare: equipmentSharePct / 100,
    otherGearShare: otherGearSharePct / 100,
    kiteBoardRatio,
  }

  async function savePricingDefaults() {
    setPricingSaving(true)
    const payload = {
      equipment_share: equipmentSharePct / 100,
      other_gear_share: otherGearSharePct / 100,
      kite_board_ratio: kiteBoardRatio,
      updated_at: new Date().toISOString(),
    }
    const { error } = pricingDefaults
      ? await supabase.from('equipment_pricing_defaults').update(payload).eq('id', pricingDefaults.id)
      : await supabase.from('equipment_pricing_defaults').insert([payload])
    setPricingSaving(false)
    if (error) { notifyError('Error: ' + error.message); return }
    refreshPricingDefaults()
  }

  function cancelPricingDefaults() {
    if (pricingDefaults) {
      setEquipmentSharePct(pricingDefaults.equipment_share * 100)
      setOtherGearSharePct(pricingDefaults.other_gear_share * 100)
      setKiteBoardRatio(pricingDefaults.kite_board_ratio)
    } else {
      setEquipmentSharePct(DEFAULT_EQUIPMENT_SHARE * 100)
      setOtherGearSharePct(DEFAULT_OTHER_GEAR_SHARE * 100)
      setKiteBoardRatio(DEFAULT_KITE_BOARD_RATIO)
    }
    setPricingDirty(false)
  }
  const [selectedEquipment, setSelectedEquipment] = useState<Equipment | null>(null)
  const [categoryFilter, setCategoryFilter] = useState<EquipmentCategory | 'all'>('all')
  const [editModal, setEditModal]           = useState<EditModalState>({ open: false, equipment: null, formData: {} })
  const [saving, setSaving]                 = useState(false)
  const [currentMonth, setCurrentMonth]     = useState(new Date())
  const [rentalCategoryFilter, setRentalCategoryFilter] = useState<EquipmentCategory | 'all'>('all')

  // ── Size filters ───────────────────────────────────────────────────────────────
  const [sizeFilter, setSizeFilter]         = useState('')
  const [rentalSizeFilter, setRentalSizeFilter] = useState('')
  const [assetSizeFilter, setAssetSizeFilter] = useState('')

  // ── Brand filter ───────────────────────────────────────────────────────────────
  const [brandFilter, setBrandFilter] = useState('')

  // ── Active filter ───────────────────────────────────────────────────────────────
  const [showInactive, setShowInactive] = useState(false)

  // Get all unique brands
  const availableBrands = Array.from(
    new Set(equipment.map(e => e.brand).filter((b): b is string => Boolean(b)))
  ).sort()

  // ── Sorting ────────────────────────────────────────────────────────────────────
  type SortField = 'name' | 'category' | 'size' | 'condition' | 'uses' | 'hours' | 'purchase_price' | 'purchase_date'
  const [inventorySortField, setInventorySortField] = useState<SortField | null>(null)
  const [inventorySortAsc, setInventorySortAsc] = useState(true)
  const [assetSortField, setAssetSortField] = useState<SortField | null>(null)
  const [assetSortAsc, setAssetSortAsc] = useState(true)

  // Get all unique sizes for the dropdown
  const availableSizes = Array.from(
    new Set(equipment.filter(e => e.category === 'kite' || e.category === 'board').map(e => e.size).filter((s): s is string => Boolean(s)))
  ).sort((a, b) => {
    const aNum = parseInt(a, 10)
    const bNum = parseInt(b, 10)
    return bNum - aNum  // descending order (14 before 12)
  })

  // ── Inventory handlers ─────────────────────────────────────────────────────

  function sortInventoryItems(items: Equipment[]): Equipment[] {
    if (!inventorySortField) return items
    // Computed columns (category label, uses, hours) aren't Equipment fields
    const sortValue = (eq: Equipment): any => {
      switch (inventorySortField) {
        case 'category': return getCategoryLabel(eq.category, lang)
        case 'uses':     return getUseCount(eq, rentals, lessons)
        case 'hours':    return getUseHours(eq, rentals, lessons)
        default:         return eq[inventorySortField as keyof Equipment]
      }
    }
    const sorted = [...items].sort((a, b) => {
      let aVal: any = sortValue(a)
      let bVal: any = sortValue(b)
      if (aVal == null) aVal = ''
      if (bVal == null) bVal = ''

      // Handle numeric sorting for size field
      if (inventorySortField === 'size' && aVal !== '' && bVal !== '') {
        const aNum = parseInt(aVal, 10)
        const bNum = parseInt(bVal, 10)
        if (!isNaN(aNum) && !isNaN(bNum)) {
          return inventorySortAsc ? aNum - bNum : bNum - aNum
        }
      }

      if (typeof aVal === 'string') aVal = aVal.toLowerCase()
      if (typeof bVal === 'string') bVal = bVal.toLowerCase()
      const cmp = aVal < bVal ? -1 : aVal > bVal ? 1 : 0
      return inventorySortAsc ? cmp : -cmp
    })
    return sorted
  }

  const inventoryItems = sortInventoryItems(
    equipment.filter(eq => {
      if (!showInactive && !eq.is_active) return false
      if (categoryFilter !== 'all' && eq.category !== categoryFilter) return false
      if (sizeFilter !== '' && eq.size !== sizeFilter) return false
      if (brandFilter !== '' && eq.brand !== brandFilter) return false
      return true
    })
  )

  function openEditModal(eq: Equipment | null = null) {
    if (eq) {
      setEditModal({ open: true, equipment: eq, formData: { ...eq } })
    } else {
      setEditModal({
        open: true,
        equipment: null,
        formData: {
          name: '', category: 'kite', brand: null, size: null,
          year: new Date().getFullYear(), condition: 'new', notes: null, is_active: true,
        },
      })
    }
  }

  async function saveEquipment() {
    if (!editModal.formData.name) { notifyInfo('Name is required.'); return }
    setSaving(true)
    // A piece with a resale date is no longer part of the active fleet — one
    // action instead of a separate "now also archive it" step.
    const formData = editModal.formData.sold_date
      ? { ...editModal.formData, is_active: false }
      : editModal.formData
    if (editModal.equipment) {
      const { id, ...fields } = { ...editModal.equipment, ...formData }
      const { error } = await supabase.from('equipment').update(fields).eq('id', id)
      if (error) { notifyError('Error: ' + error.message); setSaving(false); return }
      if (selectedEquipment?.id === id) setSelectedEquipment({ ...selectedEquipment, ...formData } as Equipment)
    } else {
      const { error } = await supabase.from('equipment').insert([formData])
      if (error) { notifyError('Error: ' + error.message); setSaving(false); return }
    }
    setSaving(false)
    refreshEquipment()
    setEditModal({ open: false, equipment: null, formData: {} })
  }

  async function archiveEquipment(eq: Equipment) {
    const { error } = await supabase.from('equipment').update({ is_active: false }).eq('id', eq.id)
    if (error) { notifyError('Error: ' + error.message); return }
    refreshEquipment()
    setSelectedEquipment(null)
  }

  // La catégorie se résout par SLUG, jamais par le libellé : gui peut renommer
  // « Equipment » en « Gear » depuis la compta sans casser ce bouton. Si le slug
  // a disparu, on écrit sans catégorie plutôt que d'inventer une catégorie —
  // la dépense s'affichera « Uncategorised », ce qui se voit et se corrige.
  const equipmentCategoryId = expenseCategories.find(c => c.slug === 'equipment')?.id ?? null

  // ── Purchase / resale ↔ Expenses linking ───────────────────────────────────
  // Deliberately one-shot buttons, never a silent sync: gui asked for a way to
  // push a correction into the linked expense on demand, not a live mirror
  // that could drift or fight a manual edit made from the Accounting tab.

  async function createPurchaseExpense(eq: Equipment) {
    if (eq.purchase_price == null) return
    const { data, error } = await supabase.from('expenses').insert([{
      date: eq.purchase_date || todayISO(),
      category_id: equipmentCategoryId,
      amount: eq.purchase_price + (eq.shipping_cost ?? 0),
      description: `Achat — ${eq.name}`,
    }]).select().single()
    if (error) { notifyError('Error: ' + error.message); return }
    const { error: linkError } = await supabase.from('equipment').update({ purchase_expense_id: data.id }).eq('id', eq.id)
    if (linkError) { notifyError('Error: ' + linkError.message); return }
    refreshEquipment()
    refreshExpenses()
  }

  async function updatePurchaseExpense(eq: Equipment) {
    if (!eq.purchase_expense_id || eq.purchase_price == null) return
    const { error } = await supabase.from('expenses').update({
      date: eq.purchase_date || todayISO(),
      amount: eq.purchase_price + (eq.shipping_cost ?? 0),
      description: `Achat — ${eq.name}`,
    }).eq('id', eq.purchase_expense_id)
    if (error) { notifyError('Error: ' + error.message); return }
    refreshExpenses()
  }

  async function createSaleExpense(eq: Equipment) {
    if (eq.sold_price == null) return
    const { data, error } = await supabase.from('expenses').insert([{
      date: eq.sold_date || todayISO(),
      category_id: equipmentCategoryId,
      amount: -eq.sold_price,
      description: `Revente — ${eq.name}`,
    }]).select().single()
    if (error) { notifyError('Error: ' + error.message); return }
    const { error: linkError } = await supabase.from('equipment').update({ sale_expense_id: data.id }).eq('id', eq.id)
    if (linkError) { notifyError('Error: ' + linkError.message); return }
    refreshEquipment()
    refreshExpenses()
  }

  async function updateSaleExpense(eq: Equipment) {
    if (!eq.sale_expense_id || eq.sold_price == null) return
    const { error } = await supabase.from('expenses').update({
      date: eq.sold_date || todayISO(),
      amount: -eq.sold_price,
      description: `Revente — ${eq.name}`,
    }).eq('id', eq.sale_expense_id)
    if (error) { notifyError('Error: ' + error.message); return }
    refreshExpenses()
  }

  // ── Rentals handlers ───────────────────────────────────────────────────────

  const rentalItems = rentals.filter(r => {
    if (rentalCategoryFilter === 'all') return true
    const eq = equipment.find(e => e.id === r.equipment_id)
    if (eq?.category !== rentalCategoryFilter) return false
    if (rentalSizeFilter) {
      return eq?.size === rentalSizeFilter
    }
    return true
  }).sort((a, b) => a.date.localeCompare(b.date))

  async function addRental() {
    const firstActive = equipment.find(e => e.is_active)
    if (!firstActive) return
    // No `client_id`: equipment_rentals has no such column, so the whole insert was rejected.
    const { error } = await supabase.from('equipment_rentals').insert([{
      equipment_id: firstActive.id,
      booking_id:   null,
      date:         todayISO(),
      slot:         'morning',
      price:        25,
      notes:        null,
    }])
    if (error) { notifyError('Error: ' + error.message); return }
    refreshRentals()
  }

  async function updateRentalField(id: string, field: string, value: unknown) {
    const { error } = await supabase.from('equipment_rentals').update({ [field]: value }).eq('id', id)
    if (error) notifyError('Error: ' + error.message)
    // No refresh — defaultValue inputs retain user-entered value; selects update via onChange
  }

  async function deleteRental(id: string) {
    const { error } = await supabase.from('equipment_rentals').delete().eq('id', id)
    if (error) { notifyError('Error: ' + error.message); return }
    refreshRentals()
  }

  const totalRevenue       = rentalItems.reduce((sum, r) => sum + r.price, 0)
  const morningRentals     = rentalItems.filter(r => r.slot === 'morning').length
  const afternoonRentals   = rentalItems.filter(r => r.slot === 'afternoon').length
  const fullDayRentals     = rentalItems.filter(r => r.slot === 'full_day').length

  // ── Revenue tab ─────────────────────────────────────────────────────────────

  const revenueRows = equipment
    .filter(eq => eq.is_active)
    .map(eq => ({ eq, ...getEquipmentRevenue(eq, rentals, lessons, instructors, priceItems, rateOverrides, pricingModel) }))
    .sort((a, b) => b.total - a.total)

  const revenueTotalReal  = revenueRows.reduce((sum, r) => sum + r.real, 0)
  const revenueTotalEst   = revenueRows.reduce((sum, r) => sum + r.est, 0)
  const revenueTotalHours = revenueRows.reduce((sum, r) => sum + r.hours, 0)
  const revenueMaxTotal   = revenueRows.reduce((max, r) => Math.max(max, r.total), 1)

  const revenueCategories: EquipmentCategory[] = ['kite', 'wing', 'board', 'surfboard', 'foilboard', 'paddle', 'bar']
  const revenueByCategory = revenueCategories.map(cat => {
    const rows = revenueRows.filter(r => r.eq.category === cat)
    return {
      cat,
      count: rows.length,
      sorties: rows.reduce((sum, r) => sum + getUseCount(r.eq, rentals, lessons), 0),
      real: rows.reduce((sum, r) => sum + r.real, 0),
      est: rows.reduce((sum, r) => sum + r.est, 0),
    }
  })

  // ── Assets tab (purchase / resale) ──────────────────────────────────────────

  function sortAssetRows(rows: Array<{ eq: Equipment; invested: number; gainLoss: number | null }>): typeof rows {
    if (!assetSortField) return rows
    const sorted = [...rows].sort((a, b) => {
      let aVal: any = a.eq[assetSortField as keyof Equipment]
      let bVal: any = b.eq[assetSortField as keyof Equipment]
      if (aVal == null) aVal = ''
      if (bVal == null) bVal = ''

      // Handle numeric sorting for size field
      if (assetSortField === 'size' && aVal !== '' && bVal !== '') {
        const aNum = parseInt(aVal, 10)
        const bNum = parseInt(bVal, 10)
        if (!isNaN(aNum) && !isNaN(bNum)) {
          return assetSortAsc ? aNum - bNum : bNum - aNum
        }
      }

      if (typeof aVal === 'string') aVal = aVal.toLowerCase()
      if (typeof bVal === 'string') bVal = bVal.toLowerCase()
      const cmp = aVal < bVal ? -1 : aVal > bVal ? 1 : 0
      return assetSortAsc ? cmp : -cmp
    })
    return sorted
  }

  const assetRows = sortAssetRows(
    equipment
      .filter(eq => {
        if (eq.purchase_price == null && eq.sold_price == null) return false
        if (!showInactive && !eq.is_active) return false
        if (categoryFilter !== 'all' && eq.category !== categoryFilter) return false
        if (assetSizeFilter !== '' && eq.size !== assetSizeFilter) return false
        if (brandFilter !== '' && eq.brand !== brandFilter) return false
        return true
      })
      .map(eq => ({
        eq,
        invested: (eq.purchase_price ?? 0) + (eq.shipping_cost ?? 0),
        gainLoss: eq.sold_price != null ? eq.sold_price - (eq.purchase_price ?? 0) - (eq.shipping_cost ?? 0) : null,
      }))
  )

  const totalInvested  = assetRows.reduce((sum, r) => sum + r.invested, 0)
  const totalRecovered = assetRows.reduce((sum, r) => sum + (r.eq.sold_price ?? 0), 0)

  function findExpense(id: string | null): Expense | null {
    return id ? expenses.find(e => e.id === id) ?? null : null
  }

  function expenseLinkedText(exp: Expense): string {
    return i18n.equipment.msg_expense_linked[lang]
      .replace('{amount}', Math.round(exp.amount).toString())
      .replace('{date}', formatDate(exp.date))
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="p-4 max-w-7xl mx-auto">
      {/* Tabs */}
      <div className="sticky top-16 z-40 bg-gray-50 dark:bg-gray-950 flex gap-2 mb-4 overflow-x-auto border-b border-gray-200 dark:border-gray-800">
        <button
          onClick={() => setActiveTab('inventory')}
          className={`shrink-0 whitespace-nowrap px-4 py-3 font-medium border-b-2 transition-colors ${
            activeTab === 'inventory'
              ? 'border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-400'
              : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
          }`}
        >
          📦 {i18n.equipment.tab_inventory[lang]}
        </button>
        <button
          onClick={() => setActiveTab('rentals')}
          className={`shrink-0 whitespace-nowrap px-4 py-3 font-medium border-b-2 transition-colors ${
            activeTab === 'rentals'
              ? 'border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-400'
              : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
          }`}
        >
          📋 {i18n.equipment.section_rentals[lang]}
        </button>
        <button
          onClick={() => setActiveTab('revenue')}
          className={`shrink-0 whitespace-nowrap px-4 py-3 font-medium border-b-2 transition-colors ${
            activeTab === 'revenue'
              ? 'border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-400'
              : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
          }`}
        >
          💰 {i18n.equipment.tab_revenue[lang]}
        </button>
        <button
          onClick={() => setActiveTab('assets')}
          className={`shrink-0 whitespace-nowrap px-4 py-3 font-medium border-b-2 transition-colors ${
            activeTab === 'assets'
              ? 'border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-400'
              : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
          }`}
        >
          🧾 {i18n.equipment.tab_assets[lang]}
        </button>
      </div>

      {/* ─── INVENTORY TAB ─────────────────────────────────────────────────────── */}
      {activeTab === 'inventory' && (
        <div className="grid xl:grid-cols-3 gap-6">
          {/* Left: Table */}
          <div className="xl:col-span-2 space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <select
                    value={categoryFilter}
                    onChange={e => {
                      setCategoryFilter(e.target.value as EquipmentCategory | 'all')
                      setSizeFilter('')
                    }}
                    className="px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg text-sm"
                  >
                    <option value="all">{i18n.equipment.label_all_categories[lang]}</option>
                    <option value="kite">{i18n.equipment.category_kite[lang]}</option>
                    <option value="board">{i18n.equipment.category_board[lang]}</option>
                    <option value="surfboard">{i18n.equipment.category_surfboard[lang]}</option>
                    <option value="foilboard">{i18n.equipment.category_foilboard[lang]}</option>
                    <option value="bar">{i18n.equipment.category_bar[lang]}</option>
                    <option value="wing">{i18n.equipment.category_wing[lang]}</option>
                    <option value="paddle">{i18n.equipment.category_paddle[lang]}</option>
                  </select>
                  <button
                    onClick={() => { setCategoryFilter('kite'); setSizeFilter('') }}
                    className={`px-3 py-2 rounded-lg font-medium text-sm transition-colors ${
                      categoryFilter === 'kite'
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                    }`}
                  >
                    🪂 Kite
                  </button>
                  <button
                    onClick={() => { setCategoryFilter('board'); setSizeFilter('') }}
                    className={`px-3 py-2 rounded-lg font-medium text-sm transition-colors ${
                      categoryFilter === 'board'
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                    }`}
                  >
                    🏄 Board
                  </button>
                </div>
                <button
                  onClick={() => openEditModal()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium text-sm"
                >
                  + {i18n.common.btn_add[lang]}
                </button>
              </div>
              {(categoryFilter === 'kite' || categoryFilter === 'board') && availableSizes.length > 0 && (
                <div className="flex items-center gap-2">
                  <select
                    value={sizeFilter}
                    onChange={e => setSizeFilter(e.target.value)}
                    className="px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg text-sm"
                  >
                    <option value="">Toutes les tailles</option>
                    {availableSizes.map(size => (
                      <option key={size} value={size}>{size}</option>
                    ))}
                  </select>
                  {['14', '12'].map(size => (
                    availableSizes.includes(size) && (
                      <button
                        key={size}
                        onClick={() => setSizeFilter(sizeFilter === size ? '' : size)}
                        className={`px-3 py-2 rounded-lg font-medium text-sm transition-colors ${
                          sizeFilter === size
                            ? 'bg-blue-600 text-white'
                            : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                        }`}
                      >
                        {size}
                      </button>
                    )
                  ))}
                </div>
              )}
              {availableBrands.length > 0 && (
                <div className="flex items-center gap-2">
                  <select
                    value={brandFilter}
                    onChange={e => setBrandFilter(e.target.value)}
                    className="px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg text-sm"
                  >
                    <option value="">Toutes les marques</option>
                    {availableBrands.map(brand => (
                      <option key={brand} value={brand}>{brand}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="showInactiveInventory"
                  checked={showInactive}
                  onChange={e => setShowInactive(e.target.checked)}
                  className="rounded dark:bg-gray-800 dark:border-gray-600"
                />
                <label htmlFor="showInactiveInventory" className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  Afficher les inactifs
                </label>
              </div>
            </div>

            <div className="hidden md:block overflow-x-auto border border-gray-200 dark:border-gray-800 rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-800/60 border-b border-gray-200 dark:border-gray-800">
                  <tr>
                    <th
                      onClick={() => {
                        if (inventorySortField === 'name') {
                          setInventorySortAsc(!inventorySortAsc)
                        } else {
                          setInventorySortField('name')
                          setInventorySortAsc(true)
                        }
                      }}
                      className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700/50"
                    >
                      {i18n.common.label_name[lang]} {inventorySortField === 'name' && (inventorySortAsc ? '↑' : '↓')}
                    </th>
                    <th
                      onClick={() => {
                        if (inventorySortField === 'category') {
                          setInventorySortAsc(!inventorySortAsc)
                        } else {
                          setInventorySortField('category')
                          setInventorySortAsc(true)
                        }
                      }}
                      className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700/50"
                    >
                      {i18n.equipment.label_category[lang]} {inventorySortField === 'category' && (inventorySortAsc ? '↑' : '↓')}
                    </th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">{i18n.equipment.label_brand[lang]}</th>
                    <th
                      onClick={() => {
                        if (inventorySortField === 'size') {
                          setInventorySortAsc(!inventorySortAsc)
                        } else {
                          setInventorySortField('size')
                          setInventorySortAsc(true)
                        }
                      }}
                      className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700/50"
                    >
                      {i18n.equipment.label_size[lang]} {inventorySortField === 'size' && (inventorySortAsc ? '↑' : '↓')}
                    </th>
                    <th
                      onClick={() => {
                        if (inventorySortField === 'condition') {
                          setInventorySortAsc(!inventorySortAsc)
                        } else {
                          setInventorySortField('condition')
                          setInventorySortAsc(true)
                        }
                      }}
                      className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700/50"
                    >
                      {i18n.equipment.label_condition[lang]} {inventorySortField === 'condition' && (inventorySortAsc ? '↑' : '↓')}
                    </th>
                    <th
                      onClick={() => {
                        if (inventorySortField === 'uses') {
                          setInventorySortAsc(!inventorySortAsc)
                        } else {
                          setInventorySortField('uses')
                          setInventorySortAsc(true)
                        }
                      }}
                      className="px-4 py-3 text-center font-semibold text-gray-700 dark:text-gray-300 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700/50"
                    >
                      {i18n.equipment.label_uses[lang]} {inventorySortField === 'uses' && (inventorySortAsc ? '↑' : '↓')}
                    </th>
                    <th
                      onClick={() => {
                        if (inventorySortField === 'hours') {
                          setInventorySortAsc(!inventorySortAsc)
                        } else {
                          setInventorySortField('hours')
                          setInventorySortAsc(true)
                        }
                      }}
                      className="px-4 py-3 text-center font-semibold text-gray-700 dark:text-gray-300 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700/50"
                    >
                      ≈ {i18n.equipment.label_use_hours[lang]} {inventorySortField === 'hours' && (inventorySortAsc ? '↑' : '↓')}
                    </th>
                    <th className="px-4 py-3 text-center font-semibold text-gray-700 dark:text-gray-300">{i18n.equipment.label_active[lang]}</th>
                    <th className="px-4 py-3 text-right font-semibold text-gray-700 dark:text-gray-300">{i18n.equipment.label_actions[lang]}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-800">
                  {inventoryItems.map(eq => (
                    <tr
                      key={eq.id}
                      onClick={() => setSelectedEquipment(eq)}
                      className="hover:bg-gray-50 dark:hover:bg-gray-800/60 cursor-pointer"
                    >
                      <td className="px-4 py-3 font-medium text-gray-900 dark:text-gray-100">{eq.name}</td>
                      <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{getCategoryLabel(eq.category, lang)}</td>
                      <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{eq.brand || '—'}</td>
                      <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{eq.size || '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-block px-2 py-1 rounded text-xs font-medium ${getConditionColor(eq.condition)}`}>
                          {getConditionLabel(eq.condition, lang)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center text-gray-600 dark:text-gray-400">{getUseCount(eq, rentals, lessons)}</td>
                      <td className="px-4 py-3 text-center text-gray-600 dark:text-gray-400">{getUseHours(eq, rentals, lessons)}h</td>
                      <td className="px-4 py-3 text-center">
                        {eq.is_active ? <span className="text-green-600 dark:text-green-400 font-semibold">✓</span> : <span className="text-gray-400 dark:text-gray-500">—</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={e => { e.stopPropagation(); openEditModal(eq) }}
                          className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 font-medium text-xs mr-2"
                        >
                          {i18n.common.btn_edit[lang]}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile: cards instead of a cramped wide table */}
            <div className="md:hidden space-y-3">
              {inventoryItems.map(eq => (
                <div
                  key={eq.id}
                  onClick={() => setSelectedEquipment(eq)}
                  className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg shadow-sm p-4 cursor-pointer"
                >
                  <div className="flex justify-between items-start gap-2 mb-1">
                    <p className="font-bold text-gray-900 dark:text-gray-100">{eq.name}</p>
                    <span className={`shrink-0 inline-block px-2 py-1 rounded text-xs font-medium ${getConditionColor(eq.condition)}`}>
                      {getConditionLabel(eq.condition, lang)}
                    </span>
                  </div>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
                    {getCategoryLabel(eq.category, lang)}{eq.brand ? ` · ${eq.brand}` : ''}{eq.size ? ` · ${eq.size}` : ''}
                    {!eq.is_active && <span className="text-gray-400 dark:text-gray-500"> · inactif</span>}
                  </p>
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {getUseCount(eq, rentals, lessons)} sorties · ≈{getUseHours(eq, rentals, lessons)}h
                    </p>
                    <button
                      onClick={e => { e.stopPropagation(); openEditModal(eq) }}
                      className="px-3 py-1.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 rounded font-medium text-sm hover:bg-blue-200 dark:hover:bg-blue-800"
                    >
                      {i18n.common.btn_edit[lang]}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Detail Panel */}
          {selectedEquipment && (
            // Sticky + self-start: without it the panel sits at the grid's
            // top (same offset as the table's first row), so clicking a row
            // far down the list opened it scrolled out of view above the
            // viewport (gui, 2026-09-07).
            <div className="xl:col-span-1 xl:sticky xl:top-4 xl:self-start">
              <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg shadow-sm overflow-hidden">
                <div className="bg-gradient-to-r from-blue-600 to-blue-700 dark:from-blue-700 dark:to-blue-800 text-white px-4 py-4">
                  <h3 className="font-bold text-lg">{selectedEquipment.name}</h3>
                  <div className="flex items-center justify-between mt-2">
                    <span className="text-sm text-blue-100 dark:text-blue-300">{getCategoryLabel(selectedEquipment.category, lang)}</span>
                    <span className={`inline-block px-2 py-1 rounded text-xs font-medium ${getConditionColor(selectedEquipment.condition)}`}>
                      {getConditionLabel(selectedEquipment.condition, lang)}
                    </span>
                  </div>
                </div>

                <div className="p-4 space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-lg p-3">
                      <p className="text-2xl font-bold text-blue-900 dark:text-blue-200">{getUseCount(selectedEquipment, rentals, lessons)}</p>
                      <p className="text-xs text-blue-700 dark:text-blue-400">{i18n.equipment.label_uses[lang]}</p>
                    </div>
                    <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-lg p-3">
                      <p className="text-2xl font-bold text-blue-900 dark:text-blue-200">≈{getUseHours(selectedEquipment, rentals, lessons)}h</p>
                      <p className="text-xs text-blue-700 dark:text-blue-400">{i18n.equipment.label_use_hours[lang]}</p>
                    </div>
                  </div>

                  <div className="space-y-2 text-sm">
                    {selectedEquipment.brand && (
                      <div>
                        <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{i18n.equipment.label_brand[lang]}</p>
                        <p className="text-gray-900 dark:text-gray-100">{selectedEquipment.brand}</p>
                      </div>
                    )}
                    {selectedEquipment.size && (
                      <div>
                        <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Taille</p>
                        <p className="text-gray-900 dark:text-gray-100">{selectedEquipment.size}</p>
                      </div>
                    )}
                    {selectedEquipment.year && (
                      <div>
                        <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Année</p>
                        <p className="text-gray-900 dark:text-gray-100">{selectedEquipment.year}</p>
                      </div>
                    )}
                    {selectedEquipment.notes && (
                      <div>
                        <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{i18n.common.label_notes[lang]}</p>
                        <p className="text-gray-900 dark:text-gray-100">{selectedEquipment.notes}</p>
                      </div>
                    )}
                  </div>

                  {getRecentUsage(selectedEquipment, rentals, lessons).length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">5 dernières sorties</p>
                      <div className="space-y-1.5">
                        {getRecentUsage(selectedEquipment, rentals, lessons).map((usage, idx) => (
                          <div key={idx} className="flex items-center justify-between text-xs bg-gray-50 dark:bg-gray-800/60 px-2 py-1.5 rounded">
                            <span className="text-gray-600 dark:text-gray-400">
                              {usage.type === 'rental' ? '📦' : '🏄'} {formatDate(usage.date)}
                            </span>
                            <span className="text-gray-500 dark:text-gray-400">{usage.type === 'rental' ? 'Location' : 'Cours'} · ≈{usage.hours}h</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex gap-2 pt-4 border-t dark:border-gray-800">
                    <button
                      onClick={() => openEditModal(selectedEquipment)}
                      className="flex-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded font-medium text-sm"
                    >
                      {i18n.common.btn_edit[lang]}
                    </button>
                    <button
                      onClick={() => archiveEquipment(selectedEquipment)}
                      className="flex-1 px-3 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded font-medium text-sm"
                    >
                      {i18n.equipment.btn_archive[lang]}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ─── RENTALS TAB ───────────────────────────────────────────────────────── */}
      {activeTab === 'rentals' && (
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1))}
                className="p-2 hover:bg-gray-200 dark:hover:bg-gray-800 rounded-lg"
              >←</button>
              <span className="font-semibold text-gray-800 dark:text-gray-200 min-w-40">
                {currentMonth.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
              </span>
              <button
                onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1))}
                className="p-2 hover:bg-gray-200 dark:hover:bg-gray-800 rounded-lg"
              >→</button>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={rentalCategoryFilter}
                onChange={e => {
                  setRentalCategoryFilter(e.target.value as EquipmentCategory | 'all')
                  setRentalSizeFilter('')
                }}
                className="px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg text-sm"
              >
                <option value="all">{i18n.equipment.label_all_categories[lang]}</option>
                <option value="kite">{i18n.equipment.category_kite[lang]}</option>
                <option value="board">{i18n.equipment.category_board[lang]}</option>
                <option value="surfboard">{i18n.equipment.category_surfboard[lang]}</option>
                <option value="foilboard">{i18n.equipment.category_foilboard[lang]}</option>
                <option value="bar">{i18n.equipment.category_bar[lang]}</option>
                <option value="wing">{i18n.equipment.category_wing[lang]}</option>
                    <option value="paddle">{i18n.equipment.category_paddle[lang]}</option>
              </select>
              <button
                onClick={() => { setRentalCategoryFilter('kite'); setRentalSizeFilter('') }}
                className={`px-3 py-2 rounded-lg font-medium text-sm transition-colors ${
                  rentalCategoryFilter === 'kite'
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
              >
                🪂 Kite
              </button>
              <button
                onClick={() => { setRentalCategoryFilter('board'); setRentalSizeFilter('') }}
                className={`px-3 py-2 rounded-lg font-medium text-sm transition-colors ${
                  rentalCategoryFilter === 'board'
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
              >
                🏄 Board
              </button>
              {(rentalCategoryFilter === 'kite' || rentalCategoryFilter === 'board') && availableSizes.length > 0 && (
                <>
                  <select
                    value={rentalSizeFilter}
                    onChange={e => setRentalSizeFilter(e.target.value)}
                    className="px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg text-sm"
                  >
                    <option value="">Toutes les tailles</option>
                    {availableSizes.map(size => (
                      <option key={size} value={size}>{size}</option>
                    ))}
                  </select>
                  {['14', '12'].map(size => (
                    availableSizes.includes(size) && (
                      <button
                        key={size}
                        onClick={() => setRentalSizeFilter(rentalSizeFilter === size ? '' : size)}
                        className={`px-3 py-2 rounded-lg font-medium text-sm transition-colors ${
                          rentalSizeFilter === size
                            ? 'bg-blue-600 text-white'
                            : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                        }`}
                      >
                        {size}
                      </button>
                    )
                  ))}
                </>
              )}
              <button
                onClick={addRental}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium text-sm"
              >
                + {i18n.common.btn_add[lang]}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-3">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">CA Locations</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{totalRevenue}€</p>
            </div>
            <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-3">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.equipment.section_rentals[lang]} {i18n.equipment.slot_morning[lang]}</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{morningRentals}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-3">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.equipment.section_rentals[lang]} {i18n.equipment.slot_afternoon[lang]}</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{afternoonRentals}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-3">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.equipment.section_rentals[lang]} {i18n.equipment.slot_full_day[lang]}</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{fullDayRentals}</p>
            </div>
          </div>

          <div className="overflow-x-auto border border-gray-200 dark:border-gray-800 rounded-lg bg-white dark:bg-gray-900">
            <table className="w-full text-sm stack-mobile">
              <thead className="bg-gray-50 dark:bg-gray-800/60 border-b border-gray-200 dark:border-gray-800">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Date</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Créneau</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Équipement</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Booking</th>
                  <th className="px-4 py-3 text-center font-semibold text-gray-700 dark:text-gray-300">Prix</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">{i18n.common.label_notes[lang]}</th>
                  <th className="px-4 py-3 text-center font-semibold text-gray-700 dark:text-gray-300">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-800">
                {rentalItems.map(rental => (
                  <tr key={rental.id}>
                    <td data-label="Date" className="px-4 py-3">
                      <input
                        type="date"
                        defaultValue={rental.date}
                        onBlur={e => updateRentalField(rental.id, 'date', e.target.value)}
                        className="w-32 text-sm border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1"
                      />
                    </td>
                    <td data-label="Créneau" className="px-4 py-3">
                      <select
                        defaultValue={rental.slot}
                        onChange={e => updateRentalField(rental.id, 'slot', e.target.value)}
                        className="text-sm border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1"
                      >
                        <option value="morning">{i18n.equipment.slot_morning[lang]}</option>
                        <option value="afternoon">{i18n.equipment.slot_afternoon[lang]}</option>
                        <option value="full_day">{i18n.equipment.slot_full_day[lang]}</option>
                      </select>
                    </td>
                    <td data-label="Équipement" className="px-4 py-3">
                      <select
                        defaultValue={rental.equipment_id ?? ''}
                        onChange={e => updateRentalField(rental.id, 'equipment_id', e.target.value)}
                        className="text-sm border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1"
                      >
                        {equipment.filter(e => e.is_active).map(e => (
                          <option key={e.id} value={e.id}>{e.name}</option>
                        ))}
                      </select>
                    </td>
                    <td data-label="Booking" className="px-4 py-3">
                      <input
                        type="text"
                        defaultValue={rental.booking_id || ''}
                        onBlur={e => updateRentalField(rental.id, 'booking_id', e.target.value || null)}
                        className="w-20 text-sm border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1"
                        placeholder="—"
                      />
                    </td>
                    <td data-label="Prix" className="px-4 py-3 text-center">
                      <input
                        type="number" step="any"
                        defaultValue={rental.price}
                        onBlur={e => updateRentalField(rental.id, 'price', parseFloat(e.target.value) || 0)}
                        className="w-16 text-sm border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1 text-center"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="text"
                        defaultValue={rental.notes || ''}
                        onBlur={e => updateRentalField(rental.id, 'notes', e.target.value || null)}
                        className="w-32 text-sm border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1"
                        placeholder="Notes"
                      />
                    </td>
                    <td data-label="Action" className="px-4 py-3 text-center">
                      <button
                        onClick={() => deleteRental(rental.id)}
                        className="text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 font-medium"
                      >
                        🗑️
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── REVENUE TAB ───────────────────────────────────────────────────────── */}
      {activeTab === 'revenue' && (
        <div className="space-y-5">
          <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-lg p-4 text-sm text-blue-800 dark:text-blue-300">
            <strong>CA réel</strong> = ce qui a vraiment été facturé en location.{' '}
            <strong>Valeur estimée cours</strong> = une part de la marge du cours (prix client −
            paie moniteur) attribuée au kite ou à la planche, le reste allant aux accessoires non
            suivis (barre, casque, harnais, gilet, radio) et au centre. Une estimation, jamais un
            encaissement réel.
          </div>

          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-5">
            <h2 className="font-semibold text-gray-700 dark:text-gray-300 mb-3">Régler le modèle d'estimation</h2>
            {!pricingDefaults && (
              <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded px-2 py-1.5 mb-3">
                ⚠️ Pas encore enregistré en base (migration <code>equipment_pricing_defaults</code> pas
                encore passée) — valeurs par défaut utilisées, Save créera la ligne.
              </p>
            )}
            <div className="grid sm:grid-cols-3 gap-5">
              <div>
                <label className="flex justify-between text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                  Part de la marge attribuée au matériel
                  <span className="font-bold text-gray-900 dark:text-gray-100">{Math.round(equipmentSharePct)} %</span>
                </label>
                <input
                  type="range" min={0} max={70} step={1} value={equipmentSharePct}
                  onChange={e => { setEquipmentSharePct(+e.target.value); setPricingDirty(true) }}
                  className="w-full accent-blue-600"
                />
              </div>
              <div>
                <label className="flex justify-between text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                  Part réservée aux accessoires non suivis
                  <span className="font-bold text-gray-900 dark:text-gray-100">{Math.round(otherGearSharePct)} %</span>
                </label>
                <input
                  type="range" min={0} max={60} step={5} value={otherGearSharePct}
                  onChange={e => { setOtherGearSharePct(+e.target.value); setPricingDirty(true) }}
                  className="w-full accent-blue-600"
                />
              </div>
              <div>
                <label className="flex justify-between text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                  Poids kite vs planche
                  <span className="font-bold text-gray-900 dark:text-gray-100">{kiteBoardRatio.toFixed(1)}×</span>
                </label>
                <input
                  type="range" min={1} max={4} step={0.5} value={kiteBoardRatio}
                  onChange={e => { setKiteBoardRatio(+e.target.value); setPricingDirty(true) }}
                  className="w-full accent-blue-600"
                />
              </div>
            </div>
            <div className="flex items-center gap-3 mt-4 pt-3 border-t dark:border-gray-800">
              {pricingDirty ? (
                <span className="text-xs font-medium text-amber-600 dark:text-amber-400">● Modifications non enregistrées</span>
              ) : (
                <span className="text-xs text-gray-400 dark:text-gray-400">✓ Tout est enregistré</span>
              )}
              <div className="flex gap-2 ml-auto">
                <button
                  onClick={cancelPricingDefaults}
                  disabled={!pricingDirty || pricingSaving}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-40"
                >
                  {i18n.common.btn_cancel[lang]}
                </button>
                <button
                  onClick={savePricingDefaults}
                  disabled={!pricingDirty || pricingSaving}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-40"
                >
                  {pricingSaving ? 'Enregistrement…' : `💾 ${i18n.common.btn_save[lang]}`}
                </button>
              </div>
            </div>
          </div>

          {revenueRows.length === 0 ? (
            <p className="text-sm text-gray-400 dark:text-gray-400 italic">Aucun équipement actif.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-3">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">CA total généré (est.)</p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{Math.round(revenueTotalReal + revenueTotalEst)}€</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{Math.round(revenueTotalReal)}€ réel · {Math.round(revenueTotalEst)}€ estimé cours</p>
                </div>
                <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-3">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Heures d'usage cumulées</p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{revenueTotalHours}h</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">sur {revenueRows.length} pièce{revenueRows.length > 1 ? 's' : ''} active{revenueRows.length > 1 ? 's' : ''}</p>
                </div>
                <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-3">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">€ / h moyen</p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                    {revenueTotalHours > 0 ? ((revenueTotalReal + revenueTotalEst) / revenueTotalHours).toFixed(1) : '0'}€
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">meilleur : {revenueRows[0].eq.name} à {Math.round(revenueRows[0].total)}€</p>
                </div>
              </div>

              <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-5">
                <div className="flex items-center gap-5 mb-4 text-xs text-gray-600 dark:text-gray-400">
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-blue-600 dark:bg-blue-500 inline-block" />CA réel (locations)</span>
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-orange-500 dark:bg-orange-500 inline-block" />Valeur estimée (cours)</span>
                </div>
                <div className="space-y-2.5">
                  {revenueRows.map(r => {
                    const realPct = revenueMaxTotal > 0 ? r.real / revenueMaxTotal * 100 : 0
                    const estPct  = revenueMaxTotal > 0 ? r.est / revenueMaxTotal * 100 : 0
                    return (
                      <div key={r.eq.id} className="grid grid-cols-[1fr_2fr_auto] sm:grid-cols-[160px_1fr_90px] items-center gap-3">
                        <div className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">
                          {r.eq.name}
                          <span className="block text-xs font-normal text-gray-400 dark:text-gray-400">{getCategoryLabel(r.eq.category, lang)}</span>
                        </div>
                        <div
                          className="relative h-5 bg-gray-100 dark:bg-gray-800 rounded overflow-hidden"
                          title={`${r.eq.name} — ${Math.round(r.total)}€ (${Math.round(r.real)}€ réel · ${Math.round(r.est)}€ estimé · ${r.hours}h)`}
                        >
                          <div className="absolute inset-y-0 left-0 bg-blue-600 dark:bg-blue-500 rounded-l" style={{ width: `${realPct}%` }} />
                          <div className="absolute inset-y-0 bg-orange-500 dark:bg-orange-500 rounded-r" style={{ left: `${realPct}%`, width: `${estPct}%` }} />
                        </div>
                        <div className="text-sm font-bold text-gray-900 dark:text-gray-100 text-right">{Math.round(r.total)}€</div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
                {revenueByCategory.filter(c => c.count > 0).map(c => (
                  <div key={c.cat} className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-4">
                    <div className="text-lg">{CATEGORY_ICON[c.cat]}</div>
                    <div className="font-bold text-sm text-gray-900 dark:text-gray-100 mt-1">{getCategoryLabel(c.cat, lang)}</div>
                    <div className="text-xs text-gray-400 dark:text-gray-400 mb-2">{c.count} pièce{c.count > 1 ? 's' : ''} active{c.count > 1 ? 's' : ''} · {c.sorties} sorties</div>
                    <div className="text-xl font-extrabold text-gray-900 dark:text-gray-100">{Math.round(c.real + c.est)}€</div>
                    <div className="text-xs text-gray-400 dark:text-gray-400 mb-2">CA total estimé</div>
                    <div className="flex h-2 rounded-full overflow-hidden bg-gray-100 dark:bg-gray-800 mb-2">
                      <span className="bg-blue-600 dark:bg-blue-500" style={{ flexBasis: `${c.real + c.est > 0 ? c.real / (c.real + c.est) * 100 : 50}%`, flexGrow: 0 }} />
                      <span className="bg-orange-500" style={{ flexBasis: `${c.real + c.est > 0 ? c.est / (c.real + c.est) * 100 : 50}%`, flexGrow: 0 }} />
                    </div>
                    <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400">
                      <span>Réel <b className="text-gray-900 dark:text-gray-100">{Math.round(c.real)}€</b></span>
                      <span>Cours <b className="text-gray-900 dark:text-gray-100">{Math.round(c.est)}€</b></span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ─── ASSETS TAB (purchase / resale) ────────────────────────────────────── */}
      {activeTab === 'assets' && (
        <div className="space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <select
                  value={categoryFilter}
                  onChange={e => {
                    setCategoryFilter(e.target.value as EquipmentCategory | 'all')
                    setAssetSizeFilter('')
                  }}
                  className="px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg text-sm"
                >
                  <option value="all">{i18n.equipment.label_all_categories[lang]}</option>
                  <option value="kite">{i18n.equipment.category_kite[lang]}</option>
                  <option value="board">{i18n.equipment.category_board[lang]}</option>
                  <option value="surfboard">{i18n.equipment.category_surfboard[lang]}</option>
                  <option value="foilboard">{i18n.equipment.category_foilboard[lang]}</option>
                  <option value="bar">{i18n.equipment.category_bar[lang]}</option>
                  <option value="wing">{i18n.equipment.category_wing[lang]}</option>
                    <option value="paddle">{i18n.equipment.category_paddle[lang]}</option>
                </select>
                <button
                  onClick={() => { setCategoryFilter('kite'); setAssetSizeFilter('') }}
                  className={`px-3 py-2 rounded-lg font-medium text-sm transition-colors ${
                    categoryFilter === 'kite'
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                  }`}
                >
                  🪂 Kite
                </button>
                <button
                  onClick={() => { setCategoryFilter('board'); setAssetSizeFilter('') }}
                  className={`px-3 py-2 rounded-lg font-medium text-sm transition-colors ${
                    categoryFilter === 'board'
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                  }`}
                >
                  🏄 Board
                </button>
              </div>
            </div>
            {(categoryFilter === 'kite' || categoryFilter === 'board') && availableSizes.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={assetSizeFilter}
                  onChange={e => setAssetSizeFilter(e.target.value)}
                  className="px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg text-sm"
                >
                  <option value="">Toutes les tailles</option>
                  {availableSizes.map(size => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </select>
                {['14', '12'].map(size => (
                  availableSizes.includes(size) && (
                    <button
                      key={size}
                      onClick={() => setAssetSizeFilter(assetSizeFilter === size ? '' : size)}
                      className={`px-3 py-2 rounded-lg font-medium text-sm transition-colors ${
                        assetSizeFilter === size
                          ? 'bg-blue-600 text-white'
                          : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                      }`}
                    >
                      {size}
                    </button>
                  )
                ))}
              </div>
            )}
            {availableBrands.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={brandFilter}
                  onChange={e => setBrandFilter(e.target.value)}
                  className="px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg text-sm"
                >
                  <option value="">Toutes les marques</option>
                  {availableBrands.map(brand => (
                    <option key={brand} value={brand}>{brand}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="showInactiveAssets"
                checked={showInactive}
                onChange={e => setShowInactive(e.target.checked)}
                className="rounded dark:bg-gray-800 dark:border-gray-600"
              />
              <label htmlFor="showInactiveAssets" className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Afficher les inactifs
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
            <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-3">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.equipment.label_total_invested[lang]}</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{Math.round(totalInvested)}€</p>
            </div>
            <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-3">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.equipment.label_total_recovered[lang]}</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{Math.round(totalRecovered)}€</p>
            </div>
            <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-3">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.equipment.label_net[lang]}</p>
              <p className={`text-2xl font-bold ${totalRecovered - totalInvested >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                {Math.round(totalRecovered - totalInvested)}€
              </p>
            </div>
          </div>

          {assetRows.length === 0 ? (
            <p className="text-sm text-gray-400 dark:text-gray-400 italic">{i18n.equipment.msg_no_asset_data[lang]}</p>
          ) : (
            <div className="overflow-x-auto border border-gray-200 dark:border-gray-800 rounded-lg bg-white dark:bg-gray-900">
              <table className="w-full text-sm stack-mobile">
                <thead className="bg-gray-50 dark:bg-gray-800/60 border-b border-gray-200 dark:border-gray-800">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Nom</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Taille</th>
                    <th
                      onClick={() => {
                        if (assetSortField === 'purchase_price') {
                          setAssetSortAsc(!assetSortAsc)
                        } else {
                          setAssetSortField('purchase_price')
                          setAssetSortAsc(false)  // descending by default for prices
                        }
                      }}
                      className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700/50"
                    >
                      {i18n.equipment.section_purchase[lang]} {assetSortField === 'purchase_price' && (assetSortAsc ? '↑' : '↓')}
                    </th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">{i18n.equipment.section_resale[lang]}</th>
                    <th className="px-4 py-3 text-right font-semibold text-gray-700 dark:text-gray-300">{i18n.equipment.label_gain_loss[lang]}</th>
                    <th className="px-4 py-3 text-right font-semibold text-gray-700 dark:text-gray-300">
                      <button
                        onClick={() => {
                          if (assetSortField === 'purchase_date') {
                            setAssetSortAsc(!assetSortAsc)
                          } else {
                            setAssetSortField('purchase_date')
                            setAssetSortAsc(false)
                          }
                        }}
                        className="hover:bg-gray-100 dark:hover:bg-gray-700/50 px-2 py-1 rounded"
                      >
                        {i18n.common.label_date[lang]} {assetSortField === 'purchase_date' && (assetSortAsc ? '↑' : '↓')}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right font-semibold text-gray-700 dark:text-gray-300">{i18n.equipment.label_actions[lang]}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-800">
                  {assetRows.map(({ eq, gainLoss }) => {
                    const purchaseExpense = findExpense(eq.purchase_expense_id)
                    const saleExpense     = findExpense(eq.sale_expense_id)
                    return (
                      <tr key={eq.id}>
                        <td data-label="Nom" className="px-4 py-3 align-top">
                          <p className="font-medium text-gray-900 dark:text-gray-100">{eq.name}</p>
                          <p className="text-xs text-gray-400 dark:text-gray-400">{getCategoryLabel(eq.category, lang)}</p>
                          {!eq.is_active && <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-xs bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400">{i18n.equipment.label_sold_badge[lang]}</span>}
                        </td>
                        <td data-label="Taille" className="px-4 py-3 align-top text-xs text-gray-600 dark:text-gray-400">
                          {eq.size || '—'}
                        </td>
                        <td className="px-4 py-3 align-top">
                          {eq.purchase_price == null ? (
                            <span className="text-xs text-gray-400 dark:text-gray-400 italic">{i18n.equipment.msg_no_purchase_price[lang]}</span>
                          ) : (
                            <div className="text-xs space-y-1">
                              <p className="text-gray-900 dark:text-gray-100 font-medium">
                                {eq.purchase_price}€{eq.shipping_cost ? ` + ${eq.shipping_cost}€ port` : ''}
                                {eq.purchase_date ? ` · ${formatDate(eq.purchase_date)}` : ''}
                              </p>
                              {eq.supplier && <p className="text-gray-500 dark:text-gray-400">{eq.supplier}</p>}
                              {purchaseExpense ? (
                                <div className="flex items-center gap-2">
                                  <span className="text-green-700 dark:text-green-400">✓ {expenseLinkedText(purchaseExpense)}</span>
                                  <button onClick={() => updatePurchaseExpense(eq)} className="text-blue-600 dark:text-blue-400 hover:underline">
                                    ↻ {i18n.equipment.btn_update_expense[lang]}
                                  </button>
                                </div>
                              ) : (
                                <button onClick={() => createPurchaseExpense(eq)} className="text-blue-600 dark:text-blue-400 hover:underline">
                                  {i18n.equipment.btn_create_expense[lang]}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top">
                          {eq.sold_price == null ? (
                            <span className="text-xs text-gray-400 dark:text-gray-400">{i18n.equipment.label_in_fleet[lang]}</span>
                          ) : (
                            <div className="text-xs space-y-1">
                              <p className="text-gray-900 dark:text-gray-100 font-medium">
                                {eq.sold_price}€{eq.sold_date ? ` · ${formatDate(eq.sold_date)}` : ''}
                              </p>
                              {eq.sold_to && <p className="text-gray-500 dark:text-gray-400">{i18n.equipment.label_sold_to[lang]} : {eq.sold_to}</p>}
                              <p className={eq.sold_paid_date ? 'text-green-700 dark:text-green-400' : 'text-amber-600 dark:text-amber-400'}>
                                {eq.sold_paid_date ? `${i18n.equipment.label_sold_paid_date[lang]} ${formatDate(eq.sold_paid_date)}` : i18n.equipment.label_unpaid[lang]}
                              </p>
                              {saleExpense ? (
                                <div className="flex items-center gap-2">
                                  <span className="text-green-700 dark:text-green-400">✓ {expenseLinkedText(saleExpense)}</span>
                                  <button onClick={() => updateSaleExpense(eq)} className="text-blue-600 dark:text-blue-400 hover:underline">
                                    ↻ {i18n.equipment.btn_update_expense[lang]}
                                  </button>
                                </div>
                              ) : (
                                <button onClick={() => createSaleExpense(eq)} className="text-blue-600 dark:text-blue-400 hover:underline">
                                  {i18n.equipment.btn_create_expense[lang]}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right align-top text-xs text-gray-600 dark:text-gray-400">
                          {eq.purchase_date ? formatDate(eq.purchase_date) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right align-top">
                          {gainLoss == null ? (
                            <span className="text-xs text-gray-400 dark:text-gray-400">—</span>
                          ) : (
                            <span className={`font-bold ${gainLoss >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                              {gainLoss >= 0 ? '+' : ''}{Math.round(gainLoss)}€
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right align-top">
                          <button
                            onClick={() => { setSelectedEquipment(eq); setActiveTab('inventory'); openEditModal(eq) }}
                            className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 font-medium text-xs"
                          >
                            {i18n.common.btn_edit[lang]}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ─── EDIT MODAL ───────────────────────────────────────────────────────── */}
      {editModal.open && (
        <Modal onClose={() => setEditModal({ open: false, equipment: null, formData: {} })}>
          <div className="bg-white dark:bg-gray-900 rounded-lg shadow-lg w-full max-w-md max-h-[90vh] flex flex-col">
            <div className="flex justify-between items-center p-4 border-b dark:border-gray-800">
              <h3 className="font-bold text-gray-800 dark:text-gray-100">
                {editModal.equipment ? i18n.equipment.modal_edit_equipment[lang] : i18n.equipment.modal_new_equipment[lang]}
              </h3>
              <button
                onClick={() => setEditModal({ open: false, equipment: null, formData: {} })}
                className="text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-100 font-bold"
              >✕</button>
            </div>
            <div className="p-4 space-y-3 overflow-y-auto min-h-0">
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.common.label_name[lang]} *</label>
                <input
                  type="text"
                  value={editModal.formData.name || ''}
                  onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, name: e.target.value } }))}
                  className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                  data-autofocus
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_category[lang]} *</label>
                  <select
                    value={editModal.formData.category || 'kite'}
                    onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, category: e.target.value as EquipmentCategory } }))}
                    className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                  >
                    <option value="kite">{i18n.equipment.category_kite[lang]}</option>
                    <option value="board">{i18n.equipment.category_board[lang]}</option>
                    <option value="surfboard">{i18n.equipment.category_surfboard[lang]}</option>
                    <option value="foilboard">{i18n.equipment.category_foilboard[lang]}</option>
                    <option value="paddle">{i18n.equipment.category_paddle[lang]}</option>
                    <option value="wing">{i18n.equipment.category_wing[lang]}</option>
                    <option value="bar">{i18n.equipment.category_bar[lang]}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_condition[lang]} *</label>
                  <select
                    value={editModal.formData.condition || 'new'}
                    onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, condition: e.target.value as EquipmentCondition } }))}
                    className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                  >
                    <option value="new">{i18n.equipment.condition_new[lang]}</option>
                    <option value="good">{i18n.equipment.condition_good[lang]}</option>
                    <option value="fair">{i18n.equipment.condition_fair[lang]}</option>
                    <option value="damaged">{i18n.equipment.condition_damaged[lang]}</option>
                    <option value="retired">{i18n.equipment.condition_retired[lang]}</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_brand[lang]}</label>
                  <input
                    type="text"
                    value={editModal.formData.brand || ''}
                    onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, brand: e.target.value || null } }))}
                    className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Taille</label>
                  <input
                    type="text"
                    value={editModal.formData.size || ''}
                    onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, size: e.target.value || null } }))}
                    className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Année</label>
                <input
                  type="number"
                  value={editModal.formData.year || ''}
                  onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, year: e.target.value ? parseInt(e.target.value) : null } }))}
                  className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.common.label_notes[lang]}</label>
                <input
                  type="text"
                  value={editModal.formData.notes || ''}
                  onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, notes: e.target.value || null } }))}
                  className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                />
              </div>
              <div className="pt-2 border-t dark:border-gray-800">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2">{i18n.equipment.section_purchase[lang]}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_purchase_price[lang]}</label>
                    <input
                      type="number" step="any"
                      value={editModal.formData.purchase_price ?? ''}
                      onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, purchase_price: e.target.value ? parseFloat(e.target.value) : null } }))}
                      className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_purchase_date[lang]}</label>
                    <input
                      type="date"
                      value={editModal.formData.purchase_date ?? ''}
                      onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, purchase_date: e.target.value || null } }))}
                      className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 mt-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_shipping_cost[lang]}</label>
                    <input
                      type="number" step="any"
                      value={editModal.formData.shipping_cost ?? ''}
                      onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, shipping_cost: e.target.value ? parseFloat(e.target.value) : null } }))}
                      className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_supplier[lang]}</label>
                    <input
                      type="text"
                      value={editModal.formData.supplier ?? ''}
                      onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, supplier: e.target.value || null } }))}
                      className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                    />
                  </div>
                </div>
                <div className="mt-3">
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_purchase_comment[lang]}</label>
                  <input
                    type="text"
                    value={editModal.formData.purchase_comment ?? ''}
                    onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, purchase_comment: e.target.value || null } }))}
                    className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                  />
                </div>
              </div>

              <div className="pt-2 border-t dark:border-gray-800">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2">{i18n.equipment.section_resale[lang]}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_sold_price[lang]}</label>
                    <input
                      type="number" step="any"
                      value={editModal.formData.sold_price ?? ''}
                      onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, sold_price: e.target.value ? parseFloat(e.target.value) : null } }))}
                      className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_sold_date[lang]}</label>
                    <input
                      type="date"
                      value={editModal.formData.sold_date ?? ''}
                      onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, sold_date: e.target.value || null } }))}
                      className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 mt-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_sold_to[lang]}</label>
                    <input
                      type="text"
                      value={editModal.formData.sold_to ?? ''}
                      onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, sold_to: e.target.value || null } }))}
                      className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{i18n.equipment.label_sold_paid_date[lang]}</label>
                    <input
                      type="date"
                      value={editModal.formData.sold_paid_date ?? ''}
                      onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, sold_paid_date: e.target.value || null } }))}
                      className="w-full text-sm border dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded px-2 py-1.5"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editModal.formData.is_active ?? true}
                  onChange={e => setEditModal(prev => ({ ...prev, formData: { ...prev.formData, is_active: e.target.checked } }))}
                  id="is_active"
                  className="rounded dark:bg-gray-800 dark:border-gray-600"
                />
                <label htmlFor="is_active" className="text-sm font-medium text-gray-600 dark:text-gray-400">{i18n.equipment.label_active[lang]}</label>
              </div>
              <div className="flex gap-2 pt-2 pb-1 border-t dark:border-gray-800 sticky bottom-0 bg-white dark:bg-gray-900">
                <button
                  onClick={() => setEditModal({ open: false, equipment: null, formData: {} })}
                  className="flex-1 px-3 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded font-medium text-sm"
                >
                  {i18n.common.btn_cancel[lang]}
                </button>
                <button
                  onClick={saveEquipment}
                  disabled={saving}
                  className="flex-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded font-medium text-sm disabled:opacity-60"
                >
                  {saving ? 'Enregistrement…' : i18n.common.btn_save[lang]}
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

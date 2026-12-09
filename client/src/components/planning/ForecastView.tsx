import { useEffect, useMemo, useRef, useState } from 'react'
import { sortKitesBySize } from '../../utils/kiteSort'
import { defaultInstructorId } from '../../utils/defaultInstructor'
import type {
  Lesson, LessonType, EquipmentRental, RentalSlot, Instructor, Equipment, Booking, BookingParticipant, Client,
  Agency, AgencyBillingLine, PriceItem, PriceTier, PlannedLesson, PlannedRental, RentalType, Lang,
} from '../../types/database'
import { rentalBillable } from '../../types/database'
import { currentInstructorRate, resolveLessonRate, agencyMarker } from '../accounting/utils'
import { toISODate as dateToISO, addDays, localeTag, fmtDateShort } from '../../utils/dates'
import { isInCountryOn, isOnSiteOn, searchClients, suggestedLessonRate } from '../../utils/dayVisitor'
import type { WalkInRequest } from './walkInSave'
import { readLocal, writeLocal } from '../../utils/safeStorage'
import { useLanguage } from '../../contexts/LanguageContext'
import { useTable } from '../../hooks/useSupabase'
import { supabase } from '../../lib/supabase'
import { i18n } from '../../data/i18n'
import { RENTAL_TYPES, type RentalKind } from './rentalTypes'
import Modal from '../common/Modal'
import { notifyError, notifyInfo } from '../../lib/notify'
import { askConfirm } from '../../lib/confirm'

// Forecast = the ORGANISING sandbox. What is placed here is a plan: it lives in
// `planned_lessons` / `planned_rentals`, which nothing in accounting, payroll or
// the hour counters reads. Daily (`lessons`, `equipment_rentals`) stays the figures
// of what actually happened; "Export to Daily" is the one bridge between the two
// (prices and pay are frozen at that moment, exactly as when typed in Daily).

// ─── Constants ────────────────────────────────────────────────────────────────

const SLOT_H = 36        // px per 30-min slot
const END_HOUR = 19      // grid always ends at 19:00
const TIME_COL_W = 48    // px for the time label column

const LESSON_CFG: Record<LessonType, { bg: string; border: string; text: string; badge: string; bar: string }> = {
  private:    { bg: 'bg-purple-100 dark:bg-purple-900/30', border: 'border-purple-400 dark:border-purple-700', text: 'text-purple-900 dark:text-purple-400', badge: 'bg-purple-500 text-white', bar: 'border-purple-500' },
  group:      { bg: 'bg-green-100 dark:bg-green-900/30',  border: 'border-green-400 dark:border-green-700',  text: 'text-green-900 dark:text-green-400',  badge: 'bg-green-500 text-white',  bar: 'border-green-500'  },
  supervision:{ bg: 'bg-blue-100 dark:bg-blue-900/30',   border: 'border-blue-400 dark:border-blue-700',   text: 'text-blue-900 dark:text-blue-400',   badge: 'bg-blue-500 text-white',   bar: 'border-blue-500'   },
}

const TYPES: LessonType[] = ['private', 'group', 'supervision']
const SHOW_ACTUAL_KEY = 'forecast_show_actual'
const MOBILE_VIEW_KEY = 'forecast_mobile_view'
const M_SLOT_H = 30      // px per 30-min slot on the phone grid
const M_TIME_W = 36      // px for the phone grid's time column

// ─── Helpers ─────────────────────────────────────────────────────────────────

// Calendar-day helpers live in utils/dates — never `.toISOString()` on a date
// the user thinks of as a day (it shifts a day back east of Greenwich).

function timeToSlot(time: string, startHour: number): number {
  const [h, m] = time.split(':').map(Number)
  return (h - startHour) * 2 + (m >= 30 ? 1 : 0)
}

function slotToTime(slot: number, startHour: number): string {
  const total = startHour * 60 + slot * 30
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function formatDate(d: Date, lang: Lang): string {
  return d.toLocaleDateString(localeTag(lang), { weekday: 'long', day: 'numeric', month: 'long' })
}

function lessonTypeLabel(t: LessonType, lang: Lang): string {
  return {
    private:     i18n.planning.lesson_type_private[lang],
    group:       i18n.planning.lesson_type_group[lang],
    supervision: i18n.planning.lesson_type_supervision[lang],
  }[t]
}

function initialsOf(first?: string | null, last?: string | null): string {
  return `${first?.charAt(0) ?? ''}${last?.charAt(0) ?? ''}`.toUpperCase()
}

/** 1.5 → "1.5", 2 → "2": no trailing zeros, no float noise. */
const fmtH = (n: number) => `${Number(n.toFixed(2))}`

/** Side-by-side lanes for lessons that overlap in time (a supervision next to a
 *  private lesson, say) — without it the later card hides the earlier one. */
function lanesFor<T extends { start_time: string; duration_hours: number }>(items: T[]) {
  const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0) }
  type Out = { item: T; start: number; end: number; lane: number; lanes: number }
  const sorted = [...items].sort((a, b) => toMin(a.start_time) - toMin(b.start_time))
  const out: Out[] = []
  let cluster: Out[] = []
  let clusterEnd = -1
  const flush = () => {
    const n = Math.max(1, ...cluster.map(c => c.lane + 1))
    cluster.forEach(c => { c.lanes = n })
    out.push(...cluster)
    cluster = []
  }
  for (const item of sorted) {
    const start = toMin(item.start_time)
    const end = start + Math.round(item.duration_hours * 60)
    if (cluster.length && start >= clusterEnd) flush()
    const used = new Set(cluster.filter(c => c.end > start).map(c => c.lane))
    let lane = 0
    while (used.has(lane)) lane++
    cluster.push({ item, start, end, lane, lanes: 1 })
    clusterEnd = cluster.length === 1 ? end : Math.max(clusterEnd, end)
  }
  flush()
  return out
}

/** Lesson.participant_ids and rental participant ids point to BookingParticipant
 *  rows, not to Client rows (see the Lesson type). */
function shortName(p: BookingParticipant | undefined): string {
  if (!p) return '—'
  return `${p.first_name} ${p.last_name ? p.last_name.charAt(0) + '.' : ''}`.trim()
}

const RENTAL_ICON: Record<string, string> = Object.fromEntries(RENTAL_TYPES.map(r => [r.key, r.icon]))
const RENTAL_LABEL: Record<string, string> = Object.fromEntries(RENTAL_TYPES.map(r => [r.key, r.label]))
const RENTAL_KINDS = RENTAL_TYPES.map(r => r.key as string)

function bookingLabel(b: Booking | undefined): string {
  if (!b) return '—'
  const name = b.client ? `${b.client.first_name} ${b.client.last_name}`.trim() : ''
  return `#${String(b.booking_number).padStart(3, '0')}${name ? ' ' + name : ''}`
}

// ─── Guest picker: chips grouped by booking ───────────────────────────────────
// One chip per traveller, under their booking — so "this guest or the other one
// of the same booking" is a single tap, and a group lesson can mix bookings.

interface GuestPickerProps {
  participants: BookingParticipant[]
  bookings: Booking[]
  selectedIds: string[]
  multi: boolean
  /** hours already planned / done that day, per participant, to spread the load */
  hoursByParticipant: Map<string, number>
  onToggle: (id: string) => void
  /** The day of the plan — tags the bookings in the country but not lodged. */
  date: string
}

/** "✈️ not lodged · check-in 09/11" for a booking in the country but not with
 *  us that day (utils/dayVisitor.ts isInCountryOn), null otherwise. */
function notLodgedTag(b: Booking | undefined, date: string, lang: Lang): string | null {
  if (!b || !isInCountryOn(b, date)) return null
  return b.check_in > date
    ? `✈️ ${i18n.planning.tag_not_lodged_until[lang]} ${fmtDateShort(b.check_in)}`
    : `✈️ ${i18n.planning.tag_not_lodged_since[lang]} ${fmtDateShort(b.check_out)}`
}

/** Guests of the bookings in the country but not lodged that day. */
function inCountryParticipants(bookings: Booking[], participants: BookingParticipant[], date: string): BookingParticipant[] {
  const ids = new Set(bookings.filter(b => isInCountryOn(b, date)).map(b => b.id))
  return participants.filter(p => ids.has(p.booking_id))
}

function GuestPicker({ participants, bookings, selectedIds, multi, hoursByParticipant, onToggle, date }: GuestPickerProps) {
  const { lang } = useLanguage()
  const groups = useMemo(() => {
    const m = new Map<string, BookingParticipant[]>()
    for (const p of participants) m.set(p.booking_id, [...(m.get(p.booking_id) ?? []), p])
    return [...m.entries()]
      .map(([bid, ps]) => ({ booking: bookings.find(b => b.id === bid), ps }))
      .sort((a, b) => (a.booking?.booking_number ?? 0) - (b.booking?.booking_number ?? 0))
  }, [participants, bookings])

  if (groups.length === 0) {
    return <p className="text-xs text-gray-400 dark:text-gray-400 italic">No guest on site that day.</p>
  }

  return (
    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
      {groups.map(({ booking, ps }) => (
        <div key={booking?.id ?? ps[0].booking_id}>
          <div className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1">
            {bookingLabel(booking)}
            {notLodgedTag(booking, date, lang) && <span className="ml-1.5 font-medium text-amber-700 dark:text-amber-400">{notLodgedTag(booking, date, lang)}</span>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ps.map(p => {
              const on = selectedIds.includes(p.id)
              const h = hoursByParticipant.get(p.id) ?? 0
              return (
                <button key={p.id} type="button" onClick={() => onToggle(p.id)}
                  aria-pressed={on}
                  className={`px-2.5 py-1 rounded-full border text-xs font-medium transition-colors ${
                    on
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-white dark:bg-gray-900 border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                  }`}>
                  {p.first_name}{p.last_name ? ` ${p.last_name.charAt(0)}.` : ''}
                  {h > 0 && <span className={`ml-1 ${on ? 'text-blue-100' : 'text-gray-400 dark:text-gray-500'}`}>{fmtH(h)}h</span>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      {multi && <p className="text-[11px] text-gray-400 dark:text-gray-500">Group: tap several guests, from one booking or several.</p>}
    </div>
  )
}

// ─── Walk-in client picker ────────────────────────────────────────────────────
// A walk-in is an ordinary client; their visit (a day-visitor booking) is only
// created when the plan is exported, by the same code as Daily's 🚶 button.

interface WalkInPickerProps {
  clients: Client[]
  value: string | null
  onChange: (id: string | null) => void
}

function WalkInClientPicker({ clients, value, onChange }: WalkInPickerProps) {
  const [q, setQ] = useState('')
  const picked = value ? clients.find(c => c.id === value) : undefined
  const found = useMemo(() => (q.trim().length >= 2 ? searchClients(clients, q) : []), [clients, q])
  const field = 'w-full text-sm border border-gray-300 dark:border-gray-700 rounded px-2 py-1.5 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100'

  if (picked) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-sm">
        <span className="font-medium text-emerald-900 dark:text-emerald-300 truncate">
          🚶 {picked.first_name} {picked.last_name}
          {picked.custom_lesson_rate != null && <span className="ml-2 text-xs font-normal">{picked.custom_lesson_rate} €/h</span>}
        </span>
        <button type="button" onClick={() => onChange(null)} className="text-gray-500 hover:text-red-600 dark:hover:text-red-400" title="Remove">✕</button>
      </div>
    )
  }
  return (
    <div>
      <input type="text" value={q} onChange={e => setQ(e.target.value)} className={field}
        placeholder="🚶 Walk-in: search a client (2+ letters)" />
      {q.trim().length >= 2 && (
        <div className="mt-1 max-h-36 overflow-y-auto rounded border border-gray-200 dark:border-gray-800 divide-y divide-gray-100 dark:divide-gray-800">
          {found.length === 0
            ? <p className="px-2 py-1.5 text-xs italic text-gray-400">No client found. Create them from Daily's 🚶 Walk-in, or put the name in the notes.</p>
            : found.map(c => (
              <button key={c.id} type="button" onClick={() => { onChange(c.id); setQ('') }}
                className="w-full text-left px-2 py-1.5 text-sm hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200">
                {c.first_name} {c.last_name}
                {c.phone && <span className="ml-2 text-xs text-gray-400">{c.phone}</span>}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

// ─── Lesson modal (add + edit) ────────────────────────────────────────────────

interface LessonModalProps {
  lesson: PlannedLesson | null              // null = new
  date: string
  startHour: number
  totalSlots: number
  initialInstructorId: string
  initialSlot: number
  /** New lesson only: pre-picked type / duration (the "+ supervision" shortcut). */
  initialType?: LessonType
  initialDuration?: number
  instructors: Instructor[]
  bookings: Booking[]
  bookingParticipants: BookingParticipant[]
  clients: Client[]
  hoursByParticipant: Map<string, number>
  onSave: (draft: Omit<PlannedLesson, 'id' | 'exported_at' | 'booking_id'>, id: string | null) => void
  onDelete: (id: string) => void
  onExport: (l: PlannedLesson) => void
  onClose: () => void
}

function LessonModal({
  lesson, date, startHour, totalSlots, initialInstructorId, initialSlot, initialType, initialDuration, instructors, bookings,
  bookingParticipants, clients, hoursByParticipant, onSave, onDelete, onExport, onClose,
}: LessonModalProps) {
  const { lang } = useLanguage()
  const [type, setType]       = useState<LessonType>(lesson?.type ?? initialType ?? 'private')
  const [ids, setIds]         = useState<string[]>(lesson?.participant_ids ?? [])
  const [instrId, setInstrId] = useState(lesson?.instructor_id ?? initialInstructorId)
  const [time, setTime]       = useState(lesson ? lesson.start_time.slice(0, 5) : slotToTime(Math.max(0, Math.min(totalSlots - 1, initialSlot)), startHour))
  const [dur, setDur]         = useState(lesson?.duration_hours ?? initialDuration ?? 1)
  const [notes, setNotes]     = useState(lesson?.notes ?? '')
  const [showAll, setShowAll] = useState(false)
  const [inCountry, setInCountry] = useState(false)
  const [clientId, setClientId] = useState<string | null>(lesson?.client_id ?? null)

  const exported = !!lesson?.exported_at
  const inCountryCount = useMemo(() => inCountryParticipants(bookings, bookingParticipants, date).length, [bookings, bookingParticipants, date])

  // Guests on site that day, plus whoever is already picked (so an edit never
  // silently hides the person it is about). "In the country" adds the guests
  // in Mozambique but not lodged yet / anymore; "Show all" escapes to everyone.
  const candidates = useMemo(() => {
    if (showAll) return bookingParticipants
    const onSite = new Set(bookings.filter(b => isOnSiteOn(b, date) || (inCountry && isInCountryOn(b, date))).map(b => b.id))
    return bookingParticipants.filter(p => onSite.has(p.booking_id) || ids.includes(p.id))
  }, [showAll, inCountry, bookings, bookingParticipants, date, ids])

  function toggle(id: string) {
    setClientId(null)   // a lesson is for booked guests OR for a walk-in client
    if (type !== 'group') { setIds(cur => (cur[0] === id ? [] : [id])); return }
    setIds(cur => cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id])
  }

  function changeType(t: LessonType) {
    setType(t)
    if (t !== 'group') setIds(cur => cur.slice(0, 1))
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    onSave({ date, start_time: time, duration_hours: dur, type, instructor_id: instrId, participant_ids: ids, client_id: clientId, notes: notes.trim() || null }, lesson?.id ?? null)
  }

  const field = 'w-full text-sm border border-gray-300 dark:border-gray-700 rounded px-2 py-1.5 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100'
  const label = 'block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1'

  return (
    <Modal onClose={onClose}>
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow-lg w-full max-w-md max-h-[92vh] overflow-y-auto">
        <div className="flex justify-between items-center p-4 border-b border-gray-200 dark:border-gray-800">
          <h3 className="font-bold text-gray-800 dark:text-gray-200">
            {lesson ? i18n.planning.title_edit_lesson[lang] : i18n.planning.title_new_lesson[lang]} · <span className="font-normal capitalize">{formatDate(new Date(date + 'T00:00:00'), lang)}</span>
          </h3>
          <button onClick={onClose} className="text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 font-bold text-lg">✕</button>
        </div>

        {exported ? (
          <div className="p-4 space-y-3">
            <p className="text-sm text-gray-700 dark:text-gray-300">
              ✓ This lesson is already in <b>Daily</b>. Editing the plan would no longer change it — change it in Daily.
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="flex-1 px-3 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded font-medium text-sm">{i18n.common.btn_cancel[lang]}</button>
              <button type="button" onClick={() => lesson && onDelete(lesson.id)}
                className="px-3 py-2 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40 rounded font-medium text-sm">Remove from plan</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="p-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={label}>Type</label>
                <select value={type} onChange={e => changeType(e.target.value as LessonType)} className={field}>
                  {TYPES.map(t => <option key={t} value={t}>{lessonTypeLabel(t, lang)}</option>)}
                </select>
              </div>
              <div>
                <label className={label}>Instructor</label>
                <select value={instrId} onChange={e => setInstrId(e.target.value)} className={field}>
                  {instructors.map(i => <option key={i.id} value={i.id}>{i.first_name} {i.last_name}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={label}>{i18n.planning.label_start[lang]}</label>
                <select value={time} onChange={e => setTime(e.target.value)} className={field}>
                  {Array.from({ length: totalSlots }, (_, i) => slotToTime(i, startHour)).map(t => <option key={t} value={t}>{t}</option>)}
                  {!Array.from({ length: totalSlots }, (_, i) => slotToTime(i, startHour)).includes(time) && <option value={time}>{time}</option>}
                </select>
              </div>
              <div>
                <label className={label}>Duration</label>
                <select value={dur} onChange={e => setDur(+e.target.value)} className={field}>
                  {/* A plan is only a forecast: longer sessions than a lesson happen. */}
                  {[...new Set([...Array.from({ length: 20 }, (_, i) => (i + 1) / 2), dur])].sort((a, b) => a - b)
                    .map(h => <option key={h} value={h}>{h}h</option>)}
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className={`${label} mb-0`}>{type === 'group' ? 'Guests' : 'Guest'}{ids.length > 0 && ` · ${ids.length}`}</label>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400 cursor-pointer">
                    <input type="checkbox" checked={inCountry} onChange={e => setInCountry(e.target.checked)} />
                    {inCountryCount > 0 ? `${i18n.planning.label_show_in_country[lang]} (${inCountryCount})` : i18n.planning.label_show_in_country[lang]}
                  </label>
                  <label className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400 cursor-pointer">
                    <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />
                    {i18n.planning.label_show_all_guests[lang]}
                  </label>
                </div>
              </div>
              <GuestPicker participants={candidates} bookings={bookings} selectedIds={ids} date={date}
                multi={type === 'group'} hoursByParticipant={hoursByParticipant} onToggle={toggle} />
              {ids.length === 0 && !clientId && (
                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">No guest yet — fine for a plan, but it can't be exported to Daily without one.</p>
              )}
              {type !== 'group' && (
                <div className="mt-2">
                  <WalkInClientPicker clients={clients} value={clientId}
                    onChange={id => { setClientId(id); if (id) setIds([]) }} />
                </div>
              )}
            </div>

            <div>
              <label className={label}>Notes</label>
              <input type="text" value={notes} onChange={e => setNotes(e.target.value)} className={field} placeholder="Optional" />
            </div>

            <div className="flex gap-2 pt-2 border-t border-gray-200 dark:border-gray-800">
              {lesson && (
                <button type="button" onClick={() => onDelete(lesson.id)}
                  className="px-3 py-2 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40 rounded font-medium text-sm">✕</button>
              )}
              <button type="button" onClick={onClose}
                className="flex-1 px-3 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded font-medium text-sm">{i18n.common.btn_cancel[lang]}</button>
              {lesson && (
                <button type="button" onClick={() => onExport(lesson)}
                  className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 rounded font-medium text-sm">→ Daily</button>
              )}
              <button type="submit"
                className="flex-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded font-medium text-sm">
                {lesson ? 'Save' : i18n.common.btn_add[lang]}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}

// ─── Rentals panel ────────────────────────────────────────────────────────────

interface RentalsPanelProps {
  date: string
  plan: PlannedRental[]
  actual: EquipmentRental[]
  showActual: boolean
  equipment: Equipment[]
  bookings: Booking[]
  bookingParticipants: BookingParticipant[]
  clients: Client[]
  onAdd: (r: Omit<PlannedRental, 'id' | 'exported_at' | 'booking_id'>) => void
  onDelete: (id: string) => void
  onExport: (r: PlannedRental) => void
  /** 3-day view: the panel sits under its day's grid instead of beside it. */
  compact?: boolean
}

function RentalsPanel({ date, plan, actual, showActual, equipment, bookings, bookingParticipants, clients, onAdd, onDelete, onExport, compact }: RentalsPanelProps) {
  const { lang } = useLanguage()
  const [showForm, setShowForm]   = useState(false)
  const [showAll, setShowAll]     = useState(false)
  const [inCountry, setInCountry] = useState(false)
  const [participantId, setPid]   = useState('')
  const [clientId, setClientId]   = useState<string | null>(null)
  const [type, setType]           = useState<RentalKind>('kite')
  const [slot, setSlot]           = useState<RentalSlot>('full_day')
  const [equipmentId, setEquip]   = useState('')
  const [notes, setNotes]         = useState('')

  const guests = useMemo(() => {
    if (showAll) return bookingParticipants
    const onSite = new Set(bookings.filter(b => isOnSiteOn(b, date) || (inCountry && isInCountryOn(b, date))).map(b => b.id))
    return bookingParticipants.filter(p => onSite.has(p.booking_id))
  }, [showAll, inCountry, bookings, bookingParticipants, date])
  const inCountryCount = useMemo(() => inCountryParticipants(bookings, bookingParticipants, date).length, [bookings, bookingParticipants, date])

  const groups = useMemo(() => {
    const m = new Map<string, BookingParticipant[]>()
    for (const p of guests) m.set(p.booking_id, [...(m.get(p.booking_id) ?? []), p])
    return [...m.entries()]
      .map(([bid, ps]) => ({ booking: bookings.find(b => b.id === bid), ps }))
      .sort((a, b) => (a.booking?.booking_number ?? 0) - (b.booking?.booking_number ?? 0))
  }, [guests, bookings])

  const gearFiltered = equipment.filter(e => e.is_active && (type === 'full' ? e.category === 'kite' : e.category === type))
  const gearOptions = type === 'full' || type === 'kite' ? sortKitesBySize(gearFiltered) : gearFiltered
  const slots: { key: RentalSlot; label: string }[] = [
    { key: 'morning',   label: i18n.planning.slot_morning[lang] },
    { key: 'afternoon', label: i18n.planning.slot_afternoon[lang] },
    { key: 'full_day',  label: i18n.planning.slot_full_day[lang] },
  ]
  const nameOf = (id: string | null) => shortName(bookingParticipants.find(p => p.id === id))
  const walkInName = (id: string | null) => {
    const c = id ? clients.find(x => x.id === id) : undefined
    return c ? `🚶 ${c.first_name} ${c.last_name ? c.last_name.charAt(0) + '.' : ''}`.trim() : '—'
  }
  const gearName = (id: string | null) => equipment.find(e => e.id === id)?.name

  function submit(e: React.FormEvent) {
    e.preventDefault()
    onAdd({
      date, slot, rental_type: type as PlannedRental['rental_type'],
      equipment_id: type === 'free' || type === 'full' ? null : (equipmentId || null),
      participant_id: participantId || null,
      client_id: participantId ? null : clientId,
      notes: notes.trim() || null,
    })
    setNotes(''); setEquip(''); setClientId(null); setShowForm(false)
  }

  const field = 'w-full text-xs border border-gray-300 dark:border-gray-700 rounded px-1.5 py-1 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100'

  return (
    <div className={`${compact ? 'w-full' : 'w-full md:w-60 md:shrink-0'} flex flex-col gap-3`}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-gray-700 dark:text-gray-300">📦 {i18n.planning.section_rentals[lang]}</h3>
        <button onClick={() => setShowForm(v => !v)}
          className="text-xs px-2 py-0.5 rounded border border-dashed border-amber-400 dark:border-amber-700 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40">
          + {i18n.common.btn_add[lang]}
        </button>
      </div>

      {showForm && (
        <form onSubmit={submit} className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg p-2 space-y-1.5">
          <select value={participantId} onChange={e => { setPid(e.target.value); if (e.target.value) setClientId(null) }} className={field}>
            <option value="">— guest (optional) —</option>
            {groups.map(({ booking, ps }) => (
              <optgroup key={booking?.id ?? ps[0].booking_id} label={[bookingLabel(booking), notLodgedTag(booking, date, lang)].filter(Boolean).join(' · ')}>
                {ps.map(p => <option key={p.id} value={p.id}>{p.first_name} {p.last_name ?? ''}</option>)}
              </optgroup>
            ))}
          </select>
          <label className="flex items-center gap-1 text-[11px] text-gray-600 dark:text-gray-400 cursor-pointer">
            <input type="checkbox" checked={inCountry} onChange={e => setInCountry(e.target.checked)} />
            {inCountryCount > 0 ? `${i18n.planning.label_show_in_country[lang]} (${inCountryCount})` : i18n.planning.label_show_in_country[lang]}
          </label>
          <label className="flex items-center gap-1 text-[11px] text-gray-600 dark:text-gray-400 cursor-pointer">
            <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} /> {i18n.planning.label_show_all_guests[lang]}
          </label>
          {!participantId && <WalkInClientPicker clients={clients} value={clientId} onChange={setClientId} />}
          <select value={type} onChange={e => { setType(e.target.value as RentalKind); setEquip('') }} className={field}>
            {RENTAL_TYPES.map(r => <option key={r.key} value={r.key}>{r.icon} {r.label}</option>)}
          </select>
          {gearOptions.length > 0 && type !== 'free' && (
            <select value={equipmentId} onChange={e => setEquip(e.target.value)} className={field}>
              <option value="">Any available</option>
              {gearOptions.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          )}
          <select value={slot} onChange={e => setSlot(e.target.value as RentalSlot)} className={field}>
            {slots.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <input type="text" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes (optional)" className={field} />
          <div className="flex gap-1">
            <button type="button" onClick={() => setShowForm(false)}
              className="flex-1 text-xs py-1 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded">{i18n.common.btn_cancel[lang]}</button>
            <button type="submit" className="flex-1 text-xs py-1 bg-amber-500 hover:bg-amber-600 text-white rounded font-medium">{i18n.common.btn_add[lang]}</button>
          </div>
        </form>
      )}

      {slots.map(s => {
        const items = plan.filter(r => r.slot === s.key)
        if (items.length === 0) return null
        return (
          <div key={s.key}>
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">{s.label}</div>
            <div className="space-y-1">
              {items.map(r => (
                <div key={r.id} className={`flex items-start justify-between gap-1 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded px-2 py-1.5 text-xs ${r.exported_at ? 'opacity-60' : ''}`}>
                  <div className="min-w-0">
                    <div className="font-semibold text-amber-900 dark:text-amber-400">
                      {RENTAL_ICON[r.rental_type] ?? '📦'} {RENTAL_LABEL[r.rental_type] ?? r.rental_type}
                      {r.exported_at && <span className="ml-1 text-emerald-700 dark:text-emerald-400">✓ Daily</span>}
                    </div>
                    <div className="text-amber-700 dark:text-amber-400 truncate">{r.participant_id ? nameOf(r.participant_id) : r.client_id ? walkInName(r.client_id) : '—'}</div>
                    {gearName(r.equipment_id) && <div className="text-[10px] text-amber-700/80 dark:text-amber-400/80 truncate">{gearName(r.equipment_id)}</div>}
                    {r.notes && <div className="text-[10px] italic text-amber-800 dark:text-amber-400 truncate">{r.notes}</div>}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    {!r.exported_at && (
                      <button onClick={() => onExport(r)} title="Export to Daily"
                        className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 font-bold">→</button>
                    )}
                    <button onClick={() => onDelete(r.id)} title="Remove from plan"
                      className="text-gray-400 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400">✕</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      })}

      {plan.length === 0 && !showForm && (
        <p className="text-xs text-gray-400 dark:text-gray-400 italic">{i18n.planning.msg_no_rentals_planned[lang]}</p>
      )}

      {showActual && actual.length > 0 && (
        <div className="pt-2 border-t border-dashed border-gray-300 dark:border-gray-700">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500 mb-1">In Daily</div>
          <div className="space-y-1">
            {actual.map(r => {
              const eq = equipment.find(e => e.id === r.equipment_id)
              return (
                <div key={r.id} className="border border-dashed border-gray-300 dark:border-gray-700 rounded px-2 py-1 text-xs text-gray-600 dark:text-gray-400">
                  <div className="font-medium">{RENTAL_ICON[eq?.category ?? 'free'] ?? '📦'} {eq?.name ?? RENTAL_LABEL.free}</div>
                  <div className="truncate">{r.participant_id ? nameOf(r.participant_id) : '—'}</div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

interface ForecastViewProps {
  lessons: Lesson[]                // Daily — the truth, only read here (and written by export)
  rentals: EquipmentRental[]
  instructors: Instructor[]
  equipment: Equipment[]
  bookings: Booking[]
  agencies: Agency[]
  agencyBillingLines: AgencyBillingLine[]
  bookingParticipants: BookingParticipant[]
  priceItems: PriceItem[]
  priceTiers: PriceTier[]
  clients: Client[]
  /** Resolve true once saved — the plan row is stamped exported only then. */
  onAddLesson: (l: Omit<Lesson, 'id'>) => Promise<boolean>
  onAddRental: (r: Omit<EquipmentRental, 'id'>) => Promise<boolean>
  /** Walk-in path: client → visit → lesson/rental, the same handler as Daily's 🚶 button. */
  onAddWalkIn: (req: WalkInRequest) => Promise<boolean>
  // ── 3-day view (set by `ForecastView` below, never by the caller) ──
  /** Pins the day: the component shows it without its own date navigation. */
  fixedDate?: Date
  /** One column of the 3-day view: narrower columns, rentals under the grid, no banner. */
  compact?: boolean
  /** Owned by the 3-day header, so the toggle is shared by the three days. */
  showActualOverride?: boolean
  /** Shared clipboard: copy on one day, paste on another. */
  clipCtl?: { clip: Clip | null; setClip: (c: Clip | null) => void }
}

/** A stand-in participant: lets `resolveLessonRate` count a regular's past visits
 *  toward the tier thresholds before this visit exists (same trick as WalkInForm). */
const PROBE_PARTICIPANT = '__walkin_probe__'

type Clip = { from: string; lessons: Omit<PlannedLesson, 'id' | 'exported_at' | 'date'>[]; rentals: Omit<PlannedRental, 'id' | 'exported_at' | 'date'>[] }

function ForecastDay({
  lessons, rentals, instructors, equipment, bookings, agencies, agencyBillingLines,
  bookingParticipants, priceItems, priceTiers, clients, onAddLesson, onAddRental, onAddWalkIn,
  fixedDate, compact = false, showActualOverride, clipCtl,
}: ForecastViewProps) {
  const { lang } = useLanguage()
  const today = new Date()

  const [ownDate, setSelectedDate]      = useState<Date>(() => addDays(today, 1))
  const selectedDate                    = fixedDate ?? ownDate
  const [startHour, setStartHour]       = useState(8)
  const [ownShowActual, setShowActual]  = useState(() => readLocal(SHOW_ACTUAL_KEY) === '1')
  const showActual                      = showActualOverride ?? ownShowActual
  const [ownClip, setOwnClip]           = useState<Clip | null>(null)
  const clip                            = clipCtl ? clipCtl.clip : ownClip
  const setClip                         = clipCtl ? clipCtl.setClip : setOwnClip
  const [mobileList, setMobileList]    = useState(() => readLocal(MOBILE_VIEW_KEY) === 'list')
  const [busy, setBusy]                 = useState(false)

  // Modals
  const [modal, setModal] = useState<{
    lesson: PlannedLesson | null; instructorId: string; slot: number
    /** "+ supervision" on a card: a new lesson at the same time, same instructor */
    preset?: { type: LessonType; duration: number }
  } | null>(null)

  // Drag state (plan cards only)
  const [dragLesson, setDragLesson]   = useState<PlannedLesson | null>(null)
  const [dragMode, setDragMode]       = useState<'move' | 'resize'>('move')
  const [dragPreview, setDragPreview] = useState<{ instructorId: string; startSlot: number; durationSlots: number } | null>(null)
  const dragStartY    = useRef(0)
  const dragStartSlot = useRef(0)
  const dragStartDur  = useRef(0)
  const justDragged   = useRef(false)
  const gridRef       = useRef<HTMLDivElement>(null)
  // Touch: a card is only picked up after a long press (see startDrag), so a
  // swipe that happens to start on a card scrolls instead of rewriting a lesson.
  const pressTimer    = useRef<number | null>(null)
  const pressArmed    = useRef(false)
  const pressStart    = useRef({ x: 0, y: 0 })
  const pressLast     = useRef({ x: 0, y: 0 })
  const blockScroll   = useRef((ev: TouchEvent) => {
    if (pressArmed.current && ev.cancelable) ev.preventDefault()
  })

  // The plan. Two reads, refreshed after every write.
  const { data: planLessons, refresh: refreshPlanLessons } = useTable<PlannedLesson>('planned_lessons', { order: 'date' })
  const { data: planRentals, refresh: refreshPlanRentals } = useTable<PlannedRental>('planned_rentals', { order: 'date' })

  const iso         = dateToISO(selectedDate)
  const totalSlots  = (END_HOUR - startHour) * 2
  const gridHeight  = totalSlots * SLOT_H

  const dayPlan     = planLessons.filter(l => l.date === iso)
  const dayPlanRent = planRentals.filter(r => r.date === iso)
  const dayActual   = lessons.filter(l => l.date === iso)
  const dayActualRent = rentals.filter(r => r.date === iso)

  // Feeds the ⚠️ "not on site that day". A guest in the country but not lodged
  // yet (picked through "In the country", on purpose) is not an error to flag.
  const onSiteBookingIds = useMemo(
    () => new Set(bookings.filter(b => isOnSiteOn(b, iso) || isInCountryOn(b, iso)).map(b => b.id)),
    [bookings, iso],
  )
  const onSiteParticipantIds = useMemo(
    () => new Set(bookingParticipants.filter(p => onSiteBookingIds.has(p.booking_id)).map(p => p.id)),
    [bookingParticipants, onSiteBookingIds],
  )

  // Hours per guest that day, plan + Daily — shown on the picker chips.
  const hoursByParticipant = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of [...dayPlan, ...dayActual]) {
      for (const id of l.participant_ids) m.set(id, (m.get(id) ?? 0) + l.duration_hours)
    }
    return m
  }, [dayPlan, dayActual])

  const namesOf = (ids: string[]) => ids.map(id => bookingParticipants.find(p => p.id === id))
  const walkInName = (id: string | null) => {
    const c = id ? clients.find(x => x.id === id) : undefined
    return c ? `🚶 ${c.first_name} ${c.last_name ? c.last_name.charAt(0) + '.' : ''}`.trim() : '—'
  }
  const bookingOf = (ids: string[]) => bookingParticipants.find(p => p.id === ids[0])?.booking_id ?? null
  const offSite = (ids: string[]) => ids.some(id => !onSiteParticipantIds.has(id))
  const marker = (l: Lesson) => agencyMarker(l, { agencies, bookings, agencyBillingLines })

  const planHours   = dayPlan.reduce((s, l) => s + l.duration_hours, 0)
  const actualHours = dayActual.reduce((s, l) => s + l.duration_hours, 0)

  function toggleShowActual(v: boolean) {
    setShowActual(v)
    writeLocal(SHOW_ACTUAL_KEY, v ? '1' : '0')
  }

  // ── Plan writes ───────────────────────────────────────────────────────────

  async function savePlanLesson(draft: Omit<PlannedLesson, 'id' | 'exported_at' | 'booking_id'>, id: string | null) {
    const row = { ...draft, booking_id: bookingOf(draft.participant_ids) }
    const { error } = id
      ? await supabase.from('planned_lessons').update(row).eq('id', id)
      : await supabase.from('planned_lessons').insert([row])
    if (error) { notifyError('Error saving plan: ' + error.message); return }
    refreshPlanLessons()
  }

  async function deletePlanLesson(id: string) {
    const { error } = await supabase.from('planned_lessons').delete().eq('id', id)
    if (error) { notifyError('Error removing from plan: ' + error.message); return }
    refreshPlanLessons()
  }

  async function addPlanRental(draft: Omit<PlannedRental, 'id' | 'exported_at' | 'booking_id'>) {
    const booking_id = bookingParticipants.find(p => p.id === draft.participant_id)?.booking_id ?? null
    const { error } = await supabase.from('planned_rentals').insert([{ ...draft, booking_id }])
    if (error) { notifyError('Error saving plan: ' + error.message); return }
    refreshPlanRentals()
  }

  async function deletePlanRental(id: string) {
    const { error } = await supabase.from('planned_rentals').delete().eq('id', id)
    if (error) { notifyError('Error removing from plan: ' + error.message); return }
    refreshPlanRentals()
  }

  // ── Export to Daily ───────────────────────────────────────────────────────
  // The only bridge between plan and truth. Prices and pay are frozen NOW, from
  // the same sources Daily uses, so an exported lesson is indistinguishable from
  // one typed there. Returns why it was skipped, or null when it went through.

  async function exportLesson(p: PlannedLesson): Promise<string | null> {
    if (p.exported_at) return 'already exported'
    const instrW = instructors.find(i => i.id === p.instructor_id)

    // Walk-in: no participant yet — the visit is created (or the day's one reused)
    // by the same handler as Daily's 🚶 button, price = personal rate else tiers.
    if (p.client_id && p.participant_ids.length === 0) {
      const client = clients.find(c => c.id === p.client_id)
      if (!client) return 'client not found'
      const sameClient = (l: Lesson) =>
        l.participant_ids.some(id => bookingParticipants.find(bp => bp.id === id)?.client_id === client.id)
      if (lessons.some(l => l.date === p.date && l.instructor_id === p.instructor_id &&
          l.start_time.slice(0, 5) === p.start_time.slice(0, 5) && sameClient(l))) return 'already in Daily'
      const official = resolveLessonRate(
        { id: '', type: p.type, participant_ids: [PROBE_PARTICIPANT], price_per_hour: null },
        priceItems,
        { tiers: priceTiers, allLessons: lessons,
          bookingParticipants: [...bookingParticipants, { id: PROBE_PARTICIPANT, booking_id: '', client_id: client.id } as BookingParticipant] },
      )
      const okW = await onAddWalkIn({
        date: p.date,
        client: { kind: 'existing', id: client.id },
        waiverSigned: false,
        lesson: {
          type: p.type, instructor_id: p.instructor_id, start_time: p.start_time,
          duration_hours: p.duration_hours,
          price_per_hour: suggestedLessonRate(client, official),
          instructor_rate: instrW ? currentInstructorRate({ type: p.type }, instrW) : null,
          notes: p.notes, kite_id: null, board_id: null,
        },
      })
      if (!okW) return 'could not be saved'
      const { error: errW } = await supabase.from('planned_lessons').update({ exported_at: new Date().toISOString() }).eq('id', p.id)
      if (errW) return 'exported, but the plan could not be marked'
      return null
    }

    const bookingId = p.booking_id ?? bookingOf(p.participant_ids)
    if (!bookingId) return 'no guest picked'
    const duplicate = lessons.some(l =>
      l.date === p.date && l.instructor_id === p.instructor_id &&
      l.start_time.slice(0, 5) === p.start_time.slice(0, 5) &&
      l.participant_ids.some(id => p.participant_ids.includes(id)))
    if (duplicate) return 'already in Daily'
    const instr = instructors.find(i => i.id === p.instructor_id)
    const ok = await onAddLesson({
      booking_id: bookingId,
      instructor_id: p.instructor_id,
      participant_ids: p.participant_ids,
      date: p.date,
      start_time: p.start_time,
      duration_hours: p.duration_hours,
      type: p.type,
      notes: p.notes,
      kite_id: null,
      board_id: null,
      price_per_hour: resolveLessonRate(
        { id: '', type: p.type, participant_ids: p.participant_ids, price_per_hour: null },
        priceItems, { tiers: priceTiers, allLessons: lessons, bookingParticipants }),
      instructor_rate: instr ? currentInstructorRate({ type: p.type }, instr) : null,
    })
    if (!ok) return 'could not be saved'
    const { error } = await supabase.from('planned_lessons').update({ exported_at: new Date().toISOString() }).eq('id', p.id)
    if (error) return 'exported, but the plan could not be marked'
    return null
  }

  async function exportRental(p: PlannedRental): Promise<string | null> {
    if (p.exported_at) return 'already exported'
    const kind = p.rental_type
    // Specific gear if the plan named one, else the first active item of the
    // category — the same fallback the old Forecast used. 'full' books the kite.
    const category = kind === 'full' ? 'kite' : kind
    const equipmentId = p.equipment_id
      ?? (kind === 'free' ? null : equipment.find(e => e.category === category && e.is_active)?.id ?? null)
    const duplicate = rentals.some(r =>
      r.date === p.date && r.slot === p.slot && r.participant_id === p.participant_id &&
      r.equipment_id === equipmentId && p.participant_id !== null)
    if (duplicate) return 'already in Daily'
    const price = kind === 'free' ? 0
      : priceItems.find(pi => pi.billable_type === rentalBillable(kind as RentalType, p.slot))?.price ?? 0
    const typed = { rental_type: kind as RentalKind, list_price: price }

    if (p.client_id && !p.participant_id) {
      if (!clients.some(c => c.id === p.client_id)) return 'client not found'
      const okW = await onAddWalkIn({
        date: p.date,
        client: { kind: 'existing', id: p.client_id },
        waiverSigned: false,
        rental: { equipment_id: equipmentId, slot: p.slot, price, notes: p.notes, ...typed },
      })
      if (!okW) return 'could not be saved'
      const { error: errW } = await supabase.from('planned_rentals').update({ exported_at: new Date().toISOString() }).eq('id', p.id)
      if (errW) return 'exported, but the plan could not be marked'
      return null
    }

    const ok = await onAddRental({
      equipment_id: equipmentId,
      booking_id: p.booking_id,
      participant_id: p.participant_id,
      date: p.date,
      slot: p.slot,
      price,
      notes: p.notes,
      ...typed,
    })
    if (!ok) return 'could not be saved'
    const { error } = await supabase.from('planned_rentals').update({ exported_at: new Date().toISOString() }).eq('id', p.id)
    if (error) return 'exported, but the plan could not be marked'
    return null
  }

  function reportSkips(done: number, skips: string[]) {
    refreshPlanLessons(); refreshPlanRentals()
    if (skips.length === 0) return
    notifyInfo(`${done} exported to Daily.\n\nNot exported:\n• ${skips.join('\n• ')}`)
  }

  async function exportOneLesson(p: PlannedLesson) {
    if (busy) return
    setBusy(true)
    const why = await exportLesson(p)
    setBusy(false)
    setModal(null)
    reportSkips(why ? 0 : 1, why ? [why] : [])
  }

  async function exportOneRental(p: PlannedRental) {
    if (busy) return
    setBusy(true)
    const why = await exportRental(p)
    setBusy(false)
    reportSkips(why ? 0 : 1, why ? [why] : [])
  }

  async function exportDay() {
    const ls = dayPlan.filter(l => !l.exported_at)
    const rs = dayPlanRent.filter(r => !r.exported_at)
    if (ls.length + rs.length === 0) { notifyInfo('Nothing left to export for this day.'); return }
    if (!await askConfirm(
      `Export ${ls.length} lesson(s) and ${rs.length} rental(s) of ${formatDate(selectedDate, lang)} to Daily?\n\n` +
      'They will be counted from now on: the client price and the instructor pay are frozen today. ' +
      'Items without a guest, or already in Daily, are skipped.',
    { confirmLabel: i18n.common.btn_export[lang], tone: 'neutral' },
    )) return
    setBusy(true)
    let done = 0
    const skips: string[] = []
    for (const l of ls) {
      const why = await exportLesson(l)
      if (why) skips.push(`${l.start_time.slice(0, 5)} ${shortName(namesOf(l.participant_ids)[0])}: ${why}`)
      else done++
    }
    for (const r of rs) {
      const why = await exportRental(r)
      if (why) skips.push(`${RENTAL_LABEL[r.rental_type] ?? 'Rental'}: ${why}`)
      else done++
    }
    setBusy(false)
    reportSkips(done, skips)
  }

  // ── Copy / paste ──────────────────────────────────────────────────────────

  function copyPlan() {
    setClip({
      from: iso,
      lessons: dayPlan.map(({ id: _i, exported_at: _e, date: _d, ...rest }) => rest),
      rentals: dayPlanRent.map(({ id: _i, exported_at: _e, date: _d, ...rest }) => rest),
    })
  }

  function copyFromDaily() {
    setClip({
      from: iso,
      lessons: dayActual.map(l => ({
        start_time: l.start_time, duration_hours: l.duration_hours, type: l.type, instructor_id: l.instructor_id,
        participant_ids: l.participant_ids, booking_id: l.booking_id, client_id: null, notes: l.notes,
      })),
      rentals: dayActualRent.map(r => {
        const cat = equipment.find(e => e.id === r.equipment_id)?.category
        return {
          slot: r.slot,
          rental_type: (cat && RENTAL_KINDS.includes(cat) ? cat : 'free') as PlannedRental['rental_type'],
          equipment_id: r.equipment_id, participant_id: r.participant_id, booking_id: r.booking_id, client_id: null, notes: r.notes,
        }
      }),
    })
  }

  async function pasteDay() {
    if (!clip || clip.lessons.length + clip.rentals.length === 0) return
    setBusy(true)
    const [a, b] = await Promise.all([
      clip.lessons.length
        ? supabase.from('planned_lessons').insert(clip.lessons.map(l => ({ ...l, date: iso })))
        : Promise.resolve({ error: null }),
      clip.rentals.length
        ? supabase.from('planned_rentals').insert(clip.rentals.map(r => ({ ...r, date: iso })))
        : Promise.resolve({ error: null }),
    ])
    setBusy(false)
    const err = a.error ?? b.error
    if (err) notifyError('Error pasting: ' + err.message)
    refreshPlanLessons(); refreshPlanRentals()
  }

  // ── Drag (plan cards) ─────────────────────────────────────────────────────

  function cancelPress() {
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current)
    pressTimer.current = null
    pressArmed.current = false
    window.removeEventListener('touchmove', blockScroll.current)
  }

  function beginDrag(lesson: PlannedLesson, mode: 'move' | 'resize', startY: number) {
    dragStartY.current    = startY
    dragStartSlot.current = Math.max(0, timeToSlot(lesson.start_time, startHour))
    dragStartDur.current  = lesson.duration_hours * 2
    setDragLesson(lesson)
    setDragMode(mode)
    setDragPreview({ instructorId: lesson.instructor_id, startSlot: dragStartSlot.current, durationSlots: dragStartDur.current })
  }

  function startDrag(e: React.PointerEvent, lesson: PlannedLesson, mode: 'move' | 'resize') {
    if (lesson.exported_at) return
    e.stopPropagation()
    if (e.pointerType === 'touch') {
      // No preventDefault / capture yet: until the long press fires, the browser
      // stays free to scroll. A tap still reaches onClick and opens the lesson.
      cancelPress()
      const target = e.target as HTMLElement
      const pointerId = e.pointerId
      pressStart.current = { x: e.clientX, y: e.clientY }
      pressLast.current  = { x: e.clientX, y: e.clientY }
      pressTimer.current = window.setTimeout(() => {
        pressTimer.current = null
        pressArmed.current = true
        try { target.setPointerCapture(pointerId) } catch { /* pointer already gone */ }
        navigator.vibrate?.(15)
        beginDrag(lesson, mode, pressLast.current.y)
      }, 350)
      // Registered at touch start so it can veto the scroll once armed.
      window.addEventListener('touchmove', blockScroll.current, { passive: false })
      return
    }
    e.preventDefault()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    beginDrag(lesson, mode, e.clientY)
  }

  function onPointerMove(e: React.PointerEvent) {
    // Waiting for the long press: too much travel means the user is scrolling.
    if (pressTimer.current !== null) {
      pressLast.current = { x: e.clientX, y: e.clientY }
      if (Math.abs(e.clientX - pressStart.current.x) > 10 || Math.abs(e.clientY - pressStart.current.y) > 10) cancelPress()
      return
    }
    if (!dragLesson || !dragPreview) return
    const dSlots = Math.round((e.clientY - dragStartY.current) / SLOT_H)
    if (dragMode === 'resize') {
      const newDur = Math.max(1, Math.min(totalSlots - dragPreview.startSlot, dragStartDur.current + dSlots))
      if (newDur !== dragPreview.durationSlots) setDragPreview(p => p && { ...p, durationSlots: newDur })
      return
    }
    const newStart = Math.max(0, Math.min(totalSlots - 1, dragStartSlot.current + dSlots))
    let newInstr = dragPreview.instructorId
    if (gridRef.current) {
      for (const col of gridRef.current.querySelectorAll('[data-instructor-id]')) {
        const r = col.getBoundingClientRect()
        if (e.clientX >= r.left && e.clientX <= r.right) { newInstr = col.getAttribute('data-instructor-id') ?? newInstr; break }
      }
    }
    if (newStart !== dragPreview.startSlot || newInstr !== dragPreview.instructorId)
      setDragPreview(p => p && { ...p, startSlot: newStart, instructorId: newInstr })
  }

  // The browser took the gesture over (scroll, system gesture): drop everything,
  // never write a half-finished drag.
  function onPointerCancel() {
    cancelPress()
    setDragLesson(null)
    setDragPreview(null)
  }

  async function onPointerUp() {
    // Lifted before the long press fired: a tap or a scroll, not a drag.
    if (pressTimer.current !== null) { cancelPress(); return }
    const wasLongPress = pressArmed.current
    cancelPress()
    if (!dragLesson || !dragPreview) { setDragLesson(null); return }
    const moved = dragLesson
    const pv = dragPreview
    setDragLesson(null)
    setDragPreview(null)
    const same = pv.startSlot === Math.max(0, timeToSlot(moved.start_time, startHour))
      && pv.durationSlots === moved.duration_hours * 2 && pv.instructorId === moved.instructor_id
    if (same) {
      // A long press released in place is a pick-up, not a tap: swallow the click.
      if (wasLongPress) {
        justDragged.current = true
        setTimeout(() => { justDragged.current = false }, 300)
      }
      return
    }
    // The browser still fires a click on the card after the drag; it would open the
    // modal on the pre-move lesson (old time, old instructor). Swallow that one click.
    justDragged.current = true
    setTimeout(() => { justDragged.current = false }, 300)
    // A plan has no frozen pay to re-freeze — that happens at export.
    const { error } = await supabase.from('planned_lessons').update({
      start_time: slotToTime(pv.startSlot, startHour),
      duration_hours: pv.durationSlots * 0.5,
      instructor_id: pv.instructorId,
    }).eq('id', moved.id)
    if (error) notifyError('Error moving: ' + error.message)
    refreshPlanLessons()
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const agenda = [...dayPlan].sort((a, b) => a.start_time.localeCompare(b.start_time))
  const actualAgenda = [...dayActual].sort((a, b) => a.start_time.localeCompare(b.start_time))
  const pendingCount = dayPlan.filter(l => !l.exported_at).length + dayPlanRent.filter(r => !r.exported_at).length
  const btn = `${compact ? 'px-2 py-1' : 'px-3 py-1.5'} rounded text-sm font-medium`
  // Three days share the width, so a column gets narrower (the grid scrolls sideways if it must).
  const colMinW = compact
    ? (showActual ? 'min-w-[110px]' : 'min-w-[72px]')
    : (showActual ? 'min-w-[190px]' : 'min-w-[130px]')

  return (
    <div className="flex flex-col gap-4 select-none" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
      {/* Plan banner: this is not the accounting view (the 3-day header shows it once) */}
      {!compact && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 px-3 py-2 text-xs text-blue-800 dark:text-blue-300">
          <span className="font-bold">📝 Plan</span>
          <span>Organising sandbox — nothing here is counted. What really happened is in <b>Daily</b>; use “→ Daily” to turn a plan into a real lesson.</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        {fixedDate ? (
          <div className={`w-full text-center rounded-lg py-1.5 text-sm font-bold capitalize ${
            iso === dateToISO(today)
              ? 'bg-blue-600 text-white'
              : 'bg-gray-200 dark:bg-gray-800 text-gray-800 dark:text-gray-200'}`}>
            {formatDate(selectedDate, lang)}
          </div>
        ) : (
        <div className="flex items-center gap-2">
          <button onClick={() => setSelectedDate(d => addDays(d, -1))}
            className="w-8 h-8 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-sm font-bold">←</button>
          <span className="text-base font-semibold min-w-[200px] text-center text-gray-800 dark:text-gray-200 capitalize">{formatDate(selectedDate, lang)}</span>
          <button onClick={() => setSelectedDate(d => addDays(d, 1))}
            className="w-8 h-8 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-sm font-bold">→</button>
          <button onClick={() => setSelectedDate(addDays(today, 1))}
            className="px-2.5 py-1 rounded bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-xs font-medium hover:bg-blue-200 dark:hover:bg-blue-800">
            {i18n.planning.btn_tomorrow[lang]}
          </button>
        </div>
        )}

        {!compact && (<>
        <div className="hidden md:flex items-center gap-1.5">
          <span className="text-xs text-gray-500 dark:text-gray-400">{i18n.planning.label_start[lang]}</span>
          <select value={startHour} onChange={e => setStartHour(+e.target.value)}
            className="text-sm border border-gray-300 dark:border-gray-700 rounded px-2 py-1 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100">
            {[8, 9, 10, 11, 12, 13, 14, 15, 16].map(h => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
          </select>
          <span className="text-xs text-gray-400 dark:text-gray-400">→ 19:00</span>
        </div>

        <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700 dark:text-gray-300">
          <span role="switch" aria-checked={showActual}
            onClick={() => toggleShowActual(!showActual)}
            className={`relative inline-block w-9 h-5 rounded-full transition-colors ${showActual ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'}`}>
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${showActual ? 'left-[18px]' : 'left-0.5'}`} />
          </span>
          <span onClick={() => toggleShowActual(!showActual)}>Show Daily</span>
        </label>
        </>)}
      </div>

      {/* Actions + plan vs Daily */}
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setModal({ lesson: null, instructorId: defaultInstructorId(instructors), slot: 2 })}
          className={`${btn} bg-blue-600 hover:bg-blue-700 text-white`}>+ Lesson</button>
        <button onClick={copyPlan} disabled={dayPlan.length + dayPlanRent.length === 0}
          className={`${btn} bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 disabled:opacity-40`}>
          {i18n.planning.btn_copy_day[lang]}
        </button>
        <button onClick={copyFromDaily} disabled={dayActual.length + dayActualRent.length === 0}
          title="Copy what really happened this day (Daily), to paste it as a plan on another day"
          className={`${btn} bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 disabled:opacity-40`}>
          📋 From Daily
        </button>
        {clip && clip.lessons.length + clip.rentals.length > 0 && (
          <button onClick={pasteDay} disabled={busy}
            className={`${btn} bg-amber-100 dark:bg-amber-900/30 hover:bg-amber-200 dark:hover:bg-amber-800 text-amber-800 dark:text-amber-400`}>
            Paste {clip.lessons.length + clip.rentals.length} here
          </button>
        )}
        <button onClick={exportDay} disabled={busy || pendingCount === 0}
          className={`${btn} ml-auto bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40`}>
          → Export day to Daily{pendingCount > 0 ? ` (${pendingCount})` : ''}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="font-bold text-gray-800 dark:text-gray-200">Plan {fmtH(planHours)} h · {dayPlan.length} lesson{dayPlan.length === 1 ? '' : 's'}</span>
        <span className={`${actualHours > 0 ? 'text-gray-700 dark:text-gray-300' : 'text-gray-400 dark:text-gray-500'}`}>
          Daily {fmtH(actualHours)} h · {dayActual.length}
        </span>
        {!compact && TYPES.map(t => (
          <span key={t} className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400">
            <span className={`inline-block w-2.5 h-2.5 rounded-sm border-l-4 ${LESSON_CFG[t].bar}`} />
            {lessonTypeLabel(t, lang)}
          </span>
        ))}
      </div>

      <div className={`flex flex-col ${compact ? '' : 'md:flex-row'} gap-4 items-start`}>
        <div className="flex-1 w-full min-w-0">

          {/* Mobile: one column per instructor, all on screen; tap a lesson = edit, tap empty = add */}
          {!mobileList && (
            <div className="md:hidden space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-gray-800 dark:text-gray-200">Who teaches when</h2>
                <button type="button" onClick={() => { setMobileList(true); writeLocal(MOBILE_VIEW_KEY, 'list') }}
                  className="text-xs px-2 py-1 rounded bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300">☰ List</button>
              </div>
              <div className="rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden">
                <div className="flex border-b border-gray-200 dark:border-gray-800">
                  <div style={{ width: M_TIME_W }} className="shrink-0" />
                  {instructors.map(instr => {
                    const mine = dayPlan.filter(l => l.instructor_id === instr.id)
                    const hours = mine.reduce((s, l) => s + l.duration_hours, 0)
                    return (
                      <div key={instr.id} className="flex-1 min-w-0 px-1 py-1.5 text-center border-l border-gray-200 dark:border-gray-800">
                        <div className="text-xs font-bold text-gray-800 dark:text-gray-200 truncate">{instr.first_name}</div>
                        <div className="text-[10px] text-gray-500 dark:text-gray-400">{mine.length > 0 ? `${mine.length} · ${fmtH(hours)} h` : '—'}</div>
                      </div>
                    )
                  })}
                </div>
                <div className="flex" style={{ height: totalSlots * M_SLOT_H }}>
                  <div style={{ width: M_TIME_W }} className="shrink-0 relative bg-gray-50 dark:bg-gray-800">
                    {Array.from({ length: totalSlots }, (_, i) => i % 2 === 0 && (
                      <span key={i} className="absolute right-1 text-[10px] text-gray-400 dark:text-gray-400 font-medium"
                        style={{ top: i * M_SLOT_H + 1 }}>{slotToTime(i, startHour)}</span>
                    ))}
                  </div>
                  {instructors.map(instr => (
                    <div key={instr.id} className="relative flex-1 min-w-0 border-l border-gray-200 dark:border-gray-800"
                      onClick={e => {
                        const rect = e.currentTarget.getBoundingClientRect()
                        const slot = Math.max(0, Math.min(totalSlots - 1, Math.floor((e.clientY - rect.top) / M_SLOT_H)))
                        setModal({ lesson: null, instructorId: instr.id, slot })
                      }}>
                      {Array.from({ length: totalSlots }, (_, i) => (
                        <div key={i} className={`absolute w-full border-t ${i % 2 === 0 ? 'border-gray-200 dark:border-gray-800' : 'border-gray-100 dark:border-gray-800'}`}
                          style={{ top: i * M_SLOT_H, height: M_SLOT_H }} />
                      ))}
                      {lanesFor(dayPlan.filter(l => l.instructor_id === instr.id)).map(({ item: l, lane, lanes }) => {
                        const cfg = LESSON_CFG[l.type]
                        const names = namesOf(l.participant_ids)
                        const top = Math.max(0, timeToSlot(l.start_time, startHour)) * M_SLOT_H
                        const height = l.duration_hours * 2 * M_SLOT_H
                        return (
                          <div key={l.id}
                            onClick={e => { e.stopPropagation(); setModal({ lesson: l, instructorId: l.instructor_id, slot: 0 }) }}
                            className={`absolute rounded border-l-4 px-1 py-0.5 overflow-hidden z-10 shadow-sm ${cfg.bg} ${cfg.border} ${cfg.text} ${l.exported_at ? 'opacity-50' : ''}`}
                            style={{ top: top + 1, height: height - 2, left: `calc(${lane * 100 / lanes}% + 1px)`, width: `calc(${100 / lanes}% - 2px)` }}>
                            <div className="flex items-center gap-0.5 text-[10px] font-bold leading-tight">
                              <span>{l.start_time.slice(0, 5)}</span>
                              <span className={`text-[9px] px-0.5 rounded ${cfg.badge}`}>{l.type === 'private' ? 'P' : l.type === 'group' ? 'G' : 'S'}</span>
                              {l.exported_at && <span>✓</span>}
                              {offSite(l.participant_ids) && <span>⚠️</span>}
                            </div>
                            {height >= M_SLOT_H * 2 && (
                              <div className="text-[11px] font-semibold leading-tight truncate">
                                {names.length ? shortName(names[0]) : l.client_id ? walkInName(l.client_id) : '—'}
                                {names.length > 1 && <span className="font-normal opacity-70"> +{names.length - 1}</span>}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Mobile: whole day as a list; tap = edit */}
          <div className={`${mobileList ? 'md:hidden' : 'hidden'} space-y-2`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-gray-800 dark:text-gray-200">{i18n.planning.agenda_title[lang]}</h2>
              <button type="button" onClick={() => { setMobileList(false); writeLocal(MOBILE_VIEW_KEY, 'grid') }}
                className="text-xs px-2 py-1 rounded bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300">▦ Grid</button>
            </div>
            {agenda.length === 0 && !(showActual && actualAgenda.length > 0) ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 italic text-center py-6">{i18n.planning.agenda_empty[lang]}</p>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-gray-800 border border-gray-200 dark:border-gray-800 rounded-lg bg-white dark:bg-gray-900 overflow-hidden">
                {agenda.map(l => {
                  const names = namesOf(l.participant_ids)
                  const instr = instructors.find(i => i.id === l.instructor_id)
                  return (
                    <li key={l.id}>
                      <button type="button" onClick={() => setModal({ lesson: l, instructorId: l.instructor_id, slot: 0 })}
                        className={`w-full text-left flex items-stretch gap-3 py-2.5 pr-3 pl-2 border-l-4 ${LESSON_CFG[l.type].bar} active:bg-gray-100 dark:active:bg-gray-800 ${l.exported_at ? 'opacity-60' : ''}`}>
                        <div className="w-11 shrink-0 text-sm font-semibold tabular-nums text-gray-800 dark:text-gray-200">{l.start_time.slice(0, 5)}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-sm">
                            {instr && <span className="font-bold text-gray-900 dark:text-gray-100">{initialsOf(instr.first_name, instr.last_name)}</span>}
                            <span className="text-xs font-medium text-gray-600 dark:text-gray-400">{lessonTypeLabel(l.type, lang)} · {fmtH(l.duration_hours)}h</span>
                            {l.exported_at && <span className="text-[11px] text-emerald-700 dark:text-emerald-400">✓ Daily</span>}
                            {offSite(l.participant_ids) && <span title="A guest is not on site that day">⚠️</span>}
                          </div>
                          <div className="text-sm text-gray-700 dark:text-gray-300 truncate">
                            {names.length ? names.slice(0, 2).map(shortName).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '') : l.client_id ? walkInName(l.client_id) : '—'}
                          </div>
                          {l.notes && <div className="text-xs italic text-amber-800 dark:text-amber-400 truncate">{l.notes}</div>}
                        </div>
                      </button>
                    </li>
                  )
                })}
                {showActual && actualAgenda.map(l => {
                  const names = namesOf(l.participant_ids)
                  const instr = instructors.find(i => i.id === l.instructor_id)
                  return (
                    <li key={l.id} className="flex items-stretch gap-3 py-2 pr-3 pl-2 border-l-4 border-dashed border-gray-300 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-800/40">
                      <div className="w-11 shrink-0 text-sm tabular-nums text-gray-500 dark:text-gray-400">{l.start_time.slice(0, 5)}</div>
                      <div className="min-w-0 flex-1 text-xs text-gray-500 dark:text-gray-400">
                        <span className="font-semibold">Daily</span> · {instr ? initialsOf(instr.first_name, instr.last_name) : ''} {lessonTypeLabel(l.type, lang)} · {fmtH(l.duration_hours)}h
                        <div className="truncate">{names.map(shortName).join(', ') || '—'}</div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {/* Desktop: time grid */}
          <div className="hidden md:block overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-800 shadow-sm">
            <div className="flex border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 sticky top-0 z-20">
              <div style={{ width: TIME_COL_W }} className="shrink-0 border-r border-gray-200 dark:border-gray-800" />
              {instructors.map(instr => {
                const mine = dayPlan.filter(l => l.instructor_id === instr.id)
                const hours = mine.reduce((s, l) => s + l.duration_hours, 0)
                return (
                  <div key={instr.id} className={`flex-1 ${colMinW} px-2 py-2 text-center border-r border-gray-200 dark:border-gray-800 last:border-r-0`}>
                    <div className="text-sm font-bold text-gray-800 dark:text-gray-200 truncate">{instr.first_name}</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 truncate">{instr.last_name}</div>
                    {mine.length > 0 && (
                      <div className="mt-1 inline-block px-1.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-[10px] font-semibold">
                        {mine.length} · {fmtH(hours)} h
                      </div>
                    )}
                    {showActual && (
                      <div className="mt-1 flex text-[9px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                        <span className="flex-1">Plan</span><span className="flex-1">Daily</span>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            <div ref={gridRef} className="overflow-y-auto" style={{ maxHeight: 560 }}>
              <div className="flex" style={{ height: gridHeight }}>
                <div style={{ width: TIME_COL_W }} className="shrink-0 border-r border-gray-200 dark:border-gray-800 relative bg-gray-50 dark:bg-gray-800">
                  {Array.from({ length: totalSlots }, (_, i) => {
                    const isHour = i % 2 === 0
                    return (
                      <div key={i}
                        className={`absolute w-full border-t flex items-start justify-end pr-1.5 ${isHour ? 'border-gray-300 dark:border-gray-700' : 'border-gray-100 dark:border-gray-800'}`}
                        style={{ top: i * SLOT_H, height: SLOT_H }}>
                        {isHour && <span className="text-[10px] text-gray-400 dark:text-gray-400 font-medium -mt-1.5">{slotToTime(i, startHour)}</span>}
                      </div>
                    )
                  })}
                </div>

                {instructors.map(instr => (
                  <div key={instr.id} data-instructor-id={instr.id}
                    className={`relative flex-1 ${colMinW} border-r border-gray-200 dark:border-gray-800 last:border-r-0`}>
                    {Array.from({ length: totalSlots }, (_, i) => (
                      <div key={i}
                        className={`absolute w-full border-t ${i % 2 === 0 ? 'border-gray-200 dark:border-gray-800' : 'border-gray-100 dark:border-gray-800'}`}
                        style={{ top: i * SLOT_H, height: SLOT_H }} />
                    ))}

                    {/* Plan lane — click an empty spot to place a lesson */}
                    <div className={`absolute inset-y-0 left-0 ${showActual ? 'w-1/2' : 'w-full'}`}
                      onClick={e => {
                        if (dragLesson) return
                        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
                        const slot = Math.max(0, Math.min(totalSlots - 1, Math.floor((e.clientY - rect.top) / SLOT_H)))
                        setModal({ lesson: null, instructorId: instr.id, slot })
                      }}>
                      {lanesFor(dayPlan.filter(l => l.instructor_id === instr.id)).map(({ item: lesson, lane, lanes }) => {
                        const isDragging = dragLesson?.id === lesson.id
                        const rawSlot = Math.max(0, timeToSlot(lesson.start_time, startHour))
                        const slot = isDragging && dragPreview?.instructorId === instr.id ? dragPreview.startSlot : rawSlot
                        const dur  = isDragging && dragPreview?.instructorId === instr.id ? dragPreview.durationSlots : lesson.duration_hours * 2
                        if (isDragging && dragPreview && dragPreview.instructorId !== instr.id) return null
                        const height = dur * SLOT_H
                        const cfg = LESSON_CFG[lesson.type]
                        const names = namesOf(lesson.participant_ids)
                        const done = !!lesson.exported_at
                        return (
                          <div key={lesson.id}
                            className={`absolute rounded border-l-4 px-1.5 py-1 overflow-hidden z-10
                              ${cfg.bg} ${cfg.border} ${cfg.text}
                              ${done ? 'opacity-50' : 'cursor-grab active:cursor-grabbing'}
                              ${isDragging ? 'opacity-70 shadow-lg ring-2 ring-blue-400' : 'shadow-sm hover:shadow-md'}`}
                            style={{ top: slot * SLOT_H + 1, height: height - 2, left: `calc(${lane * 100 / lanes}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }}
                            onClick={e => { e.stopPropagation(); if (justDragged.current) return; setModal({ lesson, instructorId: lesson.instructor_id, slot: rawSlot }) }}
                            onContextMenu={e => e.preventDefault()}
                            onPointerDown={e => startDrag(e, lesson, 'move')}>
                            <div className="flex items-center gap-1 mb-0.5">
                              <span className="text-[10px] font-bold">{lesson.start_time.slice(0, 5)}</span>
                              <span className={`text-[9px] px-1 rounded font-semibold ${cfg.badge}`}>
                                {lesson.type === 'private' ? 'P' : lesson.type === 'group' ? 'G' : 'S'}
                              </span>
                              {done && <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-400">✓</span>}
                              {offSite(lesson.participant_ids) && <span className="text-[10px]" title="A guest is not on site that day">⚠️</span>}
                              {height < SLOT_H * 2 && lesson.notes && <span className="text-[10px] italic opacity-80 truncate pr-5" title={lesson.notes}>{lesson.notes}</span>}
                            </div>
                            {height >= SLOT_H * 2 && (
                              <div className="text-xs font-semibold truncate">
                                {lesson.participant_ids.length ? shortName(names[0])
                                  : lesson.client_id ? walkInName(lesson.client_id)
                                  : <span className="italic opacity-60">no guest</span>}
                                {names.length > 1 && <span className="ml-1 font-normal opacity-70">+{names.length - 1}</span>}
                              </div>
                            )}
                            {height >= SLOT_H * 2 && lesson.notes && <div className="text-[10px] italic opacity-80 leading-tight line-clamp-2" title={lesson.notes}>{lesson.notes}</div>}
                            {!done && (
                              <>
                                <button type="button" title="Export to Daily"
                                  onClick={e => { e.stopPropagation(); exportOneLesson(lesson) }}
                                  onPointerDown={e => e.stopPropagation()}
                                  className="absolute top-0.5 right-0.5 w-5 h-5 rounded bg-white/70 dark:bg-gray-900/70 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold leading-none hover:bg-white dark:hover:bg-gray-900">→</button>
                                {lesson.type !== 'supervision' && (
                                  <button type="button" title="Add a supervision at the same time"
                                    onClick={e => {
                                      e.stopPropagation()
                                      setModal({
                                        lesson: null, instructorId: lesson.instructor_id, slot: rawSlot,
                                        preset: { type: 'supervision', duration: lesson.duration_hours },
                                      })
                                    }}
                                    onPointerDown={e => e.stopPropagation()}
                                    className="absolute top-0.5 right-6 h-5 px-1 rounded bg-white/70 dark:bg-gray-900/70 text-blue-700 dark:text-blue-400 text-[10px] font-bold leading-none hover:bg-white dark:hover:bg-gray-900">+S</button>
                                )}
                                <div className="absolute bottom-0 left-0 right-0 h-3 cursor-s-resize flex items-center justify-center opacity-0 hover:opacity-100 active:opacity-100"
                                  onPointerDown={e => { e.stopPropagation(); startDrag(e, lesson, 'resize') }}>
                                  <div className="w-8 h-0.5 bg-current rounded opacity-40" />
                                </div>
                              </>
                            )}
                          </div>
                        )
                      })}

                      {dragLesson && dragPreview?.instructorId === instr.id && dragLesson.instructor_id !== instr.id && (
                        <div className={`absolute left-0.5 right-0.5 rounded border-l-4 opacity-50 pointer-events-none z-10 ${LESSON_CFG[dragLesson.type].bg} ${LESSON_CFG[dragLesson.type].border}`}
                          style={{ top: dragPreview.startSlot * SLOT_H + 1, height: dragPreview.durationSlots * SLOT_H - 2 }} />
                      )}
                    </div>

                    {/* Daily lane — what really happened; look, don't touch */}
                    {showActual && (
                      <div className="absolute inset-y-0 right-0 w-1/2 border-l border-dashed border-gray-300 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-800/30">
                        {lanesFor(dayActual.filter(l => l.instructor_id === instr.id)).map(({ item: l, lane, lanes }) => {
                          const slot = Math.max(0, timeToSlot(l.start_time, startHour))
                          const height = l.duration_hours * 2 * SLOT_H
                          const cfg = LESSON_CFG[l.type]
                          const names = namesOf(l.participant_ids)
                          return (
                            <div key={l.id} title="In Daily"
                              className={`absolute rounded border border-dashed border-l-4 px-1.5 py-1 overflow-hidden opacity-80 ${cfg.bg} ${cfg.border} ${cfg.text}`}
                              style={{ top: slot * SLOT_H + 1, height: height - 2, left: `calc(${lane * 100 / lanes}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }}>
                              <div className="flex items-center gap-1 mb-0.5">
                                <span className="text-[10px] font-bold">{l.start_time.slice(0, 5)}</span>
                                <span className={`text-[9px] px-1 rounded font-semibold ${cfg.badge}`}>{l.type === 'private' ? 'P' : l.type === 'group' ? 'G' : 'S'}</span>
                                {marker(l) && <span className="text-[9px] font-bold shrink-0">{marker(l)}</span>}
                              </div>
                              {height >= SLOT_H * 2 && (
                                <div className="text-xs font-semibold truncate">
                                  {shortName(names[0])}{names.length > 1 && <span className="ml-1 font-normal opacity-70">+{names.length - 1}</span>}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <RentalsPanel
          date={iso}
          plan={dayPlanRent}
          actual={dayActualRent}
          showActual={showActual}
          equipment={equipment}
          bookings={bookings}
          bookingParticipants={bookingParticipants}
          clients={clients}
          onAdd={addPlanRental}
          onDelete={deletePlanRental}
          onExport={exportOneRental}
          compact={compact}
        />
      </div>

      {/* Mobile: the grid is desktop-only, so adding goes through a button */}
      {!compact && <button onClick={() => setModal({ lesson: null, instructorId: defaultInstructorId(instructors), slot: 2 })}
        className="md:hidden fixed bottom-4 right-4 z-30 px-4 py-3 rounded-full bg-blue-600 text-white font-semibold shadow-lg">+ Lesson</button>}

      {modal && (
        <LessonModal
          key={modal.lesson?.id ?? `new-${modal.instructorId}-${modal.slot}-${modal.preset?.type ?? ''}`}
          lesson={modal.lesson}
          date={iso}
          startHour={startHour}
          totalSlots={totalSlots}
          initialInstructorId={modal.instructorId}
          initialSlot={modal.slot}
          initialType={modal.preset?.type}
          initialDuration={modal.preset?.duration}
          instructors={instructors}
          bookings={bookings}
          bookingParticipants={bookingParticipants}
          clients={clients}
          hoursByParticipant={hoursByParticipant}
          onSave={async (draft, id) => { setModal(null); await savePlanLesson(draft, id) }}
          onDelete={async id => { setModal(null); await deletePlanLesson(id) }}
          onExport={exportOneLesson}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  )
}

// ─── Three days side by side (laptop) ─────────────────────────────────────────
// Yesterday · today · tomorrow, each one a full, editable `ForecastDay`. The window
// follows the arrows one day at a time. Below `lg` (and when the user picks "1 day")
// the single-day view is the page, exactly as before.

const DAYS_KEY = 'forecast_days'   // '1' = single day; anything else = 3 days

function useWideScreen(minPx = 1024): boolean {
  const query = `(min-width: ${minPx}px)`
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setWide(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return wide
}

export default function ForecastView(props: ForecastViewProps) {
  const { lang } = useLanguage()
  const wide = useWideScreen()
  const [threeDays, setThreeDays]   = useState(() => readLocal(DAYS_KEY) !== '1')
  const [center, setCenter]         = useState<Date>(() => new Date())
  const [showActual, setShowActual] = useState(() => readLocal(SHOW_ACTUAL_KEY) === '1')
  const [clip, setClip]             = useState<Clip | null>(null)

  const pill = 'px-2.5 py-1 rounded text-xs font-medium bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300'

  function pickDays(three: boolean) {
    setThreeDays(three)
    writeLocal(DAYS_KEY, three ? '3' : '1')
  }
  function toggleShowActual(v: boolean) {
    setShowActual(v)
    writeLocal(SHOW_ACTUAL_KEY, v ? '1' : '0')
  }

  if (!wide || !threeDays) {
    return (
      <div className="flex flex-col gap-3">
        {wide && (
          <div className="flex justify-end">
            <button onClick={() => pickDays(true)} className={pill}>◧ 3 days</button>
          </div>
        )}
        <ForecastDay {...props} />
      </div>
    )
  }

  const days = [-1, 0, 1].map(o => addDays(center, o))
  const todayIso = dateToISO(new Date())

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 px-3 py-2 text-xs text-blue-800 dark:text-blue-300">
        <span className="font-bold">📝 Plan</span>
        <span className="flex-1 min-w-[240px]">Organising sandbox — nothing here is counted. What really happened is in <b>Daily</b>; use “→ Daily” to turn a plan into a real lesson.</span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <button onClick={() => setCenter(d => addDays(d, -1))} aria-label="Previous day"
            className="w-8 h-8 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-sm font-bold">←</button>
          <button onClick={() => setCenter(new Date())}
            className="px-2.5 py-1 rounded bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-xs font-medium hover:bg-blue-200 dark:hover:bg-blue-800">
            {dateToISO(center) === todayIso ? 'Yesterday · Today · Tomorrow' : 'Back to today'}
          </button>
          <button onClick={() => setCenter(d => addDays(d, 1))} aria-label="Next day"
            className="w-8 h-8 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-sm font-bold">→</button>
        </div>

        <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700 dark:text-gray-300">
          <span role="switch" aria-checked={showActual}
            onClick={() => toggleShowActual(!showActual)}
            className={`relative inline-block w-9 h-5 rounded-full transition-colors ${showActual ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'}`}>
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${showActual ? 'left-[18px]' : 'left-0.5'}`} />
          </span>
          <span onClick={() => toggleShowActual(!showActual)}>Show Daily</span>
        </label>

        {TYPES.map(t => (
          <span key={t} className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400">
            <span className={`inline-block w-2.5 h-2.5 rounded-sm border-l-4 ${LESSON_CFG[t].bar}`} />
            {lessonTypeLabel(t, lang)}
          </span>
        ))}

        <button onClick={() => pickDays(false)} className={`${pill} ml-auto`}>▭ 1 day</button>
      </div>

      <div className="grid grid-cols-3 gap-3 items-start">
        {days.map(d => (
          <div key={dateToISO(d)} className="min-w-0 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-2">
            <ForecastDay {...props}
              fixedDate={d} compact
              showActualOverride={showActual}
              clipCtl={{ clip, setClip }} />
          </div>
        ))}
      </div>
    </div>
  )
}

import { useState, useMemo, useCallback, useEffect } from 'react'
import type { Booking, BookingParticipant, BookingRoom, DiningEvent, DiningEventCost, EventAttendee, EventType, Expense, ExpenseCategory, Room, Accommodation, Instructor, PriceItem } from '../../types/database'
import { useTable } from '../../hooks/useSupabase'
import { supabase } from '../../lib/supabase'
import { getConfiguredRate } from '../accounting/utils'
import { eventCost, eventDailyContribution, eventExpenseDescription, eventHeadcount } from '../../utils/diningEventCosts'
import { todayISO, fmtDate } from '../../utils/dates'
import { useLanguage } from '../../contexts/LanguageContext'
import { i18n } from '../../data/i18n'
import { notifyError, notifyInfo } from '../../lib/notify'
import { askConfirm } from '../../lib/confirm'
import NumInput from '../../components/common/NumInput'

// ─── Constants ────────────────────────────────────────────────────────────────

const MENU_FIELDS: { key: keyof Pick<EventAttendee, 'starter' | 'main' | 'side' | 'dessert'>; label: string }[] = [
  { key: 'starter', label: 'Starter' },
  { key: 'main',    label: 'Main' },
  { key: 'side',    label: 'Side' },
  { key: 'dessert', label: 'Dessert' },
]

const personIcon = (type: EventAttendee['person_type']) =>
  type === 'instructor' ? '👨‍🏫' : type === 'participant' ? '🏄' : '👤'

/** A participant's meal goes on their booking, an instructor's comes off their pay.
 *  An extra has neither, so what they owe for dinner is only ever tracked here. */
const owesForMeal = (a: EventAttendee, eventPrice: number) =>
  a.person_type === 'extra' && a.is_attending && (a.price_override ?? eventPrice) > 0

function unpaidExtras(ev: DiningEvent): { count: number; amount: number } {
  const rows = (ev.attendees ?? []).filter(a => owesForMeal(a, ev.price_per_person) && a.paid !== true)
  return {
    count: rows.length,
    amount: rows.reduce((s, a) => s + (a.price_override ?? ev.price_per_person), 0),
  }
}

// ─── Top-level sub-components (MUST be outside NowView to avoid focus loss) ──

interface AttendeeProps {
  a: EventAttendee
  isMenu: boolean
  eventPrice: number
  onUpdate: (id: string, changes: Partial<EventAttendee>) => void
  onRemove: (id: string) => void
}

function PaidToggle({ a, onUpdate }: Pick<AttendeeProps, 'a' | 'onUpdate'>) {
  const paid = a.paid === true
  return (
    <button
      onClick={() => onUpdate(a.id, { paid: !paid })}
      title={paid ? 'Paid — click to mark as unpaid' : 'Not paid yet — click once the money is in'}
      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-colors shrink-0 ${
        paid
          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/30'
          : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/30'
      }`}
    >
      {paid ? '✓ Paid' : 'Unpaid'}
    </button>
  )
}

function AttendeeTableRow({ a, isMenu, eventPrice, onUpdate, onRemove }: AttendeeProps) {
  const effectivePrice = a.price_override ?? eventPrice
  return (
    <tr className={`border-b transition-opacity ${a.is_attending ? '' : 'opacity-40'}`}>
      <td className="px-3 py-2 text-xs whitespace-nowrap">
        <div className="flex items-center gap-1">
          <button onClick={() => onRemove(a.id)} className="text-gray-300 dark:text-gray-500 hover:text-red-400 dark:hover:text-red-300 text-xs mr-1">✕</button>
          <span>{personIcon(a.person_type)}</span>
          <span className="font-medium text-gray-800 dark:text-gray-200">{a.person_name}</span>
          {a.room_label && <span className="text-gray-400 dark:text-gray-400 ml-1">({a.room_label})</span>}
        </div>
      </td>
      <td className="px-3 py-2 text-center">
        <input
          type="checkbox" checked={a.is_attending}
          onChange={e => onUpdate(a.id, { is_attending: e.target.checked })}
          className="w-4 h-4 accent-emerald-500 cursor-pointer"
        />
      </td>
      {isMenu && MENU_FIELDS.map(f => (
        <td key={f.key} className="px-1 py-1">
          <input
            type="text" value={a[f.key]} placeholder="—"
            disabled={!a.is_attending}
            onChange={e => onUpdate(a.id, { [f.key]: e.target.value })}
            className="w-full text-xs px-2 py-1 border border-gray-200 dark:border-gray-800 rounded focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:bg-gray-50 dark:disabled:bg-gray-800 disabled:text-gray-400 dark:disabled:text-gray-500"
          />
        </td>
      ))}
      {eventPrice > 0 && (
        <td className="px-2 py-1">
          <input
            type="number" step="any" min="0"
            value={a.price_override ?? ''}
            placeholder={String(eventPrice)}
            disabled={!a.is_attending}
            onChange={e => onUpdate(a.id, { price_override: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
            className={`w-16 text-xs px-2 py-1 border rounded text-right focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:bg-gray-50 dark:disabled:bg-gray-800 ${
              a.price_override !== undefined ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40' : 'border-gray-200 dark:border-gray-800'
            }`}
          />
        </td>
      )}
      {eventPrice > 0 && (
        <td className="px-3 py-1 text-xs text-right font-medium text-gray-600 dark:text-gray-400 whitespace-nowrap">
          <div className="flex items-center justify-end gap-2">
            {a.is_attending ? `€${effectivePrice}` : '—'}
            {owesForMeal(a, eventPrice) && <PaidToggle a={a} onUpdate={onUpdate} />}
          </div>
        </td>
      )}
    </tr>
  )
}

function AttendeeCard({ a, isMenu, eventPrice, onUpdate, onRemove }: AttendeeProps) {
  const effectivePrice = a.price_override ?? eventPrice
  return (
    <div className={`bg-white dark:bg-gray-900 border rounded-lg p-3 transition-opacity ${a.is_attending ? '' : 'opacity-40'}`}>
      <div className="flex items-center justify-between mb-2 gap-2">
        <div className="flex items-center gap-1 min-w-0">
          <button onClick={() => onRemove(a.id)} className="text-gray-300 dark:text-gray-500 hover:text-red-400 dark:hover:text-red-300 text-xs shrink-0">✕</button>
          <span className="shrink-0">{personIcon(a.person_type)}</span>
          <span className="font-medium text-sm text-gray-800 dark:text-gray-200 truncate">{a.person_name}</span>
          {a.room_label && <span className="text-xs text-gray-400 dark:text-gray-400 shrink-0">({a.room_label})</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {owesForMeal(a, eventPrice) && <PaidToggle a={a} onUpdate={onUpdate} />}
          {eventPrice > 0 && a.is_attending && (
            <input
              type="number" step="any" min="0"
              value={a.price_override ?? ''}
              placeholder={String(eventPrice)}
              onChange={e => onUpdate(a.id, { price_override: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
              className={`w-14 text-xs px-1.5 py-1 border rounded text-right focus:outline-none focus:ring-1 focus:ring-blue-400 ${
                a.price_override !== undefined ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40' : 'border-gray-200 dark:border-gray-800'
              }`}
            />
          )}
          <input
            type="checkbox" checked={a.is_attending}
            onChange={e => onUpdate(a.id, { is_attending: e.target.checked })}
            className="w-4 h-4 accent-emerald-500 cursor-pointer"
          />
        </div>
      </div>
      {isMenu && (
        <div className="grid grid-cols-2 gap-1 mt-2">
          {MENU_FIELDS.map(f => (
            <div key={f.key}>
              <label className="text-xs text-gray-400 dark:text-gray-400">{f.label}</label>
              <input
                type="text" value={a[f.key]} placeholder="—"
                disabled={!a.is_attending}
                onChange={e => onUpdate(a.id, { [f.key]: e.target.value })}
                className="w-full text-xs px-2 py-1 border border-gray-200 dark:border-gray-800 rounded focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:bg-gray-50 dark:disabled:bg-gray-800"
              />
            </div>
          ))}
        </div>
      )}
      {eventPrice > 0 && a.is_attending && (
        <div className="text-xs text-right text-gray-500 dark:text-gray-400 mt-1.5 font-medium">
          {a.price_override !== undefined
            ? <span className="text-amber-600 dark:text-amber-400">€{effectivePrice} <span className="text-gray-400 dark:text-gray-400 font-normal">(custom)</span></span>
            : `€${effectivePrice}`
          }
        </div>
      )}
    </div>
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getRoomLabel(bookingId: string, bookingRooms: BookingRoom[], rooms: Room[], accommodations: Accommodation[]): string {
  const br = bookingRooms.find(b => b.booking_id === bookingId)
  if (!br) return ''
  const room = rooms.find(r => r.id === br.room_id)
  const acc = room ? accommodations.find(a => a.id === room.accommodation_id) : null
  return room && acc ? `${acc.name}/${room.name}` : ''
}

function SectionLabel({ label, count }: { label: string; count: number }) {
  return (
    <div className="text-xs font-semibold text-gray-400 dark:text-gray-400 uppercase tracking-wide px-1 mt-4 mb-1">
      {label} <span className="font-normal">({count})</span>
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

interface NowViewProps {
  bookings: Booking[]
  bookingParticipants: BookingParticipant[]
  bookingRooms: BookingRoom[]
  rooms: Room[]
  accommodations: Accommodation[]
  instructors: Instructor[]
}

type View = 'table' | 'cards'

export default function NowView({ bookings, bookingParticipants, bookingRooms, rooms, accommodations, instructors }: NowViewProps) {
  const { lang } = useLanguage()
  const today = todayISO()

  // ── Dining events from Supabase ───────────────────────────────────
  const { data: diningEventsData } = useTable<DiningEvent>('dining_events', { order: 'date', ascending: false })
  const { data: priceItems } = useTable<PriceItem>('price_items')
  const braaiPrice = getConfiguredRate(priceItems, 'meal') ?? 0

  // Provider cost + "count in the Daily figure" live in an admin-only side table, not on
  // dining_events (the shared client page reads that one with select('*')).
  const { data: costsData, refresh: refreshCosts } = useTable<DiningEventCost>('dining_event_costs')
  const { data: expenses, refresh: refreshExpenses } = useTable<Expense>('expenses')
  const { data: expenseCategories } = useTable<ExpenseCategory>('expense_categories', { order: 'sort_order' })
  const [costs, setCosts] = useState<Record<string, DiningEventCost>>({})
  useEffect(() => setCosts(Object.fromEntries(costsData.map(c => [c.dining_event_id, c]))), [costsData])
  const [pickedCategoryId, setPickedCategoryId] = useState('')
  // expenses.category_id is NOT NULL: a category is always sent. Until one is picked, an
  // "activity"-like category is proposed when there is one.
  const expenseCategoryId = pickedCategoryId
    || expenseCategories.find(c => !c.archived && /activit|excurs|trip/i.test(c.slug))?.id || ''

  // ── Instructor presence ───────────────────────────────────────────
  const [presence, setPresence] = useState<Record<string, boolean>>({})

  useEffect(() => {
    setPresence(prev => {
      const added = instructors.filter(i => !(i.id in prev))
      if (added.length === 0) return prev
      return { ...prev, ...Object.fromEntries(added.map(i => [i.id, true])) }
    })
  }, [instructors])

  const togglePresence = (id: string) =>
    setPresence(p => ({ ...p, [id]: !p[id] }))

  // ── Events (local state synced from hook) ────────────────────────
  const [events, setEvents] = useState<DiningEvent[]>([])

  useEffect(() => setEvents(diningEventsData), [diningEventsData])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [view, setView] = useState<View>('table')
  const [showHistory, setShowHistory] = useState(true)
  const [extraName, setExtraName] = useState('')
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(new Set())

  const activeEvent = useMemo(() => events.find(e => e.id === activeId) ?? null, [events, activeId])

  // ── Auto-detect present guests ────────────────────────────────────
  // `date` = the evening of the meal: someone checking in that day is there,
  // someone checking out that day is gone.
  const buildAttendees = useCallback((date: string = today): EventAttendee[] => {
    const list: EventAttendee[] = []
    for (const inst of instructors) {
      if (!presence[inst.id]) continue
      list.push({
        id: `new-${inst.id}-${Date.now()}`, person_id: inst.id,
        person_type: 'instructor', person_name: `${inst.first_name} ${inst.last_name}`,
        room_label: '', is_attending: true, starter: '', main: '', side: '', dessert: '',
      })
    }
    for (const b of bookings) {
      if (b.status === 'cancelled') continue
      if (b.check_in > date || b.check_out <= date) continue
      const roomLabel = getRoomLabel(b.id, bookingRooms, rooms, accommodations)
      const bParts = bookingParticipants.filter(p => p.booking_id === b.id)
      const people = bParts.length > 0
        ? bParts.map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name ?? ''}`.trim() }))
        : b.client ? [{ id: b.client_id, name: `${b.client.first_name} ${b.client.last_name}` }] : []
      for (const person of people) {
        list.push({
          id: `new-${person.id}-${Date.now()}`, person_id: person.id,
          person_type: 'participant', person_name: person.name,
          room_label: roomLabel, is_attending: true, starter: '', main: '', side: '', dessert: '',
        })
      }
    }
    return list
  }, [instructors, presence, bookings, bookingParticipants, bookingRooms, today])

  // ── Event mutations ───────────────────────────────────────────────
  // A plain dinner opens FREE (eaten at the restaurant, nothing to bill: the 25/11
  // one billed 30 € that nobody meant to charge). A Braai is the one sold dinner:
  // it opens at the configured meal rate (Options → Pricing, 12 €), and the
  // instructors (gui, Teresa, Rémi) eat for free — price_override 0, so nothing
  // comes off their pay either.
  const createEvent = async (kind: 'dinner' | 'braai' = 'dinner') => {
    const isBraai = kind === 'braai'
    const attendees = buildAttendees().map(a =>
      isBraai && a.person_type === 'instructor' ? { ...a, price_override: 0 } : a)
    const ev: DiningEvent = {
      id: crypto.randomUUID(), name: isBraai ? 'Braai' : '', date: today, time: '20:00',
      type: 'count', price_per_person: isBraai ? braaiPrice : 0, notes: '', attendees,
    }
    setEvents(prev => [ev, ...prev])
    setActiveId(ev.id)
    const { error } = await supabase.from('dining_events').insert([{
      id: ev.id, name: ev.name, date: ev.date, time: ev.time,
      type: ev.type, price_per_person: ev.price_per_person,
      notes: ev.notes || null, attendees: ev.attendees,
    }])
    if (error) console.error('Create event error:', error.message)
  }

  const duplicateEvent = async (ev: DiningEvent) => {
    const copy: DiningEvent = {
      ...ev, id: crypto.randomUUID(), name: `${ev.name} (copy)`,
      date: today, attendees: buildAttendees(),
    }
    setEvents(prev => [copy, ...prev])
    setActiveId(copy.id)
    const { error } = await supabase.from('dining_events').insert([{
      id: copy.id, name: copy.name, date: copy.date, time: copy.time,
      type: copy.type, price_per_person: copy.price_per_person,
      notes: copy.notes || null, attendees: copy.attendees,
    }])
    if (error) console.error('Duplicate event error:', error.message)
  }

  const deleteEvent = async (id: string) => {
    if (!await askConfirm(i18n.planning.msg_confirm_delete_event[lang])) return
    const snapshot = events.find(e => e.id === id)
    setEvents(prev => prev.filter(e => e.id !== id))
    if (activeId === id) setActiveId(null)
    const { error } = await supabase.from('dining_events').delete().eq('id', id)
    if (error) {
      console.error('Delete event error:', error.message)
      if (snapshot) setEvents(prev => [...prev, snapshot].sort((a, b) => b.date.localeCompare(a.date)))
      notifyError('Error deleting event: ' + error.message)
    }
  }

  const updateEvent = useCallback((changes: Partial<DiningEvent>) => {
    setEvents(prev => prev.map(e => {
      if (e.id !== activeId) return e
      return { ...e, ...changes }
    }))
    if (activeId) setDirtyIds(prev => new Set(prev).add(activeId))
  }, [activeId])

  const updateCost = (changes: Partial<Omit<DiningEventCost, 'dining_event_id'>>) => {
    if (!activeEvent) return
    const base: DiningEventCost = costs[activeEvent.id]
      ?? { dining_event_id: activeEvent.id, count_in_daily: false, cost_mode: 'total', cost_amount: 0, expense_id: null }
    setCosts(prev => ({ ...prev, [activeEvent.id]: { ...base, ...changes } }))
    setDirtyIds(prev => new Set(prev).add(activeEvent.id))
    // Ticking the box turns the event into a trip we sell to guests: our own instructors
    // ride for free, so any instructor without an explicit price is set to 0 — only on
    // this event, since on a plain dinner their meal is deducted from their pay.
    if (changes.count_in_daily && !base.count_in_daily) {
      updateEvent({
        attendees: activeEvent.attendees.map(a =>
          a.person_type === 'instructor' && a.price_override === undefined ? { ...a, price_override: 0 } : a),
      })
    }
  }

  const updateAttendee = useCallback((attendeeId: string, changes: Partial<EventAttendee>) => {
    setEvents(prev => prev.map(e => {
      if (e.id !== activeId) return e
      return { ...e, attendees: e.attendees.map(a => a.id === attendeeId ? { ...a, ...changes } : a) }
    }))
    if (activeId) setDirtyIds(prev => new Set(prev).add(activeId))
  }, [activeId])

  const removeAttendee = useCallback((attendeeId: string) => {
    setEvents(prev => prev.map(e => {
      if (e.id !== activeId) return e
      return { ...e, attendees: e.attendees.filter(a => a.id !== attendeeId) }
    }))
    if (activeId) setDirtyIds(prev => new Set(prev).add(activeId))
  }, [activeId])

  const addExtra = () => {
    if (!activeEvent || !extraName.trim()) return
    const a: EventAttendee = {
      id: `extra${Date.now()}`, person_id: '', person_type: 'extra',
      person_name: extraName.trim(), room_label: '', is_attending: true,
      starter: '', main: '', side: '', dessert: '',
    }
    updateEvent({ attendees: [...activeEvent.attendees, a] })
    setExtraName('')
  }

  // The list is filled once, when the event is created, with the guests of THAT day.
  // An event created the day after, or a stay extended later, leaves people out:
  // this adds the guests staying on the event's own date who are not listed yet
  // (never removes anyone, never touches the instructors).
  const addStayingGuests = () => {
    if (!activeEvent) return
    const listed = new Set(activeEvent.attendees.map(a => a.person_id))
    const missing = buildAttendees(activeEvent.date)
      .filter(a => a.person_type === 'participant' && !listed.has(a.person_id))
    if (missing.length === 0) {
      notifyInfo(i18n.planning.msg_no_missing_guests[lang])
      return
    }
    updateEvent({ attendees: [...activeEvent.attendees, ...missing] })
    notifyInfo(`${missing.length} ${i18n.planning.msg_guests_added[lang]}: ${missing.map(a => a.person_name).join(', ')}`)
  }

  const saveEvent = useCallback(async (id: string) => {
    const ev = events.find(e => e.id === id)
    if (!ev) return
    const { error } = await supabase.from('dining_events').update({
      name: ev.name, date: ev.date, time: ev.time, type: ev.type,
      price_per_person: ev.price_per_person,
      notes: ev.notes || null, attendees: ev.attendees,
    }).eq('id', id)
    if (error) {
      console.error('Save event error:', error.message)
      notifyError('Error saving event: ' + error.message)
      return
    }
    // Only an event that was given a cost / the Daily box has a row: a plain dinner
    // never touches the side table.
    const cost = costs[id]
    if (cost) {
      const { error: costError } = await supabase.from('dining_event_costs').upsert({
        dining_event_id: id, count_in_daily: cost.count_in_daily,
        cost_mode: cost.cost_mode, cost_amount: cost.cost_amount,
        expense_id: cost.expense_id, updated_at: new Date().toISOString(),
      }, { onConflict: 'dining_event_id' })
      if (costError) {
        console.error('Save event cost error:', costError.message)
        notifyError('Error saving event cost: ' + costError.message)
        return
      }
      refreshCosts()
    }
    setDirtyIds(prev => { const n = new Set(prev); n.delete(id); return n })
  }, [events, costs, refreshCosts])

  // ── Expense linked to the event's provider cost ──────────────────
  // One-shot buttons, never a silent sync (same rule as the equipment purchase expense):
  // the expense can be edited from Accounting, a live mirror would fight those edits.
  // The centre pays (paid_by_associate_id left null). Both need a SAVED event: the
  // amounts proposed come from the saved cost.
  const createEventExpense = async (ev: DiningEvent, cost: DiningEventCost) => {
    const { data, error } = await supabase.from('expenses').insert([{
      date: ev.date, category_id: expenseCategoryId,
      amount: eventCost(ev, cost), description: eventExpenseDescription(ev),
    }]).select().single()
    if (error) { notifyError('Error creating expense: ' + error.message); return }
    const { error: linkError } = await supabase.from('dining_event_costs')
      .update({ expense_id: data.id }).eq('dining_event_id', ev.id)
    if (linkError) { notifyError('Expense created, but not linked to the event: ' + linkError.message); return }
    refreshCosts()
    refreshExpenses()
  }

  const updateEventExpense = async (ev: DiningEvent, cost: DiningEventCost) => {
    if (!cost.expense_id) return
    const { error } = await supabase.from('expenses').update({
      date: ev.date, amount: eventCost(ev, cost), description: eventExpenseDescription(ev),
    }).eq('id', cost.expense_id)
    if (error) { notifyError('Error updating expense: ' + error.message); return }
    refreshExpenses()
  }

  // ── Totals ────────────────────────────────────────────────────────
  const attending = useMemo(
    () => activeEvent?.attendees.filter(a => a.is_attending).length ?? 0,
    [activeEvent]
  )
  const total = useMemo(
    () => activeEvent?.attendees
      .filter(a => a.is_attending)
      .reduce((sum, a) => sum + (a.price_override ?? activeEvent.price_per_person), 0) ?? 0,
    [activeEvent]
  )

  const unpaid = useMemo(
    () => activeEvent ? unpaidExtras(activeEvent) : { count: 0, amount: 0 },
    [activeEvent]
  )

  const instrAttendees = activeEvent?.attendees.filter(a => a.person_type === 'instructor') ?? []
  const guests         = activeEvent?.attendees.filter(a => a.person_type !== 'instructor') ?? []
  const isMenu      = activeEvent?.type === 'menu'
  const eventPrice  = activeEvent?.price_per_person ?? 0

  // Provider cost / expense state of the open event
  const activeCost    = activeEvent ? costs[activeEvent.id] : undefined
  const activeCostEur = activeEvent ? eventCost(activeEvent, activeCost) : 0
  const activeDirty   = activeEvent ? dirtyIds.has(activeEvent.id) : false
  const linkedExpense = activeCost?.expense_id ? expenses.find(x => x.id === activeCost.expense_id) : undefined
  const expenseOutOfSync = !!(activeEvent && linkedExpense && (
    Math.abs(linkedExpense.amount - activeCostEur) > 0.005
    || linkedExpense.date !== activeEvent.date
    || linkedExpense.description !== eventExpenseDescription(activeEvent)))

  return (
    <div className="space-y-4">

      {/* ── Instructor presence ── */}
      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 px-4 py-3 flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide shrink-0">{i18n.planning.label_present_today[lang]}</span>
        {instructors.map(i => (
          <button
            key={i.id} onClick={() => togglePresence(i.id)}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium border transition-colors ${
              presence[i.id]
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400'
                : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-800 text-gray-400 dark:text-gray-400'
            }`}
          >
            {presence[i.id] ? '✓' : '○'} {i.first_name}
          </button>
        ))}
      </div>

      {/* ── Empty state ── */}
      {!activeEvent ? (
        <div className="bg-white dark:bg-gray-900 rounded-lg border-2 border-dashed border-gray-200 dark:border-gray-800 p-12 text-center">
          <p className="text-gray-400 dark:text-gray-400 mb-4">{i18n.planning.msg_no_event_selected[lang]}</p>
          <div className="flex justify-center gap-2">
            <button onClick={() => createEvent()} className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium">
              {i18n.planning.btn_new_event[lang]}
            </button>
            <button onClick={() => createEvent('braai')} className="px-6 py-2 border border-blue-600 text-blue-600 dark:text-blue-400 dark:border-blue-400 rounded-lg hover:bg-blue-50 dark:hover:bg-gray-800 font-medium">
              {i18n.planning.btn_new_braai[lang]}
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">

          {/* Event header */}
          <div className="p-4 border-b border-gray-100 dark:border-gray-800 space-y-3">
            <div className="flex flex-wrap gap-3 items-start">
              <input
                type="text" placeholder="Event name…" value={activeEvent.name}
                onChange={e => updateEvent({ name: e.target.value })}
                className="flex-1 min-w-[180px] text-lg font-bold border-0 border-b-2 border-gray-200 dark:border-gray-800 focus:border-blue-400 dark:focus:border-blue-700 focus:outline-none px-0 py-1"
              />
              <div className="flex items-center gap-2 ml-auto">
                {dirtyIds.has(activeEvent.id) && (
                  <button
                    onClick={() => saveEvent(activeEvent.id)}
                    className="px-4 py-1.5 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded shadow-sm animate-pulse"
                  >
                    💾 {i18n.common.btn_save[lang]}
                  </button>
                )}
                <button onClick={() => duplicateEvent(activeEvent)} className="px-3 py-1.5 text-sm border rounded hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-400">{i18n.planning.btn_duplicate[lang]}</button>
                <button onClick={() => deleteEvent(activeEvent.id)} className="px-3 py-1.5 text-sm border border-red-200 dark:border-red-900 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-red-500 dark:text-red-400">🗑</button>
                <button onClick={() => setActiveId(null)} className="px-3 py-1.5 text-sm border rounded hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-400">✕</button>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 items-center text-sm">
              <input type="date" value={activeEvent.date}
                onChange={e => updateEvent({ date: e.target.value })}
                className="border border-gray-200 dark:border-gray-800 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
              <input type="time" value={activeEvent.time}
                onChange={e => updateEvent({ time: e.target.value })}
                className="border border-gray-200 dark:border-gray-800 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
              <div className="flex rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">
                {(['count', 'menu'] as EventType[]).map(t => (
                  <button key={t} onClick={() => updateEvent({ type: t })}
                    className={`px-3 py-1 text-sm font-medium transition-colors ${activeEvent.type === t ? 'bg-blue-600 text-white' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'}`}
                  >
                    {t === 'count' ? '🔢 Count' : '🍽️ Menu'}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <span className="text-gray-400 dark:text-gray-400 text-xs">default €</span>
                <NumInput step="any" min="0" value={activeEvent.price_per_person}
                  onValue={n => updateEvent({ price_per_person: n })}
                  className="w-20 border border-gray-200 dark:border-gray-800 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400"
                  placeholder="0"
                />
                <span className="text-gray-400 dark:text-gray-400 text-xs">/pers.</span>
              </div>
              <input type="text" value={activeEvent.notes} placeholder="Notes…"
                onChange={e => updateEvent({ notes: e.target.value })}
                className="flex-1 min-w-[140px] border border-gray-200 dark:border-gray-800 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
            </div>

            {/* Daily figure + provider cost */}
            <div className="flex flex-wrap gap-x-4 gap-y-2 items-center text-sm border-t border-gray-100 dark:border-gray-800 pt-3">
              <label className="flex items-center gap-2 cursor-pointer text-gray-700 dark:text-gray-300">
                <input type="checkbox" checked={activeCost?.count_in_daily ?? false}
                  onChange={e => updateCost({ count_in_daily: e.target.checked })} />
                Count in the day's figure
              </label>
              <div className="flex items-center gap-1">
                <span className="text-gray-400 dark:text-gray-400 text-xs">provider cost €</span>
                <NumInput blankZero min="0" step="any" value={activeCost?.cost_amount ?? 0}
                  onValue={n => updateCost({ cost_amount: n })}
                  className="w-24 border border-gray-200 dark:border-gray-800 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400"
                  placeholder="0" />
                <select value={activeCost?.cost_mode ?? 'total'}
                  onChange={e => updateCost({ cost_mode: e.target.value as DiningEventCost['cost_mode'] })}
                  className="border border-gray-200 dark:border-gray-800 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400">
                  <option value="total">in total</option>
                  <option value="per_person">per person</option>
                </select>
              </div>
              {activeCostEur > 0 && (
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  = €{activeCostEur.toFixed(2)}{activeCost?.cost_mode === 'per_person' && ` (${eventHeadcount(activeEvent)} present)`}
                </span>
              )}
              {activeCost?.count_in_daily && (
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  Daily: €{eventDailyContribution(activeEvent, activeCost).toFixed(2)} net
                </span>
              )}
            </div>

            {/* Expense in Accounting: proposed, never created on its own */}
            {activeCostEur > 0 && !linkedExpense && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <select value={expenseCategoryId} onChange={e => setPickedCategoryId(e.target.value)}
                  className="border border-gray-200 dark:border-gray-800 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400">
                  <option value="" disabled>Category…</option>
                  {expenseCategories.filter(c => !c.archived).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <button
                  disabled={activeDirty || !activeCost || !expenseCategoryId}
                  onClick={() => createEventExpense(activeEvent, activeCost!)}
                  title={activeDirty ? 'Save the event first' : !expenseCategoryId ? 'Pick a category' : 'Paid by the centre, dated on the event day'}
                  className="px-3 py-1 text-sm border border-amber-300 dark:border-amber-800 rounded text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Create expense (€{activeCostEur.toFixed(2)})
                </button>
                {activeDirty && <span className="text-xs text-gray-400 dark:text-gray-400">save the event first</span>}
              </div>
            )}
            {linkedExpense && (expenseOutOfSync ? (
              <div className="flex flex-wrap items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
                <span>Expense is €{linkedExpense.amount.toFixed(2)}, cost is now €{activeCostEur.toFixed(2)}</span>
                <button
                  disabled={activeDirty}
                  onClick={() => updateEventExpense(activeEvent, activeCost!)}
                  title={activeDirty ? 'Save the event first' : undefined}
                  className="px-3 py-1 text-sm border border-amber-300 dark:border-amber-800 rounded hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Update expense
                </button>
                {activeDirty && <span className="text-xs text-gray-400 dark:text-gray-400">save the event first</span>}
              </div>
            ) : (
              <div className="text-xs text-emerald-700 dark:text-emerald-400">✓ Expense recorded in Accounting (€{linkedExpense.amount.toFixed(2)})</div>
            ))}
          </div>

          {/* Totals bar */}
          <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 border-b flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{attending}</span>
                <span className="text-sm text-gray-500 dark:text-gray-400">
                  {attending === 1 ? i18n.planning.label_person_attending[lang] : i18n.planning.label_people_attending[lang]}
                  {activeEvent.attendees.length > attending && (
                    <span className="ml-1 text-gray-400 dark:text-gray-400">{i18n.planning.label_of_total[lang].replace('{count}', String(activeEvent.attendees.length))}</span>
                  )}
                </span>
              </div>
              {eventPrice > 0 && (
                <div className="flex items-center gap-1 border-l pl-4">
                  <span className="text-xl font-bold text-blue-600 dark:text-blue-400">€{total.toFixed(0)}</span>
                  <span className="text-xs text-gray-400 dark:text-gray-400">total</span>
                </div>
              )}
              {unpaid.count > 0 && (
                <div className="flex items-center gap-1 border-l pl-4" title="Extras have no booking to charge — collect on the spot">
                  <span className="text-sm font-semibold text-amber-600 dark:text-amber-400">€{unpaid.amount.toFixed(0)}</span>
                  <span className="text-xs text-amber-500 dark:text-amber-400">to collect ({unpaid.count})</span>
                </div>
              )}
            </div>
            <div className="flex rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">
              {(['table', 'cards'] as View[]).map(v => (
                <button key={v} onClick={() => setView(v)}
                  className={`px-3 py-1 text-xs font-medium transition-colors ${view === v ? 'bg-blue-600 text-white' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'}`}
                >
                  {v === 'table' ? '⊞ Table' : '⊟ Cards'}
                </button>
              ))}
            </div>
          </div>

          {/* Attendee list */}
          <div className="p-4">
            {view === 'table' ? (
              <div className="overflow-x-auto">
                <table className={`text-sm ${isMenu ? 'w-full' : 'md:w-auto w-full'}`}>
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-800">
                      <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 w-56">Name</th>
                      <th className="px-3 py-2 text-center text-xs font-semibold text-gray-500 dark:text-gray-400">✓</th>
                      {isMenu && MENU_FIELDS.map(f => (
                        <th key={f.key} className="px-1 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 min-w-[90px]">{f.label}</th>
                      ))}
                      {eventPrice > 0 && <th className="px-2 py-2 text-right text-xs font-semibold text-gray-500 dark:text-gray-400">Price</th>}
                      {eventPrice > 0 && <th className="px-3 py-2 text-right text-xs font-semibold text-gray-500 dark:text-gray-400">Total</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {instrAttendees.length > 0 && (
                      <tr><td colSpan={99} className="pt-2 pb-1 px-3">
                        <span className="text-xs font-semibold text-gray-400 dark:text-gray-400 uppercase tracking-wide">{i18n.planning.label_instructors[lang]}</span>
                      </td></tr>
                    )}
                    {instrAttendees.map(a => (
                      <AttendeeTableRow key={a.id} a={a} isMenu={isMenu} eventPrice={eventPrice} onUpdate={updateAttendee} onRemove={removeAttendee} />
                    ))}
                    {guests.length > 0 && (
                      <tr><td colSpan={99} className="pt-3 pb-1 px-3">
                        <span className="text-xs font-semibold text-gray-400 dark:text-gray-400 uppercase tracking-wide">{i18n.planning.label_guests[lang]}</span>
                      </td></tr>
                    )}
                    {guests.map(a => (
                      <AttendeeTableRow key={a.id} a={a} isMenu={isMenu} eventPrice={eventPrice} onUpdate={updateAttendee} onRemove={removeAttendee} />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="space-y-2">
                {instrAttendees.length > 0 && <>
                  <SectionLabel label={i18n.planning.label_instructors[lang]} count={instrAttendees.length} />
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {instrAttendees.map(a => (
                      <AttendeeCard key={a.id} a={a} isMenu={isMenu} eventPrice={eventPrice} onUpdate={updateAttendee} onRemove={removeAttendee} />
                    ))}
                  </div>
                </>}
                {guests.length > 0 && <>
                  <SectionLabel label={i18n.planning.label_guests[lang]} count={guests.length} />
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {guests.map(a => (
                      <AttendeeCard key={a.id} a={a} isMenu={isMenu} eventPrice={eventPrice} onUpdate={updateAttendee} onRemove={removeAttendee} />
                    ))}
                  </div>
                </>}
              </div>
            )}

            {/* Add extra */}
            <div className="flex gap-2 mt-4 pt-3 border-t border-gray-100 dark:border-gray-800">
              <input
                type="text" value={extraName} placeholder="Add someone manually…"
                onChange={e => setExtraName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addExtra()}
                className="flex-1 text-sm border border-gray-200 dark:border-gray-800 rounded px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
              <button onClick={addExtra} disabled={!extraName.trim()}
                className="px-4 py-1.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm rounded font-medium disabled:opacity-40"
              >+ Add</button>
            </div>
            <button onClick={addStayingGuests}
              className="mt-2 w-full sm:w-auto px-4 py-1.5 border border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 text-sm rounded"
            >{i18n.planning.btn_add_staying_guests[lang]} ({fmtDate(activeEvent.date)})</button>
          </div>
        </div>
      )}

      {/* New event button (when one is already open) */}
      {activeEvent && (
        <div className="flex gap-2">
          <button onClick={() => createEvent()} className="flex-1 py-2 border-2 border-dashed border-gray-200 dark:border-gray-800 rounded-lg text-gray-400 dark:text-gray-400 hover:border-blue-300 dark:hover:border-blue-800 hover:text-blue-500 dark:hover:text-blue-400 text-sm transition-colors">
            {i18n.planning.btn_new_event[lang]}
          </button>
          <button onClick={() => createEvent('braai')} className="flex-1 py-2 border-2 border-dashed border-gray-200 dark:border-gray-800 rounded-lg text-gray-400 dark:text-gray-400 hover:border-blue-300 dark:hover:border-blue-800 hover:text-blue-500 dark:hover:text-blue-400 text-sm transition-colors">
            {i18n.planning.btn_new_braai[lang]}
          </button>
        </div>
      )}

      {/* ── History ── */}
      <div>
        <button onClick={() => setShowHistory(h => !h)} className="flex items-center gap-2 text-sm font-medium text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 py-1">
          <span className={`transition-transform inline-block ${showHistory ? 'rotate-90' : ''}`}>▶</span>
          {i18n.planning.label_history_events[lang].replace('{count}', String(events.length))}
        </button>
        {showHistory && (
          <div className="mt-2 space-y-1">
            {events.map(ev => {
              const evAttendees = ev.attendees ?? []
              const evAttending = evAttendees.filter(a => a.is_attending).length
              const evTotal = evAttendees.filter(a => a.is_attending).reduce((s, a) => s + (a.price_override ?? ev.price_per_person), 0)
              const evUnpaid = unpaidExtras(ev)
              return (
                <div
                  key={ev.id}
                  onClick={() => setActiveId(ev.id)}
                  className={`flex items-center gap-3 px-3 py-2 rounded-lg border cursor-pointer transition-colors text-sm ${
                    ev.id === activeId ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900' : 'bg-white dark:bg-gray-900 border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800'
                  }`}
                >
                  <span>{ev.type === 'menu' ? '🍽️' : '🍖'}</span>
                  <span className="font-medium text-gray-800 dark:text-gray-200 flex-1 truncate">{ev.name || '(unnamed)'}</span>
                  <span className="text-gray-400 dark:text-gray-400 shrink-0">{fmtDate(ev.date)} · {ev.time}</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">{evAttending} pers.</span>
                  {ev.price_per_person > 0 && <span className="text-blue-600 dark:text-blue-400 font-semibold shrink-0">€{evTotal}</span>}
                  {evUnpaid.count > 0 && (
                    <span className="text-amber-600 dark:text-amber-400 font-semibold shrink-0 text-xs" title={`${evUnpaid.count} extra guest(s) still to pay`}>
                      €{evUnpaid.amount} to collect
                    </span>
                  )}
                  <button onClick={e => { e.stopPropagation(); duplicateEvent(ev) }} className="text-gray-300 dark:text-gray-500 hover:text-blue-500 dark:hover:text-blue-400 shrink-0">⧉</button>
                  <button onClick={e => { e.stopPropagation(); deleteEvent(ev.id) }} className="text-gray-300 dark:text-gray-500 hover:text-red-400 dark:hover:text-red-300 shrink-0">🗑</button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

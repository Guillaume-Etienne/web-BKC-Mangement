import { useState, useCallback, useRef, useMemo, useEffect, useLayoutEffect, type JSX } from 'react'
import { useLanguage } from '../../contexts/LanguageContext'
import { i18n } from '../../data/i18n'
import PlanningRow from './PlanningRow'
import TotalsRow from './TotalsRow'
import UnassignedRow, { UNASSIGNED_ROOM_ID } from './UnassignedRow'
import LessonWeekView from './LessonWeekView'
import NowView from './NowView'
import ForecastView from './ForecastView'
import OutlookView from './OutlookView'
import { useProspects } from './useProspects'
import { ProspectBars, ProspectControls, ProspectLegend, ProspectNights, ProspectsToPlace, UndatedProspects } from './ProspectParts'
import ProspectPanel from './ProspectPanel'
import { nightlyRooms, stackLanes } from '../../utils/prospects'
import type { QuoteBookingStart } from '../../utils/quoteToBooking'
import type { Booking, BookingRoom, Lesson, DayActivity, EquipmentRental, HouseRental, PriceItem, BookingParticipant, Room, Accommodation, AccommodationType, Season, Lang } from '../../types/database'
import { seasonWindowAt, seasonOffsetBounds, monthColumns } from '../../utils/seasonWindow'
import { toISODate, fromISODate, localeTag, daysBetween } from '../../utils/dates'
import { stayBookings } from '../../utils/dayVisitor'
import { saveWalkIn, type WalkInRequest } from './walkInSave'
import { useBookingDrag, CELL_W, type DragMode } from '../../hooks/useBookingDrag'
import { useAccommodations, useRooms } from '../../hooks/useAccommodations'
import { useTable } from '../../hooks/useSupabase'
import { usePriceTiers } from '../../hooks/usePriceTiers'
import { useAgencies, useAgencyBillingLines } from '../../hooks/useAgencies'
import { useBookings, useBookingRooms, useBookingParticipants } from '../../hooks/useBookings'
import { useLessons, useDayActivities } from '../../hooks/useLessons'
import { useInstructors } from '../../hooks/useInstructors'
import { useClients } from '../../hooks/useClients'
import { useEquipment, useEquipmentRentals } from '../../hooks/useEquipment'
import { supabase } from '../../lib/supabase'
import { ensureInHouseProvider, buildBilledActivities, planBilledActivityChanges } from '../../utils/billedActivities'
import type { BillActivityRequest } from '../../utils/billedActivities'
import type { ActivityBooking } from '../../types/database'
import { useTrackTab } from '../../hooks/useTrackTab'
import Modal from '../common/Modal'
import { notifyError, notifyInfo } from '../../lib/notify'
import { askConfirm } from '../../lib/confirm'

// ── Booking quick view modal ───────────────────────────────────────────────────

function statusLabel(lang: Lang, status: string): string {
  if (status === 'confirmed')   return i18n.bookings.status_confirmed[lang]
  if (status === 'provisional') return i18n.bookings.status_provisional[lang]
  if (status === 'cancelled')   return i18n.bookings.status_cancelled[lang]
  return status
}
const STATUS_COLOR: Record<string, string> = { confirmed: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-400', provisional: 'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-400', cancelled: 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400' }

interface BookingQuickViewProps {
  booking: Booking
  rooms: Room[]
  accommodations: Accommodation[]
  bookingRooms: BookingRoom[]
  participants: BookingParticipant[]
  onClose: () => void
  onEdit: () => void
  /** A bungalow stay → the Palmeiras account on that bungalow (2026-12-04). */
  onOpenPalmeiras?: (bungalow: string) => void
}

function BookingQuickView({ booking, rooms, accommodations, bookingRooms, participants, onClose, onEdit, onOpenPalmeiras }: BookingQuickViewProps) {
  const { lang } = useLanguage()
  const t = i18n.bookings
  const clientName = booking.client ? `${booking.client.first_name} ${booking.client.last_name}` : '?'
  const roomLabels = bookingRooms
    .filter(br => br.booking_id === booking.id)
    .map(br => {
      const room = rooms.find(r => r.id === br.room_id)
      const acc  = room ? accommodations.find(a => a.id === room.accommodation_id) : null
      return acc && room ? `${acc.name} / ${room.name}` : '?'
    })

  const rows: [string, string][] = [
    [t.label_check_in[lang],  booking.check_in],
    [t.label_check_out[lang], booking.check_out],
    [i18n.common.label_status[lang], statusLabel(lang, booking.status)],
    [t.label_rooms[lang],     roomLabels.join(', ') || '—'],
    [i18n.bookings.label_guests_count[lang], participants.length > 0 ? participants.map(p => `${p.first_name}${p.last_name ? ` ${p.last_name}` : ''}`).join(', ') : '—'],
    [t.label_lessons[lang],   String(booking.num_lessons)],
    [t.label_rentals[lang],   String(booking.num_equipment_rentals)],
    [t.label_wing[lang],      String(booking.num_wing_lessons)],
    [t.label_center_access[lang], String(booking.num_center_access)],
  ]
  if (booking.notes) rows.push([i18n.common.label_notes[lang], booking.notes])
  const bungalows = [...new Set(bookingRooms
    .filter(br => br.booking_id === booking.id)
    .map(br => accommodations.find(a => a.id === rooms.find(r => r.id === br.room_id)?.accommodation_id))
    .filter(a => a?.type === 'bungalow').map(a => a!.name))]

  return (
    <Modal onClose={onClose} lightDismiss backdropClassName="backdrop:bg-black/40">
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-xl w-full max-w-sm" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <div className="flex items-center gap-2">
            <span className="font-bold text-gray-800 dark:text-gray-200">
              #{String(booking.booking_number).padStart(3, '0')} — {clientName}
            </span>
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLOR[booking.status]}`}>
              {statusLabel(lang, booking.status)}
            </span>
          </div>
          <button onClick={onClose} className="text-gray-400 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 text-xl leading-none">✕</button>
        </div>
        <div className="px-4 py-3 space-y-1.5">
          {rows.map(([label, value]) => (
            <div key={label} className="flex gap-2 text-sm">
              <span className="text-gray-400 dark:text-gray-400 w-20 shrink-0">{label}</span>
              <span className="text-gray-800 dark:text-gray-200 font-medium">{value}</span>
            </div>
          ))}
        </div>
        <div className="px-4 pb-4 space-y-2">
          {onOpenPalmeiras && bungalows.map(name => (
            <button key={name} onClick={() => { onClose(); onOpenPalmeiras(name) }}
              className="w-full py-2 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/40 text-teal-800 dark:text-teal-300 text-sm font-medium rounded-lg border border-teal-200 dark:border-teal-900">
              🌴 {name} — {i18n.accounting.palm_open_in_account[lang]}
            </button>
          ))}
          <button
            onClick={onEdit}
            className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            ✏️ {i18n.bookings.title_edit_booking[lang]}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ── Draft move types ──────────────────────────────────────────────────────────
interface RoomSwap { from: string; to: string }
interface DraftMove {
  checkIn: string
  checkOut: string
  originalCheckIn: string
  originalCheckOut: string
  roomSwaps: RoomSwap[]
  roomRemovals: string[]   // room_ids to delete from booking (e.g. other room when full-house → bungalow)
}

// ── Validate modal (module scope) ─────────────────────────────────────────────
interface ValidateModalProps {
  draftMoves: Map<string, DraftMove>
  bookings: Booking[]
  rooms: { id: string; name: string; accommodation_id: string }[]
  accommodations: { id: string; name: string }[]
  onConfirm: () => Promise<void>
  onCancel: () => void
}
function ValidateModal({ draftMoves, bookings, rooms, accommodations, onConfirm, onCancel }: ValidateModalProps): JSX.Element {
  const { lang } = useLanguage()
  const [saving, setSaving] = useState(false)

  function roomLabel(roomId: string): string {
    // A swap out of the pseudo-room is an assignment, not a move: it has to read
    // as one here, or the modal would announce saving a room called "?".
    if (roomId === UNASSIGNED_ROOM_ID) return i18n.pages.legend_unassigned[lang]
    const room = rooms.find(r => r.id === roomId)
    if (!room) return '?'
    const acc = accommodations.find(a => a.id === room.accommodation_id)
    return acc ? `${acc.name}/${room.name}` : room.name
  }

  async function handleConfirm() {
    setSaving(true)
    await onConfirm()
    setSaving(false)
  }

  const entries = Array.from(draftMoves.entries()).map(([bookingId, draft]) => {
    const booking = bookings.find(b => b.id === bookingId)
    const clientName = booking?.client
      ? `${booking.client.first_name} ${booking.client.last_name}`
      : '?'
    const bookingNum = booking ? `#${String(booking.booking_number).padStart(3, '0')}` : '?'
    const datesChanged = draft.checkIn !== draft.originalCheckIn || draft.checkOut !== draft.originalCheckOut
    return { bookingId, bookingNum, clientName, draft, datesChanged }
  })

  return (
    <Modal onClose={onCancel}>
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow-lg w-full max-w-xl max-h-[80vh] flex flex-col">
        <div className="flex justify-between items-center p-4 border-b">
          <h3 className="font-bold text-gray-800 dark:text-gray-200">
            {(draftMoves.size > 1 ? i18n.pages.title_confirm_moves[lang] : i18n.pages.title_confirm_move[lang]).replace('{count}', String(draftMoves.size))}
          </h3>
          <button onClick={onCancel} className="text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 text-xl font-bold">✕</button>
        </div>
        <div className="overflow-y-auto flex-1 p-4 space-y-3">
          {entries.map(({ bookingId, bookingNum, clientName, draft, datesChanged }) => (
            <div key={bookingId} className="bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-800 rounded-lg p-3 text-sm space-y-1">
              <p className="font-semibold text-gray-800 dark:text-gray-200">{bookingNum} — {clientName}</p>
              {datesChanged && (
                <p className="text-gray-600 dark:text-gray-400">
                  📅 <span className="line-through text-gray-400 dark:text-gray-400">{draft.originalCheckIn} → {draft.originalCheckOut}</span>
                  {' '}→ <span className="font-medium text-blue-700 dark:text-blue-400">{draft.checkIn} → {draft.checkOut}</span>
                </p>
              )}
              {draft.roomSwaps.map((s, i) => (
                <p key={i} className="text-gray-600 dark:text-gray-400">
                  🏠 <span className="line-through text-gray-400 dark:text-gray-400">{roomLabel(s.from)}</span>
                  {' '}→ <span className="font-medium text-blue-700 dark:text-blue-400">{roomLabel(s.to)}</span>
                </p>
              ))}
              {draft.roomRemovals.map((rid, i) => (
                <p key={`rm-${i}`} className="text-red-600 dark:text-red-400">
                  ✕ <span className="line-through">{roomLabel(rid)}</span> <span className="text-xs">(freed)</span>
                </p>
              ))}
            </div>
          ))}
        </div>
        <div className="flex gap-3 p-4 border-t">
          <button onClick={onCancel}
            className="flex-1 px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600 font-medium text-sm">
            {i18n.common.btn_cancel[lang]}
          </button>
          <button onClick={handleConfirm} disabled={saving}
            className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium text-sm disabled:opacity-60">
            {saving ? i18n.pages.btn_saving[lang] : `✓ ${i18n.pages.btn_confirm_save[lang]}`}
          </button>
        </div>
      </div>
    </Modal>
  )
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(y, m - 1, d + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function getMondayOfWeek(date: Date): Date {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  const day = d.getDay()
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day))
  return d
}

interface PlanningViewProps {
  onOpenBooking?: (id: string) => void
  onOpenPalmeiras?: (bungalow: string) => void
  onOpenEnquiry?: (id: string) => void
  /** Arriving from an enquiry: Prospects on, its panel open, its dates in view. */
  initialProspectId?: string | null
  onProspectOpened?: () => void
  onStartBooking?: (start: QuoteBookingStart) => void
}

export default function PlanningView({ onOpenBooking, onOpenPalmeiras, onOpenEnquiry, initialProspectId, onProspectOpened, onStartBooking }: PlanningViewProps = {}) {
  const { lang } = useLanguage()
  const { data: accommodations } = useAccommodations()
  const { data: rooms } = useRooms()
  const { data: houseRentals } = useTable<HouseRental>('house_rentals')
  const { data: bookingsData } = useBookings()
  const { data: bookingRoomsData } = useBookingRooms()
  const { data: lessonsData } = useLessons()
  const { data: dayActivitiesData } = useDayActivities()
  const { data: instructors } = useInstructors()
  const { data: clients, refresh: refreshClients } = useClients()
  const { data: equipment } = useEquipment()
  const { data: rentalsData } = useEquipmentRentals()
  const { data: priceItems } = useTable<PriceItem>('price_items')
  const { data: priceTiers } = usePriceTiers()
  const { data: bookingParticipants, refresh: refreshParticipants } = useBookingParticipants()
  // Agency short codes: the "(FF)" badge shown beside a guest's name on a
  // booking that came through a partner agency (see agencyMarker).
  const { data: agencies } = useAgencies()
  const { data: agencyBillingLines } = useAgencyBillingLines()
  const now = new Date()

  // ── Season ──────────────────────────────────────────────────────
  // From the `seasons` table — the same rows Accounting reads — so the two
  // screens can no longer disagree on where a season starts. The grid keeps its
  // old Sep→Mar window while that table is empty (see utils/seasonWindow.ts).
  const { data: seasons } = useTable<Season>('seasons', { order: 'start_date' })
  const [seasonOffset, setSeasonOffset] = useState(0)

  const season = useMemo(() => seasonWindowAt(seasons, now, seasonOffset),
    // `now` is re-created each render; the day it represents is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seasons, seasonOffset, toISODate(now)])
  const seasonBounds = useMemo(() => seasonOffsetBounds(seasons, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seasons, toISODate(now)])

  const seasonStart = season.start
  const seasonEnd   = season.end

  const totalDays = useMemo(() =>
    Math.round((seasonEnd.getTime() - seasonStart.getTime()) / 86400000) + 1
  , [seasonStart, seasonEnd])

  // Column of today in the season grid (outside the window → no highlight).
  const todayIndex = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - seasonStart.getTime()) / 86400000
  )

  // Month groups for the two-row header, clipped to the window: a season typed
  // by hand can start or end mid-month, unlike the Sep 1 → Mar 31 it replaces.
  const monthGroups = useMemo(
    () => monthColumns(seasonStart, seasonEnd, MONTH_NAMES, MONTH_SHORT),
    [seasonStart, seasonEnd])

  // ── Month nav ────────────────────────────────────────────────────
  const currentMonthIdx = useMemo(() => {
    const m = now.getMonth()
    const y = now.getFullYear()
    // Iterate by calendar month to avoid DST millisecond drift
    const cursor = new Date(seasonStart.getFullYear(), seasonStart.getMonth(), 1)
    for (let i = 0; i < monthGroups.length; i++) {
      if (cursor.getMonth() === m && cursor.getFullYear() === y) return i
      cursor.setMonth(cursor.getMonth() + 1)
    }
    return 0
  }, [monthGroups, seasonStart])

  const [navMonthIdx, setNavMonthIdx] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)

  const scrollToMonthIdx = useCallback((idx: number) => {
    if (scrollRef.current && monthGroups[idx]) {
      scrollRef.current.scrollLeft = monthGroups[idx].colStart * CELL_W
    }
  }, [monthGroups])

  const prevMonth = () => {
    const newIdx = Math.max(0, navMonthIdx - 1)
    setNavMonthIdx(newIdx)
    scrollToMonthIdx(newIdx)
  }
  const nextMonth = () => {
    const newIdx = Math.min(monthGroups.length - 1, navMonthIdx + 1)
    setNavMonthIdx(newIdx)
    scrollToMonthIdx(newIdx)
  }
  /** Puts today's column in the middle of the grid. False when there is nothing
   *  to centre on: grid not mounted, or today outside the displayed season. The
   *  browser clamps scrollLeft at both ends of the season. */
  const centerOnToday = useCallback(() => {
    const el = scrollRef.current
    if (!el || todayIndex < 0 || todayIndex >= totalDays) return false
    // 80 = the w-20 sticky label column.
    el.scrollLeft = 80 + (todayIndex + 0.5) * CELL_W - el.clientWidth / 2
    return true
  }, [todayIndex, totalDays])

  const goToNow = () => {
    setNavMonthIdx(currentMonthIdx)
    if (!centerOnToday()) scrollToMonthIdx(currentMonthIdx)
  }

  const changeSeason = (delta: number) => {
    setSeasonOffset(o => Math.min(seasonBounds.max, Math.max(seasonBounds.min, o + delta)))
    setNavMonthIdx(0)
    // the scroll position of the new season is set by the layout effect below
  }

  // ── Local state synced from hooks (needed for optimistic drag updates) ──────
  const [bookings, setBookings] = useState<Booking[]>([])
  const [bookingRooms, setBookingRooms] = useState<BookingRoom[]>([])
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [dayActivities, setDayActivities] = useState<DayActivity[]>([])
  const [rentals, setRentals] = useState<EquipmentRental[]>([])

  useEffect(() => setBookings(bookingsData), [bookingsData])
  useEffect(() => setBookingRooms(bookingRoomsData), [bookingRoomsData])
  useEffect(() => setLessons(lessonsData), [lessonsData])
  useEffect(() => setDayActivities(dayActivitiesData), [dayActivitiesData])
  useEffect(() => setRentals(rentalsData), [rentalsData])

  // ── Booking quick view ──────────────────────────────────────────────────────
  const [quickViewBookingId, setQuickViewBookingId] = useState<string | null>(null)
  const quickViewBooking = quickViewBookingId ? bookings.find(b => b.id === quickViewBookingId) ?? null : null

  // ── Draft moves ────────────────────────────────────────────────────────────
  const [draftMoves, setDraftMoves] = useState<Map<string, DraftMove>>(new Map())
  const [showValidateModal, setShowValidateModal] = useState(false)

  // Refs so callbacks always see latest data without stale closure
  const bookingsRef = useRef(bookings)
  useEffect(() => { bookingsRef.current = bookings }, [bookings])
  const roomsRef = useRef(rooms)
  useEffect(() => { roomsRef.current = rooms }, [rooms])
  const bookingRoomsRef = useRef(bookingRooms)
  useEffect(() => { bookingRoomsRef.current = bookingRooms }, [bookingRooms])

  // Visual positions merge draft changes on top of saved data
  const resolvedBookings = useMemo(() =>
    bookings.map(b => {
      const d = draftMoves.get(b.id)
      return d ? { ...b, check_in: d.checkIn, check_out: d.checkOut } : b
    }), [bookings, draftMoves])

  /** What the accommodation grid draws: stays only. A walk-in visit has no
   *  room by design — it lives in the Daily tab and the client file, and would
   *  otherwise fill the "No room" row with one-day bars (utils/dayVisitor.ts). */
  const gridBookings = useMemo(() => stayBookings(resolvedBookings), [resolvedBookings])

  const resolvedBookingRooms = useMemo(() => {
    const saved = bookingRooms
      .filter(br => {
        const d = draftMoves.get(br.booking_id)
        return !d || !d.roomRemovals.includes(br.room_id)
      })
      .map(br => {
        const d = draftMoves.get(br.booking_id)
        if (!d) return br
        const swap = d.roomSwaps.find(s => s.from === br.room_id)
        return swap ? { ...br, room_id: swap.to } : br
      })

    // A booking dragged out of the "no room" row has no saved row to rewrite —
    // the draft is an INSERT. Adding it here is what makes the bar land in the
    // target room instead of vanishing until the changes are validated.
    const assigned: BookingRoom[] = []
    for (const [bookingId, draft] of draftMoves) {
      for (const swap of draft.roomSwaps) {
        if (swap.from === UNASSIGNED_ROOM_ID) assigned.push({ booking_id: bookingId, room_id: swap.to })
      }
    }
    return [...saved, ...assigned]
  }, [bookingRooms, draftMoves])

  /** Bookings with no room at all, clipped to the displayed season — the state
   *  every booking born in the public form starts in (BookingsPage is the only
   *  screen that writes `booking_rooms`). Without a row of their own they were
   *  simply absent from the grid: no bar, no warning, nothing to notice. */
  const unassignedBookings = useMemo(() => {
    const assignedIds = new Set(resolvedBookingRooms.map(br => br.booking_id))
    const fromISO = toISODate(seasonStart)
    const toISO   = toISODate(seasonEnd)
    return gridBookings.filter(b =>
      b.status !== 'cancelled' &&
      !assignedIds.has(b.id) &&
      b.check_in <= toISO && b.check_out >= fromISO)
  }, [gridBookings, resolvedBookingRooms, seasonStart, seasonEnd])

  const [unassignedOpen, setUnassignedOpen] = useState(false)

  // Prospects over the grid (2026-12-25): off by default, never a booking.
  const prospects = useProspects(initialProspectId)

  // ── Tabs / lesson view ───────────────────────────────────────────
  const [planningTab, setPlanningTab] = useState<'accommodations' | 'lessons' | 'now' | 'forecast' | 'outlook'>('accommodations')
  useTrackTab('planning', planningTab)

  // The grid opens on today — on page load, when coming back to this tab and
  // when the season changes; a season without today starts at its first day.
  // Runs again if the `seasons` rows arrive and move the window, but not on a
  // data refresh, which must not undo the user's own scrolling.
  useLayoutEffect(() => {
    if (planningTab !== 'accommodations') return
    if (centerOnToday()) setNavMonthIdx(currentMonthIdx)
    else if (scrollRef.current) scrollRef.current.scrollLeft = 0
  }, [planningTab, centerOnToday, currentMonthIdx])
  // After the centring above, so it wins: scroll to the prospect we came for.
  const wantedProspect = initialProspectId ? prospects.dated.find(p => p.id === initialProspectId) : undefined
  useEffect(() => {
    const el = scrollRef.current
    if (!wantedProspect || !el || seasons.length === 0) return
    const day = daysBetween(toISODate(seasonStart), wantedProspect.from)
    if (day >= 0 && day < totalDays) {
      el.scrollLeft = Math.max(0, (day - 3) * CELL_W)
      const idx = monthGroups.filter(m => m.colStart <= day).length - 1
      if (idx >= 0) setNavMonthIdx(idx)
    } else {
      notifyInfo(i18n.prospects.msg_other_season[lang])
    }
    onProspectOpened?.()
  }, [wantedProspect, seasons, seasonStart, totalDays, monthGroups, onProspectOpened, lang])
  const [weekStart, setWeekStart] = useState<Date>(() => getMondayOfWeek(new Date()))

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart)
    d.setDate(weekStart.getDate() + i)
    return d
  })
  const weekEnd = weekDays[6]
  const weekLabel = `${weekStart.toLocaleDateString(localeTag(lang), { day: 'numeric', month: 'short' })} – ${weekEnd.toLocaleDateString(localeTag(lang), { day: 'numeric', month: 'short', year: 'numeric' })}`

  const prevWeek = () => setWeekStart(d => { const nd = new Date(d); nd.setDate(nd.getDate() - 7); return nd })
  const nextWeek = () => setWeekStart(d => { const nd = new Date(d); nd.setDate(nd.getDate() + 7); return nd })
  const goToToday = () => setWeekStart(getMondayOfWeek(new Date()))

  // ── Daily tab: how many days to show — 1 / 3 (± 1 day) / Week ──────────────
  const shiftDate = (d: Date, n: number) => { const nd = new Date(d); nd.setDate(nd.getDate() + n); return nd }
  // Normalized to local midnight (like getMondayOfWeek) so the UTC-based ISO key used
  // for lookups can't drift a day off from the local calendar date shown on the card.
  const todayMidnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d }
  const [dayCount, setDayCount] = useState<1 | 3 | 7>(() => (typeof window !== 'undefined' && window.innerWidth < 768) ? 1 : 7)
  const [focusedDay, setFocusedDay] = useState<Date>(todayMidnight)
  // en-GB, not en-US: "Fri, 31 Jul" reads day-then-month like every other date
  // in the app, where en-US would put "Fri, Jul 31".
  const focusedDayLabel = focusedDay.toLocaleDateString(localeTag(lang), { weekday: 'short', day: 'numeric', month: 'short' })
  const prevDay = () => setFocusedDay(d => shiftDate(d, -1))
  const nextDay = () => setFocusedDay(d => shiftDate(d, 1))
  const goToTodayDay = () => setFocusedDay(todayMidnight())
  // Jump straight to a picked date — the arrows are too slow to cross months.
  // Week view snaps to that week's Monday; day/3-day views focus the date itself.
  const goToDate = (iso: string) => {
    if (!iso) return
    const picked = fromISODate(iso)
    if (dayCount === 7) setWeekStart(getMondayOfWeek(picked))
    else setFocusedDay(picked)
  }
  const daysToShow =
    dayCount === 1 ? [focusedDay] :
    dayCount === 3 ? [shiftDate(focusedDay, -1), focusedDay, shiftDate(focusedDay, 1)] :
    weekDays

  // ── Accommodations ───────────────────────────────────────────────
  const activeAccommodations = accommodations.filter(a => a.is_active)
  const roomOrder: string[] = []
  for (const acc of activeAccommodations) {
    for (const room of rooms.filter(r => r.accommodation_id === acc.id)) {
      roomOrder.push(room.id)
    }
  }

  // Pre-compute unavailable day-index sets for house-type accommodations.
  // A day is unavailable if no house_rental period covers it.
  const unavailableByAccommodation = useMemo(() => {
    const map = new Map<string, Set<number>>()
    for (const acc of activeAccommodations) {
      if (acc.type !== 'house') continue
      const rentals = houseRentals.filter((r: HouseRental) => r.accommodation_id === acc.id)
      if (rentals.length === 0) {
        // No rentals at all → every day unavailable
        map.set(acc.id, new Set(Array.from({ length: totalDays }, (_, i) => i)))
        continue
      }
      const unavailable = new Set<number>()
      for (let i = 0; i < totalDays; i++) {
        // Compute local date for day i (avoids UTC drift)
        const d = new Date(seasonStart.getFullYear(), seasonStart.getMonth(), seasonStart.getDate() + i)
        const dayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        const covered = rentals.some((r: HouseRental) => r.start_date <= dayStr && r.end_date >= dayStr)
        if (!covered) unavailable.add(i)
      }
      map.set(acc.id, unavailable)
    }
    return map
  }, [houseRentals, activeAccommodations, totalDays, seasonStart])

  function getBookingsForRoom(roomId: string): Booking[] {
    const ids = resolvedBookingRooms.filter(br => br.room_id === roomId).map(br => br.booking_id)
    return gridBookings.filter(b => ids.includes(b.id))
  }

  /** Which spots of an accommodation get a planning row.
   *
   *  Normally all of them: a house has the rooms it has, and they keep a fixed
   *  place so a booking never jumps from one line to another.
   *
   *  When the accommodation is flagged `hide_empty_rooms` — a large third-party
   *  place whose "spots" are a convenience of our data entry, not real rooms —
   *  only the spots used somewhere in the displayed season are drawn, plus the
   *  first free one so there is always a row to drop a booking onto. San Martinho
   *  can then hold as many spots as needed without adding empty rows month after
   *  month.
   *
   *  The window is the whole SEASON, not the visible days: scrolling sideways
   *  must not reshuffle the rows under the cursor. */
  function visibleRoomsFor(acc: Accommodation): Room[] {
    const all = rooms.filter(r => r.accommodation_id === acc.id)
    if (!acc.hide_empty_rooms) return all

    const fromISO = toISODate(seasonStart)
    const toISO   = toISODate(seasonEnd)
    // Cancelled bookings count as "used": they are still drawn (greyed), and a
    // row that vanishes under a visible bar would be worse than an extra line.
    const used = all.filter(r =>
      getBookingsForRoom(r.id).some(b => b.check_in <= toISO && b.check_out >= fromISO))

    const usedIds = new Set(used.map(r => r.id))
    const firstFree = all.find(r => !usedIds.has(r.id))
    return firstFree ? [...used, firstFree] : used
  }

  async function validateDrafts() {
    const bookingUpdates: { id: string; check_in: string; check_out: string }[] = []
    const roomUpdates:    { booking_id: string; from: string; to: string }[] = []
    const roomDeletions:  { booking_id: string; room_id: string }[] = []
    // Assignments out of the "no room" row: there is no saved row to move, so
    // these are inserts. No booking_room_prices row is written — the booking
    // never had one — and getRoomNightlyRate() falls back to the room's base
    // rate, which is what an unpriced booking already bills at today.
    const roomInserts:    { booking_id: string; room_id: string }[] = []

    for (const [bookingId, draft] of draftMoves) {
      const booking = bookings.find(b => b.id === bookingId)
      if (booking && (draft.checkIn !== booking.check_in || draft.checkOut !== booking.check_out)) {
        bookingUpdates.push({ id: bookingId, check_in: draft.checkIn, check_out: draft.checkOut })
      }
      for (const swap of draft.roomSwaps) {
        if (swap.from === UNASSIGNED_ROOM_ID) roomInserts.push({ booking_id: bookingId, room_id: swap.to })
        else roomUpdates.push({ booking_id: bookingId, from: swap.from, to: swap.to })
      }
      for (const rid of draft.roomRemovals) {
        roomDeletions.push({ booking_id: bookingId, room_id: rid })
      }
    }

    const results = await Promise.all([
      ...bookingUpdates.map(u =>
        supabase.from('bookings').update({ check_in: u.check_in, check_out: u.check_out }).eq('id', u.id)
      ),
      ...roomUpdates.map(u =>
        supabase.from('booking_rooms').update({ room_id: u.to }).eq('booking_id', u.booking_id).eq('room_id', u.from)
      ),
      // Move booking_room_prices to follow the room swap
      ...roomUpdates.map(u =>
        supabase.from('booking_room_prices').update({ room_id: u.to }).eq('booking_id', u.booking_id).eq('room_id', u.from)
      ),
      // Delete orphaned rooms (e.g. second house room when moved to bungalow)
      ...roomDeletions.map(d =>
        supabase.from('booking_room_prices').delete().eq('booking_id', d.booking_id).eq('room_id', d.room_id)
      ),
      ...roomDeletions.map(d =>
        supabase.from('booking_rooms').delete().eq('booking_id', d.booking_id).eq('room_id', d.room_id)
      ),
      ...(roomInserts.length > 0
        ? [supabase.from('booking_rooms').insert(roomInserts)]
        : []),
    ])

    // None of these used to be read. A refused move then looked exactly like a
    // successful one — the grid showed the booking in its new room, the pending
    // moves were cleared so there was nothing left to retry, and the database
    // still held the old placement until the next reload put it back.
    const failed = results.filter(r => r.error)
    if (failed.length > 0) {
      console.error('Validate moves failed:', failed.map(r => r.error?.message))
      notifyError(
        `${failed.length} of these ${results.length} changes did not save:\n\n` +
        `${[...new Set(failed.map(r => r.error?.message))].join('\n')}\n\n` +
        `Your pending moves have been kept — check the planning and validate again.`
      )
      setShowValidateModal(false)
      return   // drafts survive, so the work is not lost
    }

    // Apply changes to local state so display stays consistent
    setBookings(prev => prev.map(b => {
      const upd = bookingUpdates.find(u => u.id === b.id)
      return upd ? { ...b, check_in: upd.check_in, check_out: upd.check_out } : b
    }))
    setBookingRooms(prev => {
      // First remove deleted rooms
      const deletionSet = new Set(roomDeletions.map(d => `${d.booking_id}:${d.room_id}`))
      const filtered = prev.filter(br => !deletionSet.has(`${br.booking_id}:${br.room_id}`))
      // Then apply swaps
      const swapped = filtered.map(br => {
        const upd = roomUpdates.find(u => u.booking_id === br.booking_id && u.from === br.room_id)
        return upd ? { ...br, room_id: upd.to } : br
      })
      // Finally the newly assigned bookings, which had no row to rewrite
      return [...swapped, ...roomInserts]
    })

    setDraftMoves(new Map())
    setShowValidateModal(false)
  }

  async function handleTabChange(newTab: typeof planningTab) {
    if (draftMoves.size > 0 && newTab !== planningTab) {
      const msg = (draftMoves.size > 1 ? i18n.pages.confirm_unsaved_moves[lang] : i18n.pages.confirm_unsaved_move[lang]).replace('{count}', String(draftMoves.size))
      if (!await askConfirm(msg, { confirmLabel: i18n.common.btn_discard[lang], tone: 'neutral' })) return
      setDraftMoves(new Map())
    }
    setPlanningTab(newTab)
  }

  const gridRef = useRef<HTMLDivElement>(null)

  const onBookingUpdate = useCallback((bookingId: string, dayDelta: number, mode: DragMode) => {
    setDraftMoves(prev => {
      const next = new Map(prev)
      const existing = next.get(bookingId)
      const booking = bookingsRef.current.find(b => b.id === bookingId)
      if (!booking) return prev
      const curIn  = existing?.checkIn  ?? booking.check_in
      const curOut = existing?.checkOut ?? booking.check_out
      let newIn = curIn, newOut = curOut
      if (mode === 'move')         { newIn = addDays(curIn, dayDelta); newOut = addDays(curOut, dayDelta) }
      else if (mode === 'resize-left')  { newIn = addDays(curIn, dayDelta) }
      else                              { newOut = addDays(curOut, dayDelta) }
      next.set(bookingId, {
        checkIn: newIn, checkOut: newOut,
        originalCheckIn:  booking.check_in,
        originalCheckOut: booking.check_out,
        roomSwaps: existing?.roomSwaps ?? [],
        roomRemovals: existing?.roomRemovals ?? [],
      })
      return next
    })
  }, [])

  const onBookingMove = useCallback((bookingId: string, fromRoomId: string, toRoomId: string) => {
    setDraftMoves(prev => {
      const next = new Map(prev)
      const existing = next.get(bookingId)
      const booking = bookingsRef.current.find(b => b.id === bookingId)
      if (!booking) return prev

      // Dragged twice in a row (Unassigned → A → B, or A → B → C): only the
      // endpoints matter. Rewriting the first swap instead of piling a second
      // one on top keeps validateDrafts to a single write per booking_rooms row
      // — two parallel writes on the same row raced against each other.
      const chained = existing?.roomSwaps.find(s => s.to === fromRoomId)
      const newSwap: RoomSwap = { from: fromRoomId, to: toRoomId }
      const roomSwaps = existing
        ? chained
          ? existing.roomSwaps
              .filter(s => s !== chained)
              // Back where it started: there is nothing left to save.
              .concat(chained.from === toRoomId ? [] : [{ from: chained.from, to: toRoomId }])
          : existing.roomSwaps.filter(s => s.from !== fromRoomId).concat(newSwap)
        : [newSwap]
      let roomRemovals = existing?.roomRemovals ?? []

      // ── Auto-remove extra rooms when moving across accommodations ──
      // e.g. full house (2 rooms) → bungalow (1 room): free the other house room
      const allRooms = roomsRef.current
      const fromRoom = allRooms.find(r => r.id === fromRoomId)
      const toRoom = allRooms.find(r => r.id === toRoomId)

      if (fromRoom && toRoom && fromRoom.accommodation_id !== toRoom.accommodation_id) {
        // All rooms this booking occupies in the source accommodation (base state)
        const sourceAccRoomIds = allRooms
          .filter(r => r.accommodation_id === fromRoom.accommodation_id)
          .map(r => r.id)
        const bookingSourceRoomIds = bookingRoomsRef.current
          .filter(br => br.booking_id === bookingId && sourceAccRoomIds.includes(br.room_id))
          .map(br => br.room_id)

        // Other rooms in source accommodation that aren't being swapped anywhere
        const swappedFromIds = new Set(roomSwaps.map(s => s.from))
        const orphanedRoomIds = bookingSourceRoomIds.filter(rid => !swappedFromIds.has(rid))

        if (orphanedRoomIds.length > 0) {
          // Remove orphaned rooms (they can't follow to the target — not enough room)
          roomRemovals = [...new Set([...roomRemovals, ...orphanedRoomIds])]
        }
      }

      // If a room was previously marked for removal but is now being swapped, un-remove it
      const swappedFromIds = new Set(roomSwaps.map(s => s.from))
      roomRemovals = roomRemovals.filter(rid => !swappedFromIds.has(rid))

      next.set(bookingId, {
        checkIn:  existing?.checkIn  ?? booking.check_in,
        checkOut: existing?.checkOut ?? booking.check_out,
        originalCheckIn:  booking.check_in,
        originalCheckOut: booking.check_out,
        roomSwaps,
        roomRemovals,
      })
      return next
    })
  }, [])

  // ── Lesson / Activity / Rental mutations ─────────────────────────
  // Resolves true once the row is saved. The Forecast's "Export to Daily" stamps its
  // plan row only on true — a failed insert must leave the plan exportable.
  const onAddLesson = useCallback(async (lesson: Omit<Lesson, 'id'>): Promise<boolean> => {
    const id = crypto.randomUUID()
    const l = { ...lesson, id, rider_gear: lesson.rider_gear?.map(g => ({ ...g, lesson_id: id })) }
    setLessons(prev => [...prev, l])
    // Strip virtual/relation fields before sending to DB
    const { instructor: _i, clients: _c, rider_gear, ...row } = l
    const { error } = await supabase.from('lessons').insert([row])
    if (error) {
      console.error('Lesson save error:', error.message)
      setLessons(prev => prev.filter(x => x.id !== id))
      notifyError('Error saving lesson: ' + error.message)
      return false
    }
    // After the lesson row (FK), in the same handler so the order is guaranteed.
    if (rider_gear?.length) {
      const { error: gearError } = await supabase.from('lesson_participant_gear').insert(rider_gear)
      if (gearError) {
        console.error('Rider gear save error:', gearError.message)
        notifyError('Lesson saved, but the gear per rider was not: ' + gearError.message)
      }
    }
    return true
  }, [])

  const onUpdateLesson = useCallback(async (lesson: Lesson) => {
    const before = lessons
    setLessons(prev => prev.map(l => l.id === lesson.id ? lesson : l))
    // share_price_per_hour is a GENERATED column (redacted mirror for shared
    // links) — Postgres rejects any write to it, even the same value
    // round-tripped from select('*'), which silently failed the WHOLE update.
    const { id, instructor: _i, clients: _c, rider_gear, share_price_per_hour: _sp, ...fields } =
      lesson as Lesson & { share_price_per_hour?: number | null }
    const { error } = await supabase.from('lessons').update(fields).eq('id', id)
    if (error) {
      console.error('Lesson update error:', error.message)
      setLessons(before)
      notifyError('Error updating lesson: ' + error.message)
      return
    }
    // Gear per rider: rewrite only when it actually changed (a move or a price
    // edit carries it along untouched). Delete then insert, in this one handler.
    const norm = (g?: Lesson['rider_gear']) => JSON.stringify((g ?? []).map(x => [x.participant_id, x.kite_id, x.board_id]).sort())
    const previous = before.find(x => x.id === id)?.rider_gear
    if (norm(previous) !== norm(rider_gear)) {
      const { error: delError } = await supabase.from('lesson_participant_gear').delete().eq('lesson_id', id)
      const rows = (rider_gear ?? []).map(g => ({ lesson_id: id, participant_id: g.participant_id, kite_id: g.kite_id, board_id: g.board_id }))
      const { error: insError } = delError || rows.length === 0 ? { error: null } : await supabase.from('lesson_participant_gear').insert(rows)
      if (delError || insError) {
        const msg = (delError ?? insError)!.message
        console.error('Rider gear update error:', msg)
        setLessons(before)
        notifyError('Gear per rider not saved: ' + msg)
      }
    }
  }, [lessons])

  const onDeleteLesson = useCallback(async (id: string) => {
    let removed: Lesson | undefined
    setLessons(prev => { removed = prev.find(l => l.id === id); return prev.filter(l => l.id !== id) })
    const { error } = await supabase.from('lessons').delete().eq('id', id)
    if (error) {
      console.error('Lesson delete error:', error.message)
      if (removed) setLessons(prev => [...prev, removed as Lesson])
      notifyError('Error deleting lesson: ' + error.message)
    }
  }, [])

  // A Daily activity = its card (day_activities) + optionally, with "Bill to
  // guests", one activity_bookings row per booking involved, under the in-house
  // provider, linked to the card by day_activity_id (utils/billedActivities.ts).
  // The rows point at the card (FK): card first, rows after, in ONE handler.
  // The planning holds no copy of the rows, so there is nothing local to update.
  const onAddActivity = useCallback(async (activity: Omit<DayActivity, 'id'>, bill: BillActivityRequest | null) => {
    const id = crypto.randomUUID()
    const a = { ...activity, id }
    setDayActivities(prev => [...prev, a])
    const { error } = await supabase.from('day_activities').insert([a])
    if (error) {
      console.error('Activity save error:', error.message)
      setDayActivities(prev => prev.filter(x => x.id !== id))
      notifyError('Error saving activity: ' + error.message)
      return
    }
    if (!bill) return
    try {
      const providerId = await ensureInHouseProvider()
      const rows = buildBilledActivities({ ...bill, providerId, dayActivityId: id })
      const { error: billError } = await supabase.from('activity_bookings').insert(rows)
      if (billError) throw new Error(billError.message)
    } catch (err) {
      notifyError('The activity is on the planning, but it was NOT added to the guests’ bills.\n\n'
        + (err as Error).message + '\n\nOpen it with ✏️ and save again.')
    }
  }, [])

  /** Edit a card and its bills together. `bill.request` null = no longer billed:
   *  its rows are removed. `bill.existing` = the rows as the form read them. */
  const onUpdateActivity = useCallback(async (
    activity: DayActivity,
    bill: { request: BillActivityRequest | null; existing: ActivityBooking[] },
  ) => {
    let before: DayActivity | undefined
    setDayActivities(prev => { before = prev.find(a => a.id === activity.id); return prev.map(a => a.id === activity.id ? activity : a) })
    const { error } = await supabase.from('day_activities')
      .update({ name: activity.name, notes: activity.notes, slot: activity.slot }).eq('id', activity.id)
    if (error) {
      console.error('Activity update error:', error.message)
      if (before) setDayActivities(prev => prev.map(a => a.id === activity.id ? before as DayActivity : a))
      notifyError('Error saving activity: ' + error.message)
      return
    }
    try {
      const next = bill.request
        ? buildBilledActivities({ ...bill.request, providerId: await ensureInHouseProvider(), dayActivityId: activity.id })
        : []
      const { updates, inserts, deleteIds } = planBilledActivityChanges(bill.existing, next)
      if (deleteIds.length > 0) {
        const { error: e } = await supabase.from('activity_bookings').delete().in('id', deleteIds)
        if (e) throw new Error(e.message)
      }
      for (const { id, ...fields } of updates) {
        const { error: e } = await supabase.from('activity_bookings').update(fields).eq('id', id)
        if (e) throw new Error(e.message)
      }
      if (inserts.length > 0) {
        const { error: e } = await supabase.from('activity_bookings').insert(inserts)
        if (e) throw new Error(e.message)
      }
    } catch (err) {
      notifyError('The activity is saved on the planning, but the guests’ bills were NOT all updated.\n\n'
        + (err as Error).message + '\n\nOpen it with ✏️ to see where they stand, and save again.')
    }
  }, [])

  // Deleting a card must take its bills with it: the FK is ON DELETE SET NULL, so
  // the rows would survive, orphaned, and the guests would still be charged for
  // an activity that no longer exists. Rows first (if that fails, nothing changed),
  // then the card.
  const onDeleteActivity = useCallback(async (id: string) => {
    const { data: billed, error: readError } = await supabase.from('activity_bookings')
      .select('id, booking_id, nb_persons, price_client').eq('day_activity_id', id)
    if (readError) {
      notifyError('Could not check the guests’ bills, the activity was NOT deleted.\n\n' + readError.message)
      return
    }
    const rows = billed ?? []
    const bookings = new Set(rows.map(r => r.booking_id)).size
    const total = rows.reduce((s, r) => s + Number(r.price_client ?? 0), 0)
    const msg = rows.length === 0
      ? 'Delete this activity?'
      : `Delete this activity?\n\nIt is billed to ${bookings} booking${bookings > 1 ? 's' : ''} (${total} € in total): those charges will be removed from the bills too.`
    if (!await askConfirm(msg)) return
    if (rows.length > 0) {
      const { error: billError } = await supabase.from('activity_bookings').delete().eq('day_activity_id', id)
      if (billError) {
        notifyError('Could not remove the guests’ bills, the activity was NOT deleted.\n\n' + billError.message)
        return
      }
    }
    let removed: DayActivity | undefined
    setDayActivities(prev => { removed = prev.find(a => a.id === id); return prev.filter(a => a.id !== id) })
    const { error } = await supabase.from('day_activities').delete().eq('id', id)
    if (error) {
      console.error('Activity delete error:', error.message)
      if (removed) setDayActivities(prev => [...prev, removed as DayActivity])
      notifyError('Error deleting activity: ' + error.message
        + (rows.length > 0 ? '\n\nIts guest charges were already removed — open the activity and re-bill it if needed.' : ''))
    }
  }, [])

  const onAddRental = useCallback(async (rental: Omit<EquipmentRental, 'id'>): Promise<boolean> => {
    const id = crypto.randomUUID()
    const r = { ...rental, id }
    setRentals(prev => [...prev, r])
    const { error } = await supabase.from('equipment_rentals').insert([r])
    if (error) {
      console.error('Rental save error:', error.message)
      setRentals(prev => prev.filter(x => x.id !== id))
      notifyError('Error saving rental: ' + error.message)
      return false
    }
    return true
  }, [])

  const onUpdateRental = useCallback(async (rental: EquipmentRental) => {
    const before = rentals
    setRentals(prev => prev.map(r => r.id === rental.id ? rental : r))
    // share_price is a GENERATED column (redacted mirror for shared links) —
    // same trap as lessons.share_price_per_hour above.
    const { id, share_price: _sp, ...fields } = rental as EquipmentRental & { share_price?: number | null }
    const { error } = await supabase.from('equipment_rentals').update(fields).eq('id', id)
    if (error) {
      console.error('Rental update error:', error.message)
      setRentals(before)
      notifyError('Error updating rental: ' + error.message)
    }
  }, [rentals])

  const onDeleteRental = useCallback(async (id: string) => {
    let removed: EquipmentRental | undefined
    setRentals(prev => { removed = prev.find(r => r.id === id); return prev.filter(r => r.id !== id) })
    const { error } = await supabase.from('equipment_rentals').delete().eq('id', id)
    if (error) {
      console.error('Rental delete error:', error.message)
      if (removed) setRentals(prev => [...prev, removed as EquipmentRental])
      notifyError('Error deleting rental: ' + error.message)
    }
  }, [])

  /** Walk-in from the Daily tab: client → visit → lesson/rental → payment, in
   *  that order, by one awaited handler (walkInSave.ts). The new rows land in
   *  local state at once; clients and participants are re-fetched since they
   *  have no local copy here. */
  const onAddWalkIn = useCallback(async (req: WalkInRequest): Promise<boolean> => {
    const res = await saveWalkIn(req, { clients, bookings: bookingsRef.current, participants: bookingParticipants })
    if (res.booking && !res.reusedVisit) {
      const nb = res.booking
      setBookings(prev => prev.some(b => b.id === nb.id) ? prev : [nb, ...prev])
    }
    if (res.lesson) { const l = res.lesson; setLessons(prev => [...prev, l]) }
    if (res.rental) { const r = res.rental; setRentals(prev => [...prev, r]) }
    if (res.client || res.participant) { refreshClients(); refreshParticipants() }
    if (res.error) {
      console.error('Walk-in save error:', res.error)
      const where = res.booking ? `\n\nThe visit exists (booking #${res.booking.booking_number}): finish it from Bookings.` : ''
      notifyError(`Walk-in not fully saved — ${res.error}${where}`)
      return false
    }
    if (res.warnings.length) notifyInfo(`Walk-in saved, with warnings:\n- ${res.warnings.join('\n- ')}`)
    return true
  }, [clients, bookingParticipants, refreshClients, refreshParticipants])

  const onBookingTap = useCallback((bookingId: string) => {
    setQuickViewBookingId(bookingId)
  }, [])

  const { dragState, onPointerDown, onPointerMove, onPointerUp, onPointerCancel } = useBookingDrag({
    onBookingUpdate, onBookingMove, onBookingTap, gridRef,
  })
  const { dragState: prospectDrag, onPointerDown: onProspectDown, onPointerMove: onProspectMove,
    onPointerUp: onProspectUp, onPointerCancel: onProspectCancel } = useBookingDrag({
    onDrop: prospects.drop, onBookingTap: prospects.select, gridRef,
    dropSelector: '[data-room-id], [data-drop-id]',
  })

  /** Why a prospect cannot have this room over its dates, or null. */
  const roomTakenBy = (roomId: string, from: string, to: string): string | null => {
    const b = getBookingsForRoom(roomId).find(x => x.status !== 'cancelled' && x.check_in < to && from < x.check_out)
    if (b) return b.client ? `${b.client.first_name} ${b.client.last_name}`.trim() : `#${b.booking_number}`
    const closed = unavailableByAccommodation.get(rooms.find(r => r.id === roomId)?.accommodation_id ?? '')
    if (!closed) return null
    const a = Math.max(0, daysBetween(toISODate(seasonStart), from))
    const z = Math.min(totalDays, daysBetween(toISODate(seasonStart), to))
    for (let i = a; i < z; i++) if (closed.has(i)) return i18n.pages.legend_not_rented[lang]
    return null
  }
  // Houses and bungalows only: "other" places (San Martinho…) are not ours to run out of.
  const nights = !prospects.on ? null : nightlyRooms({
    startISO: toISODate(seasonStart), totalDays, prospects: prospects.dated,
    rooms: activeAccommodations.filter(a => a.type !== 'other').flatMap(a => rooms
      .filter(r => r.accommodation_id === a.id).map(r => ({ id: r.id, closed: unavailableByAccommodation.get(a.id) }))),
    stays: resolvedBookingRooms.flatMap(br => {
      const b = gridBookings.find(x => x.id === br.booking_id)
      return b && b.status !== 'cancelled' ? [{ roomId: br.room_id, from: b.check_in, to: b.check_out }] : []
    }),
    unassigned: unassignedBookings.map(b => ({ from: b.check_in, to: b.check_out })),
  })
  const selectedProspect = prospects.on ? prospects.all.find(p => p.id === prospects.selectedId) ?? null : null

  // Looked up once per render for the drop-preview bar every row can paint
  // itself, rather than each row re-deriving it from the full booking list.
  const draggedBooking = dragState ? bookings.find(b => b.id === dragState.bookingId) ?? null : null

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="max-w-full mx-auto px-4 py-3 md:py-8">

        {/* No page title on any tab: the highlighted tab already says where we are */}

        {/* Tabs */}
        {/* Wraps on phones so every tab stays visible (no hidden "Prévisions") */}
        <div className="flex flex-wrap items-center gap-1 md:gap-2 mb-3 md:mb-6 border-b">
          <button
            onClick={() => handleTabChange('accommodations')}
            className={`shrink-0 px-2.5 py-1.5 md:px-4 md:py-2 text-sm md:text-base font-medium transition-colors ${planningTab === 'accommodations' ? 'border-b-2 border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-400' : 'text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'}`}
          >
            🏠 {i18n.pages.tab_planning_accommodations[lang]}
          </button>
          <button
            onClick={() => handleTabChange('lessons')}
            className={`shrink-0 px-2.5 py-1.5 md:px-4 md:py-2 text-sm md:text-base font-medium transition-colors ${planningTab === 'lessons' ? 'border-b-2 border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-400' : 'text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'}`}
          >
            🗓️ {i18n.pages.tab_planning_daily[lang]}
          </button>
          <button
            onClick={() => handleTabChange('now')}
            className={`shrink-0 px-2.5 py-1.5 md:px-4 md:py-2 text-sm md:text-base font-medium transition-colors ${planningTab === 'now' ? 'border-b-2 border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-400' : 'text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'}`}
          >
            🍽️ {i18n.pages.tab_planning_now[lang]}
          </button>
          <button
            onClick={() => handleTabChange('forecast')}
            className={`shrink-0 px-2.5 py-1.5 md:px-4 md:py-2 text-sm md:text-base font-medium transition-colors ${planningTab === 'forecast' ? 'border-b-2 border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-400' : 'text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'}`}
          >
            📋 {i18n.pages.tab_planning_forecast[lang]}
          </button>
          <button
            onClick={() => handleTabChange('outlook')}
            className={`shrink-0 px-2.5 py-1.5 md:px-4 md:py-2 text-sm md:text-base font-medium transition-colors ${planningTab === 'outlook' ? 'border-b-2 border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-400' : 'text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'}`}
          >
            🔭 {i18n.pages.tab_planning_outlook[lang]}
          </button>
          {planningTab === 'accommodations' && (
            <div className="flex items-center flex-wrap justify-center gap-1.5 md:gap-2 w-full md:w-auto md:ml-auto md:pb-1">
              {/* Season selector */}
              <div className="flex items-center gap-0.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-lg px-1 py-0.5 md:py-1">
                <button onClick={() => changeSeason(-1)} disabled={seasonOffset <= seasonBounds.min}
                  className="px-1.5 py-1 md:px-2 rounded hover:bg-blue-100 dark:hover:bg-blue-900/30 disabled:opacity-30 disabled:hover:bg-transparent text-xs md:text-sm text-blue-700 dark:text-blue-400">←</button>
                <span className="text-xs md:text-sm font-bold text-blue-800 dark:text-blue-400 min-w-[46px] md:min-w-[90px] text-center"
                  title={season.configured ? undefined : i18n.pages.label_no_season_configured[lang]}>
                  <span className="md:hidden">{season.shortLabel}</span>
                  <span className="hidden md:inline">{season.label}{season.configured ? '' : ' *'}</span>
                </span>
                <button onClick={() => changeSeason(+1)} disabled={seasonOffset >= seasonBounds.max}
                  className="px-1.5 py-1 md:px-2 rounded hover:bg-blue-100 dark:hover:bg-blue-900/30 disabled:opacity-30 disabled:hover:bg-transparent text-xs md:text-sm text-blue-700 dark:text-blue-400">→</button>
              </div>
              {/* Month nav */}
              <div className="flex items-center gap-0.5">
                <button onClick={prevMonth} disabled={navMonthIdx === 0} className="px-2 py-1 md:px-3 md:py-2 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 disabled:opacity-30 text-xs md:text-sm">←</button>
                <span className="text-xs md:text-sm font-semibold min-w-[32px] md:min-w-[130px] text-center text-gray-700 dark:text-gray-300">
                  <span className="md:hidden">{monthGroups[navMonthIdx]?.shortLabel ?? ''}</span>
                  <span className="hidden md:inline">{monthGroups[navMonthIdx]?.label ?? ''}</span>
                </span>
                <button onClick={nextMonth} disabled={navMonthIdx === monthGroups.length - 1} className="px-2 py-1 md:px-3 md:py-2 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 disabled:opacity-30 text-xs md:text-sm">→</button>
              </div>
              <button onClick={goToNow} className="px-2 py-1 md:px-3 md:py-2 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs md:text-sm font-medium">{i18n.pages.btn_now[lang]}</button>
            </div>
          )}
        </div>

        {/* ── ACCOMMODATIONS TAB ── */}
        {planningTab === 'accommodations' && (
          <>
            {/* Draft banner */}
            {draftMoves.size > 0 && (
              <div className="sticky top-0 z-30 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg px-4 py-3 mb-4 flex items-center justify-between shadow-sm">
                <span className="text-amber-800 dark:text-amber-400 font-medium text-sm">
                  ⚠️ {(draftMoves.size > 1 ? i18n.pages.msg_pending_moves[lang] : i18n.pages.msg_pending_move[lang]).replace('{count}', String(draftMoves.size))}
                </span>
                <div className="flex gap-2">
                  <button onClick={() => setShowValidateModal(true)}
                    className="px-4 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700 font-semibold text-sm">
                    ✓ {i18n.pages.btn_validate_changes[lang]}
                  </button>
                  <button onClick={() => setDraftMoves(new Map())}
                    className="px-4 py-1.5 bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded hover:bg-gray-300 dark:hover:bg-gray-600 font-medium text-sm">
                    ↺ {i18n.pages.btn_reset_to_saved[lang]}
                  </button>
                </div>
              </div>
            )}

            <ProspectControls prospects={prospects} nights={nights} startISO={toISODate(seasonStart)} />

            {/* Legend */}
            <div className="flex flex-wrap gap-3 md:gap-4 mb-3 md:mb-4 text-xs md:text-sm text-gray-700 dark:text-gray-300">
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-emerald-500 inline-block" /> {i18n.bookings.status_confirmed[lang]}</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-amber-400 inline-block" /> {i18n.bookings.status_provisional[lang]}</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-gray-300 dark:bg-gray-600 inline-block" /> {i18n.bookings.status_cancelled[lang]}</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-gray-200 dark:bg-gray-700 border border-gray-300 dark:border-gray-700 inline-block" /> {i18n.pages.legend_not_rented[lang]}</span>
              {unassignedBookings.length > 0 && (
                <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-amber-200 dark:bg-amber-900/60 border border-amber-300 dark:border-amber-800 inline-block" /> {i18n.pages.legend_unassigned[lang]}</span>
              )}
              {prospects.on && <ProspectLegend />}
            </div>

            {/* Grid */}
            <div
              ref={scrollRef}
              className="border border-gray-200 dark:border-gray-800 rounded-lg overflow-x-auto md:overflow-auto md:max-h-[calc(100vh-14rem)] select-none bg-white dark:bg-gray-900"
              onPointerMove={e => { onPointerMove(e); onProspectMove(e) }}
              onPointerUp={() => { onPointerUp(); onProspectUp() }}
              onPointerCancel={() => { onPointerCancel(); onProspectCancel() }}
            >
              {/* Both header rows stay pinned while the grid scrolls vertically (desktop) */}
              <div className="sticky top-0 z-30 min-w-max">
              {/* Header row 1: month names */}
              <div className="flex min-w-max border-b border-gray-300 dark:border-gray-700 bg-gray-200 dark:bg-gray-700">
                <div className="sticky left-0 z-20 shrink-0 w-20 bg-gray-200 dark:bg-gray-700 border-r border-gray-300 dark:border-gray-700" />
                {monthGroups.map((mg) => (
                  <div
                    key={mg.colStart}
                    className="shrink-0 text-center text-xs font-bold py-1 border-r border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300"
                    style={{ width: mg.days * CELL_W }}
                  >
                    {mg.label}
                  </div>
                ))}
              </div>

              {/* Header row 2: day numbers */}
              <div className="flex min-w-max border-b border-gray-300 dark:border-gray-700 bg-gray-100 dark:bg-gray-800">
                <div className="sticky left-0 z-20 shrink-0 w-20 px-2 py-1 text-xs font-semibold border-r border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-800">
                  {i18n.pages.label_where[lang]}
                </div>
                <div className="flex">
                  {Array.from({ length: totalDays }, (_, i) => {
                    const d = new Date(seasonStart.getFullYear(), seasonStart.getMonth(), seasonStart.getDate() + i)
                    const dow = d.getDay()
                    const isWeekend = dow === 0 || dow === 6
                    const isToday = i === todayIndex
                    return (
                      <div
                        key={i}
                        className={`shrink-0 text-center text-xs py-1 border-r ${
                          dow === 0 ? 'border-r-gray-300' : 'border-r-gray-100'
                        } ${isWeekend ? 'bg-blue-50 dark:bg-blue-950/40 font-semibold' : ''}`}
                        style={{ width: CELL_W }}
                      >
                        <div className={`hidden md:block leading-none ${isToday ? 'text-blue-600 dark:text-blue-400 font-bold' : 'text-gray-400 dark:text-gray-400'}`}>{DAY_NAMES[dow]}</div>
                        <div className={isToday ? 'mx-auto w-5 h-5 leading-5 rounded-full bg-blue-600 text-white font-bold' : ''}>{d.getDate()}</div>
                      </div>
                    )
                  })}
                </div>
              </div>

              </div>

              {/* Rows */}
              <div ref={gridRef} className="relative">
                {/* Today column: light tint + left edge, over the whole grid.
                    80 = the w-20 sticky label column. */}
                {todayIndex >= 0 && todayIndex < totalDays && (
                  <div
                    className="absolute top-0 bottom-0 z-[5] pointer-events-none bg-blue-500/10 dark:bg-blue-400/10 border-l-2 border-blue-600 dark:border-blue-400"
                    style={{ left: 80 + todayIndex * CELL_W, width: CELL_W }}
                  />
                )}
                {prospects.on && (
                  <ProspectsToPlace prospects={prospects} totalDays={totalDays} seasonStart={seasonStart}
                    drag={prospectDrag} onPointerDown={onProspectDown} />
                )}
                {/* No-room section, above the accommodations: what has no place
                    to sleep is read before what already has one. It disappears
                    entirely once every booking of the season is assigned. */}
                {unassignedBookings.length > 0 && (
                  <>
                    <UnassignedRow
                      label={i18n.pages.unassigned_label[lang]}
                      title={i18n.pages.unassigned_title[lang]}
                      totalDays={totalDays}
                      seasonStart={seasonStart}
                      bookings={unassignedBookings}
                      open={unassignedOpen}
                      onToggle={() => setUnassignedOpen(o => !o)}
                    />
                    {unassignedOpen && unassignedBookings.map(b => (
                      <PlanningRow
                        key={b.id}
                        roomId={UNASSIGNED_ROOM_ID}
                        dropTarget={false}
                        label={`#${String(b.booking_number).padStart(3, '0')}`}
                        totalDays={totalDays}
                        seasonStart={seasonStart}
                        bookings={[b]}
                        bookingParticipants={bookingParticipants}
                        agencies={agencies}
                        dragState={dragState}
                        onPointerDown={onPointerDown}
                      />
                    ))}
                  </>
                )}
                {(['house', 'bungalow', 'other'] as AccommodationType[]).map(type => {
                  const typeAccs = activeAccommodations.filter(a => a.type === type)
                  if (typeAccs.length === 0) return null
                  const typeLabel = type === 'house' ? i18n.pages.type_houses[lang] : type === 'bungalow' ? i18n.pages.type_bungalows[lang] : i18n.pages.type_other[lang]
                  return (
                    <div key={type}>
                      {/* Type separator */}
                      <div className="flex min-w-max border-b border-gray-300 dark:border-gray-700">
                        <div className="sticky left-0 z-20 shrink-0 w-20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 border-r border-gray-200 dark:border-gray-800">
                          {typeLabel}
                        </div>
                        <div className="flex-1 bg-gray-100 dark:bg-gray-800" style={{ minWidth: totalDays * CELL_W }} />
                      </div>
                      {/* Accommodation rows */}
                      {typeAccs.map((acc) => {
                        const accRooms = visibleRoomsFor(acc)
                        const unavailableDays = unavailableByAccommodation.get(acc.id)
                        return (
                          <div key={acc.id}>
                            {accRooms.map((room) => {
                              const here = prospects.on ? prospects.dated.filter(p => p.placed.includes(room.id)) : []
                              const stack = stackLanes(here, getBookingsForRoom(room.id).map(b => ({ from: b.check_in, to: b.check_out })))
                              return (
                              <PlanningRow
                                key={room.id}
                                lanes={stack.count}
                                highlighted={prospectDrag?.targetRoomId === room.id && prospectDrag.roomId !== room.id}
                                overlay={prospects.on && (
                                  <ProspectBars roomId={room.id} items={here} lanes={stack.lanes} prospects={prospects}
                                    totalDays={totalDays} seasonStart={seasonStart} drag={prospectDrag}
                                    onPointerDown={onProspectDown} takenBy={roomTakenBy} />
                                )}
                                roomId={room.id}
                                label={accRooms.length > 1 ? `${acc.name}/${room.name}` : acc.name}
                                totalDays={totalDays}
                                seasonStart={seasonStart}
                                bookings={getBookingsForRoom(room.id)}
                                bookingParticipants={bookingParticipants}
                                agencies={agencies}
                                dragState={dragState}
                                draggedBooking={draggedBooking}
                                onPointerDown={onPointerDown}
                                unavailableDays={unavailableDays}
                              />
                              )
                            })}
                          </div>
                        )
                      })}
                    </div>
                  )
                })}
                {nights && <ProspectNights nights={nights} totalDays={totalDays} seasonStart={seasonStart} />}
                <TotalsRow label="Tot Guest" totalDays={totalDays} seasonStart={seasonStart} bookings={gridBookings} bookingParticipants={bookingParticipants} type="guests" />
                <TotalsRow label="Tot less" totalDays={totalDays} seasonStart={seasonStart} bookings={gridBookings} bookingParticipants={bookingParticipants} type="lessons" />
                <TotalsRow label="Tot rent" totalDays={totalDays} seasonStart={seasonStart} bookings={gridBookings} bookingParticipants={bookingParticipants} type="equipment" />
              </div>
            </div>
            {prospects.on && <UndatedProspects prospects={prospects} />}
            {selectedProspect && (
              <ProspectPanel key={selectedProspect.id} prospect={selectedProspect} prospects={prospects}
                rooms={activeAccommodations.flatMap(acc => visibleRoomsFor(acc).map(r => ({
                  id: r.id, label: rooms.filter(x => x.accommodation_id === acc.id).length > 1 ? `${acc.name}/${r.name}` : acc.name })))}
                allRooms={rooms} accommodations={accommodations} clients={clients}
                takenBy={roomTakenBy} onOpenEnquiry={onOpenEnquiry} onStartBooking={onStartBooking} />
            )}
          </>
        )}

        {/* ── NOW TAB ── */}
        {planningTab === 'now' && (
          <NowView bookings={stayBookings(bookings)} bookingParticipants={bookingParticipants} bookingRooms={bookingRooms} rooms={rooms} accommodations={accommodations} instructors={instructors} />
        )}

        {/* ── FORECAST TAB ── */}
        {planningTab === 'forecast' && (
          <ForecastView
            lessons={lessons}
            rentals={rentals}
            instructors={instructors}
            equipment={equipment}
            bookings={resolvedBookings}
            agencies={agencies}
            agencyBillingLines={agencyBillingLines}
            bookingParticipants={bookingParticipants}
            priceItems={priceItems}
            priceTiers={priceTiers}
            clients={clients}
            // Forecast keeps its own plan; these are only used by "Export to Daily".
            onAddLesson={onAddLesson}
            onAddRental={onAddRental}
            onAddWalkIn={onAddWalkIn}
          />
        )}

        {/* ── OUTLOOK TAB ── */}
        {planningTab === 'outlook' && (
          <OutlookView
            bookings={resolvedBookings}
            bookingParticipants={bookingParticipants}
            instructors={instructors}
            lessons={lessons}
            clients={clients}
            agencies={agencies}
            agencyBillingLines={agencyBillingLines}
          />
        )}

        {/* ── LESSONS TAB ── */}
        {planningTab === 'lessons' && (
          <>
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
              {dayCount === 7 ? (
                <div className="flex flex-wrap items-center gap-2 max-w-full">
                  <button onClick={prevWeek} className="px-3 py-2 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-sm">←</button>
                  <span className="text-base font-semibold min-w-[220px] text-center text-gray-800 dark:text-gray-200">
                    {i18n.pages.label_week_of[lang]} {weekLabel}
                  </span>
                  <button onClick={nextWeek} className="px-3 py-2 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-sm">→</button>
                  <button onClick={goToToday} className="px-3 py-1.5 rounded bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-sm font-medium hover:bg-blue-200 dark:hover:bg-blue-800">
                    {i18n.common.period_today[lang]}
                  </button>
                  <input
                    type="date"
                    onChange={e => goToDate(e.target.value)}
                    defaultValue=""
                    className="px-2 py-1.5 rounded border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-300"
                    title={i18n.pages.label_jump_to_date[lang]}
                  />
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 max-w-full">
                  <button onClick={prevDay} className="px-3 py-2 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-sm">←</button>
                  <span className="text-base font-semibold min-w-[130px] text-center text-gray-800 dark:text-gray-200">
                    {focusedDayLabel}
                  </span>
                  <button onClick={nextDay} className="px-3 py-2 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-sm">→</button>
                  <button onClick={goToTodayDay} className="px-3 py-1.5 rounded bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-sm font-medium hover:bg-blue-200 dark:hover:bg-blue-800">
                    {i18n.common.period_today[lang]}
                  </button>
                  <input
                    type="date"
                    onChange={e => goToDate(e.target.value)}
                    defaultValue=""
                    className="px-2 py-1.5 rounded border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-300"
                    title={i18n.pages.label_jump_to_date[lang]}
                  />
                </div>
              )}
              <div className="flex gap-2">
                {([[1, '1'], [3, '3'], [7, i18n.pages.btn_week[lang]]] as const).map(([n, label]) => (
                  <button
                    key={n}
                    onClick={() => setDayCount(n)}
                    className={`px-3 py-1.5 rounded font-medium text-sm transition-colors ${dayCount === n ? 'bg-blue-600 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <LessonWeekView
              days={daysToShow}
              lessons={lessons}
              dayActivities={dayActivities}
              bookings={bookings}
              instructors={instructors}
              clients={clients}
              equipment={equipment}
              rentals={rentals}
              priceItems={priceItems}
              priceTiers={priceTiers}
              agencies={agencies}
              agencyBillingLines={agencyBillingLines}
              bookingParticipants={bookingParticipants}
              onAddLesson={onAddLesson}
              onUpdateLesson={onUpdateLesson}
              onDeleteLesson={onDeleteLesson}
              onAddActivity={onAddActivity}
              onUpdateActivity={onUpdateActivity}
              onDeleteActivity={onDeleteActivity}
              onAddRental={onAddRental}
              onUpdateRental={onUpdateRental}
              onDeleteRental={onDeleteRental}
              onAddWalkIn={onAddWalkIn}
            />
          </>
        )}
      </div>

      {/* Booking quick view */}
      {quickViewBooking && (
        <BookingQuickView
          booking={quickViewBooking}
          rooms={rooms}
          accommodations={accommodations}
          bookingRooms={bookingRooms}
          participants={bookingParticipants.filter(p => p.booking_id === quickViewBooking.id)}
          onClose={() => setQuickViewBookingId(null)}
          onEdit={() => { setQuickViewBookingId(null); onOpenBooking?.(quickViewBooking.id) }}
          onOpenPalmeiras={onOpenPalmeiras}
        />
      )}

      {/* Validate modal */}
      {showValidateModal && (
        <ValidateModal
          draftMoves={draftMoves}
          bookings={bookings}
          rooms={rooms}
          accommodations={accommodations}
          onConfirm={validateDrafts}
          onCancel={() => setShowValidateModal(false)}
        />
      )}
    </div>
  )
}

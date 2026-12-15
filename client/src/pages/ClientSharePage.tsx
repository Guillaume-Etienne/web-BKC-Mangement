import { shareT, type ShareKey } from '../data/i18n/clientShare'
import { detectAdminLang } from '../data/i18n'
import { localeTag, todayISO, fromISODate } from '../utils/dates'
import { readLocal, writeLocal } from '../utils/safeStorage'
import { buildDayJournal, countPerPerson } from '../utils/dayJournal'
import { DayByDayView } from '../components/common/DayByDayView'
import { lessonGearText, rentalGearText, type GearLike } from '../utils/gearLabel'
import { displayFirstName } from '../utils/names'
import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import type {
  Booking, Client, BookingRoom, BookingRoomPrice,
  Room, Accommodation, Payment, Lesson, Instructor,
  EquipmentRental, TaxiTrip,
  DiningEvent, BookingParticipant,
  ExternalAccommodationBooking,
  ActivityBooking, RoomRate, BookingCharge, Lang,
} from '../types/database'
import { getBaseNightlyRate } from '../utils/roomPricing'
import { agencyHoursPool } from '../components/accounting/utils'
import AgencyHoursGauge from '../components/common/AgencyHoursGauge'
import { PerPersonSplitView } from '../components/common/PerPersonSplitView'
import { splitPerPerson, personDiscountItems, type SplitItem } from '../utils/perPersonSplit'
import { loadCheck, readFailed, retryOnce } from '../utils/shareLoad'
import { LoadIssueBanner, LoadFailedScreen } from '../components/common/LoadIssueBanner'

// ─── Types ────────────────────────────────────────────────────────────────────

// anon may only read these bookings columns (column-level GRANT — see security-rls.md);
// selecting more (or '*') would fail with 42501 for public visitors.
type BookingWithClient = Pick<Booking,
  'id' | 'booking_number' | 'check_in' | 'check_out' | 'status' |
  'num_center_access' | 'center_access_rate'
> & { client: Pick<Client, 'id' | 'first_name' | 'last_name'> | null }

// Same rule for external stays: `total_cost` is our purchase price and `notes`
// are internal, so neither is granted to anon. Typing the narrowed shape keeps
// the compiler on the side of the GRANT — reaching for a hidden column no
// longer compiles.
type SharedExternalStay = Pick<ExternalAccommodationBooking,
  'id' | 'booking_id' | 'accommodation_id' | 'check_in' | 'check_out' | 'total_sell_price'>

// Extras: everything but the internal `notes` (not granted to anon).
type SharedExtra = Pick<BookingCharge, 'id' | 'date' | 'label' | 'category' | 'quantity' | 'unit_price'>

// The four sources of a guest's bill, Phase 4 (2026-08-18c). `anon` no longer
// reads the raw client price at all — only the generated `share_price*` mirror,
// which the database nulls out when the line is billed to a partner agency. The
// select aliases it back to the familiar field name, so the page's arithmetic is
// unchanged; what changes is that a covered service now has NO price to leak,
// instead of one drawn over with "—".
//
// That is why every price below is `| null` where the table says NOT NULL: the
// nullability IS the redaction, and typing it keeps the compiler on the side of
// the GRANT — reading a hidden column no longer compiles.
type SharedRoomPrice = Pick<BookingRoomPrice, 'booking_id' | 'room_id' | 'override_note' | 'agency_billing_line_id'>
  & { price_per_night: number | null }

// (`price_per_hour` is already nullable on Lesson — a lesson without a snapshot
//  falls back to the current rate — so the alias needs no widening here.)
type SharedLesson = Pick<Lesson,
  'id' | 'booking_id' | 'instructor_id' | 'participant_ids' | 'date' | 'start_time' |
  'duration_hours' | 'type' | 'notes' | 'price_per_hour' | 'agency_billing_line_id'>

type SharedRental = Pick<EquipmentRental,
  'id' | 'equipment_id' | 'booking_id' | 'participant_id' | 'date' | 'slot' | 'agency_billing_line_id'
  | 'rental_type' | 'list_price' | 'client_note'>
  & { price: number | null }

/** Key of what the guest reads for a rental. Rows from before 2026-10-18 carry no type. */
const rentalKey = (r: Pick<SharedRental, 'rental_type'>): ShareKey =>
  r.rental_type
    ? (r.rental_type === 'full' ? 'rent_full' : r.rental_type === 'kite' ? 'rent_kite' : `rent_${r.rental_type}`) as ShareKey
    : 'rent_generic'

/** Kite and board of one lesson, read through their own query (see below). */
type GearIds = { kite_id: string | null; board_id: string | null }

type SharedTaxi = Pick<TaxiTrip, 'id' | 'date' | 'type' | 'nb_persons' | 'agency_billing_line_id'>
  & { price_eur: number | null }

/** What `share_agency_package()` returns for this booking's token: the agency's
 *  name and the hours its lesson packages add up to — no price (2026-10-24). */
interface AgencyPackage { agency_name: string; hours_included: number }

interface Props {
  bookingNumber: number
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.max(0, Math.round(
    (new Date(checkOut).getTime() - new Date(checkIn).getTime()) / (1000 * 60 * 60 * 24)
  ))
}

function roomLabel(room: Room, accom: Accommodation): string {
  const house = accom.name.replace('Maison ', 'H-')
  const side  = room.name === 'Chambre 1' ? 'F' : room.name === 'Chambre 2' ? 'B' : room.name
  return accom.type === 'house' ? `${house}/${side}` : accom.name
}

/** Client price €/h for a lesson — the snapshot taken when the lesson was booked,
 *  read through the redacted `share_price_per_hour` mirror. Instructor payout
 *  rates are deliberately NOT readable from a share link (and since 2026-08-18c
 *  `lessons.instructor_rate` is revoked from anon, not merely left unread). */
function getLessonRate(l: SharedLesson): number {
  return l.price_per_hour ?? 0
}

/** A service billed to the partner agency that sent this guest. It stays on the
 *  page — they still want to see the lessons they took — but shows no price and
 *  adds nothing to the subtotal, because they owe nothing for it.
 *
 *  Since Phase 4 (2026-08-18c) this is no longer only a display rule: the price
 *  of a covered line does not reach the browser at all — the database serves
 *  NULL through the `share_price*` columns. This flag is what lets the page tell
 *  "covered by the agency" apart from "genuinely free", which a bare NULL could
 *  not, and it drives the "—" and the note explaining it. */
const coveredByAgency = (row: { agency_billing_line_id?: string | null }) =>
  row.agency_billing_line_id != null

const SHARE_TAXI_KEYS = { taxi_aero_to_center: 1, taxi_center_to_aero: 1, taxi_center_to_town: 1, taxi_town_to_center: 1, taxi_other: 1 }
const SHARE_PAY_KEYS = { pay_cash_eur: 1, pay_cash_mzn: 1, pay_transfer: 1, pay_card_palmeiras: 1 }

const STATUS_CFG = {
  confirmed:   { label: 'status_confirmed' as ShareKey,   cls: 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'  },
  provisional: { label: 'status_provisional' as ShareKey, cls: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'  },
  cancelled:   { label: 'status_cancelled' as ShareKey,   cls: 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400'      },
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function ClientSharePage({ bookingNumber }: Props) {
  // 'error' = the booking itself could not be read (not "not found": we could not ask).
  const [booking,        setBooking]        = useState<BookingWithClient | 'not_found' | 'error' | undefined>(undefined)
  // Some read failed even after a retry: the page says so, the balance is not trusted.
  const [loadFailed,     setLoadFailed]     = useState(false)
  const [bkgRooms,       setBkgRooms]       = useState<BookingRoom[]>([])
  const [roomPrices,     setRoomPrices]     = useState<SharedRoomPrice[]>([])
  const [paidToOwnerIds, setPaidToOwnerIds] = useState<Set<string>>(new Set())
  const [roomRates,      setRoomRates]      = useState<RoomRate[]>([])
  const [rooms,          setRooms]          = useState<Room[]>([])
  const [accoms,         setAccoms]         = useState<Accommodation[]>([])
  const [payments,       setPayments]       = useState<Payment[]>([])
  const [lessons,        setLessons]        = useState<SharedLesson[]>([])
  const [instructors,    setInstructors]    = useState<Instructor[]>([])
  const [rentals,        setRentals]        = useState<SharedRental[]>([])
  const [taxis,          setTaxis]          = useState<SharedTaxi[]>([])
  const [diningEvents,   setDiningEvents]   = useState<DiningEvent[]>([])
  const [participants,   setParticipants]   = useState<BookingParticipant[]>([])
  const [extras,         setExtras]         = useState<SharedExtra[]>([])
  const [extAccomBkgs,   setExtAccomBkgs]   = useState<SharedExternalStay[]>([])
  const [activityBkgs,   setActivityBkgs]   = useState<ActivityBooking[]>([])
  const [agencyPkg,      setAgencyPkg]      = useState<AgencyPackage | null>(null)
  const [loading,        setLoading]        = useState(true)
  const [lessonGear,     setLessonGear]     = useState<Record<string, GearIds>>({})
  const [rentalBoard,    setRentalBoard]    = useState<Record<string, string | null>>({})
  const [equipment,      setEquipment]      = useState<GearLike[]>([])
  // Split per person (2026-11-15b): who brings their own gear (center access is
  // theirs) and who each extra is for. Empty = unknown → shared equally.
  const [ownGearIds,     setOwnGearIds]     = useState<Set<string>>(new Set())
  const [chargeFor,      setChargeFor]      = useState<Record<string, string>>({})
  // The guest's language: what they last picked here, else their browser's.
  const [lang, setLangState] = useState<Lang>(() => {
    try { const s = localStorage.getItem('share_lang'); if (s === 'fr' || s === 'en' || s === 'es') return s } catch { /* private mode */ }
    return detectAdminLang()
  })
  const setLang = (l: Lang) => { setLangState(l); try { localStorage.setItem('share_lang', l) } catch { /* private mode */ } }
  // Gear in parentheses: shown by default on a wide screen, opt-in on a phone.
  const [showGear, setShowGear] = useState(() => {
    try { return window.matchMedia('(min-width: 768px)').matches } catch { return true }
  })
  // Day by day (2026-11-21): "By type" stays the default — folded, it is the
  // overview (gui, 2026-12-06). Both switches are remembered on the guest's device.
  const [view, setViewState] = useState<'type' | 'day'>(() => readLocal('share_view') === 'day' ? 'day' : 'type')
  const setView = (v: 'type' | 'day') => { setViewState(v); writeLocal('share_view', v) }
  const [showPrices, setShowPricesState] = useState(() => readLocal('share_prices') !== 'off')
  const setShowPrices = (on: boolean) => { setShowPricesState(on); writeLocal('share_prices', on ? 'on' : 'off') }
  const t = (k: ShareKey) => shareT(lang, k)
  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString(localeTag(lang), { day: 'numeric', month: 'short', year: 'numeric' })
  const fmtEur = (n: number) =>
    n.toLocaleString(localeTag(lang), { style: 'currency', currency: 'EUR', minimumFractionDigits: 0 })

  // Step 1 — fetch booking by number. "Not found" only when the database says so
  // (no row); a read that failed is retried once, then shown as a load failure —
  // never as "this link is invalid", which a dropped connection is not.
  useEffect(() => {
    if (!bookingNumber) { setBooking('not_found'); setLoading(false); return }
    let alive = true
    let found: BookingWithClient | 'not_found' = 'not_found'
    retryOnce(async () => {
      const res = await supabase
        .from('bookings')
        // Column-restricted for anon on BOTH tables (no emergency contacts, notes,
        // amount_paid, visa dates… and no email/phone/passport on clients) — see security-rls.md
        .select('id, booking_number, check_in, check_out, status, num_center_access, center_access_rate, client:clients(id, first_name, last_name)')
        .eq('booking_number', bookingNumber)
        .single()
      if (readFailed(res)) return false
      // supabase types the FK embed as an array; at runtime .single() returns an object
      found = res.data ? res.data as unknown as BookingWithClient : 'not_found'
      return true
    }).then(ok => {
      if (!alive) return
      if (!ok) { setBooking('error'); setLoading(false); return }
      setBooking(found)
      if (found === 'not_found') setLoading(false)
    })
    return () => { alive = false }
  }, [bookingNumber])

  // Step 2 — once booking is loaded, fetch all related data in parallel. Every
  // read goes through `chk`: a failed one used to come back as "nothing" and
  // silently drop a section from the bill (#065, 2026-11-15). Now the whole load
  // is retried once, and if a read still fails the page says so.
  useEffect(() => {
    if (!booking || booking === 'not_found' || booking === 'error') return
    const id = booking.id
    let alive = true

    const load = async (): Promise<boolean> => {
      const chk = loadCheck()
      const [
        bkgRoomsRes, pricesRes, roomsRes, acomsRes, paymentsRes,
        lessonsRes, instrRes, rentalsRes, taxisRes,
        diningRes, partRes, extBkgRes, actBkgRes, roomRatesRes, paidToOwnerRes,
      ] = await Promise.all([
        supabase.from('booking_rooms').select('*').eq('booking_id', id),
        // Phase 4: the price comes from the redacted `share_price*` column, aliased
        // back to its usual name. Asking for the raw one — or for `*` — returns
        // 42501, which is the point: the value a guest must not see is not sent
        // to the browser at all.
        supabase.from('booking_room_prices')
          .select('booking_id, room_id, override_note, agency_billing_line_id, price_per_night:share_price_per_night')
          .eq('booking_id', id),
        supabase.from('rooms').select('*'),
        supabase.from('accommodations').select('*'),
        // Explicit columns: the guest's page has no business asking which associate
        // received a payment (`received_by_associate_id`).
        supabase.from('payments')
          .select('id, booking_id, date, amount, method, is_deposit, is_verified, is_discount, notes, participant_id')
          .eq('booking_id', id).order('date'),
        supabase.from('lessons')
          .select('id, booking_id, instructor_id, participant_ids, date, start_time, duration_hours, type, notes, agency_billing_line_id, price_per_hour:share_price_per_hour')
          .eq('booking_id', id).order('date'),
        // Column-restricted for anon: identity ONLY. The rate_* columns are the
        // instructor payout scale and are no longer readable from a share link.
        supabase.from('instructors').select('id, first_name, last_name'),
        supabase.from('equipment_rentals')
          .select('id, equipment_id, booking_id, participant_id, date, slot, agency_billing_line_id, rental_type, list_price, client_note, price:share_price')
          .eq('booking_id', id).order('date'),
        supabase.from('taxi_trips')
          .select('id, date, type, nb_persons, agency_billing_line_id, price_eur:share_price_eur')
          .eq('booking_id', id).order('date'),
        supabase.from('dining_events').select('*'),
        supabase.from('booking_participants').select('id, booking_id, first_name, last_name').eq('booking_id', id),
        // Column-restricted for anon: the guest sees what THEY pay, never what we
        // pay the hotel (`total_cost`) nor internal `notes` — list the columns explicitly.
        supabase.from('external_accommodation_bookings')
          .select('id, booking_id, accommodation_id, check_in, check_out, total_sell_price')
          .eq('booking_id', id),
        supabase.from('activity_bookings').select('*').eq('booking_id', id).order('date'),
        // Base rates, used only when this booking has no price snapshot. Column-restricted
        // for anon (no `notes`), and RLS only returns the rooms of this very booking.
        supabase.from('room_rates').select('room_id, price_per_night'),
        // Bungalows the guest paid Palmeiras for directly — not owed to us. Its own
        // query (2026-09-28): a column added later, kept apart from the prices read.
        supabase.from('booking_room_prices').select('room_id, paid_to_owner').eq('booking_id', id),
      ])
      // The reads below were each split off when their feature arrived, so that a
      // migration not yet applied would cost only that feature. All of them are
      // applied now (checked as anon on PROD, 2026-11-15): a failure is a failure.
      const parts = chk.take(partRes, [])
      // Group lessons booked on ANOTHER reservation where one of our riders sits:
      // we owe our share of them (2026-10-16b).
      const myPartIds = parts.map(p => p.id)
      const sharedRes = myPartIds.length === 0 ? null : await supabase.from('lessons')
        .select('id, booking_id, instructor_id, participant_ids, date, start_time, duration_hours, type, notes, agency_billing_line_id, price_per_hour:share_price_per_hour')
        .eq('type', 'group').neq('booking_id', id).overlaps('participant_ids', myPartIds).order('date')
      // Extras (2026-10-18) + split per person (2026-11-15b): who brings their own
      // gear, who each extra is for.
      const [extrasRes, ownGearRes, chargeForRes] = await Promise.all([
        supabase.from('booking_charges')
          .select('id, date, label, category, quantity, unit_price')
          .eq('booking_id', id).order('date'),
        supabase.from('booking_participants').select('id, brings_own_gear').eq('booking_id', id),
        supabase.from('booking_charges').select('id, participant_id').eq('booking_id', id),
      ])
      // Gear (2026-10-27): kite/board of each lesson, board of each "Full" rental,
      // then the models behind those ids.
      const ownLessons = chk.take(lessonsRes, [])
      const sharedLessons = chk.take(sharedRes, [])
      const rentalRows = chk.take(rentalsRes, [])
      const lessonIds = [...ownLessons, ...sharedLessons].map(l => l.id)
      const [lGearRes, rGearRes] = await Promise.all([
        lessonIds.length === 0 ? null : supabase.from('lessons').select('id, kite_id, board_id').in('id', lessonIds),
        supabase.from('equipment_rentals').select('id, board_equipment_id').eq('booking_id', id),
      ])
      const lGear = chk.take(lGearRes, [])
      const rBoards = chk.take(rGearRes, [])
      const gearIds = new Set<string>()
      for (const g of lGear) { if (g.kite_id) gearIds.add(g.kite_id); if (g.board_id) gearIds.add(g.board_id) }
      for (const r of rentalRows) if (r.equipment_id) gearIds.add(r.equipment_id)
      for (const r of rBoards) if (r.board_equipment_id) gearIds.add(r.board_equipment_id)
      const eqRes = gearIds.size === 0 ? null
        : await supabase.from('equipment').select('id, name, brand, size').in('id', [...gearIds])
      // Agency package (2026-10-24): the agency's name and the hours its lesson
      // packages add up to — never a price.
      const pkgRes = await supabase.rpc('share_agency_package')

      if (!alive) return true
      setExtras(chk.take(extrasRes, []) as SharedExtra[])
      setOwnGearIds(new Set(chk.take(ownGearRes, []).filter(p => p.brings_own_gear).map(p => p.id)))
      setChargeFor(Object.fromEntries(chk.take(chargeForRes, [])
        .filter(c => c.participant_id).map(c => [c.id, c.participant_id as string])))
      setEquipment(chk.take(eqRes, []) as GearLike[])
      setLessonGear(Object.fromEntries(lGear.map(g => [g.id, { kite_id: g.kite_id, board_id: g.board_id }])))
      setRentalBoard(Object.fromEntries(rBoards.map(r => [r.id, r.board_equipment_id])))
      setAgencyPkg((chk.take(pkgRes, []) as AgencyPackage[])[0] ?? null)
      setPaidToOwnerIds(new Set(chk.take(paidToOwnerRes, []).filter(p => p.paid_to_owner === true).map(p => p.room_id)))
      setBkgRooms(chk.take(bkgRoomsRes, []))
      setRoomPrices(chk.take(pricesRes, []))
      setRooms(chk.take(roomsRes, []))
      setAccoms(chk.take(acomsRes, []))
      setPayments(chk.take(paymentsRes, []))
      setLessons([...ownLessons, ...sharedLessons].sort((a, b) => a.date.localeCompare(b.date)))
      // anon only receives id/first_name/last_name (column-restricted); the page uses only those
      setInstructors(chk.take(instrRes, []) as unknown as Instructor[])
      setRentals(rentalRows)
      setTaxis(chk.take(taxisRes, []))
      setDiningEvents(chk.take(diningRes, []))
      // anon only receives id/first_name/last_name (column-restricted); the page uses only those
      setParticipants(parts as unknown as BookingParticipant[])
      setExtAccomBkgs(chk.take(extBkgRes, []))
      setActivityBkgs(chk.take(actBkgRes, []))
      // anon only receives room_id/price_per_night (column-restricted); the page uses only those
      setRoomRates(chk.take(roomRatesRes, []) as unknown as RoomRate[])
      return !chk.failed
    }

    retryOnce(load).then(ok => {
      if (!alive) return
      setLoadFailed(!ok)
      setLoading(false)
    })
    return () => { alive = false }
  }, [booking])

  // ── Loading / error states ─────────────────────────────────────────────────

  if (loading || booking === undefined) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center">
        <div className="text-gray-400 dark:text-gray-400 text-lg">{t('loading')}</div>
      </div>
    )
  }

  if (booking === 'error') return <LoadFailedScreen lang={lang} />

  if (booking === 'not_found') {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center">
        <div className="text-center">
          <p className="text-2xl text-gray-400 dark:text-gray-400 mb-2">{t('not_found_title')}</p>
          <p className="text-sm text-gray-400 dark:text-gray-400">{t('not_found_msg')}</p>
        </div>
      </div>
    )
  }

  // ── Calculations ───────────────────────────────────────────────────────────

  const nights = nightsBetween(booking.check_in, booking.check_out)
  const taxiLabel = (type: string): string => {
    const k = `taxi_${type.replace(/-/g, '_')}`
    return k in SHARE_TAXI_KEYS ? t(k as ShareKey) : type
  }
  const payLabel = (method: string): string => {
    const k = `pay_${method}`
    return k in SHARE_PAY_KEYS ? t(k as ShareKey) : method
  }
  const rentalGearRaw = (r: SharedRental): string =>
    rentalGearText({ equipment_id: r.equipment_id, board_equipment_id: rentalBoard[r.id] ?? null }, equipment)
  const lessonGearRaw = (id: string): string =>
    lessonGearText({ kite_id: lessonGear[id]?.kite_id ?? null, board_id: lessonGear[id]?.board_id ?? null }, null, equipment)
  const rentalGear = (r: SharedRental): string => showGear ? rentalGearRaw(r) : ''
  const lessonGear_ = (id: string): string => showGear ? lessonGearRaw(id) : ''
  // The toggle is repeated in each section header that has gear to show, so the
  // guest never has to scroll back up to the top one.
  const lessonsHaveGear = lessons.some(l => lessonGearRaw(l.id))
  const rentalsHaveGear = rentals.some(r => rentalGearRaw(r))
  const gearToggle = <GearToggle on={showGear} onToggle={() => setShowGear(v => !v)} label={t('equipment_short')} />
  const statusCfg = STATUS_CFG[booking.status] ?? STATUS_CFG.confirmed

  // Accommodation rows (own rooms)
  const accomRows = bkgRooms.map(br => {
    const room  = rooms.find(r => r.id === br.room_id)
    const accom = room ? accoms.find(a => a.id === room.accommodation_id) : null
    const priceRow = roomPrices.find(p => p.room_id === br.room_id)
    // No snapshot on this booking (older ones, or a room added without a price):
    // fall back to the base rate rather than show the client 0 €/night. Same rule
    // as the admin side, full-house aware — see utils/roomPricing.ts.
    const pricePerNight = priceRow?.price_per_night
      ?? getBaseNightlyRate(br.room_id, bkgRooms.map(r => r.room_id), rooms, accoms, roomRates)
    return {
      label: room && accom ? roomLabel(room, accom) : br.room_id,
      nights,
      pricePerNight,
      // A room picked up by the agency comes out at 0, which the filter below
      // drops — same treatment as any other room the guest is not charged for.
      // Same for a bungalow the guest paid Palmeiras for directly.
      total: (priceRow && coveredByAgency(priceRow)) || paidToOwnerIds.has(br.room_id) ? 0 : nights * pricePerNight,
      note: priceRow?.override_note ?? null,
    }
  })
  // A room that still comes out at 0 after the fallback is not something to show
  // a client — this link travels (WhatsApp, forwarded mail) and "H1/F · 11 nights
  // · €0" reads like a mistake or a freebie. It is also the normal shape of a
  // full house, where the whole price sits on one line and the other rooms are 0.
  // Dropping it changes no figure: a 0 line adds nothing to the subtotal, and if
  // every room is 0 the section hides itself.
  const billedAccomRows = accomRows.filter(row => row.total > 0)

  // External accommodation rows. Priced as a flat rate for the whole stay, so
  // there is no per-night figure to show — the column stays empty rather than
  // displaying a division the guest never agreed to.
  // Zero-priced stays are hidden for the same reason as own rooms billed 0 €
  // (2026-08-02): a self-managed stay is not a line item on the guest's bill.
  const extAccomRows = extAccomBkgs
    .filter(e => e.total_sell_price > 0)
    .map(e => {
      const acc = accoms.find(a => a.id === e.accommodation_id)
      return {
        label: acc?.name ?? t('external'),
        nights: nightsBetween(e.check_in, e.check_out),
        pricePerNight: null as number | null,
        total: e.total_sell_price,
      }
    })

  const accomTotal = billedAccomRows.reduce((s, r) => s + r.total, 0)
    + extAccomRows.reduce((s, r) => s + r.total, 0)

  // Participant name helpers
  const partName = (id: string) => { const f = participants.find(p => p.id === id)?.first_name; return f ? displayFirstName(f) : null }
  const partNames = (ids: string[]) => ids.map(partName).filter(Boolean).join(', ')

  // Lessons
  const partIdSet = new Set(participants.map(p => p.id))
  const lessonRows = lessons.map(l => {
    const instr = instructors.find(i => i.id === l.instructor_id)
    const rate = getLessonRate(l)
    return {
      id: l.id,
      date: l.date,
      type: l.type,
      duration: l.duration_hours,
      instructor: instr ? instr.first_name : '?',
      guests: partNames(l.participant_ids),
      gear: lessonGear_(l.id),
      // Group: only the heads sitting on THIS booking (a lesson shared with another one is split)
      total: coveredByAgency(l) ? null : rate * l.duration_hours * (l.type === 'group' ? l.participant_ids.filter(pid => partIdSet.has(pid)).length : 1),
    }
  })
  const lessonsTotal = lessonRows.reduce((s, r) => s + (r.total ?? 0), 0)

  // Equipment rentals
  const rentalsTotal = rentals.reduce((s, r) => s + (coveredByAgency(r) ? 0 : r.price ?? 0), 0)

  // Taxis
  const taxiTotal = taxis.reduce((s, t) => s + (coveredByAgency(t) ? 0 : t.price_eur ?? 0), 0)

  // A section header says what it holds: "Included" when the agency picked up every
  // line, rather than a puzzling "0 €".
  const sectionTotal = (rows: { agency_billing_line_id?: string | null }[], total: number) =>
    rows.every(coveredByAgency) ? t('included') : fmtEur(total)
  const lessonHours = lessons.reduce((s, l) => s + Number(l.duration_hours), 0)

  // Anything the agency picked up, so the page can explain the blank prices
  // instead of leaving the guest wondering what "—" means.
  const hasAgencyCovered =
    lessons.some(coveredByAgency) || rentals.some(coveredByAgency) || taxis.some(coveredByAgency)
  // The agency's lesson packages as one pool of hours — same count as accounting
  const pool = agencyPkg ? agencyHoursPool(booking.id, Number(agencyPkg.hours_included), lessons) : null
  const agencyName = agencyPkg?.agency_name ?? t('agency_default')

  // Dining events (match participants to attendees)
  const partIds = new Set(participants.map(p => p.id))
  const diningRows: { id: string; date: string; name: string; count: number; pricePerPerson: number; guests: string; total: number }[] = []
  for (const ev of diningEvents) {
    const attending = (ev.attendees ?? [])
      .filter(a => a.is_attending && a.person_type === 'participant' && partIds.has(a.person_id))
    if (attending.length === 0) continue
    const total = attending.reduce((s, a) => s + (a.price_override ?? ev.price_per_person), 0)
    if (total === 0) continue
    const guests = attending.map(a => partName(a.person_id) ?? a.person_name).join(', ')
    diningRows.push({ id: ev.id, date: ev.date, name: ev.name, count: attending.length, pricePerPerson: ev.price_per_person, guests, total })
  }
  const diningTotal = diningRows.reduce((s, r) => s + r.total, 0)

  // Activities (only we_pay_provider — client pays the center)
  const activityRows = activityBkgs
    .filter(a => a.payment_flow === 'we_pay_provider')
    .map(a => ({ id: a.id, date: a.date, label: a.label, nb_persons: a.nb_persons, guests: partNames(a.participant_ids), total: a.price_client }))
  const activityTotal = activityRows.reduce((s, r) => s + r.total, 0)

  // Center access (persons × nights × per-day rate)
  const centerAccessTotal = booking.num_center_access * nights * (booking.center_access_rate ?? 0)

  // Payments (exclude discounts from paid amount)
  const totalDiscounts = payments.filter(p => p.is_discount).reduce((s, p) => s + p.amount, 0)
  const totalPaid = payments.filter(p => !p.is_discount).reduce((s, p) => s + p.amount, 0)

  // Grand totals
  // Extras — quantity × unit price, rounded to the cent like utils.chargeAmount
  const extraRows = extras.map(c => ({ ...c, total: Math.round(c.quantity * c.unit_price * 100) / 100 }))
  const extrasTotal = extraRows.reduce((s, r) => s + r.total, 0)

  const totalCharges = accomTotal + lessonsTotal + rentalsTotal + taxiTotal + diningTotal + activityTotal + centerAccessTotal
    + extrasTotal
  const balance = totalCharges - totalDiscounts - totalPaid

  // Every line of the bill as one list (2026-11-15, lifted 2026-11-21): the
  // per-person split AND the day-by-day view are built from it, so neither can
  // say anything the sections above do not.
  const splitItems: SplitItem[] = []
  for (const r of billedAccomRows) {
    splitItems.push({ category: 'accommodation', date: null, label: `${r.label} · ${r.nights} ${t(r.nights === 1 ? 'night' : 'nights')}`, amount: r.total, beneficiaries: [] })
  }
  for (const r of extAccomRows) {
    splitItems.push({ category: 'accommodation', date: null, label: r.label, amount: r.total, beneficiaries: [] })
  }
  for (const l of lessons) {
    const instr = instructors.find(i => i.id === l.instructor_id)
    const label = `${t('lesson_line').replace('{type}', t(`lesson_${l.type}` as ShareKey).toLowerCase()).replace('{h}', String(l.duration_hours))}${instr ? ` (${instr.first_name})` : ''}`
    const ours = l.participant_ids.filter(pid => partIdSet.has(pid))
    if (coveredByAgency(l)) {
      // Listed, so they see the hours they took — at no charge.
      for (const pid of ours) {
        splitItems.push({ category: 'lessons', date: l.date, label, gear: lessonGear_(l.id), amount: 0, beneficiaries: [pid], covered: true, hours: l.duration_hours })
      }
      continue
    }
    const unit = getLessonRate(l) * l.duration_hours
    // Same count as lessonRows: a group lesson is billed per head on THIS booking.
    if (l.type === 'group') {
      for (const pid of ours) splitItems.push({ category: 'lessons', date: l.date, label, gear: lessonGear_(l.id), amount: unit, beneficiaries: [pid], hours: l.duration_hours })
    } else {
      splitItems.push({ category: 'lessons', date: l.date, label, gear: lessonGear_(l.id), amount: unit, beneficiaries: l.participant_ids, hours: l.duration_hours })
    }
  }
  // Agency-covered rentals and taxis are listed at no charge (2026-11-21), like
  // covered lessons: the guest still rode that kite, still took that car.
  for (const r of rentals) {
    const covered = coveredByAgency(r)
    splitItems.push({
      category: 'rentals', date: r.date, label: `${t(rentalKey(r))} · ${t(`slot_${r.slot}` as ShareKey)}`, gear: rentalGear(r),
      amount: covered ? 0 : r.price ?? 0, beneficiaries: r.participant_id ? [r.participant_id] : [],
      days: r.slot === 'full_day' ? 1 : 0.5, ...(covered ? { covered: true } : {}),
    })
  }
  for (const tr of taxis) {
    const covered = coveredByAgency(tr)
    if (!covered && !tr.price_eur) continue
    splitItems.push({ category: 'taxis', date: tr.date, label: taxiLabel(tr.type), amount: covered ? 0 : tr.price_eur ?? 0, beneficiaries: [], ...(covered ? { covered: true } : {}) })
  }
  for (const ev of diningEvents) {
    for (const a of ev.attendees ?? []) {
      if (!a.is_attending || a.person_type !== 'participant' || !partIdSet.has(a.person_id)) continue
      const amount = a.price_override ?? ev.price_per_person
      if (amount === 0) continue
      splitItems.push({ category: 'dining', date: ev.date, label: ev.name || t('dining_default'), amount, beneficiaries: [a.person_id] })
    }
  }
  for (const a of activityBkgs.filter(x => x.payment_flow === 'we_pay_provider')) {
    splitItems.push({ category: 'activities', date: a.date, label: a.label, amount: a.price_client, beneficiaries: a.participant_ids })
  }
  if (centerAccessTotal !== 0) {
    // Carried by whoever brings their own gear; nobody known → shared equally.
    splitItems.push({ category: 'center_access', date: null, label: `${t('sec_center_access')} · ${nights} ${t(nights === 1 ? 'night' : 'nights')}`, amount: centerAccessTotal, beneficiaries: [...ownGearIds] })
  }
  for (const r of extraRows) {
    splitItems.push({ category: 'extras', date: r.date, label: r.label, amount: r.total, beneficiaries: chargeFor[r.id] ? [chargeFor[r.id]] : [] })
  }
  const participantIds = participants.map(p => p.id)
  // A discount "for" a traveller lowers THEIR share only (2026-12-15); it stays out of splitItems,
  // which also feed the day-by-day diary and counters.
  const personDiscounts = personDiscountItems(payments, participantIds, t('discounts'))
  const firstNames = Object.fromEntries(participants.map(p => [p.id, displayFirstName(p.first_name)]))
  const today = todayISO()
  const fmtDay = (iso: string) =>
    fromISODate(iso).toLocaleDateString(localeTag(lang), { weekday: 'long', day: 'numeric', month: 'long' })
  const fmtNum = (n: number) => n.toLocaleString(localeTag(lang), { maximumFractionDigits: 1 })
  const viewButton = (value: 'type' | 'day', label: string) => (
    <button type="button" aria-pressed={view === value} onClick={() => setView(value)}
      className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${view === value
        ? 'bg-blue-600 text-white'
        : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
      {label}
    </button>
  )

  return (
    <div className="share-readable min-h-screen bg-gray-50 dark:bg-gray-950">

      {/* Header */}
      <div className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 px-4 py-3 flex items-center justify-between">
        <span className="text-xl font-bold text-blue-600 dark:text-blue-400">Kitesurf Center</span>
        <span className="text-xs px-2 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 rounded-full font-medium">
          {t('header_readonly')}
        </span>
      </div>

      {/* Guest controls: language, and the gear shown in parentheses */}
      <div className="max-w-2xl lg:max-w-5xl mx-auto px-4 pt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-gray-600 dark:text-gray-400">
        {/* Wide screens only: on a phone the toggle lives in the sections (2026-12-06) */}
        <label className="hidden md:flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={showGear} onChange={e => setShowGear(e.target.checked)} className="rounded" />
          {t('show_equipment')}
        </label>
        <div className="ml-auto flex items-center gap-1" role="group" aria-label={t('language')}>
          {(['fr', 'en', 'es'] as Lang[]).map(l => (
            <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold uppercase transition-colors ${lang === l
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-2xl lg:max-w-5xl mx-auto px-4 py-6 space-y-6">

        {loadFailed && <LoadIssueBanner lang={lang} />}

        {/* Booking summary card */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 overflow-hidden">
          <div className="bg-gradient-to-r from-blue-600 to-blue-700 text-white px-6 py-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-blue-200 dark:text-blue-300 text-sm font-medium">{t('booking')} #{String(booking.booking_number).padStart(3, '0')}</p>
                <h1 className="text-2xl font-bold mt-0.5">
                  {displayFirstName(booking.client?.first_name)} {booking.client?.last_name}
                </h1>
              </div>
              <span className={`text-xs px-2.5 py-1 rounded-full font-semibold ${statusCfg.cls}`}>
                {t(statusCfg.label)}
              </span>
            </div>
            <div className="mt-4 flex items-center gap-2 text-sm text-blue-100 dark:text-blue-300">
              <span>{formatDate(booking.check_in)}</span>
              <span>→</span>
              <span>{formatDate(booking.check_out)}</span>
              <span className="ml-2 bg-blue-500/40 px-2 py-0.5 rounded-full text-white font-medium">
                {nights} {t(nights !== 1 ? 'nights' : 'night')}
              </span>
            </div>
          </div>
        </div>

        {/* Balance at a glance (2026-12-06): on a phone it sat at the very bottom of a
            long page. Not shown while a load failed — a partial balance would lie. */}
        {!loadFailed && (
          <button type="button" onClick={() => document.getElementById('balance')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="w-full flex items-center justify-between gap-3 bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 px-5 py-3 text-left">
            <span className="text-sm font-medium text-gray-600 dark:text-gray-400">💰 {t('balance')}</span>
            {balance === 0 ? (
              <span className="font-bold text-green-600 dark:text-green-400">€0 ✓</span>
            ) : balance > 0 ? (
              <span className="font-bold text-red-600 dark:text-red-400">{fmtEur(balance)} {t('due')} ↓</span>
            ) : (
              <span className="font-bold text-blue-600 dark:text-blue-400">{fmtEur(Math.abs(balance))} {t('credit')} ↓</span>
            )}
          </button>
        )}

        {/* Agency package (2026-10-24): the hours gauge, the explanation on a click */}
        {agencyPkg && (() => {
          const explain = (
            <p className="text-sm text-gray-600 dark:text-gray-400">
              🤝 {t('agency_arranged')} <span className="font-semibold text-gray-800 dark:text-gray-200">{agencyPkg.agency_name}</span>.{' '}
              {t('agency_not_charged')}
            </p>
          )
          return (
            <section className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-indigo-200 dark:border-indigo-900">
              {pool ? (
                <details className="group">
                  <summary className="cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden px-5 py-4 flex items-start gap-2">
                    <span className="text-xs leading-5 text-gray-400 dark:text-gray-500 transition-transform group-open:rotate-90">▶</span>
                    <div className="flex-1">
                      <AgencyHoursGauge pool={pool} agencyName={agencyPkg.agency_name} fmtNum={fmtNum} text={{
                        title: t('agency_gauge_title'), done: t('agency_gauge_done'), left: t('agency_gauge_left'),
                        extraOne: t('agency_gauge_extra_one'), extraMany: t('agency_gauge_extra_many'),
                      }} />
                    </div>
                  </summary>
                  <div className="px-5 pb-4">{explain}</div>
                </details>
              ) : (
                <div className="px-5 py-4">{explain}</div>
              )}
            </section>
          )
        })()}

        {/* Split per person (2026-11-15), first since 2026-12-06: the overview, then
            the detail. Everything on the bill, shared out so the shares add up to the
            total. Built from the very rows the sections price (same filters, same
            per-head count), so the two cannot drift; the view says so if they do.
            Shows from two travellers on. */}
        {participants.length > 1 && (
          <PerPersonSplitView
            variant="card"
            splits={splitPerPerson(participantIds, [...splitItems, ...personDiscounts])}
            names={Object.fromEntries(participants.map(p => [p.id, `${displayFirstName(p.first_name)} ${p.last_name ?? ''}`.trim()]))}
            expectedTotal={Math.round((totalCharges + personDiscounts.reduce((s, i) => s + i.amount, 0)) * 100) / 100}
            fmtEur={fmtEur}
            fmtDate={formatDate}
            headerExtra={(lessonsHaveGear || rentalsHaveGear) ? gearToggle : undefined}
            labels={{
              title: t('sec_per_guest'), wholeStay: t('split_whole_stay'), activitiesOnly: t('split_activities'),
              included: t('included'), sum: t('split_sum'), mismatch: t('split_mismatch'),
              categories: {
                accommodation: t('sec_accommodation'), lessons: t('sec_lessons'), rentals: t('sec_rentals'),
                taxis: t('sec_taxis'), dining: t('sec_dining'), activities: t('sec_activities'),
                center_access: t('sec_center_access'), extras: t('sec_extras'), discounts: t('discounts'),
              },
            }}
          />
        )}

        {/* View switch (2026-11-21): the bill by type, or as a diary up to today */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span role="group" aria-label={t('view_label')} className="inline-flex rounded-full bg-gray-100 dark:bg-gray-800 p-0.5">
            {viewButton('type', t('view_by_type'))}
            {viewButton('day', t('view_by_day'))}
          </span>
          {view === 'day' && (
            <span className="flex items-center gap-3">
              {/* On a phone the equipment checkbox at the top is hidden; the diary keeps a toggle */}
              {(lessonsHaveGear || rentalsHaveGear) && <span className="md:hidden">{gearToggle}</span>}
              <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 cursor-pointer">
                <input type="checkbox" checked={showPrices} onChange={e => setShowPrices(e.target.checked)} className="rounded" />
                {t('show_prices')}
              </label>
            </span>
          )}
        </div>

        {view === 'day' ? (
          <DayByDayView
            journal={buildDayJournal(splitItems, participantIds, booking.check_out, today)}
            counts={countPerPerson(splitItems, participantIds, today)}
            names={firstNames}
            showPrices={showPrices}
            fmtEur={fmtEur}
            fmtDay={fmtDay}
            fmtNum={fmtNum}
            labels={{
              wholeStay: t('split_whole_stay'), everyone: t('day_everyone'),
              notStarted: t('day_not_started'), laterOne: t('day_later_one'), laterMany: t('day_later_many'),
              countTitle: t('count_title'), countHours: t('count_hours'), countDay: t('count_day'), countDays: t('count_days'),
              included: t('included'),
            }}
          />
        ) : (<>

        {/* Accommodation */}
        {(billedAccomRows.length > 0 || extAccomRows.length > 0) && (
          <Section title={t('sec_accommodation')} icon="🛏️" count={billedAccomRows.length + extAccomRows.length} total={fmtEur(accomTotal)}>
            <div className="overflow-x-auto"><table className="w-full text-sm stack-mobile">
              <thead className="bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-800">
                <tr>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_room')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_nights')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_per_night')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_total')}</th>
                </tr>
              </thead>
              <tbody>
                {billedAccomRows.map((row, i) => (
                  <tr key={i} className="border-b border-gray-50 dark:border-gray-800">
                    <td data-label={t('col_room')} className="px-2.5 sm:px-5 py-3 font-medium text-gray-800 dark:text-gray-200">
                      {row.label}
                      {row.note && <span className="ml-2 text-xs text-gray-400 dark:text-gray-400 italic">{row.note}</span>}
                    </td>
                    <td data-label={t('col_nights')} className="px-2.5 sm:px-5 py-3 text-right text-gray-600 dark:text-gray-400">{row.nights}</td>
                    <td data-label={t('col_per_night')} className="px-2.5 sm:px-5 py-3 text-right text-gray-600 dark:text-gray-400">{fmtEur(row.pricePerNight)}</td>
                    <td data-label={t('col_total')} className="px-2.5 sm:px-5 py-3 text-right font-semibold text-gray-800 dark:text-gray-200">{fmtEur(row.total)}</td>
                  </tr>
                ))}
                {extAccomRows.map((row, i) => (
                  <tr key={`ext-${i}`} className="border-b border-gray-50 dark:border-gray-800">
                    <td data-label={t('col_room')} className="px-2.5 sm:px-5 py-3 font-medium text-gray-800 dark:text-gray-200">{row.label}</td>
                    <td data-label={t('col_nights')} className="px-2.5 sm:px-5 py-3 text-right text-gray-600 dark:text-gray-400">{row.nights}</td>
                    <td data-label={t('col_per_night')} className="px-2.5 sm:px-5 py-3 text-right text-gray-600 dark:text-gray-400">
                      {row.pricePerNight != null ? fmtEur(row.pricePerNight) : '—'}
                    </td>
                    <td data-label={t('col_total')} className="px-2.5 sm:px-5 py-3 text-right font-semibold text-gray-800 dark:text-gray-200">{fmtEur(row.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-800">
                <tr>
                  <td colSpan={3} className="px-2.5 sm:px-5 py-3 text-sm font-semibold text-gray-600 dark:text-gray-400">{t('sub_accommodation')}</td>
                  <td className="px-2.5 sm:px-5 py-3 text-right font-bold text-gray-800 dark:text-gray-200">{fmtEur(accomTotal)}</td>
                </tr>
              </tfoot>
            </table></div>
          </Section>
        )}

        {/* Lessons */}
        {lessonRows.length > 0 && (
          <Section title={t('sec_lessons')} icon="🏄" count={`${fmtNum(lessonHours)} h`} total={sectionTotal(lessons, lessonsTotal)} action={lessonsHaveGear ? gearToggle : undefined}>
            <div className="overflow-x-auto"><table className="w-full text-sm stack-mobile">
              <thead className="bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-800">
                <tr>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_date')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_type')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_guest')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_duration')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_instructor')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_total')}</th>
                </tr>
              </thead>
              <tbody>
                {lessonRows.map(r => (
                  <tr key={r.id} className="border-b border-gray-50 dark:border-gray-800">
                    <td data-label={t('col_date')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">{formatDate(r.date)}</td>
                    <td data-label={t('col_type')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400 "><div>{t(`lesson_${r.type}` as ShareKey)}<GearTag text={r.gear} block /></div></td>
                    <td data-label={t('col_guest')} className="px-2.5 sm:px-5 py-3 text-blue-700 dark:text-blue-400 text-sm">{r.guests}</td>
                    <td data-label={t('col_duration')} className="px-2.5 sm:px-5 py-3 text-right text-gray-600 dark:text-gray-400">{r.duration}h</td>
                    <td data-label={t('col_instructor')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400">{r.instructor}</td>
                    <td data-label={t('col_total')} className="px-2.5 sm:px-5 py-3 text-right font-semibold text-gray-800 dark:text-gray-200">
                      {r.total == null
                        ? <span className="text-sm font-medium text-indigo-700 dark:text-indigo-400 whitespace-nowrap">{t('in_package')}</span>
                        : fmtEur(r.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-800">
                <tr>
                  <td colSpan={5} className="px-2.5 sm:px-5 py-3 text-sm font-semibold text-gray-600 dark:text-gray-400">{t('sub_lessons')}</td>
                  <td className="px-2.5 sm:px-5 py-3 text-right font-bold text-gray-800 dark:text-gray-200">{fmtEur(lessonsTotal)}</td>
                </tr>
              </tfoot>
            </table></div>
          </Section>
        )}

        {/* Equipment rentals */}
        {rentals.length > 0 && (
          <Section title={t('sec_rentals')} icon="🎿" count={rentals.length} total={sectionTotal(rentals, rentalsTotal)} action={rentalsHaveGear ? gearToggle : undefined}>
            <div className="overflow-x-auto"><table className="w-full text-sm stack-mobile">
              <thead className="bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-800">
                <tr>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_date')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_guest')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_item')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_price')}</th>
                </tr>
              </thead>
              <tbody>
                {rentals.map(r => (
                  <tr key={r.id} className="border-b border-gray-50 dark:border-gray-800">
                    <td data-label={t('col_date')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">{formatDate(r.date)}</td>
                    <td data-label={t('col_guest')} className="px-2.5 sm:px-5 py-3 text-blue-700 dark:text-blue-400 text-sm">{r.participant_id ? partName(r.participant_id) ?? '' : ''}</td>
                    <td data-label={t('col_item')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400">
                      {/* One wrapper: on a phone the cell is a flex row, and loose pieces would split into columns */}
                      <div>
                        {t(rentalKey(r))} · {t(`slot_${r.slot}` as ShareKey)}<GearTag text={rentalGear(r)} />
                        {r.client_note && <div className="text-sm text-gray-500 dark:text-gray-400">{r.client_note}</div>}
                      </div>
                    </td>
                    <td data-label={t('col_price')} className="px-2.5 sm:px-5 py-3 text-right font-semibold text-gray-800 dark:text-gray-200">
                      {coveredByAgency(r) ? <span className="text-gray-400 dark:text-gray-500 font-normal">—</span> : (
                        <>
                          {r.list_price != null && r.price != null && r.list_price > r.price && (
                            <span className="mr-1.5 font-normal text-gray-400 dark:text-gray-500 line-through">{fmtEur(r.list_price)}</span>
                          )}
                          {fmtEur(r.price ?? 0)}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-800">
                <tr>
                  <td colSpan={3} className="px-2.5 sm:px-5 py-3 text-sm font-semibold text-gray-600 dark:text-gray-400">{t('sub_rentals')}</td>
                  <td className="px-2.5 sm:px-5 py-3 text-right font-bold text-gray-800 dark:text-gray-200">{fmtEur(rentalsTotal)}</td>
                </tr>
              </tfoot>
            </table></div>
          </Section>
        )}

        {/* Taxis */}
        {taxis.length > 0 && (
          <Section title={t('sec_taxis')} icon="🚕" count={taxis.length} total={sectionTotal(taxis, taxiTotal)}>
            <div className="overflow-x-auto"><table className="w-full text-sm stack-mobile">
              <thead className="bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-800">
                <tr>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_date')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_route')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_pax')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_price')}</th>
                </tr>
              </thead>
              <tbody>
                {taxis.map(trip => (
                  <tr key={trip.id} className="border-b border-gray-50 dark:border-gray-800">
                    <td data-label={t('col_date')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">{formatDate(trip.date)}</td>
                    <td data-label={t('col_route')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400">{taxiLabel(trip.type)}</td>
                    <td data-label={t('col_pax')} className="px-2.5 sm:px-5 py-3 text-right text-gray-600 dark:text-gray-400">{trip.nb_persons}</td>
                    <td data-label={t('col_price')} className="px-2.5 sm:px-5 py-3 text-right font-semibold text-gray-800 dark:text-gray-200">
                      {coveredByAgency(trip) ? <span className="text-gray-400 dark:text-gray-500 font-normal">—</span> : fmtEur(trip.price_eur ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-800">
                <tr>
                  <td colSpan={3} className="px-2.5 sm:px-5 py-3 text-sm font-semibold text-gray-600 dark:text-gray-400">{t('sub_taxis')}</td>
                  <td className="px-2.5 sm:px-5 py-3 text-right font-bold text-gray-800 dark:text-gray-200">{fmtEur(taxiTotal)}</td>
                </tr>
              </tfoot>
            </table></div>
          </Section>
        )}

        {/* Dining events */}
        {diningRows.length > 0 && (
          <Section title={t('sec_dining')} icon="🍽️" count={diningRows.length} total={fmtEur(diningTotal)}>
            <div className="overflow-x-auto"><table className="w-full text-sm stack-mobile">
              <thead className="bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-800">
                <tr>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_date')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_event')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_detail')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_total')}</th>
                </tr>
              </thead>
              <tbody>
                {diningRows.map(r => (
                  <tr key={r.id} className="border-b border-gray-50 dark:border-gray-800">
                    <td data-label={t('col_date')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">{formatDate(r.date)}</td>
                    <td data-label={t('col_event')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400">{r.name}</td>
                    <td data-label={t('col_detail')} className="px-2.5 sm:px-5 py-3 text-right text-gray-500 dark:text-gray-400">
                      {r.count}p @ {fmtEur(r.pricePerPerson)}
                      {r.guests && <span className="ml-1 text-blue-400 dark:text-blue-300 text-xs">({r.guests})</span>}
                    </td>
                    <td data-label={t('col_total')} className="px-2.5 sm:px-5 py-3 text-right font-semibold text-gray-800 dark:text-gray-200">{fmtEur(r.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-800">
                <tr>
                  <td colSpan={3} className="px-2.5 sm:px-5 py-3 text-sm font-semibold text-gray-600 dark:text-gray-400">{t('sub_dining')}</td>
                  <td className="px-2.5 sm:px-5 py-3 text-right font-bold text-gray-800 dark:text-gray-200">{fmtEur(diningTotal)}</td>
                </tr>
              </tfoot>
            </table></div>
          </Section>
        )}

        {/* Activities */}
        {activityRows.length > 0 && (
          <Section title={t('sec_activities')} icon="🎯" count={activityRows.length} total={fmtEur(activityTotal)}>
            <div className="overflow-x-auto"><table className="w-full text-sm stack-mobile">
              <thead className="bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-800">
                <tr>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_date')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_activity')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_guests')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_total')}</th>
                </tr>
              </thead>
              <tbody>
                {activityRows.map(r => (
                  <tr key={r.id} className="border-b border-gray-50 dark:border-gray-800">
                    <td data-label={t('col_date')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">{formatDate(r.date)}</td>
                    <td data-label={t('col_activity')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400">{r.label}</td>
                    <td data-label={t('col_guests')} className="px-2.5 sm:px-5 py-3 text-blue-700 dark:text-blue-400 text-sm">{r.guests}</td>
                    <td data-label={t('col_total')} className="px-2.5 sm:px-5 py-3 text-right font-semibold text-gray-800 dark:text-gray-200">{fmtEur(r.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-800">
                <tr>
                  <td colSpan={3} className="px-2.5 sm:px-5 py-3 text-sm font-semibold text-gray-600 dark:text-gray-400">{t('sub_activities')}</td>
                  <td className="px-2.5 sm:px-5 py-3 text-right font-bold text-gray-800 dark:text-gray-200">{fmtEur(activityTotal)}</td>
                </tr>
              </tfoot>
            </table></div>
          </Section>
        )}

        {/* Center access */}
        {centerAccessTotal > 0 && (
          <Section title={t('sec_center_access')} icon="🏖️" total={fmtEur(centerAccessTotal)}>
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <tbody>
                <tr className="border-b border-gray-50 dark:border-gray-800">
                  <td className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400">
                    {booking.num_center_access} {t(booking.num_center_access > 1 ? 'persons' : 'person')} × {nights} {t(nights !== 1 ? 'nights' : 'night')} @ {fmtEur(booking.center_access_rate ?? 0)}/{t('per_day')}
                  </td>
                  <td className="px-2.5 sm:px-5 py-3 text-right font-semibold text-gray-800 dark:text-gray-200">{fmtEur(centerAccessTotal)}</td>
                </tr>
              </tbody>
              <tfoot className="bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-800">
                <tr>
                  <td className="px-2.5 sm:px-5 py-3 text-sm font-semibold text-gray-600 dark:text-gray-400">{t('sub_center_access')}</td>
                  <td className="px-2.5 sm:px-5 py-3 text-right font-bold text-gray-800 dark:text-gray-200">{fmtEur(centerAccessTotal)}</td>
                </tr>
              </tfoot>
            </table></div>
          </Section>
        )}

        {/* Extras */}
        {extraRows.length > 0 && (
          <Section title={t('sec_extras')} icon="➕" count={extraRows.length} total={fmtEur(extrasTotal)}>
            <div className="overflow-x-auto"><table className="w-full text-sm stack-mobile">
              <thead className="bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-800">
                <tr>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_date')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_item')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_qty')}</th>
                  <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_total')}</th>
                </tr>
              </thead>
              <tbody>
                {extraRows.map(r => (
                  <tr key={r.id} className="border-b border-gray-50 dark:border-gray-800">
                    <td data-label={t('col_date')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">{formatDate(r.date)}</td>
                    <td data-label={t('col_item')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400">{r.label}</td>
                    <td data-label={t('col_qty')} className="px-2.5 sm:px-5 py-3 text-gray-500 dark:text-gray-400 text-xs whitespace-nowrap">{r.quantity} × {fmtEur(r.unit_price)}</td>
                    <td data-label={t('col_total')} className="px-2.5 sm:px-5 py-3 text-right font-semibold text-gray-800 dark:text-gray-200">{fmtEur(r.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-800">
                <tr>
                  <td colSpan={3} className="px-2.5 sm:px-5 py-3 text-sm font-semibold text-gray-600 dark:text-gray-400">{t('sub_extras')}</td>
                  <td className="px-2.5 sm:px-5 py-3 text-right font-bold text-gray-800 dark:text-gray-200">{fmtEur(extrasTotal)}</td>
                </tr>
              </tfoot>
            </table></div>
          </Section>
        )}
        </>)}

        {/* Payments */}
        <Section title={t('sec_payments')} icon="💳" count={payments.length} total={fmtEur(totalPaid)}>
          {payments.length === 0 ? (
            <p className="px-5 py-4 text-sm text-gray-400 dark:text-gray-400 italic">{t('no_payments')}</p>
          ) : (
            <div className="overflow-x-auto">
              <div className="overflow-x-auto"><table className="w-full text-sm stack-mobile">
                <thead className="bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-800">
                  <tr>
                    <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_date')}</th>
                    <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_method')}</th>
                    <th className="px-2.5 sm:px-5 py-2.5 text-left font-medium text-gray-500 dark:text-gray-400">{t('col_note')}</th>
                    <th className="px-2.5 sm:px-5 py-2.5 text-right font-medium text-gray-500 dark:text-gray-400">{t('col_amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map(p => (
                    <tr key={p.id} className={`border-b border-gray-50 dark:border-gray-800 ${p.is_discount ? 'bg-purple-50 dark:bg-purple-950/40' : ''}`}>
                      <td data-label={t('col_date')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">{formatDate(p.date)}</td>
                      <td data-label={t('col_method')} className="px-2.5 sm:px-5 py-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">
                        {p.is_discount ? (
                          <span className="text-xs px-1.5 py-0.5 bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 rounded-full font-medium">{t('discount')}</span>
                        ) : (
                          <>
                            {payLabel(p.method)}
                            {p.is_deposit && <span className="ml-1.5 text-xs px-1.5 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full">{t('deposit')}</span>}
                          </>
                        )}
                      </td>
                      <td data-label={t('col_note')} className="px-2.5 sm:px-5 py-3 text-gray-400 dark:text-gray-400 text-xs italic">{p.notes ?? ''}</td>
                      <td data-label={t('col_amount')} className={`px-2.5 sm:px-5 py-3 text-right font-semibold ${p.is_discount ? 'text-purple-700 dark:text-purple-400' : 'text-green-700 dark:text-green-400'}`}>
                        {p.is_discount ? '-' : ''}{fmtEur(p.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-800">
                  {totalDiscounts > 0 && (
                    <tr>
                      <td colSpan={3} className="px-2.5 sm:px-5 py-2 text-sm font-semibold text-purple-600 dark:text-purple-400">{t('total_discounts')}</td>
                      <td className="px-2.5 sm:px-5 py-2 text-right font-bold text-purple-700 dark:text-purple-400">-{fmtEur(totalDiscounts)}</td>
                    </tr>
                  )}
                  <tr>
                    <td colSpan={3} className="px-2.5 sm:px-5 py-3 text-sm font-semibold text-gray-600 dark:text-gray-400">{t('total_paid')}</td>
                    <td className="px-2.5 sm:px-5 py-3 text-right font-bold text-green-700 dark:text-green-400">{fmtEur(totalPaid)}</td>
                  </tr>
                </tfoot>
              </table></div>
            </div>
          )}
        </Section>

        {/* Balance */}
        <section id="balance" className="scroll-mt-4 bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-800">
            <h2 className="font-semibold text-gray-800 dark:text-gray-200">💰 {t('sec_balance')}</h2>
          </div>
          <div className="px-5 py-4 space-y-2 text-sm">
            {totalCharges > 0 && (
              <div className="flex justify-between text-gray-600 dark:text-gray-400">
                <span>{t('total_charges')}</span>
                <span className="font-medium text-gray-800 dark:text-gray-200">{fmtEur(totalCharges)}</span>
              </div>
            )}
            {totalDiscounts > 0 && (
              <div className="flex justify-between text-purple-600 dark:text-purple-400">
                <span>{t('discounts')}</span>
                <span className="font-medium">-{fmtEur(totalDiscounts)}</span>
              </div>
            )}
            <div className="flex justify-between text-gray-600 dark:text-gray-400">
              <span>{t('total_paid')}</span>
              <span className="font-medium text-green-700 dark:text-green-400">{fmtEur(totalPaid)}</span>
            </div>
            <div className="border-t border-gray-100 dark:border-gray-800 pt-3 mt-3 flex justify-between items-center">
              <span className="font-semibold text-gray-800 dark:text-gray-200 text-base">{t('balance')}</span>
              {balance === 0 ? (
                <span className="font-bold text-green-600 dark:text-green-400 text-lg">€0 ✓</span>
              ) : balance > 0 ? (
                <span className="font-bold text-red-600 dark:text-red-400 text-lg">{fmtEur(balance)} {t('due')}</span>
              ) : (
                <span className="font-bold text-blue-600 dark:text-blue-400 text-lg">{fmtEur(Math.abs(balance))} {t('credit')}</span>
              )}
            </div>
            {loadFailed && (
              <p className="text-xs text-amber-600 dark:text-amber-400">⚠️ {t('balance_incomplete')}</p>
            )}
            {hasAgencyCovered && (
              <p className="text-xs text-gray-400 dark:text-gray-500 pt-2 border-t border-gray-100 dark:border-gray-800">
                {t('agency_note').replace('{agency}', agencyName)}
              </p>
            )}
          </div>
        </section>

      </div>
    </div>
  )
}

// ─── Gear used, in its own colour so it reads apart from the service ──────────

/** Inline: " · Duotone Rebel 9m" after the line. `block`: on its own line below. */
function GearTag({ text, block }: { text?: string; block?: boolean }) {
  if (!text) return null
  const cls = 'text-teal-700 dark:text-teal-400'
  return block
    ? <span className={`block text-xs mt-0.5 ${cls}`}>{text}</span>
    : <span className={cls}> · {text}</span>
}

/** Pill switching the gear on/off. Inside a <summary> a click would also fold the
 *  section, hence preventDefault. */
function GearToggle({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" aria-pressed={on}
      onClick={e => { e.preventDefault(); e.stopPropagation(); onToggle() }}
      className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${on
        ? 'bg-teal-100 dark:bg-teal-900/40 text-teal-800 dark:text-teal-300'
        : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
      🔧 {label} {on ? '✓' : ''}
    </button>
  )
}

// ─── Reusable section wrapper ─────────────────────────────────────────────────

/** Folds on a click, closed to start with on every screen (gui, 2026-12-06): the
 *  headers alone — count and subtotal — give the whole picture, the detail comes
 *  when asked for. */
function Section({ title, icon, count, total, action, children }: {
  title: string; icon: string; count?: number | string; total?: string; action?: React.ReactNode; children: React.ReactNode
}) {
  return (
    <section className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 overflow-hidden">
      <details className="group">
        <summary className="cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden px-5 py-4 flex items-center gap-2 group-open:border-b border-gray-100 dark:border-gray-800">
          <span className="text-xs text-gray-400 dark:text-gray-500 transition-transform group-open:rotate-90">▶</span>
          <h2 className="font-semibold text-gray-800 dark:text-gray-200">{icon} {title}</h2>
          {count != null && (
            <span className="text-xs px-1.5 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 whitespace-nowrap">{count}</span>
          )}
          <span className="ml-auto flex items-center gap-3">
            {/* No room for it in a phone's header: there it sits inside the open section */}
            {action && <span className="hidden md:inline-flex">{action}</span>}
            {total != null && <span className="font-bold text-gray-800 dark:text-gray-200 whitespace-nowrap">{total}</span>}
          </span>
        </summary>
        {action && <div className="md:hidden flex justify-end px-5 pt-3">{action}</div>}
        <div className="overflow-x-auto">
          {children}
        </div>
      </details>
    </section>
  )
}

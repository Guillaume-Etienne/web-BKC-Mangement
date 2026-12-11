import type { Booking, BookingCharge, BookingChargeCategory, BookingParticipant, Payment, Lesson, LessonType, Instructor, LessonRateOverride, DiningEvent, PriceItem, BillableType, PriceTier, Agency, AgencyBillingLine, AgencyInvoice } from '../../types/database'
import { lessonBillable, lessonDiscipline, AGENCY_RATE_CATEGORIES } from '../../types/database'
import type { SharedAccountingData } from './types'
import { getBaseNightlyRate } from '../../utils/roomPricing'
import { commissionEur } from '../../utils/partnerHotel'
import { rateOn, bungalowCostPerNight } from '../../utils/exchangeRates'
import { isDayVisitor } from '../../utils/dayVisitor'
// Circular (palmeirasUtils imports this file) but only called inside functions.
import { buildBungalowRows, monthlyCommission } from './palmeirasUtils'

/** An accounting dataset with every collection empty.
 *  Spread a partial on top when a caller only needs a few slices — that keeps the
 *  compiler in play instead of casting to `any` and discovering a missing field
 *  as a runtime crash. */
export function emptyAccountingData(): SharedAccountingData {
  return {
    accommodations: [], bookingParticipants: [], houseRentals: [], bookings: [], clients: [],
    rooms: [], bookingRooms: [], bookingRoomPrices: [], roomRates: [],
    externalAccommodationBkgs: [], diningEvents: [],
    lessons: [], instructors: [], priceItems: [], priceTiers: [], equipment: [], equipmentRentals: [],
    taxiTrips: [], taxiManagerPayments: [], eurMznRate: 65, eurMznRates: [], seasons: [],
    payments: [], bookingCharges: [], instructorDebts: [], instructorPayments: [], lessonRateOverrides: [],
    expenses: [], expenseCategories: [], palmeirasRents: [], palmeirasReversals: [], palmeirasEntries: [],
    activityBookings: [], activityPayments: [],
    agencies: [], agencyRateItems: [], agencyBillingLines: [], agencyInvoices: [],
    partnerHotelStays: [],
    associates: [], associateTransfers: [],
  }
}

// ── Partner-agency billing ──────────────────────────────────────────────────
//
// A lesson, rental, taxi trip or room carrying an `agency_billing_line_id` is
// billed to the agency that sent the guest, NOT to the guest. The money is real
// either way, it just changes debtor — so every client-facing total below skips
// those rows, and `computeAgencyTotals` counts them instead. Getting only half
// of that right is the expensive mistake: skip them everywhere and the revenue
// vanishes, skip them nowhere and the same euro is billed twice.

/** True when this row is owed by an agency rather than by the client.
 *  Loose `!=` on purpose, like `resolveLessonRate`: rows fetched before the
 *  column existed come back with `undefined`, and `undefined !== null` would
 *  read as "agency billed" and silently drop the row from the client's bill. */
export function isAgencyBilled(row: { agency_billing_line_id?: string | null }): boolean {
  return row.agency_billing_line_id != null
}

/** Same question for a booked room, which carries the flag on its price
 *  snapshot (`booking_room_prices`) — the row `bookingRooms` has no field of
 *  its own. No snapshot at all → billed to the client, as always. */
export function isRoomAgencyBilled(bookingId: string, roomId: string, data: SharedAccountingData): boolean {
  const snapshot = data.bookingRoomPrices.find(p => p.booking_id === bookingId && p.room_id === roomId)
  return snapshot ? isAgencyBilled(snapshot) : false
}

/** True when the guest paid the bungalow's owner (Palmeiras) directly: the room
 *  is then neither owed to us nor a cost to us — our commission is entered by
 *  hand in Palmeiras → Reversals. `=== true` because rows fetched before the
 *  column existed carry `undefined`. See .claude/docs/PALMEIRAS_ACCOUNT.md. */
export function isRoomPaidToOwner(bookingId: string, roomId: string, data: Pick<SharedAccountingData, 'bookingRoomPrices'>): boolean {
  return data.bookingRoomPrices.some(p => p.booking_id === bookingId && p.room_id === roomId && p.paid_to_owner === true)
}

/** Everything the marker needs, so callers outside accounting (the planning
 *  views) can pass the two slices they already have instead of a full dataset. */
export interface AgencyLookup {
  agencies: Agency[]
  bookings: Pick<Booking, 'id' | 'agency_id'>[]
  agencyBillingLines: Pick<AgencyBillingLine, 'id' | 'agency_id'>[]
}

/** The badge shown beside a client's name — `"(FF)"` — or null when there is
 *  nothing to show. One function for every screen, so a booking can never read
 *  as an agency booking in the planning and as a direct one in accounting.
 *
 *  Resolution order, and it matters:
 *  1. a service billed to an agency names its invoice line, which names the
 *     agency — that is the strongest statement ("this lesson is on their
 *     package"), and it holds even on a booking whose own tag was cleared;
 *  2. otherwise the booking's own `agency_id` ("this guest came through them").
 *
 *  Returns null when the agency has no `short_code`: an empty code means "no
 *  badge", never a badge invented from the name. That is the whole reason the
 *  code lives in the database — matching agencies by name in the source is the
 *  mistake this project already paid for three times (see data-model.md). */
export function agencyMarker(
  row: { booking_id?: string | null; agency_billing_line_id?: string | null },
  lookup: AgencyLookup
): string | null {
  const line = row.agency_billing_line_id
    ? lookup.agencyBillingLines.find(l => l.id === row.agency_billing_line_id)
    : undefined
  const agencyId = line?.agency_id
    ?? (row.booking_id ? lookup.bookings.find(b => b.id === row.booking_id)?.agency_id : null)
  if (!agencyId) return null
  const code = lookup.agencies.find(a => a.id === agencyId)?.short_code?.trim()
  return code ? `(${code})` : null
}

/** Hours already taught against one invoice line — the "14h of the 20h package
 *  done" counter. Group lessons count their wall-clock duration once: a package
 *  is a number of hours in the water, not a number of billed heads. */
export function agencyLineHoursUsed(lineId: string, lessons: Lesson[]): number {
  return lessons
    .filter(l => l.agency_billing_line_id === lineId)
    .reduce((sum, l) => sum + l.duration_hours, 0)
}

/** Hours of lessons the agency's packages add up to on one booking — "2× 4h" =
 *  8h. Only lines with `unit_hours` are packages; transfers and rooms have none. */
export function agencyPackageHours(bookingId: string, lines: Pick<AgencyBillingLine, 'booking_id' | 'unit_hours'>[]): number {
  return lines
    .filter(l => l.booking_id === bookingId && l.unit_hours != null)
    .reduce((sum, l) => sum + (l.unit_hours ?? 0), 0)
}

/** A booking's lesson packages read as ONE pool of hours (gui, 2026-10-24):
 *  whoever takes them, whatever the discipline. Shared by the accounting panel
 *  and the guest's page, so both always tell the same story. */
export interface AgencyHoursPool {
  included: number      // hours the packages add up to
  used: number          // lessons taught and covered by a package
  left: number          // included − used, never below 0
  extra: number         // lessons taught on this booking that no package covers: the guest pays these
  extraLessons: number
}

/** Null when the booking has no lesson package — nothing to count against.
 *  Only lessons OWNED by the booking count: a group lesson booked on another
 *  reservation is that one's to cover. Rounded to the minute's worth of hours
 *  so 1.5 + 1 + 1.5 never prints as 3.9999999. */
export function agencyHoursPool(
  bookingId: string,
  included: number,
  lessons: Pick<Lesson, 'booking_id' | 'duration_hours' | 'agency_billing_line_id'>[]
): AgencyHoursPool | null {
  if (included <= 0) return null
  const round = (h: number) => Math.round(h * 100) / 100
  const own = lessons.filter(l => l.booking_id === bookingId)
  const used = round(own.filter(isAgencyBilled).reduce((s, l) => s + l.duration_hours, 0))
  const uncovered = own.filter(l => !isAgencyBilled(l))
  return {
    included: round(included),
    used,
    left: round(Math.max(0, included - used)),
    extra: round(uncovered.reduce((s, l) => s + l.duration_hours, 0)),
    extraLessons: uncovered.length,
  }
}

/** One invoice line, resolved against everything the screen needs to show it:
 *  which agency, which booking, whose package, and how much of it is used. Built
 *  here rather than in the component so the joins are tested once — every one of
 *  them can come back empty on real data (a line whose booking was deleted, a
 *  package not tied to a named traveller). */
export interface AgencyInvoiceRow {
  line: AgencyBillingLine
  agencyName: string
  commissionPercent: number
  bookingNumber: number | null
  guestName: string           // the package holder, else the booking's client
  label: string               // rate card label, else the note, else a fallback
  hoursUsed: number           // 0 when the line carries no package
  commission: number
  net: number
  /** The invoice this line sits on, or null while it is billed to the agency but
   *  not yet drawn up. The stamps are read from here, never from the line. */
  invoice: AgencyInvoice | null
}

/** Invoice lines ready to display, newest booking first. Cancelled bookings are
 *  dropped, exactly like computeAgencyTotals — the two must never disagree about
 *  what counts, or the table would not add up to the KPIs above it. */
export function buildAgencyInvoiceRows(
  data: SharedAccountingData,
  filter?: { agencyId?: string }
): AgencyInvoiceRow[] {
  const cancelled = new Set(data.bookings.filter(b => b.status === 'cancelled').map(b => b.id))
  return data.agencyBillingLines
    .filter(l => !cancelled.has(l.booking_id) && (!filter?.agencyId || l.agency_id === filter.agencyId))
    .map(line => {
      const agency  = data.agencies.find(a => a.id === line.agency_id)
      const booking = data.bookings.find(b => b.id === line.booking_id)
      const part    = data.bookingParticipants.find(p => p.id === line.participant_id)
      const client  = data.clients.find(c => c.id === booking?.client_id)
      const item    = data.agencyRateItems.find(r => r.id === line.agency_rate_item_id)
      const pct     = agency?.commission_percent ?? 0
      const commission = line.price * pct / 100
      return {
        line,
        agencyName: agency?.name ?? '(unknown agency)',
        commissionPercent: pct,
        bookingNumber: booking?.booking_number ?? null,
        guestName: part
          ? `${part.first_name} ${part.last_name ?? ''}`.trim()
          : client ? `${client.first_name} ${client.last_name ?? ''}`.trim() : '—',
        label: item?.label ?? line.notes ?? 'Custom line',
        hoursUsed: agencyLineHoursUsed(line.id, data.lessons),
        commission,
        net: line.price - commission,
        invoice: line.agency_invoice_id
          ? data.agencyInvoices.find(i => i.id === line.agency_invoice_id) ?? null
          : null,
      }
    })
    .sort((a, b) => (b.bookingNumber ?? 0) - (a.bookingNumber ?? 0) || a.label.localeCompare(b.label))
}

export interface AgencyTotals {
  gross: number        // what we invoice the agency, at its own catalogue price
  commission: number   // what the agency retains (its % of gross)
  net: number          // what actually reaches the centre
  invoiced: number     // gross of the lines already marked invoiced_at
  paid: number         // net of the lines already marked paid_at
  outstanding: number  // net billed but not yet paid
}

/** Agency-billed money over a set of lines, commission applied per line — each
 *  agency has its own rate, so a single global percentage would be wrong as soon
 *  as a second agency exists. Cancelled bookings are dropped for the same reason
 *  they are dropped from client revenue: nothing was sold. */
/** The agency's cut on one invoice line. Extracted so the commission is defined
 *  ONCE: `computeAgencyTotals` (the KPIs) and `buildCashFlowRows` (the monthly
 *  cash) both go through it. Two copies of this formula drifting apart is how a
 *  screen ends up contradicting another one — the recurring bug of this project. */
export function agencyCommission(
  line: { agency_id: string; price: number },
  agencies: { id: string; commission_percent: number }[]
): number {
  const pct = agencies.find(a => a.id === line.agency_id)?.commission_percent ?? 0
  return line.price * pct / 100
}

export function computeAgencyTotals(
  data: SharedAccountingData,
  filter?: { agencyId?: string; bookingId?: string }
): AgencyTotals {
  const cancelled = new Set(data.bookings.filter(b => b.status === 'cancelled').map(b => b.id))
  const lines = data.agencyBillingLines.filter(l =>
    !cancelled.has(l.booking_id) &&
    (!filter?.agencyId  || l.agency_id  === filter.agencyId) &&
    (!filter?.bookingId || l.booking_id === filter.bookingId)
  )

  // Since 2026-08-19 the stamps live on the INVOICE, not the line: one settles an
  // invoice. A line with no invoice yet is simply not invoiced — which is the
  // normal state between billing a service to the agency and drawing up the paper.
  const invoiceById = new Map(data.agencyInvoices.map(i => [i.id, i]))
  let gross = 0, commission = 0, invoiced = 0, paid = 0, outstanding = 0
  for (const l of lines) {
    const cut = agencyCommission(l, data.agencies)
    const invoice = l.agency_invoice_id ? invoiceById.get(l.agency_invoice_id) : undefined
    gross += l.price
    commission += cut
    if (invoice?.invoiced_at) invoiced += l.price
    if (invoice?.paid_at) paid += l.price - cut
    else outstanding += l.price - cut
  }
  return { gross, commission, net: gross - commission, invoiced, paid, outstanding }
}

/** Nightly rate for a room within a booking (snapshot → base rate fallback).
 *  Without the fallback, any booking saved before booking_room_prices existed —
 *  or whose snapshot was deleted — would be counted at 0 €. */
export function getRoomNightlyRate(
  bookingId: string,
  roomId: string,
  data: SharedAccountingData
): number {
  const snapshot = data.bookingRoomPrices.find(
    p => p.booking_id === bookingId && p.room_id === roomId
  )
  if (snapshot) return snapshot.price_per_night
  const bookedRoomIds = data.bookingRooms
    .filter(br => br.booking_id === bookingId)
    .map(br => br.room_id)
  return getBaseNightlyRate(roomId, bookedRoomIds, data.rooms, data.accommodations, data.roomRates)
}

/** Number of nights between check_in and check_out */
export function countNights(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 0
  return Math.max(
    0,
    Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86400000)
  )
}

/** Accommodation revenue for a booking (own rooms + external), as owed BY THE
 *  CLIENT — rooms billed to a partner agency are left out (see isAgencyBilled).
 *  No early return on a zero-night booking: own rooms fall out at 0 on their own,
 *  and an external stay carries its own dates — bailing out early credited no
 *  revenue for it while computeExternalAccommodationCost still charged the cost. */
export function computeAccommodationRevenue(booking: Booking, data: SharedAccountingData): number {
  const nights = countNights(booking.check_in, booking.check_out)

  const ownRooms = data.bookingRooms
    .filter(br => br.booking_id === booking.id)
    .filter(br => !isRoomAgencyBilled(booking.id, br.room_id, data))
    .filter(br => !isRoomPaidToOwner(booking.id, br.room_id, data))
    .reduce((sum, br) => sum + getRoomNightlyRate(booking.id, br.room_id, data) * nights, 0)

  // External stays are priced as a lump sum for the whole stay, not per night:
  // moving a departure date must not silently re-price what was agreed.
  const extAccomm = data.externalAccommodationBkgs
    .filter(e => e.booking_id === booking.id)
    .reduce((sum, e) => sum + e.total_sell_price, 0)

  return ownRooms + extAccomm
}

/** External accommodation cost for a booking (what we pay the provider).
 *  A lump sum per stay, like the sell price — never derived from the dates. */
export function computeExternalAccommodationCost(booking: Booking, data: SharedAccountingData): number {
  return data.externalAccommodationBkgs
    .filter(e => e.booking_id === booking.id)
    .reduce((sum, e) => sum + e.total_cost, 0)
}

/** Every `booking_participants.id` ever linked to this client, across every one
 *  of their bookings — the cross-booking join a lifetime hours count needs and
 *  that nothing else in the app does today (every existing participant lookup
 *  is scoped to a single booking). */
export function clientParticipantIds(clientId: string, bookingParticipants: BookingParticipant[]): Set<string> {
  return new Set(bookingParticipants.filter(p => p.client_id === clientId).map(p => p.id))
}

/** Sum of `duration_hours` for lessons of this type touching any of these
 *  participants, strictly before `excludeLessonId` in chronological order.
 *  "Before", not "up to and including": the lesson that crosses a tier stays at
 *  the old rate, only the next one gets the new one — no splitting a single
 *  lesson across two prices. Omit `excludeLessonId` for a plain running total
 *  (the client fiche's lifetime counter, or a brand new lesson that has no id
 *  yet). Model: `runningBalances` in cashFlowUtils.ts (sort ascending, walk). */
export function cumulativeHoursBefore(
  participantIds: Set<string>,
  lessonType: LessonType,
  allLessons: Lesson[],
  excludeLessonId?: string
): number {
  // Kite hours only: wing is sold flat (no volume tiers), and its hours must not
  // push a rider into a kite tier.
  const chronological = allLessons
    .filter(l => l.type === lessonType && lessonDiscipline(l) === 'kite'
      && l.participant_ids.some(id => participantIds.has(id)))
    .sort((a, b) => (a.date + a.start_time + a.id).localeCompare(b.date + b.start_time + b.id))
  let sum = 0
  for (const l of chronological) {
    if (l.id === excludeLessonId) break
    sum += l.duration_hours
  }
  return sum
}

/** The €/h a volume tier sets once cumulative hours reach it — the highest
 *  `min_hours` at or below the total, or null when none is configured (not a
 *  tiered billable type, or still under the first threshold: the base
 *  `price_items` rate applies, which is the implicit "0h+" tier). */
export function getTierRate(billableType: BillableType, cumulativeHours: number, tiers: PriceTier[]): number | null {
  const applicable = tiers
    .filter(t => t.billable_type === billableType && t.min_hours <= cumulativeHours)
    .sort((a, b) => b.min_hours - a.min_hours)
  return applicable[0]?.price_per_hour ?? null
}

/** Everything a tiered rate lookup needs beyond the lesson and the price list. */
export interface TierContext {
  tiers: PriceTier[]
  allLessons: Lesson[]
  bookingParticipants: BookingParticipant[]
}

/** What a lesson's client price resolves to right now — snapshot, else tier,
 *  else the flat configured rate — or `null` when nothing is configured at all.
 *  That `null` matters: it is what a newly-created lesson should freeze onto
 *  `price_per_hour` in place of the flat lookup, so a rate configured *after*
 *  the lesson still applies (same "unresolved, not zero" contract the flat
 *  lookup already had before tiers existed). `getLessonClientRate` below is
 *  the display-friendly version that collapses this to a number. */
export function resolveLessonRate(lesson: Pick<Lesson, 'id' | 'type' | 'participant_ids' | 'price_per_hour'> & { discipline?: Lesson['discipline'] }, priceItems: PriceItem[], tierCtx?: TierContext): number | null {
  // Loose != on purpose: before the migration lands, rows come back without the
  // column at all, and `undefined !== null` would return undefined → NaN amounts.
  if (lesson.price_per_hour != null) return lesson.price_per_hour

  const discipline = lessonDiscipline(lesson)
  // Volume tiers are a kite thing: wing lessons never enter them.
  if (tierCtx && discipline === 'kite' && (lesson.type === 'private' || lesson.type === 'group')) {
    // A group lesson bills one rate for everyone (unchanged), based on the
    // FIRST participant's own history — not individualised per head. Decision
    // gui: simplest, doesn't restructure group billing for a mixed-level edge
    // case that doesn't happen in practice (groups tend to book together).
    const lead = tierCtx.bookingParticipants.find(p => p.id === lesson.participant_ids[0])
    // No client link on the lead participant → still count this booking's own
    // hours rather than giving up on tiering entirely; just can't see their
    // history from other stays.
    const ids = lead?.client_id
      ? clientParticipantIds(lead.client_id, tierCtx.bookingParticipants)
      : new Set(lesson.participant_ids[0] ? [lesson.participant_ids[0]] : [])
    if (ids.size > 0) {
      const cumulative = cumulativeHoursBefore(ids, lesson.type, tierCtx.allLessons, lesson.id)
      const tierRate = getTierRate(lessonBillable(lesson.type), cumulative, tierCtx.tiers)
      if (tierRate != null) return tierRate
    }
  }

  return getConfiguredRate(priceItems, lessonBillable(lesson.type, discipline))
}

/** Client price €/h for a lesson — same resolution as `resolveLessonRate`, but
 *  0 instead of null when nothing is configured, for screens that display a
 *  number rather than decide what to freeze onto a new row. This is what the
 *  CLIENT pays and has nothing to do with what the instructor earns (see
 *  getInstructorRate). */
export function getLessonClientRate(lesson: Lesson, priceItems: PriceItem[], tierCtx?: TierContext): number {
  return resolveLessonRate(lesson, priceItems, tierCtx) ?? 0
}

/** The configured rate for a billable post, or null when none is set.
 *  null and 0 mean different things: 0 is "this is free", null is "nobody said" —
 *  the screens show the second in red instead of quietly billing nothing. */
export function getConfiguredRate(priceItems: PriceItem[], type: BillableType): number | null {
  return priceItems.find(p => p.billable_type === type)?.price ?? null
}

/** How many heads of a lesson are billed to `bookingId`.
 *  A group lesson belongs to ONE booking (`lessons.booking_id`) but its riders can
 *  come from several: each head is owed by the booking its participant sits on.
 *  A participant we cannot find falls back to the owner, so a half-loaded dataset
 *  never loses an euro. A non-group lesson is the owner's, whole. */
export function lessonHeadsFor(
  lesson: Pick<Lesson, 'booking_id' | 'type' | 'participant_ids'>,
  bookingId: string,
  participants: BookingParticipant[]
): number {
  if (lesson.type !== 'group') return lesson.booking_id === bookingId ? 1 : 0
  const bookingOf = new Map(participants.map(p => [p.id, p.booking_id]))
  return lesson.participant_ids.filter(id => (bookingOf.get(id) ?? lesson.booking_id) === bookingId).length
}

/** Lessons shown and billed on a booking: the ones it owns, plus the group lessons
 *  where one of its participants rides (see lessonHeadsFor). */
export function lessonsForBooking(
  bookingId: string,
  lessons: Lesson[],
  participants: BookingParticipant[]
): Lesson[] {
  return lessons.filter(l =>
    l.booking_id === bookingId
    || (l.type === 'group' && lessonHeadsFor(l, bookingId, participants) > 0)
  )
}

/** Lessons revenue for a booking, as owed BY THE CLIENT — lessons billed to a
 *  partner agency are left out (see isAgencyBilled).
 *  Group lessons are priced per head: only the heads sitting on THIS booking. */
export function computeLessonsRevenue(booking: Booking, data: SharedAccountingData): number {
  const tierCtx = { tiers: data.priceTiers, allLessons: data.lessons, bookingParticipants: data.bookingParticipants }
  return lessonsForBooking(booking.id, data.lessons, data.bookingParticipants)
    .filter(l => !isAgencyBilled(l))
    .reduce((sum, l) => {
      const base = getLessonClientRate(l, data.priceItems, tierCtx) * l.duration_hours
      return sum + base * (l.type === 'group' ? lessonHeadsFor(l, booking.id, data.bookingParticipants) : 1)
    }, 0)
}

/** Equipment rentals revenue for a booking, agency-billed ones excluded */
export function computeRentalsRevenue(booking: Booking, data: SharedAccountingData): number {
  return data.equipmentRentals
    .filter(r => r.booking_id === booking.id && !isAgencyBilled(r))
    .reduce((sum, r) => sum + r.price, 0)
}

/** Taxi revenue for a booking, agency-billed trips excluded.
 *  Only the client-facing PRICE moves to the agency — the driver and manager
 *  are still paid in MZN either way, so taxi costs are untouched by this. */
export function computeTaxiRevenue(booking: Booking, data: SharedAccountingData): number {
  return data.taxiTrips
    .filter(t => t.booking_id === booking.id && !isAgencyBilled(t))
    .reduce((sum, t) => sum + t.price_eur, 0)
}

/** Activity charges on a booking (what the client owes the center).
 *  we_pay_provider → client pays us price_client (we then pay provider)
 *  provider_pays_us → client pays provider directly, NOT billed on the booking
 */
export function computeActivityRevenueForBooking(booking: Booking, data: SharedAccountingData): number {
  return data.activityBookings
    .filter(a => a.booking_id === booking.id)
    .reduce((sum, a) => {
      if (a.payment_flow === 'we_pay_provider') return sum + a.price_client
      return sum // provider_pays_us: no charge on booking
    }, 0)
}

/** Centre net margin (EUR) on a taxi trip: client EUR minus driver+manager MZN cost converted at the given rate: pass the rate of the trip's date */
export function computeTaxiMarginEur(
  trip: { price_eur: number; price_driver_mzn: number; margin_manager_mzn: number },
  eurMznRate: number
): number {
  return Math.round(trip.price_eur - (trip.price_driver_mzn + trip.margin_manager_mzn) / (eurMznRate || 1))
}

/** Center access revenue for a booking: persons × nights × per-day rate */
export function computeCenterAccessRevenue(booking: Booking): number {
  return booking.num_center_access * countNights(booking.check_in, booking.check_out) * (booking.center_access_rate ?? 0)
}

/** Taxi revenue for trips not linked to any booking, agency-billed ones excluded */
export function computeStandaloneTaxiRevenue(data: SharedAccountingData): number {
  return data.taxiTrips
    .filter(t => t.booking_id === null && !isAgencyBilled(t))
    .reduce((sum, t) => sum + t.price_eur, 0)
}

// ── Extras (hand-typed lines, 2026-10-18) ───────────────────────────────────
//
// The opposite of a discount: an amount owed that no source computes (a night
// in a house, a broken fin, drinks). Always owed by the GUEST, even on an agency
// booking — there is no agency_billing_line_id on them, on purpose. Kept out of
// computeAccommodationRevenue & co. so each screen can show them in their own
// "Extras" section; computeSeasonTotals files them back under their category.

/** One extra line's amount, rounded to the cent like a stored price. */
export function chargeAmount(c: Pick<BookingCharge, 'quantity' | 'unit_price'>): number {
  return Math.round(c.quantity * c.unit_price * 100) / 100
}

/** Extras on a booking, optionally restricted to one category. `?? []` because
 *  a dataset assembled before the table existed has no such collection. */
export function computeExtrasRevenue(
  booking: Booking, data: Pick<SharedAccountingData, 'bookingCharges'>, category?: BookingChargeCategory
): number {
  return (data.bookingCharges ?? [])
    .filter(c => c.booking_id === booking.id && (!category || c.category === category))
    .reduce((sum, c) => sum + chargeAmount(c), 0)
}

/** Full computed total for a booking (before discounts) */
export function computeBookingTotal(booking: Booking, data: SharedAccountingData): number {
  return (
    computeAccommodationRevenue(booking, data) +
    computeLessonsRevenue(booking, data) +
    computeRentalsRevenue(booking, data) +
    computeTaxiRevenue(booking, data) +
    computeDiningForBooking(booking, data.diningEvents, data.bookingParticipants) +
    computeActivityRevenueForBooking(booking, data) +
    computeCenterAccessRevenue(booking) +
    computeExtrasRevenue(booking, data)
  )
}

/** Total discounts applied to a booking */
export function computeBookingDiscounts(bookingId: string, payments: Payment[]): number {
  return payments
    .filter(p => p.booking_id === bookingId && p.is_discount)
    .reduce((sum, p) => sum + p.amount, 0)
}

/** Total actual money received for a booking (excludes discounts).
 *  Counts payments that are still flagged "to verify": they come from the amount
 *  the owner typed on the booking, so excluding them would overstate what the
 *  client still owes. Use computeBookingUnverifiedPaid to surface that share. */
export function computeBookingPaid(bookingId: string, payments: Payment[]): number {
  return payments
    .filter(p => p.booking_id === bookingId && !p.is_discount)
    .reduce((sum, p) => sum + p.amount, 0)
}

/** Share of the money received that has not been reconciled yet. */
export function computeBookingUnverifiedPaid(bookingId: string, payments: Payment[]): number {
  return payments
    .filter(p => p.booking_id === bookingId && !p.is_discount && !p.is_verified)
    .reduce((sum, p) => sum + p.amount, 0)
}

/** Payout rate €/h for a lesson — what the INSTRUCTOR earns, from their own
 *  Options → Instructors rates (may legitimately be 0 for the owners), or the
 *  per-lesson override when one was recorded. Never the client price. */
export function getInstructorRate(
  lesson: Lesson,
  instructor: Instructor,
  overrides: LessonRateOverride[]
): number {
  // An override is a decision taken on THIS lesson, so it outranks everything.
  const override = overrides.find(o => o.lesson_id === lesson.id)
  if (override) return override.rate
  // Then the rate frozen when the lesson was given. Without it, raising someone's
  // rate in October would raise what we owe them for July — payroll rewritten
  // backwards. Loose != so a pre-migration row (no column) falls through cleanly.
  if (lesson.instructor_rate != null) return lesson.instructor_rate
  return lesson.type === 'private' ? instructor.rate_private
    : lesson.type === 'group'     ? instructor.rate_group
    : instructor.rate_supervision
}

/** Pay rate to freeze on a lesson being created, from the instructor's current scale. */
export function currentInstructorRate(lesson: Pick<Lesson, 'type'>, instructor: Instructor): number {
  return lesson.type === 'private' ? instructor.rate_private
    : lesson.type === 'group'     ? instructor.rate_group
    : instructor.rate_supervision
}

/** Re-freeze the payout when a lesson changes hands — or changes type, which has
 *  its own scale. The snapshot belongs to whoever actually teaches the lesson.
 *
 *  Why this exists: the planning is built the day before, so lessons get
 *  reassigned (edited, or dragged into another instructor's column) long after
 *  they were created. Carrying the original instructor's rate over would pay the
 *  new one on someone else's scale — silently, and in both directions: an owner
 *  at 0 €/h inheriting 18 €/h invents a cost, and a paid instructor inheriting
 *  0 €/h erases a real debt towards them.
 *
 *  Anything else leaves the lesson untouched, snapshot included — that is the
 *  whole point of freezing it (raising someone's rate in October must not
 *  rewrite what July owed them). */
export function reFreezeInstructorRate(
  updated: Lesson,
  previous: Pick<Lesson, 'instructor_id' | 'type'>,
  instructors: Instructor[]
): Lesson {
  if (updated.instructor_id === previous.instructor_id && updated.type === previous.type) return updated
  const instr = instructors.find(i => i.id === updated.instructor_id)
  // Unknown instructor → null, "nobody said", not 0 "this is free": the same
  // distinction getConfiguredRate makes, so the figure shows up as unresolved
  // instead of quietly costing nothing.
  return { ...updated, instructor_rate: instr ? currentInstructorRate(updated, instr) : null }
}

/** Total earned by an instructor (lessons × payout rates, after overrides).
 *  Flat per hour: a group lesson pays the same whatever the number of students
 *  (the centre keeps the difference — the client is billed per head).
 *  Includes ALL lessons regardless of booking_id — day activities and
 *  scheduled trips (no booking) are center revenue, not booking-specific. */
export function computeInstructorEarned(
  instructorId: string,
  data: SharedAccountingData
): number {
  const instr = data.instructors.find(i => i.id === instructorId)
  if (!instr) return 0
  return data.lessons
    .filter(l => l.instructor_id === instructorId)
    .reduce((sum, l) => sum + getInstructorRate(l, instr, data.lessonRateOverrides) * l.duration_hours, 0)
}

/** Total debts owed by an instructor to the centre */
export function computeInstructorDebts(instructorId: string, data: SharedAccountingData): number {
  return data.instructorDebts
    .filter(d => d.instructor_id === instructorId)
    .reduce((sum, d) => sum + d.amount, 0)
}

/** Total payments already made to an instructor */
export function computeInstructorPaid(instructorId: string, data: SharedAccountingData): number {
  return data.instructorPayments
    .filter(p => p.instructor_id === instructorId)
    .reduce((sum, p) => sum + p.amount, 0)
}

/** Balance owed to an instructor: earned − debts − dining charges − already paid */
export function computeInstructorBalance(instructorId: string, data: SharedAccountingData): number {
  return (
    computeInstructorEarned(instructorId, data) -
    computeInstructorDebts(instructorId, data) -
    computeInstructorDiningCharges(instructorId, data.diningEvents) -
    computeInstructorPaid(instructorId, data)
  )
}

/** Revenue from dining events (price_per_person × attendees, with individual overrides).
 *  A free event bills nothing by default, but an attendee carrying an explicit
 *  price_override is still charged — that is the whole point of the override. */
export function computeDiningRevenue(events: DiningEvent[]): number {
  return events.reduce((total, ev) => {
    const attendees = ev.attendees ?? []
    return total + attendees
      .filter(a => a.is_attending)
      .reduce((s, a) => s + (a.price_override ?? ev.price_per_person), 0)
  }, 0)
}

/** Dining charges attributable to a booking (matches client/participant attendees).
 *  NOTE: attendee.person_id is matched against BookingParticipant.id with no FK constraint.
 *  If a participant is deleted, their dining charges become orphaned. */
export function computeDiningForBooking(booking: Booking, diningEvents: DiningEvent[], bookingParticipants: BookingParticipant[]): number {
  const bParts = bookingParticipants.filter(p => p.booking_id === booking.id)
  const hasParticipants = bParts.length > 0
  const matchIds = new Set(
    hasParticipants
      ? bParts.map(p => p.id)
      : [booking.client_id]
  )
  return diningEvents.reduce((total, ev) => {
    return total + (ev.attendees ?? [])
      .filter(a => a.is_attending && a.person_type === 'participant' && matchIds.has(a.person_id))
      .reduce((s, a) => s + (a.price_override ?? ev.price_per_person), 0)
  }, 0)
}

/** Dining charges attributable to an instructor (deducted from their payroll) */
export function computeInstructorDiningCharges(instructorId: string, diningEvents: DiningEvent[]): number {
  return diningEvents.reduce((total, ev) => {
    return total + (ev.attendees ?? [])
      .filter(a => a.is_attending && a.person_type === 'instructor' && a.person_id === instructorId)
      .reduce((s, a) => s + (a.price_override ?? ev.price_per_person), 0)
  }, 0)
}

/** Season-wide totals shown on the accounting dashboard. */
export interface SeasonTotals {
  accomRev: number
  lessonsRev: number
  rentalsRev: number
  taxiRevGross: number       // client fares + agency transfers (at the agency's price, net of its commission)
  taxiCosts: number
  taxiMargin: number
  taxiAgencyGross: number    // the agency-billed transfers inside taxiRevGross, before the agency's commission
  taxiAgencyNet: number      // …and after it: moved here from agencyRev so each ride sits beside its own cost
  activitiesRev: number
  eventsRev: number
  centerAccessRev: number
  partnerHotelRev: number    // our commission on Maputo stop-overs, MZN → EUR at the current rate (approximate)
  extrasRev: number          // hand-typed extras filed as `other` (the other categories sit in accom/rentals/events)
  agencyGross: number        // billed to partner agencies, before their commission
  agencyCommission: number   // what they retain
  agencyRev: number          // what reaches us, transfers excluded (they sit in the taxi margin) — the part counted in totalRevenue
  agencyOutstanding: number  // net billed to agencies and not yet paid
  totalRevenue: number
  billedNet: number          // owed BY CLIENTS (agency-billed rows excluded)
  totalPaid: number
  unverifiedPaid: number
  totalDue: number           // still owed by clients; agencies are agencyOutstanding
  instructorCosts: number
  activityCosts: number
  houseRentalCosts: number
  bungalowCosts: number
  externalStayCosts: number   // what we pay places we don't own (external_billing)
  totalExpenses: number
  palmeirasNet: number
  netResult: number
}

/** Every headline figure of the accounting dashboard, in one pure function.
 *
 *  Conventions that are easy to get wrong, so they live here rather than in a
 *  component:
 *  - Cancelled bookings are excluded from revenue, and so are the taxi trips and
 *    activities attached to them. Standalone ones (no booking) are kept.
 *  - The taxi figure is the centre MARGIN, not the gross: billed minus driver pay
 *    minus manager commission. Taxi costs are therefore never subtracted again in
 *    the net result. Margins are rounded per trip so the total equals the sum of
 *    the lines shown elsewhere.
 *  - Instructor cost covers ALL lessons, including any attached to a cancelled
 *    booking: the instructor taught, so the centre owes them. That asymmetry is
 *    deliberate — such a booking is a real loss, and the result should show it.
 *  - Dining revenue covers every event, including instructor meals, which are
 *    deducted from their payroll separately.
 */
export function computeSeasonTotals(data: SharedAccountingData): SeasonTotals {
  const activeBookings = data.bookings.filter(b => b.status !== 'cancelled')
  const activeIds = new Set(activeBookings.map(b => b.id))

  // Extras land in the bucket of their category (a night → accommodation, a
  // drink → events, a broken fin → rentals); only `other` gets a line of its own.
  const extras = (category: BookingChargeCategory) =>
    activeBookings.reduce((s, b) => s + computeExtrasRevenue(b, data, category), 0)

  const accomRev        = activeBookings.reduce((s, b) => s + computeAccommodationRevenue(b, data), 0)
    + extras('accommodation')
  const lessonsRev      = activeBookings.reduce((s, b) => s + computeLessonsRevenue(b, data), 0)
  const rentalsRev      = activeBookings.reduce((s, b) => s + computeRentalsRevenue(b, data), 0)
    + extras('equipment')
  const centerAccessRev = activeBookings.reduce((s, b) => s + computeCenterAccessRevenue(b), 0)
  const extrasRev       = extras('other')

  const activeTrips  = data.taxiTrips.filter(t => t.booking_id === null || activeIds.has(t.booking_id))
  // A client-billed trip brings its fare. An agency-billed one is invoiced on its
  // own line at the agency's catalogue price, NOT price_eur — counting price_eur
  // would bill the same ride twice. What it brings is that line, net of the
  // agency's commission: counted HERE, next to the driver it pays for, so the
  // taxi margin is the margin of every ride (it read -699 € while the rides'
  // revenue sat in the Agencies line — gui, 2026-12-09). The same euro is then
  // taken out of agencyRev, so totalRevenue does not move. The COST stays on every
  // active trip: the driver is paid either way.
  // On a dataset with no agency line this is identical to the previous formula.
  const cancelledIds = new Set(data.bookings.filter(b => b.status === 'cancelled').map(b => b.id))
  const lineById     = new Map(data.agencyBillingLines.map(l => [l.id, l]))
  const agencyTripLines = new Set<string>()   // one line, however many trips point at it
  for (const t of activeTrips) {
    const l = isAgencyBilled(t) ? lineById.get(t.agency_billing_line_id as string) : undefined
    // same rule as computeAgencyTotals, or the euro would leave agencyRev without landing here
    if (l && !cancelledIds.has(l.booking_id)) agencyTripLines.add(l.id)
  }
  let taxiAgencyGross = 0, taxiAgencyNet = 0
  for (const id of agencyTripLines) {
    const l = lineById.get(id)!
    taxiAgencyGross += l.price
    taxiAgencyNet   += l.price - agencyCommission(l, data.agencies)
  }
  const taxiRevGross = activeTrips.filter(t => !isAgencyBilled(t)).reduce((s, t) => s + t.price_eur, 0) + taxiAgencyNet
  const taxiCosts   = activeTrips.reduce((s, t) => s + (t.price_eur - computeTaxiMarginEur(t, rateOn(data.eurMznRates, t.date, data.eurMznRate))), 0)
  const taxiMargin   = taxiRevGross - taxiCosts

  // we_pay_provider → the client pays us; provider_pays_us → the provider reverses their cut
  const activeActs    = data.activityBookings.filter(a => a.booking_id === null || activeIds.has(a.booking_id))
  const activitiesRev = activeActs.reduce((s, a) => s + (a.payment_flow === 'we_pay_provider' ? a.price_client : a.price_provider), 0)
  const activityCosts = activeActs.reduce((s, a) => s + (a.payment_flow === 'we_pay_provider' ? a.price_provider : 0), 0)

  const eventsRev    = computeDiningRevenue(data.diningEvents) + extras('food')

  // Partner hotels (Maputo): only our commission is ours — the room price goes
  // to the hotel whoever collects it. Counted as soon as the stay exists, like
  // every other line here (a booking is revenue before it is paid).
  const activeHotelStays = (data.partnerHotelStays ?? []).filter(s => s.booking_id === null || activeIds.has(s.booking_id))
  const partnerHotelRev  = commissionEur(activeHotelStays, data.eurMznRate, data.eurMznRates)

  // Partner agencies. The revenue every other line above just gave up (lessons,
  // rentals, transfers and rooms carrying an agency_billing_line_id) comes back
  // here at the agency's own catalogue price, NET of the commission it retains —
  // the same convention as taxi, where the centre only books what it keeps.
  const agency = computeAgencyTotals(data)

  // agency.net minus the transfers already counted in taxiMargin
  const agencyRev = agency.net - taxiAgencyNet

  const totalRevenue = accomRev + lessonsRev + rentalsRev + taxiMargin + eventsRev + activitiesRev + centerAccessRev + agencyRev
    + partnerHotelRev + extrasRev

  const billedNet = activeBookings.reduce(
    (s, b) => s + computeBookingTotal(b, data) - computeBookingDiscounts(b.id, data.payments), 0)
  const totalPaid = activeBookings.reduce((s, b) => s + computeBookingPaid(b.id, data.payments), 0)
  const unverifiedPaid = activeBookings.reduce((s, b) => s + computeBookingUnverifiedPaid(b.id, data.payments), 0)
  const totalDue  = billedNet - totalPaid

  const instructorCosts  = data.instructors.reduce((s, i) => s + computeInstructorEarned(i.id, data), 0)
  const houseRentalCosts = data.houseRentals.reduce((s, r) => s + r.total_cost, 0)
  const totalExpenses    = data.expenses.reduce((s, e) => s + e.amount, 0)

  // Bungalows are sub-let: their sell price is already inside accomRev, only the
  // nightly cost paid to the owner is subtracted here.
  const bungalows = data.accommodations.filter(a => a.type === 'bungalow')
  const bungalowRoomIds = new Set(
    data.rooms.filter(r => bungalows.some(b => b.id === r.accommodation_id)).map(r => r.id)
  )
  const bungalowCosts = data.bookingRooms.reduce((sum, br) => {
    if (!bungalowRoomIds.has(br.room_id)) return sum
    const bk = data.bookings.find(b => b.id === br.booking_id)
    if (!bk || bk.status === 'cancelled') return sum
    // Paid to the owner directly: not in accomRev, and nothing owed to them.
    if (isRoomPaidToOwner(br.booking_id, br.room_id, data)) return sum
    const room = data.rooms.find(r => r.id === br.room_id)
    const acc  = bungalows.find(b => b.id === room?.accommodation_id)
    return sum + bungalowCostPerNight(acc, bk.check_in, data.eurMznRates, data.eurMznRate) * countNights(bk.check_in, bk.check_out)
  }, 0)

  // Same shape as bungalows, and for the same reason: what the guest pays for an
  // external stay is already inside accomRev, so only what we pay the place is
  // subtracted here. Without this the whole purchase price would be counted as
  // margin — the leak the 2026-08-11 migration closed on the *reading* side.
  const externalStayCosts = data.externalAccommodationBkgs.reduce((sum, e) => {
    const bk = data.bookings.find(b => b.id === e.booking_id)
    if (!bk || bk.status === 'cancelled') return sum
    return sum + e.total_cost
  }, 0)

  // Commission on bungalows paid to the Palmeiras: computed per stay unless the
  // month's actual figure was entered (monthlyCommission — same rule as the statement).
  const palmeirasNet =
    Object.values(monthlyCommission(buildBungalowRows(data), data.palmeirasReversals)).reduce((s, c) => s + c.net, 0)
    + data.palmeirasEntries.filter(e => e.type === 'income').reduce((s, e) => s + e.amount, 0)
    - data.palmeirasRents.reduce((s, r) => s + r.amount, 0)
    - data.palmeirasEntries.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0)

  const netResult = totalRevenue + palmeirasNet
    - instructorCosts - houseRentalCosts - bungalowCosts - externalStayCosts
    - activityCosts - totalExpenses

  return {
    accomRev, lessonsRev, rentalsRev, taxiRevGross, taxiCosts, taxiMargin, taxiAgencyGross, taxiAgencyNet,
    activitiesRev, eventsRev, centerAccessRev, partnerHotelRev, extrasRev,
    agencyGross: agency.gross, agencyCommission: agency.commission,
    agencyRev, agencyOutstanding: agency.outstanding,
    totalRevenue,
    billedNet, totalPaid, unverifiedPaid, totalDue,
    instructorCosts, activityCosts, houseRentalCosts, bungalowCosts, externalStayCosts,
    totalExpenses, palmeirasNet, netResult,
  }
}

/** The activity behind the money: how much was actually sold, in units.
 *
 *  The question these answer (gui, 2026-10-11): "how many people did we manage
 *  to bring to Mozambique, and how many nights did we fill?" — NOT "what did we
 *  cash in ourselves". So a night sent by a partner agency, or paid straight to
 *  the bungalow owner, counts like any other: the people came.
 *
 *  Perimeter: cancelled bookings out, and walk-ins (day visitors) out of every
 *  counter but the transfers — they are locals passing by, nobody we brought,
 *  and their booking only has a "night" because the dates constraint needs one.
 *
 *  `roomNights` = one per ROOM per night, whoever sleeps in it: a couple in one
 *  room for 7 nights is 7, two rooms (a whole house) is 14. External stays are
 *  in Bilene too (San Martinho…): they carry no rooms, only dates, so each one
 *  counts 1 per night of its own dates. A stay with neither a room nor an
 *  external stay weighs 0 and lands in `bookingsWithoutRoom`, so the screen can
 *  say so instead of quietly under-reporting.
 *
 *  `guestArrangedNights` = nights of guests who sleep somewhere of their own
 *  ("Own accommodation", gui 2026-11-22): they came, but we sold no night, so
 *  they stay out of `roomNights` and are shown apart.
 *
 *  `maputoNights` = the partner-hotel stop-overs, counted apart with the same
 *  rule (rooms x nights) — they are nights we sold, not nights at the centre.
 *
 *  `guests` is read off `booking_participants`, the source of truth for who
 *  travels; a booking nobody is listed on lands in `bookingsWithoutGuestList`.
 */
export interface VolumeTotals {
  bookings: number                  // active stays (cancelled and walk-ins excluded)
  guests: number                    // named participants of those stays
  roomNights: number                // rooms x nights at Bilene (own rooms + external stays + `accommodation` extras)
  guestArrangedNights: number       // nights in "Own accommodation" (accommodations.guest_arranged): NOT sold, counted apart
  maputoNights: number              // rooms x nights in the partner hotels
  taxiTransfers: number             // active trips, standalone ones included
  bookingsWithoutGuestList: number  // active stays with nobody listed on them
  bookingsWithoutRoom: number       // active stays with nights but nowhere to sleep on file
}

export function computeVolumeTotals(data: SharedAccountingData): VolumeTotals {
  const activeBookings = data.bookings.filter(b => b.status !== 'cancelled')
  const activeIds = new Set(activeBookings.map(b => b.id))
  const stays = activeBookings.filter(b => !isDayVisitor(b))
  const stayIds = new Set(stays.map(b => b.id))

  // A blank first name is an empty row left behind by a form, not a person —
  // BookingsPage counts its `4G` badge the same way.
  const named = data.bookingParticipants.filter(
    p => p.first_name.trim() !== '' && stayIds.has(p.booking_id)
  )
  const withGuests = new Set(named.map(p => p.booking_id))

  const accById = new Map(data.accommodations.map(a => [a.id, a]))
  const accOfRoom = (roomId: string) => {
    const room = data.rooms.find(r => r.id === roomId)
    return room ? accById.get(room.accommodation_id) : undefined
  }
  const externals = data.externalAccommodationBkgs.filter(e => stayIds.has(e.booking_id))
  const withExternal = new Set(externals.map(e => e.booking_id))
  const stayKey = (bookingId: string, accId: string) => `${bookingId}|${accId}`
  const externalAt = new Set(externals.map(e => stayKey(e.booking_id, e.accommodation_id)))

  // Rooms, sorted three ways:
  //  - an own room (house, bungalow) counts 1 per night of the booking;
  //  - a spot in an externally-billed place (San Martinho) is only a planning
  //    row: when a stay is entered there, the STAY carries the nights — counting
  //    the spot too counted every San Martinho night twice (until 2026-11-22).
  //    With no stay entered (#026), the place counts once per night of the
  //    booking, however many spots were taken — as a stay would;
  //  - a guest-arranged place ("Own accommodation") is not a night we sold: it
  //    goes to its own counter, on the same rules.
  const roomsOf = new Map<string, number>()      // any room at all: "has somewhere to sleep"
  const ownRoomsOf = new Map<string, number>()
  const unpricedPlaces = new Set<string>()       // booking|acc, externally billed, no stay entered
  for (const br of data.bookingRooms) {
    if (!stayIds.has(br.booking_id)) continue
    roomsOf.set(br.booking_id, (roomsOf.get(br.booking_id) ?? 0) + 1)
    const acc = accOfRoom(br.room_id)
    if (acc && (acc.external_billing || acc.guest_arranged)) {
      const key = stayKey(br.booking_id, acc.id)
      if (!externalAt.has(key)) unpricedPlaces.add(key)
    } else {
      ownRoomsOf.set(br.booking_id, (ownRoomsOf.get(br.booking_id) ?? 0) + 1)
    }
  }
  const stayById = new Map(stays.map(b => [b.id, b]))
  let externalNights = 0
  let guestArrangedNights = 0
  for (const e of externals) {
    const n = countNights(e.check_in, e.check_out)
    if (accById.get(e.accommodation_id)?.guest_arranged) guestArrangedNights += n
    else externalNights += n
  }
  for (const key of unpricedPlaces) {
    const [bookingId, accId] = key.split('|')
    const b = stayById.get(bookingId)
    const n = b ? countNights(b.check_in, b.check_out) : 0
    if (accById.get(accId)?.guest_arranged) guestArrangedNights += n
    else externalNights += n
  }

  // Own rooms follow the booking's dates (as the accommodation revenue does);
  // an external stay follows its own.
  const ownNights = stays.reduce(
    (s, b) => s + (ownRoomsOf.get(b.id) ?? 0) * countNights(b.check_in, b.check_out), 0)

  // An `accommodation` extra is nights typed by hand ("1 night – House 4"): its
  // quantity counts as is. Walk-ins included — unlike their placeholder dates,
  // a night someone typed in was really slept.
  const nightExtras = (data.bookingCharges ?? [])
    .filter(c => c.category === 'accommodation' && activeIds.has(c.booking_id))
  const extraNights = nightExtras.reduce((s, c) => s + c.quantity, 0)
  const withNightExtra = new Set(nightExtras.map(c => c.booking_id))

  // Same rows as the commission in computeSeasonTotals: a stop-over with no
  // booking counts, one hanging off a cancelled booking does not.
  const maputoNights = (data.partnerHotelStays ?? [])
    .filter(h => h.booking_id === null || activeIds.has(h.booking_id))
    .reduce((s, h) => s + Math.max(1, (h.rooms ?? []).length) * countNights(h.check_in, h.check_out), 0)

  return {
    bookings: stays.length,
    guests: named.length,
    roomNights: ownNights + externalNights + extraNights,
    guestArrangedNights,
    maputoNights,
    taxiTransfers: data.taxiTrips.filter(
      t => t.booking_id === null || activeIds.has(t.booking_id)).length,
    bookingsWithoutGuestList: stays.filter(b => !withGuests.has(b.id)).length,
    bookingsWithoutRoom: stays.filter(b =>
      countNights(b.check_in, b.check_out) > 0 && !roomsOf.has(b.id) && !withExternal.has(b.id)
      && !withNightExtra.has(b.id)).length,
  }
}

/** Format euros */
export function fmtEur(amount: number): string {
  // `|| 0` turns -0 (a sum of nothing, or -0.4 rounded) into 0: callers that
  // prefix a sign printed "+-0 €" from it.
  return `${(Math.round(amount) || 0).toLocaleString('fr-FR')} €`
}

/** Format YYYY-MM to "Feb 2026" */
export function fmtMonth(yyyymm: string): string {
  const [y, m] = yyyymm.split('-')
  const date = new Date(parseInt(y), parseInt(m) - 1, 1)
  return date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
}

/** Suggest deposit amount: 30% of total, min 120€ */
export function suggestDeposit(total: number): number {
  return Math.max(120, Math.round(total * 0.3))
}

// ── The agency invoice as a document (2026-08-19) ────────────────────────────
//
// Shaped after the real template Fun & Fly expects
// (`temp/Factu BKC 2025 FFLY ….xlsx`, chez gui — `temp/` n'est plus
// dans le dépôt, il porte des données clients). Kept pure and here rather than
// in the printer so the labels and the arithmetic are tested: this is the piece
// that goes out to a partner with money on it.

/** One printed line: what the agency reads, and what it pays for it. */
export interface AgencyInvoiceDocLine {
  label: string
  amount: number
}

export interface AgencyInvoiceDoc {
  invoice: AgencyInvoice
  agencyName: string
  bookingNumber: number | null
  guestName: string            // the booking's client — names the invoice ("Famille …")
  lines: AgencyInvoiceDocLine[]
  gross: number                // TOTAL TTC on the template
  commissionPercent: number
  commission: number           // "dont commission 20%"
  net: number                  // "Total à payer"
}

/** French label in the exact form Fun & Fly uses on its own invoices (gui,
 *  2026-08-19: "plutôt format F&Fly"), resolved in this order:
 *  1. a transfer attached to the line names itself with its direction and date —
 *     "Transferts aller Maputo - Bilene le 18/10/2025", the template's wording;
 *  2. otherwise the line's own note, which exists for exactly this ("what the
 *     agency's invoice calls this line");
 *  3. otherwise the rate-card label.
 *  Never a label invented from a price or an hour count. */
export function agencyInvoiceLineLabel(
  line: AgencyBillingLine,
  data: Pick<SharedAccountingData, 'taxiTrips' | 'agencyRateItems'>
): string {
  const trip = data.taxiTrips.find(t => t.agency_billing_line_id === line.id)
  if (trip) {
    const [y, m, d] = trip.date.split('-')
    const when = `${d}/${m}/${y}`
    if (trip.type === 'aero-to-center') return `Transferts aller Maputo - Bilene le ${when}`
    if (trip.type === 'center-to-aero') return `Transferts retour Bilene - Maputo le ${when}`
    return `Transfert le ${when}`
  }
  const note = line.notes?.trim()
  if (note) return note
  return data.agencyRateItems.find(r => r.id === line.agency_rate_item_id)?.label ?? 'Prestation'
}

/** Printed order of an invoice's lines. The table is read without ORDER BY, so the
 *  rows came back in physical order — which moves on every UPDATE: #053's invoice
 *  (2026-12-11) printed the return transfer first and the outbound one last.
 *  Order: rate-card categories (lessons, transfers, rental & storage,
 *  accommodation, then anything unclassified), then the attached trip's date
 *  (outbound before return on the same day), then label, then id — never twice
 *  the same paper for the same lines. */
export function sortAgencyInvoiceLines(
  lines: AgencyBillingLine[],
  data: Pick<SharedAccountingData, 'taxiTrips' | 'agencyRateItems'>
): AgencyBillingLine[] {
  const keyOf = (l: AgencyBillingLine) => {
    const trip = data.taxiTrips.find(t => t.agency_billing_line_id === l.id)
    const category = trip
      ? 'transfer'
      : data.agencyRateItems.find(r => r.id === l.agency_rate_item_id)?.category
    const idx = AGENCY_RATE_CATEGORIES.findIndex(c => c.key === category)
    return {
      rank: idx === -1 ? AGENCY_RATE_CATEGORIES.length : idx,
      date: trip?.date ?? '',
      way: trip?.type === 'center-to-aero' ? 1 : 0,
      label: agencyInvoiceLineLabel(l, data),
    }
  }
  return lines
    .map(l => ({ l, k: keyOf(l) }))
    .sort((a, b) =>
      a.k.rank - b.k.rank
      || a.k.date.localeCompare(b.k.date)
      || a.k.way - b.k.way
      || a.k.label.localeCompare(b.k.label, 'fr', { numeric: true })
      || a.l.id.localeCompare(b.l.id))
    .map(x => x.l)
}

/** Everything the printed invoice needs. Returns null when the invoice has no
 *  lines yet — there is nothing to send, and printing an empty invoice to a
 *  partner is worse than printing none. */
export function buildAgencyInvoiceDoc(
  invoiceId: string,
  data: SharedAccountingData
): AgencyInvoiceDoc | null {
  const invoice = data.agencyInvoices.find(i => i.id === invoiceId)
  if (!invoice) return null

  const lines = sortAgencyInvoiceLines(
    data.agencyBillingLines.filter(l => l.agency_invoice_id === invoiceId), data)
  if (lines.length === 0) return null

  const agency  = data.agencies.find(a => a.id === invoice.agency_id)
  const booking = data.bookings.find(b => b.id === invoice.booking_id)
  const client  = data.clients.find(c => c.id === booking?.client_id)

  // Commission from the same helper the KPIs and the CashFlow use — the invoice
  // must not be the one screen that computes it its own way.
  let gross = 0, commission = 0
  const docLines = lines.map(l => {
    gross += l.price
    commission += agencyCommission(l, data.agencies)
    return { label: agencyInvoiceLineLabel(l, data), amount: l.price }
  })

  return {
    invoice,
    agencyName: agency?.name ?? '(agence inconnue)',
    bookingNumber: booking?.booking_number ?? null,
    guestName: client ? `${client.first_name} ${client.last_name ?? ''}`.trim() : '—',
    lines: docLines,
    gross,
    commissionPercent: agency?.commission_percent ?? 0,
    commission,
    net: gross - commission,
  }
}

/** Our invoice number: the issue date as YYYYMMDD, the format gui's template uses
 *  ("20251029"). Several invoices the same day get -2, -3… (gui: "pas grave on
 *  incrémente") rather than silently colliding — `invoice_number` is UNIQUE in the
 *  database, so a collision would be a failed insert, not a cosmetic problem. */
export function nextInvoiceNumber(issuedOn: string, existing: string[]): string {
  const base = issuedOn.replace(/-/g, '')
  const taken = new Set(existing)
  if (!taken.has(base)) return base
  for (let n = 2; n <= 99; n++) {
    const candidate = `${base}-${n}`
    if (!taken.has(candidate)) return candidate
  }
  // 99 invoices in one day is not a real scenario; still, never return a number
  // that is already taken — the insert would fail and gui would lose the click.
  return `${base}-${Date.now()}`
}

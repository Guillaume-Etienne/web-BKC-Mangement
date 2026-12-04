import type { SharedAccountingData } from './types'
import type { Booking, PalmeirasRent, PalmeirasReversal, PalmeirasEntry, PalmeirasSettlement, PalmeirasSettlementItem } from '../../types/database'
import { stayStatus, type StayStatus } from '../../utils/palmeirasStayStatus'
import { todayISO } from '../../utils/dates'
import { countNights, isRoomPaidToOwner, computeBookingTotal, computeBookingDiscounts, computeBookingPaid } from './utils'
import { bungalowCostPerNight, rateOn } from '../../utils/exchangeRates'
import { PALMEIRAS_COMMISSION_PCT, stayInternal, stayLineKey, withMznAmounts, type StatementInput, type StatementStay, type StayInternals } from '../../utils/palmeirasStatement'

/** One bungalow stay, with the margin the centre makes by sub-letting it. */
export interface BungalowRow {
  bungalow: string
  bookingRef: string
  checkIn: string
  checkOut: string
  nights: number
  costRate: number   // €/night paid to the owner
  sellRate: number   // €/night billed to the client (booking snapshot)
  margin: number     // (sell − cost) × nights
  /** The guest paid Palmeiras directly: cost and margin are 0 — our commission
   *  on paidRate × nights is entered by hand as a Reversal. */
  paidToOwner: boolean
  /** Paid directly: €/night the guest paid the Palmeiras — their MZN price at
   *  the rate of the arrival when it is known (2026-11-08), else sellRate. */
  paidRate?: number
  month: string      // YYYY-MM, the booking check-in month
  bookingNumber: number
  /** Where the stay stands with the Palmeiras (palmeirasStayStatus). */
  status: StayStatus
}

export interface PalmeirasTotals {
  rent: number
  reversals: number
  grossReversals: number
  bungalowMargin: number
  bungalowCount: number
  freeIncome: number
  freeExpenses: number
  net: number
}

/** Every bungalow stay, derived from the bookings assigned to bungalow rooms.
 *  Cancelled bookings are skipped. The sell rate comes from the booking price
 *  snapshot (0 if none was taken), the cost from the accommodation record. */
export function buildBungalowRows(data: SharedAccountingData): BungalowRow[] {
  const bungalows = data.accommodations.filter(a => a.type === 'bungalow')
  const bungalowRoomIds = new Set(
    data.rooms.filter(r => bungalows.some(b => b.id === r.accommodation_id)).map(r => r.id)
  )

  const rows: BungalowRow[] = []
  for (const br of data.bookingRooms) {
    if (!bungalowRoomIds.has(br.room_id)) continue
    const booking = data.bookings.find(b => b.id === br.booking_id)
    if (!booking || booking.status === 'cancelled') continue

    const room = data.rooms.find(r => r.id === br.room_id)
    const acc  = bungalows.find(b => b.id === room?.accommodation_id)
    const sellRate = data.bookingRoomPrices
      .find(p => p.booking_id === br.booking_id && p.room_id === br.room_id)?.price_per_night ?? 0
    const paidToOwner = isRoomPaidToOwner(br.booking_id, br.room_id, data)
    const costRate = paidToOwner ? 0 : bungalowCostPerNight(acc, booking.check_in, data.eurMznRates, data.eurMznRate)
    const nights = countNights(booking.check_in, booking.check_out)
    const client = data.clients.find(c => c.id === booking.client_id)
    const rate = rateOn(data.eurMznRates, booking.check_in, data.eurMznRate)
    const price = Number(acc?.palmeiras_price_mzn ?? 0)
    const paidRate = paidToOwner
      ? (price > 0 && rate > 0 ? Math.round(price / rate * 100) / 100 : sellRate)
      : undefined

    rows.push({
      bungalow:   acc?.name ?? '?',
      bookingRef: client ? `${client.first_name} ${client.last_name}` : `#${booking.booking_number}`,
      checkIn:    booking.check_in,
      checkOut:   booking.check_out,
      nights,
      costRate,
      sellRate,
      margin: paidToOwner ? 0 : (sellRate - costRate) * nights,
      paidToOwner,
      paidRate,
      month:  booking.check_in.slice(0, 7),
      bookingNumber: booking.booking_number,
      status: stayStatus({ paid_direct: paidToOwner, check_in: booking.check_in }),
    })
  }
  return rows
}

export interface MonthCommission {
  gross: number      // what guests paid the Palmeiras directly that month
  percent: number
  net: number        // what the Palmeiras owes us for it
  /** A palmeiras_reversals row gave the actual figure (exchange-rate gap). */
  actual: boolean
}

/** Our commission on the bungalows paid to the Palmeiras, month by month:
 *  PALMEIRAS_COMMISSION_PCT of each stay, unless the month's actual figure was
 *  entered as a reversal, which then wins. Same rule as the statement. */
export function monthlyCommission(
  rows: BungalowRow[],
  reversals: PalmeirasReversal[],
): Record<string, MonthCommission> {
  const out: Record<string, MonthCommission> = {}
  for (const b of rows.filter(r => r.paidToOwner)) {
    const c = (out[b.month] ??= { gross: 0, percent: PALMEIRAS_COMMISSION_PCT, net: 0, actual: false })
    const paid = b.paidRate ?? b.sellRate
    c.gross += paid * b.nights
    c.net   += Math.round(paid * b.nights * PALMEIRAS_COMMISSION_PCT) / 100
  }
  for (const r of reversals) {
    out[r.month] = { gross: r.gross_amount, percent: r.percent, net: r.net_amount, actual: true }
  }
  return out
}

const guestOf = (data: SharedAccountingData, bookingId: string | null) => {
  const booking = data.bookings.find(b => b.id === bookingId)
  const client  = data.clients.find(c => c.id === booking?.client_id)
  return { booking, guest: client ? `${client.first_name} ${client.last_name}`.trim() : '' }
}

/** Every bungalow stay in statement order, with the price we sold it at kept
 *  beside the stay — never inside it. */
function bungalowStays(data: SharedAccountingData): { stay: StatementStay; sell: number }[] {
  const bungalows = data.accommodations.filter(a => a.type === 'bungalow')
  const stays: { stay: StatementStay; sell: number }[] = []
  for (const br of data.bookingRooms) {
    const room = data.rooms.find(r => r.id === br.room_id)
    const acc  = bungalows.find(b => b.id === room?.accommodation_id)
    if (!acc) continue
    const { booking, guest } = guestOf(data, br.booking_id)
    if (!booking || booking.status === 'cancelled') continue
    const direct = isRoomPaidToOwner(br.booking_id, br.room_id, data)
    const price  = data.bookingRoomPrices
      .find(p => p.booking_id === br.booking_id && p.room_id === br.room_id)?.price_per_night ?? 0
    stays.push({
      sell: price,
      stay: {
        booking_number: booking.booking_number, guest,
        provisional: booking.status === 'provisional',
        bungalow: acc.name, check_in: booking.check_in, check_out: booking.check_out,
        paid_direct: direct,
        price_per_night: direct ? price : null,
        cost_per_night:  direct ? null : bungalowCostPerNight(acc, booking.check_in, data.eurMznRates, data.eurMznRate),
        palmeiras_price_mzn: acc.palmeiras_price_mzn ?? null,
        ref: stayRefId(br.booking_id, br.room_id),
      },
    })
  }
  return stays.sort((a, b) => a.stay.check_in.localeCompare(b.stay.check_in))
}

/** Admin only: price billed and margin of each stay we collected, by statement
 *  line key. Kept out of `statementInputFromData` on purpose: see StayInternal.
 *  The stays are read from that same input, so their euros (from the MZN price)
 *  are the statement's own. */
export function stayInternalsFromData(data: SharedAccountingData): StayInternals {
  const out: StayInternals = {}
  const stays = statementInputFromData(data, []).stays
  bungalowStays(data).forEach(({ sell }, i) => {
    const row = stayInternal(stays[i], sell)
    if (row) out[stayLineKey(i)] = row
  })
  return out
}

/** The admin side of the statement: the same shape `palmeiras_statement()`
 *  returns to the share page, built from the accounting data, so both screens
 *  run the very same buildStatement. */
export function statementInputFromData(
  data: SharedAccountingData,
  settlements: PalmeirasSettlement[],
  items: PalmeirasSettlementItem[] = [],
): StatementInput {
  // « X réglé le Y »: each line knows the date of the settlement that covers it.
  const settled = settledByRef(settlements, items)
  const on = (ref: string) => ({ ref, settled_on: settled.get(ref) ?? null })
  // The same euros from the meticals as the share page (withMznAmounts on both).
  return withMznAmounts({
    eur_mzn_rate: data.eurMznRate,
    eur_mzn_rates: data.eurMznRates.map(r => ({ valid_from: r.valid_from, rate: r.rate })),
    bungalows: data.accommodations.filter(a => a.type === 'bungalow').map(b => b.name),
    stays: bungalowStays(data).map(s => ({ ...s.stay, settled_on: settled.get(s.stay.ref!) ?? null })),
    rents: data.palmeirasRents.map(r => ({ month: r.month, amount: r.amount, amount_mzn: r.amount_mzn ?? null, ...on(`rent:${r.month}`) })),
    adjustments: data.palmeirasReversals.map(r => ({
      month: r.month, gross_amount: r.gross_amount, percent: r.percent, net_amount: r.net_amount,
      gross_amount_mzn: r.gross_amount_mzn ?? null, net_amount_mzn: r.net_amount_mzn ?? null,
      ...on(`adj:${r.month}`),
    })),
    entries: data.palmeirasEntries.map(e => ({ month: e.month, date: e.date ?? null, type: e.type, description: e.description, amount: e.amount, amount_mzn: e.amount_mzn ?? null, ...on(`entry:${e.id}`) })),
    card_payments: data.payments
      .filter(p => p.method === 'card_palmeiras' && !p.is_discount)
      .map(p => {
        const { booking, guest } = guestOf(data, p.booking_id)
        return { booking_number: booking?.booking_number ?? null, guest, date: p.date, amount: p.amount, amount_mzn: p.amount_mzn ?? null, ...on(`card:${p.id}`) }
      }),
    settlements: settlements.map(s => ({ id: s.id, date: s.date, direction: s.direction, amount: s.amount, amount_mzn: s.amount_mzn ?? null, method: s.method, rent_month: s.rent_month ?? null,
      lines: items.filter(i => i.settlement_id === s.id).length })),
  })
}

/** What the Palmeiras relationship yields over a period.
 *
 *  ⚠️ This `net` INCLUDES the bungalow margin, because the question this tab
 *  answers is "what does the partnership bring in?". The dashboard's Palmeiras
 *  KPI deliberately EXCLUDES it and is therefore a smaller number: there, the
 *  bungalow sell price already sits inside accommodation revenue and the cost is
 *  subtracted on its own line, so counting the margin again would double it.
 *  The two figures are both right for their own scope — do not "align" them.
 */
export function computePalmeirasTotals(
  rents: PalmeirasRent[],
  reversals: PalmeirasReversal[],
  entries: PalmeirasEntry[],
  bungalowRows: BungalowRow[],
): PalmeirasTotals {
  const rent           = rents.reduce((s, r) => s + r.amount, 0)
  const commission     = Object.values(monthlyCommission(bungalowRows, reversals))
  const reversalsNet   = commission.reduce((s, c) => s + c.net, 0)
  const grossReversals = commission.reduce((s, c) => s + c.gross, 0)
  const bungalowMargin = bungalowRows.reduce((s, b) => s + b.margin, 0)
  const freeIncome     = entries.filter(e => e.type === 'income').reduce((s, e) => s + e.amount, 0)
  const freeExpenses   = entries.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0)

  return {
    rent,
    reversals: reversalsNet,
    grossReversals,
    bungalowMargin,
    bungalowCount: bungalowRows.length,
    freeIncome,
    freeExpenses,
    net: reversalsNet + bungalowMargin + freeIncome - rent - freeExpenses,
  }
}

/** Admin: where one bungalow stay stands with the Palmeiras — the colour every
 *  BKC screen shows for it (palmeirasStayStatus). `settled_on` comes with the
 *  settlements tied to lines (« X réglé le Y »); until one covers it, it is open. */
export function bungalowStayStatus(
  data: Pick<SharedAccountingData, 'bookingRoomPrices'>,
  booking: { id: string; check_in: string },
  roomId: string,
  today: string = todayISO(),
  settledOn: string | null = null,
): StayStatus {
  return stayStatus({ paid_direct: isRoomPaidToOwner(booking.id, roomId, data), check_in: booking.check_in, settled_on: settledOn }, today)
}

/** Admin only (💶): a stay begun whose guest has not fully paid BKC. Not the
 *  Palmeiras' business — BKC owes them their share all the same. */
export function guestUnpaid(booking: Booking, data: SharedAccountingData, today: string = todayISO()): boolean {
  if (booking.check_in > today) return false
  const due = computeBookingTotal(booking, data) - computeBookingDiscounts(booking.id, data.payments) - computeBookingPaid(booking.id, data.payments)
  return due > 0.5
}

/** The stable id of a bungalow stay line — what a settlement ticks. */
export const stayRefId = (bookingId: string, roomId: string) => `stay:${bookingId}:${roomId}`

/** line_ref → date of the settlement that covers it. */
export function settledByRef(settlements: Pick<PalmeirasSettlement, 'id' | 'date'>[], items: Pick<PalmeirasSettlementItem, 'settlement_id' | 'line_ref'>[]): Map<string, string> {
  const dateOf = new Map(settlements.map(s => [s.id, s.date]))
  const out = new Map<string, string>()
  for (const i of items) {
    const d = dateOf.get(i.settlement_id)
    if (d) out.set(i.line_ref, d)
  }
  return out
}

// Accounting → « To check » (2026-12-15): everything money-related that waits
// for one of us, one list per kind, each behind a checkbox (gui: « des cases à
// cocher pour choisir quoi faire apparaître »). Pure functions, no React: the
// tab's counter and the screen read the same lists, and they are unit-tested.
//
// Before this, the tab only listed payments not yet marked verified — so a
// stay that ended with NO payment at all (#078, 2026-12-09) never showed up:
// there was nothing to verify. The lists below look at what is owed instead.
//
// Every list ignores cancelled bookings, and none is cut to a season: what is
// still open stays visible until it is dealt with.
import type { Booking, Payment, AgencyInvoice } from '../../types/database'
import type { SharedAccountingData } from './types'
import {
  computeBookingTotal, computeBookingDiscounts, computeBookingPaid, buildAgencyInvoiceRows,
  getRoomNightlyRate, isAgencyBilled, isRoomAgencyBilled, isRoomPaidToOwner, resolveLessonRate,
} from './utils'
import { isDayVisitor } from '../../utils/dayVisitor'
import { addDaysISO, fmtDate } from '../../utils/dates'

export type ToCheckKind =
  | 'unverified'        // a payment recorded, not yet checked against the cash or the bank
  | 'review'            // an old payment marked verified automatically: look at it once
  | 'left_owing'        // the guest has left (or leaves today) and still owes us
  | 'agency_uninvoiced' // owed by a partner agency, on no invoice yet
  | 'agency_unpaid'     // an agency invoice drawn up, not paid yet
  | 'soon_no_payment'   // here now or arriving within a week, nothing paid yet
  | 'no_price'          // a room, lesson or rental nobody priced: the bill is too low

/** In screen order. `label` is the checkbox, `hint` its tooltip. */
export const TO_CHECK_KINDS: { kind: ToCheckKind; label: string; hint: string }[] = [
  { kind: 'unverified',        label: 'Payments to verify',
    hint: 'Recorded but not yet checked against the cash or the bank account' },
  { kind: 'review',            label: 'Old payments to look at once',
    hint: 'Recorded before 15/12/2026 and marked verified automatically: nobody really checked them' },
  { kind: 'left_owing',        label: 'Left without paying everything',
    hint: 'The stay or the walk-in is over (or ends today) and a balance is still due' },
  { kind: 'soon_no_payment',   label: 'Here soon, nothing paid',
    hint: 'A stay under way or starting within 7 days, with a balance and no payment at all' },
  { kind: 'agency_uninvoiced', label: 'Not invoiced to the agency yet',
    hint: 'Services the agency owes us that are on no invoice' },
  { kind: 'agency_unpaid',     label: 'Agency invoices not paid',
    hint: 'Invoices drawn up for an agency and not marked paid' },
  { kind: 'no_price',          label: 'Services without a price',
    hint: 'A room, lesson or rental with no price: the guest is billed nothing for it' },
]

export const ALL_TO_CHECK: ToCheckKind[] = TO_CHECK_KINDS.map(k => k.kind)

/** One-click selections (gui, 2026-12-15: « c'est un peu le bordel… des boutons
 *  pour pré-sélectionner ce qu'on utilisera le plus »). The checkboxes stay,
 *  folded under « Choose… », for anything else. */
export const TO_CHECK_PRESETS: { id: string; label: string; hint: string; kinds: ToCheckKind[] }[] = [
  { id: 'daily',    label: '📅 Every day',
    hint: 'Payments to verify, guests gone with a balance, stays soon with nothing paid',
    kinds: ['unverified', 'left_owing', 'soon_no_payment'] },
  { id: 'owed',     label: '💶 Owed to us',
    hint: 'Everything guests and agencies still owe us',
    kinds: ['left_owing', 'soon_no_payment', 'agency_uninvoiced', 'agency_unpaid'] },
  { id: 'payments', label: '✓ Payments',
    hint: 'Payments to verify, and the old ones to look at once',
    kinds: ['unverified', 'review'] },
  { id: 'agencies', label: '🤝 Agencies',
    hint: 'Not invoiced yet, and invoices not paid',
    kinds: ['agency_uninvoiced', 'agency_unpaid'] },
  { id: 'all',      label: 'Everything',
    hint: 'All the lists',
    kinds: ALL_TO_CHECK },
]

/** Shown when nothing was ever chosen: the « Every day » preset. */
export const DEFAULT_TO_CHECK: ToCheckKind[] = TO_CHECK_PRESETS[0].kinds

/** The preset these ticked lists are exactly, if any (order does not matter). */
export function matchingPreset(kinds: ToCheckKind[]): string | null {
  const key = (ks: ToCheckKind[]) => [...ks].sort().join(',')
  return TO_CHECK_PRESETS.find(p => key(p.kinds) === key(kinds))?.id ?? null
}

/** How many days ahead « Here soon, nothing paid » looks. */
export const SOON_DAYS = 7

export interface BookingBalance {
  booking: Booking
  client: string
  total: number      // owed by the guest (agency-billed services excluded)
  paid: number       // money received, verified or not
  due: number        // total − discounts − paid
}

export interface AgencyBookingToInvoice {
  bookingId: string
  bookingNumber: number | null
  agencyName: string
  guests: string
  lines: number
  net: number        // what will reach us once invoiced and paid
}

export interface AgencyInvoiceUnpaid {
  invoice: AgencyInvoice
  bookingNumber: number | null
  agencyName: string
  net: number
}

export interface UnpricedService {
  booking: Booking
  client: string
  items: string[]    // « Room H3/F », « Lesson private 2h 12/12/2026 », « Rental 14/12/2026 »
}

export interface ToCheckLists {
  unverified: Payment[]
  review: Payment[]
  left_owing: BookingBalance[]
  soon_no_payment: BookingBalance[]
  agency_uninvoiced: AgencyBookingToInvoice[]
  agency_unpaid: AgencyInvoiceUnpaid[]
  no_price: UnpricedService[]
}

const ROUND = 0.5   // under half a euro is rounding, not a debt

function clientName(b: Booking, data: SharedAccountingData): string {
  const c = data.clients.find(x => x.id === b.client_id)
  return c ? `${c.first_name} ${c.last_name ?? ''}`.trim() : '—'
}

/** A walk-in's visit is its own day (its check_out is the day after, for the
 *  database constraint only — see utils/dayVisitor.ts). */
const lastDay = (b: Booking) => (isDayVisitor(b) ? b.check_in : b.check_out)

function balanceOf(b: Booking, data: SharedAccountingData): BookingBalance {
  const total = computeBookingTotal(b, data)
  const paid = computeBookingPaid(b.id, data.payments)
  return { booking: b, client: clientName(b, data), total, paid, due: total - computeBookingDiscounts(b.id, data.payments) - paid }
}

export function buildToCheck(data: SharedAccountingData, today: string): ToCheckLists {
  const active = data.bookings.filter(b => b.status !== 'cancelled')
  const balances = active.map(b => balanceOf(b, data))
  const byDate = (a: Payment, b: Payment) => a.date.localeCompare(b.date)

  // ── Payments ───────────────────────────────────────────────────────────
  const money = data.payments.filter(p => !p.is_discount)
  const unverified = money.filter(p => !p.is_verified).sort(byDate)
  const review = money.filter(p => p.is_verified && p.needs_review === true).sort(byDate)

  // ── Guests ─────────────────────────────────────────────────────────────
  const left_owing = balances
    .filter(x => lastDay(x.booking) <= today && x.due > ROUND)
    .sort((a, b) => lastDay(a.booking).localeCompare(lastDay(b.booking)))
  const soonLimit = addDaysISO(today, SOON_DAYS)
  const soon_no_payment = balances
    .filter(x => !isDayVisitor(x.booking) && x.booking.check_in <= soonLimit && x.booking.check_out > today
      && x.paid === 0 && x.due > ROUND)
    .sort((a, b) => a.booking.check_in.localeCompare(b.booking.check_in))

  // ── Agencies ───────────────────────────────────────────────────────────
  const rows = buildAgencyInvoiceRows(data)   // cancelled bookings already dropped
  const toInvoice = new Map<string, AgencyBookingToInvoice & { guestSet: Set<string> }>()
  for (const r of rows) {
    if (r.invoice) continue
    const g = toInvoice.get(r.line.booking_id) ?? {
      bookingId: r.line.booking_id, bookingNumber: r.bookingNumber, agencyName: r.agencyName,
      guests: '', lines: 0, net: 0, guestSet: new Set<string>(),
    }
    g.lines += 1
    g.net += r.net
    g.guestSet.add(r.guestName)
    toInvoice.set(r.line.booking_id, g)
  }
  const agency_uninvoiced = [...toInvoice.values()]
    .map(({ guestSet, ...g }) => ({ ...g, guests: [...guestSet].join(', ') }))
    .sort((a, b) => (a.bookingNumber ?? 0) - (b.bookingNumber ?? 0))

  const unpaid = new Map<string, AgencyInvoiceUnpaid>()
  for (const r of rows) {
    if (!r.invoice || r.invoice.paid_at) continue
    const u = unpaid.get(r.invoice.id) ?? { invoice: r.invoice, bookingNumber: r.bookingNumber, agencyName: r.agencyName, net: 0 }
    u.net += r.net
    unpaid.set(r.invoice.id, u)
  }
  const agency_unpaid = [...unpaid.values()].sort((a, b) => a.invoice.issued_on.localeCompare(b.invoice.issued_on))

  // ── Services without a price ───────────────────────────────────────────
  // « Nobody said », never « free »: a room with no price snapshot and no base
  // rate (an externally billed place: no external stay entered), a lesson
  // whose rate resolves to null (0 typed on purpose is free and
  // is left alone), a rental at 0. Agency-billed ones are priced on the agency
  // line; a room paid to its owner is not ours to bill.
  const tierCtx = { tiers: data.priceTiers, allLessons: data.lessons, bookingParticipants: data.bookingParticipants }
  const no_price: UnpricedService[] = []
  for (const b of active) {
    const items: string[] = []
    const externalDone = new Set<string>()
    for (const br of data.bookingRooms.filter(x => x.booking_id === b.id)) {
      const room = data.rooms.find(r => r.id === br.room_id)
      const acc = room ? data.accommodations.find(a => a.id === room.accommodation_id) : null
      // A place arranged by the guest is not ours to bill. A place billed
      // externally (San Martinho) is only a planning row: its price is the
      // external STAY entered for it — missing only when no stay is entered
      // (same rule as the nights counter, utils.ts « unpricedPlaces »).
      if (acc?.guest_arranged) continue
      if (acc?.external_billing) {
        if (externalDone.has(acc.id)) continue
        externalDone.add(acc.id)
        const entered = data.externalAccommodationBkgs.some(e => e.booking_id === b.id && e.accommodation_id === acc.id)
        if (!entered) items.push(`Stay ${acc.name} (no stay entered)`)
        continue
      }
      if (isRoomAgencyBilled(b.id, br.room_id, data) || isRoomPaidToOwner(b.id, br.room_id, data)) continue
      const snap = data.bookingRoomPrices.some(p => p.booking_id === b.id && p.room_id === br.room_id)
      if (snap || getRoomNightlyRate(b.id, br.room_id, data) > 0) continue
      items.push(`Room ${acc ? `${acc.name}/${room?.name}` : (room?.name ?? '?')}`)
    }
    for (const l of data.lessons.filter(x => x.booking_id === b.id)) {
      if (isAgencyBilled(l) || resolveLessonRate(l, data.priceItems, tierCtx) !== null) continue
      items.push(`Lesson ${l.type} ${l.duration_hours}h ${fmtDate(l.date)}`)
    }
    for (const r of data.equipmentRentals.filter(x => x.booking_id === b.id)) {
      if (isAgencyBilled(r) || r.price > 0) continue
      items.push(`Rental ${fmtDate(r.date)}`)
    }
    if (items.length) no_price.push({ booking: b, client: clientName(b, data), items })
  }
  no_price.sort((a, b) => a.booking.check_in.localeCompare(b.booking.check_in))

  return { unverified, review, left_owing, soon_no_payment, agency_uninvoiced, agency_unpaid, no_price }
}

/** The tab's counter: one per line, over the lists ticked. */
export function countToCheck(lists: ToCheckLists, shown: ToCheckKind[]): number {
  return shown.reduce((n, k) => n + lists[k].length, 0)
}

// ── The ticked lists, remembered on this device ──────────────────────────
const STORAGE_KEY = 'bkc_to_check_kinds'

export function loadToCheckKinds(): ToCheckKind[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_TO_CHECK
    const known = new Set(ALL_TO_CHECK)
    const kinds = (JSON.parse(raw) as string[]).filter((k): k is ToCheckKind => known.has(k as ToCheckKind))
    return kinds
  } catch {
    return DEFAULT_TO_CHECK
  }
}

export function saveToCheckKinds(kinds: ToCheckKind[]): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(kinds)) } catch { /* private mode: not remembered */ }
}

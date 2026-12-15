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

/** In screen order. Their words (checkbox + tooltip) are in data/i18n/toCheck.ts:
 *  `k_<kind>` and `k_<kind>_hint`. */
export const ALL_TO_CHECK: ToCheckKind[] = [
  'unverified', 'review', 'left_owing', 'soon_no_payment', 'agency_uninvoiced', 'agency_unpaid', 'no_price',
]

/** One-click selections (gui, 2026-12-15: « c'est un peu le bordel… des boutons
 *  pour pré-sélectionner ce qu'on utilisera le plus »). The checkboxes stay,
 *  folded under « Choose… », for anything else. */
export type ToCheckPreset = 'daily' | 'owed' | 'payments' | 'agencies' | 'all'
/** Their words are `p_<id>` and `p_<id>_hint` in data/i18n/toCheck.ts. */
export const TO_CHECK_PRESETS: { id: ToCheckPreset; kinds: ToCheckKind[] }[] = [
  { id: 'daily',    kinds: ['unverified', 'left_owing', 'soon_no_payment'] },
  { id: 'owed',     kinds: ['left_owing', 'soon_no_payment', 'agency_uninvoiced', 'agency_unpaid'] },
  { id: 'payments', kinds: ['unverified', 'review'] },
  { id: 'agencies', kinds: ['agency_uninvoiced', 'agency_unpaid'] },
  { id: 'all',      kinds: ALL_TO_CHECK },
]

/** Shown when nothing was ever chosen: the « Every day » preset. */
export const DEFAULT_TO_CHECK: ToCheckKind[] = TO_CHECK_PRESETS[0].kinds

/** The preset these ticked lists are exactly, if any (order does not matter). */
export function matchingPreset(kinds: ToCheckKind[]): ToCheckPreset | null {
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
  items: UnpricedItem[]
}

/** What has no price; `name` is shown after the translated word (np_<what>). */
export interface UnpricedItem {
  what: 'room' | 'lesson' | 'rental' | 'stay'
  name: string       // « H3/F », « private 2h 12/12/2026 », « 14/12/2026 », « San Martinho »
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
    const items: UnpricedItem[] = []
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
        if (!entered) items.push({ what: 'stay', name: acc.name })
        continue
      }
      if (isRoomAgencyBilled(b.id, br.room_id, data) || isRoomPaidToOwner(b.id, br.room_id, data)) continue
      const snap = data.bookingRoomPrices.some(p => p.booking_id === b.id && p.room_id === br.room_id)
      if (snap || getRoomNightlyRate(b.id, br.room_id, data) > 0) continue
      items.push({ what: 'room', name: acc ? `${acc.name}/${room?.name}` : (room?.name ?? '?') })
    }
    for (const l of data.lessons.filter(x => x.booking_id === b.id)) {
      if (isAgencyBilled(l) || resolveLessonRate(l, data.priceItems, tierCtx) !== null) continue
      items.push({ what: 'lesson', name: `${l.type} ${l.duration_hours}h ${fmtDate(l.date)}` })
    }
    for (const r of data.equipmentRentals.filter(x => x.booking_id === b.id)) {
      if (isAgencyBilled(r) || r.price > 0) continue
      items.push({ what: 'rental', name: fmtDate(r.date) })
    }
    if (items.length) no_price.push({ booking: b, client: clientName(b, data), items })
  }
  no_price.sort((a, b) => a.booking.check_in.localeCompare(b.booking.check_in))

  return { unverified, review, left_owing, soon_no_payment, agency_uninvoiced, agency_unpaid, no_price }
}

// ── Confirmed by hand (2026-12-15c) ──────────────────────────────────────
// gui: « checker "confirmé" avec notes possible, et dé-vérifier dans tous les
// cas ». A line that is normal (paying tomorrow, a 0 on purpose) is confirmed,
// with an optional note, and leaves the counter; Undo brings it back. A
// payment verified from the tab gets one too, so its note is kept and it can be
// unverified from there. Table `to_check_confirmations`, see the migration.

export interface ToCheckConfirmation {
  key: string                 // « <kind>:<uuid> », see confirmationKey
  fingerprint: string | null  // what was confirmed: if it changes, the line comes back
  note: string | null
  confirmed_at: string
}

/** What a confirmation is filed under. Payments use « verify » for the first
 *  list (the payment itself carries is_verified) and « review » for the old ones. */
export function confirmationKey(kind: ToCheckKind, id: string): string {
  return `${kind === 'unverified' ? 'verify' : kind}:${id}`
}

type Item<K extends ToCheckKind> = ToCheckLists[K][number]

/** The id a line is confirmed by, and what it says at that moment. */
export function itemId(kind: ToCheckKind, item: Item<ToCheckKind>): string {
  switch (kind) {
    case 'unverified': case 'review': return (item as Payment).id
    case 'left_owing': case 'soon_no_payment': return (item as BookingBalance).booking.id
    case 'agency_uninvoiced': return (item as AgencyBookingToInvoice).bookingId
    case 'agency_unpaid': return (item as AgencyInvoiceUnpaid).invoice.id
    case 'no_price': return (item as UnpricedService).booking.id
  }
}

export function itemFingerprint(kind: ToCheckKind, item: Item<ToCheckKind>): string | null {
  switch (kind) {
    case 'unverified': case 'review': return null   // the payment's own flag says it
    case 'left_owing': case 'soon_no_payment': return (item as BookingBalance).due.toFixed(2)
    case 'agency_uninvoiced': { const x = item as AgencyBookingToInvoice; return `${x.lines}|${x.net.toFixed(2)}` }
    case 'agency_unpaid': return (item as AgencyInvoiceUnpaid).net.toFixed(2)
    case 'no_price': return (item as UnpricedService).items.map(i => `${i.what}:${i.name}`).join('|')
  }
}

export interface ToCheckRow<T> {
  key: string
  fingerprint: string | null
  item: T
  /** The confirmation on file: on an open row, one that no longer matches. */
  conf: ToCheckConfirmation | null
}

export type ToCheckView = { [K in ToCheckKind]: { open: ToCheckRow<Item<K>>[]; confirmed: ToCheckRow<Item<K>>[] } }

/** Splits every list into what is still to look at and what was confirmed.
 *  Payments: open = the lists as built; confirmed = the payments the tab
 *  verified (or reviewed) that still are. Other lists: a line is confirmed
 *  while its confirmation's fingerprint still matches. */
export function applyConfirmations(lists: ToCheckLists, confirmations: ToCheckConfirmation[], payments: Payment[]): ToCheckView {
  const byKey = new Map(confirmations.map(c => [c.key, c]))
  const row = <K extends ToCheckKind>(kind: K, item: Item<K>): ToCheckRow<Item<K>> => {
    const key = confirmationKey(kind, itemId(kind, item))
    return { key, fingerprint: itemFingerprint(kind, item), item, conf: byKey.get(key) ?? null }
  }
  const split = <K extends ToCheckKind>(kind: K) => {
    const rows = (lists[kind] as Item<K>[]).map(i => row(kind, i))
    return {
      open: rows.filter(r => !r.conf || r.conf.fingerprint !== r.fingerprint),
      confirmed: rows.filter(r => r.conf && r.conf.fingerprint === r.fingerprint),
    }
  }
  const byDateDesc = (a: ToCheckRow<Payment>, b: ToCheckRow<Payment>) => (b.conf?.confirmed_at ?? '').localeCompare(a.conf?.confirmed_at ?? '')
  const paymentsConfirmed = (kind: 'unverified' | 'review', stillDone: (p: Payment) => boolean) =>
    payments.filter(p => !p.is_discount && stillDone(p) && byKey.has(confirmationKey(kind, p.id)))
      .map(p => row(kind, p)).sort(byDateDesc)
  return {
    unverified: { open: lists.unverified.map(p => row('unverified', p)), confirmed: paymentsConfirmed('unverified', p => p.is_verified) },
    review: { open: lists.review.map(p => row('review', p)), confirmed: paymentsConfirmed('review', p => p.needs_review !== true) },
    left_owing: split('left_owing'),
    soon_no_payment: split('soon_no_payment'),
    agency_uninvoiced: split('agency_uninvoiced'),
    agency_unpaid: split('agency_unpaid'),
    no_price: split('no_price'),
  }
}

/** The tab's counter: one per line still to look at, over the lists ticked. */
export function countToCheck(view: ToCheckView, shown: ToCheckKind[]): number {
  return shown.reduce((n, k) => n + view[k].open.length, 0)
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

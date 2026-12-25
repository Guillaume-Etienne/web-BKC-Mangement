// What an accepted quote option brings to its booking (2026-12-10, step 3).
// Pure — used by both ways a booking is born from a quote: "✓ Accept → booking"
// in the quote editor (prefills the wizard) and a booking created from the
// enquiry's form (SubmissionsPage), which takes the rooms and prices from the
// accepted option.
//
// gui's rule (10/12): the ACCOMMODATION and the TRANSFERS go to the booking at
// the quote's prices. Lessons, rentals and the rest are still entered day by
// day at the app's rates, as for any booking — they are not carried.
import type { Accommodation, Quote, QuoteLine, QuoteOption, Room } from '../types/database'
import { addDaysISO } from './dates'
import { lineQty } from './quotes'

export interface QuoteBookingPlan {
  checkIn: string | null
  checkOut: string | null
  agencyId: string | null
  partySize: number
  roomIds: string[]
  /** €/night per room; a whole house is split evenly across its rooms. */
  roomPrices: Record<string, number>
  /** Externally-billed places (San Martinho…): one stay line, priced for the
   *  whole stay. What we pay them is not in the quote: 0, gui fills it in. */
  externalStays: Record<string, { cost: number; sell: number }>
  taxiArrival: boolean
  taxiDeparture: boolean
  /** €/trip from the quote; null = no transfer line. */
  taxiPriceEur: number | null
  /** Accommodation or transfer lines the plan could not place — said out loud. */
  leftOut: string[]
}

export interface QuoteBookingInput {
  quote: Pick<Quote, 'arrival_date' | 'agency_id'>
  option: Pick<QuoteOption, 'id' | 'party_size' | 'nights'>
  lines: QuoteLine[]
  rooms: Pick<Room, 'id' | 'accommodation_id' | 'name'>[]
  accommodations: Pick<Accommodation, 'id' | 'external_billing'>[]
  /** Rooms already taken over the stay: an external place gets a free spot. */
  busyRoomIds?: ReadonlySet<string>
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function quoteBookingPlan(input: QuoteBookingInput): QuoteBookingPlan {
  const { quote, option } = input
  const plan: QuoteBookingPlan = {
    checkIn: quote.arrival_date,
    checkOut: quote.arrival_date ? addDaysISO(quote.arrival_date, option.nights) : null,
    agencyId: quote.agency_id,
    partySize: option.party_size,
    roomIds: [], roomPrices: {}, externalStays: {},
    taxiArrival: false, taxiDeparture: false, taxiPriceEur: null,
    leftOut: [],
  }
  const busy = input.busyRoomIds ?? new Set<string>()
  const roomsOf = (accId: string) => input.rooms.filter(r => r.accommodation_id === accId)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const addRoom = (id: string, price: number) => {
    if (!plan.roomIds.includes(id)) plan.roomIds.push(id)
    plan.roomPrices[id] = round2((plan.roomPrices[id] ?? 0) + price)
  }

  for (const l of [...input.lines].sort((a, b) => a.sort_order - b.sort_order)) {
    const qty = lineQty(l, option)
    if (!(qty > 0)) continue
    const price = Number(l.unit_price)

    if (l.section === 'transfer') {
      if (plan.taxiPriceEur !== null) { plan.leftOut.push(l.label); continue }
      plan.taxiPriceEur = price
      plan.taxiArrival = true
      plan.taxiDeparture = qty >= 2
      continue
    }
    if (l.section !== 'accommodation') continue

    const ref = l.source_ref
    if (l.source_kind === 'room_rate' && ref?.startsWith('full_')) {
      const rs = roomsOf(ref.slice(5))
      if (!rs.length) { plan.leftOut.push(l.label); continue }
      for (const r of rs) addRoom(r.id, price / rs.length)
    } else if (l.source_kind === 'room_rate' && ref && input.rooms.some(r => r.id === ref)) {
      addRoom(ref, price)
    } else if (l.source_kind === 'accommodation' && ref) {
      const acc = input.accommodations.find(a => a.id === ref)
      const rs = roomsOf(ref)
      if (acc?.external_billing && rs.length) {
        // One spot whatever the party size — how San Martinho is booked (PROD, 10/12).
        const spot = rs.find(r => !busy.has(r.id)) ?? rs[0]
        if (!plan.roomIds.includes(spot.id)) plan.roomIds.push(spot.id)
        plan.roomPrices[spot.id] = 0
        const cur = plan.externalStays[ref] ?? { cost: 0, sell: 0 }
        plan.externalStays[ref] = { cost: cur.cost, sell: round2(cur.sell + qty * price) }
      } else if (rs.length === 1) {
        addRoom(rs[0].id, price)
      } else {
        plan.leftOut.push(l.label)
      }
    } else {
      // An agency rate-card line (Fun & Fly), a line typed by hand: no room behind it.
      plan.leftOut.push(l.label)
    }
  }
  return plan
}

/** The option a quote was accepted on: the ★ one, else the only one. */
export function acceptedOption<O extends Pick<QuoteOption, 'is_chosen' | 'sort_order'>>(options: O[]): O | null {
  const chosen = options.find(o => o.is_chosen)
  if (chosen) return chosen
  return options.length === 1 ? options[0] : null
}

/** Rooms taken by another live booking over [checkIn, checkOut) — same-day
 *  check-out/check-in is not a clash (the planning's half-day rule). */
export function busyRoomIds(
  bookings: readonly { id: string; check_in: string; check_out: string; status: string }[],
  bookingRooms: readonly { booking_id: string; room_id: string }[],
  checkIn: string | null, checkOut: string | null, exceptBookingId?: string,
): Set<string> {
  const out = new Set<string>()
  if (!checkIn || !checkOut) return out
  const live = new Map(bookings
    .filter(b => b.id !== exceptBookingId && b.status !== 'cancelled' && b.check_in < checkOut && b.check_out > checkIn)
    .map(b => [b.id, b]))
  for (const br of bookingRooms) if (live.has(br.booking_id)) out.add(br.room_id)
  return out
}

/** Handed from the quote editor to the booking wizard (App keeps it while the
 *  page changes). Everything is already decided here: the wizard only shows it. */
export interface QuoteBookingStart {
  /** null = straight from a prospect on the planning, no quote behind it. */
  quoteId: string | null
  quoteNumber: number | null
  optionId: string | null
  enquiryId: string | null
  plan: QuoteBookingPlan
  /** An existing client (linked to the enquiry, or same email), else who to create. */
  clientId: string | null
  newClient: { first: string; last: string; email: string; phone: string }
  sourceId: string | null
}

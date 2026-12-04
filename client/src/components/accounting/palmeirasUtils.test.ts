import { describe, it, expect } from 'vitest'
import { buildBungalowRows, computePalmeirasTotals, monthlyCommission, statementInputFromData, stayInternalsFromData } from './palmeirasUtils'
import type { BungalowRow } from './palmeirasUtils'
import { computeAccommodationRevenue, computeSeasonTotals } from './utils'
import {
  mkData, mkBooking, mkBookingRoom, mkBookingRoomPrice, mkAccommodation, mkRoom,
} from './utils.fixtures'

/** A bungalow sub-let at 50 €/night, costing 25 €/night, over a 7-night stay. */
function bungalowSetup(over: { sell?: number; cost?: number; status?: 'confirmed' | 'cancelled' } = {}) {
  const { sell = 50, cost = 25, status = 'confirmed' } = over
  return mkData({
    accommodations: [mkAccommodation({ id: 'accBu', name: 'B-1', type: 'bungalow', total_rooms: 1, cost_per_night: cost })],
    rooms: [mkRoom({ id: 'roomBu', accommodation_id: 'accBu', name: 'Room' })],
    bookings: [mkBooking({ status, check_in: '2026-11-01', check_out: '2026-11-08' })],
    bookingRooms: [mkBookingRoom({ room_id: 'roomBu' })],
    bookingRoomPrices: [mkBookingRoomPrice({ room_id: 'roomBu', price_per_night: sell })],
    clients: [{
      id: 'cli1', first_name: 'Alice', last_name: 'Martin', email: null, phone: null, notes: null,
      nationality: null, passport_number: null, birth_date: null, kite_level: null, import_id: null,
      emergency_contact_name: null, emergency_contact_phone: null,
      emergency_contact_email: null, emergency_contact_relation: null,
      relationship_flag: null,
    }],
  })
}

describe('buildBungalowRows', () => {
  it('derives a stay with its margin from the booking', () => {
    const [row] = buildBungalowRows(bungalowSetup())
    expect(row.bungalow).toBe('B-1')
    expect(row.bookingRef).toBe('Alice Martin')
    expect(row.nights).toBe(7)
    expect(row.costRate).toBe(25)
    expect(row.sellRate).toBe(50)
    expect(row.margin).toBe(175)          // (50 − 25) × 7
    expect(row.month).toBe('2026-11')     // check-in month
  })

  it('skips a cancelled booking', () => {
    expect(buildBungalowRows(bungalowSetup({ status: 'cancelled' }))).toEqual([])
  })

  it('ignores rooms that are not bungalows', () => {
    const data = mkData({
      accommodations: [mkAccommodation({ id: 'accH', type: 'house', total_rooms: 1 })],
      rooms: [mkRoom({ id: 'roomH', accommodation_id: 'accH' })],
      bookings: [mkBooking()],
      bookingRooms: [mkBookingRoom({ room_id: 'roomH' })],
    })
    expect(buildBungalowRows(data)).toEqual([])
  })

  it('shows a negative margin when the stay is sold below cost', () => {
    const [row] = buildBungalowRows(bungalowSetup({ sell: 20, cost: 25 }))
    expect(row.margin).toBe(-35)          // (20 − 25) × 7
  })

  it('treats a missing price snapshot as sold for nothing, not as free of charge', () => {
    const data = bungalowSetup()
    data.bookingRoomPrices = []
    const [row] = buildBungalowRows(data)
    expect(row.sellRate).toBe(0)
    expect(row.margin).toBe(-175)         // the owner is still owed 25 × 7
  })

  it('falls back to the booking number when the client is unknown', () => {
    const data = bungalowSetup()
    data.clients = []
    expect(buildBungalowRows(data)[0].bookingRef).toBe('#1')
  })
})

describe('bungalow paid directly to Palmeiras', () => {
  function directSetup() {
    const data = bungalowSetup()
    data.bookingRoomPrices = [mkBookingRoomPrice({ room_id: 'roomBu', price_per_night: 50, paid_to_owner: true })]
    return data
  }

  it('keeps the stay in the list, at no cost and no margin', () => {
    const [row] = buildBungalowRows(directSetup())
    expect(row.paidToOwner).toBe(true)
    expect(row.sellRate).toBe(50)         // still shown: the base of our commission
    expect(row.costRate).toBe(0)
    expect(row.margin).toBe(0)
  })

  it('is neither owed by the guest nor a cost to us', () => {
    const data = directSetup()
    expect(computeAccommodationRevenue(data.bookings[0], data)).toBe(0)
    const t = computeSeasonTotals(data)
    expect(t.bungalowCosts).toBe(0)
    expect(t.billedNet).toBe(0)
  })

  it('a row fetched before the migration (no column) is a normal sub-let', () => {
    const [row] = buildBungalowRows(bungalowSetup())
    expect(row.paidToOwner).toBe(false)
    expect(computeSeasonTotals(bungalowSetup()).bungalowCosts).toBe(175)   // 25 × 7
  })
})

describe('computePalmeirasTotals', () => {
  const rents = [{ id: 'r1', month: '2026-11', amount: 850, notes: null }]
  const reversals = [{ id: 'v1', month: '2026-11', gross_amount: 1000, percent: 10, net_amount: 100, notes: null }]
  const entries = [
    { id: 'e1', month: '2026-11', type: 'income' as const,  description: 'misc', amount: 40 },
    { id: 'e2', month: '2026-11', type: 'expense' as const, description: 'misc', amount: 15 },
  ]
  const bungalows: BungalowRow[] = [
    { bungalow: 'B-1', bookingRef: 'Alice', checkIn: '2026-11-01', checkOut: '2026-11-08',
      nights: 7, costRate: 25, sellRate: 50, margin: 175, paidToOwner: false, month: '2026-11', bookingNumber: 1, status: 'ours_open' },
  ]

  it('sums each line of the partnership', () => {
    const t = computePalmeirasTotals(rents, reversals, entries, bungalows)
    expect(t.rent).toBe(850)
    expect(t.reversals).toBe(100)
    expect(t.grossReversals).toBe(1000)
    expect(t.bungalowMargin).toBe(175)
    expect(t.bungalowCount).toBe(1)
    expect(t.freeIncome).toBe(40)
    expect(t.freeExpenses).toBe(15)
  })

  it('nets everything the partnership brings against what it costs', () => {
    const t = computePalmeirasTotals(rents, reversals, entries, bungalows)
    expect(t.net).toBe(-550)   // 100 + 175 + 40 − 850 − 15
  })

  it('totals zero on an empty period', () => {
    const t = computePalmeirasTotals([], [], [], [])
    expect(t.net).toBe(0)
    expect(t.bungalowCount).toBe(0)
  })

  it('counts the bungalow margin here but NOT in the dashboard figure', () => {
    // Same data, two scopes. The tab answers "what does Palmeiras yield?" and
    // includes the margin. The dashboard already has the sell price inside
    // accommodation revenue and subtracts the cost on its own line, so counting
    // the margin again would double it. Both are right; they must not be aligned.
    const data = bungalowSetup()
    const tab = computePalmeirasTotals([], [], [], buildBungalowRows(data))
    const dash = computeSeasonTotals(data)

    expect(tab.net).toBe(175)              // the margin
    expect(dash.palmeirasNet).toBe(0)      // no rent, no reversal, no entry

    // and the dashboard still carries that margin, split across two lines
    expect(dash.accomRev).toBe(350)        // 50 × 7 sold to the client
    expect(dash.bungalowCosts).toBe(175)   // 25 × 7 owed to the owner
    expect(dash.accomRev - dash.bungalowCosts).toBe(tab.net)
  })
})

describe('bungalow price in meticals (the Palmeiras price, 2026-11-08)', () => {
  const withPrice = (paidToOwner: boolean) => {
    const base = bungalowSetup({ sell: 200, cost: 25 })
    return {
      ...base,
      eurMznRates: [{ valid_from: '2000-01-01', rate: 85 }, { valid_from: '2026-12-01', rate: 100 }],
      // 10 000 MZN: BKC owes 8 500 (= 100 € at 85), or earns 1 500 (= 17,65 €)
      accommodations: base.accommodations.map(a => ({ ...a, palmeiras_price_mzn: 10000 })),
      bookingRoomPrices: base.bookingRoomPrices.map(p => ({ ...p, paid_to_owner: paidToOwner })),
    }
  }

  it('sets the cost and the margin at the rate of the arrival, everywhere', () => {
    const data = withPrice(false)
    expect(buildBungalowRows(data)[0]).toMatchObject({ costRate: 100, margin: 700 })     // arrival 1 Nov, rate 85
    expect(stayInternalsFromData(data)['stay-0']).toMatchObject({ billed: 1400, margin: 700 })
    const stay = statementInputFromData(data, []).stays[0]
    expect([stay.cost_per_night, stay.palmeiras_price_mzn]).toEqual([100, 10000])
    expect(computeSeasonTotals(data).bungalowCosts).toBe(700)
  })

  it('paid to them: our commission is 15 % of their price, not of our selling price', () => {
    const data = withPrice(true)
    const row = buildBungalowRows(data)[0]
    expect(row.paidRate).toBe(117.65)                        // 10 000 / 85
    expect(monthlyCommission([row], [])['2026-11'].net).toBeCloseTo(123.53, 2)   // 7 × 117,65 × 15 %
    expect(stayInternalsFromData(data)['stay-0'].margin).toBe(123.53)
  })
})

describe('selling price, admin side only', () => {
  it('reaches the internals, keyed like the statement lines, and never the statement input', () => {
    const data = bungalowSetup({ sell: 987, cost: 25 })
    expect(stayInternalsFromData(data)['stay-0']).toMatchObject({ sellPerNight: 987, billed: 6909, margin: 6734 })
    expect(JSON.stringify(statementInputFromData(data, []))).not.toContain('987')
  })
})

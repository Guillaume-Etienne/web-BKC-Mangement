import { describe, expect, it } from 'vitest'
import type { QuoteLine, QuoteOption } from '../types/database'
import { acceptedOption, busyRoomIds, quoteBookingPlan } from './quoteToBooking'

const line = (o: Partial<QuoteLine>): QuoteLine => ({
  id: Math.random().toString(), quote_id: 'q', sort_order: 0, section: 'other', label: '', unit: null, unit_price: 0,
  price_original: null, currency_original: null, source_kind: null, source_ref: null, qty_rule: null,
  markup_applies: true, quantities: {}, ...o,
} as QuoteLine)
const opt = { id: 'a', party_size: 3, nights: 7 } as QuoteOption
const rooms = [
  { id: 'h3a', accommodation_id: 'h3', name: 'A' }, { id: 'h3b', accommodation_id: 'h3', name: 'B' },
  { id: 'h5a', accommodation_id: 'h5', name: 'A' }, { id: 'h5b', accommodation_id: 'h5', name: 'B' },
  { id: 'bg1', accommodation_id: 'bg', name: '1' },
  { id: 'sm2', accommodation_id: 'sm', name: 'SM-2' }, { id: 'sm1', accommodation_id: 'sm', name: 'SM-1' },
]
const accommodations = [
  { id: 'h3', external_billing: false }, { id: 'h5', external_billing: false },
  { id: 'bg', external_billing: false }, { id: 'sm', external_billing: true },
]
const plan = (lines: QuoteLine[], extra: Partial<Parameters<typeof quoteBookingPlan>[0]> = {}) => quoteBookingPlan({
  quote: { arrival_date: '2027-01-08', agency_id: 'ad' }, option: opt, lines, rooms, accommodations, ...extra,
})

describe('quote → booking (step 3, gui 2026-12-10: accommodation + transfers at the quote price)', () => {
  it('dates, agency and party come from the quote and the option', () => {
    const p = plan([])
    expect([p.checkIn, p.checkOut, p.agencyId, p.partySize]).toEqual(['2027-01-08', '2027-01-15', 'ad', 3])
  })

  it('no arrival date on the quote → no dates (the wizard asks)', () => {
    const p = quoteBookingPlan({ quote: { arrival_date: null, agency_id: null }, option: opt, lines: [], rooms, accommodations })
    expect([p.checkIn, p.checkOut]).toEqual([null, null])
  })

  it('a room at its quoted price, a whole house split across its two rooms', () => {
    const p = plan([
      line({ section: 'accommodation', label: 'H5 — room A', unit_price: 80, qty_rule: 'nights', source_kind: 'room_rate', source_ref: 'h5a' }),
      line({ section: 'accommodation', label: 'H3 — whole house', unit_price: 120, qty_rule: 'nights', source_kind: 'room_rate', source_ref: 'full_h3' }),
    ])
    expect(p.roomIds).toEqual(['h5a', 'h3a', 'h3b'])
    expect(p.roomPrices).toEqual({ h5a: 80, h3a: 60, h3b: 60 })
    expect(p.leftOut).toEqual([])
  })

  it('a line linked by hand to a one-room place lands on that room', () => {
    const p = plan([line({ section: 'accommodation', label: 'Bungalow', unit_price: 55, qty_rule: 'nights', source_kind: 'accommodation', source_ref: 'bg' })])
    expect(p.roomPrices).toEqual({ bg1: 55 })
  })

  it('an external place: one free spot, priced for the whole stay, cost left to fill', () => {
    const p = plan(
      [line({ section: 'accommodation', label: 'San Martinho', unit_price: 40, quantities: { a: 21 }, source_kind: 'accommodation', source_ref: 'sm' })],
      { busyRoomIds: new Set(['sm1']) },
    )
    expect(p.roomIds).toEqual(['sm2'])
    expect(p.roomPrices).toEqual({ sm2: 0 })
    expect(p.externalStays).toEqual({ sm: { cost: 0, sell: 840 } })
  })

  it('transfers: two trips = arrival + departure at the quoted price, one = arrival only', () => {
    const two = plan([line({ section: 'transfer', label: 'Transfer', unit_price: 75, qty_rule: 'two_way' })])
    expect([two.taxiArrival, two.taxiDeparture, two.taxiPriceEur]).toEqual([true, true, 75])
    const one = plan([line({ section: 'transfer', label: 'Transfer', unit_price: 75, quantities: { a: 1 } })])
    expect([one.taxiArrival, one.taxiDeparture]).toEqual([true, false])
  })

  it('says what it could not place; lessons and the rest are not its business', () => {
    const p = plan([
      line({ section: 'accommodation', label: 'F&F room', unit_price: 50, qty_rule: 'nights', source_kind: 'agency_rate', source_ref: 'x' }),
      line({ section: 'accommodation', label: 'A house, hand-linked', unit_price: 90, qty_rule: 'nights', source_kind: 'accommodation', source_ref: 'h3' }),
      line({ section: 'transfer', label: 'Transfer', unit_price: 75, qty_rule: 'two_way' }),
      line({ section: 'transfer', label: 'Second transfer', unit_price: 60, quantities: { a: 1 } }),
      line({ section: 'lessons', label: '10h lessons', unit_price: 60, quantities: { a: 10 } }),
      line({ section: 'accommodation', label: 'Not in this option', unit_price: 90, source_kind: 'room_rate', source_ref: 'h5b' }),
    ])
    expect(p.leftOut).toEqual(['F&F room', 'A house, hand-linked', 'Second transfer'])
    expect(p.roomIds).toEqual([])
  })

  it('the accepted option is the ★ one, else the only one', () => {
    expect(acceptedOption([{ is_chosen: false, sort_order: 0 }, { is_chosen: true, sort_order: 1 }])?.sort_order).toBe(1)
    expect(acceptedOption([{ is_chosen: false, sort_order: 0 }])?.sort_order).toBe(0)
    expect(acceptedOption([{ is_chosen: false, sort_order: 0 }, { is_chosen: false, sort_order: 1 }])).toBeNull()
  })
})

describe('busy rooms over a stay', () => {
  const bookings = [
    { id: 'b1', check_in: '2027-01-01', check_out: '2027-01-08', status: 'confirmed' },   // leaves the day we arrive
    { id: 'b2', check_in: '2027-01-10', check_out: '2027-01-12', status: 'provisional' },
    { id: 'b3', check_in: '2027-01-09', check_out: '2027-01-11', status: 'cancelled' },
  ]
  const brs = [{ booking_id: 'b1', room_id: 'r1' }, { booking_id: 'b2', room_id: 'r2' }, { booking_id: 'b3', room_id: 'r3' }]
  it('overlap only, cancelled ignored, same-day turnover allowed', () => {
    expect([...busyRoomIds(bookings, brs, '2027-01-08', '2027-01-15')]).toEqual(['r2'])
    expect(busyRoomIds(bookings, brs, null, null).size).toBe(0)
    expect(busyRoomIds(bookings, brs, '2027-01-08', '2027-01-15', 'b2').size).toBe(0)
  })
})

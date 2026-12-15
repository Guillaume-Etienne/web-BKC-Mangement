import { describe, it, expect } from 'vitest'
import { buildToCheck, countToCheck, applyConfirmations, ALL_TO_CHECK, DEFAULT_TO_CHECK, TO_CHECK_PRESETS, matchingPreset, type ToCheckConfirmation } from './toCheck'
import {
  mkData, mkBooking, mkClient, mkLesson, mkLessonPrices, mkRental, mkPayment, mkAgency, mkAgencyLine,
  mkAgencyInvoice, mkAgencyRateItem, mkHouseSetup, mkBookingRoom, mkBookingRoomPrice, mkParticipant,
  mkAccommodation, mkRoom, mkExternalBooking,
} from './utils.fixtures'

const TODAY = '2026-12-15'

describe('To check', () => {
  it('a stay over with nothing paid shows up (the #078 case: no payment, so nothing to verify)', () => {
    const data = mkData({
      clients: [mkClient()],
      bookings: [mkBooking({ check_in: '2026-11-29', check_out: '2026-12-09' })],
      lessons: [mkLesson({ date: '2026-12-01', duration_hours: 2 })],
      priceItems: mkLessonPrices(),
    })
    const t = buildToCheck(data, TODAY)
    expect(t.unverified).toEqual([])
    expect(t.left_owing).toHaveLength(1)
    expect(t.left_owing[0]).toMatchObject({ client: 'Julie Martin', total: 120, paid: 0, due: 120 })
  })

  it('a walk-in counts as left on its own day, not the day after', () => {
    const walkIn = mkBooking({ id: 'w', kind: 'day_visitor', check_in: TODAY, check_out: '2026-12-16' })
    const data = mkData({
      bookings: [walkIn],
      lessons: [mkLesson({ booking_id: 'w', date: TODAY })],
      priceItems: mkLessonPrices(),
    })
    expect(buildToCheck(data, TODAY).left_owing.map(x => x.booking.id)).toEqual(['w'])
    expect(buildToCheck(data, '2026-12-14').left_owing).toEqual([])
  })

  it('paid in full, cancelled or still here: not in « left owing »', () => {
    const data = mkData({
      bookings: [
        mkBooking({ id: 'paid', check_out: '2026-12-10' }),
        mkBooking({ id: 'cancel', check_out: '2026-12-10', status: 'cancelled' }),
        mkBooking({ id: 'here', check_out: '2026-12-20' }),
      ],
      lessons: ['paid', 'cancel', 'here'].map(id => mkLesson({ id: `l-${id}`, booking_id: id, participant_ids: [] })),
      priceItems: mkLessonPrices(),
      payments: [mkPayment({ booking_id: 'paid', amount: 120 })],
    })
    expect(buildToCheck(data, TODAY).left_owing).toEqual([])
  })

  it('here soon with nothing paid: under way or within 7 days, never a walk-in, never once a payment exists', () => {
    const { acc, roomF, rates } = mkHouseSetup()
    const stay = (id: string, check_in: string, check_out: string) => mkBooking({ id, check_in, check_out })
    const data = mkData({
      accommodations: [acc], rooms: [roomF], roomRates: rates,
      bookings: [stay('now', '2026-12-12', '2026-12-18'), stay('week', '2026-12-22', '2026-12-25'),
        stay('later', '2026-12-23', '2026-12-25'), stay('paidSome', '2026-12-16', '2026-12-20')],
      bookingRooms: ['now', 'week', 'later', 'paidSome'].map(id => mkBookingRoom({ booking_id: id, room_id: 'roomF' })),
      payments: [mkPayment({ booking_id: 'paidSome', amount: 10 })],
    })
    expect(buildToCheck(data, TODAY).soon_no_payment.map(x => x.booking.id)).toEqual(['now', 'week'])
  })

  it('payments: not verified, and old ones to look at once; discounts never', () => {
    const data = mkData({
      payments: [
        mkPayment({ id: 'a', is_verified: false, date: '2026-12-02' }),
        mkPayment({ id: 'b', is_verified: true, needs_review: true }),
        mkPayment({ id: 'c', is_verified: true }),
        mkPayment({ id: 'd', is_verified: false, is_discount: true }),
      ],
    })
    const t = buildToCheck(data, TODAY)
    expect(t.unverified.map(p => p.id)).toEqual(['a'])
    expect(t.review.map(p => p.id)).toEqual(['b'])
  })

  it('agency: lines on no invoice grouped per booking, invoices not paid with their net', () => {
    const data = mkData({
      agencies: [mkAgency()], agencyRateItems: [mkAgencyRateItem()],
      clients: [mkClient()], bookingParticipants: [mkParticipant({ first_name: 'Anne' })],
      bookings: [mkBooking({ id: 'bk1', booking_number: 53 }), mkBooking({ id: 'bk2', booking_number: 40 }),
        mkBooking({ id: 'bk3', booking_number: 70, status: 'cancelled' })],
      agencyBillingLines: [
        mkAgencyLine({ id: 'l1', price: 450 }), mkAgencyLine({ id: 'l2', price: 100 }),
        mkAgencyLine({ id: 'l3', booking_id: 'bk2', price: 200, agency_invoice_id: 'inv1' }),
        mkAgencyLine({ id: 'l4', booking_id: 'bk3', price: 999 }),
      ],
      agencyInvoices: [mkAgencyInvoice({ booking_id: 'bk2', invoiced_at: '2026-12-01T10:00:00Z' })],
    })
    const t = buildToCheck(data, TODAY)
    expect(t.agency_uninvoiced).toEqual([
      { bookingId: 'bk1', bookingNumber: 53, agencyName: 'Fun & Fly', guests: 'Anne', lines: 2, net: 440 },
    ])
    expect(t.agency_unpaid).toHaveLength(1)
    expect(t.agency_unpaid[0]).toMatchObject({ bookingNumber: 40, net: 160 })

    const paid = buildToCheck({ ...data, agencyInvoices: [mkAgencyInvoice({ booking_id: 'bk2', paid_at: '2026-12-04T10:00:00Z' })] }, TODAY)
    expect(paid.agency_unpaid).toEqual([])
  })

  it('services without a price: nobody said, never « free on purpose »', () => {
    const { acc, roomF, roomB } = mkHouseSetup()
    const data = mkData({
      accommodations: [acc], rooms: [roomF, roomB], roomRates: [],   // no base rate anywhere
      clients: [mkClient()],
      bookings: [mkBooking()],
      bookingRooms: [mkBookingRoom({ room_id: 'roomF' }), mkBookingRoom({ room_id: 'roomB' })],
      bookingRoomPrices: [mkBookingRoomPrice({ room_id: 'roomB', price_per_night: 0 })],  // typed 0: a choice
      lessons: [
        mkLesson({ id: 'free', price_per_hour: 0 }),
        mkLesson({ id: 'unset', type: 'supervision', date: '2026-11-03' }),
        mkLesson({ id: 'agency', type: 'supervision', agency_billing_line_id: 'abl1' }),
      ],
      priceItems: mkLessonPrices().filter(p => p.billable_type !== 'lesson_supervision'),
      equipmentRentals: [mkRental({ id: 'r0', price: 0, date: '2026-11-04' }), mkRental({ id: 'r1', price: 45 })],
    })
    const t = buildToCheck(data, TODAY)
    expect(t.no_price).toHaveLength(1)
    expect(t.no_price[0].items).toEqual([
      { what: 'room', name: 'H1/F' }, { what: 'lesson', name: 'supervision 2h 03/11/2026' }, { what: 'rental', name: '04/11/2026' }])
  })

  it('the counter adds up the lists ticked only', () => {
    const data = mkData({
      bookings: [mkBooking({ check_out: '2026-12-09' })],
      lessons: [mkLesson()], priceItems: mkLessonPrices(),
      payments: [mkPayment({ id: 'x', is_verified: false, amount: 10 })],
    })
    const t = buildToCheck(data, TODAY)
    const v = applyConfirmations(t, [], data.payments)
    expect(countToCheck(v, ALL_TO_CHECK)).toBe(2)
    expect(countToCheck(v, ['unverified'])).toBe(1)
    expect(countToCheck(v, [])).toBe(0)
  })

  it('presets: « Every day » by default, recognised whatever the order', () => {
    expect(DEFAULT_TO_CHECK).toEqual(['unverified', 'left_owing', 'soon_no_payment'])
    expect(matchingPreset(['soon_no_payment', 'unverified', 'left_owing'])).toBe('daily')
    expect(matchingPreset(ALL_TO_CHECK)).toBe('all')
    expect(matchingPreset(['unverified'])).toBeNull()
    expect(new Set(TO_CHECK_PRESETS.map(p => p.id)).size).toBe(TO_CHECK_PRESETS.length)
  })

  it('San Martinho (billed externally): priced by its external stay, flagged once only when none is entered', () => {
    const sm = mkAccommodation({ id: 'sm', name: 'San Martinho', external_billing: true })
    const own = mkAccommodation({ id: 'own', name: 'Own accommodation', guest_arranged: true })
    const rooms = [mkRoom({ id: 'sm1', accommodation_id: 'sm', name: 'SM-1' }), mkRoom({ id: 'sm2', accommodation_id: 'sm', name: 'SM-2' }),
      mkRoom({ id: 'o1', accommodation_id: 'own', name: 'Own' })]
    const base = {
      accommodations: [sm, own], rooms, roomRates: [],
      bookings: [mkBooking({ id: 'a' }), mkBooking({ id: 'b' })],
      bookingRooms: [mkBookingRoom({ booking_id: 'a', room_id: 'sm1' }), mkBookingRoom({ booking_id: 'b', room_id: 'sm1' }),
        mkBookingRoom({ booking_id: 'b', room_id: 'sm2' }), mkBookingRoom({ booking_id: 'b', room_id: 'o1' })],
      externalAccommodationBkgs: [mkExternalBooking({ booking_id: 'a', accommodation_id: 'sm' })],
    }
    const t = buildToCheck(mkData(base), TODAY)
    expect(t.no_price.map(x => [x.booking.id, x.items])).toEqual([['b', [{ what: 'stay', name: 'San Martinho' }]]])
  })

  it('confirmed by hand: leaves the counter while it still says the same, comes back when it changes', () => {
    const data = mkData({
      bookings: [mkBooking({ id: '11111111-1111-1111-1111-111111111111', check_out: '2026-12-09' })],
      lessons: [mkLesson({ booking_id: '11111111-1111-1111-1111-111111111111' })], priceItems: mkLessonPrices(),
    })
    const conf = (fingerprint: string): ToCheckConfirmation =>
      ({ key: 'left_owing:11111111-1111-1111-1111-111111111111', fingerprint, note: 'pays tomorrow', confirmed_at: '2026-12-15T10:00:00Z' })
    const t = buildToCheck(data, TODAY)
    const same = applyConfirmations(t, [conf('120.00')], [])
    expect(same.left_owing.open).toEqual([])
    expect(same.left_owing.confirmed[0].conf?.note).toBe('pays tomorrow')
    expect(countToCheck(same, ['left_owing'])).toBe(0)
    const changed = applyConfirmations(t, [conf('80.00')], [])
    expect(changed.left_owing.open).toHaveLength(1)
    expect(changed.left_owing.open[0].conf?.note).toBe('pays tomorrow')   // shown as « changed since »
  })

  it('payments verified or reviewed from the tab are listed as confirmed, for Undo', () => {
    const payments = [
      mkPayment({ id: 'v', is_verified: true }), mkPayment({ id: 'w', is_verified: true }),
      mkPayment({ id: 'r', is_verified: true, needs_review: false }), mkPayment({ id: 'u', is_verified: false }),
    ]
    const confs: ToCheckConfirmation[] = [
      { key: 'verify:v', fingerprint: null, note: 'seen on N26', confirmed_at: '2026-12-15T10:00:00Z' },
      { key: 'review:r', fingerprint: null, note: null, confirmed_at: '2026-12-15T11:00:00Z' },
      { key: 'verify:u', fingerprint: null, note: 'old', confirmed_at: '2026-12-14T11:00:00Z' },  // unverified since
    ]
    const v = applyConfirmations(buildToCheck(mkData({ payments }), TODAY), confs, payments)
    expect(v.unverified.confirmed.map(r => r.item.id)).toEqual(['v'])
    expect(v.unverified.open.map(r => [r.item.id, r.conf?.note])).toEqual([['u', 'old']])
    expect(v.review.confirmed.map(r => r.item.id)).toEqual(['r'])
  })
})

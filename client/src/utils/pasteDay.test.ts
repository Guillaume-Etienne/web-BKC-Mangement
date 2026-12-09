import { describe, it, expect } from 'vitest'
import { planPasteDay, momentOfTime, type PasteContext, type SourceLesson, type SourceRental } from './pasteDay'

const ctx = (over: Partial<PasteContext> = {}): PasteContext => ({
  date: '2026-12-10',
  presentIds: new Set(['p1', 'p2', 'p3']),
  bookingOf: id => ({ p1: 'b1', p2: 'b1', p3: 'b2', pw: 'bw' } as Record<string, string>)[id] ?? '',
  isWalkInBooking: id => id === 'bw',
  existingLessons: [],
  existingRentals: [],
  lessonPrice: () => 55,
  instructorPay: () => 20,
  rentalListPrice: (_t, slot) => (slot === 'full_day' ? 60 : 35),
  ...over,
})

const lesson = (over: Partial<SourceLesson> = {}): SourceLesson => ({
  label: 'Ana 09:00', start_time: '09:00:00', duration_hours: 2, type: 'private', instructor_id: 'i1',
  participant_ids: ['p1'], notes: null, kite_id: null, board_id: null, ...over,
})
const rental = (over: Partial<SourceRental> = {}): SourceRental => ({
  label: 'Kite', slot: 'morning', rental_type: 'kite', equipment_id: 'k1', board_equipment_id: null,
  participant_id: 'p1', price: 30, notes: null, ...over,
})

describe('momentOfTime', () => {
  it('cuts the day at 12:00 and 18:00', () => {
    expect([momentOfTime('09:00'), momentOfTime('12:00'), momentOfTime('17:59'), momentOfTime('18:00')])
      .toEqual(['morning', 'afternoon', 'afternoon', 'evening'])
  })
})

describe('planPasteDay — lessons', () => {
  it('re-dates a lesson, re-freezes both scales and takes the booking from the first guest', () => {
    const plan = planPasteDay([lesson({ participant_ids: ['p3'] })], [], ctx())
    expect(plan.lessons).toHaveLength(1)
    expect(plan.lessons[0]).toMatchObject({ date: '2026-12-10', booking_id: 'b2', price_per_hour: 55, instructor_rate: 20 })
    expect(plan.lessons[0]).not.toHaveProperty('id')
    expect(plan.lessons[0]).not.toHaveProperty('agency_billing_line_id')
  })

  it('drops guests who are not there, keeps the lesson if someone remains', () => {
    const plan = planPasteDay([lesson({ type: 'group', participant_ids: ['p1', 'gone'] })], [], ctx())
    expect(plan.lessons[0].participant_ids).toEqual(['p1'])
  })

  it('skips a lesson nobody attends, with the reason', () => {
    const plan = planPasteDay([lesson({ participant_ids: ['gone'] })], [], ctx())
    expect(plan.lessons).toHaveLength(0)
    expect(plan.skipped[0]).toContain('nobody')
  })

  it('skips walk-in visits and Forecast walk-ins', () => {
    const c = ctx({ presentIds: new Set(['p1', 'pw']) })
    const plan = planPasteDay([lesson({ participant_ids: ['pw'] }), lesson({ walkIn: true, participant_ids: [] })], [], c)
    expect(plan.lessons).toHaveLength(0)
    expect(plan.skipped).toHaveLength(2)
  })

  it('does not duplicate a lesson already in the day, nor twice in one paste', () => {
    const existing = [{ instructor_id: 'i1', start_time: '09:00:00', participant_ids: ['p1'], kite_id: null, board_id: null }]
    expect(planPasteDay([lesson()], [], ctx({ existingLessons: existing })).lessons).toHaveLength(0)
    expect(planPasteDay([lesson(), lesson()], [], ctx()).lessons).toHaveLength(1)
  })

  it('hands the lessons already planned to the pricing, so tiers see them', () => {
    const seen: number[] = []
    const c = ctx({ lessonPrice: (_t, _p, _d, added) => { seen.push(added.length); return 55 } })
    planPasteDay([lesson({ start_time: '09:00' }), lesson({ start_time: '14:00' })], [], c)
    expect(seen).toEqual([0, 1])
  })

  it('keeps wing, forces supervision back to kite, omits discipline for kite', () => {
    const plan = planPasteDay([
      lesson({ start_time: '09:00', discipline: 'wing' }),
      lesson({ start_time: '11:00', type: 'supervision', discipline: 'wing' }),
      lesson({ start_time: '14:00' }),
    ], [], ctx())
    expect(plan.lessons[0].discipline).toBe('wing')
    expect(plan.lessons[1]).not.toHaveProperty('discipline')
    expect(plan.lessons[2]).not.toHaveProperty('discipline')
  })

  it('drops gear already out at that moment, keeps it otherwise', () => {
    const existing = [{ instructor_id: 'i9', start_time: '10:00', participant_ids: ['p3'], kite_id: 'k1', board_id: null }]
    const plan = planPasteDay(
      [lesson({ kite_id: 'k1', board_id: 'b1' }), lesson({ start_time: '14:00', kite_id: 'k1' })],
      [], ctx({ existingLessons: existing }),
    )
    expect(plan.lessons[0]).toMatchObject({ kite_id: null, board_id: 'b1' })
    expect(plan.lessons[1].kite_id).toBe('k1')   // afternoon: free
    expect(plan.gearDropped).toBe(1)
  })

  it('keeps per-rider gear only for the riders who are there', () => {
    const plan = planPasteDay([lesson({
      type: 'group', participant_ids: ['p1', 'gone'],
      rider_gear: [
        { participant_id: 'p1', kite_id: 'k1', board_id: 'b1' },
        { participant_id: 'gone', kite_id: 'k2', board_id: 'b2' },
      ],
    })], [], ctx())
    expect(plan.lessons[0].rider_gear).toEqual([{ lesson_id: '', participant_id: 'p1', kite_id: 'k1', board_id: 'b1' }])
    expect(plan.lessons[0].kite_id).toBe('k1')
  })
})

describe('planPasteDay — rentals', () => {
  it('keeps the agreed price, re-freezes the grid price, drops the client note', () => {
    const plan = planPasteDay([], [rental({ price: 30 })], ctx())
    expect(plan.rentals[0]).toMatchObject({ date: '2026-12-10', price: 30, list_price: 35, participant_id: 'p1', booking_id: 'b1' })
    expect(plan.rentals[0]).not.toHaveProperty('client_note')
    expect(plan.rentals[0]).not.toHaveProperty('agency_billing_line_id')
  })

  it('uses the grid price when the source has none (Forecast)', () => {
    expect(planPasteDay([], [rental({ price: null })], ctx()).rentals[0].price).toBe(35)
  })

  it('skips a guest who is not there, a walk-in and a rental without guest', () => {
    const c = ctx({ presentIds: new Set(['p1', 'pw']) })
    const plan = planPasteDay([], [rental({ participant_id: 'p3' }), rental({ participant_id: 'pw' }), rental({ participant_id: null })], c)
    expect(plan.rentals).toHaveLength(0)
    expect(plan.skipped).toHaveLength(3)
  })

  it('does not duplicate, and does not give the same board to two people', () => {
    const existing = [{ slot: 'morning' as const, participant_id: 'p1', equipment_id: 'k1', board_equipment_id: null, rental_type: 'kite' as const }]
    expect(planPasteDay([], [rental()], ctx({ existingRentals: existing })).rentals).toHaveLength(0)

    const plan = planPasteDay([], [
      rental({ participant_id: 'p1', equipment_id: 'k1' }),
      rental({ participant_id: 'p2', equipment_id: 'k1' }),
    ], ctx())
    expect(plan.rentals.map(r => r.equipment_id)).toEqual(['k1', null])
    expect(plan.gearDropped).toBe(1)
  })

  it('a full-day rental blocks both halves of the day', () => {
    const plan = planPasteDay([], [
      rental({ slot: 'full_day', equipment_id: 'k1' }),
      rental({ slot: 'afternoon', participant_id: 'p2', equipment_id: 'k1' }),
    ], ctx())
    expect(plan.rentals[1].equipment_id).toBeNull()
  })

  it('omits board_equipment_id when there is none (unmigrated base)', () => {
    expect(planPasteDay([], [rental()], ctx()).rentals[0]).not.toHaveProperty('board_equipment_id')
    expect(planPasteDay([], [rental({ board_equipment_id: 'bd1' })], ctx()).rentals[0].board_equipment_id).toBe('bd1')
  })
})

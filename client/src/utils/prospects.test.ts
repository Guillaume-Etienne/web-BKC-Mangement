import { describe, expect, it } from 'vitest'
import type { Enquiry } from '../types/database'
import { TO_PLACE_ID, dropPatch, isDated, nightlyRooms, openProspects, rivalOf, stackLanes, toProspect, type DatedProspect } from './prospects'

const NOW = new Date('2026-12-25T10:00:00Z')
const mk = (o: Partial<Enquiry> = {}): Enquiry => ({
  id: 'e1', created_at: '', channel: 'manual', name: 'A', email: null, phone: null, language: 'en', message: null,
  source_id: null, source_other: null, party_size: 2, arrival_month: null, wants_lessons: false, wants_rental: false,
  wants_accommodation: true, budget_eur: null, status: 'talking', lost_reason: null, last_contact_at: '2026-12-24T10:00:00Z',
  client_id: null, booking_id: null, form_submission_id: null, crm_synced_at: null, crm_error: null, ...o,
})
const dated = (o: Partial<Enquiry> = {}): DatedProspect => {
  const p = toProspect(mk({ arrival_date: '2027-02-02', departure_date: '2027-02-04', ...o }), NOW)
  if (!isDated(p)) throw new Error('not dated')
  return p
}

describe('toProspect', () => {
  it('works on a row read before the migration', () => {
    expect(toProspect(mk({ party_size: 5 }), NOW)).toMatchObject({ rooms: 3, from: null, placed: [], counted: true })
  })
  it('keeps a large group unplaced and uncounted, unless ticked', () => {
    expect(toProspect(mk({ party_size: 12, planned_rooms: ['r1'] }), NOW)).toMatchObject({ group: true, counted: false, placed: [] })
    expect(toProspect(mk({ party_size: 12, count_in_forecast: true }), NOW).counted).toBe(true)
  })
})

describe('openProspects', () => {
  it('drops the settled, the booked and the past ones', () => {
    const ids = openProspects([
      mk({ id: 'won', status: 'won' }), mk({ id: 'booked', booking_id: 'b' }),
      mk({ id: 'past', arrival_month: '2026-11' }),
      mk({ id: 'gone', arrival_date: '2026-12-01', departure_date: '2026-12-25' }),
      mk({ id: 'month', arrival_month: '2026-12' }), mk({ id: 'unknown' }),
      mk({ id: 'dated', arrival_date: '2027-01-03', departure_date: '2027-01-09' }),
    ], '2026-12-25', NOW).map(p => p.id)
    expect(ids).toHaveLength(3)
    expect(ids[0]).toBe('dated')
    expect(ids).toEqual(expect.arrayContaining(['month', 'unknown']))
  })
})

describe('overlaps', () => {
  it('a same-day changeover is not a rival; one shared night is', () => {
    const a = dated({ id: 'a', planned_rooms: ['r1'] })
    const next = dated({ id: 'b', planned_rooms: ['r1'], arrival_date: '2027-02-04', departure_date: '2027-02-08' })
    const over = dated({ id: 'c', planned_rooms: ['r1'], arrival_date: '2027-02-03', departure_date: '2027-02-08' })
    expect(rivalOf(a, 'r1', [a, next])).toBeNull()
    expect(rivalOf(a, 'r1', [a, next, over])?.id).toBe('c')
    const s = stackLanes([a, over], [{ from: '2027-02-01', to: '2027-02-03' }])
    expect([s.lanes.get('a'), s.lanes.get('c'), s.count]).toEqual([1, 0, 2])
  })
})

describe('nightlyRooms', () => {
  const base = { startISO: '2027-02-01', totalDays: 4, rooms: [{ id: 'r1' }, { id: 'r2', closed: new Set([0]) }], stays: [], unassigned: [], prospects: [] }
  it('counts nights, not the departure day, and skips closed rooms', () => {
    expect(nightlyRooms({ ...base, stays: [{ roomId: 'r1', from: '2027-02-02', to: '2027-02-03' }] }).left).toEqual([1, 1, 2, 2])
  })
  it('a booking without a room still takes one', () => {
    expect(nightlyRooms({ ...base, unassigned: [{ from: '2027-01-20', to: '2027-02-03' }] }).left).toEqual([0, 1, 2, 2])
  })
  it('goes negative when prospects need more than is left', () => {
    expect(nightlyRooms({ ...base, prospects: [dated({ party_size: 6 })] }).ifAll).toEqual([1, -1, -1, 2])
  })
  it('ignores uncounted groups and rooms that are not ours', () => {
    const p = [dated({ party_size: 12 }), dated({ planned_rooms: ['hotel'] })]
    expect(nightlyRooms({ ...base, prospects: p }).ifAll).toEqual([1, 2, 2, 2])
  })
})

describe('dropPatch', () => {
  it('places, moves and takes back a room', () => {
    expect(dropPatch(dated(), 0, `${TO_PLACE_ID}#0`, 'r1')).toEqual({ planned_rooms: ['r1'] })
    expect(dropPatch(dated({ party_size: 4, planned_rooms: ['r1', 'r2'] }), 0, 'r1', 'r3')).toEqual({ planned_rooms: ['r3', 'r2'] })
    expect(dropPatch(dated({ planned_rooms: ['r1'] }), 0, 'r1', TO_PLACE_ID)).toEqual({ planned_rooms: [] })
    expect(dropPatch(dated({ party_size: 4, planned_rooms: ['r1'] }), 0, `${TO_PLACE_ID}#1`, 'r1')).toBe('already')
    expect(dropPatch(dated(), 0, `${TO_PLACE_ID}#0`, TO_PLACE_ID)).toBeNull()
  })
  it('only approximate dates slide, and the month follows', () => {
    expect(dropPatch(dated(), 3, 'x', null)).toBeNull()
    expect(dropPatch(dated({ dates_approx: true }), 27, 'x', null))
      .toEqual({ arrival_date: '2027-03-01', departure_date: '2027-03-03', arrival_month: '2027-03' })
  })
})

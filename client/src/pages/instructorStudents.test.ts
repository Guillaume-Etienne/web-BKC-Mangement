import { describe, it, expect } from 'vitest'
import { buildStudentCards, shownHours, prepaidCheck, type StudentRow, type MyLesson } from './instructorStudents'

const TODAY = '2026-12-04'
const row = (pid: string, bid: string, check_in: string, check_out: string, extra: Partial<StudentRow> = {}): StudentRow => ({
  participant_id: pid, booking_id: bid, check_in, check_out,
  other_private: 0, other_group: 0, other_supervision: 0, other_kite: 0, other_wing: 0,
  package_hours: 0, package_used: 0, ...extra,
})
const lesson = (id: string, date: string, type: MyLesson['type'], hours: number, pids: string[], wing = false): MyLesson =>
  ({ id, date, start: '10:00', end: '12:00', type, hours, wing, participant_ids: pids })
const names: Record<string, string> = { anna: 'Anna Durand', paul: 'Paul Durand', marc: 'Marc Leroy', lea: 'Léa Martin', zoe: 'Zoé Petit' }
const nameOf = (id: string) => names[id] ?? '—'

describe('buildStudentCards', () => {
  const rows = [
    row('anna', 'B1', '2026-11-28', '2026-12-05', { other_private: 2, other_kite: 2, package_hours: 10, package_used: 8 }),
    row('paul', 'B1', '2026-11-28', '2026-12-05'),
    row('marc', 'B2', '2026-12-01', '2026-12-15'),
    row('lea',  'B3', '2026-11-10', '2026-11-20'),
    row('zoe',  'B4', '2026-12-10', '2026-12-20'),   // not arrived
  ]
  const lessons = [
    lesson('l1', '2026-11-29', 'group', 2, ['anna', 'paul']),
    lesson('l2', '2026-11-30', 'private', 2, ['anna']),
    lesson('l3', '2026-12-02', 'private', 1.5, ['marc'], true),
    lesson('l4', '2026-11-12', 'private', 2, ['lea']),
  ]
  const intents = [
    { participant_id: 'anna', kind: 'kite' as const, prepaid_hours: 6 },
    { participant_id: 'paul', kind: 'kite' as const, prepaid_hours: null },
  ]
  const s = buildStudentCards(rows, lessons, intents, nameOf, TODAY)

  it('sorts bookings into leaving soon / on site / gone, skipping the ones not arrived', () => {
    expect(s.soon.map(c => c.bookingId)).toEqual(['B1'])
    expect(s.onsite.map(c => c.bookingId)).toEqual(['B2'])
    expect(s.gone.map(c => c.bookingId)).toEqual(['B3'])
    expect(s.soon[0].daysLeft).toBe(1)
    expect(s.gone[0].daysLeft).toBe(-14)
  })

  it('one card per booking, one line per person, my hours split by type and discipline', () => {
    const b1 = s.soon[0]
    expect(b1.people.map(p => p.name)).toEqual(['Anna Durand', 'Paul Durand'])
    const anna = b1.people[0]
    expect(anna.mine.byType).toEqual({ private: 2, group: 2, supervision: 0 })
    expect(anna.mine.kite).toBe(4)
    expect(anna.other.kite).toBe(2)
    expect(s.onsite[0].people[0].mine.wing).toBe(1.5)
  })

  it('prepaid comes from Outlook, null when none was entered', () => {
    const [anna, paul] = s.soon[0].people
    expect(anna.prepaid).toEqual({ kite: 6, wing: null })
    expect(paul.prepaid).toEqual({ kite: null, wing: null })
  })

  it('lists my lessons with these people once, in date order; package of the booking', () => {
    expect(s.soon[0].lessons.map(l => l.id)).toEqual(['l1', 'l2'])
    expect(s.soon[0].pkg).toEqual({ included: 10, used: 8 })
    expect(s.onsite[0].pkg).toBeNull()
  })

  it('a departure up to 3 days away is "leaving soon", today included', () => {
    const t = buildStudentCards([
      row('a', 'X', '2026-12-01', '2026-12-04'), row('b', 'Y', '2026-12-01', '2026-12-07'),
      row('c', 'Z', '2026-12-01', '2026-12-08'),
    ], [], [], nameOf, TODAY)
    expect(t.soon.map(c => c.bookingId)).toEqual(['X', 'Y'])
    expect(t.onsite.map(c => c.bookingId)).toEqual(['Z'])
  })
})

describe('shownHours / prepaidCheck', () => {
  const p = {
    id: 'anna', name: 'Anna',
    mine:  { byType: { private: 2, group: 2, supervision: 0 }, kite: 4, wing: 0 },
    other: { byType: { private: 2, group: 0, supervision: 0 }, kite: 2, wing: 0 },
    prepaid: { kite: 6, wing: null },
  }
  it('the switch adds the other instructors, or not', () => {
    expect(shownHours(p, false).kite).toBe(4)
    expect(shownHours(p, true)).toEqual({ byType: { private: 4, group: 2, supervision: 0 }, kite: 6, wing: 0 })
  })
  it('compares given and prepaid', () => {
    expect(prepaidCheck(6, 6)).toEqual({ state: 'ok', diff: 0 })
    expect(prepaidCheck(4, 6)).toEqual({ state: 'left', diff: 2 })
    expect(prepaidCheck(7.5, 6)).toEqual({ state: 'over', diff: 1.5 })
  })
})

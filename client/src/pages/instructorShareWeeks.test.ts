import { describe, it, expect } from 'vitest'
import { mondayOf, normalizeName, namesMatch, groupByWeek, defaultOpenWeek } from './instructorShareWeeks'

describe('mondayOf', () => {
  it('Monday stays Monday, Sunday goes back 6 days', () => {
    expect(mondayOf('2026-11-30')).toBe('2026-11-30')   // Monday
    expect(mondayOf('2026-12-03')).toBe('2026-11-30')   // Thursday
    expect(mondayOf('2026-12-06')).toBe('2026-11-30')   // Sunday
    expect(mondayOf('2027-01-01')).toBe('2026-12-28')   // across the year
  })
})

describe('search', () => {
  it('ignores case, accents and spaces', () => {
    expect(normalizeName('  Élodie  Gâté ')).toBe('elodie gate')
    expect(namesMatch(['Élodie Gâté'], 'elo')).toBe(true)
    expect(namesMatch(['Anna Durand', 'Paul Durand'], 'PAUL')).toBe(true)
    expect(namesMatch(['Anna Durand'], 'marc')).toBe(false)
  })
  it('an empty query matches everything, even a lesson without names', () => {
    expect(namesMatch([], '  ')).toBe(true)
    expect(namesMatch([], 'a')).toBe(false)
  })
})

describe('groupByWeek', () => {
  const L = (id: string, date: string, start: string, type: 'private' | 'group' | 'supervision', hours: number) =>
    ({ id, date, start, type, hours })

  it('newest week first, newest day first, lessons of a day in time order', () => {
    const weeks = groupByWeek([
      L('a', '2026-11-24', '09:00', 'private', 2),
      L('b', '2026-12-02', '14:00', 'group', 2),
      L('c', '2026-12-02', '09:00', 'private', 1.5),
      L('d', '2026-12-01', '10:00', 'supervision', 1),
    ], '2026-09-01', '2027-08-31')
    expect(weeks.map(w => w.key)).toEqual(['2026-11-30', '2026-11-23'])
    expect(weeks[0].days.map(d => d.date)).toEqual(['2026-12-02', '2026-12-01'])
    expect(weeks[0].days[0].items.map(i => i.id)).toEqual(['c', 'b'])
    expect(weeks[0].days[0].hours).toBe(3.5)
    expect(weeks[0].hours).toEqual({ private: 1.5, group: 2, supervision: 1 })
    expect(weeks[0].count).toBe(3)
  })

  it('a week cut by the month shows the clipped range', () => {
    const [w] = groupByWeek([L('a', '2026-12-02', '09:00', 'private', 2)], '2026-12-01', '2026-12-31')
    expect(w.key).toBe('2026-11-30')
    expect(w.from).toBe('2026-12-01')
    expect(w.to).toBe('2026-12-06')
  })
})

describe('defaultOpenWeek', () => {
  const weeks = [{ key: '2026-12-07' }, { key: '2026-11-30' }, { key: '2026-11-23' }]
  it('opens the current week when it is listed', () => {
    expect(defaultOpenWeek(weeks, '2026-12-03')).toBe('2026-11-30')
  })
  it('otherwise the latest week not in the future', () => {
    expect(defaultOpenWeek([{ key: '2026-12-07' }, { key: '2026-11-23' }], '2026-12-03')).toBe('2026-11-23')
  })
  it('only future weeks → the nearest one', () => {
    expect(defaultOpenWeek([{ key: '2026-12-14' }, { key: '2026-12-07' }], '2026-12-03')).toBe('2026-12-07')
  })
  it('nothing listed → null', () => {
    expect(defaultOpenWeek([], '2026-12-03')).toBeNull()
  })
})

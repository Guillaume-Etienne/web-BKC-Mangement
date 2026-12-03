// Pure helpers of the instructor page (InstructorSharePage): week grouping and
// student search. Kept out of the component so they can be tested.
import type { LessonType } from '../types/database'
import { addDaysISO, fromISODate, type ISODate } from '../utils/dates'

export type Hours = Record<LessonType, number>
export const emptyHours = (): Hours => ({ private: 0, group: 0, supervision: 0 })

/** Monday of the week holding `iso` (weeks run Monday → Sunday). */
export function mondayOf(iso: ISODate): ISODate {
  const dow = fromISODate(iso).getDay()          // 0 = Sunday
  return addDaysISO(iso, dow === 0 ? -6 : 1 - dow)
}

/** Lower case, accents and extra spaces removed: "  Élodie " → "elodie". */
export function normalizeName(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Does any of the names contain the query? An empty query matches everything. */
export function namesMatch(names: string[], query: string): boolean {
  const q = normalizeName(query)
  if (!q) return true
  return names.some(n => normalizeName(n).includes(q))
}

export interface WeekItem { id: string; date: ISODate; start: string; type: LessonType; hours: number }

export interface WeekGroup<T extends WeekItem> {
  /** Monday of the week: stable key, whatever the period clips. */
  key: ISODate
  /** Shown range: the week clipped to the period (a month cuts weeks in two). */
  from: ISODate
  to: ISODate
  hours: Hours
  count: number
  /** Newest day first; inside a day, in time order. */
  days: { date: ISODate; hours: number; items: T[] }[]
}

/** Lessons grouped by week, newest week first. */
export function groupByWeek<T extends WeekItem>(items: T[], periodFrom: ISODate, periodTo: ISODate): WeekGroup<T>[] {
  const weeks = new Map<ISODate, WeekGroup<T>>()
  for (const it of items) {
    const key = mondayOf(it.date)
    let w = weeks.get(key)
    if (!w) {
      const sunday = addDaysISO(key, 6)
      w = {
        key,
        from: key < periodFrom ? periodFrom : key,
        to: sunday > periodTo ? periodTo : sunday,
        hours: emptyHours(), count: 0, days: [],
      }
      weeks.set(key, w)
    }
    w.hours[it.type] += it.hours
    w.count++
    let d = w.days.find(x => x.date === it.date)
    if (!d) { d = { date: it.date, hours: 0, items: [] }; w.days.push(d) }
    d.hours += it.hours
    d.items.push(it)
  }
  for (const w of weeks.values()) {
    w.days.sort((a, b) => b.date.localeCompare(a.date))
    for (const d of w.days) d.items.sort((a, b) => a.start.localeCompare(b.start))
  }
  return [...weeks.values()].sort((a, b) => b.key.localeCompare(a.key))
}

/** Week open by default: the current one if listed, otherwise the most recent. */
export function defaultOpenWeek(weeks: { key: ISODate }[], today: ISODate): ISODate | null {
  const current = mondayOf(today)
  if (weeks.some(w => w.key === current)) return current
  // Newest first: the first week not after today, else the earliest upcoming one.
  return weeks.find(w => w.key <= current)?.key ?? weeks[weeks.length - 1]?.key ?? null
}

// "Students" tab of the instructor page: the point per student before they leave.
// Pure: built from the instructor's own lessons (readable with the link) and the rows of
// instructor_students() (migration 2026-12-04: departure date, OTHER instructors' totals,
// agency package hours). Kept out of the component so it can be tested.
import type { LessonType } from '../types/database'
import { daysBetween, type ISODate } from '../utils/dates'
import { type Hours, emptyHours } from './instructorShareWeeks'

/** One row of instructor_students(), numbers already parsed. */
export interface StudentRow {
  participant_id: string
  booking_id: string
  check_in: ISODate
  check_out: ISODate
  other_private: number
  other_group: number
  other_supervision: number
  other_kite: number
  other_wing: number
  package_hours: number
  package_used: number
}

export interface MyLesson {
  id: string; date: ISODate; start: string; end: string
  type: LessonType; hours: number; wing: boolean; participant_ids: string[]
}

export interface PrepaidIntent { participant_id: string; kind: 'kite' | 'wing'; prepaid_hours: number | null }

/** Hours of one person, split both ways (a lesson counts once in each split). */
export interface HoursSplit { byType: Hours; kite: number; wing: number }
const emptySplit = (): HoursSplit => ({ byType: emptyHours(), kite: 0, wing: 0 })

export interface PersonPoint {
  id: string
  name: string
  mine: HoursSplit
  /** Given by other instructors: totals only, the function never says who. */
  other: HoursSplit
  /** Prepaid hours entered in Outlook, per discipline; null = none entered. */
  prepaid: { kite: number | null; wing: number | null }
}

export type Section = 'soon' | 'onsite' | 'gone'

export interface BookingCard {
  bookingId: string
  checkIn: ISODate
  checkOut: ISODate
  section: Section
  /** Days from today to departure (0 = leaves today, negative = already left). */
  daysLeft: number
  people: PersonPoint[]
  /** My lessons with at least one of these people, in date order. */
  lessons: MyLesson[]
  /** Agency package of the booking (one shared pool, all instructors), or null. */
  pkg: { included: number; used: number } | null
}

/** "Leaving soon" = departure within this many days (decision gui 2026-12-04). */
export const LEAVING_SOON_DAYS = 3

export function buildStudentCards(
  rows: StudentRow[],
  lessons: MyLesson[],
  intents: PrepaidIntent[],
  nameOf: (participantId: string) => string,
  today: ISODate,
): Record<Section, BookingCard[]> {
  const out: Record<Section, BookingCard[]> = { soon: [], onsite: [], gone: [] }
  const byBooking = new Map<string, StudentRow[]>()
  for (const r of rows) {
    if (r.check_in > today) continue                // not arrived yet: Outlook covers them
    const list = byBooking.get(r.booking_id) ?? []
    list.push(r)
    byBooking.set(r.booking_id, list)
  }
  for (const [bookingId, list] of byBooking) {
    const first = list[0]
    const ids = new Set(list.map(r => r.participant_id))
    const people: PersonPoint[] = list.map(r => {
      const mine = emptySplit()
      for (const l of lessons) {
        if (!l.participant_ids.includes(r.participant_id)) continue
        mine.byType[l.type] += l.hours
        if (l.wing) mine.wing += l.hours; else mine.kite += l.hours
      }
      const prepaidOf = (kind: 'kite' | 'wing') => {
        const own = intents.filter(i => i.participant_id === r.participant_id && i.kind === kind && i.prepaid_hours != null)
        return own.length ? own.reduce((s, i) => s + (i.prepaid_hours ?? 0), 0) : null
      }
      return {
        id: r.participant_id,
        name: nameOf(r.participant_id),
        mine,
        other: {
          byType: { private: r.other_private, group: r.other_group, supervision: r.other_supervision },
          kite: r.other_kite, wing: r.other_wing,
        },
        prepaid: { kite: prepaidOf('kite'), wing: prepaidOf('wing') },
      }
    }).sort((a, b) => a.name.localeCompare(b.name))
    const daysLeft = daysBetween(today, first.check_out)
    const section: Section = daysLeft < 0 ? 'gone' : daysLeft <= LEAVING_SOON_DAYS ? 'soon' : 'onsite'
    out[section].push({
      bookingId, checkIn: first.check_in, checkOut: first.check_out, section, daysLeft, people,
      lessons: lessons.filter(l => l.participant_ids.some(p => ids.has(p)))
        .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)),
      pkg: first.package_hours > 0 ? { included: first.package_hours, used: first.package_used } : null,
    })
  }
  const byDeparture = (a: BookingCard, b: BookingCard) => a.checkOut.localeCompare(b.checkOut)
  out.soon.sort(byDeparture)
  out.onsite.sort(byDeparture)
  out.gone.sort((a, b) => byDeparture(b, a))       // most recent departure first
  return out
}

/** What the reader sees: my hours, or mine + the other instructors' (the switch). */
export function shownHours(p: PersonPoint, withOthers: boolean): HoursSplit {
  if (!withOthers) return p.mine
  const t = emptyHours()
  for (const k of Object.keys(t) as LessonType[]) t[k] = p.mine.byType[k] + p.other.byType[k]
  return { byType: t, kite: p.mine.kite + p.other.kite, wing: p.mine.wing + p.other.wing }
}

/** Given hours against the prepaid ones: matching, still to give, or given beyond. */
export function prepaidCheck(given: number, prepaid: number): { state: 'ok' | 'left' | 'over'; diff: number } {
  const diff = Math.round((prepaid - given) * 100) / 100
  if (Math.abs(diff) < 0.01) return { state: 'ok', diff: 0 }
  return diff > 0 ? { state: 'left', diff } : { state: 'over', diff: -diff }
}

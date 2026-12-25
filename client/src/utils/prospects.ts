// Prospects on the planning (gui, 2026-12-25): where the people still being
// negotiated with WOULD sleep. Read from the enquiries, drawn over the
// accommodation grid behind a switch. Never a booking: nothing here blocks a
// room, reaches the accounts or shows on a shared page.
import type { Enquiry } from '../types/database'
import { addDaysISO, daysBetween } from './dates'
import { isSettled, silenceDays } from './enquiries'

/** The "to place" block at the top of the grid, as a drop target. */
export const TO_PLACE_ID = '__to_place__'
/** From this many people on, a prospect stays at the top as one bar and is left
 *  out of "if all come" unless ticked: one group of 40 would turn it all red. */
export const GROUP_SIZE = 10
/** Days without contact after which a bar is drawn paler. It still counts. */
export const QUIET_DAYS = 14

export interface Prospect {
  id: string
  name: string
  pax: number | null
  rooms: number
  from: string | null
  to: string | null
  approx: boolean
  serious: boolean
  counted: boolean
  group: boolean
  silence: number
  /** Rooms chosen so far, never more than `rooms`. */
  placed: string[]
  enquiry: Enquiry
}
export type DatedProspect = Prospect & { from: string; to: string }

export function defaultRooms(pax: number | null): number {
  return Math.max(1, Math.ceil((pax ?? 1) / 2))
}

export function toProspect(e: Enquiry, now: Date = new Date()): Prospect {
  const rooms = e.rooms_needed ?? defaultRooms(e.party_size)
  const group = (e.party_size ?? 0) >= GROUP_SIZE
  return {
    id: e.id, name: e.name, pax: e.party_size, rooms,
    from: e.arrival_date ?? null, to: e.departure_date ?? null,
    approx: e.dates_approx ?? false, serious: e.is_serious ?? false,
    group, counted: e.count_in_forecast ?? !group,
    silence: silenceDays(e.last_contact_at, now),
    placed: group ? [] : (e.planned_rooms ?? []).slice(0, rooms),
    enquiry: e,
  }
}

export const isDated = (p: Prospect): p is DatedProspect => !!p.from && !!p.to

/** Still open, and not about a stay that is already over. */
export function openProspects(enquiries: Enquiry[], today: string, now: Date = new Date()): Prospect[] {
  return enquiries
    .filter(e => !isSettled(e.status) && !e.booking_id)
    .filter(e => e.departure_date ? e.departure_date > today
      : e.arrival_date ? e.arrival_date >= today
      : !e.arrival_month || e.arrival_month >= today.slice(0, 7))
    .map(e => toProspect(e, now))
    .sort((a, b) => (a.from ?? '9').localeCompare(b.from ?? '9') || a.name.localeCompare(b.name))
}

interface Span { from: string; to: string }
/** Leaving and arriving the same day is not a clash. */
export const overlaps = (a: Span, b: Span) => a.from < b.to && b.from < a.to

/** Another prospect meant for the same room on some of the same nights. */
export function rivalOf(p: DatedProspect, roomId: string, all: DatedProspect[]): DatedProspect | null {
  return all.find(q => q.id !== p.id && q.placed.includes(roomId) && overlaps(p, q)) ?? null
}

/** Which line of its row each prospect takes: bookings keep the first one. */
export function stackLanes(items: DatedProspect[], bookings: Span[]): { lanes: Map<string, number>; count: number } {
  const taken: Span[][] = [[...bookings]]
  const lanes = new Map<string, number>()
  for (const p of items) {
    let l = 0
    while (taken[l]?.some(o => overlaps(o, p))) l++
    ;(taken[l] ??= []).push(p)
    lanes.set(p.id, l)
  }
  return { lanes, count: taken.length }
}

export interface NightlyInput {
  startISO: string
  totalDays: number
  /** Our own rooms, with the day indexes when they are not rented. */
  rooms: { id: string; closed?: ReadonlySet<number> }[]
  stays: { roomId: string; from: string; to: string }[]
  /** Bookings with no room yet: each will need at least one. */
  unassigned: Span[]
  prospects: DatedProspect[]
}
export interface Nightly { left: number[]; ifAll: number[] }

/** Night by night: rooms still free, and what would remain if every counted
 *  prospect came. Negative = rooms short. */
export function nightlyRooms(input: NightlyInput): Nightly {
  const { startISO, totalDays, rooms, stays, unassigned, prospects } = input
  const ours = new Set(rooms.map(r => r.id))
  const eachNight = (s: Span, fn: (i: number) => void) => {
    const z = Math.min(totalDays, daysBetween(startISO, s.to))
    for (let i = Math.max(0, daysBetween(startISO, s.from)); i < z; i++) fn(i)
  }
  const busy = Array.from({ length: totalDays }, () => new Set<string>())
  for (const s of stays) if (ours.has(s.roomId)) eachNight(s, i => busy[i].add(s.roomId))
  const left = busy.map((b, i) => rooms.filter(r => !b.has(r.id) && !r.closed?.has(i)).length)
  for (const u of unassigned) eachNight(u, i => { left[i]-- })
  const ifAll = [...left]
  for (const p of prospects) {
    if (!p.counted) continue
    // Meant for a place that is not ours (San Martinho): takes none of our rooms.
    const need = p.rooms - p.placed.filter(id => !ours.has(id)).length
    eachNight(p, i => { ifAll[i] -= need })
  }
  return { left, ifAll }
}

/** What a drop changes. `from` / `to`: a room id, or the "to place" block. */
export function dropPatch(p: DatedProspect, dayDelta: number, from: string, to: string | null): Partial<Enquiry> | 'already' | null {
  const patch: Partial<Enquiry> = {}
  if (to && !p.group) {
    const wasPlaced = !from.startsWith(TO_PLACE_ID)
    if (to === TO_PLACE_ID) {
      if (wasPlaced) patch.planned_rooms = p.placed.filter(r => r !== from)
    } else if (to !== from) {
      if (p.placed.includes(to)) return 'already'
      patch.planned_rooms = wasPlaced ? p.placed.map(r => (r === from ? to : r)) : [...p.placed, to]
    }
  }
  // Dates the client gave do not move with a clumsy drag; approximate ones do.
  if (p.approx && dayDelta !== 0) Object.assign(patch, datesPatch(addDaysISO(p.from, dayDelta), addDaysISO(p.to, dayDelta)))
  return Object.keys(patch).length ? patch : null
}

/** The month (sorting, arrival band) follows the arrival day when there is one. */
export function datesPatch(from: string | null, to: string | null): Partial<Enquiry> {
  return { arrival_date: from, departure_date: to, ...(from ? { arrival_month: from.slice(0, 7) } : {}) }
}

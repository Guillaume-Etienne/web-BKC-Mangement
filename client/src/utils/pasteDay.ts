// Daily → "Paste from another day". Pure planning of what to insert on the target
// day, so the rules are testable and the component only does the inserts.
//
// The source is either the Daily of another day (what really happened) or the
// Forecast plan of that day. Both are first reduced to the same two shapes below;
// the output is the drafts to hand to `onAddLesson` / `onAddRental` — the very same
// path as a lesson typed in Daily, so the agency-package trigger and the walk-in
// rules apply unchanged.
//
// What is NOT carried over, on purpose: ids, the agency invoice link
// (`agency_billing_line_id`, the copy would bill the same invoice line twice), the
// client note (written for one day), and every frozen price — the client rate and
// the instructor pay are re-frozen at today's scales, like a new lesson.
// What is kept: a rental's price (a discount agreed with the guest follows him).

import type { Lesson, EquipmentRental, LessonType, LessonDiscipline, LessonRiderGear, RentalSlot, RentalType } from '../types/database'
import type { ISODate } from './dates'

export interface SourceLesson {
  label: string                      // for the "not pasted" report
  start_time: string
  duration_hours: number
  type: LessonType
  instructor_id: string
  participant_ids: string[]
  notes: string | null
  kite_id: string | null
  board_id: string | null
  discipline?: LessonDiscipline
  rider_gear?: { participant_id: string; kite_id: string | null; board_id: string | null }[]
  /** Forecast walk-in (a client, no participant yet): the visit is created at export. */
  walkIn?: boolean
}

export interface SourceRental {
  label: string
  slot: RentalSlot
  rental_type: RentalType | 'free' | null
  equipment_id: string | null
  board_equipment_id: string | null
  participant_id: string | null
  /** null = no price of its own (Forecast): the grid price applies. */
  price: number | null
  notes: string | null
  walkIn?: boolean
}

export interface PasteContext {
  date: ISODate
  /** Participants who can have a lesson/rental that day (on site or in the country). */
  presentIds: Set<string>
  bookingOf: (participantId: string) => string
  isWalkInBooking: (bookingId: string) => boolean
  /** What the target day already holds. */
  existingLessons: Pick<Lesson, 'instructor_id' | 'start_time' | 'participant_ids' | 'kite_id' | 'board_id' | 'rider_gear'>[]
  existingRentals: Pick<EquipmentRental, 'slot' | 'participant_id' | 'equipment_id' | 'board_equipment_id' | 'rental_type'>[]
  /** Today's scales. `added` = lessons already planned by this paste, so tiers count them. */
  lessonPrice: (type: LessonType, participantIds: string[], discipline: LessonDiscipline, added: Omit<Lesson, 'id'>[]) => number | null
  instructorPay: (instructorId: string, type: LessonType) => number | null
  rentalListPrice: (type: RentalType | 'free', slot: RentalSlot) => number | null
}

export interface PastePlan {
  lessons: Omit<Lesson, 'id'>[]
  rentals: Omit<EquipmentRental, 'id'>[]
  /** "<who>: <why>" — one line per source row left out. */
  skipped: string[]
  /** Gear left unassigned because it is already out at that moment. */
  gearDropped: number
}

type Moment = 'morning' | 'afternoon' | 'evening'

export function momentOfTime(time: string): Moment {
  if (time < '12:00') return 'morning'
  if (time < '18:00') return 'afternoon'
  return 'evening'
}

function momentsOfRental(slot: RentalSlot): Moment[] {
  return slot === 'full_day' ? ['morning', 'afternoon'] : [slot]
}

export function planPasteDay(
  srcLessons: SourceLesson[],
  srcRentals: SourceRental[],
  ctx: PasteContext,
): PastePlan {
  const plan: PastePlan = { lessons: [], rentals: [], skipped: [], gearDropped: 0 }

  // Gear already out, per moment of the day (existing rows + what this paste adds).
  const busy: Record<Moment, Set<string>> = { morning: new Set(), afternoon: new Set(), evening: new Set() }
  const take = (moments: Moment[], ids: (string | null | undefined)[]) => {
    for (const m of moments) for (const id of ids) if (id) busy[m].add(id)
  }
  for (const l of ctx.existingLessons) {
    take([momentOfTime(l.start_time)], [l.kite_id, l.board_id, ...(l.rider_gear ?? []).flatMap(g => [g.kite_id, g.board_id])])
  }
  for (const r of ctx.existingRentals) take(momentsOfRental(r.slot), [r.equipment_id, r.board_equipment_id])

  /** The id if it is free at those moments (and takes it), else null. */
  const claim = (moments: Moment[], id: string | null | undefined): string | null => {
    if (!id) return null
    if (moments.some(m => busy[m].has(id))) { plan.gearDropped++; return null }
    take(moments, [id])
    return id
  }

  // ── Lessons ────────────────────────────────────────────────────────────────
  for (const s of srcLessons) {
    if (s.walkIn) { plan.skipped.push(`${s.label}: walk-in — export it from the Forecast`); continue }
    const ids = s.participant_ids.filter(id => ctx.presentIds.has(id))
    if (ids.length === 0) { plan.skipped.push(`${s.label}: nobody of this lesson is on site that day`); continue }
    const bookingId = ctx.bookingOf(ids[0])
    if (!bookingId) { plan.skipped.push(`${s.label}: no booking found`); continue }
    if (ctx.isWalkInBooking(bookingId)) { plan.skipped.push(`${s.label}: walk-in visit (one day only)`); continue }

    const start = s.start_time.slice(0, 5)
    const same = (l: { instructor_id: string; start_time: string; participant_ids: string[] }) =>
      l.instructor_id === s.instructor_id && l.start_time.slice(0, 5) === start && l.participant_ids.some(id => ids.includes(id))
    if (ctx.existingLessons.some(same) || plan.lessons.some(same)) {
      plan.skipped.push(`${s.label}: already there at ${start}`); continue
    }

    const m: Moment[] = [momentOfTime(s.start_time)]
    const kept = (id: string | null) => claim(m, id)
    const discipline: LessonDiscipline = s.type === 'supervision' ? 'kite' : (s.discipline ?? 'kite')
    const riderGear: LessonRiderGear[] = (s.rider_gear ?? [])
      .filter(g => ids.includes(g.participant_id))
      .map(g => ({ lesson_id: '', participant_id: g.participant_id, kite_id: kept(g.kite_id), board_id: kept(g.board_id) }))

    const draft: Omit<Lesson, 'id'> = {
      booking_id: bookingId,
      instructor_id: s.instructor_id,
      participant_ids: ids,
      date: ctx.date,
      start_time: s.start_time,
      duration_hours: s.duration_hours,
      type: s.type,
      // Only sent for wing, like the add form: a kite row omits the column.
      ...(discipline !== 'kite' && { discipline }),
      notes: s.notes,
      kite_id: riderGear.length > 0 ? (riderGear[0].kite_id) : kept(s.kite_id),
      board_id: riderGear.length > 0 ? (riderGear[0].board_id) : kept(s.board_id),
      ...(riderGear.length > 0 && { rider_gear: riderGear }),
      price_per_hour: ctx.lessonPrice(s.type, ids, discipline, plan.lessons),
      instructor_rate: ctx.instructorPay(s.instructor_id, s.type),
    }
    plan.lessons.push(draft)
  }

  // ── Rentals ────────────────────────────────────────────────────────────────
  for (const s of srcRentals) {
    if (s.walkIn || !s.participant_id) { plan.skipped.push(`${s.label}: no guest to give it to`); continue }
    if (!ctx.presentIds.has(s.participant_id)) { plan.skipped.push(`${s.label}: not on site that day`); continue }
    const bookingId = ctx.bookingOf(s.participant_id)
    if (bookingId && ctx.isWalkInBooking(bookingId)) { plan.skipped.push(`${s.label}: walk-in visit (one day only)`); continue }

    const sameRental = (r: { slot: RentalSlot; participant_id: string | null; equipment_id: string | null; rental_type?: string | null }) =>
      r.slot === s.slot && r.participant_id === s.participant_id &&
      (r.equipment_id === s.equipment_id || (r.equipment_id === null && s.equipment_id === null && (r.rental_type ?? null) === s.rental_type))
    if (ctx.existingRentals.some(sameRental) || plan.rentals.some(sameRental)) {
      plan.skipped.push(`${s.label}: already there`); continue
    }

    const m = momentsOfRental(s.slot)
    // A row from before the rental_type migration has none: keep it that way.
    const type = s.rental_type
    const list = type ? ctx.rentalListPrice(type, s.slot) : null
    plan.rentals.push({
      equipment_id: claim(m, s.equipment_id),
      booking_id: bookingId || null,
      participant_id: s.participant_id,
      date: ctx.date,
      slot: s.slot,
      price: s.price ?? list ?? 0,
      notes: s.notes,
      rental_type: type,
      ...(s.board_equipment_id !== null && { board_equipment_id: claim(m, s.board_equipment_id) }),
      list_price: list,
    })
  }

  return plan
}

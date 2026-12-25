/**
 * What an edit of a booking really changed (2026-12-25).
 *
 * Saving an edit used to rewrite everything the form holds: correcting a note
 * deleted and re-inserted the rooms, the frozen prices and the external stays,
 * and re-created a transfer that had been removed on purpose. An edit now only
 * writes the parts that differ from what the form was opened with.
 */

/** Same content, whatever the key order. The form only holds plain data. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  const ka = Object.keys(a), kb = Object.keys(b)
  return ka.length === kb.length
    && ka.every(k => k in b && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

/** The entries of `after` that differ from `before` — the columns to update. */
export function changedFields<T extends object>(before: T, after: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(after).filter(([k, v]) => !same(before[k as keyof T], v)),
  ) as Partial<T>
}

export interface EditableStay {
  check_in: string
  check_out: string
  status: string
  room_ids: string[]
  room_prices: Record<string, number>
  external_stays: Record<string, { cost: number; sell: number }>
  participants: { id: string; first_name: string }[]
  loaded_participant_ids: string[]
  amount_paid: number
}

export interface EditedParts {
  /** Dates, rooms or status moved: the room has to be free again. */
  occupancy: boolean
  rooms: boolean
  roomPrices: boolean
  externalStays: boolean
  guests: boolean
  amountPaid: boolean
}

export function editedParts(before: EditableStay, after: EditableStay): EditedParts {
  const dates = before.check_in !== after.check_in || before.check_out !== after.check_out
  const rooms = !same([...before.room_ids].sort(), [...after.room_ids].sort())
  return {
    occupancy: dates || rooms || before.status !== after.status,
    rooms,
    // Prices hang off the rooms: a new room needs its frozen price.
    roomPrices: rooms || after.room_ids.some(id => (before.room_prices[id] ?? 0) !== (after.room_prices[id] ?? 0)),
    // The stay row carries the booking's dates.
    externalStays: !same(before.external_stays, after.external_stays)
      || (dates && Object.keys(after.external_stays).length > 0),
    // A guest shown but not in the database (the main client, pre-filled when
    // the booking had nobody) is still to be written, even left untouched.
    guests: !same(before.participants, after.participants)
      || after.participants.some(p => p.first_name.trim() && !after.loaded_participant_ids.includes(p.id)),
    amountPaid: before.amount_paid !== after.amount_paid,
  }
}

/**
 * Should saving create the transfer of this leg?
 * New booking: the box is ticked. Edit: only when the box has just been ticked,
 * or the "Create transfer" button was used. A box already on without a trip is
 * often deliberate — trip deleted, or a shared taxi kept on another booking —
 * so the form points it out instead of bringing the trip back.
 */
export function shouldCreateTransfer(leg: {
  isNew: boolean
  cancelled: boolean
  tripExists: boolean
  wantedBefore: boolean
  wantedNow: boolean
  requested: boolean
}): boolean {
  if (leg.cancelled || leg.tripExists || !leg.wantedNow) return false
  return leg.isNew || !leg.wantedBefore || leg.requested
}

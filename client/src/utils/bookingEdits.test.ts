import { describe, it, expect } from 'vitest'
import { changedFields, editedParts, shouldCreateTransfer, type EditableStay } from './bookingEdits'

const STAY: EditableStay = {
  check_in: '2027-01-10', check_out: '2027-01-15', status: 'confirmed',
  room_ids: ['r1', 'r2'], room_prices: { r1: 50, r2: 60 }, external_stays: {},
  participants: [{ id: 'p1', first_name: 'Ana' }], loaded_participant_ids: ['p1'], amount_paid: 100,
}
const NOTHING = { occupancy: false, rooms: false, roomPrices: false, externalStays: false, guests: false, amountPaid: false }

describe('changedFields', () => {
  it('keeps only the columns that moved', () => {
    expect(changedFields({ notes: 'a', luggage: 2 }, { notes: 'b', luggage: 2 })).toEqual({ notes: 'b' })
    expect(changedFields<{ n: string | null }>({ n: 'a' }, { n: null })).toEqual({ n: null })
    expect(changedFields({ notes: 'a' }, { notes: 'a' })).toEqual({})
  })
})

describe('editedParts', () => {
  it('touches nothing when nothing below the booking row changed', () => {
    expect(editedParts(STAY, structuredClone(STAY))).toEqual(NOTHING)
  })
  it('does not see a room unticked then ticked again as a change', () => {
    expect(editedParts(STAY, { ...STAY, room_ids: ['r2', 'r1'], room_prices: { r2: 60, r1: 50 } })).toEqual(NOTHING)
  })
  it('a new price leaves the rooms alone', () => {
    expect(editedParts(STAY, { ...STAY, room_prices: { r1: 45, r2: 60 } })).toEqual({ ...NOTHING, roomPrices: true })
  })
  it('a new room brings its price', () => {
    expect(editedParts(STAY, { ...STAY, room_ids: ['r1'], room_prices: { r1: 50 } }))
      .toEqual({ ...NOTHING, occupancy: true, rooms: true, roomPrices: true })
  })
  it('moving the dates moves the external stay, when there is one', () => {
    const ext = { ...STAY, external_stays: { a: { cost: 10, sell: 20 } } }
    expect(editedParts(ext, { ...ext, check_out: '2027-01-16' })).toEqual({ ...NOTHING, occupancy: true, externalStays: true })
    expect(editedParts(STAY, { ...STAY, check_out: '2027-01-16' })).toEqual({ ...NOTHING, occupancy: true })
  })
  it('writes a pre-filled guest the database does not have yet', () => {
    const pre = { ...STAY, participants: [{ id: 'pre_1', first_name: 'Ana' }], loaded_participant_ids: [] }
    expect(editedParts(pre, pre).guests).toBe(true)
  })
  it('sees an edited or removed guest', () => {
    expect(editedParts(STAY, { ...STAY, participants: [{ id: 'p1', first_name: 'Anna' }] }).guests).toBe(true)
    expect(editedParts(STAY, { ...STAY, participants: [] }).guests).toBe(true)
  })
})

describe('shouldCreateTransfer', () => {
  const leg = { isNew: false, cancelled: false, tripExists: false, wantedBefore: true, wantedNow: true, requested: false }
  it('does not bring back a deleted or shared transfer on an edit', () => {
    expect(shouldCreateTransfer(leg)).toBe(false)
  })
  it('creates it when just ticked, or asked for', () => {
    expect(shouldCreateTransfer({ ...leg, wantedBefore: false })).toBe(true)
    expect(shouldCreateTransfer({ ...leg, requested: true })).toBe(true)
  })
  it('creates it for a new booking', () => {
    expect(shouldCreateTransfer({ ...leg, isNew: true })).toBe(true)
  })
  it('never doubles a trip, nor serves a cancelled booking or an unticked box', () => {
    const asked = { ...leg, requested: true }
    expect(shouldCreateTransfer({ ...asked, tripExists: true })).toBe(false)
    expect(shouldCreateTransfer({ ...asked, cancelled: true })).toBe(false)
    expect(shouldCreateTransfer({ ...asked, wantedNow: false })).toBe(false)
  })
})

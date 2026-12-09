import { describe, it, expect } from 'vitest'
import { defaultInstructorId } from './defaultInstructor'

const list = [
  { id: 'tere', first_name: 'Tere' },
  { id: 'gui', first_name: 'Gui' },
  { id: 'remi', first_name: 'Rémi' },
]

describe('defaultInstructorId', () => {
  it('picks Rémi wherever he sits in the list', () => {
    expect(defaultInstructorId(list)).toBe('remi')
  })
  it('ignores accents, case and spaces', () => {
    expect(defaultInstructorId([{ id: 'a', first_name: 'Gui' }, { id: 'r', first_name: ' REMI ' }])).toBe('r')
  })
  it('falls back to the first instructor when there is no Rémi', () => {
    expect(defaultInstructorId(list.slice(0, 2))).toBe('tere')
  })
  it('is empty when there is no instructor', () => {
    expect(defaultInstructorId([])).toBe('')
  })
})

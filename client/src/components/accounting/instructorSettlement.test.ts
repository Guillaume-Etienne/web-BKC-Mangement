import { describe, expect, it } from 'vitest'
import { dueByLesson } from './instructorSettlement'

const lesson = (id: string, date: string, amount: number, start = '09:00') => ({ id, date, start, amount })

describe('dueByLesson', () => {
  const lessons = [lesson('new', '2026-11-03', 40), lesson('old', '2026-10-09', 36), lesson('mid', '2026-10-20', 20)]

  it('pays the oldest lesson first, whatever the input order', () => {
    expect(Object.fromEntries(dueByLesson(lessons, 46))).toEqual({ old: 0, mid: 10, new: 40 })
  })

  it('leaves everything due when nothing is covered', () => {
    expect(Object.fromEntries(dueByLesson(lessons, 0))).toEqual({ old: 36, mid: 20, new: 40 })
  })

  it('never goes below zero on an overpayment', () => {
    expect([...dueByLesson(lessons, 500).values()]).toEqual([0, 0, 0])
  })

  it('orders two lessons of one day by start time', () => {
    const day = [lesson('pm', '2026-10-09', 18, '14:00'), lesson('am', '2026-10-09', 18, '09:00')]
    expect(Object.fromEntries(dueByLesson(day, 18))).toEqual({ am: 0, pm: 18 })
  })

  it('leaves no floating point leftover', () => {
    const cents = [lesson('a', '2026-10-01', 0.1), lesson('b', '2026-10-02', 0.2)]
    expect([...dueByLesson(cents, 0.1 + 0.2).values()]).toEqual([0, 0])
  })
})

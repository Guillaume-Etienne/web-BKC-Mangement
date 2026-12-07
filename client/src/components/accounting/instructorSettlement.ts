// Which lessons are still owed to an instructor. Nothing links a payment to
// lessons in the database: this is a convention, the oldest lesson is paid first.

export interface SettlementLesson { id: string; date: string; start: string; amount: number }

/** `covered` is everything already taken off the earnings (payments, advances,
 *  meals). Returns, for each lesson id, the euros still due on that lesson. */
export function dueByLesson(lessons: SettlementLesson[], covered: number): Map<string, number> {
  // Cents, so that 0.1 + 0.2 never leaves a phantom amount due.
  let left = Math.max(0, Math.round(covered * 100))
  const due = new Map<string, number>()
  const oldestFirst = [...lessons].sort((a, b) =>
    a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.id.localeCompare(b.id))
  for (const l of oldestFirst) {
    const cents = Math.round(l.amount * 100)
    const used = Math.min(left, cents)
    left -= used
    due.set(l.id, (cents - used) / 100)
  }
  return due
}

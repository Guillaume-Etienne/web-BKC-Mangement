/** The instructor every "who teaches?" field starts on: Rémi (gui, 2026-12-09).
 *
 *  Matched by first name, accents and case ignored, rather than by a flag in the
 *  database: it is a pre-selection, never a rule — the field stays editable, and
 *  if nobody is called Rémi the list's first instructor is used as before. */
const DEFAULT_FIRST_NAME = 'remi'

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()

export function defaultInstructorId(instructors: { id: string; first_name: string }[]): string {
  return (instructors.find(i => plain(i.first_name) === DEFAULT_FIRST_NAME) ?? instructors[0])?.id ?? ''
}

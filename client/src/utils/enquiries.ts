/** Small shared bits of the enquiries pipeline.
 *  Design and decisions: .claude/docs/ENQUIRIES.md */
import type { Enquiry, EnquiryStatus, FormSubmissionStatus } from '../types/database'

export const STATUS_META: Record<EnquiryStatus, { label: string; pill: string; dot: string }> = {
  new:     { label: 'New',        pill: 'bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300',       dot: 'bg-blue-500' },
  talking: { label: 'Talking',    pill: 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300',   dot: 'bg-amber-500' },
  waiting: { label: 'Their turn', pill: 'bg-violet-100 dark:bg-violet-900/40 text-violet-800 dark:text-violet-300', dot: 'bg-violet-500' },
  won:     { label: 'Won',        pill: 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300', dot: 'bg-emerald-500' },
  lost:    { label: 'Lost',       pill: 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300',          dot: 'bg-gray-400' },
}

export const STATUS_ORDER: EnquiryStatus[] = ['new', 'talking', 'waiting', 'won', 'lost']

/** Settled: a won enquiry has become a booking and leaves the working list at
 *  once (gui, 2026-08-14); a lost one has no next action either. */
export function isSettled(s: EnquiryStatus): boolean {
  return s === 'won' || s === 'lost'
}

/** Whole days since the last exchange — the "Silence" column, and the only
 *  thing that turns a list into a to-do list.
 *
 *  A plain millisecond difference is right here, unlike everywhere else in this
 *  codebase: `last_contact_at` is an instant, not a calendar day, so none of the
 *  UTC traps in utils/dates.ts apply. */
export function silenceDays(lastContactAt: string, now: Date = new Date()): number {
  const ms = now.getTime() - new Date(lastContactAt).getTime()
  return Math.max(0, Math.floor(ms / 86_400_000))
}

/** Above this, the enquiry needs chasing. gui, 2026-08-14: "7 jours pour le
 *  moment, on verra à l'usage." */
export const SILENCE_WARN_DAYS = 7

export function silenceTone(days: number): string {
  if (days >= SILENCE_WARN_DAYS * 2) return 'text-red-600 dark:text-red-400 font-bold'
  if (days >= SILENCE_WARN_DAYS)     return 'text-amber-600 dark:text-amber-400 font-semibold'
  return 'text-gray-400 dark:text-gray-500'
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `2027-02` → `Feb 2027`: at first contact people say "February". The days,
 *  once they give them, are in arrival_date / departure_date (fmtWhen). */
export function fmtArrivalMonth(month: string | null): string {
  if (!month) return '—'
  const [y, m] = month.split('-').map(Number)
  if (!y || !m || m < 1 || m > 12) return month
  return `${MONTHS[m - 1]} ${y}`
}

/** When they would come, as precisely as we know it: "15 → 24 Feb 2027", "~" in
 *  front when the dates are approximate, else the month (2026-12-25). */
export function fmtWhen(e: Pick<Enquiry, 'arrival_month' | 'arrival_date' | 'departure_date' | 'dates_approx'>): string {
  if (!e.arrival_date) return fmtArrivalMonth(e.arrival_month)
  const [ay, am, ad] = e.arrival_date.split('-').map(Number)
  const about = e.dates_approx ? '~ ' : ''
  if (!e.departure_date) return `${about}from ${ad} ${MONTHS[am - 1]} ${ay}`
  const [dy, dm, dd] = e.departure_date.split('-').map(Number)
  const start = ay !== dy ? `${ad} ${MONTHS[am - 1]} ${ay}` : am !== dm ? `${ad} ${MONTHS[am - 1]}` : String(ad)
  return `${about}${start} → ${dd} ${MONTHS[dm - 1]} ${dy}`
}

export const hasExactDates = (e: Pick<Enquiry, 'arrival_date' | 'departure_date'>) => !!e.arrival_date && !!e.departure_date

/** The months the arrival band spans, from the earliest arrival on record to the
 *  latest — the same band on every row, so scanning the column shows the season
 *  filling up and the empty months between.
 *
 *  Built from the data rather than from the `seasons` table on purpose: an
 *  arrival outside the configured season would fall off a season-shaped band,
 *  and someone asking about next December is exactly who must not disappear.
 *  Capped so a stray 2035 enquiry cannot stretch it to a hundred cells. */
export function monthBand(months: (string | null)[], maxCells = 14): string[] {
  const known = months.filter((m): m is string => !!m).sort()
  if (known.length === 0) return []
  const [fy, fm] = known[0].split('-').map(Number)
  const [ly, lm] = known[known.length - 1].split('-').map(Number)
  const span = Math.min((ly - fy) * 12 + (lm - fm) + 1, maxCells)
  return Array.from({ length: span }, (_, i) => {
    const d = new Date(fy, fm - 1 + i, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })
}

export interface EnquiryGroup {
  key: string | null          // 'YYYY-MM', or null for "nobody said when"
  items: Enquiry[]
  people: number              // party sizes, for the header line
  won: number
}

/** Rows grouped by arrival month, most recent month last.
 *
 *  The undated group comes FIRST and never collapses: those are the enquiries
 *  nobody has read yet, and they are the day's work. Sorting them to the bottom
 *  with the old months would bury exactly what needs doing. */
export function groupByArrivalMonth(enquiries: Enquiry[]): EnquiryGroup[] {
  const byKey = new Map<string | null, Enquiry[]>()
  for (const e of enquiries) {
    const k = e.arrival_month ?? null
    byKey.set(k, [...(byKey.get(k) ?? []), e])
  }
  const dated = [...byKey.entries()]
    .filter(([k]) => k !== null)
    .sort((a, b) => (a[0] as string).localeCompare(b[0] as string))
  const undated = byKey.has(null) ? [[null, byKey.get(null)!] as const] : []

  return [...undated, ...dated].map(([key, items]) => ({
    key,
    items: [...items].sort((a, b) => a.last_contact_at.localeCompare(b.last_contact_at)),
    people: items.reduce((n, e) => n + (e.party_size ?? 0), 0),
    won: items.filter(e => e.status === 'won').length,
  }))
}

/** One search box over names, contact details, the message and the notes.
 *  Case- and accent-insensitive: gui types "muller", the row says "Müller". */
export function matchesSearch(e: Enquiry, notes: string[], query: string): boolean {
  const q = norm(query.trim())
  if (!q) return true
  const hay = norm([e.name, e.email, e.phone, e.message, e.source_other, ...notes].filter(Boolean).join(' '))
  return hay.includes(q)
}

/** Lower-cased and stripped of accents — so "fevrier" finds "février".
 *  Exported so every search box in the app folds text the same way. */
export function norm(s: string): string {
  // Escaped range rather than literal combining marks: those are invisible in an
  // editor and get mangled by the next tool that touches the file.
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

export interface EnquiryMatch {
  enquiry: Enquiry
  /** Why we think it is the same person — shown to gui, who decides. */
  reason: 'email' | 'name'
}

/** Enquiries that might be the person behind a submission.
 *
 *  This is the fallback path. The normal one is by construction: gui sends a
 *  personalised link from the enquiry, and the submission comes back already
 *  attached. This runs for the visitor who found the full form on his own.
 *
 *  It **suggests**, and gui confirms — never an automatic merge. On data this
 *  loose a wrong merge mixes two people's passports and payments together, and
 *  that is not the kind of mistake you notice, nor one you can unpick later.
 *
 *  Email first because it is the only near-identifier here; a name match alone
 *  is a hint, not a fact — there are two Anna Schmidts eventually. Settled
 *  enquiries are skipped: matching a new request to a stay that already
 *  happened would tie the new booking to the wrong record. */
export function findCandidateEnquiries(
  submission: { email?: string | null; name?: string | null },
  enquiries: Enquiry[],
): EnquiryMatch[] {
  const email = (submission.email ?? '').trim().toLowerCase()
  const name = norm(submission.name ?? '')
  const open = enquiries.filter(e => !isSettled(e.status) && e.form_submission_id == null)

  const byEmail = email
    ? open.filter(e => (e.email ?? '').trim().toLowerCase() === email)
    : []
  const byName = name.length >= 3
    ? open.filter(e => !byEmail.includes(e) && (norm(e.name).includes(name) || name.includes(norm(e.name))))
    : []

  return [
    ...byEmail.map(e => ({ enquiry: e, reason: 'email' as const })),
    ...byName.map(e => ({ enquiry: e, reason: 'name' as const })),
  ]
}

/** A fiche nobody has read yet: the message is still the only real content.
 *  These are shown differently in the list — a row of empty columns looks like
 *  a broken tool, whereas "not qualified yet" is the day's to-do. */
export function isQualified(e: Enquiry): boolean {
  return e.party_size != null || e.arrival_month != null
    || e.wants_lessons || e.wants_rental || e.wants_accommodation
}

/** A booking form that came back carrying the enquiry it was sent from.
 *
 *  Deliberately the four cheapest columns: the Home page re-reads this on every
 *  navigation, and `payload` is already the expensive part. */
export interface EnquirySubmission {
  id: string
  status: FormSubmissionStatus
  submitted_at: string
  payload: { enquiry_id?: string }
}

/** enquiry_id → the form that person sent back, newest kept.
 *
 *  Why this has to exist: `enquiries.form_submission_id` is written only when
 *  the submission is turned into a booking. Between "she filled the whole form"
 *  and "gui pressed Create booking" the enquiry knows nothing about it — so the
 *  Silence column kept counting from the first message and called the most
 *  advanced file of the season the quietest one (booking #031, 2026-09-12: form in on
 *  the 11th, still displayed as 11 days of silence).
 *
 *  Rejected submissions are skipped: gui looked and said no, which is an answer,
 *  not a piece of news waiting to be dealt with. */
export function submissionsByEnquiry(subs: EnquirySubmission[]): Map<string, EnquirySubmission> {
  const out = new Map<string, EnquirySubmission>()
  for (const s of subs) {
    const id = s.payload?.enquiry_id
    if (!id || s.status === 'rejected') continue
    const kept = out.get(id)
    if (!kept || s.submitted_at > kept.submitted_at) out.set(id, s)
  }
  return out
}

/** The last sign of life on an enquiry: our own last exchange, or the form they
 *  sent back — whichever is later. A returned form is news, and the one thing
 *  that used to be invisible here. */
export function lastSignOfEnquiry(e: Enquiry, form?: EnquirySubmission): string {
  return form && form.submitted_at > e.last_contact_at ? form.submitted_at : e.last_contact_at
}

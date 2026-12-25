import { useEffect, useMemo, useState } from 'react'
import { useTable } from '../hooks/useSupabase'
import { supabase } from '../lib/supabase'
import { isMissingColumn } from '../utils/supabaseErrors'
import type { Booking, Enquiry, EnquiryNote, EnquirySource, EnquiryStatus, Season } from '../types/database'
import type { AttributionSubmission } from '../utils/attribution'
import type { EnquirySubmission } from '../utils/enquiries'
import EnquiryPanel from '../components/enquiries/EnquiryPanel'
import AttributionPanel from '../components/enquiries/AttributionPanel'
import SeasonClosePanel from '../components/enquiries/SeasonClosePanel'
import {
  STATUS_META, STATUS_ORDER, silenceDays, silenceTone, fmtArrivalMonth,
  isSettled, isQualified, fmtWhen, hasExactDates, lastSignOfEnquiry, monthBand, groupByArrivalMonth, matchesSearch,
  submissionsByEnquiry, SILENCE_WARN_DAYS,
} from '../utils/enquiries'
import { thisMonthISO } from '../utils/dates'
import { toProspect } from '../utils/prospects'
import { useAccommodations, useRooms } from '../hooks/useAccommodations'
import Modal from '../components/common/Modal'

/** Just enough of a booking to say "somebody came, and from where". */
type AttributionBooking = Pick<Booking, 'id' | 'status' | 'check_in' | 'referral_source' | 'source_id'>
/** One read, two jobs: attribution counting and "did they send the form back?". */
type AttributionSubmissionRow = AttributionSubmission & EnquirySubmission

/** Everything that happens before a booking exists.
 *
 *  Books nothing and bills nothing: an enquiry is someone who wrote in, not a
 *  reservation. The planning can sketch it behind its Prospects switch. Design: .claude/docs/ENQUIRIES.md
 *
 *  The table is built to be *scanned*, not read. Two columns do that work: the
 *  arrival band, which shows the season filling up as the eye runs down it, and
 *  Silence, which says who to chase today. */

const WANTS = [
  { key: 'wants_lessons', icon: '🪂' },
  { key: 'wants_rental', icon: '🎿' },
  { key: 'wants_accommodation', icon: '🛏' },
] as const

type Chip = 'chase' | 'new' | 'nodate' | 'serious'

interface Props {
  /** Set by the global search: open this enquiry's panel straight away. */
  initialEnquiryId?: string | null
  onEnquiryOpened?: () => void
  /** Opens a quote in Requests → Quotes (the enquiry panel's quotes section). */
  onOpenQuote?: (quoteId: string) => void
  onShowOnPlanning?: (enquiryId: string) => void
}

export default function EnquiriesPage({ initialEnquiryId, onEnquiryOpened, onOpenQuote, onShowOnPlanning }: Props) {
  const { data: enquiries, refresh } = useTable<Enquiry>('enquiries', { order: 'last_contact_at' })
  const { data: sources } = useTable<EnquirySource>('enquiry_sources', { order: 'sort_order' })
  const { data: rooms } = useRooms()
  const { data: accommodations } = useAccommodations()
  const roomLabel = (id: string) => {
    const r = rooms.find(x => x.id === id)
    const a = accommodations.find(x => x.id === r?.accommodation_id)
    if (!r || !a) return null
    return rooms.filter(x => x.accommodation_id === a.id).length > 1 ? `${a.name}/${r.name}` : a.name
  }
  // Loaded whole so the search box can look inside the conversation. Fine at a
  // few dozen enquiries a season; if this ever grows, it moves server-side.
  const { data: allNotes } = useTable<EnquiryNote>('enquiry_notes')

  // For the attribution panel on the archive view. Narrow selects: this is a
  // counting job, not a data screen, and the page should not pay for columns it
  // will never show.
  // ⚠️ `source_id` is NOT in this select. It arrives with the 2026-09-03
  // migration, and PostgREST rejects the whole query when one named column is
  // missing — which is exactly what happened in production: every 'Guests'
  // count silently fell to zero. It is fetched apart below, where failing is
  // harmless.
  const { data: statBookings } = useTable<AttributionBooking>('bookings',
    { select: 'id, status, check_in, referral_source' })
  // Doubles as the "has this person sent the form back?" source — three scalar
  // columns next to a `payload` this query already pays for. Worth it: without
  // it the Silence column counts from the first message and calls a finished
  // dossier the quietest row on the page.
  const { data: statSubmissions } = useTable<AttributionSubmissionRow>('form_submissions',
    { select: 'id, status, submitted_at, created_booking_id, payload' })
  const formByEnquiry = useMemo(() => submissionsByEnquiry(statSubmissions), [statSubmissions])
  const { data: seasons } = useTable<Season>('seasons', { order: 'start_date', ascending: false })

  // The origins written on the bookings themselves. Its own query so a database
  // without the column still counts guests — it just falls back to the enquiry,
  // the form and the legacy text (utils/attribution.ts resolves four ways).
  const [sourceByBooking, setSourceByBooking] = useState<Record<string, string | null>>({})
  useEffect(() => {
    let cancelled = false
    supabase.from('bookings').select('id, source_id').then(({ data, error }) => {
      if (cancelled) return
      if (error) {
        // A missing column is the pending migration, not a fault. Anything else
        // is worth knowing about, and the console is where it belongs: the
        // attribution table stays right either way.
        if (!isMissingColumn(error)) console.error('Loading booking sources:', error.message)
        return
      }
      setSourceByBooking(Object.fromEntries(
        ((data ?? []) as { id: string; source_id: string | null }[]).map(b => [b.id, b.source_id])
      ))
    })
    return () => { cancelled = true }
  }, [])

  const [selected, setSelected] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [showSettled, setShowSettled] = useState(false)
  const [query, setQuery] = useState('')
  const [chips, setChips] = useState<Set<Chip>>(new Set())
  const [statusFilter, setStatusFilter] = useState<Set<EnquiryStatus>>(new Set())
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  const notesById = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const n of allNotes) m.set(n.enquiry_id, [...(m.get(n.enquiry_id) ?? []), n.body])
    return m
  }, [allNotes])

  const scope = useMemo(
    () => enquiries.filter(e => isSettled(e.status) === showSettled),
    [enquiries, showSettled])

  const filtered = useMemo(() => scope.filter(e => {
    if (!matchesSearch(e, notesById.get(e.id) ?? [], query)) return false
    if (statusFilter.size > 0 && !statusFilter.has(e.status)) return false
    if (chips.has('chase') && silenceDays(lastSignOfEnquiry(e, formByEnquiry.get(e.id))) < SILENCE_WARN_DAYS) return false
    if (chips.has('new') && e.status !== 'new') return false
    if (chips.has('nodate') && hasExactDates(e)) return false
    if (chips.has('serious') && !e.is_serious) return false
    return true
  }), [scope, notesById, query, statusFilter, chips, formByEnquiry])

  const groups = useMemo(() => groupByArrivalMonth(filtered), [filtered])
  // One band for every row, so the columns line up and the empty months show.
  const band = useMemo(() => monthBand(scope.map(e => e.arrival_month)), [scope])

  const working = useMemo(() => enquiries.filter(e => !isSettled(e.status)), [enquiries])
  const people = working.reduce((n, e) => n + (e.party_size ?? 0), 0)
  const toChase = working.filter(e => silenceDays(lastSignOfEnquiry(e, formByEnquiry.get(e.id))) >= SILENCE_WARN_DAYS).length

  // Memoised so the panel does not recompute on every keystroke in the search box.
  const attributionData = useMemo(
    () => ({
      enquiries,
      bookings: statBookings.map(b => ({ ...b, source_id: sourceByBooking[b.id] ?? null })) as Booking[],
      submissions: statSubmissions,
      sources,
    }),
    [enquiries, statBookings, statSubmissions, sources, sourceByBooking])

  const current = selected ? enquiries.find(e => e.id === selected) ?? null : null

  // Arriving from ⌘K. A won or lost enquiry lives in the archived list, so the
  // scope has to follow — otherwise the panel opens over a list that does not
  // contain it, and closing it lands gui nowhere.
  useEffect(() => {
    if (!initialEnquiryId) return
    const target = enquiries.find(e => e.id === initialEnquiryId)
    if (!target) return
    setShowSettled(isSettled(target.status))
    setSelected(target.id)
    onEnquiryOpened?.()
  }, [initialEnquiryId, enquiries, onEnquiryOpened])
  const nowMonth = thisMonthISO()

  function toggle<T>(set: Set<T>, v: T, apply: (s: Set<T>) => void) {
    const next = new Set(set)
    if (next.has(v)) next.delete(v); else next.add(v)
    apply(next)
  }

  const chipDefs: { key: Chip; label: string }[] = [
    { key: 'chase', label: `To chase (${toChase})` },
    { key: 'new', label: 'New' },
    { key: 'serious', label: '★ Serious' },
    { key: 'nodate', label: 'No exact dates' },
  ]

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="max-w-7xl mx-auto px-4 py-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="grid grid-cols-3 gap-3 max-w-lg flex-1">
          {[
            { label: 'Open', value: working.length, tone: '' },
            { label: 'People expected', value: people, tone: '' },
            { label: 'To chase', value: toChase, tone: toChase > 0 ? 'text-amber-600 dark:text-amber-400' : '' },
          ].map(c => (
            <div key={c.label} className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg px-3 py-2">
              <p className="text-xs text-gray-500 dark:text-gray-400">{c.label}</p>
              <p className={`text-xl font-bold text-gray-800 dark:text-gray-200 ${c.tone}`}>{c.value}</p>
            </div>
          ))}
          </div>
          <button onClick={() => { setCreating(true); setSelected(null) }}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold text-sm">
            + New enquiry
          </button>
        </div>

        {/* ── Toolbar: one search box, a few chips, the colours ─────────────── */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search names, messages, notes…"
            className="flex-1 min-w-[14rem] text-sm border border-gray-300 dark:border-gray-700 rounded-lg px-3 py-2 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200"
          />

          {chipDefs.map(c => (
            <button key={c.key} onClick={() => toggle(chips, c.key, setChips)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium ${chips.has(c.key)
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
              {c.label}
            </button>
          ))}

          {/* Filter by colour — gui reads this table by colour, so the colour is
              the control, not a decoration on one. */}
          <div className="flex gap-1">
            {STATUS_ORDER.map(s => (
              <button key={s} onClick={() => toggle(statusFilter, s, setStatusFilter)}
                title={STATUS_META[s].label}
                className={`w-7 h-7 rounded-full flex items-center justify-center border-2 transition-all ${
                  statusFilter.has(s) ? 'border-gray-800 dark:border-gray-200 scale-110' : 'border-transparent opacity-60 hover:opacity-100'}`}>
                <span className={`w-3.5 h-3.5 rounded-full ${STATUS_META[s].dot}`} />
              </button>
            ))}
          </div>

          <div className="flex gap-1 ml-auto">
            {([[false, `Working (${enquiries.filter(e => !isSettled(e.status)).length})`],
               [true, `Archive (${enquiries.filter(e => isSettled(e.status)).length})`]] as const).map(([v, label]) => (
              <button key={String(v)} onClick={() => setShowSettled(v)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium ${showSettled === v
                  ? 'bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-900'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Only on the working list: it is that list this empties. Offering it
            on the archive would be proposing to close what is already closed. */}
        {!showSettled && <SeasonClosePanel enquiries={enquiries} onClosed={refresh} />}

        {/* On the archive only — this is the end-of-season reading, and it would
            be noise above the list of people still waiting for an answer. */}
        {showSettled && (
          <div className="mt-4">
            <AttributionPanel data={attributionData} seasons={seasons} />
          </div>
        )}

        {/* ── The table ─────────────────────────────────────────────────────── */}
        <div className="mt-4 space-y-4">
          {groups.length === 0 && (
            <p className="text-sm text-gray-500 dark:text-gray-400 italic py-10 text-center border-2 border-dashed border-gray-200 dark:border-gray-800 rounded-lg">
              {query || chips.size || statusFilter.size ? 'Nothing matches.' : showSettled ? 'Nothing archived yet.' : 'No open enquiry.'}
            </p>
          )}

          {groups.map(g => {
            const key = g.key ?? '__none__'
            // Past months start folded; the undated group never does — it is the
            // pile nobody has read yet. `toggled` holds the groups gui flipped
            // away from that default, so one key means one group whichever way
            // it opens.
            const startsFolded = g.key != null && g.key < nowMonth
            const isFolded = collapsed.has(key) ? !startsFolded : startsFolded
            return (
              <div key={key} className="border border-gray-200 dark:border-gray-800 rounded-lg overflow-hidden bg-white dark:bg-gray-900">
                <button
                  onClick={() => toggle(collapsed, key, setCollapsed)}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2 bg-gray-50 dark:bg-gray-800/60 hover:bg-gray-100 dark:hover:bg-gray-800 text-left">
                  <span className="font-semibold text-sm text-gray-700 dark:text-gray-300">
                    {isFolded ? '▸' : '▾'} {g.key ? fmtArrivalMonth(g.key) : 'No dates yet'}
                  </span>
                  {/* The header carries the totals even folded — otherwise closing
                      a group hides the very thing you wanted to compare. */}
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {g.items.length} enquir{g.items.length === 1 ? 'y' : 'ies'}
                    {g.people > 0 && ` · ${g.people} people`}
                    {g.won > 0 && ` · ${g.won} won`}
                  </span>
                </button>

                {!isFolded && (
                  <div className="divide-y divide-gray-100 dark:divide-gray-800">
                    {g.items.map(e => {
                      const form = formByEnquiry.get(e.id)
                      const days = silenceDays(lastSignOfEnquiry(e, form))
                      const noteCount = (notesById.get(e.id) ?? []).length
                      const p = hasExactDates(e) && !isSettled(e.status) ? toProspect(e) : null
                      const planned = p ? p.placed.map(roomLabel).filter(Boolean) : []
                      return (
                        <button key={e.id} onClick={() => { setSelected(e.id); setCreating(false) }}
                          className="w-full text-left px-3 py-2 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-colors">
                          <div className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
                            {/* Who */}
                            <span className="min-w-0 flex-1 sm:flex-none sm:w-56 truncate font-semibold text-sm text-gray-800 dark:text-gray-200">
                              <span className={`inline-block w-2 h-2 rounded-full mr-2 ${STATUS_META[e.status].dot}`} />
                              {e.is_serious && <span title="Serious" className="mr-1 text-amber-500">★</span>}
                              {e.name}
                              {e.party_size != null && (
                                <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">{e.party_size} pers</span>
                              )}
                            </span>

                            {/* When — the band */}
                            <span className="hidden md:flex items-center gap-0.5 w-60 shrink-0">
                              {band.map(m => (
                                <span key={m} title={fmtArrivalMonth(m)}
                                  className={`h-3 flex-1 rounded-sm ${m === e.arrival_month
                                    ? 'bg-blue-500 dark:bg-blue-400'
                                    : 'bg-gray-200 dark:bg-gray-700'}`} />
                              ))}
                              <span className={`ml-2 text-xs w-36 shrink-0 ${hasExactDates(e)
                                ? 'font-medium text-gray-800 dark:text-gray-200' : 'text-gray-500 dark:text-gray-400'}`}>
                                {fmtWhen(e)}
                              </span>
                            </span>

                            {/* Wants — fixed slots, so absence reads as fast as presence */}
                            <span className="flex gap-1 w-16 shrink-0">
                              {WANTS.map(w => (
                                <span key={w.key} className={e[w.key] ? '' : 'opacity-20 grayscale'}>{w.icon}</span>
                              ))}
                            </span>

                            {/* Budget */}
                            <span className="hidden lg:block w-20 shrink-0 text-xs text-right text-gray-600 dark:text-gray-400">
                              {e.budget_eur != null ? `${e.budget_eur} €` : ''}
                            </span>

                            {/* Status */}
                            <span className={`hidden sm:inline-block shrink-0 text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_META[e.status].pill}`}>
                              {STATUS_META[e.status].label}
                            </span>

                            {/* The form came back. Until it is turned into a
                                booking nothing else on this row says so — the
                                link lives in the submission's payload, and the
                                enquiry's own form_submission_id stays null. */}
                            <span className="w-6 shrink-0 text-center">
                              {form && (
                                <span title={`Booking form received ${form.submitted_at.slice(0, 10)} — not turned into a booking yet`}>📝</span>
                              )}
                            </span>

                            {/* Silence */}
                            <span className={`w-12 shrink-0 text-xs text-right ${silenceTone(days)}`}>{days} j</span>
                          </div>

                          {/* The month heads the group, so on a phone only exact days add anything. */}
                          {(e.arrival_date || p) && (
                            <div className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                              <span className="md:hidden font-medium text-gray-800 dark:text-gray-200 mr-2">{fmtWhen(e)}</span>
                              {p && !p.group && (
                                <span className="text-violet-700 dark:text-violet-300">
                                  {planned.length > 0 && `🏠 ${planned.join(' + ')}`}
                                  {planned.length > 0 && planned.length < p.rooms && ' · '}
                                  {planned.length < p.rooms && `${p.rooms - planned.length} room${p.rooms - planned.length > 1 ? 's' : ''} to place`}
                                </span>
                              )}
                              {p?.group && <span className="text-violet-700 dark:text-violet-300">group · {p.rooms} rooms</span>}
                            </div>
                          )}
                          {!isQualified(e) && (
                            <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                              <span className="inline-block px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-medium mr-2">
                                to qualify
                              </span>
                              <span className="italic">{(e.message ?? '').slice(0, 120) || 'no message'}</span>
                            </div>
                          )}
                          {/* Spelled out, not just the 📝: this is the one row
                              where the next move is not "write back" but "make
                              the booking", and the Silence figure alone cannot
                              say that. */}
                          {form && (
                            <div className="mt-1 text-xs">
                              <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 font-medium">
                                📝 booking form received {form.submitted_at.slice(0, 10)} — to turn into a booking
                              </span>
                            </div>
                          )}
                          {noteCount > 0 && (
                            <span className="text-[11px] text-gray-400 dark:text-gray-500">💬 {noteCount}</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Qualification, as an overlay: it is a focused act ───────────────── */}
      {(creating || current) && (
        <Modal onClose={() => { setSelected(null); setCreating(false) }} lightDismiss className="items-start justify-center p-4" backdropClassName="backdrop:bg-black/40">
          <div className="w-full max-w-5xl my-8" onClick={ev => ev.stopPropagation()}>
            <EnquiryPanel
              key={current?.id ?? 'new'}
              enquiry={current}
              sources={sources.filter(s => s.is_active)}
              onSaved={() => { refresh(); if (creating) { setCreating(false) } }}
              onClose={() => { setSelected(null); setCreating(false) }}
              onDeleted={() => { setSelected(null); setCreating(false); refresh() }}
              onOpenQuote={onOpenQuote}
              onShowOnPlanning={onShowOnPlanning}
            />
          </div>
        </Modal>
      )}
    </div>
  )
}

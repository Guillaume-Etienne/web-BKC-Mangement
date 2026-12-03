import { displayFirstName } from '../utils/names'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Instructor, Lesson, LessonType } from '../types/database'
import { usePref, Segmented } from './taxiShareUI'
import { todayISO, fromISODate, addDaysISO } from '../utils/dates'
import { legacySeasonYear } from '../utils/seasonWindow'
import { loadCheck, retryOnce } from '../utils/shareLoad'
import { LoadIssueBanner, LoadFailedScreen } from '../components/common/LoadIssueBanner'
import { type Hours, emptyHours, groupByWeek, defaultOpenWeek, namesMatch, mondayOf } from './instructorShareWeeks'

interface Props { instructorId: string }

// What anon is actually served (column-level GRANT — see security-rls.md). The
// pay columns (`instructor_rate`, client price) are revoked for anon, so this
// page can only ever count hours: leaving them out of the type keeps a future
// edit from reaching for them.
type HourLesson = Pick<Lesson, 'id' | 'date' | 'start_time' | 'duration_hours' | 'type' | 'participant_ids' | 'discipline'>

// Students: anon only gets identity (id, first/last name) from booking_participants,
// and only those of THIS instructor's lessons (policy 2026-10-11).
type Student = { id: string; first_name: string; last_name: string }

// Outlook intentions assigned to THIS instructor (lesson_intents, policy 2026-10-16b): only
// kite/wing rows, no notes, no rentals — those columns are not granted to anon.
type Intent = {
  id: string; booking_id: string; participant_id: string; kind: 'kite' | 'wing'
  planned_hours: number | null; prepaid_hours: number | null
  window_start: string | null; window_end: string | null
}
type Horizon = '1w' | '2w' | '1m' | 'season'

type DayLesson = { id: string; date: string; type: LessonType; hours: number; names: string[]; start: string; end: string; wing: boolean }

/** "09:00:00" + 1.5 → "10:30" */
function addHours(time: string, h: number): string {
  const [hh, mm] = time.split(':').map(Number)
  const total = Math.round(hh * 60 + mm + h * 60)
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

type Lang = 'en' | 'fr' | 'pt'
type Mode = 'month' | 'season'

const LANGS: { code: Lang; flag: string }[] = [
  { code: 'en', flag: '🇬🇧' },
  { code: 'fr', flag: '🇫🇷' },
  { code: 'pt', flag: '🇲🇿' },
]

// Local dictionary: this page is the only reader. Three columns of the same
// shape as the taxi pages (`tr.key[lang]`).
const tr = {
  title:        { en: 'My hours',            fr: 'Mes heures',           pt: 'As minhas horas' },
  loading:      { en: 'Loading…',            fr: 'Chargement…',          pt: 'A carregar…' },
  not_found:    { en: 'Instructor not found.', fr: 'Moniteur introuvable.', pt: 'Instrutor não encontrado.' },
  month:        { en: 'Month',               fr: 'Mois',                 pt: 'Mês' },
  season:       { en: 'Season',              fr: 'Saison',               pt: 'Época' },
  today:        { en: 'This month',          fr: 'Ce mois-ci',           pt: 'Este mês' },
  total:        { en: 'Total',               fr: 'Total',                pt: 'Total' },
  private:      { en: 'Private',             fr: 'Privé',                pt: 'Privado' },
  group:        { en: 'Group',               fr: 'Groupe',               pt: 'Grupo' },
  supervision:  { en: 'Supervision',         fr: 'Supervision',          pt: 'Supervisão' },
  by_day:       { en: 'Day by day',          fr: 'Jour par jour',        pt: 'Dia a dia' },
  by_month:     { en: 'Month by month',      fr: 'Mois par mois',        pt: 'Mês a mês' },
  students:     { en: 'Students',            fr: 'Élèves',               pt: 'Alunos' },
  col_date:     { en: 'Date',                fr: 'Date',                 pt: 'Data' },
  col_month:    { en: 'Month',               fr: 'Mois',                 pt: 'Mês' },
  no_hours:     { en: 'No hours for this period.', fr: 'Aucune heure sur cette période.', pt: 'Sem horas neste período.' },
  hours_unit:   { en: 'h',                   fr: 'h',                    pt: 'h' },
  lessons:      { en: 'lessons',             fr: 'cours',                pt: 'aulas' },
  footer:       { en: 'Updated',             fr: 'Mis à jour',           pt: 'Atualizado' },
  search:       { en: 'Search a student…',   fr: 'Chercher un élève…',   pt: 'Procurar um aluno…' },
  clear:        { en: 'Clear',               fr: 'Effacer',              pt: 'Limpar' },
  filtered:     { en: 'Only lessons with',   fr: 'Seulement les cours avec', pt: 'Só as aulas com' },
  upcoming:     { en: 'upcoming',            fr: 'à venir',              pt: 'por vir' },
  incl:         { en: 'incl.',               fr: 'dont',                 pt: 'incl.' },
  this_week:    { en: 'this week',           fr: 'cette semaine',        pt: 'esta semana' },
  today_lbl:    { en: 'today',               fr: 'aujourd’hui',          pt: 'hoje' },
  expand_all:   { en: 'Open all',            fr: 'Tout ouvrir',          pt: 'Abrir tudo' },
  collapse_all: { en: 'Close all',           fr: 'Tout fermer',          pt: 'Fechar tudo' },
  // Outlook (upcoming students)
  outlook:      { en: 'My upcoming students', fr: 'Mes prochains élèves', pt: 'Os meus próximos alunos' },
  h_1w:         { en: '1 week',              fr: '1 semaine',            pt: '1 semana' },
  h_2w:         { en: '2 weeks',             fr: '2 semaines',           pt: '2 semanas' },
  h_1m:         { en: '1 month',             fr: '1 mois',               pt: '1 mês' },
  h_season:     { en: 'Season',              fr: 'Saison',               pt: 'Época' },
  kite:         { en: 'Kite',                fr: 'Kite',                 pt: 'Kite' },
  wing:         { en: 'Wing',                fr: 'Wing',                 pt: 'Wing' },
  planned:      { en: 'Planned',             fr: 'Prévues',              pt: 'Previstas' },
  prepaid:      { en: 'Prepaid',             fr: 'Prépayées',            pt: 'Pré-pagas' },
  done:         { en: 'Done',                fr: 'Faites',               pt: 'Feitas' },
  left:         { en: 'Left',                fr: 'Reste',                pt: 'Restam' },
  tab_hours:    { en: 'Hours',              fr: 'Heures',              pt: 'Horas' },
  tab_outlook:  { en: 'Outlook',            fr: 'Perspectives',        pt: 'Perspetivas' },
  in_test:      { en: 'testing',            fr: 'en test',             pt: 'em teste' },
  test_note:    { en: 'new view, still being tried. Planned hours only — your Hours tab is unchanged.', fr: 'nouvelle vue en cours d’essai. Heures prévues seulement — ton onglet Heures n’est pas modifié.', pt: 'nova vista em teste. Apenas horas previstas — o separador Horas não mudou.' },
  no_outlook_data: { en: 'Nothing planned for you yet.', fr: 'Rien de prévu pour toi pour l’instant.', pt: 'Ainda nada previsto para ti.' },
  team_load:    { en: 'Team load (planned hours)', fr: 'Charge de l’équipe (heures prévues)', pt: 'Carga da equipa (horas previstas)' },
  unassigned:   { en: 'Unassigned',          fr: 'Non assigné',          pt: 'Sem instrutor' },
  no_outlook:   { en: 'No students planned for this period.', fr: 'Aucun élève prévu sur cette période.', pt: 'Sem alunos previstos neste período.' },
} as const

const LOCALE: Record<Lang, string> = { en: 'en-GB', fr: 'fr-FR', pt: 'pt-PT' }

const TYPES: LessonType[] = ['private', 'group', 'supervision']


/** 1.5 → "1.5", 2 → "2", 0.333 → "0.33": no trailing zeros, no float noise. */
const fmtH = (n: number) => `${Number(n.toFixed(2))}`

/** "2026-10" ← "2026-10-09" */
const monthOf = (iso: string) => iso.slice(0, 7)

/** Season N = 1 Sep N → 31 Aug N+1. The `seasons` table is admin-only (not
 *  readable with a share token), so the season is derived from the calendar,
 *  with the same rule the planning falls back on. */
const seasonStart = (year: number) => `${year}-09-01`
const seasonEnd   = (year: number) => `${year + 1}-08-31`
const seasonOfDate = (iso: string) => {
  const y = Number(iso.slice(0, 4))
  return Number(iso.slice(5, 7)) >= 9 ? y : y - 1
}
const seasonLabel = (year: number) => `${year}/${String(year + 1).slice(2)}`

function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function monthName(key: string, lang: Lang): string {
  return fromISODate(`${key}-01`).toLocaleDateString(LOCALE[lang], { month: 'long', year: 'numeric' })
}

function dayLabel(iso: string, lang: Lang): string {
  return fromISODate(iso).toLocaleDateString(LOCALE[lang], { weekday: 'short', day: '2-digit', month: '2-digit' })
}

const LETTER_BG: Record<LessonType, string> = {
  private: 'bg-blue-600 dark:bg-blue-500', group: 'bg-emerald-600 dark:bg-emerald-500', supervision: 'bg-purple-600 dark:bg-purple-500',
}

/** Lesson type as one coloured letter (P / G / S — the same initial in EN, FR and PT).
 *  The totals cards above carry the full word, so they double as the legend. */
function TypeLetter({ t, label }: { t: LessonType; label: string }) {
  return (
    <span title={label} aria-label={label}
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-bold text-white ${LETTER_BG[t]}`}>
      {label.charAt(0).toUpperCase()}
    </span>
  )
}

export default function InstructorSharePage({ instructorId }: Props) {
  const [instructor, setInstructor] = useState<Pick<Instructor, 'id' | 'first_name' | 'last_name'> | null>(null)
  const [lessons,    setLessons]    = useState<HourLesson[]>([])
  const [students,   setStudents]   = useState<Map<string, Student>>(new Map())
  const [loading,    setLoading]    = useState(true)
  // A read of the hours failed even after one retry (see utils/shareLoad.ts): said, not hidden.
  const [loadFailed, setLoadFailed] = useState(false)
  const [intents,    setIntents]    = useState<Intent[]>([])
  const [stayDates,  setStayDates]  = useState<Map<string, { check_in: string; check_out: string }>>(new Map())
  // Team load (2026-10-16c): TOTALS only — no booking or student id ever reaches this page.
  const [teamLoad,   setTeamLoad]   = useState<{ day: string; kind: 'kite' | 'wing'; instructor_id: string | null; hours: number }[]>([])
  const [teamNames,  setTeamNames]  = useState<Map<string, string>>(new Map())
  const [horizon, setHorizon] = usePref<Horizon>('instructor_outlook_horizon', '2w')

  const [lang, setLang] = usePref<Lang>('instructor_share_lang', 'en')
  const [mode, setMode] = useState<Mode>('month')
  // Hours = the page that has always been here. Outlook = new, still being tried (en test).
  const [tab, setTab] = useState<'hours' | 'outlook'>('hours')
  const [outlookLoaded, setOutlookLoaded] = useState(false)

  const today = todayISO()
  const [month,  setMonth]  = useState(monthOf(today))
  const [season, setSeason] = useState(legacySeasonYear(new Date()))
  // Student search: narrows the list AND the totals (a quick point per student).
  const [query, setQuery] = useState('')
  // Weeks whose open/closed state the reader flipped, against the default (see `isOpen`).
  const [flipped, setFlipped] = useState<Set<string>>(new Set())
  // Base state of every week before `flipped`: only the default one, all, or none.
  const [openMode, setOpenMode] = useState<'default' | 'all' | 'none'>('default')

  useEffect(() => {
    let alive = true
    async function load(): Promise<boolean> {
      const chk = loadCheck()
      const [instrRes, lessonsRes] = await Promise.all([
        // Identity only — rate_* is payroll and is not granted to anon.
        supabase.from('instructors').select('id, first_name, last_name').eq('id', instructorId).single(),
        // Column-restricted for anon (see security-rls.md). RLS already narrows
        // this to the token's instructor; the filter is for the reader, not the guard.
        supabase
          .from('lessons')
          // `discipline` is granted to anon since 2026-10-16b (checked in PROD 2026-12-03).
          .select('id, date, start_time, duration_hours, type, participant_ids, discipline')
          .eq('instructor_id', instructorId)
          .order('date', { ascending: true }),
      ])
      // Names are a bonus: if this read fails, the hours still show — not counted.
      const { data: guests } = await supabase.from('booking_participants').select('id, first_name, last_name')
      if (!alive) return true
      setInstructor(chk.take(instrRes, null) as typeof instructor)
      setLessons(chk.take(lessonsRes, []) as HourLesson[])
      setStudents(new Map(((guests ?? []) as Student[]).map(g => [g.id, g])))
      return !chk.failed
    }
    retryOnce(load).then(ok => { if (alive) { setLoadFailed(!ok); setLoading(false) } })
    return () => { alive = false }
  }, [instructorId])


  // Outlook (en test) loads ONLY when its tab is opened, and each read is separate: a column or
  // function that is not migrated yet must never touch the hours tab (42501 kills a whole select).
  useEffect(() => {
    if (tab !== 'outlook' || outlookLoaded) return
    setOutlookLoaded(true)
    async function loadOutlook() {
        const [intRes, datesRes] = await Promise.all([
          supabase.from('lesson_intents')
            .select('id, booking_id, participant_id, kind, planned_hours, prepaid_hours, window_start, window_end')
            .eq('instructor_id', instructorId),
          supabase.rpc('instructor_outlook_bookings'),
        ])
        if (!intRes.error) setIntents((intRes.data ?? []) as Intent[])
        if (!datesRes.error) {
          setStayDates(new Map(((datesRes.data ?? []) as { booking_id: string; check_in: string; check_out: string }[])
            .map(b => [b.booking_id, { check_in: b.check_in, check_out: b.check_out }])))
        }
        const [loadRes, namesRes] = await Promise.all([
          supabase.rpc('instructor_load', { p_from: todayISO(), p_to: addDaysISO(todayISO(), 240) }),
          supabase.from('instructors').select('id, first_name'),
        ])
        if (!loadRes.error) {
          setTeamLoad(((loadRes.data ?? []) as { day: string; kind: 'kite' | 'wing'; instructor_id: string | null; hours: number | string }[])
            .map(r => ({ ...r, hours: Number(r.hours) })))
        }
        if (!namesRes.error) {
          setTeamNames(new Map(((namesRes.data ?? []) as { id: string; first_name: string }[]).map(i => [i.id, i.first_name])))
        }
    }
    loadOutlook()
  }, [tab, outlookLoaded, instructorId])

  // Seasons the instructor has hours in, plus the current one, newest first.
  const seasonOptions = useMemo(() => {
    const years = new Set<number>([legacySeasonYear(new Date())])
    for (const l of lessons) years.add(seasonOfDate(l.date))
    return [...years].sort((a, b) => b - a)
  }, [lessons])

  // Student names of each lesson (what the search looks into).
  const namesOf = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const l of lessons) {
      m.set(l.id, (l.participant_ids ?? [])
        .map(pid => students.get(pid))
        .filter((g): g is Student => !!g)
        .map(g => `${displayFirstName(g.first_name)} ${g.last_name}`.trim()))
    }
    return m
  }, [lessons, students])

  const periodFrom = mode === 'month' ? `${month}-01` : seasonStart(season)
  const periodTo   = mode === 'month' ? addDaysISO(`${shiftMonth(month, 1)}-01`, -1) : seasonEnd(season)

  // Lessons inside the chosen period, narrowed to the searched student.
  const inPeriod = useMemo(() => lessons.filter(l =>
    l.date >= periodFrom && l.date <= periodTo && namesMatch(namesOf.get(l.id) ?? [], query),
  ), [lessons, periodFrom, periodTo, namesOf, query])

  // Week by week, newest first (the old flat month list was a wall past ~30 lessons).
  const weeks = useMemo(() => groupByWeek<DayLesson>(inPeriod.map(l => ({
    id: l.id, date: l.date, type: l.type, hours: l.duration_hours, names: namesOf.get(l.id) ?? [],
    start: l.start_time.slice(0, 5), end: addHours(l.start_time, l.duration_hours),
    wing: (l.discipline ?? 'kite') !== 'kite',
  })), periodFrom, periodTo), [inPeriod, namesOf, periodFrom, periodTo])

  const openByDefault = defaultOpenWeek(weeks, today)
  // A search opens every week it found something in: the point is to see them all.
  const searching = query.trim() !== ''
  const isOpen = (key: string) => {
    if (searching) return true
    const base = openMode === 'all' || (openMode === 'default' && key === openByDefault)
    return base !== flipped.has(key)
  }
  const anyOpen = weeks.some(w => isOpen(w.key))
  const setAll = (open: boolean) => { setOpenMode(open ? 'all' : 'none'); setFlipped(new Set()) }
  const toggleWeek = (key: string) => setFlipped(prev => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })

  // Hours per month (season view).
  const months = useMemo(() => {
    const m = new Map<string, Hours>()
    for (const l of inPeriod) {
      const h = m.get(monthOf(l.date)) ?? emptyHours()
      h[l.type] += l.duration_hours
      m.set(monthOf(l.date), h)
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [inPeriod])

  const counts = useMemo(() => {
    const c = emptyHours()
    for (const l of inPeriod) c[l.type]++
    return c
  }, [inPeriod])

  const totals = useMemo(() => {
    const t = emptyHours()
    for (const l of inPeriod) t[l.type] += l.duration_hours
    return t
  }, [inPeriod])

  // Lessons already entered for the coming days (they are entered the day before): counted
  // in the totals, but said apart so an instructor does not read them as hours given.
  const upcomingHours = useMemo(() => {
    const t = emptyHours()
    for (const l of inPeriod) if (l.date > today) t[l.type] += l.duration_hours
    return t
  }, [inPeriod, today])

  // ── Outlook: my upcoming students inside the chosen horizon ───────────────────
  const outlook = useMemo(() => {
    const end = horizon === '1w' ? addDaysISO(today, 6) : horizon === '2w' ? addDaysISO(today, 13)
      : horizon === '1m' ? addDaysISO(today, 30) : addDaysISO(today, 240)
    // Hours given so far per student and discipline (a lesson with no discipline is a kite lesson).
    const doneBy = new Map<string, number>()
    for (const l of lessons) {
      const kind = (l.discipline ?? 'kite') === 'kite' ? 'kite' : 'wing'
      for (const pid of l.participant_ids ?? []) {
        const k = `${pid}|${kind}`
        doneBy.set(k, (doneBy.get(k) ?? 0) + l.duration_hours)
      }
    }
    const rows = intents.flatMap(i => {
      const stay = stayDates.get(i.booking_id)         // absent = cancelled, over, or not a stay
      if (!stay) return []
      const from = i.window_start ?? stay.check_in
      const to = i.window_end ?? stay.check_out
      if (to < today || from > end) return []
      const done = doneBy.get(`${i.participant_id}|${i.kind}`) ?? 0
      const g = students.get(i.participant_id)
      return [{ ...i, from, to, done, name: g ? `${displayFirstName(g.first_name)} ${g.last_name}`.trim() : '—' }]
    }).sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name))
    const sum = (k: 'kite' | 'wing') => rows.filter(r => r.kind === k).reduce((s, r) => s + (r.planned_hours ?? 0), 0)
    return { rows, kite: sum('kite'), wing: sum('wing') }
  }, [intents, stayDates, lessons, students, horizon, today])

  // ── Team load: everybody's planned hours, bucketed by day (week in season mode) ──
  const team = useMemo(() => {
    const endIso = horizon === '1w' ? addDaysISO(today, 6) : horizon === '2w' ? addDaysISO(today, 13)
      : horizon === '1m' ? addDaysISO(today, 30) : addDaysISO(today, 240)
    const step = horizon === 'season' ? 7 : 1
    const buckets: { from: string; to: string; kite: number; wing: number; unassigned: number }[] = []
    for (let d = today; d <= endIso; d = addDaysISO(d, step)) {
      const to = addDaysISO(d, step - 1)
      buckets.push({ from: d, to: to > endIso ? endIso : to, kite: 0, wing: 0, unassigned: 0 })
    }
    const perInstructor = new Map<string, number>()
    let unassignedTotal = 0
    for (const r of teamLoad) {
      if (r.day > endIso) continue
      const b = buckets.find(x => r.day >= x.from && r.day <= x.to)
      if (!b) continue
      b[r.kind] += r.hours
      if (r.instructor_id) perInstructor.set(r.instructor_id, (perInstructor.get(r.instructor_id) ?? 0) + r.hours)
      else { b.unassigned += r.hours; unassignedTotal += r.hours }
    }
    const people = [...perInstructor.entries()]
      .map(([id, h]) => ({ id, h, name: teamNames.get(id) ?? '—' }))
      .sort((a, b) => b.h - a.h)
    return { buckets, people, unassignedTotal, any: teamLoad.length > 0 }
  }, [teamLoad, teamNames, horizon, today])

  const horizons: { v: Horizon; label: string }[] = [
    { v: '1w', label: tr.h_1w[lang] }, { v: '2w', label: tr.h_2w[lang] },
    { v: '1m', label: tr.h_1m[lang] }, { v: 'season', label: tr.h_season[lang] },
  ]
  const short = (iso: string) => fromISODate(iso).toLocaleDateString(LOCALE[lang], { day: '2-digit', month: '2-digit' })

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center">
        <p className="text-gray-400 dark:text-gray-400">{tr.loading[lang]}</p>
      </div>
    )
  }

  if (!instructor) {
    // Could not ask ≠ not found: a dead link and a dropped connection say different things.
    if (loadFailed) return <LoadFailedScreen lang={lang} />
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center">
        <p className="text-gray-500 dark:text-gray-400">{tr.not_found[lang]}</p>
      </div>
    )
  }

  const typeCard: Record<LessonType, string> = {
    private:     'border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-300',
    group:       'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-300',
    supervision: 'border-purple-200 dark:border-purple-900 bg-purple-50 dark:bg-purple-950/40 text-purple-900 dark:text-purple-300',
  }

  const periodTitle = mode === 'month' ? monthName(month, lang) : `${tr.season[lang]} ${seasonLabel(season)}`

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">

        {loadFailed && <LoadIssueBanner lang={lang} />}

        {/* Header */}
        <div className="bg-gradient-to-r from-blue-600 to-blue-700 rounded-xl text-white px-6 py-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-blue-200 dark:text-blue-300 text-sm font-medium uppercase tracking-wide mb-1">{tr.title[lang]}</p>
              <h1 className="text-2xl md:text-3xl font-bold">{instructor.first_name} {instructor.last_name}</h1>
            </div>
            <Segmented value={lang} onChange={setLang}
              options={LANGS.map(l => ({ v: l.code, label: `${l.flag} ${l.code.toUpperCase()}` }))} />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Segmented value={tab} onChange={setTab}
              options={[{ v: 'hours', label: `⏱️ ${tr.tab_hours[lang]}` }, { v: 'outlook', label: `🔭 ${tr.tab_outlook[lang]} · ${tr.in_test[lang]}` }]} />
            {tab === 'hours' && (
              <Segmented value={mode} onChange={setMode}
                options={[{ v: 'month', label: `📅 ${tr.month[lang]}` }, { v: 'season', label: `🌊 ${tr.season[lang]}` }]} />
            )}
          </div>
        </div>

        {tab === 'outlook' && (<>
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          🧪 <b>{tr.in_test[lang]}</b> — {tr.test_note[lang]}
        </div>
        {!outlookLoaded || (intents.length === 0 && stayDates.size === 0 && !team.any) ? (
          <p className="text-sm text-gray-400 dark:text-gray-400 italic py-6 text-center">{outlookLoaded ? tr.no_outlook_data[lang] : tr.loading[lang]}</p>
        ) : null}
        {/* Outlook — my upcoming students (read-only) */}
        {(intents.length > 0 || stayDates.size > 0) && (
          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden">
            <div className="px-5 py-3 border-b bg-emerald-50 dark:bg-emerald-950/40 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-emerald-800 dark:text-emerald-400">{tr.outlook[lang]}</h2>
              <Segmented value={horizon} onChange={setHorizon} options={horizons} />
            </div>
            {outlook.rows.length === 0 ? (
              <p className="text-sm text-gray-400 dark:text-gray-400 italic py-6 text-center">{tr.no_outlook[lang]}</p>
            ) : (
              <>
                <p className="px-5 pt-3 text-xs font-bold text-gray-600 dark:text-gray-400">
                  {tr.planned[lang]}: {tr.kite[lang]} {fmtH(outlook.kite)} {tr.hours_unit[lang]} · {tr.wing[lang]} {fmtH(outlook.wing)} {tr.hours_unit[lang]}
                </p>
                <ul className="p-3 space-y-1.5">
                  {outlook.rows.map(r => {
                    const left = r.prepaid_hours != null ? r.prepaid_hours - r.done : null
                    return (
                      <li key={r.id} className="rounded-lg border border-gray-200 dark:border-gray-800 px-3 py-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                        <span className="text-sm font-bold text-gray-900 dark:text-gray-100">{r.name}</span>
                        <span className={`text-xs font-bold rounded-full px-2 py-0.5 ${r.kind === 'kite'
                          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'}`}>
                          {tr[r.kind][lang]}
                        </span>
                        <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400">{short(r.from)} → {short(r.to)}</span>
                        <span className="text-xs text-gray-600 dark:text-gray-300 w-full sm:w-auto sm:ml-auto sm:text-right">
                          {tr.planned[lang]} {r.planned_hours != null ? `${fmtH(r.planned_hours)} ${tr.hours_unit[lang]}` : '—'}
                          {' · '}{tr.done[lang]} {fmtH(r.done)} {tr.hours_unit[lang]}
                          {r.prepaid_hours != null && (
                            <> · {tr.prepaid[lang]} {fmtH(r.prepaid_hours)} {tr.hours_unit[lang]}
                              {left != null && <> · <b>{tr.left[lang]} {fmtH(left)} {tr.hours_unit[lang]}</b></>}</>
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </div>
        )}

        {/* Team load — totals for everybody, never students (read-only) */}
        {team.any && (
          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden">
            <div className="px-5 py-3 border-b bg-purple-50 dark:bg-purple-950/40">
              <h2 className="text-sm font-bold text-purple-800 dark:text-purple-400">{tr.team_load[lang]}</h2>
            </div>
            <div className="px-5 pt-3 flex flex-wrap gap-1.5">
              {team.people.map(p => (
                <span key={p.id} className={`text-xs font-bold rounded-full border px-2 py-0.5 ${p.id === instructorId
                  ? 'border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                  : 'border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300'}`}>
                  {p.name} {fmtH(p.h)} {tr.hours_unit[lang]}
                </span>
              ))}
              {team.unassignedTotal > 0 && (
                <span className="text-xs font-bold rounded-full border border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 px-2 py-0.5">
                  {tr.unassigned[lang]} {fmtH(team.unassignedTotal)} {tr.hours_unit[lang]}
                </span>
              )}
            </div>
            <div className="overflow-x-auto p-3">
              <table className="text-xs w-full">
                <thead>
                  <tr className="text-gray-500 dark:text-gray-400">
                    <th className="sticky left-0 bg-white dark:bg-gray-900"></th>
                    {team.buckets.map(b => (
                      <th key={b.from} className="font-medium px-2 py-1 whitespace-nowrap">
                        {b.from === b.to ? short(b.from) : `${short(b.from)}–${short(b.to)}`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {([['kite', 'text-blue-700 dark:text-blue-300'], ['wing', 'text-teal-700 dark:text-teal-300'],
                     ['unassigned', 'text-red-600 dark:text-red-400 font-bold']] as const).map(([k, cls]) => (
                    <tr key={k}>
                      <td className={`px-2 py-1 sticky left-0 bg-white dark:bg-gray-900 whitespace-nowrap ${k === 'unassigned' ? cls : 'text-gray-700 dark:text-gray-300'}`}>
                        {k === 'unassigned' ? `⚠ ${tr.unassigned[lang]}` : tr[k][lang]}
                      </td>
                      {team.buckets.map(b => (
                        <td key={b.from} className={`text-center px-2 py-1 ${cls}`}>{b[k] > 0.04 ? fmtH(b[k]) : ''}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        </>)}

        {tab === 'hours' && (<>
        {/* Period picker */}
        {mode === 'month' ? (
          <div className="flex items-center justify-between gap-2 bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 px-3 py-2">
            <button onClick={() => setMonth(m => shiftMonth(m, -1))} aria-label="Previous month"
              className="px-3 py-2 rounded-lg text-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800">◀</button>
            <div className="text-center">
              <div className="font-bold text-gray-900 dark:text-gray-100 capitalize">{monthName(month, lang)}</div>
              {month !== monthOf(today) && (
                <button onClick={() => setMonth(monthOf(today))}
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline">{tr.today[lang]}</button>
              )}
            </div>
            <button onClick={() => setMonth(m => shiftMonth(m, 1))} aria-label="Next month"
              className="px-3 py-2 rounded-lg text-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800">▶</button>
          </div>
        ) : (
          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 px-4 py-3">
            <select value={season} onChange={e => setSeason(Number(e.target.value))}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-lg text-sm bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100">
              {seasonOptions.map(y => <option key={y} value={y}>{tr.season[lang]} {seasonLabel(y)}</option>)}
            </select>
          </div>
        )}

        {/* Student search — narrows the list and the totals below */}
        <div className="flex items-center gap-2 bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 px-3 py-2">
          <span aria-hidden className="text-gray-400">🔍</span>
          {/* type=text: a search input adds its own ✕ next to « Clear » (and iOS shows none) */}
          <input type="text" inputMode="search" enterKeyHint="search" value={query} onChange={e => setQuery(e.target.value)}
            placeholder={tr.search[lang]} aria-label={tr.search[lang]}
            className="flex-1 min-w-0 bg-transparent py-1.5 text-base text-gray-900 dark:text-gray-100 placeholder-gray-400 outline-none" />
          {searching && (
            <button onClick={() => setQuery('')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 px-2 py-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800">
              {tr.clear[lang]}
            </button>
          )}
        </div>

        {/* Totals */}
        <div className="space-y-3">
          {/* No grand total on purpose: private / group / supervision are paid at different rates. */}
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
            <span className="capitalize">{periodTitle}</span>
            {searching && <span className="normal-case"> · {tr.filtered[lang]} « {query.trim()} »</span>}
          </p>
          <div className="grid grid-cols-3 gap-3">
            {TYPES.map(t => (
              <div key={t} className={`rounded-xl border px-3 py-4 ${typeCard[t]}`}>
                <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide">
                  <TypeLetter t={t} label={tr[t][lang]} /><span className="opacity-80 truncate">{tr[t][lang]}</span>
                </p>
                <p className="mt-1 text-2xl md:text-3xl font-bold">{fmtH(totals[t])} {tr.hours_unit[lang]}</p>
                <p className="text-xs opacity-80">{counts[t]} {tr.lessons[lang]}</p>
                {upcomingHours[t] > 0 && (
                  <p className="text-xs opacity-80 italic">{tr.incl[lang]} {fmtH(upcomingHours[t])} {tr.hours_unit[lang]} {tr.upcoming[lang]}</p>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Month by month (season only) */}
        {mode === 'season' && months.length > 0 && (
          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden">
            <div className="px-5 py-3 border-b bg-gray-50 dark:bg-gray-800">
              <h2 className="text-sm font-bold text-gray-700 dark:text-gray-300">{tr.by_month[lang]}</h2>
            </div>
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 dark:bg-gray-800 border-b text-xs text-gray-500 dark:text-gray-400">
                  <th className="px-3 py-2 text-left font-medium">{tr.col_month[lang]}</th>
                  {TYPES.map(t => <th key={t} className="px-2 py-2 text-right font-medium">{tr[t][lang]}</th>)}
                </tr>
              </thead>
              <tbody>
                {months.map(([key, h]) => (
                  <tr key={key} onClick={() => { setMonth(key); setMode('month') }}
                    className="border-b cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800">
                    <td className="px-3 py-2 font-medium capitalize text-gray-800 dark:text-gray-200">{monthName(key, lang)}</td>
                    {TYPES.map(t => (
                      <td key={t} className="px-2 py-2 text-right text-gray-600 dark:text-gray-400">{h[t] ? fmtH(h[t]) : '–'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        )}

        {/* Week by week, newest first — one line per lesson */}
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden">
          <div className="px-5 py-3 border-b border-gray-200 dark:border-gray-800 bg-blue-50 dark:bg-blue-950/40 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-blue-800 dark:text-blue-400">{tr.by_day[lang]}</h2>
            {weeks.length > 1 && !searching && (
              <button onClick={() => setAll(!anyOpen)}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 px-2 py-1 rounded hover:bg-blue-100 dark:hover:bg-blue-900/40">
                {anyOpen ? tr.collapse_all[lang] : tr.expand_all[lang]}
              </button>
            )}
          </div>
          {weeks.length === 0 ? (
            <p className="text-sm text-gray-400 dark:text-gray-400 italic py-6 text-center">{tr.no_hours[lang]}</p>
          ) : (
            <div className="divide-y divide-gray-200 dark:divide-gray-800">
              {weeks.map(w => {
                const open = isOpen(w.key)
                const current = w.key === mondayOf(today)
                return (
                  <div key={w.key}>
                    <button onClick={() => toggleWeek(w.key)} aria-expanded={open}
                      className={`w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60 ${current ? 'bg-amber-50/60 dark:bg-amber-950/20' : ''}`}>
                      <span className="w-3 text-gray-400 text-xs" aria-hidden>{open ? '▾' : '▸'}</span>
                      <span className="font-bold tabular-nums text-gray-900 dark:text-gray-100">{short(w.from)} → {short(w.to)}</span>
                      {current && <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">{tr.this_week[lang]}</span>}
                      <span className="ml-auto flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-300 tabular-nums">
                        {TYPES.filter(t => w.hours[t] > 0).map(t => (
                          <span key={t} className="inline-flex items-center gap-1">
                            <TypeLetter t={t} label={tr[t][lang]} />{fmtH(w.hours[t])} {tr.hours_unit[lang]}
                          </span>
                        ))}
                        <span className="font-normal text-gray-400">· {w.count} {tr.lessons[lang]}</span>
                      </span>
                    </button>
                    {open && w.days.map(d => {
                      const isToday = d.date === today
                      const future = d.date > today
                      return (
                        <div key={d.date} className={isToday ? 'bg-amber-50/60 dark:bg-amber-950/20' : ''}>
                          <p className="px-4 pt-2 pb-0.5 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            <span className="capitalize">{dayLabel(d.date, lang)}</span>
                            {isToday && <span className="ml-2 normal-case text-amber-700 dark:text-amber-400">{tr.today_lbl[lang]}</span>}
                            {future && <span className="ml-2 normal-case font-medium italic">{tr.upcoming[lang]}</span>}
                          </p>
                          <ul className="pb-1.5">
                            {d.items.map(it => (
                              <li key={it.id} className={`flex items-start gap-2 px-4 py-1 text-sm ${future ? 'text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100'}`}>
                                <span className="tabular-nums w-[6.5rem] shrink-0">{it.start}–{it.end}</span>
                                <TypeLetter t={it.type} label={tr[it.type][lang]} />
                                <span className="tabular-nums w-10 shrink-0 text-right font-semibold">{fmtH(it.hours)} {tr.hours_unit[lang]}</span>
                                <span className="min-w-0 flex-1 break-words">
                                  {it.wing && (
                                    <span className="mr-1.5 rounded px-1 py-px text-[10px] font-bold uppercase bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                                      {tr.wing[lang]}
                                    </span>
                                  )}
                                  {it.names.length > 0 ? it.names.join(', ') : '—'}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        </>)}

        <p className="text-center text-xs text-gray-300 dark:text-gray-500">
          Bilene Kite Center · {tr.footer[lang]} {new Date().toLocaleDateString(LOCALE[lang])}
        </p>

      </div>
    </div>
  )
}

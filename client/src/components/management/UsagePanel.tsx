import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../../lib/supabase'
import { addDaysISO, todayISO } from '../../utils/dates'
import { KNOWN_PAGES, KNOWN_TABS } from '../../lib/usageCatalog'

/** Which screens gui and Teresa actually open — to decide what the menu can lose.
 *
 *  Fed by lib/usageTracker.ts: a count per account, per page (`taxis`) or tab
 *  (`taxis#drivers`), per day. Pages opened, not time spent. A page's tabs sit
 *  under it, folded by default (click the page, or "Expand all"). */

interface UsageRow { page: string; user_label: string; views: number }

const PERIODS = [
  { id: '7',   label: '7 days',   days: 7 },
  { id: '30',  label: '30 days',  days: 30 },
  { id: '90',  label: '90 days',  days: 90 },
  { id: 'all', label: 'All time', days: null },
] as const

interface Line { key: string; page: string; tab: string | null; total: number; by: Record<string, number> }
/** A page and its tabs (the ones never opened are there too, at 0). */
interface Group { head: Line; tabs: Line[] }

const SORTS = [
  { id: 'most',  label: 'Most used' },
  { id: 'least', label: 'Least used' },
  { id: 'az',    label: 'A → Z' },
] as const
type SortId = (typeof SORTS)[number]['id']

const COLORS = ['bg-blue-500', 'bg-amber-500', 'bg-emerald-500']

export default function UsagePanel() {
  const [period, setPeriod]   = useState<(typeof PERIODS)[number]['id']>('30')
  const [rows, setRows]       = useState<UsageRow[]>([])
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  // Pages whose tabs are unfolded. Empty = everything folded (the default).
  const [open, setOpen]       = useState<Set<string>>(new Set())
  const [sort, setSort]       = useState<SortId>('most')

  useEffect(() => {
    setLoading(true)
    const days = PERIODS.find(p => p.id === period)?.days ?? null
    supabase.rpc('get_page_usage', { p_since: days === null ? null : addDaysISO(todayISO(), -days) })
      .then(({ data, error }) => {
        // Migration not run on this database yet: say so, nothing else breaks.
        if (error) { setMissing(true); setRows([]) }
        else { setMissing(false); setRows(((data ?? []) as UsageRow[]).map(r => ({ ...r, views: Number(r.views) }))) }
        setLoading(false)
      })
  }, [period])

  const people = useMemo(() => {
    const t = new Map<string, number>()
    rows.forEach(r => t.set(r.user_label, (t.get(r.user_label) ?? 0) + (r.page.includes('#') ? 0 : r.views)))
    return [...t.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  }, [rows])

  // Pages and tabs, sorted; the catalogue adds what was never opened (total 0).
  const groups = useMemo(() => {
    const byKey = new Map<string, Line>()
    const line = (key: string): Line => {
      const [page, tab = null] = key.split('#')
      let l = byKey.get(key)
      if (!l) { l = { key, page, tab, total: 0, by: {} }; byKey.set(key, l) }
      return l
    }
    for (const r of rows) {
      const l = line(r.page)
      l.total += r.views
      l.by[r.user_label] = (l.by[r.user_label] ?? 0) + r.views
    }
    KNOWN_PAGES.forEach(p => line(p))
    Object.entries(KNOWN_TABS).forEach(([p, tabs]) => tabs.forEach(t => line(`${p}#${t}`)))

    const cmp = (x: Line, y: Line) =>
      sort === 'az' ? (x.tab ?? x.page).localeCompare(y.tab ?? y.page)
      : sort === 'least' ? x.total - y.total || (x.tab ?? x.page).localeCompare(y.tab ?? y.page)
      : y.total - x.total || (x.tab ?? x.page).localeCompare(y.tab ?? y.page)
    const all = [...byKey.values()]
    const pages = all.filter(l => !l.tab).sort(cmp)
    const tabsOf = (p: string) => all.filter(l => l.tab && l.page === p).sort(cmp)
    const out: Group[] = pages.map(p => ({ head: p, tabs: tabsOf(p.page) }))
    // A tab whose page line is missing (page count lost) still shows, on its own.
    const shown = new Set(out.flatMap(g => g.tabs.map(t => t.key)))
    all.filter(l => l.tab && !shown.has(l.key)).sort(cmp).forEach(l => out.push({ head: l, tabs: [] }))
    return out
  }, [rows, sort])

  // Headline numbers. A page's count is its opens; tabs are a finer grain, not added.
  const summary = useMemo(() => {
    const pages = groups.filter(g => !g.head.tab).map(g => g.head)
    const tabs = groups.flatMap(g => g.tabs)
    const top = [...pages].sort((x, y) => y.total - x.total)[0]
    return {
      opens: pages.reduce((n, l) => n + l.total, 0),
      top: top && top.total > 0 ? top : null,
      unusedPages: pages.filter(l => l.total === 0).length,
      unusedTabs: tabs.filter(l => l.total === 0).length,
    }
  }, [groups])

  const foldable = groups.filter(g => g.tabs.length > 0)
  const allOpen = foldable.length > 0 && foldable.every(g => open.has(g.head.key))
  const toggle = (key: string) => setOpen(prev => {
    const n = new Set(prev)
    if (n.has(key)) n.delete(key); else n.add(key)
    return n
  })

  // One scale for every bar, folded or not, so unfolding never rescales the page.
  const max = Math.max(1, ...groups.flatMap(g => [g.head, ...g.tabs]).map(l => Math.max(0, ...Object.values(l.by))))

  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl border shadow-sm p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-1">
        <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200">Usage</h2>
        <div className="flex gap-1">
          {PERIODS.map(p => (
            <button key={p.id} onClick={() => setPeriod(p.id)}
              className={`px-3 py-1 rounded-lg text-sm border ${period === p.id
                ? 'bg-gray-800 text-white border-gray-800 dark:bg-gray-200 dark:text-gray-900 dark:border-gray-200'
                : 'border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'}`}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
        Pages and tabs opened by each admin account — opens, not time spent. Shared links are not counted.
      </p>

      {loading ? (
        <p className="text-gray-400 dark:text-gray-400 text-sm py-6 text-center">Loading…</p>
      ) : missing ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 py-6 text-center">
          Not collecting yet — run <code className="font-mono text-xs">2026-11-15c_page_views.sql</code> on
          this database. Everything else keeps working without it.
        </p>
      ) : groups.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 py-6 text-center">Nothing counted yet for this period.</p>
      ) : (
        <>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
            <b>{summary.opens}</b> page opens
            {summary.top && <> · most used: <b>{summary.top.page}</b> ({summary.top.total})</>}
            {' · '}
            <span className={summary.unusedPages + summary.unusedTabs > 0 ? 'text-amber-600 dark:text-amber-400' : ''}>
              never opened: <b>{summary.unusedPages}</b> page{summary.unusedPages === 1 ? '' : 's'}, <b>{summary.unusedTabs}</b> tab{summary.unusedTabs === 1 ? '' : 's'}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-4 mb-3 text-xs text-gray-500 dark:text-gray-400">
            {people.map((p, i) => (
              <span key={p} className="flex items-center gap-1.5">
                <span className={`inline-block w-3 h-3 rounded-sm ${COLORS[i % COLORS.length]}`} />{p}
              </span>
            ))}
            <div className="ml-auto flex items-center gap-2">
              <select value={sort} onChange={e => setSort(e.target.value as SortId)} aria-label="Sort"
                className="rounded border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-1.5 py-0.5">
                {SORTS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            {foldable.length > 0 && (
              <button onClick={() => setOpen(allOpen ? new Set() : new Set(foldable.map(g => g.head.key)))}
                className="px-2 py-0.5 rounded border border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800">
                {allOpen ? 'Collapse all' : 'Expand all'}
              </button>
            )}
            </div>
          </div>
          <div className="space-y-1">
            {groups.map(g => {
              const isOpen = open.has(g.head.key)
              return (
                <div key={g.head.key}>
                  <Row l={g.head} people={people} max={max}
                    fold={g.tabs.length > 0 ? { open: isOpen, count: g.tabs.length, onToggle: () => toggle(g.head.key) } : undefined} />
                  {isOpen && g.tabs.map(t => <Row key={t.key} l={t} people={people} max={max} />)}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

interface RowProps {
  l: Line; people: string[]; max: number
  /** Only on a page that has tabs: folds/unfolds them. */
  fold?: { open: boolean; count: number; onToggle: () => void }
}

function Row({ l, people, max, fold }: RowProps) {
  const label = l.tab ?? l.page
  const unused = l.total === 0
  return (
    <div className={`flex items-center gap-3 py-1 ${l.tab ? 'pl-6' : 'border-t border-gray-100 dark:border-gray-800 pt-2'}`}>
      <div className={`w-32 sm:w-40 shrink-0 ${unused ? 'opacity-50' : ''} ${l.tab ? 'text-xs text-gray-500 dark:text-gray-400' : 'text-sm font-medium text-gray-800 dark:text-gray-200'}`}>
        {fold ? (
          <button onClick={fold.onToggle} aria-expanded={fold.open}
            title={fold.open ? 'Hide tabs' : `Show ${fold.count} tab${fold.count > 1 ? 's' : ''}`}
            className="flex items-center gap-1 w-full text-left hover:text-blue-600 dark:hover:text-blue-400">
            <span className="w-3 text-xs text-gray-400">{fold.open ? '▾' : '▸'}</span>
            <span className="truncate">{label}</span>
            <span className="text-xs font-normal text-gray-400 dark:text-gray-500">{fold.count}</span>
          </button>
        ) : (
          <div className={`truncate ${l.tab ? '' : 'pl-4'}`}>{label}</div>
        )}
      </div>
      <div className="flex-1 space-y-0.5">
        {people.map((p, i) => {
          const n = l.by[p] ?? 0
          return (
            <div key={p} className="flex items-center gap-2">
              <div className="flex-1 h-2 rounded bg-gray-100 dark:bg-gray-800 overflow-hidden">
                <div className={`h-full ${COLORS[i % COLORS.length]}`} style={{ width: `${(n / max) * 100}%` }} />
              </div>
              <span className="w-10 text-right text-xs tabular-nums text-gray-500 dark:text-gray-400">{n}</span>
            </div>
          )
        })}
      </div>
      <div className="w-10 shrink-0 text-right text-sm font-semibold tabular-nums text-gray-700 dark:text-gray-300"
        title="Total, all accounts">{l.total}</div>
    </div>
  )
}

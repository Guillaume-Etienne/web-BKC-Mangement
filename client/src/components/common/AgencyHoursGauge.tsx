import type { AgencyHoursPool } from '../accounting/utils'

/** The gauge's words. The admin panel keeps the English defaults; the guest's
 *  page passes its own, in the guest's language. */
export interface AgencyHoursText {
  /** "{agency}" and "{h}" filled in. */
  title: string
  done: string
  left: string
  /** "{h}" filled in. */
  extraOne: string
  /** "{h}" and "{n}" filled in. */
  extraMany: string
}

const EN: AgencyHoursText = {
  title: '{agency} package — {h} h of lessons included',
  done: 'done',
  left: 'left',
  extraOne: '+ {h} h not covered by the package (1 lesson), billed separately.',
  extraMany: '+ {h} h not covered by the package ({n} lessons), billed separately.',
}

/** "6.5 h / 14 h" with a bar — the agency's lesson packages read as one pool.
 *  Same component on the accounting panel and on the guest's page, so the two
 *  can never show different counts. */
export default function AgencyHoursGauge({ pool, agencyName, text = EN, fmtNum = String }: {
  pool: AgencyHoursPool
  agencyName: string
  text?: AgencyHoursText
  /** 1.5 → "1,5" in the reader's language. */
  fmtNum?: (n: number) => string
}) {
  const pct = Math.min(100, (pool.used / pool.included) * 100)
  const full = pool.used >= pool.included
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">
          🏄 {text.title.replace('{agency}', agencyName).replace('{h}', fmtNum(pool.included))}
        </span>
        <span className="text-sm tabular-nums text-gray-600 dark:text-gray-400">
          <span className="font-semibold">{fmtNum(pool.used)} h</span> {text.done} ·{' '}
          <span className={`font-semibold ${full ? 'text-gray-500 dark:text-gray-400' : 'text-green-600 dark:text-green-400'}`}>{fmtNum(pool.left)} h</span> {text.left}
        </span>
      </div>
      <div className="h-2 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
        <div className={`h-full rounded-full ${full ? 'bg-gray-400 dark:bg-gray-500' : 'bg-indigo-500'}`} style={{ width: `${pct}%` }} />
      </div>
      {pool.extra > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          {(pool.extraLessons > 1 ? text.extraMany : text.extraOne)
            .replace('{h}', fmtNum(pool.extra)).replace('{n}', String(pool.extraLessons))}
        </p>
      )}
    </div>
  )
}

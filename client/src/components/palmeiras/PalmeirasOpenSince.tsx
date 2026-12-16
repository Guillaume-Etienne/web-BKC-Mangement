// « Open since … — n days »: how long the account has been left unsettled, both
// ways, month by month. An ESSAI (gui, 2026-12-04: « fais un essai pour voir,
// prévois de pouvoir l'enlever facilement ») — it is switched off in ONE place:
// SHOW_OPEN_SINCE in PalmeirasStatementView. Shown to both sides.
import { fmtDate } from '../../utils/dates'
import { type OpenSummary, fmtEurCents, fmtMzn, fmtMonthLong } from '../../utils/palmeirasStatement'

function money(mzn: number | null, eur: number, exact: boolean, showEur: boolean) {
  if (mzn === null) return fmtEurCents(eur)
  return `${fmtMzn(mzn, exact || !mzn)}${showEur && eur ? ` (≈ ${fmtEurCents(eur)})` : ''}`
}

export default function PalmeirasOpenSince({ open, showEur = false }: { open: OpenSummary; showEur?: boolean }) {
  if (!open.since) return null
  const u = open.unmatched
  const net = open.toUsMzn !== null && open.toPalmeirasMzn !== null ? open.toUsMzn - open.toPalmeirasMzn : null
  const netEur = open.toUs - open.toPalmeiras
  const netText = (() => {
    const v = net ?? netEur
    if (Math.abs(v) < (net !== null ? 0.5 : 0.01)) return 'the two sides cancel out'
    const amt = money(net !== null ? Math.abs(net) : null, Math.abs(netEur), open.exact, showEur)
    return v > 0 ? `the Palmeiras owes BKC ${amt}` : `BKC owes the Palmeiras ${amt}`
  })()
  const late = open.days > 60
  return (
    <section className={`rounded-xl border p-4 sm:p-5 print:p-3 break-inside-avoid ${late
      ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900'
      : 'bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-900'}`}>
      <p className={`text-lg font-bold ${late ? 'text-red-800 dark:text-red-300' : 'text-orange-800 dark:text-orange-300'}`}>
        Open since {fmtDate(open.since)} — {open.days} day{open.days === 1 ? '' : 's'}
      </p>
      <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
        Not settled yet: <span className="font-semibold text-emerald-700 dark:text-emerald-400">owed to BKC {money(open.toUsMzn, open.toUs, open.exact, showEur)}</span>
        {' · '}<span className="font-semibold text-amber-700 dark:text-amber-400">owed to the Palmeiras {money(open.toPalmeirasMzn, open.toPalmeiras, open.exact, showEur)}</span>
        {' · '}net: <span className="font-semibold">{netText}</span>
      </p>
      <ul className="mt-3 print:mt-2 flex flex-wrap gap-2 print:gap-1.5 text-xs">
        {open.months.map(m => (
          <li key={m.month} className="rounded-lg bg-white/80 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-800 px-2.5 py-1.5">
            <span className="font-semibold text-gray-800 dark:text-gray-200">{fmtMonthLong(m.month)}</span>
            {m.toUs ? <span className="ml-2 text-emerald-700 dark:text-emerald-400">BKC {money(m.toUsMzn, m.toUs, m.exact, showEur)}</span> : null}
            {m.toPalmeiras ? <span className="ml-2 text-amber-700 dark:text-amber-400">Palmeiras {money(m.toPalmeirasMzn, m.toPalmeiras, m.exact, showEur)}</span> : null}
          </li>
        ))}
      </ul>
      {(u.byUs > 0 || u.byThem > 0) && (
        <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
          Payments not yet matched to lines:
          {u.byUs > 0 && <> BKC paid {money(u.byUsMzn, u.byUs, true, showEur)}</>}
          {u.byUs > 0 && u.byThem > 0 && ' ·'}
          {u.byThem > 0 && <> the Palmeiras paid {money(u.byThemMzn, u.byThem, true, showEur)}</>}
          {' '}— the balance above already counts them.
        </p>
      )}
    </section>
  )
}

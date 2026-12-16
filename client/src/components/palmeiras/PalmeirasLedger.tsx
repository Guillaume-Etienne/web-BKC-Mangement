// The « Table » view of the Palmeiras account: a bank-statement-like ledger.
// Rows in date order, a running balance, a subtotal and closing balance per
// month, payments between us as rows of their own, then a « today » line and
// what is not due yet (greyed, out of the balance). Shared by the admin tab and
// the Palmeiras share page. A table that scrolls sideways on a phone, rather
// than a second card layout: a ledger is read across its columns.
//
// Amounts are in meticals, the Palmeiras' currency (2026-11-08); the euro
// equivalents show only on request (`showEur`). The « Billed » and « Margin »
// columns — BKC's own figures, in euros — exist only when `stayInternals` is
// passed, which the share page never does.
import type { ReactNode } from 'react'
import { fmtDate, todayISO } from '../../utils/dates'
import {
  type Statement, type LedgerKind, type LedgerRow, type StayInternal, type StayInternals,
  buildLedger, fmtEurCents, fmtMonthLong, balanceSentence, balanceSentenceMzn, fmtMzn, rowMzn,
  summarizeInternals, PALMEIRAS_COMMISSION_PCT,
} from '../../utils/palmeirasStatement'
import { STAY_STATUS_CLS, STAY_STATUS_TEXT } from '../../utils/palmeirasStayStatus'
import PalmeirasLegend from './PalmeirasLegend'

export const KIND_BADGE: Record<LedgerKind, { label: string; cls: string }> = {
  stay_ours:   { label: 'Booked & paid via BKC', cls: 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300' },
  stay_direct: { label: 'Paid to the Palmeiras', cls: 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300' },
  adjustment:  { label: 'Adjustment',            cls: 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300' },
  rent:        { label: "🏠 BKC's house",         cls: 'bg-orange-500 dark:bg-orange-600 text-white font-semibold' },
  card:        { label: 'Card terminal',         cls: 'bg-teal-100 dark:bg-teal-900/30 text-teal-800 dark:text-teal-300' },
  entry:       { label: 'Other',                 cls: 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300' },
  settlement:  { label: 'Payment',               cls: 'bg-emerald-600 text-white' },
  // A combined line wears the badge of its `look` (Row); this one is the fallback.
  group:       { label: 'Combined',              cls: 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300' },
}

const signedEur = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtEurCents(Math.abs(n))}`

/** The small line under an amount: its euro equivalent. */
function EurLine({ eur, show }: { eur: number; show: boolean }) {
  if (!show || !eur) return null
  return <div className="text-[11px] font-normal tabular-nums whitespace-nowrap text-gray-500 dark:text-gray-400">≈ {fmtEurCents(Math.abs(eur))}</div>
}

/** An amount in meticals — its euros when there is no rate to convert it. */
function Money({ eur, mzn, exact, side, showEur }: { eur: number; mzn: number | null; exact: boolean; side: 'us' | 'palm'; showEur: boolean }) {
  if (!eur && !mzn) return <span className="text-gray-300 dark:text-gray-600">–</span>
  const cls = eur < 0
    ? 'text-gray-700 dark:text-gray-300'          // a payment: it reduces that side
    : side === 'us' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
  const sign = eur < 0 ? '−' : ''
  return <>
    <span className={`font-semibold tabular-nums whitespace-nowrap ${cls}`}>
      {mzn !== null ? fmtMzn(Math.abs(mzn), exact, sign) : `${sign}${fmtEurCents(Math.abs(eur))}`}
    </span>
    {mzn !== null && <EurLine eur={eur} show={showEur} />}
  </>
}

function Balance({ eur, mzn, exact, showEur }: { eur: number | null; mzn: number | null | undefined; exact: boolean; showEur: boolean }) {
  if (eur === null) return <span className="text-gray-300 dark:text-gray-600">—</span>
  const value = mzn ?? eur
  const settled = mzn != null ? Math.abs(mzn) < 0.5 : Math.abs(eur) < 0.01
  if (settled) return <span className="tabular-nums text-gray-500">{mzn != null ? '0 MZN' : '0 €'}</span>
  return <>
    <span className={`tabular-nums whitespace-nowrap font-medium ${value > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
      {mzn != null ? fmtMzn(Math.abs(mzn), exact, value > 0 ? '+' : '−') : `${value > 0 ? '+' : '−'}${fmtEurCents(Math.abs(eur))}`}
    </span>
    {mzn != null && <EurLine eur={eur} show={showEur} />}
  </>
}

/** What a stay brought the Palmeiras before our commission (« Won »): their
 *  price in meticals when known, else its euros at the rate of its date (≈). */
function wonMzn(r: Pick<LedgerRow, 'won' | 'wonMzn' | 'rate'>): { mzn: number | null; exact: boolean } {
  if (r.wonMzn) return { mzn: r.wonMzn, exact: true }
  return { mzn: r.won && r.rate ? r.won * r.rate : null, exact: false }
}

function Won({ eur, mzn, exact, showEur, bold }: { eur: number; mzn: number | null; exact: boolean; showEur: boolean; bold?: boolean }) {
  if (!eur && !mzn) return <span className="text-gray-300 dark:text-gray-600">–</span>
  return <>
    <span className={`${bold ? 'font-bold' : 'font-semibold'} tabular-nums whitespace-nowrap text-sky-700 dark:text-sky-400`}>
      {mzn !== null ? fmtMzn(mzn, exact) : fmtEurCents(eur)}
    </span>
    {mzn !== null && <EurLine eur={eur} show={showEur} />}
  </>
}

const adminCell = 'px-3 py-2 text-right border-l border-gray-200 dark:border-gray-700'

/** Admin only: what we billed for the stay and what is left once the Palmeiras is paid. */
function InternalCells({ row }: { row: StayInternal | undefined }) {
  if (!row) return <>
    <td className="px-3 py-2 border-l border-gray-200 dark:border-gray-700" />
    <td className="px-3 py-2" />
  </>
  return <>
    <td className={adminCell}>
      {row.noPrice
        ? <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300 whitespace-nowrap">No price</span>
        : row.direct ? <>
          <span className="tabular-nums whitespace-nowrap text-gray-400 dark:text-gray-500">–</span>
          <div className="text-[11px] whitespace-nowrap text-gray-500 dark:text-gray-400">paid to the Palmeiras</div>
        </> : <>
          <span className="font-semibold tabular-nums whitespace-nowrap text-gray-800 dark:text-gray-200">{fmtEurCents(row.billed)}</span>
          <div className="text-[11px] tabular-nums whitespace-nowrap text-gray-500 dark:text-gray-400">{fmtEurCents(row.sellPerNight)} / night</div>
        </>}
    </td>
    <td className="px-3 py-2 text-right">
      <span className={`font-semibold tabular-nums whitespace-nowrap ${row.margin < 0 ? 'text-red-700 dark:text-red-400' : 'text-blue-700 dark:text-blue-400'}`}>{signedEur(row.margin)}</span>
      {row.marginPct !== null && (
        <div className={`text-[11px] tabular-nums whitespace-nowrap ${row.lowMargin ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400'}`}
          title={row.lowMargin ? `Below the ${PALMEIRAS_COMMISSION_PCT}% a stay paid directly earns us` : undefined}>
          {row.lowMargin && '⚠ '}{row.marginPct.toLocaleString('fr-FR')} %
        </div>
      )}
    </td>
  </>
}

function Row({ r, muted, striped, action, showEur, internals, groupNote }: { r: LedgerRow; muted?: boolean; striped?: boolean; action?: ReactNode; showEur: boolean; internals?: StayInternals; groupNote?: string }) {
  // A stay wears its status colour (the same everywhere: palmeirasStayStatus);
  // the other lines keep the badge of their kind.
  const b = r.status
    ? { label: STAY_STATUS_TEXT.en.short[r.status], cls: STAY_STATUS_CLS[r.status].pill }
    : KIND_BADGE[r.kind === 'group' && r.look ? r.look : r.kind]
  const internal = internals?.[r.key]
  const mzn = rowMzn(r)
  const won = wonMzn(r)
  // One background per row: a missing price first, then the kinds that must
  // stand out (a payment, the rent of our house), then one row in two.
  const bg = internal?.noPrice ? 'bg-red-50/60 dark:bg-red-950/20'
    : r.kind === 'settlement' ? 'bg-emerald-50/60 dark:bg-emerald-950/20'
    : r.kind === 'rent' ? 'bg-orange-50 dark:bg-orange-950/30'
    : striped ? 'bg-gray-50 dark:bg-gray-800/40' : ''
  return (
    <tr className={`border-b border-gray-100 dark:border-gray-800 align-top print:break-inside-avoid ${muted ? 'opacity-60' : ''} ${bg}`}>
      <td className={`px-3 py-2 tabular-nums whitespace-nowrap text-gray-600 dark:text-gray-400 ${r.kind === 'rent' ? 'border-l-4 border-orange-500 dark:border-orange-600' : ''}`}>{fmtDate(r.date)}</td>
      <td className="px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`px-1.5 py-0.5 rounded text-[11px] ${b.cls}`}>{b.label}</span>
          {r.provisional && <span className="px-1.5 py-0.5 rounded text-[11px] bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300">Provisional</span>}
          {r.settledOn && <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-emerald-600 text-white whitespace-nowrap">✓ Settled {fmtDate(r.settledOn)}</span>}
          <span className="font-medium text-gray-800 dark:text-gray-200">{r.title}</span>
          {groupNote !== undefined && (
            <span className="px-1.5 py-0.5 rounded text-[11px] bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300 whitespace-nowrap"
              title={`The Palmeiras sees a combined line instead of this one. ${groupNote}`}>🔗 Combined for the Palmeiras</span>
          )}
          {action}
        </div>
        {r.detail && <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{r.detail}</div>}
      </td>
      <td className="px-3 py-2 text-right"><Won eur={r.won ?? 0} mzn={won.mzn} exact={won.exact} showEur={showEur} /></td>
      <td className="px-3 py-2 text-right"><Money eur={r.toUs} mzn={r.toUs ? mzn : null} exact={!!r.mzn} side="us" showEur={showEur} /></td>
      <td className="px-3 py-2 text-right"><Money eur={r.toPalmeiras} mzn={r.toPalmeiras ? mzn : null} exact={!!r.mzn} side="palm" showEur={showEur} /></td>
      <td className="px-3 py-2 text-right"><Balance eur={r.balance} mzn={r.balanceMzn} exact={!!r.balanceMznExact} showEur={showEur} /></td>
      {internals && (r.kind === 'adjustment'
        ? <>
          <td className="px-3 py-2 border-l border-gray-200 dark:border-gray-700" />
          <td className="px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap text-blue-700 dark:text-blue-400">{signedEur(r.toUs - r.toPalmeiras)}</td>
        </>
        : <InternalCells row={internal} />)}
    </tr>
  )
}

interface Props {
  statement: Statement
  eurMznRate: number | null
  /** Show the euro equivalent under each amount in meticals. */
  showEur?: boolean
  /** Admin only: price billed and margin per stay. Never passed by the share page. */
  stayInternals?: StayInternals
  /** Admin only: an action on each payment row (delete). */
  settlementAction?: (id: string) => ReactNode
  /** Admin only, full table: line_ref → note of the group that combines it for
   *  the Palmeiras (2026-12-15) — those rows get a « Combined » badge. */
  groupedRefs?: Map<string, string>
}

export default function PalmeirasLedger({ statement, eurMznRate: rate, showEur = false, stayInternals, settlementAction, groupedRefs }: Props) {
  const { months, upcoming } = buildLedger(statement)
  const today = todayISO()
  const th = 'px-3 py-2 text-xs font-semibold uppercase tracking-wide'
  const cols = stayInternals ? 8 : 6
  return (
    <section className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden">
      <PalmeirasLegend className="px-3 py-2 border-b border-gray-100 dark:border-gray-800" />
      <div className="overflow-x-auto print:overflow-visible">
        <table className={`w-full text-sm ${stayInternals ? 'min-w-[1020px]' : 'min-w-[800px]'} print:min-w-0`}>
          <thead className="bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-800">
            <tr>
              <th className={`${th} text-left text-gray-500 dark:text-gray-400 w-28 print:w-20`}>Date</th>
              <th className={`${th} text-left text-gray-500 dark:text-gray-400`}>Description</th>
              <th className={`${th} text-right text-sky-700 dark:text-sky-400 w-32 print:w-24`} title={`What the stays brought the Palmeiras at their price, before the ${PALMEIRAS_COMMISSION_PCT}% commission`}>Won</th>
              <th className={`${th} text-right text-emerald-700 dark:text-emerald-400 w-32 print:w-24`}>Owed to BKC</th>
              <th className={`${th} text-right text-amber-700 dark:text-amber-400 w-36 print:w-24`}>Owed to the Palmeiras</th>
              <th className={`${th} text-right text-gray-600 dark:text-gray-300 w-32 print:w-24`} title="Above 0: the Palmeiras owes BKC · below 0: BKC owes the Palmeiras">Balance</th>
              {stayInternals && <>
                <th className={`${th} text-right text-gray-600 dark:text-gray-300 w-28 border-l border-gray-200 dark:border-gray-700`} title="Internal: never shown to the Palmeiras">Billed</th>
                <th className={`${th} text-right text-blue-700 dark:text-blue-400 w-24`} title="Internal: never shown to the Palmeiras">Margin</th>
              </>}
            </tr>
          </thead>
          <tbody>
            {months.length === 0 && (
              <tr><td colSpan={cols} className="px-3 py-6 text-center text-gray-400 italic">Nothing recorded yet.</td></tr>
            )}
            {months.map(m => (<FragmentMonth key={m.month} m={m} showEur={showEur} cols={cols} internals={stayInternals} settlementAction={settlementAction} groupedRefs={groupedRefs} />))}

            {/* Today */}
            <tr className="bg-teal-600 text-white">
              <td className="px-3 py-2 font-semibold tabular-nums whitespace-nowrap">{fmtDate(today)}</td>
              <td colSpan={cols - 1} className="px-3 py-2 font-semibold">
                Today — {statement.balanceMzn !== null ? balanceSentenceMzn(statement.balanceMzn, statement.mznExact) : balanceSentence(statement.balance)}
                {showEur && statement.balanceMzn !== null && Math.abs(statement.balance) >= 0.01 && (
                  <span className="font-normal opacity-90"> (≈ {fmtEurCents(Math.abs(statement.balance))})</span>
                )}
              </td>
            </tr>

            {upcoming.length > 0 && (<>
              <tr className="bg-gray-50 dark:bg-gray-800">
                <td colSpan={cols} className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  Upcoming — not in the balance yet
                </td>
              </tr>
              {upcoming.map((r, i) => <Row key={r.key} r={r} muted striped={i % 2 === 1} showEur={showEur} internals={stayInternals} groupNote={r.ref ? groupedRefs?.get(r.ref) : undefined} />)}
            </>)}
          </tbody>
        </table>
      </div>
      <p className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400 border-t border-gray-100 dark:border-gray-800">
        Won: what each stay brought the Palmeiras at their price, before the {PALMEIRAS_COMMISSION_PCT}% commission. Rows in orange: the monthly rent of the house BKC rents from the Palmeiras.
        {' '}Balance above 0: the Palmeiras owes BKC · below 0: BKC owes the Palmeiras. A payment reduces the side it settles (shown with −).
        {rate && <> Amounts in meticals. Marked ≈: recorded in euros, converted at the rate of its date.</>}
        {showEur && rate && <> Euro amounts are equivalents at the rate of each line's date (today 1 € = {rate.toLocaleString('en-US')} MZN).</>}
      </p>
      {stayInternals && (
        <p className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400 border-t border-gray-100 dark:border-gray-800">
          Billed and Margin are internal: the Palmeiras link does not show them. Margin is what BKC keeps: selling price minus cost on the stays we collected, the commission on the stays paid to the Palmeiras.
        </p>
      )}
    </section>
  )
}

function FragmentMonth({ m, showEur, cols, internals, settlementAction, groupedRefs }: {
  m: ReturnType<typeof buildLedger>['months'][number]
  showEur: boolean
  cols: number
  internals?: StayInternals
  settlementAction?: (id: string) => ReactNode
  groupedRefs?: Map<string, string>
}) {
  const summary = internals ? summarizeInternals(m.rows.map(r => internals[r.key])) : null
  // A commission adjustment belongs to no stay, but it is margin all the same.
  const totalMargin = (summary?.margin ?? 0) + m.rows.reduce((t, r) => t + (r.kind === 'adjustment' ? r.toUs - r.toPalmeiras : 0), 0)
  // The month's « Won »: real meticals when every stay has them, else ≈.
  const wonRows = m.rows.filter(r => r.won)
  const wonEur = wonRows.reduce((t, r) => t + (r.won ?? 0), 0)
  const wonM = wonRows.reduce<number | null>((t, r) => { const w = wonMzn(r).mzn; return t === null || w === null ? null : t + w }, 0)
  const wonExact = wonRows.every(r => !!r.wonMzn)
  return (<>
    <tr className="bg-gray-100/70 dark:bg-gray-800/70 border-b border-gray-200 dark:border-gray-700">
      <td colSpan={cols} className="px-3 py-1.5 font-semibold text-gray-800 dark:text-gray-200">{fmtMonthLong(m.month)}</td>
    </tr>
    {m.rows.map((r, i) => (
      <Row key={r.key} r={r} striped={i % 2 === 1} showEur={showEur} internals={internals} groupNote={r.ref ? groupedRefs?.get(r.ref) : undefined}
        action={r.kind === 'settlement' && r.settlementId && settlementAction ? settlementAction(r.settlementId) : undefined} />
    ))}
    <tr className={`align-top bg-gray-50 dark:bg-gray-800/50 ${summary?.byBungalow.length ? 'border-b border-gray-200 dark:border-gray-700' : 'border-b-2 border-gray-300 dark:border-gray-600'}`}>
      <td />
      <td className="px-3 py-2 font-semibold text-gray-700 dark:text-gray-300">Total {fmtMonthLong(m.month)}</td>
      <td className="px-3 py-2 text-right"><Won eur={wonEur} mzn={wonRows.length ? wonM : null} exact={wonExact} showEur={showEur} bold /></td>
      <td className="px-3 py-2 text-right"><Money eur={m.toUs} mzn={m.toUs ? m.toUsMzn : null} exact={m.mznExact} side="us" showEur={showEur} /></td>
      <td className="px-3 py-2 text-right"><Money eur={m.toPalmeiras} mzn={m.toPalmeiras ? m.toPalmeirasMzn : null} exact={m.mznExact} side="palm" showEur={showEur} /></td>
      <td className="px-3 py-2 text-right font-bold"><Balance eur={m.closing} mzn={m.closingMzn} exact={m.closingMznExact} showEur={showEur} /></td>
      {summary && <>
        <td className={`${adminCell} font-semibold tabular-nums whitespace-nowrap text-gray-800 dark:text-gray-200`}>{summary.billed ? fmtEurCents(summary.billed) : '–'}</td>
        <td className="px-3 py-2 text-right">
          {summary.billed || totalMargin ? <>
            <span className={`font-bold tabular-nums whitespace-nowrap ${totalMargin < 0 ? 'text-red-700 dark:text-red-400' : 'text-blue-700 dark:text-blue-400'}`}>{signedEur(totalMargin)}</span>
            {summary.marginPct !== null && <div className="text-[11px] tabular-nums whitespace-nowrap text-gray-500 dark:text-gray-400">{summary.marginPct.toLocaleString('fr-FR')} %</div>}
          </> : '–'}
        </td>
      </>}
    </tr>
    {summary && summary.byBungalow.length > 0 && (
      <tr className="border-b-2 border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800/50">
        <td />
        <td colSpan={cols - 1} className="px-3 py-1.5 text-xs text-gray-600 dark:text-gray-400">
          <span className="font-semibold">Margin by bungalow:</span>{' '}
          {summary.byBungalow.map(b => `${b.bungalow} ${signedEur(b.margin)}`).join(' · ')}
        </td>
      </tr>
    )}
  </>)
}

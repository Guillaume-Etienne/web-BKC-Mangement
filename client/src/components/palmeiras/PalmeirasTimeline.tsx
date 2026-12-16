// The bungalows on a continuous timeline, like the planning: one row per
// Palmeiras bungalow, one bar per stay (from the middle of the arrival day to
// the middle of the departure day), coloured by who collected the money and
// carrying what the stay weighs in the account. Under the grid, one total per
// month. Shared by the admin tab and the Palmeiras share page.
import { useEffect, useMemo, useRef, useState } from 'react'
import { addDaysISO, daysBetween, fmtDate, fromISODate, todayISO } from '../../utils/dates'
import {
  type Statement, type StatementInput, type StatementStay,
  stayAmounts, stayMznAmount, stayRef, fmtEurCents, fmtMzn, fmtMznExact, fmtMonthLong, rowMzn, PALMEIRAS_COMMISSION_PCT,
  PALMEIRAS_RENT_START_MONTH, rentPeriod, rentPayment,
} from '../../utils/palmeirasStatement'
import { stayStatus, STAY_STATUS_CLS, STAY_STATUS_TEXT } from '../../utils/palmeirasStayStatus'
import PalmeirasLegend from './PalmeirasLegend'
import Modal from '../common/Modal'

const CELL_W = 36   // px per day — wider than the planning, the bars carry amounts
// On paper (page shrunk to 80 %, see .print-fit): 96 px label + 31 days × 39 px = 1 305 px, a landscape A4 page (≈ 1 062 px ÷ 0.8)
const PRINT_CELL_W = 39

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  let [y, m] = from.split('-').map(Number)
  const [ty, tm] = to.split('-').map(Number)
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    if (++m > 12) { m = 1; y++ }
  }
  return out
}

function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

/** What a stay weighs, in meticals (≈ when only its euros are known). */
function stayMoney(input: StatementInput, s: StatementStay, sign: '' | '+' = ''): string {
  const a = stayAmounts(s)
  const w = stayMznAmount(input, s)
  return w ? fmtMzn(w.mzn, w.exact, sign) : `${sign}${fmtEurCents(a.toUs || a.toPalmeiras)}`
}

function stayTitle(input: StatementInput, s: StatementStay, showEur: boolean): string {
  const a = stayAmounts(s)
  const head = `${stayRef(s)} — ${s.bungalow}, ${a.nights} night${a.nights === 1 ? '' : 's'}${s.provisional ? ' (provisional)' : ''}`
  const eur = (n: number) => (showEur ? ` (≈ ${fmtEurCents(n)})` : '')
  // Combined for the Palmeiras (2026-12-15): its amount lives in a group line.
  if (s.grouped) return `${head}\n${GROUPED_TEXT}`
  const money = stayMoney(input, s)
  return s.paid_direct
    ? `${head}\nGuest paid the Palmeiras ${a.mzn ? fmtMznExact(a.mzn.gross) : fmtEurCents(a.gross)} → ${PALMEIRAS_COMMISSION_PCT}% owed to BKC: ${money}${eur(a.toUs)}`
    : `${head}\nGuest paid BKC → owed to the Palmeiras: ${money}${eur(a.toPalmeiras)}`
}

/** A stay combined with others into one simple line (simplified view only). */
const GROUPED_TEXT = 'Counted in a combined line — see the Table'

interface Props {
  input: StatementInput
  statement: Statement
  /** Show the euro equivalents beside the meticals. */
  showEur?: boolean
  /** Admin only: records the rent of a month that has none yet. */
  onAddRent?: (month: string) => void
  /** Admin only: records the payment of a rent period (opens the payment form). */
  onPayRent?: (month: string, amount: number, amountMzn: number | null) => void
  /** The usual monthly rent, shown on the add button. */
  defaultRentMzn?: number
  /** Admin only: opens the booking behind a stay (from its card). */
  onOpenBooking?: (bookingNumber: number) => void
  /** Admin only: one bungalow's row alone (« Open in Palmeiras account » from
   *  Houses or the planning). The rent and month totals are hidden then. */
  onlyBungalow?: string | null
}

export default function PalmeirasTimeline({ input, statement, showEur = false, onAddRent, onPayRent, defaultRentMzn, onOpenBooking, onlyBungalow }: Props) {
  const today = todayISO()
  const scroller = useRef<HTMLDivElement>(null)
  // A tapped bar opens its card: the hover title does not exist on a phone.
  const [picked, setPicked] = useState<StatementStay | null>(null)

  const bungalows = useMemo(() => {
    const names = new Set([...(input.bungalows ?? []), ...input.stays.map(s => s.bungalow)])
    return [...names].filter(n => !onlyBungalow || n === onlyBungalow).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  }, [input, onlyBungalow])

  // From the first month with a stay (or this month) to the last one.
  const months = useMemo(() => {
    const starts = input.stays.map(s => s.check_in.slice(0, 7))
    const ends   = input.stays.map(s => addDaysISO(s.check_out, -1).slice(0, 7))
    const now = today.slice(0, 7)
    const from = [now, ...starts].sort()[0]
    const to   = [now, ...ends].sort().reverse()[0]
    return monthsBetween(from, to)
  }, [input, today])

  const first = `${months[0]}-01`
  const totalDays = months.reduce((n, m) => n + daysInMonth(m), 0)
  const idx = (iso: string) => daysBetween(first, iso)
  const todayIdx = idx(today)

  // Rent periods to draw: from the first one (or the earliest recorded) to the
  // last month shown — each spills into the next month, the bar is clipped.
  const rentMonths = useMemo(() => {
    const from = [PALMEIRAS_RENT_START_MONTH, ...input.rents.map(r => r.month)].sort()[0]
    return monthsBetween(from, months[months.length - 1])
  }, [input.rents, months])

  // Money per month, from the statement itself (due lines + upcoming ones),
  // so the timeline and the list can never disagree.
  const perMonth = useMemo(() => {
    type Totals = { toUs: number; toPalmeiras: number; toUsMzn: number | null; toPalmeirasMzn: number | null; exact: boolean; nights: number; rentMzn: number | null }
    const out: Record<string, Totals> = {}
    const get = (m: string) => (out[m] ??= { toUs: 0, toPalmeiras: 0, toUsMzn: 0, toPalmeirasMzn: 0, exact: true, nights: 0, rentMzn: null })
    const add = (total: number | null, mzn: number | null) => (total === null || mzn === null ? null : total + mzn)
    for (const l of [...statement.months.flatMap(m => m.lines), ...statement.upcoming]) {
      const t = get(l.date.slice(0, 7))
      const mzn = rowMzn(l)
      t.toUs += l.toUs
      t.toPalmeiras += l.toPalmeiras
      if (l.toUs) t.toUsMzn = add(t.toUsMzn, mzn)
      if (l.toPalmeiras) t.toPalmeirasMzn = add(t.toPalmeirasMzn, mzn)
      if (l.toUs || l.toPalmeiras) t.exact = t.exact && !!l.mzn
    }
    for (const r of input.rents) if (r.amount_mzn) get(r.month).rentMzn = r.amount_mzn
    // Occupied nights counted in the month they fall in.
    for (const s of input.stays) {
      for (let d = s.check_in; d < s.check_out; d = addDaysISO(d, 1)) get(d.slice(0, 7)).nights++
    }
    return out
  }, [statement, input])

  // Opens on today; on one bungalow, on its latest stay begun (else its next one).
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const mine = onlyBungalow ? input.stays.filter(x => x.bungalow === onlyBungalow).map(x => x.check_in).sort() : []
    const target = mine.length ? (mine.filter(d => d <= today).pop() ?? mine[0]) : null
    const at = target ? idx(target) : todayIdx
    if (at >= 0) el.scrollLeft = Math.max(0, at * CELL_W - el.clientWidth / 3)
  }, [todayIdx, onlyBungalow]) // eslint-disable-line react-hooks/exhaustive-deps

  // A month total in meticals (≈ if one of its lines is an equivalent); its
  // euros only on request, or alone when no rate gives meticals.
  const monthMoney = (mzn: number | null, eur: number, exact: boolean) => {
    if (mzn === null) return fmtEurCents(eur)
    return `${fmtMzn(mzn, exact || !mzn)}${showEur && eur ? ` (≈ ${fmtEurCents(eur)})` : ''}`
  }

  const jumpTo = (month: string) => {
    scroller.current?.scrollTo({ left: idx(`${month}-01`) * CELL_W, behavior: 'smooth' })
  }

  const label = 'sticky left-0 z-20 shrink-0 w-24 sm:w-32 px-2 border-r border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800'
  // On paper the label column is a little narrower: a whole month must fit the landscape page.
  const printLabel = 'shrink-0 w-24 px-2 border-r border-gray-200 bg-gray-50'

  // Each month, with the days it covers in grid positions.
  const spans = months.map(m => { const from = idx(`${m}-01`); return { m, from, to: from + daysInMonth(m) } })

  /** The grid for the days [a, b), W px a day. The screen draws it once, whole, in
   *  the scroller; the paper draws one per month (a continuous strip is 4 000 px
   *  wide: unreadable on A4, gui 2026-12-16). A stay or a rent that crosses the
   *  edge is cut there, and its name starts again on the next month. */
  const strip = (a: number, b: number, W: number, lab: string) => {
    const inWindow = spans.filter(s => s.to > a && s.from < b)
    const days = Array.from({ length: b - a }, (_, k) => a + k)
    const width = (b - a) * W
    return (<>
      {/* Months */}
      <div className="flex border-b border-gray-200 dark:border-gray-800">
        <div className={`${lab} py-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400`}>Bungalow</div>
        {inWindow.map(s => (
          <div key={s.m} style={{ width: (Math.min(s.to, b) - Math.max(s.from, a)) * W }}
            className="shrink-0 px-2 py-1.5 text-sm font-semibold text-gray-800 dark:text-gray-200 border-r-2 border-gray-300 dark:border-gray-600">
            <span className="sticky left-28 sm:left-36 inline-block">{fmtMonthLong(s.m)}</span>
          </div>
        ))}
      </div>
      {/* Days */}
      <div className="flex border-b border-gray-200 dark:border-gray-800">
        <div className={lab} />
        {days.map(i => {
          const d = fromISODate(addDaysISO(first, i))
          const dow = d.getDay()
          const isToday = i === todayIdx
          return (
            <div key={i} style={{ width: W }}
              className={`shrink-0 text-center py-0.5 leading-tight border-r ${d.getDate() === daysInMonth(addDaysISO(first, i).slice(0, 7))
                ? 'border-r-2 border-gray-300 dark:border-gray-600' : 'border-gray-100 dark:border-gray-800'}
                ${isToday ? 'bg-teal-600 text-white' : dow === 0 || dow === 6 ? 'bg-blue-50 dark:bg-blue-950/40 text-gray-500' : 'text-gray-500 dark:text-gray-400'}`}>
              <div className="text-[10px]">{'SMTWTFS'[dow]}</div>
              <div className="text-xs font-medium">{d.getDate()}</div>
            </div>
          )
        })}
      </div>

      {/* One row per bungalow */}
      {bungalows.map(bn => {
        const stays = input.stays.filter(s => s.bungalow === bn)
        return (
          <div key={bn} className="flex border-b border-gray-100 dark:border-gray-800">
            <div className={`${lab} py-2 text-sm font-medium text-gray-800 dark:text-gray-200 flex items-center`}>
              <span className="truncate" title={bn}>{bn.replace(/^Bungalow\s+/i, '')}</span>
            </div>
            <div className="relative shrink-0 overflow-hidden" style={{ width, height: 52 }}>
              {/* weekend shading + today */}
              <div className="absolute inset-0 flex">
                {days.map(i => {
                  const dow = fromISODate(addDaysISO(first, i)).getDay()
                  return <div key={i} style={{ width: W }}
                    className={`shrink-0 border-r border-gray-100 dark:border-gray-800 ${i === todayIdx
                      ? 'bg-teal-50 dark:bg-teal-950/40' : dow === 0 || dow === 6 ? 'bg-blue-50/60 dark:bg-blue-950/20' : ''}`} />
                })}
              </div>
              {stays.map((s, i) => {
                const { nights } = stayAmounts(s)
                const start = idx(s.check_in) * W + W / 2
                const l = Math.max(start, a * W)
                const r = Math.min(start + Math.max(nights * W, W / 2), b * W)
                if (r <= l) return null
                const left = l - a * W
                const barWidth = r - l
                const amount = stayMoney(input, s, s.paid_direct ? '+' : '')
                // A 1–2 night bar is too short for a name: booking number and
                // amount only (the colour says which side), the rest on hover.
                const short = nights < 3
                return (
                  <button type="button" key={i} title={stayTitle(input, s, showEur)} style={{ left, width: barWidth }}
                    onClick={() => setPicked(s)}
                    className={`absolute top-1.5 h-10 rounded-md text-white text-left overflow-hidden whitespace-nowrap shadow-sm flex flex-col justify-center leading-tight cursor-pointer hover:brightness-110 focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-teal-500
                      ${short ? 'px-0.5 items-center text-center' : 'px-1.5 items-start'}
                      ${STAY_STATUS_CLS[stayStatus(s, today)].bar}
                      ${s.provisional ? 'opacity-70 outline-2 outline-dashed outline-offset-[-2px] outline-white/80' : ''}`}>
                    {short ? (<>
                      <span className="text-[11px] font-semibold">#{s.booking_number}</span>
                      {!s.grouped && <span className={`${nights === 1 ? 'text-[9px]' : 'text-[11px]'} tabular-nums`}>{amount.replace(/ (MZN|€)$/, '').replace('≈ ', '≈')}</span>}
                    </>) : (<>
                      <span className="text-xs font-semibold truncate">{s.guest || `#${s.booking_number}`}</span>
                      <span className="text-[11px] truncate opacity-95">
                        #{s.booking_number}{s.grouped ? '' : <> · {amount} {s.paid_direct ? 'BKC' : 'Palm.'}</>}
                      </span>
                    </>)}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}

      {/* The house we rent from the Palmeiras, from the 15th to the 15th: one
          bar per period, drawn like a stay. A period already begun with no
          rent recorded is flagged — the line most easily forgotten, and the
          balance is wrong without it. */}
      {!onlyBungalow && <>
      <div className="flex border-b border-gray-200 dark:border-gray-800">
        <div className={`${lab} py-2 text-sm font-medium text-gray-800 dark:text-gray-200 flex items-center`}>
          <span className="truncate" title="Monthly rent of the house BKC rents from the Palmeiras">🏠 BKC's house</span>
        </div>
        <div className="relative shrink-0" style={{ width, height: 44 }}>
          <div className="absolute inset-0 flex">
            {inWindow.map(s => <div key={s.m} style={{ width: (Math.min(s.to, b) - Math.max(s.from, a)) * W }} className="shrink-0 border-r-2 border-gray-300 dark:border-gray-600" />)}
          </div>
          {rentMonths.map(m => {
            const rent = input.rents.find(r => r.month === m)
            const { start, end } = rentPeriod(m)
            if (!rent && start > today) return null
            const from = Math.max(a, idx(start))
            const to = Math.min(b, idx(end))
            if (to <= a || from >= b || to <= from) return null
            const style = { left: (from - a) * W + 2, width: (to - from) * W - 4 }
            const period = `${fmtDate(start)} → ${fmtDate(end)}`
            // Paid = a payment recorded against this period (the payment is
            // what counts in the balance; the bar only says so). A rent
            // settled within a monthly offset is simply left unmarked.
            // Since 2026-12-04c: a payment that ticked this rent; before, one tied by rent_month.
            const legacy = rent ? rentPayment(input, m) : null
            const paid = rent?.settled_on ? { date: rent.settled_on, method: null as string | null } : legacy
            // The rent is set in meticals; its euros only on request.
            const rentText = rent
              ? [rent.amount_mzn ? fmtMznExact(rent.amount_mzn) : null, !rent.amount_mzn || showEur ? fmtEurCents(rent.amount) : null].filter(Boolean).join(' · ')
              : ''
            return rent ? (
              <div key={m} style={style}
                title={`Rent of BKC's house ${period}: ${rentText}${paid ? ` — paid on ${fmtDate(paid.date)}${paid.method ? ` (${paid.method})` : ''}` : ' — owed to the Palmeiras'}`}
                className={`absolute top-1.5 h-8 rounded-md text-white text-xs px-2 flex items-center gap-2 whitespace-nowrap overflow-hidden
                  ${paid ? 'bg-emerald-500 dark:bg-emerald-600' : 'bg-orange-500 dark:bg-orange-600'}`}>
                <span className="truncate">
                  <span className="font-semibold">Rent of BKC's house {period}</span> · {rentText}
                  {paid && <span className="font-semibold"> · ✓ Paid {fmtDate(paid.date)}</span>}
                </span>
                {!paid && onPayRent && (
                  <button onClick={() => onPayRent(m, rent.amount, rent.amount_mzn ?? null)}
                    className="shrink-0 px-2 py-0.5 rounded bg-white/90 text-orange-700 font-medium hover:bg-white print:hidden">
                    Mark paid
                  </button>
                )}
              </div>
            ) : (
              <div key={m} style={style}
                className="absolute top-1.5 h-8 rounded-md border-2 border-dashed border-orange-300 dark:border-orange-700 text-orange-700 dark:text-orange-300 text-xs px-2 flex items-center gap-2 whitespace-nowrap overflow-hidden">
                <span className="truncate">Rent of BKC's house {period} not recorded yet</span>
                {onAddRent && (
                  <button onClick={() => onAddRent(m)}
                    className="shrink-0 px-2 py-0.5 rounded bg-orange-600 text-white font-medium hover:bg-orange-700 print:hidden">
                    + {defaultRentMzn ? `${defaultRentMzn.toLocaleString('en-US')} MZN` : 'Add'}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Totals per month */}
      <div className="flex bg-gray-50 dark:bg-gray-800">
        <div className={`${lab} py-2 text-xs font-semibold text-gray-600 dark:text-gray-300 flex items-center`}>Month total</div>
        {inWindow.map(s => {
          const t = perMonth[s.m]
          return (
            <div key={s.m} style={{ width: (Math.min(s.to, b) - Math.max(s.from, a)) * W }}
              className="shrink-0 px-3 py-2 border-r-2 border-gray-300 dark:border-gray-600 text-xs">
              <div className="sticky left-28 sm:left-36 inline-flex flex-wrap gap-x-4 gap-y-0.5">
                <span className="text-gray-600 dark:text-gray-400">🛏 {t?.nights ?? 0} night{t?.nights === 1 ? '' : 's'}</span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">Owed to BKC {monthMoney(t ? t.toUsMzn : 0, t?.toUs ?? 0, t?.exact ?? true)}</span>
                <span className="font-semibold text-amber-700 dark:text-amber-400">Owed to the Palmeiras {monthMoney(t ? t.toPalmeirasMzn : 0, t?.toPalmeiras ?? 0, t?.exact ?? true)}</span>
                {t?.rentMzn != null && <span className="text-gray-600 dark:text-gray-400">incl. rent {fmtMznExact(t.rentMzn)}</span>}
                {s.m > today.slice(0, 7) && <span className="italic text-gray-400">not due yet</span>}
              </div>
            </div>
          )
        })}
      </div>
      </>}
    </>)
  }

  return (
    <section className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden print:overflow-visible">
      <header className="px-4 py-3 border-b border-gray-200 dark:border-gray-800 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-gray-800 dark:text-gray-200">Bungalows timeline</h3>
        <div className="flex flex-wrap gap-1 print:hidden">
          {months.map(m => (
            <button key={m} onClick={() => jumpTo(m)}
              className={`px-2.5 py-1 rounded text-xs font-medium ${m === today.slice(0, 7)
                ? 'bg-teal-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
              {fromISODate(`${m}-01`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })}
            </button>
          ))}
        </div>
      </header>

      {/* Legend — the same everywhere (palmeirasStayStatus) */}
      <PalmeirasLegend provisional className="px-4 py-2 border-b border-gray-100 dark:border-gray-800" />
      <p className="px-4 pt-1.5 text-[11px] text-gray-400 dark:text-gray-500 print:hidden">Tap a stay for its details.</p>

      {/* Screen: one strip in a scroller. pb: room for Firefox's overlay scrollbar, which would cover the last row. */}
      <div ref={scroller} className="overflow-x-auto pb-3.5 print:hidden">
        <div className="min-w-max">{strip(0, totalDays, CELL_W, label)}</div>
      </div>

      {/* Paper: one block per month, a landscape page wide (see the @page in PalmeirasStatementView) */}
      <div className="hidden print:block">
        {spans.map(s => (
          <div key={s.m} className="break-inside-avoid border-t border-gray-200 first:border-t-0 pb-3">
            {strip(s.from, s.to, PRINT_CELL_W, printLabel)}
          </div>
        ))}
      </div>
      {picked && <StayCard s={picked} input={input} showEur={showEur} today={today} onClose={() => setPicked(null)} onOpenBooking={onOpenBooking} />}
    </section>
  )
}

/** One stay, in full: who, where, when, who was paid, what it weighs between
 *  us and where it stands. Opened by tapping its bar. */
function StayCard({ s, input, showEur, today, onClose, onOpenBooking }: {
  s: StatementStay; input: StatementInput; showEur: boolean; today: string
  onClose: () => void; onOpenBooking?: (bookingNumber: number) => void
}) {
  const a = stayAmounts(s)
  const st = stayStatus(s, today)
  const money = stayMoney(input, s)
  const eur = (n: number) => (showEur ? ` (≈ ${fmtEurCents(n)})` : '')
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex justify-between gap-4 py-1.5 border-b border-gray-100 dark:border-gray-800 last:border-0">
      <dt className="text-gray-500 dark:text-gray-400">{k}</dt><dd className="text-right font-medium text-gray-800 dark:text-gray-200">{v}</dd>
    </div>
  )
  return (
    <Modal onClose={onClose} lightDismiss labelledBy="stay-card-title">
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-xl w-full max-w-md p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="stay-card-title" className="text-lg font-bold text-gray-900 dark:text-gray-100">{s.guest || `#${s.booking_number}`}</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">Booking #{s.booking_number} · {s.bungalow}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-2xl leading-none">×</button>
        </div>
        <p className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className={`px-2 py-0.5 rounded text-xs font-semibold ${STAY_STATUS_CLS[st].pill}`}>{STAY_STATUS_TEXT.en.long[st]}</span>
          {s.provisional && <span className="px-2 py-0.5 rounded text-xs bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300">Provisional</span>}
        </p>
        <dl className="mt-3 text-sm">
          {row('Dates', `${fmtDate(s.check_in)} → ${fmtDate(s.check_out)}`)}
          {row('Nights', a.nights)}
          {row('Guest paid', s.paid_direct ? 'the Palmeiras' : 'BKC')}
          {s.grouped
            ? row('Between us', GROUPED_TEXT)
            : s.paid_direct
            ? row(`${PALMEIRAS_COMMISSION_PCT}% owed to BKC`, `${money}${eur(a.toUs)}`)
            : row('Owed to the Palmeiras', `${money}${eur(a.toPalmeiras)}`)}
          {s.paid_direct && !s.grouped && row('Guest paid the Palmeiras', a.mzn ? fmtMznExact(a.mzn.gross) : fmtEurCents(a.gross))}
          {row('Settled', s.settled_on ? `✓ ${fmtDate(s.settled_on)}` : st === 'upcoming' ? 'not due yet' : 'not yet')}
        </dl>
        {onOpenBooking && (
          <button type="button" onClick={() => { onClose(); onOpenBooking(s.booking_number) }}
            className="mt-4 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline">
            Open booking #{s.booking_number} →
          </button>
        )}
      </div>
    </Modal>
  )
}

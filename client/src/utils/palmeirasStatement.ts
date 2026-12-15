// The account between BKC and the Palmeiras, as one statement: who owes what
// to whom, line by line, month by month, minus the payments already made.
// Shared by the admin tab and the Palmeiras share page, so both show the same
// figures. The input is exactly what the `palmeiras_statement()` RPC returns;
// the admin side builds the same shape from its own data (palmeirasUtils).
//
// Sign convention: `toUs` = the Palmeiras owes BKC, `toPalmeiras` = BKC owes
// the Palmeiras. A positive balance means the Palmeiras owes us.
//
// Meticals are the base (gui, 2026-11-08: « ils sont QUE en meticals »). A line
// born in MZN (a stay at the Palmeiras' price, the rent, a payment, a free line
// entered in MZN) carries that exact amount in `mzn`, and its euros are only the
// equivalent at the rate of its date. A line with euros only (older data) gets
// an MZN equivalent, marked ≈. The MZN balance adds the MZN of each line.
import { daysBetween, fmtDate, todayISO } from './dates'
import { rateOn, type EurMznRatePoint } from './exchangeRates'
import { PALMEIRAS_COMMISSION_PCT, palmeirasCostMzn, palmeirasCommissionMzn } from './palmeirasTerms'
import { stayStatus, type StayStatus } from './palmeirasStayStatus'

export { PALMEIRAS_COMMISSION_PCT }

/** The house is rented from the 15th to the 15th (gui, 2026-10-30). A rent row
 *  is keyed by the month its period starts: "2026-10" = 15/10 → 15/11. */
export const RENT_PERIOD_DAY = 15
/** First rent period: 15/09/2026 → 15/10/2026 (gui). Before it, no reminder. */
export const PALMEIRAS_RENT_START_MONTH = '2026-09'

export function rentPeriod(month: string): { start: string; end: string } {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  const dd = String(RENT_PERIOD_DAY).padStart(2, '0')
  return { start: `${month}-${dd}`, end: `${next}-${dd}` }
}

export interface StatementStay {
  booking_number: number
  guest: string
  provisional: boolean
  bungalow: string
  check_in: string
  check_out: string
  paid_direct: boolean
  /** What the guest paid them per night — set only when paid_direct. */
  price_per_night: number | null
  /** What we owe them per night — set only when we collected. */
  cost_per_night: number | null
  /** The Palmeiras' own price per night in meticals, when it is known
   *  (2026-11-08). Both sides derive from it — the guest paid them: our 15 %
   *  of it; the guest paid us: we owe them the rest. `withMznAmounts` then sets
   *  the euro fields from it, at the rate of the arrival. */
  palmeiras_price_mzn?: number | null
  /** The date of the settlement that covers this stay (2026-12: « X réglé le Y »).
   *  Absent/null: still open between us. */
  settled_on?: string | null
  /** Admin only: the line's stable id, `stay:<booking_id>:<room_id>` — what a
   *  settlement ticks. Never sent to the Palmeiras (the RPC has no ids). */
  ref?: string
  /** Part of a combined line (« simplified for the Palmeiras », 2026-12-15): no
   *  line of its own — a group line stands for it — and its timeline bar shows
   *  no amount. Its commission still counts in the month's adjustment. */
  grouped?: boolean
}

/** A line that stands for several real ones in the Palmeiras' view (2026-12-15,
 *  table palmeiras_line_group_lines): same balance, told simply. Written by
 *  Claude in SQL; see PALMEIRAS_ACCOUNT.md § « Regroupements ». */
export interface GroupLineInput {
  date: string
  side: 'to_bkc' | 'to_palmeiras'
  /** The badge it wears: like a stay paid to them, a stay through BKC, or a free line. */
  look: 'stay_direct' | 'stay_ours' | 'entry'
  title: string
  detail: string
  amount: number
  amount_mzn: number
  won_mzn: number | null
  /** Settled once every line it stands for is (the latest of their dates). */
  settled_on?: string | null
}

/** Admin only, on every line kind: the stable id a settlement ticks, and the
 *  date of the settlement that covers it (the RPC gives the date alone). */
type Settles = { ref?: string; settled_on?: string | null }

export interface StatementInput {
  /** The latest rate: what the balance converts at. */
  eur_mzn_rate: number | null
  /** The rates over time: a line converts at the rate of its own date
   *  (2026-11-01b; absent from an older RPC → the latest rate everywhere). */
  eur_mzn_rates?: EurMznRatePoint[]
  /** Every Palmeiras bungalow, so the timeline shows the empty ones too
   *  (2026-10-30c; absent from an older RPC → taken from the stays). */
  bungalows?: string[]
  stays: StatementStay[]
  rents: ({ month: string; amount: number; amount_mzn: number | null } & Settles)[]
  /** `*_mzn` (2026-11-08): the month's actual commission in meticals — what counts. */
  adjustments: ({ month: string; gross_amount: number; percent: number; net_amount: number; gross_amount_mzn?: number | null; net_amount_mzn?: number | null } & Settles)[]
  /** `date` since 2026-10-30d (a free line can happen any day); older rows → the 1st of `month`. */
  entries: ({ month: string; date?: string | null; type: 'income' | 'expense'; description: string; amount: number; amount_mzn?: number | null } & Settles)[]
  /** `amount_mzn` (2026-11-08): what the Palmeiras terminal charged. */
  card_payments: ({ booking_number: number | null; guest: string; date: string; amount: number; amount_mzn?: number | null } & Settles)[]
  /** `rent_month` (2026-10-30e): the rent period this payment settles. `amount_mzn` (2026-11-08): what was paid. */
  /** `lines` (2026-12-04c): how many lines this payment settles; 0 = not tied to lines. */
  settlements: { id?: string; date: string; direction: 'us_to_palmeiras' | 'palmeiras_to_us'; amount: number; amount_mzn?: number | null; method: string | null; rent_month?: string | null; lines?: number }[]
  /** Combined lines (2026-12-15): present only in the simplified view — the
   *  share page's RPC, or the admin « Simplified » tab (applyLineGroups). */
  group_lines?: GroupLineInput[]
}

export type LineKind = 'stay_ours' | 'stay_direct' | 'adjustment' | 'rent' | 'card' | 'entry' | 'group'

export interface StatementLine {
  key: string
  date: string        // sort key, YYYY-MM-DD
  kind: LineKind
  title: string
  detail: string
  toUs: number
  toPalmeiras: number
  provisional: boolean
  /** The real metical amount, when the line was born in MZN (always positive,
   *  the side says who owes it). Otherwise the MZN shown is an equivalent at `rate`. */
  mzn?: number | null
  /** The rate of this line's date; null when there is none. */
  rate?: number | null
  /** A stay line: where it stands with the Palmeiras (colour, legend). */
  status?: StayStatus
  /** The date this line was settled between us, when it is. */
  settledOn?: string | null
  /** Admin only: the stable id a settlement ticks (see StatementStay.ref). */
  ref?: string
  /** A stay line: what the stay brought the Palmeiras at their price, before
   *  our commission (« Won », gui 2026-12-15), in euros… */
  won?: number
  /** …and in meticals when their price is known (exact); null otherwise. */
  wonMzn?: number | null
  /** A group line: the badge it wears. */
  look?: GroupLineInput['look']
}

export interface StatementMonth {
  month: string       // YYYY-MM
  lines: StatementLine[]
  toUs: number
  toPalmeiras: number
}

export interface Statement {
  months: StatementMonth[]          // most recent first — only what is due today
  /** Stays not begun yet, rents of months to come: shown, not in the balance. */
  upcoming: StatementLine[]
  settlements: (StatementInput['settlements'][number] & { key: string; mzn?: number | null; rate?: number | null })[]  // most recent first
  toUs: number
  toPalmeiras: number
  paidByUs: number                  // settlements BKC → Palmeiras
  paidByThem: number                // settlements Palmeiras → BKC
  /** > 0: the Palmeiras owes BKC. < 0: BKC owes the Palmeiras. */
  balance: number
  /** The same in meticals, line by line — the figures the Palmeiras knows.
   *  null when a line has no rate to give it an MZN amount. */
  toUsMzn: number | null
  toPalmeirasMzn: number | null
  paidByUsMzn: number | null
  paidByThemMzn: number | null
  balanceMzn: number | null
  /** Every line counted is a real MZN amount: the balance carries no ≈. */
  mznExact: boolean
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function stayNights(s: Pick<StatementStay, 'check_in' | 'check_out'>): number {
  const ms = Date.parse(`${s.check_out}T00:00:00Z`) - Date.parse(`${s.check_in}T00:00:00Z`)
  return Math.max(0, Math.round(ms / 86_400_000))
}

/** "330 €", "49,50 €" — cents only when there are some: a statement must add up
 *  to the cent, where the rest of the app rounds to the euro. */
export function fmtEurCents(n: number): string {
  const v = r2(n) || 0
  const cents = Math.abs(v % 1) > 0.001
  return `${v.toLocaleString('fr-FR', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 })} €`
}

/** The current rate, or null when it is missing: never fall back on a made-up
 *  rate, the MZN is simply not shown. */
export function usableRate(rate: number | null | undefined): number | null {
  return rate && rate > 0 ? rate : null
}

/** The rate of a date in this statement; 0 when there is none at all. */
export function statementRateOn(input: Pick<StatementInput, 'eur_mzn_rate' | 'eur_mzn_rates'>, date: string): number {
  return rateOn(input.eur_mzn_rates, date, input.eur_mzn_rate ?? 0)
}

/** Everything born in meticals gets its euros at the rate of its own date:
 *  a stay at the Palmeiras' price (from the arrival), a payment, a free line,
 *  a card payment, a month's actual commission. Done once on the raw input, so
 *  the balance, the timeline and the sheets all read the same euro fields — the
 *  euros are an equivalent, the meticals stay on the input as they were. */
export function withMznAmounts(input: StatementInput): StatementInput {
  const eur = (mzn: number | null | undefined, date: string, fallback: number) => {
    const rate = usableRate(statementRateOn(input, date))
    return mzn && rate ? r2(mzn / rate) : fallback
  }
  return {
    ...input,
    stays: input.stays.map(s => {
      const price = s.palmeiras_price_mzn
      if (!price) return s
      return s.paid_direct
        ? { ...s, price_per_night: eur(price, s.check_in, s.price_per_night ?? 0) }
        : { ...s, cost_per_night: eur(palmeirasCostMzn(price), s.check_in, s.cost_per_night ?? 0) }
    }),
    adjustments: input.adjustments.map(a => ({
      ...a,
      gross_amount: eur(a.gross_amount_mzn, monthEnd(a.month), a.gross_amount),
      net_amount:   eur(a.net_amount_mzn,   monthEnd(a.month), a.net_amount),
    })),
    entries:       input.entries.map(e => ({ ...e, amount: eur(e.amount_mzn, e.date ?? monthStart(e.month), e.amount) })),
    card_payments: input.card_payments.map(p => ({ ...p, amount: eur(p.amount_mzn, p.date, p.amount) })),
    settlements:   input.settlements.map(s => ({ ...s, amount: eur(s.amount_mzn, s.date, s.amount) })),
    ...(input.group_lines ? { group_lines: input.group_lines.map(g => ({ ...g, amount: eur(g.amount_mzn, g.date, g.amount) })) } : {}),
  }
}

/** "10,000 MZN" */
export function fmtMznExact(mzn: number): string {
  return `${Math.round(mzn).toLocaleString('en-US')} MZN`
}

/** "10,000 MZN", or "≈ 10,000 MZN" for an equivalent; with a sign, "≈ −500 MZN". */
export function fmtMzn(mzn: number, exact: boolean, sign: '' | '+' | '−' = ''): string {
  return `${exact ? '' : '≈ '}${sign}${fmtMznExact(mzn)}`
}

/** "≈ 3,500 MZN" for an amount in euros, '' without a usable rate. */
export function fmtMznEquivalent(eur: number, rate: number | null | undefined): string {
  const r = usableRate(rate)
  return r ? `≈ ${fmtMznExact(Math.abs(eur) * r)}` : ''
}

/** What one stay weighs in the account — the single rule behind both the
 *  statement lines and the timeline bars. */
/** The payment that settled a rent period, if one was recorded against it. */
export function rentPayment(input: Pick<StatementInput, 'settlements'>, month: string) {
  return input.settlements.find(s => s.rent_month === month && s.direction === 'us_to_palmeiras') ?? null
}

export interface StayMzn {
  /** What the guest paid the Palmeiras (stay paid directly), else 0. */
  gross: number
  toUs: number
  toPalmeiras: number
}

/** A stay in euros, and in meticals when the Palmeiras' price is known
 *  (`mzn` null otherwise: its MZN is then only an equivalent). */
export function stayAmounts(s: StatementStay): { nights: number; gross: number; toUs: number; toPalmeiras: number; mzn: StayMzn | null } {
  const nights = stayNights(s)
  const price = Number(s.palmeiras_price_mzn ?? 0)
  if (s.paid_direct) {
    const gross = (s.price_per_night ?? 0) * nights
    return {
      nights, gross, toUs: r2(gross * PALMEIRAS_COMMISSION_PCT / 100), toPalmeiras: 0,
      mzn: price > 0 ? { gross: price * nights, toUs: palmeirasCommissionMzn(price * nights), toPalmeiras: 0 } : null,
    }
  }
  return {
    nights, gross: 0, toUs: 0, toPalmeiras: r2((s.cost_per_night ?? 0) * nights),
    mzn: price > 0 ? { gross: 0, toUs: 0, toPalmeiras: palmeirasCostMzn(price * nights) } : null,
  }
}

/** A stay's weight in meticals: exact at the Palmeiras' price, else the euros
 *  at the rate of the arrival; null without either. */
export function stayMznAmount(input: Pick<StatementInput, 'eur_mzn_rate' | 'eur_mzn_rates'>, s: StatementStay): { mzn: number; exact: boolean } | null {
  const a = stayAmounts(s)
  if (a.mzn) return { mzn: a.mzn.toUs || a.mzn.toPalmeiras, exact: true }
  const rate = usableRate(statementRateOn(input, s.check_in))
  return rate ? { mzn: (a.toUs || a.toPalmeiras) * rate, exact: false } : null
}

export function stayRef(s: Pick<StatementStay, 'booking_number' | 'guest'>): string {
  return [s.booking_number ? `#${s.booking_number}` : null, s.guest || null].filter(Boolean).join(' · ')
}

/** "October 2026" */
export function fmtMonthLong(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
}

export function monthStart(month: string): string {
  return `${month}-01`
}

export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
}

export function buildStatement(input: StatementInput, today: string = todayISO()): Statement {
  const lines: StatementLine[] = []
  const mznNote = (eur: number, date: string) => {
    const t = fmtMznEquivalent(eur, statementRateOn(input, date))
    return t ? ` (${t})` : ''
  }
  const autoCommission: Record<string, number> = {}
  // The same in meticals; null as soon as one stay of the month has no MZN price.
  const autoCommissionMzn: Record<string, number | null> = {}
  const nightsText = (n: number) => `${n} night${n === 1 ? '' : 's'}`

  input.stays.forEach((s, i) => {
    const { nights, gross, toUs, toPalmeiras, mzn } = stayAmounts(s)
    const month = s.check_in.slice(0, 7)
    const period = `${s.bungalow} · ${fmtDate(s.check_in)} → ${fmtDate(s.check_out)}`
    const price = Number(s.palmeiras_price_mzn ?? 0)
    if (s.paid_direct) {
      autoCommission[month] = (autoCommission[month] ?? 0) + toUs
      const prev = month in autoCommissionMzn ? autoCommissionMzn[month] : 0
      autoCommissionMzn[month] = prev === null || !mzn ? null : r2(prev + mzn.toUs)
      if (s.grouped) return   // a group line stands for it (its commission above still counts)
      lines.push({
        key: `stay-${i}`, date: s.check_in, kind: 'stay_direct', provisional: s.provisional,
        title: `Commission ${PALMEIRAS_COMMISSION_PCT}% — ${stayRef(s)}`,
        detail: mzn
          ? `${period} · guest paid the Palmeiras ${nightsText(nights)} × ${fmtMznExact(price)} = ${fmtMznExact(mzn.gross)}`
          : `${period} · guest paid the Palmeiras ${nightsText(nights)} × ${fmtEurCents(s.price_per_night ?? 0)} = ${fmtEurCents(gross)}${mznNote(gross, s.check_in)}`,
        toUs, toPalmeiras: 0, mzn: mzn?.toUs ?? null,
        won: gross, wonMzn: mzn?.gross ?? null,
        status: stayStatus(s, today), settledOn: s.settled_on ?? null, ref: s.ref,
      })
    } else {
      if (s.grouped) return   // a group line stands for it
      lines.push({
        key: `stay-${i}`, date: s.check_in, kind: 'stay_ours', provisional: s.provisional,
        title: `Bungalow rented through BKC — ${stayRef(s)}`,
        detail: mzn
          ? `${period} · ${nightsText(nights)} × ${fmtMznExact(price)} − ${PALMEIRAS_COMMISSION_PCT}% = ${fmtMznExact(mzn.toPalmeiras)}`
          : `${period} · ${nightsText(nights)} × ${fmtEurCents(s.cost_per_night ?? 0)}${mznNote(s.cost_per_night ?? 0, s.check_in)}`,
        toUs: 0, toPalmeiras, mzn: mzn?.toPalmeiras ?? null,
        // What we owe them is their price less our share: the price is the gain.
        won: r2(toPalmeiras * 100 / (100 - PALMEIRAS_COMMISSION_PCT)), wonMzn: price > 0 ? price * nights : null,
        status: stayStatus(s, today), settledOn: s.settled_on ?? null, ref: s.ref,
      })
    }
  })

  // A month's actual commission, when entered, replaces the 15 % computed per
  // stay; only the difference is shown, so each stay keeps its own line.
  // Entered in meticals and every stay of the month at an MZN price: the
  // difference is taken in meticals, the euros follow. Otherwise in euros.
  for (const a of input.adjustments) {
    const date = monthEnd(a.month)   // dated at the end of its month: it corrects that month's stays
    const auto = autoCommissionMzn[a.month] ?? 0
    const netMzn = a.net_amount_mzn ?? null
    if (netMzn !== null && autoCommissionMzn[a.month] !== null) {
      const diffMzn = r2(netMzn - auto)
      if (Math.abs(diffMzn) < 0.5) continue
      const rate = usableRate(statementRateOn(input, date))
      const eur = rate ? r2(Math.abs(diffMzn) / rate) : Math.abs(r2(a.net_amount - (autoCommission[a.month] ?? 0)))
      lines.push({
        key: `adj-${a.month}`, date, kind: 'adjustment', provisional: false,
        title: 'Commission adjustment',
        detail: `Actual commission for the month: ${a.percent}% of ${fmtMznExact(a.gross_amount_mzn ?? 0)} = ${fmtMznExact(netMzn)}`,
        toUs: diffMzn > 0 ? eur : 0, toPalmeiras: diffMzn < 0 ? eur : 0, mzn: Math.abs(diffMzn),
        settledOn: a.settled_on ?? null, ref: a.ref,
      })
      continue
    }
    const diff = r2(a.net_amount - (autoCommission[a.month] ?? 0))
    if (Math.abs(diff) < 0.01) continue
    lines.push({
      key: `adj-${a.month}`, date, kind: 'adjustment', provisional: false,
      title: 'Commission adjustment (exchange rate)',
      detail: `Actual commission for the month: ${a.percent}% of ${fmtEurCents(a.gross_amount)} = ${fmtEurCents(a.net_amount)}`,
      toUs: diff > 0 ? diff : 0, toPalmeiras: diff < 0 ? -diff : 0,
      settledOn: a.settled_on ?? null, ref: a.ref,
    })
  }

  for (const r of input.rents) {
    const p = rentPeriod(r.month)
    lines.push({
      key: `rent-${r.month}`, date: p.start, kind: 'rent', provisional: false,
      title: `Rent of BKC's house, ${fmtDate(p.start)} → ${fmtDate(p.end)}`,
      detail: r.amount_mzn ? fmtMznExact(r.amount_mzn) : '',
      toUs: 0, toPalmeiras: r2(r.amount), mzn: r.amount_mzn ?? null,
      settledOn: r.settled_on ?? rentPayment(input, r.month)?.date ?? null, ref: r.ref,
    })
  }

  input.card_payments.forEach((p, i) => {
    lines.push({
      key: `card-${i}`, date: p.date, kind: 'card', provisional: false,
      title: `Card payment on the Palmeiras terminal — ${stayRef({ booking_number: p.booking_number ?? 0, guest: p.guest })}`,
      detail: `${fmtDate(p.date)} · collected for BKC`,
      toUs: r2(p.amount), toPalmeiras: 0, mzn: p.amount_mzn ?? null,
      settledOn: p.settled_on ?? null, ref: p.ref,
    })
  })

  input.entries.forEach((e, i) => {
    lines.push({
      key: `entry-${i}`, date: e.date ?? monthStart(e.month), kind: 'entry', provisional: false,
      title: e.description, detail: '',
      toUs: e.type === 'income' ? r2(e.amount) : 0,
      toPalmeiras: e.type === 'expense' ? r2(e.amount) : 0,
      mzn: e.amount_mzn ?? null,
      settledOn: e.settled_on ?? null, ref: e.ref,
    })
  })

  // Combined lines (simplified view only): each stands for several real lines.
  ;(input.group_lines ?? []).forEach((g, i) => {
    const rate = usableRate(statementRateOn(input, g.date))
    lines.push({
      key: `grp-${i}`, date: g.date, kind: 'group', look: g.look, provisional: false,
      title: g.title, detail: g.detail,
      toUs: g.side === 'to_bkc' ? r2(g.amount) : 0, toPalmeiras: g.side === 'to_palmeiras' ? r2(g.amount) : 0,
      mzn: g.amount_mzn,
      won: g.won_mzn && rate ? r2(g.won_mzn / rate) : 0, wonMzn: g.won_mzn,
      settledOn: g.settled_on ?? null,
    })
  })

  // Each line keeps the rate of its own date: a new rate leaves it as it was.
  for (const l of lines) l.rate = usableRate(statementRateOn(input, l.date))

  // A stay counts once it has begun, a rent once its month has come: a booking
  // for next month must not weigh on the balance settled today.
  // (A rent is dated on the 15th its period starts, so the same rule covers it.)
  const isUpcoming = (l: StatementLine) =>
    (l.kind === 'stay_ours' || l.kind === 'stay_direct' || l.kind === 'rent' || l.kind === 'group') && l.date > today
  const upcoming = lines.filter(isUpcoming).sort((a, b) => a.date.localeCompare(b.date))
  const due = lines.filter(l => !isUpcoming(l))

  const byMonth: Record<string, StatementMonth> = {}
  for (const l of due) {
    const m = (byMonth[l.date.slice(0, 7)] ??= { month: l.date.slice(0, 7), lines: [], toUs: 0, toPalmeiras: 0 })
    m.lines.push(l)
    m.toUs = r2(m.toUs + l.toUs)
    m.toPalmeiras = r2(m.toPalmeiras + l.toPalmeiras)
  }
  const months = Object.values(byMonth).sort((a, b) => b.month.localeCompare(a.month))
  for (const m of months) m.lines.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key))

  const toUs        = r2(due.reduce((s, l) => s + l.toUs, 0))
  const toPalmeiras = r2(due.reduce((s, l) => s + l.toPalmeiras, 0))
  const paidByUs    = r2(input.settlements.filter(s => s.direction === 'us_to_palmeiras').reduce((s, x) => s + x.amount, 0))
  const paidByThem  = r2(input.settlements.filter(s => s.direction === 'palmeiras_to_us').reduce((s, x) => s + x.amount, 0))

  const settlements = input.settlements
    .map((s, i) => {
      // Paid in meticals: those meticals. Otherwise a rent paid in full is the
      // rent's own meticals, whatever the rate became.
      const rent = s.rent_month ? input.rents.find(r => r.month === s.rent_month) : undefined
      const mzn = s.amount_mzn
        ?? (rent?.amount_mzn && Math.abs(rent.amount - s.amount) < 0.01 ? rent.amount_mzn : null)
      return { ...s, key: `set-${i}`, mzn, rate: usableRate(statementRateOn(input, s.date)) }
    })
    .sort((a, b) => b.date.localeCompare(a.date))

  // In meticals, each line on its own: its real MZN, or its euros at its rate.
  const sumMzn = (rows: Pick<StatementLine, 'toUs' | 'toPalmeiras' | 'mzn' | 'rate'>[]) =>
    rows.reduce<number | null>((t, l) => {
      const m = rowMzn(l)
      return t === null || m === null ? null : r2(t + m)
    }, 0)
  const asRow = (s: typeof settlements[number]) => ({ toUs: s.amount, toPalmeiras: 0, mzn: s.mzn, rate: s.rate })
  const toUsMzn        = sumMzn(due.filter(l => l.toUs))
  const toPalmeirasMzn = sumMzn(due.filter(l => l.toPalmeiras))
  const paidByUsMzn    = sumMzn(settlements.filter(s => s.direction === 'us_to_palmeiras').map(asRow))
  const paidByThemMzn  = sumMzn(settlements.filter(s => s.direction === 'palmeiras_to_us').map(asRow))
  const balanceMzn = toUsMzn === null || toPalmeirasMzn === null || paidByUsMzn === null || paidByThemMzn === null
    ? null : r2(toUsMzn - toPalmeirasMzn + paidByUsMzn - paidByThemMzn)

  return {
    months,
    upcoming,
    settlements,
    toUs, toPalmeiras, paidByUs, paidByThem,
    balance: r2(toUs - toPalmeiras + paidByUs - paidByThem),
    toUsMzn, toPalmeirasMzn, paidByUsMzn, paidByThemMzn, balanceMzn,
    mznExact: due.every(l => !!l.mzn || (!l.toUs && !l.toPalmeiras)) && settlements.every(s => !!s.mzn),
  }
}

// ── What is still open between us, and since when (2026-12, an ESSAI) ───────
// The Palmeiras drags its feet over the monthly accounts (gui): this says, plainly,
// how old the oldest unsettled line is and what each month still holds, both
// ways. A line is open until a settlement covers it (a stay's `settled_on`, a
// rent's payment). A payment not yet matched to lines is shown on its own.

export interface OpenMonth {
  month: string
  toUs: number; toPalmeiras: number
  toUsMzn: number | null; toPalmeirasMzn: number | null
  exact: boolean
}

export interface OpenSummary {
  /** Date of the oldest open line; null: nothing open. */
  since: string | null
  days: number
  /** Oldest month first. */
  months: OpenMonth[]
  toUs: number; toPalmeiras: number
  toUsMzn: number | null; toPalmeirasMzn: number | null
  exact: boolean
  /** Payments between us not tied to any line yet (euros + meticals). */
  unmatched: { byUs: number; byThem: number; byUsMzn: number | null; byThemMzn: number | null }
}

export function openSummary(st: Statement, today: string = todayISO()): OpenSummary {
  const open = st.months.flatMap(m => m.lines).filter(l => (l.toUs || l.toPalmeiras) && !l.settledOn)
  const add = (t: number | null, m: number | null) => (t === null || m === null ? null : r2(t + m))
  const byMonth: Record<string, OpenMonth> = {}
  for (const l of open) {
    const key = l.date.slice(0, 7)
    const m = (byMonth[key] ??= { month: key, toUs: 0, toPalmeiras: 0, toUsMzn: 0, toPalmeirasMzn: 0, exact: true })
    const mzn = rowMzn(l)
    if (l.toUs) { m.toUs = r2(m.toUs + l.toUs); m.toUsMzn = add(m.toUsMzn, mzn) }
    if (l.toPalmeiras) { m.toPalmeiras = r2(m.toPalmeiras + l.toPalmeiras); m.toPalmeirasMzn = add(m.toPalmeirasMzn, mzn) }
    m.exact = m.exact && !!l.mzn
  }
  const months = Object.values(byMonth).sort((a, b) => a.month.localeCompare(b.month))
  const since = open.length ? open.map(l => l.date).sort()[0] : null
  const sum = (k: 'toUs' | 'toPalmeiras') => r2(months.reduce((t, m) => t + m[k], 0))
  const sumMzn = (k: 'toUsMzn' | 'toPalmeirasMzn') => months.reduce<number | null>((t, m) => add(t, m[k]), 0)
  // A payment tied to lines (or, the old way, to a rent period) settles them;
  // any other one is not tied to lines yet.
  const loose = st.settlements.filter(x => !x.rent_month && !x.lines)
  const looseSum = (dir: 'us_to_palmeiras' | 'palmeiras_to_us') => r2(loose.filter(x => x.direction === dir).reduce((t, x) => t + x.amount, 0))
  const looseMzn = (dir: 'us_to_palmeiras' | 'palmeiras_to_us') => loose.filter(x => x.direction === dir)
    .reduce<number | null>((t, x) => add(t, rowMzn({ toUs: x.amount, toPalmeiras: 0, mzn: x.mzn, rate: x.rate })), 0)
  return {
    since, days: since ? Math.max(0, daysBetween(since, today)) : 0,
    months,
    toUs: sum('toUs'), toPalmeiras: sum('toPalmeiras'),
    toUsMzn: sumMzn('toUsMzn'), toPalmeirasMzn: sumMzn('toPalmeirasMzn'),
    exact: months.every(m => m.exact),
    unmatched: {
      byUs: looseSum('us_to_palmeiras'), byThem: looseSum('palmeiras_to_us'),
      byUsMzn: looseMzn('us_to_palmeiras'), byThemMzn: looseMzn('palmeiras_to_us'),
    },
  }
}

/** "The Palmeiras owes BKC 224,15 €" — the one sentence both sides read first. */
export function balanceSentence(balance: number): string {
  if (Math.abs(balance) < 0.01) return 'All settled'
  return balance > 0
    ? `The Palmeiras owes BKC ${fmtEurCents(balance)}`
    : `BKC owes the Palmeiras ${fmtEurCents(-balance)}`
}

/** The same sentence in meticals, the account's own currency (2026-11-08).
 *  Under half a metical is settled: nobody pays that. */
export function balanceSentenceMzn(balanceMzn: number, exact: boolean): string {
  if (Math.abs(balanceMzn) < 0.5) return 'All settled'
  return balanceMzn > 0
    ? `The Palmeiras owes BKC ${fmtMzn(balanceMzn, exact)}`
    : `BKC owes the Palmeiras ${fmtMzn(-balanceMzn, exact)}`
}

// ── Chronological ledger (the « Table » view) ───────────────────────────────
// Like a bank statement: one row per movement in date order, a running
// balance, a subtotal per month. A payment between us is a row too: a payment
// by BKC reduces what is owed to the Palmeiras (negative in that column), a
// payment by the Palmeiras reduces what is owed to BKC — so the running
// balance (owed to BKC − owed to the Palmeiras) walks back towards zero.

export type LedgerKind = LineKind | 'settlement'

export interface LedgerRow extends Omit<StatementLine, 'kind'> {
  kind: LedgerKind
  /** Balance once this row is counted; null for a row not due yet. */
  balance: number | null
  /** The same in meticals, row by row; null not due yet or without a rate. */
  balanceMzn?: number | null
  /** Every row up to this one is a real MZN amount: no ≈ on balanceMzn. */
  balanceMznExact?: boolean
  /** The settlement's id, so the admin can delete it from the table. */
  settlementId?: string
}

export interface LedgerMonth {
  month: string
  rows: LedgerRow[]
  toUs: number
  toPalmeiras: number
  /** Running balance at the end of the month. */
  closing: number
  /** The same in meticals; null without a rate. */
  closingMzn: number | null
  closingMznExact: boolean
  /** The month's lines in meticals, each at its own rate; null without a rate. */
  toUsMzn: number | null
  toPalmeirasMzn: number | null
  /** Every line of the month is a real metical amount: no ≈ on its total. */
  mznExact: boolean
}

/** A row in meticals: its real amount if it has one, else at the rate of its date. */
export function rowMzn(r: Pick<StatementLine, 'toUs' | 'toPalmeiras' | 'mzn' | 'rate'>): number | null {
  if (r.mzn) return r.mzn
  return r.rate ? Math.abs(r.toUs || r.toPalmeiras) * r.rate : null
}

// Same day: what happened before what was paid for it.
const KIND_ORDER: Record<LedgerKind, number> = {
  rent: 0, stay_ours: 1, stay_direct: 2, group: 2, card: 3, entry: 4, adjustment: 5, settlement: 6,
}

export function buildLedger(st: Statement): { months: LedgerMonth[]; upcoming: LedgerRow[] } {
  const rows: LedgerRow[] = [
    ...st.months.flatMap(m => m.lines).map(l => ({ ...l, balance: null })),
    ...st.settlements.map(s => ({
      key: s.key, date: s.date, kind: 'settlement' as const, provisional: false, balance: null,
      settlementId: s.id, mzn: s.mzn ?? null, rate: s.rate ?? null,
      title: !s.amount && s.lines
        ? 'Offset — the settled lines cancel out'
        : s.rent_month
        ? `Rent of BKC's house paid (${fmtDate(rentPeriod(s.rent_month).start)} → ${fmtDate(rentPeriod(s.rent_month).end)})`
        : s.direction === 'us_to_palmeiras' ? 'Payment BKC → the Palmeiras' : 'Payment the Palmeiras → BKC',
      detail: [s.method, s.lines ? `settles ${s.lines} line${s.lines > 1 ? 's' : ''}` : null].filter(Boolean).join(' · '),
      toUs: s.direction === 'palmeiras_to_us' ? -s.amount : 0,
      toPalmeiras: s.direction === 'us_to_palmeiras' ? -s.amount : 0,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.key.localeCompare(b.key))

  const months: LedgerMonth[] = []
  let running = 0
  let runningMzn: number | null = 0
  let exactSoFar = true
  for (const row of rows) {
    running = r2(running + row.toUs - row.toPalmeiras)
    row.balance = running
    // One side per row: the sign of what it does to the balance, its MZN size.
    const rowM = rowMzn(row)
    runningMzn = runningMzn === null || rowM === null ? null : r2(runningMzn + Math.sign(row.toUs - row.toPalmeiras) * rowM)
    exactSoFar = exactSoFar && !!row.mzn
    row.balanceMzn = runningMzn
    row.balanceMznExact = exactSoFar
    const month = row.date.slice(0, 7)
    let m = months[months.length - 1]
    if (!m || m.month !== month) months.push(m = { month, rows: [], toUs: 0, toPalmeiras: 0, closing: 0, closingMzn: 0, closingMznExact: true, toUsMzn: 0, toPalmeirasMzn: 0, mznExact: true })
    m.rows.push(row)
    m.toUs = r2(m.toUs + row.toUs)
    m.toPalmeiras = r2(m.toPalmeiras + row.toPalmeiras)
    m.closing = running
    m.closingMzn = runningMzn
    m.closingMznExact = exactSoFar
    m.mznExact = m.mznExact && !!row.mzn
    const mzn = rowMzn(row)
    const addMzn = (total: number | null, eur: number) =>
      !eur ? total : total === null || mzn === null ? null : total + Math.sign(eur) * mzn
    m.toUsMzn = addMzn(m.toUsMzn, row.toUs)
    m.toPalmeirasMzn = addMzn(m.toPalmeirasMzn, row.toPalmeiras)
  }
  return {
    months,
    upcoming: st.upcoming.map(l => ({ ...l, balance: null, balanceMzn: null })),
  }
}

// ── Combined lines: « simplified for the Palmeiras » (2026-12-15) ───────────
// Some real cases read badly on their side (gui, 2026-12-15: Magdalena paid
// them 4 nights of B1, used 1, the other 3 went to Baptiste's B4 — three lines
// that cancel out). A group hides a few real lines (by the same line_ref a
// settlement ticks) and shows its own lines instead, for the same balance.
// Applied by the RPC for the share page, by applyLineGroups for the admin
// « Simplified » tab; the admin Table keeps the real lines. Groups are written
// by Claude in SQL — PALMEIRAS_ACCOUNT.md § « Regroupements ».

/** A group as the admin reads it (palmeiras_line_groups + _refs + _lines). */
export interface LineGroup {
  id: string
  /** Internal: why the lines were combined. Never sent to the Palmeiras. */
  note: string
  /** The real lines it stands for: stay:<booking>:<room> · entry:<id> · card:<payment>. */
  refs: string[]
  lines: (Omit<GroupLineInput, 'settled_on'> & { position: number })[]
}

/** The latest settlement date when every line of the group is settled, else null
 *  (same rule as the RPC). A line that no longer exists is never settled. */
function groupSettledOn(g: LineGroup, settledOf: Map<string, string | null | undefined>): string | null {
  const dates = g.refs.map(r => settledOf.get(r) ?? null)
  return dates.length && dates.every(Boolean) ? (dates as string[]).sort()[dates.length - 1] : null
}

/** The admin input (with refs) as the Palmeiras' RPC gives it: grouped stays
 *  flagged, grouped free lines and card payments dropped, the group lines added. */
export function applyLineGroups(input: StatementInput, groups: LineGroup[]): StatementInput {
  if (!groups.length) return input
  const hidden = new Set(groups.flatMap(g => g.refs))
  const settledOf = new Map<string, string | null | undefined>([
    ...input.stays.map(x => [x.ref, x.settled_on] as const),
    ...input.entries.map(x => [x.ref, x.settled_on] as const),
    ...input.card_payments.map(x => [x.ref, x.settled_on] as const),
  ].filter((x): x is readonly [string, string | null | undefined] => !!x[0]))
  const isHidden = (ref?: string) => !!ref && hidden.has(ref)
  return {
    ...input,
    stays: input.stays.map(x => (isHidden(x.ref) ? { ...x, grouped: true } : x)),
    entries: input.entries.filter(x => !isHidden(x.ref)),
    card_payments: input.card_payments.filter(x => !isHidden(x.ref)),
    group_lines: groups
      .flatMap(g => g.lines.map(l => ({ l, settled_on: groupSettledOn(g, settledOf) })))
      .sort((x, y) => x.l.date.localeCompare(y.l.date) || x.l.position - y.l.position)
      .map(({ l, settled_on }) => {
        const rate = usableRate(statementRateOn(input, l.date))
        return {
          date: l.date, side: l.side, look: l.look, title: l.title, detail: l.detail,
          amount: rate ? r2(l.amount_mzn / rate) : l.amount, amount_mzn: l.amount_mzn, won_mzn: l.won_mzn,
          settled_on,
        }
      }),
  }
}

export interface LineGroupGap {
  group: LineGroup
  /** What the real lines weigh, in meticals (+ owed to BKC, − owed to the Palmeiras). */
  realMzn: number
  /** What the group's own lines weigh. */
  groupMzn: number
  /** Real lines the group names that the statement no longer has (booking changed?). */
  missing: string[]
}

/** Admin check: a group whose lines no longer add up to the real ones it hides
 *  (a booking edited afterwards). The Palmeiras would read a wrong balance. */
export function lineGroupGaps(full: Statement, groups: LineGroup[]): LineGroupGap[] {
  const lines = [...full.months.flatMap(m => m.lines), ...full.upcoming]
  const byRef = new Map(lines.filter(l => l.ref).map(l => [l.ref!, l]))
  const out: LineGroupGap[] = []
  for (const g of groups) {
    const missing = g.refs.filter(r => !byRef.has(r))
    const realMzn = r2(g.refs.reduce((t, r) => {
      const l = byRef.get(r)
      return l ? t + Math.sign(l.toUs - l.toPalmeiras) * (rowMzn(l) ?? 0) : t
    }, 0))
    const groupMzn = r2(g.lines.reduce((t, l) => t + (l.side === 'to_bkc' ? l.amount_mzn : -l.amount_mzn), 0))
    if (missing.length || Math.abs(realMzn - groupMzn) >= 1) out.push({ group: g, realMzn, groupMzn, missing })
  }
  return out
}

// ── Admin only: what BKC earns on a stay ────────────────────────────────────
// ⚠️ Never add any of this to StatementInput or to palmeiras_statement(): that
// separation is what keeps our selling price off the share page and the sheets
// sent to the Palmeiras. It travels on the side, built by the admin tab alone.

export interface StayInternal {
  bungalow: string
  /** The guest paid the Palmeiras: we billed nothing, our margin is the commission. */
  direct: boolean
  sellPerNight: number
  nights: number
  /** What BKC billed; 0 on a stay paid directly. */
  billed: number
  /** What the guest paid the Palmeiras; 0 on a stay we collected. */
  guestPaid: number
  margin: number
  /** Share of what the guest paid; null when nothing was. */
  marginPct: number | null
  /** Billed nothing: a forgotten price, or a bungalow we offered? */
  noPrice: boolean
  /** Below what a stay paid directly earns us (15 %). */
  lowMargin: boolean
}

/** By statement line key (`stay-<index in input.stays>`). */
export type StayInternals = Record<string, StayInternal>

export const stayLineKey = (index: number) => `stay-${index}`

export function stayInternal(s: StatementStay, sellPerNight: number): StayInternal {
  const nights = stayNights(s)
  if (s.paid_direct) {
    const { gross, toUs } = stayAmounts(s)
    return {
      bungalow: s.bungalow, direct: true, sellPerNight, nights, billed: 0, guestPaid: gross,
      margin: toUs, marginPct: gross > 0 ? PALMEIRAS_COMMISSION_PCT : null,
      noPrice: gross <= 0, lowMargin: false,
    }
  }
  const billed = r2(sellPerNight * nights)
  const margin = r2(billed - (s.cost_per_night ?? 0) * nights)
  const marginPct = billed > 0 ? Math.round(margin / billed * 1000) / 10 : null
  return {
    bungalow: s.bungalow, direct: false, sellPerNight, nights, billed, guestPaid: 0, margin, marginPct,
    noPrice: billed <= 0,
    lowMargin: marginPct !== null && marginPct < PALMEIRAS_COMMISSION_PCT,
  }
}

export interface InternalSummary {
  billed: number
  margin: number
  /** Margin over what BKC billed; null when a commission is in the sum: it was
   *  not earned on that billed amount, the percentage would mean nothing. */
  marginPct: number | null
  byBungalow: { bungalow: string; margin: number }[]
}

export function summarizeInternals(rows: (StayInternal | null | undefined)[]): InternalSummary {
  const real = rows.filter((r): r is StayInternal => !!r)
  const billed = r2(real.reduce((t, r) => t + r.billed, 0))
  const margin = r2(real.reduce((t, r) => t + r.margin, 0))
  const totals: Record<string, number> = {}
  for (const r of real) totals[r.bungalow] = r2((totals[r.bungalow] ?? 0) + r.margin)
  return {
    billed, margin,
    marginPct: billed > 0 && !real.some(r => r.direct) ? Math.round(margin / billed * 1000) / 10 : null,
    byBungalow: Object.entries(totals)
      .map(([bungalow, m]) => ({ bungalow, margin: m }))
      .sort((a, b) => a.bungalow.localeCompare(b.bungalow, 'en', { numeric: true })),
  }
}

// ── « X réglé le Y » (2026-12-04c) ───────────────────────────────────────────

/** The lines a settlement can tick: every line due that weighs something and
 *  has a stable id, plus the rents of periods to come (a rent may be paid ahead).
 *  Settled ones included — the caller keeps the open ones and its own. */
export function settlableLines(st: Statement): StatementLine[] {
  return [...st.months.flatMap(m => m.lines), ...st.upcoming.filter(l => l.kind === 'rent')]
    .filter(l => l.ref && (l.toUs || l.toPalmeiras))
    .sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key))
}

export interface LinesNet {
  toUs: number; toPalmeiras: number
  /** Whole meticals; null when a line has no rate. */
  toUsMzn: number | null; toPalmeirasMzn: number | null
  /** > 0: the Palmeiras owes BKC on these lines. */
  netMzn: number | null
  net: number
}

/** What a set of lines weighs, both ways and net — the amount a settlement of
 *  exactly those lines should carry (0: they cancel out, a compensation). */
export function netOfLines(lines: Pick<StatementLine, 'toUs' | 'toPalmeiras' | 'mzn' | 'rate'>[]): LinesNet {
  let toUs = 0, toPalmeiras = 0
  let toUsMzn: number | null = 0, toPalmeirasMzn: number | null = 0
  for (const l of lines) {
    toUs += l.toUs; toPalmeiras += l.toPalmeiras
    const m = rowMzn(l)
    if (m === null) { if (l.toUs) toUsMzn = null; else toPalmeirasMzn = null; continue }
    if (l.toUs && toUsMzn !== null) toUsMzn += m
    if (l.toPalmeiras && toPalmeirasMzn !== null) toPalmeirasMzn += m
  }
  toUsMzn = toUsMzn === null ? null : Math.round(toUsMzn)
  toPalmeirasMzn = toPalmeirasMzn === null ? null : Math.round(toPalmeirasMzn)
  return {
    toUs: r2(toUs), toPalmeiras: r2(toPalmeiras), toUsMzn, toPalmeirasMzn,
    netMzn: toUsMzn !== null && toPalmeirasMzn !== null ? toUsMzn - toPalmeirasMzn : null,
    net: r2(toUs - toPalmeiras),
  }
}

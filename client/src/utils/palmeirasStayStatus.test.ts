import { describe, it, expect } from 'vitest'
import { stayStatus, countStatuses, STAY_STATUS_TEXT, STAY_STATUSES } from './palmeirasStayStatus'
import { buildStatement, openSummary, settlableLines, netOfLines, type StatementInput, type StatementStay } from './palmeirasStatement'
import { settledByRef } from '../components/accounting/palmeirasUtils'

const TODAY = '2026-12-04'
const stay = (o: Partial<StatementStay>): StatementStay => ({
  booking_number: 1, guest: 'Guest', provisional: false, bungalow: 'B4',
  check_in: '2026-10-02', check_out: '2026-10-05',
  paid_direct: false, price_per_night: null, cost_per_night: 50, ...o,
})
const empty: StatementInput = {
  eur_mzn_rate: 70, stays: [], rents: [], adjustments: [], entries: [], card_payments: [], settlements: [],
}

describe('stayStatus — one colour per stay', () => {
  it('who the guest paid × settled or not', () => {
    expect(stayStatus(stay({}), TODAY)).toBe('ours_open')
    expect(stayStatus(stay({ settled_on: '2026-11-15' }), TODAY)).toBe('ours_settled')
    expect(stayStatus(stay({ paid_direct: true }), TODAY)).toBe('direct_open')
    expect(stayStatus(stay({ paid_direct: true, settled_on: '2026-11-15' }), TODAY)).toBe('direct_settled')
  })

  it('a stay not begun is upcoming, whoever was paid; one begun today is due', () => {
    expect(stayStatus(stay({ check_in: '2026-12-05' }), TODAY)).toBe('upcoming')
    expect(stayStatus(stay({ check_in: '2026-12-05', paid_direct: true }), TODAY)).toBe('upcoming')
    expect(stayStatus(stay({ check_in: TODAY }), TODAY)).toBe('ours_open')
  })

  it('every language names every colour', () => {
    for (const t of Object.values(STAY_STATUS_TEXT)) {
      for (const st of STAY_STATUSES) { expect(t.long[st]).toBeTruthy(); expect(t.short[st]).toBeTruthy() }
    }
  })

  it('counts the colours of a bungalow', () => {
    expect(countStatuses(['ours_open', 'ours_open', 'direct_open'])).toEqual({ ours_open: 2, direct_open: 1 })
  })

  it('the statement carries the status and the settled date on each stay line', () => {
    const st = buildStatement({ ...empty, stays: [stay({}), stay({ booking_number: 2, settled_on: '2026-11-20' })] }, TODAY)
    const lines = st.months.flatMap(m => m.lines)
    expect(lines.map(l => l.status)).toEqual(['ours_open', 'ours_settled'])
    expect(lines[1].settledOn).toBe('2026-11-20')
  })
})

describe('openSummary — open since when, and how much', () => {
  it('oldest open line, days, both sides per month; settled lines and future ones left out', () => {
    const st = buildStatement({
      ...empty,
      stays: [
        stay({ check_in: '2026-09-20', check_out: '2026-09-22', palmeiras_price_mzn: 4000 }),                 // BKC owes 6 800
        stay({ booking_number: 2, check_in: '2026-10-10', check_out: '2026-10-12', paid_direct: true, price_per_night: 60, cost_per_night: null, palmeiras_price_mzn: 4000 }), // Palmeiras owes 1 200
        stay({ booking_number: 3, check_in: '2026-10-15', check_out: '2026-10-16', palmeiras_price_mzn: 4000, settled_on: '2026-11-01' }), // settled
        stay({ booking_number: 4, check_in: '2026-12-20', check_out: '2026-12-22', palmeiras_price_mzn: 4000 }),   // upcoming
      ],
    }, TODAY)
    const o = openSummary(st, TODAY)
    expect(o.since).toBe('2026-09-20')
    expect(o.days).toBe(75)
    expect(o.months.map(m => m.month)).toEqual(['2026-09', '2026-10'])
    expect(o.toPalmeirasMzn).toBe(6800)
    expect(o.toUsMzn).toBe(1200)
    expect(o.exact).toBe(true)
  })

  it('a rent paid on its own is settled; a loose payment is shown apart', () => {
    const st = buildStatement({
      ...empty,
      rents: [{ month: '2026-10', amount: 140, amount_mzn: 10000 }],
      settlements: [
        { date: '2026-10-20', direction: 'us_to_palmeiras', amount: 140, amount_mzn: 10000, method: 'cash', rent_month: '2026-10' },
        { date: '2026-11-02', direction: 'palmeiras_to_us', amount: 20, amount_mzn: 1400, method: 'cash' },
      ],
    }, TODAY)
    const o = openSummary(st, TODAY)
    expect(o.since).toBeNull()
    expect(o.unmatched.byThemMzn).toBe(1400)
    expect(o.unmatched.byUs).toBe(0)
  })
})

describe('« X réglé le Y » — lines tied to a settlement', () => {
  const input: StatementInput = {
    ...empty,
    stays: [
      stay({ check_in: '2026-10-02', check_out: '2026-10-04', palmeiras_price_mzn: 4000, ref: 'stay:a:b' }),                                // BKC owes 6 800
      stay({ booking_number: 2, check_in: '2026-10-10', check_out: '2026-10-12', paid_direct: true, price_per_night: 60, cost_per_night: null,
             palmeiras_price_mzn: 4000, ref: 'stay:c:d', settled_on: '2026-11-01' }),                                                         // settled
    ],
    rents: [{ month: '2026-10', amount: 140, amount_mzn: 10000, ref: 'rent:2026-10' }],
    card_payments: [{ booking_number: 3, guest: 'X', date: '2026-10-20', amount: 50, amount_mzn: 3500, ref: 'card:e' }],
  }
  it('every line due with an id can be ticked; the settled date travels on each kind', () => {
    const st = buildStatement({ ...input, card_payments: [{ ...input.card_payments[0], settled_on: '2026-11-02' }] }, TODAY)
    const lines = settlableLines(st)
    expect(lines.map(l => l.ref)).toEqual(['stay:a:b', 'stay:c:d', 'rent:2026-10', 'card:e'].sort((a, b) =>
      lines.find(l => l.ref === a)!.date.localeCompare(lines.find(l => l.ref === b)!.date)))
    expect(lines.find(l => l.ref === 'card:e')!.settledOn).toBe('2026-11-02')
    expect(lines.find(l => l.ref === 'stay:a:b')!.settledOn).toBeNull()
  })
  it('the net of the ticked lines, both ways, in whole meticals', () => {
    const st = buildStatement(input, TODAY)
    const pick = (...refs: string[]) => settlableLines(st).filter(l => refs.includes(l.ref!))
    expect(netOfLines(pick('stay:a:b', 'rent:2026-10'))).toMatchObject({ toUsMzn: 0, toPalmeirasMzn: 16800, netMzn: -16800 })
    expect(netOfLines(pick('stay:a:b', 'card:e'))).toMatchObject({ toUsMzn: 3500, toPalmeirasMzn: 6800, netMzn: -3300 })
    expect(netOfLines([])).toMatchObject({ netMzn: 0, net: 0 })
  })
  it('a rent ticked by a payment is settled without rent_month', () => {
    const st = buildStatement({ ...input, rents: [{ ...input.rents[0], settled_on: '2026-10-20' }] }, TODAY)
    expect(st.months.flatMap(m => m.lines).find(l => l.kind === 'rent')!.settledOn).toBe('2026-10-20')
  })
  it('a payment tied to lines is not « unmatched »', () => {
    const st = buildStatement({ ...input, settlements: [{ date: '2026-11-01', direction: 'palmeiras_to_us', amount: 17, amount_mzn: 1200, method: 'cash', lines: 1 }] }, TODAY)
    expect(openSummary(st, TODAY).unmatched.byThem).toBe(0)
  })
  it('settledByRef: line → date of its payment', () => {
    const m = settledByRef([{ id: 's1', date: '2026-11-01' }], [{ settlement_id: 's1', line_ref: 'rent:2026-10' }, { settlement_id: 'gone', line_ref: 'card:x' }])
    expect([...m]).toEqual([['rent:2026-10', '2026-11-01']])
  })
})

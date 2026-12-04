import { describe, it, expect } from 'vitest'
import { stayStatus, countStatuses, STAY_STATUS_TEXT, STAY_STATUSES } from './palmeirasStayStatus'
import { buildStatement, openSummary, type StatementInput, type StatementStay } from './palmeirasStatement'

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

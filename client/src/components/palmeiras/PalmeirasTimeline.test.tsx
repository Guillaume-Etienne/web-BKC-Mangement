import { describe, it, expect, vi, afterAll } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import PalmeirasTimeline from './PalmeirasTimeline'
import { buildStatement, buildLedger, type StatementInput } from '../../utils/palmeirasStatement'

// Shaped like PROD on 2026-10-30 (numbers only, no real names).
const input: StatementInput = {
  eur_mzn_rate: 72,
  bungalows: ['B1', 'B2', 'B3', 'B4', 'Bungalow See View 5'],
  stays: [
    { booking_number: 39, guest: 'Guest A', provisional: false, bungalow: 'Bungalow See View 5',
      check_in: '2026-09-25', check_out: '2026-09-27', paid_direct: true, price_per_night: 165, cost_per_night: null },
    { booking_number: 52, guest: 'Guest B', provisional: false, bungalow: 'B4',
      check_in: '2026-10-15', check_out: '2026-10-16', paid_direct: false, price_per_night: null, cost_per_night: 50 },
    { booking_number: 64, guest: 'Guest C', provisional: true, bungalow: 'B4',
      check_in: '2026-10-21', check_out: '2026-10-23', paid_direct: true, price_per_night: 55, cost_per_night: null },
    { booking_number: 58, guest: 'Guest D', provisional: false, bungalow: 'B4',
      check_in: '2026-11-03', check_out: '2026-11-10', paid_direct: false, price_per_night: null, cost_per_night: 50 },
  ],
  rents: [{ month: '2026-10', amount: 138.89, amount_mzn: 10000 }],
  adjustments: [], entries: [], card_payments: [], settlements: [],
}

describe('PalmeirasTimeline', () => {
  // The statement is built "as of" 2026-10-30, but the component decides which
  // months are past from the real clock (todayISO). Without this, the test went
  // red as soon as November started: its rent became "not recorded yet" too.
  // Set before the first render, which happens right here while collecting.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-30T12:00:00'))
  afterAll(() => { vi.useRealTimers() })

  const html =renderToStaticMarkup(<PalmeirasTimeline input={input} statement={buildStatement(input, '2026-10-30')} />)

  it('draws every bungalow, even an empty one', () => {
    for (const b of ['B1', 'B2', 'B3', 'B4', 'See View 5']) expect(html).toContain(`>${b}<`)
  })

  it('puts the amount each stay weighs on its bar — compact on a short stay', () => {
    // in meticals, ≈ for stays with no Palmeiras price (49,50 € × 72 …)
    expect(html).toContain('>#39<')
    expect(html).toContain('>≈+3,564<')
    expect(html).toContain('>#52<')
    expect(html).toContain('>≈+1,188<')
    expect(html).toContain('>Guest D<')
    expect(html).toContain('#58 · ≈ 25,200 MZN Palm.')
  })

  it('at the Palmeiras price, the amount on the bar is exact', () => {
    const priced: StatementInput = { ...input, stays: input.stays.map(s => ({ ...s, palmeiras_price_mzn: s.bungalow === 'B4' ? 4000 : 12000 })) }
    const out = renderToStaticMarkup(<PalmeirasTimeline input={priced} statement={buildStatement(priced, '2026-10-30')} />)
    expect(out).toContain('>+3,600<')                  // #39: 2 × 12 000 × 15 %
    expect(out).toContain('#58 · 23,800 MZN Palm.')     // 7 × 4 000 − 15 %
    expect(out).not.toContain('≈')
  })

  it('house rent: a bar where recorded, a reminder for a past month without, nothing ahead', () => {
    expect(html).toContain('</span> · 10,000 MZN')                           // October, in meticals only
    expect(html).not.toContain('138,89 €')
    const withEur = renderToStaticMarkup(<PalmeirasTimeline input={input} statement={buildStatement(input, '2026-10-30')} showEur />)
    expect(withEur).toContain('10,000 MZN · 138,89 €')
    // September only, not November (the screen strip: the paper repeats a bar on each month it crosses)
    expect(html.split('hidden print:block')[0].match(/not recorded yet/g)?.length).toBe(1)
    expect(html).not.toContain('+ 10,000 MZN')                                    // no button on the shared page
    const admin = renderToStaticMarkup(<PalmeirasTimeline input={input} statement={buildStatement(input, '2026-10-30')}
      onAddRent={() => {}} defaultRentMzn={10000} />)
    expect(admin).toContain('+ 10,000 MZN')
  })

  it('shows the monthly totals with the rent in meticals', () => {
    expect(html).toContain('incl. rent 10,000 MZN')
    expect(html).toContain('October 2026')
  })
})

describe('PalmeirasTimeline — rent paid', () => {
  const paidInput: StatementInput = {
    ...input,
    settlements: [{ id: 'p1', date: '2026-10-17', direction: 'us_to_palmeiras', amount: 138.89, method: 'cash', rent_month: '2026-10' }],
  }
  const st = buildStatement(paidInput, '2026-10-30')

  it('a rent with a payment linked to its period says when it was paid', () => {
    const html = renderToStaticMarkup(<PalmeirasTimeline input={paidInput} statement={st} onPayRent={() => {}} />)
    expect(html).toContain('✓ Paid 17/10/2026')
    expect(html).not.toContain('Mark paid')
  })

  it('an unpaid recorded rent offers « Mark paid » to the admin only', () => {
    const admin = renderToStaticMarkup(<PalmeirasTimeline input={input} statement={buildStatement(input, '2026-10-30')} onPayRent={() => {}} />)
    const shared = renderToStaticMarkup(<PalmeirasTimeline input={input} statement={buildStatement(input, '2026-10-30')} />)
    expect(admin).toContain('Mark paid')
    expect(shared).not.toContain('Mark paid')
  })

  it('the payment cancels the rent in the balance and is named in the ledger', () => {
    expect(st.balance).toBeCloseTo(buildStatement(input, '2026-10-30').balance + 138.89, 2)
    const rows = buildLedger(st).months.flatMap(m => m.rows)
    expect(rows.find(r => r.kind === 'settlement')?.title).toBe("Rent of BKC's house paid (15/10/2026 → 15/11/2026)")
  })
})

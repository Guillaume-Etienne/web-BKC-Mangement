import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import PalmeirasLedger from './PalmeirasLedger'
import { buildStatement, stayInternal, withMznAmounts, type StatementInput, type StatementStay } from '../../utils/palmeirasStatement'

const stay: StatementStay = {
  booking_number: 1, guest: 'Ann Martin', provisional: false, bungalow: 'B4',
  check_in: '2026-10-02', check_out: '2026-10-05',
  paid_direct: false, price_per_night: null, cost_per_night: 50,
}
const input: StatementInput = {
  eur_mzn_rate: 70, bungalows: ['B4'], stays: [stay],
  rents: [{ month: '2026-09', amount: 142.86, amount_mzn: 10000 }],
  adjustments: [], entries: [], card_payments: [], settlements: [],
}
const statement = buildStatement(input, '2026-10-30')
const internals = { 'stay-0': stayInternal(stay, 987) }

describe('PalmeirasLedger', () => {
  it('the Palmeiras view has the meticals, and nothing of our price or margin', () => {
    const html = renderToStaticMarkup(<PalmeirasLedger statement={statement} eurMznRate={70} />)
    expect(html).toContain('≈ 10,500 MZN')           // 150 € owed for the stay
    expect(html).toContain('10,000 MZN')             // the rent, in real meticals
    expect(html).toContain('≈ −20,500 MZN')          // balance in meticals, ≈ once a line is an equivalent
    expect(html).not.toContain('150 €')              // euros only on request
    expect(html).not.toContain('Billed')
    expect(html).not.toContain('Margin')
    expect(html).not.toContain('987')
  })

  it('« € equivalents » adds the euros under the meticals', () => {
    const html = renderToStaticMarkup(<PalmeirasLedger statement={statement} eurMznRate={70} showEur />)
    expect(html).toContain('≈ 150 €')
    expect(html).toContain('1 € = 70 MZN')
  })

  it('the admin view adds the price billed, the margin and the margin by bungalow', () => {
    const html = renderToStaticMarkup(<PalmeirasLedger statement={statement} eurMznRate={70} stayInternals={internals} />)
    expect(html).toContain('Billed')
    expect(html).toContain('987 € / night')
    expect(html).toContain('Margin by bungalow:')
    expect(html).toContain('B4 +2')                  // (987 − 50) × 3 = 2 811 €
  })

  it('a stay paid directly: no billed amount, the commission in Margin and in the month total', () => {
    const direct: StatementStay = { ...stay, paid_direct: true, price_per_night: 100, cost_per_night: null, check_in: '2026-10-10', check_out: '2026-10-12' }
    const i: StatementInput = { ...input, rents: [], stays: [stay, direct] }
    const html = renderToStaticMarkup(<PalmeirasLedger statement={buildStatement(i, '2026-10-30')} eurMznRate={70}
      stayInternals={{ 'stay-0': stayInternal(stay, 0), 'stay-1': stayInternal(direct, 100) }} />)
    expect(html).toContain('paid to the Palmeiras')
    expect(html).toContain('+30 €')                  // the commission
    expect(html).toContain('B4 −120 €')              // same bungalow: −150 € on the stay sold at 0 €, +30 €
  })

  it('« Won »: the Palmeiras price before our commission, per stay and per month; the rent row stands out', () => {
    const priced: StatementStay = { ...stay, palmeiras_price_mzn: 4000 }                     // 3 nights → 12 000 won, 10 200 owed
    const direct: StatementStay = { ...stay, paid_direct: true, price_per_night: null, cost_per_night: null, palmeiras_price_mzn: 5000, check_in: '2026-10-10', check_out: '2026-10-12' }
    const html = renderToStaticMarkup(<PalmeirasLedger statement={buildStatement(withMznAmounts({ ...input, stays: [priced, direct] }), '2026-10-30')} eurMznRate={70} />)
    expect(html).toContain('>Won<')
    expect(html).toContain('12,000 MZN')
    expect(html).toContain('10,200 MZN')
    expect(html).toContain('10,000 MZN')            // direct stay: 2 × 5 000 won → 1 500 owed to BKC
    expect(html).toContain('1,500 MZN')
    expect(html).toContain('22,000 MZN')            // October total won
    expect(html).toContain('bg-orange-50')          // the house rent
    expect(html).toContain('bg-gray-50 dark:bg-gray-800/40')  // one row in two
  })

  it('without a rate, no metical equivalent is made up', () => {
    const html = renderToStaticMarkup(<PalmeirasLedger statement={buildStatement({ ...input, eur_mzn_rate: null }, '2026-10-30')} eurMznRate={null} />)
    expect(html).not.toContain('≈')
    expect(html).toContain('10,000 MZN')             // a real amount stays
  })
})

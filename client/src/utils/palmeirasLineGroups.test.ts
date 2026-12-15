// Combined lines « simplified for the Palmeiras » (2026-12-15). The case is the
// real one that started it: a guest paid the Palmeiras 4 nights of B1 and used
// 1; the 3 others went to another guest's B4, sold by BKC for 5 nights.
import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import {
  applyLineGroups, buildLedger, buildStatement, lineGroupGaps, withMznAmounts,
  type LineGroup, type StatementInput, type StatementStay,
} from './palmeirasStatement'
import PalmeirasLedger from '../components/palmeiras/PalmeirasLedger'
import PalmeirasTimeline from '../components/palmeiras/PalmeirasTimeline'

const B = '00000000-0000-0000-0000-00000000000'
const TODAY = '2026-12-15'

const b1: StatementStay = {
  booking_number: 100, guest: 'Guest A', provisional: false, bungalow: 'B1', check_in: '2026-12-10', check_out: '2026-12-11',
  paid_direct: true, price_per_night: null, cost_per_night: null, palmeiras_price_mzn: 4000, ref: `stay:${B}1:${B}2`,
}
const b4: StatementStay = {
  booking_number: 90, guest: 'Guest B', provisional: false, bungalow: 'B4', check_in: '2026-12-11', check_out: '2026-12-16',
  paid_direct: false, price_per_night: null, cost_per_night: null, palmeiras_price_mzn: 4000, ref: `stay:${B}3:${B}4`,
}
const entryRef = `entry:${B}5`
const input: StatementInput = withMznAmounts({
  eur_mzn_rate: 70, bungalows: ['B1', 'B4'], stays: [b1, b4], rents: [], adjustments: [], card_payments: [], settlements: [],
  entries: [{ month: '2026-12', date: '2026-12-11', type: 'income', description: '3 nights moved from B1 to B4', amount: 171.43, amount_mzn: 12000, ref: entryRef }],
})

const group: LineGroup = {
  id: 'g1', note: 'B1 nights moved to B4',
  refs: [b1.ref!, b4.ref!, entryRef],
  lines: [
    { position: 0, date: '2026-12-10', side: 'to_bkc', look: 'stay_direct', title: '4 nights paid to you', detail: 'B1 10/12, then B4 11→14/12', amount: 34.29, amount_mzn: 2400, won_mzn: 16000 },
    { position: 1, date: '2026-12-14', side: 'to_palmeiras', look: 'stay_ours', title: 'B4: 2 more nights through BKC', detail: '14→16/12', amount: 97.14, amount_mzn: 6800, won_mzn: 8000 },
  ],
}

describe('combined lines (simplified for the Palmeiras)', () => {
  const full = buildStatement(input, TODAY)
  const simple = buildStatement(applyLineGroups(input, [group]), TODAY)
  const simpleLines = simple.months.flatMap(m => m.lines)

  it('the full statement keeps the three real lines: we owe 4,400 MZN', () => {
    expect(full.months.flatMap(m => m.lines).map(l => l.kind).sort()).toEqual(['entry', 'stay_direct', 'stay_ours'])
    expect(full.balanceMzn).toBe(-4400)
  })

  it('the simplified one shows the two group lines instead, same balance', () => {
    expect(simpleLines.map(l => [l.kind, l.title, l.toUs ? l.mzn : -l.mzn!])).toEqual([
      ['group', '4 nights paid to you', 2400],
      ['group', 'B4: 2 more nights through BKC', -6800],
    ])
    expect(simpleLines.map(l => l.wonMzn)).toEqual([16000, 8000])
    expect(simple.balanceMzn).toBe(-4400)
    expect(simple.mznExact).toBe(true)
    expect(lineGroupGaps(full, [group])).toEqual([])
  })

  it('the grouped stays stay in the input (timeline occupancy), flagged; the free line is gone', () => {
    const i = applyLineGroups(input, [group])
    expect(i.stays.map(s => s.grouped)).toEqual([true, true])
    expect(i.entries).toEqual([])
  })

  it('a grouped stay still counts in the month commission: the adjustment reads the same in both views', () => {
    const withAdj = { ...input, adjustments: [{ month: '2026-12', gross_amount: 0, percent: 15, net_amount: 0, gross_amount_mzn: 4000, net_amount_mzn: 1000 }] }
    const adj = (st: ReturnType<typeof buildStatement>) => st.months.flatMap(m => m.lines).filter(l => l.kind === 'adjustment').map(l => l.mzn)
    expect(adj(buildStatement(withAdj, TODAY))).toEqual([400])          // 1 000 − the 600 of B1
    expect(adj(buildStatement(applyLineGroups(withAdj, [group]), TODAY))).toEqual([400])
  })

  it('settled once every real line is, on the latest date', () => {
    const settle = (on: (string | null)[]) => applyLineGroups({
      ...input,
      stays: input.stays.map((s, k) => ({ ...s, settled_on: on[k] })),
      entries: input.entries.map(e => ({ ...e, settled_on: on[2] })),
    }, [group]).group_lines!.map(g => g.settled_on)
    expect(settle(['2026-12-20', '2026-12-22', '2026-12-21'])).toEqual(['2026-12-22', '2026-12-22'])
    expect(settle(['2026-12-20', null, '2026-12-21'])).toEqual([null, null])
  })

  it('flags a group that no longer adds up (booking edited) or names a line that is gone', () => {
    const longer = buildStatement(withMznAmounts({ ...input, stays: [b1, { ...b4, check_out: '2026-12-17' }] }), TODAY)
    expect(lineGroupGaps(longer, [group])).toMatchObject([{ realMzn: -7800, groupMzn: -4400, missing: [] }])
    const gone = buildStatement(withMznAmounts({ ...input, stays: [b1] }), TODAY)
    expect(lineGroupGaps(gone, [group])[0].missing).toEqual([b4.ref])
  })

  it('no group: the input is left as it is', () => {
    expect(applyLineGroups(input, [])).toBe(input)
  })

  it('the ledger: group lines wear their look; the admin table badges the real lines', () => {
    const html = renderToStaticMarkup(createElement(PalmeirasLedger, { statement: simple, eurMznRate: 70 }))
    expect(html).toContain('4 nights paid to you')
    expect(html).toContain('Paid to the Palmeiras')
    expect(html).toContain('Booked &amp; paid via BKC')
    expect(html).toContain('16,000 MZN')
    expect(html).not.toContain('moved from B1')
    expect(buildLedger(simple).months[0].rows.map(r => r.kind)).toEqual(['group', 'group'])
    const admin = renderToStaticMarkup(createElement(PalmeirasLedger, { statement: full, eurMznRate: 70, groupedRefs: new Map(group.refs.map(r => [r, group.note])) }))
    expect(admin.match(/Combined for the Palmeiras/g)).toHaveLength(3)
  })

  it('the timeline: a grouped stay has its bar, without an amount', () => {
    const i = applyLineGroups(input, [group])
    const html = renderToStaticMarkup(createElement(PalmeirasTimeline, { input: i, statement: simple }))
    expect(html).toContain('#90')
    expect(html).toContain('Counted in a combined line')
    expect(html).not.toContain('17,000')
    expect(html).not.toContain('>600<')
  })
})

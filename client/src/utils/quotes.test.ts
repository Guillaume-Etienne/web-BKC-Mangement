import { describe, it, expect } from 'vitest'
import {
  buildCatalog, buildPriceList, grossUp, lineQty, optionTotals, ruleQty, tierCovers, agencyPricing, sortLines,
  type CatalogInput,
} from './quotes'
import type { QuoteLine, QuoteOption } from '../types/database'

const opt = (o: Partial<QuoteOption> = {}): QuoteOption => ({
  id: 'A', quote_id: 'q', sort_order: 0, label: 'A', party_size: 4, nights: 12, is_chosen: false, ...o,
})
let n = 0
const line = (l: Partial<QuoteLine>): QuoteLine => ({
  id: `l${n++}`, quote_id: 'q', sort_order: 0, section: 'other', label: 'x', unit: null,
  unit_price: 0, price_original: null, currency_original: null, source_kind: null, source_ref: null,
  qty_rule: null, markup_applies: true, quantities: {}, ...l,
})

describe('quantities', () => {
  it('follow the rule of the option', () => {
    expect(ruleQty('pax', opt())).toBe(4)
    expect(ruleQty('nights', opt())).toBe(12)
    expect(ruleQty('pax_nights', opt())).toBe(48)
    expect(ruleQty('two_way', opt())).toBe(2)
  })
  it('a typed value wins over the rule, per option', () => {
    const l = line({ qty_rule: 'nights', quantities: { B: 10 } })
    expect(lineQty(l, opt({ id: 'A' }))).toBe(12)
    expect(lineQty(l, opt({ id: 'B' }))).toBe(10)
  })
  it('a typed 0 is a real 0, not "follow the rule"', () => {
    expect(lineQty(line({ qty_rule: 'nights', quantities: { A: 0 } }), opt())).toBe(0)
  })
  it('no rule and nothing typed = 0', () => {
    expect(lineQty(line({}), opt())).toBe(0)
  })
})

describe('gross-up (gui, 2026-12-09: the agency takes X % of the total)', () => {
  it('leaves exactly the net after the agency takes its share', () => {
    const gross = grossUp(920, 12)
    expect(gross).toBe(1045.45)
    expect(Math.round(gross * 0.88 * 100) / 100).toBe(920)
  })
  it('0 % or no agency changes nothing', () => {
    expect(grossUp(920, 0)).toBe(920)
  })
})

describe('option totals', () => {
  // The S9 spreadsheet quote (4 pax, 12 nights): taxi 170×2, full house 100×12, facilities 7×4×12, then Kruger.
  const lines = [
    line({ unit_price: 170, qty_rule: 'two_way' }),
    line({ unit_price: 100, qty_rule: 'nights' }),
    line({ unit_price: 7, qty_rule: 'pax_nights' }),
    line({ unit_price: 650, qty_rule: 'pax', markup_applies: false, section: 'extension' }),
  ]

  it('direct client: plain sum, per person', () => {
    const t = optionTotals(lines, opt(), { pricing: null, commissionPct: 0 })
    expect(t.agencyBase).toBe(1876)        // the spreadsheet's "Tot Bilene"
    expect(t.otherBase).toBe(2600)
    expect(t.total).toBe(4476)
    expect(t.agencyShare).toBe(0)
    expect(t.bkcNet).toBe(4476)
    expect(t.perPerson).toBe(1119)
  })

  it('markup agency (Adekua 12 %): grossed up on Bilene only, net preserved', () => {
    const t = optionTotals(lines, opt(), { pricing: 'markup', commissionPct: 12 })
    expect(t.markup).toBe(255.82)          // 1876 / 0.88 = 2131.82
    expect(t.total).toBe(4731.82)
    expect(t.agencyShare).toBe(255.82)
    expect(t.bkcNet).toBe(4476)
  })

  it('own rate card (Fun & Fly 20 %): nothing added, the share kept is shown', () => {
    const t = optionTotals(lines, opt(), { pricing: 'own_grid', commissionPct: 20 })
    expect(t.markup).toBe(0)
    expect(t.total).toBe(4476)
    expect(t.agencyShare).toBe(375.2)
    expect(t.bkcNet).toBe(4100.8)
  })

  it('the commission is ignored without an agency pricing', () => {
    expect(optionTotals(lines, opt(), { pricing: null, commissionPct: 12 }).total).toBe(4476)
  })
})

describe('Kruger tiers', () => {
  it.each([
    ['2-3 persons', 2, true], ['2-3 persons', 4, false], ['4+ persons', 4, true], ['4+ persons', 3, false],
    ['1 person', 1, true], ['4 persons', 5, false], ['5+ persons', 6, true], [null, 3, true],
  ] as const)('%s covers %i → %s', (label, size, expected) => {
    expect(tierCovers(label, size)).toBe(expected)
  })
})

describe('catalogue', () => {
  const input: CatalogInput = {
    pricing: null,
    priceItems: [
      { id: 'p1', category: 'center_access', name: 'Center access', description: null, price: 7, unit: '€/day per person', billable_type: 'center_access' },
      { id: 'p2', category: 'lesson', name: 'Private', description: null, price: 60, unit: '€/hour', billable_type: 'lesson_private' },
    ],
    priceTiers: [{ id: 't1', billable_type: 'lesson_private', min_hours: 10, price_per_hour: 52 }],
    accommodations: [
      { id: 'h1', name: 'H1', type: 'house', total_rooms: 2, is_active: true, cost_per_night: null, palmeiras_price_mzn: null, external_billing: false } as never,
      { id: 'sm', name: 'San Martinho', type: 'other', total_rooms: 6, is_active: true, cost_per_night: null, palmeiras_price_mzn: null, external_billing: true } as never,
    ],
    rooms: [
      { id: 'rF', accommodation_id: 'h1', name: 'F', capacity: 2 },
      { id: 'rX', accommodation_id: 'h1', name: 'X', capacity: 2 },
      { id: 'rS', accommodation_id: 'sm', name: '1', capacity: 2 },
    ],
    roomRates: [
      { id: '1', room_id: 'full_h1', price_per_night: 100, notes: null },
      { id: '2', room_id: 'rF', price_per_night: 70, notes: null },
      { id: '3', room_id: 'rS', price_per_night: 40, notes: null },
    ],
    taxiPriceEur: 120,
    agencyItems: [{ id: 'a1', agency_id: 'ff', category: 'lesson', label: 'Pack 10h', unit_hours: 10, price: 600, is_active: true }],
    agencyName: 'Fun & Fly',
    referencePrices: [
      { id: 'k1', page: 'kruger', section: 's', section_order: 0, collapsible: false, row_order: 1, from_label: 'Kruger 3-day', to_label: '4+ persons', price_mzn: null, price_eur: null, price_usd: 685, detail: null, notes: null, created_at: '', updated_at: '' },
      { id: 'k2', page: 'kruger', section: 's', section_order: 0, collapsible: false, row_order: 2, from_label: 'Lodge', to_label: null, price_mzn: null, price_eur: null, price_usd: null, detail: null, notes: 'x', created_at: '', updated_at: '' },
      { id: 'tr', page: 'transfers', section: 's', section_order: 0, collapsible: false, row_order: 0, from_label: 'Maputo', to_label: 'Bilene', price_mzn: 8000, price_eur: null, price_usd: null, detail: null, notes: null, created_at: '', updated_at: '' },
    ],
    partnerHotels: [{ id: 'cm', name: 'CasaMoz', default_room_rate_mzn: 3500, commission_pct: 10, is_active: true, notes: null, created_at: '' }],
    usdPerEur: 1.15,
    eurMznRate: 70,
    partySize: 4,
  }

  it('offers only what has a rate, rules set, extensions without the agency share', () => {
    const c = buildCatalog(input)
    const by = (k: string) => c.find(e => e.key === k)
    expect(by('room:full_h1')).toMatchObject({ unit_price: 100, qty_rule: 'nights', label: 'H1 — whole house' })
    expect(by('room:rF')).toMatchObject({ unit_price: 70, label: 'H1 — room F' })
    expect(by('room:rX')).toBeUndefined()          // no rate
    expect(by('room:rS')).toBeUndefined()          // external_billing
    expect(by('taxi:default')).toMatchObject({ unit_price: 120, qty_rule: 'two_way' })
    expect(by('price:p1')).toMatchObject({ qty_rule: 'pax_nights', section: 'center', unit: '/day per person' })
    expect(by('tier:t1')).toMatchObject({ unit_price: 52, label: 'Private lesson — 10h+ rate' })
    expect(by('kruger:k1')).toMatchObject({ unit_price: 595.65, price_original: 685, currency_original: 'USD', markup_applies: false, fits: true })
    expect(by('kruger:k2')).toBeUndefined()        // a note, not a price
    expect(by('kruger:tr')).toBeUndefined()        // transfers page is not a Kruger price
    expect(by('hotel:cm')).toMatchObject({ unit_price: 50, price_original: 3500, currency_original: 'MZN', markup_applies: false })
    expect(by('agency:a1')).toBeUndefined()        // direct: no agency card
  })

  it('an own-grid agency puts its card first', () => {
    const c = buildCatalog({ ...input, pricing: 'own_grid' })
    expect(c[0]).toMatchObject({ key: 'agency:a1', unit_price: 600, qty_rule: 'pax', group: 'Fun & Fly rate card' })
  })
})

describe('helpers', () => {
  it('agencyPricing freezes mode and commission', () => {
    expect(agencyPricing({ quote_pricing: 'own_grid', commission_percent: 20 })).toEqual({ agency_pricing: 'own_grid', agency_commission_pct: 20 })
    expect(agencyPricing({ commission_percent: 12 })).toEqual({ agency_pricing: 'markup', agency_commission_pct: 12 })
    expect(agencyPricing(null)).toEqual({ agency_pricing: null, agency_commission_pct: 0 })
  })
  it('sortLines orders by section then sort_order', () => {
    const s = sortLines([
      { section: 'extension', sort_order: 0 }, { section: 'transfer', sort_order: 1 }, { section: 'transfer', sort_order: 0 },
    ] as const)
    expect(s.map(x => `${x.section}${x.sort_order}`)).toEqual(['transfer0', 'transfer1', 'extension0'])
  })
})

describe('price list (gui, 2026-12-09: in the quote, outside the total)', () => {
  const priceItems = [
    { id: 'l1', category: 'lesson', name: 'Private', description: null, price: 60, unit: '€/hour', billable_type: 'lesson_private' },
    { id: 'r1', category: 'rental', name: 'Full — full day', description: null, price: 80, unit: '€/day', billable_type: 'rental_full_day' },
    { id: 'c1', category: 'center_access', name: 'Center access', description: null, price: 7, unit: '€/day per person', billable_type: 'center_access' },
  ] as const
  const priceTiers = [
    { id: 't2', billable_type: 'lesson_private', min_hours: 10, price_per_hour: 52 },
    { id: 't1', billable_type: 'lesson_private', min_hours: 4, price_per_hour: 55 },
  ] as const
  const agencyItems = [
    { id: 'a2', agency_id: 'ff', category: 'lesson', label: 'Pack cours Privé 10h', unit_hours: 10, price: 600, is_active: true },
    { id: 'a1', agency_id: 'ff', category: 'lesson', label: 'Pack cours Privé 2h', unit_hours: 2, price: 140, is_active: true },
    { id: 'a3', agency_id: 'ff', category: 'lesson', label: 'Old pack', unit_hours: 4, price: 1, is_active: false },
  ] as const
  const base = { priceItems: [...priceItems], priceTiers: [...priceTiers], agencyItems: [...agencyItems] }

  it('direct: only the chosen categories, tiers under their lesson, in order', () => {
    const rows = buildPriceList({ ...base, categories: ['rental', 'lessons'], pricing: null, commissionPct: 0 })
    expect(rows.map(r => `${r.label} ${r.price}`)).toEqual([
      'Private 60', 'Private — from 4h 55', 'Private — from 10h 52', 'Full — full day 80',
    ])
    expect(rows[0].unit).toBe('/hour')
  })

  it('markup agency: still our public rates, no commission (paid directly to the center)', () => {
    const rows = buildPriceList({ ...base, categories: ['lessons', 'center'], pricing: 'markup', commissionPct: 12 })
    expect(rows.find(r => r.label === 'Private')!.price).toBe(60)
    expect(rows.find(r => r.label === 'Private — from 4h')!.price).toBe(55)
    expect(rows.find(r => r.label === 'Center access')!.price).toBe(7)
  })

  it('own rate card agency: still our public rates, not its packages', () => {
    const rows = buildPriceList({ ...base, categories: ['lessons', 'center'], pricing: 'own_grid', commissionPct: 20 })
    expect(rows.map(r => `${r.label} ${r.price}`)).toEqual([
      'Private 60', 'Private — from 4h 55', 'Private — from 10h 52', 'Center access 7',
    ])
  })

  it('no category = no list', () => {
    expect(buildPriceList({ ...base, categories: [], pricing: null, commissionPct: 0 })).toEqual([])
  })
})

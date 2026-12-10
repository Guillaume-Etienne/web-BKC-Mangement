import { describe, expect, it } from 'vitest'
import type { Accommodation, Agency, Quote, QuoteLine, QuoteOption } from '../types/database'
import { buildQuoteDoc, buildQuoteHtml, canonicalJson, descriptionIn, renderQuoteHtml, shareDocTitle, lineAccommodationId, priceRowLabel, qtyText, translateName, unitText } from './quoteDocument'

const quote = {
  id: 'q', quote_number: 7, created_at: '2026-12-10T08:00:00Z', updated_at: '', title: 'Client X',
  enquiry_id: null, client_id: null, agency_id: 'ad', agency_pricing: 'markup', agency_commission_pct: 12,
  arrival_date: '2027-01-08', language: 'fr', status: 'draft', sent_at: null, valid_until: null,
  notes: 'SECRET internal note', price_list: [], price_list_snapshot: null, cover_photo: null,
} as unknown as Quote
const optA = { id: 'a', quote_id: 'q', sort_order: 0, label: 'San Martinho', party_size: 2, nights: 10, is_chosen: false } as QuoteOption
const optB = { id: 'b', quote_id: 'q', sort_order: 1, label: 'Sunset', party_size: 2, nights: 10, is_chosen: false } as QuoteOption
const line = (o: Partial<QuoteLine>): QuoteLine => ({
  id: Math.random().toString(), quote_id: 'q', sort_order: 0, section: 'other', label: '', unit: null, unit_price: 0,
  price_original: null, currency_original: null, source_kind: null, source_ref: null, qty_rule: null,
  markup_applies: true, quantities: {}, ...o,
} as QuoteLine)
const lines = [
  line({ section: 'transfer', label: 'Transfer Maputo ↔ Bilene', unit_price: 120, qty_rule: 'two_way' }),
  line({ section: 'accommodation', label: 'San Martinho room', unit_price: 123.45, quantities: { a: 10 }, source_kind: 'accommodation', source_ref: 'sm' }),
  line({ section: 'accommodation', label: 'Sunset room', unit_price: 80, quantities: { b: 10 } }),
]
const agency = { id: 'ad', name: 'Adekua', quote_tagline: 'Votre expert Adékua au Mozambique', quote_signoff: 'Bien Adekuatement,\nGuillaume' } as Agency
const sm = { id: 'sm', name: 'San Martinho', quote_description: { fr: 'Un lodge au bord du lagon.' } } as unknown as Accommodation
const base = {
  quote, options: [optB, optA], lines, agency, accommodations: [sm], rooms: [], roomRates: [],
  priceRows: [], coverUrl: 'https://x/cover.jpg', secondUrl: null, logoUrl: '/docs/LOGO-bkc.png',
}

describe('quote document (PDF, gui 2026-12-10)', () => {
  const html = buildQuoteHtml(base)

  it('one card per option, in order, with the grossed-up total and nothing internal', () => {
    expect(html.indexOf('<h3>San Martinho</h3>')).toBeLessThan(html.indexOf('<h3>Sunset</h3>'))
    // (240 + 1 234.50) / 0.88 = 1 675.57
    expect(html).toContain('1 675,57 €')
    expect(html).not.toContain('123,45')          // no unit price
    expect(html).not.toContain('SECRET')          // no internal note
    expect(html).not.toMatch(/commission|BKC net|keeps/i)
  })

  it('a card lists only what its option has', () => {
    const cardA = html.slice(html.indexOf('<h3>San Martinho</h3>'), html.indexOf('<h3>Sunset</h3>'))
    expect(cardA).toContain('San Martinho chambre')
    expect(cardA).not.toContain('Sunset chambre')
    expect(cardA).toContain('du 8 janvier 2027 au 18 janvier 2027')
  })

  it('Adékua: tagline + its sign-off; no agency: ours', () => {
    expect(html).toContain('Votre expert Adékua au Mozambique')
    expect(html).toContain('Bien Adekuatement,<br>Guillaume')
    const direct = buildQuoteHtml({ ...base, agency: null })
    expect(direct).not.toContain('Adékua')
    expect(direct).toContain('L’équipe du Bilene Kite Center')
  })

  it('"Your stay" from the accommodation linked to a line', () => {
    expect(html).toContain('Un lodge au bord du lagon.')
  })

  it('price list: units and tiers in the quote language, extras flagged as not included', () => {
    const withList = buildQuoteHtml({ ...base, priceRows: [
      { category: 'lessons', label: 'Private — from 4h', unit: '/hour', price: 62.5 },
    ] })
    expect(withList).toContain('Cours privé — dès 4 h')
    expect(withList).toContain('/ heure')
    expect(withList).toContain('Les cours et la location de matériel')
  })
})

describe('quote document helpers', () => {
  it('finds the accommodation of a line', () => {
    const rooms = [{ id: 'r1', accommodation_id: 'h3' }]
    const rates = [{ id: 'rr1', room_id: 'r1' }]
    expect(lineAccommodationId({ source_kind: 'room_rate', source_ref: 'rr1' }, rooms, rates)).toBe('h3')
    expect(lineAccommodationId({ source_kind: 'room_rate', source_ref: 'full_h5' }, rooms, rates)).toBe('h5')
    expect(lineAccommodationId({ source_kind: 'accommodation', source_ref: 'sm' }, rooms, rates)).toBe('sm')
    expect(lineAccommodationId({ source_kind: 'taxi', source_ref: null }, rooms, rates)).toBeNull()
  })

  it('description falls back to another language', () => {
    expect(descriptionIn({ quote_description: { en: ' Beach house ' } }, 'fr')).toBe('Beach house')
    expect(descriptionIn({ quote_description: {} }, 'fr')).toBeNull()
  })

  it('quantities read as counts when the unit allows', () => {
    expect(qtyText(10, '/ night', 'fr')).toBe('10 nuits')
    expect(qtyText(1, '/ trip', 'en')).toBe('1 trip')
    expect(qtyText(20, '€/day per person', 'fr')).toBe('× 20')
    expect(qtyText(1, null, 'fr')).toBe('')
  })

  it('units and tier labels', () => {
    expect(unitText('€/day per person', 'es')).toBe('/ día por persona')
    expect(unitText('/ trip', 'en')).toBe('/ trip')
    expect(priceRowLabel('Group — from 10h', 'es')).toBe('Clase grupal — desde 10 h')
  })
})

describe('names in the client language', () => {
  it('translates the known names, leaves the rest', () => {
    expect(translateName('Wing lesson — group (per student)', 'fr')).toBe('Cours de wing — collectif (par élève)')
    expect(translateName('Full gear — half day', 'es')).toBe('Equipo completo — medio día')
    expect(translateName('Foilboard — full day', 'fr')).toBe('Planche de foil — journée')
    expect(translateName('San Martinho — chambre pour 2', 'fr')).toBe('San Martinho — chambre pour 2')
    expect(translateName('Private', 'en')).toBe('Private')
    expect(priceRowLabel('Private — from 4h', 'fr')).toBe('Cours privé — dès 4 h')
  })
})

describe('client document (share page, step 2)', () => {
  const doc = buildQuoteDoc(base)

  it('carries totals and texts, never a net price, the agency rate or internal fields', () => {
    const json = JSON.stringify(doc)
    expect(doc.options.map(o => o.total)).toEqual([1675.57, 1181.82])
    expect(json).not.toContain('123.45')        // unit price
    expect(json).not.toMatch(/"12"|commission|agency|SECRET|Client X|unit_price|quantities/i)
    expect(doc.tagline).toBe('Votre expert Adékua au Mozambique')
  })

  it('a snapshot read back with its keys reordered compares equal', () => {
    const shuffled = JSON.parse(JSON.stringify(doc, Object.keys(doc).reverse().concat(
      ...doc.options.map(o => Object.keys(o)), 'label', 'qty', 'name', 'text', 'category', 'unit', 'price')))
    expect(canonicalJson(shuffled)).toBe(canonicalJson(doc))
    expect(canonicalJson({ ...doc, options: [] })).not.toBe(canonicalJson(doc))
  })

  it('the share render shows no internal title and no close button', () => {
    const html = renderQuoteHtml(doc, { mode: 'share', docTitle: shareDocTitle(doc), logoUrl: '/l.png' })
    expect(html).not.toContain('Client X')
    expect(html).not.toContain('window.close')
    expect(html).toContain('<title>Devis Bilene Kite Center Q-7</title>')
  })
})

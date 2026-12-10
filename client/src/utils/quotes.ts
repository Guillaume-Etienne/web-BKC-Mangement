// Quotes (devis) — the maths and the catalogue, pure. Screen: components/quotes/.
//
// Modelled on gui's quote spreadsheets (2026-27): options side by side, each line
// qty × unit price, a subtotal, the agency's share, extensions, total, per person.
//
// The agency rule (gui, 2026-12-09): an agency that takes X % of the total gets a
// price raised by exactly what it takes, so BKC still receives its net:
//   gross = net / (1 − X %)      920 € net, 12 % → 1 045.45 €  (not 920 × 1.12)
// An agency with its own rate card (Fun & Fly) is quoted at that card: nothing is
// added, and the share it keeps is shown so the net is visible.
import type {
  Accommodation, AgencyRateItem, PartnerHotel, PriceItem, PriceTier, QuoteLine,
  QuoteOption, QuotePriceListCategory, QuotePriceListRow, QuotePricing, QuoteQtyRule,
  QuoteSection, QuoteStatus, Room, RoomRate,
  TransferReferencePrice,
} from '../types/database'

export const QUOTE_SECTIONS: { key: QuoteSection; icon: string; label: string }[] = [
  { key: 'transfer',      icon: '🚕', label: 'Transfers' },
  { key: 'accommodation', icon: '🏠', label: 'Accommodation' },
  { key: 'lessons',       icon: '🪂', label: 'Lessons' },
  { key: 'rental',        icon: '🎿', label: 'Rental' },
  { key: 'center',        icon: '🏖️', label: 'Center & facilities' },
  { key: 'food',          icon: '🍽️', label: 'Food' },
  { key: 'activity',      icon: '🛶', label: 'Activities' },
  { key: 'other',         icon: '➕', label: 'Other' },
  { key: 'extension',     icon: '🦁', label: 'Extensions' },
]

export const QUOTE_STATUS_STYLE: Record<QuoteStatus, string> = {
  draft:    'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  sent:     'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
  accepted: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
  declined: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
}

export const QTY_RULE_LABEL: Record<QuoteQtyRule, string> = {
  pax:        '× people',
  nights:     '× nights',
  pax_nights: '× people × nights',
  two_way:    '× 2 (return)',
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** The quantity a rule gives for an option. */
export function ruleQty(rule: QuoteQtyRule, option: Pick<QuoteOption, 'party_size' | 'nights'>): number {
  switch (rule) {
    case 'pax':        return option.party_size
    case 'nights':     return option.nights
    case 'pax_nights': return option.party_size * option.nights
    case 'two_way':    return 2
  }
}

/** A typed quantity wins; otherwise the rule; otherwise 0. */
export function lineQty(
  line: Pick<QuoteLine, 'quantities' | 'qty_rule'>,
  option: Pick<QuoteOption, 'id' | 'party_size' | 'nights'>,
): number {
  const typed = line.quantities?.[option.id]
  if (typed !== undefined && typed !== null && Number.isFinite(Number(typed))) return Number(typed)
  return line.qty_rule ? ruleQty(line.qty_rule, option) : 0
}

export const isQtyTyped = (line: Pick<QuoteLine, 'quantities'>, optionId: string) =>
  line.quantities?.[optionId] !== undefined && line.quantities?.[optionId] !== null

/** Gross price so that, after the agency takes `pct` % of it, `net` is left. */
export function grossUp(net: number, pct: number): number {
  if (!(pct > 0) || pct >= 100) return net
  return round2(net / (1 - pct / 100))
}

export interface QuotePricingContext {
  /** null = direct client. */
  pricing: QuotePricing | null
  commissionPct: number
}

export interface OptionTotals {
  /** Σ qty × price of the lines that go through the agency. */
  agencyBase: number
  /** Σ of the other lines (extensions by default). */
  otherBase: number
  /** 'markup': what is added on top. 0 otherwise. */
  markup: number
  /** What the client (or the agency's client) is quoted. */
  total: number
  /** What the agency keeps out of `total` (markup and own grid alike). */
  agencyShare: number
  /** What BKC is left with. */
  bkcNet: number
  perPerson: number
}

export function optionTotals(
  lines: readonly QuoteLine[],
  option: QuoteOption,
  ctx: QuotePricingContext,
): OptionTotals {
  let agencyBase = 0
  let otherBase = 0
  for (const l of lines) {
    const amount = lineQty(l, option) * Number(l.unit_price)
    if (l.markup_applies) agencyBase += amount
    else otherBase += amount
  }
  agencyBase = round2(agencyBase)
  otherBase = round2(otherBase)
  const pct = ctx.pricing ? Number(ctx.commissionPct) || 0 : 0

  let markup = 0
  let agencyShare = 0
  if (ctx.pricing === 'markup' && pct > 0) {
    markup = round2(grossUp(agencyBase, pct) - agencyBase)
    agencyShare = markup
  } else if (ctx.pricing === 'own_grid' && pct > 0) {
    agencyShare = round2(agencyBase * pct / 100)
  }
  const total = round2(agencyBase + otherBase + markup)
  const bkcNet = round2(total - agencyShare)
  const perPerson = option.party_size > 0 ? round2(total / option.party_size) : total
  return { agencyBase, otherBase, markup, total, agencyShare, bkcNet, perPerson }
}

// ── Kruger tiers ─────────────────────────────────────────────────────────────

/** Does a tier label ("1 person", "2-3 persons", "4+ persons", "5+ persons")
 *  cover this party size? A label that says nothing about size covers everyone. */
export function tierCovers(label: string | null | undefined, partySize: number): boolean {
  if (!label) return true
  const range = label.match(/(\d+)\s*[-–]\s*(\d+)/)
  if (range) return partySize >= Number(range[1]) && partySize <= Number(range[2])
  const plus = label.match(/(\d+)\s*\+/)
  if (plus) return partySize >= Number(plus[1])
  const exact = label.match(/(\d+)/)
  if (exact) return partySize === Number(exact[1])
  return true
}

// ── Catalogue ────────────────────────────────────────────────────────────────

/** What "+ Add" offers: one entry = one line, price already in euros. */
export interface CatalogEntry {
  key: string
  group: string                 // heading in the picker
  section: QuoteSection
  label: string
  unit: string | null
  unit_price: number
  price_original: number | null
  currency_original: 'USD' | 'MZN' | null
  source_kind: string
  source_ref: string | null
  qty_rule: QuoteQtyRule | null
  markup_applies: boolean
  /** Kruger tiers: true when the tier fits the party size it was built for. */
  fits?: boolean
}

export interface CatalogInput {
  pricing: QuotePricing | null
  priceItems: readonly PriceItem[]
  priceTiers: readonly PriceTier[]
  accommodations: readonly Accommodation[]
  rooms: readonly Room[]
  roomRates: readonly RoomRate[]
  taxiPriceEur: number | null
  agencyItems: readonly AgencyRateItem[]       // the quote's agency only
  agencyName: string | null
  referencePrices: readonly TransferReferencePrice[]
  partnerHotels: readonly PartnerHotel[]
  usdPerEur: number
  eurMznRate: number
  partySize: number
}

const PRICE_SECTION: Record<string, QuoteSection> = {
  lesson: 'lessons', rental: 'rental', center_access: 'center', meal: 'food', activity: 'activity',
}
const AGENCY_SECTION: Record<string, QuoteSection> = {
  lesson: 'lessons', rental: 'rental', transfer: 'transfer', accommodation: 'accommodation',
}
const TIER_NAME: Record<string, string> = { lesson_private: 'Private', lesson_group: 'Group' }

function priceItemRule(p: PriceItem): QuoteQtyRule | null {
  if (p.category === 'center_access') return 'pax_nights'
  if (p.category === 'meal') return 'pax'
  if (p.category === 'activity' && /person/i.test(p.unit ?? '')) return 'pax'
  return null
}

export function buildCatalog(input: CatalogInput): CatalogEntry[] {
  const out: CatalogEntry[] = []
  const base = { price_original: null, currency_original: null, markup_applies: true } as const

  // The agency's own card first: for Fun & Fly it is THE price.
  if (input.pricing === 'own_grid') {
    for (const a of input.agencyItems.filter(i => i.is_active)) {
      out.push({
        ...base,
        key: `agency:${a.id}`,
        group: `${input.agencyName ?? 'Agency'} rate card`,
        section: AGENCY_SECTION[a.category] ?? 'other',
        label: a.label,
        unit: a.category === 'accommodation' ? '/ night' : null,
        unit_price: Number(a.price),
        source_kind: 'agency_rate',
        source_ref: a.id,
        qty_rule: a.category === 'accommodation' ? 'nights' : a.category === 'lesson' ? 'pax' : null,
      })
    }
  }

  if (input.taxiPriceEur !== null && input.taxiPriceEur > 0) {
    out.push({
      ...base,
      key: 'taxi:default', group: 'Transfers', section: 'transfer',
      label: 'Transfer Maputo ↔ Bilene', unit: '/ trip', unit_price: input.taxiPriceEur,
      source_kind: 'taxi', source_ref: null, qty_rule: 'two_way',
    })
  }

  // Accommodation: whole houses, then rooms, then bungalows — only what has a rate.
  const rate = (roomId: string) => input.roomRates.find(r => r.room_id === roomId)?.price_per_night
  const accs = [...input.accommodations]
    .filter(a => a.is_active && !a.external_billing)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  for (const a of accs) {
    const full = rate(`full_${a.id}`)
    if (a.type === 'house' && full) {
      out.push({
        ...base, key: `room:full_${a.id}`, group: 'Accommodation', section: 'accommodation',
        label: `${a.name} — whole house`, unit: '/ night', unit_price: Number(full),
        source_kind: 'room_rate', source_ref: `full_${a.id}`, qty_rule: 'nights',
      })
    }
    for (const r of input.rooms.filter(x => x.accommodation_id === a.id)) {
      const p = rate(r.id)
      if (!p || Number(p) <= 0) continue
      out.push({
        ...base, key: `room:${r.id}`, group: 'Accommodation', section: 'accommodation',
        label: a.type === 'house' ? `${a.name} — room ${r.name}` : a.name,
        unit: '/ night', unit_price: Number(p),
        source_kind: 'room_rate', source_ref: r.id, qty_rule: 'nights',
      })
    }
  }

  // Our public rates, in section order, then the volume tiers of lessons.
  const rank = (p: PriceItem) => QUOTE_SECTIONS.findIndex(s => s.key === (PRICE_SECTION[p.category] ?? 'other'))
  for (const p of [...input.priceItems].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))) {
    const section = PRICE_SECTION[p.category] ?? 'other'
    const label = p.category === 'rental' ? `Rental — ${p.name}` : p.category === 'lesson' ? `${p.name} lesson` : p.name
    out.push({
      ...base, key: `price:${p.id}`, group: QUOTE_SECTIONS.find(s => s.key === section)!.label,
      section, label, unit: p.unit?.replace(/^€/, '') || null, unit_price: Number(p.price),
      source_kind: 'price_item', source_ref: p.id, qty_rule: priceItemRule(p),
    })
  }
  for (const t of [...input.priceTiers].sort((a, b) => a.billable_type.localeCompare(b.billable_type) || a.min_hours - b.min_hours)) {
    out.push({
      ...base, key: `tier:${t.id}`, group: 'Lessons', section: 'lessons',
      label: `${TIER_NAME[t.billable_type] ?? t.billable_type} lesson — ${Number(t.min_hours)}h+ rate`,
      unit: '/ hour', unit_price: Number(t.price_per_hour),
      source_kind: 'price_tier', source_ref: t.id, qty_rule: null,
    })
  }

  // Extensions: sold at their own price, no agency share by default.
  const ext = { markup_applies: false, section: 'extension' as const }
  if (input.usdPerEur > 0) {
    for (const k of input.referencePrices
      .filter(r => r.page === 'kruger' && r.price_usd !== null && Number(r.price_usd) > 0)
      .sort((a, b) => a.row_order - b.row_order)) {
      const usd = Number(k.price_usd)
      out.push({
        ...ext, key: `kruger:${k.id}`, group: 'Kruger & Eswatini',
        label: [k.from_label, k.to_label].filter(Boolean).join(' — '),
        unit: '/ person', unit_price: round2(usd / input.usdPerEur),
        price_original: usd, currency_original: 'USD',
        source_kind: 'kruger', source_ref: k.id, qty_rule: 'pax',
        fits: tierCovers(k.to_label, input.partySize),
      })
    }
  }
  if (input.eurMznRate > 0) {
    for (const h of input.partnerHotels.filter(x => x.is_active && Number(x.default_room_rate_mzn) > 0)) {
      const mzn = Number(h.default_room_rate_mzn)
      out.push({
        ...ext, key: `hotel:${h.id}`, group: 'Maputo hotels',
        label: `${h.name} — room`, unit: '/ night', unit_price: round2(mzn / input.eurMznRate),
        price_original: mzn, currency_original: 'MZN',
        source_kind: 'partner_hotel', source_ref: h.id, qty_rule: null,
      })
    }
  }
  return out
}

/** The pricing a quote gets when an agency is picked (frozen on the quote). */
export function agencyPricing(agency: { quote_pricing?: QuotePricing; commission_percent: number } | null | undefined) {
  if (!agency) return { agency_pricing: null, agency_commission_pct: 0 }
  return {
    agency_pricing: (agency.quote_pricing ?? 'markup') as QuotePricing,
    agency_commission_pct: Number(agency.commission_percent) || 0,
  }
}

/** Lines in display order: by section, then by their own order. */
export function sortLines<T extends Pick<QuoteLine, 'section' | 'sort_order'>>(lines: readonly T[]): T[] {
  const rank = (s: QuoteSection) => QUOTE_SECTIONS.findIndex(x => x.key === s)
  return [...lines].sort((a, b) => rank(a.section) - rank(b.section) || a.sort_order - b.sort_order)
}

export const fmtEur = (n: number) =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })} €`

// ── Price list (for information, outside the total) ─────────────────────────
// gui (2026-12-09): the quote carries the price list — lessons, rental… — linked
// to the app's rates while it is a draft, frozen when it is sent (snapshot).

export const PRICE_LIST_CATEGORIES: { key: QuotePriceListCategory; label: string }[] = [
  { key: 'lessons',  label: 'Lessons' },
  { key: 'rental',   label: 'Rental' },
  { key: 'center',   label: 'Center access' },
  { key: 'food',     label: 'Food' },
  { key: 'activity', label: 'Activities' },
]

const PRICE_LIST_OF: Record<string, QuotePriceListCategory> = {
  lesson: 'lessons', rental: 'rental', center_access: 'center', meal: 'food', activity: 'activity',
}
const AGENCY_LIST_OF: Partial<Record<string, QuotePriceListCategory>> = { lesson: 'lessons', rental: 'rental' }

export interface PriceListInput {
  categories: readonly QuotePriceListCategory[]
  pricing: QuotePricing | null
  commissionPct: number
  priceItems: readonly PriceItem[]
  priceTiers: readonly PriceTier[]
  agencyItems: readonly AgencyRateItem[]   // the quote's agency only
}

/** The rows the client reads, in the chosen categories' order. Markup agency: every
 *  price grossed up like the lines. Own rate card: the card's rows for a category it
 *  covers, our public rates (as they are) for the others. */
export function buildPriceList(input: PriceListInput): QuotePriceListRow[] {
  const pct = input.pricing === 'markup' ? Number(input.commissionPct) || 0 : 0
  const price = (p: number) => grossUp(Number(p), pct)
  const out: QuotePriceListRow[] = []
  for (const { key } of PRICE_LIST_CATEGORIES) {
    if (!input.categories.includes(key)) continue
    const grid = input.pricing === 'own_grid'
      ? input.agencyItems.filter(a => a.is_active && AGENCY_LIST_OF[a.category] === key)
      : []
    if (grid.length > 0) {
      for (const a of [...grid].sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true }))) {
        out.push({ category: key, label: a.label, unit: null, price: Number(a.price) })
      }
      continue
    }
    const items = input.priceItems.filter(i => PRICE_LIST_OF[i.category] === key)
      .sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }))
    for (const p of items) {
      const unit = p.unit?.replace(/^€/, '') || null
      out.push({ category: key, label: p.name, unit, price: price(p.price) })
      if (key === 'lessons' && p.billable_type) {
        for (const t of input.priceTiers.filter(x => x.billable_type === p.billable_type).sort((a, b) => a.min_hours - b.min_hours)) {
          out.push({ category: key, label: `${p.name} — from ${Number(t.min_hours)}h`, unit: '/hour', price: price(t.price_per_hour) })
        }
      }
    }
  }
  return out
}

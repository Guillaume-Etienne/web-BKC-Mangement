// The quote as the client receives it (2026-12-10), after gui's old Word quote
// (`temp/2025 Quote Pauline.docx`, chez gui): a photo, the trip in one line, one
// card per option with its price and what it includes, "Your stay" (the text of
// each accommodation), what is not included, the price list, a warm closing.
//
// Pure: data in, HTML out — `printQuote` opens it. What the client must never
// see stays out: unit prices, the agency's share, BKC net, internal notes.
// Adékua (markup agency) gets its tagline + sign-off; F&F makes its own documents.
import type {
  Accommodation, Agency, Quote, QuoteLanguage, QuoteLine, QuoteOption, QuotePriceListCategory,
  QuotePriceListRow, Room, RoomRate,
} from '../types/database'
import { lineQty, optionTotals, sortLines } from './quotes'

type Dict = Record<string, string>
const T: Record<QuoteLanguage, Dict> = {
  fr: {
    title: 'Proposition de séjour kite', place: 'Bilene · Mozambique', quote: 'Devis',
    people: 'personne', peoples: 'personnes', night: 'nuit', nights: 'nuits',
    from: 'à partir du', to: 'au', arrival: 'Arrivée le',
    options: 'Nos propositions', option: 'Votre séjour en bref', total: 'Prix total', perPerson: 'soit par personne',
    includes: 'Le prix comprend', stay: 'Votre séjour', excludes: 'Le prix ne comprend pas',
    flights: 'Les vols et visas', meals: 'Les repas', personal: 'Les autres dépenses sur place',
    extras: 'Les cours et la location de matériel (voir les tarifs ci-dessous)',
    priceList: 'Les prix en option au centre de kitesurf',
    priceListIntro: 'Les tarifs de quelques activités du centre qui pourraient vous intéresser pendant votre séjour. Les prix sont dégressifs selon le nombre d’heures cumulées.',
    lessons: 'Cours', rental: 'Location de matériel', center: 'Accès au centre', food: 'Repas', activity: 'Activités',
    validUntil: 'Offre valable jusqu’au', closing: 'Au plaisir de vous recevoir dans notre petit paradis africain,',
    signoff: 'À très vite,\nL’équipe du Bilene Kite Center', ttc: 'TTC',
    hour: 'heure', day: 'jour', session: 'session', 'day per person': 'jour par personne', trip: 'trajet',
    fromHours: 'dès', print: 'Imprimer / PDF', close: 'Fermer',
  },
  en: {
    title: 'Kite trip proposal', place: 'Bilene · Mozambique', quote: 'Quote',
    people: 'person', peoples: 'people', night: 'night', nights: 'nights',
    from: 'from', to: 'to', arrival: 'Arrival on',
    options: 'Our proposals', option: 'Your trip at a glance', total: 'Total price', perPerson: 'per person',
    includes: 'The price includes', stay: 'Your stay', excludes: 'The price does not include',
    flights: 'Flights and visas', meals: 'Meals', personal: 'Other personal expenses',
    extras: 'Lessons and equipment rental (see the rates below)',
    priceList: 'Optional prices at the kite center',
    priceListIntro: 'The rates of a few of the center’s activities you may enjoy during your stay. Prices go down with the number of hours.',
    lessons: 'Lessons', rental: 'Equipment rental', center: 'Center access', food: 'Food', activity: 'Activities',
    validUntil: 'Offer valid until', closing: 'Looking forward to welcoming you to our little African paradise,',
    signoff: 'See you soon,\nThe Bilene Kite Center team', ttc: 'all taxes included',
    hour: 'hour', day: 'day', session: 'session', 'day per person': 'day per person', trip: 'trip',
    fromHours: 'from', print: 'Print / PDF', close: 'Close',
  },
  es: {
    title: 'Propuesta de viaje de kite', place: 'Bilene · Mozambique', quote: 'Presupuesto',
    people: 'persona', peoples: 'personas', night: 'noche', nights: 'noches',
    from: 'a partir del', to: 'al', arrival: 'Llegada el',
    options: 'Nuestras propuestas', option: 'Tu viaje de un vistazo', total: 'Precio total', perPerson: 'por persona',
    includes: 'El precio incluye', stay: 'Tu estancia', excludes: 'El precio no incluye',
    flights: 'Los vuelos y visados', meals: 'Las comidas', personal: 'Otros gastos personales',
    extras: 'Las clases y el alquiler de material (ver tarifas abajo)',
    priceList: 'Precios opcionales en el centro de kitesurf',
    priceListIntro: 'Las tarifas de algunas actividades del centro que te pueden interesar durante tu estancia. Los precios bajan según las horas acumuladas.',
    lessons: 'Clases', rental: 'Alquiler de material', center: 'Acceso al centro', food: 'Comidas', activity: 'Actividades',
    validUntil: 'Oferta válida hasta el', closing: 'Con ganas de recibirte en nuestro pequeño paraíso africano,',
    signoff: '¡Hasta pronto!\nEl equipo de Bilene Kite Center', ttc: 'IVA incluido',
    hour: 'hora', day: 'día', session: 'sesión', 'day per person': 'día por persona', trip: 'trayecto',
    fromHours: 'desde', print: 'Imprimir / PDF', close: 'Cerrar',
  },
}

export function quoteLang(q: Pick<Quote, 'language'>): QuoteLanguage {
  return q.language === 'fr' || q.language === 'es' ? q.language : 'en'
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const nl2br = (s: string) => esc(s).replace(/\r?\n/g, '<br>')

export function fmtMoney(n: number, lang: QuoteLanguage): string {
  const locale = lang === 'fr' ? 'fr-FR' : lang === 'es' ? 'es-ES' : 'en-GB'
  return `${n.toLocaleString(locale, { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })} €`
}

function fmtLongDate(iso: string, lang: QuoteLanguage): string {
  const [y, m, d] = iso.split('-').map(Number)
  const locale = lang === 'fr' ? 'fr-FR' : lang === 'es' ? 'es-ES' : 'en-GB'
  return new Date(y, m - 1, d).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

/** "/hour", "€/day per person", "/ trip" → in the quote's language. */
export function unitText(unit: string | null, lang: QuoteLanguage): string {
  if (!unit) return ''
  const key = unit.replace(/^€/, '').replace(/^\s*\/\s*/, '').trim()
  return `/ ${T[lang][key] ?? key}`
}

const COUNT_WORDS: Record<QuoteLanguage, Record<string, [string, string]>> = {
  fr: { night: ['nuit', 'nuits'], trip: ['trajet', 'trajets'], day: ['jour', 'jours'], hour: ['heure', 'heures'], session: ['session', 'sessions'], person: ['personne', 'personnes'] },
  en: { night: ['night', 'nights'], trip: ['trip', 'trips'], day: ['day', 'days'], hour: ['hour', 'hours'], session: ['session', 'sessions'], person: ['person', 'people'] },
  es: { night: ['noche', 'noches'], trip: ['trayecto', 'trayectos'], day: ['día', 'días'], hour: ['hora', 'horas'], session: ['sesión', 'sesiones'], person: ['persona', 'personas'] },
}

/** A line's quantity as the client reads it: "10 nuits", "2 trajets"; "× 4" when
 *  the unit is not a plain count (or there is none). Empty for 1 without unit. */
export function qtyText(qty: number, unit: string | null, lang: QuoteLanguage): string {
  const key = (unit ?? '').replace(/^€/, '').replace(/^\s*\/\s*/, '').trim()
  const words = COUNT_WORDS[lang][key]
  if (words) return `${qty} ${qty === 1 ? words[0] : words[1]}`
  return qty === 1 ? '' : `× ${qty}`
}

// The app's names (price items, catalogue lines) are in English. In a French or
// Spanish quote the known ones are translated, longest first, whole words only;
// anything else — a name gui changed, a line he typed — is left as it is.
const PHRASES: Record<Exclude<QuoteLanguage, 'en'>, [string, string][]> = {
  fr: [
    ['group (per student)', 'collectif (par élève)'], ['Wing lesson', 'Cours de wing'], ['Wing discovery', 'Découverte wing'],
    ['Full gear', 'Équipement complet'], ['Center access', 'Accès au centre'], ['BBQ evening', 'Soirée barbecue'],
    ['Boat trip', 'Sortie en bateau'], ['whole house', 'maison entière'], ['full day', 'journée'], ['half day', 'demi-journée'],
    ['Foilboard', 'Planche de foil'], ['Surfboard', 'Planche de surf'], ['Transfer', 'Transfert'],
    ['Private', 'Cours privé'], ['private', 'privé'], ['Group', 'Cours collectif'], ['Board', 'Planche'], ['room', 'chambre'],
  ],
  es: [
    ['group (per student)', 'grupal (por alumno)'], ['Wing lesson', 'Clase de wing'], ['Wing discovery', 'Descubrimiento wing'],
    ['Full gear', 'Equipo completo'], ['Center access', 'Acceso al centro'], ['BBQ evening', 'Noche de barbacoa'],
    ['Boat trip', 'Paseo en barco'], ['whole house', 'casa entera'], ['full day', 'día completo'], ['half day', 'medio día'],
    ['Foilboard', 'Tabla de foil'], ['Surfboard', 'Tabla de surf'], ['Supervision', 'Supervisión'], ['Transfer', 'Traslado'],
    ['Private', 'Clase privada'], ['private', 'privada'], ['Group', 'Clase grupal'], ['Board', 'Tabla'], ['room', 'habitación'],
  ],
}
const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function translateName(label: string, lang: QuoteLanguage): string {
  if (lang === 'en') return label
  let out = label
  for (const [en, tr] of PHRASES[lang]) {
    out = out.replace(new RegExp(`(?<![\\p{L}])${reEscape(en)}(?![\\p{L}])`, 'gu'), tr)
  }
  return out
}

/** "Private — from 4h" (built by buildPriceList) → "Cours privé — dès 4 h". */
export function priceRowLabel(label: string, lang: QuoteLanguage): string {
  return translateName(label, lang).replace(/— from (\d+(?:\.\d+)?)h$/, (_, h) => `— ${T[lang].fromHours} ${h} h`)
}

/** Which accommodation a quote line is about: a line taken from the rates
 *  (a room, or `full_<id>` for a whole house), or a free line linked by hand. */
export function lineAccommodationId(
  line: Pick<QuoteLine, 'source_kind' | 'source_ref'>,
  rooms: readonly Pick<Room, 'id' | 'accommodation_id'>[],
  roomRates: readonly Pick<RoomRate, 'id' | 'room_id'>[],
): string | null {
  if (!line.source_ref) return null
  if (line.source_kind === 'accommodation') return line.source_ref
  if (line.source_kind !== 'room_rate') return null
  if (line.source_ref.startsWith('full_')) return line.source_ref.slice(5)
  const rate = roomRates.find(r => r.id === line.source_ref)
  return rooms.find(r => r.id === rate?.room_id)?.accommodation_id ?? null
}

/** The text in the quote's language, else in any language there is. */
export function descriptionIn(acc: Pick<Accommodation, 'quote_description'>, lang: QuoteLanguage): string | null {
  const d = acc.quote_description ?? {}
  return [d[lang], d.en, d.fr, d.es].find(t => t && t.trim())?.trim() ?? null
}

export interface QuoteDocInput {
  quote: Quote
  options: QuoteOption[]
  lines: QuoteLine[]
  agency: Agency | null
  accommodations: Accommodation[]
  rooms: Room[]
  roomRates: RoomRate[]
  /** The price list as the quote shows it (frozen or current). */
  priceRows: QuotePriceListRow[]
  coverUrl: string | null
  secondUrl: string | null
  logoUrl: string
}

const CATEGORY_ORDER: QuotePriceListCategory[] = ['lessons', 'rental', 'center', 'food', 'activity']

export function buildQuoteHtml(input: QuoteDocInput): string {
  const { quote, agency } = input
  const lang = quoteLang(quote)
  const t = T[lang]
  const opts = [...input.options].sort((a, b) => a.sort_order - b.sort_order)
  const lines = sortLines(input.lines)
  const ctx = { pricing: quote.agency_pricing, commissionPct: Number(quote.agency_commission_pct) }
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

  // ── Options ──
  const cards = opts.map(o => {
    const tot = optionTotals(lines, o, ctx)
    const included = lines.filter(l => lineQty(l, o) > 0).map(l => {
      const q = qtyText(lineQty(l, o), l.unit, lang)
      return `<li>${esc(translateName(l.label, lang))}${q ?` <span class="qty">· ${q}</span>` : ''}</li>`
    }).join('')
    const dates = quote.arrival_date
      ? `<p class="dates">${t.from} ${fmtLongDate(quote.arrival_date, lang)} ${t.to} ${fmtLongDate(addDays(quote.arrival_date, o.nights), lang)}</p>`
      : ''
    return `<div class="card${o.is_chosen ? ' chosen' : ''}">
      <h3>${esc(o.label)}</h3>
      <p class="meta">${plural(o.party_size, t.people, t.peoples)} · ${plural(o.nights, t.night, t.nights)}</p>
      ${dates}
      <div class="price"><span class="lbl">${t.total}</span><span class="amt">${fmtMoney(tot.total, lang)}</span>
        <span class="ttc">${t.ttc}</span></div>
      ${o.party_size > 1 ? `<p class="pp">${t.perPerson} ${fmtMoney(tot.perPerson, lang)}</p>` : ''}
      <h4>${t.includes}</h4><ul>${included}</ul>
    </div>`
  }).join('')

  // ── Your stay: each accommodation the options use, once ──
  const accIds: string[] = []
  for (const l of lines) {
    if (l.section !== 'accommodation' || !opts.some(o => lineQty(l, o) > 0)) continue
    const id = lineAccommodationId(l, input.rooms, input.roomRates)
    if (id && !accIds.includes(id)) accIds.push(id)
  }
  const stays = accIds.map(id => input.accommodations.find(a => a.id === id))
    .filter((a): a is Accommodation => !!a)
    .map(a => ({ name: a.name, text: descriptionIn(a, lang) }))
    .filter((a): a is { name: string; text: string } => !!a.text)
  const staySection = stays.length ? `<section>
    <h2>${t.stay}</h2>
    ${stays.map(s => `<div class="stay">${stays.length > 1 ? `<h3>${esc(s.name)}</h3>` : ''}<p>${nl2br(s.text)}</p></div>`).join('')}
  </section>` : ''

  // ── Not included ──
  const hasFood = lines.some(l => l.section === 'food')
  const hasLessons = lines.some(l => l.section === 'lessons' || l.section === 'rental')
  const excluded = [t.flights, ...(hasFood ? [] : [t.meals]),
    ...(!hasLessons && input.priceRows.length ? [t.extras] : []), t.personal]

  // ── Price list ──
  const groups = CATEGORY_ORDER.map(c => ({ c, rows: input.priceRows.filter(r => r.category === c) })).filter(g => g.rows.length)
  const priceSection = groups.length ? `<section class="prices">
    <h2>${t.priceList}</h2>
    <div class="prices-head">
      <p>${t.priceListIntro}</p>
      ${input.secondUrl ? `<img class="side" src="${esc(input.secondUrl)}" alt="">` : ''}
    </div>
    <div class="groups">${groups.map(g => `<div class="group"><h3>${t[g.c]}</h3><table>${g.rows.map(r =>
      `<tr><td>${esc(priceRowLabel(r.label, lang))}</td><td class="num">${fmtMoney(r.price, lang)}<span class="unit"> ${esc(unitText(r.unit, lang))}</span></td></tr>`,
    ).join('')}</table></div>`).join('')}</div>
  </section>` : ''

  const tagline = agency?.quote_tagline?.trim()
  const signoff = agency?.quote_signoff?.trim() || t.signoff
  const sentOn = quote.sent_at ? quote.sent_at.slice(0, 10) : quote.created_at.slice(0, 10)
  const first = opts[0]
  const sameShape = opts.every(o => o.party_size === first?.party_size && o.nights === first?.nights)
  const summary = first && sameShape
    ? `${plural(first.party_size, t.people, t.peoples)} · ${plural(first.nights, t.night, t.nights)}${quote.arrival_date ? ` · ${t.arrival} ${fmtLongDate(quote.arrival_date, lang)}` : ''}`
    : quote.arrival_date ? `${t.arrival} ${fmtLongDate(quote.arrival_date, lang)}` : ''

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<title>${esc(`${t.quote} BKC Q-${quote.quote_number} — ${quote.title}`)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  @media print { .no-print { display: none !important; } body { padding: 0; } }
  * { box-sizing: border-box; }
  :root { --sea: #0e7490; --sea-light: #ecfeff; --kite: #ea580c; --ink: #1f2937; --muted: #6b7280; }
  body { font-family: 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; font-size: 10.5pt; color: var(--ink);
         margin: 0 auto; padding: 20px 28px; max-width: 210mm; line-height: 1.45; }
  .toolbar { background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; padding: 10px 16px; margin-bottom: 20px;
             display: flex; gap: 10px; align-items: center; }
  .toolbar span { flex: 1; font-size: 10pt; color: #0369a1; }
  .toolbar button { border: none; border-radius: 6px; padding: 8px 16px; font-size: 10pt; cursor: pointer; }
  .btn-print { background: #2563eb; color: #fff; font-weight: bold; }
  .btn-close { background: #e5e7eb; color: #374151; }
  header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  header img { height: 72px; }
  header .ref { text-align: right; font-size: 9pt; color: var(--muted); }
  .hero { position: relative; height: 82mm; border-radius: 10px; overflow: hidden; background: var(--sea);
          -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .hero img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .hero .overlay { position: absolute; inset: auto 0 0 0; padding: 18px 22px;
                   background: linear-gradient(transparent, rgba(0,0,0,.55)); color: #fff; }
  .hero h1 { margin: 0; font-size: 24pt; letter-spacing: .5px; font-weight: 700; }
  .hero .place { margin: 2px 0 0; font-size: 11pt; opacity: .95; text-transform: uppercase; letter-spacing: 2px; }
  .tagline { margin: 14px 0 0; padding: 10px 14px; border-left: 4px solid var(--kite); background: #fff7ed;
             font-size: 12pt; font-weight: 600; color: #9a3412; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .summary { margin: 12px 0 0; font-size: 11pt; color: var(--muted); }
  h2 { color: var(--sea); font-size: 13pt; text-transform: uppercase; letter-spacing: 1px; margin: 22px 0 8px;
       padding-bottom: 4px; border-bottom: 2px solid var(--sea-light); }
  section, .card, .group, .stay { break-inside: avoid; }
  .cards { display: grid; grid-template-columns: repeat(${Math.min(Math.max(opts.length, 1), 3)}, 1fr); gap: 12px; }
  .card { border: 1px solid #d1d5db; border-radius: 10px; padding: 14px; background: #fff; }
  .card.chosen { border: 2px solid var(--kite); }
  .card h3 { margin: 0; font-size: 13pt; color: var(--ink); }
  .card .meta, .card .dates { margin: 2px 0 0; font-size: 9.5pt; color: var(--muted); }
  .card .price { margin: 12px 0 0; padding: 10px; border-radius: 8px; background: var(--sea-light); text-align: center;
                 -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .card .price .lbl { display: block; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 1px; color: var(--sea); }
  .card .price .amt { display: block; font-size: 20pt; font-weight: 700; color: var(--sea); }
  .card .price .ttc { display: block; font-size: 8pt; color: var(--muted); }
  .card .pp { margin: 4px 0 0; text-align: center; font-size: 9.5pt; color: var(--muted); }
  .card h4 { margin: 12px 0 4px; font-size: 9pt; text-transform: uppercase; letter-spacing: 1px; color: var(--kite); }
  .card ul { margin: 0; padding-left: 16px; } .card li { margin: 2px 0; }
  .qty { color: var(--muted); font-size: 9pt; white-space: nowrap; }
  .stay h3 { margin: 10px 0 2px; font-size: 11pt; }
  .stay p { margin: 0 0 6px; }
  ul.plain { margin: 0; padding-left: 18px; }
  .prices-head { display: flex; gap: 14px; align-items: flex-start; }
  .prices-head p { flex: 1; margin: 0; }
  .prices-head img.side { width: 46mm; height: 32mm; object-fit: cover; border-radius: 8px; }
  .groups { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 22px; margin-top: 10px; }
  .group h3 { margin: 6px 0 4px; font-size: 10pt; color: var(--sea); }
  .group table { width: 100%; border-collapse: collapse; }
  .group td { padding: 3px 0; border-bottom: 1px solid #f1f5f9; font-size: 9.5pt; }
  .group td.num { text-align: right; white-space: nowrap; font-weight: 600; }
  .unit { color: var(--muted); font-weight: 400; font-size: 8.5pt; }
  .valid { margin-top: 16px; font-size: 9.5pt; color: var(--muted); }
  .closing { margin-top: 22px; }
  .closing p { margin: 0 0 6px; }
  .closing .sign { font-weight: 600; }
  footer { margin-top: 26px; padding-top: 8px; border-top: 1px solid #e5e7eb; font-size: 8.5pt; color: var(--muted); text-align: center; }
</style>
</head>
<body>
  <div class="no-print toolbar">
    <span>📄 ${esc(`${t.quote} Q-${quote.quote_number} — ${quote.title}`)}</span>
    <button class="btn-print" onclick="window.print()">🖨️ ${t.print}</button>
    <button class="btn-close" onclick="window.close()">✕ ${t.close}</button>
  </div>

  <header>
    <img src="${esc(input.logoUrl)}" alt="Bilene Kite Center" onerror="this.style.display='none'">
    <div class="ref">${t.quote} Q-${quote.quote_number}<br>${fmtLongDate(sentOn, lang)}</div>
  </header>

  <div class="hero">
    ${input.coverUrl ? `<img src="${esc(input.coverUrl)}" alt="">` : ''}
    <div class="overlay"><h1>${t.title}</h1><p class="place">${t.place}</p></div>
  </div>
  ${tagline ? `<p class="tagline">${esc(tagline)}</p>` : ''}
  ${summary ? `<p class="summary">${summary}</p>` : ''}

  <section>
    <h2>${opts.length > 1 ? t.options : t.option}</h2>
    <div class="cards">${cards}</div>
  </section>

  ${staySection}

  <section>
    <h2>${t.excludes}</h2>
    <ul class="plain">${excluded.map(x => `<li>${x}</li>`).join('')}</ul>
  </section>

  ${priceSection}

  ${quote.valid_until ? `<p class="valid">${t.validUntil} ${fmtLongDate(quote.valid_until, lang)}.</p>` : ''}

  <div class="closing">
    <p>${t.closing}</p>
    <p class="sign">${nl2br(signoff)}</p>
  </div>

  <footer>Bilene Kite Center · Bilene, Mozambique · bilenekite.com</footer>
</body>
</html>`
}

// Requests → Quotes (devis), step 1 (2026-12-09): the list, and one quote at a
// time in the spreadsheet-like editor. The client-facing page is step 2; turning
// an accepted option into a booking is step 3 (BACKLOG § Quotes).
import { useMemo, useState } from 'react'
import { useTable } from '../../hooks/useSupabase'
import { useQuotes, useQuoteLines, useQuoteOptions } from '../../hooks/useQuotes'
import { useAgencies, useAgencyRateItems } from '../../hooks/useAgencies'
import { usePriceTiers } from '../../hooks/usePriceTiers'
import { useAccommodations, useRooms } from '../../hooks/useAccommodations'
import { usePartnerHotels } from '../../hooks/useActivities'
import { notifyError, notifyInfo } from '../../lib/notify'
import { useBookingRooms, useBookings } from '../../hooks/useBookings'
import { useClients } from '../../hooks/useClients'
import { findExistingClient } from '../../utils/clientIdentity'
import { splitName } from '../../utils/names'
import { busyRoomIds, quoteBookingPlan, type QuoteBookingStart } from '../../utils/quoteToBooking'
import { addDaysISO, fmtDate, toISODate } from '../../utils/dates'
import { FALLBACK_TAXI_PRICING } from '../../utils/taxiPricing'
import { QUOTE_STATUS_STYLE, buildCatalog, buildPriceList, fmtEur, optionTotals } from '../../utils/quotes'
import type {
  Enquiry, PriceItem, Quote, QuotePriceListRow, SharedLink, QuotePriceListCategory, RoomRate, TaxiPricingDefaults, TransferReferencePrice,
} from '../../types/database'
import QuoteEditor from './QuoteEditor'
import { useQuotePhotos } from '../../lib/quotePhotos'
import { printQuote, withPhotos } from '../../utils/printQuote'
import { buildQuoteDoc } from '../../utils/quoteDocument'
import { createQuote, publishQuote, quoteLinkOf } from './quoteActions'

const fieldCls = 'px-2 py-1.5 border rounded text-sm bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200'

/** `initialOpenId`: a quote to open straight away (from an enquiry's "New quote");
 *  the parent remounts this tab with a new key to open another one. */
export default function QuotesTab({ initialOpenId = null, onStartBooking, onOpenBooking }: {
  initialOpenId?: string | null
  /** Step 3: App takes the prefill to the booking wizard. */
  onStartBooking?: (start: QuoteBookingStart) => void
  onOpenBooking?: (bookingId: string) => void
}) {
  const quotesQ = useQuotes()
  const optionsQ = useQuoteOptions()
  const linesQ = useQuoteLines()
  const { data: agencies } = useAgencies()
  const { data: agencyItems } = useAgencyRateItems()
  const { data: enquiries } = useTable<Enquiry>('enquiries')
  const { data: priceItems } = useTable<PriceItem>('price_items')
  const { data: priceTiers } = usePriceTiers()
  const { data: accommodations } = useAccommodations()
  const { data: rooms } = useRooms()
  const { data: roomRates } = useTable<RoomRate>('room_rates')
  const { data: taxiDefaults } = useTable<TaxiPricingDefaults>('taxi_pricing_defaults', { order: 'updated_at', ascending: false })
  const { data: referencePrices } = useTable<TransferReferencePrice>('transfer_reference_prices')
  const { data: partnerHotels } = usePartnerHotels()
  const { photos } = useQuotePhotos()
  const { data: sharedLinks, refresh: refreshLinks } = useTable<SharedLink>('shared_links')
  const { data: bookings } = useBookings()
  const { data: bookingRooms } = useBookingRooms()
  const { data: clients } = useClients()

  const [openId, setOpenIdState] = useState<string | null>(initialOpenId)
  // The list and the editor are different screens: each starts at the top.
  const setOpenId = (id: string | null) => { setOpenIdState(id); window.scrollTo({ top: 0 }) }
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newEnquiry, setNewEnquiry] = useState('')

  const refresh = () => { quotesQ.refresh(); optionsQ.refresh(); linesQ.refresh() }
  const quotes = quotesQ.data
  const open = quotes.find(q => q.id === openId) ?? null
  const optionsOf = (id: string) => optionsQ.data.filter(o => o.quote_id === id)
  const linesOf = (id: string) => linesQ.data.filter(l => l.quote_id === id)

  const openPartySize = open
    ? (optionsQ.data.filter(o => o.quote_id === open.id).sort((a, b) => a.sort_order - b.sort_order)[0]?.party_size ?? 2)
    : 2
  const openAgencyId = open?.agency_id ?? null
  const openPricing = open?.agency_pricing ?? null
  const catalog = (() => {
    const agency = agencies.find(a => a.id === openAgencyId) ?? null
    const taxi = taxiDefaults[0] ?? FALLBACK_TAXI_PRICING
    return buildCatalog({
      pricing: openPricing,
      priceItems, priceTiers, accommodations, rooms, roomRates,
      taxiPriceEur: taxiDefaults[0]?.default_price_eur ?? null,
      agencyItems: agency ? agencyItems.filter(i => i.agency_id === agency.id) : [],
      agencyName: agency?.name ?? null,
      referencePrices, partnerHotels,
      usdPerEur: Number(taxi.usd_per_eur ?? 0),
      eurMznRate: Number(taxi.eur_mzn_rate),
      partySize: openPartySize,
    })
  })()

  const priceListFor = (categories: readonly QuotePriceListCategory[]) => buildPriceList({
    categories,
    pricing: openPricing,
    commissionPct: Number(open?.agency_commission_pct ?? 0),
    priceItems, priceTiers,
    agencyItems: agencyItems.filter(i => i.agency_id === openAgencyId),
  })

  const openEnquiries = useMemo(() => enquiries
    .filter(e => e.status !== 'won' && e.status !== 'lost')
    .sort((a, b) => b.created_at.localeCompare(a.created_at)), [enquiries])

  const create = async () => {
    const enquiry = enquiries.find(e => e.id === newEnquiry) ?? null
    const title = newTitle.trim() || enquiry?.name || ''
    if (!title) { notifyError('Give the quote a name (or pick an enquiry).'); return }
    const r = await createQuote(title, enquiry)
    if ('error' in r) { notifyError('Error: ' + r.error); refresh(); return }
    setCreating(false); setNewTitle(''); setNewEnquiry('')
    refresh()
    setOpenId(r.id)
  }

  // Everything the client document is built from, for one state of a quote.
  const docBase = (q: Quote, priceRows: QuotePriceListRow[]) => ({
    quote: q, options: optionsOf(q.id), lines: linesOf(q.id),
    agency: agencies.find(a => a.id === q.agency_id) ?? null,
    accommodations, rooms, roomRates, priceRows,
  })

  // Step 3: everything the wizard needs, decided here (gui 10/12: accommodation
  // and transfers at the quoted prices; lessons/rentals stay day by day).
  const startBooking = (q: Quote, optionId: string) => {
    const option = optionsOf(q.id).find(o => o.id === optionId)
    if (!option || !onStartBooking) return
    const enquiry = enquiries.find(e => e.id === q.enquiry_id) ?? null
    const checkOut = q.arrival_date ? addDaysISO(q.arrival_date, option.nights) : null
    const plan = quoteBookingPlan({
      quote: q, option, lines: linesOf(q.id), rooms, accommodations,
      busyRoomIds: busyRoomIds(bookings, bookingRooms, q.arrival_date, checkOut),
    })
    const match = findExistingClient(clients, { linkedClientId: enquiry?.client_id ?? q.client_id, email: enquiry?.email ?? null })
    const { first, last } = splitName(enquiry?.name ?? q.title)
    const notes = [
      !plan.checkIn && 'the quote has no arrival date — set the dates in the wizard',
      plan.leftOut.length > 0 && `not placed automatically: ${plan.leftOut.join(', ')}`,
    ].filter(Boolean)
    if (notes.length) notifyInfo(`Booking from Q-${q.quote_number}: ${notes.join('; ')}.`)
    onStartBooking({
      quoteId: q.id, quoteNumber: q.quote_number, optionId, enquiryId: enquiry?.id ?? null, plan,
      clientId: match?.client.id ?? null,
      newClient: { first, last, email: enquiry?.email ?? '', phone: enquiry?.phone ?? '' },
      sourceId: enquiry?.source_id ?? null,
    })
  }

  if (open) {
    return (
      <QuoteEditor quote={open} options={optionsOf(open.id)} lines={linesOf(open.id)}
        agencies={agencies} enquiries={enquiries} catalog={catalog} priceListFor={priceListFor}
        accommodations={accommodations} photos={photos}
        onPdf={priceRows => printQuote(docBase(open, priceRows), photos)}
        docFor={(q, priceRows) => buildQuoteDoc(withPhotos(docBase(q, priceRows), photos))}
        shareLink={quoteLinkOf(sharedLinks, open.id)}
        onBook={onStartBooking ? optionId => startBooking(open, optionId) : undefined}
        bookingNumber={bookings.find(b => b.id === open.booking_id)?.booking_number ?? null}
        onOpenBooking={onOpenBooking}
        onPublish={async (q, priceRows) => {
          const r = await publishQuote({
            quote: q, priceRows,
            docFor: qq => buildQuoteDoc(withPhotos(docBase(qq, priceRows), photos)),
            link: quoteLinkOf(sharedLinks, q.id),
            enquiry: enquiries.find(e => e.id === q.enquiry_id) ?? null,
          })
          refresh(); refreshLinks()
          return r
        }}
        onBack={() => setOpenId(null)} refresh={refresh} />
    )
  }

  const summary = (q: Quote) => {
    const opts = optionsOf(q.id).sort((a, b) => a.sort_order - b.sort_order)
    const shown = opts.find(o => o.is_chosen) ?? opts[0]
    if (!shown) return null
    const t = optionTotals(linesOf(q.id), shown, { pricing: q.agency_pricing, commissionPct: Number(q.agency_commission_pct) })
    return { opts, shown, t }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Options side by side, prices from the app's current rates (frozen on each line, always editable).
        </p>
        {!creating && (
          <button onClick={() => setCreating(true)}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-semibold text-sm">+ New quote</button>
        )}
      </div>

      {creating && (
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4 flex flex-wrap items-end gap-3 text-xs text-gray-600 dark:text-gray-400">
          <label className="block">
            <span className="block mb-1">From an enquiry (optional)</span>
            <select value={newEnquiry} onChange={e => setNewEnquiry(e.target.value)} className={`${fieldCls} max-w-[18rem]`}>
              <option value="">—</option>
              {openEnquiries.map(e => (
                <option key={e.id} value={e.id}>{e.name}{e.arrival_month ? ` · ${e.arrival_month}` : ''}{e.party_size ? ` · ${e.party_size} pax` : ''}</option>
              ))}
            </select>
          </label>
          <label className="block flex-1 min-w-[12rem]">
            <span className="block mb-1">Name</span>
            <input value={newTitle} onChange={e => setNewTitle(e.target.value)} autoFocus
              placeholder={enquiries.find(e => e.id === newEnquiry)?.name ?? 'e.g. Paul — S9, 4 pax'}
              onKeyDown={e => { if (e.key === 'Enter') create() }}
              className={`${fieldCls} w-full`} />
          </label>
          <button onClick={() => setCreating(false)}
            className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-lg font-medium text-sm">Cancel</button>
          <button onClick={create} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium text-sm">Create</button>
        </div>
      )}

      {quotesQ.loading && quotes.length === 0 ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : quotes.length === 0 ? (
        <p className="text-sm text-gray-400 italic">No quote yet.</p>
      ) : (
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow divide-y divide-gray-100 dark:divide-gray-800">
          {quotes.map(q => {
            const s = summary(q)
            const agency = agencies.find(a => a.id === q.agency_id)
            return (
              <button key={q.id} onClick={() => setOpenId(q.id)}
                className="w-full flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800/50">
                <span className="font-mono text-xs text-gray-400 w-12">Q-{q.quote_number}</span>
                <span className="flex-1 min-w-[10rem] font-medium text-gray-900 dark:text-gray-100">
                  {q.title}
                  {agency && <span className="ml-2 text-xs font-normal text-gray-500">via {agency.name}</span>}
                </span>
                {s && (
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {s.opts.length > 1 ? `${s.opts.length} options · ` : ''}{s.shown.party_size} pax · {s.shown.nights} nights
                  </span>
                )}
                <span className="tabular-nums font-semibold text-gray-900 dark:text-gray-100 w-28 text-right">
                  {s ? fmtEur(s.t.total) : '—'}
                </span>
                <span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${QUOTE_STATUS_STYLE[q.status]}`}>{q.status}</span>
                <span className="text-xs text-gray-400 w-24 text-right">{fmtDate(toISODate(new Date(q.created_at)))}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

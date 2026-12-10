// One quote, laid out like gui's spreadsheets: lines down, options across, each
// cell qty → amount, then the subtotal, the agency's share, extensions, the total
// and the price per person. Every field saves on blur (Enter too).
import { useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { notifyError, notifyInfo } from '../../lib/notify'
import { askConfirm } from '../../lib/confirm'
import type {
  Accommodation, Agency, Enquiry, SharedLink, Quote, QuoteLine, QuoteOption, QuotePriceListCategory, QuotePriceListRow, QuoteStatus,
} from '../../types/database'
import {
  PRICE_LIST_CATEGORIES, QUOTE_SECTIONS, QUOTE_STATUS_STYLE, QTY_RULE_LABEL, agencyPricing, fmtEur, isQtyTyped, lineQty, optionTotals,
  sortLines, type CatalogEntry,
} from '../../utils/quotes'
import QuoteCatalogPicker from './QuoteCatalogPicker'
import { fmtDate, toISODate } from '../../utils/dates'
import { canonicalJson, type QuoteDoc } from '../../utils/quoteDocument'
import { quoteShareUrl } from './quoteActions'
import { acceptedOption } from '../../utils/quoteToBooking'

type WriteResult = PromiseLike<{ error: { message: string } | null }>

const cellInput = 'min-w-0 px-1.5 py-1 border border-transparent hover:border-gray-300 dark:hover:border-gray-700 focus:border-blue-500 rounded bg-transparent text-sm focus:outline-none focus:bg-white dark:focus:bg-gray-950'
const fieldCls = 'px-2 py-1.5 border rounded text-sm bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200'

/** An input that keeps its own draft while focused and saves on blur / Enter.
 *  Esc puts the saved value back. Server refreshes never overwrite a field being typed in. */
function CommitInput({ value, onCommit, type = 'text', className, placeholder, label, step, multiline }: {
  value: string
  onCommit: (v: string) => void
  type?: 'text' | 'number' | 'date'
  className?: string
  placeholder?: string
  label: string
  step?: string
  multiline?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancelled = useRef(false)
  const common = {
    value: draft ?? value,
    placeholder,
    'aria-label': label,
    className,
    onFocus: () => { cancelled.current = false; setDraft(value) },
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: () => {
      if (!cancelled.current && draft !== null && draft !== value) onCommit(draft)
      setDraft(null)
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !multiline) e.currentTarget.blur()
      if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur() }
    },
  }
  return multiline
    ? <textarea rows={2} {...common} />
    : <input type={type} step={step} {...common} />
}

interface Props {
  quote: Quote
  options: QuoteOption[]
  lines: QuoteLine[]
  agencies: Agency[]
  enquiries: Enquiry[]
  /** Built for this quote's agency and party size. */
  catalog: CatalogEntry[]
  /** The price list at the app's current rates, priced for this quote's agency. */
  priceListFor: (categories: readonly QuotePriceListCategory[]) => QuotePriceListRow[]
  accommodations: Accommodation[]
  /** Photo paths (bucket quote-photos), first = default cover. */
  photos: string[]
  /** Opens the client document, ready to save as PDF. */
  onPdf: (priceRows: QuotePriceListRow[]) => void
  /** The client document for a state of this quote (what the link would show). */
  docFor: (quote: Quote, priceRows: QuotePriceListRow[]) => QuoteDoc
  /** The quote's active client link, if it has one. */
  shareLink: SharedLink | null
  /** Publishes the client page (creates the link the first time). */
  onPublish: (quote: Quote, priceRows: QuotePriceListRow[]) => Promise<{ token: string; first: boolean } | { error: string }>
  /** Step 3: opens the booking wizard prefilled from the accepted option. Absent = no booking block. */
  onBook?: (optionId: string) => void
  /** The booking this quote became, when there is one (its number, to show). */
  bookingNumber?: number | null
  onOpenBooking?: (bookingId: string) => void
  onBack: () => void
  refresh: () => void
}

export default function QuoteEditor({ quote, options, lines, agencies, enquiries, catalog, priceListFor, accommodations, photos, onPdf, docFor, shareLink, onPublish, onBook, bookingNumber, onOpenBooking, onBack, refresh }: Props) {
  const [publishing, setPublishing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [picking, setPicking] = useState(false)
  // Quantities typed one after another on the same line, before the refresh of the
  // first lands, must not overwrite each other: the latest map is kept here.
  const latestQty = useRef<Record<string, Record<string, number>>>({})

  const agency = agencies.find(a => a.id === quote.agency_id) ?? null
  const ctx = { pricing: quote.agency_pricing, commissionPct: Number(quote.agency_commission_pct) }
  const sorted = sortLines(lines)
  const opts = [...options].sort((a, b) => a.sort_order - b.sort_order)
  const totals = opts.map(o => optionTotals(lines, o, ctx))
  const hasExtensions = totals.some(t => t.otherBase !== 0)

  const write = async (p: WriteResult) => {
    const { error } = await p
    if (error) { notifyError('Error: ' + error.message); return false }
    refresh()
    return true
  }
  const updateQuote = (fields: Partial<Quote>) =>
    write(supabase.from('quotes').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', quote.id))
  const updateLine = (id: string, fields: Partial<QuoteLine>) =>
    write(supabase.from('quote_lines').update(fields).eq('id', id))
  const updateOption = (id: string, fields: Partial<QuoteOption>) =>
    write(supabase.from('quote_options').update(fields).eq('id', id))

  // ── Header ────────────────────────────────────────────────────────────────
  const changeAgency = async (agencyId: string) => {
    const next = agencies.find(a => a.id === agencyId) ?? null
    if (!await updateQuote({ agency_id: next?.id ?? null, ...agencyPricing(next) })) return
    if (lines.length > 0) {
      notifyInfo(next?.quote_pricing === 'own_grid'
        ? `The lines keep their price: add ${next.name}'s rate card lines from “+ Add line”, and remove the others.`
        : 'The lines keep their price; only the agency share changes.')
    }
  }
  // The price list follows the app while the quote is a draft and is frozen when it
  // is sent: a quote already in the client's hands never changes under their eyes.
  const listCategories = quote.price_list ?? []
  const frozenList = quote.price_list_snapshot ?? null
  const snapshotOf = (cats: readonly QuotePriceListCategory[]) => (cats.length ? priceListFor(cats) : null)
  const changeStatus = (status: QuoteStatus) => updateQuote({
    status,
    ...(status === 'sent' && !quote.sent_at ? { sent_at: new Date().toISOString() } : {}),
    ...(status === 'sent' ? { price_list_snapshot: snapshotOf(listCategories) } : {}),
    ...(status === 'draft' ? { price_list_snapshot: null } : {}),
  })
  const toggleListCategory = (key: QuotePriceListCategory) => {
    const next = listCategories.includes(key) ? listCategories.filter(c => c !== key) : [...listCategories, key]
    // Frozen: the new list is taken at today's rates (said in the note under it).
    updateQuote({ price_list: next, ...(frozenList ? { price_list_snapshot: snapshotOf(next) } : {}) })
  }
  const priceRows = frozenList ?? priceListFor(listCategories)
  // ── Client page ──
  const published = quote.client_snapshot != null
  const shareUrl = shareLink ? quoteShareUrl(shareLink.token) : null
  const outOfDate = published && canonicalJson(docFor(quote, priceRows)) !== canonicalJson(quote.client_snapshot)
  const copyUrl = (url: string) => {
    void navigator.clipboard.writeText(url)
    setCopied(true); setTimeout(() => setCopied(false), 1500)
  }
  const publish = async () => {
    setPublishing(true)
    const r = await onPublish(quote, priceRows)
    setPublishing(false)
    if ('error' in r) { notifyError('Error: ' + r.error); return }
    copyUrl(quoteShareUrl(r.token))
    notifyInfo(r.first
      ? 'Client page published — link copied. The enquiry is now “Their turn”, with a note.'
      : 'Client page updated — same link, copied.')
  }
  const deleteQuote = async () => {
    if (!await askConfirm(`Delete quote Q-${quote.quote_number} “${quote.title}” and all its lines?`)) return
    if (await write(supabase.from('quotes').delete().eq('id', quote.id))) onBack()
  }

  // ── Options ───────────────────────────────────────────────────────────────
  const addOption = async () => {
    const last = opts[opts.length - 1]
    const { data, error } = await supabase.from('quote_options').insert([{
      quote_id: quote.id,
      sort_order: (last?.sort_order ?? -1) + 1,
      label: `Option ${String.fromCharCode(65 + opts.length)}`,
      party_size: last?.party_size ?? 2,
      nights: last?.nights ?? 7,
    }]).select().single()
    if (error || !data) { notifyError('Error: ' + (error?.message ?? 'no option created')); return }
    // The new column starts as a copy of the last one: quantities typed there are copied too.
    if (last) {
      const copies = lines.filter(l => isQtyTyped(l, last.id))
      const failed: string[] = []
      for (const l of copies) {
        const map = { ...(latestQty.current[l.id] ?? l.quantities), [data.id]: lineQty(l, last) }
        latestQty.current[l.id] = map
        const { error: e } = await supabase.from('quote_lines').update({ quantities: map }).eq('id', l.id)
        if (e) failed.push(l.label)
      }
      if (failed.length) notifyError(`Quantities not copied for: ${failed.join(', ')}`)
    }
    refresh()
  }
  const deleteOption = async (o: QuoteOption) => {
    if (opts.length <= 1) { notifyInfo('A quote keeps at least one option.'); return }
    if (!await askConfirm(`Delete “${o.label}”?`)) return
    write(supabase.from('quote_options').delete().eq('id', o.id))
  }

  // ── Lines ─────────────────────────────────────────────────────────────────
  const addLine = async (e: CatalogEntry | null): Promise<boolean> => {
    const section = e?.section ?? 'other'
    const maxOrder = Math.max(-1, ...lines.filter(l => l.section === section).map(l => l.sort_order))
    const row = e
      ? {
          section, label: e.label, unit: e.unit, unit_price: e.unit_price,
          price_original: e.price_original, currency_original: e.currency_original,
          source_kind: e.source_kind, source_ref: e.source_ref, qty_rule: e.qty_rule,
          markup_applies: e.markup_applies,
        }
      : { section, label: 'New line', unit_price: 0 }
    return write(supabase.from('quote_lines').insert([{ ...row, quote_id: quote.id, sort_order: maxOrder + 1 }]))
  }
  const setQty = (l: QuoteLine, optionId: string, raw: string) => {
    const map = { ...(latestQty.current[l.id] ?? l.quantities) }
    if (raw.trim() === '') delete map[optionId]          // back to the rule
    else {
      const v = parseFloat(raw.replace(',', '.'))
      if (!Number.isFinite(v) || v < 0) { notifyError('Quantity: a number, 0 or more.'); return }
      map[optionId] = v
    }
    latestQty.current[l.id] = map
    updateLine(l.id, { quantities: map }).then(ok => { if (!ok) delete latestQty.current[l.id] })
  }
  const setPrice = (l: QuoteLine, raw: string) => {
    const v = parseFloat(raw.replace(',', '.'))
    if (!Number.isFinite(v)) { notifyError('Price: a number.'); return }
    // A price typed by hand is no longer the USD / MZN figure it came from.
    updateLine(l.id, { unit_price: v, price_original: null, currency_original: null })
  }
  const deleteLine = async (l: QuoteLine) => {
    if (!await askConfirm(`Remove “${l.label}”?`)) return
    write(supabase.from('quote_lines').delete().eq('id', l.id))
  }

  const linkable = enquiries
    .filter(e => e.id === quote.enquiry_id || (e.status !== 'won' && e.status !== 'lost'))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const colSpan = 2 + opts.length + 1
  const agencyLabel = agency?.name ?? 'Agency'

  return (
    <div className="space-y-4">
      {/* ── Header ── */}
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={onBack} className="text-sm text-blue-600 dark:text-blue-400 hover:underline">← All quotes</button>
          <span className="text-sm font-mono text-gray-500">Q-{quote.quote_number}</span>
          <CommitInput label="Quote title" value={quote.title} onCommit={v => v.trim() && updateQuote({ title: v.trim() })}
            className={`${fieldCls} flex-1 min-w-[12rem] font-semibold text-base`} />
          <select value={quote.status} onChange={e => changeStatus(e.target.value as QuoteStatus)} aria-label="Status"
            className={`px-2 py-1.5 rounded text-sm font-medium border-0 ${QUOTE_STATUS_STYLE[quote.status]}`}>
            <option value="draft">Draft</option>
            <option value="sent">Sent</option>
            <option value="accepted">Accepted</option>
            <option value="declined">Declined</option>
          </select>
          <button onClick={() => onPdf(priceRows)} title="The quote as the client receives it — print or save as PDF"
            className="px-3 py-1.5 rounded bg-blue-600 text-white text-sm font-medium hover:bg-blue-700">📄 PDF</button>
          <button onClick={deleteQuote} aria-label="Delete quote" className="p-1 text-gray-400 hover:text-red-600">🗑️</button>
        </div>
        <div className="flex flex-wrap items-end gap-3 text-xs text-gray-600 dark:text-gray-400">
          <label className="block">
            <span className="block mb-1">Sold through</span>
            <select value={quote.agency_id ?? ''} onChange={e => changeAgency(e.target.value)} className={fieldCls}>
              <option value="">Direct client</option>
              {agencies.filter(a => a.is_active || a.id === quote.agency_id).map(a => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
          {quote.agency_pricing && (
            <span className="pb-2 text-gray-500">
              {quote.agency_pricing === 'own_grid'
                ? `${agencyLabel}'s rate card · they keep ${quote.agency_commission_pct} %`
                : `our prices + ${quote.agency_commission_pct} % for ${agencyLabel} (net kept)`}
            </span>
          )}
          <label className="block">
            <span className="block mb-1">Arrival</span>
            <CommitInput type="date" label="Arrival" value={quote.arrival_date ?? ''} className={fieldCls}
              onCommit={v => updateQuote({ arrival_date: v || null })} />
          </label>
          <label className="block">
            <span className="block mb-1">Valid until</span>
            <CommitInput type="date" label="Valid until" value={quote.valid_until ?? ''} className={fieldCls}
              onCommit={v => updateQuote({ valid_until: v || null })} />
          </label>
          <label className="block">
            <span className="block mb-1">Language</span>
            <select value={quote.language} onChange={e => updateQuote({ language: e.target.value })} className={fieldCls}>
              <option value="en">English</option>
              <option value="fr">Français</option>
              <option value="es">Español</option>
            </select>
          </label>
          {photos.length > 0 && (
            <label className="block">
              <span className="block mb-1">Cover photo</span>
              <select value={quote.cover_photo && photos.includes(quote.cover_photo) ? quote.cover_photo : ''}
                onChange={e => updateQuote({ cover_photo: e.target.value || null })} className={`${fieldCls} max-w-[12rem]`}>
                <option value="">Default ({photos[0]})</option>
                {photos.slice(1).map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
          )}
          <label className="block">
            <span className="block mb-1">Enquiry</span>
            <select value={quote.enquiry_id ?? ''} onChange={e => updateQuote({ enquiry_id: e.target.value || null })} className={`${fieldCls} max-w-[16rem]`}>
              <option value="">—</option>
              {linkable.map(e => (
                <option key={e.id} value={e.id}>{e.name}{e.arrival_month ? ` · ${e.arrival_month}` : ''}{e.party_size ? ` · ${e.party_size} pax` : ''}</option>
              ))}
            </select>
          </label>
        </div>
        <div className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${outOfDate ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300' : 'bg-gray-50 dark:bg-gray-800/50 text-gray-600 dark:text-gray-400'}`}>
          <span className="font-medium">🔗 Client page</span>
          {!published || !shareUrl ? (
            <>
              <span className="text-xs">{published ? 'published, but its link is gone' : 'not sent yet — the PDF is the same document'}</span>
              <button onClick={publish} disabled={publishing}
                className="ml-auto px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-50">
                {publishing ? 'Publishing…' : '📤 Send to client'}
              </button>
            </>
          ) : (
            <>
              <span className="text-xs">
                {outOfDate ? '⚠ the quote changed since it was published — the client still sees the old version'
                  : `up to date · published ${quote.client_snapshot_at ? fmtDate(toISODate(new Date(quote.client_snapshot_at))) : ''}`}
              </span>
              <span className="ml-auto flex flex-wrap gap-2">
                {outOfDate && (
                  <button onClick={publish} disabled={publishing}
                    className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-sm font-medium disabled:opacity-50">
                    {publishing ? 'Updating…' : '↻ Update client page'}
                  </button>
                )}
                <button onClick={() => copyUrl(shareUrl)} className="px-3 py-1.5 rounded bg-white dark:bg-gray-900 border text-sm">
                  {copied ? '✅ Copied' : '📋 Copy link'}
                </button>
                <a href={shareUrl} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded bg-white dark:bg-gray-900 border text-sm">↗ Open</a>
              </span>
            </>
          )}
        </div>
        {onBook && (() => {
          const accepted = acceptedOption(options)
          const bookingId = quote.booking_id ?? null
          return (
            <div className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${bookingId ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300' : 'bg-gray-50 dark:bg-gray-800/50 text-gray-600 dark:text-gray-400'}`}>
              <span className="font-medium">🏠 Booking</span>
              {bookingId ? (
                <>
                  <span className="text-xs">made from this quote{bookingNumber ? ` — #${String(bookingNumber).padStart(3, '0')}` : ''}</span>
                  {onOpenBooking && (
                    <button onClick={() => onOpenBooking(bookingId)} className="ml-auto px-3 py-1.5 rounded bg-white dark:bg-gray-900 border text-sm">Open booking →</button>
                  )}
                </>
              ) : (
                <>
                  <span className="text-xs">
                    {accepted
                      ? `client said yes to “${accepted.label}”? Client, dates, rooms and transfers go to the wizard at the quoted prices — lessons and rentals are entered day by day as usual.`
                      : 'star (★) the option the client chose, then create the booking from it.'}
                  </span>
                  <button onClick={() => accepted && onBook(accepted.id)} disabled={!accepted}
                    className="ml-auto px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-40">
                    ✓ Accept → booking
                  </button>
                </>
              )}
            </div>
          )
        })()}
        <CommitInput multiline label="Internal notes" placeholder="Internal notes (never shown to the client)"
          value={quote.notes ?? ''} onCommit={v => updateQuote({ notes: v.trim() || null })}
          className={`${fieldCls} w-full`} />
      </div>

      {/* ── The grid ── */}
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-800/60 text-xs text-gray-600 dark:text-gray-400">
            <tr>
              <th className="text-left font-medium px-2 py-2 min-w-[22rem]">Line</th>
              <th className="text-right font-medium px-2 py-2 w-32">Unit price</th>
              {opts.map(o => (
                <th key={o.id} className="px-2 py-2 min-w-[11rem] align-top border-l border-gray-200 dark:border-gray-700">
                  <div className="flex items-center gap-1">
                    <button onClick={() => updateOption(o.id, { is_chosen: !o.is_chosen })}
                      title={o.is_chosen ? 'Chosen option' : 'Mark as the chosen option'}
                      className={o.is_chosen ? 'text-amber-500' : 'text-gray-300 hover:text-amber-400'}>★</button>
                    <CommitInput label="Option name" value={o.label} className={`${cellInput} flex-1 font-semibold text-gray-800 dark:text-gray-200`}
                      onCommit={v => v.trim() && updateOption(o.id, { label: v.trim() })} />
                    <button onClick={() => deleteOption(o)} aria-label={`Delete ${o.label}`} className="text-gray-300 hover:text-red-500">✕</button>
                  </div>
                  <div className="mt-1 flex items-center gap-1 font-normal">
                    <CommitInput type="number" step="1" label="People" value={String(o.party_size)}
                      className={`${cellInput} w-12 text-right`}
                      onCommit={v => { const n = parseInt(v); if (n > 0) updateOption(o.id, { party_size: n }) }} />
                    <span>pax</span>
                    <CommitInput type="number" step="1" label="Nights" value={String(o.nights)}
                      className={`${cellInput} w-12 text-right`}
                      onCommit={v => { const n = parseInt(v); if (n >= 0) updateOption(o.id, { nights: n }) }} />
                    <span>nights</span>
                  </div>
                </th>
              ))}
              <th className="px-2 py-2 w-24 border-l border-gray-200 dark:border-gray-700">
                <button onClick={addOption} className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap">+ Option</button>
              </th>
            </tr>
          </thead>
          <tbody>
            {QUOTE_SECTIONS.map(s => {
              const rows = sorted.filter(l => l.section === s.key)
              if (rows.length === 0) return null
              return [
                <tr key={`h-${s.key}`} className="bg-gray-50/60 dark:bg-gray-800/30">
                  <td colSpan={colSpan} className="px-2 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    {s.icon} {s.label}
                  </td>
                </tr>,
                ...rows.map(l => (
                  <tr key={l.id} className="border-t border-gray-100 dark:border-gray-800 align-top">
                    <td className="px-2 py-1">
                      <CommitInput label="Line label" value={l.label} className={`${cellInput} w-full text-gray-800 dark:text-gray-200`}
                        onCommit={v => v.trim() && updateLine(l.id, { label: v.trim() })} />
                      <div className="flex flex-wrap gap-x-2 px-1.5 text-[11px] text-gray-400">
                        {(!l.source_kind || l.source_kind === 'accommodation') && (
                          <select value={l.section} aria-label="Section" className="bg-transparent text-[11px]"
                            onChange={e => {
                              const section = e.target.value as QuoteLine['section']
                              // An extension is sold at its own price, outside the agency share.
                              updateLine(l.id, { section, markup_applies: section !== 'extension' })
                            }}>
                            {QUOTE_SECTIONS.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                          </select>
                        )}
                        {l.section === 'accommodation' && (!l.source_kind || l.source_kind === 'accommodation') && (
                          <select value={l.source_ref ?? ''} aria-label="Accommodation described in the PDF"
                            title="Its “Your stay” text goes into the PDF"
                            className={`bg-transparent text-[11px] ${l.source_ref ? '' : 'text-amber-600'}`}
                            onChange={e => updateLine(l.id, e.target.value
                              ? { source_kind: 'accommodation', source_ref: e.target.value }
                              : { source_kind: null, source_ref: null })}>
                            <option value="">no “Your stay” text</option>
                            {accommodations.filter(a => a.is_active || a.id === l.source_ref).map(a => (
                              <option key={a.id} value={a.id}>📄 {a.name}</option>
                            ))}
                          </select>
                        )}
                        {l.qty_rule && <span>{QTY_RULE_LABEL[l.qty_rule]}</span>}
                        {quote.agency_pricing && (
                          <label className="inline-flex items-center gap-1 cursor-pointer" title={`Goes through ${agencyLabel}: its share is ${quote.agency_pricing === 'markup' ? 'added' : 'taken'} on this line`}>
                            <input type="checkbox" checked={l.markup_applies} className="h-3 w-3"
                              onChange={e => updateLine(l.id, { markup_applies: e.target.checked })} />
                            via {agencyLabel}
                          </label>
                        )}
                        {!quote.agency_pricing && !l.markup_applies && <span>outside the subtotal</span>}
                      </div>
                    </td>
                    <td className="px-2 py-1 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <CommitInput type="number" step="0.01" label="Unit price" value={String(Number(l.unit_price))}
                          className={`${cellInput} w-20 text-right tabular-nums`} onCommit={v => setPrice(l, v)} />
                        <span className="text-gray-400">€</span>
                      </div>
                      <div className="text-[11px] text-gray-400 whitespace-nowrap">
                        {l.unit}
                        {l.currency_original && (
                          <> · {l.currency_original === 'USD' ? `$${Number(l.price_original)}` : `${Number(l.price_original).toLocaleString('en-US')} MZN`}</>
                        )}
                      </div>
                    </td>
                    {opts.map(o => {
                      const qty = lineQty(l, o)
                      const typed = isQtyTyped(l, o.id)
                      return (
                        <td key={o.id} className="px-2 py-1 border-l border-gray-100 dark:border-gray-800">
                          <div className="flex items-center gap-1">
                            <CommitInput type="number" step="any" label={`Quantity, ${o.label}`}
                              value={typed ? String(qty) : ''}
                              placeholder={l.qty_rule ? String(qty) : '0'}
                              className={`${cellInput} w-14 text-right tabular-nums ${typed ? 'font-semibold' : ''}`}
                              onCommit={v => setQty(l, o.id, v)} />
                            {typed && l.qty_rule && (
                              <button onClick={() => setQty(l, o.id, '')} title={`Back to ${QTY_RULE_LABEL[l.qty_rule]}`}
                                className="text-gray-300 hover:text-blue-500 text-xs">↺</button>
                            )}
                            <span className={`ml-auto whitespace-nowrap tabular-nums ${qty ? 'text-gray-900 dark:text-gray-100' : 'text-gray-300 dark:text-gray-600'}`}>
                              {fmtEur(qty * Number(l.unit_price))}
                            </span>
                          </div>
                        </td>
                      )
                    })}
                    <td className="px-2 py-1 text-right border-l border-gray-100 dark:border-gray-800">
                      <button onClick={() => deleteLine(l)} aria-label={`Remove ${l.label}`} className="text-gray-300 hover:text-red-500">✕</button>
                    </td>
                  </tr>
                )),
              ]
            })}
            <tr className="border-t border-gray-100 dark:border-gray-800">
              <td colSpan={colSpan} className="px-2 py-2">
                <button onClick={() => setPicking(true)}
                  className="px-3 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium text-sm">+ Add line</button>
                {lines.length === 0 && <span className="ml-3 text-gray-400 text-sm">Start with the transfer and the accommodation.</span>}
              </td>
            </tr>
          </tbody>
          <tfoot className="text-sm">
            <TotalRow label={quote.agency_pricing ? `Through ${agencyLabel}` : 'Subtotal'}
              values={totals.map(t => t.agencyBase)} />
            {quote.agency_pricing === 'markup' && (
              <TotalRow label={`+ ${agencyLabel} commission (${quote.agency_commission_pct} % of the total)`}
                values={totals.map(t => t.markup)} muted />
            )}
            {hasExtensions && <TotalRow label="Extensions" values={totals.map(t => t.otherBase)} muted />}
            <TotalRow label="Total" values={totals.map(t => t.total)} strong />
            <TotalRow label="Per person" values={totals.map(t => t.perPerson)} />
            {quote.agency_pricing && (
              <>
                <TotalRow label={`${agencyLabel} keeps`} values={totals.map(t => -t.agencyShare)} muted />
                <TotalRow label="BKC net" values={totals.map(t => t.bkcNet)} />
              </>
            )}
          </tfoot>
        </table>
      </div>

      {/* ── Price list: for information, outside the total ── */}
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4 space-y-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="font-semibold text-gray-800 dark:text-gray-200">📋 Price list</h3>
          <span className="text-xs text-gray-500 dark:text-gray-400">for information, not in the total</span>
          <span className="ml-auto text-xs text-gray-500 dark:text-gray-400">
            {frozenList
              ? <>Frozen when sent{quote.sent_at ? ` (${fmtDate(toISODate(new Date(quote.sent_at)))})` : ''} ·{' '}
                  <button onClick={() => updateQuote({ price_list_snapshot: snapshotOf(listCategories) })}
                    className="text-blue-600 dark:text-blue-400 hover:underline">↻ update to current prices</button></>
              : 'Follows the app’s current rates until the quote is sent'}
          </span>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-700 dark:text-gray-300">
          {PRICE_LIST_CATEGORIES.map(c => (
            <label key={c.key} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={listCategories.includes(c.key)} onChange={() => toggleListCategory(c.key)} />
              {c.label}
            </label>
          ))}
        </div>
        {quote.agency_pricing && priceRows.length > 0 && (
          <p className="text-xs text-gray-500 dark:text-gray-400">Public rates, paid directly to the center (no {agencyLabel} share).</p>
        )}
        {priceRows.length > 0 && (
          <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {PRICE_LIST_CATEGORIES.filter(c => priceRows.some(r => r.category === c.key)).map(c => (
              <div key={c.key}>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">{c.label}</h4>
                <ul className="text-sm divide-y divide-gray-100 dark:divide-gray-800">
                  {priceRows.filter(r => r.category === c.key).map((r, i) => (
                    <li key={i} className="flex justify-between gap-3 py-1">
                      <span className="text-gray-800 dark:text-gray-200">{r.label}</span>
                      <span className="tabular-nums whitespace-nowrap text-gray-900 dark:text-gray-100">
                        {fmtEur(r.price)}{r.unit ? <span className="text-gray-400"> {r.unit}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      {picking && (
        <QuoteCatalogPicker catalog={catalog} partySize={opts[0]?.party_size ?? 2}
          onAdd={addLine} onClose={() => setPicking(false)} />
      )}
    </div>
  )
}

function TotalRow({ label, values, strong, muted }: { label: string; values: number[]; strong?: boolean; muted?: boolean }) {
  return (
    <tr className={`${strong ? 'border-t-2 border-gray-300 dark:border-gray-600 font-bold text-base' : 'border-t border-gray-100 dark:border-gray-800'} ${muted ? 'text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100'}`}>
      <td colSpan={2} className="px-2 py-1.5 text-right">{label}</td>
      {values.map((v, i) => (
        <td key={i} className="px-2 py-1.5 text-right tabular-nums border-l border-gray-100 dark:border-gray-800">{fmtEur(v)}</td>
      ))}
      <td className="border-l border-gray-100 dark:border-gray-800" />
    </tr>
  )
}

// Accounting → « To check » (2026-12-15). One block per kind of thing waiting
// for us, chosen with a few one-click buttons (or the checkboxes under
// « Choose… »), remembered on this device. The lists come from `buildToCheck`
// + `applyConfirmations` (toCheck.ts) — the tab's counter reads the same ones.
//
// Every line can be confirmed with an optional note (« pays tomorrow »), and
// every confirmation undone: payments are verified / unverified, old payments
// reviewed / put back, other lines confirmed / brought back (gui: « dé-vérifier
// bien sûr, dans tous les cas »). Words: data/i18n/toCheck.ts.
// Before 2026-12-15 this tab was « UnverifiedPayments »: the first block.
import { useState, type ReactNode } from 'react'
import type { Payment } from '../../types/database'
import type { SharedAccountingData, AccountingHandlers } from './types'
import {
  type ToCheckKind, type ToCheckView, type ToCheckRow, type BookingBalance, type AgencyBookingToInvoice,
  type AgencyInvoiceUnpaid, type UnpricedService,
  ALL_TO_CHECK, TO_CHECK_PRESETS, SOON_DAYS, matchingPreset, countToCheck,
} from './toCheck'
import { fmtEur } from './utils'
import { fmtDate } from '../../utils/dates'
import { isDayVisitor } from '../../utils/dayVisitor'
import { useLanguage } from '../../contexts/LanguageContext'
import { i18n } from '../../data/i18n'

interface Props {
  data:     SharedAccountingData
  handlers: AccountingHandlers
  view:     ToCheckView
  shown:    ToCheckKind[]
  onShownChange: (kinds: ToCheckKind[]) => void
  /** Opens the booking in Accounting → Bookings. */
  onOpenBooking: (bookingId: string) => void
}

const nr = (n: number | null | undefined) => (n == null ? '—' : `#${String(n).padStart(3, '0')}`)
const th = 'text-left px-4 py-2 font-medium text-gray-600 dark:text-gray-400'
const thR = 'text-right px-4 py-2 font-medium text-gray-600 dark:text-gray-400'
const td = 'px-4 py-2 text-gray-700 dark:text-gray-300'
const tdR = 'px-4 py-2 text-right tabular-nums whitespace-nowrap'
const btn = 'px-3 py-1.5 text-white text-xs font-semibold rounded whitespace-nowrap'

/** How one list is drawn: its header cells, its row cells, its total. */
interface ListDef<T> {
  head: ReactNode
  cells: (item: T) => ReactNode
  total?: (items: T[]) => number
  /** The button that confirms a line of this list. */
  action: string
  /** Payment lists: the payment flags that go with the confirmation. */
  onConfirm?: (item: T) => void
  onUndo?: (item: T) => void
  undoLabel?: string
}

export default function ToCheckTab({ data, handlers, view, shown, onShownChange, onOpenBooking }: Props) {
  const { lang } = useLanguage()
  const t = i18n.toCheck
  const tr = (k: keyof typeof t, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce((s, [v, x]) => s.replace(`{${v}}`, String(x)), t[k][lang])

  const preset = matchingPreset(shown)
  // The checkboxes are the exception: folded unless the ticked lists match no button.
  const [choosing, setChoosing] = useState(() => preset === null)
  // The line whose note is being typed, and the note.
  const [editing, setEditing] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [openConfirmed, setOpenConfirmed] = useState<Set<ToCheckKind>>(new Set())

  const booking = (id: string) => data.bookings.find(b => b.id === id)
  const client = (bookingId: string) => {
    const c = data.clients.find(x => x.id === booking(bookingId)?.client_id)
    return c ? `${c.first_name} ${c.last_name ?? ''}`.trim() : '—'
  }
  const methods: Record<string, string> = {
    cash_eur: i18n.accounting.method_cash_eur[lang], cash_mzn: i18n.accounting.method_cash_mzn[lang],
    transfer: i18n.accounting.method_transfer[lang], card_palmeiras: i18n.accounting.method_card_palmeiras[lang],
  }
  const toggle = (k: ToCheckKind) =>
    onShownChange(shown.includes(k) ? shown.filter(x => x !== k) : ALL_TO_CHECK.filter(x => x === k || shown.includes(x)))

  const BookingLink = ({ id, number }: { id: string; number: number | null | undefined }) => (
    <button onClick={() => onOpenBooking(id)} title={t.open_booking[lang]}
      className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline">{nr(number)}</button>
  )
  const tags = (b: { kind?: string | null; status: string } | undefined) => b && <>
    {isDayVisitor(b as never) && <span className="ml-1 text-xs text-gray-400">{t.walk_in[lang]}</span>}
    {b.status === 'provisional' && <span className="ml-1 text-xs text-yellow-700 dark:text-yellow-400">{t.provisional[lang]}</span>}
  </>

  // ── The lists ──────────────────────────────────────────────────────────
  const paymentDef = (kind: 'unverified' | 'review'): ListDef<Payment> => ({
    head: <>
      <th className={th}>{t.col_date[lang]}</th><th className={th}>{t.col_booking[lang]}</th><th className={th}>{t.col_client[lang]}</th>
      <th className={th}>{t.col_method[lang]}</th><th className={thR}>{t.col_amount[lang]}</th><th className={th}>{t.col_notes[lang]}</th>
    </>,
    cells: p => {
      const b = booking(p.booking_id)
      return <>
        <td className={`${td} whitespace-nowrap`}>{fmtDate(p.date)}</td>
        <td className={td}>{b ? <BookingLink id={b.id} number={b.booking_number} /> : '—'}{tags(b)}</td>
        <td className={td}>{client(p.booking_id)}</td>
        <td className={td}>{methods[p.method] ?? p.method}</td>
        <td className={`${tdR} font-semibold text-gray-800 dark:text-gray-200`}>{fmtEur(p.amount)}</td>
        <td className={`${td} italic text-xs max-w-xs truncate`}>{p.notes ?? '—'}</td>
      </>
    },
    total: ps => ps.reduce((s, p) => s + p.amount, 0),
    action: kind === 'unverified' ? t.verify[lang] : t.ok[lang],
    onConfirm: p => handlers.setPaymentChecked(p.id, kind === 'unverified' ? { is_verified: true } : { needs_review: false }),
    onUndo: p => handlers.setPaymentChecked(p.id, kind === 'unverified' ? { is_verified: false } : { needs_review: true }),
    undoLabel: kind === 'unverified' ? t.undo_verify[lang] : t.undo[lang],
  })

  const balanceDef: ListDef<BookingBalance> = {
    head: <>
      <th className={th}>{t.col_booking[lang]}</th><th className={th}>{t.col_client[lang]}</th><th className={th}>{t.col_dates[lang]}</th>
      <th className={thR}>{t.col_total[lang]}</th><th className={thR}>{t.col_paid[lang]}</th><th className={thR}>{t.col_due[lang]}</th>
    </>,
    cells: x => <>
      <td className={td}><BookingLink id={x.booking.id} number={x.booking.booking_number} />{tags(x.booking)}</td>
      <td className={td}>{x.client}</td>
      <td className={`${td} whitespace-nowrap`}>{isDayVisitor(x.booking) ? fmtDate(x.booking.check_in) : `${fmtDate(x.booking.check_in)} → ${fmtDate(x.booking.check_out)}`}</td>
      <td className={tdR}>{fmtEur(x.total)}</td>
      <td className={tdR}>{fmtEur(x.paid)}</td>
      <td className={`${tdR} font-semibold text-amber-700 dark:text-amber-400`}>{fmtEur(x.due)}</td>
    </>,
    total: xs => xs.reduce((s, x) => s + x.due, 0),
    action: t.confirm[lang],
  }

  const uninvoicedDef: ListDef<AgencyBookingToInvoice> = {
    head: <>
      <th className={th}>{t.col_booking[lang]}</th><th className={th}>{t.col_agency[lang]}</th><th className={th}>{t.col_guests[lang]}</th>
      <th className={thR}>{t.col_lines[lang]}</th><th className={thR}>{t.col_net[lang]}</th>
    </>,
    cells: x => <>
      <td className={td}><BookingLink id={x.bookingId} number={x.bookingNumber} /></td>
      <td className={td}>{x.agencyName}</td>
      <td className={td}>{x.guests}</td>
      <td className={tdR}>{x.lines}</td>
      <td className={`${tdR} font-semibold`}>{fmtEur(x.net)}</td>
    </>,
    total: xs => xs.reduce((s, x) => s + x.net, 0),
    action: t.confirm[lang],
  }

  const unpaidDef: ListDef<AgencyInvoiceUnpaid> = {
    head: <>
      <th className={th}>{t.col_invoice[lang]}</th><th className={th}>{t.col_booking[lang]}</th><th className={th}>{t.col_agency[lang]}</th>
      <th className={th}>{t.col_status[lang]}</th><th className={thR}>{t.col_net[lang]}</th>
    </>,
    cells: x => <>
      <td className={`${td} whitespace-nowrap`}>🧾 {x.invoice.invoice_number}{x.invoice.agency_ref && <span className="text-gray-400"> · ref {x.invoice.agency_ref}</span>}</td>
      <td className={td}><BookingLink id={x.invoice.booking_id} number={x.bookingNumber} /></td>
      <td className={td}>{x.agencyName}</td>
      <td className={`${td} whitespace-nowrap text-xs`}>{x.invoice.invoiced_at
        ? tr('sent_on', { date: fmtDate(x.invoice.invoiced_at.slice(0, 10)) })
        : <span className="text-amber-700 dark:text-amber-400">{tr('drawn_not_sent', { date: fmtDate(x.invoice.issued_on) })}</span>}</td>
      <td className={`${tdR} font-semibold`}>{fmtEur(x.net)}</td>
    </>,
    total: xs => xs.reduce((s, x) => s + x.net, 0),
    action: t.confirm[lang],
  }

  const noPriceDef: ListDef<UnpricedService> = {
    head: <>
      <th className={th}>{t.col_booking[lang]}</th><th className={th}>{t.col_client[lang]}</th><th className={th}>{t.col_dates[lang]}</th>
      <th className={th}>{t.col_no_price[lang]}</th>
    </>,
    cells: x => <>
      <td className={td}><BookingLink id={x.booking.id} number={x.booking.booking_number} /></td>
      <td className={td}>{x.client}</td>
      <td className={`${td} whitespace-nowrap`}>{fmtDate(x.booking.check_in)}</td>
      <td className={`${td} text-xs text-red-700 dark:text-red-400`}>{x.items.map(i => tr(`np_${i.what}`, { name: i.name })).join(' · ')}</td>
    </>,
    action: t.confirm[lang],
  }

  // ── One block ──────────────────────────────────────────────────────────
  // A plain function, not a component: declared in here, a component would be a
  // new type at every render and the note field would lose focus at each key.
  function block<T>(kind: ToCheckKind, def: ListDef<T>, hint: string): ReactNode {
    const { open, confirmed } = view[kind] as unknown as { open: ToCheckRow<T>[]; confirmed: ToCheckRow<T>[] }
    const cols = 7
    const showConfirmed = openConfirmed.has(kind)
    const total = def.total?.(open.map(r => r.item))
    const confirm = (r: ToCheckRow<T>) => {
      def.onConfirm?.(r.item)
      handlers.confirmToCheck(r.key, r.fingerprint, note.trim() || null)
      setEditing(null); setNote('')
    }
    const undo = (r: ToCheckRow<T>) => {
      def.onUndo?.(r.item)
      handlers.unconfirmToCheck(r.key)
    }
    return (
      <section className="bg-white dark:bg-gray-900 rounded-lg shadow overflow-hidden">
        <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 border-b border-gray-100 dark:border-gray-800">
          <div>
            <h2 className="font-semibold text-gray-800 dark:text-gray-200">{t[`k_${kind}`][lang]} <span className="text-gray-400 dark:text-gray-500 font-normal">({open.length})</span></h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>
          </div>
          {total !== undefined && open.length > 0 && <span className="font-bold tabular-nums text-gray-800 dark:text-gray-200">{fmtEur(total)}</span>}
        </header>
        {open.length === 0 && <p className="px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">{t.nothing_here[lang]}</p>}
        {(open.length > 0 || (showConfirmed && confirmed.length > 0)) && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-800"><tr>{def.head}<th className="px-4 py-2" /></tr></thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {open.map(r => [
                  <tr key={r.key} className="hover:bg-gray-50 dark:hover:bg-gray-800">
                    {def.cells(r.item)}
                    <td className="px-4 py-2 text-right">
                      {editing !== r.key && (
                        <button onClick={() => { setEditing(r.key); setNote(r.conf?.note ?? '') }}
                          className={`${btn} bg-green-600 hover:bg-green-700`}>{def.action}</button>
                      )}
                    </td>
                  </tr>,
                  r.conf && editing !== r.key && (
                    <tr key={`${r.key}-was`}><td colSpan={cols} className="px-4 pb-2 pt-0 text-xs text-amber-700 dark:text-amber-400">
                      {tr('changed_since', { date: fmtDate(r.conf.confirmed_at.slice(0, 10)) })}{r.conf.note && <> — « {r.conf.note} »</>}
                    </td></tr>
                  ),
                  editing === r.key && (
                    <tr key={`${r.key}-note`} className="bg-green-50/60 dark:bg-green-950/20"><td colSpan={cols} className="px-4 py-2">
                      <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); confirm(r) }}>
                        <input autoFocus value={note} onChange={e => setNote(e.target.value)} placeholder={t.note_placeholder[lang]}
                          className="flex-1 min-w-[16rem] px-3 py-1.5 rounded border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm" />
                        <button type="submit" className={`${btn} bg-green-600 hover:bg-green-700`}>{def.action}</button>
                        <button type="button" onClick={() => { setEditing(null); setNote('') }}
                          className="px-3 py-1.5 text-xs rounded text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800">{t.cancel[lang]}</button>
                      </form>
                    </td></tr>
                  ),
                ])}
                {showConfirmed && confirmed.map(r => [
                  <tr key={r.key} className="bg-emerald-50/50 dark:bg-emerald-950/20 text-gray-500">
                    {def.cells(r.item)}
                    <td className="px-4 py-2 text-right">
                      <button onClick={() => undo(r)} className="px-3 py-1.5 text-xs font-semibold rounded border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-white dark:hover:bg-gray-800 whitespace-nowrap">
                        {def.undoLabel ?? t.undo[lang]}
                      </button>
                    </td>
                  </tr>,
                  <tr key={`${r.key}-conf`} className="bg-emerald-50/50 dark:bg-emerald-950/20"><td colSpan={cols} className="px-4 pb-2 pt-0 text-xs text-emerald-800 dark:text-emerald-400">
                    {tr('confirmed_on', { date: fmtDate((r.conf?.confirmed_at ?? '').slice(0, 10)) })}{r.conf?.note && <> — « {r.conf.note} »</>}
                  </td></tr>,
                ])}
              </tbody>
            </table>
          </div>
        )}
        {confirmed.length > 0 && (
          <button onClick={() => setOpenConfirmed(s => { const n = new Set(s); if (n.has(kind)) n.delete(kind); else n.add(kind); return n })}
            className="w-full text-left px-4 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400 border-t border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800">
            {tr('confirmed_n', { n: confirmed.length })} {showConfirmed ? '▴' : '▾'}
          </button>
        )}
      </section>
    )
  }

  const blocks: Record<ToCheckKind, () => ReactNode> = {
    unverified:        () => block('unverified', paymentDef('unverified'), t.k_unverified_hint[lang]),
    review:            () => block('review', paymentDef('review'), t.k_review_hint[lang]),
    left_owing:        () => block('left_owing', balanceDef, t.k_left_owing_hint[lang]),
    soon_no_payment:   () => block('soon_no_payment', balanceDef, tr('k_soon_no_payment_hint', { days: SOON_DAYS })),
    agency_uninvoiced: () => block('agency_uninvoiced', uninvoicedDef, t.k_agency_uninvoiced_hint[lang]),
    agency_unpaid:     () => block('agency_unpaid', unpaidDef, t.k_agency_unpaid_hint[lang]),
    no_price:          () => block('no_price', noPriceDef, t.k_no_price_hint[lang]),
  }

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow px-3 py-2 flex flex-wrap items-center gap-2">
        {TO_CHECK_PRESETS.map(p => {
          const on = preset === p.id
          const n = countToCheck(view, p.kinds)
          return (
            <button key={p.id} onClick={() => onShownChange(p.kinds)} title={t[`p_${p.id}_hint`][lang]}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${on
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
              {t[`p_${p.id}`][lang]}
              <span className={`px-1.5 rounded-full text-xs font-bold ${on ? 'bg-white/90 text-blue-700' : n ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400' : 'bg-gray-200 dark:bg-gray-700 text-gray-400'}`}>{n}</span>
            </button>
          )
        })}
        <button onClick={() => setChoosing(c => !c)}
          className={`ml-auto px-3 py-1.5 rounded-lg text-sm ${preset === null ? 'font-semibold text-blue-700 dark:text-blue-400' : 'text-gray-500 dark:text-gray-400'} hover:bg-gray-100 dark:hover:bg-gray-800`}>
          {preset === null ? t.custom[lang] : t.choose[lang]} {choosing ? '▴' : '▾'}
        </button>
      </div>
      {choosing && (
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow px-4 py-3 flex flex-wrap gap-x-5 gap-y-2">
          {ALL_TO_CHECK.map(k => (
            <label key={k} title={k === 'soon_no_payment' ? tr('k_soon_no_payment_hint', { days: SOON_DAYS }) : t[`k_${k}_hint`][lang]}
              className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer select-none">
              <input type="checkbox" checked={shown.includes(k)} onChange={() => toggle(k)} className="w-4 h-4 accent-blue-600" />
              {t[`k_${k}`][lang]}
              <span className={`px-1.5 rounded-full text-xs font-bold ${view[k].open.length ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400' : 'bg-gray-100 dark:bg-gray-800 text-gray-400'}`}>
                {view[k].open.length}
              </span>
            </label>
          ))}
        </div>
      )}
      {shown.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400 px-1">{t.pick_hint[lang]}</p>}
      {ALL_TO_CHECK.filter(k => shown.includes(k)).map(k => <div key={k}>{blocks[k]()}</div>)}
    </div>
  )
}

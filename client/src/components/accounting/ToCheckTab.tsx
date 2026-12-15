// Accounting → « To check » (2026-12-15). One block per kind of thing waiting
// for us, each behind a checkbox remembered on this device. The lists come
// from `buildToCheck` (toCheck.ts) — the tab's counter reads the same ones.
// Before 2026-12-15 this tab was « UnverifiedPayments »: the first block.
import { useState, type ReactNode } from 'react'
import type { Payment } from '../../types/database'
import type { SharedAccountingData, AccountingHandlers } from './types'
import { type ToCheckKind, type ToCheckLists, type BookingBalance, TO_CHECK_KINDS, TO_CHECK_PRESETS, SOON_DAYS, matchingPreset, countToCheck } from './toCheck'
import { fmtEur } from './utils'
import { fmtDate } from '../../utils/dates'
import { isDayVisitor } from '../../utils/dayVisitor'

interface Props {
  data:     SharedAccountingData
  handlers: AccountingHandlers
  lists:    ToCheckLists
  shown:    ToCheckKind[]
  onShownChange: (kinds: ToCheckKind[]) => void
  /** Opens the booking in Accounting → Bookings. */
  onOpenBooking: (bookingId: string) => void
}

const METHOD: Record<string, string> = {
  cash_eur: 'Cash €', cash_mzn: 'Cash MZN', transfer: 'Transfer', card_palmeiras: 'Card (Palmeiras)',
}

const nr = (n: number | null | undefined) => (n == null ? '—' : `#${String(n).padStart(3, '0')}`)
const th = 'text-left px-4 py-2 font-medium text-gray-600 dark:text-gray-400'
const thR = 'text-right px-4 py-2 font-medium text-gray-600 dark:text-gray-400'
const td = 'px-4 py-2 text-gray-700 dark:text-gray-300'
const tdR = 'px-4 py-2 text-right tabular-nums whitespace-nowrap'

function BookingLink({ id, number, onOpen }: { id: string; number: number | null | undefined; onOpen: (id: string) => void }) {
  return (
    <button onClick={() => onOpen(id)} title="Open the booking"
      className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline">{nr(number)}</button>
  )
}

function Block({ title, hint, count, total, children }: { title: string; hint: string; count: number; total?: number; children: ReactNode }) {
  return (
    <section className="bg-white dark:bg-gray-900 rounded-lg shadow overflow-hidden">
      <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 border-b border-gray-100 dark:border-gray-800">
        <div>
          <h2 className="font-semibold text-gray-800 dark:text-gray-200">{title} <span className="text-gray-400 dark:text-gray-500 font-normal">({count})</span></h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>
        </div>
        {total !== undefined && count > 0 && <span className="font-bold tabular-nums text-gray-800 dark:text-gray-200">{fmtEur(total)}</span>}
      </header>
      {count === 0
        ? <p className="px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">✓ Nothing here</p>
        : <div className="overflow-x-auto">{children}</div>}
    </section>
  )
}

export default function ToCheckTab({ data, handlers, lists, shown, onShownChange, onOpenBooking }: Props) {
  const booking = (id: string) => data.bookings.find(b => b.id === id)
  const client = (bookingId: string) => {
    const c = data.clients.find(x => x.id === booking(bookingId)?.client_id)
    return c ? `${c.first_name} ${c.last_name ?? ''}`.trim() : '—'
  }
  const toggle = (k: ToCheckKind) =>
    onShownChange(shown.includes(k) ? shown.filter(x => x !== k) : TO_CHECK_KINDS.map(x => x.kind).filter(x => x === k || shown.includes(x)))
  const preset = matchingPreset(shown)
  // The checkboxes are the exception: folded unless the ticked lists match no button.
  const [choosing, setChoosing] = useState(() => preset === null)
  const meta = (k: ToCheckKind) => TO_CHECK_KINDS.find(x => x.kind === k)!
  const sum = (xs: { due: number }[]) => xs.reduce((s, x) => s + x.due, 0)

  const paymentTable = (rows: Payment[], action: (p: Payment) => ReactNode) => (
    <table className="w-full text-sm">
      <thead className="bg-gray-50 dark:bg-gray-800"><tr>
        <th className={th}>Date</th><th className={th}>Booking</th><th className={th}>Client</th>
        <th className={th}>Method</th><th className={thR}>Amount</th><th className={th}>Notes</th><th className="px-4 py-2" />
      </tr></thead>
      <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
        {rows.map(p => {
          const b = booking(p.booking_id)
          return (
            <tr key={p.id} className="hover:bg-gray-50 dark:hover:bg-gray-800">
              <td className={`${td} whitespace-nowrap`}>{fmtDate(p.date)}</td>
              <td className={td}>{b ? <BookingLink id={b.id} number={b.booking_number} onOpen={onOpenBooking} /> : '—'}
                {b && isDayVisitor(b) && <span className="ml-1 text-xs text-gray-400">walk-in</span>}</td>
              <td className={td}>{client(p.booking_id)}</td>
              <td className={td}>{METHOD[p.method] ?? p.method}</td>
              <td className={`${tdR} font-semibold text-gray-800 dark:text-gray-200`}>{fmtEur(p.amount)}</td>
              <td className={`${td} italic text-xs max-w-xs truncate`}>{p.notes ?? '—'}</td>
              <td className="px-4 py-2 text-right">{action(p)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )

  const balanceTable = (rows: BookingBalance[]) => (
    <table className="w-full text-sm">
      <thead className="bg-gray-50 dark:bg-gray-800"><tr>
        <th className={th}>Booking</th><th className={th}>Client</th><th className={th}>Dates</th>
        <th className={thR}>Total</th><th className={thR}>Paid</th><th className={thR}>Due</th>
      </tr></thead>
      <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
        {rows.map(x => (
          <tr key={x.booking.id} className="hover:bg-gray-50 dark:hover:bg-gray-800">
            <td className={td}><BookingLink id={x.booking.id} number={x.booking.booking_number} onOpen={onOpenBooking} />
              {isDayVisitor(x.booking) && <span className="ml-1 text-xs text-gray-400">walk-in</span>}
              {x.booking.status === 'provisional' && <span className="ml-1 text-xs text-yellow-700 dark:text-yellow-400">provisional</span>}</td>
            <td className={td}>{x.client}</td>
            <td className={`${td} whitespace-nowrap`}>{isDayVisitor(x.booking) ? fmtDate(x.booking.check_in) : `${fmtDate(x.booking.check_in)} → ${fmtDate(x.booking.check_out)}`}</td>
            <td className={tdR}>{fmtEur(x.total)}</td>
            <td className={tdR}>{fmtEur(x.paid)}</td>
            <td className={`${tdR} font-semibold text-amber-700 dark:text-amber-400`}>{fmtEur(x.due)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )

  const blocks: Record<ToCheckKind, () => ReactNode> = {
    unverified: () => (
      <Block title={meta('unverified').label} hint={meta('unverified').hint} count={lists.unverified.length}
        total={lists.unverified.reduce((s, p) => s + p.amount, 0)}>
        {paymentTable(lists.unverified, p => (
          <button onClick={() => handlers.verifyPayment(p.id)}
            className="px-3 py-1.5 bg-green-600 text-white text-xs font-semibold rounded hover:bg-green-700 whitespace-nowrap">✓ Verify</button>
        ))}
      </Block>
    ),
    review: () => (
      <Block title={meta('review').label} count={lists.review.length} total={lists.review.reduce((s, p) => s + p.amount, 0)}
        hint="Recorded before 15/12/2026, when walk-ins, tab payments and the payment form marked a payment verified on their own. Check each one once: OK if the money really came in; otherwise open the booking and fix it.">
        {paymentTable(lists.review, p => (
          <button onClick={() => handlers.markPaymentReviewed(p.id)}
            className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-semibold rounded hover:bg-emerald-700 whitespace-nowrap">✓ OK</button>
        ))}
      </Block>
    ),
    left_owing: () => (
      <Block title={meta('left_owing').label} hint={`${meta('left_owing').hint}. Includes the payments still to verify.`}
        count={lists.left_owing.length} total={sum(lists.left_owing)}>
        {balanceTable(lists.left_owing)}
      </Block>
    ),
    soon_no_payment: () => (
      <Block title={meta('soon_no_payment').label} hint={`A stay under way or starting within ${SOON_DAYS} days, with a balance and no payment at all`}
        count={lists.soon_no_payment.length} total={sum(lists.soon_no_payment)}>
        {balanceTable(lists.soon_no_payment)}
      </Block>
    ),
    agency_uninvoiced: () => (
      <Block title={meta('agency_uninvoiced').label} hint={`${meta('agency_uninvoiced').hint}. Net of the agency's commission.`}
        count={lists.agency_uninvoiced.length} total={lists.agency_uninvoiced.reduce((s, x) => s + x.net, 0)}>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-800"><tr>
            <th className={th}>Booking</th><th className={th}>Agency</th><th className={th}>Guests</th>
            <th className={thR}>Lines</th><th className={thR}>Net</th>
          </tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {lists.agency_uninvoiced.map(x => (
              <tr key={x.bookingId} className="hover:bg-gray-50 dark:hover:bg-gray-800">
                <td className={td}><BookingLink id={x.bookingId} number={x.bookingNumber} onOpen={onOpenBooking} /></td>
                <td className={td}>{x.agencyName}</td>
                <td className={td}>{x.guests}</td>
                <td className={tdR}>{x.lines}</td>
                <td className={`${tdR} font-semibold`}>{fmtEur(x.net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Block>
    ),
    agency_unpaid: () => (
      <Block title={meta('agency_unpaid').label} hint={`${meta('agency_unpaid').hint}. Net of the agency's commission.`}
        count={lists.agency_unpaid.length} total={lists.agency_unpaid.reduce((s, x) => s + x.net, 0)}>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-800"><tr>
            <th className={th}>Invoice</th><th className={th}>Booking</th><th className={th}>Agency</th>
            <th className={th}>Status</th><th className={thR}>Net</th>
          </tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {lists.agency_unpaid.map(x => (
              <tr key={x.invoice.id} className="hover:bg-gray-50 dark:hover:bg-gray-800">
                <td className={`${td} whitespace-nowrap`}>🧾 {x.invoice.invoice_number}{x.invoice.agency_ref && <span className="text-gray-400"> · ref {x.invoice.agency_ref}</span>}</td>
                <td className={td}><BookingLink id={x.invoice.booking_id} number={x.bookingNumber} onOpen={onOpenBooking} /></td>
                <td className={td}>{x.agencyName}</td>
                <td className={`${td} whitespace-nowrap text-xs`}>{x.invoice.invoiced_at
                  ? `sent ${fmtDate(x.invoice.invoiced_at.slice(0, 10))}`
                  : <span className="text-amber-700 dark:text-amber-400">drawn up {fmtDate(x.invoice.issued_on)}, not sent</span>}</td>
                <td className={`${tdR} font-semibold`}>{fmtEur(x.net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Block>
    ),
    no_price: () => (
      <Block title={meta('no_price').label} hint={`${meta('no_price').hint}. A price typed as 0 on purpose is left out.`} count={lists.no_price.length}>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-800"><tr>
            <th className={th}>Booking</th><th className={th}>Client</th><th className={th}>Dates</th><th className={th}>Without a price</th>
          </tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {lists.no_price.map(x => (
              <tr key={x.booking.id} className="hover:bg-gray-50 dark:hover:bg-gray-800">
                <td className={td}><BookingLink id={x.booking.id} number={x.booking.booking_number} onOpen={onOpenBooking} /></td>
                <td className={td}>{x.client}</td>
                <td className={`${td} whitespace-nowrap`}>{fmtDate(x.booking.check_in)}</td>
                <td className={`${td} text-xs text-red-700 dark:text-red-400`}>{x.items.join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Block>
    ),
  }

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow px-3 py-2 flex flex-wrap items-center gap-2">
        {TO_CHECK_PRESETS.map(p => {
          const on = preset === p.id
          const n = countToCheck(lists, p.kinds)
          return (
            <button key={p.id} onClick={() => onShownChange(p.kinds)} title={p.hint}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${on
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
              {p.label}
              <span className={`px-1.5 rounded-full text-xs font-bold ${on ? 'bg-white/90 text-blue-700' : n ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400' : 'bg-gray-200 dark:bg-gray-700 text-gray-400'}`}>{n}</span>
            </button>
          )
        })}
        <button onClick={() => setChoosing(c => !c)}
          className={`ml-auto px-3 py-1.5 rounded-lg text-sm ${preset === null ? 'font-semibold text-blue-700 dark:text-blue-400' : 'text-gray-500 dark:text-gray-400'} hover:bg-gray-100 dark:hover:bg-gray-800`}>
          {preset === null ? 'Custom' : 'Choose…'} {choosing ? '▴' : '▾'}
        </button>
      </div>
      {choosing && (
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow px-4 py-3 flex flex-wrap gap-x-5 gap-y-2">
        {TO_CHECK_KINDS.map(k => (
          <label key={k.kind} title={k.hint} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer select-none">
            <input type="checkbox" checked={shown.includes(k.kind)} onChange={() => toggle(k.kind)} className="w-4 h-4 accent-blue-600" />
            {k.label}
            <span className={`px-1.5 rounded-full text-xs font-bold ${lists[k.kind].length ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400' : 'bg-gray-100 dark:bg-gray-800 text-gray-400'}`}>
              {lists[k.kind].length}
            </span>
          </label>
        ))}
      </div>
      )}
      {shown.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400 px-1">Pick a button above, or tick a list under « Choose… ».</p>}
      {TO_CHECK_KINDS.filter(k => shown.includes(k.kind)).map(k => <div key={k.kind}>{blocks[k.kind]()}</div>)}
    </div>
  )
}

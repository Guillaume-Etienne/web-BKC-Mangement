import { useEffect, useState } from 'react'
import type { Accommodation, Client, Enquiry, Room, RoomRate } from '../../types/database'
import { useTable } from '../../hooks/useSupabase'
import { useQuotes } from '../../hooks/useQuotes'
import { useLanguage } from '../../contexts/LanguageContext'
import { i18n } from '../../data/i18n'
import { notifyError } from '../../lib/notify'
import { addDaysISO, daysBetween } from '../../utils/dates'
import { findExistingClient } from '../../utils/clientIdentity'
import { splitName } from '../../utils/names'
import { getBaseNightlyRate } from '../../utils/roomPricing'
import { datesPatch, isDated, rivalOf, type Prospect } from '../../utils/prospects'
import type { QuoteBookingStart } from '../../utils/quoteToBooking'
import type { ProspectsState } from './useProspects'

const field = 'w-full text-sm border border-gray-300 dark:border-gray-700 rounded px-2 py-1.5 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200'
const isDay = (s: string) => /^20\d{2}-\d{2}-\d{2}$/.test(s)

interface Props {
  prospect: Prospect
  prospects: ProspectsState
  rooms: { id: string; label: string }[]
  allRooms: Room[]
  accommodations: Accommodation[]
  clients: Client[]
  takenBy: (roomId: string, from: string, to: string) => string | null
  onOpenEnquiry?: (id: string) => void
  onStartBooking?: (start: QuoteBookingStart) => void
}

/** One prospect, beside the grid (not over it: the point is to look at both). */
export default function ProspectPanel({ prospect: p, prospects, rooms, allRooms, accommodations, clients, takenBy, onOpenEnquiry, onStartBooking }: Props) {
  const { lang } = useLanguage()
  const t = i18n.prospects
  const { data: quotes } = useQuotes()
  const { data: roomRates, loading: ratesLoading } = useTable<RoomRate>('room_rates')
  const quote = quotes.find(q => q.enquiry_id === p.id)
  const close = () => prospects.select(null)
  const save = (patch: Partial<Enquiry>) => { void prospects.change(p.id, patch) }

  // Typed locally and saved on leaving the field: a date input goes through
  // half-typed years on the way.
  const [from, setFrom] = useState(p.from ?? '')
  const [to, setTo] = useState(p.to ?? '')
  useEffect(() => { setFrom(p.from ?? ''); setTo(p.to ?? '') }, [p.from, p.to])
  const saveFrom = () => {
    if (from === (p.from ?? '')) return
    if (from && !isDay(from)) { setFrom(p.from ?? ''); return }
    // Moving the arrival past the departure keeps the length of the stay.
    const nights = p.from && p.to ? daysBetween(p.from, p.to) : 7
    save(datesPatch(from || null, from && p.to && p.to <= from ? addDaysISO(from, nights) : p.to))
  }
  const saveTo = () => {
    if (to === (p.to ?? '')) return
    if (to && !isDay(to)) { setTo(p.to ?? ''); return }
    if (to && p.from && to <= p.from) { notifyError(t.err_dates_order[lang]); setTo(p.to ?? ''); return }
    save(datesPatch(p.from, to || null))
  }

  const stay = isDated(p) ? p : null
  const taken = stay ? stay.placed.map(r => takenBy(r, stay.from, stay.to)).find(Boolean) ?? null : null
  const missing = p.rooms - p.placed.length
  const why = !stay ? t.why_dates[lang]
    : taken ? t.why_taken[lang].replace('{who}', taken)
    : missing > 0 ? t.why_missing[lang].replace('{n}', String(missing)) : null

  function setRoom(k: number, roomId: string) {
    const next = [...p.placed]
    if (roomId) next[Math.min(k, next.length)] = roomId
    else next.splice(k, 1)
    save({ planned_rooms: next })
  }

  /** Same door as an accepted quote: the wizard opens prefilled, and the enquiry
   *  is won only once the booking is saved. */
  function convert() {
    if (!stay || !onStartBooking) return
    const e = p.enquiry
    const match = findExistingClient(clients, { linkedClientId: e.client_id, email: e.email })
    const { first, last } = splitName(e.name)
    const external = stay.placed.map(id => accommodations.find(a => a.id === allRooms.find(r => r.id === id)?.accommodation_id))
      .filter((a): a is Accommodation => !!a?.external_billing)
    onStartBooking({
      quoteId: null, quoteNumber: null, optionId: null, enquiryId: p.id,
      clientId: match?.client.id ?? null,
      newClient: { first, last, email: e.email ?? '', phone: e.phone ?? '' },
      sourceId: e.source_id,
      plan: {
        checkIn: stay.from, checkOut: stay.to, agencyId: null, partySize: p.pax ?? 1,
        roomIds: stay.placed,
        roomPrices: Object.fromEntries(stay.placed.map(id => [id, getBaseNightlyRate(id, stay.placed, allRooms, accommodations, roomRates)])),
        externalStays: Object.fromEntries(external.map(a => [a.id, { cost: 0, sell: 0 }])),
        taxiArrival: false, taxiDeparture: false, taxiPriceEur: null, leftOut: [],
      },
    })
  }

  return (
    <aside aria-label={p.name}
      className="fixed z-40 inset-x-0 bottom-0 max-h-[60vh] rounded-t-xl md:inset-x-auto md:bottom-auto md:top-20 md:right-4 md:w-80 md:max-h-[calc(100vh-6rem)] md:rounded-xl overflow-y-auto bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 shadow-xl p-4 space-y-3 text-sm text-gray-800 dark:text-gray-200">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-lg font-semibold leading-tight">{p.name}</h2>
        <button type="button" onClick={close} aria-label={i18n.common.btn_close[lang]} className="text-xl leading-none px-2 text-gray-500 hover:text-gray-800 dark:hover:text-gray-200">✕</button>
      </div>
      <p className="text-gray-600 dark:text-gray-400">
        {[p.pax && t.people[lang].replace('{n}', String(p.pax)), quote ? `Q-${quote.quote_number} (${quote.status})` : t.no_quote[lang], t.silence[lang].replace('{n}', String(p.silence))].filter(Boolean).join(' · ')}
      </p>
      {p.enquiry.message && (
        <p className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded bg-gray-100 dark:bg-gray-800 p-2">{p.enquiry.message}</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label>{t.label_arrival[lang]}<input type="date" value={from} onChange={e => setFrom(e.target.value)} onBlur={saveFrom} className={field} /></label>
        <label>{t.label_departure[lang]}<input type="date" value={to} onChange={e => setTo(e.target.value)} onBlur={saveTo} className={field} /></label>
      </div>
      <div className="space-y-1.5">
        {([
          [t.label_approx, p.approx, { dates_approx: !p.approx }],
          [t.label_serious, p.serious, { is_serious: !p.serious }],
          [t.label_count, p.counted, { count_in_forecast: !p.counted }],
        ] as const).map(([label, checked, patch]) => (
          <label key={label.en} className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={checked} onChange={() => save(patch)} /> {label[lang]}
          </label>
        ))}
      </div>
      {p.group ? <p className="text-gray-600 dark:text-gray-400">{t.group_note[lang]}</p> : (
        <div className="space-y-2">
          <label className="flex items-center justify-between gap-2">{t.label_rooms_needed[lang]}
            <select value={p.rooms} className={`${field} !w-20`}
              onChange={e => { const n = Number(e.target.value); save({ rooms_needed: n, planned_rooms: p.placed.slice(0, n) }) }}>
              {Array.from({ length: Math.max(8, p.rooms) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
          </label>
          {stay && Array.from({ length: p.rooms }, (_, k) => (
            <label key={k} className="block">{t.label_room[lang]}{p.rooms > 1 ? ` ${k + 1}` : ''}
              <select value={p.placed[k] ?? ''} onChange={e => setRoom(k, e.target.value)} className={field}>
                <option value="">{t.opt_to_place[lang]}</option>
                {rooms.map(r => {
                  const who = takenBy(r.id, stay.from, stay.to)
                  const rival = rivalOf(stay, r.id, prospects.dated)
                  const state = who ? t.opt_taken[lang].replace('{who}', who) : rival ? t.opt_also[lang].replace('{who}', rival.name) : t.opt_free[lang]
                  return <option key={r.id} value={r.id} disabled={p.placed.includes(r.id) && p.placed[k] !== r.id}>{`${r.label} — ${state}`}</option>
                })}
              </select>
            </label>
          ))}
        </div>
      )}
      {why && !p.group && <p className={taken ? 'font-semibold text-red-700 dark:text-red-400' : 'text-gray-600 dark:text-gray-400'}>{why}</p>}
      <div className="flex flex-wrap gap-2">
        {onStartBooking && !p.group && (
          <button type="button" onClick={convert} disabled={!!why || ratesLoading}
            className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-40">{t.btn_convert[lang]}</button>
        )}
        {onOpenEnquiry && (
          <button type="button" onClick={() => onOpenEnquiry(p.id)} className="px-3 py-2 rounded-lg bg-gray-200 dark:bg-gray-700 font-medium">{t.btn_open[lang]}</button>
        )}
        <button type="button" onClick={() => { save({ status: 'lost' }); close() }}
          className="px-3 py-2 rounded-lg text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40">{t.btn_lost[lang]}</button>
      </div>
    </aside>
  )
}

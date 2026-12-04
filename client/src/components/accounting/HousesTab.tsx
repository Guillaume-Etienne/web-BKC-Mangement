import { useMemo, useState } from 'react'
import type { SharedAccountingData, AccountingHandlers } from './types'
import HouseRentalForm from './HouseRentalForm'
import { bungalowStayStatus, guestUnpaid, stayRefId } from './palmeirasUtils'
import { usePalmeirasSettlements } from '../../hooks/usePalmeirasSettlements'
import PalmeirasLegend from '../palmeiras/PalmeirasLegend'
import {
  STAY_STATUSES, STAY_STATUS_CLS, STAY_STATUS_EMOJI, STAY_STATUS_TEXT, countStatuses, type StayStatus,
} from '../../utils/palmeirasStayStatus'
import { countNights, getRoomNightlyRate, fmtEur, isRoomPaidToOwner } from './utils'
import { fmtDate, todayISO } from '../../utils/dates'
import { bungalowCostPerNight } from '../../utils/exchangeRates'
import { useLanguage } from '../../contexts/LanguageContext'
import { i18n } from '../../data/i18n'

interface Props {
  data: SharedAccountingData; handlers: AccountingHandlers
  /** A bungalow card → the Palmeiras account, on that bungalow. */
  onOpenPalmeiras?: (bungalow: string) => void
}

export default function HousesTab({ data, handlers, onOpenPalmeiras }: Props) {
  const { lang } = useLanguage()
  const { accommodations, rooms, houseRentals, bookingRooms, bookings, bookingRoomPrices, seasons } = data

  const houses    = useMemo(() => accommodations.filter(a => a.type === 'house'),    [accommodations])
  const bungalows = useMemo(() => accommodations.filter(a => a.type === 'bungalow'), [accommodations])

  const currentSeason = seasons[seasons.length - 1]
  const [period, setPeriod] = useState<'all' | 'season'>('season')

  // Cards are collapsed by default: the "who rented when" lines take a lot of space.
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setOpen(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })
  // Inside an open house card, the stays sold to guests stay folded too (they
  // run to dozens of lines a season); rent periods stay visible.
  const [revenueOpen, setRevenueOpen] = useState<Set<string>>(new Set())
  const toggleRevenue = (id: string) => setRevenueOpen(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })
  const { settled } = usePalmeirasSettlements()
  const [addingFor,       setAddingFor]       = useState<string | null>(null)
  const [editingRentalId, setEditingRentalId] = useState<string | null>(null)

  // Active house with no rent period covering today → orange badge on the card.
  // Looks at ALL periods (not the season filter): « since » = end of the last one.
  const today = todayISO()
  const rentGapFor = (houseId: string): { since: string | null } | null => {
    const house = accommodations.find(a => a.id === houseId)
    if (!house?.is_active) return null
    const mine = houseRentals.filter(r => r.accommodation_id === houseId)
    if (mine.some(r => r.start_date <= today && today < r.end_date)) return null
    const past = mine.filter(r => r.end_date <= today).map(r => r.end_date).sort()
    return { since: past.length ? past[past.length - 1] : null }
  }

  // ── Per-house stats ────────────────────────────────────────────────────────
  const houseStats = useMemo(() => {
    return houses.map(house => {
      const houseRooms = rooms.filter(r => r.accommodation_id === house.id)
      const roomIds    = new Set(houseRooms.map(r => r.id))

      let rentals = houseRentals.filter(r => r.accommodation_id === house.id)
      if (period === 'season' && currentSeason) {
        rentals = rentals.filter(
          r => r.end_date >= currentSeason.start_date && r.start_date <= currentSeason.end_date
        )
      }
      const totalRentalCost = rentals.reduce((s, r) => s + r.total_cost, 0)

      const bookingLines: { bookingId: string; roomId: string; roomName: string; checkIn: string; checkOut: string; nights: number; rate: number; revenue: number }[] = []

      for (const br of bookingRooms) {
        if (!roomIds.has(br.room_id)) continue
        const booking = bookings.find(b => b.id === br.booking_id)
        if (!booking || booking.status === 'cancelled') continue
        if (period === 'season' && currentSeason) {
          if (booking.check_out <= currentSeason.start_date || booking.check_in >= currentSeason.end_date) continue
        }
        const nights  = countNights(booking.check_in, booking.check_out)
        const rate    = getRoomNightlyRate(booking.id, br.room_id, data)
        const revenue = nights * rate
        const room    = houseRooms.find(r => r.id === br.room_id)
        bookingLines.push({ bookingId: booking.id, roomId: br.room_id, roomName: room?.name ?? '?', checkIn: booking.check_in, checkOut: booking.check_out, nights, rate, revenue })
      }
      bookingLines.sort((a, b) => b.checkIn.localeCompare(a.checkIn))

      const totalRevenue = bookingLines.reduce((s, l) => s + l.revenue, 0)
      const balance      = totalRevenue - totalRentalCost

      return { house, houseRooms, rentals, totalRentalCost, bookingLines, totalRevenue, balance }
    })
  }, [houses, rooms, houseRentals, bookingRooms, bookings, period, currentSeason, data])

  // ── Per-bungalow stats ─────────────────────────────────────────────────────
  const bungStats = useMemo(() => {
    return bungalows.map(bung => {
      const bungRooms = rooms.filter(r => r.accommodation_id === bung.id)
      const roomIds   = new Set(bungRooms.map(r => r.id))
      const costRate  = bungalowCostPerNight(bung, todayISO(), data.eurMznRates, data.eurMznRate)

      const bookingLines: { bookingId: string; bookingNumber: number; clientName: string; checkIn: string; checkOut: string; nights: number; costRate: number; sellRate: number; revenue: number; cost: number; margin: number; status: StayStatus; unpaid: boolean; provisional: boolean }[] = []

      for (const br of bookingRooms) {
        if (!roomIds.has(br.room_id)) continue
        const booking = bookings.find(b => b.id === br.booking_id)
        if (!booking || booking.status === 'cancelled') continue
        if (period === 'season' && currentSeason) {
          if (booking.check_out <= currentSeason.start_date || booking.check_in >= currentSeason.end_date) continue
        }
        const nights   = countNights(booking.check_in, booking.check_out)
        const sellRate = bookingRoomPrices.find(p => p.booking_id === br.booking_id && p.room_id === br.room_id)?.price_per_night ?? 0
        // Paid to Palmeiras directly: neither our revenue nor our cost.
        const direct   = isRoomPaidToOwner(br.booking_id, br.room_id, data)
        const revenue  = direct ? 0 : sellRate * nights
        const lineCost = bungalowCostPerNight(bung, booking.check_in, data.eurMznRates, data.eurMznRate)
        const cost     = direct ? 0 : lineCost * nights
        const client   = data.clients.find(c => c.id === booking.client_id)
        bookingLines.push({
          bookingId:  booking.id,
          bookingNumber: booking.booking_number,
          status:     bungalowStayStatus(data, booking, br.room_id, undefined, settled.get(stayRefId(booking.id, br.room_id)) ?? null),
          unpaid:     guestUnpaid(booking, data),
          provisional: booking.status === 'provisional',
          clientName: client ? `${client.first_name} ${client.last_name}` : `#${booking.booking_number}`,
          checkIn:    booking.check_in,
          checkOut:   booking.check_out,
          nights, costRate: lineCost, sellRate, revenue, cost,
          margin:     revenue - cost,
        })
      }
      bookingLines.sort((a, b) => b.checkIn.localeCompare(a.checkIn))

      const totalRevenue = bookingLines.reduce((s, l) => s + l.revenue, 0)
      const totalCost    = bookingLines.reduce((s, l) => s + l.cost, 0)
      const totalMargin  = totalRevenue - totalCost

      const counts = countStatuses(bookingLines.map(l => l.status))
      return { bung, costRate, bookingLines, totalRevenue, totalCost, totalMargin, counts }
    })
  }, [bungalows, rooms, bookingRooms, bookings, bookingRoomPrices, period, currentSeason, data, settled])

  const grandHouseRent    = houseStats.reduce((s, h) => s + h.totalRentalCost, 0)
  const grandHouseRevenue = houseStats.reduce((s, h) => s + h.totalRevenue, 0)
  const grandBungRevenue  = bungStats.reduce((s, b) => s + b.totalRevenue, 0)
  const grandBungCost     = bungStats.reduce((s, b) => s + b.totalCost, 0)
  const grandRevenue      = grandHouseRevenue + grandBungRevenue
  const grandCost         = grandHouseRent + grandBungCost
  const grandBalance      = grandRevenue - grandCost

  const allIds = useMemo(() => [...houses, ...bungalows].map(a => a.id), [houses, bungalows])
  const allOpen = allIds.length > 0 && allIds.every(id => open.has(id))

  const chevron = (isOpen: boolean) => (
    <span aria-hidden className={`inline-block text-gray-400 dark:text-gray-500 text-xs transition-transform ${isOpen ? 'rotate-90' : ''}`}>▶</span>
  )

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Period selector */}
        <div className="flex gap-1 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 p-1 w-fit">
          {([
            { id: 'season', label: i18n.accounting.palm_season_label[lang].replace('{label}', currentSeason?.label ?? '') },
            { id: 'all',    label: i18n.common.period_all_time[lang] },
          ] as { id: 'all' | 'season'; label: string }[]).map(opt => (
            <button key={opt.id} onClick={() => setPeriod(opt.id)}
              className={`px-4 py-1.5 rounded text-sm font-medium transition-colors ${
                period === opt.id ? 'bg-blue-600 text-white' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}>
              {opt.label}
            </button>
          ))}
        </div>
        {allIds.length > 0 && (
          <button type="button" onClick={() => setOpen(allOpen ? new Set() : new Set(allIds))}
            className="text-sm text-blue-600 dark:text-blue-400 hover:underline">
            {allOpen ? i18n.accounting.ht_collapse_all[lang] : i18n.accounting.ht_expand_all[lang]}
          </button>
        )}
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-red-400 dark:text-red-300 mb-1">{i18n.accounting.ht_total_costs[lang]}</p>
          <p className="text-xl font-bold text-red-700 dark:text-red-400">− {fmtEur(grandCost)}</p>
          <p className="text-xs text-red-400 dark:text-red-300 mt-0.5">{i18n.accounting.tab_houses[lang]}: {fmtEur(grandHouseRent)} · {i18n.accounting.label_bungalows[lang]}: {fmtEur(grandBungCost)}</p>
        </div>
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400 dark:text-emerald-300 mb-1">{i18n.accounting.ht_booking_revenue[lang]}</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400">+ {fmtEur(grandRevenue)}</p>
          <p className="text-xs text-emerald-400 dark:text-emerald-300 mt-0.5">{i18n.accounting.tab_houses[lang]}: {fmtEur(grandHouseRevenue)} · {i18n.accounting.label_bungalows[lang]}: {fmtEur(grandBungRevenue)}</p>
        </div>
        <div className={`border rounded-xl p-4 ${grandBalance >= 0 ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900' : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900'}`}>
          <p className={`text-xs font-semibold uppercase tracking-wide mb-1 ${grandBalance >= 0 ? 'text-emerald-400 dark:text-emerald-300' : 'text-red-400 dark:text-red-300'}`}>{i18n.accounting.ht_balance[lang]}</p>
          <p className={`text-xl font-bold ${grandBalance >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
            {grandBalance >= 0 ? '+' : ''}{fmtEur(grandBalance)}
          </p>
        </div>
      </div>

      {/* ── Houses section ─────────────────────────────────────────────────── */}
      {houses.length > 0 && (
        <div>
          <h2 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">{i18n.accounting.ht_houses_header[lang]}</h2>
          <div className="space-y-4">
            {houseStats.map(({ house, rentals, totalRentalCost, bookingLines, totalRevenue, balance }) => {
              const isOpen = open.has(house.id)
              const revOpen = revenueOpen.has(house.id)
              const rentGap = rentGapFor(house.id)
              return (
              <div key={house.id} className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden">
                <button type="button" onClick={() => toggle(house.id)} aria-expanded={isOpen}
                  className={`w-full text-left px-5 py-4 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700/60 flex flex-wrap items-center justify-between gap-2 ${isOpen ? 'border-b' : ''}`}>
                  <div className="flex items-center gap-3">
                    {chevron(isOpen)}
                    <h3 className="font-semibold text-gray-800 dark:text-gray-200">{house.name}</h3>
                    {!house.is_active && <span className="text-xs text-gray-400 dark:text-gray-400">{i18n.accounting.ht_inactive[lang]}</span>}
                    <span className="text-xs text-gray-400 dark:text-gray-400">
                      {i18n.accounting.ht_rentals_count[lang].replace('{n}', String(rentals.length))} · {i18n.accounting.ht_stays_count[lang].replace('{n}', String(bookingLines.length))}
                    </span>
                    {rentGap && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300">
                        {rentGap.since
                          ? i18n.accounting.ht_no_rent_since[lang].replace('{date}', fmtDate(rentGap.since))
                          : i18n.accounting.ht_no_rent_recorded[lang]}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-6 text-sm">
                    <span className="text-red-600 dark:text-red-400 font-medium">{i18n.accounting.ht_rent_label[lang]}: − {fmtEur(totalRentalCost)}</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">{i18n.accounting.ht_revenue_col[lang]}: + {fmtEur(totalRevenue)}</span>
                    <span className={`font-bold ${balance >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                      {balance >= 0 ? '+' : ''}{fmtEur(balance)}
                    </span>
                  </div>
                </button>
                {isOpen && <div className="divide-y divide-gray-100 dark:divide-gray-800">
                  {/* Rental periods (what we pay the owner) — full width, always shown */}
                  <div>
                    <div className="px-4 py-3 border-b flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{i18n.accounting.ht_rental_periods[lang]}</h4>
                      {addingFor !== house.id && (
                        <button type="button" onClick={() => { setAddingFor(house.id); setEditingRentalId(null) }}
                          className="text-xs px-2.5 py-1 rounded-lg bg-blue-600 text-white hover:bg-blue-700 font-medium transition-colors">
                          + {i18n.accounting.ht_add_rental[lang]}
                        </button>
                      )}
                    </div>
                    {addingFor === house.id && (
                      <div className="m-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl p-4">
                        <HouseRentalForm houses={[house]} rentals={houseRentals}
                          onSave={r => { handlers.addHouseRental(r); setAddingFor(null) }}
                          onCancel={() => setAddingFor(null)} />
                      </div>
                    )}
                    {rentals.length === 0 ? (
                      <p className="px-4 py-6 text-gray-400 dark:text-gray-400 text-sm text-center">{i18n.accounting.ht_no_rental_periods[lang].replace('{season}', period === 'season' ? i18n.accounting.ht_this_season[lang] : '')}</p>
                    ) : (
                      <div className="overflow-x-auto"><table className="w-full text-sm">
                        <thead className="bg-gray-50 dark:bg-gray-800 border-b">
                          <tr>
                            <th className="px-2 sm:px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">{i18n.accounting.ht_from_col[lang]}</th>
                            <th className="px-2 sm:px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">{i18n.accounting.ht_to_col[lang]}</th>
                            <th className="px-2 sm:px-4 py-2 text-right text-xs font-semibold text-red-400 dark:text-red-300">{i18n.accounting.ht_cost_eur_col[lang]}</th>
                            <th className="px-2 sm:px-4 py-2 text-left text-xs font-semibold text-gray-400 dark:text-gray-400">{i18n.common.label_notes[lang]}</th>
                            <th className="px-2 sm:px-4 py-2" />
                          </tr>
                        </thead>
                        <tbody>
                          {[...rentals].sort((a, b) => b.start_date.localeCompare(a.start_date)).map(r => editingRentalId === r.id ? (
                            <tr key={r.id} className="border-b last:border-0">
                              <td colSpan={5} className="p-3">
                                <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl p-4">
                                  <HouseRentalForm houses={[house]} rentals={houseRentals} initial={r}
                                    onSave={u => { handlers.updateHouseRental(u); setEditingRentalId(null) }}
                                    onCancel={() => setEditingRentalId(null)} />
                                </div>
                              </td>
                            </tr>
                          ) : (
                            <tr key={r.id} className="border-b last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800">
                              <td className="px-2 sm:px-4 py-2 text-gray-700 dark:text-gray-300 whitespace-nowrap">{fmtDate(r.start_date)}</td>
                              <td className="px-2 sm:px-4 py-2 text-gray-700 dark:text-gray-300 whitespace-nowrap">{fmtDate(r.end_date)}</td>
                              <td className="px-2 sm:px-4 py-2 text-right text-red-600 dark:text-red-400 font-medium">− {fmtEur(r.total_cost)}</td>
                              <td className="px-2 sm:px-4 py-2 text-gray-400 dark:text-gray-400 text-xs truncate max-w-[220px]">{r.notes ?? ''}</td>
                              <td className="px-2 sm:px-4 py-2 text-right whitespace-nowrap">
                                <button type="button" onClick={() => { setEditingRentalId(r.id); setAddingFor(null) }} title={i18n.accounting.ex_edit_house_rental[lang]}
                                  className="text-xs px-2 py-1 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors">
                                  ✏️
                                </button>
                                <button type="button" onClick={() => handlers.deleteHouseRental(r.id)} title={i18n.accounting.ex_delete_house_rental[lang]}
                                  className="ml-1 text-gray-300 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400 transition-colors text-lg leading-none">×</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table></div>
                    )}
                  </div>
                  {/* Booking revenue (stays sold to guests) — folded by default */}
                  <div>
                    <button type="button" onClick={() => toggleRevenue(house.id)} aria-expanded={revOpen}
                      className={`w-full text-left px-4 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-gray-50 dark:hover:bg-gray-800 ${revOpen ? 'border-b' : ''}`}>
                      <span className="flex items-center gap-2">
                        {chevron(revOpen)}
                        <span className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{i18n.accounting.ht_booking_revenue[lang]}</span>
                        <span className="text-xs text-gray-400 dark:text-gray-400">{i18n.accounting.ht_stays_count[lang].replace('{n}', String(bookingLines.length))}</span>
                      </span>
                      <span className="text-sm text-emerald-700 dark:text-emerald-400 font-medium">+ {fmtEur(totalRevenue)}</span>
                    </button>
                    {revOpen && (bookingLines.length === 0 ? (
                      <p className="px-4 py-6 text-gray-400 dark:text-gray-400 text-sm text-center">{i18n.accounting.ht_no_bookings[lang].replace('{season}', period === 'season' ? i18n.accounting.ht_this_season[lang] : '')}</p>
                    ) : (
                      <div className="overflow-x-auto"><table className="w-full text-sm">
                        <thead className="bg-gray-50 dark:bg-gray-800 border-b">
                          <tr>
                            <th className="px-2 sm:px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">{i18n.accounting.ht_room_col[lang]}</th>
                            <th className="px-2 sm:px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">{i18n.accounting.palm_period_col[lang]}</th>
                            <th className="px-2 sm:px-4 py-2 text-right text-xs font-semibold text-gray-400 dark:text-gray-400">{i18n.accounting.palm_nights_col[lang]}</th>
                            <th className="px-2 sm:px-4 py-2 text-right text-xs font-semibold text-gray-400 dark:text-gray-400">{i18n.accounting.ht_rate_col[lang]}</th>
                            <th className="px-2 sm:px-4 py-2 text-right text-xs font-semibold text-emerald-500 dark:text-emerald-400">{i18n.accounting.ht_revenue_col[lang]}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {bookingLines.map((line, i) => (
                            <tr key={`${line.bookingId}-${line.roomId}-${i}`} className="border-b last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800">
                              <td className="px-2 sm:px-4 py-2 font-medium text-gray-700 dark:text-gray-300">{line.roomName}</td>
                              <td className="px-2 sm:px-4 py-2 text-gray-500 dark:text-gray-400 text-xs whitespace-nowrap">{line.checkIn} → {line.checkOut}</td>
                              <td className="px-2 sm:px-4 py-2 text-right text-gray-500 dark:text-gray-400">{line.nights}</td>
                              <td className="px-2 sm:px-4 py-2 text-right text-gray-400 dark:text-gray-400 text-xs">{fmtEur(line.rate)}/n</td>
                              <td className="px-2 sm:px-4 py-2 text-right text-emerald-700 dark:text-emerald-400 font-medium">+ {fmtEur(line.revenue)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table></div>
                    ))}
                  </div>
                </div>}
              </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Bungalows section ──────────────────────────────────────────────── */}
      {bungalows.length > 0 && (
        <div>
          <h2 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">{i18n.accounting.ht_bungalows_header[lang]}</h2>
          <div className="space-y-4">
            {bungStats.map(({ bung, costRate, bookingLines, totalRevenue, totalCost, totalMargin, counts }) => {
              const isOpen = open.has(bung.id)
              return (
              <div key={bung.id} className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden">
                <button type="button" onClick={() => toggle(bung.id)} aria-expanded={isOpen}
                  className={`w-full text-left px-5 py-4 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700/60 flex flex-wrap items-center justify-between gap-2 ${isOpen ? 'border-b' : ''}`}>
                  <div className="flex items-center gap-3">
                    {chevron(isOpen)}
                    <h3 className="font-semibold text-gray-800 dark:text-gray-200">{bung.name}</h3>
                    <span className="text-xs text-gray-400 dark:text-gray-400">{i18n.accounting.ht_cost_per_night[lang].replace('{rate}', fmtEur(costRate))}</span>
                    {!bung.is_active && <span className="text-xs text-gray-400 dark:text-gray-400">{i18n.accounting.ht_inactive[lang]}</span>}
                    <span className="text-xs text-gray-400 dark:text-gray-400">
                      {i18n.accounting.ht_stays_count[lang].replace('{n}', String(bookingLines.length))}
                    </span>
                    {/* « 🟠 2 · 🔴 1 »: what is still open with the Palmeiras, at a glance */}
                    {bookingLines.length > 0 && (
                      <span className="text-xs text-gray-600 dark:text-gray-300 whitespace-nowrap"
                        title={STAY_STATUSES.filter(st => counts[st]).map(st => `${counts[st]} × ${STAY_STATUS_TEXT[lang].long[st]}`).join('\n')}>
                        {STAY_STATUSES.filter(st => counts[st]).map(st => `${STAY_STATUS_EMOJI[st]} ${counts[st]}`).join(' · ')}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-6 text-sm">
                    <span className="text-red-600 dark:text-red-400 font-medium">{i18n.accounting.ht_cost_label[lang]}: − {fmtEur(totalCost)}</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">{i18n.accounting.ht_revenue_col[lang]}: + {fmtEur(totalRevenue)}</span>
                    <span className={`font-bold ${totalMargin >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                      {i18n.accounting.ht_margin_label[lang]}: {totalMargin >= 0 ? '+' : ''}{fmtEur(totalMargin)}
                    </span>
                  </div>
                </button>
                {isOpen && (bookingLines.length === 0 ? (
                  <p className="px-4 py-6 text-gray-400 dark:text-gray-400 text-sm text-center">{i18n.accounting.ht_no_bookings[lang].replace('{season}', period === 'season' ? i18n.accounting.ht_this_season[lang] : '')}</p>
                ) : (<>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-gray-100 dark:border-gray-800">
                    <PalmeirasLegend lang={lang} guestUnpaid only={STAY_STATUSES.filter(st => counts[st])} />
                    {onOpenPalmeiras && (
                      <button type="button" onClick={() => onOpenPalmeiras(bung.name)}
                        className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap">{i18n.accounting.palm_open_in_account[lang]}</button>
                    )}
                  </div>
                  <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead className="bg-gray-50 dark:bg-gray-800 border-b">
                      <tr>
                        <th className="px-2 sm:px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">{i18n.accounting.palm_client_col[lang]}</th>
                        <th className="px-2 sm:px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">{i18n.accounting.ht_palmeiras_status_col[lang]}</th>
                        <th className="px-2 sm:px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">{i18n.accounting.palm_period_col[lang]}</th>
                        <th className="px-2 sm:px-4 py-2 text-right text-xs font-semibold text-gray-400 dark:text-gray-400">{i18n.accounting.palm_nights_col[lang]}</th>
                        <th className="px-2 sm:px-4 py-2 text-right text-xs font-semibold text-red-400 dark:text-red-300">{i18n.accounting.palm_cost_col[lang]}</th>
                        <th className="px-2 sm:px-4 py-2 text-right text-xs font-semibold text-emerald-500 dark:text-emerald-400">{i18n.accounting.palm_sell_col[lang]}</th>
                        <th className="px-2 sm:px-4 py-2 text-right text-xs font-semibold text-blue-500 dark:text-blue-400">{i18n.accounting.palm_margin_col[lang]}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bookingLines.map((line, i) => (
                        <tr key={`${line.bookingId}-${i}`} className={`border-b last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800 ${STAY_STATUS_CLS[line.status].row}`}>
                          <td className="px-2 sm:px-4 py-2 font-medium text-gray-700 dark:text-gray-300">
                            <span className="text-xs text-gray-400 dark:text-gray-500 mr-1">#{line.bookingNumber}</span>{line.clientName}
                            {line.provisional && <span className="ml-1.5 text-[11px] text-yellow-700 dark:text-yellow-400">({i18n.accounting.ht_provisional[lang]})</span>}
                          </td>
                          <td className="px-2 sm:px-4 py-2">
                            <span className={`px-1.5 py-0.5 rounded text-[11px] whitespace-nowrap ${STAY_STATUS_CLS[line.status].pill}`}>{STAY_STATUS_TEXT[lang].short[line.status]}</span>
                            {line.unpaid && <span className="ml-1.5 text-[11px] whitespace-nowrap text-amber-700 dark:text-amber-400" title={STAY_STATUS_TEXT[lang].guestUnpaidLong}>{STAY_STATUS_TEXT[lang].guestUnpaid}</span>}
                          </td>
                          <td className="px-2 sm:px-4 py-2 text-gray-500 dark:text-gray-400 text-xs whitespace-nowrap">{line.checkIn} → {line.checkOut}</td>
                          <td className="px-2 sm:px-4 py-2 text-right text-gray-500 dark:text-gray-400">{line.nights}</td>
                          <td className="px-2 sm:px-4 py-2 text-right text-red-500 dark:text-red-400">{fmtEur(line.costRate)}</td>
                          <td className="px-2 sm:px-4 py-2 text-right text-emerald-600 dark:text-emerald-400">{fmtEur(line.sellRate)}</td>
                          <td className={`px-4 py-2 text-right font-semibold ${line.margin >= 0 ? 'text-blue-700 dark:text-blue-400' : 'text-red-700 dark:text-red-400'}`}>
                            {line.margin >= 0 ? '+' : ''}{fmtEur(line.margin)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                </>))}
              </div>
              )
            })}
          </div>
        </div>
      )}

      {houses.length === 0 && bungalows.length === 0 && (
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-8 text-center text-gray-400 dark:text-gray-400 text-sm">
          {i18n.accounting.ht_no_accommodations[lang]}
        </div>
      )}

    </div>
  )
}

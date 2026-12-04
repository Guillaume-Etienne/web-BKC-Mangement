import { useState } from 'react'
import type { Accommodation, HouseRental } from '../../types/database'
import { fmtEur } from './utils'
import { todayISO, fmtDate } from '../../utils/dates'
import { useLanguage } from '../../contexts/LanguageContext'
import { i18n } from '../../data/i18n'

// ── Add house rental form (module-scope) ─────────────────────────────────────
// Même table que Management → Accommodations (`house_rentals`) : une période de
// location y ouvre AUSSI la maison aux réservations. Pré-rempli dans la
// continuité de la dernière période de la maison choisie (loyer du mois suivant).
function plusOneMonthISO(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCMonth(d.getUTCMonth() + 1)
  return d.toISOString().slice(0, 10)
}
interface RentalFormProps {
  /** Une seule maison = maison fixée (pas de menu) — carte de Compta → Houses */
  houses:  Accommodation[]
  rentals: HouseRental[]
  /** Présent = modification de cette période (rien n'est pré-calculé) */
  initial?: HouseRental
  onSave: (r: HouseRental) => void
  onCancel: () => void
}
export default function HouseRentalForm({ houses, rentals, initial, onSave, onCancel }: RentalFormProps) {
  const { lang } = useLanguage()
  // La période en cours de modification ne se chevauche pas elle-même.
  const others = initial ? rentals.filter(r => r.id !== initial.id) : rentals
  const nextStart = (accId: string) =>
    others.filter(r => r.accommodation_id === accId)
      .reduce<string | null>((max, r) => (!max || r.end_date > max ? r.end_date : max), null)
    ?? todayISO()
  const firstId = initial?.accommodation_id ?? houses[0]?.id ?? ''
  const [houseId,   setHouseId]   = useState(firstId)
  const [startDate, setStartDate] = useState(() => initial?.start_date ?? nextStart(firstId))
  const [endDate,   setEndDate]   = useState(() => initial?.end_date ?? plusOneMonthISO(nextStart(firstId)))
  const [cost,      setCost]      = useState(initial ? String(initial.total_cost) : '')
  const [notes,     setNotes]     = useState(initial?.notes ?? '')

  const pickHouse = (id: string) => {
    setHouseId(id)
    if (initial) return          // en modification, on garde les dates saisies
    const s = nextStart(id)
    setStartDate(s)
    setEndDate(plusOneMonthISO(s))
  }

  // Deux périodes qui se chevauchent sur une même maison = loyer compté deux
  // fois. Bornes en « check-out » : 23/10→23/11 puis 23/11→23/12 se suivent.
  const overlap = others.find(r =>
    r.accommodation_id === houseId && startDate < r.end_date && endDate > r.start_date)
  const datesBad = !!startDate && !!endDate && endDate <= startDate
  const amt = parseFloat(cost)
  const canSubmit = !!houseId && !!startDate && !!endDate && !datesBad && !overlap && !isNaN(amt) && amt >= 0

  const submit = () => {
    if (!canSubmit) return
    onSave({
      id: initial?.id ?? crypto.randomUUID(),
      accommodation_id: houseId,
      start_date: startDate,
      end_date:   endDate,
      total_cost: Math.round(amt * 100) / 100,
      notes:      notes.trim() || null,
    })
  }

  const input = 'w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 dark:bg-gray-900 dark:text-gray-200'
  return (
    <div className="space-y-4">
      <p className="font-semibold text-blue-800 dark:text-blue-400">
        {initial ? i18n.accounting.ex_edit_house_rental[lang] : i18n.accounting.ex_new_house_rental[lang]}
      </p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div>
          <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.accounting.ex_house[lang]}</label>
          {houses.length === 1 ? (
            <p className="px-3 py-2 text-sm font-medium text-gray-800 dark:text-gray-200">{houses[0].name}</p>
          ) : (
            <select value={houseId} onChange={e => pickHouse(e.target.value)} className={input}>
              {houses.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          )}
        </div>
        <div>
          <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.accounting.ex_rental_from[lang]}</label>
          <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={input} />
        </div>
        <div>
          <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.accounting.ex_rental_to[lang]}</label>
          <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className={input} />
        </div>
        <div>
          <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.accounting.ex_rental_total_cost[lang]}</label>
          <input type="number" min="0" step="0.01" value={cost} onChange={e => setCost(e.target.value)}
            placeholder="0.00" className={input} />
        </div>
      </div>
      <div>
        <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">{i18n.accounting.ex_rental_notes[lang]}</label>
        <input type="text" value={notes} onChange={e => setNotes(e.target.value)} className={input} />
      </div>
      {datesBad && <p className="text-xs text-red-600 dark:text-red-400">{i18n.accounting.ex_rental_end_after[lang]}</p>}
      {overlap && (
        <p className="text-xs text-red-600 dark:text-red-400">
          {i18n.accounting.ex_rental_overlap[lang].replace('{range}', `${fmtDate(overlap.start_date)} → ${fmtDate(overlap.end_date)} (${fmtEur(overlap.total_cost)})`)}
        </p>
      )}
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {initial ? i18n.accounting.ex_rental_edit_hint[lang] : i18n.accounting.ex_rental_hint[lang]}
      </p>
      <div className="flex gap-2 justify-end">
        <button onClick={onCancel}
          className="px-4 py-2 text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors">
          {i18n.common.btn_cancel[lang]}
        </button>
        <button onClick={submit} disabled={!canSubmit}
          className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed">
          {initial ? i18n.common.btn_save[lang] : i18n.accounting.ex_add_house_rental[lang]}
        </button>
      </div>
    </div>
  )
}

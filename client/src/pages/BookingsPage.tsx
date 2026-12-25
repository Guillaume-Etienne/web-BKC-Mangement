import { Fragment, useState, useEffect, useRef } from 'react'
import { whatBlocksDelete, deleteErrorMessage } from '../utils/deleteGuard'
import { supabase } from '../lib/supabase'
import { useLanguage } from '../contexts/LanguageContext'
import { i18n } from '../data/i18n'
import { useClients } from '../hooks/useClients'
import { useBookings, useBookingRooms, useBookingRoomPrices, useBookingParticipants } from '../hooks/useBookings'
import { useAccommodations, useRooms } from '../hooks/useAccommodations'
import { useTaxiDrivers, useTaxiTrips } from '../hooks/useTaxis'
import { useAgencies } from '../hooks/useAgencies'
import { useTable } from '../hooks/useSupabase'
import { referralLabel } from '../utils/referral'
import type { Booking, BookingParticipant, BookingRoom, BookingStatus, Client, Room, Accommodation, HouseRental, KiteLevel, RoomRate, PriceItem, TaxiDriver, TaxiTrip, TaxiPricingDefaults, Lesson, EquipmentRental, Payment, ExternalAccommodationBooking, Agency, Enquiry, EnquirySource, Lang } from '../types/database'
import { deriveActivityCounts, activityCountColumns } from '../utils/bookingActivity'
import { getFullHouseRate, getBaseNightlyRate } from '../utils/roomPricing'
import { getConfiguredRate, agencyMarker } from '../components/accounting/utils'
import { todayISO, fmtDate } from '../utils/dates'
import { FALLBACK_TAXI_PRICING } from '../utils/taxiPricing'
import { getMissingFields, MISSING_LABELS, visaDatesProblem, taxiOffStay } from '../utils/bookingCompleteness'
import EnquiryOriginPanel from '../components/enquiries/EnquiryOriginPanel'
import { intentGaps } from '../utils/intentGap'
import { relationshipFlagLabels, relationshipFlagIcons, relationshipFlagColors } from '../utils/clientRelationshipFlag'
import { linkedBookingBadge } from '../utils/linkedBooking'
import { isDayVisitor } from '../utils/dayVisitor'
import ClientShareLink from '../components/common/ClientShareLink'
import { isTravelBy, travelToStore, type TravelBy } from '../utils/travelMode'
import Modal from '../components/common/Modal'
import { notifyError, notifyInfo } from '../lib/notify'
import { askConfirm } from '../lib/confirm'
import type { QuoteBookingStart } from '../utils/quoteToBooking'
import { linkQuoteToBooking } from '../components/quotes/quoteActions'
import NumInput from '../components/common/NumInput'
import { changedFields, editedParts, shouldCreateTransfer } from '../utils/bookingEdits'

// ─── Types ────────────────────────────────────────────────────────────────────

/** What a stay in an externally-billed place costs us and earns us. Two figures
 *  and not one: the margin on these places is the whole point of tracking them. */
interface ExternalStayAmounts { cost: number; sell: number }

interface WizardData {
  // Step 1 – Client
  client_id: string
  // new client inline
  new_client_first_name: string
  new_client_last_name: string
  new_client_email: string
  new_client_phone: string
  new_client_nationality: string
  new_client_kite_level: KiteLevel | ''
  // Referred by a partner agency (Fun&Fly & co.) — foundations only, posed 2026-08-16.
  // Doesn't change billing yet: the wizard still charges the client normally.
  // Just tags the booking so Phase 3+ (consumption, client-side hiding) has
  // something to hang off. '' = direct booking, no agency.
  agency_id: string
  /** Same family, staggered arrival/departure — this booking joins the stay of
   *  another one instead of stretching its own dates to cover everyone.
   *  '' = not part of a linked stay. See `bookings.linked_booking_id`. */
  linked_booking_id: string
  /** An enquiry_sources id, or the literal 'other'. '' = never asked. */
  source_id: string
  /** The free line, only when the choice is 'other'. */
  referral_source: string
  // Step 2 – Stay
  check_in: string
  check_out: string
  visa_entry_date: string
  visa_exit_date: string
  room_ids: string[]
  room_prices: Record<string, number>
  // Stays in a place we don't price ourselves (`accommodations.external_billing`,
  // e.g. San Martinho): one flat amount for the whole stay, never a nightly rate —
  // moving a departure date must not silently re-price what was agreed with the
  // hotel. Keyed by accommodation id: taking two spots there is still one stay,
  // one bill. `cost` is what we pay them, `sell` what the guest is charged.
  external_stays: Record<string, ExternalStayAmounts>
  status: BookingStatus
  // Step 3 – Guests
  participants: ParticipantData[]
  /** Ids of the guests the form was opened with. Saving only ever deletes among
   *  these: a guest row the form never saw is not the user's to remove. */
  loaded_participant_ids: string[]
  couples_count: number
  children_count: number
  // Step 4 – Transport
  arrival_time: string
  departure_time: string
  /** '' = not asked (older bookings). See utils/travelMode.ts. */
  arrival_by: TravelBy | ''
  arrival_detail: string
  departure_by: TravelBy | ''
  departure_detail: string
  /** The booking was read with these columns present (after 2026-11-08b). */
  travel_columns: boolean
  taxi_arrival: boolean
  taxi_departure: boolean
  /** Editing: "Create transfer" was pressed for a leg ticked long ago with no trip. */
  create_arrival_trip: boolean
  create_departure_trip: boolean
  taxi_driver_id: string | null  // pre-assigned driver for auto-created trips
  /** €/trip agreed in a quote (step 3, 2026-12-10); null = the usual tariff. */
  taxi_price_eur: number | null
  luggage_count: number
  boardbag_count: number
  // Step 5 – KiteCenter — activity is per-traveler (see ParticipantData flags).
  // The booking num_* counters are derived from those flags via deriveActivityCounts().
  center_access_rate: number // €/day per center-access (own-gear) person
  // Step 6 – Payment
  amount_paid: number
  notes: string
}

const EMPTY_WIZARD: WizardData = {
  client_id: '',
  new_client_first_name: '', new_client_last_name: '', new_client_email: '',
  new_client_phone: '', new_client_nationality: '', new_client_kite_level: '',
  agency_id: '', linked_booking_id: '', source_id: '', referral_source: '',
  check_in: '', check_out: '', visa_entry_date: '', visa_exit_date: '', room_ids: [], room_prices: {},
  external_stays: {}, status: 'provisional',
  participants: [], loaded_participant_ids: [], couples_count: 0, children_count: 0,
  arrival_time: '', departure_time: '',
  arrival_by: '', arrival_detail: '', departure_by: '', departure_detail: '', travel_columns: false,
  taxi_arrival: false, taxi_departure: false, create_arrival_trip: false, create_departure_trip: false, taxi_driver_id: null, taxi_price_eur: null,
  luggage_count: 0, boardbag_count: 0,
  // Filled from Options → Pricing when the wizard opens: the rate used to be a 5
  // hardcoded here, which nobody could change without a developer.
  center_access_rate: 0,
  amount_paid: 0, notes: '',
}

// ─── Step indicator ───────────────────────────────────────────────────────────

function getSteps(lang: Lang) {
  return [
    { n: 1, icon: '👤', label: i18n.bookings.step_client[lang] },
    { n: 2, icon: '🏠', label: i18n.bookings.step_stay[lang] },
    { n: 3, icon: '👥', label: i18n.bookings.step_guests[lang] },
    { n: 4, icon: '🚕', label: i18n.bookings.step_transport[lang] },
    { n: 5, icon: '🏄', label: i18n.bookings.step_kitecenter[lang] },
    { n: 6, icon: '💰', label: i18n.bookings.step_payment[lang] },
  ]
}

interface StepBarProps { current: number; onGoto: (n: number) => void; maxReached: number; lang: Lang }
function StepBar({ current, onGoto, maxReached, lang }: StepBarProps) {
  const STEPS = getSteps(lang)
  return (
    <div className="flex items-center gap-1 overflow-x-auto pb-1">
      {STEPS.map((s, i) => {
        const done = s.n < current
        const active = s.n === current
        const reachable = s.n <= maxReached
        return (
          <div key={s.n} className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => reachable && onGoto(s.n)}
              className={`flex flex-col items-center gap-0.5 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors
                ${active ? 'bg-blue-600 text-white' : done ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 hover:bg-blue-200 dark:hover:bg-blue-800' : reachable ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700' : 'bg-gray-50 dark:bg-gray-800 text-gray-300 dark:text-gray-500 cursor-default'}`}
            >
              <span>{done ? '✓' : s.icon}</span>
              <span className="hidden sm:block">{s.label}</span>
            </button>
            {i < STEPS.length - 1 && <div className={`w-3 h-px ${done ? 'bg-blue-300' : 'bg-gray-200 dark:bg-gray-700'}`} />}
          </div>
        )
      })}
    </div>
  )
}


// ─── Field helpers ────────────────────────────────────────────────────────────

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{label}</label>
      {children}
      {hint && <p className="text-xs text-gray-400 dark:text-gray-400 mt-0.5">{hint}</p>}
    </div>
  )
}

const inputCls = 'w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
const numCls = 'w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-center'

/** How the guest comes / leaves (2026-11-08): mode + flight number, or their
 *  words for "other". Typing a number with no mode chosen means a flight. */
function TravelFields({ label, by, detail, onChange }: {
  label: string; by: TravelBy | ''; detail: string; onChange: (by: TravelBy | '', detail: string) => void
}) {
  return (
    <Field label={label}>
      <div className="flex gap-2">
        <select value={by} aria-label={`${label} — how`} className={`${inputCls} w-auto`}
          onChange={e => { const v = e.target.value as TravelBy | ''; onChange(v, v === 'car' ? '' : detail) }}>
          <option value="">—</option>
          <option value="flight">✈️ Flight</option>
          <option value="car">🚗 Car</option>
          <option value="other">📝 Other</option>
        </select>
        {by !== 'car' && (
          <input value={detail} className={inputCls} autoComplete="off" spellCheck={false}
            placeholder={by === 'other' ? 'How? (bus, already in Mozambique…)' : 'Flight no. (e.g. TM 302)'}
            onChange={e => onChange(by || 'flight', e.target.value)} />
        )}
      </div>
    </Field>
  )
}

/** Travel columns to write. Left out while nothing is said and the booking was
 *  read without them: naming a column the database does not have yet makes
 *  PostgREST reject the WHOLE save (2026-11-08b not passed). */
function travelPatch(d: WizardData) {
  const said = d.arrival_by || d.arrival_detail.trim() || d.departure_by || d.departure_detail.trim()
  if (!said && !d.travel_columns) return {}
  const a = travelToStore(d.arrival_by || null, d.arrival_detail)
  const r = travelToStore(d.departure_by || null, d.departure_detail)
  return { arrival_by: a.by, arrival_detail: a.detail, departure_by: r.by, departure_detail: r.detail }
}

/** Search-as-you-type picker for "Part of another stay": matches on client name or #number. */
function LinkedBookingPicker({ value, onChange, bookings, clients, excludeId }: {
  value: string
  onChange: (id: string) => void
  bookings: Booking[]
  clients: Client[]
  excludeId: string | null
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)

  const label = (b: Booking) => {
    const c = clients.find(c => c.id === b.client_id)
    return `#${String(b.booking_number).padStart(3, '0')} — ${c?.first_name ?? ''} ${c?.last_name ?? ''} (${fmtDate(b.check_in)} → ${fmtDate(b.check_out)})`
  }
  const selected = bookings.find(b => b.id === value)
  const q = query.trim().toLowerCase()
  const matches = bookings
    .filter(b => b.id !== excludeId)
    .filter(b => !q || label(b).toLowerCase().includes(q))
    .sort((a, b) => b.check_in.localeCompare(a.check_in))
    .slice(0, 30)

  if (selected && !open) {
    return (
      <div className="flex items-center gap-2">
        <div className={`${inputCls} flex-1 bg-gray-50 dark:bg-gray-800`}>{label(selected)}</div>
        <button type="button" onClick={() => { onChange(''); setQuery('') }}
          className="text-sm text-gray-500 dark:text-gray-400 hover:text-red-600">✕ Unlink</button>
      </div>
    )
  }
  return (
    <div className="relative">
      <input className={inputCls} placeholder="Search by guest name or #number…" value={query}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={e => { setQuery(e.target.value); setOpen(true) }} />
      {open && (
        <ul className="absolute z-20 mt-1 w-full max-h-60 overflow-auto bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-lg shadow-lg text-sm">
          {matches.length === 0 && <li className="px-3 py-2 text-gray-400">No booking found</li>}
          {matches.map(b => (
            <li key={b.id}>
              <button type="button" className="w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-800"
                onMouseDown={e => e.preventDefault()}
                onClick={() => { onChange(b.id); setQuery(''); setOpen(false) }}>
                {label(b)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Counter({ value, onChange, min = 0 }: { value: number; onChange: (v: number) => void; min?: number }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))}
        className="w-8 h-8 rounded-full bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 font-bold text-lg leading-none flex items-center justify-center">−</button>
      <span className="w-8 text-center font-semibold text-gray-800 dark:text-gray-200">{value}</span>
      <button type="button" onClick={() => onChange(value + 1)}
        className="w-8 h-8 rounded-full bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 font-bold text-lg leading-none flex items-center justify-center">+</button>
    </div>
  )
}

// ─── Participant row (module-scope for focus safety) ──────────────────────────

type ParticipantData = {
  id: string; first_name: string; last_name: string; passport_number: string; kite_level: KiteLevel | ''; client_id: string
  // Per-traveler kite activity (source of truth for the booking num_* counters)
  does_kite: boolean
  brings_own_gear: boolean
  needs_storage: boolean
  wants_kite_lessons: boolean
  wants_kite_rental: boolean
  wants_wing_lessons: boolean
}

const EMPTY_ACTIVITY = {
  does_kite: false, brings_own_gear: false, needs_storage: false,
  wants_kite_lessons: false, wants_kite_rental: false, wants_wing_lessons: false,
}

interface ParticipantRowProps {
  p: ParticipantData
  clients: Client[]
  onChange: (patch: Partial<ParticipantData>) => void
  onRemove: () => void
}

function ParticipantRow({ p, clients, onChange, onRemove }: ParticipantRowProps) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)

  const linkedClient = p.client_id ? clients.find(c => c.id === p.client_id) : null

  const suggestions = search.length >= 1
    ? clients.filter(c =>
        `${c.first_name} ${c.last_name}`.toLowerCase().includes(search.toLowerCase())
      ).slice(0, 6)
    : []

  function linkClient(c: Client) {
    onChange({
      client_id: c.id,
      first_name: c.first_name,
      last_name: c.last_name,
      passport_number: c.passport_number ?? '',
      kite_level: c.kite_level ?? '',
    })
    setSearch('')
    setOpen(false)
  }

  function unlink() {
    onChange({ client_id: '' })
  }

  const levelBtnCls = (lvl: string) =>
    `px-2 py-1 rounded text-xs font-medium border transition-colors ${p.kite_level === lvl
      ? 'bg-blue-600 text-white border-blue-600 dark:border-blue-500'
      : 'bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 border-gray-300 dark:border-gray-700 hover:border-gray-400 dark:hover:border-gray-600'}`

  return (
    <div className="border border-gray-200 dark:border-gray-800 rounded-lg p-3 space-y-2">
      {/* Client link row */}
      <div className="relative">
        {linkedClient ? (
          <div className="flex items-center gap-2">
            <span className="text-xs bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-400 px-2 py-1 rounded font-medium flex-1 truncate">
              🔗 {linkedClient.first_name} {linkedClient.last_name}
            </span>
            <button type="button" onClick={unlink}
              className="text-xs text-gray-400 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 shrink-0">Unlink</button>
          </div>
        ) : (
          <div className="relative">
            <input
              type="text"
              placeholder="Link to existing client (optional)…"
              value={search}
              onChange={e => { setSearch(e.target.value); setOpen(true) }}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 150)}
              className="w-full px-2 py-1.5 border border-gray-300 dark:border-gray-700 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {open && suggestions.length > 0 && (
              <div className="absolute z-10 top-full left-0 right-0 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg shadow-lg mt-0.5 max-h-36 overflow-y-auto">
                {suggestions.map(c => (
                  <button key={c.id} type="button"
                    onMouseDown={() => linkClient(c)}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-between gap-2">
                    <span className="font-medium">{c.first_name} {c.last_name}</span>
                    {c.kite_level && <span className="text-gray-400 dark:text-gray-400 capitalize">{c.kite_level}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Name + passport */}
      <div className="grid grid-cols-3 gap-1.5">
        <input placeholder="First name" value={p.first_name}
          onChange={e => onChange({ first_name: e.target.value })}
          className="px-2 py-1.5 border border-gray-300 dark:border-gray-700 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-500" />
        <input placeholder="Last name" value={p.last_name}
          onChange={e => onChange({ last_name: e.target.value })}
          className="px-2 py-1.5 border border-gray-300 dark:border-gray-700 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-500" />
        <input placeholder="Passport #" value={p.passport_number}
          onChange={e => onChange({ passport_number: e.target.value })}
          className="px-2 py-1.5 border border-gray-300 dark:border-gray-700 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-500" />
      </div>

      {/* Kite level + remove */}
      <div className="flex flex-wrap items-center gap-1 gap-y-1">
        <span className="text-xs text-gray-400 dark:text-gray-400 mr-0.5">Kite:</span>
        {(['beg-total', 'beg-bodydrag', 'beg-waterstart', 'intermediate', 'advanced'] as const).map(lvl => (
          <button key={lvl} type="button"
            onClick={() => onChange({ kite_level: p.kite_level === lvl ? '' : lvl })}
            className={levelBtnCls(lvl)}>
            {KITE_LEVEL_LABELS[lvl]}
          </button>
        ))}
        <div className="flex-1" />
        <button type="button" onClick={onRemove}
          className="text-red-400 dark:text-red-300 hover:text-red-600 dark:hover:text-red-400 text-lg leading-none px-0.5">✕</button>
      </div>
    </div>
  )
}

// ─── Wizard component (top-level for focus safety) ────────────────────────────

interface WizardProps {
  initial: WizardData
  clients: Client[]
  clientsLoading: boolean
  rooms: Room[]
  accommodations: Accommodation[]
  agencies: Agency[]
  /** The "how did you hear about us" list, Options → Sources. */
  sources: EnquirySource[]
  houseRentals: HouseRental[]
  roomRates: RoomRate[]
  drivers: TaxiDriver[]
  bookings: Booking[]
  bookingRooms: BookingRoom[]
  taxiTrips: TaxiTrip[]
  editingBookingId: string | null
  isEditing: boolean
  /** The enquiry this booking was converted from, when there was one. */
  originEnquiry: Enquiry | null
  /** Sum of non-discount payments already recorded — the accounting source of truth */
  recordedPaid: number
  onCancel: () => void
  /** `opened` = the form as it was opened: an edit only writes what differs from it. */
  onSave: (data: WizardData, isNew: boolean, editingId: string | null, opened: WizardData) => void
  lang: Lang
}

function BookingWizard({ initial, clients, clientsLoading, rooms, accommodations, agencies, sources, houseRentals, roomRates, drivers, bookings, bookingRooms, taxiTrips, editingBookingId, isEditing, originEnquiry, recordedPaid, onCancel, onSave, lang }: WizardProps) {
  const [step, setStep] = useState(1)
  const [maxReached, setMaxReached] = useState(isEditing ? 6 : 1)
  const [d, setD] = useState<WizardData>(initial)
  // Frozen: `initial` is rebuilt from live data on every render of the page.
  const [opened] = useState<WizardData>(initial)
  // Opened from a quote for someone not yet a client: the new-client form, filled.
  const [creatingClient, setCreatingClient] = useState(() => !initial.client_id && !!initial.new_client_first_name)
  const [clientSearch, setClientSearch] = useState('')
  // Rooms step: one accordion per accommodation type. Opens the types that already
  // hold a selected room (edit), Houses otherwise.
  const [openRoomTypes, setOpenRoomTypes] = useState<Set<string>>(() => {
    const types = new Set(initial.room_ids
      .map(rid => accommodations.find(a => a.id === rooms.find(r => r.id === rid)?.accommodation_id)?.type)
      .filter((t): t is NonNullable<typeof t> => !!t))
    return types.size > 0 ? types : new Set(['house'])
  })
  function toggleRoomType(type: string) {
    setOpenRoomTypes(prev => {
      const next = new Set(prev)
      if (next.has(type)) next.delete(type); else next.add(type)
      return next
    })
  }

  function update(patch: Partial<WizardData>) { setD(prev => ({ ...prev, ...patch })) }

  function goTo(n: number) {
    if (n === 3 && !isEditing && d.participants.length === 0) {
      const firstName = d.client_id
        ? (clients.find(c => c.id === d.client_id)?.first_name ?? '')
        : d.new_client_first_name
      const lastName = d.client_id
        ? (clients.find(c => c.id === d.client_id)?.last_name ?? '')
        : d.new_client_last_name
      if (firstName || lastName) {
        const autoClientId = d.client_id || ''
        const autoKiteLevel = d.client_id ? (clients.find(c => c.id === d.client_id)?.kite_level ?? '') : ''
        const autoPassport = d.client_id ? (clients.find(c => c.id === d.client_id)?.passport_number ?? '') : ''
        update({ participants: [{ id: `p${Date.now()}`, first_name: firstName, last_name: lastName, passport_number: autoPassport, kite_level: autoKiteLevel as ParticipantData['kite_level'], client_id: autoClientId, ...EMPTY_ACTIVITY }] })
      }
    }
    setStep(n)
    if (n > maxReached) setMaxReached(n)
  }
  function next() { goTo(Math.min(6, step + 1)) }
  function back() { setStep(s => Math.max(1, s - 1)) }

  // Nights count
  const nights = d.check_in && d.check_out
    ? Math.max(0, (new Date(d.check_out).getTime() - new Date(d.check_in).getTime()) / 86400000)
    : 0

  const filteredClients = clients.filter(c =>
    `${c.first_name} ${c.last_name} ${c.email ?? ''}`
      .toLowerCase()
      .includes(clientSearch.toLowerCase())
  )
  const selectedPickerClient = d.client_id ? clients.find(c => c.id === d.client_id) : null

  // Participant helpers
  function addParticipant() {
    update({ participants: [...d.participants, { id: `p${Date.now()}`, first_name: '', last_name: '', passport_number: '', kite_level: '', client_id: '', ...EMPTY_ACTIVITY }] })
  }
  function updateParticipant(i: number, patch: Partial<ParticipantData>) {
    const parts = [...d.participants]
    parts[i] = { ...parts[i], ...patch }
    update({ participants: parts })
  }
  function removeParticipant(i: number) {
    update({ participants: d.participants.filter((_, idx) => idx !== i) })
  }

  // Rooms grouped by accommodation
  const roomsByAcco = accommodations.map(acc => ({
    acc,
    rooms: rooms.filter(r => r.accommodation_id === acc.id),
  })).filter(g => g.rooms.length > 0)

  function isExternallyBilled(accId: string | undefined): boolean {
    return !!accId && !!accommodations.find(a => a.id === accId)?.external_billing
  }

  /** One stay line per externally-billed accommodation among the selected rooms:
   *  created when its first spot is taken, dropped with its last. Amounts already
   *  typed are kept — adding a second spot must not wipe the agreed price. */
  function syncExternalStays(roomIds: string[]): Record<string, ExternalStayAmounts> {
    const next: Record<string, ExternalStayAmounts> = {}
    for (const rid of roomIds) {
      const accId = rooms.find(r => r.id === rid)?.accommodation_id
      if (!accId || !isExternallyBilled(accId)) continue
      next[accId] = d.external_stays[accId] ?? { cost: 0, sell: 0 }
    }
    return next
  }

  // Room selection helpers
  function toggleRoom(roomId: string) {
    if (d.room_ids.includes(roomId)) {
      const newPrices = { ...d.room_prices }
      delete newPrices[roomId]
      const nextIds = d.room_ids.filter(id => id !== roomId)
      update({ room_ids: nextIds, room_prices: newPrices, external_stays: syncExternalStays(nextIds) })
    } else {
      // Externally-billed spots carry no nightly rate by design: their money lives
      // on the stay line below, so the per-night price stays at 0 on purpose.
      const baseRate = roomRates.find(r => r.room_id === roomId)?.price_per_night ?? 0
      const nextIds = [...d.room_ids, roomId]
      update({
        room_ids: nextIds,
        room_prices: { ...d.room_prices, [roomId]: d.room_prices[roomId] ?? baseRate },
        external_stays: syncExternalStays(nextIds),
      })
    }
  }
  function toggleFullHouse(accId: string, accRoomIds: string[]) {
    const allSelected = accRoomIds.every(id => d.room_ids.includes(id))
    if (allSelected) {
      const newPrices = { ...d.room_prices }
      accRoomIds.forEach(id => delete newPrices[id])
      const nextIds = d.room_ids.filter(id => !accRoomIds.includes(id))
      update({ room_ids: nextIds, room_prices: newPrices, external_stays: syncExternalStays(nextIds) })
    } else {
      // Full house has a single flat price (Management → "Full house €/night"),
      // not the sum of both rooms. Split evenly across rooms so the per-room
      // total equals the house price.
      // No configured full-house rate → 0, and the wizard shows it: better an
      // obvious zero to correct than a 100 nobody chose (it was hardcoded here).
      const newPrices = { ...d.room_prices }
      const each = (getFullHouseRate(accId, roomRates) ?? 0) / accRoomIds.length
      accRoomIds.forEach(id => { newPrices[id] = each })
      const nextIds = [...d.room_ids.filter(id => !accRoomIds.includes(id)), ...accRoomIds]
      update({ room_ids: nextIds, room_prices: newPrices, external_stays: syncExternalStays(nextIds) })
    }
  }
  function isHouseAvailable(accId: string): boolean | null {
    if (!d.check_in || !d.check_out) return null
    const rentals = houseRentals.filter(r => r.accommodation_id === accId)
    if (rentals.length === 0) return false
    return rentals.some(r => r.start_date <= d.check_in && r.end_date >= d.check_out)
  }

  // Half-day convention: same-day check-out/check-in is NOT a conflict (strict comparisons)
  function isRoomConflicted(roomId: string): boolean {
    if (!d.check_in || !d.check_out) return false
    return bookingRooms.some(br => {
      if (br.room_id !== roomId) return false
      if (br.booking_id === editingBookingId) return false
      const b = bookings.find(b => b.id === br.booking_id)
      if (!b || b.status === 'cancelled') return false
      return b.check_in < d.check_out && b.check_out > d.check_in
    })
  }

  const canProceed: Record<number, boolean> = {
    1: creatingClient
      ? !!(d.new_client_first_name && d.new_client_last_name)
      : !!d.client_id,
    2: !!(d.check_in && d.check_out && d.check_in < d.check_out),
    3: true,
    4: true,
    5: true,
    6: true,
  }

  const hasTrip = (type: TaxiTrip['type']) => taxiTrips.some(t => t.booking_id === editingBookingId && t.type === type)
  const missingTrips = isEditing && d.status !== 'cancelled'
    ? [d.taxi_arrival && !hasTrip('aero-to-center') && 'arrival', d.taxi_departure && !hasTrip('center-to-aero') && 'departure'].filter(Boolean)
    : []

  /** Under a taxi box, when editing: what saving will do, or will not do. */
  function transferNote(leg: 'arrival' | 'departure') {
    if (!isEditing) return null
    const wanted = leg === 'arrival' ? d.taxi_arrival : d.taxi_departure
    const exists = hasTrip(leg === 'arrival' ? 'aero-to-center' : 'center-to-aero')
    if (!wanted) return exists && (
      <p className="text-xs text-amber-600 dark:text-amber-400">⚠ A transfer already exists for this booking in Taxis — unchecking here won't remove it, delete it there if it's no longer needed.</p>
    )
    if (exists || d.status === 'cancelled') return null
    const wantedBefore = leg === 'arrival' ? opened.taxi_arrival : opened.taxi_departure
    const requested = leg === 'arrival' ? d.create_arrival_trip : d.create_departure_trip
    const setRequested = (v: boolean) => update(leg === 'arrival' ? { create_arrival_trip: v } : { create_departure_trip: v })
    if (!wantedBefore) return <p className="text-xs text-gray-400 dark:text-gray-400">A transfer request will be created in Taxis when you save.</p>
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-400">
        <span>{requested
          ? 'A transfer request will be created in Taxis when you save.'
          : '⚠ No transfer in Taxis for this booking. Fine if the taxi is shared with another booking.'}</span>
        <button type="button" onClick={() => setRequested(!requested)} className="shrink-0 font-semibold underline py-1">
          {requested ? 'Undo' : 'Create transfer'}
        </button>
      </div>
    )
  }

  return (
    <Modal onClose={onCancel} confirmDismiss={i18n.bookings.msg_confirm_close_wizard[lang]} confirmDismissLabel={i18n.common.btn_discard[lang]} className="items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white dark:bg-gray-900 w-full sm:max-w-xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[95dvh] sm:max-h-[90vh]">

        {/* Header */}
        <div className="px-5 pt-5 pb-3 border-b">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold text-gray-800 dark:text-gray-200">
              {isEditing ? i18n.bookings.title_edit_booking[lang] : i18n.bookings.title_new_booking[lang]}
            </h2>
            <button onClick={onCancel} className="text-gray-400 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 font-bold text-xl w-8 h-8 flex items-center justify-center">✕</button>
          </div>
          {isEditing && (() => {
            const editedBooking = bookings.find(x => x.id === editingBookingId)
            return editedBooking && (
              <div className="mb-3">
                <ClientShareLink bookingNumber={editedBooking.booking_number}
                  clientName={editedBooking.client ? `${editedBooking.client.first_name} ${editedBooking.client.last_name}` : ''} />
              </div>
            )
          })()}
          <StepBar current={step} onGoto={goTo} maxReached={maxReached} lang={lang} />
        </div>

        {/* Step content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">

          {/* ── Step 1: Client ──────────────────────────────────────────── */}
          {step === 1 && (
            <div className="space-y-4">
              {/* First thing on the first step: what was said before this
                  booking existed. Until now it was only reachable by hunting
                  through the archived enquiries, if gui remembered there was
                  one. */}
              {originEnquiry && (
                <EnquiryOriginPanel
                  enquiry={originEnquiry}
                  // Computed from the live wizard state, not from the saved row:
                  // the warning has to clear as gui fills step 3 in, or it would
                  // still be shouting about a gap he has just closed.
                  gaps={intentGaps(originEnquiry, {
                    participantCount: d.participants.filter(p => p.first_name.trim()).length,
                    wantsLessons: d.participants.some(p => p.wants_kite_lessons || p.wants_wing_lessons),
                    wantsRental: d.participants.some(p => p.wants_kite_rental),
                    hasAccommodation: d.room_ids.length > 0 || Object.keys(d.external_stays).length > 0,
                  })}
                />
              )}
              <p className="text-sm text-gray-500 dark:text-gray-400">Who is booking? Select an existing client or create a new one.</p>

              {!creatingClient ? (
                <>
                  <Field label="Search client">
                    <input type="text" placeholder="Name or email…" value={clientSearch}
                      onChange={e => setClientSearch(e.target.value)} className={inputCls} />
                  </Field>
                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    {clientsLoading ? (
                      <p className="text-sm text-gray-400 dark:text-gray-400 italic px-1 py-2">Loading clients…</p>
                    ) : filteredClients.length === 0 ? (
                      <p className="text-sm text-gray-400 dark:text-gray-400 italic px-1">No client found.</p>
                    ) : filteredClients.map(c => (
                      <button key={c.id} type="button"
                        onClick={() => update({ client_id: c.id })}
                        className={`w-full text-left px-3 py-2.5 rounded-lg border text-sm transition-colors
                          ${d.client_id === c.id ? 'border-blue-500 dark:border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-400' : 'border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200'}`}
                      >
                        <div className="font-medium">
                          {c.first_name} {c.last_name}
                          {c.relationship_flag && (
                            <span className={`ml-2 px-1.5 py-0.5 rounded text-xs font-semibold ${relationshipFlagColors[c.relationship_flag]}`}>
                              {relationshipFlagIcons[c.relationship_flag]} {relationshipFlagLabels[c.relationship_flag]}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-400 dark:text-gray-400">{c.email ?? c.phone ?? c.nationality ?? '—'}</div>
                      </button>
                    ))}
                  </div>
                  {/* Loud, not blocking: gui decides what to do with an "avoid"
                      client — this only makes sure he doesn't find out at check-in. */}
                  {selectedPickerClient?.relationship_flag === 'avoid' && (
                    <p className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2">
                      🚫 This client is flagged "avoid" — check the client file before confirming this booking.
                    </p>
                  )}
                  <button type="button" onClick={() => { setCreatingClient(true); update({ client_id: '' }) }}
                    className="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-400 font-medium">
                    + Create new client
                  </button>
                </>
              ) : (
                <>
                  <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg px-3 py-2">
                    This client will be added to the client list on save.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="First name *">
                      <input type="text" value={d.new_client_first_name}
                        onChange={e => update({ new_client_first_name: e.target.value })} className={inputCls} />
                    </Field>
                    <Field label="Last name *">
                      <input type="text" value={d.new_client_last_name}
                        onChange={e => update({ new_client_last_name: e.target.value })} className={inputCls} />
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Email">
                      <input type="email" value={d.new_client_email}
                        onChange={e => update({ new_client_email: e.target.value })} className={inputCls} />
                    </Field>
                    <Field label="Phone">
                      <input type="tel" value={d.new_client_phone}
                        onChange={e => update({ new_client_phone: e.target.value })} className={inputCls} />
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Nationality">
                      <input type="text" value={d.new_client_nationality}
                        onChange={e => update({ new_client_nationality: e.target.value })} className={inputCls} />
                    </Field>
                    <Field label="Kite level">
                      <select value={d.new_client_kite_level}
                        onChange={e => update({ new_client_kite_level: e.target.value as WizardData['new_client_kite_level'] })}
                        className={inputCls}>
                        <option value="">— unknown —</option>
                        <option value="beg-total">Beg-Total</option>
                        <option value="beg-bodydrag">Beg-BodyDrag</option>
                        <option value="beg-waterstart">Beg-WaterStart</option>
                        <option value="intermediate">Intermediate</option>
                        <option value="advanced">Advanced</option>
                      </select>
                    </Field>
                  </div>
                  <button type="button" onClick={() => setCreatingClient(false)}
                    className="text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300">← Back to list</button>
                </>
              )}

              {/* The same question the two public forms ask, from the same list.
                  It was missing here, and that gap was the whole reason the
                  attribution table read "Unknown" for most guests: a booking
                  typed straight into this wizard had no origin at all. */}
              <Field label="How did you hear about us? (optional)"
                hint="Same list as the public forms — Options → Sources. This is what the end-of-season attribution counts.">
                <select value={d.source_id} onChange={e => update({ source_id: e.target.value, referral_source: '' })} className={inputCls}>
                  <option value="">— not asked —</option>
                  {sources.filter(s => s.is_active).map(s => (
                    <option key={s.id} value={s.id}>{s.label?.en || s.label?.fr || ''}</option>
                  ))}
                  <option value="other">Other</option>
                </select>
                {d.source_id === 'other' && (
                  <input className={`${inputCls} mt-2`} placeholder="In their words — a friend, a kite school…"
                    value={d.referral_source} onChange={e => update({ referral_source: e.target.value })} />
                )}
              </Field>

              {agencies.length > 0 && (
                <Field label="Referred by (optional)" hint="A partner agency (Fun&Fly & co.) — doesn't change billing yet, just tags the booking.">
                  <select value={d.agency_id} onChange={e => update({ agency_id: e.target.value })} className={inputCls}>
                    <option value="">— direct booking —</option>
                    {agencies.filter(a => a.is_active).map(a => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </Field>
              )}

              <Field label="Part of another stay (optional)"
                hint="Same family arriving/leaving in waves — a joiner or an early departure with its own room and dates. Balances stay separate; a 🔗 badge ties the two bookings together everywhere.">
                <LinkedBookingPicker value={d.linked_booking_id} onChange={id => update({ linked_booking_id: id })}
                  bookings={bookings} clients={clients} excludeId={editingBookingId} />
              </Field>
            </div>
          )}

          {/* ── Step 2: Stay ────────────────────────────────────────────── */}
          {step === 2 && (
            <div className="space-y-4">
              {/* Kite center dates */}
              <div>
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">🏄 Kite center stay</p>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Check-in *">
                    <input type="date" value={d.check_in}
                      onChange={e => {
                        const val = e.target.value
                        update({ check_in: val, ...(d.visa_entry_date === '' || d.visa_entry_date === d.check_in ? { visa_entry_date: val } : {}) })
                      }} className={inputCls} />
                  </Field>
                  <Field label="Check-out *">
                    <input type="date" value={d.check_out}
                      onChange={e => {
                        const val = e.target.value
                        update({ check_out: val, ...(d.visa_exit_date === '' || d.visa_exit_date === d.check_out ? { visa_exit_date: val } : {}) })
                      }} className={inputCls} />
                  </Field>
                </div>
                {nights > 0 && (
                  <p className="text-sm text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 rounded-lg px-3 py-2 font-medium mt-2">
                    {nights} night{nights > 1 ? 's' : ''}
                  </p>
                )}
                {d.check_in && d.check_out && d.check_in >= d.check_out && (
                  <p className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 rounded-lg px-3 py-2 font-medium mt-2">
                    ⚠ Check-out must be after check-in.
                  </p>
                )}
              </div>

              {/* Visa / Mozambique dates */}
              <div className="border-t pt-4">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">🛂 Mozambique — visa dates</p>
                <p className="text-xs text-gray-400 dark:text-gray-400 mb-2">Entry/exit dates in the country, used for the visa invitation letter. Can differ from the center stay.</p>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Entry date">
                    <input type="date" value={d.visa_entry_date}
                      onChange={e => update({ visa_entry_date: e.target.value })} className={inputCls} />
                  </Field>
                  <Field label="Exit date">
                    <input type="date" value={d.visa_exit_date}
                      onChange={e => update({ visa_exit_date: e.target.value })} className={inputCls} />
                  </Field>
                </div>
                {(() => {
                  const problem = visaDatesProblem(d.visa_entry_date, d.visa_exit_date, d.check_in, d.check_out)
                  return problem && (
                    <p className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 rounded-lg px-3 py-2 font-medium mt-2">
                      ⚠ {problem} The visa letter prints these dates as they are.
                    </p>
                  )
                })()}
              </div>

              {/* Changing the stay does not move its transfers (#029 kept a
                  departure two weeks after the new check-out). */}
              {isEditing && d.check_in && d.check_out && (() => {
                const off = taxiTrips.filter(t => t.booking_id === editingBookingId && taxiOffStay(d, t))
                return off.length > 0 && (
                  <p className="text-sm text-amber-800 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-3 py-2 font-medium">
                    🚕 {off.map(t => `${t.date.split('-').reverse().join('/')} (${t.type})`).join(', ')} {off.length > 1 ? 'are' : 'is'} outside
                    these dates. Transfers do not follow the stay — move {off.length > 1 ? 'them' : 'it'} in Taxis.
                  </p>
                )
              })()}

              {/* Cancelling may have deleted the transfers; reactivating does not bring them back. */}
              {opened.status === 'cancelled' && missingTrips.length > 0 && (
                <p className="text-sm text-amber-800 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-3 py-2 font-medium">
                  🚕 This booking is active again but has no {missingTrips.join(' or ')} transfer in Taxis. Create it from the Transport step if needed.
                </p>
              )}

              <Field label="Rooms" hint="Optional — can be assigned later in the planning view">
                <div className="space-y-2">
                  {/* Selection summary — removable chips, visible whatever accordion is open */}
                  {d.room_ids.length === 0 ? (
                    <p className="text-xs text-gray-400 dark:text-gray-400 italic px-1">No room selected — open a category below to assign.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {d.room_ids.map(rid => {
                        const r = rooms.find(x => x.id === rid)
                        const a = accommodations.find(x => x.id === r?.accommodation_id)
                        return (
                          <button key={rid} type="button" onClick={() => toggleRoom(rid)} title="Remove"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-400 border border-blue-200 dark:border-blue-800 hover:border-red-300 dark:hover:border-red-800">
                            {a?.name} / {r?.name}<span className="text-gray-400 dark:text-gray-400">×</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                  {(['house', 'bungalow', 'other'] as const).map(type => {
                    const typeAccos = roomsByAcco.filter(g => g.acc.type === type)
                    if (typeAccos.length === 0) return null
                    const typeLabel = type === 'house' ? '🏠 Houses' : type === 'bungalow' ? '🏡 Bungalows' : '🏨 Other'
                    const typeRooms = typeAccos.flatMap(g => g.rooms)
                    const selectedCount = typeRooms.filter(r => d.room_ids.includes(r.id)).length
                    const datesSet = !!(d.check_in && d.check_out)
                    const freeCount = typeAccos.reduce((n, g) =>
                      g.acc.type === 'house' && isHouseAvailable(g.acc.id) === false ? n
                        : n + g.rooms.filter(r => !isRoomConflicted(r.id)).length, 0)
                    const open = openRoomTypes.has(type)
                    return (
                      <div key={type} className="border border-gray-200 dark:border-gray-800 rounded-lg">
                        <button type="button" onClick={() => toggleRoomType(type)}
                          className="w-full flex items-center gap-2 px-3 py-2 text-sm font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800/50 rounded-lg">
                          <span className="text-gray-400 dark:text-gray-400 text-xs w-3">{open ? '▾' : '▸'}</span>
                          <span>{typeLabel}</span>
                          {selectedCount > 0 && (
                            <span className="text-xs bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 px-1.5 py-0.5 rounded font-medium">{selectedCount} selected</span>
                          )}
                          <span className="ml-auto text-xs font-normal text-gray-400 dark:text-gray-400">
                            {datesSet ? `${freeCount}/${typeRooms.length} free` : `${typeRooms.length} rooms`}
                          </span>
                        </button>
                        {open && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2 pt-0">
                            {typeAccos.map(({ acc, rooms: accRooms }) => {
                              const isHouse = acc.type === 'house'
                              const accRoomIds = accRooms.map(r => r.id)
                              const allSelected = accRoomIds.every(id => d.room_ids.includes(id))
                              const availability = isHouse ? isHouseAvailable(acc.id) : null
                              const hasSelection = accRoomIds.some(id => d.room_ids.includes(id))
                              return (
                                <div key={acc.id} className={`rounded-lg border px-2 py-1.5
                                  ${hasSelection ? 'border-blue-300 dark:border-blue-800' : 'border-gray-200 dark:border-gray-800'}
                                  ${availability === false && !hasSelection ? 'opacity-60' : ''}`}>
                                  <div className="flex items-center gap-1.5 mb-1">
                                    <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 truncate">{acc.name}</p>
                                    {isHouse && availability === false && (
                                      <span className="text-[10px] bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 px-1 py-0.5 rounded font-medium shrink-0">Not rented</span>
                                    )}
                                    {isHouse && availability === true && (
                                      <span className="text-[10px] bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 px-1 py-0.5 rounded font-medium shrink-0">Available</span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {accRooms.map(r => {
                                      const conflicted = isRoomConflicted(r.id)
                                      const selected = d.room_ids.includes(r.id)
                                      return (
                                        <button key={r.id} type="button" onClick={() => toggleRoom(r.id)}
                                          title={`${acc.name} / ${r.name} — capacity ${r.capacity}${conflicted ? ' — already booked on these dates' : ''}`}
                                          className={`px-2 py-1 rounded-md border text-xs transition-colors
                                            ${selected ? 'border-blue-500 dark:border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-400 font-medium'
                                              : conflicted ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400'
                                              : 'border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700 text-gray-700 dark:text-gray-300'}`}>
                                          {conflicted && !selected && '⚠ '}{r.name}
                                          <span className="text-gray-400 dark:text-gray-400 ml-1">{r.capacity}p</span>
                                        </button>
                                      )
                                    })}
                                    {isHouse && accRooms.length === 2 && (
                                      <button type="button" onClick={() => toggleFullHouse(acc.id, accRoomIds)}
                                        title="Both rooms at the full-house rate"
                                        className={`px-2 py-1 rounded-md border text-xs transition-colors font-medium
                                          ${allSelected ? 'border-purple-500 dark:border-purple-600 bg-purple-50 dark:bg-purple-950/40 text-purple-800 dark:text-purple-400' : 'border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700 text-gray-700 dark:text-gray-300'}`}>
                                        🏠 Full
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </Field>


              {d.room_ids.length > 0 && nights > 0 && (
                <div className="border-t pt-4">
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">💰 Pricing</p>
                  <div className="space-y-2">
                    {(() => {
                      // Group selected rooms into price units: a house with BOTH rooms
                      // selected is one "full house" unit (single price), others stay per-room.
                      type Unit = { key: string; label: string; roomIds: string[] }
                      const byAcc = new Map<string, string[]>()
                      for (const rid of d.room_ids) {
                        const room = rooms.find(r => r.id === rid)
                        if (!room) continue
                        byAcc.set(room.accommodation_id, [...(byAcc.get(room.accommodation_id) ?? []), rid])
                      }
                      const units: Unit[] = []
                      for (const [accId, accRoomIds] of byAcc) {
                        const acc = accommodations.find(a => a.id === accId)
                        // Externally-billed places are priced per stay, below — they
                        // have no €/night line to show here.
                        if (acc?.external_billing) continue
                        const accTotalRooms = rooms.filter(r => r.accommodation_id === accId).length
                        const isFullHouse = acc?.type === 'house' && accTotalRooms === 2 && accRoomIds.length === 2
                        if (isFullHouse) {
                          units.push({ key: accId, label: `${acc?.name} (full house)`, roomIds: accRoomIds })
                        } else {
                          for (const rid of accRoomIds) {
                            const room = rooms.find(r => r.id === rid)
                            units.push({ key: rid, label: `${acc?.name} / ${room?.name}`, roomIds: [rid] })
                          }
                        }
                      }
                      return units.map(unit => {
                        const price = unit.roomIds.reduce((s, id) => s + (d.room_prices[id] ?? 0), 0)
                        return (
                          <div key={unit.key} className="flex items-center gap-2">
                            <span className="text-sm text-gray-700 dark:text-gray-300 flex-1 truncate">{unit.label}</span>
                            <NumInput min="0"
                              value={price}
                              onValue={n => {
                                const val = n
                                const next = { ...d.room_prices }
                                const each = val / unit.roomIds.length
                                unit.roomIds.forEach(id => { next[id] = each })
                                update({ room_prices: next })
                              }}
                              className="w-20 px-2 py-1.5 border border-gray-300 dark:border-gray-700 rounded text-sm text-center focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            <span className="text-xs text-gray-400 dark:text-gray-400 shrink-0">€/night</span>
                            <span className="text-xs text-gray-500 dark:text-gray-400 w-16 text-right shrink-0">= {price * nights} €</span>
                          </div>
                        )
                      })
                    })()}

                    {/* Externally-billed stays: one flat amount for the whole stay,
                        and what we pay the place alongside it — the margin is the
                        only reason these bookings are worth tracking at all. */}
                    {Object.entries(d.external_stays).map(([accId, amt]) => {
                      const acc = accommodations.find(a => a.id === accId)
                      const spots = d.room_ids.filter(id => rooms.find(r => r.id === id)?.accommodation_id === accId).length
                      const setAmt = (patch: Partial<ExternalStayAmounts>) =>
                        update({ external_stays: { ...d.external_stays, [accId]: { ...amt, ...patch } } })
                      // The guest's own place: nothing to pay, nothing to charge —
                      // no amount fields to fill by mistake (gui, 2026-11-22).
                      if (acc?.guest_arranged && amt.cost === 0 && amt.sell === 0) return (
                        <div key={accId} className="border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20 rounded-lg p-2">
                          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{acc.name}</span>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            The guest sleeps elsewhere — nothing billed, not counted in nights sold.
                          </p>
                        </div>
                      )
                      return (
                        <div key={accId} className="border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20 rounded-lg p-2 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-medium text-gray-700 dark:text-gray-300 truncate">
                              {acc?.name ?? 'External stay'}
                              <span className="text-xs text-gray-400 dark:text-gray-400 ml-2">
                                {spots} spot{spots === 1 ? '' : 's'} · whole stay
                              </span>
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-500 dark:text-gray-400 flex-1">We pay the place</span>
                            <NumInput min="0" value={amt.cost}
                              onValue={n => setAmt({ cost: n })}
                              className="w-20 px-2 py-1.5 border border-gray-300 dark:border-gray-700 rounded text-sm text-center focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            <span className="text-xs text-gray-400 dark:text-gray-400 w-16 shrink-0">€ total</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-500 dark:text-gray-400 flex-1">Charged to the guest</span>
                            <NumInput min="0" value={amt.sell}
                              onValue={n => setAmt({ sell: n })}
                              className="w-20 px-2 py-1.5 border border-gray-300 dark:border-gray-700 rounded text-sm text-center focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            <span className="text-xs text-gray-400 dark:text-gray-400 w-16 shrink-0">€ total</span>
                          </div>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {amt.sell === 0 && amt.cost === 0
                              ? 'Nothing goes through the center — tracked for the planning only.'
                              : <>Margin <span className={amt.sell - amt.cost < 0 ? 'text-red-500 dark:text-red-400 font-medium' : 'font-medium'}>{amt.sell - amt.cost} €</span> for the whole stay</>}
                          </p>
                        </div>
                      )
                    })}

                    {(d.room_ids.length > 1 || Object.keys(d.external_stays).length > 0) && (
                      <div className="flex justify-between items-center pt-2 border-t text-sm font-semibold text-gray-700 dark:text-gray-300">
                        <span>Total accommodation</span>
                        <span>
                          {d.room_ids.reduce((s, id) => s + (d.room_prices[id] ?? 0) * nights, 0)
                            + Object.values(d.external_stays).reduce((s, a) => s + a.sell, 0)} €
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <Field label="Status">
                <div className="flex gap-2">
                  {(['provisional', 'confirmed', 'cancelled'] as BookingStatus[]).map(s => (
                    <button key={s} type="button" onClick={() => update({ status: s })}
                      className={`flex-1 py-2 rounded-lg text-sm font-medium capitalize border transition-colors
                        ${d.status === s
                          ? s === 'confirmed' ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800'
                            : s === 'cancelled' ? 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-gray-400 dark:border-gray-600'
                            : 'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-400 border-amber-300 dark:border-amber-800'
                          : 'bg-white dark:bg-gray-900 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700'}`}>
                      {s}
                    </button>
                  ))}
                </div>
              </Field>
            </div>
          )}

          {/* ── Step 3: Guests ──────────────────────────────────────────── */}
          {step === 3 && (
            <div className="space-y-4">
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Add each person staying — their names and passport numbers are needed for the visa document.
              </p>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Couples">
                  <Counter value={d.couples_count} onChange={v => update({ couples_count: v })} />
                </Field>
                <Field label="Children">
                  <Counter value={d.children_count} onChange={v => update({ children_count: v })} />
                </Field>
              </div>

              <div className="border-t pt-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                    Participants
                    <span className="ml-2 font-normal text-gray-400 dark:text-gray-400">{d.participants.length} person{d.participants.length !== 1 ? 's' : ''}</span>
                  </h3>
                  <button type="button" onClick={addParticipant}
                    className="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-400 font-medium">+ Add</button>
                </div>

                {d.participants.length === 0 && (
                  <p className="text-xs text-gray-400 dark:text-gray-400 italic">No participants yet. Add them for visa document generation.</p>
                )}

                <div className="space-y-2">
                  {d.participants.map((p, i) => (
                    <ParticipantRow
                      key={p.id}
                      p={p}
                      clients={clients}
                      onChange={patch => updateParticipant(i, patch)}
                      onRemove={() => removeParticipant(i)}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── Step 4: Transport ───────────────────────────────────────── */}
          {step === 4 && (
            <div className="space-y-5">
              {/* Passenger total — helps pick the right taxi/vehicle */}
              {(() => {
                const pax = d.participants.filter(p => p.first_name.trim()).length
                return (
                  <div className="flex items-center justify-between p-3 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900 rounded-xl text-sm">
                    <span className="text-sky-800 dark:text-sky-400 flex items-center gap-2">👥 Total passengers</span>
                    <span className="font-semibold text-sky-900 dark:text-sky-400">{pax} {pax === 1 ? 'person' : 'people'}</span>
                  </div>
                )
              })()}

              {/* Arrival */}
              <div>
                <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3 flex items-center gap-2">✈️ Arrival</h3>
                <div className="space-y-3">
                  <TravelFields label="Arrival flight" by={d.arrival_by} detail={d.arrival_detail}
                    onChange={(by, detail) => update({ arrival_by: by, arrival_detail: detail })} />
                  <Field label="Arrival time">
                    <input type="time" value={d.arrival_time}
                      onChange={e => update({ arrival_time: e.target.value })} className={inputCls} />
                  </Field>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input type="checkbox" checked={d.taxi_arrival}
                      onChange={e => update({ taxi_arrival: e.target.checked })}
                      className="w-4 h-4 rounded border-gray-300 dark:border-gray-700" />
                    <span className="text-sm text-gray-700 dark:text-gray-300">🚕 Taxi needed on arrival</span>
                  </label>
                  {transferNote('arrival')}
                </div>
              </div>

              {/* Departure */}
              <div className="border-t pt-4">
                <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3 flex items-center gap-2">🛫 Departure</h3>
                <div className="space-y-3">
                  <TravelFields label="Return flight" by={d.departure_by} detail={d.departure_detail}
                    onChange={(by, detail) => update({ departure_by: by, departure_detail: detail })} />
                  <Field label="Departure time">
                    <input type="time" value={d.departure_time}
                      onChange={e => update({ departure_time: e.target.value })} className={inputCls} />
                  </Field>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input type="checkbox" checked={d.taxi_departure}
                      onChange={e => update({ taxi_departure: e.target.checked })}
                      className="w-4 h-4 rounded border-gray-300 dark:border-gray-700" />
                    <span className="text-sm text-gray-700 dark:text-gray-300">🚕 Taxi needed on departure</span>
                  </label>
                  {transferNote('departure')}
                </div>
              </div>

              {/* Pre-assign taxi driver (only relevant if a taxi is needed; new bookings only) */}
              {!isEditing && (d.taxi_arrival || d.taxi_departure) && (
                <div className="border-t pt-4">
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1 flex items-center gap-2">🚕 Taxi driver</h3>
                  <p className="text-xs text-gray-400 dark:text-gray-400 mb-2">Optional — pre-assigns this driver and their default prices to the arrival/departure trips. Editable later in the Taxi page.</p>
                  <select value={d.taxi_driver_id ?? ''}
                    onChange={e => update({ taxi_driver_id: e.target.value || null })}
                    className={inputCls}>
                    <option value="">— Assign later —</option>
                    {drivers.map(dr => (
                      <option key={dr.id} value={dr.id}>{dr.name} ({dr.default_price_eur}€ / {dr.default_driver_mzn.toLocaleString()} MZN driver)</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Baggage */}
              <div className="border-t pt-4">
                <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">🧳 Baggage</h3>
                <div className="grid grid-cols-2 gap-6">
                  <Field label="Suitcases / bags">
                    <Counter value={d.luggage_count} onChange={v => update({ luggage_count: v })} />
                  </Field>
                  <Field label="Boardbags">
                    <Counter value={d.boardbag_count} onChange={v => update({ boardbag_count: v })} />
                  </Field>
                </div>
              </div>
            </div>
          )}

          {/* ── Step 5: KiteCenter ──────────────────────────────────────── */}
          {step === 5 && (() => {
            const counts = deriveActivityCounts(d.participants)
            return (
            <div className="space-y-5">
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Set what each traveler does at the center. Own-gear riders are billed center access.
              </p>

              {d.participants.length === 0 && (
                <p className="text-sm text-gray-400 dark:text-gray-400 italic">No travelers yet — add them in the Guests step first.</p>
              )}

              <div className="space-y-3">
                {d.participants.map((p, i) => (
                  <div key={p.id} className="p-4 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-800 rounded-xl">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-gray-800 dark:text-gray-200 text-sm truncate">
                        {p.first_name || `Traveler ${i + 1}`}{p.last_name ? ` ${p.last_name}` : ''}
                      </p>
                      <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400 shrink-0">
                        <input type="checkbox" checked={p.does_kite}
                          onChange={e => updateParticipant(i, { does_kite: e.target.checked })} />
                        🪂 Kites
                      </label>
                    </div>
                    {p.does_kite && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3 pt-3 border-t border-gray-200 dark:border-gray-800 text-xs">
                        <label className="flex items-center gap-1.5 text-purple-800 dark:text-purple-400">
                          <input type="checkbox" checked={p.wants_kite_lessons}
                            onChange={e => updateParticipant(i, { wants_kite_lessons: e.target.checked })} />
                          📚 Lessons
                        </label>
                        <label className="flex items-center gap-1.5 text-cyan-800 dark:text-cyan-400">
                          <input type="checkbox" checked={p.wants_wing_lessons}
                            onChange={e => updateParticipant(i, { wants_wing_lessons: e.target.checked })} />
                          🪽 Wing
                        </label>
                        <label className="flex items-center gap-1.5 text-amber-800 dark:text-amber-400">
                          <input type="checkbox" checked={p.wants_kite_rental}
                            onChange={e => updateParticipant(i, { wants_kite_rental: e.target.checked })} />
                          🛹 Rental
                        </label>
                        <label className="flex items-center gap-1.5 text-blue-800 dark:text-blue-400">
                          <input type="checkbox" checked={p.brings_own_gear}
                            onChange={e => updateParticipant(i, { brings_own_gear: e.target.checked, needs_storage: e.target.checked ? p.needs_storage : false })} />
                          🏖️ Own gear (center access)
                        </label>
                        {p.brings_own_gear && (
                          <label className="flex items-center gap-1.5 text-blue-800 dark:text-blue-400">
                            <input type="checkbox" checked={p.needs_storage}
                              onChange={e => updateParticipant(i, { needs_storage: e.target.checked })} />
                            📦 Storage
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Center access rate — shown when at least one own-gear traveler */}
              {counts.centerAccess > 0 && (
                <div className="flex items-center justify-between gap-2 p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl">
                  <span className="text-xs text-blue-700 dark:text-blue-400">🏖️ Center access rate ({counts.centerAccess} own-gear · per person / day)</span>
                  <div className="flex items-center gap-1">
                    <NumInput min="0"
                      value={d.center_access_rate}
                      onValue={n => update({ center_access_rate: n })}
                      className="w-20 px-2 py-1.5 border border-blue-300 dark:border-blue-800 rounded text-sm text-center focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <span className="text-xs text-blue-600 dark:text-blue-400">€/day</span>
                  </div>
                </div>
              )}

              {(counts.lessons + counts.rentals + counts.wing + counts.centerAccess) > 0 && (
                <p className="text-sm text-gray-500 dark:text-gray-400 text-right">
                  {[
                    counts.lessons > 0 && `${counts.lessons} lessons`,
                    counts.wing > 0 && `${counts.wing} wing`,
                    counts.rentals > 0 && `${counts.rentals} rental`,
                    counts.centerAccess > 0 && `${counts.centerAccess} center access`,
                  ].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
            )
          })()}

          {/* ── Step 6: Payment ─────────────────────────────────────────── */}
          {step === 6 && (
            <div className="space-y-4">
              <Field label="Amount already paid (€)">
                <NumInput blankZero min="0" value={d.amount_paid}
                  onValue={n => update({ amount_paid: n })}
                  placeholder="0" className={numCls} />
              </Field>

              {/* Saving only ever ADDS the difference as a new payment. Lowering this
                  field writes nothing, so it would silently disagree with the payments
                  already recorded — which is what the accounting actually reads. */}
              {isEditing && d.amount_paid < recordedPaid && (
                <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-sm">
                  <p className="font-semibold text-amber-800 dark:text-amber-400">
                    ⚠️ Lowering this will not remove anything
                  </p>
                  <p className="text-amber-700 dark:text-amber-400 mt-1">
                    {recordedPaid} € of payments are already recorded on this booking.
                    Saving {d.amount_paid} € here adds nothing, and the accounting will keep
                    showing {recordedPaid} € collected. To take money back off, edit or delete
                    the payment in <strong>Accounting → Bookings</strong>.
                  </p>
                </div>
              )}
              {isEditing && d.amount_paid > recordedPaid && (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Saving will add a payment of {d.amount_paid - recordedPaid} € (to verify),
                  on top of the {recordedPaid} € already recorded.
                </p>
              )}

              {/* Summary */}
              <div className="bg-gray-50 dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-800 p-4 space-y-2 text-sm">
                <p className="font-semibold text-gray-700 dark:text-gray-300 mb-2">Summary</p>
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Status</span>
                  <span className={`font-medium capitalize ${d.status === 'confirmed' ? 'text-emerald-700 dark:text-emerald-400' : d.status === 'cancelled' ? 'text-gray-500 dark:text-gray-400' : 'text-amber-700 dark:text-amber-400'}`}>{d.status}</span>
                </div>
                {d.check_in && d.check_out && (
                  <div className="flex justify-between text-gray-600 dark:text-gray-400">
                    <span>🏄 Stay</span>
                    <span>{fmtDate(d.check_in)} → {fmtDate(d.check_out)} ({nights}N)</span>
                  </div>
                )}
                {(d.visa_entry_date || d.visa_exit_date) && (
                  <div className="flex justify-between text-gray-600 dark:text-gray-400">
                    <span>🛂 Visa dates</span>
                    <span>{d.visa_entry_date || '?'} → {d.visa_exit_date || '?'}</span>
                  </div>
                )}
                {d.room_ids.length > 0 && (
                  <div className="flex justify-between text-gray-600 dark:text-gray-400">
                    <span>Room{d.room_ids.length > 1 ? 's' : ''}</span>
                    <span>{d.room_ids.map(rid => {
                      const r = rooms.find(r => r.id === rid)
                      const a = accommodations.find(a => a.id === r?.accommodation_id)
                      return r ? `${a?.name}/${r.name}` : '—'
                    }).join(', ')}</span>
                  </div>
                )}
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Participants</span>
                  <span>{d.participants.length} person{d.participants.length !== 1 ? 's' : ''}</span>
                </div>
                {(d.taxi_arrival || d.taxi_departure) && (
                  <div className="flex justify-between text-gray-600 dark:text-gray-400">
                    <span>Taxis</span>
                    <span>{[d.taxi_arrival && 'arrival', d.taxi_departure && 'departure'].filter(Boolean).join(' + ')}</span>
                  </div>
                )}
                {(d.luggage_count > 0 || d.boardbag_count > 0) && (
                  <div className="flex justify-between text-gray-600 dark:text-gray-400">
                    <span>Baggage</span>
                    <span>{d.luggage_count} bag{d.luggage_count !== 1 ? 's' : ''}{d.boardbag_count > 0 ? ` · ${d.boardbag_count} boardbag${d.boardbag_count !== 1 ? 's' : ''}` : ''}</span>
                  </div>
                )}
                {(() => {
                  const c = deriveActivityCounts(d.participants)
                  if (c.lessons + c.rentals + c.wing + c.centerAccess === 0) return null
                  return (
                    <div className="flex justify-between text-gray-600 dark:text-gray-400">
                      <span>KiteCenter</span>
                      <span>
                        {[
                          c.lessons > 0 && `${c.lessons} lesson${c.lessons > 1 ? 's' : ''}`,
                          c.wing > 0 && `${c.wing} wing`,
                          c.rentals > 0 && `${c.rentals} rental${c.rentals > 1 ? 's' : ''}`,
                          c.centerAccess > 0 && `${c.centerAccess} access`,
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  )
                })()}
              </div>

              <Field label="Internal notes">
                <textarea value={d.notes} onChange={e => update({ notes: e.target.value })}
                  rows={3} placeholder="Allergies, special requests, Google Form reference…" className={inputCls} />
              </Field>
            </div>
          )}

        </div>

        {/* Footer nav */}
        <div className="px-5 py-4 border-t flex gap-3 bg-white dark:bg-gray-900">
          {step > 1 && (
            <button type="button" onClick={back}
              className="px-4 py-2.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg font-medium text-sm">
              ← {i18n.common.btn_back[lang]}
            </button>
          )}
          <div className="flex-1" />
          {step < 6 && (
            <button type="button" onClick={next} disabled={!canProceed[step]}
              className={isEditing
                ? 'px-4 py-2.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50 text-gray-700 dark:text-gray-300 rounded-lg font-medium text-sm'
                : 'px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-200 dark:disabled:bg-gray-700 disabled:text-gray-400 dark:disabled:text-gray-500 text-white rounded-lg font-semibold text-sm transition-colors'}>
              {i18n.common.btn_next[lang]} →
            </button>
          )}
          {/* Editing: save from any step. Creating: only at the end. */}
          {(isEditing || step === 6) && (
            <button type="button" onClick={() => onSave(d, !isEditing, editingBookingId, opened)}
              disabled={isEditing && !(canProceed[1] && canProceed[2])}
              className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 dark:disabled:bg-gray-700 disabled:text-gray-400 dark:disabled:text-gray-500 text-white rounded-lg font-semibold text-sm transition-colors">
              ✓ {isEditing ? i18n.common.btn_save[lang] : i18n.bookings.btn_save_booking[lang]}
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getStatusLabel(lang: Lang): Record<BookingStatus, string> {
  return {
    confirmed:   i18n.bookings.status_confirmed[lang],
    provisional: i18n.bookings.status_provisional[lang],
    cancelled:   i18n.bookings.status_cancelled[lang],
  }
}
const statusColor: Record<BookingStatus, string> = {
  confirmed: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-400',
  provisional: 'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-400',
  cancelled: 'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400',
}

const KITE_LEVEL_LABELS: Record<KiteLevel, string> = {
  'beg-total':      'Beg-Total',
  'beg-bodydrag':   'Beg-BodyDrag',
  'beg-waterstart': 'Beg-WaterStart',
  'intermediate':   'Intermediate',
  'advanced':       'Advanced',
}

/** Who is actually staying, unfolded under the booking row.
 *
 *  This is what Options → "Bookings & Guests" was for, and the only thing it
 *  did that this page could not. Reading a guest list used to mean either that
 *  tab or reopening the six-step wizard — so the list moved here, next to the
 *  ⚠️ that says something about those guests is missing.
 *
 *  Module scope: a component redefined on every render is remounted on every
 *  render. Read-only, so nothing to lose yet, but the rule is the rule. */
function GuestList({ guests }: { guests: BookingParticipant[] }) {
  if (guests.length === 0) {
    return <p className="text-xs text-gray-400 dark:text-gray-500 italic">No guests listed — the visa document needs them.</p>
  }
  return (
    <ul className="space-y-1.5">
      {guests.map(p => (
        <li key={p.id} className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-gray-800 dark:text-gray-200">{p.first_name} {p.last_name ?? ''}</span>
          {p.kite_level && (
            <span className="px-2 py-0.5 rounded text-xs font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-400">
              {KITE_LEVEL_LABELS[p.kite_level]}
            </span>
          )}
          {p.passport_number?.trim()
            ? <span className="text-xs font-mono text-gray-500 dark:text-gray-400">{p.passport_number}</span>
            // Named, not counted: the ⚠️ says a passport is missing, this says whose.
            : <span className="text-xs text-amber-600 dark:text-amber-400">no passport number</span>}
          {p.notes && <span className="text-xs text-gray-400 dark:text-gray-500 italic">{p.notes}</span>}
        </li>
      ))}
    </ul>
  )
}

function getNights(b: Booking) {
  if (!b.check_in || !b.check_out) return 0
  return Math.max(0, (new Date(b.check_out).getTime() - new Date(b.check_in).getTime()) / 86400000)
}

type FilterKey = 'all' | 'complete' | 'incomplete' | 'upcoming' | 'active' | 'confirmed' | 'provisional' | 'cancelled' | 'walkins'

type SortKey = 'booking_number' | 'client' | 'check_in' | 'status'
type SortDir = 'asc' | 'desc'

function getFilters(lang: Lang): { key: FilterKey; label: string }[] {
  return [
    { key: 'all',         label: i18n.bookings.filter_all[lang] },
    { key: 'complete',    label: `✅ ${i18n.bookings.filter_complete[lang]}` },
    { key: 'incomplete',  label: `⚠️ ${i18n.bookings.filter_incomplete[lang]}` },
    { key: 'upcoming',    label: `📅 ${i18n.bookings.filter_upcoming[lang]}` },
    { key: 'active',      label: `🏄 ${i18n.bookings.filter_active[lang]}` },
    { key: 'confirmed',   label: i18n.bookings.status_confirmed[lang] },
    { key: 'provisional', label: i18n.bookings.status_provisional[lang] },
    { key: 'cancelled',   label: i18n.bookings.status_cancelled[lang] },
    { key: 'walkins',     label: `🚶 ${i18n.bookings.filter_walkins[lang]}` },
  ]
}

// ─── Main page ─────────────────────────────────────────────────────────────────

interface BookingsPageProps {
  initialEditBookingId?: string | null
  onEditOpened?: () => void
  /** Quotes, step 3: open the wizard prefilled from an accepted quote. */
  quoteBooking?: QuoteBookingStart | null
  onQuoteBookingOpened?: () => void
}

export default function BookingsPage({ initialEditBookingId, onEditOpened, quoteBooking, onQuoteBookingOpened }: BookingsPageProps = {}) {
  const { lang } = useLanguage()
  const FILTERS = getFilters(lang)
  const statusLabel = getStatusLabel(lang)
  const { data: bookings, loading, error, refresh: refreshBookings } = useBookings()
  const { data: clients, loading: clientsLoading, error: clientsError, refresh: refreshClients } = useClients()
  const bookingRoomsQ = useBookingRooms()
  const { data: bookingRooms, refresh: refreshBookingRooms } = bookingRoomsQ
  const bookingRoomPricesQ = useBookingRoomPrices()
  const bookingRoomPricesData = bookingRoomPricesQ.data
  const roomsQ = useRooms()
  const rooms = roomsQ.data
  const accommodationsQ = useAccommodations()
  const accommodations = accommodationsQ.data
  const { data: agencies } = useAgencies()
  const { data: houseRentals } = useTable<HouseRental>('house_rentals')
  // The list only ever marks whole bookings, so no invoice lines are needed:
  // agencyMarker falls straight through to the booking's own agency_id.
  const agencyLookup = { agencies, bookings, agencyBillingLines: [] }
  // Read only to show where a booking came from (enquiries.booking_id). Nothing
  // here writes to enquiries — the conversion already did that.
  const { data: enquiries } = useTable<Enquiry>('enquiries')
  const { data: sources } = useTable<EnquirySource>('enquiry_sources', { order: 'sort_order' })
  const roomRatesQ = useTable<RoomRate>('room_rates')
  const roomRatesData = roomRatesQ.data
  const externalStaysQ = useTable<ExternalAccommodationBooking>('external_accommodation_bookings')
  const { data: externalStaysData, refresh: refreshExternalStays } = externalStaysQ
  const { data: priceItemsData } = useTable<PriceItem>('price_items')
  // €/day per own-gear guest, from Options → Pricing. 0 when nothing is configured:
  // the rate is shown and editable on the booking, so a missing one is visible.
  const centerAccessRate = getConfiguredRate(priceItemsData, 'center_access') ?? 0
  const { data: taxiDrivers } = useTaxiDrivers()
  const taxiTripsQ = useTaxiTrips()
  const { data: taxiTrips, refresh: refreshTaxiTrips } = taxiTripsQ
  const participantsQ = useBookingParticipants()
  const participantsData = participantsQ.data
  const { data: lessonsData } = useTable<Lesson>('lessons')
  const { data: rentalsData } = useTable<EquipmentRental>('equipment_rentals')
  const { data: paymentsData } = useTable<Payment>('payments')
  const { data: taxiPricingData } = useTable<TaxiPricingDefaults>('taxi_pricing_defaults', { order: 'updated_at', ascending: false })
  const taxiPricing = taxiPricingData[0] ?? FALLBACK_TAXI_PRICING
  // What the accounting holds for a booking. `bookings.amount_paid` is stale
  // (left at 0 on bookings paid through Accounting), so the wizard's "already
  // paid" field is filled from, and compared against, this — never the column.
  const recordedPaidFor = (bookingId: string | undefined) => paymentsData
    .filter(p => p.booking_id === bookingId && !p.is_discount)
    .reduce((s, p) => s + p.amount, 0)
  const [bookingParticipants, setBookingParticipants] = useState<BookingParticipant[]>([])
  useEffect(() => setBookingParticipants(participantsData), [participantsData])

  // The page is mounted on arrival, so a booking asked from a quote opens with it.
  const [wizard, setWizard] = useState<{ open: boolean; editing: Booking | null; fromQuote?: QuoteBookingStart }>(
    () => quoteBooking ? { open: true, editing: null, fromQuote: quoteBooking } : { open: false, editing: null })
  useEffect(() => { if (quoteBooking) onQuoteBookingOpened?.() }, [quoteBooking, onQuoteBookingOpened])

  // The edit form is built from these tables, and saving it REPLACES the guests,
  // rooms, frozen prices and external stays with whatever the form holds. Opened
  // before one of them had arrived — or after a read failed, which also leaves
  // `[]` — the form holds nothing, and saving wipes the real rows. That is how
  // #028 and #025 lost their travellers in Sept. 2026 (booking opened from the
  // Planning while the guests were still loading). So the form only mounts once
  // every source is in, and never on a failed read.
  const editSources = [
    { loading, error }, { loading: clientsLoading, error: clientsError },
    bookingRoomsQ, bookingRoomPricesQ, roomsQ, accommodationsQ, roomRatesQ, externalStaysQ, participantsQ,
    // Not loaded yet, every transfer looks missing — and saving could double one.
    taxiTripsQ,
  ]
  const editDataLoading = editSources.some(q => q.loading)
  const editDataError = editSources.find(q => q.error)?.error ?? null
  // Latched once shown: a background refresh flips `loading` back on, and that
  // must not unmount a form the user is typing in.
  const [editShown, setEditShown] = useState(false)
  useEffect(() => {
    if (!wizard.editing) setEditShown(false)
    else if (!editDataLoading && !editDataError) setEditShown(true)
  }, [wizard.editing, editDataLoading, editDataError])
  const [filter, setFilter] = useState<FilterKey>('all')
  const [nameSearch, setNameSearch] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'booking_number', dir: 'desc' })
  /** Which booking has its guest list unfolded. One at a time: the point is to
   *  answer "who is in #023", not to turn the list into a wall of names. */
  const [openGuestsId, setOpenGuestsId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  /** The last save of the open form went through only in part: the next one must
   *  write everything, the form as opened no longer matches the database. */
  const savedInPart = useRef(false)

  const getClientName = (id: string) => {
    const c = clients.find(c => c.id === id)
    return c ? `${c.first_name} ${c.last_name}` : '?'
  }

  /** The enquiry a booking was converted from, if any — the 📣 in the list. */
  const originOf = (bookingId: string) => enquiries.find(e => e.booking_id === bookingId) ?? null

  const getRoomLabel = (bookingId: string) => {
    const brs = bookingRooms.filter(b => b.booking_id === bookingId)
    if (brs.length === 0) return '—'
    return brs.map(br => {
      const r = rooms.find(r => r.id === br.room_id)
      const a = accommodations.find(a => a.id === r?.accommodation_id)
      return r ? `${a?.name}/${r.name}` : '—'
    }).join(', ')
  }

  function openNew() { setWizard({ open: true, editing: null }) }
  function openEdit(b: Booking) { savedInPart.current = false; setWizard({ open: true, editing: b }) }
  function closeWizard() { setWizard({ open: false, editing: null }) }

  useEffect(() => {
    if (!initialEditBookingId || loading) return
    const b = bookings.find(b => b.id === initialEditBookingId)
    if (b) { openEdit(b); onEditOpened?.() }
  }, [initialEditBookingId, bookings, loading])

  async function handleSave(data: WizardData, isNew: boolean, editingId: string | null, opened: WizardData) {
    setSaving(true)
    const writeAll = isNew || savedInPart.current
    const edited = editedParts(opened, data)
    let clientId = data.client_id

    // 0. Check for date conflicts on rooms
    //    (an edit that moves neither dates, rooms nor status takes no new room;
    //    a cancelled booking holds none, whether it is this one or the other)
    const hasConflict = data.status !== 'cancelled' && (writeAll || edited.occupancy) && data.room_ids.some(roomId => {
      const existingBookings = bookings.filter(b =>
        b.id !== editingId && b.status !== 'cancelled' && // exclude current booking if editing
        bookingRooms.some(br => br.booking_id === b.id && br.room_id === roomId)
      )
      return existingBookings.some(b => {
        const checkIn = new Date(data.check_in).getTime()
        const checkOut = new Date(data.check_out).getTime()
        const existingIn = new Date(b.check_in).getTime()
        const existingOut = new Date(b.check_out).getTime()
        return !(checkOut <= existingIn || checkIn >= existingOut)
      })
    })
    if (hasConflict) {
      notifyError('⚠️ This room is already booked during this period. Please choose different dates or rooms.')
      setSaving(false)
      return
    }

    // 0 bis. Refuse to cancel a booking that already consumed billable services.
    // Cancelling would drop the revenue while the instructor still gets paid —
    // a silent loss on the season result. Taxi transfers are excluded: they are
    // auto-created with the booking, long before anything actually happened.
    if (data.status === 'cancelled' && editingId) {
      const lessonCount = lessonsData.filter(l => l.booking_id === editingId).length
      const rentalCount = rentalsData.filter(r => r.booking_id === editingId).length
      if (lessonCount > 0 || rentalCount > 0) {
        const what = [
          lessonCount > 0 && `${lessonCount} lesson${lessonCount > 1 ? 's' : ''}`,
          rentalCount > 0 && `${rentalCount} rental${rentalCount > 1 ? 's' : ''}`,
        ].filter(Boolean).join(' and ')
        notifyError(
          `⛔ This booking cannot be cancelled — it already has ${what} recorded.\n\n` +
          `Those are billed to the client and paid to the instructor. Remove them from ` +
          `the Planning first if they really did not happen, then cancel the booking.`
        )
        setSaving(false)
        return
      }
    }

    // 0 ter. Cancelling leaves the booking's taxi transfers behind — #034 kept a
    // "needs details" trip a driver could have been sent for. Offer to drop the
    // ones still to come; the past/done ones are history and stay.
    let tripsToDelete: string[] = []
    if (data.status === 'cancelled' && editingId && wizard.editing?.status !== 'cancelled') {
      const today = todayISO()
      const upcoming = taxiTrips.filter(t => t.booking_id === editingId && t.date >= today && t.status !== 'done')
      if (upcoming.length > 0) {
        const list = upcoming.map(t => `• ${t.date.split('-').reverse().join('/')} — ${t.type}`).join('\n')
        if (await askConfirm(
          `This booking still has ${upcoming.length} taxi transfer${upcoming.length > 1 ? 's' : ''} planned:\n${list}\n\n` +
          `Delete = remove ${upcoming.length > 1 ? 'them' : 'it'} with the cancellation.\n` +
          `Keep = leave ${upcoming.length > 1 ? 'them' : 'it'} in Taxis, flagged "booking cancelled".`,
          { confirmLabel: 'Delete', cancelLabel: 'Keep' },
        )) tripsToDelete = upcoming.map(t => t.id)
      }
    }

    // 1. Create new client if needed
    if (!clientId && data.new_client_first_name) {
      const { data: newClientData, error: clientErr } = await supabase
        .from('clients')
        .insert({
          first_name: data.new_client_first_name,
          last_name: data.new_client_last_name,
          email: data.new_client_email || null,
          phone: data.new_client_phone || null,
          nationality: data.new_client_nationality || null,
          kite_level: data.new_client_kite_level || null,
          notes: null, passport_number: null, birth_date: null, import_id: null,
          emergency_contact_name: null, emergency_contact_phone: null,
          emergency_contact_email: null, emergency_contact_relation: null,
        })
        .select('id')
        .single()
      if (clientErr) {
        console.error('Client insert error:', clientErr)
        notifyError('Error creating client: ' + clientErr.message)
        setSaving(false)
        return
      }
      clientId = newClientData.id
      refreshClients()
    }

    if (!clientId) {
      notifyInfo('Please select or create a client.')
      setSaving(false)
      return
    }

    // 2. Insert or update booking
    const fieldsOf = (w: WizardData, forClient: string) => ({
      client_id: forClient,
      agency_id: w.agency_id || null,
      linked_booking_id: w.linked_booking_id || null,
      check_in: w.check_in,
      check_out: w.check_out,
      visa_entry_date: w.visa_entry_date || null,
      visa_exit_date: w.visa_exit_date || null,
      status: w.status,
      notes: w.notes || null,
      // num_* counters derived from the per-traveler activity flags (kept in sync below)
      ...activityCountColumns(w.participants.filter(p => p.first_name.trim())),
      center_access_rate: w.center_access_rate,
      arrival_time: w.arrival_time || null,
      departure_time: w.departure_time || null,
      ...travelPatch(w),
      luggage_count: w.luggage_count,
      boardbag_count: w.boardbag_count,
      taxi_arrival: w.taxi_arrival,
      taxi_departure: w.taxi_departure,
      couples_count: w.couples_count,
      children_count: w.children_count,
      // No amount_paid: the column was dropped (2026-10-19). The field of step 6
      // only feeds the payment it creates below.
      // The label, resolved to English like the public form does, so a source
      // picked here and one picked there are the same answer in the stats.
      referral_source: referralLabel({ sourceId: w.source_id, freeText: w.referral_source }, sources) || null,
      emergency_contact_name: null,
      emergency_contact_phone: null,
      emergency_contact_email: null,
    })
    const bookingFields = fieldsOf(data, clientId)

    let bookingId: string
    if (isNew) {
      // booking_number auto-assigned by DB sequence
      const { data: saved, error: bookingErr } = await supabase
        .from('bookings')
        .insert({ ...bookingFields, import_id: null })
        .select('id')
        .single()
      if (bookingErr) {
        console.error('Booking insert error:', bookingErr)
        notifyError('Error saving booking: ' + bookingErr.message)
        setSaving(false)
        return
      }
      bookingId = saved.id
    } else {
      bookingId = wizard.editing!.id
      const patch = writeAll ? bookingFields : changedFields(fieldsOf(opened, opened.client_id), bookingFields)
      // The form shows today's rate when none was frozen; without it, the center
      // access of this booking would be billed 0.
      if (bookingFields.num_center_access > 0 && wizard.editing!.center_access_rate == null) {
        patch.center_access_rate = bookingFields.center_access_rate
      }
      if (Object.keys(patch).length > 0) {
        // .select().single(): an update that reaches no row must be an error.
        const { error: bookingErr } = await supabase
          .from('bookings').update(patch).eq('id', bookingId).select('id').single()
        if (bookingErr) {
          console.error('Booking update error:', bookingErr)
          notifyError('Error saving booking: ' + bookingErr.message)
          setSaving(false)
          return
        }
      }
    }

    // Steps 2b and 4–7 each write a different table, and none of them used to
    // be checked: a booking could come out of a "successful" save with no rooms,
    // no frozen prices, or a payment that was never recorded. Failures are
    // collected and shown together rather than swallowed.
    const problems: string[] = []

    // 2b. The chosen source id, in its own UPDATE — on purpose.
    //     `bookings.source_id` arrives with the 2026-09-03 migration. Folding it
    //     into the insert above would mean a database without that migration
    //     could not create a booking at all: the front door, broken by a
    //     statistic. Here the worst case is a line in the "not everything went
    //     with it" summary, and the label is already saved either way.
    const chosenSourceId = data.source_id && data.source_id !== 'other' ? data.source_id : null
    const { error: sourceErr } = writeAll || data.source_id !== opened.source_id
      ? await supabase.from('bookings').update({ source_id: chosenSourceId }).eq('id', bookingId)
      : { error: null }
    if (sourceErr) problems.push(`the "how did you hear about us" answer was not recorded (${sourceErr.message})`)

    // 3. Guests — reconcile, never wipe. lessons, equipment_rentals and
    //    agency_billing_lines point to booking_participants.id, so deleting and
    //    re-inserting every guest on each save orphaned those links (empty names,
    //    silently). Kept guests are updated in place (same id), new ones inserted,
    //    and only the guests removed in the form are deleted.
    const guestRow = (p: ParticipantData) => ({
      first_name: p.first_name.trim(),
      last_name: p.last_name.trim() || null,
      passport_number: p.passport_number.trim() || null,
      kite_level: p.kite_level || null,
      client_id: p.client_id || null,
      does_kite: p.does_kite, brings_own_gear: p.brings_own_gear, needs_storage: p.needs_storage,
      wants_kite_lessons: p.wants_kite_lessons, wants_kite_rental: p.wants_kite_rental, wants_wing_lessons: p.wants_wing_lessons,
    })

    // If no participants entered, auto-add the main client
    const named = data.participants.filter(p => p.first_name.trim())
    const autoList: ParticipantData[] = named.length === 0 ? (() => {
      const firstName = data.new_client_first_name || clients.find(c => c.id === clientId)?.first_name || ''
      const lastName  = data.new_client_last_name  || clients.find(c => c.id === clientId)?.last_name  || ''
      return firstName ? [{ ...EMPTY_ACTIVITY, id: 'auto', first_name: firstName, last_name: lastName, passport_number: '', kite_level: '', client_id: '' }] : []
    })() : []
    const guests = named.length > 0 ? named : autoList

    if (writeAll || edited.guests) {
      const { data: dbRows, error: selErr } = await supabase.from('booking_participants').select('id').eq('booking_id', bookingId)
      if (selErr) {
        problems.push(`the guest list could not be read, so guests were left unchanged (${selErr.message})`)
      } else {
        const dbIds = new Set((dbRows ?? []).map(r => r.id as string))
        const loadedIds = new Set(data.loaded_participant_ids)
        const unknownIds = [...dbIds].filter(id => !loadedIds.has(id))
        if (unknownIds.length > 0) {
          // The database holds guests this form never displayed (it was opened
          // before they loaded, or someone added them meanwhile). Saving the form's
          // list would delete them — how #028 lost three travellers. Leave it all.
          problems.push(`the guest list changed since this booking was opened, so guests were left unchanged — re-open the booking to edit them`)
        } else {
          const keptGuests = guests.filter(p => dbIds.has(p.id))
          const newGuests  = guests.filter(p => !dbIds.has(p.id))
          const removedIds = [...dbIds].filter(id => !keptGuests.some(p => p.id === id))

          if (removedIds.length > 0) {
            const { error } = await supabase.from('booking_participants').delete().in('id', removedIds)
            if (error) problems.push(`removed guests could not be deleted (${error.message})`)
          }
          for (const p of keptGuests) {
            const { error } = await supabase.from('booking_participants').update(guestRow(p)).eq('id', p.id)
            if (error) problems.push(`guest ${p.first_name} could not be updated (${error.message})`)
          }
          if (newGuests.length > 0) {
            const { error } = await supabase.from('booking_participants').insert(
              newGuests.map(p => ({ booking_id: bookingId, ...guestRow(p), notes: null }))
            )
            if (error) problems.push(`new guests could not be saved (${error.message})`)
          }

          // Reload this booking's guests so every screen sees the real ids
          const { data: fresh, error: freshErr } = await supabase.from('booking_participants').select('*').eq('booking_id', bookingId)
          if (freshErr) {
            problems.push(`the guest list could not be reloaded (${freshErr.message})`)
          } else {
            setBookingParticipants(prev => [
              ...prev.filter(p => p.booking_id !== bookingId),
              ...((fresh ?? []) as BookingParticipant[]),
            ])
          }
        }
      }
    }

    // 4. Booking rooms (delete all + re-insert)
    //    Destructive on purpose: the old set goes before the new one lands, so a
    //    failed re-insert leaves the booking with NO rooms. That has to be said
    //    out loud — not discovered weeks later in the planning.
    if (writeAll || edited.rooms) {
      const { error: roomsDelErr } = await supabase.from('booking_rooms').delete().eq('booking_id', bookingId)
      if (roomsDelErr) problems.push(`Rooms were not updated (${roomsDelErr.message}). The previous ones are still in place.`)
      else if (data.room_ids.length > 0) {
        const { error: roomsInsErr } = await supabase.from('booking_rooms').insert(
          data.room_ids.map(rid => ({ booking_id: bookingId, room_id: rid }))
        )
        if (roomsInsErr) problems.push(`⚠️ THIS BOOKING NOW HAS NO ROOMS (${roomsInsErr.message}). Re-open it and set them again.`)
      }
    }

    // 5. Booking room prices (delete all + re-insert)
    //    Same shape, and these are the frozen prices: losing them makes the
    //    booking fall back to today's rates instead of the agreed ones.
    //    What was set on a room from Accounting survives the re-insert as long
    //    as the room stays: its agency line, "paid to Palmeiras", and the price
    //    note if the price itself did not change. Before, any edit of the
    //    booking silently wiped them. Keys are only sent when set, so a column
    //    not yet migrated is never named in the insert.
    if (writeAll || edited.roomPrices) {
      const previousPrices = isNew ? [] : bookingRoomPricesData.filter(p => p.booking_id === bookingId)
      const { error: pricesDelErr } = await supabase.from('booking_room_prices').delete().eq('booking_id', bookingId)
      if (pricesDelErr) problems.push(`Room prices were not updated (${pricesDelErr.message}). The previous ones are still in place.`)
      else if (data.room_ids.length > 0) {
        const { error: pricesInsErr } = await supabase.from('booking_room_prices').insert(
          data.room_ids.map(rid => {
            const prev = previousPrices.find(p => p.room_id === rid)
            const price = data.room_prices[rid] ?? 0
            return {
              booking_id: bookingId,
              room_id: rid,
              price_per_night: price,
              override_note: prev && prev.price_per_night === price ? prev.override_note : null,
              ...(prev?.agency_billing_line_id ? { agency_billing_line_id: prev.agency_billing_line_id } : {}),
              ...(prev?.paid_to_owner ? { paid_to_owner: true } : {}),
            }
          })
        )
        if (pricesInsErr) problems.push(`⚠️ THIS BOOKING HAS NO FROZEN PRICES (${pricesInsErr.message}). Re-open it and set them again, or it will be billed at today's rates.`)
      }
    }

    // 5b. External stays (delete all + re-insert, same shape as the rooms above).
    //     Nothing to freeze per night here: the row IS the agreed price, for the
    //     whole stay. One row per externally-billed accommodation, even when the
    //     booking occupies several of its spots.
    if (writeAll || edited.externalStays) {
      const { error: extDelErr } = await supabase
        .from('external_accommodation_bookings').delete().eq('booking_id', bookingId)
      if (extDelErr) problems.push(`External stays were not updated (${extDelErr.message}). The previous ones are still in place.`)
      else {
        const extRows = Object.entries(data.external_stays).map(([accId, amt]) => ({
          booking_id:       bookingId,
          accommodation_id: accId,
          check_in:         data.check_in,
          check_out:        data.check_out,
          total_cost:       amt.cost,
          total_sell_price: amt.sell,
          notes:            null,
        }))
        if (extRows.length > 0) {
          const { error: extInsErr } = await supabase.from('external_accommodation_bookings').insert(extRows)
          if (extInsErr) problems.push(`⚠️ THE EXTERNAL STAY WAS NOT SAVED (${extInsErr.message}). Its cost and price are lost — re-open the booking and set them again.`)
        }
      }
    }

    // 6. Auto-create an unverified payment for any INCREASE in "amount already paid".
    //    New booking → previous is 0. Edit → only the added delta (idempotent: re-saving
    //    without changing the field creates nothing; bumping it creates the difference).
    //    Reductions are ignored here (adjust manually in Accounting → Bookings).
    //    The baseline is the payments actually recorded, not bookings.amount_paid:
    //    that column is stale, and typing the real total over it paid twice.
    const prevPaid  = isNew ? 0 : recordedPaidFor(wizard.editing?.id)
    const paidDelta = data.amount_paid - prevPaid
    if (paidDelta > 0 && (isNew || edited.amountPaid)) {
      const { error: payErr } = await supabase.from('payments').insert({
        booking_id:  bookingId,
        date:        todayISO(),
        amount:      paidDelta,
        method:      'transfer',
        is_deposit:  false,
        is_verified: false,
        is_discount: false,
        notes:       'Auto-created from booking — to verify',
      })
      if (payErr) problems.push(`⚠️ THE ${paidDelta}€ PAYMENT WAS NOT RECORDED (${payErr.message}). Add it by hand in Accounting → Bookings.`)
    }

    // 7. Auto-create taxi trips — when to is decided by shouldCreateTransfer().
    //    An edit used to re-create any missing trip behind a ticked box, so a
    //    transfer deleted on purpose, or shared with another booking, came back
    //    at every save. Now the Transport step says it is missing and offers it.
    if (tripsToDelete.length > 0) {
      const { error: delErr } = await supabase.from('taxi_trips').delete().in('id', tripsToDelete)
      if (delErr) problems.push(`The taxi transfers were NOT deleted (${delErr.message}). Remove them in Taxis — a driver could still be sent.`)
      refreshTaxiTrips()
    }
    const existingTripTypes = new Set(taxiTrips.filter(t => t.booking_id === bookingId).map(t => t.type))
    const isCancelled       = data.status === 'cancelled'
    const wantsNewArrival   = shouldCreateTransfer({
      isNew, cancelled: isCancelled, tripExists: existingTripTypes.has('aero-to-center'),
      wantedBefore: opened.taxi_arrival, wantedNow: data.taxi_arrival, requested: data.create_arrival_trip,
    })
    const wantsNewDeparture = shouldCreateTransfer({
      isNew, cancelled: isCancelled, tripExists: existingTripTypes.has('center-to-aero'),
      wantedBefore: opened.taxi_departure, wantedNow: data.taxi_departure, requested: data.create_departure_trip,
    })

    if (wantsNewArrival || wantsNewDeparture) {
      const nbPersons = data.participants.filter(p => p.first_name.trim()).length || 1
      const driver = data.taxi_driver_id ? taxiDrivers.find(dr => dr.id === data.taxi_driver_id) : null
      // No driver chosen yet: the standard tariff, as when a request is converted
      // (SubmissionsPage) — a car for up to 3, a bigger group is priced by hand.
      // It used to fall back to 0 € / 0 MZN: the client was never billed (#035).
      const smallTaxi = nbPersons <= 3
      const tariff = driver
        ? { price_eur: driver.default_price_eur, price_driver_mzn: driver.default_driver_mzn, margin_manager_mzn: driver.default_manager_mzn }
        : { price_eur:          smallTaxi ? taxiPricing.default_price_eur   : 0,
            price_driver_mzn:   smallTaxi ? taxiPricing.default_driver_mzn  : 0,
            margin_manager_mzn: smallTaxi ? taxiPricing.default_manager_mzn : 0 }
      // The client pays what the quote said (step 3); what we pay stays the tariff.
      if (data.taxi_price_eur !== null) tariff.price_eur = data.taxi_price_eur
      const taxiBase = {
        booking_id:         bookingId,
        taxi_driver_id:     driver?.id ?? null,
        status:             (driver ? 'confirmed' : 'needs_details') as 'confirmed' | 'needs_details',
        nb_persons:         nbPersons,
        nb_luggage:         data.luggage_count,
        nb_boardbags:       data.boardbag_count,
        notes:              null,
        ...tariff,
      }
      if (wantsNewArrival) {
        const { error: taxiInErr } = await supabase.from('taxi_trips').insert({
          ...taxiBase,
          date:       data.check_in,
          start_time: data.arrival_time || '00:00',
          type:       'aero-to-center',
        })
        if (taxiInErr) problems.push(`The arrival transfer was not created (${taxiInErr.message}). Add it in Taxis.`)
      }
      if (wantsNewDeparture) {
        const { error: taxiOutErr } = await supabase.from('taxi_trips').insert({
          ...taxiBase,
          date:       data.check_out,
          start_time: data.departure_time || '00:00',
          type:       'center-to-aero',
        })
        if (taxiOutErr) problems.push(`The departure transfer was not created (${taxiOutErr.message}). Add it in Taxis.`)
      }
      refreshTaxiTrips()
    }

    // 8. Born from a quote or a prospect: the quote (if any) is accepted and points here, the enquiry is won.
    if (isNew && wizard.fromQuote) {
      const f = wizard.fromQuote
      const linkErr = await linkQuoteToBooking({ quoteId: f.quoteId, optionId: f.optionId, enquiryId: f.enquiryId }, bookingId, clientId)
      if (linkErr) problems.push(linkErr)
    }

    refreshBookings()
    refreshBookingRooms()
    refreshExternalStays()
    setSaving(false)

    if (problems.length > 0) {
      savedInPart.current = true
      // The booking row itself saved (steps 1–3 return early on failure); it is
      // the rows hanging off it that are missing. Keep the wizard open so the
      // booking is right there to fix.
      notifyError(`The booking was saved, but not everything went with it:\n\n${problems.map(p => `• ${p}`).join('\n\n')}`)
      return
    }
    closeWizard()
  }

  async function handleDelete(id: string) {
    const blocked = await whatBlocksDelete('bookings', id)
    if (blocked) { notifyInfo(`This booking can't be deleted: ${blocked}. Set its status to Cancelled instead.`); return }
    if (!await askConfirm('Delete this booking? Its guests, rooms and frozen prices go with it.')) return
    const { error: err } = await supabase.from('bookings').delete().eq('id', id)
    if (err) { notifyError('Delete error: ' + deleteErrorMessage(err)); return }
    refreshBookings()
    refreshBookingRooms()
  }

  /** The wizard as an accepted quote option fills it (utils/quoteToBooking.ts). */
  function quoteToWizard(f: QuoteBookingStart): WizardData {
    const p = f.plan
    return {
      ...EMPTY_WIZARD,
      center_access_rate: centerAccessRate,
      client_id: f.clientId ?? '',
      new_client_first_name: f.clientId ? '' : f.newClient.first,
      new_client_last_name: f.clientId ? '' : f.newClient.last,
      new_client_email: f.clientId ? '' : f.newClient.email,
      new_client_phone: f.clientId ? '' : f.newClient.phone,
      agency_id: p.agencyId ?? '',
      source_id: f.sourceId ?? '',
      check_in: p.checkIn ?? '', check_out: p.checkOut ?? '',
      room_ids: p.roomIds, room_prices: p.roomPrices, external_stays: p.externalStays,
      status: 'provisional',
      taxi_arrival: p.taxiArrival, taxi_departure: p.taxiDeparture, taxi_price_eur: p.taxiPriceEur,
    }
  }

  function bookingToWizard(b: Booking): WizardData {
    const brs = bookingRooms.filter(r => r.booking_id === b.id)
    const existingPrices = bookingRoomPricesData.filter(p => p.booking_id === b.id)
    const room_prices: Record<string, number> = {}
    const bookedRoomIds = brs.map(br => br.room_id)
    brs.forEach(br => {
      const snap = existingPrices.find(p => p.room_id === br.room_id)
      room_prices[br.room_id] = snap?.price_per_night
        ?? getBaseNightlyRate(br.room_id, bookedRoomIds, rooms, accommodations, roomRatesData)
    })
    return {
      ...EMPTY_WIZARD,
      client_id: b.client_id,
      agency_id: b.agency_id ?? '',
      linked_booking_id: b.linked_booking_id ?? '',
      // 'other' when a label was typed but no listed source was chosen — that is
      // exactly what the free line means on the way back in.
      source_id: b.source_id ?? (b.referral_source ? 'other' : ''),
      referral_source: b.source_id ? '' : (b.referral_source ?? ''),
      check_in: b.check_in, check_out: b.check_out,
      visa_entry_date: b.visa_entry_date ?? '', visa_exit_date: b.visa_exit_date ?? '',
      room_ids: brs.map(r => r.room_id),
      room_prices,
      external_stays: Object.fromEntries(
        externalStaysData
          .filter(e => e.booking_id === b.id)
          .map(e => [e.accommodation_id, { cost: e.total_cost, sell: e.total_sell_price }])
      ),
      status: b.status,
      participants: (() => {
        const existing = bookingParticipants.filter(p => p.booking_id === b.id).map(p => ({
          id: p.id,
          first_name: p.first_name,
          last_name: p.last_name ?? '',
          passport_number: p.passport_number ?? '',
          kite_level: (p.kite_level ?? '') as ParticipantData['kite_level'],
          client_id: p.client_id ?? '',
          does_kite: p.does_kite, brings_own_gear: p.brings_own_gear, needs_storage: p.needs_storage,
          wants_kite_lessons: p.wants_kite_lessons, wants_kite_rental: p.wants_kite_rental, wants_wing_lessons: p.wants_wing_lessons,
        }))
        if (existing.length > 0) return existing
        // No participants yet — pre-fill with main client
        const c = clients.find(cl => cl.id === b.client_id)
        return c ? [{ id: `pre_${b.id}`, first_name: c.first_name, last_name: c.last_name, passport_number: c.passport_number ?? '', kite_level: (c.kite_level ?? '') as ParticipantData['kite_level'], client_id: c.id, ...EMPTY_ACTIVITY }] : []
      })(),
      loaded_participant_ids: bookingParticipants.filter(p => p.booking_id === b.id).map(p => p.id),
      couples_count: b.couples_count, children_count: b.children_count,
      arrival_time: b.arrival_time ?? '', departure_time: b.departure_time ?? '',
      arrival_by: isTravelBy(b.arrival_by) ? b.arrival_by : '', arrival_detail: b.arrival_detail ?? '',
      departure_by: isTravelBy(b.departure_by) ? b.departure_by : '', departure_detail: b.departure_detail ?? '',
      travel_columns: 'arrival_by' in b,
      taxi_arrival: b.taxi_arrival, taxi_departure: b.taxi_departure, taxi_driver_id: null, taxi_price_eur: null,
      luggage_count: b.luggage_count, boardbag_count: b.boardbag_count,
      center_access_rate: b.center_access_rate ?? centerAccessRate,
      amount_paid: recordedPaidFor(b.id), notes: b.notes ?? '',
    }
  }

  const today = todayISO()

  const nameQuery = nameSearch.trim().toLowerCase()
  function matchesNameSearch(b: Booking): boolean {
    if (!nameQuery) return true
    const client = clients.find(c => c.id === b.client_id)
    if (client) {
      if (`${client.first_name} ${client.last_name}`.toLowerCase().includes(nameQuery)) return true
      if (client.email?.toLowerCase().includes(nameQuery)) return true
      if (client.passport_number?.toLowerCase().includes(nameQuery)) return true
    }
    return bookingParticipants.some(p =>
      p.booking_id === b.id && (
        `${p.first_name} ${p.last_name}`.toLowerCase().includes(nameQuery) ||
        p.passport_number?.toLowerCase().includes(nameQuery)
      )
    )
  }

  const unsortedFilteredBookings = bookings.filter(b => {
    if (!matchesNameSearch(b)) return false
    // Walk-in visits (one lesson or rental, utils/dayVisitor.ts) come often and
    // would bury the stays: they have their own chip and stay out of the others.
    if (filter === 'walkins') return isDayVisitor(b)
    if (isDayVisitor(b)) return false
    const hasRoom = bookingRooms.some(br => br.booking_id === b.id)
    const missing = getMissingFields(b, hasRoom, bookingParticipants, taxiTrips)
    const isComplete = missing.length === 0
    const isUpcoming = b.check_in > today
    const isActive = b.check_in <= today && b.check_out > today
    switch (filter) {
      case 'complete':    return isComplete
      case 'incomplete':  return !isComplete && b.status !== 'cancelled'
      case 'upcoming':    return isUpcoming && b.status !== 'cancelled'
      case 'active':      return isActive && b.status !== 'cancelled'
      case 'confirmed':   return b.status === 'confirmed'
      case 'provisional': return b.status === 'provisional'
      case 'cancelled':   return b.status === 'cancelled'
      default:            return true
    }
  })

  function toggleSort(key: SortKey) {
    setSort(prev => prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' })
  }

  const filteredBookings = [...unsortedFilteredBookings].sort((a, b) => {
    let cmp = 0
    switch (sort.key) {
      case 'booking_number': cmp = a.booking_number - b.booking_number; break
      case 'client':          cmp = getClientName(a.client_id).localeCompare(getClientName(b.client_id)); break
      case 'check_in':        cmp = a.check_in.localeCompare(b.check_in); break
      case 'status':          cmp = a.status.localeCompare(b.status); break
    }
    return sort.dir === 'asc' ? cmp : -cmp
  })

  function SortHeader({ sortKey, label, className }: { sortKey: SortKey; label: string; className?: string }) {
    const active = sort.key === sortKey
    return (
      <th className={`px-3 py-2 text-left font-semibold text-gray-500 dark:text-gray-400 cursor-pointer select-none hover:text-gray-700 dark:hover:text-gray-300 ${className ?? ''}`}
        onClick={() => toggleSort(sortKey)}>
        {label}{active && <span className="ml-1">{sort.dir === 'asc' ? '▲' : '▼'}</span>}
      </th>
    )
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center">
        <p className="text-gray-500 dark:text-gray-400">{i18n.bookings.msg_loading_bookings[lang]}</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center">
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg p-6 max-w-md">
          <p className="text-red-700 dark:text-red-400 font-semibold">{i18n.bookings.msg_error_loading[lang]}</p>
          <p className="text-red-600 dark:text-red-400 text-sm mt-1">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="max-w-6xl mx-auto px-4 py-4">

        <div className="flex flex-row items-center justify-between gap-4 mb-4">
          <p className="text-gray-500 dark:text-gray-400 text-sm">{filteredBookings.length} of {bookings.length} booking{bookings.length !== 1 ? 's' : ''}</p>
          <button onClick={openNew}
            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-semibold transition-colors">
            + {i18n.bookings.btn_new_booking[lang]}
          </button>
        </div>

        {/* Search by name */}
        <div className="relative mb-4 max-w-xs">
          <input
            type="text"
            value={nameSearch}
            onChange={e => setNameSearch(e.target.value)}
            placeholder="🔍 Search by name, email, passport…"
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-lg text-sm bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {nameSearch && (
            <button type="button" onClick={() => setNameSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 text-sm">✕</button>
          )}
        </div>

        {/* Filter chips */}
        <div className="flex flex-wrap gap-2 mb-4">
          {FILTERS.map(f => (
            <button key={f.key} onClick={() => setFilter(f.key)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                filter === f.key
                  ? 'bg-blue-600 text-white'
                  : 'bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-400 hover:border-gray-400 dark:hover:border-gray-600'
              }`}>
              {f.label}
            </button>
          ))}
        </div>

        {/* Desktop table */}
        <div className="hidden md:block bg-white dark:bg-gray-900 rounded-lg shadow overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-800 border-b">
              <tr>
                <SortHeader sortKey="booking_number" label="#" className="w-12" />
                <SortHeader sortKey="client" label={i18n.bookings.col_client[lang]} />
                <th className="px-3 py-2 text-left font-semibold text-gray-500 dark:text-gray-400">{i18n.bookings.col_stay[lang]}</th>
                <th className="px-3 py-2 text-left font-semibold text-gray-500 dark:text-gray-400">{i18n.bookings.col_room[lang]}</th>
                <SortHeader sortKey="check_in" label={i18n.bookings.col_dates[lang]} />
                <SortHeader sortKey="status" label={i18n.common.label_status[lang]} />
                <th className="px-3 py-2 text-left font-semibold text-gray-500 dark:text-gray-400">⚠</th>
                <th className="px-3 py-2 w-16"></th>
              </tr>
            </thead>
            <tbody>
              {filteredBookings.map(b => {
                const hasRoom = bookingRooms.some(br => br.booking_id === b.id)
                const missing = getMissingFields(b, hasRoom, bookingParticipants, taxiTrips)
                const nights = getNights(b)
                const isIncomplete = missing.length > 0
                const isCancelled = b.status === 'cancelled'
                const isActive = b.check_in <= today && b.check_out > today

                // Compact info codes
                const guests = bookingParticipants.filter(p => p.booking_id === b.id)
                const guestsOpen = openGuestsId === b.id
                const codes = [
                  nights > 0 && `${nights}N`,
                  b.num_lessons > 0 && `${b.num_lessons}LK`,
                  b.num_equipment_rentals > 0 && `${b.num_equipment_rentals}R`,
                  b.num_wing_lessons > 0 && `${b.num_wing_lessons}LW`,
                  b.num_center_access > 0 && `${b.num_center_access}C`,
                ].filter(Boolean).join(' · ')

                const rowBg = isCancelled
                  ? 'bg-gray-50 dark:bg-gray-800 opacity-60'
                  : isIncomplete
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-l-2 border-l-amber-400'
                    : isActive
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-l-2 border-l-blue-400'
                      : ''

                return (
                  <Fragment key={b.id}>
                  <tr
                    className={`border-b hover:brightness-95 cursor-pointer transition-colors ${rowBg}`}
                    onClick={() => openEdit(b)}>
                    <td className="px-3 py-2 font-mono text-gray-400 dark:text-gray-400 whitespace-nowrap">
                      #{String(b.booking_number).padStart(3, '0')}
                      {isDayVisitor(b) && <span className="ml-1" title="Walk-in visit">🚶</span>}
                      {linkedBookingBadge(b, bookings) && (
                        <span className="ml-1 text-blue-500 dark:text-blue-400" title="Same family, another booking — arrival/departure in waves">
                          {linkedBookingBadge(b, bookings)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-medium text-gray-800 dark:text-gray-200 whitespace-nowrap">
                      {agencyMarker({ booking_id: b.id }, agencyLookup) && (
                        <span className="mr-1 text-gray-500 dark:text-gray-400" title="Booking from a partner agency">
                          {agencyMarker({ booking_id: b.id }, agencyLookup)}
                        </span>
                      )}
                      {getClientName(b.client_id)}
                      {originOf(b.id) && (
                        <span className="ml-1 cursor-help"
                          title={`From the enquiry of ${originOf(b.id)!.name} — open the booking to read it`}>📣</span>
                      )}
                      {/* The note was readable nowhere without reopening the
                          edit wizard on the booking. A marker plus the text on
                          hover is enough to know there is something to read. */}
                      {b.notes && <span className="ml-1 cursor-help" title={b.notes}>📝</span>}
                    </td>
                    <td className="px-3 py-2 text-gray-500 dark:text-gray-400 whitespace-nowrap font-mono text-xs"
                      onClick={e => e.stopPropagation()}>
                      {/* The guest count is the handle: clicking it unfolds who
                          they are, instead of reopening the whole wizard. */}
                      <button type="button"
                        onClick={() => setOpenGuestsId(guestsOpen ? null : b.id)}
                        title={guestsOpen ? 'Hide the guests' : 'Show the guests'}
                        className={`mr-1 px-1 rounded font-mono hover:bg-gray-200 dark:hover:bg-gray-700 ${
                          guestsOpen ? 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200' : ''}`}>
                        {guests.length}G {guestsOpen ? '▲' : '▼'}
                      </button>
                      {codes}
                    </td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400 whitespace-nowrap">
                      {getRoomLabel(b.id)}
                    </td>
                    <td className="px-3 py-2 text-gray-500 dark:text-gray-400 whitespace-nowrap text-xs">
                      {fmtDate(b.check_in)} → {fmtDate(b.check_out)}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${statusColor[b.status]}`}>
                        {statusLabel[b.status]}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      {isIncomplete && !isCancelled && (
                        <span title={missing.map(m => MISSING_LABELS[m]).join(', ')}
                          className="text-amber-500 dark:text-amber-400 cursor-help text-sm">⚠️</span>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap" onClick={e => e.stopPropagation()}>
                      <button onClick={() => openEdit(b)} className="text-gray-400 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 mr-2">✏️</button>
                      <button onClick={() => handleDelete(b.id)} className="text-gray-400 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400">🗑️</button>
                    </td>
                  </tr>
                  {guestsOpen && (
                    <tr className="border-b bg-gray-50 dark:bg-gray-800">
                      <td colSpan={8} className="px-6 py-3">
                        <GuestList guests={guests} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                )
              })}
              {filteredBookings.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400 dark:text-gray-400 text-sm">{i18n.bookings.msg_no_match[lang]}</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Legend */}
        <div className="hidden md:flex items-center gap-4 mt-2 text-xs text-gray-400 dark:text-gray-400">
          <span>Stay codes:</span>
          <span><b className="text-gray-500 dark:text-gray-400">G</b> guests (click to see who) · <b className="text-gray-500 dark:text-gray-400">N</b> nights · <b className="text-gray-500 dark:text-gray-400">LK</b> kite lessons · <b className="text-gray-500 dark:text-gray-400">LW</b> wing lessons · <b className="text-gray-500 dark:text-gray-400">R</b> rentals · <b className="text-gray-500 dark:text-gray-400">C</b> center access</span>
          <span className="ml-4 flex items-center gap-1"><span className="inline-block w-3 h-3 bg-blue-100 dark:bg-blue-900/30 border-l-2 border-blue-400 dark:border-blue-700 rounded-sm" /> Active now</span>
          <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 bg-amber-100 dark:bg-amber-900/30 border-l-2 border-amber-400 dark:border-amber-700 rounded-sm" /> Incomplete</span>
          <span>📣 came from an enquiry</span>
          <span>📝 has a note (hover to read)</span>
          <span>🔗 linked to another booking (same family, staggered arrival/departure)</span>
        </div>

        {/* Mobile cards */}
        <div className="md:hidden space-y-4">
          {filteredBookings.map(b => {
            const guests = bookingParticipants.filter(p => p.booking_id === b.id)
            const guestsOpen = openGuestsId === b.id
            const missing = getMissingFields(b, bookingRooms.some(br => br.booking_id === b.id), bookingParticipants, taxiTrips)
            return (
            <div key={b.id} className="bg-white dark:bg-gray-900 rounded-lg shadow p-4" onClick={() => openEdit(b)}>
              <div className="flex justify-between items-start mb-2">
                <div>
                  <p className="font-bold text-gray-800 dark:text-gray-200">
                    <span className="font-mono text-gray-400 dark:text-gray-400 text-xs mr-1">#{String(b.booking_number).padStart(3, '0')}</span>
                    {isDayVisitor(b) && <span className="mr-1 text-xs" title="Walk-in visit">🚶</span>}
                    {linkedBookingBadge(b, bookings) && (
                      <span className="mr-1 text-blue-500 dark:text-blue-400 text-xs" title="Same family, another booking — arrival/departure in waves">
                        {linkedBookingBadge(b, bookings)}
                      </span>
                    )}
                    {agencyMarker({ booking_id: b.id }, agencyLookup) && (
                      <span className="mr-1 font-normal text-gray-500 dark:text-gray-400" title="Booking from a partner agency">
                        {agencyMarker({ booking_id: b.id }, agencyLookup)}
                      </span>
                    )}
                    {getClientName(b.client_id)}
                    {originOf(b.id) && <span className="ml-1" title="Came from an enquiry">📣</span>}
                    {b.notes && <span className="ml-1" title={b.notes}>📝</span>}
                  </p>
                  {b.notes && (
                    <p className="text-xs text-gray-500 dark:text-gray-400 italic mt-0.5 line-clamp-2">{b.notes}</p>
                  )}
                  <p className="text-sm text-gray-500 dark:text-gray-400">{getRoomLabel(b.id)}</p>
                </div>
                <span className={`px-2 py-1 rounded text-xs font-semibold ${statusColor[b.status]}`}>
                  {statusLabel[b.status]}
                </span>
              </div>
              <div className="text-sm text-gray-600 dark:text-gray-400 space-y-1 mb-3">
                <p>📅 {fmtDate(b.check_in)} → {fmtDate(b.check_out)}</p>
                <p onClick={e => e.stopPropagation()}>
                  <button type="button" onClick={() => setOpenGuestsId(guestsOpen ? null : b.id)}
                    className="underline decoration-dotted underline-offset-2">
                    👥 {guests.length} pax {guestsOpen ? '▲' : '▼'}
                  </button>
                  {' '}· 📚 {b.num_lessons} lessons
                  {(b.taxi_arrival || b.taxi_departure) && ` · 🚕`}
                </p>
                {guestsOpen && (
                  <div className="pt-1 pb-1" onClick={e => e.stopPropagation()}>
                    <GuestList guests={guests} />
                  </div>
                )}
                {/* The ⚠️ existed only in the desktop table, so a passport missing
                    on a phone said nothing at all. */}
                {missing.length > 0 && b.status !== 'cancelled' && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    ⚠️ {missing.map(m => MISSING_LABELS[m]).join(' · ')}
                  </p>
                )}
              </div>
              <div className="flex gap-2" onClick={e => e.stopPropagation()}>
                <button onClick={() => openEdit(b)}
                  className="flex-1 px-3 py-2 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 rounded font-medium text-sm hover:bg-blue-200 dark:hover:bg-blue-800">✏️ {i18n.common.btn_edit[lang]}</button>
                <button onClick={() => handleDelete(b.id)}
                  className="flex-1 px-3 py-2 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 rounded font-medium text-sm hover:bg-red-200 dark:hover:bg-red-800">🗑️ {i18n.common.btn_delete[lang]}</button>
              </div>
            </div>
            )
          })}
        </div>
      </div>

      {/* Wizard */}
      {wizard.open && wizard.editing && !editShown && (
        <Modal onClose={closeWizard} backdropClassName="backdrop:bg-black/40">
          <div className="bg-white dark:bg-gray-900 rounded-lg shadow-lg p-6 max-w-sm w-full text-center">
            {editDataError ? (
              <>
                <p className="text-red-600 dark:text-red-400 font-medium">This booking can't be opened safely.</p>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">Part of its data failed to load ({editDataError}). Editing it now could erase its guests or rooms. Reload the page and try again.</p>
              </>
            ) : (
              <p className="text-gray-600 dark:text-gray-300">Loading booking…</p>
            )}
            <button onClick={closeWizard} className="mt-4 px-4 py-2 rounded bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700">Close</button>
          </div>
        </Modal>
      )}
      {wizard.open && (!wizard.editing || editShown) && (
        <BookingWizard
          initial={wizard.editing ? bookingToWizard(wizard.editing)
            : wizard.fromQuote ? quoteToWizard(wizard.fromQuote)
            : { ...EMPTY_WIZARD, center_access_rate: centerAccessRate }}
          clients={clients}
          clientsLoading={clientsLoading}
          rooms={rooms}
          accommodations={accommodations}
          agencies={agencies}
          sources={sources}
          houseRentals={houseRentals}
          roomRates={roomRatesData}
          drivers={taxiDrivers}
          bookings={bookings}
          bookingRooms={bookingRooms}
          taxiTrips={taxiTrips}
          editingBookingId={wizard.editing?.id ?? null}
          isEditing={!!wizard.editing}
          originEnquiry={wizard.editing ? (enquiries.find(e => e.booking_id === wizard.editing!.id) ?? null)
            : wizard.fromQuote?.enquiryId ? (enquiries.find(e => e.id === wizard.fromQuote!.enquiryId) ?? null) : null}
          recordedPaid={recordedPaidFor(wizard.editing?.id)}
          lang={lang}
          onCancel={closeWizard}
          onSave={handleSave}
        />
      )}

      {/* Saving overlay */}
      {saving && (
        <Modal onClose={() => {}} dismissible={false} label="Saving" backdropClassName="backdrop:bg-black/30">
          <div className="bg-white dark:bg-gray-900 rounded-lg px-8 py-5 shadow-xl">
            <p className="text-gray-700 dark:text-gray-300 font-medium">Saving...</p>
          </div>
        </Modal>
      )}
    </div>
  )
}

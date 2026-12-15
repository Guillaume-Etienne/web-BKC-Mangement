import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useLanguage } from '../contexts/LanguageContext'
import { i18n } from '../data/i18n'
import { useBookings, useBookingRooms, useBookingRoomPrices, useBookingParticipants, usePayments } from '../hooks/useBookings'
import { useClients } from '../hooks/useClients'
import { useAccommodations, useRooms } from '../hooks/useAccommodations'
import { useLessons } from '../hooks/useLessons'
import { useInstructors } from '../hooks/useInstructors'
import { useEquipment, useEquipmentRentals } from '../hooks/useEquipment'
import { useTaxiTrips } from '../hooks/useTaxis'
import { useActivityBookings, useActivityPayments, usePartnerHotelStays } from '../hooks/useActivities'
import { useAgencies, useAgencyRateItems, useAgencyBillingLines, useAgencyInvoices } from '../hooks/useAgencies'
import { useTable } from '../hooks/useSupabase'
import { useEurMznRates } from '../hooks/useEurMznRates'
import { usePriceTiers } from '../hooks/usePriceTiers'
import { persist } from '../components/accounting/persist'
import { getRoomNightlyRate } from '../components/accounting/utils'
import { ensureInHouseProvider } from '../utils/billedActivities'
import type { NewActivityBooking } from '../utils/billedActivities'
import AccountingDashboard  from '../components/accounting/AccountingDashboard'
import BookingFinances      from '../components/accounting/BookingFinances'
import InstructorPayroll    from '../components/accounting/InstructorPayroll'
import PalmeirasTab         from '../components/accounting/PalmeirasTab'
import HousesTab            from '../components/accounting/HousesTab'
import CashFlow             from '../components/accounting/CashFlow'
import ExpensesTab          from '../components/accounting/ExpensesTab'
import EventsTab            from '../components/accounting/EventsTab'
import ToCheckTab           from '../components/accounting/ToCheckTab'
import { buildToCheck, applyConfirmations, countToCheck, loadToCheckKinds, saveToCheckKinds, type ToCheckKind, type ToCheckConfirmation } from '../components/accounting/toCheck'
import { todayISO } from '../utils/dates'
import AgencyBillingTab     from '../components/accounting/AgencyBillingTab'
import AssociatesTab        from '../components/accounting/AssociatesTab'
import { useTrackTab } from '../hooks/useTrackTab'
import type {
  ExternalAccommodationBooking, HouseRental, Season,
  Payment, BookingCharge, InstructorDebt, InstructorPayment, LessonRateOverride, EquipmentRental,
  Expense, ExpenseCategory, PalmeirasRent, PalmeirasReversal, PalmeirasEntry,
  TaxiPricingDefaults, TaxiManagerPayment,
  DiningEvent, BookingRoomPrice, RoomRate, PriceItem, Lesson,
  AgencyBillingLine, AgencyInvoice, TaxiTrip, Lang, ActivityBooking,
  Associate, AssociateTransfer,
} from '../types/database'
import { notifyError } from '../lib/notify'
import { askConfirm } from '../lib/confirm'

type Tab = 'dashboard' | 'bookings' | 'instructors' | 'houses' | 'palmeiras' | 'agencies' | 'associates' | 'cashflow' | 'expenses' | 'events' | 'unverified'

function getTabs(lang: Lang): { id: Tab; label: string; icon: string }[] {
  return [
    { id: 'dashboard',   label: i18n.accounting.tab_dashboard[lang],   icon: '📊' },
    { id: 'bookings',    label: i18n.accounting.tab_bookings[lang],    icon: '📋' },
    { id: 'instructors', label: i18n.accounting.tab_instructors[lang], icon: '🏄' },
    { id: 'houses',      label: i18n.accounting.tab_houses[lang],      icon: '🏠' },
    { id: 'palmeiras',   label: i18n.accounting.tab_palmeiras[lang],   icon: '🏨' },
    { id: 'agencies',    label: i18n.accounting.tab_agencies[lang],    icon: '🤝' },
    { id: 'associates',  label: i18n.accounting.tab_associates[lang],  icon: '👥' },
    { id: 'cashflow',    label: i18n.accounting.tab_cashflow[lang],    icon: '💸' },
    { id: 'expenses',    label: i18n.accounting.tab_expenses[lang],    icon: '🧾' },
    { id: 'events',      label: i18n.accounting.tab_events[lang],      icon: '🍽️' },
    { id: 'unverified',  label: i18n.accounting.tab_unverified[lang],  icon: '⚠️' },
  ]
}

/** Opened on the Palmeiras tab from elsewhere (Home, the planning), maybe on one bungalow. */
export interface AccountingFocus { tab: 'palmeiras'; bungalow?: string }

export default function AccountingPage({ onOpenBooking, focus, onFocusUsed }: {
  onOpenBooking?: (id: string) => void
  focus?: AccountingFocus | null
  onFocusUsed?: () => void
}) {
  const [tab, setTab] = useState<Tab>(focus?.tab ?? 'dashboard')
  // The timeline on one bungalow (Houses card, booking pill, planning) until « Show all ».
  const [palmBungalow, setPalmBungalow] = useState<string | null>(focus?.bungalow ?? null)
  useEffect(() => {
    if (!focus) return
    setTab(focus.tab); setPalmBungalow(focus.bungalow ?? null); onFocusUsed?.()
  }, [focus]) // eslint-disable-line react-hooks/exhaustive-deps
  const openPalmeiras = (bungalow?: string) => { setPalmBungalow(bungalow ?? null); setTab('palmeiras') }
  useTrackTab('accounting', tab)
  // Agencies tab → one booking's invoice panel (2026-10-31): handed to
  // BookingFinances once, then dropped so a later visit opens unfiltered.
  const [focusBookingId, setFocusBookingId] = useState<string | null>(null)
  const { lang } = useLanguage()
  const TABS = getTabs(lang)

  // ── Read-only data (Supabase hooks) ───────────────────────────────────────
  const { data: accommodations }           = useAccommodations()
  const { data: houseRentalsData }         = useTable<HouseRental>('house_rentals', { order: 'start_date', ascending: true })
  const { data: bookings }                 = useBookings()
  const { data: bookingParticipants }      = useBookingParticipants()
  const { data: clients }                  = useClients()
  const { data: rooms }                    = useRooms()
  const { data: bookingRooms }             = useBookingRooms()
  const { data: bookingRoomPricesData }    = useBookingRoomPrices()
  const { data: roomRates }                = useTable<RoomRate>('room_rates')
  const { data: confirmationsData }        = useTable<ToCheckConfirmation>('to_check_confirmations')
  const { data: externalAccommodationBkgs }= useTable<ExternalAccommodationBooking>('external_accommodation_bookings')
  const { data: diningEvents }             = useTable<DiningEvent>('dining_events', { order: 'date', ascending: false })
  const { data: lessonsData }              = useLessons()
  const { data: instructors }              = useInstructors()
  const { data: equipment }                = useEquipment()
  const { data: equipmentRentalsData }     = useEquipmentRentals()
  const [equipmentRentals, setEquipmentRentals] = useState<EquipmentRental[]>([])
  const { data: taxiTripsData }            = useTaxiTrips()
  const { data: taxiManagerPayments }      = useTable<TaxiManagerPayment>('taxi_manager_payments', { order: 'date', ascending: false })
  // order matters: several rows may exist, every screen must pick the most recent (8000€ bug)
  const { data: taxiPricingDefaults }      = useTable<TaxiPricingDefaults>('taxi_pricing_defaults', { order: 'updated_at', ascending: false })
  const { data: eurMznRates }              = useEurMznRates()
  const { data: activityBookingsData }     = useActivityBookings()
  const { data: activityPayments }         = useActivityPayments()
  const { data: agencies }                 = useAgencies()
  const { data: agencyRateItems }          = useAgencyRateItems()
  // Ordered on purpose: four tabs read `seasons[seasons.length - 1]` as "the
  // current season". Without an ORDER BY, Postgres returns rows in whatever order
  // it likes, so "the last one" was a coin flip as soon as a second season exists.
  const { data: seasons }                  = useTable<Season>('seasons', { order: 'start_date' })
  const { data: priceItems }               = useTable<PriceItem>('price_items')
  const { data: priceTiers }               = usePriceTiers()

  // ── Mutable state (Supabase) ──────────────────────────────────────────────
  const { data: paymentsData }           = usePayments()
  const { data: bookingChargesData }     = useTable<BookingCharge>('booking_charges', { order: 'date', ascending: true })
  const { data: agencyBillingLinesData } = useAgencyBillingLines()
  const { data: agencyInvoicesData }     = useAgencyInvoices()
  const { data: partnerHotelStays }      = usePartnerHotelStays()
  const { data: instructorDebtsData }    = useTable<InstructorDebt>('instructor_debts', { order: 'date', ascending: false })
  const { data: instructorPaymentsData } = useTable<InstructorPayment>('instructor_payments', { order: 'date', ascending: false })
  const { data: lessonOverridesData }    = useTable<LessonRateOverride>('lesson_rate_overrides')
  const { data: expensesData }           = useTable<Expense>('expenses', { order: 'date', ascending: false })
  const { data: expenseCategoriesData }  = useTable<ExpenseCategory>('expense_categories', { order: 'sort_order' })
  const { data: palmeirasRentsData }     = useTable<PalmeirasRent>('palmeiras_rents', { order: 'month', ascending: false })
  const { data: palmeirasReversalsData } = useTable<PalmeirasReversal>('palmeiras_reversals', { order: 'month', ascending: false })
  const { data: palmeirasEntriesData }   = useTable<PalmeirasEntry>('palmeiras_entries', { order: 'month', ascending: false })
  const { data: associates }             = useTable<Associate>('associates', { order: 'sort_order' })
  const { data: associateTransfersData } = useTable<AssociateTransfer>('associate_transfers', { order: 'date', ascending: false })

  const [lessons,            setLessons]            = useState<Lesson[]>([])
  const [taxiTrips,          setTaxiTrips]          = useState<TaxiTrip[]>([])
  const [agencyBillingLines, setAgencyBillingLines] = useState<AgencyBillingLine[]>([])
  const [agencyInvoices, setAgencyInvoices] = useState<AgencyInvoice[]>([])
  const [bookingRoomPrices,  setBookingRoomPrices]  = useState<BookingRoomPrice[]>([])
  const [payments,           setPayments]           = useState<Payment[]>([])
  const [toCheckKinds,       setToCheckKinds]       = useState<ToCheckKind[]>(loadToCheckKinds)
  const [confirmations,      setConfirmations]      = useState<ToCheckConfirmation[]>([])
  const [bookingCharges,     setBookingCharges]     = useState<BookingCharge[]>([])
  const [instructorDebts,    setInstructorDebts]    = useState<InstructorDebt[]>([])
  const [instructorPayments, setInstructorPayments] = useState<InstructorPayment[]>([])
  const [lessonRateOverrides,setLessonRateOverrides]= useState<LessonRateOverride[]>([])
  const [expenses,           setExpenses]           = useState<Expense[]>([])
  const [houseRentals,       setHouseRentals]       = useState<HouseRental[]>([])
  const [expenseCategories,  setExpenseCategories]  = useState<ExpenseCategory[]>([])
  const [palmeirasRents,     setPalmeirasRents]     = useState<PalmeirasRent[]>([])
  const [palmeirasReversals, setPalmeirasReversals] = useState<PalmeirasReversal[]>([])
  const [palmeirasEntries,   setPalmeirasEntries]   = useState<PalmeirasEntry[]>([])
  const [activityBookings,   setActivityBookings]   = useState<ActivityBooking[]>([])
  const [associateTransfers, setAssociateTransfers] = useState<AssociateTransfer[]>([])

  useEffect(() => setLessons(lessonsData),                     [lessonsData])
  useEffect(() => setTaxiTrips(taxiTripsData),                 [taxiTripsData])
  useEffect(() => setAgencyBillingLines(agencyBillingLinesData), [agencyBillingLinesData])
  useEffect(() => setAgencyInvoices(agencyInvoicesData), [agencyInvoicesData])
  useEffect(() => setBookingRoomPrices(bookingRoomPricesData), [bookingRoomPricesData])
  useEffect(() => setEquipmentRentals(equipmentRentalsData),  [equipmentRentalsData])
  useEffect(() => setPayments(paymentsData),                   [paymentsData])
  useEffect(() => setConfirmations(confirmationsData),         [confirmationsData])
  useEffect(() => setBookingCharges(bookingChargesData),       [bookingChargesData])
  useEffect(() => setActivityBookings(activityBookingsData),   [activityBookingsData])
  useEffect(() => setInstructorDebts(instructorDebtsData),     [instructorDebtsData])
  useEffect(() => setInstructorPayments(instructorPaymentsData),[instructorPaymentsData])
  useEffect(() => setLessonRateOverrides(lessonOverridesData), [lessonOverridesData])
  useEffect(() => setExpenses(expensesData),                   [expensesData])
  useEffect(() => setHouseRentals(houseRentalsData),           [houseRentalsData])
  useEffect(() => setExpenseCategories(expenseCategoriesData), [expenseCategoriesData])
  useEffect(() => setPalmeirasRents(palmeirasRentsData),       [palmeirasRentsData])
  useEffect(() => setPalmeirasReversals(palmeirasReversalsData),[palmeirasReversalsData])
  useEffect(() => setPalmeirasEntries(palmeirasEntriesData),   [palmeirasEntriesData])
  useEffect(() => setAssociateTransfers(associateTransfersData), [associateTransfersData])

  // ── Shared computed data passed down to tabs ──────────────────────────────
  const sharedData = {
    accommodations,
    bookingParticipants,
    houseRentals,
    bookings,
    clients,
    rooms,
    bookingRooms,
    bookingRoomPrices,
    roomRates,
    externalAccommodationBkgs,
    diningEvents,
    lessons,
    instructors,
    priceItems,
    priceTiers,
    equipment,
    equipmentRentals,
    taxiTrips,
    taxiManagerPayments,
    eurMznRate: taxiPricingDefaults[0]?.eur_mzn_rate ?? 65,
    eurMznRates,
    seasons,
    payments,
    bookingCharges,
    instructorDebts,
    instructorPayments,
    lessonRateOverrides,
    expenses,
    expenseCategories,
    palmeirasRents,
    palmeirasReversals,
    palmeirasEntries,
    activityBookings,
    activityPayments,
    agencies,
    agencyRateItems,
    agencyBillingLines,
    agencyInvoices,
    partnerHotelStays,
    associates,
    associateTransfers,
  }

  // ── Handlers (optimistic local update, rolled back if the DB refuses) ─────
  //
  // Every write here is optimistic: the screen changes first and the DB call
  // follows. Each one passes a snapshot of the state it touched to `persist`,
  // which puts it back if the write fails — otherwise a rejected write (RLS,
  // a constraint, a dropped connection) left the books showing money that was
  // never recorded, and said nothing until the next refresh.
  //
  // Every ✕ below erases an amount for good — there is no trash to restore it
  // from. Booking payments ask in BookingFinances, with the amount and date.
  // Accounting → To check: the lists, and which ones are ticked (remembered on
  // this device). The tab's counter adds up the ticked lists only.
  const toCheck = applyConfirmations(buildToCheck(sharedData, todayISO()), confirmations, payments)
  const toCheckCount = countToCheck(toCheck, toCheckKinds)
  const setShownToCheck = (kinds: ToCheckKind[]) => { setToCheckKinds(kinds); saveToCheckKinds(kinds) }

  const sureToDelete = () => askConfirm(i18n.accounting.confirm_delete_line[lang])

  const handlers = {
    upsertBookingRoomPrice: (p: BookingRoomPrice) => {
      const before = bookingRoomPrices
      setBookingRoomPrices(prev => {
        const idx = prev.findIndex(x => x.booking_id === p.booking_id && x.room_id === p.room_id)
        // Merge, not replace: callers send only the columns they change (the
        // DB upsert leaves the others alone), so the screen must keep them too —
        // e.g. editing the price must not visually untick "paid to Palmeiras".
        return idx >= 0 ? prev.map((x, i) => i === idx ? { ...x, ...p } : x) : [...prev, p]
      })
      persist(supabase.from('booking_room_prices').upsert([p]),
        () => setBookingRoomPrices(before), 'the room price')
    },
    deleteBookingRoomPrice: (bookingId: string, roomId: string) => {
      const before = bookingRoomPrices
      setBookingRoomPrices(prev => prev.filter(x => !(x.booking_id === bookingId && x.room_id === roomId)))
      persist(supabase.from('booking_room_prices').delete().eq('booking_id', bookingId).eq('room_id', roomId),
        () => setBookingRoomPrices(before), 'the room price removal')
    },
    updateRental: (r: EquipmentRental) => {
      const before = equipmentRentals
      setEquipmentRentals(prev => prev.map(x => x.id === r.id ? r : x))
      // share_price is a GENERATED column (redacted mirror for shared links) —
      // Postgres rejects any write to it, even the same value round-tripped
      // from select('*'), which failed the whole update.
      const { id, share_price: _sp, ...fields } = r as EquipmentRental & { share_price?: number | null }
      persist(supabase.from('equipment_rentals').update(fields).eq('id', id),
        () => setEquipmentRentals(before), 'the rental')
    },
    addRentals: (rs: EquipmentRental[]) => {
      if (rs.length === 0) return
      const before = equipmentRentals
      setEquipmentRentals(prev => [...prev, ...rs])
      persist(supabase.from('equipment_rentals').insert(rs),
        () => setEquipmentRentals(before), rs.length > 1 ? `the ${rs.length} rentals` : 'the rental')
    },
    // Same save as the Planning's (PlanningView.onAddLesson): the lesson row first,
    // then its gear per rider (FK), in this one handler so the order is guaranteed.
    addLesson: async (lesson: Lesson) => {
      const before = lessons
      setLessons(prev => [...prev, lesson])
      const { instructor: _i, clients: _c, rider_gear, ...row } = lesson
      const { error } = await supabase.from('lessons').insert([row])
      if (error) {
        console.error('Lesson save error:', error.message)
        setLessons(before)
        notifyError('Error saving lesson: ' + error.message)
        return
      }
      if (rider_gear?.length) {
        const rows = rider_gear.map(g => ({ lesson_id: lesson.id, participant_id: g.participant_id, kite_id: g.kite_id, board_id: g.board_id }))
        const { error: gearError } = await supabase.from('lesson_participant_gear').insert(rows)
        if (gearError) {
          console.error('Rider gear save error:', gearError.message)
          notifyError('Lesson saved, but the gear per rider was not: ' + gearError.message)
        }
      }
    },
    addBookingCharges: (cs: BookingCharge[]) => {
      if (cs.length === 0) return
      const before = bookingCharges
      setBookingCharges(prev => [...prev, ...cs])
      persist(supabase.from('booking_charges').insert(cs),
        () => setBookingCharges(before), cs.length > 1 ? `the ${cs.length} extras` : 'the extra')
    },
    addPayment: (p: Payment) => {
      const before = payments
      setPayments(prev => [...prev, p])
      const { id, ...fields } = p
      persist(supabase.from('payments').insert([{ id, ...fields }]),
        () => setPayments(before), 'the payment')
    },
    updatePayment: (p: Payment) => {
      const before = payments
      setPayments(prev => prev.map(x => x.id === p.id ? p : x))
      const { id, ...fields } = p
      persist(supabase.from('payments').update(fields).eq('id', id),
        () => setPayments(before), 'the payment')
    },
    deletePayment: (id: string) => {
      const before = payments
      setPayments(prev => prev.filter(x => x.id !== id))
      persist(supabase.from('payments').delete().eq('id', id),
        () => setPayments(before), 'the payment deletion')
    },
    addBookingCharge: (c: BookingCharge) => {
      const before = bookingCharges
      setBookingCharges(prev => [...prev, c])
      persist(supabase.from('booking_charges').insert([c]),
        () => setBookingCharges(before), 'the extra')
    },
    updateBookingCharge: (c: BookingCharge) => {
      const before = bookingCharges
      setBookingCharges(prev => prev.map(x => x.id === c.id ? c : x))
      const { id, ...fields } = c
      persist(supabase.from('booking_charges').update(fields).eq('id', id),
        () => setBookingCharges(before), 'the extra')
    },
    deleteBookingCharge: async (id: string) => {
      if (!await sureToDelete()) return
      const before = bookingCharges
      setBookingCharges(prev => prev.filter(x => x.id !== id))
      persist(supabase.from('booking_charges').delete().eq('id', id),
        () => setBookingCharges(before), 'the extra deletion')
    },
    // Accounting → To check: verify / unverify a payment, or tick an old one as
    // reviewed / back to review (Payment.needs_review). Both ways, always.
    setPaymentChecked: (id: string, fields: { is_verified?: boolean; needs_review?: boolean }) => {
      const before = payments
      setPayments(prev => prev.map(p => p.id === id ? { ...p, ...fields } : p))
      persist(supabase.from('payments').update(fields).eq('id', id),
        () => setPayments(before), 'the payment check')
    },
    // A line confirmed by hand, with its note (table to_check_confirmations).
    confirmToCheck: (key: string, fingerprint: string | null, note: string | null) => {
      const before = confirmations
      const row: ToCheckConfirmation = { key, fingerprint, note, confirmed_at: new Date().toISOString() }
      setConfirmations(prev => [...prev.filter(c => c.key !== key), row])
      persist(supabase.from('to_check_confirmations').upsert(row),
        () => setConfirmations(before), 'the confirmation')
    },
    unconfirmToCheck: (key: string) => {
      const before = confirmations
      setConfirmations(prev => prev.filter(c => c.key !== key))
      persist(supabase.from('to_check_confirmations').delete().eq('key', key),
        () => setConfirmations(before), 'the confirmation')
    },

    addInstructorDebt: (d: InstructorDebt) => {
      const before = instructorDebts
      setInstructorDebts(prev => [...prev, d])
      persist(supabase.from('instructor_debts').insert([d]),
        () => setInstructorDebts(before), 'the debt')
    },
    deleteInstructorDebt: async (id: string) => {
      if (!await sureToDelete()) return
      const before = instructorDebts
      setInstructorDebts(prev => prev.filter(x => x.id !== id))
      persist(supabase.from('instructor_debts').delete().eq('id', id),
        () => setInstructorDebts(before), 'the debt deletion')
    },

    addInstructorPayment: (p: InstructorPayment) => {
      const before = instructorPayments
      setInstructorPayments(prev => [...prev, p])
      persist(supabase.from('instructor_payments').insert([p]),
        () => setInstructorPayments(before), 'the instructor payment')
    },
    deleteInstructorPayment: async (id: string) => {
      if (!await sureToDelete()) return
      const before = instructorPayments
      setInstructorPayments(prev => prev.filter(x => x.id !== id))
      persist(supabase.from('instructor_payments').delete().eq('id', id),
        () => setInstructorPayments(before), 'the instructor payment deletion')
    },

    setLessonPrice: (lesson_id: string, price_per_hour: number | null) => {
      const before = lessons
      setLessons(prev => prev.map(l => l.id === lesson_id ? { ...l, price_per_hour } : l))
      persist(supabase.from('lessons').update({ price_per_hour }).eq('id', lesson_id),
        () => setLessons(before), 'the lesson price')
    },

    // Same save as the Planning's (PlanningView.onUpdateLesson): the full lesson form
    // is shared, so a lesson must be written the same way from either page.
    updateLesson: async (lesson: Lesson) => {
      const before = lessons
      setLessons(prev => prev.map(l => l.id === lesson.id ? lesson : l))
      // share_price_per_hour is a GENERATED column — Postgres rejects any write to it.
      const { id, instructor: _i, clients: _c, rider_gear, share_price_per_hour: _sp, ...fields } =
        lesson as Lesson & { share_price_per_hour?: number | null }
      const { error } = await supabase.from('lessons').update(fields).eq('id', id)
      if (error) {
        console.error('Lesson update error:', error.message)
        setLessons(before)
        notifyError('Error updating lesson: ' + error.message)
        return
      }
      // Gear per rider: rewrite only when it changed. Delete then insert, in this one
      // handler, so the order is guaranteed (see persist's FK note).
      const norm = (g?: Lesson['rider_gear']) => JSON.stringify((g ?? []).map(x => [x.participant_id, x.kite_id, x.board_id]).sort())
      const previous = before.find(x => x.id === id)?.rider_gear
      if (norm(previous) !== norm(rider_gear)) {
        const { error: delError } = await supabase.from('lesson_participant_gear').delete().eq('lesson_id', id)
        const rows = (rider_gear ?? []).map(g => ({ lesson_id: id, participant_id: g.participant_id, kite_id: g.kite_id, board_id: g.board_id }))
        const { error: insError } = delError || rows.length === 0 ? { error: null } : await supabase.from('lesson_participant_gear').insert(rows)
        if (delError || insError) {
          const msg = (delError ?? insError)!.message
          console.error('Rider gear update error:', msg)
          setLessons(before)
          notifyError('Gear per rider not saved: ' + msg)
        }
      }
    },

    setLessonOverride: (o: LessonRateOverride) => {
      const before = lessonRateOverrides
      setLessonRateOverrides(prev => {
        const idx = prev.findIndex(x => x.lesson_id === o.lesson_id)
        return idx >= 0 ? prev.map((x, i) => i === idx ? o : x) : [...prev, o]
      })
      // One override per lesson (UNIQUE lesson_id): the form mints a fresh id
      // each time, so the conflict must be on the lesson, not the id.
      persist(supabase.from('lesson_rate_overrides').upsert([o], { onConflict: 'lesson_id' }),
        () => setLessonRateOverrides(before), 'the pay override')
    },
    removeLessonOverride: (lesson_id: string) => {
      const before = lessonRateOverrides
      setLessonRateOverrides(prev => prev.filter(x => x.lesson_id !== lesson_id))
      persist(supabase.from('lesson_rate_overrides').delete().eq('lesson_id', lesson_id),
        () => setLessonRateOverrides(before), 'the pay override removal')
    },

    addExpense: (e: Expense) => {
      const before = expenses
      setExpenses(prev => [...prev, e])
      persist(supabase.from('expenses').insert([e]),
        () => setExpenses(before), 'the expense')
    },
    // Un loyer saisi depuis Dépenses → Ajouter : il vit dans `house_rentals`
    // (comme depuis Management → Accommodations), jamais dans `expenses` —
    // le tableau de bord le compte déjà à part.
    addHouseRental: (r: HouseRental) => {
      const before = houseRentals
      setHouseRentals(prev => [...prev, r])
      persist(supabase.from('house_rentals').insert([r]),
        () => setHouseRentals(before), 'the house rental')
    },
    updateHouseRental: (r: HouseRental) => {
      const before = houseRentals
      setHouseRentals(prev => prev.map(x => x.id === r.id ? r : x))
      const { id, ...fields } = r
      persist(supabase.from('house_rentals').update(fields).eq('id', id),
        () => setHouseRentals(before), 'the house rental')
    },
    deleteHouseRental: async (id: string) => {
      if (!await sureToDelete()) return
      const before = houseRentals
      setHouseRentals(prev => prev.filter(x => x.id !== id))
      persist(supabase.from('house_rentals').delete().eq('id', id),
        () => setHouseRentals(before), 'the house rental deletion')
    },
    updateExpense: (e: Expense) => {
      const before = expenses
      setExpenses(prev => prev.map(x => x.id === e.id ? e : x))
      persist(supabase.from('expenses').update(e).eq('id', e.id),
        () => setExpenses(before), 'the expense')
    },
    deleteExpense: async (id: string) => {
      if (!await sureToDelete()) return
      const before = expenses
      setExpenses(prev => prev.filter(x => x.id !== id))
      persist(supabase.from('expenses').delete().eq('id', id),
        () => setExpenses(before), 'the expense deletion')
    },

    addAssociateTransfer: (t: AssociateTransfer) => {
      const before = associateTransfers
      setAssociateTransfers(prev => [t, ...prev])
      persist(supabase.from('associate_transfers').insert([t]),
        () => setAssociateTransfers(before), 'the transfer')
    },
    deleteAssociateTransfer: async (id: string) => {
      if (!await sureToDelete()) return
      const before = associateTransfers
      setAssociateTransfers(prev => prev.filter(x => x.id !== id))
      persist(supabase.from('associate_transfers').delete().eq('id', id),
        () => setAssociateTransfers(before), 'the transfer deletion')
    },

    // Activities billed from a booking's bill: filed under the in-house provider
    // (created on first use), see utils/billedActivities.ts.
    addInHouseActivity: (a: Omit<NewActivityBooking, 'provider_id'>) => {
      const before = activityBookings
      ensureInHouseProvider().then(provider_id => {
        const row: NewActivityBooking = { ...a, provider_id }
        setActivityBookings(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
        persist(supabase.from('activity_bookings').insert([row]),
          () => setActivityBookings(before), 'the activity')
      }).catch((err: Error) => notifyError('Could not save the activity.\n\n' + err.message))
    },
    updateActivityBooking: (a: ActivityBooking) => {
      const before = activityBookings
      setActivityBookings(prev => prev.map(x => x.id === a.id ? a : x))
      // Only what the bill edits — never the provider, the flow or created_at.
      const { date, label, nb_persons, participant_ids, price_client, price_provider, notes } = a
      persist(supabase.from('activity_bookings')
        .update({ date, label, nb_persons, participant_ids, price_client, price_provider, notes }).eq('id', a.id),
        () => setActivityBookings(before), 'the activity')
    },
    deleteActivityBooking: async (id: string) => {
      if (!await sureToDelete()) return
      const before = activityBookings
      setActivityBookings(prev => prev.filter(x => x.id !== id))
      persist(supabase.from('activity_bookings').delete().eq('id', id),
        () => setActivityBookings(before), 'the activity deletion')
    },
    addExpenseCategory: (c: ExpenseCategory) => {
      const before = expenseCategories
      setExpenseCategories(prev => [...prev, c])
      persist(supabase.from('expense_categories').insert([c]),
        () => setExpenseCategories(before), 'the category')
    },
    updateExpenseCategory: (c: ExpenseCategory) => {
      const before = expenseCategories
      setExpenseCategories(prev => prev.map(x => x.id === c.id ? c : x))
      persist(supabase.from('expense_categories').update(c).eq('id', c.id),
        () => setExpenseCategories(before), 'the category')
    },
    // La base refuse aussi (ON DELETE RESTRICT) : ici c'est `canDelete` qui
    // explique POURQUOI à l'écran au lieu de laisser remonter une erreur Postgres.
    deleteExpenseCategory: (id: string) => {
      const before = expenseCategories
      setExpenseCategories(prev => prev.filter(x => x.id !== id))
      persist(supabase.from('expense_categories').delete().eq('id', id),
        () => setExpenseCategories(before), 'the category deletion')
    },

    addPalmeirasRent: (r: PalmeirasRent) => {
      const before = palmeirasRents
      setPalmeirasRents(prev => [...prev, r])
      persist(supabase.from('palmeiras_rents').insert([r]),
        () => setPalmeirasRents(before), 'the rent')
    },
    updatePalmeirasRent: (r: PalmeirasRent) => {
      const before = palmeirasRents
      setPalmeirasRents(prev => prev.map(x => x.id === r.id ? r : x))
      const { id, ...fields } = r
      persist(supabase.from('palmeiras_rents').update(fields).eq('id', id),
        () => setPalmeirasRents(before), 'the rent')
    },

    addPalmeirasReversal: (r: PalmeirasReversal) => {
      const before = palmeirasReversals
      setPalmeirasReversals(prev => [...prev, r])
      persist(supabase.from('palmeiras_reversals').insert([r]),
        () => setPalmeirasReversals(before), 'the reversal')
    },
    updatePalmeirasReversal: (r: PalmeirasReversal) => {
      const before = palmeirasReversals
      setPalmeirasReversals(prev => prev.map(x => x.id === r.id ? r : x))
      const { id, ...fields } = r
      persist(supabase.from('palmeiras_reversals').update(fields).eq('id', id),
        () => setPalmeirasReversals(before), 'the reversal')
    },

    addPalmeirasEntry: (e: PalmeirasEntry) => {
      const before = palmeirasEntries
      setPalmeirasEntries(prev => [...prev, e])
      persist(supabase.from('palmeiras_entries').insert([e]),
        () => setPalmeirasEntries(before), 'the entry')
    },
    deletePalmeirasEntry: async (id: string) => {
      if (!await sureToDelete()) return
      const before = palmeirasEntries
      setPalmeirasEntries(prev => prev.filter(x => x.id !== id))
      persist(supabase.from('palmeiras_entries').delete().eq('id', id),
        () => setPalmeirasEntries(before), 'the entry deletion')
    },

    // ── Partner-agency billing ────────────────────────────────────────────
    addAgencyBillingLine: (l: AgencyBillingLine) => {
      const before = agencyBillingLines
      setAgencyBillingLines(prev => [...prev, l])
      persist(supabase.from('agency_billing_lines').insert([l]),
        () => setAgencyBillingLines(before), 'the agency billing line')
    },
    updateAgencyBillingLine: (l: AgencyBillingLine) => {
      const before = agencyBillingLines
      setAgencyBillingLines(prev => prev.map(x => x.id === l.id ? l : x))
      const { id, ...fields } = l
      persist(supabase.from('agency_billing_lines').update(fields).eq('id', id),
        () => setAgencyBillingLines(before), 'the agency billing line')
    },
    deleteAgencyBillingLine: (id: string) => {
      // Detach everything first: the FK is ON DELETE SET NULL, but the local
      // state has to follow or the screen keeps showing services attached to a
      // line that no longer exists — and they would stay off the client's bill.
      const beforeLines = agencyBillingLines
      const beforeLessons = lessons, beforeRentals = equipmentRentals
      const beforeTaxis = taxiTrips, beforeRoomPrices = bookingRoomPrices
      const detach = <T extends { agency_billing_line_id?: string | null }>(rows: T[]) =>
        rows.map(r => r.agency_billing_line_id === id ? { ...r, agency_billing_line_id: null } : r)
      setAgencyBillingLines(prev => prev.filter(x => x.id !== id))
      setLessons(detach); setEquipmentRentals(detach); setTaxiTrips(detach); setBookingRoomPrices(detach)
      persist(supabase.from('agency_billing_lines').delete().eq('id', id), () => {
        setAgencyBillingLines(beforeLines)
        setLessons(beforeLessons); setEquipmentRentals(beforeRentals)
        setTaxiTrips(beforeTaxis); setBookingRoomPrices(beforeRoomPrices)
      }, 'the agency billing line deletion')
    },

    // ── The invoice document itself (2026-08-19) ──────────────────────────
    createAgencyInvoice: (i: AgencyInvoice, lineIds: string[]) => {
      const beforeInvoices = agencyInvoices
      const beforeLines = agencyBillingLines
      setAgencyInvoices(prev => [...prev, i])
      setAgencyBillingLines(prev => prev.map(l =>
        lineIds.includes(l.id) ? { ...l, agency_invoice_id: i.id } : l))
      // Sequenced, not fired in parallel: the lines carry a foreign key to the
      // invoice, so attaching them before the INSERT lands fails with 23503 —
      // which is exactly what happened on the first real attempt. One await, and
      // a single grouped UPDATE rather than one round-trip per line.
      persist((async () => {
        const inserted = await supabase.from('agency_invoices').insert([i])
        if (inserted.error || lineIds.length === 0) return inserted
        return await supabase.from('agency_billing_lines')
          .update({ agency_invoice_id: i.id }).in('id', lineIds)
      })(), () => {
        setAgencyInvoices(beforeInvoices)
        setAgencyBillingLines(beforeLines)
      }, 'the agency invoice')
    },
    updateAgencyInvoice: (i: AgencyInvoice) => {
      const before = agencyInvoices
      setAgencyInvoices(prev => prev.map(x => x.id === i.id ? i : x))
      const { id, ...fields } = i
      persist(supabase.from('agency_invoices').update(fields).eq('id', id),
        () => setAgencyInvoices(before), 'the agency invoice')
    },
    deleteAgencyInvoice: (id: string) => {
      // Same care as deleting a line: the FK is ON DELETE SET NULL, but local
      // state must follow, or the screen keeps showing lines on an invoice that
      // no longer exists. The lines themselves survive — what the agency owes is
      // not cancelled by tearing up the paperwork.
      const beforeInvoices = agencyInvoices
      const beforeLines = agencyBillingLines
      setAgencyInvoices(prev => prev.filter(x => x.id !== id))
      setAgencyBillingLines(prev => prev.map(l =>
        l.agency_invoice_id === id ? { ...l, agency_invoice_id: null } : l))
      persist(supabase.from('agency_invoices').delete().eq('id', id), () => {
        setAgencyInvoices(beforeInvoices)
        setAgencyBillingLines(beforeLines)
      }, 'the agency invoice deletion')
    },

    setLessonAgencyLine: (lesson_id: string, lineId: string | null) => {
      const before = lessons
      setLessons(prev => prev.map(l => l.id === lesson_id ? { ...l, agency_billing_line_id: lineId } : l))
      persist(supabase.from('lessons').update({ agency_billing_line_id: lineId }).eq('id', lesson_id),
        () => setLessons(before), 'the lesson billing link')
    },
    setRentalAgencyLine: (rental_id: string, lineId: string | null) => {
      const before = equipmentRentals
      setEquipmentRentals(prev => prev.map(r => r.id === rental_id ? { ...r, agency_billing_line_id: lineId } : r))
      persist(supabase.from('equipment_rentals').update({ agency_billing_line_id: lineId }).eq('id', rental_id),
        () => setEquipmentRentals(before), 'the rental billing link')
    },
    setTaxiAgencyLine: (trip_id: string, lineId: string | null) => {
      const before = taxiTrips
      setTaxiTrips(prev => prev.map(t => t.id === trip_id ? { ...t, agency_billing_line_id: lineId } : t))
      persist(supabase.from('taxi_trips').update({ agency_billing_line_id: lineId }).eq('id', trip_id),
        () => setTaxiTrips(before), 'the transfer billing link')
    },
    setRoomAgencyLine: (booking_id: string, room_id: string, lineId: string | null) => {
      // booking_room_prices has no id: the row is keyed by (booking, room), and
      // it may not exist yet — a room left at its base rate has no snapshot. In
      // that case freeze today's rate on the way in, exactly like an edit does,
      // rather than writing a row with a price of 0.
      const before = bookingRoomPrices
      const existing = bookingRoomPrices.find(p => p.booking_id === booking_id && p.room_id === room_id)
      const row: BookingRoomPrice = existing
        ? { ...existing, agency_billing_line_id: lineId }
        : {
            booking_id, room_id,
            price_per_night: getRoomNightlyRate(booking_id, room_id, sharedData),
            override_note: null,
            agency_billing_line_id: lineId,
          }
      setBookingRoomPrices(prev => {
        const idx = prev.findIndex(p => p.booking_id === booking_id && p.room_id === room_id)
        return idx >= 0 ? prev.map((x, i) => i === idx ? row : x) : [...prev, row]
      })
      persist(supabase.from('booking_room_prices').upsert([row]),
        () => setBookingRoomPrices(before), 'the room billing link')
    },
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      {/* Palmeiras uses the whole screen: its bungalow timeline scrolls sideways
          and every extra column of days shown is one less scroll (gui, 2026-10-30). */}
      <div className={tab === 'palmeiras' ? 'w-full px-4 sm:px-6 lg:px-10 py-4' : 'max-w-7xl mx-auto px-4 py-4'}>

        {/* Tab bar — a 10-way horizontal scroller doesn't work on a phone (most
            tabs sit off-screen with only a faint arrow hinting they exist), so
            mobile gets a native <select> instead. md: and up get the pill strip,
            wrapping onto a second row instead of scrolling — a desktop window
            narrower than ~1300px can't fit 10 icon+label tabs on one line, and
            a hidden scrollbar is worse than a second row. */}
        <select
          value={tab}
          onChange={e => setTab(e.target.value as Tab)}
          className="md:hidden w-full mb-4 px-4 py-2.5 rounded-xl font-medium text-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-gray-800 dark:text-gray-200"
        >
          {TABS.map(t => {
            const unverifiedCount = t.id === 'unverified' ? toCheckCount : 0
            return (
              <option key={t.id} value={t.id}>
                {t.icon} {t.label}{unverifiedCount > 0 ? ` (${unverifiedCount})` : ''}
              </option>
            )
          })}
        </select>
        <div className="hidden md:flex sticky top-16 z-40 flex-wrap gap-1 bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 p-1 mb-4">
          {TABS.map(t => {
            const unverifiedCount = t.id === 'unverified' ? toCheckCount : 0
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg font-medium text-sm whitespace-nowrap transition-colors ${
                  tab === t.id
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                }`}
              >
                <span>{t.icon}</span>
                {t.label}
                {unverifiedCount > 0 && (
                  <span className={`px-1.5 py-0.5 rounded-full text-xs font-bold ${tab === t.id ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400' : 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400'}`}>
                    {unverifiedCount}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* Tab content */}
        {tab === 'dashboard'   && <AccountingDashboard data={sharedData} onOpenBooking={onOpenBooking} onOpenPalmeiras={() => openPalmeiras()} />}
        {tab === 'bookings'    && <BookingFinances     data={sharedData} handlers={handlers} focusBookingId={focusBookingId} onFocusDone={() => setFocusBookingId(null)} onOpenPalmeiras={openPalmeiras} />}
        {tab === 'instructors' && <InstructorPayroll   data={sharedData} handlers={handlers} />}
        {tab === 'houses'      && <HousesTab            data={sharedData} handlers={handlers} onOpenPalmeiras={openPalmeiras} />}
        {tab === 'palmeiras'   && <PalmeirasTab        data={sharedData} handlers={handlers}
                                    focusBungalow={palmBungalow} onClearFocus={() => setPalmBungalow(null)}
                                    onOpenBooking={id => { setFocusBookingId(id); setTab('bookings') }} />}
        {tab === 'agencies'    && <AgencyBillingTab    data={sharedData} onOpenInvoice={id => { setFocusBookingId(id); setTab('bookings') }} />}
        {tab === 'associates'  && <AssociatesTab       data={sharedData} handlers={handlers} onOpenBooking={onOpenBooking} />}
        {tab === 'cashflow'    && <CashFlow            data={sharedData} />}
        {tab === 'expenses'    && <ExpensesTab         data={sharedData} handlers={handlers} />}
        {tab === 'events'      && <EventsTab           data={sharedData} />}
        {tab === 'unverified'  && <ToCheckTab          data={sharedData} handlers={handlers} view={toCheck}
                                    shown={toCheckKinds} onShownChange={setShownToCheck}
                                    onOpenBooking={id => { setFocusBookingId(id); setTab('bookings') }} />}
      </div>
    </div>
  )
}

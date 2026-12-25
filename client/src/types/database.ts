export type AccommodationType = 'house' | 'bungalow' | 'other'
export type BookingStatus = 'confirmed' | 'provisional' | 'cancelled'
export type BookingKind = 'stay' | 'day_visitor'
export type KiteLevel = 'beg-total' | 'beg-bodydrag' | 'beg-waterstart' | 'intermediate' | 'advanced'
/** Deliberately just two states, not a tag system — 2026-09-11, gui's "blacklist" request. */
export type ClientRelationshipFlag = 'avoid' | 'favorite'

export interface EurMznRateRow {
  id: string
  valid_from: string
  rate: number
  note: string | null
  created_at: string
}

export interface Accommodation {
  id: string
  name: string
  type: AccommodationType
  total_rooms: number
  is_active: boolean
  cost_per_night: number | null  // what we pay the owner (bungalows); null for owned houses
  /** Bungalows: the Palmeiras' own price per night, in meticals (2026-11-08).
   *  BKC owes them 85 % of it when the guest pays BKC, they owe BKC 15 % of it
   *  when the guest pays them. When set, it replaces cost_per_night, converted
   *  at the rate of the arrival. (The older cost_per_night_mzn is no longer read.) */
  palmeiras_price_mzn: number | null
  // true = carries no room_rate on purpose; the amount lives on the external stay,
  // case by case (San Martinho, the "No accommodation" row). Exempt from the
  // "no sell price" badge — that is the whole point of the flag.
  external_billing: boolean
  /** Planning draws only the spots in use over the displayed season, plus one
   *  free row — instead of every spot, always. For a large third-party place
   *  whose "spots" are a convenience of our data entry rather than real rooms
   *  (San Martinho). Houses and bungalows leave this false: their rooms are real
   *  and keep a fixed position. Optional: rows read before the column existed
   *  come back undefined, which reads as false. */
  hide_empty_rooms?: boolean
  /** The guest sleeps somewhere of their own — own house, Airbnb, another lodge
   *  ("Own accommodation", gui 2026-11-22). Not a night we sold: out of the
   *  nights-sold counter (counted apart), and the confirmation says "own
   *  accommodation" instead of "handled by <place>". Optional for the same
   *  reason as hide_empty_rooms. */
  guest_arranged?: boolean
  /** "Your stay" paragraph of the quote PDF, per language (2026-12-10). */
  quote_description?: Partial<Record<QuoteLanguage, string>>
}

export interface Room {
  id: string
  accommodation_id: string
  name: string
  capacity: number
}

export interface Client {
  id: string
  first_name: string
  last_name: string
  email: string | null
  phone: string | null
  notes: string | null
  nationality: string | null
  passport_number: string | null
  birth_date: string | null
  kite_level: KiteLevel | null
  import_id: string | null                   // Google Forms row timestamp (dedup key)
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  emergency_contact_email: string | null
  emergency_contact_relation: string | null
  relationship_flag: ClientRelationshipFlag | null
  /** Walk-ins (2026-09-25): the "mate's rate" €/h offered instead of the
   *  official lesson price. Null = official price. Optional because the code
   *  runs on a base without the migration (the field is then simply absent). */
  custom_lesson_rate?: number | null
  /** Walk-ins: a regular signs the waiver once, on the client — not on every
   *  visit. Null = never signed. Same optional reason as above. */
  waiver_signed_at?: string | null
}

// Participant lié à un booking (table booking_participants)
export interface BookingParticipant {
  id: string
  booking_id: string
  first_name: string
  last_name: string | null
  passport_number: string | null
  client_id: string | null   // lien optionnel vers un Client existant
  kite_level: KiteLevel | null
  // Per-traveler kite activity — source of truth for the booking num_* counters
  does_kite: boolean
  brings_own_gear: boolean    // own gear → billed center access
  needs_storage: boolean
  wants_kite_lessons: boolean
  wants_kite_rental: boolean
  wants_wing_lessons: boolean
  notes: string | null
  created_at: string
}

export interface Booking {
  id: string
  booking_number: number     // sequential booking number, displayed as #001
  client_id: string
  check_in: string           // actual kite center check-in (ISO date)
  check_out: string          // actual kite center check-out (ISO date)
  visa_entry_date: string | null  // Mozambique entry date for visa letter
  visa_exit_date: string | null   // Mozambique exit date for visa letter
  status: BookingStatus
  notes: string | null
  // Denormalized cache recomputed from booking_participants flags (see deriveActivityCounts)
  num_lessons: number           // = count(participants.wants_kite_lessons)
  num_equipment_rentals: number // = count(participants.wants_kite_rental)
  num_wing_lessons: number      // = count(participants.wants_wing_lessons)
  num_center_access: number     // = count(participants.brings_own_gear) — billed via center_access_rate
  center_access_rate: number    // €/day per center-access (own-gear) person (default: price_items.center_access)
  client?: Client
  arrival_time: string | null
  departure_time: string | null
  /** 2026-11-08b — 'flight' | 'car' | 'other'; detail = flight number or the guest's words. Read via utils/travelMode.ts. */
  arrival_by?: string | null
  arrival_detail?: string | null
  departure_by?: string | null
  departure_detail?: string | null
  luggage_count: number
  boardbag_count: number
  taxi_arrival: boolean
  taxi_departure: boolean
  couples_count: number
  children_count: number
  import_id: string | null                   // Google Forms row timestamp / form_submission id (dedup key)
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  emergency_contact_email: string | null
  has_travel_insurance: boolean
  waiver_accepted_at: string | null          // ISO timestamp when liability waiver accepted
  waiver_version: string | null              // version of the accepted waiver text
  referral_source: string | null             // "how did you hear about us" — the label, or a free line
  /** The `enquiry_sources` row behind that label, when it was a listed choice.
   *  Null is a normal state: nobody asked, or they answered "Other". Written by
   *  a separate, non-blocking UPDATE so the app keeps working on a database
   *  where the 2026-09-03 migration has not been applied. */
  source_id?: string | null
  /** When the deposit was *asked* for. A manual marker: one click in
   *  Documents → Overview, nothing is sent — the request itself goes out by
   *  WhatsApp, personal mail or face to face, and `payments.is_deposit` (money
   *  in) was the only deposit trace the schema had.
   *  Optional for the same reason as `source_id`: on a base without the column
   *  the cell simply reads "not asked" and the click reports the missing
   *  migration instead of breaking the page. */
  deposit_requested_at?: string | null
  agency_id?: string | null                  // 2026-08-16, foundations only — see Agency below
  /** Same family, staggered arrival/departure: a sub-group with its own
   *  room(s)/dates gets its own booking row instead of stretching this
   *  booking's check_in/check_out to cover everyone. Star topology — every
   *  sub-booking points at the main one, never the other way round. NULL =
   *  not part of a linked stay (the normal case). 2026-09-17. */
  linked_booking_id?: string | null
  /** 'day_visitor' = a walk-in visit (lesson/rental only, no room), created
   *  from the Daily tab — see utils/dayVisitor.ts. Absent (base without the
   *  2026-09-25 migration) or 'stay' = a real stay, which every booking before
   *  that date is. */
  kind?: BookingKind
  created_at?: string                       // ISO ts — the column always existed; typed 2026-09-03 for the client dossier timeline
}

export interface BookingRoom {
  booking_id: string
  room_id: string
}

// Partner agencies (Fun&Fly & co.) — foundations posed 2026-08-16, nothing
// writes AgencyBillingLine yet. See .claude/docs/BACKLOG.md for the roadmap.
export type AgencyRateCategory = 'lesson' | 'rental' | 'transfer' | 'accommodation'

export interface Agency {
  id: string
  name: string
  commission_percent: number   // flat %, retained by the agency on the gross billed amount
  /** Badge shown beside the client name across the app — "(FF) Paul Durand".
   *  null/empty = no badge; never derived from the name (see agencyMarker). */
  short_code: string | null
  notes: string | null
  is_active: boolean
  /** How its quotes are priced (2026-12-09). Optional: absent before the migration. */
  quote_pricing?: QuotePricing
  /** Quote PDF, under the title — "Votre expert Adékua au Mozambique" (2026-12-10). */
  quote_tagline?: string | null
  /** Quote PDF, replaces our closing lines — "Bien Adekuatement,
Guillaume". */
  quote_signoff?: string | null
}

export interface AgencyRateItem {
  id: string
  agency_id: string
  category: AgencyRateCategory
  label: string
  unit_hours: number | null    // package size, category === 'lesson' only
  price: number
  is_active: boolean           // deactivate, never delete — same rule as billable price_items
}

/** Display order and headings for a rate card, shared by Options → Agencies and
 *  by a booking's billing panel. A real catalogue runs to 30+ rows (the Fun & Fly
 *  2026-27 grid alone is 33): flat, it is a scroll hunt in both screens. */
export const AGENCY_RATE_CATEGORIES: { key: AgencyRateCategory; icon: string; label: string }[] = [
  { key: 'lesson',        icon: '🪂', label: 'Lessons' },
  { key: 'transfer',      icon: '🚕', label: 'Transfers' },
  { key: 'rental',        icon: '🎿', label: 'Rental & storage' },
  { key: 'accommodation', icon: '🏠', label: 'Accommodation' },
]

/** Order inside a category: live rows first, then by label with numeric-aware
 *  collation. Plain string order puts "10h" before "2h" — the packages would
 *  read backwards on every rate card. */
export function compareRateItems(a: AgencyRateItem, b: AgencyRateItem): number {
  if (a.is_active !== b.is_active) return a.is_active ? -1 : 1
  return a.label.localeCompare(b.label, undefined, { numeric: true })
}

/** One invoice line — not one per Lesson/EquipmentRental/TaxiTrip row. A 10x2h
 *  package stays a single 450€ line even once it becomes 10 separate lessons in
 *  the planning; those lessons reference this row's id to track hours done vs
 *  `unit_hours` remaining, they don't each carry their own price. */
export interface AgencyBillingLine {
  id: string
  booking_id: string
  agency_id: string
  participant_id: string | null      // a package belongs to one traveler, not the whole booking
  agency_rate_item_id: string | null
  price: number                      // frozen at creation, like Lesson.price_per_hour
  unit_hours: number | null          // frozen at creation, lesson packages only
  /** The invoice this line was billed on. NULL = owed by the agency but not yet
   *  drawn up on any invoice — the normal state between entering a service and
   *  issuing the document. */
  agency_invoice_id: string | null
  /** @deprecated Stamps moved to `agency_invoices` on 2026-08-19: one settles an
   *  invoice, not a line. Both columns were empty on TEST and PROD, and are
   *  dropped by `2026-08-19b`. Nothing should read them. */
  invoiced_at: string | null
  /** @deprecated see `invoiced_at`. */
  paid_at: string | null
  notes: string | null
}

/** One invoice sent to a partner agency, for one booking (gui: "une factu = une
 *  résa"). Shaped after the real Fun & Fly template, which prints two numbers:
 *  ours and theirs — see `2026-08-19_agency_invoices.sql`. */
export interface AgencyInvoice {
  id: string
  agency_id: string
  booking_id: string
  /** Ours: issue date as YYYYMMDD, suffixed -2, -3… for several the same day. */
  invoice_number: string
  /** Theirs, printed as "ref F&Fly : 134606". NULL until the agency provides it. */
  agency_ref: string | null
  issued_on: string
  invoiced_at: string | null
  paid_at: string | null
  notes: string | null
}

// Dining events ("Now" tab)
export type EventType = 'count' | 'menu'

export interface EventAttendee {
  id: string
  person_id: string
  person_type: 'instructor' | 'participant' | 'extra'
  person_name: string
  room_label: string      // e.g. "H-1/F" for clients, "" for instructors
  is_attending: boolean
  price_override?: number // overrides event-level price_per_person if set
  paid?: boolean          // 'extra' guests only: their meal lands on no booking and no
                          // payroll, so whether they settled up is tracked here or nowhere
  starter: string
  main: string
  side: string
  dessert: string
}

export interface DiningEvent {
  id: string
  name: string
  date: string            // ISO date
  time: string
  type: EventType
  price_per_person: number
  notes: string
  attendees: EventAttendee[]
}

/** Admin-only side table of `dining_events` (kept apart: the shared client page reads
 *  dining_events with select('*'), a provider cost must never reach it). No row = the
 *  event is not counted in the Daily figure and has no provider cost. */
export interface DiningEventCost {
  dining_event_id: string
  count_in_daily: boolean
  cost_mode: 'total' | 'per_person'
  cost_amount: number
  /** The expense created from this event, so a later cost change can offer to update it. */
  expense_id: string | null
}

// Type enrichi pour le planning
export interface RoomWithBookings extends Room {
  accommodation: Accommodation
  bookings: Booking[]
}

// Instructors & Lessons
export type LessonType = 'private' | 'group' | 'supervision'

/** What a lesson teaches, as far as the PRICE goes. 'kite' is everything that
 *  predates wing (kitefoil is sold at the kite rate, so it is not a discipline).
 *  'wing_discovery' = wing without the foil board, a cheaper hourly rate.
 *  Only private/group lessons have wing rates; supervision ignores it. */
export type LessonDiscipline = 'kite' | 'wing' | 'wing_discovery'

export interface Instructor {
  id: string
  first_name: string
  last_name: string
  email: string | null
  phone: string | null
  specialties: string[]
  rate_private: number
  rate_group: number
  rate_supervision: number
  notes: string | null
}

/** One rider's gear in one group lesson (table lesson_participant_gear). `kite_id`
 *  holds the kite OR the wing sail, like lessons.kite_id. */
export interface LessonRiderGear {
  lesson_id: string
  participant_id: string
  kite_id: string | null
  board_id: string | null
}

export interface Lesson {
  id: string
  booking_id: string
  instructor_id: string
  participant_ids: string[]  // array of BookingParticipant.id — 1 for private/supervision, N for group
  date: string
  start_time: string
  duration_hours: number
  type: LessonType
  notes: string | null
  kite_id: string | null
  board_id: string | null
  /** Optional: rows fetched before the 2026-10-14 migration come back without it,
   *  and every lesson created before wing is a kite lesson. Read via `lessonDiscipline`. */
  discipline?: LessonDiscipline
  /** Virtual: joined client-side from lesson_participant_gear by `useLessons`,
   *  never a column. Empty/absent -> the lesson's own kite_id/board_id apply. */
  rider_gear?: LessonRiderGear[]
  /** Client price €/h, snapshotted at creation from price_items so that changing
   *  a rate never reprices past lessons. Editable per lesson. null → fall back
   *  to the current price_items rate. Distinct from what the instructor is paid. */
  price_per_hour: number | null
  /** Instructor pay €/h, snapshotted at creation from instructors.rate_* — the
   *  other scale entirely. Without it, raising a rate would raise what is owed for
   *  past lessons. null → fall back to the current rate. A per-lesson override
   *  still outranks it: that is an explicit decision on this lesson. */
  instructor_rate: number | null
  agency_billing_line_id?: string | null  // 2026-08-16, foundations only — see AgencyBillingLine
  instructor?: Instructor
  clients?: Client[]
}

// Pricing
export type DaySlot = 'morning' | 'afternoon' | 'evening'

export interface DayActivity {
  id: string
  date: string
  slot: DaySlot
  name: string
  notes: string | null
}

export type PriceCategory = 'lesson' | 'activity' | 'rental' | 'meal' | 'center_access'

export interface PriceItem {
  id: string
  category: PriceCategory
  name: string
  description: string | null
  price: number
  unit: string | null
  // What this rate bills, explicitly. The name bills nothing — matching a rate by
  // name is the bug this column closed, three times over. null = free catalogue row.
  billable_type: BillableType | null
}

/** A volume discount step on top of a lesson's base `price_items` rate — lesson
 *  types only ('lesson_private' | 'lesson_group'), never rentals/meals/etc.
 *  The base price stays the implicit "0h+" tier; a row here is one threshold
 *  above it. See `cumulativeHoursBefore`/`getTierRate` in accounting/utils.ts —
 *  the cumulative hours that pick a tier run over the client's whole history,
 *  never reset per stay or season. */
export interface PriceTier {
  id: string
  billable_type: 'lesson_private' | 'lesson_group'
  min_hours: number
  price_per_hour: number
}

/** Purely informational reference prices (transfers, taxis, Kruger/Eswatini tours...)
 *  shown to answer client questions — not wired into any billing calculation.
 *  `page` is the top-level sub-tab (Options → Prices → Reference info / Kruger &
 *  Eswatini); `section` then groups rows within a page into editable blocks —
 *  renaming a section renames it for every row sharing that name. No currency
 *  picker: three fixed, independently nullable price columns instead — a row
 *  fills whichever currency it actually has. */
export interface TransferReferencePrice {
  id: string
  page: 'transfers' | 'kruger'
  section: string
  section_order: number
  collapsible: boolean
  row_order: number
  from_label: string | null
  to_label: string | null
  price_mzn: number | null
  price_eur: number | null
  price_usd: number | null
  detail: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

/** Every post the app bills automatically. One rate row per value (unique index),
 *  so adding a billable post later is one enum value, not one more column. */
export type BillableType =
  | 'lesson_private' | 'lesson_group' | 'lesson_supervision'
  | 'lesson_wing_private' | 'lesson_wing_group'
  | 'lesson_wing_discovery_private' | 'lesson_wing_discovery_group'
  | 'rental_kite' | 'rental_board' | 'rental_full' | 'rental_surfboard' | 'rental_foilboard' | 'rental_wing'
  | 'rental_kite_day' | 'rental_board_day' | 'rental_full_day' | 'rental_surfboard_day' | 'rental_foilboard_day' | 'rental_wing_day'
  | 'center_access' | 'meal'

/** Rental kinds that carry a rate. 'free' is not one: it is 0 by definition. */
export type RentalType = 'kite' | 'board' | 'full' | 'surfboard' | 'foilboard' | 'wing'  // wing = wing + board (2026-12-03)

/** The rate row a lesson / a rental is billed with. Keeps the enum values in one
 *  place so no screen has to build the string itself. */
export const lessonBillable = (t: LessonType, discipline: LessonDiscipline = 'kite'): BillableType => {
  // Supervision has no wing rate: a supervised session is one price whatever the sport.
  if (t === 'supervision' || discipline === 'kite') return `lesson_${t}` as BillableType
  return (discipline === 'wing' ? `lesson_wing_${t}` : `lesson_wing_discovery_${t}`) as BillableType
}
/** A lesson's discipline, 'kite' when the column is absent or null. */
export const lessonDiscipline = (l: { discipline?: LessonDiscipline | null }): LessonDiscipline => l.discipline ?? 'kite'
/** A full-day rental has its own rate per type; every other slot bills the half-day one. */
export const rentalBillable = (t: RentalType, slot?: RentalSlot): BillableType =>
  (slot === 'full_day' ? `rental_${t}_day` : `rental_${t}`) as BillableType

// Taxis
export type TaxiTripType   = 'aero-to-center' | 'center-to-aero' | 'center-to-town' | 'town-to-center' | 'other'
export type TaxiTripStatus = 'confirmed' | 'needs_details' | 'done'

export interface TaxiDriver {
  id: string
  name: string
  phone: string | null
  email: string | null
  vehicle: string | null // marque/modèle
  seats: number // vehicle capacity → free seats on the public schedule
  notes: string | null
  margin_percent: number // % marge du driver (ex: 30 pour 30%)
  // Default rates applied when this driver is pre-assigned to a trip
  default_price_eur: number    // EUR charged to client
  default_driver_mzn: number   // MZN paid to driver
  default_manager_mzn: number  // MZN manager commission
}

export interface TaxiTrip {
  id: string
  date: string // ISO date
  start_time: string // HH:MM
  type: TaxiTripType
  status: TaxiTripStatus
  taxi_driver_id: string | null // null si non assigné
  booking_id: string | null
  nb_persons: number
  nb_luggage: number
  nb_boardbags: number
  notes: string | null
  // Financial — client pays EUR, driver & manager paid MZN
  price_eur: number           // fixed EUR price charged to client (e.g. 120€)
  price_driver_mzn: number    // what driver gets (MZN)
  // Manager commission (MZN). CONVENTION: margin_manager_mzn === 0 ⟹ "private taxi"
  // (driver hired outside the manager). Decided per-trip — no flag, no migration. Effects:
  // (1) manager finances = Σ margin_manager_mzn → private trips add nothing automatically;
  // (2) the manager share page filters margin_manager_mzn > 0 → private trips stay invisible to him;
  // (3) the whole MZN margin then goes to the center, tuned via price_eur / price_driver_mzn.
  // Admin views (List/Kanban) should badge these trips "🔒 Private taxi / Táxi privado".
  margin_manager_mzn: number
  agency_billing_line_id?: string | null  // 2026-08-16, foundations only — see AgencyBillingLine
}

export interface TaxiPricingDefaults {
  id: string
  default_price_eur: number     // default EUR price for new trips (e.g. 120)
  default_driver_mzn: number    // default driver payment MZN (e.g. 6000)
  default_manager_mzn: number   // default manager commission MZN (e.g. 1000)
  eur_mzn_rate: number          // the latest rate, kept in step by a trigger on eur_mzn_rates: do not write it
  /** 1 € = … USD, for the Kruger prices in quotes (2026-12-09). Optional: absent before the migration. */
  usd_per_eur?: number
  updated_at: string
}

export interface TaxiManagerPayment {
  id: string
  date: string          // ISO date
  amount_mzn: number
  notes: string | null
}

/** Minimal booking shape used by taxi views for the booking picker */
export interface BookingRef {
  id: string
  booking_number: number
  check_in: string
  check_out: string
  luggage_count: number
  boardbag_count: number
  /** Selected by the Taxis page only: a trip whose booking was cancelled is flagged there. */
  status?: BookingStatus
  client?: { first_name: string; last_name: string } | null
}

/** What the Taxis page reads of a booking: the ref, plus what its booking
 *  panel shows and lets you correct (2026-11-08). */
export interface TaxiBookingRef extends BookingRef {
  notes: string | null
  arrival_time: string | null
  departure_time: string | null
  taxi_arrival: boolean
  taxi_departure: boolean
  children_count: number
  arrival_by?: string | null
  arrival_detail?: string | null
  departure_by?: string | null
  departure_detail?: string | null
}

// Activities
export type ActivityProviderType     = 'activity' | 'safari'
export type ActivityPaymentFlow      = 'we_pay_provider' | 'provider_pays_us'
export type ActivityPaymentDirection = 'to_provider' | 'from_provider'

export interface ActivityProvider {
  id:          string
  name:        string
  type:        ActivityProviderType
  phone:       string | null
  email:       string | null
  website:     string | null
  notes:       string | null
  is_active:   boolean
  show_prices: boolean
  created_at:  string
}

export interface ActivityBooking {
  id:              string
  provider_id:     string
  booking_id:      string | null
  date:            string
  end_date?:       string | null   // last day of a multi-day activity (safari), 2026-10-08
  label:           string
  nb_persons:      number
  participant_ids: string[]
  price_client:    number
  price_provider:  number
  payment_flow:    ActivityPaymentFlow
  notes:           string | null
  created_at:      string
  /** The Daily card it was billed from (2026-11-19); null when entered elsewhere. */
  day_activity_id?: string | null
}

export interface ActivityPayment {
  id:          string
  provider_id: string
  date:        string
  amount:      number
  direction:   ActivityPaymentDirection
  notes:       string | null
  created_at:  string
}

// Partner hotels (Maputo stop-over, 2026-10-07) — money in MZN
export type PartnerHotelPaidBy    = 'guest_to_hotel' | 'guest_to_us'
export type PartnerHotelDirection = 'hotel_to_us' | 'us_to_hotel'

export interface PartnerHotel {
  id:                    string
  name:                  string
  default_room_rate_mzn: number
  commission_pct:        number
  is_active:             boolean
  notes:                 string | null
  created_at:            string
}

// ── Quotes (devis), 2026-12-09 — migration 2026-12-09_quotes.sql ──────────────
// Modelled on gui's quote spreadsheets: options side by side, qty × frozen unit
// price per line, the agency's share on top, extensions, total and per person.
// Admin only (no anon grant). Pure maths in utils/quotes.ts.

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'declined'
/** 'markup': our prices grossed up by what the agency takes (net / (1 − %)).
 *  'own_grid': the agency's own rate card, as they pay it. */
export type QuotePricing = 'markup' | 'own_grid'
export type QuoteSection =
  | 'transfer' | 'accommodation' | 'lessons' | 'rental' | 'center'
  | 'food' | 'activity' | 'extension' | 'other'
/** How a line's quantity follows its option, unless typed by hand. */
export type QuoteQtyRule = 'pax' | 'nights' | 'pax_nights' | 'two_way'

export interface Quote {
  id: string
  quote_number: number
  created_at: string
  updated_at: string
  title: string
  enquiry_id: string | null
  client_id: string | null
  agency_id: string | null              // null = direct client
  agency_pricing: QuotePricing | null   // frozen when the agency is picked
  agency_commission_pct: number         // frozen too
  arrival_date: string | null
  language: string
  status: QuoteStatus
  sent_at: string | null
  valid_until: string | null
  notes: string | null
  /** Categories of the price list shown for information, outside the total
   *  (2026-12-09b). Optional: absent before that migration. */
  price_list?: QuotePriceListCategory[]
  /** The rows as they were when the quote was sent; null = follows the app's rates. */
  price_list_snapshot?: QuotePriceListRow[] | null
  /** Storage path in the quote-photos bucket; null = the first photo (2026-12-10). */
  cover_photo?: string | null
  /** The client-safe copy served to the 'quote' link (2026-12-10c) — see
   *  utils/quoteDocument.ts QuoteDoc. null = not published. */
  client_snapshot?: unknown
  client_snapshot_at?: string | null
  /** The booking this quote became (2026-12-10d, step 3). */
  booking_id?: string | null
}

export type QuoteLanguage = 'fr' | 'en' | 'es'

export type QuotePriceListCategory = 'lessons' | 'rental' | 'center' | 'food' | 'activity'

export interface QuotePriceListRow {
  category: QuotePriceListCategory
  label: string
  unit: string | null
  price: number          // EUR, agency share included when the quote adds one
}

export interface QuoteOption {
  id: string
  quote_id: string
  sort_order: number
  label: string
  party_size: number
  nights: number
  is_chosen: boolean
}

export interface QuoteLine {
  id: string
  quote_id: string
  sort_order: number
  section: QuoteSection
  label: string
  unit: string | null
  unit_price: number                    // EUR, frozen when added, editable
  price_original: number | null         // the source's own figure, when not in EUR
  currency_original: 'USD' | 'MZN' | null
  source_kind: string | null
  source_ref: string | null
  qty_rule: QuoteQtyRule | null
  markup_applies: boolean               // goes through the agency (share added / taken)
  /** option id → quantity typed by hand. A line with a rule follows its option
   *  until a value is typed here. */
  quantities: Record<string, number>
}

export interface PartnerHotelRoom {
  label:    string
  rate_mzn: number   // per night
}

export interface PartnerHotelStay {
  id:               string
  hotel_id:         string
  booking_id:       string | null
  group_id:         string | null   // the nights of one reservation share it (2026-10-08b); null = own id
  display_name:     string
  check_in:         string
  check_out:        string
  nb_persons:       number
  couples_count:    number
  children_count:   number
  rooms:            PartnerHotelRoom[]
  commission_pct:   number   // frozen from the hotel when the stay is created
  airport_transfer: boolean         // pick-up: airport → hotel, on check_in
  transfer_time:    string | null
  departure_transfer:      boolean  // drop-off: hotel → airport, on check_out (2026-10-08c)
  departure_transfer_time: string | null
  big_bags:         number
  hotel_confirmed:  boolean
  guests_paid:      boolean
  paid_by:          PartnerHotelPaidBy
  notes:            string | null   // shown to the hotel
  internal_notes:   string | null   // never shown to the hotel
  created_at:       string
}

export interface PartnerHotelPayment {
  id:         string
  hotel_id:   string
  date:       string
  amount_mzn: number
  direction:  PartnerHotelDirection
  notes:      string | null
  created_at: string
}

// Shared public links
export type SharedLinkType = 'forecast' | 'taxi' | 'client' | 'driver' | 'taxi_manager' | 'activity_provider' | 'booking_form' | 'restaurant' | 'enquiry_form' | 'partner_hotel' | 'instructor' | 'walkin' | 'palmeiras' | 'quote'

export interface SharedLink {
  id: string
  token: string
  type: SharedLinkType
  label: string
  params: Record<string, string> // e.g. { date: '2026-02-23' }
  created_at: string             // ISO date
  expires_at: string | null      // ISO date, null = never
  is_active: boolean
}

// ─── Public booking form submissions ────────────────────────────────────────
export type Lang = 'fr' | 'en' | 'es'
export type FormSubmissionStatus = 'pending' | 'approved' | 'rejected'

// One traveler as entered in the public form (maps to a BookingParticipant on approval)
export interface FormTraveler {
  first_name: string
  last_name: string
  passport_number: string
  // Kite activity (all optional — person may not kite)
  does_kite?: boolean
  kite_level?: KiteLevel
  brings_own_gear?: boolean
  needs_storage?: boolean
  wants_kite_lessons?: boolean
  wants_kite_rental?: boolean
  wants_wing_lessons?: boolean
}

// Full raw answers captured by the public booking form (stored in form_submissions.payload)
export interface BookingFormPayload {
  language: Lang
  // Set when the visitor arrived through a link generated from an enquiry: the
  // submission then comes back already attached, with nothing to match by hand.
  // Optional — the full form is also reachable on its own.
  enquiry_id?: string
  // Set when the link was generated from an EXISTING booking (Documents →
  // Overview → Update Form) instead of an enquiry — mutually exclusive with
  // enquiry_id. Review then updates that booking instead of creating a new one.
  target_booking_id?: string
  // Group
  reference_name: string
  email: string
  phone: string
  /** The answer to "how did you hear about us?", resolved to the canonical
   *  English label of the chosen `enquiry_sources` row — or the free line when
   *  the visitor picked "Other". Written to `bookings.referral_source`. */
  referral_source: string
  /** The `enquiry_sources` id behind that label, when it was a listed choice.
   *  Kept so a future `bookings.source_id` column can be backfilled exactly
   *  rather than by matching strings. Absent for "Other" and for a visitor who
   *  came from an enquiry (they were never asked twice). */
  referral_source_id?: string
  // Trip — country entry/exit (for visa/accommodation letter) + Bilene nights
  country_entry_date: string   // ISO date — arrival in Maputo / country entry
  country_exit_date: string    // ISO date — return / country exit
  nights_bilene: number
  arrival_time: string         // HH:MM — arrival flight time at Maputo
  departure_time: string       // HH:MM — return flight time
  // How they come / leave (2026-11-08b). Absent on older submissions. See utils/travelMode.ts.
  arrival_by?: 'flight' | 'car' | 'other'
  arrival_detail?: string     // flight number, or the guest's words for 'other'
  departure_by?: 'flight' | 'car' | 'other'
  departure_detail?: string
  taxi_arrival: boolean        // needs transfer to Bilene
  taxi_departure: boolean      // needs transfer back to airport
  // Transfer pickup/drop-off (only meaningful when the matching taxi flag is true).
  // Distinct from the flight date/time (e.g. late landing → next-day transfer).
  transfer_to_bilene_date: string   // ISO date — pickup date for the Maputo→Bilene transfer
  transfer_to_bilene_time: string   // HH:MM
  transfer_to_airport_date: string  // ISO date — desired drop-off date for the Bilene→airport transfer
  transfer_to_airport_time: string  // HH:MM
  // Logistics
  luggage_count: number
  boardbag_count: number
  double_beds: number
  single_beds: number
  has_travel_insurance?: boolean   // undefined = the visitor never answered
  // Crew
  travelers: FormTraveler[]
  // Emergency contact
  emergency_contact_name: string
  emergency_contact_phone: string
  emergency_contact_email: string
  emergency_contact_relation: string
  // Waiver
  waiver_accepted: boolean
  waiver_version: string
  /** Set when an anti-spam tripwire fired on a submission that nonetheless
   *  looked like a real person's work, so it was filed rather than dropped
   *  (utils/bookingFormSpam). A flag for gui to judge in Requests →
   *  Submissions, never a reason to have discarded anything. */
  spam_trap?: 'honeypot' | 'too_fast'
}

export interface FormSubmission {
  id: string
  submitted_at: string             // ISO timestamp
  status: FormSubmissionStatus
  language: Lang
  reference_name: string | null
  email: string | null
  num_travelers: number | null
  arrival_date: string | null      // ISO date (denormalized = country_entry_date)
  payload: BookingFormPayload
  reviewed_at: string | null
  created_booking_id: string | null
}

// Equipment
export type EquipmentCategory = 'kite' | 'board' | 'surfboard' | 'foilboard' | 'bar' | 'wing' | 'paddle'  // wing = sails only; paddle 2026-12-04 (a wing board)
export type EquipmentCondition = 'new' | 'good' | 'fair' | 'damaged' | 'retired'
export type RentalSlot = 'morning' | 'afternoon' | 'full_day'

export interface Equipment {
  id: string
  name: string
  category: EquipmentCategory
  brand: string | null
  size: string | null
  year: number | null
  condition: EquipmentCondition
  notes: string | null
  is_active: boolean
  // Purchase & resale — 2026-09-07, see migration 2026-09-07b. All nullable:
  // the whole existing fleet predates these fields.
  purchase_price: number | null
  purchase_date: string | null
  shipping_cost: number | null
  supplier: string | null
  purchase_comment: string | null
  purchase_expense_id: string | null  // set only via the "Créer/Mettre à jour la dépense" button
  sold_price: number | null
  sold_date: string | null
  sold_to: string | null
  sold_paid_date: string | null       // NULL = vendu mais pas encore payé
  sale_expense_id: string | null
}

export interface EquipmentRental {
  id: string
  equipment_id: string | null
  booking_id: string | null
  participant_id: string | null  // BookingParticipant.id
  date: string
  slot: RentalSlot
  price: number
  notes: string | null                    // internal — never reaches a share link
  agency_billing_line_id?: string | null  // 2026-08-16, foundations only — see AgencyBillingLine
  // 2026-10-18: a rental knows what it is. All optional — rows from before the
  // migration have none, and the screens fall back to the equipment category.
  rental_type?: RentalType | 'free' | null
  board_equipment_id?: string | null      // the board of a 'full' / 'wing' (the kite / wing is equipment_id)
  list_price?: number | null              // grid price frozen at entry; price < list_price = discount
  client_note?: string | null             // the only note a client can read
}

// Forecast PLAN (2026-10-10c) — the organising sandbox, NOT accounting. Nothing in
// accounting, payroll or the share pages that count hours reads these two tables;
// "Export to Daily" copies a row into `lessons` / `equipment_rentals` and stamps
// `exported_at`. No price and no pay rate lives here: both are frozen at export.
export interface PlannedLesson {
  id: string
  date: string
  start_time: string
  duration_hours: number
  type: LessonType
  instructor_id: string
  participant_ids: string[]      // BookingParticipant.id[] — never Client.id
  booking_id: string | null      // derived from the first participant
  client_id: string | null       // walk-in: an existing Client.id (no participant yet — the visit is created at export)
  notes: string | null
  exported_at: string | null
}

export interface PlannedRental {
  id: string
  date: string
  slot: RentalSlot
  rental_type: RentalType | 'free'
  equipment_id: string | null    // optional: null = "any available"
  participant_id: string | null  // BookingParticipant.id
  booking_id: string | null
  client_id: string | null       // walk-in: an existing Client.id
  notes: string | null
  exported_at: string | null
}

// Outlook INTENTIONS (2026-10-16) — long-term, per traveller, not accounting: no price,
// no pay rate. `prepaid_hours` is typed by hand, never derived from a package label
// (NULL = "not set"). "Done" hours are read from `lessons`, never stored here.
export type IntentKind = 'kite' | 'wing' | 'rental'
export interface LessonIntent {
  id: string
  booking_id: string
  participant_id: string
  kind: IntentKind
  instructor_id: string | null     // null = unassigned
  planned_hours: number | null     // lessons only
  prepaid_hours: number | null     // lessons only
  rental_type: RentalType | 'free' | null  // rentals only
  estimated_days: number | null    // rentals only
  window_start: string | null      // null = the booking's dates
  window_end: string | null
  notes: string | null
}

/** Tuning knobs for the Equipment page's "CA" tab — how much of a lesson's
 *  margin is estimated as the kite/board's contribution. Single row. */
export interface EquipmentPricingDefaults {
  id: string
  equipment_share: number   // of the lesson's margin, attributed to gear overall
  other_gear_share: number  // of that, reserved for untracked accessories
  kite_board_ratio: number  // kite weight vs board in what's left
  updated_at: string
}

// ─── Accounting ───────────────────────────────────────────────────────────────

// Season (mid-Sept → mid-March, one per year, variable dates)
export interface Season {
  id: string
  label: string        // e.g. "2025-2026"
  start_date: string   // ISO date
  end_date: string     // ISO date
}

export interface HouseRental {
  id: string
  accommodation_id: string
  start_date: string   // ISO date
  end_date: string     // ISO date
  total_cost: number   // EUR
  notes: string | null
}

// Base nightly rates per room (or full house)
// room_id = actual room id, or 'full_{accommodation_id}' for full-house rate
export interface RoomRate {
  id: string
  room_id: string
  price_per_night: number
  notes: string | null
}

// Snapshot of price at time of booking (allows overrides / promos)
export interface BookingRoomPrice {
  booking_id: string
  room_id: string
  price_per_night: number
  override_note: string | null
  agency_billing_line_id?: string | null  // 2026-08-16, foundations only — see AgencyBillingLine
  // 2026-09-28 — the guest paid the owner (Palmeiras) directly for this bungalow:
  // not owed to us, and we owe the owner nothing for it. Our commission is
  // settled by hand in Palmeiras → Reversals. Optional: undefined before migration.
  paid_to_owner?: boolean
}

// External accommodation (Palmeiras bungalows, other hotels)

// One stay in an accommodation we don't price ourselves (external_billing),
// charged as a lump sum for the whole stay. It points at `accommodations`: the
// same place the planning grid draws its rows from, so an accommodation is
// never described in two tables at once.
export interface ExternalAccommodationBooking {
  id: string
  booking_id: string
  accommodation_id: string
  check_in: string
  check_out: string
  total_cost: number            // what we pay the provider — never readable by anon
  total_sell_price: number      // what the guest pays; 0 = free / self-managed
  notes: string | null
}

// Client payments (deposit + balance payments, any method)
export type PaymentMethod = 'cash_eur' | 'cash_mzn' | 'transfer' | 'card_palmeiras'

export interface Payment {
  id: string
  booking_id: string
  date: string
  amount: number                // always in EUR
  method: PaymentMethod
  is_deposit: boolean
  is_verified: boolean
  is_discount: boolean
  notes: string | null
  /** Who actually holds the money: null/absent = the centre, otherwise the
   *  associate the guest paid directly. Absent until the 2026-10-11b migration. */
  received_by_associate_id?: string | null
  /** card_palmeiras only: what the Palmeiras terminal charged, in meticals —
   *  the figure their account knows (2026-11-08). `amount` stays the € credited
   *  to the guest. */
  amount_mzn?: number | null
  /** An OLD payment marked verified automatically (walk-ins, tab payments, the
   *  payment form ticked by default): set once by the 2026-12-15b migration,
   *  cleared by « OK » in Accounting → To check. Nothing else ever sets it — new
   *  payments start unverified instead. Absent before that migration. */
  needs_review?: boolean
  /** Discount only: the traveller it is for, shown on their card in the per-guest
   *  breakdown. null/absent = the whole booking. Absent before the 2026-12-15d migration. */
  participant_id?: string | null
}

/** What an extra line is filed under. `accommodation` means the quantity is
 *  NIGHTS: it counts in Nights sold and in accommodation revenue. */
export type BookingChargeCategory = 'accommodation' | 'food' | 'equipment' | 'other'

/** A hand-typed amount the guest owes on top of everything computed — the
 *  opposite of a discount (2026-10-18). Always paid by the guest directly, never
 *  by a partner agency. Line total = quantity × unit_price, in EUR. */
export interface BookingCharge {
  id: string
  booking_id: string
  date: string
  label: string
  category: BookingChargeCategory
  quantity: number
  unit_price: number            // EUR
  notes: string | null          // internal — not readable from a share link
  /** "For whom" (2026-11-15b): one traveller of the booking, or null = shared
   *  equally by everyone in the per-person split. Optional: rows read before the
   *  migration, and fixtures, simply don't have it. */
  participant_id?: string | null
}

// Instructor payroll — debt (advance on dinner, outing, etc.)
export interface InstructorDebt {
  id: string
  instructor_id: string
  date: string
  amount: number
  description: string
}

// Instructor payroll — payment from centre to instructor
export interface InstructorPayment {
  id: string
  instructor_id: string
  date: string
  amount: number
  method: PaymentMethod
  notes: string | null
}

// Override on a specific lesson rate (for accounting purposes)
export interface LessonRateOverride {
  id: string
  lesson_id: string
  rate: number
  note: string                  // required — must justify override
}

// Expense categories — 2 levels: parent_id NULL = top level, otherwise a child.
// `slug` is the stable key the code refers to (never a hardcoded UUID, never
// `name`, which is renameable). `archived` hides a category from new entries
// without losing the expenses already attached to it.
export interface ExpenseCategory {
  id: string
  parent_id: string | null
  slug: string
  name: string
  color: string | null
  sort_order: number
  archived: boolean
}

// Manual expenses — `category_id` is the category (the legacy free-text
// `category` column was dropped on 2026-10-19).
export interface Expense {
  id: string
  date: string
  category_id: string | null
  amount: number
  description: string
  /** null/absent = paid from the centre's cash; otherwise the associate who
   *  paid it out of pocket (the centre owes it back to them). */
  paid_by_associate_id?: string | null
}

// Associates (the two co-owners) — who took what out of the business
export interface Associate {
  id: string
  name: string
  sort_order: number
}

export type AssociateTransferDirection = 'to_associate' | 'to_centre'

// A transfer between the centre's cash and an associate. `amount` is always
// positive; `direction` carries the sign.
export interface AssociateTransfer {
  id: string
  associate_id: string
  date: string
  amount: number                // always in EUR
  direction: AssociateTransferDirection
  notes: string | null
}

// Palmeiras — monthly rent we pay them
export interface PalmeirasRent {
  id: string
  month: string                 // YYYY-MM
  amount: number
  notes: string | null
  amount_mzn?: number | null    // the rent is set in meticals; `amount` (€) is what counts
}

// Palmeiras — a dated payment between us, which brings the statement balance back
export interface PalmeirasSettlement {
  id: string
  date: string                  // YYYY-MM-DD
  direction: 'us_to_palmeiras' | 'palmeiras_to_us'
  amount: number                // € — the equivalent of amount_mzn at the rate of `date`
  /** What was paid, in meticals (2026-11-08): the Palmeiras account is in MZN. */
  amount_mzn?: number | null
  method: string | null
  notes: string | null
  /** The rent period this payment settles (month it starts, 15 → 15) — 2026-10-30e. */
  rent_month?: string | null
}

// Palmeiras — one line a settlement settles (2026-12-04c, « X réglé le Y »).
// line_ref: stay:<booking_id>:<room_id> · rent:<YYYY-MM> · adj:<YYYY-MM> · card:<payment_id> · entry:<entry_id>
export interface PalmeirasSettlementItem {
  id: string
  settlement_id: string
  line_ref: string
}

// Palmeiras — monthly % reversal they owe us on direct bookings.
// Since 2026-10-30 the commission is computed per stay; a row here is the
// month's actual figure (exchange-rate gaps) and the statement shows the difference.
export interface PalmeirasReversal {
  id: string
  month: string                 // YYYY-MM
  gross_amount: number          // total Palmeiras collected
  percent: number               // % owed to us
  net_amount: number            // calculated: gross × percent / 100
  notes: string | null
  /** The same figures in meticals (2026-11-08) — what the account counts; the
   *  € columns are their equivalent at the rate of the end of the month. */
  gross_amount_mzn?: number | null
  net_amount_mzn?: number | null
}

// Free expense or income line for a given month
export interface PalmeirasEntry {
  id: string
  month: string       // YYYY-MM — follows `date`
  type: 'expense' | 'income'
  description: string
  amount: number                // € — the equivalent of amount_mzn at the rate of `date`
  date?: string | null  // YYYY-MM-DD (2026-10-30d); older rows: the 1st of `month`
  /** What was agreed, in meticals (2026-11-08). */
  amount_mzn?: number | null
}

// PalmeirasSubLet — REMOVED (avril 2026)
// Bungalow sub-lets now tracked via accommodations (type='bungalow', cost_per_night)
// and booking_rooms / booking_room_prices. Margin auto-calculated.

// Email logs — transactional emails sent to clients
export type EmailLogType   = 'booking_confirmation' | 'visa_letter' | 'travel_guide' | 'welcome_guide' | 'client_account' | 'update_form'
export type EmailLogStatus = 'pending' | 'sent' | 'delivered' | 'opened' | 'failed'

export interface EmailLog {
  id: string
  booking_id: string
  type: EmailLogType
  status: EmailLogStatus
  recipient_email: string
  sent_at: string | null
  error: string | null
  created_at: string
}

// NOTE: TravelGuideSection lives in client/src/data/travelGuide.ts (the source used app-wide).

// Document templates — editable guide sections stored in DB (document_templates)
export type DocumentTemplateType = 'travel_guide' | 'welcome_guide'

export interface DocumentTemplateRow {
  id: string                          // section id ('tg1'…, 'wg1'…)
  doc_type: DocumentTemplateType
  sort_order: number
  is_active: boolean
  title: { fr: string; en: string; es: string }
  content: { fr: string; en: string; es: string }
  updated_at?: string
}

// Enquiry sources — the "how did you hear about us?" choices on the public form,
// edited in Options → Sources. Trilingual because the form is; kept in the
// database so a new one costs gui a click, not a deployment.
// Retired sources are deactivated, never deleted: past enquiries point at them
// and the end-of-season attribution stats would lose their rows.
export interface EnquirySource {
  id: string
  label: { fr: string; en: string; es: string }
  sort_order: number
  is_active: boolean
  created_at?: string
}

// An enquiry: someone who wrote in but has not booked. Touches neither the
// planning nor the accounts — see .claude/docs/ENQUIRIES.md.
export type EnquiryStatus = 'new' | 'talking' | 'waiting' | 'won' | 'lost'
export type EnquiryChannel = 'form' | 'manual'

export interface Enquiry {
  id: string
  created_at: string
  channel: EnquiryChannel        // how the record entered the app
  name: string                   // the only required field
  email: string | null
  phone: string | null
  language: string
  message: string | null         // what they wrote, verbatim
  source_id: string | null       // "how did you hear about us?"
  source_other: string | null
  // Qualification — all nullable: an unqualified enquiry is a normal state
  party_size: number | null
  arrival_month: string | null   // 'YYYY-MM'; follows arrival_date when that is known
  wants_lessons: boolean
  wants_rental: boolean
  wants_accommodation: boolean
  budget_eur: number | null      // whole party
  status: EnquiryStatus
  lost_reason: string | null
  last_contact_at: string        // drives the "silence" column
  client_id: string | null
  booking_id: string | null
  form_submission_id: string | null
  crm_synced_at: string | null
  crm_error: string | null
  // Prospects on the planning (2026-12-25) — see utils/prospects.ts. Optional:
  // absent on a base without that migration.
  arrival_date?: string | null
  departure_date?: string | null
  dates_approx?: boolean
  rooms_needed?: number | null         // null = worked out from party_size
  planned_rooms?: string[]             // room ids gui has in mind; blocks nothing
  is_serious?: boolean
  count_in_forecast?: boolean | null   // null = all but large groups
}

export interface EnquiryNote {
  id: string
  enquiry_id: string
  created_at: string
  body: string
}

// What gui writes about a PERSON, as opposed to EnquiryNote which is about a
// conversation in progress. Not tied to a booking on purpose: a note belongs to
// someone and must still be there next season. Both are read as one stream in
// the client dossier (utils/dossier.ts) — see 2026-09-03_client_notes.sql.
export interface ClientNote {
  id: string
  client_id: string
  created_at: string
  body: string
}

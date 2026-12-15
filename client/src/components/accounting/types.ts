import type {
  Accommodation, Booking, BookingParticipant, Client, Room, RoomRate, BookingRoom, BookingRoomPrice,
  ExternalAccommodationBooking,
  HouseRental, Lesson, Instructor, Equipment, EquipmentRental, TaxiTrip, TaxiManagerPayment, Season, PriceItem, PriceTier,
  Payment, BookingCharge, InstructorDebt, InstructorPayment, LessonRateOverride,
  Expense, ExpenseCategory, PalmeirasRent, PalmeirasReversal, PalmeirasEntry,
  DiningEvent, ActivityBooking, ActivityPayment,
  Agency, AgencyRateItem, AgencyBillingLine, AgencyInvoice,
  PartnerHotelStay, Associate, AssociateTransfer,
} from '../../types/database'
import type { NewActivityBooking } from '../../utils/billedActivities'

import type { EurMznRatePoint } from '../../utils/exchangeRates'

export interface SharedAccountingData {
  accommodations:            Accommodation[]
  bookingParticipants:       BookingParticipant[]
  houseRentals:              HouseRental[]
  bookings:                  Booking[]
  clients:                   Client[]
  rooms:                     Room[]
  bookingRooms:              BookingRoom[]
  bookingRoomPrices:         BookingRoomPrice[]
  roomRates:                 RoomRate[]   // base rates, incl. `full_{accId}` full-house price
  externalAccommodationBkgs: ExternalAccommodationBooking[]  // name resolved via `accommodations`
  diningEvents:              DiningEvent[]
  lessons:                   Lesson[]
  instructors:               Instructor[]
  priceItems:                PriceItem[]  // client-facing rates; lesson rows keyed by lesson_type
  priceTiers:                PriceTier[]  // volume discount steps on top of lesson_private/lesson_group
  equipment:                 Equipment[]
  equipmentRentals:          EquipmentRental[]
  taxiTrips:                 TaxiTrip[]
  taxiManagerPayments:       TaxiManagerPayment[]
  eurMznRate:                number    // latest EUR/MZN rate (taxi_pricing_defaults)
  eurMznRates:               EurMznRatePoint[]  // the rates over time: a conversion takes the rate of its date
  seasons:                   Season[]
  payments:                  Payment[]
  bookingCharges:            BookingCharge[]      // hand-typed extras, owed by the guest (2026-10-18)
  instructorDebts:          InstructorDebt[]
  instructorPayments:        InstructorPayment[]
  lessonRateOverrides:       LessonRateOverride[]
  expenses:                  Expense[]
  expenseCategories:         ExpenseCategory[]
  palmeirasRents:            PalmeirasRent[]
  palmeirasReversals:        PalmeirasReversal[]
  palmeirasEntries:          PalmeirasEntry[]
  activityBookings:          ActivityBooking[]
  activityPayments:          ActivityPayment[]
  agencies:                  Agency[]
  agencyRateItems:           AgencyRateItem[]   // per-agency catalogue, priced at line creation
  agencyBillingLines:        AgencyBillingLine[]  // what a partner agency owes us, not the client
  agencyInvoices:            AgencyInvoice[]      // the documents themselves — number, agency ref, invoiced/paid stamps
  partnerHotelStays:         PartnerHotelStay[]   // Maputo stop-overs; only our commission counts (MZN → EUR)
  associates:                Associate[]          // the co-owners; empty until the 2026-10-11b migration
  associateTransfers:        AssociateTransfer[]  // centre cash ↔ associate
}

export interface AccountingHandlers {
  upsertBookingRoomPrice:  (p: BookingRoomPrice)   => void
  deleteBookingRoomPrice:  (bookingId: string, roomId: string) => void
  updateRental:            (r: EquipmentRental)    => void
  /** New rentals, one insert (the day-by-day grid writes a range in one go) */
  addRentals:              (rs: EquipmentRental[]) => void
  /** New lesson, then its gear per rider (same save as the Planning's) */
  addLesson:               (l: Lesson)             => void
  /** Several extras in one insert (a range picked in the day-by-day grid) */
  addBookingCharges:       (cs: BookingCharge[])   => void
  addPayment:              (p: Payment)            => void
  updatePayment:           (p: Payment)            => void
  deletePayment:           (id: string)            => void
  setPaymentChecked:       (id: string, fields: { is_verified?: boolean; needs_review?: boolean }) => void
  confirmToCheck:          (key: string, fingerprint: string | null, note: string | null) => void
  unconfirmToCheck:        (key: string)           => void
  addBookingCharge:        (c: BookingCharge)      => void
  updateBookingCharge:     (c: BookingCharge)      => void
  deleteBookingCharge:     (id: string)            => void
  addInstructorDebt:       (d: InstructorDebt)     => void
  deleteInstructorDebt:    (id: string)            => void
  addInstructorPayment:    (p: InstructorPayment)  => void
  deleteInstructorPayment: (id: string)            => void
  /** Client price €/h billed for one lesson; null → back to the price list */
  setLessonPrice:          (lesson_id: string, price_per_hour: number | null) => void
  /** Whole lesson, from the full edit form (same save as the Planning's) */
  updateLesson:            (l: Lesson)             => void
  /** Instructor payout exception on one lesson (Instructors tab only) */
  setLessonOverride:       (o: LessonRateOverride) => void
  removeLessonOverride:    (lesson_id: string)     => void
  addExpense:              (e: Expense)            => void
  /** House rental period (`house_rentals`) — also opens the house for bookings */
  addHouseRental:          (r: HouseRental)        => void
  updateHouseRental:       (r: HouseRental)        => void
  deleteHouseRental:       (id: string)            => void
  updateExpense:           (e: Expense)            => void
  deleteExpense:           (id: string)            => void
  addAssociateTransfer:    (t: AssociateTransfer)  => void
  deleteAssociateTransfer: (id: string)            => void
  /** An activity billed from a booking's bill, filed under the in-house provider */
  addInHouseActivity:      (a: Omit<NewActivityBooking, 'provider_id'>) => void
  updateActivityBooking:   (a: ActivityBooking)    => void
  deleteActivityBooking:   (id: string)            => void
  addExpenseCategory:      (c: ExpenseCategory)    => void
  updateExpenseCategory:   (c: ExpenseCategory)    => void
  deleteExpenseCategory:   (id: string)            => void
  addPalmeirasRent:        (r: PalmeirasRent)      => void
  updatePalmeirasRent:     (r: PalmeirasRent)      => void
  addPalmeirasReversal:    (r: PalmeirasReversal)  => void
  updatePalmeirasReversal: (r: PalmeirasReversal)  => void
  addPalmeirasEntry:       (e: PalmeirasEntry)     => void
  deletePalmeirasEntry:    (id: string)            => void
  /** Partner-agency invoice lines (Phase 3). `price`/`unit_hours` are frozen by
   *  the caller at creation, like every other snapshot in the app. */
  addAgencyBillingLine:    (l: AgencyBillingLine)  => void
  updateAgencyBillingLine: (l: AgencyBillingLine)  => void
  deleteAgencyBillingLine: (id: string)            => void
  /** Create the invoice AND attach its lines — one handler, in that order.
   *
   *  ⚠️ Two separate calls RACED and failed in production on the first try
   *  (2026-08-19): `persist` is fire-and-forget, so the line UPDATE reached
   *  Postgres before the invoice INSERT and the foreign key rejected it (23503),
   *  leaving an invoice with no lines and three blocking alerts. Sequenced here
   *  so the lines are only touched once the invoice really exists. */
  createAgencyInvoice:     (i: AgencyInvoice, lineIds: string[]) => void
  updateAgencyInvoice:     (i: AgencyInvoice)      => void
  deleteAgencyInvoice:     (id: string)            => void
  /** Attach/detach one service row to an invoice line. `lineId === null` gives it
   *  back to the client. The room variant is keyed by (booking, room) because
   *  booking_room_prices has no id of its own. */
  setLessonAgencyLine:     (lesson_id: string, lineId: string | null) => void
  setRentalAgencyLine:     (rental_id: string, lineId: string | null) => void
  setTaxiAgencyLine:       (trip_id: string,   lineId: string | null) => void
  setRoomAgencyLine:       (booking_id: string, room_id: string, lineId: string | null) => void
}

# Data Model Reference
> Source of truth : `client/src/types/database.ts` + `supabase/schema.sql`
> Room labels : "Maison X" → "H-X", "Chambre 1" → "F" (Front), "Chambre 2" → "B" (Back)

---

## Union Types / Enums

| Type | Valeurs |
|------|---------|
| `AccommodationType` | `'house' \| 'bungalow' \| 'other'` |
| `BookingStatus` | `'confirmed' \| 'provisional' \| 'cancelled'` |
| `KiteLevel` | `'beg-total' \| 'beg-bodydrag' \| 'beg-waterstart' \| 'intermediate' \| 'advanced'` |
| `LessonType` | `'private' \| 'group' \| 'supervision'` |
| `DaySlot` | `'morning' \| 'afternoon' \| 'evening'` |
| `PriceCategory` | `'lesson' \| 'activity' \| 'rental' \| 'taxi'` |
||`TaxiTripType` | `'aero-to-center' \| 'center-to-aero' \| 'center-to-town' \| 'town-to-center' \| 'other'` — labels: `client/src/data/taxiTripTypes.ts` (single source); the DB enum still holds the retired `aero-to-spot` / `spot-to-aero` (unused, removed from the app 2026-10-25) |
| `TaxiTripStatus` | `'confirmed' \| 'needs_details' \| 'done'` |
| `SharedLinkType` | `'forecast' \| 'taxi' \| 'client' \| 'driver' \| 'activity_provider' \| 'booking_form'` |
| `EquipmentCategory` | `'kite' \| 'board' \| 'surfboard' \| 'foilboard' \| 'bar' \| 'wing' \| 'paddle'` — `wing` = **ailes seulement** (emplacement kite d'un cours) ; la planche de wing est `foilboard` ou `paddle` (2026-12-04) |
| `EquipmentCondition` | `'new' \| 'good' \| 'fair' \| 'damaged' \| 'retired'` |
| `RentalSlot` | `'morning' \| 'afternoon' \| 'full_day'` |
| `PaymentMethod` | `'cash_eur' \| 'cash_mzn' \| 'transfer' \| 'card_palmeiras'` |
| `ConsumptionType` | `'lesson' \| 'rental' \| 'activity' \| 'center_access'` |
| `EventType` | `'count' \| 'menu'` |
| `ExternalAccommodationProvider` | `'palmeiras' \| 'other'` |
| `ActivityProviderType` | `'activity' \| 'safari'` |
| `ActivityPaymentFlow` | `'we_pay_provider' \| 'provider_pays_us'` |
| `ActivityPaymentDirection` | `'to_provider' \| 'from_provider'` |
| `EmailLogType` | `'booking_confirmation' \| 'visa_letter' \| 'travel_guide' \| 'welcome_guide'` |
| `EmailLogStatus` | `'pending' \| 'sent' \| 'delivered' \| 'opened' \| 'failed'` |
| `ActionPriority` | `'urgent' \| 'week' \| 'monitor'` |
| `Lang` | `'fr' \| 'en' \| 'es'` |
| `FormSubmissionStatus` | `'pending' \| 'approved' \| 'rejected'` |

---

## Core Tables

### `accommodations` → `Accommodation`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| name | string | e.g. "Maison 1", "Bungalow A" |
| type | AccommodationType | |
| total_rooms | number | |
| is_active | boolean | |
| external_billing | boolean | pas de prix à la nuit, montant sur `external_accommodation_bookings` (San Martinho, Own accommodation) |
| hide_empty_rooms | boolean | planning : seuls les emplacements occupés + 1 libre |
| guest_arranged | boolean | **2026-11-22** — « Own accommodation » : le client loge par ses propres moyens. Hors « Nights sold » (compteur à part `guestArrangedNights`), confirmation « Logement personnel · Organisé par vos soins », wizard sans champs coût/prix. ≠ San Martinho (vrai lieu, « Géré par San Martinho ») |

### `rooms` → `Room`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| accommodation_id | string (FK) | |
| name | string | "Chambre 1" → F, "Chambre 2" → B |
| capacity | number | personnes |

### `clients` → `Client`
| Field | Type |
|-------|------|
| id | string (UUID) |
| first_name | string |
| last_name | string |
| email | string \| null |
| phone | string \| null |
| ~~notes~~ | string \| null — ⚠️ **vidée par la migration 2026-09-03**, les notes vivent dans `client_notes`. Colonne conservée, plus rien ne l'écrit |
| relationship_flag | `'avoid' \| 'favorite' \| null` *(2026-09-11)* — la « black list » de gui : client à éviter / à retenir. Badge dans ClientsPage (liste, filtre, éditeur), avertissement dans le picker client de BookingsPage et dans `create_booking`/`create_booking_from_enquiry` (MCP). Le pourquoi va dans `client_notes`, pas ici — deux états seulement, pas un système de tags |
| nationality | string \| null |
| passport_number | string \| null |
| birth_date | string \| null (ISO date) |
| kite_level | `KiteLevel \| null` |
| import_id | string \| null (Google Forms dedup key) |
| emergency_contact_name | string \| null |
| emergency_contact_phone | string \| null |
| emergency_contact_email | string \| null |
| emergency_contact_relation | string \| null |
| custom_lesson_rate | number \| null *(2026-09-25, walk-ins)* — « tarif perso » €/h proposé à la place du tarif officiel à la création d'un walk-in. NULL = tarif officiel. Pas de GRANT anon |
| waiver_signed_at | string \| null (ISO ts) *(2026-09-25, walk-ins)* — décharge signée **une fois sur le client** (un habitué ne la resigne pas à chaque venue). Distincte de `bookings.waiver_accepted_at` (formulaire public). Pas de GRANT anon |

### `client_notes` → `ClientNote` *(2026-09-03, migration en attente)*
| Field | Type |
|-------|------|
| id | string (UUID) |
| client_id | string (FK → clients, ON DELETE CASCADE) |
| created_at | string (ISO ts) |
| body | string |
> **Ce qu'on écrit sur QUELQU'UN**, par opposition à `enquiry_notes` (une conversation en
> cours). Admin-only (`REVOKE ALL FROM anon`). **Pas de `booking_id`** : une note appartient à
> la personne, la rattacher à un séjour la ferait disparaître la saison suivante. Pas d'auteur
> (deux comptes admin), pas de suppression douce.
> ⚠️ `enquiry_notes` **n'est pas migrée dedans** — rien n'est copié, donc rien ne diverge ; les
> deux se **lisent** comme un seul fil dans `utils/dossier.ts`. Le code tourne sans la table
> (`42P01` détecté → bandeau « migration pending », champ désactivé, reste de la frise juste).

### `booking_participants` → `BookingParticipant`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| booking_id | string (FK → bookings) | |
| first_name | string | |
| last_name | string \| null | |
| passport_number | string \| null | Requis pour lettre visa |
| client_id | string \| null | Lien optionnel vers Client existant |
| kite_level | `KiteLevel \| null` | |
| does_kite | boolean | **Source de vérité** activité kite |
| brings_own_gear | boolean | Propre matos → facturé **center access** |
| needs_storage | boolean | Stockage matos |
| wants_kite_lessons | boolean | |
| wants_kite_rental | boolean | |
| wants_wing_lessons | boolean | Wing lessons (badge LW) |
| notes | string \| null | |
| created_at | string (ISO timestamp) | |
> Remplace l'ancienne table `participants` (supprimée). Modèle unifié visa + activité kite **par voyageur** (flags ajoutés 2026-06-28). Les 6 flags sont la **source de vérité** ; les `bookings.num_*` en sont un cache dérivé (`deriveActivityCounts()` dans `utils/bookingActivity.ts`).

### `bookings` → `Booking`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| booking_number | number | Séquentiel, affiché #001 |
| client_id | string (FK → clients) | |
| check_in | string (ISO date) | |
| check_out | string (ISO date) | |
| visa_entry_date | string \| null | Entrée Mozambique (lettre visa) |
| visa_exit_date | string \| null | Sortie Mozambique (lettre visa) |
| status | BookingStatus | |
| notes | string \| null | |
| num_lessons | number | **Cache** = count(participants.wants_kite_lessons) |
| num_equipment_rentals | number | **Cache** = count(participants.wants_kite_rental) |
| num_wing_lessons | number | **Cache** = count(participants.wants_wing_lessons) |
| num_center_access | number | **Cache** = count(participants.brings_own_gear) |
| center_access_rate | number (EUR) | €/jour par personne own-gear/center access (défaut base 7 ; à la création = `price_items.center_access`) |
| arrival_time | string \| null (HH:MM) | |
| departure_time | string \| null (HH:MM) | |
| arrival_by / departure_by | `'flight' \| 'car' \| 'other'` \| null (optionnel en TS) | Comment le client arrive / repart (2026-11-08b). NULL = pas demandé (résas d'avant). CHECK en base |
| arrival_detail / departure_detail | string \| null (optionnel en TS) | **N° de vol** si `flight`, les mots du client si `other`, NULL si `car`. ⚠️ Ne jamais lire la paire à la main : `utils/travelMode.ts` (`travelLabel`, `tripTravel`, `travelToStore`) + `components/common/TravelBadge.tsx`. GRANT anon (page chauffeur) |
| luggage_count | number | |
| boardbag_count | number | |
| taxi_arrival | boolean | |
| taxi_departure | boolean | |
| couples_count | number | |
| children_count | number | |
| ~~amount_paid~~ | — | **supprimée 2026-10-19d** (cache périmé) — l'argent vient de `payments` |
| import_id | string \| null | Google Forms / `form_submission.id` dedup |
| client? | Client | Join optionnel |
| emergency_contact_* | string \| null | |
| has_travel_insurance | boolean | Assurance voyage (depuis form public) |
| waiver_accepted_at | string \| null (ISO ts) | Acceptation décharge (form public) |
| waiver_version | string \| null | Version du texte waiver acceptée |
| referral_source | string \| null | "How did you hear about us" — le **libellé**, ou la ligne libre |
| source_id | string \| null | La ligne `enquiry_sources` derrière ce libellé (2026-09-03). NULL = jamais demandé, ou « Autre ». Écrit par un **UPDATE séparé** → le code marche sans la migration |
| linked_booking_id | string \| null | *(2026-09-17)* Auto-référence vers une autre résa de la **même famille**, arrivée/repartie en plusieurs vagues (sous-groupe avec ses propres chambres/dates/solde). Topologie en étoile : chaque résa "rejointe" pointe vers la principale, jamais l'inverse. NULL = pas de lien. Badge 🔗 calculé par `utils/linkedBooking.ts` (`getLinkedBookings`/`linkedBookingBadge`), affiché dans BookingsPage (liste + wizard), les alertes Home (`pendingActions.bookingLabel`) et `ClientTimeline` (`dossier.ts`). **Pas de GRANT anon** — invisible aux pages partagées, même règle que `relationship_flag`. |
| kind | `'stay' \| 'day_visitor'` | *(2026-09-25)* `day_visitor` = une **venue walk-in** (cours/location seulement, sans chambre), créée depuis le Daily. `check_out = check_in + 1` (contrainte `check_dates`) mais présente **le seul jour de check_in** — passer par `utils/dayVisitor.ts` (`isOnSiteOn`, `stayBookings`). Exclue de la grille hébergement, Now, alertes de séjour, Documents, complétude, attribution ; comptée en compta et paie moniteur. Absente (base non migrée) = séjour. Pas de GRANT anon. Voir `WALK_INS.md` |
> Participants dans `booking_participants` (requête séparée via `useBookingParticipants()`).
> `has_travel_insurance`/`waiver_*`/`referral_source` ajoutés mai 2026 pour le formulaire public (voir § form_submissions).

**Projection minimale `BookingRef`** (utilisée par taxi/activity pickers) :
`id, booking_number, check_in, check_out, luggage_count, boardbag_count, client?{first_name, last_name}`

### `booking_rooms` → `BookingRoom`
| Field | Type |
|-------|------|
| booking_id | string (FK) |
| room_id | string (FK) |
> Junction many-to-many.

### `booking_room_prices` → `BookingRoomPrice`
| Field | Type | Notes |
|-------|------|-------|
| booking_id | string (FK) | |
| room_id | string (FK) | |
| price_per_night | number (EUR) | Figé au moment du booking |
| override_note | string \| null | |

### `room_rates` → `RoomRate`
| Field | Type |
|-------|------|
| id | string (UUID) |
| room_id | string (FK ou `'full_{accommodation_id}'` pour tarif maison entière) |
| price_per_night | number (EUR) |
| notes | string \| null |

---

## Planning / Leçons

### `instructors` → `Instructor`
| Field | Type |
|-------|------|
| id | string (UUID) |
| first_name | string |
| last_name | string |
| email | string \| null |
| phone | string \| null |
| specialties | string[] |
| rate_private | number (EUR/h) |
| rate_group | number (EUR/h) |
| rate_supervision | number (EUR/h) |
| notes | string \| null |

> ⚠️ **Modèle cours groupe (dual rate)** : côté client, `rate_group` = prix **par personne** par heure → revenu = rate × durée × `participant_ids.length` (`computeLessonsRevenue` multiplie). Côté instructeur, forfait fixe : rate × durée, **quel que soit** le nombre d'élèves (`computeInstructorEarned` ne multiplie PAS). La marge du centre sur les groupes vient de là.

### `lessons` → `Lesson`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| booking_id | string (FK) | |
| instructor_id | string (FK) | |
| participant_ids | string[] | booking_participants.id[] — 1 pour private/supervision, N pour group |
| date | string (ISO date) | |
| start_time | string (HH:MM) | |
| duration_hours | number | |
| type | LessonType | |
| price_per_hour | number \| null | 2026-07-29. Prix **client** €/h figé à la création depuis `price_items`, éditable leçon par leçon. `NULL` → repli sur le tarif courant. |
| discipline | 'kite' / 'wing' / 'wing_discovery' | 2026-10-14, défaut `kite` (tout l'existant). Choisit le poste de prix : `lesson_wing_[discovery_]private/group`. **Le kitefoil n'est pas une discipline** (tarif kite). Pas de paliers dégressifs en wing, ses heures ne comptent pas dans les paliers kite. Supervision l'ignore. Paie moniteur inchangée (taux horaire). Changer la discipline à l'édition re-fige le prix client. |
| instructor_rate | number \| null | 2026-07-30. **Paie** moniteur €/h figée à la création depuis `instructors.rate_*` — l'autre barème. Sans elle, augmenter un tarif augmentait ce qu'on devait pour le passé. `NULL` → repli sur le tarif courant ; un `lesson_rate_overrides` sur cette leçon reste prioritaire (décision explicite). |
| notes | string \| null | |
| kite_id | string \| null (FK → equipment) | |
| board_id | string \| null (FK → equipment) | |

### `day_activities` → `DayActivity`
| Field | Type |
|-------|------|
| id | string (UUID) |
| date | string (ISO date) |
| slot | DaySlot |
| name | string |
| notes | string \| null |

### `dining_events` → `DiningEvent`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| name | string | |
| date | string (ISO date) | |
| time | string (HH:MM) | |
| type | EventType | `'count'` = effectif seulement, `'menu'` = menu complet |
| price_per_person | number | |
| notes | string | |
| attendees | EventAttendee[] | Dénormalisé JSONB |

### `event_attendees` → `EventAttendee`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| person_id | string | |
| person_type | `'instructor' \| 'participant' \| 'extra'` | |
| person_name | string | |
| room_label | string | e.g. "H-1/F" |
| is_attending | boolean | |
| price_override? | number | Surcharge individuelle |
| paid? | boolean | **`extra` uniquement** (2026-07-30). Le repas d'un participant part sur sa résa, celui d'un moniteur est déduit de sa paie ; un extra n'a ni l'un ni l'autre, donc c'est le seul endroit où l'on sait s'il a réglé. Champ JSON → **aucune migration**. Absent = non payé. |
| starter | string | Menu item (always present) |
| main | string | Menu item (always present) |
| side | string | Menu item (always present) |
| dessert | string | Menu item (always present) |
> Les champs menu (starter/main/side/dessert) sont toujours présents (strings vides si non utilisés), pas conditionnels à type='menu'.

---

## Équipement

### `equipment` → `Equipment`
| Field | Type |
|-------|------|
| id | string (UUID) |
| name | string |
| category | EquipmentCategory |
| brand | string \| null |
| size | string \| null |
| year | number \| null |
| condition | EquipmentCondition |
| notes | string \| null |
| is_active | boolean |

### `equipment_rentals` → `EquipmentRental`
| Field | Type |
|-------|------|
| id | string (UUID) |
| equipment_id | string \| null (FK) |
| booking_id | string \| null (FK) |
| participant_id | string \| null (FK → booking_participants) |
| date | string (ISO date) |
| slot | RentalSlot |
| price | number (EUR) |
| notes | string \| null | note **interne** (jamais lisible par anon) |
| rental_type | `RentalType \| 'free' \| null` | ce qui est loué (**full = kite + bar + board**, mot interne ; le client lit « Kite + bar + board » ; **wing = aile + planche**, 2026-12-03, le client lit « Wing + board »). NULL = ligne d'avant 2026-10-18 → `rentalKind()` retombe sur la catégorie du matériel |
| board_equipment_id | string \| null (FK) | la planche d'un Full ou d'un Wing (le kite / l'aile reste dans `equipment_id`). Tout le détail matériel est facultatif |
| list_price | number \| null | prix de grille **figé** à la saisie ; `price < list_price` = remise (barré sur les écrans) |
| client_note | string \| null | seule note lisible par le client (GRANT anon) |

> Tarif : `rentalBillable(type, slot)` → `rental_<type>` (demi-journée) ou `rental_<type>_day` si `slot = full_day`. Libellés : `rentalLabel(kind, 'staff' \| 'client')` dans `components/planning/rentalTypes.ts` — le seul endroit où un écran nomme une location.

---

## Taxi

### `taxi_drivers` → `TaxiDriver`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| name | string | |
| phone | string \| null | |
| email | string \| null | |
| vehicle | string \| null | |
| notes | string \| null | |
| margin_percent | number | |
| default_price_eur | number | Tarif EUR client par défaut quand ce chauffeur est assigné |
| default_driver_mzn | number | Paiement chauffeur MZN par défaut |
| default_manager_mzn | number | Commission manager MZN par défaut |

### `taxi_trips` → `TaxiTrip`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| date | string (ISO date) | |
| start_time | string (HH:MM) | |
| type | TaxiTripType | |
| status | TaxiTripStatus | |
| taxi_driver_id | string \| null | |
| booking_id | string \| null | null = trip standalone (sans booking) |
| nb_persons | number | |
| nb_luggage | number | |
| nb_boardbags | number | |
| notes | string \| null | |
| price_eur | number | Fixed EUR price charged to client (e.g. 120€) |
| price_driver_mzn | number | What driver gets (MZN) |
| margin_manager_mzn | number | Manager commission (MZN) |
> Trips sans `booking_id` : revenue compté dans compta via `computeStandaloneTaxiRevenue()`.
> **Modèle (refactor mai 2026)** : client paie en EUR (prix fixe par trajet), driver + manager payés en MZN. **Pas de taux par trajet** — taux UNIQUE GLOBAL `taxi_pricing_defaults.eur_mzn_rate` (colonne `exchange_rate` supprimée). Marge centre = `computeTaxiMarginEur(trip, rate)`.
> **Pré-assignation** : choisir un chauffeur dans le wizard booking applique ses `default_*` aux trajets auto-créés (statut `confirmed`). `useTaxiTrips()` fait un mapping direct (plus de `normalizeTrip`/`schemaOutdated`).

### `taxi_pricing_defaults` → `TaxiPricingDefaults`
| Field | Type | Default |
|-------|------|---------|
| id | string (UUID) | |
| default_price_eur | number | 120 |
| default_driver_mzn | number | 6000 |
| default_manager_mzn | number | 1000 |
| eur_mzn_rate | number | 65 |
| updated_at | string (ISO timestamp) | |
> Singleton. Pré-remplit les nouveaux trips. Modifiable dans Management → Pricing.

### `taxi_manager_payments` → `TaxiManagerPayment`
| Field | Type |
|-------|------|
| id | string (UUID) |
| date | string (ISO date) |
| amount_mzn | number |
| notes | string \| null |

---

## Activities & Safaris

### `activity_providers` → `ActivityProvider`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| name | string | |
| type | ActivityProviderType | `'activity'` ou `'safari'` |
| phone | string \| null | |
| email | string \| null | |
| website | string \| null | |
| notes | string \| null | |
| is_active | boolean | |
| show_prices | boolean | Si true → onglet Accounting visible sur page publique |
| created_at | string | |

### `activity_bookings` → `ActivityBooking`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| provider_id | string (FK) | |
| booking_id | string \| null (FK → bookings) | Lien optionnel |
| date | string (ISO date) | |
| end_date | string \| null (optionnel en TS) | Dernier jour d'une activité de plusieurs jours (safari). NULL = un jour. Migration `2026-10-08_activity_end_date.sql`. Le form ne nomme la colonne que si remplie/déjà stockée |
| label | string | e.g. "Whale shark tour" |
| nb_persons | number | |
| participant_ids | string[] | booking_participants.id[] |
| price_client | number (EUR) | Ce que paie le client au centre |
| price_provider | number (EUR) | Ce que paie/reçoit le prestataire |
| payment_flow | ActivityPaymentFlow | |
| day_activity_id | string \| null (optionnel en TS, FK → day_activities, ON DELETE SET NULL) | Carte du Daily d'où la ligne a été facturée (« Bill to guests »). NULL = saisie ailleurs (Activities, compta). Le ✏️ de la carte relit ces lignes et les réécrit résa par résa (`utils/billedActivities.ts` → `planBilledActivityChanges`). Migration `2026-11-19_activity_day_link.sql` (rattrapage date + nom, 6/6 en PROD) |
| notes | string \| null | |
| created_at | string | |

**Modèle financier :**
- `we_pay_provider` : client paie le centre (price_client), centre paie prestataire (price_provider). Marge centre = price_client − price_provider.
- `provider_pays_us` : client paie le prestataire directement, prestataire nous reverse price_provider.

### `activity_payments` → `ActivityPayment`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| provider_id | string (FK) | |
| date | string (ISO date) | |
| amount | number (EUR) | |
| direction | ActivityPaymentDirection | `'to_provider'` = on les paie, `'from_provider'` = ils nous paient |
| notes | string \| null | |
| created_at | string | |

### Partner hotels (Maputo, 2026-10-07) — `partner_hotels` / `partner_hotel_stays` / `partner_hotel_payments`

Escale à Maputo avant/après le safari (Hotel CasaMoz). **Montants en MZN.** Un onglet par hôtel
actif dans /activities (`components/activities/PartnerHotelTab.tsx`), lien public
`partner_hotel` (`PartnerHotelSharePage`, `params.hotel_id`). Migration `2026-10-07b_partner_hotels.sql`.

- `partner_hotels` : name, `default_room_rate_mzn` (3500), `commission_pct` (10), is_active, notes (interne).
- `partner_hotel_stays` : **une ligne par nuit/séjour** (avant ET après le safari = 2 lignes, même `booking_id`
  nullable). **`group_id`** (2026-10-08b) relie les nuits d'une même RÉSERVATION (arrivée, absence,
  retour) : l'admin saisit/modifie la résa en une fois (`ReservationForm` : champs communs écrits
  sur chaque ligne, dates/transfert/bags/confirmé par nuit ; dates pré-remplies depuis le safari du
  booking via `nightsAroundSafari`), l'affichage groupe par `stayGroupKey` = `group_id ?? id`
  (`groupStays`, absences calculées). UUID dédié accordé à anon, car `booking_id` reste fermé. `display_name` = ce que lit l'hôtel (pré-rempli du nom du booking, modifiable).
  nb_persons/couples_count/children_count (pré-remplis de la résa), `rooms` JSONB
  `[{label, rate_mzn}]` (prix / chambre / nuit), `commission_pct` **figé** à la création,
  airport_transfer + transfer_time = PICK-UP le jour d’arrivée, departure_transfer + departure_transfer_time = DROP-OFF le jour du départ (2026-10-08c ; transferts faits par l’hôtel), big_bags (pré-rempli de
  `boardbag_count`), hotel_confirmed, guests_paid, `paid_by` (`guest_to_hotel` | `guest_to_us`),
  notes (vues par l'hôtel), internal_notes (jamais).
- `partner_hotel_payments` : règlements, `direction` `hotel_to_us` | `us_to_hotel`, amount_mzn.

**Calculs** (`utils/partnerHotel.ts`, testé) : total = Σ prix chambres × nuits ; commission =
total × pct. Guest → hôtel : l'hôtel nous doit la commission. Guest → nous : on doit total −
commission. **Dû seulement si `guests_paid`** ; solde hôtel = Σ dû − règlements hotel_to_us +
règlements us_to_hotel. **Compta** : `SeasonTotals.partnerHotelRev` = commission de tous les
séjours actifs (payés ou non) / `eur_mzn_rate` courant, dans `totalRevenue` (ligne « Partner hotels (≈) »).
**Onglet 🦁 Safaris** (`components/activities/SafariTab.tsx`, logique `utils/safariChain.ts` testée) :
les `activity_bookings` des prestataires `type='safari'`, croisés par `booking_id` avec les
séjours partner hotel. Chaîne attendue : séjour avant `check_out = date`, séjour après
`check_in = end_date ?? date`. Alertes : nuit manquante avant/après, nuits non couvertes (trou),
séjour qui chevauche le safari. Signale, ne corrige jamais.
**Voyage complet** (2026-11-08, cas #021) : avec le séjour Bilene (`bookings.check_in/out`) et les
taxis de la résa, `chainSafari(…, ctx)` lit 3 formes via `bileneSide` — **Bilene d'abord** (notre
taxi `center-to-town` le jour de la 1re nuit Maputo, l'hôtel fait la DÉPOSE aéroport la dernière
nuit, un `center-to-aero` restant = doublon), **safari d'abord** (PRISE EN CHARGE par l'hôtel,
puis `town-to-center`, un `aero-to-center` = doublon), **voyage au milieu** (un taxi dans chaque
sens ; la chambre Bilene gardée n'est pas signalée). Nuits Bilene facturées pendant le voyage ou
non couvertes = alerte. Liens Bilene ↔ Maputo vérifiés seulement une fois la nuit d'hôtel saisie.
Le formulaire hôtel pré-coche dépose / prise en charge selon la même forme. Pas de statut
« option » ni de scénarios (gui : rares) : on saisit le scénario probable, la chaîne signale le reste.
⚠️ Si le guest NOUS paie l'hôtel, ce paiement n'est pas relié à `payments` du booking : à ne pas
saisir comme paiement de la résa (sinon solde client faux).

---

## Management

### `price_items` → `PriceItem`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| category | PriceCategory | |
| name | string | **Décoratif** : ne facture rien. Verrouillé dans l'UI sur une ligne liée. |
| description | string \| null | |
| price | number | |
| unit | string \| null | |
| billable_type | BillableType \| null | 2026-07-30. **Le** lien qui facture. Un seul tarif par poste (index unique partiel) et la catégorie doit correspondre (CHECK). `null` = catalogue libre, lu par aucun calcul. |

**Les 10 postes facturables** (`billable_type`) : `lesson_private`, `lesson_group`,
`lesson_supervision`, `rental_kite`, `rental_board`, `rental_full`, `rental_surfboard`,
`rental_foilboard`, `center_access`, `meal`. Brancher un poste de plus demain = **une
valeur d'enum**, pas une colonne — c'est pour ça que `lesson_type` et `rental_type`
(éphémères, 29 et 30 juillet) ont fusionné ici.

> ⚠️ **Ne jamais rapprocher un tarif par son nom.** Bug payé trois fois (full house à
> 100 € en dur, leçons par nom, locations par nom) : renommer une ligne faisait basculer
> la facturation sur un prix qu'aucun écran ne montrait. Depuis le 2026-07-30, une ligne
> liée ne peut être ni renommée, ni déplacée, ni supprimée dans Options → Pricing, et
> **plus aucun prix ne vit dans le code** (accès centre 5 €, full house 100 €, tarifs de
> location : tous sortis en base). `category='taxi'` a disparu — ces lignes n'étaient
> lues par personne, le vrai réglage taxi est dans `taxi_pricing_defaults`.

### `quotes` / `quote_options` / `quote_lines` — devis, étape 1 (2026-12-09)

Écran **Requests → 💶 Quotes** (`components/quotes/`), calculs purs `utils/quotes.ts` (testé).
Calqué sur les Excel de gui (`Sales/Budgets/2026 2027`) : lignes en bas, **options en colonnes**
(1 sem / 2 sem…), qty × prix, sous-total, part agence, extensions, total, prix / pers.
Migration `2026-12-09_quotes.sql`, **admin only** (aucun GRANT anon, 42501 vérifié TEST+PROD).

- `quotes` : `title`, `enquiry_id`, `client_id`, `agency_id` (NULL = direct), **`agency_pricing` +
  `agency_commission_pct` figés** au choix de l'agence, `status` draft/sent/accepted/declined
  (`sent_at` posé au 1er passage à sent), `arrival_date`, `valid_until`, `language`, `notes` (interne).
  **PDF client** (migr. `2026-12-10_quote_pdf`, bouton 📄 PDF de l'éditeur → `utils/quoteDocument.ts` pur + testé,
  ouvert par `printQuote`) : photo de couverture (`quotes.cover_photo`, NULL = 1re du bucket public
  **`quote-photos`**, Options → Pricing → 📷), une carte par option (total TTC, « le prix comprend » = lignes
  qty > 0, **jamais** prix unitaire / part agence / notes), « Votre séjour » = `accommodations.quote_description`
  {fr,en,es} (Options → Accommodations → 📄 Quote text) du logement de chaque ligne (room_rate, `full_<id>`,
  ou ligne libre reliée à la main : `source_kind='accommodation'`), « ne comprend pas », liste de prix, signature.
  Agence markup : `agencies.quote_tagline` (« Votre expert Adékua au Mozambique ») + `quote_signoff`
  (« Bien Adekuatement,
Guillaume ») — F&F : rien (gui : « c'est eux qui font ça »).
  **Liste de prix** (migr. `2026-12-09b`, gui : « on met la liste de prix dans le devis, reliée à l'app ») :
  `price_list` = catégories cochées (lessons/rental/center/food/activity), **hors total** ;
  `price_list_snapshot` = lignes figées au passage à **sent** (NULL = suit les tarifs actuels ;
  retour à draft = NULL ; « ↻ update to current prices »). Calcul `buildPriceList` : markup → majoré
  comme les lignes ; own_grid → grille agence pour cours/location, nos tarifs pour le reste.
  **→ Réservation** (étape 3, migr. `2026-12-10d` `quotes.booking_id`, gui 10/12 : « les deux » chemins,
  logement + transferts au prix du devis ; cours/location restent saisis au jour le jour). Règles dans
  `utils/quoteToBooking.ts` (pur, testé) : room_rate → chambre au prix du devis, `full_<acc>` → les 2 chambres
  (prix ÷ 2), ligne reliée à un lieu externe → 1 place libre + séjour externe (vente = qté × prix, coût 0 à
  saisir), lieu à 1 chambre → cette chambre ; transfert → taxis aller (+ retour si qté ≥ 2) au prix du devis
  (coût chauffeur = tarif) ; le reste (grille F&F, ligne libre) est annoncé « not placed ». Option = la ★,
  sinon la seule. (1) Éditeur « ✓ Accept → booking » → wizard pré-rempli (client lié/même email, sinon
  nouveau) ; à l'enregistrement `linkQuoteToBooking` : devis accepted + booking_id, ★, demande won.
  (2) Formulaire (SubmissionsPage) : demande qui a déjà une résa → « Apply to booking #N » (jamais une 2e) ;
  sinon devis accepted sans résa → la création reprend chambres/prix/agence/prix taxi, dates du formulaire.
  **Page client** (étape 2, migr. `2026-12-10b` enum + `2026-12-10c`) : « 📤 Send to client » (éditeur)
  passe un draft en sent (liste de prix figée), écrit `client_snapshot` = `buildQuoteDoc()` (document sûr,
  même rendu que le PDF via `renderQuoteHtml`), crée le lien `shared_links` type `quote`
  (`params.quote_id`, 365 j), copie l'URL ; demande liée → `waiting` (si new/talking) + note + silence remis
  à zéro. Le devis modifié ensuite → bandeau ambre « ↻ Update client page » (comparaison `canonicalJson`,
  jsonb réordonne les clés). Fiche demande : section « Quotes » + « 💶 New quote » (`quoteActions.ts`).
- `quote_options` : une colonne = `label`, `party_size`, `nights`, `is_chosen` (★).
- `quote_lines` : `section` (transfer/accommodation/lessons/rental/center/food/activity/extension/other),
  `unit_price` **EUR figé à l'ajout** (modifiable ; le modifier efface `price_original`),
  `price_original` + `currency_original` (USD Kruger / MZN hôtels, affichés, jamais sommés),
  `source_kind`/`source_ref` (d'où vient le prix), `qty_rule` (pax / nights / pax_nights / two_way),
  `markup_applies` (passe par l'agence ; false par défaut sur les extensions),
  **`quantities` jsonb `{option_id: qty}` = seulement les qty tapées** : une ligne à règle suit
  son option tant que rien n'est tapé (↺ pour y revenir). Clé d'une option supprimée = morte, sans effet.

> 💶 **Règle agence (gui, 2026-12-09)** : `agencies.quote_pricing` —
> `markup` (Adekua 12 %, Decathlon) : nos prix **+ ce qu'ils prennent sur le total** →
> brut = net / (1 − %) (920 → 1 045,45, **pas** × 1,12 qui laisse 906,75) ;
> `own_grid` (Fun & Fly) : leur grille telle qu'ils la paient, part retenue affichée → « BKC net ».
> La part ne porte que sur les lignes `markup_applies`.

Catalogue « + Add line » (`buildCatalog`) : grille agence si `own_grid` · taxi par défaut
(`taxi_pricing_defaults.default_price_eur`, × 2) · `room_rates` (maison entière `full_…`, chambres,
bungalows ; rien pour `external_billing`) · `price_items` + `price_tiers` · Kruger
(`transfer_reference_prices` page kruger, USD → € au **`taxi_pricing_defaults.usd_per_eur`**, Options →
Pricing → 💵 USD rate, palier « fits N pax ») · `partner_hotels` (MZN → € au taux courant).
Ligne libre possible (section choisie à la main). Aucun prix en dur.

### `agencies` / `agency_rate_items` / `agency_billing_lines` — fondations posées 2026-08-16

Facturation aux agences partenaires (Fun&Fly & co.) : elles envoient des clients, le centre
rend le service, mais c'est l'**agence** qui doit être facturée — à un tarif catalogue propre
à chaque agence, moins une commission qu'elle retient. Conçu et confirmé sur une vraie facture
Fun&Fly (`temp/Factu BKC 2025 FFLY ….xlsx`). **Migration
`2026-08-16b_agency_billing_foundation.sql` : schéma + écran Options → 🤝 Agencies
(`AgenciesTab.tsx`) seulement.** Rien n'écrit encore dans `agency_billing_lines` — le wizard,
le planning et la page client ne connaissent pas encore la notion. Roadmap complète :
`.claude/docs/BACKLOG.md` § Agences partenaires.

**`agencies` → `Agency`**
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| name | string | |
| commission_percent | number | % retenu par l'agence sur le total facturé (20 chez Fun&Fly) |
| short_code | string \| null | Badge affiché à côté du nom du client partout dans l'app : `(FF) Paul Durand`. **NULL/vide = aucun badge**, jamais un badge déduit du nom (migration `2026-08-18`). Saisi dans Options → 🤝 Agencies. Codes réels : Fun & Fly = `FF`, Adekua = `Adek`, Decathlon = `Decat`. ⚠️ **Pas ouvert à anon** : `agencies` est admin-only et le planning Forecast partagé afficherait sinon le nom commercial des partenaires à qui détient le lien. |
| notes | string \| null | coordonnées de facturation, en texte libre — pas de PDF généré |
| is_active | boolean | |

**`agency_rate_items` → `AgencyRateItem`** — la grille tarifaire d'une agence.
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| agency_id | string (UUID) | |
| category | `'lesson' \| 'rental' \| 'transfer' \| 'accommodation'` | TEXT+CHECK, pas un enum Postgres (évite le piège "ALTER TYPE dans la même transaction") |
| label | string | ex. "Pack cours Privé 10x 2h" — ⚠️ **le libellé de l'agence ne dit pas les heures** |
| unit_hours | number \| null | taille **réelle** du forfait en heures, `category='lesson'` seulement. ⚠️ « Pack cours Privé 10x 2h » vaut **10h au total**, pas 10×2 — erreur commise à la saisie du 16/08 (20h enregistrées), corrigée le 18/08. Toujours demander à gui, ne jamais déduire du libellé. |
| price | number | tarif catalogue fixe |
| is_active | boolean | **On désactive, on ne supprime pas** — même règle que les tarifs verrouillés de `price_items` |

**`agency_billing_lines` → `AgencyBillingLine`** — l'unité facturable réelle, une ligne = une
ligne de facture (pas une ligne par leçon : un forfait 10×2h reste une seule ligne à 450€ même
consommé en 10 séances dans le planning).
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| booking_id | string (UUID) | |
| agency_id | string (UUID) | |
| participant_id | string \| null (FK → booking_participants) | un forfait appartient à un voyageur précis (facture Fun & Fly 2025 : 3 personnes, 3 lignes) |
| agency_rate_item_id | string \| null | quelle ligne de catalogue |
| price | number | **figé à la création**, même logique que `lessons.price_per_hour` |
| unit_hours | number \| null | figé à la création, forfaits cours seulement |
| invoiced_at / paid_at | string \| null (ISO ts) | pas de statut enum — même idiome que `waiver_accepted_at`/`crm_synced_at` |
| notes | string \| null | |

**Colonnes ajoutées** : `bookings.agency_id` (posé par le wizard, Phase 2) et
`agency_billing_line_id` sur `lessons`, `equipment_rentals`, `taxi_trips` et
`booking_room_prices` — **renseignées depuis le 2026-08-17** (Phase 3), par le panneau
🤝 Agency billing de la fiche résa (`AgencyBillingPanel.tsx`, Accounting → Bookings).
FK `ON DELETE SET NULL` : supprimer une ligne de facture rend ses services au client.

> 💰 **La règle de comptage, à ne jamais appliquer à moitié.** Un service portant un
> `agency_billing_line_id` est dû par l'**agence**, pas par le client. Donc :
> `computeLessonsRevenue`, `computeRentalsRevenue`, `computeTaxiRevenue` et
> `computeAccommodationRevenue` le **sautent** (helper `isAgencyBilled`, et
> `isRoomAgencyBilled` pour une chambre, qui porte le drapeau sur son snapshot de prix), et
> `computeSeasonTotals` le **récupère** en `agencyRev` = prix catalogue de l'agence **net de sa
> commission**. Sauter partout fait disparaître le revenu ; ne sauter nulle part le facture
> deux fois. Un test verrouille l'iso-comportement sur un jeu sans aucune ligne agence.
>
> ⚠️ **Le taxi est le cas piégeux** : une course facturée à l'agence abandonne son prix client
> mais **garde son coût** (chauffeur + manager, payés quoi qu'il arrive), donc sa marge est
> négative — compensée par la ligne agence. Sans ça, la course paraîtrait gratuite.

> ⚠️ **Masquer un prix côté client n'est pas un GRANT de colonne ici** — contrairement à
> `external_accommodation_bookings.total_cost` (jamais montré à personne), `lessons.price_per_hour`
> doit rester visible pour un client normal mais disparaître **seulement quand la leçon est
> facturée à une agence** (même ligne, deux comportements selon `agency_billing_line_id`). Un
> GRANT de colonne ne peut pas conditionner par la valeur d'une autre colonne.
> ✅ **Résolu le 2026-08-18 (Phase 4)** par une **colonne générée** et non par la fonction
> SECURITY DEFINER envisagée d'abord — celle-ci aurait contourné la RLS et obligé à réécrire
> tout le scoping de lignes à l'intérieur. Les 4 tables portent désormais un miroir
> `share_price*` (`GENERATED ALWAYS AS (CASE WHEN agency_billing_line_id IS NULL THEN <prix> END)
> STORED`), seul lisible par `anon`, relu sous son nom d'origine par alias PostgREST. Détail et
> pièges : `security-rls.md` § Rédaction conditionnelle d'une colonne.

### `shared_links` → `SharedLink`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| token | string | Aléatoire `{type}_{10chars}` |
| type | SharedLinkType | |
| label | string | |
| params | Record<string, string> | `{ booking_number }` / `{ driver_id }` / `{ provider_id }` |
| created_at | string (ISO date) | |
| expires_at | string \| null | |
| is_active | boolean | |

**Paramètres par type :**
| type | params |
|------|--------|
| `client` | `{ booking_number: '42' }` |
| `driver` | `{ driver_id: 'uuid' }` |
| `activity_provider` | `{ provider_id: 'uuid' }` |
| `forecast` / `taxi` / `booking_form` / `palmeiras` | `{}` |

> Créés automatiquement (pas via le form links) pour `driver` et `activity_provider` depuis leurs pages dédiées. `booking_form` créé via Management → Links (un seul lien public permanent).

### `form_submissions` → `FormSubmission`
File d'attente des soumissions du formulaire public (`BookingFormPage`). Anon **INSERT only** (RLS `WITH CHECK (status='pending')`, pas de SELECT anon). L'admin review dans `SubmissionsPage` et transforme en client+booking+participants.
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | sert d'`import_id` au client/booking créés (anti-doublon) |
| submitted_at | string (ISO ts) | |
| status | FormSubmissionStatus | `pending` / `approved` / `rejected` |
| language | Lang | langue choisie par le client |
| reference_name | string \| null | dénormalisé (affichage file) |
| email | string \| null | dénormalisé |
| num_travelers | number \| null | dénormalisé |
| arrival_date | string \| null (ISO date) | dénormalisé (= `country_entry_date`) |
| payload | BookingFormPayload | **réponses brutes complètes** (JSONB) |
| reviewed_at | string \| null | |
| created_booking_id | string \| null (FK → bookings) | set à l'approbation |

> ⚠️ **`referral_source` (2026-09-03)** — c'est désormais le **libellé anglais canonique** d'une
> ligne `enquiry_sources` (résolu par `utils/referral.ts`), plus du texte libre en trois langues ;
> « Autre » garde la ligne libre telle quelle. L'id voyage à côté dans `payload.referral_source_id`
> pour qu'une future colonne `bookings.source_id` se remplisse exactement.

**`BookingFormPayload`** (dans `payload`, type dans `types/database.ts`) — champs : `language`, `reference_name`, `email`, `phone`, `referral_source`, `referral_source_id?`, `country_entry_date`/`country_exit_date` (= dates pays → visa), `nights_bilene`, `arrival_time`/`departure_time` (heures de **vol**), `arrival_by`/`arrival_detail` + `departure_by`/`departure_detail` (mode + n° de vol, 2026-11-08 — absents des demandes plus anciennes), `taxi_arrival`/`taxi_departure`, `transfer_to_bilene_date`/`_time` + `transfer_to_airport_date`/`_time` (date/heure de **transfert** distinctes du vol), `luggage_count`, `boardbag_count`, `double_beds`, `single_beds`, `has_travel_insurance`, `travelers: FormTraveler[]` (`{first_name,last_name,passport_number}`), `emergency_contact_*`, `waiver_accepted`, `waiver_version`.
> Mapping form → booking : dates pays → `visa_entry/exit_date` ; transferts (sinon arrivée + `nights_bilene`) → `check_in/out` Bilene (confirmés par l'admin ; `nights_bilene` sans défaut depuis 2026-11-25, voir `utils/bileneStay.ts`) ; `double_beds` → `couples_count` ; transferts + `single_beds` → notes du booking. i18n des libellés : `data/formI18n.ts`. Waiver : `data/waiver.ts` (`WAIVER_VERSION`).

---

## Accounting

### `seasons` → `Season`
| Field | Type |
|-------|------|
| id | string (UUID) |
| label | string (e.g. "2025-2026") |
| start_date | string (ISO date) |
| end_date | string (ISO date) |

### `house_rentals` → `HouseRental`
| Field | Type |
|-------|------|
| id | string (UUID) |
| accommodation_id | string (FK) |
| start_date | string (ISO date) |
| end_date | string (ISO date) |
| total_cost | number (EUR) |
| notes | string \| null |

### `external_accommodations` → `ExternalAccommodation`
| Field | Type |
|-------|------|
| id | string (UUID) |
| name | string |
| provider | ExternalAccommodationProvider |
| cost_per_night | number (EUR, ce qu'on paie) |
| sell_price_per_night | number (EUR, ce qu'on facture) |
| notes | string \| null |
| is_active | boolean |

### `external_accommodation_bookings` → `ExternalAccommodationBooking`
| Field | Type |
|-------|------|
| id | string (UUID) |
| booking_id | string (FK) |
| external_accommodation_id | string (FK) |
| check_in | string (ISO date) |
| check_out | string (ISO date) |
| cost_per_night | number (snapshot) |
| sell_price_per_night | number (snapshot) |
| notes | string \| null |

### `payments` → `Payment`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| booking_id | string (FK) | |
| date | string (ISO date) | |
| amount | number (EUR) | Toujours positif |
| method | PaymentMethod | |
| is_deposit | boolean | |
| is_verified | boolean | false = "à vérifier". **Depuis 2026-12-15 tout nouveau paiement naît `false`** (walk-in, onglet walk-in, formulaire) — gui : « pas d'office » ; seules les réductions restent `true` |
| needs_review | boolean | (2026-12-15b) ancien paiement « vérifié d'office » à revoir UNE fois (Compta → À vérifier → OK le remet à false). Posé une seule fois par la migration (67 en PROD), jamais par le code |
| is_discount | boolean | true = remise (réduit le solde) |
| notes | string \| null | |
> Auto-création : le champ « Amount already paid » de l'étape 6 (pré-rempli avec la somme des `payments`) → insert Payment de la différence (`method:'transfer'`, `is_verified:false`). Ce champ n'est plus stocké : `bookings.amount_paid` supprimée (2026-10-19d).
> Discounts : positif, `is_discount:true`. Réduit outstanding (Total − Paid).
> **Compta → À vérifier** (2026-12-15c) : une ligne confirmée à la main vit dans `to_check_confirmations` (clé « <liste>:<uuid> », note facultative, empreinte = ce qui a été confirmé : si ça change, la ligne revient). Vérifier / dé-vérifier un paiement depuis l'onglet y laisse aussi une ligne `verify:<payment_id>`.

### `booking_charges` → `BookingCharge` (2026-10-18)
« Extras » : un dû saisi à la main, l'inverse d'un discount (nuit imprévue dans une maison, casse, boissons).
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| booking_id | string (FK, ON DELETE RESTRICT) | |
| date | string (ISO date) | |
| label | string | non vide, visible du client |
| category | `'accommodation' \| 'food' \| 'equipment' \| 'other'` | TEXT + CHECK |
| quantity | number (> 0) | pour `accommodation` = des **nuits** |
| unit_price | number (EUR, ≥ 0) | saisi à la main, € uniquement |
| notes | string \| null | **interne** (pas de GRANT anon) |
| participant_id | string \| null (FK `booking_participants`, ON DELETE SET NULL) | *(2026-11-15b)* « pour qui » : la ligne va à ce voyageur dans la **répartition par personne** ; NULL = parts égales. GRANT anon |
> Montant = `chargeAmount()` (quantité × prix, arrondi au centime). Toujours dû par le **client**, même sur une résa
> agence (jamais de ligne agence). Inclus dans `computeBookingTotal`. Dans `computeSeasonTotals` : accommodation →
> `accomRev`, food → `eventsRev`, equipment → `rentalsRev`, other → `extrasRev`. `accommodation` compte dans
> Nights sold (`computeVolumeTotals`, walk-ins inclus). **Pas d'affichage au planning** (hors périmètre, décision gui).

### ~~`participant_consumptions`~~ — SUPPRIMÉE (2026-06-28)
> Table + type `ParticipantConsumption` + enum `consumption_type` supprimés (orphelins, jamais alimentés). ClientSharePage utilise les tables sources directes (lessons, equipment_rentals, activity_bookings).

### `instructor_debts` → `InstructorDebt`
| Field | Type |
|-------|------|
| id | string (UUID) |
| instructor_id | string (FK) |
| date | string (ISO date) |
| amount | number (EUR) |
| description | string |

### `instructor_payments` → `InstructorPayment`
| Field | Type |
|-------|------|
| id | string (UUID) |
| instructor_id | string (FK) |
| date | string (ISO date) |
| amount | number (EUR) |
| method | PaymentMethod |
| notes | string \| null |

### `lesson_rate_overrides` → `LessonRateOverride`
| Field | Type |
|-------|------|
| id | string (UUID) |
| lesson_id | string (FK, UNIQUE) |
| rate | number (EUR/h) |
| note | string (requis) |

### `planned_lessons` → `PlannedLesson` / `planned_rentals` → `PlannedRental` (**depuis 2026-10-10c**)
> Le PLAN du Forecast — séparé de la compta. `lessons` / `equipment_rentals` restent la vérité de ce qui a
> eu lieu ; **rien n'est compté ici** et aucun prix ni taux de paie n'y vit (gelés à l'export).
> `exported_at` non NULL = déjà copié dans Daily. `participant_ids` / `participant_id` = `BookingParticipant.id`.
> `booking_id` déduit du 1er participant, nullable (un plan peut être posé avant de savoir pour qui).
| Field | `planned_lessons` | `planned_rentals` |
|---|---|---|
| id, date, notes, exported_at | ✔ | ✔ |
| start_time, duration_hours, type, instructor_id, participant_ids[] | ✔ | — |
| slot, rental_type, equipment_id (optionnel), participant_id | — | ✔ |
| client_id (**2026-10-10d**) — walk-in : un `Client.id` existant, sans participant ; la venue day-visitor n'est créée qu'à l'export (`saveWalkIn`) | ✔ | ✔ |


### `lesson_intents` → `LessonIntent` (**depuis 2026-10-16**, Outlook)
> Intentions long terme par participant, admin seulement (anon : aucun accès). Rien de compté, aucun prix/paie. `kind` = kite|wing|rental (TEXT+CHECK). `prepaid_hours` saisi, NULL = non renseigné. Unicité (participant, kind, rental_type). Lignes créées à la 1re édition, déduites des cases `wants_*` avant.

### `expense_categories` → `ExpenseCategory` (**depuis 2026-09-19**)
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| parent_id | string | null | NULL = niveau 1. **2 niveaux max**, imposés par l'UI (`isValidParent`), pas par un trigger |
| slug | string UNIQUE | la clé **stable** citée par le code (`EquipmentPage` → `'equipment'`). Ne bouge **jamais** au renommage |
| name | string | libellé affiché, renommable sans toucher une dépense |
| color | string | null | portée par le parent, **héritée** par ses enfants |
| sort_order | number | |
| archived | boolean | sort de la saisie **sans** perdre l'historique — le geste par défaut à la place d'une suppression |

⚠️ **Les dépenses d'une saison couvrent AUSSI l'inter-saison** (2026-09-19).
`expenseWindow(range, seasons)` dans `components/accounting/seasonFilter.ts` : la
fenêtre commence **le lendemain de la fin de la saison précédente**, parce qu'un
centre saisonnier paie pour sa saison avant qu'elle n'ouvre (billets d'avion pris
en avril, matériel et contrats réglés l'été). Sans ça, **53 % de l'argent dépensé
en PROD ne comptait dans aucune saison** (2071,91 € sur 3873,35 €).
`filterDataToSeason(data, range, seasons)` applique la règle — **aux dépenses
seulement** — donc l'onglet Expenses, le tableau de bord, la comparaison de saisons
et le MCP disent tous la même chose. Sans le 3ᵉ argument, l'ancien comportement.
⚠️ Règle **automatique et sans recours** : une dépense d'avril qui *solde* la saison
passée sera rattachée à la suivante. La colonne `season_id` qui permettrait de
corriger au cas par cas a été **écartée par gui** — à ressortir si le cas se présente.

⚠️ **Une catégorie qui a des sous-catégories est un TITRE** (décision gui, 2026-09-19) :
on ne range plus de dépense dessus, seulement dans une de ses branches. C'est
`isPostable` / `postableCategories` qui le disent. Deux conséquences :
- le select de **saisie** ne propose que des destinations réelles ; le select de
  **filtre** garde le parent, libellé « X — tout » (= lui et tout ce qu'il contient) ;
- une dépense rangée sur un parent AVANT son découpage y reste. Elle s'affiche et
  se totalise bien, mais n'est plus saisissable là : `expensesOnHeadings` la remonte
  dans un bandeau ambre, et le select de saisie **réexpose ce parent uniquement
  quand c'est la valeur courante de la ligne** — sans ça, rouvrir la ligne
  afficherait la première option et le moindre Enregistrer la reclasserait en silence.

Logique dans `components/accounting/expenseCategories.ts` (testée, 60 cas) :
`slugify` (**doit rester identique à l'expression SQL du backfill**), `categoryTree`,
`rollUpId` (c'est lui qui évite une matrice mois × catégories à 24 colonnes),
`selfAndChildrenIds` (filtrer sur un parent ramène ses enfants), `canDelete`,
`reorderSiblings` (les flèches ↑↓ — renumérote la fratrie de 10 en 10 et ne
renvoie QUE les lignes qui changent) et `moveToParent` (changer de parent ;
libère la couleur en devenant enfant, en attribue une en étant promu).

⚠️ **Un montant en cours de saisie se tient en CHAÎNE, jamais en `number`.** Sur un
`<input type="number">` contrôlé, `valueAsNumber` vaut `NaN` à chaque frappe
intermédiaire (« 55. » n'est pas un nombre) : l'état part en `NaN`, le champ se
re-rend et les caractères se perdent — taper « 55.25 » laissait « 25 » (vu à
l'écran le 2026-09-19). Le parse ne se fait qu'à la validation.

### `expenses` → `Expense`
| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| date | string (ISO date) | |
| category | string | ⚠️ **LEGACY** — colonne texte libre d'avant le 2026-09-19, encore **écrite** comme instantané du libellé, plus jamais lue pour regrouper. Supprimée en phase 3 |
| category_id | string | null | **la source de vérité**. FK `expense_categories`, `ON DELETE RESTRICT` |
| amount | number (EUR) | |
| description | string |
> Catégories par défaut (seedées par la migration, slugs stables) : equipment,
> maintenance, transport, staff, admin, other. `equipment` **doit exister** :
> `EquipmentPage` y range les dépenses d'achat et de revente de matériel.

### Associés — `associates` → `Associate` / `associate_transfers` → `AssociateTransfer` (**2026-10-11b, TEST + PROD**)
Comptes des deux associés (Gui, Teresa). « associate » et pas « partner » : « partner » = agences et hôtels.
- `associates` : `id, name (UNIQUE), sort_order`. Admin seulement.
- `associate_transfers` : `id, associate_id, date, amount (> 0, EUR), direction ('to_associate' | 'to_centre'), notes`.
- `payments.received_by_associate_id` (nullable) : le client a payé directement cet associé. NULL = le centre.
- `expenses.paid_by_associate_id` (nullable) : dépense du centre payée de sa poche. NULL = le centre.
- **Solde** = paiements clients reçus + virements `to_associate` − virements `to_centre` − dépenses avancées
  (`components/accounting/associateUtils.ts`, testé). Positif = sorti de la boîte ; négatif = la boîte lui doit.
- **Décisions gui (2026-10-11)** : ce sont des prélèvements sur le bénéfice, **pas un salaire** → CA, dépenses et
  résultat net inchangés ; partage **50/50** (d'où la phrase « X has taken N more than Y ») ; tout en **euros**.
- **Cash Flow** : colonne `associatesOut` = somme signée du journal des associés, au mois de chaque mouvement,
  soustraite du `net`. Un paiement reçu par un associé reste dans `collected` (la résa est soldée) et ressort ici ;
  une dépense avancée reste dans `expenses` et revient ici. `net` = la caisse du centre. Identité verrouillée par
  un test : la colonne sommée sur tout l'historique = `totalDrawn`.
- **Tableau de bord** : « Taken by associates » sous le résultat net, jamais déduit, + « Left in the business ».
- Les remises (`is_discount`) ne comptent jamais, même taguées. Un paiement non vérifié compte, avec un badge.
- Filtre saison : les paiements suivent leur résa ; les virements suivent la fenêtre ÉLARGIE des dépenses
  (`expenseWindow`), sinon un virement d'inter-saison n'appartiendrait à aucune saison.
- ⚠️ Les deux colonnes sont optionnelles dans les types (`?:`) et ne sont écrites que si `associates` est chargé :
  un insert qui nomme une colonne non migrée est refusé en entier (cf. mémoire « never select unmigrated column »).

### Palmeiras
| Table | Interface | Clé |
|-------|-----------|-----|
| `palmeiras_rents` | `PalmeirasRent` | `month` YYYY-MM |
| `palmeiras_reversals` | `PalmeirasReversal` | `month` + gross/percent/net |
| `palmeiras_entries` | `PalmeirasEntry` | `month` + type income/expense |
| `palmeiras_settlements` | `PalmeirasSettlement` | `date` + direction `us_to_palmeiras`/`palmeiras_to_us` + amount € + method (2026-10-30b) |

> `palmeiras_rents.amount_mzn` (2026-10-30b) : montant d'origine (10 000 MZN) ; `amount` € fait foi partout. `palmeiras_reversals` = **commission réelle du mois** (écart de change) depuis 2026-10-30 : sinon 15 % calculés par séjour payé en direct (`monthlyCommission`, `utils/palmeirasStatement.ts`). Relevé partagé : token `palmeiras` → RPC `palmeiras_statement()`.
| `palmeiras_sub_lets` | `PalmeirasSubLet` | `month` + bungalow + cost/sell/nights |

---

## Documents

### Guides — `document_templates` → `TravelGuideSection` (**en DB depuis 2026-07-09**)

Table `document_templates` (admin-only, **aucun accès anon**, REVOKE explicite) : sections éditables des deux guides clients.

| Field | Type | Notes |
|-------|------|-------|
| id | TEXT (PK avec doc_type) | id de section : `tg1`… (travel), `wg1`… (welcome) |
| doc_type | TEXT CHECK | `travel_guide \| welcome_guide` (`DocumentTemplateType`) |
| sort_order | INT | ordre d'affichage |
| is_active | BOOLEAN | section incluse dans PDF/email |
| title / content | JSONB | `{ fr, en, es }` |
| updated_at | TIMESTAMPTZ | |

- Type TS ligne : `DocumentTemplateRow` (`types/database.ts`) ; côté app tout circule en `TravelGuideSection` (`client/src/data/travelGuide.ts`).
- Défauts : `defaultTravelGuideSections` (travelGuide.ts) et `defaultWelcomeGuideSections` (welcomeGuide.ts, avec placeholders `[…]` à personnaliser). **Pas de seed SQL** : l'app sème la table au premier Save (fallback legacy : localStorage `bkc_guide_sections` pour le travel guide, lecture seule).
- Hook : `useDocumentSections(docType)` (`hooks/useDocumentTemplates.ts`) — `saved` (null = table vide), `save()` upsert + delete des ids disparus.
- Historique : sections en localStorage jusqu'au 2026-07-09 ; l'ancienne table `travel_guide_sections` supprimée le 2026-06-28 (jamais lue).

---

## Email Logs (`email_logs` → `EmailLog`)

| Field | Type | Notes |
|-------|------|-------|
| id | string (UUID) | |
| booking_id | string (FK → bookings) | |
| type | EmailLogType | `booking_confirmation \| visa_letter \| travel_guide \| welcome_guide` |
| status | EmailLogStatus | `pending \| sent \| delivered \| opened \| failed` |
| recipient_email | string | |
| sent_at | string (ISO) \| null | |
| ~~delivered_at / opened_at~~ | — | **supprimées 2026-10-19d** (webhook Resend jamais branché) — rajouter avec lui |
| error | string \| null | message d'erreur si `failed` |
| created_at | string (ISO) | |

RLS : authentifié seulement (pas d'accès anon). Envoi via Edge Function `send-email` (proxy Resend, clé `RESEND_API_KEY` en secret Supabase).

---

## Pending Actions (`components/pending/pendingActions.ts`)

Types purement calculés, pas de table DB.

**`ActionPriority`** : `'urgent' | 'week' | 'monitor'`

**`PendingAction`** :
| Field | Type | Notes |
|-------|------|-------|
| id | string | identifiant unique de la règle + bookingId |
| priority | ActionPriority | |
| message | string | texte affiché |
| bookingRef | string \| undefined | ex. `#003 — John Smith` |
| route | Page | page vers laquelle naviguer |
| routeLabel | string | label du lien |
| dismissKey | string | identité du **sujet**, sans la priorité (`travel-guide:<uuid>`) — clé de classement |
| dismissCount | number | undefined | le nombre que la ligne compte, quand elle compte |

**`PendingActionsData`** : `{ bookings: Booking[]; payments: Payment[]; taxiTripUnlinkedCount: number; pendingFormSubmissionsCount: number }`

**Règles implémentées :**
| Priorité | Condition |
|----------|-----------|
| 🔴 urgent | Paiement non vérifié (`is_verified=false`) |
| 🔴 urgent | Réservation provisoire + check_in ≤ J+2 |
| 🔴 urgent | `visa_entry_date` ≤ J+4 |
| 🔴 urgent | Aucun paiement + check_in ≤ J+1 |
| 🟡 week | Provisoire + check_in ≤ J+7 |
| 🟡 week | Aucun paiement + check_in ≤ J+7 |
| 🟡 week | `visa_entry_date` J+5 à J+7 |
| 🟡 week | `form_submissions` `pending` à reviewer (id `pending-submissions`, route `submissions`) |
| 🟢 monitor | Trajets taxi sans `booking_id` |

### « Affaire classée » — `dismissed_actions` *(2026-09-19, migration en attente)*

La **seule** table de cette section : une alerte peut être vraie dans les données et fausse pour
gui (guide de voyage parti par WhatsApp, acompte reçu en main propre). La classer ne touche à
aucune donnée — la ligne descend dans l'accordéon « Closed cases » de la page d'accueil.

| Field | Type | Notes |
|-------|------|-------|
| dismiss_key | text PK | = `PendingAction.dismissKey` |
| up_to_count | int | null | NULL = ligne oui/non ; sinon le nombre classé |
| dismissed_at | timestamptz | |

- **Pourquoi pas `PendingAction.id`** : il porte l'urgence (`travel-guide-week-…` devient
  `travel-guide-urgent-…` à J-2). Classer dessus rouvrirait l'affaire le jour où elle presse.
- **Pourquoi `up_to_count`** : « 3 demandes à lire » classé ne doit pas masquer la 4ᵉ. Le tri se
  fait dans `splitDismissed(actions, dismissals)` → `{ open, closed }`, seul endroit qui décide.
- Une situation qui se règle pour de bon n'est plus calculée du tout : la ligne quitte les deux
  listes seule, la ligne en base devient inerte (pas de ménage, pas de cron).
- Admin-only (RLS `authenticated`, `REVOKE ALL FROM anon`). Lue **une fois par session** dans
  `App.tsx` (`loadDismissals`), écrite par les deux boutons de `HomePage`.

Chargé dans `App.tsx` au login (4 requêtes parallèles légères, dont count `form_submissions` pending), passé à `HomePage` + `Navigation` (badge rouge `urgentCount` sur Home, badge bleu `submissionsCount` sur Submissions).

---

## Types accounting partagés (`components/accounting/types.ts`)

**`SharedAccountingData`** — bundle passé à tous les sous-composants :
`accommodations, bookingParticipants, houseRentals, bookings, clients, rooms, bookingRooms, bookingRoomPrices, externalAccommodationBkgs, externalAccommodations, diningEvents, lessons, instructors, equipment, equipmentRentals, taxiTrips, eurMznRate, seasons, payments, instructorDebts, instructorPayments, lessonRateOverrides, expenses, expenseCategories, palmeirasRents, palmeirasReversals, palmeirasEntries, palmeirasSubLets, activityBookings, activityPayments`
> `eurMznRate` : taux EUR/MZN global (depuis `taxi_pricing_defaults`), utilisé pour la marge taxi nette.

**`AccountingHandlers`** — mutations add/update/delete pour chaque entité mutable.

**`utils.ts`** — fonctions de calcul clés :
| Fonction | Retourne |
|----------|---------|
| `computeBookingTotal(b, data)` | Total facturé pour un booking |
| `computeAccommodationRevenue(b, data)` | Revenu hébergement |
| `computeLessonsRevenue(b, data)` | Revenu leçons |
| `computeRentalsRevenue(b, data)` | Revenu location matériel |
| `computeTaxiRevenue(b, data)` | Revenu taxi lié à un booking |
| `computeStandaloneTaxiRevenue(data)` | Revenu trips taxi sans booking |
| `computeTaxiMarginEur(trip, rate)` | Marge centre EUR : `price_eur − (driver+manager)/taux` |
| `computeCenterAccessRevenue(b)` | Center access : `num_center_access × nuits × center_access_rate` |
| ~~`computeActivityNetRevenue`~~ | Supprimée 2026-07-02 (dashboard passé en brut) — net activités calculé inline dans CashFlow pour les standalone |
| `computeInstructorBalance(id, data)` | Solde dû à un instructeur |
| `fmtEur(n)` | Formatage EUR |
| `fmtMonth(yyyymm)` | "Feb 2026" |

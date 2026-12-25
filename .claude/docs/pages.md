# Pages Reference
> Toutes les pages dans `client/src/pages/`
> Routing dans `client/src/App.tsx`

---

## Logique de routing (`App.tsx`)

1. `?share=<token>` dans l'URL → vérifie `shared_links` → affiche page publique (sans auth)
2. `session === undefined` → spinner de chargement
3. `session === null` → `LoginPage`
4. `session` → app authentifiée avec `Navigation` + page switcher
5. Au login : charge en parallèle `bookings` (+ join client), `payments` (4 colonnes), `taxi_trips` (booking_id seul), **count `form_submissions` `pending`** → calcule `pendingActions` via `computePendingActions()` → passe `urgentCount` + **`submissionsCount`** à `Navigation`, `pendingActions` à `HomePage`

**Pages publiques (SharedLinkType) :** → réf. complète + runbooks dans **`taxi-and-shares.md`**
| type | Composant | Props |
|------|-----------|-------|
| `'forecast'` | `ForecastSharePage` | — |
| `'taxi'` | `TaxiSharePage` | — (Public Taxi Schedule, PT/EN, places libres) |
| `'client'` | `ClientSharePage` | `bookingNumber` depuis `sharedLink.params.booking_number` |
| `'driver'` | `DriverSharePage` | `driverId` depuis `sharedLink.params.driver_id` (PT/EN) |
| `'taxi_manager'` | `TaxiManagerSharePage` | — (Geraldo, PT/EN ; 3 onglets : 🚕 Viagens = trajets à venir par jour, SANS WhatsApp (2026-11-24, confusion du manager) ; 💬 Despachante (em teste) = même vue + boutons WhatsApp (jour → groupe, trajet → chauffeur), `utils/taxiDispatch.ts` ; 📋 Resumo = la page d'origine, finances + tous trajets managés) |
| `'activity_provider'` | `ActivityProviderSharePage` | `providerId` depuis `sharedLink.params.provider_id` |
| `'booking_form'` | `BookingFormPage` | — (lien public unique, le client choisit sa langue) |
| `'restaurant'` | `RestaurantSharePage` | — (Hotel Restaurant Planning, PT/EN, timeline des séjours) |

**Pages authentifiées (type `Page`) :**
`'home' | 'planning' | 'bookings' | 'clients' | 'management' | 'taxis' | 'equipment' | 'documents' | 'accounting' | 'activities' | 'submissions'`

> ⚠️ Le type `Page` est dupliqué dans `App.tsx`, `pendingActions.ts` et `Navigation.tsx` (unions inline) → ajouter une nouvelle page = éditer les 3.

---

## Pages publiques

### `ForecastSharePage`
- **Accès :** `?share=<forecast_token>`
- **But :** le PLAN (onglet Forecast) des instructeurs + locations, en lecture seule, pour une date
- **Hooks :** `useTable` pour `planned_lessons`, `planned_rentals`, instructors, booking_participants
  (noms : les ids de participants ne sont PAS des Client.id), equipment. Pas de prix : le plan n'en a pas.
- **State :** `selectedDate` (défaut : aujourd'hui en laptop 3 jours, demain sinon), `threeDays` (localStorage `forecast_share_days`)
- **3 jours (laptop ≥ 1024px, défaut) :** veille · jour · lendemain en 3 colonnes, locations sous chaque grille ; bouton « 1 day » pour revenir à un jour
- **Layout :** nav date (←/→, Today, Tomorrow, date picker) + résumé du jour. **Laptop** : grille horaire
  (30 min = 44px, plage 8–18 élargie au contenu), colonnes = seulement les moniteurs qui donnent cours ce jour,
  cours qui se chevauchent côte à côte, panel locations sticky à droite. **Mobile** : un bloc par moniteur,
  cours en liste triée (début → fin, type, tous les noms, notes), puis locations par créneau.

### `TaxiSharePage`
- **Accès :** `?share=<taxi_token>`
- **But :** Planning taxi groupé par date, lecture seule
- **Hooks :** `useTable` pour TaxiTrip, TaxiDriver, Booking (avec join client)
- **State :** `showPast`, `filterDriver`
- **Layout :** Groupes date → cartes trip (type, client, bagages, statut)

### `ClientSharePage`
- **Accès :** `?share=<client_token>` où le token a `params.booking_number`
- **Props :** `{ bookingNumber: number }`
- **But :** Compte client (hébergement, services, paiements, solde)
- **Data :** Requêtes Supabase directes (booking → rooms → payments → consumptions)
- **Layout :** 4 sections : tableau hébergement, services, paiements, carte solde
- **Prix des chambres (C3, 2026-07-30)** : `booking_room_prices` (le prix figé) puis repli
  sur `getBaseNightlyRate()` — avant, une résa sans prix figé affichait **0 €/nuit** au
  client. Le repli lit `room_rates` en anon, ce qui n'est possible **qu'après** la migration
  `2026-07-30_rental_pricing_and_room_rates.sql` ; sans elle la requête revient vide et la
  page retombe sur l'ancien comportement (pas de crash).

### `DriverSharePage`
- **Accès :** `?share=<driver_token>` où le token a `params.driver_id`
- **Props :** `{ driverId: string }`
- **But :** Relevé conducteur (trips à venir + passés avec détails client)
- **Data :** `taxi_drivers` + `taxi_trips` avec join `booking:bookings(client:clients(first_name, last_name))`
- **Layout :** 3 KPI cards (Completed/Upcoming/Total MZN) + 2 tables de trips
- **Colonnes trips :** Date, Time, Route, Client name, Pax, Bags, Boards, Notes, Driver MZN

### `RestaurantSharePage`
- **Accès :** `?share=<restaurant_token>`
- **But :** Timeline mensuelle des séjours (qui part quand) pour la manager du restaurant de l'hôtel — encaisser les notes avant le départ
- **Hooks :** `useTable` bookings (select restreint : id, booking_number, check_in, check_out, status + join clients identité)
- **State :** `lang` (PT défaut/EN via `usePref`), `month` ('YYYY-MM')
- **Layout :** Bandeau « Próximas partidas » (3 jours), nav mois, timeline 1 ligne/booking (`CELL_W = 32`), barres vert/ambre par statut, cap foncé 🧳 = jour de départ, annulés exclus

### `ActivityProviderSharePage`
- **Accès :** `?share=<activity_provider_token>` où le token a `params.provider_id`
- **Props :** `{ providerId: string }`
- **But :** Relevé prestataire activités (planning + compta)
- **Data :** `activity_providers` + `activity_bookings` + `activity_payments`
- **Onglets :**
  - **Planning** (toujours visible) : bookings passés/futurs, filtre par année, prix visibles si `show_prices=true`
  - **Accounting** (seulement si `show_prices=true`) : bilan (center owes you / you owe us), lignes bookings avec flux, historique paiements
- **Filtres :** "All time" + boutons par année

### `BookingFormPage`
- **Accès :** `?share=<booking_form_token>` (un seul lien public permanent, créé dans Management → Links)
- **But :** Formulaire public d'inscription client (remplace l'import CSV). Le client crée une demande de réservation lui-même.
- **Langues :** trilingue **FR/EN/ES** — sélecteur de drapeaux en haut, défaut = langue navigateur (`detectLang()`). Tous les textes dans `data/formI18n.ts` (`tr.key[lang]`), waiver dans `data/waiver.ts`.
- **Wizard 5 étapes** (barre de progression avec kite 🪂, transitions CSS) :
  1. 👤 **Group** — nom référent, email, téléphone, **"how did you hear about us" = la liste
     déroulante `enquiry_sources`** (2026-09-03), la même que le formulaire de demande, + « Autre »
     et sa ligne libre. Lue en anon par le jeton de partage (`share_type() IS NOT NULL`, aucune
     policy à ajouter). **Pas posée du tout** quand le visiteur vient d'un lien personnalisé
     (`enquiryId`) : sa demande porte déjà la réponse. Le payload emporte le **libellé anglais**
     (`referral_source`, via `utils/referral.ts`) **et** l'id (`referral_source_id`).
  2. ✈️ **Trip** — nb nuits Bilene ; bloc **Arrivée** (date+heure vol Maputo + toggle transfert→Bilene + date/heure prise en charge si Oui) ; bloc **Départ** (date+heure vol retour + toggle transfert→aéroport + date/heure dépose si Oui). Le transfert se pré-remplit depuis le vol mais reste éditable.
     **Mode + n° de vol (2026-11-08, gui)** : en tête de chaque bloc, ✈️ Avion / 🚗 Voiture / Autre (avion par défaut). Avion → **n° de vol obligatoire** (le vol qui atterrit à / décolle de Maputo) ; Autre → « précisez comment » obligatoire (sinon c'est un contournement) ; Voiture → la question du transfert disparaît et vaut Non (revenir sur Avion/Autre la remet sans réponse). Libellés date/heure sans « vol » hors avion. Règles dans `missingOnStep` seulement, comme toujours. Payload : `arrival_by/_detail`, `departure_by/_detail` → colonnes `bookings` à la conversion.
     > ⚠️ **Les deux transferts sont `boolean | undefined`, et `undefined` = aucun bouton allumé**
     > (2026-09-05). `EMPTY_FORM` les mettait à `true` : le visiteur lisait **Oui déjà coché** sur
     > les deux, c'est-à-dire une réponse qu'il n'avait jamais donnée — et un séjour sans transfert
     > n'en sortait sans que si quelqu'un pensait à décocher. Ne jamais remettre de défaut :
     > un transfert, c'est un chauffeur, une voiture et un prix ; deviner « oui » ajoute un taxi,
     > deviner « non » laisse quelqu'un à l'aéroport de Maputo. Les deux sont désormais
     > **obligatoires** dans `missingOnStep(2)`. Même piège que `has_travel_insurance` et `YesNo`.
  3. 🧳 **Logistics** — bagages, bagages kite, lits doubles, lits simples, assurance voyage
  4. 🪂 **Crew** — liste **dynamique** de voyageurs (prénom/nom/passeport)
  5. 🧾 **Finish** — contact d'urgence + waiver déroulant + case obligatoire
- **Validation par étape — `utils/bookingFormCompleteness.ts` (testé)** : `missingOnStep()` rend
  la **liste des réponses manquantes** (clé i18n + n° de voyageur), et `canLeaveStep()` n'est que
  « cette liste est vide ». ⚠️ **Aucun bouton n'est désactivé** : appuyer sur Next/Submit sur une
  étape incomplète **nomme** ce qui manque et **scrolle** dessus. Régression corrigée le
  2026-09-04 (signalée par un client Android) : le bouton grisé + un message générique
  *supprimé sur l'étape Crew* = un écran qui a l'air cassé. Le piège : un lien personnalisé
  dont le libellé ne porte qu'un prénom pré-remplit `first_name` et laisse `last_name` (obligatoire)
  vide — sur mobile les deux champs sont empilés, le vide ne se voit pas.
- **Écran d'échec** : phrase i18n actionnable + « vos réponses sont gardées » + le `message`
  Postgres en petit dessous. Un invité sur un lien partagé n'a pas de console — cette dernière
  ligne est le seul canal de diagnostic, il la lit au téléphone.
- ⚠️ **Brouillon local à chaque frappe (2026-09-05)** — `utils/bookingFormDraft.ts`, testé.
  Clé **par lien** (`enquiryId`/`targetBookingId`), restauré avant le premier rendu (étape,
  langue, réponses, voyageurs), bandeau vert « we found your answers » + **Start over**, effacé
  à l'envoi et au bout de **7 jours** (il contient des numéros de passeport). C'est ce qui rend
  toutes les réparations gratuites : sans lui, « rouvrir la page » = 20 minutes de saisie perdues,
  ce qui est ce qui a réellement arrêté le client d'Android.
- ⚠️ **Rien ne peut laisser le bouton sur « Sending… »** : `submit()` est un `async` appelé depuis
  un `onClick`, donc **une exception y partait dans le vide** — promesse rejetée, aucun boundary,
  bouton figé sur un écran qui a l'air occupé. `try/catch/finally`, garde `sending` (ref) contre
  le double tap qui insérerait deux fois, et **test `navigator.onLine` AVANT d'essayer** (`err_offline`).
- **Submit :** `supabase.from('form_submissions').insert([...])` (status `pending`, `payload`=`BookingFormPayload` complet + colonnes dénormalisées `reference_name`/`email`/`num_travelers`/`arrival_date`). **PAS de `.select()`** (anon n'a pas de SELECT sur la table). Puis écran de fin 🎉.
- ⚠️ **Anti-spam : un piège ne décide JAMAIS seul** (`utils/bookingFormSpam.ts`, testé — refonte du
  2026-09-05). Les deux pièges sont toujours là — honeypot `bkc_extra` hors écran (⚠️ **surtout pas
  `website`** : l'autofill Android et les gestionnaires de mots de passe remplissent ce nom-là ;
  `data-lpignore` / `data-1p-ignore` / `data-form-type` / `data-bwignore` en plus, pas
  `display:none`, `tabIndex=-1`) et le refus des submits **< `MIN_FILL_MS`** après chargement
  (`mountedAt` ref). Mais **tomber dans un piège ne jette plus la saisie** : `decideSubmission()`
  n'abandonne (écran de succès, zéro insert, silencieux — le bot n'apprend rien) que si le
  formulaire ne contient en plus **rien qu'un humain aurait tapé** (`isWorthKeeping`). Sinon la
  soumission est **enregistrée ET marquée** (`payload.spam_trap`), pastille ambre **⚠ check** dans
  Requests → Submissions. Deux vrais clients tombaient dedans : un gestionnaire de mots de passe
  qui remplit tout, et — depuis le brouillon — **un visiteur restauré à l'étape 5 qui appuie sur
  Send en deux secondes**. Les deux recevaient le 🎉 pendant que rien n'était inséré : invisible
  des deux côtés. Une ligne de spam se supprime en un clic ; une résa perdue coûte un client.
  Kill switch = désactiver le lien.
- **Submit :** un échec est en plus **remonté à gui** via `utils/reportClientError.ts`
  (source `form-submit`) — le visiteur n'appelle pas toujours.
- ⚠️ **`translate="no"` sur les deux racines (2026-09-04) — porteur, pas cosmétique.** Voir
  INDEX.md. En compensation la page **propose elle-même** la langue du navigateur (bannière
  `showLangOffer`, écrite **dans la langue proposée**). ⚠️ Le lien personnalisé fige `language`
  au moment de sa création (`params.language`) : un lien `en` envoyé à un francophone est ce qui
  a déclenché la traduction automatique. **Choisir la langue à la création du lien.**
- ⚠️ **`YesNo` prend `boolean | undefined`, et `undefined` = AUCUN bouton allumé.** Ne jamais
  repasser un `?? false` : un « Practices kitesurfing? » non répondu affichait **No en bleu**, donc
  tout client qui faisait défiler sans lire était classé non-kiteur — dans un centre de kite — et la
  question du niveau ne s'ouvrait jamais. Le payload porte l'`undefined` jusqu'à Submissions, qui
  affiche « not answered » au lieu de « no ». Les transferts taxi gardent leur `Yes` **volontaire**.
- ⚠️ **Deux `Field` côte à côte = classe `bkc-row` sur le conteneur** (règle CSS dans le `<style>`
  de la page, ≥640 px). `Field` empile label/input/hint : sans subgrid partagé, dès qu'un libellé
  passe à deux lignes ou qu'un seul des deux porte un `hint`, les champs ne sont plus à la même
  hauteur et toute la carte de droite glisse sous celle de gauche. Vérifié dans les 3 langues.
  Corollaire de rédaction : **ce que porte le bloc ne va pas dans le libellé** (« (Maputo) » est
  dans le titre du bloc, pas dans « Arrival flight — date »).
- **Largeur variable (2026-09-04)** : seule l'étape 2 passe en `lg:max-w-4xl` avec Arrivée/Départ
  côte à côte (mesuré : 1055 px, un seul écran desktop). Les autres restent en `max-w-xl`.
- **Composants module-scope** (focus-safe) : `Field`, `Counter`, `YesNo`, `TravelerCard`.

---

## Pages authentifiées

### `LoginPage`
- **Affiché quand :** `session === null`
- **Auth :** `supabase.auth.signInWithPassword()`

### `HomePage`
- **Route :** `'home'`
- **Props :** `{ onNavigate; pendingActions?; closedActions?; onCloseAction?; onReopenAction?; followUps?; onOpenFollowUp? }`
- **But :** Page d'accueil + **deux** listes de travail, qui répondent à deux questions différentes.
- **Pending actions :** liste color-codée (🔴 urgent / 🟡 week / 🟢 monitor), chaque item a un lien vers la page concernée. Calculé dans `App.tsx` au login via `computePendingActions()` (`pendingActions.ts`). Parle en **échéances**.
- **« Case closed » (2026-09-19) :** chaque ligne a un bouton qui la range dans un accordéon
  « Closed cases » (fermé par défaut) en bas du bloc, sans rien écrire dans les données —
  table `dismissed_actions`, tri par `splitDismissed()`, détail dans `data-model.md`. Une ligne
  classée sort aussi des compteurs de la barre de navigation. Le bouton **ne dit pas « fait »** :
  il dit « je m'en occupe ailleurs », et `↩ Reopen` la remonte.
- **« Waiting on you » (2026-09-03) :** demandes ouvertes **+ résas provisoires** triées par **silence**, avec « ce qu'ils veulent » sur chaque ligne. Calculé par `computeFollowUps()` (`utils/followUps.ts`) dans le même `.then()` que les pending actions — **sur les mêmes lignes, zéro requête de plus**. Un clic ouvre la demande (Requests) ou la résa (wizard).
- ⚠️ Les deux blocs sont complémentaires, pas redondants : **une échéance n'est pas un silence**. Le dossier qui s'est tu ne déclenche aucune règle d'échéance.

### `PlanningView` *(rendu comme page)*
- **Route :** `'planning'`
- **Fichier :** `components/planning/PlanningView.tsx`
- **Hooks :** useAccommodations, useRooms, useBookings, useBookingRooms, useBookingParticipants, useLessons, useDayActivities, useInstructors, useClients, useEquipment, useEquipmentRentals, **useBookingDrag, useTable<HouseRental>, useTable<PriceItem>**
- **State :** `seasonYear`, `currentTab: 'planning'|'lessons'|'now'|'forecast'`, drag state, **draftMoves (Map), showValidateModal, lessonView, weekStart**
- **Sub-tabs :**
  - `planning` → grille avec BookingBars (draggable)
  - `lessons` → `LessonWeekView`
  - `now` → `NowView` (dining events)
  - `forecast` → `ForecastView`
- **Mutations :**
  - **Drag/resize booking** → Draft mode with validation modal, then bulk apply
  - Lesson/activity/rental CRUD → direct Supabase
- **Important :** Drag operations use draft map, not direct updates. Validation modal before commit.

### `BookingsPage`
- **Route :** `'bookings'`
- **Hooks :** useClients, useBookings, useBookingRooms, **useBookingRoomPrices**, useBookingParticipants, useAccommodations, useRooms, **useTable<HouseRental>**, **useTaxiDrivers**
- **State :** `showWizard`, `wizardStep (1-6)` (not 0-5), `wizardData`, `editingBooking`, `selectedBooking`
- **Wizard steps (1-6):** 1. Client → 2. Stay → 3. Guests → 4. Transport → 5. KiteCenter → 6. Payment
- **Étape 1 — « How did you hear about us? » (2026-09-03) :** même liste `enquiry_sources` que les
  deux formulaires publics, + « Other » et sa ligne libre. Elle manquait, et c'était **la** raison
  pour laquelle la statistique d'origine affichait « Unknown » pour la majorité des clients.
  Écrit en deux temps : le libellé dans `referral_source` avec le reste, puis `source_id` par un
  **UPDATE séparé** — une statistique ne doit jamais pouvoir empêcher une réservation d'exister.
- **Origine (2026-09-03) :** la page lit `useTable<Enquiry>('enquiries')` en lecture seule.
  `originOf(bookingId)` = la demande dont la résa est issue (`enquiries.booking_id`) → pastille
  **📣** dans la liste (tableau desktop **et** cartes mobiles) et **`EnquiryOriginPanel`** en
  tête de l'étape 1 : message d'origine, qualification, notes datées. **Lecture seule** — les
  notes restent sur la demande, elles ne sont jamais recopiées.
- **Dépliage des invités (2026-09-04) :** le compteur d'invités de la colonne « Stay » (`4G`) est
  un **bouton** : il déplie sous la ligne la liste des `booking_participants` — prénom, niveau
  kite, passeport (ou **« no passport number »** en ambre), note individuelle. **Un seul à la
  fois** (`openGuestsId`). Répété sur les **cartes mobiles** (« 👥 4 pax ▼ »). Vient de l'onglet
  Options → « Bookings & Guests », supprimé le même jour.
- **⚠️ complétude — `utils/bookingCompleteness.ts` (testé) :** `getMissingFields` décide la
  pastille ⚠️ **et** les filtres Complete/Incomplete. Champs : `room`, `participants`,
  **`passports`**, `arrival_time`, `visa_dates`, `taxi_time`. La règle passeport ne se déclenche
  que s'il y a au moins un invité (sinon `participants` dit déjà tout) et traite une **espace
  comme vide**. Les cartes mobiles rendent la liste des manques en toutes lettres — elles
  n'affichaient **aucun** ⚠️ avant le 2026-09-04.
- **Step 2 (Stay) :** Bandeau rouge si `check_in >= check_out` (Next désactivé). **Full house** = ligne de prix unique (défaut 100€, split 50/50 entre les 2 chambres en interne).
- **Step 3 (Guests) :** Gère `booking_participants` — réconciliation au save (update en place des voyageurs gardés, insert des nouveaux, delete seulement des retirés : les ids restent stables, les cours/locations pointent dessus). Auto-ajoute le client principal si aucun participant saisi (nouveaux bookings).
- **Step 4 (Transport) :** Si taxi arrivée/départ coché → sélecteur **chauffeur optionnel** (`taxi_driver_id`). Pré-assigne le chauffeur + ses `default_*` aux trajets auto-créés. Nouveaux bookings uniquement.
- **Step 5 (KiteCenter) :** Si `num_center_access > 0` → champ **tarif center access** (`center_access_rate`, €/jour, pré-rempli depuis `price_items.center_access`).
- **Édition (2026-12-25) :** bouton **Save à toutes les étapes** ; `handleSave` reçoit le formulaire tel qu'ouvert (`opened`) et n'écrit que les différences (`utils/bookingEdits.ts`) — sauf après un enregistrement partiel (`savedInPart`), où il réécrit tout. Un trajet taxi n'est créé que si la case vient d'être cochée ou via « Create transfer » (`shouldCreateTransfer`) : un trajet absent est souvent voulu (supprimé, partagé).
- **Save (nouveaux bookings, isNew=true) :**
  1. Upsert client → upsert booking → réconciliation `booking_participants` (ids stables) → delete+insert booking_rooms → delete+insert booking_room_prices
  2. Si « Amount already paid » dépasse la somme des `payments` déjà enregistrés → insert `payments` de la différence (`method:'transfer'`, `is_verified:false`, note "Auto-created…"). Rien n'est stocké sur la résa (`amount_paid` supprimée 2026-10-19d). Une résa annulée : proposition de supprimer ses taxis à venir, jamais de recréation.
  3. Trajets taxi : si chauffeur pré-assigné → trajets avec ses tarifs + statut `confirmed` ; sinon prix 0 + statut `needs_details`. `taxi_arrival` → `aero-to-center`@check_in ; `taxi_departure` → `center-to-aero`@check_out

### `ClientsPage`
- **Route :** `'clients'`
- **Props :** `{ onNavigate, initialClientId?, onClientOpened? }` — les deux derniers sont la
  cible de ⌘K : la fiche s'ouvre toute seule, puis la demande est rendue au parent.
- **Hooks :** useClients, useBookings, useBookingParticipants, useLessons, **useClientDossier**
- **State :** `searchTerm`, `filterLevel`, `filterNationality`, `filterSeasonId`, `selectedClient`, `detailTab`
- **Features :** Recherche/filtres, **tiroir = le dossier de la personne**. (Import CSV supprimé 2026-07-06 — remplacé par le formulaire public.)
- **Onglets du tiroir (2026-09-03) :** `Timeline` (défaut) · `Info` · `Bookings`
  - **`Timeline`** → `components/clients/ClientTimeline` : tout ce qui est arrivé à cette
    personne dans une seule colonne (demande + message d'origine, notes datées des **deux**
    tables, soumissions, résas, séjours, paiements, documents envoyés, transferts, activités),
    plus le **champ de note unique** en haut et un « Last activity X days ago ».
  - ⚠️ **`Bookings` lit `payments`**, plus `bookings.amount_paid` (cache non fiable), et
    **affiche l'argent non vérifié à part** au lieu de l'additionner.

### `TaxiPage`
- **Route :** `'taxis'`
- **Hooks :** useTaxiTrips, useTaxiDrivers, useBookingParticipants, useTable<BookingRef>, useTable<TaxiPricingDefaults>, useTable<SharedLink>, **useTable<TaxiManagerPayment>**
- **State :** `tab: 'planning'|'finance'|'drivers'`, `planningView: 'kanban'|'list'`, `viewingDriverId`
- **Onglets :**
  - `planning` → Kanban/List views for trip management
  - `finance` → Manager payment history and summaries
  - `drivers` → Grid de cartes → sélection → `DriverStatementPanel`. Form chauffeur inclut les **tarifs par défaut** (`default_price_eur` / `default_driver_mzn` / `default_manager_mzn`).
- **Panneau résa (ⓘ) — 2026-11-08 :** chaque trajet lié à une résa porte un ⓘ (tableau, cartes mobile, kanban) qui ouvre `BookingPeekPanel` sans quitter la page : à droite dès `md` (la liste reste à côté, un autre ⓘ change de résa, le même ⓘ referme), en bas sur téléphone avec flèches ‹ › dans l'ordre de la vue qui l'a ouvert. Montre séjour, chambres, voyageurs, transferts demandés ; **corrige** heures de vol, bagages/boardbags et `bookings.notes`. Le trajet garde SES valeurs : après enregistrement, le panneau **propose** trajet par trajet (heure décalée d'autant que le vol — `utils/taxiBookingSync.ts`, testé —, bagages), jamais en silence ; trajets « Payé » et legs Maputo exclus. Garde « modifications non enregistrées » sur changement de résa/onglet/fermeture. « Open booking → » = même mécanique que Planning (`setPendingEditBookingId`). `bookings` y est lu avec `TaxiBookingRef` (notes, heures, flags taxi, children_count).
- **DriverStatementPanel :** trips passés/à venir, KPIs MZN, section share link (génère `shared_link` type `'driver'`, params `{ driver_id }`)
- **Modèle financier :** Client paie `price_eur` (EUR fixe par trajet), driver `price_driver_mzn`, manager `margin_manager_mzn` (MZN). **Taux UNIQUE GLOBAL** (`taxi_pricing_defaults.eur_mzn_rate`, réglé dans Management) — plus de taux par trajet. Marge centre affichée par trajet (`computeTaxiMarginEur`). Plus de bandeau migration `schemaOutdated`.

### `EquipmentPage`
- **Route :** `'equipment'`
- **Hooks :** useEquipment, useEquipmentRentals
- **Features :** Inventaire, badges condition, compteur usage, CRUD

### `DocumentsPage`
- **Route :** `'documents'`
- **Hooks :** useBookings, useBookingRooms, useBookingParticipants, useRooms, useAccommodations, useAgencies, **usePayments** *(colonne Deposit)*, useTable<SharedLink>, useDocumentSections('travel_guide') + ('welcome_guide')
- **State :** `tab: 'overview'|'visa'|'summary'|'guide'|'welcome'|'templates'`, `guideSections`/`welcomeSections` (copies de travail nullables, init depuis DB), `templatesDoc: 'travel'|'welcome'`, `emailLogs`, `logsRefresh`, `sending: EmailLogType|null`, + le state propre à Overview (`overviewSearch`, `overviewLang`, `selectedCells`, `overviewLogs`, `bulkBusy`, `showPast`)
- **Onglets :**
  - `'overview'` ⭐ **(onglet par défaut, et le vrai plan de travail — absent de cette doc jusqu'au 2026-09-03)** :
    **une ligne par réservation active, une colonne par document** (`DOC_TYPES` : Confirmation,
    Visa Letter, Travel Guide, Welcome Guide, **Client Account**, **Update Form**). On coche des
    cellules puis on **envoie en lot** ou on **marque comme envoyé** (`bulkBusy` porte la
    progression). L'état de chaque cellule vient du **dernier `email_log`** de ce couple
    (booking, type) — `overviewLogs` est trié du plus récent, le premier vu gagne.
    - `client_account` / `update_form` **créent leur lien à la première utilisation** (👁 ouvre,
      ⧉ copie) ; un lien désactivé propose « ⚠ Reactivate ».
    - **« ⚠ no email on file »** sous le nom quand le client n'a pas d'adresse — l'envoi en lot
      ne peut rien pour lui, et le dire dans la grille évite un échec silencieux.
    - Langue FR/EN/ES pour Confirmation / Travel / Welcome ; **la lettre de visa est toujours en
      portugais** (c'est l'administration qui la lit).
    - **Colonne `Arrival`** (`stayState`) : `here now` / `tomorrow` / `in N d` / `done`. Ambre à
      une semaine ou moins — une case vide n'est en retard que par rapport à une arrivée.
    - **Colonne `Asked`** (`askedState`) : le seul fait de la ligne que gui **écrit**. Un clic pose
      `bookings.deposit_requested_at = now()`, un second l'efface. **Rien n'est envoyé** : la
      demande part par WhatsApp, mail perso ou de vive voix — aucun canal que l'app contrôle ne la
      porte, et une colonne qui prétendrait le contraire mentirait. Horodatage et pas booléen : la
      case passe à l'**ambre au bout de 14 jours** sans argent reçu (`DEPOSIT_CHASE_DAYS`), et
      c'est là tout l'intérêt du marqueur — « demandé » seul a l'air fait, « pas payé » seul a
      l'air pas encore traité, seul le couple dit qu'une relance traîne depuis trois semaines.
      Migration `2026-09-05b_deposit_requested.sql` — **le code tourne sans** (`select('*')`, donc
      colonne absente = champ absent : la case lit « pas demandé » et le clic nomme le fichier).
    - **Colonne `Deposit`** (`depositState`, `client/src/utils/documentsOverview.ts`) : lecture
      seule, calculée depuis `payments`. Vert = un paiement coché `is_deposit` ; **ambre = de
      l'argent est arrivé mais aucun paiement n'est coché Deposit** (la case s'oublie — l'app ne
      décide pas à la place de gui, elle signale) ; gris = rien. Remises exclues, paiements
      « à vérifier » comptés. ⚠️ **Rien en base n'enregistre que l'acompte a été *demandé*** —
      seul `payments.is_deposit` existe. Se corrige dans Accounting → Bookings, pas ici.
    - **Clic sur un en-tête de colonne** = sélectionner/désélectionner toute la colonne
      (`toggleColumn`), limité aux lignes affichées et aux cellules réellement cochables :
      `client_account`/`update_form` sans lien actif dessinent un bouton, pas une case.
    - **Les séjours terminés sont masqués par défaut** (`showPast`, bascule « Show past stays
      (n) ») : le tri est croissant sur `check_in`, donc avec tout l'historique la page s'ouvrait
      sur 2025 et les prochains arrivants étaient tout en bas.
    - En-tête et colonne client **collants** : le conteneur porte `max-h-[70vh] overflow-auto` —
      `position: sticky` se résout contre le conteneur de défilement le plus proche, et un
      conteneur sans hauteur ne défile jamais. La bordure basse est sur chaque `<th>`, pas sur
      le `<tr>` (une ligne ne colle pas).
    - Le shell de la page est en `max-w-[1700px]` (et non `max-w-6xl`) : 9 colonnes, et
      « Formulaire de mise à jour » fait à lui seul ~170 px. Les autres onglets gardent leur
      `max-w-3xl` interne.
    - Ne liste que `activeBookings` : pour une résa annulée, passer par les onglets dédiés.
  - `'visa'` → lettre visa (portugais) : sélecteur booking, aperçu dates/guests, Generate PDF + Send email
  - `'summary'` → confirmation réservation : booking, langue (FR/EN/ES), Generate PDF + Send email. **Bloc « Votre commande » (2026-11-08, demande gui)** : ce qui est commandé, ligne par ligne à prix ferme — chambres (type + nuits × prix figé), séjour externe, chaque vrai trajet taxi (date, heure, prix), activités, center access, extras (un pack vendu d'avance **se saisit en extra**, gui) — puis Total commandé / Remise / Déjà réglé (vérifié seulement) / Reste à payer (≥ 0) et la mention « cours, locations, repas pris sur place s'ajoutent au compte client ». Ce que paie une agence : « Inclus via <agence> », sans prix, hors total ; bungalow payé au propriétaire et activité payée au prestataire : idem ; center access à 0 € sur une résa d'agence (F&F facture le gardiennage) : « Inclus via <agence> ». San Martinho = « autre compta » (gui) : la ligne dit où il dort, « Géré par San Martinho », sans prix ni total — sauf `total_sell_price` > 0 (alors facturé, comme le compte client) ; une chambre SM sans séjour saisi s'affiche quand même (dates de la résa). Calcul `utils/bookingOrder.ts` (testé), rendu **unique** `utils/bookingOrderHtml.ts` partagé PDF + email. Encadré de contrôle sous « Generate PDF » : lignes à 0 €, argent non vérifié. PDF/envoi grisés tant que les 15 listes ne sont pas chargées. *Avant* : seul `amount_paid` (02/08 → 08/11), le total d'alors était une estimation saisie à la main.
  - `'guide'` → guide voyage (avant le séjour) : toggles sections + édition, SaveBar, envoi standalone (PDF + email)
  - `'welcome'` → **Welcome Guide** (infos sur place : wifi, repas, eau, élec, programme…) : même structure que `'guide'`, type email `welcome_guide`. **Encadré « Votre compte en ligne » (2026-11-07)** en tête du guide (PDF + email, envoi seul ou en lot) avec le lien Client Account de la résa : `welcomeAccountUrl()` réutilise le lien actif, **le crée s'il n'existe pas**, et omet l'encadré si le lien est désactivé ou expiré (jamais réactivé en douce). Textes : `WELCOME_ACCOUNT_BOX` (`data/welcomeGuide.ts`), hors sections éditables. L'aperçu Templates montre l'encadré avec un faux lien.
  - Sauts de ligne des sections (Travel, Welcome, confirmation) : `guideTextHtml()` (`data/travelGuide.ts`) les convertit en `<br>` — avant le 2026-11-07, les paragraphes saisis dans l'éditeur se collaient en un seul bloc dans le PDF et l'email.
  - `'templates'` → éditeur contenu de base (toutes langues) avec **switcher Travel/Welcome**, SaveBar, 3 boutons Preview PDF (FR/EN/ES)
- **Sauvegarde templates (depuis 2026-07-09) :** DB `document_templates` via `useDocumentSections` — édition en brouillon local, **bouton Save explicite** (SaveBar : dirty par comparaison JSON avec `saved`, Cancel = retour au dernier état sauvé). Si table vide (`saved === null`) : fallback localStorage legacy `bkc_guide_sections` (travel) ou `defaultWelcomeGuideSections` (welcome) + bandeau « Not stored in the database yet » ; le premier Save sème la table.
- **PDF :**
  - `printVisaLetter(booking, participants)`
  - `printBookingSummary(booking, order, lang, sections, participants)` — `order` = `buildBookingOrder()`
  - `printTravelGuide` / `printWelcomeGuide` `(booking|null, lang, sections)` — `null` pour preview sans booking
- **Email system :** via Edge Function `send-email` (proxy Resend)
  - `SendEmailRow` : champ email pré-rempli depuis `client.email` + bouton Send + `EmailHistory` (3 derniers envois)
  - Types : `visa_letter`, `booking_confirmation`, `travel_guide`, `welcome_guide`
  - Logs fetchés par booking, refresh via compteur `logsRefresh` (incrémenté après envoi réussi)

### `AccountingPage`
- **Route :** `'accounting'`
- **Hooks :** 21 hooks (useAccommodations, useHouseRentals, useBookings, useBookingParticipants, useClients, useRooms, useBookingRooms, useBookingRoomPrices, useExternalAccommodations, useExternalAccommodationBkgs, useDiningEvents, useLessons, useInstructors, useEquipment, useEquipmentRentals, useTaxiTrips, useActivityBookings, useActivityPayments, useSeasons, usePayments, + états mutables)
- **State :** `tab: 'dashboard'|'bookings'|'instructors'|'houses'|'palmeiras'|'agencies'|'associates'|'cashflow'|'expenses'|'events'|'unverified'`
- **Onglet 👥 Associates (2026-10-11)** — `AssociatesTab.tsx` : une carte par associé (solde au centime, 4 lignes de
  décomposition, journal daté), phrase d'écart 50/50, période All time / Season, « + Add transfer ». Seuls les
  virements se suppriment ici ; un paiement client se modifie dans Bookings (« Received by »), une dépense dans
  Expenses (« Paid by »). Une seule mise en page qui se replie (pas de double rendu tableau/cartes). Tant que la
  migration 2026-10-11b n'est pas passée : message « run the migration », sélecteurs cachés.
  Cash Flow a une colonne « Associates » ; le Dashboard une ligne « Taken by associates » (masquée sans mouvement).
- **Dashboard — rangée « volume » en tête (2026-09-19)** : réservations, voyageurs,
  nuits vendues, transferts taxi, juste sous le sélecteur de période, **avant** les
  euros. Un seul calcul pur, `computeVolumeTotals` (`utils.ts`, testé), au même
  périmètre que l'argent (annulées exclues, trajets sans résa inclus) : les deux
  rangées se divisent l'une par l'autre sans piège.
  ⚠️ **« Nuits vendues » = nuitées client** (`Σ participants × nuits`), décision gui —
  pas des nuits-chambre : la résa #34 (90 nuits, aucune chambre attribuée) pèserait 0.
  La tuile écrit sa définition sous le chiffre, et **voyageurs comme nuits se lisent
  sur `booking_participants`** : une résa sans liste compte 0 et déclenche l'alerte
  ambre « N bookings with no guest list » — jamais un 1 supposé.
- **Onglet Expenses — la période est UNIQUE pour les deux vues** (Liste et Résumé),
  au-dessus du bascule, défaut « tout le temps ». Avant le 2026-09-19 elle
  n'appartenait qu'au Résumé, qui démarrait sur la saison pendant que la Liste
  montrait tout : deux totaux à un clic l'un de l'autre, **1748 € d'écart** sur TEST,
  et rien pour dire que ce n'était pas la même période. Les deux vues partent
  maintenant de `periodExpenses`, et **chaque total affiche le nom de sa période** —
  un chiffre de cet écran ne doit jamais être lisible sans savoir ce qu'il couvre.
- **Pattern :** objet `sharedData` + objet `handlers` passés aux sous-composants
- **Mutations :** state local optimiste + appel Supabase fire-and-forget
- **Onglet "⚠️ To Verify"** — liste les `payments` où `is_verified=false`. Badge count sur l'onglet.

### `ManagementPage`
- **Route :** `'management'`
- **Hooks :** useInstructors, useLessons, useTable<PriceItem>, useTable<TaxiPricingDefaults>,
  useTable<SharedLink>, useBookings *(uniquement pour le formulaire de lien partagé, qui choisit
  une résa par son numéro)*
- **State :** `tab: 'instructors'|'houses'|'pricing'|'seasons'|'sources'|'agencies'|'links'|'database'`
- **Onglets (8) :** Instructors CRUD, Accommodations, Pricing (rates / reference / kruger),
  Seasons, Sources, Agencies, Shared links, Database
- ⚠️ **L'onglet « Bookings & Guests » a été supprimé le 2026-09-04.** Sa recherche était plus
  faible que celle de `BookingsPage` (qui cherche aussi l'email et les **passeports des
  participants**) et ses 3 compteurs redisaient les filtres. La seule chose qu'il faisait seul —
  **lire la liste des personnes** — a déménagé dans `BookingsPage`. Ne pas le recréer : ce serait
  un endroit de plus où chercher la même information.
- **Pricing — deux natures de lignes (2026-07-30)** : celles qui portent un `billable_type`
  **facturent** (badge « 🔒 bills … ») → nom, catégorie et lien verrouillés, suppression
  interdite, **seul le prix reste éditable** ; les autres sont un catalogue libre. Un poste
  facturable sans tarif s'affiche en rouge « no rate configured, billed 0€ ». Le sélecteur
  « Applies to » ne propose que les postes encore libres, donc l'index unique en base ne
  peut plus être heurté par l'écran.
- **5 sections** : Lessons, Rentals, **Meals**, **Center access**, Activities. Les deux du
  milieu sont nées le 2026-07-30 : ces montants vivaient dans le code (repas 0 € à retaper,
  accès centre 5 €/jour). Activities reste un catalogue libre — **aucun calcul ne le lit**,
  les prix d'une activité se saisissent sur la réservation d'activité.
- ⚠️ `CATEGORY_BILLABLES` duplique le CHECK de la base (`price_items_billable_category_chk`)
  — les deux doivent bouger ensemble.
- **Shared links :** formulaire manuel pour types `forecast`, `taxi`, `client`, **`booking_form`**.
  `driver` et `activity_provider` exclus (créés depuis leurs pages dédiées). `booking_form` = lien public du formulaire d'inscription (un seul suffit).
- **`LINK_TYPE_LABELS`** : utilisé pour afficher le type dans la liste, inclut les 6 types.

### `SubmissionsPage`
- **Route :** `'submissions'` — nav item "Submissions" 📝 avec **badge bleu** = nombre de soumissions `pending`.
- **Hooks :** `useTable<FormSubmission>('form_submissions', { order: 'submitted_at', ascending: false })`
- **But :** File de validation des soumissions du `BookingFormPage`.
- **State :** `tab: 'pending'|'approved'|'rejected'` (défaut pending), `openId` (ligne dépliée).
- **Détail (`SubmissionDetail`, module-scope) :** affiche tout le `payload` (trip + transferts taxi avec date/heure, logistics, crew, contact urgence, waiver). Champs date `check_in`/`check_out` Bilene **pré-remplis** (`utils/bileneStay.ts` `proposedStay` : dates de transfert d'abord, sinon arrivée + `nights_bilene`) et **éditables** avant création ; badges orange `StayIssues` si check-in/out ≠ transferts, nuits tapées ≠ dates, sortie pays avant check-out (sortie plus tardive = info grise). Mêmes badges sur « Apply to booking » (2026-11-25, cas #029).
- **`bookings.notes` (2026-09-03) :** ne reçoit plus que « Single beds requested: N » — le seul
  élément sans colonne. Le reste (origine du formulaire, transferts, attribution, message
  d'origine) a un vrai foyer : voir `BACKLOG.md` § Parcours, D.2.
- 🔴 **Trajets taxi (2026-09-03) :** créés à `payload.transfer_to_*` (date **et** heure données
  par le visiteur), plus au check-in + heure de vol. La bonne réponse n'existait que dans une
  phrase des notes.
- ⚠️ **« Create booking » réutilise un client existant** (2026-09-03) au lieu d'en créer un
  systématiquement : `utils/clientIdentity.ts` — `enquiry.client_id` d'abord, puis **email
  exact**, jamais un nom. Les champs vides sont complétés (`blanksToFill`), rien n'est écrasé.
  Le panneau **annonce avant le clic** (« Files under the existing client … » / « Creates a new
  client »).
- **« Create booking » :** crée séquentiellement `clients` (nom splitté, email, phone, emergency_*, `import_id = submission.id`) → `bookings` (status `provisional`, `visa_entry/exit_date` = dates pays, `check_in/out` confirmés, taxis, `couples_count`=double_beds, `has_travel_insurance`, `waiver_accepted_at`/`waiver_version`, `referral_source`, transferts + lits simples dans les **notes**, `import_id`) → `booking_participants` (1/voyageur). Puis soumission → `approved` + `created_booking_id`. **Anti-doublon** : bouton désactivé si `created_booking_id` déjà set.
- **« Reject » :** soumission → `rejected`.

### `ActivitiesPage`
- **Route :** `'activities'`
- **Hooks :** useActivityProviders, useActivityBookings, useActivityPayments, useBookingParticipants, useTable<BookingRef>, useTable<SharedLink>
- **State :** `tab: 'providers'|'bookings'`, `viewingId`, `showProviderForm`, `editingProvider`, `filterProvider`
- **Onglet Providers :** grille de cartes → sélection → `ProviderPanel` avec KPIs financiers, liste bookings, liste paiements, share link
- **Onglet Bookings :** tableau de tous les bookings filtrables par prestataire
- **ProviderPanel :** CRUD bookings + paiements, section share link (génère `shared_link` type `'activity_provider'`, params `{ provider_id }`)
- **show_prices toggle :** sur le form provider, contrôle la visibilité de l'onglet Accounting sur la page publique
- **Formulaires module-scope :** `ProviderForm`, `BookingForm` (avec participant picker), `PaymentForm`

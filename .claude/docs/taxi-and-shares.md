# Pages partagées & système de liens (`shared_links`)

> **Doc de référence** pour tout ce qui touche aux pages publiques (accès par `?share=<token>`, sans login) et au taxi. Lis ça avant de toucher à une page partagée. Sécurité des données : voir **`security-rls.md`**.

## Les types de liens partagés

`SharedLinkType` (dans `types/database.ts`) **ET** l'enum Postgres `shared_link_type` doivent rester synchronisés (cf. runbook plus bas).

| type | Page (`App.tsx` dispatch) | `params` | Label UI (`LINK_TYPE_LABELS`) |
|------|---------------------------|----------|-------------------------------|
| `forecast` | `ForecastSharePage` | — | Forecast Lesson/Rent — montre le **plan** (`planned_lessons`/`planned_rentals`, migration 2026-10-10c), plus Daily |
| `taxi` | `TaxiSharePage` | — | **Public Taxi Schedule** |
| `client` | `ClientSharePage` | `booking_number` | Client Account |
| `driver` | `DriverSharePage` | `driver_id` | **Taxi Driver Schedule** |
| `taxi_manager` | `TaxiManagerSharePage` | — (un seul manager, Geraldo) | **Taxi Manager GERALDO schedule** |
| `activity_provider` | `ActivityProviderSharePage` | `provider_id` | Activity Provider |
| `booking_form` | `BookingFormPage` | — | Public Booking Form |
| `restaurant` | `RestaurantSharePage` | — | Hotel Restaurant Planning |
| `partner_hotel` | `PartnerHotelSharePage` | `hotel_id` | Partner Hotel (Maputo) — créé depuis l'onglet de l'hôtel dans /activities (exclu du form Options, comme `activity_provider`) |
| `walkin` | `WalkInSharePage` | `client_id` | **Walk-in Client Visits** — « mes venues » d'UN client : heures, prix, paiements, reste à payer, par venue day-visitor (EN/FR/PT). **Créé depuis la fiche client** (🔗 Copy "my visits" link, réutilise le lien actif) ; exclu du form Options. Policies = SES venues `kind='day_visitor'` seulement (fonction `share_walkin_booking_ids()`), jamais ses séjours ; `instructor_rate` reste fermé. Migrations `2026-10-10e` (enum, seule) puis `2026-10-10f` (policies). |
| `instructor` | `InstructorSharePage` | `instructor_id` | **Instructor Hours** + onglet **Students** (2026-12-04 : point par élève avant départ, RPC `instructor_students()`) — heures par jour (private / group / supervision), mois courant par défaut + navigation mois + vue saison. **Heures seulement, aucun montant.** EN/FR/PT. Lit `lessons` (colonnes déjà grantées, `instructor_rate` reste révoqué) ; policy = ses cours uniquement. Saison = 1 sept → 31 août dérivée du calendrier (la table `seasons` est admin-only). Migrations `2026-10-10a` (enum, seule) puis `2026-10-10b` (policy). Paie/avances : volontairement **pas** exposées (décision gui 2026-10-10, « plus tard »). |

**`restaurant` (ajouté 2026-07-02)** : timeline mensuelle en lecture seule pour la **manager du restaurant de l'hôtel** — une ligne par booking (nom client + chegada/partida), statuts confirmed (vert) / provisional (ambre), annulés exclus, cap foncé 🧳 sur le jour de départ + bandeau « Próximas partidas » (3 jours). Objectif : savoir **qui part quand** pour encaisser les notes du restaurant avant le départ. PT défaut + toggle EN (réutilise `usePref`/`Segmented` de `taxiShareUI` + `TAXI_LANGS`, dico local dans la page). Ne lit que `bookings` (id, booking_number, check_in, check_out, status) + `clients` (identité) — déjà anon-readable, **aucune nouvelle policy**. Migration : `2026-07-02_restaurant_share_type.sql` (enum).

## Où se créent les liens

- **Point central = Options → onglet Shared Links** (`ManagementPage`, tab `links`). On y crée TOUS les types (sauf `activity_provider` qui a son propre flux). Voir [[feedback_shared_links_central]]. Form : choix du type, + sélecteur conditionnel (booking par **nom ou numéro** pour `client`, **driver dropdown** pour `driver`). Liste **groupée par type** en sections repliables, bouton expand/collapse all, nom du client affiché sur les liens `client`.
- **Raccourcis contextuels** (coexistent) : bouton « share link » sur la carte chauffeur (`DriverStatementPanel`) et sur le provider d'activité (`ActivitiesPage`).

## Les 3 pages partagées TAXI

Toutes en **PT par défaut + toggle EN** (chauffeurs/manager mozambicains), via le dico commun.

| Page | Fichier | Public | Contenu | Montre l'argent ? |
|------|---------|--------|---------|-------------------|
| Public Taxi Schedule | `pages/TaxiSharePage.tsx` | staff / affichage | tous les trajets par jour, **places libres** (`seats − nb_persons`, « — » si pas de chauffeur), trajets non assignés en rouge ; **n° de vol** des trajets aéroport avec lien de statut (2026-11-08, lecture `bookings` séparée : avant la migration 08b seule elle échoue) | ❌ aucune |
| Taxi Driver Schedule | `pages/DriverSharePage.tsx` | 1 chauffeur | ses trajets + son MZN, bloc « O meu dinheiro » (gagné/à venir/total) | seulement `price_driver_mzn` |
| Taxi Manager GERALDO | `pages/TaxiManagerSharePage.tsx` | Geraldo | **2 onglets (2026-11-09)** : **🚕 Viagens** (défaut) = trajets à venir par jour, badge « sem motorista », vol, bouton 📲 WhatsApp par trajet et par jour (message **sans montant**, `utils/taxiDispatch.ts`, testé) ; **📋 Resumo** = la page d'origine : tous trajets **managés** + résumé par chauffeur + ses finances (comissão − adiantamentos = saldo) + historique paiements | `margin_manager_mzn` (Resumo seulement) ; **2026-11-26 : bouton « ＋ Atribuir motorista »** sur un trajet à venir SANS chauffeur (modale → `manager_assign_driver`, voir security-rls.md) ; lien expirant fin mars 2027, à renouveler chaque saison |

**Infra i18n/UI partagée :**
- `data/taxiShareI18n.ts` — dico PT/EN (`tr.key[lang]`) + helpers `tripTypeLabel`, `statusLabel`, `fmt`, `mzn`, `formatTripDate` ; types `TaxiLang`, `DateMode`, `ViewMode`.
- `pages/taxiShareUI.tsx` — `usePref` (préférence localStorage : langue, vue, date) + `Segmented` (toggle blanc sur header bleu).

## Conventions taxi à connaître

- **Taxi privé** : `margin_manager_mzn === 0` ⟹ trajet hors-manager (Geraldo ne touche rien, ne le voit pas). Décidé **par trajet**, pas de flag. Badge « 🔒 Private » dans les vues admin List/Kanban. Détail sur le champ `TaxiTrip.margin_manager_mzn` (`types/database.ts`) et [[security_anon_rls_exposure]] non concerné.
- **`taxi_drivers.seats`** : capacité du véhicule (défaut 3), éditable dans le form chauffeur (onglet Drivers). Sert aux « places libres » de la Public Taxi Schedule.
- **Filtres du Planning** (2026-10-16, `components/taxi/TaxiTripFilters.tsx`) : état dans `TaxiPage`, commun à la Liste et au Kanban (période Today/Tomorrow/This week/Upcoming par défaut/All/jour/plage, statut, type, recherche client·n° résa·chauffeur·notes, « To handle » = à venir sans chauffeur / needs details / 0 € hors agence, privés, facturés agence). Le récap de la Liste suit les filtres. Filtre chauffeur : Liste seulement.
- **Tarif standard Aéroport ↔ Bilene** (2026-10-16) : 120 € client / 6500 MZN chauffeur / 1000 MZN manager → centre 900 MZN.
- **Tarifs nouveau trajet** : hérités de `taxi_pricing_defaults` (singleton ; les requêtes trient `updated_at desc` pour éviter les doublons → bug prix 8000€, cf. [[bug_taxi_trip_price]]).
- **Modèle financier** : client paie `price_eur` (EUR), chauffeur `price_driver_mzn`, manager `margin_manager_mzn` (MZN). Taux global `taxi_pricing_defaults.eur_mzn_rate`. Marge centre = `computeTaxiMarginEur`.

## 🔧 RUNBOOK — Ajouter un nouveau type de page partagée

Tous ces points sont nécessaires (on a déjà oublié l'enum une fois → erreur `invalid input value for enum shared_link_type`) :

1. **`types/database.ts`** : ajouter la valeur à `SharedLinkType`.
2. **Migration SQL** : `ALTER TYPE shared_link_type ADD VALUE IF NOT EXISTS '<nouveau>';` (à lancer SEULE, hors txn) + refléter dans `schema.sql`. **Appliquer TEST puis PROD.**
3. **La page** : `pages/XxxSharePage.tsx` (props depuis `sharedLink.params` si besoin).
4. **`App.tsx`** : importer + ajouter `if (sharedLink.type === '<nouveau>') return <XxxSharePage … />` dans le bloc share (avant le check session).
5. **`ManagementPage.tsx`** : ajouter au `LINK_TYPE_LABELS` (icône + label). Si la page a besoin d'un `param`, ajouter le champ conditionnel dans le form + le passer dans `handleCreateLink` (`params.xxx`). Retirer le type du `.filter(...)` d'exclusion si présent.
6. **RLS** : si la page lit des tables en anon → policy(ies) `anon` + **suivre la checklist de `security-rls.md`** (jamais `USING(true)` sur du sensible sans réflexion ; privilèges colonne si besoin).
7. **Cette doc** : mettre à jour le tableau des types.

## 🔧 RUNBOOK — Ajouter un champ à une page partagée

1. Colonne en base (migration + `schema.sql`) si nouveau champ.
2. Type TS (+ `types/canary.ts` si l’entité y figure, sinon build TS strict casse).
3. Form admin de l'entité (pour saisir la valeur).
4. La page partagée + le dico `taxiShareI18n.ts` (clé PT/EN) si texte visible.
5. ⚠️ Si la table est restreinte par colonne pour anon (`clients`, `booking_participants`) → ajouter la colonne au `GRANT SELECT (...)` ET au `.select()` de la page. Voir `security-rls.md`.

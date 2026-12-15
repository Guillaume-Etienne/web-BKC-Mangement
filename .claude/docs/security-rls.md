# Sécurité & RLS — accès `anon` et pages partagées

> **À lire avant de créer une page partagée OU d'ajouter une policy `anon` dans `schema.sql`.**
> Ce fichier explique ce qui est exposé publiquement, pourquoi, et la checklist pour ne pas créer de fuite.

## Le modèle de sécurité en une phrase

L'app n'a **pas de serveur** : le front React parle directement à Supabase avec la **clé `anon`**, qui est **PUBLIQUE** (livrée dans le bundle JS, récupérable par n'importe qui). La seule protection des données = **les policies RLS**. Donc :

> ⚠️ **Une policy `FOR SELECT TO anon USING (true)` rend TOUTE la table lisible par TOUT LE MONDE sur Internet**, pas seulement par les pages de l'app.

## Cause racine (la leçon à retenir)

Le filtre `.eq('booking_id', id)` dans le code des pages partagées **n'est PAS une sécurité** : c'est l'app qui *demande poliment* une ligne. La base, elle, applique la RLS. Si la policy est `USING (true)`, n'importe qui peut ignorer le filtre de l'app et tout lire via l'API. **La règle de filtrage doit vivre dans la base (RLS / privilèges colonne / Edge Function), jamais seulement dans le `.select()` côté client.** C'est exactement comme ça que les passeports se sont retrouvés exposés (policy large posée par simplicité quand on a branché ClientSharePage sur les tables source en mars 2026).

## Le piège à connaître absolument : token ≠ protection

Les liens partagés (`?share=<token>`) **ne protègent PAS les données**. Le token sert uniquement à **router l'UI** côté React (`App.tsx` choisit quelle page afficher). Les données, elles, sont lues par la clé `anon` via l'API REST Supabase.

Conséquence : quelqu'un qui extrait la clé `anon` du bundle peut taper `GET /rest/v1/clients?select=*` et **tout lire**, sans aucun token. Le token ne ralentit même pas.

## Ce qui est exposé en lecture publique aujourd'hui (`USING (true)`)

> **Mise à jour 2026-06-30** : `clients` et `booking_participants` sont désormais **restreintes par colonne** pour `anon` (voir migration `2026-06-30_shared_pages_security.sql`). `anon` n'y lit plus que `id / first_name / last_name` (+`booking_id`) — passeports, emails, téléphones, dates de naissance, contacts d'urgence et notes ne sont **plus** exposés.
> **Mise à jour 2026-07-04 (Lot B)** : `bookings` restreinte par colonne aussi (migration `2026-07-04_lot_b_bookings_columns.sql`) : `anon` ne lit que `id / booking_number / check_in / check_out / status / client_id / num_center_access / center_access_rate` — contacts d'urgence, notes, amount_paid, dates visa, waiver, referral_source ne sont **plus** exposés. ⚠️ Tout `.select()` anon sur bookings doit lister ces colonnes explicitement (`*` → 42501).
> **Mise à jour 2026-09-26** : `kind` ajoutée à ce GRANT (migration `2026-09-25_walk_ins.sql`,
> **pas encore passée** — voir BACKLOG.md) pour que RestaurantSharePage exclue les walk-ins
> (day visitors) de son planning de séjours. Colonne non sensible ('stay'/'day_visitor'),
> décision gui. `custom_lesson_rate` et `waiver_signed_at` (clients) restent fermées.

| Table | Sensibilité | Exposée pour quelle page |
|-------|-------------|--------------------------|
| `clients` | 🟢 **identité only** (id, prénom, nom) — email/tél/passeport/naissance/contacts d'urgence **bloqués** | ClientSharePage, ForecastSharePage |
| `booking_participants` | 🟢 **identité only** (id, prénom, nom) + `brings_own_gear` (2026-11-15b : le center access va aux « own gear » dans la répartition par personne) — passeport/notes/client_id **bloqués** | ClientSharePage |
| `bookings` | 🟢 **planning only** (id, n°, dates, status, client_id, center access) — contacts urgence/notes/amount_paid/visa/waiver **bloqués**. + `arrival_by/_detail`, `departure_by/_detail` (n° de vol, **décision gui 2026-11-08** : le chauffeur suit lui-même un retard ; migration 2026-11-08b) | ClientSharePage / RestaurantSharePage / embeds taxi / TaxiSharePage (vol des trajets aéroport) |
| `booking_rooms` | 🟠 chambres | ClientSharePage / Forecast |
| `booking_room_prices` | 🟢 **prix rédigé** (`share_price_per_night`) — `price_per_night` brut **bloqué** depuis `2026-08-18c` | ClientSharePage |
| `payments` | 🔴 **finances** (montants, paiements) | ClientSharePage |
| `booking_charges` | 🔴 **finances** (extras saisis à la main, 2026-10-18). Token `client` → sa résa ; GRANT colonnes sans `notes` (interne) ; `participant_id` lisible depuis 2026-11-15b (répartition par personne) | ClientSharePage (section Extras + répartition) |
| `taxi_trips` | 🟠 trajets + **paie chauffeur/manager** (`price_driver_mzn`, `margin_manager_mzn` — lisibles par TOUT token, ⚠️ décision en attente) ; prix client rédigé (`share_price_eur`), `price_eur` brut **bloqué** | Taxi / Driver / Manager / Client share |
| `taxi_trip_driver_log` | 🔴 **admin seulement** (RLS + `REVOKE ALL FROM anon`, 2026-11-26) : journal des chauffeurs attribués par le manager. Écrit uniquement par `manager_assign_driver()` | — (bandeau admin Taxis) |
| `taxi_drivers` | 🟢 identité + contact + véhicule | Taxi / Driver share |
| `taxi_manager_payments` | 🔴 **finances** (commissions, avances) | TaxiManagerSharePage |
| `lessons` | 🟢 cours + **prix rédigé** (`share_price_per_hour`). Bloqués depuis `2026-08-18c` : `price_per_hour` brut et **`instructor_rate` (PAIE moniteur)** | ClientSharePage / Forecast |
| `instructors` | 🟢 **identité only** (id, prénom, nom) — `rate_*` = **paie**, révoqué depuis `2026-07-29_lesson_pricing.sql` | ClientSharePage / Forecast |
| `lesson_rate_overrides` | ⛔ **non exposée** — exception sur la paie d'un moniteur (révoquée le 2026-07-29) | — |
| `activity_providers`, `activity_bookings`, `activity_payments` | 🟠 activités + finances | ActivityProviderSharePage |
| `partner_hotels`, `partner_hotel_stays`, `partner_hotel_payments` | 🟠 séjours Maputo + finances (décision gui 2026-10-07 : l'hôtel voit la compta). Token `partner_hotel` scopé à `params.hotel_id`, GRANT par colonne : jamais `internal_notes`, `booking_id`, `partner_hotels.notes` / tarif par défaut. `group_id` accordé (2026-10-08b, UUID sans signification, sert à regrouper les nuits) | PartnerHotelSharePage (vues « By reservation » / « Day by day ») |
| `equipment` | 🟢 référentiel matériel | ClientSharePage / Forecast |
| `equipment_rentals` | 🟢 locations + **prix rédigé** (`share_price`) — `price` brut et `notes` **bloqués** depuis `2026-08-18c` | ClientSharePage / Forecast |
| `dining_events` | 🟡 repas | ClientSharePage |
| `external_accommodations`, `external_accommodation_bookings` | 🟡 hébergements ext. | ClientSharePage |
| `rooms`, `accommodations` | 🟢 référentiel | Forecast / Client |

**Bonnes nouvelles (ce qui est correct) :**
- `anon` ne peut que **lire** ces tables — **aucune écriture/suppression** possible (sauf le cas ci-dessous).
- `shared_links` : **aucune lecture anon directe** (depuis Lot A 2026-07-02) — résolution via la RPC `resolve_share_token(token)` (SECURITY DEFINER, token exact + actif + non expiré requis) → plus d'énumération possible des tokens.
- `get_db_stats()` : EXECUTE révoqué pour PUBLIC/anon (Lot A 2026-07-02), admin only.
- `form_submissions` : `anon` peut **INSÉRER** uniquement en `status = 'pending'`, et **ne peut rien lire** (les soumissions ne fuient pas).
- `planned_lessons` / `planned_rentals` (2026-10-10c) : le plan du Forecast, lisibles par le token `forecast`
  seul, colonnes limitées (aucun `booking_id`, aucun `exported_at`). `booking_participants` s'ouvre aussi au
  token `forecast` (anon ne reçoit que id, booking_id, first_name, last_name) pour résoudre les noms.
- Token `walkin` (2026-10-10f) → `params.client_id` : sa fiche (identité), SES résas `kind='day_visitor'` (jamais ses séjours), et les `lessons` / `equipment_rentals` / `payments` de ces venues. Le périmètre passe par `share_walkin_booking_ids()` (SECURITY DEFINER). `payments` n'a pas de GRANT colonne (comme pour le token `client`) : `notes`/`method` sont lisibles de ce porteur.
- `lessons` : token `instructor` → uniquement les cours de `params.instructor_id` (2026-10-10b). Les colonnes de paie restent révoquées : la page moniteur ne compte que des heures.
- Token `palmeiras` (2026-10-30b) : **aucune table ouverte**. La page lit tout via `palmeiras_statement()`
  (SECURITY DEFINER, `null` pour tout autre token ou sans token). Elle ne rend que ce que la page affiche : pour un
  bungalow encaissé par nous, le **coût** dû au Palmeiras, jamais notre prix de vente ; le prix payé n'est rendu que
  pour un séjour payé chez eux (base de la commission) ; nom complet du client (décision gui) ; aucune note interne.
  `palmeiras_settlements` : REVOKE ALL anon (curl TEST → 42501, vérifié 2026-10-30).
  `palmeiras_settlement_items` (2026-12-04c, « X réglé le Y ») : admin seulement, REVOKE ALL anon. La RPC rend
  la DATE de règlement (`settled_on`) par ligne et le nombre de lignes par règlement, jamais les `line_ref` (ids internes).
  `palmeiras_open_since()` (2026-12-04d, accueil) : SECURITY INVOKER, EXECUTE pour authenticated seulement (anon → 42501 vérifié TEST+PROD).
  `palmeiras_line_groups` / `_refs` / `_lines` (2026-12-15, regroupements « simplifiés pour le Palmeiras ») : admin seulement,
  REVOKE ALL anon (curl TEST → 42501). La RPC rend `stays[].grouped`, `group_lines[]` (date, côté, badge, textes, montants,
  Won, `settled_on`) et retire les lignes libres / CB regroupées — jamais la note interne ni les `line_ref`.
- Token `quote` (2026-12-10c, devis client) : **aucune table ouverte**. La page lit `quote_share()`
  (SECURITY DEFINER, EXECUTE anon+authenticated, REVOKE PUBLIC) : type `quote` + `params.quote_id` uniquement,
  et ne rend que `quotes.client_snapshot` — une copie **déjà calculée et sûre** écrite par l'admin à l'envoi
  (totaux, contenu des options, textes, liste de prix ; jamais prix unitaires, part/taux agence, notes, titre
  interne). curl anon TEST+PROD : sans token / faux token / token d'un autre type → `null` ; `quotes` → 42501.
- Tables **non exposées** (donc privées) : `to_check_confirmations` (2026-12-15c, REVOKE anon explicite, curl 42501 ✅), `expenses`, `expense_categories` (REVOKE anon explicite, 2026-09-19), `instructor_debts/payments`, `palmeiras_*` (lues par la page partagée via la RPC ci-dessus seulement), `email_logs`, `seasons`, `house_rentals`, `price_items`, `day_activities`, `taxi_pricing_defaults`, `document_templates` (REVOKE anon explicite), `lesson_rate_overrides` (depuis 2026-07-29), `form_submissions` (lecture).
- `lesson_intents` (Outlook, 2026-10-16) : **non exposée** (REVOKE ALL anon, vérifié au curl TEST+PROD : 42501). Étape 2 (**2026-10-16b**, à passer) : token `instructor` → SES lignes kite/wing seulement (GRANT colonne : jamais `notes`, `rental_type`, `estimated_days`) ; noms de ses élèves étendus à ses intentions ; dates de séjour via `instructor_outlook_bookings()` (SECURITY DEFINER, dates seules — `bookings` reste fermée à ce token : `center_access_rate` = un prix) ; `lessons.discipline` ouverte à anon. Étape 3 (**2026-10-16c**, TEST ✅ appliquée par Claude pour test / PROD à passer) : `instructor_load(from,to)` SECURITY DEFINER, token `instructor` seulement, ne rend que des TOTAUX (jour, kite|wing, moniteur, heures) — aucun id de résa/participant ; plage ≤ 366 j ; sans token valide → [].
- `instructor_students()` (**2026-12-04**, TEST ✅ + PROD ✅) : SECURITY DEFINER, token `instructor` seulement (sinon []). Par élève de SES cours / intentions kite-wing (séjours non annulés, partis ≤ 30 j) : dates du séjour, heures des AUTRES moniteurs en TOTAUX (type, kite/wing — jamais le nom ni le détail), forfait agence en heures (inclus / utilisées) — jamais un prix ni le nom de l'agence. `bookings` et `agency_billing_lines` restent fermées à ce token.
- `room_rates` : **exception depuis le 2026-07-30** (C3). Un token `client` lit `room_id` +
  `price_per_night` (jamais `notes`) et **uniquement les clés de sa propre réservation** —
  ses chambres + la clé `full_{accId}` de leur maison, via le helper SECURITY DEFINER
  `share_room_keys()`. Tout autre type de token → `[]`. Sert au repli tarifaire quand la
  résa n'a pas de prix figé, sinon le client voit 0 €/nuit sur sa page.
- ⚠️ Vérifié le 2026-07-30 par curl : la plupart de ces tables répondent `[]` (RLS active
  **sans policy anon**) et non `42501`. Seule `document_templates` a un REVOKE explicite.
  Les deux protègent, mais ce ne sont pas les mêmes garde-fous : pour celles en RLS seule,
  **ajouter une policy anon suffirait à tout ouvrir** — ne jamais en écrire une « pour
  débloquer une page » sans narrower les colonnes ET les lignes.

⚠️ **Piège vécu (2026-07-29)** : révoquer des colonnes casse tout `.select()` anon qui les
liste encore — la requête entière part en **42501** et la page se vide. En révoquant
`instructors.rate_*`, `ClientSharePage` avait été narrowée mais **`ForecastSharePage` avait
été oubliée** (elle sur-récupérait les tarifs sans jamais s'en servir). Aucun lien `forecast`
n'était actif, donc rien n'a cassé en production, mais le réflexe est : après tout REVOKE de
colonne, **grepper le repo** pour la colonne et vérifier chaque page partagée.

## Le risque réel, calibré

- **Type** : fuite de **lecture** de données perso (passeports, emails) et financières. Pas d'intrusion, pas de modification possible.
- **Probabilité** : faible (app de niche, non indexée, pas de cible évidente) mais **non nulle** (clé triviale à extraire).
- **Impact** : moyen→élevé (données RGPD-sensibles : passeports). À prendre au sérieux même à petite échelle.

## ✅ Checklist — avant d'ajouter une page partagée ou une policy `anon`

1. **Ai-je vraiment besoin d'exposer cette table en `anon` ?** Si la donnée n'est lue que par un admin connecté → **NON**, pas de policy anon.
2. **Quelles colonnes sont réellement nécessaires** à la page publique ? `USING (true)` expose **toutes** les colonnes et **toutes** les lignes.
3. **La table contient-elle du 🔴 perso/financier ?** Si oui, signale-le ici et préfère une approche durcie (ci-dessous).
4. **Mettre à jour ce fichier** (tableau ci-dessus) + `schema.sql` + une **migration** datée à appliquer TEST → PROD.
5. Ne jamais croire que le token protège : il ne protège pas.

## Durcissement — plan validé par gui (3 lots + phase 2, suivi dans `BACKLOG.md`)

- **Lot A ✅ fait (2026-07-02)** : `get_db_stats()` admin-only, `shared_links` non listable, RPC `resolve_share_token`.
- **Lot B ✅ fait (2026-07-04)** : GRANT colonnes sur `bookings` + narrowing du `select('*')` de ClientSharePage.
- **Lot C ✅ fait (2026-07-06, décisions gui)** : GRANT colonnes sur les 3 tables restantes (migration `2026-07-06_lot_c_columns.sql`) + narrowing des `select('*')` des 6 pages partagées. `instructors` → identité + tarifs (nécessaires au détail de prix de ClientSharePage) ; `taxi_drivers` → id/name/**phone** (gardé volontairement : appeler son taxi)/vehicle/seats — jamais email/notes/margin_percent/tarifs par défaut ; `activity_providers` → fiche publique sans les notes internes.
- **Phase 2 ✅ implémentée (2026-07-06)** : **RLS token-aware** — le front des pages partagées envoie le token dans le header `x-share-token` (`client/src/lib/supabase.ts`) et TOUTES les policies anon SELECT exigent un `shared_link` actif du bon type, scopé à SES lignes (token client → son booking, driver → ses trajets, manager → trajets avec commission, etc.). **Sans token valide, `anon` ne lit plus AUCUNE ligne.** Migration : `2026-07-06_phase2_token_rls.sql` ; matrice d'accès et pièges : `phase2-rls-token-aware.md`. Conséquences : le tableau « exposé » ci-dessus se lit désormais « exposé au porteur d'un token du bon type » ; les pages partagées perdent le live-update Realtime (le websocket n'envoie pas le header) — elles chargent normalement au refresh ; tout nouveau type de lien doit être ajouté aux policies.

## Rédaction conditionnelle d'une colonne (Phase 4 des agences, 2026-08-18)

**Le problème** : un service facturé à une agence partenaire ne doit montrer aucun prix sur la
page du client. Un privilège de colonne ne sait pas l'exprimer — il est binaire, alors que la
condition dépend d'**une autre colonne de la même ligne** (`agency_billing_line_id`).

**La solution retenue : une colonne générée.** Quatre colonnes `share_price*`
(`lessons`, `equipment_rentals`, `taxi_trips`, `booking_room_prices`), chacune
`GENERATED ALWAYS AS (CASE WHEN agency_billing_line_id IS NULL THEN <prix> END) STORED`. `anon`
n'a le GRANT que sur le miroir, jamais sur le prix brut, et les pages partagées le relisent sous
son nom habituel grâce à un **alias PostgREST** (`select=price_per_hour:share_price_per_hour`) —
donc aucun calcul de page à réécrire.

**Pourquoi PAS la fonction SECURITY DEFINER** que le BACKLOG proposait (et pas une vue non
`security_invoker` non plus) : elle s'exécute avec les droits du propriétaire, donc elle
**contourne la RLS**. Tout le scoping de lignes qui vit aujourd'hui dans les policies
`anon_read_*` devrait être réécrit dedans, et une seule erreur de `WHERE` fuite la table
entière à n'importe quel porteur de token. La colonne générée ne touche à aucune policy : la
RLS continue de scoper les lignes exactement comme avant, et la valeur est déjà rédigée avant
qu'un privilège soit même consulté. Elle est en prime **non inscriptible** (`GENERATED ALWAYS`),
donc aucun écran ne peut la désynchroniser du vrai prix.

⚠️ **`NULL` et non `0`** : zéro est un prix légitime (location offerte, transfert comp'), et la
page doit pouvoir distinguer « couvert par l'agence » de « gratuit ». C'est
`agency_billing_line_id` (toujours lisible) qui porte cette distinction et déclenche le « — ».

⚠️ **Coût de la manœuvre** : tout `select()` anon sur ces 4 tables doit lister ses colonnes
(`*` → 42501). Narrowées dans le même commit : ClientShare, ForecastShare, TaxiShare,
DriverShare, TaxiManagerShare. C'est le piège du 2026-07-29, en plus large.

🔓 **Restent ouverts, et c'est une décision de gui** (BACKLOG § agences) :
`taxi_trips.price_driver_mzn` et `margin_manager_mzn` sont lisibles par **tout** token valide,
y compris un token client — un hôte peut donc voir ce qu'on paie son chauffeur, c'est-à-dire
notre marge. Un privilège de colonne étant par **rôle** et non par type de token, et les pages
driver/manager en ayant réellement besoin, fermer ça demande une surface par type de token
(vue ou fonction), pas un GRANT.

## ✍️ Seule écriture ouverte à un token : `manager_assign_driver` (2026-11-26)
- `anon` a les **droits de table** (DML) sur `taxi_trips` ; seule la RLS (aucune policy d'écriture anon) l'empêche d'écrire. Ne jamais ajouter de policy d'écriture anon : passer par une fonction.
- `manager_assign_driver(p_trip_id, p_driver_id)` : `SECURITY DEFINER`, plpgsql **VOLATILE**, `REVOKE … FROM PUBLIC`, `GRANT anon, authenticated`. Premier test : `share_ctx().type IS DISTINCT FROM 'taxi_manager'` → `42501` (jamais `<>` : `share_ctx()` rend NULL pour un lien faux/expiré/désactivé).
- Ne touche que `taxi_driver_id` (+ `needs_details → confirmed`). Refuse (P0001 `trip_not_assignable`, **un seul message**, pour ne pas révéler les trajets privés) : trajet déjà attribué, privé (`margin_manager_mzn = 0`), « Payé », passé (jour en `Africa/Maputo`, la base est en UTC), chauffeur inconnu. Plafond 30 attributions / lien / 24 h (`too_many_changes`).
- Le prix chauffeur ne change pas : le journal `taxi_trip_driver_log.reviewed_at IS NULL` alimente un bandeau admin jusqu'à « Vérifié ».
- **Le lien `taxi_manager` expire** (fin mars 2027) puisqu'il peut écrire. ⚠️ **À renouveler chaque saison** : Options → Shared Links → nouvelle `expires_at`.
- Admin : `TaxiPage.updateTrip` n'envoie que les champs modifiés (`utils/changedFields.ts`) : un écran ouvert avant l'attribution n'écrase pas le choix du manager.
- Tests faits sur TEST (curl anon) : sans token, tokens `client` / `driver` / faux, lien désactivé, lien expiré → 42501 ; trajet privé, inconnu, chauffeur inconnu, déjà attribué → P0001 ; GET → 405 ; lecture du journal et PATCH direct de `taxi_trips` → 42501.

## Autres surfaces (rappel)
- **Clé `anon`** publique = normal (Supabase), la sécurité repose sur RLS.
- **2 comptes admin** créés manuellement (pas d'inscription publique).
- **PAT Supabase** créé le 2026-06-26 à révoquer (cf. mémoire `feedback_revoke_supabase_token`).

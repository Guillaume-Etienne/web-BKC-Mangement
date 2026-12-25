# BACKLOG — reste à faire (source de vérité unique)

> Tout ce qui est **clos** est sorti d'ici le 2026-09-05 →
> `.claude/archive/memory/backlog_closed_2026.md` (1600 lignes d'historique, décisions et
> vérifications). Ici : **l'ouvert uniquement.** Une ligne close se raye et se déplace.

## 🔔 URGENT — réserver l'hôtel Sunset pour la demande Adékua (devis Q-1), 10 → 20/01/2027, 1 couple (**à rappeler à gui à chaque session tant que ce n'est pas fait**)
- 🔔 **Aussi à rappeler : gui doit lui envoyer la proposition Adékua complète** (Q-1, prix des nuits à compléter). Dates saisies sur sa demande le 25/12 (Sunset du 10 au 13, suite à confirmer).
- Eux veulent 3 nuits bloquées, puis prolonger si ça leur plaît (10 au maximum). gui, 25/12 : « il nous faudra vite réserver le Sunset ».
- Tri des demandes du 25/12 (PROD) : résa **#103** créée depuis son formulaire (15 → 24/02, provisoire) — ⬜ **chambre à attribuer** (vue lagune promise, maison à louer en février), ⬜ taxi retour mis à 03:30 (le formulaire donnait l'heure du vol, 09:25) à confirmer ; #078 reliée à sa demande ; 4 demandes perdues avec relance au 01/06/2027 (`follow_up_at`, pas encore visible dans l'app).

## 🟣 2026-12-25 — Prospects sur le planning (Hébergement → interrupteur « Prospects ») — **codé, à pousser**
- Conception validée par gui sur maquette (https://claude.ai/artifact/2Va9Zv2y2GQ4dJNFEQEv8r). Détail : ENQUIRIES.md § « Prospects sur le planning ».
- Migration `2026-12-25_enquiries_prospect_stay` (7 colonnes sur `enquiries`, additif) : **TEST ✅ + PROD ✅ 25/12** par Claude, accord gui (curl anon 42501 sur les deux).
- Écrans Requests mis à niveau (25/12) : liste (dates exactes, ★, chambres pressenties / à placer, filtres « ★ Serious » et « No exact dates »), bouton « See on the planning » dans la fiche, dates reprises dans relances, nouveau devis (arrivée + nuits), clôture (périmée dès le lendemain du départ), MCP `list_enquiries`.
- Vérifié : écran réel monté hors ligne avec de fausses données (glisser, dates approx., annuler, convertir, 0 écriture hors `enquiries`), ordinateur + 500 px. ⬜ Reste : vu par gui en vrai, glisser au doigt sur téléphone, enregistrement complet d'une conversion.
- ⬜ Saisir les vraies dates des demandes ouvertes (elles sont dans les messages) : liste proposée à gui le 25/12, **à voir point par point avec lui, rien écrit sans son accord**.

## ✏️ 2026-12-25 — Éditer une résa : Save à chaque étape, n'écrit que ce qui a changé (**à pousser**, vu TEST ✅ 25/12 : note seule, Create transfer)
- `utils/bookingEdits.ts` (testé) : diff entre le formulaire à l'ouverture et à l'enregistrement → chambres, prix figés, séjours externes, voyageurs, paiement et colonnes de la résa non modifiés ne sont plus réécrits. Création inchangée.
- Taxi : en édition, trajet créé **seulement** si la case vient d'être cochée ou via le bouton « Create transfer » (étape Transport). Avant : tout trajet supprimé ou partagé revenait à chaque Save. Conséquence : réactiver une résa annulée ne recrée plus ses taxis, un avertissement s'affiche à l'étape Stay.
- Contrôle de conflit au Save (`hasConflict`) : ignore désormais les résas **annulées** (l'autre comme celle qu'on annule), comme la liste des chambres. Jamais vu à l'écran.

## 🔢 2026-12-16 — Champs numériques corrigés `9ccfcf6` (poussé, vu TEST ✅ par agent Haiku)
- Nouveau `components/common/NumInput.tsx` (texte local, champ vidable, virgule OK) sur ~37 champs ; flèches `step="any"` + `min="0"` (plus de 1,01) ; montants € plus limités aux entiers. **À éviter** : `min="0.01"`, `parseFloat(..)||0` sur un champ contrôlé. Reste : vu PROD après déploiement.

## 🔔 2026-12-15 — Panneau de prix du centre (physique) : encore à **5 €/jour** pour le center access, le tarif est **7 €/jour** → à mettre à jour (gui, **à rappeler**)

## 🏷️ 2026-12-15 — Remise « pour une personne » dans le détail par guest (code **poussé** 16/12 `6546ca6`, jamais vu à l'écran)
- gui : #92 Magdalena + Nicole ont chacune une remise de 120 € (4 nuits de B1 payées au Palmeiras × 30 €/pers/nuit) ; elle devait apparaître sur la carte de chacune. Lève la limite « remises au niveau de la résa » (option A du 15/11) **seulement pour une remise qui nomme une personne** — les autres restent au niveau de la résa.
- Migration `2026-12-15d_payments_participant` (`payments.participant_id` nullable, FK `booking_participants` ON DELETE SET NULL) : **TEST ✅ + PROD ✅ 15/12** (additive, l'ancien bundle n'est pas touché).
- Code : `personDiscountItems()` (`utils/perPersonSplit.ts`, catégorie `discounts` en dernier) → carte de la personne en négatif ; `expectedTotal` = total + ces remises (le contrôle « les parts font… » reste juste) ; formulaire de remise : liste « Pour qui » (≥ 2 voyageurs) + pastille « → Prénom » dans la liste des paiements ; page client : `participant_id` ajouté au select, libellé `discounts`. Le journal « Day by day » ne les voit pas (volontaire). Tests : `perPersonSplit.test.ts`.
- PROD : #92 = 2 remises de 120 € (Magdalena `aec5689d…`, Nicole `956a7a3e…`), à la place de la remise unique de 240 €. Tant que le code n'est pas poussé, l'ancien écran les affiche comme 2 remises de résa (total inchangé : reste à payer 318 €).
- Même jour : #92/#100 = **5 nuits payées au Palmeiras (20 000 MZN), pas 4** → ligne libre 16 000, regroupement 3 000 / 3 400, on leur doit 400 MZN (et non 4 400) ; taxi commun du 16/12 : 130 € sur #90 + 60 € (extra) sur #92.

## ✅ 2026-12-15 — Compta → À vérifier : cases à cocher + nouvelles listes (code commité, **à pousser**, jamais vu à l'écran)
- Demande gui : choisir ce qui apparaît ; « si pas de paiement, des trucs à vérifier non ? » (#078 Brachya : parti le 09/12, aucun paiement saisi → invisible avant).
- Listes (`components/accounting/toCheck.ts`, testées) : paiements à vérifier · anciens paiements à revoir une fois · partis sans tout payer (walk-in = son jour) · ici bientôt (≤ 7 j) sans aucun paiement · pas encore facturé à l'agence · factures agence non payées · prestations sans prix (chambre sans prix ni tarif de base, cours sans tarif, location à 0 ; un 0 tapé exprès n'est PAS signalé). Cases mémorisées sur l'appareil (`bkc_to_check_kinds`), compteur de l'onglet = listes cochées.
- **Nouveaux paiements non vérifiés par défaut** (gui : « pas d'office, c'est important ») : walk-in, paiement d'onglet walk-in, formulaire de paiement.
- Migration `2026-12-15b_payments_needs_review` : TEST ✅ (29) · **PROD ✅ 15/12** (67 paiements, 22 772 €) ; curl anon `[]` sans jeton sur les 2 bases.
- ⚠️ Entre la migration et le push, l'ancien code crée encore des walk-ins « vérifiés » sans drapeau : après le push, **Claude** re-signale ceux créés le 15/12 et après (`needs_review = true` où `created_at >= '2026-12-15'` et `is_verified` et non réduction).
- Pas fait (à rediscuter) : case « paiement sans Received by ».
- **Suite 15/12 soir** : boutons de pré-sélection (`2c6fac6`, poussé, vu PROD ✅) ; San Martinho = séjour externe (`4b94290`, poussé) ; **traduit FR/EN/ES** (`data/i18n/toCheck.ts`) + **confirmer avec note / annuler sur TOUTES les listes** (paiement : Vérifier ↔ Dé-vérifier ; ancien : OK ↔ Annuler ; autres : Confirmer ↔ Annuler) — une ligne confirmée revient si son montant/contenu change (empreinte). Migration `2026-12-15c_to_check_confirmations` TEST ✅ / PROD ✅ (curl anon 42501 lecture + écriture, les 2 bases). Essayé sur TEST en local (Confirmer avec note, Annuler, OK/Annuler d'un ancien paiement : base remise à l'identique). **À pousser.**
- 🔔 gui : #085 séjour San Martinho vendu 0 € — voulu ? · facture F&F #053 envoyée le 15/12 (invoiced_at posé) → à marquer payée à réception (1 592 € net).

## 📋 2026-12-15 — Palmeiras : vue Table lisible + regroupements « simplifiés pour le Palmeiras » (détail : PALMEIRAS_ACCOUNT.md § en tête)
- Code : `14eafb9` (lignes alternées, loyer en rose, colonne Won, onglet Simplified) + `62244e5` regroupements — **poussés le 15/12** (`d5774af`, bundle Vercel vérifié), jamais vus à l'écran.
- Migration `2026-12-15_palmeiras_line_groups` : TEST ✅ (curl anon 42501 sur les 3 tables, RPC testée avec un jeton temporaire, annulé) · **PROD ✅ 15/12** (même md5 que TEST, curl anon 42501 ×3, RPC sans jeton → null, RPC avec le jeton Palmeiras OK : group_lines vide).
- ✅ **Fait le 15/12 après le push** (PROD, RPC vérifiée avec le jeton Palmeiras : #100 et #90 `grouped`, ligne libre retirée, 2 lignes envoyées) : regroupement #100 + #90 + ligne libre `3c349805…` → 2 lignes (10/12 : 4 nuits payées chez eux, 2 400 à BKC, Won 16 000 · 14/12 : B4 2 nuits de plus par BKC, 6 800 au Palmeiras, Won 8 000). Solde inchangé 4 400. Fiche client de #100 : nom de famille « (à compléter) » (retiré du titre envoyé au Palmeiras).
- À trancher (gui) : le loyer dans la colonne Won ? « Won » ou « Earned » ?

## 🏠 2026-12-15 — Loyer de la maison louée au Palmeiras : 10 000 → 25 000 MZN/mois (décision gui) — **corrigé en PROD le 15/12 (accord gui)** ✅
- **Fait (15/12, PROD, accord gui)** : `palmeiras_rents` 2026-09/-10/-11 passés de 10 000 à **25 000 MZN** (357,14 €) + ligne **2026-12 ajoutée** (25 000 MZN). gui : **rien payé au Palmeiras à ce jour**. Relevé Palmeiras vu à l'écran (Chrome) : **BKC doit 113 000 MZN** (≈ 1 614 €). Restent les loyers 15/01 et 15/02 à saisir, 25 000 chacun. Les notes des lignes disent « passé de 10 000 à 25 000 ».
- (historique ci-dessous, écrit avant la correction)
- Fait (gui, 15/12) : le loyer de la maison que BKC loue au Palmeiras est de **25 000 MZN/mois dès le début de saison** (15/09), au lieu de 10 000. Surcoût pour BKC = **15 000 MZN/mois**.
- Saison retenue : 15/09 → 15/03 = **6 loyers** (15/09, 15/10, 15/11, 15/12, 15/01, 15/02) → surcoût de saison **90 000 MZN ≈ 1 286 €** (à 70 MZN/€, taux unique de `eur_mzn_rates`). Déjà « écoulé » : 3 loyers = 45 000 MZN ; à venir : 3 loyers à 25 000 = 75 000 MZN.
- État PROD (lu le 15/12, Chrome + SQL) : `palmeiras_rents` = 3 lignes **à 10 000 MZN** (2026-09, -10, -11, 142,86 € chacune) ; loyer 15/12→15/01 non saisi. Relevé Palmeiras : « BKC doit 43 000 MZN », aucun paiement enregistré, aucun loyer coché payé.
- Si les 3 loyers saisis sont corrigés à 25 000 : le solde dû au Palmeiras passe de 43 000 à **88 000 MZN** (+45 000). Avant toute correction : demander à gui si l'un de ces loyers a déjà été **payé** à 10 000 (auquel cas il reste 15 000 à devoir, pas 25 000 à payer) et vérifier le champ `amount` en € (142,86 = 10 000/70).
- **À faire, sur accord de gui seulement** : corriger/saisir les loyers à 25 000 MZN (`palmeiras_rents`, mois 09 à 11 + 12) ; relire l'impact sur « Net Palmeiras » et sur le résultat de saison.

## 💶 2026-12-09 — Devis (Quotes) — étapes 1-3 livrées et **poussées** (10/12) — vue à l'écran TEST + PROD (Claude in Chrome, 09/12) ✅
- Tour TEST : création, catalogue (paliers Kruger « fits »), 2 options, qty tapée + ↺, mode Adekua (1 380 → +188,18, BKC net conservé), liste, Options (USD, Agencies), suppression. Corrigé au passage (`467b7d1`) : largeurs de la grille, ordre du catalogue, retour en haut.
- 1er vrai devis PROD : **Q-1** (demande Thierry, Adékua) — 10 nuits, transferts, options San Martinho / Sunset avec **prix des nuits à 0 € à compléter** (San Martinho n'a aucun prix en base, « Sunset » n'existe pas comme logement). Cours non ajoutés.
- Demande gui : module de devis sur le modèle des Excel `Sales/Budgets/2026 2027` (devis S9 4 pax + Kruger, devis Adekua, packs). Doc : `data-model.md` § quotes.
- Décisions gui (09/12) : agence qui prend X % du total → **brut = net / (1 − X %)** ; prix = **les tarifs actuels de l'app** (les Excel sont de vieux prix), figés à la ligne, modifiables ; Kruger = données de la base (corrigées le 23/11), modifiables ; **un taux USD modifiable**.
- Migration `2026-12-09_quotes.sql` **TEST + PROD ✅** (curl anon 42501 sur les 3 tables, lecture et écriture, les deux bases). F&F passé `quote_pricing = own_grid` ; `usd_per_eur` = **1,15 posé par défaut → à vérifier par gui** (Options → Pricing → 💵 USD rate).
- Livré : Requests → 💶 Quotes (liste, création depuis une demande ou libre, éditeur en grille options × lignes, ★ option choisie, statut), choix « Quotes are priced with » dans Options → Agencies, panneau taux USD. `utils/quotes.ts` 22 tests.
- **PDF client livré (10/12, `2026-12-10_quote_pdf` PROD ✅ / TEST ⏳)** sur le modèle du Word de gui : 📄 PDF dans l'éditeur, photos dans l'app (2 photos du Word téléversées en PROD), « Votre séjour » par logement, Adékua personnalisé (tagline + « Bien Adekuatement » posés en PROD). Vu en PROD sur Q-1 ✅. **Fait ensuite (10/12, PROD + TEST)** : textes « Votre séjour » FR/EN/ES de tous les logements, tirés de bilenekite.com (maisons, bungalows Palmeiras, San Martinho, Sunset) — **à relire par gui** ; **Sunset créé** comme San Martinho (externe, 4 places SU-1…4, une ligne libre au planning) ; locations renommées (« board » → « Board — half day », « full » → « Full gear — half day »…) ; Q-1 en français et reliée à ses logements ; PDF : « 10 nuits » / « 2 trajets », noms de l'app traduits FR/ES (`translateName`, un nom inconnu reste tel quel), liste triée par nom. Revu à l'écran sur Q-1 PROD ✅.
- **Étape 2 livrée (10/12, poussée)** : « 📤 Send to client » → page client `?share=quote_…` (même rendu que le PDF, mobile OK, aucune table ouverte : copie sûre via `quote_share()`), bandeau « ⚠ changed → ↻ Update », fiche demande : section Quotes + « 💶 New quote », demande → Their turn + note à l'envoi. Testé bout en bout sur TEST (Chrome + curl anon) ✅, données de test supprimées. **Relance** = celle des demandes (colonne silence remise à zéro à l'envoi) ; rien de plus pour l'instant.
- **Étape 3 livrée (10/12, poussée `eb9a600`)** : « ✓ Accept → booking » (wizard pré-rempli : client, dates, chambres + transferts au prix du devis) ET formulaire de la demande (complète la résa existante, ou la crée avec les chambres du devis accepté). Testé bout en bout sur TEST (3 chemins) ✅, données de test supprimées. Doc : `data-model.md` § quotes. **Reste** : lignes agence F&F (forfaits) non reprises → à faire à la main ; séquence `booking_number_seq` de TEST était en retard (36 vs 71, reliquat restauration) → recalée le 10/12.
- Idées en réserve : marge par option (coût chauffeur, Palmeiras, TourMaputo) ; dupliquer un devis ; packs du site (« check pack website ») au catalogue si gui les veut.

## ✅ Livré 2026-12-09 — Daily : « Paste day » (📋 dans l'en-tête de chaque jour) — **à pousser, jamais vu à l'écran**
- 📋 ouvre une barre sous l'en-tête : date source (défaut = la veille, flèches ±1 jour), source **Daily** (le réel) ou **Forecast** (le plan), compteur « n lessons · n rentals », **Paste here**. Pas de modale (décision gui, à rajouter éventuellement) : le résultat + ce qui a été laissé de côté sont annoncés après coup (`notifyInfo`).
- Règles dans `utils/pasteDay.ts` (pur, 16 tests) : ne reste que qui est sur place ce jour-là (séjour ou « in the country ») ; walk-ins ignorés ; pas de doublon (même moniteur + heure + participant / même créneau + participant + matériel) ; kite/planche déjà sortis au même moment → laissés vides (comptés dans le message) ; **prix client + paie moniteur re-figés aux barèmes du jour** (prix perso d'un cours perdu) ; location : prix convenu gardé, `list_price` re-figé, `client_note` et `agency_billing_line_id` jamais recopiés. Insertion par `onAddLesson` / `onAddRental` (trigger forfait agence inclus), une par une.
- Forecast comme source : les lignes du plan restent intactes (pas de `exported_at`) — copier le plan du jour J sur J ≠ « Export day ».
- Au passage (non corrigé) : le ⎘ d'un seul cours (`pasteLesson`) recopie la ligne entière, prix gelés et `agency_billing_line_id` compris.

## 📅 2026-12-08 — Date de relance sur les demandes (`follow_up_at`) — migration faite, UI à coder
- Migration `2026-12-08_enquiries_follow_up_at.sql` **TEST + PROD ✅** (colonne date NULL, anon : 0 grant, curl anon 42501 lecture et écriture sur les deux bases).
- Données PROD : 5 dates posées (tri validé gui 08/12) — 1 au 05/01/2027 (waiting), 4 au 01/06/2027 (lost, reports « saison prochaine »). Statuts inchangés.
- **Reste : tout le code** (brief pour une session web) — règle To chase étendue (`utils/enquiries.ts`), liste de travail + chip, Home pending actions, `followUps.ts`, fiche (boutons +1 week / +1 month / January / Next season), clôture de saison, taux de transformation, MCP. Règle détaillée : ENQUIRIES.md § Le modèle.

## ✅ Livré 2026-12-07 — Compta → Moniteurs replié (**à pousser**, vu sur TEST)
- Relevé en lignes dépliables (Cours par semaine / Dettes / Repas / Paiements) + barre solde avec bouton payer ; les 5 tuiles par moniteur supprimées. Corrigé au passage : montant blanc sur blanc dans l'onglet actif ; repas gratuit avec prix forcé compté mais pas listé.
- « Payé jusqu'où » (OK gui) : paiements + repas + dettes imputés sur les cours les plus anciens (`instructorSettlement.ts`, testé), « X € dus » par semaine et par cours, semaines soldées regroupées. Convention d'affichage, aucun lien en base, pas de migration. Pas d'affichage si 0 € de cours (associés).
- Idée non demandée : la même vue sur la page moniteur partagée.

## ✅ Livré 2026-12-06 — Supprimer une activité du Daily supprime ses factures (`2d804f8`, **à pousser**, pas vu à l'écran)
- Bug (gui) : #049 Léna facturée 60 € pour un North Wind Spot du 04/12 annulé. Cause : la carte `day_activities` supprimée, ses `activity_bookings` restaient (FK `ON DELETE SET NULL`) → lignes orphelines facturées.
- Données PROD : ligne `bf3aad0d…` supprimée (60 € client / 53,33 € coût). Seule orpheline depuis le 19/11 (avant, pas de lien carte→lignes : non vérifiable).
- Code : `onDeleteActivity` (`PlanningView.tsx`) lit les lignes de la carte, demande confirmation (nb de résas + total €), supprime les lignes puis la carte (lignes d'abord : si ça échoue, rien n'a bougé). Avant : aucune confirmation du tout.
- Reste : essai à l'écran (✕ sur une carte facturée, TEST).

## ✅ Livré 2026-12-04 — Matériel wing reclassé : catégorie `paddle` (poussé, en ligne `e880e9f` ; `2026-12-04b` passée en PROD le 04/12 juste après, vérifiée en base)
- Demande gui : les paddles servent de planche pour la wing (cours + location). `wing` = ailes seulement ; « Wing Foilboard Chinese » → `foilboard` ; Paddle 1/2 → `paddle` (🛶, « Paddle board »).
- Listes : cours de wing = ailes / (foilboard + paddle) ; location Wing = pareil. Page Équipement : catégorie Paddle (filtres, icône, revenus) ; une aile ne se cherche plus que dans `kite_id` (vérifié PROD : historique déjà rangé ainsi). La fenêtre de modification ne proposait que 4 catégories → les 7, libellé traduit.
- Migrations : `2026-12-04_equipment_category_paddle.sql` (enum) **TEST + PROD ✅** ; `2026-12-04b_equipment_reclassify_wing_boards.sql` (données) **TEST ✅, PROD ✅ (04/12, après le push)** — fait dans cet ordre car avant, l'appli en ligne (ancien code : planches de wing = catégorie `wing`) perdrait la planche chinoise et les paddles dans les cours de wing ; après le push sans la migration, le nouveau code ne les verrait pas non plus → les deux d'affilée.
- Build ✅, 1062 tests ✅. Pas vu à l'écran. « Wing Foil Mast Javi » (un mât) reste en `foilboard` : décision gui 04/12.

## 🌴 2026-12-04 — Maisons + bungalows + compte Palmeiras « clair pour tout le monde » (décisions gui 03-04/12, RIEN codé)
Contexte : le Palmeiras fait traîner les comptes ; en PROD **0 règlement, 0 commission réelle** saisis depuis sept. (2 loyers sept/oct, 5 séjours payés chez eux).
1. ✅ **CODÉ 2026-12-04, vu sur TEST** (gui doit pousser ; formulaire sorti dans `HouseRentalForm.tsx`, aucune migration) — **Maisons (Compta → Houses)** : bouton **[+ Add]** dans « Rental periods » (réutiliser `HouseRentalForm` d'ExpensesTab, maison fixée, dates pré-remplies) + ✏️ 🗑 par ligne ; badge orange **« No rent since JJ/MM »** sur la carte fermée ; tableau « Booking revenue » **replié par défaut** (ligne résumé « ▸ Booking revenue — n stays · + X € »), loyers en pleine largeur au-dessus ; « Expand all » n'ouvre que les cartes.
2. ✅ **CODÉ 2026-12-04 (étape 2, vu sur TEST, gui doit pousser ; aucune migration — `settled_on` reste vide jusqu'à l'étape 3)** : règle + palette uniques `utils/palmeirasStayStatus.ts`, légende `PalmeirasLegend` ; frise (couleurs, fiche au toucher), table (pastilles + ✓ Settled), exports (couleurs, statut, #résa, légende 4 langues), cartes bungalow Houses (compteurs, 💶), Résultat interne, résa Compta → Bookings ; encadré **Open since** = `PalmeirasOpenSince`, interrupteur `SHOW_OPEN_SINCE` dans PalmeirasStatementView — **Statut par séjour bungalow** (couleur = où on en est avec le Palmeiras) : 🟢 encaissé par nous + Palmeiras payé · 🟠 encaissé par nous, 85 % dus · 🔵 payé chez eux, 15 % reçus · 🔴 payé chez eux, 15 % pas reçus · ⚪ à venir ; **💶 Guest unpaid** = étiquette à part, admin seulement. Paiement `card_palmeiras` = « encaissé par nous ». **Légende identique partout** (PT/EN/FR/ES dans les exports).
3. ✅ **CODÉ 2026-12-04 (étape 3, vu sur TEST : cocher 3 lignes → net 1 000, ✏ décocher → rouverte, × → tout rouvert ; migration `2026-12-04c` TEST + PROD ✅ curl anon 42501, md5 fonction identique)** : table `palmeiras_settlement_items` (line_ref stay:/rent:/adj:/card:/entry:), hook `usePalmeirasSettlements`, formulaire à cases (net auto, « Reprendre le net », 0 = compensation), « Mark paid » = loyer pré-coché, ✏/× par règlement — 3. **Règlement « X réglé le Y »** : « + Settlement » = date + cases à cocher sur les lignes ouvertes (séjours 2 sens, loyers, CB, lignes libres), montant pré-rempli = net coché (modifiable, 0 = compensation) ; ligne entière ou rien ; décocher = rouvrir ; « Mark paid » loyer absorbé. **Migration** : table de liaison règlement ↔ lignes (TEST+PROD).
4. Affichage partout : cartes bungalow Houses (liste repliée + compteurs « 🟠 2 · 🔴 1 ») ; frise Palmeiras (4 couleurs + ✓, noms sur barres, **fiche au toucher** pour mobile) ; Table (pastille ✓ Settled / Open, pied de mois) ; exports Stay list / Bungalow sheets (colonne Settled), Month grid (couleurs) ; **n° de résa partout** ; résa (Compta → Bookings) pastille Palmeiras. Pas de barre de recherche (gui : « juste de l'affichage »).
5. **Encadré « Open since JJ/MM — n days »** (2 sens + net + ouvert par mois), leur page + chez nous — **ESSAI, retirable en une ligne**.
6. **Settlement sheet** (nouvel export, « Acerto de contas ») numérotée `PAL-AAAA-MM-JJ`, situation datée, « envoyé le … » saisi par gui.
7. **Historique des ouvertures de la page Palmeiras** (chaque visite datée) — migration + attention security-rls.
8. ✅ **CODÉ 2026-12-04 (vu TEST ; RPC admin `palmeiras_open_since()` migr. `2026-12-04d` TEST+PROD ✅ anon 42501)** : carte Palmeiras au tableau de bord Compta (net + open since, tout-temps) ; accueil = 1 ligne dans « À vérifier » dès 30 j (« Cette semaine » > 60 j), classable par date — **Carte dashboard Compta** « Palmeiras : net X MZN, ouvert depuis Y j » ; **Accueil : UNE ligne sans détail** (« 🌴 Palmeiras: account open since n days » → onglet Palmeiras), pas plus (Accueil déjà trop chargé).
9. ✅ **CODÉ 2026-12-04 (vu TEST)** : fiche séjour → « Open booking #n » (Compta → Réservations), pastille Palmeiras de la résa → frise filtrée sur le bungalow, carte bungalow Maisons → idem, aperçu résa du Planning → idem, accueil + tableau de bord → onglet Palmeiras ; frise filtrée = « 🔎 Bx only · Show all », ouverte sur le dernier séjour — **Liens** (gui 04/12, « ce que tu recommandes ») : panneau résa du Planning (pastille + « Palmeiras account → ») ; Compta → Bookings ligne bungalow (pastille cliquable) ; carte bungalow Houses (« Open in Palmeiras account → », filtré sur le bungalow) ; fiche séjour Palmeiras (« Open booking #n → ») ; ligne Accueil + carte dashboard → onglet Palmeiras. **Plus tard (pas maintenant)** : Shared Links « last opened » + « Open as Palmeiras », fiche client, outils MCP.
Ordre : 1 maisons → 2/4/5 → 3 → 6/7/8. Tout sur TEST, montrer à l'écran (Chrome) à chaque étape, gui pousse.

## 🏄 2026-12-03 — Page moniteur (lien `instructor`) : lisibilité, puis point par élève avant départ
**Chantier 1 — lisibilité : ✅ codé** (**gui doit pousser**, aucune migration ; build ✅, 1062 tests ✅ ; **vu à l’écran sur TEST 2026-12-03** — desktop + iframe 390 px, Rémi oct. : semaines, recherche, Wing, tout ouvrir/fermer ; « à venir » non vu, TEST n’a pas de cours futurs).
Onglet Heures : semaine par semaine, la plus récente en haut ; la semaine en cours est ouverte, les autres repliées (P/G/S + heures + nombre de cours), avec « Tout ouvrir / fermer ». Une ligne par cours (horaire, lettre P/G/S, durée, badge Wing, élèves). Recherche d'élève : elle filtre la liste ET les totaux (« point par élève » sur sa part). Totaux : « dont X h à venir ». `discipline` lue avec les cours (GRANT anon vérifié en PROD) ; la 2e lecture d'Outlook est supprimée. Logique dans `pages/instructorShareWeeks.ts` (+ tests).
**Chantier 2 — onglet « 👥 Students » : ✅ codé 2026-12-04** (go gui ; **gui doit pousser** ; migration `2026-12-04_instructor_students.sql` **TEST ✅ + PROD ✅** par Claude ; build ✅, 1076 tests ✅ ; **vu en PROD 2026-12-04** (lien de Rémi, desktop + iframe 390 px) : Brachya 5,5 + 4 h = base ✓, Alexandra 4 + 4,5 h ✓, interrupteur + « Mes cours » OK ; « Alexandra null » corrigé `3a7daf0` (poussé, vu en PROD ✅ : Students + Heures, plus aucun « null »)).
- RPC `instructor_students()` (SECURITY DEFINER, token `instructor` seulement) : par élève de SES cours/intentions, séjours non annulés partis ≤ 30 j → dates du séjour, heures des AUTRES moniteurs en totaux (type + kite/wing, jamais de nom), forfait agence en heures (inclus/utilisées, tous moniteurs). Vérifié : TEST anon (3 lignes ; sans token / faux token → [] ; `bookings` toujours fermée) + corps rejoué en admin (totaux = requête indépendante) ; PROD curl anon lien Rémi → 15 élèves / 12 résas, 0,66 s ; sans token → [].
- Onglet : sections ⏰ Partent bientôt (départ ≤ 3 j, `LEAVING_SOON_DAYS`) / 🏖️ Sur place / 👋 Partis (30 j) ; une carte par résa, une ligne par personne (kite/wing + P/G/S), prépayé Outlook comparé (✓ / encore à donner / en trop), forfait agence, « Mes cours » dépliable. Interrupteur « My hours » ↔ « + other instructors » (défaut, préférence `instructor_students_scope`). Logique `pages/instructorStudents.ts` (+ tests). Élèves pas encore arrivés : non listés (Outlook).
- **Outlook : le « Reste » compte maintenant les heures des autres moniteurs** (même RPC). Onglet Outlook renommé « 🔭 Outlook 🧪 » pour que 3 onglets tiennent sur téléphone.
- **Reste : bouton « ✅ C'est bon / ⚠ souci »** : pas tout de suite (le moniteur le dira de vive voix), mais l'idée est retenue → table de validations + RPC d'écriture (modèle `manager_assign_driver`), bandeau « pas encore confirmé » ; une modif après validation → « à revérifier ».
- Walk-ins : pas traités pour l'instant (aucun souci rencontré).

## ✅ Livré 2026-12-03 — Location « Wing » (aile + planche) (**gui doit pousser** ; migrations `2026-12-03_rental_wing_enum.sql` + `2026-12-03b_rental_wing.sql` TEST+PROD ✅, vérifiées en base)
- Bouton **Wing** (🌬️, « Wing + Board ») dans les 3 formulaires de location (Daily, walk-in, modifier) : aile = matériel `wing` dans `equipment_id`, planche = `foilboard` ou `wing` dans `board_equipment_id` (comme un Full). Changer de type vide l'aile/kite choisi si la catégorie change.
- Tarifs « comme le kite » (gui 03/12) : `rental_wing` **45 €/½ j**, `rental_wing_day` **60 €/j** — Options → Pricing. Page client : « Wing + board » ; grille Day by day : `Wing` ; compte comme « remplace le matériel perso » (alerte 2× avec center access).
- #053 Anne : sa location du 02/12 passée en `wing`, **40 €** gardés (promis 08/10), grille 45 figée → barrée sur sa page. ⚠️ Tant que le code n'est pas poussé, l'ancien bundle n'a pas la clé `rent_wing` (libellé cassé sur sa page) → **pousser vite**.
- Tests : 1062 ✅ (5 nouveaux, `rentalTypes.test.ts`), build ✅. **Vu à l'écran 03/12** (Chrome, localhost) : TEST = Pricing 45/60, Daily (bouton, aile reset au changement de type, listes, journée 60, carte 45 barré → 40, ligne en base, modale relue) ; PROD lecture seule = compta #053 « Wing ½ », remise −5 €. Page client non vue (clé `rent_wing` testée en unitaire seulement). Listes : l'inventaire `wing` mélange ailes, paddles et la planche chinoise → à reclasser (planche en `foilboard`) pour des listes propres.

## ✅ Livré 2026-11-27 — Dîners : ouverture à 0 €, bouton « + Braai » (**gui doit pousser**, donnée PROD changée)
- Cause #085 : un dîner neuf s'ouvrait à 15 € (tarif `meal`) → 2×15 = 30 € facturés sans que personne le veuille.
- Désormais : **« + Nouvel événement » = 0 €** ; **« + Braai » = nom « Braai », tarif `meal` (12 €), moniteurs (gui, Teresa, Rémi) à `price_override` 0** (rien sur leur paie). Build ✅, jamais vu à l'écran.
- Donnée : `price_items` `meal` 15 → **12**, renommé « Braai » (PROD ✅ ; 🔔 **TEST pas touché** — à faire si on teste là-bas). Le dîner du 25/11 de #085 (2×15) est **inchangé**.

## ✅ Livré 2026-11-27 — Compta → Dépenses : ajouter un loyer de maison (**gui doit pousser**, aucune migration)
- « Add expense » propose 🧾 Expense / 🏠 House rental → écrit dans `house_rentals` (jamais `expenses` : pas de double comptage au dashboard). Ouvre aussi la maison aux résas, comme depuis Management.
- Pré-rempli : début = fin de la dernière période de la maison, fin = +1 mois ; chevauchement bloqué.
- Bloc 🏠 de Dépenses : **Modifier** (même formulaire en ligne, la période ne se chevauche pas elle-même) + **×** (confirmation).
- Build ✅, 1048 tests ✅ ; **vu à l'écran sur TEST ✅** (ajout H3 23/10→23/11, garde-fous chevauchement + dates, modif 500→520 relue après rechargement, suppression) — TEST remis comme avant.

## ✅ Livré 2026-11-26 — Le manager taxi attribue un chauffeur (migration TEST + PROD ✅, **gui doit pousser**)
- Décisions gui : seulement les trajets **sans chauffeur** ; prix chauffeur inchangé + marqueur « à revoir » ; `needs_details → confirmed` ; lien manager expirant **fin mars 2027**.
- `supabase/migrations/2026-11-26_manager_assign_driver.sql` : fonction `manager_assign_driver` (détail + refus : security-rls.md), table `taxi_trip_driver_log` (admin only), `expires_at = 2027-03-31` sur le lien manager. Revue par un agent Opus avant codage (9 corrections intégrées).
- ✅ **TEST** : migration passée ; curl anon 11 cas ✅ ; vu à l'écran (Chrome, iframe 400 px) : bouton → modale → ✓ → « Ruiz » affiché, ⏳ disparu ; bandeau admin Taxis + « Vérifié » ✅ ; TEST remis à l'état d'avant. 1048 tests ✅, build ✅.
- ✅ **PROD : migration passée** (26/11) ; curl anon PROD : sans token et token faux → 42501, token manager + trajet inconnu → P0001, journal → 42501, lecture trajets 200 ; `expires_at` du lien de Geraldo = 2027-03-31. Aucune attribution réelle testée en PROD.
- 🔔 **Fin mars 2027 / chaque saison : renouveler `expires_at` du lien `taxi_manager`** (sinon Geraldo ne voit plus rien : « Não encontrado »).
- Admin : `updateTrip` n'envoie que les champs modifiés (`changedFields`, +6 tests) ; bandeau « Attribués par le manager » sur la page Taxis.
- ✅ 27/11 : chaque ligne du bandeau est un **lien vers le trajet** (change d onglet si besoin, réinitialise le filtre sur le jour du trajet s il est caché, défile, clignote 2,5 s ; `data-trip-id` sur liste, cartes et Kanban) — vu à l écran sur TEST.
- Non fait (volontairement) : remplacer/retirer un chauffeur côté manager ; bouton dans l'onglet Resumo ; marquage « modifié par le manager » dans la liste/Kanban.

## ✅ Livré 2026-11-26 — Pages taxi partagées sur mobile (**gui doit pousser**, aucune migration) — vu à l'écran sur TEST + PROD (lecture seule)
- Cause : « Próximas viagens » (Resumo) ouvert = longue liste, en-tête hors écran, flèche 12 px, rien pour refermer.
- `Fold` (déplacé dans `taxiShareUI.tsx`, partagé manager + chauffeur) : en-tête **collant** tant qu'ouvert, pastille ▴/▾ à droite, barre « ▴ Fechar » en bas. `overflow-clip` (pas `-hidden`, casse `sticky`). Clé de préférence = `prefKey` (manager garde `taxi_mgr_fold_*`).
- `MonthFolds` (partagé) : terminés repliés par mois, dernier mois ouvert, chacun ouvrable/refermable.
- Manager (onglets Viagens + Despachante, qui reste « em teste ») : titres de jour collants ; 📞 par trajet (onglet Despachante seulement, `tel:`). Resumo inchangé (hors Fold). « Hoje » écarté : la liste démarre déjà à aujourd'hui.
- Chauffeur : terminés = bloc replié (par mois) ; à venir groupés par jour (« Hoje » en bleu, jours collants, heure en tête) ; **n° de vol** (lecture `bookings` à part, comme le manager — ⚠️ à vérifier avec un vrai lien chauffeur : si le token chauffeur ne lit pas `bookings`, seuls les vols manquent) ; en-tête plus compact. **Places libres volontairement absentes** (gui). Bascule cartes/tableau gardée.
- À faire après : #2 du point initial (Resumo « à venir » : replier/limiter 7 j) laissé de côté par gui, « à voir après ».

## ✅ Livré 2026-11-25 — Formulaire : nuits à Bilene ≠ dates (cas #029) (**gui doit pousser**, aucune migration)
- Cause : compteur « Nights in Bilene » à **7 par défaut**, souvent jamais touché (4 résas formulaire à venir sur 8 l'avaient) ; check-out proposé = entrée pays + nuits.
- Formulaire public (lien générique + liens perso + `target_booking_id`, même composant) : nuits **vides et obligatoires** (`EMPTY_FORM` = 0, compteur affiche « — ») ; champ déplacé **sous** les dates ; **calcul auto** depuis arrivée Bilene (transfert, sinon entrée pays) → transfert aéroport, seulement quand ces dates changent (une correction à la main tient) ; « You leave Bilene on … » ; avertissement orange si nuits ≠ transfert aéroport, répété à l'étape 5 (non bloquant). Textes FR/EN/ES.
- Revue (Submissions) : check-in/out proposés = **dates de transfert** quand il y en a, sinon arrivée + nuits ; badges orange (check-in/out ≠ transferts, nuits tapées ≠ dates, sortie pays avant check-out) ; sortie pays plus tardive = info grise. Badges aussi sur le chemin « Apply to booking » (dates de chambre jamais touchées là).
- Logique : `utils/bileneStay.ts` (+ 9 tests) ; 1042 tests ✅, build ✅. Requête de contrôle : `supabase/diagnostics_form_booking_dates.sql` (lecture seule).
- ⚠️ Brouillons déjà enregistrés sur les téléphones des clients : gardent leur ancien 7 (l'avertissement le signale si un transfert aéroport est saisi).
- ✅ Vu à l'écran sur TEST (25/11, Claude in Chrome) : formulaire FR/EN (vide → 23 nuits auto → « Vous quittez Bilene le samedi 6 février », avertissement sous le champ et à l'étape finale, recalcul quand la dépose change) ; revue d'une demande type #029 insérée en SQL puis supprimée (14/01 → 06/02 proposés, badges orange/gris).
- ⚠️ **Trigger `notify_form_submission` de TEST = URL de PROD** (copie de base) → un formulaire envoyé depuis TEST part en vrais mails. À corriger sur TEST si gui le souhaite.

## 🚕 2026-11-24 — Point taxis (PROD, lecture seule) + 2 bugs corrigés (**gui doit pousser**, aucune migration)
- ✅ `b0cadbd` **Solde Geraldo = courses passées seulement** (page partagée Resumo + onglet Finance admin) : comptait aussi le futur, y compris des trajets sans chauffeur → 34 500 MZN affichés au lieu de ~19 500. Helper `utils/taxiManagerBalance.ts` (4 tests, `date < today`), ligne « à venir (pas encore dû) » à part. Jamais vu à l'écran.
- ✅ `f36673e` **Taxi créé depuis une résa sans chauffeur** → tarif par défaut (≤ 3 pax) au lieu de 0 €/0 MZN (`BookingsPage`). Les trajets existants ne bougent pas.
- ✅ **#035** : 2 trajets passés à 120 € / 6 500 / 1 000 en PROD (24/11, accord gui). Heure 00:00 toujours à renseigner.
- ✅ **Ruiz** : #054 14/11, #038 15/11, #040 21/11 → « Payé » en PROD (24/11, gui : payés). #070 24/11 reste à marquer.
- ✅ **#029** : formulaire du 04/09 = entrée 14/01, transfert aéroport 06/02, mais « nights_bilene » = 7 (défaut jamais touché) → créée 14/01 → 21/01. **Vu le 25/11 : déjà prolongée au 06/02 en PROD.** Cause corrigée, voir « Livré 2026-11-25 ».
- ⬜ Autres dates taxi ≠ séjour : #053 12/12 vs 11/12 (voir plus bas) ; **#084** : transfert **et** sortie du pays le 24/02, check-out 25/02 (9 nuits tapées depuis le 16) → **sans doute une nuit de trop**, à vérifier avec le client.
- ✅ **26/11 — notes chauffeurs** : les 15 trajets à venir (27/11 → 04/03) ont en note (PROD) le lieu de prise en charge ou de dépose (maison/chambre ou San Martinho), le vol et le tél. client, visibles sur les 3 pages taxi. ⚠️ C'est une copie figée : **si une chambre change, la note ne suit pas**. 🔔 **#053 27/11 15h05 sans chauffeur** ; #084 départ 24/02 réglé à 15h45 (heure du vol) ; #035 sans heure ni tél.
- ✅ **Grille logement F&F** (gui, 24/11) : maison partagée, prix par chambre/nuit — vue mer 90 € (1-6 n.) / 85 € (7-21 n.), classique 65 / 60. **H3/F = vue mer, H3/B = classique.** Lignes PROD : #040 = 14 × 85 = **1 190 €** → facture brute 1 614 € ; #070 = 13 × 60 = **780 €** → 1 196 € brut. ✅ Factures **20261124** (#040, réf. 143255) et **20261124-2** (#070, réf. 144092) envoyées par gui, « Sent » le 25/11 → **reste : `paid_at` au règlement (2 248 € net attendus)**. Grille dans `agency_rate_items` (catégorie accommodation, 4 lignes) : migration `2026-11-24_ffly_lodging_rates.sql` (données seules) **appliquée TEST + PROD** le 24/11 ; lignes #040/#070 reliées.
- ✅ **#053 Anne → H3/F** (24/11). **#078 Brachya** : chambre H3/F retirée (note « SANS logement ») → ligne « No room » (sans logement chez nous, convenu).
- ⬜ **#078 — virement en cours (06/12)** : gui valide la note **telle quelle, 664,50 €** (7 cours = 11,5 h dont 4 h à 60 €/h au lieu de 55 ; 30/11 « 45 min » compté 1 h ; aucune location hors cours ; braai du 05/12 12 €). Virement lancé le 06/12, ~3 jours → 🔔 **vers le 09/12 : vérifier l'arrivée, saisir le paiement** ; départ 09/12 → cours après le 06/12 = à facturer en plus. Pizza Baraka 03/12 à 0 €/pers.
- ✅ **Braai 05/12 (PROD, go gui 06/12)** : les 2 de #083 ajoutés à la main (12 € chacun → #083 309 → 333 €) — la fiche, créée le 06/12, n'avait pris que les présents du 06/12. **Bouton « ＋ Guests staying on this date »** dans la fiche repas (`NowView.tsx` `addStayingGuests`) : ajoute les clients présents à la date du repas, sans retirer personne ni toucher aux moniteurs ; build ✅ 1083 tests ✅, **gui doit pousser**, pas vu à l'écran. 🔔 Groupe hors app à ajouter au braai par gui (en « extra » ou après saisie des résas → bouton).
- ✅ **#053 départ tranché (07/12, PROD, validé gui)** : **11/12, taxi 10h00** de H3 ; sortie du pays 11/12 ; locations 05+07/12 45 → 40 € (client 282 € dus, 0 payé). F&F 1 990 brut / 1 592 net, facture à créer. ⬜ Reste : l'aile qu'elle proposait de nous acheter. Historique : F&F (dossier **143600**, mail 15/10 + avis de réservation) = 27/11 → **11/12**, 14 nuits, AF 7126 15:45 ; son formulaire (15/11) = sortie **12/12**, vol 4Z0273 15:45, taxi 13:15 (trop tard). Aucun mail d'Anne avec un nouveau billet → **lui demander** (WhatsApp ou à l'arrivée). Taxi retour en base : 12/12 13:15. En suspens aussi : elle proposait (16/10) de nous **acheter une aile** et de la ramener — gui « j'en parle à ma partenaire », pas de suite trouvée.
- ✅ **#053 (04/12, PROD, validé gui)** : logement F&F 14 × 85 = 1 190 € (chambre H3/F rattachée via `booking_room_prices`, 70 €/n figé comme #040) + 2 transferts voiture 160 € (taxis 27/11 et 12/12 rattachés). Client : **160 €** (location wing 40 + extra bagage 120, décision gui). 🔔 Facture F&F à créer (brut 1 990 €, réf. 143600) — après les 4 h de cours restantes ; date retour 11/12 vs 12/12 toujours à confirmer.
- ✅ **#053 cours wing (04/12, PROD, validé gui)** : « stage privé 4x2h » = **8 h** (Anne, mail 08/10 : « 2 x 4h » ; même lecture que #026, facturée 16 h et payée par F&F) → **2 lignes F&F « Pack cours Wing privé 4h » à 240 €** (prix kite comme #026, grille dit 200) = 480 € ; cours 30/11 + 01/12 rattachés à la 1re (4/4 h) → client 1 615 → 1 380 € (reste = surtout la chambre, voir ligne logement F&F ci-dessus). 🔔 **4 h restent dues à Anne avant le 11/12** (auto-rattachées à la 2e ligne quand saisies au Daily). Location wing à **40 €/½ j** (promis 08/10), type Wing depuis le 03/12. **Rien dans l'app pour le 28-29/11** (vérifié 03/12 : seuls 30/11 + 01/12 avec Rémi). Tout est aussi dans les notes de la résa.
- 🔔 Questions rentabilité (24/11) : **loyer H3 de novembre** absent de `house_rentals` (seul 23/09→23/10, 500 €) → coût invisible en compta ? **North Wind 20/11 de #070** à 0 € client, 18,18 € payés au prestataire (#040 l'a payé 35 €) → offert ou oublié ? Transfert via F&F : 160 − 20 % = 128 € pour 107 € de coût → +21 €/trajet seulement.
- Libellés logement #040/#070 nettoyés (imprimés sur la facture : plus de « H3/F » ni « grille »). Les transferts s'impriment depuis le taxi (« Transferts aller Maputo - Bilene le … »), pas depuis la note. Réf. F&F : #040 = **143255**, #070 = **144092** (en tête des notes de résa) → à taper dans « agency ref » à la création de la facture. **Règle (gui, 24/11) : toute résa F&F porte sa réf. de dossier dans ses notes dès qu'elle est connue.**
- 💭 **Envoyer la facture agence par l'app** (demande gui 24/11) : proposé, pas commencé — voir réponse du 24/11.
- ✅ **F&F — 11/12 (PROD, validé gui)** : #040 (20261124) + #070 (20261124-2) **payées le 04/12** (2 248 € net). **#053 facturée** n° 20261211, réf. 143600, 1 990 brut / 1 592 net (pas encore marquée envoyée) ; cours imprimés « Pack cours Privé 4h (wingfoil) » via note de ligne (comme #026 à 240 ; l'article « Wing privé 4h » de la grille est resté à 200, jamais tranché) ; 8 h facturées à F&F, 2 h non données rendues au client (remise 120 €), client soldé. Reste : marquer #053 envoyée puis payée.
- ✅ (historique, clos 11/12 — voir ligne ci-dessus) **F&F — point facturation** : #022 et #026 facturées + payées (06/11). **À facturer : #040** (2 transferts 320 + gardiennage 104 + chambre H3/F 14 n. à 0 € « prix à définir ») **et #070** (2 transferts 320 + gardiennage 96 + chambre H3/B 13 n. à 0 €) → **bloqué par le prix de la chambre F&F**. **#053** (27/11→11/12) : lignes posées le 04/12 (cours 2 × 240, logement 1 190, transferts 2 × 160 = 1 990 € brut) ; location wing + extra bagage à la charge d'Anne ; facture à créer. Prix chambre : **aucun précédent** (#022/#026 logés par San Martinho via l'agence, pas de ligne logement ; grille F&F sans article logement) ; prix publics figés en interne H3/F 70 €/n → 980 €, H3/B 50 €/n → 650 € ; commission F&F 20 % déduite du brut. #040 côté client (cours, 2 locations, t-shirts, North Wind, 3 braais = 261 €) **soldé** (261 € cash MZN le 20/11). #022 : pas de doublon (2 lignes = 2 trajets, rattachement seul de travers).
- ℹ️ #060 retour 24/11 : conduit par gui (100 €, seulement l'essence) — normal. #060 arrivée Big Taxi : −11 € (160 € pour 12 000 MZN).

## ✅ Livré 2026-11-22 — « Own accommodation » ≠ San Martinho (**gui doit pousser** ; migration `2026-11-22_guest_arranged_accommodation.sql` TEST+PROD ✅, curl anon 200 sur les 2)
- Problème (gui) : les clients logés par leurs propres moyens étaient rangés dans San Martinho → nuits vendues gonflées, planning SM faux, confirmation « Géré par San Martinho ».
- Drapeau `accommodations.guest_arranged` + hébergement « Own accommodation » (other, per-stay, 4 emplacements OWN-1..4, lignes vides masquées). Effets : hors « Nights sold », **compteur à part** « Nights in own accommodation » (décision gui) ; confirmation « Logement personnel · Organisé par vos soins » (sans nom d'emplacement ni prix) ; wizard sans champs coût/prix ; case dans Options → Accommodations.
- **Bug corrigé au passage** : un séjour SM était compté 2× dans les nuits vendues (emplacement SM-x + séjour externe). Désormais le séjour porte les nuits ; emplacement sans séjour saisi = 1 × nuits de la résa. → le chiffre « Nights sold » **baisse** à l'écran, c'est normal.
- Aussi corrigé : la case « hide the rooms nobody is in » n'était jamais enregistrée (absente de l'insert/update).
- PROD : Lama (#086) SM-6 → OWN-1, Patrick & Marie (#083) SM-4 → OWN-2 (séjours externes rattachés, prix 0). Les autres SM confirmés par gui.
- Patrick & Marie : séjour externe 16→23/11 aligné sur la résa (→ 05/12, gui : « partent en décembre »).
- Tests : +4 (`utils.test.ts`, `bookingOrder.test.ts`), 1020 ✅, build ✅. **Vu sur PROD (localhost, lecture seule) ✅** : planning OWN-1 Lama / OWN-2 P&M / OWN-3 libre, SM-6 masqué ; compta Nuits vendues 305 + « Nuits en logement perso » 103 (84+19) ; confirmation #086/#083 « Logement personnel · Organisé par vos soins », sans prix.

## 🚧 2026-11-22 — Compta : grille « Day by day » + saisie directe (demande Teresa)
**Étape 1 livrée (gui doit pousser, aucune migration)** — fiche résa (compta), section « Day by day » au-dessus du détail, **desktop seulement** (`hidden md:block`).
- Grille voyageurs × jours (arrivée → départ inclus, élargie aux lignes hors séjour), ligne « Whole group » pour ce qui ne nomme personne (résa d'une personne → son nom), colonne Total (h de cours, jours de location par type, jours C, €).
- Cases : L/W/S cours (h), K/B/F/Surf/Foil location (½ = demi-journée), C center access, C+ extra nommé « center access », + extra ; interrupteur « Meals & activities » (🍽 🎯, mémorisé `bf_day_grid_meals`). Agence = pointillé, 0 €. Survol = détail + prix. Jour passé d'un kiteur sans cours/location/C → « – ».
- Alertes : location kite/full + C même jour (case rouge) ; cours/locations sans voyageur ; `num_center_access` ≠ nb de cases « own gear ».
- Décisions gui : center access **reste la formule** (C sur chaque nuit des « own gear ») ; ajouter un jour = extra « Center access » pour le voyageur (lu « C+ ») ; retirer un jour = Discount (au niveau résa, pas visible dans une case — les extras ne peuvent pas être négatifs).
- Code : `components/accounting/dayGrid.ts` (pur, 14 tests `dayGrid.test.ts`) + `BookingDayGrid.tsx`. Vue sur PROD le 22/11 (#056, #077 : chiffres = détail du prix). Largeur bornée (`w-0 min-w-full`, `54f6d6d`, autre session) : un séjour de 84 j poussait les boutons hors écran.
- 🔔 Choix à valider : seule une location **kite ou full** déclenche l'alerte « facturé deux fois » (une board seule avec son propre kite = plausible).

**Étape 2 livrée (gui doit pousser, aucune migration)** — saisie directe depuis la grille :
- Clic sur un jour → menu (titre = voyageur + date) : Lesson · Rental · Center access · Extra. Glisser sur plusieurs jours d'une ligne → même menu sans Lesson, « × N » : **une ligne par jour**, écrites en un seul insert. Clic sur un élément → son formulaire (cours de groupe d'une autre résa : non cliquable, il se modifie là-bas). Échap / clic ailleurs / défilement ferme le menu.
- Aucun formulaire neuf : `EditLessonModal` / `EditRentalModal` (props `title`, + `isNew` pour le cours : fige `price_per_hour` + `instructor_rate` au tarif du jour, comme le Daily) et `ExtraLineForm` (sorti de `BookingFinances.tsx` dans son fichier ; props `preset`, `dates`). Pré-remplissage pur dans `gridDrafts.ts` (4 tests) : board journée au prix de grille, cours privé 2h 9:00 avec le dernier moniteur de la résa ; « Center access » = extra au `center_access_rate` de la résa.
- Handlers compta ajoutés : `addRentals`, `addLesson` (puis matériel par voyageur, séquencé), `addBookingCharges`.
- **Essayé sur TEST le 22/11** (Chrome, #056 vide sur TEST) : glisser Julie 10→12/11 → « Location × 3 » → 3 boards 30 € (+90) ; clic Théodore 13/11 → cours privé 2h, Tere, 120 € figé ; glisser 14→15/11 → « Center access × 2 » → 2 « C+ » à 7 € ; clic sur un « B » → « Modifier la location » sans ouvrir le menu ; rechargé : tout en base, total 470 → 694 €. Navigateur remis sur PROD. ⚠️ Ces 6 lignes de test sont restées sur TEST (#056).
- Bug trouvé à l'essai et corrigé : un cours kite créé envoyait `discipline: undefined` → supabase-js nomme la colonne, Postgres reçoit NULL (`not-null constraint`). La clé est maintenant absente. L'échec, lui, était bien signalé et annulé à l'écran.

## ✅ Livré 2026-12-06 — Page client lisible sur mobile `2660049` (**gui doit pousser**, aucune migration)
Les guests trouvaient les liens partagés illisibles sur téléphone. Fait : **« Day by day » par défaut sous 768 px** (1re visite ; un choix mémorisé `share_view` l'emporte) ; **jours vides plus affichés** (renverse le choix du 21/11 — clé i18n `day_nothing` supprimée) ; **même repas de plusieurs voyageurs = 1 ligne** « Tout le groupe » (dining seulement, cours/locations restent séparés) ; cours couverts sans suffixe « — forfait X » (« Inclus » le dit) ; `displayFirstName` coupe aussi sur la virgule (« Loic, Guy, Michel » → « Loic »). Vu en iframe 400 px sur TEST #22.
Puis `b22eadf` (ligne Solde en haut) et `e482c51` (typo).
**2e passe (06-07/12, « global d'abord, détail au clic »)** — remplace le défaut mobile ci-dessus : **« By type » redevient le défaut** partout ; **tout replié sur tous les écrans** (sections, Paiements compris) ; **répartition par personne en premier**, ≥ 2 voyageurs, 1 ligne par personne (sélecteur + somme seulement une fois ouvert ; panneau compta inchangé) ; en-têtes parlants (« 11,5 h », « Inclus » si tout est pris par l'agence) ; mobile : case « matériel » du haut masquée, bouton dans la section ouverte et à côté de « Prix » en Day by day ; bloc agence = jauge repliée, **traduite** FR/EN/ES (`AgencyHoursGauge` props `text`/`fmtNum`, admin reste en anglais).
**Pas fait (pistes)** : carte mobile « By type » en 2 lignes au lieu de 6 ; un seul bloc Total/Payé/Solde en haut ; jours repliés en Day by day.

## ✅ Livré 2026-11-21 — Page client : vue « Day by day » (**gui doit pousser**, aucune migration)
- Interrupteur « By type / Day by day » au-dessus des sections (défaut : By type, mémorisé sur l'appareil `share_view`). Jour par jour = une carte par jour de l'arrivée à **aujourd'hui** (jours vides gardés : « Nothing that day »), dedans qui a fait quoi ; carte « Whole stay » (logement, center access) ; ce qui est réservé après aujourd'hui = une ligne « N more items… (X €) ».
- Interrupteur « Prices » (vue jour seulement, `share_prices`). Compteur « So far » : h de cours + jours de location par personne.
- Location/taxi sans voyageur → « Whole group » (même lecture que la répartition, qui le partage) ; résa d'une personne → son nom.
- Source unique : la liste `splitItems` (remontée hors de la répartition) → `utils/dayJournal.ts` (testé). Changement de bord : locations et taxis **couverts par l'agence** apparaissent maintenant à 0 € « included » (comme les cours) — aussi dans la répartition par personne.
- Pas dans la vue : activités payées directement au prestataire (pas sur la facture), repas à 0 €. Idées non retenues : mémoire `project_2026-11-21_client_share_day_view_ideas`.
- Reste : voir à l'écran (téléphone surtout).

## ✅ Livré 2026-11-19 — Activité du Daily modifiable en entier (**gui doit pousser** ; migration `2026-11-19_activity_day_link.sql` TEST+PROD ✅, curl anon 200 sur les 2)
- ✏️ d'une carte activité = même formulaire qu'à la création : nom, créneau, notes + « Bill to guests » (voyageurs, prix/pers., notre coût). Avant : nom/créneau/notes seulement.
- Lien carte → factures : `activity_bookings.day_activity_id`. Enregistrer réécrit les lignes résa par résa (même id, prestataire gardé), en crée pour une nouvelle résa, supprime celles des résas retirées ; décocher retire l'activité des factures (avertissement affiché). Prix/pers. différents entre résas (ligne retouchée en compta) → avertissement, un seul prix appliqué.
- Création : carte puis factures dans **un seul handler** (FK) — avant, 2 écritures parallèles.
- Reste : essai à l'écran (✏️ sur « North Wind Spot » du 20/11). Supprimer une carte supprime maintenant ses factures (cf. « Livré 2026-12-06 »).

## ✅ Livré 2026-11-15 — Compteur d'usage gui/Teresa (`a6310a7`, **gui doit pousser** ; migration 15c passée TEST+PROD ✅, curl anon fermé)
- Options → Database → **Usage** : pages + onglets ouverts par compte (`gui` / `teresa` = partie locale de l'email), filtre 7/30/90 j/tout. Ouvertures, pas temps passé ; pages partagées exclues.
- Coût nul : compteurs en mémoire (`lib/usageTracker.ts`), un seul RPC `track_page_views` à la mise en arrière-plan ou toutes les 5 min ; échec avalé. Table `page_views` = 1 ligne/compte/clé/jour ; lecture agrégée par `get_page_usage`.
- Ajouter un onglet au compteur : `useTrackTab('<page>', tab)` dans la page. Non compté : onglets de la fiche Clients.
- Reste : voir le panneau se remplir à l'écran après push.

## ✅ Livré 2026-11-15 — Pages partagées : une lecture ratée se dit (**gui doit pousser**, aucune migration)

Suite du cas #065 (section Repas disparue en silence). `utils/shareLoad.ts` (`loadCheck` compte les lectures ratées — « 0 ligne » d'un `.single()` n'en est pas une —, `retryOnce` relance le chargement une fois après 1,5 s) + `components/common/LoadIssueBanner.tsx` (bandeau « informations incomplètes — Recharger » et écran « impossible de charger, vérifiez la connexion », FR/EN/ES/PT). Branché sur les lectures **essentielles** de 6 pages : client (24 lectures + la résa elle-même : un réseau coupé n'affiche plus « Réservation introuvable », et le solde porte « peut-être incomplet »), walk-in, gestionnaire taxis, chauffeur, prestataire d'activités, moniteur. Restent tolérantes, exprès : noms d'élèves et onglet prévisionnel (moniteur), vols (gestionnaire), noms (Forecast). Hôtel partenaire avait déjà son écran d'erreur. **Avant d'activer** : chaque lecture vérifiée en anon sur PROD (vrais liens client/chauffeur/gestionnaire/moniteur ; walk-in et prestataire sans lien actif → colonnes vérifiées sans token) → toutes 200, donc pas de bandeau à tort. Tests : `shareLoad.test.ts` (10) + `LoadIssueBanner.test.tsx` (4) ; build ✅ ; 971 tests ✅ sauf `PalmeirasTimeline` (pré-existant). Jamais vu à l'écran en échec réel (difficile à provoquer ; rendu testé). 💭 Reste possible : pages partagées toujours en anonyme même chez gui (`lib/supabase.ts`), et remonter ces échecs dans `client_errors`.

## ✅ Livré 2026-11-15 — « Répartition par personne » (**gui doit pousser** ; migration 15b déjà passée TEST+PROD)

Code : `utils/perPersonSplit.ts` (qui porte chaque euro, centimes résiduels en rotation) + `components/accounting/bookingSplit.ts` (lignes de la compta, mêmes filtres que `computeBookingTotal`) + `components/common/PerPersonSplitView.tsx` (affichage commun) ; branché dans `BookingFinances` et `ClientSharePage` (qui bâtit ses lignes depuis ses propres sections). Sélecteur « For » dans le formulaire d'extra (≥ 2 voyageurs) + « → prénom » dans la liste. « Invité » remplacé par « Voyageur(s) » partout dans l'admin FR. Tests : 14 + 9 + 4 (dont #056 → 677 + 812 = 1 489, résa agence, Palmeiras payé en direct, San Martinho à 0, walk-in, groupe d'une autre résa). Build ✅, tests ✅ sauf `PalmeirasTimeline` (date du jour, pré-existant). Planche Crazy Fly #056 rattachée en PROD au voyageur désigné par gui. **Vu sur TEST le 15/11** (Chrome, localhost remis sur PROD ensuite) : page client #022 (agence F&F : cours « Inclus », Σ 164 = total 164) et #021 (½ sur le logement, Σ 1 110 = total, interrupteur OK, clic sans replier la section) ; compta #021 = mêmes chiffres, sélecteur « Pour » affiché (formulaire annulé, rien écrit) ; mobile 400 px (iframe) sans débordement. Page client vue **avec la session admin** du navigateur : lecture anon des 2 colonnes vérifiée à part (curl). Déjà là avant, pas de mon fait : ▶ rendus en carrés emoji sous Windows, virgule dans un prénom TEST. Spec d'origine :

Aujourd'hui « Per-guest breakdown » existe **deux fois** (`BookingFinances.tsx:1124` admin, FR « Détail par invité » ; `ClientSharePage.tsx:821` client, FR « Détail par voyageur ») et ne répartit que cours / locations / repas / activités → la somme ≠ total de la résa. Bug au passage : la version admin ne retire pas les lignes agence.
Décisions gui :
- **Tout** est réparti : logement, séjour externe et taxis **à parts égales** entre les voyageurs de la résa (pas de lien voyageur ↔ chambre ni voyageur ↔ trajet) ; center access aux seuls « own gear » ; centime résiduel attribué pour tomber juste.
- **Option A** : chaque carte = **sa part du séjour** ; paiements / remises / reste restent au niveau de la résa. Invariant testé : Σ parts = `computeBookingTotal`.
- **Extras : champ facultatif « pour qui »** → migration `booking_charges.participant_id` (nullable, FK `booking_participants` ON DELETE SET NULL) + **GRANT SELECT (participant_id) TO anon** (la table est en GRANT colonnes). Vide = parts égales. Sélecteur « For » dans le formulaire d'extra (compta). Migration TEST+PROD **avant** le push (colonne nommée dans les selects).
- **Interrupteur** « Whole stay / Activities only » (la 2e = l'affichage actuel), **« Whole stay » par défaut** partout (admin + client).
- **Nom** : FR « Répartition par personne », EN « Split per person », ES « Reparto por persona ». Et remplacer « Invité(s) » partout dans l'admin FR (`bookings.ts` step_guests, `planning.ts` msg_no_guests_checked_in / label_show_all_guests / label_guests, `accounting.ts` dash_guest_col).
- Plan : 1 util pur partagé (`utils/perPersonSplit.ts`) + tests sur cas réels (#056, résa agence, San Martinho, walk-in), puis les 2 écrans branchés dessus ; si Σ ≠ total, l'écran l'affiche au lieu de mentir.

## 🚨 Migrations SQL — registre

✅ **`2026-12-10d_quote_booking.sql`** — TEST ✅ + PROD ✅ (10/12), curl anon 42501. Additive (`quotes.booking_id`).

✅ **`2026-12-10b_quote_share_enum.sql`** + **`2026-12-10c_quote_share.sql`** — TEST ✅ + PROD ✅ (10/12), curl anon OK. Additive (enum `quote`, `quotes.client_snapshot(_at)`, RPC `quote_share()`).

✅ **`2026-12-10_quote_pdf.sql`** — PROD ✅ + TEST ✅ (10/12, TEST repassée sur demande de gui). Additive ; bucket public `quote-photos` (anon lit les photos par URL, ne liste pas). Photos téléversées sur les deux bases.

✅ **`2026-12-04_instructor_students.sql`** (TEST ✅ + PROD ✅ 2026-12-04 par Claude, go gui ; fonction seule, aucune table ouverte ; curl anon : TEST lien moniteur temporaire → ses élèves, sans token / token bidon → [] ; PROD lien de Rémi → 15 lignes, sans token → []).

✅ **`2026-11-15b_split_per_person.sql`** (TEST ✅ + PROD ✅ 2026-11-15 par Claude, accord gui ; curl anon sur les deux : `booking_charges.participant_id` et `booking_participants.brings_own_gear` → 200 ([] sans token, sa résa avec un token client) ; `booking_charges.notes` et `booking_participants.passport_number` → toujours 42501) — « pour qui » sur un extra (FK ON DELETE SET NULL) + `brings_own_gear` lisible par la page client. Strictement additive. Passée AVANT le push (l'admin écrit `participant_id` à chaque extra).

✅ **`2026-11-15_dining_share_policy_perf.sql`** (TEST ✅ + PROD ✅ 2026-11-15 par Claude, accord gui ; curl anon : TEST #22/#21/#23 → 4/3/1 repas, sans token et token bidon → [] ; PROD lien #065 → ses 3 repas dont le braai 12 €, **20 ms côté serveur** contre 3 291 ms) — la page client partagée perdait la section **Repas** en silence (#065, 15/11 : braai 12 € absent, solde faux ; chez un admin connecté tout allait bien). Cause : la policy anon `anon_read_dining_events` joignait `booking_participants`, dont la propre policy rappelle `share_ctx()` à chaque ligne → 3,29 s > `statement_timeout` anon de 3 s → **57014**, avalé par `diningRes.data ?? []`. Correctif : helper `share_participant_ids()` (SECURITY DEFINER, mêmes droits que `share_booking_id`) appelé une fois via `(SELECT …)::text[]`. Même périmètre. Testé PROD en transaction annulée : **96 ms**, mêmes 3 repas. Vérif : pied du fichier (curl anon token `client` → 200 avec ses repas). 💭 Après : la page devrait signaler une section qui n'a pas pu charger au lieu de la cacher.

💭 **Audit perf RLS anon (15/11, PROD, transaction annulée)** — 10 profils (8 types de lien actifs + client #065 + sans token) × 29 tables : tout < 70 ms (max : `lessons` en token client 69 ms, `booking_participants` en token moniteur 53 ms) ; RPC des pages partagées 2 à 42 ms (`palmeiras_statement`). Plus aucune policy qui interroge une table RLS **en boucle** (le cas multiplicatif de `dining_events`). Reste un coût **linéaire** : ~20 policies appellent `share_type()`/`share_booking_id()` sans `(SELECT …)`, donc par ligne (~0,85 ms/ligne sur `lessons`, 82 lignes) → limite 3 s vers ~3 500 cours, soit plusieurs saisons sans archivage. Préventif possible, sans urgence : envelopper tous les appels `share_*()` en `(SELECT …)` (même périmètre, une migration, curl de chaque page partagée). + page client : afficher « section indisponible » au lieu de cacher une section dont la requête a échoué.

✅ ~~**`2026-11-08b_booking_travel_mode.sql`**~~ (TEST ✅ / PROD ✅ le 10/11, **curl anon ✅** : 4 colonnes → 200, `notes` → 42501). Passée APRÈS le push : la page Taxis PROD a montré le bandeau « bookings.arrival_by does not exist » jusque-là (signalé par gui). Rappel — n° de vol sur la résa :
`bookings.arrival_by / arrival_detail / departure_by / departure_detail` (+ CHECK sur `*_by`) + GRANT
anon des 4 colonnes (page chauffeur, décision gui). **Strictement additive.** ⚠️ **À passer AVANT le
push** : sinon la conversion d'une demande du nouveau formulaire échoue (alerte), la page Taxis admin
affiche un bandeau d'erreur et perd les vols (les noms restent : lecture séparée), la page chauffeur
perd les vols en silence. Une résa sans vol saisi s'enregistre quand même (colonnes non nommées).
Vérif : pied du fichier (`select=id,arrival_by,…` → `[]` 200 ; `notes` → 42501).

✅ **`2026-11-08_palmeiras_mzn_base.sql`** (TEST + PROD ✅ 2026-11-08 par Claude, avec accord de gui : colonnes + tarifs + RPC, curl anon vérifié sur les deux — settlements → 42501, accommodations sans token → [], RPC sans token → null ; RPC avec jeton palmeiras simulé (transaction annulée) → `palmeiras_price_mzn` sur chaque séjour, aucun prix de vente ; md5 de la fonction identique TEST = PROD) — compte Palmeiras en meticals : `accommodations.palmeiras_price_mzn` (prix public du Palmeiras, tarifs gui See View 5 = 12 000, B1 = 4 000, B2 = 8 000, B3 = 8 000, B4 = 4 000), `amount_mzn` sur `palmeiras_settlements` / `palmeiras_entries` / `payments` (CB terminal Palmeiras), `gross_amount_mzn` / `net_amount_mzn` sur `palmeiras_reversals`, RPC qui les rend. Rien n'est supprimé (`cost_per_night_mzn` n'est plus lu, colonne morte à archiver puis supprimer un jour). Vérif : pied du fichier.

✅ **`2026-11-01b_eur_mzn_rates.sql`** (TEST + PROD ✅ 2026-11-06 par Claude, avec accord de gui — le code `491ee4d` était parti en prod le 06/11 à 15 h 06 sans elle ; base + curl anon vérifiés : 1 taux 70 depuis 2000-01-01, anon → 401/42501, RPC sans token → null ; **gui doit relancer le MCP**) — table `eur_mzn_rates` (admin seul), trigger qui recopie le dernier taux dans `taxi_pricing_defaults.eur_mzn_rate`, `accommodations.cost_per_night_mzn`, RPC `palmeiras_statement()` qui rend les taux et le tarif MZN. Aucun chiffre ne bouge au passage (une ligne au taux actuel depuis 2000-01-01). Rien n'est supprimé. Vérif : pied du fichier (`eur_mzn_rates` anon → 401/42501 ; RPC sans token → null).

✅ **`2026-11-01_center_access_rate_7.sql`** (TEST + PROD ✅ 2026-11-01 par Claude, vérifié en base) — DEFAULT 7 + séjours en cours/à venir de 5 à 7 € (14 résas PROD) ; terminés, annulés et tarifs à 0 inchangés.
✅ **`2026-10-30e_palmeiras_rent_paid.sql`** (TEST ✅ 2026-10-30 par Claude ; PROD ✅ vérifiée en base le 2026-11-01 : colonne présente) — `palmeiras_settlements.rent_month` + RPC qui la rend. Rien n'est supprimé.

✅ **`2026-10-30d_palmeiras_entries_date.sql`** (TEST ✅ 2026-10-30 par Claude ; PROD ✅ passée par gui le 2026-10-30, vérifiée en base — le formulaire Revenu/Dépense écrit la colonne `date`) — `palmeiras_entries.date` + RPC qui la rend. Rien n'est supprimé (le `REVOKE … FROM PUBLIC` re-pose le droit de 30b). Vérif : `SELECT count(*) FROM palmeiras_entries WHERE date IS NULL` → 0.

✅ **`2026-10-30c_palmeiras_statement_bungalows.sql`** (TEST ✅ 2026-10-30 par Claude ; PROD ✅ vérifiée en base le 2026-11-01 : la RPC rend `bungalows`) — `CREATE OR REPLACE palmeiras_statement()` + clé `bungalows` (noms) pour que la frise montre aussi les bungalows vides. Rien n'est supprimé (Supabase signalera le `REVOKE … FROM PUBLIC`, il re-pose le même droit qu'en 30b). Vérif : token palmeiras → `"bungalows": [...]`.

✅ **`2026-10-30_palmeiras_link_type.sql` (SEULE) PUIS `2026-10-30b_palmeiras_statement.sql`** (TEST ✅ 2026-10-30 par Claude ; PROD ✅ passée par gui le 2026-10-30, curl anon vérifié : sans token → null, table → 42501 ; empreinte TEST = PROD — code `4c46a71` à pousser) — type de lien `palmeiras`, `palmeiras_rents.amount_mzn`, table `palmeiras_settlements` (admin only), RPC `palmeiras_statement()` (token `palmeiras` seul). Vérif curl (pied du fichier) : sans token → `null` ; token client → `null` ; token palmeiras → l'objet ; `palmeiras_settlements?select=*` → 42501. Résultats TEST : identiques.

⏳ **`2026-10-27_dining_event_costs.sql`** (**à passer par gui, TEST puis PROD, AVANT de pousser le code**) — événements de l'onglet Now : case « Count in the day's figure » + coût prestataire (total / par personne) + lien vers la dépense créée. Table neuve `dining_event_costs`, admin seulement (`REVOKE ALL` anon) ; **séparée de `dining_events` exprès** : la page client partagée la lit en `select('*')`, un coût y aurait fuité. Rien ajouté à `expenses` (le lien est dans `expense_id`). Vérif (pied du fichier) : curl anon → 42501. Le total du Daily est NET du coût ; moniteurs mis à 0 seulement à la coche (sur un dîner leur repas est retenu sur la paie). Code : `utils/diningEventCosts.ts` (testé), NowView, LessonWeekView.
⏳ **`2026-10-27b_share_gear_columns.sql`** (à passer par gui, TEST puis PROD ; pas bloquant pour pousser) — `GRANT SELECT` anon sur `lessons(kite_id, board_id)` et `equipment_rentals(board_equipment_id)` : sans elle la page client n'affiche simplement pas le matériel (requêtes séparées, 42501 = « aucun »). Livré en même temps : matériel entre parenthèses en compta (cours + locations, par voyageur) et sur `ClientSharePage` (case « Show equipment » : cochée en desktop, décochée en mobile) ; page client traduite FR/EN/ES (`data/i18n/clientShare.ts`, sélecteur en haut, langue du navigateur par défaut, choix mémorisé). Limite : le matériel par rider d'un cours de groupe (`lesson_participant_gear`) n'est pas lisible par anon → la page client montre le kite/board du cours.

> **Ordre du lot 2026-10-19** : `19` (TEST+PROD) → `19b` (TEST seul) → `19c` (TEST+PROD) → **push du code**.
> `19d` **repoussé (décision gui 2026-10-19)** : le code marche sans lui ; à reprendre dans quelques semaines,
> idéalement en ajoutant une table d'archive des colonnes supprimées. Passer `19b` avant (il nomme `lesson_clients`).

✅ **`2026-10-24_agency_package_hours.sql`** (TEST ✅ 2026-10-24 par Claude, testé en transaction annulée : rattachements attendus sur 6 insertions dont un INSERT multi-lignes, résa directe intacte / PROD ✅ passée par gui 2026-10-24, vérifiée : trigger présent, attach non exécutable par anon, RPC avec vrais tokens #22 → Fun & Fly 14 h, #26 → 8 h ; curl anon sans token → [] 200) — trigger qui rattache tout seul une leçon (Daily) d'une résa agence au forfait cours où elle tient + RPC `share_agency_package()` (nom de l'agence + heures incluses, aucun prix) lue par la page client. Sans elle, le code marche : pas de bloc agence sur la page client, rattachement toujours à la main (⚡). Vérif : pied du fichier.

✅ **`2026-10-19c_expenses_category_nullable.sql`** (TEST ✅ / PROD ✅ passée par gui 2026-10-19, vérifiée : category YES / category_id NO sur les deux ; dépense créée sur TEST avec le nouveau code → category NULL, category_id OK) — `expenses.category` DROP NOT NULL, `category_id` SET NOT NULL (36/36 remplies). Sans elle, le code poussé ne peut plus créer de dépense. Vérif : pied du fichier.

⏸️ **`2026-10-19d_drop_dead_columns.sql`** (**REPOUSSÉ** — plus tard, TEST puis PROD, après le push + MCP relancé) — supprime `bookings.amount_paid`, `email_logs.delivered_at/opened_at`, `expenses.category`, table `lesson_clients`. Contrôle préalable dans le fichier (3 zéros attendus). Gardés : `clients.passport_number`, `lesson_intents.estimated_days` (champs en service).

✅ **`2026-10-19_revoke_internal_functions.sql`** (TEST ✅ / PROD ✅ passée par gui 2026-10-19, vérifiée : 4 fonctions anon_exec=false, search_path figés, curl anon ping → 401, resolve_share_token → 200, cron toujours là) — retire EXECUTE à anon/authenticated/PUBLIC sur `ping_brevo_keepalive` (RPC appelable par n'importe qui → requête Brevo), `notify_*` et `rls_auto_enable` (ménage) ; fige le search_path de `notify_form_submission`, `share_param`, `share_type`. Vérif (pied du fichier) : 4 lignes `anon_exec = false` ; curl anon `rpc/ping_brevo_keepalive` → 401 ; `rpc/resolve_share_token` → 200.

✅ **`2026-10-19b_TEST_ONLY_align_anon_grants.sql`** (TEST ✅ 2026-10-19 ; empreintes md5 GRANT anon table + colonnes **identiques TEST/PROD** ; 7 pages partagées TEST sans erreur ; bookings?select=* → 401 sur les deux) — recopie sur TEST les GRANT anon de PROD (TEST en donnait bien plus : bookings 37 colonnes vs 9…) pour qu'un GRANT oublié casse TEST comme il casserait PROD. Trouvé en le préparant : `ForecastSharePage` lisait `equipment` en `*` → 42501 en PROD (corrigé dans le code, `select id, name`). Vérif : Claude refait l'empreinte TEST vs PROD + pages partagées sur TEST.

✅ **`2026-10-18b_rental_enum_values.sql` PUIS `2026-10-18c_rental_type.sql`** (TEST ✅ / PROD ✅ passées par gui 2026-10-18, code poussé ; vérifié : 5 tarifs jour en PROD, 4 colonnes présentes, curl anon PROD `rental_type,list_price,client_note` → 200, `notes` et `board_equipment_id` → 42501 ; ⚠️ TEST laisse `notes`/`board_equipment_id` lisibles par anon = GRANT plus ouverts que PROD, déjà connu) — une location enregistre enfin son type (kite/board/full/surf/foil/other) : `equipment_rentals.rental_type`, `board_equipment_id` (planche d'un Full), `list_price` (prix de grille figé → remise visible), `client_note` (seule note lisible par le client ; `notes` = interne) + 5 tarifs « journée » (kite 60 / board 30 / full 80 / surf 40 / foil 70, `rental_*_day`, éditables dans Options → Pricing). Passé non rattrapé (NULL → l'écran retombe sur la catégorie du matériel). Vérif (pied du fichier c) : 5 lignes `rental%_day` ; curl token client `select=rental_type,list_price,client_note` → 200, `select=notes` et `select=board_equipment_id` → 42501.

⏳ **`2026-10-18_booking_charges.sql`** (**à passer par gui, TEST puis PROD, AVANT de pousser le code**) — lignes « Extras » d'une résa : table `booking_charges`
(date, libellé, catégorie accommodation/food/equipment/other, quantité × prix unitaire €, note interne), FK RESTRICT vers bookings, `admin_all`, anon = GRANT colonnes
sans `notes` + policy token `client` scopée à sa résa. Vérif (pied du fichier) : curl anon nu → `[]` ; token client → ses lignes ; `select=notes` → 42501.

✅ **`2026-10-16e_taxi_driver_6500.sql`** (TEST ✅ / PROD ✅ passée par gui 2026-10-16, vérifiée en base : défauts + Ruiz à 6500, 23 trajets à venir à 6500, 0 restant à 6000 ; 2 trajets à 168 €/6000 laissés tels quels) — chauffeur Aéroport ↔ Bilene 6000 → 6500 MZN (manager 1000, client 120 € inchangés) :
défauts, chauffeur au tarif standard (Ruiz), trajets à venir à 120/6000/1000. Vérif : le SELECT de fin → plus aucune ligne à 6000. Code déjà à 6500 (fallbacks).

✅ **`2026-10-16d_delete_protections.sql`** (TEST ✅ / PROD ✅ passée par gui 2026-10-16, vérifiée en base : 17/17 `r` sur les deux) — 17 FK passent en
`ON DELETE RESTRICT` : client → résas/cours ; résa → paiements/cours/facturation agence ; chambre occupée → hébergement ; moniteur → dettes/paiements ;
provider/hôtel partenaire → résas/règlements ; agence → résas (était SET NULL). Seeds TEST adaptés (agency_billing_lines/invoices vidées avant bookings).
Vérif : la requête en pied de fichier → 17 lignes `r`. Incident d'origine : voyageurs effacés #028/#025 (restaurés le 2026-10-16 depuis TEST).

✅ **`2026-10-14_wing_enum_values.sql` + `2026-10-14b_wing_lessons.sql`** (TEST ✅ / PROD ✅, passées par gui le 2026-10-14, **vérifiées en base sur les deux** : 4 tarifs wing 55 / 42,5 / 50 / 40, 10 leçons PROD et 1 TEST toutes en `kite`, enum `equipment_category` avec `wing`) — cours de wing (case Wing + Discovery, `lessons.discipline`).
Décisions gui 2026-10-14 : discovery = case à la saisie (défaut décoché = normal) ; pas de rétroactif ; moniteur à son taux horaire ; F&Fly hors périmètre ; kitefoil = kite.
⏳ **`2026-10-14c_lesson_participant_gear.sql`** (**à passer par gui, TEST puis PROD, AVANT de pousser le code**) — matériel par rider en groupe : table `lesson_participant_gear`
(lesson_id, participant_id, kite_id, board_id), `admin_all` + `REVOKE anon`. Code livré : sélecteurs par rider dans le formulaire de leçon (groupe ≥ 2 riders), listes filtrées
par discipline (aile pour le wing, kite sinon ; planches = board/surfboard/foilboard), page Équipement : chaque rider crédite SON matériel, marge de la leçon ÷ nb de riders.
Vérif : `SELECT count(*) FROM lesson_participant_gear` = 0 ; curl anon nu → 401/42501. Sans ligne par rider, `lessons.kite_id/board_id` s'appliquent comme avant.

✅ **`2026-10-11b_associate_accounts.sql`** (TEST ✅ / PROD ✅, passée par gui le 2026-10-11, **contrôlée en base et
au curl anon le même jour** sur les deux : `associates` = Gui, Teresa ; les 2 colonnes présentes ; RLS active ;
curl anon nu `associates` et `associate_transfers` → 401 / 42501 ; `payments` → 200) — comptes des associés :
tables `associates` + `associate_transfers`, colonnes `payments.received_by_associate_id` et
`expenses.paid_by_associate_id` (NULL = le centre). Détail : data-model.md § Associés.
Livré en 2 tranches, **affichage vérifié à l'écran sur TEST le 2026-10-11** (onglet, colonne Cash Flow, sélecteurs « Reçu par » et « Payé par », aucune erreur console) — **aucune écriture réelle testée** (ajout d'un virement, paiement reçu par un associé, dépense avancée : à faire par gui) : (1) saisie « Received by » / « Paid by » + onglet Accounting →
Associates ; (2) colonne « Associates » dans Cash Flow (le net redevient la CAISSE du centre), ligne « Taken by
associates » sous le résultat net du tableau de bord, bloc `associates` dans `get_accounting_summary` (MCP).
Reste ouvert :
- ⚠️ anon a un SELECT de table sur `payments` : un lien client peut lire l'uuid `received_by_associate_id` de SES
  paiements (la page ne le demande plus). Le fermer = GRANT par colonnes, migration à part APRÈS déploiement.
- « Received by » absent du formulaire walk-in du planning et du paiement auto créé depuis Bookings (tous deux
  vont au centre ; se corrige ensuite dans Accounting → Bookings).
- Aucune reprise d'historique (gui : rien à requalifier cette saison).

✅ **`2026-10-16_lesson_intents.sql`** (TEST ✅ / PROD ✅ passée par gui 2026-10-16, curl anon → 42501 sur les 2, attendu : table non exposée) — table `lesson_intents` (Outlook, étape 1 livrée : onglet Planning → Outlook, admin). **Étape 2 codée (2026-10-16b, page Instructor Hours, section « My upcoming students »), migration `2026-10-16b_instructor_outlook.sql` ⬜ TEST ⬜ PROD à passer + curl avec un VRAI token `instructor` (aucun lien en PROD : à créer dans Options → Shared Links) ; **étape 3 codée** (`2026-10-16c_instructor_load.sql`, TEST ✅ curl OK / PROD ⬜ à passer + curl avec le vrai token de Rémi ; section « Team load » de la page moniteur). **Outlook = onglet « Outlook · en test » de la page moniteur (2026-10-16), séparé de l’onglet Heures qui reste inchangé et ne charge rien d’Outlook ; chargé seulement à l’ouverture de l’onglet.** Outlook terminé côté code : reste à passer 2026-10-16b et 16c en PROD et à valider avec le vrai lien de Rémi. Décisions gui : heures prépayées SAISIES (suggestion agence au clic seulement), moniteurs en lecture seule, locations invisibles aux moniteurs (à reconfirmer).

⬜ **`2026-10-11_instructor_share_students.sql`** (passée par gui 2026-10-11 — **curl anon avec token instructor encore à faire**, vérif écran aussi : aucun lien `instructor` en PROD le 2026-10-11, à créer dans Options → Shared Links ; page refaite en lignes par cours + totaux séparés par type, `1ecc450`, non poussé) — noms des élèves par jour sur la page
« Instructor Hours » : policy `anon_read_booking_participants` élargie au token `instructor` (seulement les
participants de SES cours). Un fichier, additif. Sans elle : la page marche, sans les noms. Vérif curl anon
avec un token instructor : `booking_participants?select=id,first_name,last_name` → ses élèves ; sans token → `[]`.

⬜ **`2026-10-10g_forecast_walkin_names.sql`** (TEST ⬜ / PROD ⬜ — **contrôlé en base le 2026-10-11 : PAS passée, ni TEST ni PROD**, `client_id` absent des GRANT anon) — le Forecast public affiche le NOM d'un walk-in du plan :
`GRANT SELECT (client_id)` anon sur `planned_lessons` + `planned_rentals`. Un fichier, additif, pas d'enum. Aucune fuite nouvelle
(un token forecast lit déjà les noms). **Sans elle rien ne casse** : la colonne est lue par une requête à part, erreurs
avalées — le nom n'apparaît simplement pas. Vérif curl (token forecast) : `select=id,client_id` → lignes ;
`select=booking_id` → 42501.

✅ **`2026-10-10c_forecast_plan.sql`** (✅ **CLOS 2026-10-11** — présente dans TEST **et** PROD, contrôlé en base : enum, colonnes, fonction, texte des policies identiques ; colonnes fermées ✅ PROD au curl ; lignes ✅ TEST au curl + écran) — le Forecast devient un PLAN séparé de Daily :
tables `planned_lessons` + `planned_rentals` (admin_all, anon = GRANT colonne + token `forecast`), et
`anon_read_booking_participants` élargie au token `forecast`. **Un seul fichier** (pas d'enum).
Strictement additif. ⚠️ **Avant le push** : sans elle l'onglet Forecast affiche une erreur de lecture et
ne peut rien enregistrer ; la page publique Forecast reste vide. Vérif curl anon : `planned_lessons?select=id`
sans token → `[]` 200 ; `select=booking_id` → 42501 ; avec un token `forecast` → les lignes du plan.

✅ **`2026-10-10e_walkin_link_type.sql` (enum, SEUL) PUIS `2026-10-10f_walkin_share_policy.sql`** (✅ **CLOS 2026-10-11** — présente dans TEST **et** PROD, contrôlé en base : enum, colonnes, fonction, texte des policies identiques ; colonnes fermées ✅ PROD au curl ; lignes ✅ TEST au curl + écran) —
lien public d'un walk-in (`type='walkin'`, param `client_id`) : fonction `share_walkin_booking_ids()` +
policies anon (bookings/clients/lessons/equipment_rentals/payments) limitées à SES venues day-visitor.
⚠️ **Avant le push** : sans 10e l'insert du lien échoue (enum) ; sans 10f la page s'ouvre vide. Vérif curl
anon (header `x-share-token` d'un lien walkin du client A) : `bookings?select=id,kind` → ses venues seules ;
`bookings?client_id=eq.<B>` → `[]` ; `lessons?select=instructor_rate` → 42501 ; sans token → `[]`.

✅ **`2026-10-10d_planned_walkin_client.sql`** (✅ **CLOS 2026-10-11** — présente dans TEST **et** PROD, contrôlé en base : enum, colonnes, fonction, texte des policies identiques ; colonnes fermées ✅ PROD au curl ; lignes ✅ TEST au curl + écran) — le plan peut viser un **client existant**
(walk-in) : colonne `client_id` nullable sur `planned_lessons` + `planned_rentals`. Additif, un fichier, pas de
GRANT anon (la page publique ne lit pas ces colonnes). ⚠️ Sans elle, **tout enregistrement du plan échoue**
(l'insert envoie `client_id`). Vérif curl : `planned_lessons?select=client_id` avec un token forecast → 42501.
Export → `saveWalkIn` (même code que 🚶 du Daily : même client/jour = même venue). Reste : lien public PAR CLIENT
(toutes ses venues) — non fait, voir `taxi-and-shares.md`.

✅ **`2026-10-10a_instructor_link_type.sql` PUIS `2026-10-10b_instructor_share_policy.sql`** (✅ **CLOS 2026-10-11** — présente dans TEST **et** PROD, contrôlé en base : enum, colonnes, fonction, texte des policies identiques ; colonnes fermées ✅ PROD au curl ; lignes ✅ TEST au curl + écran) —
page « Instructor Hours » (type de lien `instructor`). **Deux fichiers, dans cet ordre** (enum seul, puis
policy `lessons`). Strictement additif. ⚠️ **Avant le push** : sans le (a) la création du lien échoue
(enum) ; sans le (b) la page s'ouvre mais reste vide. Vérif : curl anon + `x-share-token` d'un lien
instructor → seulement ses cours ; `select=instructor_rate` → 42501. Reste **ouvert, volontairement** :
avances/paiements moniteur non exposés (gui, 2026-10-10 : « plus tard »).

✅ **`2026-10-08c_partner_hotel_departure_transfer.sql`** (TEST ✅ / PROD ✅, passée par gui le 2026-11-08 — **un mois après le push du code** : enregistrer une résa hôtel échouait en PROD entre-temps ; **curl anon vérifié le 2026-11-08** sur les deux : `select=id,departure_transfer,departure_transfer_time` → `[]` 200, `internal_notes` → 401) — drop-off aéroport
le jour du DÉPART : `departure_transfer boolean NOT NULL DEFAULT false` + `departure_transfer_time
text` + GRANT anon des deux. Le transfert existant (`airport_transfer`/`transfer_time`) devient le
pick-up du jour d'arrivée. **Strictement additive.** ⚠️ **Avant le push** : sinon enregistrer une
résa échoue (alerte) ; la page hôtel se rabat sur une lecture sans ces colonnes. Vérif : curl anon
`select=id,departure_transfer,departure_transfer_time` → `[]` 200.

✅ **`2026-10-08b_partner_hotel_stay_group.sql`** (TEST ✅ / PROD ✅, passée par gui, **curl anon
vérifié le 2026-10-08** : `select=id,group_id` → 200, `booking_id` toujours 42501) — `partner_hotel_stays.group_id
UUID` (relie les nuits d'une même résa CasaMoz) + backfill (même hôtel + booking = même groupe,
sinon `id`) + `GRANT SELECT (group_id) … TO anon`. **Strictement additive.** ⚠️ **À passer AVANT
de pousser le code** : sinon enregistrer une résa échoue (alerte), la page de l'hôtel se rabat
sur une lecture sans `group_id` (chaque nuit = une résa) et ne casse pas. Vérif : curl anon
`partner_hotel_stays?select=id,group_id` → `[]` 200 (pas 42501/42703) ; `select=booking_id` → 42501.

✅ **`2026-10-08_activity_end_date.sql`** (TEST ✅ / PROD ✅, passée par gui, **curl anon vérifié le 2026-10-08** : `select=id,end_date` → 200 sur les deux, témoin colonne absente → 42703) — `activity_bookings.end_date DATE`
nullable + CHECK `end_date >= date` (safaris de plusieurs jours, onglet 🦁 Safaris).
**Strictement additive**, indépendante des migrations partner hotel. Table non restreinte par
colonne pour anon → rien à accorder. Code déployable avant : seule la saisie d'une date de fin
échoue (alerte) tant que ce n'est pas passé. Vérif (admin) : `SELECT end_date FROM activity_bookings LIMIT 1;`

✅ **`2026-10-07_partner_hotel_share_type.sql` PUIS `2026-10-07b_partner_hotels.sql`** (TEST ✅ / PROD ✅, passées par gui, **curl anon vérifié le 2026-10-08** sur les deux : stays/payments sans token → `[]` 200 ; `internal_notes`, `booking_id`, `partner_hotels.notes` → 42501 ; seed CasaMoz non vérifiable en anon → à l’écran) — hôtels partenaires (Hotel CasaMoz, Maputo). **Deux fichiers, dans cet ordre, l'un
après l'autre** (le premier ajoute la valeur d'enum `partner_hotel`, le second l'utilise dans les
policies → 55P04 si dans la même transaction). Crée `partner_hotels` (+ seed « Hotel CasaMoz »,
3500 MZN, 10 %), `partner_hotel_stays`, `partner_hotel_payments`, RLS admin + anon scopée au
token `partner_hotel` (`params.hotel_id`), GRANT par colonne (jamais `internal_notes` /
`booking_id` / `partner_hotels.notes`). **Strictement additive.** Code déployable avant : l'onglet
n'apparaît pas (aucun hôtel lu), le bandeau d'erreur de lecture le signale ; le MCP tolère la
table absente. Vérif : curl anon sans token `partner_hotel_stays?select=id` → `[]` ;
`select=internal_notes` → **42501** ; puis Activités → onglet 🏨 Hotel CasaMoz visible.

✅ **`2026-09-28_room_paid_to_owner.sql`** (TEST ✅ / PROD ✅, passée par gui, **curl anon vérifié
le 2026-09-28** : `select=room_id,paid_to_owner` → 200 sur les deux ; `price_per_night` toujours
42501 en PROD) — bungalow payé en direct au
Palmeiras : `booking_room_prices.paid_to_owner boolean NOT NULL DEFAULT false` + `GRANT SELECT
(paid_to_owner) ... TO anon` (la page client partagée doit savoir que le bungalow n'est pas dû).
**Strictement additive.** Code déployable avant : cocher la case échoue proprement (alerte +
annulation), rien d'autre ne casse (la page partagée lit la colonne dans une requête à part).
Vérif : curl anon avec token client `booking_room_prices?select=room_id,paid_to_owner` → **200**.
Puis cocher la case sur **#39** (voir `PALMEIRAS_ACCOUNT.md`).

✅ **`2026-09-25_walk_ins.sql`** (TEST ✅ / PROD ✅, passée par gui, **curl anon vérifié le
2026-09-28** : PROD `bookings?select=id,kind` → 200, `clients?select=id,custom_lesson_rate` →
42501 comme voulu ; visites #41/#42 créées en PROD) — walk-ins :
`bookings.kind` (`'stay'` défaut | `'day_visitor'`, CHECK), `clients.custom_lesson_rate`,
`clients.waiver_signed_at`, **+ `GRANT SELECT (kind) ON bookings TO anon`** (décision gui du
26/09 : les walk-ins ne doivent pas apparaître sur le lien Restaurant, `RestaurantSharePage.tsx`
sélectionne désormais `kind` — voir WALK_INS.md § Reste à faire). `custom_lesson_rate` et
`waiver_signed_at` restent hors GRANT. **Strictement additive**, rollback dans le fichier.
⚠️ **Cette migration doit être passée sur PROD avant/avec le déploiement du code** (le commit
qui ajoute `kind` au select anon) — sinon la page Restaurant casse entièrement en attendant
(colonne absente ou non accordée = requête anon en échec total, pas juste sans filtre). Vérif :
curl anon `select=id,kind` → **200** (plus `42501`, décision changée), `select=id,custom_lesson_rate`
sur `clients` → toujours `42501`. Puis test écran Daily → Walk-in **et** lien Restaurant (voir
`WALK_INS.md`).

✅ **`2026-09-19b_dismissed_actions.sql`** (TEST ✅ / PROD ✅, passée par gui et **vérifiée le
2026-09-20**) — « affaire classée » sur la page d'accueil : table `dismissed_actions`
(`dismiss_key` PK, `up_to_count`, `dismissed_at`), admin-only. **Strictement additive.**
Curl anon réel sur les deux bases : `42501 permission denied` en lecture **et** en insert
(donc pas `42P01` = la table existe bien, et anon n'y touche pas). Aller-retour à l'écran fait
sur TEST : 11 alertes → « ✓ Affaire classée » sur #031 → 10 + accordéon « Affaires classées 1 »,
**rechargement complet : toujours 10** (l'écriture tient), accordéon ouvert = la ligne en gris
avec son lien Documents, « ↩ Rouvrir » → retour à 11, rechargement → toujours 11 (ligne bien
supprimée). TEST laissé exactement dans l'état trouvé.

✅ **`2026-09-19_expense_categories.sql`** (TEST ✅ / PROD ✅, passée et **vérifiée le 2026-09-19**)
— sous-catégories de dépenses sur 2 niveaux. Vérifs faites en lecture directe sur les deux bases :
PROD 9 catégories / 12 dépenses / 3844.35 € inchangés / 0 orpheline / 0 fusion, TEST 7 / 2 / idem,
anon refusé en **401** sur les deux (et pas un `[]`). Migration strictement additive :
`expenses.category` jamais touchée, rollback en 2 lignes dans le fichier.
⬜ **Phase 3, plus tard** : `ALTER COLUMN category_id SET NOT NULL` + `DROP COLUMN category`.
Celle-là est **destructive** — migration séparée, décision séparée, pas avant plusieurs semaines
de fonctionnement vérifié.

⬜ **`2026-09-07_equipment_category_bar.sql`** (TEST ⬜ / PROD ⬜) — ajoute `'bar'` à l'enum
`equipment_category`. À passer **avant** la suivante.
⬜ **`2026-09-07b_equipment_purchase_resale.sql`** (TEST ⬜ / PROD ⬜) — colonnes achat/revente sur
`equipment` (prix, date, port, fournisseur, acheteur, payé le, liens vers `expenses`) **+ verrouille
les nouvelles colonnes pour anon** (la table `equipment` était grande ouverte à tout token de
partage depuis la Phase 2, jamais colonne-restreinte comme `equipment_rentals`/`lessons`/
`taxi_trips` — ce fichier ferme ça en même temps). Vérif curl anon dans le fichier lui-même.
Nouvel onglet « Achats & reventes » dans Equipment, catégorie Barre dans les 3 sélecteurs —
le code tourne déjà contre ce schéma (`Equipment` TS a les nouveaux champs), donc tant que la
migration n'est pas passée l'onglet affichera juste tout vide (pas d'erreur, `select('*')`).

⬜ **`2026-09-07_ffly_rates_2026_27.sql`** (TEST ⬜ / PROD ⬜) — grille Fun & Fly 2026-27 dans
`agency_rate_items` : cours kite à la nouvelle grille (240/600, 190/400), les 2h qui manquaient,
transferts voiture/pick-up, gardiennage, cours kiteFoil et wing, 8 lignes de location et 6 lignes
d'hébergement. **Données seulement, aucun DDL** — donc pas de curl anon à faire : la table est
admin-only. Preuve = ouvrir **Options → 🤝 Agencies → Fun & Fly** et compter **33 lignes**, dont
l'ancien transfert à 168 € désormais inactif. Détail et reste-à-faire : § 🤝 Agences.

**Pour mémoire — déjà passées et vérifiées le 2026-09-05 (curl anon réel) :**
`2026-09-05_client_errors.sql` (insert anon valide = 201, `kind` hors liste = `42501` sur les deux
bases), `2026-09-05b_deposit_requested.sql` (`42501` et non `42703` = colonne présente, anon exclu)
et `2026-09-03_client_notes.sql` (reconfirmée sur les deux bases).

**Pour mémoire — passée et vérifiée le 2026-09-17 (curl anon réel, TEST + PROD) :**
`2026-09-17_booking_linked_booking.sql` — `bookings.linked_booking_id` (auto-référence nullable) :
une même famille arrivant/repartant en plusieurs vagues garde une résa par sous-groupe (ses propres
chambres, dates, solde) au lieu d'étirer les dates d'une seule résa. Topologie en étoile, badge 🔗
partout où le numéro de résa apparaît déjà (BookingsPage liste desktop+mobile, alertes Home via
`bookingLabel`, `ClientTimeline`/dossier). `select id,linked_booking_id` → `42501` sur les deux
bases (colonne présente, non `42703` = colonne absente), pas de GRANT anon — invisible aux pages
partagées, même règle que `relationship_flag`. Poussé (`768b2b3`), confirmé sur `origin/master`
(`git reflog show origin/master`). ⚠️ Lien croisé sur la page client publique (ClientSharePage)
**volontairement pas fait** — demande une policy RLS dédiée (bookings est déjà filtré par ligne via
le token de partage), pas seulement ce GRANT de colonne.

**Pour mémoire — passée et vérifiée le 2026-09-11 (curl anon réel, TEST + PROD) :**
`2026-09-11_client_relationship_flag.sql` — `select id,relationship_flag` → `42501` (colonne non
accordée) sur les deux bases, alors que `select id,first_name,last_name` → `[]` (lignes filtrées
par RLS faute de jeton, pas une table vide) sur les deux aussi : la colonne existe et reste bien
hors de portée d'anon.

⚠️ **Trois migrations plus anciennes n'ont jamais été re-vérifiées par une session** — gui les dit
passées, l'ancien registre les affichait encore `⬜` par simple oubli de mise à jour :
`2026-08-19_agency_invoices.sql`, `2026-09-02_transfer_reference_prices.sql`,
`2026-09-02b_kruger_reference_prices.sql`. Ce sont des tables admin-only : le curl anon ne prouve
rien. Preuve la plus simple = **ouvrir l'écran** (panneau 🤝 Agency billing d'une résa · Options →
Prices → Reference info / Kruger & Eswatini) : s'il s'affiche, la migration est passée.

⬜ **`2026-08-19c` reste à écrire** : `DROP` des colonnes `invoiced_at`/`paid_at` devenues mortes
sur `agency_billing_lines` (les tampons ont déménagé vers `agency_invoices`), **après** que Vercel
ait déployé le code qui ne les lit plus. Sans urgence — mais deux colonnes vides finiront par
tromper quelqu'un.

Règles : idempotent · TEST **puis** PROD dans la foulée · prose en `/* … */` **jamais en `--`**
(un collage recoupe une longue ligne `--`, la moitié orpheline devient du SQL) · rayer une ligne
d'ici seulement après un **curl anon réel**.

⚠️ Une ligne de test traîne dans `client_errors` **sur TEST** (« migration check 2026-09-05 ») :
Options → Database → **Clear**. Rien en PROD.

⚠️ **TEST a perdu son cloisonnement anon par colonne** (constaté le 2026-09-26, en vérifiant le
GRANT `kind` ci-dessus) : `bookings?select=*` et `clients?select=email` renvoient `200 []` au
lieu du `42501` attendu — probablement effacé par la restauration PROD→TEST du 18/09 (une
restauration ne rejoue pas forcément les `GRANT`/`REVOKE`). **Pas urgent (gui)**, le `[]` masque
l'impact tant qu'il faut un token de partage valide pour voir des lignes, mais TEST contient une
copie des vrais noms de PROD. **PROD vérifié intact** (42501 confirmé partout, kind y est bien à
200). Pour réparer TEST : repasser (idempotent, `REVOKE`+`GRANT`) `2026-06-30_shared_pages_security.sql`
(clients + booking_participants) et `2026-07-04_lot_b_bookings_columns.sql` (bookings), puis
reverifier par curl anon.

---

## ✅ Livré 2026-11-09 — Page de Geraldo : onglet « Viagens » (poussé `bf33422` ; fix `8cfbcbe` à pousser ; aucune migration)

`TaxiManagerSharePage` en **2 onglets** (demande gui : « dont l'un garde l'existant tel quel »).
- **🚕 Viagens** (par défaut, nouveau) : trajets à venir **groupés par jour** (Hoje / Amanhã / date),
  2 lignes par trajet (heure, trajet, chauffeur ou badge rouge **SEM MOTORISTA**, client, 👥/🧳/🏄,
  vol ↗, ⏳ « Faltam detalhes », notes). Filtres **7 dias / Tudo** (mémorisé) + bouton
  « ⚠️ N viagens sem motorista » qui filtre ; « + N viagens depois » si le filtre 7 jours en cache.
  Terminées **repliées**, par mois. **Aucun montant** dans cet onglet.
- **📲 WhatsApp** par trajet (message prêt : date, heure, trajet, client, charge, vol, chauffeur,
  notes — **jamais de montant**, testé) vers le n° du chauffeur, sinon sélecteur de contact ; et
  par jour (une ligne par trajet, pour le groupe des chauffeurs). Logique : `utils/taxiDispatch.ts`
  (+ 12 tests). 🔔 seul Ruiz a un n° en PROD, et il semble **incomplet** (9 chiffres avec
  l'indicatif) → le bouton ouvre le sélecteur de contact ; à corriger dans Taxis → Drivers.
- **📋 Resumo** = la page d'avant **à l'identique** (finances, solde — bug du futur inclus,
  décision gui « on verra après » —, par chauffeur, listes, paiements). Ses options cartes/tableau
  et format de date ne s'affichent plus que sur cet onglet. En-tête plus compact pour les deux.
- Vols : lecture **séparée** de `bookings` (trajets à venir seulement), faite après l'affichage ;
  avant la migration 08b elle échoue (42703 vu sur TEST le 09/11) et la page fait sans.
- Vérifié : build + 920 tests ✅ ; requêtes anon réelles sur TEST avec le jeton manager (17 trajets
  à venir, 15 sans chauffeur). **Vu à l'écran le 09/11** (Chrome, vraie page PROD en lecture,
  desktop + cadre 400 px : pas de défilement horizontal) ; messages WhatsApp relus ; « 1 viagens »
  corrigé (`8cfbcbe`, **à pousser**). Reste : l'essai réel sur le téléphone de Geraldo.
- **Listes repliables** (gui, 09/11, à pousser) : composant `Fold` dans la page, état ouvert/fermé
  **mémorisé sur l'appareil** (`taxi_mgr_fold_<id>`). Resumo : Por motorista / Próximas / Histórico
  ouverts, **Viagens terminadas repliée** par défaut (la liste qui grossit toute la saison) — seul
  changement de comportement du Resumo. Viagens : terminées repliées, puis **un pli par mois**, seul
  le plus récent ouvert. Vu dans Chrome (vraie page, lecture) : défauts, repli, mémorisation après
  rechargement ; « Novembro de 2026 » (et non « De », piège CSS `capitalize`).

## ✅ Livré 2026-11-08 — Daily : case « In the country » (poussé, aucune migration)

Demande gui : une cliente de #058 est déjà à Bilene et loue du matériel, mais son check-in est le 09/11 →
absente des sélecteurs du Daily, et « Show all guests » donne des kilomètres. Nouvelle case
**« In the country (n) »** sous chaque sélecteur de voyageurs (Daily : cours, location, activité,
modales d'édition ; Forecast : cours, locations prévues) : ajoute les voyageurs entre leur entrée
dans le pays et leur check-in, ou entre leur check-out et leur sortie (`isInCountryOn`,
`utils/dayVisitor.ts`, 6 cas testés). Build + 906 tests ✅. **Pas encore vu à l'écran.** Reste :
- ✅ poussé par gui ; les 2 locations du 08/11 de #058 sont saisies (via « Show all guests » ou la nouvelle case)
- 🔔 **#058 : sortie du pays le 15/11 mais check-out le 16/11** (note : « du 9 au 15/11 ») → la
  question tient toujours, rien touché
- 💭 Ne marche que si les dates visa sont saisies (le formulaire public les remplit ; résa faite à la main = à saisir)

**Maison H1 partagée par 3 résas (#056 ch. B 2 pers., #058 ch. F 2 pers., #065 3rd room 1 pers.) —
réparti en PROD le 2026-11-08 (demande gui « équitablement pour tout le monde »).** Avant : chaque
chambre à son tarif (50 + 70 + 50 = 170 €/nuit, 1 140 €) au lieu de la maison complète à 100 €/nuit.
L'app n'a pas de « maison partagée entre plusieurs résas » (le Full house exige UNE résa avec toutes
les chambres, et le wizard ne le propose qu'aux maisons à 2 chambres — H1 en a 3). Fait à la main :
- chaque nuit de 100 € partagée entre les présents : prix figés 40 / 40 / 20 €/nuit (`booking_room_prices`,
  note visible client) + nuit du 15→16 (#065 parti, 4 pers. → 25 €) = extra **`other`** de 2 × 5 € sur
  #056 et #058 (pas `accommodation` : gonflerait « Nights sold ») → **700 € pile** (290 / 290 / 120) ;
- taxi partagé du 09/11 (3 pers., 120 €) : le trajet reste lié à #065 à **40 €**, les 2 places de #056
  en extra `other` 2 × 40 €. ⚠️ La marge de ce trajet paraît négative sur la page Taxis (les 80 € sont en
  extras) — choisi plutôt qu'une remise, qui gonflerait le CA (les remises ne sont pas déduites du revenu).
- Totaux PROD vérifiés (MCP) : #056 490 € (dont taxi 22/11 120 €), #058 400 € (dont 2 locations 110 €), #065 160 €.
- ⚠️ **À refaire si les dates bougent** : #056 check-out 16/11 mais taxi retour le 22/11 et sortie du pays
  le 22 ; #058 sortie du pays le 15. Questions posées à gui.
- 💭 Si ça revient souvent (groupes en plusieurs résas dans une même maison, taxi partagé) : une vraie
  fonction « maison / trajet partagé entre résas » plutôt que ces extras faits main.

## ✅ Livré 2026-11-08 — N° de vol (à pousser APRÈS la migration 08b)

Demande gui : le n° de vol évite les erreurs de taxi (heure tapée à la main = AM/PM, heure du pays
de départ, atterrissage à 00:30). Formulaire public : ✈️ Avion / 🚗 Voiture / Autre par sens, n° de
vol **obligatoire** en avion (FR/EN/ES). Recopié sur la résa à la conversion (création ET fusion),
modifiable dans la fiche résa et dans le panneau ⓘ, affiché « ✈️ TM 302 ↗ » (lien statut Google) sur
la liste/kanban Taxis et sur la **page chauffeur** (PT/EN). Tout passe par `utils/travelMode.ts`
(testé). 🐛 **Corrigé au passage** : la fusion d'une demande dans une résa existante datait ses taxis
au jour d'arrivée/départ du séjour en ignorant la date/heure de transfert du client (`SubmissionsPage`,
le chemin « création » était déjà juste). Build + 889 tests ✅. **Pas encore vu à l'écran.** Reste :
- ✅ migration 08b TEST + PROD + curl anon (10/11) ; ⬜ test Chrome sur TEST (formulaire public → demande → résa → Taxis → page chauffeur)
- 💭 plus tard : alerte « date du taxi ≠ date du vol » (même principe que la chaîne safari) ; montrer le vol sur la page client

## ✅ Livré 2026-11-08 — Safari : voyage complet (à pousser, aucune migration)

Cas d'école #021 Sassolas (Bilene → Maputo → Kruger → Maputo → vol). Onglet 🦁 Safaris : la chaîne
couvre maintenant séjour Bilene + taxis + transferts aéroport de l'hôtel (détail `data-model.md`
§ Partner hotels). Testé (`safariChain.test.ts`, 17 cas dont #021 tel que stocké le 08/11), build
vérifié dans une copie propre (une autre session avait du Palmeiras en cours). **Pas encore vu à
l'écran.** Reste ouvert :
- ⬜ **#021 en PROD** (gui : pas encore) — quand il choisit A (safari 14→15, nuits 13+15, départ
  Bilene 13) ou B (13→15, nuits 12+15, départ 12) : check_out, taxi `center-to-town` 2 pers. (et
  supprimer le `center-to-aero` du 15/11), safari TourMaputo `provider_pays_us`, CasaMoz 2 nuits +
  dépose le 16. Nuits Bilene non utilisées **non facturées** (gui). Manquent : prix 2 j / 3 j,
  heure du taxi, heure de dépose.
- 💭 **% TourMaputo** : le prestataire reverse un % en fin de saison (cumulé) → aujourd'hui
  `price_provider` calculé à la main. Un `commission_pct` sur le prestataire (comme CasaMoz) le
  pré-remplirait — seulement si le % est fixe (question posée à gui).

## ✅ Livré 2026-11-08 — Confirmation : bloc « Votre commande » (à pousser, aucune migration)

Demande gui : la confirmation (PDF + email) liste ce qui est commandé avec les prix — chambres, taxis,
activités, center access, extras — puis total / déjà réglé / reste à payer. Choix gui : agence =
« Inclus via X » sans prix ; pack vendu d'avance = saisi en extra. Détail `pages.md` § DocumentsPage.
Tests `bookingOrder.test.ts` (10 cas), build + 899 tests ✅.
- ✅ **Vu sur TEST le 08/11** (PDF #045 EN, #026 FR) : mise en page propre. Bug trouvé et corrigé : une chambre
  San Martinho sans séjour externe saisi **disparaissait** (#026) → ligne à 0 € signalée (test ajouté, 900 ✅).
- ✅ **Réponses gui (08/11)** : San Martinho = autre compta → « Géré par San Martinho », sans prix ; center
  access à 0 € d'une résa agence → « Inclus via F&F » ; totaux après achats sur place : sans objet, la
  confirmation part AVANT le voyage. Codé, 908 tests ✅.
- 💭 Pas couverts : séjour hôtel partenaire (CasaMoz), cours/locations/repas déjà consommés (renvoyés au
  compte client).

## ✅ Livré 2026-11-08 — Taxis : panneau résa ⓘ (à pousser, aucune migration)

Demande gui : voir ce que dit la fiche résa d'un trajet sans changer d'écran, et pouvoir la corriger.
ⓘ sur chaque trajet lié → panneau (droite sur ordi, bas + flèches ‹ › sur téléphone) ; corrige heures
de vol, bagages, notes de la résa ; propose ensuite de reporter heure/bagages sur les trajets (choix
gui : « panneau qui propose »). Détail `pages.md` § TaxiPage. Tests `taxiBookingSync.test.ts` (8 cas).
- ✅ **Testé sur TEST (Claude in Chrome, 08/11)** : liste, kanban, changement de résa, fermeture par le même ⓘ ;
  #045 vol 08:15→09:00 + bagages 3→4 → proposition 10:30→11:15 + 4 bagages acceptée, puis tout remis
  à l'identique (vérifié en base). Mobile vérifié dans un cadre de 395 px, par le DOM seulement (panneau
  en bas 80 %, flèches 3/21 ↔ 4/21) — **rendu mobile jamais vu en capture** (captures en échec).
- ⬜ Non testés par Claude : garde « modifications non enregistrées » (confirm() bloque l'automate),
  « Laisser tel quel », « Ouvrir la résa → ». À essayer par gui, + un coup d'œil sur son téléphone.

## ✅ Livré 2026-10-25 — à pousser (aucune migration)

- `567de2a` **Forecast mobile** : grille une colonne par moniteur (toggle Grid/List mémorisé, `forecast_mobile_view`) — vue desktop et Daily inchangés. Vu en iframe 390 px sur TEST ; **reste à voir sur le vrai téléphone**.
- `d25870e` **Pages partagées** : seul le 1er prénom des guests/clients (`displayFirstName`, `utils/names.ts`) ; base, admin, emails, documents inchangés. Prénoms composés à espace (« Anna Maria ») coupés — voulu. **À vérifier sur un lien réel.**
- `02111a3` **Compta → Réservations** : « Reste à payer » sous la liste des paiements ; « + Paiement » pré-rempli au reste dû ; aperçu « après ce paiement, reste X » (trop-perçu en rouge). Testé TEST.
- `4ef7008` **Libellés taxi centralisés** : `client/src/data/taxiTripTypes.ts` (un seul fichier). « Town » → « Maputo ». Types `aero-to-spot` / `spot-to-aero` retirés de l'app (restent dans l'enum Postgres, inutilisés, 0 ligne en PROD). Libellés de facture agence (`accounting/utils.ts` ~1010) NON centralisés (texte FR avec date).
- `509c9e6` **Taxis** : statut `done` = **Payé** (chauffeur réglé ; date = date de la course, pas de colonne). Finance taxi : payé / à payer par chauffeur + « avancé » par résa. **Dépenses → Taxis = argent réellement sorti** (courses Payé, part chauffeur + paiements manager) : PROD ~3 730 € → ~193 €.
- 🔔 **Pas fait / à proposer** : le « reste dû par le client » par résa dans la page Taxis (il faut les données de la compta ; aujourd'hui un renvoi vers Compta → Réservations / recouvrement). **Rappeler à gui de marquer les courses « Payé » le jour même** — seulement 2 sur 9 courses passées l'étaient en PROD.

## 📱 Audit UI mobile & cohérence des listes — EN PAUSE (2026-10-25)

> Scan complet de l'app (8 agents Haiku, lecture seule) puis correctifs par lots. Reprendre ici.

- ✅ **Lot 1 — bloquants** `ab7cbc1` (commité, **non poussé**) : modales équipement et chauffeur taxi défilantes à pied collant ; Kanban : ✏️ ✕ visibles au tactile ; 🔍 dans la barre de navigation (⌘K gardé) ; `overflow-x-auto` (Palmeiras, taxi partagé, réservations) ; sélecteur des pages partagées plus grand, survol lisible.
- ✅ **Lot 2 — cartes mobiles** `c69a3a3` + `e8eafe0` (commités, **non poussés**) : classe CSS `stack-mobile` (`index.css`) + `data-label` sur les cellules (sous `md`, ligne = bloc, libellé à gauche). Fait : fiche client partagée (9 tableaux, **non vérifiée à l'écran**, lien avec jeton requis), locations et actifs d'équipement, dépenses, toutes les réservations d'activités (les trois derniers vérifiés à 390 px).
- ⏳ **Lot 2 — reste** : fiche hôtel partenaire (`PartnerHotelTab` ~634 et ~750) : lignes imbriquées, balisage à faire à la main.
- ⬜ **Lot 3 — recherche / tri / réinitialisation identiques** partout (un seul composant). **Décisions gui en attente** : (a) recherche sur toutes les listes ou seulement les longues ? (b) tri par clic sur les en-têtes (réservations) ou par `<select>` (taxi) ?
- ⬜ **Lot 4 — textes FR/ES en dur** : EquipmentPage (« Enregistrement… », « Erreur : », en-têtes « Créneau », « Équipement », « Nom », « Taille », bloc CA, « Toutes les tailles »), EnquiriesPage (« pers », « j »), SubmissionsPage (« traveler(s) »), BookingBar:20 (« Client inconnu »), ForecastView (« Who teaches when », « Grid », « List »), AgenciesTab:157 (placeholder), onglet « Toutes les réservations » (ActivitiesPage).
- ⬜ **Panneaux de détail sous `xl`** qui passent après la liste sur mobile (ClientsPage ~530, EquipmentPage ~864) : à trancher.
- ⬜ **Lu dans le code, pas encore corrigé** : Kanban (modale d'édition, pied dans la zone défilante) ; Management (instructeurs, hébergements, tarifs) : Enregistrer dans la zone défilante ; comptabilité (facturation agence, paiements non vérifiés, Maisons, Événements) sans cartes ; EnquiriesPage / SubmissionsPage : onglets sans `overflow-x-auto` ; BookingsPage : inputs `text-sm` (zoom iOS) et `grid-cols-2` du wizard ; ClientsPage : modale `grid-cols-2`, pied dans la zone défilante ; PartnerHotelSharePage « Past reservations » (~20 px) ; RestaurantSharePage : statut seulement en `title`.
- ⚠️ **À vérifier à l'écran** : fiche client partagée et sélecteur des pages partagées (lien avec jeton) ; Kanban et modale chauffeur (build OK, pas revérifiés après correctif).
- ⚠️ **Piège** : le navigateur de dev (localhost) est en `supabase_env = prod`. Toute vérif Chrome lit la PROD : lecture seule seulement, basculer sur TEST avant toute écriture.
- 🔧 **Méthode qui marche** : sonde iframe de 390 px dans la page. Un `scrollWidth` de page ne suffit pas : les tableaux débordent dans leur propre conteneur, mesurer le tableau et ses cellules.

## 🔴 Ouvert

### 🚕 Taxis & dates de la saison — audit du 2026-11-06, à traiter étape par étape avec gui
- **#040 / #038, taxi aéroport du 07/11 = UNE voiture** (posé en PROD le 07/11) : course #040 = tout le coût (6 500 MZN chauffeur + 1 000 Geraldo, 2 pax), facturée à F&F pour la voiture entière (grille 160 €) à la création de leur facture ; course #038 = **prix d'ami 60 €** (gui), 0 MZN chauffeur et 0 Geraldo. Notes internes sur les deux résas.
- **Trajet à vide du 06/11** (notre erreur de date sur #040) : course sans résa, 0 € client, **chauffeur payé la moitié (3 250 MZN) pour l'instant — à trancher avec lui** (gui), Geraldo 0.
- **#66 : taxi du 05/11 (120 €) pas encore payé**, ça viendra plus tard (virement/PayPal demandé par gui). Taxi retour du 06/11 payé 120 € **directement au chauffeur**, qui garde **100 %** (8 400 MZN, ni Geraldo ni marge centre) pour limiter ses pertes sur le reste (trajet à vide payé moitié) — gui, 07/11. Paiement saisi le 07/11 (120 € cash_eur, vérifié, note « paid directly to the driver ») et course passée en « Payé » → #66 : 240 facturés, 120 payés, **120 dus**.
- ✅ **08/11 (gui) : Ruiz a été payé pour TOUTES les courses passées**, trajet à vide du 06/11 compris ; F&F a payé
  (#22 et #26 marquées payées le 06/11). **Les 20 courses passées sont en « Payé »** (PROD) ; trajet à vide passé
  à **6 500 MZN** (Geraldo laissé à 0). Retour #66 du 06/11 gardé à 8 400 (100 % Ruiz) → **🔔 Ruiz a un excédent
  d'environ 2 000 MZN** chez nous, à déduire/régulariser (gui). Svetlana doit toujours 120 € (sur sa résa).
  🔔 Reste : #25 (Bouteiller/Fouque) 31/10 à 3 000 MZN au lieu de 6 500 — même voiture que la dépose #26 de 04:00 ?
- **Revue des taxis passés faite le 07/11 — en attente de gui** : quelles courses de Ruiz sont déjà payées (#21 04/11, #66 05/11, à vide 06/11, #40 07/11 = 22 750 MZN non marqués « Payé ») ; Geraldo : 14 500 MZN gagnés au passé, **rien ne lui a été payé, c'est normal : il doit de l'argent au centre pour d'autres raisons passées** (gui, 07/11) ; Ruiz : question transmise à Teresa par gui (07/11) ; #24 parti le 27/10 : ✅ réglé (gui, 08/11). À confirmer : #25 31/10 chauffeur à 3 000 MZN (combiné avec la dépose #26 ?), #57 24/10 type « aéroport » alors que départ de l'hôtel.
- ✅ ~~🐛 **Page partagée de Geraldo** : solde « dû » avec les courses FUTURES~~ → corrigé le 24/11 (`b0cadbd`, voir « 2026-11-24 » en tête).
- ⚠️ Les notes de `taxi_trips` sont lues par le chauffeur, Geraldo et le planning public (GRANT anon) : n'y mettre que du neutre ; l'argent va dans les notes de résa (non lisibles en anon).
- Reste de l'audit (taxis ≠ dates du séjour, taxis cochés jamais créés, séjours sans chambre, visas absurdes #33/#54, arrivées matinales à vérifier sur le billet) : liste complète dans la mémoire Claude `project_2026-11-06_season_dates_audit`. Ensuite : **revue des taxis passés** (non marqués payés, dû par chauffeur / Geraldo). Idée à proposer : alerte « taxi ≠ dates du séjour ».

### 🧬 Dérive de schéma — contrôle du 2026-10-30 (`supabase/diagnostics_schema_fingerprint.sql`)

Empreinte TEST ↔ PROD (tables, colonnes, contraintes, index, policies, droits, fonctions, enums, triggers) :
**identiques**, sauf `get_db_stats()` exécutable par anon sur TEST seul → REVOKE passé sur TEST par Claude, aligné.
À relancer après chaque lot de migrations (résumé = 10 lignes à comparer).
- ⏳ **`schema.sql` incomplet** : 6 tables en base n'y sont pas — `client_errors`, `dining_event_costs`,
  `dismissed_actions`, `lesson_clients` (morte, cf. 19d), `lesson_participant_gear`, `transfer_reference_prices`.
  À régénérer depuis la PROD (ou à compléter) ; ne pas s'y fier comme référence d'ici là.
- Rappel dette : 19d (colonnes mortes) repoussée ; `palmeiras_reversals` = désormais « commission réelle du mois ».

### 🌴 Compta Palmeiras en meticals — ✅ CODÉ le 2026-11-08 (`2673402`, migration TEST + PROD ✅, **à pousser par gui**)

gui : « ils sont QUE en meticals ». Tranché : **la base est en MZN, bascule « MZN + € equivalents » pour voir les euros** (admin ET page partagée) ; tarifs = **prix public du Palmeiras**, BKC garde **15 % dans les deux sens** (client paie BKC → on leur doit 85 % ; client les paie → ils nous doivent 15 %) ; règlements surtout en **cash MZN**, parfois via nos clients qui paient sur **leur terminal CB** (`card_palmeiras`, montant MZN du ticket saisi sur le paiement). Détail : `PALMEIRAS_ACCOUNT.md` § « Meticals comme base ».
- ✅ Vu à l'écran sur TEST par Claude (Chrome, 08/11) : solde 34 400 MZN sans ≈, frise et tableau en MZN, bascule € OK, export PT en MZN exacts, fiche bungalow avec 85 % / 15 % ; aucune erreur console. Pas vu : le champ MZN du paiement CB (formulaire de paiement). 🔔 **À signaler à gui** : nos prix de vente en € sont SOUS le prix public MZN au taux 70 (See View 5 165 € vs 12 000 ≈ 171 €, B1/B4 55 € vs 57 €, B2/B3 112 € vs 114 €) → sur un séjour encaissé on garde ~11,7 % au lieu de 15 % (#38 signalé ⚠ 11,7 %) ; vieilles lignes en € (aucune en PROD au 08/11 hors loyers déjà en MZN) restent « ≈ ».
- Effet en PROD dès le push : les commissions des séjours payés en direct passent sur 15 % du tarif MZN (ex. See View 5 : 1 800 MZN/nuit ≈ 25,7 € au lieu de 15 % × 165 € = 24,75 €) ; les coûts des séjours encaissés passent sur 85 % du tarif (B4 : 3 400 MZN ≈ 48,6 € au lieu de 50 €).

### 🌴 Compta Palmeiras — vues d'abord, données ensuite (ouvert 2026-10-30)

Aucun point n'a encore été fait avec le Palmeiras. En PROD : aucun loyer, aucun Reversal, aucune Free entry, aucun paiement `card_palmeiras`.
Règles données par gui : commission **15 %** du prix payé chez eux (petits écarts possibles, change MZN) ; loyer = **10 000 MZN/mois** (≈ 140 €, pas 850 €).
✅ Vues codées le 2026-10-30 (relevé dans l'onglet + page partagée `palmeiras`, détail `PALMEIRAS_ACCOUNT.md`) — migrations PROD à passer, puis vérif écran par gui.
Ensuite, à saisir par gui : loyers sept. + oct. (10 000 MZN), et les éventuels paiements CB sur leur terminal.
**Reprise (2026-10-30, tout livré et en ligne)** : 1) gui saisit les loyers 15/09 et 15/10 (« + 10,000 MZN ») et marque payés ceux réglés (« Mark paid ») ; 2) revue des données ci-dessous ; 3) gui envoie le lien. Proposé, pas fait : alerte « loyer non saisi » aussi dans la vue Table.
**Table + export : prix facturé, marge, MZN : ✅ CODÉ le 2026-11-01 (aucune migration ; à pousser par gui, puis vérif écran). Constaté en PROD le 2026-11-01 : sur 6 séjours bungalow, 5 sont payés en direct (#39 #43 #63 #64 #59 : commission, pas de marge) ; le seul encaissé par BKC est #52 à 0 € ; **tranché gui : la commission compte dans Margin** (codé). #58 (arrivée 03/11, confirmée) n'a plus aucune chambre. 2 loyers saisis, 0 règlement. Conception d'origine :**
- **Admin seul** (onglet Palmeiras) : séjour encaissé par BKC → prix facturé, marge en € et en %. Total du mois → total facturé, marge totale. Lignes à anomalie (#52, #58, marges faibles) mises en évidence, pas masquées.
- **Visible aussi du Palmeiras** : équivalent MZN des montants de la Table, à côté des €. Séjour encaissé par BKC → nuits, coût/nuit, total dû ; séjour payé chez eux → prix payé, commission 15 % ; loyer → MZN + € ; totaux du mois.
- **Export** : nouveau format dans `EXPORT_FORMATS`, marqué « Internal – BKC only », pour gui seul.
- ⚠️ **Sécurité** : prix de vente et marge restent hors de `StatementInput` et de la RPC `palmeiras_statement()` (ce qui protège la page partagée et les exports actuels) ; les passer à part, côté admin.
- **Taux** : le global `taxi_pricing_defaults.eur_mzn_rate` (70 au 2026-11-01), sans nouveau réglage ni migration ; déjà dans `StatementInput.eur_mzn_rate`. Afficher « 1 € = X MZN » ; taux absent → masquer le MZN, ne pas retomber sur 65. Le loyer garde son vrai `amount_mzn`. Taux figé par séjour écarté. Petite fonction commune de formatage € + MZN à créer.
- **Tranché gui 2026-11-01** : prix par nuit ET marge par bungalow en fin de mois : oui (admin seul). Vider le champ du taux ne repasse plus à 65 (Save bloqué tant que le taux est vide).
- ✅ **Historique du taux EUR/MZN : CODÉ le 2026-11-01, migration `2026-11-01b` à passer** : taux datés dans Options → Pricing, chaque conversion au taux de sa date (taxis, cash-flow, dépenses, hôtel, Palmeiras), soldes au dernier taux. ✅ Tarifs MZN donnés par gui le 2026-11-08 (prix public du Palmeiras, posés par la migration 2026-11-08). Tranché gui : une mise à jour du taux ne change pas ce qui a été appliqué par le passé, historique conservé. Tranché gui aussi : lignes Palmeiras au taux de leur date, solde au dernier taux ; bungalows convenus en MZN, « sans trop complexifier ». #52 = prix oublié, à corriger plus tard (gui) ; #58 sans chambre = en réflexion (gui).
🔔 **Rappeler à gui** : dans le tableau chronologique, un séjour est daté à l'**arrivée** (essai, gui 2026-10-30) — on peut le passer à la date de **départ** (séjour fini = payé) s'il préfère.
**Données à revoir avec gui APRÈS les vues :**
- #52 (B4, 1 nuit) vendue 0 € et #58 (B4, 7 nuits, nov.) sans prix figé : oubli de prix ou bungalow offert (dont on doit quand même le coût) ?
- #64 (B4, 2 nuits, payé en direct) encore **provisoire** : le séjour a-t-il eu lieu ?
- Marges incohérentes avec 15 % : See View 5 coût 154 / vente 165-167 (≈ 7 %), B4 50 / 55 (≈ 10 %).

### ✅ Cours de groupe mixte (riders de 2 résas) — facturé par tête à la résa du participant — LIVRÉ et vérifié PROD le 2026-10-16 (`5a35cec`, `442ba2b`, migration 2026-10-16b passée TEST+PROD)

Cause : `computeLessonsRevenue` facturait TOUTES les têtes au propriétaire (`lessons.booking_id`). Cas réel : cours
15/10 sur #051 (Robin + copine de Tit de #052) → #051 = 180 €, #052 = 0 € ; seul cas sur PROD. Corrigé côté admin :
`lessonHeadsFor` / `lessonsForBooking` (`accounting/utils.ts`) → #051 = 90 €, #052 = 90 € (attendu 277→187 / 50→140).
Paie moniteur inchangée (à plat par cours, 40 €). Prix du cours éditable sur la résa propriétaire seulement.
**Page publique** (`ClientSharePage`) : code prêt (cours partagés lus à part, têtes = celles de SA résa) + migration
`2026-10-16b_client_share_shared_lessons.sql` (fonction `share_client_participant_ids()` + policy `anon_read_lessons`,
aucun nom d'autre résa exposé). **À passer TEST puis PROD par gui**, puis curl anon avec les vrais tokens de #051/#052
(voir le bloc de vérification du fichier). Tant que ce n'est pas fait : le lien d'Andy affiche 90 € (OK), celui de Tit
n'a pas le cours. ⚠️ Écart assumé : un id fantôme dans `participant_ids` (participant supprimé) = facturé au propriétaire
côté admin, ignoré côté page publique.

### ✅ Activités facturées depuis le Daily / la note — livré le 2026-09-28 (`fb34d4d`), vérifié à l'écran par gui

Daily → + Activity → « Bill to guests » (participants, prix/pers., coût facultatif) : une ligne
`activity_bookings` par résa, sous le prestataire **« BKC (in-house) »** créé au premier usage
(`utils/billedActivities.ts`, testé). Accounting → résa → Activities : + Add activity, ✏️, ✕.
**Limite assumée** : la note du Daily (`day_activities`) et les lignes facturées ne sont pas
reliées — supprimer l'une ne touche pas l'autre. Premier cas : sortie bateau de Marie (#32).

### ✅ Bungalow payé en direct au Palmeiras — livré et vérifié à l'écran par gui le 2026-09-28

Case « Paid directly to Palmeiras » sur la ligne bungalow de la résa. #39 cochée, paiement
enregistré (correctif id non-UUID `90d2953` validé au passage). Le reste (commission ~15 %,
comptes mensuels) reste **manuel** via Reversals : `PALMEIRAS_ACCOUNT.md`. À archiver.

### ✅ Sélecteur de participants dans Planning/Quotidien — corrigé le 2026-09-26

Éditer un cours ou une location montrait **tous les invités de la saison**, sans case ni filtre
(contrairement à l'ajout, qui filtre par défaut sur les invités actifs et n'en montre plus derrière
« Montrer tous les invités »). Illisible sur une base chargée (gui). Corrigé (`3ca2968`) : les deux
modales d'édition utilisent maintenant `candidatesForEdit()` — invités actifs ce jour-là + la
personne déjà choisie même si sa résa n'est plus active — avec la même case pour dérouler la liste
complète au besoin. Non poussé.
⬜ **Corrigé au passage (`8bbbfff`)** : le bug d'affichage qui allait avec — cette longue liste
débordait des modales fixes sans défiler, la molette scrollait la page derrière au lieu du
contenu, rendant Enregistrer/Annuler inatteignables. Les deux modales défilent maintenant en
interne (`max-h-[90vh] flex flex-col` + formulaire en overflow-y-auto). Non poussé.

### 🚶 Walk-ins & packs — étape 1 livrée le 2026-09-25 (`d024495`, non poussé)

Clients qui viennent juste pour un cours ou une location, souvent, surtout des locaux, et qui
reviennent. Conception, livraison et points ouverts : **`.claude/docs/WALK_INS.md`**.
- ✅ **Étape 1 — walk-in à la séance** : bouton Walk-in dans le Daily, client normal créé à la
  volée, résa « day visitor » en coulisse (hors planning hébergement et alertes de séjour),
  tarif perso sur le client, décharge signée une fois par client. 667 tests, build vert, test
  écran sur TEST (mode sans migration) fait et nettoyé.
  ⬜ **À faire par gui** : passer la migration (registre ci-dessus, mise à jour le 2026-09-26),
  puis refaire le test écran **et** vérifier le lien Restaurant.
  ✅ **Décidé le 2026-09-26** : les walk-ins ne doivent PAS apparaître sur la page Restaurant
  partagée — codé, voir WALK_INS.md § Reste à faire et le registre de migrations ci-dessus.
- ⬜ **Étape 2 — packs** : heures prépayées sur le client, sans expiration, non partagés, walk-ins
  seulement, prix libre + note libre, tout en EUR.

### ✅ Demandes ↔ formulaires — livré et **vérifié à l'écran** le 2026-09-13

`15de83a` + `c0764be` (**non poussés**). Un formulaire de réservation reçu compte désormais comme
un signe de vie : le silence part du plus récent entre `last_contact_at` et `submitted_at`, partout
de la même façon (liste Requests, filtre « To chase », compteur, Home, « Waiting on you »). Le
panneau Submissions affiche enfin « Came from the enquiry of X ». 562 tests, build vert. Détail et
décisions : `.claude/docs/ENQUIRIES.md` § 4.

**Vérif écran faite** (Claude in Chrome) :
- **PROD** — non-régression seulement : le cas de la #031 s'était refermé entre-temps (gui a créé la
  résa **#031** le 12/09, `form_submission_id` posé, demande passée `won`), et **aucune soumission
  n'est en `pending`**. Donc rien à y prouver, rien de cassé non plus.
- **TEST** — preuve réelle, sur deux lignes créées puis **supprimées** (base revenue à son état
  d'origine : 1 demande, 1 soumission `approved`). Cas reconstitué à l'identique (dernier contact
  il y a 11 j, formulaire reçu la veille) : la ligne affiche **`1 j`** au lieu de 11, **`To chase`
  tombe à 0**, la pastille **📝** et le bandeau vert *« booking form received … — to turn into a
  booking »* sont là, et côté Submissions le bandeau **« 📩 Came from the enquiry of … · asked
  about Feb 2027 »** s'affiche.

⬜ **Reste pour gui** : la résa **#031** attend son **email de confirmation**.
⚠️ Et son formulaire la déclare **« no kite »** alors que sa demande parlait d'un **stage de wing
foil** — écart réel, jamais tranché, à clarifier avec elle. `utils/intentGap.ts` ne le montre que
dans le wizard, donc il est passé inaperçu à la création.

### 🔓 TRANCHÉ (gui, 2026-10-11) — le dépôt GitHub est PUBLIC avec des données clients

**Décision gui 2026-10-11 : l'ancien historique reste tel quel (ni réécriture ni passage en privé),
« tant qu'on ne propulse pas de nouveau ».** Contrôlé ce jour : `temp/` est ignoré, plus aucun
csv / xlsx / pdf suivi, aucun `.env` suivi. L'historique contient, outre le CSV ci-dessous :
`test-import.csv` (mêmes colonnes), le formulaire FR, une facture agence `.xlsx`, `Boris.pdf`,
`signature.png`. Règle pour la suite : aucun fichier de données réelles dans le dépôt, et dans les
docs une résa se désigne par son numéro. Le reste de cette section = historique du sujet.

`Guillaume-Etienne/web-BKC-Mangement` est public. `temp/` a été committé pendant des mois ;
le `.gitignore` posé le 2026-09-05 (`d3d8ff8`) empêche la suite mais **ne retire rien de
l'historique**. Re-vérifié le 2026-09-07, sans authentification :

```
HTTP 200  temp/TRAVELERS INFORMATION ENGLISH (Responses) - Form responses 1.csv
```

45 personnes : nom, dates et horaires de vol, contact d'urgence (nom, mobile, email, lien de
parenté). Aucun secret n'a jamais été committé (vérifié) — c'est bien de la donnée client.

**Le blocage de gui** : il déploie sur Vercel via une **organisation** GitHub (« sinon je ne les
vois pas ») et craint de devoir passer au plan payant en passant le dépôt en privé.

Ce qui est établi : Vercel Hobby déploie **sans problème un dépôt privé** — la confusion vient de
GitHub Pages. Ce qui **n'est pas** établi : si Hobby accepte un dépôt privé **appartenant à une
organisation**. Ne pas affirmer, c'est là-dessus que tout tient.

**Prochaine action = une expérience, pas un avis.** Créer dans l'org un dépôt privé jetable
(`vercel-privacy-test`, un `index.html`), tenter l'import sur le compte Vercel actuel, puis
supprimer. Le dépôt principal n'est pas touché. Si ça déploie, passer BKC en privé règle tout
d'un clic et c'est réversible.

Piste probable pour le « sinon je ne les vois pas » : le **périmètre d'installation de l'app
GitHub Vercel** (GitHub → Settings → Applications → Vercel → Configure), pas une limite de plan.
Si c'était ça, l'organisation n'a peut-être plus de raison d'être.

Portes de sortie si l'expérience échoue : transférer le dépôt au compte perso · déployer sans
intégration Git (`vercel deploy --prebuilt --prod` depuis une Action, le build est statique) ·
Cloudflare Pages / Netlify · en dernier recours `git filter-repo` en restant public.

⚠️ **`filter-repo` seul ne suffit pas** : après un force-push les anciens commits restent
atteignables sur GitHub **par leur SHA** jusqu'au ramasse-miettes — il faut un ticket au support.
Et ça réécrit 329 des 343 commits, cassant les ~70 SHAs cités dans la doc. **Passer en privé est
la seule action qui coupe l'accès immédiatement.**


### 🗓️ Planning — ligne « No room » : ✅ livrée et vérifiée à l'écran (2026-09-06)

Commits **`a5e9b8e` + `44cc10d`, poussés** (confirmé `origin/master`). Les résas sans chambre
n'apparaissaient nulle part dans le planning — 4 des 10 résas de PROD (#30, #29,
#23, #25), parce que **seul `BookingsPage` écrit `booking_rooms`** : tout ce qui
vient du formulaire public arrive sans chambre. Livré : `UnassignedRow.tsx`, `dropTarget?: boolean`
sur `PlanningRow`, 5 edits dans `PlanningView.tsx`, 3 clés i18n, `components.md`. Build vert, 551
tests verts.

✅ **Vérif navigateur faite le 2026-09-06** (sur TEST, pour ne pas manipuler de vraies résas PROD
par automatisation) : ligne dépliée, glisser-déposer une barre (« Sans hébergement » → chambre)
déclenche bien le bandeau « 1 déplacement en attente » puis la modale « Confirmer 1 déplacement en
attente » avec le résumé `#002 — Anna Schmidt : Sans hébergement → H1/B`. Annulé sans écrire (test
en lecture, pas de changement réel). Comportement conforme à l'attendu.

ℹ️ Deux points à juger à l'œil, une preview statique a été envoyée à gui : largeur du label dans
la colonne de 80px, et contraste de l'ambre en mode sombre.

⬜ **De-attribuer est impossible** (re-glisser vers la ligne « No room ») : voulu, pour que
`'__unassigned__'` ne puisse pas fuir en base. À rouvrir seulement si gui le demande — il faudra
alors trancher le sort de la ligne de prix gelée.

### 🔍 Trois tables admin-only ne sont protégées que par la RLS (à trancher)

`client_errors`, **`payments`**, **`email_logs`** et `form_submissions` répondent `200 []` à un
SELECT anon : le **GRANT SELECT de table existe** (privilèges par défaut de Supabase sur `public`),
et seule la RLS empêche les lignes de sortir. `client_notes` et `enquiries` ont deux couches
(`REVOKE ALL … FROM anon` explicite) et répondent `42501`.

**Aucune fuite aujourd'hui** — vérifié sur des tables qu'on sait non vides (`payments` contient les
100 € d'un client, `email_logs` alimente la grille Documents) : elles renvoient bien `[]`, la RLS
mord. Mais c'est une couche au lieu de deux : le jour où quelqu'un pose une policy `FOR ALL` un peu
large sur `payments`, il n'y a plus de filet. Un `2026-09-05c` d'une ligne par table le
refermerait. **Ne pas le faire à moitié** : les quatre ou aucune.

### 🔐 Sécurité — reste 2 points de l'audit du 2026-08-21

- ⬜ **Policy `driver` trop large** (`supabase/schema.sql:990-996`) : un lien chauffeur transféré
  donne accès à **tous** les noms de clients et dates de `bookings`/`clients`, pas seulement à ses
  courses. Pas d'email/tel/passeport/argent. À resserrer sur ses seules courses.
- ⬜ **Formulaire public sans garde-fou serveur** : honeypot + délai 3 s côté navigateur
  (`EnquiryFormPage.tsx:75`), contournable en tapant l'API. Pas de fuite (colonnes bornées,
  `status`/`channel` verrouillés), mais nuisance possible (boîte mail noyée, quota Resend, Brevo
  pollué). Sans backend, le plus simple = un garde-fou en base (N insertions/heure par email).
- ℹ️ Optionnel : CSP quasi vide dans `client/vercel.json` (seulement `frame-ancestors`). Zéro
  `dangerouslySetInnerHTML` dans le repo → surface XSS très faible. `Referrer-Policy: no-referrer`
  serait gratuit, vu que les tokens voyagent dans l'URL.

### 📄 Documents / guides

- ✅ **Welcome Guide rédigé avec gui et écrit en base le 2026-11-07** : 10 sections FR/EN/ES (WhatsApp, WiFi Palmeiras, repas, eau, électricité, ménage, sécurité, note, activités + école de Julio, départ), TEST + PROD, empreinte md5 identique. Encadré « Votre compte en ligne » + fix des sauts de ligne = `53529d5`, **à pousser**. Retouches : Documents → Guide de bienvenue → Enregistrer. *Ancien constat : 0 ligne `welcome_guide` en PROD, il tournait sur*
  les défauts en dur avec les placeholders `[…]`. gui doit les remplir dans Documents → Welcome
  Guide puis cliquer **Save** (le premier Save sème la table).
- ⬜ **Waiver EN/ES** : traductions auto à faire relire (FR = source gui). `WAIVER_VERSION = 'v1-2026'`.

### 📧 Emails

- 🔶 **Retouches sur l'email de documents** — gui veut des modifications, reste à préciser *lequel*
  (`visa_letter`, `booking_confirmation`, `travel_guide`, `welcome_guide`) et *quoi*.
  Ces templates sont **côté front** (`client/src/utils/emailTemplates.ts`) : build + push, pas de
  redéploiement d'Edge Function. ⚠️ Ne pas confondre avec `notify-submission`, dont les textes sont
  **en dur dans l'Edge Function** — décision gui, demander avant de toucher.
- ⬜ Redéployer `notify-submission` **seulement si** l'email admin semble pauvre (non bloquant).

### 🤝 Agences — grille Fun & Fly 2026-27 (2026-09-07)

La fiche de synthèse renvoyée à F&Fly (`temp/2026-27 grille de prix détaillée…xlsx`, gitignoré)
a été confrontée au catalogue en base. **Décision de gui : les prix de la fiche sont la base de
facture, marge de 20 % incluse** — même modèle que la facture Fun & Fly 2025. Le catalogue disait
encore 200/472,50 là où la fiche annonce 240/600 : toute facture générée aurait **sous-facturé
l'agence de 127,50 € par pack 10h**. Migration écrite, voir le registre en tête.

- 🔶 **Wing privé 4h / 10h** : le catalogue dit 200 / 472,50, alignés sur l'**ancien** tarif kite.
  Le kite passe à 240 / 600 mais la fiche laisse ces deux cases vides, et vend le wing **moins
  cher** à 2h (120 contre 140) — assumé, il n'y a que du matériel débutant en wing. **Ne rien
  déduire** ([[reference_agency_package_hours]]) : demander les deux chiffres à gui.
- ⬜ **KiteFoil 10h** et **location / gardiennage de 2 à 5 jours puis 8 à 21 jours** : cases encore
  vides dans la fiche, F&Fly les redemandera.
- ⬜ **Ligne 215 de la fiche, « % commission » : toujours vide.** C'est le seul champ qui dit à
  F&Fly que les prix contiennent déjà leur marge. À remplir avant envoi (20).

### 🛟 Location : `full_day` facture le tarif demi-journée (2026-09-07) — ✅ `full_day` corrigé 2026-10-18 (tarifs `rental_*_day`, migration 18b/18c en attente) ; reste : wing (plus tard, gui)

`rentalPrice()` (`client/src/components/planning/LessonWeekView.tsx:207`) ne regarde que le
`billable_type`, **jamais le `slot`**. Cocher « journée » facture donc 55 € au lieu des 95 € de la
grille. Le slot `full_day` existe pourtant en base depuis toujours (`rental_slot` enum).

⚠️ **Latent, pas encore nuisible** : vérifié en PROD le 2026-09-07, `equipment_rentals` est **vide**
(0 ligne). Mais la saison démarre, et c'est exactement le genre d'écriture qui ment à l'écran sans
erreur. Deux trous du même tonneau, à traiter ensemble :

- ✅ **03/12 : `rental_wing[_day]` livrés** (voir « Livré 2026-12-03 »). ~~**Aucun `billable_type` wing**~~ — l'enum a `rental_kite/board/full/surfboard/foilboard` et
  s'arrête là, alors que la fiche vend du WingFoil 60 €/jour.
  **03/12 : 1er cas réel** — #053 Anne loue la wing complète (02/12 apm), saisie en « Other » faute de
  type. Promis à Anne : **40 €/½ j** (mail gui du 08/10) → ligne corrigée 55 → 40 en PROD, notes résa +
  ligne. Proposé : bouton « Wing » (aile + planche) + `rental_wing` / `rental_wing_day` dans Pricing
  (2 migrations, enum en 2 fichiers). Tranché : comme le kite, 45 / 60.
- ❓ **Choix de modèle à trancher avec gui** : un tarif jour par type d'équipement dans
  `price_items`, ou une grille dégressive au nombre de jours sur le modèle de `price_tiers` (la
  fiche vend aussi des forfaits 6-7 jours). Le second colle à la fiche, le premier est plus simple.

### 🔗 Divers

- ⬜ **Lien partagé `restaurant` en PROD** — à créer depuis Options → Shared Links quand besoin.

---

## 🧾 EN COURS — résa #26 (Fun & Fly, 19→31/10/2026)

**✅ Lignes agence posées le 2026-10-23** (PROD, `a0260001-…-01` à `-06`) — client ramené de 781 € à
**150 €** (3 locations + braai) :
- **2 × Pack cours Wing privé 4h** (200 € chacun) = **réserve de 8 h partagée** (tranché gui) : F&F a
  vendu « 2x privé 4x2h » à Sonia + Eric, on décompte TOUTES les heures faites quelles qu'elles
  soient (Luca en kite au 23/10 : 4 h + 1 h), **au-delà de 8 h → facturé au client** (au palier
  dégressif 55 €/h, normal). Prochains cours de Luca : bouton ⚡ Fill packages.
- **2 × Transfert voiture** à 160 € (grille active ; le 168 € des taxis était l'ancien tarif).
- **Gardiennage** Sonia + Eric : 12 jours (19→30/10 inclus) × 8 € = 96 € chacun.
- ⚠️ Une note de ligne **remplace le libellé sur la facture imprimée** (FR) — jamais de note interne.

**✅ Corrigé le 2026-10-30 (PROD) — F&F a vendu 2×2×4h = 16 h, pas 8** : 2 lignes Wing 4h ajoutées
(`-07` Sonia, `-08` Eric) → 4 forfaits, **800 € de cours à F&F** (agence 1 312 € au total). Cours
27/28/29-10 (dont la supervision, comptée heure pleine, tranché gui) rattachés → 11,5/16 h. Les
4,5 h non utilisées sont **rendues au client** (pas au TO) en remise `payments.is_discount` :
225 € posés, puis supervision 1 h du 30/10 (auto-rattachée `-08`) → **12,5/16 h, remise 3,5 × 50 =
175 €** → client **470 € dus** (645 facturés : 325 locations + 276 repas + 30 bateau + 14 jet ski ;
vérifié via MCP `get_booking`, même calcul que l'app).
Remise figée : un cours ajouté après ne la réduit pas. ⬜ vérif écran Compta + page client.
⬜ Repas à faire confirmer par gui : dîner du 26/10 à **70 €/pers.**, Luca (11 ans) compté plein
alors qu'il était à 6 € (au lieu de 12) le 23/10.

**✅ 2026-10-31 — les 4 forfaits passés à 240 € (Pack cours Privé 4h, prix kite)** au lieu du Wing 4h
à 200 € (gui : le 4h n'avait pas été précisé « wing » avec F&F, on tente). Agence **1 472 € brut →
1 177,60 € net** (commission 20 % sur tout, confirmé gui). Si F&F refuse : prix éditable sur la ligne
(Compta → panneau agence, `57ec4ab`) tant que la facture n'est pas payée. Remise client 175 € et repas
laissés tels quels (gui).

**⬜ Reste** : créer la facture (🧾 Create the invoice), réf F&F `140687`, imprimer, envoyer ;
`boardbag_count` à 0 sur la résa et les 2 taxis alors qu'ils ont leur matériel (sans effet prix).

**🏄 Forfaits = une réserve d'heures par résa (2026-10-24)** : #022 avait 6,5 h jamais rattachées
(~377 € affichés au client) → rattachées au pack 10h en PROD. Solution générale : `agencyHoursPool`
(utils.ts, testé) lu par la compta (jauge + ⚠️ dans le panneau et la liste) et la page client (bloc
« … package », « In package » sur les cours, détail par voyageur) ; trigger de rattachement auto
(migration 2026-10-24). Seules les vraies leçons (Daily) — jamais le Forecast.

**⬜ #022 — à clarifier plus tard (gui, 2026-10-23)** : 2 lignes « Transfert Maputo ↔ Bilene » à
160 €, l'une porte les 2 taxis, l'autre aucun → doublon (facturé 2× à F&F) ou 2 trajets sur 1 ligne.

**⬜ Question de nommage laissée ouverte** : la grille dit « Semi Privé » sur le 10 h et gui a dit
« group » pour le 4 h — deux mots pour peut-être le même produit. Harmoniser ou confirmer deux
offres distinctes.

**📋 Grille Fun & Fly au 2026-08-21** (+5 % appliqué, éditable dans Options → 🤝 Agencies) :

| Catégorie | Prix | Durée | Libellé |
|---|---|---|---|
| lesson | 472,50 € | 10h | Pack cours Privé 10h |
| lesson | 472,50 € | 10h | Pack cours Wing privé 10h |
| lesson | 346,50 € | 10h | Pack cours Semi Privé 10h |
| lesson | 200 € | 4h | Pack cours Privé 4h |
| lesson | 200 € | 4h | Pack cours Wing privé 4h |
| lesson | 160 € | 4h | Pack cours Groupe 4h |
| rental | 7 € | — | Gardiennage matériel personnel — par personne et par jour |
| transfer | 168 € | — | Transfert Maputo ↔ Bilene |

⚠️ Les factures déjà émises gardent leurs **prix figés** : #022 reste à 160 €/transfert malgré la
grille à 168 €. C'est voulu — un prix figé ne se refacture pas.

**⬜ Facture #022, émise, pas encore envoyée** (`invoiced_at` nul) — ~~970 €~~ **1 010 € brut**
(pack 4h 200 → 240 € le 2026-11-01, aligné sur #026, décision gui « on verra la réponse de F&F » ;
le 10h reste à 450 €), commission 20 %, **808 € à payer**, facture `20260819`, réf F&Fly `142018`.
#026 : facture `20261031`, réf `140687`, 1 472 € brut / 1 177,60 € net.
Reste : **comparer l'impression au modèle Excel** et dire ce qui cloche (la fenêtre d'impression
s'ouvre hors du groupe piloté par l'extension : **Claude ne peut pas la voir**, seul gui peut
relire ce rendu), puis les **tampons `Invoice` / `Paid`** — c'est `paid_at` qui alimente la colonne
« Agencies » du CashFlow.

**🔧 Chantier à trancher — le stockage payé par l'agence.** Cocher « matériel perso » sur un
voyageur facture l'**accès centre au CLIENT** (`center_access_rate`), or F&Fly paie le gardiennage.
Et l'accès centre **n'est pas** une des 4 sources rattachables à une facture agence (cours,
locations, transferts, chambres) : rien ne permet de l'exclure. Parade au cas par cas :
`center_access_rate = 0`. **Vraie solution** : ajouter l'accès centre comme 5ᵉ source rattachable,
ce qui suppose une colonne `agency_billing_line_id` là où vit l'information — aujourd'hui nulle
part, c'est un simple compteur sur la résa (`num_center_access` × `center_access_rate`).
Petit chantier, pas une case à cocher.

---

## 🧊 Gelé / à NE PAS faire

- **Kanban taxi** (`TaxiKanbanView`) — gelé, peut-être l'an prochain. Ne pas factoriser la
  duplication Kanban↔List tant que c'est gelé. Améliorations planning taxi = **List view** only.
- **Refactor des gros fichiers** (BookingsPage 2135 l., ManagementPage…) — ça marche, c'est
  documenté ; mauvais rapport risque/bénéfice.
- **UI d'édition des textes d'emails `notify-submission`** — textes EN DUR dans l'Edge Function
  (décision gui). Pour changer le wording : éditer `notify-submission/index.ts` + redéployer.

## 💤 Volontairement non fait — à rouvrir seulement si gui le demande

- **Fusionner `enquiry_notes` dans `client_notes`** — chantier à part, il touche l'écran de
  qualification qui doit rester expédiable en 20 s.
- **Cours et locations dans la frise du dossier** — c'est du détail de planning, ça noierait le fil.
- **Onglet Documents séparé** sur la fiche client — les envois sont déjà dans la frise.
- **Pré-remplir les participants** à la conversion demande → résa depuis `party_size` + `wants_*` :
  `ENQUIRIES.md` tranche que la conversion ne crée **ni chambre ni participant nommé**, et
  `party_size: 3` fabriquerait trois personnes sans nom que la compta compterait pour vraies.
- **Paliers de prix** : rattachement à l'épuisement d'un forfait agence (réutiliserait
  `cumulativeHoursBefore`), suppression/édition des paliers dans l'UI, prix barré sur les
  PDF/emails.
- **Séjours externes** : dates propres au séjour (aujourd'hui il prend celles de la résa) — à
  ouvrir si un client change d'hébergement en cours de séjour. Le coût n'apparaît pas dans le
  CashFlow : c'est un engagement, la sortie de caisse se saisit dans Expenses.
- 🔶 **`TEST_SUITE_ACCOUNTING.md` § « Comportements encodés à confirmer »** — les tests ont **figé
  le comportement actuel** : si l'un est faux, on a verrouillé une erreur. À relire avec gui.
- ⬜ **Fuite de marge chauffeur par colonne** (`taxi_trips.price_driver_mzn`,
  `margin_manager_mzn`) : lisibles par **tout** token valide, y compris client. Ne se ferme pas
  par un GRANT (un privilège de colonne est par **rôle**, pas par type de token) — il faudrait une
  surface par type de token (vue ou fonction). Assumé par gui, voir ci-dessous.

## 🚫 Déjà tranché — ne pas re-poser la question

- **Tarif instructeur = prix client ET coût ⇒ marge nulle ?** Sans objet depuis le 2026-07-29 :
  deux barèmes indépendants (prix client dans `price_items`, paie dans `instructors.rate_*`), les
  deux figés à la création de la leçon. Cf. `LESSON_PRICING.md`. A déjà fait perdre du temps
  le 2026-08-11 en étant relayée depuis une vieille liste d'audit.
- **Divergence `bookings.amount_paid` vs table `payments`** : pas un bug, assumé — `payments` est
  la source de vérité.
- **Logo sur les documents** : les 4 documents en portent déjà un, et deux marques selon l'usage —
  visa → `logo-mas.png` (entité légale), Travel/Welcome Guide + confirmation → `LOGO-bkc.png`.
  gui a écarté le co-branding, le remplacement par MAS, et la signature sur la confirmation.
- **Marge chauffeur visible par le client** : fuite connue, **assumée par gui** (2026-08-19).
  Ne pas la fermer sans qu'il le redemande.
- **Turnstile / captcha sur le formulaire public** : hors périmètre (nécessiterait une Edge
  Function pour l'insert).
- **Aligner TEST et PROD sur les guides** : divergences normales, deux bases.
- **Relève POP3 `contact@bilenekite.com`** : remplacée par une redirection Infomaniak → Gmail par
  gui (2026-08-19). Ne plus le proposer.

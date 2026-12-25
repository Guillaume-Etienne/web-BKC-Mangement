# Enquiries — l'avant-réservation

> Conception arrêtée avec gui les 2026-08-13/14, **livrée et en service sur les deux bases au
> 2026-08-15** (étapes 0 à 5). L'avancement se lit en bas, § « Découpe ».
> Nom retenu pour l'UI : **Enquiries** (le mot de l'hôtellerie ; décrit ce que la chose est,
> pas ce que la personne vaut), sous l'entrée de menu **Requests**. En français : « demandes ».

## La règle qui tient tout

**Une demande ne touche ni l'argent, ni l'occupation.** Pas de chambre bloquée, pas de ligne
dans la compta, pas de document. Le jour où on réserve une chambre ou où on encaisse, ce
n'est plus une demande : c'est une réservation `provisional`.

Pourquoi c'est non négociable : `computeSeasonTotals` n'exclut que les réservations
**annulées**. Une `provisional` compte à 100 % dans le CA et dans l'encours. Dix prospects qui
ne viendront jamais et le résultat est faux de plusieurs milliers d'euros.

**Décision gui (août) : une demande n'apparaît pas dans le planning** — *revue le 2026-12-25 : elle
peut s'y dessiner derrière un interrupteur, sans rien bloquer, voir juste après.* À rediscuter un jour si le
besoin de poser des options se fait sentir ; ce n'est pas le cas aujourd'hui.

## Prospects sur le planning (2026-12-25)

Planning → Hébergement, interrupteur **Prospects**, éteint par défaut : éteint, la grille est celle
d'avant. La règle ci-dessus tient toujours : tout est sur `enquiries`, rien dans `bookings`.

- Colonnes : `arrival_date`, `departure_date`, `dates_approx`, `rooms_needed` (NULL = 2 pers./chambre),
  `planned_rooms` (uuid[], sans FK), `is_serious`, `count_in_forecast` (NULL = règle de l'app).
  `arrival_month` suit `arrival_date` quand elle existe.
- Affichés : demandes ouvertes, sans résa, pas passées. Sans dates → liste repliée sous la grille.
- Glisser = enregistré tout de suite, avec « Undo ». Le jour ne bouge que si les dates sont approximatives.
- Violet plein = deux prospects sur la même chambre (permis) ; rouge = chambre prise ou non louée.
- « Rooms left » / « If all come » : maisons + bungalows seulement ; une résa sans chambre en prend une.
- Groupes ≥ 10 pers. : en haut, pas placés, non comptés sauf case cochée. ≥ 14 j de silence : plus pâle.
- « Convert to booking » ouvre l'assistant prérempli (`QuoteBookingStart` avec `quoteId: null`) ; la
  demande ne passe à « gagnée » qu'une fois la résa enregistrée.
- Dans Requests : `fmtWhen()` (`utils/enquiries.ts`) dit les jours s'ils sont connus, sinon le mois — à utiliser
  partout où une demande dit « quand ». Fiche → « See on the planning » ouvre la grille sur ses dates.
- Code : `utils/prospects.ts` (pur, testé), `components/planning/useProspects.ts`, `ProspectParts.tsx`,
  `ProspectPanel.tsx` ; `useBookingDrag` a gagné `onDrop` et `dropSelector`.

## Où ça vit — **arrêté le 2026-08-15**

**Une seule entrée de menu, « 📥 Requests », avec deux onglets à l'intérieur** : *Enquiries*
et *Booking forms*. Décision gui, et meilleure que ce que j'avais recommandé.

Ma proposition initiale — tout fondre dans un seul écran — aurait logé un dossier de quarante
champs (passeports, décharge, dates de visa) dans un panneau conçu pour être expédié en vingt
secondes. Cette version règle le vrai problème (chercher la même personne à deux endroits du
menu) tout en laissant à chaque objet l'écran qui lui convient : une demande est une
conversation, une soumission est un dossier administratif.

**Les pastilles veulent dire « du nouveau est arrivé », jamais « il reste du travail ».** Une
sur l'entrée du menu (la somme), une par onglet. Elles retombent à zéro quand tout est lu —
une pastille qui ne s'éteint jamais devient un décor, exactement l'argument retenu pour le
badge « no rate configured » des hébergements. Les relances vivent dans les Pending actions et
dans la pastille *To chase* du tableau.

**Trois lignes dans les Pending actions de la Home** (`pendingActions.ts`, désormais testé) :
non qualifiées en **urgent** — une personne attend une réponse, là où un dossier attend bien —,
silence ≥ 7 jours **cette semaine**, échec de synchro Brevo en **surveillance**. Les comptes
sont calculés par `utils/enquiries.ts` et non par des filtres SQL recopiés, pour que la Home et
le tableau ne puissent pas se contredire.

## Le modèle

Une demande porte : identité (nom, email, téléphone, langue), **origine** (la réponse libre à
« comment nous avez-vous trouvé ? »), le **message d'origine** en prose, et ce que gui
renseigne après lecture : combien de personnes, quand (mois approximatif suffit), ce qui les
intéresse (cours / location / hébergement), budget indicatif, statut, notes datées.

Points tranchés :
- **Budget** : un nombre optionnel, **pour le groupe entier**, jamais demandé sur le
  formulaire public (personne ne donne son budget à un inconnu, et ça fait fuir). Renseigné
  par gui après le premier échange — sa présence signale une conversation vraiment engagée.
- **Dates** : mois approximatif accepté, sans jour. La frise le rend tel quel.
- **Statuts** : nouveau → en discussion → attente d'eux → gagnée / perdue (+ raison en un mot).
  Cinq, pas douze. Chaque statut a **sa couleur**, et la couleur est un critère de tri et de
  filtre à part entière — c'est comme ça que gui retrouve ses fiches.
- **Silence** : jours depuis le dernier échange. Orange à **7 jours** (à réajuster à l'usage).
- **Date de relance** `follow_up_at` (date, NULL) — *2026-12-08, colonne en base TEST + PROD, UI
  pas encore codée*. Pour les reports (« saison prochaine », « en janvier ») : posée quel que soit
  le statut, `lost` compris, **sans toucher au statut**. Règle décidée avec gui : date future =
  silence en pause ; échue ou à ≤ 7 j = dans To chase, même `lost` (remonte dans la liste de
  travail) ; pas de date = règle du silence inchangée. Pas de badge menu, pas d'onglet à part. Un
  `lost` avec date future **n'est pas une perte** dans le taux de transformation (gui) ; la clôture
  de saison ne le propose jamais. Raccourci « Next season » = 1er juin suivant.
- **Origine** : « sa raison d'être, c'est la statistique » (gui). Donc **une liste déroulante**
  sur le formulaire public, **alimentée et modifiable par gui** — décision gui du 2026-08-14.
  Ce que ça implique :
  - La liste vit **en base**, pas dans le code (sinon chaque ajout demande un déploiement), et
    s'édite dans **Options** à côté de Pricing / Seasons / Shared Links.
  - ⚠️ **Trois libellés par entrée (FR/EN/ES)** : la liste s'affiche sur le formulaire public,
    qui est trilingue. Même gabarit que `document_templates` (jsonb par langue).
  - ⚠️ **On désactive, on ne supprime pas.** Une entrée effacée casserait les statistiques des
    demandes passées qui la référencent — même leçon que les tarifs verrouillés de
    Options → Pricing.
  - **Garder « Autre » avec une précision libre.** Sans ça, quelqu'un venu par un ami est
    forcé dans une case fausse : la statistique paraît nette et ment. « Autre » renseigné est
    plus honnête, et dit à gui quelle entrée ajouter à sa liste.
  Poser la question **à l'humain** vaut mieux que n'importe quel pistage technique : ça dit
  d'où viennent les gens qui viennent vraiment, pas seulement ceux qui cliquent.
- **Un seul utilisateur** (gui) : pas d'assignation, pas de « qui suit qui ».

## Les écrans

### L'écran de qualification — le cœur du dispositif

Le formulaire public ne capture que nom / email / origine (liste déroulante) / texte libre.
**La structure ne viendra donc jamais du visiteur** : le nombre, les dates, les envies sont
dans la prose.

D'où l'écran qui compte : le **message à gauche, quatre petits champs à droite** (combien,
quand, cours/loc, budget). On lit, on remplit, on referme — vingt secondes. Si qualifier
demande d'ouvrir une fiche puis de cliquer « modifier », personne ne le fera et le tableau
restera vide.

C'est le même écran que la **création à la main en 10 secondes** (WhatsApp, Instagram), sans
le message. Un seul écran à construire. **Un seul champ obligatoire : le nom.**

### Le tableau

Une ligne par demande, informations toujours à la même place :

| Qui | Quand | Ce qu'ils veulent | Budget | Statut | Silence |
|---|---|---|---|---|---|
| **Famille Muller** · 4 pers | ▓▓▓░░ *fév.* | 🪂 cours · 🎿 loc | 1 500 € | En discussion | **9 j** |

- **« Quand » est une mini-frise**, pas une date : en balayant la colonne on voit la saison se
  remplir et les mois creux. Une date écrite ne dira jamais ça.
- **« Silence »** est la colonne qui transforme la liste en outil de travail : elle dit qui
  relancer aujourd'hui. Tri par défaut, décroissant.
- **Une ligne non qualifiée ne montre pas des colonnes vides** — elle montre le début du
  message du client sur toute la largeur, avec une pastille « à qualifier ». Un tableau plein
  de tirets a l'air cassé ; ici l'absence d'information *est* l'information, et c'est la pile
  du jour.

Au-dessus : demandes ouvertes, personnes attendues, répartition par mois.

### Vieillissement — rien ne disparaît, tout se replie

- Vue par défaut = la liste de travail (ce qui est vivant), triée par silence.
- **Regroupement par mois d'arrivée**, passé replié, à venir déplié. **La ligne de groupe
  porte les totaux même repliée** : « Février — 6 demandes · 19 personnes · 3 gagnées ».
- **Archivage par saison**, en réutilisant la table `seasons` (`utils/seasonWindow.ts`).
- **Une gagnée quitte la liste de travail immédiatement** (décision gui) : elle est devenue une
  réservation, elle n'a plus rien à y faire. Elle part en archive **dans sa couleur**, et le
  tri/filtre par couleur la ramène en un clic. L'archive n'est pas un cimetière : c'est là
  qu'on lit le taux de transformation et l'origine réelle des clients en fin de saison.
- **Une seule barre de recherche** (noms, notes, email, téléphone). Si des résultats sont
  dans les saisons passées, une ligne discrète le dit — ni mélangés, ni cachés.
- **Raccourcis en un clic** plutôt qu'un constructeur de filtres : *À relancer*, *Nouvelles*,
  *Sans dates*, *Gagnées*.
- **Clôture de saison assumée** : « 14 demandes sans suite — clôturer ». gui décide, pas un
  compteur.
- Une demande d'un **client déjà venu** l'affiche (« déjà venu en 2026 »). L'information la
  plus utile commercialement de toute la liste, et elle est déjà en base.

## Rattacher une demande au vrai client

Deux chemins, dans cet ordre :

1. **Par construction** — depuis la fiche, gui génère un **lien personnalisé** vers le
   formulaire de réservation complet. Le lien porte l'identité de la demande, donc la
   soumission revient déjà rattachée. Rien à rapprocher. C'est le chemin normal, et il dit au
   passage qui a reçu le formulaire sans le remplir.
2. **Par rapprochement** — quelqu'un remplit le formulaire public sans passer par le lien.
   À l'arrivée, on cherche une demande candidate : **email identique** d'abord, sinon nom
   proche + dates compatibles. On **propose** le rattachement, on ne fusionne jamais tout
   seul : sur des données floues, une fusion erronée mélange les dossiers de deux personnes.
   Un bouton « c'est la même personne » / « non, nouvelle demande ».

La demande **survit** à la conversion : marquée gagnée, reliée à la réservation.

> **2026-09-03 — le lien retour est enfin lu.** `enquiries.booking_id` existait depuis le 14/08
> mais aucune page ne s'en servait : une fois gagnée, la demande quittait la liste de travail et
> plus rien n'y menait. Désormais la résa affiche **📣** dans la liste et un
> **`EnquiryOriginPanel`** en tête du wizard (message d'origine, qualification, notes datées) ;
> `get_booking` (MCP) rend la même chose sous `origin_enquiry`. **Rien n'est recopié** : deux
> copies de la même phrase finissent par se contredire. Et la conversion **réutilise le client**
> au lieu d'en fabriquer un second (`utils/clientIdentity.ts`).

## Le contrat avec le projet « site web »

Le formulaire actuel (4 champs, visible d'emblée) est bon **et ne doit pas grossir** : c'est
ce qui le fait convertir. Il est **hébergé par l'app** et **embarqué en iframe** sur le site.

À prévoir des deux côtés :
- **Hauteur** : le cadre doit se redimensionner par échange de messages avec la page parente,
  sinon barre de défilement interne — le détail qui trahit un iframe.
- **Autorisation d'affichage** : n'autoriser que le domaine de gui, pas `*` (sinon n'importe
  qui encadre le formulaire et fait passer ses demandes pour les siennes).
- ⚠️ **Épingler PROD en dur.** La bascule PROD/TEST vit dans le `localStorage` : un visiteur
  arrive toujours avec un stockage vide, mais il ne faut pas s'appuyer dessus par accident.
- **Événement de succès** renvoyé à la page parente, sinon les stats de conversion du site ne
  voient rien.
- ⚠️ **Un secret dans le JS d'un site public n'est pas un secret.** Si le formulaire devait un
  jour vivre sur le site plutôt que dans l'iframe, la protection reposerait sur des droits
  d'écriture étroits + le honeypot existant, pas sur une clé.

## HubSpot / Brevo

**Mailchimp est abandonné** (facturation, 2026-08-14) : gui a exporté sa base en CSV et passe à
**Brevo**. À savoir : **Brevo n'est utilisé nulle part dans ce projet aujourd'hui.** Les emails
transactionnels de l'app partent par **Resend** (Edge Functions, `RESEND_API_KEY` en secret
Supabase). Brevo serait un ajout, pour le marketing uniquement.

Deux façons de l'alimenter, au choix :
- **Webhook base de données → Zapier → HubSpot + Brevo.** Le mécanisme qui déclenche déjà
  `notify-submission`. gui garde ses habitudes, rien de nouveau à maintenir.
- **Appel direct depuis l'Edge Function.** L'API contacts de Brevo est simple ; ça supprime la
  dépendance (et l'abonnement) Zapier, au prix d'une clé de plus à garder. Vu que c'est une
  facturation qui a fait quitter Mailchimp, l'option mérite d'être posée.

- ⚠️ **Ne PAS toucher à Resend.** Le transactionnel marche et sa configuration DNS a été
  douloureuse à obtenir. Brevo s'ajoute à côté, pour la newsletter — on ne consolide pas.
- ⚠️ **Brevo devra être authentifié dans la zone DNS de `bilenekite.com`** (son propre DKIM).
  `bilenekite.com` est en **DMARC `p=reject`** : un envoi non authentifié n'atterrit pas en
  spam, il est **rejeté**. C'est exactement le piège déjà vécu avec Resend en juillet
  (bounces « 550 rejected by DMARC policy »). Ajouter seulement — ne jamais toucher au SPF
  racine ni au MX Infomaniak.
- **Pas de case de consentement — décision gui (2026-08-14).** Toute demande part vers Brevo.
  Motif : une ou deux newsletters par an, les gens se désabonneront s'ils veulent.
  *Ce qui a été dit et écarté, pour que la décision ne soit pas rouverte à l'aveugle* : le
  RGPD suit la **résidence de la personne**, pas celle de l'entreprise — les clients sont
  majoritairement européens (formulaire en FR/EN/ES), donc « c'est le Mozambique » ne change
  pas l'exposition. Et le risque réel est la **délivrabilité** : Brevo surveille les plaintes,
  et `bilenekite.com` étant en DMARC `p=reject`, une réputation dégradée toucherait aussi les
  lettres de visa et confirmations envoyées par Resend depuis le même domaine.
  ➡️ Garde-fous retenus malgré tout : **lien de désinscription** (Brevo l'ajoute d'office, ne
  pas le retirer) et, si gui le veut un jour, une simple mention sous le bouton Envoyer —
  aucune friction, contrairement à une case.
- **La synchro ne bloque jamais et reste visible** : la demande est enregistrée d'abord.
  Témoin sur la fiche + bouton « renvoyer ». Une synchro qui échoue en silence est un client
  perdu sans le savoir.

## Brevo — livré le 2026-08-15 (étape 5)

**Appel direct depuis `notify-enquiry`, sans Zapier** (décision gui) : la fonction tourne déjà
à chaque demande du formulaire, elle a la ligne sous la main. Un abonnement de moins, une clé
de plus.

- **Upsert** (`updateEnabled: true`) : quelqu'un qui écrit deux fois met à jour son contact au
  lieu de provoquer un doublon en erreur.
- **En dernier, et jamais bloquant** : les emails sont déjà partis, un CRM en panne ne doit pas
  coûter une notification.
- **Sans clé, rien ne se passe et ce n'est pas une erreur** — déployer la fonction avant de
  créer le secret ne casse rien.
- **Le résultat est écrit sur la demande** (`crm_synced_at` / `crm_error`, colonnes prévues dès
  le schéma) et affiché sur la fiche. Une synchro ratée en silence est un contact que gui croit
  avoir : pire que pas de synchro du tout.
- Seules les demandes **du formulaire** partent (le trigger ne se déclenche que sur
  `channel='form'`) : une fiche saisie depuis WhatsApp ne crée pas de contact.

**Secrets** : `BREVO_API_KEY` (obligatoire pour que ça pousse), `BREVO_LIST_ID` (facultatif —
sans lui le contact est créé hors liste). **Aucune migration** : les colonnes existaient déjà.

⚠️ **Brevo est configuré en PROD UNIQUEMENT — décision gui du 2026-08-15**, écart assumé à la
règle « TEST + PROD dans la foulée ». Motif : ne pas polluer le CRM avec des contacts d'essai.
Conséquences à connaître :
- Sur TEST, `BREVO_API_KEY` est absente → la fonction **saute la synchro sans erreur** et la
  fiche affiche « Brevo sync not configured ». C'est le comportement voulu, pas une panne.
- **TEST ne peut donc pas détecter une régression Brevo.** Toute modification de
  `pushToBrevo` se vérifie directement en PROD, sur une demande de contrôle qu'on supprime
  ensuite — avec le contact correspondant à retirer de Brevo.
- ⚠️ **La clé se désactive après 90 jours sans appel** : parade codée le 2026-08-16 (Edge
  Function `brevo-ping` + `pg_cron` mensuel) — détail et reste à déployer dans
  `BACKLOG.md` § Requests/Enquiries, point 2.

⬜ **Non couvert** : les soumissions du **formulaire de réservation complet** ne partent pas
vers Brevo (elles passent par `notify-submission`). À décider si gui le veut aussi.

## Plus tard, pas maintenant

Faire lire le paragraphe libre pour **pré-remplir les quatre champs en suggestion**
(« on dirait 4 personnes, février, cours »). Deux garde-fous : **suggestions à valider**,
jamais de remplissage silencieux — une erreur invisible sur un nombre ou des dates se propage
jusqu'à la planification ; et aucun blocage si ça échoue.

## Découpe proposée

✅ **Schéma complet appliqué TEST + PROD le 2026-08-14** (`2026-08-14a` puis `b`), vérifié par
curl anon sur les deux bases **et** connecté (semis, défauts, cascade des notes, et le `23503`
qui refuse de supprimer une origine utilisée).

0. ✅ **Liste des origines** — Options → 📣 Sources. Trilingue, retirable jamais supprimable.
1. ✅ **Onglet Enquiries** (2026-08-14) — liste de travail triée par silence, écran de
   qualification (message à gauche, les quatre champs à droite), création manuelle, notes
   datées qui remettent le silence à zéro, compteurs *Open / People expected / To chase*.
   Une fiche non qualifiée affiche son message et une pastille « to qualify » au lieu de
   colonnes vides. Vérifié au navigateur bout-en-bout sur TEST.
2. ✅ **Le tableau qui se lit en balayant** (2026-08-14) — pleine largeur, la qualification
   passe en surimpression (c'est un geste qui demande de la concentration). Groupes par mois
   d'arrivée, **passés repliés**, en-tête portant ses totaux **même fermé**, groupe « No dates
   yet » toujours en tête et jamais replié. Frise d'arrivée commune à toutes les lignes,
   **construite sur les données et non sur la table `seasons`** : une arrivée hors saison
   configurée tomberait d'une frise calée sur la saison, et c'est justement celui qui demande
   pour décembre prochain qui ne doit pas disparaître (plafonnée à 14 cases). Recherche unique
   (noms, message, notes, contacts) **insensible aux accents** — « fevrier » trouve « février ».
   Pastilles *To chase / New / No dates* et **filtre par couleur de statut**. Vérifié au
   navigateur avec 9 fiches. **262 tests.**
3. ✅ **Formulaire léger + iframe + emails** (2026-08-14) — page publique servie par un lien
   `enquiry_form`, quatre champs, honeypot + délai de 3 s hérités du formulaire de résa.
   **Langue** : `?lang=` passé par le site (lui seul sait quelle page il sert), repli sur le
   navigateur, plus trois drapeaux pour le visiteur que les deux premiers ont mal deviné.
   **Iframe** : hauteur transmise en continu (sinon barre de défilement interne, le détail qui
   trahit) et événement de succès (sinon les stats du site ne voient aucune conversion).
   **Emails** : nouvelle fonction `notify-enquiry` — séparée de `notify-submission` exprès, dont
   les textes sont ceux de gui et qui n'a pas à être redéployée pour ça. Trigger pg_net
   déclenché **seulement** sur `channel='form'`.
   ⬜ **Reste à gui** : déployer la fonction, passer la migration `c` (2 valeurs à remplacer),
   créer le lien dans Options → Shared Links, et transmettre `ENQUIRY_FORM_EMBED.md` au projet
   site web. **268 tests.**
4. 🔶 **Rattachement — la moitié « liens » est faite** (2026-08-14), la fusion d'onglet non.
   - **Par construction** : bouton « Create a personalised link » sur la fiche → crée un lien
     `booking_form` portant `params.enquiry_id`. Le formulaire complet embarque cet identifiant
     dans son `payload`, et à la création de la réservation la demande passe **won** avec
     `booking_id`, `client_id`, `form_submission_id`. **Aucune migration** : l'existence du lien
     est la trace, une colonne de plus aurait été une deuxième vérité à tenir à jour.
   - **Par rapprochement** : une soumission arrivée sans lien déclenche « Is this someone you
     were already talking to ? » — email exact d'abord, nom approchant ensuite, **jamais de
     fusion automatique**. Rattacher ne passe **pas** en `won` : aucune réservation n'existe
     encore, et « won » doit continuer à vouloir dire « ils viennent ».
   - Vérifié au navigateur bout-en-bout sur TEST : lien → formulaire complet rempli → payload
     porteur du bon `enquiry_id` → réservation #12 créée → demande fermée ; puis le cas orphelin
     (même email → suggestion → rattachement sans changement de statut). **274 tests.**
   - ✅ **Le lien est enfin lu, dans les deux sens** (2026-09-13). Le défaut trouvé avec gui :
     `form_submission_id` n'est écrit qu'à **la création de la réservation**, donc entre
     « elle a rempli le formulaire » et « gui clique Create booking », la demande n'en savait
     rien. La colonne Silence comptait depuis le premier message et désignait **le dossier le
     plus avancé de la saison comme le plus muet** — la #031, formulaire reçu le 11/09, affichée
     « 11 j de silence » le 12. Le lien était pourtant là depuis le début, dans
     `payload.enquiry_id` ; **aucun des deux écrans ne l'affichait**.
     · `submissionsByEnquiry` + `lastSignOfEnquiry` (`utils/enquiries.ts`) : l'index partagé.
     Les soumissions **rejetées** sont exclues — gui a regardé et dit non, c'est une réponse,
     pas une nouvelle en attente. La plus récente gagne si quelqu'un envoie deux fois.
     · Le silence part du **plus récent des deux signes**, et de la **même façon partout** :
     liste Requests, filtre « To chase », compteur d'en-tête, pending actions de la Home et
     « Waiting on you ». Une seule règle, sinon deux écrans se contredisent.
     · Un formulaire qui traîne une semaine ne dit plus « aucune nouvelle » mais **« formulaire
     reçu il y a N jours, pas encore transformé en réservation »** : le geste attendu n'est pas
     de répondre, c'est de faire la résa — le dire faux aurait été pire que se taire.
     · Panneau Submissions : bandeau **« Came from the enquiry of X »**. `linkedEnquiry` était
     calculé depuis toujours (`SubmissionsPage.tsx`) et n'avait **jamais** été rendu.
     · La Home lit désormais les **lignes** `form_submissions` au lieu d'un `head` count : la
     même requête répond aux deux questions (combien en attente, et de qui).
   ⬜ **Reste** : replier l'onglet Submissions dans Enquiries — laissé exprès tant que gui n'a
   pas eu les écrans en main, la file de soumissions marche et n'a pas à être cassée d'avance.
   ⬜ **Reste aussi** (option C écartée ce jour, à faire si le symptôme revient) : poser
   `form_submission_id` sur la demande **dès l'arrivée** du formulaire, par trigger. Ça
   supprimerait l'index côté client — mais c'est une migration TEST + PROD, et le correctif de
   lecture suffisait pour ce que gui avait sous les yeux.
2. Le tableau (frise, silence, couleurs, groupes, recherche).
3. Le formulaire léger hébergé + iframe + contrat avec le projet site web.
4. Rattachement : lien personnalisé, puis rapprochement à l'arrivée.
5. Webhook Zapier → HubSpot (+ Mailchimp si la case existe).
6. ✅ **Statistiques d'origine — livrées le 2026-09-03.** Requests → Archive → « Where they came
   from » : taux de transformation (sur les demandes **tranchées** seulement) et, par source,
   **demandes reçues ET clients venus** — les deux, jamais une seule. Sélecteur de saison.
   L'origine d'une résa se résout en 4 temps (`bookings.source_id`, la demande, le formulaire,
   le vieux texte) : aucun historique réécrit. L'écran a immédiatement montré que **5 clients
   sur 8 étaient sans origine**, faute d'être posée dans le wizard — corrigé.
   ✅ **Clôture de saison — livrée le 2026-09-03** (`utils/seasonClose.ts`, 8 tests) : un bandeau
   sur la liste de travail propose de clôturer les demandes **sans avenir**, avec deux motifs
   distincts — le mois d'arrivée est passé (le silence n'y change rien : même une conversation
   récente est finie si le mois est passé), ou pas de dates **et** 60 jours de silence. Quelqu'un
   qui annonce « décembre prochain » puis se tait n'est pas mort, il est en avance : jamais
   proposé. **Les noms et les motifs s'affichent AVANT le bouton** — « gui décide, pas un
   compteur » — et le mois est écrit en clair (« Jan 2026 »), donc un mois mal saisi saute aux
   yeux au lieu d'être clôturé en silence. Rien n'est supprimé : statut `lost` + `lost_reason`,
   réouvrable une par une depuis l'archive.

## Restes à trancher

Rien de bloquant à ce stade. Les deux questions ouvertes (sort d'une demande gagnée,
traitement de l'origine) ont été tranchées le 2026-08-14 et sont intégrées ci-dessus.

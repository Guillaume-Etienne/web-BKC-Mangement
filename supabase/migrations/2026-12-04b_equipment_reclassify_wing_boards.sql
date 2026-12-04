/* ============================================================================
   Migration : reclasser le matériel wing  (2/2 — après 2026-12-04)
   Date : 2026-12-04

   TEST puis PROD dans la foulée. Données seulement, aucune structure.

   La catégorie 'wing' mélangeait ailes, planche et paddles : les listes
   « aile » et « planche » des formulaires proposaient tout. Après :
     - 'wing'      = les ailes seulement (emplacement kite_id d'un cours) ;
     - 'foilboard' = la planche de wing chinoise (130 L) ;
     - 'paddle'    = Paddle 1, Paddle 2 (planche de wing, cours ou location).
   Vérifié avant (PROD 04/12) : dans les cours, les ailes ne sont QUE dans
   kite_id, la planche chinoise et les paddles QUE dans board_id → l'historique
   reste juste avec la nouvelle règle d'emplacement (EquipmentPage.slotsFor).
   Mêmes id sur les deux bases (TEST = copie de PROD) ; par id, jamais par nom.
   ============================================================================ */

UPDATE equipment SET category = 'foilboard'
 WHERE id = 'b362c465-0c6d-455d-8407-8dbda81de41d' AND category = 'wing';   -- Wing Foilboard Chinese

UPDATE equipment SET category = 'paddle'
 WHERE id IN ('d8088095-9e2e-45d2-a096-553e9c280b51',                        -- Paddle 1
              '0cc7dca1-c60c-412a-8a1b-e7d975efeefb')                        -- Paddle 2
   AND category = 'wing';

/* ── VÉRIFICATION ─────────────────────────────────────────────────────────────
   SELECT name, category FROM equipment WHERE category IN ('wing','foilboard','paddle') ORDER BY category, name;
   → wing : les 2 ailes 5 m seulement ; foilboard : + Wing Foilboard Chinese ; paddle : Paddle 1, Paddle 2
   ──────────────────────────────────────────────────────────────────────────── */

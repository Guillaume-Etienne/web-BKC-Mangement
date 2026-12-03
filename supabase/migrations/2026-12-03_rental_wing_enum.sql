/* ============================================================================
   Migration : location wing — valeurs d'enum  (1/2 — AVANT 2026-12-03b)
   Date : 2026-12-03

   TEST puis PROD dans la foulée. Fichier séparé : une valeur d'enum ajoutée
   n'est pas utilisable dans la même transaction (55P04).

   Décision gui (2026-12-03) : la location wing (aile + planche) devient un
   type à part, tarifé « comme le kite ». 1er cas : #053, saisie en « Other ».
   ============================================================================ */

ALTER TYPE billable_type ADD VALUE IF NOT EXISTS 'rental_wing';
ALTER TYPE billable_type ADD VALUE IF NOT EXISTS 'rental_wing_day';

/* ── VÉRIFICATION ─────────────────────────────────────────────────────────────
   SELECT enum_range(NULL::billable_type);  → se termine par …,rental_wing,rental_wing_day
   ──────────────────────────────────────────────────────────────────────────── */

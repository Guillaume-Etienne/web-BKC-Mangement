/* ============================================================================
   Migration : catégorie de matériel « paddle »  (1/2 — AVANT 2026-12-04b)
   Date : 2026-12-04

   TEST puis PROD dans la foulée. Fichier séparé : une valeur d'enum ajoutée
   n'est pas utilisable dans la même transaction (55P04).

   Décision gui (2026-12-04) : les paddles servent de planche pour la wing
   (cours et location). La catégorie 'wing' ne garde que les ailes.
   ============================================================================ */

ALTER TYPE equipment_category ADD VALUE IF NOT EXISTS 'paddle';

/* ── VÉRIFICATION ─────────────────────────────────────────────────────────────
   SELECT enum_range(NULL::equipment_category);  → {kite,board,surfboard,foilboard,bar,wing,paddle}
   ──────────────────────────────────────────────────────────────────────────── */

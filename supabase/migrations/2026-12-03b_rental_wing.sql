/* ============================================================================
   Migration : location wing  (2/2 — après 2026-12-03_rental_wing_enum.sql)
   Date : 2026-12-03

   TEST puis PROD dans la foulée.

   1. equipment_rentals.rental_type accepte 'wing' (aile dans equipment_id,
      planche dans board_equipment_id — comme un Full).
   2. Le CHECK price_items_billable_category_chk range rental_wing[_day] en 'rental'.
   3. 2 tarifs, « comme le kite » (gui 2026-12-03) : 45 €/½ j, 60 €/jour.
      Éditables dans Options → Pricing. Rien de rattrapé : les locations wing
      déjà saisies en « Other » le restent (#053 : 40 €, prix promis à la cliente).
   Aucun GRANT : rental_type est déjà lisible par anon (2026-10-18c).
   ============================================================================ */

ALTER TABLE equipment_rentals DROP CONSTRAINT IF EXISTS equipment_rentals_rental_type_chk;
ALTER TABLE equipment_rentals ADD CONSTRAINT equipment_rentals_rental_type_chk
  CHECK (rental_type IS NULL OR rental_type IN ('kite', 'board', 'full', 'surfboard', 'foilboard', 'wing', 'free'));

ALTER TABLE price_items DROP CONSTRAINT IF EXISTS price_items_billable_category_chk;
ALTER TABLE price_items ADD CONSTRAINT price_items_billable_category_chk CHECK (
  billable_type IS NULL OR category = (CASE
    WHEN billable_type IN ('lesson_private', 'lesson_group', 'lesson_supervision',
                           'lesson_wing_private', 'lesson_wing_group',
                           'lesson_wing_discovery_private', 'lesson_wing_discovery_group') THEN 'lesson'
    WHEN billable_type IN ('rental_kite', 'rental_board', 'rental_full',
                           'rental_surfboard', 'rental_foilboard', 'rental_wing',
                           'rental_kite_day', 'rental_board_day', 'rental_full_day',
                           'rental_surfboard_day', 'rental_foilboard_day', 'rental_wing_day') THEN 'rental'
    WHEN billable_type = 'center_access'                                                   THEN 'center_access'
    WHEN billable_type = 'meal'                                                            THEN 'meal'
  END)::price_category
);

INSERT INTO price_items (category, name, description, price, unit, billable_type)
SELECT 'rental', v.name, v.descr, v.price, v.unit, v.bt::billable_type
FROM (VALUES
  ('Wing — half day', 'Wing rental (wing + board, half day)', 45.00, '€/session', 'rental_wing'),
  ('Wing — full day', 'Wing rental (wing + board, full day)', 60.00, '€/day',     'rental_wing_day')
) AS v(name, descr, price, unit, bt)
WHERE NOT EXISTS (
  SELECT 1 FROM price_items p WHERE p.billable_type = v.bt::billable_type
);

/* ── VÉRIFICATION ─────────────────────────────────────────────────────────────
   SELECT billable_type, price FROM price_items WHERE billable_type::text LIKE 'rental_wing%';
   → 2 lignes : rental_wing 45, rental_wing_day 60
   SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'equipment_rentals_rental_type_chk';
   → contient 'wing'
   ──────────────────────────────────────────────────────────────────────────── */

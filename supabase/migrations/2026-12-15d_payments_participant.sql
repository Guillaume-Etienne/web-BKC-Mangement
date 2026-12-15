-- 2026-12-15d — A discount can be "for" one traveller (gui, 15/12).
--
-- Why: a discount sat on the whole booking, so the per-guest breakdown could not
-- show "Magdalena −120 / Nicole −120" (they each pay less). `participant_id`
-- names the traveller it is for; NULL = the whole booking, exactly as before.
-- Only meaningful when is_discount; ignored on a real payment.
--
-- Purely additive and nullable: the previous app bundle is unaffected. ON DELETE
-- SET NULL: if a traveller is removed from the booking, the discount goes back to
-- the booking level (the total owed never changes).
--
-- No GRANT to touch: `payments` has no column-level GRANT for the token client
-- (see security-rls.md) — the share page lists the columns it reads explicitly.

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS participant_id uuid REFERENCES booking_participants(id) ON DELETE SET NULL;

COMMENT ON COLUMN payments.participant_id IS
  'Discount only: the traveller it is for (shown in the per-guest breakdown). NULL = the whole booking.';

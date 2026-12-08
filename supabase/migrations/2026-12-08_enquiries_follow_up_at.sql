-- 2026-12-08 — Date de relance sur les demandes (gui, 2026-12-08).
--
-- Les prospects qui reportent (« saison prochaine », « relancez-moi en janvier ») finissaient en
-- `lost` ou en `waiting` sans date, mélangés aux vraies pertes. follow_up_at = le jour où les
-- relancer, posé quel que soit le statut (lost compris) ; le statut n'est PAS modifié.
-- Règle côté app (ENQUIRIES.md) : date future = silence en pause ; échue ou à ≤ 7 j = To chase.
--
-- Pas d'index : quelques dizaines de lignes.
-- anon : rien à faire. Ses droits sur enquiries sont des GRANT INSERT par colonne
-- (2026-08-14b) : la nouvelle colonne ne lui est ni lisible ni inscriptible.
-- authenticated : GRANT de table + policy admin_all → la colonne suit.
-- TEST puis PROD. Rien n'est supprimé. Idempotent.

ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS follow_up_at date NULL;

COMMENT ON COLUMN enquiries.follow_up_at IS
  'Jour où relancer ce prospect (tous statuts, lost compris). NULL = règle du silence habituelle.';

-- VÉRIFICATION
-- SELECT column_name, data_type, is_nullable FROM information_schema.columns
--  WHERE table_name = 'enquiries' AND column_name = 'follow_up_at';      → date, YES
-- SELECT grantee, privilege_type FROM information_schema.column_privileges
--  WHERE table_name = 'enquiries' AND column_name = 'follow_up_at' AND grantee = 'anon';  → 0 ligne
-- curl anon GET /rest/v1/enquiries?select=follow_up_at → 401 / 42501 (permission denied)

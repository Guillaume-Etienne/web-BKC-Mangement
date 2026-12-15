-- 2026-12-15c — to_check_confirmations : « confirmé, avec une note » dans Compta → À vérifier
--
-- POURQUOI (gui, 15/12) : « la possibilité de checker "confirmé" avec notes
-- possible ? Et dé-vérifier bien sûr, dans tous les cas ». Une ligne de l'onglet
-- peut être normale (un client qui paiera demain, un prix à 0 voulu) : on la
-- confirme, avec une note facultative, et elle sort du compteur. « Undo » la
-- remet. Vérifier un paiement passe aussi par ici, pour garder sa note.
--
-- UNE LIGNE = UNE CONFIRMATION, repérée par `key` = « <liste>:<uuid> » :
--   verify:<payment_id>            paiement vérifié depuis l'onglet (payments.is_verified = true)
--   review:<payment_id>            ancien paiement revu (payments.needs_review = false)
--   left_owing:<booking_id>        parti sans tout payer — confirmé à ce montant
--   soon_no_payment:<booking_id>   ici bientôt, rien payé — confirmé à ce montant
--   agency_uninvoiced:<booking_id> pas encore facturé à l'agence
--   agency_unpaid:<invoice_id>     facture agence non payée
--   no_price:<booking_id>          prestation sans prix
-- `fingerprint` = ce qui a été confirmé (le montant dû, la liste sans prix…) :
-- si ça change, la ligne REVIENT dans « à voir » (la note reste affichée).
-- Rien n'est supprimé en cascade : une confirmation dont la résa/le paiement a
-- disparu est simplement ignorée par l'écran.
--
-- SÉCURITÉ : admin seulement (RLS authenticated), aucun accès anon.

CREATE TABLE IF NOT EXISTS public.to_check_confirmations (
  key          text PRIMARY KEY
               CHECK (key ~ '^(verify|review|left_owing|soon_no_payment|agency_uninvoiced|agency_unpaid|no_price):[0-9a-f-]{36}$'),
  fingerprint  text,
  note         text,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  confirmed_by uuid DEFAULT auth.uid()
);

COMMENT ON TABLE public.to_check_confirmations IS
  'Accounting -> To check: a line confirmed by hand, with an optional note. See 2026-12-15c.';

ALTER TABLE public.to_check_confirmations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin_all" ON public.to_check_confirmations;
CREATE POLICY "admin_all" ON public.to_check_confirmations FOR ALL TO authenticated USING (true) WITH CHECK (true);
REVOKE ALL ON public.to_check_confirmations FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.to_check_confirmations TO authenticated;

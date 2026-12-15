-- 2026-12-15b — payments.needs_review : les anciens paiements « vérifiés d'office »
--
-- POURQUOI
-- Jusqu'au 15/12/2026, trois chemins marquaient un paiement vérifié tout seul :
-- le walk-in (Daily / planning), le paiement d'un onglet walk-in (fiche client)
-- et le formulaire de paiement (case « vérifié » cochée par défaut). gui : « pas
-- d'office, c'est important ». Le code crée désormais ces paiements NON vérifiés.
-- Pour les anciens, rien en base ne dit qui les a vraiment vérifiés : on les
-- signale une fois, dans Compta → À vérifier → « Old payments to look at once »,
-- avec un bouton OK qui remet le drapeau à false.
--
-- QUI EST SIGNALÉ
-- Tout paiement vérifié, hors réductions (pas de l'argent reçu), SAUF ceux créés
-- « Auto-created from booking — to verify » : ceux-là naissaient non vérifiés et
-- quelqu'un a cliqué « Verify ». Au 15/12/2026 en PROD : 67 paiements (~22 700 €).
--
-- RIEN D'AUTRE ne met ce drapeau à true : un nouveau paiement naît non vérifié.
--
-- IDEMPOTENT : la colonne et le marquage ne se font qu'une fois. Rejouer le
-- fichier ne re-signale PAS les paiements déjà passés à OK.
--
-- SÉCURITÉ : `payments` est lisible par les porteurs d'un lien client / walk-in
-- (pas de GRANT par colonne, voir security-rls.md) : ce booléen l'est aussi.
-- Aucune page partagée ne le lit ; il ne dit rien de plus que « à revoir ».

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'payments' and column_name = 'needs_review'
  ) then
    alter table public.payments add column needs_review boolean not null default false;

    update public.payments
       set needs_review = true
     where is_verified
       and not is_discount
       and coalesce(notes, '') not ilike 'Auto-created from booking%';
  end if;
end $$;

comment on column public.payments.needs_review is
  'Old payment marked verified automatically (before 2026-12-15): to look at once in Accounting -> To check. Set only by 2026-12-15b, cleared by OK.';

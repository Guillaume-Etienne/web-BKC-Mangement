-- 2026-12-25 — Prospects sur le planning : dates exactes + chambres pressenties sur les demandes.
--
-- POURQUOI (gui, 25/12) : voir dans Planning → Hébergement où iraient les prospects en cours de
-- négociation, et combien de chambres il resterait s'ils venaient tous.
--
-- Tout reste sur `enquiries` : rien dans bookings / booking_rooms, donc rien en compta, sur les
-- pages partagées ou au Palmeiras. Un placement ne bloque aucune chambre.
--   arrival_date / departure_date : jours réels. arrival_month reste (tri, frise) ; l'app l'aligne.
--   dates_approx       : dates approximatives → la barre peut glisser dans le temps.
--   rooms_needed       : NULL = déduit du nombre de personnes (2 par chambre).
--   planned_rooms      : chambres pressenties. Pas de FK (tableau) : un id disparu est ignoré.
--   is_serious         : marqué à la main, sert au filtre.
--   count_in_forecast  : NULL = règle de l'app (tous sauf les gros groupes).
--
-- anon : rien à faire. Ses droits sur enquiries sont des GRANT INSERT par colonne : les
-- nouvelles colonnes ne lui sont ni lisibles ni inscriptibles. authenticated : GRANT de table.
-- Additif, idempotent. TEST puis PROD.

ALTER TABLE public.enquiries
  ADD COLUMN IF NOT EXISTS arrival_date      date NULL,
  ADD COLUMN IF NOT EXISTS departure_date    date NULL,
  ADD COLUMN IF NOT EXISTS dates_approx      boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rooms_needed      integer NULL,
  ADD COLUMN IF NOT EXISTS planned_rooms     uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS is_serious        boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS count_in_forecast boolean NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'enquiries_dates_order') THEN
    ALTER TABLE public.enquiries ADD CONSTRAINT enquiries_dates_order
      CHECK (arrival_date IS NULL OR departure_date IS NULL OR departure_date > arrival_date);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'enquiries_rooms_needed_positive') THEN
    ALTER TABLE public.enquiries ADD CONSTRAINT enquiries_rooms_needed_positive
      CHECK (rooms_needed IS NULL OR rooms_needed > 0);
  END IF;
END $$;

COMMENT ON COLUMN public.enquiries.planned_rooms IS
  'Rooms gui has in mind for this prospect (Planning, Prospects switch). Blocks nothing.';

-- VÉRIFICATION
-- SELECT column_name FROM information_schema.columns WHERE table_name = 'enquiries' AND column_name IN
--  ('arrival_date','departure_date','dates_approx','rooms_needed','planned_rooms','is_serious','count_in_forecast'); → 7
-- SELECT column_name FROM information_schema.column_privileges WHERE table_name = 'enquiries'
--  AND grantee = 'anon' AND column_name IN ('arrival_date','planned_rooms');  → 0 ligne
-- curl anon GET /rest/v1/enquiries?select=arrival_date → 401 / 42501

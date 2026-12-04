-- 2026-12-04d — Accueil : UNE ligne « 🌴 Palmeiras : compte ouvert depuis n jours » (gui, 2026-12-04,
-- option B1 : « pas besoin de détails sur la page d'accueil, elle est déjà trop chargée »).
--
-- palmeiras_open_since() : la date de la plus vieille ligne du compte Palmeiras qui n'est réglée par
-- aucun règlement — une seule requête pour l'accueil au lieu de charger tout le compte.
-- Même règle que openSummary() (client/src/utils/palmeirasStatement.ts), simplifiée :
--   séjour bungalow commencé (check_in <= aujourd'hui), non annulé, sans item stay:<booking>:<room> ;
--   loyer dont la période a commencé (le 15), sans item rent:<mois> ni ancien paiement rent_month ;
--   paiement CB sur leur terminal sans item card:<id> ; ligne libre sans item entry:<id>.
--   Les ajustements de commission (écart de change du mois) ne sont pas comptés ici.
-- SECURITY INVOKER : les tables restent sous leur RLS admin ; anon n'a pas EXECUTE.
-- TEST puis PROD. Rien n'est supprimé.

BEGIN;

CREATE OR REPLACE FUNCTION palmeiras_open_since()
RETURNS date
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH items AS (SELECT line_ref FROM palmeiras_settlement_items),
  open_dates AS (
    SELECT b.check_in AS d
      FROM booking_rooms br
      JOIN rooms r          ON r.id = br.room_id
      JOIN accommodations a ON a.id = r.accommodation_id AND a.type = 'bungalow'
      JOIN bookings b       ON b.id = br.booking_id AND b.status <> 'cancelled'
     WHERE b.check_in <= current_date
       AND NOT EXISTS (SELECT 1 FROM items i WHERE i.line_ref = 'stay:' || br.booking_id || ':' || br.room_id)
    UNION ALL
    SELECT (x.month || '-15')::date
      FROM palmeiras_rents x
     WHERE (x.month || '-15')::date <= current_date
       AND NOT EXISTS (SELECT 1 FROM items i WHERE i.line_ref = 'rent:' || x.month)
       AND NOT EXISTS (SELECT 1 FROM palmeiras_settlements s WHERE s.rent_month = x.month AND s.direction = 'us_to_palmeiras')
    UNION ALL
    SELECT p.date
      FROM payments p
     WHERE p.method = 'card_palmeiras' AND NOT p.is_discount
       AND NOT EXISTS (SELECT 1 FROM items i WHERE i.line_ref = 'card:' || p.id)
    UNION ALL
    SELECT coalesce(e.date, (e.month || '-01')::date)
      FROM palmeiras_entries e
     WHERE NOT EXISTS (SELECT 1 FROM items i WHERE i.line_ref = 'entry:' || e.id)
  )
  SELECT min(d) FROM open_dates;
$$;
REVOKE EXECUTE ON FUNCTION palmeiras_open_since() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION palmeiras_open_since() TO authenticated;

COMMIT;

-- VÉRIFICATION
-- curl anon rpc/palmeiras_open_since → 401 / 42501 (permission denied)
-- admin : SELECT palmeiras_open_since(); → même date que « Open since » de l'onglet Palmeiras

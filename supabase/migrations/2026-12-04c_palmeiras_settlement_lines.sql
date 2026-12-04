-- 2026-12-04c — « X réglé le Y » : un règlement avec le Palmeiras dit QUELLES lignes il solde
-- (gui, 2026-12-04 : « on ne peut pas définir : X réglé le Y ? »). Le Palmeiras fait traîner les
-- comptes ; chaque séjour, loyer, paiement CB, ligne libre ou ajustement doit pouvoir dire
-- « ✓ réglé le … » sur tous les écrans et exports, des deux côtés.
--
-- 1. palmeiras_settlement_items : une ligne par élément soldé par un règlement.
--    line_ref = identifiant STABLE de la ligne du relevé :
--      stay:<booking_id>:<room_id>   rent:<YYYY-MM>   card:<payment_id>
--      entry:<palmeiras_entries.id>  adj:<YYYY-MM>  (commission réelle du mois)
--    UNIQUE(line_ref) : une ligne n'est réglée qu'une fois. Supprimer le règlement (CASCADE) ou
--    la ligne d'item = la ligne redevient ouverte. Admin seulement (comme palmeiras_settlements).
-- 2. palmeiras_statement() : rend `settled_on` (date du règlement) sur chaque séjour, loyer,
--    ajustement, ligne libre et paiement CB, et `lines` (nombre de lignes soldées) sur chaque
--    règlement. JAMAIS les line_ref (identifiants internes) ni notre prix de vente.
--    Sinon identique à 2026-11-08 (md5 TEST = PROD = aed99bef… vérifié le 2026-12-04 avant).
-- 3. palmeiras_settlements.amount >= 0 (au lieu de > 0) : un règlement à 0 = compensation (les lignes
--    cochées s'annulent entre elles). amount_mzn reste > 0 ou NULL.
--
-- Additif : l'ancien bundle ignore les nouvelles clés. ⚠️ À passer AVANT de pousser le code
-- (l'onglet Palmeiras lit palmeiras_settlement_items). TEST puis PROD.

BEGIN;

CREATE TABLE IF NOT EXISTS palmeiras_settlement_items (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id UUID NOT NULL REFERENCES palmeiras_settlements(id) ON DELETE CASCADE,
  line_ref      TEXT NOT NULL CHECK (line_ref ~ '^(stay:[0-9a-f-]{36}:[0-9a-f-]{36}|rent:[0-9]{4}-[0-9]{2}|adj:[0-9]{4}-[0-9]{2}|card:[0-9a-f-]{36}|entry:[0-9a-f-]{36})$'),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (line_ref)
);
CREATE INDEX IF NOT EXISTS palmeiras_settlement_items_settlement_idx ON palmeiras_settlement_items (settlement_id);

ALTER TABLE palmeiras_settlement_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin_all" ON palmeiras_settlement_items;
CREATE POLICY "admin_all" ON palmeiras_settlement_items
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
REVOKE ALL ON palmeiras_settlement_items FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON palmeiras_settlement_items TO authenticated;

ALTER TABLE palmeiras_settlements DROP CONSTRAINT IF EXISTS palmeiras_settlements_amount_check;
ALTER TABLE palmeiras_settlements ADD CONSTRAINT palmeiras_settlements_amount_check CHECK (amount >= 0);

CREATE OR REPLACE FUNCTION palmeiras_statement()
RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH settled AS (
    SELECT i.line_ref, s.date AS settled_on
      FROM palmeiras_settlement_items i
      JOIN palmeiras_settlements s ON s.id = i.settlement_id
  )
  SELECT CASE WHEN (share_ctx()).type = 'palmeiras' THEN json_build_object(
    'eur_mzn_rate', (SELECT eur_mzn_rate FROM taxi_pricing_defaults LIMIT 1),
    'eur_mzn_rates', COALESCE((
      SELECT json_agg(json_build_object('valid_from', valid_from, 'rate', rate) ORDER BY valid_from)
        FROM eur_mzn_rates
    ), '[]'::json),
    'bungalows', COALESCE((SELECT json_agg(name ORDER BY name) FROM accommodations WHERE type = 'bungalow'), '[]'::json),
    'stays', COALESCE((
      SELECT json_agg(json_build_object(
               'booking_number', b.booking_number,
               'guest',          trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')),
               'provisional',    b.status = 'provisional',
               'bungalow',       a.name,
               'check_in',       b.check_in,
               'check_out',      b.check_out,
               'paid_direct',    coalesce(p.paid_to_owner, false),
               'price_per_night', CASE WHEN coalesce(p.paid_to_owner, false) THEN coalesce(p.price_per_night, 0) END,
               'cost_per_night',  CASE WHEN NOT coalesce(p.paid_to_owner, false) THEN coalesce(a.cost_per_night, 0) END,
               'palmeiras_price_mzn', a.palmeiras_price_mzn,
               'settled_on',     st.settled_on
             ) ORDER BY b.check_in)
        FROM booking_rooms br
        JOIN rooms r          ON r.id = br.room_id
        JOIN accommodations a ON a.id = r.accommodation_id AND a.type = 'bungalow'
        JOIN bookings b       ON b.id = br.booking_id AND b.status <> 'cancelled'
        LEFT JOIN clients c   ON c.id = b.client_id
        LEFT JOIN booking_room_prices p ON p.booking_id = br.booking_id AND p.room_id = br.room_id
        LEFT JOIN settled st  ON st.line_ref = 'stay:' || br.booking_id || ':' || br.room_id
    ), '[]'::json),
    'rents', COALESCE((
      SELECT json_agg(json_build_object('month', x.month, 'amount', x.amount, 'amount_mzn', x.amount_mzn,
                                        'settled_on', st.settled_on) ORDER BY x.month)
        FROM palmeiras_rents x
        LEFT JOIN settled st ON st.line_ref = 'rent:' || x.month
    ), '[]'::json),
    'adjustments', COALESCE((
      SELECT json_agg(json_build_object('month', x.month, 'gross_amount', x.gross_amount,
                                        'percent', x.percent, 'net_amount', x.net_amount,
                                        'gross_amount_mzn', x.gross_amount_mzn, 'net_amount_mzn', x.net_amount_mzn,
                                        'settled_on', st.settled_on) ORDER BY x.month)
        FROM palmeiras_reversals x
        LEFT JOIN settled st ON st.line_ref = 'adj:' || x.month
    ), '[]'::json),
    'entries', COALESCE((
      SELECT json_agg(json_build_object('month', x.month, 'date', x.date, 'type', x.type, 'description', x.description,
                                        'amount', x.amount, 'amount_mzn', x.amount_mzn,
                                        'settled_on', st.settled_on) ORDER BY coalesce(x.date, (x.month || '-01')::date))
        FROM palmeiras_entries x
        LEFT JOIN settled st ON st.line_ref = 'entry:' || x.id
    ), '[]'::json),
    'card_payments', COALESCE((
      SELECT json_agg(json_build_object(
               'booking_number', b.booking_number,
               'guest',          trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')),
               'date',           x.date,
               'amount',         x.amount,
               'amount_mzn',     x.amount_mzn,
               'settled_on',     st.settled_on
             ) ORDER BY x.date)
        FROM payments x
        LEFT JOIN bookings b ON b.id = x.booking_id
        LEFT JOIN clients c  ON c.id = b.client_id
        LEFT JOIN settled st ON st.line_ref = 'card:' || x.id
       WHERE x.method = 'card_palmeiras' AND NOT x.is_discount
    ), '[]'::json),
    'settlements', COALESCE((
      SELECT json_agg(json_build_object('date', s.date, 'direction', s.direction,
                                        'amount', s.amount, 'amount_mzn', s.amount_mzn,
                                        'method', s.method, 'rent_month', s.rent_month,
                                        'lines', (SELECT count(*) FROM palmeiras_settlement_items i WHERE i.settlement_id = s.id)
                                       ) ORDER BY s.date)
        FROM palmeiras_settlements s
    ), '[]'::json)
  ) END;
$$;
REVOKE EXECUTE ON FUNCTION palmeiras_statement() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION palmeiras_statement() TO anon, authenticated;

COMMIT;

-- VÉRIFICATION
-- curl anon palmeiras_settlement_items?select=*  → 401 / 42501
-- curl anon rpc/palmeiras_statement sans token   → null
-- avec token palmeiras → stays[].settled_on présent (null tant que rien n'est réglé), settlements[].lines

-- 2026-12-15 — Regroupements « simplifiés pour le Palmeiras »
--
-- Pourquoi (gui, 2026-12-15) : un cas réel trop compliqué pour eux. Magdalena (#92/#100) a payé
-- 4 nuits de B1 au Palmeiras et n'en a utilisé qu'une ; les 3 autres ont servi au B4 de
-- Baptiste (#90), qui nous paie tout. Le relevé montrait 3 lignes qui se compensent (#100
-- commission 600, ligne libre +12 000, #90 −17 000 → on leur doit 4 400). gui : « pour nous à
-- garder comme ça », mais eux (et notre onglet Simplified) doivent lire 2 lignes simples.
--
-- Mécanisme RÉUTILISABLE, saisi par Claude en SQL (pas de formulaire, décision gui) :
--   palmeiras_line_groups       un regroupement + une note interne (pourquoi), jamais envoyée
--   palmeiras_line_group_refs   les VRAIES lignes qu'il remplace (même line_ref que les
--                               règlements : stay:<booking>:<room> · entry:<id> · card:<payment>)
--                               UNIQUE : une ligne n'est regroupée qu'une fois. Pas de rent:/adj: :
--                               la frise et la commission réelle du mois en dépendent.
--   palmeiras_line_group_lines  les lignes de remplacement (date, texte, côté, montant MZN, Won)
--
-- Règle : la somme des lignes de remplacement = la somme des lignes remplacées (même solde).
-- Rien ne l'impose en base ; l'onglet admin affiche un bandeau rouge dès qu'elles diffèrent
-- (ex. une résa modifiée après coup) — à corriger en SQL.
--
-- palmeiras_statement() (sinon identique à 2026-12-04c) :
--   · stays[].grouped = true pour un séjour regroupé : pas de ligne à lui, barre de la frise SANS
--     montant (l'occupation reste vraie) ; sa commission compte toujours dans l'ajustement du mois ;
--   · lignes libres et paiements CB regroupés : NON envoyés ;
--   · group_lines[] : les lignes de remplacement, avec settled_on = date du dernier règlement
--     quand TOUTES les lignes remplacées sont réglées (sinon null). Jamais la note ni les refs.
--
-- Additif : l'ancien bundle ignore `grouped` / `group_lines` (il afficherait alors les séjours
-- regroupés comme avant, sans les lignes libres/CB regroupées). ⚠️ Passer AVANT de pousser le code
-- (l'onglet Palmeiras lit ces tables). TEST puis PROD.

BEGIN;

CREATE TABLE IF NOT EXISTS palmeiras_line_groups (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  note       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS palmeiras_line_group_refs (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES palmeiras_line_groups(id) ON DELETE CASCADE,
  line_ref TEXT NOT NULL CHECK (line_ref ~ '^(stay:[0-9a-f-]{36}:[0-9a-f-]{36}|card:[0-9a-f-]{36}|entry:[0-9a-f-]{36})$'),
  UNIQUE (line_ref)
);
CREATE INDEX IF NOT EXISTS palmeiras_line_group_refs_group_idx ON palmeiras_line_group_refs (group_id);

CREATE TABLE IF NOT EXISTS palmeiras_line_group_lines (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id   UUID NOT NULL REFERENCES palmeiras_line_groups(id) ON DELETE CASCADE,
  position   INT  NOT NULL DEFAULT 0,
  date       DATE NOT NULL,
  side       TEXT NOT NULL CHECK (side IN ('to_bkc', 'to_palmeiras')),   -- colonne « Owed to … »
  look       TEXT NOT NULL CHECK (look IN ('stay_direct', 'stay_ours', 'entry')),  -- badge affiché
  title      TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '',
  amount_mzn NUMERIC(12,2) NOT NULL CHECK (amount_mzn > 0),
  amount     NUMERIC(10,2) NOT NULL CHECK (amount > 0),   -- € équivalent (au taux du jour de saisie)
  won_mzn    NUMERIC(12,2) CHECK (won_mzn > 0)            -- colonne « Won », null = –
);
CREATE INDEX IF NOT EXISTS palmeiras_line_group_lines_group_idx ON palmeiras_line_group_lines (group_id);

ALTER TABLE palmeiras_line_groups      ENABLE ROW LEVEL SECURITY;
ALTER TABLE palmeiras_line_group_refs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE palmeiras_line_group_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin_all" ON palmeiras_line_groups;
DROP POLICY IF EXISTS "admin_all" ON palmeiras_line_group_refs;
DROP POLICY IF EXISTS "admin_all" ON palmeiras_line_group_lines;
CREATE POLICY "admin_all" ON palmeiras_line_groups      FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "admin_all" ON palmeiras_line_group_refs  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "admin_all" ON palmeiras_line_group_lines FOR ALL TO authenticated USING (true) WITH CHECK (true);
REVOKE ALL ON palmeiras_line_groups, palmeiras_line_group_refs, palmeiras_line_group_lines FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON palmeiras_line_groups, palmeiras_line_group_refs, palmeiras_line_group_lines TO authenticated;

CREATE OR REPLACE FUNCTION palmeiras_statement()
RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH settled AS (
    SELECT i.line_ref, s.date AS settled_on
      FROM palmeiras_settlement_items i
      JOIN palmeiras_settlements s ON s.id = i.settlement_id
  ),
  grouped AS (SELECT line_ref FROM palmeiras_line_group_refs),
  group_settled AS (
    SELECT r.group_id,
           CASE WHEN count(*) = count(st.settled_on) THEN max(st.settled_on) END AS settled_on
      FROM palmeiras_line_group_refs r
      LEFT JOIN settled st ON st.line_ref = r.line_ref
     GROUP BY r.group_id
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
               'settled_on',     st.settled_on,
               'grouped',        EXISTS (SELECT 1 FROM grouped g WHERE g.line_ref = 'stay:' || br.booking_id || ':' || br.room_id)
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
       WHERE NOT EXISTS (SELECT 1 FROM grouped g WHERE g.line_ref = 'entry:' || x.id)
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
         AND NOT EXISTS (SELECT 1 FROM grouped g WHERE g.line_ref = 'card:' || x.id)
    ), '[]'::json),
    'group_lines', COALESCE((
      SELECT json_agg(json_build_object('date', l.date, 'side', l.side, 'look', l.look,
                                        'title', l.title, 'detail', l.detail,
                                        'amount', l.amount, 'amount_mzn', l.amount_mzn, 'won_mzn', l.won_mzn,
                                        'settled_on', gs.settled_on) ORDER BY l.date, l.position)
        FROM palmeiras_line_group_lines l
        LEFT JOIN group_settled gs ON gs.group_id = l.group_id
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
-- curl anon palmeiras_line_groups / _refs / _lines ?select=*  → 401 / 42501
-- curl anon rpc/palmeiras_statement sans token               → null
-- avec token palmeiras → stays[].grouped présent, group_lines[] (vide tant qu'aucun regroupement)

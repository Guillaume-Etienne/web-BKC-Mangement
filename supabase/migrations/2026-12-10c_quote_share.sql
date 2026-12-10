-- 2026-12-10 (c) — Quotes, step 2: the client's page, opened through a 'quote' link.
-- Needs 2026-12-10b (enum value 'quote'), passed alone before. Additive.
--
-- Same pattern as the Palmeiras page: NO table opens to anon. The page reads one
-- RPC that returns one JSON, and that JSON is a CLIENT-SAFE COPY written by the
-- admin when the quote is sent (quotes.client_snapshot, built by
-- utils/quoteDocument.ts buildQuoteDoc): totals already computed, what each
-- option includes, the texts, the price list. Never in it: unit prices, the
-- agency's share or rate, BKC net, internal notes, the internal title.
-- Why a copy and not the live lines: computing the totals in SQL would duplicate
-- the TS rules (gross-up, quantities by rule), and the live lines carry the net
-- prices + the commission rate — an Adékua client could read Adékua's margin.
-- A sent quote also never changes under the client's eyes: the admin republishes.
--
-- quote_share(): token type 'quote' only, its params.quote_id only; NULL for any
-- other token, no token, a disabled or expired link, or a quote not published.

ALTER TABLE quotes ADD COLUMN IF NOT EXISTS client_snapshot JSONB;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS client_snapshot_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION quote_share()
RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT q.client_snapshot::json
    FROM quotes q, share_ctx() s
   WHERE s.type = 'quote'
     AND q.id::text = s.params->>'quote_id'
     AND q.client_snapshot IS NOT NULL
   LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION quote_share() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION quote_share() TO anon, authenticated;

-- VÉRIFICATION (TEST et PROD, curl anon, POST /rest/v1/rpc/quote_share, corps {}) :
--   sans token / token d'un autre type / token bidon → null
--   token du lien du devis → le JSON publié
--   GET /rest/v1/quotes?select=client_snapshot → 42501 (table toujours fermée)

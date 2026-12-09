-- 2026-12-09 (b) — Quotes: a price list for information, outside the total.
--
-- gui (09/12, quote for an Adékua couple): no lesson line in the quote, but the
-- quote carries the price list (lessons, rental…), "linked to the app in case it
-- changes over time". So:
--   · price_list          = the categories shown ('lessons', 'rental', 'center',
--                           'food', 'activity'); empty = no price list;
--   · price_list_snapshot = the rows as they were when the quote was SENT. NULL
--                           while it is a draft: the list then follows the app's
--                           current rates. A quote already sent never changes
--                           under the client's eyes.
-- Agency pricing applies to it like to the lines (Adékua: grossed up).
--
-- quotes is admin only (REVOKE ALL FROM anon in 2026-12-09_quotes.sql): nothing
-- to grant. Additive.

ALTER TABLE quotes ADD COLUMN IF NOT EXISTS price_list TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS price_list_snapshot JSONB;

-- VÉRIFICATION : SELECT price_list, price_list_snapshot FROM quotes LIMIT 1;  → {} / NULL
--                curl anon quotes?select=price_list → 42501 (table fermée à anon)

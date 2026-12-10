-- 2026-12-10 (b) — Quotes, step 2: the 'quote' share link type.
-- ALONE in its file: a new enum value cannot be used in the transaction that
-- adds it (2026-12-10c uses it). Pass this one first, TEST then PROD.

ALTER TYPE shared_link_type ADD VALUE IF NOT EXISTS 'quote';

-- VÉRIFICATION : SELECT 'quote'::shared_link_type;  → quote

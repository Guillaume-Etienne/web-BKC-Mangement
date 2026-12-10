-- 2026-12-10 — Quotes: the PDF sent to the client (after gui's old Word quote).
--
-- gui's calls (10/12):
--   · photos uploaded in the app, not in the code (the repository is public);
--   · "Your stay" = one text per accommodation, reused by every quote;
--   · Adékua: personalised ("votre expert Adékua"); F&F: nothing, they make
--     their own documents.
--
--   accommodations.quote_description  {fr, en, es} — the "Your stay" paragraph.
--                                     anon already has table SELECT here (RLS
--                                     filters the rows): a marketing text, harmless.
--   agencies.quote_tagline            under the title of the PDF, e.g.
--                                     "Votre expert Adékua au Mozambique"; NULL = none.
--   agencies.quote_signoff            replaces the closing lines, e.g.
--                                     "Bien Adekuatement,\nGuillaume"; NULL = ours.
--   quotes.cover_photo                storage path in bucket quote-photos; NULL = first.
--   bucket quote-photos               PUBLIC read (the PDF and, later, the client
--                                     page show them by URL); only admins write.
-- Additive.

ALTER TABLE accommodations ADD COLUMN IF NOT EXISTS quote_description JSONB NOT NULL DEFAULT '{}';
ALTER TABLE agencies       ADD COLUMN IF NOT EXISTS quote_tagline TEXT;
ALTER TABLE agencies       ADD COLUMN IF NOT EXISTS quote_signoff TEXT;
ALTER TABLE quotes         ADD COLUMN IF NOT EXISTS cover_photo TEXT;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('quote-photos', 'quote-photos', true, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "quote_photos_admin_read"   ON storage.objects;
DROP POLICY IF EXISTS "quote_photos_admin_insert" ON storage.objects;
DROP POLICY IF EXISTS "quote_photos_admin_update" ON storage.objects;
DROP POLICY IF EXISTS "quote_photos_admin_delete" ON storage.objects;
-- SELECT is what list() needs; the public URL itself needs no policy.
CREATE POLICY "quote_photos_admin_read"   ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'quote-photos');
CREATE POLICY "quote_photos_admin_insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'quote-photos');
CREATE POLICY "quote_photos_admin_update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'quote-photos');
CREATE POLICY "quote_photos_admin_delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'quote-photos');

-- VÉRIFICATION : SELECT id, public FROM storage.buckets;  → quote-photos | true
--                curl anon storage/v1/object/list/quote-photos → [] (anon ne liste pas)

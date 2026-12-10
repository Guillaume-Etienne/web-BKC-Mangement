-- 2026-12-10 (d) — Quotes, step 3: the booking an accepted quote became.
-- Additive. Set by "✓ Accept → booking" (wizard saved) or by a booking created
-- from the enquiry's form when the enquiry had an accepted quote. Its presence
-- is what stops a second booking being made from the same quote.
-- quotes stays admin-only (RLS admin_all, nothing granted to anon).

ALTER TABLE quotes ADD COLUMN IF NOT EXISTS booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL;

-- VÉRIFICATION : curl anon GET /rest/v1/quotes?select=booking_id → 42501 (TEST et PROD)

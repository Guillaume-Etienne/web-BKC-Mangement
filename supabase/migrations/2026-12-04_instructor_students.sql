-- 2026-12-04 — Page moniteur, onglet « Students » : le point par élève avant son départ.
--
-- Un lien `instructor` ne lit que SES cours (policy 2026-10-10b). Pour vérifier qu'un élève a le
-- bon nombre d'heures, il lui manque trois choses, que cette fonction rend et rien d'autre :
--   · la DATE DE DÉPART de l'élève (instructor_outlook_bookings() ne couvre que les élèves qui ont
--     une intention Outlook) ;
--   · les heures données à cet élève par les AUTRES moniteurs, en TOTAUX (par type, par discipline),
--     jamais le nom du moniteur, jamais le détail des cours (décision gui 2026-12-03 : interrupteur
--     « mes heures » ↔ « + autres moniteurs ») ;
--   · le forfait agence de la résa, en HEURES seulement (inclus / utilisées), jamais un prix ni le
--     nom de l'agence (même périmètre que share_agency_package(), qui sert le token client).
--
-- Périmètre : les élèves de SES cours ou de SES intentions kite/wing ; séjours seulement (les
-- walk-ins restent hors de cet onglet, décision gui) ; non annulés ; partis il y a ≤ 30 jours.
-- Aucune table n'est ouverte : `bookings`, `agency_billing_lines` restent fermées à ce token.
-- SECURITY DEFINER + token vérifié dans la fonction : sans lien `instructor` valide → aucune ligne.
--
-- Strictement additif, idempotent. Lecture seule. À passer en TEST puis en PROD.

CREATE OR REPLACE FUNCTION instructor_students()
RETURNS TABLE (
  participant_id    uuid,
  booking_id        uuid,
  check_in          date,
  check_out         date,
  other_private     numeric,
  other_group       numeric,
  other_supervision numeric,
  other_kite        numeric,
  other_wing        numeric,
  package_hours     numeric,
  package_used      numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (
    SELECT ((share_ctx()).params->>'instructor_id')::uuid AS iid
     WHERE (share_ctx()).type = 'instructor'
  ),
  mine AS (
    SELECT DISTINCT unnest(l.participant_ids) AS pid
      FROM lessons l JOIN me ON l.instructor_id = me.iid
    UNION
    SELECT i.participant_id
      FROM lesson_intents i JOIN me ON i.instructor_id = me.iid
     WHERE i.kind IN ('kite', 'wing')
  ),
  people AS (
    SELECT p.id AS pid, b.id AS bid, b.check_in, b.check_out, b.agency_id
      FROM mine m
      JOIN booking_participants p ON p.id = m.pid
      JOIN bookings b ON b.id = p.booking_id
     WHERE b.status <> 'cancelled'
       AND b.kind = 'stay'
       -- Bilene's day, not the server's (UTC).
       AND b.check_out >= (now() AT TIME ZONE 'Africa/Maputo')::date - 30
  ),
  other AS (
    SELECT x.pid,
           sum(l.duration_hours) FILTER (WHERE l.type = 'private')     AS h_private,
           sum(l.duration_hours) FILTER (WHERE l.type = 'group')       AS h_group,
           sum(l.duration_hours) FILTER (WHERE l.type = 'supervision') AS h_supervision,
           sum(l.duration_hours) FILTER (WHERE COALESCE(l.discipline::text, 'kite') = 'kite') AS h_kite,
           sum(l.duration_hours) FILTER (WHERE COALESCE(l.discipline::text, 'kite') <> 'kite') AS h_wing
      FROM people x
      JOIN lessons l ON x.pid = ANY (l.participant_ids)
      CROSS JOIN me
     WHERE l.instructor_id IS DISTINCT FROM me.iid
     GROUP BY x.pid
  ),
  pkg AS (
    -- One shared pool per booking (decision gui 2026-10-24), as agencyHoursPool() reads it.
    SELECT b.bid,
           (SELECT sum(al.unit_hours) FROM agency_billing_lines al
             WHERE al.booking_id = b.bid AND al.agency_id = b.agency_id AND al.unit_hours IS NOT NULL) AS included,
           (SELECT sum(l.duration_hours) FROM lessons l
             WHERE l.booking_id = b.bid AND l.agency_billing_line_id IS NOT NULL) AS used
      FROM (SELECT DISTINCT bid, agency_id FROM people WHERE agency_id IS NOT NULL) b
  )
  SELECT x.pid, x.bid, x.check_in, x.check_out,
         COALESCE(o.h_private, 0), COALESCE(o.h_group, 0), COALESCE(o.h_supervision, 0),
         COALESCE(o.h_kite, 0), COALESCE(o.h_wing, 0),
         COALESCE(k.included, 0), COALESCE(k.used, 0)
    FROM people x
    LEFT JOIN other o ON o.pid = x.pid
    LEFT JOIN pkg   k ON k.bid = x.bid;
$$;

REVOKE EXECUTE ON FUNCTION instructor_students() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION instructor_students() TO anon, authenticated;

-- ── Vérification ────────────────────────────────────────────────────────────
--  curl anon, header x-share-token = un VRAI token `instructor` :
--    POST rest/v1/rpc/instructor_students   → ses élèves (séjours, partis ≤ 30 j)
--  même appel avec un token d'un autre type (client, forecast…) → []
--  même appel sans token                                        → []

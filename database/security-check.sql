-- AFC Tool — beveiligingscontrole. Leest alleen, wijzigt niets.
-- Draai dit in de Supabase SQL editor na elke migratie.
-- Elke rij is een probleem. Geen rijen = alles in orde.

SELECT 'Tabel zonder RLS' AS probleem, c.relname::text AS waar
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity

UNION ALL
SELECT 'Tabel zonder ledenpoort', c.relname::text
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
  AND NOT EXISTS (
    SELECT 1 FROM pg_policies p
    WHERE p.schemaname = 'public' AND p.tablename = c.relname
      AND p.policyname = 'AFC member gate' AND p.permissive = 'RESTRICTIVE')

UNION ALL
SELECT 'Anoniem heeft tabelrecht ' || p.priv, c.relname::text
FROM pg_class c
CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS p(priv)
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm')
  AND has_table_privilege('anon', c.oid, p.priv)

UNION ALL
SELECT 'Anoniem leest gevoelige kolom', 'events.' || a.attname
FROM pg_attribute a
WHERE a.attrelid = 'public.events'::regclass AND a.attnum > 0 AND NOT a.attisdropped
  AND a.attname IN ('financieel_resultaat', 'created_by', 'beschrijving_sociaal', 'status')
  AND has_column_privilege('anon', a.attrelid, a.attnum, 'SELECT')

UNION ALL
SELECT 'Functie onverwacht publiek', p.oid::regprocedure::text
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
  AND has_function_privilege('anon', p.oid, 'EXECUTE')
  AND p.proname NOT IN (
    'get_event_ticket_status', 'register_afc_ticket', 'get_ticket_by_token',
    'cancel_ticket_by_token', 'get_public_feedback_form', 'submit_feedback_response',
    'get_website_wall', 'cv_upload_allowed')
  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')

UNION ALL
SELECT 'View omzeilt RLS', c.relname::text
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'v'
  AND NOT coalesce(c.reloptions::text ILIKE '%security_invoker=on%'
                OR c.reloptions::text ILIKE '%security_invoker=true%', false)

UNION ALL
SELECT 'CV-bucket is publiek', b.id::text
FROM storage.buckets b WHERE b.id = 'ticket-cvs' AND b.public

UNION ALL
SELECT 'Bucket zonder limiet op grootte of type', b.id::text
FROM storage.buckets b WHERE b.file_size_limit IS NULL OR b.allowed_mime_types IS NULL

UNION ALL
SELECT 'Account zonder toegang (nakijken)', u.email::text
FROM auth.users u WHERE NOT private.user_is_afc_member(u.id)

UNION ALL
SELECT 'CV zonder inschrijving (mag weg)', o.name::text
FROM storage.objects o
WHERE o.bucket_id = 'ticket-cvs'
  AND o.created_at < now() - interval '1 day'
  AND NOT EXISTS (SELECT 1 FROM public.registrations r WHERE r.cv_path = o.name)

ORDER BY 1, 2;

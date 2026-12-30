-- #############################################################################
-- AFC Tool v2.0.4 — beveiliging
--
-- Uitvoeren in de Supabase SQL editor, NA het deployen van de v2.0.4-frontend
-- (de oude frontend vraagt select('*') op events; dat mag anon hierna niet meer).
-- Tussen deploy en migratie weigert /api/mail te versturen; dat is bewust.
--
-- Alles draait in één transactie: gaat er iets mis, dan verandert er niets.
-- Het script mag meermaals gedraaid worden.
--
-- Wat het doet
--   1. Definieert wie "AFC-lid" is: Microsoft-login + @afcgent.be (of uitzondering).
--   2. Legt die eis als RESTRICTIVE policy op elke tabel. Zo'n policy komt BOVENOP
--      de bestaande policies, dus ook onbekende of te ruime policies worden begrensd.
--   3. Neemt anonieme bezoekers alle tabelrechten af, behalve de publieke
--      kolommen van events met ticketing.
--   4. Sluit functies af voor anoniem, behalve de zes publieke RPC's.
--   5. Begrenst en controleert publieke inschrijvingen, feedback en uploads.
-- #############################################################################

BEGIN;

-- #############################################################################
-- 1. Wie is AFC-lid?
-- #############################################################################

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.afc_settings (
  id               boolean PRIMARY KEY DEFAULT true CHECK (id),
  email_domain     text    NOT NULL DEFAULT 'afcgent.be',
  -- Entra tenant-ID. Leeg = niet gecontroleerd. Zie docs/security/SECURITY_AUDIT.md.
  azure_tenant_id  text,
  rate_salt        text    NOT NULL DEFAULT gen_random_uuid()::text
);
INSERT INTO private.afc_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- Personen zonder @afcgent.be-account die toch toegang moeten hebben.
CREATE TABLE IF NOT EXISTS private.afc_member_exceptions (
  email      text PRIMARY KEY CHECK (email = lower(email)),
  reden      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION private.user_is_afc_member(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    CROSS JOIN private.afc_settings s
    WHERE u.id = p_user_id
      AND u.email_confirmed_at IS NOT NULL
      AND (u.banned_until IS NULL OR u.banned_until < now())
      AND (
        EXISTS (
          SELECT 1 FROM private.afc_member_exceptions x WHERE x.email = lower(u.email)
        )
        OR (
          split_part(lower(u.email), '@', 2) = s.email_domain
          AND EXISTS (
            SELECT 1 FROM auth.identities i
            WHERE i.user_id = u.id
              AND i.provider = 'azure'
              AND (
                s.azure_tenant_id IS NULL
                OR i.identity_data -> 'custom_claims' ->> 'tid' = s.azure_tenant_id
                OR i.identity_data ->> 'iss'
                   = 'https://login.microsoftonline.com/' || s.azure_tenant_id || '/v2.0'
              )
          )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_afc_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND private.user_is_afc_member(auth.uid());
$$;

-- Noodrem: als niemand aan de definitie voldoet, zou iedereen buitengesloten zijn.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE private.user_is_afc_member(u.id)) THEN
    RAISE EXCEPTION 'Geen enkele bestaande gebruiker is AFC-lid volgens deze regels. '
      'Niets gewijzigd. Controleer het e-maildomein en de tenant in private.afc_settings.';
  END IF;
END $$;


-- #############################################################################
-- 2. RLS op elke tabel, met de ledenpoort bovenop de bestaande policies
-- #############################################################################

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.oid, c.relname, c.relrowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
  LOOP
    IF NOT t.relrowsecurity THEN
      -- Stond open: aanzetten, en leden expliciet toegang geven.
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
      EXECUTE format('DROP POLICY IF EXISTS "AFC members full access" ON public.%I', t.relname);
      EXECUTE format(
        'CREATE POLICY "AFC members full access" ON public.%I FOR ALL TO authenticated '
        'USING ((SELECT public.is_afc_member())) WITH CHECK ((SELECT public.is_afc_member()))',
        t.relname);
      RAISE NOTICE 'RLS stond UIT op public.% en is nu aangezet', t.relname;
    END IF;

    EXECUTE format('DROP POLICY IF EXISTS "AFC member gate" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "AFC member gate" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING ((SELECT public.is_afc_member())) WITH CHECK ((SELECT public.is_afc_member()))',
      t.relname);
  END LOOP;

  -- Views draaien standaard met de rechten van hun eigenaar en omzeilen zo RLS.
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'v'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER VIEW public.%I SET (security_invoker = on)', t.relname);
  END LOOP;
END $$;


-- #############################################################################
-- 3. Tabelrechten: anoniem krijgt enkel de publieke event-kolommen
-- #############################################################################

REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Zelfde lijst als PUBLIC_EVENT_COLUMNS in frontend/src/hooks/useTicketing.ts.
GRANT SELECT (
  id, titel, type, event_datum, locatie, deuren_open, start_tijd, einde_tijd,
  beschrijving_website, max_deelnemers, deleted_at,
  ticket_enabled, ticket_slug, ticket_intro, ticket_description, ticket_is_open,
  ticket_image_path, registration_opens_at, registration_closes_at,
  cv_required, waitlist_enabled
) ON public.events TO anon;


-- #############################################################################
-- 4. Functies
-- #############################################################################

-- Oude definities bewaren, zodat ze terug te vinden zijn.
DO $$
BEGIN
  IF to_regclass('public._afc_migration_backup') IS NOT NULL THEN
    INSERT INTO public._afc_migration_backup (key, data)
    SELECT 'v204_functions',
           jsonb_object_agg(p.oid::regprocedure::text, pg_get_functiondef(p.oid))
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('get_users_info', 'get_ticket_by_token', 'promote_waitlist_registration')
    HAVING count(*) > 0
    ON CONFLICT (key) DO NOTHING;
  END IF;
END $$;

-- get_users_info stond niet in de repo en was door iedereen aanroepbaar, ook
-- zonder login. Hij geeft e-mailadressen terug; vanaf nu enkel aan leden.
DO $$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'get_users_info'
  LOOP
    EXECUTE format('DROP FUNCTION %s', f);
  END LOOP;
END $$;

CREATE FUNCTION public.get_users_info(user_ids uuid[])
RETURNS TABLE (id uuid, email text, full_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id,
         u.email::text,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name')
  FROM auth.users u
  WHERE u.id = ANY (user_ids)
    AND public.is_afc_member();
$$;

-- Gaf de volledige inschrijving terug (telefoon, extra info, faculteit, ...).
-- Een ticketlink wordt doorgestuurd en gefotografeerd: enkel tonen wat op het ticket staat.
CREATE OR REPLACE FUNCTION public.get_ticket_by_token(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF p_token IS NULL OR length(trim(p_token)) < 16 THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'registration', jsonb_build_object(
      'id', r.id, 'event_id', r.event_id, 'bron', r.bron,
      'naam', r.naam, 'email', r.email, 'food_preference', r.food_preference,
      'ticket_token', r.ticket_token, 'is_waitlisted', r.is_waitlisted,
      'cancelled_at', r.cancelled_at, 'checked_in', r.checked_in
    ),
    'event', jsonb_build_object(
      'id', e.id, 'titel', e.titel, 'type', e.type,
      'event_datum', e.event_datum, 'locatie', e.locatie,
      'deuren_open', e.deuren_open, 'start_tijd', e.start_tijd, 'einde_tijd', e.einde_tijd,
      'ticket_slug', e.ticket_slug, 'ticket_intro', e.ticket_intro,
      'ticket_image_path', e.ticket_image_path, 'beschrijving_website', e.beschrijving_website
    )
  )
  INTO result
  FROM registrations r
  JOIN events e ON e.id = r.event_id
  WHERE r.ticket_token = p_token
    AND r.bron = 'afc_ticket'
  LIMIT 1;

  RETURN result;
END;
$$;

-- Controleerde enkel of er iemand ingelogd was, niet of het een lid is.
CREATE OR REPLACE FUNCTION public.promote_waitlist_registration(p_registration_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reg registrations%ROWTYPE;
BEGIN
  IF NOT public.is_afc_member() THEN
    RAISE EXCEPTION 'Geen toegang.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_reg FROM registrations WHERE id = p_registration_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inschrijving niet gevonden.';
  END IF;
  IF v_reg.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Deze inschrijving is geannuleerd.';
  END IF;

  UPDATE registrations SET is_waitlisted = false WHERE id = p_registration_id;

  RETURN jsonb_build_object(
    'id', v_reg.id,
    'email', v_reg.email,
    'naam', v_reg.naam,
    'promoted', coalesce(v_reg.is_waitlisted, false)
  );
END;
$$;


-- #############################################################################
-- 5. Publieke invoer begrenzen
-- #############################################################################

CREATE TABLE IF NOT EXISTS private.rate_limits (
  bucket       text        NOT NULL,
  window_start timestamptz NOT NULL,
  hits         integer     NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, window_start)
);

-- Telt per actie en per IP-adres. Bewaart enkel een gezouten hash van het IP, max. 1 dag.
CREATE OR REPLACE FUNCTION private.enforce_rate_limit(
  p_action text, p_max integer, p_window_seconds integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
  v_ip      text;
  v_salt    text;
  v_start   timestamptz;
  v_hits    integer;
BEGIN
  v_ip := coalesce(
    v_headers ->> 'cf-connecting-ip',
    trim(split_part(v_headers ->> 'x-forwarded-for', ',', 1))
  );
  IF v_ip IS NULL OR v_ip = '' THEN
    RETURN;
  END IF;

  SELECT rate_salt INTO v_salt FROM private.afc_settings;
  v_start := to_timestamp(
    floor(extract(epoch FROM clock_timestamp()) / p_window_seconds) * p_window_seconds);

  DELETE FROM private.rate_limits WHERE window_start < now() - interval '1 day';

  INSERT INTO private.rate_limits AS r (bucket, window_start)
  VALUES (p_action || ':' || encode(sha256(convert_to(v_salt || v_ip, 'UTF8')), 'hex'), v_start)
  ON CONFLICT (bucket, window_start) DO UPDATE SET hits = r.hits + 1
  RETURNING r.hits INTO v_hits;

  IF v_hits > p_max THEN
    RAISE EXCEPTION 'Te veel aanvragen vanaf dit netwerk. Probeer het over enkele minuten opnieuw.';
  END IF;
END;
$$;

-- Aanvragen van buitenaf: niet ingelogd, of ingelogd maar geen lid.
-- Imports door leden en scripts in de SQL editor blijven ongemoeid.
CREATE OR REPLACE FUNCTION private.is_public_request()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT CASE nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role'
           WHEN 'anon' THEN true
           WHEN 'authenticated' THEN NOT public.is_afc_member()
           ELSE false
         END;
$$;

CREATE OR REPLACE FUNCTION private.guard_public_registration()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_uuid CONSTANT text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
BEGIN
  IF NOT private.is_public_request() THEN
    RETURN NEW;
  END IF;

  IF length(NEW.naam) > 120 THEN RAISE EXCEPTION 'Naam is te lang (max 120 tekens).'; END IF;
  IF length(NEW.email) > 254 THEN RAISE EXCEPTION 'E-mailadres is te lang.'; END IF;
  IF length(coalesce(NEW.phone, '')) NOT BETWEEN 8 AND 40 THEN
    RAISE EXCEPTION 'Vul een geldig telefoonnummer in.';
  END IF;
  IF length(NEW.extra_info) > 2000 THEN
    RAISE EXCEPTION 'Extra info is te lang (max 2000 tekens).';
  END IF;
  IF length(NEW.cv_original_name) > 255 THEN
    NEW.cv_original_name := left(NEW.cv_original_name, 251) || '.pdf';
  END IF;
  -- Zelfde lijst als FOOD_OPTIONS in frontend/src/lib/food.ts.
  IF NEW.food_preference IS NULL OR NEW.food_preference NOT IN (
    'geen-voorkeur', 'vegetarisch', 'veganistisch', 'halal', 'glutenvrij', 'pescotarisch', 'andere'
  ) THEN
    RAISE EXCEPTION 'Kies een voedselvoorkeur.';
  END IF;
  IF NEW.ticket_token IS NULL OR NEW.ticket_token !~ '^[A-Za-z0-9]{32,128}$' THEN
    RAISE EXCEPTION 'Ongeldig ticket-token.';
  END IF;

  -- Het CV moet echt geüpload zijn, voor dit event, en van niemand anders zijn.
  IF nullif(NEW.cv_path, '') IS NOT NULL THEN
    IF NEW.cv_path !~ ('^' || NEW.event_id::text || '/' || c_uuid || '\.pdf$')
       OR NOT EXISTS (
         SELECT 1 FROM storage.objects o
         WHERE o.bucket_id = 'ticket-cvs' AND o.name = NEW.cv_path)
       OR EXISTS (
         SELECT 1 FROM public.registrations r
         WHERE r.cv_path = NEW.cv_path AND r.id <> NEW.id)
    THEN
      RAISE EXCEPTION 'Je CV is niet goed aangekomen. Upload het opnieuw.';
    END IF;
  END IF;

  -- Ruim gekozen: op een campus delen honderden studenten één IP-adres.
  PERFORM private.enforce_rate_limit('register', 150, 600);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_public_registration ON public.registrations;
CREATE TRIGGER guard_public_registration
  BEFORE INSERT OR UPDATE OF naam, email, phone, extra_info, food_preference,
                             cv_original_name, cv_path, ticket_token
  ON public.registrations
  FOR EACH ROW EXECUTE FUNCTION private.guard_public_registration();

CREATE OR REPLACE FUNCTION private.guard_public_feedback()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF private.is_public_request() THEN
    PERFORM private.enforce_rate_limit('feedback', 300, 600);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_public_feedback ON public.feedback_responses;
CREATE TRIGGER guard_public_feedback
  BEFORE INSERT ON public.feedback_responses
  FOR EACH ROW EXECUTE FUNCTION private.guard_public_feedback();


-- #############################################################################
-- 6. Storage
-- #############################################################################

-- CV-upload: vast padformaat, event echt open, en max. 500 uploads per event per uur.
CREATE OR REPLACE FUNCTION public.cv_upload_allowed(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_name ~ '^[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id::text = split_part(p_name, '/', 1)
        AND e.ticket_enabled = true
        AND e.ticket_is_open = true
        AND e.deleted_at IS NULL
        AND (e.registration_opens_at  IS NULL OR e.registration_opens_at  <= now())
        AND (e.registration_closes_at IS NULL OR e.registration_closes_at >= now())
    )
    AND (
      SELECT count(*) FROM storage.objects o
      WHERE o.bucket_id = 'ticket-cvs'
        AND o.name LIKE split_part(p_name, '/', 1) || '/%'
        AND o.created_at > now() - interval '1 hour'
    ) < 500;
$$;

DROP POLICY IF EXISTS "Anon upload ticket cvs" ON storage.objects;
CREATE POLICY "Anon upload ticket cvs"
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (bucket_id = 'ticket-cvs' AND public.cv_upload_allowed(name));

-- De bucket blijft publiek per URL; enkel het opsommen van alle bestanden stopt.
DROP POLICY IF EXISTS "Public read ticket images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated read ticket images" ON storage.objects;
CREATE POLICY "Authenticated read ticket images"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'ticket-images');

-- Ledenpoort bovenop alle bestaande storage-policies voor deze twee buckets.
DROP POLICY IF EXISTS "AFC member gate" ON storage.objects;
CREATE POLICY "AFC member gate"
  ON storage.objects AS RESTRICTIVE FOR ALL
  TO authenticated
  USING (bucket_id NOT IN ('ticket-cvs', 'ticket-images') OR (SELECT public.is_afc_member()))
  WITH CHECK (bucket_id NOT IN ('ticket-cvs', 'ticket-images') OR (SELECT public.is_afc_member()));

UPDATE storage.buckets
SET file_size_limit = 8388608,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id = 'ticket-images';

UPDATE storage.buckets
SET public = false,
    file_size_limit = 15728640,
    allowed_mime_types = ARRAY['application/pdf']
WHERE id = 'ticket-cvs';


-- #############################################################################
-- 7. Uitvoerrechten: anoniem enkel de publieke RPC's
-- #############################################################################

DO $$
DECLARE
  f record;
  c_public CONSTANT text[] := ARRAY[
    'get_event_ticket_status', 'register_afc_ticket', 'get_ticket_by_token',
    'cancel_ticket_by_token', 'get_public_feedback_form', 'submit_feedback_response',
    'get_website_wall',
    'cv_upload_allowed'  -- nodig voor de upload-policy; geeft enkel ja/nee
  ];
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig, p.proname
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.sig);
    IF f.proname = ANY (c_public) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon', f.sig);
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON ALL TABLES    IN SCHEMA private FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC, anon, authenticated;

COMMIT;

-- PostgREST de nieuwe rechten laten inlezen.
NOTIFY pgrst, 'reload schema';

-- #############################################################################
-- Resultaat: alle accounts. Kijk naar wie "GEEN TOEGANG" heeft:
--   · hoort die persoon bij AFC?  → toevoegen aan private.afc_member_exceptions
--   · ken je die persoon niet?    → verwijderen in Authentication → Users, en melden
-- #############################################################################
SELECT CASE WHEN private.user_is_afc_member(u.id) THEN 'lid' ELSE 'GEEN TOEGANG' END AS toegang,
       u.email,
       (SELECT string_agg(i.provider, ', ') FROM auth.identities i WHERE i.user_id = u.id) AS login_via,
       (SELECT max(coalesce(i.identity_data -> 'custom_claims' ->> 'tid', i.identity_data ->> 'iss'))
          FROM auth.identities i WHERE i.user_id = u.id AND i.provider = 'azure') AS microsoft_tenant,
       u.created_at,
       u.last_sign_in_at
FROM auth.users u
ORDER BY 1, u.created_at;

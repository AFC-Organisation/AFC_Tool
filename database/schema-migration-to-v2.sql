-- =============================================================================
-- AFC Tool — databasemigratie: Ticketing, Mailing en Feedback
-- =============================================================================
-- Eén bestand: plak alles in de Supabase SQL editor en klik op Run.
--
-- Wat dit doet:
--   1. Registratiebron 'afc_ticket' toevoegen (enum of text, beide ok)
--   2. Ticketing: kolommen op events/registrations, indexen, storage-buckets
--      (ticket-cvs privé, ticket-images publiek) en RLS
--   3. Ticketing-functies: get_event_ticket_status, register_afc_ticket,
--      get_ticket_by_token, cancel_ticket_by_token, promote_waitlist_registration
--   4. Tabel mail_log (historiek van bulkmails)
--   5. Feedback: tabellen feedback_forms + feedback_responses en de publieke
--      functies get_public_feedback_form / submit_feedback_response
--
-- Veilig herhaalbaar (IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS).
-- Terugdraaien: supabase/rollback_ticketing_mailing_feedback.sql (gebruikt de
-- back-up die sectie 0 bij de eerste run maakt).
-- De bestaande tabel `feedback` (CSV-import voor analytics) blijft ongewijzigd.
--
-- Let op: zet RLS aan op events en registrations. Ingelogde gebruikers houden
-- volledige toegang; anonieme bezoekers lezen enkel ticket-events en doen de
-- rest via de functies hierboven.
--
-- Mocht de SQL editor toch een fout als "unterminated dollar-quoted string"
-- geven (zeer lange scripts), run het bestand dan per genummerde sectie.
-- =============================================================================

-- #############################################################################
-- 0. Back-up van wat deze migratie aanpast (voor rollback_ticketing_mailing_feedback.sql)
-- #############################################################################
-- Legt ENKEL bij de eerste run vast: RLS-status, bestaande policies en functies
-- met dezelfde naam, welke kolommen/indexen/tabellen al bestonden.
-- De tabel is afgeschermd (RLS aan, geen policies) en verdwijnt bij een rollback.

CREATE TABLE IF NOT EXISTS public._afc_migration_backup (
  key        text PRIMARY KEY,
  data       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public._afc_migration_backup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public._afc_migration_backup FROM anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public._afc_migration_backup WHERE key = 'taken') THEN
    RETURN; -- al eerder gerund: oorspronkelijke toestand niet overschrijven
  END IF;

  INSERT INTO public._afc_migration_backup (key, data) VALUES
  ('rls', (
    SELECT jsonb_object_agg(c.relname, c.relrowsecurity)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('events', 'registrations')
  )),
  ('policies', coalesce((
    SELECT jsonb_agg(to_jsonb(p))
    FROM pg_policies p
    WHERE (p.schemaname, p.tablename) IN (('public','events'), ('public','registrations'), ('storage','objects'))
      AND p.policyname IN (
        'Public can view ticket-enabled events', 'Authenticated full access events',
        'Public can insert ticket registrations', 'Authenticated manage registrations',
        'Anon select ticket cvs', 'Anon update ticket cvs', 'Anon upload ticket cvs',
        'Authenticated read ticket cvs', 'Authenticated delete ticket cvs',
        'Public read ticket images', 'Authenticated upload ticket images',
        'Authenticated update ticket images', 'Authenticated delete ticket images')
  ), '[]'::jsonb)),
  ('functions', coalesce((
    SELECT jsonb_agg(pg_get_functiondef(f.oid))
    FROM pg_proc f JOIN pg_namespace n ON n.oid = f.pronamespace
    WHERE n.nspname = 'public' AND f.proname IN (
      'get_event_ticket_status', 'register_afc_ticket', 'get_ticket_by_token',
      'cancel_ticket_by_token', 'promote_waitlist_registration',
      'get_public_feedback_form', 'submit_feedback_response')
  ), '[]'::jsonb)),
  ('columns', (
    SELECT coalesce(jsonb_object_agg(t.table_name, t.cols), '{}'::jsonb)
    FROM (
      SELECT table_name, jsonb_agg(column_name) AS cols
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name IN ('events', 'registrations')
      GROUP BY table_name
    ) t
  )),
  ('indexes', coalesce((
    SELECT jsonb_agg(indexname) FROM pg_indexes
    WHERE schemaname = 'public' AND indexname IN (
      'events_ticket_slug_unique', 'registrations_ticket_token_unique',
      'registrations_event_email_active_unique', 'idx_registrations_event_active')
  ), '[]'::jsonb)),
  ('tables', coalesce((
    SELECT jsonb_agg(table_name) FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('mail_log', 'feedback_forms', 'feedback_responses')
  ), '[]'::jsonb)),
  ('buckets', coalesce((
    SELECT jsonb_agg(id) FROM storage.buckets WHERE id IN ('ticket-cvs', 'ticket-images')
  ), '[]'::jsonb)),
  ('taken', to_jsonb(now()));
END $$;

-- #############################################################################
-- 1. Registratiebron afc_ticket
-- #############################################################################

DO $$
DECLARE
  v_type text;
BEGIN
  SELECT c.udt_name INTO v_type
  FROM information_schema.columns c
  WHERE c.table_schema = 'public'
    AND c.table_name = 'registrations'
    AND c.column_name = 'bron';

  IF v_type IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_type t WHERE t.typname = v_type AND t.typtype = 'e'
  ) THEN
    EXECUTE format('ALTER TYPE public.%I ADD VALUE IF NOT EXISTS %L', v_type, 'afc_ticket');
    RAISE NOTICE 'Enum % uitgebreid met afc_ticket', v_type;
  ELSE
    RAISE NOTICE 'registrations.bron is geen enum (%): niets te doen. '
                 'Heb je een CHECK-constraint op bron? Voeg daar dan ''afc_ticket'' aan toe.', v_type;
  END IF;
END $$;


-- #############################################################################
-- 2. Ticketing: kolommen, indexen, storage en RLS
-- #############################################################################

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS ticket_enabled         boolean     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ticket_slug            text,
  ADD COLUMN IF NOT EXISTS ticket_intro           text,
  ADD COLUMN IF NOT EXISTS ticket_is_open         boolean     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS registration_opens_at  timestamptz,
  ADD COLUMN IF NOT EXISTS registration_closes_at timestamptz,
  ADD COLUMN IF NOT EXISTS ticket_image_path      text,
  ADD COLUMN IF NOT EXISTS cv_required            boolean     NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS waitlist_enabled       boolean     NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS events_ticket_slug_unique
  ON public.events (ticket_slug)
  WHERE ticket_slug IS NOT NULL;

-- ── Registrations: ticketvelden (naast Tally / TicketTailor-imports) ────────
ALTER TABLE public.registrations
  ADD COLUMN IF NOT EXISTS phone            text,
  ADD COLUMN IF NOT EXISTS extra_info       text DEFAULT '',
  ADD COLUMN IF NOT EXISTS food_preference  text,
  ADD COLUMN IF NOT EXISTS cv_original_name text,
  ADD COLUMN IF NOT EXISTS cv_path          text,
  ADD COLUMN IF NOT EXISTS ticket_token     text,
  ADD COLUMN IF NOT EXISTS ticket_code      text,
  ADD COLUMN IF NOT EXISTS checked_in_at    timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_at     timestamptz,
  ADD COLUMN IF NOT EXISTS is_waitlisted    boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS registrations_ticket_token_unique
  ON public.registrations (ticket_token)
  WHERE ticket_token IS NOT NULL;

-- Eén actieve AFC-ticket per e-mailadres per event
DROP INDEX IF EXISTS public.registrations_event_email_active_unique;
CREATE UNIQUE INDEX IF NOT EXISTS registrations_event_email_active_unique
  ON public.registrations (event_id, lower(email))
  -- Enkel AFC-tickets hebben een ticket_token. Zo hoeft de index de nieuwe
  -- enum-waarde 'afc_ticket' niet te gebruiken (kan niet in dezelfde run als ALTER TYPE).
  WHERE ticket_token IS NOT NULL AND cancelled_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_registrations_event_active
  ON public.registrations (event_id)
  WHERE cancelled_at IS NULL;

-- ── Storage buckets ─────────────────────────────────────────────────────────
-- CV's: privé, alleen PDF, max 15 MB
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('ticket-cvs', 'ticket-cvs', false, 15728640, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Eventafbeeldingen: publiek leesbaar
INSERT INTO storage.buckets (id, name, public)
VALUES ('ticket-images', 'ticket-images', true)
ON CONFLICT (id) DO NOTHING;

-- ── RLS: events ─────────────────────────────────────────────────────────────
-- Let op: als RLS nog uit stond, zet dit het aan. De "Authenticated ..."-policies
-- zorgen dat ingelogde gebruikers (de tool) alles blijven kunnen.
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view ticket-enabled events" ON public.events;
CREATE POLICY "Public can view ticket-enabled events"
  ON public.events FOR SELECT
  TO anon
  USING (deleted_at IS NULL AND ticket_enabled = true);

DROP POLICY IF EXISTS "Authenticated full access events" ON public.events;
CREATE POLICY "Authenticated full access events"
  ON public.events FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- ── RLS: registrations ──────────────────────────────────────────────────────
-- Anoniem: GEEN directe toegang. Inschrijven / ticket opvragen / annuleren
-- verloopt uitsluitend via de SECURITY DEFINER-functies in sectie 3.
ALTER TABLE public.registrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can insert ticket registrations" ON public.registrations;

DROP POLICY IF EXISTS "Authenticated manage registrations" ON public.registrations;
CREATE POLICY "Authenticated manage registrations"
  ON public.registrations FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- ── Storage policies ────────────────────────────────────────────────────────
-- Anoniem mag ENKEL een CV uploaden in de map van een event dat open staat
-- (pad: <event_id>/<registratie_id>.pdf). Geen lezen/overschrijven door anon.
DROP POLICY IF EXISTS "Anon select ticket cvs" ON storage.objects;
DROP POLICY IF EXISTS "Anon update ticket cvs" ON storage.objects;

DROP POLICY IF EXISTS "Anon upload ticket cvs" ON storage.objects;
CREATE POLICY "Anon upload ticket cvs"
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    bucket_id = 'ticket-cvs'
    AND (storage.foldername(name))[1] IN (
      SELECT e.id::text FROM public.events e
      WHERE e.ticket_enabled = true
        AND e.ticket_is_open = true
        AND e.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Authenticated read ticket cvs" ON storage.objects;
CREATE POLICY "Authenticated read ticket cvs"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'ticket-cvs');

DROP POLICY IF EXISTS "Authenticated delete ticket cvs" ON storage.objects;
CREATE POLICY "Authenticated delete ticket cvs"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'ticket-cvs');

DROP POLICY IF EXISTS "Public read ticket images" ON storage.objects;
CREATE POLICY "Public read ticket images"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'ticket-images');

DROP POLICY IF EXISTS "Authenticated upload ticket images" ON storage.objects;
CREATE POLICY "Authenticated upload ticket images"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'ticket-images');

DROP POLICY IF EXISTS "Authenticated update ticket images" ON storage.objects;
CREATE POLICY "Authenticated update ticket images"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'ticket-images');

DROP POLICY IF EXISTS "Authenticated delete ticket images" ON storage.objects;
CREATE POLICY "Authenticated delete ticket images"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'ticket-images');


-- #############################################################################
-- 3. Ticketing: RPC-functies
-- #############################################################################

CREATE OR REPLACE FUNCTION public.get_event_ticket_status(p_event_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event     events%ROWTYPE;
  v_confirmed int;
  v_waitlist  int;
BEGIN
  SELECT * INTO v_event
  FROM events
  WHERE ticket_slug = p_event_slug
    AND ticket_enabled = true
    AND deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT
    count(*) FILTER (WHERE NOT coalesce(is_waitlisted, false)),
    count(*) FILTER (WHERE coalesce(is_waitlisted, false))
  INTO v_confirmed, v_waitlist
  FROM registrations
  WHERE event_id = v_event.id
    AND bron = 'afc_ticket'
    AND cancelled_at IS NULL;

  RETURN jsonb_build_object(
    'eventId',         v_event.id,
    'slug',            v_event.ticket_slug,
    'cvRequired',      coalesce(v_event.cv_required, true),
    'waitlistEnabled', coalesce(v_event.waitlist_enabled, false),
    'maxDeelnemers',   v_event.max_deelnemers,
    'confirmedCount',  v_confirmed,
    'waitlistCount',   v_waitlist,
    'soldOut',         v_event.max_deelnemers IS NOT NULL AND v_confirmed >= v_event.max_deelnemers,
    'ticketIsOpen',    coalesce(v_event.ticket_is_open, false)
  );
END;
$$;

-- ── Inschrijven (publiek) — zet op wachtlijst als vol + wachtlijst aan ──────
CREATE OR REPLACE FUNCTION public.register_afc_ticket(
  p_event_slug        text,
  p_name              text,
  p_email             text,
  p_phone             text,
  p_food_preference   text,
  p_extra_info        text,
  p_cv_original_name  text,
  p_cv_path           text,
  p_ticket_token      text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event        events%ROWTYPE;
  v_email        text := lower(trim(p_email));
  v_count        int;
  v_waitlisted   boolean := false;
  v_cancelled_id uuid;
  v_now          timestamptz := clock_timestamp();
BEGIN
  IF p_ticket_token IS NULL OR length(p_ticket_token) < 16 THEN
    RAISE EXCEPTION 'Ongeldig ticket-token.';
  END IF;
  IF length(trim(coalesce(p_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Vul je naam in.';
  END IF;
  IF v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'Vul een geldig e-mailadres in.';
  END IF;

  -- Event vergrendelen: voorkomt dat twee gelijktijdige inschrijvingen
  -- allebei de laatste plaats krijgen.
  SELECT * INTO v_event
  FROM events
  WHERE ticket_slug = p_event_slug
    AND ticket_enabled = true
    AND deleted_at IS NULL
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event niet gevonden.';
  END IF;
  IF v_event.ticket_is_open IS NOT TRUE THEN
    RAISE EXCEPTION 'Inschrijvingen voor dit event zijn gesloten.';
  END IF;
  IF v_event.registration_opens_at IS NOT NULL AND v_event.registration_opens_at > v_now THEN
    RAISE EXCEPTION 'Inschrijvingen voor dit event zijn nog niet open.';
  END IF;
  IF v_event.registration_closes_at IS NOT NULL AND v_event.registration_closes_at < v_now THEN
    RAISE EXCEPTION 'Inschrijvingen voor dit event zijn gesloten.';
  END IF;

  IF coalesce(v_event.cv_required, true) AND (p_cv_path IS NULL OR p_cv_path = '') THEN
    RAISE EXCEPTION 'Upload een CV als PDF.';
  END IF;
  IF p_cv_path IS NOT NULL AND p_cv_path NOT LIKE v_event.id::text || '/%' THEN
    RAISE EXCEPTION 'Ongeldig CV-pad.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM registrations
    WHERE event_id = v_event.id
      AND bron = 'afc_ticket'
      AND lower(email) = v_email
      AND cancelled_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Dit e-mailadres is al ingeschreven voor dit event.';
  END IF;

  SELECT count(*)::int INTO v_count
  FROM registrations
  WHERE event_id = v_event.id
    AND bron = 'afc_ticket'
    AND cancelled_at IS NULL
    AND NOT coalesce(is_waitlisted, false);

  IF v_event.max_deelnemers IS NOT NULL AND v_count >= v_event.max_deelnemers THEN
    IF coalesce(v_event.waitlist_enabled, false) THEN
      v_waitlisted := true;
    ELSE
      RAISE EXCEPTION 'Dit event is volzet.';
    END IF;
  END IF;

  -- Eerder geannuleerde inschrijving met hetzelfde e-mailadres hergebruiken
  SELECT id INTO v_cancelled_id
  FROM registrations
  WHERE event_id = v_event.id
    AND bron = 'afc_ticket'
    AND lower(email) = v_email
    AND cancelled_at IS NOT NULL
  ORDER BY registered_at DESC NULLS LAST
  LIMIT 1;

  IF v_cancelled_id IS NOT NULL THEN
    UPDATE registrations SET
      naam             = trim(p_name),
      email            = v_email,
      phone            = trim(p_phone),
      extra_info       = coalesce(p_extra_info, ''),
      food_preference  = p_food_preference,
      cv_original_name = p_cv_original_name,
      cv_path          = p_cv_path,
      ticket_token     = p_ticket_token,
      ticket_code      = left(p_ticket_token, 12),
      checked_in       = false,
      checked_in_at    = null,
      cancelled_at     = null,
      is_waitlisted    = v_waitlisted,
      registered_at    = v_now,
      ingeschreven_op  = v_now
    WHERE id = v_cancelled_id;
  ELSE
    INSERT INTO registrations (
      event_id, bron, email, naam, phone, extra_info, food_preference,
      cv_original_name, cv_path, ticket_token, ticket_code,
      checked_in, checked_in_at, cancelled_at, is_waitlisted, registered_at, ingeschreven_op
    ) VALUES (
      v_event.id, 'afc_ticket', v_email, trim(p_name), trim(p_phone),
      coalesce(p_extra_info, ''), p_food_preference,
      p_cv_original_name, p_cv_path, p_ticket_token, left(p_ticket_token, 12),
      false, null, null, v_waitlisted, v_now, v_now
    );
  END IF;

  RETURN jsonb_build_object(
    'token',      p_ticket_token,
    'eventSlug',  v_event.ticket_slug,
    'waitlisted', v_waitlisted
  );
END;
$$;

-- ── Ticket opvragen via token (publiek; enkel wie het token heeft) ──────────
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
    'registration', to_jsonb(r) - 'cv_path',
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

-- ── Annuleren via token (publiek) ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.cancel_ticket_by_token(p_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_token IS NULL OR length(trim(p_token)) < 16 THEN
    RETURN false;
  END IF;

  UPDATE registrations
  SET cancelled_at  = coalesce(cancelled_at, now()),
      checked_in    = false,
      checked_in_at = null
  WHERE ticket_token = p_token
    AND bron = 'afc_ticket';

  RETURN FOUND;
END;
$$;

-- ── Wachtlijst → bevestigd (enkel ingelogde gebruikers / de tool) ───────────
CREATE OR REPLACE FUNCTION public.promote_waitlist_registration(p_registration_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reg registrations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Niet ingelogd.';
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

-- ── Rechten ─────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.get_event_ticket_status(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.register_afc_ticket(text, text, text, text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_ticket_by_token(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_ticket_by_token(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.promote_waitlist_registration(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_event_ticket_status(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_afc_ticket(text, text, text, text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ticket_by_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_ticket_by_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_waitlist_registration(uuid) TO authenticated;


-- #############################################################################
-- 4. Mailing: historiek
-- #############################################################################

CREATE TABLE IF NOT EXISTS public.mail_log (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id      uuid        NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  audience      text        NOT NULL CHECK (audience IN ('confirmed', 'waitlist')),
  sources       text[]      NOT NULL DEFAULT '{}',
  subject       text        NOT NULL,
  html          text        NOT NULL,
  sent_count    integer     NOT NULL DEFAULT 0,
  failed_count  integer     NOT NULL DEFAULT 0,
  sent_by       uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  sent_by_email text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mail_log_event_created
  ON public.mail_log (event_id, created_at DESC);

ALTER TABLE public.mail_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read mail_log" ON public.mail_log;
CREATE POLICY "Authenticated read mail_log"
  ON public.mail_log FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated insert own mail_log" ON public.mail_log;
CREATE POLICY "Authenticated insert own mail_log"
  ON public.mail_log FOR INSERT
  TO authenticated
  WITH CHECK (sent_by = auth.uid());


-- #############################################################################
-- 5. Feedbackformulieren
-- #############################################################################

CREATE TABLE IF NOT EXISTS public.feedback_forms (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  slug              text        NOT NULL,
  titel             text        NOT NULL,
  beschrijving      text,
  event_id          uuid        REFERENCES public.events(id) ON DELETE SET NULL,
  -- Array van velden: [{ id, type, label, help?, required, max?, min?, minLabel?, maxLabel?, options? }]
  fields            jsonb       NOT NULL DEFAULT '[]'::jsonb,
  is_active         boolean     NOT NULL DEFAULT false,
  closes_at         timestamptz NOT NULL,
  bedankt_tekst     text,
  created_by        uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz,
  CONSTRAINT feedback_forms_fields_is_array CHECK (jsonb_typeof(fields) = 'array'),
  CONSTRAINT feedback_forms_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

CREATE UNIQUE INDEX IF NOT EXISTS feedback_forms_slug_unique
  ON public.feedback_forms (slug);

CREATE INDEX IF NOT EXISTS idx_feedback_forms_event
  ON public.feedback_forms (event_id);

CREATE TABLE IF NOT EXISTS public.feedback_responses (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id       uuid        NOT NULL REFERENCES public.feedback_forms(id) ON DELETE CASCADE,
  -- { "<field_id>": waarde }  (tekst, getal, of array van strings bij meerkeuze)
  answers       jsonb       NOT NULL DEFAULT '{}'::jsonb,
  submitted_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT feedback_responses_answers_is_object CHECK (jsonb_typeof(answers) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_feedback_responses_form
  ON public.feedback_responses (form_id, submitted_at DESC);

-- ── RLS: enkel ingelogde gebruikers (de tool) ───────────────────────────────
ALTER TABLE public.feedback_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feedback_responses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated full feedback_forms" ON public.feedback_forms;
CREATE POLICY "Authenticated full feedback_forms"
  ON public.feedback_forms FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated read feedback_responses" ON public.feedback_responses;
CREATE POLICY "Authenticated read feedback_responses"
  ON public.feedback_responses FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated delete feedback_responses" ON public.feedback_responses;
CREATE POLICY "Authenticated delete feedback_responses"
  ON public.feedback_responses FOR DELETE
  TO authenticated
  USING (true);

-- ── Publiek formulier ophalen ───────────────────────────────────────────────
-- Retourneert { status: 'open' | 'closed' | 'not_found', form?: {...} }.
-- Velden worden enkel meegegeven zolang het formulier open is.
CREATE OR REPLACE FUNCTION public.get_public_feedback_form(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_form  feedback_forms%ROWTYPE;
  v_event text;
BEGIN
  SELECT * INTO v_form
  FROM feedback_forms
  WHERE slug = lower(trim(p_slug))
    AND deleted_at IS NULL
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT titel INTO v_event FROM events WHERE id = v_form.event_id;

  IF v_form.closes_at <= now() THEN
    RETURN jsonb_build_object(
      'status', 'closed',
      'form', jsonb_build_object(
        'titel', v_form.titel,
        'event_titel', v_event,
        'closes_at', v_form.closes_at
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'open',
    'form', jsonb_build_object(
      'slug', v_form.slug,
      'titel', v_form.titel,
      'beschrijving', v_form.beschrijving,
      'event_titel', v_event,
      'fields', v_form.fields,
      'closes_at', v_form.closes_at,
      'bedankt_tekst', v_form.bedankt_tekst
    )
  );
END;
$$;

-- ── Antwoord indienen (publiek) — valideert open + verplichte velden ────────
CREATE OR REPLACE FUNCTION public.submit_feedback_response(p_slug text, p_answers jsonb)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_form    feedback_forms%ROWTYPE;
  v_field   jsonb;
  v_id      text;
  v_type    text;
  v_value   jsonb;
  v_num     numeric;
  v_clean   jsonb := '{}'::jsonb;
  v_opts    jsonb;
  v_item    jsonb;
  v_present boolean;
BEGIN
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'Ongeldige antwoorden.';
  END IF;
  IF length(p_answers::text) > 50000 THEN
    RAISE EXCEPTION 'Antwoorden zijn te lang.';
  END IF;

  SELECT * INTO v_form
  FROM feedback_forms
  WHERE slug = lower(trim(p_slug))
    AND deleted_at IS NULL
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dit feedbackformulier bestaat niet (meer).';
  END IF;
  IF v_form.closes_at <= now() THEN
    RAISE EXCEPTION 'Dit feedbackformulier is gesloten. Indienen is niet meer mogelijk.';
  END IF;

  -- Enkel gekende velden bewaren en per type valideren
  FOR v_field IN SELECT * FROM jsonb_array_elements(v_form.fields)
  LOOP
    v_id    := v_field->>'id';
    v_type  := v_field->>'type';
    v_value := p_answers->v_id;
    v_present := CASE
      WHEN v_value IS NULL THEN false
      WHEN jsonb_typeof(v_value) = 'null' THEN false
      WHEN jsonb_typeof(v_value) = 'string' THEN btrim(v_value #>> '{}') <> ''
      WHEN jsonb_typeof(v_value) = 'array' THEN jsonb_array_length(v_value) > 0
      ELSE true
    END;

    IF NOT v_present THEN
      IF coalesce((v_field->>'required')::boolean, false) THEN
        RAISE EXCEPTION 'Vul "%" in.', v_field->>'label';
      END IF;
      CONTINUE;
    END IF;

    IF v_type IN ('stars', 'scale') THEN
      IF jsonb_typeof(v_value) <> 'number' THEN
        RAISE EXCEPTION 'Ongeldige score bij "%".', v_field->>'label';
      END IF;
      v_num := (v_value #>> '{}')::numeric;
      IF v_num <> trunc(v_num)
         OR v_num < coalesce((v_field->>'min')::numeric, CASE WHEN v_type = 'stars' THEN 1 ELSE 0 END)
         OR v_num > coalesce((v_field->>'max')::numeric, 5) THEN
        RAISE EXCEPTION 'Score buiten bereik bij "%".', v_field->>'label';
      END IF;

    ELSIF v_type = 'choice' THEN
      v_opts := coalesce(v_field->'options', '[]'::jsonb);
      IF jsonb_typeof(v_value) <> 'string' OR NOT (v_opts @> jsonb_build_array(v_value)) THEN
        RAISE EXCEPTION 'Ongeldige keuze bij "%".', v_field->>'label';
      END IF;

    ELSIF v_type = 'checkboxes' THEN
      v_opts := coalesce(v_field->'options', '[]'::jsonb);
      IF jsonb_typeof(v_value) <> 'array' THEN
        RAISE EXCEPTION 'Ongeldige keuze bij "%".', v_field->>'label';
      END IF;
      FOR v_item IN SELECT * FROM jsonb_array_elements(v_value)
      LOOP
        IF NOT (v_opts @> jsonb_build_array(v_item)) THEN
          RAISE EXCEPTION 'Ongeldige keuze bij "%".', v_field->>'label';
        END IF;
      END LOOP;

    ELSIF v_type = 'email' THEN
      IF jsonb_typeof(v_value) <> 'string'
         OR (v_value #>> '{}') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Ongeldig e-mailadres bij "%".', v_field->>'label';
      END IF;

    ELSE -- short_text / long_text
      IF jsonb_typeof(v_value) <> 'string' THEN
        RAISE EXCEPTION 'Ongeldig antwoord bij "%".', v_field->>'label';
      END IF;
      IF length(v_value #>> '{}') > 5000 THEN
        RAISE EXCEPTION 'Antwoord bij "%" is te lang (max 5000 tekens).', v_field->>'label';
      END IF;
    END IF;

    v_clean := v_clean || jsonb_build_object(v_id, v_value);
  END LOOP;

  INSERT INTO feedback_responses (form_id, answers) VALUES (v_form.id, v_clean);
  RETURN true;
END;
$$;

-- ── Rechten ─────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.get_public_feedback_form(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_feedback_response(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_feedback_form(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_feedback_response(text, jsonb) TO anon, authenticated;

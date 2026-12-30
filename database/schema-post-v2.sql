-- #############################################################################
-- AFC Tool — volledig databaseschema (t/m v2.0.5)
--
-- Bouwt de database van nul op, met alles wat de migraties opleveren: tabellen,
-- indexen, functies, triggers, rechten, RLS en storage. Geen migraties nodig.
--
-- Uitvoeren in de Supabase SQL editor van een NIEUW, leeg project. Bestaat de
-- tabel events al, dan stopt het script zonder iets te wijzigen.
--
-- Niet in SQL te regelen, dus zelf instellen in Supabase:
--   · Authentication → Providers → Azure (Microsoft-login)
--   · Authentication → URL Configuration (adres van de tool)
--   · de API-sleutels in frontend/.env en op de server
-- Leden zijn Microsoft-accounts op @afcgent.be. Uitzonderingen en het tenant-ID
-- staan in private.afc_member_exceptions en private.afc_settings.
--
-- ACTUEEL HOUDEN: elke nieuwe migratie ook hier verwerken, en daarna in frontend/
-- 'npm run db:check' draaien. Dat meldt elk verschil met de migraties.
-- #############################################################################

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.events') IS NOT NULL THEN
    RAISE EXCEPTION 'Deze database bevat de AFC Tool al. Dit script is enkel voor een lege database.';
  END IF;
END $$;

-- #############################################################################
-- 1. Types
-- #############################################################################

CREATE TYPE public.event_type       AS ENUM ('event', 'workshop', 'project');
CREATE TYPE public.event_status     AS ENUM ('concept', 'voorbereid', 'afgerond', 'compleet');
CREATE TYPE public.spreker_rol      AS ENUM ('spreker', 'moderator', 'panellid');
CREATE TYPE public.registratie_bron AS ENUM ('tally', 'ticket_tailor', 'manueel', 'afc_ticket');

-- #############################################################################
-- 2. Afgeschermde instellingen (schema private, niet bereikbaar via de API)
-- #############################################################################

CREATE SCHEMA private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE private.afc_settings (
  id               boolean PRIMARY KEY DEFAULT true CHECK (id),
  email_domain     text    NOT NULL DEFAULT 'afcgent.be',
  -- Entra tenant-ID. Leeg = niet gecontroleerd.
  azure_tenant_id  text,
  rate_salt        text    NOT NULL DEFAULT gen_random_uuid()::text
);
INSERT INTO private.afc_settings (id) VALUES (true);

-- Personen zonder @afcgent.be-account die toch toegang moeten hebben.
CREATE TABLE private.afc_member_exceptions (
  email      text PRIMARY KEY CHECK (email = lower(email)),
  reden      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE private.rate_limits (
  bucket       text        NOT NULL,
  window_start timestamptz NOT NULL,
  hits         integer     NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, window_start)
);

ALTER TABLE private.afc_settings          ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.afc_member_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.rate_limits           ENABLE ROW LEVEL SECURITY;

-- #############################################################################
-- 3. Tabellen
-- #############################################################################

CREATE TABLE public.academic_years (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  naam        text        NOT NULL UNIQUE,
  start_datum date        NOT NULL,
  eind_datum  date        NOT NULL,
  is_huidig   boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  CHECK (eind_datum > start_datum)
);

-- Hoogstens één huidig academiejaar.
CREATE UNIQUE INDEX academic_years_huidig_unique
  ON public.academic_years (is_huidig)
  WHERE is_huidig = true;

CREATE INDEX idx_academic_years_deleted
  ON public.academic_years (deleted_at);

CREATE TABLE public.domains (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  naam       text        NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.events (
  id                     uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year_id       uuid                NOT NULL REFERENCES public.academic_years(id),
  type                   public.event_type   NOT NULL DEFAULT 'event',
  status                 public.event_status NOT NULL DEFAULT 'concept',
  is_published           boolean             NOT NULL DEFAULT false,
  titel                  text                NOT NULL,
  beschrijving_website   text,
  beschrijving_sociaal   text,
  event_datum            date,
  locatie                text,
  max_deelnemers         integer,
  deuren_open            time,
  start_tijd             time,
  einde_tijd             time,
  financieel_resultaat   numeric,
  -- AFC Ticketing
  ticket_enabled         boolean             NOT NULL DEFAULT false,
  ticket_slug            text,
  ticket_intro           text,
  ticket_description     text,
  ticket_is_open         boolean             NOT NULL DEFAULT false,
  ticket_image_path      text,
  registration_opens_at  timestamptz,
  registration_closes_at timestamptz,
  cv_required            boolean             NOT NULL DEFAULT true,
  waitlist_enabled       boolean             NOT NULL DEFAULT false,
  -- Zichtbaarheid op afcgent.be
  website_visible        boolean             NOT NULL DEFAULT false,
  website_banner_path    text,
  created_by             uuid                REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at             timestamptz         NOT NULL DEFAULT now(),
  updated_at             timestamptz         NOT NULL DEFAULT now(),
  deleted_at             timestamptz
);

CREATE UNIQUE INDEX events_ticket_slug_unique
  ON public.events (ticket_slug)
  WHERE ticket_slug IS NOT NULL;

CREATE INDEX idx_events_deleted
  ON public.events (deleted_at);

CREATE FUNCTION public.update_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER events_updated_at
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE TABLE public.event_domains (
  event_id  uuid NOT NULL REFERENCES public.events(id)  ON DELETE CASCADE,
  domain_id uuid NOT NULL REFERENCES public.domains(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, domain_id)
);

CREATE TABLE public.event_sprekers (
  id           uuid               PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid               NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  rol          public.spreker_rol NOT NULL DEFAULT 'spreker',
  naam         text               NOT NULL,
  email        text,
  telefoon     text,
  omschrijving text,
  volgorde     integer            NOT NULL DEFAULT 0,
  created_at   timestamptz        NOT NULL DEFAULT now()
);

CREATE TABLE public.event_materiaal (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id         uuid        NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  item             text        NOT NULL,
  hoeveelheid      text,
  leverancier      text,
  contact_naam     text,
  contact_email    text,
  contact_telefoon text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.registrations (
  id               uuid                    PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id         uuid                    NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  bron             public.registratie_bron NOT NULL,
  naam             text,
  voornaam         text,
  achternaam       text,
  email            text,
  -- Doelgroep en kanaal
  instelling       text,
  faculteit        text,
  study_program    text,
  studiejaar       text,
  hoe_gevonden     text,
  -- Import uit Tally en TicketTailor
  ingediend_op     timestamptz,
  ingeschreven_op  date,
  -- AFC Ticketing
  phone            text,
  extra_info       text                    DEFAULT '',
  food_preference  text,
  cv_original_name text,
  cv_path          text,
  ticket_token     text,
  ticket_code      text,
  is_waitlisted    boolean                 NOT NULL DEFAULT false,
  registered_at    timestamptz             NOT NULL DEFAULT now(),
  cancelled_at     timestamptz,
  checked_in       boolean                 NOT NULL DEFAULT false,
  checked_in_at    timestamptz
);

-- Nodig voor de TicketTailor-import, die bestaande tickets bijwerkt (upsert).
CREATE UNIQUE INDEX registrations_event_ticket_code_unique
  ON public.registrations (event_id, ticket_code);

CREATE UNIQUE INDEX registrations_ticket_token_unique
  ON public.registrations (ticket_token)
  WHERE ticket_token IS NOT NULL;

-- Eén actief AFC-ticket per e-mailadres per event.
CREATE UNIQUE INDEX registrations_event_email_active_unique
  ON public.registrations (event_id, lower(email))
  WHERE ticket_token IS NOT NULL AND cancelled_at IS NULL;

CREATE INDEX idx_registrations_event_active
  ON public.registrations (event_id)
  WHERE cancelled_at IS NULL;

-- Feedback uit v1 (CSV-import). Nieuwe feedback zit in feedback_forms/_responses.
CREATE TABLE public.feedback (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id           uuid        NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  email              text,
  schaal_1           smallint    CHECK (schaal_1 >= 1 AND schaal_1 <= 5),
  schaal_2           smallint    CHECK (schaal_2 >= 1 AND schaal_2 <= 5),
  schaal_3           smallint    CHECK (schaal_3 >= 1 AND schaal_3 <= 5),
  wat_kon_beter      text,
  favo_onderdeel     text,
  andere_opmerkingen text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.event_todos (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid        NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  tekst      text        NOT NULL,
  voltooid   boolean     NOT NULL DEFAULT false,
  volgorde   integer     NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.inventory (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  naam         text        NOT NULL,
  beschrijving text,
  eenheid      text,
  totaal_stock integer     NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Geen ON DELETE CASCADE: een event met geleend materiaal kun je niet definitief wissen.
CREATE TABLE public.event_inventory (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid        NOT NULL REFERENCES public.events(id),
  inventory_id uuid        NOT NULL REFERENCES public.inventory(id),
  hoeveelheid  integer     NOT NULL DEFAULT 1,
  teruggegeven boolean     NOT NULL DEFAULT false,
  notities     text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.event_rollen (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid        NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  naam         text        NOT NULL,
  beschrijving text,
  plaatsen     integer     NOT NULL DEFAULT 1 CHECK (plaatsen > 0),
  is_default   boolean     NOT NULL DEFAULT false,
  start_uur    time,
  eind_uur     time,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (start_uur IS NULL OR eind_uur IS NULL OR eind_uur > start_uur)
);

CREATE INDEX idx_event_rollen_event
  ON public.event_rollen (event_id);

CREATE TABLE public.event_rol_users (
  event_rol_id uuid        NOT NULL REFERENCES public.event_rollen(id) ON DELETE CASCADE,
  user_id      uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_rol_id, user_id)
);

CREATE INDEX idx_event_rol_users_user
  ON public.event_rol_users (user_id);

CREATE TABLE public.mail_log (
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

CREATE INDEX idx_mail_log_event_created
  ON public.mail_log (event_id, created_at DESC);

CREATE TABLE public.feedback_forms (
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

CREATE UNIQUE INDEX feedback_forms_slug_unique
  ON public.feedback_forms (slug);

CREATE INDEX idx_feedback_forms_event
  ON public.feedback_forms (event_id);

CREATE TABLE public.feedback_responses (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id       uuid        NOT NULL REFERENCES public.feedback_forms(id) ON DELETE CASCADE,
  -- { "<field_id>": waarde }  (tekst, getal, of array van strings bij meerkeuze)
  answers       jsonb       NOT NULL DEFAULT '{}'::jsonb,
  submitted_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT feedback_responses_answers_is_object CHECK (jsonb_typeof(answers) = 'object')
);

CREATE INDEX idx_feedback_responses_form
  ON public.feedback_responses (form_id, submitted_at DESC);

-- Views uit v1. security_invoker: de RLS van de onderliggende tabellen blijft gelden.
CREATE VIEW public.inventory_beschikbaar
WITH (security_invoker = on) AS
SELECT
  i.id,
  i.naam,
  i.eenheid,
  i.totaal_stock,
  COALESCE(sum(ei.hoeveelheid) FILTER (WHERE ei.teruggegeven = false), 0::bigint) AS uitgeleend,
  i.totaal_stock
    - COALESCE(sum(ei.hoeveelheid) FILTER (WHERE ei.teruggegeven = false), 0::bigint) AS beschikbaar
FROM public.inventory i
LEFT JOIN public.event_inventory ei ON ei.inventory_id = i.id
GROUP BY i.id;

CREATE VIEW public.events_with_registration_count
WITH (security_invoker = on) AS
SELECT
  e.id,
  e.academic_year_id,
  e.type,
  e.status,
  e.is_published,
  e.titel,
  e.beschrijving_website,
  e.beschrijving_sociaal,
  e.event_datum,
  e.locatie,
  e.max_deelnemers,
  e.deuren_open,
  e.start_tijd,
  e.einde_tijd,
  e.created_by,
  e.created_at,
  e.updated_at,
  ay.naam AS academiejaar,
  ARRAY(
    SELECT d.naam
    FROM public.event_domains ed
    JOIN public.domains d ON d.id = ed.domain_id
    WHERE ed.event_id = e.id
  ) AS domeinen,
  count(DISTINCT r.id) AS registratie_aantal,
  count(DISTINCT CASE WHEN r.checked_in = true THEN r.id ELSE NULL::uuid END) AS aanwezig_aantal,
  round(avg(
    (COALESCE(f.schaal_1::integer, 0) + COALESCE(f.schaal_2::integer, 0) + COALESCE(f.schaal_3::integer, 0))
    / NULLIF(
        CASE WHEN f.schaal_1 IS NOT NULL THEN 1 ELSE 0 END
        + CASE WHEN f.schaal_2 IS NOT NULL THEN 1 ELSE 0 END
        + CASE WHEN f.schaal_3 IS NOT NULL THEN 1 ELSE 0 END, 0)
  ), 2) AS gemiddelde_score,
  count(DISTINCT f.id) AS feedback_aantal
FROM public.events e
LEFT JOIN public.academic_years ay ON ay.id = e.academic_year_id
LEFT JOIN public.registrations r ON r.event_id = e.id
LEFT JOIN public.feedback f ON f.event_id = e.id
GROUP BY e.id, ay.naam;

-- #############################################################################
-- 4. Wie is AFC-lid?
-- #############################################################################

CREATE FUNCTION private.user_is_afc_member(p_user_id uuid)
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

CREATE FUNCTION public.is_afc_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND private.user_is_afc_member(auth.uid());
$$;

-- Namen en e-mailadressen van teamleden, enkel voor leden.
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

-- #############################################################################
-- 5. Ticketing
-- #############################################################################

CREATE FUNCTION public.get_event_ticket_status(p_event_slug text)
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

-- Inschrijven (publiek). Zet op de wachtlijst als het event vol is en die open staat.
CREATE FUNCTION public.register_afc_ticket(
  p_event_slug        text,
  p_name              text,
  p_email             text,
  p_phone             text,
  p_food_preference   text,
  p_extra_info        text,
  p_cv_original_name  text,
  p_cv_path           text,
  p_ticket_token      text,
  p_faculteit         text DEFAULT NULL,
  p_study_program     text DEFAULT NULL,
  p_studiejaar        text DEFAULT NULL,
  p_hoe_gevonden      text DEFAULT NULL,
  p_instelling        text DEFAULT NULL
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

  -- Doelgroep en kanaal zijn verplicht. Zonder p_instelling komt de aanvraag van een
  -- pagina van vóór v2.0.5, die deze velden nog niet kent. p_faculteit mag NULL zijn:
  -- niet elke instelling heeft faculteiten.
  IF p_instelling IS NOT NULL THEN
    IF trim(p_instelling) = '' THEN RAISE EXCEPTION 'Kies je onderwijsinstelling.'; END IF;
    IF trim(p_faculteit) = '' THEN RAISE EXCEPTION 'Kies je faculteit of departement.'; END IF;
    IF coalesce(trim(p_study_program), '') = '' THEN RAISE EXCEPTION 'Vul je opleiding in.'; END IF;
    IF coalesce(trim(p_studiejaar), '') = '' THEN RAISE EXCEPTION 'Kies je studiejaar.'; END IF;
    IF coalesce(trim(p_hoe_gevonden), '') = '' THEN
      RAISE EXCEPTION 'Kies hoe je ons event gevonden hebt.';
    END IF;
  END IF;
  IF greatest(length(p_instelling), length(p_faculteit), length(p_study_program),
              length(p_studiejaar), length(p_hoe_gevonden)) > 120 THEN
    RAISE EXCEPTION 'Een van je antwoorden is te lang (max 120 tekens).';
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
      ingeschreven_op  = v_now,
      instelling       = trim(p_instelling),
      faculteit        = trim(p_faculteit),
      study_program    = trim(p_study_program),
      studiejaar       = trim(p_studiejaar),
      hoe_gevonden     = trim(p_hoe_gevonden)
    WHERE id = v_cancelled_id;
  ELSE
    INSERT INTO registrations (
      event_id, bron, email, naam, phone, extra_info, food_preference,
      cv_original_name, cv_path, ticket_token, ticket_code,
      checked_in, checked_in_at, cancelled_at, is_waitlisted, registered_at, ingeschreven_op,
      instelling, faculteit, study_program, studiejaar, hoe_gevonden
    ) VALUES (
      v_event.id, 'afc_ticket', v_email, trim(p_name), trim(p_phone),
      coalesce(p_extra_info, ''), p_food_preference,
      p_cv_original_name, p_cv_path, p_ticket_token, left(p_ticket_token, 12),
      false, null, null, v_waitlisted, v_now, v_now,
      trim(p_instelling), trim(p_faculteit), trim(p_study_program), trim(p_studiejaar),
      trim(p_hoe_gevonden)
    );
  END IF;

  RETURN jsonb_build_object(
    'token',      p_ticket_token,
    'eventSlug',  v_event.ticket_slug,
    'waitlisted', v_waitlisted
  );
END;
$$;

-- Een ticketlink wordt doorgestuurd en gefotografeerd: enkel tonen wat op het ticket staat.
CREATE FUNCTION public.get_ticket_by_token(p_token text)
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

CREATE FUNCTION public.cancel_ticket_by_token(p_token text)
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

CREATE FUNCTION public.promote_waitlist_registration(p_registration_id uuid)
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

-- CV-upload: vast padformaat, event echt open, en max. 500 uploads per event per uur.
CREATE FUNCTION public.cv_upload_allowed(p_name text)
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

-- Publieke lijst voor /embed/events, /embed/workshops en /embed/projects.
CREATE FUNCTION public.get_website_wall(p_type text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', e.id,
        'type', e.type,
        'titel', e.titel,
        'event_datum', e.event_datum,
        'locatie', e.locatie,
        'ticket_slug', e.ticket_slug,
        'ticket_enabled', e.ticket_enabled,
        'ticket_is_open', e.ticket_is_open,
        'registration_opens_at', e.registration_opens_at,
        'registration_closes_at', e.registration_closes_at,
        'ticket_image_path', e.ticket_image_path,
        'website_banner_path', e.website_banner_path
      )
      ORDER BY e.event_datum DESC NULLS LAST, e.titel
    ),
    '[]'::jsonb
  )
  FROM public.events e
  WHERE e.deleted_at IS NULL
    AND e.website_visible = true
    AND p_type IN ('event', 'workshop', 'project')
    AND e.type::text = p_type;
$$;

-- #############################################################################
-- 6. Feedbackformulieren
-- #############################################################################

-- Geeft { status: 'open' | 'closed' | 'not_found', form?: {...} }.
CREATE FUNCTION public.get_public_feedback_form(p_slug text)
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

-- Bewaart enkel gekende velden en controleert ze per type.
CREATE FUNCTION public.submit_feedback_response(p_slug text, p_answers jsonb)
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

-- #############################################################################
-- 7. Publieke invoer begrenzen
-- #############################################################################

-- Telt per actie en per IP-adres. Bewaart enkel een gezouten hash van het IP, max. 1 dag.
CREATE FUNCTION private.enforce_rate_limit(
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
CREATE FUNCTION private.is_public_request()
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

CREATE FUNCTION private.guard_public_registration()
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

CREATE TRIGGER guard_public_registration
  BEFORE INSERT OR UPDATE OF naam, email, phone, extra_info, food_preference,
                             cv_original_name, cv_path, ticket_token
  ON public.registrations
  FOR EACH ROW EXECUTE FUNCTION private.guard_public_registration();

CREATE FUNCTION private.guard_public_feedback()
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

CREATE TRIGGER guard_public_feedback
  BEFORE INSERT ON public.feedback_responses
  FOR EACH ROW EXECUTE FUNCTION private.guard_public_feedback();

-- #############################################################################
-- 8. Row Level Security
-- #############################################################################

-- Bezoekers zien enkel events met ticketing; verder verloopt alles via functies.
CREATE POLICY "Public can view ticket-enabled events"
  ON public.events FOR SELECT TO anon
  USING (deleted_at IS NULL AND ticket_enabled = true);

CREATE POLICY "Authenticated full access events"
  ON public.events FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Authenticated manage registrations"
  ON public.registrations FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Authenticated read mail_log"
  ON public.mail_log FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated insert own mail_log"
  ON public.mail_log FOR INSERT TO authenticated WITH CHECK (sent_by = auth.uid());

CREATE POLICY "Authenticated full feedback_forms"
  ON public.feedback_forms FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Authenticated read feedback_responses"
  ON public.feedback_responses FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated delete feedback_responses"
  ON public.feedback_responses FOR DELETE TO authenticated USING (true);

-- Regels uit v1. Ze lijken ruim, maar de ledenpoort hieronder geldt er altijd bovenop.
CREATE POLICY "Authenticated: read events"
  ON public.events FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated: insert events"
  ON public.events FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY "Authenticated users can update events"
  ON public.events FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can delete events"
  ON public.events FOR DELETE TO authenticated USING (true);

CREATE POLICY "Authenticated: read registrations"
  ON public.registrations FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated: insert registrations"
  ON public.registrations FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Authenticated: read academic_years"
  ON public.academic_years FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert academic_years"
  ON public.academic_years FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update academic_years"
  ON public.academic_years FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "academic_years_delete_authenticated"
  ON public.academic_years FOR DELETE TO authenticated USING (true);

CREATE POLICY "Authenticated: read domains"
  ON public.domains FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated: insert domains"
  ON public.domains FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Authenticated: read event_domains"
  ON public.event_domains FOR SELECT TO authenticated USING (true);
CREATE POLICY "event_domains_manage_authenticated"
  ON public.event_domains FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Authenticated: read event_sprekers"
  ON public.event_sprekers FOR SELECT TO authenticated USING (true);
CREATE POLICY "event_sprekers_manage_authenticated"
  ON public.event_sprekers FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Authenticated: read event_materiaal"
  ON public.event_materiaal FOR SELECT TO authenticated USING (true);
CREATE POLICY "event_materiaal_manage_authenticated"
  ON public.event_materiaal FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Authenticated: read feedback"
  ON public.feedback FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated: insert feedback"
  ON public.feedback FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Authenticated users can manage todos"
  ON public.event_todos FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can manage inventory"
  ON public.inventory FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can manage event_inventory"
  ON public.event_inventory FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "event_rollen_select_authenticated"
  ON public.event_rollen FOR SELECT TO authenticated USING (true);
CREATE POLICY "event_rollen_manage_authenticated"
  ON public.event_rollen FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Je schrijft enkel jezelf in voor een rol. Uitschrijven kan ook door wie het event aanmaakte.
CREATE POLICY "event_rol_users_select_authenticated"
  ON public.event_rol_users FOR SELECT TO authenticated USING (true);
CREATE POLICY "event_rol_users_insert_self"
  ON public.event_rol_users FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "event_rol_users_delete_self_or_owner"
  ON public.event_rol_users FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.event_rollen r
      JOIN public.events e ON e.id = r.event_id
      WHERE r.id = event_rol_users.event_rol_id AND e.created_by = auth.uid()
    )
  );

-- Op elke tabel: RLS aan, met een ledenpoort bovenop alle regels hierboven.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
    EXECUTE format(
      'CREATE POLICY "AFC member gate" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING ((SELECT public.is_afc_member())) WITH CHECK ((SELECT public.is_afc_member()))',
      t.relname);
  END LOOP;
END $$;

-- #############################################################################
-- 9. Storage
-- #############################################################################

-- CV's: privé, enkel PDF, max. 15 MB. Eventafbeeldingen: publiek per URL, max. 8 MB.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('ticket-cvs',    'ticket-cvs',    false, 15728640, ARRAY['application/pdf']),
  ('ticket-images', 'ticket-images', true,  8388608,  ARRAY['image/jpeg', 'image/png', 'image/webp']);

CREATE POLICY "Anon upload ticket cvs"
  ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'ticket-cvs' AND public.cv_upload_allowed(name));
CREATE POLICY "Authenticated read ticket cvs"
  ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'ticket-cvs');
CREATE POLICY "Authenticated delete ticket cvs"
  ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'ticket-cvs');

CREATE POLICY "Authenticated read ticket images"
  ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'ticket-images');
CREATE POLICY "Authenticated upload ticket images"
  ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'ticket-images');
CREATE POLICY "Authenticated update ticket images"
  ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'ticket-images');
CREATE POLICY "Authenticated delete ticket images"
  ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'ticket-images');

-- Ledenpoort bovenop de regels voor deze twee buckets.
CREATE POLICY "AFC member gate"
  ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING (bucket_id NOT IN ('ticket-cvs', 'ticket-images') OR (SELECT public.is_afc_member()))
  WITH CHECK (bucket_id NOT IN ('ticket-cvs', 'ticket-images') OR (SELECT public.is_afc_member()));

-- #############################################################################
-- 10. Rechten
-- #############################################################################

-- Anoniem krijgt geen enkel tabelrecht, behalve op de publieke kolommen van events.
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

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

-- Functies: enkel deze lijst is publiek, de rest is voor ingelogde gebruikers.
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

NOTIFY pgrst, 'reload schema';

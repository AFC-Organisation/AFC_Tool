-- v2.0.5: instelling, faculteit, opleiding, studiejaar en kanaal bij inschrijven via AFC Ticketing.
-- Uitvoeren in de Supabase SQL editor, VÓÓR de deploy. De oude inschrijfpagina
-- blijft werken tot de nieuwe online staat. Mag meermaals gedraaid worden.
-- Heb je een eerdere versie van dit bestand gedraaid? Draai het dan opnieuw.

BEGIN;

ALTER TABLE public.registrations ADD COLUMN IF NOT EXISTS instelling text;

-- Oude versies moeten weg: twee varianten naast elkaar zijn dubbelzinnig voor de API.
DROP FUNCTION IF EXISTS public.register_afc_ticket(text, text, text, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.register_afc_ticket(
  text, text, text, text, text, text, text, text, text, text, text, text, text
);

CREATE OR REPLACE FUNCTION public.register_afc_ticket(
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

REVOKE ALL ON FUNCTION public.register_afc_ticket(
  text, text, text, text, text, text, text, text, text, text, text, text, text, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_afc_ticket(
  text, text, text, text, text, text, text, text, text, text, text, text, text, text
) TO anon, authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

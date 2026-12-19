-- WARNING: This schema is for context only and is not meant to be run.
-- Table order and constraints may not be valid for execution.

CREATE TABLE public.academic_years (
  deleted_at timestamp with time zone,
  naam text NOT NULL UNIQUE,
  start_datum date NOT NULL,
  eind_datum date NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_huidig boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT academic_years_pkey PRIMARY KEY (id)
);
CREATE TABLE public.domains (
  naam text NOT NULL UNIQUE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT domains_pkey PRIMARY KEY (id)
);
CREATE TABLE public.events (
  financieel_resultaat numeric,
  deleted_at timestamp with time zone,
  ticket_enabled boolean NOT NULL DEFAULT false,
  ticket_slug text,
  ticket_intro text,
  ticket_description text,
  ticket_is_open boolean NOT NULL DEFAULT false,
  registration_opens_at timestamp with time zone,
  registration_closes_at timestamp with time zone,
  ticket_image_path text,
  cv_required boolean NOT NULL DEFAULT true,
  waitlist_enabled boolean NOT NULL DEFAULT false,
  academic_year_id uuid NOT NULL,
  titel text NOT NULL,
  beschrijving_website text,
  beschrijving_sociaal text,
  event_datum date,
  locatie text,
  max_deelnemers integer,
  deuren_open time without time zone,
  start_tijd time without time zone,
  einde_tijd time without time zone,
  created_by uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  type USER-DEFINED NOT NULL DEFAULT 'event'::event_type,
  status USER-DEFINED NOT NULL DEFAULT 'concept'::event_status,
  is_published boolean NOT NULL DEFAULT false,
  website_visible boolean NOT NULL DEFAULT false,
  website_banner_path text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT events_pkey PRIMARY KEY (id),
  CONSTRAINT events_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id),
  CONSTRAINT events_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id)
);
CREATE TABLE public.event_domains (
  event_id uuid NOT NULL,
  domain_id uuid NOT NULL,
  CONSTRAINT event_domains_pkey PRIMARY KEY (event_id, domain_id),
  CONSTRAINT event_domains_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id),
  CONSTRAINT event_domains_domain_id_fkey FOREIGN KEY (domain_id) REFERENCES public.domains(id)
);
CREATE TABLE public.event_sprekers (
  event_id uuid NOT NULL,
  naam text NOT NULL,
  email text,
  telefoon text,
  omschrijving text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  rol USER-DEFINED NOT NULL DEFAULT 'spreker'::spreker_rol,
  volgorde integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT event_sprekers_pkey PRIMARY KEY (id),
  CONSTRAINT event_sprekers_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.event_materiaal (
  event_id uuid NOT NULL,
  item text NOT NULL,
  hoeveelheid text,
  leverancier text,
  contact_naam text,
  contact_email text,
  contact_telefoon text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT event_materiaal_pkey PRIMARY KEY (id),
  CONSTRAINT event_materiaal_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.registrations (
  phone text,
  extra_info text DEFAULT ''::text,
  food_preference text,
  cv_original_name text,
  cv_path text,
  ticket_token text,
  checked_in_at timestamp with time zone,
  cancelled_at timestamp with time zone,
  is_waitlisted boolean NOT NULL DEFAULT false,
  event_id uuid NOT NULL,
  bron USER-DEFINED NOT NULL,
  email text,
  faculteit text,
  hoe_gevonden text,
  voornaam text,
  achternaam text,
  studiejaar text,
  ingediend_op timestamp with time zone,
  naam text,
  ingeschreven_op date,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  checked_in boolean NOT NULL DEFAULT false,
  registered_at timestamp with time zone NOT NULL DEFAULT now(),
  ticket_code text,
  study_program text,
  CONSTRAINT registrations_pkey PRIMARY KEY (id),
  CONSTRAINT registrations_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.feedback (
  event_id uuid NOT NULL,
  email text,
  schaal_1 smallint CHECK (schaal_1 >= 1 AND schaal_1 <= 5),
  schaal_2 smallint CHECK (schaal_2 >= 1 AND schaal_2 <= 5),
  schaal_3 smallint CHECK (schaal_3 >= 1 AND schaal_3 <= 5),
  wat_kon_beter text,
  favo_onderdeel text,
  andere_opmerkingen text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT feedback_pkey PRIMARY KEY (id),
  CONSTRAINT feedback_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.event_todos (
  event_id uuid NOT NULL,
  tekst text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  voltooid boolean NOT NULL DEFAULT false,
  volgorde integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT event_todos_pkey PRIMARY KEY (id),
  CONSTRAINT event_todos_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.inventory (
  naam text NOT NULL,
  beschrijving text,
  eenheid text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  totaal_stock integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT inventory_pkey PRIMARY KEY (id)
);
CREATE TABLE public.event_inventory (
  event_id uuid NOT NULL,
  inventory_id uuid NOT NULL,
  notities text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  hoeveelheid integer NOT NULL DEFAULT 1,
  teruggegeven boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT event_inventory_pkey PRIMARY KEY (id),
  CONSTRAINT event_inventory_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id),
  CONSTRAINT event_inventory_inventory_id_fkey FOREIGN KEY (inventory_id) REFERENCES public.inventory(id)
);
CREATE TABLE public.event_rollen (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  naam text NOT NULL,
  beschrijving text,
  plaatsen integer NOT NULL DEFAULT 1 CHECK (plaatsen > 0),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  is_default boolean NOT NULL DEFAULT false,
  start_uur time without time zone,
  eind_uur time without time zone,
  CONSTRAINT event_rollen_pkey PRIMARY KEY (id),
  CONSTRAINT event_rollen_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.event_rol_users (
  event_rol_id uuid NOT NULL,
  user_id uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT event_rol_users_pkey PRIMARY KEY (event_rol_id, user_id),
  CONSTRAINT event_rol_users_event_rol_id_fkey FOREIGN KEY (event_rol_id) REFERENCES public.event_rollen(id),
  CONSTRAINT event_rol_users_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id)
);
CREATE TABLE public._afc_migration_backup (
  key text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT _afc_migration_backup_pkey PRIMARY KEY (key)
);
CREATE TABLE public.mail_log (
  sent_count integer NOT NULL DEFAULT 0,
  event_id uuid NOT NULL,
  audience text NOT NULL CHECK (audience = ANY (ARRAY['confirmed'::text, 'waitlist'::text])),
  subject text NOT NULL,
  html text NOT NULL,
  sent_by uuid,
  sent_by_email text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  sources ARRAY NOT NULL DEFAULT '{}'::text[],
  failed_count integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT mail_log_pkey PRIMARY KEY (id),
  CONSTRAINT mail_log_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id),
  CONSTRAINT mail_log_sent_by_fkey FOREIGN KEY (sent_by) REFERENCES auth.users(id)
);
CREATE TABLE public.feedback_forms (
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text),
  titel text NOT NULL,
  beschrijving text,
  event_id uuid,
  closes_at timestamp with time zone NOT NULL,
  bedankt_tekst text,
  created_by uuid,
  deleted_at timestamp with time zone,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  fields jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(fields) = 'array'::text),
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT feedback_forms_pkey PRIMARY KEY (id),
  CONSTRAINT feedback_forms_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id),
  CONSTRAINT feedback_forms_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id)
);
CREATE TABLE public.feedback_responses (
  form_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  answers jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object'::text),
  submitted_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT feedback_responses_pkey PRIMARY KEY (id),
  CONSTRAINT feedback_responses_form_id_fkey FOREIGN KEY (form_id) REFERENCES public.feedback_forms(id)
);
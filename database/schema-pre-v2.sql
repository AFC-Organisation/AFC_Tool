-- WARNING: This schema is for context only and is not meant to be run.
-- Table order and constraints may not be valid for execution.

CREATE TABLE public.academic_years (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  naam text NOT NULL UNIQUE,
  start_datum date NOT NULL,
  eind_datum date NOT NULL,
  is_huidig boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  deleted_at timestamp with time zone,
  CONSTRAINT academic_years_pkey PRIMARY KEY (id)
);
CREATE TABLE public.domains (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  naam text NOT NULL UNIQUE,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT domains_pkey PRIMARY KEY (id)
);
CREATE TABLE public.events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  academic_year_id uuid NOT NULL,
  type USER-DEFINED NOT NULL DEFAULT 'event'::event_type,
  status USER-DEFINED NOT NULL DEFAULT 'concept'::event_status,
  is_published boolean NOT NULL DEFAULT false,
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
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  financieel_resultaat numeric,
  deleted_at timestamp with time zone,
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
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  rol USER-DEFINED NOT NULL DEFAULT 'spreker'::spreker_rol,
  naam text NOT NULL,
  email text,
  telefoon text,
  omschrijving text,
  volgorde integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT event_sprekers_pkey PRIMARY KEY (id),
  CONSTRAINT event_sprekers_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.event_materiaal (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  item text NOT NULL,
  hoeveelheid text,
  leverancier text,
  contact_naam text,
  contact_email text,
  contact_telefoon text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT event_materiaal_pkey PRIMARY KEY (id),
  CONSTRAINT event_materiaal_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.registrations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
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
  checked_in boolean NOT NULL DEFAULT false,
  registered_at timestamp with time zone NOT NULL DEFAULT now(),
  ticket_code text,
  study_program text,
  CONSTRAINT registrations_pkey PRIMARY KEY (id),
  CONSTRAINT registrations_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.feedback (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  email text,
  schaal_1 smallint CHECK (schaal_1 >= 1 AND schaal_1 <= 5),
  schaal_2 smallint CHECK (schaal_2 >= 1 AND schaal_2 <= 5),
  schaal_3 smallint CHECK (schaal_3 >= 1 AND schaal_3 <= 5),
  wat_kon_beter text,
  favo_onderdeel text,
  andere_opmerkingen text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT feedback_pkey PRIMARY KEY (id),
  CONSTRAINT feedback_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.event_todos (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  tekst text NOT NULL,
  voltooid boolean NOT NULL DEFAULT false,
  volgorde integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT event_todos_pkey PRIMARY KEY (id),
  CONSTRAINT event_todos_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id)
);
CREATE TABLE public.inventory (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  naam text NOT NULL,
  beschrijving text,
  totaal_stock integer NOT NULL DEFAULT 0,
  eenheid text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT inventory_pkey PRIMARY KEY (id)
);
CREATE TABLE public.event_inventory (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  inventory_id uuid NOT NULL,
  hoeveelheid integer NOT NULL DEFAULT 1,
  teruggegeven boolean NOT NULL DEFAULT false,
  notities text,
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
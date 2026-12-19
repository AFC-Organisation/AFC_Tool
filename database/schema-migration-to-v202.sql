-- Zichtbaarheid op afcgent.be (iframe memory wall).
-- Uitvoeren in de Supabase SQL editor.

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS website_visible boolean NOT NULL DEFAULT false;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS website_banner_path text;

-- Publieke lijst voor /embed/events, /embed/workshops en /embed/projects.
-- Geeft enkel weergavevelden terug, zodat de rest van de event-rij
-- (financieel resultaat, e.d.) niet publiek wordt.
CREATE OR REPLACE FUNCTION public.get_website_wall(p_type text)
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

REVOKE ALL ON FUNCTION public.get_website_wall(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_website_wall(text) TO anon, authenticated;

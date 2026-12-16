--- Voegt de column toe voor ticket_description

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS ticket_description text;

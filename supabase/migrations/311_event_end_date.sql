-- Multi-day events (workshops, kickoff): the last day of the event. NULL means a one-day event.
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS end_date timestamptz;

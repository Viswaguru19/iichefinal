-- Portal notifications send related_id (used to build in-app links); the live table predates it.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS related_id TEXT;
NOTIFY pgrst, 'reload schema';

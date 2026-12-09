-- Who sits on each interview panel, stored per applicant year.

ALTER TABLE public.hiring_settings
  ADD COLUMN IF NOT EXISTS interview_panels jsonb NOT NULL DEFAULT '{}'::jsonb;

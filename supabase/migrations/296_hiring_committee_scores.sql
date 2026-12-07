-- Marks for each wing an applicant is graded on, keyed by committee id.

ALTER TABLE public.hiring_applications
  ADD COLUMN IF NOT EXISTS committee_scores jsonb NOT NULL DEFAULT '{}'::jsonb;

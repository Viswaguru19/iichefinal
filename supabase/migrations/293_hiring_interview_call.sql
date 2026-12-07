-- Remember the last interview call sent to an applicant.

ALTER TABLE public.hiring_applications
  ADD COLUMN IF NOT EXISTS interview_call jsonb;

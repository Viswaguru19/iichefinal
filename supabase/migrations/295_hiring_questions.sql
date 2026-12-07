-- Interview questions belong to a wing. The ones actually asked are stored on the application.

CREATE TABLE IF NOT EXISTS public.hiring_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  committee_id uuid NOT NULL REFERENCES public.committees(id) ON DELETE CASCADE,
  prompt text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.hiring_questions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hiring_questions_select ON public.hiring_questions;
CREATE POLICY hiring_questions_select ON public.hiring_questions
  FOR SELECT USING (public.can_access_hiring(auth.uid()));

DROP POLICY IF EXISTS hiring_questions_insert ON public.hiring_questions;
CREATE POLICY hiring_questions_insert ON public.hiring_questions
  FOR INSERT WITH CHECK (public.can_access_hiring(auth.uid()));

DROP POLICY IF EXISTS hiring_questions_update ON public.hiring_questions;
CREATE POLICY hiring_questions_update ON public.hiring_questions
  FOR UPDATE
  USING (public.can_access_hiring(auth.uid()))
  WITH CHECK (public.can_access_hiring(auth.uid()));

DROP POLICY IF EXISTS hiring_questions_delete ON public.hiring_questions;
CREATE POLICY hiring_questions_delete ON public.hiring_questions
  FOR DELETE USING (public.can_access_hiring(auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hiring_questions TO authenticated, service_role;

ALTER TABLE public.hiring_applications
  ADD COLUMN IF NOT EXISTS asked_question_ids jsonb NOT NULL DEFAULT '[]'::jsonb;

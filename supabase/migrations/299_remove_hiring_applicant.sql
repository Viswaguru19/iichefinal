-- Take an applicant off the hiring board and off the wing they were allotted to.
-- The row stays so the form import does not add them again.

ALTER TABLE public.hiring_applications
  ADD COLUMN IF NOT EXISTS removed_at timestamptz;

ALTER TABLE public.hiring_applications DROP CONSTRAINT IF EXISTS hiring_applications_status_check;
ALTER TABLE public.hiring_applications
  ADD CONSTRAINT hiring_applications_status_check
  CHECK (status = ANY (ARRAY['pending'::text, 'shortlisted'::text, 'interview'::text, 'selected'::text, 'rejected'::text, 'removed'::text]));

CREATE OR REPLACE FUNCTION public.remove_hiring_applicant(p_application_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app public.hiring_applications%ROWTYPE;
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN json_build_object('ok', false, 'error', 'not_authenticated');
  END IF;

  IF NOT public.can_access_hiring(v_uid) THEN
    RETURN json_build_object('ok', false, 'error', 'forbidden');
  END IF;

  SELECT * INTO v_app FROM public.hiring_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'not_found');
  END IF;

  IF v_app.applicant_user_id IS NOT NULL AND v_app.selected_committee_id IS NOT NULL THEN
    DELETE FROM public.committee_members
    WHERE user_id = v_app.applicant_user_id
      AND committee_id = v_app.selected_committee_id
      AND position = 'member';
  END IF;

  UPDATE public.hiring_applications
  SET status = 'removed',
      selected_committee_id = NULL,
      removed_at = now(),
      updated_at = now()
  WHERE id = p_application_id;

  RETURN json_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.remove_hiring_applicant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_hiring_applicant(uuid) TO authenticated, service_role;

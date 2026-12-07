-- 2nd-year wing hiring: import the existing form applications and store interview marks.

ALTER TABLE public.hiring_applications
  ADD COLUMN IF NOT EXISTS form_response_id uuid UNIQUE REFERENCES public.form_responses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS roll_number text,
  ADD COLUMN IF NOT EXISTS cgpa text,
  ADD COLUMN IF NOT EXISTS arrears text,
  ADD COLUMN IF NOT EXISTS disciplinary text,
  ADD COLUMN IF NOT EXISTS application_file text,
  ADD COLUMN IF NOT EXISTS rubric jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS interview_notes text;

ALTER TABLE public.hiring_applications ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE public.hiring_applications ALTER COLUMN resume DROP NOT NULL;
ALTER TABLE public.hiring_applications ALTER COLUMN cover_letter DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_second_year_hiring_applications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_form uuid := '0e01807c-85ae-46a7-aa7e-53eb2a33068f';
  v_n integer := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_manage_hiring_toggle(auth.uid()) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;

  INSERT INTO public.hiring_applications (
    form_response_id, name, email, phone, resume, cover_letter,
    year_of_study, roll_number, cgpa, arrears, disciplinary,
    application_file, status
  )
  SELECT
    fr.id,
    COALESCE(NULLIF(trim(fr.responses->>'Name'), ''), 'Applicant'),
    COALESCE(NULLIF(trim(fr.responses->>'Roll Number (Ex : CHE25001)'), ''), fr.id::text),
    NULL,
    NULLIF(trim(fr.responses->>'Submit your Application here↓'), ''),
    'Imported from the 2nd-year hiring form',
    '2nd year',
    NULLIF(trim(fr.responses->>'Roll Number (Ex : CHE25001)'), ''),
    NULLIF(trim(fr.responses->>'Current CGPA'), ''),
    NULLIF(trim(fr.responses->>'No of arrears'), ''),
    NULLIF(trim(fr.responses->>'History of Disciplinary actions'), ''),
    NULLIF(trim(fr.responses->>'Submit your Application here↓'), ''),
    'interview'
  FROM public.form_responses fr
  WHERE fr.form_id = v_form
    AND COALESCE(fr.is_test, false) = false
    AND NOT EXISTS (
      SELECT 1 FROM public.hiring_applications ha WHERE ha.form_response_id = fr.id
    );

  GET DIAGNOSTICS v_n = ROW_COUNT;

  UPDATE public.hiring_applications ha
  SET
    preference_1_id = COALESCE(ha.preference_1_id, c1.id),
    preference_2_id = COALESCE(ha.preference_2_id, c2.id),
    preference_3_id = COALESCE(ha.preference_3_id, c3.id)
  FROM public.form_responses fr
  LEFT JOIN public.committees c1
    ON c1.active = true AND lower(c1.name) = lower(trim(fr.responses->>'First wing preference'))
  LEFT JOIN public.committees c2
    ON c2.active = true AND lower(c2.name) = lower(trim(fr.responses->>'Second wing preference'))
  LEFT JOIN public.committees c3
    ON c3.active = true AND lower(c3.name) = lower(trim(fr.responses->>'Third wing preference'))
  WHERE ha.form_response_id = fr.id;

  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_second_year_hiring_applications() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_second_year_hiring_applications() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sync_second_year_hiring_applications() TO service_role;

SELECT public.sync_second_year_hiring_applications();

UPDATE public.hiring_settings SET is_active = true, updated_at = now();

INSERT INTO public.hiring_positions (
  title, description, requirements, is_open, is_system_generated, hiring_year
)
SELECT
  '2nd year wing recruitment',
  'Second-year recruitment for AIChE & IIChE wings. Each applicant chooses three wings in order of preference and is interviewed against the rubric.',
  'Open to 2nd years. Choose three different wing preferences.',
  true,
  true,
  2026
WHERE NOT EXISTS (SELECT 1 FROM public.hiring_positions WHERE is_system_generated = true);

UPDATE public.hiring_positions
SET is_open = true,
    hiring_year = 2026,
    title = '2nd year wing recruitment',
    description = 'Second-year recruitment for AIChE & IIChE wings. Each applicant chooses three wings in order of preference and is interviewed against the rubric.',
    requirements = 'Open to 2nd years. Choose three different wing preferences.',
    updated_at = now()
WHERE is_system_generated = true;

CREATE OR REPLACE FUNCTION public.allot_hiring_application(p_application_id uuid, p_committee_id uuid)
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

  SELECT * INTO v_app FROM public.hiring_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'not_found');
  END IF;

  IF p_committee_id IS DISTINCT FROM v_app.preference_1_id
     AND p_committee_id IS DISTINCT FROM v_app.preference_2_id
     AND p_committee_id IS DISTINCT FROM v_app.preference_3_id THEN
    RETURN json_build_object('ok', false, 'error', 'Choose one of their three wing preferences');
  END IF;

  IF NOT (
    public.can_manage_hiring_toggle(v_uid)
    OR EXISTS (
      SELECT 1 FROM public.committee_members cm
      WHERE cm.user_id = v_uid
        AND cm.committee_id = p_committee_id
        AND cm.position IN ('head', 'co_head')
    )
  ) THEN
    RETURN json_build_object('ok', false, 'error', 'forbidden');
  END IF;

  UPDATE public.hiring_applications
  SET status = 'selected',
      selected_committee_id = p_committee_id,
      updated_at = now()
  WHERE id = p_application_id;

  IF v_app.applicant_user_id IS NOT NULL THEN
    UPDATE public.profiles
    SET hiring_portal_only = false,
        approved = true
    WHERE id = v_app.applicant_user_id;

    INSERT INTO public.committee_members (user_id, committee_id, position)
    VALUES (v_app.applicant_user_id, p_committee_id, 'member')
    ON CONFLICT (user_id, committee_id)
    DO UPDATE SET position = EXCLUDED.position;
  END IF;

  RETURN json_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.allot_hiring_application(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.allot_hiring_application(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.allot_hiring_application(uuid, uuid) TO service_role;

UPDATE public.forms
SET fields = fields || jsonb_build_array(
  jsonb_build_object(
    'id', 'f_wing_pref_1', 'label', 'First wing preference', 'options',
    jsonb_build_array(
      'Multimedia and Content Creation Wing',
      'Public Relations and Human Resources Wing',
      'Research and Development Wing',
      'Event and Logistics Wing',
      'K-12 and Industrial Relations Wing',
      'Documentation and Communications Wing',
      'Web Development Wing',
      'Liaison'
    ),
    'page_id', 'p_5jjig1tj', 'required', true, 'field_type', 'dropdown',
    'validation', '{}'::jsonb, 'description', 'Choose three different wings.', 'order_index', 7
  ),
  jsonb_build_object(
    'id', 'f_wing_pref_2', 'label', 'Second wing preference', 'options',
    jsonb_build_array(
      'Multimedia and Content Creation Wing',
      'Public Relations and Human Resources Wing',
      'Research and Development Wing',
      'Event and Logistics Wing',
      'K-12 and Industrial Relations Wing',
      'Documentation and Communications Wing',
      'Web Development Wing',
      'Liaison'
    ),
    'page_id', 'p_5jjig1tj', 'required', true, 'field_type', 'dropdown',
    'validation', '{}'::jsonb, 'description', '', 'order_index', 8
  ),
  jsonb_build_object(
    'id', 'f_wing_pref_3', 'label', 'Third wing preference', 'options',
    jsonb_build_array(
      'Multimedia and Content Creation Wing',
      'Public Relations and Human Resources Wing',
      'Research and Development Wing',
      'Event and Logistics Wing',
      'K-12 and Industrial Relations Wing',
      'Documentation and Communications Wing',
      'Web Development Wing',
      'Liaison'
    ),
    'page_id', 'p_5jjig1tj', 'required', true, 'field_type', 'dropdown',
    'validation', '{}'::jsonb, 'description', '', 'order_index', 9
  )
)
WHERE id = '0e01807c-85ae-46a7-aa7e-53eb2a33068f'
  AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(fields) f WHERE f->>'label' = 'First wing preference'
  );

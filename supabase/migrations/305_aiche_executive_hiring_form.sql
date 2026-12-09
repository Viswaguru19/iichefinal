-- Pull the AIChE executive hiring form into the hiring tab. 2nd-year applications stay.

CREATE OR REPLACE FUNCTION public.sync_aiche_executive_hiring_applications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_form uuid := '78db4db1-752d-4557-a42a-51ab97ccb2c4';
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
    COALESCE(NULLIF(trim(fr.responses->>'Roll Number (Ex : CHE24001)'), ''), fr.id::text),
    NULL,
    NULLIF(trim(fr.responses->>'Submit your Application here↓'), ''),
    'Imported from the AIChE executive hiring form',
    'AIChE executive',
    NULLIF(trim(fr.responses->>'Roll Number (Ex : CHE24001)'), ''),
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
  WHERE ha.form_response_id = fr.id
    AND fr.form_id = v_form;

  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_aiche_executive_hiring_applications() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_aiche_executive_hiring_applications() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sync_aiche_executive_hiring_applications() TO service_role;

CREATE OR REPLACE FUNCTION public.allot_hiring_application(p_application_id uuid, p_committee_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_app public.hiring_applications%ROWTYPE;
  v_uid uuid := auth.uid();
  v_executive boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN json_build_object('ok', false, 'error', 'not_authenticated');
  END IF;

  SELECT * INTO v_app FROM public.hiring_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'not_found');
  END IF;

  IF NOT public.can_access_hiring(v_uid) THEN
    RETURN json_build_object('ok', false, 'error', 'forbidden');
  END IF;

  IF p_committee_id IS DISTINCT FROM v_app.preference_1_id
     AND p_committee_id IS DISTINCT FROM v_app.preference_2_id
     AND p_committee_id IS DISTINCT FROM v_app.preference_3_id THEN
    RETURN json_build_object('ok', false, 'error', 'Choose one of their three wing preferences');
  END IF;

  UPDATE public.hiring_applications
  SET status = 'selected',
      selected_committee_id = p_committee_id,
      updated_at = now()
  WHERE id = p_application_id;

  v_executive := lower(coalesce(v_app.year_of_study, '')) = 'aiche executive';

  IF v_app.applicant_user_id IS NOT NULL THEN
    UPDATE public.profiles
    SET hiring_portal_only = false,
        approved = true,
        society = CASE WHEN v_executive THEN 'aiche' ELSE 'iiche' END
    WHERE id = v_app.applicant_user_id;

    INSERT INTO public.committee_members (committee_id, user_id, position)
    VALUES (p_committee_id, v_app.applicant_user_id, CASE WHEN v_executive THEN 'head' ELSE 'member' END)
    ON CONFLICT (committee_id, user_id) DO UPDATE
      SET position = CASE
        WHEN v_executive THEN 'head'
        WHEN public.committee_members.position IN ('head', 'co_head') THEN public.committee_members.position
        ELSE 'member'
      END;
  END IF;

  RETURN json_build_object('ok', true);
END;
$function$;

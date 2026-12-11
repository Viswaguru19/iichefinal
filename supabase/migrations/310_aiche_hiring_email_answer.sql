-- The AIChE executive hiring form asks for an email; store it so the hiring mails reach the applicant.

CREATE OR REPLACE FUNCTION public.hiring_answer_email(p_responses jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lower(trim(value))
  FROM jsonb_each_text(COALESCE(p_responses, '{}'::jsonb))
  WHERE key ~* '^\s*e-?mail'
    AND trim(value) ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
  ORDER BY key
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.sync_aiche_executive_hiring_applications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
    COALESCE(
      public.hiring_answer_email(fr.responses),
      NULLIF(trim(fr.responses->>'Roll Number (Ex : CHE24001)'), ''),
      fr.id::text
    ),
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
  SET email = public.hiring_answer_email(fr.responses)
  FROM public.form_responses fr
  WHERE ha.form_response_id = fr.id
    AND fr.form_id = v_form
    AND COALESCE(ha.email, '') !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
    AND public.hiring_answer_email(fr.responses) IS NOT NULL;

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
$function$;

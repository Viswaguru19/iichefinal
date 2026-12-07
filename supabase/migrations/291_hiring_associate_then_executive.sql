-- Hired members are IIChE Associates. A later year moves those earlier hires to AIChE Executives.
-- Super admins and secretaries can manage hiring even when is_admin is not set.

CREATE OR REPLACE FUNCTION public.can_manage_hiring_toggle(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles p
    WHERE p.id = p_uid
      AND (
        p.is_admin IS TRUE
        OR p.is_faculty IS TRUE
        OR p.executive_role IS NOT NULL
        OR p.role::text IN ('admin', 'faculty_advisor', 'super_admin', 'secretary')
      )
  )
  OR EXISTS (
    SELECT 1
    FROM committee_members cm
    JOIN committees c ON c.id = cm.committee_id
    WHERE cm.user_id = p_uid
      AND (
        (LOWER(TRIM(c.name)) LIKE '%social%' AND LOWER(TRIM(c.name)) LIKE '%environment%')
        OR LOWER(TRIM(c.name)) LIKE '%hr committee%'
      )
  );
$$;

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
        approved = true,
        society = 'iiche'
    WHERE id = v_app.applicant_user_id;

    INSERT INTO public.committee_members (user_id, committee_id, position)
    VALUES (v_app.applicant_user_id, p_committee_id, 'member')
    ON CONFLICT (user_id, committee_id)
    DO UPDATE SET position = EXCLUDED.position;
  END IF;

  RETURN json_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.promote_hired_associates_to_executives()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.can_manage_hiring_toggle(v_uid) THEN
    RETURN json_build_object('ok', false, 'error', 'forbidden');
  END IF;

  WITH updated AS (
    UPDATE public.profiles p
    SET society = 'aiche'
    FROM public.hiring_applications a
    WHERE a.applicant_user_id = p.id
      AND a.status = 'selected'
      AND a.updated_at < date_trunc('year', now())
      AND p.society IS DISTINCT FROM 'aiche'
    RETURNING p.id
  )
  SELECT count(*) INTO v_count FROM updated;

  RETURN json_build_object('ok', true, 'promoted', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.promote_hired_associates_to_executives() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promote_hired_associates_to_executives() TO authenticated;
GRANT EXECUTE ON FUNCTION public.promote_hired_associates_to_executives() TO service_role;

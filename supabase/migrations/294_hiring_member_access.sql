-- Admins choose which logged-in portal members can open and edit hiring.

CREATE OR REPLACE FUNCTION public.can_admin_hiring(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_uid
      AND COALESCE(p.hiring_portal_only, false) = false
      AND (
        p.is_admin IS TRUE
        OR p.role::text IN ('super_admin', 'admin', 'secretary')
      )
  );
$$;

CREATE TABLE IF NOT EXISTS public.hiring_editors (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.hiring_editors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hiring_editors_select ON public.hiring_editors;
CREATE POLICY hiring_editors_select ON public.hiring_editors
  FOR SELECT
  USING (user_id = auth.uid() OR public.can_admin_hiring(auth.uid()));

DROP POLICY IF EXISTS hiring_editors_insert ON public.hiring_editors;
CREATE POLICY hiring_editors_insert ON public.hiring_editors
  FOR INSERT
  WITH CHECK (public.can_admin_hiring(auth.uid()));

DROP POLICY IF EXISTS hiring_editors_delete ON public.hiring_editors;
CREATE POLICY hiring_editors_delete ON public.hiring_editors
  FOR DELETE
  USING (public.can_admin_hiring(auth.uid()));

CREATE OR REPLACE FUNCTION public.can_access_hiring(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_uid
      AND COALESCE(p.hiring_portal_only, false) = false
      AND (
        p.approved IS TRUE
        OR p.role::text IN ('super_admin', 'admin', 'secretary')
      )
      AND (
        public.can_admin_hiring(p.id)
        OR EXISTS (SELECT 1 FROM public.hiring_editors e WHERE e.user_id = p.id)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_hiring_toggle(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.can_admin_hiring(p_uid);
$$;

DROP POLICY IF EXISTS "hiring_apps_select_eligible" ON public.hiring_applications;
CREATE POLICY "hiring_apps_select_eligible" ON public.hiring_applications
  FOR SELECT
  USING (
    applicant_user_id = auth.uid()
    OR public.can_access_hiring(auth.uid())
  );

DROP POLICY IF EXISTS "hiring_apps_update_eligible" ON public.hiring_applications;
CREATE POLICY "hiring_apps_update_eligible" ON public.hiring_applications
  FOR UPDATE
  USING (public.can_access_hiring(auth.uid()))
  WITH CHECK (public.can_access_hiring(auth.uid()));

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

  IF v_app.applicant_user_id IS NOT NULL THEN
    UPDATE public.profiles
    SET hiring_portal_only = false,
        approved = true,
        society = 'iiche'
    WHERE id = v_app.applicant_user_id;

    INSERT INTO public.committee_members (committee_id, user_id, position)
    VALUES (p_committee_id, v_app.applicant_user_id, 'member')
    ON CONFLICT (committee_id, user_id) DO UPDATE
      SET position = CASE
        WHEN public.committee_members.position IN ('head', 'co_head') THEN public.committee_members.position
        ELSE 'member'
      END;
  END IF;

  RETURN json_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.can_admin_hiring(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_access_hiring(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_admin_hiring(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_access_hiring(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_hiring_toggle(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.allot_hiring_application(uuid, uuid) TO authenticated, service_role;

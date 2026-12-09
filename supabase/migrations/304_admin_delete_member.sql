-- Admins can remove a member login without the service-role key on the app server.
CREATE OR REPLACE FUNCTION public.admin_delete_member(p_user_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN json_build_object('ok', false, 'error', 'Unauthorized');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid
      AND (
        p.role::text IN ('super_admin', 'faculty_advisor')
        OR p.is_faculty IS TRUE
        OR p.is_admin IS TRUE
      )
  ) THEN
    RETURN json_build_object('ok', false, 'error', 'Forbidden');
  END IF;

  IF v_uid = p_user_id THEN
    RETURN json_build_object('ok', false, 'error', 'You cannot delete your own account');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
    RETURN json_build_object('ok', false, 'error', 'User not found');
  END IF;

  UPDATE public.document_folders SET created_by = NULL WHERE created_by = p_user_id;
  UPDATE public.event_photo_shares SET created_by = NULL WHERE created_by = p_user_id;
  UPDATE public.events SET poster_faculty_reviewed_by = NULL WHERE poster_faculty_reviewed_by = p_user_id;
  UPDATE public.events SET second_head_approved_by = NULL WHERE second_head_approved_by = p_user_id;

  DELETE FROM auth.users WHERE id = p_user_id;
  DELETE FROM public.profiles WHERE id = p_user_id;

  RETURN json_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_member(uuid) TO service_role;

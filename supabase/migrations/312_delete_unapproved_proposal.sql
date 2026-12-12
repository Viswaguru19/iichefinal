-- Office bearers can delete a proposal until faculty approve it.
CREATE OR REPLACE FUNCTION public.delete_unapproved_proposal(p_event_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_status text;
  v_title text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN json_build_object('ok', false, 'error', 'Sign in again to delete proposals.');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND executive_role IS NOT NULL) THEN
    RETURN json_build_object('ok', false, 'error', 'Only office bearers can delete proposals.');
  END IF;

  SELECT status, title INTO v_status, v_title FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'Proposal not found.');
  END IF;

  IF v_status NOT IN (
    'draft', 'review_by_cohead', 'pending_head_approval', 'pending_second_head_approval',
    'pending_ec_approval', 'pending_faculty_approval', 'rejected_by_head', 'cancelled'
  ) THEN
    RETURN json_build_object('ok', false, 'error', 'This event is already approved, so it can only be cancelled.');
  END IF;

  DELETE FROM public.events WHERE id = p_event_id;
  RETURN json_build_object('ok', true, 'title', v_title);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_unapproved_proposal(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_unapproved_proposal(uuid) TO authenticated;

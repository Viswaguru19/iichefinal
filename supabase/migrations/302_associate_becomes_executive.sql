-- Yearly handover: an IIChE associate (co_head) becomes an AIChE executive (head) in the same wing.
CREATE OR REPLACE FUNCTION public.promote_coheads_to_heads()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  ids uuid[];
  n int := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.can_access_admin_panel(v_uid) THEN
    RETURN json_build_object('ok', false, 'error', 'forbidden');
  END IF;

  SELECT COALESCE(array_agg(cm.id ORDER BY cm.id), ARRAY[]::uuid[])
  INTO ids
  FROM committee_members cm
  INNER JOIN committees c ON c.id = cm.committee_id
  WHERE cm.position = 'co_head'::member_position
    AND c.type = 'regular'::committee_type;

  IF ids IS NULL OR cardinality(ids) = 0 THEN
    RETURN json_build_object(
      'ok', true,
      'promoted', 0,
      'message', 'No IIChE associates on wings to move up'
    );
  END IF;

  INSERT INTO cohead_promotion_snapshots (created_by, member_ids)
  VALUES (v_uid, ids);

  UPDATE committee_members
  SET position = 'head'::member_position
  WHERE id = ANY (ids);

  UPDATE profiles
  SET society = 'aiche'
  WHERE id IN (
    SELECT user_id FROM committee_members WHERE id = ANY (ids)
  );

  GET DIAGNOSTICS n = ROW_COUNT;

  RETURN json_build_object('ok', true, 'promoted', cardinality(ids));
END;
$$;

CREATE OR REPLACE FUNCTION public.reverse_last_cohead_promotion()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  snap_id uuid;
  mids uuid[];
  n int := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.can_access_admin_panel(v_uid) THEN
    RETURN json_build_object('ok', false, 'error', 'forbidden');
  END IF;

  SELECT s.id, s.member_ids
  INTO snap_id, mids
  FROM cohead_promotion_snapshots s
  WHERE s.reversed_at IS NULL
  ORDER BY s.created_at DESC
  LIMIT 1;

  IF snap_id IS NULL OR mids IS NULL OR cardinality(mids) = 0 THEN
    RETURN json_build_object(
      'ok', false,
      'error', 'no_snapshot',
      'message', 'Nothing to reverse. Move associates up first, or the last handover was already reversed.'
    );
  END IF;

  UPDATE committee_members
  SET position = 'co_head'::member_position
  WHERE id = ANY (mids);

  UPDATE profiles
  SET society = 'iiche'
  WHERE id IN (SELECT user_id FROM committee_members WHERE id = ANY (mids))
    AND NOT EXISTS (
      SELECT 1 FROM committee_members cm
      WHERE cm.user_id = profiles.id
        AND cm.position = 'head'::member_position
    );

  GET DIAGNOSTICS n = ROW_COUNT;

  UPDATE cohead_promotion_snapshots
  SET reversed_at = now()
  WHERE id = snap_id;

  RETURN json_build_object('ok', true, 'reverted', cardinality(mids), 'snapshot_id', snap_id);
END;
$$;

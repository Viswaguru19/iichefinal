-- Web Development Wing executives (wing heads) have portal admin access.
-- admin_from_office stays false, so this grant is separate from the president and vice president.

CREATE OR REPLACE FUNCTION public.guard_member_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.bypass_profile_guard', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.is_admin IS DISTINCT FROM OLD.is_admin
     OR NEW.is_faculty IS DISTINCT FROM OLD.is_faculty
     OR NEW.executive_role IS DISTINCT FROM OLD.executive_role
     OR COALESCE(NEW.approved, true) IS DISTINCT FROM COALESCE(OLD.approved, true)
  THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND (p.is_admin = true OR p.role IN ('super_admin', 'secretary'))
    ) THEN
      RAISE EXCEPTION 'Only admins can change roles or account flags';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.grant_webdev_executive_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid;
BEGIN
  v_user := COALESCE(NEW.user_id, OLD.user_id);
  IF v_user IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.committee_members cm
    JOIN public.committees c ON c.id = cm.committee_id
    WHERE cm.user_id = v_user
      AND cm.position = 'head'
      AND c.name ILIKE '%web%'
      AND c.name ILIKE '%development%'
  ) THEN
    PERFORM set_config('app.bypass_profile_guard', 'on', true);
    UPDATE public.profiles
    SET is_admin = true
    WHERE id = v_user
      AND COALESCE(is_admin, false) = false;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS committee_members_webdev_executive_admin ON public.committee_members;
CREATE TRIGGER committee_members_webdev_executive_admin
  AFTER INSERT OR UPDATE OF user_id, committee_id, position OR DELETE
  ON public.committee_members
  FOR EACH ROW
  EXECUTE FUNCTION public.grant_webdev_executive_admin();

SELECT set_config('app.bypass_profile_guard', 'on', true);

UPDATE public.profiles p
SET is_admin = true
WHERE COALESCE(p.is_admin, false) = false
  AND EXISTS (
    SELECT 1
    FROM public.committee_members cm
    JOIN public.committees c ON c.id = cm.committee_id
    WHERE cm.user_id = p.id
      AND cm.position = 'head'
      AND c.name ILIKE '%web%'
      AND c.name ILIKE '%development%'
  );

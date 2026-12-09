-- President and Vice President get admin access for as long as they hold the post.
-- admin_from_office marks admin that came from the post, so a hand-granted admin survives a handover.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS admin_from_office boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.sync_office_admin()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.executive_role IN ('president', 'vice_president') THEN
    IF NOT COALESCE(NEW.is_admin, false) THEN
      NEW.is_admin := true;
      NEW.admin_from_office := true;
    END IF;
  ELSIF NEW.admin_from_office THEN
    NEW.is_admin := false;
    NEW.admin_from_office := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_sync_office_admin ON public.profiles;
CREATE TRIGGER profiles_sync_office_admin
  BEFORE INSERT OR UPDATE OF executive_role, is_admin ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_office_admin();

UPDATE public.profiles
SET executive_role = executive_role
WHERE executive_role IN ('president', 'vice_president');

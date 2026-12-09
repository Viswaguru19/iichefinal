-- Restructuring retires a committee. A delete would drop documents (ON DELETE CASCADE)
-- and is rejected while tasks still reference the committee.
CREATE OR REPLACE FUNCTION public.retire_committee_instead_of_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.committees
  SET active = false,
      updated_at = now()
  WHERE id = OLD.id
    AND active IS DISTINCT FROM false;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS retire_committee_instead_of_delete ON public.committees;
CREATE TRIGGER retire_committee_instead_of_delete
  BEFORE DELETE ON public.committees
  FOR EACH ROW
  EXECUTE FUNCTION public.retire_committee_instead_of_delete();

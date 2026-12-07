-- Hiring is open to every portal member until an admin lists specific people.
-- A non-empty list limits hiring to those people. Admins can always open it.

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
        OR NOT EXISTS (SELECT 1 FROM public.hiring_editors)
        OR EXISTS (SELECT 1 FROM public.hiring_editors e WHERE e.user_id = p.id)
      )
  );
$$;

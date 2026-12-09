-- Chapter notice board. Faculty, the HOD, admins, and office bearers can post.
-- Everyone signed in can read.

CREATE TABLE IF NOT EXISTS public.chapter_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  author_role text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chapter_notices_created ON public.chapter_notices(created_at DESC);

CREATE OR REPLACE FUNCTION public.can_post_chapter_notice(p_uid uuid)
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
      AND (
        p.is_faculty IS TRUE
        OR p.is_admin IS TRUE
        OR p.executive_role IS NOT NULL
        OR p.role::text IN ('faculty_advisor', 'admin', 'super_admin', 'secretary', 'hod')
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.set_chapter_notice_author()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_faculty boolean;
  v_admin boolean;
  v_exec text;
  v_role text;
BEGIN
  SELECT p.is_faculty, p.is_admin, p.executive_role::text, p.role::text
  INTO v_faculty, v_admin, v_exec, v_role
  FROM public.profiles p
  WHERE p.id = NEW.author_id;

  IF NOT public.can_post_chapter_notice(NEW.author_id) THEN
    RAISE EXCEPTION 'not allowed to post a notice';
  END IF;

  IF v_exec IS NOT NULL AND btrim(v_exec) <> '' THEN
    NEW.author_role := 'Office bearer · ' || initcap(replace(v_exec, '_', ' '));
  ELSIF v_role IN ('faculty_advisor', 'hod') THEN
    NEW.author_role := 'HOD';
  ELSIF COALESCE(v_faculty, false) THEN
    NEW.author_role := 'Faculty';
  ELSE
    NEW.author_role := 'Admin';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chapter_notices_set_author ON public.chapter_notices;
CREATE TRIGGER chapter_notices_set_author
  BEFORE INSERT ON public.chapter_notices
  FOR EACH ROW
  EXECUTE FUNCTION public.set_chapter_notice_author();

ALTER TABLE public.chapter_notices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chapter_notices_select" ON public.chapter_notices;
CREATE POLICY "chapter_notices_select" ON public.chapter_notices
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "chapter_notices_insert" ON public.chapter_notices;
CREATE POLICY "chapter_notices_insert" ON public.chapter_notices
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND public.can_post_chapter_notice(auth.uid())
  );

DROP POLICY IF EXISTS "chapter_notices_delete" ON public.chapter_notices;
CREATE POLICY "chapter_notices_delete" ON public.chapter_notices
  FOR DELETE TO authenticated
  USING (
    author_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND (p.is_admin IS TRUE OR p.is_faculty IS TRUE)
    )
  );

REVOKE ALL ON FUNCTION public.can_post_chapter_notice(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_post_chapter_notice(uuid) TO authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON public.chapter_notices TO authenticated, service_role;

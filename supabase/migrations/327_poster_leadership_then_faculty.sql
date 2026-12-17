-- Multimedia can attach a poster. The president or vice president reviews it,
-- then faculty reviews it. Either leader is enough for the first step.

DROP POLICY IF EXISTS "Multimedia and poster reviewers can update events" ON public.events;
CREATE POLICY "Multimedia and poster reviewers can update events"
  ON public.events FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.committee_members cm
      JOIN public.committees c ON c.id = cm.committee_id
      WHERE cm.user_id = auth.uid()
        AND (c.name ILIKE '%multimedia%' OR c.name ILIKE '%graphics%')
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND (
          executive_role IN ('president', 'vice_president')
          OR is_faculty = true
          OR is_admin = true
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.committee_members cm
      JOIN public.committees c ON c.id = cm.committee_id
      WHERE cm.user_id = auth.uid()
        AND (c.name ILIKE '%multimedia%' OR c.name ILIKE '%graphics%')
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND (
          executive_role IN ('president', 'vice_president')
          OR is_faculty = true
          OR is_admin = true
        )
    )
  );

COMMENT ON COLUMN public.events.poster_status IS
  'pending_president_approval, then pending_faculty_approval, then approved. Also needs_alteration or rejected.';

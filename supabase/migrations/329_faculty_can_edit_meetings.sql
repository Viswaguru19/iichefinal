-- Faculty and office bearers can correct a meeting's venue, date, and time.
-- Creators, admins, and the meeting's committee already can.

DROP POLICY IF EXISTS "Faculty and office bearers can update meetings" ON public.meetings;
CREATE POLICY "Faculty and office bearers can update meetings"
  ON public.meetings FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND (is_faculty = true OR executive_role IS NOT NULL)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND (is_faculty = true OR executive_role IS NOT NULL)
    )
  );

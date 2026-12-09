-- Proposal flow: associate -> executive -> office bearers -> faculty.
-- review_by_cohead is the associate step; these record who cleared it.
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS associate_approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS associate_approved_at timestamptz;

DROP POLICY IF EXISTS "All users can view events" ON public.events;
CREATE POLICY "All users can view events" ON public.events
  FOR SELECT USING (
    status = ANY (ARRAY[
      'active'::event_status, 'approved'::event_status, 'completed'::event_status,
      'review_by_cohead'::event_status, 'pending_head_approval'::event_status,
      'pending_ec_approval'::event_status, 'pending_faculty_approval'::event_status,
      'in_progress'::event_status
    ])
    OR committee_id IN (SELECT committee_id FROM committee_members WHERE user_id = auth.uid())
    OR created_by = auth.uid()
    OR auth.uid() IN (SELECT id FROM profiles WHERE executive_role IS NOT NULL)
    OR is_admin(auth.uid())
    OR auth.uid() IN (SELECT id FROM profiles WHERE is_faculty = true)
  );

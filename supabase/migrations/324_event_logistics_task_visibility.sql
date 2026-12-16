-- Event and Logistics can follow every committee's approved work on event progress.
-- Tasks still waiting on office bearer approval stay visible only to the committee that assigned them.

DROP POLICY IF EXISTS "Event and Logistics can view approved event tasks" ON task_assignments;
CREATE POLICY "Event and Logistics can view approved event tasks"
  ON task_assignments FOR SELECT
  TO authenticated
  USING (
    COALESCE(status, '') NOT IN ('pending_ec_approval', 'rejected')
    AND EXISTS (
      SELECT 1
      FROM committee_members cm
      JOIN committees c ON c.id = cm.committee_id
      WHERE cm.user_id = auth.uid()
        AND c.name ILIKE '%event%'
        AND c.name ILIKE '%logistics%'
    )
  );

DROP POLICY IF EXISTS "Event and Logistics can view task updates" ON task_updates;
CREATE POLICY "Event and Logistics can view task updates"
  ON task_updates FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM task_assignments ta
      JOIN committee_members cm ON cm.user_id = auth.uid()
      JOIN committees c ON c.id = cm.committee_id
      WHERE ta.id = task_updates.task_id
        AND COALESCE(ta.status, '') NOT IN ('pending_ec_approval', 'rejected')
        AND c.name ILIKE '%event%'
        AND c.name ILIKE '%logistics%'
    )
  );

DROP POLICY IF EXISTS "Event and Logistics can view task documents" ON task_documents;
CREATE POLICY "Event and Logistics can view task documents"
  ON task_documents FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM task_assignments ta
      JOIN committee_members cm ON cm.user_id = auth.uid()
      JOIN committees c ON c.id = cm.committee_id
      WHERE ta.id = task_documents.task_id
        AND COALESCE(ta.status, '') NOT IN ('pending_ec_approval', 'rejected')
        AND c.name ILIKE '%event%'
        AND c.name ILIKE '%logistics%'
    )
  );

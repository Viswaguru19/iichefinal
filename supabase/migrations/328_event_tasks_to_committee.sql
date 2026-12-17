-- Event tasks are assigned to one committee.
-- Only the committee that proposed the event, or Event and Logistics, can create them.

CREATE OR REPLACE FUNCTION public.guard_event_task_assigners()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_committee uuid;
  v_status text;
BEGIN
  IF TG_OP <> 'INSERT' OR NEW.event_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.send_to_all, false) IS TRUE THEN
    RAISE EXCEPTION 'Event tasks are assigned to a committee';
  END IF;

  IF NEW.assigned_to_committee IS NULL THEN
    RAISE EXCEPTION 'Select a committee for this event task';
  END IF;

  SELECT committee_id, status::text INTO v_committee, v_status
  FROM public.events
  WHERE id = NEW.event_id;

  IF v_status IS NULL OR v_status NOT IN (
    'review_by_cohead',
    'pending_head_approval',
    'pending_second_head_approval',
    'pending_ec_approval',
    'pending_faculty_approval',
    'faculty_approved',
    'active',
    'in_progress'
  ) THEN
    RAISE EXCEPTION 'Tasks can be assigned only on a proposed or in-progress event';
  END IF;

  IF NOT (
    EXISTS (
      SELECT 1
      FROM public.committee_members cm
      WHERE cm.user_id = auth.uid()
        AND cm.committee_id = v_committee
    )
    OR EXISTS (
      SELECT 1
      FROM public.committee_members cm
      JOIN public.committees c ON c.id = cm.committee_id
      WHERE cm.user_id = auth.uid()
        AND c.name ILIKE '%event%'
        AND c.name ILIKE '%logistics%'
    )
  ) THEN
    RAISE EXCEPTION 'Only the proposing committee or Event and Logistics can assign tasks for this event';
  END IF;

  NEW.send_to_all := false;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_event_task_assigners ON public.task_assignments;
CREATE TRIGGER guard_event_task_assigners
  BEFORE INSERT ON public.task_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_event_task_assigners();

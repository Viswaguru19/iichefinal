-- Event and Logistics assigns a task on a proposed or in-progress event.
-- The president or the vice president approves it. Either one is enough.
-- After that approval the task is visible to everyone.

ALTER TABLE public.task_assignments
  ADD COLUMN IF NOT EXISTS send_to_all boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.guard_logistics_chapter_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_status text;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.send_to_all IS TRUE THEN
    IF NEW.event_id IS NULL THEN
      RAISE EXCEPTION 'A task for everyone must be attached to an event';
    END IF;

    SELECT status::text INTO v_status FROM public.events WHERE id = NEW.event_id;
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

    IF NOT EXISTS (
      SELECT 1
      FROM public.committee_members cm
      JOIN public.committees c ON c.id = cm.committee_id
      WHERE cm.user_id = auth.uid()
        AND c.name ILIKE '%event%'
        AND c.name ILIKE '%logistics%'
    ) THEN
      RAISE EXCEPTION 'Only Event and Logistics can assign a task for everyone';
    END IF;

    NEW.status := 'pending_ec_approval';
    NEW.assigned_to_committee := NULL;
    NEW.assigned_to_user := NULL;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.send_to_all IS TRUE
     AND OLD.status = 'pending_ec_approval'
     AND NEW.status = 'approved'
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    SELECT executive_role::text INTO v_role FROM public.profiles WHERE id = auth.uid();
    IF v_role NOT IN ('president', 'vice_president') THEN
      RAISE EXCEPTION 'Only the president or vice president can approve this task';
    END IF;
    NEW.ec_approved_by := auth.uid();
    NEW.ec_approved_at := now();
    NEW.send_to_all := true;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_logistics_chapter_task ON public.task_assignments;
CREATE TRIGGER guard_logistics_chapter_task
  BEFORE INSERT OR UPDATE ON public.task_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_logistics_chapter_task();

CREATE OR REPLACE FUNCTION public.notify_logistics_chapter_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event text;
BEGIN
  SELECT title INTO v_event FROM public.events WHERE id = NEW.event_id;

  IF TG_OP = 'INSERT' AND NEW.send_to_all IS TRUE AND NEW.status = 'pending_ec_approval' THEN
    INSERT INTO public.notifications (user_id, type, title, message, link)
    SELECT p.id,
      'task_assigned',
      'Task waiting for your approval',
      format('Event and Logistics assigned "%s" for %s. Either the president or the vice president can approve it.', NEW.title, COALESCE(v_event, 'an event')),
      '/dashboard/tasks'
    FROM public.profiles p
    WHERE p.executive_role IN ('president', 'vice_president')
      AND p.id IS DISTINCT FROM NEW.assigned_by_user;
  ELSIF TG_OP = 'UPDATE'
    AND OLD.status IS DISTINCT FROM 'approved'
    AND NEW.status = 'approved'
    AND NEW.send_to_all IS TRUE THEN
    INSERT INTO public.notifications (user_id, type, title, message, link)
    SELECT p.id,
      'task_assigned',
      'New task for everyone',
      format('"%s" for %s is approved and is now with everyone.', NEW.title, COALESCE(v_event, 'an event')),
      '/dashboard/tasks'
    FROM public.profiles p;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_logistics_chapter_task ON public.task_assignments;
CREATE TRIGGER notify_logistics_chapter_task
  AFTER INSERT OR UPDATE ON public.task_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_logistics_chapter_task();

DROP POLICY IF EXISTS "Everyone can view approved chapter tasks" ON public.task_assignments;
CREATE POLICY "Everyone can view approved chapter tasks"
  ON public.task_assignments FOR SELECT
  TO authenticated
  USING (
    send_to_all = true
    AND COALESCE(status, '') NOT IN ('pending_ec_approval', 'rejected')
  );

DROP POLICY IF EXISTS "Members can work on chapter tasks" ON public.task_assignments;
CREATE POLICY "Members can work on chapter tasks"
  ON public.task_assignments FOR UPDATE
  TO authenticated
  USING (
    send_to_all = true
    AND COALESCE(status, '') NOT IN ('pending_ec_approval', 'rejected')
  )
  WITH CHECK (
    send_to_all = true
    AND COALESCE(status, '') NOT IN ('pending_ec_approval', 'rejected')
  );

DROP POLICY IF EXISTS "Members can post chapter task updates" ON public.task_updates;
CREATE POLICY "Members can post chapter task updates"
  ON public.task_updates FOR INSERT
  TO authenticated
  WITH CHECK (
    COALESCE(updated_by, user_id) = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.task_assignments ta
      WHERE ta.id = task_updates.task_id
        AND ta.send_to_all = true
        AND COALESCE(ta.status, '') NOT IN ('pending_ec_approval', 'rejected')
    )
  );

DROP POLICY IF EXISTS "Everyone can view chapter task updates" ON public.task_updates;
CREATE POLICY "Everyone can view chapter task updates"
  ON public.task_updates FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.task_assignments ta
      WHERE ta.id = task_updates.task_id
        AND ta.send_to_all = true
        AND COALESCE(ta.status, '') NOT IN ('pending_ec_approval', 'rejected')
    )
  );

NOTIFY pgrst, 'reload schema';

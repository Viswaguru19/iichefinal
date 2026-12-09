-- Deleting a member keeps their folders and events. Only the name on those records is cleared.
ALTER TABLE public.document_folders DROP CONSTRAINT IF EXISTS document_folders_created_by_fkey;
ALTER TABLE public.document_folders
  ADD CONSTRAINT document_folders_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.event_photo_shares DROP CONSTRAINT IF EXISTS event_photo_shares_created_by_fkey;
ALTER TABLE public.event_photo_shares
  ADD CONSTRAINT event_photo_shares_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_poster_faculty_reviewed_by_fkey;
ALTER TABLE public.events
  ADD CONSTRAINT events_poster_faculty_reviewed_by_fkey
  FOREIGN KEY (poster_faculty_reviewed_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_second_head_approved_by_fkey;
ALTER TABLE public.events
  ADD CONSTRAINT events_second_head_approved_by_fkey
  FOREIGN KEY (second_head_approved_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

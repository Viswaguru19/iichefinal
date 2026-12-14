-- Email-verified participants (Kick Off captains) are signed-in users without a portal profile.
-- Their form responses and participant rows must reference the auth user, as portal members do.
ALTER TABLE public.form_responses DROP CONSTRAINT IF EXISTS form_responses_user_id_fkey;
ALTER TABLE public.form_responses
  ADD CONSTRAINT form_responses_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.event_participants DROP CONSTRAINT IF EXISTS event_participants_user_id_fkey;
ALTER TABLE public.event_participants
  ADD CONSTRAINT event_participants_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

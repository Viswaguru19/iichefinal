-- Apply AFTER the portal deploy that adds the email verification step (otherwise live registrations are rejected).
UPDATE public.forms f
SET settings = COALESCE(f.settings, '{}'::jsonb) || '{"require_email_otp": true}'::jsonb
FROM public.tournament_settings ts
WHERE f.id = ts.registration_form_id;

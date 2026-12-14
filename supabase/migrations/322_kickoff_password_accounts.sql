-- Kick Off registration creates a login from a Password question on the form (instead of an email code).
-- The portal API route creates the account; the password is never stored in form_responses.

-- 1) Forms with settings.require_account (or the older require_email_otp) accept live responses only from a
--    signed-in session whose email matches the email answer in the response.
CREATE OR REPLACE FUNCTION public.form_responses_require_verified_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings jsonb;
  v_email text;
BEGIN
  IF COALESCE(NEW.is_test, false) THEN
    RETURN NEW;
  END IF;

  SELECT settings INTO v_settings FROM public.forms WHERE id = NEW.form_id;
  IF COALESCE(v_settings ->> 'require_email_otp', 'false') <> 'true'
     AND COALESCE(v_settings ->> 'require_account', 'false') <> 'true' THEN
    RETURN NEW;
  END IF;

  v_email := lower(trim(COALESCE(auth.jwt() ->> 'email', '')));
  IF auth.uid() IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Please sign in with your email and password before submitting.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM jsonb_each_text(COALESCE(NEW.responses, '{}'::jsonb)) kv
    WHERE lower(kv.key) ~ 'e-?mail' AND lower(trim(kv.value)) = v_email
  ) THEN
    RAISE EXCEPTION 'The email on the form must match the email you signed in with.';
  END IF;

  RETURN NEW;
END;
$$;

-- 2) Kick Off registration form: turn email-code verification off, accounts on, and add the Password question
--    right after the Email question.
UPDATE public.forms f
SET settings = (COALESCE(f.settings, '{}'::jsonb) - 'require_email_otp') || '{"require_account": true}'::jsonb,
    fields = (
      SELECT jsonb_agg(jsonb_set(x.elem, '{order_index}', to_jsonb(x.rn - 1)) ORDER BY x.rn)
      FROM (
        SELECT u.elem, row_number() OVER (ORDER BY u.k) AS rn
        FROM (
          SELECT e AS elem, (e ->> 'order_index')::int * 2 AS k
          FROM jsonb_array_elements(f.fields) e
          UNION ALL
          SELECT jsonb_build_object(
                   'id', 'f_account_password',
                   'label', 'Password',
                   'options', '[]'::jsonb,
                   'page_id', COALESCE((SELECT e ->> 'page_id' FROM jsonb_array_elements(f.fields) e LIMIT 1), ''),
                   'required', true,
                   'field_type', 'password',
                   'validation', jsonb_build_object('minLength', 8),
                   'description', 'Choose a password (at least 8 characters). You will log in to your team dashboard with this email and password.',
                   'order_index', 0
                 ),
                 COALESCE((SELECT (e ->> 'order_index')::int * 2 + 1
                           FROM jsonb_array_elements(f.fields) e
                           WHERE lower(trim(e ->> 'label')) ~ '^e-?mail$' LIMIT 1), 99999)
        ) u
      ) x
    )
WHERE f.id = (SELECT registration_form_id FROM public.tournament_settings LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(f.fields) e WHERE e ->> 'field_type' = 'password');

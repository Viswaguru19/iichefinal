-- Kick Off captains register with an email verified by a one-time code, then use a dashboard on the Kickoff site.
-- Apply together with the portal deploy that adds the email verification step to forms.

-- 1) Forms that set settings.require_email_otp accept live responses only from a session whose verified email
--    matches the email answer in the response.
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
  IF COALESCE(v_settings ->> 'require_email_otp', 'false') <> 'true' THEN
    RETURN NEW;
  END IF;

  v_email := lower(trim(COALESCE(auth.jwt() ->> 'email', '')));
  IF auth.uid() IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Please verify your email with the code we send you before submitting.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM jsonb_each_text(COALESCE(NEW.responses, '{}'::jsonb)) kv
    WHERE lower(kv.key) ~ 'e-?mail' AND lower(trim(kv.value)) = v_email
  ) THEN
    RAISE EXCEPTION 'The email on the form must match the email you verified.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS form_responses_require_verified_email ON public.form_responses;
CREATE TRIGGER form_responses_require_verified_email
  BEFORE INSERT ON public.form_responses
  FOR EACH ROW EXECUTE FUNCTION public.form_responses_require_verified_email();

-- 2) (see 317_kickoff_form_require_email_otp.sql, applied after the portal deploy, turns the rule on.)

-- 3) Captain dashboard data: the caller's own registration, team and squad.
CREATE OR REPLACE FUNCTION public.get_my_kickoff_registration()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_form uuid;
  v_resp public.form_responses%ROWTYPE;
  v_team public.kickoff_teams%ROWTYPE;
  v_players jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT registration_form_id INTO v_form FROM public.tournament_settings LIMIT 1;
  IF v_form IS NULL THEN
    RETURN jsonb_build_object('registered', false);
  END IF;

  SELECT * INTO v_resp
  FROM public.form_responses r
  WHERE r.form_id = v_form AND r.user_id = v_uid AND NOT COALESCE(r.is_test, false)
  ORDER BY r.created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('registered', false);
  END IF;

  SELECT * INTO v_team FROM public.kickoff_teams t WHERE t.form_response_id = v_resp.id LIMIT 1;

  IF FOUND THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'jersey_number', p.jersey_number, 'role_type', p.role_type
    ) ORDER BY p.created_at), '[]'::jsonb)
    INTO v_players
    FROM public.kickoff_players p
    WHERE p.team_id = v_team.id;
  END IF;

  RETURN jsonb_build_object(
    'registered', true,
    'response_id', v_resp.id,
    'submitted_at', v_resp.created_at,
    'answers', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('label', kv.key, 'value', kv.value) ORDER BY kv.key), '[]'::jsonb)
      FROM jsonb_each(COALESCE(v_resp.responses, '{}'::jsonb)) kv
      WHERE kv.key NOT LIKE '\_%' ESCAPE '\'
    ),
    'team_id', v_team.id,
    'team_name', v_team.name,
    'approved', COALESCE(v_team.approved, false),
    'group_name', v_team.group_name,
    'players', v_players
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_kickoff_registration() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_kickoff_registration() TO authenticated;

-- 4) The participant email log is for portal members only (captains are signed-in users without a profile).
DROP POLICY IF EXISTS "Authenticated can read participant email sends" ON public.event_participant_email_sends;
CREATE POLICY "Portal members can read participant email sends"
  ON public.event_participant_email_sends FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()));

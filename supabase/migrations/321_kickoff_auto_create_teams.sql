-- Kick Off: turn every registration into a team (with players) automatically.
-- Until now an organiser had to press "Convert registrations to teams" in the portal.
-- Registrations store answers keyed by field label (e.g. "Team Name", "Team mate - 3").

-- First non-empty answer whose (lower-cased) label matches one of the patterns, in pattern order.
CREATE OR REPLACE FUNCTION public.kickoff_pick_response(p_responses jsonb, VARIADIC p_patterns text[])
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  pat text;
  hit text;
BEGIN
  IF p_responses IS NULL OR jsonb_typeof(p_responses) <> 'object' THEN
    RETURN '';
  END IF;
  FOREACH pat IN ARRAY p_patterns LOOP
    SELECT btrim(e.value) INTO hit
    FROM jsonb_each_text(p_responses) e
    WHERE e.key !~ '^_'
      AND e.value IS NOT NULL
      AND btrim(e.value) <> ''
      AND lower(btrim(e.key)) ~ pat
    ORDER BY e.key
    LIMIT 1;
    IF hit IS NOT NULL THEN
      RETURN hit;
    END IF;
  END LOOP;
  RETURN '';
END;
$$;

CREATE OR REPLACE FUNCTION public.kickoff_create_team_from_response(p_response_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_resp jsonb;
  v_form uuid;
  v_payment uuid;
  v_team_id uuid;
  v_captain text;
  v_email text;
  v_roll text;
  v_name text;
  v_base text;
  v_players text[] := ARRAY[]::text[];
  v_candidate text;
  v_idx int := 0;
BEGIN
  SELECT responses, form_id INTO v_resp, v_form FROM form_responses WHERE id = p_response_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- Only paid registrations become teams (free forms have no fee to pay).
  IF public.form_fee_paise(v_form) > 0 THEN
    BEGIN
      v_payment := (v_resp -> '__payment' ->> 'id')::uuid;
    EXCEPTION WHEN others THEN
      v_payment := NULL;
    END;
    IF v_payment IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.form_payments p
      WHERE p.id = v_payment AND p.form_id = v_form AND p.status = 'paid'
    ) THEN
      RETURN NULL;
    END IF;
  END IF;

  SELECT id INTO v_team_id FROM kickoff_teams WHERE form_response_id = p_response_id;
  IF v_team_id IS NOT NULL THEN
    RETURN v_team_id;
  END IF;

  v_captain := kickoff_pick_response(v_resp, 'captain', '^name$', 'full\s*name', 'your\s*name', 'leader');
  v_email   := kickoff_pick_response(v_resp, 'e-?mail', 'mail');
  v_roll    := kickoff_pick_response(v_resp, 'roll', 'reg');
  v_name    := kickoff_pick_response(v_resp, 'team\s*name', 'squad\s*name', '^team$');
  IF v_name = '' THEN
    v_name := CASE WHEN v_captain <> '' THEN v_captain || '''s Team' ELSE 'Registered Team' END;
  END IF;

  -- Team names are unique.
  v_base := v_name;
  IF EXISTS (SELECT 1 FROM kickoff_teams WHERE lower(name) = lower(v_name)) THEN
    v_name := v_base || ' (' || left(p_response_id::text, 4) || ')';
  END IF;

  INSERT INTO kickoff_teams (name, captain_name, captain_email, captain_roll, form_response_id, approved)
  VALUES (v_name, NULLIF(v_captain, ''), NULLIF(v_email, ''), NULLIF(v_roll, ''), p_response_id, true)
  RETURNING id INTO v_team_id;

  -- The captain plays too, then every roster / "Team mate - N" / "Player N" answer in numeric order.
  IF v_captain <> '' THEN
    v_players := array_append(v_players, v_captain);
  END IF;

  FOR v_candidate IN
    WITH src AS (
      SELECT e.key, e.value,
             COALESCE((regexp_match(e.key, '(\d+)'))[1]::int, 0) AS n
      FROM jsonb_each_text(v_resp) e
      WHERE e.key !~ '^_'
        AND e.value IS NOT NULL
        AND lower(e.key) ~ '(players?|roster|squad|members?|team\s*mates?|subs?\y|substitutes?)'
        AND lower(e.key) !~ '(team|squad)\s*name'
    ), parts AS (
      SELECT s.n, s.key, t.ord,
             btrim(regexp_replace(t.part, '^\d+[.)]\s*', '')) AS nm
      FROM src s, regexp_split_to_table(s.value, '[\n,;]+') WITH ORDINALITY AS t(part, ord)
    )
    SELECT nm FROM parts WHERE nm <> '' ORDER BY n, key, ord
  LOOP
    IF NOT EXISTS (SELECT 1 FROM unnest(v_players) p WHERE lower(p) = lower(v_candidate)) THEN
      v_players := array_append(v_players, v_candidate);
    END IF;
  END LOOP;

  FOR v_idx IN 1 .. LEAST(COALESCE(array_length(v_players, 1), 0), 10) LOOP
    INSERT INTO kickoff_players (team_id, name, jersey_number, role_type)
    VALUES (v_team_id, v_players[v_idx], v_idx, CASE WHEN v_idx <= 7 THEN 'starter' ELSE 'sub' END);
  END LOOP;

  RETURN v_team_id;
END;
$$;

REVOKE ALL ON FUNCTION public.kickoff_create_team_from_response(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.form_responses_kickoff_autoteam()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_test IS NOT TRUE
     AND NEW.form_id = (SELECT registration_form_id FROM tournament_settings LIMIT 1) THEN
    BEGIN
      PERFORM kickoff_create_team_from_response(NEW.id);
    EXCEPTION WHEN OTHERS THEN
      -- Never block a (paid) registration because team creation failed; organisers can still convert manually.
      RAISE WARNING 'kickoff auto team creation failed for %: %', NEW.id, SQLERRM;
    END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS form_responses_kickoff_autoteam ON public.form_responses;
CREATE TRIGGER form_responses_kickoff_autoteam
  AFTER INSERT ON public.form_responses
  FOR EACH ROW EXECUTE FUNCTION public.form_responses_kickoff_autoteam();

-- Existing registrations that never became teams.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT fr.id
    FROM form_responses fr
    WHERE fr.is_test IS NOT TRUE
      AND fr.form_id = (SELECT registration_form_id FROM tournament_settings LIMIT 1)
      AND NOT EXISTS (SELECT 1 FROM kickoff_teams t WHERE t.form_response_id = fr.id)
    ORDER BY fr.created_at
  LOOP
    PERFORM kickoff_create_team_from_response(r.id);
  END LOOP;
END $$;

-- Kick Off Phase 3: Match durations, referee squad confirmation, live match timer, and penalty shootout.

-- 1) Match duration settings on tournament_settings (configured in Portal Kickoff Dashboard)
ALTER TABLE public.tournament_settings
  ADD COLUMN IF NOT EXISTS half_duration_seconds integer NOT NULL DEFAULT 600,
  ADD COLUMN IF NOT EXISTS break_duration_seconds integer NOT NULL DEFAULT 300,
  ADD COLUMN IF NOT EXISTS extra_half_duration_seconds integer NOT NULL DEFAULT 300,
  ADD COLUMN IF NOT EXISTS penalties_per_team integer NOT NULL DEFAULT 5;

-- 2) Referee confirmation, live timer state, and penalty shootout state on kickoff_matches
ALTER TABLE public.kickoff_matches
  ADD COLUMN IF NOT EXISTS squad_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS squad_confirmed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS timer_phase text NOT NULL DEFAULT 'pre_match'
    CHECK (timer_phase IN (
      'pre_match',
      'first_half',
      'halftime_break',
      'second_half',
      'full_time',
      'extra_first_half',
      'extra_break',
      'extra_second_half',
      'penalties',
      'completed'
    )),
  ADD COLUMN IF NOT EXISTS timer_status text NOT NULL DEFAULT 'stopped'
    CHECK (timer_status IN ('stopped', 'running', 'paused')),
  ADD COLUMN IF NOT EXISTS timer_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS timer_accumulated_seconds integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS timer_phase_duration_seconds integer NOT NULL DEFAULT 600,
  ADD COLUMN IF NOT EXISTS penalty_team1_score integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS penalty_team2_score integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS penalty_kicks jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Allow referees (kickoff_is_official()) to update match scores, goals, and lineups
DROP POLICY IF EXISTS "Kickoff officials manage matches" ON public.kickoff_matches;
CREATE POLICY "Kickoff officials manage matches" ON public.kickoff_matches FOR UPDATE TO authenticated
  USING (public.kickoff_is_official())
  WITH CHECK (public.kickoff_is_official());

DROP POLICY IF EXISTS "Kickoff officials manage goals" ON public.kickoff_goals;
CREATE POLICY "Kickoff officials manage goals" ON public.kickoff_goals FOR ALL TO authenticated
  USING (public.kickoff_is_official())
  WITH CHECK (public.kickoff_is_official());

DROP POLICY IF EXISTS "Kickoff officials manage lineups" ON public.kickoff_match_lineups;
CREATE POLICY "Kickoff officials manage lineups" ON public.kickoff_match_lineups FOR ALL TO authenticated
  USING (public.kickoff_is_official())
  WITH CHECK (public.kickoff_is_official());

DROP POLICY IF EXISTS "Kickoff officials read squads" ON public.kickoff_match_squads;
CREATE POLICY "Kickoff officials read squads" ON public.kickoff_match_squads FOR SELECT TO authenticated
  USING (public.kickoff_is_official());

-- 3) Helper for official to inspect submitted squads for a match (before or after toss)
CREATE OR REPLACE FUNCTION public.get_match_squads_for_official(p_match_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.kickoff_is_official() THEN
    RAISE EXCEPTION 'Only match officials can view submitted squads before toss.';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'team_id', s.team_id,
      'player_ids', to_jsonb(s.player_ids),
      'submitted_at', s.submitted_at,
      'updated_at', s.updated_at
    ))
    FROM public.kickoff_match_squads s
    WHERE s.match_id = p_match_id
  ), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.get_match_squads_for_official(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_match_squads_for_official(uuid) TO authenticated;

-- 4) Referee confirms the final 7-player squads for a match and seeds kickoff_match_lineups
CREATE OR REPLACE FUNCTION public.kickoff_confirm_match_squads(
  p_match_id uuid,
  p_team1_player_ids uuid[] DEFAULT NULL,
  p_team2_player_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.kickoff_matches%ROWTYPE;
  v_need int;
  v_t1_ids uuid[];
  v_t2_ids uuid[];
BEGIN
  IF NOT public.kickoff_is_official() THEN
    RAISE EXCEPTION 'Only match officials (referees/managers) can confirm final squads.';
  END IF;

  SELECT * INTO v_match FROM public.kickoff_matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.';
  END IF;

  SELECT COALESCE(playing_count, 7) INTO v_need FROM public.tournament_settings ORDER BY updated_at DESC NULLS LAST LIMIT 1;
  v_need := COALESCE(v_need, 7);

  IF p_team1_player_ids IS NOT NULL THEN
    SELECT COALESCE(array_agg(DISTINCT x), '{}'::uuid[]) INTO v_t1_ids FROM unnest(p_team1_player_ids) x;
  ELSE
    SELECT s.player_ids INTO v_t1_ids FROM public.kickoff_match_squads s WHERE s.match_id = p_match_id AND s.team_id = v_match.team1_id;
  END IF;

  IF p_team2_player_ids IS NOT NULL THEN
    SELECT COALESCE(array_agg(DISTINCT x), '{}'::uuid[]) INTO v_t2_ids FROM unnest(p_team2_player_ids) x;
  ELSE
    SELECT s.player_ids INTO v_t2_ids FROM public.kickoff_match_squads s WHERE s.match_id = p_match_id AND s.team_id = v_match.team2_id;
  END IF;

  IF COALESCE(array_length(v_t1_ids, 1), 0) <> v_need OR COALESCE(array_length(v_t2_ids, 1), 0) <> v_need THEN
    RAISE EXCEPTION 'Both teams must have exactly % players selected before confirming.', v_need;
  END IF;

  IF (SELECT count(*) FROM public.kickoff_players p WHERE p.team_id = v_match.team1_id AND p.id = ANY (v_t1_ids)) <> v_need THEN
    RAISE EXCEPTION 'Team 1 has invalid players selected.';
  END IF;
  IF (SELECT count(*) FROM public.kickoff_players p WHERE p.team_id = v_match.team2_id AND p.id = ANY (v_t2_ids)) <> v_need THEN
    RAISE EXCEPTION 'Team 2 has invalid players selected.';
  END IF;

  -- Persist any referee adjustments back into kickoff_match_squads
  INSERT INTO public.kickoff_match_squads (match_id, team_id, player_ids, submitted_by)
  VALUES (p_match_id, v_match.team1_id, v_t1_ids, auth.uid())
  ON CONFLICT (match_id, team_id)
  DO UPDATE SET player_ids = EXCLUDED.player_ids, updated_at = now();

  INSERT INTO public.kickoff_match_squads (match_id, team_id, player_ids, submitted_by)
  VALUES (p_match_id, v_match.team2_id, v_t2_ids, auth.uid())
  ON CONFLICT (match_id, team_id)
  DO UPDATE SET player_ids = EXCLUDED.player_ids, updated_at = now();

  -- Sync kickoff_match_lineups: selected 7 are starters, remaining squad players are sub_unused
  DELETE FROM public.kickoff_match_lineups WHERE match_id = p_match_id;

  INSERT INTO public.kickoff_match_lineups (match_id, team_id, player_id, lineup_role)
  SELECT
    p_match_id,
    p.team_id,
    p.id,
    CASE
      WHEN p.team_id = v_match.team1_id AND p.id = ANY (v_t1_ids) THEN 'starter'
      WHEN p.team_id = v_match.team2_id AND p.id = ANY (v_t2_ids) THEN 'starter'
      ELSE 'sub_unused'
    END
  FROM public.kickoff_players p
  WHERE p.team_id IN (v_match.team1_id, v_match.team2_id);

  UPDATE public.kickoff_matches
  SET squad_confirmed_at = now(),
      squad_confirmed_by = auth.uid(),
      updated_at = now()
  WHERE id = p_match_id;

  RETURN jsonb_build_object(
    'match_id', p_match_id,
    'squad_confirmed_at', now(),
    'team1_player_ids', to_jsonb(v_t1_ids),
    'team2_player_ids', to_jsonb(v_t2_ids)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.kickoff_confirm_match_squads(uuid, uuid[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kickoff_confirm_match_squads(uuid, uuid[], uuid[]) TO authenticated;

-- 5) Server-side live timer control RPC for referees
CREATE OR REPLACE FUNCTION public.kickoff_timer_control(
  p_match_id uuid,
  p_action text,
  p_phase text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.kickoff_matches%ROWTYPE;
  v_settings public.tournament_settings%ROWTYPE;
  v_elapsed int;
  v_next_phase text;
  v_phase_dur int;
  v_now timestamptz := now();
  v_winner uuid;
BEGIN
  IF NOT public.kickoff_is_official() THEN
    RAISE EXCEPTION 'Only match officials can control the match timer.';
  END IF;

  SELECT * INTO v_match FROM public.kickoff_matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.';
  END IF;

  SELECT * INTO v_settings FROM public.tournament_settings ORDER BY updated_at DESC NULLS LAST LIMIT 1;

  -- Compute current accumulated seconds if currently running
  v_elapsed := COALESCE(v_match.timer_accumulated_seconds, 0);
  IF v_match.timer_status = 'running' AND v_match.timer_started_at IS NOT NULL THEN
    v_elapsed := v_elapsed + GREATEST(0, floor(extract(epoch FROM (v_now - v_match.timer_started_at)))::int);
  END IF;

  -- Helper closure-like logic for phase duration
  IF p_action = 'start' THEN
    v_next_phase := COALESCE(NULLIF(p_phase, ''), CASE WHEN v_match.timer_phase = 'pre_match' THEN 'first_half' ELSE v_match.timer_phase END);
    v_phase_dur := CASE v_next_phase
      WHEN 'first_half' THEN COALESCE(v_settings.half_duration_seconds, 600)
      WHEN 'second_half' THEN COALESCE(v_settings.half_duration_seconds, 600)
      WHEN 'halftime_break' THEN COALESCE(v_settings.break_duration_seconds, 300)
      WHEN 'extra_first_half' THEN COALESCE(v_settings.extra_half_duration_seconds, 300)
      WHEN 'extra_second_half' THEN COALESCE(v_settings.extra_half_duration_seconds, 300)
      WHEN 'extra_break' THEN COALESCE(v_settings.break_duration_seconds, 300)
      ELSE 0
    END;

    UPDATE public.kickoff_matches
    SET timer_phase = v_next_phase,
        timer_status = 'running',
        timer_started_at = v_now,
        timer_accumulated_seconds = CASE WHEN v_next_phase <> v_match.timer_phase THEN 0 ELSE v_elapsed END,
        timer_phase_duration_seconds = v_phase_dur,
        status = CASE WHEN v_next_phase IN ('completed') THEN 'completed' ELSE 'live' END,
        updated_at = v_now
    WHERE id = p_match_id
    RETURNING * INTO v_match;

  ELSIF p_action = 'pause' THEN
    UPDATE public.kickoff_matches
    SET timer_status = 'paused',
        timer_started_at = NULL,
        timer_accumulated_seconds = v_elapsed,
        updated_at = v_now
    WHERE id = p_match_id
    RETURNING * INTO v_match;

  ELSIF p_action = 'resume' THEN
    UPDATE public.kickoff_matches
    SET timer_status = 'running',
        timer_started_at = v_now,
        status = 'live',
        updated_at = v_now
    WHERE id = p_match_id
    RETURNING * INTO v_match;

  ELSIF p_action = 'set_phase' THEN
    IF p_phase IS NULL OR p_phase = '' THEN
      RAISE EXCEPTION 'Phase is required for set_phase.';
    END IF;
    v_next_phase := p_phase;
    v_phase_dur := CASE v_next_phase
      WHEN 'first_half' THEN COALESCE(v_settings.half_duration_seconds, 600)
      WHEN 'second_half' THEN COALESCE(v_settings.half_duration_seconds, 600)
      WHEN 'halftime_break' THEN COALESCE(v_settings.break_duration_seconds, 300)
      WHEN 'extra_first_half' THEN COALESCE(v_settings.extra_half_duration_seconds, 300)
      WHEN 'extra_second_half' THEN COALESCE(v_settings.extra_half_duration_seconds, 300)
      WHEN 'extra_break' THEN COALESCE(v_settings.break_duration_seconds, 300)
      ELSE 0
    END;

    UPDATE public.kickoff_matches
    SET timer_phase = v_next_phase,
        timer_status = 'stopped',
        timer_started_at = NULL,
        timer_accumulated_seconds = 0,
        timer_phase_duration_seconds = v_phase_dur,
        status = CASE
          WHEN v_next_phase = 'pre_match' THEN 'scheduled'
          WHEN v_next_phase = 'completed' THEN 'completed'
          ELSE 'live'
        END,
        completed = (v_next_phase = 'completed'),
        updated_at = v_now
    WHERE id = p_match_id
    RETURNING * INTO v_match;

  ELSIF p_action = 'next_phase' THEN
    v_next_phase := CASE v_match.timer_phase
      WHEN 'pre_match' THEN 'first_half'
      WHEN 'first_half' THEN 'halftime_break'
      WHEN 'halftime_break' THEN 'second_half'
      WHEN 'second_half' THEN 'full_time'
      WHEN 'full_time' THEN 'extra_first_half'
      WHEN 'extra_first_half' THEN 'extra_break'
      WHEN 'extra_break' THEN 'extra_second_half'
      WHEN 'extra_second_half' THEN 'penalties'
      WHEN 'penalties' THEN 'completed'
      ELSE 'completed'
    END;
    v_phase_dur := CASE v_next_phase
      WHEN 'first_half' THEN COALESCE(v_settings.half_duration_seconds, 600)
      WHEN 'second_half' THEN COALESCE(v_settings.half_duration_seconds, 600)
      WHEN 'halftime_break' THEN COALESCE(v_settings.break_duration_seconds, 300)
      WHEN 'extra_first_half' THEN COALESCE(v_settings.extra_half_duration_seconds, 300)
      WHEN 'extra_second_half' THEN COALESCE(v_settings.extra_half_duration_seconds, 300)
      WHEN 'extra_break' THEN COALESCE(v_settings.break_duration_seconds, 300)
      ELSE 0
    END;

    UPDATE public.kickoff_matches
    SET timer_phase = v_next_phase,
        timer_status = 'stopped',
        timer_started_at = NULL,
        timer_accumulated_seconds = 0,
        timer_phase_duration_seconds = v_phase_dur,
        status = CASE WHEN v_next_phase = 'completed' THEN 'completed' ELSE 'live' END,
        completed = (v_next_phase = 'completed'),
        updated_at = v_now
    WHERE id = p_match_id
    RETURNING * INTO v_match;

  ELSIF p_action = 'reset' THEN
    v_phase_dur := CASE v_match.timer_phase
      WHEN 'first_half' THEN COALESCE(v_settings.half_duration_seconds, 600)
      WHEN 'second_half' THEN COALESCE(v_settings.half_duration_seconds, 600)
      WHEN 'halftime_break' THEN COALESCE(v_settings.break_duration_seconds, 300)
      WHEN 'extra_first_half' THEN COALESCE(v_settings.extra_half_duration_seconds, 300)
      WHEN 'extra_second_half' THEN COALESCE(v_settings.extra_half_duration_seconds, 300)
      WHEN 'extra_break' THEN COALESCE(v_settings.break_duration_seconds, 300)
      ELSE 0
    END;

    UPDATE public.kickoff_matches
    SET timer_status = 'stopped',
        timer_started_at = NULL,
        timer_accumulated_seconds = 0,
        timer_phase_duration_seconds = v_phase_dur,
        updated_at = v_now
    WHERE id = p_match_id
    RETURNING * INTO v_match;

  ELSIF p_action = 'end_match' THEN
    IF COALESCE(v_match.team1_score, 0) > COALESCE(v_match.team2_score, 0) THEN
      v_winner := v_match.team1_id;
    ELSIF COALESCE(v_match.team2_score, 0) > COALESCE(v_match.team1_score, 0) THEN
      v_winner := v_match.team2_id;
    ELSIF COALESCE(v_match.penalty_team1_score, 0) > COALESCE(v_match.penalty_team2_score, 0) THEN
      v_winner := v_match.team1_id;
    ELSIF COALESCE(v_match.penalty_team2_score, 0) > COALESCE(v_match.penalty_team1_score, 0) THEN
      v_winner := v_match.team2_id;
    ELSE
      v_winner := NULL;
    END IF;

    UPDATE public.kickoff_matches
    SET timer_phase = 'completed',
        timer_status = 'stopped',
        timer_started_at = NULL,
        timer_accumulated_seconds = v_elapsed,
        status = 'completed',
        completed = true,
        winner_team_id = v_winner,
        updated_at = v_now
    WHERE id = p_match_id
    RETURNING * INTO v_match;

  ELSE
    RAISE EXCEPTION 'Unknown timer action: %', p_action;
  END IF;

  RETURN to_jsonb(v_match);
END;
$$;
REVOKE ALL ON FUNCTION public.kickoff_timer_control(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kickoff_timer_control(uuid, text, text) TO authenticated;

-- 6) Penalty shootout kick recording RPC
CREATE OR REPLACE FUNCTION public.kickoff_record_penalty(
  p_match_id uuid,
  p_team_id uuid,
  p_scored boolean,
  p_player_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.kickoff_matches%ROWTYPE;
  v_kicks jsonb;
  v_t1 int;
  v_t2 int;
BEGIN
  IF NOT public.kickoff_is_official() THEN
    RAISE EXCEPTION 'Only match officials can record penalty kicks.';
  END IF;

  SELECT * INTO v_match FROM public.kickoff_matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.';
  END IF;
  IF p_team_id NOT IN (v_match.team1_id, v_match.team2_id) THEN
    RAISE EXCEPTION 'Team is not part of this match.';
  END IF;

  v_kicks := COALESCE(v_match.penalty_kicks, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'id', gen_random_uuid(),
    'team_id', p_team_id,
    'scored', p_scored,
    'player_name', NULLIF(trim(COALESCE(p_player_name, '')), ''),
    'at', now()
  ));

  SELECT
    count(*) FILTER (WHERE (k->>'team_id')::uuid = v_match.team1_id AND (k->>'scored')::boolean IS TRUE),
    count(*) FILTER (WHERE (k->>'team_id')::uuid = v_match.team2_id AND (k->>'scored')::boolean IS TRUE)
  INTO v_t1, v_t2
  FROM jsonb_array_elements(v_kicks) k;

  UPDATE public.kickoff_matches
  SET timer_phase = CASE WHEN timer_phase IN ('pre_match', 'completed') THEN 'penalties' ELSE timer_phase END,
      penalty_kicks = v_kicks,
      penalty_team1_score = COALESCE(v_t1, 0),
      penalty_team2_score = COALESCE(v_t2, 0),
      updated_at = now()
  WHERE id = p_match_id
  RETURNING * INTO v_match;

  RETURN to_jsonb(v_match);
END;
$$;
REVOKE ALL ON FUNCTION public.kickoff_record_penalty(uuid, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kickoff_record_penalty(uuid, uuid, boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.kickoff_undo_penalty(p_match_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.kickoff_matches%ROWTYPE;
  v_kicks jsonb;
  v_len int;
  v_t1 int := 0;
  v_t2 int := 0;
BEGIN
  IF NOT public.kickoff_is_official() THEN
    RAISE EXCEPTION 'Only match officials can undo penalty kicks.';
  END IF;

  SELECT * INTO v_match FROM public.kickoff_matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.';
  END IF;

  v_kicks := COALESCE(v_match.penalty_kicks, '[]'::jsonb);
  v_len := jsonb_array_length(v_kicks);
  IF v_len > 0 THEN
    SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb) INTO v_kicks
    FROM jsonb_array_elements(v_kicks) WITH ORDINALITY AS t(elem, ord)
    WHERE ord < v_len;
  END IF;

  SELECT
    count(*) FILTER (WHERE (k->>'team_id')::uuid = v_match.team1_id AND (k->>'scored')::boolean IS TRUE),
    count(*) FILTER (WHERE (k->>'team_id')::uuid = v_match.team2_id AND (k->>'scored')::boolean IS TRUE)
  INTO v_t1, v_t2
  FROM jsonb_array_elements(v_kicks) k;

  UPDATE public.kickoff_matches
  SET penalty_kicks = v_kicks,
      penalty_team1_score = COALESCE(v_t1, 0),
      penalty_team2_score = COALESCE(v_t2, 0),
      updated_at = now()
  WHERE id = p_match_id
  RETURNING * INTO v_match;

  RETURN to_jsonb(v_match);
END;
$$;
REVOKE ALL ON FUNCTION public.kickoff_undo_penalty(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kickoff_undo_penalty(uuid) TO authenticated;

-- 6b) Kickoff managers can read unimported form_responses for the linked registration form
CREATE OR REPLACE FUNCTION public.get_kickoff_form_registrations(p_form_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_form_id uuid;
  v_fields jsonb := '[]'::jsonb;
  v_responses jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.can_manage_kickoff(auth.uid()) THEN
    RAISE EXCEPTION 'Only Kick Off managers can view registration responses.';
  END IF;

  v_form_id := p_form_id;
  IF v_form_id IS NULL THEN
    SELECT registration_form_id INTO v_form_id
    FROM public.tournament_settings
    ORDER BY updated_at DESC NULLS LAST
    LIMIT 1;
  END IF;

  IF v_form_id IS NULL THEN
    RETURN jsonb_build_object('form_id', NULL, 'fields', '[]'::jsonb, 'responses', '[]'::jsonb);
  END IF;

  SELECT COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', ff.id, 'label', ff.label, 'field_type', ff.field_type) ORDER BY ff.order_index ASC)
    FROM public.form_fields ff
    WHERE ff.form_id = v_form_id
  ), '[]'::jsonb) INTO v_fields;

  SELECT COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', fr.id,
      'responses', fr.responses,
      'created_at', fr.created_at
    ) ORDER BY fr.created_at ASC)
    FROM public.form_responses fr
    WHERE fr.form_id = v_form_id
      AND NOT COALESCE(fr.is_test, false)
  ), '[]'::jsonb) INTO v_responses;

  RETURN jsonb_build_object(
    'form_id', v_form_id,
    'fields', v_fields,
    'responses', v_responses
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_kickoff_form_registrations(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_kickoff_form_registrations(uuid) TO authenticated;

-- 7) Update get_kickoff_public_bundle() to expose timer, confirmation, and penalty fields
CREATE OR REPLACE FUNCTION public.get_kickoff_public_bundle()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_settings public.tournament_settings%ROWTYPE;
  v_event jsonb := NULL;
  v_form jsonb := NULL;
  v_teams jsonb := '[]'::jsonb;
  v_matches jsonb := '[]'::jsonb;
  v_participants jsonb := '[]'::jsonb;
  v_pending jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_settings FROM public.tournament_settings ORDER BY updated_at DESC NULLS LAST LIMIT 1;

  IF v_settings.event_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', e.id,
      'title', e.title,
      'description', e.description,
      'event_date', COALESCE(e.event_date::text, e.date::text),
      'location', e.location,
      'poster_url', e.poster_url,
      'registration_fee', e.registration_fee
    ) INTO v_event
    FROM public.events e WHERE e.id = v_settings.event_id;

    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'id', ep.id,
        'name', ep.participant_name,
        'group', COALESCE(ep.participant_group, 'Registered'),
        'created_at', ep.created_at
      ) ORDER BY ep.created_at ASC
    ), '[]'::jsonb) INTO v_participants
    FROM public.event_participants ep
    WHERE ep.event_id = v_settings.event_id
      AND ep.form_response_id IS NULL;
  END IF;

  IF v_settings.registration_form_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', f.id,
      'title', f.title,
      'description', f.description,
      'is_active', f.is_active
    ) INTO v_form
    FROM public.forms f WHERE f.id = v_settings.registration_form_id;

    SELECT COALESCE(jsonb_agg(
      jsonb_build_object('id', fr.id, 'created_at', fr.created_at, 'answers', a.answers)
      ORDER BY fr.created_at ASC
    ), '[]'::jsonb) INTO v_pending
    FROM public.form_responses fr
    CROSS JOIN LATERAL (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('label', x.label, 'value', x.value)), '[]'::jsonb) AS answers
      FROM (
        SELECT COALESCE(ff.label, e.key) AS label, e.value
        FROM jsonb_each(CASE WHEN jsonb_typeof(fr.responses) = 'object' THEN fr.responses ELSE '{}'::jsonb END) e
        LEFT JOIN public.form_fields ff ON ff.form_id = fr.form_id AND ff.id::text = e.key
      ) x
      WHERE x.label NOT LIKE '\_%'
        AND x.label ~* '(team|squad|captain|leader|player|roster|member|teammate|\msubs?\M|substitut|name)'
        AND x.label !~* '(mail|phone|mobile|contact|whatsapp|roll|reg\.?\s*no|register|upi|utr|transaction|payment|screenshot|proof|college\s*id|address|submit|upload|file|document|attach|link)'
    ) a
    WHERE fr.form_id = v_settings.registration_form_id
      AND NOT COALESCE(fr.is_test, false)
      AND NOT EXISTS (SELECT 1 FROM public.kickoff_teams t WHERE t.form_response_id = fr.id);
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', t.id,
      'name', t.name,
      'captain_name', t.captain_name,
      'group_name', COALESCE(t.group_name, 'Group A'),
      'approved', t.approved,
      'created_at', t.created_at,
      'players', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', p.id,
            'name', p.name,
            'jersey_number', p.jersey_number,
            'role_type', COALESCE(p.role_type, 'starter')
          ) ORDER BY COALESCE(p.jersey_number, 999) ASC, p.created_at ASC
        )
        FROM public.kickoff_players p
        WHERE p.team_id = t.id
      ), '[]'::jsonb)
    ) ORDER BY t.created_at ASC
  ), '[]'::jsonb) INTO v_teams
  FROM public.kickoff_teams t
  WHERE t.approved IS TRUE;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', m.id,
      'team1_id', m.team1_id,
      'team2_id', m.team2_id,
      'team1_name', t1.name,
      'team2_name', t2.name,
      'team1_score', COALESCE(m.team1_score, 0),
      'team2_score', COALESCE(m.team2_score, 0),
      'match_date', m.match_date,
      'round', COALESCE(m.round, 'group'),
      'group_name', m.group_name,
      'venue', m.venue,
      'status', COALESCE(m.status, CASE WHEN m.completed THEN 'completed' ELSE 'scheduled' END),
      'completed', COALESCE(m.completed, false),
      'winner_team_id', m.winner_team_id,
      'notes', m.notes,
      'toss_winner_team_id', m.toss_winner_team_id,
      'toss_at', m.toss_at,
      'squad_confirmed_at', m.squad_confirmed_at,
      'timer_phase', COALESCE(m.timer_phase, 'pre_match'),
      'timer_status', COALESCE(m.timer_status, 'stopped'),
      'timer_started_at', m.timer_started_at,
      'timer_accumulated_seconds', COALESCE(m.timer_accumulated_seconds, 0),
      'timer_phase_duration_seconds', COALESCE(m.timer_phase_duration_seconds, COALESCE(v_settings.half_duration_seconds, 600)),
      'penalty_team1_score', COALESCE(m.penalty_team1_score, 0),
      'penalty_team2_score', COALESCE(m.penalty_team2_score, 0),
      'penalty_kicks', COALESCE(m.penalty_kicks, '[]'::jsonb),
      'squads_submitted', COALESCE((
        SELECT jsonb_agg(s.team_id) FROM public.kickoff_match_squads s WHERE s.match_id = m.id
      ), '[]'::jsonb),
      'squads', CASE WHEN m.toss_at IS NULL THEN '[]'::jsonb ELSE COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'team_id', s.team_id,
          'players', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id', sp.id, 'name', sp.name, 'jersey_number', sp.jersey_number)
                             ORDER BY COALESCE(sp.jersey_number, 999) ASC, sp.name ASC)
            FROM public.kickoff_players sp WHERE sp.id = ANY (s.player_ids)
          ), '[]'::jsonb)
        ))
        FROM public.kickoff_match_squads s WHERE s.match_id = m.id
      ), '[]'::jsonb) END,
      'goals', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', g.id,
            'team_id', g.team_id,
            'player_id', g.player_id,
            'player_name', gp.name,
            'minute', g.minute
          ) ORDER BY g.minute ASC NULLS LAST, g.created_at ASC
        )
        FROM public.kickoff_goals g
        LEFT JOIN public.kickoff_players gp ON gp.id = g.player_id
        WHERE g.match_id = m.id
      ), '[]'::jsonb),
      'lineups', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', l.id,
            'team_id', l.team_id,
            'player_id', l.player_id,
            'player_name', lp.name,
            'jersey_number', lp.jersey_number,
            'lineup_role', l.lineup_role,
            'replaced_player_id', l.replaced_player_id,
            'replaced_player_name', rp.name,
            'sub_minute', l.sub_minute
          ) ORDER BY l.lineup_role ASC, COALESCE(lp.jersey_number, 999) ASC
        )
        FROM public.kickoff_match_lineups l
        JOIN public.kickoff_players lp ON lp.id = l.player_id
        LEFT JOIN public.kickoff_players rp ON rp.id = l.replaced_player_id
        WHERE l.match_id = m.id
      ), '[]'::jsonb)
    ) ORDER BY m.match_date ASC
  ), '[]'::jsonb) INTO v_matches
  FROM public.kickoff_matches m
  LEFT JOIN public.kickoff_teams t1 ON t1.id = m.team1_id
  LEFT JOIN public.kickoff_teams t2 ON t2.id = m.team2_id;

  RETURN jsonb_build_object(
    'settings', to_jsonb(v_settings),
    'event', v_event,
    'form', v_form,
    'teams', v_teams,
    'matches', v_matches,
    'participants', v_participants,
    'pending_registrations', v_pending
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_kickoff_public_bundle() TO anon, authenticated;

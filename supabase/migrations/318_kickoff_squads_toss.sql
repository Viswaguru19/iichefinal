-- Kick Off phase 2: referees, per-match squads picked by captains, and a server-side toss.

-- 1) Referees (portal users who run matches). Managed from the portal; admins always count as officials.
CREATE TABLE IF NOT EXISTS public.kickoff_referees (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.kickoff_referees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Kickoff managers manage referees" ON public.kickoff_referees;
CREATE POLICY "Kickoff managers manage referees" ON public.kickoff_referees FOR ALL TO authenticated
  USING (public.can_manage_kickoff(auth.uid()))
  WITH CHECK (public.can_manage_kickoff(auth.uid()));

DROP POLICY IF EXISTS "Referees read themselves" ON public.kickoff_referees;
CREATE POLICY "Referees read themselves" ON public.kickoff_referees FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.kickoff_is_official()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.can_manage_kickoff(auth.uid())
    OR EXISTS (SELECT 1 FROM public.kickoff_referees r WHERE r.user_id = auth.uid())
  );
$$;
REVOKE ALL ON FUNCTION public.kickoff_is_official() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kickoff_is_official() TO authenticated;

-- 2) Toss result on the match.
ALTER TABLE public.kickoff_matches
  ADD COLUMN IF NOT EXISTS toss_winner_team_id uuid REFERENCES public.kickoff_teams(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS toss_at timestamptz,
  ADD COLUMN IF NOT EXISTS toss_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- 3) Squads: each captain picks the players for one match. Read only through the functions below.
CREATE TABLE IF NOT EXISTS public.kickoff_match_squads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.kickoff_matches(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.kickoff_teams(id) ON DELETE CASCADE,
  player_ids uuid[] NOT NULL,
  submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, team_id)
);
ALTER TABLE public.kickoff_match_squads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Kickoff managers manage squads" ON public.kickoff_match_squads;
CREATE POLICY "Kickoff managers manage squads" ON public.kickoff_match_squads FOR ALL TO authenticated
  USING (public.can_manage_kickoff(auth.uid()))
  WITH CHECK (public.can_manage_kickoff(auth.uid()));

-- Teams captained by the caller (the account that submitted the registration form).
CREATE OR REPLACE FUNCTION public.kickoff_my_team_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(array_agg(t.id), '{}'::uuid[])
  FROM public.kickoff_teams t
  JOIN public.form_responses r ON r.id = t.form_response_id
  WHERE auth.uid() IS NOT NULL AND r.user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.kickoff_my_team_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kickoff_my_team_ids() TO authenticated;

CREATE OR REPLACE FUNCTION public.kickoff_my_access()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'official', public.kickoff_is_official(),
    'team_ids', to_jsonb(public.kickoff_my_team_ids())
  );
$$;
REVOKE ALL ON FUNCTION public.kickoff_my_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kickoff_my_access() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_kickoff_squads()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'match_id', s.match_id, 'team_id', s.team_id, 'player_ids', to_jsonb(s.player_ids), 'submitted_at', s.submitted_at
  )), '[]'::jsonb)
  FROM public.kickoff_match_squads s
  WHERE s.team_id = ANY (public.kickoff_my_team_ids());
$$;
REVOKE ALL ON FUNCTION public.get_my_kickoff_squads() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_kickoff_squads() TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_kickoff_match_squad(p_match_id uuid, p_player_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.kickoff_matches%ROWTYPE;
  v_team uuid;
  v_need int;
  v_ids uuid[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please log in as a team captain first.';
  END IF;

  SELECT * INTO v_match FROM public.kickoff_matches WHERE id = p_match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.';
  END IF;

  IF v_match.team1_id = ANY (public.kickoff_my_team_ids()) THEN
    v_team := v_match.team1_id;
  ELSIF v_match.team2_id = ANY (public.kickoff_my_team_ids()) THEN
    v_team := v_match.team2_id;
  ELSE
    RAISE EXCEPTION 'You are not the captain of a team in this match.';
  END IF;

  IF v_match.toss_at IS NOT NULL OR COALESCE(v_match.completed, false)
     OR COALESCE(v_match.status, 'scheduled') <> 'scheduled' THEN
    RAISE EXCEPTION 'The squad is locked for this match.';
  END IF;

  SELECT COALESCE(playing_count, 7) INTO v_need FROM public.tournament_settings LIMIT 1;
  v_need := COALESCE(v_need, 7);

  SELECT COALESCE(array_agg(DISTINCT x), '{}'::uuid[]) INTO v_ids FROM unnest(COALESCE(p_player_ids, '{}'::uuid[])) x;
  IF COALESCE(array_length(v_ids, 1), 0) <> v_need THEN
    RAISE EXCEPTION 'Pick exactly % players.', v_need;
  END IF;

  IF (SELECT count(*) FROM public.kickoff_players p WHERE p.team_id = v_team AND p.id = ANY (v_ids)) <> v_need THEN
    RAISE EXCEPTION 'Every selected player must belong to your team.';
  END IF;

  INSERT INTO public.kickoff_match_squads (match_id, team_id, player_ids, submitted_by)
  VALUES (p_match_id, v_team, v_ids, auth.uid())
  ON CONFLICT (match_id, team_id)
  DO UPDATE SET player_ids = EXCLUDED.player_ids, submitted_by = EXCLUDED.submitted_by, updated_at = now();

  RETURN jsonb_build_object('match_id', p_match_id, 'team_id', v_team, 'player_ids', to_jsonb(v_ids));
END;
$$;
REVOKE ALL ON FUNCTION public.submit_kickoff_match_squad(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_kickoff_match_squad(uuid, uuid[]) TO authenticated;

-- 4) Toss: one fair draw on the server, only when both squads are in.
CREATE OR REPLACE FUNCTION public.kickoff_flip_toss(p_match_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.kickoff_matches%ROWTYPE;
  v_winner uuid;
  v_missing text;
BEGIN
  IF NOT public.kickoff_is_official() THEN
    RAISE EXCEPTION 'Only match officials can run the toss.';
  END IF;

  SELECT * INTO v_match FROM public.kickoff_matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.';
  END IF;
  IF v_match.toss_at IS NOT NULL THEN
    RAISE EXCEPTION 'The toss has already been done for this match.';
  END IF;
  IF COALESCE(v_match.completed, false) OR COALESCE(v_match.status, 'scheduled') <> 'scheduled' THEN
    RAISE EXCEPTION 'This match has already started.';
  END IF;

  SELECT string_agg(t.name, ' and ') INTO v_missing
  FROM public.kickoff_teams t
  WHERE t.id IN (v_match.team1_id, v_match.team2_id)
    AND NOT EXISTS (SELECT 1 FROM public.kickoff_match_squads s WHERE s.match_id = p_match_id AND s.team_id = t.id);
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Waiting for the squad from %.', v_missing;
  END IF;

  v_winner := CASE WHEN random() < 0.5 THEN v_match.team1_id ELSE v_match.team2_id END;

  UPDATE public.kickoff_matches
  SET toss_winner_team_id = v_winner, toss_at = now(), toss_by = auth.uid(), updated_at = now()
  WHERE id = p_match_id;

  RETURN jsonb_build_object('match_id', p_match_id, 'toss_winner_team_id', v_winner);
END;
$$;
REVOKE ALL ON FUNCTION public.kickoff_flip_toss(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kickoff_flip_toss(uuid) TO authenticated;

-- Managers can undo a toss before the match starts (for example after a wrong squad).
CREATE OR REPLACE FUNCTION public.kickoff_reset_toss(p_match_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.can_manage_kickoff(auth.uid()) THEN
    RAISE EXCEPTION 'Only Kick Off managers can reset a toss.';
  END IF;
  UPDATE public.kickoff_matches
  SET toss_winner_team_id = NULL, toss_at = NULL, toss_by = NULL, updated_at = now()
  WHERE id = p_match_id AND COALESCE(status, 'scheduled') = 'scheduled' AND NOT COALESCE(completed, false);
END;
$$;
REVOKE ALL ON FUNCTION public.kickoff_reset_toss(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kickoff_reset_toss(uuid) TO authenticated;

-- 5) Public bundle: toss result always; squad names only after the toss, so opponents cannot peek.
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
      AND ep.form_response_id IS NULL; -- form registrations appear as registration cards instead
  END IF;

  IF v_settings.registration_form_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', f.id,
      'title', f.title,
      'description', f.description,
      'is_active', f.is_active
    ) INTO v_form
    FROM public.forms f WHERE f.id = v_settings.registration_form_id;

    -- Form registrations not yet confirmed as teams; only team, captain and player answers leave the database.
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

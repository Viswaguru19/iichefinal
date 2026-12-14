-- Kickoff 7v7 Tournament Full System + Portal Form Sync + Public Site Bundle

-- 1. Extend tournament_settings
ALTER TABLE public.tournament_settings
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS venue TEXT,
  ADD COLUMN IF NOT EXISTS event_id UUID REFERENCES public.events(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS registration_form_id UUID REFERENCES public.forms(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS points_win INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS points_draw INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS points_loss INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS playing_count INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS squad_limit INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS table_topper_team_id UUID REFERENCES public.kickoff_teams(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS table_topper_note TEXT,
  ADD COLUMN IF NOT EXISTS winner_team_id UUID REFERENCES public.kickoff_teams(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS runner_up_team_id UUID REFERENCES public.kickoff_teams(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS winner_announced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS winner_banner_note TEXT;

-- Ensure at least one tournament_settings row exists
INSERT INTO public.tournament_settings (is_active, tournament_name)
SELECT false, 'Kickoff 7v7 Tournament'
WHERE NOT EXISTS (SELECT 1 FROM public.tournament_settings);

-- 2. Extend kickoff_teams & kickoff_players
ALTER TABLE public.kickoff_teams
  ADD COLUMN IF NOT EXISTS form_response_id UUID REFERENCES public.form_responses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS captain_name TEXT,
  ADD COLUMN IF NOT EXISTS captain_email TEXT,
  ADD COLUMN IF NOT EXISTS captain_roll TEXT,
  ADD COLUMN IF NOT EXISTS group_name TEXT DEFAULT 'Group A';

CREATE UNIQUE INDEX IF NOT EXISTS idx_kickoff_teams_form_response_id
  ON public.kickoff_teams(form_response_id)
  WHERE form_response_id IS NOT NULL;

ALTER TABLE public.kickoff_players
  ADD COLUMN IF NOT EXISTS role_type TEXT NOT NULL DEFAULT 'starter',
  ADD COLUMN IF NOT EXISTS roll_number TEXT;

-- 3. Extend kickoff_matches
ALTER TABLE public.kickoff_matches
  ADD COLUMN IF NOT EXISTS group_name TEXT,
  ADD COLUMN IF NOT EXISTS venue TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'scheduled',
  ADD COLUMN IF NOT EXISTS notes TEXT;

-- 4. Match lineups & substitutes used per match
CREATE TABLE IF NOT EXISTS public.kickoff_match_lineups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.kickoff_matches(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.kickoff_teams(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES public.kickoff_players(id) ON DELETE CASCADE,
  lineup_role TEXT NOT NULL DEFAULT 'starter' CHECK (lineup_role IN ('starter', 'sub_unused', 'sub_used')),
  replaced_player_id UUID REFERENCES public.kickoff_players(id) ON DELETE SET NULL,
  sub_minute INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (match_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_kickoff_match_lineups_match
  ON public.kickoff_match_lineups(match_id, team_id);

-- 5. Manager helper
CREATE OR REPLACE FUNCTION public.can_manage_kickoff(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_uid
      AND (
        p.is_admin IS TRUE
        OR p.is_faculty IS TRUE
        OR p.role::text IN ('super_admin', 'secretary')
      )
  )
  OR EXISTS (
    SELECT 1
    FROM public.committee_members cm
    JOIN public.committees c ON c.id = cm.committee_id
    WHERE cm.user_id = p_uid
      AND lower(c.name) LIKE '%social%environment%'
      AND cm.position IN ('head', 'co_head')
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_kickoff(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_kickoff(uuid) TO authenticated, service_role;

-- 6. RLS policies
ALTER TABLE public.tournament_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kickoff_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kickoff_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kickoff_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kickoff_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kickoff_match_lineups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tournament settings viewable by everyone" ON public.tournament_settings;
CREATE POLICY "Tournament settings viewable by everyone" ON public.tournament_settings FOR SELECT USING (true);
DROP POLICY IF EXISTS "Kickoff managers update settings" ON public.tournament_settings;
CREATE POLICY "Kickoff managers update settings" ON public.tournament_settings FOR ALL TO authenticated
  USING (public.can_manage_kickoff(auth.uid()))
  WITH CHECK (public.can_manage_kickoff(auth.uid()));

DROP POLICY IF EXISTS "Kickoff teams are viewable by everyone" ON public.kickoff_teams;
CREATE POLICY "Kickoff teams are viewable by everyone" ON public.kickoff_teams FOR SELECT USING (true);
DROP POLICY IF EXISTS "Kickoff managers manage teams" ON public.kickoff_teams;
CREATE POLICY "Kickoff managers manage teams" ON public.kickoff_teams FOR ALL TO authenticated
  USING (public.can_manage_kickoff(auth.uid()))
  WITH CHECK (public.can_manage_kickoff(auth.uid()));

DROP POLICY IF EXISTS "Kickoff players are viewable by everyone" ON public.kickoff_players;
CREATE POLICY "Kickoff players are viewable by everyone" ON public.kickoff_players FOR SELECT USING (true);
DROP POLICY IF EXISTS "Kickoff managers manage players" ON public.kickoff_players;
CREATE POLICY "Kickoff managers manage players" ON public.kickoff_players FOR ALL TO authenticated
  USING (public.can_manage_kickoff(auth.uid()))
  WITH CHECK (public.can_manage_kickoff(auth.uid()));

DROP POLICY IF EXISTS "Kickoff matches are viewable by everyone" ON public.kickoff_matches;
CREATE POLICY "Kickoff matches are viewable by everyone" ON public.kickoff_matches FOR SELECT USING (true);
DROP POLICY IF EXISTS "Kickoff managers manage matches" ON public.kickoff_matches;
CREATE POLICY "Kickoff managers manage matches" ON public.kickoff_matches FOR ALL TO authenticated
  USING (public.can_manage_kickoff(auth.uid()))
  WITH CHECK (public.can_manage_kickoff(auth.uid()));

DROP POLICY IF EXISTS "Kickoff goals are viewable by everyone" ON public.kickoff_goals;
CREATE POLICY "Kickoff goals are viewable by everyone" ON public.kickoff_goals FOR SELECT USING (true);
DROP POLICY IF EXISTS "Kickoff managers manage goals" ON public.kickoff_goals;
CREATE POLICY "Kickoff managers manage goals" ON public.kickoff_goals FOR ALL TO authenticated
  USING (public.can_manage_kickoff(auth.uid()))
  WITH CHECK (public.can_manage_kickoff(auth.uid()));

DROP POLICY IF EXISTS "Kickoff lineups viewable by everyone" ON public.kickoff_match_lineups;
CREATE POLICY "Kickoff lineups viewable by everyone" ON public.kickoff_match_lineups FOR SELECT USING (true);
DROP POLICY IF EXISTS "Kickoff managers manage lineups" ON public.kickoff_match_lineups;
CREATE POLICY "Kickoff managers manage lineups" ON public.kickoff_match_lineups FOR ALL TO authenticated
  USING (public.can_manage_kickoff(auth.uid()))
  WITH CHECK (public.can_manage_kickoff(auth.uid()));

-- 7. Public bundle RPC for the standalone Kickoff website (no PII leaked)
CREATE OR REPLACE FUNCTION public.get_kickoff_public_bundle()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.tournament_settings%ROWTYPE;
  v_event jsonb := NULL;
  v_form jsonb := NULL;
  v_teams jsonb := '[]'::jsonb;
  v_matches jsonb := '[]'::jsonb;
  v_participants jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_settings FROM public.tournament_settings ORDER BY updated_at DESC NULLS LAST LIMIT 1;

  IF v_settings.event_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', e.id,
      'title', e.title,
      'description', e.description,
      'event_date', COALESCE(e.event_date::text, e.date::text),
      'location', e.location,
      'poster_url', e.poster_url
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
    WHERE ep.event_id = v_settings.event_id;
  END IF;

  IF v_settings.registration_form_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', f.id,
      'title', f.title,
      'description', f.description,
      'is_active', f.is_active
    ) INTO v_form
    FROM public.forms f WHERE f.id = v_settings.registration_form_id;

    -- If no event participants yet, also expose safe participant names from form_responses
    IF jsonb_array_length(v_participants) = 0 THEN
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'id', fr.id,
          'name', COALESCE(
            fr.responses->>'Team Name',
            fr.responses->>'team_name',
            fr.responses->>'Name',
            fr.responses->>'Full Name',
            'Registered Entry'
          ),
          'group', 'Form Registration',
          'created_at', fr.created_at
        ) ORDER BY fr.created_at ASC
      ), '[]'::jsonb) INTO v_participants
      FROM public.form_responses fr
      WHERE fr.form_id = v_settings.registration_form_id;
    END IF;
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
    'participants', v_participants
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_kickoff_public_bundle() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_kickoff_public_bundle() TO anon, authenticated, service_role;

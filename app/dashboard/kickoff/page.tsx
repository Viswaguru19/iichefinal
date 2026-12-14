'use client';

import PortalLoadingScreen from '@/components/PortalLoadingScreen';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import Link from 'next/link';
import {
  Trophy,
  Check,
  X,
  Power,
  RefreshCw,
  Plus,
  Calendar,
  Users,
  Award,
  Settings,
  Save,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { formatPortalDate, formatPortalDateTime } from '@/lib/portal-date';
import {
  computeKickoffStandings,
  getKickoffSiteUrl,
  parseKickoffTeamFromFormResponse,
  type KickoffMatch,
  type KickoffPlayer,
  type KickoffTeam,
} from '@/lib/kickoff';

type TabKey = 'setup' | 'teams' | 'matches' | 'standings';

interface TournamentSettingsRow {
  id: string;
  is_active: boolean;
  tournament_name: string | null;
  description?: string | null;
  venue?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  event_id?: string | null;
  registration_form_id?: string | null;
  points_win?: number | null;
  points_draw?: number | null;
  points_loss?: number | null;
  playing_count?: number | null;
  squad_limit?: number | null;
  table_topper_team_id?: string | null;
  table_topper_note?: string | null;
  winner_team_id?: string | null;
  runner_up_team_id?: string | null;
  winner_announced_at?: string | null;
  winner_banner_note?: string | null;
}

export default function KickoffControlPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<TabKey>('setup');

  const [settings, setSettings] = useState<TournamentSettingsRow | null>(null);
  const [eventsList, setEventsList] = useState<Array<{ id: string; title: string }>>([]);
  const [formsList, setFormsList] = useState<Array<{ id: string; title: string }>>([]);
  const [teams, setTeams] = useState<KickoffTeam[]>([]);
  const [matches, setMatches] = useState<KickoffMatch[]>([]);
  const [syncingForm, setSyncingForm] = useState(false);

  // Settings form state
  const [tName, setTName] = useState('Kickoff 7v7 Tournament');
  const [tDesc, setTDesc] = useState('');
  const [tVenue, setTVenue] = useState('');
  const [tStart, setTStart] = useState('');
  const [tEnd, setTEnd] = useState('');
  const [tEventId, setTEventId] = useState('');
  const [tFormId, setTFormId] = useState('');
  const [ptsWin, setPtsWin] = useState(3);
  const [ptsDraw, setPtsDraw] = useState(1);
  const [ptsLoss, setPtsLoss] = useState(0);

  // Add manual team state
  const [showAddTeam, setShowAddTeam] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamCaptain, setNewTeamCaptain] = useState('');
  const [newTeamGroup, setNewTeamGroup] = useState('Group A');
  const [newTeamPlayersText, setNewTeamPlayersText] = useState('');

  // Edit team squad modal
  const [editingTeam, setEditingTeam] = useState<KickoffTeam | null>(null);
  const [newPlayerName, setNewPlayerName] = useState('');
  const [newPlayerRole, setNewPlayerRole] = useState<'starter' | 'sub'>('starter');

  // Create match modal
  const [showAddMatch, setShowAddMatch] = useState(false);
  const [mTeam1, setMTeam1] = useState('');
  const [mTeam2, setMTeam2] = useState('');
  const [mDate, setMDate] = useState('');
  const [mRound, setMRound] = useState('group');
  const [mGroup, setMGroup] = useState('Group A');
  const [mVenue, setMVenue] = useState('');

  // Match center (score + goals + 7v7 lineup & subs)
  const [activeMatch, setActiveMatch] = useState<KickoffMatch | null>(null);
  const [score1, setScore1] = useState(0);
  const [score2, setScore2] = useState(0);
  const [mStatus, setMStatus] = useState<'scheduled' | 'live' | 'completed'>('scheduled');
  const [goalTeamId, setGoalTeamId] = useState('');
  const [goalPlayerId, setGoalPlayerId] = useState('');
  const [goalMinute, setGoalMinute] = useState('');
  const [subTeamId, setSubTeamId] = useState('');
  const [subInPlayerId, setSubInPlayerId] = useState('');
  const [subOutPlayerId, setSubOutPlayerId] = useState('');
  const [subMinute, setSubMinute] = useState('');

  // Awards state
  const [topperTeamId, setTopperTeamId] = useState('');
  const [topperNote, setTopperNote] = useState('');
  const [winnerTeamId, setWinnerTeamId] = useState('');
  const [runnerUpTeamId, setRunnerUpTeamId] = useState('');
  const [winnerNote, setWinnerNote] = useState('');

  const loadData = useCallback(async () => {
    const [settingsRes, teamsRes, matchesRes, eventsRes, formsRes] = await Promise.all([
      supabase.from('tournament_settings').select('*').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
      supabase
        .from('kickoff_teams')
        .select('*, kickoff_players(*)')
        .order('created_at', { ascending: true }),
      supabase
        .from('kickoff_matches')
        .select(`
          *,
          team1:kickoff_teams!kickoff_matches_team1_id_fkey(name),
          team2:kickoff_teams!kickoff_matches_team2_id_fkey(name),
          goals:kickoff_goals(*),
          lineups:kickoff_match_lineups(*, player:player_id(name, jersey_number), replaced:replaced_player_id(name))
        `)
        .order('match_date', { ascending: true }),
      supabase.from('events').select('id, title').order('created_at', { ascending: false }).limit(40),
      supabase.from('forms').select('id, title').order('created_at', { ascending: false }).limit(40),
    ]);

    const s = (settingsRes.data as TournamentSettingsRow | null) || null;
    setSettings(s);
    if (s) {
      setTName(s.tournament_name || 'Kickoff 7v7 Tournament');
      setTDesc(s.description || '');
      setTVenue(s.venue || '');
      setTStart(s.start_date ? s.start_date.slice(0, 16) : '');
      setTEnd(s.end_date ? s.end_date.slice(0, 16) : '');
      setTEventId(s.event_id || '');
      setTFormId(s.registration_form_id || '');
      setPtsWin(s.points_win ?? 3);
      setPtsDraw(s.points_draw ?? 1);
      setPtsLoss(s.points_loss ?? 0);
      setTopperTeamId(s.table_topper_team_id || '');
      setTopperNote(s.table_topper_note || '');
      setWinnerTeamId(s.winner_team_id || '');
      setRunnerUpTeamId(s.runner_up_team_id || '');
      setWinnerNote(s.winner_banner_note || '');
    }

    const loadedTeams = (teamsRes.data as KickoffTeam[]) || [];
    setTeams(loadedTeams);

    const loadedMatches = ((matchesRes.data as any[]) || []).map((m) => ({
      ...m,
      lineups: (m.lineups || []).map((l: any) => ({
        ...l,
        player_name: l.player?.name || 'Player',
        jersey_number: l.player?.jersey_number ?? null,
        replaced_player_name: l.replaced?.name || null,
      })),
    })) as KickoffMatch[];
    setMatches(loadedMatches);

    setEventsList((eventsRes.data as Array<{ id: string; title: string }>) || []);
    setFormsList((formsRes.data as Array<{ id: string; title: string }>) || []);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.replace('/login');
        return;
      }
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, is_admin, is_faculty')
        .eq('id', user.id)
        .single();

      const isAdmin =
        profile?.role === 'super_admin' ||
        profile?.role === 'secretary' ||
        profile?.is_admin ||
        profile?.is_faculty;

      if (!isAdmin) {
        const { data: memberships } = await supabase
          .from('committee_members')
          .select('position, committees(name)')
          .eq('user_id', user.id);

        const isSocialEnvHead = (memberships || []).some(
          (m: any) =>
            String(m.committees?.name || '').toLowerCase().includes('social') &&
            (m.position === 'head' || m.position === 'co_head'),
        );
        if (!isSocialEnvHead) {
          toast.error('Access denied — Admins and Social & Environmental heads only');
          router.replace('/dashboard');
          return;
        }
      }

      await loadData();
    })();
  }, [loadData, router, supabase]);

  const approvedTeams = useMemo(() => teams.filter((t) => t.approved), [teams]);
  const pendingTeams = useMemo(() => teams.filter((t) => !t.approved), [teams]);

  const standings = useMemo(
    () =>
      computeKickoffStandings(approvedTeams, matches, {
        pointsWin: ptsWin,
        pointsDraw: ptsDraw,
        pointsLoss: ptsLoss,
      }),
    [approvedTeams, matches, ptsWin, ptsDraw, ptsLoss],
  );

  const saveTournamentSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const { error } = await (supabase as any)
        .from('tournament_settings')
        .update({
          tournament_name: tName.trim() || 'Kickoff 7v7 Tournament',
          description: tDesc.trim() || null,
          venue: tVenue.trim() || null,
          start_date: tStart ? new Date(tStart).toISOString() : null,
          end_date: tEnd ? new Date(tEnd).toISOString() : null,
          event_id: tEventId || null,
          registration_form_id: tFormId || null,
          points_win: Number(ptsWin),
          points_draw: Number(ptsDraw),
          points_loss: Number(ptsLoss),
          playing_count: 7,
          squad_limit: 10,
        })
        .eq('id', settings.id);

      if (error) throw error;
      toast.success('Tournament settings saved — live on Kickoff site');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const toggleTournament = async () => {
    if (!settings) return;
    const next = !settings.is_active;
    const { error } = await (supabase as any)
      .from('tournament_settings')
      .update({ is_active: next })
      .eq('id', settings.id);
    if (error) toast.error(error.message);
    else {
      toast.success(next ? 'Tournament activated' : 'Tournament deactivated');
      await loadData();
    }
  };

  const startNextTournament = async () => {
    if (!settings) return;
    if (
      !confirm(
        'Clear previous winner / table topper banners for a new tournament? (Existing teams/matches stay unless you delete them.)',
      )
    ) {
      return;
    }
    const { error } = await (supabase as any)
      .from('tournament_settings')
      .update({
        is_active: true,
        winner_team_id: null,
        runner_up_team_id: null,
        winner_announced_at: null,
        winner_banner_note: null,
        table_topper_team_id: null,
        table_topper_note: null,
      })
      .eq('id', settings.id);
    if (error) toast.error(error.message);
    else {
      toast.success('Ready for the new tournament!');
      await loadData();
    }
  };

  const syncFromPortalForm = async () => {
    if (!tFormId) {
      toast.error('Select a Portal Registration Form in Setup first');
      return;
    }
    setSyncingForm(true);
    try {
      const [{ data: formRow }, { data: responses, error: respErr }] = await Promise.all([
        supabase.from('forms').select('id, fields').eq('id', tFormId).single(),
        supabase.from('form_responses').select('id, responses, created_at').eq('form_id', tFormId),
      ]);
      if (respErr) throw respErr;

      const existingResponseIds = new Set(teams.map((t) => t.form_response_id).filter(Boolean));
      const existingNames = new Set(teams.map((t) => t.name.trim().toLowerCase()));
      const fields = Array.isArray((formRow as any)?.fields) ? (formRow as any).fields : [];

      let imported = 0;
      for (const r of (responses as any[]) || []) {
        if (existingResponseIds.has(r.id)) continue;
        const parsed = parseKickoffTeamFromFormResponse(r.responses, fields);
        let candidateName = parsed.teamName.trim();
        if (existingNames.has(candidateName.toLowerCase())) {
          candidateName = `${candidateName} (${String(r.id).slice(0, 4)})`;
        }
        existingNames.add(candidateName.toLowerCase());

        const { data: insertedTeam, error: teamErr } = await (supabase as any)
          .from('kickoff_teams')
          .insert({
            name: candidateName,
            captain_name: parsed.captainName || null,
            captain_email: parsed.captainEmail || null,
            captain_roll: parsed.captainRoll || null,
            group_name: 'Group A',
            form_response_id: r.id,
            approved: true,
          })
          .select('id')
          .single();
        if (teamErr || !insertedTeam) continue;

        if (parsed.players.length > 0) {
          await (supabase as any).from('kickoff_players').insert(
            parsed.players.map((p, idx) => ({
              team_id: insertedTeam.id,
              name: p.name,
              jersey_number: idx + 1,
              role_type: p.role_type,
            })),
          );
        }
        imported += 1;
      }

      toast.success(imported > 0 ? `Synced ${imported} new team(s) from Portal Form` : 'All form submissions are already synced');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to sync form responses');
    } finally {
      setSyncingForm(false);
    }
  };

  const handleAddManualTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim()) return;
    const names = newTeamPlayersText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    const { data: inserted, error } = await (supabase as any)
      .from('kickoff_teams')
      .insert({
        name: newTeamName.trim(),
        captain_name: newTeamCaptain.trim() || null,
        group_name: newTeamGroup.trim() || 'Group A',
        approved: true,
      })
      .select('id')
      .single();
    if (error) {
      toast.error(error.message);
      return;
    }
    if (names.length > 0) {
      await (supabase as any).from('kickoff_players').insert(
        names.map((name, idx) => ({
          team_id: inserted.id,
          name,
          jersey_number: idx + 1,
          role_type: idx < 7 ? 'starter' : 'sub',
        })),
      );
    }
    toast.success('Team added');
    setShowAddTeam(false);
    setNewTeamName('');
    setNewTeamCaptain('');
    setNewTeamPlayersText('');
    await loadData();
  };

  const approveTeam = async (teamId: string) => {
    const { error } = await (supabase as any).from('kickoff_teams').update({ approved: true }).eq('id', teamId);
    if (error) toast.error('Failed to approve team');
    else {
      toast.success('Team approved');
      await loadData();
    }
  };

  const rejectTeam = async (teamId: string) => {
    const { error } = await supabase.from('kickoff_teams').delete().eq('id', teamId);
    if (error) toast.error('Failed to delete team');
    else {
      toast.success('Team removed');
      await loadData();
    }
  };

  const addPlayerToEditingTeam = async () => {
    if (!editingTeam || !newPlayerName.trim()) return;
    const current = editingTeam.kickoff_players || [];
    if (current.length >= 10) {
      toast.error('Maximum 10 players per team (7 playing + 3 subs)');
      return;
    }
    const { error } = await (supabase as any).from('kickoff_players').insert({
      team_id: editingTeam.id,
      name: newPlayerName.trim(),
      jersey_number: current.length + 1,
      role_type: newPlayerRole,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setNewPlayerName('');
    await loadData();
    const { data: refreshed } = await supabase
      .from('kickoff_teams')
      .select('*, kickoff_players(*)')
      .eq('id', editingTeam.id)
      .single();
    if (refreshed) setEditingTeam(refreshed as KickoffTeam);
  };

  const togglePlayerRole = async (player: KickoffPlayer) => {
    const next = player.role_type === 'sub' ? 'starter' : 'sub';
    const { error } = await (supabase as any).from('kickoff_players').update({ role_type: next }).eq('id', player.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    await loadData();
    if (editingTeam) {
      const { data: refreshed } = await supabase
        .from('kickoff_teams')
        .select('*, kickoff_players(*)')
        .eq('id', editingTeam.id)
        .single();
      if (refreshed) setEditingTeam(refreshed as KickoffTeam);
    }
  };

  const removePlayer = async (playerId: string) => {
    const { error } = await supabase.from('kickoff_players').delete().eq('id', playerId);
    if (error) toast.error(error.message);
    else {
      await loadData();
      if (editingTeam) {
        const { data: refreshed } = await supabase
          .from('kickoff_teams')
          .select('*, kickoff_players(*)')
          .eq('id', editingTeam.id)
          .single();
        if (refreshed) setEditingTeam(refreshed as KickoffTeam);
      }
    }
  };

  const generateSchedule = async () => {
    if (approvedTeams.length < 2) {
      toast.error('Need at least 2 approved teams');
      return;
    }
    const matchInserts: any[] = [];
    const baseDate = tStart ? new Date(tStart) : new Date();
    let idx = 0;
    for (let i = 0; i < approvedTeams.length; i++) {
      for (let j = i + 1; j < approvedTeams.length; j++) {
        matchInserts.push({
          team1_id: approvedTeams[i].id,
          team2_id: approvedTeams[j].id,
          match_date: new Date(baseDate.getTime() + idx * 45 * 60 * 1000).toISOString(),
          round: 'group',
          group_name: approvedTeams[i].group_name || 'Group A',
          venue: tVenue.trim() || null,
          status: 'scheduled',
        });
        idx++;
      }
    }
    const { error } = await (supabase as any).from('kickoff_matches').insert(matchInserts);
    if (error) toast.error(error.message);
    else {
      toast.success(`Generated ${matchInserts.length} matches`);
      await loadData();
    }
  };

  const handleAddMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mTeam1 || !mTeam2 || mTeam1 === mTeam2) {
      toast.error('Pick two different teams');
      return;
    }
    const { error } = await (supabase as any).from('kickoff_matches').insert({
      team1_id: mTeam1,
      team2_id: mTeam2,
      match_date: mDate ? new Date(mDate).toISOString() : new Date().toISOString(),
      round: mRound,
      group_name: mRound === 'group' ? mGroup : null,
      venue: mVenue.trim() || tVenue.trim() || null,
      status: 'scheduled',
    });
    if (error) toast.error(error.message);
    else {
      toast.success('Match added');
      setShowAddMatch(false);
      await loadData();
    }
  };

  const openMatchCenter = (m: KickoffMatch) => {
    setActiveMatch(m);
    setScore1(m.team1_score || 0);
    setScore2(m.team2_score || 0);
    setMStatus((m.status as any) || (m.completed ? 'completed' : 'scheduled'));
    setGoalTeamId(m.team1_id);
    setGoalPlayerId('');
    setGoalMinute('');
    setSubTeamId(m.team1_id);
    setSubInPlayerId('');
    setSubOutPlayerId('');
    setSubMinute('');
  };

  const saveMatchScore = async () => {
    if (!activeMatch) return;
    const isCompleted = mStatus === 'completed';
    const winnerId = isCompleted
      ? score1 > score2
        ? activeMatch.team1_id
        : score2 > score1
          ? activeMatch.team2_id
          : null
      : null;
    const { error } = await (supabase as any)
      .from('kickoff_matches')
      .update({
        team1_score: Number(score1),
        team2_score: Number(score2),
        status: mStatus,
        completed: isCompleted,
        winner_team_id: winnerId,
      })
      .eq('id', activeMatch.id);
    if (error) toast.error(error.message);
    else {
      toast.success('Match score updated');
      await loadData();
    }
  };

  const seedMatchStarters = async (teamId: string) => {
    if (!activeMatch) return;
    const team = teams.find((t) => t.id === teamId);
    const players = (team?.kickoff_players || []).slice(0, 10);
    if (players.length === 0) {
      toast.error('No players on this team yet');
      return;
    }
    const starters = players.filter((p) => p.role_type !== 'sub').slice(0, 7);
    const subs = players.filter((p) => !starters.some((s) => s.id === p.id));
    const rows = [
      ...starters.map((p) => ({
        match_id: activeMatch.id,
        team_id: teamId,
        player_id: p.id,
        lineup_role: 'starter',
      })),
      ...subs.map((p) => ({
        match_id: activeMatch.id,
        team_id: teamId,
        player_id: p.id,
        lineup_role: 'sub_unused',
      })),
    ];
    const { error } = await (supabase as any)
      .from('kickoff_match_lineups')
      .upsert(rows, { onConflict: 'match_id,player_id' });
    if (error) toast.error(error.message);
    else {
      toast.success('Playing 7 & bench loaded for match');
      await loadData();
    }
  };

  const recordSubstitution = async () => {
    if (!activeMatch || !subTeamId || !subInPlayerId) {
      toast.error('Select team and substitute player');
      return;
    }
    const { error } = await (supabase as any).from('kickoff_match_lineups').upsert(
      {
        match_id: activeMatch.id,
        team_id: subTeamId,
        player_id: subInPlayerId,
        lineup_role: 'sub_used',
        replaced_player_id: subOutPlayerId || null,
        sub_minute: subMinute ? Number(subMinute) : null,
      },
      { onConflict: 'match_id,player_id' },
    );
    if (error) toast.error(error.message);
    else {
      toast.success('Substitution recorded');
      setSubInPlayerId('');
      setSubOutPlayerId('');
      setSubMinute('');
      await loadData();
    }
  };

  const addGoal = async () => {
    if (!activeMatch || !goalTeamId) return;
    const { error } = await (supabase as any).from('kickoff_goals').insert({
      match_id: activeMatch.id,
      team_id: goalTeamId,
      player_id: goalPlayerId || null,
      minute: goalMinute ? Number(goalMinute) : null,
    });
    if (error) toast.error(error.message);
    else {
      toast.success('Goal recorded');
      setGoalPlayerId('');
      setGoalMinute('');
      await loadData();
    }
  };

  const saveAwards = async () => {
    if (!settings) return;
    const { error } = await (supabase as any)
      .from('tournament_settings')
      .update({
        table_topper_team_id: topperTeamId || null,
        table_topper_note: topperNote.trim() || null,
        winner_team_id: winnerTeamId || null,
        runner_up_team_id: runnerUpTeamId || null,
        winner_announced_at: winnerTeamId ? new Date().toISOString() : null,
        winner_banner_note: winnerNote.trim() || null,
      })
      .eq('id', settings.id);
    if (error) toast.error(error.message);
    else {
      toast.success('Table Topper & Winner updated on Kickoff website!');
      await loadData();
    }
  };

  if (loading) return <PortalLoadingScreen message="Loading Kickoff Control…" variant="home" />;

  const activeMatchTeam1 = teams.find((t) => t.id === activeMatch?.team1_id);
  const activeMatchTeam2 = teams.find((t) => t.id === activeMatch?.team2_id);
  const selectedGoalTeam = teams.find((t) => t.id === goalTeamId);
  const selectedSubTeam = teams.find((t) => t.id === subTeamId);
  const activeMatchRefreshed = matches.find((m) => m.id === activeMatch?.id) || activeMatch;

  return (
    <div className="min-h-screen bg-mesh">
      <nav className="glass-strong shadow-lg shadow-indigo-500/5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap justify-between min-h-16 py-2 items-center gap-3">
            <h1 className="text-xl sm:text-2xl font-bold text-gradient-warm flex items-center gap-2">
              <Trophy className="w-6 h-6" />
              Kickoff 7v7 Control Panel
            </h1>
            <div className="flex items-center gap-3">
              <a
                href={getKickoffSiteUrl()}
                target="_blank"
                rel="noreferrer"
                className="px-3.5 py-2 rounded-xl bg-white/80 border border-indigo-200 text-indigo-700 text-sm font-semibold hover:bg-white transition"
              >
                Open Public Site ↗
              </a>
              <button
                type="button"
                onClick={toggleTournament}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${
                  settings?.is_active ? 'btn-gradient-red' : 'btn-gradient-green'
                }`}
              >
                <Power className="w-4 h-4" />
                {settings?.is_active ? 'Deactivate' : 'Activate'}
              </button>
              <Link href="/dashboard" className="text-sm text-gray-600 hover:text-indigo-600 transition">
                ← Dashboard
              </Link>
            </div>
          </div>
        </div>
      </nav>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'setup', label: 'Setup & Portal Link', icon: Settings },
              { id: 'teams', label: `Teams (${approvedTeams.length})`, icon: Users },
              { id: 'matches', label: `Matches (${matches.length})`, icon: Calendar },
              { id: 'standings', label: 'Points Table & Winners', icon: Award },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition ${
                tab === id
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'glass text-gray-700 hover:bg-white/80'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>

        {/* TAB 1: SETUP & PORTAL LINK */}
        {tab === 'setup' && (
          <form onSubmit={saveTournamentSettings} className="glass rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-gradient">Tournament Details & Scoring Rules</h2>
                <p className="text-sm text-gray-500">
                  Changes saved here automatically update the standalone Kickoff registration website.
                </p>
              </div>
              <button
                type="button"
                onClick={startNextTournament}
                className="px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-sm font-semibold hover:bg-amber-100"
              >
                Start Next Event (Clear Winner Banner)
              </button>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Tournament Name</label>
                <input
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl bg-white"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Venue / Ground</label>
                <input
                  value={tVenue}
                  onChange={(e) => setTVenue(e.target.value)}
                  placeholder="Amrita Football Ground"
                  className="w-full px-3 py-2 border rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Start Date & Time</label>
                <input
                  type="datetime-local"
                  value={tStart}
                  onChange={(e) => setTStart(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">End Date & Time</label>
                <input
                  type="datetime-local"
                  value={tEnd}
                  onChange={(e) => setTEnd(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Linked Portal Event (syncs Event Participants)
                </label>
                <select
                  value={tEventId}
                  onChange={(e) => setTEventId(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl bg-white"
                >
                  <option value="">None</option>
                  {eventsList.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Linked Registration Form (Portal Form)
                </label>
                <select
                  value={tFormId}
                  onChange={(e) => setTFormId(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl bg-white"
                >
                  <option value="">None</option>
                  {formsList.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Description / Rules</label>
              <textarea
                rows={3}
                value={tDesc}
                onChange={(e) => setTDesc(e.target.value)}
                placeholder="7v7 format, max 10 players per squad (7 playing + 3 subs)..."
                className="w-full px-3 py-2 border rounded-xl bg-white"
              />
            </div>

            <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-100">
              <h3 className="font-semibold text-indigo-950 mb-2">
                Points Configuration (7v7 · 10-player squad)
              </h3>
              <div className="grid grid-cols-3 gap-4 max-w-md">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Win Points</label>
                  <input
                    type="number"
                    value={ptsWin}
                    onChange={(e) => setPtsWin(Number(e.target.value))}
                    className="w-full px-3 py-2 border rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Draw Points</label>
                  <input
                    type="number"
                    value={ptsDraw}
                    onChange={(e) => setPtsDraw(Number(e.target.value))}
                    className="w-full px-3 py-2 border rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Loss Points</label>
                  <input
                    type="number"
                    value={ptsLoss}
                    onChange={(e) => setPtsLoss(Number(e.target.value))}
                    className="w-full px-3 py-2 border rounded-lg bg-white"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="btn-gradient-blue px-6 py-2.5 rounded-xl font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving…' : 'Save Tournament Details'}
            </button>
          </form>
        )}

        {/* TAB 2: TEAMS & FORM SYNC */}
        {tab === 'teams' && (
          <div className="space-y-6">
            <div className="glass rounded-2xl p-6 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-gradient">Teams & Portal Form Sync</h2>
                <p className="text-sm text-gray-500">
                  Pull teams registered through your linked Portal Form, or add/edit 10-player squads manually.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={syncFromPortalForm}
                  disabled={syncingForm}
                  className="btn-gradient-green px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${syncingForm ? 'animate-spin' : ''}`} />
                  Sync from Portal Form
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddTeam(true)}
                  className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Add Team
                </button>
              </div>
            </div>

            {pendingTeams.length > 0 && (
              <div className="glass rounded-2xl p-6 border-l-4 border-amber-500">
                <h3 className="font-bold text-lg text-amber-900 mb-3">Pending Approval ({pendingTeams.length})</h3>
                <div className="space-y-3">
                  {pendingTeams.map((team) => (
                    <div key={team.id} className="bg-white rounded-xl p-4 flex flex-wrap justify-between items-center gap-3">
                      <div>
                        <p className="font-bold text-gray-900">{team.name}</p>
                        <p className="text-xs text-gray-500">
                          {team.kickoff_players?.length || 0}/10 players
                          {team.captain_name ? ` · Captain: ${team.captain_name}` : ''}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => approveTeam(team.id)}
                          className="btn-gradient-green px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Check className="w-4 h-4" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => rejectTeam(team.id)}
                          className="btn-gradient-red px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <X className="w-4 h-4" /> Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {approvedTeams.map((team) => {
                const players = team.kickoff_players || [];
                const starters = players.filter((p) => p.role_type !== 'sub').length;
                const subs = players.filter((p) => p.role_type === 'sub').length;
                return (
                  <div key={team.id} className="glass-strong rounded-2xl p-5 space-y-3">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <h3 className="font-bold text-gray-900 text-lg">{team.name}</h3>
                        <p className="text-xs text-gray-500">
                          {team.group_name || 'Group A'} · {players.length}/10 players ({starters} playing, {subs} subs)
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => rejectTeam(team.id)}
                        className="text-red-500 hover:text-red-700 p-1"
                        title="Remove team"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingTeam(team)}
                      className="w-full py-2 rounded-xl bg-indigo-50 text-indigo-700 text-sm font-semibold hover:bg-indigo-100"
                    >
                      Manage 10-Player Squad
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: MATCHES, LIVE SCORES & LINEUPS */}
        {tab === 'matches' && (
          <div className="space-y-6">
            <div className="glass rounded-2xl p-6 flex flex-wrap justify-between items-center gap-3">
              <div>
                <h2 className="text-xl font-bold text-gradient">Match Schedule, Scores & Substitutions</h2>
                <p className="text-sm text-gray-500">
                  Update live scores, goal scorers, and track which 7 started + any substitute used.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={generateSchedule}
                  className="px-4 py-2 rounded-xl border border-indigo-200 bg-white text-indigo-700 text-sm font-semibold hover:bg-indigo-50"
                >
                  Auto-Generate Round-Robin
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddMatch(true)}
                  className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Add Match
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {matches.map((m) => (
                <div
                  key={m.id}
                  className="glass-strong rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-gray-500">
                      <span className="uppercase font-semibold text-indigo-700">{m.round}</span>
                      <span>·</span>
                      <span>{formatPortalDateTime(m.match_date)}</span>
                      {m.venue ? <span>· {m.venue}</span> : null}
                      {m.status === 'live' && (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-semibold">LIVE</span>
                      )}
                      {(m.completed || m.status === 'completed') && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold">
                          FINAL
                        </span>
                      )}
                    </div>
                    <div className="text-lg font-bold text-gray-900">
                      {m.team1?.name || 'Team 1'}{' '}
                      <span className="mx-2 px-3 py-0.5 rounded-lg bg-gray-100">
                        {m.team1_score} - {m.team2_score}
                      </span>{' '}
                      {m.team2?.name || 'Team 2'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openMatchCenter(m)}
                    className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold"
                  >
                    Score / Lineup / Subs
                  </button>
                </div>
              ))}
              {matches.length === 0 && (
                <div className="glass rounded-2xl p-10 text-center text-gray-500">No matches scheduled yet.</div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: POINTS TABLE & WINNERS */}
        {tab === 'standings' && (
          <div className="space-y-6">
            <div className="glass rounded-2xl p-6 overflow-x-auto">
              <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
                <h2 className="text-xl font-bold text-gradient">
                  Live Points Table (W: {ptsWin} · D: {ptsDraw} · L: {ptsLoss})
                </h2>
                {standings[0] && (
                  <button
                    type="button"
                    onClick={() => setTopperTeamId(standings[0].teamId)}
                    className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-semibold hover:bg-amber-200"
                  >
                    Pick #1 ({standings[0].teamName}) as Table Topper
                  </button>
                )}
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-gray-500">
                    <th className="py-2 pr-3">#</th>
                    <th className="py-2 pr-3">Team</th>
                    <th className="py-2 px-2">P</th>
                    <th className="py-2 px-2">W</th>
                    <th className="py-2 px-2">D</th>
                    <th className="py-2 px-2">L</th>
                    <th className="py-2 px-2">GF</th>
                    <th className="py-2 px-2">GA</th>
                    <th className="py-2 px-2">GD</th>
                    <th className="py-2 pl-2 font-bold">PTS</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((r, i) => (
                    <tr key={r.teamId} className="border-b last:border-0">
                      <td className="py-2.5 pr-3 font-semibold">{i + 1}</td>
                      <td className="py-2.5 pr-3 font-bold text-gray-900">{r.teamName}</td>
                      <td className="py-2.5 px-2">{r.played}</td>
                      <td className="py-2.5 px-2">{r.won}</td>
                      <td className="py-2.5 px-2">{r.drawn}</td>
                      <td className="py-2.5 px-2">{r.lost}</td>
                      <td className="py-2.5 px-2">{r.gf}</td>
                      <td className="py-2.5 px-2">{r.ga}</td>
                      <td className="py-2.5 px-2">{r.gd >= 0 ? `+${r.gd}` : r.gd}</td>
                      <td className="py-2.5 pl-2 font-extrabold text-indigo-700">{r.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="glass rounded-2xl p-6 space-y-4">
              <h2 className="text-xl font-bold text-gradient">Table Topper of the Day & Final Winners</h2>
              <p className="text-sm text-gray-500">
                Announced winners stay prominently displayed on the Kickoff website until you start the next event.
              </p>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Table Topper of the Day</label>
                  <select
                    value={topperTeamId}
                    onChange={(e) => setTopperTeamId(e.target.value)}
                    className="w-full px-3 py-2 border rounded-xl bg-white"
                  >
                    <option value="">None</option>
                    {approvedTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Table Topper Note</label>
                  <input
                    value={topperNote}
                    onChange={(e) => setTopperNote(e.target.value)}
                    placeholder="e.g. Day 1 Leader — Unbeaten"
                    className="w-full px-3 py-2 border rounded-xl bg-white"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Final Champion (Winner)</label>
                  <select
                    value={winnerTeamId}
                    onChange={(e) => setWinnerTeamId(e.target.value)}
                    className="w-full px-3 py-2 border rounded-xl bg-white"
                  >
                    <option value="">Not announced yet</option>
                    {approvedTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Runner-Up</label>
                  <select
                    value={runnerUpTeamId}
                    onChange={(e) => setRunnerUpTeamId(e.target.value)}
                    className="w-full px-3 py-2 border rounded-xl bg-white"
                  >
                    <option value="">None</option>
                    {approvedTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Winner Announcement Note</label>
                <input
                  value={winnerNote}
                  onChange={(e) => setWinnerNote(e.target.value)}
                  placeholder="e.g. Champions of Kickoff 2026!"
                  className="w-full px-3 py-2 border rounded-xl bg-white"
                />
              </div>
              <button
                type="button"
                onClick={saveAwards}
                className="btn-gradient-green px-6 py-2.5 rounded-xl font-semibold inline-flex items-center gap-2"
              >
                <Trophy className="w-4 h-4" />
                Save & Publish Awards
              </button>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: ADD TEAM */}
      {showAddTeam && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={handleAddManualTeam} className="glass-strong rounded-2xl p-6 max-w-md w-full space-y-4">
            <h3 className="text-xl font-bold text-gray-900">Add Kickoff Team</h3>
            <input
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              placeholder="Team Name *"
              required
              className="w-full px-3 py-2 border rounded-xl bg-white"
            />
            <input
              value={newTeamCaptain}
              onChange={(e) => setNewTeamCaptain(e.target.value)}
              placeholder="Captain Name"
              className="w-full px-3 py-2 border rounded-xl bg-white"
            />
            <input
              value={newTeamGroup}
              onChange={(e) => setNewTeamGroup(e.target.value)}
              placeholder="Group (e.g. Group A)"
              className="w-full px-3 py-2 border rounded-xl bg-white"
            />
            <textarea
              rows={5}
              value={newTeamPlayersText}
              onChange={(e) => setNewTeamPlayersText(e.target.value)}
              placeholder="Players (one per line, max 10 — first 7 starters, next 3 subs)"
              className="w-full px-3 py-2 border rounded-xl bg-white text-sm"
            />
            <div className="flex gap-2">
              <button type="submit" className="flex-1 btn-gradient-blue py-2 rounded-xl font-semibold">
                Save Team
              </button>
              <button
                type="button"
                onClick={() => setShowAddTeam(false)}
                className="flex-1 py-2 rounded-xl bg-gray-200 text-gray-800 font-semibold"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT 10-PLAYER SQUAD */}
      {editingTeam && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="glass-strong rounded-2xl p-6 max-w-lg w-full max-h-[85vh] overflow-y-auto space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-xl font-bold text-gray-900">{editingTeam.name} — Squad (max 10)</h3>
              <button type="button" onClick={() => setEditingTeam(null)} className="text-gray-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex gap-2">
              <input
                value={newPlayerName}
                onChange={(e) => setNewPlayerName(e.target.value)}
                placeholder="Player name"
                className="flex-1 px-3 py-2 border rounded-xl bg-white text-sm"
              />
              <select
                value={newPlayerRole}
                onChange={(e) => setNewPlayerRole(e.target.value as 'starter' | 'sub')}
                className="px-3 py-2 border rounded-xl bg-white text-sm"
              >
                <option value="starter">Playing (7)</option>
                <option value="sub">Sub (3)</option>
              </select>
              <button type="button" onClick={addPlayerToEditingTeam} className="btn-gradient-blue px-4 py-2 rounded-xl text-sm">
                Add
              </button>
            </div>
            <div className="space-y-2">
              {(editingTeam.kickoff_players || []).map((p, idx) => (
                <div key={p.id} className="bg-white rounded-xl px-3 py-2 flex items-center justify-between text-sm">
                  <span>
                    <strong className="text-gray-500 mr-2">#{p.jersey_number ?? idx + 1}</strong>
                    {p.name}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => togglePlayerRole(p)}
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                        p.role_type === 'sub' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {p.role_type === 'sub' ? 'Sub' : 'Playing'}
                    </button>
                    <button type="button" onClick={() => removePlayer(p.id)} className="text-red-500">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD MATCH */}
      {showAddMatch && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={handleAddMatch} className="glass-strong rounded-2xl p-6 max-w-md w-full space-y-4">
            <h3 className="text-xl font-bold text-gray-900">Schedule Match</h3>
            <select value={mTeam1} onChange={(e) => setMTeam1(e.target.value)} required className="w-full px-3 py-2 border rounded-xl bg-white">
              <option value="">Select Team 1</option>
              {approvedTeams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select value={mTeam2} onChange={(e) => setMTeam2(e.target.value)} required className="w-full px-3 py-2 border rounded-xl bg-white">
              <option value="">Select Team 2</option>
              {approvedTeams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <input
              type="datetime-local"
              value={mDate}
              onChange={(e) => setMDate(e.target.value)}
              required
              className="w-full px-3 py-2 border rounded-xl bg-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <select value={mRound} onChange={(e) => setMRound(e.target.value)} className="px-3 py-2 border rounded-xl bg-white">
                <option value="group">Group Stage</option>
                <option value="quarterfinal">Quarterfinal</option>
                <option value="semifinal">Semifinal</option>
                <option value="final">Final</option>
              </select>
              <input
                value={mGroup}
                onChange={(e) => setMGroup(e.target.value)}
                placeholder="Group A"
                className="px-3 py-2 border rounded-xl bg-white"
              />
            </div>
            <input
              value={mVenue}
              onChange={(e) => setMVenue(e.target.value)}
              placeholder="Pitch / Venue"
              className="w-full px-3 py-2 border rounded-xl bg-white"
            />
            <div className="flex gap-2">
              <button type="submit" className="flex-1 btn-gradient-blue py-2 rounded-xl font-semibold">
                Create Match
              </button>
              <button type="button" onClick={() => setShowAddMatch(false)} className="flex-1 py-2 rounded-xl bg-gray-200 font-semibold">
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: MATCH CENTER (SCORES, GOALS, PLAYING 7 + SUBS) */}
      {activeMatchRefreshed && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="glass-strong rounded-2xl p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex justify-between items-center">
              <h3 className="text-xl font-bold text-gray-900">
                {activeMatchRefreshed.team1?.name} vs {activeMatchRefreshed.team2?.name}
              </h3>
              <button type="button" onClick={() => setActiveMatch(null)} className="text-gray-500">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Score & Status */}
            <div className="bg-white rounded-xl p-4 space-y-3 border">
              <div className="grid grid-cols-3 gap-3 items-center">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">{activeMatchRefreshed.team1?.name}</label>
                  <input
                    type="number"
                    min={0}
                    value={score1}
                    onChange={(e) => setScore1(Number(e.target.value))}
                    className="w-full px-3 py-2 border rounded-lg text-center text-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Status</label>
                  <select
                    value={mStatus}
                    onChange={(e) => setMStatus(e.target.value as any)}
                    className="w-full px-2 py-2 border rounded-lg text-sm font-semibold"
                  >
                    <option value="scheduled">Scheduled</option>
                    <option value="live">Live</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">{activeMatchRefreshed.team2?.name}</label>
                  <input
                    type="number"
                    min={0}
                    value={score2}
                    onChange={(e) => setScore2(Number(e.target.value))}
                    className="w-full px-3 py-2 border rounded-lg text-center text-xl font-bold"
                  />
                </div>
              </div>
              <button type="button" onClick={saveMatchScore} className="w-full btn-gradient-blue py-2 rounded-xl text-sm font-semibold">
                Save Score & Status
              </button>
            </div>

            {/* Goal Scorers */}
            <div className="bg-white rounded-xl p-4 space-y-3 border">
              <h4 className="font-bold text-sm text-gray-900">Goal Scorers</h4>
              <div className="flex flex-wrap gap-2">
                <select
                  value={goalTeamId}
                  onChange={(e) => {
                    setGoalTeamId(e.target.value);
                    setGoalPlayerId('');
                  }}
                  className="px-2 py-1.5 border rounded-lg text-sm"
                >
                  <option value={activeMatchRefreshed.team1_id}>{activeMatchRefreshed.team1?.name}</option>
                  <option value={activeMatchRefreshed.team2_id}>{activeMatchRefreshed.team2?.name}</option>
                </select>
                <select value={goalPlayerId} onChange={(e) => setGoalPlayerId(e.target.value)} className="flex-1 px-2 py-1.5 border rounded-lg text-sm">
                  <option value="">Select scorer</option>
                  {(selectedGoalTeam?.kickoff_players || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  value={goalMinute}
                  onChange={(e) => setGoalMinute(e.target.value)}
                  placeholder="Min"
                  className="w-20 px-2 py-1.5 border rounded-lg text-sm"
                />
                <button type="button" onClick={addGoal} className="btn-gradient-green px-3 py-1.5 rounded-lg text-xs font-semibold">
                  + Goal
                </button>
              </div>
            </div>

            {/* Lineup (7 Playing) & Substitutions Used */}
            <div className="bg-white rounded-xl p-4 space-y-3 border">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <h4 className="font-bold text-sm text-gray-900 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-indigo-600" />
                  Playing 7 & Substitutes Used
                </h4>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => seedMatchStarters(activeMatchRefreshed.team1_id)}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold"
                  >
                    Load {activeMatchRefreshed.team1?.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => seedMatchStarters(activeMatchRefreshed.team2_id)}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold"
                  >
                    Load {activeMatchRefreshed.team2?.name}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <select
                  value={subTeamId}
                  onChange={(e) => {
                    setSubTeamId(e.target.value);
                    setSubInPlayerId('');
                    setSubOutPlayerId('');
                  }}
                  className="px-2 py-1.5 border rounded-lg text-sm"
                >
                  <option value={activeMatchRefreshed.team1_id}>{activeMatchRefreshed.team1?.name}</option>
                  <option value={activeMatchRefreshed.team2_id}>{activeMatchRefreshed.team2?.name}</option>
                </select>
                <select value={subInPlayerId} onChange={(e) => setSubInPlayerId(e.target.value)} className="flex-1 px-2 py-1.5 border rounded-lg text-sm">
                  <option value="">Sub IN (player)</option>
                  {(selectedSubTeam?.kickoff_players || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select value={subOutPlayerId} onChange={(e) => setSubOutPlayerId(e.target.value)} className="flex-1 px-2 py-1.5 border rounded-lg text-sm">
                  <option value="">Replaced (optional)</option>
                  {(selectedSubTeam?.kickoff_players || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  value={subMinute}
                  onChange={(e) => setSubMinute(e.target.value)}
                  placeholder="Min"
                  className="w-16 px-2 py-1.5 border rounded-lg text-sm"
                />
                <button type="button" onClick={recordSubstitution} className="btn-gradient-blue px-3 py-1.5 rounded-lg text-xs font-semibold">
                  Record Sub
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs pt-2">
                {[activeMatchTeam1, activeMatchTeam2].map((team) => {
                  if (!team) return null;
                  const entries = (activeMatchRefreshed.lineups || []).filter((l) => l.team_id === team.id);
                  return (
                    <div key={team.id} className="bg-gray-50 rounded-lg p-3 space-y-1">
                      <p className="font-bold text-gray-800">{team.name}</p>
                      {entries.length === 0 ? (
                        <p className="text-gray-400">Click &quot;Load {team.name}&quot; to populate playing 7.</p>
                      ) : (
                        entries.map((e) => (
                          <div key={e.id} className="flex justify-between">
                            <span>{e.player_name}</span>
                            <span
                              className={
                                e.lineup_role === 'sub_used'
                                  ? 'text-indigo-700 font-semibold'
                                  : e.lineup_role === 'starter'
                                    ? 'text-emerald-700'
                                    : 'text-gray-400'
                              }
                            >
                              {e.lineup_role === 'sub_used'
                                ? `Subbed in${e.sub_minute ? ` ${e.sub_minute}'` : ''}${e.replaced_player_name ? ` for ${e.replaced_player_name}` : ''}`
                                : e.lineup_role === 'starter'
                                  ? 'Starter'
                                  : 'Unused sub'}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

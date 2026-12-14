export function getKickoffSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_KICKOFF_SITE_URL || 'https://iiche-kickoff-site.vercel.app').replace(/\/$/, '');
}

export interface KickoffPlayer {
  id: string;
  team_id?: string;
  name: string;
  jersey_number: number | null;
  role_type?: 'starter' | 'sub' | string;
  roll_number?: string | null;
}

export interface KickoffTeam {
  id: string;
  name: string;
  captain_name?: string | null;
  captain_email?: string | null;
  captain_roll?: string | null;
  group_name?: string | null;
  approved: boolean;
  form_response_id?: string | null;
  payment_screenshot_url?: string | null;
  kickoff_players?: KickoffPlayer[];
  players?: KickoffPlayer[];
}

export interface KickoffGoal {
  id: string;
  match_id?: string;
  team_id: string;
  player_id: string | null;
  player_name?: string | null;
  minute: number | null;
}

export interface KickoffLineupEntry {
  id: string;
  match_id?: string;
  team_id: string;
  player_id: string;
  player_name?: string;
  jersey_number?: number | null;
  lineup_role: 'starter' | 'sub_unused' | 'sub_used';
  replaced_player_id?: string | null;
  replaced_player_name?: string | null;
  sub_minute?: number | null;
}

export interface KickoffMatch {
  id: string;
  team1_id: string;
  team2_id: string;
  team1?: { name: string } | null;
  team2?: { name: string } | null;
  team1_name?: string | null;
  team2_name?: string | null;
  team1_score: number;
  team2_score: number;
  match_date: string;
  round: string;
  group_name?: string | null;
  venue?: string | null;
  status?: 'scheduled' | 'live' | 'completed' | string;
  completed: boolean;
  winner_team_id?: string | null;
  notes?: string | null;
  goals?: KickoffGoal[];
  lineups?: KickoffLineupEntry[];
}

export interface KickoffStandingRow {
  teamId: string;
  teamName: string;
  groupName: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
}

export function computeKickoffStandings(
  teams: Array<{ id: string; name: string; approved?: boolean; group_name?: string | null }>,
  matches: KickoffMatch[],
  scoring: { pointsWin?: number | null; pointsDraw?: number | null; pointsLoss?: number | null } = {},
): KickoffStandingRow[] {
  const ptsWin = Number.isFinite(Number(scoring.pointsWin)) ? Number(scoring.pointsWin) : 3;
  const ptsDraw = Number.isFinite(Number(scoring.pointsDraw)) ? Number(scoring.pointsDraw) : 1;
  const ptsLoss = Number.isFinite(Number(scoring.pointsLoss)) ? Number(scoring.pointsLoss) : 0;

  const map = new Map<string, KickoffStandingRow>();
  for (const t of teams) {
    if (t.approved === false) continue;
    map.set(t.id, {
      teamId: t.id,
      teamName: t.name,
      groupName: t.group_name || 'Group A',
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      gf: 0,
      ga: 0,
      gd: 0,
      points: 0,
    });
  }

  for (const m of matches) {
    if (!m.completed && m.status !== 'completed') continue;
    if (m.round && m.round !== 'group') continue;
    const t1 = map.get(m.team1_id);
    const t2 = map.get(m.team2_id);
    if (!t1 || !t2) continue;

    const s1 = Number(m.team1_score) || 0;
    const s2 = Number(m.team2_score) || 0;

    t1.played += 1;
    t2.played += 1;
    t1.gf += s1;
    t1.ga += s2;
    t2.gf += s2;
    t2.ga += s1;

    if (s1 > s2) {
      t1.won += 1;
      t1.points += ptsWin;
      t2.lost += 1;
      t2.points += ptsLoss;
    } else if (s2 > s1) {
      t2.won += 1;
      t2.points += ptsWin;
      t1.lost += 1;
      t1.points += ptsLoss;
    } else {
      t1.drawn += 1;
      t2.drawn += 1;
      t1.points += ptsDraw;
      t2.points += ptsDraw;
    }
  }

  const rows = [...map.values()].map((r) => ({ ...r, gd: r.gf - r.ga }));
  rows.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.gd !== a.gd) return b.gd - a.gd;
    if (b.gf !== a.gf) return b.gf - a.gf;
    return a.teamName.localeCompare(b.teamName);
  });
  return rows;
}

export interface ParsedFormTeam {
  teamName: string;
  captainName: string;
  captainEmail: string;
  captainRoll: string;
  players: Array<{ name: string; role_type: 'starter' | 'sub' }>;
}

/**
 * Extracts team name, captain info, and up to 10 players (7 starters + 3 subs)
 * from a Portal Form `responses` JSON object regardless of exact field labels.
 */
export function parseKickoffTeamFromFormResponse(
  responses: Record<string, unknown> | null | undefined,
  fields: Array<{ id: string; label?: string; field_type?: string }> = [],
): ParsedFormTeam {
  const raw = responses && typeof responses === 'object' ? responses : {};
  const byLabel = new Map<string, string>();

  for (const [k, v] of Object.entries(raw)) {
    if (k.startsWith('__')) continue;
    const fieldMeta = fields.find((f) => f.id === k);
    const label = (fieldMeta?.label || k).trim();
    const val = Array.isArray(v) ? v.map((x) => String(x || '').trim()).filter(Boolean).join('\n') : String(v ?? '').trim();
    if (val) byLabel.set(label.toLowerCase(), val);
  }

  const pick = (patterns: RegExp[]): string => {
    for (const [label, val] of byLabel.entries()) {
      if (patterns.some((p) => p.test(label))) return val;
    }
    return '';
  };

  const captainName = pick([/captain/, /^name$/, /full\s*name/, /your\s*name/, /leader/]);
  const captainEmail = pick([/email/, /mail/]);
  const captainRoll = pick([/roll/, /reg/]);
  const teamName =
    pick([/team\s*name/, /squad\s*name/, /^team$/]) ||
    (captainName ? `${captainName}'s Team` : 'Registered Team');

  const collectedPlayers: string[] = [];

  // 1. Check multi-line / comma-separated roster fields
  for (const [label, val] of byLabel.entries()) {
    if (/players?|roster|squad|members?|teammates?|subs?|substitutes?/i.test(label) && !/team\s*name/i.test(label)) {
      const split = val
        .split(/[\n,;]+/)
        .map((s) => s.replace(/^\d+[.)]\s*/, '').trim())
        .filter(Boolean);
      for (const p of split) {
        if (!collectedPlayers.some((x) => x.toLowerCase() === p.toLowerCase())) {
          collectedPlayers.push(p);
        }
      }
    }
  }

  // 2. Also check numbered player fields (Player 1, Player 2, ...)
  for (let i = 1; i <= 10; i++) {
    const val = pick([new RegExp(`player\\s*${i}\\b`), new RegExp(`member\\s*${i}\\b`), new RegExp(`sub\\s*${i}\\b`)]);
    if (val && !collectedPlayers.some((x) => x.toLowerCase() === val.toLowerCase())) {
      collectedPlayers.push(val);
    }
  }

  // 3. Fallback: if individual registration (just captain/participant name), include them
  if (collectedPlayers.length === 0 && captainName) {
    collectedPlayers.push(captainName);
  }

  const players = collectedPlayers.slice(0, 10).map((name, idx) => ({
    name,
    role_type: (idx < 7 ? 'starter' : 'sub') as 'starter' | 'sub',
  }));

  return {
    teamName,
    captainName,
    captainEmail,
    captainRoll,
    players,
  };
}

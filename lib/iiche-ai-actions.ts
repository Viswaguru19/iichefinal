import { nanoid } from 'nanoid';
import { defaultOptionsForFieldType, defaultValidationForFieldType } from '@/lib/form-field-types';
import { isCoHeadPosition, isHeadPosition } from '@/lib/committee-positions';
import { notifyEC, notifyCommitteeHeads, notifyFaculty } from '@/lib/portal-notify-helpers';
import { isPortalAdmin } from '@/lib/permissions';
import {
  executiveRoleCountsForProposalEc,
  initialProposalStatus,
  normalizeProposalThresholds,
  proposalEcSatisfied,
  PROPOSAL_STAGE,
} from '@/lib/proposal-workflow-rules';
import { composeIichePoster, resolvePosterTheme } from '@/lib/iiche-ai-poster';
import { formatPortalDate, formatPortalDateTime } from '@/lib/portal-date';
import { looksLikeParticipantRoster, parseBulkParticipantLines } from '@/lib/event-participant-groups';
import {
  applyFeedbackFieldEdits,
  defaultEventFeedbackFields,
  encodeEventFeedbackDraft,
  EVENT_FEEDBACK_FORM_TYPE,
  formatEventFeedbackDraftMarkdown,
  latestEventFeedbackDraft,
  toPortalFormFields,
  type EventFeedbackDraft,
  type FeedbackFieldSpec,
} from '@/lib/event-feedback-form';
import { publicFormUrl } from '@/lib/form-public-access';

export type IicheAiToolCtx = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  directory: any;
  userId: string;
  userEmail?: string;
  userName?: string;
  origin: string;
  cookie?: string;
  posterDraft?: { path?: string; eventId: string; title?: string; dataUrl?: string } | null;
  participantDraft?: {
    eventId: string;
    eventTitle?: string;
    rows: Array<{ name: string; email: string; group?: string }>;
  } | null;
  history?: Array<{ role: string; content: string }>;
  currentEventId?: string | null;
};

export const IICHE_AI_TOOL_DECLARATIONS = [
  {
    name: 'get_committee_officers',
    description: 'List the head and co-heads of a committee by name (e.g. Program, Editorial, Graphics). Use this whenever someone asks who leads a committee.',
    parameters: {
      type: 'object',
      properties: {
        committee_name: { type: 'string', description: 'Committee name or partial name. Empty string lists every committee.' },
      },
    },
  },
  {
    name: 'get_my_identity',
    description:
      'Look up the signed-in member: name, email, portal role, executive role, faculty/admin flags, and committee posts. Use for “who am I”, “what is my name”, “my role”, or “which committee am I in”. Do not only open the profile page.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'open_portal_page',
    description:
      'Open a real portal page in this browser. Use for elections, voting, forms, meetings, tasks, and any “take me to / open / where is” request. Never say you cannot navigate.',
    parameters: {
      type: 'object',
      properties: {
        page: {
          type: 'string',
          description:
            'Page key: election, dashboard, forms, meetings, tasks, documents, accounts, minutes, kickoff, profile, proposals, propose-event, reports, chat, hiring, posters',
        },
      },
      required: ['page'],
    },
  },
  {
    name: 'manage_election',
    description:
      'Start contesting, finalize contestants, open voting, stop, or hide the EC election if the signed-in user is an election manager. Use when they say start election, finalize contestants, open election, or stop election. Do not say you cannot; call this and report the result.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'start, finalize, open, stop, hide, results, or new' },
      },
      required: ['action'],
    },
  },
  {
    name: 'propose_event',
    description: 'Submit a real event proposal in the portal.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        event_date: { type: 'string', description: 'ISO date. Default tomorrow.' },
        location: { type: 'string' },
        budget: { type: 'number' },
      },
      required: ['title'],
    },
  },
  {
    name: 'approve_proposal',
    description: 'Approve a pending event proposal at the step the user is allowed to (head, EC, or faculty).',
    parameters: {
      type: 'object',
      properties: {
        event_title: { type: 'string' },
      },
    },
  },
  {
    name: 'design_poster',
    description: 'Create one finished event poster and attach it to the event. Do this whenever they ask to make/design/create a poster. Pick the named event, or the latest event if none is named.',
    parameters: {
      type: 'object',
      properties: {
        event_title: { type: 'string' },
        tagline: { type: 'string' },
      },
      required: ['event_title'],
    },
  },
  {
    name: 'upload_poster',
    description: 'Attach the last poster shown in chat to the event. Only use when the user explicitly says to upload, save, attach, or publish the poster.',
    parameters: {
      type: 'object',
      properties: {
        event_title: { type: 'string' },
      },
    },
  },
  {
    name: 'draft_event_feedback_form',
    description:
      'Build a draft event feedback form from a named event (includes speaker-talk questions when the event has a guest). Do not publish. Show the draft and wait for edits or confirmation.',
    parameters: {
      type: 'object',
      properties: {
        event_title: { type: 'string' },
        extra_notes: { type: 'string', description: 'User change requests for this draft' },
        speaker_name: { type: 'string' },
        fields: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              type: { type: 'string' },
              required: { type: 'boolean' },
              options: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
  },
  {
    name: 'create_event_feedback_form',
    description:
      'Publish the event feedback form only after the user confirms the draft (create it / looks good / publish). Uses the last draft in this chat.',
    parameters: {
      type: 'object',
      properties: {
        event_title: { type: 'string' },
      },
    },
  },
  {
    name: 'create_form',
    description: 'Create a real form in the portal. Use when the user asks to create, make, or add a form. For event feedback forms, use draft_event_feedback_form instead.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        fields: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              type: { type: 'string', description: 'text, textarea, email, radio, checkbox, dropdown, number, date, mobile' },
              required: { type: 'boolean' },
              options: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'create_meeting',
    description: 'Schedule a real meeting in the portal. Use when the user asks to create or schedule a meeting.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        meeting_type: { type: 'string', description: 'online or offline' },
        meeting_date: { type: 'string', description: 'ISO datetime. Default tomorrow 5pm IST if omitted.' },
        duration: { type: 'number', description: 'Minutes. Default 60.' },
        location: { type: 'string' },
        agenda: { type: 'string' },
        audience_type: {
          type: 'string',
          description: 'all_members, executive_committee, heads_only, coheads_only, specific_committee, general',
        },
        committee_name: { type: 'string' },
      },
      required: ['title'],
    },
  },
  {
    name: 'create_event_report',
    description: 'Create an event report for an existing event by title.',
    parameters: {
      type: 'object',
      properties: {
        event_title: { type: 'string' },
        additional_notes: { type: 'string' },
      },
      required: ['event_title'],
    },
  },
  {
    name: 'create_minutes',
    description: 'Save minutes of meeting (MoM). Links to an existing meeting when the title matches; otherwise stores a standalone minutes record.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        minutes: { type: 'string', description: 'The minutes / MoM text' },
        meeting_title: { type: 'string', description: 'Existing meeting to attach to, if known' },
        meeting_date: { type: 'string', description: 'ISO date if creating standalone minutes' },
      },
      required: ['minutes'],
    },
  },
  {
    name: 'list_events',
    description:
      'List real chapter events (title, date, venue, status). Use only for a short calendar. For tasks, reports, photos, committee work, or a recap of a named event, use get_event_archive instead.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional title fragment to search. Empty lists the latest events.' },
      },
    },
  },
  {
    name: 'get_event_archive',
    description:
      'Load the full portal record for events: description, assigned tasks (committee, status, description, updates, files), photos, and the event report. Use for “what task was given to Alumni in ACE Orientation”, “what work did this committee do”, “summarise events”, photos, or reports — including past/completed events.',
    parameters: {
      type: 'object',
      properties: {
        event_query: {
          type: 'string',
          description: 'Event title fragment, e.g. ACE Orientation. Empty loads recent events for a recap.',
        },
        committee_name: {
          type: 'string',
          description: 'Optional committee filter, e.g. Alumni, Program, PR. Use "this" for the signed-in member’s committee.',
        },
      },
    },
  },
  {
    name: 'add_event_participants',
    description:
      'Add students as event participants from pasted names, CSV, Excel, or PDF text. Create group_name if it does not exist yet (e.g. CHE A). If group_name is missing, ask for it and do not insert. On a follow-up (list, file, or group name), call this again with the same event and the new text. They then appear on the event Participants tab.',
    parameters: {
      type: 'object',
      properties: {
        event_title: { type: 'string', description: 'Event title fragment, e.g. ACE Orientation' },
        group_name: { type: 'string', description: 'Participant group label. Required before insert.' },
        participants_text: {
          type: 'string',
          description:
            'Roster: one name per line, or Name,second field (email or roll no), or Name,second,Group. Keep the second column as typed. May come from a pasted PDF.',
        },
      },
      required: ['event_title'],
    },
  },
];

function str(v: unknown): string {
  return String(v ?? '').trim();
}

function allowedFieldType(type: string): string {
  const t = type.trim().toLowerCase();
  const map: Record<string, string> = {
    short: 'text',
    'short answer': 'text',
    paragraph: 'textarea',
    long: 'textarea',
    multiple: 'radio',
    'multiple choice': 'radio',
    choice: 'radio',
    select: 'dropdown',
    phone: 'mobile',
    slot: 'limited_choice',
    slots: 'limited_choice',
    'limited slots': 'limited_choice',
    'limited choice': 'limited_choice',
  };
  const resolved = map[t] || t;
  const ok = ['text', 'textarea', 'radio', 'checkbox', 'dropdown', 'date', 'number', 'email', 'mobile', 'file', 'roll_no', 'event_participant', 'limited_choice'];
  return ok.includes(resolved) ? resolved : 'text';
}

async function findCommittee(directory: IicheAiToolCtx['directory'], name: string) {
  const q = name.trim();
  const { data } = await directory.from('committees').select('id, name').eq('active', true).order('name');
  const rows = (data || []) as { id: string; name: string }[];
  if (!q) return rows;
  const lower = q.toLowerCase();
  const exact = rows.filter((c) => c.name.toLowerCase() === lower);
  if (exact.length) return exact;
  return rows.filter((c) => c.name.toLowerCase().includes(lower) || lower.includes(c.name.toLowerCase()));
}

function isThisCommitteeQuery(name: string): boolean {
  const q = name.trim().toLowerCase().replace(/[?.!]+$/g, '');
  return !q || /^(this|my|our)(\s+committe?e?s?)?$/.test(q);
}

export async function getCommitteeOfficers(ctx: IicheAiToolCtx, committeeName: string): Promise<string> {
  let committees: { id: string; name: string }[] = [];
  if (isThisCommitteeQuery(committeeName)) {
    const { data: mine } = await ctx.supabase
      .from('committee_members')
      .select('committee_id, committees(id, name)')
      .eq('user_id', ctx.userId);
    committees = (mine || [])
      .map((row: { committee_id?: string; committees?: { id?: string; name?: string } | { id?: string; name?: string }[] }) => {
        const c = Array.isArray(row.committees) ? row.committees[0] : row.committees;
        return { id: String(c?.id || row.committee_id || ''), name: String(c?.name || '') };
      })
      .filter((c: { id: string; name: string }) => c.id && c.name);
    if (!committees.length) return 'You are not listed on a committee, so I cannot infer “this committee”. Name the committee, for example Program Committee.';
  } else {
    committees = await findCommittee(ctx.directory, committeeName);
  }
  if (!committees.length) {
    const { data } = await ctx.directory.from('committees').select('name').eq('active', true).order('name');
    const names = ((data || []) as { name: string }[]).map((c) => c.name).join(', ');
    return `No committee matched "${committeeName || '(blank)'}". Available: ${names || 'none'}.`;
  }

  const lines: string[] = [];
  for (const c of committees) {
    const { data: members } = await ctx.directory
      .from('committee_members')
      .select('position, profiles(name)')
      .eq('committee_id', c.id);
    const heads: string[] = [];
    const coheads: string[] = [];
    for (const m of members || []) {
      const person = (m as { profiles?: { name?: string } | { name?: string }[] }).profiles;
      const name = Array.isArray(person) ? person[0]?.name : person?.name;
      const label = String(name || 'Member').trim();
      if (isHeadPosition((m as { position?: string }).position)) heads.push(label);
      else if (isCoHeadPosition((m as { position?: string }).position)) coheads.push(label);
    }
    lines.push(
      `**${c.name}**\n- Head: ${heads.length ? heads.join(', ') : '—'}\n- Co-head(s): ${coheads.length ? coheads.join(', ') : '—'}`,
    );
  }
  return lines.join('\n\n');
}

function titleCaseRole(value: string | null | undefined): string {
  const v = String(value || '').trim();
  if (!v) return '—';
  return v.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function membershipLabel(position: string | null | undefined, fallbackRole?: string | null): string {
  if (isHeadPosition(position)) return 'Head';
  if (isCoHeadPosition(position)) return 'Co-head';
  const n = String(position || fallbackRole || 'member').trim();
  if (!n || n.toLowerCase() === 'member') return 'Member';
  return titleCaseRole(n);
}

export async function listEvents(ctx: IicheAiToolCtx, query: string): Promise<string> {
  const q = query.trim();
  let req = ctx.directory
    .from('events')
    .select('id, title, event_date, location, status, committees(name)')
    .order('created_at', { ascending: false })
    .limit(10);
  if (q) req = req.ilike('title', `%${q}%`);
  const { data, error } = await req;
  if (error) return `Could not load events: ${error.message}`;
  const rows = (data || []) as {
    title?: string;
    event_date?: string;
    location?: string;
    status?: string;
    committees?: { name?: string } | { name?: string }[];
  }[];
  if (!rows.length) {
    return q
      ? `No event matched "${q}". Open /dashboard/propose-event to submit one, or /dashboard/proposals to see pending items.`
      : 'There are no events on record yet. Propose one at /dashboard/propose-event.';
  }

  const lines = [
    q ? `Events matching **${q}**:` : 'Latest chapter events:',
    '',
    '| Event | Date | Venue | Status | Committee |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const ev of rows) {
    const committee = Array.isArray(ev.committees) ? ev.committees[0]?.name : ev.committees?.name;
    const when = ev.event_date;
    const dateLabel = when
      ? formatPortalDate(when)
      : 'TBA';
    lines.push(
      `| ${ev.title || 'Untitled'} | ${dateLabel} | ${ev.location || 'TBA'} | ${(ev.status || '—').replace(/_/g, ' ')} | ${committee || '—'} |`,
    );
  }
  lines.push('', 'Open /dashboard/proposals for approvals or /dashboard to see the calendar.');
  return lines.join('\n');
}

function committeeNameOf(row: { name?: string } | { name?: string }[] | null | undefined): string {
  if (!row) return '';
  if (Array.isArray(row)) return String(row[0]?.name || '').trim();
  return String(row.name || '').trim();
}

function committeeMatches(committeeName: string, query: string): boolean {
  const n = committeeName.toLowerCase();
  const q = query.trim().toLowerCase().replace(/\bcommitte?e?s?\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return true;
  if (n.includes(q) || q.includes(n)) return true;
  const aliases: [RegExp, RegExp][] = [
    [/\balumni\b/, /alumni/],
    [/\bpr\b/, /\bpr\b/],
    [/\bhr\b|social/, /social and environmental/],
    [/\bgraphic/, /graphic/],
    [/\beditorial\b/, /editorial/],
    [/\bpublicity\b/, /publicity/],
    [/\bprogram\b/, /program/],
    [/\btechnical\b/, /technical/],
  ];
  return aliases.some(([ask, have]) => ask.test(q) && have.test(n));
}

function publicStorageUrl(bucket: string, path: string): string {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  return base ? `${base}/storage/v1/object/public/${bucket}/${path}` : path;
}

function clipText(value: unknown, max = 900): string {
  const s = String(value || '').trim();
  if (!s) return '';
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function reportPlain(row: { report_content?: unknown; additional_notes?: string; additional_details?: string } | null): string {
  if (!row) return '';
  const notes = String(row.additional_notes || row.additional_details || '').trim();
  let body = '';
  const raw = row.report_content;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      body = typeof parsed === 'string' ? parsed : JSON.stringify(parsed, null, 2);
    } catch {
      body = raw;
    }
  } else if (raw && typeof raw === 'object') {
    body = JSON.stringify(raw, null, 2);
  }
  return [notes, clipText(body, 1200)].filter(Boolean).join('\n\n');
}

export async function getEventArchive(
  ctx: IicheAiToolCtx,
  eventQuery: string,
  committeeName: string,
): Promise<string> {
  const db = ctx.directory || ctx.supabase;
  const q = eventQuery.trim();
  let committeeFilter = committeeName.trim();
  if (isThisCommitteeQuery(committeeFilter)) {
    const { data: mine } = await db
      .from('committee_members')
      .select('committees(name)')
      .eq('user_id', ctx.userId);
    committeeFilter = committeeNameOf((mine || [])[0]?.committees) || committeeFilter;
  }

  let req = db
    .from('events')
    .select('id, title, description, event_date, location, status, guest_name, committees(name)')
    .order('event_date', { ascending: false })
    .limit(q ? 6 : 12);
  if (q) req = req.ilike('title', `%${q}%`);
  let { data, error } = await req;
  if (error) return `Could not load events: ${error.message}`;
  let events = (data || []) as {
    id: string;
    title?: string;
    description?: string;
    event_date?: string;
    location?: string;
    status?: string;
    guest_name?: string;
    committees?: { name?: string } | { name?: string }[];
  }[];

  if (q && !events.length) {
    const fallback = await db
      .from('events')
      .select('id, title, description, event_date, location, status, guest_name, committees(name)')
      .order('created_at', { ascending: false })
      .limit(40);
    const needle = q.toLowerCase();
    events = ((fallback.data || []) as typeof events).filter((ev) =>
      String(ev.title || '').toLowerCase().includes(needle),
    );
  }

  if (!events.length) {
    return q
      ? `No event matched "${q}". Try a shorter title fragment, or open /dashboard.`
      : 'There are no events on record yet.';
  }

  const eventIds = events.map((e) => e.id);
  const { data: taskRows } = await db
    .from('task_assignments')
    .select(
      'id, event_id, title, description, status, progress, deadline, completed_at, assigned_committee:assigned_to_committee(name)',
    )
    .in('event_id', eventIds)
    .order('created_at', { ascending: true });

  const tasks = (taskRows || []) as {
    id: string;
    event_id: string;
    title?: string;
    description?: string;
    status?: string;
    progress?: number;
    deadline?: string;
    completed_at?: string;
    assigned_committee?: { name?: string } | { name?: string }[];
  }[];
  const taskIds = tasks.map((t) => t.id);

  const [{ data: updateRows }, { data: docRows }, { data: photoRows }, { data: reportRows }] = await Promise.all([
    taskIds.length
      ? db
          .from('task_updates')
          .select('task_id, update_text, progress, created_at')
          .in('task_id', taskIds)
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: [] as any[] }),
    taskIds.length
      ? db.from('task_documents').select('task_id, file_name, file_url').in('task_id', taskIds)
      : Promise.resolve({ data: [] as any[] }),
    db.from('event_photos').select('event_id, photo_url, caption, created_at').in('event_id', eventIds).order('created_at', { ascending: false }),
    db
      .from('event_reports')
      .select('event_id, report_content, additional_notes, additional_details, created_at')
      .in('event_id', eventIds)
      .order('created_at', { ascending: false }),
  ]);

  const updatesByTask = new Map<string, any[]>();
  (updateRows || []).forEach((u: any) => {
    const list = updatesByTask.get(u.task_id) || [];
    list.push(u);
    updatesByTask.set(u.task_id, list);
  });
  const docsByTask = new Map<string, any[]>();
  (docRows || []).forEach((d: any) => {
    const list = docsByTask.get(d.task_id) || [];
    list.push(d);
    docsByTask.set(d.task_id, list);
  });
  const photosByEvent = new Map<string, any[]>();
  (photoRows || []).forEach((p: any) => {
    const list = photosByEvent.get(p.event_id) || [];
    list.push(p);
    photosByEvent.set(p.event_id, list);
  });
  const reportByEvent = new Map<string, any>();
  (reportRows || []).forEach((r: any) => {
    if (!reportByEvent.has(r.event_id)) reportByEvent.set(r.event_id, r);
  });

  const detailed = events.length === 1 || !!q;
  const blocks: string[] = [];
  if (committeeFilter) {
    blocks.push(`Filtered to work matching **${committeeFilter}**. Other committees are listed after that.`);
    blocks.push('');
  }

  for (const event of events) {
    const proposing = committeeNameOf(event.committees) || '—';
    const eventTasks = tasks.filter((t) => t.event_id === event.id);
    const focused = committeeFilter
      ? eventTasks.filter((t) => committeeMatches(committeeNameOf(t.assigned_committee), committeeFilter))
      : eventTasks;
    const rest = committeeFilter ? eventTasks.filter((t) => !focused.includes(t)) : [];
    const photos = photosByEvent.get(event.id) || [];
    const report = reportByEvent.get(event.id);
    const dateLabel = event.event_date ? formatPortalDate(event.event_date) : 'TBA';

    const lines = [
      `## ${event.title || 'Untitled event'}`,
      '',
      '| Field | Detail |',
      '| --- | --- |',
      `| Date | ${dateLabel} |`,
      `| Venue | ${event.location || 'TBA'} |`,
      `| Status | ${(event.status || '—').replace(/_/g, ' ')} |`,
      `| Proposing committee | ${proposing} |`,
      event.guest_name ? `| Guest | ${event.guest_name} |` : null,
      `| Tasks | ${eventTasks.length} |`,
      `| Photos | ${photos.length} |`,
      `| Report | ${report ? 'on file' : 'none yet'} |`,
      '',
    ].filter((row) => row != null) as string[];

    if (event.description) {
      lines.push(clipText(event.description, 500), '');
    }

    const renderTasks = (list: typeof eventTasks, heading: string) => {
      if (!list.length) {
        lines.push(`### ${heading}`, '', '_No tasks in this group._', '');
        return;
      }
      lines.push(`### ${heading}`, '');
      for (const task of list) {
        const who = committeeNameOf(task.assigned_committee) || 'Unassigned';
        const status = (task.status || '—').replace(/_/g, ' ');
        const pct = typeof task.progress === 'number' ? `${task.progress}%` : '—';
        lines.push(`- **${task.title || 'Untitled task'}** — ${who} · ${status} · ${pct}`);
        if (detailed && task.description) lines.push(`  - ${clipText(task.description, 280)}`);
        if (detailed && task.deadline) lines.push(`  - Deadline: ${formatPortalDate(task.deadline)}`);
        if (detailed && task.completed_at) lines.push(`  - Completed: ${formatPortalDate(task.completed_at)}`);
        const ups = updatesByTask.get(task.id) || [];
        if (detailed && ups.length) {
          ups.slice(-8).forEach((u: any, i: number) => {
            const text = clipText(u.update_text, 220);
            if (text) lines.push(`  - Update ${i + 1}: ${text}`);
          });
        } else if (detailed) {
          lines.push('  - No written updates yet.');
        }
        const docs = docsByTask.get(task.id) || [];
        docs.forEach((d: any) => {
          const href = publicStorageUrl('event-documents', String(d.file_url || ''));
          lines.push(`  - File: ${d.file_name || 'document'}${href ? ` (${href})` : ''}`);
        });
      }
      lines.push('');
    };

    if (committeeFilter) {
      renderTasks(focused, `Tasks for ${committeeFilter}`);
      if (rest.length) renderTasks(rest, 'Other committees');
    } else {
      renderTasks(eventTasks, 'Assigned tasks');
    }

    if (photos.length) {
      lines.push('### Photos', '');
      photos.slice(0, detailed ? 12 : 4).forEach((p: any) => {
        const href = publicStorageUrl('event-photos', String(p.photo_url || ''));
        lines.push(`- ${p.caption || 'Photo'}${href ? ` — ${href}` : ''}`);
      });
      lines.push('');
    }

    if (report) {
      lines.push('### Event report', '', clipText(reportPlain(report), detailed ? 1400 : 400), '');
    } else if (detailed) {
      lines.push('### Event report', '', '_No report saved yet._', '');
    }

    lines.push(`Open /dashboard/event-detail/${event.id}`);
    blocks.push(lines.join('\n'));
  }

  return blocks.join('\n\n---\n\n');
}

function encodeParticipantDraft(draft: NonNullable<IicheAiToolCtx['participantDraft']>): string {
  const b64 = Buffer.from(JSON.stringify(draft), 'utf8').toString('base64url');
  return `PARTICIPANT_DRAFT:${b64};;`;
}

export function isVagueParticipantEventQuery(query: string): boolean {
  const q = query.trim().toLowerCase().replace(/[?.!]+$/g, '');
  if (!q) return true;
  if (/^(this|the|current)(\s+event)?$/.test(q)) return true;
  if (/\bthis event\b/.test(q) && /\.(xlsx|xls|csv|pdf|txt|tsv)\b/.test(q)) return true;
  if (/^this event from /.test(q)) return true;
  return false;
}

export function participantImportHints(message: string): { eventTitle: string; groupName: string } {
  const firstLine = message.split(/\r?\n/)[0] || '';
  const cleaned = firstLine
    .replace(/\bfrom\s+["']?[^"'\n]+\.(xlsx|xls|csv|pdf|txt|tsv)["']?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const groupHit =
    cleaned.match(/\bunder\s+["']?([^.,\n]+?)["']?(?=\.|,|\s+extract|\s*$)/i) ||
    cleaned.match(/\b(?:group(?:\s+name)?|in group)\s*[:\-]?\s*["']?([^,"\n]+?)["']?\s*$/i);
  const groupName = (groupHit?.[1] || '').replace(/\s+event$/i, '').trim();
  const withoutGroup = cleaned
    .replace(/\bunder\s+["']?[^.,\n]+["']?(?=\.|,|\s+extract|\s*$)/i, '')
    .replace(/\b(?:group(?:\s+name)?|in group)\s*[:\-]?\s*["']?[^,"\n]+["']?\s*$/i, '')
    .trim();
  const eventHit = withoutGroup.match(/\b(?:of|to|for)\s+(?:the\s+)?(.+?)(?:\s+event)?$/i);
  let eventTitle = (eventHit?.[1] || '')
    .replace(/\b(these|those|the|students|participants|as)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    isVagueParticipantEventQuery(eventTitle) ||
    /^this$/i.test(eventTitle) ||
    /^(add|import|enroll)\b/i.test(eventTitle)
  ) {
    eventTitle = '';
  }
  return { eventTitle, groupName };
}

async function findEventForParticipants(ctx: IicheAiToolCtx, query: string) {
  const db = ctx.directory || ctx.supabase;
  const q = query.trim();
  const vague = isVagueParticipantEventQuery(q);

  if (vague && ctx.currentEventId) {
    const { data, error } = await db
      .from('events')
      .select('id, title, status')
      .eq('id', ctx.currentEventId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return [data] as { id: string; title: string; status?: string }[];
  }

  if (!vague) {
    const { data, error } = await db
      .from('events')
      .select('id, title, status')
      .ilike('title', `%${q}%`)
      .order('created_at', { ascending: false })
      .limit(6);
    if (error) throw new Error(error.message);
    const rows = (data || []) as { id: string; title: string; status?: string }[];
    if (rows.length) return rows;
  }
  const { data, error } = await db
    .from('events')
    .select('id, title, status')
    .in('status', ['active', 'in_progress', 'faculty_approved'])
    .order('created_at', { ascending: false })
    .limit(8);
  if (error) throw new Error(error.message);
  return (data || []) as { id: string; title: string; status?: string }[];
}

type ParticipantImportRow = { name: string; email: string; group: string };

function isIntentLineNotName(name: string): boolean {
  const n = name.trim();
  if (!n) return true;
  return (
    n.split(/\s+/).length >= 3 &&
    /\b(add|import|enroll|need|extract|attached|participants?|students?|please|send)\b/i.test(n)
  );
}

function parseRosterText(text: string, groupName = ''): ParticipantImportRow[] {
  const rosterLines = String(text || '').split(/\r?\n/);
  const firstData = rosterLines.findIndex((line, i) => {
    const t = line.trim();
    if (!t) return false;
    if (i === 0 && /\b(add|import|enroll|attached)\b/i.test(t) && rosterLines.length > 1) return false;
    return true;
  });
  return parseBulkParticipantLines(
    (firstData >= 0 ? rosterLines.slice(firstData) : rosterLines).join('\n'),
    groupName,
  ).filter((r) => !isIntentLineNotName(r.name));
}

function namesMatchGroup(rows: ParticipantImportRow[], groupName: string): boolean {
  const g = groupName.trim().toLowerCase();
  if (!g || !rows.length) return false;
  return rows.every((r) => r.name.trim().toLowerCase() === g);
}

/** Prefer the saved student list over a group-name reply that was parsed as a roster. */
export function pickParticipantImportRows(opts: {
  parsed: ParticipantImportRow[];
  draftRows: Array<{ name: string; email?: string; group?: string }>;
  groupName: string;
  rosterText: string;
  historyRows?: ParticipantImportRow[];
}): ParticipantImportRow[] {
  const groupName = opts.groupName.trim();
  const draft = opts.draftRows
    .map((r) => ({ name: r.name, email: r.email || '', group: groupName || r.group || '' }))
    .filter((r) => r.name.trim());
  const history = (opts.historyRows || []).filter((r) => r.name.trim());
  const parsedIsGroupLabel =
    namesMatchGroup(opts.parsed, groupName) ||
    (!!extractStandaloneGroupName(opts.rosterText) && opts.parsed.length <= 1 && !looksLikeParticipantRoster(opts.rosterText));

  let rows = opts.parsed;
  if (parsedIsGroupLabel || !opts.parsed.length) {
    rows = draft.length ? draft : history;
  } else if (draft.length > opts.parsed.length) {
    rows = draft;
  }

  if (groupName && rows.length > 1) {
    rows = rows.filter((r) => r.name.trim().toLowerCase() !== groupName.toLowerCase());
  }
  return rows.map((r) => ({ ...r, group: groupName || r.group || '' }));
}

function rosterFromHistory(
  history: Array<{ role: string; content: string }> | undefined,
  groupName: string,
): ParticipantImportRow[] {
  if (!history?.length) return [];
  for (const msg of [...history].reverse()) {
    if (msg.role !== 'user') continue;
    const text = String(msg.content || '').trim();
    if (!text) continue;
    if (extractStandaloneGroupName(text) && !looksLikeParticipantRoster(text) && !text.includes('\n')) continue;
    const parsed = parseRosterText(text, groupName);
    if (!parsed.length || namesMatchGroup(parsed, groupName)) continue;
    if (parsed.length >= 1) return parsed;
  }
  return [];
}

export async function addEventParticipants(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const groupName = str(args.group_name) || str(args.group);
  const eventTitle = str(args.event_title) || str(args.event_query) || ctx.participantDraft?.eventTitle || '';
  const rosterText = str(args.participants_text) || str(args.roster) || str(args.students);
  const parsed = parseRosterText(rosterText, groupName);
  const rows = pickParticipantImportRows({
    parsed,
    draftRows: ctx.participantDraft?.rows || [],
    groupName,
    rosterText,
    historyRows: rosterFromHistory(ctx.history, groupName),
  });

  let events: { id: string; title: string; status?: string }[] = [];
  try {
    events = await findEventForParticipants(ctx, eventTitle || ctx.participantDraft?.eventTitle || '');
  } catch (e) {
    return `Could not load events: ${e instanceof Error ? e.message : 'unknown error'}`;
  }

  if (ctx.participantDraft?.eventId && !eventTitle) {
    events = events.filter((e) => e.id === ctx.participantDraft?.eventId);
    if (!events.length) {
      events = [{ id: ctx.participantDraft.eventId, title: ctx.participantDraft.eventTitle || 'Event' }];
    }
  }

  if (!events.length) {
    return eventTitle
      ? `No event matched "${eventTitle}". Name the event the way it appears on the dashboard.`
      : 'Which event should these students join? Reply with the event title, the group name, and the list.';
  }
  if (events.length > 1 && eventTitle) {
    const exact = events.filter((e) => e.title.toLowerCase() === eventTitle.toLowerCase());
    if (exact.length === 1) events = exact;
  }
  if (events.length > 1 && !ctx.participantDraft?.eventId) {
    return [
      'Several events matched. Reply with the exact title, then the group name:',
      '',
      ...events.map((e) => `- **${e.title}**`),
    ].join('\n');
  }

  const event = events[0];
  if (!rows.length) {
    return groupName
      ? `I have the group **${groupName}**, but I still need the student list from before. Paste the names again (one per line, or Name,roll no).`
      : 'I need the student list (one name per line, or Name,roll no / email). You can paste from Excel or attach a CSV / Excel file.';
  }

  if (!groupName) {
    const preview = rows
      .map((r, i) => `${i + 1}. ${r.name}${r.email ? ` (${r.email})` : ''}`)
      .join('\n');
    return [
      encodeParticipantDraft({
        eventId: event.id,
        eventTitle: event.title,
        rows: rows.map((r) => ({ name: r.name, email: r.email })),
      }),
      `**${rows.length} name${rows.length === 1 ? '' : 's'} given** for **${event.title}**.`,
      '',
      preview,
      '',
      'What **group name** should I put them under? Reply with only the group (for example **1st years** or **Volunteers**). They will show on the Participants tab under that heading.',
    ].join('\n');
  }

  const groupDb = ctx.directory || ctx.supabase;
  const { data: existingGroup } = await groupDb
    .from('event_participant_groups')
    .select('id, name')
    .eq('event_id', event.id)
    .ilike('name', groupName)
    .limit(1);
  const matchedGroup = Array.isArray(existingGroup) ? existingGroup[0] : existingGroup;
  if (matchedGroup?.name) {
    /* reuse spelling already on the event */
  } else {
    const { error: groupError } = await groupDb.from('event_participant_groups').insert({
      event_id: event.id,
      name: groupName,
    });
    if (
      groupError &&
      groupError.code !== '23505' &&
      !/duplicate|unique|already exists/i.test(String(groupError.message || ''))
    ) {
      const { error: retryError } = await ctx.supabase.from('event_participant_groups').insert({
        event_id: event.id,
        name: groupName,
      });
      if (
        retryError &&
        retryError.code !== '23505' &&
        !/duplicate|unique|already exists/i.test(String(retryError.message || ''))
      ) {
        return `Could not create group "${groupName}": ${retryError.message}`;
      }
    }
  }

  const payload = rows.map((r) => ({
    name: r.name,
    email: r.email || '',
    group: groupName,
  }));
  const { data, error } = await ctx.supabase.rpc('bulk_import_event_participants', {
    p_event_id: event.id,
    p_rows: payload,
  });
  if (error) {
    return `Could not add participants: ${error.message}`;
  }
  const result = (data || {}) as { inserted?: number; skipped?: number };
  const given = rows.length;
  const inserted = result.inserted ?? given;
  const shown = rows.map((r, i) => `${i + 1}. ${r.name}${r.email ? ` (${r.email})` : ''}`).join('\n');
  return [
    'PARTICIPANT_DRAFT:clear;;',
    `NAVIGATE:/dashboard/event-detail/${event.id}?tab=participants`,
    `**${given} name${given === 1 ? '' : 's'} given · ${inserted} participant${inserted === 1 ? '' : 's'} added** to **${event.title}** under **${groupName}**.`,
    result.skipped ? `Skipped ${result.skipped} row(s).` : '',
    '',
    shown,
    '',
    `Open the Participants tab to see all ${inserted} under **${groupName}**.`,
  ]
    .filter((line) => line != null)
    .join('\n');
}

export async function getMyIdentity(ctx: IicheAiToolCtx): Promise<string> {
  const db = ctx.directory || ctx.supabase;
  const { data: profile, error } = await db
    .from('profiles')
    .select('name, email, username, role, executive_role, is_admin, is_faculty, approved')
    .eq('id', ctx.userId)
    .maybeSingle();
  if (error) {
    return `Could not load your profile: ${error.message}`;
  }

  const displayName =
    String(profile?.name || ctx.userName || '').trim() ||
    String(profile?.username || '').trim() ||
    String(ctx.userEmail || profile?.email || '').split('@')[0] ||
    '';

  if (!profile && !displayName) {
    return 'You are signed in, but there is no profile row for this account yet. Open /dashboard/profile after an admin approves you.';
  }

  const { data: memberships } = await db
    .from('committee_members')
    .select('position, designation, committees(name)')
    .eq('user_id', ctx.userId);

  const flags = [
    profile?.approved === false ? 'pending approval' : 'approved',
    profile?.is_faculty ? 'faculty' : null,
    profile?.is_admin ? 'admin' : null,
  ].filter(Boolean);

  const rows = [
    `| Name | ${displayName || '—'} |`,
    `| Email | ${profile?.email || ctx.userEmail || '—'} |`,
    profile?.username ? `| Username | ${profile.username} |` : null,
    `| Portal role | ${titleCaseRole(profile?.role)} |`,
    `| Executive role | ${titleCaseRole(profile?.executive_role)} |`,
    `| Account | ${flags.join(', ') || '—'} |`,
  ].filter(Boolean);

  const memberLines = (memberships || []).map(
    (row: { position?: string; designation?: string; committees?: { name?: string } | { name?: string }[] }) => {
      const c = Array.isArray(row.committees) ? row.committees[0] : row.committees;
      const committee = String(c?.name || 'Committee').trim();
      return `- **${committee}** — ${membershipLabel(row.position || row.designation)}`;
    },
  );

  return [
    `You are signed in as **${displayName || 'a chapter member'}**.`,
    '',
    '| Field | Detail |',
    '| --- | --- |',
    ...rows,
    '',
    '## Committees',
    memberLines.length ? memberLines.join('\n') : '- You are not listed on a committee yet.',
    '',
    'Edit photo and bio at /dashboard/profile if you need to change something.',
  ].join('\n');
}

function specsFromArgs(raw: unknown): FeedbackFieldSpec[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => {
      const item = row as { label?: string; type?: string; required?: boolean; options?: string[] };
      return {
        label: str(item.label),
        type: allowedFieldType(String(item.type || 'text')),
        required: item.required !== false,
        options: Array.isArray(item.options) ? item.options.map((o) => String(o)) : undefined,
      };
    })
    .filter((row) => row.label);
}

export async function draftEventFeedbackForm(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const previous = latestEventFeedbackDraft(ctx.history);
  const eventQuery = str(args.event_title) || str(args.query) || previous?.eventTitle || '';
  const events = eventQuery
    ? await findEventForParticipants(ctx, eventQuery)
    : previous
      ? [{ id: previous.eventId, title: previous.eventTitle }]
      : await findEventForParticipants(ctx, '');
  if (!events.length) return 'I could not find an event to attach feedback to. Name the event.';
  if (events.length > 1 && eventQuery) {
    const list = events.map((e) => `- ${e.title}`).join('\n');
    return `Several events matched. Which one?\n${list}`;
  }
  const picked = events[0];
  const db = ctx.directory || ctx.supabase;
  const { data: event } = await db
    .from('events')
    .select('id, title, description, event_date, location, guest_name')
    .eq('id', picked.id)
    .maybeSingle();
  if (!event) return 'That event could not be loaded.';

  const speaker = str(args.speaker_name) || String(event.guest_name || '').trim();
  let fields = specsFromArgs(args.fields);
  if (!fields.length) {
    fields =
      previous && previous.eventId === event.id
        ? previous.fields
        : defaultEventFeedbackFields({ ...event, guest_name: speaker });
  }
  const extra = str(args.extra_notes);
  if (extra) fields = applyFeedbackFieldEdits(fields, extra);

  const draft: EventFeedbackDraft = {
    eventId: event.id,
    eventTitle: String(event.title || 'Event'),
    title: `Feedback: ${event.title}`,
    description: [
      `Share feedback for ${event.title}${speaker ? ` and ${speaker}'s talk` : ''}.`,
      extra ? `Requested changes: ${extra}` : '',
    ]
      .filter(Boolean)
      .join(' '),
    speakerName: speaker || undefined,
    fields,
  };
  const token = encodeEventFeedbackDraft(draft);
  return `${formatEventFeedbackDraftMarkdown(draft)}\n\nFEEDBACK_FORM_DRAFT:${token};;`;
}

export async function createEventFeedbackForm(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  let draft = latestEventFeedbackDraft(ctx.history);
  if (!draft || (str(args.event_title) && !draft.eventTitle.toLowerCase().includes(str(args.event_title).toLowerCase()))) {
    const prepared = await draftEventFeedbackForm(ctx, args);
    draft = parseEventFeedbackDraftFromPrepared(prepared) || draft;
  }
  if (!draft) return 'There is no feedback form draft yet. Ask me to draft one for the event first.';

  const { data, error } = await ctx.supabase
    .from('forms')
    .insert({
      title: draft.title,
      description: draft.description || null,
      fields: toPortalFormFields(draft.fields),
      created_by: ctx.userId,
      is_active: true,
      settings: {
        allow_multiple: false,
        require_login: false,
        access_type: 'public',
        status: 'active',
        response_viewer_ids: [],
        response_viewers_all: true,
        show_attendance_qr_after_submit: false,
      },
      form_type: EVENT_FEEDBACK_FORM_TYPE,
      event_id: draft.eventId,
    })
    .select('id, title')
    .single();
  if (error || !data) return `Could not create the feedback form: ${error?.message || 'unknown error'}`;
  const fill = publicFormUrl(ctx.origin, data.id);
  const responses = `${ctx.origin}/dashboard/forms/${data.id}/responses`;
  try {
    await notifyEC(ctx.supabase, {
      type: 'form',
      title: 'Event feedback form',
      message: `${data.title} is open for responses`,
      link: `/dashboard/forms/${data.id}`,
    });
  } catch {
    /* ignore */
  }
  return `Created "${data.title}". Public fill link: ${fill} — responses: ${responses}. Feedback also appears on Event Progress.`;
}

function parseEventFeedbackDraftFromPrepared(text: string) {
  return latestEventFeedbackDraft([{ role: 'assistant', content: text }]);
}

export async function createForm(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const title = str(args.title);
  if (!title) return 'A form title is required.';
  const rawFields = Array.isArray(args.fields) ? args.fields : [];
  const fields = (rawFields.length
    ? rawFields
    : [
        { label: 'Name', type: 'text', required: true },
        { label: 'Email', type: 'email', required: true },
        { label: 'Your response', type: 'textarea', required: true },
      ]
  ).map((f, i) => {
    const row = f as { label?: string; type?: string; required?: boolean; options?: string[] };
    const type = allowedFieldType(String(row.type || 'text'));
    const options = Array.isArray(row.options) && row.options.length
      ? row.options.map((o) => String(o))
      : defaultOptionsForFieldType(type);
    return {
      id: `f_${nanoid(7)}`,
      field_type: type,
      label: str(row.label) || `Question ${i + 1}`,
      description: '',
      options,
      required: row.required !== false,
      validation: defaultValidationForFieldType(type),
      order_index: i,
    };
  });

  const { data, error } = await ctx.supabase
    .from('forms')
    .insert({
      title,
      description: str(args.description) || null,
      fields,
      created_by: ctx.userId,
      is_active: true,
      settings: {
        allow_multiple: false,
        require_login: false,
        access_type: 'public',
        status: 'active',
        response_viewer_ids: [],
        response_viewers_all: false,
        show_attendance_qr_after_submit: false,
      },
      form_type: 'normal',
      event_id: null,
    })
    .select('id, title')
    .single();

  if (error || !data) return `Could not create the form: ${error?.message || 'unknown error'}`;
  try {
    await notifyEC(ctx.supabase, {
      type: 'form',
      title: 'New form',
      message: `${title} was created with IIChE AI`,
      link: `/dashboard/forms/${data.id}`,
    });
  } catch {
    /* ignore notify failures */
  }
  return `Created form "${data.title}". Open it at ${ctx.origin}/dashboard/forms/${data.id} (edit: ${ctx.origin}/dashboard/forms/${data.id}/edit).`;
}

function defaultMeetingDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(17, 0, 0, 0);
  return d.toISOString();
}

export async function createMeeting(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const title = str(args.title);
  if (!title) return 'A meeting title is required.';
  let meetingDate = str(args.meeting_date);
  if (!meetingDate) meetingDate = defaultMeetingDate();
  const when = new Date(meetingDate);
  if (Number.isNaN(when.getTime())) return 'I could not read that meeting date. Use a real date and time.';
  if (when.getTime() < Date.now() - 10_000) {
    when.setDate(when.getDate() + 1);
  }
  const audience = str(args.audience_type) || 'all_members';
  let committeeId: string | undefined;
  if (audience === 'specific_committee' && str(args.committee_name)) {
    const found = await findCommittee(ctx.directory, str(args.committee_name));
    if (!found.length) return `No committee matched "${args.committee_name}".`;
    committeeId = found[0].id;
  }

  const body: Record<string, unknown> = {
    title,
    description: str(args.description) || undefined,
    meeting_type: str(args.meeting_type) === 'offline' ? 'offline' : 'online',
    meeting_date: when.toISOString(),
    duration: Number(args.duration) > 0 ? Number(args.duration) : 60,
    agenda: str(args.agenda) || undefined,
    audience_type: audience,
    access_type: audience === 'general' ? 'general' : 'invite_only',
    require_approval: false,
    invite_faculty: false,
  };
  if (body.meeting_type === 'offline') body.location = str(args.location) || 'TBA';
  if (committeeId) body.committee_id = committeeId;
  if (body.meeting_type === 'online') body.room_id = nanoid();

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (ctx.cookie) headers.cookie = ctx.cookie;
  const res = await fetch(`${ctx.origin}/api/meetings/create`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; meeting?: { id: string }; meeting_link?: string };
  if (!res.ok) return `Could not create the meeting: ${data.error || res.statusText}`;
  const link = data.meeting_link || `${ctx.origin}/dashboard/meetings`;
  return `Scheduled meeting "${title}" for ${formatPortalDateTime(when)}. Open ${ctx.origin}/dashboard/meetings — join link: ${link}`;
}

export async function createEventReport(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const q = str(args.event_title);
  if (!q) return 'Tell me which event to report on.';
  const { data: events, error } = await ctx.supabase
    .from('events')
    .select('id, title, description, location, event_date, status, committees(name)')
    .ilike('title', `%${q}%`)
    .order('created_at', { ascending: false })
    .limit(5);
  if (error) return `Could not find events: ${error.message}`;
  const event = (events || [])[0] as {
    id: string;
    title: string;
    description?: string;
    location?: string;
    event_date?: string;
    status?: string;
    committees?: { name?: string };
  } | undefined;
  if (!event) return `No event matched "${q}".`;

  const content = [
    `# Event report: ${event.title}`,
    '',
    `- Committee: ${event.committees?.name || 'N/A'}`,
    `- Date: ${event.event_date ? formatPortalDate(event.event_date) : 'TBA'}`,
    `- Venue: ${event.location || 'N/A'}`,
    `- Status: ${event.status || 'N/A'}`,
    '',
    event.description || '',
    '',
    str(args.additional_notes) ? `## Notes\n${str(args.additional_notes)}` : '',
    '',
    '_Draft created by IIChE AI._',
  ].join('\n');

  const notes = str(args.additional_notes) || 'Draft created by IIChE AI.';
  const { data, error: insErr } = await ctx.supabase
    .from('event_reports')
    .insert({
      event_id: event.id,
      report_content: content,
      additional_notes: notes,
      additional_details: notes,
      created_by: ctx.userId,
    })
    .select('id')
    .single();

  if (insErr || !data) return `Could not create the report: ${insErr?.message || 'You may not have permission to write event reports.'}`;
  return `Created an event report for "${event.title}". Open ${ctx.origin}/dashboard/events/progress or /dashboard/reports to view it.`;
}

export async function createMinutes(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const minutes = str(args.minutes);
  if (!minutes) return 'Write the minutes text so I can save them.';
  const meetingTitle = str(args.meeting_title) || str(args.title);
  let attached = '';
  let meetingId: string | undefined;
  let resolvedTitle = meetingTitle || 'Minutes of meeting';

  if (meetingTitle) {
    const { data: meetings } = await ctx.supabase
      .from('meetings')
      .select('id, title, meeting_date')
      .ilike('title', `%${meetingTitle}%`)
      .order('meeting_date', { ascending: false })
      .limit(1);
    const meeting = (meetings || [])[0] as { id: string; title: string; meeting_date?: string } | undefined;
    if (meeting) {
      meetingId = meeting.id;
      resolvedTitle = meeting.title;
      attached = ` Attached to meeting "${meeting.title}".`;
      await ctx.supabase.from('meetings').update({ minutes }).eq('id', meeting.id);
    }
  }

  const meetingDate = str(args.meeting_date) || new Date().toISOString();
  const { error: insErr } = await ctx.supabase.from('meeting_minutes').insert({
    title: resolvedTitle,
    content: minutes,
    meeting_date: meetingDate,
    created_by: ctx.userId,
    meeting_id: meetingId || null,
  });

  if (insErr) {
    const { error: legacyErr } = await ctx.supabase.from('meeting_minutes').insert({
      title: resolvedTitle,
      purpose: minutes.slice(0, 500),
      meeting_date: meetingDate.slice(0, 10),
      document_url: null,
      uploaded_by: ctx.userId,
    });
    if (legacyErr && !attached) {
      return `Could not save minutes: ${legacyErr.message}. You may need access to Minutes.`;
    }
  }
  return `Saved minutes of meeting.${attached} See ${ctx.origin}/dashboard/minutes and ${ctx.origin}/dashboard/meetings.`;
}

function rpcErr(error: { message?: string } | null | undefined): string {
  const raw = error?.message || 'Something went wrong';
  const m = raw.match(/EXCEPTION:\s*(.+?)$/i) || raw.match(/error:\s*(.+?)$/i);
  return (m?.[1] || raw).replace(/^.*ERROR:\s*/i, '').split('\n')[0];
}

export async function manageElection(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  let action = str(args.action).toLowerCase() || 'open';
  if (action === 'show_results' || action === 'publish') action = 'results';
  if (action === 'finalize_contestants' || action === 'finalise') action = 'finalize';
  if (action === 'open_voting' || action === 'start_voting') action = 'open';
  const { data: state, error: stErr } = await ctx.supabase.rpc('ec_election_state');
  if (stErr) return `Could not read election state: ${rpcErr(stErr)}`;
  const s = state as {
    can_manage?: boolean;
    can_finalize?: boolean;
    tab_visible?: boolean;
    status?: string;
    results_visible?: boolean;
    contestants_finalized?: boolean;
  };
  const go = 'NAVIGATE:/dashboard/election';
  if (!s?.can_manage) {
    return `${go} You do not have rights to ${action} the election. Only faculty or Social & Environmental members can. Opening the election page.`;
  }
  const fn: Record<string, string> = {
    start: 'ec_election_start',
    finalize: 'ec_election_finalize_contestants',
    open: 'ec_election_open_voting',
    stop: 'ec_election_stop',
    hide: 'ec_election_hide_tab',
    results: 'ec_election_show_results',
    new: 'ec_election_new',
  };
  if (action === 'finalize' && !s.can_finalize) {
    return `${go} Only faculty can finalize contestants.`;
  }
  if (action === 'open' && !s.contestants_finalized) {
    return `${go} Faculty must finalize contestants before voting can open.`;
  }
  if (action === 'open' && s.status === 'voting') {
    return `${go} Voting is already open.`;
  }
  if (action === 'start' && s.tab_visible && s.status === 'nominations' && !s.contestants_finalized) {
    return `${go} Contesting is already open. Names stay hidden until faculty finalizes.`;
  }
  const rpcName = fn[action];
  if (!rpcName) return `${go} Unknown election action "${action}". Use start, finalize, open, stop, hide, results, or new.`;
  const { error } = await ctx.supabase.rpc(rpcName);
  if (error) return `${go} Could not ${action} the election: ${rpcErr(error)}`;
  return `${go} Election ${action} succeeded.`;
}

export async function proposeEvent(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const title = str(args.title);
  if (!title) return 'Give the event a title.';
  let when = str(args.event_date);
  if (!when) {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    d.setHours(17, 0, 0, 0);
    when = d.toISOString();
  } else if (!Number.isNaN(new Date(when).getTime())) {
    when = new Date(when).toISOString();
  } else {
    return 'I could not read that event date.';
  }

  const { data: membership } = await ctx.supabase
    .from('committee_members')
    .select('committee_id, position')
    .eq('user_id', ctx.userId)
    .neq('committee_id', '00000000-0000-0000-0000-000000000001')
    .limit(1)
    .maybeSingle();

  const { data: profile } = await ctx.supabase
    .from('profiles')
    .select('executive_role, is_faculty, is_admin')
    .eq('id', ctx.userId)
    .maybeSingle();

  const p = profile as { executive_role?: string; is_faculty?: boolean; is_admin?: boolean } | null;
  const initialStatus = initialProposalStatus({
    isFacultyOrAdmin: !!(p?.is_faculty || p?.is_admin),
    isOfficeBearer: !!p?.executive_role,
    wingPosition: (membership as { position?: string } | null)?.position,
  });

  const { data: inserted, error } = await ctx.supabase
    .from('events')
    .insert({
      title,
      description: str(args.description) || `Proposed via IIChE AI.`,
      date: when,
      event_date: when,
      location: str(args.location) || 'TBA',
      budget: Number(args.budget) > 0 ? Number(args.budget) : null,
      committee_id: (membership as { committee_id?: string } | null)?.committee_id || null,
      proposed_by: ctx.userId,
      status: initialStatus,
      created_by: ctx.userId,
      documents: [],
    })
    .select('id, title, committee_id')
    .single();

  if (error || !inserted) {
    return `Could not submit the proposal: ${error?.message || 'unknown error'}`;
  }
  try {
    if (initialStatus === PROPOSAL_STAGE.executive && inserted.committee_id) {
      await notifyCommitteeHeads(ctx.supabase, inserted.committee_id, {
        type: 'proposal',
        title: 'New event proposal',
        message: `"${inserted.title}" was submitted with IIChE AI and needs executive approval.`,
        link: `/dashboard/proposals`,
        related_id: inserted.id,
      }, ['head']);
    } else if (initialStatus === PROPOSAL_STAGE.officeBearers) {
      await notifyEC(ctx.supabase, {
        type: 'proposal',
        title: 'New event proposal',
        message: `"${inserted.title}" was submitted with IIChE AI and needs office bearer approval.`,
        link: `/dashboard/proposals`,
        related_id: inserted.id,
      });
    } else if (initialStatus === PROPOSAL_STAGE.faculty) {
      await notifyFaculty(ctx.supabase, {
        type: 'proposal',
        title: 'New event proposal',
        message: `"${inserted.title}" needs faculty approval.`,
        link: `/dashboard/proposals`,
        related_id: inserted.id,
      });
    }
  } catch {
    /* ignore */
  }
  return `NAVIGATE:/dashboard/proposals Submitted proposal "${inserted.title}" (status: ${initialStatus.replace(/_/g, ' ')}).`;
}

export async function approveProposal(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const q = str(args.event_title);
  let query = ctx.supabase
    .from('events')
    .select('id, title, status, committee_id, head_approved_by, proposed_by')
    .not('status', 'in', '(active,completed,cancelled)')
    .order('created_at', { ascending: false })
    .limit(8);
  if (q) query = query.ilike('title', `%${q}%`);
  const { data: events, error } = await query;
  if (error) return `Could not load proposals: ${error.message}`;
  const event = (events || [])[0] as
    | { id: string; title: string; status: string; committee_id?: string; head_approved_by?: string }
    | undefined;
  if (!event) return q ? `No pending proposal matched "${q}".` : 'There is no pending proposal to approve.';

  const { data: profile } = await ctx.supabase
    .from('profiles')
    .select('id, is_faculty, is_admin, executive_role, role')
    .eq('id', ctx.userId)
    .maybeSingle();
  const isFaculty = !!(profile as { is_faculty?: boolean } | null)?.is_faculty;
  const isAdmin = isPortalAdmin(profile);
  const executiveRole = (profile as { executive_role?: string } | null)?.executive_role || null;

  const { data: membership } = await ctx.supabase
    .from('committee_members')
    .select('position')
    .eq('user_id', ctx.userId)
    .eq('committee_id', event.committee_id || '')
    .maybeSingle();
  const wingPosition = (membership as { position?: string } | null)?.position;
  const isHead = isHeadPosition(wingPosition);
  const isAssociate = isCoHeadPosition(wingPosition);

  const { data: wf } = await ctx.supabase.from('workflow_config').select('config').eq('workflow_type', 'approval_thresholds').maybeSingle();
  const t = normalizeProposalThresholds((wf as { config?: Record<string, unknown> } | null)?.config);

  const go = 'NAVIGATE:/dashboard/proposals';

  if (event.status === 'review_by_cohead') {
    if (!isFaculty && !isAdmin && !isAssociate) {
      return `${go} "${event.title}" is waiting for an associate of its wing.`;
    }
    const { error: u } = await ctx.supabase.from('events').update({
      status: 'pending_head_approval',
      associate_approved_by: ctx.userId,
      associate_approved_at: new Date().toISOString(),
    }).eq('id', event.id);
    if (u) return `${go} Could not approve: ${u.message}`;
    return `${go} Approved "${event.title}" as associate. Sent to the executives.`;
  }

  if (event.status === 'pending_head_approval' || event.status === 'pending_second_head_approval') {
    if (!isFaculty && !isAdmin && !isHead) {
      return `${go} "${event.title}" is waiting for an executive of its wing.`;
    }
    const { error: u } = await ctx.supabase.from('events').update({
      status: 'pending_ec_approval',
      head_approved_by: ctx.userId,
      head_approved_at: new Date().toISOString(),
    }).eq('id', event.id);
    if (u) return `${go} Could not approve: ${u.message}`;
    return `${go} Approved "${event.title}" as executive. Sent to the office bearers.`;
  }

  if (event.status === 'pending_ec_approval') {
    if (!isFaculty && !isAdmin && !executiveRoleCountsForProposalEc(executiveRole, t.proposal_ec_approval)) {
      return `${go} "${event.title}" is waiting for the Secretary, Associate Secretary, Joint Secretary or Associate Joint Secretary.`;
    }
    await ctx.supabase.from('ec_approvals').upsert({
      event_id: event.id,
      user_id: ctx.userId,
      approved: true,
      approved_at: new Date().toISOString(),
    });
    const { data: allApprovals } = await ctx.supabase
      .from('ec_approvals')
      .select('approved, profiles(executive_role)')
      .eq('event_id', event.id)
      .eq('approved', true);
    if (proposalEcSatisfied(t.proposal_ec_approval, allApprovals || [])) {
      await ctx.supabase.from('events').update({ status: 'pending_faculty_approval' }).eq('id', event.id);
      return `${go} Office bearer approval complete for "${event.title}". Sent to faculty.`;
    }
    return `${go} Recorded your office bearer approval for "${event.title}". Waiting on the remaining office bearers.`;
  }

  if (event.status === 'pending_faculty_approval') {
    if (!isFaculty && !isAdmin) {
      return `${go} Faculty approval for "${event.title}" is limited to faculty/admin.`;
    }
    const { error: u } = await ctx.supabase.from('events').update({
      status: 'active',
      faculty_approved_by: ctx.userId,
      faculty_approved_at: new Date().toISOString(),
    }).eq('id', event.id);
    if (u) return `${go} Could not approve: ${u.message}`;
    return `${go} Faculty-approved "${event.title}". It is now active.`;
  }

  return `${go} "${event.title}" is in status ${event.status.replace(/_/g, ' ')}, which is not waiting on your approval.`;
}

export async function designPoster(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const raw = str(args.event_title);
  const q = raw.replace(/\b(design|make|create|generate|upload|a|the|poster|for)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const blob = `${raw} ${q}`;
  const theme = resolvePosterTheme(blob);
  const themedSearch = theme.id !== 'general';

  let event: { id: string; title: string; event_date?: string; location?: string } | undefined;
  if (q && !/^(it|this|that)$/i.test(q) && !themedSearch) {
    const { data: events, error } = await ctx.supabase
      .from('events')
      .select('id, title, event_date, location')
      .ilike('title', `%${q}%`)
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) return `Could not find events: ${error.message}`;
    event = (events || [])[0];
  }
  if (themedSearch && q) {
    const { data: events } = await ctx.supabase
      .from('events')
      .select('id, title, event_date, location')
      .ilike('title', `%${q.split(/\s+/)[0]}%`)
      .order('created_at', { ascending: false })
      .limit(1);
    const hit = (events || [])[0];
    if (hit && resolvePosterTheme(hit.title).id === theme.id) event = hit;
  }

  const title =
    event?.title && resolvePosterTheme(event.title).id === theme.id
      ? event.title
      : q || event?.title || 'IIChE Chapter Event';
  const dateLabel = event?.event_date
    ? formatPortalDate(event.event_date)
    : 'Date TBA';
  const location = event?.location || theme.venueDefault;
  const tagline = str(args.tagline) || theme.tagline;
  const registerLine = theme.registerPath
    ? `${(ctx.origin || '').replace(/\/$/, '')}${theme.registerPath}`
    : undefined;

  const dataUrl = await composeIichePoster({
    title,
    dateLabel,
    location,
    tagline,
    query: blob,
    variant: theme.id,
    registerLine,
    rules: theme.rules,
    cta: theme.cta,
    organizer: theme.organizer,
    photoQuery: theme.photoQuery,
  });
  const eventId = event?.id || 'none';
  const caption = [
    `Here is a designed poster for **${title}**.`,
    '',
    '| Field | Detail |',
    '| --- | --- |',
    `| Date | ${dateLabel} |`,
    `| Venue | ${location} |`,
    `| Details | ${theme.rules} |`,
    `| Call to action | ${theme.cta} |`,
    registerLine ? `| Register | ${registerLine} |` : null,
    `| Organized by | ${theme.organizer} |`,
    '',
    'It is only in this chat. Say **upload this poster** to put it on the event.',
  ]
    .filter((line) => line != null)
    .join('\n');
  return `POSTER:${dataUrl} DRAFT:inline|${eventId}|${encodeURIComponent(title)};; ${caption}`;
}

export async function uploadPoster(ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const draft = ctx.posterDraft;
  if (!draft?.eventId || draft.eventId === 'none') {
    return 'There is no event linked to this poster yet. Name the event, or create one, then say upload this poster.';
  }
  let path = draft.path && draft.path !== 'inline' ? draft.path : '';
  if (!path && draft.dataUrl?.startsWith('data:image/')) {
    const header = draft.dataUrl.slice(5, draft.dataUrl.indexOf(';')) || 'image/svg+xml';
    const b64 = draft.dataUrl.split(',')[1] || '';
    const ext = header.includes('png') ? 'png' : header.includes('jpeg') || header.includes('jpg') ? 'jpg' : 'svg';
    const body = ext === 'svg' ? Buffer.from(b64, 'base64').toString('utf8') : Buffer.from(b64, 'base64');
    path = `event-posters/${draft.eventId}-${Date.now()}.${ext}`;
    const { error: upErr } = await ctx.supabase.storage.from('event-documents').upload(path, body, {
      contentType: header,
      upsert: false,
    });
    if (upErr) return `Could not upload the poster: ${upErr.message}`;
  }
  if (!path) return 'There is no poster in this chat to upload yet. Ask me to create a poster first.';
  const { data: profile } = await ctx.supabase.from('profiles').select('is_admin, role, is_faculty').eq('id', ctx.userId).maybeSingle();
  const admin = isPortalAdmin(profile) || !!(profile as { is_faculty?: boolean } | null)?.is_faculty;
  const posterUpdate = admin
    ? {
        poster_url: path,
        poster_status: 'approved',
        poster_faculty_reviewed_at: new Date().toISOString(),
        poster_faculty_reviewed_by: ctx.userId,
      }
    : {
        poster_url: path,
        poster_status: 'pending_faculty_approval',
      };
  const { error: upd } = await ctx.supabase.from('events').update(posterUpdate).eq('id', draft.eventId);
  if (upd) return `Could not attach the poster: ${upd.message}`;
  const title = str(args.event_title) || draft.title || 'the event';
  return `NAVIGATE:/dashboard/event-detail/${draft.eventId} Uploaded the poster to ${title}.`;
}

const PORTAL_PAGES: { keys: string[]; path: string; label: string; note: string }[] = [
  {
    keys: ['election', 'elections', 'voting', 'vote', 'contest'],
    path: '/dashboard/election',
    label: 'EC election',
    note: 'After start, heads and co-heads contest. Names stay hidden until faculty finalizes. Faculty or Social & Environmental then open voting. Results publish when voting stops, time ends, or everyone has voted.',
  },
  { keys: ['propose-event', 'propose event', 'propose'], path: '/dashboard/propose-event', label: 'Propose event', note: 'Submit a new event proposal.' },
  { keys: ['proposal'], path: '/dashboard/proposals', label: 'Proposals', note: 'Track submitted event proposals.' },
  { keys: ['form'], path: '/dashboard/forms', label: 'Forms', note: 'Create and fill chapter forms.' },
  { keys: ['meeting'], path: '/dashboard/meetings', label: 'Meetings', note: 'Schedule or join meetings.' },
  { keys: ['task'], path: '/dashboard/tasks', label: 'Tasks', note: 'Committee task board.' },
  { keys: ['document', 'file'], path: '/dashboard/documents', label: 'Documents', note: 'Shared files.' },
  { keys: ['account', 'finance', 'expense'], path: '/dashboard/accounts', label: 'Accounts', note: 'Expenses and receipts.' },
  { keys: ['minute', 'mom'], path: '/dashboard/minutes', label: 'Minutes', note: 'Minutes of meeting.' },
  { keys: ['kickoff'], path: '/dashboard/kickoff', label: 'Kickoff', note: 'Tournament tools.' },
  { keys: ['profile'], path: '/dashboard/profile', label: 'Profile', note: 'Your account details.' },
  { keys: ['report'], path: '/dashboard/reports', label: 'Reports', note: 'Event reports.' },
  { keys: ['chat', 'message'], path: '/dashboard/chat', label: 'Chat', note: 'Chapter chat.' },
  { keys: ['hiring'], path: '/dashboard/hiring', label: 'Hiring', note: 'Committee hiring.' },
  { keys: ['poster'], path: '/dashboard/posters', label: 'Posters', note: 'Poster tools.' },
  { keys: ['member profile', 'member-profiles', 'bios', 'profile photo'], path: '/dashboard/member-profiles', label: 'Member profiles', note: 'Graphics and admins add photos and bios for members.' },
  { keys: ['dashboard', 'home'], path: '/dashboard', label: 'Dashboard', note: 'Chapter home.' },
];

export function resolvePortalPage(query: string): { path: string; label: string; note: string } {
  const q = query.trim().toLowerCase();
  const hit = PORTAL_PAGES.find((p) => p.keys.some((k) => q.includes(k)));
  return hit || PORTAL_PAGES[PORTAL_PAGES.length - 1];
}

export async function openPortalPage(_ctx: IicheAiToolCtx, args: Record<string, unknown>): Promise<string> {
  const page = resolvePortalPage(str(args.page) || str(args.path) || 'dashboard');
  return `NAVIGATE:${page.path} Opening ${page.label} at ${page.path}. ${page.note}`;
}

export async function runIicheAiTool(ctx: IicheAiToolCtx, name: string, args: Record<string, unknown>): Promise<string> {
  switch (name) {
    case 'get_committee_officers':
      return getCommitteeOfficers(ctx, str(args.committee_name));
    case 'get_my_identity':
      return getMyIdentity(ctx);
    case 'open_portal_page':
      return openPortalPage(ctx, args);
    case 'manage_election':
      return manageElection(ctx, args);
    case 'propose_event':
      return proposeEvent(ctx, args);
    case 'approve_proposal':
      return approveProposal(ctx, args);
    case 'design_poster':
      return designPoster(ctx, args);
    case 'upload_poster':
      return uploadPoster(ctx, args);
    case 'draft_event_feedback_form':
      return draftEventFeedbackForm(ctx, args);
    case 'create_event_feedback_form':
      return createEventFeedbackForm(ctx, args);
    case 'create_form':
      return createForm(ctx, args);
    case 'create_meeting':
      return createMeeting(ctx, args);
    case 'create_event_report':
      return createEventReport(ctx, args);
    case 'create_minutes':
      return createMinutes(ctx, args);
    case 'list_events':
      return listEvents(ctx, str(args.query));
    case 'get_event_archive':
      return getEventArchive(ctx, str(args.event_query) || str(args.query), str(args.committee_name));
    case 'add_event_participants':
      return addEventParticipants(ctx, args);
    default:
      return `Unknown tool ${name}`;
  }
}

export function extractStandaloneGroupName(message: string): string | null {
  const m = message.trim().replace(/[?.!]+$/g, '');
  if (!m || m.length > 80 || /\n/.test(m)) return null;
  if (/^(hi|hey|hello|thanks|thank you|ok|okay|yes|no|please)$/i.test(m)) return null;
  if (
    /\b(who|what|how|why|when|where|task|events?|election|poster|form|meeting|explain|summar|research|help|give|list|ideas|show|photos?)\b/i.test(
      m,
    ) &&
    !/\bgroup\b/i.test(m)
  ) {
    return null;
  }
  if (
    /\b(add|import|enroll|need to|want to|please|attach|extract|send|participant|students?|roster|excel|xlsx|csv|pdf)\b/i.test(
      m,
    ) &&
    !/\bgroup\b/i.test(m)
  ) {
    return null;
  }
  const named = m.match(
    /^(?:group(?:\s+name)?(?:\s+is)?|put them (?:in|under)|under|call (?:them|it)|name (?:the )?group)\s*[:\-]?\s*(.+)$/i,
  );
  if (named?.[1]) return named[1].replace(/^["']|["']$/g, '').trim();
  if (/^[a-z0-9][a-z0-9 .'\-/&]{0,50}$/i.test(m) && m.split(/\s+/).length <= 6) return m;
  return null;
}

export function isConversationalFollowUp(
  message: string,
  history?: Array<{ role: string; content: string }>,
): boolean {
  if (!history?.some((msg) => msg.role === 'assistant' && String(msg.content || '').trim().length > 12)) {
    return false;
  }
  const lower = message.trim().toLowerCase();
  if (lower.length < 2) return false;
  if (/\b(add|import|enroll)\b/.test(lower) && /\b(participants?|students?|roster|attendees)\b/.test(lower)) {
    return false;
  }
  if (/\b(open|go to|take me|create|make|design poster|upload poster|propose)\b/.test(lower)) {
    return false;
  }
  if (/^(yes|yeah|yep|ok|okay|sure|please|do (this|that)|go ahead|thanks|thank you)[.!?]*$/i.test(message.trim())) {
    return true;
  }
  const anaphora =
    /\b(that|this|it|those|these|them|your answer|your reply|the last one|continue|more detail|explain|clarify|what do you mean|related)\b/.test(
      lower,
    );
  return anaphora && lower.split(/\s+/).length <= 36;
}

function pendingParticipantFollowUp(history?: Array<{ role: string; content: string }>): boolean {
  if (!history?.length) return false;
  const recent = history.slice(-8);
  const assistantWaiting = recent.some(
    (msg) =>
      msg.role === 'assistant' &&
      /\b(group name|student list|paste the names|names given|send the|attach|what group|yes,? send)\b/i.test(
        msg.content,
      ),
  );
  const userStarted = recent.some(
    (msg) =>
      msg.role === 'user' &&
      /\b(add|import|enroll|extract)\b/i.test(msg.content) &&
      /\b(participant|student|roster|attendee|excel|xlsx|csv|pdf)\b/i.test(msg.content),
  );
  return assistantWaiting || userStarted;
}

export function maybeHeuristicTool(
  message: string,
  history?: Array<{ role: string; content: string }>,
): { name: string; args: Record<string, unknown> } | null {
  const m = message.trim();
  const lower = m.toLowerCase().replace(/[?.!]+$/g, '');
  if (
    /\bwho am i\b/.test(lower) ||
    /\bwho'm i\b/.test(lower) ||
    /\bwhat(?:'s| is) my (name|role|position|email|status|committee|committees)\b/.test(lower) ||
    /\bwhich committee am i\b/.test(lower) ||
    /\bam i (an |a )?(admin|faculty|head|co[-\s]?head)\b/.test(lower) ||
    (/\bmy (name|role|committees?|position)\b/.test(lower) && /\b(what|who|tell|show)\b/.test(lower))
  ) {
    return { name: 'get_my_identity', args: {} };
  }
  const pendingImportEarly = pendingParticipantFollowUp(history);
  const looksRoster = looksLikeParticipantRoster(m);
  const wantsParticipantEarly =
    (/\b(add|import|enroll|extract)\b/.test(lower) &&
      /\b(participants?|students?|roster|attendees|roll\s*no)\b/.test(lower));
  if (isConversationalFollowUp(m, history) && !pendingImportEarly && !looksRoster && !wantsParticipantEarly) {
    return null;
  }
  const wantsCreate = /\b(create|ceate|make|add|new|schedule|write|save)\b/.test(lower);
  const askingHow =
    /\b(how do i|how does|how can|how to|explain|tell me about|what is the|what are the|what's the)\b/.test(
      lower,
    ) && !/\b(open|go to|take me|start|begin|stop|end|finali[sz]e|launch|enable|close voting)\b/.test(lower);
  if (/\b(election|elections|voting)\b/.test(lower) && !wantsCreate && !askingHow) {
    if (/\b(stop|end|close voting)\b/.test(lower)) return { name: 'manage_election', args: { action: 'stop' } };
    if (/\bfinali[sz]e\b/.test(lower)) return { name: 'manage_election', args: { action: 'finalize' } };
    if (/\b(start|begin)\b/.test(lower)) return { name: 'manage_election', args: { action: 'start' } };
    if (/\b(open|launch|enable)\b/.test(lower) || /\belections? section\b/.test(lower)) {
      return { name: 'manage_election', args: { action: 'open' } };
    }
  }
  if (
    /\b(propose|proposal)\b/.test(lower) &&
    /\bevent\b/.test(lower) &&
    !/\bapprov/.test(lower) &&
    !askingHow
  ) {
    const titled = m.match(/(?:event|proposal) (?:called|named|titled|:)\s*["']?(.+?)["']?$/i) || m.match(/["'](.+?)["']/);
    return { name: 'propose_event', args: { title: titled?.[1]?.trim() || 'Untitled event', description: m } };
  }
  if (/\bapprov/.test(lower) && /\b(proposal|event|propos)/.test(lower)) {
    const titled = m.match(/(?:proposal|event|propos(?:al)?)\s+(?:for\s+)?["']?(.+?)["']?$/i);
    return { name: 'approve_proposal', args: { event_title: titled?.[1]?.trim() || '' } };
  }
  if (/\bposter\b/.test(lower) && /\b(upload|attach|publish|save this|save the|use this)\b/.test(lower)) {
    return { name: 'upload_poster', args: {} };
  }
  if (/\bposter\b/.test(lower) && /\b(design|make|create|generate)\b/.test(lower) && !askingHow) {
    const titled = m.match(/poster (?:for|of)\s+["']?(.+?)["']?$/i);
    let eventTitle = titled?.[1]?.trim() || '';
    if (!eventTitle || /^(it|this|that|me|us)$/i.test(eventTitle)) {
      eventTitle = m
        .replace(/\b(please|we are going to|going to|conduct|through iiche|iiche|design|make|create|generate|upload|a|the|poster|for|me|it)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    return { name: 'design_poster', args: { event_title: eventTitle } };
  }
  const wantsOpen = /\b(open|go to|take me|where is|where are|navigate)\b/.test(lower)
    || /\bshow me (the )?(page|tab|section|election|voting|forms?|meetings?)\b/.test(lower);
  if (wantsOpen && !wantsCreate && !askingHow) {
    if (/\b(election|elections|voting|vote|contest)\b/.test(lower)) {
      return { name: 'open_portal_page', args: { page: 'election' } };
    }
    const page = resolvePortalPage(lower);
    if (page.path !== '/dashboard' || /\bdashboard\b/.test(lower)) {
      return { name: 'open_portal_page', args: { page: page.path } };
    }
  }
  const officers =
    /\b(co[-\s]?heads?|heads?|officers?)\b/.test(lower) &&
    (/\bcommitte?e?s?\b/.test(lower) || /\b(who|which|list)\b/.test(lower) || /\b(of|for)\s+(the\s+)?/.test(lower));
  if (
    !wantsCreate &&
    !askingHow &&
    /\bevents?\b/.test(lower) &&
    /\b(upcoming|list|which|show me|do we have|have we|scheduled|latest)\b/.test(lower) &&
    !/\b(ideas?|propose|proposal|poster|report)\b/.test(lower)
  ) {
    const named = m.match(/(?:events?|named|called|titled)\s+["']?(.+?)["']?$/i);
    return { name: 'list_events', args: { query: named?.[1]?.trim() || '' } };
  }
  if (officers && !wantsCreate) {
    let name = 'this';
    if (/\bthis\s+committe?e?\b/.test(lower) || /\bmy\s+committe?e?\b/.test(lower) || /\bour\s+committe?e?\b/.test(lower)) {
      name = 'this';
    } else {
      const of = lower.match(/(?:of|for)\s+(?:the\s+)?(.+?)(?:\s+committe?e?s?)?[?.!]*$/i);
      name = (of?.[1] || 'this').replace(/\s+committe?e?s?\s*$/i, '').trim() || 'this';
    }
    return { name: 'get_committee_officers', args: { committee_name: name } };
  }
  const feedbackForm =
    /\bfeedback\b/.test(lower) && /\b(form|event)\b/.test(lower);
  const pendingFeedback = (history || []).some(
    (msg) =>
      msg.role === 'assistant' &&
      /FEEDBACK_FORM_DRAFT:|Draft event feedback form/i.test(msg.content),
  );
  const confirmsFeedback =
    pendingFeedback &&
    /\b(create it|looks good|publish|confirm|go ahead|yes create|ok create|okay create|make it)\b/i.test(
      lower,
    );
  if (confirmsFeedback && !askingHow) {
    return { name: 'create_event_feedback_form', args: {} };
  }
  if (pendingFeedback && !askingHow && !wantsOpen && !/\b(who|what is|how do)\b/i.test(lower) && !confirmsFeedback) {
    if (
      /\b(change|remove|add|drop|include|instead|edit|update|speaker|question)\b/i.test(lower) ||
      (feedbackForm && !/\bcreate it\b/i.test(lower))
    ) {
      return { name: 'draft_event_feedback_form', args: { extra_notes: m } };
    }
  }
  if ((feedbackForm && !askingHow) || (wantsCreate && !askingHow && /\bfeedback form\b/.test(lower))) {
    const titled =
      m.match(/(?:for|of)\s+["']?(.+?)["']?$/i) ||
      m.match(/form (?:called|named|titled|:)\s*["']?(.+?)["']?$/i);
    return {
      name: 'draft_event_feedback_form',
      args: { event_title: titled?.[1]?.trim() || '', extra_notes: m },
    };
  }
  if (wantsCreate && !askingHow && /\bform\b/.test(lower) && !/\bfeedback\b/.test(lower)) {
    const titled = m.match(/form (?:called|named|titled|:)\s*["']?(.+?)["']?$/i) || m.match(/["'](.+?)["']\s*form/i);
    return { name: 'create_form', args: { title: titled?.[1]?.trim() || 'Untitled form', description: m } };
  }
  if (wantsCreate && !askingHow && /\bmeeting\b/.test(lower)) {
    const titled = m.match(/meeting (?:called|named|titled|:)\s*["']?(.+?)["']?/i);
    return { name: 'create_meeting', args: { title: titled?.[1]?.trim() || 'Committee meeting' } };
  }
  if (wantsCreate && !askingHow && /\b(event report|report)\b/.test(lower) && !/\bform\b/.test(lower)) {
    const titled = m.match(/report (?:for|on)\s+["']?(.+?)["']?$/i);
    return { name: 'create_event_report', args: { event_title: titled?.[1]?.trim() || m } };
  }
  if (wantsCreate && !askingHow && /\b(mom|minutes|minutes of meeting)\b/.test(lower)) {
    return { name: 'create_minutes', args: { title: 'Minutes of meeting', minutes: m } };
  }
  const attachedRoster = /\battached\b.+\.(xlsx|xls|csv|pdf|txt|tsv)\b/i.test(lower);
  const wantsParticipantImport =
    (/\b(add|import|enroll|extract)\b/.test(lower) &&
      /\b(participants?|students?|roster|attendees|roll\s*no)\b/.test(lower)) ||
    (attachedRoster &&
      (/\b(participants?|students?|roster|attendees|event)\b/.test(lower) || pendingParticipantFollowUp(history)));
  const pendingImport = pendingParticipantFollowUp(history);
  if (
    isConversationalFollowUp(m, history) &&
    !pendingImport &&
    !wantsParticipantImport &&
    !looksLikeParticipantRoster(m)
  ) {
    return null;
  }
  const followUpLooksUnrelated =
    /\b(who|what|how|why|explain|calculate|research|ideas?)\b/i.test(lower) && !/\bgroup\b/i.test(lower);
  if (!askingHow && (wantsParticipantImport || looksLikeParticipantRoster(m))) {
    const hints = participantImportHints(m);
    return {
      name: 'add_event_participants',
      args: {
        event_title: hints.eventTitle,
        group_name: hints.groupName,
        participants_text: m,
      },
    };
  }
  const groupOnly = extractStandaloneGroupName(m);
  if (pendingImport && groupOnly && !looksLikeParticipantRoster(m) && !/\n/.test(m)) {
    return { name: 'add_event_participants', args: { group_name: groupOnly, event_title: '' } };
  }
  if (pendingImport && !askingHow && !followUpLooksUnrelated) {
    const hints = participantImportHints(m);
    return {
      name: 'add_event_participants',
      args: {
        event_title: hints.eventTitle,
        group_name: hints.groupName || groupOnly || '',
        participants_text: m,
      },
    };
  }
  const mentionsPortalEvent =
    /\bevents?\b/.test(lower) ||
    /\bcommitte/.test(lower) ||
    /\borientation\b/.test(lower) ||
    /\bace\b/.test(lower);
  const wantsArchive =
    !wantsCreate &&
    !wantsOpen &&
    mentionsPortalEvent &&
    /\b(task|tasks|assigned|assignment|updates?|photos?|report|recap|summar[iy]s|what work|work did|given to|archive|last year|what happened)\b/.test(
      lower,
    );
  if (wantsArchive) {
    let committee = '';
    const comm = lower.match(
      /\b(alumni(?:\s+and\s+industry(?:\s+connect)?)?|editorial|graphics|publicity|program|technical|pr|hr|social(?:\s+and\s+environmental)?)\b(?:\s+committe?e?)?/,
    );
    if (comm) committee = comm[1];
    else if (/\b(this|my|our)\s+committe?e?\b/.test(lower)) committee = 'this';
    let eventQuery = '';
    const inEvent = m.match(
      /\b(?:in|for|at|about|from)\s+(?:the\s+)?(.+?)(?:\s+event)?[?.!]*$/i,
    );
    if (inEvent) {
      eventQuery = inEvent[1]
        .replace(/\b(the|event|committee|report|photos?|tasks?)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    if (committee && eventQuery.toLowerCase().includes(committee.toLowerCase())) {
      eventQuery = eventQuery.replace(new RegExp(committee, 'ig'), ' ').replace(/\s+/g, ' ').trim();
    }
    return { name: 'get_event_archive', args: { event_query: eventQuery, committee_name: committee } };
  }
  return null;
}

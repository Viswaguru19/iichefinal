'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import toast from 'react-hot-toast';
import { createClient } from '@/lib/supabase/client';
import ApplicationFileView from '@/components/hiring/ApplicationFileView';
import { isApplicationEmail } from '@/lib/hiring-application-email';
import { interviewArrivalTime } from '@/lib/hiring-interview-mail';
import { HIRING_RUBRIC, rubricMax, rubricTotal, type RubricItem } from '@/lib/hiring-rubric';

export type HiringCommittee = { id: string; name: string };

export type HiringApplicant = {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  status: string;
  department?: string | null;
  year_of_study?: string | null;
  roll_number?: string | null;
  cgpa?: string | null;
  arrears?: string | null;
  disciplinary?: string | null;
  application_file?: string | null;
  resume?: string | null;
  cover_letter?: string | null;
  interview_notes?: string | null;
  interview_call?: { date?: string; time?: string; location?: string; sent_at?: string; note?: string; panel?: number; minutes?: number } | null;
  rubric?: Record<string, number> | null;
  preference_1_id?: string | null;
  preference_2_id?: string | null;
  preference_3_id?: string | null;
  selected_committee_id?: string | null;
  asked_question_ids?: string[] | null;
  committee_scores?: Record<string, number> | null;
};

type HiringQuestion = { id: string; committee_id: string; prompt: string };

type Props = {
  applications: HiringApplicant[];
  committees: HiringCommittee[];
  rubric?: RubricItem[];
  canEmail?: boolean;
  onSaved: () => void;
};

const DEFAULT_CALL_NOTE = 'Carry your college ID card.';
const INTERVIEW_PANELS = 2;

type SlotRow = { time: string; panels: [string | null, string | null] };

function minutesOfSlot(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return -1;
  return hour * 60 + minute;
}

function arrivesAtStart(slotTime: string, startTime: string): boolean {
  const slot = minutesOfSlot(slotTime);
  const start = minutesOfSlot(startTime);
  return slot >= start && slot < start + 60;
}

function addMinutes(time: string, minutes: number): string {
  const [hour, minute] = time.split(':').map(Number);
  const total = ((hour * 60 + minute + minutes) % (24 * 60) + 24 * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function clockLabel(time: string): string {
  const [hour, minute] = time.split(':').map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return time;
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
}
const COMMITTEE_MARK_MAX = 10;

function committeeScores(value: Record<string, number> | null | undefined): Record<string, number> {
  if (!value || typeof value !== 'object') return {};
  const scores: Record<string, number> = {};
  for (const [id, raw] of Object.entries(value)) {
    const mark = Number(raw);
    if (!id || !Number.isFinite(mark)) continue;
    scores[id] = Math.min(COMMITTEE_MARK_MAX, Math.max(0, Math.round(mark)));
  }
  return scores;
}

function wingNickname(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('documentation') || n.includes('communication')) return 'Docs';
  if (n.includes('logistic') || n.startsWith('event')) return 'Events';
  if (n.includes('k-12') || n.includes('k12') || n.includes('industrial')) return 'K-12';
  if (n.includes('liaison')) return 'Liaison';
  if (n.includes('multimedia') || n.includes('content')) return 'Media';
  if (n.includes('public relation') || n.includes('human resource')) return 'PR';
  if (n.includes('research')) return 'R&D';
  if (n.includes('web')) return 'Web';
  return name.replace(/\s+wing$/i, '').trim() || name;
}

export default function SecondYearHiringBoard({ applications, committees, rubric = HIRING_RUBRIC, canEmail = false, onSaved }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [wingId, setWingId] = useState<string | null>(null);
  const [ranks, setRanks] = useState<number[]>([1, 2, 3]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<HiringApplicant | null>(null);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendingAllotment, setSendingAllotment] = useState(false);
  const [allotmentNotice, setAllotmentNotice] = useState('');
  const [sendingNotice, setSendingNotice] = useState(false);
  const [noticeSubject, setNoticeSubject] = useState('');
  const [noticeDraft, setNoticeDraft] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [message, setMessage] = useState('');
  const [callDate, setCallDate] = useState('');
  const [callTime, setCallTime] = useState('');
  const [minutesPer, setMinutesPer] = useState(10);
  const [callLocation, setCallLocation] = useState('');
  const [callNote, setCallNote] = useState(DEFAULT_CALL_NOTE);
  const [slotRows, setSlotRows] = useState<SlotRow[]>([]);
  const slotsHydrated = useRef(false);
  const slotRowsRef = useRef<SlotRow[]>([]);
  slotRowsRef.current = slotRows;
  const [tab, setTab] = useState<'applicants' | 'questions'>('applicants');
  const [questions, setQuestions] = useState<HiringQuestion[]>([]);
  const [questionWingId, setQuestionWingId] = useState('');
  const [newQuestion, setNewQuestion] = useState('');

  const names = useMemo(
    () => Object.fromEntries(committees.map((c) => [c.id, c.name])),
    [committees],
  );
  const webWing = useMemo(
    () => committees.find((wing) => wing.name.toLowerCase().includes('web')) || null,
    [committees],
  );

  useEffect(() => {
    supabase
      .from('hiring_questions')
      .select('id, committee_id, prompt')
      .order('created_at')
      .then(({ data }) => setQuestions((data as HiringQuestion[]) || []));
  }, [supabase]);

  useEffect(() => {
    if (!questionWingId && committees[0]) setQuestionWingId(committees[0].id);
  }, [committees, questionWingId]);

  useEffect(() => {
    if (slotsHydrated.current) return;
    let cancelled = false;
    supabase
      .from('hiring_applications')
      .select('id, interview_call')
      .then(({ data }) => {
        if (cancelled || slotsHydrated.current) return;
        slotsHydrated.current = true;
        const scheduled = ((data || []) as Pick<HiringApplicant, 'id' | 'interview_call'>[]).filter((app) => {
          const call = app.interview_call;
          const panel = Number(call?.panel);
          return Boolean(call?.time) && (panel === 1 || panel === 2);
        });
        if (scheduled.length === 0) return;
        const first = scheduled[0].interview_call;
        if (first?.date) setCallDate(first.date);
        if (first?.location) setCallLocation(first.location);
        if (first?.note) setCallNote(first.note);
        if (first?.minutes && first.minutes > 0) setMinutesPer(first.minutes);
        const times = [...new Set(scheduled.map((app) => app.interview_call?.time || ''))].filter(Boolean).sort();
        const start = times[0];
        if (start) setCallTime(start);
        setSlotRows(
          times.map((time) => {
            const panels: [string | null, string | null] = [null, null];
            for (const app of scheduled) {
              if (app.interview_call?.time !== time) continue;
              const panel = Number(app.interview_call?.panel);
              if (panel === 1 || panel === 2) panels[panel - 1] = app.id;
            }
            return { time, panels };
          }),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const ranked = useMemo(() => {
    return [...applications].sort((a, b) => {
      const diff = rubricTotal(b.rubric, rubric) - rubricTotal(a.rubric, rubric);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
  }, [applications, rubric]);

  const visible = useMemo(() => {
    if (!wingId || ranks.length === 0) return ranked;
    return ranked.filter((app) =>
      ranks.some((rank) => {
        const id =
          rank === 1 ? app.preference_1_id : rank === 2 ? app.preference_2_id : app.preference_3_id;
        return id === wingId;
      }),
    );
  }, [ranked, ranks, wingId]);

  function toggleRank(nextWing: string, rank: number) {
    if (wingId !== nextWing) {
      setWingId(nextWing);
      setRanks([rank]);
      return;
    }
    setRanks((current) => {
      const has = current.includes(rank);
      const next = has ? current.filter((n) => n !== rank) : [...current, rank].sort();
      if (next.length === 0) setWingId(null);
      return next.length === 0 ? [1, 2, 3] : next;
    });
  }

  function openApplicant(app: HiringApplicant) {
    setOpenId(app.id);
    setDraft({
      ...app,
      email: isApplicationEmail(app.email) ? app.email : '',
      asked_question_ids: Array.isArray(app.asked_question_ids) ? app.asked_question_ids : [],
      rubric: { ...(app.rubric || {}) },
      committee_scores: committeeScores(app.committee_scores),
    });
    setMessage('');
  }

  useEffect(() => {
    if (!openId) return;
    const fresh = applications.find((app) => app.id === openId);
    if (!fresh || !isApplicationEmail(fresh.email)) return;
    setDraft((current) => {
      if (!current || current.id !== openId || isApplicationEmail(current.email)) return current;
      return { ...current, email: fresh.email || '' };
    });
  }, [applications, openId]);

  function preferenceIds() {
    if (!draft) return [];
    return [draft.preference_1_id, draft.preference_2_id, draft.preference_3_id].filter(Boolean);
  }

  async function savePreferences() {
    if (!draft) return;
    const prefs = preferenceIds();
    if (new Set(prefs).size !== prefs.length) {
      setMessage('The three wing preferences have to be different.');
      return;
    }
    setSaving(true);
    setMessage('');
    const { error } = await supabase
      .from('hiring_applications')
      .update({
        preference_1_id: draft.preference_1_id || null,
        preference_2_id: draft.preference_2_id || null,
        preference_3_id: draft.preference_3_id || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', draft.id);
    setSaving(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage('Preferences saved');
    onSaved();
  }

  async function saveMarks() {
    if (!draft) return;
    setSaving(true);
    setMessage('');
    const { error } = await supabase
      .from('hiring_applications')
      .update({
        rubric: draft.rubric || {},
        committee_scores: committeeScores(draft.committee_scores),
        interview_notes: draft.interview_notes || null,
        asked_question_ids: draft.asked_question_ids || [],
        ...(isApplicationEmail(draft.email) ? { email: draft.email.trim().toLowerCase() } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', draft.id);
    setSaving(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage('Marks saved');
    onSaved();
  }

  async function toggleAsked(questionId: string) {
    if (!draft) return;
    const current = draft.asked_question_ids || [];
    const next = current.includes(questionId)
      ? current.filter((id) => id !== questionId)
      : [...current, questionId];
    setDraft({ ...draft, asked_question_ids: next });
    await supabase.from('hiring_applications').update({ asked_question_ids: next }).eq('id', draft.id);
  }

  async function addQuestion() {
    const prompt = newQuestion.trim();
    if (!questionWingId || !prompt) return;
    const { data, error } = await supabase
      .from('hiring_questions')
      .insert({ committee_id: questionWingId, prompt })
      .select('id, committee_id, prompt')
      .single();
    if (error || !data) {
      setMessage(error?.message || 'Could not add the question');
      return;
    }
    setQuestions((current) => [...current, data as HiringQuestion]);
    setNewQuestion('');
  }

  async function removeQuestion(id: string) {
    const { error } = await supabase.from('hiring_questions').delete().eq('id', id);
    if (error) {
      setMessage(error.message);
      return;
    }
    setQuestions((current) => current.filter((question) => question.id !== id));
  }

  async function allot(committeeId: string) {
    if (!draft) return;
    setSaving(true);
    setMessage('');
    const { data, error } = await supabase.rpc('allot_hiring_application', {
      p_application_id: draft.id,
      p_committee_id: committeeId,
    });
    setSaving(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    const res = data as { ok?: boolean; error?: string };
    if (!res?.ok) {
      setMessage(res?.error || 'Could not allot');
      return;
    }
    setDraft({ ...draft, status: 'selected', selected_committee_id: committeeId });
    setMessage(`Allotted to ${names[committeeId] || 'wing'}.`);
    onSaved();
  }

  async function removeFromHiring(app: HiringApplicant) {
    const wing = app.selected_committee_id ? names[app.selected_committee_id] : '';
    const prompt = wing
      ? `Remove ${app.name} from hiring and from ${wing}?`
      : `Remove ${app.name} from hiring?`;
    if (!window.confirm(prompt)) return;
    setSaving(true);
    setMessage('');
    const { data, error } = await supabase.rpc('remove_hiring_applicant', { p_application_id: app.id });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      setMessage(error.message);
      return;
    }
    const res = data as { ok?: boolean; error?: string };
    if (!res?.ok) {
      const reason = res?.error || 'Could not remove them';
      toast.error(reason);
      setMessage(reason);
      return;
    }
    toast.success(`${app.name} removed from hiring`);
    if (draft?.id === app.id) {
      setDraft(null);
      setOpenId(null);
    }
    onSaved();
  }

  async function sendAllotmentMails() {
    const count = applications.filter((app) => app.selected_committee_id).length;
    if (count === 0) {
      setAllotmentNotice('Nobody is allotted yet.');
      return;
    }
    if (!window.confirm(`Send the congratulations mail to all ${count} allotted candidates?`)) return;
    setSendingAllotment(true);
    setAllotmentNotice('');
    const mail = await fetch('/api/hiring/allotment-mail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ all: true }),
    });
    const mailBody = await mail.json().catch(() => ({}));
    setSendingAllotment(false);
    if (!mail.ok) {
      setAllotmentNotice(mailBody?.error || 'Could not send allotment mail');
      return;
    }
    const sent = Number(mailBody.sentCount || 0);
    const missing = Array.isArray(mailBody.missing) ? mailBody.missing.length : 0;
    const failed = Array.isArray(mailBody.failed) ? mailBody.failed.length : 0;
    const parts = [`Sent congratulations mail to ${sent} allotted candidate${sent === 1 ? '' : 's'}.`];
    if (missing) parts.push(`${missing} had no email.`);
    if (failed) parts.push(`${failed} could not be sent.`);
    setAllotmentNotice(parts.join(' '));
    onSaved();
  }

  async function sendNoticeMail() {
    const subject = noticeSubject.trim();
    const draftText = noticeDraft.trim();
    if (!subject || !draftText) {
      setNoticeMessage('Write the subject and the draft before sending.');
      return;
    }
    if (applications.length === 0) {
      setNoticeMessage('There are no applicants to mail.');
      return;
    }
    if (!window.confirm(`Send this mail to all ${applications.length} applicants?`)) return;
    setSendingNotice(true);
    setNoticeMessage('');
    const mail = await fetch('/api/hiring/notice-mail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject, draft: draftText }),
    });
    const mailBody = await mail.json().catch(() => ({}));
    setSendingNotice(false);
    if (!mail.ok) {
      setNoticeMessage(mailBody?.error || 'Could not send the mail');
      return;
    }
    const sent = Number(mailBody.sentCount || 0);
    const missing = Array.isArray(mailBody.missing) ? mailBody.missing.length : 0;
    const failed = Array.isArray(mailBody.failed) ? mailBody.failed.length : 0;
    const parts = [`Sent your mail to ${sent} applicant${sent === 1 ? '' : 's'}.`];
    if (missing) parts.push(`${missing} had no email.`);
    if (failed) parts.push(`${failed} could not be sent.`);
    setNoticeMessage(parts.join(' '));
  }

  function seatFor(applicationId: string, rows: SlotRow[] = slotRows) {
    for (const row of rows) {
      const panel = row.panels.findIndex((id) => id === applicationId);
      if (panel >= 0) return { time: row.time, panel: panel + 1 };
    }
    return null;
  }

  async function persistSlots(rows: SlotRow[]) {
    const assigned = new Map<string, { time: string; panel: number }>();
    rows.forEach((row) => {
      row.panels.forEach((id, index) => {
        if (id) assigned.set(id, { time: row.time, panel: index + 1 });
      });
    });
    const previous = applications.filter((app) => app.interview_call?.panel === 1 || app.interview_call?.panel === 2);
    await Promise.all([
      ...[...assigned].map(([id, slot]) => {
        const existing = applications.find((app) => app.id === id)?.interview_call;
        return supabase
          .from('hiring_applications')
          .update({
            interview_call: {
              date: callDate,
              time: slot.time,
              panel: slot.panel,
              minutes: minutesPer,
              location: callLocation.trim(),
              note: callNote,
              ...(existing?.sent_at ? { sent_at: existing.sent_at } : {}),
            },
          })
          .eq('id', id);
      }),
      ...previous
        .filter((app) => !assigned.has(app.id))
        .map((app) =>
          supabase
            .from('hiring_applications')
            .update({
              interview_call: {
                date: app.interview_call?.date || callDate,
                location: app.interview_call?.location || callLocation.trim(),
                note: app.interview_call?.note || callNote,
                ...(app.interview_call?.sent_at ? { sent_at: app.interview_call.sent_at } : {}),
              },
            })
            .eq('id', app.id),
        ),
    ]);
  }

  function applySlots(rows: SlotRow[]) {
    setSlotRows(rows);
    void persistSlots(rows);
  }

  function fillSlots() {
    if (!callDate || !/^\d{2}:\d{2}$/.test(callTime)) {
      setMessage('Set the interview date and starting time first.');
      return;
    }
    const people = visible.filter((app) => !app.selected_committee_id).map((app) => app.id);
    const count = Math.max(1, Math.ceil(people.length / INTERVIEW_PANELS));
    const rows: SlotRow[] = Array.from({ length: count }, (_, index) => ({
      time: addMinutes(callTime, index * minutesPer),
      panels: [people[index * 2] || null, people[index * 2 + 1] || null],
    }));
    applySlots(rows);
    setMessage(`Filled ${people.length} people across 2 panels, ${minutesPer} minutes each.`);
  }

  function addSlot(forApplicationId?: string) {
    if (!/^\d{2}:\d{2}$/.test(callTime)) {
      setMessage('Set the starting time first.');
      return;
    }
    const nextIndex = slotRows.length;
    const time = addMinutes(callTime, nextIndex * minutesPer);
    const panels: [string | null, string | null] = [forApplicationId || null, null];
    const without = forApplicationId
      ? slotRows.map((row) => ({
          ...row,
          panels: row.panels.map((id) => (id === forApplicationId ? null : id)) as [string | null, string | null],
        }))
      : slotRows;
    applySlots([...without, { time, panels }]);
  }

  function placeInSlot(applicationId: string, rowIndex: number, panelIndex: number) {
    const rows = slotRows.map((row) => ({
      ...row,
      panels: [...row.panels] as [string | null, string | null],
    }));
    const target = rows[rowIndex];
    if (!target || target.panels[panelIndex] === applicationId) return;
    let fromRow = -1;
    let fromPanel = -1;
    rows.forEach((row, rowAt) => {
      row.panels.forEach((id, panelAt) => {
        if (id === applicationId) {
          fromRow = rowAt;
          fromPanel = panelAt;
        }
      });
    });
    const displaced = target.panels[panelIndex];
    target.panels[panelIndex] = applicationId;
    if (fromRow >= 0) rows[fromRow].panels[fromPanel] = displaced === applicationId ? null : displaced;
    applySlots(rows);
  }

  async function sendInterview(ids: string[]) {
    if (!callDate || !callTime || !callLocation.trim()) {
      setMessage('Set the interview date, starting time, and location first.');
      return;
    }
    const slots: Record<string, { time: string; panel: number }> = {};
    const missingSlot = ids.filter((id) => {
      const seat = seatFor(id);
      if (!seat) return true;
      slots[id] = seat;
      return false;
    });
    if (missingSlot.length > 0) {
      setMessage('Add a slot for each person before sending. A time can be shared by only 2 people, one on each panel.');
      return;
    }
    const people = applications.filter((app) => ids.includes(app.id));
    const label = people.length === 1 ? people[0]?.name || 'this applicant' : `${people.length} applicants`;
    if (!confirm(`Send each interview call with that person's own slot to ${label}?`)) return;
    setSending(true);
    setMessage('');
    const emails: Record<string, string> = {};
    for (const person of people) {
      if (isApplicationEmail(person.email)) emails[person.id] = person.email.trim().toLowerCase();
    }
    if (draft && ids.includes(draft.id) && isApplicationEmail(draft.email)) {
      emails[draft.id] = draft.email.trim().toLowerCase();
    }
    const response = await fetch('/api/hiring/interview-mail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        applicationIds: ids,
        date: callDate,
        time: callTime,
        minutes: minutesPer,
        location: callLocation,
        note: callNote,
        slots,
        emails,
      }),
    });
    const body = await response.json().catch(() => ({}));
    setSending(false);
    if (!response.ok) {
      setMessage(body.error || 'Could not send the interview call.');
      return;
    }
    const sentIds = Array.isArray(body.sent) ? (body.sent as string[]) : [];
    const sent = sentIds.length;
    if (draft && sentIds.includes(draft.id)) {
      const seat = slots[draft.id];
      setDraft({
        ...draft,
        email: emails[draft.id] || draft.email,
        interview_call: {
          date: callDate,
          time: seat?.time,
          panel: seat?.panel,
          minutes: minutesPer,
          location: callLocation.trim(),
          note: callNote,
          sent_at: new Date().toISOString(),
        },
      });
    }
    const missing = Array.isArray(body.missing) ? body.missing.length : 0;
    const failedRows = Array.isArray(body.failed) ? (body.failed as { name?: string; error?: string }[]) : [];
    const parts = [`Sent ${sent} interview call${sent === 1 ? '' : 's'}. Each mail has that person's slot.`];
    if (missing) parts.push(`${missing} had no email in the application.`);
    if (failedRows.length) {
      const reason = failedRows[0]?.error ? `${failedRows[0].name}: ${failedRows[0].error}` : '';
      parts.push(`${failedRows.length} could not be sent.${reason ? ` ${reason}` : ''}`);
    }
    setMessage(parts.join(' '));
    onSaved();
  }

  const nick = (id?: string | null) => (id && names[id] ? wingNickname(names[id]) : 'Not set');

  const prefLabel = (app: HiringApplicant, rank: 1 | 2 | 3) => {
    const id = rank === 1 ? app.preference_1_id : rank === 2 ? app.preference_2_id : app.preference_3_id;
    return nick(id);
  };

  const hasMarks = (app: HiringApplicant) =>
    rubricTotal(app.rubric, rubric) > 0 || Object.keys(committeeScores(app.committee_scores)).length > 0;

  function gradeTargets(app: HiringApplicant) {
    const targets: { id: string; label: string }[] = [];
    const add = (id?: string | null, label?: string) => {
      if (!id || targets.some((target) => target.id === id)) return;
      targets.push({ id, label: label || nick(id) });
    };
    add(app.preference_1_id, `First · ${nick(app.preference_1_id)}`);
    add(app.preference_2_id, `Second · ${nick(app.preference_2_id)}`);
    add(app.preference_3_id, `Third · ${nick(app.preference_3_id)}`);
    if (webWing) add(webWing.id, 'Web · everyone');
    return targets;
  }
  const allottedByWing = committees.map((wing) => ({
    wing,
    people: applications
      .filter((app) => app.selected_committee_id === wing.id)
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
  const allottedRows = visible.filter((app) => app.selected_committee_id);
  const rejectedRows = visible.filter((app) => hasMarks(app) && !app.selected_committee_id);
  const waitingRows = visible.filter((app) => !hasMarks(app) && !app.selected_committee_id);

  const renderRows = (rows: HiringApplicant[], startAt: number) =>
    rows.map((app, index) => {
      const allotted = Boolean(app.selected_committee_id);
      const interviewed = hasMarks(app);
      const rowTone = allotted
        ? 'bg-emerald-50 hover:bg-emerald-100'
        : interviewed
          ? 'bg-rose-50 hover:bg-rose-100'
          : 'hover:bg-gray-50';
      const nameTone = allotted ? 'text-emerald-800' : interviewed ? 'text-rose-800' : 'text-gray-900';
      return (
        <tr key={app.id} className={`border-t cursor-pointer ${rowTone}`} onClick={() => openApplicant(app)}>
          <td className="px-4 py-2">{startAt + index}</td>
          <td className="px-2 py-2">
            <div className="flex items-center gap-1.5">
              {allotted && <Check className="w-4 h-4 shrink-0 text-blue-600" aria-label="Allotted" />}
              <div>
                <div className={`font-medium ${nameTone}`}>{app.name}</div>
                <div className="text-xs text-gray-500">{app.roll_number || 'No roll'}</div>
                {seatFor(app.id) && (
                  <div className="text-xs text-indigo-700">
                    Panel {seatFor(app.id)?.panel} · {clockLabel(seatFor(app.id)?.time || '')}
                  </div>
                )}
                {app.interview_call?.sent_at && <div className="text-xs text-emerald-700">Call sent</div>}
              </div>
            </div>
          </td>
          <td className={`px-2 py-2 font-semibold ${nameTone}`}>
            <div>{rubricTotal(app.rubric, rubric)}/{rubricMax(rubric)}</div>
            {gradeTargets(app).some((target) => committeeScores(app.committee_scores)[target.id] !== undefined) && (
              <div className="mt-1 space-y-0.5 text-[11px] font-medium text-gray-600">
                {gradeTargets(app).map((target) => {
                  const mark = committeeScores(app.committee_scores)[target.id];
                  if (mark === undefined) return null;
                  return (
                    <div key={target.id}>
                      {nick(target.id)} {mark}/{COMMITTEE_MARK_MAX}
                    </div>
                  );
                })}
              </div>
            )}
          </td>
          <td className="px-2 py-2 text-xs text-gray-700">
            {allotted ? (
              <span className="font-semibold text-emerald-800">{nick(app.selected_committee_id)}</span>
            ) : (
              <>
                1 {prefLabel(app, 1)}
                <br />
                2 {prefLabel(app, 2)}
                <br />
                3 {prefLabel(app, 3)}
              </>
            )}
            <button
              type="button"
              className="mt-1 block text-rose-700 hover:underline"
              onClick={(event) => {
                event.stopPropagation();
                removeFromHiring(app);
              }}
            >
              Remove
            </button>
          </td>
        </tr>
      );
    });

  const wingQuestions = questions.filter((question) => question.committee_id === questionWingId);

  return (
    <div className="space-y-6">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('applicants')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold ${tab === 'applicants' ? 'bg-teal-700 text-white' : 'bg-white/80 text-gray-700'}`}
        >
          Applicants
        </button>
        <button
          type="button"
          onClick={() => setTab('questions')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold ${tab === 'questions' ? 'bg-teal-700 text-white' : 'bg-white/80 text-gray-700'}`}
        >
          Questions
        </button>
      </div>

      {tab === 'questions' && (
        <div className="rounded-2xl border border-white/70 bg-white/90 p-4 space-y-4">
          <div>
            <h2 className="font-bold text-gray-900">Questions by wing</h2>
            <p className="text-sm text-gray-600 mt-1">
              An applicant sees questions from their three wings, plus one Web question for everyone.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {committees.map((wing) => (
              <button
                key={wing.id}
                type="button"
                onClick={() => setQuestionWingId(wing.id)}
                className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${
                  questionWingId === wing.id ? 'bg-teal-700 text-white' : 'bg-gray-100 text-gray-700'
                }`}
              >
                {wingNickname(wing.name)}
                {webWing?.id === wing.id ? ' · everyone' : ''}
              </button>
            ))}
          </div>
          <ul className="space-y-2">
            {wingQuestions.map((question) => (
              <li key={question.id} className="flex items-start justify-between gap-3 rounded-xl border border-gray-200 px-3 py-2">
                <p className="text-sm text-gray-800">{question.prompt}</p>
                <button type="button" className="text-sm text-rose-600 shrink-0" onClick={() => removeQuestion(question.id)}>
                  Remove
                </button>
              </li>
            ))}
            {wingQuestions.length === 0 && <li className="text-sm text-gray-500">No questions for this wing yet.</li>}
          </ul>
          <div className="flex flex-col sm:flex-row gap-2">
            <textarea
              className="flex-1 border rounded-lg px-3 py-2 text-sm min-h-[72px]"
              value={newQuestion}
              onChange={(event) => setNewQuestion(event.target.value)}
              placeholder="Add a question for this wing"
            />
            <button
              type="button"
              onClick={addQuestion}
              className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold self-start"
            >
              Add question
            </button>
          </div>
        </div>
      )}

      {tab === 'applicants' && (
      <>
      <div className="space-y-3">
        <h2 className="font-bold text-gray-900">
          Allotted by committee · {allottedByWing.reduce((count, group) => count + group.people.length, 0)}
        </h2>
        <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3">
          {allottedByWing.map(({ wing, people }) => (
            <div key={wing.id} className="rounded-2xl border border-emerald-100 bg-white/90 p-3">
              <h3 className="font-semibold text-gray-900 text-sm leading-snug" title={wing.name}>
                {wing.name}
              </h3>
              <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 mt-1">
                {people.length} allotted
              </p>
              {people.length === 0 ? (
                <p className="text-xs text-gray-400 mt-2">None yet</p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {people.map((person) => (
                    <li key={person.id} className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        className="text-sm font-semibold text-emerald-800 hover:underline text-left"
                        onClick={() => openApplicant(person)}
                      >
                        {person.name}
                      </button>
                      <button
                        type="button"
                        className="text-xs text-rose-700 shrink-0"
                        onClick={() => removeFromHiring(person)}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3">
        {committees.map((wing) => (
          <div key={wing.id} className="rounded-2xl border border-white/70 bg-white/80 p-3">
            <h3 className="font-semibold text-gray-900 text-sm leading-snug" title={wing.name}>{wingNickname(wing.name)}</h3>
            {([1, 2, 3] as const).map((rank) => {
              const people = applications.filter((app) => {
                const id = rank === 1 ? app.preference_1_id : rank === 2 ? app.preference_2_id : app.preference_3_id;
                return id === wing.id;
              });
              const active = wingId === wing.id && ranks.includes(rank);
              return (
                <button
                  key={rank}
                  type="button"
                  onClick={() => toggleRank(wing.id, rank)}
                  className={`mt-2 w-full text-left rounded-xl px-2 py-2 ${active ? 'bg-teal-50 ring-1 ring-teal-300' : 'bg-gray-50'}`}
                >
                  <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500">
                    {rank === 1 ? '1st' : rank === 2 ? '2nd' : '3rd'} preference · {people.length}
                  </div>
                  {people.length === 0 ? (
                    <p className="text-xs text-gray-400 mt-1">None yet</p>
                  ) : (
                    <ul className="mt-1 space-y-0.5">
                      {people.map((person) => (
                        <li key={person.id}>
                          <span
                            className={`text-sm hover:underline ${hasMarks(person) ? 'font-semibold text-emerald-700' : 'text-gray-800'}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              openApplicant(person);
                            }}
                          >
                            {person.name}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </button>
              );
            })}
            {(() => {
              const allotted = applications.filter((app) => app.selected_committee_id === wing.id);
              return (
                <div className="mt-3 border-t border-emerald-100 pt-2">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                    Allotted · {allotted.length}
                  </div>
                  {allotted.length === 0 ? (
                    <p className="text-xs text-gray-400 mt-1">None yet</p>
                  ) : (
                    <ul className="mt-1 space-y-0.5">
                      {allotted.map((person) => (
                        <li key={person.id} className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            className="text-sm font-semibold text-emerald-800 hover:underline text-left"
                            onClick={() => openApplicant(person)}
                          >
                            {person.name}
                          </button>
                          <button
                            type="button"
                            className="text-xs text-rose-700 shrink-0"
                            onClick={() => removeFromHiring(person)}
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })()}
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-white/70 bg-white/90 p-4 space-y-2">
        <h2 className="font-bold text-gray-900">Mail all applicants</h2>
        <p className="text-sm text-gray-600">
          This is a normal mail, separate from the allotment congratulations. {'{name}'} is filled in for each applicant.
        </p>
        <label className="block text-xs text-gray-600">
          Subject
          <input
            className="mt-1 w-full border rounded-lg px-3 py-2 text-sm"
            value={noticeSubject}
            onChange={(event) => setNoticeSubject(event.target.value)}
            placeholder="Subject"
          />
        </label>
        <label className="block text-xs text-gray-600">
          Draft
          <textarea
            className="mt-1 w-full border rounded-lg px-3 py-2 text-sm min-h-[140px]"
            value={noticeDraft}
            onChange={(event) => setNoticeDraft(event.target.value)}
            placeholder={'Hello {name},\n\nWrite the mail here.'}
          />
        </label>
        <button
          type="button"
          disabled={sendingNotice || applications.length === 0}
          onClick={sendNoticeMail}
          className="px-3 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold disabled:opacity-50"
        >
          {sendingNotice ? 'Sending…' : 'Send mail to all applicants'}
        </button>
        {noticeMessage && <p className="text-sm text-gray-700">{noticeMessage}</p>}
      </div>

      <div className="rounded-2xl border border-white/70 bg-white/90 overflow-x-auto">
        <div className="px-4 py-3 border-b space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-gray-900">
              Ranking {wingId ? `· ${wingNickname(names[wingId] || '')} · preference ${ranks.join(', ')}` : '· all applicants'}
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={sendingAllotment || applications.every((app) => !app.selected_committee_id)}
                onClick={sendAllotmentMails}
                className="px-3 py-2 rounded-xl bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {sendingAllotment ? 'Sending…' : 'Send mail to all allotted candidates'}
              </button>
              {wingId && (
                <button type="button" className="text-sm text-teal-700" onClick={() => setWingId(null)}>
                  Show everyone
                </button>
              )}
            </div>
          </div>
          {allotmentNotice && <p className="text-sm text-gray-700">{allotmentNotice}</p>}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-500">
              <th className="px-4 py-2">Rank</th>
              <th className="px-2 py-2">Name</th>
              <th className="px-2 py-2">Marks</th>
              <th className="px-2 py-2">Wings</th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              let start = 1;
              return committees.map((wing) => {
                const people = allottedRows.filter((app) => app.selected_committee_id === wing.id);
                if (people.length === 0) return null;
                const rowStart = start;
                start += people.length;
                return (
                  <Fragment key={wing.id}>
                    <tr>
                      <td colSpan={4} className="px-4 py-2 text-xs font-bold uppercase tracking-wide text-emerald-800 bg-emerald-100">
                        {wing.name} · {people.length}
                      </td>
                    </tr>
                    {renderRows(people, rowStart)}
                  </Fragment>
                );
              });
            })()}
            {rejectedRows.length > 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-2 text-xs font-bold uppercase tracking-wide text-rose-800 bg-rose-100">
                  Interviewed, not allotted · {rejectedRows.length}
                </td>
              </tr>
            )}
            {renderRows(rejectedRows, allottedRows.length + 1)}
            {waitingRows.length > 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-2 text-xs font-bold uppercase tracking-wide text-gray-600 bg-gray-100">
                  Not interviewed yet · {waitingRows.length}
                </td>
              </tr>
            )}
            {renderRows(waitingRows, allottedRows.length + rejectedRows.length + 1)}
          </tbody>
        </table>
        {visible.length === 0 && (
          <p className="text-center text-gray-500 py-8">No applicants in this preference.</p>
        )}
      </div>

      {canEmail && (
        <div className="rounded-2xl border border-white/70 bg-white/90 p-4 space-y-3">
          <h2 className="font-bold text-gray-900">Interview call</h2>
          <p className="text-sm text-gray-600">
            Two panels run at the same time. Each slot fits 2 people, one on each panel. Slots in the first hour are asked to arrive at the start. Later slots are asked to be there 30 minutes after the start.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <label className="text-xs text-gray-600">
              Interview date
              <input type="date" className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" value={callDate} onChange={(event) => setCallDate(event.target.value)} />
            </label>
            <label className="text-xs text-gray-600">
              Starting time
              <input
                type="time"
                className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm"
                value={callTime}
                onChange={(event) => {
                  const next = event.target.value;
                  setCallTime(next);
                  if (!/^\d{2}:\d{2}$/.test(next) || slotRowsRef.current.length === 0) return;
                  applySlots(slotRowsRef.current.map((row, index) => ({ ...row, time: addMinutes(next, index * minutesPer) })));
                }}
              />
            </label>
            <label className="text-xs text-gray-600">
              Minutes per person
              <input
                type="number"
                min={1}
                max={120}
                className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm"
                value={minutesPer}
                onChange={(event) => {
                  const next = Math.min(120, Math.max(1, Number(event.target.value) || 10));
                  setMinutesPer(next);
                  if (!/^\d{2}:\d{2}$/.test(callTime) || slotRowsRef.current.length === 0) return;
                  applySlots(slotRowsRef.current.map((row, index) => ({ ...row, time: addMinutes(callTime, index * next) })));
                }}
              />
            </label>
            <label className="text-xs text-gray-600 sm:col-span-2">
              Location
              <input className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" value={callLocation} onChange={(event) => setCallLocation(event.target.value)} placeholder="Room or venue" />
            </label>
            <label className="text-xs text-gray-600 lg:col-span-3">
              Details in the mail
              <input className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" value={callNote} onChange={(event) => setCallNote(event.target.value)} />
            </label>
            <div className="flex items-end gap-2 lg:col-span-2">
              <button
                type="button"
                onClick={fillSlots}
                className="px-3 py-2 rounded-xl bg-white border text-sm font-semibold text-gray-800"
              >
                Fill slots
              </button>
              <button
                type="button"
                onClick={() => addSlot()}
                className="px-3 py-2 rounded-xl bg-white border text-sm font-semibold text-gray-800"
              >
                Add slot
              </button>
            </div>
          </div>
          {slotRows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Panel 1</th>
                    <th className="py-2">Panel 2</th>
                  </tr>
                </thead>
                <tbody>
                  {slotRows.map((row, rowIndex) => (
                    <tr key={`${row.time}-${rowIndex}`} className="border-t">
                      <td className="py-2 pr-3 font-semibold text-gray-900">
                        {clockLabel(row.time)}
                        {/^\d{2}:\d{2}$/.test(callTime) && (
                          <div className="text-xs font-medium text-gray-500">
                            {arrivesAtStart(row.time, callTime)
                              ? `Arrive ${clockLabel(interviewArrivalTime(row.time, callTime))}`
                              : `Be there by ${clockLabel(interviewArrivalTime(row.time, callTime))}`}
                          </div>
                        )}
                      </td>
                      {row.panels.map((applicationId, panelIndex) => {
                        const taken = new Set(slotRows.flatMap((slot) => slot.panels).filter((id): id is string => Boolean(id)));
                        const choices = applications.filter((app) => !app.selected_committee_id && (!taken.has(app.id) || app.id === applicationId));
                        return (
                          <td key={panelIndex} className="py-2 pr-3">
                            <select
                              className="w-full border rounded-lg px-2 py-1.5"
                              value={applicationId || ''}
                              onChange={(event) => {
                                const nextId = event.target.value;
                                if (!nextId) {
                                  const rows = slotRows.map((slot, index) => index === rowIndex
                                    ? { ...slot, panels: slot.panels.map((id, panel) => (panel === panelIndex ? null : id)) as [string | null, string | null] }
                                    : slot);
                                  applySlots(rows);
                                  return;
                                }
                                placeInSlot(nextId, rowIndex, panelIndex);
                              }}
                            >
                              <option value="">Empty</option>
                              {choices.map((app) => (
                                <option key={app.id} value={app.id}>{app.name}</option>
                              ))}
                            </select>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button
            type="button"
            disabled={sending || slotRows.every((row) => row.panels.every((id) => !id))}
            onClick={() => sendInterview(slotRows.flatMap((row) => row.panels.filter((id): id is string => Boolean(id))))}
            className="px-4 py-2 rounded-xl bg-indigo-700 text-white text-sm font-semibold disabled:opacity-50"
          >
            {sending ? 'Sending…' : `Email ${slotRows.flatMap((row) => row.panels.filter(Boolean)).length} with their slot`}
          </button>
          {message && <p className="text-sm text-gray-800">{message}</p>}
        </div>
      )}
      </>
      )}

      {draft && openId === draft.id && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end" onClick={() => setOpenId(null)}>
          <div
            className="h-full w-full max-w-4xl bg-white overflow-y-auto p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold text-gray-900">{draft.name}</h2>
                <p className="text-sm text-gray-500">
                  {draft.roll_number || 'No roll'} · CGPA {draft.cgpa || '—'} · Arrears {draft.arrears || '—'} · Disciplinary {draft.disciplinary || '—'}
                </p>
              </div>
              <button type="button" className="text-sm text-gray-500" onClick={() => setOpenId(null)}>
                Close
              </button>
            </div>

            <label className="block mt-4 text-sm">
              <span className="font-semibold">Email from the application</span>
              <input
                type="email"
                className="mt-1 w-full border rounded-lg px-3 py-2"
                value={draft.email || ''}
                placeholder="Not found in the file. Type it here."
                onChange={(event) => setDraft({ ...draft, email: event.target.value })}
              />
            </label>
            {canEmail && (
              <div className="mt-3 space-y-2">
                <p className="text-sm text-gray-700">
                  {seatFor(draft.id)
                    ? `Slot: Panel ${seatFor(draft.id)?.panel} · ${clockLabel(seatFor(draft.id)?.time || '')}. ${
                        arrivesAtStart(seatFor(draft.id)?.time || '', callTime)
                          ? `Arrive at ${clockLabel(interviewArrivalTime(seatFor(draft.id)?.time || callTime, callTime))}`
                          : `Be there by ${clockLabel(interviewArrivalTime(seatFor(draft.id)?.time || callTime, callTime))}`
                      }`
                    : 'No slot yet. Add one and the mail will use that time.'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => addSlot(draft.id)}
                    className="px-4 py-2 rounded-xl bg-white border text-sm font-semibold text-gray-800"
                  >
                    Add slot
                  </button>
                  <button
                    type="button"
                    disabled={sending || !seatFor(draft.id)}
                    onClick={() => sendInterview([draft.id])}
                    className="px-4 py-2 rounded-xl bg-indigo-700 text-white text-sm font-semibold disabled:opacity-50"
                  >
                    {sending ? 'Sending…' : 'Send interview call'}
                  </button>
                  {draft.interview_call?.sent_at && (
                    <p className="text-xs text-emerald-700">
                      Last call: {draft.interview_call.date} {draft.interview_call.time ? clockLabel(draft.interview_call.time) : ''} · Panel {draft.interview_call.panel || '—'} · {draft.interview_call.location}
                    </p>
                  )}
                </div>
              </div>
            )}

            <ApplicationFileView path={draft.application_file || draft.resume} />

            <div className="mt-6 space-y-3">
              <h3 className="font-semibold">Wing preferences</h3>
              {([1, 2, 3] as const).map((rank) => {
                const key = rank === 1 ? 'preference_1_id' : rank === 2 ? 'preference_2_id' : 'preference_3_id';
                return (
                  <label key={rank} className="block text-sm">
                    <span className="text-gray-600">{rank === 1 ? 'First' : rank === 2 ? 'Second' : 'Third'}</span>
                    <select
                      className="mt-1 w-full border rounded-lg px-3 py-2"
                      value={draft[key] || ''}
                      onChange={(event) => setDraft({ ...draft, [key]: event.target.value || null })}
                    >
                      <option value="">Not set</option>
                      {committees.map((wing) => (
                        <option key={wing.id} value={wing.id}>{wing.name}</option>
                      ))}
                    </select>
                  </label>
                );
              })}
              <button
                type="button"
                disabled={saving}
                onClick={savePreferences}
                className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save preferences'}
              </button>
            </div>

            <div className="mt-6 space-y-4">
              <h3 className="font-semibold">Questions to ask</h3>
              <p className="text-sm text-gray-600">
                These come from the three wing choices. Everyone also gets the Web questions. Select only the ones you are asking.
              </p>
              {(() => {
                const groups: { id: string; label: string }[] = [];
                const addGroup = (id?: string | null, label?: string) => {
                  if (!id || groups.some((group) => group.id === id)) return;
                  groups.push({ id, label: label || wingNickname(names[id] || 'Wing') });
                };
                addGroup(draft.preference_1_id, `First · ${nick(draft.preference_1_id)}`);
                addGroup(draft.preference_2_id, `Second · ${nick(draft.preference_2_id)}`);
                addGroup(draft.preference_3_id, `Third · ${nick(draft.preference_3_id)}`);
                if (webWing) addGroup(webWing.id, 'Web · everyone');
                const asked = new Set(draft.asked_question_ids || []);
                const asking = questions.filter((question) => asked.has(question.id));
                const webAsked = webWing ? asking.some((question) => question.committee_id === webWing.id) : true;
                return (
                  <>
                    {asking.length > 0 && (
                      <div className="rounded-xl bg-blue-50 border border-blue-200 p-3">
                        <p className="text-xs font-bold uppercase tracking-wide text-blue-800">Asking now</p>
                        <ul className="mt-2 space-y-1 text-sm text-blue-950">
                          {asking.map((question) => (
                            <li key={question.id}>{question.prompt}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {!webAsked && (
                      <p className="text-sm text-amber-800">Pick one Web question. Everyone is asked one.</p>
                    )}
                    {groups.map((group) => {
                      const pool = questions.filter((question) => question.committee_id === group.id);
                      return (
                        <div key={group.id}>
                          <p className="text-sm font-semibold text-gray-800">{group.label}</p>
                          {pool.length === 0 ? (
                            <p className="text-xs text-gray-500 mt-1">No questions yet. Add them in the Questions tab.</p>
                          ) : (
                            <ul className="mt-2 space-y-2">
                              {pool.map((question) => {
                                const selected = asked.has(question.id);
                                return (
                                  <li key={question.id}>
                                    <button
                                      type="button"
                                      onClick={() => toggleAsked(question.id)}
                                      className={`w-full text-left rounded-xl border px-3 py-2 text-sm ${
                                        selected ? 'border-blue-500 bg-blue-50 text-blue-950' : 'border-gray-200 text-gray-800'
                                      }`}
                                    >
                                      <span className="block text-[11px] font-bold uppercase tracking-wide mb-1">
                                        {selected ? 'Asking' : 'Ask this'}
                                      </span>
                                      {question.prompt}
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </>
                );
              })()}
            </div>

            <div className="mt-6 space-y-3">
              <h3 className="font-semibold">Rubric · {rubricTotal(draft.rubric, rubric)}/{rubricMax(rubric)}</h3>
              {rubric.map((item) => (
                <label key={item.key} className="flex items-center justify-between gap-3 text-sm">
                  <span>{item.label}</span>
                  <input
                    type="number"
                    min={0}
                    max={item.max}
                    className="w-20 border rounded-lg px-2 py-1"
                    value={draft.rubric?.[item.key] ?? ''}
                    onChange={(event) => {
                      const value = event.target.value === '' ? 0 : Math.min(item.max, Math.max(0, Number(event.target.value)));
                      setDraft({ ...draft, rubric: { ...(draft.rubric || {}), [item.key]: value } });
                    }}
                  />
                </label>
              ))}
            </div>

            <div className="mt-6 space-y-3">
              <h3 className="font-semibold">Committee marks</h3>
              <p className="text-sm text-gray-600">
                Grade each wing they chose, out of {COMMITTEE_MARK_MAX}. Web is graded for everyone.
              </p>
              {(!draft.preference_1_id || !draft.preference_2_id || !draft.preference_3_id) && (
                <p className="text-sm text-amber-800">Set all three wing preferences to grade each committee.</p>
              )}
              {gradeTargets(draft).map((target) => (
                  <label key={target.id} className="flex items-center justify-between gap-3 text-sm">
                    <span>{target.label}</span>
                    <input
                      type="number"
                      min={0}
                      max={COMMITTEE_MARK_MAX}
                      className="w-20 border rounded-lg px-2 py-1"
                      value={draft.committee_scores?.[target.id] ?? ''}
                      onChange={(event) => {
                        const scores = { ...committeeScores(draft.committee_scores) };
                        if (event.target.value === '') delete scores[target.id];
                        else {
                          scores[target.id] = Math.min(
                            COMMITTEE_MARK_MAX,
                            Math.max(0, Math.round(Number(event.target.value) || 0)),
                          );
                        }
                        setDraft({ ...draft, committee_scores: scores });
                      }}
                    />
                  </label>
                ))}
            </div>

            <label className="block mt-6 text-sm">
              <span className="font-semibold">Interview notes</span>
              <textarea
                className="mt-1 w-full border rounded-lg px-3 py-2 min-h-[100px]"
                value={draft.interview_notes || ''}
                onChange={(event) => setDraft({ ...draft, interview_notes: event.target.value })}
              />
            </label>

            <div className="mt-6 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={saveMarks}
                className="px-4 py-2 rounded-xl bg-white border border-gray-300 text-gray-800 text-sm font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save marks'}
              </button>
            </div>

            <div className="mt-4">
              <p className="text-sm font-semibold mb-2">Allot to a wing</p>
              <div className="flex flex-wrap gap-2">
                {[draft.preference_1_id, draft.preference_2_id, draft.preference_3_id]
                  .filter((id, index, list): id is string => Boolean(id) && list.indexOf(id) === index)
                  .map((id) => (
                    <button
                      key={id}
                      type="button"
                      disabled={saving}
                      onClick={() => allot(id)}
                      className="text-xs px-3 py-2 rounded-lg bg-indigo-600 text-white"
                    >
                      Allot · {names[id]}
                    </button>
                  ))}
              </div>
              {!draft.preference_1_id && (
                <p className="text-xs text-amber-700 mt-2">Save three wing preferences before allotting.</p>
              )}
              {draft.selected_committee_id && (
                <p className="text-xs text-emerald-700 mt-2">Currently allotted to {names[draft.selected_committee_id]}.</p>
              )}
              <p className="text-xs text-gray-500 mt-2">
                Allotting does not send mail. Use Send mail to all allotted candidates when the list is ready.
              </p>
              <button
                type="button"
                disabled={saving}
                onClick={() => removeFromHiring(draft)}
                className="mt-3 text-sm font-semibold text-rose-700 disabled:opacity-50"
              >
                Remove from hiring{draft.selected_committee_id ? ' and this wing' : ''}
              </button>
            </div>

            {message && <p className="mt-4 text-sm text-gray-700">{message}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

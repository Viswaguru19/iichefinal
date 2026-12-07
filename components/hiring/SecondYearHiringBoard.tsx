'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import ApplicationFileView from '@/components/hiring/ApplicationFileView';
import { isApplicationEmail } from '@/lib/hiring-application-email';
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
  interview_call?: { date?: string; time?: string; location?: string; sent_at?: string; note?: string } | null;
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

const DEFAULT_CALL_NOTE = 'Please reach 10 minutes early and carry your college ID card.';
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
  const [message, setMessage] = useState('');
  const [callDate, setCallDate] = useState('');
  const [callTime, setCallTime] = useState('');
  const [callLocation, setCallLocation] = useState('');
  const [callNote, setCallNote] = useState(DEFAULT_CALL_NOTE);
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
    const mail = await fetch('/api/hiring/allotment-mail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        applicationId: draft.id,
        email: isApplicationEmail(draft.email) ? draft.email.trim().toLowerCase() : '',
      }),
    });
    const mailBody = await mail.json().catch(() => ({}));
    const wingName = names[committeeId] || 'wing';
    if (mailBody?.sent) {
      setMessage(`Allotted to ${wingName}. Congratulations mail sent with the wing document.`);
    } else {
      setMessage(`Allotted to ${wingName}. ${mailBody?.error || 'Congratulations mail was not sent.'}`);
    }
    onSaved();
  }

  async function sendInterview(ids: string[]) {
    if (!callDate || !callTime || !callLocation.trim()) {
      setMessage('Set the interview date, time, and location first.');
      return;
    }
    const people = applications.filter((app) => ids.includes(app.id));
    const label = people.length === 1 ? people[0]?.name || 'this applicant' : `${people.length} applicants`;
    if (!confirm(`Send the interview call to ${label}?`)) return;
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
        location: callLocation,
        note: callNote,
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
      setDraft({
        ...draft,
        email: emails[draft.id] || draft.email,
        interview_call: {
          date: callDate,
          time: callTime,
          location: callLocation.trim(),
          note: callNote,
          sent_at: new Date().toISOString(),
        },
      });
    }
    const missing = Array.isArray(body.missing) ? body.missing.length : 0;
    const failed = Array.isArray(body.failed) ? body.failed.length : 0;
    const parts = [`Sent ${sent} interview call${sent === 1 ? '' : 's'}.`];
    if (missing) parts.push(`${missing} had no email in the application.`);
    if (failed) parts.push(`${failed} could not be sent.`);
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
                        <li key={person.id}>
                          <button
                            type="button"
                            className="text-sm font-semibold text-emerald-800 hover:underline"
                            onClick={() => openApplicant(person)}
                          >
                            {person.name}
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

      <div className="rounded-2xl border border-white/70 bg-white/90 overflow-x-auto">
        <div className="px-4 py-3 border-b space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-gray-900">
              Ranking {wingId ? `· ${wingNickname(names[wingId] || '')} · preference ${ranks.join(', ')}` : '· all applicants'}
            </h2>
            {wingId && (
              <button type="button" className="text-sm text-teal-700" onClick={() => setWingId(null)}>
                Show everyone
              </button>
            )}
          </div>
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
            {allottedRows.length > 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-2 text-xs font-bold uppercase tracking-wide text-emerald-800 bg-emerald-100">
                  Allotted · {allottedRows.length}
                </td>
              </tr>
            )}
            {renderRows(allottedRows, 1)}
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
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <label className="text-xs text-gray-600">
              Interview date
              <input type="date" className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" value={callDate} onChange={(event) => setCallDate(event.target.value)} />
            </label>
            <label className="text-xs text-gray-600">
              Time
              <input type="time" className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" value={callTime} onChange={(event) => setCallTime(event.target.value)} />
            </label>
            <label className="text-xs text-gray-600 sm:col-span-2">
              Location
              <input className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" value={callLocation} onChange={(event) => setCallLocation(event.target.value)} placeholder="Room or venue" />
            </label>
            <label className="text-xs text-gray-600 sm:col-span-2 lg:col-span-3">
              Details in the mail
              <input className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" value={callNote} onChange={(event) => setCallNote(event.target.value)} />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                disabled={sending || visible.length === 0}
                onClick={() => sendInterview(visible.map((app) => app.id))}
                className="w-full px-3 py-2 rounded-xl bg-indigo-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {sending ? 'Sending…' : `Email ${visible.length} listed`}
              </button>
            </div>
          </div>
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
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => sendInterview([draft.id])}
                  className="px-4 py-2 rounded-xl bg-indigo-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {sending ? 'Sending…' : 'Send interview call'}
                </button>
                {draft.interview_call?.sent_at && (
                  <p className="text-xs text-emerald-700">
                    Last call: {draft.interview_call.date} {draft.interview_call.time} · {draft.interview_call.location}
                  </p>
                )}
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
            </div>

            {message && <p className="mt-4 text-sm text-gray-700">{message}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

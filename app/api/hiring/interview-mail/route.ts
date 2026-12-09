import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isApplicationEmail } from '@/lib/hiring-application-email';
import { emailFromApplicationFile } from '@/lib/hiring-application-file';
import { interviewCallMessage, interviewScheduleError, type InterviewCall } from '@/lib/hiring-interview-mail';
import { sendEmail } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

type AppRow = {
  id: string;
  name?: string | null;
  email?: string | null;
  roll_number?: string | null;
  application_file?: string | null;
  resume?: string | null;
  year_of_study?: string | null;
  preference_1_id?: string | null;
  preference_2_id?: string | null;
  preference_3_id?: string | null;
};

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });

  const { data: allowed } = await supabase.rpc('can_access_hiring', { p_uid: user.id });
  if (allowed !== true) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const ids = Array.isArray(body?.applicationIds) ? body.applicationIds.map((id: unknown) => String(id || '').trim()).filter(Boolean) : [];
  const overrides = (body?.emails && typeof body.emails === 'object' ? body.emails : {}) as Record<string, unknown>;
  const slots = (body?.slots && typeof body.slots === 'object' ? body.slots : {}) as Record<string, { time?: unknown; panel?: unknown }>;
  const minutes = Math.min(120, Math.max(1, Math.round(Number(body?.minutes) || 10)));
  const call: InterviewCall = {
    date: String(body?.date || '').trim(),
    time: String(body?.time || '').trim(),
    location: String(body?.location || '').trim(),
    note: String(body?.note || '').trim(),
    minutes,
  };
  const scheduleError = interviewScheduleError(call);
  if (scheduleError) return NextResponse.json({ error: scheduleError }, { status: 400 });
  if (ids.length === 0) return NextResponse.json({ error: 'Choose at least one applicant' }, { status: 400 });

  const { data: apps, error } = await supabase.from('hiring_applications').select('*').in('id', ids);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const { data: committees } = await supabase.from('committees').select('id, name').eq('type', 'regular');
  const names = Object.fromEntries(((committees || []) as { id: string; name: string }[]).map((row) => [row.id, row.name]));

  const sent: string[] = [];
  const failed: { id: string; name: string; error: string }[] = [];
  const missing: { id: string; name: string }[] = [];

  for (const raw of (apps || []) as AppRow[]) {
    const typed = String(overrides[raw.id] || '').trim().toLowerCase();
    let email = isApplicationEmail(typed)
      ? typed
      : isApplicationEmail(raw.email)
        ? String(raw.email).trim().toLowerCase()
        : '';
    if (!email) {
      email = (await emailFromApplicationFile(raw.application_file || raw.resume)) || '';
    }
    const name = String(raw.name || 'Applicant');
    if (!isApplicationEmail(email)) {
      missing.push({ id: raw.id, name });
      continue;
    }

    const slot = slots[raw.id];
    const time = String(slot?.time || '').trim();
    const panel = Number(slot?.panel);
    if (!/^\d{2}:\d{2}$/.test(time) || !Number.isInteger(panel) || panel < 1 || panel > 8) {
      failed.push({ id: raw.id, name, error: 'No interview slot' });
      continue;
    }
    const personCall: InterviewCall = { ...call, time, panel, minutes, startsAt: call.time };
    const wings = [raw.preference_1_id, raw.preference_2_id, raw.preference_3_id]
      .map((id) => (id ? names[id] : ''))
      .filter(Boolean);
    const message = interviewCallMessage(
      {
        name,
        rollNumber: raw.roll_number,
        wings,
        recruitment: raw.year_of_study === 'AIChE executive' ? 'AIChE executive recruitment' : '2nd year wing recruitment',
      },
      personCall,
    );
    const result = await sendEmail(email, message.subject, message.html, { text: message.text });
    if (!result.success) {
      failed.push({ id: raw.id, name, error: result.error || 'Could not send' });
      continue;
    }
    await supabase
      .from('hiring_applications')
      .update({
        email,
        interview_call: {
          date: call.date,
          time,
          panel,
          minutes,
          location: call.location,
          note: call.note || '',
          sent_at: new Date().toISOString(),
        },
      })
      .eq('id', raw.id);
    sent.push(raw.id);
  }

  return NextResponse.json({ sent, failed, missing });
}

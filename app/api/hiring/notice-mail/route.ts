import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isApplicationEmail } from '@/lib/hiring-application-email';
import { emailFromApplicationFile } from '@/lib/hiring-application-file';
import { sendEmail } from '@/lib/notifications';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fillName(template: string, name: string): string {
  return template.replace(/\{name\}/gi, name);
}

function draftHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });

  const { data: allowed } = await supabase.rpc('can_access_hiring', { p_uid: user.id });
  if (allowed !== true) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const subjectTemplate = String(body?.subject || '').trim();
  const draft = String(body?.draft || '').trim();
  if (!subjectTemplate || !draft) {
    return NextResponse.json({ error: 'Write the subject and the draft before sending.' }, { status: 400 });
  }

  const { data: apps, error } = await supabase
    .from('hiring_applications')
    .select('id, name, email, application_file, resume')
    .is('removed_at', null);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const rows = (apps || []) as {
    id: string;
    name?: string | null;
    email?: string | null;
    application_file?: string | null;
    resume?: string | null;
  }[];
  if (rows.length === 0) return NextResponse.json({ error: 'There are no applicants to mail' }, { status: 400 });

  const sent: string[] = [];
  const failed: { id: string; name: string; error: string }[] = [];
  const missing: { id: string; name: string }[] = [];

  for (const row of rows) {
    let email = isApplicationEmail(row.email) ? String(row.email).trim().toLowerCase() : '';
    if (!email) email = (await emailFromApplicationFile(row.application_file || row.resume)) || '';
    const person = String(row.name || 'Applicant');
    if (!isApplicationEmail(email)) {
      missing.push({ id: row.id, name: person });
      continue;
    }

    const name = String(row.name || 'there');
    const subject = fillName(subjectTemplate, name);
    const text = fillName(draft, name);
    const result = await sendEmail(email, subject, draftHtml(text), { text });
    if (!result.success) {
      failed.push({ id: row.id, name: person, error: result.error || 'Could not send the mail' });
      continue;
    }
    if (!isApplicationEmail(row.email)) {
      await supabase.from('hiring_applications').update({ email }).eq('id', row.id);
    }
    sent.push(row.id);
  }

  return NextResponse.json({ sent: sent.length > 0, sentCount: sent.length, failed, missing });
}

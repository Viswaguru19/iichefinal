import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { CHAPTER_NAME } from '@/lib/chapter';
import { isCurrentOfficePost, officePostLabel } from '@/lib/user-approval';
import { isApplicationEmail } from '@/lib/hiring-application-email';
import { emailFromApplicationFile } from '@/lib/hiring-application-file';
import { wingRosterPdf, type RosterBearer, type RosterWing } from '@/lib/hiring-wing-roster-pdf';
import { sendEmail } from '@/lib/notifications';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });

  const { data: allowed } = await supabase.rpc('can_access_hiring', { p_uid: user.id });
  if (allowed !== true) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

  const contentType = request.headers.get('content-type') || '';
  let sendAll = false;
  let applicationId = '';
  let subjectTemplate = '';
  let draftTemplate = '';
  let yearOfStudy = '';
  let upload: { filename: string; content: Buffer; contentType: string } | null = null;

  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData();
    sendAll = String(form.get('all') || '') === 'true';
    applicationId = String(form.get('applicationId') || '').trim();
    subjectTemplate = String(form.get('subject') || '').trim();
    draftTemplate = String(form.get('draft') || '').trim();
    yearOfStudy = String(form.get('yearOfStudy') || '').trim();
    const uploaded = form.get('file');
    if (uploaded instanceof File && uploaded.size > 0) {
      if (uploaded.size > 8 * 1024 * 1024) {
        return NextResponse.json({ error: 'The file must be 8 MB or smaller.' }, { status: 400 });
      }
      const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
      const type = uploaded.type || 'application/octet-stream';
      if (!allowed.includes(type)) {
        return NextResponse.json({ error: 'Attach a PDF, PNG, JPG or WEBP file.' }, { status: 400 });
      }
      upload = {
        filename: uploaded.name || 'attachment',
        content: Buffer.from(await uploaded.arrayBuffer()),
        contentType: type,
      };
    }
  } else {
    const body = await request.json().catch(() => ({}));
    sendAll = body?.all === true;
    applicationId = String(body?.applicationId || '').trim();
    subjectTemplate = String(body?.subject || '').trim();
    draftTemplate = String(body?.draft || '').trim();
    yearOfStudy = String(body?.yearOfStudy || '').trim();
  }
  if (!sendAll && !applicationId) return NextResponse.json({ error: 'Choose an allotted applicant' }, { status: 400 });

  type AppRow = {
    id: string;
    name?: string | null;
    email?: string | null;
    application_file?: string | null;
    resume?: string | null;
    selected_committee_id?: string | null;
    year_of_study?: string | null;
  };

  let rows: AppRow[] = [];
  if (sendAll) {
    const { data: apps, error } = await supabase
      .from('hiring_applications')
      .select('id, name, email, application_file, resume, selected_committee_id, year_of_study')
      .not('selected_committee_id', 'is', null)
      .is('removed_at', null);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    rows = ((apps || []) as AppRow[]).filter((row) => row.selected_committee_id);
  } else {
    const { data: app, error } = await supabase.from('hiring_applications').select('*').eq('id', applicationId).maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    const row = app as AppRow | null;
    if (!row?.selected_committee_id) return NextResponse.json({ error: 'This applicant is not allotted yet' }, { status: 400 });
    rows = [row];
  }
  if (yearOfStudy) rows = rows.filter((row) => row.year_of_study === yearOfStudy);
  if (rows.length === 0) return NextResponse.json({ error: 'Nobody is allotted yet' }, { status: 400 });

  const [{ data: committees }, { data: members }, { data: bearers }] = await Promise.all([
    supabase.from('committees').select('id, name').eq('type', 'regular').eq('active', true).order('name'),
    supabase
      .from('committee_members')
      .select('committee_id, position, profiles(name)')
      .neq('committee_id', '00000000-0000-0000-0000-000000000001'),
    supabase.from('profiles').select('name, executive_role').not('executive_role', 'is', null).order('executive_role'),
  ]);

  const committeeNames = Object.fromEntries(
    ((committees || []) as { id: string; name: string }[]).map((committee) => [committee.id, committee.name]),
  );
  const byWing = new Map<string, RosterWing>();
  for (const committee of (committees || []) as { id: string; name: string }[]) {
    byWing.set(committee.id, { name: committee.name, people: [] });
  }
  for (const member of (members || []) as {
    committee_id: string;
    position: string;
    profiles: { name?: string | null } | { name?: string | null }[] | null;
  }[]) {
    const group = byWing.get(member.committee_id);
    if (!group) continue;
    const profile = Array.isArray(member.profiles) ? member.profiles[0] : member.profiles;
    group.people.push({ name: profile?.name || 'Member', position: member.position || 'member' });
  }

  const officeBearers: RosterBearer[] = ((bearers || []) as { name?: string | null; executive_role?: string | null }[])
    .filter((person) => isCurrentOfficePost(person.executive_role))
    .map((person) => ({ name: person.name || 'Office bearer', role: officePostLabel(person.executive_role) }));

  const useCustomDraft = Boolean(subjectTemplate && draftTemplate);
  const pdf = useCustomDraft ? null : await wingRosterPdf({ bearers: officeBearers, wings: [...byWing.values()] });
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

    const wingName = committeeNames[row.selected_committee_id || ''] || 'your wing';
    const name = String(row.name || 'there');
    const fill = (template: string) =>
      template.replace(/\{name\}/gi, name).replace(/\{wing\}/gi, wingName);
    const roleLine =
      row.year_of_study === 'AIChE executive'
        ? `You are allotted to ${wingName} as an AIChE executive.`
        : `You are allotted to ${wingName} as an IIChE associate.`;
    const subject = useCustomDraft ? fill(subjectTemplate) : `Allotted to ${wingName}`;
    const text = useCustomDraft
      ? fill(draftTemplate)
      : [
          `Hello ${name},`,
          '',
          roleLine,
          ...(upload || pdf ? ['', 'The attached file has the details.'] : []),
          '',
          CHAPTER_NAME,
        ].join('\n');
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#222;">${text
      .split(/\n{2,}/)
      .map((paragraph) => `<p>${paragraph.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`)
      .join('')}</body></html>`;
    const attachment = upload
      ? [{ filename: upload.filename, content: upload.content, contentType: upload.contentType }]
      : pdf
        ? [{ filename: 'wing-members.pdf', content: pdf, contentType: 'application/pdf' }]
        : undefined;
    const result = await sendEmail(email, subject, html, {
      text,
      transactional: true,
      attachments: attachment,
    });
    if (!result.success) {
      failed.push({ id: row.id, name: person, error: result.error || 'Could not send the congratulations mail' });
      continue;
    }
    if (!isApplicationEmail(row.email)) {
      await supabase.from('hiring_applications').update({ email }).eq('id', row.id);
    }
    sent.push(row.id);
  }

  if (!sendAll && sent.length === 0) {
    const reason = missing[0]
      ? 'Allotted, but no email was found for the congratulations mail.'
      : failed[0]?.error || 'Could not send the congratulations mail';
    return NextResponse.json({ sent: false, error: reason, missing, failed });
  }

  return NextResponse.json({
    sent: sent.length > 0,
    sentCount: sent.length,
    sentIds: sent,
    failed,
    missing,
  });
}

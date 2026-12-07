import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isApplicationEmail } from '@/lib/hiring-application-email';
import { emailFromApplicationFile } from '@/lib/hiring-application-file';

export const dynamic = 'force-dynamic';

async function hiringManager() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, allowed: false, status: 401 as const };
  const { data } = await supabase.rpc('can_access_hiring', { p_uid: user.id });
  return { supabase, allowed: data === true, status: 403 as const };
}

export async function POST() {
  const { supabase, allowed, status } = await hiringManager();
  if (!allowed) return NextResponse.json({ error: status === 401 ? 'Sign in required' : 'Not allowed' }, { status });

  const { data: apps, error } = await supabase
    .from('hiring_applications')
    .select('id, email, application_file, resume');
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const emails: Record<string, string> = {};
  for (const app of apps || []) {
    const row = app as { id: string; email?: string | null; application_file?: string | null; resume?: string | null };
    if (isApplicationEmail(row.email)) {
      emails[row.id] = String(row.email).trim().toLowerCase();
      continue;
    }
    const found = await emailFromApplicationFile(row.application_file || row.resume);
    if (!found) continue;
    const { error: updateError } = await supabase.from('hiring_applications').update({ email: found }).eq('id', row.id);
    if (!updateError) emails[row.id] = found;
  }

  return NextResponse.json({ emails });
}

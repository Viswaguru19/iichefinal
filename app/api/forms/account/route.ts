import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_PASSWORD_LENGTH = 8;

// Best-effort throttle per IP (per server instance).
const hits = new Map<string, { n: number; reset: number }>();
function throttled(ip: string): boolean {
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || rec.reset < now) {
    hits.set(ip, { n: 1, reset: now + 60 * 60 * 1000 });
    return false;
  }
  rec.n += 1;
  return rec.n > 20;
}

/**
 * Creates the login for a form that asks for a password (forms with settings.require_account).
 * The password is never written to the form response; it only becomes the account's password.
 */
export async function POST(req: Request) {
  const ip = (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  if (throttled(ip)) {
    return NextResponse.json({ error: 'Too many attempts. Please try again later.' }, { status: 429 });
  }

  let body: { formId?: string; email?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
  const formId = String(body.formId || '');
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!UUID_RE.test(formId)) return NextResponse.json({ error: 'Invalid form' }, { status: 400 });
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: 'Enter a valid email address' }, { status: 400 });
  if (password.length < MIN_PASSWORD_LENGTH) {
    return NextResponse.json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` }, { status: 400 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'Account creation is not configured on this server' }, { status: 500 });
  }

  const { data: form } = await admin.from('forms').select('fields, settings').eq('id', formId).maybeSingle();
  const hasPasswordField =
    Array.isArray(form?.fields) && (form!.fields as Array<{ field_type?: string }>).some((f) => f.field_type === 'password');
  if (!form || !hasPasswordField || (form.settings as Record<string, unknown> | null)?.require_account !== true) {
    return NextResponse.json({ error: 'This form does not create accounts' }, { status: 400 });
  }

  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { source: 'form_registration' },
  });
  if (error) {
    const msg = String(error.message || '').toLowerCase();
    if (msg.includes('already') || msg.includes('registered') || (error as { status?: number }).status === 422) {
      return NextResponse.json(
        {
          error:
            'This email already has an account. Enter the password you set before, or register with a different email.',
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: error.message || 'Could not create your account' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

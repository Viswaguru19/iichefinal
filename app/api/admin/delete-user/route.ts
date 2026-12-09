import { createClient as createServerClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';

/** Removes a member login. The database function does the delete, so the app server does not need a service-role key. */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const userId = body?.userId as string | undefined;
    if (!userId || typeof userId !== 'string') {
      return NextResponse.json({ error: 'userId is required' }, { status: 400 });
    }

    const supabase = await createServerClient();
    const {
      data: { user },
      error: sessionError,
    } = await supabase.auth.getUser();
    if (sessionError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data, error } = await supabase.rpc('admin_delete_member', { p_user_id: userId });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const result = (data || {}) as { ok?: boolean; error?: string };
    if (!result.ok) {
      const message = result.error || 'Could not delete this member';
      const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : message === 'User not found' ? 404 : 400;
      return NextResponse.json({ error: message }, { status });
    }

    return NextResponse.json({ success: true });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

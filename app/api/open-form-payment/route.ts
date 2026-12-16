import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { tryCreateAdminClient } from '@/lib/supabase/admin';
import { getRazorpayCredentials } from '@/lib/razorpay-server';

type RazorpayPayment = {
  id?: string;
  order_id?: string;
  amount?: number;
  status?: string;
  email?: string;
  created_at?: number;
};

type RazorpayOrder = { notes?: { form_id?: string } };

async function razorpayGet<T>(path: string, keyId: string, keySecret: string): Promise<T | null> {
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const res = await fetch(`https://api.razorpay.com/v1/${path}`, {
    headers: { Authorization: `Basic ${auth}` },
    cache: 'no-store',
  });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

/** Saves a captured Razorpay payment the portal missed, then returns it so submit does not charge again. */
async function rememberCapturedPayment(formId: string, email: string) {
  const creds = getRazorpayCredentials();
  const admin = tryCreateAdminClient();
  if (!creds || !admin) return;

  const supabase = await createClient();
  const { data: fee } = await supabase.rpc('form_fee_paise', { p_form_id: formId });
  const feePaise = Number(fee) || 0;
  if (feePaise < 100) return;

  const listed = await razorpayGet<{ items?: RazorpayPayment[] }>(
    'payments?count=20',
    creds.keyId,
    creds.keySecret,
  );
  const cutoff = Math.floor(Date.now() / 1000) - 60 * 60 * 24;
  const recent = (listed?.items || []).filter(
    (pay) => pay.status === 'captured' && pay.id && pay.order_id && Number(pay.created_at || 0) >= cutoff,
  );

  const { data: formRow } = await admin.from('forms').select('event_id').eq('id', formId).maybeSingle();
  for (const pay of recent) {
    const order = await razorpayGet<RazorpayOrder>(`orders/${pay.order_id}`, creds.keyId, creds.keySecret);
    if (String(order?.notes?.form_id || '') !== formId) continue;
    const amount = Number(pay.amount) || 0;
    if (amount < feePaise) continue;
    const payer = String(pay.email || email || '').trim().toLowerCase() || null;
    await admin.from('form_payments').upsert(
      {
        form_id: formId,
        event_id: formRow?.event_id ?? null,
        razorpay_order_id: pay.order_id,
        razorpay_payment_id: pay.id,
        amount_paise: amount,
        payer_email: payer,
        status: 'paid',
      },
      { onConflict: 'razorpay_payment_id' },
    );
  }
}

/** Returns a captured payment already saved for this form, so submit does not charge again. */
export async function POST(request: NextRequest) {
  let body: { formId?: string; email?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const formId = String(body.formId || '').trim();
  if (!formId) {
    return NextResponse.json({ error: 'formId is required' }, { status: 400 });
  }
  const email = String(body.email || '');

  try {
    await rememberCapturedPayment(formId, email);
  } catch (err) {
    console.error('[open-form-payment] remember', err);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('open_form_payment', {
    p_form_id: formId,
    p_email: email,
  });
  if (error) {
    console.error('[open-form-payment]', error);
    return NextResponse.json({ payment_record_id: null, payment_id: null });
  }
  const row = (data || {}) as { payment_record_id?: string; payment_id?: string };
  return NextResponse.json({
    payment_record_id: row.payment_record_id || null,
    payment_id: row.payment_id || null,
  });
}

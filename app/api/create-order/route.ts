import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  RAZORPAY_MIN_AMOUNT_PAISE,
  createRazorpayClient,
  getRazorpayCredentials,
  razorpayErrorMessage,
  razorpayErrorStatus,
} from '@/lib/razorpay-server';

/** Creates a Razorpay order for a paid registration form; the amount always comes from the form's event fee. */
export async function POST(request: NextRequest) {
  let body: { formId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const formId = String(body.formId || '').trim();
  if (!formId) {
    return NextResponse.json({ error: 'formId is required' }, { status: 400 });
  }

  const razorpay = createRazorpayClient();
  const creds = getRazorpayCredentials();
  if (!razorpay || !creds) {
    return NextResponse.json({ error: 'Online payment is not configured' }, { status: 500 });
  }

  const supabase = await createClient();
  const { data: amount, error: feeError } = await supabase.rpc('form_fee_paise', { p_form_id: formId });
  if (feeError) {
    return NextResponse.json({ error: 'Could not read the registration fee' }, { status: 500 });
  }
  const amountPaise = Number(amount) || 0;
  if (amountPaise < RAZORPAY_MIN_AMOUNT_PAISE) {
    return NextResponse.json(
      { error: 'This form has no registration fee of at least ₹1 to collect' },
      { status: 400 },
    );
  }

  try {
    const order = await razorpay.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: `form_${formId.slice(0, 8)}_${Date.now()}`,
      notes: { form_id: formId },
    });
    return NextResponse.json({
      order_id: order.id,
      amount: Number(order.amount),
      currency: order.currency || 'INR',
      key_id: creds.keyId,
    });
  } catch (err) {
    console.error('[create-order]', err);
    return NextResponse.json({ error: razorpayErrorMessage(err) }, { status: razorpayErrorStatus(err) });
  }
}

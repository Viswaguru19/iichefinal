import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { tryCreateAdminClient } from '@/lib/supabase/admin';
import {
  createRazorpayClient,
  formPaymentAttestation,
  getRazorpayCredentials,
  isValidRazorpaySignature,
  razorpayErrorMessage,
  razorpayErrorStatus,
} from '@/lib/razorpay-server';

/** Verifies a Standard Checkout payment and records it against the form; returns the payment record id for submission. */
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
  }

  const orderId = String(body.razorpay_order_id || '');
  const paymentId = String(body.razorpay_payment_id || '');
  const signature = String(body.razorpay_signature || '');
  const formId = String(body.formId || '');
  if (!orderId || !paymentId || !signature || !formId) {
    return NextResponse.json(
      { success: false, error: 'razorpay_order_id, razorpay_payment_id, razorpay_signature and formId are required' },
      { status: 400 },
    );
  }

  const creds = getRazorpayCredentials();
  const razorpay = createRazorpayClient();
  if (!creds || !razorpay) {
    return NextResponse.json({ success: false, error: 'Online payment is not configured' }, { status: 500 });
  }

  if (!isValidRazorpaySignature(orderId, paymentId, signature, creds.keySecret)) {
    return NextResponse.json({ success: false, error: 'Payment signature mismatch' }, { status: 400 });
  }

  let amountPaise: number;
  try {
    const order = await razorpay.orders.fetch(orderId);
    if (String(order.notes?.form_id || '') !== formId) {
      return NextResponse.json({ success: false, error: 'This payment belongs to a different form' }, { status: 400 });
    }
    amountPaise = Number(order.amount);
  } catch (err) {
    console.error('[verify-payment] order fetch', err);
    return NextResponse.json(
      { success: false, error: razorpayErrorMessage(err) },
      { status: razorpayErrorStatus(err) },
    );
  }

  const supabase = await createClient();
  const { data: fee } = await supabase.rpc('form_fee_paise', { p_form_id: formId });
  const feePaise = Number(fee) || 0;
  if (feePaise <= 0 || amountPaise < feePaise) {
    return NextResponse.json(
      { success: false, error: 'Payment amount does not match the registration fee' },
      { status: 400 },
    );
  }

  const payerEmail = String(body.email || '').trim().toLowerCase() || null;
  const admin = tryCreateAdminClient();
  if (admin) {
    const { data: formRow } = await admin.from('forms').select('event_id').eq('id', formId).maybeSingle();
    const { data: saved, error: insertError } = await admin
      .from('form_payments')
      .upsert(
        {
          form_id: formId,
          event_id: formRow?.event_id ?? null,
          razorpay_order_id: orderId,
          razorpay_payment_id: paymentId,
          amount_paise: amountPaise,
          payer_email: payerEmail,
          status: 'paid',
        },
        { onConflict: 'razorpay_payment_id' },
      )
      .select('id, form_id')
      .single();
    if (!insertError && saved?.id && saved.form_id === formId) {
      return NextResponse.json({ success: true, payment_record_id: saved.id, payment_id: paymentId });
    }
    console.error('[verify-payment] admin insert', insertError);
  }

  const { data: paymentRecordId, error } = await supabase.rpc('record_form_payment', {
    p_form_id: formId,
    p_order_id: orderId,
    p_payment_id: paymentId,
    p_amount_paise: amountPaise,
    p_attestation: formPaymentAttestation(formId, orderId, paymentId, amountPaise, creds.keySecret),
  });
  if (error || !paymentRecordId) {
    console.error('[verify-payment] record', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Could not record the payment' },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true, payment_record_id: paymentRecordId, payment_id: paymentId });
}

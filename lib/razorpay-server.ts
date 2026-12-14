import crypto from 'crypto';
import Razorpay from 'razorpay';

export const RAZORPAY_MIN_AMOUNT_PAISE = 100;

export function getRazorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return { keyId, keySecret };
}

export function createRazorpayClient() {
  const creds = getRazorpayCredentials();
  if (!creds) return null;
  return new Razorpay({ key_id: creds.keyId, key_secret: creds.keySecret });
}

function hmacHex(payload: string, secret: string) {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function safeEqualHex(a: string, b: string) {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/** Razorpay Standard Checkout signature: HMAC-SHA256(order_id + "|" + payment_id, key secret). */
export function isValidRazorpaySignature(orderId: string, paymentId: string, signature: string, keySecret: string) {
  return safeEqualHex(hmacHex(`${orderId}|${paymentId}`, keySecret), signature);
}

/** Proof for `record_form_payment` that this server verified the payment; the database recomputes it from Vault. */
export function formPaymentAttestation(formId: string, orderId: string, paymentId: string, amountPaise: number, keySecret: string) {
  return hmacHex(`${formId}|${orderId}|${paymentId}|${amountPaise}`, keySecret);
}

/** Razorpay SDK errors carry the HTTP status from their API. */
export function razorpayErrorStatus(err: unknown): number {
  const status = Number((err as { statusCode?: number })?.statusCode);
  return status === 401 ? 401 : 500;
}

export function razorpayErrorMessage(err: unknown): string {
  const e = err as { error?: { description?: string }; message?: string };
  return e?.error?.description || e?.message || 'Razorpay request failed';
}

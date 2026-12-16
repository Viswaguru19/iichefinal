/** Browser side of Razorpay Standard Checkout. The key secret never reaches this file. */

export const FORM_PAYMENT_META_KEY = '__payment';

export class CheckoutCancelledError extends Error {
  constructor() {
    super('Payment was cancelled');
    this.name = 'CheckoutCancelledError';
  }
}

export type VerifiedFormPayment = { paymentRecordId: string; paymentId: string };

type RazorpayHandlerResponse = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

type RazorpayFailedEvent = { error?: { description?: string } };

type RazorpayInstance = {
  open: () => void;
  on: (event: 'payment.failed', cb: (e: RazorpayFailedEvent) => void) => void;
};

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Razorpay?: new (options: Record<string, any>) => RazorpayInstance;
  }
}

const CHECKOUT_SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';

function loadCheckoutScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SCRIPT}"]`);
    const script = existing || document.createElement('script');
    script.addEventListener('load', () => resolve(true));
    script.addEventListener('error', () => resolve(false));
    if (!existing) {
      script.src = CHECKOUT_SCRIPT;
      script.async = true;
      document.body.appendChild(script);
    }
  });
}

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Payment request failed');
  return data;
}

/**
 * Creates the order, opens the Razorpay modal, and verifies the result on the server.
 * Resolves only after the signature check passes; rejects with CheckoutCancelledError when the user closes the modal.
 */
export async function payForForm(args: {
  formId: string;
  title: string;
  description?: string;
  prefill?: { name?: string; email?: string; contact?: string };
  onPaymentFailed?: (message: string) => void;
}): Promise<VerifiedFormPayment> {
  const existing = await postJson('/api/open-form-payment', {
    formId: args.formId,
    email: args.prefill?.email || '',
  });
  if (existing?.payment_record_id && existing?.payment_id) {
    return { paymentRecordId: existing.payment_record_id, paymentId: existing.payment_id };
  }

  const order = await postJson('/api/create-order', { formId: args.formId });
  const keyId = String(order.key_id || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '');
  const amount = Math.round(Number(order.amount));
  if (!keyId || !order.order_id || !Number.isFinite(amount) || amount < 100) {
    throw new Error('Payment could not be started. Try again in a moment.');
  }

  if (!(await loadCheckoutScript()) || !window.Razorpay) {
    throw new Error('Could not load the payment window. Check your connection and try again.');
  }
  const RazorpayCheckout = window.Razorpay;

  return new Promise<VerifiedFormPayment>((resolve, reject) => {
    let paid = false;
    const rzp = new RazorpayCheckout({
      key: keyId,
      order_id: order.order_id,
      name: args.title,
      description: args.description || 'Registration fee',
      prefill: args.prefill,
      theme: { color: '#7c3aed' },
      handler: async (response: RazorpayHandlerResponse) => {
        paid = true;
        try {
          const verified = await postJson('/api/verify-payment', {
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
            formId: args.formId,
            email: args.prefill?.email || '',
          });
          resolve({ paymentRecordId: verified.payment_record_id, paymentId: verified.payment_id });
        } catch (err) {
          reject(err);
        }
      },
      modal: {
        ondismiss: () => {
          if (!paid) reject(new CheckoutCancelledError());
        },
      },
    });
    rzp.on('payment.failed', (e) => {
      args.onPaymentFailed?.(e?.error?.description || 'Payment failed. You can try again.');
    });
    rzp.open();
  });
}

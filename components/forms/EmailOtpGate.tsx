'use client';

import { useEffect, useState } from 'react';
import { Mail, ShieldCheck } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_SECONDS = 30;

function friendlyError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('rate') || m.includes('security purposes')) return 'Too many attempts. Please wait a minute and try again.';
  if (m.includes('expired') || m.includes('invalid')) return 'That code is incorrect or has expired. Check the latest email or request a new code.';
  return message;
}

type Props = {
  /** Called once the code is accepted; the browser now holds a session for this email. */
  onVerified: (user: User) => void | Promise<void>;
};

export default function EmailOtpGate({ onVerified }: Props) {
  const supabase = createClient();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendCode = async () => {
    const clean = email.trim().toLowerCase();
    if (!EMAIL_RE.test(clean)) {
      setError('Enter a valid email address.');
      return;
    }
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.signInWithOtp({ email: clean, options: { shouldCreateUser: true } });
    setBusy(false);
    if (err) {
      setError(friendlyError(err.message));
      return;
    }
    setEmail(clean);
    setCode('');
    setStep('code');
    setCooldown(RESEND_SECONDS);
  };

  const verify = async () => {
    const token = code.replace(/\s/g, '');
    if (token.length < 6) {
      setError('Enter the 6-digit code from your email.');
      return;
    }
    setBusy(true);
    setError('');
    const { data, error: err } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
    setBusy(false);
    if (err || !data.user) {
      setError(friendlyError(err?.message || 'Could not verify the code.'));
      return;
    }
    onVerified(data.user);
  };

  return (
    <div className="premium-panel rounded-3xl p-6 sm:p-8">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-violet-600">
          <Mail className="h-5 w-5" />
        </span>
        <div>
          <h2 className="text-lg font-bold text-gray-900">Verify your email to start</h2>
          <p className="mt-0.5 text-sm text-gray-500">
            We send a 6-digit code to your email. It also unlocks your team dashboard after you register.
          </p>
        </div>
      </div>

      {step === 'email' ? (
        <form
          className="mt-6 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void sendCode();
          }}
        >
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-2xl border-2 border-gray-200 bg-white/60 px-4 py-3 text-gray-800 outline-none transition-colors placeholder-gray-300 focus:border-violet-500"
          />
          <button
            type="submit"
            disabled={busy}
            className="btn-gradient-purple w-full rounded-2xl px-6 py-3 text-sm font-bold disabled:opacity-60"
          >
            {busy ? 'Sending code…' : 'Send code'}
          </button>
        </form>
      ) : (
        <form
          className="mt-6 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <p className="text-sm text-gray-600">
            Code sent to <span className="font-semibold text-gray-900">{email}</span>
          </p>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="123456"
            className="w-full rounded-2xl border-2 border-gray-200 bg-white/60 px-4 py-3 text-center text-2xl font-bold tracking-[0.4em] text-gray-800 outline-none transition-colors placeholder-gray-300 focus:border-violet-500"
          />
          <button
            type="submit"
            disabled={busy}
            className="btn-gradient-purple flex w-full items-center justify-center gap-2 rounded-2xl px-6 py-3 text-sm font-bold disabled:opacity-60"
          >
            <ShieldCheck className="h-4 w-4" />
            {busy ? 'Verifying…' : 'Verify and continue'}
          </button>
          <div className="flex items-center justify-between text-sm">
            <button
              type="button"
              onClick={() => {
                setStep('email');
                setError('');
              }}
              className="text-gray-500 transition-colors hover:text-gray-700"
            >
              Change email
            </button>
            <button
              type="button"
              disabled={cooldown > 0 || busy}
              onClick={() => void sendCode()}
              className="font-semibold text-violet-600 transition-colors hover:text-violet-700 disabled:text-gray-300"
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
            </button>
          </div>
        </form>
      )}

      {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}

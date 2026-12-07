const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

export function isApplicationEmail(value?: string | null): boolean {
  const email = String(value || '').trim();
  return /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(email);
}

function isPlaceholderEmail(email: string): boolean {
  return /example\.|yourname|name@|email@domain|test@test/i.test(email);
}

/** Prefer the address written beside an Email label. Fall back to the first real address in the file. */
export function findApplicationEmail(text: string): string | null {
  const lines = String(text || '').split(/\r?\n/);
  for (const line of lines) {
    if (!/e-?mail/i.test(line)) continue;
    const found = line.match(EMAIL_PATTERN) || [];
    const email = found.find((item) => !isPlaceholderEmail(item));
    if (email) return email.toLowerCase();
  }
  const all = String(text || '').match(EMAIL_PATTERN) || [];
  const email = all.find((item) => !isPlaceholderEmail(item));
  return email ? email.toLowerCase() : null;
}

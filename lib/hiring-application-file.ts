import { findApplicationEmail } from '@/lib/hiring-application-email';

function storagePublicUrl(path: string): string {
  const raw = String(path || '').trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  const base = String(process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const encoded = raw.split('/').map((part) => encodeURIComponent(part)).join('/');
  return `${base}/storage/v1/object/public/documents/${encoded}`;
}

export async function readApplicationText(path?: string | null): Promise<string> {
  const raw = String(path || '').trim();
  if (!raw) return '';
  const response = await fetch(storagePublicUrl(raw));
  if (!response.ok) return '';
  const buffer = Buffer.from(await response.arrayBuffer());
  const lower = raw.toLowerCase();
  if (lower.endsWith('.docx') || lower.includes('wordprocessingml')) {
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    return result.value || '';
  }
  if (lower.endsWith('.pdf') || lower.includes('.pdf')) {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const extracted = await extractText(pdf, { mergePages: true });
    return Array.isArray(extracted.text) ? extracted.text.join('\n') : String(extracted.text || '');
  }
  return '';
}

export async function emailFromApplicationFile(path?: string | null): Promise<string | null> {
  const text = await readApplicationText(path);
  return findApplicationEmail(text);
}

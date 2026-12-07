'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

function fileUrl(path?: string | null) {
  const raw = String(path || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  return createClient().storage.from('documents').getPublicUrl(raw).data.publicUrl;
}

type Kind = 'pdf' | 'image' | 'doc' | 'missing';

export default function ApplicationFileView({ path }: { path?: string | null }) {
  const url = fileUrl(path);
  const [kind, setKind] = useState<Kind | null>(null);
  const [blobUrl, setBlobUrl] = useState('');
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!url) {
      setKind('missing');
      return;
    }
    let cancelled = false;
    let objectUrl = '';
    setKind(null);
    setError('');
    setHtml('');
    setBlobUrl('');

    (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error('Could not open the application file.');
        const blob = await response.blob();
        const lower = String(path || url).toLowerCase();
        const type = blob.type.toLowerCase();
        if (lower.endsWith('.pdf') || type.includes('pdf')) {
          objectUrl = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
          if (cancelled) return;
          setBlobUrl(objectUrl);
          setKind('pdf');
          return;
        }
        if (/\.(png|jpe?g|webp|gif)$/.test(lower) || type.startsWith('image/')) {
          objectUrl = URL.createObjectURL(blob);
          if (cancelled) return;
          setBlobUrl(objectUrl);
          setKind('image');
          return;
        }
        if (lower.endsWith('.docx') || type.includes('wordprocessingml')) {
          const mammoth = await import('mammoth');
          const result = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
          if (cancelled) return;
          setHtml(result.value || '<p>This document has no readable text.</p>');
          setKind('doc');
          return;
        }
        if (cancelled) return;
        setError('This file type cannot be shown here.');
        setKind('missing');
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not open the application file.');
        setKind('missing');
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, url]);

  if (!url) return null;

  return (
    <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 overflow-hidden">
      <p className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500 border-b border-gray-200">
        Application
      </p>
      {kind === null && <p className="p-4 text-sm text-gray-500">Opening application…</p>}
      {kind === 'pdf' && blobUrl && (
        <iframe title="Application" src={blobUrl} className="w-full h-[70vh] bg-white" />
      )}
      {kind === 'image' && blobUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={blobUrl} alt="Application" className="w-full max-h-[70vh] object-contain bg-white" />
      )}
      {kind === 'doc' && (
        <div
          className="bg-white p-4 h-[70vh] overflow-y-auto text-sm leading-relaxed text-gray-800 [&_p]:mb-3 [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-5 [&_table]:w-full [&_td]:border [&_td]:border-gray-200 [&_td]:p-1 [&_h1]:text-lg [&_h1]:font-bold [&_h2]:font-semibold"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
      {error && <p className="p-4 text-sm text-amber-800">{error}</p>}
    </div>
  );
}

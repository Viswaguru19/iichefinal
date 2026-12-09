'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import PageHeader from '@/components/PageHeader';
import PortalLoadingScreen from '@/components/PortalLoadingScreen';
import DashboardAtmosphere from '@/components/react-bits/DashboardAtmosphere';
import { formatPortalDate } from '@/lib/portal-date';

type Notice = {
  id: string;
  title: string;
  body: string;
  author_id: string;
  author_role: string;
  created_at: string;
  author?: { name?: string | null } | { name?: string | null }[] | null;
};

function authorName(notice: Notice): string {
  const author = Array.isArray(notice.author) ? notice.author[0] : notice.author;
  return author?.name || 'Member';
}

export default function NoticeBoardPage({ embedded = false }: { embedded?: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [canPost, setCanPost] = useState(false);
  const [canRemoveAny, setCanRemoveAny] = useState(false);
  const [userId, setUserId] = useState('');
  const [notices, setNotices] = useState<Notice[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [message, setMessage] = useState('');

  async function load() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      router.push('/login');
      return;
    }
    setUserId(user.id);
    const [{ data: profile }, { data: allowed }, { data: rows }] = await Promise.all([
      supabase.from('profiles').select('is_faculty, is_admin').eq('id', user.id).maybeSingle(),
      supabase.rpc('can_post_chapter_notice', { p_uid: user.id }),
      supabase
        .from('chapter_notices')
        .select('id, title, body, author_id, author_role, created_at, author:profiles!chapter_notices_author_id_fkey(name)')
        .order('created_at', { ascending: false }),
    ]);
    const person = profile as { is_faculty?: boolean; is_admin?: boolean } | null;
    setCanPost(allowed === true);
    setCanRemoveAny(!!person?.is_faculty || !!person?.is_admin);
    setNotices((rows || []) as Notice[]);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function postNotice() {
    const nextTitle = title.trim();
    const nextBody = body.trim();
    if (!nextTitle || !nextBody) {
      setMessage('Write a title and the message.');
      return;
    }
    setPosting(true);
    setMessage('');
    const { error } = await supabase.from('chapter_notices').insert({
      title: nextTitle,
      body: nextBody,
      author_id: userId,
      author_role: '',
    });
    setPosting(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setTitle('');
    setBody('');
    await load();
  }

  async function removeNotice(id: string) {
    if (!window.confirm('Remove this notice from the board?')) return;
    const { error } = await supabase.from('chapter_notices').delete().eq('id', id);
    if (error) {
      setMessage(error.message);
      return;
    }
    setNotices((current) => current.filter((notice) => notice.id !== id));
  }

  const board = (
    <div className={embedded ? 'contents' : 'space-y-4'}>
      {loading ? (
        <div className="premium-panel rounded-2xl p-6 text-sm text-gray-500 md:[grid-area:notice-post]">Loading the notice board…</div>
      ) : (
        <>
        {embedded ? null : (
          <p className="text-sm text-gray-600">
            Messages posted by the HOD, faculty, and office bearers.
          </p>
        )}
        {canPost && (
          <div className={`premium-panel rounded-2xl p-4 space-y-2 h-full flex flex-col ${embedded ? 'md:[grid-area:notice-post]' : ''}`}>
            <h2 className="font-bold text-gray-900">Post a notice</h2>
            <input
              className="w-full border rounded-lg px-3 py-2 text-sm"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Title"
            />
            <textarea
              className={`w-full border rounded-lg px-3 py-2 text-sm flex-1 ${embedded ? 'min-h-[7rem]' : 'min-h-[120px]'}`}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Write the message"
            />
            <button
              type="button"
              disabled={posting}
              onClick={postNotice}
              className="self-start px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold disabled:opacity-50"
            >
              {posting ? 'Posting…' : 'Post notice'}
            </button>
          </div>
        )}
        {message && <p className="text-sm text-gray-700">{message}</p>}
        {notices.length === 0 ? (
          <div className={`premium-panel rounded-2xl p-6 text-sm text-gray-500 h-full ${embedded ? 'md:[grid-area:notice-list]' : ''}`}>No notices yet.</div>
        ) : (
          <ul className={`space-y-3 h-full ${embedded ? 'md:[grid-area:notice-list]' : ''}`}>
            {notices.map((notice) => (
              <li key={notice.id} className="premium-panel rounded-2xl p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-700">{notice.author_role}</p>
                    <h2 className="font-bold text-gray-900 mt-1">{notice.title}</h2>
                    <p className="text-xs text-gray-500 mt-1">
                      {authorName(notice)} · {formatPortalDate(notice.created_at)}
                    </p>
                  </div>
                  {(notice.author_id === userId || canRemoveAny) && (
                    <button type="button" className="text-sm text-rose-700 shrink-0" onClick={() => removeNotice(notice.id)}>
                      Remove
                    </button>
                  )}
                </div>
                <p className="text-sm text-gray-800 mt-3 whitespace-pre-wrap">{notice.body}</p>
              </li>
            ))}
          </ul>
        )}
        </>
      )}
    </div>
  );

  if (embedded) return board;

  return (
    <div className="min-h-screen bg-mesh relative overflow-hidden">
      <DashboardAtmosphere />
      <PageHeader title="Notice board" gradientTitle />
      <main className="max-w-3xl mx-auto px-3 sm:px-6 py-6 relative z-10">{board}</main>
    </div>
  );
}

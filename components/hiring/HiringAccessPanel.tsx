'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type Member = { id: string; name: string; email: string | null };

export default function HiringAccessPanel() {
  const supabase = useMemo(() => createClient(), []);
  const [members, setMembers] = useState<Member[]>([]);
  const [allowed, setAllowed] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [{ data: people }, { data: grants }] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, name, email, approved, hiring_portal_only, role')
          .order('name'),
        supabase.from('hiring_editors').select('user_id'),
      ]);
      if (cancelled) return;
      const portal = ((people || []) as {
        id: string;
        name?: string | null;
        email?: string | null;
        approved?: boolean | null;
        hiring_portal_only?: boolean | null;
        role?: string | null;
      }[]).filter((person) => {
        if (person.hiring_portal_only) return false;
        const role = String(person.role || '');
        return person.approved === true || role === 'super_admin' || role === 'admin' || role === 'secretary';
      });
      setMembers(portal.map((person) => ({ id: person.id, name: person.name || 'Member', email: person.email || null })));
      setAllowed(new Set(((grants || []) as { user_id: string }[]).map((row) => row.user_id)));
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const shown = members.filter((member) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return allowed.has(member.id);
    return `${member.name} ${member.email || ''}`.toLowerCase().includes(needle);
  });

  async function toggle(member: Member) {
    const on = allowed.has(member.id);
    setMessage('');
    const next = new Set(allowed);
    if (on) {
      const { error } = await supabase.from('hiring_editors').delete().eq('user_id', member.id);
      if (error) {
        setMessage(error.message);
        return;
      }
      next.delete(member.id);
    } else {
      const { data: userData } = await supabase.auth.getUser();
      const { error } = await supabase.from('hiring_editors').insert({
        user_id: member.id,
        granted_by: userData.user?.id || null,
      });
      if (error) {
        setMessage(error.message);
        return;
      }
      next.add(member.id);
    }
    setAllowed(next);
  }

  return (
    <div className="mt-4 rounded-xl border border-white/70 bg-white/70 p-4">
      <h3 className="font-semibold text-gray-900">Who can open hiring</h3>
      <p className="text-sm text-gray-600 mt-1">
        Every signed-in portal member can open hiring. Add names here to limit it to those people. Admins can always open it.
      </p>
      <p className="mt-2 text-sm font-medium text-gray-800">
        {allowed.size === 0 ? 'Open to everyone in the portal.' : `Limited to ${allowed.size} ${allowed.size === 1 ? 'person' : 'people'}.`}
      </p>
      <input
        className="mt-3 w-full border rounded-lg px-3 py-2 text-sm"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search a name to limit hiring"
      />
      <ul className="mt-3 max-h-64 overflow-y-auto divide-y">
        {shown.map((member) => (
          <li key={member.id} className="flex items-center justify-between gap-3 py-2">
            <div>
              <p className="text-sm font-medium text-gray-900">{member.name}</p>
              <p className="text-xs text-gray-500">{member.email || 'No email'}</p>
            </div>
            <button
              type="button"
              onClick={() => toggle(member)}
              className={`text-xs font-semibold px-3 py-1.5 rounded-lg ${
                allowed.has(member.id) ? 'bg-emerald-700 text-white' : 'bg-white border text-gray-700'
              }`}
            >
              {allowed.has(member.id) ? 'Included' : 'Limit to'}
            </button>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="py-3 text-sm text-gray-500">
            {query.trim() ? 'No portal member matches that search.' : 'Nobody is listed, so hiring stays open to everyone.'}
          </li>
        )}
      </ul>
      {message && <p className="mt-2 text-sm text-rose-700">{message}</p>}
    </div>
  );
}

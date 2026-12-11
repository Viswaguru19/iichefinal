'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import PageHeader from '@/components/PageHeader';
import PortalLoadingScreen from '@/components/PortalLoadingScreen';
import DashboardAtmosphere from '@/components/react-bits/DashboardAtmosphere';
import { eventDayKeys, formatPortalDate } from '@/lib/portal-date';

type CalendarItem = {
  id: string;
  kind: 'event' | 'meeting';
  title: string;
  day: string;
  when: string;
  place: string;
  detail: string;
  href: string;
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function istDay(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function monthLabel(year: number, month: number): string {
  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const next = new Date(year, month - 1 + delta, 1);
  return { year: next.getFullYear(), month: next.getMonth() + 1 };
}

export default function ChapterCalendar({ embedded = false }: { embedded?: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const today = istDay(new Date().toISOString());
  const [cursor, setCursor] = useState(() => {
    const [year, month] = today.split('-').map(Number);
    return { year, month };
  });
  const [selected, setSelected] = useState(today);
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push('/login');
        return;
      }
      const [{ data: events }, { data: meetings }] = await Promise.all([
        supabase
          .from('events')
          .select('id, title, date, event_date, end_date, location, status, committees(name)')
          .order('date', { ascending: true }),
        supabase
          .from('meetings')
          .select('id, title, meeting_date, location, status, committee:committee_id(name)')
          .order('meeting_date', { ascending: true }),
      ]);
      if (cancelled) return;

      const planned: CalendarItem[] = [];
      for (const event of (events || []) as {
        id: string;
        title?: string | null;
        date?: string | null;
        event_date?: string | null;
        end_date?: string | null;
        location?: string | null;
        status?: string | null;
        committees?: { name?: string | null } | { name?: string | null }[] | null;
      }[]) {
        const status = String(event.status || '').toLowerCase();
        if (status === 'cancelled' || status === 'rejected') continue;
        const when = event.date || event.event_date || '';
        const days = eventDayKeys(when, event.end_date);
        if (days.length === 0) continue;
        const committee = Array.isArray(event.committees) ? event.committees[0] : event.committees;
        const wing = committee?.name || 'Chapter event';
        days.forEach((day, index) => {
          planned.push({
            id: days.length > 1 ? `${event.id}:${day}` : event.id,
            kind: 'event',
            title: event.title || 'Event',
            day,
            when: index === 0 ? when : `${day}T00:00:00+05:30`,
            place: event.location || '',
            detail: days.length > 1 ? `Day ${index + 1} of ${days.length} · ${wing}` : wing,
            href: `/dashboard/event-detail/${event.id}`,
          });
        });
      }
      for (const meeting of (meetings || []) as {
        id: string;
        title?: string | null;
        meeting_date?: string | null;
        location?: string | null;
        status?: string | null;
        committee?: { name?: string | null } | { name?: string | null }[] | null;
      }[]) {
        const status = String(meeting.status || '').toLowerCase();
        if (status === 'cancelled') continue;
        const when = meeting.meeting_date || '';
        const day = istDay(when);
        if (!day) continue;
        const committee = Array.isArray(meeting.committee) ? meeting.committee[0] : meeting.committee;
        planned.push({
          id: meeting.id,
          kind: 'meeting',
          title: meeting.title || 'Meeting',
          day,
          when,
          place: meeting.location || '',
          detail: committee?.name || 'Meeting',
          href: `/dashboard/meetings/${meeting.id}`,
        });
      }
      planned.sort((a, b) => a.when.localeCompare(b.when));
      setItems(planned);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [router, supabase]);

  const cells = useMemo(() => {
    const first = new Date(`${cursor.year}-${pad(cursor.month)}-01T00:00:00+05:30`);
    const lead = (first.getUTCDay() + 6) % 7;
    const days = new Date(cursor.year, cursor.month, 0).getDate();
    const grid: { day: string; date: number }[] = [];
    for (let index = 0; index < lead; index += 1) grid.push({ day: '', date: 0 });
    for (let date = 1; date <= days; date += 1) {
      grid.push({ day: `${cursor.year}-${pad(cursor.month)}-${pad(date)}`, date });
    }
    return grid;
  }, [cursor]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of items) {
      const list = map.get(item.day) || [];
      list.push(item);
      map.set(item.day, list);
    }
    return map;
  }, [items]);

  const selectedItems = byDay.get(selected) || [];

  const board = (
    <div className={embedded ? 'space-y-3' : 'space-y-4'}>
      {loading ? (
        <div className="premium-panel rounded-2xl p-4 text-sm text-gray-500">Loading the calendar…</div>
      ) : (
        <>
        <div className={`premium-panel rounded-2xl ${embedded ? 'p-3' : 'p-4 sm:p-5'}`}>
          <div className={`flex flex-wrap items-center justify-between ${embedded ? 'gap-2 mb-2' : 'gap-3 mb-4'}`}>
            <button
              type="button"
              className={`rounded-lg bg-white border font-semibold text-gray-800 shrink-0 ${embedded ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-sm'}`}
              onClick={() => setCursor((current) => shiftMonth(current.year, current.month, -1))}
            >
              Previous
            </button>
            <h2 className={`font-bold text-gray-900 text-center min-w-0 ${embedded ? 'text-sm' : ''}`}>{monthLabel(cursor.year, cursor.month)}</h2>
            <button
              type="button"
              className={`rounded-lg bg-white border font-semibold text-gray-800 shrink-0 ${embedded ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-sm'}`}
              onClick={() => setCursor((current) => shiftMonth(current.year, current.month, 1))}
            >
              Next
            </button>
          </div>
          <div className={`grid grid-cols-7 text-center font-bold uppercase tracking-wide text-gray-500 ${embedded ? 'gap-0.5 text-[10px] mb-0.5' : 'gap-1 text-[11px] mb-1'}`}>
            {WEEKDAYS.map((day) => (
              <div key={day} className={embedded ? 'py-0.5' : 'py-1'}>{day}</div>
            ))}
          </div>
          <div className={`grid grid-cols-7 ${embedded ? 'gap-0.5' : 'gap-1'}`}>
            {cells.map((cell, index) => {
              if (!cell.day) return <div key={`empty-${index}`} className={embedded ? 'min-h-8' : 'min-h-16'} />;
              const count = byDay.get(cell.day)?.length || 0;
              const active = cell.day === selected;
              const isToday = cell.day === today;
              return (
                <button
                  key={cell.day}
                  type="button"
                  onClick={() => setSelected(cell.day)}
                  className={`border text-left ${embedded ? 'min-h-8 rounded-lg px-1 py-0.5' : 'min-h-16 rounded-xl px-1 py-1'} ${
                    active ? 'border-teal-600 bg-teal-50' : 'border-white/80 bg-white/80'
                  }`}
                >
                  <span className={`font-semibold ${embedded ? 'text-xs leading-none' : 'text-sm'} ${isToday ? 'text-teal-700' : 'text-gray-900'}`}>{cell.date}</span>
                  {count > 0 && (
                    <span className={`block font-bold text-indigo-700 ${embedded ? 'mt-0.5 text-[9px] leading-none' : 'mt-1 text-[10px]'}`}>
                      {embedded ? count : `${count} planned`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="premium-panel rounded-2xl p-4 sm:p-5">
          <h2 className="font-bold text-gray-900 mb-3">
            {formatPortalDate(selected)} · {selectedItems.length} planned
          </h2>
          {selectedItems.length === 0 ? (
            <p className="text-sm text-gray-500">Nothing is planned on this date.</p>
          ) : (
            <ul className="space-y-2">
              {selectedItems.map((item) => (
                <li key={`${item.kind}-${item.id}`}>
                  <Link href={item.href} className="block rounded-xl border border-gray-200 bg-white px-3 py-3 hover:border-teal-300">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-teal-700">
                        {item.kind === 'meeting' ? 'Meeting' : 'Event'}
                      </span>
                      <span className="text-xs text-gray-500">{item.detail}</span>
                    </div>
                    <p className="font-semibold text-gray-900 mt-1">{item.title}</p>
                    {item.place && <p className="text-sm text-gray-600">{item.place}</p>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        </>
      )}
    </div>
  );

  if (embedded) return board;

  return (
    <div className="min-h-screen bg-mesh relative overflow-hidden">
      <DashboardAtmosphere />
      <PageHeader title="IIChE Calendar" gradientTitle />
      <main className="max-w-5xl mx-auto px-3 sm:px-6 py-6 relative z-10">{board}</main>
    </div>
  );
}

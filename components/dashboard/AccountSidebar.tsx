'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { Briefcase, Calendar, ChevronLeft, ClipboardList, LogOut, Megaphone, Moon, Sun, User } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

const NotificationBell = dynamic(() => import('@/components/dashboard/NotificationBell'), {
  ssr: false,
  loading: () => <div className="w-9 h-9 rounded-lg bg-white/50 animate-pulse" aria-hidden />,
});

export default function AccountSidebar({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [portalTheme, setPortalTheme] = useState<'dark-gradient' | 'light-gradient'>('dark-gradient');
  const [showHiring, setShowHiring] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data }) => {
      const userId = data.user?.id;
      if (!userId) return;
      const { data: allowed } = await supabase.rpc('can_access_hiring', { p_uid: userId });
      setShowHiring(allowed === true);
    });
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('portal-theme');
      if (saved === 'light-gradient') setPortalTheme('light-gradient');
    } catch {
      // ignore
    }
  }, []);

  const lightMode = portalTheme === 'light-gradient';

  const applyTheme = (theme: 'dark-gradient' | 'light-gradient') => {
    setPortalTheme(theme);
    try {
      localStorage.setItem('portal-theme', theme);
      document.documentElement.setAttribute('data-portal-theme', theme === 'light-gradient' ? 'light' : 'dark');
    } catch {
      // ignore
    }
  };

  const itemClass =
    'flex flex-col items-center justify-center gap-1 w-full px-1 py-2.5 rounded-xl text-gray-700 hover:text-indigo-700 hover:bg-white/70 transition-colors portal-header-link';

  if (!open) return null;

  return (
    <aside className="fixed top-0 left-0 z-[60] flex h-dvh w-[4.75rem] flex-col items-center gap-1 border-r border-white/40 premium-panel px-1.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
      <button
        type="button"
        onClick={onClose}
        className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl text-gray-600 hover:text-indigo-700"
        title="Close menu"
        aria-label="Close menu"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <div className={itemClass}>
        <NotificationBell />
        <span className="text-[10px] font-medium leading-none text-center">Alerts</span>
      </div>
      <Link href="/dashboard/profile" className={itemClass} title="Profile">
        <User className="w-5 h-5" aria-hidden />
        <span className="text-[10px] font-medium leading-none">Profile</span>
      </Link>
      <Link href="/dashboard/forms" className={itemClass} title="Forms">
        <ClipboardList className="w-5 h-5" aria-hidden />
        <span className="text-[10px] font-medium leading-none">Forms</span>
      </Link>
      <Link href="/dashboard/meetings" className={itemClass} title="Meetings">
        <Calendar className="w-5 h-5" aria-hidden />
        <span className="text-[10px] font-medium leading-none">Meetings</span>
      </Link>
      <Link href="/dashboard/calendar" className={itemClass} title="Calendar">
        <Calendar className="w-5 h-5" aria-hidden />
        <span className="text-[10px] font-medium leading-none">Calendar</span>
      </Link>
      <Link href="/dashboard/notices" className={itemClass} title="Notice board">
        <Megaphone className="w-5 h-5" aria-hidden />
        <span className="text-[10px] font-medium leading-none">Notices</span>
      </Link>
      {showHiring && (
        <Link href="/dashboard/hiring" className={itemClass} title="Hiring">
          <Briefcase className="w-5 h-5" aria-hidden />
          <span className="text-[10px] font-medium leading-none">Hiring</span>
        </Link>
      )}
      <button
        type="button"
        onClick={() => applyTheme(lightMode ? 'dark-gradient' : 'light-gradient')}
        className={itemClass}
        title={lightMode ? 'Switch to dark' : 'Switch to light'}
      >
        {lightMode ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
        <span className="text-[10px] font-medium leading-none">{lightMode ? 'Dark' : 'Light'}</span>
      </button>
      <form
        className="mt-auto w-full"
        action="/api/auth/signout"
        method="POST"
        onSubmit={() => {
          try {
            localStorage.removeItem('portal-demo');
            document.cookie = 'portal-demo=; path=/; max-age=0; SameSite=Lax';
          } catch {
            /* ignore */
          }
        }}
      >
        <button type="submit" className={`${itemClass} text-rose-600 hover:text-rose-700`} title="Log out">
          <LogOut className="w-5 h-5" />
          <span className="text-[10px] font-medium leading-none">Log out</span>
        </button>
      </form>
    </aside>
  );
}

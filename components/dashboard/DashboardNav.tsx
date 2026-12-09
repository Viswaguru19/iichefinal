'use client';

import Link from 'next/link';
import DynamicLogo from '@/components/DynamicLogo';
import AdminOnlinePresenceControls from '@/components/dashboard/AdminOnlinePresenceControls';
import { chapterHeaderName } from '@/lib/chapter';
import GradientText from '@/components/react-bits/GradientText';
import { SidebarMenuButton } from '@/components/dashboard/DashboardShell';

const BADGE_COLORS: Record<string, string> = {
  Executive: 'from-indigo-500 to-purple-500',
  Associate: 'from-teal-500 to-cyan-600',
  Faculty: 'from-emerald-500 to-green-600',
  Admin: 'from-rose-500 to-orange-500',
};

interface DashboardNavProps {
  userName: string;
  roleBadges: string[];
  society?: string | null;
}

export default function DashboardNav({ userName, roleBadges, society }: DashboardNavProps) {
  return (
    <nav className="sticky top-0 z-50 premium-panel portal-safe-top portal-nav-in">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 min-h-16 py-2">
          <div className="flex items-center gap-2 shrink-0">
            <SidebarMenuButton />
            <Link href="/dashboard" className="flex items-center gap-3 shrink-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-white/85 border border-white/80 shadow-sm flex items-center justify-center">
              <DynamicLogo width={38} height={38} />
            </div>
            <h1 className="text-base sm:text-xl font-bold portal-header-brand leading-none whitespace-nowrap">
              <GradientText
                className="!mx-0 whitespace-nowrap text-base sm:text-xl font-bold"
                colors={['#0f766e', '#2563eb', '#0891b2', '#0f766e']}
                animationSpeed={9}
              >
                {chapterHeaderName(society)}
              </GradientText>
            </h1>
            </Link>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1.5 sm:gap-x-3">
            <AdminOnlinePresenceControls />
            <span className="text-gray-700 font-medium text-xs sm:text-sm whitespace-nowrap portal-header-link">
              {userName || 'Member'}
            </span>
            {roleBadges.map((badge) => (
              <span
                key={badge}
                className={`text-[9px] sm:text-xs bg-gradient-to-r ${BADGE_COLORS[badge] || 'from-indigo-500 to-purple-500'} text-white px-1.5 sm:px-3 py-0.5 sm:py-1 rounded-full font-semibold shadow-sm whitespace-nowrap inline-flex`}
              >
                {badge.toUpperCase()}
              </span>
            ))}
          </div>
        </div>
      </div>
    </nav>
  );
}

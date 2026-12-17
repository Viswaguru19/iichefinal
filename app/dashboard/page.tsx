import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import nextDynamic from 'next/dynamic';
import { Crown, Send, ClipboardList, CalendarPlus } from 'lucide-react';
import { canManageEcElection, electionCardCopy, formatExecutiveRole } from '@/lib/ec-election';
import { canEditOtherMemberProfiles } from '@/lib/member-profile-edit';
import { chapterHeaderName, portalRoleBadges } from '@/lib/chapter';
import { isCurrentOfficePost } from '@/lib/user-approval';
import { summarizeEventParticipantCounts } from '@/lib/event-participant-groups';
import { getKickoffSiteUrl } from '@/lib/kickoff';
import DashboardNav from '@/components/dashboard/DashboardNav';
import AnimatedDashboardCard from '@/components/dashboard/AnimatedDashboardCard';
import AnimatedSection from '@/components/dashboard/AnimatedSection';
import AnimatedCommitteeCard from '@/components/dashboard/AnimatedCommitteeCard';
import AnimatedUpcomingEvents from '@/components/dashboard/AnimatedUpcomingEvents';
import PortalLoadingScreen from '@/components/PortalLoadingScreen';
import DashboardHero from '@/components/react-bits/DashboardHero';
import GradientMesh from '@/components/react-bits/GradientMesh';

const AnimatedEventProgress = nextDynamic(() => import('@/components/dashboard/AnimatedEventProgress'), {
  loading: () => <div className="h-24 animate-pulse rounded-xl bg-white/40" />,
});

const ChapterCalendar = nextDynamic(() => import('@/components/dashboard/ChapterCalendar'), {
  loading: () => <div className="h-64 animate-pulse rounded-2xl bg-white/40" />,
});

const NoticeBoard = nextDynamic(() => import('@/components/dashboard/NoticeBoard'), {
  loading: () => <div className="h-64 animate-pulse rounded-2xl bg-white/40" />,
});

const FacultyApprovals = nextDynamic(() => import('@/components/dashboard/FacultyApprovals'), {
  loading: () => <PortalLoadingScreen fullPage={false} message="Loading approvals…" variant="home" />,
});

export const dynamic = 'force-dynamic';

const OFFICE_BEARERS_COMMITTEE_ID = '00000000-0000-0000-0000-000000000001';

function membershipCommitteeName(membership: {
  committees?: { name?: string | null } | { name?: string | null }[] | null;
}): string {
  const committee = membership.committees;
  const name = Array.isArray(committee) ? committee[0]?.name : committee?.name;
  return String(name || '').trim();
}

export default async function DashboardPage() {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  // Do not block first paint on chat membership backfill
  void supabase.rpc('ensure_default_chat_memberships').then(({ error }) => {
    if (error) console.warn('ensure_default_chat_memberships:', error.message);
  });

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (profileError || !profile) {
    await supabase.auth.signOut();
    redirect('/');
  }

  if ((profile as { hiring_portal_only?: boolean }).hiring_portal_only) {
    redirect('/hiring/portal');
  }

  const { data: hiringAccess } = await supabase.rpc('can_access_hiring', { p_uid: user.id });
  const canAccessHiring = hiringAccess === true;

  const isStudent = (profile as any).role === 'student';
  const isAdmin = ['super_admin', 'secretary'].includes((profile as any).role) || (profile as any).is_admin || (profile as any).is_faculty;
  const isExecutive = (profile as any).executive_role !== null;
  const isFaculty = (profile as any).is_faculty === true;

  const [
    userCommitteeRes,
    committeesRes,
    executiveMembersRes,
    eventProposalsRes,
    userMembershipsRes,
    unreadDmCountRes,
    ecElectionRes,
    openProposalsRes,
  ] = await Promise.all([
    supabase
      .from('committee_members')
      .select('committee_id, position, committees(name)')
      .eq('user_id', user.id)
      .neq('committee_id', '00000000-0000-0000-0000-000000000001')
      .single(),
    supabase.from('committees').select('*').eq('type', 'regular').eq('active', true).order('name'),
    supabase
      .from('committee_members')
      .select('*, profile:profiles(name, email)')
      .eq('committee_id', '00000000-0000-0000-0000-000000000001')
      .order('position'),
    supabase
      .from('events')
      .select('*, committees(name), proposer:profiles!events_proposed_by_fkey(name, is_faculty, is_admin, executive_role, committee_members(committee_id, position))')
      .in('status', ['active', 'in_progress', 'faculty_approved'])
      .order('created_at', { ascending: false })
      .limit(10),
    supabase.from('committee_members').select('committee_id, position, committees(name)').eq('user_id', user.id),
    supabase
      .from('direct_messages')
      .select('id', { count: 'exact', head: true })
      .eq('receiver_id', user.id)
      .or('read.is.null,read.eq.false'),
    supabase.from('ec_elections').select('tab_visible, status, results_visible, contestants_finalized').limit(1).maybeSingle(),
    supabase
      .from('events')
      .select('id, title, status, committees(name)')
      .in('status', [
        'review_by_cohead',
        'pending_head_approval',
        'pending_ec_approval',
        'pending_faculty_approval',
      ])
      .order('created_at', { ascending: false })
      .limit(6),
  ]);

  const userMemberships = userMembershipsRes.data;
  const wingMemberships = (userMemberships || []).filter((membership: {
    committee_id?: string;
    committees?: { name?: string | null } | { name?: string | null }[] | null;
  }) => {
    if (membership.committee_id === OFFICE_BEARERS_COMMITTEE_ID) return false;
    return Boolean(membershipCommitteeName(membership));
  });
  const userCommittee = userCommitteeRes.data || wingMemberships[0] || null;
  const committeeNames = [...new Set(wingMemberships.map((membership) => membershipCommitteeName(membership)))];
  const committees = committeesRes.data;
  const executiveMembers = executiveMembersRes.data;
  const eventProposals = eventProposalsRes.data;
  const unreadDmCount = unreadDmCountRes.count ?? 0;
  const openProposals = (openProposalsRes.data || []) as {
    id: string;
    title?: string | null;
    status?: string | null;
    committees?: { name?: string | null } | { name?: string | null }[] | null;
  }[];
  const electionRow = (ecElectionRes.data || null) as {
    tab_visible?: boolean;
    status?: 'nominations' | 'voting' | 'closed';
    results_visible?: boolean;
    contestants_finalized?: boolean;
  } | null;
  const electionTabVisible = !!electionRow?.tab_visible;
  const canManageElection = canManageEcElection(
    profile,
    (userMemberships || []).map((m: any) => ({
      name: m.committees?.name,
      position: m.position,
    })),
  );
  const showElectionCard = electionTabVisible || canManageElection;
  const electionCopy = electionTabVisible
    ? electionCardCopy(
        electionRow?.status || null,
        !!electionRow?.results_visible,
        !!electionRow?.contestants_finalized,
      )
    : { title: 'Office bearers', description: 'Election' };

  // Skip expensive per-group unread counts on dashboard — DMs only keeps first paint fast
  const chatUnreadBadgeTotal = unreadDmCount;

  // Check if user can manage kickoff (admin OR Social & Environmental Committee head/co-head) or is a Kickoff referee
  const canEditMemberProfiles = canEditOtherMemberProfiles(profile, userMemberships);
  const canManageKickoff = isAdmin || (
    userCommittee &&
    (userCommittee as any).committees?.name === 'Social and Environmental Committee' &&
    ((userCommittee as any).position === 'head' || (userCommittee as any).position === 'co_head')
  );
  const { data: refereeRow } = await (supabase as any)
    .from('kickoff_referees')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();
  const isKickoffReferee = Boolean(refereeRow?.user_id);

  const eventIds = (eventProposals || []).map((e: any) => e.id);
  const approverIds = [...new Set(
    (eventProposals || []).flatMap((e: any) => [
      e.associate_approved_by,
      e.head_approved_by,
      e.faculty_approved_by,
    ]).filter(Boolean),
  )];

  const [tasksRes, approversRes, ecApprovalsRes, participantsRes, participantGroupsRes] = await Promise.all([
    eventIds.length > 0
      ? supabase
          .from('task_assignments')
          .select('id, title, status, progress, completed_at, assigned_to_committee, assigned_committee:assigned_to_committee(name), event_id')
          .in('event_id', eventIds)
          .not('status', 'in', '(pending_ec_approval,rejected)')
      : Promise.resolve({ data: [] as any[] }),
    approverIds.length > 0
      ? supabase.from('profiles').select('id, name').in('id', approverIds)
      : Promise.resolve({ data: [] as any[] }),
    eventIds.length > 0
      ? supabase
          .from('ec_approvals')
          .select('event_id, user_id, approved, approved_at, profiles(name)')
          .in('event_id', eventIds)
          .eq('approved', true)
      : Promise.resolve({ data: [] as any[] }),
    eventIds.length > 0
      ? supabase.from('event_participants').select('event_id, participant_group').in('event_id', eventIds).limit(10000)
      : Promise.resolve({ data: [] as { event_id: string; participant_group: string | null }[] }),
    eventIds.length > 0
      ? supabase.from('event_participant_groups').select('event_id, name, sort_order').in('event_id', eventIds)
      : Promise.resolve({ data: [] as { event_id: string; name: string; sort_order: number | null }[] }),
  ]);

  const allTasksForEvents = tasksRes.data;
  const participantCounts = summarizeEventParticipantCounts(
    participantsRes.data || [],
    participantGroupsRes.data || [],
  );
  const approverById = Object.fromEntries((approversRes.data || []).map((p: any) => [p.id, p]));
  const ecByEvent = (ecApprovalsRes.data || []).reduce((acc: Record<string, any[]>, row: any) => {
    if (!acc[row.event_id]) acc[row.event_id] = [];
    acc[row.event_id].push(row);
    return acc;
  }, {});

  const tasksByEvent = (allTasksForEvents || []).reduce((acc: Record<string, any[]>, task: any) => {
    if (!acc[task.event_id]) acc[task.event_id] = [];
    acc[task.event_id].push(task);
    return acc;
  }, {});

  const eventsWithTasks = (eventProposals || []).map((event: any) => ({
    ...event,
    associate_approver: approverById[event.associate_approved_by] || null,
    head_approver: approverById[event.head_approved_by] || null,
    faculty_approver: approverById[event.faculty_approved_by] || null,
    ec_approvals: ecByEvent[event.id] || [],
    tasks: tasksByEvent[event.id] || [],
    participants: participantCounts[event.id] || { total: 0, slots: [] },
  }));

  const userCommitteeIds = userMemberships?.map(m => m.committee_id) || [];
  const isHead = userCommittee && ['head', 'co_head'].includes((userCommittee as any).position);
  const committeeIdForHead = (userCommittee as any)?.committee_id || '';

  const [pendingTasksResult, headApprovalRes, ecApprovalBundle, facultyApprovalRes] = await Promise.all([
    userCommitteeIds.length > 0
      ? supabase
          .from('task_assignments')
          .select('id, title, status, deadline, event:event_id(title), assigned_committee:assigned_to_committee(name)')
          .in('assigned_to_committee', userCommitteeIds)
          .in('status', ['approved', 'in_progress'])
          .order('created_at', { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] as any[] }),
    isHead
      ? supabase
          .from('events')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'pending_head_approval')
          .eq('committee_id', committeeIdForHead)
      : Promise.resolve({ count: 0 }),
    isExecutive
      ? Promise.all([
          supabase.from('events').select('id').eq('status', 'pending_ec_approval'),
          supabase.from('ec_approvals').select('event_id').eq('user_id', user.id).eq('approved', true),
        ])
      : Promise.resolve([{ data: [] as { id: string }[] }, { data: [] as { event_id: string }[] }] as const),
    isFaculty
      ? supabase
          .from('events')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'pending_faculty_approval')
      : Promise.resolve({ count: 0 }),
  ]);

  const pendingTasks = pendingTasksResult.data || [];

  let pendingApprovalCount = headApprovalRes.count || 0;
  if (isExecutive) {
    const [pendingEcEventsRes, myApprovalsRes] = ecApprovalBundle;
    const pendingEcEvents = pendingEcEventsRes.data || [];
    if (pendingEcEvents.length > 0) {
      const approvedIds = new Set((myApprovalsRes.data || []).map((a) => a.event_id));
      pendingApprovalCount += pendingEcEvents.filter((e) => !approvedIds.has(e.id)).length;
    }
  }
  pendingApprovalCount += facultyApprovalRes.count || 0;

  const profileName = String((profile as any).name ?? '').trim();
  const greetingFirst = profileName.split(/\s+/).filter(Boolean)[0] || 'there';

  return (
    <div className="min-h-screen bg-mesh relative">
      <GradientMesh className="opacity-30" fade="none" />
      <DashboardNav
        userName={profileName || 'Member'}
        roleBadges={portalRoleBadges(profile as any)}
        society={(profile as any).society}
      />

      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-8 relative z-10 w-full min-w-0">
        <AnimatedSection delay={0.05}>
          <DashboardHero
            firstName={greetingFirst}
            welcome={committeeNames.length > 0 ? `Welcome to ${committeeNames.join(' · ')}` : 'Welcome to your dashboard'}
            actions={
              <>
                <Link href="/dashboard/proposals" className={`relative premium-panel rounded-2xl px-3 py-2 hover:shadow-xl transition-all border h-full ${openProposals.length > 0 ? 'border-indigo-400' : 'border-transparent hover:border-indigo-200'}`}>
                  {openProposals.length > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-3 w-3">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75" />
                      <span className="relative inline-flex h-3 w-3 rounded-full bg-indigo-500" />
                    </span>
                  )}
                  <span className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-md shadow-indigo-500/20">
                      <Send className="w-4 h-4 text-white" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold text-gray-900">Proposals</span>
                      <span className="block text-[11px] text-gray-500">
                        {pendingApprovalCount > 0 ? `${pendingApprovalCount} waiting` : 'Review and approve'}
                      </span>
                    </span>
                  </span>
                </Link>
                <Link href="/dashboard/tasks" className={`relative premium-panel rounded-2xl px-3 py-2 hover:shadow-xl transition-all border h-full ${pendingTasks.length > 0 ? 'border-orange-400' : 'border-transparent hover:border-orange-200'}`}>
                  {pendingTasks.length > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-3 w-3">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75" />
                      <span className="relative inline-flex h-3 w-3 rounded-full bg-orange-500" />
                    </span>
                  )}
                  <span className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-orange-500 to-amber-600 flex items-center justify-center shadow-md shadow-orange-500/20">
                      <ClipboardList className="w-4 h-4 text-white" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold text-gray-900">Tasks</span>
                      <span className="block text-[11px] text-gray-500">
                        {pendingTasks.length > 0 ? `${pendingTasks.length} for your wing` : 'Your wing tasks'}
                      </span>
                    </span>
                  </span>
                </Link>
                <Link href="/dashboard/propose-event" className="premium-panel rounded-2xl px-3 py-2 hover:shadow-xl transition-all border border-transparent hover:border-purple-200 h-full">
                  <span className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-500 to-fuchsia-600 flex items-center justify-center shadow-md shadow-purple-500/20">
                      <CalendarPlus className="w-4 h-4 text-white" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold text-gray-900">Propose</span>
                      <span className="block text-[11px] text-gray-500">New event</span>
                    </span>
                  </span>
                </Link>
              </>
            }
          >
            {isExecutive && isCurrentOfficePost((profile as any).executive_role) && (
              <div className="inline-flex items-center gap-2 bg-gradient-to-r from-amber-400 to-orange-500 text-white px-3 sm:px-4 py-1.5 sm:py-2 rounded-full shadow-lg shadow-amber-500/20 text-xs sm:text-sm max-w-full">
                <Crown className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                <span className="font-bold">
                  {chapterHeaderName((profile as any).society)} · {formatExecutiveRole((profile as any).executive_role)}
                </span>
              </div>
            )}
          </DashboardHero>
        </AnimatedSection>

        <AnimatedSection delay={0.1}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6 mb-6 sm:mb-8 items-start w-full min-w-0">
            <section className="min-w-0 w-full space-y-3">
              <h3 className="text-xl sm:text-2xl font-bold dashboard-section-title">Calendar</h3>
              <ChapterCalendar embedded />
            </section>
            <section className="min-w-0 w-full space-y-3">
              <h3 className="text-xl sm:text-2xl font-bold dashboard-section-title">Notice board</h3>
              <NoticeBoard embedded />
            </section>
          </div>
        </AnimatedSection>

        {eventsWithTasks.length > 0 && (
          <AnimatedSection delay={0.12}>
            <div className="mb-6 sm:mb-8">
              <h3 className="text-xl sm:text-2xl font-bold dashboard-section-title mb-3 sm:mb-4">Event Progress</h3>
              <div className="premium-card rounded-2xl shadow-lg p-4 sm:p-6">
                <AnimatedEventProgress events={eventsWithTasks} />
              </div>
            </div>
          </AnimatedSection>
        )}

        {showElectionCard && (
        <AnimatedSection delay={0.15}>
          <div className="mb-6 sm:mb-8">
              <Link href="/dashboard/election">
                <div className="premium-panel rounded-2xl p-4 sm:p-5 hover:shadow-xl transition-all cursor-pointer group border border-transparent hover:border-amber-200">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center shadow-lg shadow-amber-500/20">
                        <Crown className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <h3 className="font-bold text-gray-900 group-hover:text-amber-700 transition-colors">{electionCopy.title}</h3>
                        <p className="text-xs text-gray-500">{electionCopy.description}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </Link>
          </div>
        </AnimatedSection>
        )}

        {isFaculty && (
          <AnimatedSection delay={0.45}>
            <div className="mb-8">
              <FacultyApprovals />
            </div>
          </AnimatedSection>
        )}

        <AnimatedSection delay={0.5}>
          <div className="mt-6 sm:mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {isAdmin && (
              <AnimatedDashboardCard
                href="/dashboard/admin"
                iconName="Users"
                title="Admin Panel"
                description="Manage committees, events, and users"
                gradient
                gradientFrom="blue-600"
                gradientTo="blue-700"
                index={0}
              />
            )}
            <AnimatedDashboardCard
              href="/dashboard/accounts"
              iconName="DollarSign"
              title="Statement of Accounts"
              description="View finance records"
              iconColor="purple-600"
              index={6}
            />
            {((!isStudent && canManageKickoff) || isKickoffReferee) && (
              <AnimatedDashboardCard
                href="/dashboard/kickoff"
                iconName="Trophy"
                title={canManageKickoff ? 'Kickoff Control' : 'Kickoff Referee'}
                description={canManageKickoff ? 'Manage tournament and live scores' : 'Confirm squads and run live match timer'}
                gradient
                gradientFrom="green-600"
                gradientTo="green-700"
                index={0}
              />
            )}
            <AnimatedDashboardCard
              href="/dashboard/documents"
              iconName="Users"
              title="Documents"
              description="Wing documents"
              iconColor="indigo-600"
              index={7}
            />
            <AnimatedDashboardCard
              href="/executive"
              iconName="Crown"
              title="Office bearers"
              description="Shared by AIChE and IIChE. AIChE executives are eligible."
              iconColor="yellow-600"
              index={3}
            />
            <AnimatedDashboardCard
              href="/events"
              iconName="Calendar"
              title="All Events"
              description="Browse and register for events"
              iconColor="green-600"
              index={4}
            />
            <AnimatedDashboardCard
              href={getKickoffSiteUrl()}
              iconName="Trophy"
              title="Kickoff"
              description="Live scores, teams, lineups & points table"
              iconColor="yellow-600"
              index={5}
            />
            {canAccessHiring && (
              <AnimatedDashboardCard
                href="/dashboard/hiring"
                iconName="Users"
                title="Hiring"
                description="2nd years and AIChE executives"
                gradient
                gradientFrom="amber-500"
                gradientTo="orange-600"
                index={0}
              />
            )}
            <AnimatedDashboardCard
              href="/chat"
              iconName="MessageSquare"
              title="Chat"
              description="WhatsApp-style messages"
              gradient
              gradientFrom="green-600"
              gradientTo="green-700"
              index={0}
              badge={chatUnreadBadgeTotal}
            />
          </div>
        </AnimatedSection>

        {/* Committees Section */}
        <AnimatedSection delay={0.6}>
          <div className="mt-6 sm:mt-8">
            <h3 className="text-xl sm:text-2xl font-bold dashboard-section-title mb-3 sm:mb-4">Wings</h3>
            <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
              {committees?.map((committee: any, index: number) => (
                <AnimatedCommitteeCard key={committee.id} committee={committee} index={index} />
              ))}
            </div>
          </div>
        </AnimatedSection>

        <AnimatedSection delay={1.0}>
          <div className="mt-6 sm:mt-8">
            <h3 className="text-lg sm:text-xl font-bold dashboard-section-title mb-3 sm:mb-4">Committee Tools</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
              <AnimatedDashboardCard
                href="/dashboard/forms"
                iconName="Users"
                title="Forms"
                description="Create and manage forms"
                iconColor="blue-600"
                index={0}
              />
              <AnimatedDashboardCard
                href="/dashboard/meetings"
                iconName="Calendar"
                title="Meetings"
                description="Schedule and track meetings"
                iconColor="green-600"
                index={1}
              />
              {canEditMemberProfiles && (
                <AnimatedDashboardCard
                  href="/dashboard/member-profiles"
                  iconName="Users"
                  title="Member profiles"
                  description="Add photos and bios for members"
                  iconColor="indigo-600"
                  index={4}
                />
              )}
              <AnimatedDashboardCard
                href="/dashboard/past-events"
                iconName="CheckCircle"
                title="Past Events"
                description="View completed events"
                iconColor="emerald-600"
                index={3}
              />
            </div>
          </div>
        </AnimatedSection>
      </div>
    </div>
  );
}

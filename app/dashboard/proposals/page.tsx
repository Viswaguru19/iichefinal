'use client';

import PortalLoadingScreen from '@/components/PortalLoadingScreen';
import { useEffect, useRef, useState, Suspense } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useRouter, useSearchParams } from 'next/navigation';
import PageHeader from '@/components/PageHeader';
import DashboardAtmosphere from '@/components/react-bits/DashboardAtmosphere';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle, XCircle, Clock, Users, Crown, Edit, AlertTriangle, Ban, CalendarDays, Send, RotateCcw, Sparkles, ArrowLeft, Filter, Bell, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatEventDays, shiftedEventEnd } from '@/lib/portal-date';
import EventDateTimeFields from '@/components/events/EventDateTimeFields';
import EditEventModal from '@/components/proposals/EditEventModal';
import RevokeModal from '@/components/proposals/RevokeModal';
import EditHistoryView from '@/components/proposals/EditHistoryView';
import ReminderButton from '@/components/ReminderButton';
import {
  normalizeProposalThresholds,
  proposalStepsFor,
  proposedByOfficeBearer,
  officeBearerApproverLabel,
  executiveRoleCountsForProposalEc,
  proposalEcSatisfied,
  proposalEcProgress,
  initialProposalStatus,
  PROPOSAL_STAGE,
} from '@/lib/proposal-workflow-rules';
import { notifyCommitteeHeads, notifyEC } from '@/lib/portal-notify-helpers';

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  review_by_cohead: 'Associate Review',
  pending_head_approval: 'Executive Review',
  pending_second_head_approval: 'Executive Review',
  pending_ec_approval: 'Office Bearers Review',
  rejected_by_head: 'Rejected by Executive',
  pending_faculty_approval: 'Under Faculty Review', faculty_approved: 'Faculty Approved (Active)',
  active: 'Active', in_progress: 'In Progress', completed: 'Completed', cancelled: 'Cancelled',
};
const STATUS_GRADIENTS: Record<string, string> = {
  draft: 'from-gray-400 to-gray-500',
  pending_head_approval: 'from-amber-400 to-orange-500',
  pending_second_head_approval: 'from-orange-400 to-rose-500',
  review_by_cohead: 'from-violet-400 to-purple-600',
  pending_ec_approval: 'from-blue-400 to-indigo-600',
  rejected_by_head: 'from-red-400 to-rose-600', pending_faculty_approval: 'from-indigo-400 to-purple-600',
  faculty_approved: 'from-emerald-400 to-green-600', active: 'from-emerald-400 to-teal-600',
  in_progress: 'from-cyan-400 to-blue-600', completed: 'from-green-400 to-emerald-600',
  cancelled: 'from-red-500 to-rose-700',
};

const FILTER_ORDER = [
  'all',
  'pending_head_approval',
  'pending_ec_approval',
  'pending_faculty_approval',
  'active',
  'cancelled',
];
const FILTERABLE_STATUSES = new Set(FILTER_ORDER);

const REVIEW_TARGET_LABELS: Record<'cohead' | 'head' | 'ec', string> = {
  cohead: 'Associate',
  head: 'Executive',
  ec: 'Office bearers',
};

/** DB may store co_head / co-head / Co-Head — normalize for comparisons. */
function normalizeCommitteePosition(pos: string | null | undefined): string {
  if (pos == null || !String(pos).trim()) return '';
  return String(pos).trim().toLowerCase().replace(/[\s-]+/g, '_');
}

/** Open on the step this person approves; everyone else sees all proposals. */
function defaultStatusFilter(profile: any): string {
  if (profile?.is_faculty) return PROPOSAL_STAGE.faculty;
  if (profile?.executive_role) return PROPOSAL_STAGE.officeBearers;
  if (profile?.is_admin) return PROPOSAL_STAGE.faculty;
  const positions = (profile?.committee_members || []).map((m: any) => normalizeCommitteePosition(m.position));
  if (positions.includes('head')) return PROPOSAL_STAGE.executive;
  return 'all';
}

function ProposalsPageClient() {
  const [proposals, setProposals] = useState<any[]>([]);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [userCommittees, setUserCommittees] = useState<string[]>([]);
  const [ecApprovals, setEcApprovals] = useState<any>({});
  const [profilesMap, setProfilesMap] = useState<any>({});
  const [loading, setLoading] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const [selectedProposal, setSelectedProposal] = useState<any>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  /** On save, set event status to this value; null = leave status unchanged (Review & Edit only). */
  const [editResubmitTarget, setEditResubmitTarget] = useState<string | null>(null);
  const [showRevokeModal, setShowRevokeModal] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [showDateModal, setShowDateModal] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [dateReason, setDateReason] = useState('');
  const [showSendReviewModal, setShowSendReviewModal] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<'cohead' | 'head' | 'ec'>('head');
  const [reviewNote, setReviewNote] = useState('');
  const [workflowConfig, setWorkflowConfig] = useState<any>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const defaultFilterApplied = useRef(false);
  const supabase = createClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const s = searchParams.get('status');
    if (s && FILTERABLE_STATUSES.has(s)) setStatusFilter(s);
  }, [searchParams]);

  useEffect(() => { loadProposals(); }, []);

  async function loadProposals() {
    setPageLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return router.push('/login');
    const { data: configData } = await supabase.from('workflow_config').select('*').eq('workflow_type', 'approval_thresholds').maybeSingle();
    setWorkflowConfig(normalizeProposalThresholds((configData as any)?.config));
    const { data: profile } = await supabase.from('profiles').select('*, committee_members(position, committee_id)').eq('id', user.id).single();
    if (!profile) { toast.error('Failed to load profile'); return; }
    setUserProfile(profile);
    setUserCommittees((profile as any)?.committee_members?.map((m: any) => m.committee_id) || []);
    if (!defaultFilterApplied.current) {
      defaultFilterApplied.current = true;
      if (!searchParams.get('status')) setStatusFilter(defaultStatusFilter(profile));
    }
    const { data } = await supabase
      .from('events')
      .select(
        `*, committee:committees(name), proposer:profiles!events_proposed_by_fkey(name, is_faculty, is_admin, executive_role, committee_members(committee_id, position)), associate_approver:profiles!events_associate_approved_by_fkey(name), head_approver:profiles!events_head_approved_by_fkey(name), faculty_approver:profiles!events_faculty_approved_by_fkey(name)`,
      )
      .order('created_at', { ascending: false });
    setProposals(data || []);
    if (data && data.length > 0) {
      const eventIds = data.map((e: { id: string }) => e.id);
      const { data: approvals } = await supabase.from('ec_approvals').select('*, profiles(name, executive_role)').in('event_id', eventIds);
      const approvalsMap: any = {};
      approvals?.forEach((a: { event_id: string }) => { if (!approvalsMap[a.event_id]) approvalsMap[a.event_id] = []; approvalsMap[a.event_id].push(a); });
      setEcApprovals(approvalsMap);
      const { data: profiles } = await supabase.from('profiles').select('id, name');
      const pMap: any = {};
      profiles?.forEach((p: { id: string }) => { pMap[p.id] = p; });
      setProfilesMap(pMap);
    }
    setPageLoading(false);
  }

  async function fetchProposalThresholds() {
    const { data } = await supabase.from('workflow_config').select('config').eq('workflow_type', 'approval_thresholds').maybeSingle();
    return normalizeProposalThresholds((data as any)?.config);
  }

  async function handleAssociateApprove(proposal: any) {
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase
        .from('events')
        .update({
          status: PROPOSAL_STAGE.executive,
          associate_approved_by: user?.id,
          associate_approved_at: new Date().toISOString(),
        })
        .eq('id', proposal.id);
      if (error) throw error;
      if (proposal.committee_id) {
        await notifyCommitteeHeads(supabase, proposal.committee_id, {
          type: 'proposal',
          title: 'Proposal needs executive approval',
          message: `"${proposal.title}" was approved by an associate and needs executive approval.`,
          link: '/dashboard/proposals',
          related_id: proposal.id,
        }, ['head']);
      }
      toast.success('Approved — sent to executives');
      loadProposals();
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }

  async function handleHeadApprove(proposal: any) {
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase
        .from('events')
        .update({
          status: PROPOSAL_STAGE.officeBearers,
          head_approved_by: user?.id,
          head_approved_at: new Date().toISOString(),
        })
        .eq('id', proposal.id);
      if (error) throw error;
      await notifyEC(supabase, {
        type: 'proposal',
        title: 'Proposal needs office bearer approval',
        message: `"${proposal.title}" was approved by an executive and needs office bearer approval.`,
        link: '/dashboard/proposals',
        related_id: proposal.id,
      });
      toast.success('Approved — sent to office bearers');
      loadProposals();
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }

  async function handleECApprove(proposalId: string) {
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const t = await fetchProposalThresholds();
      const er = userProfile?.executive_role;
      if (!executiveRoleCountsForProposalEc(er, t.proposal_ec_approval)) {
        toast.error(`Only the ${officeBearerApproverLabel(t.proposal_ec_approval)} can approve at the office bearers step.`);
        setLoading(false);
        return;
      }
      await supabase.from('ec_approvals').upsert({
        event_id: proposalId,
        user_id: user?.id,
        approved: true,
        approved_at: new Date().toISOString(),
      });
      const { data: allApprovals } = await supabase
        .from('ec_approvals')
        .select('*, profiles(executive_role)')
        .eq('event_id', proposalId)
        .eq('approved', true);
      if (proposalEcSatisfied(t.proposal_ec_approval, allApprovals || [])) {
        await supabase.from('events').update({ status: 'pending_faculty_approval' }).eq('id', proposalId);
        toast.success('Office bearers approved — sent to faculty.');
      } else {
        const prog = proposalEcProgress(t.proposal_ec_approval, allApprovals || []);
        toast.success(`Recorded (${prog.done}/${prog.total} requirement slots filled)`);
      }
      loadProposals();
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }
  async function handleFacultyApprove(proposalId: string) {
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from('events').update({ status: 'active', faculty_approved_by: user?.id, faculty_approved_at: new Date().toISOString() }).eq('id', proposalId);
      if (error) throw error;
      toast.success('Faculty Approved! Event is Active!'); loadProposals();
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }
  async function handleReject() {
    if (!selectedProposal || !rejectionReason.trim()) { toast.error('Provide a reason'); return; }
    setLoading(true);
    try {
      const isHead = userProfile?.committee_members?.some(
        (m: any) => m.committee_id === selectedProposal.committee_id && normalizeCommitteePosition(m.position) === 'head',
      );
      const updateData: any = { rejection_reason: rejectionReason };
      if (isHead && selectedProposal.status === PROPOSAL_STAGE.executive) {
        updateData.status = 'rejected_by_head';
        updateData.head_rejection_reason = rejectionReason;
        updateData.head_rejected_at = new Date().toISOString();
      } else {
        updateData.status = 'cancelled';
      }
      await supabase.from('events').update(updateData).eq('id', selectedProposal.id);
      toast.success('Rejected'); setShowRejectModal(false); setSelectedProposal(null); setRejectionReason(''); loadProposals();
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }
  async function handleAcceptRejection(proposalId: string) {
    setLoading(true);
    try { const { error } = await supabase.from('events').update({ status: 'cancelled' }).eq('id', proposalId); if (error) throw error; toast.success('Cancelled'); loadProposals(); }
    catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }
  async function handleCancelEvent() {
    if (!selectedProposal || !cancelReason.trim()) { toast.error('Provide a reason'); return; }
    setLoading(true);
    try {
      const { error } = await supabase.from('events').update({ status: 'cancelled', rejection_reason: cancelReason }).eq('id', selectedProposal.id);
      if (error) throw error;
      toast.success('Event cancelled'); setShowCancelModal(false); setSelectedProposal(null); setCancelReason(''); loadProposals();
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }
  async function handleDeleteProposal(proposal: any) {
    if (!window.confirm(`Delete "${proposal.title}"? This removes the proposal and everything attached to it.`)) return;
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc('delete_unapproved_proposal', { p_event_id: proposal.id });
      if (error) throw error;
      const result = data as { ok?: boolean; error?: string } | null;
      if (!result?.ok) throw new Error(result?.error || 'Could not delete the proposal');
      toast.success('Proposal deleted');
      loadProposals();
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }
  async function handleChangeDate() {
    if (!selectedProposal || !newDate) { toast.error('Select a date'); return; }
    setLoading(true);
    try {
      const when = new Date(newDate).toISOString();
      await supabase
        .from('events')
        .update({ date: when, event_date: when, end_date: shiftedEventEnd(selectedProposal.date || selectedProposal.event_date, selectedProposal.end_date, when) })
        .eq('id', selectedProposal.id);
      toast.success('Date updated'); setShowDateModal(false); setSelectedProposal(null); setNewDate(''); loadProposals();
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }
  async function handleSendForReview() {
    if (!selectedProposal) return;
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const statusMap: Record<string, string> = { cohead: 'review_by_cohead', head: 'pending_head_approval', ec: 'pending_ec_approval' };
      const nextStatus = statusMap[reviewTarget];
      const { error: sendErr } = await supabase
        .from('events')
        .update({
          status: nextStatus,
          review_note: reviewNote || null,
          review_sent_by: user?.id,
          review_sent_at: new Date().toISOString(),
        })
        .eq('id', selectedProposal.id);
      if (sendErr) throw sendErr;
      toast.success(`Sent to ${REVIEW_TARGET_LABELS[reviewTarget]}`);
      setShowSendReviewModal(false); setSelectedProposal(null); setReviewNote(''); loadProposals();
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }

  const isFaculty = userProfile?.is_faculty || false;
  const isAdmin = userProfile?.is_admin || false;
  const isEC = userProfile?.executive_role !== null && userProfile?.executive_role !== undefined;
  const committeeRole = (committeeId: string) =>
    normalizeCommitteePosition(
      userProfile?.committee_members?.find((m: any) => m.committee_id === committeeId)?.position as string | undefined,
    );

  const canApproveAsHead = (p: any) => {
    if (isFaculty || isAdmin) return p.status === 'pending_head_approval';
    if (!userCommittees.includes(p.committee_id)) return false;
    const m = userProfile?.committee_members?.find((m: any) => m.committee_id === p.committee_id);
    return normalizeCommitteePosition(m?.position) === 'head' && p.status === 'pending_head_approval';
  };

  const canApproveAsAssociate = (p: any) => {
    if (p.status !== PROPOSAL_STAGE.associate) return false;
    if (isFaculty || isAdmin) return true;
    return committeeRole(p.committee_id) === 'co_head';
  };

  const proposalThresholds = normalizeProposalThresholds(workflowConfig as any);

  const canApproveAsEC = (p: any) => {
    if (p.status === 'rejected_by_head') return isFaculty || isAdmin || isEC;
    if (p.status !== 'pending_ec_approval') return false;
    if (!isEC) return false;
    return executiveRoleCountsForProposalEc(userProfile?.executive_role, proposalThresholds.proposal_ec_approval);
  };
  const canReviewEditAtEcOrFacultyStage = (p: any) => {
    if (!(p.status === 'pending_ec_approval' || p.status === 'pending_faculty_approval')) return false;
    return isFaculty || isAdmin || isEC;
  };
  const canApproveAsFaculty = (p: any) => isFaculty && p.status === 'pending_faculty_approval';
  const canDeleteProposal = (p: any) =>
    isEC &&
    ['draft', 'review_by_cohead', 'pending_head_approval', 'pending_second_head_approval', 'pending_ec_approval', 'pending_faculty_approval', 'rejected_by_head', 'cancelled'].includes(p.status);
  const canResubmitOwn = (p: any) => {
    const mine = p.proposed_by === userProfile?.id || p.created_by === userProfile?.id;
    return mine && ['rejected_by_head', 'cancelled'].includes(p.status);
  };
  const getResubmitStatus = (p: any) =>
    initialProposalStatus({
      isFaculty,
      isAdmin,
      isOfficeBearer: isEC,
      wingPosition: committeeRole(p.committee_id),
    });
  const canCancelEvent = (p: any) =>
    ['active', 'faculty_approved', 'in_progress'].includes(p.status) && (isFaculty || isAdmin || isEC);
  const canChangeDate = (p: any) => p.status !== 'cancelled' && p.status !== 'completed' && (isFaculty || isAdmin || isEC || userCommittees.includes(p.committee_id));
  const canSendForReview = (p: any) => {
    if (p.status === 'cancelled' || p.status === 'completed') return false;
    if (isFaculty || isAdmin) return true;
    if (isEC) return p.status === 'pending_ec_approval' || p.status === 'rejected_by_head';
    return (
      userProfile?.committee_members?.some(
        (m: any) => m.committee_id === p.committee_id && normalizeCommitteePosition(m.position) === 'head',
      ) && p.status === 'pending_head_approval'
    );
  };
  const hasECApproved = (p: any) => (ecApprovals[p.id] || []).some((a: any) => a.user_id === userProfile?.id && a.approved);
  const getReviewTargets = (p: any) => {
    const values: ('cohead' | 'head' | 'ec')[] =
      isFaculty || isAdmin ? ['cohead', 'head', 'ec'] : isEC ? ['head'] : ['cohead'];
    return values.map((value) => ({ value, label: REVIEW_TARGET_LABELS[value] }));
  };

  const filtered = statusFilter === 'all' ? proposals : proposals.filter(p => p.status === statusFilter);

  if (pageLoading) {
    return <PortalLoadingScreen message="Loading proposals…" variant="events" />;
  }

  return (
    <div className="min-h-screen bg-mesh relative overflow-hidden">
      <DashboardAtmosphere />
      <PageHeader title="Event Proposals" gradientTitle />

      <div className="max-w-7xl mx-auto px-4 py-8 relative z-10">
        {/* Filter bar */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
          className="premium-card rounded-2xl p-4 mb-6 flex items-center gap-4 flex-wrap">
          <Filter className="w-5 h-5 text-indigo-400" />
          {FILTER_ORDER.map(s => (
            <motion.button key={s} whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${statusFilter === s
                ? 'bg-gradient-to-r from-indigo-500 to-purple-500 text-white shadow-md shadow-indigo-500/20'
                : 'bg-white/60 text-gray-500 hover:bg-white/80'}`}>
              {s === 'all' ? 'All' : STATUS_LABELS[s]?.replace(' (Active)', '') || s}
            </motion.button>
          ))}
          <span className="ml-auto text-xs text-gray-400 font-medium">{filtered.length} events</span>
        </motion.div>

        {/* Cards */}
        <div className="space-y-5">
          <AnimatePresence>
            {filtered.map((proposal, idx) => {
              const approvals = ecApprovals[proposal.id] || [];
              const approvedRows = approvals.filter((a: any) => a.approved);
              const ecProg = proposalEcProgress(proposalThresholds.proposal_ec_approval, approvedRows);
              const ecPct = ecProg.total > 0 ? (ecProg.done / ecProg.total) * 100 : 0;
              const grad = STATUS_GRADIENTS[proposal.status] || 'from-gray-400 to-gray-500';
              const required = proposal.proposer ? proposalStepsFor(proposal.proposer, proposal.committee_id) : [];
              const officeBearerProposed = proposedByOfficeBearer(proposal.proposer) && approvedRows.length === 0;
              const trailSteps = (['executive', 'officeBearers', 'faculty'] as const).filter(
                (step) =>
                  required.includes(step) ||
                  (step === 'officeBearers' && officeBearerProposed) ||
                  (step === 'executive' && !!proposal.head_approved_by) ||
                  (step === 'officeBearers' && approvedRows.length > 0) ||
                  (step === 'faculty' && !!proposal.faculty_approved_by),
              );
              const approverName = (id: string | null | undefined, joined?: { name?: string } | null) =>
                (id && (joined?.name || profilesMap[id]?.name)) || '';

              return (
                <motion.div key={proposal.id}
                  initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.45, delay: idx * 0.05 }}
                  className="premium-panel rounded-2xl p-6 relative overflow-hidden group hover:shadow-xl transition-all duration-300"
                >
                  {/* Top gradient accent */}
                  <div className={`absolute top-0 left-0 right-0 h-1 bg-gradient-to-r ${grad}`} />
                  {/* Decorative orb */}
                  <div className={`absolute -top-12 -right-12 w-36 h-36 rounded-full bg-gradient-to-br ${grad} opacity-[0.06] blur-3xl group-hover:opacity-[0.12] transition-all duration-500`} />

                  <div className="flex flex-col sm:flex-row justify-between items-start gap-2 mb-4 relative z-10">
                    <div className="flex-1 min-w-0">
                      <h3 className="text-lg sm:text-xl font-bold text-gray-900 break-words">{proposal.title}</h3>
                      <p className="text-sm text-gray-500 mt-1">{proposal.committee?.name}</p>
                      <p className="text-xs text-gray-400 mt-0.5">by {proposal.proposer?.name}</p>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-[11px] font-bold text-white bg-gradient-to-r ${grad} shadow-sm whitespace-nowrap shrink-0`}>
                      {STATUS_LABELS[proposal.status] || proposal.status}
                    </span>
                  </div>

                  <p className="text-gray-600 text-sm mb-4 relative z-10">{proposal.description}</p>
                  {Array.isArray(proposal.documents) && proposal.documents.length > 0 && (
                    <div className="mb-4 p-3 rounded-xl bg-indigo-50/60 border border-indigo-100 relative z-10">
                      <p className="text-xs font-semibold text-indigo-700 mb-1">Attachments</p>
                      <div className="space-y-1">
                        {proposal.documents.map((doc: any, i: number) => (
                          <a
                            key={`${proposal.id}-doc-${i}`}
                            href={doc.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block text-xs text-indigo-600 hover:text-indigo-800 truncate"
                          >
                            {doc.name || `Document ${i + 1}`}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 text-sm text-gray-500 mb-4 relative z-10">
                    <div><span className="font-medium text-gray-600">Date:</span> {proposal.date ? formatEventDays(proposal.date, proposal.end_date) : 'TBA'}</div>
                    {proposal.location && <div><span className="font-medium text-gray-600">Location:</span> {proposal.location}</div>}
                    {proposal.budget && <div><span className="font-medium text-gray-600">Budget:</span> ₹{proposal.budget.toLocaleString('en-IN')}</div>}
                  </div>

                  {/* Review Note */}
                  {proposal.review_note && (
                    <div className="mb-4 p-3 rounded-xl bg-gradient-to-r from-violet-50 to-purple-50 border border-violet-200/50 relative z-10">
                      <p className="text-xs font-semibold text-violet-700">Review Note</p>
                      <p className="text-sm text-violet-600 mt-0.5">{proposal.review_note}</p>
                    </div>
                  )}

                  {proposal.status === 'pending_ec_approval' && (
                    <div className="mb-4 p-4 rounded-xl bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/50 relative z-10">
                      <div className="flex items-center gap-2 mb-2">
                        <Users className="w-4 h-4 text-indigo-500" />
                        <span className="font-semibold text-indigo-800 text-sm">
                          Office bearers: {ecProg.done}/{ecProg.total}
                          {` (${officeBearerApproverLabel(proposalThresholds.proposal_ec_approval)})`}
                        </span>
                      </div>
                      <div className="w-full bg-indigo-100 rounded-full h-2 overflow-hidden">
                        <motion.div initial={{ width: 0 }} animate={{ width: `${ecPct}%` }}
                          transition={{ duration: 0.8 }} className="bg-gradient-to-r from-blue-500 to-indigo-500 h-2 rounded-full" />
                      </div>
                      {approvals.filter((a: any) => a.approved).length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {approvals.filter((a: any) => a.approved).map((a: any) => (
                            <span key={a.user_id} className="text-[10px] bg-white/80 text-indigo-600 px-2 py-0.5 rounded-full font-medium">✓ {a.profiles?.name}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {(trailSteps.length > 0 || proposal.associate_approved_by) && (
                    <div className="mb-4 p-3 rounded-xl bg-gray-50/80 relative z-10">
                      <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Approval Trail</p>
                      <div className="space-y-1.5">
                        {proposal.associate_approved_by && (
                          <div className="flex items-center gap-2 text-sm">
                            <div className="w-5 h-5 rounded-full bg-gradient-to-br from-violet-400 to-purple-600 flex items-center justify-center shrink-0">
                              <CheckCircle className="w-3 h-3 text-white" />
                            </div>
                            <span className="text-gray-600">
                              Associate:{' '}
                              {proposal.associate_approver?.name ||
                                profilesMap[proposal.associate_approved_by]?.name ||
                                '—'}
                            </span>
                          </div>
                        )}
                        {trailSteps.map((step) => {
                          const ecNames = approvedRows.map((a: any) => a.profiles?.name).filter(Boolean).join(', ');
                          const row =
                            step === 'executive'
                              ? {
                                  done: !!proposal.head_approved_by,
                                  label: 'Executive:',
                                  value: approverName(proposal.head_approved_by, proposal.head_approver),
                                  color: 'from-amber-400 to-orange-500',
                                }
                              : step === 'officeBearers' && officeBearerProposed
                                ? {
                                    done: true,
                                    label: 'Office bearers:',
                                    value: proposal.proposer?.name || '',
                                    color: 'from-blue-400 to-indigo-500',
                                  }
                              : step === 'officeBearers'
                                ? {
                                    done: ecProg.total > 0 && ecProg.done >= ecProg.total,
                                    label: `Office bearers (${ecProg.done}/${ecProg.total} slots, ${officeBearerApproverLabel(proposalThresholds.proposal_ec_approval)})`,
                                    value: ecNames,
                                    color: 'from-blue-400 to-indigo-500',
                                  }
                                : {
                                    done: !!proposal.faculty_approved_by,
                                    label: 'Faculty:',
                                    value: approverName(proposal.faculty_approved_by, proposal.faculty_approver),
                                    color: 'from-emerald-400 to-green-500',
                                  };
                          return (
                            <div key={step} className="flex items-start gap-2 text-sm">
                              {row.done ? (
                                <div className={`w-5 h-5 rounded-full bg-gradient-to-br ${row.color} flex items-center justify-center shrink-0`}>
                                  <CheckCircle className="w-3 h-3 text-white" />
                                </div>
                              ) : (
                                <div className="w-5 h-5 rounded-full border-2 border-dashed border-gray-300 shrink-0" />
                              )}
                              <span className={row.done ? 'text-gray-600' : 'text-gray-400'}>
                                <span className={row.done ? 'font-medium text-gray-700' : 'font-medium'}>{row.label}</span>
                                {row.value ? ` ${step === 'officeBearers' && !officeBearerProposed ? '— ' : ''}${row.value}` : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Rejection */}
                  {proposal.status === 'cancelled' && proposal.rejection_reason && (
                    <div className="mb-4 p-3 rounded-xl bg-gradient-to-r from-red-50 to-rose-50 border border-red-200/50 relative z-10">
                      <p className="text-xs font-bold text-red-600">Reason</p>
                      <p className="text-sm text-red-500 mt-0.5">{proposal.rejection_reason}</p>
                    </div>
                  )}

                  {proposal.status === 'rejected_by_head' && (isEC || isFaculty || isAdmin) && proposal.head_rejection_reason && (
                    <div className="mb-4 p-3 rounded-xl bg-gradient-to-r from-red-50 to-orange-50 border border-red-200/50 relative z-10">
                      <div className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-red-500" /><span className="text-xs font-bold text-red-700">Rejected by Executive</span></div>
                      <p className="text-sm text-red-500 mt-1">{proposal.head_rejection_reason}</p>
                    </div>
                  )}

                  {proposal.edit_history && Array.isArray(proposal.edit_history) && proposal.edit_history.length > 0 && (
                    <div className="relative z-10"><EditHistoryView history={proposal.edit_history} profiles={profilesMap} /></div>
                  )}

                  {/* ACTION BUTTONS */}
                  <div className="flex flex-wrap gap-2 mt-4 relative z-10">
                    {/* Remind button for pending proposals */}
                    {['pending_head_approval', 'pending_ec_approval', 'pending_faculty_approval', 'review_by_cohead'].includes(proposal.status) && (
                      <ReminderButton entityId={proposal.id} entityType="approval" />
                    )}
                    {canApproveAsAssociate(proposal) && (<>
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setEditResubmitTarget(null); setSelectedProposal(proposal); setShowEditModal(true); }} disabled={loading} className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><Edit className="w-4 h-4" /> Review & Edit</motion.button>
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => handleAssociateApprove(proposal)} disabled={loading} className="btn-gradient-green px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><CheckCircle className="w-4 h-4" /> Approve → Executive</motion.button>
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setSelectedProposal(proposal); setShowRejectModal(true); }} disabled={loading} className="btn-gradient-red px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><XCircle className="w-4 h-4" /> Reject</motion.button>
                    </>)}
                    {canApproveAsHead(proposal) && (<>
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setEditResubmitTarget(null); setSelectedProposal(proposal); setShowEditModal(true); }} disabled={loading} className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><Edit className="w-4 h-4" /> Review & Edit</motion.button>
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => handleHeadApprove(proposal)} disabled={loading} className="btn-gradient-green px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><CheckCircle className="w-4 h-4" /> Approve → Office bearers</motion.button>
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setSelectedProposal(proposal); setShowRejectModal(true); }} disabled={loading} className="btn-gradient-red px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><XCircle className="w-4 h-4" /> Reject</motion.button>
                    </>)}
                    {proposal.status === 'rejected_by_head' && canApproveAsEC(proposal) && (<>
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => handleAcceptRejection(proposal.id)} disabled={loading} className="bg-gray-600 hover:bg-gray-700 text-white px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50 transition-all"><CheckCircle className="w-4 h-4" /> Accept Rejection</motion.button>
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setSelectedProposal(proposal); setShowRevokeModal(true); }} disabled={loading} className="btn-gradient-amber px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><RotateCcw className="w-4 h-4" /> Revoke</motion.button>
                    </>)}
                    {proposal.status === 'pending_ec_approval' && canApproveAsEC(proposal) && !hasECApproved(proposal) && (<>
                      {canReviewEditAtEcOrFacultyStage(proposal) && !canResubmitOwn(proposal) && (
                        <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setEditResubmitTarget(null); setSelectedProposal(proposal); setShowEditModal(true); }} disabled={loading} className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><Edit className="w-4 h-4" /> Review & Edit</motion.button>
                      )}
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => handleECApprove(proposal.id)} disabled={loading} className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><Crown className="w-4 h-4" /> Approve as office bearer</motion.button>
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setSelectedProposal(proposal); setShowRejectModal(true); }} disabled={loading} className="btn-gradient-red px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><XCircle className="w-4 h-4" /> Reject</motion.button>
                    </>)}
                    {proposal.status === 'pending_ec_approval' && canApproveAsEC(proposal) && hasECApproved(proposal) && (
                      <>
                        {canReviewEditAtEcOrFacultyStage(proposal) && !canResubmitOwn(proposal) && (
                          <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setEditResubmitTarget(null); setSelectedProposal(proposal); setShowEditModal(true); }} disabled={loading} className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><Edit className="w-4 h-4" /> Review & Edit</motion.button>
                        )}
                        <span className="flex items-center gap-2 text-emerald-500 font-semibold text-sm"><CheckCircle className="w-5 h-5" /> You approved this</span>
                      </>
                    )}
                    {canApproveAsFaculty(proposal) && (<>
                      {canReviewEditAtEcOrFacultyStage(proposal) && !canResubmitOwn(proposal) && (
                        <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setEditResubmitTarget(null); setSelectedProposal(proposal); setShowEditModal(true); }} disabled={loading} className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><Edit className="w-4 h-4" /> Review & Edit</motion.button>
                      )}
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => handleFacultyApprove(proposal.id)} disabled={loading} className="btn-gradient-green px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><CheckCircle className="w-4 h-4" /> Faculty Approve</motion.button>
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setSelectedProposal(proposal); setRejectionReason(''); setShowRejectModal(true); }} disabled={loading} className="btn-gradient-red px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><XCircle className="w-4 h-4" /> Faculty Reject</motion.button>
                    </>)}
                    {canSendForReview(proposal) && (
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setSelectedProposal(proposal); const t = getReviewTargets(proposal); if (t.length) setReviewTarget(t[0].value); setShowSendReviewModal(true); }} disabled={loading} className="btn-gradient-purple px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><Send className="w-4 h-4" /> Send for Review</motion.button>
                    )}
                    {canCancelEvent(proposal) && (
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setSelectedProposal(proposal); setShowCancelModal(true); }} disabled={loading} className="bg-gradient-to-r from-red-400 to-rose-500 hover:from-red-500 hover:to-rose-600 text-white px-3 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50 transition-all shadow-sm"><Ban className="w-4 h-4" /> Cancel</motion.button>
                    )}
                    {canDeleteProposal(proposal) && (
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => handleDeleteProposal(proposal)} disabled={loading} className="bg-white border border-red-200 text-red-600 hover:bg-red-50 px-3 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50 transition-all"><Trash2 className="w-4 h-4" /> Delete</motion.button>
                    )}
                    {canChangeDate(proposal) && (
                      <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }} onClick={() => { setSelectedProposal(proposal); setNewDate(''); setShowDateModal(true); }} disabled={loading} className="btn-gradient-amber px-3 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"><CalendarDays className="w-4 h-4" /> Date</motion.button>
                    )}
                    {proposal.status === 'review_by_cohead' && !canApproveAsAssociate(proposal) && (
                      <div className="flex items-center gap-2 text-gray-400 text-sm"><Clock className="w-4 h-4" /> Waiting for Associate</div>
                    )}
                    {proposal.status === 'pending_head_approval' && !canApproveAsHead(proposal) && !canSendForReview(proposal) && (
                      <div className="flex items-center gap-2 text-gray-400 text-sm"><Clock className="w-4 h-4" /> Waiting for Executive</div>
                    )}
                    {proposal.status === 'pending_ec_approval' && !canApproveAsEC(proposal) && !canSendForReview(proposal) && (
                      <div className="flex items-center gap-2 text-gray-400 text-sm"><Clock className="w-4 h-4" /> Waiting for Office bearers</div>
                    )}
                    {proposal.status === 'pending_faculty_approval' && !canApproveAsFaculty(proposal) && (
                      <div className="flex items-center gap-2 text-gray-400 text-sm"><Clock className="w-4 h-4" /> Waiting for Faculty</div>
                    )}
                    {canResubmitOwn(proposal) && (
                      <motion.button
                        whileHover={{ scale: 1.04 }}
                        whileTap={{ scale: 0.96 }}
                        onClick={() => { setEditResubmitTarget(getResubmitStatus(proposal)); setSelectedProposal(proposal); setShowEditModal(true); }}
                        disabled={loading}
                        className="btn-gradient-purple px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50"
                      >
                        <RotateCcw className="w-4 h-4" /> Edit & Resubmit
                      </motion.button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          {filtered.length === 0 && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="premium-panel rounded-2xl p-16 text-center">
              <motion.div animate={{ y: [0, -8, 0] }} transition={{ duration: 3, repeat: Infinity }}><Sparkles className="w-16 h-16 mx-auto mb-4 text-indigo-200" /></motion.div>
              <p className="text-gray-400 font-semibold">No proposals found</p>
            </motion.div>
          )}
        </div>
      </div>

      {/* MODALS */}
      <AnimatePresence>
        {showRejectModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }} className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl">
              <h2 className="text-xl font-bold text-gray-900 mb-2">Reject Proposal</h2>
              <p className="text-sm text-gray-500 mb-4">Reason for rejecting &quot;{selectedProposal?.title}&quot;</p>
              <textarea value={rejectionReason} onChange={(e) => setRejectionReason(e.target.value)} rows={4} className="w-full px-4 py-3 border border-gray-200 rounded-xl mb-4 focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all" placeholder="Explain why..." />
              <div className="flex gap-3">
                <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={selectedProposal?.status === 'pending_faculty_approval' ? handleReject : handleReject} disabled={loading || !rejectionReason.trim()} className="flex-1 btn-gradient-red px-4 py-2.5 rounded-xl font-semibold disabled:opacity-50">{loading ? 'Rejecting...' : 'Reject'}</motion.button>
                <button onClick={() => { setShowRejectModal(false); setSelectedProposal(null); setRejectionReason(''); }} className="flex-1 bg-gray-100 text-gray-700 px-4 py-2.5 rounded-xl font-semibold hover:bg-gray-200 transition-colors">Cancel</button>
              </div>
            </motion.div>
          </motion.div>
        )}
        {showCancelModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }} className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl">
              <h2 className="text-xl font-bold text-red-600 mb-2">Cancel Event</h2>
              <p className="text-sm text-gray-500 mb-4">This will permanently cancel &quot;{selectedProposal?.title}&quot;</p>
              <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} rows={3} className="w-full px-4 py-3 border border-gray-200 rounded-xl mb-4 focus:ring-2 focus:ring-red-500 focus:border-transparent" placeholder="Reason..." />
              <div className="flex gap-3">
                <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={handleCancelEvent} disabled={loading || !cancelReason.trim()} className="flex-1 btn-gradient-red px-4 py-2.5 rounded-xl font-semibold disabled:opacity-50">{loading ? 'Cancelling...' : 'Cancel Event'}</motion.button>
                <button onClick={() => { setShowCancelModal(false); setSelectedProposal(null); setCancelReason(''); }} className="flex-1 bg-gray-100 text-gray-700 px-4 py-2.5 rounded-xl font-semibold hover:bg-gray-200 transition-colors">Go Back</button>
              </div>
            </motion.div>
          </motion.div>
        )}
        {showDateModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }} className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl">
              <h2 className="text-xl font-bold text-gray-900 mb-2">Change Date</h2>
              <p className="text-sm text-gray-500 mb-4">Update date for &quot;{selectedProposal?.title}&quot;</p>
              <div className="grid grid-cols-2 gap-3 mb-3">
                <EventDateTimeFields
                  value={newDate}
                  onChange={setNewDate}
                  dateLabel="New date"
                  inputClassName="w-full px-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                  labelClassName="block text-xs font-semibold text-gray-600 mb-1"
                />
              </div>
              <textarea value={dateReason} onChange={(e) => setDateReason(e.target.value)} rows={2} className="w-full px-4 py-3 border border-gray-200 rounded-xl mb-4 focus:ring-2 focus:ring-amber-500 focus:border-transparent" placeholder="Reason (optional)" />
              <div className="flex gap-3">
                <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={handleChangeDate} disabled={loading || !newDate} className="flex-1 btn-gradient-amber px-4 py-2.5 rounded-xl font-semibold disabled:opacity-50">{loading ? 'Updating...' : 'Update Date'}</motion.button>
                <button onClick={() => { setShowDateModal(false); setSelectedProposal(null); setNewDate(''); setDateReason(''); }} className="flex-1 bg-gray-100 text-gray-700 px-4 py-2.5 rounded-xl font-semibold hover:bg-gray-200 transition-colors">Cancel</button>
              </div>
            </motion.div>
          </motion.div>
        )}
        {showSendReviewModal && selectedProposal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }} className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl">
              <h2 className="text-xl font-bold text-gray-900 mb-2">Send for Review</h2>
              <p className="text-sm text-gray-500 mb-4">Send &quot;{selectedProposal?.title}&quot; for review</p>
              <label className="block text-sm font-medium text-gray-600 mb-1.5">Send to:</label>
              <select value={reviewTarget} onChange={(e) => setReviewTarget(e.target.value as any)} className="w-full px-4 py-3 border border-gray-200 rounded-xl mb-3 focus:ring-2 focus:ring-purple-500 focus:border-transparent">
                {getReviewTargets(selectedProposal).map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <textarea value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} rows={3} className="w-full px-4 py-3 border border-gray-200 rounded-xl mb-4 focus:ring-2 focus:ring-purple-500 focus:border-transparent" placeholder="Note (optional)" />
              <div className="flex gap-3">
                <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={handleSendForReview} disabled={loading} className="flex-1 btn-gradient-purple px-4 py-2.5 rounded-xl font-semibold disabled:opacity-50">{loading ? 'Sending...' : 'Send'}</motion.button>
                <button onClick={() => { setShowSendReviewModal(false); setSelectedProposal(null); setReviewNote(''); }} className="flex-1 bg-gray-100 text-gray-700 px-4 py-2.5 rounded-xl font-semibold hover:bg-gray-200 transition-colors">Cancel</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {showEditModal && selectedProposal && (
        <EditEventModal
          event={selectedProposal}
          resubmitToStatus={editResubmitTarget}
          onClose={() => { setShowEditModal(false); setSelectedProposal(null); setEditResubmitTarget(null); }}
          onSuccess={loadProposals}
        />
      )}
      {showRevokeModal && selectedProposal && <RevokeModal event={selectedProposal} onClose={() => { setShowRevokeModal(false); setSelectedProposal(null); }} onSuccess={loadProposals} />}
    </div>
  );
}

export default function ProposalsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-mesh flex items-center justify-center text-gray-600">Loading proposals…</div>}>
      <ProposalsPageClient />
    </Suspense>
  );
}

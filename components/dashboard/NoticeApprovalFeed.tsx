'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import toast from 'react-hot-toast';
import {
  executiveRoleCountsForProposalEc,
  normalizeProposalThresholds,
  proposalEcSatisfied,
  PROPOSAL_STAGE,
  type NormalizedProposalThresholds,
} from '@/lib/proposal-workflow-rules';
import { isPresidentOrVicePresident } from '@/lib/event-logistics';
import { notifyFaculty } from '@/lib/wing-duties';

type ProposalRow = {
  id: string;
  title: string | null;
  status: string;
  committee_id: string | null;
  head_approved_by: string | null;
  committees?: { name?: string | null } | { name?: string | null }[] | null;
};

type PosterRow = {
  id: string;
  title: string | null;
  stage: 'leadership' | 'faculty';
  committees?: { name?: string | null } | { name?: string | null }[] | null;
};

const PENDING = [
  'review_by_cohead',
  'pending_head_approval',
  'pending_second_head_approval',
  'pending_ec_approval',
  'pending_faculty_approval',
];

function wingName(row: { committees?: ProposalRow['committees'] }): string {
  const committee = Array.isArray(row.committees) ? row.committees[0] : row.committees;
  return committee?.name || 'Wing';
}

function stageLabel(status: string): string {
  switch (status) {
    case 'review_by_cohead':
      return 'With the associate';
    case 'pending_head_approval':
    case 'pending_second_head_approval':
      return 'With the executive';
    case 'pending_ec_approval':
      return 'With the office bearers';
    case 'pending_faculty_approval':
      return 'With faculty';
    default:
      return 'Waiting for approval';
  }
}

export default function NoticeApprovalFeed({ onCount }: { onCount?: (count: number) => void }) {
  const supabase = createClient();
  const [proposals, setProposals] = useState<ProposalRow[]>([]);
  const [posters, setPosters] = useState<PosterRow[]>([]);
  const [busyId, setBusyId] = useState('');
  const [rejectFor, setRejectFor] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [reviewFor, setReviewFor] = useState('');
  const [reviewTarget, setReviewTarget] = useState<'cohead' | 'head' | 'ec'>('head');
  const [thresholds, setThresholds] = useState<NormalizedProposalThresholds>({
    proposal_head_approval: 'single_head',
    proposal_ec_approval: 'president_or_vp',
  });

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const [{ data: profile }, { data: memberships }, { data: config }] = await Promise.all([
      supabase.from('profiles').select('is_faculty, is_admin, executive_role').eq('id', user.id).maybeSingle(),
      supabase.from('committee_members').select('committee_id, position').eq('user_id', user.id),
      supabase.from('workflow_config').select('config').eq('workflow_type', 'approval_thresholds').maybeSingle(),
    ]);
    const rules = normalizeProposalThresholds((config?.config || null) as Record<string, unknown> | null);
    setThresholds(rules);
    const isFaculty = profile?.is_faculty === true;
    const isAdmin = profile?.is_admin === true;
    const isOffice = !!profile?.executive_role;
    const headCommittees = new Set(
      (memberships || [])
        .filter((row) => String(row.position || '').toLowerCase() === 'head')
        .map((row) => row.committee_id),
    );
    const associateCommittees = new Set(
      (memberships || [])
        .filter((row) => String(row.position || '').toLowerCase() === 'co_head')
        .map((row) => row.committee_id),
    );

    const { data: rows } = await supabase
      .from('events')
      .select('id, title, status, committee_id, head_approved_by, committees(name)')
      .in('status', PENDING)
      .order('created_at', { ascending: false })
      .limit(8);

    const visible = ((rows || []) as ProposalRow[]).filter((row) => {
      if (row.status === 'pending_ec_approval') {
        return isOffice && executiveRoleCountsForProposalEc(profile?.executive_role, rules.proposal_ec_approval);
      }
      if (isFaculty) return true;
      if (row.status === 'pending_faculty_approval') return false;
      if (isAdmin) return true;
      if (row.status === 'pending_head_approval' || row.status === 'pending_second_head_approval') {
        return !!row.committee_id && headCommittees.has(row.committee_id);
      }
      if (row.status === 'review_by_cohead') {
        return !!row.committee_id && associateCommittees.has(row.committee_id);
      }
      return false;
    });
    setProposals(visible);

    const posterLists: PosterRow[] = [];
    if (isPresidentOrVicePresident(profile?.executive_role)) {
      const { data: leadershipPosters } = await supabase
        .from('events')
        .select('id, title, committees(name)')
        .eq('poster_status', 'pending_president_approval')
        .order('updated_at', { ascending: false })
        .limit(6);
      posterLists.push(...((leadershipPosters || []) as Omit<PosterRow, 'stage'>[]).map((row) => ({ ...row, stage: 'leadership' as const })));
    }
    if (isFaculty) {
      const { data: posterRows } = await supabase
        .from('events')
        .select('id, title, committees(name)')
        .eq('poster_status', 'pending_faculty_approval')
        .order('updated_at', { ascending: false })
        .limit(6);
      posterLists.push(...((posterRows || []) as Omit<PosterRow, 'stage'>[]).map((row) => ({ ...row, stage: 'faculty' as const })));
    }
    setPosters(posterLists);
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    onCount?.(proposals.length + posters.length);
  }, [onCount, posters.length, proposals.length]);

  async function approveProposal(row: ProposalRow) {
    setBusyId(row.id);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      if (row.status === PROPOSAL_STAGE.associate) {
        const { error } = await supabase.from('events').update({
          status: PROPOSAL_STAGE.executive,
          associate_approved_by: user.id,
          associate_approved_at: new Date().toISOString(),
        }).eq('id', row.id);
        if (error) throw error;
      } else if (row.status === 'pending_head_approval' || row.status === 'pending_second_head_approval') {
        const { error } = await supabase.from('events').update({
          status: PROPOSAL_STAGE.officeBearers,
          head_approved_by: user.id,
          head_approved_at: new Date().toISOString(),
        }).eq('id', row.id);
        if (error) throw error;
      } else if (row.status === 'pending_ec_approval') {
        const { error: upsertError } = await supabase.from('ec_approvals').upsert({
          event_id: row.id,
          user_id: user.id,
          approved: true,
          approved_at: new Date().toISOString(),
        });
        if (upsertError) throw upsertError;
        const { data: approvals } = await supabase
          .from('ec_approvals')
          .select('approved, profiles(executive_role)')
          .eq('event_id', row.id)
          .eq('approved', true);
        if (proposalEcSatisfied(thresholds.proposal_ec_approval, (approvals || []) as never)) {
          const { error } = await supabase.from('events').update({ status: 'pending_faculty_approval' }).eq('id', row.id);
          if (error) throw error;
        }
      } else if (row.status === 'pending_faculty_approval') {
        const { error } = await supabase.from('events').update({
          status: 'active',
          faculty_approved_by: user.id,
          faculty_approved_at: new Date().toISOString(),
        }).eq('id', row.id);
        if (error) throw error;
      }
      toast.success('Approval recorded');
      await load();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Could not approve');
    } finally {
      setBusyId('');
    }
  }

  async function rejectProposal(row: ProposalRow) {
    const reason = rejectReason.trim();
    if (!reason) {
      toast.error('Add a reason');
      return;
    }
    setBusyId(row.id);
    try {
      const update = row.status === 'pending_head_approval' || row.status === 'pending_second_head_approval'
        ? {
            status: 'rejected_by_head',
            rejection_reason: reason,
            head_rejection_reason: reason,
            head_rejected_at: new Date().toISOString(),
          }
        : { status: 'cancelled', rejection_reason: reason };
      const { error } = await supabase.from('events').update(update).eq('id', row.id);
      if (error) throw error;
      toast.success('Rejected');
      setRejectFor('');
      setRejectReason('');
      await load();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Could not reject');
    } finally {
      setBusyId('');
    }
  }

  async function sendForReview(row: ProposalRow) {
    setBusyId(row.id);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const statusMap = { cohead: 'review_by_cohead', head: 'pending_head_approval', ec: 'pending_ec_approval' };
      const { error } = await supabase.from('events').update({
        status: statusMap[reviewTarget],
        review_sent_by: user?.id,
        review_sent_at: new Date().toISOString(),
      }).eq('id', row.id);
      if (error) throw error;
      toast.success('Sent for review');
      setReviewFor('');
      await load();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Could not send');
    } finally {
      setBusyId('');
    }
  }

  async function approvePoster(row: PosterRow) {
    setBusyId(row.id);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (row.stage === 'leadership') {
        const { error } = await supabase.from('events').update({
          poster_status: 'pending_faculty_approval',
        }).eq('id', row.id);
        if (error) throw error;
        await notifyFaculty(supabase, {
          type: 'poster_approval',
          title: 'Poster waiting for faculty',
          message: `The poster for "${row.title || 'an event'}" was approved by the president or vice president and now needs faculty approval.`,
          link: `/dashboard/event-detail/${row.id}`,
          related_id: row.id,
        });
        toast.success('Approved. Sent to faculty.');
      } else {
        const { error } = await supabase.from('events').update({
          poster_status: 'approved',
          poster_faculty_notes: null,
          poster_faculty_reviewed_at: new Date().toISOString(),
          poster_faculty_reviewed_by: user?.id,
        }).eq('id', row.id);
        if (error) throw error;
        toast.success('Poster approved');
      }
      await load();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Could not approve poster');
    } finally {
      setBusyId('');
    }
  }

  async function rejectPoster(row: PosterRow) {
    const reason = rejectReason.trim();
    if (!reason) {
      toast.error('Add a reason');
      return;
    }
    setBusyId(row.id);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from('events').update({
        poster_status: 'rejected',
        poster_url: null,
        poster_faculty_notes: reason,
        poster_faculty_reviewed_at: new Date().toISOString(),
        poster_faculty_reviewed_by: user?.id,
      }).eq('id', row.id);
      if (error) throw error;
      toast.success('Poster rejected');
      setRejectFor('');
      setRejectReason('');
      await load();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Could not reject poster');
    } finally {
      setBusyId('');
    }
  }

  if (proposals.length === 0 && posters.length === 0) return null;

  return (
    <div className="premium-panel rounded-2xl p-4 space-y-3">
      {proposals.map((row) => (
        <div key={row.id} className="rounded-xl border border-gray-200 bg-white px-3 py-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-700">Proposal to accept</p>
          <p className="text-sm font-semibold text-gray-900 mt-1">{row.title || 'Event'}</p>
          <p className="text-xs text-gray-500 mt-0.5">{wingName(row)} · {stageLabel(row.status)}</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" disabled={busyId === row.id} onClick={() => void approveProposal(row)} className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold disabled:opacity-50">Approve</button>
            <button type="button" disabled={busyId === row.id} onClick={() => { setRejectFor(`proposal:${row.id}`); setReviewFor(''); }} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold disabled:opacity-50">Reject</button>
            <button type="button" disabled={busyId === row.id} onClick={() => { setReviewFor(row.id); setRejectFor(''); }} className="px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-semibold text-gray-800 disabled:opacity-50">Send for review</button>
          </div>
          {rejectFor === `proposal:${row.id}` && (
            <div className="mt-2 flex gap-2">
              <input value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} placeholder="Reason" className="flex-1 border rounded-lg px-2 py-1 text-sm" />
              <button type="button" onClick={() => void rejectProposal(row)} className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold">Confirm</button>
            </div>
          )}
          {reviewFor === row.id && (
            <div className="mt-2 flex gap-2">
              <select value={reviewTarget} onChange={(event) => setReviewTarget(event.target.value as 'cohead' | 'head' | 'ec')} className="border rounded-lg px-2 py-1 text-sm">
                <option value="cohead">Associate</option>
                <option value="head">Executive</option>
                <option value="ec">Office bearers</option>
              </select>
              <button type="button" onClick={() => void sendForReview(row)} className="px-3 py-1 rounded-lg bg-indigo-600 text-white text-xs font-semibold">Send</button>
            </div>
          )}
        </div>
      ))}
      {posters.map((row) => (
        <div key={row.id} className="rounded-xl border border-gray-200 bg-white px-3 py-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700">
            {row.stage === 'leadership' ? 'Poster for the president or vice president' : 'Poster for faculty'}
          </p>
          <p className="text-sm font-semibold text-gray-900 mt-1">{row.title || 'Event'}</p>
          <p className="text-xs text-gray-500 mt-0.5">{wingName(row)}</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" disabled={busyId === row.id} onClick={() => void approvePoster(row)} className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold disabled:opacity-50">Approve</button>
            <button type="button" disabled={busyId === row.id} onClick={() => { setRejectFor(`poster:${row.id}`); setReviewFor(''); }} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold disabled:opacity-50">Reject</button>
          </div>
          {rejectFor === `poster:${row.id}` && (
            <div className="mt-2 flex gap-2">
              <input value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} placeholder="Reason" className="flex-1 border rounded-lg px-2 py-1 text-sm" />
              <button type="button" onClick={() => void rejectPoster(row)} className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold">Confirm</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

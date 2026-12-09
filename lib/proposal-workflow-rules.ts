/**
 * Rules for event proposal approval (executive → office bearers → faculty).
 * Config is stored in workflow_config.workflow_type = 'approval_thresholds'.
 */

/** DB status for each approval step. Statuses keep their legacy names. */
export const PROPOSAL_STAGE = {
  associate: 'review_by_cohead',
  executive: 'pending_head_approval',
  officeBearers: 'pending_ec_approval',
  faculty: 'pending_faculty_approval',
} as const;

/** A proposal starts one step above whoever proposed it. */
export function initialProposalStatus(opts: {
  isFacultyOrAdmin: boolean;
  isOfficeBearer: boolean;
  wingPosition: string | null | undefined;
}): string {
  if (opts.isFacultyOrAdmin) return 'active';
  if (opts.isOfficeBearer) return PROPOSAL_STAGE.faculty;
  const pos = String(opts.wingPosition || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (pos === 'head') return PROPOSAL_STAGE.officeBearers;
  return PROPOSAL_STAGE.executive;
}

export type ProposalHeadApprovalMode = 'single_head' | 'two_heads';

/** EC secretariat roles that count toward proposal EC approval */
export const EC_SECRETARY_TIER = ['secretary', 'associate_secretary'] as const;
export const EC_JOINT_TIER = ['joint_secretary', 'associate_joint_secretary'] as const;
export const EC_ANY_ONE_ROLES = [...EC_SECRETARY_TIER, ...EC_JOINT_TIER] as const;

export type ProposalEcApprovalMode = 'any_one_secretariat' | 'tiered_pair';

export type NormalizedProposalThresholds = {
  proposal_head_approval: ProposalHeadApprovalMode;
  proposal_ec_approval: ProposalEcApprovalMode;
};

export function normalizeProposalThresholds(raw: Record<string, unknown> | null | undefined): NormalizedProposalThresholds {
  const r = raw || {};
  // The associate step replaced the second-head option, so one executive approval always suffices.
  const head: ProposalHeadApprovalMode = 'single_head';

  let ec = r.proposal_ec_approval as ProposalEcApprovalMode | undefined;
  if (ec !== 'any_one_secretariat' && ec !== 'tiered_pair') {
    const legacy = r.ec_approval_mode as string | undefined;
    if (legacy === 'one_from_each_tier') ec = 'tiered_pair';
    else ec = 'any_one_secretariat';
  }

  return { proposal_head_approval: head, proposal_ec_approval: ec };
}

export function executiveRoleCountsForProposalEc(
  executiveRole: string | null | undefined,
  mode: ProposalEcApprovalMode,
): boolean {
  if (!executiveRole) return false;
  if (mode === 'any_one_secretariat') {
    return (EC_ANY_ONE_ROLES as readonly string[]).includes(executiveRole);
  }
  return (
    (EC_SECRETARY_TIER as readonly string[]).includes(executiveRole) ||
    (EC_JOINT_TIER as readonly string[]).includes(executiveRole)
  );
}

export type EcApprovalRow = {
  approved?: boolean | null;
  profiles?: { executive_role?: string | null } | null;
};

export function proposalEcSatisfied(mode: ProposalEcApprovalMode, approvals: EcApprovalRow[]): boolean {
  const list = approvals.filter((a) => a.approved === true);
  if (mode === 'any_one_secretariat') {
    return list.some((a) => (EC_ANY_ONE_ROLES as readonly string[]).includes(a.profiles?.executive_role || ''));
  }
  const hasSec = list.some((a) => (EC_SECRETARY_TIER as readonly string[]).includes(a.profiles?.executive_role || ''));
  const hasJoint = list.some((a) => (EC_JOINT_TIER as readonly string[]).includes(a.profiles?.executive_role || ''));
  return hasSec && hasJoint;
}

/** Progress for UI: satisfied slots / required slots */
export function proposalEcProgress(mode: ProposalEcApprovalMode, approvals: EcApprovalRow[]): { done: number; total: number } {
  const list = approvals.filter((a) => a.approved === true);
  if (mode === 'any_one_secretariat') {
    const ok = list.some((a) => (EC_ANY_ONE_ROLES as readonly string[]).includes(a.profiles?.executive_role || ''));
    return { done: ok ? 1 : 0, total: 1 };
  }
  const hasSec = list.some((a) => (EC_SECRETARY_TIER as readonly string[]).includes(a.profiles?.executive_role || ''));
  const hasJoint = list.some((a) => (EC_JOINT_TIER as readonly string[]).includes(a.profiles?.executive_role || ''));
  return { done: (hasSec ? 1 : 0) + (hasJoint ? 1 : 0), total: 2 };
}

export function describeProposalThresholds(c: NormalizedProposalThresholds): { head: string; ec: string } {
  return {
    head: 'An executive of the wing approves and sends it to the office bearers',
    ec:
      c.proposal_ec_approval === 'tiered_pair'
        ? 'Office bearers: one approver from Secretary / Associate Secretary and one from Joint / Associate Joint Secretary'
        : 'Office bearers: any one approval from Secretary, Associate Secretary, Joint Secretary, or Associate Joint Secretary',
  };
}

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
  isFaculty: boolean;
  isAdmin: boolean;
  isOfficeBearer: boolean;
  wingPosition: string | null | undefined;
}): string {
  if (opts.isFaculty) return 'active';
  // Office bearers still need faculty approval, including the President and Vice President who hold admin.
  if (opts.isOfficeBearer) return PROPOSAL_STAGE.faculty;
  if (opts.isAdmin) return 'active';
  const pos = String(opts.wingPosition || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (pos === 'head') return PROPOSAL_STAGE.officeBearers;
  return PROPOSAL_STAGE.executive;
}

export type ProposalStep = 'executive' | 'officeBearers' | 'faculty';

type Proposer = {
  is_faculty?: boolean | null;
  is_admin?: boolean | null;
  executive_role?: string | null;
  committee_members?: { committee_id?: string | null; position?: string | null }[] | null;
} | null | undefined;

/** Approval steps a proposal passes through, from the step above its proposer up to faculty. */
export function proposalStepsFor(proposer: Proposer, committeeId: string | null | undefined): ProposalStep[] {
  const membership = (proposer?.committee_members || []).find((m) => m.committee_id === committeeId);
  const start = initialProposalStatus({
    isFaculty: !!proposer?.is_faculty,
    isAdmin: !!proposer?.is_admin,
    isOfficeBearer: !!proposer?.executive_role,
    wingPosition: membership?.position,
  });
  if (start === PROPOSAL_STAGE.executive) return ['executive', 'officeBearers', 'faculty'];
  if (start === PROPOSAL_STAGE.officeBearers) return ['officeBearers', 'faculty'];
  if (start === PROPOSAL_STAGE.faculty) return ['faculty'];
  return [];
}

/** Office-bearer proposals count the proposer as the office-bearer approval. */
export function proposedByOfficeBearer(proposer: Proposer): boolean {
  return !!proposer?.executive_role && !proposer?.is_faculty;
}

export type ProposalHeadApprovalMode = 'single_head' | 'two_heads';

/** EC secretariat roles that count toward proposal EC approval */
export const EC_SECRETARY_TIER = ['secretary', 'associate_secretary'] as const;
export const EC_JOINT_TIER = ['joint_secretary', 'associate_joint_secretary'] as const;
export const EC_ANY_ONE_ROLES = [...EC_SECRETARY_TIER, ...EC_JOINT_TIER] as const;
export const EC_PRESIDENT_ROLES = ['president', 'vice_president'] as const;

export type ProposalEcApprovalMode = 'president_or_vp' | 'any_one_secretariat' | 'tiered_pair';

export type NormalizedProposalThresholds = {
  proposal_head_approval: ProposalHeadApprovalMode;
  proposal_ec_approval: ProposalEcApprovalMode;
};

export function normalizeProposalThresholds(raw: Record<string, unknown> | null | undefined): NormalizedProposalThresholds {
  const r = raw || {};
  // The associate step replaced the second-head option, so one executive approval always suffices.
  const head: ProposalHeadApprovalMode = 'single_head';

  let ec = r.proposal_ec_approval as ProposalEcApprovalMode | undefined;
  if (ec !== 'president_or_vp' && ec !== 'any_one_secretariat' && ec !== 'tiered_pair') {
    const legacy = r.ec_approval_mode as string | undefined;
    if (legacy === 'one_from_each_tier') ec = 'tiered_pair';
    else ec = 'president_or_vp';
  }

  return { proposal_head_approval: head, proposal_ec_approval: ec };
}

/** Roles where any single approval completes the office bearer step. */
function singleApproverRoles(mode: ProposalEcApprovalMode): readonly string[] | null {
  if (mode === 'president_or_vp') return EC_PRESIDENT_ROLES;
  if (mode === 'any_one_secretariat') return EC_ANY_ONE_ROLES;
  return null;
}

export function executiveRoleCountsForProposalEc(
  executiveRole: string | null | undefined,
  mode: ProposalEcApprovalMode,
): boolean {
  if (!executiveRole) return false;
  const single = singleApproverRoles(mode);
  if (single) return single.includes(executiveRole);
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
  const { done, total } = proposalEcProgress(mode, approvals);
  return done >= total;
}

/** Progress for UI: satisfied slots / required slots */
export function proposalEcProgress(mode: ProposalEcApprovalMode, approvals: EcApprovalRow[]): { done: number; total: number } {
  const list = approvals.filter((a) => a.approved === true);
  const single = singleApproverRoles(mode);
  if (single) {
    const ok = list.some((a) => single.includes(a.profiles?.executive_role || ''));
    return { done: ok ? 1 : 0, total: 1 };
  }
  const hasSec = list.some((a) => (EC_SECRETARY_TIER as readonly string[]).includes(a.profiles?.executive_role || ''));
  const hasJoint = list.some((a) => (EC_JOINT_TIER as readonly string[]).includes(a.profiles?.executive_role || ''));
  return { done: (hasSec ? 1 : 0) + (hasJoint ? 1 : 0), total: 2 };
}

/** Short wording for who signs the office bearer step. */
export function officeBearerApproverLabel(mode: ProposalEcApprovalMode): string {
  if (mode === 'president_or_vp') return 'President or Vice President';
  if (mode === 'tiered_pair') return 'sec. + joint sec.';
  return 'any one sec./joint sec.';
}

export function describeProposalThresholds(c: NormalizedProposalThresholds): { head: string; ec: string } {
  return {
    head: 'An executive of the wing approves and sends it to the office bearers',
    ec:
      c.proposal_ec_approval === 'president_or_vp'
        ? 'Office bearers: approval from the President or the Vice President'
        : c.proposal_ec_approval === 'tiered_pair'
          ? 'Office bearers: one approver from Secretary / Associate Secretary and one from Joint / Associate Joint Secretary'
          : 'Office bearers: any one approval from Secretary, Associate Secretary, Joint Secretary, or Associate Joint Secretary',
  };
}

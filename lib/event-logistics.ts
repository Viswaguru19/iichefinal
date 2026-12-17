/** Event and Logistics can assign a task on a proposed or in-progress event. */
export const LOGISTICS_TASK_EVENT_STATUSES = [
  'review_by_cohead',
  'pending_head_approval',
  'pending_second_head_approval',
  'pending_ec_approval',
  'pending_faculty_approval',
  'faculty_approved',
  'active',
  'in_progress',
] as const;

export function isPresidentOrVicePresident(role?: string | null): boolean {
  return role === 'president' || role === 'vice_president';
}

export function logisticsEventStage(status?: string | null): string {
  if (status === 'in_progress') return 'In progress';
  if (status === 'active' || status === 'faculty_approved') return 'Approved';
  return 'Proposed';
}

/** The proposing committee, or Event and Logistics, may assign an event task to a committee. */
export function canAssignTasksForEvent(
  memberships?: { committee_id?: string | null; committees?: { name?: string | null } | { name?: string | null }[] | null }[] | null,
  eventCommitteeId?: string | null,
): boolean {
  if (eventLogisticsCommitteeId(memberships)) return true;
  if (!eventCommitteeId) return false;
  return (memberships || []).some((membership) => membership.committee_id === eventCommitteeId);
}

/** Event and Logistics Wing assigns work across committees on event progress. */
export function isEventLogisticsCommittee(name?: string | null): boolean {
  const label = (name || '').toLowerCase();
  return label.includes('event') && label.includes('logistics');
}

export function eventLogisticsCommitteeId(
  memberships?: { committee_id?: string | null; committees?: { name?: string | null } | { name?: string | null }[] | null }[] | null,
): string | null {
  const row = (memberships || []).find((membership) => {
    const joined = membership.committees;
    const record = Array.isArray(joined) ? joined[0] : joined;
    return isEventLogisticsCommittee(record?.name);
  });
  return row?.committee_id || null;
}

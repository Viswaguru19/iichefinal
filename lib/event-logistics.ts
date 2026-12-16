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

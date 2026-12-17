import { insertPortalNotifications, type PortalNotificationInsert } from '@/lib/portal-notifications-client';

type CommitteeRef = { name?: string | null } | { name?: string | null }[] | null;
type Membership = { committees?: CommitteeRef; name?: string | null };

function committeeName(membership: Membership): string {
  const joined = membership.committees;
  const record = Array.isArray(joined) ? joined[0] : joined;
  return String(record?.name || membership.name || '').toLowerCase();
}

/** Multimedia and Content Creation, including the older Graphics name. */
export function isMultimediaMembership(memberships?: Membership[] | null): boolean {
  return (memberships || []).some((membership) => {
    const name = committeeName(membership);
    return name.includes('multimedia') || name.includes('graphics');
  });
}

/** Documentation and Liaison write the event report. Editorial is the older documentation name. */
export function canWriteEventReport(memberships?: Membership[] | null): boolean {
  return (memberships || []).some((membership) => {
    const name = committeeName(membership);
    return name.includes('documentation') || name.includes('liaison') || name.includes('editorial');
  });
}

async function notifyUsers(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  userIds: string[],
  note: Omit<PortalNotificationInsert, 'user_id'>,
) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return;
  await insertPortalNotifications(
    supabase,
    ids.map((user_id) => ({ ...note, user_id })),
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function notifyPresidentAndVicePresident(supabase: any, note: Omit<PortalNotificationInsert, 'user_id'>) {
  const { data } = await supabase
    .from('profiles')
    .select('id')
    .in('executive_role', ['president', 'vice_president']);
  await notifyUsers(supabase, (data || []).map((row: { id: string }) => row.id), note);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function notifyFaculty(supabase: any, note: Omit<PortalNotificationInsert, 'user_id'>) {
  const { data } = await supabase.from('profiles').select('id').eq('is_faculty', true);
  await notifyUsers(supabase, (data || []).map((row: { id: string }) => row.id), note);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function notifyMultimedia(supabase: any, note: Omit<PortalNotificationInsert, 'user_id'>) {
  const { data: wings } = await supabase
    .from('committees')
    .select('id, name')
    .or('name.ilike.%multimedia%,name.ilike.%graphics%');
  const ids = (wings || []).map((wing: { id: string }) => wing.id);
  if (!ids.length) return;
  const { data: members } = await supabase.from('committee_members').select('user_id').in('committee_id', ids);
  await notifyUsers(supabase, (members || []).map((row: { user_id: string }) => row.user_id), note);
}

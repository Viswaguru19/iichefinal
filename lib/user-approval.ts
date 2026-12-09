import type { ExecutiveRole, UserRole } from '@/types/database';

/** Synthetic office-bearers id used when head/co-head are added to that roster */
export const EXECUTIVE_COMMITTEE_SYNTHETIC_ID = '00000000-0000-0000-0000-000000000001';

export const EXECUTIVE_OFFICE_OPTIONS: { value: ExecutiveRole; label: string }[] = [
  { value: 'president', label: 'President' },
  { value: 'vice_president', label: 'Vice President' },
  { value: 'secretary', label: 'Secretary' },
  { value: 'treasurer', label: 'Treasurer' },
];

const CURRENT_OFFICE_POSTS = new Set<string>(EXECUTIVE_OFFICE_OPTIONS.map((option) => option.value));

/** President, Vice President, Secretary, and Treasurer. Older posts are not shown. */
export function isCurrentOfficePost(role?: string | null): boolean {
  return !!role && CURRENT_OFFICE_POSTS.has(role);
}

export function officePostLabel(role?: string | null): string {
  return EXECUTIVE_OFFICE_OPTIONS.find((option) => option.value === role)?.label || '';
}

export function committeePositionToUserRole(position: 'head' | 'co_head' | 'member'): UserRole {
  if (position === 'head') return 'committee_head';
  if (position === 'co_head') return 'committee_cohead';
  return 'committee_member';
}

export function officeBearerChoices(current?: string | null): { value: ExecutiveRole; label: string }[] {
  const options = [...EXECUTIVE_OFFICE_OPTIONS];
  if (current && !isCurrentOfficePost(current)) {
    options.unshift({ value: current as ExecutiveRole, label: 'Portal access kept' });
  }
  return options;
}

export function parseExecutiveOffice(value: string): ExecutiveRole | null {
  if (!value) return null;
  return value as ExecutiveRole;
}

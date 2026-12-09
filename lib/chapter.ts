export const CHAPTER_NAME = 'AIChE and IIChE AVVU SC';

export type Society = 'aiche' | 'iiche';

/** AIChE members are AIChE executives. IIChE members are IIChE associates. */
export function societyLabel(society?: string | null): 'AIChE Executive' | 'IIChE Associate' {
  return String(society || '').toLowerCase() === 'aiche' ? 'AIChE Executive' : 'IIChE Associate';
}

/** Wing role. Stored values stay head and co_head so existing records keep working. */
export function wingRoleLabel(position?: string | null): string {
  const value = String(position || '').toLowerCase().replace(/-/g, '_');
  if (value === 'head') return 'AIChE Executive';
  if (value === 'co_head' || value === 'cohead') return 'IIChE Associate';
  if (value === 'member') return 'Member';
  return '';
}

/** Header title for the signed-in member. AIChE members see AIChE; IIChE members see IIChE. */
export function chapterHeaderName(society?: string | null): string {
  return String(society || '').toLowerCase() === 'aiche' ? 'AIChE AVVU SC' : 'IIChE AVVU SC';
}

export function portalRoleLabel(person?: {
  society?: string | null;
  is_faculty?: boolean | null;
  is_admin?: boolean | null;
  role?: string | null;
} | null): string {
  const role = String(person?.role || '').toLowerCase();
  if (person?.is_admin || role === 'super_admin' || role === 'admin') return 'Admin';
  if (person?.is_faculty || role === 'faculty' || role === 'faculty_advisor') return 'Faculty';
  return societyLabel(person?.society);
}

/** Portal role badges for the header. Faculty are not chapter members. */
export function portalRoleBadges(person?: {
  society?: string | null;
  is_faculty?: boolean | null;
  is_admin?: boolean | null;
  admin_from_office?: boolean | null;
  role?: string | null;
} | null): string[] {
  const role = String(person?.role || '').toLowerCase();
  const isFaculty = !!person?.is_faculty || role === 'faculty' || role === 'faculty_advisor';
  if (isFaculty) return ['Faculty'];
  const badges = [String(person?.society || '').toLowerCase() === 'aiche' ? 'Executive' : 'Associate'];
  // President and Vice President get admin from their post; the badge is for appointed admins.
  const appointedAdmin = (!!person?.is_admin && !person?.admin_from_office) || role === 'super_admin' || role === 'admin';
  if (appointedAdmin) badges.push('Admin');
  return badges;
}

export function isDocumentationWing(name?: string | null): boolean {
  const n = String(name || '').toLowerCase();
  return n.includes('editorial') || n.includes('documentation');
}

export function isMultimediaWing(name?: string | null): boolean {
  const n = String(name || '').toLowerCase();
  return n.includes('graphics') || n.includes('multimedia');
}

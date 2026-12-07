export const CHAPTER_NAME = 'AIChE and IIChE AVVU SC';

export type Society = 'aiche' | 'iiche';

/** AIChE members are Executives. IIChE members are Associates. Admins and faculty keep their own roles. */
export function societyLabel(society?: string | null): 'Executive' | 'Associate' {
  return String(society || '').toLowerCase() === 'aiche' ? 'Executive' : 'Associate';
}

/** Header title for the signed-in member. Executives see AIChE; Associates see IIChE. */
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

export function isDocumentationWing(name?: string | null): boolean {
  const n = String(name || '').toLowerCase();
  return n.includes('editorial') || n.includes('documentation');
}

export function isMultimediaWing(name?: string | null): boolean {
  const n = String(name || '').toLowerCase();
  return n.includes('graphics') || n.includes('multimedia');
}

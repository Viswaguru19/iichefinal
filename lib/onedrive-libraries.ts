/**
 * OneDrive folders for Documents.
 * These are the folder addresses themselves, not sharing links. Sharing links show
 * "Sorry, something went wrong" on a laptop browser. A normal new tab lets Microsoft
 * reuse the Amrita account already signed in on that browser.
 */

const ONEDRIVE_ROOT = 'https://amritavishwavidyapeetham-my.sharepoint.com/personal/cemschair_cb_amrita_edu/_layouts/15/onedrive.aspx';

function onedriveFolder(path: string): string {
  return `${ONEDRIVE_ROOT}?id=${encodeURIComponent(path)}&ga=1`;
}

const CHAPTERS = '/personal/cemschair_cb_amrita_edu/Documents/StudentChapters';
const AVVU = `${CHAPTERS}/IIChE-SC-AVVU`;
const WINGS = `${AVVU}/wings`;

export type OnedriveAudience = 'everyone' | 'committee' | 'leadership' | 'officers';

export type OnedriveLibrary = {
  key: string;
  name: string;
  audience: OnedriveAudience;
  /** Committee folder is shown when the person's committee name contains this text. */
  committeeMatch?: string;
  url: string;
};

export const ONEDRIVE_LIBRARIES: OnedriveLibrary[] = [
  {
    key: 'documentation',
    name: 'Documentation and Communications',
    audience: 'everyone',
    url: onedriveFolder(`${WINGS}/Documentation and Communication/Documentation and Communication`),
  },
  {
    key: 'events',
    name: 'Event and Logistics',
    audience: 'committee',
    committeeMatch: 'Event and Logistics',
    url: onedriveFolder(`${WINGS}/Events and logistics`),
  },
  {
    key: 'k12',
    name: 'K-12 and Industrial Relations',
    audience: 'committee',
    committeeMatch: 'K-12',
    url: onedriveFolder(`${WINGS}/K12 and Industry`),
  },
  {
    key: 'liaison',
    name: 'Liaison',
    audience: 'everyone',
    url: onedriveFolder(`${WINGS}/Documentation and Communication/liaison`),
  },
  {
    key: 'multimedia',
    name: 'Multimedia and Content Creation',
    audience: 'committee',
    committeeMatch: 'Multimedia',
    url: onedriveFolder(`${WINGS}/Media`),
  },
  {
    key: 'pr',
    name: 'Public Relations and Human Resources',
    audience: 'committee',
    committeeMatch: 'Public Relations',
    url: onedriveFolder(`${WINGS}/PR and HR`),
  },
  {
    key: 'rnd',
    name: 'Research and Development',
    audience: 'committee',
    committeeMatch: 'Research and Development',
    url: onedriveFolder(`${WINGS}/R&D`),
  },
  {
    key: 'web',
    name: 'Web Development',
    audience: 'committee',
    committeeMatch: 'Web Development',
    url: onedriveFolder(`${WINGS}/Web`),
  },
  {
    key: 'student-chapters',
    name: 'Student Chapters',
    audience: 'leadership',
    url: onedriveFolder(CHAPTERS),
  },
  {
    key: 'iiche-avvu',
    name: 'IIChE AVVU',
    audience: 'officers',
    url: onedriveFolder(AVVU),
  },
];

export type OnedriveAccess = {
  isOfficeBearer: boolean;
  isFaculty: boolean;
  isAdmin: boolean;
  executiveRole?: string | null;
  committeeNames: string[];
};

/** President, vice president, and faculty open the Student Chapters folder. */
export function seesStudentChapters(access: OnedriveAccess): boolean {
  if (access.isFaculty) return true;
  return access.executiveRole === 'president' || access.executiveRole === 'vice_president';
}

/** Secretary and treasurer open the IIChE AVVU folder. */
export function seesIicheAvvu(access: OnedriveAccess): boolean {
  return access.executiveRole === 'secretary' || access.executiveRole === 'treasurer';
}

/** One folder for this login. Parent folders already contain the wings beneath them. */
export function onedriveOpenTargets(access: OnedriveAccess, libraries = ONEDRIVE_LIBRARIES): OnedriveLibrary[] {
  const ready = (key: string) => libraries.find((folder) => folder.key === key && folder.url);
  if (seesStudentChapters(access)) {
    const folder = ready('student-chapters');
    return folder ? [folder] : [];
  }
  if (seesIicheAvvu(access)) {
    const folder = ready('iiche-avvu');
    return folder ? [folder] : [];
  }
  const names = access.committeeNames.map((name) => name.toLowerCase());
  return libraries.filter((folder) => {
    if (folder.audience !== 'committee' || !folder.committeeMatch || !folder.url) return false;
    const match = folder.committeeMatch.toLowerCase();
    return names.some((name) => name.includes(match));
  });
}

export function onedriveAccessLabel(access: OnedriveAccess): string {
  if (seesStudentChapters(access)) return 'Opens the Student Chapters folder. The chapter and wing folders are inside it.';
  if (seesIicheAvvu(access)) return 'Opens the IIChE AVVU folder. The wing folders are inside it.';
  if (access.committeeNames.length > 0) return 'Opens your committee folder.';
  return 'No OneDrive folder is assigned to this login yet.';
}

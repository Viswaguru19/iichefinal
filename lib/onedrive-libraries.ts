/**
 * OneDrive folder links for Documents.
 * Paste each sharing link from OneDrive (Share → Copy link). Leave url empty until the link is ready.
 * A link opens in a new tab, so Microsoft uses the Outlook account already signed in on that browser.
 */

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
    url: 'https://amritavishwavidyapeetham-my.sharepoint.com/:f:/g/personal/cemschair_cb_amrita_edu/IgC7RsxFtY2iRaJs7Wo-DtLDAZd5vYWpPHECWGwvjl1akzo?e=BL84yg',
  },
  {
    key: 'events',
    name: 'Event and Logistics',
    audience: 'committee',
    committeeMatch: 'Event and Logistics',
    url: 'https://amritavishwavidyapeetham-my.sharepoint.com/:f:/r/personal/cemschair_cb_amrita_edu/Documents/StudentChapters/IIChE-SC-AVVU/wings/Events%20and%20logistics?d=w1a45618a8a2c4406a24ce8983e45c9b5&csf=1&web=1&e=m5DZBW',
  },
  {
    key: 'k12',
    name: 'K-12 and Industrial Relations',
    audience: 'committee',
    committeeMatch: 'K-12',
    url: 'https://amritavishwavidyapeetham-my.sharepoint.com/:f:/r/personal/cemschair_cb_amrita_edu/Documents/StudentChapters/IIChE-SC-AVVU/wings/K12%20and%20Industry?d=w41db96519ede48248465fbdf30e36524&csf=1&web=1&e=KbfPRA',
  },
  {
    key: 'liaison',
    name: 'Liaison',
    audience: 'everyone',
    url: 'https://amritavishwavidyapeetham-my.sharepoint.com/:f:/g/personal/cemschair_cb_amrita_edu/IgCKjwZIb4FgTKc_tjKZxw9eAUql-jY_wvjfwNZ5FgnyjjU?e=ye99p6',
  },
  {
    key: 'multimedia',
    name: 'Multimedia and Content Creation',
    audience: 'committee',
    committeeMatch: 'Multimedia',
    url: 'https://amritavishwavidyapeetham-my.sharepoint.com/:f:/r/personal/cemschair_cb_amrita_edu/Documents/StudentChapters/IIChE-SC-AVVU/wings/Media?d=wa983ce8e8c084ff6a8551e8d3b6c0ef7&csf=1&web=1&e=kWe8zm',
  },
  {
    key: 'pr',
    name: 'Public Relations and Human Resources',
    audience: 'committee',
    committeeMatch: 'Public Relations',
    url: 'https://amritavishwavidyapeetham-my.sharepoint.com/:f:/r/personal/cemschair_cb_amrita_edu/Documents/StudentChapters/IIChE-SC-AVVU/wings/PR%20and%20HR?d=w6b0a8bb543744c468e19e84960053c7f&csf=1&web=1&e=GatGax',
  },
  {
    key: 'rnd',
    name: 'Research and Development',
    audience: 'committee',
    committeeMatch: 'Research and Development',
    url: 'https://amritavishwavidyapeetham-my.sharepoint.com/:f:/r/personal/cemschair_cb_amrita_edu/Documents/StudentChapters/IIChE-SC-AVVU/wings/R%26D?d=w6b4a4f72ca73413e93c931273f057268&csf=1&web=1&e=OSNTtj',
  },
  {
    key: 'web',
    name: 'Web Development',
    audience: 'committee',
    committeeMatch: 'Web Development',
    url: 'https://amritavishwavidyapeetham-my.sharepoint.com/:f:/r/personal/cemschair_cb_amrita_edu/Documents/StudentChapters/IIChE-SC-AVVU/wings/Web?d=wd957769f9e0d4a3da4421f12e4f7c6ab&csf=1&web=1&e=BF3TiH',
  },
  {
    key: 'student-chapters',
    name: 'Student Chapters',
    audience: 'leadership',
    url: 'https://amritavishwavidyapeetham-my.sharepoint.com/:f:/r/personal/cemschair_cb_amrita_edu/Documents/StudentChapters?d=w2aa4e2586ffa4f70ba9dcf9ad2f0d714&csf=1&web=1&e=B5PYNP',
  },
  {
    key: 'iiche-avvu',
    name: 'IIChE AVVU',
    audience: 'officers',
    url: 'https://amritavishwavidyapeetham-my.sharepoint.com/:f:/r/personal/cemschair_cb_amrita_edu/Documents/StudentChapters/IIChE-SC-AVVU?d=w7af1a0e12e084c7d88d5b5ac00cba713&csf=1&web=1&e=eHt4UO',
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

export function onedriveFoldersFor(access: OnedriveAccess, libraries = ONEDRIVE_LIBRARIES): OnedriveLibrary[] {
  const seeAllWings = access.isOfficeBearer;
  const names = access.committeeNames.map((name) => name.toLowerCase());
  return libraries.filter((folder) => {
    if (folder.audience === 'everyone') return true;
    if (folder.audience === 'committee' && folder.committeeMatch) {
      if (seeAllWings) return true;
      const match = folder.committeeMatch.toLowerCase();
      return names.some((name) => name.includes(match));
    }
    if (folder.audience === 'leadership') return seesStudentChapters(access);
    if (folder.audience === 'officers') return seesIicheAvvu(access);
    return false;
  });
}

export function onedriveAccessLabel(access: OnedriveAccess): string {
  const shared = 'Documentation and Liaison are open for everyone.';
  const allWings = access.isOfficeBearer;
  const chapters = seesStudentChapters(access);
  const avvu = seesIicheAvvu(access);
  if (allWings && chapters && avvu) {
    return `${shared} This login also opens every committee folder, the Student Chapters folder, and the IIChE AVVU folder.`;
  }
  if (allWings && chapters) return `${shared} This login also opens every committee folder and the Student Chapters folder.`;
  if (allWings && avvu) return `${shared} This login also opens every committee folder and the IIChE AVVU folder.`;
  if (allWings) return `${shared} This login also opens every committee folder.`;
  if (chapters && access.committeeNames.length > 0) {
    return `${shared} This login also opens its committee folder and the Student Chapters folder.`;
  }
  if (chapters) return `${shared} This login also opens the Student Chapters folder.`;
  if (access.committeeNames.length > 0) return `${shared} This login also opens its committee folder.`;
  return shared;
}

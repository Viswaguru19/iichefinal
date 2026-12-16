'use client';

import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { onedriveAccessLabel, onedriveOpenTargets, type OnedriveAccess } from '@/lib/onedrive-libraries';

const OUTLOOK_KEY = 'iiche-outlook-connected';

function openUrl(url: string) {
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function openSavedOnedrive(access: OnedriveAccess) {
  if (typeof window === 'undefined' || window.localStorage.getItem(OUTLOOK_KEY) !== '1') return;
  onedriveOpenTargets(access).forEach((folder) => {
    if (folder.url) openUrl(folder.url);
  });
}

export default function OnedriveLibraries({ access }: { access: OnedriveAccess }) {
  const folders = onedriveOpenTargets(access);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    setConnected(window.localStorage.getItem(OUTLOOK_KEY) === '1');
  }, []);

  function openFolders() {
    folders.forEach((folder) => openUrl(folder.url));
    window.localStorage.setItem(OUTLOOK_KEY, '1');
    setConnected(true);
  }

  return (
    <section className="premium-panel rounded-2xl p-5 sm:p-6">
      <h2 className="text-lg font-extrabold text-gray-900">OneDrive documents</h2>
      <p className="text-sm text-gray-500 mt-1 max-w-2xl">{onedriveAccessLabel(access)}</p>
      {folders.length === 0 ? null : connected ? (
        <div className="mt-4">
          <p className="text-sm text-gray-600">Opening with the Outlook account already signed in on this browser.</p>
          <button type="button" onClick={openFolders} className="mt-3 btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2">
            Open OneDrive <ExternalLink className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-gray-600 max-w-2xl">
            The first time on this browser, sign in with your Amrita account on the page that opens. If that page says something went wrong, this browser is signed into a different Microsoft account. Sign out of it, then open OneDrive again and choose the Amrita email.
          </p>
          <button type="button" onClick={openFolders} className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2">
            Sign in and open OneDrive <ExternalLink className="w-4 h-4" />
          </button>
        </div>
      )}
    </section>
  );
}

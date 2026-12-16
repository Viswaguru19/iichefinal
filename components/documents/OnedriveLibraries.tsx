'use client';

import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { onedriveAccessLabel, onedriveOpenTargets, type OnedriveAccess } from '@/lib/onedrive-libraries';

const OUTLOOK_KEY = 'iiche-outlook-connected';
const OUTLOOK_LOGIN = 'https://outlook.office.com/mail/';

function openUrl(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer');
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
  const [started, setStarted] = useState(false);

  useEffect(() => {
    setConnected(window.localStorage.getItem(OUTLOOK_KEY) === '1');
  }, []);

  function signIn() {
    openUrl(OUTLOOK_LOGIN);
    setStarted(true);
  }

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
            Sign in with your Amrita Outlook account once on this browser. After that, OneDrive opens with the same account.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={signIn} className="bg-sky-600 text-white px-4 py-2 rounded-xl text-sm font-semibold">
              Sign in with Outlook
            </button>
            <button
              type="button"
              onClick={openFolders}
              disabled={!started}
              className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              Open OneDrive <ExternalLink className="w-4 h-4" />
            </button>
          </div>
          {!started && <p className="text-xs text-gray-500">Sign in first, then open OneDrive.</p>}
        </div>
      )}
    </section>
  );
}

'use client';

import { ExternalLink, FolderOpen } from 'lucide-react';
import { onedriveAccessLabel, onedriveFoldersFor, type OnedriveAccess, type OnedriveLibrary } from '@/lib/onedrive-libraries';

function openOnedrive(folder: OnedriveLibrary) {
  if (!folder.url) return;
  window.open(folder.url, '_blank', 'noopener,noreferrer');
}

export default function OnedriveLibraries({ access }: { access: OnedriveAccess }) {
  const folders = onedriveFoldersFor(access);

  return (
    <section className="premium-panel rounded-2xl p-4 sm:p-5 mb-6">
      <h2 className="text-lg font-extrabold text-gray-900">OneDrive</h2>
      <p className="text-sm text-gray-500 mt-1 max-w-2xl">
        Opens in OneDrive with the Outlook account already signed in on this browser. {onedriveAccessLabel(access)}
      </p>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {folders.map((folder) => {
          const ready = Boolean(folder.url);
          return (
            <button
              key={folder.key}
              type="button"
              disabled={!ready}
              onClick={() => openOnedrive(folder)}
              className="premium-card text-left rounded-2xl p-4 hover:shadow-lg hover:-translate-y-0.5 transition disabled:hover:translate-y-0 disabled:hover:shadow-none disabled:opacity-80"
            >
              <FolderOpen className="w-8 h-8 text-sky-500" />
              <h3 className="mt-3 font-bold text-gray-900 leading-snug">{folder.name}</h3>
              <p className="mt-2 text-xs font-semibold inline-flex items-center gap-1 text-indigo-700">
                {ready ? (
                  <>
                    Open in OneDrive <ExternalLink className="w-3.5 h-3.5" />
                  </>
                ) : (
                  'Link not added yet'
                )}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}

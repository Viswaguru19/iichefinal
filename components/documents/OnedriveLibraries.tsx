'use client';

import { ExternalLink } from 'lucide-react';
import { onedriveAccessLabel, onedriveOpenTargets, type OnedriveAccess } from '@/lib/onedrive-libraries';

export default function OnedriveLibraries({ access }: { access: OnedriveAccess }) {
  const folders = onedriveOpenTargets(access);

  return (
    <section className="premium-panel rounded-2xl p-5 sm:p-6">
      <h2 className="text-lg font-extrabold text-gray-900">OneDrive documents</h2>
      <p className="text-sm text-gray-500 mt-1 max-w-2xl">{onedriveAccessLabel(access)}</p>
      {folders.length === 0 ? null : (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-gray-600 max-w-2xl">
            Opens the folder in SharePoint. Sign in with your Amrita account if the page asks. On a Mac, stay in the browser so it does not switch to Outlook.
          </p>
          <div className="flex flex-wrap gap-2">
            {folders.map((folder) => (
              <a
                key={folder.key}
                href={folder.url}
                target="_blank"
                className="btn-gradient-blue px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2"
              >
                Open in SharePoint <ExternalLink className="w-4 h-4" />
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

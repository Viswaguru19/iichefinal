import type { MetadataRoute } from 'next';
import { buildPwaManifestIcons } from '@/lib/pwa-icons';

export const dynamic = 'force-dynamic';

/** Portal app — separate from IIChE Chat (`/chat/manifest.webmanifest`). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/portal',
    name: 'AIChE and IIChE AVVU SC',
    short_name: 'AIChE and IIChE AVVU SC',
    description: 'AIChE and IIChE AVVU SC portal — events, forms, attendance, and wing workflows.',
    start_url: '/dashboard',
    scope: '/dashboard',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0a0a0a',
    theme_color: '#7DD3C0',
    categories: ['education', 'productivity'],
    icons: buildPwaManifestIcons(),
  } as MetadataRoute.Manifest;
}

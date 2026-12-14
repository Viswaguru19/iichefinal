import { redirect } from 'next/navigation';
import { getKickoffSiteUrl } from '@/lib/kickoff';

export const dynamic = 'force-dynamic';

export default function SchedulePage() {
  redirect(`${getKickoffSiteUrl()}/schedule`);
}

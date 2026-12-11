'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import Link from 'next/link';
import { Briefcase, Power, RefreshCw } from 'lucide-react';
import { isPortalAdmin } from '@/lib/permissions';
import DashboardAtmosphere from '@/components/react-bits/DashboardAtmosphere';
import GradientText from '@/components/react-bits/GradientText';
import SecondYearHiringBoard, { type HiringApplicant } from '@/components/hiring/SecondYearHiringBoard';
import RubricEditor from '@/components/hiring/RubricEditor';
import PortalLoadingScreen from '@/components/PortalLoadingScreen';
import { HIRING_RUBRIC, normalizeRubric, type RubricItem } from '@/lib/hiring-rubric';
import { isApplicationEmail } from '@/lib/hiring-application-email';
import { SidebarMenuButton } from '@/components/dashboard/DashboardShell';

type CommitteeOpt = { id: string; name: string };
type AppRow = HiringApplicant;

export default function DashboardHiringPage() {
  const supabase = createClient();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [isActive, setIsActive] = useState(false);
  const [applications, setApplications] = useState<AppRow[]>([]);
  const [committeeNames, setCommitteeNames] = useState<Record<string, string>>({});
  const [canToggle, setCanToggle] = useState(false);
  const [rubric, setRubric] = useState<RubricItem[]>(HIRING_RUBRIC);
  const [savingRubric, setSavingRubric] = useState(false);
  const [applicantYear, setApplicantYear] = useState<'2nd' | '3rd'>('2nd');

  const load = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      router.push('/login');
      return;
    }

    const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single();
    if (!profile || (profile as { hiring_portal_only?: boolean }).hiring_portal_only) {
      router.push('/hiring/portal');
      return;
    }

    const admin = isPortalAdmin(profile);
    const { data: allowed } = await supabase.rpc('can_access_hiring', { p_uid: user.id });
    if (allowed !== true) {
      toast.error('Hiring is limited to the people an admin selected.');
      router.push('/dashboard');
      return;
    }

    setCanToggle(admin);

    const { data: settings } = await supabase.from('hiring_settings').select('is_active, rubric').single();
    const settingsRow = settings as { is_active?: boolean; rubric?: unknown } | null;
    setIsActive(!!settingsRow?.is_active);
    setRubric(normalizeRubric(settingsRow?.rubric));

    if (admin) {
      await supabase.rpc('sync_second_year_hiring_applications');
      await supabase.rpc('sync_aiche_executive_hiring_applications');
    }

    const { data: com } = await supabase.from('committees').select('id, name').eq('type', 'regular').eq('active', true).order('name');
    const clist = (com as CommitteeOpt[]) || [];
    setCommitteeNames(Object.fromEntries(clist.map((c) => [c.id, c.name])));

    const { data: apps } = await supabase
      .from('hiring_applications')
      .select('*')
      .is('removed_at', null)
      .order('created_at', { ascending: false });

    const list = (apps as AppRow[]) || [];
    setApplications(list);
    setLoading(false);

    if (list.some((app) => !isApplicationEmail(app.email))) {
      void fetch('/api/hiring/extract-emails', { method: 'POST' })
        .then(async (response) => {
          const body = await response.json().catch(() => ({}));
          const emails = body?.emails as Record<string, string> | undefined;
          if (!response.ok || !emails) return;
          setApplications((current) =>
            current.map((app) => (emails[app.id] ? { ...app, email: emails[app.id] } : app)),
          );
        })
        .catch(() => undefined);
    }
  }, [router, supabase]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel('hiring-live-marks')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'hiring_applications' }, (payload) => {
        const row = payload.new as AppRow | undefined;
        if (!row?.id) return;
        setApplications((current) => current.map((app) => (app.id === row.id ? { ...app, ...row } : app)));
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase]);

  const promoteLastYear = async () => {
    if (!confirm("Move last year's IIChE associates to AIChE executive in the same wing? This year's associates stay.")) return;
    const { data, error } = await supabase.rpc('promote_hired_associates_to_executives');
    if (error) {
      toast.error(error.message);
      return;
    }
    const result = data as { ok?: boolean; promoted?: number; error?: string } | null;
    if (!result?.ok) {
      toast.error(result?.error === 'forbidden' ? 'Not allowed' : 'Could not update members');
      return;
    }
      toast.success(result.promoted ? `Moved ${result.promoted} associate(s) to AIChE executive.` : 'No earlier associates to move.');
  };

  const saveRubric = async (next: RubricItem[]) => {
    setSavingRubric(true);
    const { data: row } = await supabase.from('hiring_settings').select('id').limit(1).maybeSingle();
    const id = (row as { id?: string } | null)?.id;
    if (!id) {
      toast.error('Hiring settings row missing');
      setSavingRubric(false);
      return;
    }
    const { error } = await supabase.from('hiring_settings').update({ rubric: next }).eq('id', id);
    setSavingRubric(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setRubric(next);
    toast.success('Rubric updated.');
  };

  const toggleHiring = async () => {
    if (!canToggle) return;
    const next = !isActive;
    const { data: row } = await supabase.from('hiring_settings').select('id').limit(1).maybeSingle();
    const id = (row as { id?: string } | null)?.id;
    if (!id) {
      toast.error('Hiring settings row missing');
      return;
    }
    const { error: e1 } = await supabase.from('hiring_settings').update({ is_active: next }).eq('id', id);
    if (e1) {
      toast.error(e1.message);
      return;
    }
    if (next) {
      const { error: e2 } = await supabase.rpc('sync_cohead_hiring_positions');
      if (e2) {
        toast.error(e2.message);
        await supabase.from('hiring_settings').update({ is_active: false }).eq('id', id);
        return;
      }
      toast.success('Hiring is on.');
    } else {
      const { error: e3 } = await supabase.rpc('close_system_hiring_positions');
      if (e3) toast.error(e3.message);
      toast.success('Hiring deactivated.');
    }
    setIsActive(next);
  };

  if (loading) {
    return <PortalLoadingScreen message="Loading hiring…" variant="community" />;
  }

  return (
    <div className="min-h-screen bg-mesh relative overflow-hidden">
      <DashboardAtmosphere />
      <nav className="premium-panel shadow-sm relative z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <SidebarMenuButton />
            <Briefcase className="w-6 h-6 text-teal-600" />
            <GradientText
              className="!mx-0 text-xl font-bold"
              colors={['#0f766e', '#2563eb', '#0891b2', '#0f766e']}
              animationSpeed={8}
            >
              Hiring
            </GradientText>
          </h1>
          <Link href="/dashboard" className="text-indigo-600 hover:underline text-sm">
            ← Dashboard
          </Link>
        </div>
      </nav>

      <div className="max-w-7xl mx-auto px-4 py-8 space-y-8 relative z-10">
        {canToggle && (
          <div className="premium-panel rounded-2xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Hiring visibility</h2>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => load()}
                  className="p-3 rounded-xl bg-white/80 border border-white/60 text-gray-700 hover:bg-white"
                  title="Refresh"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={promoteLastYear}
                  className="px-4 py-3 rounded-xl bg-white/80 border border-white/60 text-sm font-semibold text-indigo-800 hover:bg-white"
                >
                  Next year: AIChE
                </button>
                <button
                  type="button"
                  onClick={toggleHiring}
                  className={`flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-white ${
                    isActive ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  <Power className="w-5 h-5" />
                  {isActive ? 'Turn hiring off' : 'Turn hiring on'}
                </button>
              </div>
            </div>
            <RubricEditor rubric={rubric} saving={savingRubric} onSave={saveRubric} />
            {!isActive && (
              <p className="text-amber-800 text-sm mt-4 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                While off, visitors see that recruitment is closed.
              </p>
            )}
          </div>
        )}

        <SecondYearHiringBoard
          key={applicantYear}
          title={applicantYear === '2nd' ? '2nd year applicants' : '3rd year applicants'}
          headerExtra={
            <div className="inline-flex rounded-xl border border-gray-200 bg-white p-1 text-sm font-semibold">
              <button
                type="button"
                onClick={() => {
                  setApplicantYear('2nd');
                  void load();
                }}
                className={`px-3 py-1.5 rounded-lg ${applicantYear === '2nd' ? 'bg-indigo-700 text-white' : 'text-gray-700'}`}
              >
                2nd year
              </button>
              <button
                type="button"
                onClick={() => {
                  setApplicantYear('3rd');
                  void load();
                }}
                className={`px-3 py-1.5 rounded-lg ${applicantYear === '3rd' ? 'bg-indigo-700 text-white' : 'text-gray-700'}`}
              >
                3rd year
              </button>
            </div>
          }
          applications={applications.filter((app) =>
            applicantYear === '3rd' ? app.year_of_study === 'AIChE executive' : app.year_of_study !== 'AIChE executive',
          )}
          committees={Object.entries(committeeNames).map(([id, name]) => ({ id, name }))}
          rubric={rubric}
          canEmail
          onSaved={() => load()}
        />
      </div>
    </div>
  );
}

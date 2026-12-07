import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import ApprovalActions from '@/components/dashboard/ApprovalActions';

export default async function UserApprovalsPage() {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (!profile || ((profile as any).role !== 'super_admin' && (profile as any).role !== 'faculty_advisor' && !(profile as any).is_faculty)) {
    redirect('/dashboard');
  }

  const { data: pendingUsers } = await supabase
    .from('profiles')
    .select('*')
    .eq('approved', false)
    .order('created_at', { ascending: false });

  const { data: committees } = await supabase
    .from('committees')
    .select('*')
    .eq('active', true)
    .order('name');

  return (
    <div className="min-h-screen bg-mesh">
      <nav className="glass-strong shadow-lg shadow-indigo-500/5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16 items-center">
            <h1 className="text-2xl font-bold text-gradient">User Approvals</h1>
            <Link href="/dashboard/admin" className="text-gray-500 hover:text-indigo-600 transition">
              ← Back to Admin
            </Link>
          </div>
        </div>
      </nav>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="glass rounded-2xl p-6">
          <h2 className="text-xl font-bold text-gradient mb-2">
            Pending user sign-ups ({pendingUsers?.length || 0})
          </h2>
          <p className="text-sm text-gray-500 mb-6">
            New accounts waiting for faculty/committee assignment — separate from event proposal workflow.
          </p>

          {(!pendingUsers || pendingUsers.length === 0) && (
            <p className="text-gray-400 text-center py-8">No pending approvals</p>
          )}

          <div className="space-y-4">
            {(pendingUsers as any)?.map((user: any) => (
              <ApprovalActions key={user.id} user={user} committees={(committees as any) || []} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

import PortalName from '@/components/PortalName';
import { createClient } from '@/lib/supabase/server';
import Link from 'next/link';
import { Users } from 'lucide-react';
import { portalRoleLabel } from '@/lib/chapter';

export default async function CommitteesPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const isLoggedIn = !!user;

  const { data: committees } = await supabase
    .from('committees')
    .select('*')
    .eq('type', 'regular')
    .eq('active', true)
    .order('name');

  // Get members separately
  const { data: allMembersRaw } = await supabase
    .from('committee_members')
    .select('committee_id, position, profiles(id, name, avatar_url, society, is_faculty, is_admin, role)')
    .in('position', ['head', 'co_head']);

  // Resolve avatar URLs from storage paths so public site shows latest profile photos
  const allMembers =
    allMembersRaw?.map((m: any) => {
      let avatarUrl: string | null = null;
      if (m.profiles?.avatar_url) {
        const { data } = supabase.storage
          .from('avatars')
          .getPublicUrl(m.profiles.avatar_url);
        avatarUrl = data.publicUrl;
      }
      return {
        ...m,
        profiles: {
          ...m.profiles,
          avatar_url: avatarUrl,
        },
      };
    }) || [];

  return (
    <div className="min-h-screen bg-mesh">
      <nav className="glass-strong shadow-lg shadow-indigo-500/5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16 items-center">
            <Link href="/" className="text-2xl font-bold text-gradient"><PortalName /></Link>
            <div className="flex gap-4 items-center">
              <Link href="/committees" className="text-indigo-600 font-medium">Wings</Link>
              <Link href="/events" className="text-gray-600 hover:text-indigo-600 transition">Events</Link>
              <Link href="/kickoff" className="text-gray-600 hover:text-indigo-600 transition">Kickoff</Link>
              {isLoggedIn ? (
                <Link href="/dashboard" className="btn-gradient-blue px-4 py-2 rounded-xl font-semibold">Dashboard</Link>
              ) : (
                <Link href="/login" className="btn-gradient-blue px-4 py-2 rounded-xl font-semibold">Login</Link>
              )}
            </div>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold text-gradient mb-4">Our Wings</h1>
          <p className="text-xl text-gray-500">
            AIChE members are AIChE executives. IIChE members are IIChE associates. Next year an associate becomes an executive in the same wing. Office bearers are shared.
          </p>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {committees?.map((committee: any) => {
            const members = allMembers?.filter((m: any) => m.committee_id === committee.id) || [];
            const heads = members.filter((m: any) => m.position === 'head');
            const coHeads = members.filter((m: any) => m.position === 'co_head');

            return (
              <Link
                key={committee.id}
                href={`/committees/${committee.id}`}
                className="glass rounded-2xl hover:shadow-xl hover:scale-[1.02] transition-all p-6 block flex flex-col h-full"
              >
                <div className="flex items-center gap-4 mb-4">
                  <div className="bg-gradient-to-br from-blue-500 to-indigo-500 p-3 rounded-xl text-white">
                    <Users className="w-6 h-6" />
                  </div>
                  <h3 className="text-xl font-bold text-gray-900">{committee.name}</h3>
                </div>
                {committee.description && (
                  <p className="text-gray-600 mb-4 flex-grow">{committee.description}</p>
                )}

                <div className="mt-auto space-y-3">
                  {heads.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-gray-500 mb-2">AICHE EXECUTIVES</p>
                      <div className="flex flex-wrap gap-2">
                        {heads.map((member: any) => (
                          <div key={member.profiles.id} className="flex items-center gap-2 bg-gray-50 rounded-full px-3 py-1">
                            {member.profiles.avatar_url ? (
                              <img src={member.profiles.avatar_url} alt={member.profiles.name} className="w-6 h-6 rounded-full object-cover" />
                            ) : (
                              <div className="w-6 h-6 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold">
                                {member.profiles.name.charAt(0)}
                              </div>
                            )}
                            <span className="text-sm text-gray-700">{member.profiles.name}</span>
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{portalRoleLabel(member.profiles)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {coHeads.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-gray-500 mb-2">IICHE ASSOCIATES</p>
                      <div className="flex flex-wrap gap-2">
                        {coHeads.map((member: any) => (
                          <div key={member.profiles.id} className="flex items-center gap-2 bg-gray-50 rounded-full px-3 py-1">
                            {member.profiles.avatar_url ? (
                              <img src={member.profiles.avatar_url} alt={member.profiles.name} className="w-6 h-6 rounded-full object-cover" />
                            ) : (
                              <div className="w-6 h-6 rounded-full bg-green-600 flex items-center justify-center text-white text-xs font-bold">
                                {member.profiles.name.charAt(0)}
                              </div>
                            )}
                            <span className="text-sm text-gray-700">{member.profiles.name}</span>
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{portalRoleLabel(member.profiles)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}

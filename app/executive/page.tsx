import PortalName from '@/components/PortalName';
import { isCurrentOfficePost } from '@/lib/user-approval';
import { createClient } from '@/lib/supabase/server';
import Link from 'next/link';
import { MessageSquare, Crown, Star } from 'lucide-react';
import ChatButton from '@/components/ChatButton';
import ExecutiveMemberCard from '@/components/ExecutiveMemberCard';

export default async function ExecutiveCommitteePage() {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  const isLoggedIn = !!user;

  const { data: executiveMembers } = await supabase
    .from('profiles')
    .select('id, name, email, avatar_url, executive_role, society')
    .not('executive_role', 'is', null)
    .order('executive_role');

  const { data: committeeHeads, error } = await supabase
    .from('committee_members')
    .select(`
      id,
      position,
      user_id,
      committee_id,
      profiles!committee_members_user_id_fkey(id, name, email),
      committees!committee_members_committee_id_fkey(name)
    `)
    .in('position', ['head', 'co_head'])
    .neq('committee_id', '00000000-0000-0000-0000-000000000001');

  console.log('Committee heads error:', error);
  console.log('Committee heads count:', committeeHeads?.length);
  console.log('First member:', committeeHeads?.[0]);

  const roleOrder: Record<string, number> = {
    president: 1,
    vice_president: 2,
    secretary: 3,
    treasurer: 4,
  };

  const sortedMembers = ((executiveMembers as any[]) || [])
    .filter((member) => isCurrentOfficePost(member.executive_role))
    .sort((a, b) => (roleOrder[a.executive_role] || 99) - (roleOrder[b.executive_role] || 99));

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16 items-center">
            <Link href="/" className="text-2xl font-bold text-blue-600"><PortalName /></Link>
            <div className="flex gap-4">
              <Link href="/committees" className="text-gray-700 hover:text-blue-600">Wings</Link>
              <Link href="/events" className="text-gray-700 hover:text-blue-600">Events</Link>
              <Link href="/executive" className="text-blue-600 font-medium">Office bearers</Link>
              {isLoggedIn ? (
                <Link href="/dashboard" className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700">Dashboard</Link>
              ) : (
                <Link href="/login" className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700">Login</Link>
              )}
            </div>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="text-center mb-12">
          <Crown className="w-16 h-16 text-yellow-500 mx-auto mb-4" />
          <h1 className="text-4xl font-bold text-gray-900 mb-4">Office bearers</h1>
          <p className="text-xl text-gray-600">
            President, Vice President, Secretary, and Treasurer serve both AIChE and IIChE. AIChE executives are eligible.
          </p>
        </div>

        {sortedMembers.length === 0 ? (
          <p className="text-center text-gray-500">No office bearers assigned yet.</p>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {sortedMembers.map((member) => (
              <ExecutiveMemberCard key={member.id} member={member} showChat={!!user} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

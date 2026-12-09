'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import {
    Users,
    Search,
    Filter,
    Edit,
    Trash2,
    Key,
    Mail,
    Shield,
    CheckCircle,
    XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { UserRole, ExecutiveRole } from '@/types/database';
import { officeBearerChoices } from '@/lib/user-approval';
import { wingRoleLabel } from '@/lib/chapter';
import PortalLoadingScreen from '@/components/PortalLoadingScreen';
import { canManageMemberPasswords } from '@/lib/member-password';

export default function UserManagementPage() {
    const [users, setUsers] = useState<any[]>([]);
    const [filteredUsers, setFilteredUsers] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [roleFilter, setRoleFilter] = useState<string>('all');
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [selectedUser, setSelectedUser] = useState<any>(null);
    const [showEditModal, setShowEditModal] = useState(false);
    const [passwordResult, setPasswordResult] = useState<{
        name: string;
        email: string;
        tempPassword: string;
        emailed: boolean;
        emailError?: string | null;
    } | null>(null);
    const [resettingUserId, setResettingUserId] = useState<string | null>(null);

    const supabase = createClient();
    const router = useRouter();

    useEffect(() => {
        checkAccess();
    }, []);

    useEffect(() => {
        filterUsers();
    }, [users, searchQuery, roleFilter, statusFilter]);

    async function checkAccess() {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return router.push('/login');

        const { data: profile } = await supabase
            .from('profiles')
            .select('is_admin, is_faculty, role')
            .eq('id', user.id)
            .single();

        if (!canManageMemberPasswords(profile)) {
            toast.error('Access denied: Admin or Faculty only');
            return router.push('/dashboard');
        }

        await loadUsers();
        setLoading(false);
    }

    async function loadUsers() {
        const { data, error } = await supabase
            .from('profiles')
            .select(`
        *,
        committee_members(
          committee:committees(id, name),
          position
        )
      `)
            .order('created_at', { ascending: false });

        if (error) {
            toast.error('Failed to load users');
            return;
        }

        setUsers(data || []);
    }

    function filterUsers() {
        let filtered = [...users];

        // Search filter
        if (searchQuery) {
            filtered = filtered.filter(
                (user) =>
                    user.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                    user.email.toLowerCase().includes(searchQuery.toLowerCase())
            );
        }

        // Role filter
        if (roleFilter !== 'all') {
            filtered = filtered.filter((user) => user.role === roleFilter);
        }

        // Status filter
        if (statusFilter === 'active') {
            filtered = filtered.filter((user) => user.is_active);
        } else if (statusFilter === 'inactive') {
            filtered = filtered.filter((user) => !user.is_active);
        } else if (statusFilter === 'pending_signup') {
            filtered = filtered.filter((user) => !user.approved);
        }

        setFilteredUsers(filtered);
    }

    async function updateUserRole(
        userId: string,
        newRole: UserRole,
        executiveRole?: ExecutiveRole | null,
        isFaculty?: boolean
    ) {
        try {
            const { error } = await supabase
                .from('profiles')
                .update({
                    role: newRole,
                    executive_role: executiveRole,
                    // If explicitly passed, update is_faculty; otherwise leave unchanged
                    ...(typeof isFaculty === 'boolean' ? { is_faculty: isFaculty } : {}),
                })
                .eq('id', userId);

            if (error) throw error;

            toast.success('User role updated successfully');
            await loadUsers();
            setShowEditModal(false);
        } catch (error: any) {
            toast.error(error.message);
        }
    }

    async function toggleUserStatus(userId: string, currentStatus: boolean) {
        try {
            const { error } = await supabase
                .from('profiles')
                .update({ is_active: !currentStatus })
                .eq('id', userId);

            if (error) throw error;

            toast.success(`User ${!currentStatus ? 'activated' : 'deactivated'} successfully`);
            await loadUsers();
        } catch (error: any) {
            toast.error(error.message);
        }
    }

    async function resetUserPassword(user: { id: string; name?: string; email?: string }) {
        if (
            !confirm(
                `Issue a temporary password for ${user.name || user.email}? They must change it the next time they sign in.`,
            )
        ) {
            return;
        }
        setResettingUserId(user.id);
        try {
            const res = await fetch('/api/admin/reset-member-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: user.id }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error || 'Could not reset password');
            setPasswordResult({
                name: user.name || 'Member',
                email: body.email || user.email || '',
                tempPassword: body.tempPassword,
                emailed: body.emailed === true,
                emailError: body.emailError,
            });
            toast.success('Temporary password created');
        } catch (error: any) {
            toast.error(error.message);
        } finally {
            setResettingUserId(null);
        }
    }

    async function updateUserEmail(userId: string, currentEmail: string) {
        const newEmail = prompt('Enter new email address:', currentEmail);
        if (!newEmail || !newEmail.includes('@')) {
            toast.error('Invalid email address');
            return;
        }

        try {
            const { error } = await supabase
                .from('profiles')
                .update({ email: newEmail })
                .eq('id', userId);

            if (error) throw error;

            toast.success('Email updated successfully');
            await loadUsers();
        } catch (error: any) {
            toast.error(error.message);
        }
    }

    if (loading) {
        return <PortalLoadingScreen message="Loading users…" />;
    }

    return (
        <div className="min-h-screen bg-mesh">
            {/* Header */}
            <div className="glass-strong shadow-lg shadow-indigo-500/5">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <Users className="w-8 h-8 text-indigo-600" />
                            <div>
                                <h1 className="text-3xl font-bold text-gradient">User Management</h1>
                                <p className="text-gray-500 mt-1">
                                    {filteredUsers.length} users
                                    {users.filter((u) => !u.approved).length > 0 && (
                                        <span className="text-amber-700">
                                            {' '}
                                            · {users.filter((u) => !u.approved).length} awaiting signup approval
                                        </span>
                                    )}
                                </p>
                            </div>
                        </div>
                        <button
                            onClick={() => router.push('/dashboard/admin')}
                            className="btn-gradient-blue px-4 py-2 rounded-xl font-semibold"
                        >
                            Back to Admin
                        </button>
                    </div>
                </div>
            </div>

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
                {users.filter((u) => !u.approved).length > 0 && (
                    <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                        <span className="font-semibold">{users.filter((u) => !u.approved).length} user(s)</span>{' '}
                        need signup approval (same queue as User Approvals).{' '}
                        <Link href="/dashboard/admin/approvals" className="font-medium text-amber-950 underline underline-offset-2">
                            Open user approvals
                        </Link>
                    </div>
                )}

                {/* Filters */}
                <div className="glass rounded-2xl p-6 mb-6">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {/* Search */}
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
                            <input
                                type="text"
                                placeholder="Search by name or email..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                            />
                        </div>

                        {/* Role Filter */}
                        <select
                            value={roleFilter}
                            onChange={(e) => setRoleFilter(e.target.value)}
                            className="px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                        >
                            <option value="all">All Roles</option>
                            <option value="admin">Admin</option>
                            <option value="faculty_advisor">Faculty Advisor</option>
                            <option value="secretary">Secretary</option>
                            <option value="treasurer">Treasurer</option>
                            <option value="committee_head">AIChE Executive</option>
                            <option value="committee_cohead">IIChE Associate</option>
                            <option value="committee_member">Member</option>
                        </select>

                        {/* Status Filter */}
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                        >
                            <option value="all">All status</option>
                            <option value="pending_signup">Awaiting signup approval</option>
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                        </select>
                    </div>
                </div>

                {/* Users Table */}
                <div className="glass rounded-2xl overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b">
                                <tr>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        User
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Role
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Committees
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Status
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Actions
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="bg-white divide-y divide-gray-200">
                                {filteredUsers.map((user) => (
                                    <tr key={user.id} className="hover:bg-gray-50">
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <div className="flex items-center">
                                                <div className="flex-shrink-0 h-10 w-10">
                                                    <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center">
                                                        <span className="text-blue-600 font-semibold">
                                                            {user.name.charAt(0).toUpperCase()}
                                                        </span>
                                                    </div>
                                                </div>
                                                <div className="ml-4">
                                                    <div className="text-sm font-medium text-gray-900">{user.name}</div>
                                                    <div className="text-sm text-gray-500">{user.email}</div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <div className="text-sm text-gray-900">
                                                {user.role === 'committee_head'
                                                    ? 'AIChE Executive'
                                                    : user.role === 'committee_cohead'
                                                      ? 'IIChE Associate'
                                                      : user.role === 'committee_member'
                                                        ? 'Member'
                                                        : user.role.replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase())}
                                            </div>
                                            {user.executive_role && (
                                                <div className="text-xs text-blue-600">
                                                    EC: {user.executive_role.replace(/_/g, ' ')}
                                                </div>
                                            )}
                                            {user.is_faculty && (
                                                <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 text-[11px] text-purple-700 border border-purple-100">
                                                    <Shield className="w-3 h-3" />
                                                    <span>Faculty</span>
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-6 py-4">
                                            <div className="text-sm text-gray-900">
                                                {user.committee_members?.map((cm: any, idx: number) => (
                                                    <div key={idx} className="mb-1">
                                                        {cm.committee.name}
                                                        <span className="text-xs text-gray-500 ml-1">({wingRoleLabel(cm.position) || cm.position})</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <div className="flex flex-col gap-1">
                                                {!user.approved && (
                                                    <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-amber-100 text-amber-900 w-fit">
                                                        Awaiting signup approval
                                                    </span>
                                                )}
                                                {user.is_active ? (
                                                    <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800 w-fit">
                                                        Active
                                                    </span>
                                                ) : (
                                                    <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-red-100 text-red-800 w-fit">
                                                        Inactive
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                                            <div className="flex gap-2">
                                                <button
                                                    onClick={() => {
                                                        setSelectedUser(user);
                                                        setShowEditModal(true);
                                                    }}
                                                    className="text-blue-600 hover:text-blue-900"
                                                    title="Edit Role"
                                                >
                                                    <Edit className="w-5 h-5" />
                                                </button>
                                                <button
                                                    onClick={() => updateUserEmail(user.id, user.email)}
                                                    className="text-purple-600 hover:text-purple-900"
                                                    title="Change Email"
                                                >
                                                    <Mail className="w-5 h-5" />
                                                </button>
                                                <button
                                                    onClick={() => void resetUserPassword(user)}
                                                    disabled={resettingUserId === user.id}
                                                    className="text-amber-600 hover:text-amber-900 disabled:opacity-40"
                                                    title="Temporary password"
                                                >
                                                    <Key className="w-5 h-5" />
                                                </button>
                                                <button
                                                    onClick={() => toggleUserStatus(user.id, user.is_active)}
                                                    className={user.is_active ? 'text-red-600 hover:text-red-900' : 'text-green-600 hover:text-green-900'}
                                                    title={user.is_active ? 'Deactivate' : 'Activate'}
                                                >
                                                    {user.is_active ? <XCircle className="w-5 h-5" /> : <CheckCircle className="w-5 h-5" />}
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* Edit Role Modal */}
            {showEditModal && selectedUser && (
                <EditRoleModal
                    user={selectedUser}
                    onClose={() => {
                        setShowEditModal(false);
                        setSelectedUser(null);
                    }}
                    onSave={updateUserRole}
                />
            )}

            {passwordResult && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="glass-strong rounded-2xl p-6 max-w-md w-full">
                        <h2 className="text-xl font-bold text-gray-900 mb-2">Temporary password</h2>
                        <p className="text-sm text-gray-600 mb-4">
                            Share this with {passwordResult.name}. They must change it as soon as they sign in.
                        </p>
                        <p className="text-xs text-gray-500 mb-1">{passwordResult.email}</p>
                        <div className="flex items-center gap-2 mb-3">
                            <code className="flex-1 text-sm bg-white/80 border rounded-lg px-3 py-2 break-all">
                                {passwordResult.tempPassword}
                            </code>
                            <button
                                type="button"
                                onClick={() => {
                                    void navigator.clipboard.writeText(passwordResult.tempPassword);
                                    toast.success('Copied');
                                }}
                                className="text-sm font-semibold text-indigo-700"
                            >
                                Copy
                            </button>
                        </div>
                        <p className="text-xs text-gray-500 mb-4">
                            {passwordResult.emailed
                                ? 'An email with this password was also sent.'
                                : `Email was not sent${passwordResult.emailError ? `: ${passwordResult.emailError}` : ''}. Copy and share it yourself.`}
                        </p>
                        <button
                            type="button"
                            onClick={() => setPasswordResult(null)}
                            className="w-full btn-gradient-blue py-2 rounded-xl font-semibold"
                        >
                            Done
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

function EditRoleModal({ user, onClose, onSave }: any) {
    const [role, setRole] = useState<UserRole>(user.role);
    const [executiveRole, setExecutiveRole] = useState<ExecutiveRole | null>(user.executive_role);
    const [isFaculty, setIsFaculty] = useState<boolean>(user.is_faculty === true);

    const roles: UserRole[] = [
        'admin',
        'faculty_advisor',
        'secretary',
        'joint_secretary',
        'associate_secretary',
        'associate_joint_secretary',
        'treasurer',
        'associate_treasurer',
        'committee_head',
        'committee_cohead',
        'committee_member',
    ];

    const executiveRoles = officeBearerChoices(user.executive_role);

    return (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
            <div className="glass-strong rounded-2xl p-6 max-w-md w-full mx-4">
                <h2 className="text-2xl font-bold text-gradient mb-4">Edit User Role</h2>

                <div className="mb-4">
                    <p className="text-sm text-gray-600 mb-2">User: {user.name}</p>
                    <p className="text-sm text-gray-600 mb-4">Email: {user.email}</p>
                </div>

                <div className="mb-4">
                    <label className="block text-sm font-medium text-gray-700 mb-2">Role</label>
                    <select
                        value={role}
                        onChange={(e) => setRole(e.target.value as UserRole)}
                        className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                    >
                        {roles.map((r) => (
                            <option key={r} value={r}>
                                {r === 'committee_head' ? 'AIChE Executive' : r === 'committee_cohead' ? 'IIChE Associate' : r === 'committee_member' ? 'Member' : r.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="mb-6">
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                        Office bearer post (optional)
                    </label>
                    <select
                        value={executiveRole || ''}
                        onChange={(e) => setExecutiveRole(e.target.value as ExecutiveRole || null)}
                        className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                    >
                        <option value="">None</option>
                        {executiveRoles.map((option) => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="mb-6">
                    <label className="inline-flex items-center gap-2 text-sm font-medium text-gray-700">
                        <input
                            type="checkbox"
                            checked={isFaculty}
                            onChange={(e) => setIsFaculty(e.target.checked)}
                            className="rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                        />
                        Mark as Faculty (no committee required)
                    </label>
                    <p className="mt-1 text-xs text-gray-500">
                        If checked, this user will be treated as faculty and can use the faculty dashboard.
                        Committee memberships are optional for faculty accounts.
                    </p>
                </div>

                <div className="flex gap-3">
                    <button
                        onClick={() => onSave(user.id, role, executiveRole, isFaculty)}
                        className="flex-1 btn-gradient-blue px-4 py-2 rounded-xl font-semibold"
                    >
                        Save Changes
                    </button>
                    <button
                        onClick={onClose}
                        className="flex-1 px-4 py-2 glass rounded-xl text-gray-700 hover:shadow-md transition"
                    >
                        Cancel
                    </button>
                </div>
            </div>
        </div>
    );
}

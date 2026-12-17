'use client';

import PortalLoadingScreen from '@/components/PortalLoadingScreen';
import { useEffect, useState, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useRouter, useParams } from 'next/navigation';
import {
    ArrowLeft, Calendar, Clock, MapPin, Video, Users, Link2,
    ExternalLink, FileText, Globe, Monitor, Mail, Send, Loader2, X, Plus, Pencil
} from 'lucide-react';
import toast from 'react-hot-toast';
import PageHeader from '@/components/PageHeader';
import { isAttendanceManager } from '@/lib/attendance-helpers';
import AttendanceSection from '@/components/attendance/AttendanceSection';
import MeetingMinutes from '@/components/MeetingMinutes';
import { formatPortalDate, formatPortalDateTime } from '@/lib/portal-date';

function toDatetimeLocalValue(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatLiveSeconds(sec: number) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}h ${m}m ${r}s`;
    if (m > 0) return `${m}m ${r}s`;
    return `${r}s`;
}

export default function MeetingDetailPage() {
    const [meeting, setMeeting] = useState<any>(null);
    const [participants, setParticipants] = useState<any[]>([]);
    const [currentUser, setCurrentUser] = useState<any>(null);
    const [attendance, setAttendance] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [isManager, setIsManager] = useState(false);
    const [isEditorial, setIsEditorial] = useState(false);
    const [resendingInvites, setResendingInvites] = useState(false);
    const [canEditMeeting, setCanEditMeeting] = useState(false);
    const [editing, setEditing] = useState(false);
    const [savingEdit, setSavingEdit] = useState(false);
    const [editTitle, setEditTitle] = useState('');
    const [editDescription, setEditDescription] = useState('');
    const [editType, setEditType] = useState<'online' | 'offline'>('offline');
    const [editLocation, setEditLocation] = useState('');
    const [editWhen, setEditWhen] = useState('');
    const [editDuration, setEditDuration] = useState('60');
    const [editAgenda, setEditAgenda] = useState('');
    const supabase = createClient();
    const router = useRouter();
    const params = useParams();

    function openEdit(source: any) {
        const when = source?.meeting_date ? new Date(source.meeting_date) : new Date();
        setEditTitle(source?.title || '');
        setEditDescription(source?.description || '');
        setEditType(source?.meeting_type === 'online' ? 'online' : 'offline');
        setEditLocation(source?.location || '');
        setEditWhen(Number.isNaN(when.getTime()) ? '' : toDatetimeLocalValue(when));
        setEditDuration(String(source?.duration || 60));
        setEditAgenda(source?.agenda || '');
        setEditing(true);
    }

    async function saveEdit() {
        if (!meeting) return;
        const title = editTitle.trim();
        if (!title) {
            toast.error('Meeting title is required');
            return;
        }
        const when = editWhen ? new Date(editWhen) : null;
        if (!when || Number.isNaN(when.getTime())) {
            toast.error('Choose a valid date and time');
            return;
        }
        const duration = parseInt(editDuration, 10);
        if (!Number.isFinite(duration) || duration <= 0) {
            toast.error('Enter a valid duration in minutes');
            return;
        }
        if (editType === 'offline' && !editLocation.trim()) {
            toast.error('Venue is required for an in-person meeting');
            return;
        }
        setSavingEdit(true);
        try {
            const { error } = await (supabase as any)
                .from('meetings')
                .update({
                    title,
                    description: editDescription.trim() || null,
                    meeting_type: editType,
                    meeting_date: when.toISOString(),
                    duration,
                    location: editLocation.trim() || null,
                    agenda: editAgenda.trim() || null,
                })
                .eq('id', meeting.id);
            if (error) throw error;
            toast.success('Meeting updated');
            setEditing(false);
            await loadData();
        } catch (err: any) {
            toast.error(err.message || 'Could not update the meeting');
        } finally {
            setSavingEdit(false);
        }
    }

    const loadData = useCallback(async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) { router.push('/login'); return; }

            // Fetch current user profile
            const { data: profile } = await (supabase as any)
                .from('profiles')
                .select('id, name, email, role, executive_role, is_faculty, is_admin, avatar_url')
                .eq('id', user.id)
                .single();
            setCurrentUser(profile);
            const manager = profile ? isAttendanceManager(profile) : false;
            setIsManager(manager);

            // Check if user is in editorial committee or is EC/faculty/admin
            const isEcFacultyAdmin = profile?.executive_role != null || profile?.is_faculty === true || profile?.is_admin === true;
            if (isEcFacultyAdmin) {
                setIsEditorial(true);
            } else {
                const { data: editComm } = await (supabase as any).from('committees').select('id').ilike('name', '%editorial%').single();
                if (editComm) {
                    const { data: membership } = await (supabase as any).from('committee_members').select('id').eq('user_id', user.id).eq('committee_id', editComm.id).single();
                    if (membership) setIsEditorial(true);
                }
            }

            // Fetch meeting with creator profile and committee name
            const { data: meetingData, error: meetingError } = await (supabase as any)
                .from('meetings')
                .select('*, creator:created_by(name, avatar_url), committee:committee_id(name)')
                .eq('id', params.id)
                .single();

            if (meetingError || !meetingData) {
                toast.error('Meeting not found');
                router.push('/dashboard/meetings');
                return;
            }
            setMeeting(meetingData);

            let onMeetingCommittee = false;
            if (meetingData.committee_id) {
                const { data: membership } = await (supabase as any)
                    .from('committee_members')
                    .select('id')
                    .eq('user_id', user.id)
                    .eq('committee_id', meetingData.committee_id)
                    .maybeSingle();
                onMeetingCommittee = !!membership;
            }
            const mayEdit = manager || meetingData.created_by === user.id || onMeetingCommittee;
            setCanEditMeeting(mayEdit);

            // Meeting creator can also manage attendance
            setIsManager(manager || meetingData.created_by === user.id);

            // Base invitee list (do not replace with only meeting_participants — that hid everyone who had not joined yet)
            let baseProfiles: any[] = [];

            if (meetingData.participants && meetingData.participants.length > 0) {
                const { data: profilesData } = await (supabase as any)
                    .from('profiles')
                    .select('id, name, email, role, executive_role, is_faculty, is_admin')
                    .in('id', meetingData.participants);
                baseProfiles = profilesData || [];
            } else if (meetingData.committee_id) {
                const { data: cmMembers } = await (supabase as any)
                    .from('committee_members')
                    .select('profiles:user_id(id, name, email, role, executive_role, is_faculty, is_admin)')
                    .eq('committee_id', meetingData.committee_id);
                baseProfiles = (cmMembers || []).map((m: any) => m.profiles).filter(Boolean);
            } else if (['all_members', 'general'].includes(String(meetingData.audience_type || ''))) {
                const { data: fallbackProfiles } = await (supabase as any)
                    .from('profiles')
                    .select('id, name, email, role, executive_role, is_faculty, is_admin')
                    .order('name', { ascending: true })
                    .limit(200);
                baseProfiles = fallbackProfiles || [];
            }

            const { data: mpRows } = await (supabase as any)
                .from('meeting_participants')
                .select(
                    'user_id, live_total_seconds, live_last_seen_at, profiles:user_id(id, name, email, role, executive_role, is_faculty, is_admin)',
                )
                .eq('meeting_id', params.id);

            const byId = new Map<string, any>();
            for (const p of baseProfiles) {
                if (p?.id) byId.set(p.id, { ...p });
            }

            for (const row of mpRows || []) {
                const uid = String(row.user_id || '');
                const prof = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
                const liveTotal = typeof row.live_total_seconds === 'number' ? row.live_total_seconds : 0;
                const liveLast = row.live_last_seen_at ?? null;
                // Rows are created for all invitees at schedule time; only set "joined" after they enter /meet/[id].
                const joined_portal_room = liveLast != null || liveTotal > 0;
                const liveExtra = {
                    live_total_seconds: liveTotal,
                    live_last_seen_at: liveLast,
                    joined_portal_room,
                };
                if (uid && byId.has(uid)) {
                    byId.set(uid, { ...byId.get(uid), ...liveExtra });
                } else if (prof?.id) {
                    byId.set(prof.id, { ...prof, ...liveExtra });
                }
            }

            let participantProfiles = Array.from(byId.values());

            // Fetch attendance records
            const { data: attendanceData } = await (supabase as any)
                .from('meeting_attendance')
                .select('*')
                .eq('meeting_id', params.id);
            setAttendance(attendanceData || []);

            // Ensure all attendance users are represented in participants list
            const existingIds = new Set((participantProfiles || []).map((p: any) => p?.id).filter(Boolean));
            const attendanceIds = (attendanceData || []).map((a: any) => a.user_id).filter((id: any) => !!id && !existingIds.has(id));
            if (attendanceIds.length > 0) {
                const { data: attProfiles } = await (supabase as any)
                    .from('profiles')
                    .select('id, name, email, role, executive_role, is_faculty, is_admin')
                    .in('id', attendanceIds);
                participantProfiles = [...participantProfiles, ...(attProfiles || [])];
            }

            // Enrich with committee names
            const enriched = await Promise.all(
                participantProfiles.map(async (prof: any) => {
                    if (!prof) return null;
                    const { data: cm } = await (supabase as any)
                        .from('committee_members')
                        .select('committees:committee_id(name)')
                        .eq('user_id', prof.id)
                        .limit(1);
                    return {
                        ...prof,
                        committeeName: cm?.[0]?.committees?.name || null,
                    };
                })
            );
            setParticipants(enriched.filter(Boolean));
        } catch (err: any) {
            console.error('Error loading meeting detail:', err);
            toast.error('Failed to load meeting details');
        } finally {
            setLoading(false);
        }
    }, [params.id]);

    useEffect(() => { loadData(); }, [loadData]);

    useEffect(() => {
        if (!canEditMeeting || !meeting || typeof window === 'undefined') return;
        const query = new URLSearchParams(window.location.search);
        if (query.get('edit') !== '1') return;
        openEdit(meeting);
        query.delete('edit');
        const next = query.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    }, [canEditMeeting, meeting]);

    const platformNames: Record<string, string> = {
        microsoft_teams: 'Microsoft Teams',
        google_meet: 'Google Meet',
        zoom: 'Zoom',
        internal_portal: 'Portal',
        other: 'Other',
    };

    if (loading) return <PortalLoadingScreen message="Loading meetings…" variant="home" />;

    if (!meeting) return null;

    const date = new Date(meeting.meeting_date);
    const isOnline = meeting.meeting_type === 'online';

    return (
        <div className="min-h-screen bg-mesh relative overflow-hidden">
            <div className="absolute top-20 left-10 w-72 h-72 bg-gradient-to-br from-indigo-400/10 to-purple-400/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute bottom-20 right-10 w-96 h-96 bg-gradient-to-br from-pink-400/8 to-violet-400/8 rounded-full blur-3xl pointer-events-none" />

            <PageHeader
                title={meeting.title}
                rightContent={
                    <button
                        onClick={() => router.push('/dashboard/meetings')}
                        className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-indigo-600 transition-colors font-medium px-3 py-1.5 rounded-lg hover:bg-gray-50"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" /> Back to Meetings
                    </button>
                }
            />

            <div className="max-w-4xl mx-auto px-4 py-8 relative z-10">
                {/* Meeting Info Card */}
                <div className="premium-panel rounded-2xl p-6 mb-6 shadow-md">
                    {/* Type Badge + Title */}
                    <div className="flex items-center gap-3 mb-4">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-sm ${isOnline
                            ? 'bg-gradient-to-br from-blue-500 to-indigo-600'
                            : 'bg-gradient-to-br from-emerald-500 to-green-600'
                            }`}>
                            {isOnline ? <Video className="w-5 h-5 text-white" /> : <MapPin className="w-5 h-5 text-white" />}
                        </div>
                        <div className="min-w-0 flex-1">
                            <h2 className="text-xl font-bold text-gray-800">{meeting.title}</h2>
                            <span className={`inline-block text-xs font-semibold px-2.5 py-0.5 rounded-full mt-1 ${isOnline
                                ? 'bg-blue-50 text-blue-600 border border-blue-200'
                                : 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                                }`}>
                                {isOnline ? 'Online' : 'Offline'}
                            </span>
                        </div>
                        {canEditMeeting && !editing && (
                            <button
                                type="button"
                                onClick={() => openEdit(meeting)}
                                className="flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-800 px-3 py-2 rounded-xl hover:bg-indigo-50"
                            >
                                <Pencil className="w-4 h-4" /> Edit
                            </button>
                        )}
                    </div>

                    {editing && (
                        <form
                            className="space-y-4 mb-5"
                            onSubmit={(event) => {
                                event.preventDefault();
                                void saveEdit();
                            }}
                        >
                            <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Title</label>
                                <input value={editTitle} onChange={(event) => setEditTitle(event.target.value)} required className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg" />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Description</label>
                                <textarea value={editDescription} onChange={(event) => setEditDescription(event.target.value)} rows={2} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg" />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Type</label>
                                <div className="flex gap-2">
                                    {(['online', 'offline'] as const).map((type) => (
                                        <button
                                            key={type}
                                            type="button"
                                            onClick={() => setEditType(type)}
                                            className={`flex-1 py-2 rounded-lg text-sm font-semibold ${editType === type ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600'}`}
                                        >
                                            {type === 'online' ? 'Online' : 'In-person'}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Venue{editType === 'offline' ? ' *' : ''}</label>
                                <input value={editLocation} onChange={(event) => setEditLocation(event.target.value)} required={editType === 'offline'} placeholder="Room or hall" className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg" />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-gray-500 mb-1">Date and time *</label>
                                    <input type="datetime-local" value={editWhen} onChange={(event) => setEditWhen(event.target.value)} required className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg" />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-gray-500 mb-1">Duration (minutes) *</label>
                                    <input type="number" min={1} value={editDuration} onChange={(event) => setEditDuration(event.target.value)} required className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg" />
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Agenda</label>
                                <textarea value={editAgenda} onChange={(event) => setEditAgenda(event.target.value)} rows={3} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg" />
                            </div>
                            <div className="flex gap-2">
                                <button type="submit" disabled={savingEdit} className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50">
                                    {savingEdit ? 'Saving…' : 'Save changes'}
                                </button>
                                <button type="button" onClick={() => setEditing(false)} className="px-4 py-2 rounded-lg text-sm font-semibold bg-gray-100 text-gray-700">
                                    Cancel
                                </button>
                            </div>
                        </form>
                    )}

                    {!editing && meeting.description && (
                        <p className="text-gray-600 text-sm mb-5 leading-relaxed">{meeting.description}</p>
                    )}

                    {!editing && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                        <div className="flex items-center gap-3 p-3 bg-white/50 rounded-xl">
                            <Calendar className="w-4 h-4 text-indigo-500 flex-shrink-0" />
                            <div>
                                <p className="text-xs text-gray-400">Date</p>
                                <p className="text-sm font-medium text-gray-700">
                                    {formatPortalDate(date)}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-3 p-3 bg-white/50 rounded-xl">
                            <Clock className="w-4 h-4 text-indigo-500 flex-shrink-0" />
                            <div>
                                <p className="text-xs text-gray-400">Time &amp; Duration</p>
                                <p className="text-sm font-medium text-gray-700">
                                    {date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · {meeting.duration} min
                                </p>
                            </div>
                        </div>

                        {isOnline && meeting.platform && (
                            <div className="flex items-center gap-3 p-3 bg-white/50 rounded-xl">
                                <Monitor className="w-4 h-4 text-indigo-500 flex-shrink-0" />
                                <div>
                                    <p className="text-xs text-gray-400">Platform</p>
                                    <p className="text-sm font-medium text-gray-700">{platformNames[meeting.platform] || meeting.platform}</p>
                                </div>
                            </div>
                        )}

                        {isOnline && meeting.meeting_link && (
                            <div className="flex items-center gap-3 p-3 bg-white/50 rounded-xl">
                                <Link2 className="w-4 h-4 text-indigo-500 flex-shrink-0" />
                                <div className="min-w-0">
                                    <p className="text-xs text-gray-400">Meeting Link</p>
                                    <a
                                        href={meeting.meeting_link}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-sm font-medium text-indigo-600 hover:text-indigo-800 flex items-center gap-1 truncate"
                                    >
                                        Join Meeting <ExternalLink className="w-3 h-3 flex-shrink-0" />
                                    </a>
                                </div>
                            </div>
                        )}

                        {isOnline &&
                            meeting.live_session_elapsed_seconds != null &&
                            meeting.live_session_elapsed_seconds >= 0 && (
                                <div className="flex items-center gap-3 p-3 bg-violet-50/80 rounded-xl border border-violet-100 sm:col-span-2">
                                    <Clock className="w-4 h-4 text-violet-600 flex-shrink-0" />
                                    <div>
                                        <p className="text-xs text-violet-600/90">Saved portal session time</p>
                                        <p className="text-sm font-semibold text-violet-900">
                                            {formatLiveSeconds(meeting.live_session_elapsed_seconds)}
                                        </p>
                                        {meeting.live_session_finalized_at && (
                                            <p className="text-[11px] text-violet-700/70 mt-0.5">
                                                Recorded{' '}
                                                {formatPortalDateTime(meeting.live_session_finalized_at)}
                                            </p>
                                        )}
                                    </div>
                                </div>
                            )}

                        {meeting.location && (
                            <div className="flex items-center gap-3 p-3 bg-white/50 rounded-xl">
                                <MapPin className="w-4 h-4 text-indigo-500 flex-shrink-0" />
                                <div>
                                    <p className="text-xs text-gray-400">Venue</p>
                                    <p className="text-sm font-medium text-gray-700">{meeting.location}</p>
                                </div>
                            </div>
                        )}

                        <div className="flex items-center gap-3 p-3 bg-white/50 rounded-xl">
                            <Users className="w-4 h-4 text-indigo-500 flex-shrink-0" />
                            <div>
                                <p className="text-xs text-gray-400">Participants</p>
                                <p className="text-sm font-medium text-gray-700">{participants.length} members</p>
                            </div>
                        </div>

                        {meeting.committee?.name && (
                            <div className="flex items-center gap-3 p-3 bg-white/50 rounded-xl">
                                <Globe className="w-4 h-4 text-indigo-500 flex-shrink-0" />
                                <div>
                                    <p className="text-xs text-gray-400">Committee</p>
                                    <p className="text-sm font-medium text-gray-700">{meeting.committee.name}</p>
                                </div>
                            </div>
                        )}
                    </div>}

                    {!editing && meeting.agenda && (
                        <div className="p-4 bg-indigo-50/60 rounded-xl border border-indigo-100">
                            <div className="flex items-center gap-2 mb-2">
                                <FileText className="w-4 h-4 text-indigo-500" />
                                <p className="text-xs font-semibold text-indigo-600 uppercase tracking-wide">Agenda</p>
                            </div>
                            <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">{meeting.agenda}</p>
                        </div>
                    )}

                    {isManager && (
                        <button
                            type="button"
                            onClick={async () => {
                                setResendingInvites(true);
                                try {
                                    const res = await fetch('/api/meetings/send-invites', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({ meetingId: meeting.id }),
                                    });
                                    const data = await res.json();
                                    if (!res.ok) throw new Error(data.error || 'Failed to send invitations');
                                    toast.success(data.message || `Invitations sent to ${data.sentCount} of ${data.total}`);
                                } catch (err: any) {
                                    toast.error(err.message || 'Failed to send invitations');
                                } finally {
                                    setResendingInvites(false);
                                }
                            }}
                            disabled={resendingInvites}
                            className="w-full sm:w-auto flex items-center justify-center gap-2 bg-indigo-600 text-white px-4 py-2.5 rounded-xl text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 mb-3"
                        >
                            {resendingInvites ? (
                                <><Loader2 className="w-4 h-4 animate-spin" /> Sending invitations…</>
                            ) : (
                                <><Mail className="w-4 h-4" /> Send invitation mail again</>
                            )}
                        </button>
                    )}

                    {/* Invite extra people by Email */}
                    <InviteByEmail meetingId={meeting.id} />
                </div>

                {/* Attendance Section */}
                <AttendanceSection
                    meeting={meeting}
                    currentUser={currentUser}
                    attendance={attendance}
                    participants={participants}
                    isManager={isManager}
                    onRefresh={loadData}
                />

                {/* Minutes of Meeting */}
                <MeetingMinutes
                    meeting={meeting}
                    participants={participants}
                    canEdit={isEditorial}
                />
            </div>
        </div>
    );
}

function InviteByEmail({ meetingId }: { meetingId: string }) {
    const [emails, setEmails] = useState<string[]>(['']);
    const [sending, setSending] = useState(false);
    const [showForm, setShowForm] = useState(false);

    function addEmail() { setEmails(prev => [...prev, '']); }
    function removeEmail(idx: number) { setEmails(prev => prev.filter((_, i) => i !== idx)); }
    function updateEmail(idx: number, val: string) { setEmails(prev => prev.map((e, i) => i === idx ? val : e)); }

    async function sendInvites() {
        const valid = emails.filter(e => e.trim() && e.includes('@'));
        if (valid.length === 0) { toast.error('Enter at least one valid email'); return; }
        setSending(true);
        try {
            const res = await fetch('/api/meetings/send-invites', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ meetingId, customEmails: valid }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to send');
            toast.success(data.message);
            setEmails(['']);
            setShowForm(false);
        } catch (err: any) { toast.error(err.message); }
        finally { setSending(false); }
    }

    return (
        <div className="mt-4">
            {!showForm ? (
                <button onClick={() => setShowForm(true)}
                    className="flex items-center gap-2 text-xs font-semibold text-indigo-600 hover:text-indigo-800 px-3 py-2 rounded-lg hover:bg-indigo-50 transition">
                    <Mail className="w-4 h-4" /> Invite by Email
                </button>
            ) : (
                <div className="p-4 bg-indigo-50/60 rounded-xl border border-indigo-100">
                    <div className="flex items-center justify-between mb-3">
                        <p className="text-xs font-semibold text-indigo-600 uppercase tracking-wide flex items-center gap-1.5">
                            <Mail className="w-4 h-4" /> Send Meeting Invite
                        </p>
                        <button onClick={() => { setShowForm(false); setEmails(['']); }} className="text-gray-400 hover:text-gray-600">
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                    <div className="space-y-2 mb-3">
                        {emails.map((email, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                                <input type="email" value={email} onChange={e => updateEmail(idx, e.target.value)}
                                    placeholder="email@example.com"
                                    className="flex-1 px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:ring-1 focus:ring-indigo-300 bg-white" />
                                {emails.length > 1 && (
                                    <button onClick={() => removeEmail(idx)} className="text-red-400 hover:text-red-600 p-1">
                                        <X className="w-4 h-4" />
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                    <div className="flex items-center gap-2">
                        <button onClick={addEmail} className="flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800 font-medium">
                            <Plus className="w-3.5 h-3.5" /> Add another
                        </button>
                        <div className="flex-1" />
                        <button onClick={sendInvites} disabled={sending}
                            className="flex items-center gap-1.5 bg-indigo-600 text-white px-4 py-2 rounded-lg text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50">
                            {sending ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Sending...</> : <><Send className="w-3.5 h-3.5" /> Send Invites</>}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

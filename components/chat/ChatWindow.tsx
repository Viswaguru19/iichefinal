'use client';

import { useEffect, useState, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Send, Smile, Paperclip, BarChart3, Users, Check, CheckCheck, ArrowLeft, Trash2, Mic, Square, Image as ImageIcon, X, Camera, Sticker } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import DynamicLogo from '@/components/DynamicLogo';
import GroupInfoPanel from '@/components/chat/GroupInfoPanel';
import type { ChatItem, UserProfile } from '@/components/chat/types';
import { attachmentLabel, isAudioUrl, isImageFile, isImageUrl } from '@/lib/chat-media';
import { notifyChatRecipients } from '@/lib/chat-notify';
import { resolveChatGroupId } from '@/lib/chat-ids';
import { formatPortalDate, formatPortalDateTime } from '@/lib/portal-date';

interface Props {
    chat: ChatItem;
    currentUser: UserProfile;
    allUsers: UserProfile[];
    onlineUsers: Set<string>;
    showOnlinePresence: boolean;
    onOpenProfile: (userId: string) => void;
    onMessageSent: (preview?: string) => void;
    onBack?: () => void;
    onChatMetaUpdate?: (patch: Partial<ChatItem>) => void;
    onLeaveOrDeleteChat?: () => void;
}

const EMOJIS = ['😀', '😂', '😊', '😍', '🤝', '👍', '🔥', '🙌', '🙏', '🎉', '❤️', '😎', '🤔', '😢', '😡', '🥳', '💯', '👏', '🫡', '✨', '😅', '🥰', '😤', '🤩', '😴', '🤗', '😇', '🤣', '💪', '🎊'];
const STICKERS = ['😀', '😂', '😍', '🥰', '😎', '🤔', '😴', '🥳', '😭', '😡', '👍', '👎', '🙏', '👏', '💪', '🔥', '❤️', '💯', '🎉', '🤝', '🫡', '🤗', '😅', '🤩', '😢', '😇', '🤣', '✨', '🙌', '🎊'];

/** WhatsApp-style group receipts from per-member last_read_at vs message time */
type GroupReceiptLevel = 'sent' | 'delivered' | 'read';

function groupReceiptLevel(
    msg: { sender_id: string; created_at: string },
    memberLastRead: Record<string, string | null>,
    currentUserId: string,
): GroupReceiptLevel {
    if (msg.sender_id !== currentUserId) return 'sent';
    if (Object.keys(memberLastRead).length === 0) return 'sent';
    const msgT = new Date(msg.created_at).getTime();
    const otherIds = Object.keys(memberLastRead).filter((id) => id !== msg.sender_id);
    // Only the sender is loaded so far — nobody else has a read time yet.
    if (otherIds.length === 0) return 'delivered';
    let readBy = 0;
    for (const id of otherIds) {
        const lr = memberLastRead[id];
        if (lr && new Date(lr).getTime() >= msgT) readBy += 1;
    }
    if (readBy >= otherIds.length) return 'read';
    return 'delivered';
}

function mergeLoadedMessages(prev: any[], incoming: any[]) {
    const map = new Map<string, any>();
    for (const m of incoming) map.set(String(m.id), m);
    for (const m of prev) {
        const id = String(m.id);
        if (id.startsWith('temp-')) {
            const matched = incoming.find(
                (e) => e.sender_id === m.sender_id && String(e.message || '') === String(m.message || ''),
            );
            if (!matched) map.set(id, m);
        } else if (!map.has(id)) {
            map.set(id, m);
        }
    }
    return [...map.values()].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );
}

function memberViewedMessage(
    msgCreatedAt: string,
    lastReadAt: string | null | undefined,
): boolean {
    if (!lastReadAt) return false;
    return new Date(lastReadAt).getTime() >= new Date(msgCreatedAt).getTime();
}

type ViewerRow = { id: string; name: string; avatar: string | null; viewed: boolean; viewedAt: string | null };

function ReceiptTicks({
    level,
    title,
    onOpen,
}: {
    level: GroupReceiptLevel;
    title: string;
    onOpen: () => void;
}) {
    const color = level === 'read' ? 'text-[#ffffff]' : 'text-[#ff3b30]';
    return (
        <button
            type="button"
            title={title}
            onClick={(e) => {
                e.stopPropagation();
                onOpen();
            }}
            className="inline-flex items-center gap-0.5 p-0.5 -mr-0.5 rounded hover:bg-white/10 transition-colors"
            aria-label={title}
        >
            {level === 'sent' ? (
                <Check className={`w-3.5 h-3.5 shrink-0 ${color}`} />
            ) : (
                <CheckCheck className={`w-3.5 h-3.5 shrink-0 ${color}`} />
            )}
        </button>
    );
}

export default function ChatWindow({
    chat,
    currentUser,
    allUsers,
    onlineUsers,
    showOnlinePresence,
    onOpenProfile,
    onMessageSent,
    onBack,
    onChatMetaUpdate,
    onLeaveOrDeleteChat,
}: Props) {
    const [messages, setMessages] = useState<any[]>([]);
    const [newMessage, setNewMessage] = useState('');
    const [loading, setLoading] = useState(true);
    const [showEmoji, setShowEmoji] = useState(false);
    const [showStickers, setShowStickers] = useState(false);
    const [showPoll, setShowPoll] = useState(false);
    const [showAttach, setShowAttach] = useState(false);
    const [pollQ, setPollQ] = useState('');
    const [pollOpts, setPollOpts] = useState(['', '']);
    const [pollMultiple, setPollMultiple] = useState(false);
    const [typing, setTyping] = useState<string | null>(null);
    const [menuMsgId, setMenuMsgId] = useState<string | null>(null);
    const [showGroupInfo, setShowGroupInfo] = useState(false);
    const [groupMemberLastRead, setGroupMemberLastRead] = useState<Record<string, string | null>>({});
    const [pendingPreview, setPendingPreview] = useState<{ url: string; file: File } | null>(null);
    const [recording, setRecording] = useState(false);
    const [lightbox, setLightbox] = useState<string | null>(null);
    const [viewInfoMsg, setViewInfoMsg] = useState<any | null>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const markedAtRef = useRef(0);
    const fileRef = useRef<HTMLInputElement>(null);
    const galleryRef = useRef<HTMLInputElement>(null);
    const cameraRef = useRef<HTMLInputElement>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const audioChunksRef = useRef<Blob[]>([]);
    const chatKeyRef = useRef(`${chat.type}-${chat.id}`);
    const supabase = createClient();
    const channelRef = useRef<any>(null);
    const isSendingRef = useRef(false);

    const isDirect = chat.type === 'direct';
    const groupId = resolveChatGroupId(chat);
    const isOnline = showOnlinePresence && isDirect && onlineUsers.has(chat.id);

    useEffect(() => {
        setShowGroupInfo(false);
        setGroupMemberLastRead({});
        setPendingPreview(null);
        setMenuMsgId(null);
        setViewInfoMsg(null);
        setShowAttach(false);
        setShowEmoji(false);
        setShowStickers(false);
    }, [chat.id, chat.type]);

    useEffect(() => {
        const key = `${chat.type}-${chat.id}`;
        const switched = chatKeyRef.current !== key;
        chatKeyRef.current = key;
        if (switched) {
            setMessages([]);
            setLoading(true);
        }
        // Open channel immediately so incoming messages aren't missed while loading history.
        setupChannel();
        void loadMessages(!switched);
        return () => {
            if (channelRef.current) supabase.removeChannel(channelRef.current);
        };
    }, [chat.id, chat.type]);

    useEffect(() => {
        scrollToBottom(messages.length <= 1);
        if (loading || messages.length === 0) return;
        const id = requestAnimationFrame(() => {
            void markThreadRead();
        });
        return () => cancelAnimationFrame(id);
    }, [messages, loading]);

    /** Keep sent-message view ticks fresh even if realtime UPDATE is delayed. */
    useEffect(() => {
        let cancelled = false;
        async function refreshReceipts() {
            if (isDirect) {
                const { data: sent } = await supabase
                    .from('direct_messages')
                    .select('id, read')
                    .eq('sender_id', currentUser.id)
                    .eq('receiver_id', chat.id);
                if (cancelled || !sent?.length) return;
                const readMap = Object.fromEntries(sent.map((r: { id: string; read: boolean }) => [r.id, r.read === true]));
                setMessages((prev) => {
                    let changed = false;
                    const next = prev.map((m) => {
                        if (m.sender_id !== currentUser.id || !(m.id in readMap)) return m;
                        if (m.read === readMap[m.id]) return m;
                        changed = true;
                        return { ...m, read: readMap[m.id] };
                    });
                    return changed ? next : prev;
                });
            } else {
                await loadGroupMemberReads();
            }
        }
        void refreshReceipts();
        const timer = window.setInterval(() => void refreshReceipts(), 4000);
        const onFocus = () => void refreshReceipts();
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onFocus);
        return () => {
            cancelled = true;
            window.clearInterval(timer);
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('visibilitychange', onFocus);
        };
    }, [chat.id, chat.type, currentUser.id, isDirect]);

    function scrollToBottom(instant = false) {
        messagesEndRef.current?.scrollIntoView({ behavior: instant ? 'auto' : 'smooth' });
    }

    function chatIsOnScreen() {
        return typeof document === 'undefined' || document.visibilityState === 'visible';
    }

    /** True when the latest messages are actually in view, not while the reader is scrolled up in history. */
    function threadIsInView() {
        if (!chatIsOnScreen()) return false;
        const el = listRef.current;
        if (!el) return false;
        return el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    }

    async function markThreadRead() {
        if (!threadIsInView()) return;
        const now = Date.now();
        if (now - markedAtRef.current < 1200) return;
        markedAtRef.current = now;
        if (isDirect) {
            const { error } = await supabase
                .from('direct_messages')
                .update({ read: true } as any)
                .eq('receiver_id', currentUser.id)
                .eq('sender_id', chat.id)
                .eq('read', false);
            if (!error) broadcastReadReceipt();
            return;
        }
        if (!groupId) return;
        const { error } = await supabase
            .from('chat_participants')
            .update({ last_read_at: new Date().toISOString() })
            .eq('group_id', groupId)
            .eq('user_id', currentUser.id);
        if (!error) {
            broadcastReadReceipt();
            void loadGroupMemberReads();
        }
    }

    function broadcastReadReceipt() {
        channelRef.current?.send({
            type: 'broadcast',
            event: 'read_receipt',
            payload: {
                reader_id: currentUser.id,
                chat_id: chat.id,
                chat_type: chat.type,
                at: new Date().toISOString(),
            },
        });
    }

    /** Push a just-sent message to the peer instantly (independent of DB realtime). */
    function broadcastNewMessage(row: Record<string, unknown>) {
        channelRef.current?.send({
            type: 'broadcast',
            event: 'new_message',
            payload: row,
        });
    }

    async function loadGroupMemberReads() {
        if (!groupId || isDirect) return;
        const { data, error } = await supabase
            .from('chat_participants')
            .select('user_id, last_read_at')
            .eq('group_id', groupId);
        if (error) {
            console.error('Group member reads load error:', error);
            return;
        }
        const map: Record<string, string | null> = {};
        for (const row of data || []) {
            const r = row as { user_id: string; last_read_at: string | null };
            map[r.user_id] = r.last_read_at;
        }
        setGroupMemberLastRead(map);
    }

    function buildViewerRows(msg: { sender_id: string; created_at: string; read?: boolean }): ViewerRow[] {
        if (isDirect) {
            const viewed = msg.read === true;
            return [
                {
                    id: chat.id,
                    name: chat.name,
                    avatar: chat.avatar,
                    viewed,
                    viewedAt: null,
                },
            ];
        }
        const rows: ViewerRow[] = [];
        for (const [userId, lastRead] of Object.entries(groupMemberLastRead)) {
            if (userId === msg.sender_id) continue;
            const profile = allUsers.find((u) => u.id === userId);
            const viewed = memberViewedMessage(msg.created_at, lastRead);
            rows.push({
                id: userId,
                name: profile?.name || 'Member',
                avatar: profile?.avatar_url || null,
                viewed,
                viewedAt: viewed ? lastRead : null,
            });
        }
        rows.sort((a, b) => Number(b.viewed) - Number(a.viewed) || a.name.localeCompare(b.name));
        return rows;
    }

    async function openMessageViewInfo(msg: any) {
        if (!isDirect) await loadGroupMemberReads();
        setMenuMsgId(null);
        setViewInfoMsg(msg);
    }

    async function loadMessages(silent = false) {
        if (!silent) setLoading(true);
        if (isDirect) {
            const { data: sent, error: e1 } = await supabase
                .from('direct_messages')
                .select('*')
                .eq('sender_id', currentUser.id)
                .eq('receiver_id', chat.id)
                .order('created_at', { ascending: true });

            const { data: received, error: e2 } = await supabase
                .from('direct_messages')
                .select('*')
                .eq('sender_id', chat.id)
                .eq('receiver_id', currentUser.id)
                .order('created_at', { ascending: true });

            if (e1) console.error('DM sent load error:', e1);
            if (e2) console.error('DM received load error:', e2);

            if (!e1 || !e2) {
                const all = [...(sent || []), ...(received || [])].sort(
                    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
                );
                const enriched = all.map(m => ({
                    ...m,
                    sender: m.sender_id === currentUser.id
                        ? { name: currentUser.name, avatar_url: currentUser.avatar_url }
                        : { name: chat.name, avatar_url: chat.avatar }
                }));
                if (enriched.length > 0 || (!e1 && !e2)) {
                    setMessages((prev) => mergeLoadedMessages(prev, enriched));
                }
            }

        } else {
            const { data, error } = await supabase
                .from('group_messages')
                .select('*')
                .eq('group_id', groupId || chat.id)
                .order('created_at', { ascending: true });
            if (error) { console.error('Group msg load error:', error); setLoading(false); return; }
            const senderIds = [...new Set((data || []).map((m: any) => m.sender_id))];
            let senderMap: Record<string, any> = {};
            if (senderIds.length > 0) {
                const { data: profiles } = await supabase.from('profiles').select('id, name, avatar_url').in('id', senderIds);
                (profiles || []).forEach((p: any) => { senderMap[p.id] = p; });
            }
            const enriched = (data || []).map((m: any) => ({
                ...m,
                sender: senderMap[m.sender_id] || { name: 'Unknown', avatar_url: null }
            }));
            setMessages((prev) => mergeLoadedMessages(prev, enriched));
            if (groupId) await loadGroupMemberReads();
        }
        setLoading(false);
    }

    function setupChannel() {
        if (channelRef.current) supabase.removeChannel(channelRef.current);
        const table = isDirect ? 'direct_messages' : 'group_messages';

        async function enrichIncoming(msg: Record<string, unknown>) {
            const row = msg as { id: string; sender_id: string; created_at: string; [key: string]: unknown };
            if (row.sender_id === currentUser.id) {
                return { ...row, sender: { name: currentUser.name, avatar_url: currentUser.avatar_url } };
            }
            if (isDirect) {
                return { ...row, sender: { name: chat.name, avatar_url: chat.avatar } };
            }
            const cached = allUsers.find((u) => u.id === row.sender_id);
            if (cached) {
                return { ...row, sender: { name: cached.name, avatar_url: cached.avatar_url } };
            }
            const { data: p } = await supabase.from('profiles').select('id, name, avatar_url').eq('id', row.sender_id).single();
            return { ...row, sender: p || { name: 'Unknown', avatar_url: null } };
        }

        const ch = supabase.channel(
            isDirect
                ? `chat-dm-${[currentUser.id, chat.id].sort().join('-')}`
                : `chat-group-${chat.id}`,
        );
        ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table }, async (payload: { new: Record<string, unknown> }) => {
            const msg = payload.new as { id: string; sender_id: string; receiver_id?: string; group_id?: string };
            // Own echo must never be marked read. That was turning ticks blue before the other person opened the chat.
            if (msg.sender_id === currentUser.id) return;
            const isRelevant = isDirect
                ? (msg.sender_id === chat.id && msg.receiver_id === currentUser.id) ||
                  (msg.sender_id === currentUser.id && msg.receiver_id === chat.id)
                : msg.group_id === chat.id || msg.group_id === groupId;
            if (!isRelevant) return;

            const enriched = await enrichIncoming(payload.new);
            setMessages((prev) => {
                if (prev.some((m) => m.id === enriched.id)) return prev;
                return [...prev, enriched].sort(
                    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
                );
            });

            onMessageSent();
            if (threadIsInView()) void markThreadRead();
        });
        ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table }, (payload: { new: Record<string, unknown> }) => {
            const msg = payload.new as any;
            if (isDirect) {
                const inThread =
                    (msg.sender_id === chat.id && msg.receiver_id === currentUser.id) ||
                    (msg.sender_id === currentUser.id && msg.receiver_id === chat.id);
                if (inThread) {
                    setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, ...msg } : m)));
                }
                return;
            }
            if (msg.poll_data) {
                setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, poll_data: msg.poll_data } : m)));
            }
        });
        ch.on('broadcast', { event: 'typing' }, ({ payload }: { payload: { user_id: string; name: string } }) => {
            if (payload.user_id !== currentUser.id) { setTyping(payload.name); setTimeout(() => setTyping(null), 3000); }
        });
        // Instant delivery that works even when DB realtime (postgres_changes) is not enabled.
        ch.on('broadcast', { event: 'new_message' }, async ({ payload }: { payload: Record<string, unknown> }) => {
            const msg = payload as { id: string; sender_id: string; receiver_id?: string; group_id?: string };
            if (msg.sender_id === currentUser.id) return;
            const isRelevant = isDirect
                ? (msg.sender_id === chat.id && msg.receiver_id === currentUser.id) ||
                  (msg.sender_id === currentUser.id && msg.receiver_id === chat.id)
                : msg.group_id === chat.id || msg.group_id === groupId;
            if (!isRelevant) return;
            const enriched = await enrichIncoming(payload);
            setMessages((prev) => {
                if (prev.some((m) => m.id === enriched.id)) return prev;
                return [...prev, enriched].sort(
                    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
                );
            });
            onMessageSent();
            if (threadIsInView()) void markThreadRead();
        });
        ch.on('broadcast', { event: 'read_receipt' }, ({ payload }: { payload: { reader_id: string; chat_id: string; chat_type: string; at?: string } }) => {
            if (payload.reader_id === currentUser.id) return;
            if (isDirect) {
                if (payload.reader_id !== chat.id) return;
                const seenUntil = payload.at ? new Date(payload.at).getTime() : Date.now();
                setMessages((prev) =>
                    prev.map((m) =>
                        m.sender_id === currentUser.id && new Date(m.created_at).getTime() <= seenUntil
                            ? { ...m, read: true }
                            : m,
                    ),
                );
                return;
            }
            if (payload.chat_id === chat.id || payload.chat_id === groupId) {
                void loadGroupMemberReads();
            }
        });
        if (!isDirect && groupId) {
            ch.on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'chat_participants',
                    filter: `group_id=eq.${groupId}`,
                },
                () => { void loadGroupMemberReads(); },
            );
        }
        ch.subscribe();
        channelRef.current = ch;
    }

    function handleTyping() {
        channelRef.current?.send({ type: 'broadcast', event: 'typing', payload: { user_id: currentUser.id, name: currentUser.name } });
    }

    function notifyAfterSend(preview: string) {
        void notifyChatRecipients(supabase, {
            senderId: currentUser.id,
            senderName: currentUser.name,
            preview,
            isDirect,
            otherUserId: isDirect ? chat.id : undefined,
            groupId: isDirect ? undefined : chat.id,
            groupName: chat.name,
            participantGroupId: groupId,
        });
    }

    async function sendMessage(e?: React.FormEvent, overrideText?: string) {
        e?.preventDefault();
        const text = (overrideText ?? newMessage).trim();
        if (!text) return;
        setNewMessage('');
        setShowEmoji(false);
        setShowStickers(false);
        isSendingRef.current = true;

        // Optimistic update — show message immediately
        const tempMsg = {
            id: `temp-${Date.now()}`,
            sender_id: currentUser.id,
            message: text,
            created_at: new Date().toISOString(),
            read: false,
            sender: { name: currentUser.name, avatar_url: currentUser.avatar_url },
            ...(isDirect ? { receiver_id: chat.id } : { group_id: groupId || chat.id }),
        };
        setMessages(prev => [...prev, tempMsg]);

        try {
            if (isDirect) {
                const { data: inserted, error } = await supabase.from('direct_messages').insert({ sender_id: currentUser.id, receiver_id: chat.id, message: text, read: false } as any).select().single();
                if (error) { console.error('DM insert error:', error); toast.error('Failed to send: ' + error.message); setMessages(prev => prev.filter(m => m.id !== tempMsg.id)); setNewMessage(text); return; }
                // Replace temp message with real one, add sender info manually
                if (inserted) {
                    const realMsg = { ...inserted, sender: { name: currentUser.name, avatar_url: currentUser.avatar_url } };
                    setMessages(prev => prev.map(m => m.id === tempMsg.id ? realMsg : m));
                    broadcastNewMessage(inserted);
                }
            } else {
                const { data: inserted, error } = await supabase.from('group_messages').insert({ group_id: groupId || chat.id, sender_id: currentUser.id, message: text } as any).select().single();
                if (error) { console.error('Group msg insert error:', error); toast.error('Failed to send: ' + error.message); setMessages(prev => prev.filter(m => m.id !== tempMsg.id)); setNewMessage(text); return; }
                if (inserted) {
                    const realMsg = { ...inserted, sender: { name: currentUser.name, avatar_url: currentUser.avatar_url } };
                    setMessages(prev => prev.map(m => m.id === tempMsg.id ? realMsg : m));
                    broadcastNewMessage(inserted);
                }
            }
            notifyAfterSend(text);
            try {
                onMessageSent(text);
            } catch (patchErr: any) {
                console.error('Chat list update failed:', patchErr);
            }
        } finally {
            isSendingRef.current = false;
        }
    }

    async function sendFile(file: File, localPreviewUrl?: string) {
        if (file.size > 15 * 1024 * 1024) { toast.error('Max 15MB'); return; }
        const text = attachmentLabel(file);
        const tempId = `temp-${Date.now()}`;
        const previewUrl = localPreviewUrl || (isImageFile(file) ? URL.createObjectURL(file) : null);
        const tempMsg = {
            id: tempId,
            sender_id: currentUser.id,
            message: text,
            file_url: previewUrl,
            created_at: new Date().toISOString(),
            sender: { name: currentUser.name, avatar_url: currentUser.avatar_url },
            ...(isDirect ? { receiver_id: chat.id } : { group_id: groupId || chat.id }),
            _pending: true,
        };
        setMessages((prev) => [...prev, tempMsg]);
        setPendingPreview(null);
        isSendingRef.current = true;

        try {
            const ext = file.name.split('.').pop() || 'bin';
            const path = `chat-files/${Date.now()}.${ext}`;
            const { error: upErr } = await supabase.storage.from('documents').upload(path, file);
            if (upErr) throw new Error(upErr.message);
            const { data } = supabase.storage.from('documents').getPublicUrl(path);

            if (isDirect) {
                const { data: inserted, error } = await supabase
                    .from('direct_messages')
                    .insert({ sender_id: currentUser.id, receiver_id: chat.id, message: text, file_url: data.publicUrl, read: false } as any)
                    .select()
                    .single();
                if (error) throw error;
                if (inserted) {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempId
                                ? { ...inserted, sender: { name: currentUser.name, avatar_url: currentUser.avatar_url } }
                                : m,
                        ),
                    );
                    broadcastNewMessage(inserted);
                }
            } else {
                const { data: inserted, error } = await supabase
                    .from('group_messages')
                    .insert({ group_id: groupId || chat.id, sender_id: currentUser.id, message: text, file_url: data.publicUrl } as any)
                    .select()
                    .single();
                if (error) throw error;
                if (inserted) {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempId
                                ? { ...inserted, sender: { name: currentUser.name, avatar_url: currentUser.avatar_url } }
                                : m,
                        ),
                    );
                    broadcastNewMessage(inserted);
                }
            }
            notifyAfterSend(text);
            onMessageSent(text);
        } catch (err: any) {
            toast.error(err?.message || 'Failed to send');
            setMessages((prev) => prev.filter((m) => m.id !== tempId));
        } finally {
            isSendingRef.current = false;
            if (previewUrl?.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
        }
    }

    async function sendPoll() {
        if (!pollQ.trim() || pollOpts.filter(o => o.trim()).length < 2) { toast.error('Need question + 2 options'); return; }
        const pollData = { question: pollQ.trim(), options: pollOpts.filter(o => o.trim()), votes: {} as Record<string, string[]>, allowMultiple: pollMultiple };
        const text = `📊 ${pollQ}`;
        const tempId = `temp-${Date.now()}`;
        const tempMsg = {
            id: tempId,
            sender_id: currentUser.id,
            message: text,
            poll_data: pollData,
            created_at: new Date().toISOString(),
            sender: { name: currentUser.name, avatar_url: currentUser.avatar_url },
            ...(isDirect ? { receiver_id: chat.id } : { group_id: groupId || chat.id }),
        };
        setMessages((prev) => [...prev, tempMsg]);
        setShowPoll(false); setPollQ(''); setPollOpts(['', '']); setPollMultiple(false);
        isSendingRef.current = true;
        try {
            if (isDirect) {
                const { data: inserted, error } = await supabase
                    .from('direct_messages')
                    .insert({ sender_id: currentUser.id, receiver_id: chat.id, message: text, poll_data: pollData, read: false } as any)
                    .select()
                    .single();
                if (error) throw error;
                if (inserted) { setMessages((prev) => prev.map((m) => m.id === tempId ? { ...inserted, sender: tempMsg.sender } : m)); broadcastNewMessage(inserted); }
            } else {
                const { data: inserted, error } = await supabase
                    .from('group_messages')
                    .insert({ group_id: groupId || chat.id, sender_id: currentUser.id, message: text, poll_data: pollData } as any)
                    .select()
                    .single();
                if (error) throw error;
                if (inserted) { setMessages((prev) => prev.map((m) => m.id === tempId ? { ...inserted, sender: tempMsg.sender } : m)); broadcastNewMessage(inserted); }
            }
            notifyAfterSend(text);
            onMessageSent(text);
        } catch (err: any) {
            toast.error(err?.message || 'Failed to send poll');
            setMessages((prev) => prev.filter((m) => m.id !== tempId));
        } finally {
            isSendingRef.current = false;
        }
    }

    async function startVoice() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
            const recorder = new MediaRecorder(stream);
            audioChunksRef.current = [];
            recorder.ondataavailable = (e) => {
                if (e.data.size > 0) audioChunksRef.current.push(e.data);
            };
            recorder.onstop = () => {
                stream.getTracks().forEach((t) => t.stop());
                const blob = new Blob(audioChunksRef.current, { type: mime });
                const file = new File([blob], `voice-${Date.now()}.${mime.includes('webm') ? 'webm' : 'm4a'}`, { type: mime });
                void sendFile(file);
            };
            mediaRecorderRef.current = recorder;
            recorder.start();
            setRecording(true);
        } catch {
            toast.error('Microphone permission needed for voice messages');
        }
    }

    function stopVoice() {
        mediaRecorderRef.current?.stop();
        setRecording(false);
    }

    async function votePoll(msgId: string, option: string) {
        const msg = messages.find(m => m.id === msgId);
        if (!msg?.poll_data) return;
        const votes = { ...msg.poll_data.votes };
        const myVotes: string[] = votes[currentUser.id] || [];
        if (msg.poll_data.allowMultiple) {
            if (myVotes.includes(option)) votes[currentUser.id] = myVotes.filter(v => v !== option);
            else votes[currentUser.id] = [...myVotes, option];
        } else {
            votes[currentUser.id] = [option];
        }
        const updatedPoll = { ...msg.poll_data, votes };
        setMessages(prev => prev.map(m => m.id === msgId ? { ...m, poll_data: updatedPoll } : m));
        isSendingRef.current = true;
        const table = isDirect ? 'direct_messages' : 'group_messages';
        await supabase.from(table).update({ poll_data: updatedPoll } as any).eq('id', msgId);
        isSendingRef.current = false;
    }

    async function deleteMessage(msgId: string) {
        if (String(msgId).startsWith('temp-')) {
            setMessages((prev) => prev.filter((m) => m.id !== msgId));
            setMenuMsgId(null);
            return;
        }
        const table = isDirect ? 'direct_messages' : 'group_messages';
        const { data, error } = await supabase
            .from(table)
            .delete()
            .eq('id', msgId)
            .eq('sender_id', currentUser.id)
            .select('id');
        if (error) {
            toast.error(`Failed to delete: ${error.message}`);
            return;
        }
        if (!data || data.length === 0) {
            toast.error('Could not delete this message.');
            return;
        }
        setMessages(prev => prev.filter(m => m.id !== msgId));
        setMenuMsgId(null);
        onMessageSent();
    }

    return (
        <div className="flex-1 flex flex-col h-full min-h-0 w-full overflow-hidden bg-[#0b141a]">
            {/* Header */}
            <div className="shrink-0 px-2 sm:px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] chat-glass flex items-center gap-2 sm:gap-3 border-b border-[#2a3942]">
                {onBack && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onBack();
                        }}
                        className="md:hidden relative z-20 text-gray-400 hover:text-white p-1.5 -ml-0.5 shrink-0 active:opacity-70 touch-manipulation"
                        aria-label="Back"
                    >
                        <ArrowLeft className="w-5 h-5 pointer-events-none" />
                    </button>
                )}
                <div
                    className="flex items-center gap-2.5 sm:gap-3 flex-1 cursor-pointer min-w-0"
                    onClick={() => {
                        if (isDirect) onOpenProfile(chat.id);
                        else if (groupId) setShowGroupInfo(true);
                    }}
                >
                    <div className="relative shrink-0">
                        {chat.avatar ? (
                            <img src={chat.avatar} alt="" className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover ring-2 ring-indigo-400/30" />
                        ) : (
                            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-white font-semibold text-sm shadow-md shadow-indigo-500/30">
                                {chat.type === 'group' ? <Users className="w-5 h-5" /> : (chat.name || '?')[0]?.toUpperCase()}
                            </div>
                        )}
                        {isOnline && <div className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-500 rounded-full border-2 border-[#202c33] chat-online-dot" />}
                    </div>
                    <div className="flex-1 min-w-0">
                        <h2 className="font-semibold text-white text-[15px] sm:text-base truncate leading-tight">{chat.name || 'Chat'}</h2>
                        <p className="text-[11px] sm:text-xs text-gray-400 truncate">
                            {typing ? (
                                <span className="text-cyan-300 italic inline-flex items-center gap-1.5">
                                    {typing} is typing
                                    <span className="chat-typing-dots" aria-hidden><i /><i /><i /></span>
                                </span>
                            ) : isDirect ? (
                                showOnlinePresence ? (isOnline ? 'Online' : 'Offline') : 'Tap for contact info'
                            ) : (
                                chat.description?.trim() || 'Tap for group info'
                            )}
                        </p>
                    </div>
                </div>
                {!isDirect && groupId && (
                    <button
                        type="button"
                        onClick={() => setShowGroupInfo(true)}
                        className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-[#2a3942] active:bg-[#2a3942] shrink-0 touch-manipulation"
                        title="Group info"
                    >
                        <Users className="w-5 h-5" />
                    </button>
                )}
            </div>

            {/* Messages */}
            <div
                ref={listRef}
                onScroll={() => {
                    if (threadIsInView()) void markThreadRead();
                }}
                className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-2.5 sm:px-4 py-2 sm:py-3 space-y-1 relative"
            >
                {/* IIChE Logo Watermark - fixed center */}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-0 overflow-hidden" aria-hidden>
                    <div className="opacity-[0.1] w-[min(220px,55vw)] h-[min(220px,55vw)] chat-logo-breathe">
                        <DynamicLogo width={220} height={220} />
                    </div>
                </div>

                <div className="relative z-10">
                    {loading ? (
                        <div className="space-y-3">
                            {[1, 2, 3, 4, 5].map(i => (
                                <div key={i} className={`flex ${i % 2 === 0 ? 'justify-end' : 'justify-start'}`}>
                                    <div className={`h-10 rounded-lg shimmer ${i % 2 === 0 ? 'w-48 bg-[#005c4b]/30' : 'w-56 bg-[#202c33]'}`} />
                                </div>
                            ))}
                        </div>
                    ) : messages.length === 0 ? null : (
                        messages.map((msg, idx) => {
                            const isSent = msg.sender_id === currentUser.id;
                            const showName = !isDirect && !isSent;
                            const prevMsg = messages[idx - 1];
                            const showDate = !prevMsg || new Date(msg.created_at).toDateString() !== new Date(prevMsg.created_at).toDateString();
                            const isPoll = msg.poll_data?.question;

                            return (
                                <div key={msg.id}>
                                    {showDate && (
                                        <div className="flex justify-center my-3">
                                            <span className="bg-[#182229]/80 backdrop-blur text-gray-300 text-[11px] px-3 py-1 rounded-full shadow-sm font-medium border border-indigo-500/15">
                                                {formatPortalDate(msg.created_at)}
                                            </span>
                                        </div>
                                    )}
                                    <div
                                        className={`flex w-full ${isSent ? 'justify-end' : 'justify-start'} mb-0.5 group/msg relative`}
                                    >
                                        <div className={`${idx === messages.length - 1 ? 'chat-bubble-in' : ''} w-fit max-w-[85%] sm:max-w-[65%] px-2.5 py-1.5 relative touch-manipulation active:opacity-90 ${
                                            isSent
                                                ? 'bg-gradient-to-br from-indigo-600 via-violet-600 to-indigo-700 rounded-2xl rounded-tr-md shadow-lg shadow-indigo-900/40'
                                                : 'bg-[#202c33]/90 backdrop-blur-sm rounded-2xl rounded-tl-md shadow-md shadow-black/20 border border-white/5'
                                        }`}
                                            onClick={() => isSent && setMenuMsgId(menuMsgId === msg.id ? null : msg.id)}>
                                            {showName && <p className="text-[12px] font-semibold text-emerald-400 mb-0.5">{msg.sender?.name}</p>}

                                            {isPoll ? (
                                                <PollBubble poll={msg.poll_data} msgId={msg.id} myId={currentUser.id} onVote={votePoll} allUsers={allUsers} />
                                            ) : msg.file_url && isImageUrl(msg.file_url, msg.message) ? (
                                                <button type="button" className="block text-left" onClick={(e) => { e.stopPropagation(); setLightbox(msg.file_url); }}>
                                                    <img
                                                        src={msg.file_url}
                                                        alt=""
                                                        className={`w-full max-w-full max-h-64 rounded-lg object-cover ${msg._pending ? 'opacity-70' : ''}`}
                                                    />
                                                </button>
                                            ) : msg.file_url && isAudioUrl(msg.file_url, msg.message) ? (
                                                <audio controls preload="metadata" className="w-full max-w-[220px] h-10" src={msg.file_url} onClick={(e) => e.stopPropagation()} />
                                            ) : msg.file_url ? (
                                                <a href={msg.file_url} target="_blank" rel="noopener noreferrer"
                                                    className="flex items-center gap-2 text-[15px] text-emerald-300 hover:text-emerald-200 font-medium"
                                                    onClick={(e) => e.stopPropagation()}>
                                                    <Paperclip className="w-4 h-4" />
                                                    <span className="underline">{msg.message?.replace(/^📎\s*/, '') || 'Download File'}</span>
                                                </a>
                                            ) : STICKERS.includes(String(msg.message || '').trim()) && !msg.file_url ? (
                                                <p className="text-5xl leading-none py-1">{msg.message}</p>
                                            ) : (
                                                <p className="text-[15px] text-gray-100 break-words whitespace-pre-wrap leading-[22px]">{msg.message}</p>
                                            )}

                                            <div className="flex items-center justify-end gap-1 -mb-0.5 mt-0.5">
                                                <span className={`text-[10.5px] ${isSent ? 'text-white/55' : 'text-gray-500'}`}>{new Date(msg.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
                                                {isSent && (() => {
                                                    const isTemp = String(msg.id).startsWith('temp-');
                                                    if (isDirect) {
                                                        const lvl: GroupReceiptLevel = isTemp ? 'sent' : msg.read === true ? 'read' : 'delivered';
                                                        return (
                                                            <ReceiptTicks
                                                                level={lvl}
                                                                title={lvl === 'read' ? 'Read — tap for details' : lvl === 'delivered' ? 'Delivered — tap for details' : 'Sent'}
                                                                onOpen={() => void openMessageViewInfo(msg)}
                                                            />
                                                        );
                                                    }
                                                    const lvl = isTemp ? 'sent' : groupReceiptLevel(msg, groupMemberLastRead, currentUser.id);
                                                    const title =
                                                        lvl === 'read'
                                                            ? 'Read by everyone — tap for details'
                                                            : lvl === 'delivered'
                                                              ? 'Delivered — tap who has read'
                                                              : 'Sent';
                                                    return (
                                                        <ReceiptTicks
                                                            level={lvl}
                                                            title={title}
                                                            onOpen={() => void openMessageViewInfo(msg)}
                                                        />
                                                    );
                                                })()}
                                            </div>

                                            {/* Delete menu */}
                                            {isSent && menuMsgId === msg.id && (
                                                <div
                                                    className="absolute -top-10 right-0 bg-[#233138] rounded-lg shadow-xl border border-[#2a3942] z-20 overflow-hidden"
                                                >
                                                    <button onClick={(e) => { e.stopPropagation(); void openMessageViewInfo(msg); }}
                                                        className="flex items-center gap-2 px-4 py-2.5 text-gray-200 active:bg-[#2a3942] text-xs font-medium whitespace-nowrap w-full touch-manipulation">
                                                        <CheckCheck className="chat-read-mark w-3.5 h-3.5 text-[#ffffff]" /> Read by
                                                    </button>
                                                    <button onClick={(e) => { e.stopPropagation(); deleteMessage(msg.id); }}
                                                        className="flex items-center gap-2 px-4 py-2.5 text-red-400 active:bg-[#2a3942] text-xs font-medium whitespace-nowrap w-full touch-manipulation">
                                                        <Trash2 className="w-3.5 h-3.5" /> Delete
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })
                    )}
                    <div ref={messagesEndRef} />
                </div>
            </div>

            {viewInfoMsg && (() => {
                const viewers = buildViewerRows(viewInfoMsg);
                const viewedList = viewers.filter((v) => v.viewed);
                const pendingList = viewers.filter((v) => !v.viewed);
                return (
                    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center" onClick={() => setViewInfoMsg(null)}>
                        <div className="absolute inset-0 bg-black/55" />
                        <motion.div
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.12 }}
                            className="relative w-full sm:max-w-md bg-[#1f2c34] rounded-t-2xl sm:rounded-2xl border border-[#2a3942] shadow-2xl max-h-[75dvh] flex flex-col overflow-hidden"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="px-4 py-3 border-b border-[#2a3942] flex items-center justify-between">
                                <div>
                                    <p className="text-sm font-semibold text-gray-100">Message info</p>
                                    <p className="text-[11px] text-gray-500 mt-0.5">
                                        {viewedList.length} viewed · {pendingList.length} not viewed
                                    </p>
                                </div>
                                <button type="button" onClick={() => setViewInfoMsg(null)} className="p-2 text-gray-400 hover:text-white rounded-full hover:bg-white/5" aria-label="Close">
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                            <div className="overflow-y-auto flex-1 px-2 py-2">
                                <p className="chat-read-mark px-2 pt-1 pb-2 text-[11px] uppercase tracking-wide text-[#ffffff] font-semibold flex items-center gap-1.5">
                                    <CheckCheck className="w-3.5 h-3.5" /> Read
                                </p>
                                {viewedList.length === 0 ? (
                                    <p className="px-3 pb-3 text-xs text-gray-500">Nobody has viewed this yet</p>
                                ) : (
                                    <ul className="mb-3">
                                        {viewedList.map((v) => (
                                            <li key={v.id} className="flex items-center gap-3 px-2 py-2 rounded-lg">
                                                <div className="w-9 h-9 rounded-full bg-[#2a3942] overflow-hidden flex items-center justify-center text-sm text-gray-300 font-medium flex-shrink-0">
                                                    {v.avatar ? <img src={v.avatar} alt="" className="w-full h-full object-cover" /> : (v.name[0] || '?').toUpperCase()}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-sm text-gray-100 truncate">{v.name}</p>
                                                    {v.viewedAt && (
                                                        <p className="text-[10px] text-gray-500">
                                                            {formatPortalDateTime(v.viewedAt)}
                                                        </p>
                                                    )}
                                                </div>
                                                <CheckCheck className="chat-read-mark w-4 h-4 text-[#ffffff] flex-shrink-0" />
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                <p className="px-2 pt-1 pb-2 text-[11px] uppercase tracking-wide text-[#ff3b30] font-semibold flex items-center gap-1.5">
                                    <Check className="w-3.5 h-3.5 text-[#ff3b30]" /> Not read
                                </p>
                                {pendingList.length === 0 ? (
                                    <p className="px-3 pb-3 text-xs text-gray-500">Everyone has viewed this</p>
                                ) : (
                                    <ul className="mb-2">
                                        {pendingList.map((v) => (
                                            <li key={v.id} className="flex items-center gap-3 px-2 py-2 rounded-lg">
                                                <div className="w-9 h-9 rounded-full bg-[#2a3942] overflow-hidden flex items-center justify-center text-sm text-gray-300 font-medium flex-shrink-0">
                                                    {v.avatar ? <img src={v.avatar} alt="" className="w-full h-full object-cover" /> : (v.name[0] || '?').toUpperCase()}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-sm text-gray-100 truncate">{v.name}</p>
                                                </div>
                                                <Check className="w-4 h-4 text-[#ff3b30] flex-shrink-0" />
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        </motion.div>
                    </div>
                );
            })()}

            {/* Input */}
            <div className="shrink-0 px-1.5 sm:px-3 py-1.5 sm:py-2 chat-glass relative pb-[max(0.4rem,env(safe-area-inset-bottom))]">
                {pendingPreview && (
                    <div className="mb-2 flex items-center gap-3 bg-[#111b21] rounded-xl p-2 border border-[#2a3942]">
                        <img src={pendingPreview.url} alt="" className="w-16 h-16 rounded-lg object-cover" />
                        <div className="flex-1 min-w-0">
                            <p className="text-xs text-gray-300 truncate">{pendingPreview.file.name}</p>
                            <button
                                type="button"
                                onClick={() => void sendFile(pendingPreview.file, pendingPreview.url)}
                                className="mt-1 text-xs font-semibold text-[#00a884]"
                            >
                                Send photo
                            </button>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                URL.revokeObjectURL(pendingPreview.url);
                                setPendingPreview(null);
                            }}
                            className="text-gray-400 text-xs px-2"
                        >
                            Cancel
                        </button>
                    </div>
                )}
                <form onSubmit={sendMessage} className="flex items-center gap-0.5 sm:gap-2 min-w-0">
                <div className="relative shrink-0">
                    <button type="button" onClick={() => { setShowEmoji(v => !v); setShowAttach(false); setShowStickers(false); }} className="p-1.5 sm:p-2 text-gray-400 hover:text-white active:opacity-70 touch-manipulation" aria-label="Emoji">
                        <Smile className="w-5 h-5 sm:w-6 sm:h-6" />
                    </button>
                    <AnimatePresence>
                        {showEmoji && (
                            <div
                                className="absolute bottom-12 left-0 bg-[#233138] rounded-2xl shadow-2xl p-3 grid grid-cols-6 gap-1.5 z-50 border border-[#2a3942] w-[min(280px,calc(100vw-1rem))] max-w-[calc(100vw-1rem)]"
                            >
                                {EMOJIS.map(e => (
                                    <button key={e} type="button" onClick={() => { setNewMessage(p => p + e); setShowEmoji(false); }}
                                        className="text-xl sm:text-2xl active:bg-[#2a3942] rounded-lg p-1.5 flex items-center justify-center touch-manipulation">{e}</button>
                                ))}
                            </div>
                        )}
                    </AnimatePresence>
                </div>
                <div className="relative shrink-0">
                    <button
                        type="button"
                        onClick={() => { setShowAttach(v => !v); setShowEmoji(false); setShowStickers(false); }}
                        className="p-1.5 sm:p-2 text-gray-400 hover:text-white active:opacity-70 touch-manipulation"
                        title="Attach"
                        aria-label="Attach"
                    >
                        <Paperclip className="w-5 h-5" />
                    </button>
                    <AnimatePresence>
                        {showAttach && (
                            <div
                                className="absolute bottom-12 left-0 z-50 bg-[#233138] border border-[#2a3942] rounded-xl shadow-2xl py-1 min-w-[160px]"
                            >
                                <button
                                    type="button"
                                    onClick={() => { setShowAttach(false); galleryRef.current?.click(); }}
                                    className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-gray-100 active:bg-[#2a3942] text-left touch-manipulation"
                                >
                                    <ImageIcon className="w-4 h-4 text-[#00a884]" /> Gallery
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setShowAttach(false); cameraRef.current?.click(); }}
                                    className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-gray-100 active:bg-[#2a3942] text-left touch-manipulation"
                                >
                                    <Camera className="w-4 h-4 text-[#00a884]" /> Camera
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setShowAttach(false); fileRef.current?.click(); }}
                                    className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-gray-100 active:bg-[#2a3942] text-left touch-manipulation"
                                >
                                    <Paperclip className="w-4 h-4 text-[#00a884]" /> Document
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setShowAttach(false); setShowPoll(true); }}
                                    className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-gray-100 active:bg-[#2a3942] text-left touch-manipulation"
                                >
                                    <BarChart3 className="w-4 h-4 text-[#00a884]" /> Poll
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setShowAttach(false); setShowStickers(true); }}
                                    className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-gray-100 active:bg-[#2a3942] text-left touch-manipulation"
                                >
                                    <Sticker className="w-4 h-4 text-[#00a884]" /> Stickers
                                </button>
                            </div>
                        )}
                    </AnimatePresence>
                    <AnimatePresence>
                        {showStickers && (
                            <div className="absolute bottom-12 left-0 bg-[#233138] rounded-2xl shadow-2xl p-3 grid grid-cols-6 gap-1.5 z-50 border border-[#2a3942] w-[min(280px,calc(100vw-1rem))]">
                                {STICKERS.map((s) => (
                                    <button
                                        key={s}
                                        type="button"
                                        onClick={() => void sendMessage(undefined, s)}
                                        className="text-3xl active:bg-[#2a3942] rounded-lg p-1.5 flex items-center justify-center touch-manipulation"
                                    >
                                        {s}
                                    </button>
                                ))}
                            </div>
                        )}
                    </AnimatePresence>
                </div>
                <input ref={fileRef} type="file" className="hidden" accept="image/*,audio/*,.pdf,.doc,.docx" onChange={e => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    if (isImageFile(f)) {
                        setPendingPreview({ url: URL.createObjectURL(f), file: f });
                    } else {
                        void sendFile(f);
                    }
                    e.target.value = '';
                }} />
                <input ref={galleryRef} type="file" className="hidden" accept="image/*" onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) setPendingPreview({ url: URL.createObjectURL(f), file: f });
                    e.target.value = '';
                }} />
                <input ref={cameraRef} type="file" className="hidden" accept="image/*" capture="environment" onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) setPendingPreview({ url: URL.createObjectURL(f), file: f });
                    e.target.value = '';
                }} />
                <input type="text" value={newMessage} onChange={e => { setNewMessage(e.target.value); handleTyping(); }} placeholder="Message"
                    className="chat-composer-input flex-1 min-w-0 px-3 py-2 sm:py-2.5 bg-[#2a3942] rounded-full sm:rounded-lg text-[15px] sm:text-base text-white placeholder-gray-500 outline-none" />
                {newMessage.trim() ? (
                    <button type="submit"
                        className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-white shadow-md shadow-indigo-500/40 shrink-0 active:scale-95 hover:scale-105 transition-transform touch-manipulation">
                        <Send className="w-4 h-4" />
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => (recording ? stopVoice() : void startVoice())}
                        className={`w-10 h-10 rounded-full flex items-center justify-center text-white shadow-md shrink-0 active:scale-95 touch-manipulation ${recording ? 'bg-red-500 animate-pulse' : 'bg-gradient-to-br from-indigo-500 to-cyan-400 shadow-indigo-500/40'}`}
                        title={recording ? 'Stop recording' : 'Voice message'}
                    >
                        {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                )}
                </form>
            </div>

            {/* Poll Modal - WhatsApp Style */}
            <AnimatePresence>
                {showPoll && (
                    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => { setShowPoll(false); setPollQ(''); setPollOpts(['', '']); setPollMultiple(false); }}>
                        <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
                            <div className="bg-gradient-to-r from-indigo-600 to-cyan-500 px-5 py-4">
                                <h2 className="text-white font-bold text-lg">Create poll</h2>
                            </div>
                            <div className="p-5 space-y-4">
                                <div>
                                    <label className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Question</label>
                                    <input type="text" value={pollQ} onChange={e => setPollQ(e.target.value)} placeholder="Ask a question"
                                        className="w-full mt-1 border-b-2 border-gray-200 focus:border-[#00a884] outline-none py-2 text-sm" />
                                </div>
                                <div>
                                    <label className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Options</label>
                                    <div className="space-y-2 mt-2">
                                        {pollOpts.map((o, i) => (
                                            <div key={i} className="flex items-center gap-2">
                                                <div className="w-5 h-5 rounded-full border-2 border-gray-300 flex-shrink-0" />
                                                <input type="text" value={o} onChange={e => { const n = [...pollOpts]; n[i] = e.target.value; setPollOpts(n); }}
                                                    placeholder={`Option ${i + 1}`} className="flex-1 border-b border-gray-200 focus:border-[#00a884] outline-none py-1.5 text-sm" />
                                                {pollOpts.length > 2 && (
                                                    <button type="button" onClick={() => setPollOpts(pollOpts.filter((_, j) => j !== i))} className="text-gray-400 active:text-red-500 text-xs touch-manipulation">✕</button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                    {pollOpts.length < 8 && (
                                        <button type="button" onClick={() => setPollOpts([...pollOpts, ''])} className="text-sm text-[#00a884] font-medium mt-2 active:opacity-70 touch-manipulation">+ Add option</button>
                                    )}
                                </div>
                                <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer touch-manipulation">
                                    <input type="checkbox" checked={pollMultiple} onChange={e => setPollMultiple(e.target.checked)} className="rounded text-[#00a884]" />
                                    Allow multiple answers
                                </label>
                                <div className="flex gap-3 pt-2">
                                    <button type="button" onClick={sendPoll} className="flex-1 bg-[#00a884] text-white px-4 py-2.5 rounded-xl font-semibold text-sm active:scale-[0.98] touch-manipulation">Send poll</button>
                                    <button type="button" onClick={() => { setShowPoll(false); setPollQ(''); setPollOpts(['', '']); setPollMultiple(false); }}
                                        className="flex-1 bg-gray-100 text-gray-600 px-4 py-2.5 rounded-xl text-sm active:bg-gray-200 touch-manipulation">Cancel</button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </AnimatePresence>

            <AnimatePresence>
                {showGroupInfo && !isDirect && groupId && (
                    <GroupInfoPanel
                        chat={chat}
                        currentUser={currentUser}
                        allUsers={allUsers}
                        onlineUsers={onlineUsers}
                        showOnlinePresence={showOnlinePresence}
                        onClose={() => setShowGroupInfo(false)}
                        onOpenProfile={onOpenProfile}
                        onMetaUpdated={(patch) => onChatMetaUpdate?.(patch)}
                        onLeftOrDeleted={() => {
                            setShowGroupInfo(false);
                            onLeaveOrDeleteChat?.();
                        }}
                    />
                )}
            </AnimatePresence>

            <AnimatePresence>
                {lightbox && (
                    <div
                        className="fixed inset-0 z-[70] flex items-center justify-center overflow-hidden p-4"
                        onClick={() => setLightbox(null)}
                    >
                        <img
                            src={lightbox}
                            alt=""
                            aria-hidden
                            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover blur-3xl brightness-[0.35]"
                        />
                        <div className="absolute inset-0 bg-black/60 backdrop-blur-2xl" />
                        <img src={lightbox} alt="" className="relative z-10 max-w-full max-h-full object-contain rounded-lg shadow-2xl" />
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
}

/* Clean Poll Bubble with voter visibility */
function PollBubble({ poll, msgId, myId, onVote, allUsers }: { poll: any; msgId: string; myId: string; onVote: (msgId: string, option: string) => void; allUsers: UserProfile[] }) {
    const [showVoters, setShowVoters] = useState(false);
    const myVotes: string[] = poll.votes?.[myId] || [];
    const hasVoted = myVotes.length > 0;
    const totalVoters = Object.keys(poll.votes || {}).length;

    function getVotersForOption(opt: string): string[] {
        const voterIds: string[] = [];
        for (const [userId, votes] of Object.entries(poll.votes || {})) {
            if ((votes as string[]).includes(opt)) voterIds.push(userId);
        }
        return voterIds;
    }

    function getVoterName(userId: string): string {
        if (userId === myId) return 'You';
        const user = allUsers.find((u) => u.id === userId);
        return user?.name || 'Unknown';
    }

    return (
        <>
            <div className="w-full min-w-0 max-w-full">
                <div className="flex items-center gap-2.5 mb-3">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center shadow-sm">
                        <span className="text-white text-base">📊</span>
                    </div>
                    <div>
                        <p className="font-bold text-[15px] text-gray-900 leading-tight">{poll.question}</p>
                        {poll.allowMultiple && <p className="text-[11px] text-gray-400 mt-0.5">Select one or more</p>}
                    </div>
                </div>
                <div className="space-y-2.5">
                    {poll.options.map((opt: string, i: number) => {
                        const voters = getVotersForOption(opt);
                        const count = voters.length;
                        const pct = totalVoters > 0 ? Math.round((count / totalVoters) * 100) : 0;
                        const isMyVote = myVotes.includes(opt);
                        return (
                            <button key={i} onClick={() => onVote(msgId, opt)}
                                className={`w-full text-left rounded-xl text-sm transition-all relative overflow-hidden border-2 ${isMyVote ? 'border-indigo-400 bg-indigo-50' : 'border-gray-100 bg-white hover:border-gray-200'}`}>
                                {hasVoted && (
                                    <div className={`absolute inset-y-0 left-0 transition-all duration-500 rounded-xl ${isMyVote ? 'bg-indigo-100' : 'bg-gray-50'}`} style={{ width: `${pct}%` }} />
                                )}
                                <div className="relative z-10 px-4 py-3 flex items-center justify-between">
                                    <div className="flex items-center gap-2.5">
                                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${isMyVote ? 'border-indigo-500 bg-indigo-500' : 'border-gray-300'}`}>
                                            {isMyVote && <Check className="w-3 h-3 text-white" />}
                                        </div>
                                        <span className={`${isMyVote ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>{opt}</span>
                                    </div>
                                    {hasVoted && (
                                        <span className="text-xs font-bold text-gray-500 ml-2">{pct}%</span>
                                    )}
                                </div>
                            </button>
                        );
                    })}
                </div>
                <div className="flex items-center justify-between mt-3 pt-2 border-t border-gray-100">
                    <p className="text-[11px] text-gray-400">{totalVoters} vote{totalVoters !== 1 ? 's' : ''}</p>
                    {hasVoted && totalVoters > 0 && (
                        <button onClick={(e) => { e.stopPropagation(); setShowVoters(true); }}
                            className="text-[11px] text-indigo-500 hover:text-indigo-700 font-semibold">
                            View Votes
                        </button>
                    )}
                </div>
            </div>

            {/* Vote Viewer Modal */}
            <AnimatePresence>
                {showVoters && (
                    <div
                        className="fixed inset-0 bg-black/40 flex items-center justify-center z-[60] p-4"
                        onClick={() => setShowVoters(false)}>
                        <div
                            className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden max-h-[70vh] flex flex-col"
                            onClick={e => e.stopPropagation()}>
                            <div className="bg-gradient-to-r from-indigo-500 to-purple-500 px-5 py-4 flex items-center justify-between">
                                <h2 className="text-white font-bold text-lg">Poll Results</h2>
                                <button type="button" onClick={() => setShowVoters(false)} className="text-white/80 active:text-white text-xl font-bold touch-manipulation">✕</button>
                            </div>
                            <div className="p-5 overflow-y-auto flex-1">
                                <p className="font-semibold text-gray-800 mb-4">{poll.question}</p>
                                <div className="space-y-4">
                                    {poll.options.map((opt: string, i: number) => {
                                        const voters = getVotersForOption(opt);
                                        const pct = totalVoters > 0 ? Math.round((voters.length / totalVoters) * 100) : 0;
                                        return (
                                            <div key={i} className="border border-gray-100 rounded-xl p-4">
                                                <div className="flex items-center justify-between mb-2">
                                                    <span className="font-medium text-gray-800">{opt}</span>
                                                    <span className="text-sm font-bold text-indigo-600">{pct}% ({voters.length})</span>
                                                </div>
                                                <div className="w-full bg-gray-100 rounded-full h-2 mb-3">
                                                    <div className="bg-gradient-to-r from-indigo-500 to-purple-500 h-2 rounded-full transition-all" style={{ width: `${pct}%` }} />
                                                </div>
                                                {voters.length > 0 ? (
                                                    <div className="space-y-1.5">
                                                        {voters.map(vid => (
                                                            <div key={vid} className="flex items-center gap-2 text-sm text-gray-600">
                                                                <div className="w-6 h-6 rounded-full bg-gradient-to-br from-indigo-400 to-purple-500 flex items-center justify-center text-white text-[10px] font-bold">
                                                                    {getVoterName(vid)[0]?.toUpperCase()}
                                                                </div>
                                                                <span>{getVoterName(vid)}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <p className="text-xs text-gray-400">No votes</p>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                                <p className="text-center text-xs text-gray-400 mt-4">{totalVoters} total voter{totalVoters !== 1 ? 's' : ''}</p>
                            </div>
                        </div>
                    </div>
                )}
            </AnimatePresence>
        </>
    );
}

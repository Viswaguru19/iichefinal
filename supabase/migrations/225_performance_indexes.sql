-- Migration 225: Performance indexes for hot queries
-- Safe to run multiple times (every statement is IF NOT EXISTS).
-- Run this in the Supabase SQL Editor.

-- ============================================
-- Chat: conversation list, unread counts, previews
-- ============================================
CREATE INDEX IF NOT EXISTS idx_direct_messages_receiver_read
  ON public.direct_messages (receiver_id, read);
CREATE INDEX IF NOT EXISTS idx_direct_messages_sender
  ON public.direct_messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_direct_messages_created
  ON public.direct_messages (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_group_messages_group_created
  ON public.group_messages (group_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_messages_sender
  ON public.group_messages (sender_id);

CREATE INDEX IF NOT EXISTS idx_chat_participants_user
  ON public.chat_participants (user_id);

-- ============================================
-- Notifications (bell + notifications page)
-- ============================================
CREATE INDEX IF NOT EXISTS idx_notifications_user_read
  ON public.notifications (user_id, read);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

-- ============================================
-- Meetings (attendance gate + participant lists)
-- ============================================
CREATE INDEX IF NOT EXISTS idx_meeting_attendance_meeting
  ON public.meeting_attendance (meeting_id);
CREATE INDEX IF NOT EXISTS idx_meeting_participants_meeting_user
  ON public.meeting_participants (meeting_id, user_id);
CREATE INDEX IF NOT EXISTS idx_meeting_participants_user
  ON public.meeting_participants (user_id);

-- Ask Postgres to refresh its statistics so the planner uses the new indexes.
ANALYZE public.direct_messages;
ANALYZE public.group_messages;
ANALYZE public.notifications;
ANALYZE public.meeting_attendance;
ANALYZE public.meeting_participants;
ANALYZE public.chat_participants;

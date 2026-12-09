import { CHAPTER_NAME } from '@/lib/chapter';

export type InterviewCall = {
  date: string;
  time: string;
  location: string;
  note?: string;
  panel?: number;
  minutes?: number;
  startsAt?: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function interviewScheduleError(call: InterviewCall): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(call.date)) return 'Choose the interview date.';
  if (!/^\d{2}:\d{2}$/.test(call.time)) return 'Choose the interview time.';
  if (!call.location.trim()) return 'Enter the interview location.';
  const [year, month, day] = call.date.split('-').map(Number);
  const when = new Date(year, month - 1, day);
  if (when.getFullYear() !== year || when.getMonth() !== month - 1 || when.getDate() !== day) {
    return 'Choose a valid interview date.';
  }
  return null;
}

function minutesOfDay(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

export function interviewArrivalTime(slotTime: string, startTime: string): string {
  const slot = minutesOfDay(slotTime);
  const start = minutesOfDay(startTime);
  const early = slot >= start && slot < start + 60;
  const arrival = early ? start : start + 30;
  const wrapped = ((arrival % (24 * 60)) + 24 * 60) % (24 * 60);
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

export function formatInterviewSchedule(call: InterviewCall): { dateLabel: string; timeLabel: string } {
  const [year, month, day] = call.date.split('-').map(Number);
  const [hour, minute] = call.time.split(':').map(Number);
  const when = new Date(year, month - 1, day, hour, minute);
  const dateLabel = when.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const timeLabel = when.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  return { dateLabel, timeLabel };
}

export function interviewCallMessage(
  person: { name: string; rollNumber?: string | null; wings?: string[]; recruitment?: string | null },
  call: InterviewCall,
): { subject: string; html: string; text: string } {
  const { dateLabel, timeLabel } = formatInterviewSchedule(call);
  const name = person.name.trim() || 'there';
  const location = call.location.trim();
  const note = (call.note || '').trim();
  const wings = (person.wings || []).filter(Boolean);
  const recruitment = person.recruitment?.trim() || '2nd year wing recruitment';
  const subject = `Interview call: ${recruitment}`;
  const wingLine = wings.length ? `Wing preferences: ${wings.join(', ')}` : '';
  const rollLine = person.rollNumber ? `Roll number: ${person.rollNumber}` : '';
  const panelNumber = Number(call.panel);
  const panelLine = Number.isInteger(panelNumber) && panelNumber >= 1 ? `Panel: ${panelNumber}` : '';
  const minutes = Number(call.minutes);
  const lengthLine = Number.isFinite(minutes) && minutes > 0 ? `Length: ${minutes} minutes` : '';
  const arrivalClock = call.startsAt && /^\d{2}:\d{2}$/.test(call.startsAt)
    ? formatInterviewSchedule({ ...call, time: interviewArrivalTime(call.time, call.startsAt) }).timeLabel
    : '';
  const firstHour = call.startsAt ? minutesOfDay(call.time) >= minutesOfDay(call.startsAt) && minutesOfDay(call.time) < minutesOfDay(call.startsAt) + 60 : false;
  const arrivalLine = arrivalClock
    ? (firstHour ? `Please arrive at ${arrivalClock}.` : `Please be there by ${arrivalClock}.`)
    : '';
  const text = [
    `Hello ${name},`,
    '',
    `You are called for an interview for ${recruitment} at ${CHAPTER_NAME}.`,
    '',
    `Date: ${dateLabel}`,
    `Time: ${timeLabel}`,
    arrivalLine,
    panelLine,
    lengthLine,
    `Location: ${location}`,
    rollLine,
    wingLine,
    note,
    '',
    'Reply to this email if you cannot attend.',
    '',
    CHAPTER_NAME,
  ]
    .filter((line) => line !== '')
    .join('\n');

  const html = `
    <p>Hello ${escapeHtml(name)},</p>
    <p>You are called for an interview for <strong>${escapeHtml(recruitment)}</strong> at ${escapeHtml(CHAPTER_NAME)}.</p>
    <p><strong>Date:</strong> ${escapeHtml(dateLabel)}<br/>
    <strong>Time:</strong> ${escapeHtml(timeLabel)}<br/>
    ${arrivalLine ? `<strong>${escapeHtml(arrivalLine)}</strong><br/>` : ''}
    ${panelLine ? `<strong>${escapeHtml(panelLine)}</strong><br/>` : ''}
    ${lengthLine ? `${escapeHtml(lengthLine)}<br/>` : ''}
    <strong>Location:</strong> ${escapeHtml(location)}</p>
    ${rollLine ? `<p>${escapeHtml(rollLine)}</p>` : ''}
    ${wingLine ? `<p>${escapeHtml(wingLine)}</p>` : ''}
    ${note ? `<p>${escapeHtml(note)}</p>` : ''}
    <p>Reply to this email if you cannot attend.</p>
    <p>${escapeHtml(CHAPTER_NAME)}</p>
  `;
  return { subject, html, text };
}

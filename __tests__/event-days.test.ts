import { expect, test } from 'vitest';
import { eventDayKeys, eventEndFromDay, formatEventDays, shiftedEventEnd } from '../lib/portal-date';

test('multi-day events cover each day and keep their length when moved', () => {
  const start = new Date('2026-12-14T09:30:00+05:30').toISOString();
  const end = eventEndFromDay('2026-12-16');
  expect(eventDayKeys(start, end)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16']);
  expect(eventDayKeys(start, null)).toEqual(['2026-12-14']);
  expect(formatEventDays(start, end)).toBe('14/12/2026 – 16/12/2026 · 3 days');
  const moved = new Date('2026-12-30T10:00:00+05:30').toISOString();
  expect(eventDayKeys(moved, shiftedEventEnd(start, end, moved))).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
  expect(shiftedEventEnd(start, null, moved)).toBeNull();
});

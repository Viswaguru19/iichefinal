'use client';

const TIMES = Array.from({ length: 96 }, (_, index) => {
  const hours = Math.floor(index / 4);
  const minutes = (index % 4) * 15;
  const value = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  const label = `${hours % 12 === 0 ? 12 : hours % 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
  return { value, label };
});

/** Local "YYYY-MM-DDTHH:mm" for a stored timestamp, in the viewer's own time zone. */
export function toLocalDateTimeValue(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Date and start time as two separate controls; value is local "YYYY-MM-DDTHH:mm". */
export default function EventDateTimeFields({
  value,
  onChange,
  required = false,
  dateLabel = 'First day',
  timeLabel = 'Start time',
  inputClassName = 'w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500',
  labelClassName = 'block text-sm font-medium text-gray-700 mb-2',
}: {
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  dateLabel?: string;
  timeLabel?: string;
  inputClassName?: string;
  labelClassName?: string;
}) {
  const [day = '', time = ''] = value ? value.split('T') : [];
  const clock = time.slice(0, 5);
  const options = clock && !TIMES.some((t) => t.value === clock)
    ? [...TIMES, { value: clock, label: clock }].sort((a, b) => a.value.localeCompare(b.value))
    : TIMES;

  return (
    <>
      <div>
        <label className={labelClassName}>{dateLabel}{required ? ' *' : ''}</label>
        <input
          type="date"
          value={day}
          required={required}
          onChange={(e) => onChange(e.target.value ? `${e.target.value}T${clock || '10:00'}` : '')}
          className={inputClassName}
        />
      </div>
      <div>
        <label className={labelClassName}>{timeLabel}{required ? ' *' : ''}</label>
        <select
          value={clock}
          required={required}
          disabled={!day}
          onChange={(e) => onChange(`${day}T${e.target.value}`)}
          className={inputClassName}
        >
          {!clock && <option value="">Pick the date first</option>}
          {options.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </div>
    </>
  );
}

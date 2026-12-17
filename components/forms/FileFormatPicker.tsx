'use client';

import { FORM_FILE_FORMATS, selectedFileFormats } from '@/lib/form-field-types';

export default function FileFormatPicker({
  allowed,
  onChange,
}: {
  allowed?: string[] | null;
  onChange: (next: string[]) => void;
}) {
  const selected = selectedFileFormats({ allowedFileTypes: allowed }) || [];
  const all = selected.length === 0;

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  }

  const chip = (active: boolean) =>
    `px-2.5 py-1 rounded-lg text-xs font-semibold border ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-600 border-gray-200 hover:border-indigo-300'}`;

  return (
    <div>
      <p className="text-xs text-gray-500">Allowed formats</p>
      <div className="flex flex-wrap gap-1.5 mt-1.5">
        <button type="button" onClick={() => onChange([])} className={chip(all)}>
          All formats
        </button>
        {FORM_FILE_FORMATS.map((format) => (
          <button key={format.id} type="button" onClick={() => toggle(format.id)} className={chip(!all && selected.includes(format.id))}>
            {format.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-gray-400 mt-1.5">
        {all ? 'Any file type can be uploaded.' : `Only ${selected.map((id) => FORM_FILE_FORMATS.find((format) => format.id === id)?.label || id.toUpperCase()).join(', ')}.`}
      </p>
    </div>
  );
}

'use client';

import { useState } from 'react';
import type { RubricItem } from '@/lib/hiring-rubric';

type Props = {
  rubric: RubricItem[];
  saving: boolean;
  onSave: (next: RubricItem[]) => void;
};

export default function RubricEditor({ rubric, saving, onSave }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<RubricItem[]>(rubric);
  const [error, setError] = useState('');

  function begin() {
    setDraft(rubric.map((item) => ({ ...item })));
    setError('');
    setOpen(true);
  }

  function update(index: number, patch: Partial<RubricItem>) {
    setDraft((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function save() {
    const next = draft
      .map((item) => ({
        ...item,
        label: item.label.trim().slice(0, 80),
        max: Math.round(Number(item.max)),
      }))
      .filter((item) => item.label && item.max >= 1 && item.max <= 20);
    if (next.length === 0) {
      setError('Add at least one criterion.');
      return;
    }
    if (new Set(next.map((item) => item.key)).size !== next.length) {
      setError('Each criterion needs its own name.');
      return;
    }
    setError('');
    onSave(next);
    setOpen(false);
  }

  return (
    <div className="mt-4">
      {!open && (
        <button
          type="button"
          onClick={begin}
          className="px-4 py-3 rounded-xl bg-white/80 border border-white/60 text-sm font-semibold text-teal-800 hover:bg-white"
        >
          Change rubric
        </button>
      )}
      {open && (
    <div className="rounded-xl border border-teal-100 bg-white/80 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-gray-900">Interview rubric</h3>
        <button type="button" className="text-sm text-gray-500" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {draft.map((item, index) => (
        <div key={item.key} className="flex items-center gap-2">
          <input
            className="flex-1 border rounded-lg px-3 py-2 text-sm"
            value={item.label}
            onChange={(event) => update(index, { label: event.target.value })}
            placeholder="Criterion"
          />
          <input
            type="number"
            min={1}
            max={20}
            className="w-20 border rounded-lg px-2 py-2 text-sm"
            value={item.max}
            onChange={(event) => update(index, { max: Number(event.target.value) })}
            title="Maximum marks"
          />
          <button
            type="button"
            className="text-sm text-rose-600 px-2"
            onClick={() => setDraft((current) => current.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </div>
      ))}
      {draft.length < 8 && (
        <button
          type="button"
          className="text-sm font-semibold text-teal-700"
          onClick={() =>
            setDraft((current) => [
              ...current,
              { key: `criterion_${Date.now()}`, label: '', max: 10 },
            ])
          }
        >
          Add criterion
        </button>
      )}
      {error && <p className="text-sm text-rose-700">{error}</p>}
      <button
        type="button"
        disabled={saving}
        onClick={save}
        className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold disabled:opacity-50"
      >
        {saving ? 'Saving…' : 'Save rubric'}
      </button>
    </div>
      )}
    </div>
  );
}

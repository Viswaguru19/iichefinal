export type RubricItem = { key: string; label: string; max: number };

export const HIRING_RUBRIC: RubricItem[] = [
  { key: 'communication', label: 'Communication', max: 10 },
  { key: 'leadership', label: 'Leadership', max: 10 },
  { key: 'wing_fit', label: 'Fit for the wing', max: 10 },
  { key: 'commitment', label: 'Commitment', max: 10 },
  { key: 'problem_solving', label: 'Problem solving', max: 10 },
];

export const HIRING_QUESTIONS = [
  'Walk through the application. What should we know that is not on the form?',
  'Why is the first wing your first choice, and what would you do in the first month?',
  'Tell us about a time you organised people or an event.',
  'How will you balance this wing with second-year coursework?',
  'What will you do if you are allotted your second or third wing instead of your first?',
];

export function normalizeRubric(value: unknown): RubricItem[] {
  if (!Array.isArray(value)) return HIRING_RUBRIC.map((item) => ({ ...item }));
  const items: RubricItem[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const raw = row as { key?: unknown; label?: unknown; max?: unknown };
    const label = String(raw.label || '').trim();
    const key = String(raw.key || '').trim();
    const max = Math.round(Number(raw.max));
    if (!label || !key || !Number.isFinite(max) || max < 1 || max > 20) continue;
    if (items.some((item) => item.key === key)) continue;
    items.push({ key, label: label.slice(0, 80), max });
    if (items.length >= 8) break;
  }
  return items.length > 0 ? items : HIRING_RUBRIC.map((item) => ({ ...item }));
}

export function rubricTotal(
  scores: Record<string, number> | null | undefined,
  rubric: RubricItem[] = HIRING_RUBRIC,
): number {
  return rubric.reduce((sum, item) => sum + (Number(scores?.[item.key]) || 0), 0);
}

export function rubricMax(rubric: RubricItem[] = HIRING_RUBRIC): number {
  return rubric.reduce((sum, item) => sum + item.max, 0);
}

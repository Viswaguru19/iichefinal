/** Form field types that store a list of selectable options. */
export const OPTION_FIELD_TYPES = ['radio', 'checkbox', 'dropdown', 'checkbox_exact_2', 'limited_choice'] as const;

/** Single-select options with a max number of live answers per choice (e.g. seminar slots). */
export const LIMITED_CHOICE_TYPE = 'limited_choice';
export const LIMITED_CHOICE_DEFAULT_MAX = 100;
export const LIMITED_CHOICE_HINT = 'Each option closes when it reaches its max entries.';

export function isOptionFieldType(type: string): boolean {
  return (OPTION_FIELD_TYPES as readonly string[]).includes(type);
}

export function defaultOptionsForFieldType(type: string): string[] {
  if (type === 'checkbox_exact_2') return ['Option 1', 'Option 2'];
  if (type === LIMITED_CHOICE_TYPE) return ['Slot 1', 'Slot 2'];
  if (isOptionFieldType(type)) return ['Option 1'];
  return [];
}

export function isLimitedChoiceField(type: string): boolean {
  return type === LIMITED_CHOICE_TYPE;
}

export function clampOptionMax(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return LIMITED_CHOICE_DEFAULT_MAX;
  return Math.min(100000, Math.floor(n));
}

/** Max entries allowed for each option, padded to match `options`. */
export function optionMaxFromValidation(
  options: string[] | undefined,
  validation?: { optionMax?: Array<number | string> | null } | null,
): number[] {
  const opts = options || [];
  const raw = validation?.optionMax;
  return opts.map((_, i) => clampOptionMax(raw?.[i]));
}

export function isLimitedChoiceFull(taken: number, max: number): boolean {
  return max > 0 && taken >= max;
}

/** Show a remaining-seats note once this many or fewer are left. */
export const LIMITED_CHOICE_LOW_SEATS = 10;

/** Seats still open, only when the option is in the low-availability window. */
export function limitedChoiceSeatsLeft(taken: number, max: number): number | null {
  if (!(max > 0)) return null;
  const left = max - Math.max(0, taken);
  if (left <= 0 || left > LIMITED_CHOICE_LOW_SEATS) return null;
  return left;
}

export function limitedChoiceSeatsLabel(taken: number, max: number): string | null {
  const left = limitedChoiceSeatsLeft(taken, max);
  if (left == null) return null;
  return left === 1 ? 'Only 1 seat available' : `Only ${left} seats available`;
}

export function persistLimitedChoiceFields<T extends {
  field_type: string;
  options?: string[];
  validation?: { optionMax?: Array<number | string> | null } | null;
}>(fields: T[]): T[] {
  return fields.map((f) => {
    if (!isLimitedChoiceField(f.field_type)) return f;
    return {
      ...f,
      validation: {
        ...(f.validation || {}),
        optionMax: optionMaxFromValidation(f.options, f.validation),
      },
    };
  });
}

export const EXACT_TWO_HINT = 'Select exactly 2 options';

/** Roll No searchable dropdown: creator sets how many rolls (1…N). */
export const ROLL_NO_MIN_COUNT = 1;
export const ROLL_NO_MAX_COUNT = 99;
export const ROLL_NO_DEFAULT_COUNT = 45;
export const ROLL_NO_HINT = 'Search and select your roll number';

export type RollValidation = {
  minValue?: number;
  maxValue?: number;
  /** Discontinued roll numbers hidden from the dropdown (e.g. ["7","12"]). */
  excludedRolls?: string[];
};

export function clampRollCount(count: number): number {
  if (!Number.isFinite(count)) return ROLL_NO_DEFAULT_COUNT;
  return Math.min(ROLL_NO_MAX_COUNT, Math.max(ROLL_NO_MIN_COUNT, Math.floor(count)));
}

export function rollCountFromValidation(validation?: { maxValue?: number } | null): number {
  return clampRollCount(validation?.maxValue ?? ROLL_NO_DEFAULT_COUNT);
}

export function excludedRollsFromValidation(validation?: RollValidation | null): string[] {
  const raw = validation?.excludedRolls;
  if (!Array.isArray(raw)) return [];
  const max = rollCountFromValidation(validation);
  const set = new Set<string>();
  for (const item of raw) {
    const s = String(item).trim();
    if (!/^\d{1,2}$/.test(s)) continue;
    const n = Number(s);
    if (n >= 1 && n <= max) set.add(String(n));
  }
  return [...set].sort((a, b) => Number(a) - Number(b));
}

/** Generate roll labels "1" … "N". */
export function generateRollOptions(count: number): string[] {
  const n = clampRollCount(count);
  return Array.from({ length: n }, (_, i) => String(i + 1));
}

/** Rolls available for selection (skips discontinued). */
export function generateAvailableRollOptions(
  count: number,
  excluded?: string[] | null,
): string[] {
  const taken = new Set((excluded || []).map((x) => String(x).trim()));
  return generateRollOptions(count).filter((o) => !taken.has(o));
}

/** Formats a file question can require. Empty selection means every format. */
export const FORM_FILE_FORMATS = [
  { id: 'pdf', label: 'PDF', extensions: ['pdf'] },
  { id: 'doc', label: 'DOC', extensions: ['doc'] },
  { id: 'docx', label: 'DOCX', extensions: ['docx'] },
  { id: 'png', label: 'PNG', extensions: ['png'] },
  { id: 'jpg', label: 'JPG', extensions: ['jpg', 'jpeg'] },
  { id: 'webp', label: 'WEBP', extensions: ['webp'] },
  { id: 'ppt', label: 'PPT', extensions: ['ppt'] },
  { id: 'pptx', label: 'PPTX', extensions: ['pptx'] },
  { id: 'xls', label: 'XLS', extensions: ['xls'] },
  { id: 'xlsx', label: 'XLSX', extensions: ['xlsx'] },
] as const;

/** Chosen formats, or null when every format is allowed. */
export function selectedFileFormats(validation?: { allowedFileTypes?: string[] | null } | null): string[] | null {
  const raw = (validation?.allowedFileTypes || []).map((type) => String(type).replace(/^\./, '').trim().toLowerCase()).filter(Boolean);
  return raw.length > 0 ? [...new Set(raw)] : null;
}

export function fileAcceptAttribute(validation?: { allowedFileTypes?: string[] | null } | null): string | undefined {
  const selected = selectedFileFormats(validation);
  if (!selected) return undefined;
  const extensions = new Set<string>();
  for (const id of selected) {
    const known = FORM_FILE_FORMATS.find((format) => format.id === id);
    (known ? known.extensions : [id]).forEach((ext) => extensions.add(ext));
  }
  return [...extensions].map((ext) => `.${ext}`).join(',');
}

export function fileFormatLabel(validation?: { allowedFileTypes?: string[] | null } | null): string {
  const selected = selectedFileFormats(validation);
  if (!selected) return 'All formats';
  return selected.map((id) => FORM_FILE_FORMATS.find((format) => format.id === id)?.label || id.toUpperCase()).join(', ');
}

export function fileMatchesAllowedFormat(fileName: string, validation?: { allowedFileTypes?: string[] | null } | null): boolean {
  const selected = selectedFileFormats(validation);
  if (!selected) return true;
  const ext = String(fileName.split('.').pop() || '').toLowerCase();
  return selected.some((id) => {
    const known = FORM_FILE_FORMATS.find((format) => format.id === id);
    return known ? (known.extensions as readonly string[]).includes(ext) : id === ext;
  });
}

export function defaultValidationForFieldType(type: string): {
  maxFileSize?: number;
  maxFiles?: number;
  allowedFileTypes?: string[];
  minValue?: number;
  maxValue?: number;
  excludedRolls?: string[];
  optionMax?: number[];
} {
  if (type === 'file') {
    return { maxFileSize: 10, maxFiles: 1, allowedFileTypes: [] };
  }
  if (type === 'roll_no') {
    return { minValue: 1, maxValue: ROLL_NO_DEFAULT_COUNT, excludedRolls: [] };
  }
  if (type === LIMITED_CHOICE_TYPE) {
    return { optionMax: optionMaxFromValidation(defaultOptionsForFieldType(type), null) };
  }
  return {};
}

export function isValidRollNo(
  value: unknown,
  maxCount: number,
  excluded?: string[] | null,
): boolean {
  if (value == null) return false;
  const s = String(value).trim();
  if (!/^\d{1,2}$/.test(s)) return false;
  const n = Number(s);
  const max = clampRollCount(maxCount);
  if (n < 1 || n > max) return false;
  if ((excluded || []).map(String).includes(s) || (excluded || []).map(String).includes(String(n))) {
    return false;
  }
  return true;
}

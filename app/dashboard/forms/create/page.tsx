'use client';

import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { createClient } from '@/lib/supabase/client';
import { ArrowLeft, Plus, X, GripVertical, Copy, Eye, Settings, ChevronDown, ChevronUp, Upload, Type, AlignLeft, List, CheckSquare, ChevronRight, Calendar, Hash, Mail, FileUp, Image as ImageIcon, Phone, Users, Lock } from 'lucide-react';
import RollExcludeChecklist from '@/components/forms/RollExcludeChecklist';
import FileFormatPicker from '@/components/forms/FileFormatPicker';
import ResponseViewerPicker from '@/components/forms/ResponseViewerPicker';
import FormPagesEditor from '@/components/forms/FormPagesEditor';
import { defaultOptionsForFieldType, defaultValidationForFieldType, isOptionFieldType, isLimitedChoiceField, EXACT_TWO_HINT, LIMITED_CHOICE_HINT, clampRollCount, clampOptionMax, ROLL_NO_MAX_COUNT, ROLL_NO_MIN_COUNT, rollCountFromValidation, excludedRollsFromValidation, optionMaxFromValidation, persistLimitedChoiceFields } from '@/lib/form-field-types';
import { FOLLOW_UP_FIELD_TYPES, dropFollowUpsForOption, isChoiceGate, isFollowUpField, packFollowUps, renameGatedOption, withoutFieldAndFollowUps } from '@/lib/form-conditions';
import ConditionalFollowUpsEditor from '@/components/forms/ConditionalFollowUpsEditor';
import { blankFormPage, fieldsOnPage, pageIndex, pagesMissingQuestions, resolveFormPage, type FormPage } from '@/lib/form-pages';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { EVENT_REGISTRATION_ELIGIBLE_STATUSES } from '@/lib/event-registration';
import { defaultEventFeedbackFields, EVENT_FEEDBACK_FORM_TYPE, toPortalFormFields } from '@/lib/event-feedback-form';
import { publicFormUrl } from '@/lib/form-public-access';
import { FORM_BANNER_HEIGHT, FORM_BANNER_WIDTH, resizeFormBanner } from '@/lib/form-banner';
import { FORM_REFERENCE_DOC_LIMIT, referenceDocSettings, type FormReferenceDoc } from '@/lib/form-reference-docs';
import { notifyEC } from '@/lib/portal-notify-helpers';
import DashboardAtmosphere from '@/components/react-bits/DashboardAtmosphere';
import GradientText from '@/components/react-bits/GradientText';
import { formatPortalDate } from '@/lib/portal-date';

interface FormField {
  id: string;
  field_type: string;
  label: string;
  description: string;
  options: string[];
  required: boolean;
  validation: {
    email?: boolean;
    minLength?: number;
    maxLength?: number;
    minValue?: number;
    maxValue?: number;
    maxFileSize?: number; // MB
    maxFiles?: number;
    allowedFileTypes?: string[];
    excludedRolls?: string[];
    optionMax?: number[];
  };
  order_index: number;
  page_id?: string;
  showWhen?: { fieldId: string; option: string } | null;
}

const FIELD_TYPES = [
  { value: 'text', label: 'Short Answer', icon: Type },
  { value: 'textarea', label: 'Paragraph', icon: AlignLeft },
  { value: 'radio', label: 'Multiple Choice', icon: List },
  { value: 'checkbox', label: 'Checkboxes', icon: CheckSquare },
  { value: 'checkbox_exact_2', label: 'Select Exactly 2', icon: CheckSquare },
  { value: 'dropdown', label: 'Dropdown', icon: ChevronRight },
  { value: 'limited_choice', label: 'Limited slots', icon: Users },
  { value: 'file', label: 'File Upload', icon: FileUp },
  { value: 'date', label: 'Date', icon: Calendar },
  { value: 'number', label: 'Number', icon: Hash },
  { value: 'roll_no', label: 'Roll No (searchable)', icon: Hash },
  { value: 'event_participant', label: 'Event participant (search name)', icon: Type },
  { value: 'mobile', label: 'Mobile Number', icon: Phone },
  { value: 'email', label: 'Email', icon: Mail },
  { value: 'password', label: 'Password (creates a login)', icon: Lock },
];

function generateId() {
  return 'f_' + Math.random().toString(36).substring(2, 9);
}

/** Event row may use `event_date` and/or legacy `date` from different code paths. */
function formatEventListDate(ev: { event_date?: string | null; date?: string | null }) {
  const raw = ev.event_date || ev.date;
  if (!raw) return 'Date TBA';
  try {
    return formatPortalDate(raw) || 'Date TBA';
  } catch {
    return 'Date TBA';
  }
}

export default function CreateFormPage() {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [referenceDocs, setReferenceDocs] = useState<FormReferenceDoc[]>([]);
  const [fields, setFields] = useState<FormField[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeField, setActiveField] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  // Settings
  const [status, setStatus] = useState<'active' | 'draft'>('active');
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [requireLogin, setRequireLogin] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [accessType, setAccessType] = useState<'public' | 'internal'>('public');
  const [responseViewerIds, setResponseViewerIds] = useState<string[]>([]);
  const [responseViewersAll, setResponseViewersAll] = useState(false);
  const [formType, setFormType] = useState<'normal' | 'event_registration' | 'event_feedback'>('normal');
  const [activeEvents, setActiveEvents] = useState<any[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState('');
  /** Normal forms only: optional QR after submit. Event registration always shows QR. */
  const [showAttendanceQrAfterSubmit, setShowAttendanceQrAfterSubmit] = useState(false);
  /** Fee in rupees charged via Razorpay before submit. Empty = free. */
  const [feeInr, setFeeInr] = useState('');
  const initialPage = blankFormPage('Page 1');
  const [pages, setPages] = useState<FormPage[]>([initialPage]);
  const [activePageId, setActivePageId] = useState(initialPage.id);
  const prevFormTypeRef = useRef<string | null>(null);
  const seededFeedbackEventRef = useRef('');

  const router = useRouter();
  const supabase = createClient();
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (formType !== 'event_registration' && formType !== 'event_feedback') return;
    void loadActiveEvents();
  }, [formType]);

  /** Event registration defaults: public link; QR always on for events. */
  useEffect(() => {
    const prev = prevFormTypeRef.current;
    if (formType === 'event_registration' && prev !== 'event_registration') {
      setRequireLogin(false);
      setAccessType('public');
      setShowAttendanceQrAfterSubmit(true);
    }
    if (formType === 'event_feedback' && prev !== 'event_feedback') {
      setRequireLogin(false);
      setAccessType('public');
      setShowAttendanceQrAfterSubmit(false);
      setResponseViewersAll(true);
    }
    if (formType === 'normal' && (prev === 'event_registration' || prev === 'event_feedback')) {
      setShowAttendanceQrAfterSubmit(false);
    }
    prevFormTypeRef.current = formType;
  }, [formType]);

  useEffect(() => {
    if (formType !== 'event_feedback' || !selectedEventId) return;
    if (seededFeedbackEventRef.current === selectedEventId) return;
    const ev = activeEvents.find((row) => row.id === selectedEventId);
    if (!ev) return;
    seededFeedbackEventRef.current = selectedEventId;
    setTitle(`Feedback: ${ev.title}`);
    setDescription(
      `Share feedback for ${ev.title}${ev.guest_name ? ` and ${ev.guest_name}'s talk` : ''}.`,
    );
    const specs = defaultEventFeedbackFields(ev);
    setFields(
      toPortalFormFields(specs).map((f) => ({
        ...f,
        page_id: pages[0]?.id,
      })),
    );
  }, [formType, selectedEventId, activeEvents]);

  async function loadActiveEvents() {
    setEventsLoading(true);
    const wide = await supabase
      .from('events')
      .select('id, title, location, event_date, date, status, created_at, guest_name')
      .in('status', [...EVENT_REGISTRATION_ELIGIBLE_STATUSES])
      .order('created_at', { ascending: false });

    let rows: any[] | null = wide.data;
    let error = wide.error;

    if (
      error &&
      (error.message?.toLowerCase().includes('column') ||
        error.message?.includes('date') ||
        (error as { code?: string }).code === '42703')
    ) {
      const narrow = await supabase
        .from('events')
        .select('id, title, location, event_date, status, created_at, guest_name')
        .in('status', [...EVENT_REGISTRATION_ELIGIBLE_STATUSES])
        .order('created_at', { ascending: false });
      rows = narrow.data;
      error = narrow.error;
    }

    if (error) {
      console.error('loadActiveEvents', error);
      toast.error(error.message || 'Failed to load events');
      setActiveEvents([]);
    } else {
      setActiveEvents(rows || []);
    }
    setEventsLoading(false);
  }

  function addField(type: string) {
    const newField: FormField = {
      id: generateId(),
      field_type: type,
      label: '',
      description: '',
      options: defaultOptionsForFieldType(type),
      required: false,
      validation: defaultValidationForFieldType(type),
      order_index: fields.length,
      page_id: activePageId,
    };
    setFields([...fields, newField]);
    setActiveField(newField.id);
  }

  function duplicateField(index: number) {
    const original = fields[index];
    const copy: FormField = { ...original, id: generateId(), label: original.label + ' (copy)', order_index: fields.length, page_id: original.page_id || activePageId, showWhen: original.showWhen ? { ...original.showWhen } : undefined };
    const children = fields.filter((f) => f.showWhen?.fieldId === original.id).map((child) => ({
      ...child,
      id: generateId(),
      showWhen: { fieldId: copy.id, option: child.showWhen!.option },
    }));
    const updated = [...fields];
    updated.splice(index + 1, 0, copy, ...children);
    setFields(packFollowUps(updated));
  }

  function removeField(index: number) {
    const removed = fields[index];
    if (!removed) return;
    setFields(withoutFieldAndFollowUps(fields, removed.id));
    setActiveField(null);
  }

  function updateField(id: string, updates: Partial<FormField>) {
    setFields(fields.map(f => f.id === id ? { ...f, ...updates } : f));
  }

  function moveField(index: number, direction: 'up' | 'down') {
    const current = fields[index];
    if (!current) return;
    if (isFollowUpField(current)) {
      const siblings = fields.filter((f) => f.showWhen?.fieldId === current.showWhen?.fieldId);
      const si = siblings.findIndex((f) => f.id === current.id);
      const swap = siblings[direction === 'up' ? si - 1 : si + 1];
      if (!swap) return;
      const swapIndex = fields.findIndex((f) => f.id === swap.id);
      if (swapIndex < 0) return;
      const newFields = [...fields];
      [newFields[index], newFields[swapIndex]] = [newFields[swapIndex], newFields[index]];
      setFields(packFollowUps(newFields));
      return;
    }
    const page = resolveFormPage(pages, activePageId);
    const visible = fieldsOnPage(fields, page, pages).filter((f) => !isFollowUpField(f));
    const vi = visible.findIndex((f) => f.id === current.id);
    const swapVis = visible[direction === 'up' ? vi - 1 : vi + 1];
    if (vi < 0 || !swapVis) return;
    const swapIndex = fields.findIndex((f) => f.id === swapVis.id);
    if (swapIndex < 0) return;
    const newFields = [...fields];
    [newFields[index], newFields[swapIndex]] = [newFields[swapIndex], newFields[index]];
    setFields(packFollowUps(newFields));
  }

  function handlePagesChange(next: FormPage[]) {
    if (pages.length === 1 && next.length > 1) {
      setFields(fields.map((f) => ({ ...f, page_id: f.page_id || pages[0].id })));
    }
    if (next.length < pages.length) {
      const removed = pages.find((p) => !next.some((n) => n.id === p.id));
      if (removed) {
        const fallback = next[0].id;
        setFields(fields.map((f) => (f.page_id === removed.id ? { ...f, page_id: fallback } : f)));
      }
    }
    setPages(next);
  }

  function addOption(fieldId: string) {
    const field = fields.find(f => f.id === fieldId);
    if (!field) return;
    const label = isLimitedChoiceField(field.field_type)
      ? `Slot ${field.options.length + 1}`
      : `Option ${field.options.length + 1}`;
    const options = [...field.options, label];
    if (isLimitedChoiceField(field.field_type)) {
      updateField(fieldId, {
        options,
        validation: { ...field.validation, optionMax: optionMaxFromValidation(options, field.validation) },
      });
      return;
    }
    updateField(fieldId, { options });
  }

  function updateOption(fieldId: string, optIndex: number, value: string) {
    const field = fields.find(f => f.id === fieldId);
    if (!field) return;
    const previous = field.options[optIndex];
    const opts = [...field.options];
    opts[optIndex] = value;
    setFields(renameGatedOption(
      fields.map((f) => (f.id === fieldId ? { ...f, options: opts } : f)),
      fieldId,
      previous,
      value,
    ));
  }

  function updateOptionMax(fieldId: string, optIndex: number, value: string) {
    const field = fields.find(f => f.id === fieldId);
    if (!field) return;
    const optionMax = optionMaxFromValidation(field.options, field.validation);
    optionMax[optIndex] = clampOptionMax(value);
    updateField(fieldId, { validation: { ...field.validation, optionMax } });
  }

  function removeOption(fieldId: string, optIndex: number) {
    const field = fields.find(f => f.id === fieldId);
    if (!field) return;
    const minOpts = field.field_type === 'checkbox_exact_2' ? 2 : 1;
    if (field.options.length <= minOpts) {
      if (field.field_type === 'checkbox_exact_2') toast.error('Exactly-2 questions need at least 2 options');
      return;
    }
    const removed = field.options[optIndex];
    const options = field.options.filter((_, i) => i !== optIndex);
    let next = fields.map((f) => {
      if (f.id !== fieldId) return f;
      if (isLimitedChoiceField(field.field_type)) {
        const optionMax = optionMaxFromValidation(field.options, field.validation).filter((_, i) => i !== optIndex);
        return { ...f, options, validation: { ...f.validation, optionMax } };
      }
      return { ...f, options };
    });
    next = dropFollowUpsForOption(next, fieldId, removed);
    setFields(next);
  }

  async function handleBannerUpload(file: File) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    let banner: Blob;
    try {
      banner = await resizeFormBanner(file);
    } catch {
      toast.error('Could not resize that image to 1600×480');
      return;
    }
    const path = `form-banners/${user.id}/${Date.now()}.jpg`;
    const { error } = await supabase.storage.from('documents').upload(path, banner, { contentType: 'image/jpeg' });
    if (error) { toast.error('Failed to upload banner'); return; }
    const { data } = supabase.storage.from('documents').getPublicUrl(path);
    setBannerUrl(data.publicUrl);
    toast.success('Banner uploaded');
  }

  async function handleReferenceDocUpload(file: File) {
    if (referenceDocs.length >= FORM_REFERENCE_DOC_LIMIT) {
      toast.error('A form can have at most 2 reference documents');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast.error('Document must be 20 MB or smaller');
      return;
    }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const safeName = file.name.replace(/[^\w.\-() ]+/g, '_').slice(0, 80) || 'document';
    const path = `form-documents/${user.id}/${Date.now()}-${safeName}`;
    const { error } = await supabase.storage.from('documents').upload(path, file, {
      contentType: file.type || 'application/octet-stream',
    });
    if (error) { toast.error('Failed to upload document'); return; }
    const { data } = supabase.storage.from('documents').getPublicUrl(path);
    setReferenceDocs((current) => [...current, { url: data.publicUrl, name: file.name }].slice(0, FORM_REFERENCE_DOC_LIMIT));
    toast.success('Reference document added');
  }

  async function handleSubmit() {
    if (!title.trim()) { toast.error('Form title is required'); return; }
    if (fields.length === 0) { toast.error('Add at least one question'); return; }
    if ((formType === 'event_registration' || formType === 'event_feedback') && !selectedEventId) {
      toast.error(
        formType === 'event_feedback'
          ? 'Select an event for the feedback form'
          : 'Select an active event for event registration form',
      );
      return;
    }
    const emptyLabels = fields.filter(f => !f.label.trim());
    if (emptyLabels.length > 0) { toast.error('All questions must have labels'); return; }
    const badExactTwo = fields.find(f => f.field_type === 'checkbox_exact_2' && f.options.filter(o => o.trim()).length < 2);
    if (badExactTwo) { toast.error('"Select Exactly 2" questions need at least 2 options'); return; }
    const badLimited = fields.find(f => isLimitedChoiceField(f.field_type) && f.options.filter(o => o.trim()).length < 1);
    if (badLimited) { toast.error('Limited slots questions need at least one option'); return; }
    const badRoll = fields.find(f => f.field_type === 'roll_no' && !rollCountFromValidation(f.validation));
    if (badRoll) { toast.error('Set how many roll numbers (1–99) for Roll No questions'); return; }
    const emptyPages = pagesMissingQuestions(pages, fields);
    if (emptyPages.length > 0) {
      toast.error(`Add at least one question to: ${emptyPages.join(', ')}`);
      return;
    }

    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { toast.error('Not authenticated'); setLoading(false); return; }

    const { data: form, error } = await supabase
      .from('forms')
      .insert({
        title: title.trim(),
        description: description.trim() || null,
        fields: persistLimitedChoiceFields(fields),
        created_by: user.id,
        is_active: status === 'active',
        settings: {
          banner_url: bannerUrl,
          ...referenceDocSettings(referenceDocs),
          allow_multiple: allowMultiple,
          require_login: requireLogin,
          start_date: startDate || null,
          end_date: endDate || null,
          access_type: accessType,
          status,
          response_viewer_ids: responseViewersAll ? [] : responseViewerIds,
          response_viewers_all: responseViewersAll,
          show_attendance_qr_after_submit:
            formType === 'event_registration' ? true : showAttendanceQrAfterSubmit,
          fee_inr: (() => {
            const feeValue = Number(feeInr);
            return Number.isFinite(feeValue) && feeValue >= 1 ? Math.round(feeValue * 100) / 100 : null;
          })(),
          pages,
        },
        form_type: formType,
        event_id:
          formType === 'event_registration' || formType === 'event_feedback' ? selectedEventId : null,
      })
      .select()
      .single();

    if (error) { toast.error('Failed to create form: ' + error.message); setLoading(false); return; }

    await notifyEC(supabase, {
      type: 'form',
      title: 'New form created',
      message: `"${title.trim()}" was created on the portal.`,
      link: `/dashboard/forms/${form.id}`,
      related_id: form.id,
    });

    const link = publicFormUrl(window.location.origin, form.id);
    navigator.clipboard.writeText(link);
    toast.success('Form created — share link copied to clipboard.');
    router.push(`/dashboard/forms/${form.id}`);
  }

  const activePage = resolveFormPage(pages, activePageId);
  const visibleFields = fieldsOnPage(fields, activePage, pages);
  const editorFields = visibleFields;

  if (showPreview) {
    return (
      <div className="min-h-screen bg-mesh py-8 px-4 relative overflow-hidden">
        <div className="absolute top-20 right-20 w-80 h-80 bg-gradient-to-br from-indigo-400/8 to-purple-400/8 rounded-full blur-3xl pointer-events-none" />
        <div className="max-w-2xl mx-auto relative z-10">
          <motion.button
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            onClick={() => setShowPreview(false)}
            className="mb-4 text-indigo-500 hover:text-indigo-700 font-semibold flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Editor
          </motion.button>
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="premium-panel rounded-t-3xl overflow-hidden mb-1 shadow-xl">
            <div className="h-1.5 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500" />
            <div className="p-8">
              {bannerUrl && <img src={bannerUrl} alt="Banner" className="w-full aspect-[1600/480] object-cover rounded-xl mb-4" />}
              {referenceDocs.length > 0 && (
                <div className="mb-4 space-y-2">
                  {referenceDocs.map((doc) => (
                    <a key={doc.url} href={doc.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm font-semibold text-indigo-700">
                      <span className="truncate">{doc.name || 'Reference document'}</span>
                      <span>Open</span>
                    </a>
                  ))}
                </div>
              )}
              <h1 className="text-3xl font-extrabold text-gradient tracking-tight">{title || 'Untitled Form'}</h1>
              {description && <p className="text-gray-400 mt-2 whitespace-pre-wrap">{description}</p>}
              {pages.length > 1 && (
                <div className="mt-3">
                  <p className="text-sm text-indigo-600 font-semibold">
                    {activePage.title} · page {pageIndex(pages, activePage.id) + 1} of {pages.length}
                  </p>
                  {activePage.description && (
                    <p className="text-sm text-gray-500 mt-1 whitespace-pre-wrap">{activePage.description}</p>
                  )}
                </div>
              )}
            </div>
          </motion.div>
          {editorFields.map((field, i) => (
            <motion.div key={field.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="glass p-6 mb-1">
              <p className="text-lg font-semibold text-gray-800 mb-3 whitespace-pre-wrap">
                {isFollowUpField(field) && (
                  <span className="mr-2 inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 align-middle">
                    If {field.showWhen?.option}
                  </span>
                )}
                {field.label || `Question ${i + 1}`}
                {field.required && <span className="text-red-400 ml-1">*</span>}
              </p>
              {field.description && <p className="text-sm text-gray-400 mb-3 whitespace-pre-wrap">{field.description}</p>}
              {field.field_type === 'text' && <div className="border-b-2 border-gray-200 py-2 text-gray-300">Short answer text</div>}
              {field.field_type === 'event_participant' && (
                <div className="border-2 border-gray-200 rounded-xl p-2.5 text-gray-300 text-sm">
                  Search & select name from this event’s participants
                </div>
              )}
              {field.field_type === 'textarea' && <div className="border-b-2 border-gray-200 py-2 text-gray-300 h-20">Long answer text</div>}
              {field.field_type === 'email' && <div className="border-b-2 border-gray-200 py-2 text-gray-300">email@example.com</div>}
              {field.field_type === 'number' && <div className="border-b-2 border-gray-200 py-2 text-gray-300">0</div>}
              {field.field_type === 'roll_no' && (
                <div className="border-2 border-gray-200 rounded-xl p-2.5 text-gray-300 text-sm">
                  Search & select · rolls 1–{rollCountFromValidation(field.validation)}
                </div>
              )}
              {field.field_type === 'mobile' && <div className="border-b-2 border-gray-200 py-2 text-gray-300">9876543210</div>}
              {field.field_type === 'password' && <div className="border-b-2 border-gray-200 py-2 text-gray-300">••••••••</div>}
              {field.field_type === 'date' && <div className="border-b-2 border-gray-200 py-2 text-gray-300">DD/MM/YYYY</div>}
              {field.field_type === 'file' && <div className="border-2 border-dashed border-gray-200 rounded-2xl p-6 text-center text-gray-300"><Upload className="w-8 h-8 mx-auto mb-2" />Click to upload</div>}
              {field.field_type === 'radio' && field.options.map((opt, j) => (
                <label key={j} className="flex items-center gap-3 py-2"><span className="w-5 h-5 rounded-full border-2 border-gray-400" /><span className="text-gray-700">{opt}</span></label>
              ))}
              {field.field_type === 'checkbox' && field.options.map((opt, j) => (
                <label key={j} className="flex items-center gap-3 py-2"><span className="w-5 h-5 rounded border-2 border-gray-400" /><span className="text-gray-700">{opt}</span></label>
              ))}
              {field.field_type === 'checkbox_exact_2' && (
                <>
                  <p className="text-xs text-indigo-600 font-medium mb-1">{EXACT_TWO_HINT}</p>
                  {field.options.map((opt, j) => (
                    <label key={j} className="flex items-center gap-3 py-2"><span className="w-5 h-5 rounded border-2 border-gray-400" /><span className="text-gray-700">{opt}</span></label>
                  ))}
                </>
              )}
              {field.field_type === 'dropdown' && (
                <select className="w-full border-b-2 border-gray-200 py-2 text-gray-300 bg-transparent" disabled>
                  <option>Choose</option>
                  {field.options.map((opt, j) => <option key={j}>{opt}</option>)}
                </select>
              )}
              {field.field_type === 'limited_choice' && field.options.map((opt, j) => (
                <label key={j} className="flex items-center gap-3 py-2">
                  <span className="w-5 h-5 rounded-full border-2 border-gray-400" />
                  <span className="text-gray-700">{opt}</span>
                </label>
              ))}
            </motion.div>
          ))}
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} className="premium-panel rounded-b-3xl p-6 mt-1">
            <button disabled className="btn-gradient-purple px-8 py-3 rounded-2xl font-semibold opacity-60 shadow-lg shadow-purple-500/10">Submit</button>
          </motion.div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-mesh py-8 px-4 relative overflow-hidden">
      <DashboardAtmosphere meshOpacity="opacity-55" />

      <div className="max-w-5xl mx-auto relative z-10">
        {/* Top Bar */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6"
        >
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <Link href="/dashboard/forms" className="text-gray-400 hover:text-indigo-600 transition shrink-0">
              <ArrowLeft className="w-6 h-6" />
            </Link>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight truncate">
              <GradientText
                className="!mx-0 text-xl sm:text-2xl font-extrabold"
                colors={['#0f766e', '#2563eb', '#0891b2', '#0f766e']}
                animationSpeed={8}
              >
                Create Form
              </GradientText>
            </h1>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.97 }} onClick={() => setShowPreview(true)} className="glass px-3 sm:px-4 py-2 rounded-xl text-gray-700 hover:shadow-md transition flex items-center gap-2 text-sm font-medium">
              <Eye className="w-4 h-4" /> <span className="hidden xs:inline sm:inline">Preview</span>
            </motion.button>
            <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.97 }} onClick={() => setShowSettings(!showSettings)} className="glass px-3 sm:px-4 py-2 rounded-xl text-gray-700 hover:shadow-md transition flex items-center gap-2 text-sm font-medium">
              <Settings className="w-4 h-4" /> Settings
            </motion.button>
            <motion.button whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.97 }} onClick={handleSubmit} disabled={loading} className="btn-gradient-blue px-4 sm:px-6 py-2 rounded-xl font-semibold disabled:opacity-50 shadow-lg shadow-blue-500/20 text-sm">
              {loading ? 'Creating...' : 'Publish Form'}
            </motion.button>
          </div>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Left: Question Types */}
          <div className="lg:col-span-1">
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.4, delay: 0.1 }}
              className="premium-card rounded-2xl p-4 sticky top-8 shadow-md"
            >
              <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">Question Types</h3>
              <div className="space-y-1">
                {FIELD_TYPES.map(ft => {
                  const Icon = ft.icon;
                  return (
                    <button key={ft.value} onClick={() => addField(ft.value)} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-gray-600 hover:bg-gradient-to-r hover:from-indigo-50 hover:to-purple-50 hover:text-indigo-700 transition-all text-left group">
                      <Icon className="w-4 h-4 group-hover:scale-110 transition-transform" />
                      {ft.label}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>

          {/* Right: Form Builder */}
          <div className="lg:col-span-3 space-y-4">
            {/* Settings Panel */}
            <AnimatePresence>
              {showSettings && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.3 }}
                  className="overflow-hidden"
                >
                  <div className="premium-card rounded-2xl p-6 space-y-4 shadow-md mb-4">
                    <h3 className="text-lg font-extrabold text-gradient">Form Settings</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Status</label>
                        <select value={status} onChange={e => setStatus(e.target.value as any)} className="w-full border border-gray-200 rounded-xl px-3 py-2 bg-white/80">
                          <option value="active">Active (publish immediately)</option>
                          <option value="draft">Draft (save for later)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Access</label>
                        <select value={accessType} onChange={e => setAccessType(e.target.value as any)} className="w-full border border-gray-200 rounded-xl px-3 py-2 bg-white/80">
                          <option value="internal">Portal users only</option>
                          <option value="public">Public (via link)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Start Date</label>
                        <input type="datetime-local" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full border border-gray-200 rounded-xl px-3 py-2 bg-white/80" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">End Date / Deadline</label>
                        <input type="datetime-local" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-full border border-gray-200 rounded-xl px-3 py-2 bg-white/80" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Fee (₹)</label>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={feeInr}
                          onChange={(e) => setFeeInr(e.target.value)}
                          placeholder="0 = free"
                          className="w-full border border-gray-200 rounded-xl px-3 py-2 bg-white/80"
                        />
                        <p className="mt-1 text-xs text-gray-500">
                          {formType === 'event_registration'
                            ? 'Optional. If the linked event already has a registration fee, that amount is used instead.'
                            : 'Charged with Razorpay before the form is submitted (ID cards, merch, etc.).'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-6">
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allowMultiple} onChange={e => setAllowMultiple(e.target.checked)} className="rounded text-indigo-600" /> Allow multiple responses <span className="text-gray-400 text-xs">(same email/mobile can submit again)</span></label>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={requireLogin} onChange={e => setRequireLogin(e.target.checked)} className="rounded text-indigo-600" /> Require login</label>
                      {formType === 'normal' && (
                        <label className="flex items-center gap-2 text-sm max-w-md">
                          <input type="checkbox" checked={showAttendanceQrAfterSubmit} onChange={e => setShowAttendanceQrAfterSubmit(e.target.checked)} className="rounded text-indigo-600" />
                          <span>Show personal QR after submit <span className="text-gray-400 text-xs">(optional)</span></span>
                        </label>
                      )}
                      {formType === 'event_registration' && (
                        <p className="text-sm text-emerald-700 font-medium">Personal check-in QR is always shown after event registration.</p>
                      )}
                      {formType === 'event_feedback' && (
                        <p className="text-sm text-emerald-700 font-medium">
                          No check-in QR. Responses show on Event Progress.
                        </p>
                      )}
                    </div>
                    <div className="pt-2 border-t border-gray-100">
                      <ResponseViewerPicker
                        allowAll={responseViewersAll}
                        selectedIds={responseViewerIds}
                        onChange={({ allowAll, ids }) => {
                          setResponseViewersAll(allowAll);
                          setResponseViewerIds(ids);
                        }}
                      />
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Form Header Card */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.15 }}
              className="premium-panel rounded-2xl overflow-hidden shadow-md space-y-4"
            >
              <div className="h-1.5 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500" />
              <div className="p-6 space-y-4">
                {bannerUrl ? (
                  <div className="relative">
                    <img src={bannerUrl} alt="Banner" className="w-full aspect-[1600/480] object-cover rounded-xl" />
                    <button onClick={() => setBannerUrl('')} className="absolute top-2 right-2 bg-black/50 text-white p-1 rounded-full hover:bg-black/70"><X className="w-4 h-4" /></button>
                  </div>
                ) : (
                  <button onClick={() => bannerInputRef.current?.click()} className="w-full border-2 border-dashed border-gray-300 rounded-xl p-4 text-gray-400 hover:border-indigo-400 hover:text-indigo-500 transition flex items-center justify-center gap-2 text-sm">
                    <ImageIcon className="w-5 h-5" /> Add banner ({FORM_BANNER_WIDTH}×{FORM_BANNER_HEIGHT})
                  </button>
                )}
                <input ref={bannerInputRef} type="file" accept="image/*" className="hidden" onChange={e => e.target.files?.[0] && handleBannerUpload(e.target.files[0])} />
                {referenceDocs.map((doc, index) => (
                  <div key={doc.url} className="flex items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3 py-2">
                    <a href={doc.url} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-sm font-medium text-indigo-700">
                      {doc.name || 'Reference document'}
                    </a>
                    <button type="button" onClick={() => setReferenceDocs((current) => current.filter((_, i) => i !== index))} className="shrink-0 text-gray-400 hover:text-red-500" aria-label="Remove reference document"><X className="w-4 h-4" /></button>
                  </div>
                ))}
                {referenceDocs.length < FORM_REFERENCE_DOC_LIMIT && (
                  <button type="button" onClick={() => docInputRef.current?.click()} className="w-full border-2 border-dashed border-gray-300 rounded-xl p-4 text-gray-400 hover:border-indigo-400 hover:text-indigo-500 transition flex items-center justify-center gap-2 text-sm">
                    <FileUp className="w-5 h-5" /> Add reference document ({referenceDocs.length}/{FORM_REFERENCE_DOC_LIMIT})
                  </button>
                )}
                <input ref={docInputRef} type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,application/pdf" className="hidden" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void handleReferenceDocUpload(file); }} />
                <p className="text-xs text-gray-400 -mt-2">Up to 2 documents. People filling this form can open them while they answer.</p>
                <input type="text" value={title} onChange={e => setTitle(e.target.value)} placeholder="Form Title *" className="w-full text-2xl font-bold bg-transparent border-b-2 border-gray-200 focus:border-indigo-500 outline-none py-2 placeholder-gray-300" />
                <textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Form description (optional). Press Enter for a new line." rows={3} className="w-full text-gray-500 bg-transparent border-b border-gray-100 focus:border-indigo-400 outline-none py-1 placeholder-gray-300 resize-y" />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Form Type</label>
                    <select value={formType} onChange={e => setFormType(e.target.value as any)} className="w-full border border-gray-200 rounded-xl px-3 py-2 bg-white/80">
                      <option value="normal">Normal Form</option>
                      <option value="event_registration">Event Registration Form</option>
                      <option value="event_feedback">Event Feedback Form</option>
                    </select>
                  </div>
                  {(formType === 'event_registration' || formType === 'event_feedback') && (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Active Event</label>
                      {eventsLoading ? (
                        <div className="w-full border border-gray-200 rounded-xl px-3 py-2 bg-white/80 text-gray-500 text-sm">Loading active events...</div>
                      ) : activeEvents.length === 0 ? (
                        <div className="w-full border border-amber-200 rounded-xl px-3 py-2 bg-amber-50 text-amber-700 text-sm">No published events found (active, in progress, or faculty-approved). Approve the event in Proposals first.</div>
                      ) : (
                        <select value={selectedEventId} onChange={e => setSelectedEventId(e.target.value)} className="w-full border border-gray-200 rounded-xl px-3 py-2 bg-white/80">
                          <option value="">Select an event</option>
                          {activeEvents.map((ev) => (
                            <option key={ev.id} value={ev.id}>
                              {ev.title} · {formatEventListDate(ev)} · {ev.location || 'Venue TBA'}
                              {ev.guest_name ? ` · ${ev.guest_name}` : ''}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>

            <FormPagesEditor
              pages={pages}
              activePageId={activePage.id}
              onChange={handlePagesChange}
              onSelect={setActivePageId}
            />

            {/* Questions */}
            {editorFields.map((field) => {
              const index = fields.findIndex((f) => f.id === field.id);
              const followUp = isFollowUpField(field);
              const moveGroup = followUp
                ? editorFields.filter((f) => f.showWhen?.fieldId === field.showWhen?.fieldId)
                : editorFields.filter((f) => !isFollowUpField(f));
              const visIndex = moveGroup.findIndex((f) => f.id === field.id);
              const isActive = activeField === field.id;
              const typeChoices = followUp ? FOLLOW_UP_FIELD_TYPES : FIELD_TYPES;
              const TypeIcon = FIELD_TYPES.find(ft => ft.value === field.field_type)?.icon || Type;
              return (
                <motion.div
                  key={field.id}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: index * 0.04 }}
                  whileHover={{ y: -2 }}
                  onClick={() => setActiveField(field.id)}
                  className={`premium-card rounded-2xl p-6 transition-all cursor-pointer shadow-md ${isActive ? 'ring-2 ring-indigo-500 shadow-xl' : 'hover:shadow-lg'}`}
                >
                  <div className="flex items-start gap-3">
                    <div className="pt-1 text-gray-300 cursor-grab"><GripVertical className="w-5 h-5" /></div>
                    <div className="flex-1 space-y-3">
                      {/* Question label */}
                      <div className="flex items-start gap-3">
                        <textarea value={field.label} onChange={e => updateField(field.id, { label: e.target.value })} placeholder={`Question ${index + 1}. Press Enter for a new line.`} rows={2} className="flex-1 text-lg font-medium bg-transparent border-b-2 border-gray-200 focus:border-indigo-500 outline-none py-1 placeholder-gray-300 resize-y" />
                        {followUp && (
                          <span className="shrink-0 rounded-full bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700">
                            If {field.showWhen?.option}
                          </span>
                        )}
                        <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 text-indigo-600 text-xs font-medium">
                          <TypeIcon className="w-3.5 h-3.5" />
                          {FIELD_TYPES.find(ft => ft.value === field.field_type)?.label}
                        </div>
                      </div>

                      {/* Description */}
                      {isActive && (
                        <textarea value={field.description} onChange={e => updateField(field.id, { description: e.target.value })} placeholder="Description / help text (optional). Press Enter for a new line." rows={2} className="w-full text-sm text-gray-500 bg-transparent border-b border-gray-100 focus:border-indigo-300 outline-none py-1 placeholder-gray-300 resize-y" />
                      )}

                      {/* Options for choice fields */}
                      {isOptionFieldType(field.field_type) && (
                        <div className="space-y-2 mt-2">
                          {field.field_type === 'checkbox_exact_2' && (
                            <p className="text-xs text-indigo-600 font-medium">{EXACT_TWO_HINT} · add at least 2 options</p>
                          )}
                          {field.field_type === 'limited_choice' && (
                            <p className="text-xs text-indigo-600 font-medium">{LIMITED_CHOICE_HINT} Once 10 or fewer seats are left, the form shows how many are still available.</p>
                          )}
                          {field.options.map((opt, oi) => (
                            <div key={oi} className="flex items-center gap-2">
                              {field.field_type === 'radio' && <span className="w-4 h-4 rounded-full border-2 border-gray-400 flex-shrink-0" />}
                              {field.field_type === 'limited_choice' && <span className="w-4 h-4 rounded-full border-2 border-indigo-400 flex-shrink-0" />}
                              {(field.field_type === 'checkbox' || field.field_type === 'checkbox_exact_2') && <span className="w-4 h-4 rounded border-2 border-gray-400 flex-shrink-0" />}
                              {field.field_type === 'dropdown' && <span className="text-gray-400 text-sm w-5">{oi + 1}.</span>}
                              <input type="text" value={opt} onChange={e => updateOption(field.id, oi, e.target.value)} className="flex-1 bg-transparent border-b border-gray-200 focus:border-indigo-400 outline-none py-1 text-sm" />
                              {field.field_type === 'limited_choice' && (
                                <label className="flex items-center gap-1 text-xs text-gray-500 shrink-0">
                                  Max
                                  <input
                                    type="number"
                                    min={1}
                                    max={100000}
                                    value={optionMaxFromValidation(field.options, field.validation)[oi]}
                                    onChange={e => updateOptionMax(field.id, oi, e.target.value)}
                                    className="w-20 border rounded-lg px-2 py-1 text-sm"
                                  />
                                </label>
                              )}
                              {field.options.length > (field.field_type === 'checkbox_exact_2' ? 2 : 1) && <button onClick={() => removeOption(field.id, oi)} className="text-gray-400 hover:text-red-500"><X className="w-4 h-4" /></button>}
                            </div>
                          ))}
                          <button onClick={() => addOption(field.id)} className="text-indigo-600 text-sm hover:text-indigo-700 flex items-center gap-1 mt-1">
                            <Plus className="w-3.5 h-3.5" /> Add option
                          </button>
                        </div>
                      )}

                      {isActive && isChoiceGate(field.field_type) && (
                        <ConditionalFollowUpsEditor
                          parent={field}
                          fields={fields}
                          onChange={setFields}
                          onAdded={setActiveField}
                        />
                      )}

                      {/* File upload settings */}
                      {field.field_type === 'file' && isActive && (
                        <div className="bg-gray-50 rounded-xl p-4 space-y-3 mt-2">
                          <p className="text-sm font-medium text-gray-700">File Upload Settings</p>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="text-xs text-gray-500">Max file size (MB)</label>
                              <input type="number" value={field.validation.maxFileSize || 10} onChange={e => updateField(field.id, { validation: { ...field.validation, maxFileSize: parseInt(e.target.value) } })} className="w-full border rounded-lg px-2 py-1 text-sm" min={1} max={50} />
                            </div>
                            <div>
                              <label className="text-xs text-gray-500">Max files</label>
                              <input type="number" value={field.validation.maxFiles || 1} onChange={e => updateField(field.id, { validation: { ...field.validation, maxFiles: parseInt(e.target.value) } })} className="w-full border rounded-lg px-2 py-1 text-sm" min={1} max={10} />
                            </div>
                          </div>
                          <FileFormatPicker
                            allowed={field.validation.allowedFileTypes}
                            onChange={(allowedFileTypes) => updateField(field.id, { validation: { ...field.validation, allowedFileTypes } })}
                          />
                        </div>
                      )}

                      {isActive && field.field_type === 'roll_no' && (
                        <div className="bg-gray-50 rounded-xl p-4 space-y-3 mt-2">
                          <p className="text-xs font-medium text-gray-500">Roll numbers</p>
                          <label className="text-xs text-gray-500">How many rolls? (generates 1 … N)</label>
                          <input
                            type="number"
                            min={ROLL_NO_MIN_COUNT}
                            max={ROLL_NO_MAX_COUNT}
                            value={rollCountFromValidation(field.validation)}
                            onChange={e => {
                              const n = clampRollCount(parseInt(e.target.value, 10) || ROLL_NO_MIN_COUNT);
                              const pruned = excludedRollsFromValidation(field.validation).filter((r) => Number(r) <= n);
                              updateField(field.id, { validation: { ...field.validation, minValue: 1, maxValue: n, excludedRolls: pruned } });
                            }}
                            className="w-full border rounded-lg px-2 py-1.5 text-sm"
                          />
                          <RollExcludeChecklist
                            count={rollCountFromValidation(field.validation)}
                            validation={field.validation}
                            onChangeExcluded={(excludedRolls) =>
                              updateField(field.id, { validation: { ...field.validation, excludedRolls } })
                            }
                          />
                          <p className="text-xs text-gray-400">
                            Dropdown shows {rollCountFromValidation(field.validation) - excludedRollsFromValidation(field.validation).length} available rolls (searchable).
                          </p>
                        </div>
                      )}
                      {/* Validation for text/number */}
                      {isActive && ['text', 'textarea', 'mobile'].includes(field.field_type) && (
                        <div className="bg-gray-50 rounded-xl p-4 space-y-2 mt-2">
                          <p className="text-xs font-medium text-gray-500">Validation (optional)</p>
                          <div className="grid grid-cols-2 gap-3">
                            <div><label className="text-xs text-gray-500">Min length</label><input type="number" value={field.validation.minLength || ''} onChange={e => updateField(field.id, { validation: { ...field.validation, minLength: parseInt(e.target.value) || undefined } })} className="w-full border rounded-lg px-2 py-1 text-sm" /></div>
                            <div><label className="text-xs text-gray-500">Max length</label><input type="number" value={field.validation.maxLength || ''} onChange={e => updateField(field.id, { validation: { ...field.validation, maxLength: parseInt(e.target.value) || undefined } })} className="w-full border rounded-lg px-2 py-1 text-sm" /></div>
                          </div>
                        </div>
                      )}
                      {isActive && field.field_type === 'number' && (
                        <div className="bg-gray-50 rounded-xl p-4 space-y-2 mt-2">
                          <p className="text-xs font-medium text-gray-500">Validation (optional)</p>
                          <div className="grid grid-cols-2 gap-3">
                            <div><label className="text-xs text-gray-500">Min value</label><input type="number" value={field.validation.minValue ?? ''} onChange={e => updateField(field.id, { validation: { ...field.validation, minValue: parseInt(e.target.value) || undefined } })} className="w-full border rounded-lg px-2 py-1 text-sm" /></div>
                            <div><label className="text-xs text-gray-500">Max value</label><input type="number" value={field.validation.maxValue ?? ''} onChange={e => updateField(field.id, { validation: { ...field.validation, maxValue: parseInt(e.target.value) || undefined } })} className="w-full border rounded-lg px-2 py-1 text-sm" /></div>
                          </div>
                        </div>
                      )}

                      {/* Bottom toolbar */}
                      {isActive && (
                        <div className="flex items-center justify-between pt-3 border-t border-gray-100 mt-3">
                          <div className="flex items-center gap-2">
                            <select value={typeChoices.some((ft) => ft.value === field.field_type) ? field.field_type : typeChoices[0].value} onChange={e => {
                              const nextType = e.target.value;
                              let nextOptions = field.options;
                              if (isOptionFieldType(nextType)) {
                                if (nextOptions.length === 0 || (nextType === 'checkbox_exact_2' && nextOptions.length < 2)) {
                                  nextOptions = defaultOptionsForFieldType(nextType);
                                }
                              }
                              let nextValidation = nextType === 'roll_no' && !field.validation?.maxValue
                                ? { ...field.validation, ...defaultValidationForFieldType('roll_no') }
                                : field.validation;
                              if (nextType === 'limited_choice') {
                                nextValidation = {
                                  ...nextValidation,
                                  optionMax: optionMaxFromValidation(nextOptions, field.validation),
                                };
                              }
                              const nextFields = fields.map((f) => (
                                f.id === field.id
                                  ? { ...f, field_type: nextType, options: nextOptions, validation: nextValidation }
                                  : f
                              ));
                              setFields(isChoiceGate(nextType) ? nextFields : nextFields.filter((f) => f.showWhen?.fieldId !== field.id));
                            }} className="text-sm border rounded-lg px-2 py-1 bg-white/80">
                              {typeChoices.map(ft => <option key={ft.value} value={ft.value}>{ft.label}</option>)}
                            </select>
                          </div>
                          <div className="flex items-center gap-3">
                            <button onClick={() => duplicateField(index)} className="text-gray-400 hover:text-indigo-600" title="Duplicate"><Copy className="w-4 h-4" /></button>
                            <button onClick={() => removeField(index)} className="text-gray-400 hover:text-red-500" title="Delete"><X className="w-4 h-4" /></button>
                            <button onClick={() => moveField(index, 'up')} disabled={visIndex === 0} className="text-gray-400 hover:text-indigo-600 disabled:opacity-30" title="Move up"><ChevronUp className="w-4 h-4" /></button>
                            <button onClick={() => moveField(index, 'down')} disabled={visIndex === moveGroup.length - 1} className="text-gray-400 hover:text-indigo-600 disabled:opacity-30" title="Move down"><ChevronDown className="w-4 h-4" /></button>
                            <div className="border-l border-gray-200 pl-3 flex items-center gap-2">
                              <label className="flex items-center gap-1.5 text-sm text-gray-600">
                                <input type="checkbox" checked={field.required} onChange={e => updateField(field.id, { required: e.target.checked })} className="rounded text-indigo-600" />
                                Required
                              </label>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}

            {/* Add question button */}
            {visibleFields.length === 0 ? (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="premium-card rounded-2xl p-12 text-center shadow-md"
              >
                <motion.div animate={{ y: [0, -6, 0] }} transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}>
                  <Plus className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                </motion.div>
                <p className="text-gray-400 mb-4">No questions on this page yet. Add a question from the panel on the left.</p>
                <motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.97 }} onClick={() => addField('text')} className="btn-gradient-blue px-6 py-2 rounded-2xl font-semibold shadow-lg shadow-blue-500/20">
                  <Plus className="w-4 h-4 inline mr-2" /> Add Question
                </motion.button>
              </motion.div>
            ) : (
              <motion.button whileHover={{ scale: 1.02, y: -2 }} whileTap={{ scale: 0.98 }} onClick={() => addField('text')} className="w-full premium-card rounded-2xl p-4 text-indigo-500 hover:shadow-lg transition flex items-center justify-center gap-2 font-semibold shadow-md">
                <Plus className="w-5 h-5" /> Add Question
              </motion.button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
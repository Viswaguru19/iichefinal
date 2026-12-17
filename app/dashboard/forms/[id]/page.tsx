'use client';

import PortalLoadingScreen from '@/components/PortalLoadingScreen';
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckoutCancelledError, FORM_PAYMENT_META_KEY, payForForm, type VerifiedFormPayment } from '@/lib/razorpay-checkout';
import { createClient } from '@/lib/supabase/client';
import { ArrowLeft, Share2, Check, Lock, AlertTriangle, Upload, ExternalLink, ShieldCheck } from 'lucide-react';
import { EXACT_TWO_HINT, LIMITED_CHOICE_HINT, isValidRollNo, isLimitedChoiceField, isLimitedChoiceFull, limitedChoiceSeatsLabel, rollCountFromValidation, excludedRollsFromValidation, optionMaxFromValidation, fileAcceptAttribute, fileFormatLabel, fileMatchesAllowedFormat } from '@/lib/form-field-types';
import { isFieldAsked } from '@/lib/form-conditions';
import SearchableRollSelect from '@/components/forms/SearchableRollSelect';
import EmailOtpGate from '@/components/forms/EmailOtpGate';
import SearchableParticipantSelect, {
  type FeedbackRosterPerson,
} from '@/components/forms/SearchableParticipantSelect';
import {
  EVENT_FEEDBACK_FORM_TYPE,
  FEEDBACK_PARTICIPANT_META_KEY,
  isFeedbackNameField,
  isFeedbackRollField,
} from '@/lib/event-feedback-form';
import { canViewFormResponses, shouldShowPersonalQrAfterSubmit, isFormCollecting, isFormTestMode, isFormBeforeStart, isFormPastDeadline, parseFormScheduleLocal } from '@/lib/form-access';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import toast from 'react-hot-toast';
import { isEventOpenForRegistration } from '@/lib/event-registration';
import { publicFormUrl } from '@/lib/form-public-access';
import { referenceDocsFromSettings } from '@/lib/form-reference-docs';
import { withTimeout } from '@/lib/with-timeout';
import { formatPortalDateTime } from '@/lib/portal-date';
import DateTextInput from '@/components/DateTextInput';
import {
  FORM_PAGES_META_KEY,
  fieldsOnPage,
  firstIncompletePage,
  formPageFillPath,
  isFormFullyComplete,
  nextFormPage,
  normalizeFormPages,
  pageIndex,
  resolveFormPage,
} from '@/lib/form-pages';
import {
  extractResponderEmail,
  extractResponderName,
  pickEmailField,
  pickNameField,
} from '@/lib/form-responder-fields';

async function qrDataUrl(payload: unknown, width = 260): Promise<string> {
  const QRCode = (await import('qrcode')).default;
  return QRCode.toDataURL(JSON.stringify(payload), { width, margin: 1 });
}

interface FormField {
  id: string;
  field_type: string;
  label: string;
  description?: string;
  options?: string[];
  required: boolean;
  page_id?: string;
  showWhen?: { fieldId: string; option: string } | null;
  validation?: {
    email?: boolean;
    minLength?: number;
    maxLength?: number;
    minValue?: number;
    maxValue?: number;
    maxFileSize?: number;
    maxFiles?: number;
    allowedFileTypes?: string[];
    optionMax?: number[];
  };
}

const fieldAnim = {
  hidden: { opacity: 0, y: 20 },
  show: (i: number) => ({
    opacity: 1, y: 0,
    transition: { duration: 0.4, delay: i * 0.05, ease: 'easeOut' as const },
  }),
};

export default function FormSubmitPage() {
  const [form, setForm] = useState<any>(null);
  const [fields, setFields] = useState<FormField[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formClosed, setFormClosed] = useState(false);
  const [closedReason, setClosedReason] = useState('');
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [canViewResponses, setCanViewResponses] = useState(false);
  const [participantQrImage, setParticipantQrImage] = useState<string | null>(null);
  const [participantQrPayload, setParticipantQrPayload] = useState<any>(null);
  const [eventDetails, setEventDetails] = useState<any>(null);
  /** Roll nos already used per field id — hidden from searchable dropdown. */
  const [takenRollsByFieldId, setTakenRollsByFieldId] = useState<Record<string, string[]>>({});
  const [limitedCountsByFieldId, setLimitedCountsByFieldId] = useState<Record<string, Record<string, number>>>({});
  /** Set after successful event registration submit (venue QR uses source=onsite). */
  const [submittedWasOnSite, setSubmittedWasOnSite] = useState(false);
  const [isTestMode, setIsTestMode] = useState(false);
  const [previewOnly, setPreviewOnly] = useState(false);
  const [submittedWasTest, setSubmittedWasTest] = useState(false);
  const [currentPageId, setCurrentPageId] = useState<string | null>(null);
  const [continueRid, setContinueRid] = useState<string | null>(null);
  const [nextPageLink, setNextPageLink] = useState<{ href: string; label: string; title: string } | null>(null);
  const [feedbackRoster, setFeedbackRoster] = useState<FeedbackRosterPerson[]>([]);
  const [feedbackRosterLoading, setFeedbackRosterLoading] = useState(false);
  const [selectedParticipantId, setSelectedParticipantId] = useState('');
  const params = useParams();
  const pathname = usePathname();
  const isPublicFormRoute = pathname?.startsWith('/forms/');
  const formId = Array.isArray(params.id) ? params.id[0] : String(params.id || '');
  const supabase = createClient();

  // Fee (paise) from the linked event or form settings.fee_inr; a verified payment is kept so a retry never charges twice.
  const [feePaise, setFeePaise] = useState(0);
  const verifiedPaymentRef = useRef<VerifiedFormPayment | null>(null);

  useEffect(() => {
    if (!formId) {
      setFeePaise(0);
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.rpc('form_fee_paise', { p_form_id: formId });
      if (!cancelled) setFeePaise(Number(data) || 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [formId, form?.form_type, form?.settings?.fee_inr, form?.event_id, supabase]);

  // A Password question creates the responder's login (forms with settings.require_account). People who are
  // already signed in don't need one; the password itself is never stored in the response.
  const hidePasswordField = (f: { field_type: string }) => f.field_type === 'password' && Boolean(user);
  const [showPassword, setShowPassword] = useState(false);

  // Email verification by one-time code (forms with settings.require_email_otp).
  const needsEmailOtp = form?.settings?.require_email_otp === true && !isTestMode;
  const otpBlocked = needsEmailOtp && !user;
  const verifiedEmail: string = needsEmailOtp && user?.email ? String(user.email) : '';
  const otpEmailFieldId = needsEmailOtp ? pickEmailField(fields)?.id : undefined;
  const isLockedEmailField = (fieldId: string) => Boolean(verifiedEmail) && fieldId === otpEmailFieldId;

  useEffect(() => {
    if (!formId) {
      setLoading(false);
      setFormClosed(true);
      setClosedReason('Invalid form link.');
      return;
    }
    void fetchForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per form id
  }, [formId]);

  useEffect(() => {
    if (!formId || form?.form_type !== EVENT_FEEDBACK_FORM_TYPE) {
      setFeedbackRoster([]);
      return;
    }
    let cancelled = false;
    setFeedbackRosterLoading(true);
    void fetch(`/api/events/feedback-roster?formId=${encodeURIComponent(formId)}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'Could not load participants');
        if (!cancelled) setFeedbackRoster(Array.isArray(body.people) ? body.people : []);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedbackRoster([]);
          toast.error(err instanceof Error ? err.message : 'Could not load participants');
        }
      })
      .finally(() => {
        if (!cancelled) setFeedbackRosterLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [formId, form?.form_type]);

  async function refreshTakenRolls(formFields: FormField[], asTest = isTestMode) {
    const rollFields = formFields.filter((f) => f.field_type === 'roll_no' && f.label?.trim());
    if (rollFields.length === 0) {
      setTakenRollsByFieldId({});
      return;
    }
    const next: Record<string, string[]> = {};
    await Promise.all(
      rollFields.map(async (f) => {
        const result = await withTimeout(
          Promise.resolve(
            supabase.rpc('form_taken_roll_numbers', {
              p_form_id: formId,
              p_field_label: f.label.trim(),
              p_is_test: asTest,
            }),
          ),
          3500,
        );
        if (!result || result.error) {
          if (result?.error) console.error('form_taken_roll_numbers', result.error);
          next[f.id] = [];
          return;
        }
        next[f.id] = Array.isArray(result.data) ? result.data.map(String) : [];
      }),
    );
    setTakenRollsByFieldId(next);
  }

  async function refreshLimitedChoiceCounts(formFields: FormField[], asTest = isTestMode) {
    const limitedFields = formFields.filter((f) => isLimitedChoiceField(f.field_type) && f.label?.trim());
    if (limitedFields.length === 0) {
      setLimitedCountsByFieldId({});
      return;
    }
    const next: Record<string, Record<string, number>> = {};
    await Promise.all(
      limitedFields.map(async (f) => {
        const result = await withTimeout(
          Promise.resolve(
            supabase.rpc('form_limited_choice_counts', {
              p_form_id: formId,
              p_field_label: f.label.trim(),
              p_is_test: asTest,
            }),
          ),
          3500,
        );
        if (!result || result.error) {
          if (result?.error) console.error('form_limited_choice_counts', result.error);
          next[f.id] = {};
          return;
        }
        const raw = result.data && typeof result.data === 'object' ? result.data as Record<string, unknown> : {};
        const counts: Record<string, number> = {};
        for (const [k, v] of Object.entries(raw)) {
          const n = Number(v);
          counts[k] = Number.isFinite(n) ? n : 0;
        }
        next[f.id] = counts;
      }),
    );
    setLimitedCountsByFieldId(next);
  }

  function refreshChoiceAvailability(formFields: FormField[], asTest = isTestMode) {
    if (formFields.some((f) => f.field_type === 'roll_no')) {
      void refreshTakenRolls(formFields, asTest);
    }
    if (formFields.some((f) => isLimitedChoiceField(f.field_type))) {
      void refreshLimitedChoiceCounts(formFields, asTest);
    }
  }

  async function fetchForm() {
    setSubmittedWasOnSite(false);
    setLoading(true);

    try {
      // Critical path ONLY: form definition (never wait on Auth)
      const formResult = await withTimeout(
        Promise.resolve(
          supabase
            .from('forms')
            .select('id, title, description, fields, settings, is_active, form_type, event_id, created_by')
            .eq('id', formId)
            .single(),
        ),
        8000,
      );

      if (!formResult || formResult.error || !formResult.data) {
        console.error('fetchForm', formResult?.error);
        toast.error(
          formResult?.error?.code === 'PGRST116'
            ? 'Form not found'
            : formResult?.error?.message || 'Form not found or timed out',
        );
        setForm(null);
        setFormClosed(true);
        setClosedReason('Form not found. Check the link, or apply migration 124 if this is a draft.');
        setLoading(false);
        return;
      }

      const formData = formResult.data;
      const settings = formData.settings || {};
      const formFields = (formData.fields || []) as FormField[];
      const formPages = normalizeFormPages(settings, formFields);
      const query = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
      const requestedPage = query.get('page');
      const requestedRid = query.get('rid');
      let openingPage = resolveFormPage(formPages, requestedPage);
      if (pageIndex(formPages, openingPage.id) > 0 && !requestedRid) {
        openingPage = formPages[0];
      }
      setCurrentPageId(openingPage.id);
      setContinueRid(requestedRid);
      const collecting = isFormCollecting(formData);
      const testMode = isFormTestMode(formData);

      let closed = false;
      let closedReasonLocal = '';
      if (!collecting && !testMode) {
        closed = true;
        closedReasonLocal = 'This form is not accepting responses. Turn on Test mode or Start Collecting.';
      } else if (collecting && isFormPastDeadline(settings)) {
        closed = true;
        closedReasonLocal = 'This form has passed its deadline.';
      } else if (collecting && isFormBeforeStart(settings)) {
        const start = parseFormScheduleLocal(settings.start_date, false);
        closed = true;
        closedReasonLocal = `This form opens on ${start ? start.toLocaleString() : 'the scheduled date'}.`;
      }

      setForm(formData);
      setFields(formFields);
      setIsTestMode(testMode);
      setPreviewOnly(false);
      setFormClosed(closed);
      setClosedReason(closedReasonLocal);
      setLoading(false); // Paint immediately — enrich below

      // Soft session (cookie-local on public; budgeted getUser on dashboard)
      const authUser = await withTimeout(
        isPublicFormRoute
          ? supabase.auth.getSession().then(({ data }) => data.session?.user ?? null)
          : supabase.auth.getUser().then(({ data }) => data.user ?? null),
        2500,
      );
      setUser(authUser);

      if (!authUser) {
        if (!closed && (settings.require_login ?? settings.requireLogin ?? false)) {
          setFormClosed(true);
          setClosedReason('You must be logged in to fill this form.');
        } else if (!closed && (settings.access_type ?? settings.accessType ?? 'public') === 'internal') {
          setFormClosed(true);
          setClosedReason('This form is only available to portal members.');
        }
        setCanViewResponses(false);
        if (!closed) refreshChoiceAvailability(formFields, testMode);
        return;
      }

      const profResult = await withTimeout(
        Promise.resolve(
          supabase
            .from('profiles')
            .select('name, email, is_admin, is_faculty')
            .eq('id', authUser.id)
            .maybeSingle(),
        ),
        2500,
      );
      const profileForPrefill = profResult?.data ?? null;
      setProfile(profileForPrefill);
      setCanViewResponses(canViewFormResponses(formData, authUser.id, profileForPrefill));

      const isCreator = formData.created_by === authUser.id;

      if (!closed && collecting && !(settings.allow_multiple ?? settings.allowMultiple)) {
        const existingResult = await withTimeout(
          Promise.resolve(
            supabase
              .from('form_responses')
              .select('id, responses')
              .eq('form_id', formId)
              .eq('user_id', authUser.id)
              .eq('is_test', false)
              .limit(1),
          ),
          2500,
        );
        const existing = existingResult?.data?.[0] as { id?: string; responses?: unknown } | undefined;
        if (existing?.id) {
          if (formPages.length > 1 && !isFormFullyComplete(formPages, existing.responses)) {
            if (!requestedRid) {
              setContinueRid(existing.id);
              const nxt = firstIncompletePage(formPages, existing.responses);
              if (nxt) setCurrentPageId(nxt.id);
            }
          } else if (isCreator) {
            setPreviewOnly(true);
          } else {
            setFormClosed(true);
            setClosedReason('You have already submitted a response.');
            closed = true;
          }
        }
      }

      if (profileForPrefill && formFields.length > 0 && formData.form_type !== EVENT_FEEDBACK_FORM_TYPE) {
        const nameField = pickNameField(formFields);
        const emailField = pickEmailField(formFields);
        const prefill: Record<string, string> = {};
        if (nameField) prefill[nameField.id] = profileForPrefill?.name || '';
        if (emailField) prefill[emailField.id] = profileForPrefill?.email || '';
        if (Object.keys(prefill).length > 0) {
          setAnswers((prev) => ({ ...prev, ...prefill }));
        }
      }

      // Forms that verify the email with a one-time code: the verified address fills the email field.
      if (settings.require_email_otp === true && authUser.email) {
        const otpEmailField = pickEmailField(formFields);
        if (otpEmailField) setAnswers((prev) => ({ ...prev, [otpEmailField.id]: authUser.email }));
      }

      if (!closed && formData.form_type === 'event_registration' && formData.event_id) {
        const evResult = await withTimeout(
          Promise.resolve(
            supabase
              .from('events')
              .select('id, title, event_date, date, location, poster_url, poster_status, status')
              .eq('id', formData.event_id)
              .maybeSingle(),
          ),
          3000,
        );
        const ev = evResult?.data;
        if (collecting) {
          if (!ev) {
            setFormClosed(true);
            setClosedReason('This registration form is not linked to a valid event.');
          } else if (!isEventOpenForRegistration(ev.status)) {
            setFormClosed(true);
            setClosedReason(
              'Registration is not open for this event. It may be completed, cancelled, or not yet published for sign-ups.',
            );
          } else {
            const posterApproved =
              ev.poster_status === 'approved' ||
              (ev.poster_url && (ev.poster_status == null || ev.poster_status === ''));
            let posterUrl: string | null = null;
            if (posterApproved && ev.poster_url) {
              posterUrl = ev.poster_url;
              if (posterUrl && !posterUrl.startsWith('http')) {
                posterUrl = supabase.storage.from('event-documents').getPublicUrl(posterUrl).data.publicUrl;
              }
            }
            setEventDetails({ ...ev, poster_url: posterUrl });
          }
        } else if (ev) {
          let posterUrl: string | null = ev.poster_url || null;
          if (posterUrl && !posterUrl.startsWith('http')) {
            posterUrl = supabase.storage.from('event-documents').getPublicUrl(posterUrl).data.publicUrl;
          }
          setEventDetails({ ...ev, poster_url: posterUrl });
        } else {
          setEventDetails(null);
        }
      } else {
        setEventDetails(null);
      }

      if (!closed) refreshChoiceAvailability(formFields, testMode);
    } catch (err) {
      console.error('fetchForm fatal', err);
      toast.error('Could not load form');
      setFormClosed(true);
      setClosedReason('Could not load this form. Please try again.');
      setLoading(false);
    }
  }

  function updateAnswer(fieldId: string, value: any) {
    setAnswers(prev => {
      const next = { ...prev, [fieldId]: value };
      for (const f of fields) {
        if (!isFieldAsked(f, fields, next)) delete next[f.id];
      }
      return next;
    });
    setErrors(prev => { const n = { ...prev }; delete n[fieldId]; return n; });
  }

  function selectFeedbackParticipant(person: FeedbackRosterPerson) {
    setSelectedParticipantId(person.id);
    const nameField = fields.find((f) => isFeedbackNameField(f, form?.form_type));
    const rollField = fields.find((f) => isFeedbackRollField(f, form?.form_type));
    setAnswers((prev) => ({
      ...prev,
      ...(nameField ? { [nameField.id]: person.name } : {}),
      ...(rollField ? { [rollField.id]: person.roll } : {}),
    }));
    setErrors((prev) => {
      const next = { ...prev };
      if (nameField) delete next[nameField.id];
      if (rollField) delete next[rollField.id];
      return next;
    });
  }

  function toggleCheckbox(fieldId: string, option: string, exactTwo = false) {
    setAnswers(prev => {
      const current: string[] = prev[fieldId] || [];
      let selected: string[];
      if (current.includes(option)) {
        selected = current.filter((o: string) => o !== option);
      } else if (exactTwo && current.length >= 2) {
        toast.error(EXACT_TWO_HINT);
        return prev;
      } else {
        selected = [...current, option];
      }
      const next = { ...prev, [fieldId]: selected };
      for (const f of fields) {
        if (!isFieldAsked(f, fields, next)) delete next[f.id];
      }
      return next;
    });
    setErrors(prev => { const n = { ...prev }; delete n[fieldId]; return n; });
  }

  function validate(): boolean {
    const newErrors: Record<string, string> = {};
    const pages = normalizeFormPages(form?.settings, fields);
    const pageFields = fieldsOnPage(fields, resolveFormPage(pages, currentPageId), pages)
      .filter((field) => isFieldAsked(field, fields, answers))
      .filter((field) => !hidePasswordField(field));
    for (const field of pageFields) {
      const val = answers[field.id];
      if (field.field_type === 'password') {
        if (!val || String(val).length < 8) newErrors[field.id] = 'Choose a password of at least 8 characters';
        continue;
      }
      if (field.field_type === 'checkbox_exact_2') {
        const selected = Array.isArray(val) ? val : [];
        if (selected.length !== 2) {
          newErrors[field.id] = EXACT_TWO_HINT;
        }
        continue;
      }
      if (isFeedbackNameField(field, form?.form_type) && !selectedParticipantId) {
        newErrors[field.id] = 'Select your name from the participant list';
        continue;
      }
      if (field.required && (!val || (Array.isArray(val) && val.length === 0))) { newErrors[field.id] = 'This field is required'; continue; }
      if (val && field.validation) {
        const v = field.validation;
        if (v.minLength && typeof val === 'string' && val.length < v.minLength) newErrors[field.id] = `Minimum ${v.minLength} characters`;
        if (v.maxLength && typeof val === 'string' && val.length > v.maxLength) newErrors[field.id] = `Maximum ${v.maxLength} characters`;
        if (v.email && typeof val === 'string' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) newErrors[field.id] = 'Enter a valid email';
        if (field.field_type === 'mobile' && typeof val === 'string' && !/^[\d\s+\-()]{7,15}$/.test(val.trim())) {
          newErrors[field.id] = 'Enter a valid mobile number';
        }
      }
      if (field.field_type === 'file' && val instanceof File && !fileMatchesAllowedFormat(val.name, field.validation)) {
        newErrors[field.id] = `Upload a ${fileFormatLabel(field.validation)} file`;
      }
      if (field.field_type === 'roll_no' && val != null && String(val).trim() !== '') {
        if (!isValidRollNo(val, rollCountFromValidation(field.validation), excludedRollsFromValidation(field.validation))) {
          newErrors[field.id] = `Select an available roll number between 1 and ${rollCountFromValidation(field.validation)}`;
        }
      }
      if (isLimitedChoiceField(field.field_type) && val != null && String(val).trim() !== '') {
        const choice = String(val);
        const maxes = optionMaxFromValidation(field.options, field.validation);
        const idx = (field.options || []).findIndex((o) => o === choice);
        const taken = limitedCountsByFieldId[field.id]?.[choice] || 0;
        if (idx < 0) {
          newErrors[field.id] = 'Choose a valid option';
        } else if (isLimitedChoiceFull(taken, maxes[idx])) {
          newErrors[field.id] = `"${choice}" is full. Choose another option.`;
        }
      }
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  async function handleSubmit() {
    if (previewOnly) {
      toast('Preview only — you already submitted a live response.');
      return;
    }
    if (!validate()) { toast.error('Please fix the errors'); return; }
    setSubmitting(true);
    const collecting = isFormCollecting(form);
    const submittingAsTest = isFormTestMode(form) && !collecting;

    if (!submittingAsTest && form?.form_type === 'event_registration' && form?.event_id) {
      const { data: evCheck } = await supabase.from('events').select('status').eq('id', form.event_id).maybeSingle();
      if (!evCheck || !isEventOpenForRegistration(evCheck.status)) {
        toast.error('Registration is closed for this event.');
        setSubmitting(false);
        return;
      }
    }

    const pages = normalizeFormPages(form?.settings, fields);
    const currentPage = resolveFormPage(pages, currentPageId);
    const pageFields = fieldsOnPage(fields, currentPage, pages)
      .filter((field) => isFieldAsked(field, fields, answers));
    const responses: Record<string, any> = { [FORM_PAGES_META_KEY]: [currentPage.id] };
    let accountPassword = '';
    for (const field of pageFields) {
      const val = answers[field.id];
      if (field.field_type === 'password') {
        // Never store the password with the response; it only becomes the login below.
        accountPassword = typeof val === 'string' ? val : '';
        continue;
      }
      if (field.field_type === 'file' && val instanceof File) {
        if (!fileMatchesAllowedFormat(val.name, field.validation)) {
          toast.error(`"${field.label}" must be ${fileFormatLabel(field.validation)}`);
          setSubmitting(false);
          return;
        }
        const ext = val.name.split('.').pop();
        const path = `form-uploads/${params.id}/${user?.id || 'anon'}/${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage.from('documents').upload(path, val);
        if (upErr) { toast.error(`Upload failed for "${field.label}"`); setSubmitting(false); return; }
        responses[field.label] = path;
      } else { responses[field.label] = val ?? null; }
    }
    if (form?.form_type === EVENT_FEEDBACK_FORM_TYPE && selectedParticipantId) {
      const picked = feedbackRoster.find((p) => p.id === selectedParticipantId);
      if (picked?.submitted) {
        toast.error('This participant already submitted feedback.');
        setSubmitting(false);
        return;
      }
      responses[FEEDBACK_PARTICIPANT_META_KEY] = selectedParticipantId;
    }

    const emailVal = extractResponderEmail(responses, fields, profile, user);
    const nameVal = extractResponderName(responses, fields, profile);
    const srcParam =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('source') : null;
    const registrationSource =
      srcParam === 'onsite' || srcParam === 'on_site' || srcParam === 'qr' ? 'on_site' : 'advance';

    // Forms with a Password question: create (or sign in to) the responder's login before paying/submitting.
    if (!submittingAsTest && accountPassword && !user) {
      const accountEmail = emailVal ? String(emailVal).trim().toLowerCase() : '';
      if (!accountEmail) {
        toast.error('Enter your email so we can create your login.');
        setSubmitting(false);
        return;
      }
      try {
        let signIn = await supabase.auth.signInWithPassword({ email: accountEmail, password: accountPassword });
        if (signIn.error) {
          const res = await fetch('/api/forms/account', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ formId, email: accountEmail, password: accountPassword }),
          });
          const out = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(out?.error || 'Could not create your login');
          signIn = await supabase.auth.signInWithPassword({ email: accountEmail, password: accountPassword });
          if (signIn.error) throw signIn.error;
        }
        if (signIn.data?.user) setUser(signIn.data.user);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not create your login');
        setSubmitting(false);
        return;
      }
    }

    const nxt = nextFormPage(pages, currentPage.id);
    const markContinue = (responseId?: string) => {
      if (nxt && responseId) {
        setNextPageLink({
          href: formPageFillPath(String(formId), nxt.id, responseId),
          label: currentPage.continueLabel || 'Continue to next page',
          title: nxt.title,
        });
      } else {
        setNextPageLink(null);
      }
    };

    const onSubmitConflict = async (message: string) => {
      toast.error(message);
      await Promise.all([
        fields.some((f) => f.field_type === 'roll_no')
          ? refreshTakenRolls(fields, submittingAsTest)
          : Promise.resolve(),
        fields.some((f) => isLimitedChoiceField(f.field_type))
          ? refreshLimitedChoiceCounts(fields, submittingAsTest)
          : Promise.resolve(),
      ]);
      setSubmitting(false);
    };

    const collectPaymentIfNeeded = async (): Promise<boolean> => {
      if (submittingAsTest || feePaise <= 0 || continueRid) return true;
      let payment = verifiedPaymentRef.current;
      if (!payment) {
        try {
          payment = await payForForm({
            formId,
            title: String(form?.title || eventDetails?.title || 'Form payment'),
            description:
              form?.form_type === 'event_registration'
                ? `Registration fee · ${eventDetails?.title || form?.title || ''}`.trim()
                : `Payment · ${form?.title || 'Form'}`.trim(),
            prefill: {
              name: nameVal ? String(nameVal) : undefined,
              email: emailVal ? String(emailVal) : undefined,
            },
            onPaymentFailed: (message) => toast.error(message),
          });
          verifiedPaymentRef.current = payment;
        } catch (err) {
          toast.error(
            err instanceof CheckoutCancelledError
              ? 'Payment cancelled. Your submission has not been saved.'
              : err instanceof Error && /could not be verified/i.test(err.message)
                ? 'The payment reached Razorpay, but the portal could not attach it. Refresh and submit once more. Do not pay a second time.'
              : err instanceof Error
                ? err.message
                : 'Payment could not be completed',
          );
          return false;
        }
      }
      responses[FORM_PAYMENT_META_KEY] = { id: payment.paymentRecordId, payment_id: payment.paymentId };
      return true;
    };

    /** Live event registration only — tests go through public/test RPC (no participants). */
    if (!submittingAsTest && form?.form_type === 'event_registration' && form?.event_id && !continueRid) {
      if (!(await collectPaymentIfNeeded())) {
        setSubmitting(false);
        return;
      }
      const rpcPack = await withTimeout(
        Promise.resolve(
          supabase.rpc('submit_event_registration_response', {
            p_form_id: formId,
            p_responses: responses,
            p_participant_name: String(nameVal || 'Participant'),
            p_participant_email: emailVal ? String(emailVal) : '',
            p_registration_source: registrationSource,
          }),
        ),
        20000,
      );
      if (!rpcPack) {
        toast.error('Registration timed out. Please try again.');
        setSubmitting(false);
        return;
      }
      const { data: rpcData, error: rpcError } = rpcPack;
      if (rpcError) {
        console.error('submit_event_registration_response', rpcError);
        await onSubmitConflict(rpcError.message || 'Failed to submit registration');
        return;
      }
      const row = rpcData as { response_id?: string; participant_id?: string } | null;
      if (!row?.response_id || !row?.participant_id) {
        toast.error('Registration failed. Apply Supabase migrations 083 and 084 (event registration + on-site source) if you have not already.');
        setSubmitting(false);
        return;
      }
      const payload = {
        participant_id: row.participant_id,
        event_id: form.event_id,
        response_id: row.response_id,
        form_id: formId,
        participant_name: nameVal,
        participant_email: emailVal,
        submitted_at: new Date().toISOString(),
      };
      const showPersonalQr = !nxt && shouldShowPersonalQrAfterSubmit(form?.settings, form?.form_type);
      if (showPersonalQr) {
        setParticipantQrPayload(payload);
        try {
          setParticipantQrImage(await withTimeout(qrDataUrl(payload, 280), 8000));
        } catch {
          setParticipantQrImage(null);
        }
      } else {
        setParticipantQrPayload(null);
        setParticipantQrImage(null);
      }
      setSubmittedWasOnSite(registrationSource === 'on_site');
      setSubmittedWasTest(false);
      markContinue(row.response_id);
      setSubmitted(true);
      setSubmitting(false);
      return;
    }

    // All normal (and test) submits go through the public RPC — reliable under concurrent load
    if (!(await collectPaymentIfNeeded())) {
      setSubmitting(false);
      return;
    }
    const rpcPack = await withTimeout(
      Promise.resolve(
        supabase.rpc('submit_public_form_page_response', {
          p_form_id: formId,
          p_responses: responses,
          p_continue_response_id: continueRid || null,
        }),
      ),
      20000,
    );
    if (!rpcPack) {
      toast.error('Submit timed out. Please try again.');
      setSubmitting(false);
      return;
    }
    const { data: rpcData, error: rpcError } = rpcPack;
    if (rpcError) {
      await onSubmitConflict(rpcError.message || 'Failed to submit');
      return;
    }
    const row = rpcData as { response_id?: string; is_test?: boolean } | null;
    setSubmittedWasOnSite(false);
    setSubmittedWasTest(!!row?.is_test || submittingAsTest);
    markContinue(row?.response_id);
    if (!nxt && !submittingAsTest && shouldShowPersonalQrAfterSubmit(form?.settings, form?.form_type) && row?.response_id) {
      const participantId = crypto.randomUUID();
      const payload = {
        participant_id: participantId,
        event_id: form?.event_id || null,
        response_id: row.response_id,
        form_id: formId,
        participant_name: nameVal,
        participant_email: emailVal || '',
        submitted_at: new Date().toISOString(),
      };
      setParticipantQrPayload(payload);
      try {
        setParticipantQrImage(await withTimeout(qrDataUrl(payload, 260), 8000));
      } catch {
        setParticipantQrImage(null);
      }
    } else {
      setParticipantQrPayload(null);
      setParticipantQrImage(null);
    }
    setSubmitted(true);
    setSubmitting(false);
  }

  function downloadQr() {
    if (!participantQrImage) return;
    const a = document.createElement('a');
    a.href = participantQrImage;
    a.download = `participant-qr-${(participantQrPayload?.participant_email || 'email').toString().replace(/[^a-z0-9]/gi, '_')}.png`;
    a.click();
  }

  function copyLink() {
    const href = publicFormUrl(typeof window !== 'undefined' ? window.location.origin : '', String(params.id));
    navigator.clipboard.writeText(href);
    setCopied(true);
    toast.success('Form link copied');
    setTimeout(() => setCopied(false), 2000);
  }

  const backHref = user ? '/dashboard/forms' : isPublicFormRoute ? '/' : '/dashboard/forms';
  const formPages = normalizeFormPages(form?.settings, fields);
  const referenceDocs = referenceDocsFromSettings(form?.settings);
  const currentPage = resolveFormPage(formPages, currentPageId);
  const visibleFields = fieldsOnPage(fields, currentPage, formPages)
    .filter((field) => isFieldAsked(field, fields, answers))
    .filter((field) => !hidePasswordField(field));

  if (loading) return <PortalLoadingScreen message="Loading forms…" variant="resources" />;

  if (submitted) {
    return (
      <div className="min-h-screen bg-mesh flex items-center justify-center px-4 relative overflow-hidden">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-gradient-to-br from-emerald-400/10 to-green-400/10 rounded-full blur-3xl" />
        <motion.div
          initial={{ opacity: 0, scale: 0.8, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.25, 0.46, 0.45, 0.94] }}
          className="premium-panel rounded-3xl p-12 text-center max-w-md w-full shadow-2xl relative z-10"
        >
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.3, type: 'spring', stiffness: 200 }}
            className="w-20 h-20 rounded-full bg-gradient-to-br from-emerald-400 to-green-500 mx-auto mb-6 flex items-center justify-center shadow-lg shadow-emerald-500/30"
          >
            <Check className="w-10 h-10 text-white" />
          </motion.div>
          <h2 className="text-2xl font-extrabold text-gray-800 mb-2">
            {nextPageLink ? 'This page is submitted' : 'Response Submitted'}
          </h2>
          <p className="text-gray-400 mb-4">
            {submittedWasTest
              ? 'Test response saved. It will disappear when the form starts collecting real responses — you can still submit a normal response then.'
              : nextPageLink
                ? `Click the link below to fill ${nextPageLink.title}.`
                : 'Thank you for filling out this form.'}
          </p>
          {nextPageLink && (
            <a
              href={nextPageLink.href}
              className="mb-6 inline-flex items-center justify-center gap-2 w-full btn-gradient-blue px-6 py-3 rounded-2xl font-semibold"
            >
              {nextPageLink.label}
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
          {submittedWasTest && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 text-left max-w-md mx-auto">
              <p className="font-semibold">TEST submission</p>
              <p className="text-amber-800/90 mt-1">Not counted as a live response. Starting collection clears all test answers.</p>
            </div>
          )}
          {submittedWasOnSite && form?.form_type === 'event_registration' && (
            <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 text-left max-w-md mx-auto">
              <p className="font-semibold">On-spot registration complete</p>
              <p className="text-emerald-800/90 mt-1">
                You are on the participant list as <strong>on-site registration</strong> and marked <strong>present</strong> for this event.
              </p>
            </div>
          )}
          {participantQrImage && (
            <div className="mb-8 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-5">
              <p className="text-sm font-semibold text-emerald-900 mb-1">
                {form?.form_type === 'event_registration' ? 'Your check-in QR' : 'Your submission QR'}
              </p>
              <p className="text-xs text-emerald-800/90 mb-3">
                {form?.form_type === 'event_registration'
                  ? 'Show this at the event — organizers will scan it on the attendance page to mark you present.'
                  : 'Save this QR if the form organizer asked you to keep a confirmation code.'}
              </p>
              <img src={participantQrImage} alt="Submission QR" className="w-52 h-52 mx-auto rounded-xl border border-white bg-white p-2 shadow-sm" />
              <button type="button" onClick={downloadQr} className="mt-3 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white text-emerald-700 border border-emerald-200 hover:bg-emerald-50 transition">
                Download QR
              </button>
              <p className="text-[11px] text-emerald-800/80 mt-2">Save a screenshot or download — you may need it later.</p>
            </div>
          )}
          <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.97 }}>
            <Link
              href={backHref}
              className="btn-gradient-purple px-6 py-2.5 rounded-2xl text-sm font-semibold shadow-lg shadow-purple-500/20"
            >
              {user ? 'Back to Forms' : 'Home'}
            </Link>
          </motion.div>
        </motion.div>
      </div>
    );
  }

  if (formClosed) {
    return (
      <div className="min-h-screen bg-mesh flex items-center justify-center px-4 relative overflow-hidden">
        <div className="absolute top-1/3 right-1/4 w-80 h-80 bg-gradient-to-br from-amber-400/10 to-orange-400/10 rounded-full blur-3xl" />
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5 }}
          className="premium-panel rounded-3xl p-12 text-center max-w-md w-full shadow-2xl relative z-10"
        >
          <motion.div animate={{ y: [0, -6, 0] }} transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}>
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 mx-auto mb-6 flex items-center justify-center shadow-lg shadow-amber-500/30">
              <Lock className="w-10 h-10 text-white" />
            </div>
          </motion.div>
          <h2 className="text-2xl font-extrabold text-gray-800 mb-2">{form?.title || 'Form Closed'}</h2>
          <p className="text-gray-400 mb-8">{closedReason}</p>
          <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.97 }}>
            <Link
              href={backHref}
              className="btn-gradient-blue px-6 py-2.5 rounded-2xl text-sm font-semibold shadow-lg shadow-blue-500/20"
            >
              {user ? 'Back to Forms' : 'Home'}
            </Link>
          </motion.div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-mesh py-8 px-4 relative overflow-hidden">
      {/* Decorative orbs */}
      <div className="absolute top-10 right-20 w-80 h-80 bg-gradient-to-br from-indigo-400/8 to-purple-400/8 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-20 left-10 w-64 h-64 bg-gradient-to-br from-pink-400/8 to-violet-400/8 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-2xl mx-auto relative z-10">
        {/* Header Card */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="premium-panel rounded-t-3xl overflow-hidden mb-1 shadow-xl"
        >
          <div className="h-1.5 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500" />
          {(form?.banner_url || form?.settings?.banner_url) && <img src={form.banner_url || form.settings.banner_url} alt="" className="w-full aspect-[1600/480] object-cover" />}
          <div className="p-8">
            <div className="flex items-center justify-between mb-5">
              <Link href={backHref} className="text-indigo-400 hover:text-indigo-600 transition-colors">
                <ArrowLeft className="w-5 h-5" />
              </Link>
              <div className="flex gap-3">
                {canViewResponses && (
                  <Link href={`/dashboard/forms/${params.id}/responses`} className="text-xs font-semibold px-3 py-1.5 rounded-xl border border-indigo-200 text-indigo-500 hover:bg-indigo-50 transition-all">
                    View Responses
                  </Link>
                )}
                <motion.button whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={copyLink} className="text-indigo-400 hover:text-indigo-600 transition-colors">
                  {copied ? <Check className="w-5 h-5 text-emerald-500" /> : <Share2 className="w-5 h-5" />}
                </motion.button>
              </div>
            </div>
            <h1 className="text-3xl font-extrabold text-gradient tracking-tight mb-2">{form?.title}</h1>
            {form?.description?.trim() && <p className="text-gray-400 whitespace-pre-wrap">{form.description}</p>}
            {referenceDocs.length > 0 && (
              <div className="mt-4 space-y-2">
                {referenceDocs.map((doc) => (
                  <a
                    key={doc.url}
                    href={doc.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-indigo-800 hover:bg-indigo-100 transition"
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold uppercase tracking-wide text-indigo-500">Reference</span>
                      <span className="block truncate font-semibold">{doc.name || 'Open document'}</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold">
                      Open <ExternalLink className="w-4 h-4" />
                    </span>
                  </a>
                ))}
              </div>
            )}
            {formPages.length > 1 && (
              <div className="mt-3">
                <p className="text-sm text-indigo-600 font-semibold">
                  {currentPage.title} · page {pageIndex(formPages, currentPage.id) + 1} of {formPages.length}
                </p>
                {currentPage.description && (
                  <p className="text-sm text-gray-500 mt-1 whitespace-pre-wrap">{currentPage.description}</p>
                )}
              </div>
            )}
            {isTestMode && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <p className="font-semibold">Test mode</p>
                <p className="text-amber-800/90 mt-0.5">
                  Answers are marked as TEST and will be cleared when Start Collecting is turned on. Live duplicate rules do not apply here.
                </p>
              </div>
            )}
            {previewOnly && (
              <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
                <p className="font-semibold">Preview (you already submitted)</p>
                <p className="text-indigo-800/90 mt-0.5">As the form creator you can review the form. Submit is disabled for another live response.</p>
              </div>
            )}
            {form?.form_type === 'event_registration' && eventDetails && (
              <div className="mt-5 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4">
                <p className="text-xs font-semibold text-indigo-600 mb-2">Event Registration</p>
                <div className="flex gap-4 items-start">
                  {eventDetails.poster_url && (
                    <img src={eventDetails.poster_url} alt={eventDetails.title} className="w-20 h-24 object-cover rounded-lg border border-indigo-100" />
                  )}
                  <div className="text-sm text-indigo-900">
                    <p className="font-bold">{eventDetails.title}</p>
                    <p>
                      {eventDetails.event_date || eventDetails.date
                        ? formatPortalDateTime(eventDetails.event_date || eventDetails.date)
                        : 'Date TBA'}
                    </p>
                    <p>{eventDetails.location || 'Venue TBA'}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </motion.div>

        {/* Fields */}
        {otpBlocked ? (
          <EmailOtpGate
            onVerified={async (verified) => {
              setUser(verified);
              const emailField = pickEmailField(fields);
              if (emailField && verified.email) {
                setAnswers((prev) => ({ ...prev, [emailField.id]: verified.email }));
              }
              const { data: prior } = await supabase
                .from('form_responses')
                .select('id')
                .eq('form_id', formId)
                .eq('user_id', verified.id)
                .eq('is_test', false)
                .limit(1);
              if (prior && prior.length > 0) {
                setFormClosed(true);
                setClosedReason('This email has already registered. Log in on the Kick Off website to open your team dashboard.');
              }
            }}
          />
        ) : visibleFields.length === 0 ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="premium-panel rounded-3xl p-12 text-center">
            <p className="text-gray-400">
              {formPages.length > 1 ? 'This page has no questions yet.' : 'This form has no questions yet.'}
            </p>
          </motion.div>
        ) : (
          <div className="space-y-1">
            {verifiedEmail && (
              <div className="mb-3 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                <Check className="h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">
                  Email verified: <span className="font-semibold">{verifiedEmail}</span>
                </span>
                {!profile && (
                  <button
                    type="button"
                    onClick={async () => {
                      await supabase.auth.signOut();
                      setUser(null);
                      setAnswers({});
                    }}
                    className="shrink-0 font-semibold text-emerald-700 underline-offset-2 hover:underline"
                  >
                    Use a different email
                  </button>
                )}
              </div>
            )}
            {visibleFields.map((field, i) => (
              <motion.div
                key={field.id}
                custom={i}
                variants={fieldAnim}
                initial="hidden"
                animate="show"
                className={`premium-panel p-6 transition-all duration-300 hover:shadow-lg overflow-visible ${
                  isFeedbackNameField(field, form?.form_type) ? 'relative z-30' : 'relative z-0'
                } ${errors[field.id] ? 'ring-2 ring-red-400/60' : ''}`}
              >
                <label className="block text-base font-semibold text-gray-800 mb-1 whitespace-pre-wrap">
                  {field.showWhen?.option && (
                    <span className="mr-2 inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-600 align-middle">
                      If {field.showWhen.option}
                    </span>
                  )}
                  {field.label || 'Untitled Question'}
                  {field.required && <span className="text-red-400 ml-1">*</span>}
                </label>
                {field.description && <p className="text-sm text-gray-400 mb-3 whitespace-pre-wrap">{field.description}</p>}

                {isFeedbackNameField(field, form?.form_type) && (
                  <SearchableParticipantSelect
                    people={feedbackRoster}
                    value={selectedParticipantId}
                    onSelect={selectFeedbackParticipant}
                    error={errors[field.id]}
                    loading={feedbackRosterLoading}
                  />
                )}
                {isFeedbackRollField(field, form?.form_type) && (
                  <input
                    type="text"
                    readOnly
                    value={answers[field.id] || ''}
                    placeholder="Select your name first"
                    className="w-full border-b-2 border-gray-200 outline-none py-2 text-gray-800 bg-transparent placeholder-gray-300"
                  />
                )}
                {field.field_type === 'text' && !isFeedbackNameField(field, form?.form_type) && !isFeedbackRollField(field, form?.form_type) && (
                  <input type="text" value={answers[field.id] || ''} onChange={e => updateAnswer(field.id, e.target.value)} placeholder="Your answer" maxLength={field.validation?.maxLength}
                    readOnly={isLockedEmailField(field.id)}
                    className={`w-full border-b-2 border-gray-200 focus:border-indigo-500 outline-none py-2 text-gray-800 bg-transparent transition-colors placeholder-gray-300 ${isLockedEmailField(field.id) ? 'cursor-not-allowed text-gray-500' : ''}`} />
                )}
                {field.field_type === 'password' && (
                  <div className="flex items-center gap-2 border-b-2 border-gray-200 focus-within:border-indigo-500 transition-colors">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={answers[field.id] || ''}
                      onChange={e => updateAnswer(field.id, e.target.value)}
                      placeholder="At least 8 characters"
                      className="flex-1 outline-none py-2 text-gray-800 bg-transparent placeholder-gray-300"
                    />
                    <button type="button" onClick={() => setShowPassword((v) => !v)} className="text-xs font-semibold text-indigo-600 px-1">
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                )}
                {field.field_type === 'textarea' && (
                  <textarea value={answers[field.id] || ''} onChange={e => updateAnswer(field.id, e.target.value)} placeholder="Your answer" rows={4} maxLength={field.validation?.maxLength}
                    className="w-full border-2 border-gray-200 focus:border-indigo-500 outline-none p-3 rounded-xl text-gray-800 bg-white/40 resize-none transition-colors placeholder-gray-300" />
                )}
                {field.field_type === 'email' && (
                  <input type="email" value={answers[field.id] || ''} onChange={e => updateAnswer(field.id, e.target.value)} placeholder="email@example.com"
                    readOnly={isLockedEmailField(field.id)}
                    className={`w-full border-b-2 border-gray-200 focus:border-indigo-500 outline-none py-2 text-gray-800 bg-transparent transition-colors placeholder-gray-300 ${isLockedEmailField(field.id) ? 'cursor-not-allowed text-gray-500' : ''}`} />
                )}
                {field.field_type === 'number' && (
                  <input type="number" value={answers[field.id] || ''} onChange={e => updateAnswer(field.id, e.target.value ? Number(e.target.value) : '')} placeholder="0"
                    min={field.validation?.minValue} max={field.validation?.maxValue}
                    className="w-full border-b-2 border-gray-200 focus:border-indigo-500 outline-none py-2 text-gray-800 bg-transparent transition-colors placeholder-gray-300" />
                )}
                {field.field_type === 'roll_no' && (
                  <SearchableRollSelect
                    count={rollCountFromValidation(field.validation)}
                    value={answers[field.id] ? String(answers[field.id]) : ''}
                    onChange={(v) => updateAnswer(field.id, v)}
                    takenRolls={takenRollsByFieldId[field.id] || []}
                    excludedRolls={excludedRollsFromValidation(field.validation)}
                    error={errors[field.id]}
                  />
                )}
                {field.field_type === 'mobile' && (
                  <input type="tel" value={answers[field.id] || ''} onChange={e => updateAnswer(field.id, e.target.value)} placeholder="9876543210"
                    maxLength={field.validation?.maxLength || 15}
                    className="w-full border-b-2 border-gray-200 focus:border-indigo-500 outline-none py-2 text-gray-800 bg-transparent transition-colors placeholder-gray-300" />
                )}
                {field.field_type === 'date' && (
                  <DateTextInput
                    value={answers[field.id] || ''}
                    onIsoChange={(iso) => updateAnswer(field.id, iso)}
                    className="w-full border-b-2 border-gray-200 focus:border-indigo-500 outline-none py-2 text-gray-800 bg-transparent transition-colors"
                  />
                )}
                {field.field_type === 'radio' && (
                  <div className="space-y-2 mt-2">
                    {field.options?.map((opt, j) => (
                      <motion.label key={j} whileHover={{ x: 4 }} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-indigo-50/50 cursor-pointer transition-colors">
                        <input type="radio" name={field.id} checked={answers[field.id] === opt} onChange={() => updateAnswer(field.id, opt)} className="w-4 h-4 text-indigo-600" />
                        <span className="text-gray-700">{opt}</span>
                      </motion.label>
                    ))}
                  </div>
                )}
                {field.field_type === 'limited_choice' && (
                  <div className="space-y-2 mt-2">
                    <p className="text-xs font-medium text-indigo-600">{LIMITED_CHOICE_HINT}</p>
                    {field.options?.map((opt, j) => {
                      const max = optionMaxFromValidation(field.options, field.validation)[j];
                      const taken = limitedCountsByFieldId[field.id]?.[opt] || 0;
                      const full = isLimitedChoiceFull(taken, max);
                      const seatsLabel = limitedChoiceSeatsLabel(taken, max);
                      return (
                        <motion.label
                          key={j}
                          whileHover={full ? undefined : { x: 4 }}
                          className={`flex items-center gap-3 p-2.5 rounded-xl transition-colors ${
                            full ? 'opacity-50 cursor-not-allowed' : 'hover:bg-indigo-50/50 cursor-pointer'
                          }`}
                        >
                          <input
                            type="radio"
                            name={field.id}
                            checked={answers[field.id] === opt}
                            disabled={full}
                            onChange={() => {
                              if (full) return;
                              updateAnswer(field.id, opt);
                            }}
                            className="w-4 h-4 text-indigo-600"
                          />
                          <span className="text-gray-700 flex-1">{opt}</span>
                          {(full || seatsLabel) && (
                            <span className={`text-xs font-semibold tabular-nums ${full ? 'text-red-500' : 'text-amber-600'}`}>
                              {full ? 'Full' : seatsLabel}
                            </span>
                          )}
                        </motion.label>
                      );
                    })}
                  </div>
                )}
                {field.field_type === 'checkbox' && (
                  <div className="space-y-2 mt-2">
                    {field.options?.map((opt, j) => (
                      <motion.label key={j} whileHover={{ x: 4 }} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-indigo-50/50 cursor-pointer transition-colors">
                        <input type="checkbox" checked={(answers[field.id] || []).includes(opt)} onChange={() => toggleCheckbox(field.id, opt)} className="w-4 h-4 text-indigo-600 rounded" />
                        <span className="text-gray-700">{opt}</span>
                      </motion.label>
                    ))}
                  </div>
                )}
                {field.field_type === 'checkbox_exact_2' && (
                  <div className="space-y-2 mt-2">
                    <p className="text-xs font-medium text-indigo-600">
                      {EXACT_TWO_HINT}
                      {Array.isArray(answers[field.id]) ? ` (${answers[field.id].length}/2 selected)` : ' (0/2 selected)'}
                    </p>
                    {field.options?.map((opt, j) => (
                      <motion.label key={j} whileHover={{ x: 4 }} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-indigo-50/50 cursor-pointer transition-colors">
                        <input type="checkbox" checked={(answers[field.id] || []).includes(opt)} onChange={() => toggleCheckbox(field.id, opt, true)} className="w-4 h-4 text-indigo-600 rounded" />
                        <span className="text-gray-700">{opt}</span>
                      </motion.label>
                    ))}
                  </div>
                )}
                {field.field_type === 'dropdown' && (
                  <select value={answers[field.id] || ''} onChange={e => updateAnswer(field.id, e.target.value)}
                    className="w-full border-2 border-gray-200 focus:border-indigo-500 outline-none p-2.5 rounded-xl text-gray-800 bg-white/40 transition-colors">
                    <option value="">Choose an option</option>
                    {field.options?.map((opt, j) => <option key={j} value={opt}>{opt}</option>)}
                  </select>
                )}
                {field.field_type === 'file' && (
                  <div>
                    <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-gray-200 rounded-2xl cursor-pointer hover:border-indigo-400 hover:bg-indigo-50/30 transition-all group">
                      <motion.div animate={{ y: [0, -4, 0] }} transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}>
                        <Upload className="w-8 h-8 text-gray-300 group-hover:text-indigo-400 transition-colors mb-2" />
                      </motion.div>
                      <span className="text-sm text-gray-400 group-hover:text-indigo-500 transition-colors">
                        {answers[field.id] ? (answers[field.id] as File).name : 'Click to upload'}
                      </span>
                      <input type="file" className="hidden"
                        accept={fileAcceptAttribute(field.validation)}
                        onChange={e => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) {
                            const maxMB = field.validation?.maxFileSize || 10;
                            if (!fileMatchesAllowedFormat(file.name, field.validation)) {
                              toast.error(`Upload a ${fileFormatLabel(field.validation)} file`);
                              return;
                            }
                            if (file.size > maxMB * 1024 * 1024) { toast.error(`File must be under ${maxMB}MB`); return; }
                            updateAnswer(field.id, file);
                          }
                        }}
                      />
                    </label>
                    <p className="text-xs text-gray-400 mt-1.5">Max {field.validation?.maxFileSize || 10}MB · {fileFormatLabel(field.validation)}</p>
                  </div>
                )}

                <AnimatePresence>
                  {errors[field.id] && (
                    <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="text-red-400 text-sm mt-2 flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" /> {errors[field.id]}
                    </motion.p>
                  )}
                </AnimatePresence>
              </motion.div>
            ))}

            {/* Submit */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: fields.length * 0.05 + 0.2 }}
              className="premium-panel rounded-b-3xl p-6 flex items-center gap-4"
            >
              {feePaise > 0 && !isTestMode && !continueRid && !previewOnly ? (
                <div className="w-full space-y-4">
                  <div className="flex items-center justify-between gap-4 rounded-2xl border border-violet-100 bg-gradient-to-r from-violet-50 to-indigo-50 px-5 py-4">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-500">
                        {form?.form_type === 'event_registration' ? 'Registration fee' : 'Amount to pay'}
                      </p>
                      <p className="text-3xl font-extrabold leading-tight text-gray-900">
                        ₹{(feePaise / 100).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <p className="max-w-[12rem] text-right text-xs leading-snug text-gray-500">
                      {verifiedPaymentRef.current
                        ? 'Payment received. Submit below to finish.'
                        : 'Pay by card, UPI or netbanking to complete this form.'}
                    </p>
                  </div>
                  <motion.button
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.985 }}
                    onClick={handleSubmit}
                    disabled={submitting}
                    className="btn-gradient-purple flex w-full items-center justify-center gap-2.5 rounded-2xl px-8 py-4 text-base font-bold shadow-xl shadow-purple-500/30 disabled:opacity-60"
                  >
                    <Lock className="h-4 w-4" />
                    {submitting
                      ? 'Processing…'
                      : verifiedPaymentRef.current
                        ? form?.form_type === 'event_registration'
                          ? 'Complete registration'
                          : 'Submit'
                        : form?.form_type === 'event_registration'
                          ? 'Pay & Register'
                          : 'Pay & Submit'}
                  </motion.button>
                  <p className="flex items-center justify-center gap-1.5 text-center text-xs text-gray-400">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    Secure payment by Razorpay. Your response is saved only after the payment succeeds.
                  </p>
                  <div className="text-center">
                    <button onClick={() => { setAnswers({}); setErrors({}); }} type="button" className="text-sm text-gray-400 hover:text-gray-600 transition-colors">
                      Clear form
                    </button>
                  </div>
                </div>
              ) : (
                <>
              <motion.button
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleSubmit}
                disabled={submitting || previewOnly}
                className="btn-gradient-purple px-8 py-2.5 rounded-2xl text-sm font-semibold shadow-lg shadow-purple-500/20 disabled:opacity-50"
              >
                {submitting
                  ? 'Submitting...'
                  : previewOnly
                    ? 'Already submitted'
                    : isTestMode
                      ? 'Submit test response'
                      : feePaise > 0 && !continueRid && !verifiedPaymentRef.current
                        ? `Pay ₹${(feePaise / 100).toLocaleString('en-IN')} & ${
                            form?.form_type === 'event_registration' ? 'register' : 'submit'
                          }`
                        : formPages.length > 1
                          ? 'Submit this page'
                          : 'Submit'}
              </motion.button>
              <button onClick={() => { setAnswers({}); setErrors({}); }} type="button" className="text-sm text-gray-400 hover:text-gray-600 transition-colors">
                Clear form
              </button>
                </>
              )}
            </motion.div>
          </div>
        )}
      </div>
    </div>
  );
}

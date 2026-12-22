import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, ChevronDown, ChevronUp, ClipboardCheck, Clock, Plus, Settings2, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

// What has to be true before students can be enrolled in a term: the term is in its registration
// window, its offerings are published (after university leadership approves their grading setup),
// and they have sections with weekly meeting times, instructors and capacities. Academic managers
// change these; leadership approves grading. A student's section is recorded through its meeting
// times, so a section without one cannot take students.

const TERM_STATUSES = [
  { id: 'planned', en: 'Planned', ar: 'مخطط له' },
  { id: 'registration', en: 'Registration', ar: 'التسجيل' },
  { id: 'in_progress', en: 'In progress', ar: 'قيد التدريس' },
  { id: 'completed', en: 'Completed', ar: 'مكتمل' },
];

const GRADING = {
  draft: { en: 'Grading not submitted', ar: 'لم يُرسل نظام التقييم', tone: 'muted' },
  submitted: { en: 'Grading awaiting approval', ar: 'التقييم بانتظار الاعتماد', tone: 'amber' },
  approved: { en: 'Grading approved', ar: 'التقييم معتمد', tone: 'green' },
  changes_requested: { en: 'Grading changes requested', ar: 'مطلوب تعديل التقييم', tone: 'red' },
};

const TONES = {
  green: 'border-[#16845B]/25 bg-[#E8F5EC] text-[#16845B]',
  amber: 'border-[#B76E00]/25 bg-[#FFF4D4] text-[#80540D]',
  red: 'border-[#C93636]/25 bg-[#FFE9E5] text-[#9E1C0E]',
  muted: 'border-[#E8E3D9] bg-white text-[#6E645D]',
};

const inputClass = 'mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2 text-sm text-[#302521]';

const SECTION_KINDS = [
  { id: 'lecture', en: 'Lecture', ar: 'محاضرة', prefix: 'L', meeting: 'lecture' },
  { id: 'lab', en: 'Lab', ar: 'معمل', prefix: 'LAB', meeting: 'lab' },
  { id: 'tutorial', en: 'Tutorial', ar: 'تمارين', prefix: 'T', meeting: 'tutorial' },
];

const MEETING_TYPES = [
  { id: 'lecture', en: 'Lecture', ar: 'محاضرة' },
  { id: 'lab', en: 'Lab', ar: 'معمل' },
  { id: 'tutorial', en: 'Tutorial', ar: 'تمارين' },
  { id: 'tutorial_lab', en: 'Tutorial / lab', ar: 'تمارين / معمل' },
  { id: 'graduation_project', en: 'Graduation project', ar: 'مشروع التخرج' },
];

// The ECU week runs Sunday to Thursday, so those days come first.
const DAYS = [
  { id: 0, en: 'Sunday', ar: 'الأحد', short: 'Sun' }, { id: 1, en: 'Monday', ar: 'الاثنين', short: 'Mon' },
  { id: 2, en: 'Tuesday', ar: 'الثلاثاء', short: 'Tue' }, { id: 3, en: 'Wednesday', ar: 'الأربعاء', short: 'Wed' },
  { id: 4, en: 'Thursday', ar: 'الخميس', short: 'Thu' }, { id: 5, en: 'Friday', ar: 'الجمعة', short: 'Fri' },
  { id: 6, en: 'Saturday', ar: 'السبت', short: 'Sat' },
];

const isScheduled = (section) => section.meetings.length > 0;

/** The next free code for a kind of section, such as L2 when L1 exists; the registrar can change it. */
function suggestCode(kind, sections) {
  const prefix = (SECTION_KINDS.find((item) => item.id === kind) || SECTION_KINDS[0]).prefix;
  const taken = new Set(sections.map((section) => section.code.toUpperCase()));
  let n = 1;
  while (taken.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

function Pill({ tone, children }) {
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${TONES[tone]}`}>{children}</span>;
}

/** An ISO timestamp as the value of a `datetime-local` input, in the viewer's time zone. */
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const fromLocalInput = (value) => (value ? new Date(value).toISOString() : null);

/** Whether a registrar can enrol students in this term right now, and if not, why. */
function enrolmentWindow(term, now = Date.now()) {
  if (term.status !== 'registration') return 'status';
  if (term.registrationOpensAt && new Date(term.registrationOpensAt).getTime() > now) return 'not_yet';
  if (term.registrationClosesAt && new Date(term.registrationClosesAt).getTime() < now) return 'closed';
  return 'open';
}

function defaultTermId(terms) {
  return (terms.find((term) => term.status === 'registration')
    || terms.find((term) => term.status === 'planned')
    || terms.find((term) => term.status === 'in_progress')
    || terms[0])?.id || '';
}

const formatDateTime = (iso, lang) => (iso ? new Date(iso).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
}) : null);

export function RegistrationSetupPanel({ open, onToggle, onChanged }) {
  const { api, t, lang, showToast } = useCohort();
  const [setup, setSetup] = useState(null);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [termId, setTermId] = useState('');
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState(null);
  const [busy, setBusy] = useState('');
  const [options, setOptions] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await api.adminRegistrationSetup();
      setSetup(result);
      setTermId((current) => (current && result.terms.some((term) => term.id === current) ? current : defaultTermId(result.terms)));
    } catch (cause) {
      if (cause?.status === 403) setForbidden(true);
      else setError(cause?.message || t('Registration setup could not be loaded.', 'تعذر تحميل إعدادات التسجيل.'));
    } finally { setLoading(false); }
  }, [api, t]);
  useEffect(() => { load(); }, [load]);

  const canManageSections = Boolean(setup?.permissions?.canManageSections);
  useEffect(() => {
    if (!canManageSections || !open || options) return;
    let cancelled = false;
    api.sectionSetupOptions()
      .then((result) => { if (!cancelled) setOptions(result); })
      .catch(() => { if (!cancelled) setOptions({ rooms: [], staff: [], failed: true }); });
    return () => { cancelled = true; };
  }, [api, canManageSections, open, options]);

  /** Runs one change, then reloads the setup and tells the enrolment form its options changed. */
  const run = useCallback(async (key, action, success) => {
    if (busy) return false;
    setBusy(key);
    try {
      await action();
      if (success) showToast(success);
      await load();
      onChanged?.();
      return true;
    } catch (cause) {
      showToast(cause?.message || t('The change could not be saved.', 'تعذر حفظ التغيير.'));
      return false;
    } finally { setBusy(''); }
  }, [busy, load, onChanged, showToast, t]);

  const term = setup?.terms.find((item) => item.id === termId) || null;
  const offerings = useMemo(() => (setup?.offerings || []).filter((offering) => offering.termId === termId), [setup, termId]);
  const readyToPublish = offerings.filter((o) => o.status === 'draft' && o.sections.some(isScheduled)
    && (!o.gradingApprovalRequired || o.gradingStatus === 'approved'));
  const counts = {
    all: offerings.length,
    grading: offerings.filter((o) => o.gradingApprovalRequired && ['draft', 'changes_requested'].includes(o.gradingStatus)).length,
    awaiting: offerings.filter((o) => o.gradingStatus === 'submitted').length,
    ready: readyToPublish.length,
    published: offerings.filter((o) => o.status === 'published').length,
  };
  const filters = [
    { id: 'all', label: t('All', 'الكل') },
    { id: 'grading', label: t('Grading not submitted', 'التقييم غير مُرسل') },
    { id: 'awaiting', label: t('Awaiting approval', 'بانتظار الاعتماد') },
    { id: 'ready', label: t('Ready to publish', 'جاهز للنشر') },
    { id: 'published', label: t('Published', 'منشور') },
  ];
  const visible = offerings.filter((o) => {
    if (filter === 'grading') return o.gradingApprovalRequired && ['draft', 'changes_requested'].includes(o.gradingStatus);
    if (filter === 'awaiting') return o.gradingStatus === 'submitted';
    if (filter === 'ready') return readyToPublish.includes(o);
    if (filter === 'published') return o.status === 'published';
    return true;
  });

  const publishReady = async () => {
    if (busy || readyToPublish.length === 0) return;
    setBusy('bulk');
    let published = 0;
    const failed = [];
    for (const offering of readyToPublish) {
      try { await api.setOfferingStatus(offering.id, 'published'); published += 1; }
      catch (cause) { failed.push(`${offering.courseCode}: ${cause?.message || ''}`); }
    }
    showToast(failed.length
      ? t(`Published ${published}; ${failed.length} could not be published. ${failed[0]}`, `تم نشر ${published}؛ وتعذر نشر ${failed.length}. ${failed[0]}`)
      : t(`Published ${published} offerings.`, `تم نشر ${published} من المقررات.`));
    setBusy('');
    await load();
    onChanged?.();
  };

  // Hidden until the first answer, so people without access never see it flash.
  if (forbidden || (!setup && loading)) return null;

  const permissions = setup?.permissions || { canManage: false, canManageSections: false, canApproveGrading: false };
  const windowState = term ? enrolmentWindow(term) : null;

  return (
    <section id="registration-setup" className="cohort-card rounded-2xl p-5">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start justify-between gap-3 text-start">
        <span className="flex items-start gap-3">
          <span className="mt-0.5 rounded-xl bg-[#FFFACD] p-2 text-[#B81104]"><Settings2 size={18} aria-hidden="true" /></span>
          <span>
            <span className="block text-base font-bold text-[#302521]">{t('Registration setup', 'إعداد التسجيل')}</span>
            <span className="block text-xs leading-5 text-[#6E645D]">{t('Students can be enrolled only in published offerings of a term whose registration window is open. Set the window, set up sections with meeting times and instructors, approve grading and publish offerings here.', 'لا يمكن تسجيل الطلاب إلا في المقررات المنشورة لفصل نافذة تسجيله مفتوحة. اضبط النافذة، وأنشئ الشُعب بمواعيدها ومدرسيها، واعتمد التقييم، وانشر المقررات من هنا.')}</span>
          </span>
        </span>
        {open ? <ChevronUp size={18} className="mt-1 shrink-0 text-[#6E645D]" aria-hidden="true" /> : <ChevronDown size={18} className="mt-1 shrink-0 text-[#6E645D]" aria-hidden="true" />}
      </button>

      {open ? <div className="mt-5 space-y-5">
        {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p> : null}

        {setup ? <>
          {setup.terms.length === 0 ? <p className="text-sm text-[#6E645D]">{t('No terms have been created yet.', 'لم يتم إنشاء أي فصل دراسي بعد.')}</p> : (
            <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('Terms', 'الفصول')}>
              {setup.terms.map((item) => <button key={item.id} type="button" role="tab" aria-selected={item.id === termId}
                onClick={() => { setTermId(item.id); setExpanded(null); }}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-bold ${item.id === termId ? 'border-[#B81104] bg-[#FFFACD] text-[#B81104]' : 'border-[#E8E3D9] bg-white text-[#6E645D]'}`}>
                {item.name}
              </button>)}
            </div>
          )}

          {term ? <>
            <TermEditor key={`${term.id}:${term.status}:${term.registrationOpensAt}:${term.registrationClosesAt}:${term.addDropEndsAt}`}
              term={term} windowState={windowState} canManage={permissions.canManage} busy={busy}
              onSave={(changes) => run(`term:${term.id}`, () => api.updateTermRegistration(term.id, changes), t('Term registration settings saved.', 'تم حفظ إعدادات تسجيل الفصل.'))} />

            {!permissions.canApproveGrading ? <p className="flex items-start gap-2 rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3 text-[11px] leading-5 text-[#6E645D]">
              <ClipboardCheck size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              {t('A course\u2019s teacher submits its grading setup from the course page, and university leadership (the President or a Vice President) approves it. Offerings under a grading policy can be published once approved.', 'يرسل مدرس المقرر نظام التقييم من صفحة المقرر، وتعتمده قيادة الجامعة (الرئيس أو أحد النواب). يمكن نشر المقررات الخاضعة لسياسة تقييم بعد اعتمادها.')}
            </p> : null}

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  {filters.map((item) => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}
                    className={`rounded-full border px-3 py-1.5 text-[11px] font-bold ${filter === item.id ? 'border-[#B81104] bg-[#FFFACD] text-[#B81104]' : 'border-[#E8E3D9] bg-white text-[#6E645D]'}`}>
                    {item.label} <span className="opacity-70">{counts[item.id]}</span>
                  </button>)}
                </div>
                {permissions.canManage && readyToPublish.length > 0 ? <button type="button" onClick={publishReady} disabled={Boolean(busy)}
                  className="rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                  {busy === 'bulk' ? t('Publishing...', 'جارٍ النشر...') : t(`Publish ${readyToPublish.length} ready`, `نشر ${readyToPublish.length} جاهزة`)}
                </button> : null}
              </div>

              {offerings.length === 0 ? <p className="py-4 text-center text-sm text-[#6E645D]">{t('This term has no course offerings.', 'لا توجد مقررات مطروحة في هذا الفصل.')}</p> : null}
              {offerings.length > 0 && visible.length === 0 ? <p className="py-4 text-center text-sm text-[#6E645D]">{t('No offerings match this filter.', 'لا توجد مقررات مطابقة لهذه التصفية.')}</p> : null}
              <div className="divide-y divide-[#E8E3D9] rounded-xl border border-[#E8E3D9] bg-white">
                {visible.map((offering) => <OfferingRow key={offering.id} offering={offering} permissions={permissions} options={options} busy={busy}
                  expanded={expanded === offering.id} onToggle={() => setExpanded((current) => (current === offering.id ? null : offering.id))} run={run} />)}
              </div>
            </div>
          </> : null}
        </> : null}
      </div> : null}
    </section>
  );
}

function TermEditor({ term, windowState, canManage, busy, onSave }) {
  const { t, lang } = useCohort();
  const [status, setStatus] = useState(term.status);
  const [opens, setOpens] = useState(toLocalInput(term.registrationOpensAt));
  const [closes, setCloses] = useState(toLocalInput(term.registrationClosesAt));
  const [addDrop, setAddDrop] = useState(toLocalInput(term.addDropEndsAt));
  const [formError, setFormError] = useState('');
  const dirty = status !== term.status || opens !== toLocalInput(term.registrationOpensAt)
    || closes !== toLocalInput(term.registrationClosesAt) || addDrop !== toLocalInput(term.addDropEndsAt);

  const save = async (event) => {
    event.preventDefault();
    setFormError('');
    if (opens && closes && new Date(closes) <= new Date(opens)) {
      setFormError(t('Registration must close after it opens.', 'يجب أن يُغلق التسجيل بعد فتحه.'));
      return;
    }
    if (opens && addDrop && new Date(addDrop) < new Date(opens)) {
      setFormError(t('The add/drop deadline cannot be before registration opens.', 'لا يمكن أن يسبق موعد الحذف والإضافة فتح التسجيل.'));
      return;
    }
    await onSave({
      status, registrationOpensAt: fromLocalInput(opens), registrationClosesAt: fromLocalInput(closes), addDropEndsAt: fromLocalInput(addDrop),
    });
  };

  const windowCopy = {
    open: { tone: 'green', text: t('Enrolment is open now', 'التسجيل مفتوح الآن') },
    status: { tone: 'muted', text: t('Enrolment is closed: set the term status to Registration', 'التسجيل مغلق: اجعل حالة الفصل «التسجيل»') },
    not_yet: { tone: 'amber', text: t(`Enrolment opens ${formatDateTime(term.registrationOpensAt, lang)}`, `يُفتح التسجيل ${formatDateTime(term.registrationOpensAt, lang)}`) },
    closed: { tone: 'red', text: t(`Enrolment closed ${formatDateTime(term.registrationClosesAt, lang)}`, `أُغلق التسجيل ${formatDateTime(term.registrationClosesAt, lang)}`) },
  }[windowState];

  return (
    <form onSubmit={save} className="space-y-4 rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-bold text-[#302521]"><CalendarClock size={16} aria-hidden="true" />{term.name}
          {term.startsOn ? <span className="text-xs font-normal text-[#6E645D]">{term.startsOn} → {term.endsOn}</span> : null}</p>
        <Pill tone={windowCopy.tone}>{windowCopy.text}</Pill>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs font-bold text-[#514740]">{t('Term status', 'حالة الفصل')}
          <select value={status} onChange={(event) => setStatus(event.target.value)} disabled={!canManage} className={inputClass}>
            {TERM_STATUSES.map((item) => <option key={item.id} value={item.id}>{t(item.en, item.ar)}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold text-[#514740]">{t('Registration opens', 'يُفتح التسجيل')}
          <input type="datetime-local" value={opens} onChange={(event) => setOpens(event.target.value)} disabled={!canManage} className={inputClass} />
        </label>
        <label className="text-xs font-bold text-[#514740]">{t('Registration closes', 'يُغلق التسجيل')}
          <input type="datetime-local" value={closes} onChange={(event) => setCloses(event.target.value)} disabled={!canManage} className={inputClass} />
        </label>
        <label className="text-xs font-bold text-[#514740]">{t('Add/drop ends', 'نهاية الحذف والإضافة')}
          <input type="datetime-local" value={addDrop} onChange={(event) => setAddDrop(event.target.value)} disabled={!canManage} className={inputClass} />
        </label>
      </div>
      <p className="text-[10px] leading-4 text-[#8A8178]">{t('Times are in your local time zone. Leave a date empty for no limit on that side.', 'الأوقات بتوقيتك المحلي. اترك التاريخ فارغًا لعدم وضع حد من تلك الجهة.')}</p>
      {formError ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{formError}</p> : null}
      {canManage ? <button type="submit" disabled={!dirty || Boolean(busy)} className="rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
        {busy === `term:${term.id}` ? t('Saving...', 'جارٍ الحفظ...') : t('Save term settings', 'حفظ إعدادات الفصل')}
      </button> : null}
    </form>
  );
}

function OfferingRow({ offering, permissions, options, busy, expanded, onToggle, run }) {
  const { api, t } = useCohort();
  const grading = GRADING[offering.gradingStatus] || GRADING.draft;
  const needsApproval = offering.gradingApprovalRequired && offering.gradingStatus !== 'approved';
  const noSections = offering.sections.length === 0;
  const unscheduled = !offering.sections.some(isScheduled);
  const isPublished = offering.status === 'published';
  const publishBlocker = noSections
    ? t('Add a section before publishing.', 'أضف شعبة قبل النشر.')
    : unscheduled ? t('Give a section a meeting time before publishing.', 'حدد موعدًا لإحدى الشُعب قبل النشر.')
    : needsApproval ? t('Grading must be approved before publishing.', 'يجب اعتماد التقييم قبل النشر.') : '';

  return (
    <article className="p-3 sm:p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={onToggle} aria-expanded={expanded} className="min-w-0 flex-1 space-y-1 text-start">
          <span className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-[#B81104] px-2 py-0.5 text-[11px] font-bold text-[#FFFACD]">{offering.courseCode}</span>
            <strong className="text-sm text-[#302521]">{offering.courseTitle}</strong>
            {expanded ? <ChevronUp size={14} className="text-[#6E645D]" aria-hidden="true" /> : <ChevronDown size={14} className="text-[#6E645D]" aria-hidden="true" />}
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <Pill tone={isPublished ? 'green' : 'muted'}>{isPublished ? t('Published', 'منشور') : t('Draft', 'مسودة')}</Pill>
            {offering.gradingApprovalRequired || offering.gradingStatus !== 'draft' ? <Pill tone={grading.tone}>{t(grading.en, grading.ar)}</Pill> : null}
            <span className="text-[11px] text-[#6E645D]">
              {offering.instructors.length ? offering.instructors.join(', ') : t('No instructor assigned', 'لا يوجد مدرس معيّن')}
              {' · '}{t(`${offering.sections.length} sections`, `${offering.sections.length} شُعب`)}
              {offering.activeEnrollments ? ` · ${t(`${offering.activeEnrollments} enrolled`, `${offering.activeEnrollments} مسجل`)}` : ''}
            </span>
          </span>
        </button>
        {permissions.canManage ? <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
          {isPublished
            ? <button type="button" disabled={Boolean(busy) || offering.activeEnrollments > 0}
                title={offering.activeEnrollments > 0 ? t('Students are enrolled in this offering.', 'يوجد طلاب مسجلون في هذا المقرر.') : undefined}
                onClick={() => run(`offering:${offering.id}`, () => api.setOfferingStatus(offering.id, 'draft'), t(`${offering.courseCode} moved back to draft.`, `أُعيد ${offering.courseCode} إلى مسودة.`))}
                className="rounded-lg border border-[#E8E3D9] px-3 py-1.5 text-xs font-bold text-[#6E645D] disabled:opacity-50">{t('Unpublish', 'إلغاء النشر')}</button>
            : <button type="button" disabled={Boolean(busy) || Boolean(publishBlocker)}
                onClick={() => run(`offering:${offering.id}`, () => api.setOfferingStatus(offering.id, 'published'), t(`${offering.courseCode} published.`, `تم نشر ${offering.courseCode}.`))}
                className="rounded-lg bg-[#B81104] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
                {busy === `offering:${offering.id}` ? t('Publishing...', 'جارٍ النشر...') : t('Publish', 'نشر')}</button>}
          {!isPublished && publishBlocker ? <span className="text-[10px] text-[#8A8178]">{publishBlocker}</span> : null}
        </div> : null}
      </div>

      {expanded ? <div className="mt-4 space-y-5">
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#302521]"><Users size={14} aria-hidden="true" />{t('Sections', 'الشُعب')}</p>
          {noSections ? <p className="text-xs text-[#6E645D]">{permissions.canManageSections
            ? t('No sections yet. Add one below, then give it a meeting time and an instructor.', 'لا توجد شُعب بعد. أضف شعبة بالأسفل ثم حدد موعدها ومدرسها.')
            : t('No sections yet. An academic manager with staff directory access adds them.', 'لا توجد شُعب بعد. يضيفها مسؤول أكاديمي لديه صلاحية دليل الموظفين.')}</p> : null}
          {offering.sections.map((section) => <SectionCard key={section.id} section={section} offering={offering}
            permissions={permissions} options={options} busy={busy} run={run} />)}
          {permissions.canManageSections && offering.status !== 'archived'
            ? <AddSectionForm key={offering.sections.length} offering={offering} busy={busy} run={run} /> : null}
        </div>
        <div className="max-w-xl"><GradingReview offering={offering} permissions={permissions} busy={busy} run={run} /></div>
      </div> : null}
    </article>
  );
}

function SectionCard({ section, offering, permissions, options, busy, run }) {
  const { api, t } = useCohort();
  const kind = SECTION_KINDS.find((item) => item.id === section.kind);
  const hasStudents = section.enrolled > 0;
  const canEdit = permissions.canManageSections;
  const remove = () => {
    if (!window.confirm(t(`Delete section ${section.code} of ${offering.courseCode}?`, `حذف الشعبة ${section.code} من ${offering.courseCode}؟`))) return;
    run(`delete:${section.id}`, () => api.deleteSection(section.id), t(`Section ${section.code} deleted.`, `تم حذف الشعبة ${section.code}.`));
  };
  return (
    <div className="space-y-3 rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#302521]">
            {section.code}<span className="text-xs font-normal text-[#6E645D]">{kind ? t(kind.en, kind.ar) : section.kind}</span>
            {section.groupCode ? <Pill tone="muted">{t(`Group ${section.groupCode}`, `المجموعة ${section.groupCode}`)}</Pill> : null}
            {!isScheduled(section) ? <Pill tone="amber">{t('No meeting time', 'بلا موعد')}</Pill> : null}
          </p>
          <p className="text-[11px] text-[#6E645D]">{t(`${section.enrolled} enrolled`, `${section.enrolled} مسجل`)}</p>
        </div>
        {canEdit && !hasStudents ? <button type="button" onClick={remove} disabled={Boolean(busy)}
          className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-[11px] font-bold text-red-700 disabled:opacity-50">
          <Trash2 size={12} aria-hidden="true" />{t('Delete section', 'حذف الشعبة')}</button> : null}
      </div>

      <CapacityEditor key={`${section.capacity}:${section.waitlistCapacity}`} section={section} canManage={permissions.canManage} busy={busy} run={run} />

      <div className="grid gap-3 md:grid-cols-2">
        <MeetingTimes section={section} canEdit={canEdit} options={options} busy={busy} run={run} />
        <Instructors section={section} canEdit={canEdit} options={options} busy={busy} run={run} />
      </div>
    </div>
  );
}

function CapacityEditor({ section, canManage, busy, run }) {
  const { api, t } = useCohort();
  const [capacity, setCapacity] = useState(section.capacity === null ? '' : String(section.capacity));
  const [waitlist, setWaitlist] = useState(String(section.waitlistCapacity));
  const nextCapacity = capacity.trim() === '' ? null : Number(capacity);
  const nextWaitlist = waitlist.trim() === '' ? 0 : Number(waitlist);
  const valid = (nextCapacity === null || (Number.isInteger(nextCapacity) && nextCapacity >= 0)) && Number.isInteger(nextWaitlist) && nextWaitlist >= 0;
  const dirty = nextCapacity !== section.capacity || nextWaitlist !== section.waitlistCapacity;
  const save = (event) => {
    event.preventDefault();
    if (!valid || !dirty) return;
    run(`section:${section.id}`, () => api.updateSectionCapacity(section.id, { capacity: nextCapacity, waitlistCapacity: nextWaitlist }),
      t(`Section ${section.code} capacity saved.`, `تم حفظ سعة الشعبة ${section.code}.`));
  };
  return (
    <form onSubmit={save} className="flex flex-wrap items-end gap-2">
      <label className="w-28 text-[11px] font-bold text-[#514740]">{t('Capacity', 'السعة')}
        <input type="number" min={section.enrolled} step="1" inputMode="numeric" value={capacity} onChange={(event) => setCapacity(event.target.value)}
          placeholder={t('No limit', 'بلا حد')} disabled={!canManage} className={inputClass} />
      </label>
      <label className="w-28 text-[11px] font-bold text-[#514740]">{t('Waitlist', 'الانتظار')}
        <input type="number" min="0" step="1" inputMode="numeric" value={waitlist} onChange={(event) => setWaitlist(event.target.value)} disabled={!canManage} className={inputClass} />
      </label>
      {canManage ? <button type="submit" disabled={!valid || !dirty || Boolean(busy)} className="rounded-lg border border-[#B81104] px-3 py-2 text-xs font-bold text-[#B81104] disabled:opacity-40">
        {busy === `section:${section.id}` ? t('Saving...', 'جارٍ الحفظ...') : t('Save capacity', 'حفظ السعة')}</button> : null}
    </form>
  );
}

function MeetingTimes({ section, canEdit, options, busy, run }) {
  const { api, t } = useCohort();
  const defaultType = (SECTION_KINDS.find((item) => item.id === section.kind) || SECTION_KINDS[0]).meeting;
  const [adding, setAdding] = useState(false);
  const [day, setDay] = useState('0');
  const [startsAt, setStartsAt] = useState('08:30');
  const [endsAt, setEndsAt] = useState('10:30');
  const [roomId, setRoomId] = useState('');
  const [meetingType, setMeetingType] = useState(defaultType);
  const [formError, setFormError] = useState('');
  const locked = section.enrolled > 0;
  const dayLabel = (id) => { const d = DAYS.find((item) => item.id === id); return d ? t(d.en, d.ar) : id; };
  const typeLabel = (id) => { const m = MEETING_TYPES.find((item) => item.id === id); return m ? t(m.en, m.ar) : id; };

  const add = async (event) => {
    event.preventDefault();
    setFormError('');
    if (!startsAt || !endsAt || endsAt <= startsAt) {
      setFormError(t('A meeting must end after it starts.', 'يجب أن ينتهي الموعد بعد بدايته.'));
      return;
    }
    const saved = await run(`meeting:${section.id}`, () => api.addSectionMeeting(section.id, {
      dayOfWeek: Number(day), startsAt, endsAt, meetingType, ...(roomId ? { roomId } : {}),
    }), t(`Meeting time added to ${section.code}.`, `أُضيف موعد إلى ${section.code}.`));
    if (saved) setAdding(false);
  };

  return (
    <div className="space-y-2 rounded-lg border border-[#E8E3D9] bg-white p-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-bold text-[#514740]"><Clock size={12} aria-hidden="true" />{t('Weekly meeting times', 'المواعيد الأسبوعية')}</p>
      {section.meetings.length === 0 ? <p className="text-[11px] text-[#8A8178]">{t('None yet. Students can be placed in this section once it has one.', 'لا يوجد بعد. يمكن تسجيل الطلاب في الشعبة بعد تحديد موعد لها.')}</p> : null}
      <ul className="space-y-1">
        {section.meetings.map((meeting) => <li key={meeting.id} className="flex items-center justify-between gap-2 rounded-md bg-[#FCFBF6] px-2 py-1 text-xs text-[#302521]">
          <span><strong>{dayLabel(meeting.dayOfWeek)}</strong> <span dir="ltr">{meeting.startsAt}–{meeting.endsAt}</span>
            <span className="text-[#6E645D]"> · {meeting.room || t('No room', 'بلا قاعة')} · {typeLabel(meeting.meetingType)}</span></span>
          {canEdit && !locked ? <button type="button" disabled={Boolean(busy)} aria-label={t(`Remove ${dayLabel(meeting.dayOfWeek)} ${meeting.startsAt}`, `إزالة موعد ${dayLabel(meeting.dayOfWeek)} ${meeting.startsAt}`)}
            onClick={() => run(`meeting-remove:${meeting.id}`, () => api.deleteSectionMeeting(meeting.id), t('Meeting time removed.', 'تمت إزالة الموعد.'))}
            className="rounded p-1 text-[#8A8178] hover:bg-red-50 hover:text-red-700 disabled:opacity-50"><X size={13} aria-hidden="true" /></button> : null}
        </li>)}
      </ul>
      {canEdit && locked ? <p className="text-[10px] leading-4 text-[#8A8178]">{t('Students are enrolled, so these times are fixed. Add a new section to offer a different time.', 'يوجد طلاب مسجلون، لذا هذه المواعيد ثابتة. أضف شعبة جديدة لطرح موعد مختلف.')}</p> : null}
      {canEdit && !locked && !adding ? <button type="button" onClick={() => setAdding(true)} disabled={Boolean(busy)}
        className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B81104] disabled:opacity-50"><Plus size={12} aria-hidden="true" />{t('Add meeting time', 'إضافة موعد')}</button> : null}
      {canEdit && !locked && adding ? <form onSubmit={add} className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] font-bold text-[#514740]">{t('Day', 'اليوم')}
            <select value={day} onChange={(event) => setDay(event.target.value)} className={inputClass}>
              {DAYS.map((item) => <option key={item.id} value={item.id}>{t(item.en, item.ar)}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-bold text-[#514740]">{t('Type', 'النوع')}
            <select value={meetingType} onChange={(event) => setMeetingType(event.target.value)} className={inputClass}>
              {MEETING_TYPES.map((item) => <option key={item.id} value={item.id}>{t(item.en, item.ar)}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-bold text-[#514740]">{t('Starts', 'يبدأ')}
            <input type="time" step="300" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} required className={inputClass} />
          </label>
          <label className="text-[11px] font-bold text-[#514740]">{t('Ends', 'ينتهي')}
            <input type="time" step="300" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} required className={inputClass} />
          </label>
        </div>
        <label className="block text-[11px] font-bold text-[#514740]">{t('Room', 'القاعة')}
          <select value={roomId} onChange={(event) => setRoomId(event.target.value)} className={inputClass}>
            <option value="">{t('No room', 'بلا قاعة')}</option>
            {(options?.rooms || []).map((room) => <option key={room.id} value={room.id}>
              {room.building} {room.code}{room.name ? ` · ${room.name}` : ''}{room.capacity ? ` (${room.capacity})` : ''}</option>)}
          </select>
        </label>
        <p className="text-[10px] leading-4 text-[#8A8178]">{t('Room and instructor clashes in the same term are refused.', 'يُرفض تعارض القاعة أو المدرس في الفصل نفسه.')}</p>
        {formError ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-800">{formError}</p> : null}
        <div className="flex gap-2">
          <button type="submit" disabled={Boolean(busy)} className="rounded-lg bg-[#B81104] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
            {busy === `meeting:${section.id}` ? t('Adding...', 'جارٍ الإضافة...') : t('Add', 'إضافة')}</button>
          <button type="button" onClick={() => { setAdding(false); setFormError(''); }} className="rounded-lg border border-[#E8E3D9] px-3 py-1.5 text-xs font-bold text-[#6E645D]">{t('Cancel', 'إلغاء')}</button>
        </div>
      </form> : null}
    </div>
  );
}

function Instructors({ section, canEdit, options, busy, run }) {
  const { api, t } = useCohort();
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState('instructor');
  const assigned = new Set(section.instructors.map((person) => person.userId));
  const candidates = (options?.staff || []).filter((person) => !assigned.has(person.id));
  const teaching = candidates.filter((person) => person.teachingRoles.length > 0);
  const others = candidates.filter((person) => person.teachingRoles.length === 0);
  const option = (person) => <option key={person.id} value={person.id}>
    {person.name}{person.status === 'invited' ? ` (${t('invited', 'مدعو')})` : ''}</option>;

  const assign = async (event) => {
    event.preventDefault();
    if (!userId) return;
    const saved = await run(`instructor:${section.id}`, () => api.assignSectionInstructor(section.id, { userId, role }),
      t(`Instructor assigned to ${section.code}.`, `تم تعيين مدرس للشعبة ${section.code}.`));
    if (saved) setUserId('');
  };

  return (
    <div className="space-y-2 rounded-lg border border-[#E8E3D9] bg-white p-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-bold text-[#514740]"><UserPlus size={12} aria-hidden="true" />{t('Instructors', 'المدرسون')}</p>
      {section.instructors.length === 0 ? <p className="text-[11px] text-[#8A8178]">{t('No one assigned yet.', 'لم يُعيَّن أحد بعد.')}</p> : null}
      <ul className="flex flex-wrap gap-1.5">
        {section.instructors.map((person) => <li key={person.userId} className="inline-flex items-center gap-1 rounded-full border border-[#E8E3D9] bg-[#FCFBF6] py-0.5 ps-2.5 pe-1 text-xs text-[#302521]">
          {person.name}
          {person.role === 'teaching_assistant' ? <span className="text-[10px] text-[#6E645D]">{t('TA', 'معيد')}</span> : null}
          {person.status === 'invited' ? <span className="text-[10px] text-[#80540D]">{t('invited', 'مدعو')}</span> : null}
          {canEdit ? <button type="button" disabled={Boolean(busy)} aria-label={t(`Remove ${person.name}`, `إزالة ${person.name}`)}
            onClick={() => run(`instructor-remove:${section.id}:${person.userId}`, () => api.removeSectionInstructor(section.id, person.userId),
              t(`${person.name} removed from ${section.code}.`, `أُزيل ${person.name} من ${section.code}.`))}
            className="rounded-full p-0.5 text-[#8A8178] hover:bg-red-50 hover:text-red-700 disabled:opacity-50"><X size={12} aria-hidden="true" /></button> : <span className="pe-1.5" />}
        </li>)}
      </ul>
      {canEdit ? <form onSubmit={assign} className="space-y-2">
        <label className="block text-[11px] font-bold text-[#514740]">{t('Staff member', 'عضو هيئة التدريس')}
          <select value={userId} onChange={(event) => setUserId(event.target.value)} disabled={!options} className={inputClass}>
            <option value="">{options ? t('Choose a person', 'اختر شخصًا') : t('Loading staff...', 'جارٍ تحميل الموظفين...')}</option>
            {teaching.length ? <optgroup label={t('Teaching staff', 'هيئة التدريس')}>{teaching.map(option)}</optgroup> : null}
            {others.length ? <optgroup label={t('Other staff', 'موظفون آخرون')}>{others.map(option)}</optgroup> : null}
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 text-[11px] font-bold text-[#514740]">{t('Role', 'الدور')}
            <select value={role} onChange={(event) => setRole(event.target.value)} className={inputClass}>
              <option value="instructor">{t('Instructor', 'مدرس')}</option>
              <option value="teaching_assistant">{t('Teaching assistant', 'معيد')}</option>
            </select>
          </label>
          <button type="submit" disabled={!userId || Boolean(busy)} className="rounded-lg bg-[#B81104] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
            {busy === `instructor:${section.id}` ? t('Assigning...', 'جارٍ التعيين...') : t('Assign', 'تعيين')}</button>
        </div>
        {options?.failed ? <p className="text-[10px] text-red-700">{t('The staff list could not be loaded.', 'تعذر تحميل قائمة الموظفين.')}</p> : null}
      </form> : null}
    </div>
  );
}

function AddSectionForm({ offering, busy, run }) {
  const { api, t } = useCohort();
  const [open, setOpen] = useState(offering.sections.length === 0);
  const [kind, setKind] = useState('lecture');
  const [code, setCode] = useState(() => suggestCode('lecture', offering.sections));
  const [codeEdited, setCodeEdited] = useState(false);
  const [groupCode, setGroupCode] = useState('');
  const [capacity, setCapacity] = useState('');
  const [waitlist, setWaitlist] = useState('0');
  const capacityValue = capacity.trim() === '' ? null : Number(capacity);
  const waitlistValue = waitlist.trim() === '' ? 0 : Number(waitlist);
  const codeValid = /^[A-Za-z0-9][A-Za-z0-9 +_.-]*$/.test(code.trim());
  const valid = codeValid && (capacityValue === null || (Number.isInteger(capacityValue) && capacityValue >= 0))
    && Number.isInteger(waitlistValue) && waitlistValue >= 0;

  const changeKind = (next) => {
    setKind(next);
    if (!codeEdited) setCode(suggestCode(next, offering.sections));
  };
  const submit = (event) => {
    event.preventDefault();
    if (!valid) return;
    run(`create:${offering.id}`, () => api.createSection(offering.id, {
      code: code.trim(), kind, capacity: capacityValue, waitlistCapacity: waitlistValue, ...(groupCode.trim() ? { groupCode: groupCode.trim() } : {}),
    }), t(`Section ${code.trim()} added to ${offering.courseCode}. Now give it a meeting time.`, `أُضيفت الشعبة ${code.trim()} إلى ${offering.courseCode}. حدد لها موعدًا الآن.`));
  };

  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} disabled={Boolean(busy)}
      className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[#B81104]/50 px-3 py-2 text-xs font-bold text-[#B81104] disabled:opacity-50">
      <Plus size={13} aria-hidden="true" />{t('Add section', 'إضافة شعبة')}</button>;
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-dashed border-[#B81104]/40 bg-white p-3">
      <p className="text-xs font-bold text-[#302521]">{t('New section', 'شعبة جديدة')}</p>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <label className="text-[11px] font-bold text-[#514740]">{t('Kind', 'النوع')}
          <select value={kind} onChange={(event) => changeKind(event.target.value)} className={inputClass}>
            {SECTION_KINDS.map((item) => <option key={item.id} value={item.id}>{t(item.en, item.ar)}</option>)}
          </select>
        </label>
        <label className="text-[11px] font-bold text-[#514740]">{t('Code', 'الرمز')}
          <input value={code} onChange={(event) => { setCode(event.target.value); setCodeEdited(true); }} maxLength={64} required dir="ltr" className={inputClass} />
        </label>
        <label className="text-[11px] font-bold text-[#514740]">{t('Group (optional)', 'المجموعة (اختياري)')}
          <input value={groupCode} onChange={(event) => setGroupCode(event.target.value)} maxLength={32} placeholder="G1" dir="ltr" className={inputClass} />
        </label>
        <label className="text-[11px] font-bold text-[#514740]">{t('Capacity', 'السعة')}
          <input type="number" min="0" step="1" inputMode="numeric" value={capacity} onChange={(event) => setCapacity(event.target.value)} placeholder={t('No limit', 'بلا حد')} className={inputClass} />
        </label>
        <label className="text-[11px] font-bold text-[#514740]">{t('Waitlist', 'الانتظار')}
          <input type="number" min="0" step="1" inputMode="numeric" value={waitlist} onChange={(event) => setWaitlist(event.target.value)} className={inputClass} />
        </label>
      </div>
      {code.trim() && !codeValid ? <p role="alert" className="text-[11px] text-red-700">{t('Use English letters, digits, spaces and + _ . - in the code, starting with a letter or digit.', 'استخدم في الرمز حروفًا إنجليزية وأرقامًا ومسافات و + _ . - على أن يبدأ بحرف أو رقم.')}</p> : null}
      <p className="text-[10px] leading-4 text-[#8A8178]">{t('Students choose one section of each kind, so a course with labs needs a lecture and a lab section.', 'يختار الطالب شعبة واحدة من كل نوع، لذا يحتاج المقرر الذي له معمل إلى شعبة محاضرة وشعبة معمل.')}</p>
      <div className="flex gap-2">
        <button type="submit" disabled={!valid || Boolean(busy)} className="rounded-lg bg-[#B81104] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
          {busy === `create:${offering.id}` ? t('Adding...', 'جارٍ الإضافة...') : t('Add section', 'إضافة شعبة')}</button>
        {offering.sections.length ? <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-[#E8E3D9] px-3 py-1.5 text-xs font-bold text-[#6E645D]">{t('Cancel', 'إلغاء')}</button> : null}
      </div>
    </form>
  );
}

function GradingReview({ offering, permissions, busy, run }) {
  const { api, t, lang } = useCohort();
  const [notes, setNotes] = useState('');
  const review = offering.latestReview;
  const canReview = permissions.canApproveGrading && offering.gradingStatus === 'submitted';
  const total = review ? review.components.reduce((sum, component) => sum + component.weight, 0) : 0;
  const decide = (approved) => run(`review:${offering.id}`, () => api.reviewGradingSetup(offering.id, { approved, ...(notes.trim() ? { notes: notes.trim() } : {}) }),
    approved ? t(`${offering.courseCode} grading approved.`, `تم اعتماد تقييم ${offering.courseCode}.`)
      : t(`Changes requested for ${offering.courseCode}.`, `طُلب تعديل تقييم ${offering.courseCode}.`));

  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-xs font-bold text-[#302521]"><ClipboardCheck size={14} aria-hidden="true" />{t('Grading setup', 'نظام التقييم')}</p>
      {!review ? <p className="text-xs leading-5 text-[#6E645D]">
        {offering.gradingStatus === 'draft'
          ? (offering.instructors.length
            ? t('Not submitted yet. The course\u2019s teacher submits it from the course page.', 'لم يُرسل بعد. يرسله مدرس المقرر من صفحة المقرر.')
            : t('Assign an instructor to a section first: only a course\u2019s teacher can submit its grading setup.', 'عيّن مدرسًا لإحدى الشُعب أولًا: لا يرسل نظام التقييم إلا مدرس المقرر.'))
          : t('Review details are visible to the course\u2019s teachers and university leadership.', 'تفاصيل المراجعة متاحة لمدرسي المقرر وقيادة الجامعة.')}
      </p> : <div className="space-y-2 rounded-lg border border-[#E8E3D9] bg-[#FCFBF6] p-2.5">
        <p className="text-[11px] text-[#6E645D]">{t(`Version ${review.version}`, `الإصدار ${review.version}`)}
          {review.submittedBy ? ` · ${t('submitted by', 'أرسله')} ${review.submittedBy}` : ''} · {formatDateTime(review.submittedAt, lang)}</p>
        <ul className="space-y-1">
          {review.components.map((component, index) => <li key={`${component.name}-${index}`} className="flex justify-between gap-2 text-xs text-[#302521]">
            <span>{component.name} <span className="text-[#8A8178]">({component.category.replace('_', ' ')})</span></span><strong>{component.weight}%</strong>
          </li>)}
          <li className="flex justify-between gap-2 border-t border-[#E8E3D9] pt-1 text-xs font-bold text-[#302521]"><span>{t('Total', 'المجموع')}</span><span>{total}%</span></li>
        </ul>
        {review.notes ? <p className="text-[11px] text-[#6E645D]"><strong>{t('Review notes:', 'ملاحظات المراجعة:')}</strong> {review.notes}</p> : null}
      </div>}
      {canReview ? <div className="space-y-2">
        <label className="block text-[11px] font-bold text-[#514740]">{t('Notes for the teacher', 'ملاحظات للمدرس')}
          <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} maxLength={2000} className={inputClass}
            placeholder={t('Required when asking for changes', 'مطلوبة عند طلب التعديل')} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={Boolean(busy)} onClick={() => decide(true)} className="inline-flex items-center gap-1 rounded-lg bg-[#16845B] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
            <CheckCircle2 size={13} aria-hidden="true" />{t('Approve grading', 'اعتماد التقييم')}</button>
          <button type="button" disabled={Boolean(busy) || notes.trim().length < 3} onClick={() => decide(false)} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-bold text-red-700 disabled:opacity-50">
            {t('Request changes', 'طلب تعديل')}</button>
        </div>
      </div> : null}
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, ChevronDown, ChevronUp, ClipboardCheck, Settings2, Users } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

// What has to be true before students can be enrolled in a term: the term is in its registration
// window, its offerings are published (after university leadership approves their grading setup),
// and their sections have capacities. Academic managers change these; leadership approves grading.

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
  const readyToPublish = offerings.filter((o) => o.status === 'draft' && o.sections.length > 0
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

  const permissions = setup?.permissions || { canManage: false, canApproveGrading: false };
  const windowState = term ? enrolmentWindow(term) : null;

  return (
    <section id="registration-setup" className="cohort-card rounded-2xl p-5">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start justify-between gap-3 text-start">
        <span className="flex items-start gap-3">
          <span className="mt-0.5 rounded-xl bg-[#FFFACD] p-2 text-[#B81104]"><Settings2 size={18} aria-hidden="true" /></span>
          <span>
            <span className="block text-base font-bold text-[#302521]">{t('Registration setup', 'إعداد التسجيل')}</span>
            <span className="block text-xs leading-5 text-[#6E645D]">{t('Students can be enrolled only in published offerings of a term whose registration window is open. Set the window, approve grading, publish offerings and set section capacities here.', 'لا يمكن تسجيل الطلاب إلا في المقررات المنشورة لفصل نافذة تسجيله مفتوحة. اضبط النافذة واعتمد التقييم وانشر المقررات وحدد سعة الشُعب من هنا.')}</span>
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
                {visible.map((offering) => <OfferingRow key={offering.id} offering={offering} permissions={permissions} busy={busy}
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

function OfferingRow({ offering, permissions, busy, expanded, onToggle, run }) {
  const { api, t } = useCohort();
  const grading = GRADING[offering.gradingStatus] || GRADING.draft;
  const needsApproval = offering.gradingApprovalRequired && offering.gradingStatus !== 'approved';
  const noSections = offering.sections.length === 0;
  const isPublished = offering.status === 'published';
  const publishBlocker = noSections
    ? t('Add a section before publishing.', 'أضف شعبة قبل النشر.')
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

      {expanded ? <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#302521]"><Users size={14} aria-hidden="true" />{t('Sections and capacity', 'الشُعب والسعة')}</p>
          {noSections ? <p className="text-xs text-[#6E645D]">{t('No sections yet. Sections are created with the timetable.', 'لا توجد شُعب بعد. تُنشأ الشُعب مع الجدول الدراسي.')}</p> : null}
          {offering.sections.map((section) => <SectionEditor key={`${section.id}:${section.capacity}:${section.waitlistCapacity}`} section={section}
            canManage={permissions.canManage} busy={busy} run={run} />)}
        </div>
        <GradingReview offering={offering} permissions={permissions} busy={busy} run={run} />
      </div> : null}
    </article>
  );
}

function SectionEditor({ section, canManage, busy, run }) {
  const { api, t } = useCohort();
  const [capacity, setCapacity] = useState(section.capacity === null ? '' : String(section.capacity));
  const [waitlist, setWaitlist] = useState(String(section.waitlistCapacity));
  const nextCapacity = capacity.trim() === '' ? null : Number(capacity);
  const nextWaitlist = waitlist.trim() === '' ? 0 : Number(waitlist);
  const valid = (nextCapacity === null || (Number.isInteger(nextCapacity) && nextCapacity >= 0)) && Number.isInteger(nextWaitlist) && nextWaitlist >= 0;
  const dirty = nextCapacity !== section.capacity || nextWaitlist !== section.waitlistCapacity;
  const kind = { lecture: t('Lecture', 'محاضرة'), lab: t('Lab', 'معمل'), tutorial: t('Tutorial', 'تمارين') }[section.kind] || section.kind;
  const save = (event) => {
    event.preventDefault();
    if (!valid || !dirty) return;
    run(`section:${section.id}`, () => api.updateSectionCapacity(section.id, { capacity: nextCapacity, waitlistCapacity: nextWaitlist }),
      t(`Section ${section.code} capacity saved.`, `تم حفظ سعة الشعبة ${section.code}.`));
  };
  return (
    <form onSubmit={save} className="flex flex-wrap items-end gap-2 rounded-lg border border-[#E8E3D9] bg-[#FCFBF6] p-2.5">
      <div className="min-w-[7rem] flex-1">
        <p className="text-xs font-bold text-[#302521]">{section.code} · {kind}</p>
        <p className="text-[11px] text-[#6E645D]">{t(`${section.enrolled} enrolled`, `${section.enrolled} مسجل`)}</p>
      </div>
      <label className="w-24 text-[11px] font-bold text-[#514740]">{t('Capacity', 'السعة')}
        <input type="number" min={section.enrolled} step="1" inputMode="numeric" value={capacity} onChange={(event) => setCapacity(event.target.value)}
          placeholder={t('No limit', 'بلا حد')} disabled={!canManage} className={inputClass} />
      </label>
      <label className="w-24 text-[11px] font-bold text-[#514740]">{t('Waitlist', 'الانتظار')}
        <input type="number" min="0" step="1" inputMode="numeric" value={waitlist} onChange={(event) => setWaitlist(event.target.value)} disabled={!canManage} className={inputClass} />
      </label>
      {canManage ? <button type="submit" disabled={!valid || !dirty || Boolean(busy)} className="rounded-lg border border-[#B81104] px-3 py-2 text-xs font-bold text-[#B81104] disabled:opacity-40">
        {busy === `section:${section.id}` ? t('Saving...', 'جارٍ الحفظ...') : t('Save', 'حفظ')}</button> : null}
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

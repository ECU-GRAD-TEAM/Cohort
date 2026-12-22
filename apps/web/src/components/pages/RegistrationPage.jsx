import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookCheck,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  PlusCircle,
  Trash2,
} from 'lucide-react';
import { useCohort } from '../../context/CohortContext';
import { COURSE_CATALOG } from '../../data/seedData';
import { validateCourseRegistration } from '../../utils/validation';
import { ProfileHubNav } from '../profile/ProfileHubNav';
import { StatusBadge } from '../common/StatusBadge';
import { StudentRegistration } from './StudentRegistration';
import { RegistrationSetupPanel } from './RegistrationSetupPanel';

const COMPLETED_PREREQS = ['CS101', 'CS201', 'CS320'];

export function RegistrationPage() {
  const { role } = useCohort();
  if (role === 'Student') return <StudentRegistration />;
  if (role === 'Administrator' || role === 'Academic Staff') return <RegistrarEnrollmentQueue />;
  return <AdviseeRegistration />;
}

function RegistrarEnrollmentQueue() {
  const { api, t, showToast } = useCohort();
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [options, setOptions] = useState(null);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState('');
  const [studentId, setStudentId] = useState('');
  const [offeringId, setOfferingId] = useState('');
  const [sectionIds, setSectionIds] = useState({});
  const [creating, setCreating] = useState(false);
  const [canCreate, setCanCreate] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try { const result = await api.adminEnrollments(); setItems(result.enrollments || []); setCanCreate(Boolean(result.canCreate)); }
    catch (cause) { setError(cause?.message || t('Enrolments could not be loaded.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u062a\u0633\u062c\u064a\u0644\u0627\u062a.')); }
    finally { setLoading(false); }
  }, [api, t]);
  useEffect(() => { refresh(); }, [refresh]);

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true); setOptionsError('');
    try {
      const result = await api.adminEnrollmentOptions();
      setOptions(result);
      setStudentId(result.students?.[0]?.id || '');
      const initialOfferingId = result.offerings?.[0]?.id || '';
      setOfferingId(initialOfferingId);
      const initialOffering = result.offerings.find((item) => item.id === initialOfferingId);
      const defaults = {};
      for (const kind of [...new Set((initialOffering?.sections || []).map((section) => section.kind))]) {
        const section = initialOffering.sections.find((item) => item.kind === kind && (item.available === null || item.available > 0));
        if (section) defaults[kind] = section.id;
      }
      setSectionIds(defaults);
    } catch (cause) { setOptionsError(cause?.message || t('Enrollment options could not be loaded.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u062e\u064a\u0627\u0631\u0627\u062a \u0627\u0644\u062a\u0633\u062c\u064a\u0644.')); }
    finally { setOptionsLoading(false); }
  }, [api, t]);

  const handleSetupChanged = useCallback(() => {
    if (showCreate) loadOptions();
  }, [showCreate, loadOptions]);

  const openSetup = () => {
    setSetupOpen(true);
    requestAnimationFrame(() => document.getElementById('registration-setup')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const selectedOffering = options?.offerings?.find((item) => item.id === offeringId) || null;
  const sectionKinds = [...new Set((selectedOffering?.sections || []).map((section) => section.kind))];
  const selectedSectionIds = sectionKinds.map((kind) => sectionIds[kind]).filter(Boolean);

  const handleOpenCreate = async () => {
    setShowCreate(true);
    await loadOptions();
  };

  const handleOfferingChange = (nextOfferingId) => {
    setOfferingId(nextOfferingId);
    const nextOffering = options?.offerings?.find((item) => item.id === nextOfferingId);
    const defaults = {};
    for (const kind of [...new Set((nextOffering?.sections || []).map((section) => section.kind))]) {
      const section = nextOffering.sections.find((item) => item.kind === kind && (item.available === null || item.available > 0));
      if (section) defaults[kind] = section.id;
    }
    setSectionIds(defaults);
  };

  const createEnrollment = async (event) => {
    event.preventDefault();
    if (!studentId || !selectedOffering || selectedSectionIds.length !== sectionKinds.length || creating) return;
    setCreating(true); setOptionsError('');
    try {
      const result = await api.createAdminEnrollment({ studentId, offeringId, sectionIds: selectedSectionIds });
      showToast(t(`Student enrolled in ${selectedOffering.courseCode}.`, `\u062a\u0645 \u062a\u0633\u062c\u064a\u0644 \u0627\u0644\u0637\u0627\u0644\u0628 \u0641\u064a ${selectedOffering.courseCode}.`));
      setShowCreate(false); setSectionIds({}); await refresh();
      return result;
    } catch (cause) { setOptionsError(cause?.message || t('The enrolment could not be created.', '\u062a\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u0627\u0644\u062a\u0633\u062c\u064a\u0644.')); }
    finally { setCreating(false); }
  };

  const update = async (item, status) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      await api.updateAdminEnrollment(item.id, status);
      showToast(t(status === 'dropped' ? 'Enrolment dropped.' : 'Enrolment withdrawn.', status === 'dropped' ? '\u062a\u0645 \u062d\u0630\u0641 \u0627\u0644\u062a\u0633\u062c\u064a\u0644.' : '\u062a\u0645 \u0627\u0644\u0627\u0646\u0633\u062d\u0627\u0628 \u0645\u0646 \u0627\u0644\u0645\u0642\u0631\u0631.'));
      await refresh();
    } catch (cause) { showToast(cause?.message || t('Enrolment could not be updated.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u062f\u064a\u062b \u0627\u0644\u062a\u0633\u062c\u064a\u0644.')); }
    finally { setBusyId(null); }
  };

  const visible = items.filter((item) => filter === 'all' || item.status === filter);
  const filters = [
    { id: 'all', label: t('All', '\u0627\u0644\u0643\u0644') },
    { id: 'enrolled', label: t('Enrolled', '\u0645\u0633\u062c\u0644') },
    { id: 'waitlisted', label: t('Waitlisted', '\u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0627\u0646\u062a\u0638\u0627\u0631') },
    { id: 'withdrawn', label: t('Withdrawn', '\u0645\u0646\u0633\u062d\u0628') },
    { id: 'dropped', label: t('Dropped', '\u0645\u062d\u0630\u0648\u0641') },
    { id: 'completed', label: t('Completed', '\u0645\u0643\u062a\u0645\u0644') },
  ];

  return (
    <section className="page-enter space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-[11px] font-bold tracking-widest text-[#6E645D] uppercase">{t('REGISTRAR WORKSPACE', '\u0645\u0633\u0627\u062d\u0629 \u0625\u062f\u0627\u0631\u0629 \u0627\u0644\u062a\u0633\u062c\u064a\u0644')}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#302521] sm:text-3xl">{t('Persistent enrolment management', '\u0625\u062f\u0627\u0631\u0629 \u0627\u0644\u062a\u0633\u062c\u064a\u0644\u0627\u062a \u0627\u0644\u0641\u0639\u0644\u064a\u0629')}</h1>
          <p className="mt-1 text-sm text-[#6E645D]">{t('University-scoped enrolments from the academic database. Only offerings within your enrolment-management permissions are shown.', '\u062a\u0633\u062c\u064a\u0644\u0627\u062a \u0627\u0644\u062c\u0627\u0645\u0639\u0629 \u0645\u0646 \u0642\u0627\u0639\u062f\u0629 \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0623\u0643\u0627\u062f\u064a\u0645\u064a\u0629. \u062a\u0638\u0647\u0631 \u0627\u0644\u0645\u0642\u0631\u0631\u0627\u062a \u0627\u0644\u062a\u064a \u062a\u0642\u0639 \u0636\u0645\u0646 \u0635\u0644\u0627\u062d\u064a\u0627\u062a \u0625\u062f\u0627\u0631\u0629 \u0627\u0644\u062a\u0633\u062c\u064a\u0644 \u0627\u0644\u0645\u0645\u0646\u0648\u062d\u0629 \u0644\u0643 \u0641\u0642\u0637.')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate ? <button type="button" onClick={handleOpenCreate} disabled={optionsLoading} className="rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{t('Enrol a student', '\u062a\u0633\u062c\u064a\u0644 \u0637\u0627\u0644\u0628')}</button> : null}
          <button type="button" onClick={refresh} disabled={loading} className="rounded-xl border border-[#E5DCCF] px-4 py-2 text-xs font-bold disabled:opacity-50">{loading ? t('Refreshing...', '\u062c\u0627\u0631\u064d \u0627\u0644\u062a\u062d\u062f\u064a\u062b...') : t('Refresh', '\u062a\u062d\u062f\u064a\u062b')}</button>
        </div>
      </div>
      <ProfileHubNav />
      <RegistrationSetupPanel open={setupOpen} onToggle={() => setSetupOpen((value) => !value)} onChanged={handleSetupChanged} />
      {showCreate ? <form onSubmit={createEnrollment} className="cohort-card space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-base font-bold text-[#302521]">{t('Create registrar enrolment', '\u0625\u0646\u0634\u0627\u0621 \u062a\u0633\u062c\u064a\u0644 \u0627\u0644\u0645\u0633\u062c\u0644')}</h2><p className="text-xs text-[#6E645D]">{t('Choose an active student, an open published offering, and one section of each required type.', '\u0627\u062e\u062a\u0631 \u0637\u0627\u0644\u0628\u064b\u0627 \u0646\u0634\u0637\u064b\u0627 \u0648\u0645\u0642\u0631\u0631\u064b\u0627 \u0645\u0646\u0634\u0648\u0631\u064b\u0627 \u0648\u0645\u0641\u062a\u0648\u062d\u064b\u0627 \u0648\u0634\u0639\u0628\u0629\u064b \u0645\u0646 \u0643\u0644 \u0646\u0648\u0639 \u0645\u0637\u0644\u0648\u0628.')}</p></div><button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-[#E8E3D9] px-3 py-1.5 text-xs font-bold">{t('Close', '\u0625\u063a\u0644\u0627\u0642')}</button></div>
        {optionsLoading && <p role="status" className="text-xs text-[#6E645D]">{t('Loading students and open offerings...', '\u062c\u0627\u0631\u064d \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u0637\u0644\u0627\u0628 \u0648\u0627\u0644\u0645\u0642\u0631\u0631\u0627\u062a \u0627\u0644\u0645\u062a\u0627\u062d\u0629...')}</p>}
        {optionsError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{optionsError}</p>}
        {options && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold text-[#514740]">{t('Student', '\u0627\u0644\u0637\u0627\u0644\u0628')}
              <select required value={studentId} onChange={(event) => setStudentId(event.target.value)} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm"><option value="">{t('Choose a student', '\u0627\u062e\u062a\u0631 \u0637\u0627\u0644\u0628\u064b\u0627')}</option>{options.students.map((student) => <option key={student.id} value={student.id}>{student.name}{student.institutionalId ? ` · ${student.institutionalId}` : ''}</option>)}</select>
            </label>
            <label className="text-xs font-bold text-[#514740]">{t('Published offering', '\u0627\u0644\u0645\u0642\u0631\u0631 \u0627\u0644\u0645\u0646\u0634\u0648\u0631')}
              <select required value={offeringId} onChange={(event) => handleOfferingChange(event.target.value)} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm"><option value="">{t('Choose an offering', '\u0627\u062e\u062a\u0631 \u0645\u0642\u0631\u0631\u064b\u0627')}</option>{options.offerings.map((offering) => <option key={offering.id} value={offering.id}>{offering.courseCode} · {offering.courseTitle} · {offering.term} · {offering.creditHours} {t('credits', '\u0633\u0627\u0639\u0627\u062a')}</option>)}</select>
            </label>
          </div>
          {selectedOffering ? <div className="space-y-3 rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-4">
            <p className="text-xs font-bold text-[#302521]">{selectedOffering.courseCode} · {selectedOffering.courseTitle} · {selectedOffering.creditHours} {t('credit hours', '\u0633\u0627\u0639\u0627\u062a')}</p>
            {sectionKinds.map((kind) => <label key={kind} className="block text-xs font-bold capitalize text-[#514740]">{t(kind === 'lecture' ? 'Lecture section' : kind === 'lab' ? 'Lab section' : 'Tutorial section', kind === 'lecture' ? '\u0634\u0639\u0628\u0629 \u0645\u062d\u0627\u0636\u0631\u0629' : kind === 'lab' ? '\u0634\u0639\u0628\u0629 \u0645\u0639\u0645\u0644' : '\u0634\u0639\u0628\u0629 \u0633\u0643\u0634\u0646')}
              <select required value={sectionIds[kind] || ''} onChange={(event) => setSectionIds((current) => ({ ...current, [kind]: event.target.value }))} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2.5 text-sm"><option value="">{t('Choose a section', '\u0627\u062e\u062a\u0631 \u0634\u0639\u0628\u0629')}</option>{selectedOffering.sections.filter((section) => section.kind === kind).map((section) => <option key={section.id} value={section.id} disabled={section.available !== null && section.available < 1}>{section.code} · {section.available === null ? t('Unlimited seats', '\u0645\u0642\u0627\u0639\u062f \u063a\u064a\u0631 \u0645\u062d\u062f\u0648\u062f\u0629') : `${section.available} ${t('seats available', '\u0645\u0642\u0639\u062f \u0645\u062a\u0627\u062d')}`}</option>)}</select>
              {sectionIds[kind] ? <p className="mt-1 text-[10px] font-normal text-[#6E645D]">{selectedOffering.sections.find((section) => section.id === sectionIds[kind])?.meetings.map((meeting) => `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][meeting.dayOfWeek]} ${meeting.startsAt.slice(0,5)}-${meeting.endsAt.slice(0,5)}`).join(' · ') || t('No meeting time published', '\u0644\u0627 \u064a\u0648\u062c\u062f \u0645\u0648\u0639\u062f \u0645\u0646\u0634\u0648\u0631')}</p> : null}
            </label>)}
            <p className="text-[10px] leading-5 text-[#8A8178]">{t('The server validates active student status, programme eligibility, prerequisites, term credit limits, section capacity and timetable clashes. Full sections cannot be added to the waitlist from this workflow.', '\u064a\u062a\u062d\u0642\u0642 \u0627\u0644\u062e\u0627\u062f\u0645 \u0645\u0646 \u0646\u0634\u0627\u0637 \u0627\u0644\u0637\u0627\u0644\u0628 \u0648\u0623\u0647\u0644\u064a\u0629 \u0627\u0644\u0628\u0631\u0646\u0627\u0645\u062c \u0648\u0627\u0644\u0645\u062a\u0637\u0644\u0628\u0627\u062a \u0627\u0644\u0633\u0627\u0628\u0642\u0629 \u0648\u062d\u062f \u0627\u0644\u0633\u0627\u0639\u0627\u062a \u0648\u0633\u0639\u0629 \u0627\u0644\u0634\u0639\u0628\u0629 \u0648\u062a\u0639\u0627\u0631\u0636 \u0627\u0644\u0645\u0648\u0627\u0639\u064a\u062f. \u0644\u0627 \u064a\u0645\u0643\u0646 \u0625\u0636\u0627\u0641\u0629 \u0627\u0644\u0634\u0639\u0628 \u0627\u0644\u0645\u0643\u062a\u0645\u0644\u0629 \u0625\u0644\u0649 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0627\u0646\u062a\u0638\u0627\u0631 \u0645\u0646 \u0647\u0630\u0627 \u0627\u0644\u0645\u0633\u0627\u0631.')}</p>
          </div> : null}
          {options.offerings.length === 0 && <p className="text-xs text-[#6E645D]">{t('There are no published offerings with an open registration window.', '\u0644\u0627 \u062a\u0648\u062c\u062f \u0645\u0642\u0631\u0631\u0627\u062a \u0645\u0646\u0634\u0648\u0631\u0629 \u0628\u0646\u0627\u0641\u0630\u0629 \u062a\u0633\u062c\u064a\u0644 \u0645\u0641\u062a\u0648\u062d\u0629.')} <button type="button" onClick={openSetup} className="font-bold text-[#B81104] underline underline-offset-2">{t('Open registration setup', 'فتح إعداد التسجيل')}</button></p>}
          <button type="submit" disabled={creating || optionsLoading || !studentId || !selectedOffering || sectionKinds.length !== selectedSectionIds.length} className="rounded-xl bg-[#B81104] px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50">{creating ? t('Creating enrolment...', '\u062c\u0627\u0631\u064d \u0625\u0646\u0634\u0627\u0621 \u0627\u0644\u062a\u0633\u062c\u064a\u0644...') : t('Create enrolment', '\u0625\u0646\u0634\u0627\u0621 \u0627\u0644\u062a\u0633\u062c\u064a\u0644')}</button>
        </>}
      </form> : null}
      <div className="cohort-card space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap gap-2">{filters.map((item) => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={`rounded-full border px-3 py-1.5 text-[11px] font-bold ${filter === item.id ? 'border-[#B81104] bg-[#FFFACD] text-[#B81104]' : 'border-[#E8E3D9] bg-white text-[#6E645D]'}`}>{item.label}</button>)}</div>
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {loading && <p role="status" className="py-5 text-center text-sm text-[#6E645D]">{t('Loading university enrolments...', '\u062c\u0627\u0631\u064d \u062a\u062d\u0645\u064a\u0644 \u062a\u0633\u062c\u064a\u0644\u0627\u062a \u0627\u0644\u062c\u0627\u0645\u0639\u0629...')}</p>}
        {!loading && !error && visible.length === 0 && <p className="py-8 text-center text-sm text-[#6E645D]">{t('No enrolments match this filter in your permitted scope.', '\u0644\u0627 \u062a\u0648\u062c\u062f \u062a\u0633\u062c\u064a\u0644\u0627\u062a \u0645\u0637\u0627\u0628\u0642\u0629 \u0636\u0645\u0646 \u0646\u0637\u0627\u0642 \u0635\u0644\u0627\u062d\u064a\u0627\u062a\u0643.')}</p>}
        {!loading && visible.map((item) => <article key={item.id} className="flex flex-col justify-between gap-3 border-t border-[#E8E3D9] py-4 first:border-0 sm:flex-row sm:items-center">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2"><span className="rounded bg-[#B81104] px-2 py-0.5 text-[11px] font-bold text-[#FFFACD]">{item.courseCode || '\u2014'}</span><strong className="text-sm text-[#302521]">{item.courseTitle || t('Course unavailable', '\u0627\u0644\u0645\u0642\u0631\u0631 \u063a\u064a\u0631 \u0645\u062a\u0627\u062d')}</strong><StatusBadge status={item.status} /></div>
            <p className="text-xs text-[#6E645D]">{item.studentName}{item.institutionalId ? ` \u00b7 ${item.institutionalId}` : ''} · {item.term || t('Term unavailable', '\u0627\u0644\u0641\u0635\u0644 \u063a\u064a\u0631 \u0645\u062a\u0627\u062d')}</p>
            <p className="text-[11px] text-[#8A8178]">{item.sections?.length ? `${t('Sections', '\u0627\u0644\u0634\u064f\u0639\u0628')}: ${item.sections.join(', ')}` : t('No section meetings assigned', '\u0644\u0645 \u064a\u062a\u0645 \u062a\u0639\u064a\u064a\u0646 \u0645\u0648\u0627\u0639\u064a\u062f \u0644\u0644\u0634\u0639\u0628\u0629')} · {item.creditHours ?? '\u2014'} {t('credits', '\u0633\u0627\u0639\u0627\u062a')}</p>
          </div>
          {item.status === 'enrolled' && <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" disabled={busyId === item.id} onClick={() => update(item, 'dropped')} className="rounded-lg border border-[#E8E3D9] px-3 py-1.5 text-xs font-bold text-[#6E645D] disabled:opacity-50">{t('Drop enrolment', '\u062d\u0630\u0641 \u0627\u0644\u062a\u0633\u062c\u064a\u0644')}</button>
            <button type="button" disabled={busyId === item.id} onClick={() => update(item, 'withdrawn')} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-bold text-red-700 disabled:opacity-50">{t('Withdraw', '\u0627\u0646\u0633\u062d\u0627\u0628')}</button>
          </div>}
        </article>)}
        <p className="border-t border-[#E8E3D9] pt-3 text-[11px] leading-5 text-[#8A8178]">{t('This view supports audited drop and withdrawal transitions for active enrolments. Waitlist promotion, new enrolment creation, completion and final academic outcomes remain controlled by their dedicated registrar and academic workflows.', '\u062a\u062f\u0639\u0645 \u0647\u0630\u0647 \u0627\u0644\u0634\u0627\u0634\u0629 \u0625\u062c\u0631\u0627\u0621\u0627\u062a \u0627\u0644\u062d\u0630\u0641 \u0648\u0627\u0644\u0627\u0646\u0633\u062d\u0627\u0628 \u0627\u0644\u0645\u0633\u062c\u0644\u0629 \u0644\u0644\u062a\u0633\u062c\u064a\u0644\u0627\u062a \u0627\u0644\u0646\u0634\u0637\u0629. \u062a\u0638\u0644 \u062a\u0631\u0642\u064a\u0629 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0627\u0646\u062a\u0638\u0627\u0631 \u0648\u0625\u0646\u0634\u0627\u0621 \u062a\u0633\u062c\u064a\u0644 \u062c\u062f\u064a\u062f \u0648\u0625\u0643\u0645\u0627\u0644 \u0627\u0644\u0645\u0642\u0631\u0631 \u0648\u0627\u0644\u0646\u062a\u0627\u0626\u062c \u0627\u0644\u0623\u0643\u0627\u062f\u064a\u0645\u064a\u0629 \u0627\u0644\u0646\u0647\u0627\u0626\u064a\u0629 \u062e\u0627\u0636\u0639\u0629 \u0644\u0645\u0633\u0627\u0631\u0627\u062a \u0627\u0644\u0639\u0645\u0644 \u0627\u0644\u0645\u062e\u0635\u0635\u0629.')}</p>
      </div>
    </section>
  );
}

// Advisor approvals and registrar management view (students use live <StudentRegistration /> above).
function AdviseeRegistration() {
  const { role, lang, t, profile, data, setData, showToast, logAudit } = useCohort();
  const isAdmin = role === 'Administrator';
  const isStaff = role === 'Academic Staff';
  const isReviewer = isAdmin || isStaff;

  const catalog = useMemo(
    () => [...COURSE_CATALOG, ...(data.customOfferings || [])],
    [data.customOfferings]
  );

  const [selectedCode, setSelectedCode] = useState(catalog[2]?.code || COURSE_CATALOG[0].code);
  const [errorMsg, setErrorMsg] = useState('');
  const [staffStatusFilter, setStaffStatusFilter] = useState('All');

  const offering = catalog.find((c) => c.code === selectedCode) || catalog[0];
  const [lectureId, setLectureId] = useState(offering.lectures[0]?.id || '');
  const [labId, setLabId] = useState(offering.labs[0]?.id || '');
  const [sectionId, setSectionId] = useState(offering.sections[0]?.id || '');

  const windowOpen = data.academicCalendar?.registrationWindowOpen !== false;

  const handleCourseSelect = (code) => {
    setSelectedCode(code);
    const next = catalog.find((c) => c.code === code);
    setLectureId(next?.lectures[0]?.id || '');
    setLabId(next?.labs[0]?.id || '');
    setSectionId(next?.sections[0]?.id || '');
    setErrorMsg('');
  };

  const studentRegistrations = useMemo(
    () =>
      data.registrations.filter(
        (r) => !r.studentId || r.studentId === profile.id || r.studentName === profile.name
      ),
    [data.registrations, profile.id, profile.name]
  );

  const activeRegistrations = useMemo(
    () =>
      (isReviewer ? data.registrations : studentRegistrations).filter(
        (r) => r.status !== 'Withdrawn' && r.status !== 'Rejected'
      ),
    [data.registrations, isReviewer, studentRegistrations]
  );

  const totalCredits = useMemo(
    () => activeRegistrations.reduce((sum, r) => sum + (Number(r.credits) || 3), 0),
    [activeRegistrations]
  );

  const selectedSlots = useMemo(() => {
    const lec = offering.lectures.find((x) => x.id === lectureId);
    const lab = offering.labs.find((x) => x.id === labId);
    const sec = offering.sections.find((x) => x.id === sectionId);
    return [
      lec ? { ...lec, canonicalType: 'Lecture' } : null,
      lab ? { ...lab, canonicalType: 'Lab' } : null,
      sec ? { ...sec, canonicalType: 'Section' } : null,
    ]
      .filter(Boolean)
      .map((s) => ({
        courseCode: offering.code,
        courseName: offering.name,
        courseNameAr: offering.nameAr,
        lecturer: offering.lecturer,
        type: s.canonicalType,
        day: s.day,
        start: s.start,
        end: s.end,
        room: s.room || s.label.split(' · ')[2] || 'Hall 101',
        label: s.label,
      }));
  }, [labId, lectureId, offering, sectionId]);

  const liveConflictMessage = useMemo(
    () =>
      validateCourseRegistration({
        offering,
        selectedSlots,
        existingRegistrations: studentRegistrations,
        completedPrerequisites: COMPLETED_PREREQS,
        studentId: profile.id,
      }),
    [offering, profile.id, selectedSlots, studentRegistrations]
  );

  const handleRegister = (e) => {
    e.preventDefault();
    if (!windowOpen && !isAdmin) {
      showToast(t('Registration window is closed by the Registrar.', 'نافذة التسجيل مغلقة حالياً من قبل المسجل.'));
      return;
    }
    const lec = offering.lectures.find((x) => x.id === lectureId);
    const lab = offering.labs.find((x) => x.id === labId);
    const sec = offering.sections.find((x) => x.id === sectionId);

    const validationError = validateCourseRegistration({
      offering,
      selectedSlots,
      existingRegistrations: studentRegistrations,
      completedPrerequisites: COMPLETED_PREREQS,
      studentId: profile.id,
    });

    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setErrorMsg('');
    const regId = `reg-${Date.now()}`;
    const newReg = {
      id: regId,
      studentName: profile.name,
      studentNameAr: profile.nameAr || profile.name,
      studentId: profile.id,
      courseCode: offering.code,
      courseName: offering.name,
      courseNameAr: offering.nameAr,
      credits: offering.credits,
      lecture: lec?.label || '—',
      lab: lab?.label || t('No Lab', 'لا يوجد معمل'),
      section: sec?.label || '—',
      status: 'Pending Advisor',
      slots: selectedSlots,
    };
    const scheduleEntries = selectedSlots.map((slot, idx) => ({
      id: `reg-slot-${regId}-${idx}`,
      courseCode: slot.courseCode,
      courseName: slot.courseName,
      courseNameAr: slot.courseNameAr,
      type: slot.type,
      day: slot.day,
      date: '',
      start: slot.start,
      end: slot.end,
      duration: '90 min',
      lecturer: slot.lecturer || offering.lecturer,
      location: slot.room || 'Hall 101',
      buildingId: String(slot.room || '').includes('S-') ? 'Science' : 'Engineering',
      enrolled: 32,
      forStudent: true,
      forStaff: false,
    }));

    setData((prev) => ({
      ...prev,
      registrations: [...prev.registrations, newReg],
      schedule: [...prev.schedule, ...scheduleEntries],
    }));
    showToast(t(`${offering.code} added to registration & weekly timetable.`, `تمت إضافة ${offering.code} للتسجيل والجدول الأسبوعي.`));
  };

  const removeRegistration = (id) => {
    setData((prev) => ({
      ...prev,
      registrations: prev.registrations.filter(
        (r) => !(r.id === id && (isAdmin || !r.studentId || r.studentId === profile.id))
      ),
      schedule: prev.schedule.filter((s) => !String(s.id).startsWith(`reg-slot-${id}-`)),
    }));
    if (isAdmin) {
      logAudit('Registration Removed', id, 'Registrar removed registration record and synced timetable.');
    }
    showToast(t('Course removed from registration.', 'تم حذف المقرر من التسجيل.'));
  };

  const approveRegistration = (id, nextStatus, overrideNote = '') => {
    const target = data.registrations.find((r) => r.id === id);
    setData((prev) => {
      const nextRegs = prev.registrations.map((r) =>
        r.id === id ? { ...r, status: nextStatus, ...(overrideNote ? { overrideNote } : {}) } : r
      );
      let nextSchedule = prev.schedule;
      if ((nextStatus === 'Rejected' || nextStatus === 'Withdrawn') && id) {
        nextSchedule = prev.schedule.filter((s) => !String(s.id).startsWith(`reg-slot-${id}-`));
      }
      return {
        ...prev,
        registrations: nextRegs,
        schedule: nextSchedule,
      };
    });
    if (isAdmin && target) {
      logAudit(
        overrideNote ? 'Registrar Override' : `Registration ${nextStatus}`,
        `${target.courseCode} · ${target.studentId || target.studentName}`,
        overrideNote || `Set registration status to ${nextStatus}.`
      );
    }
    showToast(t(`Registration ${nextStatus}.`, `تم تحديث التسجيل إلى ${nextStatus}.`));
  };

  const handleToggleRegistrationWindow = () => {
    const nextOpen = !windowOpen;
    setData((prev) => ({
      ...prev,
      academicCalendar: {
        ...(prev.academicCalendar || {}),
        registrationWindowOpen: nextOpen,
      },
    }));
    logAudit(
      nextOpen ? 'Registration Window Opened' : 'Registration Window Closed',
      'Fall 2026',
      `Registrar toggled student registration portal to ${nextOpen ? 'Open' : 'Closed'}.`
    );
    showToast(
      nextOpen
        ? t('Registration window opened for students.', 'تم فتح نافذة تسجيل المقررات للطلاب.')
        : t('Registration window closed by Registrar.', 'تم إغلاق نافذة التسجيل بواسطة المسجل.')
    );
  };

  const handleApproveAllPending = () => {
    const pendingCount = data.registrations.filter((r) => r.status === 'Pending Advisor').length;
    if (!pendingCount) {
      showToast(t('No pending registrations to approve.', 'لا توجد تسجيلات معلقة للاعتماد.'));
      return;
    }
    setData((prev) => ({
      ...prev,
      registrations: prev.registrations.map((r) =>
        r.status === 'Pending Advisor' ? { ...r, status: 'Approved' } : r
      ),
    }));
    if (isAdmin) {
      logAudit('Bulk Enrolment Approval', `${pendingCount} pending`, 'Approved all pending registrations.');
    }
    showToast(
      t(
        `Approved ${pendingCount} pending course registration(s).`,
        `تم اعتماد ${pendingCount} تسجيلات معلقة.`
      )
    );
  };

  const visibleRegistrations = useMemo(() => {
    if (!isReviewer) return studentRegistrations;
    if (staffStatusFilter === 'All') return data.registrations;
    return data.registrations.filter((r) => r.status === staffStatusFilter);
  }, [data.registrations, isReviewer, staffStatusFilter, studentRegistrations]);

  const loadPercent = Math.min(100, Math.round((activeRegistrations.length / 7) * 100));
  const prereqSatisfied =
    !offering.prerequisite || COMPLETED_PREREQS.includes(offering.prerequisite);

  return (
    <section className="page-enter space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-bold tracking-widest text-[#6E645D] uppercase">
            {t('COURSE REGISTRATION · MAX 7 COURSES', 'تسجيل المقررات · بحد أقصى ٧ مقررات')}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#302521] sm:text-3xl">
            {isAdmin
              ? t('Registrar Enrolments, Overrides & Waitlists', 'إدارة التسجيل والاستثناءات وقوائم الانتظار')
              : isStaff
                ? t('Advisee Registration Approvals & Sections', 'اعتماد تسجيل الطلاب والشُعب')
                : t('Course Registration (Lecture / Lab / Section)', 'تسجيل المقررات (محاضرة / معمل / سكشن)')}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin ? (
            <button
              type="button"
              role="switch"
              aria-checked={windowOpen}
              onClick={handleToggleRegistrationWindow}
              className={`min-h-[40px] rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                windowOpen
                  ? 'border-[#16845B]/40 bg-[#E8F5EC] text-[#16845B]'
                  : 'border-[#C93636]/40 bg-[#FFE9E5] text-[#9E1C0E]'
              }`}
            >
              {windowOpen
                ? t('Registration Window: OPEN (Click to Close)', 'نافذة التسجيل: مفتوحة (اضغط للإغلاق)')
                : t('Registration Window: CLOSED (Click to Open)', 'نافذة التسجيل: مغلقة (اضغط للفتح)')}
            </button>
          ) : null}
          <div className="rounded-xl border border-[#E9DBA9] bg-[#FFFACD] px-4 py-2 text-xs font-bold text-[#B81104] tabular-nums">
            {isReviewer
              ? `${activeRegistrations.length} ${t('Active Term Enrolments', 'تسجيل نشط بالفصل')}`
              : `${activeRegistrations.length} / 7 ${t('Courses Registered', 'مقررات مسجلة')} · ${totalCredits}/21 Cr`}
          </div>
        </div>
      </div>

      <ProfileHubNav />

      {/* Registration Load & Prerequisite Summary Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="cohort-card p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-[#6E645D]">
            <span>{t('Course Load Cap', 'الحد الأقصى للمقررات')}</span>
            <span className="text-[#B81104] tabular-nums">{activeRegistrations.length} / 7 Max</span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={loadPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2.5 w-full rounded-full bg-[#EFECE5] overflow-hidden"
          >
            <div className="h-full rounded-full bg-[#B81104]" style={{ width: `${loadPercent}%` }} />
          </div>
        </div>

        <div className="cohort-card p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-[#6E645D]">
            <span>{t('Credit Hours Registered', 'الساعات المعتمدة المسجلة')}</span>
            <span className="text-[#302521] tabular-nums">{totalCredits} / 21 Cr Max</span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={Math.min(100, Math.round((totalCredits / 21) * 100))}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2.5 w-full rounded-full bg-[#EFECE5] overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-[#16845B]"
              style={{ width: `${Math.min(100, Math.round((totalCredits / 21) * 100))}%` }}
            />
          </div>
        </div>

        <div className="cohort-card p-4 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#6E645D]">
            <BookCheck className="h-4 w-4 text-[#16845B]" aria-hidden="true" />
            <span>{t('Completed Prerequisites', 'المتطلبات السابقة المكتملة')}</span>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {COMPLETED_PREREQS.map((code) => (
              <span
                key={code}
                className="rounded-md bg-[#E8F5EC] px-2 py-0.5 text-[11px] font-bold text-[#16845B]"
              >
                {code} ✓
              </span>
            ))}
          </div>
        </div>
      </div>

      {!isReviewer ? (
        <form onSubmit={handleRegister} className="cohort-card p-6 space-y-4">
          {!windowOpen ? (
            <div className="rounded-xl border border-[#C93636]/30 bg-[#FFE9E5] px-4 py-2.5 text-xs font-bold text-[#9E1C0E]">
              {t(
                'The Registration & Add/Drop Window is currently closed by the Registrar.',
                'نافذة التسجيل والحذف والإضافة مغلقة حالياً من قبل مسجل الجامعة.'
              )}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-[#B81104]" aria-hidden="true" />
              <h2 className="text-base font-bold text-[#302521]">
                {t('Add Course with Lecture, Lab & Section', 'إضافة مقرر مع اختيار المحاضرة والمعمل والسكشن')}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#6E645D]">
                {t('Lecturer:', 'المحاضر:')} <strong className="text-[#302521]">{offering.lecturer}</strong>
              </span>
              {offering.prerequisite ? (
                <span
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                    prereqSatisfied
                      ? 'bg-[#E8F5EC] text-[#16845B]'
                      : 'bg-[#FFE9E5] text-[#9E1C0E]'
                  }`}
                >
                  {t('Prerequisite:', 'المتطلب:')} {offering.prerequisite}{' '}
                  {prereqSatisfied ? t('✓ Completed', '✓ مكتمل') : t('Missing', 'غير مكتمل')}
                </span>
              ) : (
                <span className="rounded-lg bg-[#FCFBF6] border border-[#E8E3D9] px-2.5 py-1 text-[11px] font-semibold text-[#6E645D]">
                  {t('No Prerequisite Required', 'لا يوجد متطلب سابق')}
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="reg-course" className="block text-xs font-semibold text-[#302521] mb-1">
                {t('Course', 'المقرر')}
              </label>
              <select
                id="reg-course"
                value={selectedCode}
                onChange={(e) => handleCourseSelect(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#D6CFC1] bg-white px-3 text-xs font-semibold text-[#302521]"
              >
                {catalog.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {lang === 'ar' ? c.nameAr : c.name} ({c.credits} Cr)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="reg-lecture" className="block text-xs font-semibold text-[#302521] mb-1">
                {t('Lecture Group', 'مجموعة المحاضرة')}
              </label>
              <select
                id="reg-lecture"
                value={lectureId}
                onChange={(e) => setLectureId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#D6CFC1] bg-white px-3 text-xs text-[#302521]"
              >
                {offering.lectures.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="reg-lab" className="block text-xs font-semibold text-[#302521] mb-1">
                {t('Lab Session', 'المعمل')}
              </label>
              <select
                id="reg-lab"
                value={labId}
                onChange={(e) => setLabId(e.target.value)}
                disabled={offering.labs.length === 0}
                className="w-full min-h-[42px] rounded-xl border border-[#D6CFC1] bg-white px-3 text-xs text-[#302521] disabled:bg-[#F2F0EB]"
              >
                {offering.labs.length === 0 ? (
                  <option value="">{t('No Lab Required', 'لا يوجد معمل لهذا المقرر')}</option>
                ) : (
                  offering.labs.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label htmlFor="reg-section" className="block text-xs font-semibold text-[#302521] mb-1">
                {t('Tutorial Section', 'السكشن')}
              </label>
              <select
                id="reg-section"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#D6CFC1] bg-white px-3 text-xs text-[#302521]"
              >
                {offering.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Live Selected Slots Preview */}
          <div className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-[#302521]">
                <Clock className="h-3.5 w-3.5 text-[#B81104]" aria-hidden="true" />
                <span>{t('Selected Component Slots Preview', 'معاينة مواعيد المكونات المختارة')}</span>
              </span>
              {liveConflictMessage ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9E1C0E]">
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{liveConflictMessage}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#16845B]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('No schedule clash detected', 'لا يوجد تعارض في المواعيد')}</span>
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {selectedSlots.map((slot) => (
                <span
                  key={slot.label}
                  className="rounded-lg border border-[#E8E3D9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#302521]"
                >
                  {slot.label}
                </span>
              ))}
            </div>
          </div>

          {errorMsg ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-[#C93636]/30 bg-[#FFE9E5] px-4 py-3 text-xs font-semibold text-[#9E1C0E]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={!windowOpen}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#B81104] px-5 py-2 text-xs font-bold text-white hover:bg-[#940E03] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>{t('Register Course', 'تسجيل المقرر')}</span>
          </button>
        </form>
      ) : null}

      <div className="cohort-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[#302521]">
            {isReviewer
              ? t('Student Course Registration Queue', 'قائمة طلبات تسجيل الطلاب')
              : t('Current Registered Schedule', 'المقررات المسجلة حاليًا')}
          </h2>

          {isReviewer ? (
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'All', label: t('All', 'الكل') },
                { id: 'Pending Advisor', label: t('Pending Advisor', 'بانتظار المرشد') },
                { id: 'Approved', label: t('Approved', 'معتمد') },
                { id: 'Waitlisted', label: t('Waitlisted', 'قائمة الانتظار') },
                { id: 'Rejected', label: t('Rejected', 'مرفوض') },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  aria-pressed={staffStatusFilter === st.id}
                  onClick={() => setStaffStatusFilter(st.id)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                    staffStatusFilter === st.id
                      ? 'border-[#B81104] bg-[#FFFACD] text-[#B81104]'
                      : 'border-[#E8E3D9] bg-white text-[#6E645D]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
              <button
                type="button"
                onClick={handleApproveAllPending}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#16845B] px-3.5 py-1.5 text-xs font-bold text-white hover:opacity-95"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('Approve All Pending', 'اعتماد الكل')}</span>
              </button>
            </div>
          ) : null}
        </div>

        <div className="divide-y divide-[#E8E3D9]">
          {visibleRegistrations.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#6E645D]">
              {t('No registration entries in this filter.', 'لا توجد مقررات ضمن هذا التصنيف.')}
            </p>
          ) : (
            visibleRegistrations.map((reg) => (
              <div
                key={reg.id}
                className="flex flex-col justify-between gap-3 py-4 first:pt-1 last:pb-1 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-[#B81104] px-2 py-0.5 text-[11px] font-bold text-[#FFFACD]">
                      {reg.courseCode}
                    </span>
                    <h3 className="text-sm font-bold text-[#302521]">
                      {lang === 'ar' && reg.courseNameAr ? reg.courseNameAr : reg.courseName}
                    </h3>
                    <span className="text-[11px] font-semibold text-[#6E645D] tabular-nums">
                      ({reg.credits || 3} {t('Cr', 'ساعة')})
                    </span>
                    <StatusBadge status={reg.status} />
                    {isReviewer && reg.studentName ? (
                      <span className="rounded-md bg-[#FCFBF6] border border-[#E8E3D9] px-2 py-0.5 text-[11px] font-semibold text-[#302521]">
                        {lang === 'ar' && reg.studentNameAr ? reg.studentNameAr : reg.studentName}
                        {reg.studentId ? ` · ${reg.studentId}` : ''}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-[#6E645D]">
                    {reg.lecture} · {reg.lab} · {reg.section}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isReviewer ? (
                    <>
                      <button
                        type="button"
                        disabled={reg.status === 'Approved'}
                        onClick={() => approveRegistration(reg.id, 'Approved')}
                        className="rounded-lg bg-[#16845B] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
                      >
                        {t('Approve', 'اعتماد')}
                      </button>
                      {isAdmin ? (
                        <button
                          type="button"
                          onClick={() =>
                            approveRegistration(
                              reg.id,
                              'Approved',
                              'Registrar prerequisite/cap override'
                            )
                          }
                          className="rounded-lg border border-[#E9DBA9] bg-[#FFFACD] px-2.5 py-1.5 text-xs font-bold text-[#960D03]"
                        >
                          {t('Override Approve', 'اعتماد استثنائي')}
                        </button>
                      ) : null}
                      {isAdmin && reg.status !== 'Waitlisted' ? (
                        <button
                          type="button"
                          onClick={() => approveRegistration(reg.id, 'Waitlisted')}
                          className="rounded-lg border border-[#E8E3D9] bg-white px-2.5 py-1.5 text-xs font-bold text-[#6E645D]"
                        >
                          {t('Waitlist', 'قائمة انتظار')}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={reg.status === 'Rejected'}
                        onClick={() => approveRegistration(reg.id, 'Rejected')}
                        className="rounded-lg border border-[#C93636]/40 px-3 py-1.5 text-xs font-bold text-[#C93636] disabled:opacity-40"
                      >
                        {t('Reject', 'رفض')}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => removeRegistration(reg.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E8E3D9] px-3 py-1.5 text-xs font-semibold text-[#C93636] hover:bg-[#FFE9E5]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('Drop', 'حذف')}</span>
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

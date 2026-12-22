import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  MapPin,
  Megaphone,
  Plus,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { useCohort } from '../../context/CohortContext';
import { StatusBadge } from '../common/StatusBadge';
import { NoCourses } from '../common/NoCourses';
import { barWidth, pct, seats, utilisation } from '../../lib/format';
import { latestCumulativeGpa, toOverviewEvents } from '../../lib/liveData';
import { effectiveAiGovernance } from '../../lib/governanceDefaults';

const SLOT_ISO_DATES = {
  'Tue Nov 17': '2026-11-17',
  'Wed Nov 18': '2026-11-18',
  'Thu Nov 19': '2026-11-19',
  'Sun Nov 22': '2026-11-22',
};

const STAFF_APPOINTMENT_TARGETS = [
  { name: 'Dr. Leila Hassan', roleLabel: 'Academic Advisor', location: 'Eng Bldg · Room B-201' },
  { name: 'Dr. Michael Tan', roleLabel: 'CS201 Lecturer', location: 'Eng Bldg · Room B-214' },
  { name: 'Dr. Sarah Kim', roleLabel: 'CS305 Lecturer', location: 'Eng Bldg · Room B-219' },
  { name: 'Eng. Kareem Adel', roleLabel: 'CS201 Teaching Assistant', location: 'TA Wing · Room C-108' },
];

function AnnouncementFeedLoader() {
  const { api, setData } = useCohort();
  useEffect(() => {
    let active = true;
    api.announcements().then((rows) => {
      if (!active) return;
      setData((prev) => ({ ...prev, announcements: rows.map((row) => ({ id: row.id, title: row.title, titleAr: row.title, body: row.body, audience: row.audience, course: row.audience === 'tenant' ? 'All Campus' : (row.role_key === 'student' ? 'Students' : row.role_key === 'instructor' ? 'Instructor role' : row.role_key), date: new Date(row.publish_at).toISOString().slice(0, 10) })) }));
    }).catch(() => {});
    return () => { active = false; };
  }, [api, setData]);
  return null;
}

function AdminDashboardView() {
  const { lang, t, profile, data, setData, navigate, showToast, logAudit, updatePetitionStatus, api } =
    useCohort();
  const firstName = (lang === 'ar' && profile?.nameAr ? profile.nameAr : profile?.name || 'Elena').split(' ')[0];

  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeAudience, setNoticeAudience] = useState('All Campus');
  const [noticeBody, setNoticeBody] = useState('');
  const [isEmergency, setIsEmergency] = useState(false);
  const [liveDashboardLoading, setLiveDashboardLoading] = useState(true);
  const [liveDashboardError, setLiveDashboardError] = useState('');

  const directoryUsers = useMemo(() => data.directoryUsers || [], [data.directoryUsers]);
  const seatSummary = useMemo(() => {
    const enrolled = (data.courses || []).reduce((sum, c) => sum + (Number(c.enrolled) || 0), 0);
    const capacity = (data.courses || []).reduce((sum, c) => sum + (Number(c.capacity) || 0), 0);
    const pct = capacity > 0 ? Math.round((enrolled / capacity) * 100) : 0;
    return { enrolled, capacity, pct };
  }, [data.courses]);

  const pendingPetitions = useMemo(
    () => (data.petitions || []).filter((p) => !['Approved', 'Rejected', 'Resolved'].includes(p.status)),
    [data.petitions]
  );
  const pendingRegistrations = useMemo(
    () => (data.registrations || []).filter((r) => ['Pending Advisor', 'Waitlisted'].includes(r.status)),
    [data.registrations]
  );
  const openTickets = useMemo(
    () => (data.supportTickets || []).filter((tk) => !['Resolved', 'Closed'].includes(tk.status)),
    [data.supportTickets]
  );

  const pendingTotal = pendingPetitions.length + pendingRegistrations.length + openTickets.length;

  useEffect(() => {
    let active = true;
    setLiveDashboardLoading(true);
    setLiveDashboardError('');
    setData((previous) => ({
      ...previous, directoryUsers: [], departments: [], courses: [], petitions: [],
      registrations: [], supportTickets: [], regulations: [], aiGovernance: {},
      academicCalendar: { milestones: [], registrationWindowOpen: null },
    }));
    const load = async () => {
      const results = await Promise.allSettled([
        api.adminDirectory(), api.adminAcademicStructure(), api.adminSupportTickets(),
        api.adminPetitions(), api.adminEnrollments(), api.adminGovernance(),
      ]);
      if (!active) return;
      const next = {};
      const failures = [];
      const [directory, structure, tickets, petitions, enrollments, governance] = results;
      if (directory.status === 'fulfilled') next.directoryUsers = directory.value.users || [];
      else failures.push('directory');
      if (structure.status === 'fulfilled') {
        next.departments = structure.value.departments || [];
        next.courses = (structure.value.courses || []).map((course) => ({
          ...course, status: course.active ? 'Active' : 'Inactive',
          capacity: Number(course.capacity) || 0, enrolled: Number(course.enrolled) || 0,
        }));
      } else failures.push('academic structure');
      if (tickets.status === 'fulfilled') {
        const statusLabels = { open: 'Open', in_progress: 'In Progress', waiting_on_requester: 'Waiting on Requester', escalated: 'Escalated', resolved: 'Resolved', closed: 'Closed' };
        next.supportTickets = (tickets.value.tickets || []).map((ticket) => ({
          ...ticket, status: statusLabels[ticket.status] || ticket.status,
        }));
      } else failures.push('support tickets');
      if (petitions.status === 'fulfilled') {
        const statusLabels = { submitted: 'Submitted', under_review: 'Under Review', needs_information: 'Needs Information', approved: 'Approved', rejected: 'Rejected', resolved: 'Resolved' };
        next.petitions = (petitions.value.petitions || []).map((petition) => ({
          ...petition, status: statusLabels[petition.status] || petition.status,
        }));
      } else failures.push('petitions');
      if (enrollments.status === 'fulfilled') {
        const statusLabels = { enrolled: 'Enrolled', waitlisted: 'Waitlisted', pending: 'Pending Advisor', completed: 'Completed', dropped: 'Dropped', withdrawn: 'Withdrawn' };
        next.registrations = (enrollments.value.enrollments || []).map((enrollment) => ({
          ...enrollment, studentName: enrollment.studentName, status: statusLabels[enrollment.status] || enrollment.status,
        }));
      } else failures.push('enrolments');
      if (governance.status === 'fulfilled') {
        const saved = governance.value.governance || {};
        next.regulations = Array.isArray(saved.regulations) ? saved.regulations : [];
        next.aiGovernance = saved.aiGovernance || {};
      } else failures.push('governance settings');
      setData((previous) => ({ ...previous, ...next }));
      setLiveDashboardError(failures.length ? `Some live administrator data is unavailable: ${failures.join(', ')}.` : '');
      setLiveDashboardLoading(false);
    };
    load().catch((error) => {
      if (active) {
        setLiveDashboardError(error?.message || 'Administrator data could not be loaded.');
        setLiveDashboardLoading(false);
      }
    });
    return () => { active = false; };
  }, [api, setData]);

  const aiBudget = effectiveAiGovernance(data.aiGovernance);
  const aiBudgetSaved = data.aiGovernance?.monthlyBudgetUsd != null;
  const publishedPolicyCount = (data.regulations || []).filter((item) => item.status === 'Published').length;

  const openEnrollmentManagement = () => navigate('admin-directory');

  const handleQuickBroadcast = async (e) => {
    e.preventDefault();
    if (!noticeTitle.trim() || !noticeBody.trim()) {
      showToast(t('Enter broadcast title and message.', 'Enter broadcast title and message.'));
      return;
    }
    try {
      const published = isEmergency
        ? await api.issueEmergencyAlert({ title: noticeTitle.trim(), body: noticeBody.trim(), severity: 'emergency' })
        : await api.publishAnnouncement({ title: noticeTitle.trim(), body: noticeBody.trim(), audience: noticeAudience === 'All Campus' ? 'tenant' : 'role', ...(noticeAudience === 'All Campus' ? {} : { roleKey: noticeAudience === 'Student' ? 'student' : 'instructor' }), priority: 'normal' });
      if (!isEmergency) {
        const annItem = { id: published.id, title: published.title, titleAr: published.title, audience: noticeAudience, course: 'All Campus', date: new Date(published.publish_at).toISOString().slice(0, 10), body: published.body };
        setData((prev) => ({ ...prev, announcements: [annItem, ...(prev.announcements || [])] }));
      }
      logAudit(isEmergency ? 'Emergency Alert Issued' : 'Campus Announcement', noticeAudience, noticeTitle.trim());
      setNoticeTitle(''); setNoticeBody(''); setIsEmergency(false); setBroadcastOpen(false);
      showToast(isEmergency ? t('Emergency alert delivered to active university accounts.', 'تم إرسال تنبيه الطوارئ إلى الحسابات الجامعية النشطة.') : t('Institutional notice published across Cohort.', 'Institutional notice published across Cohort.'));
    } catch (error) {
      showToast(error?.message || t('Announcement could not be published.', 'Announcement could not be published.'));
    }
  };

  const milestones = data.academicCalendar?.milestones || [];

  if (liveDashboardLoading) {
    return (
      <section className="page-enter space-y-4">
        <AnnouncementFeedLoader />
        <p role="status" className="text-sm text-[#6E645D]">{t('Loading live university records…', 'جارٍ تحميل سجلات الجامعة المباشرة…')}</p>
      </section>
    );
  }

  return (
    <section className="page-enter space-y-6">
      <AnnouncementFeedLoader />
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-bold tracking-widest text-[#6E645D] uppercase">
            {t('COHORT / ADMINISTRATOR EXECUTIVE PORTAL', 'COHORT / بوابة الإدارة الجامعية والتسجيل')}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#302521] sm:text-3xl">
            {t(`Executive Command Center · ${firstName}`, `مركز القيادة الإدارية · ${firstName}`)}
          </h1>
          <p className="mt-1 text-sm text-[#6E645D]">
            {t(
              'Institutional directory, course capacities, enrolments, escalations, and AI governance in one unified desk.',
              'الدليل الجامعي وسعة القاعات والتسجيل والالتماسات وحوكمة الذكاء الاصطناعي في مكان واحد.'
            )}
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-xl border border-[#E8E3D9] bg-white px-3.5 py-2 text-xs font-semibold text-[#302521]">
          <Calendar className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
          <span>{t('Live academic records', 'Live academic records')}</span>
        </div>
      </div>

      {liveDashboardError ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{liveDashboardError}</p> : null}
      {liveDashboardLoading ? <p role="status" className="text-xs text-[#6E645D]">Loading live university records...</p> : null}

      {/* Hero Callout */}
      <div className="cohort-hero rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6 md:flex-row md:items-center">
        <div className="space-y-3 max-w-xl">
          <span className="inline-block rounded-md bg-white/15 px-2.5 py-1 text-[10px] font-bold tracking-widest uppercase text-[#FFFACD]">
            {t('UNIVERSITY OPERATIONS · LIVE', 'UNIVERSITY OPERATIONS · LIVE')}
          </span>
          <h2 className="text-2xl font-bold leading-snug sm:text-3xl">
            {t(
              'Operational readiness across faculties, sections & student escalations.',
              'الجاهزية التشغيلية عبر الكليات والشعب الدراسية وطلبات الطلاب.'
            )}
          </h2>
          <p className="text-xs leading-relaxed text-[#FFFACD]/90 sm:text-sm">
            {t(
              `${pendingTotal} queue items awaiting review - ${publishedPolicyCount} published university policy entries.`,
              `${pendingTotal} queue items await review - ${publishedPolicyCount} published policy entries.`
            )}
          </p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setBroadcastOpen((v) => !v)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#FFFACD] px-4 py-2 text-xs font-bold text-[#B81104] transition hover:bg-[#FFF2B5]"
            >
              <Megaphone className="h-4 w-4" aria-hidden="true" />
              <span>{broadcastOpen ? t('Close Composer', 'إغلاق الإعلان') : t('+ Broadcast Notice', '+ نشر تعميم جامعي')}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('admin-governance')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#FFFACD]/50 px-4 py-2 text-xs font-bold text-[#FFFACD] transition hover:bg-white/10"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{t('Open Governance Queue', 'فتح مركز الحوكمة')}</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Admin Quick Actions */}
        <div className="rounded-2xl border border-[#FFFACD]/25 bg-white/10 p-4 text-xs space-y-2 md:min-w-[270px]">
          <p className="font-bold text-[#FFFACD] uppercase tracking-wider text-[10px]">
            {t('Registrar Quick Actions', 'إجراءات الإدارة السريعة')}
          </p>
          <button
            type="button"
            onClick={() => navigate('admin-directory')}
            className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-start font-semibold text-white hover:bg-white/20"
          >
            <span>{t('Users, Faculties & Catalog', 'المستخدمون والأقسام والمقررات')}</span>
            <Users className="h-4 w-4 text-[#FFFACD]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => navigate('registration')}
            className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-start font-semibold text-white hover:bg-white/20"
          >
            <span>{t('Enrolments & Overrides', 'التسجيل والاستثناءات')}</span>
            <ClipboardCheck className="h-4 w-4 text-[#FFFACD]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => navigate('admin-governance')}
            className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-start font-semibold text-white hover:bg-white/20"
          >
            <span>{t('AI Governance Controls', 'AI Governance Controls')}</span>
            <Sparkles className="h-4 w-4 text-[#FFFACD]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Inline Broadcast Composer */}
      {broadcastOpen ? (
        <form onSubmit={handleQuickBroadcast} className="cohort-card p-5 space-y-3 border-[#B81104]/30">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[#302521]">
              {t('Publish Institutional Broadcast', 'نشر تعميم أو تنبيه جامعي')}
            </h3>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#9E1C0E]">
              <input
                type="checkbox"
                checked={isEmergency}
                onChange={(e) => { setIsEmergency(e.target.checked); if (e.target.checked) setNoticeAudience('All Campus'); }}
                className="h-4 w-4 accent-[#B81104]"
              />
              <span>{t('Priority Alert Banner', 'تنبيه عاجل')}</span>
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={noticeTitle}
              onChange={(e) => setNoticeTitle(e.target.value)}
              maxLength={140}
              placeholder={t('Notice headline (e.g., Midterm Seating Published)', 'عنوان التعميم...')}
              aria-label={t('Broadcast headline', 'عنوان التعميم')}
              className="sm:col-span-2 rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] px-3 py-2 text-xs text-[#302521]"
            />
            <select
              value={noticeAudience}
              disabled={isEmergency}
              onChange={(e) => setNoticeAudience(e.target.value)}
              aria-label={t('Target audience', 'الجمهور المستهدف')}
              className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] px-3 py-2 text-xs font-semibold text-[#302521]"
            >
              <option value="All Campus">{t('All Campus', 'الجميع')}</option>
              <option value="Student">{t('Students Only', 'الطلاب فقط')}</option>
              <option value="Academic Staff">{t('Instructor role only', 'هيئة التدريس فقط')}</option>
            </select>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={noticeBody}
              onChange={(e) => setNoticeBody(e.target.value)}
              maxLength={400}
              placeholder={t('Official details and effective dates...', 'التفاصيل الرسمية وتواريخ السريان...')}
              aria-label={t('Broadcast details', 'تفاصيل التعميم')}
              className="flex-1 rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] px-3 py-2 text-xs text-[#302521]"
            />
            <button
              type="submit"
              className="min-h-[40px] rounded-xl bg-[#B81104] px-5 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03]"
            >
              {t('Broadcast Now', 'نشر الآن')}
            </button>
          </div>
        </form>
      ) : null}

      {/* 4 Bento KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => navigate('admin-directory')}
          className="cohort-card p-5 text-start transition hover:border-[#B81104]/50"
        >
          <span className="text-xs font-semibold text-[#6E645D]">
            {t('Campus Directory Accounts', 'الحسابات الجامعية النشطة')}
          </span>
          <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">
            {directoryUsers.length}
          </p>
          <span className="mt-1 block text-xs font-semibold text-[#16845B]">
            {t(`${(data.departments || []).length} Departments active →`, `${(data.departments || []).length} أقسام علمية نشطة ←`)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('academic-affairs')}
          className="cohort-card p-5 text-start transition hover:border-[#B81104]/50"
        >
          <span className="text-xs font-semibold text-[#6E645D]">
            {t('Term Seat Capacity Fill', 'نسبة إشغال المقاعد')}
          </span>
          <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">
            {seatSummary.capacity > 0 ? `${seatSummary.pct}%` : '—'}
          </p>
          <span className="mt-1 block text-xs font-semibold text-[#6E645D] tabular-nums">
            {seatSummary.capacity > 0
              ? `${seatSummary.enrolled} / ${seatSummary.capacity} ${t('seats filled →', 'مقعد مشغول ←')}`
              : t(`${seatSummary.enrolled} enrolled · no section capacities set →`, `${seatSummary.enrolled} مسجل · لم تُحدد سعة الشعب ←`)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('admin-governance')}
          className="cohort-card p-5 text-start transition hover:border-[#B81104]/50"
        >
          <span className="text-xs font-semibold text-[#6E645D]">
            {t('Pending Governance Queue', 'قائمة المراجعة والاعتماد')}
          </span>
          <p className="mt-2 text-3xl font-extrabold text-[#B81104] tabular-nums">
            {pendingTotal}
          </p>
          <span className="mt-1 block text-xs font-semibold text-[#6E645D]">
            {t(
              `${pendingPetitions.length} petitions · ${pendingRegistrations.length} reg · ${openTickets.length} tickets`,
              `${pendingPetitions.length} التماسات · ${pendingRegistrations.length} تسجيل · ${openTickets.length} تذاكر`
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('admin-governance')}
          className="cohort-card p-5 text-start transition hover:border-[#B81104]/50"
        >
          <span className="text-xs font-semibold text-[#6E645D]">
            {t('Monthly AI Budget Cap', 'استهلاك ميزانية الذكاء الاصطناعي')}
          </span>
          <p className="mt-2 text-3xl font-extrabold text-[#16845B] tabular-nums">
            ${aiBudget.monthlyBudgetUsd}
          </p>
          <span className="mt-1 block text-xs font-semibold text-[#6E645D] tabular-nums">
            {aiBudgetSaved
              ? t('Configured cap · usage not metered', 'حد مُعتمد · الاستهلاك غير مُقاس')
              : t('Default cap · usage not metered', 'الحد الافتراضي · الاستهلاك غير مُقاس')}
          </span>
        </button>
      </div>

      {/* Main 2-Column Operational Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 8 cols: Urgent Triage Queue & Department Seat Utilization */}
        <div className="space-y-6 lg:col-span-8">
          <div className="cohort-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#302521]">
                  {t('Urgent Triage & Escalation Queue', 'قائمة الفرز السريع والقرارات المعلقة')}
                </h2>
                <p className="text-xs text-[#6E645D]">
                  {t(
                    'Approve pending enrolments, petitions, and support escalations directly or open Governance.',
                    'اعتمد التسجيل والالتماسات المعلقة مباشرة أو افتح لوحة الحوكمة الكاملة.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('admin-governance')}
                className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] px-3 py-1.5 text-xs font-bold text-[#B81104] hover:border-[#B81104]"
              >
                {t('All Requests →', 'كل الطلبات ←')}
              </button>
            </div>

            <div className="space-y-3">
              {pendingPetitions.map((pet) => (
                <div
                  key={pet.id}
                  className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#FFFACD] px-2 py-0.5 text-[10px] font-bold text-[#960D03]">
                        {t('Petition', 'التماس')}
                      </span>
                      <StatusBadge status={pet.status} />
                      <span className="text-xs font-bold text-[#302521]">
                        {lang === 'ar' ? pet.studentAr || pet.student : pet.student} ·{' '}
                        {lang === 'ar' ? pet.typeAr : pet.type}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#6E645D]">{pet.detail}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => updatePetitionStatus(pet.id, 'Approved')}
                      className="min-h-[36px] rounded-lg bg-[#16845B] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
                    >
                      {t('Approve', 'اعتماد')}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('admin-governance')}
                      className="min-h-[36px] rounded-lg border border-[#E8E3D9] bg-white px-3 py-1.5 text-xs font-bold text-[#302521] hover:border-[#B81104]"
                    >
                      {t('Inspect', 'فحص')}
                    </button>
                  </div>
                </div>
              ))}

              {pendingRegistrations.map((reg) => (
                <div
                  key={reg.id}
                  className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#FFFACD] px-2 py-0.5 text-[10px] font-bold text-[#960D03]">
                        {t('Enrolment', 'تسجيل مقرر')}
                      </span>
                      <StatusBadge status={reg.status} />
                      <span className="text-xs font-bold text-[#302521]">
                        {lang === 'ar' ? reg.studentNameAr || reg.studentName : reg.studentName} ·{' '}
                        {reg.courseCode}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#6E645D]">
                      {reg.lecture} · {reg.section}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={openEnrollmentManagement}
                      className="min-h-[36px] rounded-lg bg-[#16845B] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
                    >
                      {t('Approve Enrolment', 'اعتماد التسجيل')}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('registration')}
                      className="min-h-[36px] rounded-lg border border-[#E8E3D9] bg-white px-3 py-1.5 text-xs font-bold text-[#302521] hover:border-[#B81104]"
                    >
                      {t('Roster', 'القائمة')}
                    </button>
                  </div>
                </div>
              ))}

              {openTickets.map((tk) => (
                <div
                  key={tk.id}
                  className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#FFE9E5] px-2 py-0.5 text-[10px] font-bold text-[#9E1C0E]">
                        {t('Support Ticket', 'تذكرة دعم')}
                      </span>
                      <StatusBadge status={tk.status} />
                      <span className="text-xs font-bold text-[#302521]">
                        {lang === 'ar' && tk.subjectAr ? tk.subjectAr : tk.subject}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#6E645D]">
                      {tk.requesterName} ({tk.requesterRole}) · {t('Priority:', 'الأولوية:')} {tk.priority}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('admin-governance')}
                    className="min-h-[36px] shrink-0 rounded-lg border border-[#E8E3D9] bg-white px-3 py-1.5 text-xs font-bold text-[#B81104] hover:border-[#B81104]"
                  >
                    {t('Triage Ticket →', 'فرز التذكرة ←')}
                  </button>
                </div>
              ))}

              {pendingTotal === 0 ? (
                <p className="rounded-xl border border-dashed border-[#E8E3D9] p-6 text-center text-xs text-[#6E645D]">
                  {t('All institutional queues are clear.', 'لا توجد طلبات معلقة في قائمة الانتظار.')}
                </p>
              ) : null}
            </div>
          </div>

          {/* Course Seat Utilization */}
          <div className="cohort-card p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-[#B81104]" aria-hidden="true" />
                <h2 className="text-lg font-bold text-[#302521]">
                  {t('Course Section Capacity & Utilization', 'سعة الشعب ونسب الإشغال الدراسية')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('admin-directory')}
                className="text-xs font-bold text-[#B81104] hover:underline"
              >
                {t('Manage courses →', 'إدارة المقررات ←')}
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(data.courses || []).map((c) => {
                const cap = Number(c.capacity) || 0;
                const enrolled = Number(c.enrolled) || 0;
                const util = cap > 0 ? Math.min(100, Math.round((enrolled / cap) * 100)) : 0;
                return (
                  <div key={c.id} className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#302521]">
                      <span>
                        {c.code} · {c.title}
                      </span>
                      <span className="shrink-0 tabular-nums text-[#B81104]">
                        {cap > 0 ? `${enrolled}/${cap} (${util}%)` : t(`${enrolled} enrolled · no cap`, `${enrolled} مسجل · بلا سعة`)}
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={util}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${c.code} seat utilization`}
                      className="h-2 w-full overflow-hidden rounded-full bg-[#E8E3D9]"
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${util}%`,
                          backgroundColor: util >= 90 ? '#C93636' : util >= 75 ? '#B81104' : '#16845B',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right 4 cols: Academic Milestones & Active Broadcasts */}
        <div className="space-y-6 lg:col-span-4">
          <div className="cohort-card p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarPlus className="h-5 w-5 text-[#B81104]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#302521]">
                  {t('Academic Term Milestones', 'المعالم الزمنية للفصل الدراسي')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('schedule')}
                className="text-xs font-bold text-[#B81104] hover:underline"
              >
                {t('Timetable →', 'الجدول ←')}
              </button>
            </div>
            <div className="space-y-2.5">
              {milestones.map((ms) => (
                <div
                  key={ms.id}
                  className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3 flex items-start justify-between gap-2"
                >
                  <div>
                    <p className="text-xs font-bold text-[#302521]">
                      {lang === 'ar' ? ms.titleAr : ms.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#6E645D] tabular-nums">{ms.date}</p>
                  </div>
                  <StatusBadge status={ms.status} />
                </div>
              ))}
            </div>
          </div>

          <div className="cohort-lemon-panel rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#B81104]">
                <Bell className="h-5 w-5" aria-hidden="true" />
                <h2 className="text-base font-bold">
                  {t('Campus Broadcasts', 'التعميمات النشطة')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('admin-governance')}
                className="text-xs font-bold text-[#B81104] hover:underline"
              >
                {t('Policies →', 'اللوائح ←')}
              </button>
            </div>
            {(data.announcements || []).slice(0, 3).map((ann) => (
              <div key={ann.id} className="rounded-xl border border-[#E9DBA9] bg-white p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#B81104]">{ann.course}</span>
                  <span className="text-[11px] text-[#6E645D] tabular-nums">{ann.date}</span>
                </div>
                <p className="mt-1 text-xs font-bold text-[#302521]">
                  {lang === 'ar' ? ann.titleAr : ann.title}
                </p>
                <p className="mt-1 text-[11px] text-[#6E645D]">{ann.body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function DashboardPage() {
  const { role, lang, t, profile, data, setData, navigate, showToast } = useCohort();
  if (role === 'Administrator') {
    return <AdminDashboardView />;
  }
  const isStaff = role === 'Academic Staff';
  const firstName = (lang === 'ar' && profile.nameAr ? profile.nameAr : profile.name).split(' ')[0];

  const [calendarFilter, setCalendarFilter] = useState('All');
  const [bookingOpen, setBookingOpen] = useState(false);
  const [aptStaff, setAptStaff] = useState(STAFF_APPOINTMENT_TARGETS[0].name);
  const [aptSlot, setAptSlot] = useState('Wed Nov 18 · 11:30–11:50');
  const [aptTopic, setAptTopic] = useState('');

  const [annOpen, setAnnOpen] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annCourse, setAnnCourse] = useState('All');
  const [annBody, setAnnBody] = useState('');

  const upcomingAssignments = useMemo(
    () => data.assignments.filter((a) => !a.submitted),
    [data.assignments]
  );
  const pendingGrades = useMemo(
    () => data.gradeReviews.filter((g) => g.status !== 'Published'),
    [data.gradeReviews]
  );

  const cumulativeGpa = latestCumulativeGpa(data.gpaRecords);
  const attendance = data.overview?.attendance;
  const visibleAppointments = useMemo(
    () =>
      isStaff
        ? data.appointments
        : data.appointments.filter((apt) => !apt.studentName || apt.studentName === profile.name),
    [data.appointments, isStaff, profile.name]
  );

  const calendarEvents = useMemo(() => {
    const baseEvents = [
      // A student's exams and academic dates come from the university's records.
      ...(isStaff ? [] : toOverviewEvents(data.overview)),
      ...(isStaff ? [{
        id: 'cal-reg',
        date: '2026-11-15',
        dateLabel: t('Nov 15', '١٥ نوفمبر'),
        category: 'Milestones',
        status: data.academicCalendar?.registrationWindowOpen === false ? 'Closed' : 'Open',
        title: t(
          'Fall Add/Drop & 7-Course Registration Window',
          'نافذة تعديل وتسجيل المقررات (حتى ٧ مقررات)'
        ),
        meta: t('Registrar Portal · 09:00–16:00', 'بوابة التسجيل · ٠٩:٠٠–١٦:٠٠'),
        targetPage: 'registration',
      }] : []),
      ...data.quizzes.map((q) => ({
        id: `cal-${q.id}`,
        date: q.date.slice(0, 10),
        dateLabel: q.date.slice(5, 10),
        category: 'Exams & Quizzes',
        status: q.status,
        title: `${q.course} · ${lang === 'ar' ? q.titleAr : q.title}`,
        meta: `${q.kind} · ${q.duration} ${t('min', 'دقيقة')}${q.room ? ` · ${q.room}` : ''}`,
        targetPage: 'courses',
        targetOptions: { courseId: q.course, courseTab: 'Quizzes & Exams' },
      })),
      ...data.assignments.map((a) => ({
        id: `cal-${a.id}`,
        date: a.due.slice(0, 10),
        dateLabel: a.due.slice(5, 10),
        category: 'Assignments',
        status: a.status,
        title: `${a.course} · ${lang === 'ar' ? a.titleAr : a.title}`,
        meta: `${t('Due', 'التسليم')} ${a.due} · ${a.templateType}`,
        targetPage: 'courses',
        targetOptions: { courseId: a.course, courseTab: 'Assignments' },
      })),
      ...visibleAppointments.map((apt) => {
        const dayPart = apt.slot.split(' · ')[0] || 'Tue Nov 17';
        return {
          id: `cal-${apt.id}`,
          date: apt.date || SLOT_ISO_DATES[dayPart] || '2026-11-17',
          dateLabel: dayPart,
          category: 'Appointments',
          status: apt.status,
          title: isStaff
            ? `${apt.studentName} · ${apt.topic}`
            : `${apt.withName} · ${apt.topic}`,
          meta: `${apt.slot} · ${apt.location}`,
          targetPage: 'schedule',
        };
      }),
    ].sort((a, b) => a.date.localeCompare(b.date));

    if (calendarFilter === 'All') return baseEvents;
    return baseEvents.filter((ev) => ev.category === calendarFilter);
  }, [
    calendarFilter,
    data.academicCalendar?.registrationWindowOpen,
    data.assignments,
    data.overview,
    data.quizzes,
    isStaff,
    lang,
    t,
    visibleAppointments,
  ]);

  const avgClassScore = useMemo(() => {
    const graded = data.courses.filter((c) => c.grade != null);
    if (!graded.length) return null;
    return Math.round(graded.reduce((acc, c) => acc + c.grade, 0) / graded.length);
  }, [data.courses]);

  const handleBookAppointment = (e) => {
    e.preventDefault();
    if (!aptTopic.trim()) {
      showToast(t('Enter an appointment topic first.', 'أدخل موضوع الموعد أولاً.'));
      return;
    }
    const target =
      STAFF_APPOINTMENT_TARGETS.find((s) => s.name === aptStaff) || STAFF_APPOINTMENT_TARGETS[0];
    const newApt = {
      id: `apt-${Date.now()}`,
      withName: target.name,
      roleLabel: target.roleLabel,
      studentName: profile.name,
      slot: aptSlot,
      date: SLOT_ISO_DATES[aptSlot.split(' · ')[0]] || '2026-11-18',
      location: target.location,
      topic: aptTopic.trim(),
      status: 'Pending',
    };
    setData((prev) => ({
      ...prev,
      appointments: [newApt, ...prev.appointments],
    }));
    setAptTopic('');
    setBookingOpen(false);
    showToast(
      t(
        `Appointment requested with ${target.name} (${aptSlot}).`,
        `تم إرسال طلب موعد مع ${target.name}.`
      )
    );
  };

  const updateAppointmentStatus = (id, status) => {
    setData((prev) => ({
      ...prev,
      appointments: prev.appointments.map((apt) =>
        apt.id === id ? { ...apt, status } : apt
      ),
    }));
    showToast(t(`Appointment marked ${status}.`, `تم تحديث الموعد إلى ${status}.`));
  };

  const handlePostAnnouncement = (e) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) {
      showToast(t('Enter an announcement title and message.', 'أدخل عنوان الإعلان ونصه.'));
      return;
    }
    const newAnn = {
      id: `ann-${Date.now()}`,
      title: annTitle.trim(),
      titleAr: annTitle.trim(),
      audience: annCourse,
      course: annCourse === 'All' ? 'Academic Staff Notice' : annCourse,
      date: new Date().toISOString().slice(0, 10),
      body: annBody.trim(),
    };
    setData((prev) => ({
      ...prev,
      announcements: [newAnn, ...prev.announcements],
    }));
    setAnnTitle('');
    setAnnBody('');
    setAnnOpen(false);
    showToast(t('Announcement published to course feeds.', 'تم نشر الإعلان بنجاح.'));
  };

  return (
    <section className="page-enter space-y-6">
      <AnnouncementFeedLoader />
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-bold tracking-widest text-[#6E645D] uppercase">
            {isStaff
              ? t('COHORT / ACADEMIC STAFF WORKSPACE', 'COHORT / مساحة هيئة التدريس')
              : t('COHORT / STUDENT WORKSPACE', 'COHORT / مساحة الطالب')}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#302521] sm:text-3xl">
            {isStaff
              ? t(`Welcome back, ${firstName}`, `مرحبًا بعودتك، ${firstName}`)
              : t(`Good day, ${firstName}`, `مرحبًا، ${firstName}`)}
          </h1>
          <p className="mt-1 text-sm text-[#6E645D]">
            {isStaff
              ? t(
                  'Your courses, grading queue, advisees, and teaching schedule in one place.',
                  'مقرراتك وقائمة المراجعة وطلاب الإرشاد وجدول التدريس في مكان واحد.'
                )
              : t(
                  'Assignments, quizzes, exams, schedule, and academic progress at a glance.',
                  'التكليفات والاختبارات والامتحانات والجدول والتقدم الأكاديمي في مكان واحد.'
                )}
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-xl border border-[#E8E3D9] bg-white px-3.5 py-2 text-xs font-semibold text-[#302521]">
          <Calendar className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
          <span>{t('Live academic records', 'Live academic records')}</span>
        </div>
      </div>

      {/* Hero Callout (Red Panel) */}
      <div className="cohort-hero rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6 md:flex-row md:items-center">
        <div className="space-y-3 max-w-xl">
          <span className="inline-block rounded-md bg-white/15 px-2.5 py-1 text-[10px] font-bold tracking-widest uppercase text-[#FFFACD]">
            {isStaff
              ? t('FACULTY WORKSPACE · FALL 2026', 'مساحة هيئة التدريس · خريف ٢٠٢٦')
              : t('STUDENT WORKSPACE · FALL 2026', 'مساحة الطالب · خريف ٢٠٢٦')}
          </span>
          <h2 className="text-2xl font-bold leading-snug sm:text-3xl">
            {isStaff
              ? t('Stay ahead of reviews, classes, and advisees.', 'تابع المراجعات والمحاضرات وطلابك بسهولة.')
              : t('Small steps today. Big possibilities tomorrow.', 'خطوات بسيطة اليوم تصنع فارقًا كبيرًا غدًا.')}
          </h2>
          <p className="text-xs leading-relaxed text-[#FFFACD]/90 sm:text-sm">
            {isStaff
              ? t(
                  `You have ${pendingGrades.length} grade reviews pending and ${data.petitions.length} advisee petitions.`,
                  `لديك ${pendingGrades.length} مراجعة درجات معلّقة و ${data.petitions.length} التماس إرشاد أكاديمي.`
                )
              : t(
                  `You have ${upcomingAssignments.length} upcoming assignments and ${data.quizzes.length} active quizzes & exams.`,
                  `لديك ${upcomingAssignments.length} تكليفات قادمة و ${data.quizzes.length} اختبارات وامتحانات نشطة.`
                )}
          </p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => navigate(isStaff ? 'grading' : 'schedule')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#FFFACD] px-4 py-2 text-xs font-bold text-[#B81104] transition hover:bg-[#FFF2B5]"
            >
              <span>
                {isStaff
                  ? t('Open Grading & Builder', 'فتح التقييم والبناء')
                  : t('View Schedule Table', 'عرض جدول المحاضرات')}
              </span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => navigate('courses')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#FFFACD]/50 px-4 py-2 text-xs font-bold text-[#FFFACD] transition hover:bg-white/10"
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>{t('Open Courses Workspace', 'فتح مساحة المقررات')}</span>
            </button>
          </div>
        </div>

        {/* Role-specific Quick Actions */}
        <div className="rounded-2xl border border-[#FFFACD]/25 bg-white/10 p-4 text-xs space-y-2 md:min-w-[270px]">
          <p className="font-bold text-[#FFFACD] uppercase tracking-wider text-[10px]">
            {t('Quick Actions', 'إجراءات سريعة')}
          </p>
          {isStaff ? (
            <>
              <button
                type="button"
                onClick={() => navigate('registration')}
                className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-start font-semibold text-white hover:bg-white/20"
              >
                <span>{t('Advisee Course Approvals', 'اعتماد تسجيل المقررات')}</span>
                <ClipboardCheck className="h-4 w-4 text-[#FFFACD]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => navigate('grading')}
                className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-start font-semibold text-white hover:bg-white/20"
              >
                <span>{t('Grading & Template Studio', 'استوديو التقييم والقوالب')}</span>
                <FileCheck2 className="h-4 w-4 text-[#FFFACD]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => navigate('assistant')}
                className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-start font-semibold text-white hover:bg-white/20"
              >
                <span>{t('Open AI Assistant', 'فتح المساعد الذكي')}</span>
                <Sparkles className="h-4 w-4 text-[#FFFACD]" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate('courses', { courseTab: 'Assignments' })}
                className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-start font-semibold text-white hover:bg-white/20"
              >
                <span>{t('Upcoming Assignments', 'التكليفات والمواعيد القادمة')}</span>
                <FileCheck2 className="h-4 w-4 text-[#FFFACD]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => navigate('assistant')}
                className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-start font-semibold text-white hover:bg-white/20"
              >
                <span>{t('Open AI Assistant', 'فتح المساعد الذكي')}</span>
                <Sparkles className="h-4 w-4 text-[#FFFACD]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => navigate('map')}
                className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-start font-semibold text-white hover:bg-white/20"
              >
                <span>{t('Campus Map & Labs', 'خريطة الجامعة والمعامل')}</span>
                <MapPin className="h-4 w-4 text-[#FFFACD]" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => navigate(isStaff ? 'courses' : 'registration')}
          className="cohort-card p-5 text-start transition hover:border-[#B81104]/50"
        >
          <span className="text-xs font-semibold text-[#6E645D]">
            {isStaff ? t('Enrolled Students', 'الطلاب المسجلون') : t('Credit Hours', 'الساعات المعتمدة')}
          </span>
          <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">
            {isStaff
              ? data.courses.reduce((sum, c) => sum + (c.enrolled ?? 0), 0)
              : data.overview?.registeredCreditHours ??
                data.courses.filter((c) => c.status === 'enrolled').reduce((sum, c) => sum + c.credits, 0)}
          </p>
          <span className="mt-1 block text-xs font-semibold text-[#16845B]">
            {isStaff ? t('Across your sections →', 'في جميع شعبك ←') : t('Enrolled this term →', 'المسجلة هذا الفصل ←')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('courses')}
          className="cohort-card p-5 text-start transition hover:border-[#B81104]/50"
        >
          <span className="text-xs font-semibold text-[#6E645D]">
            {t('Active Courses', 'المقررات النشطة')}
          </span>
          <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">
            {data.courses.length}
          </p>
          <span className="mt-1 block text-xs text-[#6E645D]">
            {t('8-tab interactive workspaces', 'مساحات مقررات من ٨ تبويبات')}
          </span>
        </button>

        {isStaff ? (
          <button
            type="button"
            onClick={() => navigate('grading', { courseTab: 'Assignments' })}
            className="cohort-card p-5 text-start transition hover:border-[#B81104]/50"
          >
            <span className="text-xs font-semibold text-[#6E645D]">{t('Pending Grade Reviews', 'مراجعات الدرجات')}</span>
            <p className="mt-2 text-3xl font-extrabold text-[#B81104] tabular-nums">{pendingGrades.length}</p>
            <span className="mt-1 block text-xs text-[#6E645D]">{t('Drafts & appeals', 'مسودات والتماسات')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigate('courses', { courseTab: 'Grades' })}
            className="cohort-card p-5 text-start transition hover:border-[#B81104]/50"
          >
            <span className="text-xs font-semibold text-[#6E645D]">{t('Cumulative GPA', 'المعدل التراكمي')}</span>
            <p className="mt-2 text-3xl font-extrabold text-[#B81104] tabular-nums">
              {cumulativeGpa === null ? '—' : cumulativeGpa.toFixed(2)}
            </p>
            <span className="mt-1 block text-xs text-[#6E645D]">
              {cumulativeGpa === null
                ? t('No GPA recorded yet', 'لا يوجد معدل مسجل بعد')
                : t('From your academic record', 'من سجلك الأكاديمي')}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate('schedule')}
          className="cohort-card p-5 text-start transition hover:border-[#B81104]/50"
        >
          <span className="text-xs font-semibold text-[#6E645D]">
            {isStaff
              ? t('Scheduled Duties & Classes', 'الواجبات والمحاضرات المجدولة')
              : t('Scheduled Sessions', 'الجلسات المجدولة')}
          </span>
          <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">
            {
              data.schedule.filter((s) =>
                isStaff ? s.forStaff || s.lecturer === profile.name : s.forStudent !== false
              ).length
            }
          </p>
          <span className="mt-1 block text-xs text-[#6E645D]">
            {isStaff
              ? t('Your classes, labs & office hours', 'محاضراتك وساعاتك المكتبية')
              : t('Lectures, Labs & Sections', 'محاضرات ومعامل وسكاشن')}
          </span>
        </button>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column (8 cols) */}
        <div className="space-y-6 lg:col-span-8">
          {/* Courses Strip */}
          <div className="cohort-card p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#302521]">
                {isStaff ? t('Courses Taught & Coordinated', 'المقررات المُدرَّسة والمنسقة') : t('My Courses', 'مقرراتي')}
              </h2>
              <button
                type="button"
                onClick={() => navigate('courses')}
                className="text-xs font-bold text-[#B81104] hover:underline"
              >
                {t('All courses →', 'كل المقررات ←')}
              </button>
            </div>
            {data.courses.length === 0 ? <NoCourses compact /> : null}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {data.courses.slice(0, 3).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => navigate('courses', { courseId: c.id, courseTab: 'Overview' })}
                  className="overflow-hidden rounded-xl border border-[#E8E3D9] bg-white text-start transition hover:-translate-y-0.5 hover:border-[#B81104]/60"
                >
                  <div
                    className="flex h-20 items-start justify-between p-3"
                    style={{ backgroundColor: c.accent }}
                  >
                    <span className="rounded bg-white/80 px-2 py-0.5 text-[10px] font-bold text-[#302521]">
                      {c.id}
                    </span>
                    <span className="font-mono text-2xl font-bold text-[#B81104]">{c.symbol}</span>
                  </div>
                  <div className="p-3.5">
                    <h3 className="truncate text-sm font-bold text-[#302521]">
                      {lang === 'ar' ? c.nameAr : c.name}
                    </h3>
                    <p className="mt-0.5 truncate text-xs text-[#6E645D]">{c.teacher}</p>
                    {c.progress == null ? (
                      <div className="mt-3 flex items-center justify-between text-[11px] font-semibold text-[#6E645D]">
                        <span>
                          {t('Section', 'الشعبة')} {c.section}
                        </span>
                        <span className="tabular-nums text-[#B81104]">
                          {c.status === 'waitlisted'
                            ? t(`Waitlist #${c.waitlistPosition}`, `قائمة الانتظار #${c.waitlistPosition}`)
                            : t(`${c.credits} credits`, `${c.credits} ساعات`)}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="mt-3 flex items-center justify-between text-[11px] font-semibold text-[#6E645D]">
                          <span>{t('Progress', 'التقدم')}</span>
                          <span className="tabular-nums text-[#B81104]">{c.progress}%</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE5]">
                          <div className="h-full rounded-full bg-[#B81104]" style={{ width: `${c.progress}%` }} />
                        </div>
                      </>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Interactive Academic Calendar & Deadlines Strip */}
          <div className="cohort-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Calendar className="h-5 w-5 text-[#B81104]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#302521]">
                  {t('Academic Calendar & Deadlines', 'التقويم الأكاديمي والمواعيد')}
                </h2>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'All', label: t('All', 'الكل') },
                  ...(isStaff ? [] : [{ id: 'Milestones', label: t('Academic Dates', 'التواريخ الأكاديمية') }]),
                  { id: 'Exams & Quizzes', label: t('Exams & Quizzes', 'اختبارات وامتحانات') },
                  { id: 'Assignments', label: t('Assignments', 'التكليفات') },
                  { id: 'Appointments', label: t('Appointments', 'المواعيد') },
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setCalendarFilter(pill.id)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                      calendarFilter === pill.id
                        ? 'border-[#B81104] bg-[#B81104] text-[#FFFACD]'
                        : 'border-[#E8E3D9] bg-[#FCFBF6] text-[#6E645D] hover:border-[#B81104]/40'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              {calendarEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3.5"
                >
                  <div className="flex items-start gap-3">
                    <div className="rounded-xl bg-[#FFFACD] border border-[#E9DBA9] px-3 py-1.5 text-center shrink-0">
                      <div className="text-[11px] font-extrabold text-[#B81104] tabular-nums">
                        {ev.dateLabel}
                      </div>
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-xs sm:text-sm font-bold text-[#302521]">{ev.title}</h3>
                        <StatusBadge status={ev.status} />
                      </div>
                      <p className="text-[11px] text-[#6E645D] mt-0.5">{ev.meta}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(ev.targetPage, ev.targetOptions)}
                    className="self-start sm:self-center shrink-0 rounded-lg border border-[#E8E3D9] bg-white px-3 py-1.5 text-[11px] font-bold text-[#B81104] hover:border-[#B81104]"
                  >
                    {t('Open →', 'فتح ←')}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Analytical Overview Section */}
          <div className="cohort-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-[#B81104]" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-bold text-[#302521]">
                    {isStaff
                      ? t('Section Performance & Grading Overview', 'ملخص أداء الشُعب وحالة التصحيح')
                      : t('Analytical Overview · Grades & Attendance', 'نظرة تحليلية · الدرجات والحضور')}
                  </h2>
                  <p className="text-xs text-[#6E645D]">
                    {isStaff
                      ? t(
                          `Average section mastery ${pct(avgClassScore)} · ${pendingGrades.length} pending review(s)`,
                          `متوسط إتقان الشُعب ${pct(avgClassScore)} · ${pendingGrades.length} درجات قيد المراجعة`
                        )
                      : t(
                          'Course score progression against the 85% attendance policy minimum.',
                          'مؤشر الدرجات ونسبة الحضور مقارنة بحد السياسة الأكاديمية ٨٥٪.'
                        )}
                  </p>
                  {!isStaff && attendance && attendance.totalSessions > 0 ? (
                    <p className="mt-1 text-xs font-semibold text-[#302521]">
                      {t(
                        `Overall attendance: ${pct(attendance.percentage)} (${attendance.attendedSessions} of ${attendance.totalSessions} sessions)`,
                        `الحضور الإجمالي: ${pct(attendance.percentage)} (${attendance.attendedSessions} من ${attendance.totalSessions} جلسة)`
                      )}
                    </p>
                  ) : null}
                </div>
              </div>
              {isStaff ? (
                <button
                  type="button"
                  onClick={() => navigate('grading')}
                  className="rounded-xl bg-[#B81104] px-3.5 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03]"
                >
                  {t('Open Grading Studio', 'فتح استوديو التقييم')}
                </button>
              ) : null}
            </div>

            <div className="space-y-3">
              {data.courses.length === 0 ? <NoCourses compact /> : null}
              {data.courses.map((c) => {
                const attendanceWatch = c.attendance != null && c.attendance < 88;
                const seatUse = utilisation(c.enrolled, c.capacity);
                return (
                  <div
                    key={c.id}
                    className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#302521]">
                        {c.id} · {lang === 'ar' ? c.nameAr : c.name}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                        <span className="font-extrabold text-[#B81104]">
                          {t('Grade:', 'الدرجة:')} {pct(c.grade)}
                        </span>
                        {isStaff ? (
                          <span className="text-[#6E645D]">
                            {t('Students:', 'الطلاب:')} {seats(c.enrolled, c.capacity)}
                          </span>
                        ) : (
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                              attendanceWatch
                                ? 'bg-[#FFF4D4] text-[#80540D]'
                                : 'bg-[#E8F5EC] text-[#16845B]'
                            }`}
                          >
                            {t('Attendance:', 'الحضور:')} {pct(c.attendance)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <div className="flex justify-between text-[10px] font-semibold text-[#6E645D] mb-1">
                          <span>{isStaff ? t('Class Average', 'متوسط الشعبة') : t('Standing Grade', 'التحصيل')}</span>
                          <span className="tabular-nums">{pct(c.grade)}</span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#EFECE5] overflow-hidden">
                          <div className="h-full rounded-full bg-[#B81104]" style={{ width: barWidth(c.grade) }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-[10px] font-semibold text-[#6E645D] mb-1">
                          <span>{isStaff ? t('Seat Utilization', 'إشغال القاعة') : t('Attendance (min 85%)', 'الحضور (الحد الأدنى ٨٥٪)')}</span>
                          <span className="tabular-nums">
                            {pct(isStaff ? seatUse : c.attendance)}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#EFECE5] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              !isStaff && attendanceWatch ? 'bg-[#B76E00]' : 'bg-[#16845B]'
                            }`}
                            style={{ width: barWidth(isStaff ? seatUse : c.attendance) }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Announcements with Staff Composer */}
          <div className="cohort-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#302521]">
                  {t('Announcements', 'الإعلانات')}
                </h2>
              </div>
              {isStaff ? (
                <button
                  type="button"
                  onClick={() => setAnnOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFFACD] border border-[#E9DBA9] px-3 py-1.5 text-xs font-bold text-[#B81104] hover:bg-[#FFF2B5]"
                >
                  <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{annOpen ? t('Cancel', 'إلغاء') : t('Post Announcement', 'نشر إعلان جديد')}</span>
                </button>
              ) : null}
            </div>

            {isStaff && annOpen ? (
              <form
                onSubmit={handlePostAnnouncement}
                className="rounded-xl border border-[#E9DBA9] bg-[#FFFACD]/40 p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={annTitle}
                    onChange={(e) => setAnnTitle(e.target.value)}
                    aria-label={t('Announcement title', 'عنوان الإعلان')}
                    placeholder={t('Announcement headline...', 'عنوان الإعلان...')}
                    className="sm:col-span-2 rounded-xl border border-[#D6CFC1] bg-white px-3 py-2 text-xs text-[#302521]"
                  />
                  <select
                    aria-label={t('Target audience', 'الفئة المستهدفة')}
                    value={annCourse}
                    onChange={(e) => setAnnCourse(e.target.value)}
                    className="rounded-xl border border-[#D6CFC1] bg-white px-3 py-2 text-xs font-semibold text-[#302521]"
                  >
                    <option value="All">{t('All Students', 'جميع الطلاب')}</option>
                    {data.courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.id}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={2}
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  aria-label={t('Announcement message', 'نص الإعلان')}
                  placeholder={t('Share updates, deadlines, or lab notices...', 'أضف تفاصيل الإعلان أو تنبيهات المعمل...')}
                  className="w-full rounded-xl border border-[#D6CFC1] bg-white px-3 py-2 text-xs text-[#302521]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('Publish Announcement', 'نشر الإعلان')}</span>
                </button>
              </form>
            ) : null}

            <div className="divide-y divide-[#E8E3D9]">
              {data.announcements.map((ann) => (
                <div key={ann.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#FFFACD] px-2 py-0.5 text-[10px] font-bold text-[#B81104]">
                        {ann.course}
                      </span>
                      <h3 className="text-sm font-bold text-[#302521]">
                        {lang === 'ar' ? ann.titleAr : ann.title}
                      </h3>
                    </div>
                    <span className="text-[11px] text-[#6E645D] tabular-nums">{ann.date}</span>
                  </div>
                  <p className="mt-1 text-xs text-[#6E645D]">{ann.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column (4 cols): Appointments & Quizzes/Exams */}
        <div className="space-y-6 lg:col-span-4">
          <div className="cohort-card p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#302521]">
                  {t('Appointments', 'المواعيد')}
                </h2>
              </div>
              {!isStaff ? (
                <button
                  type="button"
                  onClick={() => setBookingOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#FFFACD] border border-[#E9DBA9] px-2.5 py-1 text-[11px] font-bold text-[#B81104] hover:bg-[#FFF2B5]"
                >
                  <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{bookingOpen ? t('Close', 'إغلاق') : t('Book Slot', 'حجز موعد')}</span>
                </button>
              ) : null}
            </div>

            {!isStaff && bookingOpen ? (
              <form
                onSubmit={handleBookAppointment}
                className="rounded-xl border border-[#E9DBA9] bg-[#FFFACD]/40 p-3.5 space-y-2.5"
              >
                <label htmlFor="apt-staff" className="block text-[11px] font-bold text-[#302521]">
                  {t('Advisor / Lecturer / TA', 'المرشد / المحاضر / المعيد')}
                </label>
                <select
                  id="apt-staff"
                  value={aptStaff}
                  onChange={(e) => setAptStaff(e.target.value)}
                  className="w-full rounded-xl border border-[#D6CFC1] bg-white px-2.5 py-2 text-xs text-[#302521]"
                >
                  {STAFF_APPOINTMENT_TARGETS.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name} ({s.roleLabel})
                    </option>
                  ))}
                </select>
                <label htmlFor="apt-slot" className="block text-[11px] font-bold text-[#302521]">
                  {t('Preferred Slot', 'الموعد المناسب')}
                </label>
                <select
                  id="apt-slot"
                  value={aptSlot}
                  onChange={(e) => setAptSlot(e.target.value)}
                  className="w-full rounded-xl border border-[#D6CFC1] bg-white px-2.5 py-2 text-xs text-[#302521]"
                >
                  <option value="Wed Nov 18 · 11:30–11:50">Wed Nov 18 · 11:30–11:50</option>
                  <option value="Thu Nov 19 · 14:00–14:20">Thu Nov 19 · 14:00–14:20</option>
                  <option value="Sun Nov 22 · 12:30–12:50">Sun Nov 22 · 12:30–12:50</option>
                </select>
                <input
                  type="text"
                  value={aptTopic}
                  onChange={(e) => setAptTopic(e.target.value)}
                  aria-label={t('Appointment topic', 'موضوع الموعد')}
                  placeholder={t('Topic (e.g., CS201 Lab check)...', 'موضوع الاستشارة...')}
                  className="w-full rounded-xl border border-[#D6CFC1] bg-white px-2.5 py-2 text-xs text-[#302521]"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#B81104] px-3 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03]"
                >
                  {t('Confirm Booking Request', 'تأكيد طلب الموعد')}
                </button>
              </form>
            ) : null}

            <div className="space-y-3">
              {visibleAppointments.map((apt) => (
                <div key={apt.id} className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#302521]">
                      {isStaff ? apt.studentName : apt.withName}
                    </span>
                    <StatusBadge status={apt.status} />
                  </div>
                  <p className="text-xs text-[#6E645D]">{apt.topic}</p>
                  <p className="text-[11px] font-semibold text-[#B81104]">
                    {apt.slot} · {apt.location}
                  </p>
                  {isStaff && apt.status !== 'Completed' ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {apt.status !== 'Confirmed' ? (
                        <button
                          type="button"
                          onClick={() => updateAppointmentStatus(apt.id, 'Confirmed')}
                          className="rounded-lg bg-[#16845B] px-2.5 py-1 text-[11px] font-bold text-white"
                        >
                          {t('Confirm', 'تأكيد')}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => updateAppointmentStatus(apt.id, 'Completed')}
                        className="rounded-lg border border-[#E8E3D9] bg-white px-2.5 py-1 text-[11px] font-bold text-[#302521]"
                      >
                        {t('Complete', 'مكتمل')}
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          <div className="cohort-lemon-panel rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2 text-[#B81104]">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
              <h2 className="text-base font-bold">
                {t('Quizzes & Exams', 'الاختبارات والامتحانات')}
              </h2>
            </div>
            {data.quizzes.map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => navigate('courses', { courseId: q.course, courseTab: 'Quizzes & Exams' })}
                className="w-full text-start rounded-xl bg-white p-3.5 border border-[#E9DBA9] transition hover:border-[#B81104]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#B81104]">{q.course} · {q.kind}</span>
                  <StatusBadge status={q.status} />
                </div>
                <p className="mt-1 text-xs font-bold text-[#302521]">
                  {lang === 'ar' ? q.titleAr : q.title}
                </p>
                <p className="mt-1 text-[11px] text-[#6E645D]">
                  {q.date} · {q.duration} {t('min', 'دقيقة')}
                </p>
              </button>
            ))}
            <button
              type="button"
              onClick={() => navigate('courses', { courseTab: 'Quizzes & Exams' })}
              className="flex w-full min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-white hover:bg-[#940E03]"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{t('Open Quizzes & Exams', 'فتح الاختبارات والامتحانات')}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

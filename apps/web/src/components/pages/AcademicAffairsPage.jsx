import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  Award,
  CheckCircle2,
  Download,
  MessageSquare,
  Calculator,
  BookOpen,
  FileText,
  Users,
  Send,
} from 'lucide-react';
import { useCohort } from '../../context/CohortContext';
import { ProfileHubNav } from '../profile/ProfileHubNav';
import { StatusBadge } from '../common/StatusBadge';
import { pct } from '../../lib/format';
import { withCourseAttendance } from '../../lib/liveData';
import { downloadSafeCsv } from '../../utils/exportCsv';

const PETITION_TYPES_AR = {
  'Course Overload / Schedule Adjustment': 'تعديل جدول / تسجيل مقرر',
  'Grade Review Request': 'طلب مراجعة درجة',
  'Attendance Excuse (Medical)': 'عذر غياب طبي',
  'Profile Record Correction': 'تصحيح بيانات السجل الأكاديمي',
};
const PETITION_TYPE_KEYS = {
  'Course Overload / Schedule Adjustment': 'course_overload',
  'Grade Review Request': 'grade_review',
  'Attendance Excuse (Medical)': 'attendance_excuse',
  'Profile Record Correction': 'profile_correction',
};
const PETITION_TYPE_LABELS = Object.fromEntries(Object.entries(PETITION_TYPE_KEYS).map(([label, key]) => [key, label]));
const PETITION_STATUS_LABELS = { submitted: 'Submitted', under_review: 'Under Review', needs_information: 'Needs Information', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' };

export function AcademicAffairsPage() {
  const {
    role,
    lang,
    t,
    profile,
    data,
    navigate,
    api,
    showToast,
  } = useCohort();

  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState('');
  const loadAnalytics = useCallback(async () => {
    setAnalyticsLoading(true); setAnalyticsError('');
    try { setAnalytics(await api.analytics()); }
    catch (error) { setAnalyticsError(error?.message || t('Analytics could not be loaded.', 'تعذر تحميل التحليلات.')); }
    finally { setAnalyticsLoading(false); }
  }, [api, t]);
  useEffect(() => { loadAnalytics(); }, [loadAnalytics]);

  // What-If Grade Calculator state (Student)
  const [courseworkScore, setCourseworkScore] = useState(88);
  const [expectedFinal, setExpectedFinal] = useState(90);

  // Petition modal / inline form state (Student)
  const [petitionType, setPetitionType] = useState('Course Overload / Schedule Adjustment');
  const [petitionDetail, setPetitionDetail] = useState('');
  const [livePetitions, setLivePetitions] = useState([]);
  const [petitionsLoading, setPetitionsLoading] = useState(false);
  const [petitionsError, setPetitionsError] = useState('');

  const projectedScore = useMemo(
    () => (Number(courseworkScore) * 0.6 + Number(expectedFinal) * 0.4).toFixed(1),
    [courseworkScore, expectedFinal]
  );

  const projectedGpa = useMemo(() => {
    const score = Number(projectedScore);
    if (score >= 97) return '4.00';
    if (score >= 93) return '3.92';
    if (score >= 88) return '3.85';
    if (score >= 84) return '3.78';
    if (score >= 80) return '3.72';
    if (score >= 75) return '3.40';
    if (score >= 70) return '3.00';
    if (score >= 65) return '2.60';
    if (score >= 60) return '2.20';
    return '1.50';
  }, [projectedScore]);

  const loadPetitions = useCallback(async () => {
    if (!['Student', 'Administrator', 'Academic Staff'].includes(role)) return;
    setPetitionsLoading(true); setPetitionsError('');
    try {
      const result = role === 'Student' ? await api.myPetitions() : await api.adminPetitions();
      const rows = result.petitions || [];
      setLivePetitions(rows.map((petition) => {
        const typeKey = petition.type || petition.petition_type;
        const type = PETITION_TYPE_LABELS[typeKey] || typeKey;
        const rawStatus = petition.status;
        return {
          ...petition, type, typeAr: PETITION_TYPES_AR[type] || type,
          status: PETITION_STATUS_LABELS[rawStatus] || rawStatus,
          student: petition.student || profile.name, studentId: petition.studentReference || (role === 'Student' ? profile.id : null),
          date: petition.date || petition.created_at?.slice(0, 10) || '',
          detail: petition.detail, resolutionNote: petition.resolutionNote || petition.resolution_note || null,
        };
      }));
    } catch (cause) {
      setPetitionsError(cause?.message || t('Academic petitions could not be loaded.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u062a\u0645\u0627\u0633\u0627\u062a.'));
    } finally { setPetitionsLoading(false); }
  }, [api, role, profile.id, profile.name, t]);
  useEffect(() => { loadPetitions(); }, [loadPetitions]);

  const studentPetitions = useMemo(() => livePetitions, [livePetitions]);

  const handlePetitionSubmit = async (e) => {
    e.preventDefault();
    if (!petitionDetail.trim()) return;
    try {
      await api.createPetition({ type: PETITION_TYPE_KEYS[petitionType], detail: petitionDetail.trim() });
      setPetitionDetail('');
      await loadPetitions();
      showToast(t('Your academic petition has been submitted.', '\u062a\u0645 \u062a\u0642\u062f\u064a\u0645 \u0627\u0644\u0627\u0644\u062a\u0645\u0627\u0633 \u0627\u0644\u0623\u0643\u0627\u062f\u064a\u0645\u064a.'));
    } catch (cause) { showToast(cause?.message || t('Your petition could not be submitted.', '\u062a\u0639\u0630\u0631 \u062a\u0642\u062f\u064a\u0645 \u0627\u0644\u0627\u0644\u062a\u0645\u0627\u0633.')); }
  };

  const handleReviewPetition = async (id, status) => {
    try {
      await api.updateAcademicPetition(id, { status });
      await loadPetitions();
      showToast(t('Academic petition updated.', '\u062a\u0645 \u062a\u062d\u062f\u064a\u062b \u0627\u0644\u0627\u0644\u062a\u0645\u0627\u0633.'));
    } catch (cause) { showToast(cause?.message || t('The petition could not be updated.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u062f\u064a\u062b \u0627\u0644\u0627\u0644\u062a\u0645\u0627\u0633.')); }
  };

  const advisees = analytics?.sections || [];
  const analyticsNotice = analyticsLoading ? t('Loading live university data...', 'جارٍ تحميل بيانات الجامعة...') : analyticsError;

  if (role === 'Administrator') {
    const departments = Array.isArray(analytics?.departments) ? analytics.departments : [];
    const courses = Array.isArray(analytics?.courses) ? analytics.courses : [];
    const totals = analytics?.totals || {};
    const totalEnrolled = totals.enrolled || 0;
    const totalCap = totals.capacity || 0;
    const seatFill = totalCap ? `${Math.round((totalEnrolled / totalCap) * 100)}%` : '—';
    const avgAttendance = totals.attendance == null ? '—' : `${Number(totals.attendance).toFixed(1)}%`;
    const avgGrade = totals.average_grade == null ? '—' : `${Number(totals.average_grade).toFixed(1)}%`;
    const maxDepartmentCourses = Math.max(1, ...departments.map((d) => d.courses || 0));

    return (
      <section className="page-enter space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-[11px] font-bold tracking-widest text-[#6E645D] uppercase">
              {t('UNIVERSITY INTELLIGENCE & INSTITUTIONAL ANALYTICS', 'تحليلات الجامعة والذكاء المؤسسي')}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#302521] sm:text-3xl">
              {t('University Academic Analytics', 'التحليلات الأكاديمية على مستوى الجامعة')}
            </h1>
            <p className="mt-1 text-sm text-[#6E645D]">
              {t(
                'Aggregate department utilization, retention risk indicators, grade distributions, and compliance exports.',
                'متابعة إشغال الأقسام ومؤشرات الاستبقاء وتوزيع الدرجات وتصدير التقارير المؤسسية.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                downloadSafeCsv(
                  'cohort-university-analytics.csv',
                  ['Course', 'Title', 'Enrolled', 'Capacity', 'Average Grade %', 'Attendance %'],
                  courses.map((c) => [c.id, c.name, c.enrolled, c.capacity, c.grade, c.attendance])
                );
                showToast(t('University analytics exported as CSV.', 'تم تصدير تحليلات الجامعة بصيغة CSV.'));
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#E8E3D9] bg-white px-4 py-2 text-xs font-bold text-[#302521] hover:border-[#B81104]"
            >
              <Download className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
              <span>{t('Export Analytics CSV', 'تصدير التحليلات CSV')}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('admin-governance')}
              className="min-h-[42px] rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03]"
            >
              {t('Open Governance Queue', 'فتح قائمة الحوكمة')}
            </button>
          </div>
        </div>

        <ProfileHubNav />
        {analyticsNotice ? <div role={analyticsError ? 'alert' : 'status'} className="flex flex-wrap items-center gap-3 text-xs text-[#6E645D]"><span>{analyticsNotice}</span>{analyticsError ? <button type="button" onClick={loadAnalytics} className="font-bold underline">{t('Retry', 'Retry')}</button> : null}</div> : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="cohort-card p-5">
            <span className="text-xs font-semibold text-[#6E645D]">
              {t('Institutional Seat Utilization', 'نسبة إشغال المقاعد الجامعية')}
            </span>
            <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">{seatFill}</p>
            <p className="mt-1 text-xs font-semibold text-[#16845B] tabular-nums">
              {totalCap
                ? `${totalEnrolled} / ${totalCap} ${t('seats occupied', 'مقعد مشغول')}`
                : t(`${totalEnrolled} enrolled · no section capacities set`, `${totalEnrolled} مسجل · لم تُحدد سعة الشعب`)}
            </p>
          </div>
          <div className="cohort-card p-5">
            <span className="text-xs font-semibold text-[#6E645D]">
              {t('Campus Attendance Average', 'متوسط الحضور بالجامعة')}
            </span>
            <p className="mt-2 text-3xl font-extrabold text-[#16845B] tabular-nums">{avgAttendance}</p>
            <p className="mt-1 text-xs text-[#6E645D]">
              {totals.attendance == null
                ? t('Attendance records are visible to teaching staff only', 'سجلات الحضور متاحة لهيئة التدريس فقط')
                : t('Minimum institutional rule: 85%', 'الحد الأدنى المؤسسي: ٨٥٪')}
            </p>
          </div>
          <div className="cohort-card p-5">
            <span className="text-xs font-semibold text-[#6E645D]">
              {t('Mean Course Performance', 'متوسط الأداء بالمقررات')}
            </span>
            <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">{avgGrade}</p>
            <p className="mt-1 text-xs text-[#6E645D]">
              {t(`Across ${courses.length} active courses`, `عبر ${courses.length} مقررات نشطة`)}
            </p>
          </div>
          <div className="cohort-card p-5">
            <span className="text-xs font-semibold text-[#6E645D]">
              {t('At-Risk Student Alerts (<85%)', 'طلاب دون حد الحضور ٨٥٪')}
            </span>
            <p className="mt-2 text-3xl font-extrabold text-[#B81104] tabular-nums">
              {totals.at_risk_students ?? '—'}
            </p>
            <p className="mt-1 text-xs text-[#6E645D]">
              {t('Aggregated, privacy-safe standing count', 'مؤشر مجمع مع حماية الخصوصية')}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="cohort-card p-6 space-y-4 lg:col-span-7">
            <h2 className="text-base font-bold text-[#302521]">
              {t('Department Enrollment & Faculty Matrix', 'مصفوفة الأقسام العلمية والطلاب')}
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs sm:text-sm">
                <thead>
                  <tr className="h-[44px] border-b border-[#E8E3D9] bg-[#FCFBF6] text-[11px] font-bold text-[#6E645D]">
                    <th className="px-3 text-start">{t('Department', 'القسم')}</th>
                    <th className="px-3 text-start">{t('Faculty', 'الكلية')}</th>
                    <th className="px-3 text-end">{t('Students', 'الطلاب')}</th>
                    <th className="px-3 text-end">{t('Status', 'الحالة')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E3D9]">
                  {departments.map((d) => (
                    <tr key={d.id} className="h-[52px]">
                      <td className="px-3 font-bold text-[#302521]">
                        {d.code} · {lang === 'ar' ? d.nameAr || d.name : d.name}
                      </td>
                      <td className="px-3 text-xs text-[#6E645D]">{d.faculty || '—'}</td>
                      <td className="px-3 text-end font-bold tabular-nums">{d.students}</td>
                      <td className="px-3 text-end">
                        <StatusBadge status={d.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="cohort-card p-6 space-y-4 lg:col-span-5">
            <h2 className="text-base font-bold text-[#302521]">
              {t('Courses & Students by Department', 'المقررات والطلاب حسب القسم')}
            </h2>
            <div className="space-y-3">
              {departments.map((tm) => (
                <div key={tm.id} className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-[#302521]">
                    <span>
                      {tm.code} · {lang === 'ar' ? tm.nameAr || tm.name : tm.name}
                    </span>
                    <span className="shrink-0 tabular-nums text-[#B81104]">
                      {t(`${tm.courses} courses · ${tm.students} students`, `${tm.courses} مقررات · ${tm.students} طالب`)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#E8E3D9] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, ((tm.courses || 0) / maxDepartmentCourses) * 100)}%`,
                        backgroundColor: '#16845B',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (role === 'Academic Staff') {
    const sections = Array.isArray(analytics?.sections) ? analytics.sections : [];
    const enrolledStudents = sections.reduce((sum, section) => sum + section.enrolled, 0);
    const gradedSections = sections.filter((section) => section.average_grade != null);
    const cohortAverage = gradedSections.length ? (gradedSections.reduce((sum, section) => sum + Number(section.average_grade), 0) / gradedSections.length).toFixed(1) : '—';
    const gradeDataSections = gradedSections.length;
    const weakestSection = gradedSections.reduce((low, section) => (!low || Number(section.average_grade) < Number(low.average_grade) ? section : low), null);

    return (
      <section className="page-enter space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-[11px] font-bold tracking-widest text-[#6E645D] uppercase">
              {t('ACADEMIC AFFAIRS · FACULTY ANALYTICS', 'الشؤون الأكاديمية · تحليلات هيئة التدريس')}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#302521] sm:text-3xl">
              {t('Academic Affairs & Cohort Analytics', 'الشؤون الأكاديمية وتحليلات الدفعة')}
            </h1>
            <p className="mt-1 text-sm text-[#6E645D]">
              {t(
                'Monitor section-level mastery, student attendance thresholds, grade publication pipeline, and advisee petitions.',
                'تابع إتقان المقررات عبر الشُعب، ومؤشرات الحضور، وحالة نشر الدرجات، والتماسات الطلاب المرشدين.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => navigate('registration')}
              className="min-h-[42px] rounded-xl border border-[#E8E3D9] bg-white px-4 py-2 text-xs font-bold text-[#302521] hover:border-[#B81104] hover:text-[#B81104]"
            >
              {t('Advisee Course Approvals', 'اعتماد تسجيل الطلاب')}
            </button>
            <button
              type="button"
              onClick={() => navigate('grading')}
              className="min-h-[42px] rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-white hover:bg-[#940E03]"
            >
              {t('Open Gradebook & Builder', 'فتح سجل الدرجات')}
            </button>
          </div>
        </div>

        <ProfileHubNav />
        {analyticsLoading ? <p role="status" className="text-xs text-[#6E645D]">{t('Loading live analytics...', 'Loading live analytics...')}</p> : analyticsError ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"><span>{analyticsError}</span><button type="button" onClick={loadAnalytics} className="font-bold underline">{t('Retry', 'Retry')}</button></div> : null}

        {/* Faculty KPIs */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="cohort-card p-5">
            <span className="text-xs font-semibold text-[#6E645D]">
              {t('Enrolled Students', 'إجمالي الطلاب المسجلين')}
            </span>
            <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">{enrolledStudents}</p>
            <p className="mt-1 text-xs text-[#16845B] font-semibold">
              {t('Across ' + sections.length + ' assigned sections', '\u0639\u0628\u0631 ' + sections.length + ' \u0634\u0639\u0628 \u0645\u0633\u0646\u062f\u0629')}
            </p>
          </div>

          <div className="cohort-card p-5">
            <span className="text-xs font-semibold text-[#6E645D]">
              {t('Cohort Mastery Average', 'متوسط إتقان الدفعة')}
            </span>
            <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">{cohortAverage === '—' ? '—' : `${cohortAverage}%`}</p>
            <p className="mt-1 text-xs text-[#B76E00] font-semibold">
              {weakestSection
                ? t(`Lowest: ${weakestSection.course_code} ${weakestSection.section} at ${Number(weakestSection.average_grade).toFixed(1)}%`,
                    `الأدنى: ${weakestSection.course_code} ${weakestSection.section} بنسبة ${Number(weakestSection.average_grade).toFixed(1)}٪`)
                : t('No graded sections yet', 'لا توجد شعب مُقيّمة بعد')}
            </p>
          </div>

          <div className="cohort-card p-5">
            <span className="text-xs font-semibold text-[#6E645D]">
              {t('Sections with Grade Data', '\u0627\u0644\u0634\u0639\u0628 \u0627\u0644\u062a\u064a \u062a\u062a\u0648\u0641\u0631 \u0644\u0647\u0627 \u062f\u0631\u062c\u0627\u062a')}
            </span>
            <p className="mt-2 text-3xl font-extrabold text-[#B81104] tabular-nums">{gradeDataSections}</p>
            <p className="mt-1 text-xs text-[#6E645D]">
              {t(gradeDataSections + ' of ' + sections.length + ' assigned sections', gradeDataSections + ' \u0645\u0646 ' + sections.length + ' \u0634\u0639\u0628\u0629 \u0645\u0633\u0646\u062f\u0629')}
            </p>
          </div>

          <div className="cohort-card p-5">
            <span className="text-xs font-semibold text-[#6E645D]">
              {t('Advisee Petitions', 'التماسات الإرشاد الأكاديمي')}
            </span>
            <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">
              {livePetitions.length}
            </p>
            <p className="mt-1 text-xs text-[#B81104] font-semibold">
              {t('Awaiting university review', 'يتطلب قرار المرشد الأكاديمي')}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Topic Mastery Heatmap */}
          <div className="cohort-card p-6 lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#302521]">
                  {t('Section Performance Overview', 'نظرة عامة على أداء الشعب')}
                </h2>
                <p className="text-xs text-[#6E645D]">
                  {t('Average grade, attendance and seat use for each section you teach', 'متوسط الدرجات والحضور وإشغال المقاعد لكل شعبة تدرّسها')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('assistant')}
                className="rounded-lg bg-[#FFFACD] px-3 py-1.5 text-xs font-bold text-[#B81104] hover:bg-[#FFF2B5]"
              >
                {t('Draft Revision Quiz with AI', 'إنشاء مراجعة بالمساعد الذكي')}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-[#E8E3D9] text-[#6E645D]">
                    <th className="py-2.5 pe-3 font-semibold text-start">{t('Section', 'الشعبة')}</th>
                    <th className="px-2 py-2.5 font-semibold text-center">{t('Avg grade', 'متوسط الدرجات')}</th>
                    <th className="px-2 py-2.5 font-semibold text-center">{t('Attendance', 'الحضور')}</th>
                    <th className="px-2 py-2.5 font-semibold text-center">{t('Seat use', 'إشغال المقاعد')}</th>
                    <th className="ps-2 py-2.5 font-semibold text-end">{t('Status', 'الحالة')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E3D9]">
                  {sections.map((row) => {
                    const avg = row.average_grade == null ? null : Number(row.average_grade);
                    const state = avg == null ? 'No grades yet' : avg >= 80 ? 'Mastered' : avg >= 65 ? 'Developing' : 'Needs Intervention';
                    return (
                      <tr key={row.id}>
                        <td className="py-3 pe-3">
                          <span className="block font-semibold text-[#302521]">
                            {row.course_code} · {row.course_title}
                          </span>
                          <span className="text-[11px] text-[#6E645D]">
                            {t(`Section ${row.section} · ${row.enrolled} enrolled`, `الشعبة ${row.section} · ${row.enrolled} مسجل`)}
                          </span>
                        </td>
                        {[row.average_grade, row.attendance, row.capacity ? (row.enrolled / row.capacity) * 100 : null].map((val, i) => (
                          <td key={i} className="px-1.5 py-2 text-center tabular-nums">
                            <span
                              className={`inline-block min-w-[46px] rounded-md px-2 py-1 font-bold ${
                                val >= 80
                                  ? 'bg-[#E8F5EC] text-[#16845B]'
                                  : val >= 65
                                    ? 'bg-[#FFFACD] text-[#80540D]'
                                    : 'bg-[#FFE9E5] text-[#9E1C0E]'
                              }`}
                            >
                              {val == null ? '—' : `${Number(val).toFixed(1)}%`}
                            </span>
                          </td>
                        ))}
                        <td className="ps-2 py-2 text-end">
                          <StatusBadge status={state} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Advisee & Attendance Watchlist */}
          <div className="cohort-card p-6 lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#302521]">
                {t('Section Attendance Watch (85%)', 'متابعة حضور الشعب (٨٥٪)')}
              </h2>
              <Users className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
            </div>

            <div className="space-y-3">
              {advisees.map((st) => {
                const lowAttendance = st.attendance != null && Number(st.attendance) < 85;
                return (
                  <div
                    key={st.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 ${
                      lowAttendance
                        ? 'border-[#C93636]/30 bg-[#FFE9E5]/40'
                        : 'border-[#E8E3D9] bg-[#FCFBF6]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-bold text-[#302521]">
                          {st.course_code} · {st.section}
                        </p>
                        {lowAttendance ? (
                          <StatusBadge status="Attendance Watch" label={t('Below 85%', 'أقل من ٨٥٪')} />
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-[#6E645D] tabular-nums">
                        {t('Avg grade', 'متوسط الدرجات')}: {st.average_grade == null ? '—' : `${Number(st.average_grade).toFixed(1)}%`} · {t('Attendance', 'الحضور')}: {st.attendance == null ? '—' : `${Number(st.attendance).toFixed(1)}%`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('grading')}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E8E3D9] bg-white px-3 py-1.5 text-xs font-semibold text-[#302521] hover:border-[#B81104] hover:text-[#B81104]"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('Message', 'مراسلة')}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Advisee Petitions Queue */}
        <div className="cohort-card p-6 space-y-4">
          <h2 className="text-base font-bold text-[#302521]">
            {t('Student Petitions Requiring Academic Staff Decision', 'الالتماسات الطلابية بانتظار قرار هيئة التدريس')}
          </h2>
          {petitionsError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{petitionsError}</p>}
          {petitionsLoading && <p role="status" className="text-xs text-[#6E645D]">{t('Loading academic petitions...', '\u062c\u0627\u0631\u064d \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u0627\u0644\u062a\u0645\u0627\u0633\u0627\u062a...')}</p>}
          <div className="divide-y divide-[#E8E3D9]">
            {livePetitions.map((pet) => (
              <div
                key={pet.id}
                className="flex flex-col justify-between gap-3 py-4 first:pt-1 last:pb-1 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#302521]">{pet.student}</span>
                    {pet.studentId ? <span className="text-xs text-[#6E645D]">({pet.studentId})</span> : null}
                    <StatusBadge status={pet.status} />
                  </div>
                  <p className="mt-1 text-xs font-semibold text-[#B81104]">
                    {lang === 'ar' ? pet.typeAr : pet.type} · {pet.date}
                  </p>
                  <p className="mt-1 text-xs text-[#6E645D]">{pet.detail}</p>
                  {pet.resolutionNote ? <p className="mt-1 text-xs font-semibold text-[#16845B]">{t('Decision', '\u0627\u0644\u0642\u0631\u0627\u0631')}: {pet.resolutionNote}</p> : null}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleReviewPetition(pet.id, 'approved')}
                    className="min-h-[38px] rounded-lg bg-[#16845B] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
                  >
                    {t('Approve', 'اعتماد')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReviewPetition(pet.id, 'rejected')}
                    className="min-h-[38px] rounded-lg border border-[#C93636]/40 bg-white px-3 py-1.5 text-xs font-bold text-[#C93636] hover:bg-[#FFE9E5]"
                  >
                    {t('Decline', 'رفض')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // STUDENT VIEW — Personal Academic Affairs & Analytics (#11)
  const gpaHistory = Array.isArray(analytics?.gpa) ? analytics.gpa : [];
  const studentCourses = withCourseAttendance(Array.isArray(data?.courses) ? data.courses : [], analytics?.courses);
  const latestGpa = gpaHistory[gpaHistory.length - 1];
  const degree = analytics?.degree;
  const completedCredits = degree?.completed ?? latestGpa?.credits ?? 0;
  const totalCredits = degree?.required ?? 0;
  const creditPercent = totalCredits ? Math.round((completedCredits / totalCredits) * 100) : 0;
  const currentAttendance = analytics?.attendance?.attendance;
  const attendanceBelowMinimum = currentAttendance != null && Number(currentAttendance) < 85;

  return (
    <section className="page-enter space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-bold tracking-widest text-[#6E645D] uppercase">
            {t('ACADEMIC AFFAIRS · STUDENT ANALYTICS', 'الشؤون الأكاديمية · تحليلات الطالب')}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#302521] sm:text-3xl">
            {t('Academic Affairs & Progress Analytics', 'الشؤون الأكاديمية وتحليلات الأداء')}
          </h1>
          <p className="mt-1 text-sm text-[#6E645D]">
            {t(
              'Track your GPA progression, attendance thresholds, credit completion, what-if projections, and official petitions.',
              'تابع تطور معدلك التراكمي ونسب الحضور والساعات المكتملة والتوقعات والالتماسات الأكاديمية.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('registration')}
          className="min-h-[42px] rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-white hover:bg-[#940E03]"
        >
          {t('Go to Course Registration', 'الانتقال لتسجيل المقررات')}
        </button>
      </div>

      <ProfileHubNav />
      {analyticsLoading ? <p role="status" className="text-xs text-[#6E645D]">{t('Loading live analytics...', 'Loading live analytics...')}</p> : analyticsError ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"><span>{analyticsError}</span><button type="button" onClick={loadAnalytics} className="font-bold underline">{t('Retry', 'Retry')}</button></div> : null}

      {/* Student 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="cohort-card p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6E645D]">
            <span>{t('Cumulative GPA', 'المعدل التراكمي')}</span>
            <TrendingUp className="h-4 w-4 text-[#16845B]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">
            {latestGpa?.cumulative_gpa == null ? '—' : Number(latestGpa.cumulative_gpa).toFixed(2)} <span className="text-sm font-medium text-[#6E645D]">/ 4.00</span>
          </p>
          <p className="mt-1 text-xs font-semibold text-[#16845B]">
            {t('+0.08 vs Spring 2026', '+0.08 عن ربيع ٢٠٢٦')}
          </p>
        </div>

        <div className="cohort-card p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6E645D]">
            <span>{t('Current Term Average', 'معدل الفصل الحالي')}</span>
            <Award className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">{latestGpa?.term_gpa == null ? '—' : `${Number(latestGpa.term_gpa).toFixed(2)} GPA`}</p>
          <p className="mt-1 text-xs text-[#6E645D]">
            {t('Dean’s List Honoree', 'مُدرج بقائمة العميد للشرف')}
          </p>
        </div>

        <div className="cohort-card p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6E645D]">
            <span>{t('Credits Earned', 'الساعات المعتمدة المكتملة')}</span>
            <BookOpen className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">
            {completedCredits} <span className="text-sm font-medium text-[#6E645D]">/ {totalCredits}</span>
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#EFECE5]">
            <div className="h-full rounded-full bg-[#B81104]" style={{ width: `${creditPercent}%` }} />
          </div>
        </div>

        <div className="cohort-card p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6E645D]">
            <span>{t('Overall Attendance', 'نسبة الحضور الإجمالية')}</span>
            <CheckCircle2 className="h-4 w-4 text-[#16845B]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-[#302521] tabular-nums">{currentAttendance == null ? '—' : `${Number(currentAttendance).toFixed(1)}%`}</p>
          <p className={`mt-1 text-xs font-semibold ${attendanceBelowMinimum ? 'text-[#B81104]' : 'text-[#16845B]'}`}>
            {currentAttendance == null
              ? t('No confirmed attendance yet', 'لا يوجد حضور مؤكد بعد')
              : attendanceBelowMinimum
                ? t('Below the 85% minimum threshold', 'أقل من الحد الأدنى المطلوب ٨٥٪')
                : t('Above 85% minimum threshold', 'أعلى من الحد الأدنى المطلوب ٨٥٪')}
          </p>
        </div>
      </div>

      {/* Semester GPA Chart + Course Standing Table */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="cohort-card p-6 lg:col-span-5 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-[#302521]">
              {t('Semester GPA Progression', 'تطور المعدل الفصلي')}
            </h2>
            <p className="text-xs text-[#6E645D]">
              {t('Four-term trajectory across completed credit hours', 'المسار عبر آخر ٤ فصول دراسية')}
            </p>
          </div>

          <div className="mt-6 flex items-end justify-between gap-3 h-44 pt-4">
            {gpaHistory.map((item, idx, history) => {
              const gpaValue = Number(item.term_gpa || 0);
              const heightPct = Math.round((gpaValue / 4.0) * 100);
              const isLatest = idx === history.length - 1;
              return (
                <div key={`${item.term}-${idx}`} className="flex flex-1 flex-col items-center gap-2 h-full justify-end">
                  <span className="text-xs font-extrabold text-[#302521] tabular-nums">
                    {gpaValue.toFixed(2)}
                  </span>
                  <div className="w-full max-w-[54px] flex-1 flex items-end rounded-lg bg-[#FCFBF6] p-1 border border-[#E8E3D9]">
                    <div
                      className={`w-full rounded-md transition-all ${
                        isLatest ? 'bg-[#B81104]' : 'bg-[#E9DBA9]'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="text-center text-[10px] font-semibold text-[#6E645D] leading-tight">
                    {item.term}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="cohort-card p-6 lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#302521]">
                {t('Course Grades & Attendance vs. 85% Rule', 'درجات المقررات ونسبة الحضور مقارنة بالحد الأدنى ٨٥٪')}
              </h2>
              <p className="text-xs text-[#6E645D]">
                {t('Click any course to open its full workspace', 'اضغط على أي مقرر لفتح مساحته الكاملة')}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-[#E8E3D9] text-[#6E645D]">
                  <th className="py-2.5 pe-3 font-semibold text-start">{t('Course', 'المقرر')}</th>
                  <th className="px-2 py-2.5 font-semibold text-center">{t('Credits', 'الساعات')}</th>
                  <th className="px-2 py-2.5 font-semibold text-center">{t('Grade', 'الدرجة')}</th>
                  <th className="px-2 py-2.5 font-semibold text-center">{t('Attendance', 'الحضور')}</th>
                  <th className="ps-2 py-2.5 font-semibold text-end">{t('Standing', 'الوضع')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E3D9]">
                {studentCourses.map((c) => {
                  const attOk = c.attendance == null || c.attendance >= 90;
                  return (
                    <tr key={c.id} className="hover:bg-[#FCFBF6]">
                      <td className="py-3 pe-3">
                        <button
                          type="button"
                          onClick={() => navigate('courses', { courseId: c.id, courseTab: 'Grades' })}
                          className="text-start font-bold text-[#302521] hover:text-[#B81104]"
                        >
                          {c.id} · {lang === 'ar' ? c.nameAr : c.name}
                        </button>
                      </td>
                      <td className="px-2 py-3 text-center tabular-nums">{c.credits}</td>
                      <td className="px-2 py-3 text-center font-bold text-[#302521] tabular-nums">{pct(c.grade)}</td>
                      <td className="px-2 py-3 text-center tabular-nums">
                        <span className={c.attendance != null && c.attendance < 88 ? 'font-bold text-[#B76E00]' : 'font-semibold text-[#16845B]'}>
                          {pct(c.attendance)}
                        </span>
                      </td>
                      <td className="ps-2 py-3 text-end">
                        <StatusBadge
                          status={attOk ? 'Approved' : 'Developing'}
                          label={attOk ? t('On Track', 'منتظم') : t('Monitor', 'متابعة')}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* What-If Calculator + Academic Petitions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="cohort-card p-6 lg:col-span-5 space-y-4">
          <div className="flex items-center gap-2">
            <Calculator className="h-5 w-5 text-[#B81104]" aria-hidden="true" />
            <h2 className="text-base font-bold text-[#302521]">
              {t('What-If Grade & GPA Simulator', 'محاكاة الدرجات والمعدل التراكمي')}
            </h2>
          </div>
          <p className="text-xs text-[#6E645D]">
            {t('Weights: 60% Coursework + 40% Final Exam. Scenario preview only.', 'الأوزان: ٦٠٪ أعمال السنة + ٤٠٪ الامتحان النهائي (معاينة تقديرية).')}
          </p>

          <div className="space-y-3">
            <div>
              <label htmlFor="calc-coursework" className="flex justify-between text-xs font-semibold text-[#302521] mb-1">
                <span>{t('Current Coursework (%)', 'درجة أعمال السنة (٪)')}</span>
                <span className="tabular-nums text-[#B81104]">{courseworkScore}%</span>
              </label>
              <input
                id="calc-coursework"
                type="range"
                min="0"
                max="100"
                value={courseworkScore}
                onChange={(e) => setCourseworkScore(Number(e.target.value))}
                className="w-full accent-[#B81104]"
              />
            </div>

            <div>
              <label htmlFor="calc-final" className="flex justify-between text-xs font-semibold text-[#302521] mb-1">
                <span>{t('Expected Final Exam (%)', 'الدرجة المتوقعة للنهائي (٪)')}</span>
                <span className="tabular-nums text-[#B81104]">{expectedFinal}%</span>
              </label>
              <input
                id="calc-final"
                type="range"
                min="0"
                max="100"
                value={expectedFinal}
                onChange={(e) => setExpectedFinal(Number(e.target.value))}
                className="w-full accent-[#B81104]"
              />
            </div>
          </div>

          <div className="cohort-lemon-panel rounded-xl p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#6E645D]">{t('Projected Result', 'النتيجة المتوقعة')}</p>
              <p className="text-2xl font-extrabold text-[#B81104] tabular-nums">{projectedScore}%</p>
            </div>
            <div className="text-end">
              <p className="text-xs font-semibold text-[#6E645D]">{t('Est. Term GPA', 'المعدل المتوقع')}</p>
              <p className="text-2xl font-extrabold text-[#302521] tabular-nums">{projectedGpa}</p>
            </div>
          </div>
        </div>

        {/* Academic Petitions */}
        <div className="cohort-card p-6 lg:col-span-7 space-y-5">
          <form onSubmit={handlePetitionSubmit} className="space-y-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[#302521]">
                {t('Submit Official Academic Petition', 'تقديم التماس أكاديمي رسمي')}
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <label htmlFor="petition-type" className="sr-only">
                  {t('Petition Type', 'نوع الطلب')}
                </label>
                <select
                  id="petition-type"
                  value={petitionType}
                  onChange={(e) => setPetitionType(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#D6CFC1] bg-white px-3 text-xs font-semibold text-[#302521]"
                >
                  <option value="Course Overload / Schedule Adjustment">
                    {t('Course / Schedule Petition', 'تعديل جدول / تسجيل')}
                  </option>
                  <option value="Grade Review Request">
                    {t('Grade Review Request', 'طلب مراجعة درجة')}
                  </option>
                  <option value="Attendance Excuse (Medical)">
                    {t('Attendance Excuse', 'عذر غياب')}
                  </option>
                  <option value="Profile Record Correction">
                    {t('Profile Record Correction', 'تصحيح بيانات السجل')}
                  </option>
                </select>
              </div>
              <div className="sm:col-span-2 flex gap-2">
                <input
                  type="text"
                  required
                  value={petitionDetail}
                  onChange={(e) => setPetitionDetail(e.target.value)}
                  placeholder={t('Describe your request for Academic Affairs…', 'اكتب تفاصيل الالتماس للشؤون الأكاديمية…')}
                  className="min-h-[42px] flex-1 rounded-xl border border-[#D6CFC1] bg-white px-3 text-xs text-[#302521] focus:border-[#B81104] focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#B81104] px-4 text-xs font-bold text-white hover:bg-[#940E03]"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('Submit', 'إرسال')}</span>
                </button>
              </div>
            </div>
          </form>

          {petitionsError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{petitionsError}</p>}
          {petitionsLoading && <p role="status" className="text-xs text-[#6E645D]">{t('Loading your petitions...', '\u062c\u0627\u0631\u064d \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u062a\u0645\u0627\u0633\u0627\u062a\u0643...')}</p>}
          <div className="divide-y divide-[#E8E3D9] border-t border-[#E8E3D9] pt-2">
            {studentPetitions.map((pet) => (
              <div key={pet.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div>
                  <p className="font-bold text-[#302521]">{lang === 'ar' ? pet.typeAr : pet.type}</p>
                  <p className="text-[#6E645D]">{pet.detail}</p>
                  {pet.resolutionNote ? <p className="mt-1 text-[11px] font-semibold text-[#16845B]">{t('Decision', '\u0627\u0644\u0642\u0631\u0627\u0631')}: {pet.resolutionNote}</p> : null}
                </div>
                <StatusBadge status={pet.status} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

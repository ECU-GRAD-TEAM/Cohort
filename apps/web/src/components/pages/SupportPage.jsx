import React, { useEffect, useState } from 'react';
import { HelpCircle, LifeBuoy, MapPin, Send } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';
import { StatusBadge } from '../common/StatusBadge';

const STUDENT_CATEGORIES = [
  { value: 'Academic Advising', en: 'Academic Advising', ar: 'الإرشاد الأكاديمي' },
  { value: 'Registrar & Registration', en: 'Registrar & Registration', ar: 'التسجيل وشؤون الخريجين' },
  { value: 'Lab & Room Facilities', en: 'Lab & Room Facilities', ar: 'المعامل والقاعات الدراسية' },
  { value: 'Portal & Accessibility', en: 'Portal & Accessibility', ar: 'البوابة وسهولة الوصول' },
];

const STAFF_CATEGORIES = [
  { value: 'Classroom & Lab IT', en: 'Classroom & Lab IT', ar: 'الدعم التقني للقاعات والمعامل' },
  { value: 'Grading & Assessment Portal', en: 'Grading & Assessment Portal', ar: 'بوابة الرصد والتقييم' },
  { value: 'Department Logistics', en: 'Department Logistics', ar: 'اللوجستيات وحجوزات القاعات' },
  { value: 'Registrar Escalation', en: 'Registrar Escalation', ar: 'تصعيد لشؤون التسجيل' },
];

export function SupportPage() {
  const { role, lang, t, profile, data, setData, navigate, showToast, logAudit } = useCohort();
  const isAdmin = role === 'Administrator';
  const isStaff = role === 'Academic Staff';
  const canResolve = isAdmin || isStaff;
  const categories = role === 'Student' ? STUDENT_CATEGORIES : STAFF_CATEGORIES;

  const [category, setCategory] = useState(categories[0].value);
  const [subject, setSubject] = useState('');
  const [details, setDetails] = useState('');

  useEffect(() => {
    setCategory((role === 'Student' ? STUDENT_CATEGORIES : STAFF_CATEGORIES)[0].value);
  }, [role]);

  const tickets = data.supportTickets || [];

  const handleUpdateTicketStatus = (ticketId, nextStatus) => {
    setData((prev) => ({
      ...prev,
      supportTickets: (prev.supportTickets || []).map((tk) =>
        tk.id === ticketId ? { ...tk, status: nextStatus } : tk
      ),
    }));
    logAudit(`Support Ticket ${nextStatus}`, ticketId, `Marked ticket ${ticketId} as ${nextStatus}.`);
    showToast(
      t(
        `Ticket updated to ${nextStatus}.`,
        `تم تحديث حالة التذكرة إلى ${nextStatus === 'Resolved' ? 'تم الحل' : nextStatus}.`
      )
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleanSubject = subject.trim();
    const cleanDetails = details.trim();
    if (cleanSubject.length < 5 || cleanDetails.length < 10) {
      showToast(
        t(
          'Enter a clear subject (min 5 chars) and details (min 10 chars).',
          'يرجى إدخال موضوع واضح (٥ أحرف على الأقل) وتفاصيل كافية.'
        )
      );
      return;
    }
    const newTicket = {
      id: `sup-${Date.now()}`,
      category,
      subject: cleanSubject,
      subjectAr: cleanSubject,
      details: cleanDetails,
      requesterName: profile.name,
      requesterRole: role,
      priority: role === 'Student' ? 'Normal' : 'High',
      assignedTo: category === 'Academic Advising' ? 'Dr. Leila Hassan' : 'Mr. Tarek Mansour',
      internalNotes: [],
      status: role === 'Student' && category === 'Academic Advising' ? 'Pending Advisor' : 'Under Review',
      date: new Date().toISOString().slice(0, 10),
    };
    setData((prev) => ({
      ...prev,
      supportTickets: [newTicket, ...(prev.supportTickets || [])],
    }));
    logAudit('Support Ticket Submitted', newTicket.id, `${newTicket.category} · ${cleanSubject}`);
    setSubject('');
    setDetails('');
    showToast(t('Support request submitted', 'تم إرسال طلب الدعم بنجاح'));
  };

  return (
    <section className="page-enter space-y-6">
      <div className="cohort-card bg-white rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold tracking-widest uppercase text-[#B81104]">
            {t('HELP & ACADEMIC SUPPORT', 'المساعدة والدعم الأكاديمي')}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#302521] mt-1">
            {isAdmin
              ? t('Campus Support Triage & Service Desk', 'مكتب فرز طلبات الدعم الجامعي')
              : t('Student & Staff Support Desk', 'مكتب دعم الطلاب وهيئة التدريس')}
          </h1>
          <p className="text-sm text-[#6E645D] mt-1">
            {role === 'Student'
              ? t(
                  'Contact Student Affairs, Registrar desk, or technical support.',
                  'تواصل مع شؤون الطلاب أو مكتب التسجيل أو الدعم الفني.'
                )
              : isAdmin
                ? t(
                    'Review, assign, and resolve escalated tickets across students, labs, and faculties.',
                    'مراجعة وتعيين وإغلاق تذاكر الدعم المصعّدة عبر الكليات والمعامل.'
                  )
                : t(
                    'Submit faculty classroom IT, grading portal, or department logistics tickets.',
                    'إرسال طلبات دعم القاعات الدراسية أو نظام الدرجات.'
                  )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('map')}
          className="self-start inline-flex min-h-[44px] items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#E8E3D9] text-xs font-bold text-[#302521] hover:border-[#B81104]"
        >
          <MapPin className="w-4 h-4 text-[#B81104]" aria-hidden="true" />
          <span>{t('Find Admin Offices on Map', 'مواقع المكاتب على الخريطة')}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={handleSubmit} className="lg:col-span-7 cohort-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <LifeBuoy className="w-5 h-5 text-[#B81104]" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-[#302521]">
              {t('Submit New Support Ticket', 'فتح تذكرة دعم جديدة')}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="support-category" className="block text-xs font-bold text-[#6E645D] mb-1">
                {t('Department / Category', 'القسم المختص')}
              </label>
              <select
                id="support-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#E8E3D9] bg-white px-3 py-2 text-sm text-[#302521]"
              >
                {categories.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {t(cat.en, cat.ar)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="support-subject" className="block text-xs font-bold text-[#6E645D] mb-1">
                {t('Subject', 'الموضوع')} *
              </label>
              <input
                id="support-subject"
                type="text"
                required
                maxLength={140}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={t('Short summary of your request', 'ملخص مختصر للطلب')}
                className="w-full min-h-[44px] rounded-xl border border-[#E8E3D9] bg-white px-3 py-2 text-sm text-[#302521]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="support-details" className="block text-xs font-bold text-[#6E645D] mb-1">
              {t('Details', 'التفاصيل')} *
            </label>
            <textarea
              id="support-details"
              rows={3}
              required
              maxLength={1000}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder={t(
                'Include course code, lab room, or petition ID if relevant...',
                'اذكر رمز المقرر أو رقم المعمل أو الطلب إن وجد...'
              )}
              className="w-full rounded-xl border border-[#E8E3D9] bg-white p-3 text-sm text-[#302521]"
            />
          </div>

          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 rounded-xl bg-[#B81104] text-[#FFFACD] text-sm font-bold hover:bg-[#940E03]"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>{t('Submit Ticket', 'إرسال الطلب')}</span>
          </button>
        </form>

        <div className="lg:col-span-5 cohort-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-[#B81104]" aria-hidden="true" />
              <h2 className="text-base font-extrabold text-[#302521]">
                {t('Recent Requests', 'الطلبات السابقة')}
              </h2>
            </div>
            {isAdmin ? (
              <button
                type="button"
                onClick={() => navigate('admin-governance')}
                className="text-xs font-bold text-[#B81104] hover:underline"
              >
                {t('Open Dossier Queue →', 'قائمة الحوكمة ←')}
              </button>
            ) : null}
          </div>

          <div className="space-y-2.5">
            {tickets.map((tk) => (
              <div
                key={tk.id}
                className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#960D03]">{tk.category}</span>
                  <StatusBadge status={tk.status} />
                </div>
                <p className="text-sm font-bold text-[#302521]">
                  {lang === 'ar' && tk.subjectAr ? tk.subjectAr : tk.subject}
                </p>
                {tk.details ? <p className="text-xs text-[#6E645D]">{tk.details}</p> : null}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p className="text-[11px] text-[#6E645D] tabular-nums">{tk.date}</p>
                  {canResolve && tk.status !== 'Resolved' ? (
                    <button
                      type="button"
                      onClick={() => handleUpdateTicketStatus(tk.id, 'Resolved')}
                      className="rounded-lg bg-[#16845B] px-2.5 py-1 text-[11px] font-bold text-white hover:opacity-90"
                    >
                      {t('Mark Resolved', 'إغلاق كمحلول')}
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

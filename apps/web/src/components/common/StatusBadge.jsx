import React from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, Clock } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

const STATUS_STYLES = {
  Published: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  Approved: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  Confirmed: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  Active: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  'In Office': { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  Available: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  Open: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  Graded: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  Submitted: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  Mastered: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  Resolved: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },
  Completed: { bg: 'bg-[#E8F5EC]', text: 'text-[#16845B]', border: 'border-[#16845B]/25', Icon: CheckCircle2 },

  Pending: { bg: 'bg-[#FFF4D4]', text: 'text-[#80540D]', border: 'border-[#B76E00]/25', Icon: Clock },
  'Pending Advisor': { bg: 'bg-[#FFF4D4]', text: 'text-[#80540D]', border: 'border-[#B76E00]/25', Icon: Clock },
  'Under Review': { bg: 'bg-[#FFF4D4]', text: 'text-[#80540D]', border: 'border-[#B76E00]/25', Icon: Clock },
  'Needs Information': { bg: 'bg-[#FFF4D4]', text: 'text-[#80540D]', border: 'border-[#B76E00]/25', Icon: AlertTriangle },
  Upcoming: { bg: 'bg-[#FFF4D4]', text: 'text-[#80540D]', border: 'border-[#B76E00]/25', Icon: Clock },
  Admitted: { bg: 'bg-[#FFF4D4]', text: 'text-[#80540D]', border: 'border-[#B76E00]/25', Icon: Clock },
  Waitlisted: { bg: 'bg-[#FFF4D4]', text: 'text-[#80540D]', border: 'border-[#B76E00]/25', Icon: Clock },
  Developing: { bg: 'bg-[#FFF4D4]', text: 'text-[#80540D]', border: 'border-[#B76E00]/25', Icon: AlertTriangle },
  'Attendance Watch': { bg: 'bg-[#FFF4D4]', text: 'text-[#80540D]', border: 'border-[#B76E00]/25', Icon: AlertTriangle },

  'Needs review': { bg: 'bg-[#FFE9E5]', text: 'text-[#9E1C0E]', border: 'border-[#C93636]/25', Icon: AlertTriangle },
  'Needs Intervention': { bg: 'bg-[#FFE9E5]', text: 'text-[#9E1C0E]', border: 'border-[#C93636]/25', Icon: AlertTriangle },
  Escalated: { bg: 'bg-[#FFE9E5]', text: 'text-[#9E1C0E]', border: 'border-[#C93636]/25', Icon: AlertTriangle },
  Overdue: { bg: 'bg-[#FFE9E5]', text: 'text-[#9E1C0E]', border: 'border-[#C93636]/25', Icon: AlertTriangle },
  Rejected: { bg: 'bg-[#FFE9E5]', text: 'text-[#9E1C0E]', border: 'border-[#C93636]/25', Icon: XCircle },
  Suspended: { bg: 'bg-[#FFE9E5]', text: 'text-[#9E1C0E]', border: 'border-[#C93636]/25', Icon: XCircle },
  Hold: { bg: 'bg-[#FFE9E5]', text: 'text-[#9E1C0E]', border: 'border-[#C93636]/25', Icon: XCircle },

  Scheduled: { bg: 'bg-[#FFFACD]', text: 'text-[#960D03]', border: 'border-[#E9DBA9]', Icon: Info },
  'In Lecture': { bg: 'bg-[#FFFACD]', text: 'text-[#960D03]', border: 'border-[#E9DBA9]', Icon: Info },
  'In Lab C-102': { bg: 'bg-[#FFFACD]', text: 'text-[#960D03]', border: 'border-[#E9DBA9]', Icon: Info },
  Graduated: { bg: 'bg-[#FFFACD]', text: 'text-[#960D03]', border: 'border-[#E9DBA9]', Icon: CheckCircle2 },

  Draft: { bg: 'bg-[#F3EFE6]', text: 'text-[#5D514A]', border: 'border-[#E8E3D9]', Icon: Clock },
  Archived: { bg: 'bg-[#F3EFE6]', text: 'text-[#5D514A]', border: 'border-[#E8E3D9]', Icon: Info },
  Withdrawn: { bg: 'bg-[#F3EFE6]', text: 'text-[#5D514A]', border: 'border-[#E8E3D9]', Icon: Info },
};

const STATUS_LABELS_AR = {
  Published: 'منشور',
  Approved: 'معتمد',
  Confirmed: 'مؤكد',
  Active: 'نشط',
  'In Office': 'متاح بالمكتب',
  Available: 'متاح',
  Open: 'مفتوح',
  Graded: 'تم التقييم',
  Submitted: 'تم التسليم',
  Mastered: 'متقن',
  Resolved: 'تم الحل',
  Completed: 'مكتمل',
  Draft: 'مسودة',
  Pending: 'قيد الانتظار',
  'Pending Advisor': 'بانتظار المرشد',
  'Under Review': 'قيد المراجعة',
  'Needs Information': 'بانتظار معلومات إضافية',
  Upcoming: 'قادم',
  Admitted: 'مقبول مستجد',
  Waitlisted: 'قائمة الانتظار',
  Developing: 'قيد التطور',
  'Attendance Watch': 'تنبيه حضور',
  'Needs review': 'يتطلب مراجعة',
  'Needs Intervention': 'يتطلب تدخلاً',
  Escalated: 'مُصعّد',
  Overdue: 'متأخر',
  Rejected: 'مرفوض',
  Suspended: 'موقوف',
  Hold: 'إيقاف مؤقت',
  Scheduled: 'مجدول',
  'In Lecture': 'في محاضرة',
  'In Lab C-102': 'بمعمل C-102',
  Graduated: 'خريج',
  Archived: 'مؤرشف',
  Withdrawn: 'منسحب',
};

export function StatusBadge({ status, label }) {
  const { lang } = useCohort();
  const cfg = STATUS_STYLES[status] || {
    bg: 'bg-[#F3EFE6]',
    text: 'text-[#5D514A]',
    border: 'border-[#E8E3D9]',
    Icon: Info,
  };
  const Icon = cfg.Icon;
  const displayLabel = label || (lang === 'ar' ? STATUS_LABELS_AR[status] || status : status);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${cfg.bg} ${cfg.text} ${cfg.border}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{displayLabel}</span>
    </span>
  );
}

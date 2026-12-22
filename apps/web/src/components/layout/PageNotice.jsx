import React from 'react';
import { Info, Loader2 } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

// What each page shows: 'live' pages read the university's records, 'mixed' pages combine them with
// sample sections, 'preview' pages are sample data only. Pages not listed need no notice.
const PAGE_NOTES = {
  dashboard: {
    kind: 'mixed',
    en: 'Your courses, timetable, credit hours, GPA, exams, academic dates and attendance are live. Assignments, quizzes, appointments and announcements are sample data for now.',
    ar: 'مقرراتك وجدولك وساعاتك المعتمدة ومعدلك وامتحاناتك وتواريخك الأكاديمية وحضورك بيانات حقيقية. التكليفات والاختبارات والحجوزات والإعلانات بيانات تجريبية حاليًا.',
  },
  courses: {
    kind: 'mixed',
    en: 'Your courses, sections, teachers, materials and published grades are live. Assignments, quizzes, attendance and discussions on this page are sample data for now.',
    ar: 'مقرراتك وشعبك ومحاضروك وموادك الدراسية ودرجاتك المنشورة بيانات حقيقية. التكليفات والاختبارات والحضور والنقاشات في هذه الصفحة بيانات تجريبية حاليًا.',
  },
  schedule: {
    kind: 'mixed',
    en: 'Your weekly classes are live. The month calendar of deadlines and appointments is sample data for now.',
    ar: 'محاضراتك الأسبوعية بيانات حقيقية. تقويم الشهر للمواعيد النهائية والحجوزات بيانات تجريبية حاليًا.',
  },
  assistant: {
    kind: 'live',
    en: 'All assistant modes use the authenticated Cohort AI service, with role-scoped university records, supported document attachments and saved conversations. University policy can disable student access or lock it during assigned active examinations.',
    ar: 'تستخدم جميع أوضاع المساعد خدمة Cohort AI الموثقة، مع سجلات جامعية محددة حسب الصلاحيات ومرفقات مدعومة ومحادثات محفوظة. ويمكن لسياسة الجامعة إيقاف وصول الطلاب أو قفله أثناء الاختبارات النشطة المسندة إليهم.',
  },
  profile: {
    kind: 'mixed',
    en: 'Your name, email and university come from your account. Other details you add are saved on this device only.',
    ar: 'اسمك وبريدك وجامعتك من حسابك. التفاصيل الأخرى التي تضيفها تُحفظ على هذا الجهاز فقط.',
  },
  'academic-affairs': {
    kind: 'mixed',
    en: 'Academic petitions are submitted, loaded and reviewed against university records. Advisor details, advisee lists, grade projections and some institutional summaries are illustrative or calculated locally.',
    ar: 'تُقدَّم الالتماسات الأكاديمية وتُحمّل وتُراجع باستخدام سجلات الجامعة. بيانات المرشدين وقوائم الطلاب والتوقعات وبعض الملخصات المؤسسية توضيحية أو تُحسب محليًا.',
  },
  grading: {
    kind: 'mixed',
    en: 'The teaching assessment, submission review, AI grading suggestions and model-answer workflows use connected services. The legacy gradebook, sample assignments/quizzes and grade-appeal interactions on this page are not all persisted as official records.',
    ar: 'تستخدم إدارة التقييمات ومراجعة التسليمات واقتراحات التصحيح بالذكاء الاصطناعي وإجراءات الإجابات النموذجية خدمات متصلة. لكن سجل الدرجات القديم والتكليفات والاختبارات التجريبية وبعض إجراءات التظلم لا تُحفظ كلها كسجلات رسمية.',
  },
  messages: {
    kind: 'live',
    en: 'Channels, direct and group messages, message history, reactions, reports and moderation are connected to university services.',
    ar: 'القنوات والرسائل المباشرة والجماعية وسجل الرسائل والتفاعلات والبلاغات والإشراف متصلة بخدمات الجامعة.',
  },
  map: {
    kind: 'mixed',
    en: 'Building, room and facility records are loaded from the university database. The visual campus layout is schematic; live turn-by-turn navigation, published opening hours and complete staff-location data are not provided.',
    ar: 'تُحمّل بيانات المباني والغرف والمرافق من قاعدة بيانات الجامعة. مخطط الحرم تخطيطي؛ ولا تتوفر ملاحة مباشرة أو ساعات عمل منشورة أو بيانات مكتملة لمواقع الموظفين.',
  },
  'lost-found': { kind: 'live', en: 'Lost and found reports are stored in university records. Members can contact reporters through secure messages, submit ownership claims, withdraw pending claims and review or decide claims on their own found-item reports.', ar: 'Lost and found reports are stored in university records. Members can contact reporters through secure messages, submit ownership claims, withdraw pending claims and review or decide claims on their own found-item reports.' },
  notifications: {
    kind: 'mixed',
    en: 'University announcements, event publications, survey releases, emergency alerts and read status are server-synchronized. Preferences are saved to your account. Desktop emergency notifications work while the app is open; external email/SMS/push delivery still requires provider credentials.',
    ar: 'تُحمّل إشعارات الجامعة من الخادم وتُزامن حالة القراءة. وقد تظهر أيضًا بعض الإشعارات التجريبية وتفضيلات الإشعارات المحفوظة محليًا.',
  },
  registration: {
    kind: 'mixed',
    en: 'Student registration and registrar enrolment creation, drop and withdrawal actions use university records. Waitlist promotion and advisor-specific approval workflows are not yet connected.',
    ar: 'يستخدم تسجيل الطلاب وإنشاء التسجيلات لدى المسجل وإجراءات الحذف والانسحاب سجلات الجامعة. لم تُربط بعد ترقية قوائم الانتظار ومسارات موافقة المرشد الأكاديمي.',
  },
  support: {
    kind: 'live',
    en: 'Support requests, ticket history and replies are submitted to and retrieved from the university service. Staff ticket handling is connected.',
    ar: 'تُرسل طلبات الدعم وسجل التذاكر والردود إلى خدمة الجامعة وتُسترجع منها. كما أن معالجة التذاكر من الموظفين متصلة.',
  },
  'admin-directory': {
    kind: 'mixed',
    en: 'The university directory, academic structure, role assignments and account lifecycle changes are saved through university services. New identity creation and CSV invitation imports remain unavailable until the authorized identity invitation service is configured.',
    ar: 'دليل الجامعة والهيكل الأكاديمي وتعيين الأدوار وتغييرات حالة الحسابات محفوظة عبر خدمات الجامعة. يظل إنشاء هويات جديدة واستيراد دعوات CSV غير متاحين حتى إعداد خدمة دعوات الهوية المعتمدة.',
  },
  'admin-governance': {
    kind: 'mixed',
    en: 'Petition and support queues, replies, announcements, university settings, AI governance policy, the policy register and the append-only audit trail are server-backed. Policy-register entries are not automatically ingested into AI document retrieval; AI cost metering and the executive AI assistant are not available yet.',
    ar: 'تُحفظ قوائم الالتماسات والدعم والردود والإعلانات وإعدادات الجامعة وسياسة حوكمة الذكاء الاصطناعي وسجل السياسات وسجل التدقيق على الخادم. لا تُفهرس اللوائح تلقائيًا ضمن استرجاع مستندات الذكاء الاصطناعي، وقياس استخدام الذكاء الاصطناعي غير متصل بسقف الميزانية، ومساعد الإدارة التنفيذي غير متاح بعد.',
  },
};
// The administrator's course route opens the connected academic catalogue.
const STAFF_NOTES = {};
const ADMIN_NOTES = {
  dashboard: {
    kind: 'live',
    en: 'The administrator dashboard aggregates live university directory, academic structure, enrolment, petition and support-ticket records. Policy settings and the policy register are server-backed; AI usage cost metering is not connected.',
    ar: 'تعرض لوحة الإدارة ملخصات مباشرة لدليل الجامعة والهيكل الأكاديمي والتسجيل والالتماسات وتذاكر الدعم. كما تُحفظ إعدادات السياسات وسجلها على الخادم، بينما لا يتوفر قياس تكلفة استخدام الذكاء الاصطناعي.',
  },
  courses: {
    kind: 'live',
    en: 'The administrator course catalogue, faculties, departments, course records and offering capacity summaries are loaded from university services. Teaching materials and assessment content are managed in their dedicated workflows.',
    ar: 'يُحمّل دليل المقررات والكليات والأقسام وسجلات المقررات وملخصات سعة الشعب للمسؤول من خدمات الجامعة. وتُدار المواد التعليمية والتقييمات ضمن مساراتها المخصصة.',
  },
  schedule: {
    kind: 'live',
    en: 'Student and staff timetables use university records. The administrator master timetable is loaded from section meetings, rooms, terms and course coordinators; the administrator view is read-only.',
    ar: 'تستخدم جداول الطلاب والموظفين سجلات الجامعة. ويُحمّل الجدول العام للمسؤول من اجتماعات الشعب والقاعات والفصول ومنسقي المقررات، وتكون شاشة المسؤول للعرض فقط.',
  },
};

const PREVIEW_TEXT = {
  en: "Preview: this page shows sample data and isn't connected to your university yet. Nothing you do here is sent anywhere.",
  ar: 'معاينة: تعرض هذه الصفحة بيانات تجريبية وليست مرتبطة بجامعتك بعد. لا يُرسل أي شيء تفعله هنا.',
};

/** A one-line notice above the page saying what is real and what is sample data. */
export function PageNotice() {
  const { page, role, t, live } = useCohort();
  const note =
    (role === 'Administrator' && ADMIN_NOTES[page]) ||
    (role === 'Academic Staff' && STAFF_NOTES[page]) ||
    PAGE_NOTES[page];
  const usesLive = role !== 'Administrator' && ['dashboard', 'courses', 'schedule'].includes(page);

  return (
    <>
      {usesLive && live.status === 'error' ? (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#C93636]/30 bg-[#FFE9E5] px-4 py-2.5 text-xs text-[#8A1F1F]">
          <span>
            {t('Your courses and timetable could not be loaded.', 'تعذّر تحميل مقرراتك وجدولك.')} {live.error?.message}
          </span>
          <button type="button" onClick={live.reload} className="font-bold underline">
            {t('Try again', 'حاول مرة أخرى')}
          </button>
        </div>
      ) : null}
      {usesLive && live.status === 'loading' ? (
        <p role="status" className="mb-4 flex items-center gap-2 text-xs font-semibold text-[#6E645D]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B81104]" aria-hidden="true" />
          {t('Loading your courses and timetable…', 'جارٍ تحميل مقرراتك وجدولك…')}
        </p>
      ) : null}
      {note ? (
        <div
          className={`mb-4 flex items-start gap-2 rounded-2xl border px-4 py-2.5 text-xs ${
            note.kind === 'preview'
              ? 'border-[#E9DBA9] bg-[#FFF4D4] text-[#5C3D09]'
              : 'border-[#E8E3D9] bg-white text-[#6E645D]'
          }`}
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B81104]" aria-hidden="true" />
          <span>{note.kind === 'preview' ? t(PREVIEW_TEXT.en, PREVIEW_TEXT.ar) : t(note.en, note.ar)}</span>
        </div>
      ) : null}
    </>
  );
}

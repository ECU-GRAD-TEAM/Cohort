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
    en: 'Your courses, sections, teachers and published grades are live. Materials, assignments, quizzes, attendance and discussions are sample data for now.',
    ar: 'مقرراتك وشعبك ومحاضروك ودرجاتك المنشورة بيانات حقيقية. المواد والتكليفات والاختبارات والحضور والنقاشات بيانات تجريبية حاليًا.',
  },
  schedule: {
    kind: 'mixed',
    en: 'Your weekly classes are live. The month calendar of deadlines and appointments is sample data for now.',
    ar: 'محاضراتك الأسبوعية بيانات حقيقية. تقويم الشهر للمواعيد النهائية والحجوزات بيانات تجريبية حاليًا.',
  },
  assistant: {
    kind: 'mixed',
    en: 'General and course questions go to the Cohort assistant, and those conversations are saved to your account. Answers in the Materials, Assignments, Exams and People modes are sample data for now.',
    ar: 'الأسئلة العامة وأسئلة المقررات تذهب إلى مساعد Cohort، وتُحفظ هذه المحادثات في حسابك. إجابات أوضاع المواد والتكليفات والاختبارات والأشخاص بيانات تجريبية حاليًا.',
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
  'lost-found': { kind: 'mixed', en: 'Reports are loaded from your university database and new reports are submitted under your signed-in account. Contact and claim-handling workflows are not yet included.', ar: 'تُحمّل البلاغات من قاعدة بيانات الجامعة وتُسجّل البلاغات الجديدة بحسابك. لم تُضف بعد إجراءات التواصل واستلام الأغراض.' },
  notifications: {
    kind: 'mixed',
    en: 'University notifications are loaded from the server and read status is synchronized. Some seeded/demo notification entries and local notification preferences may also appear.',
    ar: 'تُحمّل إشعارات الجامعة من الخادم وتُزامن حالة القراءة. وقد تظهر أيضًا بعض الإشعارات التجريبية وتفضيلات الإشعارات المحفوظة محليًا.',
  },
  support: {
    kind: 'live',
    en: 'Support requests, ticket history and replies are submitted to and retrieved from the university service. Staff ticket handling is connected.',
    ar: 'تُرسل طلبات الدعم وسجل التذاكر والردود إلى خدمة الجامعة وتُسترجع منها. كما أن معالجة التذاكر من الموظفين متصلة.',
  },
  'admin-directory': {
    kind: 'mixed',
    en: 'University directory, academic structure and role assignments are connected. Manual account creation, CSV import and several profile/lifecycle edits currently update local demo state rather than provisioning university accounts.',
    ar: 'دليل الجامعة والهيكل الأكاديمي وتعيين الأدوار متصلة. لكن إنشاء الحسابات يدويًا واستيراد CSV وبعض تعديلات الملف والحالة تحدّث بيانات تجريبية محلية بدلًا من إنشاء حسابات جامعية.',
  },
  'admin-governance': {
    kind: 'mixed',
    en: 'Petition and support-ticket queues, ticket replies, announcements and university settings use connected services. Regulations, AI-governance controls, audit entries and some assignment actions still use local state and are not persisted as institutional policy records.',
    ar: 'تستخدم قوائم الالتماسات وتذاكر الدعم والردود والإعلانات وإعدادات الجامعة خدمات متصلة. لكن اللوائح وضوابط حوكمة الذكاء الاصطناعي وسجلات التدقيق وبعض إجراءات الإسناد لا تزال محلية ولا تُحفظ كسجلات سياسات مؤسسية.',
  },
};
// Advisor approvals are still sample data; a student's registration page is live.
const STAFF_NOTES = { registration: { kind: 'preview' } };
// These administrator-only views remain sample data; connected administrative workflows are described separately in PAGE_NOTES.
const ADMIN_NOTES = {
  dashboard: { kind: 'preview' },
  courses: { kind: 'preview' },
  schedule: { kind: 'preview' },
  registration: { kind: 'preview' },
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

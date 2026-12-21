import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ClipboardList,
  ExternalLink,
  Filter,
  HelpCircle,
  Lock,
  MapPin,
  Mic,
  Paperclip,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useCohort } from '../../context/CohortContext';
import { supabase } from '../../lib/supabase';
import { CAMPUS_LOCATIONS, DIRECTORY_PEOPLE } from '../../data/seedData';
import { MarkdownText } from '../common/MarkdownText';
import { PreviewTag } from '../common/PreviewTag';
import { StudyCompanion } from './StudyCompanion';
import { TeachingPreparationWorkspace } from './TeachingPreparationWorkspace';

const FILTER_MODES = [
  { id: 'General', labelEn: 'General University', labelAr: 'عام (الجامعة)' },
  { id: 'Course', labelEn: 'By Specific Course', labelAr: 'حسب مقرر محدد' },
  { id: 'Materials', labelEn: 'Course Materials', labelAr: 'المواد الدراسية' },
  { id: 'Assignments', labelEn: 'Assignments & Rubrics', labelAr: 'التكليفات ومعايير التقييم' },
  { id: 'Exams', labelEn: 'Quizzes & Exams', labelAr: 'الاختبارات والامتحانات' },
  { id: 'Directory', labelEn: 'People & Campus Map', labelAr: 'الدليل والخريطة' },
];

const COURSE_SCOPED_MODES = ['Course', 'Materials', 'Assignments', 'Exams'];

// Modes answered by the real Cohort assistant. The others still answer from sample data.
const LIVE_MODES = FILTER_MODES.map((mode) => mode.id);

/** A saved message from the API as a turn on this page. */
const toTurn = (message) => ({
  id: message.id,
  who: message.role === 'user' ? 'user' : 'assistant',
  filter: 'General',
  text: message.content,
  limitations: message.role === 'assistant' ? message.limitations : undefined,
  sources: message.role === 'assistant' ? message.sources : undefined,
});

export function AssistantPage() {
  const { role, lang, t, data, api, navigate, showToast } = useCohort();
  const [filterMode, setFilterMode] = useState('General');
  const [selectedCourse, setSelectedCourse] = useState(data.courses[0]?.id || '');
  const [selectedItemId, setSelectedItemId] = useState('ALL');
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [listening, setListening] = useState(false);
  const [quizLength, setQuizLength] = useState(10);
  const recognitionRef = useRef(null);
  const fileInputRef = useRef(null);
  // Questions to the real assistant are saved to the person's account, one conversation at a time;
  // nothing is kept on the device. Sample-mode answers stay on this page only.
  const greeting = {
    id: 'ai-1',
    who: 'assistant',
    filter: 'General',
    text: t(
      "Hello! I'm the Cohort assistant. Ask me to explain a topic, quiz you, plan your study week or walk you through a university procedure.",
      'مرحبًا! أنا مساعد Cohort. اطلب مني شرح موضوع أو اختبارك أو تنظيم أسبوعك الدراسي أو توضيح إجراء جامعي.'
    ),
  };
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [conversations, setConversations] = useState([]);
  // A reply that hasn't started yet shows as "Thinking…" instead of an empty bubble.
  const messages = [greeting, ...history.filter((m) => m.text || m.failed)];

  // The conversation stays scrolled to the newest message while the reader is at the bottom.
  // Scrolling up to reread stops that until they scroll back down or send a message.
  const listRef = useRef(null);
  const followRef = useRef(true);
  useEffect(() => {
    const list = listRef.current;
    if (list && followRef.current) list.scrollTop = list.scrollHeight;
  }, [history, busy]);
  const handleListScroll = () => {
    const list = listRef.current;
    if (list) followRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
  };

  const loadConversations = useCallback(async () => {
    try {
      setConversations(await api.conversations());
    } catch {
      setConversations([]); // The list is a convenience; asking still works without it.
    }
  }, [api]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  const openConversation = async (id) => {
    if (busy) return;
    if (!id) {
      setConversationId(null);
      setHistory([]);
      return;
    }
    try {
      const saved = await api.conversation(id);
      followRef.current = true;
      setConversationId(saved.id);
      setHistory(saved.messages.map(toTurn));
    } catch (error) {
      showToast(error.message);
    }
  };

  const deleteConversation = async () => {
    if (!conversationId || busy) return;
    try {
      await api.deleteConversation(conversationId);
      setConversationId(null);
      setHistory([]);
      showToast(t('Conversation deleted', 'تم حذف المحادثة'));
      loadConversations();
    } catch (error) {
      showToast(error.message);
    }
  };

  const isAdmin = role === 'Administrator';
  const isStaff = role === 'Academic Staff';
  const aiGov = data.aiGovernance || {};
  const studentAiLocked =
    role === 'Student' && (Boolean(aiGov.examWindowLock) || aiGov.studentAssistantEnabled === false);

  const courseObj = useMemo(
    () => data.courses.find((c) => c.id === selectedCourse) || data.courses[0],
    [data.courses, selectedCourse]
  );

  const courseMaterials = useMemo(
    () => data.materials.filter((m) => m.course === selectedCourse),
    [data.materials, selectedCourse]
  );
  const courseAssignments = useMemo(
    () => data.assignments.filter((a) => a.course === selectedCourse),
    [data.assignments, selectedCourse]
  );
  const courseQuizzes = useMemo(
    () => data.quizzes.filter((q) => q.course === selectedCourse),
    [data.quizzes, selectedCourse]
  );

  const specificItems = useMemo(() => {
    if (filterMode === 'Materials') return courseMaterials;
    if (filterMode === 'Assignments') return courseAssignments;
    if (filterMode === 'Exams') return courseQuizzes;
    return [];
  }, [courseAssignments, courseMaterials, courseQuizzes, filterMode]);

  const focusedSpecificItem = useMemo(
    () => specificItems.find((item) => item.id === selectedItemId) || null,
    [selectedItemId, specificItems]
  );

  const quickPrompts = useMemo(() => {
    if (filterMode === 'Directory') {
      if (isAdmin) {
      return [
        t('Which courses are above 90% seat capacity?', 'ما المقررات التي تجاوز إشغالها ٩٠٪؟'),
        t('Summarize pending petitions, registrations & support queue', 'لخّص الالتماسات والتسجيلات والتذاكر المعلقة'),
        t('Show current AI governance policy & monthly spend', 'اعرض سياسة الذكاء الاصطناعي والإنفاق الشهري'),
        t('List AI-indexed university regulations', 'اعرض اللوائح الجامعية المفهرسة للمساعد الذكي'),
      ];
    }

    return isStaff
        ? [
            t('Where is Eng. Kareem Adel room & office hours?', 'أين غرفة م. كريم عادل وساعاته المكتبية؟'),
            t('Locate Dr. Elena Vance (Registrar) on Campus Map', 'أين مكتب د. إيلينا فانس (المسجل)؟'),
            t('Which advisees currently need attendance monitoring?', 'أي طلاب إرشاد يحتاجون متابعة الحضور؟'),
          ]
        : [
            t('Who is my Academic Advisor and where is their office?', 'من مرشدي الأكاديمي وأين يقع مكتبه؟'),
            t('Where is Lab C-102 and Eng. Kareem TA office hours?', 'أين معمل C-102 وساعات م. كريم المكتبية؟'),
            t('Where is the Student Affairs office located?', 'أين يقع مكتب شؤون الطلاب؟'),
          ];
    }

    if (filterMode === 'Assignments') {
      if (isAdmin) {
      return [
        t('Which courses are above 90% seat capacity?', 'ما المقررات التي تجاوز إشغالها ٩٠٪؟'),
        t('Summarize pending petitions, registrations & support queue', 'لخّص الالتماسات والتسجيلات والتذاكر المعلقة'),
        t('Show current AI governance policy & monthly spend', 'اعرض سياسة الذكاء الاصطناعي والإنفاق الشهري'),
        t('List AI-indexed university regulations', 'اعرض اللوائح الجامعية المفهرسة للمساعد الذكي'),
      ];
    }

    return isStaff
        ? [
            t(`Summarize interactive questions & rubric for ${selectedCourse}`, `لخّص الأسئلة التفاعلية ومعايير التقييم لمقرر ${selectedCourse}`),
            t('Check which course assignments are graded vs upcoming', 'استعرض التكليفات المصححة والقادمة'),
          ]
        : [
            t(`What interactive questions & deadline are in ${selectedCourse} assignments?`, `ما الأسئلة التفاعلية والموعد النهائي لتكليفات ${selectedCourse}؟`),
            t('How is the written question rubric evaluated?', 'كيف يتم تقييم السؤال المقالي في التكليف؟'),
          ];
    }

    if (filterMode === 'Exams') {
      if (isAdmin) {
      return [
        t('Which courses are above 90% seat capacity?', 'ما المقررات التي تجاوز إشغالها ٩٠٪؟'),
        t('Summarize pending petitions, registrations & support queue', 'لخّص الالتماسات والتسجيلات والتذاكر المعلقة'),
        t('Show current AI governance policy & monthly spend', 'اعرض سياسة الذكاء الاصطناعي والإنفاق الشهري'),
        t('List AI-indexed university regulations', 'اعرض اللوائح الجامعية المفهرسة للمساعد الذكي'),
      ];
    }

    return isStaff
        ? [
            t(`Review ${selectedCourse} quiz checkpoint status & question types`, `راجع حالة اختبار ${selectedCourse} وأنواع الأسئلة`),
            t('Which student grade appeals need review right now?', 'ما التماسات الدرجات التي تحتاج مراجعة الآن؟'),
          ]
        : [
            t('What deadlines, quizzes, and exams do I have next?', 'ما المواعيد النهائية والاختبارات والامتحانات القادمة؟'),
            t('Where is the CS305 Midterm Exam hall?', 'أين قاعة امتحان منتصف الفصل لـ CS305؟'),
          ];
    }

    if (filterMode === 'Materials') {
      return [
        t(`Summarize ${selectedCourse} lecture & lab study notes`, `لخّص ملاحظات محاضرات ومعامل ${selectedCourse}`),
        t('Show the latest uploaded material version', 'اعرض أحدث إصدار من المواد الدراسية'),
      ];
    }

    if (isAdmin) {
      return [
        t('Which courses are above 90% seat capacity?', 'ما المقررات التي تجاوز إشغالها ٩٠٪؟'),
        t('Summarize pending petitions, registrations & support queue', 'لخّص الالتماسات والتسجيلات والتذاكر المعلقة'),
        t('Show current AI governance policy & monthly spend', 'اعرض سياسة الذكاء الاصطناعي والإنفاق الشهري'),
        t('List AI-indexed university regulations', 'اعرض اللوائح الجامعية المفهرسة للمساعد الذكي'),
      ];
    }

    return isStaff
      ? [
          t('Which student grade appeals need review right now?', 'ما التماسات الدرجات التي تحتاج مراجعة الآن؟'),
          t('Summarize open advisee registration petitions', 'لخّص طلبات التسجيل المعلقة للطلاب'),
          t(`Draft a multi-format question outline for ${selectedCourse}`, `اقترح مخطط أسئلة متعددة الأنواع لمقرر ${selectedCourse}`),
          t('Check upcoming office hours bookings', 'راجع حجوزات الساعات المكتبية القادمة'),
        ]
      : [
          t('What deadlines and exams do I have next?', 'ما المواعيد النهائية والامتحانات القادمة؟'),
          t(`Summarize ${selectedCourse} topic focus and study notes`, `لخّص محور مقرر ${selectedCourse} وملاحظاته`),
          t('Who is my Academic Advisor and where is their office?', 'من مرشدي الأكاديمي وأين يقع مكتبه؟'),
          t('How many courses can I register this semester?', 'كم عدد المقررات المسموح بتسجيلها هذا الفصل؟'),
        ];
  }, [filterMode, isStaff, selectedCourse, t]);

  const handleModeChange = (nextMode) => {
    setFilterMode(nextMode);
    setSelectedItemId('ALL');
  };

  const handleCourseChange = (nextCourse) => {
    setSelectedCourse(nextCourse);
    setSelectedItemId('ALL');
  };

  const buildGroundedReply = (questionText) => {
    const q = questionText.toLowerCase();
    const isGeneral = filterMode === 'General';

    if (isAdmin && isGeneral) {
      if (q.includes('capacity') || q.includes('90%') || q.includes('سعة') || q.includes('إشغال')) {
        const highLoad = (data.courses || []).filter(
          (c) => c.capacity && (c.enrolled / c.capacity) * 100 >= 85
        );
        return {
          text: t(
            `Institutional section utilization: ${highLoad
              .map((c) => `${c.id} (${c.enrolled}/${c.capacity} · ${Math.round((c.enrolled / c.capacity) * 100)}%)`)
              .join(', ') || 'All sections below 85%'} across ${(data.courses || []).length} courses.`,
            `إشغال الشعب الدراسية: ${highLoad
              .map((c) => `${c.id} (${c.enrolled}/${c.capacity})`)
              .join('، ') || 'جميع المقررات أقل من ٨٥٪'}.`
          ),
          source: t('University Analytics · Course Catalog', 'التحليلات الجامعية · سعة المقررات'),
          targetPage: 'admin-directory',
          actionLabel: t('Open Catalog & Caps', 'إدارة السعات'),
        };
      }
      if (q.includes('petition') || q.includes('pending') || q.includes('queue') || q.includes('تذاكر') || q.includes('معلقة')) {
        const pendPet = (data.petitions || []).filter((p) => !['Approved', 'Rejected', 'Resolved'].includes(p.status)).length;
        const pendReg = (data.registrations || []).filter((r) => ['Pending Advisor', 'Waitlisted'].includes(r.status)).length;
        const openTk = (data.supportTickets || []).filter((tk) => tk.status !== 'Resolved').length;
        return {
          text: t(
            `Governance Queue Summary: ${pendPet} pending petition(s), ${pendReg} pending/waitlisted enrolment(s), and ${openTk} open support ticket(s).`,
            `ملخص قائمة الحوكمة: ${pendPet} التماس معلق، ${pendReg} طلب تسجيل، و${openTk} تذكرة دعم مفتوحة.`
          ),
          source: t('Institutional Governance Queue', 'مركز الحوكمة والالتماسات'),
          targetPage: 'admin-governance',
          actionLabel: t('Open Governance Queue', 'فتح قائمة الحوكمة'),
        };
      }
      if (q.includes('policy') || q.includes('quota') || q.includes('budget') || q.includes('regulation') || q.includes('سياسة') || q.includes('لوائح')) {
        const indexedRegs = (data.regulations || []).filter((r) => r.ragIndexed);
        return {
          text: t(
            `AI Policy Status: Student AI ${aiGov.studentAssistantEnabled !== false ? 'Enabled' : 'Disabled'}, Exam Lock ${aiGov.examWindowLock ? 'ON' : 'OFF'}, HITL Grading ${aiGov.staffGradingHitl !== false ? 'Mandatory' : 'Optional'}. Spend: $${aiGov.monthlySpendUsd || 742}/$${aiGov.monthlyBudgetUsd || 1200}. Indexed regulations (${indexedRegs.length}): ${indexedRegs.map((r) => r.code).join(', ')}.`,
            `حالة سياسة الذكاء الاصطناعي: مساعد الطالب ${aiGov.studentAssistantEnabled !== false ? 'مفعل' : 'مغلق'}، قفل الامتحانات ${aiGov.examWindowLock ? 'مفعل' : 'معطل'}، الإنفاق $${aiGov.monthlySpendUsd || 742}/$${aiGov.monthlyBudgetUsd || 1200}. اللوائح المفهرسة (${indexedRegs.length}): ${indexedRegs.map((r) => r.code).join('، ')}.`
          ),
          source: t('AI Governance & Regulations Store', 'سجل الحوكمة واللوائح'),
          targetPage: 'admin-governance',
          actionLabel: t('Open AI Governance', 'ضوابط الذكاء الاصطناعي'),
        };
      }
    }

    // 1. Directory & Campus Map grounded lookup
    if (
      filterMode === 'Directory' ||
      (isGeneral &&
        (q.includes('advisor') ||
          q.includes('office') ||
          q.includes('room') ||
          q.includes('kareem') ||
          q.includes('elena') ||
          q.includes('tarek') ||
          q.includes('مرشد') ||
          q.includes('غرفة')))
    ) {
      const matchedPerson = DIRECTORY_PEOPLE.find((p) => {
        const hay = `${p.name} ${p.nameAr} ${p.subRole} ${p.room}`.toLowerCase();
        return q
          .split(/\s+/)
          .filter((w) => w.length > 2)
          .some((token) => hay.includes(token));
      });
      const targetPerson =
        matchedPerson || DIRECTORY_PEOPLE.find((p) => p.isAdvisor) || DIRECTORY_PEOPLE[0];
      const bldg = CAMPUS_LOCATIONS.find((b) => b.id === targetPerson?.buildingId);

      if (q.includes('advisee') || q.includes('attendance watch') || q.includes('إرشاد')) {
        const watchList = DIRECTORY_PEOPLE.filter(
          (p) => p.category === 'Student' && (p.attendance || 100) < 85
        );
        return {
          text: t(
            `Advisee attendance summary: ${watchList.length} student(s) currently below the 85% threshold (${watchList
              .map((w) => `${w.name}: ${w.attendance}%`)
              .join(', ') || 'None'}).`,
            `ملخص حضور طلاب الإرشاد: ${watchList.length} طالب دون حد ٨٥٪ (${watchList
              .map((w) => `${w.nameAr}: ${w.attendance}%`)
              .join('، ')}).`
          ),
          source: t('Campus Directory · Advisee Standing', 'دليل الطلاب · حالة الحضور'),
          targetPage: 'academic-affairs',
          actionLabel: t('Open Academic Affairs', 'فتح الشؤون الأكاديمية'),
        };
      }

      return {
        text: t(
          `${targetPerson.name} (${targetPerson.subRole}) — ${targetPerson.room}${targetPerson.officeHours ? ` · Office Hours: ${targetPerson.officeHours}` : ''}.${bldg ? ` Building: ${bldg.name} (${bldg.zone}).` : ''}`,
          `${targetPerson.nameAr} (${targetPerson.subRoleAr}) — ${targetPerson.room}${targetPerson.officeHours ? ` · الساعات المكتبية: ${targetPerson.officeHours}` : ''}.${bldg ? ` المبنى: ${bldg.nameAr}.` : ''}`
        ),
        source: `${t('Campus Directory & Map', 'دليل الجامعة والخريطة')} · ${targetPerson.room}`,
        targetPage: 'map',
        buildingId: targetPerson.buildingId,
        actionLabel: t('Locate on Campus Map', 'عرض على خريطة الحرم'),
      };
    }

    // 2. Assignments & Rubrics grounded lookup
    if (
      filterMode === 'Assignments' ||
      (isGeneral &&
        (q.includes('assignment') ||
          q.includes('rubric') ||
          q.includes('تكليف') ||
          q.includes('معايير')))
    ) {
      const targetAsg =
        (focusedSpecificItem && filterMode === 'Assignments' ? focusedSpecificItem : null) ||
        courseAssignments[0] ||
        (isGeneral ? data.assignments[0] : null);
      if (!targetAsg) {
        return {
          text: t(
            `No interactive assignments are currently listed under ${selectedCourse}.`,
            `لا توجد تكليفات مضافة حاليًا لمقرر ${selectedCourse}.`
          ),
          source: `${selectedCourse} Assignments`,
          targetPage: 'courses',
          courseId: selectedCourse,
          courseTab: 'Assignments',
          actionLabel: t('Open Assignments Tab', 'فتح تبويب التكليفات'),
        };
      }
      const qCount = (targetAsg.questions || []).length;
      const totalPts = (targetAsg.questions || []).reduce((acc, item) => acc + (item.points || 0), 0);
      const writtenQ = (targetAsg.questions || []).find((item) => item.rubric);
      return {
        text: t(
          `[${targetAsg.course} · ${targetAsg.title}] Due ${targetAsg.due}. Format: ${targetAsg.templateType || 'Interactive Template'} (${qCount} questions, ${totalPts} pts). ${targetAsg.instructions}${writtenQ ? ` Written rubric focus: "${writtenQ.rubric}".` : ''}`,
          `[${targetAsg.course} · ${targetAsg.titleAr || targetAsg.title}] الموعد: ${targetAsg.due}. يحتوي على ${qCount} أسئلة (${totalPts} درجة). ${writtenQ ? `معيار التصحيح المقالي: "${writtenQ.rubric}".` : ''}`
        ),
        source: `${targetAsg.course} · ${targetAsg.title}`,
        targetPage: 'courses',
        courseId: targetAsg.course,
        courseTab: 'Assignments',
        actionLabel: t('Open Assignment Studio', 'فتح استوديو التكليف'),
      };
    }

    // 3. Course Materials grounded lookup
    if (
      filterMode === 'Materials' ||
      (isGeneral &&
        (q.includes('material') ||
          q.includes('slides') ||
          q.includes('مادة') ||
          q.includes('مواد')))
    ) {
      const mat =
        (focusedSpecificItem && filterMode === 'Materials' ? focusedSpecificItem : null) ||
        courseMaterials[0] ||
        (isGeneral ? data.materials[0] : null);
      if (!mat) {
        return {
          text: t(
            `No study materials are currently uploaded under ${selectedCourse}.`,
            `لا توجد مواد دراسية مرفوعة حاليًا لمقرر ${selectedCourse}.`
          ),
          source: `${selectedCourse} Materials`,
          targetPage: 'courses',
          courseId: selectedCourse,
          courseTab: 'Materials',
          actionLabel: t('Open Course Materials', 'فتح المواد الدراسية'),
        };
      }
      return {
        text: t(
          `From ${mat.course} "${mat.title}" (${mat.folder} · v${mat.version}, updated ${mat.date}): ${mat.notes}`,
          `من مادة ${mat.course} "${mat.title}" (الإصدار ${mat.version}): ${mat.notes}`
        ),
        source: `${mat.course} · ${mat.title} (v${mat.version})`,
        targetPage: 'courses',
        courseId: mat.course,
        courseTab: 'Materials',
        actionLabel: t('Open Course Materials', 'فتح المواد الدراسية'),
      };
    }

    // 4. Quizzes & Exams grounded lookup
    if (
      filterMode === 'Exams' ||
      (isGeneral &&
        (q.includes('deadline') ||
          q.includes('exam') ||
          q.includes('quiz') ||
          q.includes('due') ||
          q.includes('امتحان') ||
          q.includes('اختبار')))
    ) {
      if (focusedSpecificItem && filterMode === 'Exams') {
        const qCount = (focusedSpecificItem.questions || []).length;
        return {
          text: t(
            `[${focusedSpecificItem.course} · ${focusedSpecificItem.title}] ${focusedSpecificItem.kind} (${focusedSpecificItem.status}) · Scheduled ${focusedSpecificItem.date} · Duration ${focusedSpecificItem.duration} min.${focusedSpecificItem.room ? ` Hall: ${focusedSpecificItem.room}.` : ''} Includes ${qCount} interactive question(s).`,
            `[${focusedSpecificItem.course} · ${focusedSpecificItem.titleAr || focusedSpecificItem.title}] الموعد: ${focusedSpecificItem.date} · المدة ${focusedSpecificItem.duration} دقيقة · ${qCount} أسئلة.`
          ),
          source: `${focusedSpecificItem.course} · ${focusedSpecificItem.title}`,
          targetPage: 'courses',
          courseId: focusedSpecificItem.course,
          courseTab: 'Quizzes & Exams',
          actionLabel: t('Open Quiz & Exam View', 'فتح الاختبار في المقرر'),
        };
      }

      const upcoming = data.assignments.filter((a) => !a.submitted);
      const nextExam = data.quizzes.find((qz) => qz.kind === 'Exam');
      const activeQuiz = courseQuizzes[0] || (isGeneral ? data.quizzes[0] : null);
      return {
        text: t(
          `Upcoming assessments: ${upcoming.length} pending assignment(s) (${upcoming
            .map((a) => `${a.course}: ${a.title} due ${a.due}`)
            .join('; ')}). Active quiz in ${selectedCourse}: ${activeQuiz ? `${activeQuiz.title} (${activeQuiz.duration} min · ${(activeQuiz.questions || []).length} questions)` : 'None'}.${nextExam ? ` Next Midterm Exam: ${nextExam.course} on ${nextExam.date} at ${nextExam.room}.` : ''}`,
          `التقييمات القادمة: ${upcoming.length} تكليفات قيد التسليم، والاختبار المتاح: ${activeQuiz ? `${activeQuiz.course} (${activeQuiz.duration} دقيقة)` : 'لا يوجد'}.${nextExam ? ` الامتحان القادم: ${nextExam.course} بتاريخ ${nextExam.date} في ${nextExam.room}.` : ''}`
        ),
        source: t('Assignments, Quizzes & Exam Schedule Store', 'سجل التكليفات والاختبارات والامتحانات'),
        targetPage: 'schedule',
        actionLabel: t('Open Schedule & Calendar', 'فتح الجدول والتقويم'),
      };
    }

    // 5. Registration & 7-Course Policy
    if (q.includes('register') || q.includes('7') || q.includes('credit') || q.includes('تسجيل')) {
      return {
        text: t(
          `Course Registration allows up to 7 courses per term (Lecture, Lab, and Section components) with automatic prerequisite and schedule-clash checks. Currently ${data.registrations.length} approved registration(s) are recorded.`,
          `يتيح نظام التسجيل حتى ٧ مقررات في الفصل (محاضرة ومعمل وسكشن) مع فحص المتطلبات والتعارض تلقائيًا. لديك حاليًا ${data.registrations.length} مقررات مسجلة.`
        ),
        source: t('Cohort Registration Policy · Max 7 Courses', 'لائحة التسجيل · حد ٧ مقررات'),
        targetPage: 'registration',
        actionLabel: t('Open Course Registration', 'فتح تسجيل المقررات'),
      };
    }

    // 6. Appeals, Petitions & Staff Workflows
    if (
      q.includes('appeal') ||
      q.includes('grade') ||
      q.includes('petition') ||
      q.includes('draft') ||
      q.includes('التماس') ||
      q.includes('درجات')
    ) {
      if (q.includes('draft') || q.includes('outline') || q.includes('مخطط')) {
        return {
          text: t(
            `Suggested 3-question interactive template outline for ${selectedCourse}: (1) MCQ concept check (5 pts), (2) True/False edge-case verification (5 pts), (3) Written explanation with automated rubric (10 pts). You can author all 3 directly in Assessment Studio.`,
            `مخطط مقترح من ٣ أسئلة لمقرر ${selectedCourse}: (١) اختيار من متعدد (٥ درجات)، (٢) صح أو خطأ (٥ درجات)، (٣) سؤال مقالي بمعيار تصحيح (١٠ درجات). يمكنك إنشاؤه من استوديو القوالب.`
          ),
          source: `${selectedCourse} · ${t('Assessment Template Studio', 'استوديو قوالب التقييم')}`,
          targetPage: 'grading',
          actionLabel: t('Open Template Studio', 'فتح استوديو القوالب'),
        };
      }
      const needs = data.gradeReviews.filter((g) => g.status === 'Needs review');
      const pend = data.petitions.filter((p) => !p.status.toLowerCase().includes('approved'));
      return {
        text: t(
          `There are currently ${needs.length} grade appeal(s) marked "Needs review" and ${pend.length} advisee petition(s) awaiting review.`,
          `يوجد حاليًا ${needs.length} التماس درجات للمراجعة و${pend.length} طلب أكاديمي بانتظار القرار.`
        ),
        source: t('Grading Studio & Academic Affairs', 'سجل التقييمات والشؤون الأكاديمية'),
        targetPage: isStaff ? 'grading' : 'academic-affairs',
        actionLabel: isStaff ? t('Open Grading Studio', 'فتح التقييم') : t('Open Academic Affairs', 'فتح الشؤون الأكاديمية'),
      };
    }

    // 8. General workspace summary
    return {
      text: t(
        `Context [${filterMode}]: Grounded across ${data.courses.length} active courses, ${data.assignments.length} interactive assignments, ${data.quizzes.length} quizzes/exams, and ${DIRECTORY_PEOPLE.length} campus directory contacts. Select a specific filter above (Course, Materials, Assignments, Exams, or People & Map) for exact item citations.`,
        `سياق [${filterMode}]: تم البحث في ${data.courses.length} مقررات و${data.assignments.length} تكليفات تفاعلية و${DIRECTORY_PEOPLE.length} جهة اتصال بالدليل. استخدم الفلاتر أعلاه لتحديد عنصر بعينه.`
      ),
      source: t('Cohort Grounded Workspace Index', 'فهرس منصة كوهورت الموثق'),
      targetPage: 'dashboard',
      actionLabel: t('Back to Dashboard', 'العودة للرئيسية'),
    };
  };

  const askAssistant = async (question, filterLabel, chatAttachments = []) => {
    const scope = {
      filter: filterMode,
      course: COURSE_SCOPED_MODES.includes(filterMode) && courseObj
        ? { id: courseObj.id, name: courseObj.name, nameAr: courseObj.nameAr }
        : null,
      item: focusedSpecificItem
        ? { title: lang === 'ar' && focusedSpecificItem.titleAr ? focusedSpecificItem.titleAr : focusedSpecificItem.title }
        : null,
    };
    const message = question;
    const replyId = `a-${Date.now()}`;
    const update = (changes) =>
      setHistory((prev) => prev.map((m) => (m.id === replyId ? { ...m, ...changes } : m)));
    // The answer appears as it is written.
    setHistory((prev) => [...prev, { id: replyId, who: 'assistant', filter: filterLabel, text: '' }]);
    setBusy(true);
    let text = '';
    let finished = false;
    try {
      if (isStaff) {
        const staffHistory = history
          .filter((turn) => (turn.who === 'user' || turn.who === 'assistant') && turn.text)
          .slice(-20)
          .map((turn) => ({ role: turn.who, content: turn.text }));
        await api.teachingStaffChatStream(
          { ...(conversationId ? { conversationId } : {}), message, language: 'auto', context: [`FRONTEND_SCOPE: ${JSON.stringify(scope)}`], history: staffHistory, attachments: chatAttachments },
          (event) => {
            if (event.type === 'conversation' && event.conversationId) setConversationId(event.conversationId);
            if (event.type === 'delta' && event.text) {
              text += event.text;
              update({ text });
            }
            if (event.type === 'done') {
              finished = true;
              update({ limitations: event.limitations || [], sources: event.sources || [] });
            }
            if (event.type === 'error') {
              finished = true;
              update({ text: event.message || t('The assistant could not answer.', 'تعذّر على المساعد الإجابة.'), failed: true });
            }
          }
        );
        if (!finished) update({ text: text || t('The answer was cut off. Please try again.', 'انقطعت الإجابة. حاول مرة أخرى.'), failed: !text });
        loadConversations();
      } else {
        await api.chatStream(
          { ...(conversationId ? { conversationId } : {}), message, language: 'auto', context: [`FRONTEND_SCOPE: ${JSON.stringify(scope)}`], attachments: chatAttachments },
          (event) => {
            if (event.type === 'conversation') setConversationId(event.conversationId);
            if (event.type === 'delta' && event.text) {
              text += event.text;
              update({ text });
            }
            if (event.type === 'done') {
              finished = true;
              update({ limitations: event.limitations || [], sources: event.sources || [] });
            }
            if (event.type === 'error') {
              finished = true;
              update({ text: event.message || t('The assistant could not answer.', 'تعذّر على المساعد الإجابة.'), failed: true });
            }
          }
        );
        if (!finished) {
          update({ text: text || t('The answer was cut off. Please try again.', 'انقطعت الإجابة. حاول مرة أخرى.'), failed: !text });
        }
        loadConversations();
      }
    } catch (error) {
      update({ text: error.message, failed: true });
    } finally {
      setBusy(false);
    }
  };

  const submitPrompt = (textValue, forceLive = false) => {
    if (studentAiLocked) {
      showToast(
        t(
          'Student AI Assistant is currently locked by Administrator policy.',
          'تم إغلاق مساعد الطالب الذكي حالياً وفق سياسة الإدارة الجامعية.'
        )
      );
      return;
    }
    const clean = textValue.trim();
    if ((!clean && attachments.length === 0) || busy || uploading) return;
    const scopeParts = [filterMode];
    if (COURSE_SCOPED_MODES.includes(filterMode) && selectedCourse) scopeParts.push(selectedCourse);
    if (focusedSpecificItem) {
      scopeParts.push(lang === 'ar' && focusedSpecificItem.titleAr ? focusedSpecificItem.titleAr : focusedSpecificItem.title);
    }
    const filterLabel = scopeParts.join(' · ');
    const live = isStaff || forceLive || LIVE_MODES.includes(filterMode) || attachments.length > 0;
    const userTurn = { id: `u-${Date.now()}`, who: 'user', filter: filterLabel, text: clean, preview: !live };
    setInput('');
    followRef.current = true;

    if (live) {
      setHistory((prev) => [...prev, userTurn]);
      const attached = attachments;
      setAttachments([]);
      askAssistant(clean || t('Please review the attached file(s).', 'يرجى مراجعة الملفات المرفقة.'), filterLabel, attached);
      return;
    }

    const reply = buildGroundedReply(clean);
    setHistory((prev) => [
      ...prev,
      userTurn,
      {
        id: `a-${Date.now() + 1}`,
        who: 'assistant',
        filter: filterLabel,
        text: reply.text,
        source: reply.source,
        targetPage: reply.targetPage,
        courseId: reply.courseId,
        courseTab: reply.courseTab,
        buildingId: reply.buildingId,
        actionLabel: reply.actionLabel,
        preview: true,
      },
    ]);
  };

  const handleFilesSelected = async (event) => {
    const selected = Array.from(event.target.files || []);
    event.target.value = '';
    if (!selected.length) return;
    if (attachments.length + selected.length > 5) {
      showToast(t('You can attach up to 5 files per message.', 'يمكنك إرفاق ٥ ملفات كحد أقصى لكل رسالة.'));
      return;
    }
    const allowed = new Set(['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain','text/csv']);
    if (selected.some((file) => !allowed.has(file.type) || file.size > 20 * 1024 * 1024)) {
      showToast(t('Attach PDF, DOCX, TXT or CSV files up to 20 MB each.', 'أرفق ملفات PDF أو DOCX أو TXT أو CSV بحجم يصل إلى ٢٠ ميجابايت لكل ملف.'));
      return;
    }
    setUploading(true);
    try {
      let activeConversation = conversationId;
      if (!activeConversation) {
        const created = await api.createConversation();
        activeConversation = created.id;
        setConversationId(activeConversation);
        await loadConversations();
      }
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error(t('Your session expired. Please sign in again.', 'انتهت جلستك. يرجى تسجيل الدخول مجددًا.'));
      const uploaded = [];
      for (const file of selected) {
        const id = crypto.randomUUID();
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'attachment';
        const storagePath = userData.user.id + '/' + activeConversation + '/' + id + '_' + safeName;
        const { error } = await supabase.storage.from('student-ai-attachments').upload(storagePath, file, { contentType: file.type, upsert: false });
        if (error) throw error;
        uploaded.push({ id, kind: 'file', name: file.name, mimeType: file.type, size: file.size, storagePath });
      }
      setAttachments((previous) => [...previous, ...uploaded]);
    } catch (error) {
      showToast(error.message || t('File upload failed.', 'فشل رفع الملف.'));
    } finally {
      setUploading(false);
    }
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast(t('Voice input is not supported by this browser. Try Chrome or Edge.', 'الإدخال الصوتي غير مدعوم في هذا المتصفح. جرّب Chrome أو Edge.'));
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = lang === 'ar' ? 'ar-EG' : 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results).map((result) => result[0]?.transcript || '').join('');
      setInput((previous) => (previous ? previous.replace(/\\s*$/, ' ') : '') + transcript);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  useEffect(() => () => recognitionRef.current?.stop(), []);

  // A new conversation; the earlier one stays saved and can be reopened from the list.
  const handleClear = () => {
    if (busy) return;
    setConversationId(null);
    setHistory([]);
    showToast(t('Started a new conversation', 'بدأت محادثة جديدة'));
  };

  return (
    <section className="page-enter space-y-5">
      <div className="cohort-card bg-white rounded-3xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold tracking-widest uppercase text-[#B81104]">
            {t('GROUNDED AI ACADEMIC ASSISTANT', 'المساعد الأكاديمي الذكي الموثق')}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1A1715] mt-1">
            {isAdmin
              ? t('Executive Institutional AI Assistant', 'المساعد التنفيذي الذكي للإدارة الجامعية')
              : isStaff
                ? t('Faculty & Advising AI Copilot', 'المساعد الذكي لهيئة التدريس والإرشاد')
                : t('General & Filtered Study Assistant', 'مساعد الدراسة العام والمصفّى')}
          </h1>
          <p className="text-sm text-[#6E645D] mt-1">
            {t(
              'Switch between General university answers or Specific Course, Materials, Assignments, Exams, and Campus Directory filters — every reply cites its source.',
              'بدّل بين الأسئلة العامة أو التصفية حسب مقرر أو مادة أو تكليف أو اختبار أو الدليل مع إظهار المصدر الموثق لكل إجابة.'
            )}
          </p>
        </div>

        <div className="self-start flex flex-wrap items-center gap-2">
          <select
            aria-label={t('Saved conversations', 'المحادثات المحفوظة')}
            value={conversationId ?? ''}
            onChange={(e) => openConversation(e.target.value)}
            disabled={busy}
            className="max-w-[220px] rounded-xl border border-[#E5DCCF] bg-white px-3 py-2 text-xs font-bold text-[#1A1715]"
          >
            <option value="">{t('New conversation', 'محادثة جديدة')}</option>
            {conversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleClear}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E5DCCF] text-xs font-bold text-[#6E645D] hover:text-[#B81104]"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('New Chat', 'محادثة جديدة')}</span>
          </button>
          {conversationId ? (
            <button
              type="button"
              onClick={deleteConversation}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E5DCCF] text-xs font-bold text-[#6E645D] hover:text-[#B81104]"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Delete', 'حذف')}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* General & Specific Filters (#7) */}
      <div className="cohort-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#6E645D] me-1">
              <Filter className="w-3.5 h-3.5 text-[#B81104]" aria-hidden="true" />
              <span>{t('Scope Filter:', 'نطاق البحث:')}</span>
            </span>
            {FILTER_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={filterMode === m.id}
                onClick={() => handleModeChange(m.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                  filterMode === m.id
                    ? 'bg-[#B81104] text-[#FFFACD] border-[#B81104]'
                    : 'bg-[#FDFBF7] text-[#6E645D] border-[#E5DCCF] hover:border-[#B81104]/40'
                }`}
              >
                {lang === 'ar' ? m.labelAr : m.labelEn}
              </button>
            ))}
          </div>

          {COURSE_SCOPED_MODES.includes(filterMode) ? (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={t('Filter by course', 'تصفية حسب المقرر')}
                value={selectedCourse}
                onChange={(e) => handleCourseChange(e.target.value)}
                className="rounded-xl border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-bold text-[#1A1715]"
              >
                {data.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id} · {lang === 'ar' ? c.nameAr : c.name}
                  </option>
                ))}
              </select>

              {specificItems.length > 0 ? (
                <select
                  aria-label={t('Filter specific item', 'تحديد عنصر معين')}
                  value={selectedItemId}
                  onChange={(e) => setSelectedItemId(e.target.value)}
                  className="max-w-[240px] rounded-xl border border-[#E9DBA9] bg-[#FFFACD]/60 px-3 py-1.5 text-xs font-bold text-[#302521]"
                >
                  <option value="ALL">
                    {t(`All ${filterMode} in ${selectedCourse}`, `كل ${filterMode} في ${selectedCourse}`)}
                  </option>
                  {specificItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {lang === 'ar' && item.titleAr ? item.titleAr : item.title}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Live Context Grounding Strip */}
        <div className="rounded-xl border border-[#EFE7DA] bg-[#FCFBF6] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          {filterMode === 'General' ? (
            <span className="text-[#6E645D]">
              <strong className="text-[#302521]">{t('Active Scope:', 'النطاق النشط:')}</strong>{' '}
              {t(
                `${data.courses.length} active courses · ${data.assignments.length} assignments · ${data.quizzes.length} quizzes/exams · 7-course registration rules.`,
                `${data.courses.length} مقررات نشطة · ${data.assignments.length} تكليفات · ${data.quizzes.length} اختبارات · لائحة الـ ٧ مقررات.`
              )}
            </span>
          ) : filterMode === 'Directory' ? (
            <span className="inline-flex items-center gap-1.5 text-[#6E645D]">
              <MapPin className="w-3.5 h-3.5 text-[#B81104]" aria-hidden="true" />
              <span>
                <strong className="text-[#302521]">{t('Directory & Map Scope:', 'نطاق الدليل والخريطة:')}</strong>{' '}
                {t(
                  `${DIRECTORY_PEOPLE.length} indexed profiles across ${CAMPUS_LOCATIONS.length} campus complexes.`,
                  `${DIRECTORY_PEOPLE.length} ملفًا عبر ${CAMPUS_LOCATIONS.length} مبانٍ جامعية.`
                )}
              </span>
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-[#6E645D]">
              <span className="inline-flex items-center gap-1.5 font-bold text-[#302521]">
                {filterMode === 'Assignments' ? (
                  <ClipboardList className="w-3.5 h-3.5 text-[#B81104]" aria-hidden="true" />
                ) : filterMode === 'Exams' ? (
                  <HelpCircle className="w-3.5 h-3.5 text-[#B81104]" aria-hidden="true" />
                ) : (
                  <BookOpen className="w-3.5 h-3.5 text-[#B81104]" aria-hidden="true" />
                )}
                <span>
                  {courseObj?.id} · {lang === 'ar' ? courseObj?.nameAr : courseObj?.name}
                </span>
              </span>
              <span>
                {courseObj?.teacher} · TA {courseObj?.ta}
              </span>
              {focusedSpecificItem ? (
                <span className="rounded-full bg-[#FFFACD] border border-[#E9DBA9] px-2.5 py-0.5 text-[11px] font-bold text-[#960D03]">
                  {t('Pinned:', 'محدد:')} {lang === 'ar' && focusedSpecificItem.titleAr ? focusedSpecificItem.titleAr : focusedSpecificItem.title}
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Admin Governance Disclosure / Lock Banner */}
      {studentAiLocked ? (
        <div
          role="alert"
          className="rounded-2xl border border-[#C93636]/35 bg-[#FFE9E5] p-4 flex items-center gap-3 text-xs font-bold text-[#9E1C0E]"
        >
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {aiGov.examWindowLock
              ? t(
                  'Exam-Window AI Lock is active: Student AI Assistant is paused by the Administrator during examinations.',
                  'قفل الامتحانات مفعل: تم إيقاف المساعد الذكي للطلاب مؤقتاً بقرار الإدارة أثناء فترة الامتحانات.'
                )
              : t(
                  'Student AI Assistant is currently disabled in Institutional AI Governance.',
                  'تم تعطيل مساعد الطالب الذكي من إعدادات الحوكمة الجامعية.'
                )}
          </span>
        </div>
      ) : !isAdmin && aiGov.disclosureText ? (
        <div className="rounded-2xl border border-[#E9DBA9] bg-[#FFFACD]/60 px-4 py-2.5 text-xs text-[#302521]">
          <strong className="text-[#960D03]">{t('Institutional AI Policy:', 'سياسة الذكاء الاصطناعي:')}</strong>{' '}
          {lang === 'ar' ? aiGov.disclosureTextAr || aiGov.disclosureText : aiGov.disclosureText}
        </div>
      ) : null}

      {/* Conversation History */}
      <div className="cohort-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div
          ref={listRef}
          onScroll={handleListScroll}
          role="log"
          aria-live="polite"
          className="space-y-3 max-h-[380px] overflow-y-auto pe-1"
        >
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.who === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-2xl rounded-2xl px-4 py-3 text-sm space-y-1.5 ${
                  msg.who === 'user'
                    ? 'bg-[#B81104] text-[#FFFACD]'
                    : msg.failed
                      ? 'bg-[#FFE9E5] border border-[#C93636]/30 text-[#8A1F1F]'
                      : 'bg-[#FDFBF7] border border-[#E5DCCF] text-[#1A1715]'
                }`}
                role={msg.failed ? 'alert' : undefined}
              >
                <div className="flex items-center justify-between gap-3 text-[11px] font-bold opacity-85">
                  <span className="inline-flex items-center gap-1">
                    {msg.who === 'assistant' && <Sparkles className="w-3 h-3 text-[#B81104]" aria-hidden="true" />}
                    <span>{msg.who === 'user' ? t('You', 'أنت') : 'Cohort AI'}</span>
                    {msg.who === 'assistant' && msg.preview ? <PreviewTag /> : null}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full ${
                      msg.who === 'user' ? 'bg-white/15 text-[#FFFACD]' : 'bg-[#EFE7DA] text-[#302521]'
                    }`}
                  >
                    {msg.filter}
                  </span>
                </div>
                {msg.who === 'assistant' && !msg.failed ? (
                  <MarkdownText text={msg.text} className="leading-relaxed" />
                ) : (
                  <p className="leading-relaxed whitespace-pre-line" dir="auto">
                    {msg.text}
                  </p>
                )}
                {msg.limitations?.map((note) => (
                  <p key={note} className="text-[11px] text-[#6E645D]" dir="auto">
                    {note}
                  </p>
                ))}
                {msg.sources?.length ? (
                  <div className="mt-2 border-t border-[#EFE7DA]/80 pt-2" aria-label={t('Answer sources', 'مصادر الإجابة')}>
                    <p className="mb-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#6E645D]">
                      <BookOpen className="h-3 w-3 text-[#B81104]" aria-hidden="true" />
                      {t('Sources', 'المصادر')}
                    </p>
                    <ul className="space-y-0.5 text-[11px] text-[#6E645D]" dir="auto">
                      {msg.sources.map((source, index) => (
                        <li key={source + index}>{source}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {msg.source ? (
                  <div className="pt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E645D] border-t border-[#EFE7DA]/80">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <BookOpen className="w-3 h-3 text-[#B81104]" aria-hidden="true" />
                      <span>
                        {t('Source:', 'المصدر:')} {msg.source}
                      </span>
                    </span>
                    {msg.targetPage ? (
                      <button
                        type="button"
                        onClick={() =>
                          navigate(msg.targetPage, {
                            courseId: msg.courseId || selectedCourse,
                            courseTab: msg.courseTab,
                            buildingId: msg.buildingId,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#FFFACD] border border-[#E9DBA9] px-2.5 py-1 text-[11px] font-bold text-[#960D03] hover:bg-[#FFF3B0]"
                      >
                        <span>{msg.actionLabel || t('Open source', 'فتح المصدر')}</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
          {busy && !history[history.length - 1]?.text ? (
            <p role="status" className="flex items-center gap-2 text-xs font-semibold text-[#6E645D]">
              <Sparkles className="h-3.5 w-3.5 animate-pulse text-[#B81104]" aria-hidden="true" />
              {t('Thinking…', 'جارٍ التفكير…')}
            </p>
          ) : null}
        </div>

        {isStaff ? (
          <div className="rounded-xl border border-[#E9DBA9] bg-[#FFFDF4] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-xs font-extrabold text-[#302521]">{t('Teaching Tools', 'أدوات التدريس')}</strong>
              <label className="flex items-center gap-2 text-[11px] font-semibold text-[#6E645D]">{t('Question count', 'عدد الأسئلة')}
                <select value={quizLength} onChange={(e) => setQuizLength(Number(e.target.value))} className="rounded-lg border border-[#E5DCCF] bg-white px-2 py-1">
                  {[5,10,15,20].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Draft a structured lesson plan for ${selectedCourse || 'my assigned course'} with learning outcomes, a timed teaching sequence, active-learning activities, formative checks, required materials and accessibility considerations. Clearly label assumptions.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('Lesson plan', 'خطة درس')}</button>
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Create a ${quizLength}-question assessment blueprint for ${selectedCourse || 'my assigned course'} with balanced difficulty, learning-outcome mapping, varied question types, answer key and rationales. Mark it as a draft for instructor review, not a published exam.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('Assessment builder', 'إعداد اختبار')}</button>
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Draft a transparent analytic grading rubric for ${selectedCourse || 'my assigned course'}. Include criteria, performance levels, point ranges and observable descriptors. Do not invent an official university grading policy.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('Rubric builder', 'إنشاء معيار تقييم')}</button>
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Analyze available submissions and grade-review records for ${selectedCourse || 'my assigned courses'}. Summarize workload, overdue/ungraded work and pending reviews without exposing student UUIDs or making final grading decisions.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('Grading overview', 'ملخص التصحيح')}</button>
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Summarize attendance patterns for my assigned sections using recorded attendance sessions and records. Highlight aggregate trends and data gaps; do not infer reasons for absence.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('Attendance insights', 'تحليل الحضور')}</button>
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Summarize my upcoming office hours and appointments from the records available to me. Do not change bookings or disclose unnecessary requester details.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('Office hours', 'الساعات المكتبية')}</button>
            </div>
          </div>
        ) : null}

        {isStaff ? <TeachingPreparationWorkspace /> : null}

        {!isStaff ? (
          <div className="rounded-xl border border-[#E9DBA9] bg-[#FFFDF4] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-xs font-extrabold text-[#302521]">{t('AI Study Tools', 'أدوات الدراسة بالذكاء الاصطناعي')}</strong>
              <label className="flex items-center gap-2 text-[11px] font-semibold text-[#6E645D]">{t('Quiz length', 'عدد الأسئلة')}
                <select value={quizLength} onChange={(e) => setQuizLength(Number(e.target.value))} className="rounded-lg border border-[#E5DCCF] bg-white px-2 py-1">
                  {[5,10,15,20].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Create a structured study summary for ${selectedCourse || 'my current courses'}. Use only published course materials available to me, organize by key concepts, definitions, examples and likely misconceptions, and cite sources.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('Smart summary', 'ملخص ذكي')}</button>
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Create 12 active-recall flashcards for ${selectedCourse || 'my current course'} from my published course materials. Format each as Question then Answer and cite sources.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('Flashcards', 'بطاقات تعليمية')}</button>
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Create a ${quizLength}-question practice quiz for ${selectedCourse || 'my current course'}, with a mix of question types. Put the answer key and brief explanations after all questions. This is practice, not an official exam. Ground it in my published course materials and cite sources.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('Practice quiz', 'اختبار تدريبي')}</button>
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Analyze my available released assessment results for ${selectedCourse || 'my courses'}. Identify evidence-backed strengths and focus areas; do not infer missing marks or use unreleased grades.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('Focus areas', 'نقاط تحتاج تركيزًا')}</button>
              <button type="button" disabled={busy} onClick={() => submitPrompt(`Build a realistic 7-day study plan for ${selectedCourse || 'my current courses'} using my available timetable, upcoming deadlines and published materials. Label assumptions and do not invent dates.`, true)} className="rounded-full border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('7-day study plan', 'خطة دراسة ٧ أيام')}</button>
            </div>
          </div>
        ) : null}

        {role === 'Student' && !studentAiLocked ? <StudyCompanion /> : null}

        {/* Quick prompts */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-[#EFE7DA]">
          {quickPrompts.map((promptText) => (
            <button
              key={promptText}
              type="button"
              onClick={() => submitPrompt(promptText)}
              disabled={busy || studentAiLocked}
              className="px-3 py-1.5 rounded-full bg-[#FFFACD]/70 hover:bg-[#FFFACD] border border-[#B81104]/20 text-xs font-semibold text-[#1A1715] transition-colors text-start disabled:opacity-45"
            >
              {promptText}
            </button>
          ))}
        </div>

        {attachments.length > 0 ? <div className="flex flex-wrap gap-2" aria-label={t('Attached files', 'الملفات المرفقة')}>
          {attachments.map((file) => <span key={file.id} className="inline-flex items-center gap-2 rounded-lg border border-[#E5DCCF] bg-white px-2.5 py-1.5 text-xs"><Paperclip className="h-3 w-3" aria-hidden="true" />{file.name}<button type="button" onClick={() => setAttachments((items) => items.filter((item) => item.id !== file.id))} aria-label={t('Remove attachment', 'إزالة المرفق')} className="font-bold text-[#B81104]">×</button></span>)}
        </div> : null}

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitPrompt(input);
          }}
          className="flex items-center gap-2"
        >
          <input ref={fileInputRef} type="file" multiple accept=".pdf,.docx,.txt,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/csv" onChange={handleFilesSelected} className="hidden" aria-label={t('Attach files', 'إرفاق ملفات')} />
          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy || uploading || attachments.length >= 5} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E5DCCF] bg-white text-[#6E645D] disabled:opacity-50" aria-label={t('Attach files', 'إرفاق ملفات')}><Paperclip className="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" onClick={toggleVoiceInput} disabled={busy || uploading} className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${listening ? 'border-[#B81104] bg-[#FFF0ED] text-[#B81104]' : 'border-[#E5DCCF] bg-white text-[#6E645D]'}`} aria-label={listening ? t('Stop voice input', 'إيقاف الإدخال الصوتي') : t('Start voice input', 'بدء الإدخال الصوتي')}><Mic className="h-4 w-4" aria-hidden="true" /></button>
          <input
            type="text"
            disabled={studentAiLocked}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={12000}
            dir="auto"
            aria-label={t('Ask Cohort AI Assistant', 'اسأل مساعد كوهورت الذكي')}
            placeholder={
              studentAiLocked
                ? t('Assistant paused during Exam-Window AI Lock', 'المساعد متوقف أثناء قفل الامتحانات')
                : t(`Ask a ${filterMode.toLowerCase()} academic question...`, 'اكتب سؤالك الأكاديمي هنا...')
            }
            className="flex-1 rounded-2xl border border-[#E5DCCF] bg-white px-4 py-2.5 text-sm text-[#1A1715] disabled:bg-[#F3EFE6]"
          />
          <button
            type="submit"
            disabled={busy || uploading || studentAiLocked || (!input.trim() && attachments.length === 0)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#B81104] text-[#FFFACD] text-sm font-bold hover:bg-[#960D03] transition-colors disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>{uploading ? t('Uploading…', 'جارٍ الرفع…') : t('Ask', 'إرسال')}</span>
          </button>
        </form>
      </div>
    </section>
  );
}

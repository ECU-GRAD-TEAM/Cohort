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
import { TeachingPreparationWorkspace } from './TeachingPreparationWorkspace';

const FILTER_MODES = [
  { id: 'General', labelEn: 'General University', labelAr: 'Ø¹Ø§Ù… (Ø§Ù„Ø¬Ø§Ù…Ø¹Ø©)' },
  { id: 'Course', labelEn: 'By Specific Course', labelAr: 'Ø­Ø³Ø¨ Ù…Ù‚Ø±Ø± Ù…Ø­Ø¯Ø¯' },
  { id: 'Materials', labelEn: 'Course Materials', labelAr: 'Ø§Ù„Ù…ÙˆØ§Ø¯ Ø§Ù„Ø¯Ø±Ø§Ø³ÙŠØ©' },
  { id: 'Assignments', labelEn: 'Assignments & Rubrics', labelAr: 'Ø§Ù„ØªÙƒÙ„ÙŠÙØ§Øª ÙˆÙ…Ø¹Ø§ÙŠÙŠØ± Ø§Ù„ØªÙ‚ÙŠÙŠÙ…' },
  { id: 'Exams', labelEn: 'Quizzes & Exams', labelAr: 'Ø§Ù„Ø§Ø®ØªØ¨Ø§Ø±Ø§Øª ÙˆØ§Ù„Ø§Ù…ØªØ­Ø§Ù†Ø§Øª' },
  { id: 'Directory', labelEn: 'People & Campus Map', labelAr: 'Ø§Ù„Ø¯Ù„ÙŠÙ„ ÙˆØ§Ù„Ø®Ø±ÙŠØ·Ø©' },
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
  const [selectedSkill, setSelectedSkill] = useState(null);
  const [selectedCourse, setSelectedCourse] = useState(data.courses[0]?.id || '');
  const [selectedItemId, setSelectedItemId] = useState('ALL');
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [listening, setListening] = useState(false);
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
      'Ù…Ø±Ø­Ø¨Ù‹Ø§! Ø£Ù†Ø§ Ù…Ø³Ø§Ø¹Ø¯ Cohort. Ø§Ø·Ù„Ø¨ Ù…Ù†ÙŠ Ø´Ø±Ø­ Ù…ÙˆØ¶ÙˆØ¹ Ø£Ùˆ Ø§Ø®ØªØ¨Ø§Ø±Ùƒ Ø£Ùˆ ØªÙ†Ø¸ÙŠÙ… Ø£Ø³Ø¨ÙˆØ¹Ùƒ Ø§Ù„Ø¯Ø±Ø§Ø³ÙŠ Ø£Ùˆ ØªÙˆØ¶ÙŠØ­ Ø¥Ø¬Ø±Ø§Ø¡ Ø¬Ø§Ù…Ø¹ÙŠ.'
    ),
  };
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [conversations, setConversations] = useState([]);
  // A reply that hasn't started yet shows as "Thinkingâ€¦" instead of an empty bubble.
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
      showToast(t('Conversation deleted', 'ØªÙ… Ø­Ø°Ù Ø§Ù„Ù…Ø­Ø§Ø¯Ø«Ø©'));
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
  const availableSkills = isStaff ? [
    { id: 'lesson-design', name: 'Lesson design', description: 'Plan outcomes, learning activities and session flow.' },
    { id: 'assessment-design', name: 'Assessment design', description: 'Align assessment tasks with learning outcomes.' },
    { id: 'rubric-review', name: 'Rubric review', description: 'Build and critique transparent grading criteria.' },
    { id: 'feedback-coach', name: 'Feedback coach', description: 'Write constructive, evidence-based feedback drafts.' },
    { id: 'teaching-insights', name: 'Teaching insights', description: 'Interpret authorized course and teaching records.' },
  ] : role === 'Student' ? [
    { id: 'study-guide', name: 'Study guide', description: 'Turn published course resources into structured study guidance.' },
    { id: 'flashcard-coach', name: 'Flashcard coach', description: 'Practice active recall from your course materials.' },
    { id: 'practice-quiz', name: 'Practice quiz', description: 'Generate formative questions with explanations.' },
    { id: 'concept-explainer', name: 'Concept explainer', description: 'Understand difficult ideas step by step.' },
    { id: 'study-planner', name: 'Study planner', description: 'Create a realistic revision plan around your priorities.' },
  ] : [];
  const activeSkill = availableSkills.find((skill) => skill.id === selectedSkill) || null;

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
      if (q.includes('capacity') || q.includes('90%') || q.includes('Ø³Ø¹Ø©') || q.includes('Ø¥Ø´ØºØ§Ù„')) {
        const highLoad = (data.courses || []).filter(
          (c) => c.capacity && (c.enrolled / c.capacity) * 100 >= 85
        );
        return {
          text: t(
            `Institutional section utilization: ${highLoad
              .map((c) => `${c.id} (${c.enrolled}/${c.capacity} Â· ${Math.round((c.enrolled / c.capacity) * 100)}%)`)
              .join(', ') || 'All sections below 85%'} across ${(data.courses || []).length} courses.`,
            `Ø¥Ø´ØºØ§Ù„ Ø§Ù„Ø´Ø¹Ø¨ Ø§Ù„Ø¯Ø±Ø§Ø³ÙŠØ©: ${highLoad
              .map((c) => `${c.id} (${c.enrolled}/${c.capacity})`)
              .join('ØŒ ') || 'Ø¬Ù…ÙŠØ¹ Ø§Ù„Ù…Ù‚Ø±Ø±Ø§Øª Ø£Ù‚Ù„ Ù…Ù† Ù¨Ù¥Ùª'}.`
          ),
          source: t('University Analytics Â· Course Catalog', 'Ø§Ù„ØªØ­Ù„ÙŠÙ„Ø§Øª Ø§Ù„Ø¬Ø§Ù…Ø¹ÙŠØ© Â· Ø³Ø¹Ø© Ø§Ù„Ù…Ù‚Ø±Ø±Ø§Øª'),
          targetPage: 'admin-directory',
          actionLabel: t('Open Catalog & Caps', 'Ø¥Ø¯Ø§Ø±Ø© Ø§Ù„Ø³Ø¹Ø§Øª'),
        };
      }
      if (q.includes('petition') || q.includes('pending') || q.includes('queue') || q.includes('ØªØ°Ø§ÙƒØ±') || q.includes('Ù…Ø¹Ù„Ù‚Ø©')) {
        const pendPet = (data.petitions || []).filter((p) => !['Approved', 'Rejected', 'Resolved'].includes(p.status)).length;
        const pendReg = (data.registrations || []).filter((r) => ['Pending Advisor', 'Waitlisted'].includes(r.status)).length;
        const openTk = (data.supportTickets || []).filter((tk) => tk.status !== 'Resolved').length;
        return {
          text: t(
            `Governance Queue Summary: ${pendPet} pending petition(s), ${pendReg} pending/waitlisted enrolment(s), and ${openTk} open support ticket(s).`,
            `Ù…Ù„Ø®Øµ Ù‚Ø§Ø¦Ù…Ø© Ø§Ù„Ø­ÙˆÙƒÙ…Ø©: ${pendPet} Ø§Ù„ØªÙ…Ø§Ø³ Ù…Ø¹Ù„Ù‚ØŒ ${pendReg} Ø·Ù„Ø¨ ØªØ³Ø¬ÙŠÙ„ØŒ Ùˆ${openTk} ØªØ°ÙƒØ±Ø© Ø¯Ø¹Ù… Ù…ÙØªÙˆØ­Ø©.`
          ),
          source: t('Institutional Governance Queue', 'Ù…Ø±ÙƒØ² Ø§Ù„Ø­ÙˆÙƒÙ…Ø© ÙˆØ§Ù„Ø§Ù„ØªÙ…Ø§Ø³Ø§Øª'),
          targetPage: 'admin-governance',
          actionLabel: t('Open Governance Queue', 'ÙØªØ­ Ù‚Ø§Ø¦Ù…Ø© Ø§Ù„Ø­ÙˆÙƒÙ…Ø©'),
        };
      }
      if (q.includes('policy') || q.includes('quota') || q.includes('budget') || q.includes('regulation') || q.includes('Ø³ÙŠØ§Ø³Ø©') || q.includes('Ù„ÙˆØ§Ø¦Ø­')) {
        const indexedRegs = (data.regulations || []).filter((r) => r.ragIndexed);
        return {
          text: t(
            `AI Policy Status: Student AI ${aiGov.studentAssistantEnabled !== false ? 'Enabled' : 'Disabled'}, Exam Lock ${aiGov.examWindowLock ? 'ON' : 'OFF'}, HITL Grading ${aiGov.staffGradingHitl !== false ? 'Mandatory' : 'Optional'}. Spend: $${aiGov.monthlySpendUsd || 742}/$${aiGov.monthlyBudgetUsd || 1200}. Indexed regulations (${indexedRegs.length}): ${indexedRegs.map((r) => r.code).join(', ')}.`,
            `Ø­Ø§Ù„Ø© Ø³ÙŠØ§Ø³Ø© Ø§Ù„Ø°ÙƒØ§Ø¡ Ø§Ù„Ø§ØµØ·Ù†Ø§Ø¹ÙŠ: Ù…Ø³Ø§Ø¹Ø¯ Ø§Ù„Ø·Ø§Ù„Ø¨ ${aiGov.studentAssistantEnabled !== false ? 'Ù…ÙØ¹Ù„' : 'Ù…ØºÙ„Ù‚'}ØŒ Ù‚ÙÙ„ Ø§Ù„Ø§Ù…ØªØ­Ø§Ù†Ø§Øª ${aiGov.examWindowLock ? 'Ù…ÙØ¹Ù„' : 'Ù…Ø¹Ø·Ù„'}ØŒ Ø§Ù„Ø¥Ù†ÙØ§Ù‚ $${aiGov.monthlySpendUsd || 742}/$${aiGov.monthlyBudgetUsd || 1200}. Ø§Ù„Ù„ÙˆØ§Ø¦Ø­ Ø§Ù„Ù…ÙÙ‡Ø±Ø³Ø© (${indexedRegs.length}): ${indexedRegs.map((r) => r.code).join('ØŒ ')}.`
          ),
          source: t('AI Governance & Regulations Store', 'Ø³Ø¬Ù„ Ø§Ù„Ø­ÙˆÙƒÙ…Ø© ÙˆØ§Ù„Ù„ÙˆØ§Ø¦Ø­'),
          targetPage: 'admin-governance',
          actionLabel: t('Open AI Governance', 'Ø¶ÙˆØ§Ø¨Ø· Ø§Ù„Ø°ÙƒØ§Ø¡ Ø§Ù„Ø§ØµØ·Ù†Ø§Ø¹ÙŠ'),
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
          q.includes('Ù…Ø±Ø´Ø¯') ||
          q.includes('ØºØ±ÙØ©')))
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

      if (q.includes('advisee') || q.includes('attendance watch') || q.includes('Ø¥Ø±Ø´Ø§Ø¯')) {
        const watchList = DIRECTORY_PEOPLE.filter(
          (p) => p.category === 'Student' && (p.attendance || 100) < 85
        );
        return {
          text: t(
            `Advisee attendance summary: ${watchList.length} student(s) currently below the 85% threshold (${watchList
              .map((w) => `${w.name}: ${w.attendance}%`)
              .join(', ') || 'None'}).`,
            `Ù…Ù„Ø®Øµ Ø­Ø¶ÙˆØ± Ø·Ù„Ø§Ø¨ Ø§Ù„Ø¥Ø±Ø´Ø§Ø¯: ${watchList.length} Ø·Ø§Ù„Ø¨ Ø¯ÙˆÙ† Ø­Ø¯ Ù¨Ù¥Ùª (${watchList
              .map((w) => `${w.nameAr}: ${w.attendance}%`)
              .join('ØŒ ')}).`
          ),
          source: t('Campus Directory Â· Advisee Standing', 'Ø¯Ù„ÙŠÙ„ Ø§Ù„Ø·Ù„Ø§Ø¨ Â· Ø­Ø§Ù„Ø© Ø§Ù„Ø­Ø¶ÙˆØ±'),
          targetPage: 'academic-affairs',
          actionLabel: t('Open Academic Affairs', 'ÙØªØ­ Ø§Ù„Ø´Ø¤ÙˆÙ† Ø§Ù„Ø£ÙƒØ§Ø¯ÙŠÙ…ÙŠØ©'),
        };
      }

      return {
        text: t(
          `${targetPerson.name} (${targetPerson.subRole}) â€” ${targetPerson.room}${targetPerson.officeHours ? ` Â· Office Hours: ${targetPerson.officeHours}` : ''}.${bldg ? ` Building: ${bldg.name} (${bldg.zone}).` : ''}`,
          `${targetPerson.nameAr} (${targetPerson.subRoleAr}) â€” ${targetPerson.room}${targetPerson.officeHours ? ` Â· Ø§Ù„Ø³Ø§Ø¹Ø§Øª Ø§Ù„Ù…ÙƒØªØ¨ÙŠØ©: ${targetPerson.officeHours}` : ''}.${bldg ? ` Ø§Ù„Ù…Ø¨Ù†Ù‰: ${bldg.nameAr}.` : ''}`
        ),
        source: `${t('Campus Directory & Map', 'Ø¯Ù„ÙŠÙ„ Ø§Ù„Ø¬Ø§Ù…Ø¹Ø© ÙˆØ§Ù„Ø®Ø±ÙŠØ·Ø©')} Â· ${targetPerson.room}`,
        targetPage: 'map',
        buildingId: targetPerson.buildingId,
        actionLabel: t('Locate on Campus Map', 'Ø¹Ø±Ø¶ Ø¹Ù„Ù‰ Ø®Ø±ÙŠØ·Ø© Ø§Ù„Ø­Ø±Ù…'),
      };
    }

    // 2. Assignments & Rubrics grounded lookup
    if (
      filterMode === 'Assignments' ||
      (isGeneral &&
        (q.includes('assignment') ||
          q.includes('rubric') ||
          q.includes('ØªÙƒÙ„ÙŠÙ') ||
          q.includes('Ù…Ø¹Ø§ÙŠÙŠØ±')))
    ) {
      const targetAsg =
        (focusedSpecificItem && filterMode === 'Assignments' ? focusedSpecificItem : null) ||
        courseAssignments[0] ||
        (isGeneral ? data.assignments[0] : null);
      if (!targetAsg) {
        return {
          text: t(
            `No interactive assignments are currently listed under ${selectedCourse}.`,
            `Ù„Ø§ ØªÙˆØ¬Ø¯ ØªÙƒÙ„ÙŠÙØ§Øª Ù…Ø¶Ø§ÙØ© Ø­Ø§Ù„ÙŠÙ‹Ø§ Ù„Ù…Ù‚Ø±Ø± ${selectedCourse}.`
          ),
          source: `${selectedCourse} Assignments`,
          targetPage: 'courses',
          courseId: selectedCourse,
          courseTab: 'Assignments',
          actionLabel: t('Open Assignments Tab', 'ÙØªØ­ ØªØ¨ÙˆÙŠØ¨ Ø§Ù„ØªÙƒÙ„ÙŠÙØ§Øª'),
        };
      }
      const qCount = (targetAsg.questions || []).length;
      const totalPts = (targetAsg.questions || []).reduce((acc, item) => acc + (item.points || 0), 0);
      const writtenQ = (targetAsg.questions || []).find((item) => item.rubric);
      return {
        text: t(
          `[${targetAsg.course} Â· ${targetAsg.title}] Due ${targetAsg.due}. Format: ${targetAsg.templateType || 'Interactive Template'} (${qCount} questions, ${totalPts} pts). ${targetAsg.instructions}${writtenQ ? ` Written rubric focus: "${writtenQ.rubric}".` : ''}`,
          `[${targetAsg.course} Â· ${targetAsg.titleAr || targetAsg.title}] Ø§Ù„Ù…ÙˆØ¹Ø¯: ${targetAsg.due}. ÙŠØ­ØªÙˆÙŠ Ø¹Ù„Ù‰ ${qCount} Ø£Ø³Ø¦Ù„Ø© (${totalPts} Ø¯Ø±Ø¬Ø©). ${writtenQ ? `Ù…Ø¹ÙŠØ§Ø± Ø§Ù„ØªØµØ­ÙŠØ­ Ø§Ù„Ù…Ù‚Ø§Ù„ÙŠ: "${writtenQ.rubric}".` : ''}`
        ),
        source: `${targetAsg.course} Â· ${targetAsg.title}`,
        targetPage: 'courses',
        courseId: targetAsg.course,
        courseTab: 'Assignments',
        actionLabel: t('Open Assignment Studio', 'ÙØªØ­ Ø§Ø³ØªÙˆØ¯ÙŠÙˆ Ø§Ù„ØªÙƒÙ„ÙŠÙ'),
      };
    }

    // 3. Course Materials grounded lookup
    if (
      filterMode === 'Materials' ||
      (isGeneral &&
        (q.includes('material') ||
          q.includes('slides') ||
          q.includes('Ù…Ø§Ø¯Ø©') ||
          q.includes('Ù…ÙˆØ§Ø¯')))
    ) {
      const mat =
        (focusedSpecificItem && filterMode === 'Materials' ? focusedSpecificItem : null) ||
        courseMaterials[0] ||
        (isGeneral ? data.materials[0] : null);
      if (!mat) {
        return {
          text: t(
            `No study materials are currently uploaded under ${selectedCourse}.`,
            `Ù„Ø§ ØªÙˆØ¬Ø¯ Ù…ÙˆØ§Ø¯ Ø¯Ø±Ø§Ø³ÙŠØ© Ù…Ø±ÙÙˆØ¹Ø© Ø­Ø§Ù„ÙŠÙ‹Ø§ Ù„Ù…Ù‚Ø±Ø± ${selectedCourse}.`
          ),
          source: `${selectedCourse} Materials`,
          targetPage: 'courses',
          courseId: selectedCourse,
          courseTab: 'Materials',
          actionLabel: t('Open Course Materials', 'ÙØªØ­ Ø§Ù„Ù…ÙˆØ§Ø¯ Ø§Ù„Ø¯Ø±Ø§Ø³ÙŠØ©'),
        };
      }
      return {
        text: t(
          `From ${mat.course} "${mat.title}" (${mat.folder} Â· v${mat.version}, updated ${mat.date}): ${mat.notes}`,
          `Ù…Ù† Ù…Ø§Ø¯Ø© ${mat.course} "${mat.title}" (Ø§Ù„Ø¥ØµØ¯Ø§Ø± ${mat.version}): ${mat.notes}`
        ),
        source: `${mat.course} Â· ${mat.title} (v${mat.version})`,
        targetPage: 'courses',
        courseId: mat.course,
        courseTab: 'Materials',
        actionLabel: t('Open Course Materials', 'ÙØªØ­ Ø§Ù„Ù…ÙˆØ§Ø¯ Ø§Ù„Ø¯Ø±Ø§Ø³ÙŠØ©'),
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
          q.includes('Ø§Ù…ØªØ­Ø§Ù†') ||
          q.includes('Ø§Ø®ØªØ¨Ø§Ø±')))
    ) {
      if (focusedSpecificItem && filterMode === 'Exams') {
        const qCount = (focusedSpecificItem.questions || []).length;
        return {
          text: t(
            `[${focusedSpecificItem.course} Â· ${focusedSpecificItem.title}] ${focusedSpecificItem.kind} (${focusedSpecificItem.status}) Â· Scheduled ${focusedSpecificItem.date} Â· Duration ${focusedSpecificItem.duration} min.${focusedSpecificItem.room ? ` Hall: ${focusedSpecificItem.room}.` : ''} Includes ${qCount} interactive question(s).`,
            `[${focusedSpecificItem.course} Â· ${focusedSpecificItem.titleAr || focusedSpecificItem.title}] Ø§Ù„Ù…ÙˆØ¹Ø¯: ${focusedSpecificItem.date} Â· Ø§Ù„Ù…Ø¯Ø© ${focusedSpecificItem.duration} Ø¯Ù‚ÙŠÙ‚Ø© Â· ${qCount} Ø£Ø³Ø¦Ù„Ø©.`
          ),
          source: `${focusedSpecificItem.course} Â· ${focusedSpecificItem.title}`,
          targetPage: 'courses',
          courseId: focusedSpecificItem.course,
          courseTab: 'Quizzes & Exams',
          actionLabel: t('Open Quiz & Exam View', 'ÙØªØ­ Ø§Ù„Ø§Ø®ØªØ¨Ø§Ø± ÙÙŠ Ø§Ù„Ù…Ù‚Ø±Ø±'),
        };
      }

      const upcoming = data.assignments.filter((a) => !a.submitted);
      const nextExam = data.quizzes.find((qz) => qz.kind === 'Exam');
      const activeQuiz = courseQuizzes[0] || (isGeneral ? data.quizzes[0] : null);
      return {
        text: t(
          `Upcoming assessments: ${upcoming.length} pending assignment(s) (${upcoming
            .map((a) => `${a.course}: ${a.title} due ${a.due}`)
            .join('; ')}). Active quiz in ${selectedCourse}: ${activeQuiz ? `${activeQuiz.title} (${activeQuiz.duration} min Â· ${(activeQuiz.questions || []).length} questions)` : 'None'}.${nextExam ? ` Next Midterm Exam: ${nextExam.course} on ${nextExam.date} at ${nextExam.room}.` : ''}`,
          `Ø§Ù„ØªÙ‚ÙŠÙŠÙ…Ø§Øª Ø§Ù„Ù‚Ø§Ø¯Ù…Ø©: ${upcoming.length} ØªÙƒÙ„ÙŠÙØ§Øª Ù‚ÙŠØ¯ Ø§Ù„ØªØ³Ù„ÙŠÙ…ØŒ ÙˆØ§Ù„Ø§Ø®ØªØ¨Ø§Ø± Ø§Ù„Ù…ØªØ§Ø­: ${activeQuiz ? `${activeQuiz.course} (${activeQuiz.duration} Ø¯Ù‚ÙŠÙ‚Ø©)` : 'Ù„Ø§ ÙŠÙˆØ¬Ø¯'}.${nextExam ? ` Ø§Ù„Ø§Ù…ØªØ­Ø§Ù† Ø§Ù„Ù‚Ø§Ø¯Ù…: ${nextExam.course} Ø¨ØªØ§Ø±ÙŠØ® ${nextExam.date} ÙÙŠ ${nextExam.room}.` : ''}`
        ),
        source: t('Assignments, Quizzes & Exam Schedule Store', 'Ø³Ø¬Ù„ Ø§Ù„ØªÙƒÙ„ÙŠÙØ§Øª ÙˆØ§Ù„Ø§Ø®ØªØ¨Ø§Ø±Ø§Øª ÙˆØ§Ù„Ø§Ù…ØªØ­Ø§Ù†Ø§Øª'),
        targetPage: 'schedule',
        actionLabel: t('Open Schedule & Calendar', 'ÙØªØ­ Ø§Ù„Ø¬Ø¯ÙˆÙ„ ÙˆØ§Ù„ØªÙ‚ÙˆÙŠÙ…'),
      };
    }

    // 5. Registration & 7-Course Policy
    if (q.includes('register') || q.includes('7') || q.includes('credit') || q.includes('ØªØ³Ø¬ÙŠÙ„')) {
      return {
        text: t(
          `Course Registration allows up to 7 courses per term (Lecture, Lab, and Section components) with automatic prerequisite and schedule-clash checks. Currently ${data.registrations.length} approved registration(s) are recorded.`,
          `ÙŠØªÙŠØ­ Ù†Ø¸Ø§Ù… Ø§Ù„ØªØ³Ø¬ÙŠÙ„ Ø­ØªÙ‰ Ù§ Ù…Ù‚Ø±Ø±Ø§Øª ÙÙŠ Ø§Ù„ÙØµÙ„ (Ù…Ø­Ø§Ø¶Ø±Ø© ÙˆÙ…Ø¹Ù…Ù„ ÙˆØ³ÙƒØ´Ù†) Ù…Ø¹ ÙØ­Øµ Ø§Ù„Ù…ØªØ·Ù„Ø¨Ø§Øª ÙˆØ§Ù„ØªØ¹Ø§Ø±Ø¶ ØªÙ„Ù‚Ø§Ø¦ÙŠÙ‹Ø§. Ù„Ø¯ÙŠÙƒ Ø­Ø§Ù„ÙŠÙ‹Ø§ ${data.registrations.length} Ù…Ù‚Ø±Ø±Ø§Øª Ù…Ø³Ø¬Ù„Ø©.`
        ),
        source: t('Cohort Registration Policy Â· Max 7 Courses', 'Ù„Ø§Ø¦Ø­Ø© Ø§Ù„ØªØ³Ø¬ÙŠÙ„ Â· Ø­Ø¯ Ù§ Ù…Ù‚Ø±Ø±Ø§Øª'),
        targetPage: 'registration',
        actionLabel: t('Open Course Registration', 'ÙØªØ­ ØªØ³Ø¬ÙŠÙ„ Ø§Ù„Ù…Ù‚Ø±Ø±Ø§Øª'),
      };
    }

    // 6. Appeals, Petitions & Staff Workflows
    if (
      q.includes('appeal') ||
      q.includes('grade') ||
      q.includes('petition') ||
      q.includes('draft') ||
      q.includes('Ø§Ù„ØªÙ…Ø§Ø³') ||
      q.includes('Ø¯Ø±Ø¬Ø§Øª')
    ) {
      if (q.includes('draft') || q.includes('outline') || q.includes('Ù…Ø®Ø·Ø·')) {
        return {
          text: t(
            `Suggested 3-question interactive template outline for ${selectedCourse}: (1) MCQ concept check (5 pts), (2) True/False edge-case verification (5 pts), (3) Written explanation with automated rubric (10 pts). You can author all 3 directly in Assessment Studio.`,
            `Ù…Ø®Ø·Ø· Ù…Ù‚ØªØ±Ø­ Ù…Ù† Ù£ Ø£Ø³Ø¦Ù„Ø© Ù„Ù…Ù‚Ø±Ø± ${selectedCourse}: (Ù¡) Ø§Ø®ØªÙŠØ§Ø± Ù…Ù† Ù…ØªØ¹Ø¯Ø¯ (Ù¥ Ø¯Ø±Ø¬Ø§Øª)ØŒ (Ù¢) ØµØ­ Ø£Ùˆ Ø®Ø·Ø£ (Ù¥ Ø¯Ø±Ø¬Ø§Øª)ØŒ (Ù£) Ø³Ø¤Ø§Ù„ Ù…Ù‚Ø§Ù„ÙŠ Ø¨Ù…Ø¹ÙŠØ§Ø± ØªØµØ­ÙŠØ­ (Ù¡Ù  Ø¯Ø±Ø¬Ø§Øª). ÙŠÙ…ÙƒÙ†Ùƒ Ø¥Ù†Ø´Ø§Ø¤Ù‡ Ù…Ù† Ø§Ø³ØªÙˆØ¯ÙŠÙˆ Ø§Ù„Ù‚ÙˆØ§Ù„Ø¨.`
          ),
          source: `${selectedCourse} Â· ${t('Assessment Template Studio', 'Ø§Ø³ØªÙˆØ¯ÙŠÙˆ Ù‚ÙˆØ§Ù„Ø¨ Ø§Ù„ØªÙ‚ÙŠÙŠÙ…')}`,
          targetPage: 'grading',
          actionLabel: t('Open Template Studio', 'ÙØªØ­ Ø§Ø³ØªÙˆØ¯ÙŠÙˆ Ø§Ù„Ù‚ÙˆØ§Ù„Ø¨'),
        };
      }
      const needs = data.gradeReviews.filter((g) => g.status === 'Needs review');
      const pend = data.petitions.filter((p) => !p.status.toLowerCase().includes('approved'));
      return {
        text: t(
          `There are currently ${needs.length} grade appeal(s) marked "Needs review" and ${pend.length} advisee petition(s) awaiting review.`,
          `ÙŠÙˆØ¬Ø¯ Ø­Ø§Ù„ÙŠÙ‹Ø§ ${needs.length} Ø§Ù„ØªÙ…Ø§Ø³ Ø¯Ø±Ø¬Ø§Øª Ù„Ù„Ù…Ø±Ø§Ø¬Ø¹Ø© Ùˆ${pend.length} Ø·Ù„Ø¨ Ø£ÙƒØ§Ø¯ÙŠÙ…ÙŠ Ø¨Ø§Ù†ØªØ¸Ø§Ø± Ø§Ù„Ù‚Ø±Ø§Ø±.`
        ),
        source: t('Grading Studio & Academic Affairs', 'Ø³Ø¬Ù„ Ø§Ù„ØªÙ‚ÙŠÙŠÙ…Ø§Øª ÙˆØ§Ù„Ø´Ø¤ÙˆÙ† Ø§Ù„Ø£ÙƒØ§Ø¯ÙŠÙ…ÙŠØ©'),
        targetPage: isStaff ? 'grading' : 'academic-affairs',
        actionLabel: isStaff ? t('Open Grading Studio', 'ÙØªØ­ Ø§Ù„ØªÙ‚ÙŠÙŠÙ…') : t('Open Academic Affairs', 'ÙØªØ­ Ø§Ù„Ø´Ø¤ÙˆÙ† Ø§Ù„Ø£ÙƒØ§Ø¯ÙŠÙ…ÙŠØ©'),
      };
    }

    // 8. General workspace summary
    return {
      text: t(
        `Context [${filterMode}]: Grounded across ${data.courses.length} active courses, ${data.assignments.length} interactive assignments, ${data.quizzes.length} quizzes/exams, and ${DIRECTORY_PEOPLE.length} campus directory contacts. Select a specific filter above (Course, Materials, Assignments, Exams, or People & Map) for exact item citations.`,
        `Ø³ÙŠØ§Ù‚ [${filterMode}]: ØªÙ… Ø§Ù„Ø¨Ø­Ø« ÙÙŠ ${data.courses.length} Ù…Ù‚Ø±Ø±Ø§Øª Ùˆ${data.assignments.length} ØªÙƒÙ„ÙŠÙØ§Øª ØªÙØ§Ø¹Ù„ÙŠØ© Ùˆ${DIRECTORY_PEOPLE.length} Ø¬Ù‡Ø© Ø§ØªØµØ§Ù„ Ø¨Ø§Ù„Ø¯Ù„ÙŠÙ„. Ø§Ø³ØªØ®Ø¯Ù… Ø§Ù„ÙÙ„Ø§ØªØ± Ø£Ø¹Ù„Ø§Ù‡ Ù„ØªØ­Ø¯ÙŠØ¯ Ø¹Ù†ØµØ± Ø¨Ø¹ÙŠÙ†Ù‡.`
      ),
      source: t('Cohort Grounded Workspace Index', 'ÙÙ‡Ø±Ø³ Ù…Ù†ØµØ© ÙƒÙˆÙ‡ÙˆØ±Øª Ø§Ù„Ù…ÙˆØ«Ù‚'),
      targetPage: 'dashboard',
      actionLabel: t('Back to Dashboard', 'Ø§Ù„Ø¹ÙˆØ¯Ø© Ù„Ù„Ø±Ø¦ÙŠØ³ÙŠØ©'),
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
          { ...(conversationId ? { conversationId } : {}), message, language: 'auto', history: staffHistory, attachments: chatAttachments, ...(activeSkill ? { skillId: activeSkill.id } : {}) },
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
              update({ text: event.message || t('The assistant could not answer.', 'ØªØ¹Ø°Ù‘Ø± Ø¹Ù„Ù‰ Ø§Ù„Ù…Ø³Ø§Ø¹Ø¯ Ø§Ù„Ø¥Ø¬Ø§Ø¨Ø©.'), failed: true });
            }
          }
        );
        if (!finished) update({ text: text || t('The answer was cut off. Please try again.', 'Ø§Ù†Ù‚Ø·Ø¹Øª Ø§Ù„Ø¥Ø¬Ø§Ø¨Ø©. Ø­Ø§ÙˆÙ„ Ù…Ø±Ø© Ø£Ø®Ø±Ù‰.'), failed: !text });
        loadConversations();
      } else {
        await api.chatStream(
          { ...(conversationId ? { conversationId } : {}), message, language: 'auto', attachments: chatAttachments, ...(activeSkill ? { skillId: activeSkill.id } : {}) },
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
              update({ text: event.message || t('The assistant could not answer.', 'ØªØ¹Ø°Ù‘Ø± Ø¹Ù„Ù‰ Ø§Ù„Ù…Ø³Ø§Ø¹Ø¯ Ø§Ù„Ø¥Ø¬Ø§Ø¨Ø©.'), failed: true });
            }
          }
        );
        if (!finished) {
          update({ text: text || t('The answer was cut off. Please try again.', 'Ø§Ù†Ù‚Ø·Ø¹Øª Ø§Ù„Ø¥Ø¬Ø§Ø¨Ø©. Ø­Ø§ÙˆÙ„ Ù…Ø±Ø© Ø£Ø®Ø±Ù‰.'), failed: !text });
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
          'ØªÙ… Ø¥ØºÙ„Ø§Ù‚ Ù…Ø³Ø§Ø¹Ø¯ Ø§Ù„Ø·Ø§Ù„Ø¨ Ø§Ù„Ø°ÙƒÙŠ Ø­Ø§Ù„ÙŠØ§Ù‹ ÙˆÙÙ‚ Ø³ÙŠØ§Ø³Ø© Ø§Ù„Ø¥Ø¯Ø§Ø±Ø© Ø§Ù„Ø¬Ø§Ù…Ø¹ÙŠØ©.'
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
    const filterLabel = scopeParts.join(' Â· ');
    const live = isStaff || forceLive || LIVE_MODES.includes(filterMode) || attachments.length > 0;
    const userTurn = { id: `u-${Date.now()}`, who: 'user', filter: filterLabel, text: clean, preview: !live };
    setInput('');
    followRef.current = true;

    if (live) {
      setHistory((prev) => [...prev, userTurn]);
      const attached = attachments;
      setAttachments([]);
      askAssistant(clean || t('Please review the attached file(s).', 'ÙŠØ±Ø¬Ù‰ Ù…Ø±Ø§Ø¬Ø¹Ø© Ø§Ù„Ù…Ù„ÙØ§Øª Ø§Ù„Ù…Ø±ÙÙ‚Ø©.'), filterLabel, attached);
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
      showToast(t('You can attach up to 5 files per message.', 'ÙŠÙ…ÙƒÙ†Ùƒ Ø¥Ø±ÙØ§Ù‚ Ù¥ Ù…Ù„ÙØ§Øª ÙƒØ­Ø¯ Ø£Ù‚ØµÙ‰ Ù„ÙƒÙ„ Ø±Ø³Ø§Ù„Ø©.'));
      return;
    }
    const allowed = new Set(['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain','text/csv']);
    if (selected.some((file) => !allowed.has(file.type) || file.size > 20 * 1024 * 1024)) {
      showToast(t('Attach PDF, DOCX, TXT or CSV files up to 20 MB each.', 'Ø£Ø±ÙÙ‚ Ù…Ù„ÙØ§Øª PDF Ø£Ùˆ DOCX Ø£Ùˆ TXT Ø£Ùˆ CSV Ø¨Ø­Ø¬Ù… ÙŠØµÙ„ Ø¥Ù„Ù‰ Ù¢Ù  Ù…ÙŠØ¬Ø§Ø¨Ø§ÙŠØª Ù„ÙƒÙ„ Ù…Ù„Ù.'));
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
      if (userError || !userData.user) throw new Error(t('Your session expired. Please sign in again.', 'Ø§Ù†ØªÙ‡Øª Ø¬Ù„Ø³ØªÙƒ. ÙŠØ±Ø¬Ù‰ ØªØ³Ø¬ÙŠÙ„ Ø§Ù„Ø¯Ø®ÙˆÙ„ Ù…Ø¬Ø¯Ø¯Ù‹Ø§.'));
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
      showToast(error.message || t('File upload failed.', 'ÙØ´Ù„ Ø±ÙØ¹ Ø§Ù„Ù…Ù„Ù.'));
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
      showToast(t('Voice input is not supported by this browser. Try Chrome or Edge.', 'Ø§Ù„Ø¥Ø¯Ø®Ø§Ù„ Ø§Ù„ØµÙˆØªÙŠ ØºÙŠØ± Ù…Ø¯Ø¹ÙˆÙ… ÙÙŠ Ù‡Ø°Ø§ Ø§Ù„Ù…ØªØµÙØ­. Ø¬Ø±Ù‘Ø¨ Chrome Ø£Ùˆ Edge.'));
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
    showToast(t('Started a new conversation', 'Ø¨Ø¯Ø£Øª Ù…Ø­Ø§Ø¯Ø«Ø© Ø¬Ø¯ÙŠØ¯Ø©'));
  };

  return (
    <section className="page-enter space-y-5">
      <div className="cohort-card bg-white rounded-3xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold tracking-widest uppercase text-[#B81104]">
            {t('GROUNDED AI ACADEMIC ASSISTANT', 'Ø§Ù„Ù…Ø³Ø§Ø¹Ø¯ Ø§Ù„Ø£ÙƒØ§Ø¯ÙŠÙ…ÙŠ Ø§Ù„Ø°ÙƒÙŠ Ø§Ù„Ù…ÙˆØ«Ù‚')}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1A1715] mt-1">{t('AI Assistant', 'AI Assistant')}</h1>
          <p className="text-sm text-[#6E645D] mt-1">
            {t(
              'Switch between General university answers or Specific Course, Materials, Assignments, Exams, and Campus Directory filters â€” every reply cites its source.',
              'Ø¨Ø¯Ù‘Ù„ Ø¨ÙŠÙ† Ø§Ù„Ø£Ø³Ø¦Ù„Ø© Ø§Ù„Ø¹Ø§Ù…Ø© Ø£Ùˆ Ø§Ù„ØªØµÙÙŠØ© Ø­Ø³Ø¨ Ù…Ù‚Ø±Ø± Ø£Ùˆ Ù…Ø§Ø¯Ø© Ø£Ùˆ ØªÙƒÙ„ÙŠÙ Ø£Ùˆ Ø§Ø®ØªØ¨Ø§Ø± Ø£Ùˆ Ø§Ù„Ø¯Ù„ÙŠÙ„ Ù…Ø¹ Ø¥Ø¸Ù‡Ø§Ø± Ø§Ù„Ù…ØµØ¯Ø± Ø§Ù„Ù…ÙˆØ«Ù‚ Ù„ÙƒÙ„ Ø¥Ø¬Ø§Ø¨Ø©.'
            )}
          </p>
        </div>

        <div className="self-start flex flex-wrap items-center gap-2">
          <select
            aria-label={t('Saved conversations', 'Ø§Ù„Ù…Ø­Ø§Ø¯Ø«Ø§Øª Ø§Ù„Ù…Ø­ÙÙˆØ¸Ø©')}
            value={conversationId ?? ''}
            onChange={(e) => openConversation(e.target.value)}
            disabled={busy}
            className="max-w-[220px] rounded-xl border border-[#E5DCCF] bg-white px-3 py-2 text-xs font-bold text-[#1A1715]"
          >
            <option value="">{t('New conversation', 'Ù…Ø­Ø§Ø¯Ø«Ø© Ø¬Ø¯ÙŠØ¯Ø©')}</option>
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
            <span>{t('New Chat', 'Ù…Ø­Ø§Ø¯Ø«Ø© Ø¬Ø¯ÙŠØ¯Ø©')}</span>
          </button>
          {conversationId ? (
            <button
              type="button"
              onClick={deleteConversation}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E5DCCF] text-xs font-bold text-[#6E645D] hover:text-[#B81104]"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Delete', 'Ø­Ø°Ù')}</span>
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
              <span>{t('Scope Filter:', 'Ù†Ø·Ø§Ù‚ Ø§Ù„Ø¨Ø­Ø«:')}</span>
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
                aria-label={t('Filter by course', 'ØªØµÙÙŠØ© Ø­Ø³Ø¨ Ø§Ù„Ù…Ù‚Ø±Ø±')}
                value={selectedCourse}
                onChange={(e) => handleCourseChange(e.target.value)}
                className="rounded-xl border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-bold text-[#1A1715]"
              >
                {data.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id} Â· {lang === 'ar' ? c.nameAr : c.name}
                  </option>
                ))}
              </select>

              {specificItems.length > 0 ? (
                <select
                  aria-label={t('Filter specific item', 'ØªØ­Ø¯ÙŠØ¯ Ø¹Ù†ØµØ± Ù…Ø¹ÙŠÙ†')}
                  value={selectedItemId}
                  onChange={(e) => setSelectedItemId(e.target.value)}
                  className="max-w-[240px] rounded-xl border border-[#E9DBA9] bg-[#FFFACD]/60 px-3 py-1.5 text-xs font-bold text-[#302521]"
                >
                  <option value="ALL">
                    {t(`All ${filterMode} in ${selectedCourse}`, `ÙƒÙ„ ${filterMode} ÙÙŠ ${selectedCourse}`)}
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
              <strong className="text-[#302521]">{t('Active Scope:', 'Ø§Ù„Ù†Ø·Ø§Ù‚ Ø§Ù„Ù†Ø´Ø·:')}</strong>{' '}
              {t(
                `${data.courses.length} active courses Â· ${data.assignments.length} assignments Â· ${data.quizzes.length} quizzes/exams Â· 7-course registration rules.`,
                `${data.courses.length} Ù…Ù‚Ø±Ø±Ø§Øª Ù†Ø´Ø·Ø© Â· ${data.assignments.length} ØªÙƒÙ„ÙŠÙØ§Øª Â· ${data.quizzes.length} Ø§Ø®ØªØ¨Ø§Ø±Ø§Øª Â· Ù„Ø§Ø¦Ø­Ø© Ø§Ù„Ù€ Ù§ Ù…Ù‚Ø±Ø±Ø§Øª.`
              )}
            </span>
          ) : filterMode === 'Directory' ? (
            <span className="inline-flex items-center gap-1.5 text-[#6E645D]">
              <MapPin className="w-3.5 h-3.5 text-[#B81104]" aria-hidden="true" />
              <span>
                <strong className="text-[#302521]">{t('Directory & Map Scope:', 'Ù†Ø·Ø§Ù‚ Ø§Ù„Ø¯Ù„ÙŠÙ„ ÙˆØ§Ù„Ø®Ø±ÙŠØ·Ø©:')}</strong>{' '}
                {t(
                  `${DIRECTORY_PEOPLE.length} indexed profiles across ${CAMPUS_LOCATIONS.length} campus complexes.`,
                  `${DIRECTORY_PEOPLE.length} Ù…Ù„ÙÙ‹Ø§ Ø¹Ø¨Ø± ${CAMPUS_LOCATIONS.length} Ù…Ø¨Ø§Ù†Ù Ø¬Ø§Ù…Ø¹ÙŠØ©.`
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
                  {courseObj?.id} Â· {lang === 'ar' ? courseObj?.nameAr : courseObj?.name}
                </span>
              </span>
              <span>
                {courseObj?.teacher} Â· TA {courseObj?.ta}
              </span>
              {focusedSpecificItem ? (
                <span className="rounded-full bg-[#FFFACD] border border-[#E9DBA9] px-2.5 py-0.5 text-[11px] font-bold text-[#960D03]">
                  {t('Pinned:', 'Ù…Ø­Ø¯Ø¯:')} {lang === 'ar' && focusedSpecificItem.titleAr ? focusedSpecificItem.titleAr : focusedSpecificItem.title}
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
                  'Ù‚ÙÙ„ Ø§Ù„Ø§Ù…ØªØ­Ø§Ù†Ø§Øª Ù…ÙØ¹Ù„: ØªÙ… Ø¥ÙŠÙ‚Ø§Ù Ø§Ù„Ù…Ø³Ø§Ø¹Ø¯ Ø§Ù„Ø°ÙƒÙŠ Ù„Ù„Ø·Ù„Ø§Ø¨ Ù…Ø¤Ù‚ØªØ§Ù‹ Ø¨Ù‚Ø±Ø§Ø± Ø§Ù„Ø¥Ø¯Ø§Ø±Ø© Ø£Ø«Ù†Ø§Ø¡ ÙØªØ±Ø© Ø§Ù„Ø§Ù…ØªØ­Ø§Ù†Ø§Øª.'
                )
              : t(
                  'Student AI Assistant is currently disabled in Institutional AI Governance.',
                  'ØªÙ… ØªØ¹Ø·ÙŠÙ„ Ù…Ø³Ø§Ø¹Ø¯ Ø§Ù„Ø·Ø§Ù„Ø¨ Ø§Ù„Ø°ÙƒÙŠ Ù…Ù† Ø¥Ø¹Ø¯Ø§Ø¯Ø§Øª Ø§Ù„Ø­ÙˆÙƒÙ…Ø© Ø§Ù„Ø¬Ø§Ù…Ø¹ÙŠØ©.'
                )}
          </span>
        </div>
      ) : !isAdmin && aiGov.disclosureText ? (
        <div className="rounded-2xl border border-[#E9DBA9] bg-[#FFFACD]/60 px-4 py-2.5 text-xs text-[#302521]">
          <strong className="text-[#960D03]">{t('Institutional AI Policy:', 'Ø³ÙŠØ§Ø³Ø© Ø§Ù„Ø°ÙƒØ§Ø¡ Ø§Ù„Ø§ØµØ·Ù†Ø§Ø¹ÙŠ:')}</strong>{' '}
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
                    <span>{msg.who === 'user' ? t('You', 'Ø£Ù†Øª') : 'Cohort AI'}</span>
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
                  <div className="mt-2 border-t border-[#EFE7DA]/80 pt-2" aria-label={t('Answer sources', 'Ù…ØµØ§Ø¯Ø± Ø§Ù„Ø¥Ø¬Ø§Ø¨Ø©')}>
                    <p className="mb-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#6E645D]">
                      <BookOpen className="h-3 w-3 text-[#B81104]" aria-hidden="true" />
                      {t('Sources', 'Ø§Ù„Ù…ØµØ§Ø¯Ø±')}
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
                        {t('Source:', 'Ø§Ù„Ù…ØµØ¯Ø±:')} {msg.source}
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
                        <span>{msg.actionLabel || t('Open source', 'ÙØªØ­ Ø§Ù„Ù…ØµØ¯Ø±')}</span>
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
              {t('Thinkingâ€¦', 'Ø¬Ø§Ø±Ù Ø§Ù„ØªÙÙƒÙŠØ±â€¦')}
            </p>
          ) : null}
        </div>

        {availableSkills.length > 0 ? (
          <div className="rounded-xl border border-[#E9DBA9] bg-[#FFFDF4] p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <strong className="text-xs font-extrabold text-[#302521]">{t('Built-in skills', 'Built-in skills')}</strong>
                <p className="mt-1 text-[11px] text-[#6E645D]">{t('Choose a capability, then chat naturally. You can also leave this unselected and ask normally.', 'Choose a capability, then chat naturally.')}</p>
              </div>
              {activeSkill ? <button type="button" onClick={() => setSelectedSkill(null)} className="text-[11px] font-semibold text-[#960D03]">{t('Clear skill', 'Clear skill')}</button> : null}
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {availableSkills.map((skill) => (
                <button key={skill.id} type="button" disabled={busy || studentAiLocked}
                  aria-pressed={selectedSkill === skill.id}
                  onClick={() => setSelectedSkill((current) => current === skill.id ? null : skill.id)}
                  className={`rounded-xl border p-3 text-start transition-colors disabled:opacity-50 ${selectedSkill === skill.id ? 'border-[#B81104] bg-[#FFF0ED]' : 'border-[#E5DCCF] bg-white hover:border-[#B81104]/50'}`}>
                  <span className="block text-xs font-bold text-[#302521]">{skill.name}</span>
                  <span className="mt-1 block text-[11px] font-normal text-[#6E645D]">{skill.description}</span>
                </button>
              ))}
            </div>
            {activeSkill ? <p className="text-[11px] font-semibold text-[#960D03]">{t('Active capability:', 'Active capability:')} {activeSkill.name}</p> : null}
          </div>
        ) : null}

        {isStaff ? <TeachingPreparationWorkspace /> : null}

        {!isStaff ? (
          <div className="rounded-xl border border-[#E9DBA9] bg-[#FFFDF4] p-3 space-y-3">
            <strong className="text-xs font-extrabold text-[#302521]">{t('AI Skills', 'AI Skills')}</strong>
            <div className="grid gap-2 sm:grid-cols-3">
              <button type="button" disabled={busy || studentAiLocked} onClick={() => submitPrompt(`Use my available published course materials for ${courseObj?.name || selectedCourse || 'my current courses'} to create concise, structured study notes. Do not ask me to paste content. Organize key concepts, definitions and examples, and cite the source materials.`, true)} className="rounded-xl border border-[#E5DCCF] bg-white p-3 text-start text-xs font-semibold hover:border-[#B81104]/50 disabled:opacity-50">{t('Study Notes', 'Study Notes')}<span className="mt-1 block text-[11px] font-normal text-[#6E645D]">{t('Build notes from your course materials', 'Build notes from your course materials')}</span></button>
              <button type="button" disabled={busy || studentAiLocked} onClick={() => submitPrompt(`Use my available published course materials for ${courseObj?.name || selectedCourse || 'my current courses'} to create useful active-recall flashcards with questions and answers. Do not ask me to paste content. Cite the source materials.`, true)} className="rounded-xl border border-[#E5DCCF] bg-white p-3 text-start text-xs font-semibold hover:border-[#B81104]/50 disabled:opacity-50">{t('Flashcards', 'Flashcards')}<span className="mt-1 block text-[11px] font-normal text-[#6E645D]">{t('Generate recall cards from your courses', 'Generate recall cards from your courses')}</span></button>
              <button type="button" disabled={busy || studentAiLocked} onClick={() => submitPrompt(`Use my available published course materials for ${courseObj?.name || selectedCourse || 'my current courses'} to create a practice quiz with varied questions, then provide the answer key and explanations after the questions. Do not ask me to paste content. This is practice, not an official exam. Cite the source materials.`, true)} className="rounded-xl border border-[#E5DCCF] bg-white p-3 text-start text-xs font-semibold hover:border-[#B81104]/50 disabled:opacity-50">{t('Practice Quiz', 'Practice Quiz')}<span className="mt-1 block text-[11px] font-normal text-[#6E645D]">{t('Practice using your published course content', 'Practice using your published course content')}</span></button>
            </div>
          </div>
        ) : null}
        {attachments.length > 0 ? <div className="flex flex-wrap gap-2" aria-label={t('Attached files', 'Ø§Ù„Ù…Ù„ÙØ§Øª Ø§Ù„Ù…Ø±ÙÙ‚Ø©')}>
          {attachments.map((file) => <span key={file.id} className="inline-flex items-center gap-2 rounded-lg border border-[#E5DCCF] bg-white px-2.5 py-1.5 text-xs"><Paperclip className="h-3 w-3" aria-hidden="true" />{file.name}<button type="button" onClick={() => setAttachments((items) => items.filter((item) => item.id !== file.id))} aria-label={t('Remove attachment', 'Ø¥Ø²Ø§Ù„Ø© Ø§Ù„Ù…Ø±ÙÙ‚')} className="font-bold text-[#B81104]">Ã—</button></span>)}
        </div> : null}

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitPrompt(input);
          }}
          className="flex items-center gap-2"
        >
          <input ref={fileInputRef} type="file" multiple accept=".pdf,.docx,.txt,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/csv" onChange={handleFilesSelected} className="hidden" aria-label={t('Attach files', 'Ø¥Ø±ÙØ§Ù‚ Ù…Ù„ÙØ§Øª')} />
          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy || uploading || attachments.length >= 5} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E5DCCF] bg-white text-[#6E645D] disabled:opacity-50" aria-label={t('Attach files', 'Ø¥Ø±ÙØ§Ù‚ Ù…Ù„ÙØ§Øª')}><Paperclip className="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" onClick={toggleVoiceInput} disabled={busy || uploading} className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${listening ? 'border-[#B81104] bg-[#FFF0ED] text-[#B81104]' : 'border-[#E5DCCF] bg-white text-[#6E645D]'}`} aria-label={listening ? t('Stop voice input', 'Ø¥ÙŠÙ‚Ø§Ù Ø§Ù„Ø¥Ø¯Ø®Ø§Ù„ Ø§Ù„ØµÙˆØªÙŠ') : t('Start voice input', 'Ø¨Ø¯Ø¡ Ø§Ù„Ø¥Ø¯Ø®Ø§Ù„ Ø§Ù„ØµÙˆØªÙŠ')}><Mic className="h-4 w-4" aria-hidden="true" /></button>
          <input
            type="text"
            disabled={studentAiLocked}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={12000}
            dir="auto"
            aria-label={t('Ask Cohort AI Assistant', 'Ø§Ø³Ø£Ù„ Ù…Ø³Ø§Ø¹Ø¯ ÙƒÙˆÙ‡ÙˆØ±Øª Ø§Ù„Ø°ÙƒÙŠ')}
            placeholder={
              studentAiLocked
                ? t('Assistant paused during Exam-Window AI Lock', 'Ø§Ù„Ù…Ø³Ø§Ø¹Ø¯ Ù…ØªÙˆÙ‚Ù Ø£Ø«Ù†Ø§Ø¡ Ù‚ÙÙ„ Ø§Ù„Ø§Ù…ØªØ­Ø§Ù†Ø§Øª')
                : t(`Ask a ${filterMode.toLowerCase()} academic question...`, 'Ø§ÙƒØªØ¨ Ø³Ø¤Ø§Ù„Ùƒ Ø§Ù„Ø£ÙƒØ§Ø¯ÙŠÙ…ÙŠ Ù‡Ù†Ø§...')
            }
            className="flex-1 rounded-2xl border border-[#E5DCCF] bg-white px-4 py-2.5 text-sm text-[#1A1715] disabled:bg-[#F3EFE6]"
          />
          <button
            type="submit"
            disabled={busy || uploading || studentAiLocked || (!input.trim() && attachments.length === 0)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#B81104] text-[#FFFACD] text-sm font-bold hover:bg-[#960D03] transition-colors disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>{uploading ? t('Uploadingâ€¦', 'Ø¬Ø§Ø±Ù Ø§Ù„Ø±ÙØ¹â€¦') : t('Ask', 'Ø¥Ø±Ø³Ø§Ù„')}</span>
          </button>
        </form>
      </div>
    </section>
  );
}

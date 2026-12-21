import React from 'react';
import {
  Home,
  BookOpen,
  CalendarDays,
  Sparkles,
  MessageSquare,
  ClipboardEdit,
  Users,
  ClipboardCheck,
  ShieldCheck,
  CalendarHeart,
  Search,
  ClipboardList,
  BriefcaseBusiness,
} from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

export function FloatingDock() {
  const { role, page, navigate, t } = useCohort();

  const studentItems = [
    { id: 'attendance', label: t('Attendance', 'Attendance'), Icon: ClipboardCheck },
    { id: 'dashboard', label: t('Home', 'Ø§Ù„Ø±Ø¦ÙŠØ³ÙŠØ©'), Icon: Home },
    { id: 'courses', label: t('Courses', 'Ø§Ù„Ù…Ù‚Ø±Ø±Ø§Øª'), Icon: BookOpen },
    { id: 'schedule', label: t('Schedule', 'Ø§Ù„Ø¬Ø¯ÙˆÙ„'), Icon: CalendarDays },
    { id: 'events', label: t('Events', 'Ø§Ù„ÙØ¹Ø§Ù„ÙŠØ§Øª'), Icon: CalendarHeart },
    { id: 'careers', label: t('Careers', 'Careers'), Icon: BriefcaseBusiness },
    { id: 'surveys', label: t('Surveys', 'Surveys'), Icon: ClipboardList },
    { id: 'lost-found', label: t('Lost & Found', 'Ø§Ù„Ù…ÙÙ‚ÙˆØ¯Ø§Øª'), Icon: Search },
    { id: 'assistant', label: t('AI Assistant', 'Ø§Ù„Ù…Ø³Ø§Ø¹Ø¯ Ø§Ù„Ø°ÙƒÙŠ'), Icon: Sparkles },
    { id: 'messages', label: t('Chats', 'Ø§Ù„Ù…Ø­Ø§Ø¯Ø«Ø§Øª'), Icon: MessageSquare },
  ];

  const staffItems = [
    { id: 'dashboard', label: t('Home', 'Ø§Ù„Ø±Ø¦ÙŠØ³ÙŠØ©'), Icon: Home },
    { id: 'courses', label: t('Courses', 'Ø§Ù„Ù…Ù‚Ø±Ø±Ø§Øª'), Icon: BookOpen },
    { id: 'schedule', label: t('Schedule', 'Ø§Ù„Ø¬Ø¯ÙˆÙ„'), Icon: CalendarDays },
    { id: 'events', label: t('Events', 'Ø§Ù„ÙØ¹Ø§Ù„ÙŠØ§Øª'), Icon: CalendarHeart },
    { id: 'careers', label: t('Careers', 'Careers'), Icon: BriefcaseBusiness },
    { id: 'surveys', label: t('Surveys', 'Surveys'), Icon: ClipboardList },
    { id: 'lost-found', label: t('Lost & Found', 'Ø§Ù„Ù…ÙÙ‚ÙˆØ¯Ø§Øª'), Icon: Search },
    { id: 'staff-attendance', label: t('Attendance & QR', 'Attendance & QR'), Icon: ClipboardCheck },
    { id: 'grading', label: t('Grading & Builder', 'Ø§Ù„ØªÙ‚ÙŠÙŠÙ… ÙˆØ§Ù„Ø¨Ù†Ø§Ø¡'), Icon: ClipboardEdit },
    { id: 'assistant', label: t('AI Assistant', 'Ø§Ù„Ù…Ø³Ø§Ø¹Ø¯ Ø§Ù„Ø°ÙƒÙŠ'), Icon: Sparkles },
    { id: 'messages', label: t('Chats', 'Ø§Ù„Ù…Ø­Ø§Ø¯Ø«Ø§Øª'), Icon: MessageSquare },
  ];

  const adminItems = [
    { id: 'dashboard', label: t('Home', 'Ø§Ù„Ø±Ø¦ÙŠØ³ÙŠØ©'), Icon: Home },
    { id: 'surveys', label: t('Surveys', 'Surveys'), Icon: ClipboardList },
    { id: 'lost-found', label: t('Lost & Found', 'Ø§Ù„Ù…ÙÙ‚ÙˆØ¯Ø§Øª'), Icon: Search },
    { id: 'careers', label: t('Careers', 'Careers'), Icon: BriefcaseBusiness },
    { id: 'admin-directory', label: t('Directory', 'Ø§Ù„Ø¯Ù„ÙŠÙ„'), Icon: Users },
    { id: 'registration', label: t('Enrolments', 'Ø§Ù„ØªØ³Ø¬ÙŠÙ„'), Icon: ClipboardCheck },
    { id: 'schedule', label: t('Timetable', 'Ø§Ù„Ø¬Ø¯ÙˆÙ„ Ø§Ù„Ø¹Ø§Ù…'), Icon: CalendarDays },
    { id: 'admin-governance', label: t('Governance', 'Ø§Ù„Ø­ÙˆÙƒÙ…Ø©'), Icon: ShieldCheck },
    { id: 'messages', label: t('Chats', 'Ø§Ù„Ù…Ø­Ø§Ø¯Ø«Ø§Øª'), Icon: MessageSquare },
  ];

  const items =
    role === 'Administrator'
      ? adminItems
      : role === 'Academic Staff'
        ? staffItems
        : studentItems;

  return (
    <nav
      aria-label={t('Floating navigation dock', 'Ø´Ø±ÙŠØ· Ø§Ù„ØªÙ†Ù‚Ù„ Ø§Ù„Ø¹Ø§Ø¦Ù…')}
      className="fixed bottom-4 left-1/2 z-40 flex w-[calc(100%-24px)] max-w-2xl -translate-x-1/2 items-center justify-between gap-1 rounded-[24px] border border-[#E5DCCB] bg-white/95 p-2 shadow-[0_12px_40px_rgba(64,37,12,0.16)] backdrop-blur-xl sm:bottom-5 sm:w-auto sm:gap-1.5 sm:px-3"
    >
      {items.map((item) => {
        const Icon = item.Icon;
        const isCurrent = page === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => navigate(item.id)}
            aria-current={isCurrent ? 'page' : undefined}
            className={`flex min-h-[56px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1.5 py-2 text-[11px] font-semibold transition sm:min-w-[80px] sm:flex-initial sm:px-3 ${
              isCurrent
                ? 'bg-[#FFFACD] text-[#B81104] shadow-[inset_0_0_0_1px_rgba(233,219,169,0.8)]'
                : 'text-[#6E645D] hover:bg-[#FFF9E4] hover:text-[#B81104]'
            }`}
          >
            <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="truncate max-w-full leading-tight">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

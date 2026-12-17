import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_SEED } from '../data/seedData';

const STORAGE_KEY = 'cohort-lms-v7';
const VALID_ROLES = ['Student', 'Academic Staff', 'Administrator'];

const STAFF_ONLY_THREADS = [
  'direct-p-alex',
  'direct-p-omar',
  'direct-p-sara',
  'direct-p-nour',
  'direct-p-kareem',
  'direct-p-leila',
];

const ARRAY_COLLECTIONS = [
  'courses',
  'schedule',
  'studentCalendarEvents',
  'assignments',
  'quizzes',
  'appointments',
  'announcements',
  'gradeReviews',
  'petitions',
  'registrations',
  'notifications',
  'assistantHistory',
  'materials',
  'directoryUsers',
  'departments',
  'regulations',
  'supportTickets',
  'auditLog',
  'customOfferings',
];

const CohortContext = createContext(null);

function loadInitialData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(INITIAL_SEED);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return structuredClone(INITIAL_SEED);
    }
    const seed = structuredClone(INITIAL_SEED);
    const validRole = VALID_ROLES.includes(parsed.role) ? parsed.role : 'Student';

    const safeArrays = {};
    for (const key of ARRAY_COLLECTIONS) {
      safeArrays[key] = Array.isArray(parsed[key]) ? parsed[key] : seed[key];
    }

    return {
      ...seed,
      ...safeArrays,
      role: validRole,
      language: parsed.language === 'ar' ? 'ar' : 'en',
      profiles: {
        Student: { ...seed.profiles.Student, ...(parsed.profiles?.Student || {}) },
        'Academic Staff': {
          ...seed.profiles['Academic Staff'],
          ...(parsed.profiles?.['Academic Staff'] || {}),
        },
        Administrator: {
          ...seed.profiles.Administrator,
          ...(parsed.profiles?.Administrator || {}),
        },
      },
      prefs: {
        Student: { ...seed.prefs.Student, ...(parsed.prefs?.Student || {}) },
        'Academic Staff': {
          ...seed.prefs['Academic Staff'],
          ...(parsed.prefs?.['Academic Staff'] || {}),
        },
        Administrator: {
          ...seed.prefs.Administrator,
          ...(parsed.prefs?.Administrator || {}),
        },
      },
      academicCalendar: {
        ...seed.academicCalendar,
        ...(parsed.academicCalendar && typeof parsed.academicCalendar === 'object'
          ? parsed.academicCalendar
          : {}),
        milestones: Array.isArray(parsed.academicCalendar?.milestones)
          ? parsed.academicCalendar.milestones
          : seed.academicCalendar.milestones,
      },
      aiGovernance: {
        ...seed.aiGovernance,
        ...(parsed.aiGovernance && typeof parsed.aiGovernance === 'object' ? parsed.aiGovernance : {}),
      },
      chatThreads: {
        ...seed.chatThreads,
        ...(parsed.chatThreads && typeof parsed.chatThreads === 'object' && !Array.isArray(parsed.chatThreads)
          ? parsed.chatThreads
          : {}),
      },
    };
  } catch {
    return structuredClone(INITIAL_SEED);
  }
}

export function CohortProvider({ children }) {
  const [data, setData] = useState(loadInitialData);
  const [page, setPage] = useState('dashboard');
  const [selectedCourseId, setSelectedCourseId] = useState('CS201');
  const [courseTab, setCourseTab] = useState('Overview');
  const [selectedBuildingId, setSelectedBuildingId] = useState('Engineering');
  const [activeChatThread, setActiveChatThread] = useState(() => {
    if (data.role === 'Administrator') return 'direct-p-leila';
    if (data.role === 'Academic Staff') return 'direct-p-alex';
    return 'advisor-leila';
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const toastTimerRef = useRef(null);

  const role = VALID_ROLES.includes(data.role) ? data.role : 'Student';
  const lang = data.language === 'ar' ? 'ar' : 'en';
  const profile = data.profiles[role] || data.profiles.Student;
  const prefs = data.prefs[role] || data.prefs.Student;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage quota warnings in demo
    }
  }, [data]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    const reduced = Boolean(prefs?.reduceMotion);
    document.documentElement.classList.toggle('reduce-motion', reduced);
    document.body.classList.toggle('reduce-motion', reduced);
  }, [prefs?.reduceMotion]);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(''), 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Global keyboard shortcut: / or Ctrl+K / Cmd+K opens Global Search
  useEffect(() => {
    const onKeyDown = (e) => {
      if (!e.key) return;
      const activeEl = document.activeElement;
      const tag = activeEl?.tagName;
      const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || Boolean(activeEl?.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === '/' && !inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const t = useCallback((en, ar) => (lang === 'ar' && ar ? ar : en), [lang]);

  const navigate = useCallback(
    (nextPage, options = {}) => {
      setPage(nextPage);
      if (options.courseId) setSelectedCourseId(options.courseId);
      if (options.courseTab) setCourseTab(options.courseTab);
      if (options.buildingId) setSelectedBuildingId(options.buildingId);
      if (options.chatThread) setActiveChatThread(options.chatThread);
      setSearchOpen(false);
      window.scrollTo({ top: 0, behavior: prefs?.reduceMotion ? 'auto' : 'smooth' });
    },
    [prefs?.reduceMotion]
  );

  const setRole = useCallback(
    (nextRole) => {
      const normalized = VALID_ROLES.includes(nextRole) ? nextRole : 'Student';
      setData((prev) => ({ ...prev, role: normalized }));
      setActiveChatThread((prevThread) => {
        if (normalized === 'Administrator') {
          if (prevThread === 'direct-p-elena' || prevThread === 'advisor-leila') {
            return 'direct-p-leila';
          }
          return prevThread;
        }
        if (
          normalized === 'Academic Staff' &&
          (prevThread === 'advisor-leila' || prevThread === 'direct-p-michael')
        ) {
          return 'direct-p-alex';
        }
        if (normalized === 'Student' && STAFF_ONLY_THREADS.includes(prevThread)) {
          return 'advisor-leila';
        }
        return prevThread;
      });
      setPage('dashboard');
      if (normalized === 'Administrator') {
        showToast(
          lang === 'ar' ? 'تم التبديل إلى مساحة الإدارة الجامعية' : 'Switched to Administrator workspace'
        );
      } else if (normalized === 'Academic Staff') {
        showToast(
          lang === 'ar' ? 'تم التبديل إلى مساحة هيئة التدريس' : 'Switched to Academic Staff workspace'
        );
      } else {
        showToast(lang === 'ar' ? 'تم التبديل إلى مساحة الطالب' : 'Switched to Student workspace');
      }
    },
    [lang, showToast]
  );

  const toggleLanguage = useCallback(() => {
    setData((prev) => ({
      ...prev,
      language: prev.language === 'ar' ? 'en' : 'ar',
    }));
  }, []);

  const updateProfile = useCallback(
    (updates) => {
      setData((prev) => {
        const activeRole = VALID_ROLES.includes(prev.role) ? prev.role : 'Student';
        return {
          ...prev,
          profiles: {
            ...prev.profiles,
            [activeRole]: {
              ...prev.profiles[activeRole],
              ...updates,
            },
          },
        };
      });
      showToast(t('Profile details saved locally.', 'تم حفظ بيانات الملف الشخصي محليًا.'));
    },
    [showToast, t]
  );

  const updatePrefs = useCallback(
    (updates) => {
      setData((prev) => {
        const activeRole = VALID_ROLES.includes(prev.role) ? prev.role : 'Student';
        return {
          ...prev,
          prefs: {
            ...prev.prefs,
            [activeRole]: {
              ...prev.prefs[activeRole],
              ...updates,
            },
          },
        };
      });
      showToast(t('Notification & display preferences saved.', 'تم حفظ تفضيلات الإشعارات والعرض.'));
    },
    [showToast, t]
  );

  const logAudit = useCallback((action, target, detail) => {
    setData((prev) => {
      const activeRole = VALID_ROLES.includes(prev.role) ? prev.role : 'Student';
      const actor = prev.profiles?.[activeRole]?.name || 'Dr. Elena Vance';
      const entry = {
        id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        at: new Date().toISOString().slice(0, 16).replace('T', ' '),
        actor,
        role: activeRole,
        action,
        target,
        detail,
      };
      return {
        ...prev,
        auditLog: [entry, ...(Array.isArray(prev.auditLog) ? prev.auditLog : [])].slice(0, 100),
      };
    });
  }, []);

  const addPetition = useCallback(
    (petition) => {
      setData((prev) => ({
        ...prev,
        petitions: [
          {
            id: `pet-${Date.now()}`,
            student: prev.profiles.Student.name,
            studentAr: prev.profiles.Student.nameAr,
            studentId: prev.profiles.Student.id,
            date: new Date().toISOString().slice(0, 10),
            status: 'Pending Advisor',
            ...petition,
          },
          ...prev.petitions,
        ],
      }));
      showToast(t('Academic petition submitted to advisor queue.', 'تم إرسال الالتماس الأكاديمي للمرشد.'));
    },
    [showToast, t]
  );

  const updatePetitionStatus = useCallback(
    (id, status, extra = {}) => {
      const statusArMap = {
        Approved: 'مقبول',
        Rejected: 'مرفوض',
        'Under Review': 'قيد المراجعة',
        'Pending Advisor': 'بانتظار المرشد',
        Escalated: 'مُصعّد',
        Resolved: 'تم الحل',
      };
      setData((prev) => {
        const activeRole = VALID_ROLES.includes(prev.role) ? prev.role : 'Student';
        const actor = prev.profiles?.[activeRole]?.name || 'Dr. Elena Vance';
        const nextPetitions = prev.petitions.map((p) =>
          p.id === id ? { ...p, status, ...extra } : p
        );
        const auditEntry = {
          id: `aud-${Date.now()}`,
          at: new Date().toISOString().slice(0, 16).replace('T', ' '),
          actor,
          role: activeRole,
          action: `Petition ${status}`,
          target: id,
          detail: extra.resolutionNote || `Updated petition ${id} status to ${status}.`,
        };
        return {
          ...prev,
          petitions: nextPetitions,
          auditLog: [auditEntry, ...(Array.isArray(prev.auditLog) ? prev.auditLog : [])].slice(0, 100),
        };
      });
      showToast(
        t(`Petition marked as ${status}.`, `تم تحديث حالة الالتماس إلى ${statusArMap[status] || status}.`)
      );
    },
    [showToast, t]
  );

  const roleNotifications = useMemo(
    () =>
      data.notifications.filter(
        (n) => !n.forRole || n.forRole === 'All' || n.forRole === role
      ),
    [data.notifications, role]
  );

  const unreadCount = useMemo(
    () =>
      roleNotifications.filter(
        (n) => !n.read && (!n.prefKey || prefs?.[n.prefKey] !== false)
      ).length,
    [prefs, roleNotifications]
  );

  const markAllNotificationsRead = useCallback(() => {
    setData((prev) => {
      const activeRole = VALID_ROLES.includes(prev.role) ? prev.role : 'Student';
      return {
        ...prev,
        notifications: prev.notifications.map((n) =>
          !n.forRole || n.forRole === 'All' || n.forRole === activeRole ? { ...n, read: true } : n
        ),
      };
    });
    showToast(t('All notifications marked as read.', 'تم تحديد جميع الإشعارات كمقروءة.'));
  }, [showToast, t]);

  const markNotificationRead = useCallback((id) => {
    setData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  }, []);

  const exportWorkspaceData = useCallback(() => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cohort-lms-${role.toLowerCase().replace(/\s+/g, '-')}-export.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t('Workspace data exported as JSON.', 'تم تصدير بيانات مساحة العمل بصيغة JSON.'));
  }, [data, role, showToast, t]);

  const value = useMemo(
    () => ({
      data,
      setData,
      role,
      isAdmin: role === 'Administrator',
      isStaff: role === 'Academic Staff',
      setRole,
      lang,
      toggleLanguage,
      t,
      profile,
      prefs,
      updateProfile,
      updatePrefs,
      page,
      navigate,
      selectedCourseId,
      setSelectedCourseId,
      courseTab,
      setCourseTab,
      selectedBuildingId,
      setSelectedBuildingId,
      activeChatThread,
      setActiveChatThread,
      searchOpen,
      setSearchOpen,
      searchQuery,
      setSearchQuery,
      toastMessage,
      showToast,
      logAudit,
      addPetition,
      updatePetitionStatus,
      unreadCount,
      markAllNotificationsRead,
      markNotificationRead,
      exportWorkspaceData,
    }),
    [
      data,
      role,
      setRole,
      lang,
      toggleLanguage,
      t,
      profile,
      prefs,
      updateProfile,
      updatePrefs,
      page,
      navigate,
      selectedCourseId,
      courseTab,
      selectedBuildingId,
      activeChatThread,
      searchOpen,
      searchQuery,
      toastMessage,
      showToast,
      logAudit,
      addPetition,
      updatePetitionStatus,
      unreadCount,
      markAllNotificationsRead,
      markNotificationRead,
      exportWorkspaceData,
    ]
  );

  return <CohortContext.Provider value={value}>{children}</CohortContext.Provider>;
}

export function useCohort() {
  const ctx = useContext(CohortContext);
  if (!ctx) throw new Error('useCohort must be used within CohortProvider');
  return ctx;
}

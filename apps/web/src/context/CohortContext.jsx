import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_SEED } from '../data/seedData';
import { useAccount } from '../auth/AuthGate';
import { toProfile, toScheduleItems, toStaffCourses, toStudentCourses, workspaceRole } from '../lib/liveData';

const STORAGE_KEY = 'cohort-lms-v7';
const VALID_ROLES = ['Student', 'Academic Staff', 'Administrator'];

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

// Fields a local profile edit may not change: they come from the signed-in account.
const ACCOUNT_FIELDS = ['name', 'nameAr', 'email', 'university'];

/**
 * The signed-in person's courses and timetable, loaded fresh from the API on every visit and never
 * saved in the browser. Students get their enrolments, grades and assigned meetings; academic staff
 * the sections they teach and their meetings.
 */
function useLiveData(api, me, role) {
  const [live, setLive] = useState({ status: 'loading', courses: [], schedule: [], error: null });
  const load = useCallback(async () => {
    if (role === 'Administrator') {
      setLive({ status: 'ready', courses: [], schedule: [], error: null });
      return;
    }
    setLive((prev) => ({ ...prev, status: 'loading', error: null }));
    try {
      if (role === 'Academic Staff') {
        const [teaching, schedule] = await Promise.all([api.teaching(), api.schedule()]);
        setLive({
          status: 'ready',
          courses: toStaffCourses(teaching.sections, me.displayName),
          schedule: toScheduleItems(schedule.meetings),
          error: null,
        });
      } else {
        // The overview and GPA add to the dashboard; if either fails, the courses still show.
        const [enrollments, grades, schedule, overview, gpa] = await Promise.all([
          api.enrollments(),
          api.grades(),
          api.schedule(),
          api.overview().catch(() => null),
          api.gpa().catch(() => null),
        ]);
        setLive({
          status: 'ready',
          courses: toStudentCourses(enrollments.enrollments, grades.grades, schedule.meetings),
          schedule: toScheduleItems(schedule.meetings),
          grades: grades.grades,
          overview,
          gpaRecords: gpa?.records ?? [],
          error: null,
        });
      }
    } catch (error) {
      setLive((prev) => ({ ...prev, status: 'error', error }));
    }
  }, [api, me.displayName, role]);
  useEffect(() => {
    load();
  }, [load]);
  return { ...live, reload: load };
}

export function CohortProvider({ children }) {
  const { me, api, signOut } = useAccount();
  const role = workspaceRole(me);
  const [data, setData] = useState(loadInitialData);
  const [liveNotifications, setLiveNotifications] = useState([]);
  const live = useLiveData(api, me, role);

  useEffect(() => {
    let active = true;
    api.notificationPreferences().then(({ preferences }) => {
      if (!active) return;
      setData((previous) => ({
        ...previous,
        prefs: { ...previous.prefs, [role]: { ...(previous.prefs[role] || {}), ...preferences } },
      }));
    }).catch(() => {});
    return () => { active = false; };
  }, [api, me.id, role]);

  useEffect(() => {
    let active = true;
    const loadNotifications = () => api.communicationNotifications().then((rows) => {
      if (!active) return;
      setLiveNotifications(rows.map((row) => ({
        id: `db:${row.id}`,
        category: ['group_message', 'group_announcement'].includes(row.category) ? 'groups' : row.category,
        title: row.title,
        detail: row.body || '',
        time: new Date(row.created_at).toLocaleString(),
        read: Boolean(row.read_at),
        page: row.data?.channelId ? 'messages' : row.category === 'events' ? 'events' : row.category === 'surveys' ? 'surveys' : row.category === 'attendance' ? 'attendance' : 'dashboard',
        chatThread: row.data?.channelId || undefined,
        data: row.data,
        forRole: 'All',
        severity: row.severity,
      })));
    }).catch(() => {});
    loadNotifications();
    const refresh = window.setInterval(loadNotifications, 30000);
    return () => { active = false; window.clearInterval(refresh); };
  }, [api, me.id]);
  const [page, setPage] = useState('dashboard');
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [courseTab, setCourseTab] = useState('Overview');
  const [selectedBuildingId, setSelectedBuildingId] = useState('Engineering');
  const [activeChatThread, setActiveChatThread] = useState(() => {
    if (role === 'Administrator') return 'direct-p-leila';
    if (role === 'Academic Staff') return 'direct-p-alex';
    return 'advisor-leila';
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const toastTimerRef = useRef(null);

  const lang = data.language === 'ar' ? 'ar' : 'en';
  const profile = useMemo(() => {
    // Edits made on this device, kept per account so people sharing a browser don't see each other's.
    const edits = { ...(data.profileEdits?.[me.id] ?? {}) };
    ACCOUNT_FIELDS.forEach((field) => delete edits[field]);
    return { ...toProfile(me, role), ...edits };
  }, [data.profileEdits, me, role]);
  const prefs = data.prefs[role] || data.prefs.Student;

  // The pages read courses, the timetable and the profile from `data`; those come from the API
  // for students and academic staff, while Administrator governance/catalog oversight uses live seed state.
  const liveData = useMemo(
    () => ({
      ...data,
      role,
      notifications: [...liveNotifications, ...data.notifications],
      courses: role === 'Administrator' ? data.courses : live.courses,
      // Live meetings, plus any session added on this device from the timetable page.
      schedule:
        role === 'Administrator'
          ? data.schedule
          : [...live.schedule, ...data.schedule.filter((s) => s.local)],
      publishedGrades: live.grades ?? [],
      overview: live.overview ?? null,
      gpaRecords: live.gpaRecords ?? [],
      profiles: { ...data.profiles, [role]: profile },
    }),
    [data, liveNotifications, live.courses, live.gpaRecords, live.grades, live.overview, live.schedule, profile, role]
  );

  // Keep the selected course pointing at one the person actually has.
  useEffect(() => {
    if (liveData.courses.length > 0 && !liveData.courses.some((c) => c.id === selectedCourseId)) {
      setSelectedCourseId(liveData.courses[0].id);
    }
  }, [liveData.courses, selectedCourseId]);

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

  const toggleLanguage = useCallback(() => {
    setData((prev) => ({
      ...prev,
      language: prev.language === 'ar' ? 'en' : 'ar',
    }));
  }, []);

  const updateProfile = useCallback(
    (updates) => {
      setData((prev) => ({
        ...prev,
        profileEdits: {
          ...(prev.profileEdits ?? {}),
          [me.id]: { ...(prev.profileEdits?.[me.id] ?? {}), ...updates },
        },
      }));
      showToast(t('Profile details saved on this device.', 'تم حفظ بيانات الملف الشخصي على هذا الجهاز.'));
    },
    [me.id, showToast, t]
  );

  const updatePrefs = useCallback(
    (updates) => {
      api.updateNotificationPreferences(updates).then(({ preferences }) => {
        setData((prev) => ({
          ...prev,
          prefs: {
            ...prev.prefs,
            [role]: { ...prev.prefs[role], ...preferences },
          },
        }));
        showToast(t('Notification & display preferences saved to your account.', 'Notification and display preferences saved to your account.'));
      }).catch((error) => showToast(error?.message || t('Could not save notification preferences.', 'Could not save notification preferences.')));
    },
    [api, role, showToast, t]
  );

  const logAudit = useCallback(
    (action, target, detail) => {
      setData((prev) => {
        const actor = profile?.name || 'Dr. Elena Vance';
        const entry = {
          id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          at: new Date().toISOString().slice(0, 16).replace('T', ' '),
          actor,
          role,
          action,
          target,
          detail,
        };
        return {
          ...prev,
          auditLog: [entry, ...(Array.isArray(prev.auditLog) ? prev.auditLog : [])].slice(0, 100),
        };
      });
    },
    [profile?.name, role]
  );

  const addPetition = useCallback(
    (petition) => {
      setData((prev) => ({
        ...prev,
        petitions: [
          {
            id: `pet-${Date.now()}`,
            student: profile.name,
            studentAr: profile.nameAr,
            studentId: profile.id,
            date: new Date().toISOString().slice(0, 10),
            status: 'Pending Advisor',
            ...petition,
          },
          ...prev.petitions,
        ],
      }));
      showToast(t('Academic petition submitted to advisor queue.', 'تم إرسال الالتماس الأكاديمي للمرشد.'));
    },
    [profile, showToast, t]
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
        const actor = profile?.name || 'Dr. Elena Vance';
        const nextPetitions = prev.petitions.map((p) =>
          p.id === id ? { ...p, status, ...extra } : p
        );
        const auditEntry = {
          id: `aud-${Date.now()}`,
          at: new Date().toISOString().slice(0, 16).replace('T', ' '),
          actor,
          role,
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
    [profile?.name, role, showToast, t]
  );

  const roleNotifications = useMemo(
    () =>
      liveData.notifications.filter(
        (n) => !n.forRole || n.forRole === 'All' || n.forRole === role
      ),
    [liveData.notifications, role]
  );

  const unreadCount = useMemo(
    () =>
      roleNotifications.filter(
        (n) => !n.read && (!n.prefKey || prefs?.[n.prefKey] !== false)
      ).length,
    [prefs, roleNotifications]
  );

  const markAllNotificationsRead = useCallback(() => {
    api.markAllCommunicationNotificationsRead().then(() => {
      setLiveNotifications((previous) => previous.map((n) => ({ ...n, read: true })));
    }).catch((error) => showToast(error?.message || t('Could not sync notification read status.', 'Could not sync notification read status.')));
    setData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        !n.forRole || n.forRole === 'All' || n.forRole === role ? { ...n, read: true } : n
      ),
    }));
    showToast(t('All notifications marked as read.', 'تم تحديد جميع الإشعارات كمقروءة.'));
  }, [api, role, showToast, t]);

  const markNotificationRead = useCallback((id) => {
    if (typeof id === 'string' && id.startsWith('db:')) {
      const notificationId = id.slice(3);
      api.markCommunicationNotificationRead(notificationId).then(() => {
        setLiveNotifications((previous) => previous.map((n) => (n.id === id ? { ...n, read: true } : n)));
      }).catch((error) => showToast(error?.message || t('Could not sync notification read status.', 'Could not sync notification read status.')));
      return;
    }
    setData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  }, [api, showToast, t]);

  const exportWorkspaceData = useCallback(() => {
    // Only this account's data: edits other people made on this device stay out of the file.
    const { profileEdits: _otherAccounts, ...workspace } = liveData;
    const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cohort-lms-${role.toLowerCase().replace(/\s+/g, '-')}-export.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t('Workspace data exported as JSON.', 'تم تصدير بيانات مساحة العمل بصيغة JSON.'));
  }, [liveData, role, showToast, t]);

  const value = useMemo(
    () => ({
      data: liveData,
      setData,
      role,
      isAdmin: role === 'Administrator',
      isStaff: role === 'Academic Staff',
      account: me,
      api,
      signOut,
      live,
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
      liveData,
      role,
      me,
      api,
      signOut,
      live,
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

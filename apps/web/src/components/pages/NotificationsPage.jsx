import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BellOff, CheckCheck, ExternalLink, Moon, Settings, ShieldAlert } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

export function NotificationsPage() {
  const {
    role,
    lang,
    t,
    data,
    prefs,
    unreadCount,
    markAllNotificationsRead,
    markNotificationRead,
    navigate,
    api,
    showToast,
  } = useCohort();

  const [filter, setFilter] = useState('all');
  const [emergencyAlerts, setEmergencyAlerts] = useState([]);
  const [acknowledging, setAcknowledging] = useState('');
  const [desktopPermission, setDesktopPermission] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  const seenEmergencyIds = useRef(new Set());

  useEffect(() => {
    let active = true;
    const load = () => api.emergencyAlerts().then((rows) => {
      if (!active) return;
      const activeRows = rows.filter((alert) => !alert.cancelled_at && (!alert.expires_at || new Date(alert.expires_at).getTime() > Date.now()));
      if (seenEmergencyIds.current.size && desktopPermission === 'granted' && prefs?.pushAlerts !== false) {
        activeRows.filter((alert) => !seenEmergencyIds.current.has(alert.id)).forEach((alert) => {
          try { new Notification(alert.title, { body: alert.body, tag: `cohort-emergency-${alert.id}`, requireInteraction: true }); } catch { /* Browser notifications are an optional enhancement. */ }
        });
      }
      seenEmergencyIds.current = new Set(activeRows.map((alert) => alert.id));
      setEmergencyAlerts(rows);
    }).catch((error) => { if (active) showToast(error?.message || t('Emergency alerts could not be loaded.', 'Emergency alerts could not be loaded.')); });
    load();
    const timer = window.setInterval(load, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [api, desktopPermission, prefs?.pushAlerts, showToast, t]);

  async function enableDesktopAlerts() {
    if (typeof Notification === 'undefined') { setDesktopPermission('unsupported'); return; }
    const permission = await Notification.requestPermission();
    setDesktopPermission(permission);
    if (permission === 'granted') showToast(t('Desktop emergency alerts enabled while Cohort is open.', 'تم تفعيل تنبيهات الطوارئ على سطح المكتب أثناء فتح Cohort.'));
  }

  async function acknowledgeEmergency(id) {
    setAcknowledging(id);
    try {
      await api.acknowledgeEmergencyAlert(id);
      setEmergencyAlerts((items) => items.map((item) => item.id === id ? { ...item, acknowledged_at: new Date().toISOString() } : item));
      showToast(t('Emergency alert acknowledged.', 'Emergency alert acknowledged.'));
    } catch (error) { showToast(error?.message || t('Could not acknowledge this alert.', 'Could not acknowledge this alert.')); }
    finally { setAcknowledging(''); }
  }

  const roleNotifications = useMemo(
    () =>
      data.notifications.filter(
        (n) => !n.forRole || n.forRole === 'All' || n.forRole === role
      ),
    [data.notifications, role]
  );

  const activeNotifications = useMemo(
    () =>
      roleNotifications.filter(
        (n) => !n.prefKey || prefs?.[n.prefKey] !== false
      ),
    [prefs, roleNotifications]
  );

  const mutedNotifications = useMemo(
    () =>
      roleNotifications.filter(
        (n) => n.prefKey && prefs?.[n.prefKey] === false
      ),
    [prefs, roleNotifications]
  );

  const categoryPills = useMemo(() => {
    const base = [
      { id: 'groups', label: t('Group activity', 'نشاط المجموعات') },
      { id: 'all', label: t(`All (${activeNotifications.length})`, `الكل (${activeNotifications.length})`) },
      { id: 'unread', label: t(`Unread (${unreadCount})`, `غير مقروء (${unreadCount})`) },
    ];
    if (role === 'Administrator') {
      return [
        ...base,
        { id: 'petitions', label: t('Petitions', 'الالتماسات') },
        { id: 'registrations', label: t('Registrations', 'التسجيل') },
        { id: 'supportTickets', label: t('Support Tickets', 'تذاكر الدعم') },
        { id: 'announcements', label: t('Broadcasts', 'التعميمات') },
      ];
    }
    if (role === 'Academic Staff') {
      return [
        ...base,
        { id: 'submissions', label: t('Submissions', 'التسليمات') },
        { id: 'appeals', label: t('Appeals', 'الالتماسات') },
        { id: 'adviseePetitions', label: t('Petitions', 'طلبات الإرشاد') },
        { id: 'announcements', label: t('Announcements', 'الإعلانات') },
      ];
    }
    return [
      ...base,
      { id: 'assignments', label: t('Assignments', 'التكليفات') },
      { id: 'quizzes', label: t('Quizzes & Exams', 'الاختبارات') },
      { id: 'appointments', label: t('Appointments', 'المواعيد') },
      { id: 'announcements', label: t('Announcements', 'الإعلانات') },
    ];
  }, [activeNotifications.length, role, t, unreadCount]);

  const items = useMemo(() => {
    if (filter === 'all') return activeNotifications;
    if (filter === 'unread') return activeNotifications.filter((n) => !n.read);
    if (filter === 'groups') return activeNotifications.filter((n) => n.category === 'groups');
    if (filter === 'quizzes') {
      return activeNotifications.filter(
        (n) => ['quizzes', 'exams'].includes(n.category) || ['quizzes', 'exams'].includes(n.prefKey)
      );
    }
    return activeNotifications.filter((n) => n.category === filter || n.prefKey === filter);
  }, [activeNotifications, filter]);

  return (
    <section className="page-enter space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold tracking-widest uppercase text-[#B81104]">
            {t('ACTIVITY & ALERTS', 'التنبيهات والإشعارات')}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1A1715]">
            {t('Notifications Center', 'مركز الإشعارات')}
          </h1>
          <p className="text-sm text-[#6E645D] mt-1">
            {t(
              `You have ${unreadCount} unread alert(s) synced with your ${role} notification preferences.`,
              `لديك ${unreadCount} إشعار غير مقروء متزامن مع تفضيلات دور ${
                role === 'Administrator'
                  ? 'الإدارة الجامعية'
                  : role === 'Student'
                    ? 'الطالب'
                    : 'هيئة التدريس'
              }.`
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('settings')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E5DCCF] text-xs font-bold text-[#1A1715] hover:border-[#B81104]/40"
          >
            <Settings className="w-3.5 h-3.5 text-[#B81104]" aria-hidden="true" />
            <span>{t('Preferences', 'التفضيلات')}</span>
          </button>
          {desktopPermission === 'default' ? <button type="button" onClick={enableDesktopAlerts} className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DCCF] bg-white px-3.5 py-2 text-xs font-bold text-[#1A1715]">{t('Enable desktop alerts','تفعيل تنبيهات سطح المكتب')}</button> : null}
          <button
            type="button"
            onClick={markAllNotificationsRead}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#B81104] text-[#FFFACD] text-xs font-bold hover:bg-[#960D03]"
          >
            <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('Mark All Read', 'تحديد الكل كمقروء')}</span>
          </button>
        </div>
      </div>

      {/* Synced Preferences Rules Status Bar (#10) */}
      <div className="cohort-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-[#FCFBF6] border border-[#E8E3D9] px-2.5 py-1 font-semibold text-[#302521]">
            {t('Email Digest:', 'ملخص البريد:')}{' '}
            <strong className={prefs?.emailDigest ? 'text-[#16845B]' : 'text-[#6E645D]'}>
              {prefs?.emailDigest ? t('On', 'مفعّل') : t('Off', 'متوقف')}
            </strong>
          </span>
          <span className="rounded-lg bg-[#FCFBF6] border border-[#E8E3D9] px-2.5 py-1 font-semibold text-[#302521]">
            {t('Push Alerts:', 'التنبيهات الفورية:')}{' '}
            <strong className={prefs?.pushAlerts ? 'text-[#16845B]' : 'text-[#6E645D]'}>
              {prefs?.pushAlerts ? t('On', 'مفعّل') : t('Off', 'متوقف')}
            </strong>
          </span>
          {prefs?.quietStart ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#FFFACD] border border-[#E9DBA9] px-2.5 py-1 font-semibold text-[#302521] tabular-nums">
              <Moon className="h-3.5 w-3.5 text-[#B81104]" aria-hidden="true" />
              <span>
                {t('Quiet after', 'وضع الهدوء بعد')} {prefs.quietStart}
              </span>
            </span>
          ) : null}
        </div>

        {mutedNotifications.length > 0 ? (
          <button
            type="button"
            onClick={() => navigate('settings')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FBF2DC] border border-[#E9DBA9] px-3 py-1 font-bold text-[#960D03] hover:bg-[#FFFACD]"
          >
            <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {t(
                `${mutedNotifications.length} alert(s) muted by Preferences · Manage`,
                `${mutedNotifications.length} تنبيهات مكتومة من التفضيلات · إدارة`
              )}
            </span>
          </button>
        ) : null}
      </div>

      {/* Category Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {categoryPills.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors ${
              filter === tab.id
                ? 'bg-[#FFFACD] text-[#960D03] border-[#B81104]'
                : 'bg-white text-[#6E645D] border-[#E5DCCF] hover:border-[#B81104]/40'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {emergencyAlerts.filter((alert) => !alert.cancelled_at && (!alert.expires_at || new Date(alert.expires_at).getTime() > Date.now())).length > 0 ? (
        <section aria-labelledby="emergency-alerts-heading" className="rounded-2xl border-2 border-red-300 bg-red-50 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><ShieldAlert className="h-5 w-5 text-red-700"/><h2 id="emergency-alerts-heading" className="font-extrabold text-red-900">{t('Active emergency alerts', 'تنبيهات الطوارئ النشطة')}</h2></div>{desktopPermission === 'default' ? <button type="button" onClick={enableDesktopAlerts} className="rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-bold text-red-800">{t('Enable desktop alerts','تفعيل تنبيهات سطح المكتب')}</button> : desktopPermission === 'granted' ? <span className="text-xs font-semibold text-emerald-700">{t('Desktop alerts enabled','تم تفعيل تنبيهات سطح المكتب')}</span> : null}</div>
          <div className="mt-3 space-y-3">{emergencyAlerts.filter((alert) => !alert.cancelled_at && (!alert.expires_at || new Date(alert.expires_at).getTime() > Date.now())).map((alert) => (
            <article key={alert.id} className="rounded-xl border border-red-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-bold text-red-900">{alert.title}</p><span className="rounded-full bg-red-100 px-2 py-1 text-[11px] font-bold uppercase text-red-800">{alert.severity}</span></div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-[#302521]">{alert.body}</p>
              <p className="mt-2 text-xs text-[#6E645D]">{t('Issued', 'صدر في')}: {new Date(alert.issued_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en')}</p>
              <div className="mt-3">{alert.acknowledged_at ? <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCheck className="h-4 w-4"/>{t('Acknowledged', 'تم التأكيد')}</span> : <button type="button" onClick={() => acknowledgeEmergency(alert.id)} disabled={acknowledging === alert.id} className="min-h-10 rounded-xl bg-red-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{acknowledging === alert.id ? t('Saving…', 'جارٍ الحفظ…') : t('Acknowledge receipt', 'تأكيد الاستلام')}</button>}</div>
            </article>
          ))}</div>
        </section>
      ) : null}
      <div className="space-y-2.5">
        {items.length === 0 ? (
          <div className="cohort-card rounded-2xl p-8 text-center text-sm text-[#6E645D]">
            {t('No notifications in this filter.', 'لا توجد إشعارات ضمن هذا التصنيف.')}
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`cohort-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                !n.read ? 'border-[#B81104]/40 bg-[#FFFACD]/25' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    !n.read
                      ? 'bg-[#B81104] text-[#FFFACD]'
                      : 'bg-[#F4EFE6] text-[#6E645D]'
                  }`}
                >
                  <Bell className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#1A1715]">
                    {lang === 'ar' && n.titleAr ? n.titleAr : n.title}
                  </p>
                  {n.detail ? (
                    <p className="text-xs text-[#6E645D] mt-0.5">
                      {lang === 'ar' && n.detailAr ? n.detailAr : n.detail}
                    </p>
                  ) : null}
                  <div className="flex items-center gap-2 text-xs text-[#6E645D] mt-1">
                    <span className="px-2 py-0.5 rounded-full bg-[#F4EFE6] font-semibold">
                      {n.category === 'groups' ? t('Group activity', 'Group activity') : n.category}
                    </span>
                    <span>{n.time}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!n.read ? (
                  <button
                    type="button"
                    onClick={() => markNotificationRead(n.id)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-[#E5DCCF] text-xs font-bold text-[#6E645D] hover:text-[#1A1715]"
                  >
                    {t('Mark read', 'مقروء')}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    markNotificationRead(n.id);
                    navigate(n.page || 'dashboard', {
                      courseId: n.courseId,
                      courseTab: n.courseTab,
                      chatThread: n.chatThread,
                    });
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#B81104]/10 text-[#960D03] text-xs font-bold hover:bg-[#B81104]/20"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('Open', 'فتح')}</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarPlus,
  ClipboardCheck,
  FileCheck2,
  MapPin,
  MessageSquare,
  Paperclip,
  Pin,
  Search,
  Send,
  UserCheck,
  Users,
} from 'lucide-react';
import { useCohort } from '../../context/CohortContext';
import { DIRECTORY_PEOPLE } from '../../data/seedData';
import { StatusBadge } from '../common/StatusBadge';
import { seats } from '../../lib/format';

export function MessagesPage() {
  const {
    role,
    account,
    api,
    lang,
    t,
    data,
    setData,
    profile,
    activeChatThread,
    setActiveChatThread,
    navigate,
    showToast,
  } = useCohort();

  const isAdmin = role === 'Administrator';
  const isStaff = role === 'Academic Staff';
  const isAdminOrStaff = isAdmin || isStaff;
  const [channelCategory, setChannelCategory] = useState('All');
  const [channelSearch, setChannelSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [contextTag, setContextTag] = useState('');
  const chatScrollRef = useRef(null);
  const [communicationLoaded, setCommunicationLoaded] = useState(false);
  const [communicationError, setCommunicationError] = useState('');
  const [communicationChannels, setCommunicationChannels] = useState([]);
  const [communicationPeople, setCommunicationPeople] = useState([]);
  const [serverMessages, setServerMessages] = useState({});
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [searchingMessages, setSearchingMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyTarget, setReplyTarget] = useState(null);
  const [reactingMessage, setReactingMessage] = useState(null);
  const [reportingMessage, setReportingMessage] = useState(null);
  const [reportReason, setReportReason] = useState('Harassment');
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [canModerate, setCanModerate] = useState(false);
  const [moderationReports, setModerationReports] = useState([]);
  const [showModeration, setShowModeration] = useState(false);
  const [resolvingReport, setResolvingReport] = useState(null);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupMemberIds, setGroupMemberIds] = useState([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupMembers, setGroupMembers] = useState([]);
  const [groupEligiblePeople, setGroupEligiblePeople] = useState([]);
  const [groupMemberChoice, setGroupMemberChoice] = useState('');
  const [groupMembersLoading, setGroupMembersLoading] = useState(false);
  const [groupActionUser, setGroupActionUser] = useState(null);
  const [pinningMessage, setPinningMessage] = useState(null);
  const [groupNotificationDuration, setGroupNotificationDuration] = useState('8h');
  const [savingGroupNotifications, setSavingGroupNotifications] = useState(false);

  useEffect(() => {
    setChannelCategory('All');
    setContextTag('');
    setActiveChatThread((prev) => {
      if (role === 'Student') {
        if (prev === 'direct-p-leila' || prev === 'direct-p-alex') return 'advisor-leila';
      } else if (role === 'Academic Staff') {
        if (prev === 'advisor-leila') return 'direct-p-leila';
        if (prev === 'direct-p-michael') return 'direct-p-alex';
      } else if (role === 'Administrator') {
        if (prev === 'advisor-leila' || prev === 'direct-p-elena') return 'direct-p-leila';
      }
      return prev;
    });
  }, [role, setActiveChatThread]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.communicationChannels().then((rows) => ({ rows, error: null })).catch((error) => ({ rows: [], error })),
      api.communicationPeople().then((rows) => ({ rows, error: null })).catch((error) => ({ rows: [], error })),
      api.communicationGroupPeople().then((rows) => ({ rows, error: null })).catch((error) => ({ rows: [], error })),
    ]).then(([channelResult, peopleResult, groupPeopleResult]) => {
      if (!active) return;
      const channelRows = channelResult.rows;
      const peopleRows = peopleResult.rows;
      setCommunicationChannels(channelRows);
      setCommunicationPeople(peopleRows);
      setGroupEligiblePeople(groupPeopleResult.rows);
      setCommunicationError(channelResult.error?.message || peopleResult.error?.message || '');
      setCommunicationLoaded(true);
      if (channelRows.length) {
        setActiveChatThread((previous) => channelRows.some((channel) => channel.id === previous) ? previous : channelRows[0].id);
      } else if (peopleRows.length) {
        setActiveChatThread((previous) => peopleRows.some((person) => `person:${person.id}` === previous) ? previous : `person:${peopleRows[0].id}`);
      }
    });
    return () => { active = false; };
  }, [api, setActiveChatThread]);

  useEffect(() => {
    if (!communicationLoaded) return;
    let active = true;
    const loadReports = () => api.communicationReports().then((result) => {
      if (!active) return;
      setCanModerate(Boolean(result.canModerate));
      setModerationReports(result.reports || []);
    }).catch(() => {});
    loadReports();
    const refresh = window.setInterval(loadReports, 30000);
    return () => { active = false; window.clearInterval(refresh); };
  }, [api, communicationLoaded]);

  const submitMessageReport = async (messageId) => {
    setReportSubmitting(true);
    try {
      await api.reportCommunicationMessage(messageId, { reason: reportReason });
      setReportingMessage(null);
      showToast(t('Message reported. A channel moderator will review it.', 'Message reported. A channel moderator will review it.'));
    } catch (error) {
      showToast(error?.message || t('Could not report this message.', 'Could not report this message.'));
    } finally { setReportSubmitting(false); }
  };

  const handleReportResolution = async (reportId, status, hideMessage) => {
    setResolvingReport(reportId);
    try {
      await api.resolveCommunicationReport(reportId, { status, hideMessage });
      setModerationReports((previous) => previous.filter((report) => report.id !== reportId));
      if (hideMessage) {
        setServerMessages((previous) => Object.fromEntries(Object.entries(previous).map(([channelId, rows]) => [channelId, rows.filter((message) => !moderationReports.find((report) => report.id === reportId && report.message_id === message.id))])));
      }
      showToast(status === 'dismissed' ? t('Report dismissed.', 'Report dismissed.') : t('Report resolved.', 'Report resolved.'));
    } catch (error) { showToast(error?.message || t('Could not resolve this report.', 'Could not resolve this report.')); }
    finally { setResolvingReport(null); }
  };

  const createGroup = async (event) => {
    event.preventDefault();
    if (!groupName.trim()) return;
    setCreatingGroup(true);
    try {
      const created = await api.createCommunicationGroup({ name: groupName.trim(), memberIds: groupMemberIds });
      const refreshed = await api.communicationChannels();
      setCommunicationChannels(refreshed);
      setActiveChatThread(created.id);
      setGroupName(''); setGroupMemberIds([]); setShowCreateGroup(false);
      showToast(t('Group created.', 'Group created.'));
    } catch (error) { showToast(error?.message || t('Could not create the group.', 'Could not create the group.')); }
    finally { setCreatingGroup(false); }
  };

  const refreshGroupMembers = async (channelId) => {
    setGroupMembersLoading(true);
    try { setGroupMembers(await api.communicationGroupMembers(channelId)); }
    catch (error) { setGroupMembers([]); showToast(error?.message || t('Could not load group members.', 'Could not load group members.')); }
    finally { setGroupMembersLoading(false); }
  };

  const groupOwner = groupMembers.some((member) => member.user_id === account.id && member.role === 'owner');
  const groupModerator = groupMembers.some((member) => member.user_id === account.id && ['owner', 'moderator'].includes(member.role));
  const addGroupMember = async () => {
    if (!groupMemberChoice || !currentChannel) return;
    setGroupActionUser(groupMemberChoice);
    try {
      await api.addCommunicationGroupMember(currentChannel.id, groupMemberChoice);
      setGroupMemberChoice(''); await refreshGroupMembers(currentChannel.id);
      showToast(t('Member added.', 'Member added.'));
    } catch (error) { showToast(error?.message || t('Could not add this member.', 'Could not add this member.')); }
    finally { setGroupActionUser(null); }
  };

  const setGroupNotificationPreference = async () => {
    if (!currentChannel || currentChannel.kind !== 'group') return;
    const durations = { '1h': 60 * 60 * 1000, '8h': 8 * 60 * 60 * 1000, '1w': 7 * 24 * 60 * 60 * 1000 };
    const mutedUntil = groupNotificationDuration === 'unmute' ? null : new Date(Date.now() + durations[groupNotificationDuration]).toISOString();
    setSavingGroupNotifications(true);
    try {
      await api.setCommunicationGroupNotifications(currentChannel.id, mutedUntil);
      await refreshGroupMembers(currentChannel.id);
      showToast(mutedUntil ? t('Group notifications paused.', 'Group notifications paused.') : t('Group notifications restored.', 'Group notifications restored.'));
    } catch (error) {
      showToast(error?.message || t('Could not update notification preferences.', 'Could not update notification preferences.'));
    } finally { setSavingGroupNotifications(false); }
  };

  const setPinnedAnnouncement = async (messageId) => {
    if (!currentChannel || currentChannel.kind !== 'group' || !groupModerator) return;
    setPinningMessage(messageId || 'unpin');
    try {
      await api.setCommunicationGroupPinned(currentChannel.id, messageId);
      setCommunicationChannels(await api.communicationChannels());
      showToast(messageId ? t('Announcement pinned for this group.', 'Announcement pinned for this group.') : t('Pinned announcement removed.', 'Pinned announcement removed.'));
    } catch (error) {
      showToast(error?.message || t('Could not update the pinned announcement.', 'Could not update the pinned announcement.'));
    } finally { setPinningMessage(null); }
  };

  const updateGroupMember = async (userId, action) => {
    if (!currentChannel) return;
    setGroupActionUser(userId);
    try {
      if (action === 'remove') await api.removeCommunicationGroupMember(currentChannel.id, userId);
      else if (action === 'promote' || action === 'demote') await api.setCommunicationGroupRole(currentChannel.id, userId, action === 'promote' ? 'moderator' : 'member');
      else await api.setCommunicationGroupPosting(currentChannel.id, userId, action === 'block');
      await refreshGroupMembers(currentChannel.id);
      showToast(action === 'remove' ? t('Member removed.', 'Member removed.') : action === 'promote' ? t('Moderator appointed.', 'Moderator appointed.') : action === 'demote' ? t('Moderator role removed.', 'Moderator role removed.') : action === 'block' ? t('Posting paused for this member.', 'Posting paused for this member.') : t('Posting restored for this member.', 'Posting restored for this member.'));
    } catch (error) { showToast(error?.message || t('Could not update this member.', 'Could not update this member.')); }
    finally { setGroupActionUser(null); }
  };

  const filterTabs = useMemo(() => {
    if (isAdmin) {
      return [
        { id: 'All', label: t('All', 'الكل') },
        { id: 'Unread', label: t('Unread', 'غير المقروءة') },
        { id: 'Pinned', label: t('Pinned', 'المثبتة') },
        { id: 'Groups', label: t('Groups', 'المجموعات') },
        { id: 'Academic Staff', label: t('Academic Staff & Advisors', 'هيئة التدريس والمرشدون') },
        { id: 'Students', label: t('Students', 'الطلاب') },
        { id: 'Courses', label: t('Courses', 'المقررات') },
        { id: 'Administration', label: t('Admin Team', 'فريق الإدارة') },
      ];
    }
    return isStaff
      ? [
          { id: 'All', label: t('All', 'الكل') },
          { id: 'Unread', label: t('Unread', 'غير المقروءة') },
          { id: 'Pinned', label: t('Pinned', 'المثبتة') },
          { id: 'Groups', label: t('Groups', 'المجموعات') },
          { id: 'Advisees', label: t('Advisees', 'طلاب الإرشاد') },
          { id: 'Courses', label: t('Courses', 'المقررات') },
          { id: 'Academic Staff', label: t('Academic Staff & TAs', 'هيئة التدريس والمعيدون') },
          { id: 'Administration', label: t('Administration', 'الإدارة والتسجيل') },
        ]
      : [
          { id: 'All', label: t('All', 'الكل') },
          { id: 'Unread', label: t('Unread', 'غير المقروءة') },
          { id: 'Pinned', label: t('Pinned', 'المثبتة') },
          { id: 'Groups', label: t('Groups', 'المجموعات') },
          { id: 'Advisor', label: t('Academic Advisor', 'المرشد الأكاديمي') },
          { id: 'Courses', label: t('Courses', 'المقررات') },
          { id: 'Academic Staff', label: t('Academic Staff', 'هيئة التدريس') },
          { id: 'Individuals', label: t('Individuals', 'الأفراد والزملاء') },
          { id: 'Administration', label: t('Administration', 'الإدارة') },
        ];
  }, [isAdmin, isStaff, t]);

  const contextTagOptions = useMemo(
    () => [
      { value: '', label: t('No reference tag', 'بدون إشارة لملف') },
      { value: 'CS201 · Binary Search Tree Lab', label: t('CS201 · Binary Search Tree Lab', 'CS201 · معمل أشجار البحث') },
      { value: 'CS305 · BCNF Normalization', label: t('CS305 · BCNF Normalization', 'CS305 · تطبيع قواعد البيانات') },
      { value: '7-Course Registration Plan', label: t('7-Course Registration Plan', 'خطة تسجيل ٧ مقررات') },
      { value: 'Office Hours & Advising Request', label: t('Office Hours & Advising Request', 'طلب ساعة مكتبية / إرشاد') },
    ],
    [t]
  );

  const channels = useMemo(() => {
    const dir = Array.isArray(data.directoryUsers) && data.directoryUsers.length ? data.directoryUsers : DIRECTORY_PEOPLE;
    if (isAdmin) {
      const staffList = dir.filter((p) => p.category === 'Academic Staff').map((p) => ({
        id: `direct-${p.id}`,
        group: 'Academic Staff',
        personName: lang === 'ar' ? p.nameAr || p.name : p.name,
        roleLabel: p.subRole,
        room: p.room,
        title: lang === 'ar' ? p.nameAr || p.name : p.name,
        subtitle: `${lang === 'ar' ? p.subRoleAr || p.subRole : p.subRole} · ${p.room}`,
        badge: p.isAdvisor ? t('Dept Head', 'رئيس قسم') : t('Faculty', 'عضو تدريس'),
        buildingId: p.buildingId,
      }));
      const adminColleagues = dir
        .filter((p) => p.category === 'Administrator' && p.id !== 'p-elena')
        .map((p) => ({
          id: `direct-${p.id}`,
          group: 'Administration',
          personName: lang === 'ar' ? p.nameAr || p.name : p.name,
          roleLabel: p.subRole,
          room: p.room,
          title: lang === 'ar' ? p.nameAr || p.name : p.name,
          subtitle: `${lang === 'ar' ? p.subRoleAr || p.subRole : p.subRole} · ${p.room}`,
          badge: t('Admin Team', 'فريق الإدارة'),
          buildingId: p.buildingId,
        }));
      const studentList = dir.filter((p) => p.category === 'Student').map((p) => ({
        id: `direct-${p.id}`,
        group: 'Students',
        personName: lang === 'ar' ? p.nameAr || p.name : p.name,
        title: lang === 'ar' ? p.nameAr || p.name : p.name,
        subtitle: `${lang === 'ar' ? p.departmentAr || p.department : p.department} · ${p.status}`,
        badge: t('Student', 'طالب'),
        buildingId: p.buildingId,
        studentMeta: p,
      }));
      const courseChannels = data.courses.map((c) => ({
        id: `course-${c.id}`,
        group: 'Courses',
        title: `${c.id} · ${lang === 'ar' ? c.nameAr : c.name}`,
        subtitle: t(`Catalog Channel · ${seats(c.enrolled, c.capacity)}`, `قناة المقرر · ${seats(c.enrolled, c.capacity)}`),
        badge: t('Course', 'مقرر'),
        courseId: c.id,
      }));
      return [...staffList, ...adminColleagues, ...studentList, ...courseChannels];
    }
    if (isStaff) {
      const adviseeChannels = DIRECTORY_PEOPLE.filter((p) => p.category === 'Student').map((p) => {
        const studentCode = (p.subRole.split('·')[1] || p.subRole).trim();
        return {
          id: `direct-${p.id}`,
          group: 'Advisees',
          personName: lang === 'ar' ? p.nameAr : p.name,
          title: `${lang === 'ar' ? p.nameAr : p.name} · ${studentCode}`,
          subtitle: `GPA ${p.gpa} · ${t('Attendance', 'الحضور')} ${p.attendance}% · ${
            lang === 'ar' ? p.statusAr : p.status
          }`,
          badge:
            p.attendance < 85
              ? t('Attendance Watch', 'تنبيه حضور')
              : t('Advisee', 'طالب إرشاد'),
          buildingId: p.buildingId,
          studentMeta: p,
        };
      });

      const courseChannels = data.courses.map((c) => ({
        id: `course-${c.id}`,
        group: 'Courses',
        title: `${c.id} · ${lang === 'ar' ? c.nameAr : c.name}`,
        subtitle: t(
          `Course Channel · ${seats(c.enrolled, c.capacity)} enrolled`,
          `قناة المقرر · ${seats(c.enrolled, c.capacity)} مسجلين`
        ),
        badge: t('Course', 'مقرر'),
        courseId: c.id,
      }));

      const staffColleagues = DIRECTORY_PEOPLE.filter(
        (p) => p.category === 'Academic Staff' && p.id !== 'p-michael'
      ).map((p) => ({
        id: `direct-${p.id}`,
        group: 'Academic Staff',
        personName: p.name,
        roleLabel: p.subRole,
        room: p.room,
        title: lang === 'ar' ? p.nameAr : p.name,
        subtitle: `${lang === 'ar' ? p.subRoleAr : p.subRole} · ${p.room}`,
        badge: p.subRole.includes('(TA)') ? t('TA', 'معيد') : t('Faculty', 'عضو تدريس'),
        buildingId: p.buildingId,
        officeHours: p.officeHours,
      }));

      const adminChannels = DIRECTORY_PEOPLE.filter((p) => p.category === 'Administrator').map((p) => ({
        id: `direct-${p.id}`,
        group: 'Administration',
        personName: p.name,
        roleLabel: p.subRole,
        room: p.room,
        title: lang === 'ar' ? p.nameAr : p.name,
        subtitle: `${lang === 'ar' ? p.subRoleAr : p.subRole} · ${p.room}`,
        badge: t('Admin', 'إدارة'),
        buildingId: p.buildingId,
        officeHours: p.officeHours,
      }));

      return [...adviseeChannels, ...courseChannels, ...staffColleagues, ...adminChannels];
    }

    const advisorChannel = {
      id: 'advisor-leila',
      group: 'Advisor',
      personName: 'Dr. Leila Hassan',
      roleLabel: 'Academic Advisor',
      title: t('Dr. Leila Hassan · Academic Advisor', 'د. ليلى حسن · المرشد الأكاديمي'),
      subtitle: t(
        'Academic Advising · Eng Bldg Room B-201 · Mon & Wed 11:00–13:00',
        'الإرشاد الأكاديمي · مبنى الهندسة B-201 · الإثنين والأربعاء ١١:٠٠–١٣:٠٠'
      ),
      badge: t('Advisor', 'المرشد'),
      room: 'Eng Bldg · Room B-201',
      officeHours: 'Mon & Wed 11:00–13:00',
      buildingId: 'Engineering',
    };

    const courseChannels = data.courses.map((c) => ({
      id: `course-${c.id}`,
      group: 'Courses',
      title: `${c.id} · ${lang === 'ar' ? c.nameAr : c.name}`,
      subtitle: t(`Course Group · ${c.teacher}`, `مجموعة المقرر · ${c.teacher}`),
      badge: t('Course', 'مقرر'),
      courseId: c.id,
    }));

    const academicStaffChannels = DIRECTORY_PEOPLE.filter(
      (p) => p.category === 'Academic Staff' && p.id !== 'p-leila'
    ).map((p) => ({
      id: `direct-${p.id}`,
      group: 'Academic Staff',
      personName: p.name,
      roleLabel: p.subRole,
      room: p.room,
      title: lang === 'ar' ? p.nameAr : p.name,
      subtitle: `${lang === 'ar' ? p.subRoleAr : p.subRole} · ${p.room}`,
      badge: p.subRole.includes('(TA)') ? t('TA', 'معيد') : t('Lecturer', 'محاضر'),
      buildingId: p.buildingId,
      officeHours: p.officeHours,
    }));

    const individualPeers = DIRECTORY_PEOPLE.filter(
      (p) => p.category === 'Student' && p.id !== 'p-alex'
    ).map((p) => ({
      id: `direct-${p.id}`,
      group: 'Individuals',
      personName: lang === 'ar' ? p.nameAr : p.name,
      title: lang === 'ar' ? p.nameAr : p.name,
      subtitle: `${lang === 'ar' ? p.subRoleAr : p.subRole} · ${lang === 'ar' ? p.departmentAr : p.department}`,
      badge: t('Peer', 'زميل'),
      buildingId: p.buildingId,
    }));

    const adminChannels = DIRECTORY_PEOPLE.filter((p) => p.category === 'Administrator').map((p) => ({
      id: `direct-${p.id}`,
      group: 'Administration',
      personName: p.name,
      roleLabel: p.subRole,
      room: p.room,
      title: lang === 'ar' ? p.nameAr : p.name,
      subtitle: `${lang === 'ar' ? p.subRoleAr : p.subRole} · ${p.room}`,
      badge: t('Admin', 'إدارة'),
      buildingId: p.buildingId,
      officeHours: p.officeHours,
    }));

    return [advisorChannel, ...courseChannels, ...academicStaffChannels, ...individualPeers, ...adminChannels];
  }, [data.courses, data.directoryUsers, isAdmin, isStaff, lang, t]);

  const persistentChannels = useMemo(() => {
    const mapUserType = (userType) => userType === 'non_staff' ? (isAdmin ? 'Students' : isStaff ? 'Advisees' : 'Individuals') : 'Academic Staff';
    const roleLabel = (userType) => userType === 'non_staff' ? t('Student', 'Student') : t('Academic Staff', 'Academic Staff');
    const existing = communicationChannels.map((channel) => {
      const group = channel.kind === 'course' ? 'Courses' : mapUserType(channel.other_user_type);
      return {
        id: channel.id, kind: channel.kind, group: channel.kind === 'group' ? 'Groups' : group,
        title: channel.kind === 'course' || channel.kind === 'group' ? channel.name || t('Course channel', 'Course channel') : channel.other_name || t('Direct conversation', 'Direct conversation'),
        subtitle: channel.kind === 'course' ? t('Course discussion', 'Course discussion') : channel.kind === 'group' ? t('University group', 'University group') : roleLabel(channel.other_user_type),
        badge: channel.kind === 'course' ? t('Course', 'Course') : channel.kind === 'group' ? t('Group', 'Group') : roleLabel(channel.other_user_type),
        lastPreview: channel.last_body || '', unreadCount: channel.unread_count || 0,
        pinned_message_id: channel.pinned_message_id || null, pinned_body: channel.pinned_body || null,
        pinned_sender_name: channel.pinned_sender_name || null, pinned_created_at: channel.pinned_created_at || null,
      };
    });
    const people = communicationPeople.filter((person) => !communicationChannels.some((channel) => channel.kind === 'direct' && channel.other_user_id === person.id)).map((person) => ({
      id: `person:${person.id}`, personId: person.id, isNewDirect: true,
      group: mapUserType(person.user_type), title: person.display_name,
      subtitle: roleLabel(person.user_type), badge: roleLabel(person.user_type),
    }));
    return [...existing, ...people];
  }, [communicationChannels, communicationPeople, isAdmin, isStaff, t]);
  const visibleChannels = communicationLoaded ? persistentChannels : channels;

  const filteredChannels = useMemo(() => {
    const q = channelSearch.trim().toLowerCase();
    return visibleChannels.filter((ch) => {
      const catOk = channelCategory === 'All'
        || (channelCategory === 'Unread' && ch.unreadCount > 0)
        || (channelCategory === 'Pinned' && Boolean(ch.pinned_message_id))
        || (channelCategory === 'Groups' && ch.kind === 'group')
        || ch.group === channelCategory;
      const textOk =
        !q ||
        ch.title.toLowerCase().includes(q) ||
        ch.subtitle.toLowerCase().includes(q);
      return catOk && textOk;
    });
  }, [visibleChannels, channelCategory, channelSearch]);

  const currentChannel =
    visibleChannels.find((c) => c.id === activeChatThread) || filteredChannels[0] || visibleChannels[0];

  useEffect(() => {
    if (!communicationLoaded || currentChannel?.kind !== 'group') { setGroupMembers([]); return; }
    let active = true;
    api.communicationGroupMembers(currentChannel.id).then((rows) => { if (active) setGroupMembers(rows); }).catch(() => { if (active) setGroupMembers([]); });
    return () => { active = false; };
  }, [api, communicationLoaded, currentChannel?.id, currentChannel?.kind]);

  const messages = useMemo(() => {
    if (!communicationLoaded) return [];
    if (communicationLoaded) return searchResults ?? serverMessages[currentChannel?.id] ?? [];
    const existing = data.chatThreads[currentChannel?.id];
    if (existing && existing.length > 0) return existing;
    return [
      {
        id: `init-${currentChannel?.id}`,
        sender: currentChannel?.title || 'Cohort',
        senderId: currentChannel?.id || 'system',
        senderRole: currentChannel?.badge || 'Channel',
        text: t(
          `Direct conversation ready with ${currentChannel?.title}. Send a message or attach an academic reference below.`,
          `المحادثة جاهزة مع ${currentChannel?.title}. اكتب رسالتك أو أرفق إشارة أكاديمية بالأسفل.`
        ),
        time: 'Now',
      },
    ];
  }, [communicationLoaded, currentChannel, data.chatThreads, searchResults, serverMessages, t]);

  useEffect(() => {
    if (!communicationLoaded || !currentChannel) return;
    if (currentChannel.isNewDirect) { setMessagesLoading(false); setMessagesError(''); return; }
    let active = true;
    let firstLoad = true;
    const loadMessages = () => {
      if (firstLoad) setMessagesLoading(true);
      api.communicationMessages(currentChannel.id).then((rows) => {
        if (!active) return;
        setHasMoreHistory(rows.length === 50);
        const latestMessages = rows.map((row) => ({
          id: row.id, sender: row.sender_name || t('University member', 'University member'), senderId: row.sender_id,
          senderRole: row.sender_type === 'non_staff' ? t('Student', 'Student') : t('Academic Staff', 'Academic Staff'), text: row.body, createdAt: row.created_at, replyToId: row.reply_to_id || null, replyToBody: row.reply_to_body || null, replyToSender: row.reply_to_sender || null, reactions: Array.isArray(row.reactions) ? row.reactions : [], time: new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          contextTag: Array.isArray(row.attachments) ? row.attachments.find((item) => item?.kind === 'academic_reference')?.label : undefined,
        }));
        setServerMessages((previous) => {
          const merged = new Map([...(previous[currentChannel.id] || []), ...latestMessages].map((message) => [message.id, message]));
          return { ...previous, [currentChannel.id]: [...merged.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)) };
        });
        setCommunicationChannels((previous) => previous.map((channel) => channel.id === currentChannel.id ? { ...channel, unread_count: 0 } : channel));
        setMessagesError('');
      }).catch((error) => { if (active) setMessagesError(error?.message || t('Could not load messages.', 'Could not load messages.')); })
        .finally(() => { if (active && firstLoad) setMessagesLoading(false); firstLoad = false; });
    };
    loadMessages();
    const refresh = window.setInterval(() => {
      loadMessages();
      api.communicationChannels().then((rows) => { if (active) setCommunicationChannels(rows); }).catch(() => {});
    }, 12000);
    return () => { active = false; window.clearInterval(refresh); };
  }, [api, communicationLoaded, currentChannel?.id, currentChannel?.isNewDirect, t]);

  useEffect(() => {
    setSearchResults(null);
    setMessageSearch('');
    setHasMoreHistory(false);
    setReplyTarget(null);
  }, [currentChannel?.id]);

  const findPinnedAnnouncement = async () => {
    if (!currentChannel?.pinned_message_id || !currentChannel.pinned_body) return;
    const term = currentChannel.pinned_body.trim().slice(0, 100);
    setMessageSearch(term);
    setSearchingMessages(true);
    try {
      const rows = await api.communicationMessages(currentChannel.id, { search: term, limit: 100 });
      setSearchResults(rows.map((row) => ({
        id: row.id, sender: row.sender_name || t('University member', 'University member'), senderId: row.sender_id,
        senderRole: row.sender_type === 'non_staff' ? t('Student', 'Student') : t('Academic Staff', 'Academic Staff'),
        text: row.body, createdAt: row.created_at, replyToId: row.reply_to_id || null, replyToBody: row.reply_to_body || null, replyToSender: row.reply_to_sender || null, reactions: Array.isArray(row.reactions) ? row.reactions : [],
        time: new Date(row.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }),
        contextTag: Array.isArray(row.attachments) ? row.attachments.find((item) => item?.kind === 'academic_reference')?.label : undefined,
      })));
    } catch (error) {
      showToast(error?.message || t('Could not find the pinned announcement.', 'Could not find the pinned announcement.'));
    } finally { setSearchingMessages(false); }
  };

  const searchChannelMessages = async (event) => {
    event.preventDefault();
    if (!currentChannel || currentChannel.isNewDirect) return;
    const term = messageSearch.trim();
    setSearchingMessages(true);
    try {
      if (!term) {
        setSearchResults(null);
        return;
      }
      const rows = await api.communicationMessages(currentChannel.id, { search: term, limit: 100 });
      setSearchResults(rows.map((row) => ({
        id: row.id, sender: row.sender_name || t('University member', 'University member'), senderId: row.sender_id,
        senderRole: row.sender_type === 'non_staff' ? t('Student', 'Student') : t('Academic Staff', 'Academic Staff'),
        text: row.body, createdAt: row.created_at, replyToId: row.reply_to_id || null, replyToBody: row.reply_to_body || null, replyToSender: row.reply_to_sender || null, reactions: Array.isArray(row.reactions) ? row.reactions : [],
        time: new Date(row.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }),
        contextTag: Array.isArray(row.attachments) ? row.attachments.find((item) => item?.kind === 'academic_reference')?.label : undefined,
      })));
    } catch (error) {
      showToast(error?.message || t('Could not search this conversation.', 'Could not search this conversation.'));
    } finally { setSearchingMessages(false); }
  };

  const loadOlderMessages = async () => {
    const existing = serverMessages[currentChannel?.id] || [];
    const before = existing[0]?.createdAt;
    if (!currentChannel || !before || loadingOlderMessages || !hasMoreHistory) return;
    setLoadingOlderMessages(true);
    try {
      const rows = await api.communicationMessages(currentChannel.id, { before, limit: 50 });
      const older = rows.map((row) => ({
        id: row.id, sender: row.sender_name || t('University member', 'University member'), senderId: row.sender_id,
        senderRole: row.sender_type === 'non_staff' ? t('Student', 'Student') : t('Academic Staff', 'Academic Staff'),
        text: row.body, createdAt: row.created_at, replyToId: row.reply_to_id || null, replyToBody: row.reply_to_body || null, replyToSender: row.reply_to_sender || null, reactions: Array.isArray(row.reactions) ? row.reactions : [],
        time: new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        contextTag: Array.isArray(row.attachments) ? row.attachments.find((item) => item?.kind === 'academic_reference')?.label : undefined,
      }));
      setServerMessages((previous) => ({ ...previous, [currentChannel.id]: [...older, ...(previous[currentChannel.id] || [])] }));
      setHasMoreHistory(rows.length === 50);
    } catch (error) {
      showToast(error?.message || t('Could not load older messages.', 'Could not load older messages.'));
    } finally { setLoadingOlderMessages(false); }
  };

  const newestMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [newestMessageId, currentChannel?.id]);

  const quickReplies = useMemo(
    () =>
      isAdminOrStaff
        ? [
            t(
              'Your course registration plan has been reviewed and approved.',
              'تمت مراجعة واعتماد خطة تسجيل المقررات الخاصة بك.'
            ),
            t(
              'Please drop by office hours (Tue/Thu 14:00–16:00, Room B-214) to discuss your progress.',
              'يرجى الحضور خلال الساعات المكتبية لمناقشة تقدمك الدراسي.'
            ),
            t(
              'Reminder: Lab rubric and starter files are posted in Course Materials.',
              'تذكير: معايير التقييم وملفات المعمل متاحة في المواد الدراسية.'
            ),
          ]
        : [
            t(
              'Can we review my 7-course registration plan?',
              'هل يمكننا مراجعة خطة تسجيل الـ ٧ مقررات؟'
            ),
            t(
              'I have a question about the upcoming lab deadline.',
              'لدي استفسار بخصوص موعد تسليم المعمل القادم.'
            ),
            t(
              'Are office hours open this Tuesday?',
              'هل الساعات المكتبية متاحة يوم الثلاثاء؟'
            ),
          ],
    [isStaff, t]
  );

  const sendMessageText = async (rawText, attachedTag = '', replyToId = null) => {
    const clean = rawText.trim();
    if (!clean || !currentChannel) return false;
    if (communicationLoaded) {
      setSending(true);
      try {
        let channelId = currentChannel.id;
        if (currentChannel.isNewDirect) {
          const started = await api.startDirectChannel(currentChannel.personId);
          channelId = started.id;
          const refreshed = await api.communicationChannels();
          setCommunicationChannels(refreshed);
          setCommunicationPeople((previous) => previous.filter((person) => person.id !== currentChannel.personId));
          setActiveChatThread(channelId);
        }
        const sent = await api.sendCommunicationMessage(channelId, { body: clean, ...(attachedTag ? { contextTag: attachedTag } : {}), ...(replyToId ? { replyToId } : {}) });
        const message = {
          id: sent.id, sender: sent.sender_name || profile.name, senderId: sent.sender_id,
          senderRole: sent.sender_type === 'non_staff' ? t('Student', 'Student') : t('Academic Staff', 'Academic Staff'), text: sent.body,
          time: new Date(sent.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          replyToId: sent.reply_to_id || replyToId,
          replyToBody: replyTarget?.text || null,
          replyToSender: replyTarget?.sender || null,
          contextTag: Array.isArray(sent.attachments) ? sent.attachments.find((item) => item?.kind === 'academic_reference')?.label : undefined,
          reactions: [],
        };
        setServerMessages((previous) => ({ ...previous, [channelId]: [...(previous[channelId] || []).filter((item) => item.id !== message.id), message] }));
        setCommunicationChannels((previous) => previous.map((channel) => channel.id === channelId ? { ...channel, last_body: clean, unread_count: 0 } : channel));
        return true;
      } catch (error) {
        showToast(error?.message || t('Message could not be sent.', 'Message could not be sent.'));
        return false;
      } finally {
        setSending(false);
      }
      return;
    }
    const newMsg = {
      id: `msg-${Date.now()}`, sender: lang === 'ar' && profile.nameAr ? profile.nameAr : profile.name,
      senderId: account.id, senderRole: role, text: clean,
      ...(attachedTag ? { contextTag: attachedTag } : {}),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), mine: true,
    };
    setData((prev) => ({ ...prev, chatThreads: { ...prev.chatThreads, [currentChannel.id]: [...(prev.chatThreads[currentChannel.id] || messages), newMsg] } }));
    return true;
  };

  const handleBookFromChat = () => {
    if (isAdmin || isStaff || !currentChannel?.officeHours) return;
    const slotText = `Next ${currentChannel.officeHours}`;
    const targetName = currentChannel.personName || currentChannel.title;
    const newApt = {
      id: `apt-${Date.now()}`,
      withName: targetName,
      roleLabel: currentChannel.roleLabel || currentChannel.badge,
      studentName: isStaff ? targetName : profile.name,
      slot: slotText,
      location: currentChannel.room || 'Eng Bldg',
      topic: t('Consultation requested via Cohort Chat', 'استشارة محجوزة عبر محادثات كوهورت'),
      status: 'Pending',
    };
    setData((prev) => ({
      ...prev,
      appointments: [newApt, ...prev.appointments],
    }));
    sendMessageText(
      t(
        `Requested office-hour appointment with ${targetName} (${currentChannel.officeHours} · ${currentChannel.room || 'Campus'}).`,
        `تم طلب موعد ساعات مكتبية مع ${targetName} (${currentChannel.officeHours}).`
      ),
      'Office Hours & Advising Request'
    );
    showToast(
      t(
        `Office-hour booking added for ${targetName}.`,
        `تمت إضافة طلب الموعد مع ${targetName}.`
      )
    );
  };

  const toggleMessageReaction = async (message, emoji) => {
    if (!currentChannel || !communicationLoaded || !message?.id) return;
    const existing = (message.reactions || []).find((reaction) => reaction.emoji === emoji);
    const removing = Boolean(existing?.reacted);
    setReactingMessage(message.id);
    try {
      if (removing) await api.removeCommunicationMessageReaction(message.id, emoji);
      else await api.addCommunicationMessageReaction(message.id, emoji);
      const nextReactions = (message.reactions || []).filter((reaction) => reaction.emoji !== emoji);
      if (existing && existing.count > (removing ? 1 : 0)) {
        nextReactions.push({ ...existing, count: existing.count + (removing ? -1 : 1), reacted: !removing });
      } else if (!removing) {
        nextReactions.push({ emoji, count: (existing?.count || 0) + 1, reacted: true });
      }
      const updateMessage = (item) => item.id === message.id ? { ...item, reactions: nextReactions } : item;
      setServerMessages((previous) => ({ ...previous, [currentChannel.id]: (previous[currentChannel.id] || []).map(updateMessage) }));
      setSearchResults((previous) => previous ? previous.map(updateMessage) : previous);
    } catch (error) {
      showToast(error?.message || t('Could not update this reaction.', 'Could not update this reaction.'));
    } finally { setReactingMessage(null); }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const sent = await sendMessageText(draft, contextTag, replyTarget?.id || null);
    if (sent) { setDraft(''); setContextTag(''); setReplyTarget(null); }
  };

  return (
    <section className="page-enter space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold tracking-widest uppercase text-[#B81104]">
            {isAdmin
              ? t('REGISTRAR & INSTITUTIONAL COMMUNICATIONS', 'تواصل الإدارة الجامعية والتسجيل')
              : isStaff
                ? t('FACULTY & ADVISOR COMMUNICATIONS', 'تواصل هيئة التدريس والإرشاد')
                : t('COHORT STUDENT COMMUNICATIONS', 'نظام المحادثات الطلابية')}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1A1715]">
            {isAdmin
              ? t('Academic Staff, Students, Courses & Admin Chats', 'محادثات هيئة التدريس والطلاب والمقررات والإدارة')
              : isStaff
                ? t('Advisees, Courses, Academic Staff & Admin Chats', 'طلاب الإرشاد والمقررات والزملاء والإدارة')
                : t('Academic Advisor, Courses, Staff & Peer Chats', 'المرشد الأكاديمي والمقررات وهيئة التدريس والأفراد')}
          </h1>
          <p className="text-xs sm:text-sm text-[#6E645D] mt-1">
            {isStaff
              ? t(
                  `Signed in as ${lang === 'ar' ? profile.nameAr : profile.name} (${profile.id}) · Respond to advisees, TAs, colleagues, and course channels.`,
                  `مسجل بصفتك ${profile.nameAr} (${profile.id}) · متابعة طلاب الإرشاد والمعيدين والزملاء وقنوات المقررات.`
                )
              : t(
                  `Signed in as ${lang === 'ar' ? profile.nameAr : profile.name} (${profile.id}) · Default channel connects directly to your Academic Advisor.`,
                  `مسجل بصفتك ${profile.nameAr} (${profile.id}) · القناة الافتراضية متصلة بمرشدك الأكاديمي.`
                )}
          </p>
        </div>

        <span className="self-start inline-flex items-center gap-1.5 rounded-xl border border-[#E8E3D9] bg-white px-3.5 py-2 text-xs font-bold text-[#302521]">
          <UserCheck className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
          <span>{isStaff ? t('Advisor & Faculty Inbox', 'صندوق المرشد والتدريس') : t('Student Inbox', 'صندوق الطالب')}</span>
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Channel Sidebar */}
        <aside className="lg:col-span-4 cohort-card rounded-2xl p-4 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#6E645D] absolute start-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={channelSearch}
              onChange={(e) => setChannelSearch(e.target.value)}
              aria-label={t('Search chats', 'البحث في المحادثات')}
              placeholder={
                isStaff
                  ? t('Filter advisees, courses, staff, admins...', 'بحث عن طالب أو مقرر أو زميل أو إدارة...')
                  : t('Filter advisor, courses, staff, peers...', 'بحث عن مرشد أو مقرر أو دكتور أو زميل...')
              }
              className="w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] ps-9 pe-3 py-2 text-xs text-[#1A1715]"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setChannelCategory(tab.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                  channelCategory === tab.id
                    ? 'bg-[#B81104] text-[#FFFACD] border-[#B81104]'
                    : 'bg-white text-[#6E645D] border-[#E5DCCF] hover:border-[#B81104]/40'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {communicationLoaded ? (
            <div className="space-y-2">
              <button type="button" onClick={() => setShowCreateGroup((value) => !value)} className="w-full rounded-xl border border-dashed border-[#B81104]/50 bg-[#FFFACD]/50 px-3 py-2 text-xs font-extrabold text-[#960D03]">{showCreateGroup ? t('Cancel group creation', 'Cancel group creation') : t('+ Create university group', '+ Create university group')}</button>
              {showCreateGroup ? (
                <form onSubmit={createGroup} className="space-y-2 rounded-xl border border-[#E5DCCF] bg-white p-3">
                  <label className="block text-[11px] font-bold text-[#302521]">{t('Group name', 'Group name')}</label>
                  <input value={groupName} onChange={(event) => setGroupName(event.target.value)} maxLength={80} minLength={2} required placeholder={t('e.g. Research project team', 'e.g. Research project team')} className="w-full rounded-lg border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2 text-xs" />
                  <label className="block text-[11px] font-bold text-[#302521]">{t('Add members (optional)', 'Add members (optional)')}</label>
                  <select multiple value={groupMemberIds} onChange={(event) => setGroupMemberIds(Array.from(event.target.selectedOptions, (option) => option.value))} className="w-full min-h-28 rounded-lg border border-[#E5DCCF] bg-white p-2 text-xs">
                    {groupEligiblePeople.map((person) => <option key={person.id} value={person.id}>{person.display_name}</option>)}
                  </select>
                  <p className="text-[10px] text-[#6E645D]">{t('Select multiple names with Ctrl (Windows) or Command (Mac). You will be the group owner.', 'Select multiple names with Ctrl (Windows) or Command (Mac). You will be the group owner.')}</p>
                  <button type="submit" disabled={creatingGroup || groupName.trim().length < 2} className="w-full rounded-lg bg-[#B81104] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{creatingGroup ? t('Creating?', 'Creating?') : t('Create group', 'Create group')}</button>
                </form>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-1.5 max-h-[440px] overflow-y-auto pe-1">
            {!communicationLoaded ? <p className="py-6 text-center text-xs text-[#6E645D]">{t('Loading conversations...', 'Loading conversations...')}</p> : null}
            {communicationError ? <p role="alert" className="px-2 py-2 text-xs text-[#B81104]">{communicationError}</p> : null}
            {communicationLoaded && filteredChannels.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#6E645D]">
                {t('No matching channels found.', 'لا توجد محادثات مطابقة.')}
              </p>
            ) : (
              filteredChannels.map((ch) => {
                const active = ch.id === currentChannel?.id;
                const threadMsgs = data.chatThreads[ch.id] || [];
                const lastPreview = ch.lastPreview || threadMsgs[threadMsgs.length - 1]?.text;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setActiveChatThread(ch.id)}
                    className={`w-full text-start rounded-xl p-3 border transition-colors ${
                      active
                        ? 'bg-[#FFFACD] border-[#B81104]'
                        : 'bg-[#FDFBF7] border-transparent hover:border-[#E5DCCF]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#1A1715] truncate">
                        {ch.title}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#B81104]/10 text-[#960D03] shrink-0">
                        {ch.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6E645D] truncate mt-0.5">{ch.subtitle}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {ch.unreadCount > 0 ? <span className="inline-flex rounded-full bg-[#B81104] px-2 py-0.5 text-[10px] font-bold text-white">{ch.unreadCount} {t('unread', 'غير مقروء')}</span> : null}
                      {ch.pinned_message_id ? <span className="inline-flex items-center gap-1 rounded-full bg-[#FFFACD] px-2 py-0.5 text-[10px] font-bold text-[#960D03]"><Pin className="h-3 w-3" aria-hidden="true" />{t('Pinned', 'مثبت')}</span> : null}
                    </div>
                    {lastPreview ? (
                      <p className="text-[11px] text-[#302521]/80 truncate mt-1">{lastPreview}</p>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Active Chat Thread */}
        <div className="lg:col-span-8 cohort-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[500px]">
          <div className="space-y-3 border-b border-[#EFE7DA] pb-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#B81104] text-[#FFFACD] flex items-center justify-center font-bold shrink-0">
                  {currentChannel?.group === 'Courses' ? (
                    <Users className="w-5 h-5" aria-hidden="true" />
                  ) : (
                    <MessageSquare className="w-5 h-5" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-extrabold text-[#1A1715]">
                    {currentChannel?.title}
                  </h2>
                  <p className="text-xs text-[#6E645D]">{currentChannel?.subtitle}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isAdminOrStaff && currentChannel?.officeHours ? (
                  <button
                    type="button"
                    onClick={handleBookFromChat}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E9DBA9] bg-[#FFFACD] px-2.5 py-1 text-[11px] font-bold text-[#960D03] hover:bg-[#FFF2B5]"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('Book Office Hour', 'حجز ساعة مكتبية')}</span>
                  </button>
                ) : null}
                {currentChannel?.buildingId ? (
                  <button
                    type="button"
                    onClick={() => navigate('map', { buildingId: currentChannel.buildingId })}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5DCCF] bg-white px-2.5 py-1 text-[11px] font-bold text-[#302521] hover:border-[#B81104]"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#B81104]" aria-hidden="true" />
                    <span>{t('Map', 'الخريطة')}</span>
                  </button>
                ) : null}
                {currentChannel?.courseId ? (
                  <button
                    type="button"
                    onClick={() =>
                      navigate('courses', { courseId: currentChannel.courseId, courseTab: 'Overview' })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5DCCF] bg-white px-2.5 py-1 text-[11px] font-bold text-[#302521] hover:border-[#B81104]"
                  >
                    <span>{t('Open Course', 'فتح المقرر')}</span>
                  </button>
                ) : null}
                {canModerate ? (
                  <button type="button" onClick={() => setShowModeration((value) => !value)} className="inline-flex items-center gap-1 rounded-lg border border-[#E5DCCF] bg-white px-2.5 py-1 text-[11px] font-bold text-[#302521] hover:border-[#B81104]">
                    <span>{t('Moderation', 'Moderation')}</span>
                    {moderationReports.length ? <span className="rounded-full bg-[#B81104] px-1.5 text-white">{moderationReports.length}</span> : null}
                  </button>
                ) : null}
                <span className="px-2.5 py-1 rounded-full bg-[#FFFACD] text-[#960D03] text-xs font-bold">
                  {currentChannel?.badge}
                </span>
              </div>
            </div>

            {currentChannel?.kind === 'group' && currentChannel.pinned_message_id && currentChannel.pinned_body ? (
              <section className="rounded-xl border border-[#E9DBA9] bg-[#FFFACD]/60 p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wide text-[#960D03]"><Pin className="w-3.5 h-3.5" aria-hidden="true" />{t('Pinned announcement', 'Pinned announcement')}</div>
                  {groupModerator ? <button type="button" disabled={Boolean(pinningMessage)} onClick={() => setPinnedAnnouncement(null)} className="text-[10px] font-bold text-[#960D03] underline disabled:opacity-50">{t('Unpin', 'Unpin')}</button> : null}
                </div>
                <p className="text-xs leading-relaxed text-[#302521] whitespace-pre-wrap">{currentChannel.pinned_body}</p>
                <button type="button" onClick={findPinnedAnnouncement} disabled={searchingMessages} className="text-[10px] font-bold text-[#960D03] underline underline-offset-2 disabled:opacity-50">{searchingMessages ? t('Finding announcement…', 'جاري البحث عن الإعلان…') : t('Find in conversation', 'اعثر عليه في المحادثة')}</button>
                <p className="text-[10px] text-[#6E645D]">{currentChannel.pinned_sender_name || t('Group member', 'Group member')}{currentChannel.pinned_created_at ? ` · ${new Date(currentChannel.pinned_created_at).toLocaleString()}` : ''}</p>
              </section>
            ) : null}

            {showModeration && canModerate ? (
              <section aria-label={t('Open message reports', 'Open message reports')} className="rounded-xl border border-[#E9DBA9] bg-[#FFFACD]/50 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-[#302521]">{t('Open message reports', 'Open message reports')}</h3>
                  <span className="text-[11px] text-[#6E645D]">{moderationReports.length}</span>
                </div>
                {moderationReports.length === 0 ? <p className="text-xs text-[#6E645D]">{t('No open reports in your moderated channels.', 'No open reports in your moderated channels.')}</p> : moderationReports.map((report) => (
                  <article key={report.id} className="rounded-lg border border-[#E5DCCF] bg-white p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <strong className="text-[#302521]">{report.channel_name || t('Channel', 'Channel')}</strong>
                      <span className="text-[#6E645D]">{report.reason} ? {report.reporter_name || t('University member', 'University member')}</span>
                    </div>
                    <p className="text-xs text-[#302521]">{report.message_body}</p>
                    <p className="text-[10px] text-[#6E645D]">{t('Sent by', 'Sent by')}: {report.sender_name || t('University member', 'University member')}</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={resolvingReport === report.id} onClick={() => handleReportResolution(report.id, 'actioned', true)} className="rounded-lg bg-[#B81104] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">{t('Hide message & resolve', 'Hide message & resolve')}</button>
                      <button type="button" disabled={resolvingReport === report.id} onClick={() => handleReportResolution(report.id, 'dismissed', false)} className="rounded-lg border border-[#E5DCCF] px-3 py-1.5 text-[11px] font-bold text-[#302521] disabled:opacity-50">{t('Dismiss report', 'Dismiss report')}</button>
                    </div>
                  </article>
                ))}
              </section>
            ) : null}

            {currentChannel?.kind === 'group' ? (
              <section className="rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-[#302521]">{t('Group members', 'Group members')} ({groupMembers.length})</h3>
                  <span className="text-[10px] text-[#6E645D]">{groupMembers.some((member) => member.user_id === account.id && member.role === 'owner') ? t('Owner', 'Owner') : groupModerator ? t('Moderator', 'Moderator') : t('Member', 'Member')}</span>
                </div>
                <div className="rounded-lg border border-[#E9DBA9] bg-[#FFFACD]/40 p-2.5 space-y-2">
                  <div>
                    <p className="text-[11px] font-extrabold text-[#302521]">{t('Your group notifications', 'Your group notifications')}</p>
                    <p className="text-[10px] text-[#6E645D]">{t('Choose how long to pause message and announcement alerts for this group.', 'Choose how long to pause message and announcement alerts for this group.')}</p>
                  </div>
                  {(() => {
                    const ownMembership = groupMembers.find((member) => member.user_id === account.id);
                    const mutedUntil = ownMembership?.notifications_muted_until ? new Date(ownMembership.notifications_muted_until) : null;
                    const isMuted = mutedUntil && mutedUntil > new Date();
                    return <>
                      <p className="text-[10px] font-semibold text-[#6E645D]">{isMuted ? `${t('Muted until', 'Muted until')} ${mutedUntil.toLocaleString()}` : t('Notifications are on.', 'Notifications are on.')}</p>
                      <div className="flex flex-wrap gap-2">
                        <select value={groupNotificationDuration} onChange={(event) => setGroupNotificationDuration(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-[#E5DCCF] bg-white px-2 py-1.5 text-xs">
                          <option value="unmute">{t('Turn notifications on', 'Turn notifications on')}</option>
                          <option value="1h">{t('Mute for 1 hour', 'Mute for 1 hour')}</option>
                          <option value="8h">{t('Mute for 8 hours', 'Mute for 8 hours')}</option>
                          <option value="1w">{t('Mute for 1 week', 'Mute for 1 week')}</option>
                        </select>
                        <button type="button" disabled={savingGroupNotifications || !ownMembership} onClick={setGroupNotificationPreference} className="rounded-lg bg-[#302521] px-3 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">{savingGroupNotifications ? t('Saving…', 'Saving…') : t('Save preference', 'Save preference')}</button>
                      </div>
                    </>;
                  })()}
                </div>
                {groupMembersLoading ? <p className="text-xs text-[#6E645D]">{t('Loading members?', 'Loading members?')}</p> : groupMembers.map((member) => (
                  <div key={member.user_id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE7DA] pt-2">
                    <div className="min-w-0"><p className="truncate text-xs font-bold text-[#302521]">{member.display_name || t('University member', 'University member')}</p><p className="text-[10px] text-[#6E645D]">{member.role}{member.posting_blocked_until && new Date(member.posting_blocked_until) > new Date() ? ` ? ${t('Posting paused', 'Posting paused')}` : ''}</p></div>
                    {groupModerator && member.role !== 'owner' ? <div className="flex flex-wrap gap-1">
                      {groupOwner ? <button type="button" disabled={groupActionUser === member.user_id} onClick={() => updateGroupMember(member.user_id, member.role === 'moderator' ? 'demote' : 'promote')} className="rounded-md border border-[#E5DCCF] px-2 py-1 text-[10px] font-bold text-[#302521] disabled:opacity-50">{member.role === 'moderator' ? t('Remove moderator', 'Remove moderator') : t('Make moderator', 'Make moderator')}</button> : null}
                      <button type="button" disabled={groupActionUser === member.user_id} onClick={() => updateGroupMember(member.user_id, member.posting_blocked_until && new Date(member.posting_blocked_until) > new Date() ? 'unblock' : 'block')} className="rounded-md border border-[#E5DCCF] px-2 py-1 text-[10px] font-bold text-[#302521] disabled:opacity-50">{member.posting_blocked_until && new Date(member.posting_blocked_until) > new Date() ? t('Restore posting', 'Restore posting') : t('Pause posting', 'Pause posting')}</button>
                      <button type="button" disabled={groupActionUser === member.user_id} onClick={() => updateGroupMember(member.user_id, 'remove')} className="rounded-md border border-[#E5DCCF] px-2 py-1 text-[10px] font-bold text-[#B81104] disabled:opacity-50">{t('Remove', 'Remove')}</button>
                    </div> : null}
                  </div>
                ))}
                {groupModerator ? <div className="flex flex-wrap gap-2 border-t border-[#EFE7DA] pt-2">
                  <select value={groupMemberChoice} onChange={(event) => setGroupMemberChoice(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-[#E5DCCF] bg-white px-2 py-1.5 text-xs"><option value="">{t('Select a university member?', 'Select a university member?')}</option>{groupEligiblePeople.filter((person) => !groupMembers.some((member) => member.user_id === person.id)).map((person) => <option key={person.id} value={person.id}>{person.display_name}</option>)}</select>
                  <button type="button" disabled={!groupMemberChoice || Boolean(groupActionUser)} onClick={addGroupMember} className="rounded-lg bg-[#B81104] px-3 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">{t('Add member', 'Add member')}</button>
                </div> : null}
              </section>
            ) : null}

            {/* Advisor Context Bar when Staff views an Advisee */}
            {isStaff && currentChannel?.group === 'Advisees' && currentChannel.studentMeta ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E9DBA9] bg-[#FFFACD]/60 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  <span className="font-extrabold text-[#1A1715] tabular-nums">
                    GPA {currentChannel.studentMeta.gpa}
                  </span>
                  <span className="text-[#6E645D]">·</span>
                  <span className="font-bold text-[#1A1715] tabular-nums">
                    {t('Attendance:', 'الحضور:')} {currentChannel.studentMeta.attendance}%
                  </span>
                  <StatusBadge
                    status={currentChannel.studentMeta.status}
                    label={
                      lang === 'ar'
                        ? currentChannel.studentMeta.statusAr
                        : currentChannel.studentMeta.status
                    }
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('academic-affairs')}
                    className="inline-flex items-center gap-1 rounded-lg bg-white border border-[#E5DCCF] px-2.5 py-1 text-[11px] font-bold text-[#302521] hover:border-[#B81104]"
                  >
                    <FileCheck2 className="w-3.5 h-3.5 text-[#B81104]" aria-hidden="true" />
                    <span>{t('Review Petitions', 'مراجعة الالتماسات')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('registration')}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#B81104] px-2.5 py-1 text-[11px] font-bold text-[#FFFACD] hover:bg-[#960D03]"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('Approve Registration', 'اعتماد التسجيل')}</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {communicationLoaded && currentChannel && !currentChannel.isNewDirect ? (
            <form onSubmit={searchChannelMessages} className="flex flex-wrap gap-2 border-t border-[#EFE7DA] pt-3">
              <label className="sr-only" htmlFor="message-history-search">{t('Search messages in this conversation', 'Search messages in this conversation')}</label>
              <input id="message-history-search" value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} placeholder={t('Search messages in this conversation…', 'Search messages in this conversation…')} className="min-w-0 flex-1 rounded-lg border border-[#E5DCCF] bg-white px-3 py-2 text-xs text-[#302521]" maxLength={120} />
              <button type="submit" disabled={searchingMessages} className="inline-flex items-center gap-1.5 rounded-lg bg-[#302521] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><Search className="h-3.5 w-3.5" />{searchingMessages ? t('Searching…', 'Searching…') : t('Search', 'Search')}</button>
              {searchResults !== null ? <button type="button" onClick={() => { setMessageSearch(''); setSearchResults(null); }} className="rounded-lg border border-[#E5DCCF] px-3 py-2 text-xs font-bold text-[#302521]">{t('Clear', 'Clear')}</button> : null}
            </form>
          ) : null}

          <div
            ref={chatScrollRef}
            role="log"
            aria-live="polite"
            className="flex-1 py-4 space-y-3 overflow-y-auto max-h-[320px] pe-1"
          >
            {searchResults === null && hasMoreHistory && !messagesLoading ? <div className="text-center"><button type="button" onClick={loadOlderMessages} disabled={loadingOlderMessages} className="rounded-lg border border-[#E5DCCF] bg-white px-3 py-1.5 text-[11px] font-bold text-[#302521] disabled:opacity-50">{loadingOlderMessages ? t('Loading older messages…', 'Loading older messages…') : t('Load older messages', 'Load older messages')}</button></div> : null}
            {searchResults !== null ? <p className="text-center text-[10px] text-[#6E645D]">{t('Search results in this conversation', 'Search results in this conversation')} · {messages.length}</p> : null}
            {!communicationLoaded || messagesLoading ? <p className="py-6 text-center text-xs text-[#6E645D]">{t('Loading conversation...', 'Loading conversation...')}</p> : null}
            {messagesError ? <p role="alert" className="py-3 text-center text-xs text-[#B81104]">{messagesError}</p> : null}
            {communicationLoaded && !messagesLoading && !messagesError && messages.length === 0 ? <p className="py-6 text-center text-xs text-[#6E645D]">{t('No messages yet. Start the conversation below.', 'No messages yet. Start the conversation below.')}</p> : null}
            {messages.map((m) => {
              const isMine = m.senderId ? m.senderId === account.id : m.senderRole === role;
              return (
                <div
                  key={m.id}
                  className={`flex ${isMine ? 'justify-end' : 'justify-start'} ${m.replyToId ? 'ms-4' : ''}`}
                >
                  <div
                    className={`max-w-md rounded-2xl px-4 py-2.5 text-sm space-y-1.5 ${
                      isMine
                        ? 'bg-[#B81104] text-[#FFFACD]'
                        : 'bg-[#FDFBF7] border border-[#E5DCCF] text-[#1A1715]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 text-[11px] opacity-85 font-bold">
                      <span>
                        {m.sender} · {m.senderRole}
                      </span>
                      <span className="tabular-nums">{m.time}</span>
                    </div>
                    {m.replyToId ? <div className={`rounded-lg px-2.5 py-1.5 text-[10px] border ${isMine ? 'border-white/20 bg-white/10' : 'border-[#E9DBA9] bg-[#FFFACD]/70'}`}><span className="font-bold">{t('Replying to', 'ردًا على')} {m.replyToSender || t('message', 'رسالة')}</span><p className="mt-0.5 line-clamp-2 opacity-90">{m.replyToBody || t('Original message unavailable', 'الرسالة الأصلية غير متاحة')}</p></div> : null}
                    {m.contextTag ? (
                      <div
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          isMine
                            ? 'bg-white/15 text-[#FFFACD]'
                            : 'bg-[#FFFACD] border border-[#E9DBA9] text-[#960D03]'
                        }`}
                      >
                        <Paperclip className="w-3 h-3" aria-hidden="true" />
                        <span>{m.contextTag}</span>
                      </div>
                    ) : null}
                    <p className="leading-relaxed whitespace-pre-wrap">{m.text}</p>
                    {communicationLoaded ? <div className="flex flex-wrap items-center gap-1 pt-1">
                      {['👍', '❤️', '😂', '🎉', '😮', '🙏'].map((emoji) => {
                        const reaction = (m.reactions || []).find((item) => item.emoji === emoji);
                        return <button key={emoji} type="button" disabled={reactingMessage === m.id} onClick={() => toggleMessageReaction(m, emoji)} aria-label={`${emoji} ${reaction?.count || 0}`} aria-pressed={Boolean(reaction?.reacted)} className={`rounded-full border px-2 py-1 text-[10px] disabled:opacity-50 ${reaction?.reacted ? 'border-[#E9DBA9] bg-[#FFFACD] text-[#960D03]' : isMine ? 'border-white/20 bg-white/10 text-[#FFFACD]' : 'border-[#E5DCCF] bg-white text-[#302521]'}`}>{emoji}{reaction?.count ? ` ${reaction.count}` : ''}</button>;
                      })}
                      <button type="button" onClick={() => setReplyTarget(m)} className={`rounded-full px-2 py-1 text-[10px] font-semibold underline ${isMine ? 'text-[#FFFACD]/90' : 'text-[#6E645D]'}`}>{t('Reply', 'رد')}{messages.filter((item) => item.replyToId === m.id).length ? ` · ${messages.filter((item) => item.replyToId === m.id).length}` : ''}</button>
                    </div> : null}
                    {currentChannel?.kind === 'group' && groupModerator ? (
                      <button type="button" disabled={Boolean(pinningMessage)} onClick={() => setPinnedAnnouncement(currentChannel.pinned_message_id === m.id ? null : m.id)} className="inline-flex items-center gap-1 pt-1 text-[10px] font-semibold underline underline-offset-2 opacity-90 disabled:opacity-50">
                        <Pin className="w-3 h-3" aria-hidden="true" />
                        {currentChannel.pinned_message_id === m.id ? t('Unpin announcement', 'Unpin announcement') : t('Pin as announcement', 'Pin as announcement')}
                      </button>
                    ) : null}
                    {!isMine && communicationLoaded ? (
                      <div className="pt-1">
                        {reportingMessage === m.id ? (
                          <form onSubmit={(event) => { event.preventDefault(); submitMessageReport(m.id); }} className="space-y-2">
                            <label className="block text-[10px] font-bold">{t('Reason for report', 'Reason for report')}</label>
                            <select value={reportReason} onChange={(event) => setReportReason(event.target.value)} className="w-full rounded-lg border border-[#E5DCCF] bg-white px-2 py-1.5 text-xs text-[#302521]">
                              <option value="Harassment">{t('Harassment or bullying', 'Harassment or bullying')}</option>
                              <option value="Spam">{t('Spam or unwanted content', 'Spam or unwanted content')}</option>
                              <option value="Threats">{t('Threats or unsafe content', 'Threats or unsafe content')}</option>
                              <option value="Privacy">{t('Privacy concern', 'Privacy concern')}</option>
                              <option value="Other">{t('Other', 'Other')}</option>
                            </select>
                            <div className="flex gap-2">
                              <button type="submit" disabled={reportSubmitting} className="rounded-lg bg-[#B81104] px-2.5 py-1 text-[10px] font-bold text-white disabled:opacity-50">{reportSubmitting ? t('Submitting?', 'Submitting?') : t('Submit report', 'Submit report')}</button>
                              <button type="button" onClick={() => setReportingMessage(null)} className="rounded-lg border border-[#E5DCCF] px-2.5 py-1 text-[10px] font-bold">{t('Cancel', 'Cancel')}</button>
                            </div>
                          </form>
                        ) : (
                          <button type="button" onClick={() => { setReportingMessage(m.id); setReportReason('Harassment'); }} className={`text-[10px] font-semibold underline underline-offset-2 ${isMine ? 'text-[#FFFACD]/80' : 'text-[#6E645D]'}`}>{t('Report message', 'Report message')}</button>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[#EFE7DA] space-y-2.5">
            {replyTarget ? <div className="flex items-start justify-between gap-3 rounded-xl border border-[#E9DBA9] bg-[#FFFACD]/60 p-2.5"><div className="min-w-0"><p className="text-[10px] font-extrabold text-[#960D03]">{t('Replying to', 'ردًا على')} {replyTarget.sender}</p><p className="truncate text-xs text-[#302521]">{replyTarget.text}</p></div><button type="button" onClick={() => setReplyTarget(null)} className="shrink-0 text-[10px] font-bold text-[#960D03] underline">{t('Cancel', 'إلغاء')}</button></div> : null}
            {/* Role-specific quick replies */}
            <div className="flex flex-wrap gap-1.5">
              {quickReplies.map((reply) => (
                <button
                  key={reply}
                  type="button"
                  onClick={() => setDraft(reply)}
                  className="rounded-full border border-[#E9DBA9] bg-[#FFFACD]/60 px-3 py-1 text-[11px] font-semibold text-[#302521] hover:bg-[#FFFACD] text-start transition"
                >
                  {reply}
                </button>
              ))}
            </div>

            <form onSubmit={handleSend} className="flex flex-wrap sm:flex-nowrap gap-2">
              <div className="flex items-center gap-1.5 rounded-2xl border border-[#E5DCCF] bg-[#FCFBF6] px-2.5 py-2 shrink-0">
                <Paperclip className="w-3.5 h-3.5 text-[#B81104]" aria-hidden="true" />
                <select
                  aria-label={t('Attach academic context tag', 'إرفاق إشارة أكاديمية')}
                  value={contextTag}
                  onChange={(e) => setContextTag(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-[#302521] focus:outline-none max-w-[175px]"
                >
                  {contextTagOptions.map((opt) => (
                    <option key={opt.label} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                maxLength={1000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                aria-label={t('Write a message', 'اكتب رسالة')}
                placeholder={
                  isAdminOrStaff
                    ? t(`Reply as ${profile.name}...`, `اكتب ردك باسم ${profile.nameAr || profile.name}...`)
                    : t(`Write a message as ${profile.name}...`, `اكتب رسالتك باسم ${profile.nameAr || profile.name}...`)
                }
                className="flex-1 min-w-[180px] rounded-2xl border border-[#E5DCCF] bg-white px-4 py-2.5 text-sm text-[#1A1715]"
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending || !communicationLoaded || messagesLoading}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#B81104] text-[#FFFACD] text-sm font-bold hover:bg-[#960D03]"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>{t('Send', 'إرسال')}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}

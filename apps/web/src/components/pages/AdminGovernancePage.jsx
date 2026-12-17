import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  Download,
  FileText,
  History,
  Lock,
  Megaphone,
  Plus,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useCohort } from '../../context/CohortContext';
import { StatusBadge } from '../common/StatusBadge';
import { AdminSlideOver } from '../admin/AdminSlideOver';
import { downloadSafeCsv } from '../../utils/exportCsv';

const ADMIN_ASSIGNEES = ['Dr. Elena Vance', 'Mr. Tarek Mansour', 'Dr. Leila Hassan'];

export function AdminGovernancePage() {
  const { lang, t, data, setData, showToast, logAudit, updatePetitionStatus } = useCohort();
  const [activeTab, setActiveTab] = useState('requests');

  // Tab 1: Requests & Petitions Queue
  const [queueFilter, setQueueFilter] = useState('All');
  const [selectedCase, setSelectedCase] = useState(null); // { kind: 'petition'|'ticket', id }
  const [internalNoteInput, setInternalNoteInput] = useState('');
  const [pendingAction, setPendingAction] = useState(null); // { status, label }

  // Tab 2: Announcements & Regulations
  const [annTitle, setAnnTitle] = useState('');
  const [annTitleAr, setAnnTitleAr] = useState('');
  const [annAudience, setAnnAudience] = useState('All Campus');
  const [annBody, setAnnBody] = useState('');
  const [annEmergency, setAnnEmergency] = useState(false);

  const [regDrawerOpen, setRegDrawerOpen] = useState(false);
  const [regCode, setRegCode] = useState('REG-05');
  const [regTitle, setRegTitle] = useState('');
  const [regTitleAr, setRegTitleAr] = useState('');
  const [regCategory, setRegCategory] = useState('Academic Policy');
  const [regVersion, setRegVersion] = useState('v1.0');
  const [regSummary, setRegSummary] = useState('');

  // Tab 4: Audit Log filter
  const [auditQuery, setAuditQuery] = useState('');

  const petitions = useMemo(() => data.petitions || [], [data.petitions]);
  const tickets = useMemo(() => data.supportTickets || [], [data.supportTickets]);
  const regulations = useMemo(() => data.regulations || [], [data.regulations]);
  const aiGov = useMemo(() => data.aiGovernance || {}, [data.aiGovernance]);
  const auditLog = useMemo(() => data.auditLog || [], [data.auditLog]);

  const unifiedQueue = useMemo(() => {
    const petRows = petitions.map((p) => ({
      id: p.id,
      kind: 'petition',
      code: p.id.toUpperCase(),
      title: lang === 'ar' ? p.typeAr || p.type : p.type,
      requester: lang === 'ar' ? p.studentAr || p.student : p.student,
      requesterRole: 'Student',
      detail: p.detail,
      status: p.status,
      date: p.date || '2026-11-14',
      priority: p.type?.includes('Medical') ? 'High' : 'Normal',
      assignedTo: p.assignedTo || 'Dr. Leila Hassan',
      internalNotes: p.internalNotes || [],
    }));
    const tkRows = tickets.map((tk) => ({
      id: tk.id,
      kind: 'ticket',
      code: tk.id.toUpperCase(),
      title: lang === 'ar' && tk.subjectAr ? tk.subjectAr : tk.subject,
      requester: tk.requesterName || 'Campus User',
      requesterRole: tk.requesterRole || 'Student',
      detail: tk.details || tk.category,
      status: tk.status,
      date: tk.date || '2026-11-14',
      priority: tk.priority || 'Normal',
      assignedTo: tk.assignedTo || 'Mr. Tarek Mansour',
      internalNotes: tk.internalNotes || [],
    }));
    const all = [...petRows, ...tkRows];
    if (queueFilter === 'All') return all;
    if (queueFilter === 'Pending') {
      return all.filter((item) => !['Approved', 'Rejected', 'Resolved'].includes(item.status));
    }
    if (queueFilter === 'Completed') {
      return all.filter((item) => ['Approved', 'Rejected', 'Resolved'].includes(item.status));
    }
    return all.filter((item) => item.kind === queueFilter);
  }, [lang, petitions, queueFilter, tickets]);

  const activeCase = useMemo(() => {
    if (!selectedCase) return null;
    return unifiedQueue.find((c) => c.kind === selectedCase.kind && c.id === selectedCase.id) || null;
  }, [selectedCase, unifiedQueue]);

  const openCaseDrawer = (item) => {
    setSelectedCase({ kind: item.kind, id: item.id });
    setInternalNoteInput('');
    setPendingAction(null);
  };

  const handleSaveInternalNote = (e) => {
    e.preventDefault();
    if (!activeCase || !internalNoteInput.trim()) return;
    const noteText = `${internalNoteInput.trim()} (${new Date().toISOString().slice(0, 10)})`;
    if (activeCase.kind === 'petition') {
      setData((prev) => ({
        ...prev,
        petitions: prev.petitions.map((p) =>
          p.id === activeCase.id
            ? { ...p, internalNotes: [...(p.internalNotes || []), noteText] }
            : p
        ),
      }));
    } else {
      setData((prev) => ({
        ...prev,
        supportTickets: prev.supportTickets.map((tk) =>
          tk.id === activeCase.id
            ? { ...tk, internalNotes: [...(tk.internalNotes || []), noteText] }
            : tk
        ),
      }));
    }
    logAudit('Internal Note Added', activeCase.code, internalNoteInput.trim());
    setInternalNoteInput('');
    showToast(t('Private staff note added to dossier.', 'تمت إضافة الملاحظة الداخلية الخاصة بالملف.'));
  };

  const handleAssignOwner = (nextOwner) => {
    if (!activeCase) return;
    if (activeCase.kind === 'petition') {
      setData((prev) => ({
        ...prev,
        petitions: prev.petitions.map((p) =>
          p.id === activeCase.id ? { ...p, assignedTo: nextOwner } : p
        ),
      }));
    } else {
      setData((prev) => ({
        ...prev,
        supportTickets: prev.supportTickets.map((tk) =>
          tk.id === activeCase.id ? { ...tk, assignedTo: nextOwner } : tk
        ),
      }));
    }
    logAudit('Case Assigned', activeCase.code, `Assigned owner to ${nextOwner}.`);
    showToast(t(`Assigned to ${nextOwner}.`, `تم إسناد الطلب إلى ${nextOwner}.`));
  };

  const handleConfirmDecision = () => {
    if (!activeCase || !pendingAction) return;
    const nextStatus = pendingAction.status;
    if (activeCase.kind === 'petition') {
      updatePetitionStatus(activeCase.id, nextStatus, {
        resolutionNote: `Registrar decision: ${nextStatus}`,
      });
    } else {
      setData((prev) => ({
        ...prev,
        supportTickets: prev.supportTickets.map((tk) =>
          tk.id === activeCase.id ? { ...tk, status: nextStatus } : tk
        ),
      }));
      logAudit(`Ticket ${nextStatus}`, activeCase.code, `Updated support ticket status to ${nextStatus}.`);
      showToast(t(`Support ticket marked as ${nextStatus}.`, `تم تحديث التذكرة إلى ${nextStatus}.`));
    }
    setPendingAction(null);
  };

  const handlePublishAnnouncement = (e) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) {
      showToast(t('Enter headline and message body.', 'أدخل عنوان التعميم ونص الرسالة.'));
      return;
    }
    const headline = annEmergency ? `[EMERGENCY] ${annTitle.trim()}` : annTitle.trim();
    const headlineAr = annEmergency
      ? `[عاجل] ${annTitleAr.trim() || annTitle.trim()}`
      : annTitleAr.trim() || annTitle.trim();
    const annItem = {
      id: `ann-${Date.now()}`,
      title: headline,
      titleAr: headlineAr,
      audience: annAudience,
      course: annAudience === 'All Campus' ? 'Academic Affairs & Registrar' : annAudience,
      date: new Date().toISOString().slice(0, 10),
      body: annBody.trim(),
    };
    const forRole =
      annAudience === 'Student'
        ? 'Student'
        : annAudience === 'Academic Staff'
          ? 'Academic Staff'
          : 'All';
    const notifItem = {
      id: `not-${Date.now()}`,
      forRole,
      prefKey: 'announcements',
      category: 'announcements',
      title: headline,
      titleAr: headlineAr,
      detail: `${annAudience} · ${annBody.trim().slice(0, 100)}`,
      detailAr: `${annAudience} · ${annBody.trim().slice(0, 100)}`,
      page: 'dashboard',
      read: false,
      time: 'Just now',
      timeAr: 'الآن',
    };
    setData((prev) => ({
      ...prev,
      announcements: [annItem, ...(prev.announcements || [])],
      notifications: [notifItem, ...(prev.notifications || [])],
    }));
    logAudit(annEmergency ? 'Emergency Alert Issued' : 'Broadcast Published', annAudience, headline);
    setAnnTitle('');
    setAnnTitleAr('');
    setAnnBody('');
    setAnnEmergency(false);
    showToast(t('Announcement published to targeted feeds.', 'تم نشر التعميم للإشعارات المستهدفة.'));
  };

  const handleToggleRagIndex = (regId) => {
    const reg = regulations.find((r) => r.id === regId);
    const nextIndexed = !reg?.ragIndexed;
    setData((prev) => ({
      ...prev,
      regulations: prev.regulations.map((r) =>
        r.id === regId ? { ...r, ragIndexed: nextIndexed } : r
      ),
    }));
    logAudit(
      nextIndexed ? 'Regulation Indexed for AI' : 'Regulation Removed from AI Index',
      reg?.code || regId,
      reg?.title || ''
    );
    showToast(
      nextIndexed
        ? t(`${reg?.code} synced into AI Assistant corpus.`, `تمت فهرسة ${reg?.code} في قاعدة المساعد الذكي.`)
        : t(`${reg?.code} paused from AI Assistant citations.`, `تم إيقاف استشهاد المساعد الذكي بـ ${reg?.code}.`)
    );
  };

  const handleAddRegulation = (e) => {
    e.preventDefault();
    if (!regTitle.trim() || !regSummary.trim()) return;
    const item = {
      id: `regu-${Date.now()}`,
      code: regCode.trim().toUpperCase(),
      title: regTitle.trim(),
      titleAr: regTitleAr.trim() || regTitle.trim(),
      category: regCategory,
      version: regVersion.trim() || 'v1.0',
      effectiveDate: new Date().toISOString().slice(0, 10),
      status: 'Published',
      ragIndexed: true,
      summary: regSummary.trim(),
      summaryAr: regSummary.trim(),
    };
    setData((prev) => ({
      ...prev,
      regulations: [item, ...(prev.regulations || [])],
    }));
    logAudit('Regulation Published', `${item.code} (${item.version})`, item.title);
    setRegDrawerOpen(false);
    setRegTitle('');
    setRegTitleAr('');
    setRegSummary('');
    showToast(t(`Published ${item.code} and indexed for AI.`, `تم نشر ${item.code} وفهرسته للمساعد الذكي.`));
  };

  const updateAiGov = (patch, auditAction) => {
    setData((prev) => ({
      ...prev,
      aiGovernance: {
        ...(prev.aiGovernance || {}),
        ...patch,
      },
    }));
    logAudit(auditAction, 'Cohort AI Policy', JSON.stringify(patch));
    showToast(t('AI governance policy updated live.', 'تم تحديث سياسة الذكاء الاصطناعي وتطبيقها فوراً.'));
  };

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return auditLog;
    return auditLog.filter((a) =>
      `${a.actor} ${a.action} ${a.target} ${a.detail}`.toLowerCase().includes(q)
    );
  }, [auditLog, auditQuery]);

  const budgetPct = aiGov.monthlyBudgetUsd
    ? Math.min(100, Math.round(((Number(aiGov.monthlySpendUsd) || 0) / Number(aiGov.monthlyBudgetUsd)) * 100))
    : 0;

  return (
    <section className="page-enter space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-bold tracking-widest text-[#6E645D] uppercase">
            {t('INSTITUTIONAL GOVERNANCE HUB', 'مركز الحوكمة والسياسات الجامعية')}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#302521] sm:text-3xl">
            {t('Petitions, Regulations, AI Guardrails & Audit', 'الالتماسات واللوائح وضوابط الذكاء الاصطناعي والتدقيق')}
          </h1>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label={t('Governance workspaces', 'أقسام الحوكمة')}
        className="flex flex-wrap gap-2 rounded-2xl border border-[#E8E3D9] bg-white p-2"
      >
        {[
          { id: 'requests', label: t('Requests & Petitions', 'الالتماسات والتذاكر'), count: unifiedQueue.length, Icon: FileText },
          { id: 'regulations', label: t('Broadcasts & Regulations', 'التعميمات واللوائح'), count: regulations.length, Icon: Megaphone },
          { id: 'ai', label: t('AI Governance & Quotas', 'حوكمة الذكاء الاصطناعي'), Icon: Sparkles },
          { id: 'audit', label: t('Audit Log', 'سجل التدقيق'), count: auditLog.length, Icon: History },
        ].map((tab) => {
          const Icon = tab.Icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition sm:text-sm ${
                active
                  ? 'bg-[#B81104] text-[#FFFACD]'
                  : 'text-[#6E645D] hover:bg-[#FFF9E4] hover:text-[#B81104]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.count !== undefined ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${
                    active ? 'bg-white/20 text-[#FFFACD]' : 'bg-[#FCFBF6] text-[#302521]'
                  }`}
                >
                  {tab.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* TAB 1: REQUESTS & PETITIONS QUEUE */}
      {activeTab === 'requests' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'All', label: t('All Queue', 'الكل') },
              { id: 'Pending', label: t('Pending Review', 'قيد الانتظار') },
              { id: 'petition', label: t('Academic Petitions', 'الالتماسات الأكاديمية') },
              { id: 'ticket', label: t('Support Tickets', 'تذاكر الدعم') },
              { id: 'Completed', label: t('Closed / Resolved', 'مغلقة / منتهية') },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={queueFilter === f.id}
                onClick={() => setQueueFilter(f.id)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                  queueFilter === f.id
                    ? 'border-[#B81104] bg-[#B81104] text-[#FFFACD]'
                    : 'border-[#E8E3D9] bg-white text-[#6E645D] hover:text-[#302521]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="cohort-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs sm:text-sm">
                <thead>
                  <tr className="h-[44px] border-b border-[#E8E3D9] bg-[#FCFBF6] text-[11px] font-bold text-[#6E645D]">
                    <th className="px-4 text-start">{t('Case & Requester', 'الطلب ومقدمه')}</th>
                    <th className="px-3 text-start">{t('Type', 'النوع')}</th>
                    <th className="px-3 text-start">{t('Assigned To', 'المسؤول')}</th>
                    <th className="px-3 text-start">{t('Status', 'الحالة')}</th>
                    <th className="px-4 text-end">{t('Dossier', 'الملف')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E3D9]">
                  {unifiedQueue.map((item) => (
                    <tr key={`${item.kind}-${item.id}`} className="h-[52px] hover:bg-[#FCFBF6]">
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-[#302521]">{item.title}</div>
                        <div className="text-[11px] text-[#6E645D]">
                          {item.requester} ({item.requesterRole}) · {item.date}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded bg-[#FFFACD] px-2 py-0.5 text-[10px] font-bold text-[#960D03]">
                          {item.kind === 'petition' ? t('Petition', 'التماس') : t('Ticket', 'تذكرة')}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[#302521]">{item.assignedTo}</td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-2.5 text-end">
                        <button
                          type="button"
                          onClick={() => openCaseDrawer(item)}
                          className="min-h-[34px] rounded-lg border border-[#E8E3D9] bg-white px-3 py-1 text-xs font-bold text-[#B81104] hover:border-[#B81104]"
                        >
                          {t('Inspect Dossier', 'فتح الملف')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 2: ANNOUNCEMENTS & REGULATIONS */}
      {activeTab === 'regulations' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form onSubmit={handlePublishAnnouncement} className="cohort-card p-5 space-y-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-[#B81104]" aria-hidden="true" />
                <h2 className="text-base font-extrabold text-[#302521]">
                  {t('Targeted Broadcast Composer', 'إرسال تعميم أو تنبيه مستهدف')}
                </h2>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#9E1C0E]">
                <input
                  type="checkbox"
                  checked={annEmergency}
                  onChange={(e) => setAnnEmergency(e.target.checked)}
                  className="h-4 w-4 accent-[#B81104]"
                />
                <span>{t('Emergency Alert', 'تنبيه طارئ')}</span>
              </label>
            </div>
            <div>
              <label htmlFor="gov-ann-aud" className="block text-xs font-bold text-[#6E645D] mb-1">
                {t('Audience Scope', 'الفئة المستهدفة')}
              </label>
              <select
                id="gov-ann-aud"
                value={annAudience}
                onChange={(e) => setAnnAudience(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] px-3 text-xs font-bold"
              >
                <option value="All Campus">{t('All Campus (Students & Staff)', 'جميع منسوبي الجامعة')}</option>
                <option value="Student">{t('Students Only', 'الطلاب فقط')}</option>
                <option value="Academic Staff">{t('Academic Staff Only', 'هيئة التدريس فقط')}</option>
              </select>
            </div>
            <input
              type="text"
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder={t('Headline (EN)', 'العنوان (إنجليزي)')}
              className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
            />
            <input
              type="text"
              value={annTitleAr}
              onChange={(e) => setAnnTitleAr(e.target.value)}
              placeholder={t('Headline (AR optional)', 'العنوان (عربي - اختياري)')}
              className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
            />
            <textarea
              rows={3}
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              placeholder={t('Official announcement text and effective instructions...', 'نص التعميم الرسمي والتعليمات...')}
              className="w-full rounded-xl border border-[#E8E3D9] bg-white p-3 text-xs"
            />
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03]"
            >
              {t('Publish & Notify Target Roles', 'نشر التعميم وإرسال التنبيهات')}
            </button>
          </form>

          <div className="cohort-card p-5 space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpenCheck className="h-5 w-5 text-[#B81104]" aria-hidden="true" />
                <h2 className="text-base font-extrabold text-[#302521]">
                  {t('Versioned University Regulations & AI Corpus', 'اللوائح الجامعية وفهرس المساعد الذكي')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRegDrawerOpen(true)}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#FFFACD] border border-[#E9DBA9] px-3 py-1.5 text-xs font-bold text-[#960D03]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('Publish Regulation', 'إصدار لائحة')}</span>
              </button>
            </div>
            <div className="space-y-3">
              {regulations.map((reg) => (
                <div
                  key={reg.id}
                  className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#B81104] px-2 py-0.5 text-[10px] font-bold text-[#FFFACD]">
                        {reg.code} · {reg.version}
                      </span>
                      <h3 className="text-sm font-bold text-[#302521]">
                        {lang === 'ar' ? reg.titleAr : reg.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(reg.ragIndexed)}
                      onClick={() => handleToggleRagIndex(reg.id)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                        reg.ragIndexed
                          ? 'border-[#16845B]/40 bg-[#E8F5EC] text-[#16845B]'
                          : 'border-[#E8E3D9] bg-white text-[#6E645D]'
                      }`}
                    >
                      {reg.ragIndexed
                        ? t('✓ Indexed for AI Assistant', '✓ مفهرسة للمساعد الذكي')
                        : t('Paused from AI', 'موقوفة عن الذكاء')}
                    </button>
                  </div>
                  <p className="text-xs text-[#6E645D]">
                    {lang === 'ar' ? reg.summaryAr || reg.summary : reg.summary}
                  </p>
                  <p className="text-[11px] text-[#6E645D] tabular-nums">
                    {t('Effective:', 'تاريخ السريان:')} {reg.effectiveDate} · {reg.category}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 3: AI GOVERNANCE & QUOTAS */}
      {activeTab === 'ai' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="cohort-card p-6 space-y-4 lg:col-span-7">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#B81104]" aria-hidden="true" />
              <h2 className="text-base font-extrabold text-[#302521]">
                {t('Role-Scoped AI Feature Controls', 'ضوابط الذكاء الاصطناعي حسب الدور')}
              </h2>
            </div>

            <div className="divide-y divide-[#E8E3D9]">
              {[
                {
                  key: 'studentAssistantEnabled',
                  title: t('Student Study AI Assistant', 'مساعد الدراسة الذكي للطلاب'),
                  desc: t('Allows students to query course materials, deadlines, and indexed regulations.', 'يتيح للطلاب الاستعلام عن المواد والمواعيد واللوائح المفهرسة.'),
                },
                {
                  key: 'examWindowLock',
                  title: t('Exam-Window AI Lock (Live)', 'إغلاق المساعد الذكي أثناء فترة الامتحانات'),
                  desc: t('Immediately locks Student AI Assistant submission during active examinations.', 'يُغلق إرسال الأسئلة في مساعد الطالب فورًا خلال فترات الامتحانات.'),
                },
                {
                  key: 'staffGradingHitl',
                  title: t('Mandatory Human Review for Staff Grading', 'إلزام المراجعة البشرية لتصحيح هيئة التدريس'),
                  desc: t('Ensures all written assessment scores require instructor confirmation before publication.', 'يُلزم اعتماد عضو هيئة التدريس لجميع الدرجات المقالية قبل النشر.'),
                },
                {
                  key: 'adminExecutiveAiEnabled',
                  title: t('Admin Executive AI Insights', 'المساعد التنفيذي للإدارة الجامعية'),
                  desc: t('Enables aggregate-only capacity, petition, and quota Q&A in Executive AI.', 'يفعل الاستعلامات التحليلية المجمعة للإدارة دون كشف محادثات خاصة.'),
                },
              ].map((item) => {
                const checked = Boolean(aiGov[item.key]);
                const inputId = `aigov-${item.key}`;
                const descId = `aigov-${item.key}-desc`;
                return (
                  <div key={item.key} className="flex items-start justify-between gap-4 py-4 first:pt-1 last:pb-1">
                    <div>
                      <label htmlFor={inputId} className="block cursor-pointer text-sm font-bold text-[#302521]">
                        {item.title}
                      </label>
                      <span id={descId} className="mt-0.5 block text-xs text-[#6E645D]">
                        {item.desc}
                      </span>
                    </div>
                    <input
                      id={inputId}
                      type="checkbox"
                      role="switch"
                      aria-checked={checked}
                      aria-describedby={descId}
                      checked={checked}
                      onChange={(e) =>
                        updateAiGov({ [item.key]: e.target.checked }, `AI Toggle: ${item.key}`)
                      }
                      className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-[#B81104]"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="cohort-card p-6 space-y-5 lg:col-span-5">
            <div>
              <h2 className="text-base font-extrabold text-[#302521]">
                {t('Monthly Budget & Disclosure Banner', 'الميزانية الشهرية ونص الإفصاح')}
              </h2>
              <p className="text-xs text-[#6E645D] mt-1 tabular-nums">
                ${aiGov.monthlySpendUsd || 0} / ${aiGov.monthlyBudgetUsd || 1200} USD ({budgetPct}%){' '}
                · {aiGov.tokenUsedMillions || 14.8}M / {aiGov.tokenLimitMillions || 25}M tokens
              </p>
              <div
                role="progressbar"
                aria-valuenow={budgetPct}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#EFECE5]"
              >
                <div className="h-full rounded-full bg-[#16845B]" style={{ width: `${budgetPct}%` }} />
              </div>
            </div>

            <div>
              <label htmlFor="ai-budget-input" className="block text-xs font-bold text-[#6E645D] mb-1">
                {t('Monthly Spend Cap (USD)', 'سقف الإنفاق الشهري (دولار)')}
              </label>
              <input
                id="ai-budget-input"
                type="number"
                min={200}
                max={10000}
                value={aiGov.monthlyBudgetUsd || 1200}
                onChange={(e) =>
                  updateAiGov({ monthlyBudgetUsd: Math.max(200, Number(e.target.value) || 1200) }, 'Budget Cap Adjusted')
                }
                className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] px-3 text-xs font-bold tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="ai-disclosure-en" className="block text-xs font-bold text-[#6E645D] mb-1">
                {t('Student AI Disclosure Notice (EN)', 'نص الإفصاح للطلاب (إنجليزي)')}
              </label>
              <textarea
                id="ai-disclosure-en"
                rows={3}
                defaultValue={aiGov.disclosureText || ''}
                onBlur={(e) => updateAiGov({ disclosureText: e.target.value.trim() }, 'Disclosure Notice Updated')}
                className="w-full rounded-xl border border-[#E8E3D9] bg-white p-3 text-xs text-[#302521]"
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 4: AUDIT LOG */}
      {activeTab === 'audit' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="search"
              value={auditQuery}
              onChange={(e) => setAuditQuery(e.target.value)}
              placeholder={t('Filter audit trail by actor, action or target...', 'ابحث في سجل التدقيق...')}
              aria-label={t('Filter audit log', 'تصفية سجل التدقيق')}
              className="w-full sm:w-80 min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
            />
            <button
              type="button"
              onClick={() =>
                downloadSafeCsv(
                  'cohort-audit-log.csv',
                  ['Timestamp', 'Actor', 'Role', 'Action', 'Target', 'Detail'],
                  filteredAudit.map((a) => [a.at, a.actor, a.role, a.action, a.target, a.detail])
                )
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E8E3D9] bg-white px-3.5 py-2 text-xs font-bold text-[#302521] hover:border-[#B81104]"
            >
              <Download className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
              <span>{t('Export Audit CSV', 'تصدير سجل التدقيق')}</span>
            </button>
          </div>

          <div className="cohort-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs sm:text-sm">
                <thead>
                  <tr className="h-[44px] border-b border-[#E8E3D9] bg-[#FCFBF6] text-[11px] font-bold text-[#6E645D]">
                    <th className="px-4 text-start">{t('Timestamp', 'التوقيت')}</th>
                    <th className="px-3 text-start">{t('Actor', 'المنفذ')}</th>
                    <th className="px-3 text-start">{t('Action', 'الإجراء')}</th>
                    <th className="px-3 text-start">{t('Target', 'الهدف')}</th>
                    <th className="px-4 text-start">{t('Detail', 'التفاصيل')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E3D9]">
                  {filteredAudit.map((entry) => (
                    <tr key={entry.id} className="h-[52px] hover:bg-[#FCFBF6]">
                      <td className="px-4 py-2.5 text-xs tabular-nums text-[#6E645D] whitespace-nowrap">
                        {entry.at}
                      </td>
                      <td className="px-3 py-2.5 font-bold text-[#302521]">{entry.actor}</td>
                      <td className="px-3 py-2.5">
                        <span className="rounded bg-[#FFFACD] px-2 py-0.5 text-[10px] font-bold text-[#960D03]">
                          {entry.action}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-[#302521]">{entry.target}</td>
                      <td className="px-4 py-2.5 text-xs text-[#6E645D]">{entry.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* SLIDE-OVER DOSSIER INSPECTOR */}
      <AdminSlideOver
        open={Boolean(activeCase)}
        onClose={() => setSelectedCase(null)}
        title={activeCase ? `${activeCase.code} · ${activeCase.title}` : ''}
        subtitle={
          activeCase ? `${activeCase.requester} (${activeCase.requesterRole}) · ${activeCase.date}` : ''
        }
        badgeStatus={activeCase?.status}
      >
        {activeCase ? (
          <div className="space-y-4">
            <div className="cohort-card p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase text-[#6E645D]">
                {t('Submission Details', 'تفاصيل الطلب')}
              </p>
              <p className="text-xs leading-relaxed text-[#302521]">{activeCase.detail}</p>
            </div>

            <div className="cohort-card p-4 space-y-2">
              <label htmlFor="case-owner" className="block text-xs font-bold text-[#6E645D]">
                {t('Assigned Owner / Reviewer', 'المسؤول المعين')}
              </label>
              <select
                id="case-owner"
                value={activeCase.assignedTo}
                onChange={(e) => handleAssignOwner(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] px-3 text-xs font-bold"
              >
                {ADMIN_ASSIGNEES.map((person) => (
                  <option key={person} value={person}>
                    {person}
                  </option>
                ))}
              </select>
            </div>

            <div className="cohort-card p-4 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#960D03]">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('Private Staff-Only Internal Notes', 'ملاحظات إدارية داخلية (مخفية عن الطلاب)')}</span>
              </div>
              {(activeCase.internalNotes || []).length === 0 ? (
                <p className="text-xs text-[#6E645D]">
                  {t('No internal notes recorded yet.', 'لا توجد ملاحظات داخلية مسجلة بعد.')}
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs text-[#302521]">
                  {activeCase.internalNotes.map((note, idx) => (
                    <li key={idx} className="rounded-lg bg-[#FFFACD]/60 border border-[#E9DBA9] px-3 py-2">
                      {note}
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={handleSaveInternalNote} className="flex gap-2">
                <input
                  type="text"
                  value={internalNoteInput}
                  onChange={(e) => setInternalNoteInput(e.target.value)}
                  placeholder={t('Add private administrative note...', 'أضف ملاحظة داخلية...')}
                  className="flex-1 min-h-[38px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#302521] px-3.5 py-1.5 text-xs font-bold text-[#FFFACD]"
                >
                  {t('Save', 'حفظ')}
                </button>
              </form>
            </div>

            <div className="cohort-card p-4 space-y-3">
              <p className="text-xs font-bold text-[#302521]">
                {t('Formal Resolution Action', 'قرار الإدارة الرسمي')}
              </p>
              <div className="flex flex-wrap gap-2">
                {(activeCase.kind === 'petition'
                  ? [
                      { status: 'Approved', label: t('Approve', 'اعتماد'), tone: 'bg-[#16845B] text-white' },
                      { status: 'Under Review', label: t('Request Info', 'طلب استيضاح'), tone: 'bg-[#FFFACD] text-[#960D03]' },
                      { status: 'Rejected', label: t('Reject', 'رفض'), tone: 'bg-[#FFE9E5] text-[#9E1C0E]' },
                    ]
                  : [
                      { status: 'Resolved', label: t('Mark Resolved', 'تم الحل'), tone: 'bg-[#16845B] text-white' },
                      { status: 'Escalated', label: t('Escalate', 'تصعيد'), tone: 'bg-[#FFE9E5] text-[#9E1C0E]' },
                      { status: 'Under Review', label: t('In Progress', 'قيد المراجعة'), tone: 'bg-[#FFFACD] text-[#960D03]' },
                    ]
                ).map((btn) => (
                  <button
                    key={btn.status}
                    type="button"
                    onClick={() => setPendingAction(btn)}
                    className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-bold ${btn.tone}`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>

              {pendingAction ? (
                <div className="rounded-xl border border-[#B81104]/30 bg-[#FFF0ED] p-3 space-y-2">
                  <p className="text-xs font-bold text-[#960D03]">
                    <AlertTriangle className="inline h-3.5 w-3.5 me-1" aria-hidden="true" />
                    {t(
                      `Confirm setting ${activeCase.code} to "${pendingAction.label}"? This logs an audit event.`,
                      `تأكيد تغيير حالة ${activeCase.code} إلى "${pendingAction.label}"؟ سيتم تسجيل القرار في سجل التدقيق.`
                    )}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleConfirmDecision}
                      className="rounded-lg bg-[#B81104] px-3 py-1.5 text-xs font-bold text-[#FFFACD]"
                    >
                      <CheckCircle2 className="inline h-3.5 w-3.5 me-1" aria-hidden="true" />
                      {t('Confirm Decision', 'تأكيد القرار')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingAction(null)}
                      className="rounded-lg border border-[#E8E3D9] bg-white px-3 py-1.5 text-xs font-bold text-[#6E645D]"
                    >
                      {t('Cancel', 'إلغاء')}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </AdminSlideOver>

      {/* SLIDE-OVER PUBLISH REGULATION */}
      <AdminSlideOver
        open={regDrawerOpen}
        onClose={() => setRegDrawerOpen(false)}
        title={t('Publish & Index University Regulation', 'نشر وفهرسة لائحة جامعية')}
      >
        <form onSubmit={handleAddRegulation} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              value={regCode}
              onChange={(e) => setRegCode(e.target.value)}
              placeholder="REG-05"
              className="min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs font-bold"
            />
            <input
              type="text"
              value={regVersion}
              onChange={(e) => setRegVersion(e.target.value)}
              placeholder="v1.0"
              className="min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs font-bold"
            />
          </div>
          <input
            type="text"
            value={regTitle}
            onChange={(e) => setRegTitle(e.target.value)}
            placeholder={t('Regulation Title (EN)', 'عنوان اللائحة (إنجليزي)')}
            className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
          />
          <input
            type="text"
            value={regTitleAr}
            onChange={(e) => setRegTitleAr(e.target.value)}
            placeholder={t('Regulation Title (AR)', 'عنوان اللائحة (عربي)')}
            className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
          />
          <input
            type="text"
            value={regCategory}
            onChange={(e) => setRegCategory(e.target.value)}
            placeholder={t('Category', 'التصنيف')}
            className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
          />
          <textarea
            rows={4}
            value={regSummary}
            onChange={(e) => setRegSummary(e.target.value)}
            placeholder={t('Official summary indexed by Cohort AI...', 'النص الرسمي للائحة المفهرس للمساعد الذكي...')}
            className="w-full rounded-xl border border-[#E8E3D9] bg-white p-3 text-xs"
          />
          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD]"
          >
            {t('Publish & Index in AI Corpus', 'نشر وفهرسة اللائحة')}
          </button>
        </form>
      </AdminSlideOver>
    </section>
  );
}

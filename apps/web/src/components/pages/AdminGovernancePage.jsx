import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { DEFAULT_AI_GOVERNANCE } from '../../lib/governanceDefaults';

const DEFAULT_GOVERNANCE = {
  aiGovernance: DEFAULT_AI_GOVERNANCE,
  regulations: [],
};

export function AdminGovernancePage() {
  const { lang, t, data, setData, showToast, logAudit, api } = useCohort();
  const [activeTab, setActiveTab] = useState('requests');
  const [tenantForm, setTenantForm] = useState(null);
  const [tenantLoading, setTenantLoading] = useState(false);
  const [tenantSaving, setTenantSaving] = useState(false);
  const [tenantError, setTenantError] = useState('');
  const [governanceState, setGovernanceState] = useState(DEFAULT_GOVERNANCE);
  const [governanceLoading, setGovernanceLoading] = useState(false);
  const [governanceError, setGovernanceError] = useState('');
  const [auditEntries, setAuditEntries] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);

  // Tab 1: Requests & Petitions Queue
  const [queueFilter, setQueueFilter] = useState('All');
  const [selectedCase, setSelectedCase] = useState(null); // { kind: 'petition'|'ticket', id }
  const [internalNoteInput, setInternalNoteInput] = useState('');
  const [publicReplyInput, setPublicReplyInput] = useState('');
  const [pendingAction, setPendingAction] = useState(null); // { status, label }
  const [liveTickets, setLiveTickets] = useState([]);
  const [livePetitions, setLivePetitions] = useState([]);
  const [petitionAssignees, setPetitionAssignees] = useState([]);
  const [canAssignPetitions, setCanAssignPetitions] = useState(false);
  const [petitionLoading, setPetitionLoading] = useState(false);
  const [petitionError, setPetitionError] = useState('');
  const [ticketAssignees, setTicketAssignees] = useState([]);
  const [canAssignTickets, setCanAssignTickets] = useState(false);
  const [ticketLoading, setTicketLoading] = useState(false);
  const [ticketError, setTicketError] = useState('');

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

  const petitions = useMemo(() => livePetitions, [livePetitions]);
  const tickets = useMemo(() => liveTickets, [liveTickets]);

  const loadAdminPetitions = useCallback(async () => {
    setPetitionLoading(true); setPetitionError('');
    try {
      const result = await api.adminPetitions();
      const typeLabels = { course_overload: 'Course Overload / Schedule Adjustment', grade_review: 'Grade Review Request', attendance_excuse: 'Attendance Excuse (Medical)', profile_correction: 'Profile Record Correction' };
      const typeLabelsAr = { course_overload: '\u062a\u0639\u062f\u064a\u0644 \u062c\u062f\u0648\u0644 / \u062a\u0633\u062c\u064a\u0644 \u0645\u0642\u0631\u0631', grade_review: '\u0637\u0644\u0628 \u0645\u0631\u0627\u062c\u0639\u0629 \u062f\u0631\u062c\u0629', attendance_excuse: '\u0639\u0630\u0631 \u063a\u064a\u0627\u0628 \u0637\u0628\u064a', profile_correction: '\u062a\u0635\u062d\u064a\u062d \u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0633\u062c\u0644 \u0627\u0644\u0623\u0643\u0627\u062f\u064a\u0645\u064a' };
      const statusLabels = { submitted: 'Submitted', under_review: 'Under Review', needs_information: 'Needs Information', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' };
      setLivePetitions((result.petitions || []).map((petition) => ({
        ...petition, type: typeLabels[petition.type] || petition.type, typeAr: typeLabelsAr[petition.type] || petition.type,
        status: statusLabels[petition.status] || petition.status, assignedTo: petition.assigneeName || 'Unassigned',
        assigneeId: petition.assignedTo, internalNotes: (petition.notes || []).map((note) => `${note.authorName} \u00b7 ${new Date(note.createdAt).toLocaleString()} \u00b7 ${note.body}`),
      })));
      setPetitionAssignees(result.assignees || []);
      setCanAssignPetitions(Boolean(result.canAssign));
    } catch (cause) { setPetitionError(cause?.message || t('Academic petitions could not be loaded.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u062a\u0645\u0627\u0633\u0627\u062a.')); }
    finally { setPetitionLoading(false); }
  }, [api, t]);

  const loadSupportTickets = useCallback(async () => {
    setTicketLoading(true); setTicketError('');
    try {
      const result = await api.adminSupportTickets();
      const statusLabels = { open: 'Open', in_progress: 'In Progress', waiting_on_requester: 'Waiting on Requester', escalated: 'Escalated', resolved: 'Resolved', closed: 'Closed' };
      setLiveTickets((result.tickets || []).map((ticket) => ({
        id: ticket.id, kind: 'ticket', subject: ticket.subject, requesterName: ticket.requesterName,
        requesterRole: 'Campus User', details: ticket.description, category: ticket.category,
        status: statusLabels[ticket.status] || ticket.status, date: ticket.createdAt?.slice(0, 10),
        priority: ticket.priority, assignedTo: ticket.assigneeName || 'Unassigned', assigneeId: ticket.assigneeId,
        departmentName: ticket.departmentName, slaDueAt: ticket.slaDueAt, escalationLevel: ticket.escalationLevel,
        publicComments: (ticket.comments || []).filter((comment) => !comment.isInternal),
        internalNotes: (ticket.comments || []).filter((comment) => comment.isInternal)
          .map((comment) => `${comment.authorName} \u00b7 ${new Date(comment.createdAt).toLocaleString()} \u00b7 ${comment.body}`),
      })));
      setTicketAssignees(result.assignees || []);
      setCanAssignTickets(Boolean(result.canAssign));
    } catch (cause) {
      setTicketError(cause?.message || t('Support tickets could not be loaded.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u062a\u0630\u0627\u0643\u0631 \u0627\u0644\u062f\u0639\u0645.'));
    } finally { setTicketLoading(false); }
  }, [api, t]);
  const loadGovernance = useCallback(async () => {
    setGovernanceLoading(true);
    setGovernanceError('');
    try {
      const result = await api.adminGovernance();
      const saved = result.governance || {};
      setGovernanceState({
        aiGovernance: { ...DEFAULT_GOVERNANCE.aiGovernance, ...(saved.aiGovernance || {}), adminExecutiveAiEnabled: false, staffGradingHitl: true },
        regulations: Array.isArray(saved.regulations) ? saved.regulations : [],
      });
    } catch (cause) {
      setGovernanceError(cause?.message || t('Governance settings could not be loaded.', 'تعذر تحميل إعدادات الحوكمة.'));
    } finally {
      setGovernanceLoading(false);
    }
  }, [api, t]);

  const loadAuditLog = useCallback(async () => {
    setAuditLoading(true);
    setGovernanceError('');
    try {
      const result = await api.adminAuditLog();
      setAuditEntries(result.entries || []);
    } catch (cause) {
      setGovernanceError(cause?.message || t('The institutional audit log could not be loaded.', 'تعذر تحميل سجل التدقيق المؤسسي.'));
    } finally {
      setAuditLoading(false);
    }
  }, [api, t]);

  useEffect(() => {
    if (activeTab === 'requests') { loadSupportTickets(); loadAdminPetitions(); }
    if (activeTab === 'regulations' || activeTab === 'ai') loadGovernance();
    if (activeTab === 'audit') loadAuditLog();
  }, [activeTab, loadSupportTickets, loadAdminPetitions, loadGovernance, loadAuditLog]);
  const regulations = governanceState.regulations || [];
  const aiGov = governanceState.aiGovernance || DEFAULT_GOVERNANCE.aiGovernance;
  const auditLog = auditEntries;

  const unifiedQueue = useMemo(() => {
    const petRows = petitions.map((p) => ({
      id: p.id,
      kind: 'petition',
      code: `P-${p.id.slice(0, 8).toUpperCase()}`,
      title: lang === 'ar' ? p.typeAr || p.type : p.type,
      requester: lang === 'ar' ? p.studentAr || p.student : p.student,
      requesterRole: 'Student',
      detail: p.detail,
      status: p.status,
      date: p.date || '2026-11-14',
      priority: p.type?.includes('Medical') ? 'High' : 'Normal',
      assignedTo: p.assignedTo || 'Unassigned',
      assigneeId: p.assigneeId || null,
      resolutionNote: p.resolutionNote || null,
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
      assignedTo: tk.assignedTo || 'Unassigned',
      assigneeId: tk.assigneeId || null,
      publicComments: tk.publicComments || [],
      slaDueAt: tk.slaDueAt || null,
      departmentName: tk.departmentName || null,
      escalationLevel: tk.escalationLevel || 0,
      internalNotes: tk.internalNotes || [],
    }));
    const all = [...petRows, ...tkRows];
    if (queueFilter === 'All') return all;
    if (queueFilter === 'Pending') {
      return all.filter((item) => !['Approved', 'Rejected', 'Resolved', 'Closed', 'Withdrawn'].includes(item.status));
    }
    if (queueFilter === 'Completed') {
      return all.filter((item) => ['Approved', 'Rejected', 'Resolved', 'Closed', 'Withdrawn'].includes(item.status));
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
    setPublicReplyInput('');
    setPendingAction(null);
  };

  const handleSaveInternalNote = async (e) => {
    e.preventDefault();
    if (!activeCase || !internalNoteInput.trim()) return;
    if (activeCase.kind === 'petition') {
      try {
        await api.addAcademicPetitionNote(activeCase.id, internalNoteInput.trim());
        await loadAdminPetitions();
        setInternalNoteInput('');
        showToast(t('Private academic review note saved.', '\u062a\u0645 \u062d\u0641\u0638 \u0645\u0644\u0627\u062d\u0638\u0629 \u0627\u0644\u0645\u0631\u0627\u062c\u0639\u0629 \u0627\u0644\u0623\u0643\u0627\u062f\u064a\u0645\u064a\u0629.'));
      } catch (cause) { showToast(cause?.message || t('The review note could not be saved.', '\u062a\u0639\u0630\u0631 \u062d\u0641\u0638 \u0627\u0644\u0645\u0644\u0627\u062d\u0638\u0629.')); }
      return;
    }
    if (activeCase.kind === 'ticket') {
      try {
        await api.addSupportTicketComment(activeCase.id, internalNoteInput.trim(), true);
        await loadSupportTickets();
        setInternalNoteInput('');
        showToast(t('Private staff note saved to the ticket.', '\u062a\u0645 \u062d\u0641\u0638 \u0627\u0644\u0645\u0644\u0627\u062d\u0638\u0629 \u0627\u0644\u062f\u0627\u062e\u0644\u064a\u0629 \u0641\u064a \u0627\u0644\u062a\u0630\u0643\u0631\u0629.'));
      } catch (cause) { showToast(cause?.message || t('The internal note could not be saved.', '\u062a\u0639\u0630\u0631 \u062d\u0641\u0638 \u0627\u0644\u0645\u0644\u0627\u062d\u0638\u0629.')); }
      return;
    }
    const noteText = `${internalNoteInput.trim()} (${new Date().toISOString().slice(0, 10)})`;
    setData((prev) => ({ ...prev, petitions: prev.petitions.map((petition) => petition.id === activeCase.id
      ? { ...petition, internalNotes: [...(petition.internalNotes || []), noteText] } : petition) }));
    logAudit('Internal Note Added', activeCase.code, internalNoteInput.trim());
    setInternalNoteInput('');
    showToast(t('Private staff note added to dossier.', '\u062a\u0645\u062a \u0625\u0636\u0627\u0641\u0629 \u0645\u0644\u0627\u062d\u0638\u0629 \u062f\u0627\u062e\u0644\u064a\u0629.'));
  };

  const handleSavePublicReply = async (event) => {
    event.preventDefault();
    if (!activeCase || activeCase.kind !== 'ticket' || !publicReplyInput.trim()) return;
    try {
      await api.addSupportTicketComment(activeCase.id, publicReplyInput.trim(), false);
      await loadSupportTickets();
      setPublicReplyInput('');
      showToast(t('Reply sent to the requester.', '\u062a\u0645 \u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0631\u062f \u0625\u0644\u0649 \u0645\u0642\u062f\u0645 \u0627\u0644\u0637\u0644\u0628.'));
    } catch (cause) { showToast(cause?.message || t('The reply could not be sent.', '\u062a\u0639\u0630\u0631 \u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0631\u062f.')); }
  };

  const handleAssignOwner = async (nextOwner) => {
    if (!activeCase) return;
    if (activeCase.kind === 'petition') {
      if (!canAssignPetitions) return;
      try {
        await api.updateAcademicPetition(activeCase.id, { assignedTo: nextOwner || null });
        await loadAdminPetitions();
        showToast(t('Petition owner updated.', '\u062a\u0645 \u062a\u062d\u062f\u064a\u062b \u0645\u0633\u0624\u0648\u0644 \u0627\u0644\u0627\u0644\u062a\u0645\u0627\u0633.'));
      } catch (cause) { showToast(cause?.message || t('Petition owner could not be updated.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u062f\u064a\u062b \u0645\u0633\u0624\u0648\u0644 \u0627\u0644\u0627\u0644\u062a\u0645\u0627\u0633.')); }
      return;
    }
    if (activeCase.kind === 'ticket') {
      if (!canAssignTickets) return;
      try {
        await api.updateSupportTicket(activeCase.id, { assigneeId: nextOwner || null });
        await loadSupportTickets();
        showToast(t('Ticket owner updated.', '\u062a\u0645 \u062a\u062d\u062f\u064a\u062b \u0627\u0644\u0645\u0633\u0624\u0648\u0644.'));
      } catch (cause) { showToast(cause?.message || t('Ticket owner could not be updated.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u062f\u064a\u062b \u0627\u0644\u0645\u0633\u0624\u0648\u0644.')); }
      return;
    }
    setData((prev) => ({ ...prev, petitions: prev.petitions.map((petition) => petition.id === activeCase.id
      ? { ...petition, assignedTo: nextOwner } : petition) }));
    logAudit('Case Assigned', activeCase.code, `Assigned owner to ${nextOwner}.`);
    showToast(t(`Assigned to ${nextOwner}.`, `\u062a\u0645 \u0625\u0633\u0646\u0627\u062f \u0627\u0644\u0637\u0644\u0628 \u0625\u0644\u0649 ${nextOwner}.`));
  };

  const handleConfirmDecision = async () => {
    if (!activeCase || !pendingAction) return;
    const nextStatus = pendingAction.status;
    try {
      if (activeCase.kind === 'petition') {
        const petitionStatus = { Approved: 'approved', 'Needs Information': 'needs_information', Rejected: 'rejected' }[nextStatus];
        const resolutionNote = petitionStatus === 'needs_information'
          ? 'Academic Affairs requested more information from the student.'
          : `Academic Affairs decision: ${nextStatus}`;
        await api.updateAcademicPetition(activeCase.id, { status: petitionStatus, resolutionNote });
        await loadAdminPetitions();
        showToast(t('Academic petition status updated.', '\u062a\u0645 \u062a\u062d\u062f\u064a\u062b \u062d\u0627\u0644\u0629 \u0627\u0644\u0627\u0644\u062a\u0645\u0627\u0633.'));
      } else {
        await api.updateSupportTicket(activeCase.id, { status: nextStatus });
        await loadSupportTickets();
        showToast(t('Support ticket status updated.', '\u062a\u0645 \u062a\u062d\u062f\u064a\u062b \u062d\u0627\u0644\u0629 \u0627\u0644\u062a\u0630\u0643\u0631\u0629.'));
      }
      setPendingAction(null);
    } catch (cause) { showToast(cause?.message || t('The case could not be updated.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u062f\u064a\u062b \u0627\u0644\u0637\u0644\u0628.')); }
  };

  const handlePublishAnnouncement = async (e) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) {
      showToast(t('Enter headline and message body.', 'Enter headline and message body.'));
      return;
    }
    const headline = annEmergency ? `[EMERGENCY] ${annTitle.trim()}` : annTitle.trim();
    const audience = annAudience === 'All Campus' ? 'tenant' : 'role';
    const roleKey = annAudience === 'Student' ? 'student' : annAudience === 'Academic Staff' ? 'instructor' : undefined;
    try {
      const published = await api.publishAnnouncement({ title: headline, body: annBody.trim(), audience, ...(roleKey ? { roleKey } : {}), priority: annEmergency ? 'important' : 'normal' });
      const annItem = { id: published.id, title: published.title, titleAr: published.title, audience: annAudience, course: annAudience === 'All Campus' ? 'Academic Affairs & Registrar' : annAudience, date: new Date(published.publish_at).toISOString().slice(0, 10), body: published.body };
      setData((prev) => ({ ...prev, announcements: [annItem, ...(prev.announcements || [])] }));
      logAudit(annEmergency ? 'Emergency Alert Issued' : 'Broadcast Published', annAudience, headline);
      setAnnTitle(''); setAnnTitleAr(''); setAnnBody(''); setAnnEmergency(false);
      showToast(t('Announcement published to the university feed.', 'Announcement published to the university feed.'));
    } catch (error) {
      showToast(error?.message || t('Announcement could not be published.', 'Announcement could not be published.'));
    }
  };

  const saveGovernance = async (nextState, successMessage) => {
    setGovernanceLoading(true);
    setGovernanceError('');
    try {
      const result = await api.updateAdminGovernance(nextState);
      const saved = result.governance || nextState;
      setGovernanceState({
        aiGovernance: { ...DEFAULT_GOVERNANCE.aiGovernance, ...(saved.aiGovernance || {}), adminExecutiveAiEnabled: false, staffGradingHitl: true },
        regulations: Array.isArray(saved.regulations) ? saved.regulations : [],
      });
      showToast(successMessage);
      return true;
    } catch (cause) {
      setGovernanceError(cause?.message || t('Governance changes could not be saved.', 'تعذر حفظ تغييرات الحوكمة.'));
      return false;
    } finally {
      setGovernanceLoading(false);
    }
  };

  const handleToggleRegulationStatus = (regId) => {
    const reg = regulations.find((item) => item.id === regId);
    if (!reg) return;
    const nextRegulations = regulations.map((item) => item.id === regId
      ? { ...item, status: item.status === 'Published' ? 'Archived' : 'Published' }
      : item);
    void saveGovernance({ ...governanceState, regulations: nextRegulations },
      t('Regulation register status saved.', 'تم حفظ حالة اللائحة في السجل.'));
  };

  const handleAddRegulation = async (e) => {
    e.preventDefault();
    if (!regTitle.trim() || !regSummary.trim()) return;
    const item = {
      id: `reg-${Date.now()}`,
      code: regCode.trim().toUpperCase(),
      title: regTitle.trim(),
      titleAr: regTitleAr.trim() || regTitle.trim(),
      category: regCategory,
      version: regVersion.trim() || 'v1.0',
      effectiveDate: new Date().toISOString().slice(0, 10),
      status: 'Published',
      summary: regSummary.trim(),
      summaryAr: regSummary.trim(),
    };
    const saved = await saveGovernance({ ...governanceState, regulations: [item, ...regulations] },
      t(`Published ${item.code} to the university policy register.`, `تم نشر ${item.code} في سجل سياسات الجامعة.`));
    if (!saved) return;
    setRegDrawerOpen(false);
    setRegTitle('');
    setRegTitleAr('');
    setRegSummary('');
  };

  const updateAiGov = (patch, auditAction) => {
    const nextState = {
      ...governanceState,
      aiGovernance: { ...aiGov, ...patch },
      regulations,
    };
    void saveGovernance(nextState, t('AI governance policy saved.', 'تم حفظ سياسة حوكمة الذكاء الاصطناعي.'));
  };

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return auditLog;
    return auditLog.filter((a) =>
      `${a.actor} ${a.action} ${a.target} ${a.detail}`.toLowerCase().includes(q)
    );
  }, [auditLog, auditQuery]);

  const loadTenantSettings = useCallback(async () => {
    setTenantLoading(true); setTenantError('');
    try {
      const result = await api.tenantSettings();
      setTenantForm(result.settings);
    } catch (cause) {
      setTenantError(cause?.message || t('University settings could not be loaded.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u0625\u0639\u062f\u0627\u062f\u0627\u062a \u0627\u0644\u062c\u0627\u0645\u0639\u0629.'));
    } finally { setTenantLoading(false); }
  }, [api, t]);

  useEffect(() => { if (activeTab === 'university') loadTenantSettings(); }, [activeTab, loadTenantSettings]);

  const handleSaveTenantSettings = async (event) => {
    event.preventDefault();
    if (!tenantForm || tenantSaving) return;
    setTenantSaving(true); setTenantError('');
    try {
      const result = await api.updateTenantSettings({
        name: tenantForm.name.trim(), countryCode: tenantForm.countryCode?.trim() ? tenantForm.countryCode.trim().toUpperCase() : null,
        defaultLocale: tenantForm.defaultLocale.trim(), timezone: tenantForm.timezone.trim(),
        minGroupSize: Number(tenantForm.minGroupSize), maxCreditsPerTerm: Number(tenantForm.maxCreditsPerTerm),
      });
      setTenantForm(result.settings);
      logAudit('University Settings Updated', result.settings.slug, 'Updated locale, time zone, privacy aggregation threshold, and academic credit limit.');
      showToast(t('University settings saved.', '\u062a\u0645 \u062d\u0641\u0638 \u0625\u0639\u062f\u0627\u062f\u0627\u062a \u0627\u0644\u062c\u0627\u0645\u0639\u0629.'));
    } catch (cause) {
      setTenantError(cause?.message || t('University settings could not be saved.', '\u062a\u0639\u0630\u0631 \u062d\u0641\u0638 \u0625\u0639\u062f\u0627\u062f\u0627\u062a \u0627\u0644\u062c\u0627\u0645\u0639\u0629.'));
    } finally { setTenantSaving(false); }
  };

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

      {governanceError ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{governanceError}</p> : null}
      {governanceLoading || auditLoading ? <p role="status" className="text-xs text-[#6E645D]">{t('Loading saved governance records?', 'جارٍ تحميل سجلات الحوكمة المحفوظة')}</p> : null}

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
          <div className="flex flex-wrap items-center justify-between gap-2">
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
            <button type="button" onClick={() => { loadSupportTickets(); loadAdminPetitions(); }} disabled={ticketLoading} className="rounded-xl border border-[#E8E3D9] px-3 py-1.5 text-xs font-bold disabled:opacity-50">{ticketLoading ? t('Refreshing...', '\u062c\u0627\u0631\u064d \u0627\u0644\u062a\u062d\u062f\u064a\u062b...') : t('Refresh tickets', '\u062a\u062d\u062f\u064a\u062b \u0627\u0644\u062a\u0630\u0627\u0643\u0631')}</button>
          </div>
          {ticketError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{ticketError}</p>}
          {petitionError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{petitionError}</p>}
          {(ticketLoading || petitionLoading) && <p role="status" className="text-center text-xs text-[#6E645D]">{t('Refreshing request queues...', '\u062c\u0627\u0631\u064d \u062a\u062d\u062f\u064a\u062b \u0642\u0648\u0627\u0626\u0645 \u0627\u0644\u0637\u0644\u0628\u0627\u062a...')}</p>}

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
                <option value="Academic Staff">{t('Instructor role only', 'هيئة التدريس فقط')}</option>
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
            <p className="rounded-lg border border-[#E8E3D9] bg-[#FCFBF6] px-3 py-2 text-xs text-[#6E645D]">
              {t('Policy-register records and AI governance settings are saved to this university. Publishing a register entry does not automatically ingest its full text into AI document retrieval.', 'تُحفظ اللوائح وإعدادات حوكمة الذكاء الاصطناعي في قاعدة بيانات الجامعة. نشر لائحة في السجل لا يعني فهرسة نصها تلقائيًا ضمن مستندات المساعد الذكي.')}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpenCheck className="h-5 w-5 text-[#B81104]" aria-hidden="true" />
                <h2 className="text-base font-extrabold text-[#302521]">
                  {t('University Policy Register', 'اللوائح الجامعية وفهرس المساعد الذكي')}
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
                      aria-checked={reg.status === 'Published'}
                      onClick={() => handleToggleRegulationStatus(reg.id)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                        reg.status === 'Published'
                          ? 'border-[#16845B]/40 bg-[#E8F5EC] text-[#16845B]'
                          : 'border-[#E8E3D9] bg-white text-[#6E645D]'
                      }`}
                    >
                      {reg.status === 'Published'
                        ? t('✓ Published', '✓ مفهرسة للمساعد الذكي')
                        : t('Archived', 'موقوفة عن الذكاء')}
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
                      disabled={item.key === 'staffGradingHitl'}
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
              <p className="text-xs text-[#6E645D] mt-1">
                {t('The monthly budget threshold is saved as policy. Actual cost and token metering are not connected yet.', 'تم حفظ حد الميزانية الشهرية كسياسة. قياس التكلفة والرموز الفعلي غير متصل حتى الآن.')}
              </p>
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
                onChange={(e) => setGovernanceState((current) => ({
                  ...current,
                  aiGovernance: { ...(current.aiGovernance || DEFAULT_GOVERNANCE.aiGovernance), monthlyBudgetUsd: Number(e.target.value) || 200 },
                }))}
                onBlur={(e) => updateAiGov({ monthlyBudgetUsd: Math.max(200, Number(e.target.value) || 1200) }, 'Budget Cap Adjusted')}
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
      {activeTab === 'university' ? (
        <form onSubmit={handleSaveTenantSettings} className="cohort-card space-y-5 rounded-2xl p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#302521]">{t('University configuration', '\u0625\u0639\u062f\u0627\u062f \u0627\u0644\u062c\u0627\u0645\u0639\u0629')}</h2>
              <p className="mt-1 max-w-3xl text-sm text-[#6E645D]">{t('Configure this university?s locale, time zone, privacy aggregation threshold and academic credit limit. Changes apply only to your tenant.', '\u062d\u062f\u062f \u0627\u0644\u0644\u063a\u0629 \u0648\u0627\u0644\u062a\u0648\u0642\u064a\u062a \u0627\u0644\u0645\u062d\u0644\u064a \u0648\u062d\u062f \u062a\u062c\u0645\u064a\u0639 \u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u062e\u0635\u0648\u0635\u064a\u0629 \u0648\u0627\u0644\u062d\u062f \u0627\u0644\u0623\u0642\u0635\u0649 \u0644\u0644\u0633\u0627\u0639\u0627\u062a \u0627\u0644\u0645\u0639\u062a\u0645\u062f\u0629. \u062a\u0637\u0628\u0642 \u0627\u0644\u062a\u063a\u064a\u064a\u0631\u0627\u062a \u0639\u0644\u0649 \u062c\u0627\u0645\u0639\u062a\u0643 \u0641\u0642\u0637.')}</p>
            </div>
            <button type="button" onClick={loadTenantSettings} disabled={tenantLoading || tenantSaving} className="rounded-xl border border-[#E5DCCF] px-3 py-2 text-xs font-bold disabled:opacity-50">{t('Refresh', '\u062a\u062d\u062f\u064a\u062b')}</button>
          </div>
          {tenantError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{tenantError}</p>}
          {tenantLoading && <p role="status" className="py-5 text-sm text-[#6E645D]">{t('Loading university configuration...', '\u062c\u0627\u0631\u064d \u062a\u062d\u0645\u064a\u0644 \u0625\u0639\u062f\u0627\u062f\u0627\u062a \u0627\u0644\u062c\u0627\u0645\u0639\u0629...')}</p>}
          {!tenantLoading && tenantForm && <>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-bold text-[#514740]">{t('University name', '\u0627\u0633\u0645 \u0627\u0644\u062c\u0627\u0645\u0639\u0629')}
                <input required minLength={2} maxLength={160} value={tenantForm.name} onChange={(event) => setTenantForm((current) => ({ ...current, name: event.target.value }))} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm" />
              </label>
              <label className="text-xs font-bold text-[#514740]">{t('Country code (ISO 3166-1 alpha-2)', '\u0631\u0645\u0632 \u0627\u0644\u062f\u0648\u0644\u0629')}
                <input maxLength={2} value={tenantForm.countryCode || ''} onChange={(event) => setTenantForm((current) => ({ ...current, countryCode: event.target.value.toUpperCase() }))} placeholder="EG" className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm uppercase" />
              </label>
              <label className="text-xs font-bold text-[#514740]">{t('Default locale', '\u0627\u0644\u0644\u063a\u0629 \u0627\u0644\u0627\u0641\u062a\u0631\u0627\u0636\u064a\u0629')}
                <input required maxLength={35} value={tenantForm.defaultLocale} onChange={(event) => setTenantForm((current) => ({ ...current, defaultLocale: event.target.value }))} placeholder="en or ar-EG" className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm" />
              </label>
              <label className="text-xs font-bold text-[#514740]">{t('IANA time zone', '\u0627\u0644\u0645\u0646\u0637\u0642\u0629 \u0627\u0644\u0632\u0645\u0646\u064a\u0629')}
                <input required maxLength={80} value={tenantForm.timezone} onChange={(event) => setTenantForm((current) => ({ ...current, timezone: event.target.value }))} placeholder="Africa/Cairo" className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm" />
              </label>
              <label className="text-xs font-bold text-[#514740]">{t('Minimum group size for analytics', '\u0627\u0644\u062d\u062f \u0627\u0644\u0623\u062f\u0646\u0649 \u0644\u062d\u062c\u0645 \u0627\u0644\u0645\u062c\u0645\u0648\u0639\u0629 \u0641\u064a \u0627\u0644\u062a\u062d\u0644\u064a\u0644\u0627\u062a')}
                <input required type="number" min={3} max={1000} step={1} value={tenantForm.minGroupSize} onChange={(event) => setTenantForm((current) => ({ ...current, minGroupSize: Number(event.target.value) }))} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm" />
              </label>
              <label className="text-xs font-bold text-[#514740]">{t('Maximum credits per term', '\u0627\u0644\u062d\u062f \u0627\u0644\u0623\u0642\u0635\u0649 \u0644\u0644\u0633\u0627\u0639\u0627\u062a \u0641\u064a \u0627\u0644\u0641\u0635\u0644')}
                <input required type="number" min={1} max={99} step="0.5" value={tenantForm.maxCreditsPerTerm} onChange={(event) => setTenantForm((current) => ({ ...current, maxCreditsPerTerm: Number(event.target.value) }))} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm" />
              </label>
            </div>
            <div className="grid gap-3 rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-4 text-xs sm:grid-cols-3">
              <div><p className="font-bold text-[#6E645D]">{t('Tenant slug', '\u0645\u0639\u0631\u0641 \u0627\u0644\u062c\u0627\u0645\u0639\u0629')}</p><p className="mt-1 font-semibold text-[#302521]">{tenantForm.slug}</p></div>
              <div><p className="font-bold text-[#6E645D]">{t('Data residency region', '\u0645\u0646\u0637\u0642\u0629 \u0627\u0642\u0627\u0645\u0629 \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a')}</p><p className="mt-1 font-semibold text-[#302521]">{tenantForm.dataRegion}</p></div>
              <div><p className="font-bold text-[#6E645D]">{t('Tenant status', '\u062d\u0627\u0644\u0629 \u0627\u0644\u062c\u0627\u0645\u0639\u0629')}</p><p className="mt-1 font-semibold capitalize text-[#302521]">{tenantForm.status}</p></div>
            </div>
            <p className="text-[11px] leading-5 text-[#8A8178]">{t('The tenant slug and data-residency region are read-only here. Changing either requires a separately reviewed platform operation.', '\u0645\u0639\u0631\u0641 \u0627\u0644\u062c\u0627\u0645\u0639\u0629 \u0648\u0645\u0646\u0637\u0642\u0629 \u0625\u0642\u0627\u0645\u0629 \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0644\u0627 \u064a\u0645\u0643\u0646 \u062a\u0639\u062f\u064a\u0644\u0647\u0645\u0627 \u0645\u0646 \u0647\u0646\u0627. \u064a\u062a\u0637\u0644\u0628 \u062a\u063a\u064a\u064a\u0631\u0647\u0645\u0627 \u0645\u0631\u0627\u062c\u0639\u0629 \u0645\u0646\u0641\u0635\u0644\u0629 \u0644\u0639\u0645\u0644\u064a\u0629 \u0627\u0644\u0645\u0646\u0635\u0629.')}</p>
            <button type="submit" disabled={tenantSaving || !tenantForm.name.trim() || tenantForm.minGroupSize < 3 || tenantForm.maxCreditsPerTerm < 1} className="rounded-xl bg-[#B81104] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{tenantSaving ? t('Saving...', '\u062c\u0627\u0631\u064d \u0627\u0644\u062d\u0641\u0638...') : t('Save university settings', '\u062d\u0641\u0638 \u0625\u0639\u062f\u0627\u062f\u0627\u062a \u0627\u0644\u062c\u0627\u0645\u0639\u0629')}</button>
          </>}
        </form>
      ) : null}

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
              {activeCase.kind === 'petition' && activeCase.resolutionNote ? <p className="rounded-lg border border-[#E8E3D9] bg-[#FCFBF6] p-3 text-xs text-[#514740]"><strong>{t('Decision note', '\u0645\u0644\u0627\u062d\u0638\u0629 \u0627\u0644\u0642\u0631\u0627\u0631')}:</strong> {activeCase.resolutionNote}</p> : null}
              {activeCase.kind === 'ticket' ? <div className="flex flex-wrap gap-3 border-t border-[#E8E3D9] pt-2 text-[11px] text-[#6E645D]">
                {activeCase.departmentName ? <span>{t('Department', '\u0627\u0644\u0642\u0633\u0645')}: {activeCase.departmentName}</span> : null}
                {activeCase.slaDueAt ? <span>{t('SLA due', '\u0645\u0648\u0639\u062f \u0627\u0644\u0627\u0633\u062a\u062d\u0642\u0627\u0642')}: {new Date(activeCase.slaDueAt).toLocaleString()}</span> : null}
                {activeCase.escalationLevel > 0 ? <span>{t('Escalation level', '\u0645\u0633\u062a\u0648\u0649 \u0627\u0644\u062a\u0635\u0639\u064a\u062f')}: {activeCase.escalationLevel}</span> : null}
              </div> : null}
            </div>
            {activeCase.kind === 'ticket' ? <div className="cohort-card space-y-3 p-4">
              <p className="text-[11px] font-bold uppercase text-[#6E645D]">{t('Requester-visible replies', '\u0627\u0644\u0631\u062f\u0648\u062f \u0627\u0644\u0638\u0627\u0647\u0631\u0629 \u0644\u0645\u0642\u062f\u0645 \u0627\u0644\u0637\u0644\u0628')}</p>
              {(activeCase.publicComments || []).map((comment) => <div key={comment.id} className="rounded-lg border border-[#E8E3D9] bg-[#FCFBF6] p-3 text-xs"><p className="font-bold text-[#302521]">{comment.authorName}</p><p className="mt-1 text-[#6E645D]">{comment.body}</p></div>)}
              <form onSubmit={handleSavePublicReply} className="space-y-2 border-t border-[#E8E3D9] pt-3">
                <label htmlFor="ticket-public-reply" className="block text-xs font-bold text-[#514740]">{t('Reply to requester', '\u0627\u0644\u0631\u062f \u0639\u0644\u0649 \u0645\u0642\u062f\u0645 \u0627\u0644\u0637\u0644\u0628')}</label>
                <textarea id="ticket-public-reply" value={publicReplyInput} onChange={(event) => setPublicReplyInput(event.target.value)} rows={3} maxLength={4000} placeholder={t('Write a response visible to the requester...', '\u0627\u0643\u062a\u0628 \u0631\u062f\u064b\u0627 \u064a\u0638\u0647\u0631 \u0644\u0645\u0642\u062f\u0645 \u0627\u0644\u0637\u0644\u0628...')} className="w-full rounded-xl border border-[#E8E3D9] bg-white px-3 py-2 text-xs" />
                <button type="submit" disabled={!publicReplyInput.trim()} className="rounded-xl bg-[#B81104] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50">{t('Send reply', '\u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0631\u062f')}</button>
              </form>
            </div> : null}

            <div className="cohort-card p-4 space-y-2">
              <label htmlFor="case-owner" className="block text-xs font-bold text-[#6E645D]">
                {t('Assigned Owner / Reviewer', 'المسؤول المعين')}
              </label>
              <select
                id="case-owner"
                value={activeCase.kind === 'ticket' || activeCase.kind === 'petition' ? (activeCase.assigneeId || '') : activeCase.assignedTo}
                onChange={(e) => handleAssignOwner(e.target.value)}
                disabled={(activeCase.kind === 'ticket' && !canAssignTickets) || (activeCase.kind === 'petition' && !canAssignPetitions)}
                className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] px-3 text-xs font-bold disabled:opacity-50"
              >
                {activeCase.kind === 'ticket' || activeCase.kind === 'petition' ? <>
                  <option value="">{t('Unassigned', '\u063a\u064a\u0631 \u0645\u0633\u0646\u062f')}</option>
                  {activeCase.assigneeId && !(activeCase.kind === 'ticket' ? ticketAssignees : petitionAssignees).some((person) => person.id === activeCase.assigneeId) ? <option value={activeCase.assigneeId}>{activeCase.assignedTo}</option> : null}
                  {(activeCase.kind === 'ticket' ? ticketAssignees : petitionAssignees).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                </> : null}
              </select>
              {((activeCase.kind === 'ticket' && !canAssignTickets) || (activeCase.kind === 'petition' && !canAssignPetitions)) ? <p className="text-[10px] text-[#8A8178]">{t('Account-management permission is required to reassign owners.', '\u064a\u062a\u0637\u0644\u0628 \u062a\u063a\u064a\u064a\u0631 \u0627\u0644\u0645\u0633\u0624\u0648\u0644 \u0635\u0644\u0627\u062d\u064a\u0629 \u0625\u062f\u0627\u0631\u0629 \u0627\u0644\u062d\u0633\u0627\u0628\u0627\u062a.')}</p> : null}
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
                      { status: 'Approved', label: t('Approve', '\u0627\u0639\u062a\u0645\u0627\u062f'), tone: 'bg-[#16845B] text-white' },
                      { status: 'Needs Information', label: t('Request Info', '\u0637\u0644\u0628 \u0627\u0633\u062a\u064a\u0636\u0627\u062d'), tone: 'bg-[#FFFACD] text-[#960D03]' },
                      { status: 'Rejected', label: t('Reject', '\u0631\u0641\u0636'), tone: 'bg-[#FFE9E5] text-[#9E1C0E]' },
                    ]
                  : [
                      { status: 'resolved', label: t('Mark Resolved', '\u062a\u0645 \u0627\u0644\u062d\u0644'), tone: 'bg-[#16845B] text-white' },
                      { status: 'escalated', label: t('Escalate', '\u062a\u0635\u0639\u064a\u062f'), tone: 'bg-[#FFE9E5] text-[#9E1C0E]' },
                      { status: 'in_progress', label: t('In Progress', '\u0642\u064a\u062f \u0627\u0644\u0645\u0639\u0627\u0644\u062c\u0629'), tone: 'bg-[#FFFACD] text-[#960D03]' },
                      { status: 'waiting_on_requester', label: t('Waiting on Requester', '\u0628\u0627\u0646\u062a\u0638\u0627\u0631 \u0631\u062f \u0645\u0642\u062f\u0645 \u0627\u0644\u0637\u0644\u0628'), tone: 'border border-[#E8E3D9] bg-white text-[#6E645D]' },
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
        title={t('Add University Regulation to Policy Register', 'نشر وفهرسة لائحة جامعية')}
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
            {t('Save to University Policy Register', 'نشر وفهرسة اللائحة')}
          </button>
        </form>
      </AdminSlideOver>
    </section>
  );
}

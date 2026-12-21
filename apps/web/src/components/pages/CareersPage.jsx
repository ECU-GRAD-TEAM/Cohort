import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BriefcaseBusiness, CalendarDays, CheckCircle2, MapPin, Plus, RefreshCw, Send, XCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

const TYPES = ['internship', 'training', 'co_op', 'graduate_program'];
const LABELS = {
  internship: ['Internship', 'تدريب عملي'],
  training: ['Training', 'تدريب'],
  co_op: ['Co-op placement', 'تدريب تعاوني'],
  graduate_program: ['Graduate programme', 'برنامج خريجين'],
};
const STATUS = {
  submitted: ['Submitted', 'تم التقديم'],
  under_review: ['Under review', 'قيد المراجعة'],
  shortlisted: ['Shortlisted', 'ضمن القائمة المختصرة'],
  rejected: ['Not selected', 'لم يتم الاختيار'],
  withdrawn: ['Withdrawn', 'تم سحب الطلب'],
  draft: ['Draft', 'مسودة'],
  published: ['Published', 'منشور'],
  closed: ['Closed', 'مغلق'],
};
const dateLabel = (value, lang) => value ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en', { dateStyle: 'medium' }).format(new Date(value)) : null;
const inputClass = 'mt-1 w-full rounded-xl border border-[#E8E3D9] bg-white px-3 py-2.5 text-sm text-[#302521]';

export function CareersPage() {
  const { lang, role, t, showToast, api } = useCohort();
  const [user, setUser] = useState(null);
  const [tenantId, setTenantId] = useState('');
  const [canManage, setCanManage] = useState(false);
  const [opportunities, setOpportunities] = useState([]);
  const [applications, setApplications] = useState([]);
  const [careerRecords, setCareerRecords] = useState({ participation: [], certificates: [] });
  const [documentSubmissions, setDocumentSubmissions] = useState([]);
  const [participationDrafts, setParticipationDrafts] = useState({});
  const [certificateDrafts, setCertificateDrafts] = useState({});
  const [certificateReviewDrafts, setCertificateReviewDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [applicationDrafts, setApplicationDrafts] = useState({});
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    opportunity_type: 'internship', title: '', organization_name: '', description: '',
    location_text: '', work_mode: 'on_site', is_paid: false, compensation_text: '',
    eligibility_text: '', required_skills: '', starts_on: '', ends_on: '',
    application_deadline: '', application_url: '', contact_email: '', status: 'draft',
  });

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) {
      setError(authError?.message || t('Please sign in again.', 'يرجى تسجيل الدخول مرة أخرى.'));
      setLoading(false); return;
    }
    setUser(auth.user);
    const [profile, manager] = await Promise.all([
      supabase.from('users').select('tenant_id').eq('id', auth.user.id).single(),
      supabase.rpc('can_manage_careers'),
    ]);
    if (profile.error) { setError(profile.error.message); setLoading(false); return; }
    if (manager.error) { setError(manager.error.message); setLoading(false); return; }
    setTenantId(profile.data.tenant_id);
    const isManager = manager.data === true;
    setCanManage(isManager);
    const [opps, apps, docSubmissions] = await Promise.all([
      supabase.from('internship_opportunities')
        .select('id,tenant_id,opportunity_type,title,organization_name,description,location_text,work_mode,is_paid,compensation_text,eligibility_text,required_skills,starts_on,ends_on,application_deadline,application_url,contact_email,status,created_at')
        .order('created_at', { ascending: false }),
      supabase.from('internship_applications')
        .select('id,opportunity_id,student_id,statement,status,submitted_at,reviewed_at')
        .order('submitted_at', { ascending: false }),
      supabase.from('career_document_submissions')
        .select('id,student_id,document_type,title,attachment_path,attachment_name,attachment_mime_type,status,submitted_at,reviewed_at,rejection_reason')
        .order('submitted_at', { ascending: false }),
    ]);
    if (opps.error) setError(opps.error.message);
    else setOpportunities(opps.data || []);
    if (apps.error) setError(apps.error.message);
    else setApplications(apps.data || []);
    if (docSubmissions.error) setError(docSubmissions.error.message);
    else setDocumentSubmissions(docSubmissions.data || []);
    try { setCareerRecords(await api.careerRecords()); } catch (recordError) { setError(recordError.message); }
    setLoading(false);
  }, [api, t]);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => opportunities.filter((item) => {
    const query = search.trim().toLowerCase();
    const matchesText = !query || [item.title, item.organization_name, item.description, item.location_text, ...(item.required_skills || [])].filter(Boolean).join(' ').toLowerCase().includes(query);
    return matchesText && (typeFilter === 'all' || item.opportunity_type === typeFilter);
  }), [opportunities, search, typeFilter]);

  const applicationByOpportunity = useMemo(() => new Map(applications.map((item) => [item.opportunity_id, item])), [applications]);

  async function createOpportunity(event) {
    event.preventDefault();
    if (!user || !tenantId) return;
    setSaving('create'); setError('');
    const payload = {
      ...form, tenant_id: tenantId, created_by: user.id,
      required_skills: form.required_skills.split(',').map((skill) => skill.trim()).filter(Boolean).slice(0, 30),
      starts_on: form.starts_on || null, ends_on: form.ends_on || null,
      application_deadline: form.application_deadline ? new Date(form.application_deadline).toISOString() : null,
      application_url: form.application_url.trim() || null,
      contact_email: form.contact_email.trim().toLowerCase() || null,
      location_text: form.location_text.trim() || null,
      compensation_text: form.compensation_text.trim() || null,
      eligibility_text: form.eligibility_text.trim() || null,
    };
    delete payload.required_skills_text;
    const { error: failure } = await supabase.from('internship_opportunities').insert(payload);
    if (failure) setError(failure.message);
    else {
      setShowCreate(false);
      setForm({ opportunity_type: 'internship', title: '', organization_name: '', description: '', location_text: '', work_mode: 'on_site', is_paid: false, compensation_text: '', eligibility_text: '', required_skills: '', starts_on: '', ends_on: '', application_deadline: '', application_url: '', contact_email: '', status: 'draft' });
      showToast(t('Opportunity saved.', 'تم حفظ الفرصة.'));
      await load();
    }
    setSaving('');
  }

  async function apply(opportunity) {
    const statement = (applicationDrafts[opportunity.id] || '').trim();
    if (statement.length < 30) { setError(t('Your statement must contain at least 30 characters.', 'يجب ألا يقل بيان التقديم عن 30 حرفاً.')); return; }
    setSaving(opportunity.id); setError('');
    const { error: failure } = await supabase.from('internship_applications').insert({
      tenant_id: opportunity.tenant_id, opportunity_id: opportunity.id, student_id: user.id, statement,
    });
    if (failure) setError(failure.code === '23505' ? t('You have already applied to this opportunity.', 'لقد تقدمت لهذه الفرصة بالفعل.') : failure.message);
    else { setApplicationDrafts((old) => ({ ...old, [opportunity.id]: '' })); showToast(t('Application submitted.', 'تم إرسال طلبك.')); await load(); }
    setSaving('');
  }

  async function withdraw(application) {
    setSaving(application.id); setError('');
    const { error: failure } = await supabase.from('internship_applications').update({ status: 'withdrawn' }).eq('id', application.id);
    if (failure) setError(failure.message); else await load();
    setSaving('');
  }

  async function review(application, status) {
    setSaving(application.id); setError('');
    const { error: failure } = await supabase.from('internship_applications').update({
      status, reviewed_by: user.id, reviewed_at: new Date().toISOString(),
    }).eq('id', application.id);
    if (failure) setError(failure.message); else await load();
    setSaving('');
  }

  async function setOpportunityStatus(opportunity, status) {
    setSaving(opportunity.id); setError('');
    const { error: failure } = await supabase.from('internship_opportunities').update({ status, updated_at: new Date().toISOString() }).eq('id', opportunity.id);
    if (failure) setError(failure.message); else await load();
    setSaving('');
  }


  async function addParticipation(application) {
    const draft = participationDrafts[application.id] || {};
    if (!(draft.milestone || '').trim()) return;
    setSaving(application.id); setError('');
    try {
      await api.addCareerParticipation(application.id, {
        milestone: draft.milestone, details: draft.details || null,
        hours: draft.hours === '' || draft.hours == null ? null : Number(draft.hours),
      });
      setParticipationDrafts((old) => ({ ...old, [application.id]: {} }));
      setCareerRecords(await api.careerRecords());
      showToast(t('Participation record added.', 'Participation record added.'));
    } catch (failure) { setError(failure.message); }
    setSaving('');
  }

  async function issueCertificate(application) {
    const draft = certificateDrafts[application.id] || {};
    if (!(draft.title || '').trim() || !(draft.certificateNumber || '').trim()) return;
    setSaving(application.id); setError('');
    try {
      await api.issueCareerCertificate(application.id, {
        title: draft.title, certificateNumber: draft.certificateNumber,
        issuedOn: draft.issuedOn || undefined, verificationUrl: draft.verificationUrl || null,
      });
      setCertificateDrafts((old) => ({ ...old, [application.id]: {} }));
      setCareerRecords(await api.careerRecords());
      showToast(t('Certificate issued.', 'Certificate issued.'));
    } catch (failure) { setError(failure.message); }
    setSaving('');
  }


  async function submitCertificate(application, event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const file = formElement.elements.attachment?.files?.[0];
    const title = (formElement.elements.title?.value || '').trim();
    if (!file || !title) { setError(t('Choose a certificate file and enter its title.', 'Choose a certificate file and enter its title.')); return; }
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type) || file.size > 20 * 1024 * 1024) {
      setError(t('Upload a PDF or image (JPG, PNG, WebP) no larger than 20 MB.', 'Upload a PDF or image (JPG, PNG, WebP) no larger than 20 MB.'));
      return;
    }
    setSaving(application.id); setError('');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-180) || 'certificate';
    const attachmentPath = user.id + '/' + application.id + '/' + crypto.randomUUID() + '-' + safeName;
    const { data: uploaded, error: uploadError } = await supabase.storage.from('internship-certificates')
      .upload(attachmentPath, file, { contentType: file.type, upsert: false });
    if (uploadError) { setError(uploadError.message); setSaving(''); return; }
    try {
      await api.submitCareerCertificate(application.id, {
        title, attachmentPath: uploaded.path, attachmentName: file.name, attachmentMimeType: file.type,
      });
      formElement.reset();
      setCareerRecords(await api.careerRecords());
      showToast(t('Certificate submitted for administrator review.', 'Certificate submitted for administrator review.'));
    } catch (failure) {
      await supabase.storage.from('internship-certificates').remove([uploaded.path]);
      setError(failure.message);
    }
    setSaving('');
  }

  async function submitIndependentDocument(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const file = formElement.elements.attachment?.files?.[0];
    const documentType = formElement.elements.document_type?.value;
    const title = (formElement.elements.title?.value || '').trim();
    const allowed = [
      'application/pdf', 'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/jpeg', 'image/png', 'image/webp',
    ];
    if (!['certificate', 'training_form'].includes(documentType) || !title || !file) {
      setError(t('Choose a document type, enter a title, and select a file.', 'Choose a document type, enter a title, and select a file.'));
      return;
    }
    if (!allowed.includes(file.type) || file.size > 20 * 1024 * 1024) {
      setError(t('Upload a PDF, Word document, or image no larger than 20 MB.', 'Upload a PDF, Word document, or image no larger than 20 MB.'));
      return;
    }
    setSaving('independent-document'); setError('');
    const submissionId = crypto.randomUUID();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-180) || 'document';
    const attachmentPath = user.id + '/' + submissionId + '/' + safeName;
    const { data: uploaded, error: uploadError } = await supabase.storage.from('career-document-submissions')
      .upload(attachmentPath, file, { contentType: file.type, upsert: false });
    if (uploadError) { setError(uploadError.message); setSaving(''); return; }
    const { data: submitted, error: submitError } = await supabase.from('career_document_submissions').insert({
      id: submissionId, tenant_id: tenantId, student_id: user.id, document_type: documentType,
      title, attachment_path: uploaded.path, attachment_name: file.name, attachment_mime_type: file.type,
    }).select('id,student_id,document_type,title,attachment_path,attachment_name,attachment_mime_type,status,submitted_at,reviewed_at,rejection_reason').single();
    if (submitError) {
      await supabase.storage.from('career-document-submissions').remove([uploaded.path]);
      setError(submitError.message);
    } else {
      formElement.reset();
      setDocumentSubmissions((current) => [submitted, ...current]);
      showToast(t('Document submitted for review.', 'Document submitted for review.'));
    }
    setSaving('');
  }

  async function reviewIndependentDocument(submission, status) {
    setSaving(submission.id); setError('');
    const { data, error: failure } = await supabase.from('career_document_submissions').update({
      status, reviewed_by: user.id, reviewed_at: new Date().toISOString(),
    }).eq('id', submission.id).eq('status', 'pending')
      .select('id,student_id,document_type,title,attachment_path,attachment_name,attachment_mime_type,status,submitted_at,reviewed_at,rejection_reason').single();
    if (failure) setError(failure.message);
    else {
      setDocumentSubmissions((current) => current.map((item) => item.id === data.id ? data : item));
      showToast(status === 'approved' ? t('Document approved.', 'Document approved.') : t('Document rejected.', 'Document rejected.'));
    }
    setSaving('');
  }

  async function openIndependentAttachment(submission) {
    if (!submission.attachment_path) return;
    const { data, error: signedUrlError } = await supabase.storage.from('career-document-submissions')
      .createSignedUrl(submission.attachment_path, 60);
    if (signedUrlError) { setError(signedUrlError.message); return; }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  async function reviewCertificate(certificate, status) {
    const draft = certificateReviewDrafts[certificate.id] || {};
    const weeks = draft.weeks === '' || draft.weeks == null ? undefined : Number(draft.weeks);
    if (status === 'approved' && (!Number.isInteger(weeks) || weeks < 1 || weeks > 520)) {
      setError(t('Enter the verified duration in weeks (1-520) before approval.', 'Enter the verified duration in weeks (1-520) before approval.'));
      return;
    }
    setSaving(certificate.id); setError('');
    try {
      await api.reviewCareerCertificate(certificate.id, {
        status, weeks: status === 'approved' ? weeks : undefined,
        certificateNumber: draft.certificateNumber?.trim() || undefined,
        rejectionReason: status === 'rejected' ? draft.rejectionReason?.trim() || null : undefined,
      });
      setCareerRecords(await api.careerRecords());
      showToast(status === 'approved' ? t('Certificate approved.', 'Certificate approved.') : t('Certificate rejected.', 'Certificate rejected.'));
    } catch (failure) { setError(failure.message); }
    setSaving('');
  }

  async function openCertificateAttachment(certificate) {
    if (!certificate.attachment_path) return;
    const { data, error: signedUrlError } = await supabase.storage.from('internship-certificates')
      .createSignedUrl(certificate.attachment_path, 60);
    if (signedUrlError) { setError(signedUrlError.message); return; }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  const canApply = role === 'Student';
  const label = (key) => {
    const pair = STATUS[key] || [key, key];
    return lang === 'ar' ? pair[1] : pair[0];
  };

  return <section className="page-enter space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-widest text-[#B81104]">{t('Career development', 'التطوير المهني')}</p><h1 className="mt-1 text-2xl font-extrabold">{t('Internships & training', 'التدريب والفرص المهنية')}</h1><p className="mt-2 max-w-2xl text-sm text-[#6E645D]">{t('Discover internships, practical training and graduate programmes from your university.', 'اكتشف فرص التدريب العملي والبرامج المهنية التي تنشرها جامعتك.')}</p></div>
      <div className="flex gap-2"><button type="button" onClick={load} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm font-semibold"><RefreshCw className="h-4 w-4"/>{t('Refresh', 'تحديث')}</button>{canManage && <button type="button" onClick={() => setShowCreate((value) => !value)} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#B81104] px-3 py-2 text-sm font-bold text-white"><Plus className="h-4 w-4"/>{t('Add opportunity', 'إضافة فرصة')}</button>}</div>
    </header>

    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}

    {showCreate && canManage && <form onSubmit={createOpportunity} className="space-y-4 rounded-2xl border border-[#E8E3D9] bg-white p-5">
      <div className="flex items-center justify-between"><h2 className="font-extrabold">{t('Create opportunity', 'إنشاء فرصة')}</h2><button type="button" onClick={() => setShowCreate(false)} className="text-sm text-[#6E645D]">{t('Cancel', 'إلغاء')}</button></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold">{t('Opportunity type', 'نوع الفرصة')}<select className={inputClass} value={form.opportunity_type} onChange={(e) => setForm({ ...form, opportunity_type: e.target.value })}>{TYPES.map((key) => <option key={key} value={key}>{lang === 'ar' ? LABELS[key][1] : LABELS[key][0]}</option>)}</select></label>
        <label className="text-sm font-semibold">{t('Organisation', 'الجهة')}<input required maxLength={180} className={inputClass} value={form.organization_name} onChange={(e) => setForm({ ...form, organization_name: e.target.value })}/></label>
        <label className="text-sm font-semibold sm:col-span-2">{t('Title', 'عنوان الفرصة')}<input required minLength={3} maxLength={180} className={inputClass} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}/></label>
        <label className="text-sm font-semibold sm:col-span-2">{t('Description', 'الوصف')}<textarea required minLength={20} maxLength={12000} rows={4} className={inputClass} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}/></label>
        <label className="text-sm font-semibold">{t('Location', 'الموقع')}<input maxLength={240} className={inputClass} value={form.location_text} onChange={(e) => setForm({ ...form, location_text: e.target.value })}/></label>
        <label className="text-sm font-semibold">{t('Work mode', 'نظام العمل')}<select className={inputClass} value={form.work_mode} onChange={(e) => setForm({ ...form, work_mode: e.target.value })}><option value="on_site">{t('On site', 'من مقر العمل')}</option><option value="hybrid">{t('Hybrid', 'هجين')}</option><option value="remote">{t('Remote', 'عن بُعد')}</option></select></label>
        <label className="text-sm font-semibold">{t('Start date', 'تاريخ البدء')}<input type="date" className={inputClass} value={form.starts_on} onChange={(e) => setForm({ ...form, starts_on: e.target.value })}/></label>
        <label className="text-sm font-semibold">{t('End date', 'تاريخ الانتهاء')}<input type="date" className={inputClass} value={form.ends_on} onChange={(e) => setForm({ ...form, ends_on: e.target.value })}/></label>
        <label className="text-sm font-semibold">{t('Application deadline', 'آخر موعد للتقديم')}<input type="datetime-local" className={inputClass} value={form.application_deadline} onChange={(e) => setForm({ ...form, application_deadline: e.target.value })}/></label>
        <label className="text-sm font-semibold">{t('Contact email', 'البريد للتواصل')}<input type="email" maxLength={254} className={inputClass} value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })}/></label>
        <label className="text-sm font-semibold sm:col-span-2">{t('Required skills (comma separated)', 'المهارات المطلوبة (افصل بينها بفواصل)')}<input maxLength={1000} className={inputClass} value={form.required_skills} onChange={(e) => setForm({ ...form, required_skills: e.target.value })}/></label>
        <label className="text-sm font-semibold sm:col-span-2">{t('Eligibility', 'شروط التقديم')}<textarea rows={2} maxLength={3000} className={inputClass} value={form.eligibility_text} onChange={(e) => setForm({ ...form, eligibility_text: e.target.value })}/></label>
        <label className="text-sm font-semibold">{t('Compensation', 'المقابل المادي')}<input maxLength={240} className={inputClass} value={form.compensation_text} onChange={(e) => setForm({ ...form, compensation_text: e.target.value })}/></label>
        <label className="flex items-center gap-2 self-end pb-3 text-sm font-semibold"><input type="checkbox" checked={form.is_paid} onChange={(e) => setForm({ ...form, is_paid: e.target.checked })}/>{t('Paid opportunity', 'فرصة مدفوعة')}</label>
        <label className="text-sm font-semibold sm:col-span-2">{t('External application URL (optional)', 'رابط تقديم خارجي (اختياري)')}<input type="url" placeholder="https://" className={inputClass} value={form.application_url} onChange={(e) => setForm({ ...form, application_url: e.target.value })}/></label>
        <label className="text-sm font-semibold">{t('Initial status', 'حالة النشر')}<select className={inputClass} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="draft">{t('Save as draft', 'حفظ كمسودة')}</option><option value="published">{t('Publish now', 'نشر الآن')}</option></select></label>
      </div>
      <button type="submit" disabled={saving === 'create'} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#176B45] px-5 py-2 text-sm font-bold text-white disabled:opacity-50"><CheckCircle2 className="h-4 w-4"/>{saving === 'create' ? t('Saving…', 'جارٍ الحفظ…') : t('Save opportunity', 'حفظ الفرصة')}</button>
    </form>}

    <div className="flex flex-wrap gap-2"><input aria-label={t('Search opportunities', 'ابحث عن الفرص')} placeholder={t('Search title, organisation or skills', 'ابحث بالعنوان أو الجهة أو المهارات')} className="min-w-[220px] flex-1 rounded-xl border bg-white px-3 py-2.5 text-sm" value={search} onChange={(e) => setSearch(e.target.value)}/><select aria-label={t('Filter opportunity type', 'تصفية نوع الفرصة')} className="rounded-xl border bg-white px-3 py-2 text-sm" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}><option value="all">{t('All types', 'كل الأنواع')}</option>{TYPES.map((key) => <option key={key} value={key}>{lang === 'ar' ? LABELS[key][1] : LABELS[key][0]}</option>)}</select></div>

    {loading ? <p role="status" className="rounded-xl border bg-white p-6 text-sm">{t('Loading opportunities…', 'جارٍ تحميل الفرص…')}</p> : visible.length === 0 ? <div className="rounded-2xl border border-dashed bg-white p-8 text-center"><BriefcaseBusiness className="mx-auto h-8 w-8 text-[#B81104]"/><h2 className="mt-3 font-bold">{t('No opportunities found', 'لا توجد فرص متاحة')}</h2><p className="mt-1 text-sm text-[#6E645D]">{t('Published internships and training opportunities will appear here.', 'ستظهر هنا فرص التدريب المنشورة.')}</p></div> : <div className="grid gap-4 lg:grid-cols-2">{visible.map((item) => {
      const application = applicationByOpportunity.get(item.id);
      const deadlinePassed = item.application_deadline && new Date(item.application_deadline).getTime() < Date.now();
      const isOpen = item.status === 'published' && !deadlinePassed;
      return <article key={item.id} className="rounded-2xl border border-[#E8E3D9] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="rounded-full bg-[#FFF4D4] px-3 py-1 text-[11px] font-bold text-[#80540D]">{lang === 'ar' ? LABELS[item.opportunity_type]?.[1] : LABELS[item.opportunity_type]?.[0]}</span>{canManage && <span className="text-xs font-semibold">{label(item.status)}</span>}</div>
        <h2 className="mt-3 text-lg font-extrabold">{item.title}</h2><p className="mt-1 text-sm font-semibold text-[#6E645D]">{item.organization_name}</p>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[#554A42]">{item.description}</p>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[#6E645D]">{item.location_text && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4"/>{item.location_text}</span>}<span>{item.work_mode === 'remote' ? t('Remote', 'عن بُعد') : item.work_mode === 'hybrid' ? t('Hybrid', 'هجين') : t('On site', 'من مقر العمل')}</span>{item.is_paid && <span>{t('Paid', 'مدفوعة')}{item.compensation_text ? ` · ${item.compensation_text}` : ''}</span>}{item.application_deadline && <span className="inline-flex items-center gap-1"><CalendarDays className="h-4 w-4"/>{t('Deadline', 'آخر موعد')}: {dateLabel(item.application_deadline, lang)}</span>}</div>
        {item.eligibility_text && <p className="mt-3 text-xs text-[#6E645D]"><strong>{t('Eligibility', 'الشروط')}:</strong> {item.eligibility_text}</p>}
        {item.required_skills?.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{item.required_skills.map((skill) => <span key={skill} className="rounded-full bg-[#F4F0E8] px-2.5 py-1 text-[11px]">{skill}</span>)}</div>}
        {item.application_url && <a href={item.application_url} target="_blank" rel="noreferrer" className="mt-3 inline-block text-xs font-bold text-[#176B45] underline">{t('External application details', 'تفاصيل التقديم الخارجي')}</a>}
        <div className="mt-5 border-t border-[#F0ECE5] pt-4">
          {canManage ? <div className="flex flex-wrap gap-2">{item.status !== 'published' && <button type="button" disabled={!!saving} onClick={() => setOpportunityStatus(item, 'published')} className="rounded-lg bg-[#176B45] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{t('Publish', 'نشر')}</button>}{item.status !== 'closed' && <button type="button" disabled={!!saving} onClick={() => setOpportunityStatus(item, 'closed')} className="rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50">{t('Close applications', 'إغلاق التقديم')}</button>}{item.status === 'draft' && <button type="button" disabled={!!saving} onClick={() => setOpportunityStatus(item, 'draft')} className="rounded-lg border px-3 py-2 text-xs disabled:opacity-50">{t('Keep as draft', 'إبقاء كمسودة')}</button>}</div>
          : application ? <div className="flex flex-wrap items-center justify-between gap-2"><span className="inline-flex items-center gap-1 text-xs font-bold text-[#176B45]"><CheckCircle2 className="h-4 w-4"/>{label(application.status)}</span>{['submitted', 'under_review'].includes(application.status) && <button type="button" disabled={!!saving} onClick={() => withdraw(application)} className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50"><XCircle className="h-4 w-4"/>{t('Withdraw application', 'سحب الطلب')}</button>}</div>
          : canApply && isOpen ? <div className="space-y-2"><label className="block text-xs font-semibold">{t('Why are you a good fit? (30–5,000 characters)', 'لماذا أنت مناسب لهذه الفرصة؟ (من 30 إلى 5000 حرف)')}<textarea rows={3} maxLength={5000} minLength={30} className={inputClass} value={applicationDrafts[item.id] || ''} onChange={(e) => setApplicationDrafts((old) => ({ ...old, [item.id]: e.target.value }))}/></label><button type="button" disabled={!!saving || (applicationDrafts[item.id] || '').trim().length < 30} onClick={() => apply(item)} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#B81104] px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Send className="h-4 w-4"/>{saving === item.id ? t('Submitting…', 'جارٍ الإرسال…') : t('Apply now', 'تقدم الآن')}</button></div>
          : <p className="text-xs font-semibold text-[#6E645D]">{item.status === 'closed' || deadlinePassed ? t('Applications are closed.', 'التقديم مغلق.') : t('This opportunity is not open for applications yet.', 'التقديم غير متاح لهذه الفرصة حالياً.')}</p>}
        </div>
      </article>;
    })}</div>}



    {role === 'Student' && <section className="space-y-3">
      <div><h2 className="text-lg font-extrabold">{t('Submit a certificate or training form', 'Submit a certificate or training form')}</h2><p className="text-xs text-[#6E645D]">{t('Submit either document independently. You do not need to apply for an internship or training opportunity first.', 'Submit either document independently. You do not need to apply for an internship or training opportunity first.')}</p></div>
      <form onSubmit={submitIndependentDocument} className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">{t('Document type', 'Document type')}<select name="document_type" required className={inputClass}><option value="certificate">{t('Certificate', 'Certificate')}</option><option value="training_form">{t('Training form', 'Training form')}</option></select></label>
        <label className="text-sm font-semibold">{t('Document title', 'Document title')}<input name="title" required maxLength={180} className={inputClass} placeholder={t('Enter document title', 'Enter document title')}/></label>
        <label className="text-sm font-semibold sm:col-span-2">{t('Attach file (PDF, Word, JPG, PNG, WebP; max 20 MB)', 'Attach file (PDF, Word, JPG, PNG, WebP; max 20 MB)')}<input name="attachment" required type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp" className={inputClass}/></label>
        <div className="sm:col-span-2"><button type="submit" disabled={!!saving} className="rounded-lg bg-[#B81104] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving === 'independent-document' ? t('Uploading...', 'Uploading...') : t('Submit document', 'Submit document')}</button></div>
      </form>
      <div className="space-y-2">{documentSubmissions.length === 0 ? <p className="rounded-xl border bg-white p-4 text-sm text-[#6E645D]">{t('You have not submitted any documents yet.', 'You have not submitted any documents yet.')}</p> : documentSubmissions.map((submission) => <article key={submission.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4"><div><strong className="text-sm">{submission.title}</strong><p className="mt-1 text-xs text-[#6E645D]">{submission.document_type === 'certificate' ? t('Certificate', 'Certificate') : t('Training form', 'Training form')} | {submission.attachment_name} | {dateLabel(submission.submitted_at, lang)}</p><p className="mt-1 text-xs font-semibold">{t('Status', 'Status')}: {submission.status === 'pending' ? t('Pending review', 'Pending review') : submission.status === 'approved' ? t('Approved', 'Approved') : t('Rejected', 'Rejected')}</p>{submission.rejection_reason && <p className="mt-1 text-xs text-red-700">{submission.rejection_reason}</p>}</div><span className="rounded-lg border px-3 py-1.5 text-xs font-semibold">{submission.status === 'pending' ? t('Awaiting review', 'Awaiting review') : submission.status === 'approved' ? t('Approved', 'Approved') : t('Rejected', 'Rejected')}</span></article>)}</div>
    </section>}

    {role === 'Student' && <section className="space-y-3">
      <div><h2 className="text-lg font-extrabold">{t('Submit training certificates', 'Submit training certificates')}</h2><p className="text-xs text-[#6E645D]">{t('Upload the certificate for a completed internship or training record. Administrators verify it and record the duration in weeks.', 'Upload the certificate for a completed internship or training record. Administrators verify it and record the duration in weeks.')}</p></div>
      {applications.filter((item) => item.status === 'shortlisted').length === 0
        ? <p className="rounded-xl border bg-white p-4 text-sm text-[#6E645D]">{t('Certificates can be submitted after an internship or training application has been accepted.', 'Certificates can be submitted after an internship or training application has been accepted.')}</p>
        : applications.filter((item) => item.status === 'shortlisted').map((application) => {
          const existing = careerRecords.certificates.find((item) => item.application_id === application.id && ['pending', 'approved'].includes(item.status));
          const opportunity = opportunities.find((item) => item.id === application.opportunity_id);
          return <article key={application.id} className="rounded-xl border bg-white p-4">
            <strong className="text-sm">{opportunity?.title || t('Training record', 'Training record')}</strong>
            {existing ? <p className="mt-2 text-sm text-[#6E645D]">{t('Certificate status', 'Certificate status')}: <strong>{existing.status === 'pending' ? t('Pending review', 'Pending review') : t('Approved', 'Approved')}</strong>{existing.weeks ? ' - ' + existing.weeks + ' ' + t('weeks', 'weeks') : ''}</p>
              : <form className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => submitCertificate(application, event)}>
                <input name="title" required maxLength={180} placeholder={t('Certificate title', 'Certificate title')} className={inputClass}/>
                <input name="attachment" required type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" className={inputClass}/>
                <button type="submit" disabled={!!saving} className="rounded-lg bg-[#B81104] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{saving === application.id ? t('Uploading...', 'Uploading...') : t('Submit certificate', 'Submit certificate')}</button>
              </form>}
          </article>;
        })}
    </section>}

    {!canManage && <section className="space-y-3">
      <h2 className="text-lg font-extrabold">{t('My training history & certificates', 'My training history & certificates')}</h2>
      <div className="grid gap-3 lg:grid-cols-2">
        <article className="rounded-xl border bg-white p-4">
          <h3 className="font-bold">{t('Participation history', 'Participation history')}</h3>
          {careerRecords.participation.length === 0 ? <p className="mt-2 text-sm text-[#6E645D]">{t('No participation records yet.', 'No participation records yet.')}</p> : careerRecords.participation.map((record) => <div key={record.id} className="mt-3 border-t pt-3">
            <strong className="text-sm">{record.opportunity_title} - {record.milestone}</strong>
            <p className="text-xs text-[#6E645D]">{record.organization_name} - {dateLabel(record.recorded_at, lang)}{record.hours != null ? ' - ' + record.hours + ' ' + t('hours', 'hours') : ''}</p>
            {record.details && <p className="mt-1 text-sm">{record.details}</p>}
          </div>)}
        </article>
        <article className="rounded-xl border bg-white p-4">
          <h3 className="font-bold">{t('Certificates', 'Certificates')}</h3>
          {careerRecords.certificates.length === 0 ? <p className="mt-2 text-sm text-[#6E645D]">{t('No certificates have been issued yet.', 'No certificates have been issued yet.')}</p> : careerRecords.certificates.map((certificate) => <div key={certificate.id} className="mt-3 border-t pt-3">
            <strong className="text-sm">{certificate.title}</strong>
            <p className="text-xs text-[#6E645D]">{certificate.opportunity_title} - {certificate.certificate_number || certificate.status} - {dateLabel(certificate.issued_on || certificate.submitted_at, lang)}</p>
            {certificate.weeks != null && <p className="mt-1 text-xs font-semibold text-[#176B45]">{certificate.weeks} {t('verified weeks', 'verified weeks')}</p>}
            {certificate.status === 'rejected' && certificate.rejection_reason && <p className="mt-1 text-xs text-red-700">{certificate.rejection_reason}</p>}
            {certificate.verification_url && <a className="mt-1 inline-block text-xs font-bold text-[#176B45] underline" href={certificate.verification_url} target="_blank" rel="noreferrer">{t('Verify certificate', 'Verify certificate')}</a>}
          </div>)}
        </article>
      </div>
    </section>}


    {canManage && <section className="space-y-3">
      <div><h2 className="text-lg font-extrabold">{t('Independent document submissions', 'Independent document submissions')}</h2><p className="text-xs text-[#6E645D]">{t('Review certificates and training forms submitted without an internship application.', 'Review certificates and training forms submitted without an internship application.')}</p></div>
      {documentSubmissions.filter((item) => item.status === 'pending').length === 0 ? <p className="rounded-xl border bg-white p-4 text-sm text-[#6E645D]">{t('No independent documents are waiting for review.', 'No independent documents are waiting for review.')}</p> : documentSubmissions.filter((item) => item.status === 'pending').map((submission) => <article key={submission.id} className="rounded-xl border bg-white p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><strong className="text-sm">{submission.title}</strong><p className="mt-1 text-xs text-[#6E645D]">{submission.document_type === 'certificate' ? t('Certificate', 'Certificate') : t('Training form', 'Training form')} | {submission.attachment_name}</p><p className="mt-1 text-xs text-[#6E645D]">{t('Student ID', 'Student ID')}: {submission.student_id} | {dateLabel(submission.submitted_at, lang)}</p></div><button type="button" onClick={() => openIndependentAttachment(submission)} className="rounded-lg border px-3 py-2 text-xs font-semibold">{t('View attachment', 'View attachment')}</button></div><div className="mt-3 flex gap-2"><button type="button" disabled={!!saving} onClick={() => reviewIndependentDocument(submission, 'approved')} className="rounded-lg bg-[#176B45] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{t('Approve', 'Approve')}</button><button type="button" disabled={!!saving} onClick={() => reviewIndependentDocument(submission, 'rejected')} className="rounded-lg border border-red-200 px-4 py-2 text-xs font-semibold text-red-700 disabled:opacity-50">{t('Reject', 'Reject')}</button></div></article>)}
    </section>}

    {canManage && <section className="space-y-3">
      <div><h2 className="text-lg font-extrabold">{t('Certificate review', 'Certificate review')}</h2><p className="text-xs text-[#6E645D]">{t('Review the uploaded evidence. Approval requires the verified training duration in weeks.', 'Review the uploaded evidence. Approval requires the verified training duration in weeks.')}</p></div>
      {careerRecords.certificates.filter((item) => item.status === 'pending').length === 0
        ? <p className="rounded-xl border bg-white p-4 text-sm text-[#6E645D]">{t('No certificates are waiting for review.', 'No certificates are waiting for review.')}</p>
        : careerRecords.certificates.filter((item) => item.status === 'pending').map((certificate) => {
          const draft = certificateReviewDrafts[certificate.id] || {};
          return <article key={certificate.id} className="rounded-xl border bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><strong className="text-sm">{certificate.title}</strong><p className="mt-1 text-xs text-[#6E645D]">{certificate.opportunity_title} - {certificate.organization_name} - {t('Student ID', 'Student ID')}: {certificate.student_id}</p><p className="mt-1 text-xs text-[#6E645D]">{certificate.attachment_name}</p></div><button type="button" onClick={() => openCertificateAttachment(certificate)} className="rounded-lg border px-3 py-2 text-xs font-semibold">{t('View attachment', 'View attachment')}</button></div>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <label className="text-xs font-semibold">{t('Verified duration (weeks)', 'Verified duration (weeks)')}<input type="number" min="1" max="520" step="1" className={inputClass} value={draft.weeks || ''} onChange={(e) => setCertificateReviewDrafts((old) => ({ ...old, [certificate.id]: { ...old[certificate.id], weeks: e.target.value } }))}/></label>
              <label className="text-xs font-semibold">{t('Certificate number (optional)', 'Certificate number (optional)')}<input maxLength="100" className={inputClass} value={draft.certificateNumber || ''} onChange={(e) => setCertificateReviewDrafts((old) => ({ ...old, [certificate.id]: { ...old[certificate.id], certificateNumber: e.target.value } }))}/></label>
              <label className="text-xs font-semibold">{t('Rejection reason (if rejecting)', 'Rejection reason (if rejecting)')}<input maxLength="2000" className={inputClass} value={draft.rejectionReason || ''} onChange={(e) => setCertificateReviewDrafts((old) => ({ ...old, [certificate.id]: { ...old[certificate.id], rejectionReason: e.target.value } }))}/></label>
            </div>
            <div className="mt-3 flex gap-2"><button type="button" disabled={!!saving} onClick={() => reviewCertificate(certificate, 'approved')} className="rounded-lg bg-[#176B45] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{t('Approve certificate', 'Approve certificate')}</button><button type="button" disabled={!!saving} onClick={() => reviewCertificate(certificate, 'rejected')} className="rounded-lg border border-red-200 px-4 py-2 text-xs font-semibold text-red-700 disabled:opacity-50">{t('Reject certificate', 'Reject certificate')}</button></div>
          </article>;
        })}
    </section>}

    {canManage && <section className="space-y-3"><div><h2 className="text-lg font-extrabold">{t('Application review', 'مراجعة الطلبات')}</h2><p className="text-xs text-[#6E645D]">{t('Applicant statements are visible only to the applicant and authorised career managers.', 'بيانات المتقدمين لا تظهر إلا للمتقدم ومديري الفرص المخولين.')}</p></div>
      {applications.length === 0 ? <p className="rounded-xl border bg-white p-4 text-sm text-[#6E645D]">{t('No applications received yet.', 'لم يتم استلام طلبات بعد.')}</p> : applications.map((application) => <article key={application.id} className="rounded-xl border bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{opportunities.find((item) => item.id === application.opportunity_id)?.title || t('Opportunity', 'الفرصة')}</strong><span className="text-xs font-semibold">{label(application.status)}</span></div><p className="mt-2 text-xs text-[#6E645D]">{t('Applicant ID', 'رقم المتقدم')}: {application.student_id} · {dateLabel(application.submitted_at, lang)}</p><p className="mt-2 whitespace-pre-wrap text-sm">{application.statement}</p>
        {application.status === 'shortlisted' && <div className="mt-4 grid gap-3 rounded-lg bg-[#F8F6F1] p-3 sm:grid-cols-2">
          <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); addParticipation(application); }}>
            <strong className="text-xs">Record participation</strong>
            <input required maxLength={120} placeholder="Milestone" className={inputClass} value={participationDrafts[application.id]?.milestone || ''} onChange={(e) => setParticipationDrafts((old) => ({ ...old, [application.id]: { ...old[application.id], milestone: e.target.value } }))}/>
            <input maxLength={3000} placeholder="Details (optional)" className={inputClass} value={participationDrafts[application.id]?.details || ''} onChange={(e) => setParticipationDrafts((old) => ({ ...old, [application.id]: { ...old[application.id], details: e.target.value } }))}/>
            <input type="number" min="0" max="100000" step="0.25" placeholder="Hours (optional)" className={inputClass} value={participationDrafts[application.id]?.hours || ''} onChange={(e) => setParticipationDrafts((old) => ({ ...old, [application.id]: { ...old[application.id], hours: e.target.value } }))}/>
            <button disabled={!!saving} className="rounded-lg bg-[#176B45] px-3 py-2 text-xs font-bold text-white">Add participation</button>
          </form>
          <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); issueCertificate(application); }}>
            <strong className="text-xs">Issue certificate</strong>
            <input required maxLength={180} placeholder="Certificate title" className={inputClass} value={certificateDrafts[application.id]?.title || ''} onChange={(e) => setCertificateDrafts((old) => ({ ...old, [application.id]: { ...old[application.id], title: e.target.value } }))}/>
            <input required maxLength={100} placeholder="Certificate number" className={inputClass} value={certificateDrafts[application.id]?.certificateNumber || ''} onChange={(e) => setCertificateDrafts((old) => ({ ...old, [application.id]: { ...old[application.id], certificateNumber: e.target.value } }))}/>
            <input type="date" className={inputClass} value={certificateDrafts[application.id]?.issuedOn || ''} onChange={(e) => setCertificateDrafts((old) => ({ ...old, [application.id]: { ...old[application.id], issuedOn: e.target.value } }))}/>
            <input type="url" placeholder="Verification URL (optional)" className={inputClass} value={certificateDrafts[application.id]?.verificationUrl || ''} onChange={(e) => setCertificateDrafts((old) => ({ ...old, [application.id]: { ...old[application.id], verificationUrl: e.target.value } }))}/>
            <button disabled={!!saving} className="rounded-lg bg-[#B81104] px-3 py-2 text-xs font-bold text-white">Issue certificate</button>
          </form>
        </div>}
{!['shortlisted', 'rejected', 'withdrawn'].includes(application.status) && <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={!!saving} onClick={() => review(application, 'under_review')} className="rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50">{t('Mark under review', 'وضع قيد المراجعة')}</button><button type="button" disabled={!!saving} onClick={() => review(application, 'shortlisted')} className="rounded-lg bg-[#176B45] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{t('Shortlist', 'إدراج بالقائمة المختصرة')}</button><button type="button" disabled={!!saving} onClick={() => review(application, 'rejected')} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50">{t('Reject', 'رفض')}</button></div>}</article>)}
    </section>}
  </section>;
}

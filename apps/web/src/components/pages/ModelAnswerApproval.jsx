import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

// Drafts the AI wrote, edited or not, need a teacher's approval; teacher-written answers do not.
const isAiDraft = (item) => item.origin === 'ai_generated' || item.origin === 'ai_edited';

export function ModelAnswerApproval() {
  const { api, t, lang } = useCohort();
  const [items, setItems] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [selectedAssessment, setSelectedAssessment] = useState('');
  const [drafts, setDrafts] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const [answerResult, assessmentResult] = await Promise.all([
      supabase.from('model_answers')
        .select('id,assessment_id,question_id,body,storage_path,origin,approved_by,approved_at,created_at,questions(stem),assessments!inner(title,offering_id,model_answers_release_at,status)')
        .order('created_at', { ascending: false }).limit(100),
      supabase.from('assessments')
        .select('id,title,status,created_at')
        .order('created_at', { ascending: false }).limit(100),
    ]);
    if (answerResult.error) setError(answerResult.error.message);
    else {
      setItems(answerResult.data || []);
      setDrafts(Object.fromEntries((answerResult.data || []).map((item) => [item.id, item.body || ''])));
    }
    if (assessmentResult.error) setError((current) => current || assessmentResult.error.message);
    else {
      setAssessments(assessmentResult.data || []);
      setSelectedAssessment((current) => current || assessmentResult.data?.[0]?.id || '');
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function generate() {
    if (!selectedAssessment) return;
    setBusy('generate'); setError('');
    try {
      await api.teachingStaffGenerateModelAnswers({ assessmentId: selectedAssessment, language: lang === 'ar' ? 'ar' : 'en' });
      await load();
    } catch (cause) {
      setError(cause?.message || t('Model-answer drafts could not be generated.', 'تعذر إنشاء مسودات الإجابات النموذجية.'));
    } finally { setBusy(''); }
  }

  async function save(item) {
    const body = (drafts[item.id] || '').trim();
    if (body.length < 20) { setError(t('A model answer must contain at least 20 characters.', 'يجب ألا تقل الإجابة النموذجية عن ٢٠ حرفًا.')); return; }
    setBusy(item.id); setError('');
    try {
      await api.teachingStaffUpdateModelAnswer(item.id, body);
      await load();
    } catch (cause) {
      setError(cause?.message || t('The edited answer could not be saved.', 'تعذر حفظ الإجابة المعدلة.'));
    } finally { setBusy(''); }
  }

  async function approve(item) {
    setBusy(item.id); setError('');
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) { setError(authError?.message || 'Please sign in again.'); setBusy(''); return; }
    const { error: updateError } = await supabase.from('model_answers').update({ approved_by: auth.user.id, approved_at: new Date().toISOString() }).eq('id', item.id);
    if (updateError) setError(updateError.message); else await load();
    setBusy('');
  }

  async function release(item) {
    setBusy(item.id); setError('');
    const { error: updateError } = await supabase.from('assessments').update({ model_answers_release_at: new Date().toISOString() }).eq('id', item.assessment_id);
    if (updateError) setError(updateError.message); else await load();
    setBusy('');
  }

  return <section className="space-y-3 rounded-2xl border border-[#E8E3D9] p-4">
    <div>
      <h3 className="font-bold">{t('Model answer generation, review & release', 'إنشاء الإجابات النموذجية ومراجعتها ونشرها')}</h3>
      <p className="text-xs text-[#6E645D]">{t('Generate a draft for each assessment question, edit it, approve it, then release approved answers to enrolled students. AI drafts are never published automatically.', 'أنشئ مسودة لكل سؤال، ثم عدّلها واعتمدها قبل إتاحتها للطلاب. لا تُنشر مسودات الذكاء الاصطناعي تلقائيًا.')}</p>
    </div>
    <div className="flex flex-wrap items-end gap-2 rounded-xl bg-[#F7F4ED] p-3">
      <label className="min-w-[220px] flex-1 text-xs font-bold">
        {t('Assessment', 'التقييم')}
        <select value={selectedAssessment} onChange={(event) => setSelectedAssessment(event.target.value)} className="mt-1 block w-full rounded-lg border border-[#E5DCCF] bg-white px-3 py-2 text-sm">
          <option value="">{t('Choose an assessment', 'اختر تقييمًا')}</option>
          {assessments.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      <button type="button" onClick={generate} disabled={!selectedAssessment || !!busy || loading} className="rounded-lg bg-[#B81104] px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">
        {busy === 'generate' ? t('Generating drafts…', 'جارٍ إنشاء المسودات…') : t('Generate model answers', 'إنشاء الإجابات النموذجية')}
      </button>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {loading ? <p className="text-sm">{t('Loading model answers…', 'جارٍ تحميل الإجابات النموذجية…')}</p> : items.length === 0 ? <p className="text-sm text-[#6E645D]">{t('No model answers are available for your teaching sections yet.', 'لا توجد إجابات نموذجية لمقرراتك حتى الآن.')}</p> : items.map((item) => {
      const assessment = item.assessments || {};
      const approved = !!item.approved_at;
      const releaseDue = !!assessment.model_answers_release_at && new Date(assessment.model_answers_release_at).getTime() <= Date.now();
      // Students only ever see approved answers, so an unapproved draft is never "released".
      const released = approved && releaseDue;
      return <article key={item.id} className="space-y-2 rounded-xl border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-sm">{assessment.title || t('Assessment', 'التقييم')}</strong>
          <span className="text-xs font-semibold">{isAiDraft(item) ? 'AI' : t('Teacher', 'المعلم')} · {approved ? t('Approved', 'معتمد') : t('Awaiting approval', 'بانتظار الاعتماد')}</span>
        </div>
        {item.questions?.stem && <p className="text-sm font-semibold text-[#514740]">{item.questions.stem}</p>}
        {!approved && item.body && <textarea value={drafts[item.id] ?? item.body} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: event.target.value }))} rows={5} className="w-full rounded-lg border border-[#E5DCCF] bg-white p-3 text-sm leading-6" aria-label={t('Edit model answer', 'تعديل الإجابة النموذجية')} />}
        {approved && item.body && <p className="whitespace-pre-wrap text-sm leading-6">{item.body}</p>}
        {item.storage_path && <p className="text-xs text-[#6E645D]">{t('Attached answer file', 'ملف الإجابة المرفق')}: {item.storage_path}</p>}
        <p className="text-xs text-[#6E645D]">{released ? t('Released to students', 'تم إتاحتها للطلاب') : !approved ? t('Hidden from students until approved', 'مخفية عن الطلاب حتى الاعتماد') : assessment.model_answers_release_at ? t('Release scheduled', 'موعد الإتاحة مجدول') : t('Not released', 'لم تُتح للطلاب')}</p>
        <div className="flex flex-wrap gap-2">
          {!approved && <button type="button" disabled={!!busy} onClick={() => save(item)} className="rounded-lg border border-[#B81104] px-3 py-2 text-xs font-bold text-[#960D03] disabled:opacity-50">{busy === item.id ? t('Saving…', 'جارٍ الحفظ…') : t('Save edits', 'حفظ التعديلات')}</button>}
          {isAiDraft(item) && !approved && <button type="button" disabled={!!busy} onClick={() => approve(item)} className="rounded-lg bg-[#176B45] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy === item.id ? t('Saving…', 'جارٍ الحفظ…') : t('Approve answer', 'اعتماد الإجابة')}</button>}
          {approved && !released && <button type="button" disabled={!!busy} onClick={() => release(item)} className="rounded-lg border border-[#B81104] px-3 py-2 text-xs font-bold text-[#960D03] disabled:opacity-50">{busy === item.id ? t('Saving…', 'جارٍ الحفظ…') : t('Release to students now', 'إتاحة الإجابة للطلاب الآن')}</button>}
        </div>
      </article>;
    })}
  </section>;
}

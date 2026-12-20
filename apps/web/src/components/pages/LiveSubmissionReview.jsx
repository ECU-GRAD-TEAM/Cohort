import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RefreshCw, Send } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

export function LiveSubmissionReview() {
  const { t, lang, api } = useCohort();
  const [rows, setRows] = useState([]);
  const [names, setNames] = useState({});
  const [selectedId, setSelectedId] = useState('');
  const [answers, setAnswers] = useState([]);
  const [score, setScore] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data, error: queryError } = await supabase.from('submissions')
      .select('id,tenant_id,assessment_id,offering_id,student_id,attempt_no,status,started_at,submitted_at,is_late,assessments!inner(title,kind,max_score,rubric_id,instructions)')
      .in('status', ['submitted', 'graded']).order('submitted_at', { ascending: false }).limit(150);
    if (queryError) setError(queryError.message);
    else {
      setRows(data || []);
      const ids = [...new Set((data || []).map((row) => row.student_id))];
      if (ids.length) {
        const { data: profiles, error: profileError } = await supabase.from('person_profiles').select('user_id,display_name').in('user_id', ids);
        if (profileError) setError(profileError.message);
        else setNames(Object.fromEntries((profiles || []).map((user) => [user.user_id, user.display_name || user.user_id])));
      }
      setSelectedId((current) => (data || []).some((row) => row.id === current) ? current : (data || []).find((row) => row.status === 'submitted')?.id || data?.[0]?.id || '');
    }
    setLoading(false);
  }, []);

  const selected = useMemo(() => rows.find((row) => row.id === selectedId), [rows, selectedId]);

  const loadAnswers = useCallback(async (submissionId) => {
    setAnswers([]); setScore(''); setFeedback(''); setAiSuggestion(null);
    if (!submissionId) return;
    const { data, error: answerError } = await supabase.from('submission_answers')
      .select('id,question_id,position,response,response_text,questions!inner(stem,type,content,default_points),assessment_questions!inner(points)')
      .eq('submission_id', submissionId).order('position');
    if (answerError) setError(answerError.message); else setAnswers(data || []);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadAnswers(selectedId); }, [selectedId, loadAnswers]);

  async function generateAiSuggestion() {
    if (!selected || selected.status !== 'submitted') return;
    setAiBusy(true); setError(''); setAiSuggestion(null);
    try {
      const result = await api.teachingStaffGradeSuggestion(selected.id);
      setAiSuggestion(result);
      setNotice(t('AI suggestions saved for instructor review. Refresh the AI grading review panel to decide on them.', 'AI suggestions saved for instructor review. Refresh the AI grading review panel to decide on them.'));
    } catch (suggestionError) {
      setError(suggestionError?.message || t('Could not generate and save AI grading suggestions.', 'Could not generate and save AI grading suggestions.'));
    } finally { setAiBusy(false); }
  }

  async function saveGrade() {
    if (!selected || selected.status !== 'submitted') return;
    const numericScore = Number(score);
    const maximum = Number(selected.assessments?.max_score);
    if (!Number.isFinite(numericScore) || numericScore < 0 || !Number.isFinite(maximum) || maximum <= 0 || numericScore > maximum) {
      setError(t('Enter a score between zero and the assessment maximum.', 'أدخل درجة بين صفر والدرجة القصوى للتقييم.')); return;
    }
    setBusy(true); setError(''); setNotice('');
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) { setError(authError?.message || t('Please sign in again.', 'يرجى تسجيل الدخول مرة أخرى.')); setBusy(false); return; }
    const { data: user, error: userError } = await supabase.from('users').select('tenant_id').eq('id', authData.user.id).single();
    if (userError || !user?.tenant_id) { setError(userError?.message || t('Could not verify your university account.', 'تعذر التحقق من حسابك الجامعي.')); setBusy(false); return; }
    const { data: enrollment, error: enrollmentError } = await supabase.from('enrollments').select('id').eq('student_id', selected.student_id).eq('offering_id', selected.offering_id).maybeSingle();
    if (enrollmentError || !enrollment?.id) { setError(enrollmentError?.message || t('No matching enrolment was found; no grade was saved.', 'لم يتم العثور على تسجيل مطابق؛ لم تُحفظ الدرجة.')); setBusy(false); return; }
    const { data: existing, error: existingError } = await supabase.from('grade_entries').select('id,status').eq('assessment_id', selected.assessment_id).eq('student_id', selected.student_id).eq('status', 'published').limit(1);
    if (existingError) { setError(existingError.message); setBusy(false); return; }
    if (existing?.length) { setError(t('A published grade already exists. Use the formal grade-review correction process instead.', 'توجد درجة منشورة بالفعل. استخدم إجراء مراجعة الدرجة الرسمي للتصحيح.')); setBusy(false); return; }
    const { error: insertError } = await supabase.from('grade_entries').insert({
      tenant_id: user.tenant_id, enrollment_id: enrollment.id, student_id: selected.student_id,
      offering_id: selected.offering_id, assessment_id: selected.assessment_id,
      score: numericScore, max_score: maximum, status: 'draft', source: 'teacher', feedback: feedback.trim() || null,
    });
    if (insertError) { setError(insertError.message); setBusy(false); return; }
    const { error: updateError } = await supabase.from('submissions').update({ status: 'graded' }).eq('id', selected.id);
    if (updateError) setError(t('Draft grade saved, but submission status could not be updated: ', 'تم حفظ الدرجة كمسودة، لكن تعذر تحديث حالة التسليم: ') + updateError.message);
    else setNotice(t('Draft grade saved. It remains unpublished pending the university grade-release process.', 'تم حفظ الدرجة كمسودة. تظل غير منشورة لحين استكمال إجراء اعتماد الدرجات بالجامعة.'));
    await load(); setBusy(false);
  }

  const fmt = (value) => value ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
  const renderResponse = (answer) => {
    const response = answer.response ?? answer.response_text;
    if (response == null || response === '') return t('No response', 'لا توجد إجابة');
    if (typeof response === 'string') return response;
    try { return JSON.stringify(response); } catch { return String(response); }
  };

  return <section className="space-y-4 rounded-2xl border border-[#E8E3D9] bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-extrabold">{t('Live assessment submissions', 'تسليمات التقييم الفعلية')}</h2><p className="mt-1 text-sm text-[#6E645D]">{t('Review submitted attempts and save teacher grades as unpublished drafts.', 'راجع المحاولات المسلّمة واحفظ درجات المدرّس كمسودات غير منشورة.')}</p></div><button type="button" onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold"><RefreshCw className="h-4 w-4" />{t('Refresh', 'تحديث')}</button></div>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {loading ? <p className="text-sm text-[#6E645D]">{t('Loading submissions…', 'جارٍ تحميل التسليمات…')}</p> : rows.length === 0 ? <p className="rounded-xl border border-dashed p-4 text-sm text-[#6E645D]">{t('No submitted attempts are available for your teaching sections.', 'لا توجد محاولات مسلّمة متاحة للشعب التي تدرّسها.')}</p> : <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <div className="max-h-[520px] space-y-2 overflow-y-auto">{rows.map((row) => <button type="button" key={row.id} onClick={() => setSelectedId(row.id)} className={`w-full rounded-xl border p-3 text-left ${selectedId === row.id ? 'border-[#B81104] bg-[#FFF9F0]' : 'border-[#E8E3D9] bg-white'}`}><span className="block text-sm font-bold">{row.assessments?.title || t('Assessment', 'تقييم')}</span><span className="mt-1 block text-xs text-[#6E645D]">{names[row.student_id] || row.student_id} · {t('Attempt', 'محاولة')} {row.attempt_no}</span><span className="mt-1 flex flex-wrap gap-2 text-xs"><span className="capitalize">{row.status.replace('_', ' ')}</span><span>{fmt(row.submitted_at)}</span>{row.is_late && <span className="font-bold text-[#B81104]">{t('Late', 'متأخر')}</span>}</span></button>)}</div>
      {selected && <div className="space-y-3"><div className="rounded-xl bg-[#FAF7F0] p-3"><h3 className="font-bold">{selected.assessments?.title}</h3><p className="mt-1 text-xs text-[#6E645D]">{names[selected.student_id] || selected.student_id} · {fmt(selected.submitted_at)} · {t('Maximum', 'الدرجة القصوى')}: {selected.assessments?.max_score ?? '—'}</p></div>
        {selected.status === 'submitted' && <div className="space-y-2 rounded-xl border border-[#D8C9A9] bg-[#FFFCF5] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-bold">{t('AI-assisted rubric grading', 'AI-assisted rubric grading')}</h4><p className="text-xs text-[#6E645D]">{t('Generate a provisional recommendation from this attempt and its rubric. Teacher review is required.', 'Generate a provisional recommendation from this attempt and its rubric. Teacher review is required.')}</p></div><button type="button" disabled={aiBusy || answers.length === 0} onClick={generateAiSuggestion} className="rounded-lg bg-[#3B4C76] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{aiBusy ? t('Generating...', 'Generating...') : t('Generate AI suggestion', 'Generate AI suggestion')}</button></div>{aiSuggestion && <div className="space-y-2 rounded-lg bg-white p-3"><div className="flex flex-wrap gap-3 text-sm"><span>{t('Suggested total', 'Suggested total')}: <strong>{aiSuggestion.total_points} / {selected.assessments?.max_score}</strong></span><span>{t('Confidence', 'Confidence')}: <strong>{Math.round(aiSuggestion.confidence * 100)}%</strong></span></div><p className="text-sm">{aiSuggestion.summary_feedback}</p>{aiSuggestion.answer_scores.map((item, index) => <div key={item.position ?? index} className="rounded-lg border p-2 text-xs"><strong>{t('Question', 'Question')} {(item.position ?? index) + 1}: {item.points}</strong><p>{item.feedback}</p>{Array.isArray(item.flags) && item.flags.length > 0 && <p className="mt-1 text-amber-800">{item.flags.join(' | ')}</p>}{Array.isArray(item.criterion_scores) && item.criterion_scores.map((criterion, ci) => <p key={criterion.criterion_id || ci} className="mt-1">{criterion.rationale} {criterion.quote ? String.fromCharCode(34) + criterion.quote + String.fromCharCode(34) : ''}</p>)}</div>)}{Array.isArray(aiSuggestion.flags) && aiSuggestion.flags.length > 0 && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{t('Review flags', 'Review flags')}: {aiSuggestion.flags.join(' | ')}</p>}<p className="text-xs text-[#6E645D]">{t('AI output is advisory, not a recorded grade. Verify every score and quote before saving.', 'AI output is advisory, not a recorded grade. Verify every score and quote before saving.')}</p><button type="button" onClick={() => { setScore(String(aiSuggestion.total_points)); setFeedback(aiSuggestion.summary_feedback || ''); }} className="rounded-lg border border-[#B81104] px-3 py-2 text-xs font-bold text-[#960D03]">{t('Use suggestion in draft form', 'Use suggestion in draft form')}</button></div>}</div>}
        <div className="max-h-[310px] space-y-2 overflow-y-auto">{answers.length ? answers.map((answer) => <article key={answer.id} className="rounded-xl border p-3"><p className="text-sm font-bold">{answer.position + 1}. {answer.questions?.stem}</p><p className="mt-2 whitespace-pre-wrap text-sm text-[#514740]">{renderResponse(answer)}</p></article>) : <p className="text-sm text-[#6E645D]">{t('No answer details found for this attempt.', 'لا توجد تفاصيل إجابات لهذه المحاولة.')}</p>}</div>
        {selected.status === 'submitted' ? <div className="space-y-2 border-t pt-3"><label className="block text-sm font-semibold">{t('Teacher score', 'درجة المدرّس')}<input type="number" min="0" max={selected.assessments?.max_score || undefined} step="0.01" value={score} onChange={(e) => setScore(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" /></label><label className="block text-sm font-semibold">{t('Feedback (optional)', 'ملاحظات (اختياري)')}<textarea rows="2" value={feedback} onChange={(e) => setFeedback(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" /></label><button type="button" disabled={busy} onClick={saveGrade} className="inline-flex items-center gap-2 rounded-xl bg-[#B81104] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Send className="h-4 w-4" />{busy ? t('Saving…', 'جارٍ الحفظ…') : t('Save draft grade', 'حفظ الدرجة كمسودة')}</button></div> : <p className="flex items-center gap-2 rounded-xl bg-[#F4F1E9] p-3 text-sm"><CheckCircle2 className="h-4 w-4" />{t('This attempt is already marked graded. Review the gradebook for its recorded result.', 'تم وضع علامة التصحيح على هذه المحاولة. راجع سجل الدرجات للاطلاع على النتيجة المسجلة.')}</p>}
      </div>}
    </div>}
  </section>;
}

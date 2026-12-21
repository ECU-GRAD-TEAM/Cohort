import React, { useCallback, useEffect, useState } from 'react';
import { useCohort } from '../../context/CohortContext';

export function StudentAssessmentWorkspace() {
  const { api, t, showToast } = useCohort();
  const [assessments, setAssessments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [savingId, setSavingId] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.studentAssessments();
      setAssessments(result.assessments);
      setError('');
    } catch (err) {
      setError(err?.message || t('Could not load your assessments.', 'تعذر تحميل تقييماتك.'));
    } finally { setLoading(false); }
  }, [api, t]);
  useEffect(() => { refresh(); }, [refresh]);

  const openAttempt = async (submissionId) => {
    setBusy(true); setError('');
    try {
      const result = await api.studentAssessmentAttempt(submissionId);
      setAttempt(result.attempt);
      setAnswers(result.answers.map((answer) => ({ ...answer, responseText: answer.responseText || '', response: answer.response ?? (answer.type === 'mcq_multi' ? [] : '') })));
    } catch (err) { setError(err?.message || t('Could not load this attempt.', 'تعذر تحميل المحاولة.')); }
    finally { setBusy(false); }
  };

  const start = async (assessment) => {
    setBusy(true); setError('');
    try {
      const result = await api.startStudentAssessment(assessment.id);
      await openAttempt(result.id);
      await refresh();
    } catch (err) { setError(err?.message || t('Could not start this assessment.', 'تعذر بدء التقييم.')); }
    finally { setBusy(false); }
  };

  const saveAnswer = async (answer) => {
    if (!attempt || attempt.status !== 'in_progress') return;
    setSavingId(answer.id);
    try {
      await api.saveStudentAssessmentAnswer(attempt.id, answer.id, ['mcq_single', 'mcq_multi', 'true_false'].includes(answer.type) ? { response: answer.response } : { responseText: answer.responseText });
    } catch (err) {
      setError(err?.message || t('This answer could not be saved.', 'تعذر حفظ هذه الإجابة.'));
    } finally { setSavingId(''); }
  };

  const updateChoiceAnswer = (answer, response) => {
    const updated = { ...answer, response };
    setAnswers((previous) => previous.map((item) => item.id === answer.id ? updated : item));
    saveAnswer(updated);
  };

  const submit = async () => {
    if (!attempt || attempt.status !== 'in_progress' || busy) return;
    setBusy(true); setError('');
    try {
      for (const answer of answers) {
        await api.saveStudentAssessmentAnswer(attempt.id, answer.id, ['mcq_single', 'mcq_multi', 'true_false'].includes(answer.type) ? { response: answer.response } : { responseText: answer.responseText });
      }
      await api.submitStudentAssessment(attempt.id);
      await openAttempt(attempt.id);
      await refresh();
      showToast(t('Your assessment was submitted.', 'تم تسليم التقييم.'));
    } catch (err) { setError(err?.message || t('The assessment could not be submitted.', 'تعذر تسليم التقييم.')); }
    finally { setBusy(false); }
  };

  const fieldClass = 'w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2.5 text-sm text-[#1A1715]';
  const buttonClass = 'rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50';
  if (attempt) {
    return (
      <section className="space-y-4">
        <div className="cohort-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-[11px] uppercase tracking-widest font-bold text-[#B81104]">{t('Assessment attempt', 'محاولة التقييم')}</p><h2 className="text-xl font-extrabold text-[#1A1715]">{attempt.title}</h2><p className="text-xs text-[#6E645D]">{t('Attempt', 'المحاولة')} {attempt.attemptNo} · {attempt.status}</p></div>
          <button type="button" onClick={() => setAttempt(null)} className={buttonClass + ' border border-[#E5DCCF]'}>{t('Back to assessments', 'العودة للتقييمات')}</button>
        </div>
        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
        {attempt.instructions && <div className="cohort-card rounded-xl p-4 text-sm text-[#6E645D] whitespace-pre-wrap">{attempt.instructions}</div>}
        {answers.map((answer, index) => (
          <article key={answer.id} className="cohort-card rounded-2xl p-5 space-y-3">
            <div className="flex items-start justify-between gap-3"><h3 className="font-bold text-[#1A1715]">{index + 1}. {answer.stem}</h3><span className="shrink-0 text-xs font-bold text-[#6E645D]">{answer.points} {t('pts', 'درجة')}</span></div>
            {answer.type === 'mcq_single' || answer.type === 'true_false' ? <div role="radiogroup" aria-label={answer.stem} className="space-y-2">
              {Object.entries(answer.content?.options || {}).map(([optionId, optionText]) => <label key={optionId} className="flex items-start gap-3 rounded-xl border border-[#E5DCCF] p-3 text-sm">
                <input type="radio" name={`answer-${answer.id}`} disabled={attempt.status !== 'in_progress' || savingId === answer.id} checked={answer.response === optionId} onChange={() => updateChoiceAnswer(answer, optionId)} />
                <span>{answer.type === 'true_false' ? optionId === 'true' ? t('True', '\u0635\u062d\u064a\u062d') : t('False', '\u062e\u0637\u0623') : String(optionText)}</span>
              </label>)}
            </div> : answer.type === 'mcq_multi' ? <div className="space-y-2">
              {Object.entries(answer.content?.options || {}).map(([optionId, optionText]) => <label key={optionId} className="flex items-start gap-3 rounded-xl border border-[#E5DCCF] p-3 text-sm">
                <input type="checkbox" disabled={attempt.status !== 'in_progress' || savingId === answer.id} checked={Array.isArray(answer.response) && answer.response.includes(optionId)} onChange={(event) => { const current = Array.isArray(answer.response) ? answer.response : []; updateChoiceAnswer(answer, event.target.checked ? [...current, optionId] : current.filter((id) => id !== optionId)); }} />
                <span>{String(optionText)}</span>
              </label>)}
            </div> : <textarea rows={5} maxLength={10000} disabled={attempt.status !== 'in_progress'} value={answer.responseText}
              onChange={(event) => setAnswers((previous) => previous.map((item) => item.id === answer.id ? { ...item, responseText: event.target.value } : item))}
              onBlur={() => saveAnswer(answer)} className={fieldClass} placeholder={t('Write your answer...', '\u0627\u0643\u062a\u0628 \u0625\u062c\u0627\u0628\u062a\u0643...')} />}

            <p className="text-[11px] text-[#6E645D]">{savingId === answer.id ? t('Saving…', 'جارٍ الحفظ…') : attempt.status === 'in_progress' ? t('Your answer saves when you leave this field and again before submission.', 'يتم حفظ إجابتك عند مغادرة الحقل ومرة أخرى قبل التسليم.') : t('Submitted response', 'الإجابة المرسلة')}</p>
            {attempt.status !== 'in_progress' && (answer.scorePoints !== null || answer.feedback || answer.explanation) && (
              <div className="rounded-xl border border-[#E8E3D9] bg-[#FFFDF4] p-3 space-y-1">
                <p className="text-xs font-extrabold text-[#1A1715]">{t('Released question feedback', 'ملاحظات السؤال المنشورة')}</p>
                {answer.scorePoints !== null && <p className="text-xs font-bold text-[#146C43]">{t('Score', 'الدرجة')}: {answer.scorePoints}/{answer.points}{answer.isCorrect === null ? '' : answer.isCorrect ? ' · ' + t('Correct', 'صحيح') : ' · ' + t('Review this answer', 'راجع هذه الإجابة')}</p>}
                {answer.feedback && <p className="text-sm text-[#6E645D] whitespace-pre-wrap">{answer.feedback}</p>}
                {answer.explanation && <p className="text-sm text-[#6E645D] whitespace-pre-wrap">{answer.explanation}</p>}
              </div>
            )}
          </article>
        ))}
        {attempt.status === 'in_progress' ? <button type="button" disabled={busy || !answers.length} onClick={submit} className={buttonClass + ' bg-[#146C43] text-white'}>{busy ? t('Submitting…', 'جارٍ التسليم…') : t('Submit assessment', 'تسليم التقييم')}</button> :
          <p className="rounded-xl bg-[#F4EFE6] px-4 py-3 text-sm font-semibold text-[#1A1715]">{t('This attempt has already been submitted. Scores and feedback appear only after the instructor releases them.', 'تم تسليم هذه المحاولة. لن تظهر الدرجات والملاحظات إلا بعد أن ينشرها عضو هيئة التدريس.')}</p>}
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="cohort-card rounded-2xl p-5 space-y-2">
        <p className="text-[11px] uppercase tracking-widest font-bold text-[#B81104]">{t('Published assessments', 'التقييمات المنشورة')}</p>
        <h2 className="text-xl font-extrabold text-[#1A1715]">{t('My assessments', 'تقييماتي')}</h2>
        <p className="text-sm text-[#6E645D]">{t('Only published assessments for your enrolled courses appear here. You can resume an open attempt, and submitted scores remain hidden until release.', 'تظهر هنا التقييمات المنشورة للمقررات المسجل بها فقط. يمكنك استكمال المحاولة المفتوحة، وتظل الدرجات مخفية حتى نشرها.')}</p>
      </div>
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
      {loading ? <p className="text-sm text-[#6E645D]">{t('Loading assessments…', 'جارٍ تحميل التقييمات…')}</p> :
        assessments.length ? <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {assessments.map((assessment) => {
            const remaining = Math.max(0, assessment.maxAttempts - assessment.attemptsUsed);
            const active = Boolean(assessment.activeSubmissionId);
            return <article key={assessment.id} className="cohort-card rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-bold text-[#B81104]">{assessment.courseCode}</span><span className="text-[11px] font-bold uppercase text-[#6E645D]">{assessment.kind.replace('_', ' ')}</span></div>
              <div><h3 className="text-lg font-extrabold text-[#1A1715]">{assessment.title}</h3><p className="text-xs text-[#6E645D]">{assessment.courseTitle}</p></div>
              {assessment.instructions && <p className="text-sm text-[#6E645D] line-clamp-3">{assessment.instructions}</p>}
              <div className="grid grid-cols-2 gap-2 text-xs text-[#6E645D]">
                <span>{t('Attempts used', 'المحاولات المستخدمة')}: {assessment.attemptsUsed}/{assessment.maxAttempts}</span>
                {/* Questions are only readable once an attempt deals them, so 0 means "not known yet". */}
                {assessment.questionCount > 0 && <span>{t('Questions', 'الأسئلة')}: {assessment.questionCount}</span>}
                <span>{t('Due', 'التسليم')}: {assessment.dueAt ? new Date(assessment.dueAt).toLocaleString() : t('No due date', 'بلا موعد')}</span>
                <span>{t('Time limit', 'المدة')}: {assessment.timeLimitMinutes ? assessment.timeLimitMinutes + ' min' : t('None', 'بدون')}</span>
              </div>
              <button type="button" disabled={busy || (!active && remaining <= 0)} onClick={() => start(assessment)} className={buttonClass + ' bg-[#B81104] text-[#FFFACD]'}>
                {active ? t('Resume attempt', 'استكمال المحاولة') : remaining > 0 ? t('Start attempt', 'بدء المحاولة') : t('No attempts remaining', 'لا توجد محاولات متبقية')}
              </button>
            </article>;
          })}
        </div> : <p className="cohort-card rounded-2xl p-6 text-sm text-[#6E645D]">{t('There are no published assessments available for your enrolled courses right now.', 'لا توجد تقييمات منشورة متاحة لمقرراتك المسجل بها حاليًا.')}</p>}
    </section>
  );
}

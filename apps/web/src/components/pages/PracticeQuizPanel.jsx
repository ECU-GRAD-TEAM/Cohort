import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CircleHelp, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

export function PracticeQuizPanel() {
  const { api, lang, t, showToast } = useCohort();
  const [quizzes, setQuizzes] = useState([]);
  const [quiz, setQuiz] = useState(null);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [title, setTitle] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [count, setCount] = useState(10);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try { setQuizzes(await api.practiceQuizzes()); }
    catch { setQuizzes([]); }
  }, [api]);
  useEffect(() => { refresh(); }, [refresh]);

  const openQuiz = async (id) => {
    setBusy(true);
    try {
      const item = await api.practiceQuiz(id);
      setQuiz(item); setAnswers({}); setResult(null);
    } catch (error) { showToast(error.message); }
    finally { setBusy(false); }
  };

  const generate = async (event) => {
    event.preventDefault();
    if (busy || sourceText.trim().length < 300) return;
    setBusy(true);
    try {
      const item = await api.generatePracticeQuiz({
        title: title.trim() || t('My practice quiz', 'اختبار تدريبي'),
        sourceText: sourceText.trim(), count, language: lang === 'ar' ? 'ar' : 'auto',
      });
      setTitle(''); setSourceText('');
      setQuiz(item); setAnswers({}); setResult(null);
      await refresh();
      showToast(t('Practice quiz generated and saved.', 'تم إنشاء الاختبار التدريبي وحفظه.'));
    } catch (error) { showToast(error.message); }
    finally { setBusy(false); }
  };

  const submit = async () => {
    if (!quiz || busy || result || quiz.questions.some((q) => answers[q.id] === undefined)) return;
    setBusy(true);
    try {
      const graded = await api.submitPracticeQuiz(quiz.id, quiz.questions.map((q) => ({
        question_id: q.id, selected_index: answers[q.id],
      })));
      setResult(graded);
      setQuiz((current) => current ? { ...current, attempts: [graded, ...(current.attempts || [])] } : current);
      await refresh();
    } catch (error) { showToast(error.message); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!quiz || busy) return;
    setBusy(true);
    try {
      await api.deletePracticeQuiz(quiz.id);
      setQuiz(null); setAnswers({}); setResult(null); await refresh();
      showToast(t('Practice quiz deleted.', 'تم حذف الاختبار التدريبي.'));
    } catch (error) { showToast(error.message); }
    finally { setBusy(false); }
  };

  return (
    <section className="rounded-2xl border border-[#E9DBA9] bg-[#FFFDF4] p-4 sm:p-5 space-y-4" aria-labelledby="practice-quiz-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CircleHelp className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
          <h3 id="practice-quiz-title" className="text-sm font-extrabold text-[#302521]">{t('Practice quizzes', 'الاختبارات التدريبية')}</h3>
        </div>
        <span className="text-[11px] text-[#6E645D]">{quizzes.length} {t('saved quizzes', 'اختبارات محفوظة')}</span>
      </div>
      {quiz ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><strong className="text-sm text-[#302521]">{quiz.title}</strong>
              <p className="text-[11px] text-[#6E645D]">{quiz.questions.length} {t('questions', 'أسئلة')} · {quiz.attempts?.length || 0} {t('previous attempts', 'محاولات سابقة')}</p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setQuiz(null); setResult(null); setAnswers({}); }} className="rounded-lg border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('All quizzes', 'كل الاختبارات')}</button>
              <button type="button" onClick={remove} disabled={busy} aria-label={t('Delete quiz', 'حذف الاختبار')} className="rounded-lg border border-[#E5DCCF] bg-white p-2 text-[#9E1C0E] disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          </div>
          {result ? (
            <div className="rounded-xl border border-[#E5DCCF] bg-white p-4 space-y-2">
              <p className="text-xs font-bold text-[#6E645D]">{t('Your result', 'نتيجتك')}</p>
              <p className="text-2xl font-extrabold text-[#B81104]">{result.score} / {result.total_questions}</p>
              <p className="text-xs text-[#6E645D]">{Math.round(result.score / result.total_questions * 100)}% · {t('Attempt saved', 'تم حفظ المحاولة')}</p>
              <button type="button" onClick={() => { setAnswers({}); setResult(null); }} className="inline-flex items-center gap-2 rounded-lg border border-[#E5DCCF] px-3 py-2 text-xs font-bold"><RotateCcw className="h-3.5 w-3.5" />{t('Try again', 'أعد المحاولة')}</button>
            </div>
          ) : null}
          <div className="space-y-3">
            {quiz.questions.map((question, index) => {
              const graded = result?.graded?.find((item) => item.question_id === question.id);
              return <div key={question.id} className="rounded-xl border border-[#E5DCCF] bg-white p-3 space-y-2">
                <p className="text-xs font-extrabold text-[#302521]">{index + 1}. <span dir="auto">{question.question}</span></p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {question.options.map((option, optionIndex) => {
                    const selected = answers[question.id] === optionIndex;
                    const correct = graded?.correct_index === optionIndex;
                    return <button key={optionIndex} type="button" disabled={!!result || busy}
                      aria-pressed={selected}
                      onClick={() => setAnswers((previous) => ({ ...previous, [question.id]: optionIndex }))}
                      className={`rounded-lg border px-3 py-2 text-start text-xs transition-colors ${result && correct ? 'border-emerald-500 bg-emerald-50 text-emerald-900' : result && selected ? 'border-red-400 bg-red-50 text-red-900' : selected ? 'border-[#B81104] bg-[#FFF1ED] text-[#302521]' : 'border-[#E5DCCF] hover:border-[#B81104]/50'}`}>
                      <span dir="auto">{option}</span>
                      {result && correct ? <CheckCircle2 className="ms-1 inline h-3.5 w-3.5" /> : null}
                    </button>;
                  })}
                </div>
                {result ? <p className="rounded-lg bg-[#FCFBF6] p-2 text-xs leading-relaxed text-[#6E645D]"><strong className="text-[#302521]">{graded?.correct ? t('Correct. ', 'إجابة صحيحة. ') : t('Review: ', 'راجع: ')}</strong><span dir="auto">{graded?.explanation}</span></p> : null}
              </div>;
            })}
          </div>
          {!result ? <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[#6E645D]">{Object.keys(answers).length} / {quiz.questions.length} {t('answered', 'تمت الإجابة')}</span>
            <button type="button" onClick={submit} disabled={busy || Object.keys(answers).length !== quiz.questions.length} className="rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? t('Checking…', 'جارٍ التصحيح…') : t('Submit answers', 'إرسال الإجابات')}</button>
          </div> : null}
        </div>
      ) : <>
        {quizzes.length ? <div className="grid gap-2 sm:grid-cols-2">
          {quizzes.map((item) => <button key={item.id} type="button" disabled={busy} onClick={() => openQuiz(item.id)} className="rounded-xl border border-[#E5DCCF] bg-white p-3 text-start hover:border-[#B81104]/50 disabled:opacity-50">
            <strong className="block text-xs text-[#302521]">{item.title}</strong>
            <span className="mt-1 block text-[11px] text-[#6E645D]">{item.question_count} {t('questions', 'أسئلة')} · {item.attempt_count} {t('attempts', 'محاولات')} · {item.best_score === null ? t('Not attempted', 'لم تتم المحاولة') : t('Best', 'الأفضل') + ': ' + item.best_score + '/' + item.question_count}</span>
          </button>)}
        </div> : <p className="text-xs text-[#6E645D]">{t('No practice quizzes yet. Generate one from your course notes.', 'لا توجد اختبارات تدريبية بعد. أنشئ اختبارًا من ملاحظات المقرر.')}</p>}
        <form onSubmit={generate} className="space-y-2 border-t border-[#EFE7DA] pt-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#302521]"><Sparkles className="h-3.5 w-3.5 text-[#B81104]" />{t('Generate a quiz from your notes', 'أنشئ اختبارًا من ملاحظاتك')}</div>
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} placeholder={t('Quiz title', 'عنوان الاختبار')} className="w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2 text-xs" />
          <textarea value={sourceText} onChange={(event) => setSourceText(event.target.value)} minLength={300} maxLength={15000} rows={5} dir="auto" placeholder={t('Paste course notes (at least 300 characters). Questions and explanations will be based only on your text.', 'الصق ملاحظات المقرر (300 حرف على الأقل). ستعتمد الأسئلة والتفسيرات على النص الذي تقدمه فقط.')} className="w-full resize-y rounded-xl border border-[#E5DCCF] bg-white px-3 py-2 text-xs leading-relaxed" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[11px] font-semibold text-[#6E645D]">{t('Questions', 'الأسئلة')}<select value={count} onChange={(event) => setCount(Number(event.target.value))} className="rounded-lg border border-[#E5DCCF] bg-white px-2 py-1">{[5,8,10,15,20].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
            <span className="text-[10px] text-[#6E645D]">{sourceText.length}/15000</span>
            <button type="submit" disabled={busy || sourceText.trim().length < 300} className="inline-flex items-center gap-2 rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"><Sparkles className="h-3.5 w-3.5" />{busy ? t('Generating…', 'جارٍ الإنشاء…') : t('Generate & save', 'إنشاء وحفظ')}</button>
          </div>
        </form>
      </>}
      {busy ? <p role="status" className="text-[11px] text-[#6E645D]">{t('Working…', 'جارٍ التنفيذ…')}</p> : null}
    </section>
  );
}

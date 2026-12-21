import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, BookOpenCheck, RefreshCw, Sparkles } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

export function TeachingPerformanceInsights() {
  const { api, t, lang } = useCohort();
  const [result, setResult] = useState(null);
  const [offeringId, setOfferingId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [teachingSections, setTeachingSections] = useState([]);
  const [prepSectionId, setPrepSectionId] = useState('');
  const [prepTopic, setPrepTopic] = useState('');
  const [prepDuration, setPrepDuration] = useState(60);
  const [prepLoading, setPrepLoading] = useState(false);
  const [prepError, setPrepError] = useState('');
  const [prepResult, setPrepResult] = useState(null);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [questionsError, setQuestionsError] = useState('');
  const [questionsResult, setQuestionsResult] = useState(null);

  const load = useCallback(async (selectedOffering = '') => {
    setLoading(true);
    setError('');
    try {
      const data = await api.teachingStaffPerformanceAnalysis({
        ...(selectedOffering ? { offeringId: selectedOffering } : {}),
        language: lang,
      });
      setResult(data);
      setOfferingId(selectedOffering);
    } catch (cause) {
      setError(cause?.message || t('Performance analysis could not be loaded.', 'تعذر تحميل تحليل الأداء.'));
    } finally {
      setLoading(false);
    }
  }, [api, lang, t]);

  useEffect(() => { load(''); }, [load]);

  useEffect(() => {
    api.teaching().then((data) => {
      setTeachingSections(data.sections || []);
      if (data.sections?.length) setPrepSectionId(data.sections[0].id);
    }).catch((cause) => setPrepError(cause?.message || 'Assigned teaching sections could not be loaded.'));
  }, [api]);

  const generatePreparation = async () => {
    setPrepLoading(true); setPrepError(''); setPrepResult(null);
    try {
      const data = await api.teachingStaffPreparation({ sectionId: prepSectionId, topic: prepTopic, durationMinutes: Number(prepDuration), language: lang });
      setPrepResult(data);
    } catch (cause) { setPrepError(cause?.message || 'Teaching preparation could not be generated.'); }
    finally { setPrepLoading(false); }
  };

  const analyzeQuestions = async () => {
    setQuestionsLoading(true); setQuestionsError(''); setQuestionsResult(null);
    try { setQuestionsResult(await api.teachingStaffFrequentQuestions({ sectionId: prepSectionId, language: lang })); }
    catch (cause) { setQuestionsError(cause?.message || 'Student questions could not be analyzed.'); }
    finally { setQuestionsLoading(false); }
  };

  const offerings = useMemo(() => {
    const unique = new Map();
    (result?.assessments || []).forEach((item) => {
      if (!unique.has(item.offering_id)) unique.set(item.offering_id, item);
    });
    return [...unique.entries()].map(([id, item]) => ({
      id, label: `${item.course_code} · ${item.course_title}`,
    }));
  }, [result]);

  const assessments = result?.assessments || [];
  const average = assessments.length
    ? assessments.reduce((sum, item) => sum + Number(item.average_percentage || 0), 0) / assessments.length
    : null;
  const lowAssessments = assessments.filter((item) => Number(item.average_percentage) < 60).length;

  return (
    <section className="space-y-5">
      <div className="cohort-card rounded-2xl border border-[#E8E3D9] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[#B81104]">
              <Sparkles className="h-4 w-4" />
              <span className="text-[11px] font-bold uppercase tracking-widest">{t('AI teaching assistant', 'مساعد التدريس الذكي')}</span>
            </div>
            <h2 className="mt-1 text-xl font-extrabold text-[#1A1715]">{t('Learning performance & weak-topic insights', 'تحليل الأداء والموضوعات التي تحتاج دعمًا')}</h2>
            <p className="mt-1 max-w-3xl text-sm text-[#6E645D]">{t('Analyze published assessment results and map question concepts to practical teaching interventions.', 'حلّل نتائج التقييمات المنشورة واربط مفاهيم الأسئلة بتدخلات تدريسية عملية.')}</p>
          </div>
          <button type="button" onClick={() => load(offeringId)} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-[#E5DCCF] px-3 py-2 text-xs font-bold disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />{t('Refresh analysis', 'تحديث التحليل')}
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[240px] flex-1 text-xs font-bold text-[#514740]">
            {t('Assigned course', 'المقرر المكلّف به')}
            <select value={offeringId} onChange={(event) => load(event.target.value)} disabled={loading || !offerings.length} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm">
              <option value="">{t('All assigned courses', 'كل المقررات المكلّف بها')}</option>
              {offerings.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <div className="text-xs text-[#6E645D]">{t('Only published grades are included.', 'يتم تضمين الدرجات المنشورة فقط.')}</div>
        </div>

        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {loading && <p className="text-sm text-[#6E645D]">{t('Analyzing assigned assessment results…', 'جارٍ تحليل نتائج التقييمات المكلّف بها…')}</p>}

        {result && !loading && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-[#F7F4ED] p-4"><p className="text-xs text-[#6E645D]">{t('Published assessments', 'التقييمات المنشورة')}</p><p className="mt-1 text-2xl font-extrabold">{assessments.length}</p></div>
              <div className="rounded-xl bg-[#F7F4ED] p-4"><p className="text-xs text-[#6E645D]">{t('Mean assessment average', 'متوسط نتائج التقييمات')}</p><p className="mt-1 text-2xl font-extrabold">{average == null ? '—' : `${average.toFixed(1)}%`}</p></div>
              <div className="rounded-xl bg-[#F7F4ED] p-4"><p className="text-xs text-[#6E645D]">{t('Assessments below 60%', 'تقييمات أقل من ٦٠٪')}</p><p className="mt-1 text-2xl font-extrabold">{lowAssessments}</p></div>
            </div>

            <div className="rounded-xl border border-[#E8E3D9] p-4">
              <div className="flex items-center gap-2 text-sm font-extrabold"><Activity className="h-4 w-4 text-[#B81104]" />{t('AI cohort summary', 'ملخص الذكاء الاصطناعي')}</div>
              <p className="mt-2 text-sm leading-6">{result.summary}</p>
            </div>

            <div className="space-y-2">
              <h3 className="font-extrabold">{t('Published assessment outcomes', 'نتائج التقييمات المنشورة')}</h3>
              {assessments.map((item) => (
                <div key={item.assessment_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E8E3D9] px-3 py-2.5 text-sm">
                  <div><p className="font-semibold">{item.course_code} · {item.title}</p><p className="text-xs text-[#6E645D]">{item.course_title} · {item.students_count} {t('students', 'طلاب')} · {item.graded_submissions} {t('graded submissions', 'تسليمات مصححة')}</p></div>
                  <strong className="tabular-nums">{Number(item.average_percentage).toFixed(1)}%</strong>
                </div>
              ))}
            </div>

            <div className="space-y-3">
              <h3 className="font-extrabold">{t('Topic insights & teaching actions', 'تحليل الموضوعات والإجراءات التدريسية')}</h3>
              {result.topic_insights?.length ? result.topic_insights.map((item, index) => (
                <article key={`${item.topic}-${index}`} className="rounded-xl border border-[#E8E3D9] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-bold">{item.topic}</h4>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${item.priority === 'high' ? 'bg-red-50 text-red-800' : item.priority === 'medium' ? 'bg-amber-50 text-amber-900' : 'bg-slate-100 text-slate-700'}`}>{t(`${item.priority} priority`, item.priority === 'high' ? 'أولوية مرتفعة' : item.priority === 'medium' ? 'أولوية متوسطة' : 'أولوية منخفضة')}</span>
                  </div>
                  <p className="text-sm leading-6">{item.learning_gap}</p>
                  <div className="rounded-lg bg-[#F7F4ED] p-3"><p className="text-[11px] font-bold uppercase tracking-wide text-[#6E645D]">{t('Suggested teaching intervention', 'التدخل التدريسي المقترح')}</p><p className="mt-1 text-sm">{item.recommendation}</p></div>
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-[#6E645D]">{t('Evidence assessments', 'التقييمات الداعمة للتحليل')}</p>
                    {(item.evidence || []).map((evidence) => (
                      <div key={evidence.assessment_id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>{evidence.course_code} · {evidence.title}</span>
                        <span className="font-bold tabular-nums">{Number(evidence.average_percentage).toFixed(1)}% · {evidence.students_count} {t('students', 'طلاب')}</span>
                      </div>
                    ))}
                  </div>
                </article>
              )) : <div className="rounded-xl border border-dashed border-[#D8D0C3] p-5 text-sm text-[#6E645D]">{t('There is not enough question-level topic evidence in the selected published assessments to create reliable topic groupings yet.', 'لا تتوفر أدلة كافية من محتوى الأسئلة في التقييمات المنشورة لتكوين مجموعات موضوعية موثوقة حاليًا.')}</div>}
            </div>

            {result.limitations?.length > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950"><div className="mb-1 flex items-center gap-2 font-bold"><AlertTriangle className="h-4 w-4" />{t('Interpretation limits', 'حدود التفسير')}</div><ul className="list-disc space-y-1 ps-5">{result.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
          </>
        )}

        {!result && !loading && !error && <div className="rounded-xl border border-dashed border-[#D8D0C3] p-5 text-sm text-[#6E645D]"><BookOpenCheck className="mb-2 h-5 w-5" />{t('No analysis is available yet.', 'لا يتوفر تحليل حتى الآن.')}</div>}
      </div>

      <div className="cohort-card rounded-2xl border border-[#E8E3D9] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-[#B81104]"><BookOpenCheck className="h-4 w-4" /><span className="text-[11px] font-bold uppercase tracking-widest">{t('Teaching preparation studio', '\u0627\u0633\u062a\u0648\u062f\u064a\u0648 \u0625\u0639\u062f\u0627\u062f \u0627\u0644\u062a\u062f\u0631\u064a\u0633')}</span></div>
        <h3 className="text-lg font-extrabold">{t('Prepare a class session', '\u0625\u0639\u062f\u0627\u062f \u062c\u0644\u0633\u0629 \u062f\u0631\u0627\u0633\u064a\u0629')}</h3>
        <p className="text-sm text-[#6E645D]">{t('Generate a reviewable lesson outline using your assigned section and its published course materials.', '\u0623\u0646\u0634\u0626 \u0645\u062e\u0637\u0637 \u062f\u0631\u0633 \u0642\u0627\u0628\u0644\u064b\u0627 \u0644\u0644\u0645\u0631\u0627\u062c\u0639\u0629 \u0628\u0627\u0644\u0627\u0639\u062a\u0645\u0627\u062f \u0639\u0644\u0649 \u0627\u0644\u0634\u0639\u0628\u0629 \u0627\u0644\u0645\u0633\u0646\u062f\u0629 \u0625\u0644\u064a\u0643 \u0648\u0645\u0648\u0627\u062f \u0627\u0644\u0645\u0642\u0631\u0631 \u0627\u0644\u0645\u0646\u0634\u0648\u0631\u0629.')}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs font-bold text-[#514740] sm:col-span-2">{t('Assigned section', '\u0627\u0644\u0634\u0639\u0628\u0629 \u0627\u0644\u0645\u0633\u0646\u062f\u0629')}
            <select value={prepSectionId} onChange={(event) => setPrepSectionId(event.target.value)} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm">
              {teachingSections.map((item) => <option key={item.id} value={item.id}>{item.course.code} \u00b7 {item.course.title} \u00b7 {item.code}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold text-[#514740]">{t('Duration (minutes)', '\u0627\u0644\u0645\u062f\u0629 (\u0628\u0627\u0644\u062f\u0642\u0627\u0626\u0642)')}
            <input type="number" min="15" max="180" step="5" value={prepDuration} onChange={(event) => setPrepDuration(event.target.value)} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm" />
          </label>
        </div>
        <label className="block text-xs font-bold text-[#514740]">{t('Session topic', '\u0645\u0648\u0636\u0648\u0639 \u0627\u0644\u062c\u0644\u0633\u0629')}
          <input value={prepTopic} onChange={(event) => setPrepTopic(event.target.value)} maxLength={240} placeholder={t('e.g. Database normalization', '\u0645\u062b\u0627\u0644: \u062a\u0637\u0628\u064a\u0639 \u0642\u0648\u0627\u0639\u062f \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a')} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-[#FDFBF7] px-3 py-2.5 text-sm" />
        </label>
        <button type="button" onClick={generatePreparation} disabled={prepLoading || !prepSectionId || prepTopic.trim().length < 3 || Number(prepDuration) < 15 || Number(prepDuration) > 180} className="rounded-xl bg-[#B81104] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{prepLoading ? t('Preparing session...', '\u062c\u0627\u0631\u064d \u0625\u0639\u062f\u0627\u062f \u0627\u0644\u062c\u0644\u0633\u0629...') : t('Generate teaching plan', '\u0625\u0646\u0634\u0627\u0621 \u062e\u0637\u0629 \u0627\u0644\u062a\u062f\u0631\u064a\u0633')}</button>
        {prepError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{prepError}</p>}
        {prepResult && <div className="space-y-4 rounded-xl border border-[#E8E3D9] p-4">
          <div><p className="text-xs text-[#6E645D]">{prepResult.course?.code} \u00b7 {prepResult.course?.title}</p><h4 className="text-lg font-extrabold">{prepResult.session_title}</h4></div>
          <div><h5 className="font-bold">{t('Learning objectives', '\u0623\u0647\u062f\u0627\u0641 \u0627\u0644\u062a\u0639\u0644\u0645')}</h5><ul className="mt-2 list-disc space-y-1 ps-5 text-sm">{prepResult.objectives.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
          <div><h5 className="font-bold">{t('Session agenda', '\u062c\u062f\u0648\u0644 \u0627\u0644\u062c\u0644\u0633\u0629')}</h5><ol className="mt-2 space-y-2">{prepResult.agenda.map((item, index) => <li key={index} className="flex gap-3 rounded-lg bg-[#F7F4ED] p-3 text-sm"><strong className="shrink-0 tabular-nums">{item.minutes}m</strong><span>{item.activity}</span></li>)}</ol></div>
          <div><h5 className="font-bold">{t('Teaching activities', '\u0627\u0644\u0623\u0646\u0634\u0637\u0629 \u0627\u0644\u062a\u0639\u0644\u064a\u0645\u064a\u0629')}</h5><ul className="mt-2 list-disc space-y-1 ps-5 text-sm">{prepResult.activities.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
          <div><h5 className="font-bold">{t('Checks for understanding', '\u0627\u0644\u062a\u062d\u0642\u0642 \u0645\u0646 \u0627\u0644\u0641\u0647\u0645')}</h5><ul className="mt-2 list-disc space-y-1 ps-5 text-sm">{prepResult.understanding_checks.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
          {prepResult.preparation_notes?.length > 0 && <div><h5 className="font-bold">{t('Instructor preparation notes', '\u0645\u0644\u0627\u062d\u0638\u0627\u062a \u0625\u0639\u062f\u0627\u062f \u0627\u0644\u0645\u062f\u0631\u0651\u0633')}</h5><ul className="mt-2 list-disc space-y-1 ps-5 text-sm">{prepResult.preparation_notes.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
          {prepResult.limitations?.length > 0 && <p className="text-xs leading-5 text-[#6E645D]">{prepResult.limitations.join(' ')}</p>}
        </div>}
      </div>

      <div className="cohort-card rounded-2xl border border-[#E8E3D9] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-[#B81104]"><Activity className="h-4 w-4" /><span className="text-[11px] font-bold uppercase tracking-widest">{t('Frequent student questions', '\u0623\u0633\u0626\u0644\u0629 \u0627\u0644\u0637\u0644\u0627\u0628 \u0627\u0644\u0645\u062a\u0643\u0631\u0631\u0629')}</span></div>
        <p className="text-sm text-[#6E645D]">{t('Find recurring questions in recent student posts in your assigned course channel. Student identities are not sent to the AI service.', '\u0627\u0643\u062a\u0634\u0641 \u0627\u0644\u0623\u0633\u0626\u0644\u0629 \u0627\u0644\u0645\u062a\u0643\u0631\u0631\u0629 \u0641\u064a \u0645\u0634\u0627\u0631\u0643\u0627\u062a \u0627\u0644\u0637\u0644\u0627\u0628 \u0627\u0644\u0623\u062e\u064a\u0631\u0629 \u0641\u064a \u0642\u0646\u0627\u0629 \u0627\u0644\u0645\u0642\u0631\u0631 \u0627\u0644\u0645\u0633\u0646\u062f\u0629 \u0625\u0644\u064a\u0643. \u0644\u0627 \u062a\u064f\u0631\u0633\u0644 \u0647\u0648\u064a\u0627\u062a \u0627\u0644\u0637\u0644\u0627\u0628 \u0625\u0644\u0649 \u062e\u062f\u0645\u0629 \u0627\u0644\u0630\u0643\u0627\u0621 \u0627\u0644\u0627\u0635\u0637\u0646\u0627\u0639\u064a.')}</p>
        <button type="button" onClick={analyzeQuestions} disabled={questionsLoading || !prepSectionId} className="rounded-xl border border-[#E5DCCF] px-4 py-2.5 text-sm font-bold disabled:opacity-50">{questionsLoading ? t('Analyzing questions...', '...\u062c\u0627\u0631\u064d \u062a\u062d\u0644\u064a\u0644 \u0627\u0644\u0623\u0633\u0626\u0644\u0629') : t('Analyze recent questions', '\u062a\u062d\u0644\u064a\u0644 \u0627\u0644\u0623\u0633\u0626\u0644\u0629 \u0627\u0644\u0623\u062e\u064a\u0631\u0629')}</button>
        {questionsError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{questionsError}</p>}
        {questionsResult && <div className="space-y-3">
          <p className="text-sm leading-6">{questionsResult.summary}</p>
          {questionsResult.clusters?.length ? questionsResult.clusters.map((item, index) => <article key={`${item.topic}-${index}`} className="rounded-xl border border-[#E8E3D9] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold">{item.topic}</h4><span className="rounded-full bg-[#F7F4ED] px-2.5 py-1 text-xs font-bold">{item.question_count} {t('messages', '\u0631\u0633\u0627\u0626\u0644')}</span></div>
            <p className="text-sm">{item.summary}</p>
            <div><h5 className="text-xs font-bold text-[#6E645D]">{t('Representative questions', '\u0623\u0633\u0626\u0644\u0629 \u0645\u0645\u062b\u0644\u0629')}</h5><ul className="mt-1 list-disc space-y-1 ps-5 text-sm">{item.sample_questions.map((question, questionIndex) => <li key={questionIndex}>{question}</li>)}</ul></div>
            <div className="rounded-lg bg-[#F7F4ED] p-3"><h5 className="text-xs font-bold">{t('Suggested instructor response', '\u0631\u062f \u0645\u0642\u062a\u0631\u062d \u0644\u0644\u0645\u062f\u0631\u0651\u0633')}</h5><p className="mt-1 text-sm">{item.recommended_response}</p></div>
            <div><h5 className="text-xs font-bold">{t('Teaching follow-up', '\u0645\u062a\u0627\u0628\u0639\u0629 \u062a\u0639\u0644\u064a\u0645\u064a\u0629')}</h5><p className="mt-1 text-sm">{item.teaching_follow_up}</p></div>
          </article>) : <p className="rounded-xl border border-dashed border-[#D8D0C3] p-4 text-sm text-[#6E645D]">{t('No recurring themes were found in the available questions.', '\u0644\u0645 \u064a\u062a\u0645 \u0627\u0644\u0639\u062b\u0648\u0631 \u0639\u0644\u0649 \u0645\u0648\u0636\u0648\u0639\u0627\u062a \u0645\u062a\u0643\u0631\u0631\u0629 \u0641\u064a \u0627\u0644\u0623\u0633\u0626\u0644\u0629 \u0627\u0644\u0645\u062a\u0627\u062d\u0629.')}</p>}
          {questionsResult.limitations?.length > 0 && <ul className="list-disc space-y-1 ps-5 text-xs leading-5 text-[#6E645D]">{questionsResult.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul>}
        </div>}
      </div>
    </section>
  );
}

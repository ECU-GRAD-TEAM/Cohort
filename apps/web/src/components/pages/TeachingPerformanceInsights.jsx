import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, BookOpenCheck, RefreshCw, Sparkles } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

export function TeachingPerformanceInsights() {
  const { api, t, lang } = useCohort();
  const [result, setResult] = useState(null);
  const [offeringId, setOfferingId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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
    </section>
  );
}

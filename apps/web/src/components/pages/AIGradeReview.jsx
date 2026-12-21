import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

const confidenceBand = (value) => {
  const score = Number(value);
  if (!Number.isFinite(score)) return { label: 'Unknown confidence', tone: 'border-slate-300 bg-slate-50 text-slate-700', needsAttention: true };
  if (score < 0.65) return { label: 'Low confidence', tone: 'border-red-300 bg-red-50 text-red-800', needsAttention: true };
  if (score < 0.85) return { label: 'Medium confidence', tone: 'border-amber-300 bg-amber-50 text-amber-900', needsAttention: false };
  return { label: 'High confidence', tone: 'border-emerald-300 bg-emerald-50 text-emerald-800', needsAttention: false };
};

export function AIGradeReview() {
  const { api, t } = useCohort();
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [evidenceReviewed, setEvidenceReviewed] = useState({});
  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data, error: queryError } = await supabase.from('ai_grade_suggestions')
      .select('id,criterion_scores,total_points,confidence,passes,transcription,flags,status,created_at,submission_answers!inner(response,response_text,questions(stem))')
      .order('created_at', { ascending: false }).limit(100);
    if (queryError) setError(queryError.message); else setItems(data || []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const orderedItems = useMemo(() => {
    return items
      .filter((item) => filter === 'all' || (filter === 'attention' ? (confidenceBand(item.confidence).needsAttention || (item.flags || []).length > 0) : confidenceBand(item.confidence).label === 'High confidence'))
      .sort((a, b) => {
        const aAttention = confidenceBand(a.confidence).needsAttention || (a.flags || []).length > 0;
        const bAttention = confidenceBand(b.confidence).needsAttention || (b.flags || []).length > 0;
        return Number(bAttention) - Number(aAttention) || new Date(b.created_at) - new Date(a.created_at);
      });
  }, [items, filter]);

  async function decide(id, status) {
    setBusy(id); setError('');
    try {
      await api.decideTeachingGradeSuggestion(id, status);
      await load();
    } catch (decisionError) {
      setError(decisionError.message || 'The grading decision could not be saved.');
    } finally {
      setBusy('');
    }
  }

  return <section className="space-y-3 rounded-2xl border border-[#E8E3D9] p-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-bold">{t('AI grading suggestions', 'AI grading suggestions')}</h3><p className="text-xs text-[#6E645D]">{t('Review confidence, rubric evidence and flags. Accepting a suggestion saves a teacher-approved answer score. It does not publish or release a grade.', 'Review confidence, rubric evidence and flags. Accepting a suggestion saves a teacher-approved answer score. It does not publish or release a grade.')}</p></div><button type="button" onClick={load} disabled={loading} className="rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50">{t('Refresh suggestions', 'Refresh suggestions')}</button></div>
    <div className="rounded-lg border border-[#E8E3D9] bg-[#FAF7F0] p-3 text-xs text-[#554A42]">
      <strong>{t('Confidence is an uncalibrated model estimate.', 'Confidence is an uncalibrated model estimate.')}</strong> {t('Bands are provisional review cues, not measured probabilities or proof of correctness. Every suggestion requires a teacher decision; high confidence never publishes or accepts a grade automatically.', 'Bands are provisional review cues, not measured probabilities or proof of correctness. Every suggestion requires a teacher decision; high confidence never publishes or accepts a grade automatically.')}
    </div>
    <div className="flex flex-wrap gap-2" role="group" aria-label={t('Filter suggestions', 'Filter suggestions')}>
      {[['all', 'All suggestions'], ['attention', 'Needs attention'], ['high', 'High confidence']].map(([value, label]) => <button key={value} type="button" onClick={() => setFilter(value)} aria-pressed={filter === value} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${filter === value ? 'border-[#176B45] bg-[#EAF3ED] text-[#145638]' : 'border-[#E8E3D9]'}`}>{t(label, label)}</button>)}
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {loading ? <p className="text-sm">{t('Loading suggestions.', 'Loading suggestions.')}</p> : orderedItems.length === 0 ? <p className="text-sm text-[#6E645D]">{t('No suggestions match this filter.', 'No suggestions match this filter.')}</p> : orderedItems.map((item) => {
      const answer = item.submission_answers || {};
      const response = answer.response ?? answer.response_text;
      const responseText = typeof response === 'string' ? response : response == null ? '-' : JSON.stringify(response);
      const band = confidenceBand(item.confidence);
      const flags = Array.isArray(item.flags) ? item.flags : [];
      const needsEvidenceReview = band.needsAttention || flags.length > 0;
      const canAccept = !needsEvidenceReview || evidenceReviewed[item.id] === true;
      return <article key={item.id} className="space-y-2 rounded-xl border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{answer.questions?.stem || t('Assessment response', 'Assessment response')}</strong><span className="text-xs font-semibold">{item.status.replace('_', ' ')}</span></div>
        <p className="whitespace-pre-wrap text-sm">{responseText}</p>
        <div className="flex flex-wrap gap-3 text-xs text-[#6E645D]"><span>{t('Suggested points', 'Suggested points')}: <strong>{item.total_points}</strong></span><span>{t('Model estimate', 'Model estimate')}: <strong>{item.confidence == null || !Number.isFinite(Number(item.confidence)) ? 'N/A' : Math.round(Number(item.confidence) * 100) + '%' }</strong></span><span>{t('Passes', 'Passes')}: <strong>{item.passes}</strong></span></div>
        <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-bold ${band.tone}`}>{t(band.label, band.label)}</span>
        {needsEvidenceReview && <p className="text-xs font-semibold text-red-800">{t('Teacher attention required: inspect the response, rubric criteria and all flags before accepting.', 'Teacher attention required: inspect the response, rubric criteria and all flags before accepting.')}</p>}
        {Array.isArray(item.criterion_scores) && item.criterion_scores.map((criterion, index) => <p key={criterion.criterion_id || index} className="rounded-lg bg-[#FAF7F0] p-2 text-xs"><strong>{criterion.title || criterion.criterion_id || `Criterion ${index + 1}`}:</strong> {criterion.points} {criterion.rationale || ''} {criterion.quote ? `"${criterion.quote}"` : ''}</p>)}
        {flags.length > 0 && <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950"><strong>{t('Review flags', 'Review flags')}:</strong><ul className="mt-1 list-disc pl-5">{flags.map((flag, index) => <li key={index}>{typeof flag === 'string' ? flag : flag.message || JSON.stringify(flag)}</li>)}</ul></div>}
        {item.transcription && <details className="text-xs"><summary className="cursor-pointer font-semibold">{t('Review transcription', 'Review transcription')}</summary><p className="mt-1 whitespace-pre-wrap">{item.transcription}</p></details>}
        {item.status === 'accepted' && <p className="rounded-lg bg-[#EAF3ED] p-2 text-xs text-[#145638]">{t('Teacher-approved answer score saved. Final assessment grade remains unpublished.', 'تم حفظ درجة الإجابة المعتمدة من المدرس. لم تُنشر الدرجة النهائية للتقييم.')}</p>}
        {item.status === 'pending_review' && <div className="space-y-2">
          {needsEvidenceReview && <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={evidenceReviewed[item.id] === true} onChange={(event) => setEvidenceReviewed((current) => ({ ...current, [item.id]: event.target.checked }))} /><span>{t('I reviewed the student response, rubric evidence and flags, and I am making an independent grading decision.', 'I reviewed the student response, rubric evidence and flags, and I am making an independent grading decision.')}</span></label>}
          <div className="flex flex-wrap gap-2"><button type="button" disabled={!!busy || !canAccept} onClick={() => decide(item.id, 'accepted')} className="rounded-lg bg-[#176B45] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy === item.id ? t('Saving.', 'Saving.') : t('Accept suggestion', 'Accept suggestion')}</button><button type="button" disabled={!!busy} onClick={() => decide(item.id, 'rejected')} className="rounded-lg border border-red-300 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50">{t('Reject', 'Reject')}</button></div>
        </div>}
      </article>;
    })}
  </section>;
}

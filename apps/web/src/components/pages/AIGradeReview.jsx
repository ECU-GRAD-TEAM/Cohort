import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

export function AIGradeReview() {
  const { t } = useCohort();
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data, error: queryError } = await supabase.from('ai_grade_suggestions')
      .select('id,criterion_scores,total_points,confidence,passes,transcription,flags,status,created_at,submission_answers!inner(response,response_text,questions(stem))')
      .order('created_at', { ascending: false }).limit(100);
    if (queryError) setError(queryError.message); else setItems(data || []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  async function decide(id, status) {
    setBusy(id); setError('');
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) { setError(authError?.message || 'Please sign in again.'); setBusy(''); return; }
    const { error: updateError } = await supabase.from('ai_grade_suggestions').update({ status, reviewed_by: auth.user.id, reviewed_at: new Date().toISOString() }).eq('id', id);
    if (updateError) setError(updateError.message); else await load();
    setBusy('');
  }
  return <section className="space-y-3 rounded-2xl border border-[#E8E3D9] p-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-bold">{t('AI grading suggestions', 'AI grading suggestions')}</h3><p className="text-xs text-[#6E645D]">{t('Review confidence, rubric evidence and flags. Your decision does not publish a grade.', 'Review confidence, rubric evidence and flags. Your decision does not publish a grade.')}</p></div><button type="button" onClick={load} disabled={loading} className="rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50">{t('Refresh suggestions', 'Refresh suggestions')}</button></div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {loading ? <p className="text-sm">{t('Loading suggestions…', 'Loading suggestions…')}</p> : items.length === 0 ? <p className="text-sm text-[#6E645D]">{t('No AI grading suggestions are currently available for your teaching sections.', 'No AI grading suggestions are currently available for your teaching sections.')}</p> : items.map((item) => {
      const answer = item.submission_answers || {};
      const response = answer.response ?? answer.response_text;
      const responseText = typeof response === 'string' ? response : response == null ? '—' : JSON.stringify(response);
      return <article key={item.id} className="space-y-2 rounded-xl border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{answer.questions?.stem || t('Assessment response', 'Assessment response')}</strong><span className="text-xs font-semibold">{item.status.replace('_', ' ')}</span></div>
        <p className="whitespace-pre-wrap text-sm">{responseText}</p>
        <div className="flex flex-wrap gap-3 text-xs text-[#6E645D]"><span>{t('Suggested points', 'Suggested points')}: <strong>{item.total_points}</strong></span><span>{t('Confidence', 'Confidence')}: <strong>{Math.round(Number(item.confidence) * 100)}%</strong></span><span>{t('Passes', 'Passes')}: <strong>{item.passes}</strong></span></div>
        {Array.isArray(item.criterion_scores) && item.criterion_scores.map((criterion, index) => <p key={criterion.criterion_id || index} className="rounded-lg bg-[#FAF7F0] p-2 text-xs"><strong>{criterion.title || criterion.criterion_id || `Criterion ${index + 1}`}:</strong> {criterion.points} {criterion.rationale || ''} {criterion.quote ? `“${criterion.quote}”` : ''}</p>)}
        {Array.isArray(item.flags) && item.flags.length > 0 && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{t('Review flags', 'Review flags')}: {item.flags.map((flag) => typeof flag === 'string' ? flag : flag.message || JSON.stringify(flag)).join(' · ')}</p>}
        {item.transcription && <details className="text-xs"><summary className="cursor-pointer font-semibold">{t('Review transcription', 'Review transcription')}</summary><p className="mt-1 whitespace-pre-wrap">{item.transcription}</p></details>}
        {item.status === 'pending_review' && <div className="flex flex-wrap gap-2"><button type="button" disabled={!!busy} onClick={() => decide(item.id, 'accepted')} className="rounded-lg bg-[#176B45] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy === item.id ? t('Saving…', 'Saving…') : t('Accept suggestion', 'Accept suggestion')}</button><button type="button" disabled={!!busy} onClick={() => decide(item.id, 'rejected')} className="rounded-lg border border-red-300 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50">{t('Reject', 'Reject')}</button></div>}
      </article>;
    })}
  </section>;
}

import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

export function ModelAnswerApproval() {
  const { t } = useCohort();
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data, error: queryError } = await supabase.from('model_answers')
      .select('id,assessment_id,question_id,body,storage_path,origin,approved_by,approved_at,created_at,assessments!inner(title,offering_id,model_answers_release_at,status)')
      .order('created_at', { ascending: false }).limit(100);
    if (queryError) setError(queryError.message); else setItems(data || []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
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
    <div><h3 className="font-bold">{t('Model answer approval & release', 'Model answer approval & release')}</h3><p className="text-xs text-[#6E645D]">{t('Review AI-authored answers before approval, then release approved answers to enrolled students.', 'Review AI-authored answers before approval, then release approved answers to enrolled students.')}</p></div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {loading ? <p className="text-sm">{t('Loading model answers…', 'Loading model answers…')}</p> : items.length === 0 ? <p className="text-sm text-[#6E645D]">{t('No model answers are available for your teaching sections.', 'No model answers are available for your teaching sections.')}</p> : items.map((item) => {
      const assessment = item.assessments || {};
      const approved = !!item.approved_at;
      const released = assessment.model_answers_release_at && new Date(assessment.model_answers_release_at).getTime() <= Date.now();
      return <article key={item.id} className="space-y-2 rounded-xl border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{assessment.title || t('Assessment', 'Assessment')}</strong><span className="text-xs font-semibold">{item.origin} · {approved ? t('Approved', 'Approved') : t('Awaiting approval', 'Awaiting approval')}</span></div>
        {item.body && <p className="whitespace-pre-wrap text-sm">{item.body}</p>}{item.storage_path && <p className="text-xs text-[#6E645D]">{t('Attached answer file', 'Attached answer file')}: {item.storage_path}</p>}
        <p className="text-xs text-[#6E645D]">{released ? t('Released to students', 'Released to students') : assessment.model_answers_release_at ? t('Release scheduled', 'Release scheduled') : t('Not released', 'Not released')}</p>
        <div className="flex flex-wrap gap-2">{item.origin === 'ai' && !approved && <button type="button" disabled={!!busy} onClick={() => approve(item)} className="rounded-lg bg-[#176B45] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy === item.id ? t('Saving…', 'Saving…') : t('Approve answer', 'Approve answer')}</button>}{approved && !released && <button type="button" disabled={!!busy} onClick={() => release(item)} className="rounded-lg border border-[#B81104] px-3 py-2 text-xs font-bold text-[#960D03] disabled:opacity-50">{busy === item.id ? t('Saving…', 'Saving…') : t('Release to students now', 'Release to students now')}</button>}</div>
      </article>;
    })}
  </section>;
}

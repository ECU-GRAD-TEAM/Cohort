import React, { useState } from 'react';
import { BookText, Lightbulb, Sparkles } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

export function StudyNotesTools() {
  const { api, lang, t, showToast } = useCohort();
  const [task, setTask] = useState('summary');
  const [sourceText, setSourceText] = useState('');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const generate = async (event) => {
    event.preventDefault();
    if (busy || sourceText.trim().length < 300 || (task === 'explain' && question.trim().length < 3)) return;
    setBusy(true); setResult(null);
    try {
      setResult(await api.studyNotes({ task, sourceText: sourceText.trim(), question: task === 'explain' ? question.trim() : undefined, language: lang === 'ar' ? 'ar' : 'auto' }));
    } catch (error) { showToast(error.message); }
    finally { setBusy(false); }
  };
  const active = 'rounded-lg bg-[#B81104] px-3 py-2 text-xs font-bold text-white';
  const inactive = 'rounded-lg border border-[#E5DCCF] bg-white px-3 py-2 text-xs font-bold text-[#302521]';

  return (
    <section className="space-y-3 rounded-2xl border border-[#E9DBA9] bg-white p-4 sm:p-5" aria-labelledby="study-notes-tools-title">
      <div className="flex items-center gap-2"><BookText className="h-4 w-4 text-[#B81104]" aria-hidden="true" /><h3 id="study-notes-tools-title" className="text-sm font-extrabold text-[#302521]">{t('Understand your notes', 'Understand your notes')}</h3></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('Study tool', 'Study tool')}>
        <button type="button" aria-pressed={task === 'summary'} onClick={() => { setTask('summary'); setResult(null); }} className={task === 'summary' ? active : inactive}>{t('Summarise notes', 'Summarise notes')}</button>
        <button type="button" aria-pressed={task === 'explain'} onClick={() => { setTask('explain'); setResult(null); }} className={task === 'explain' ? active : inactive}>{t('Explain a concept', 'Explain a concept')}</button>
      </div>
      <form onSubmit={generate} className="space-y-2">
        {task === 'explain' && <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} placeholder={t('What concept or question should be explained?', 'What concept or question should be explained?')} className="w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2 text-xs" />}
        <textarea value={sourceText} onChange={(event) => setSourceText(event.target.value)} minLength={300} maxLength={15000} rows={5} dir="auto" placeholder={t('Paste your course notes (at least 300 characters). The response will be grounded in this text.', 'Paste your course notes (at least 300 characters). The response will be grounded in this text.')} className="w-full resize-y rounded-xl border border-[#E5DCCF] bg-white px-3 py-2 text-xs leading-relaxed" />
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] text-[#6E645D]">{sourceText.length}/15000</span><button type="submit" disabled={busy || sourceText.trim().length < 300 || (task === 'explain' && question.trim().length < 3)} className="inline-flex items-center gap-2 rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"><Sparkles className="h-3.5 w-3.5" />{busy ? t('Working...', 'Working...') : task === 'summary' ? t('Create summary', 'Create summary') : t('Explain concept', 'Explain concept')}</button></div>
      </form>
      {busy && <p role="status" className="text-xs text-[#6E645D]">{t('Preparing your study aid...', 'Preparing your study aid...')}</p>}
      {result && <div className="space-y-3 rounded-xl border border-[#E5DCCF] bg-[#FCFBF6] p-4" aria-live="polite">
        {result.summary && <div><h4 className="text-xs font-extrabold text-[#302521]">{t('Summary', 'Summary')}</h4><p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#302521]" dir="auto">{result.summary}</p></div>}
        {result.key_points?.length > 0 && <div><h4 className="text-xs font-extrabold text-[#302521]">{t('Key points', 'Key points')}</h4><ul className="mt-1 list-disc space-y-1 ps-5 text-sm text-[#302521]">{result.key_points.map((point, index) => <li key={index} dir="auto">{point}</li>)}</ul></div>}
        {result.terms?.length > 0 && <div><h4 className="text-xs font-extrabold text-[#302521]">{t('Important terms', 'Important terms')}</h4><dl className="mt-1 space-y-2">{result.terms.map((item, index) => <div key={index}><dt className="text-xs font-bold text-[#B81104]" dir="auto">{item.term}</dt><dd className="text-sm text-[#302521]" dir="auto">{item.definition}</dd></div>)}</dl></div>}
        {result.explanation && <div><h4 className="flex items-center gap-2 text-xs font-extrabold text-[#302521]"><Lightbulb className="h-4 w-4 text-[#B81104]" />{t('Explanation', 'Explanation')}</h4><p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#302521]" dir="auto">{result.explanation}</p></div>}
        {result.example && <div><h4 className="text-xs font-extrabold text-[#302521]">{t('Example', 'Example')}</h4><p className="mt-1 whitespace-pre-wrap text-sm text-[#302521]" dir="auto">{result.example}</p></div>}
        {result.quick_check && <div className="rounded-lg bg-white p-3"><h4 className="text-xs font-extrabold text-[#302521]">{t('Check your understanding', 'Check your understanding')}</h4><p className="mt-1 text-sm text-[#302521]" dir="auto">{result.quick_check}</p></div>}
        <p className="text-[10px] text-[#6E645D]">{t('AI-generated study aid based only on the notes you supplied. Review important details against your course materials.', 'AI-generated study aid based only on the notes you supplied. Review important details against your course materials.')}</p>
      </div>}
    </section>
  );
}

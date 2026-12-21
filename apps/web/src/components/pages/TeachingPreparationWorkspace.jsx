import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCohort } from '../../context/CohortContext';

export function TeachingPreparationWorkspace() {
  const { api, lang, t, showToast } = useCohort();
  const [sections, setSections] = useState([]);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [drafts, setDrafts] = useState([]);
  const [sectionId, setSectionId] = useState('');
  const [topic, setTopic] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [learningGoals, setLearningGoals] = useState('');
  const [draftId, setDraftId] = useState('');
  const [draftStatus, setDraftStatus] = useState('draft');
  const [preparation, setPreparation] = useState(null);
  const [questionAnalysis, setQuestionAnalysis] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const loadWorkspace = useCallback(async () => {
    setWorkspaceLoading(true); setError('');
    try {
      const [sectionResult, draftResult] = await Promise.all([
        api.teachingStaffSections(), api.teachingStaffPreparations(),
      ]);
      const nextSections = sectionResult.sections || [];
      setSections(nextSections);
      setDrafts(draftResult.drafts || []);
      setSectionId((current) => nextSections.some((item) => item.id === current) ? current : (nextSections[0]?.id || ''));
    } catch (cause) {
      setError(cause?.message || t('Teaching preparation workspace could not be loaded.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u0645\u0633\u0627\u062d\u0629 \u0627\u0644\u062a\u062d\u0636\u064a\u0631 \u0627\u0644\u062a\u062f\u0631\u064a\u0633\u064a.'));
    } finally { setWorkspaceLoading(false); }
  }, [api, t]);

  useEffect(() => { loadWorkspace(); }, [loadWorkspace]);

  const selectedSection = useMemo(() => sections.find((section) => section.id === sectionId) || null, [sections, sectionId]);

  const generatePreparation = async () => {
    if (!sectionId || topic.trim().length < 3 || busy) return;
    setBusy('preparation'); setError(''); setQuestionAnalysis(null);
    try {
      const result = await api.teachingStaffPreparation({
        sectionId, topic: topic.trim(), durationMinutes,
        audience: t('Undergraduate students', '\u0637\u0644\u0627\u0628 \u0627\u0644\u0645\u0631\u062d\u0644\u0629 \u0627\u0644\u062c\u0627\u0645\u0639\u064a\u0629'),
        learningGoals: learningGoals.split(/\r?\n/).map((goal) => goal.trim()).filter(Boolean).slice(0, 8),
        language: lang === 'ar' ? 'ar' : 'en',
      });
      setPreparation(result); setDraftId(result.draftId); setDraftStatus('draft');
      await loadWorkspace();
      showToast(t('Preparation draft generated and saved.', '\u062a\u0645 \u0625\u0646\u0634\u0627\u0621 \u0645\u0633\u0648\u062f\u0629 \u0627\u0644\u062a\u062d\u0636\u064a\u0631 \u0648\u062d\u0641\u0638\u0647\u0627.'));
    } catch (cause) { setError(cause?.message || t('The teaching plan could not be generated.', '\u062a\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u062e\u0637\u0629 \u0627\u0644\u062f\u0631\u0633.')); }
    finally { setBusy(''); }
  };

  const analyzeQuestions = async () => {
    if (!sectionId || busy) return;
    setBusy('questions'); setError('');
    try {
      const result = await api.teachingStaffFrequentQuestions({ sectionId, language: lang === 'ar' ? 'ar' : 'en' });
      setQuestionAnalysis(result);
    } catch (cause) { setError(cause?.message || t('Frequent student questions could not be analyzed.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u0644\u064a\u0644 \u0623\u0633\u0626\u0644\u0629 \u0627\u0644\u0637\u0644\u0627\u0628 \u0627\u0644\u0645\u062a\u0643\u0631\u0631\u0629.')); }
    finally { setBusy(''); }
  };

  const openDraft = (id) => {
    const draft = drafts.find((item) => item.id === id);
    if (!draft) return;
    setDraftId(draft.id); setDraftStatus(draft.status); setSectionId(draft.section_id);
    setTopic(draft.topic); setDurationMinutes(draft.duration_minutes);
    setPreparation(draft.content); setQuestionAnalysis(null);
  };

  const updatePreparation = (change) => setPreparation((current) => current ? { ...current, ...change } : current);
  const updateTeachingContent = (index, change) => setPreparation((current) => current ? {
    ...current, teaching_content: (current.teaching_content || []).map((item, itemIndex) => itemIndex === index ? { ...item, ...change } : item),
  } : current);

  const savePreparationEdits = async () => {
    if (!draftId || !preparation || draftStatus !== 'draft' || busy) return;
    setBusy('save'); setError('');
    const content = {
      session_title: preparation.session_title,
      objectives: preparation.objectives,
      agenda: preparation.agenda,
      activities: preparation.activities,
      teaching_content: preparation.teaching_content,
      understanding_checks: preparation.understanding_checks,
      preparation_notes: preparation.preparation_notes,
      limitations: (preparation.limitations || []).slice(0, 8),
    };
    try {
      await api.teachingStaffUpdatePreparation(draftId, { content });
      await loadWorkspace();
      showToast(t('Preparation draft saved.', '\u062a\u0645 \u062d\u0641\u0638 \u0645\u0633\u0648\u062f\u0629 \u0627\u0644\u062a\u062d\u0636\u064a\u0631.'));
    } catch (cause) { setError(cause?.message || t('The preparation draft could not be saved.', '\u062a\u0639\u0630\u0631 \u062d\u0641\u0638 \u0645\u0633\u0648\u062f\u0629 \u0627\u0644\u062a\u062d\u0636\u064a\u0631.')); }
    finally { setBusy(''); }
  };

  const archivePreparation = async () => {
    if (!draftId || draftStatus !== 'draft' || busy) return;
    setBusy('archive'); setError('');
    try {
      await api.teachingStaffUpdatePreparation(draftId, { status: 'archived' });
      setDraftStatus('archived'); await loadWorkspace();
      showToast(t('Preparation draft archived.', '\u062a\u0645 \u0623\u0631\u0634\u0641\u0629 \u0645\u0633\u0648\u062f\u0629 \u0627\u0644\u062a\u062d\u0636\u064a\u0631.'));
    } catch (cause) { setError(cause?.message || t('The draft could not be archived.', '\u062a\u0639\u0630\u0631 \u0623\u0631\u0634\u0641\u0629 \u0627\u0644\u0645\u0633\u0648\u062f\u0629.')); }
    finally { setBusy(''); }
  };

  return (
    <section className="cohort-card space-y-4 rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-base font-extrabold text-[#302521]">{t('Teaching preparation studio', '\u0645\u0633\u062a\u0648\u062f\u0639 \u0627\u0644\u062a\u062d\u0636\u064a\u0631 \u0627\u0644\u062a\u062f\u0631\u064a\u0633\u064a')}</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-[#6E645D]">{t('Prepare a class session from your assigned section and published course materials, or identify recurring student questions from its course channel.', '\u062d\u0636\u0651\u0631 \u062c\u0644\u0633\u0629 \u062f\u0631\u0627\u0633\u064a\u0629 \u0627\u0633\u062a\u0646\u0627\u062f\u064b\u0627 \u0625\u0644\u0649 \u0634\u0639\u0628\u062a\u0643 \u0648\u0627\u0644\u0645\u0648\u0627\u062f \u0627\u0644\u0645\u0646\u0634\u0648\u0631\u0629\u060c \u0623\u0648 \u062d\u0644\u0651\u0644 \u0623\u0633\u0626\u0644\u0629 \u0627\u0644\u0637\u0644\u0627\u0628 \u0627\u0644\u0645\u062a\u0643\u0631\u0631\u0629 \u0641\u064a \u0642\u0646\u0627\u0629 \u0627\u0644\u0645\u0642\u0631\u0631.')}</p>
        </div>
        <div className="flex items-center gap-2"><span className="rounded-full bg-[#F5F1E9] px-3 py-1 text-[10px] font-bold text-[#6E645D]">{sections.length} {t('assigned sections', '\u0634\u0639\u0628 \u0645\u0633\u0646\u062f\u0629')}</span><button type="button" onClick={loadWorkspace} disabled={workspaceLoading || !!busy} className="rounded-lg border border-[#E5DCCF] px-3 py-1.5 text-[10px] font-bold text-[#6E645D] disabled:opacity-50">{t('Refresh', '\u062a\u062d\u062f\u064a\u062b')}</button></div>
      </div>

      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p> : null}
      {workspaceLoading && !sections.length ? <p role="status" className="text-xs text-[#6E645D]">{t('Loading assigned sections...', '\u062c\u0627\u0631\u064d \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u0634\u0639\u0628 \u0627\u0644\u0645\u0633\u0646\u062f\u0629...')}</p> : null}
      {sections.length ? <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-bold text-[#514740]">{t('Assigned teaching section', '\u0627\u0644\u0634\u0639\u0628\u0629 \u0627\u0644\u062a\u062f\u0631\u064a\u0633\u064a\u0629 \u0627\u0644\u0645\u0633\u0646\u062f\u0629')}
          <select value={sectionId} onChange={(event) => { setSectionId(event.target.value); setQuestionAnalysis(null); }} disabled={!!draftId} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2.5 text-sm">{sections.map((section) => <option key={section.id} value={section.id}>{section.courseCode} · {section.courseTitle} · {section.code}{section.term ? ` · ${section.term}` : ''}</option>)}</select>
        </label>
        <label className="text-xs font-bold text-[#514740]">{t('Saved preparation drafts', '\u0645\u0633\u0648\u062f\u0627\u062a \u0627\u0644\u062a\u062d\u0636\u064a\u0631 \u0627\u0644\u0645\u062d\u0641\u0648\u0638\u0629')}
          <select value={draftId} onChange={(event) => { if (event.target.value) openDraft(event.target.value); else { setDraftId(''); setDraftStatus('draft'); setPreparation(null); setQuestionAnalysis(null); } }} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2.5 text-sm"><option value="">{t('New preparation', '\u062a\u062d\u0636\u064a\u0631 \u062c\u062f\u064a\u062f')}</option>{drafts.map((draft) => <option key={draft.id} value={draft.id}>{draft.topic} · {draft.section_code} · {draft.status}</option>)}</select>
        </label>
      </div> : workspaceLoading ? null : <p className="rounded-xl border border-dashed border-[#E5DCCF] p-4 text-xs text-[#6E645D]">{t('No teaching sections are assigned to your account yet.', '\u0644\u0627 \u062a\u0648\u062c\u062f \u0634\u0639\u0628 \u062a\u062f\u0631\u064a\u0633\u064a\u0629 \u0645\u0633\u0646\u062f\u0629 \u0644\u062d\u0633\u0627\u0628\u0643 \u062d\u0627\u0644\u064a\u064b\u0627.')}</p>}

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_150px]">
        <label className="text-xs font-bold text-[#514740]">{t('Class topic', '\u0645\u0648\u0636\u0648\u0639 \u0627\u0644\u062f\u0631\u0633')}
          <input value={topic} onChange={(event) => setTopic(event.target.value)} disabled={!!draftId} maxLength={240} placeholder={t('e.g. Cell membrane transport', '\u0645\u062b\u0627\u0644: \u0646\u0642\u0644 \u0627\u0644\u0645\u0648\u0627\u062f \u0639\u0628\u0631 \u063a\u0634\u0627\u0621 \u0627\u0644\u062e\u0644\u064a\u0629')} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2.5 text-sm" />
        </label>
        <label className="text-xs font-bold text-[#514740]">{t('Duration', '\u0627\u0644\u0645\u062f\u0629')}
          <select value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))} disabled={!!draftId} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2.5 text-sm">{[30,45,60,75,90,120,150,180].map((minutes) => <option key={minutes} value={minutes}>{minutes} {t('minutes', '\u062f\u0642\u064a\u0642\u0629')}</option>)}</select>
        </label>
      </div>
      <label className="block text-xs font-bold text-[#514740]">{t('Learning goals (one per line, optional)', '\u0623\u0647\u062f\u0627\u0641 \u0627\u0644\u062a\u0639\u0644\u0645 (\u0647\u062f\u0641 \u0641\u064a \u0643\u0644 \u0633\u0637\u0631\u060c \u0627\u062e\u062a\u064a\u0627\u0631\u064a\u0629)')}
        <textarea value={learningGoals} onChange={(event) => setLearningGoals(event.target.value)} disabled={!!draftId} rows={2} maxLength={2400} placeholder={t('What should students be able to explain or do?', '\u0645\u0627 \u0627\u0644\u0630\u064a \u064a\u062c\u0628 \u0623\u0646 \u064a\u0633\u062a\u0637\u064a\u0639 \u0627\u0644\u0637\u0644\u0627\u0628 \u0634\u0631\u062d\u0647 \u0623\u0648 \u062a\u0646\u0641\u064a\u0630\u0647\u061f')} className="mt-1 block w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2.5 text-sm" />
      </label>
      {selectedSection ? <p className="text-[10px] text-[#8A8178]">{selectedSection.courseCode} · {selectedSection.courseTitle} · {selectedSection.code}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={generatePreparation} disabled={!sectionId || topic.trim().length < 3 || !!busy} className="rounded-xl bg-[#B81104] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busy === 'preparation' ? t('Generating...', '\u062c\u0627\u0631\u064d \u0627\u0644\u0625\u0646\u0634\u0627\u0621...') : t('Generate & save preparation', '\u0625\u0646\u0634\u0627\u0621 \u0648\u062d\u0641\u0638 \u0627\u0644\u062a\u062d\u0636\u064a\u0631')}</button>
        <button type="button" onClick={analyzeQuestions} disabled={!sectionId || !!busy} className="rounded-xl border border-[#E5DCCF] bg-white px-4 py-2.5 text-xs font-bold text-[#514740] disabled:opacity-50">{busy === 'questions' ? t('Analyzing...', '\u062c\u0627\u0631\u064d \u0627\u0644\u062a\u062d\u0644\u064a\u0644...') : t('Analyze frequent student questions', '\u062a\u062d\u0644\u064a\u0644 \u0623\u0633\u0626\u0644\u0629 \u0627\u0644\u0637\u0644\u0627\u0628 \u0627\u0644\u0645\u062a\u0643\u0631\u0631\u0629')}</button>
      </div>

      {preparation ? <div className="space-y-3 rounded-xl border border-[#E5DCCF] bg-[#FCFBF6] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><label className="min-w-[220px] flex-1 text-xs font-bold text-[#514740]">{t('Session title', '\u0639\u0646\u0648\u0627\u0646 \u0627\u0644\u062c\u0644\u0633\u0629')}<input value={preparation.session_title} onChange={(event) => updatePreparation({ session_title: event.target.value })} disabled={draftStatus !== 'draft'} className="mt-1 block w-full rounded-lg border border-[#E5DCCF] bg-white px-3 py-2 text-sm" /></label>
          <span className="rounded-full bg-white px-3 py-1 text-[10px] font-bold text-[#6E645D]">{draftStatus}</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div><h3 className="text-xs font-extrabold text-[#302521]">{t('Learning objectives', '\u0623\u0647\u062f\u0627\u0641 \u0627\u0644\u062a\u0639\u0644\u0645')}</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[#514740]">{preparation.objectives.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
          <div><h3 className="text-xs font-extrabold text-[#302521]">{t('Timed teaching agenda', '\u062e\u0637\u0629 \u0627\u0644\u062f\u0631\u0633 \u0627\u0644\u0632\u0645\u0646\u064a\u0629')}</h3><ol className="mt-2 space-y-2">{preparation.agenda.map((item, index) => <li key={index} className="rounded-lg bg-white p-2 text-xs"><strong>{item.minutes} {t('min', '\u062f')}</strong><p className="mt-1 text-[#514740]">{item.activity}</p></li>)}</ol></div>
          <div><h3 className="text-xs font-extrabold text-[#302521]">{t('Active-learning activities', '\u0623\u0646\u0634\u0637\u0629 \u0627\u0644\u062a\u0639\u0644\u0645 \u0627\u0644\u0646\u0634\u0637')}</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[#514740]">{preparation.activities.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
          <div><h3 className="text-xs font-extrabold text-[#302521]">{t('Checks for understanding', '\u0627\u0644\u062a\u062d\u0642\u0642 \u0645\u0646 \u0627\u0644\u0641\u0647\u0645')}</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[#514740]">{preparation.understanding_checks.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
        </div>
        <div className="space-y-2"><h3 className="text-xs font-extrabold text-[#302521]">{t('Generated teaching content', '\u0627\u0644\u0645\u062d\u062a\u0648\u0649 \u0627\u0644\u062a\u062f\u0631\u064a\u0633\u064a \u0627\u0644\u0645\u0648\u0644\u0651\u062f')}</h3>
          {(preparation.teaching_content || []).length ? preparation.teaching_content.map((item, index) => <article key={`${item.type}-${index}`} className="rounded-lg border border-[#E8E3D9] bg-white p-3"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-[#F5F1E9] px-2 py-1 text-[9px] font-bold uppercase text-[#6E645D]">{item.type.replaceAll('_', ' ')}</span></div><input value={item.title} onChange={(event) => updateTeachingContent(index, { title: event.target.value })} disabled={draftStatus !== 'draft'} className="mt-2 block w-full rounded-lg border border-[#E5DCCF] bg-white px-3 py-2 text-xs font-bold text-[#302521]" /><textarea value={item.content} onChange={(event) => updateTeachingContent(index, { content: event.target.value })} disabled={draftStatus !== 'draft'} rows={4} className="mt-2 block w-full rounded-lg border border-[#E5DCCF] bg-white px-3 py-2 text-xs leading-5 text-[#514740]" /></article>) : <p className="rounded-lg border border-dashed border-[#E8E3D9] p-3 text-xs text-[#6E645D]">{t('The configured AI service has not yet returned editable teaching-content blocks for this draft. The lesson outline is still available.', '\u0644\u0645 \u064a\u0631\u0633\u0644 \u0645\u0632\u0648\u0651\u062f \u062e\u062f\u0645\u0629 \u0627\u0644\u0630\u0643\u0627\u0621 \u0627\u0644\u0627\u0635\u0637\u0646\u0627\u0639\u064a \u0628\u0639\u062f \u0643\u062a\u0644 \u0645\u062d\u062a\u0648\u0649 \u062a\u062f\u0631\u064a\u0633\u064a \u0642\u0627\u0628\u0644\u0629 \u0644\u0644\u062a\u0639\u062f\u064a\u0644 \u0644\u0647\u0630\u0647 \u0627\u0644\u0645\u0633\u0648\u062f\u0629. \u0645\u0627 \u0632\u0627\u0644\u062a \u062e\u0637\u0629 \u0627\u0644\u062f\u0631\u0633 \u0645\u062a\u0627\u062d\u0629.')}</p>}
        </div>
        <label className="block text-xs font-bold text-[#514740]">{t('Instructor preparation notes (editable)', '\u0645\u0644\u0627\u062d\u0638\u0627\u062a \u0627\u0644\u0645\u062f\u0631\u0633 (\u0642\u0627\u0628\u0644\u0629 \u0644\u0644\u062a\u0639\u062f\u064a\u0644)')}<textarea value={(preparation.preparation_notes || []).join('\n')} onChange={(event) => updatePreparation({ preparation_notes: event.target.value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean).slice(0, 8) })} rows={3} disabled={draftStatus !== 'draft'} className="mt-1 block w-full rounded-lg border border-[#E5DCCF] bg-white px-3 py-2 text-xs" /></label>
        {(preparation.limitations || []).length ? <div className="rounded-lg border border-[#E8E3D9] bg-white p-3"><h3 className="text-[11px] font-bold text-[#6E645D]">{t('Limitations and review reminders', '\u0627\u0644\u0642\u064a\u0648\u062f \u0648\u062a\u0630\u0643\u064a\u0631\u0627\u062a \u0627\u0644\u0645\u0631\u0627\u062c\u0639\u0629')}</h3><ul className="mt-1 list-disc space-y-1 pl-5 text-[11px] text-[#6E645D]">{preparation.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul></div> : null}
        <div className="flex flex-wrap gap-2">{draftStatus === 'draft' ? <><button type="button" onClick={savePreparationEdits} disabled={!!busy} className="rounded-lg bg-[#16845B] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy === 'save' ? t('Saving...', '\u062c\u0627\u0631\u064d \u0627\u0644\u062d\u0641\u0638...') : t('Save edits', '\u062d\u0641\u0638 \u0627\u0644\u062a\u0639\u062f\u064a\u0644\u0627\u062a')}</button><button type="button" onClick={archivePreparation} disabled={!!busy} className="rounded-lg border border-[#E5DCCF] px-3 py-2 text-xs font-bold text-[#6E645D] disabled:opacity-50">{t('Archive draft', '\u0623\u0631\u0634\u0641\u0629 \u0627\u0644\u0645\u0633\u0648\u062f\u0629')}</button></> : <p className="text-xs text-[#6E645D]">{t('This archived draft is read-only.', '\u0647\u0630\u0647 \u0627\u0644\u0645\u0633\u0648\u062f\u0629 \u0645\u0624\u0631\u0634\u0641\u0629 \u0648\u0645\u062a\u0627\u062d\u0629 \u0644\u0644\u0642\u0631\u0627\u0621\u0629 \u0641\u0642\u0637.')}</p>}</div>
      </div> : null}

      {questionAnalysis ? <div className="space-y-3 rounded-xl border border-[#E5DCCF] bg-white p-4">
        <div><h3 className="text-sm font-extrabold text-[#302521]">{t('Recurring student-question themes', '\u0645\u0648\u0636\u0648\u0639\u0627\u062a \u0623\u0633\u0626\u0644\u0629 \u0627\u0644\u0637\u0644\u0627\u0628 \u0627\u0644\u0645\u062a\u0643\u0631\u0631\u0629')}</h3><p className="mt-1 text-xs text-[#514740]">{questionAnalysis.summary}</p></div>
        {questionAnalysis.clusters.map((cluster, index) => <article key={`${cluster.topic}-${index}`} className="rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3 space-y-2"><h4 className="text-xs font-extrabold text-[#302521]">{cluster.topic} <span className="font-normal text-[#8A8178]">· {cluster.question_count} {t('messages', '\u0631\u0633\u0627\u0626\u0644')}</span></h4><p className="text-xs text-[#514740]">{cluster.summary}</p><div><p className="text-[10px] font-bold uppercase text-[#6E645D]">{t('Sample questions', '\u0623\u0645\u062b\u0644\u0629 \u0644\u0644\u0623\u0633\u0626\u0644\u0629')}</p><ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-[#514740]">{cluster.sample_questions.map((question, questionIndex) => <li key={questionIndex}>{question}</li>)}</ul></div><div className="grid gap-2 sm:grid-cols-2"><div className="rounded-lg bg-white p-2"><p className="text-[10px] font-bold uppercase text-[#6E645D]">{t('Suggested response', '\u0631\u062f \u0645\u0642\u062a\u0631\u062d')}</p><p className="mt-1 text-xs text-[#514740]">{cluster.recommended_response}</p></div><div className="rounded-lg bg-white p-2"><p className="text-[10px] font-bold uppercase text-[#6E645D]">{t('Teaching follow-up', '\u062e\u0637\u0648\u0629 \u062a\u062f\u0631\u064a\u0633\u064a\u0629 \u0644\u0627\u062d\u0642\u0629')}</p><p className="mt-1 text-xs text-[#514740]">{cluster.teaching_follow_up}</p></div></div></article>)}
        {questionAnalysis.limitations?.length ? <ul className="list-disc space-y-1 pl-5 text-[10px] text-[#8A8178]">{questionAnalysis.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul> : null}
      </div> : null}
    </section>
  );
}

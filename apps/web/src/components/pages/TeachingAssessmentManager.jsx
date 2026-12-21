import React, { useCallback, useEffect, useState } from 'react';
import { useCohort } from '../../context/CohortContext';

const EMPTY = { offeringId: '', kind: 'assignment', delivery: 'online', title: '', instructions: '', opensAt: '', dueAt: '', closesAt: '', timeLimitMinutes: '', maxAttempts: 1, maxScore: '', aiAssistance: 'hints_only' };
const EMPTY_QUESTION = { stem: '', type: 'short_answer', points: 1, referenceAnswer: '', options: [{ id: 'a', text: '' }, { id: 'b', text: '' }, { id: 'c', text: '' }, { id: 'd', text: '' }], correctOptions: [], explanation: '' };
const localDateTime = (value) => {
  if (!value) return '';
  const date = new Date(value);
  const pad = (part) => String(part).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
};
const isoDateTime = (value) => value ? new Date(value).toISOString() : null;

export function TeachingAssessmentManager() {
  const { api, t, showToast } = useCohort();
  const [data, setData] = useState({ offerings: [], assessments: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [question, setQuestion] = useState(EMPTY_QUESTION);
  const [draftGrades, setDraftGrades] = useState([]);
  const [draftGradesLoading, setDraftGradesLoading] = useState(false);
  const [draftGradesError, setDraftGradesError] = useState('');
  const [draftGradeReviewToken, setDraftGradeReviewToken] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.teachingAssessments();
      setData(result);
      setError('');
      setSelectedId((current) => current && result.assessments.some((item) => item.id === current) ? current : (result.assessments[0]?.id || ''));
    } catch (err) {
      setError(err?.message || t('Could not load assessments.', 'تعذر تحميل التقييمات.'));
    } finally { setLoading(false); }
  }, [api, t]);
  useEffect(() => { refresh(); }, [refresh]);

  const selected = data.assessments.find((item) => item.id === selectedId) || null;
  useEffect(() => {
    if (!selected || selected.status !== 'closed' || !selected.canReleaseGrades) {
      setDraftGrades([]); setDraftGradesError(''); setDraftGradeReviewToken(null); setDraftGradesLoading(false); return undefined;
    }
    let active = true;
    setDraftGradesLoading(true); setDraftGradesError(''); setDraftGradeReviewToken(null);
    api.teachingAssessmentDraftGrades(selected.id)
      .then((result) => { if (active) { setDraftGrades(result.grades || []); setDraftGradeReviewToken(result.reviewToken || null); } })
      .catch((err) => { if (active) setDraftGradesError(err?.message || t('Could not load draft grades for review.', '\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u0645\u0633\u0648\u062f\u0627\u062a \u0627\u0644\u062f\u0631\u062c\u0627\u062a \u0644\u0644\u0645\u0631\u0627\u062c\u0639\u0629.')); })
      .finally(() => { if (active) setDraftGradesLoading(false); });
    return () => { active = false; };
  }, [api, selected?.id, selected?.status, selected?.canReleaseGrades, selected?.draftGradeCount, t]);
  const updateForm = (key, value) => setForm((previous) => ({ ...previous, [key]: value }));
  const beginCreate = () => { setEditingId(''); setForm({ ...EMPTY, offeringId: data.offerings[0]?.id || '' }); };
  const beginEdit = (item) => {
    setEditingId(item.id); setSelectedId(item.id);
    setForm({
      offeringId: item.offeringId, sectionId: item.sectionId, kind: item.kind, delivery: item.delivery,
      title: item.title, instructions: item.instructions || '', opensAt: localDateTime(item.opensAt),
      dueAt: localDateTime(item.dueAt), closesAt: localDateTime(item.closesAt),
      timeLimitMinutes: item.timeLimitMinutes ?? '', maxAttempts: item.maxAttempts,
      maxScore: item.maxScore ?? '', aiAssistance: item.aiAssistance,
    });
  };

  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    const payload = {
      sectionId: form.sectionId || null, kind: form.kind, delivery: form.delivery, title: form.title,
      instructions: form.instructions.trim() || null, opensAt: isoDateTime(form.opensAt),
      dueAt: isoDateTime(form.dueAt), closesAt: isoDateTime(form.closesAt),
      timeLimitMinutes: form.timeLimitMinutes === '' ? null : Number(form.timeLimitMinutes),
      maxAttempts: Number(form.maxAttempts), maxScore: form.maxScore === '' ? null : Number(form.maxScore),
      aiAssistance: form.aiAssistance,
    };
    try {
      if (editingId) await api.updateTeachingAssessment(editingId, payload);
      else {
        const created = await api.createTeachingAssessment({ ...payload, offeringId: form.offeringId });
        setSelectedId(created.id);
      }
      await refresh(); setEditingId(''); setForm(EMPTY);
      showToast(t('Assessment draft saved.', 'تم حفظ مسودة التقييم.'));
    } catch (err) { setError(err?.message || t('Could not save this assessment.', 'تعذر حفظ التقييم.')); }
    finally { setBusy(false); }
  };

  const addQuestion = async (event) => {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true); setError('');
    try {
      await api.addTeachingAssessmentQuestion(selected.id, { ...question, options: question.options.filter((option) => option.text.trim()), points: Number(question.points) });
      setQuestion(EMPTY_QUESTION);
      await refresh();
      showToast(t('Question added to the draft assessment.', 'تمت إضافة السؤال إلى مسودة التقييم.'));
    } catch (err) { setError(err?.message || t('Could not add this question.', 'تعذر إضافة السؤال.')); }
    finally { setBusy(false); }
  };

  const changeStatus = async (status) => {
    if (!selected || busy) return;
    setBusy(true); setError('');
    try {
      const result = await api.setTeachingAssessmentStatus(selected.id, status);
      await refresh();
      showToast(result.reopened ? t('Assessment reopened for students.', 'تمت إعادة فتح التقييم للطلاب.') : status === 'published' ? t('Assessment published.', 'تم نشر التقييم.') : t('Assessment closed.', 'تم إغلاق التقييم.'));
    } catch (err) { setError(err?.message || t('Could not update assessment status.', 'تعذر تحديث حالة التقييم.')); }
    finally { setBusy(false); }
  };

  const releaseGrades = async () => {
    if (!selected || busy || selected.status !== 'closed' || !selected.canReleaseGrades || selected.draftGradeCount < 1) return;
    if (draftGradesLoading || draftGradesError || !draftGradeReviewToken || draftGrades.length !== selected.draftGradeCount) {
      setError(t('Load and review every draft grade before releasing results.', '\u062d\u0645\u0651\u0644 \u0648\u0631\u0627\u062c\u0639 \u0643\u0644 \u0645\u0633\u0648\u062f\u0629 \u062f\u0631\u062c\u0629 \u0642\u0628\u0644 \u0646\u0634\u0631 \u0627\u0644\u0646\u062a\u0627\u0626\u062c.')); return;
    }
    setBusy(true); setError('');
    try {
      const result = await api.releaseTeachingAssessmentGrades(selected.id, { reviewToken: draftGradeReviewToken });
      await refresh();
      showToast(result.scheduled
        ? t(`Published ${result.publishedCount} grade(s). Students can view them from ${new Date(result.gradesReleasedAt).toLocaleString()}.`, `\u062a\u0645 \u0627\u0639\u062a\u0645\u0627\u062f ${result.publishedCount} \u062f\u0631\u062c\u0629. \u0633\u062a\u0638\u0647\u0631 \u0644\u0644\u0637\u0644\u0627\u0628 \u0641\u064a ${new Date(result.gradesReleasedAt).toLocaleString()}.`)
        : t(`Released ${result.publishedCount} grade(s) to students.`, `\u062a\u0645 \u0646\u0634\u0631 ${result.publishedCount} \u062f\u0631\u062c\u0629 \u0644\u0644\u0637\u0644\u0627\u0628.`));
    } catch (err) { setError(err?.message || t('Could not release assessment grades.', '\u062a\u0639\u0630\u0631 \u0646\u0634\u0631 \u062f\u0631\u062c\u0627\u062a \u0627\u0644\u062a\u0642\u064a\u064a\u0645.')); }
    finally { setBusy(false); }
  };

  const fieldClass = 'w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2 text-sm text-[#1A1715]';
  const buttonClass = 'rounded-xl px-4 py-2 text-sm font-bold transition-colors disabled:opacity-50';
  return (
    <section className="space-y-5">
      <div className="cohort-card rounded-2xl p-5 sm:p-6 space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-widest text-[#B81104]">{t('Persistent assessment lifecycle', 'دورة حياة التقييمات')}</p>
        <h2 className="text-xl font-extrabold text-[#1A1715]">{t('Assessment authoring & publishing', 'إنشاء التقييمات ونشرها')}</h2>
        <p className="text-sm text-[#6E645D]">{t('Create assessment drafts for courses you teach, add multiple-choice, true/false or written-response questions, then publish, close or reopen them. Student access remains governed by the assessment schedule and enrolment rules.', '\u0623\u0646\u0634\u0626 \u0645\u0633\u0648\u062f\u0627\u062a \u0644\u0644\u0645\u0642\u0631\u0631\u0627\u062a \u0627\u0644\u062a\u064a \u062a\u062f\u0631\u0651\u0633\u0647\u0627\u060c \u0648\u0623\u0636\u0641 \u0623\u0633\u0626\u0644\u0629 \u0627\u062e\u062a\u064a\u0627\u0631 \u0645\u062a\u0639\u062f\u062f \u0623\u0648 \u0635\u062d\u064a\u062d \u0648\u062e\u0637\u0623 \u0623\u0648 \u0625\u062c\u0627\u0628\u0627\u062a \u0643\u062a\u0627\u0628\u064a\u0629\u060c \u062b\u0645 \u0627\u0646\u0634\u0631\u0647\u0627 \u0623\u0648 \u0623\u063a\u0644\u0642\u0647\u0627 \u0623\u0648 \u0623\u0639\u062f \u0641\u062a\u062d\u0647\u0627. \u064a\u0638\u0644 \u0648\u0635\u0648\u0644 \u0627\u0644\u0637\u0644\u0627\u0628 \u062e\u0627\u0636\u0639\u064b\u0627 \u0644\u0645\u0648\u0627\u0639\u064a\u062f \u0627\u0644\u062a\u0642\u064a\u064a\u0645 \u0648\u0642\u0648\u0627\u0639\u062f \u0627\u0644\u062a\u0633\u062c\u064a\u0644.')}</p>
      </div>
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.9fr)] gap-5">
        <div className="cohort-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-extrabold text-[#1A1715]">{t('Assigned-course assessments', 'تقييمات المقررات المسندة')}</h3>
            <button type="button" onClick={beginCreate} disabled={!data.offerings.length} className={buttonClass + ' bg-[#B81104] text-[#FFFACD]'}>{t('New draft', 'مسودة جديدة')}</button>
          </div>
          {loading ? <p className="text-sm text-[#6E645D]">{t('Loading assessments…', 'جارٍ تحميل التقييمات…')}</p> :
            data.assessments.length ? <div className="space-y-2">
              {data.assessments.map((item) => (
                <button type="button" key={item.id} onClick={() => { setSelectedId(item.id); setEditingId(''); }}
                  className={'w-full rounded-xl border p-3 text-left transition-colors ' + (selectedId === item.id ? 'border-[#B81104] bg-[#FFF8E7]' : 'border-[#E5DCCF] bg-white hover:border-[#B81104]/50')}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#1A1715]">{item.title}</span>
                    <span className="text-[11px] font-bold uppercase tracking-wide text-[#6E645D]">{item.status}</span>
                  </div>
                  <p className="mt-1 text-xs text-[#6E645D]">{item.courseCode} · {item.kind.replace('_', ' ')} · {item.questionCount} {t('questions', 'أسئلة')}</p>
                </button>
              ))}
            </div> : <p className="text-sm text-[#6E645D]">{t('No persistent assessments yet. Create a draft to begin.', 'لا توجد تقييمات محفوظة بعد. أنشئ مسودة للبدء.')}</p>}
          {selected && !editingId && <div className="rounded-xl border border-[#E5DCCF] p-4 space-y-3">
            <div><h4 className="font-extrabold text-[#1A1715]">{selected.title}</h4><p className="text-xs text-[#6E645D]">{selected.courseCode} · {selected.status} · {selected.questionCount} {t('questions', 'أسئلة')}</p></div>
            <div className="flex flex-wrap gap-2">
              {selected.status === 'draft' && <><button type="button" onClick={() => beginEdit(selected)} className={buttonClass + ' border border-[#E5DCCF]'}>{t('Edit draft', 'تعديل المسودة')}</button><button type="button" disabled={busy || selected.questionCount < 1} onClick={() => changeStatus('published')} className={buttonClass + ' bg-[#146C43] text-white'}>{t('Publish', 'نشر')}</button></>}
              {selected.status === 'published' && <button type="button" disabled={busy} onClick={() => changeStatus('closed')} className={buttonClass + ' bg-[#6E645D] text-white'}>{t('Close assessment', 'إغلاق التقييم')}</button>}
              {selected.status === 'closed' && !selected.gradesReleasedAt && <button type="button" disabled={busy || selected.questionCount < 1} onClick={() => changeStatus('published')} className={buttonClass + ' bg-[#146C43] text-white'}>{t('Reopen', 'إعادة فتح')}</button>}
            </div>
            {selected.status === 'closed' && selected.canReleaseGrades && <div className="rounded-xl border border-[#D8C9A9] bg-[#FFFCF5] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{t('Grade release approval', '\u0627\u0639\u062a\u0645\u0627\u062f \u0646\u0634\u0631 \u0627\u0644\u062f\u0631\u062c\u0627\u062a')}</strong><span className="text-xs text-[#6E645D]">{selected.draftGradeCount} {t('draft grades ready', '\u062f\u0631\u062c\u0629 \u0645\u0633\u0648\u062f\u0629 \u062c\u0627\u0647\u0632\u0629')}</span></div>
              {selected.gradesReleasedAt && <p className="text-xs text-[#6E645D]">{t('Initial release time:', '\u0645\u0648\u0639\u062f \u0627\u0644\u0646\u0634\u0631 \u0627\u0644\u0623\u0648\u0644:')} {new Date(selected.gradesReleasedAt).toLocaleString()}</p>}
              <p className="text-xs text-[#6E645D]">{t('Review each student score and feedback below. Only users with grades.manage can approve and release; the assessment must be closed and all submitted attempts graded.', '\u0631\u0627\u062c\u0639 \u062f\u0631\u062c\u0629 \u0643\u0644 \u0637\u0627\u0644\u0628 \u0648\u0627\u0644\u0645\u0644\u0627\u062d\u0638\u0627\u062a \u0623\u062f\u0646\u0627\u0647. \u064a\u0645\u0643\u0646 \u0644\u0645\u0646 \u0644\u062f\u064a\u0647\u0645 \u0635\u0644\u0627\u062d\u064a\u0629 grades.manage \u0641\u0642\u0637 \u0627\u0639\u062a\u0645\u0627\u062f \u0627\u0644\u0646\u0634\u0631. \u064a\u062c\u0628 \u0625\u063a\u0644\u0627\u0642 \u0627\u0644\u062a\u0642\u064a\u064a\u0645 \u0648\u062a\u0635\u062d\u064a\u062d \u062c\u0645\u064a\u0639 \u0627\u0644\u0645\u062d\u0627\u0648\u0644\u0627\u062a \u0627\u0644\u0645\u0642\u062f\u0645\u0629.')}</p>
              {draftGradesLoading ? <p className="text-sm text-[#6E645D]">{t('Loading draft grades...', '\u062c\u0627\u0631\u064d \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u062f\u0631\u062c\u0627\u062a...')}</p> : draftGradesError ? <p role="alert" className="text-sm text-red-700">{draftGradesError}</p> : <div className="max-h-72 space-y-2 overflow-y-auto rounded-xl border border-[#E8E3D9] p-3">
                {draftGrades.map((grade) => <article key={grade.id} className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EEE9E1] pb-2 last:border-0 last:pb-0">
                  <div className="min-w-0 flex-1"><strong className="text-sm">{grade.studentName}</strong>{grade.studentReference && <span className="ms-2 text-[10px] text-[#8A8178]">{grade.studentReference}</span>}{grade.feedback && <p className="mt-1 whitespace-pre-wrap text-xs text-[#6E645D]">{grade.feedback}</p>}<p className="mt-1 text-[10px] text-[#8A8178]">{grade.source} \u00b7 {new Date(grade.createdAt).toLocaleString()}</p></div>
                  <strong className="shrink-0 text-sm tabular-nums">{grade.score} / {grade.maxScore}</strong>
                </article>)}
                {!draftGrades.length && <p className="text-sm text-[#6E645D]">{t('No draft grades are waiting for approval.', '\u0644\u0627 \u062a\u0648\u062c\u062f \u062f\u0631\u062c\u0627\u062a \u0645\u0633\u0648\u062f\u0629 \u0628\u0627\u0646\u062a\u0638\u0627\u0631 \u0627\u0644\u0627\u0639\u062a\u0645\u0627\u062f.')}</p>}
              </div>}
              {selected.draftGradeCount > draftGrades.length && <p className="text-xs text-amber-700">{t('The review list is incomplete. Approval is disabled until every draft grade is loaded.', '\u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0631\u0627\u062c\u0639\u0629 \u063a\u064a\u0631 \u0645\u0643\u062a\u0645\u0644\u0629. \u062a\u0645 \u062a\u0639\u0637\u064a\u0644 \u0627\u0644\u0627\u0639\u062a\u0645\u0627\u062f \u062d\u062a\u0649 \u062a\u062d\u0645\u064a\u0644 \u0643\u0627\u0641\u0629 \u0627\u0644\u062f\u0631\u062c\u0627\u062a.')}</p>}
              <button type="button" disabled={busy || draftGradesLoading || !!draftGradesError || !draftGradeReviewToken || selected.draftGradeCount < 1 || draftGrades.length !== selected.draftGradeCount} onClick={releaseGrades} className={buttonClass + ' bg-[#146C43] text-white'}>{busy ? t('Publishing grades...', '\u062c\u0627\u0631\u064d \u0646\u0634\u0631 \u0627\u0644\u062f\u0631\u062c\u0627\u062a...') : t('Approve & release draft grades', '\u0627\u0639\u062a\u0645\u0627\u062f \u0648\u0646\u0634\u0631 \u0627\u0644\u062f\u0631\u062c\u0627\u062a \u0627\u0644\u0645\u0633\u0648\u062f\u0629')}</button>
            </div>}
            {selected.status === 'draft' && <form onSubmit={addQuestion} className="pt-3 border-t border-[#E5DCCF] space-y-3">
              <h5 className="text-sm font-extrabold text-[#1A1715]">{t('Add assessment question', '\u0625\u0636\u0627\u0641\u0629 \u0633\u0624\u0627\u0644 \u0644\u0644\u062a\u0642\u064a\u064a\u0645')}</h5>
              <textarea required minLength={5} maxLength={5000} value={question.stem} onChange={(e) => setQuestion((v) => ({ ...v, stem: e.target.value }))} placeholder={t('Question prompt', 'Question prompt')} className={fieldClass} rows={3} />
              <div className="grid grid-cols-2 gap-2">
                <select value={question.type} onChange={(e) => setQuestion((v) => ({ ...v, type: e.target.value, correctOptions: e.target.value === 'true_false' ? ['true'] : [] }))} className={fieldClass}>
                  <option value="mcq_single">Multiple choice - single answer</option><option value="mcq_multi">Multiple choice - multiple answers</option><option value="true_false">True / False</option><option value="short_answer">Short answer</option><option value="essay">Essay</option><option value="problem">Problem</option><option value="programming">Programming</option>
                </select>
                <input type="number" min="0.01" step="0.01" required value={question.points} onChange={(e) => setQuestion((v) => ({ ...v, points: e.target.value }))} className={fieldClass} aria-label={t('Question points', 'Question points')} />
              </div>
              {question.type === 'mcq_single' || question.type === 'mcq_multi' ? <div className="space-y-2 rounded-xl border border-[#E5DCCF] p-3">
                <p className="text-xs font-bold text-[#6E645D]">{t('Options and correct answer(s)', '\u0627\u0644\u062e\u064a\u0627\u0631\u0627\u062a \u0648\u0627\u0644\u0625\u062c\u0627\u0628\u0629 \u0627\u0644\u0635\u062d\u064a\u062d\u0629')}</p>
                {question.options.map((option, index) => <div key={option.id} className="flex items-center gap-2">
                  <input type={question.type === 'mcq_single' ? 'radio' : 'checkbox'} name="correct-option" checked={question.correctOptions.includes(option.id)} onChange={(event) => setQuestion((v) => ({ ...v, correctOptions: question.type === 'mcq_single' ? [option.id] : event.target.checked ? [...v.correctOptions, option.id] : v.correctOptions.filter((id) => id !== option.id) }))} aria-label={t(`Mark option ${option.id} correct`, `Mark option ${option.id} correct`)} />
                  <input required={index < 2} maxLength={500} value={option.text} onChange={(event) => setQuestion((v) => ({ ...v, options: v.options.map((item) => item.id === option.id ? { ...item, text: event.target.value } : item) }))} placeholder={t(`Option ${option.id.toUpperCase()}`, `Option ${option.id.toUpperCase()}`)} className={fieldClass} />
                </div>)}
                <p className="text-[11px] text-[#6E645D]">{question.type === 'mcq_multi' ? t('Select every correct option.', '\u062d\u062f\u062f \u062c\u0645\u064a\u0639 \u0627\u0644\u062e\u064a\u0627\u0631\u0627\u062a \u0627\u0644\u0635\u062d\u064a\u062d\u0629.') : t('Select exactly one correct option.', '\u062d\u062f\u062f \u062e\u064a\u0627\u0631\u064b\u0627 \u0635\u062d\u064a\u062d\u064b\u0627 \u0648\u0627\u062d\u062f\u064b\u0627.')}</p>
              </div> : question.type === 'true_false' ? <div className="flex flex-wrap gap-4 rounded-xl border border-[#E5DCCF] p-3 text-sm">
                {['true', 'false'].map((value) => <label key={value} className="flex items-center gap-2"><input type="radio" name="true-false-answer" checked={question.correctOptions[0] === value} onChange={() => setQuestion((v) => ({ ...v, correctOptions: [value] }))} />{value === 'true' ? t('True', '\u0635\u062d\u064a\u062d') : t('False', '\u062e\u0637\u0623')}</label>)}
              </div> : <textarea required maxLength={10000} value={question.referenceAnswer} onChange={(e) => setQuestion((v) => ({ ...v, referenceAnswer: e.target.value }))} placeholder={t('Reference answer / marking guide', 'Reference answer / marking guide')} className={fieldClass} rows={3} />}
              <input value={question.explanation} onChange={(e) => setQuestion((v) => ({ ...v, explanation: e.target.value }))} placeholder={t('Optional explanation', '\u0634\u0631\u062d \u0627\u062e\u062a\u064a\u0627\u0631\u064a')} className={fieldClass} />
              <button type="submit" disabled={busy} className={buttonClass + ' bg-[#1A1715] text-white'}>{t('Add question', 'إضافة السؤال')}</button>
            </form>}
          </div>}
        </div>

        <form onSubmit={save} className="cohort-card rounded-2xl p-5 space-y-3">
          <h3 className="font-extrabold text-[#1A1715]">{editingId ? t('Edit assessment draft', 'تعديل مسودة التقييم') : t('Create assessment draft', 'إنشاء مسودة تقييم')}</h3>
          <label className="block text-xs font-bold text-[#6E645D]">{t('Course offering', 'المقرر الدراسي')}
            <select required disabled={Boolean(editingId)} value={form.offeringId} onChange={(e) => updateForm('offeringId', e.target.value)} className={fieldClass}>
              <option value="">{t('Choose an assigned course', 'اختر مقررًا مسندًا')}</option>
              {data.offerings.map((item) => <option key={item.id} value={item.id}>{item.courseCode} · {item.courseTitle}{item.termCode ? ' (' + item.termCode + ')' : ''}</option>)}
            </select>
          </label>
          <label className="block text-xs font-bold text-[#6E645D]">{t('Title', 'العنوان')}<input required maxLength={200} value={form.title} onChange={(e) => updateForm('title', e.target.value)} className={fieldClass} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-bold text-[#6E645D]">{t('Type', 'النوع')}<select value={form.kind} onChange={(e) => updateForm('kind', e.target.value)} className={fieldClass}><option value="assignment">Assignment</option><option value="quiz">Quiz</option><option value="midterm">Midterm</option><option value="final_exam">Final exam</option><option value="project">Project</option><option value="lab">Lab</option></select></label>
            <label className="text-xs font-bold text-[#6E645D]">{t('Delivery', 'طريقة التقديم')}<select value={form.delivery} onChange={(e) => updateForm('delivery', e.target.value)} className={fieldClass}><option value="online">Online</option><option value="in_hall">In hall</option><option value="upload">Upload</option></select></label>
          </div>
          <label className="block text-xs font-bold text-[#6E645D]">{t('Instructions', 'التعليمات')}<textarea rows={3} maxLength={10000} value={form.instructions} onChange={(e) => updateForm('instructions', e.target.value)} className={fieldClass} /></label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-xs font-bold text-[#6E645D]">{t('Opens at', 'يفتح في')}<input type="datetime-local" value={form.opensAt} onChange={(e) => updateForm('opensAt', e.target.value)} className={fieldClass} /></label>
            <label className="text-xs font-bold text-[#6E645D]">{t('Due at', 'موعد التسليم')}<input type="datetime-local" value={form.dueAt} onChange={(e) => updateForm('dueAt', e.target.value)} className={fieldClass} /></label>
            <label className="text-xs font-bold text-[#6E645D]">{t('Late close at', 'إغلاق التسليم المتأخر')}<input type="datetime-local" value={form.closesAt} onChange={(e) => updateForm('closesAt', e.target.value)} className={fieldClass} /></label>
            <label className="text-xs font-bold text-[#6E645D]">{t('Time limit (minutes)', 'المدة بالدقائق')}<input type="number" min="1" max="1440" value={form.timeLimitMinutes} onChange={(e) => updateForm('timeLimitMinutes', e.target.value)} className={fieldClass} /></label>
            <label className="text-xs font-bold text-[#6E645D]">{t('Maximum attempts', 'عدد المحاولات')}<input type="number" min="1" max="20" value={form.maxAttempts} onChange={(e) => updateForm('maxAttempts', e.target.value)} className={fieldClass} /></label>
            <label className="text-xs font-bold text-[#6E645D]">{t('Maximum score (optional)', 'الدرجة القصوى (اختياري)')}<input type="number" min="0.01" step="0.01" value={form.maxScore} onChange={(e) => updateForm('maxScore', e.target.value)} className={fieldClass} /></label>
          </div>
          <label className="block text-xs font-bold text-[#6E645D]">{t('AI assistance', 'مساعدة الذكاء الاصطناعي')}<select value={form.aiAssistance} onChange={(e) => updateForm('aiAssistance', e.target.value)} className={fieldClass}><option value="hints_only">Hints only</option><option value="allowed">Allowed</option><option value="disabled">Disabled</option></select></label>
          <button type="submit" disabled={busy || !form.offeringId || !form.title.trim()} className={buttonClass + ' w-full bg-[#B81104] text-[#FFFACD]'}>{busy ? t('Saving…', 'جارٍ الحفظ…') : t('Save draft', 'حفظ المسودة')}</button>
          {editingId && <button type="button" onClick={() => { setEditingId(''); setForm(EMPTY); }} className={buttonClass + ' w-full border border-[#E5DCCF]'}>{t('Cancel editing', 'إلغاء التعديل')}</button>}
        </form>
      </div>
    </section>
  );
}

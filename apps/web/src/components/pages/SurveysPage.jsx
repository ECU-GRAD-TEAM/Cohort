import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardList, RefreshCw, Send, CheckCircle2, Clock3 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

const dateLabel = (value, lang) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const qid = (q, i) => String(q.id ?? q.key ?? i);
const qtitle = q => q.title ?? q.prompt ?? q.question ?? q.label ?? 'Question';
const qtype = q => String(q.type ?? q.kind ?? 'text').toLowerCase();

export function SurveysPage() {
  const { t, lang, showToast } = useCohort();
  const [surveys, setSurveys] = useState([]), [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(true), [submitting, setSubmitting] = useState('');
  const [error, setError] = useState(''), [done, setDone] = useState(new Set());
  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data, error: failure } = await supabase.from('surveys').select('id,title,description,is_anonymous,questions,opens_at,closes_at,offering_id').order('opens_at');
    if (failure) { setError(failure.message); setSurveys([]); }
    else {
      const rows = data ?? []; setSurveys(rows);
      if (rows.length) {
        const { data: participation, error: partError } = await supabase.from('survey_participation').select('survey_id').in('survey_id', rows.map(x => x.id));
        if (partError) setError(partError.message); else setDone(new Set((participation ?? []).map(x => x.survey_id)));
      } else setDone(new Set());
    }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  const setAnswer = (sid, key, value) => setAnswers(old => ({ ...old, [sid]: { ...(old[sid] ?? {}), [key]: value } }));
  async function submit(survey) {
    const questions = Array.isArray(survey.questions) ? survey.questions : [], values = answers[survey.id] ?? {};
    const missing = questions.some((q, i) => q.required !== false && (values[qid(q, i)] === undefined || values[qid(q, i)] === '' || (Array.isArray(values[qid(q, i)]) && !values[qid(q, i)].length)));
    if (missing) { setError(t('Please answer every required question.', 'يرجى الإجابة عن جميع الأسئلة المطلوبة.')); return; }
    setSubmitting(survey.id); setError('');
    const { error: failure } = await supabase.rpc('submit_survey_response', { p_survey: survey.id, p_answers: values });
    if (failure) setError(failure.message);
    else { setDone(old => new Set([...old, survey.id])); setAnswers(old => ({ ...old, [survey.id]: {} })); showToast(t('Your survey response was submitted.', 'تم إرسال إجابتك على الاستبيان.')); }
    setSubmitting('');
  }
  function questionInput(survey, q, i) {
    const key = qid(q, i), type = qtype(q), value = answers[survey.id]?.[key] ?? ((type.includes('multi') || type.includes('checkbox')) ? [] : '');
    const options = Array.isArray(q.options) ? q.options : [], inputClass = 'mt-2 w-full rounded-xl border border-[#E8E3D9] bg-white p-3 text-sm';
    const optionValue = o => typeof o === 'string' ? o : o.value ?? o.label ?? o.text ?? '';
    const optionLabel = o => typeof o === 'string' ? o : o.label ?? o.text ?? String(o.value ?? '');
    if (['choice','select','radio','single'].some(x => type.includes(x))) return <fieldset key={key} className="rounded-xl bg-[#FCFBF6] p-4"><legend className="text-sm font-bold">{qtitle(q)}{q.required !== false ? ' *' : ''}</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{options.map((o,j) => <label key={j} className="flex items-center gap-2 rounded-lg border bg-white p-3 text-sm"><input type="radio" name={survey.id+key} checked={value === optionValue(o)} onChange={() => setAnswer(survey.id,key,optionValue(o))}/>{optionLabel(o)}</label>)}</div></fieldset>;
    if (type.includes('multi') || type.includes('checkbox')) return <fieldset key={key} className="rounded-xl bg-[#FCFBF6] p-4"><legend className="text-sm font-bold">{qtitle(q)}{q.required !== false ? ' *' : ''}</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{options.map((o,j) => <label key={j} className="flex items-center gap-2 rounded-lg border bg-white p-3 text-sm"><input type="checkbox" checked={value.includes(optionValue(o))} onChange={e => setAnswer(survey.id,key,e.target.checked ? [...value,optionValue(o)] : value.filter(v => v !== optionValue(o)))}/>{optionLabel(o)}</label>)}</div></fieldset>;
    return <label key={key} className="block rounded-xl bg-[#FCFBF6] p-4 text-sm font-bold">{qtitle(q)}{q.required !== false ? ' *' : ''}{type.includes('rating') || type.includes('scale') ? <select className={inputClass} value={value} onChange={e => setAnswer(survey.id,key,e.target.value)}><option value="">—</option>{Array.from({length:Number(q.max ?? 5)-Number(q.min ?? 1)+1},(_,j)=>Number(q.min ?? 1)+j).map(n=><option key={n} value={n}>{n}</option>)}</select> : type.includes('long') || type.includes('textarea') || type.includes('essay') ? <textarea rows={3} maxLength={4000} className={inputClass} value={value} onChange={e=>setAnswer(survey.id,key,e.target.value)}/> : <input className={inputClass} type={type.includes('number')?'number':type.includes('date')?'date':'text'} maxLength={1000} value={value} onChange={e=>setAnswer(survey.id,key,e.target.value)}/>}</label>;
  }
  return <section className="page-enter space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-[#B81104]">{t('University community','مجتمع الجامعة')}</p><h1 className="mt-1 text-2xl font-extrabold">{t('Surveys & forms','الاستبيانات والنماذج')}</h1><p className="mt-2 max-w-2xl text-sm text-[#6E645D]">{t('View surveys available to your account, submit responses, and track completed forms.','اعرض الاستبيانات المتاحة لحسابك وأرسل إجاباتك وتابع النماذج المكتملة.')}</p></div><button onClick={load} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm font-semibold"><RefreshCw className="h-4 w-4"/>{t('Refresh','تحديث')}</button></header>
    {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
    {loading ? <p role="status" className="rounded-xl border bg-white p-6 text-sm">{t('Loading surveys…','جارٍ تحميل الاستبيانات…')}</p> : null}
    {!loading && !surveys.length ? <div className="rounded-2xl border border-dashed bg-white p-8 text-center"><ClipboardList className="mx-auto h-8 w-8 text-[#B81104]"/><h2 className="mt-3 font-bold">{t('No surveys available','لا توجد استبيانات متاحة')}</h2><p className="mt-1 text-sm text-[#6E645D]">{t('Published surveys for your account will appear here.','ستظهر هنا الاستبيانات المنشورة والمتاحة لحسابك.')}</p></div> : null}
    <div className="grid gap-4">{surveys.map(s => { const now=Date.now(), opens=new Date(s.opens_at).getTime(), closes=new Date(s.closes_at).getTime(), notOpen=now<opens, closed=now>closes, completed=done.has(s.id), qs=Array.isArray(s.questions)?s.questions:[]; return <article key={s.id} className="rounded-2xl border border-[#E8E3D9] bg-white p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-2"><span className="rounded-full bg-[#FFF4D4] px-3 py-1 text-[11px] font-bold text-[#80540D]">{s.is_anonymous?t('Anonymous','مجهول الهوية'):t('Identified response','إجابة مسجلة')}</span>{completed?<span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 className="h-4 w-4"/>{t('Submitted','تم الإرسال')}</span>:<span className="inline-flex items-center gap-1 text-xs text-[#6E645D]"><Clock3 className="h-4 w-4"/>{closed?t('Closed','مغلق'):notOpen?t('Not open yet','لم يبدأ بعد'):t('Open','مفتوح')}</span>}</div><h2 className="mt-3 text-lg font-extrabold">{s.title}</h2>{s.description?<p className="mt-1 whitespace-pre-wrap text-sm text-[#6E645D]">{s.description}</p>:null}<p className="mt-3 text-xs text-[#6E645D]">{t('Closes','موعد الإغلاق')}: {dateLabel(s.closes_at,lang)}</p>{completed?<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{t('Your response is recorded. Thank you.','تم تسجيل إجابتك. شكرًا لك.')}</p>:notOpen||closed?null:<div className="mt-5 space-y-3 border-t pt-4">{qs.map((q,i)=>questionInput(s,q,i))}<button onClick={()=>submit(s)} disabled={submitting===s.id||!qs.length} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#B81104] px-5 py-2 text-sm font-bold text-white disabled:opacity-50"><Send className="h-4 w-4"/>{submitting===s.id?t('Submitting…','جارٍ الإرسال…'):t('Submit response','إرسال الإجابة')}</button></div>}</article>; })}</div>
  </section>;
}


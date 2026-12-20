import React, { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, RefreshCw, Send, MessageCircle, Clock3 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

const CATEGORIES = [
  { value: 'request', label: 'General request' },
  { value: 'academic', label: 'Academic support' },
  { value: 'advising', label: 'Academic advising' },
  { value: 'admission', label: 'Admissions / registrar' },
  { value: 'it_support', label: 'IT support' },
  { value: 'problem', label: 'Report a problem' },
  { value: 'complaint', label: 'Complaint' },
];
const STATUS_LABELS = { open: 'Open', in_progress: 'In progress', waiting_on_requester: 'Waiting for you', escalated: 'Escalated', resolved: 'Resolved', closed: 'Closed' };
const dateLabel = value => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

export function SupportPage() {
  const { t, showToast } = useCohort();
  const [userId, setUserId] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [tickets, setTickets] = useState([]);
  const [selected, setSelected] = useState('');
  const [comments, setComments] = useState([]);
  const [category, setCategory] = useState('request');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) { setError(authError?.message || t('Please sign in again.', 'يرجى تسجيل الدخول مجددًا.')); setLoading(false); return; }
    setUserId(auth.user.id);
    const { data: profile, error: profileError } = await supabase.from('users').select('tenant_id').eq('id', auth.user.id).single();
    if (profileError || !profile?.tenant_id) { setError(profileError?.message || t('Your university account could not be found.', 'تعذر العثور على حسابك الجامعي.')); setLoading(false); return; }
    setTenantId(profile.tenant_id);
    const { data, error: ticketError } = await supabase.from('tickets').select('id,kind,category,subject,description,status,priority,created_at,updated_at,first_response_at,resolved_at').order('created_at', { ascending: false });
    if (ticketError) setError(ticketError.message); else { setTickets(data ?? []); if (selected && !(data ?? []).some(x => x.id === selected)) setSelected(''); }
    setLoading(false);
  }, [selected, t]);
  useEffect(() => { load(); }, [load]);

  const loadComments = useCallback(async () => {
    if (!selected) { setComments([]); return; }
    const { data, error: commentError } = await supabase.from('ticket_comments').select('id,author_id,body,created_at').eq('ticket_id', selected).eq('is_internal', false).order('created_at');
    if (commentError) setError(commentError.message); else setComments(data ?? []);
  }, [selected]);
  useEffect(() => { loadComments(); }, [loadComments]);

  async function createTicket(event) {
    event.preventDefault();
    if (subject.trim().length < 5 || description.trim().length < 10) { setError(t('Use a subject of at least 5 characters and details of at least 10.', 'اكتب عنوانًا من 5 أحرف على الأقل وتفاصيل من 10 أحرف على الأقل.')); return; }
    setSaving(true); setError('');
    const { data, error: insertError } = await supabase.from('tickets').insert({ tenant_id: tenantId, requester_id: userId, kind: category, category: CATEGORIES.find(x => x.value === category)?.label ?? category, subject: subject.trim(), description: description.trim(), status: 'open', priority: 'normal', escalation_level: 0 }).select('id').single();
    if (insertError) setError(insertError.message);
    else { setSubject(''); setDescription(''); setSelected(data.id); showToast(t('Your request has been submitted.', 'تم إرسال طلبك.')); await load(); }
    setSaving(false);
  }

  async function sendReply(event) {
    event.preventDefault();
    const body = reply.trim();
    if (!body || !selected) return;
    setSaving(true); setError('');
    const { error: insertError } = await supabase.from('ticket_comments').insert({ tenant_id: tenantId, ticket_id: selected, author_id: userId, body, is_internal: false, attachments: [] });
    if (insertError) setError(insertError.message);
    else { setReply(''); await loadComments(); showToast(t('Reply sent.', 'تم إرسال الرد.')); }
    setSaving(false);
  }

  const active = tickets.find(x => x.id === selected);
  return <section className="page-enter space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-[#B81104]">{t('Student services', 'خدمات الطلاب')}</p><h1 className="mt-1 text-2xl font-extrabold">{t('Support requests', 'طلبات الدعم')}</h1><p className="mt-2 max-w-2xl text-sm text-[#6E645D]">{t('Submit a request and follow its status and replies from the university support team.', 'أرسل طلبًا وتابع حالته وردود فريق دعم الجامعة.')}</p></div><button onClick={load} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm font-semibold"><RefreshCw className="h-4 w-4"/>{t('Refresh','تحديث')}</button></header>
    {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
    <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="space-y-5">
        <form onSubmit={createTicket} className="rounded-2xl border border-[#E8E3D9] bg-white p-5 shadow-sm space-y-3"><div className="flex items-center gap-2"><LifeBuoy className="h-5 w-5 text-[#B81104]"/><h2 className="font-bold">{t('Create a request','إنشاء طلب')}</h2></div>
          <label className="block text-sm font-semibold">{t('Request type','نوع الطلب')}<select value={category} onChange={e=>setCategory(e.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] bg-white p-3 font-normal">{CATEGORIES.map(x=><option key={x.value} value={x.value}>{t(x.label,x.label)}</option>)}</select></label>
          <label className="block text-sm font-semibold">{t('Subject','العنوان')}<input required minLength={5} maxLength={140} value={subject} onChange={e=>setSubject(e.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 font-normal"/></label>
          <label className="block text-sm font-semibold">{t('Details','التفاصيل')}<textarea required minLength={10} maxLength={4000} rows={4} value={description} onChange={e=>setDescription(e.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 font-normal"/></label>
          <button disabled={saving || !tenantId} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#B81104] px-5 py-2 text-sm font-bold text-white disabled:opacity-50"><Send className="h-4 w-4"/>{saving?t('Submitting…','جارٍ الإرسال…'):t('Submit request','إرسال الطلب')}</button>
        </form>
        <div className="rounded-2xl border border-[#E8E3D9] bg-white p-5 shadow-sm"><h2 className="mb-3 font-bold">{t('Your requests','طلباتك')} ({tickets.length})</h2>{loading?<p className="text-sm text-[#6E645D]">{t('Loading…','جارٍ التحميل…')}</p>:!tickets.length?<p className="rounded-xl bg-[#FCFBF6] p-4 text-sm text-[#6E645D]">{t('You have not submitted any requests yet.','لم ترسل أي طلبات بعد.')}</p>:<div className="space-y-2">{tickets.map(ticket=><button key={ticket.id} onClick={()=>setSelected(ticket.id)} className={'w-full rounded-xl border p-3 text-left transition '+(selected===ticket.id?'border-[#B81104] bg-[#FFF9E4]':'border-[#E8E3D9] bg-white hover:bg-[#FCFBF6]')}><div className="flex items-center justify-between gap-2"><span className="text-xs font-bold uppercase text-[#9A180E]">{STATUS_LABELS[ticket.status] ?? ticket.status}</span><span className="text-[11px] text-[#6E645D]">{dateLabel(ticket.created_at)}</span></div><p className="mt-1 text-sm font-bold">{ticket.subject}</p><p className="mt-1 line-clamp-2 text-xs text-[#6E645D]">{ticket.description}</p></button>)}</div>}</div>
      </div>
      <div className="min-h-[360px] rounded-2xl border border-[#E8E3D9] bg-white p-5 shadow-sm">{!active?<div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center text-[#6E645D]"><MessageCircle className="h-9 w-9 text-[#B81104]"/><h2 className="mt-3 font-bold text-[#302521]">{t('Request conversation','محادثة الطلب')}</h2><p className="mt-1 text-sm">{t('Select one of your requests to view replies and continue the conversation.','اختر أحد طلباتك لعرض الردود ومتابعة المحادثة.')}</p></div>:<><div className="border-b border-[#F0ECE5] pb-4"><div className="flex flex-wrap items-center justify-between gap-2"><span className="rounded-full bg-[#FFF4D4] px-3 py-1 text-xs font-bold">{STATUS_LABELS[active.status] ?? active.status}</span><span className="text-xs text-[#6E645D]"><Clock3 className="mr-1 inline h-3 w-3"/>{dateLabel(active.updated_at)}</span></div><h2 className="mt-3 text-lg font-extrabold">{active.subject}</h2><p className="mt-2 whitespace-pre-wrap text-sm text-[#6E645D]">{active.description}</p></div><div className="my-4 max-h-[420px] space-y-3 overflow-y-auto">{!comments.length?<p className="py-8 text-center text-sm text-[#6E645D]">{t('No replies yet.','لا توجد ردود بعد.')}</p>:comments.map(comment=><div key={comment.id} className={'max-w-[90%] rounded-xl p-3 '+(comment.author_id===userId?'ml-auto bg-[#FFF4D4]':'bg-[#F5F3EE]')}><p className="whitespace-pre-wrap text-sm">{comment.body}</p><p className="mt-2 text-right text-[10px] text-[#6E645D]">{dateLabel(comment.created_at)}</p></div>)}</div>{!['resolved','closed'].includes(active.status)?<form onSubmit={sendReply} className="flex gap-2 border-t border-[#F0ECE5] pt-4"><input value={reply} onChange={e=>setReply(e.target.value)} maxLength={4000} required placeholder={t('Write a reply…','اكتب ردًا…')} className="min-w-0 flex-1 rounded-xl border border-[#E8E3D9] p-3 text-sm"/><button disabled={saving} className="rounded-xl bg-[#B81104] px-4 text-white disabled:opacity-50" aria-label={t('Send reply','إرسال الرد')}><Send className="h-4 w-4"/></button></form>:<p className="border-t pt-4 text-sm text-[#6E645D]">{t('This request is closed for replies.','هذا الطلب مغلق أمام الردود.')}</p>}</>}</div>
    </div>
  </section>;
}

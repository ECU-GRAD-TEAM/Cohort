import React, { useCallback, useEffect, useState } from 'react';
import { useCohort } from '../../context/CohortContext';
import { supabase } from '../../lib/supabase';

const dateLabel = (value, lang) => value ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en', { dateStyle: 'medium' }).format(new Date(value)) : '—';

export function LostFoundPage() {
  const { t, lang, profile, showToast } = useCohort();
  const [items, setItems] = useState([]);
  const [kind, setKind] = useState('lost');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState('');
  const [occurredAt, setOccurredAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: failure } = await supabase.from('lost_and_found')
      .select('item_id,item_kind,title,description,category,building_name,location_text,occurred_at,status,created_at')
      .order('created_at', { ascending: false });
    if (failure) setError(failure.message);
    else setItems(data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function submit(event) {
    event.preventDefault();
    if (title.trim().length < 3 || description.trim().length < 8 || location.trim().length < 2) {
      setError(t('Add a clear title, description and location.', 'أدخل عنواناً ووصفاً وموقعاً واضحاً.'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      // Tenant identity is read from the signed-in user's own RLS-protected profile row.
      const { data: account, error: accountError } = await supabase.from('users')
        .select('tenant_id').eq('id', profile.id).single();
      if (accountError) throw accountError;
      const { error: insertError } = await supabase.from('lost_items').insert({
        tenant_id: account.tenant_id,
        kind,
        title: title.trim(),
        description: description.trim(),
        category: category.trim() || null,
        location_text: location.trim(),
        occurred_at: occurredAt ? new Date(occurredAt).toISOString() : null,
        reporter_id: profile.id,
      });
      if (insertError) throw insertError;
      setTitle(''); setDescription(''); setCategory(''); setLocation(''); setOccurredAt('');
      showToast(t('Your report has been submitted.', 'تم إرسال بلاغك.'));
      await load();
    } catch (failure) {
      setError(failure.message || t('Could not submit the report.', 'تعذر إرسال البلاغ.'));
    } finally {
      setSaving(false);
    }
  }

  return <section className="page-enter space-y-6">
    <header>
      <p className="text-xs font-bold uppercase tracking-widest text-[#B81104]">{t('Campus services', 'خدمات الحرم الجامعي')}</p>
      <h1 className="mt-1 text-2xl font-extrabold text-[#302521]">{t('Lost & found', 'المفقودات والمعثورات')}</h1>
      <p className="mt-2 text-sm text-[#6E645D]">{t('Browse campus reports and submit a lost or found item. Reports are visible to authenticated members of your university.', 'تصفح البلاغات وأرسل بلاغاً عن غرض مفقود أو تم العثور عليه. البلاغات متاحة لأعضاء جامعتك المسجلين.')}</p>
    </header>
    {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
    <form onSubmit={submit} className="rounded-2xl border border-[#E8E3D9] bg-white p-5 space-y-3">
      <h2 className="font-bold">{t('Submit a report', 'إرسال بلاغ')}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold">{t('Report type', 'نوع البلاغ')}
          <select value={kind} onChange={e => setKind(e.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm">
            <option value="lost">{t('I lost an item', 'فقدت غرضاً')}</option><option value="found">{t('I found an item', 'عثرت على غرض')}</option>
          </select>
        </label>
        <label className="text-xs font-semibold">{t('Title', 'العنوان')}<input required maxLength={120} value={title} onChange={e => setTitle(e.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm"/></label>
        <label className="text-xs font-semibold">{t('Category (optional)', 'الفئة (اختياري)')}<input maxLength={80} value={category} onChange={e => setCategory(e.target.value)} placeholder={t('e.g. Electronics', 'مثال: إلكترونيات')} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm"/></label>
        <label className="text-xs font-semibold">{t('Location', 'الموقع')}<input required maxLength={180} value={location} onChange={e => setLocation(e.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm"/></label>
        <label className="text-xs font-semibold">{t('Date (optional)', 'التاريخ (اختياري)')}<input type="datetime-local" value={occurredAt} onChange={e => setOccurredAt(e.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm"/></label>
      </div>
      <label className="block text-xs font-semibold">{t('Description', 'الوصف')}<textarea required rows={3} maxLength={1500} value={description} onChange={e => setDescription(e.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm"/></label>
      <button disabled={saving} className="min-h-11 rounded-xl bg-[#B81104] px-5 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? t('Submitting…', 'جارٍ الإرسال…') : t('Submit report', 'إرسال البلاغ')}</button>
    </form>
    <div className="flex items-center justify-between"><h2 className="font-bold">{t('Recent campus reports', 'أحدث بلاغات الحرم')}</h2><button onClick={load} disabled={loading} className="text-xs font-bold text-[#B81104]">{t('Refresh', 'تحديث')}</button></div>
    {loading ? <p role="status" className="text-sm text-[#6E645D]">{t('Loading reports…', 'جارٍ تحميل البلاغات…')}</p> : null}
    {!loading && !items.length ? <p className="rounded-xl border border-dashed border-[#D8CFC2] bg-white p-6 text-center text-sm text-[#6E645D]">{t('No reports have been posted yet.', 'لا توجد بلاغات منشورة بعد.')}</p> : null}
    <div className="grid gap-3 md:grid-cols-2">{items.map(item => <article key={item.item_id} className="rounded-xl border border-[#E8E3D9] bg-white p-4">
      <div className="flex justify-between gap-2"><span className="rounded-full bg-[#FFF4D4] px-2 py-1 text-xs font-bold">{item.item_kind === 'lost' ? t('Lost', 'مفقود') : t('Found', 'معثور عليه')}</span><span className="text-xs text-[#6E645D]">{item.status}</span></div>
      <h3 className="mt-2 font-bold">{item.title}</h3><p className="mt-1 text-sm text-[#6E645D]">{item.description}</p>
      <p className="mt-2 text-xs text-[#6E645D]">{[item.building_name, item.location_text, dateLabel(item.occurred_at, lang)].filter(Boolean).join(' · ')}</p>
      {item.category ? <p className="mt-1 text-xs text-[#6E645D]">{item.category}</p> : null}
    </article>)}</div>
  </section>;
}

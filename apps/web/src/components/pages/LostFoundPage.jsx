import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useCohort } from '../../context/CohortContext';

const dateLabel = (value, lang) => value
  ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en', { dateStyle: 'medium' }).format(new Date(value))
  : '—';

const STATUS_LABELS = {
  open: ['Open', 'مفتوح'], claimed: ['Claimed', 'تمت المطالبة'],
  returned: ['Returned', 'تم التسليم'], closed: ['Closed', 'مغلق'],
};

export function LostFoundPage() {
  const { t, lang, profile, api, showToast, navigate } = useCohort();
  const [items, setItems] = useState([]);
  const [kind, setKind] = useState('lost');
  const [filter, setFilter] = useState('all');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState('');
  const [occurredAt, setOccurredAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState('');
  const [claimsByItem, setClaimsByItem] = useState({});
  const [claimMessages, setClaimMessages] = useState({});
  const [claimsOpen, setClaimsOpen] = useState({});
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setItems(await api.lostFoundItems());
    } catch (failure) {
      setError(failure.message || t('Could not load campus reports.', 'تعذر تحميل بلاغات الحرم الجامعي.'));
    } finally {
      setLoading(false);
    }
  }, [api, t]);

  useEffect(() => { load(); }, [load]);

  const visibleItems = useMemo(() => filter === 'all' ? items : items.filter((item) => item.item_kind === filter), [filter, items]);

  async function submit(event) {
    event.preventDefault();
    if (title.trim().length < 3 || description.trim().length < 8 || location.trim().length < 2) {
      setError(t('Add a clear title, description and location.', 'أضف عنواناً ووصفاً وموقعاً واضحاً.'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.createLostFoundItem({
        kind, title: title.trim(), description: description.trim(),
        category: category.trim() || null, location: location.trim(),
        occurredAt: occurredAt ? new Date(occurredAt).toISOString() : null,
      });
      setTitle(''); setDescription(''); setCategory(''); setLocation(''); setOccurredAt('');
      showToast(t('Your report has been submitted.', 'تم إرسال بلاغك.'));
      await load();
    } catch (failure) {
      setError(failure.message || t('Could not submit the report.', 'تعذر إرسال البلاغ.'));
    } finally {
      setSaving(false);
    }
  }

  async function contactReporter(item) {
    setActionId(item.item_id);
    try {
      const channel = await api.startDirectChannel(item.reporter_id);
      navigate('messages', { chatThread: channel.id });
    } catch (failure) {
      showToast(failure.message || t('This reporter cannot be contacted.', 'لا يمكن التواصل مع صاحب البلاغ.'));
    } finally {
      setActionId('');
    }
  }

  async function loadClaims(item) {
    setActionId(item.item_id);
    try {
      const result = await api.lostFoundClaims(item.item_id);
      setClaimsByItem((previous) => ({ ...previous, [item.item_id]: result.claims || [] }));
      setClaimsOpen((previous) => ({ ...previous, [item.item_id]: true }));
    } catch (failure) {
      showToast(failure.message || t('Could not load item claims.', 'Could not load item claims.'));
    } finally {
      setActionId('');
    }
  }

  async function submitClaim(item) {
    const message = (claimMessages[item.item_id] || '').trim();
    if (message.length < 8) {
      showToast(t('Add at least 8 characters explaining your claim.', 'Add at least 8 characters explaining your claim.'));
      return;
    }
    setActionId(item.item_id);
    try {
      await api.createLostFoundClaim(item.item_id, message);
      setClaimMessages((previous) => ({ ...previous, [item.item_id]: '' }));
      showToast(t('Your claim request was sent to the reporter.', 'Your claim request was sent to the reporter.'));
      await loadClaims(item);
    } catch (failure) {
      showToast(failure.message || t('Could not submit this claim.', 'Could not submit this claim.'));
    } finally {
      setActionId('');
    }
  }

  async function updateClaim(item, claim, status) {
    setActionId(item.item_id);
    try {
      await api.updateLostFoundClaim(item.item_id, claim.id, status);
      showToast(t(status === 'approved' ? 'Claim approved and item marked claimed.' : status === 'rejected' ? 'Claim declined.' : 'Claim withdrawn.', status === 'approved' ? 'Claim approved and item marked claimed.' : status === 'rejected' ? 'Claim declined.' : 'Claim withdrawn.'));
      const result = await api.lostFoundClaims(item.item_id);
      setClaimsByItem((previous) => ({ ...previous, [item.item_id]: result.claims || [] }));
      await load();
    } catch (failure) {
      showToast(failure.message || t('Could not update this claim.', 'Could not update this claim.'));
    } finally {
      setActionId('');
    }
  }

  async function updateStatus(item, status) {
    setActionId(item.item_id);
    try {
      await api.updateLostFoundStatus(item.item_id, status);
      showToast(t('Report status updated.', 'تم تحديث حالة البلاغ.'));
      await load();
    } catch (failure) {
      showToast(failure.message || t('Could not update this report.', 'تعذر تحديث البلاغ.'));
    } finally {
      setActionId('');
    }
  }

  return <section className="page-enter space-y-6">
    <header>
      <p className="text-xs font-bold uppercase tracking-widest text-[#B81104]">{t('Campus services', 'خدمات الحرم الجامعي')}</p>
      <h1 className="mt-1 text-2xl font-extrabold text-[#302521]">{t('Lost & found', 'المفقودات والمعثورات')}</h1>
      <p className="mt-2 text-sm text-[#6E645D]">{t('Report a lost or found item, browse campus reports, and contact the reporter securely through Cohort messages.', 'أبلغ عن غرض مفقود أو تم العثور عليه، وتصفح البلاغات وتواصل مع صاحب البلاغ بأمان عبر رسائل Cohort.')}</p>
    </header>
    {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-[#E8E3D9] bg-white p-5">
      <h2 className="font-bold">{t('Submit a report', 'إرسال بلاغ')}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold">{t('Report type', 'نوع البلاغ')}
          <select value={kind} onChange={(event) => setKind(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm">
            <option value="lost">{t('I lost an item', 'فقدت غرضاً')}</option><option value="found">{t('I found an item', 'عثرت على غرض')}</option>
          </select>
        </label>
        <label className="text-xs font-semibold">{t('Title', 'العنوان')}<input required minLength={3} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm" /></label>
        <label className="text-xs font-semibold">{t('Category (optional)', 'الفئة (اختياري)')}<input maxLength={80} value={category} onChange={(event) => setCategory(event.target.value)} placeholder={t('e.g. Electronics', 'مثال: إلكترونيات')} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm" /></label>
        <label className="text-xs font-semibold">{t('Location', 'الموقع')}<input required minLength={2} maxLength={180} value={location} onChange={(event) => setLocation(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm" /></label>
        <label className="text-xs font-semibold">{t('Date (optional)', 'التاريخ (اختياري)')}<input type="datetime-local" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm" /></label>
      </div>
      <label className="block text-xs font-semibold">{t('Description', 'الوصف')}<textarea required minLength={8} rows={3} maxLength={1500} value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E8E3D9] p-3 text-sm" /></label>
      <button type="submit" disabled={saving} className="min-h-11 rounded-xl bg-[#B81104] px-5 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? t('Submitting…', 'جارٍ الإرسال…') : t('Submit report', 'إرسال البلاغ')}</button>
    </form>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-bold">{t('Campus reports', 'بلاغات الحرم الجامعي')}</h2>
      <div className="flex gap-2">
        <select aria-label={t('Filter reports', 'تصفية البلاغات')} value={filter} onChange={(event) => setFilter(event.target.value)} className="rounded-lg border border-[#E8E3D9] bg-white px-3 py-2 text-xs">
          <option value="all">{t('All reports', 'كل البلاغات')}</option><option value="lost">{t('Lost', 'مفقود')}</option><option value="found">{t('Found', 'معثور عليه')}</option>
        </select>
        <button type="button" onClick={load} disabled={loading} className="text-xs font-bold text-[#B81104]">{t('Refresh', 'تحديث')}</button>
      </div>
    </div>
    {loading ? <p role="status" className="text-sm text-[#6E645D]">{t('Loading reports…', 'جارٍ تحميل البلاغات…')}</p> : null}
    {!loading && !visibleItems.length ? <p className="rounded-xl border border-dashed border-[#D8CFC2] bg-white p-6 text-center text-sm text-[#6E645D]">{t('No reports match this filter.', 'لا توجد بلاغات مطابقة لهذا الاختيار.')}</p> : null}
    <div className="grid gap-3 md:grid-cols-2">{visibleItems.map((item) => {
      const ownItem = item.reporter_id === profile.id;
      const statusLabel = STATUS_LABELS[item.status] || STATUS_LABELS.open;
      return <article key={item.item_id} className="rounded-xl border border-[#E8E3D9] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="rounded-full bg-[#FFF4D4] px-2 py-1 text-xs font-bold">{item.item_kind === 'lost' ? t('Lost', 'مفقود') : t('Found', 'معثور عليه')}</span><span className="text-xs text-[#6E645D]">{t(statusLabel[0], statusLabel[1])}</span></div>
        <h3 className="mt-2 font-bold">{item.title}</h3><p className="mt-1 whitespace-pre-wrap text-sm text-[#6E645D]">{item.description}</p>
        <p className="mt-2 text-xs text-[#6E645D]">{[item.building_name, item.location_text, dateLabel(item.occurred_at, lang)].filter(Boolean).join(' · ')}</p>
        {item.category ? <p className="mt-1 text-xs text-[#6E645D]">{item.category}</p> : null}
        {item.item_kind === 'found' && !ownItem ? (() => {
          const ownClaim = (claimsByItem[item.item_id] || []).find((claim) => claim.claimant_id === profile.id);
          return ownClaim ? <div className="mt-3 rounded-lg border border-[#E8E3D9] bg-[#FAF8F4] p-3 text-xs">
            <p className="font-semibold">{t('Your claim', 'Your claim')}: {t(ownClaim.status, ownClaim.status)}</p>
            {ownClaim.status === 'pending' ? <button type="button" disabled={actionId === item.item_id} onClick={() => updateClaim(item, ownClaim, 'withdrawn')} className="mt-2 rounded-lg border border-[#D8CFC2] px-3 py-2 font-semibold">{t('Withdraw claim', 'Withdraw claim')}</button> : null}
          </div> : item.status !== 'open' ? <p className="mt-3 rounded-lg border border-[#E8E3D9] bg-[#FAF8F4] p-3 text-xs text-[#6E645D]">{t('This item is no longer available to claim.', 'This item is no longer available to claim.')}</p> : claimsByItem[item.item_id] === undefined ? <button type="button" disabled={actionId === item.item_id} onClick={() => loadClaims(item)} className="mt-3 rounded-lg border border-[#D8CFC2] px-3 py-2 text-xs font-semibold disabled:opacity-50">{t('Check claim status', 'Check claim status')}</button> : <div className="mt-3 space-y-2 rounded-lg border border-[#E8E3D9] bg-[#FAF8F4] p-3">
            <label className="block text-xs font-semibold">{t('Why is this item yours?', 'Why is this item yours?')}<textarea minLength={8} maxLength={1000} rows={2} value={claimMessages[item.item_id] || ''} onChange={(event) => setClaimMessages((previous) => ({ ...previous, [item.item_id]: event.target.value }))} className="mt-1 w-full rounded-lg border border-[#E8E3D9] bg-white p-2 text-sm" placeholder={t('Describe identifying details to help verify ownership.', 'Describe identifying details to help verify ownership.')} /></label>
            <button type="button" disabled={actionId === item.item_id} onClick={() => submitClaim(item)} className="rounded-lg bg-[#B81104] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{t('Request to claim', 'Request to claim')}</button>
          </div>;
        })() : null}
        {item.item_kind === 'found' && ownItem ? <div className="mt-3">
          <button type="button" disabled={actionId === item.item_id} onClick={() => claimsOpen[item.item_id] ? setClaimsOpen((previous) => ({ ...previous, [item.item_id]: false })) : loadClaims(item)} className="rounded-lg border border-[#D8CFC2] px-3 py-2 text-xs font-semibold">{claimsOpen[item.item_id] ? t('Hide claims', 'Hide claims') : t('Review claims', 'Review claims')}</button>
          {claimsOpen[item.item_id] ? <div className="mt-2 space-y-2">{(claimsByItem[item.item_id] || []).length ? claimsByItem[item.item_id].map((claim) => <div key={claim.id} className="rounded-lg border border-[#E8E3D9] bg-[#FAF8F4] p-3 text-xs">
            <div className="flex flex-wrap justify-between gap-2"><strong>{claim.claimant_name || t('University member', 'University member')}</strong><span>{t(claim.status, claim.status)}</span></div>
            <p className="mt-2 whitespace-pre-wrap text-[#6E645D]">{claim.message}</p>
            {claim.status === 'pending' && item.status === 'open' ? <div className="mt-2 flex gap-2"><button type="button" disabled={actionId === item.item_id} onClick={() => updateClaim(item, claim, 'approved')} className="rounded-lg bg-[#236B48] px-3 py-2 font-bold text-white disabled:opacity-50">{t('Approve claim', 'Approve claim')}</button><button type="button" disabled={actionId === item.item_id} onClick={() => updateClaim(item, claim, 'rejected')} className="rounded-lg border border-[#D8CFC2] px-3 py-2 font-semibold">{t('Decline', 'Decline')}</button></div> : null}
          </div>) : <p className="text-xs text-[#6E645D]">{t('No claim requests yet.', 'No claim requests yet.')}</p>}</div> : null}
        </div> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          {!ownItem ? <button type="button" disabled={actionId === item.item_id} onClick={() => contactReporter(item)} className="rounded-lg bg-[#B81104] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{t('Contact reporter', 'تواصل مع صاحب البلاغ')}</button> : <>
            <span className="self-center text-xs text-[#6E645D]">{t('Your report', 'بلاغك')}</span>
            <select aria-label={t('Update report status', 'تحديث حالة البلاغ')} disabled={actionId === item.item_id} value={item.status} onChange={(event) => updateStatus(item, event.target.value)} className="rounded-lg border border-[#E8E3D9] px-2 py-2 text-xs">
              {Object.entries(STATUS_LABELS).map(([value, labels]) => <option key={value} value={value}>{t(labels[0], labels[1])}</option>)}
            </select>
          </>}
        </div>
      </article>;
    })}</div>
  </section>;
}

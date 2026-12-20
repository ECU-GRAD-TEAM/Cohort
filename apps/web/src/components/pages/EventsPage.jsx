import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, MapPin, Users, RefreshCw, CheckCircle2, Clock3 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

const dateTime = (value, lang) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

export function EventsPage() {
  const { lang, t } = useCohort();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [registering, setRegistering] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: failure } = await supabase.from('student_events')
      .select('event_id,event_kind,title,description,starts_at,ends_at,location_text,building_name,room_name,capacity,waitlist_enabled,registration_opens_at,registration_closes_at,has_registration_record,registration_status,registered_at')
      .order('starts_at', { ascending: true });
    if (failure) setError(failure.message);
    else setEvents(data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function register(eventId) {
    setRegistering(eventId);
    setError('');
    const { error: failure } = await supabase.rpc('register_for_event', { p_event: eventId });
    if (failure) setError(failure.message);
    else await load();
    setRegistering('');
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#B81104]">{t('University life', 'الحياة الجامعية')}</p>
          <h1 className="mt-1 text-2xl font-extrabold text-[#302521]">{t('Events & activities', 'الفعاليات والأنشطة')}</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#6E645D]">{t('Discover published university events and register using your signed-in account.', 'اكتشف فعاليات الجامعة المنشورة وسجّل باستخدام حسابك الجامعي.')}</p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#E8E3D9] bg-white px-3 py-2 text-sm font-semibold text-[#302521] hover:border-[#B81104]/40 disabled:opacity-50">
          <RefreshCw className="h-4 w-4" />{t('Refresh', 'تحديث')}
        </button>
      </div>
      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
      {loading ? <p role="status" className="rounded-2xl border border-[#E8E3D9] bg-white p-6 text-sm text-[#6E645D]">{t('Loading university events…', 'جارٍ تحميل فعاليات الجامعة…')}</p> : null}
      {!loading && events.length === 0 ? <div className="rounded-2xl border border-dashed border-[#D8CFC2] bg-white p-8 text-center"><CalendarDays className="mx-auto h-8 w-8 text-[#B81104]" /><h2 className="mt-3 font-bold">{t('No published events yet', 'لا توجد فعاليات منشورة حتى الآن')}</h2><p className="mt-1 text-sm text-[#6E645D]">{t('Check again later for university activities and registration opportunities.', 'تحقق لاحقاً للاطلاع على أنشطة الجامعة وفرص التسجيل.')}</p></div> : null}
      <div className="grid gap-4 md:grid-cols-2">
        {events.map((event) => {
          const registered = event.has_registration_record && ['registered', 'attended', 'waitlisted'].includes(event.registration_status);
          const closed = event.registration_closes_at && new Date(event.registration_closes_at) < new Date();
          const notOpen = event.registration_opens_at && new Date(event.registration_opens_at) > new Date();
          return (
            <article key={event.event_id} className="rounded-2xl border border-[#E8E3D9] bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <span className="rounded-full bg-[#FFF4D4] px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-[#80540D]">{String(event.event_kind).replaceAll('_', ' ')}</span>
                {registered ? <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 className="h-4 w-4" />{event.registration_status === 'waitlisted' ? t('Waitlisted', 'قائمة الانتظار') : t('Registered', 'مسجل')}</span> : null}
              </div>
              <h2 className="mt-3 text-lg font-extrabold text-[#302521]">{event.title}</h2>
              {event.description ? <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#6E645D]">{event.description}</p> : null}
              <div className="mt-4 space-y-2 text-xs text-[#6E645D]">
                <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 shrink-0 text-[#B81104]" />{dateTime(event.starts_at, lang)} – {dateTime(event.ends_at, lang)}</p>
                {(event.location_text || event.building_name || event.room_name) ? <p className="flex items-center gap-2"><MapPin className="h-4 w-4 shrink-0 text-[#B81104]" />{[event.location_text, event.building_name, event.room_name].filter(Boolean).join(' · ')}</p> : null}
                {event.capacity ? <p className="flex items-center gap-2"><Users className="h-4 w-4 shrink-0 text-[#B81104]" />{t('Capacity', 'السعة')}: {event.capacity}</p> : null}
                {event.registration_closes_at ? <p className="flex items-center gap-2"><Clock3 className="h-4 w-4 shrink-0 text-[#B81104]" />{t('Registration closes', 'ينتهي التسجيل')}: {dateTime(event.registration_closes_at, lang)}</p> : null}
              </div>
              <div className="mt-5 border-t border-[#F0ECE5] pt-4">
                {registered ? <p className="text-xs font-semibold text-emerald-700">{t('Your registration is recorded.', 'تم تسجيل مشاركتك.')}</p> : <button type="button" onClick={() => register(event.event_id)} disabled={Boolean(registering) || Boolean(closed) || Boolean(notOpen)} className="min-h-10 w-full rounded-xl bg-[#B81104] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#940E03] disabled:cursor-not-allowed disabled:bg-[#A39A92]">{registering === event.event_id ? t('Registering…', 'جارٍ التسجيل…') : closed ? t('Registration closed', 'انتهى التسجيل') : notOpen ? t('Registration not open yet', 'لم يبدأ التسجيل بعد') : t('Register for event', 'التسجيل في الفعالية')}</button>}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

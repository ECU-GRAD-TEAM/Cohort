import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Camera, Clock3, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

const localInput = (date) => {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};
const dateValue = (value) => new Date(value).toISOString();

export function StaffAttendancePage() {
  const { lang, t } = useCohort();
  const [sections, setSections] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [records, setRecords] = useState([]);
  const [studentNames, setStudentNames] = useState({});
  const [selected, setSelected] = useState('');
  const [token, setToken] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [startsAt, setStartsAt] = useState(() => localInput(new Date(Date.now() + 5 * 60000)));
  const [endsAt, setEndsAt] = useState(() => localInput(new Date(Date.now() + 65 * 60000)));
  const [openAt, setOpenAt] = useState(() => localInput(new Date()));
  const [closeAt, setCloseAt] = useState(() => localInput(new Date(Date.now() + 65 * 60000)));
  const [lateAfter, setLateAfter] = useState('10');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const [roster, sessionRows] = await Promise.all([
      supabase.from('staff_student_roster').select('section_id,section_code,course_code,course_title').order('course_code'),
      supabase.from('attendance_sessions').select('id,section_id,starts_at,ends_at,checkin_opens_at,checkin_closes_at,qr_rotation_seconds,sections!inner(code,course_offerings!inner(courses!inner(code,title)))').order('starts_at', { ascending: false }).limit(100),
    ]);
    const failure = roster.error || sessionRows.error;
    if (failure) setError(failure.message);
    else {
      const uniqueSections = [...new Map((roster.data || []).map((row) => [row.section_id, row])).values()];
      setSections(uniqueSections); setSessions(sessionRows.data || []);
      setStudentNames(Object.fromEntries((roster.data || []).map((row) => [row.student_id, row.student_name]).filter(([id, name]) => id && name)));
      setSectionId((current) => current || uniqueSections[0]?.section_id || '');
      setSelected((current) => current || sessionRows.data?.[0]?.id || '');
    }
    setLoading(false);
  }, []);

  const loadToken = useCallback(async (sessionId) => {
    if (!sessionId) { setToken(''); setValidUntil(''); setRecords([]); return; }
    const [{ data, error: tokenError }, { data: recordData, error: recordError }] = await Promise.all([
      supabase.rpc('attendance_qr_token', { p_session: sessionId }).maybeSingle(),
      supabase.from('staff_attendance').select('attendance_record_id,student_id,attendance_status,confirmation,method,checked_in_at,confirmed_at,section_code').eq('attendance_session_id', sessionId).order('checked_in_at', { ascending: false }),
    ]);
    if (tokenError) setError(tokenError.message);
    else { setToken(data?.token || ''); setValidUntil(data?.valid_until || ''); }
    if (recordError) setError(recordError.message); else setRecords(recordData || []);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadToken(selected); }, [selected, loadToken]);
  useEffect(() => {
    if (!selected) return undefined;
    const timer = window.setInterval(() => loadToken(selected), 2500);
    return () => window.clearInterval(timer);
  }, [selected, loadToken]);

  const selectedSession = useMemo(() => sessions.find((item) => item.id === selected), [sessions, selected]);
  const courseLabel = (row) => {
    const course = row?.sections?.course_offerings?.courses;
    return `${course?.code || row?.sections?.code || ''}${course?.title ? ` — ${course.title}` : ''}`;
  };

  async function createSession(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    if (!sectionId || new Date(endsAt) <= new Date(startsAt) || new Date(closeAt) <= new Date(openAt)) {
      setError(t('Choose a section and valid session/check-in times.', 'يرجى اختيار الشعبة وتحديد أوقات صحيحة للمحاضرة وتسجيل الحضور.')); setBusy(false); return;
    }
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) { setError(authError?.message || t('Please sign in again.', '???? ????? ?????? ??? ????.')); setBusy(false); return; }
    const { data: userRow, error: userError } = await supabase.from('users').select('tenant_id').eq('id', authData.user.id).single();
    if (userError || !userRow?.tenant_id) { setError(userError?.message || t('Your university account could not be verified.', '???? ?????? ?? ????? ???????.')); setBusy(false); return; }
    const { data, error: createError } = await supabase.from('attendance_sessions').insert({
      tenant_id: userRow.tenant_id, section_id: sectionId, starts_at: dateValue(startsAt), ends_at: dateValue(endsAt),
      checkin_opens_at: dateValue(openAt), checkin_closes_at: dateValue(closeAt),
      late_after_minutes: Number(lateAfter), allow_name_entry: true, qr_rotation_seconds: 30,
    }).select('id').single();
    if (createError) setError(createError.message);
    else { setSelected(data.id); setNotice(t('Attendance session created. The rotating QR code is ready.', 'تم إنشاء جلسة الحضور ورمز QR المتجدد جاهز.')); await load(); }
    setBusy(false);
  }

  async function confirmRecord(record) {
    setBusy(true); setError('');
    const { error: updateError } = await supabase.from('attendance_records').update({
      confirmation: 'confirmed', status: record.attendance_status === 'late' ? 'late' : 'present',
      confirmed_by: (await supabase.auth.getUser()).data.user?.id, confirmed_at: new Date().toISOString(),
    }).eq('id', record.attendance_record_id);
    if (updateError) setError(updateError.message); else { setNotice(t('Attendance entry confirmed.', 'تم تأكيد سجل الحضور.')); await loadToken(selected); }
    setBusy(false);
  }

  const fmt = (value) => value ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';

  return <section className="space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-[#B81104]">{t('Teaching workspace', 'مساحة عمل التدريس')}</p><h1 className="mt-1 text-2xl font-extrabold">{t('Attendance session manager', 'إدارة جلسات الحضور')}</h1><p className="mt-2 text-sm text-[#6E645D]">{t('Create a class session, display its rotating QR code, and confirm fallback attendance entries.', 'أنشئ جلسة للمحاضرة واعرض رمز QR المتجدد وأكد سجلات الحضور البديلة.')}</p></div><button onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm font-semibold"><RefreshCw className="h-4 w-4" />{t('Refresh', 'تحديث')}</button></header>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <form onSubmit={createSession} className="space-y-4 rounded-2xl border border-[#E8E3D9] bg-white p-5 shadow-sm">
      <h2 className="flex items-center gap-2 font-extrabold"><Plus className="h-5 w-5 text-[#B81104]" />{t('Create attendance session', 'إنشاء جلسة حضور')}</h2>
      <label className="block space-y-1 text-sm font-semibold">{t('Teaching section', 'الشعبة الدراسية')}<select required value={sectionId} onChange={(e) => setSectionId(e.target.value)} className="w-full rounded-xl border px-3 py-2.5">{sections.map((item) => <option key={item.section_id} value={item.section_id}>{item.course_code} — {item.course_title} ({item.section_code})</option>)}</select></label>
      <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-sm font-semibold">{t('Class starts', 'بداية المحاضرة')}<input required type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="w-full rounded-xl border px-3 py-2" /></label><label className="space-y-1 text-sm font-semibold">{t('Class ends', 'نهاية المحاضرة')}<input required type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="w-full rounded-xl border px-3 py-2" /></label><label className="space-y-1 text-sm font-semibold">{t('Check-in opens', 'فتح تسجيل الحضور')}<input required type="datetime-local" value={openAt} onChange={(e) => setOpenAt(e.target.value)} className="w-full rounded-xl border px-3 py-2" /></label><label className="space-y-1 text-sm font-semibold">{t('Check-in closes', 'إغلاق تسجيل الحضور')}<input required type="datetime-local" value={closeAt} onChange={(e) => setCloseAt(e.target.value)} className="w-full rounded-xl border px-3 py-2" /></label></div>
      <label className="block max-w-xs space-y-1 text-sm font-semibold">{t('Late after (minutes)', 'يُحتسب التأخير بعد (دقيقة)')}<input type="number" min="0" max="240" value={lateAfter} onChange={(e) => setLateAfter(e.target.value)} className="w-full rounded-xl border px-3 py-2" /></label>
      <button disabled={busy || !sections.length} className="rounded-xl bg-[#B81104] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? t('Saving…', 'جارٍ الحفظ…') : t('Create session', 'إنشاء الجلسة')}</button>
      {!sections.length && !loading && <p className="text-sm text-[#8A7D73]">{t('No teaching sections are assigned to your account.', 'لا توجد شعب دراسية مسندة إلى حسابك.')}</p>}
    </form>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="rounded-2xl border border-[#E8E3D9] bg-white p-5"><h2 className="font-extrabold">{t('Session QR display', 'عرض رمز QR للجلسة')}</h2><label className="mt-3 block space-y-1 text-sm font-semibold">{t('Select session', 'اختر الجلسة')}<select value={selected} onChange={(e) => setSelected(e.target.value)} className="w-full rounded-xl border px-3 py-2.5">{sessions.map((item) => <option key={item.id} value={item.id}>{courseLabel(item)} — {fmt(item.starts_at)}</option>)}</select></label>
        {selectedSession && <div className="mt-4 flex flex-col items-center gap-3 rounded-xl bg-[#FAF7F0] p-5 text-center"><div className="rounded-xl bg-white p-3">{token ? <QRCodeSVG value={token} size={220} level="H" includeMargin /> : <div className="flex h-[220px] w-[220px] items-center justify-center text-sm text-[#6E645D]">{t('Loading QR token…', 'جارٍ تحميل رمز QR…')}</div>}</div><p className="font-mono text-2xl font-black tracking-[0.2em]">{token || '--------'}</p><p className="flex items-center gap-1 text-xs text-[#6E645D]"><Clock3 className="h-3.5 w-3.5" />{t('Code refreshes every 30 seconds. Current code valid until', 'يتجدد الرمز كل 30 ثانية. الرمز الحالي صالح حتى')}: {fmt(validUntil)}</p><p className="text-xs text-[#8A7D73]">{t('Keep this screen visible in the classroom. Students scan the QR from Attendance in their portal.', 'اعرض هذه الشاشة داخل القاعة ليتمكن الطلاب من مسح الرمز من صفحة الحضور.')}</p></div>}
        {!selectedSession && <p className="mt-4 rounded-xl bg-[#FAF7F0] p-4 text-sm">{t('Create or select a session to display its QR code.', 'أنشئ جلسة أو اخترها لعرض رمز QR.')}</p>}
      </div>
      <aside className="rounded-2xl border border-[#E8E3D9] bg-white p-5"><div className="flex items-center gap-2 font-extrabold"><ShieldCheck className="h-5 w-5 text-[#B81104]" />{t('Session controls', 'ضوابط الجلسة')}</div>{selectedSession ? <dl className="mt-4 space-y-3 text-sm"><div><dt className="text-[#8A7D73]">{t('Class', 'المحاضرة')}</dt><dd className="font-semibold">{courseLabel(selectedSession)}</dd></div><div><dt className="text-[#8A7D73]">{t('Check-in window', 'فترة تسجيل الحضور')}</dt><dd className="font-semibold">{fmt(selectedSession.checkin_opens_at)} – {fmt(selectedSession.checkin_closes_at)}</dd></div><div><dt className="text-[#8A7D73]">{t('QR rotation', 'تجديد الرمز')}</dt><dd className="font-semibold">{selectedSession.qr_rotation_seconds}s</dd></div></dl> : <p className="mt-3 text-sm text-[#6E645D]">{t('No session selected.', 'لم يتم اختيار جلسة.')}</p>}</aside>
    </div>
    <div className="space-y-3"><h2 className="text-lg font-extrabold">{t('Attendance submissions', 'سجلات تسجيل الحضور')}</h2>{records.length === 0 ? <p className="rounded-xl border border-dashed bg-white p-5 text-sm text-[#6E645D]">{t('No check-ins have been submitted for this session yet.', 'لم يتم تسجيل حضور لهذه الجلسة بعد.')}</p> : <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full text-left text-sm"><thead className="bg-[#FAF7F0]"><tr><th className="p-3">{t('Student', 'الطالب')}</th><th className="p-3">{t('Method', 'الطريقة')}</th><th className="p-3">{t('Status', 'الحالة')}</th><th className="p-3">{t('Time', 'الوقت')}</th><th className="p-3">{t('Action', 'الإجراء')}</th></tr></thead><tbody>{records.map((record) => <tr key={record.attendance_record_id} className="border-t"><td className="p-3 font-mono text-xs">{studentNames[record.student_id] || record.student_id}</td><td className="p-3">{record.method?.replaceAll('_', ' ')}</td><td className="p-3 capitalize">{record.confirmation === 'pending' ? t('Pending', 'قيد المراجعة') : record.attendance_status}</td><td className="p-3">{fmt(record.checked_in_at)}</td><td className="p-3">{record.confirmation === 'pending' ? <button disabled={busy} onClick={() => confirmRecord(record)} className="rounded-lg bg-[#302521] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">{t('Confirm', 'تأكيد')}</button> : '—'}</td></tr>)}</tbody></table></div>}</div>
  </section>;
}

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, CheckCircle2, Clock3, RefreshCw, ScanLine } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useCohort } from '../../context/CohortContext';

const formatDate = (value, lang) => value ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';

export function AttendancePage() {
  const { lang, t } = useCohort();
  const [sessions, setSessions] = useState([]);
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState([]);
  const [token, setToken] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const frameRef = useRef(null);

  const stopScanner = useCallback(() => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setScanning(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [sessionResult, recordResult, summaryResult] = await Promise.all([
      supabase.from('attendance_sessions').select('id,starts_at,ends_at,checkin_opens_at,checkin_closes_at,sections!inner(code,course_offerings!inner(courses!inner(code,title)))').order('starts_at', { ascending: false }).limit(100),
      supabase.from('attendance_records').select('session_id,status,method,confirmation,checked_in_at,attendance_sessions!inner(starts_at,ends_at,sections!inner(code,course_offerings!inner(courses!inner(code,title))))').order('checked_in_at', { ascending: false }).limit(100),
      supabase.from('student_attendance_summary').select('course_code,course_title,term_name,total_sessions,attended_sessions,absent_sessions,late_sessions,excused_sessions,attendance_percentage,absence_percentage,last_attendance_date').order('term_name', { ascending: false }),
    ]);
    const failure = sessionResult.error || recordResult.error || summaryResult.error;
    if (failure) setError(failure.message);
    else { setSessions(sessionResult.data || []); setRecords(recordResult.data || []); setSummary(summaryResult.data || []); }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (scanning && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [scanning]);
  useEffect(() => {
    if (scanning && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [scanning]);

  useEffect(() => () => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const activeSessions = sessions.filter((session) => new Date(session.checkin_opens_at).getTime() <= Date.now() && new Date(session.checkin_closes_at).getTime() >= Date.now());
  const selectedSession = sessions.find((session) => session.id === selectedSessionId) || activeSessions[0] || null;

  async function checkIn(value) {
    const clean = value.trim();
    if (!clean || submitting || !selectedSession) return;
    setSubmitting(true); setError(''); setNotice('');
    const { error: failure } = await supabase.rpc('check_in', { p_session: selectedSession.id, p_token: clean });
    if (failure) setError(failure.message);
    else { setNotice(t('Check-in recorded successfully.', 'تم تسجيل الحضور بنجاح.')); setToken(''); stopScanner(); await load(); }
    setSubmitting(false);
  }

  async function startScanner() {
    setError('');
    if (!('BarcodeDetector' in window)) {
      setError(t('QR camera scanning is not supported by this browser. Enter the rotating code manually.', 'مسح رمز QR بالكاميرا غير مدعوم في هذا المتصفح. أدخل الرمز المتغير يدويًا.'));
      return;
    }
    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream; setScanning(true);
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      const scanFrame = async () => {
        if (!videoRef.current || !streamRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes[0]?.rawValue) { setToken(codes[0].rawValue); stopScanner(); return; }
        } catch { /* Wait for the next camera frame. */ }
        frameRef.current = requestAnimationFrame(scanFrame);
      };
      frameRef.current = requestAnimationFrame(scanFrame);
    } catch (cameraError) { stopScanner(); setError(cameraError.message || t('Camera permission is unavailable.', 'إذن الكاميرا غير متاح.')); }
  }

  const getCourse = (session) => {
    const section = session?.sections;
    const course = section?.course_offerings?.courses;
    return (course?.code || section?.code || t('Class session', 'جلسة دراسية')) + (course?.title ? ' — ' + course.title : '');
  };
  const statusLabel = (record) => (record.confirmation === 'pending' ? 'Pending confirmation' : record.status).replaceAll('_', ' ');

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#B81104]">{t('Student services', 'خدمات الطلاب')}</p><h1 className="mt-1 text-2xl font-extrabold text-[#302521]">{t('Attendance & QR check-in', 'الحضور وتسجيل الدخول برمز QR')}</h1><p className="mt-2 max-w-2xl text-sm text-[#6E645D]">{t('Review your confirmed attendance and check in to an active class using its rotating QR code.', 'راجع سجل حضورك المؤكد وسجل حضورك في المحاضرات النشطة باستخدام رمز QR المتغير.')}</p></div>
        <button type="button" onClick={load} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#E8E3D9] bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50"><RefreshCw className="h-4 w-4" />{t('Refresh', 'تحديث')}</button>
      </header>
      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p> : null}
      <div className="rounded-2xl border border-[#E8E3D9] bg-white p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2"><ScanLine className="h-5 w-5 text-[#B81104]" /><h2 className="font-extrabold">{t('Check in to a class', 'تسجيل الحضور للمحاضرة')}</h2></div>
        {activeSessions.length === 0 ? <p className="rounded-xl bg-[#FAF7F0] p-4 text-sm text-[#6E645D]">{t('There are no active check-in windows for your enrolled classes right now.', 'لا توجد نوافذ تسجيل حضور نشطة لمحاضراتك المسجل بها حاليًا.')}</p> : <>
          <label className="block space-y-1 text-sm font-semibold text-[#51463F]">{t('Active class', 'المحاضرة النشطة')}<select value={selectedSession?.id || ''} onChange={(event) => setSelectedSessionId(event.target.value)} className="w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2.5">{activeSessions.map((session) => <option key={session.id} value={session.id}>{getCourse(session)} · {formatDate(session.starts_at, lang)}</option>)}</select></label>
          <p className="text-xs text-[#6E645D]">{t('Check-in closes', 'ينتهي التسجيل')}: {formatDate(selectedSession?.checkin_closes_at, lang)}</p>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={startScanner} disabled={scanning || submitting} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#302521] px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Camera className="h-4 w-4" />{t('Scan QR code', 'امسح رمز QR')}</button>{scanning ? <button type="button" onClick={stopScanner} className="inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold"><CameraOff className="h-4 w-4" />{t('Stop camera', 'إيقاف الكاميرا')}</button> : null}</div>
          {scanning ? <video ref={videoRef} playsInline muted className="max-h-72 w-full rounded-xl bg-black object-contain" aria-label={t('QR scanner camera', 'كاميرا مسح رمز QR')} /> : null}
          <form onSubmit={(event) => { event.preventDefault(); checkIn(token); }} className="flex flex-col gap-2 sm:flex-row"><input value={token} onChange={(event) => setToken(event.target.value)} autoComplete="off" placeholder={t('Or paste the current QR code token', 'أو الصق رمز QR الحالي')} className="min-w-0 flex-1 rounded-xl border border-[#E5DCCF] px-3 py-2.5 text-sm" /><button type="submit" disabled={!token.trim() || submitting || !selectedSession} className="min-h-10 rounded-xl bg-[#B81104] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{submitting ? t('Checking in…', 'جارٍ تسجيل الحضور…') : t('Confirm check-in', 'تأكيد الحضور')}</button></form>
          <p className="text-xs text-[#8A7D73]">{t('The code is validated by the university attendance service. Your enrolled section and the active check-in window are verified on the server.', 'يتم التحقق من الرمز عبر خدمة الحضور بالجامعة. ويتحقق الخادم من تسجيلك بالمجموعة وفعالية نافذة تسجيل الحضور.')}</p>
        </>}
      </div>
      <div className="space-y-3"><h2 className="text-lg font-extrabold text-[#302521]">{t('Attendance by course', 'الحضور حسب المقرر')}</h2>
        {loading ? <p role="status" className="rounded-xl bg-white p-5 text-sm text-[#6E645D]">{t('Loading attendance…', 'جارٍ تحميل الحضور…')}</p> : summary.length === 0 ? <p className="rounded-xl border border-dashed bg-white p-6 text-sm text-[#6E645D]">{t('No confirmed attendance summary is available yet.', 'لا يوجد ملخص حضور مؤكد حتى الآن.')}</p> : <div className="grid gap-3 md:grid-cols-2">{summary.map((item, index) => <article key={item.course_code + '-' + item.term_name + '-' + index} className="rounded-2xl border border-[#E8E3D9] bg-white p-4"><div className="flex items-start justify-between gap-3"><div><h3 className="font-bold">{item.course_code} · {item.course_title}</h3><p className="mt-1 text-xs text-[#6E645D]">{item.term_name}</p></div><strong className="text-lg text-[#B81104]">{item.attendance_percentage ?? 0}%</strong></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-[#F0ECE5]"><div className="h-full rounded-full bg-[#B81104]" style={{ width: Math.max(0, Math.min(100, Number(item.attendance_percentage) || 0)) + '%' }} /></div><p className="mt-2 text-xs text-[#6E645D]">{item.attended_sessions}/{item.total_sessions} {t('attended', 'حضور')} · {item.absent_sessions} {t('absent', 'غياب')} · {item.late_sessions} {t('late', 'تأخير')}</p></article>)}</div>}
      </div>
      <div className="space-y-3"><h2 className="text-lg font-extrabold text-[#302521]">{t('Recent attendance records', 'سجلات الحضور الأخيرة')}</h2>
        {!loading && records.length === 0 ? <p className="rounded-xl bg-white p-5 text-sm text-[#6E645D]">{t('No attendance records are available yet.', 'لا توجد سجلات حضور حتى الآن.')}</p> : null}
        <div className="space-y-2">{records.map((record) => <article key={record.session_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8E3D9] bg-white p-4"><div><p className="font-semibold">{getCourse(record.attendance_sessions)}</p><p className="mt-1 flex items-center gap-1 text-xs text-[#6E645D]"><Clock3 className="h-3 w-3" />{formatDate(record.checked_in_at, lang)}</p></div><span className="inline-flex items-center gap-1 rounded-full bg-[#F7F3E9] px-3 py-1 text-xs font-bold capitalize"><CheckCircle2 className="h-3.5 w-3.5" />{statusLabel(record)}</span></article>)}</div>
      </div>
    </section>
  );
}

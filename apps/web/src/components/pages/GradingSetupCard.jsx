import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Send } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';

const STATUS = {
  draft: { en: 'Not submitted', ar: 'لم يُرسل', tone: 'border-[#E8E3D9] bg-white text-[#6E645D]' },
  submitted: { en: 'Awaiting university approval', ar: 'بانتظار اعتماد الجامعة', tone: 'border-[#B76E00]/25 bg-[#FFF4D4] text-[#80540D]' },
  approved: { en: 'Approved', ar: 'معتمد', tone: 'border-[#16845B]/25 bg-[#E8F5EC] text-[#16845B]' },
  changes_requested: { en: 'Changes requested', ar: 'مطلوب تعديل', tone: 'border-[#C93636]/25 bg-[#FFE9E5] text-[#9E1C0E]' },
};

/**
 * The grading setup of each offering of this course that the signed-in teacher teaches, with
 * "Submit for approval". University leadership approves it before the offering can be published.
 */
export function GradingSetupCard({ courseCode }) {
  const { api, t, showToast } = useCohort();
  const [offerings, setOfferings] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const result = await api.teachingGradingSetup(courseCode);
      setOfferings(result.offerings || []);
    } catch (cause) {
      setOfferings([]);
      setError(cause?.message || t('The grading setup could not be loaded.', 'تعذر تحميل نظام التقييم.'));
    }
  }, [api, courseCode, t]);
  useEffect(() => { setOfferings(null); load(); }, [load]);

  const submit = async (offering) => {
    if (busyId) return;
    setBusyId(offering.id);
    try {
      await api.submitGradingSetup(offering.id);
      showToast(t('Grading setup sent for university approval.', 'تم إرسال نظام التقييم لاعتماد الجامعة.'));
      await load();
    } catch (cause) {
      showToast(cause?.message || t('The grading setup could not be submitted.', 'تعذر إرسال نظام التقييم.'));
    } finally { setBusyId(''); }
  };

  if (offerings === null) return null;
  if (offerings.length === 0 && !error) return null;

  return (
    <div className="space-y-3 rounded-2xl border border-[#E8E3D9] bg-white p-4">
      <div className="flex items-start gap-2">
        <ClipboardCheck size={16} className="mt-0.5 shrink-0 text-[#B81104]" aria-hidden="true" />
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#B81104]">{t('Grading setup approval', 'اعتماد نظام التقييم')}</h3>
          <p className="text-[11px] leading-5 text-[#6E645D]">{t('The registrar can publish this course for registration once university leadership approves its assessment weights. Components lock while a review is pending.', 'يستطيع المسجل نشر هذا المقرر للتسجيل بعد أن تعتمد قيادة الجامعة أوزان التقييم. تُقفل المكونات أثناء المراجعة.')}</p>
        </div>
      </div>
      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p> : null}
      {offerings.map((offering) => {
        const status = STATUS[offering.gradingStatus] || STATUS.draft;
        const total = offering.components.reduce((sum, component) => sum + component.weight, 0);
        const canSubmit = Boolean(offering.policy) && ['draft', 'changes_requested'].includes(offering.gradingStatus);
        const review = offering.latestReview;
        return (
          <div key={offering.id} className="space-y-2 rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#302521]">{offering.term}{offering.policy ? <span className="font-normal text-[#6E645D]"> · {offering.policy.name}</span> : null}</p>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${status.tone}`}>{t(status.en, status.ar)}</span>
            </div>
            {offering.components.length ? <ul className="space-y-1">
              {offering.components.map((component, index) => <li key={`${component.name}-${index}`} className="flex justify-between gap-2 text-xs text-[#302521]">
                <span>{component.name} <span className="text-[#8A8178]">({component.category.replace('_', ' ')})</span></span><strong className="tabular-nums">{component.weight}%</strong>
              </li>)}
              <li className="flex justify-between gap-2 border-t border-[#E8E3D9] pt-1 text-xs font-bold text-[#302521]"><span>{t('Total', 'المجموع')}</span><span className="tabular-nums">{total}%</span></li>
            </ul> : <p className="text-xs text-[#6E645D]">{t('No assessment components yet.', 'لا توجد مكونات تقييم بعد.')}</p>}
            {offering.policy && offering.policy.configurableRemainderWeight > 0 && total < 100
              ? <p className="text-[11px] text-[#8A8178]">{t(`Up to ${offering.policy.configurableRemainderWeight}% can be given to your own coursework components.`, `يمكن تخصيص حتى ${offering.policy.configurableRemainderWeight}% لمكونات أعمال الفصل الخاصة بك.`)}</p>
              : null}
            {review?.notes && offering.gradingStatus === 'changes_requested'
              ? <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-800"><strong>{t('Reviewer notes:', 'ملاحظات المراجِع:')}</strong> {review.notes}</p>
              : null}
            {!offering.policy ? <p className="text-[11px] text-[#8A8178]">{t('This offering has no university grading policy, so it needs no approval.', 'لا يخضع هذا المقرر لسياسة تقييم جامعية، لذا لا يحتاج إلى اعتماد.')}</p> : null}
            {canSubmit ? <button type="button" onClick={() => submit(offering)} disabled={Boolean(busyId)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#B81104] px-3.5 py-2 text-xs font-bold text-[#FFFACD] disabled:opacity-50">
              <Send size={13} aria-hidden="true" />{busyId === offering.id ? t('Submitting...', 'جارٍ الإرسال...') : t('Submit for approval', 'إرسال للاعتماد')}
            </button> : null}
          </div>
        );
      })}
    </div>
  );
}

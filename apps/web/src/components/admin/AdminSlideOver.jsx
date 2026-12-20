import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';
import { StatusBadge } from '../common/StatusBadge';

export function AdminSlideOver({
  open,
  onClose,
  title,
  subtitle,
  badgeStatus,
  badgeLabel,
  children,
  footer,
}) {
  const { t } = useCohort();
  const titleId = useId();
  const drawerRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    previousFocusRef.current = document.activeElement;
    const focusTimer = setTimeout(() => {
      if (!drawerRef.current) return;
      const firstFocusable = drawerRef.current.querySelector(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      firstFocusable?.focus();
    }, 30);

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusable = drawerRef.current.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-[#302521]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={drawerRef}
        className="flex h-full w-full max-w-xl flex-col border-s border-[#E8E3D9] bg-[#FCFBF6] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E8E3D9] bg-white px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id={titleId} className="text-base font-extrabold text-[#302521] sm:text-lg">
                {title}
              </h2>
              {badgeStatus ? <StatusBadge status={badgeStatus} label={badgeLabel} /> : null}
            </div>
            {subtitle ? <p className="mt-1 text-xs text-[#6E645D]">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close inspector drawer', 'إغلاق لوحة التفاصيل')}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] text-[#6E645D] transition hover:border-[#B81104] hover:text-[#B81104]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">{children}</div>

        {footer ? (
          <div className="border-t border-[#E8E3D9] bg-white px-5 py-3.5">{footer}</div>
        ) : null}
      </div>
    </div>
  );
}

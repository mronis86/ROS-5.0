import React, { useEffect, useRef, useState } from 'react';
import {
  START_TIME_DETAIL_OPTIONS,
  clockModeFromStartView,
  detailModeFromStartView,
  startTimeDetailLabel,
  startTimeViewFromParts,
  type StartTimeDetailMode,
  type StartTimeDisplayMode,
  type StartTimeViewMode,
} from '../lib/scheduleClockFormat';

export type StartTimeViewModalProps = {
  open: boolean;
  value: StartTimeViewMode;
  onChange: (mode: StartTimeViewMode) => void;
  onClose: () => void;
};

const SAMPLE = {
  clockHm: '10:42 AM',
  clockHms: '10:42:18 AM',
  originalHm: '10:30 AM',
  originalHms: '10:30:00 AM',
  ot: '+12m',
} as const;

function StartViewPreview({
  detail,
  withSeconds,
}: {
  detail: StartTimeDetailMode;
  withSeconds: boolean;
}) {
  const live = withSeconds ? SAMPLE.clockHms : SAMPLE.clockHm;
  const original = withSeconds ? SAMPLE.originalHms : SAMPLE.originalHm;
  const usesOriginalPrimary = detail === 'locked' || detail === 'lockedOt';
  const showOriginalLine = detail === 'full';
  const showKind = detail === 'full' || detail === 'live' || detail === 'liveOt';
  const showOt = detail === 'full' || detail === 'lockedOt' || detail === 'liveOt';

  return (
    <div
      className="flex h-[4.75rem] w-full flex-col items-center justify-center gap-0.5 rounded border border-slate-600/80 bg-slate-900 px-2 py-1.5"
      aria-hidden
    >
      <span
        className={`font-mono text-xs font-bold whitespace-nowrap ${
          usesOriginalPrimary ? 'text-white' : 'text-red-400'
        }`}
      >
        {showKind ? (
          <span className="mr-1 align-middle text-[8px] font-semibold uppercase tracking-wide text-amber-400/90">
            est
          </span>
        ) : null}
        {usesOriginalPrimary ? original : live}
      </span>
      {showOriginalLine ? (
        <span className="text-[9px] text-slate-400 whitespace-nowrap">was {original}</span>
      ) : null}
      {showOt ? (
        <span className="rounded bg-red-900/30 px-1.5 py-0.5 text-center text-[10px] font-bold leading-tight text-red-400">
          {SAMPLE.ot}
        </span>
      ) : null}
    </div>
  );
}

function sectionFor(detail: StartTimeDetailMode): string | null {
  if (detail === 'full') return 'All three';
  if (detail === 'lockedOt') return 'Two stacked';
  if (detail === 'locked') return 'Time alone';
  return null;
}

/**
 * Compact Start column layout picker — layout cards + clock format toggle.
 */
const StartTimeViewModal: React.FC<StartTimeViewModalProps> = ({
  open,
  value,
  onChange,
  onClose,
}) => {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [clock, setClock] = useState<StartTimeDisplayMode>(() => clockModeFromStartView(value));
  const selectedDetail = detailModeFromStartView(value);

  useEffect(() => {
    if (!open) return;
    setClock(clockModeFromStartView(value));
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    closeBtnRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const pick = (detail: StartTimeDetailMode) => {
    onChange(startTimeViewFromParts(detail, clock));
    onClose();
  };

  const applyClock = (next: StartTimeDisplayMode) => {
    setClock(next);
    onChange(startTimeViewFromParts(selectedDetail, next));
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-3"
      role="dialog"
      aria-modal="true"
      aria-labelledby="start-view-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-600 bg-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-600 px-3 py-2.5">
          <h2 id="start-view-modal-title" className="text-sm font-bold text-white">
            Start column view
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-700 hover:text-white"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 border-b border-slate-700 px-3 py-2">
          <span className="text-[11px] text-slate-400">Clock format</span>
          <div className="inline-flex rounded-md border border-slate-600 p-0.5">
            {([
              ['hm', 'h:mm'],
              ['hms', 'h:mm:ss'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => applyClock(id)}
                className={`rounded px-2 py-1 text-[11px] font-semibold ${
                  clock === id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-300 hover:bg-slate-700 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 p-3">
          {START_TIME_DETAIL_OPTIONS.map((detail) => {
            const selected = detail === selectedDetail;
            const heading = sectionFor(detail);
            return (
              <React.Fragment key={detail}>
                {heading ? (
                  <div className="col-span-2 -mb-0.5 mt-0.5 first:mt-0">
                    <h3 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      {heading}
                    </h3>
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => pick(detail)}
                  className={`flex flex-col gap-1 rounded-lg border p-1.5 text-left transition-colors ${
                    detail === 'full' ? 'col-span-2' : ''
                  } ${
                    selected
                      ? 'border-sky-400 bg-sky-950/40 ring-1 ring-sky-400/50'
                      : 'border-slate-600 bg-slate-900/40 hover:border-slate-400 hover:bg-slate-700/40'
                  }`}
                >
                  <StartViewPreview detail={detail} withSeconds={clock === 'hms'} />
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <span className="text-[11px] font-semibold leading-tight text-white">
                      {startTimeDetailLabel(detail)}
                    </span>
                    {selected ? (
                      <span className="text-[9px] font-semibold uppercase tracking-wide text-sky-300">
                        On
                      </span>
                    ) : null}
                  </div>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default StartTimeViewModal;

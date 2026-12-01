import React, { useEffect, useMemo, useState } from 'react';
import {
  clampQaDurationSeconds,
  defaultQaPlanDraft,
  formatClockFromSeconds,
  resolveQaStartAtRemaining,
  type QaDisplayMode,
  type QaPlanDraft,
  type QaPlanModalResult,
  type QaStartMode,
} from '../lib/qaPlan';

type Props = {
  isOpen: boolean;
  parentSegmentName: string;
  parentDurationSeconds: number;
  /** When reopening an existing flash/sub plan, seed the form from these values. */
  initialDraft?: Partial<QaPlanDraft> | null;
  /** Opens Web Q&A mod tools (QR / audience / select). */
  onOpenWebQa?: () => void;
  onClose: () => void;
  onConfirm: (result: QaPlanModalResult) => void;
};

type Intent = 'timer' | 'marker';
/** 1 = choose intent · 2 = reminder type · 3 = timing details */
type Step = 1 | 2 | 3;

function partsFromSeconds(total: number): { minutes: number; seconds: number } {
  const s = Math.max(0, Math.floor(total));
  return { minutes: Math.floor(s / 60), seconds: s % 60 };
}

function intentFromMode(mode: QaDisplayMode | undefined): Intent {
  return mode === 'marker' ? 'marker' : 'timer';
}

function timerModeFromDraft(mode: QaDisplayMode | undefined): 'sub' | 'flash' {
  return mode === 'flash' ? 'flash' : 'sub';
}

const QaPlanModal: React.FC<Props> = ({
  isOpen,
  parentSegmentName,
  parentDurationSeconds,
  initialDraft = null,
  onOpenWebQa,
  onClose,
  onConfirm,
}) => {
  const [step, setStep] = useState<Step>(1);
  const [intent, setIntent] = useState<Intent>('timer');
  const [label, setLabel] = useState('Q&A');
  const [timerMode, setTimerMode] = useState<'sub' | 'flash'>('sub');
  const [durationMin, setDurationMin] = useState(10);
  const [durationSec, setDurationSec] = useState(0);
  const [startMode, setStartMode] = useState<QaStartMode>('end');
  const [remainMin, setRemainMin] = useState(20);
  const [remainSec, setRemainSec] = useState(0);
  const [autoStart, setAutoStart] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const seedKey = initialDraft
    ? [
        initialDraft.displayMode || '',
        initialDraft.label || '',
        initialDraft.durationSeconds ?? '',
        initialDraft.startMode || '',
        initialDraft.startAtRemainingSeconds ?? '',
        initialDraft.autoStart === false ? '0' : '1',
      ].join('|')
    : 'new';

  useEffect(() => {
    if (!isOpen) return;
    const draft = defaultQaPlanDraft(parentDurationSeconds);
    const initialMode = (initialDraft?.displayMode || draft.displayMode) as QaDisplayMode;
    const durationSeconds = Math.max(
      1,
      Math.floor(Number(initialDraft?.durationSeconds) || draft.durationSeconds)
    );
    const dur = partsFromSeconds(durationSeconds);
    setStep(1);
    setIntent(intentFromMode(initialMode));
    setLabel(String(initialDraft?.label || draft.label || 'Q&A'));
    setTimerMode(timerModeFromDraft(initialMode));
    setDurationMin(dur.minutes);
    setDurationSec(dur.seconds);
    const mode: QaStartMode = initialDraft?.startMode === 'remaining' ? 'remaining' : 'end';
    setStartMode(mode);
    const remainSeconds =
      mode === 'remaining' && initialDraft?.startAtRemainingSeconds != null
        ? Math.max(0, Math.floor(Number(initialDraft.startAtRemainingSeconds) || 0))
        : parentDurationSeconds > 0
          ? Math.min(parentDurationSeconds, Math.max(durationSeconds, Math.floor(parentDurationSeconds / 2)))
          : 20 * 60;
    const remain = partsFromSeconds(remainSeconds);
    setRemainMin(remain.minutes);
    setRemainSec(remain.seconds);
    setAutoStart(initialDraft?.autoStart !== false);
    setError(null);
    // seedKey captures initialDraft fields so object identity churn does not reset the form mid-edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional seed on open / seedKey change
  }, [isOpen, parentDurationSeconds, seedKey]);

  const durationSeconds = durationMin * 60 + durationSec;
  const startAtRemainingSeconds = remainMin * 60 + remainSec;
  const displayMode: QaDisplayMode = intent === 'marker' ? 'marker' : timerMode;

  const preview = useMemo(() => {
    const parentLabel =
      parentDurationSeconds > 0 ? formatClockFromSeconds(parentDurationSeconds) : 'unknown length';
    const draft = {
      label,
      durationSeconds,
      startMode,
      startAtRemainingSeconds,
      autoStart,
      displayMode,
    };
    const duration = clampQaDurationSeconds(durationSeconds, parentDurationSeconds || durationSeconds);
    const at = resolveQaStartAtRemaining(draft, parentDurationSeconds || duration);
    const intoCue =
      parentDurationSeconds > 0 ? Math.max(0, parentDurationSeconds - at) : null;
    const flashSummary =
      startMode === 'end'
        ? `Flash “${label.trim() || 'Q&A'}” on Clock / DSM for the last ${formatClockFromSeconds(duration)} of this cue.`
        : `When ${formatClockFromSeconds(at)} remain, flash “${label.trim() || 'Q&A'}” on Clock / DSM.`;
    const subSummary =
      startMode === 'end'
        ? `Q&A timer runs the last ${formatClockFromSeconds(duration)} of this cue.`
        : `When ${formatClockFromSeconds(at)} remain, start a ${formatClockFromSeconds(duration)} Q&A timer.`;
    return {
      duration,
      at,
      parentLabel,
      intoCue,
      summary: timerMode === 'flash' ? flashSummary : subSummary,
    };
  }, [
    label,
    durationSeconds,
    startMode,
    startAtRemainingSeconds,
    autoStart,
    displayMode,
    timerMode,
    parentDurationSeconds,
  ]);

  if (!isOpen) return null;

  const confirmMarker = () => {
    onConfirm({
      label: label.trim() || 'Q&A',
      durationSeconds: 1,
      startMode: 'end',
      startAtRemainingSeconds: 1,
      autoStart: false,
      displayMode: 'marker',
    });
  };

  const confirmTimer = () => {
    const duration = clampQaDurationSeconds(durationSeconds, parentDurationSeconds || durationSeconds);
    if (duration < 1) {
      setError('Q&A duration must be at least 1 second.');
      return;
    }
    if (startMode === 'remaining' && startAtRemainingSeconds < duration) {
      setError('“When remaining” must be at least as long as the Q&A duration.');
      return;
    }
    if (parentDurationSeconds > 0 && startMode === 'remaining' && startAtRemainingSeconds > parentDurationSeconds) {
      setError('Remaining trigger cannot be longer than the parent cue.');
      return;
    }
    onConfirm({
      label: label.trim() || 'Q&A',
      durationSeconds: duration,
      startMode,
      startAtRemainingSeconds: resolveQaStartAtRemaining(
        {
          label,
          durationSeconds: duration,
          startMode,
          startAtRemainingSeconds,
          autoStart,
          displayMode,
        },
        parentDurationSeconds || duration
      ),
      autoStart,
      displayMode,
    });
  };

  const goBack = () => {
    setError(null);
    if (step === 3) setStep(2);
    else if (step === 2) setStep(1);
  };

  const title =
    step === 1
      ? `Q&A for “${parentSegmentName || 'this cue'}”`
      : step === 2
        ? 'How should we remind the moderator?'
        : timerMode === 'flash'
          ? 'Flash timing'
          : 'Timer timing';

  const stepHint =
    step === 1
      ? 'Step 1 of 3'
      : step === 2
        ? 'Step 2 of 3'
        : 'Step 3 of 3';

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qa-plan-title"
    >
      <button type="button" className="absolute inset-0 bg-black/70" aria-label="Close" onClick={onClose} />
      <div
        className={`relative flex w-full flex-col overflow-hidden rounded-2xl border border-amber-700/40 bg-slate-900 shadow-2xl ${
          step === 1
            ? 'max-w-3xl max-h-[min(92vh,760px)]'
            : 'max-w-lg max-h-[min(90vh,640px)]'
        }`}
      >
        <div className="shrink-0 border-b border-slate-700 px-5 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-300">Q&A</p>
            {intent === 'timer' || step > 1 ? (
              <p className="text-[11px] font-medium text-slate-500">{stepHint}</p>
            ) : null}
          </div>
          <h2 id="qa-plan-title" className="mt-1 text-lg font-semibold text-white">
            {title}
          </h2>
          {step === 1 ? (
            <p className="mt-1 text-sm text-slate-400">
              Parent length: {preview.parentLabel}.
            </p>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {step === 1 ? (
            <>
              <p className="text-sm text-slate-300 leading-relaxed">
                Would you like to set a Q&A timer to remind the moderator, or skip and still mark this cue as Q&A?
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setIntent('timer');
                    setError(null);
                    setStep(2);
                  }}
                  className="w-full rounded-xl border border-amber-600/50 bg-amber-950/35 px-4 py-3.5 text-left hover:border-amber-500 hover:bg-amber-950/55 transition-colors"
                >
                  <span className="block text-sm font-semibold text-white">Set a Q&A timer</span>
                  <span className="mt-0.5 block text-xs text-slate-400">
                    Reminds the moderator when Q&A should start.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIntent('marker');
                    confirmMarker();
                  }}
                  className="w-full rounded-xl border border-slate-600 bg-slate-950/60 px-4 py-3.5 text-left hover:border-slate-500 hover:bg-slate-950 transition-colors"
                >
                  <span className="block text-sm font-semibold text-white">
                    Skip timer — still mark as Q&A
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-400">
                    Checks the Q&A box only. No timer row, no flash.
                  </span>
                </button>
              </div>

              <div className="-mx-5 mt-1 border-y border-fuchsia-500/30 bg-slate-950 sm:mx-0 sm:rounded-xl sm:border">
                <div className="relative">
                  <img
                    src="/images/web-qa-encourage-ref.png?v=3"
                    alt="Web Q&A Management with audience phone showing Live engagement Q&A and Poll"
                    className="block h-auto w-full"
                    width={860}
                    height={280}
                    loading="lazy"
                  />
                  <span className="absolute left-3 top-2 rounded-full border border-fuchsia-400/40 bg-fuchsia-950/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-fuchsia-200">
                    Also try
                  </span>
                </div>
                <div className="flex flex-col gap-2 border-t border-slate-800 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white leading-snug">
                      Live Web Q&A + Polls — phones in, you pick what goes live
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400 leading-relaxed">
                      Separate from this cue timer: QR for the room, then Active / Select / Reader (and open polls).
                    </p>
                  </div>
                  {onOpenWebQa ? (
                    <button
                      type="button"
                      onClick={onOpenWebQa}
                      className="shrink-0 rounded-lg bg-fuchsia-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-fuchsia-600 transition-colors"
                    >
                      Open Web Q&A
                    </button>
                  ) : (
                    <p className="shrink-0 text-[11px] font-medium text-fuchsia-200/80">Menu → Web Q&A</p>
                  )}
                </div>
              </div>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setTimerMode('sub');
                  setError(null);
                  setStep(3);
                }}
                className="w-full rounded-xl border border-amber-600/50 bg-amber-950/35 px-4 py-3.5 text-left hover:border-amber-500 hover:bg-amber-950/55 transition-colors"
              >
                <span className="block text-sm font-semibold text-white">Sub timer</span>
                <span className="mt-0.5 block text-xs text-slate-400">
                  Adds an indented Q&A timer row under this cue.
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerMode('flash');
                  setError(null);
                  setStep(3);
                }}
                className="w-full rounded-xl border border-slate-600 bg-slate-950/60 px-4 py-3.5 text-left hover:border-slate-500 hover:bg-slate-950 transition-colors"
              >
                <span className="block text-sm font-semibold text-white">Flash on displays</span>
                <span className="mt-0.5 block text-xs text-slate-400">
                  No sub-timer — flashes Q&A on Clock / DSM at the threshold.
                </span>
              </button>
            </>
          ) : null}

          {step === 3 ? (
            <>
              <label className="block">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Label</span>
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  placeholder="Q&A"
                />
              </label>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  {timerMode === 'flash' ? 'Q&A window length' : 'Q&A length'}
                </p>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    value={durationMin}
                    onChange={(e) => setDurationMin(Math.max(0, Number(e.target.value) || 0))}
                    className="w-20 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  />
                  <span className="text-sm text-slate-400">min</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={durationSec}
                    onChange={(e) => setDurationSec(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
                    className="w-20 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  />
                  <span className="text-sm text-slate-400">sec</span>
                </div>
              </div>

              <fieldset>
                <legend className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  {timerMode === 'flash' ? 'When should flashing start?' : 'When should Q&A start?'}
                </legend>
                <div className="mt-2 space-y-2">
                  <label className="flex items-start gap-3 rounded-xl border border-slate-700 bg-slate-950/50 px-3 py-3">
                    <input
                      type="radio"
                      name="qaStartMode"
                      checked={startMode === 'end'}
                      onChange={() => setStartMode('end')}
                      className="mt-1"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-white">Last part of the cue</span>
                      <span className="mt-0.5 block text-xs text-slate-400">
                        Example: 40:00 cue + 10:00 Q&A → starts when 10:00 remain.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-3 rounded-xl border border-slate-700 bg-slate-950/50 px-3 py-3">
                    <input
                      type="radio"
                      name="qaStartMode"
                      checked={startMode === 'remaining'}
                      onChange={() => setStartMode('remaining')}
                      className="mt-1"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-white">When remaining reaches</span>
                      {startMode === 'remaining' ? (
                        <div className="mt-2 flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            value={remainMin}
                            onChange={(e) => setRemainMin(Math.max(0, Number(e.target.value) || 0))}
                            className="w-20 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                          />
                          <span className="text-sm text-slate-400">min</span>
                          <input
                            type="number"
                            min={0}
                            max={59}
                            value={remainSec}
                            onChange={(e) =>
                              setRemainSec(Math.max(0, Math.min(59, Number(e.target.value) || 0)))
                            }
                            className="w-20 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                          />
                          <span className="text-sm text-slate-400">sec left</span>
                        </div>
                      ) : (
                        <span className="mt-0.5 block text-xs text-slate-400">
                          Start when a specific amount of time remains.
                        </span>
                      )}
                    </span>
                  </label>
                </div>
              </fieldset>

              <label className="flex items-center gap-2.5 rounded-xl border border-slate-700 bg-slate-950/40 px-3 py-3">
                <input
                  type="checkbox"
                  checked={autoStart}
                  onChange={(e) => setAutoStart(e.target.checked)}
                />
                <span className="text-sm text-slate-200">
                  {timerMode === 'flash' ? 'Auto-flash at that time' : 'Auto-start the timer at that time'}
                </span>
              </label>

              <div className="rounded-xl border border-amber-700/40 bg-amber-950/25 px-3.5 py-3 text-sm text-amber-50/90 leading-relaxed">
                {preview.summary}
                {preview.intoCue != null ? (
                  <span className="mt-1 block text-xs text-amber-200/70">
                    About {formatClockFromSeconds(preview.intoCue)} into the parent cue.
                  </span>
                ) : null}
              </div>

              {error ? <p className="text-sm text-red-300">{error}</p> : null}
            </>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-700 px-5 py-3">
          <div className="flex gap-2">
            {step > 1 ? (
              <button
                type="button"
                onClick={goBack}
                className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-700"
              >
                Back
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-700 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-600"
            >
              Cancel
            </button>
          </div>
          {step === 3 ? (
            <button
              type="button"
              onClick={confirmTimer}
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-500"
            >
              {timerMode === 'flash' ? 'Save flash reminder' : 'Create Q&A timer'}
            </button>
          ) : (
            <span className="text-xs text-slate-500">Choose an option above</span>
          )}
        </div>
      </div>
    </div>
  );
};

export default QaPlanModal;

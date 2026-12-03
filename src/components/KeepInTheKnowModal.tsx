import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import AppLogo from './AppLogo';
import {
  START_TIME_DETAIL_OPTIONS,
  cycleSegmentNameDisplayMode,
  segmentNameDisplayModeLabel,
  startTimeDetailLabel,
  type SegmentNameDisplayMode,
  type StartTimeDetailMode,
  type StartTimeDisplayMode,
} from '../lib/scheduleClockFormat';

export type KeepInTheKnowModalProps = {
  open: boolean;
  onClose: () => void;
  /** Admin force-open — does not write acknowledgements. */
  preview?: boolean;
  /** Called when the user finishes the last step (Got it — confirm). */
  onConfirmComplete?: () => void | Promise<void>;
};

type Slide = {
  id: string;
  kicker: string;
  title: string;
  body: string;
  Visual: React.FC;
};

function VisualIntro() {
  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-600 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800">
      <div
        className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-blue-600/25 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-24 -left-10 h-52 w-52 rounded-full bg-blue-500/15 blur-3xl"
        aria-hidden
      />
      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 py-10 text-center">
        <div className="flex justify-center">
          <AppLogo size="lg" className="object-center" />
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.32em] text-blue-300">
            Stay with the show
          </p>
          <h3 className="mt-2 max-w-lg text-3xl font-black leading-[1.05] tracking-tight text-white sm:text-4xl">
            Keep in the Know
          </h3>
        </div>
        <p className="max-w-md text-sm leading-relaxed text-slate-300 sm:text-base">
          When something changes that matters on show day, we put it here — clear, short, and only until
          you’ve seen it.
        </p>
        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
          <span className="h-px w-8 bg-blue-600/50" />
          <span>Stay current. Then get back to the calendar.</span>
          <span className="h-px w-8 bg-blue-600/50" />
        </div>
      </div>
    </div>
  );
}

type RowNumMode = 'normal' | 'small' | 'hidden';

function cycleRowNumMode(mode: RowNumMode): RowNumMode {
  if (mode === 'normal') return 'small';
  if (mode === 'small') return 'hidden';
  return 'normal';
}

type FakeCursorPhase = 'away' | 'arrow' | 'hand' | 'press';

/** macOS-style default arrow cursor. */
function CursorArrowIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden>
      <g transform="translate(10 7)">
        <path
          d="m6.148 18.473 1.863-1.003 1.615-.839-2.568-4.816h4.332l-11.379-11.408v16.015l3.316-3.221z"
          fill="#fff"
        />
        <path
          d="m6.431 17 1.765-.941-2.775-5.202h3.604l-8.025-8.043v11.188l2.53-2.442z"
          fill="#0f172a"
        />
      </g>
    </svg>
  );
}

/** macOS-style pointing hand (link/click cursor). */
function CursorHandIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden>
      <path
        d="M10.6 6a1.7 1.7 0 0 1 3.4 0v6.6a1.3 1.3 0 0 1 2.6 0v.7a1.3 1.3 0 0 1 2.6 0v.7a1.3 1.3 0 0 1 2.6 0V19c0 3.1-2 5.6-5 5.6h-2.6c-2 0-3.3-.9-4.4-2.4l-3.1-4.1c-.6-.9-.4-2 .5-2.5.8-.4 1.7-.2 2.3.5l1.1 1.4V6Z"
        fill="#fff"
        stroke="#0f172a"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path
        d="M14 12.6v3.6M16.6 13.3v3M19.2 14v2.6"
        stroke="#0f172a"
        strokeWidth="1"
        strokeLinecap="round"
      />
    </svg>
  );
}

function FakeMouseCursor({
  phase,
  headerLeft = 14,
  headerTop = 20,
  awayLeft = 120,
  awayTop = 110,
}: {
  phase: FakeCursorPhase;
  headerLeft?: number;
  headerTop?: number;
  awayLeft?: number;
  awayTop?: number;
}) {
  const pressed = phase === 'press';
  const showHand = phase === 'hand' || phase === 'press';
  const onTarget = phase === 'arrow' || showHand;

  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-30 transition-all duration-500 ease-out"
      style={{
        left: onTarget ? headerLeft : awayLeft,
        top: onTarget ? headerTop : awayTop,
        transform: pressed ? 'scale(0.88) translate(1px, 3px)' : 'scale(1)',
        filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.65))',
      }}
    >
      <div key={showHand ? 'hand' : 'arrow'} className="transition-opacity duration-150">
        {showHand ? <CursorHandIcon /> : <CursorArrowIcon />}
      </div>
      {pressed ? (
        <span className="absolute left-1.5 top-1.5 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-400/45 ring-2 ring-sky-300/70" />
      ) : null}
    </div>
  );
}

/** Cursor tip offset inside the SVG hit point (~finger / arrow tip). */
function measureCursorTarget(
  container: HTMLElement | null,
  target: HTMLElement | null
): { left: number; top: number } | null {
  if (!container || !target) return null;
  const c = container.getBoundingClientRect();
  const t = target.getBoundingClientRect();
  return {
    left: t.left - c.left + Math.min(14, t.width * 0.4),
    top: t.top - c.top + Math.min(10, t.height * 0.45),
  };
}

const ROWS_GRID: Array<{
  n: number;
  cue: string;
  live: string;
  original: string;
  kind: 'est' | 'ran' | null;
  kindTone: 'amber' | 'sky' | 'emerald';
  clockTone: 'white' | 'sky' | 'emerald' | 'red';
  ot: string | null;
  otTone: 'red' | 'green';
  program: string;
  programClass: string;
  focus?: boolean;
}> = [
  {
    n: 18,
    cue: '17',
    live: '4:47 PM',
    original: '4:30 PM',
    kind: 'ran',
    kindTone: 'amber',
    clockTone: 'red',
    ot: '+17m',
    otTone: 'red',
    program: 'Break F&B/B2B',
    programClass: 'bg-pink-700 text-white',
    focus: true,
  },
  {
    n: 19,
    cue: '18',
    live: '5:05 PM',
    original: '5:00 PM',
    kind: 'est',
    kindTone: 'amber',
    clockTone: 'red',
    ot: '+5m',
    otTone: 'red',
    program: 'Keynote',
    programClass: 'bg-blue-700 text-white',
  },
  {
    n: 20,
    cue: '19',
    live: '5:45 PM',
    original: '5:45 PM',
    kind: null,
    kindTone: 'sky',
    clockTone: 'white',
    ot: null,
    otTone: 'red',
    program: 'Panel A',
    programClass: 'bg-teal-700 text-white',
  },
  {
    n: 21,
    cue: '20',
    live: '6:20 PM',
    original: '6:15 PM',
    kind: 'ran',
    kindTone: 'sky',
    clockTone: 'sky',
    ot: null,
    otTone: 'red',
    program: 'Networking',
    programClass: 'bg-indigo-700 text-white',
  },
  {
    n: 22,
    cue: '21',
    live: '6:50 PM',
    original: '7:00 PM',
    kind: 'est',
    kindTone: 'emerald',
    clockTone: 'emerald',
    ot: '-10m early',
    otTone: 'green',
    program: 'Closing',
    programClass: 'bg-violet-700 text-white',
  },
  {
    n: 23,
    cue: '22',
    live: '7:15 PM',
    original: '7:15 PM',
    kind: null,
    kindTone: 'amber',
    clockTone: 'white',
    ot: null,
    otTone: 'red',
    program: 'Load-out',
    programClass: 'bg-slate-600 text-white',
  },
];

function VisualRows() {
  const [mode, setMode] = useState<RowNumMode>('normal');
  const [pulse, setPulse] = useState(false);
  const [cursorPhase, setCursorPhase] = useState<FakeCursorPhase>('away');
  const [demoKey, setDemoKey] = useState(0);
  const pauseDemoRef = useRef(false);

  const applyClick = () => {
    setPulse(true);
    window.setTimeout(() => setPulse(false), 220);
    setMode((m) => cycleRowNumMode(m));
  };

  useEffect(() => {
    const timers: number[] = [];
    const schedule = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };

    const runLoop = () => {
      if (pauseDemoRef.current) return;
      // Start off the header as an arrow, slide in, become hand, click, reset.
      setCursorPhase('away');
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('arrow');
      }, 350);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
      }, 1100);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('press');
        applyClick();
      }, 1600);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
      }, 1850);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('away');
      }, 2300);
      schedule(() => {
        if (!pauseDemoRef.current) runLoop();
      }, 3000);
    };

    runLoop();
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [demoKey]);

  const onHeaderClick = () => {
    pauseDemoRef.current = true;
    setCursorPhase('hand');
    window.setTimeout(() => {
      setCursorPhase('press');
      applyClick();
    }, 80);
    window.setTimeout(() => setCursorPhase('away'), 320);
    window.setTimeout(() => {
      pauseDemoRef.current = false;
      setDemoKey((k) => k + 1);
    }, 2000);
  };

  const modeLabel =
    mode === 'normal' ? 'normal' : mode === 'small' ? 'small' : 'hidden';

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border-2 border-slate-600 bg-slate-900">
      <div className="shrink-0 border-b border-slate-700 bg-slate-800/90 px-3 py-2 text-[11px] text-slate-400">
        Arrow → hand → click <span className="font-semibold text-sky-300"># ▾</span>
        <span className="ml-2 rounded bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
          {modeLabel}
        </span>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <FakeMouseCursor phase={cursorPhase} />

        {/* Matches ROS sticky header: # | CUE | Start */}
        <div className="flex shrink-0 overflow-hidden border-b-2 border-slate-600 bg-slate-900">
          <div className="w-10 flex-shrink-0 border-r-2 border-slate-600 bg-slate-900">
            <button
              type="button"
              onClick={onHeaderClick}
              className={`flex h-11 w-full items-center justify-center border-b-[3px] border-slate-600 transition-colors ${
                pulse ? 'bg-sky-700/60' : 'bg-slate-700 hover:bg-slate-600'
              }`}
              title={`Row number: ${modeLabel} (click to cycle)`}
            >
              <span className="inline-flex items-center gap-0.5">
                <span
                  className="w-3.5 shrink-0 select-none text-base font-bold leading-none text-transparent"
                  aria-hidden
                >
                  ▾
                </span>
                <span className="text-xs font-bold text-white">#</span>
                <span
                  className="w-3.5 shrink-0 select-none text-base font-bold leading-none text-sky-300"
                  aria-hidden
                >
                  ▾
                </span>
              </span>
            </button>
          </div>
          <div
            className="flex h-11 w-32 flex-shrink-0 items-center justify-center border-b-[3px] border-slate-600 bg-slate-700"
            style={{ borderRight: '6px solid #475569' }}
          >
            <span className="text-sm font-bold text-white">CUE</span>
          </div>
          <div className="flex h-11 min-w-0 flex-1 flex-col items-center justify-center border-b-[3px] border-slate-600 bg-slate-700 px-2">
            <span className="inline-flex items-center gap-0.5 text-sm font-bold text-white">
              <span
                className="w-3.5 shrink-0 select-none text-base font-bold leading-none text-transparent"
                aria-hidden
              >
                ▾
              </span>
              Start
              <span
                className="w-3.5 shrink-0 select-none text-base font-bold leading-none text-sky-300"
                aria-hidden
              >
                ▾
              </span>
            </span>
            <span className="text-[9px] leading-tight text-slate-400">All three · h:mm</span>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-x-2 border-b-2 border-slate-600">
          {ROWS_GRID.map((row) => {
            const showKind = !!row.kind;
            const showOriginal = row.original !== row.live;
            const showOt = !!row.ot;
            return (
              <div
                key={row.n}
                className={`flex min-h-0 flex-1 border-b border-slate-600 last:border-b-0 ${
                  row.focus ? 'bg-slate-800' : 'bg-slate-800/90'
                }`}
              >
                <div className="flex w-10 flex-shrink-0 flex-col items-center justify-center gap-0.5 border-r-2 border-slate-600">
                  <span className="flex h-3.5 w-3.5 items-center justify-center rounded bg-purple-600 text-[9px] font-bold text-white">
                    #
                  </span>
                  <div
                    className={`overflow-hidden transition-all duration-300 ease-out ${
                      mode === 'hidden'
                        ? 'max-h-0 scale-75 opacity-0'
                        : 'max-h-8 scale-100 opacity-100'
                    }`}
                  >
                    <span
                      className={
                        mode === 'normal'
                          ? 'block text-sm font-bold text-white transition-all duration-300'
                          : 'block text-xs font-semibold text-slate-300 transition-all duration-300'
                      }
                    >
                      {row.n}
                    </span>
                  </div>
                  {row.focus ? (
                    <span className="flex h-3.5 w-3.5 items-center justify-center rounded bg-blue-600 text-[9px] font-bold text-white">
                      +
                    </span>
                  ) : null}
                </div>

                <div className="w-32 flex-shrink-0" style={{ borderRight: '6px solid #475569' }}>
                  <CueCellMock cue={row.cue} dense />
                </div>

                <div className="flex min-w-0 flex-1 items-center gap-2 border-r border-slate-600 px-2">
                  <div className="flex w-[7.5rem] flex-shrink-0 flex-col items-center justify-center gap-0.5">
                    <span
                      className={`font-mono text-[11px] font-bold whitespace-nowrap ${
                        row.clockTone === 'red'
                          ? 'text-red-400'
                          : row.clockTone === 'sky'
                            ? 'text-sky-300'
                            : row.clockTone === 'emerald'
                              ? 'text-emerald-400'
                              : 'text-white'
                      }`}
                    >
                      {showKind ? (
                        <span
                          className={`mr-1 align-middle text-[8px] font-semibold uppercase tracking-wide ${
                            row.kindTone === 'sky'
                              ? 'text-sky-400'
                              : row.kindTone === 'emerald'
                                ? 'text-emerald-400'
                                : 'text-amber-400'
                          }`}
                        >
                          {row.kind}
                        </span>
                      ) : null}
                      {row.live}
                    </span>
                    {showOriginal ? (
                      <span className="text-[9px] text-slate-400 whitespace-nowrap">
                        was {row.original}
                      </span>
                    ) : null}
                    {showOt ? (
                      <span
                        className={`rounded px-1 py-px text-[9px] font-bold leading-tight ${
                          row.otTone === 'green'
                            ? 'bg-emerald-900/40 text-emerald-300'
                            : 'bg-red-900/40 text-red-400'
                        }`}
                      >
                        {row.ot}
                      </span>
                    ) : null}
                  </div>
                  <span
                    className={`inline-flex max-w-full truncate rounded px-2 py-1 text-[11px] font-semibold ${row.programClass}`}
                  >
                    {row.program}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

type StartRowSample = {
  n: number;
  cue: string;
  live: string;
  original: string;
  kind: 'est' | 'ran' | null;
  kindTone: 'amber' | 'sky' | 'emerald';
  clockTone: 'white' | 'sky' | 'emerald' | 'red';
  ot: string | null;
  otTone: 'red' | 'green';
  program: string;
  programClass: string;
};

const START_GRID_ROWS: StartRowSample[] = [
  {
    n: 1,
    cue: '1',
    live: '11:30 AM',
    original: '11:30 AM',
    kind: null,
    kindTone: 'amber',
    clockTone: 'white',
    ot: null,
    otTone: 'red',
    program: 'PreShow',
    programClass: 'bg-purple-700 text-white',
  },
  {
    n: 2,
    cue: '2',
    live: '12:00 PM',
    original: '12:00 PM',
    kind: 'ran',
    kindTone: 'sky',
    clockTone: 'sky',
    ot: null,
    otTone: 'red',
    program: 'Podium Transition',
    programClass: 'bg-amber-800 text-amber-50',
  },
  {
    n: 3,
    cue: '3',
    live: '11:41 AM',
    original: '12:05 PM',
    kind: 'ran',
    kindTone: 'emerald',
    clockTone: 'emerald',
    ot: '-24m early',
    otTone: 'green',
    program: 'Break F&B/B2B',
    programClass: 'bg-pink-700 text-white',
  },
  {
    n: 4,
    cue: '4',
    live: '12:15 PM',
    original: '12:20 PM',
    kind: 'est',
    kindTone: 'amber',
    clockTone: 'red',
    ot: '+5m',
    otTone: 'red',
    program: 'Keynote',
    programClass: 'bg-blue-700 text-white',
  },
  {
    n: 5,
    cue: '5',
    live: '1:00 PM',
    original: '1:00 PM',
    kind: null,
    kindTone: 'sky',
    clockTone: 'white',
    ot: null,
    otTone: 'red',
    program: 'Panel A',
    programClass: 'bg-teal-700 text-white',
  },
  {
    n: 6,
    cue: '6',
    live: '1:45 PM',
    original: '1:40 PM',
    kind: 'est',
    kindTone: 'sky',
    clockTone: 'sky',
    ot: '-5m early',
    otTone: 'green',
    program: 'Networking',
    programClass: 'bg-indigo-700 text-white',
  },
];

const START_MODAL_SAMPLE = START_GRID_ROWS[2];

function startDetailSection(detail: StartTimeDetailMode): string | null {
  if (detail === 'full') return 'All three';
  if (detail === 'lockedOt') return 'Two stacked';
  if (detail === 'locked') return 'Time alone';
  return null;
}

function startKindClass(tone: StartRowSample['kindTone']) {
  if (tone === 'sky') return 'text-sky-400';
  if (tone === 'emerald') return 'text-emerald-400';
  return 'text-amber-400/90';
}

function startClockClass(tone: StartRowSample['clockTone'], usesOriginal: boolean) {
  if (usesOriginal) return 'text-white';
  if (tone === 'sky') return 'text-sky-300';
  if (tone === 'emerald') return 'text-emerald-400';
  if (tone === 'red') return 'text-red-400';
  return 'text-white';
}

function StartCellPreview({
  row,
  detail,
  clock,
  compact = false,
}: {
  row: StartRowSample;
  detail: StartTimeDetailMode;
  clock: StartTimeDisplayMode;
  compact?: boolean;
}) {
  const live = clock === 'hms' ? row.live.replace(/ (AM|PM)/, ':00 $1') : row.live;
  const original =
    clock === 'hms' ? row.original.replace(/ (AM|PM)/, ':00 $1') : row.original;
  const usesOriginalPrimary = detail === 'locked' || detail === 'lockedOt';
  const showOriginalLine = detail === 'full' && row.original !== row.live;
  const showKind =
    (detail === 'full' || detail === 'live' || detail === 'liveOt') && !!row.kind;
  const showOt =
    (detail === 'full' || detail === 'lockedOt' || detail === 'liveOt') && !!row.ot;

  return (
    <div
      className={`flex w-full flex-col items-center justify-center gap-0.5 ${
        compact
          ? 'h-[2.6rem] rounded border border-slate-600/80 bg-slate-900 px-1 py-0.5'
          : 'px-1 py-0.5'
      }`}
      aria-hidden
    >
      <span
        className={`font-mono font-bold whitespace-nowrap ${
          compact ? 'text-[11px]' : 'text-xs'
        } ${startClockClass(row.clockTone, usesOriginalPrimary)}`}
      >
        {showKind ? (
          <span
            className={`mr-1 align-middle font-semibold uppercase tracking-wide ${
              compact ? 'text-[7px]' : 'text-[8px]'
            } ${startKindClass(row.kindTone)}`}
          >
            {row.kind}
          </span>
        ) : null}
        {usesOriginalPrimary ? original : live}
      </span>
      {showOriginalLine ? (
        <span className={`text-slate-400 whitespace-nowrap ${compact ? 'text-[8px]' : 'text-[9px]'}`}>
          was {original}
        </span>
      ) : null}
      {showOt ? (
        <span
          className={`rounded font-bold leading-tight ${
            row.otTone === 'green'
              ? 'bg-emerald-900/40 text-emerald-300'
              : 'bg-red-900/30 text-red-400'
          } ${compact ? 'px-1 py-px text-[9px]' : 'px-1 py-px text-[10px]'}`}
        >
          {row.ot}
        </span>
      ) : null}
    </div>
  );
}

function CueCellMock({ cue, dense = false }: { cue: string; dense?: boolean }) {
  const btn = dense ? 'h-4 w-4 text-[9px]' : 'h-7 w-7 text-sm';
  return (
    <div
      className={`flex h-full min-h-0 flex-col items-center justify-center overflow-hidden px-1.5 ${
        dense ? 'gap-0.5 py-0.5' : 'gap-2 py-3'
      }`}
    >
      <div className={`flex items-center ${dense ? 'gap-0.5' : 'gap-1.5'}`}>
        <span
          className={`flex items-center justify-center rounded border border-slate-500 bg-slate-800 text-slate-400 ${btn}`}
        >
          ☆
        </span>
        <span
          className={`inline-flex overflow-hidden rounded border border-slate-500 font-bold ${
            dense ? 'text-[9px]' : 'text-xs'
          }`}
        >
          <span className={`bg-slate-600 text-white ${dense ? 'px-1 py-px' : 'px-2 py-1'}`}>
            CUE
          </span>
          <span className={`bg-slate-800 text-white ${dense ? 'px-1 py-px' : 'px-2 py-1'}`}>
            {cue}
          </span>
        </span>
      </div>
      <div className={`flex items-center ${dense ? 'gap-0.5' : 'gap-1'}`}>
        <span className={`flex items-center justify-center rounded bg-blue-600 text-white ${btn}`}>
          ↘
        </span>
        <span className={`flex items-center justify-center rounded bg-slate-600 text-white ${btn}`}>
          ↑
        </span>
        <span className={`flex items-center justify-center rounded bg-slate-600 text-white ${btn}`}>
          ↓
        </span>
        <span
          className={`flex items-center justify-center rounded bg-red-600 font-bold text-white ${btn}`}
        >
          ×
        </span>
      </div>
    </div>
  );
}

function VisualStart() {
  const [detail, setDetail] = useState<StartTimeDetailMode>('full');
  const [clock, setClock] = useState<StartTimeDisplayMode>('hm');
  const [modalOpen, setModalOpen] = useState(false);
  const [pulse, setPulse] = useState(false);
  const [cursorPhase, setCursorPhase] = useState<FakeCursorPhase>('away');
  const [demoKey, setDemoKey] = useState(0);
  const pauseDemoRef = useRef(false);

  const clockLabel = clock === 'hms' ? 'h:mm:ss' : 'h:mm';
  const headerSub = `${startTimeDetailLabel(detail)} · ${clockLabel}`;

  const openModal = () => {
    setPulse(true);
    window.setTimeout(() => setPulse(false), 220);
    setModalOpen(true);
  };

  useEffect(() => {
    const timers: number[] = [];
    const schedule = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };

    const runLoop = () => {
      if (pauseDemoRef.current) return;
      setModalOpen(false);
      setCursorPhase('away');

      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('arrow');
      }, 500);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
      }, 1100);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('press');
        openModal();
      }, 1600);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('away');
      }, 1900);
      // Hold modal open long enough to read all five layout cards
      schedule(() => {
        if (pauseDemoRef.current) return;
        setModalOpen(false);
      }, 6200);
      schedule(() => {
        if (!pauseDemoRef.current) runLoop();
      }, 7000);
    };

    runLoop();
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [demoKey]);

  const onHeaderClick = () => {
    pauseDemoRef.current = true;
    setCursorPhase('away');
    openModal();
  };

  const closeModal = () => {
    setModalOpen(false);
    window.setTimeout(() => {
      pauseDemoRef.current = false;
      setDemoKey((k) => k + 1);
    }, 1200);
  };

  const onPickManual = (next: StartTimeDetailMode) => {
    pauseDemoRef.current = true;
    setDetail(next);
    setModalOpen(false);
    window.setTimeout(() => {
      pauseDemoRef.current = false;
      setDemoKey((k) => k + 1);
    }, 1800);
  };

  const startPicker = (
    <div
      className="w-full max-w-sm shrink-0 overflow-hidden rounded-xl border border-slate-600 bg-slate-800 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-600 px-2.5 py-1.5">
        <h3 className="text-sm font-bold text-white">Start column view</h3>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-700 hover:text-white"
          onClick={closeModal}
          aria-label="Close"
        >
          ✕
        </button>
      </div>
      <div className="flex items-center justify-between gap-2 border-b border-slate-700 px-2.5 py-1">
        <span className="text-[10px] text-slate-400">Clock format</span>
        <div className="inline-flex rounded-md border border-slate-600 p-0.5">
          {([
            ['hm', 'h:mm'],
            ['hms', 'h:mm:ss'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setClock(id)}
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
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
      <div className="grid grid-cols-2 gap-1 p-2">
        {START_TIME_DETAIL_OPTIONS.map((opt) => {
          const selected = opt === detail;
          const heading = startDetailSection(opt);
          return (
            <React.Fragment key={opt}>
              {heading ? (
                <div className="col-span-2">
                  <h4 className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">
                    {heading}
                  </h4>
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => onPickManual(opt)}
                className={`flex flex-col gap-0.5 rounded-md border p-1 text-left transition-colors ${
                  opt === 'full' ? 'col-span-2' : ''
                } ${
                  selected
                    ? 'border-sky-400 bg-sky-950/40 ring-1 ring-sky-400/50'
                    : 'border-slate-600 bg-slate-900/40 hover:border-slate-400 hover:bg-slate-700/40'
                }`}
              >
                <StartCellPreview row={START_MODAL_SAMPLE} detail={opt} clock={clock} compact />
                <div className="flex items-center justify-between gap-1 px-0.5">
                  <span className="text-[10px] font-semibold leading-tight text-white">
                    {startTimeDetailLabel(opt)}
                  </span>
                  {selected ? (
                    <span className="text-[8px] font-semibold uppercase tracking-wide text-sky-300">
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
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border-2 border-slate-600 bg-slate-900">
      <div className="shrink-0 border-b border-slate-700 bg-slate-800/90 px-3 py-2 text-[11px] text-slate-400">
        Click <span className="font-semibold text-sky-300">Start ▾</span> — picker overlays the schedule
        <span className="ml-2 rounded bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
          {headerSub}
        </span>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {!modalOpen ? (
          <FakeMouseCursor
            phase={cursorPhase}
            headerLeft={198}
            headerTop={20}
            awayLeft={300}
            awayTop={100}
          />
        ) : null}

        {/* Schedule stays mounted — picker overlays like real ROS */}
        <div className="flex shrink-0 border-2 border-slate-600 bg-slate-900">
          <div className="w-10 flex-shrink-0 border-r-2 border-slate-600">
            <div className="flex h-11 items-center justify-center border-b-[3px] border-slate-600 bg-slate-700">
              <span className="text-xs font-bold text-white">#</span>
            </div>
          </div>
          <div
            className="flex h-11 w-32 flex-shrink-0 items-center justify-center border-b-[3px] border-slate-600 bg-slate-700"
            style={{ borderRight: '6px solid #475569' }}
          >
            <span className="text-sm font-bold text-white">CUE</span>
          </div>
          <button
            type="button"
            onClick={onHeaderClick}
            className={`flex h-11 w-[8.25rem] flex-shrink-0 flex-col items-center justify-center border-b-[3px] border-slate-600 transition-colors ${
              pulse ? 'bg-sky-700/60' : 'bg-slate-700 hover:bg-slate-600'
            }`}
            style={{ borderRight: '6px solid #475569' }}
            title="Start column view"
          >
            <span className="inline-flex items-center gap-0.5 text-sm font-bold text-white">
              Start
              <span className="text-base font-bold leading-none text-sky-300" aria-hidden>
                ▾
              </span>
            </span>
            <span className="max-w-full truncate px-1 text-center text-[9px] leading-tight text-slate-400">
              {headerSub}
            </span>
          </button>
          <div className="flex h-11 min-w-0 flex-1 items-center justify-center border-b-[3px] border-r border-slate-600 bg-slate-700 px-2">
            <span className="truncate text-sm font-bold text-white">Program Type</span>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-x-2 border-b-2 border-slate-600">
          {START_GRID_ROWS.map((row) => (
            <div
              key={row.n}
              className="flex min-h-0 flex-1 border-b border-slate-600 bg-slate-800 last:border-b-0"
            >
              <div className="flex w-10 flex-shrink-0 flex-col items-center justify-center gap-0.5 border-r-2 border-slate-600">
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded bg-purple-600 text-[9px] font-bold text-white">
                  #
                </span>
                <span className="text-sm font-bold text-white">{row.n}</span>
              </div>
              <div className="w-32 flex-shrink-0" style={{ borderRight: '6px solid #475569' }}>
                <CueCellMock cue={row.cue} dense />
              </div>
              <div
                className="flex w-[8.25rem] flex-shrink-0 items-center justify-center"
                style={{ borderRight: '6px solid #475569' }}
              >
                <StartCellPreview row={row} detail={detail} clock={clock} />
              </div>
              <div className="flex min-w-0 flex-1 items-center border-r border-slate-600 px-2">
                <span
                  className={`inline-flex max-w-full truncate rounded px-2 py-1 text-[11px] font-semibold ${row.programClass}`}
                >
                  {row.program}
                </span>
              </div>
            </div>
          ))}
        </div>

        {modalOpen ? (
          <div
            className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 p-2"
            role="dialog"
            aria-modal="true"
            aria-label="Start column view"
            onClick={closeModal}
          >
            {startPicker}
          </div>
        ) : null}
      </div>
    </div>
  );
}

const SEGMENT_GRID_ROWS = [
  {
    n: 8,
    duration: ['0', '12', '0'] as const,
    name: 'Presentation: Regional Economic Outlook',
    shot: 'Podium',
  },
  {
    n: 9,
    duration: ['0', '25', '0'] as const,
    name: 'Panel I: Competing Globally: Why the Americas',
    shot: '4-Shot',
  },
  {
    n: 10,
    duration: ['0', '20', '0'] as const,
    name: 'Keynote: U.S. Foreign Policy Priorities in the Western Hemisphere',
    shot: 'Podium',
  },
  {
    n: 11,
    duration: ['0', '30', '0'] as const,
    name: 'Panel II: U.S. Government Resources for Financing and Investment',
    shot: '4-Shot',
  },
] as const;

function DurationFieldMock({ parts }: { parts: readonly [string, string, string] }) {
  return (
    <div className="flex items-center justify-center gap-0.5 px-1">
      {parts.map((part, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <span className="text-[10px] font-bold text-slate-400">:</span> : null}
          <span className="inline-flex h-7 min-w-[1.6rem] items-center justify-center rounded border border-slate-600 bg-slate-700 px-1 font-mono text-[11px] font-semibold text-white">
            {part}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}

function VisualSegment() {
  const [mode, setMode] = useState<SegmentNameDisplayMode>('single');
  const [pulse, setPulse] = useState(false);
  const [cursorPhase, setCursorPhase] = useState<FakeCursorPhase>('away');
  const [demoKey, setDemoKey] = useState(0);
  const pauseDemoRef = useRef(false);

  const modeLabel = segmentNameDisplayModeLabel(mode);

  const applyClick = () => {
    setPulse(true);
    window.setTimeout(() => setPulse(false), 220);
    setMode((m) => cycleSegmentNameDisplayMode(m));
  };

  useEffect(() => {
    const timers: number[] = [];
    const schedule = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };

    const runLoop = () => {
      if (pauseDemoRef.current) return;
      setCursorPhase('away');
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('arrow');
      }, 400);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
      }, 1100);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('press');
        applyClick();
      }, 1650);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
      }, 1900);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('away');
      }, 2400);
      // Hold so multi-line wrap is readable before the next toggle
      schedule(() => {
        if (!pauseDemoRef.current) runLoop();
      }, 4200);
    };

    runLoop();
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [demoKey]);

  const onHeaderClick = () => {
    pauseDemoRef.current = true;
    setCursorPhase('hand');
    window.setTimeout(() => {
      setCursorPhase('press');
      applyClick();
    }, 80);
    window.setTimeout(() => setCursorPhase('away'), 320);
    window.setTimeout(() => {
      pauseDemoRef.current = false;
      setDemoKey((k) => k + 1);
    }, 2200);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border-2 border-slate-600 bg-slate-900">
      <div className="shrink-0 border-b border-slate-700 bg-slate-800/90 px-3 py-2 text-[11px] text-slate-400">
        Arrow → hand → click <span className="font-semibold text-sky-300">Segment Name ▾</span>
        <span className="ml-2 rounded bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
          {modeLabel}
        </span>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <FakeMouseCursor
          phase={cursorPhase}
          headerLeft={210}
          headerTop={22}
          awayLeft={320}
          awayTop={120}
        />

        <div className="flex shrink-0 border-2 border-slate-600 bg-slate-900">
          <div className="w-10 flex-shrink-0 border-r border-slate-600">
            <div className="flex h-12 items-center justify-center border-b-[3px] border-slate-600 bg-slate-700">
              <span className="text-xs font-bold text-white">#</span>
            </div>
          </div>
          <div className="flex h-12 w-[6.75rem] flex-shrink-0 items-center justify-center border-b-[3px] border-r border-slate-600 bg-slate-700">
            <span className="text-sm font-bold text-white">Duration</span>
          </div>
          <button
            type="button"
            onClick={onHeaderClick}
            className={`flex h-12 min-w-0 flex-1 flex-col items-start justify-center border-b-[3px] border-r border-slate-600 px-3 text-left transition-colors ${
              pulse ? 'bg-sky-700/60' : 'bg-slate-700 hover:bg-slate-600'
            }`}
            title={`Segment: ${modeLabel}`}
          >
            <span className="inline-flex items-center gap-1 text-sm font-bold text-white">
              Segment Name
              <span className="text-base font-bold leading-none text-sky-300" aria-hidden>
                ▾
              </span>
            </span>
            <span className="text-[10px] leading-tight text-slate-400">{modeLabel}</span>
          </button>
          <div className="flex h-12 w-[7.5rem] flex-shrink-0 items-center justify-center border-b-[3px] border-r border-slate-600 bg-slate-700 px-2">
            <span className="truncate text-sm font-bold text-white">Shot Type</span>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-x-2 border-b-2 border-slate-600">
          {SEGMENT_GRID_ROWS.map((row) => (
            <div
              key={row.n}
              className={`flex min-h-0 flex-1 border-b border-slate-600 bg-slate-800/80 last:border-b-0 ${
                mode === 'wrap' ? 'items-stretch' : 'items-center'
              }`}
            >
              <div className="flex w-10 flex-shrink-0 flex-col items-center justify-center gap-0.5 border-r border-slate-600">
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded bg-purple-600 text-[9px] font-bold text-white">
                  #
                </span>
                <span className="text-sm font-bold text-white">{row.n}</span>
              </div>
              <div className="flex w-[6.75rem] flex-shrink-0 items-center justify-center self-stretch border-r border-slate-600">
                <DurationFieldMock parts={row.duration} />
              </div>
              <div
                className={`flex min-w-0 flex-1 self-stretch border-r border-slate-600 px-3 py-2 ${
                  mode === 'wrap' ? 'items-stretch' : 'items-center'
                }`}
              >
                <div
                  className={`w-full min-w-0 rounded border border-slate-600 bg-slate-700 px-3 py-2 text-left text-[13px] text-white transition-all duration-300 sm:text-sm ${
                    mode === 'wrap'
                      ? 'min-h-[2.75rem] whitespace-normal break-words leading-snug'
                      : 'truncate whitespace-nowrap leading-normal'
                  }`}
                >
                  {row.name}
                </div>
              </div>
              <div className="flex w-[7.5rem] flex-shrink-0 items-center self-stretch border-r border-slate-600 px-2 py-2">
                <div className="flex w-full items-center justify-between gap-1 rounded border border-slate-500 bg-slate-700 px-2.5 py-2 text-[12px] text-white">
                  <span className="truncate">{row.shot}</span>
                  <span className="text-[10px] text-slate-400" aria-hidden>
                    ▾
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PhoneChrome({
  children,
  eyebrow,
}: {
  children: React.ReactNode;
  eyebrow: string;
}) {
  return (
    <div className="flex aspect-[9/19] h-auto max-h-full w-[10.25rem] shrink-0 flex-col self-center overflow-hidden rounded-[1.4rem] border-2 border-slate-500 bg-zinc-950 shadow-[inset_0_0_0_2px_rgba(15,23,42,0.9)]">
      <div className="flex shrink-0 items-center justify-center border-b border-zinc-800 bg-zinc-900 px-2 py-1">
        <span className="h-1 w-7 rounded-full bg-zinc-700" />
      </div>
      <div className="min-h-0 flex-1 overflow-hidden px-2.5 py-2">
        <p className="mb-1.5 text-[8px] font-semibold uppercase tracking-[0.18em] text-sky-300/80">
          {eyebrow}
        </p>
        {children}
      </div>
      <div className="flex shrink-0 justify-center border-t border-zinc-800 py-1">
        <span className="h-1 w-9 rounded-full bg-zinc-700" />
      </div>
    </div>
  );
}

const QA_DEMO_QUESTIONS = [
  {
    id: 'q1',
    body: 'How will nearshoring change capital allocation across the Americas?',
    author: 'Jordan Lee',
    when: '2:14:08 PM',
  },
  {
    id: 'q2',
    body: 'What should operators watch in FX policy this quarter?',
    author: 'Anonymous',
    when: '2:14:41 PM',
  },
] as const;

function VisualQa() {
  const [typed, setTyped] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [pendingExtra, setPendingExtra] = useState(false);
  const [approvedId, setApprovedId] = useState<string | null>(null);
  const [cursorPhase, setCursorPhase] = useState<FakeCursorPhase>('away');
  const [pulseApprove, setPulseApprove] = useState(false);
  const [demoKey, setDemoKey] = useState(0);
  const [cursorTarget, setCursorTarget] = useState({ left: 40, top: 180 });
  const panelRef = useRef<HTMLDivElement>(null);
  const approveBtnRef = useRef<HTMLSpanElement>(null);

  const fullQuestion = 'Will tariff policy slow cross-border investment?';

  useLayoutEffect(() => {
    if (!pendingExtra || approvedId === 'q-new') return;
    const measure = () => {
      const pos = measureCursorTarget(panelRef.current, approveBtnRef.current);
      if (pos) setCursorTarget(pos);
    };
    measure();
    const id = window.requestAnimationFrame(measure);
    return () => window.cancelAnimationFrame(id);
  }, [pendingExtra, approvedId, demoKey]);

  useEffect(() => {
    const timers: number[] = [];
    const schedule = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };

    setTyped('');
    setSubmitted(false);
    setPendingExtra(false);
    setApprovedId(null);
    setCursorPhase('away');
    setPulseApprove(false);

    // Audience types on mobile
    let i = 0;
    const typeNext = () => {
      i += 1;
      setTyped(fullQuestion.slice(0, i));
      if (i < fullQuestion.length) schedule(typeNext, 28);
    };
    schedule(typeNext, 400);
    schedule(() => setSubmitted(true), 400 + fullQuestion.length * 28 + 350);
    schedule(() => {
      setPendingExtra(true);
      setSubmitted(false);
      setTyped('');
    }, 400 + fullQuestion.length * 28 + 900);

    // Mod cursor approves the new question (after layout has the Approve button)
    schedule(() => {
      const pos = measureCursorTarget(panelRef.current, approveBtnRef.current);
      if (pos) setCursorTarget(pos);
      setCursorPhase('arrow');
    }, 400 + fullQuestion.length * 28 + 1400);
    schedule(() => setCursorPhase('hand'), 400 + fullQuestion.length * 28 + 2000);
    schedule(() => {
      setCursorPhase('press');
      setPulseApprove(true);
      setApprovedId('q-new');
    }, 400 + fullQuestion.length * 28 + 2500);
    schedule(() => {
      setCursorPhase('away');
      setPulseApprove(false);
    }, 400 + fullQuestion.length * 28 + 2900);
    schedule(() => setDemoKey((k) => k + 1), 400 + fullQuestion.length * 28 + 5400);

    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [demoKey]);

  const liveQuestions = [
    ...(pendingExtra
      ? [
          {
            id: 'q-new',
            body: fullQuestion,
            author: 'Sam Rivera',
            when: '2:15:02 PM',
            status: approvedId === 'q-new' ? 'approved' : 'pending',
          },
        ]
      : []),
    // Keep one prior card so Approve on the new question stays on-screen for the cursor
    {
      ...QA_DEMO_QUESTIONS[0],
      status: 'pending' as const,
    },
  ];

  const pendingCount = liveQuestions.filter((q) => q.status === 'pending').length;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border-2 border-slate-600 bg-slate-900">
      <div className="shrink-0 border-b border-slate-700 bg-slate-800/90 px-3 py-2 text-[11px] text-slate-400">
        Audience submits on mobile → <span className="font-semibold text-fuchsia-300">Active Mod</span>{' '}
        approves
      </div>

      <div className="relative flex min-h-0 flex-1 items-center gap-2 overflow-hidden p-2">
        {/* Management / Active Mod */}
        <div
          ref={panelRef}
          className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-950/80"
        >
          <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-800 px-3 py-2">
            <div>
              <p className="text-[9px] font-semibold uppercase tracking-wide text-fuchsia-300/90">
                Web Q&amp;A · Active Mod
              </p>
              <p className="text-sm font-bold text-white">Americas Summit · Day 1</p>
              <p className="text-[10px] text-slate-400">
                Submissions: <span className="font-semibold text-emerald-300">OPEN</span> · in Q&amp;A
                cue
              </p>
            </div>
            <div className="rounded-lg border border-emerald-600/40 bg-emerald-950/40 px-2 py-1 text-right">
              <p className="text-[9px] uppercase tracking-wide text-slate-400">Pending</p>
              <p className="text-lg font-bold tabular-nums text-amber-200">{pendingCount}</p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-slate-800 px-2 py-1.5">
            {['Pending', 'Approved', 'Queued', 'All'].map((tab, i) => (
              <span
                key={tab}
                className={`rounded-full border px-2 py-0.5 text-[10px] ${
                  i === 0
                    ? 'border-fuchsia-500 bg-fuchsia-700/40 text-white'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                {tab}
                {i === 0 ? (
                  <span className="ml-1 tabular-nums text-slate-300">{pendingCount}</span>
                ) : null}
              </span>
            ))}
          </div>

          <ul className="min-h-0 flex-1 space-y-2 overflow-hidden px-2 py-2">
            {liveQuestions.map((q) => (
              <li
                key={q.id}
                className={`rounded-xl border px-2.5 py-2 transition-all duration-300 ${
                  q.status === 'approved'
                    ? 'border-emerald-600/40 bg-emerald-950/25'
                    : 'border-slate-700 bg-slate-900/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-[11px] leading-snug text-white">{q.body}</p>
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                      q.status === 'approved'
                        ? 'border-emerald-500/50 bg-emerald-600/30 text-emerald-100'
                        : 'border-amber-500/50 bg-amber-600/30 text-amber-100'
                    }`}
                  >
                    {q.status}
                  </span>
                </div>
                <p className="mt-1 text-[9px] text-slate-400">
                  <span className="text-slate-300">{q.author}</span>
                  <span className="mx-1 text-slate-600">·</span>
                  {q.when}
                </p>
                {q.status === 'pending' ? (
                  <div className="relative mt-1.5 flex gap-1">
                    <span
                      ref={q.id === 'q-new' ? approveBtnRef : undefined}
                      className={`rounded bg-emerald-700 px-2 py-0.5 text-[9px] font-semibold text-white ${
                        pulseApprove && q.id === 'q-new' ? 'ring-2 ring-sky-300/80' : ''
                      }`}
                    >
                      Approve
                    </span>
                    <span className="rounded bg-fuchsia-700 px-2 py-0.5 text-[9px] font-semibold text-white">
                      Queue
                    </span>
                    <span className="rounded bg-sky-700 px-2 py-0.5 text-[9px] font-semibold text-white">
                      Answered
                    </span>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>

          <FakeMouseCursor
            phase={cursorPhase}
            headerLeft={cursorTarget.left}
            headerTop={cursorTarget.top}
            awayLeft={220}
            awayTop={36}
          />
        </div>

        {/* Mobile engagement */}
        <PhoneChrome eyebrow="Event engagement">
          <div className="mb-1.5 flex gap-1">
            <span className="rounded-full bg-violet-600/80 px-2 py-0.5 text-[9px] font-semibold text-white">
              Q&amp;A
            </span>
            <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-[9px] text-zinc-500">
              Poll
            </span>
          </div>
          <p className="mb-1 text-[12px] font-semibold text-white">Ask a question</p>
          {submitted ? (
            <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/40 px-2 py-2 text-[10px] text-emerald-100">
              Thanks — your question was received.
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-[10px] text-zinc-500">
                Sam Rivera
              </div>
              <div className="min-h-[4.5rem] rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-[10px] leading-snug text-zinc-100">
                {typed}
                <span className="ml-px inline-block h-3 w-px animate-pulse bg-violet-400 align-middle" />
              </div>
              <div
                className={`rounded-lg py-1.5 text-center text-[10px] font-semibold text-white ${
                  typed.length > 8 ? 'bg-violet-600' : 'bg-violet-600/40'
                }`}
              >
                Submit question
              </div>
            </div>
          )}
          <p className="mt-2 text-[8px] leading-snug text-zinc-500">
            Cue 12 · Keynote — opens with the loaded Q&amp;A cue
          </p>
        </PhoneChrome>
      </div>
    </div>
  );
}

const POLL_OPTIONS = [
  { id: 'a', label: 'Great Hall', color: '#38bdf8', base: 18 },
  { id: 'b', label: 'Studio B', color: '#a78bfa', base: 9 },
  { id: 'c', label: 'Overflow', color: '#34d399', base: 4 },
] as const;

function VisualPolls() {
  const [selected, setSelected] = useState<string | null>(null);
  const [voted, setVoted] = useState(false);
  const [votes, setVotes] = useState(() => POLL_OPTIONS.map((o) => o.base));
  const [onAir, setOnAir] = useState(false);
  const [cursorPhase, setCursorPhase] = useState<FakeCursorPhase>('away');
  const [demoKey, setDemoKey] = useState(0);
  const [cursorTarget, setCursorTarget] = useState({ left: 280, top: 28 });
  const panelRef = useRef<HTMLDivElement>(null);
  const animateBtnRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const pos = measureCursorTarget(panelRef.current, animateBtnRef.current);
      if (pos) setCursorTarget(pos);
    };
    measure();
    const id = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener('resize', measure);
    };
  }, [demoKey, onAir]);

  useEffect(() => {
    const timers: number[] = [];
    const schedule = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };

    setSelected(null);
    setVoted(false);
    setVotes(POLL_OPTIONS.map((o) => o.base));
    setOnAir(false);
    setCursorPhase('away');

    // Audience picks on phone
    schedule(() => setSelected('a'), 700);
    schedule(() => setVoted(true), 1400);
    schedule(() => {
      setVotes([24, 9, 4]);
    }, 1600);

    // Control: Animate ON — remeasure then move cursor onto the button
    schedule(() => {
      const pos = measureCursorTarget(panelRef.current, animateBtnRef.current);
      if (pos) setCursorTarget(pos);
      setCursorPhase('arrow');
    }, 2200);
    schedule(() => setCursorPhase('hand'), 2800);
    schedule(() => {
      setCursorPhase('press');
      setOnAir(true);
    }, 3300);
    schedule(() => setCursorPhase('away'), 3650);
    schedule(() => setDemoKey((k) => k + 1), 6200);

    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [demoKey]);

  const total = votes.reduce((a, b) => a + b, 0) || 1;
  const received = total;
  const counted = total;
  const inbox = voted && !onAir ? 1 : 0;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border-2 border-slate-600 bg-slate-900">
      <div className="shrink-0 border-b border-slate-700 bg-slate-800/90 px-3 py-2 text-[11px] text-slate-400">
        Mobile vote → <span className="font-semibold text-violet-300">Poll Control</span> counts &amp;
        Animate ON
      </div>

      <div className="relative flex min-h-0 flex-1 items-center gap-2 overflow-hidden p-2">
        {/* Broadcast control */}
        <div
          ref={panelRef}
          className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-950/80"
        >
          <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-800 px-3 py-2">
            <div className="min-w-0">
              <p className="text-[9px] font-semibold uppercase tracking-wide text-violet-300/90">
                Web Polls · Broadcast control
              </p>
              <p className="text-[10px] uppercase tracking-wide text-slate-500">
                single · voting OPEN
              </p>
              <p className="truncate text-sm font-semibold text-white">
                Which breakout are you joining after lunch?
              </p>
            </div>
            <button
              ref={animateBtnRef}
              type="button"
              className={`min-w-[5.5rem] shrink-0 rounded-xl border px-3 py-2 text-[11px] font-bold tracking-wide transition-all duration-300 ${
                onAir
                  ? 'border-emerald-300 bg-emerald-500 text-emerald-950 shadow-[0_0_18px_rgba(16,185,129,0.4)]'
                  : 'border-slate-600 bg-slate-950 text-slate-200'
              }`}
            >
              {onAir ? 'ON AIR · Off' : 'Animate ON'}
            </button>
          </div>

          <div className="grid shrink-0 grid-cols-3 gap-1.5 border-b border-slate-800 px-2 py-2">
            {[
              { label: 'Received', value: received },
              { label: 'Counted', value: counted },
              { label: 'Inbox', value: inbox, accent: true },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
              >
                <p className="text-[8px] uppercase tracking-wide text-slate-500">{stat.label}</p>
                <p
                  className={`text-lg font-semibold tabular-nums transition-all duration-500 ${
                    stat.accent ? 'text-amber-200' : 'text-white'
                  }`}
                >
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          <div className="min-h-0 flex-1 space-y-2.5 overflow-hidden px-3 py-2.5">
            <div className="mb-1 flex items-center justify-between text-[10px]">
              <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-semibold text-cyan-300">
                hasPoll · cue 042
              </span>
              <span className="text-slate-500">Stage / L3 / PiP follow On Air</span>
            </div>
            {POLL_OPTIONS.map((opt, i) => {
              const pct = Math.round((votes[i] / total) * 100);
              return (
                <div key={opt.id}>
                  <div className="mb-0.5 flex justify-between text-[11px] text-slate-300">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ background: opt.color }}
                      />
                      {opt.label}
                    </span>
                    <span className="tabular-nums text-slate-400">
                      {votes[i]} · {pct}%
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full transition-[width] duration-700 ease-out"
                      style={{
                        width: onAir || voted ? `${pct}%` : '8%',
                        background: opt.color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <FakeMouseCursor
            phase={cursorPhase}
            headerLeft={cursorTarget.left}
            headerTop={cursorTarget.top}
            awayLeft={160}
            awayTop={140}
          />
        </div>

        {/* Mobile vote */}
        <PhoneChrome eyebrow="Live poll">
          <p className="mb-2 text-[12px] font-bold leading-snug text-white">
            Which breakout are you joining after lunch?
          </p>
          {voted ? (
            <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/40 px-2 py-3 text-center text-[10px] text-emerald-100">
              Thanks — your vote was received.
            </div>
          ) : (
            <div className="space-y-1.5">
              {POLL_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`flex w-full items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[10px] transition-colors ${
                    selected === opt.id
                      ? 'border-sky-500 bg-sky-950/50 text-white'
                      : 'border-zinc-700 bg-zinc-950/80 text-zinc-300'
                  }`}
                >
                  <span
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ background: opt.color }}
                  />
                  {opt.label}
                </button>
              ))}
              <div
                className={`mt-1 rounded-lg py-1.5 text-center text-[10px] font-semibold text-white ${
                  selected ? 'bg-sky-600' : 'bg-sky-600/35'
                }`}
              >
                Submit vote
              </div>
            </div>
          )}
        </PhoneChrome>
      </div>
    </div>
  );
}

type RowActionPhase =
  | 'idle'
  | 'openMenu'
  | 'pickShowBreak'
  | 'showBreakResult'
  | 'openMenu2'
  | 'pickOtherRoom'
  | 'otherRoomResult'
  | 'openMenu3'
  | 'pickTimedMarker'
  | 'timedMarkerResult';

type DemoRowKind = 'normal' | 'showBreak' | 'timedMarker';

type DemoRow = {
  id: string;
  n: number;
  cue: string;
  start: string;
  segment: string;
  program: string;
  programClass: string;
  kind: DemoRowKind;
  otherRoom?: string | null;
  markerMode?: 'absolute' | 'offset';
  activeHash?: boolean;
  highlight?: boolean;
};

const ROW_ACTION_MENU: Array<{
  key: 'showBreak' | 'timedMarker' | 'otherRoom' | 'other';
  icon: string;
  label: string;
  tone?: string;
}> = [
  { key: 'other', icon: '↕', label: 'Move to Row' },
  { key: 'other', icon: '⧉', label: 'Duplicate Row' },
  { key: 'other', icon: '⏱', label: 'Add Delay Block' },
  { key: 'showBreak', icon: '⏸', label: 'Add Show Break', tone: 'text-cyan-100' },
  { key: 'otherRoom', icon: '🚪', label: 'Other Room…' },
  { key: 'timedMarker', icon: '◇', label: 'Add Timed Marker', tone: 'text-sky-100' },
];

const BASE_DEMO_ROWS: DemoRow[] = [
  {
    id: 'r1',
    n: 16,
    cue: '15',
    start: '3:30 PM',
    segment: 'Sponsor walkthrough',
    program: 'Transition',
    programClass: 'bg-slate-600',
    kind: 'normal',
  },
  {
    id: 'r2',
    n: 17,
    cue: '16',
    start: '3:45 PM',
    segment: 'Keynote: Opening',
    program: 'Keynote',
    programClass: 'bg-blue-700',
    kind: 'normal',
  },
  {
    id: 'r3',
    n: 18,
    cue: '17',
    start: '4:30 PM',
    segment: 'Break F&B / B2B',
    program: 'Break',
    programClass: 'bg-pink-700',
    kind: 'normal',
    activeHash: true,
  },
  {
    id: 'r4',
    n: 19,
    cue: '18',
    start: '4:50 PM',
    segment: 'Afternoon panel',
    program: 'Panel',
    programClass: 'bg-teal-700',
    kind: 'normal',
  },
  {
    id: 'r5',
    n: 20,
    cue: '19',
    start: '5:30 PM',
    segment: 'Satellite Q&A',
    program: 'Q&A',
    programClass: 'bg-amber-700',
    kind: 'normal',
  },
  {
    id: 'r6',
    n: 21,
    cue: '20',
    start: '5:50 PM',
    segment: 'Closing remarks',
    program: 'Remarks',
    programClass: 'bg-violet-700',
    kind: 'normal',
  },
];

function applyShowBreak(rows: DemoRow[]) {
  const insertAt = rows.findIndex((r) => r.id === 'r3') + 1;
  rows.splice(insertAt, 0, {
    id: 'sb',
    n: 19,
    cue: '—',
    start: '—',
    segment: 'Show Break · Afternoon',
    program: 'Show Break',
    programClass: 'bg-cyan-800',
    kind: 'showBreak',
  });
  rows.forEach((r) => {
    if (r.id === 'r4') {
      r.n = 20;
      r.start = '6:00 PM';
    } else if (r.id === 'r5') {
      r.n = 21;
      r.start = '6:40 PM';
    } else if (r.id === 'r6') {
      r.n = 22;
      r.start = '7:00 PM';
    }
  });
}

function applyTimedMarker(rows: DemoRow[]) {
  const keynoteIdx = rows.findIndex((r) => r.id === 'r2');
  rows.splice(keynoteIdx + 1, 0, {
    id: 'tm',
    n: 18,
    cue: '↳',
    start: '4:10 PM',
    segment: 'Doors / house lights cue',
    program: 'Marker',
    programClass: 'bg-sky-800',
    kind: 'timedMarker',
    markerMode: 'absolute',
  });
  let n = 16;
  rows.forEach((r) => {
    r.n = n++;
  });
}

function buildDemoRows(phase: RowActionPhase): DemoRow[] {
  const rows = BASE_DEMO_ROWS.map((r) => ({ ...r }));

  const markActive = (id: string) => {
    rows.forEach((r) => {
      r.activeHash = r.id === id;
      r.highlight = false;
    });
  };

  if (phase === 'idle' || phase === 'openMenu' || phase === 'pickShowBreak') {
    markActive('r3');
    return rows;
  }

  // After Show Break exists for every later beat
  applyShowBreak(rows);

  if (phase === 'showBreakResult') {
    markActive('r3');
    const sb = rows.find((r) => r.id === 'sb');
    const next = rows.find((r) => r.id === 'r4');
    if (sb) sb.highlight = true;
    if (next) next.highlight = true;
    return rows;
  }

  // Other Room beat (before Timed Marker) — use Afternoon panel so it stays on-screen
  if (phase === 'openMenu2' || phase === 'pickOtherRoom' || phase === 'otherRoomResult') {
    markActive('r4');
    const panel = rows.find((r) => r.id === 'r4');
    if (panel && phase === 'otherRoomResult') {
      panel.otherRoom = 'Studio B';
      panel.highlight = true;
    }
    return rows;
  }

  // Timed Marker last — keep Other Room tag visible too
  {
    const panel = rows.find((r) => r.id === 'r4');
    if (panel) panel.otherRoom = 'Studio B';

    if (phase === 'openMenu3' || phase === 'pickTimedMarker') {
      markActive('r2');
      return rows;
    }

    applyTimedMarker(rows);
    markActive('r2');
    const tm = rows.find((r) => r.id === 'tm');
    if (tm) tm.highlight = true;
    return rows;
  }
}

function rowActionCaption(phase: RowActionPhase): string {
  switch (phase) {
    case 'idle':
      return 'Purple # on a row opens actions';
    case 'openMenu':
    case 'openMenu2':
    case 'openMenu3':
      return 'Row actions menu';
    case 'pickShowBreak':
      return 'Add Show Break — new session clock';
    case 'showBreakResult':
      return 'Show Break inserted · session resumes 6:00 PM';
    case 'pickOtherRoom':
      return 'Other Room… — same cue, different room';
    case 'otherRoomResult':
      return 'Afternoon panel tagged Studio B';
    case 'pickTimedMarker':
      return 'Add Timed Marker — time pin, no duration';
    case 'timedMarkerResult':
      return 'Marker under Keynote · absolute 4:10 PM';
    default:
      return '';
  }
}

function VisualRowActions() {
  const [phase, setPhase] = useState<RowActionPhase>('idle');
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuHighlight, setMenuHighlight] = useState<
    'showBreak' | 'timedMarker' | 'otherRoom' | null
  >(null);
  const [cursorPhase, setCursorPhase] = useState<FakeCursorPhase>('away');
  const [demoKey, setDemoKey] = useState(0);
  const pauseDemoRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const hashBtnRef = useRef<HTMLButtonElement>(null);
  const menuItemRef = useRef<HTMLDivElement>(null);
  const [cursorTarget, setCursorTarget] = useState({ left: 18, top: 96 });

  const rows = useMemo(() => buildDemoRows(phase), [phase]);
  const menuFocusKey =
    menuHighlight ??
    (phase === 'pickShowBreak'
      ? 'showBreak'
      : phase === 'pickTimedMarker'
        ? 'timedMarker'
        : phase === 'pickOtherRoom'
          ? 'otherRoom'
          : null);

  useLayoutEffect(() => {
    const target =
      menuOpen && menuItemRef.current ? menuItemRef.current : hashBtnRef.current;
    const next = measureCursorTarget(stageRef.current, target);
    if (next) setCursorTarget(next);
  }, [phase, menuOpen, menuFocusKey, demoKey, rows.length]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector<HTMLElement>('[data-kitk-focus="1"]');
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [phase, rows.length]);

  useEffect(() => {
    const timers: number[] = [];
    const schedule = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };

    const resetVisual = () => {
      setPhase('idle');
      setMenuOpen(false);
      setMenuHighlight(null);
      setCursorPhase('away');
    };

    const runLoop = () => {
      if (pauseDemoRef.current) return;
      resetVisual();

      // 1) Approach # on Break row
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('arrow');
      }, 600);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
      }, 1400);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('press');
        setMenuOpen(true);
        setPhase('openMenu');
      }, 2200);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
      }, 2500);

      // 2) Show Break pick + result
      schedule(() => {
        if (pauseDemoRef.current) return;
        setMenuHighlight('showBreak');
        setPhase('pickShowBreak');
      }, 3400);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('press');
      }, 4800);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
        setMenuOpen(false);
        setMenuHighlight(null);
        setPhase('showBreakResult');
      }, 5200);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('away');
      }, 7800);

      // 3) Other Room on Afternoon panel (stays fully on-screen)
      schedule(() => {
        if (pauseDemoRef.current) return;
        setPhase('openMenu2');
        setCursorPhase('arrow');
      }, 9000);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
      }, 9800);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('press');
        setMenuOpen(true);
      }, 10600);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
        setMenuHighlight('otherRoom');
        setPhase('pickOtherRoom');
      }, 11800);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('press');
      }, 13600);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
        setMenuOpen(false);
        setMenuHighlight(null);
        setPhase('otherRoomResult');
      }, 14000);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('away');
      }, 17500);

      // 4) Timed Marker last — under Keynote
      schedule(() => {
        if (pauseDemoRef.current) return;
        setPhase('openMenu3');
        setCursorPhase('arrow');
      }, 18800);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
      }, 19600);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('press');
        setMenuOpen(true);
      }, 20400);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
        setMenuHighlight('timedMarker');
        setPhase('pickTimedMarker');
      }, 21600);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('press');
      }, 23400);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('hand');
        setMenuOpen(false);
        setMenuHighlight(null);
        setPhase('timedMarkerResult');
      }, 23800);
      schedule(() => {
        if (pauseDemoRef.current) return;
        setCursorPhase('away');
      }, 27500);
      schedule(() => {
        if (!pauseDemoRef.current) runLoop();
      }, 29500);
    };

    runLoop();
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [demoKey]);

  const onUserClick = () => {
    pauseDemoRef.current = true;
    setPhase('idle');
    setMenuOpen(false);
    setMenuHighlight(null);
    setCursorPhase('away');
    window.setTimeout(() => {
      pauseDemoRef.current = false;
      setDemoKey((k) => k + 1);
    }, 500);
  };

  const sideCards: Array<{
    id: 'showBreak' | 'otherRoom' | 'timedMarker';
    icon: string;
    title: string;
    blurb: string;
    on: boolean;
  }> = [
    {
      id: 'showBreak',
      icon: '⏸',
      title: 'Show Break',
      blurb: 'No duration. Sets Session starts so the next block begins on a fresh clock.',
      on: phase === 'pickShowBreak' || phase === 'showBreakResult',
    },
    {
      id: 'otherRoom',
      icon: '🚪',
      title: 'Other Room',
      blurb: 'Same cue stays on the main timeline — amber tag shows it runs in a different room (not a breakout).',
      on: phase === 'pickOtherRoom' || phase === 'otherRoomResult',
    },
    {
      id: 'timedMarker',
      icon: '◇',
      title: 'Timed Marker',
      blurb: 'Indents under a cue with no duration. Absolute = fixed clock; Offset slides with overtime.',
      on: phase === 'pickTimedMarker' || phase === 'timedMarkerResult',
    },
  ];

  const activeHashId = rows.find((r) => r.activeHash)?.id;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border-2 border-slate-600 bg-slate-900">
      <div className="shrink-0 border-b border-slate-700 bg-slate-800/90 px-3 py-2 text-[11px] text-slate-400">
        Purple <span className="font-semibold text-purple-300">#</span> → pick an action → see it land
        <span className="ml-2 rounded bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
          {rowActionCaption(phase)}
        </span>
      </div>

      <div ref={stageRef} className="relative flex min-h-0 flex-1 overflow-hidden">
        <FakeMouseCursor
          phase={cursorPhase}
          headerLeft={cursorTarget.left}
          headerTop={cursorTarget.top}
          awayLeft={150}
          awayTop={150}
        />

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Header */}
          <div className="flex shrink-0 border-b-[3px] border-slate-600 bg-slate-700">
            <div className="flex w-10 flex-shrink-0 items-center justify-center border-r-2 border-slate-600">
              <span className="text-[10px] font-bold text-white">#</span>
            </div>
            <div className="flex min-w-0 flex-1 items-center gap-2 px-2 text-[10px] font-bold text-white">
              <span className="w-10">CUE</span>
              <span className="w-16">Start</span>
              <span className="min-w-0 flex-1">Segment</span>
              <span className="w-[4.5rem] text-right">Type</span>
            </div>
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden">
            <div ref={listRef} className="absolute inset-0 overflow-y-auto">
              {rows.map((row) => {
                const isHashTarget = row.id === activeHashId;
                const focusRow = row.highlight || (isHashTarget && menuOpen);
                const rowH =
                  row.kind === 'showBreak'
                    ? 'min-h-[3.35rem]'
                    : row.otherRoom
                      ? 'min-h-[3.5rem]'
                      : row.kind === 'timedMarker'
                        ? 'min-h-[2.85rem]'
                        : 'min-h-[2.85rem]';

                return (
                  <div
                    key={row.id}
                    data-kitk-focus={focusRow || isHashTarget ? '1' : undefined}
                    className={`flex border-b border-slate-600 transition-colors ${rowH} ${
                      row.highlight
                        ? 'bg-sky-950/35 ring-1 ring-inset ring-sky-400/40'
                        : row.kind === 'showBreak'
                          ? 'bg-cyan-950/40'
                          : row.kind === 'timedMarker'
                            ? 'bg-slate-900/80'
                            : isHashTarget && menuOpen
                              ? 'bg-slate-800/70'
                              : 'bg-slate-900'
                    }`}
                  >
                    <div className="flex w-10 flex-shrink-0 flex-col items-center justify-center gap-0.5 border-r-2 border-slate-600 py-1">
                      {isHashTarget ? (
                        <button
                          ref={hashBtnRef}
                          type="button"
                          onClick={onUserClick}
                          className={`flex h-4 w-4 items-center justify-center rounded text-[9px] font-bold text-white ${
                            menuOpen
                              ? 'bg-purple-500 ring-2 ring-purple-300/70'
                              : 'bg-purple-600 hover:bg-purple-500'
                          }`}
                        >
                          #
                        </button>
                      ) : (
                        <span className="flex h-4 w-4 items-center justify-center rounded bg-purple-600/35 text-[9px] font-bold text-white/60">
                          #
                        </span>
                      )}
                      <span
                        className={`font-bold tabular-nums ${
                          row.kind === 'timedMarker' ? 'text-[10px] text-slate-400' : 'text-xs text-white'
                        }`}
                      >
                        {row.n}
                      </span>
                    </div>

                    <div className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5">
                      {row.kind === 'showBreak' ? (
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 rounded-md border border-cyan-400/70 bg-cyan-950/80 px-2 py-1 text-[9px] font-semibold uppercase tracking-wide text-cyan-100">
                            Session starts
                            <span className="rounded border border-cyan-500/60 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold normal-case tracking-normal text-white">
                              18:00
                            </span>
                          </label>
                          <p className="min-w-0 flex-1 text-[10px] leading-snug text-cyan-50/90">
                            <span className="font-bold text-cyan-100">Show Break</span>
                            {' — '}
                            next cues restart at 6:00 PM (no duration).
                          </p>
                        </div>
                      ) : (
                        <>
                          <span
                            className={`w-10 shrink-0 font-mono text-[11px] font-bold ${
                              row.kind === 'timedMarker' ? 'text-sky-300' : 'text-amber-200'
                            }`}
                          >
                            {row.cue}
                          </span>
                          <span
                            className={`w-16 shrink-0 text-[11px] tabular-nums ${
                              phase === 'showBreakResult' && row.id === 'r4'
                                ? 'font-bold text-emerald-300'
                                : 'text-slate-200'
                            }`}
                          >
                            {row.start}
                          </span>
                          <div className="min-w-0 flex-1 overflow-visible">
                            {row.otherRoom ? (
                              <span className="mb-1 inline-flex items-center whitespace-nowrap rounded px-2 py-0.5 text-[10px] font-black uppercase tracking-wider bg-amber-500 text-slate-950 shadow-sm">
                                {row.otherRoom}
                              </span>
                            ) : null}
                            {row.kind === 'timedMarker' ? (
                              <span className="mb-0.5 inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-sky-700/80 text-sky-100">
                                ↳ Abs marker
                              </span>
                            ) : null}
                            <div
                              className={`truncate text-[11px] ${
                                row.kind === 'timedMarker'
                                  ? 'pl-2 text-slate-300'
                                  : 'font-medium text-white'
                              }`}
                            >
                              {row.segment}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold text-white ${row.programClass}`}
                          >
                            {row.program}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {menuOpen ? (
              <div
                className="absolute left-11 z-20 min-w-[176px] overflow-hidden rounded-lg border border-slate-600 bg-slate-700 shadow-xl"
                style={{
                  top: Math.max(
                    8,
                    (rows.findIndex((r) => r.activeHash) + 0.55) *
                      (rows.find((r) => r.activeHash)?.kind === 'showBreak' ? 52 : 46)
                  ),
                }}
              >
                {ROW_ACTION_MENU.map((item, idx) => {
                  const isFocus = menuFocusKey === item.key;
                  const dim = menuFocusKey != null && !isFocus;
                  return (
                    <div
                      key={`${item.label}-${idx}`}
                      ref={isFocus ? menuItemRef : undefined}
                      className={`flex items-center gap-2 px-3 py-1.5 text-left text-[11px] transition-colors ${
                        idx >= 3 ? 'border-t border-slate-600' : ''
                      } ${
                        isFocus
                          ? 'bg-sky-600/40 text-white ring-1 ring-inset ring-sky-400/50'
                          : dim
                            ? 'text-slate-500'
                            : item.tone || 'text-white'
                      }`}
                    >
                      <span className="w-4 text-center opacity-90">{item.icon}</span>
                      <span className="font-medium whitespace-nowrap">{item.label}</span>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex w-[15.5rem] flex-shrink-0 flex-col justify-center gap-2.5 border-l border-slate-700 bg-slate-900/95 p-3">
          {sideCards.map((card) => (
            <div
              key={card.id}
              className={`rounded-xl border px-3 py-3 transition-all duration-500 ${
                card.on
                  ? 'border-sky-500/70 bg-sky-950/55 opacity-100 shadow-[0_0_0_1px_rgba(56,189,248,0.28)]'
                  : 'border-slate-700 bg-slate-950/40 opacity-60'
              }`}
            >
              <div className="flex items-center gap-2 text-[13px] font-bold text-white">
                <span className="text-base leading-none">{card.icon}</span>
                {card.title}
              </div>
              <p className="mt-1.5 text-[12px] leading-snug text-slate-300">{card.blurb}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const SLIDES: Slide[] = [
  {
    id: 'intro',
    kicker: 'For your team',
    title: 'Keep in the Know',
    body: 'A short briefing so nobody misses a change that affects how you run the room.',
    Visual: VisualIntro,
  },
  {
    id: 'rows',
    kicker: '01 · Row numbers',
    title: 'Click # to resize or hide row numbers',
    body: 'The # ▾ header cycles normal → small → hidden so you can free space beside CUE when the grid is tight.',
    Visual: VisualRows,
  },
  {
    id: 'rowActions',
    kicker: '02 · Row actions',
    title: 'Purple # — Show Break, markers, other rooms',
    body: 'Watch each action land: Show Break resets the session clock, Other Room tags a cue for a different room, then Timed Marker pins a time under a cue.',
    Visual: VisualRowActions,
  },
  {
    id: 'start',
    kicker: '03 · Start',
    title: 'Start views: pick, don’t cycle',
    body: 'Click Start ▾ to open the layout picker — All three, Original + Over/Under, Est/Ran options, and h:mm / h:mm:ss.',
    Visual: VisualStart,
  },
  {
    id: 'segment',
    kicker: '04 · Segment',
    title: 'Segment Name: one line or wrap',
    body: 'Click the Segment Name header to toggle truncated single-line vs multi-line wrap that fills the column.',
    Visual: VisualSegment,
  },
  {
    id: 'qa',
    kicker: '05 · Q&A',
    title: 'Q&A from cue to audience',
    body: 'Plan Q&A on the cue, run it on the secondary timer, and take live questions from the engagement QR.',
    Visual: VisualQa,
  },
  {
    id: 'polls',
    kicker: '06 · Polling',
    title: 'Polls that stay cue-scoped',
    body: 'Check hasPoll, design in Web Polls Setup, then Open from Control when you want results on the surfaces.',
    Visual: VisualPolls,
  },
];

/**
 * Visual preview of the Event List “Keep in the Know” campaign modal.
 * Media frames are CSS mockups for now — swap for GIF/MP4 once design is locked.
 */
const KeepInTheKnowModal: React.FC<KeepInTheKnowModalProps> = ({
  open,
  onClose,
  preview = false,
  onConfirmComplete,
}) => {
  const [index, setIndex] = useState(0);
  const [earlyCloseWarn, setEarlyCloseWarn] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const slide = SLIDES[index];
  const isLast = index === SLIDES.length - 1;
  const progress = useMemo(() => ((index + 1) / SLIDES.length) * 100, [index]);

  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setEarlyCloseWarn(false);
    setConfirming(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (preview) onClose();
        else setEarlyCloseWarn(true);
      }
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(SLIDES.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    closeRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, preview]);

  const requestClose = () => {
    if (preview) {
      onClose();
      return;
    }
    setEarlyCloseWarn(true);
  };

  const finishConfirm = async () => {
    if (preview) {
      onClose();
      return;
    }
    if (confirming) return;
    setConfirming(true);
    try {
      await onConfirmComplete?.();
      onClose();
    } catch (err) {
      console.warn('[KeepInTheKnow] confirm failed:', err);
      setConfirming(false);
    }
  };

  if (!open || !slide) return null;
  const Visual = slide.Visual;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#020617]/75 p-3 backdrop-blur-[2px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kitk-title"
    >
      <div className="relative flex h-[min(92vh,900px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-600 bg-gradient-to-br from-slate-900 to-slate-800 shadow-2xl">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-700 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-blue-300">
              {slide.kicker}
            </div>
            <h2 id="kitk-title" className="mt-1 text-lg font-black tracking-tight text-white sm:text-xl">
              {slide.title}
            </h2>
            <p className="mt-1 line-clamp-2 max-w-2xl text-sm leading-snug text-slate-400">
              {slide.body}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={requestClose}
            className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-700 hover:text-white"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* flex-1 middle — never a fixed rem that pushes Next off-screen */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 py-3 sm:px-5">
          <div className="h-full min-h-0 overflow-hidden">
            <Visual key={slide.id} />
          </div>
        </div>

        <div className="shrink-0 border-t border-slate-700 px-4 py-3 sm:px-5">
          <div className="mb-2.5 h-1 overflow-hidden rounded-full bg-slate-700">
            <div
              className="h-full rounded-full bg-blue-600 transition-[width] duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-slate-500">
              {index + 1} / {SLIDES.length}
              {preview ? ' · design preview' : null}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIndex((i) => Math.max(0, i - 1))}
                disabled={index === 0}
                className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 enabled:hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Back
              </button>
              {!isLast ? (
                <button
                  type="button"
                  onClick={() => setIndex((i) => Math.min(SLIDES.length - 1, i + 1))}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-500"
                >
                  Next
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void finishConfirm()}
                  disabled={confirming}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  {preview
                    ? 'Looks good — close'
                    : confirming
                      ? 'Saving…'
                      : 'Got it — confirm'}
                </button>
              )}
            </div>
          </div>
        </div>

        {earlyCloseWarn ? (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4">
            <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-slate-900 p-5 shadow-2xl">
              <h3 className="text-base font-bold text-white">Finish Keep in the Know?</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                If you close now, this briefing will show again the next time you open your event
                list — until you click through every step and confirm.
              </p>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEarlyCloseWarn(false)}
                  className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-500"
                >
                  Keep going
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEarlyCloseWarn(false);
                    onClose();
                  }}
                  className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-700"
                >
                  Close anyway
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default KeepInTheKnowModal;

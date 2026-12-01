import React, { useEffect, useMemo, useState } from 'react';
import type { WebPollType } from '../lib/webPolls';
import {
  BAR_GAP_OPTIONS,
  BAR_THICKNESS_OPTIONS,
  COLOR_PRESETS,
  CORNER_STYLE_OPTIONS,
  LOWER_CHART_SIDE_OPTIONS,
  LOWER_HEIGHT_OPTIONS,
  PIP_HEIGHT_OPTIONS,
  STAGE_FRAME_OPTIONS,
  STAGE_POSITION_OPTIONS,
  barStyleFromThickness,
  cornerClass,
  cornerRadiusPx,
  denseItemGapPx,
  getColorPreset,
  plateBackgroundCss,
  plateOutsetBorderShadow,
  STAGE_SPLIT_SIDE_OPTIONS,
  STAGE_SPLIT_SIZE_OPTIONS,
  TITLE_ALIGN_OPTIONS,
  lowerBandHeightPct,
  lowerBarHeightPx,
  pipAspectRatio,
  stageBandHeightPct,
  stageFrameInsetPct,
  stageItemGapCqh,
  stylesForPollType,
  surfaceLayout,
  verticalBarWidthPct,
  type BarGapId,
  type BarThicknessId,
  type CornerStyleId,
  type LowerChartSideId,
  type LowerHeightId,
  type PipHeightId,
  type ResultLook,
  type ResultStyleId,
  type StageFrameId,
  type StagePositionId,
  type StageSplitSideId,
  type StageSplitSizeId,
  type SurfaceBarKey,
  type SurfaceLayout,
  type TitleAlignId,
  type VerticalScaleId,
  type WebPollDisplayStyle,
} from '../lib/webPollDisplayStyle';

type PreviewOption = { id?: string; label: string; color?: string | null; votes?: number };
type PreviewSurface = 'results' | 'stage' | 'split' | 'lower' | 'pip';

type Choice = { id: string; label: string; votes: number; color: string };

type Props = {
  pollType: WebPollType;
  value: WebPollDisplayStyle;
  onChange: (next: WebPollDisplayStyle) => void;
  previewOptions?: PreviewOption[];
  question?: string;
  dense?: boolean;
};

const SURFACE_MOTION_CSS = `
@keyframes ros-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes ros-grow-x {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}
@keyframes ros-grow-y {
  from { transform: scaleY(0); }
  to { transform: scaleY(1); }
}
@keyframes ros-pie-in {
  from { transform: scale(0.72); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
`;

const PIP_WIDTH: Record<string, number> = { s: 22, m: 28, l: 34, xl: 42 };

/** Same selectable motion for Stage / Lower / PiP: off · reveal (fade) · grow (+ chart grow). */
function surfaceAnim(
  motion: WebPollDisplayStyle['surfaces']['motion'],
  kind: 'reveal' | 'grow' | 'pie',
  name: string,
  opts?: { duration?: string; delayMs?: number; origin?: string }
): React.CSSProperties {
  if (motion === 'off') return {};
  if ((kind === 'grow' || kind === 'pie') && motion !== 'grow') return {};
  const ease =
    kind === 'reveal' ? 'cubic-bezier(0.33, 0.1, 0.25, 1)' : 'cubic-bezier(0.22, 1, 0.36, 1)';
  const fallback = kind === 'reveal' ? '1.05s' : kind === 'pie' ? '0.7s' : '0.75s';
  return {
    animation: `${name} ${opts?.duration || fallback} ${ease} both`,
    animationDelay: opts?.delayMs ? `${opts.delayMs}ms` : undefined,
    transformOrigin: opts?.origin,
  };
}

function metricLabel(c: Choice, total: number, look: ResultLook) {
  const parts: string[] = [];
  if (look.showPct) parts.push(`${Math.round((c.votes / total) * 100)}%`);
  if (look.showCounts) parts.push(String(c.votes));
  return parts.join(' · ');
}

function pipPositionStyle(placement: WebPollDisplayStyle['surfaces']['pipPlacement']): React.CSSProperties {
  const inset = '4%';
  switch (placement) {
    case 'bl':
      return { left: inset, bottom: '8%', right: 'auto', top: 'auto' };
    case 'tr':
      return { right: inset, top: '6%', left: 'auto', bottom: 'auto' };
    case 'tl':
      return { left: inset, top: '6%', right: 'auto', bottom: 'auto' };
    case 'br':
    default:
      return { right: inset, bottom: '8%', left: 'auto', top: 'auto' };
  }
}

/** Sample vote curves so empty polls still show a readable design. */
const FAKE_VOTE_CURVES = [
  [142, 98, 61, 37, 54, 29, 22, 15],
  [88, 120, 45, 72, 33, 51, 19, 40],
  [56, 64, 110, 48, 91, 27, 35, 18],
  [210, 44, 88, 66, 31, 52, 17, 25],
];

function fakeVotesForIndex(i: number, count: number, curveIndex: number): number {
  const curve = FAKE_VOTE_CURVES[curveIndex % FAKE_VOTE_CURVES.length];
  // Spread a strong leader + mid pack so % and ranking read clearly.
  if (count <= 1) return 128;
  return curve[i % curve.length] ?? Math.max(8, 60 - i * 7);
}

function buildChoices(
  options: PreviewOption[] | undefined,
  palette: string[],
  opts?: { fakeResults?: boolean; fakeSeed?: number }
): Choice[] {
  const useFake = opts?.fakeResults !== false;
  const seed = opts?.fakeSeed ?? 0;
  const base =
    options && options.length
      ? options
      : [
          { label: 'Option A' },
          { label: 'Option B' },
          { label: 'Option C' },
          { label: 'Option D' },
        ];
  return base.map((o, i) => {
    const live = Number(o.votes);
    const votes = useFake
      ? fakeVotesForIndex(i, base.length, seed)
      : Number.isFinite(live) && live >= 0
        ? live
        : 0;
    return {
      id: o.id || `opt-${i}`,
      label: o.label,
      votes,
      // Always follow the active color preset in the design preview so
      // switching Spectrum / Cool / etc. updates immediately (saved option
      // colors are rewritten on design save).
      color: palette[i % palette.length] || o.color || '#94a3b8',
    };
  });
}

function LookToggles({
  look,
  onChange,
}: {
  look: ResultLook;
  onChange: (next: ResultLook) => void;
}) {
  return (
    <div className="flex flex-wrap gap-3 items-center">
      {(
        [
          { key: 'showPct', label: '% values' },
          { key: 'showCounts', label: 'Counts' },
          { key: 'showLabels', label: 'Labels' },
          { key: 'accentBars', label: 'Color accents' },
        ] as { key: keyof ResultLook; label: string }[]
      ).map((opt) => (
        <label key={opt.key} className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(look[opt.key])}
            onChange={(e) => onChange({ ...look, [opt.key]: e.target.checked })}
            className="rounded border-slate-600"
          />
          {opt.label}
        </label>
      ))}
    </div>
  );
}

function ColorPresetPicker({
  value,
  onChange,
  compact,
}: {
  value: string;
  onChange: (id: string) => void;
  compact?: boolean;
}) {
  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2.5'}>
      {(['various', 'monotone'] as const).map((group) => (
        <div key={group}>
          <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
            {group === 'various' ? 'Various' : 'Monotone'}
          </p>
          <div className="flex flex-wrap gap-1">
            {COLOR_PRESETS.filter((p) => p.group === group).map((p) => {
              const selected = value === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onChange(p.id)}
                  title={p.label}
                  className={`flex items-center gap-1.5 rounded border transition-colors ${
                    compact ? 'px-1.5 py-1' : 'px-2 py-1.5'
                  } ${
                    selected
                      ? 'border-sky-400/50 bg-sky-500/10 text-sky-50'
                      : 'border-slate-700 bg-slate-950/40 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <span className="flex h-3 overflow-hidden rounded-sm ring-1 ring-black/40">
                    {p.colors.slice(0, compact ? 4 : 5).map((c) => (
                      <span key={c} className="w-2 h-full" style={{ background: c }} />
                    ))}
                  </span>
                  {!compact ? (
                    <span className="text-[11px] font-medium leading-none">{p.label}</span>
                  ) : (
                    <span className="text-[10px] font-medium leading-none">{p.label}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
  title,
  disabled,
}: {
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`px-2 py-1 rounded border text-[11px] font-medium transition-colors ${
        disabled
          ? 'border-slate-800 bg-slate-950/40 text-slate-600 cursor-not-allowed opacity-50'
          : active
            ? 'border-sky-400/50 bg-sky-500/15 text-sky-50'
            : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
      }`}
    >
      {children}
    </button>
  );
}

function ResultsChart({
  pollType,
  style,
  choices,
  question,
  motionKey,
}: {
  pollType: WebPollType;
  style: WebPollDisplayStyle;
  choices: Choice[];
  question: string;
  motionKey: number;
}) {
  const total = choices.reduce((n, c) => n + c.votes, 0) || 1;
  const { look, resultStyle, verticalScale, surfaces } = style;
  const motion = surfaces.motion;
  const showTitle = surfaces.showTitle !== false;
  const showVoteCount = surfaces.showVoteCount !== false;
  const max = Math.max(...choices.map((c) => c.votes), 1);
  const accent = getColorPreset(style.colorPresetId).colors[3] || '#38bdf8';

  if (pollType === 'rating' || resultStyle === 'histogram') {
    const avg = choices.reduce((n, c, i) => n + (Number(c.label) || i + 1) * c.votes, 0) / total;
    return (
      <div className="space-y-3" key={motionKey}>
        <div className="flex items-end justify-between gap-3">
          {showTitle ? <p className="text-sm font-medium text-white">{question}</p> : <span />}
          <p className="text-2xl font-semibold tabular-nums" style={{ color: accent }}>
            {avg.toFixed(1)}
          </p>
        </div>
        <div
          className={`grid items-end ${verticalScale === 'compact' ? 'h-16' : 'h-24'}`}
          style={{
            ...surfaceAnim(motion, 'reveal', 'ros-fade-in'),
            gridTemplateColumns: `repeat(${Math.min(5, choices.length)}, minmax(0, 1fr))`,
            gap: 6,
          }}
        >
          {choices.slice(0, 5).map((c, i) => {
            const barPct = Math.max(8, (c.votes / max) * 100);
            return (
              <div key={c.id} className="min-w-0 h-full flex flex-col items-center gap-1">
                <div className="relative flex-1 w-full min-h-0">
                  <div
                    className="absolute bottom-0 left-[12%] right-[12%] rounded-t"
                    style={{
                      height: `${barPct}%`,
                      background: look.accentBars ? c.color : '#94a3b8',
                      transformOrigin: 'bottom center',
                      ...surfaceAnim(motion, 'grow', 'ros-grow-y', {
                        delayMs: i * 60,
                        origin: 'bottom center',
                      }),
                    }}
                  />
                </div>
                {look.showLabels ? (
                  <span className="text-[10px] text-slate-400">{c.label}</span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (resultStyle === 'winner' || resultStyle === 'ab') {
    const top = [...choices].sort((a, b) => b.votes - a.votes).slice(0, resultStyle === 'ab' ? 2 : 3);
    return (
      <div className="space-y-3" key={motionKey} style={surfaceAnim(motion, 'reveal', 'ros-fade-in')}>
        {showTitle ? <p className="text-sm font-medium text-white">{question}</p> : null}
        <div className={`grid gap-2 ${resultStyle === 'ab' ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {top.map((c, i) => (
            <div
              key={c.id}
              className="rounded-lg border border-slate-700 px-3 py-2.5"
              style={{
                borderColor: look.accentBars ? `${c.color}66` : undefined,
                background: look.accentBars ? `${c.color}14` : undefined,
              }}
            >
              {i === 0 && resultStyle === 'winner' ? (
                <p className="text-[10px] uppercase tracking-wide text-amber-300 mb-1">Leader</p>
              ) : null}
              <p className="text-sm font-semibold text-white truncate">
                {look.showLabels ? c.label : '—'}
              </p>
              <p className="text-xs text-slate-400 tabular-nums mt-0.5">
                {look.showPct ? `${Math.round((c.votes / total) * 100)}%` : ''}
                {look.showPct && look.showCounts ? ' · ' : ''}
                {look.showCounts ? c.votes : ''}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (resultStyle === 'vertical') {
    return (
      <div className="space-y-3" key={motionKey}>
        {showTitle ? <p className="text-sm font-medium text-white">{question}</p> : null}
        <div
          className={`grid items-end ${verticalScale === 'compact' ? 'h-24' : 'h-52'}`}
          style={{
            ...surfaceAnim(motion, 'reveal', 'ros-fade-in'),
            gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))`,
            gap: 8,
          }}
        >
          {choices.map((c, i) => {
            const barPct = Math.max(8, (c.votes / max) * 100);
            return (
              <div key={c.id} className="min-w-0 h-full flex flex-col items-center justify-end gap-1">
                {(look.showPct || look.showCounts) ? (
                  <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                    {metricLabel(c, total, look)}
                  </span>
                ) : null}
                <div className="relative w-full min-h-0 flex-1 flex items-end">
                  <div
                    className="w-full rounded-t"
                    style={{
                      height: `${barPct}%`,
                      minHeight: 4,
                      background: look.accentBars ? c.color : '#94a3b8',
                      transformOrigin: 'bottom center',
                      ...surfaceAnim(motion, 'grow', 'ros-grow-y', {
                        delayMs: i * 70,
                        origin: 'bottom center',
                      }),
                    }}
                  />
                </div>
                {look.showLabels ? (
                  <span className="text-[10px] text-slate-400 truncate w-full text-center shrink-0">
                    {c.label}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (resultStyle === 'pie' || resultStyle === 'donut') {
    let cursor = 0;
    const stops = choices.map((c) => {
      const start = cursor;
      const slice = (c.votes / total) * 100;
      cursor += slice;
      return `${look.accentBars ? c.color : '#94a3b8'} ${start}% ${cursor}%`;
    });
    const donutMask =
      resultStyle === 'donut'
        ? {
            WebkitMaskImage: 'radial-gradient(circle, transparent 45%, #000 46%)',
            maskImage: 'radial-gradient(circle, transparent 45%, #000 46%)',
          }
        : null;
    return (
      <div
        className="space-y-3"
        key={motionKey}
        style={surfaceAnim(motion, 'reveal', 'ros-fade-in')}
      >
        {showTitle ? <p className="text-sm font-medium text-white">{question}</p> : null}
        <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-4 items-center">
          <div
            className="w-28 h-28 rounded-full shrink-0"
            style={{
              background: `conic-gradient(${stops.join(', ')})`,
              ...donutMask,
            }}
          />
          <ul className="space-y-2.5 min-w-0">
            {choices.map((c) => (
              <li
                key={c.id}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2 items-center text-sm text-slate-200 whitespace-nowrap"
              >
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ background: look.accentBars ? c.color : '#94a3b8' }}
                />
                <span className="min-w-0 truncate">
                  {look.showLabels ? c.label : '—'}
                </span>
                <span className="tabular-nums text-slate-400 shrink-0 text-right font-medium pl-2">
                  {look.showPct ? `${Math.round((c.votes / total) * 100)}%` : ''}
                  {look.showPct && look.showCounts ? ' · ' : ''}
                  {look.showCounts ? c.votes : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  if (resultStyle === 'leaderboard') {
    const sorted = [...choices].sort((a, b) => b.votes - a.votes);
    const leader = sorted[0];
    const chase = sorted.slice(1);
    const leadColor = leader && look.accentBars ? leader.color : '#fbbf24';
    const leaderPct = leader ? Math.round((leader.votes / total) * 100) : 0;
    const second = chase[0];
    const margin =
      leader && second
        ? Math.max(0, Math.round(((leader.votes - second.votes) / total) * 100))
        : null;
    return (
      <div className="h-full min-h-0 flex flex-col gap-3" key={motionKey}>
        {showTitle && question ? (
          <p className="text-sm font-medium text-white truncate shrink-0">{question}</p>
        ) : null}
        {leader ? (
          <div
            className="rounded-lg px-3 py-2.5 shrink-0"
            style={{
              border: `1px solid ${leadColor}55`,
              background: `linear-gradient(105deg, ${leadColor}22 0%, rgba(15,23,42,0.6) 70%)`,
            }}
          >
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-amber-300/90 m-0">
              Leads
            </p>
            <div className="flex items-end justify-between gap-3 mt-1">
              <div className="min-w-0">
                <p className="text-base font-bold text-white truncate m-0">
                  {look.showLabels ? leader.label : '—'}
                </p>
                <p className="text-[11px] text-slate-400 m-0 mt-0.5">
                  {margin != null && margin > 0
                    ? `+${margin} pts ahead of 2nd`
                    : 'Tied / sole entry'}
                </p>
              </div>
              <p className="text-3xl font-black tabular-nums m-0" style={{ color: leadColor }}>
                {look.showPct ? `${leaderPct}%` : leader.votes}
              </p>
            </div>
          </div>
        ) : null}
        <ul className="flex-1 min-h-0 space-y-1.5 overflow-auto m-0 p-0 list-none">
          {chase.map((c, i) => (
            <li
              key={c.id}
              className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] gap-2 items-center rounded-md px-2 py-1.5 bg-slate-900/70 border border-slate-700/80"
            >
              <span className="text-[11px] tabular-nums text-slate-500 font-bold text-center">
                {i + 2}
              </span>
              <span className="text-xs text-slate-200 truncate">
                {look.showLabels ? c.label : '—'}
              </span>
              <span className="text-xs tabular-nums text-slate-400 shrink-0">
                {look.showPct ? `${Math.round((c.votes / total) * 100)}%` : ''}
                {look.showPct && look.showCounts ? ' · ' : ''}
                {look.showCounts ? c.votes : ''}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const sorted = choices;
  // Results preview is always a normal operator chart — bar thickness is surfaces-only.
  return (
    <div className="h-full min-h-0 flex flex-col gap-2" key={motionKey}>
      {showTitle || showVoteCount ? (
        <div className="flex items-end justify-between gap-2 shrink-0">
          {showTitle && question ? (
            <p className="text-sm font-medium text-white truncate">{question}</p>
          ) : (
            <span />
          )}
          {showVoteCount ? (
            <p className="text-[11px] text-slate-500 tabular-nums shrink-0">{total} votes</p>
          ) : null}
        </div>
      ) : null}
      <ul className="flex-1 min-h-0 space-y-2 overflow-auto">
        {sorted.map((c) => {
          const pct = Math.round((c.votes / total) * 100);
          const barPct = Math.round((c.votes / max) * 100);
          const fill = look.accentBars ? c.color : '#94a3b8';
          const metric = [
            look.showPct ? `${pct}%` : null,
            look.showCounts ? String(c.votes) : null,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={c.id} className="space-y-1">
              <div className="flex justify-between text-xs gap-2">
                <span className="text-slate-200 truncate">
                  {look.showLabels ? c.label : ''}
                </span>
                <span className="tabular-nums text-slate-400 shrink-0">{metric}</span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${barPct}%`, background: fill }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ProgramFrame({ children }: { children: React.ReactNode }) {
  // Fixed 16∶9 with a clear program “background” so entrance motion is easy to judge.
  return (
    <div
      className="relative w-full rounded-lg overflow-hidden border border-slate-700 bg-zinc-950 shrink-0"
      style={{ aspectRatio: '16 / 9', contain: 'layout paint' }}
    >
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(135deg, #1e3a5f 0%, #0f172a 40%, #312e81 100%), radial-gradient(ellipse at 25% 35%, rgba(56,189,248,0.35) 0%, transparent 50%), radial-gradient(ellipse at 75% 70%, rgba(167,139,250,0.3) 0%, transparent 45%)',
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.12]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, transparent, transparent 11px, rgba(255,255,255,0.06) 11px, rgba(255,255,255,0.06) 12px)',
        }}
      />
      <div className="absolute inset-[6%] rounded border border-white/10 pointer-events-none" />
      <p className="absolute left-3 top-2 text-[9px] uppercase tracking-wider text-white/35 pointer-events-none z-[1]">
        Program feed
      </p>
      <div className="absolute inset-0 overflow-hidden">{children}</div>
    </div>
  );
}

function stageJustify(position: StagePositionId): React.CSSProperties['justifyContent'] {
  if (position === 'upper') return 'flex-start';
  if (position === 'lower') return 'flex-end';
  return 'center';
}

function resolveTitleAlign(align: TitleAlignId | undefined | null): TitleAlignId {
  return align === 'center' || align === 'right' ? align : 'left';
}

type SurfaceScale = 'stage' | 'split' | 'lower' | 'pip';

function SurfaceHorizontalBars({
  choices,
  style,
  ranked,
  motionKey,
  scale,
}: {
  choices: Choice[];
  style: WebPollDisplayStyle;
  ranked?: boolean;
  motionKey: number;
  scale: SurfaceScale;
}) {
  const { look, surfaces } = style;
  const barLayout = surfaceLayout(surfaces, scale, style.barThickness);
  const barThickness = barLayout.thickness;
  const corners = barLayout.cornerStyle || 'rounded';
  const motion = surfaces.motion;
  const total = choices.reduce((n, c) => n + c.votes, 0) || 1;
  const max = Math.max(...choices.map((c) => c.votes), 1);
  const sorted = ranked ? [...choices].sort((a, b) => b.votes - a.votes) : choices;
  const dense = scale === 'lower' || scale === 'pip';
  // Prefer cqh so Stage + Split both show a clear gap between rows.
  // Lower / PiP use fixed px heights so thickness steps read clearly in a short band.
  // Gap is independent of thickness (per-surface Y spacing control).
  const gap =
    scale === 'stage' || scale === 'split'
      ? `clamp(4px, ${stageItemGapCqh(barLayout.gap)}cqh, 28px)`
      : denseItemGapPx(barLayout.gap);
  const skinny = barThickness === 'skinny';
  const fixedRowH = dense ? lowerBarHeightPx(barThickness) : null;
  const trackRound = cornerClass(corners, 'rounded-full');

  if (skinny) {
    const trackH = dense ? Math.max(3, lowerBarHeightPx('skinny')) : 'clamp(8px, 1.8cqh, 14px)';
    return (
      <div
        key={motionKey}
        className="h-full min-h-0 flex flex-col justify-center"
        style={{ gap }}
      >
        {sorted.map((c, i) => (
          <div
            key={c.id}
            className="shrink-0"
            style={surfaceAnim(motion, 'reveal', 'ros-fade-in', { delayMs: i * 70 })}
          >
            <div className="flex justify-between gap-1 mb-0.5">
              <span
                className="text-white/90 truncate font-semibold"
                style={{ fontSize: dense ? 10 : 'clamp(12px, 2.1cqi, 18px)' }}
              >
                {ranked ? `${i + 1}. ` : ''}
                {look.showLabels ? c.label : ''}
              </span>
              <span
                className="text-white/55 tabular-nums shrink-0"
                style={{ fontSize: dense ? 10 : 'clamp(11px, 1.8cqi, 15px)' }}
              >
                {metricLabel(c, total, look)}
              </span>
            </div>
            <div
              className={`${trackRound} bg-white/15 overflow-hidden`}
              style={{ height: trackH }}
            >
              <div
                className={`h-full ${trackRound}`}
                style={{
                  width: `${(c.votes / max) * 100}%`,
                  background: look.accentBars ? c.color : '#94a3b8',
                  ...surfaceAnim(motion, 'grow', 'ros-grow-x', {
                    delayMs: 70 + i * 50,
                    origin: 'left center',
                  }),
                }}
              />
            </div>
          </div>
        ))}
      </div>
    );
  }

  const radius = cornerRadiusPx(
    corners,
    barThickness === 'xxl' ? 12 : barThickness === 'xl' ? 10 : barThickness === 'large' ? 9 : 8
  );
  const denseRadius = cornerRadiusPx(corners, 5);

  // Lower / PiP: fixed row heights from thickness (not equal 1fr — that hid size steps).
  if (fixedRowH != null) {
    return (
      <div
        key={motionKey}
        className="h-full min-h-0 flex flex-col justify-center"
        style={{ gap }}
      >
        {sorted.map((c, i) => (
          <div
            key={c.id}
            className="relative overflow-hidden shrink-0"
            style={{
              height: fixedRowH,
              borderRadius: dense ? denseRadius : radius,
              background: 'rgba(255,255,255,0.1)',
              ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { delayMs: i * 75 }),
            }}
          >
            <div
              className="absolute inset-y-0 left-0"
              style={{
                width: `${(c.votes / max) * 100}%`,
                background: look.accentBars ? c.color : '#94a3b8',
                opacity: 0.92,
                ...surfaceAnim(motion, 'grow', 'ros-grow-x', {
                  delayMs: 140 + i * 75,
                  origin: 'left center',
                }),
              }}
            />
            <div className="relative z-[1] h-full flex items-center justify-between gap-2 px-2">
              <span
                className="text-white font-semibold truncate"
                style={{
                  fontSize: Math.max(9, Math.min(12, fixedRowH - 2)),
                  textShadow: '0 1px 3px rgba(0,0,0,0.55)',
                }}
              >
                {ranked ? `${i + 1}. ` : ''}
                {look.showLabels ? c.label : ''}
              </span>
              <span
                className="text-white font-bold tabular-nums shrink-0"
                style={{
                  fontSize: Math.max(9, Math.min(12, fixedRowH - 2)),
                  textShadow: '0 1px 3px rgba(0,0,0,0.55)',
                }}
              >
                {metricLabel(c, total, look)}
              </span>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      key={motionKey}
      className="h-full min-h-0"
      style={{
        display: 'grid',
        gridTemplateRows: `repeat(${sorted.length}, minmax(0, 1fr))`,
        gap,
      }}
    >
      {sorted.map((c, i) => (
        <div
          key={c.id}
          className="relative min-h-0 overflow-hidden"
          style={{
            borderRadius: radius,
            background: 'rgba(255,255,255,0.1)',
            ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { delayMs: i * 75 }),
          }}
        >
          <div
            className="absolute inset-y-0 left-0"
            style={{
              width: `${(c.votes / max) * 100}%`,
              background: look.accentBars ? c.color : '#94a3b8',
              opacity: 0.92,
              ...surfaceAnim(motion, 'grow', 'ros-grow-x', {
                delayMs: 140 + i * 75,
                origin: 'left center',
              }),
            }}
          />
          <div className="relative z-[1] h-full flex items-center justify-between gap-2 px-2">
            <span
              className="text-white font-semibold truncate"
              style={{
                fontSize: 'clamp(13px, 2.4cqi, 26px)',
                textShadow: '0 1px 3px rgba(0,0,0,0.55)',
              }}
            >
              {ranked ? `${i + 1}. ` : ''}
              {look.showLabels ? c.label : ''}
            </span>
            <span
              className="text-white font-bold tabular-nums shrink-0"
              style={{
                fontSize: 'clamp(14px, 2.8cqi, 30px)',
                textShadow: '0 1px 3px rgba(0,0,0,0.55)',
              }}
            >
              {metricLabel(c, total, look)}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

function SurfaceVerticalBars({
  choices,
  style,
  motionKey,
  scale,
}: {
  choices: Choice[];
  style: WebPollDisplayStyle;
  motionKey: number;
  scale: SurfaceScale;
}) {
  const { look, verticalScale, surfaces } = style;
  const barLayout = surfaceLayout(surfaces, scale, style.barThickness);
  const barThickness = barLayout.thickness;
  const corners = barLayout.cornerStyle || 'rounded';
  const motion = surfaces.motion;
  const total = choices.reduce((n, c) => n + c.votes, 0) || 1;
  const max = Math.max(...choices.map((c) => c.votes), 1);
  const gap =
    scale === 'stage' || scale === 'split'
      ? `clamp(4px, ${stageItemGapCqh(barLayout.gap)}cqh, 22px)`
      : denseItemGapPx(barLayout.gap);
  const dense = scale === 'lower' || scale === 'pip';
  const skinny = barThickness === 'skinny';
  const compact = verticalScale === 'compact';
  const widthPct = verticalBarWidthPct(barThickness);
  const sideInset = `${Math.max(0, (100 - widthPct) / 2)}%`;
  const radius = cornerRadiusPx(
    corners,
    barThickness === 'xxl' ? 12 : barThickness === 'xl' ? 10 : barThickness === 'large' ? 9 : 8
  );
  const denseRadius = cornerRadiusPx(corners, 6);
  const trackRound = cornerClass(corners, 'rounded-full');
  // Tall uses the full chart body; compact is a short bottom-aligned plot.
  // Always bottom-anchored so bars grow upward from the baseline.
  const plotH =
    compact
      ? scale === 'stage' || scale === 'split'
        ? '42%'
        : scale === 'lower'
          ? '52%'
          : '48%'
      : '100%';

  const grid = (
    <div
      className="h-full min-h-0 w-full"
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))`,
        alignItems: 'end',
        gap,
      }}
    >
      {choices.map((c, i) => {
        const barPct = Math.max(4, (c.votes / max) * 100);
        return (
          <div
            key={c.id}
            className="min-w-0 h-full min-h-0 flex flex-col justify-end"
            style={{
              gap: dense ? 2 : 'clamp(2px, 1.2cqh, 8px)',
              ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { delayMs: i * 75 }),
            }}
          >
            {(look.showPct || look.showCounts) && (
              <span
                className="tabular-nums text-white/75 text-center shrink-0 truncate"
                style={{
                  fontSize: dense ? 9 : 'clamp(11px, 2cqi, 18px)',
                  textShadow: '0 1px 3px rgba(0,0,0,0.45)',
                }}
              >
                {metricLabel(c, total, look)}
              </span>
            )}

            <div className="relative flex-1 w-full min-h-0 overflow-hidden flex items-end">
              {skinny ? (
                <div
                  className={`absolute inset-y-0 ${trackRound} bg-white/15 overflow-hidden`}
                  style={{ left: sideInset, right: sideInset }}
                >
                  <div
                    className={`absolute bottom-0 inset-x-0 ${trackRound}`}
                    style={{
                      height: `${barPct}%`,
                      background: look.accentBars ? c.color : '#94a3b8',
                      transformOrigin: 'bottom center',
                      ...surfaceAnim(motion, 'grow', 'ros-grow-y', {
                        delayMs: 140 + i * 75,
                        origin: 'bottom center',
                      }),
                    }}
                  />
                </div>
              ) : (
                <>
                  <div
                    className="absolute inset-y-0 bg-white/10"
                    style={{
                      left: sideInset,
                      right: sideInset,
                      borderRadius: dense ? denseRadius : radius,
                    }}
                  />
                  <div
                    className="absolute bottom-0"
                    style={{
                      left: sideInset,
                      right: sideInset,
                      height: `${barPct}%`,
                      borderRadius:
                        corners === 'square'
                          ? 0
                          : dense
                            ? '6px 6px 4px 4px'
                            : `${radius}px ${radius}px 6px 6px`,
                      background: look.accentBars ? c.color : '#94a3b8',
                      opacity: 0.92,
                      transformOrigin: 'bottom center',
                      ...surfaceAnim(motion, 'grow', 'ros-grow-y', {
                        delayMs: 140 + i * 75,
                        origin: 'bottom center',
                      }),
                    }}
                  />
                </>
              )}
            </div>

            {look.showLabels ? (
              <span
                className="truncate w-full text-center text-white/80 font-semibold shrink-0"
                style={{
                  fontSize: dense ? 9 : 'clamp(11px, 2.1cqi, 18px)',
                  textShadow: '0 1px 3px rgba(0,0,0,0.45)',
                }}
              >
                {c.label}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );

  return (
    <div
      key={motionKey}
      className="h-full min-h-0 flex flex-col justify-end"
    >
      <div className="min-h-0 w-full" style={{ height: plotH }}>
        {grid}
      </div>
    </div>
  );
}

function SurfacePie({
  choices,
  style,
  motionKey,
  scale,
  donut,
}: {
  choices: Choice[];
  style: WebPollDisplayStyle;
  motionKey: number;
  scale: SurfaceScale;
  donut?: boolean;
}) {
  const { look, surfaces } = style;
  const motion = surfaces.motion;
  const total = choices.reduce((n, c) => n + c.votes, 0) || 1;
  let cursor = 0;
  const stops = choices.map((c) => {
    const start = cursor;
    const slice = (c.votes / total) * 100;
    cursor += slice;
    return `${look.accentBars ? c.color : '#94a3b8'} ${start}% ${cursor}%`;
  });
  // Conic fill only — donut hole via mask so it stays circular with the disk.
  const chartBg = `conic-gradient(${stops.join(', ')})`;
  const donutMask = donut
    ? {
        WebkitMaskImage: 'radial-gradient(circle, transparent 45%, #000 46%)',
        maskImage: 'radial-gradient(circle, transparent 45%, #000 46%)',
      }
    : null;

  const isStage = scale === 'stage';
  const isSplit = scale === 'split';
  const isPip = scale === 'pip';
  const labelSize = isStage
    ? 'clamp(14px, 2.2cqi, 22px)'
    : isSplit
      ? 'clamp(12px, 2.6cqi, 16px)'
      : scale === 'lower'
        ? 'clamp(11px, 2.4cqh, 15px)'
        : 11;
  const metricSize = isStage
    ? 'clamp(14px, 2.1cqi, 20px)'
    : isSplit
      ? 'clamp(12px, 2.4cqi, 15px)'
      : scale === 'lower'
        ? 'clamp(11px, 2.2cqh, 14px)'
        : 11;
  const swatch = isStage ? 12 : isSplit ? 10 : scale === 'lower' ? 9 : 8;
  const rowGap = isStage
    ? 'clamp(10px, 2.2cqh, 18px)'
    : isSplit
      ? 'clamp(6px, 1.6cqh, 12px)'
      : scale === 'lower'
        ? 3
        : 4;

  /** Largest square that fits the sized parent (parent must set container-type: size). */
  const pieDisk = (shadow = '0 0 0 1px rgba(255,255,255,0.12)') => (
    <div
      className="rounded-full shrink-0"
      style={{
        width: 'min(100cqh, 100cqi)',
        height: 'min(100cqh, 100cqi)',
        background: chartBg,
        boxShadow: shadow,
        ...donutMask,
        ...surfaceAnim(motion, 'pie', 'ros-pie-in', { delayMs: 80 }),
      }}
    />
  );

  const legend = (
    <ul
      className="min-w-0 overflow-y-auto overflow-x-hidden"
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: isSplit ? 'flex-end' : 'center',
        gap: rowGap,
        listStyle: 'none',
        margin: 0,
        padding: 0,
        flex: isStage ? '1 1 0' : isSplit || isPip ? '0 0 auto' : '1 1 0',
        minWidth: isStage ? 'min(40cqi, 16rem)' : undefined,
        maxWidth: isStage ? 'min(52cqi, 28rem)' : undefined,
        height: scale === 'lower' ? '100%' : undefined,
        alignSelf: isStage ? 'stretch' : undefined,
      }}
    >
      {choices.map((c, i) => (
        <li
          key={c.id}
          className="min-w-0"
          style={{
            display: 'grid',
            gridTemplateColumns: 'auto minmax(0, 1fr) auto',
            alignItems: 'center',
            columnGap: isPip ? 6 : isStage ? 12 : 8,
            whiteSpace: 'nowrap',
            ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { delayMs: 120 + i * 50 }),
          }}
        >
          <span
            className="rounded-full shrink-0"
            style={{
              width: swatch,
              height: swatch,
              background: look.accentBars ? c.color : '#94a3b8',
              boxShadow: '0 0 0 1px rgba(255,255,255,0.22)',
            }}
          />
          <span
            className="text-white font-semibold min-w-0 truncate"
            style={{
              fontSize: labelSize,
              lineHeight: 1.25,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              textShadow: '0 1px 2px rgba(0,0,0,0.45)',
            }}
          >
            {look.showLabels ? c.label : '—'}
          </span>
          <span
            className="tabular-nums text-white/85 font-bold shrink-0 text-right"
            style={{
              fontSize: metricSize,
              letterSpacing: '-0.02em',
              whiteSpace: 'nowrap',
              textShadow: '0 1px 2px rgba(0,0,0,0.45)',
              paddingLeft: isPip ? 6 : 8,
            }}
          >
            {metricLabel(c, total, look)}
          </span>
        </li>
      ))}
    </ul>
  );

  // Stage: chart left, legend right — one line per option with room to breathe.
  if (isStage) {
    return (
      <div
        key={motionKey}
        className="h-full w-full min-h-0"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 0.95fr) minmax(0, 1.05fr)',
          alignItems: 'center',
          columnGap: 'clamp(18px, 3.5cqi, 36px)',
          ...surfaceAnim(motion, 'reveal', 'ros-fade-in'),
        }}
      >
        <div
          className="min-h-0 min-w-0 h-full flex items-center justify-center"
          style={{ containerType: 'size' }}
        >
          {pieDisk('0 0 0 1px rgba(255,255,255,0.14)')}
        </div>
        {legend}
      </div>
    );
  }

  // Split panel: large pie on top; legend hugs the bottom so the chart can grow.
  if (isSplit) {
    return (
      <div
        key={motionKey}
        className="h-full w-full min-h-0 flex flex-col items-stretch"
        style={{ gap: 12, ...surfaceAnim(motion, 'reveal', 'ros-fade-in') }}
      >
        <div
          className="flex justify-center items-center min-h-0"
          style={{ flex: '1 1 0', containerType: 'size' }}
        >
          {pieDisk('0 0 0 1px rgba(255,255,255,0.14)')}
        </div>
        <div className="min-h-0 shrink-0" style={{ flex: '0 0 auto' }}>
          {legend}
        </div>
      </div>
    );
  }

  if (isPip) {
    return (
      <div
        key={motionKey}
        className="h-full min-h-0 flex flex-col items-stretch"
        style={{ gap: 6, ...surfaceAnim(motion, 'reveal', 'ros-fade-in') }}
      >
        <div
          className="flex justify-center items-center min-h-0 w-full"
          style={{ flex: '1 1 0', minHeight: 0, containerType: 'size' }}
        >
          {pieDisk()}
        </div>
        <div className="min-h-0 min-w-0 shrink-0 overflow-hidden">{legend}</div>
      </div>
    );
  }

  // Lower: legend + donut side-by-side; chart side is selectable.
  const chartSide: LowerChartSideId =
    surfaces.lowerChartSide === 'left' ? 'left' : 'right';
  const chartCell = (
    <div
      className="h-full w-full min-h-0 flex items-center justify-center"
      style={{ containerType: 'size' }}
    >
      {pieDisk()}
    </div>
  );

  return (
    <div
      key={motionKey}
      className="h-full w-full min-h-0 grid items-center"
      style={{
        gridTemplateColumns:
          chartSide === 'left'
            ? 'minmax(0, 32%) minmax(0, 1fr)'
            : 'minmax(0, 1fr) minmax(0, 32%)',
        columnGap: 10,
        ...surfaceAnim(motion, 'reveal', 'ros-fade-in'),
      }}
    >
      {chartSide === 'left' ? (
        <>
          {chartCell}
          {legend}
        </>
      ) : (
        <>
          {legend}
          {chartCell}
        </>
      )}
    </div>
  );
}

function SurfaceWinner({
  choices,
  style,
  motionKey,
  scale,
  ab,
}: {
  choices: Choice[];
  style: WebPollDisplayStyle;
  motionKey: number;
  scale: SurfaceScale;
  ab?: boolean;
}) {
  const { look, surfaces } = style;
  const motion = surfaces.motion;
  const total = choices.reduce((n, c) => n + c.votes, 0) || 1;
  const sorted = [...choices].sort((a, b) => b.votes - a.votes);
  const lead = sorted[0];
  const rest = ab ? sorted.slice(0, 2) : sorted.slice(0, Math.min(3, sorted.length));
  const dense = scale === 'lower' || scale === 'pip';

  if (!lead) return null;

  if (ab) {
    return (
      <div
        key={motionKey}
        className="h-full min-h-0 grid gap-2"
        style={{ gridTemplateColumns: '1fr 1fr' }}
      >
        {rest.map((c, i) => (
          <div
            key={c.id}
            className="min-h-0 rounded-lg flex flex-col items-center justify-center text-center px-2"
            style={{
              border: `1px solid ${look.accentBars ? `${c.color}66` : 'rgba(255,255,255,0.15)'}`,
              background: look.accentBars ? `${c.color}22` : 'rgba(255,255,255,0.06)',
              ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { delayMs: i * 90 }),
            }}
          >
            <p
              className="font-bold tabular-nums m-0"
              style={{
                fontSize: dense ? 22 : 'clamp(28px, 7cqi, 64px)',
                color: look.accentBars ? c.color : '#fff',
                lineHeight: 1,
              }}
            >
              {look.showPct ? `${Math.round((c.votes / total) * 100)}%` : c.votes}
            </p>
            {look.showLabels ? (
              <p
                className="m-0 mt-1 text-white font-semibold truncate w-full"
                style={{ fontSize: dense ? 11 : 'clamp(12px, 2.2cqi, 20px)' }}
              >
                {c.label}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div key={motionKey} className="h-full min-h-0 flex flex-col gap-2">
      <div
        className="rounded-lg flex-1 min-h-0 flex flex-col items-center justify-center text-center px-3"
        style={{
          border: `1px solid ${look.accentBars ? `${lead.color}77` : 'rgba(255,255,255,0.2)'}`,
          background: look.accentBars ? `${lead.color}28` : 'rgba(255,255,255,0.08)',
          ...(motion === 'grow'
            ? surfaceAnim(motion, 'pie', 'ros-pie-in', { delayMs: 40 })
            : surfaceAnim(motion, 'reveal', 'ros-fade-in')),
        }}
      >
        <p
          className="m-0 uppercase tracking-[0.2em] text-white/55"
          style={{ fontSize: dense ? 9 : 'clamp(10px, 1.4cqi, 12px)' }}
        >
          Leading
        </p>
        <p
          className="m-0 font-bold tabular-nums"
          style={{
            fontSize: dense ? 28 : 'clamp(36px, 9cqi, 72px)',
            color: look.accentBars ? lead.color : '#fff',
            lineHeight: 1.05,
          }}
        >
          {look.showPct ? `${Math.round((lead.votes / total) * 100)}%` : lead.votes}
        </p>
        {look.showLabels ? (
          <p
            className="m-0 mt-1 text-white font-semibold"
            style={{ fontSize: dense ? 12 : 'clamp(14px, 2.5cqi, 24px)' }}
          >
            {lead.label}
          </p>
        ) : null}
      </div>
      {sorted.length > 1 ? (
        <ul className="shrink-0 space-y-1">
          {sorted.slice(1, dense ? 3 : 4).map((c, i) => (
            <li
              key={c.id}
              className="flex justify-between gap-2 text-white/75"
              style={{
                fontSize: dense ? 10 : 'clamp(11px, 1.8cqi, 15px)',
                ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { delayMs: 120 + i * 60 }),
              }}
            >
              <span className="truncate">
                #{i + 2} {look.showLabels ? c.label : ''}
              </span>
              <span className="tabular-nums shrink-0">{metricLabel(c, total, look)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Broadcast-style race board (election / live vote patterns):
 * hero “LEADS” callout + chase pack — deliberately not horizontal fill bars.
 */
function SurfaceLeaderboard({
  choices,
  style,
  motionKey,
  scale,
}: {
  choices: Choice[];
  style: WebPollDisplayStyle;
  motionKey: number;
  scale: SurfaceScale;
}) {
  const { look, surfaces } = style;
  const layout = surfaceLayout(surfaces, scale, style.barThickness);
  const corners = layout.cornerStyle || 'rounded';
  const motion = surfaces.motion;
  const total = choices.reduce((n, c) => n + c.votes, 0) || 1;
  const sorted = [...choices].sort((a, b) => b.votes - a.votes);
  const leader = sorted[0];
  const chase = sorted.slice(1);
  const dense = scale === 'lower' || scale === 'pip';
  const isSplit = scale === 'split';
  if (!leader) return null;

  const leaderPct = Math.round((leader.votes / total) * 100);
  const second = chase[0];
  const leadMarginPct =
    second != null ? Math.max(0, Math.round(((leader.votes - second.votes) / total) * 100)) : null;
  const leadColor = look.accentBars ? leader.color : '#fbbf24';
  const cardRound = cornerClass(corners, 'rounded-lg');
  const trackRound = cornerClass(corners, 'rounded-full');

  return (
    <div
      key={motionKey}
      className="h-full min-h-0"
      style={{
        display: 'grid',
        gridTemplateRows: chase.length ? 'auto minmax(0, 1fr)' : 'auto',
        gap: dense ? 6 : isSplit ? 10 : 'clamp(8px, 2cqh, 14px)',
        ...surfaceAnim(motion, 'reveal', 'ros-fade-in'),
      }}
    >
      {/* Hero leader — election “LEADS” treatment */}
      <div
        className={`${cardRound} overflow-hidden`}
        style={{
          border: `1px solid ${leadColor}55`,
          background: `linear-gradient(105deg, ${leadColor}28 0%, rgba(255,255,255,0.06) 55%, transparent 100%)`,
          padding: dense ? '6px 8px' : isSplit ? '8px 10px' : 'clamp(8px, 1.8cqh, 14px) clamp(10px, 1.8cqi, 16px)',
          ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { delayMs: 40 }),
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p
              className="m-0 font-black uppercase tracking-[0.18em] text-amber-300/95"
              style={{ fontSize: dense ? 8 : 'clamp(9px, 1.3cqi, 11px)' }}
            >
              Leads
            </p>
            <p
              className="m-0 font-bold text-white truncate"
              style={{
                fontSize: dense ? 13 : isSplit ? 15 : 'clamp(16px, 2.8cqi, 28px)',
                lineHeight: 1.15,
                marginTop: 2,
                textShadow: '0 1px 4px rgba(0,0,0,0.45)',
              }}
            >
              {look.showLabels ? leader.label : '—'}
            </p>
            {leadMarginPct != null && leadMarginPct > 0 ? (
              <p
                className="m-0 text-white/55"
                style={{
                  fontSize: dense ? 9 : 'clamp(10px, 1.4cqi, 12px)',
                  marginTop: 3,
                }}
              >
                +{leadMarginPct} pts ahead of 2nd
              </p>
            ) : null}
          </div>
          <div className="shrink-0 text-right">
            {look.showPct ? (
              <p
                className="m-0 font-black tabular-nums text-white"
                style={{
                  fontSize: dense ? 20 : isSplit ? 24 : 'clamp(22px, 4.5cqi, 42px)',
                  lineHeight: 1,
                  color: leadColor,
                  textShadow: '0 2px 8px rgba(0,0,0,0.4)',
                }}
              >
                {leaderPct}
                <span
                  style={{
                    fontSize: dense ? 11 : 'clamp(11px, 1.8cqi, 16px)',
                    marginLeft: 2,
                    opacity: 0.85,
                  }}
                >
                  %
                </span>
              </p>
            ) : null}
            {look.showCounts ? (
              <p
                className="m-0 tabular-nums text-white/55"
                style={{
                  fontSize: dense ? 9 : 'clamp(10px, 1.4cqi, 12px)',
                  marginTop: 3,
                }}
              >
                {leader.votes} votes
              </p>
            ) : null}
          </div>
        </div>
        <div
          className={`${trackRound} overflow-hidden`}
          style={{
            height: dense ? 3 : 5,
            marginTop: dense ? 5 : 8,
            background: 'rgba(255,255,255,0.12)',
          }}
        >
          <div
            className={`h-full ${trackRound}`}
            style={{
              width: `${Math.max(8, leaderPct)}%`,
              background: leadColor,
              ...surfaceAnim(motion, 'grow', 'ros-grow-x', {
                delayMs: 120,
                origin: 'left center',
              }),
            }}
          />
        </div>
      </div>

      {/* Chase pack — always visible rows (not collapsed by flex) */}
      {chase.length ? (
        <ul
          className="m-0 p-0 min-h-0 overflow-y-auto"
          style={{
            listStyle: 'none',
            display: 'flex',
            flexDirection: 'column',
            gap: dense ? 3 : isSplit ? 4 : 'clamp(4px, 1cqh, 8px)',
            justifyContent: 'flex-start',
          }}
        >
          {chase.map((c, i) => {
            const place = i + 2;
            const pct = Math.round((c.votes / total) * 100);
            const vsLeader = Math.max(2, Math.round((c.votes / Math.max(leader.votes, 1)) * 100));
            return (
              <li
                key={c.id}
                className="min-w-0 shrink-0"
                style={{
                  display: 'grid',
                  gridTemplateColumns: dense
                    ? '1.6rem minmax(0, 1fr) auto'
                    : '2rem minmax(0, 1fr) auto',
                  alignItems: 'center',
                  columnGap: dense ? 6 : 'clamp(8px, 1.5cqi, 12px)',
                  padding: dense ? '3px 4px' : 'clamp(5px, 1cqh, 8px) clamp(6px, 1cqi, 10px)',
                  borderRadius: cornerRadiusPx(corners, 6),
                  background: 'rgba(255,255,255,0.05)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  ...surfaceAnim(motion, 'reveal', 'ros-fade-in', {
                    delayMs: 90 + i * 55,
                  }),
                }}
              >
                <span
                  className="tabular-nums font-bold text-white/45 text-center"
                  style={{ fontSize: dense ? 10 : 'clamp(11px, 1.7cqi, 14px)' }}
                >
                  {place}
                </span>
                <div className="min-w-0">
                  <p
                    className="m-0 text-white font-semibold truncate"
                    style={{
                      fontSize: dense ? 10 : 'clamp(12px, 1.9cqi, 17px)',
                      textShadow: '0 1px 2px rgba(0,0,0,0.4)',
                    }}
                  >
                    {look.showLabels ? c.label : '—'}
                  </p>
                  {!dense ? (
                    <div
                      className={`${trackRound} overflow-hidden`}
                      style={{
                        height: 3,
                        marginTop: 3,
                        background: 'rgba(255,255,255,0.1)',
                        maxWidth: '100%',
                      }}
                    >
                      <div
                        className={`h-full ${trackRound}`}
                        style={{
                          width: `${vsLeader}%`,
                          background: look.accentBars ? c.color : '#94a3b8',
                          opacity: 0.85,
                          ...surfaceAnim(motion, 'grow', 'ros-grow-x', {
                            delayMs: 140 + i * 50,
                            origin: 'left center',
                          }),
                        }}
                      />
                    </div>
                  ) : null}
                </div>
                <span
                  className="tabular-nums font-bold text-white/80 shrink-0 text-right"
                  style={{
                    fontSize: dense ? 10 : 'clamp(12px, 2cqi, 17px)',
                    minWidth: '3.25ch',
                  }}
                >
                  {look.showPct ? `${pct}%` : look.showCounts ? c.votes : ''}
                  {look.showPct && look.showCounts && !dense ? (
                    <span className="text-white/40 font-medium" style={{ marginLeft: 4 }}>
                      {c.votes}
                    </span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function SurfaceChart({
  choices,
  style,
  pollType,
  motionKey,
  scale,
}: {
  choices: Choice[];
  style: WebPollDisplayStyle;
  pollType: WebPollType;
  motionKey: number;
  scale: SurfaceScale;
}) {
  const resultStyle = style.resultStyle;
  if (pollType === 'rating' || resultStyle === 'histogram') {
    return (
      <SurfaceVerticalBars
        choices={choices}
        style={style}
        motionKey={motionKey}
        scale={scale}
      />
    );
  }
  if (resultStyle === 'vertical') {
    return (
      <SurfaceVerticalBars
        choices={choices}
        style={style}
        motionKey={motionKey}
        scale={scale}
      />
    );
  }
  if (resultStyle === 'pie' || resultStyle === 'donut') {
    return (
      <SurfacePie
        choices={choices}
        style={style}
        motionKey={motionKey}
        scale={scale}
        donut={resultStyle === 'donut'}
      />
    );
  }
  if (resultStyle === 'winner' || resultStyle === 'ab') {
    return (
      <SurfaceWinner
        choices={choices}
        style={style}
        motionKey={motionKey}
        scale={scale}
        ab={resultStyle === 'ab'}
      />
    );
  }
  if (resultStyle === 'leaderboard') {
    return (
      <SurfaceLeaderboard
        choices={choices}
        style={style}
        motionKey={motionKey}
        scale={scale}
      />
    );
  }
  return (
    <SurfaceHorizontalBars
      choices={choices}
      style={style}
      motionKey={motionKey}
      scale={scale}
    />
  );
}

function stagePlateFrameStyle(
  surfaces: WebPollDisplayStyle['surfaces'],
  panel: 'full' | 'split'
): React.CSSProperties {
  if (panel !== 'split') {
    const insetPct = stageFrameInsetPct(surfaces.stageFrame);
    return insetPct <= 0 ? { inset: 0 } : { inset: `${insetPct}%` };
  }
  const widthPct = surfaces.stageSplitSize === 'third' ? 33.333 : 50;
  const side = surfaces.stageSplitSide === 'left' ? 'left' : 'right';
  // Full 16∶9 height (top → bottom); width/side still from Split controls.
  return {
    top: 0,
    bottom: 0,
    width: `${widthPct}%`,
    left: side === 'left' ? 0 : 'auto',
    right: side === 'right' ? 0 : 'auto',
  };
}

function StagePlate({
  question,
  choices,
  pollType,
  style,
  motionKey,
  panel = 'full',
}: {
  question: string;
  choices: Choice[];
  pollType: WebPollType;
  style: WebPollDisplayStyle;
  motionKey: number;
  /** Full stage plate vs dedicated Split surface */
  panel?: 'full' | 'split';
}) {
  const total = choices.reduce((n, c) => n + c.votes, 0) || 1;
  const { surfaces } = style;
  const isVertical = style.resultStyle === 'vertical';
  const isSplit = panel === 'split';
  // Vertical bars always sit on the lower baseline and grow upward.
  const position = isVertical || isSplit ? 'lower' : surfaces.stagePosition || 'mid';
  const motion = surfaces.motion;
  const chartScale: SurfaceScale = isSplit ? 'split' : 'stage';
  const layout = surfaceLayout(surfaces, chartScale, style.barThickness);
  const showTitle = layout.showTitle !== false;
  const showVoteCount = layout.showVoteCount !== false;
  const showHeader = showTitle || showVoteCount;
  const titleAlign = resolveTitleAlign(layout.titleAlign);
  // Band height follows bar thickness on Stage and Split (horizontal / histogram).
  // Leaderboard / vertical skip this so their own layouts keep full body height.
  const useBand =
    !isVertical &&
    (style.resultStyle === 'bars' || style.resultStyle === 'histogram');
  const bandPct = stageBandHeightPct(layout.thickness);

  const outsetBorder = plateOutsetBorderShadow(layout);
  const stageFullBleed = !isSplit && stageFrameInsetPct(surfaces.stageFrame) <= 0;
  // Full-screen stage sits on the 16∶9 edges — square corners read cleaner than inset rounds.
  const plateRound = isSplit || stageFullBleed ? '' : cornerClass(layout.cornerStyle, 'rounded-lg');

  return (
    <div
      key={motionKey}
      className={`absolute ${plateRound}`}
      style={{
        ...stagePlateFrameStyle(surfaces, panel),
        // Outset stroke via box-shadow (outside the fill). Keep overflow off this
        // node so the stroke is not clipped; clip content on the inner wrapper.
        background: plateBackgroundCss(layout),
        border: '0 solid transparent',
        boxShadow: outsetBorder,
        color: '#fff',
        containerType: 'size',
        backdropFilter: layout.showBackground === false ? undefined : 'blur(2px)',
        ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { duration: '0.9s' }),
      }}
    >
      <div
        className={`h-full w-full min-h-0 overflow-hidden ${plateRound}`}
        style={{
          display: 'grid',
          gridTemplateRows: showHeader ? 'auto 1fr' : '1fr',
          gap: showHeader ? '3%' : 0,
          padding: isSplit ? '4% 5%' : '3.5% 4% 4%',
          boxSizing: 'border-box',
        }}
      >
      {showHeader ? (
        <div
          className="min-h-0 overflow-hidden w-full"
          style={{
            // Single mid-aligned row — Votes on/off must not nudge Title vertically.
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent:
              titleAlign === 'center'
                ? 'center'
                : titleAlign === 'right'
                  ? 'flex-end'
                  : showTitle && showVoteCount
                    ? 'space-between'
                    : 'flex-start',
            gap: 'clamp(10px, 1.8cqi, 18px)',
            ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { duration: '1.05s', delayMs: 40 }),
          }}
        >
          {showTitle ? (
            <p
              className="m-0 font-semibold min-w-0"
              style={{
                fontSize: 'clamp(16px, 3.2cqi, 36px)',
                lineHeight: 1.15,
                textAlign:
                  titleAlign === 'center' ? 'center' : titleAlign === 'right' ? 'right' : 'left',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                // Grow only when sharing the row left↔right; stay intrinsic for center cluster.
                flex:
                  titleAlign === 'left' && showTitle && showVoteCount
                    ? '1 1 auto'
                    : titleAlign === 'center'
                      ? '0 1 auto'
                      : '0 1 auto',
                maxWidth: titleAlign === 'center' ? 'min(62cqi, 24rem)' : undefined,
              }}
            >
              {question}
            </p>
          ) : null}
          {showVoteCount ? (
            <p
              className="m-0 shrink-0 tabular-nums text-white/45"
              style={{
                fontSize: 'clamp(12px, 1.8cqi, 16px)',
                lineHeight: 1.15,
                whiteSpace: 'nowrap',
              }}
            >
              {total} votes
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="min-h-0 flex flex-col" style={{ justifyContent: stageJustify(position) }}>
        <div
          className="min-h-0 w-full"
          style={{
            height: useBand && bandPct < 99 ? `${bandPct}%` : '100%',
            maxHeight: '100%',
          }}
        >
          <SurfaceChart
            choices={choices}
            style={style}
            pollType={pollType}
            motionKey={motionKey}
            scale={chartScale}
          />
        </div>
      </div>
      </div>
    </div>
  );
}

function StagePreview({
  question,
  choices,
  pollType,
  style,
  motionKey,
  panel = 'full',
}: {
  question: string;
  choices: Choice[];
  pollType: WebPollType;
  style: WebPollDisplayStyle;
  motionKey: number;
  panel?: 'full' | 'split';
}) {
  return (
    <ProgramFrame>
      <StagePlate
        question={question}
        choices={choices}
        pollType={pollType}
        style={style}
        motionKey={motionKey}
        panel={panel}
      />
    </ProgramFrame>
  );
}

function LowerPlate({
  question,
  choices,
  style,
  pollType,
  motionKey,
}: {
  question: string;
  choices: Choice[];
  style: WebPollDisplayStyle;
  pollType: WebPollType;
  motionKey: number;
}) {
  const accent = getColorPreset(style.colorPresetId).colors[3] || '#38bdf8';
  const { surfaces } = style;
  const motion = surfaces.motion;
  const overflow = surfaces.lowerOverflow;
  const layout = surfaceLayout(surfaces, 'lower', style.barThickness);
  const showTitle = layout.showTitle !== false;
  const showVoteCount = layout.showVoteCount !== false;
  const titleAlign = resolveTitleAlign(layout.titleAlign);
  const sorted =
    style.resultStyle === 'leaderboard' || style.resultStyle === 'winner'
      ? [...choices].sort((a, b) => b.votes - a.votes)
      : choices;
  const pageSize = 4;
  const visible =
    overflow === 'squeeze' ||
    style.resultStyle === 'pie' ||
    style.resultStyle === 'donut' ||
    style.resultStyle === 'vertical' ||
    style.resultStyle === 'leaderboard' ||
    style.resultStyle === 'winner' ||
    style.resultStyle === 'ab'
      ? sorted
      : sorted.slice(0, Math.min(pageSize, sorted.length));

  const outsetBorder = plateOutsetBorderShadow(layout);
  const bandH = lowerBandHeightPct(surfaces.lowerHeight);
  const plateRound = cornerClass(layout.cornerStyle, 'rounded-md');

  return (
    <div
      key={motionKey}
      className={`absolute inset-x-[4%] bottom-[7%] ${plateRound} flex`}
      style={{
        height: `${bandH}%`,
        background: plateBackgroundCss(layout),
        border: '0 solid transparent',
        boxShadow: [outsetBorder, '0 18px 40px rgba(0,0,0,0.45)'].filter(Boolean).join(', '),
        backdropFilter: layout.showBackground === false ? undefined : 'blur(6px)',
        ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { duration: '1s' }),
      }}
    >
      <div className={`flex flex-1 min-w-0 min-h-0 overflow-hidden ${plateRound}`}>
        {layout.showBorder !== false || layout.showBackground !== false ? (
          <div className="w-1.5 shrink-0" style={{ background: accent }} />
        ) : null}
        <div
          className="flex-1 min-w-0 px-2.5 py-1.5 flex flex-col gap-1 min-h-0"
          style={{ containerType: 'size' }}
        >
          {showTitle || showVoteCount ? (
            <div
              className="flex items-center gap-2 shrink-0 min-w-0"
              style={{
                justifyContent:
                  titleAlign === 'center'
                    ? 'center'
                    : titleAlign === 'right'
                      ? 'flex-end'
                      : showTitle && showVoteCount
                        ? 'space-between'
                        : 'flex-start',
                ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { delayMs: 50 }),
              }}
            >
              {showTitle ? (
                <p
                  className="text-white font-medium truncate text-xs min-w-0"
                  style={{ textAlign: titleAlign }}
                >
                  {question}
                </p>
              ) : null}
              {showVoteCount ? (
                <p className="text-white/45 tabular-nums text-[10px] shrink-0">
                  {choices.reduce((n, c) => n + c.votes, 0)} votes
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="flex-1 min-h-0" style={{ containerType: 'size' }}>
            <SurfaceChart
              choices={visible}
              style={style}
              pollType={pollType}
              motionKey={motionKey}
              scale="lower"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function LowerPreview({
  question,
  choices,
  style,
  pollType,
  motionKey,
}: {
  question: string;
  choices: Choice[];
  style: WebPollDisplayStyle;
  pollType: WebPollType;
  motionKey: number;
}) {
  return (
    <ProgramFrame>
      <LowerPlate
        question={question}
        choices={choices}
        style={style}
        pollType={pollType}
        motionKey={motionKey}
      />
    </ProgramFrame>
  );
}

function PipPlate({
  question,
  choices,
  style,
  pollType,
  motionKey,
}: {
  question: string;
  choices: Choice[];
  style: WebPollDisplayStyle;
  pollType: WebPollType;
  motionKey: number;
}) {
  const { surfaces } = style;
  const motion = surfaces.motion;
  const widthPct = PIP_WIDTH[surfaces.pipScale] || 24;
  const aspect = pipAspectRatio(surfaces.pipHeight);
  const layout = surfaceLayout(surfaces, 'pip', style.barThickness);
  const showTitle = layout.showTitle !== false;
  const showVoteCount = layout.showVoteCount !== false;
  const titleAlign = resolveTitleAlign(layout.titleAlign);
  const sorted =
    style.resultStyle === 'leaderboard' || style.resultStyle === 'winner'
      ? [...choices].sort((a, b) => b.votes - a.votes)
      : choices;

  const outsetBorder = plateOutsetBorderShadow(layout);
  const plateRound = cornerClass(layout.cornerStyle, 'rounded-md');

  return (
    <div
      key={motionKey}
      className={`absolute ${plateRound} flex flex-col`}
      style={{
        ...pipPositionStyle(surfaces.pipPlacement),
        width: `${widthPct}%`,
        aspectRatio: aspect,
        containerType: 'size',
        background: plateBackgroundCss(layout),
        border: '0 solid transparent',
        boxShadow: [outsetBorder, '0 18px 40px rgba(0,0,0,0.45)'].filter(Boolean).join(', '),
        ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { duration: '1s' }),
      }}
    >
      <div className={`flex flex-1 min-h-0 min-w-0 flex-col overflow-hidden ${plateRound}`}>
        {showTitle || showVoteCount ? (
          <div
            className="px-2 pt-1.5 pb-1 shrink-0"
            style={{
              borderBottom:
                layout.showBorder === false
                  ? undefined
                  : '1px solid rgba(255,255,255,0.1)',
              ...surfaceAnim(motion, 'reveal', 'ros-fade-in', { delayMs: 40 }),
            }}
          >
            <div
              className="flex items-center gap-1.5 min-w-0"
              style={{
                justifyContent:
                  titleAlign === 'center'
                    ? 'center'
                    : titleAlign === 'right'
                      ? 'flex-end'
                      : showTitle && showVoteCount
                        ? 'space-between'
                        : 'flex-start',
              }}
            >
              {showTitle ? (
                <p
                  className="text-[10px] text-white font-medium leading-snug line-clamp-2 min-w-0"
                  style={{ textAlign: titleAlign }}
                >
                  {question}
                </p>
              ) : null}
              {showVoteCount ? (
                <p className="text-white/45 tabular-nums text-[9px] shrink-0">
                  {choices.reduce((n, c) => n + c.votes, 0)}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
        <div className="flex-1 px-2 py-1.5 min-h-0">
          <SurfaceChart
            choices={sorted}
            style={style}
            pollType={pollType}
            motionKey={motionKey}
            scale="pip"
          />
        </div>
      </div>
    </div>
  );
}

function PipPreview({
  question,
  choices,
  style,
  pollType,
  motionKey,
}: {
  question: string;
  choices: Choice[];
  style: WebPollDisplayStyle;
  pollType: WebPollType;
  motionKey: number;
}) {
  return (
    <ProgramFrame>
      <PipPlate
        question={question}
        choices={choices}
        style={style}
        pollType={pollType}
        motionKey={motionKey}
      />
    </ProgramFrame>
  );
}

export type BroadcastSurfaceKind = 'stage' | 'split' | 'lower' | 'pip';

/** Full-viewport transparent overlay for OBS / vMix browser sources. */
export function WebPollBroadcastSurface({
  surface,
  question,
  choices,
  pollType,
  style,
  motionKey,
}: {
  surface: BroadcastSurfaceKind;
  question: string;
  choices: Choice[];
  pollType: WebPollType;
  style: WebPollDisplayStyle;
  motionKey: number;
}) {
  const plate =
    surface === 'lower' ? (
      <LowerPlate
        question={question}
        choices={choices}
        style={style}
        pollType={pollType}
        motionKey={motionKey}
      />
    ) : surface === 'pip' ? (
      <PipPlate
        question={question}
        choices={choices}
        style={style}
        pollType={pollType}
        motionKey={motionKey}
      />
    ) : (
      <StagePlate
        question={question}
        choices={choices}
        pollType={pollType}
        style={style}
        motionKey={motionKey}
        panel={surface === 'split' ? 'split' : 'full'}
      />
    );

  return (
    <div className="fixed inset-0 overflow-hidden bg-transparent" style={{ containerType: 'size' }}>
      <style>{SURFACE_MOTION_CSS}</style>
      {plate}
    </div>
  );
}

export default function WebPollDesignEditor({
  pollType,
  value,
  onChange,
  previewOptions,
  question = 'Poll question',
  dense,
}: Props) {
  const styles = useMemo(() => stylesForPollType(pollType), [pollType]);
  const showBarThickness =
    value.resultStyle === 'bars' ||
    value.resultStyle === 'vertical' ||
    value.resultStyle === 'histogram';
  const showVerticalScale = value.resultStyle === 'vertical';
  // Thickness belongs with surfaces (stage / lower / PiP), not Results or live rollup.
  const [preview, setPreview] = useState<PreviewSurface>('stage');
  // Grey out surface controls that don’t change the active preview tab / layout.
  const thicknessLive =
    showBarThickness && preview !== 'results';
  const stagePosLive =
    preview === 'stage' && !showVerticalScale;
  const stageFrameLive = preview === 'stage';
  const splitLive = preview === 'split';
  const lowerLive = preview === 'lower';
  const lowerOverflowLive =
    lowerLive &&
    (value.resultStyle === 'bars' || value.resultStyle === 'leaderboard');
  const pipLive = preview === 'pip';
  const [motionKey, setMotionKey] = useState(0);
  const [fakeResults, setFakeResults] = useState(true);
  const [fakeSeed, setFakeSeed] = useState(0);
  const [openColors, setOpenColors] = useState(false);
  const [openSurfaces, setOpenSurfaces] = useState(true);

  const palette = getColorPreset(value.colorPresetId).colors;
  const choices = useMemo(
    () => buildChoices(previewOptions, palette, { fakeResults, fakeSeed }),
    [previewOptions, palette, fakeResults, fakeSeed]
  );
  const fakeTotal = choices.reduce((n, c) => n + c.votes, 0);

  // Only re-trigger entrance motion when the preview surface or motion mode changes —
  // not on every thickness/color tweak (that made the 16∶9 frame feel like it jumped).
  useEffect(() => {
    setMotionKey((k) => k + 1);
  }, [preview, value.surfaces.motion]);

  const patch = (partial: Partial<WebPollDisplayStyle>) => {
    const next = { ...value, ...partial };
    if (partial.barThickness) {
      next.barStyle = barStyleFromThickness(partial.barThickness);
    }
    onChange(next);
  };

  const activeBarKey: SurfaceBarKey | null =
    preview === 'stage' || preview === 'split' || preview === 'lower' || preview === 'pip'
      ? preview
      : null;
  const chromeLive = activeBarKey != null;
  const activeBar = activeBarKey
    ? surfaceLayout(value.surfaces, activeBarKey, value.barThickness)
    : null;

  const ensureLayouts = () => ({
    stage: surfaceLayout(value.surfaces, 'stage', value.barThickness),
    split: surfaceLayout(value.surfaces, 'split', value.barThickness),
    lower: surfaceLayout(value.surfaces, 'lower', value.barThickness),
    pip: surfaceLayout(value.surfaces, 'pip', value.barThickness),
  });

  const patchSurfaceLayout = (partial: Partial<SurfaceLayout>) => {
    if (!activeBarKey) return;
    const layout = ensureLayouts();
    const nextEntry: SurfaceLayout = {
      ...surfaceLayout(value.surfaces, activeBarKey, value.barThickness),
      ...partial,
    };
    layout[activeBarKey] = nextEntry;
    // Stage edits also refresh legacy globals (Results preview + older readers).
    const syncGlobals =
      activeBarKey === 'stage'
        ? {
            showTitle: nextEntry.showTitle,
            showVoteCount: nextEntry.showVoteCount,
            titleAlign: nextEntry.titleAlign,
            showBackground: nextEntry.showBackground,
            showBorder: nextEntry.showBorder,
            backgroundColor: nextEntry.backgroundColor,
            backgroundOpacity: nextEntry.backgroundOpacity,
            borderColor: nextEntry.borderColor,
            borderOpacity: nextEntry.borderOpacity,
            borderWidthPx: nextEntry.borderWidthPx,
          }
        : {};
    const nextGlobalThickness =
      activeBarKey === 'stage' && partial.thickness
        ? {
            barThickness: partial.thickness,
            barStyle: barStyleFromThickness(partial.thickness),
          }
        : {};
    onChange({
      ...value,
      ...nextGlobalThickness,
      surfaces: { ...value.surfaces, ...syncGlobals, layout },
    });
  };

  const selectCls =
    'rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white focus:outline-none focus:border-sky-500/50';

  const previewPane = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5 min-h-[28px]">
        <div className="flex flex-wrap gap-1">
          {(
            [
              { id: 'results', label: 'Results' },
              { id: 'stage', label: 'Stage' },
              { id: 'split', label: 'Split' },
              { id: 'lower', label: 'Lower' },
              { id: 'pip', label: 'PiP' },
            ] as const
          ).map((tab) => (
            <Chip key={tab.id} active={preview === tab.id} onClick={() => setPreview(tab.id)}>
              {tab.label}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Chip
            active={fakeResults}
            onClick={() => setFakeResults((v) => !v)}
            title={fakeResults ? 'Sample vote totals' : 'Live counted votes'}
          >
            {fakeResults ? 'Fake' : 'Live'}
          </Chip>
          {fakeResults ? (
            <Chip
              onClick={() => setFakeSeed((s) => s + 1)}
              title="Shuffle sample totals"
            >
              Shuffle
            </Chip>
          ) : null}
          <Chip onClick={() => setMotionKey((k) => k + 1)} title="Replay motion">
            Replay
          </Chip>
        </div>
      </div>
      <p className="text-[10px] text-slate-500 leading-snug h-4 truncate">
        {fakeResults
          ? `Sample totals (${fakeTotal} fake) — not real ballots.`
          : 'Live counted votes (may be empty before voting).'}
      </p>
      {/* Always the same 16∶9 slot — tabs only swap absolute content inside. */}
      {preview === 'results' ? (
        <ProgramFrame>
          <div className="absolute inset-0 bg-slate-950 p-[3.5%] overflow-hidden">
            <ResultsChart
              pollType={pollType}
              style={value}
              choices={choices}
              question={question}
              motionKey={motionKey}
            />
          </div>
        </ProgramFrame>
      ) : null}
      {preview === 'stage' ? (
        <StagePreview
          question={question}
          choices={choices}
          pollType={pollType}
          style={value}
          motionKey={motionKey}
          panel="full"
        />
      ) : null}
      {preview === 'split' ? (
        <StagePreview
          question={question}
          choices={choices}
          pollType={pollType}
          style={value}
          motionKey={motionKey}
          panel="split"
        />
      ) : null}
      {preview === 'lower' ? (
        <LowerPreview
          question={question}
          choices={choices}
          style={value}
          pollType={pollType}
          motionKey={motionKey}
        />
      ) : null}
      {preview === 'pip' ? (
        <PipPreview
          question={question}
          choices={choices}
          style={value}
          pollType={pollType}
          motionKey={motionKey}
        />
      ) : null}
    </div>
  );

  return (
    <div className={dense ? 'space-y-3' : 'space-y-3'}>
      <style>{SURFACE_MOTION_CSS}</style>

      {/* Preview first on mobile; sticky beside controls on lg+ */}
      <div className="lg:grid lg:grid-cols-[minmax(0,18.5rem)_minmax(0,1fr)] lg:gap-4 lg:items-start">
        <div
          className="order-2 lg:order-1 space-y-2.5 lg:max-h-[min(70vh,40rem)] lg:overflow-y-auto lg:pr-1"
          style={{ scrollbarGutter: 'stable' }}
        >
          <div className="rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 min-w-0 flex-1">
                <span className="text-[10px] uppercase tracking-wide text-slate-500 shrink-0">
                  Layout
                </span>
                {styles.length > 1 ? (
                  <select
                    value={value.resultStyle}
                    onChange={(e) => {
                      const resultStyle = e.target.value as ResultStyleId;
                      if (resultStyle === 'vertical') {
                        patch({
                          resultStyle,
                          surfaces: { ...value.surfaces, stagePosition: 'lower' },
                        });
                      } else {
                        patch({ resultStyle });
                      }
                    }}
                    className={`${selectCls} flex-1 min-w-0`}
                  >
                    {styles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-[11px] text-slate-300 truncate">
                    {styles[0]?.label || value.resultStyle}
                  </span>
                )}
              </label>
              {showVerticalScale ? (
                <div className="space-y-1">
                  <div className="flex gap-1">
                    {(
                      [
                        { id: 'tall' as VerticalScaleId, label: 'Tall' },
                        { id: 'compact' as VerticalScaleId, label: 'Compact' },
                      ] as const
                    ).map((opt) => (
                      <Chip
                        key={opt.id}
                        active={value.verticalScale === opt.id}
                        onClick={() => patch({ verticalScale: opt.id })}
                      >
                        {opt.label}
                      </Chip>
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-500">
                    Tall fills the stage body from the lower baseline; compact is a shorter
                    bottom-aligned plot.
                  </p>
                </div>
              ) : null}
            </div>

            <div>
              <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">Look</p>
              <LookToggles look={value.look} onChange={(look) => patch({ look })} />
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/50 overflow-hidden">
            <button
              type="button"
              onClick={() => setOpenColors((v) => !v)}
              className="w-full flex items-center justify-between px-2.5 py-2 text-left hover:bg-slate-900/50"
            >
              <span className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                Colors
              </span>
              <span className="text-[11px] text-slate-500">
                {getColorPreset(value.colorPresetId).label} · {openColors ? 'Hide' : 'Show'}
              </span>
            </button>
            {openColors ? (
              <div className="px-2.5 pb-2.5 border-t border-slate-800 pt-2">
                <ColorPresetPicker
                  compact
                  value={value.colorPresetId}
                  onChange={(colorPresetId) => patch({ colorPresetId })}
                />
              </div>
            ) : null}
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/50 overflow-hidden">
            <button
              type="button"
              onClick={() => setOpenSurfaces((v) => !v)}
              className="w-full flex items-center justify-between px-2.5 py-2 text-left hover:bg-slate-900/50"
            >
              <span className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                Surfaces
              </span>
              <span className="text-[11px] text-slate-500">
                {showBarThickness && activeBar
                  ? `${activeBarKey} · ${activeBar.thickness}`
                  : value.surfaces.motion}{' '}
                · {openSurfaces ? 'Hide' : 'Show'}
              </span>
            </button>
            {openSurfaces ? (
              <div className="px-2.5 pb-2.5 border-t border-slate-800 pt-2 space-y-2.5">
                {showBarThickness ? (
                  <div className={thicknessLive ? '' : 'opacity-60'}>
                    <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                      Bar thickness
                      {activeBarKey ? ` · ${activeBarKey}` : ''}
                    </p>
                    <p className="text-[10px] text-slate-500 mb-1.5">
                      {thicknessLive
                        ? value.resultStyle === 'vertical'
                          ? `Column width for ${activeBarKey} only.`
                          : `Row size for ${activeBarKey} only — switch preview tabs to set each surface.`
                        : preview === 'results'
                          ? 'Greyed — pick Stage / Split / Lower / PiP to edit that surface.'
                          : 'Greyed — not used by this chart style.'}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {BAR_THICKNESS_OPTIONS.map((opt) => (
                        <Chip
                          key={opt.id}
                          active={activeBar?.thickness === opt.id}
                          disabled={!thicknessLive}
                          title={
                            thicknessLive
                              ? opt.hint
                              : 'Does not affect the current preview layout'
                          }
                          onClick={() => patchSurfaceLayout({ thickness: opt.id })}
                        >
                          {opt.label}
                        </Chip>
                      ))}
                    </div>
                    <p className="text-[10px] uppercase tracking-wide text-slate-500 mt-2.5 mb-1">
                      Row gap (Y)
                      {activeBarKey ? ` · ${activeBarKey}` : ''}
                    </p>
                    <p className="text-[10px] text-slate-500 mb-1.5">
                      {thicknessLive
                        ? 'Space between items on this surface.'
                        : 'Greyed — switch to a bar surface preview.'}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {BAR_GAP_OPTIONS.map((opt) => (
                        <Chip
                          key={opt.id}
                          active={activeBar?.gap === opt.id}
                          disabled={!thicknessLive}
                          title={
                            thicknessLive
                              ? opt.hint
                              : 'Does not affect the current preview layout'
                          }
                          onClick={() => patchSurfaceLayout({ gap: opt.id })}
                        >
                          {opt.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="space-y-2">
                  {showVerticalScale ? (
                    <p className="text-[10px] text-slate-500">
                      Vertical bars stay on the lower baseline and grow upward on Stage.
                    </p>
                  ) : (
                    <div className={stagePosLive ? '' : 'opacity-60'}>
                      <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                        Stage position
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {STAGE_POSITION_OPTIONS.map((opt) => (
                          <Chip
                            key={opt.id}
                            active={(value.surfaces.stagePosition || 'mid') === opt.id}
                            disabled={!stagePosLive}
                            title={
                              stagePosLive
                                ? undefined
                                : 'Only affects the Stage preview (full layout)'
                            }
                            onClick={() =>
                              patch({
                                surfaces: {
                                  ...value.surfaces,
                                  stagePosition: opt.id as StagePositionId,
                                },
                              })
                            }
                          >
                            {opt.label}
                          </Chip>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className={stageFrameLive ? '' : 'opacity-60'}>
                    <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                      Stage frame
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {STAGE_FRAME_OPTIONS.map((opt) => (
                        <Chip
                          key={opt.id}
                          active={(value.surfaces.stageFrame || 'inset') === opt.id}
                          disabled={!stageFrameLive}
                          title={
                            stageFrameLive
                              ? opt.hint
                              : 'Only affects the Stage preview'
                          }
                          onClick={() =>
                            patch({
                              surfaces: {
                                ...value.surfaces,
                                stageFrame: opt.id as StageFrameId,
                              },
                            })
                          }
                        >
                          {opt.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                  <div className={splitLive ? '' : 'opacity-60'}>
                    <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                      Split surface
                    </p>
                    <p className="text-[10px] text-slate-500 mb-1.5">
                      {splitLive
                        ? 'Left/right panel size and side.'
                        : 'Greyed — switch preview to Split to edit.'}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {STAGE_SPLIT_SIZE_OPTIONS.map((opt) => (
                        <Chip
                          key={opt.id}
                          active={(value.surfaces.stageSplitSize || 'half') === opt.id}
                          disabled={!splitLive}
                          title={splitLive ? undefined : 'Only affects the Split preview'}
                          onClick={() =>
                            patch({
                              surfaces: {
                                ...value.surfaces,
                                stageSplitSize: opt.id as StageSplitSizeId,
                              },
                            })
                          }
                        >
                          {opt.label}
                        </Chip>
                      ))}
                      {STAGE_SPLIT_SIDE_OPTIONS.map((opt) => (
                        <Chip
                          key={opt.id}
                          active={(value.surfaces.stageSplitSide || 'right') === opt.id}
                          disabled={!splitLive}
                          title={splitLive ? undefined : 'Only affects the Split preview'}
                          onClick={() =>
                            patch({
                              surfaces: {
                                ...value.surfaces,
                                stageSplitSide: opt.id as StageSplitSideId,
                              },
                            })
                          }
                        >
                          {opt.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                </div>
                <div className={`space-y-2 ${chromeLive ? '' : 'opacity-60'}`}>
                  <p className="text-[10px] uppercase tracking-wide text-slate-500">
                    Plate chrome
                    {activeBarKey ? ` · ${activeBarKey}` : ''}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {chromeLive
                      ? 'Title, votes, border, and fill for this surface only — switch tabs to set each.'
                      : 'Greyed — pick Stage / Split / Lower / PiP to edit that surface.'}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        { key: 'showBackground' as const, label: 'Background' },
                        { key: 'showBorder' as const, label: 'Border' },
                      ] as const
                    ).map((opt) => (
                      <Chip
                        key={opt.key}
                        active={activeBar?.[opt.key] !== false}
                        disabled={!chromeLive}
                        onClick={() =>
                          patchSurfaceLayout({
                            [opt.key]: activeBar?.[opt.key] === false,
                          })
                        }
                      >
                        {opt.label}
                      </Chip>
                    ))}
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500 mb-1">Corners</p>
                    <div className="flex flex-wrap gap-1">
                      {CORNER_STYLE_OPTIONS.map((opt) => (
                        <Chip
                          key={opt.id}
                          active={(activeBar?.cornerStyle || 'rounded') === opt.id}
                          disabled={!chromeLive}
                          title={chromeLive ? opt.hint : 'Pick a surface preview first'}
                          onClick={() =>
                            patchSurfaceLayout({ cornerStyle: opt.id as CornerStyleId })
                          }
                        >
                          {opt.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500 mb-1">Header</p>
                    <div className="flex flex-wrap gap-1">
                      <Chip
                        active={activeBar?.showTitle !== false}
                        disabled={!chromeLive}
                        onClick={() =>
                          patchSurfaceLayout({
                            showTitle: activeBar?.showTitle === false,
                          })
                        }
                      >
                        Title
                      </Chip>
                      <Chip
                        active={activeBar?.showVoteCount !== false}
                        disabled={!chromeLive}
                        onClick={() =>
                          patchSurfaceLayout({
                            showVoteCount: activeBar?.showVoteCount === false,
                          })
                        }
                      >
                        Votes
                      </Chip>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Per surface — e.g. Stage on, Lower off.
                    </p>
                  </div>
                  {activeBar?.showTitle !== false || activeBar?.showVoteCount !== false ? (
                    <div>
                      <p className="text-[10px] text-slate-500 mb-1">Header align</p>
                      <div className="flex flex-wrap gap-1">
                        {TITLE_ALIGN_OPTIONS.map((opt) => (
                          <Chip
                            key={opt.id}
                            active={resolveTitleAlign(activeBar?.titleAlign) === opt.id}
                            disabled={!chromeLive}
                            onClick={() => patchSurfaceLayout({ titleAlign: opt.id })}
                          >
                            {opt.label}
                          </Chip>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {activeBar?.showBackground !== false ? (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-500">BG color</span>
                        <input
                          type="color"
                          disabled={!chromeLive}
                          value={activeBar?.backgroundColor || '#070b14'}
                          onChange={(e) =>
                            patchSurfaceLayout({ backgroundColor: e.target.value })
                          }
                          className="h-8 w-full rounded border border-slate-600 bg-transparent cursor-pointer disabled:cursor-not-allowed"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-500">
                          BG opacity · {activeBar?.backgroundOpacity ?? 82}%
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          disabled={!chromeLive}
                          value={activeBar?.backgroundOpacity ?? 82}
                          onChange={(e) =>
                            patchSurfaceLayout({
                              backgroundOpacity: Number(e.target.value),
                            })
                          }
                          className="w-full accent-sky-500"
                        />
                      </label>
                    </div>
                  ) : null}
                  {activeBar?.showBorder !== false ? (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-500">Border color</span>
                        <input
                          type="color"
                          disabled={!chromeLive}
                          value={activeBar?.borderColor || '#ffffff'}
                          onChange={(e) =>
                            patchSurfaceLayout({ borderColor: e.target.value })
                          }
                          className="h-8 w-full rounded border border-slate-600 bg-transparent cursor-pointer disabled:cursor-not-allowed"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-500">
                          Border opacity · {activeBar?.borderOpacity ?? 14}%
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          disabled={!chromeLive}
                          value={activeBar?.borderOpacity ?? 14}
                          onChange={(e) =>
                            patchSurfaceLayout({
                              borderOpacity: Number(e.target.value),
                            })
                          }
                          className="w-full accent-sky-500"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 col-span-2">
                        <span className="text-[10px] text-slate-500">
                          Border thickness · {activeBar?.borderWidthPx ?? 1}px
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={16}
                          disabled={!chromeLive}
                          value={activeBar?.borderWidthPx ?? 1}
                          onChange={(e) =>
                            patchSurfaceLayout({
                              borderWidthPx: Number(e.target.value),
                            })
                          }
                          className="w-full accent-sky-500"
                        />
                      </label>
                    </div>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-0.5 col-span-2">
                    <span className="text-[10px] uppercase tracking-wide text-slate-500">
                      Motion (Stage · Lower · PiP)
                    </span>
                    <select
                      value={value.surfaces.motion}
                      onChange={(e) =>
                        patch({
                          surfaces: {
                            ...value.surfaces,
                            motion: e.target.value as WebPollDisplayStyle['surfaces']['motion'],
                          },
                        })
                      }
                      className={selectCls}
                    >
                      <option value="off">Off</option>
                      <option value="reveal">Fade — same on all surfaces</option>
                      <option value="grow">Fade + grow — same on all surfaces</option>
                    </select>
                  </label>
                  <div className={`flex flex-col gap-0.5 ${lowerLive ? '' : 'opacity-50'}`}>
                    <span className="text-[10px] uppercase tracking-wide text-slate-500">
                      Lower height
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {LOWER_HEIGHT_OPTIONS.map((opt) => (
                        <Chip
                          key={opt.id}
                          active={(value.surfaces.lowerHeight || 'standard') === opt.id}
                          disabled={!lowerLive}
                          title={lowerLive ? opt.hint : 'Only affects the Lower preview'}
                          onClick={() =>
                            patch({
                              surfaces: {
                                ...value.surfaces,
                                lowerHeight: opt.id as LowerHeightId,
                              },
                            })
                          }
                        >
                          {opt.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                  <div
                    className={`flex flex-col gap-0.5 ${
                      lowerLive &&
                      (value.resultStyle === 'pie' || value.resultStyle === 'donut')
                        ? ''
                        : 'opacity-50'
                    }`}
                  >
                    <span className="text-[10px] uppercase tracking-wide text-slate-500">
                      Lower chart side
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {LOWER_CHART_SIDE_OPTIONS.map((opt) => (
                        <Chip
                          key={opt.id}
                          active={(value.surfaces.lowerChartSide || 'right') === opt.id}
                          disabled={
                            !lowerLive ||
                            (value.resultStyle !== 'pie' && value.resultStyle !== 'donut')
                          }
                          title={
                            lowerLive &&
                            (value.resultStyle === 'pie' || value.resultStyle === 'donut')
                              ? opt.hint
                              : 'Only for Lower pie / donut'
                          }
                          onClick={() =>
                            patch({
                              surfaces: {
                                ...value.surfaces,
                                lowerChartSide: opt.id as LowerChartSideId,
                              },
                            })
                          }
                        >
                          {opt.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                  <label
                    className={`flex flex-col gap-0.5 ${lowerOverflowLive ? '' : 'opacity-50'}`}
                  >
                    <span className="text-[10px] uppercase tracking-wide text-slate-500">
                      Lower overflow
                    </span>
                    <select
                      value={value.surfaces.lowerOverflow}
                      onChange={(e) =>
                        patch({
                          surfaces: {
                            ...value.surfaces,
                            lowerOverflow: e.target
                              .value as WebPollDisplayStyle['surfaces']['lowerOverflow'],
                          },
                        })
                      }
                      className={selectCls}
                      disabled={!lowerOverflowLive}
                      title={
                        lowerOverflowLive
                          ? 'How Lower handles many options'
                          : 'Only affects Lower preview with bars / leaderboard'
                      }
                    >
                      <option value="squeeze">Squeeze all</option>
                      <option value="rotate">Cap at 4</option>
                    </select>
                  </label>
                  <label className={`flex flex-col gap-0.5 ${pipLive ? '' : 'opacity-50'}`}>
                    <span className="text-[10px] uppercase tracking-wide text-slate-500">
                      PiP place
                    </span>
                    <select
                      value={value.surfaces.pipPlacement}
                      onChange={(e) =>
                        patch({
                          surfaces: {
                            ...value.surfaces,
                            pipPlacement: e.target
                              .value as WebPollDisplayStyle['surfaces']['pipPlacement'],
                          },
                        })
                      }
                      className={selectCls}
                      disabled={!pipLive}
                      title={pipLive ? undefined : 'Only affects the PiP preview'}
                    >
                      <option value="br">Bottom right</option>
                      <option value="bl">Bottom left</option>
                      <option value="tr">Top right</option>
                      <option value="tl">Top left</option>
                    </select>
                  </label>
                  <label className={`flex flex-col gap-0.5 ${pipLive ? '' : 'opacity-50'}`}>
                    <span className="text-[10px] uppercase tracking-wide text-slate-500">
                      PiP size
                    </span>
                    <select
                      value={value.surfaces.pipScale}
                      onChange={(e) =>
                        patch({
                          surfaces: {
                            ...value.surfaces,
                            pipScale: e.target
                              .value as WebPollDisplayStyle['surfaces']['pipScale'],
                          },
                        })
                      }
                      className={selectCls}
                      disabled={!pipLive}
                      title={pipLive ? undefined : 'Only affects the PiP preview'}
                    >
                      <option value="s">S · 22%</option>
                      <option value="m">M · 28%</option>
                      <option value="l">L · 34%</option>
                      <option value="xl">XL · 42%</option>
                    </select>
                  </label>
                  <div className={`flex flex-col gap-0.5 ${pipLive ? '' : 'opacity-50'}`}>
                    <span className="text-[10px] uppercase tracking-wide text-slate-500">
                      PiP height
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {PIP_HEIGHT_OPTIONS.map((opt) => (
                        <Chip
                          key={opt.id}
                          active={(value.surfaces.pipHeight || 'compact') === opt.id}
                          disabled={!pipLive}
                          title={pipLive ? opt.hint : 'Only affects the PiP preview'}
                          onClick={() =>
                            patch({
                              surfaces: {
                                ...value.surfaces,
                                pipHeight: opt.id as PipHeightId,
                              },
                            })
                          }
                        >
                          {opt.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="order-1 lg:order-2 mb-3 lg:mb-0 lg:sticky lg:top-3 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-2.5">
          {previewPane}
        </div>
      </div>
    </div>
  );
}

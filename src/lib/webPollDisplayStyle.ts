/**
 * Per-poll display / results styling (saved on event_web_polls.display_style).
 * Keep presets in sync with lib/web-polls.js COLOR_PRESET_COLORS.
 */

import type { WebPollType } from './webPolls';

export type ResultStyleId =
  | 'bars'
  | 'vertical'
  | 'donut'
  | 'pie'
  | 'winner'
  | 'leaderboard'
  | 'ab'
  | 'histogram';

/** @deprecated Prefer barThickness — kept for older saved styles. */
export type BarStyleId = 'fill' | 'track';

/** Largest → smallest */
export type BarThicknessId = 'xxl' | 'xl' | 'large' | 'medium' | 'regular' | 'skinny';
/** Vertical space between bar / list rows on a surface. */
export type BarGapId = 'tight' | 'snug' | 'normal' | 'roomy' | 'loose';
export type SurfaceBarKey = 'stage' | 'split' | 'lower' | 'pip';
export type VerticalScaleId = 'tall' | 'compact';
export type SurfaceMotionId = 'off' | 'reveal' | 'grow';
export type LowerOverflowId = 'squeeze' | 'rotate';
/** Lower-third plate height in the 16∶9 frame (standard = current L3). */
export type LowerHeightId = 'standard' | 'tall' | 'xl';
/** Which side the pie/donut sits on in the lower-third band. */
export type LowerChartSideId = 'left' | 'right';
export type PipPlacementId = 'br' | 'bl' | 'tr' | 'tl';
export type PipScaleId = 's' | 'm' | 'l' | 'xl';
/** PiP plate height via aspect ratio (width still from pipScale). */
export type PipHeightId = 'compact' | 'standard' | 'tall';
export type StagePositionId = 'upper' | 'mid' | 'lower';
export type StageLayoutId = 'full' | 'split';
/** Full-bleed edge-to-edge vs classic inset stage plate. */
export type StageFrameId = 'inset' | 'full';
export type StageSplitSizeId = 'half' | 'third';
export type StageSplitSideId = 'left' | 'right';
export type TitleAlignId = 'left' | 'center' | 'right';
/** Plate + bar corner treatment */
export type CornerStyleId = 'rounded' | 'square';

/** Full per-surface look — title, plate chrome, bar size, Y gap. */
export type SurfaceLayout = {
  thickness: BarThicknessId;
  gap: BarGapId;
  showTitle: boolean;
  showVoteCount: boolean;
  titleAlign: TitleAlignId;
  showBackground: boolean;
  showBorder: boolean;
  backgroundColor: string;
  backgroundOpacity: number;
  borderColor: string;
  borderOpacity: number;
  borderWidthPx: number;
  /** Rounded (default) vs sharp square corners on plate and bars */
  cornerStyle: CornerStyleId;
};
/** @deprecated Use SurfaceLayout */
export type SurfaceBarLayout = Pick<SurfaceLayout, 'thickness' | 'gap'>;
export type SurfaceLayoutsByKey = Record<SurfaceBarKey, SurfaceLayout>;
/** @deprecated Use SurfaceLayoutsByKey */
export type SurfaceBarsByKey = SurfaceLayoutsByKey;

export type ResultLook = {
  showPct: boolean;
  showCounts: boolean;
  showLabels: boolean;
  accentBars: boolean;
};

export type WebPollSurfacesStyle = {
  motion: SurfaceMotionId;
  lowerOverflow: LowerOverflowId;
  /** Lower-third band height — standard keeps the classic L3; tall/xl fit more rows */
  lowerHeight: LowerHeightId;
  /** Pie/donut side in the lower-third (legend fills the other side) */
  lowerChartSide: LowerChartSideId;
  pipPlacement: PipPlacementId;
  pipScale: PipScaleId;
  /** PiP plate aspect — taller plates leave room for pie legend / more rows */
  pipHeight: PipHeightId;
  /** Where the results block sits in the 16∶9 stage frame (full layout) */
  stagePosition: StagePositionId;
  /** Full-bleed plate vs left/right split panel */
  stageLayout: StageLayoutId;
  /** Stage plate margin: classic inset or edge-to-edge on the 16∶9 */
  stageFrame: StageFrameId;
  stageSplitSize: StageSplitSizeId;
  stageSplitSide: StageSplitSideId;
  /** Broadcast control: surfaces animate on when true, off when false */
  onAir: boolean;
  /**
   * Legacy globals — still used by Results preview. Prefer `layout[surface]` for
   * Stage / Split / Lower / PiP. Kept in sync with Stage when that surface is edited.
   */
  showBackground: boolean;
  showBorder: boolean;
  showTitle: boolean;
  showVoteCount: boolean;
  titleAlign: TitleAlignId;
  backgroundColor: string;
  backgroundOpacity: number;
  borderColor: string;
  borderOpacity: number;
  borderWidthPx: number;
  /** Per-surface title / chrome / bar size / Y gap */
  layout: SurfaceLayoutsByKey;
  /** @deprecated Prefer layout — still read on normalize for older saves */
  bars?: SurfaceBarsByKey;
};

export type WebPollDisplayStyle = {
  resultStyle: ResultStyleId;
  /** XXL → Skinny fill/track steps for stage bars */
  barThickness: BarThicknessId;
  /** Derived from barThickness for older readers (fill | track). */
  barStyle: BarStyleId;
  verticalScale: VerticalScaleId;
  look: ResultLook;
  colorPresetId: string;
  surfaces: WebPollSurfacesStyle;
};

export type ColorPresetGroup = 'various' | 'monotone';

export type ColorPreset = {
  id: string;
  label: string;
  group: ColorPresetGroup;
  colors: string[];
};

export const RESULT_STYLES: {
  id: ResultStyleId;
  label: string;
  forTypes: WebPollType[];
}[] = [
  { id: 'bars', label: 'Horizontal bars', forTypes: ['single', 'multi', 'yesno', 'ranked'] },
  { id: 'vertical', label: 'Vertical bars', forTypes: ['single', 'multi', 'yesno', 'ranked'] },
  { id: 'donut', label: 'Donut', forTypes: ['single', 'yesno'] },
  { id: 'pie', label: 'Pie', forTypes: ['single', 'yesno'] },
  { id: 'winner', label: 'Winner focus', forTypes: ['single', 'yesno', 'ranked'] },
  { id: 'leaderboard', label: 'Leaderboard race', forTypes: ['single', 'multi', 'ranked'] },
  { id: 'ab', label: 'A / B side-by-side', forTypes: ['yesno'] },
  { id: 'histogram', label: 'Rating histogram', forTypes: ['rating'] },
];

export const BAR_THICKNESS_OPTIONS: {
  id: BarThicknessId;
  label: string;
  hint: string;
}[] = [
  { id: 'xxl', label: 'XXL', hint: 'Max fill — bars share the full stage body' },
  { id: 'xl', label: 'XL', hint: 'Extra-large fill bars' },
  { id: 'large', label: 'Large', hint: 'Large fill bars' },
  { id: 'medium', label: 'Medium', hint: 'Medium fill bars' },
  { id: 'regular', label: 'Regular', hint: 'Standard fill bars' },
  { id: 'skinny', label: 'Skinny', hint: 'Label above a slim track' },
];

export const BAR_GAP_OPTIONS: {
  id: BarGapId;
  label: string;
  hint: string;
}[] = [
  { id: 'tight', label: 'Tight', hint: 'Minimal space between rows' },
  { id: 'snug', label: 'Snug', hint: 'Slight gap between rows' },
  { id: 'normal', label: 'Normal', hint: 'Default row spacing' },
  { id: 'roomy', label: 'Roomy', hint: 'Extra space between rows' },
  { id: 'loose', label: 'Loose', hint: 'Maximum space between rows' },
];

export const SURFACE_BAR_KEYS: SurfaceBarKey[] = ['stage', 'split', 'lower', 'pip'];

export function defaultSurfaceLayout(
  thickness: BarThicknessId = 'regular',
  chrome?: Partial<SurfaceLayout>
): SurfaceLayout {
  return {
    thickness,
    gap: 'normal',
    showTitle: true,
    showVoteCount: true,
    titleAlign: 'left',
    showBackground: true,
    showBorder: true,
    backgroundColor: '#070b14',
    backgroundOpacity: 82,
    borderColor: '#ffffff',
    borderOpacity: 14,
    borderWidthPx: 1,
    cornerStyle: 'rounded',
    ...chrome,
    thickness: chrome?.thickness ?? thickness,
  };
}

export function defaultSurfaceLayouts(
  thickness: BarThicknessId = 'regular',
  chrome?: Partial<SurfaceLayout>
): SurfaceLayoutsByKey {
  const one = defaultSurfaceLayout(thickness, chrome);
  return {
    stage: { ...one },
    split: { ...one },
    lower: { ...one },
    pip: { ...one },
  };
}

/** @deprecated Prefer defaultSurfaceLayouts */
export function defaultSurfaceBars(thickness: BarThicknessId = 'regular'): SurfaceBarsByKey {
  return defaultSurfaceLayouts(thickness);
}

export const LOWER_HEIGHT_OPTIONS: {
  id: LowerHeightId;
  label: string;
  hint: string;
  /** Frame height % for the lower-third plate */
  heightPct: number;
}[] = [
  { id: 'standard', label: 'Standard', hint: 'Classic lower-third height', heightPct: 30 },
  { id: 'tall', label: 'Tall', hint: 'Extra room for more / thicker rows', heightPct: 40 },
  { id: 'xl', label: 'XL', hint: 'Tallest L3 band for packed options', heightPct: 50 },
];

export const CORNER_STYLE_OPTIONS: {
  id: CornerStyleId;
  label: string;
  hint: string;
}[] = [
  { id: 'rounded', label: 'Rounded', hint: 'Soft rounded corners on plate and bars' },
  { id: 'square', label: 'Square', hint: 'Sharp square corners — no rounding' },
];

export function resolveCornerStyle(raw: unknown, fallback: CornerStyleId = 'rounded'): CornerStyleId {
  const s = String(raw || '')
    .trim()
    .toLowerCase();
  return s === 'square' || s === 'rounded' ? s : fallback;
}

/** Swap a Tailwind rounded-* class for square when needed. */
export function cornerClass(style: CornerStyleId | undefined, roundedClass: string): string {
  return style === 'square' ? 'rounded-none' : roundedClass;
}

/** Numeric radius for inline styles (0 when square). */
export function cornerRadiusPx(style: CornerStyleId | undefined, roundedPx: number): number {
  return style === 'square' ? 0 : roundedPx;
}

export function lowerBandHeightPct(height: LowerHeightId | undefined | null): number {
  const hit = LOWER_HEIGHT_OPTIONS.find((o) => o.id === height);
  return hit?.heightPct ?? 30;
}

export const PIP_HEIGHT_OPTIONS: {
  id: PipHeightId;
  label: string;
  hint: string;
  /** CSS aspect-ratio value (width / height) */
  aspect: string;
}[] = [
  { id: 'compact', label: 'Compact', hint: 'Classic 4∶3 PiP', aspect: '4 / 3' },
  { id: 'standard', label: 'Standard', hint: 'Square — more vertical room', aspect: '1 / 1' },
  { id: 'tall', label: 'Tall', hint: 'Portrait PiP for pie + legend / packed rows', aspect: '3 / 4' },
];

export function pipAspectRatio(height: PipHeightId | undefined | null): string {
  const hit = PIP_HEIGHT_OPTIONS.find((o) => o.id === height);
  return hit?.aspect ?? '4 / 3';
}

export const LOWER_CHART_SIDE_OPTIONS: {
  id: LowerChartSideId;
  label: string;
  hint: string;
}[] = [
  { id: 'left', label: 'Chart left', hint: 'Pie/donut on the left · legend on the right' },
  { id: 'right', label: 'Chart right', hint: 'Pie/donut on the right · legend on the left' },
];

export const STAGE_POSITION_OPTIONS: {
  id: StagePositionId;
  label: string;
}[] = [
  { id: 'upper', label: 'Upper' },
  { id: 'mid', label: 'Mid' },
  { id: 'lower', label: 'Lower' },
];

export const STAGE_LAYOUT_OPTIONS: {
  id: StageLayoutId;
  label: string;
}[] = [
  { id: 'full', label: 'Full' },
  { id: 'split', label: 'Split' },
];

export const STAGE_FRAME_OPTIONS: {
  id: StageFrameId;
  label: string;
  hint: string;
  /** Absolute inset % on each edge (0 = edge-to-edge) */
  insetPct: number;
}[] = [
  { id: 'inset', label: 'Inset', hint: 'Classic stage plate with margin', insetPct: 4 },
  { id: 'full', label: 'Full screen', hint: 'Edge-to-edge on the 16∶9 frame', insetPct: 0 },
];

export function stageFrameInsetPct(frame: StageFrameId | undefined | null): number {
  const hit = STAGE_FRAME_OPTIONS.find((o) => o.id === frame);
  return hit?.insetPct ?? 4;
}

export const STAGE_SPLIT_SIZE_OPTIONS: {
  id: StageSplitSizeId;
  label: string;
}[] = [
  { id: 'third', label: '⅓' },
  { id: 'half', label: '½' },
];

export const STAGE_SPLIT_SIDE_OPTIONS: {
  id: StageSplitSideId;
  label: string;
}[] = [
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
];

export const TITLE_ALIGN_OPTIONS: {
  id: TitleAlignId;
  label: string;
}[] = [
  { id: 'left', label: 'Left' },
  { id: 'center', label: 'Center' },
  { id: 'right', label: 'Right' },
];

export const COLOR_PRESETS: ColorPreset[] = [
  {
    id: 'spectrum',
    label: 'Spectrum',
    group: 'various',
    colors: ['#38bdf8', '#a78bfa', '#34d399', '#f472b6', '#fbbf24', '#fb923c', '#2dd4bf', '#94a3b8'],
  },
  {
    id: 'cool',
    label: 'Cool',
    group: 'various',
    colors: ['#22d3ee', '#38bdf8', '#818cf8', '#a78bfa', '#67e8f9', '#60a5fa', '#c4b5fd', '#5eead4'],
  },
  {
    id: 'warm',
    label: 'Warm',
    group: 'various',
    colors: ['#f87171', '#fb923c', '#fbbf24', '#f472b6', '#ef4444', '#f59e0b', '#e11d48', '#fdba74'],
  },
  {
    id: 'neon',
    label: 'Neon',
    group: 'various',
    colors: ['#22d3ee', '#a3e635', '#e879f9', '#facc15', '#fb7185', '#4ade80', '#38bdf8', '#f97316'],
  },
  {
    id: 'pastel',
    label: 'Pastel',
    group: 'various',
    colors: ['#7dd3fc', '#c4b5fd', '#86efac', '#fda4af', '#fde68a', '#fdba74', '#5eead4', '#cbd5e1'],
  },
  {
    id: 'mono-amber',
    label: 'Amber',
    group: 'monotone',
    colors: ['#fef3c7', '#fde68a', '#fcd34d', '#fbbf24', '#f59e0b', '#d97706', '#b45309', '#92400e'],
  },
  {
    id: 'mono-sky',
    label: 'Sky',
    group: 'monotone',
    colors: ['#e0f2fe', '#bae6fd', '#7dd3fc', '#38bdf8', '#0ea5e9', '#0284c7', '#0369a1', '#075985'],
  },
  {
    id: 'mono-violet',
    label: 'Violet',
    group: 'monotone',
    colors: ['#ede9fe', '#ddd6fe', '#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#6d28d9', '#5b21b6'],
  },
  {
    id: 'mono-emerald',
    label: 'Emerald',
    group: 'monotone',
    colors: ['#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857', '#065f46'],
  },
  {
    id: 'mono-rose',
    label: 'Rose',
    group: 'monotone',
    colors: ['#ffe4e6', '#fecdd3', '#fda4af', '#fb7185', '#f43f5e', '#e11d48', '#be123c', '#9f1239'],
  },
  {
    id: 'mono-slate',
    label: 'Slate',
    group: 'monotone',
    colors: ['#f1f5f9', '#e2e8f0', '#cbd5e1', '#94a3b8', '#64748b', '#475569', '#334155', '#1e293b'],
  },
];

export const DEFAULT_DISPLAY_STYLE: WebPollDisplayStyle = {
  resultStyle: 'bars',
  barThickness: 'regular',
  barStyle: 'fill',
  verticalScale: 'tall',
  look: {
    showPct: true,
    showCounts: true,
    showLabels: true,
    accentBars: true,
  },
  colorPresetId: 'spectrum',
  surfaces: {
    motion: 'grow',
    lowerOverflow: 'squeeze',
    lowerHeight: 'standard',
    lowerChartSide: 'right',
    pipPlacement: 'br',
    pipScale: 'l',
    pipHeight: 'compact',
    stagePosition: 'mid',
    stageLayout: 'full',
    stageFrame: 'inset',
    stageSplitSize: 'half',
    stageSplitSide: 'right',
    onAir: false,
    showBackground: true,
    showBorder: true,
    showTitle: true,
    showVoteCount: true,
    titleAlign: 'left',
    backgroundColor: '#070b14',
    backgroundOpacity: 82,
    borderColor: '#ffffff',
    borderOpacity: 14,
    borderWidthPx: 1,
    layout: defaultSurfaceLayouts('regular'),
  },
};

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeHexColor(raw: unknown, fallback: string): string {
  const s = String(raw || '')
    .trim();
  if (HEX_COLOR_RE.test(s)) {
    if (s.length === 4) {
      const [, r, g, b] = s;
      return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
    return s.toLowerCase();
  }
  return fallback;
}

export function clampPct(raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function clampBorderWidthPx(raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(16, Math.round(n)));
}

/** Hex + 0–100 opacity → rgba() for plate chrome. */
export function hexWithOpacity(hex: string, opacityPct: number): string {
  const normalized = normalizeHexColor(hex, '#070b14').slice(1);
  const full =
    normalized.length === 3
      ? normalized
          .split('')
          .map((c) => c + c)
          .join('')
      : normalized.slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return `rgba(7, 11, 20, ${(clampPct(opacityPct, 82) / 100).toFixed(3)})`;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const a = clampPct(opacityPct, 82) / 100;
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

/** Plate fill / stroke fields (global surfaces or per-surface layout). */
export type PlateChrome = {
  showBackground?: boolean;
  showBorder?: boolean;
  backgroundColor?: string;
  backgroundOpacity?: number;
  borderColor?: string;
  borderOpacity?: number;
  borderWidthPx?: number;
};

export function plateBackgroundCss(chrome: PlateChrome): string {
  if (chrome.showBackground === false) return 'transparent';
  return hexWithOpacity(
    chrome.backgroundColor || DEFAULT_DISPLAY_STYLE.surfaces.backgroundColor,
    chrome.backgroundOpacity ?? DEFAULT_DISPLAY_STYLE.surfaces.backgroundOpacity
  );
}

export function plateBorderCss(chrome: PlateChrome): string {
  // Kept for callers that still set `border:` — prefer plateOutsetBorderShadow.
  const width = clampBorderWidthPx(
    chrome.borderWidthPx,
    DEFAULT_DISPLAY_STYLE.surfaces.borderWidthPx
  );
  if (chrome.showBorder === false || width <= 0) {
    return '0 solid transparent';
  }
  const color = hexWithOpacity(
    chrome.borderColor || DEFAULT_DISPLAY_STYLE.surfaces.borderColor,
    chrome.borderOpacity ?? DEFAULT_DISPLAY_STYLE.surfaces.borderOpacity
  );
  return `${width}px solid ${color}`;
}

/**
 * Outset plate stroke — sits outside the fill (not inset into content via border-box).
 * Use as boxShadow; keep border transparent so layout size stays stable.
 */
export function plateOutsetBorderShadow(chrome: PlateChrome): string | undefined {
  const width = clampBorderWidthPx(
    chrome.borderWidthPx,
    DEFAULT_DISPLAY_STYLE.surfaces.borderWidthPx
  );
  if (chrome.showBorder === false || width <= 0) return undefined;
  const color = hexWithOpacity(
    chrome.borderColor || DEFAULT_DISPLAY_STYLE.surfaces.borderColor,
    chrome.borderOpacity ?? DEFAULT_DISPLAY_STYLE.surfaces.borderOpacity
  );
  return `0 0 0 ${width}px ${color}`;
}

export function getColorPreset(id: string): ColorPreset {
  return COLOR_PRESETS.find((p) => p.id === id) || COLOR_PRESETS[0];
}

export function stylesForPollType(pollType: WebPollType) {
  return RESULT_STYLES.filter((s) => s.forTypes.includes(pollType));
}

export function barStyleFromThickness(thickness: BarThicknessId): BarStyleId {
  return thickness === 'skinny' ? 'track' : 'fill';
}

/** How much of the stage body the bar stack occupies (samples XXL ≈ 100%). */
export function stageBandHeightPct(thickness: BarThicknessId): number {
  switch (thickness) {
    case 'xxl':
      return 100;
    case 'xl':
      return 92;
    case 'large':
      return 82;
    case 'medium':
      return 72;
    case 'regular':
      return 62;
    case 'skinny':
      return 54;
    default:
      return 62;
  }
}

/** @deprecated Prefer stageItemGapCqh — gap is independent of thickness now. */
export function stageBandGapPct(thickness: BarThicknessId): number {
  switch (thickness) {
    case 'xxl':
      return 2.8;
    case 'xl':
      return 3.4;
    case 'large':
      return 4.2;
    case 'medium':
      return 5;
    case 'regular':
      return 6;
    case 'skinny':
      return 7.5;
    default:
      return 6;
  }
}

/** Stage / Split vertical gap between items (container query height %). */
export function stageItemGapCqh(gap: BarGapId): number {
  switch (gap) {
    case 'tight':
      return 1.2;
    case 'snug':
      return 2.4;
    case 'normal':
      return 4;
    case 'roomy':
      return 6.5;
    case 'loose':
      return 9;
    default:
      return 4;
  }
}

/** How wide a vertical fill sits inside its equal column (mirrors horizontal weight). */
export function verticalBarWidthPct(thickness: BarThicknessId): number {
  switch (thickness) {
    case 'xxl':
      return 100;
    case 'xl':
      return 86;
    case 'large':
      return 74;
    case 'medium':
      return 62;
    case 'regular':
      return 52;
    case 'skinny':
      return 28;
    default:
      return 52;
  }
}

/** Control / results mini row height in px. */
export function controlBarHeightPx(thickness: BarThicknessId): number {
  switch (thickness) {
    case 'xxl':
      return 52;
    case 'xl':
      return 44;
    case 'large':
      return 38;
    case 'medium':
      return 32;
    case 'regular':
      return 26;
    case 'skinny':
      return 6;
    default:
      return 26;
  }
}

/** Fixed row height for Lower / PiP horizontal fill bars (clear XXL→Skinny steps). */
export function lowerBarHeightPx(thickness: BarThicknessId): number {
  switch (thickness) {
    case 'xxl':
      return 38;
    case 'xl':
      return 30;
    case 'large':
      return 24;
    case 'medium':
      return 18;
    case 'regular':
      return 12;
    case 'skinny':
      return 4;
    default:
      return 12;
  }
}

/** @deprecated Prefer denseItemGapPx — gap is independent of thickness now. */
export function lowerBarGapPx(thickness: BarThicknessId): number {
  switch (thickness) {
    case 'xxl':
      return 4;
    case 'xl':
      return 5;
    case 'large':
      return 5;
    case 'medium':
      return 6;
    case 'regular':
      return 6;
    case 'skinny':
      return 7;
    default:
      return 6;
  }
}

/** Lower / PiP vertical gap between items (px). */
export function denseItemGapPx(gap: BarGapId): number {
  switch (gap) {
    case 'tight':
      return 2;
    case 'snug':
      return 4;
    case 'normal':
      return 6;
    case 'roomy':
      return 10;
    case 'loose':
      return 14;
    default:
      return 6;
  }
}

const BAR_GAP_SET = new Set<string>(BAR_GAP_OPTIONS.map((o) => o.id));

export function resolveBarGap(raw: unknown, fallback: BarGapId = 'normal'): BarGapId {
  const g = String(raw || '')
    .trim()
    .toLowerCase();
  if (BAR_GAP_SET.has(g)) return g as BarGapId;
  return fallback;
}

function chromeFromGlobals(surf: {
  showTitle?: boolean;
  showVoteCount?: boolean;
  titleAlign?: TitleAlignId;
  showBackground?: boolean;
  showBorder?: boolean;
  backgroundColor?: string;
  backgroundOpacity?: number;
  borderColor?: string;
  borderOpacity?: number;
  borderWidthPx?: number;
}): Partial<SurfaceLayout> {
  return {
    showTitle: surf.showTitle !== false,
    showVoteCount: surf.showVoteCount !== false,
    titleAlign:
      surf.titleAlign === 'center' || surf.titleAlign === 'right' || surf.titleAlign === 'left'
        ? surf.titleAlign
        : 'left',
    showBackground: surf.showBackground !== false,
    showBorder: surf.showBorder !== false,
    backgroundColor: normalizeHexColor(
      surf.backgroundColor,
      DEFAULT_DISPLAY_STYLE.surfaces.backgroundColor
    ),
    backgroundOpacity: clampPct(
      surf.backgroundOpacity,
      DEFAULT_DISPLAY_STYLE.surfaces.backgroundOpacity
    ),
    borderColor: normalizeHexColor(
      surf.borderColor,
      DEFAULT_DISPLAY_STYLE.surfaces.borderColor
    ),
    borderOpacity: clampPct(
      surf.borderOpacity,
      DEFAULT_DISPLAY_STYLE.surfaces.borderOpacity
    ),
    borderWidthPx: clampBorderWidthPx(
      surf.borderWidthPx,
      DEFAULT_DISPLAY_STYLE.surfaces.borderWidthPx
    ),
  };
}

export function surfaceLayout(
  surfaces: WebPollSurfacesStyle,
  key: SurfaceBarKey,
  fallbackThickness: BarThicknessId = 'regular'
): SurfaceLayout {
  const fromLayout = surfaces.layout?.[key];
  if (fromLayout) {
    return {
      ...defaultSurfaceLayout(fallbackThickness, chromeFromGlobals(surfaces)),
      ...fromLayout,
      thickness: resolveBarThickness(fromLayout.thickness) || fallbackThickness,
      gap: resolveBarGap(fromLayout.gap),
      titleAlign:
        fromLayout.titleAlign === 'center' ||
        fromLayout.titleAlign === 'right' ||
        fromLayout.titleAlign === 'left'
          ? fromLayout.titleAlign
          : 'left',
      cornerStyle: resolveCornerStyle(fromLayout.cornerStyle, 'rounded'),
    };
  }
  const fromBars = surfaces.bars?.[key];
  if (fromBars) {
    return defaultSurfaceLayout(fallbackThickness, {
      ...chromeFromGlobals(surfaces),
      thickness: resolveBarThickness(fromBars.thickness) || fallbackThickness,
      gap: resolveBarGap(fromBars.gap),
    });
  }
  return defaultSurfaceLayout(fallbackThickness, chromeFromGlobals(surfaces));
}

/** @deprecated Prefer surfaceLayout */
export function surfaceBarLayout(
  surfaces: WebPollSurfacesStyle,
  key: SurfaceBarKey,
  fallbackThickness: BarThicknessId = 'regular'
): SurfaceBarLayout {
  const full = surfaceLayout(surfaces, key, fallbackThickness);
  return { thickness: full.thickness, gap: full.gap };
}

function parseSurfaceLayoutEntry(
  entry: Record<string, unknown> | null | undefined,
  fallback: SurfaceLayout
): SurfaceLayout {
  if (!entry) return { ...fallback };
  const rawT = entry.thickness ?? entry.barThickness;
  const titleAlignRaw = String(entry.titleAlign ?? entry.title_align ?? fallback.titleAlign)
    .trim()
    .toLowerCase();
  const titleAlign: TitleAlignId =
    titleAlignRaw === 'center' || titleAlignRaw === 'right' || titleAlignRaw === 'left'
      ? titleAlignRaw
      : fallback.titleAlign;
  return {
    thickness:
      rawT != null && String(rawT).trim() !== ''
        ? resolveBarThickness(rawT)
        : fallback.thickness,
    gap: resolveBarGap(entry.gap ?? entry.barGap, fallback.gap),
    showTitle: entry.showTitle !== false && entry.show_title !== false,
    showVoteCount: entry.showVoteCount !== false && entry.show_vote_count !== false,
    titleAlign,
    showBackground: entry.showBackground !== false && entry.show_background !== false,
    showBorder: entry.showBorder !== false && entry.show_border !== false,
    backgroundColor: normalizeHexColor(
      entry.backgroundColor ?? entry.background_color,
      fallback.backgroundColor
    ),
    backgroundOpacity: clampPct(
      entry.backgroundOpacity ?? entry.background_opacity,
      fallback.backgroundOpacity
    ),
    borderColor: normalizeHexColor(
      entry.borderColor ?? entry.border_color,
      fallback.borderColor
    ),
    borderOpacity: clampPct(
      entry.borderOpacity ?? entry.border_opacity,
      fallback.borderOpacity
    ),
    borderWidthPx: clampBorderWidthPx(
      entry.borderWidthPx ?? entry.border_width_px,
      fallback.borderWidthPx
    ),
    cornerStyle: resolveCornerStyle(
      entry.cornerStyle ?? entry.corner_style,
      fallback.cornerStyle || 'rounded'
    ),
  };
}

function normalizeSurfaceLayouts(
  surfSrc: Record<string, unknown>,
  fallbackThickness: BarThicknessId,
  globalChrome: Partial<SurfaceLayout>
): SurfaceLayoutsByKey {
  const fallback = defaultSurfaceLayout(fallbackThickness, globalChrome);
  const layoutRaw =
    surfSrc.layout && typeof surfSrc.layout === 'object' && !Array.isArray(surfSrc.layout)
      ? (surfSrc.layout as Record<string, unknown>)
      : null;
  const barsRaw =
    surfSrc.bars && typeof surfSrc.bars === 'object' && !Array.isArray(surfSrc.bars)
      ? (surfSrc.bars as Record<string, unknown>)
      : null;

  const out = defaultSurfaceLayouts(fallbackThickness, globalChrome);
  for (const key of SURFACE_BAR_KEYS) {
    const fromLayout = layoutRaw?.[key];
    const fromBars = barsRaw?.[key];
    if (fromLayout && typeof fromLayout === 'object' && !Array.isArray(fromLayout)) {
      out[key] = parseSurfaceLayoutEntry(fromLayout as Record<string, unknown>, fallback);
    } else if (fromBars && typeof fromBars === 'object' && !Array.isArray(fromBars)) {
      // Older bars-only saves: keep thickness/gap, inherit global chrome.
      const b = fromBars as Record<string, unknown>;
      out[key] = parseSurfaceLayoutEntry(
        { ...b, ...globalChrome, thickness: b.thickness ?? b.barThickness },
        fallback
      );
    } else {
      out[key] = { ...fallback };
    }
  }
  return out;
}

const BAR_THICKNESS_SET = new Set<string>(BAR_THICKNESS_OPTIONS.map((o) => o.id));

/** Map retired ids → current scale. */
const LEGACY_THICKNESS: Record<string, BarThicknessId> = {
  fat: 'xl',
  thick: 'medium',
  thin: 'skinny',
};

export function resolveBarThickness(raw: unknown, legacyBarStyle?: unknown): BarThicknessId {
  const t = String(raw || '')
    .trim()
    .toLowerCase();
  if (BAR_THICKNESS_SET.has(t)) return t as BarThicknessId;
  if (LEGACY_THICKNESS[t]) return LEGACY_THICKNESS[t];
  const legacy = String(legacyBarStyle || '')
    .trim()
    .toLowerCase();
  if (legacy === 'track') return 'skinny';
  if (legacy === 'fill') return 'regular';
  return DEFAULT_DISPLAY_STYLE.barThickness;
}

export function normalizeWebPollDisplayStyle(
  raw: unknown,
  pollType?: WebPollType | string | null
): WebPollDisplayStyle {
  const src =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const lookSrc =
    src.look && typeof src.look === 'object'
      ? (src.look as Record<string, unknown>)
      : {};
  const surfSrc =
    src.surfaces && typeof src.surfaces === 'object'
      ? (src.surfaces as Record<string, unknown>)
      : {};

  const type = String(pollType || '').toLowerCase() as WebPollType | '';
  const allowed = type ? stylesForPollType(type as WebPollType) : RESULT_STYLES;
  let resultStyle = String(src.resultStyle || src.result_style || DEFAULT_DISPLAY_STYLE.resultStyle)
    .trim()
    .toLowerCase() as ResultStyleId;
  if (!allowed.some((s) => s.id === resultStyle)) {
    resultStyle = (allowed[0]?.id || DEFAULT_DISPLAY_STYLE.resultStyle) as ResultStyleId;
  }

  const barThickness = resolveBarThickness(
    src.barThickness ?? src.bar_thickness,
    src.barStyle ?? src.bar_style
  );
  const barStyle = barStyleFromThickness(barThickness);

  const scaleRaw = String(
    src.verticalScale || src.vertical_scale || DEFAULT_DISPLAY_STYLE.verticalScale
  ).toLowerCase();
  const verticalScale: VerticalScaleId = scaleRaw === 'compact' ? 'compact' : 'tall';

  let colorPresetId = String(
    src.colorPresetId || src.color_preset_id || DEFAULT_DISPLAY_STYLE.colorPresetId
  ).trim();
  if (!COLOR_PRESETS.some((p) => p.id === colorPresetId)) {
    colorPresetId = DEFAULT_DISPLAY_STYLE.colorPresetId;
  }

  const motionRaw = String(surfSrc.motion || DEFAULT_DISPLAY_STYLE.surfaces.motion).toLowerCase();
  const motion: SurfaceMotionId =
    motionRaw === 'off' || motionRaw === 'reveal' || motionRaw === 'grow'
      ? motionRaw
      : DEFAULT_DISPLAY_STYLE.surfaces.motion;

  const overflowRaw = String(
    surfSrc.lowerOverflow || surfSrc.lower_overflow || DEFAULT_DISPLAY_STYLE.surfaces.lowerOverflow
  ).toLowerCase();
  const lowerOverflow: LowerOverflowId = overflowRaw === 'rotate' ? 'rotate' : 'squeeze';

  const lowerHeightRaw = String(
    surfSrc.lowerHeight || surfSrc.lower_height || DEFAULT_DISPLAY_STYLE.surfaces.lowerHeight
  ).toLowerCase();
  const lowerHeight: LowerHeightId =
    lowerHeightRaw === 'tall' || lowerHeightRaw === 'xl' || lowerHeightRaw === 'standard'
      ? lowerHeightRaw
      : DEFAULT_DISPLAY_STYLE.surfaces.lowerHeight;

  const lowerChartSideRaw = String(
    surfSrc.lowerChartSide ||
      surfSrc.lower_chart_side ||
      DEFAULT_DISPLAY_STYLE.surfaces.lowerChartSide
  ).toLowerCase();
  const lowerChartSide: LowerChartSideId =
    lowerChartSideRaw === 'left' || lowerChartSideRaw === 'right'
      ? lowerChartSideRaw
      : DEFAULT_DISPLAY_STYLE.surfaces.lowerChartSide;

  const pipRaw = String(
    surfSrc.pipPlacement || surfSrc.pip_placement || DEFAULT_DISPLAY_STYLE.surfaces.pipPlacement
  ).toLowerCase();
  const pipPlacement: PipPlacementId =
    pipRaw === 'bl' || pipRaw === 'tr' || pipRaw === 'tl' || pipRaw === 'br'
      ? pipRaw
      : DEFAULT_DISPLAY_STYLE.surfaces.pipPlacement;

  const pipScaleRaw = String(
    surfSrc.pipScale || surfSrc.pip_scale || DEFAULT_DISPLAY_STYLE.surfaces.pipScale
  ).toLowerCase();
  const pipScale: PipScaleId =
    pipScaleRaw === 's' || pipScaleRaw === 'm' || pipScaleRaw === 'l' || pipScaleRaw === 'xl'
      ? pipScaleRaw
      : DEFAULT_DISPLAY_STYLE.surfaces.pipScale;

  const pipHeightRaw = String(
    surfSrc.pipHeight || surfSrc.pip_height || DEFAULT_DISPLAY_STYLE.surfaces.pipHeight
  ).toLowerCase();
  const pipHeight: PipHeightId =
    pipHeightRaw === 'standard' || pipHeightRaw === 'tall' || pipHeightRaw === 'compact'
      ? pipHeightRaw
      : DEFAULT_DISPLAY_STYLE.surfaces.pipHeight;

  const stageRaw = String(
    surfSrc.stagePosition || surfSrc.stage_position || DEFAULT_DISPLAY_STYLE.surfaces.stagePosition
  ).toLowerCase();
  const stagePosition: StagePositionId =
    stageRaw === 'upper' || stageRaw === 'mid' || stageRaw === 'lower'
      ? stageRaw
      : DEFAULT_DISPLAY_STYLE.surfaces.stagePosition;

  const layoutRaw = String(
    surfSrc.stageLayout || surfSrc.stage_layout || DEFAULT_DISPLAY_STYLE.surfaces.stageLayout
  ).toLowerCase();
  const stageLayout: StageLayoutId = layoutRaw === 'split' ? 'split' : 'full';

  const frameRaw = String(
    surfSrc.stageFrame || surfSrc.stage_frame || DEFAULT_DISPLAY_STYLE.surfaces.stageFrame
  ).toLowerCase();
  const stageFrame: StageFrameId =
    frameRaw === 'full' || frameRaw === 'inset' ? frameRaw : DEFAULT_DISPLAY_STYLE.surfaces.stageFrame;

  const splitSizeRaw = String(
    surfSrc.stageSplitSize ||
      surfSrc.stage_split_size ||
      DEFAULT_DISPLAY_STYLE.surfaces.stageSplitSize
  ).toLowerCase();
  const stageSplitSize: StageSplitSizeId =
    splitSizeRaw === 'third' ? 'third' : 'half';

  const splitSideRaw = String(
    surfSrc.stageSplitSide ||
      surfSrc.stage_split_side ||
      DEFAULT_DISPLAY_STYLE.surfaces.stageSplitSide
  ).toLowerCase();
  const stageSplitSide: StageSplitSideId =
    splitSideRaw === 'left' ? 'left' : 'right';

  const onAirRaw = surfSrc.onAir ?? surfSrc.on_air;
  const onAir =
    onAirRaw === true ||
    onAirRaw === 1 ||
    String(onAirRaw || '').toLowerCase() === 'true';

  const showBackground =
    surfSrc.showBackground !== false &&
    surfSrc.show_background !== false;
  const showBorder =
    surfSrc.showBorder !== false && surfSrc.show_border !== false;
  const showTitle =
    surfSrc.showTitle !== false && surfSrc.show_title !== false;
  const showVoteCount =
    surfSrc.showVoteCount !== false && surfSrc.show_vote_count !== false;

  const titleAlignRaw = String(
    surfSrc.titleAlign || surfSrc.title_align || DEFAULT_DISPLAY_STYLE.surfaces.titleAlign
  ).toLowerCase();
  const titleAlign: TitleAlignId =
    titleAlignRaw === 'center' || titleAlignRaw === 'right' || titleAlignRaw === 'left'
      ? titleAlignRaw
      : DEFAULT_DISPLAY_STYLE.surfaces.titleAlign;

  const backgroundColor = normalizeHexColor(
    surfSrc.backgroundColor ?? surfSrc.background_color,
    DEFAULT_DISPLAY_STYLE.surfaces.backgroundColor
  );
  const backgroundOpacity = clampPct(
    surfSrc.backgroundOpacity ?? surfSrc.background_opacity,
    DEFAULT_DISPLAY_STYLE.surfaces.backgroundOpacity
  );
  const borderColor = normalizeHexColor(
    surfSrc.borderColor ?? surfSrc.border_color,
    DEFAULT_DISPLAY_STYLE.surfaces.borderColor
  );
  const borderOpacity = clampPct(
    surfSrc.borderOpacity ?? surfSrc.border_opacity,
    DEFAULT_DISPLAY_STYLE.surfaces.borderOpacity
  );
  const borderWidthPx = clampBorderWidthPx(
    surfSrc.borderWidthPx ?? surfSrc.border_width_px,
    DEFAULT_DISPLAY_STYLE.surfaces.borderWidthPx
  );
  const globalChrome: Partial<SurfaceLayout> = {
    showTitle,
    showVoteCount,
    titleAlign,
    showBackground,
    showBorder,
    backgroundColor,
    backgroundOpacity,
    borderColor,
    borderOpacity,
    borderWidthPx,
  };
  const layout = normalizeSurfaceLayouts(surfSrc, barThickness, globalChrome);
  // Mirror Stage → legacy globals so Results / older readers stay consistent.
  const stageLayoutChrome = layout.stage;

  return {
    resultStyle,
    barThickness,
    barStyle,
    verticalScale,
    look: {
      showPct: lookSrc.showPct !== false && lookSrc.show_pct !== false,
      showCounts: lookSrc.showCounts !== false && lookSrc.show_counts !== false,
      showLabels: lookSrc.showLabels !== false && lookSrc.show_labels !== false,
      accentBars: lookSrc.accentBars !== false && lookSrc.accent_bars !== false,
    },
    colorPresetId,
    surfaces: {
      motion,
      lowerOverflow,
      lowerHeight,
      lowerChartSide,
      pipPlacement,
      pipScale,
      pipHeight,
      stagePosition,
      stageLayout,
      stageFrame,
      stageSplitSize,
      stageSplitSide,
      onAir,
      showBackground: stageLayoutChrome.showBackground,
      showBorder: stageLayoutChrome.showBorder,
      showTitle: stageLayoutChrome.showTitle,
      showVoteCount: stageLayoutChrome.showVoteCount,
      titleAlign: stageLayoutChrome.titleAlign,
      backgroundColor: stageLayoutChrome.backgroundColor,
      backgroundOpacity: stageLayoutChrome.backgroundOpacity,
      borderColor: stageLayoutChrome.borderColor,
      borderOpacity: stageLayoutChrome.borderOpacity,
      borderWidthPx: stageLayoutChrome.borderWidthPx,
      layout,
    },
  };
}

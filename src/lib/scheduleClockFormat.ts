/** Start column clock: with or without seconds. */
export type StartTimeDisplayMode = 'hm' | 'hms';

/**
 * Start column viewing density + clock.
 * Parts: Estimate/Ran Time, Segment Original Time, Over/Under Timer.
 * Pick from the Start header modal (not click-cycled).
 */
export type StartTimeViewMode =
  | 'full-hm'
  | 'full-hms'
  | 'lockedOt-hm'
  | 'lockedOt-hms'
  | 'liveOt-hm'
  | 'liveOt-hms'
  | 'locked-hm'
  | 'locked-hms'
  | 'live-hm'
  | 'live-hms';

/**
 * full = all three stacked
 * lockedOt / liveOt = two stacked
 * locked / live = time alone
 */
export type StartTimeDetailMode = 'full' | 'lockedOt' | 'liveOt' | 'locked' | 'live';

/** Segment Name column: one truncated line vs wrap to fill the column. */
export type SegmentNameDisplayMode = 'single' | 'wrap';

/** Order: all 3 → 2 stacked → times alone (each with h:mm then h:mm:ss). */
export const START_TIME_VIEW_OPTIONS: StartTimeViewMode[] = [
  'full-hm',
  'full-hms',
  'lockedOt-hm',
  'lockedOt-hms',
  'liveOt-hm',
  'liveOt-hms',
  'locked-hm',
  'locked-hms',
  'live-hm',
  'live-hms',
];

/** Layout choices shown in the picker (clock format is a separate toggle). */
export const START_TIME_DETAIL_OPTIONS: StartTimeDetailMode[] = [
  'full',
  'lockedOt',
  'liveOt',
  'locked',
  'live',
];

export function startTimeViewFromParts(
  detail: StartTimeDetailMode,
  clock: StartTimeDisplayMode
): StartTimeViewMode {
  const suffix = clock === 'hms' ? 'hms' : 'hm';
  switch (detail) {
    case 'lockedOt':
      return `lockedOt-${suffix}`;
    case 'liveOt':
      return `liveOt-${suffix}`;
    case 'locked':
      return `locked-${suffix}`;
    case 'live':
      return `live-${suffix}`;
    case 'full':
    default:
      return `full-${suffix}`;
  }
}

export function startTimeDetailLabel(detail: StartTimeDetailMode): string {
  switch (detail) {
    case 'lockedOt':
      return 'Original + Over/Under';
    case 'liveOt':
      return 'Est/Ran + Over/Under';
    case 'locked':
      return 'Segment Original';
    case 'live':
      return 'Estimate/Ran';
    case 'full':
    default:
      return 'All three';
  }
}

export function formatScheduleClock(
  totalSeconds: number,
  mode: StartTimeDisplayMode = 'hm'
): string {
  const daySec = ((Math.floor(totalSeconds) % 86400) + 86400) % 86400;
  const h = Math.floor(daySec / 3600);
  const m = Math.floor((daySec % 3600) / 60);
  const s = mode === 'hms' ? daySec % 60 : 0;
  const date = new Date();
  date.setHours(h, m, s, 0);
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    ...(mode === 'hms' ? { second: '2-digit' as const } : {}),
    hour12: true,
  });
}

export function parseStartTimeViewMode(raw: string | null | undefined): StartTimeViewMode {
  const v = String(raw || '').trim();
  if ((START_TIME_VIEW_OPTIONS as string[]).includes(v)) return v as StartTimeViewMode;
  // Migrate older keys
  if (v === 'hms') return 'full-hms';
  if (v === 'hm') return 'full-hm';
  if (v === 'marked-hm' || v === 'locked-hm') return 'locked-hm';
  if (v === 'marked-hms' || v === 'locked-hms') return 'locked-hms';
  if (v === 'overUnder') return 'lockedOt-hm';
  return 'full-hm';
}

export function clockModeFromStartView(view: StartTimeViewMode): StartTimeDisplayMode {
  return view.endsWith('-hms') ? 'hms' : 'hm';
}

export function detailModeFromStartView(view: StartTimeViewMode): StartTimeDetailMode {
  if (view.startsWith('lockedOt')) return 'lockedOt';
  if (view.startsWith('liveOt')) return 'liveOt';
  if (view.startsWith('locked')) return 'locked';
  if (view.startsWith('live')) return 'live';
  return 'full';
}

/** @deprecated Prefer StartTimeViewModal — kept for any leftover callers */
export function cycleStartTimeViewMode(mode: StartTimeViewMode): StartTimeViewMode {
  const i = START_TIME_VIEW_OPTIONS.indexOf(mode);
  return START_TIME_VIEW_OPTIONS[(i >= 0 ? i + 1 : 0) % START_TIME_VIEW_OPTIONS.length];
}

/** @deprecated use cycleStartTimeViewMode / modal */
export function cycleStartTimeDisplayMode(mode: StartTimeDisplayMode): StartTimeDisplayMode {
  return mode === 'hm' ? 'hms' : 'hm';
}

export function cycleSegmentNameDisplayMode(
  mode: SegmentNameDisplayMode
): SegmentNameDisplayMode {
  return mode === 'single' ? 'wrap' : 'single';
}

export function startTimeViewModeLabel(mode: StartTimeViewMode): string {
  const secs = clockModeFromStartView(mode) === 'hms' ? 'h:mm:ss' : 'h:mm';
  switch (detailModeFromStartView(mode)) {
    case 'full':
      return `All three · ${secs}`;
    case 'lockedOt':
      return `Original + Over/Under · ${secs}`;
    case 'liveOt':
      return `Est/Ran + Over/Under · ${secs}`;
    case 'locked':
      return `Segment Original · ${secs}`;
    case 'live':
      return `Estimate/Ran · ${secs}`;
    default:
      return `All three · ${secs}`;
  }
}

export function startTimeViewModeDescription(mode: StartTimeViewMode): string {
  switch (detailModeFromStartView(mode)) {
    case 'full':
      return 'Estimate/Ran Time, Segment Original Time, and Over/Under Timer.';
    case 'lockedOt':
      return 'Segment Original Time with Over/Under Timer.';
    case 'liveOt':
      return 'Estimate/Ran Time with Over/Under Timer.';
    case 'locked':
      return 'Segment Original Time only.';
    case 'live':
      return 'Estimate/Ran Time only.';
    default:
      return 'Estimate/Ran Time, Segment Original Time, and Over/Under Timer.';
  }
}

/** @deprecated use startTimeViewModeLabel */
export function startTimeDisplayModeLabel(mode: StartTimeDisplayMode): string {
  return mode === 'hms' ? 'h:mm:ss' : 'h:mm';
}

export function segmentNameDisplayModeLabel(mode: SegmentNameDisplayMode): string {
  return mode === 'wrap' ? 'multi-line' : 'single-line';
}

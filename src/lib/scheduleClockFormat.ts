/** Start column clock: with or without seconds. */
export type StartTimeDisplayMode = 'hm' | 'hms';

/**
 * Start column viewing density + clock.
 * Click the Start header to cycle — denser or quieter cells.
 */
export type StartTimeViewMode =
  | 'full-hm'
  | 'full-hms'
  | 'marked-hm'
  | 'marked-hms'
  | 'overUnder';

export type StartTimeDetailMode = 'full' | 'marked' | 'overUnder';

/** Segment Name column: one truncated line vs wrap to fill the column. */
export type SegmentNameDisplayMode = 'single' | 'wrap';

const VIEW_CYCLE: StartTimeViewMode[] = [
  'full-hm',
  'full-hms',
  'marked-hm',
  'marked-hms',
  'overUnder',
];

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
  if ((VIEW_CYCLE as string[]).includes(v)) return v as StartTimeViewMode;
  // Migrate older hm / hms toggle
  if (v === 'hms') return 'full-hms';
  if (v === 'hm') return 'full-hm';
  return 'full-hm';
}

export function clockModeFromStartView(view: StartTimeViewMode): StartTimeDisplayMode {
  return view === 'full-hms' || view === 'marked-hms' ? 'hms' : 'hm';
}

export function detailModeFromStartView(view: StartTimeViewMode): StartTimeDetailMode {
  if (view === 'overUnder') return 'overUnder';
  if (view.startsWith('marked')) return 'marked';
  return 'full';
}

export function cycleStartTimeViewMode(mode: StartTimeViewMode): StartTimeViewMode {
  const i = VIEW_CYCLE.indexOf(mode);
  return VIEW_CYCLE[(i >= 0 ? i + 1 : 0) % VIEW_CYCLE.length];
}

/** @deprecated use cycleStartTimeViewMode */
export function cycleStartTimeDisplayMode(mode: StartTimeDisplayMode): StartTimeDisplayMode {
  return mode === 'hm' ? 'hms' : 'hm';
}

export function cycleSegmentNameDisplayMode(
  mode: SegmentNameDisplayMode
): SegmentNameDisplayMode {
  return mode === 'single' ? 'wrap' : 'single';
}

export function startTimeViewModeLabel(mode: StartTimeViewMode): string {
  switch (mode) {
    case 'full-hms':
      return 'full · h:mm:ss';
    case 'marked-hm':
      return 'marked · h:mm';
    case 'marked-hms':
      return 'marked · h:mm:ss';
    case 'overUnder':
      return 'over/under';
    case 'full-hm':
    default:
      return 'full · h:mm';
  }
}

/** @deprecated use startTimeViewModeLabel */
export function startTimeDisplayModeLabel(mode: StartTimeDisplayMode): string {
  return mode === 'hms' ? 'h:mm:ss' : 'h:mm';
}

export function segmentNameDisplayModeLabel(mode: SegmentNameDisplayMode): string {
  return mode === 'wrap' ? 'multi-line' : 'single-line';
}

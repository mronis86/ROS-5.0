import React from 'react';
import {
  detailModeFromStartView,
  type StartTimeViewMode,
} from '../lib/scheduleClockFormat';
import {
  formatOffsetMinutes,
  resolveStartTimeStatus,
  startTimeKindClass,
  startTimeKindTagClass,
} from '../lib/startTimeStatus';

export type StartTimeColumnCellProps = {
  itemId: number;
  index: number;
  width: number;
  isIndented: boolean;
  showMode?: 'rehearsal' | 'in-show';
  overtimeMinutes: Record<number, number>;
  startCueId: number | null;
  showStartOvertime: number;
  cumulativeOvertime: number;
  lockedStartTime?: string | null;
  /** In-Show: wall-clock time this cue actually started running (same format as Start). */
  actualStartLabel?: string | null;
  calculateStartTime?: (index: number) => string | number;
  calculateStartTimeWithOvertime?: (index: number) => string | number;
  /** Extra class on the outer cell (e.g. side-column row bg). */
  className?: string;
  style?: React.CSSProperties;
  /** Timed marker: click Start to edit time / mode. */
  isTimedMarker?: boolean;
  /** absolute = fixed clock; offset = follows parent OT */
  markerTimeMode?: 'absolute' | 'offset';
  onEditTimedMarker?: () => void;
  /**
   * Optional view density from Start header modal.
   * Default / full = all three: Estimate/Ran, Segment Original, Over/Under.
   */
  viewMode?: StartTimeViewMode;
};

/**
 * Start time display for ROS — used in the scrollable grid and when pinned beside CUE.
 * Default matches the classic layout: Estimate/Ran, Segment Original (was), Over/Under.
 */
const StartTimeColumnCell: React.FC<StartTimeColumnCellProps> = ({
  itemId,
  index,
  width,
  isIndented,
  showMode,
  overtimeMinutes,
  startCueId,
  showStartOvertime,
  cumulativeOvertime,
  lockedStartTime,
  actualStartLabel,
  calculateStartTime,
  calculateStartTimeWithOvertime,
  className = '',
  style,
  isTimedMarker = false,
  markerTimeMode = 'offset',
  onEditTimedMarker,
  viewMode = 'full-hm',
}) => {
  const detail = detailModeFromStartView(viewMode);
  const scheduledStart = calculateStartTime ? String(calculateStartTime(index) || '') : '';
  const overtimeStart =
    calculateStartTime && calculateStartTimeWithOvertime
      ? String(
          (showMode === 'rehearsal' ? calculateStartTime(index) : calculateStartTimeWithOvertime(index)) ||
            ''
        )
      : calculateStartTimeWithOvertime
        ? String(calculateStartTimeWithOvertime(index) || '')
        : scheduledStart;
  const fallbackClock = isIndented ? '↘' : scheduledStart || String(index + 1);
  const startStatus = resolveStartTimeStatus({
    isIndented,
    showMode,
    scheduledLabel: scheduledStart,
    projectedLabel: overtimeStart || fallbackClock,
    wasLabel: lockedStartTime,
    actualLabel: actualStartLabel,
  });
  const originalLabel =
    String(lockedStartTime || '').trim() || scheduledStart || startStatus.clockLabel || fallbackClock;
  const usesOriginalPrimary = detail === 'locked' || detail === 'lockedOt';
  const primaryLabel = usesOriginalPrimary
    ? originalLabel
    : startStatus.clockLabel || fallbackClock;
  const badgeMinutes =
    startStatus.clockVsWasMinutes != null
      ? startStatus.clockVsWasMinutes
      : itemId === startCueId
        ? showStartOvertime || 0
        : cumulativeOvertime;

  const hasOtSignal =
    startStatus.clockVsWasMinutes != null ||
    !!overtimeMinutes[itemId] ||
    (itemId === startCueId && showStartOvertime !== 0) ||
    (calculateStartTime &&
      calculateStartTimeWithOvertime &&
      String(calculateStartTime(index)) !== String(calculateStartTimeWithOvertime(index)));

  const showOtBadge =
    !isIndented &&
    showMode !== 'rehearsal' &&
    (detail === 'full' || detail === 'lockedOt' || detail === 'liveOt') &&
    badgeMinutes !== 0 &&
    hasOtSignal &&
    (detail === 'lockedOt' || detail === 'liveOt' || startStatus.showWas);

  const w = Math.max(0, Number(width) || 0);
  const showOriginalLine =
    detail === 'full' && startStatus.showWas && !!startStatus.wasLabel;
  const showKindTag =
    (detail === 'full' || detail === 'live' || detail === 'liveOt') && !!startStatus.timeKind;

  return (
    <div
      className={`px-4 py-2 border-r border-slate-600 flex items-center justify-center flex-shrink-0 min-w-0 ${className} ${
        isTimedMarker && onEditTimedMarker ? 'cursor-pointer hover:bg-sky-950/40' : ''
      }`}
      style={{
        // Lock width like scrollColumnBoxStyle — OT badges must not widen Start and shift Program Type+
        width: w,
        minWidth: w,
        maxWidth: w,
        flex: `0 0 ${w}px`,
        ...style,
      }}
      onClick={isTimedMarker && onEditTimedMarker ? onEditTimedMarker : undefined}
      title={
        isTimedMarker
          ? markerTimeMode === 'absolute'
            ? 'Absolute timed marker — fixed clock time (does not move with parent overtime). Click to edit.'
            : 'Offset timed marker — relative to parent (slides with parent overtime). Click to edit.'
          : detail === 'locked'
            ? 'Segment Original Time only'
            : detail === 'live'
              ? 'Estimate/Ran Time only'
              : detail === 'lockedOt'
                ? 'Segment Original Time + Over/Under Timer'
                : detail === 'liveOt'
                  ? 'Estimate/Ran Time + Over/Under Timer'
                  : undefined
      }
    >
      <div className="flex flex-col items-center gap-1">
        <span
          className={`font-mono text-base font-bold whitespace-nowrap ${
            isTimedMarker
              ? 'text-sky-300'
              : usesOriginalPrimary
                ? 'text-white'
                : startTimeKindClass(startStatus.timeKind, startStatus.ranVsWasMinutes)
          }`}
        >
          {showKindTag ? (
            <span
              className={`mr-1.5 align-middle text-[10px] font-semibold uppercase tracking-wide ${startTimeKindTagClass(
                startStatus.timeKind
              )}`}
              title={
                startStatus.timeKind === 'ran'
                  ? 'When this cue actually started running'
                  : 'Projected Start — updates from the live cue'
              }
            >
              {startStatus.timeKind}
            </span>
          ) : null}
          {primaryLabel}
        </span>
        {isTimedMarker ? (
          <span className="text-[10px] font-semibold uppercase tracking-wide text-sky-400/90">
            {markerTimeMode === 'absolute' ? 'abs' : 'offset'}
          </span>
        ) : null}
        {showOriginalLine ? (
          <span className="text-xs text-slate-400 whitespace-nowrap">
            was {startStatus.wasLabel}
          </span>
        ) : null}
        {showOtBadge ? (
          <span
            className={`text-sm font-bold px-2 py-1 rounded text-center leading-tight ${
              badgeMinutes > 0 ? 'text-red-400 bg-red-900/30' : 'text-green-400 bg-green-900/30'
            }`}
            title="Over/Under Timer — difference from Segment Original Time"
          >
            {formatOffsetMinutes(badgeMinutes, itemId === startCueId)}
          </span>
        ) : null}
      </div>
    </div>
  );
};

export default StartTimeColumnCell;

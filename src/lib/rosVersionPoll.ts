import { getApiBaseUrl } from '../services/api-client';
import type { RefreshNotice } from './appSettings';
import {
  ROS_APP_VERSION,
  ROS_APP_VERSION_DATE,
  ROS_APP_VERSION_SEQ,
  type RosVersionInfo,
} from './rosVersion';

const POLL_MS = 12_000;
const FIRST_CHECK_MS = 1_500;
const ACK_STORAGE_KEY = 'ros.refreshNotice.ackedAt';

export type RemoteRosVersion = RosVersionInfo;

function parseLiveFile(data: unknown): RosVersionInfo | null {
  if (!data || typeof data !== 'object') return null;
  const version = String((data as { version?: unknown }).version || '').trim();
  if (!version) return null;
  return {
    version,
    date: String((data as { date?: unknown }).date || ''),
    seq: Number((data as { seq?: unknown }).seq) || 0,
  };
}

/** Live Cloudflare `/ros-version.json` — what Admin should notify, not a stale Admin tab. */
export async function fetchLiveRosVersion(): Promise<RosVersionInfo> {
  try {
    const res = await fetch(`/ros-version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const parsed = parseLiveFile(await res.json());
      if (parsed) return parsed;
    }
  } catch {
    /* fall through */
  }
  return {
    version: ROS_APP_VERSION,
    date: ROS_APP_VERSION_DATE,
    seq: ROS_APP_VERSION_SEQ,
  };
}

/** True when this tab's bundled build is older than the notice target. */
export function isBehindRefreshNotice(notice: RefreshNotice | null | undefined): boolean {
  if (!notice?.version) return false;
  const noticeDate = String(notice.date || '');
  const noticeSeq = Number(notice.seq) || 0;
  if (noticeDate && ROS_APP_VERSION_DATE) {
    if (ROS_APP_VERSION_DATE < noticeDate) return true;
    if (ROS_APP_VERSION_DATE > noticeDate) return false;
    return ROS_APP_VERSION_SEQ < noticeSeq;
  }
  return notice.version !== ROS_APP_VERSION;
}

function noticeAckToken(notice: RefreshNotice): string {
  // Prefer timestamp so re-notifying the same version shows again.
  return String(notice.at || `${notice.version}|${notice.date}|${notice.seq}`);
}

export function hasAckedRefreshNotice(notice: RefreshNotice | null | undefined): boolean {
  if (!notice?.version || typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(ACK_STORAGE_KEY) === noticeAckToken(notice);
  } catch {
    return false;
  }
}

/** Mark this Admin notify as handled in this tab (after Refresh click). */
export function ackRefreshNotice(notice: RefreshNotice | null | undefined): void {
  if (!notice?.version || typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(ACK_STORAGE_KEY, noticeAckToken(notice));
  } catch {
    /* private mode */
  }
}

/**
 * Show the banner when Admin has an active notice and this tab has not refreshed
 * for that notify yet. Also always show if the bundled build is still behind.
 */
export function shouldShowRefreshNotice(notice: RefreshNotice | null | undefined): boolean {
  if (!notice?.version) return false;
  if (isBehindRefreshNotice(notice)) return true;
  return !hasAckedRefreshNotice(notice);
}

/**
 * Poll Neon app_settings for an Admin-pushed refresh notice.
 * Deploys alone do not show the banner.
 */
export function subscribeRefreshNotice(
  onNotice: (notice: RefreshNotice | null) => void
): () => void {
  let stopped = false;

  const check = async () => {
    if (stopped) return;
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/app-settings?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        refreshNotice?: RefreshNotice | null;
        overtimeSignId?: string;
        logoVariantId?: string;
        countdownColorModeId?: string;
        greenRoomLayoutId?: string;
        hideFullscreenTimerOption?: boolean;
        autoShotTypeFromSpeakers?: boolean;
        showLiveSyncStatusBadge?: boolean;
        preflightChecklistEnabled?: boolean;
      };
      // Keep open clocks / branding in sync with Admin (e.g. overtime +/−).
      try {
        const { applySettingsFromPublicPayload } = await import('./appSettings');
        applySettingsFromPublicPayload(data);
      } catch {
        /* ignore apply failures */
      }
      const notice = data.refreshNotice;
      onNotice(
        notice && notice.version
          ? {
              version: String(notice.version),
              date: String(notice.date || ''),
              seq: Number(notice.seq) || 0,
              at: notice.at || null,
            }
          : null
      );
    } catch {
      /* offline */
    }
  };

  const first = window.setTimeout(() => {
    void check();
  }, FIRST_CHECK_MS);
  const interval = window.setInterval(() => {
    void check();
  }, POLL_MS);

  return () => {
    stopped = true;
    window.clearTimeout(first);
    window.clearInterval(interval);
  };
}

// API Server for ROS-5.0
// Sentry must init before Express is required so request instrumentation works.
require('dotenv').config();
const { initSentry, setupSentryExpressErrorHandler } = require('./lib/sentry-init');
initSentry();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const crypto = require('crypto');
const { createServer } = require('http');
const { Server } = require('socket.io');
const { Pool } = require('pg');
const multer = require('multer');
const { PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const pdf = require('pdf-parse');
const mammoth = require('mammoth');
const XLSX = require('xlsx');
const { parseAgenda, findFirstTimeLineIndex } = require('./lib/agenda-parser');
const {
  normalizeDsmLayoutMode,
  suggestedDsmLayoutMode,
  normalizeDsmFullZoom,
  DSM_FULL_ZOOM_DEFAULT,
} = require('./lib/dsm-clock-layout');

// Force Railway rebuild - 2025-02-05 - Backup error details + redeploy
// Auth is now handled via direct database connection
// Neon database with PostgreSQL pg library
// Ensuring Railway picks up latest changes

// Server time sync - clients can sync their clocks once
// No interval needed - just provide server time on request

const app = express();
const server = createServer(app);
// In development, allow any origin (so LAN access e.g. http://192.168.1.233:3003 works)
const isProduction = process.env.NODE_ENV === 'production';
const { loadAdminAuthConfig, createRequireAdminAuth, createRequireAdminAccess, createAdminAuthStatus } = require('./lib/admin-auth');
const { loadApiAuthConfig, createApiAuthMiddleware, registerAuthRoutes, userCanAccessEvent, userCanAccessDashboard, userCanAccessPreflightChecklist, userCanManageSpeakers, userCanManageAccess, filterCalendarEventsForAuth, grantCreatedEventToRestrictedUser, revokeUserApiSessions } = require('./lib/api-auth');
const { applyAuthRateLimits } = require('./lib/auth-rate-limit');
const { isNeonAuthConfigured, getNeonAuthBaseUrl } = require('./lib/neon-auth-server');
const {
  isAdminEmailNotifyConfigured,
  notifyTrainingBooking,
  notifyTrainingBookingConfirmation,
  notifyContentReviewAssignedBatch,
  notifyAdminsStreamRequestSubmitted,
} = require('./lib/admin-notify-email');
const { getAppPublicOrigin } = require('./lib/access-portal');
const {
  UPCOMING_ROS_EVENT_DATE_SQL,
  resolveRunOfShowEventDate,
  backfillBlankRunOfShowEventDates,
} = require('./lib/run-of-show-event-date');
const { installOpsAlerts, createOpsErrorHandler } = require('./lib/ops-alerts');
const { registerUserReportRoutes } = require('./lib/user-report');
const { registerAppSettingsRoutes, readAppSettingsRow, ensureAppSettingsColumns } = require('./lib/app-settings');
const { registerKeepInTheKnowRoutes, ensureAcksTable } = require('./lib/keep-in-the-know');
const { registerFeatureUpdatesRoutes } = require('./lib/feature-updates');
const { registerElevenLabsVogRoutes } = require('./lib/elevenlabs-vog');
const {
  ensureEventVogScriptsSchema,
  mergeVogScriptsIntoScheduleItems,
  syncAndStripVogFromScheduleSave,
  registerEventVogScriptRoutes,
} = require('./lib/event-vog-scripts');
const {
  registerEventCueFileRoutes,
  startEventCueFileCleanup,
  ensureEventCueFilesSchema,
  isBucketConfigured,
  getBucketConfig,
  getS3,
  safeOriginalName,
} = require('./lib/event-cue-files');
const { registerEventBoardRoutes, ensureEventBoardSchema } = require('./lib/event-board');
const {
  registerPowerpointRoutes,
  ensurePowerpointSchema,
  startPowerpointStillsCleanup,
} = require('./lib/powerpoint-stills');
const {
  registerPowerpointPlaybackRoutes,
  ensurePowerpointPlaybackSchema,
  startPowerpointPlaybackCleanup,
} = require('./lib/powerpoint-playback');
const {
  registerVmixDatasourceBridgeRoutes,
  ensureVmixDatasourceSchema,
} = require('./lib/vmix-datasource-bridge');
const { registerAppDownloadRoutes } = require('./lib/app-downloads');
const { registerSpeakerRoutes, ensureSpeakersSchema } = require('./lib/speakers');
const { buildPlatformMaintenanceReport, startPlatformMaintenanceAlerts } = require('./lib/platform-maintenance');
const { loadDisplaySyncEnabled } = require('./lib/display-sync');
const {
  setDisplaySyncEnabledCached,
  createDisplaySyncPollGuard,
} = require('./lib/display-sync-cache');
const {
  createDisplayPollTrackerMiddleware,
  snapshotDisplayPollTraffic,
} = require('./lib/display-poll-tracker');
const {
  autoPauseStaleDisplaySync,
  getDisplaySyncAutoPauseStatus,
  startDisplaySyncAutoPause,
} = require('./lib/display-sync-auto-pause');
const {
  setPreflightChecklistEnabled,
} = require('./lib/preflight-feature');
const {
  ensureExtendedEventDataSchema,
  loadExtendEventControls,
  loadExtendEventControlsMap,
  setExtendEventControls,
  saveExtendModuleData,
} = require('./lib/extend-event-controls');
const { buildCivicsBeeGraphicsCsv } = require('./lib/civics-bee');
const { splitEventDays } = require('./lib/split-event-days');
const {
  isMissingShareTableError,
  ensureEventShareSchema,
  ensureEventShareToken,
  lookupShareByToken,
  touchShareTokenUsed,
  appendEventToUserAllowlist,
  loadEventSummary,
  isShareToken,
} = require('./lib/event-share-access');
const {
  ensureEventAccessRequestsSchema,
  annotateCalendarEventsForList,
  registerEventAccessRequestRoutes,
} = require('./lib/event-access-requests');
const {
  isMissingGuestTableError,
  ensureGuestLinkSchema,
  ensureGuestLink,
  lookupGuestByToken,
  touchGuestLinkUsed,
  loadGuestEventPayload,
  loadGuestLiveState,
  isGuestToken,
  guestEventRoom,
  emitGuestSocketUpdate,
} = require('./lib/event-guest-links');
const {
  ensureWebQaSchema,
  getOrCreateSession: getOrCreateWebQaSession,
  getSessionByToken: getWebQaSessionByToken,
  rotateSessionToken: rotateWebQaSessionToken,
  updateSession: updateWebQaSession,
  listQuestions: listWebQaQuestions,
  submitQuestion: submitWebQaQuestion,
  updateQuestion: updateWebQaQuestion,
  reorderQueuedQuestions: reorderWebQaQueuedQuestions,
  deleteQuestion: deleteWebQaQuestion,
  syncSessionOpenFromCue: syncWebQaSessionOpenFromCue,
  buildOverview: buildWebQaOverview,
  buildQueueCsv: buildWebQaQueueCsv,
  buildActiveCsv: buildWebQaActiveCsv,
  getSoftLimitState: getWebQaSoftLimitState,
  isMissingRelation: isMissingWebQaRelation,
} = require('./lib/web-qa');
const {
  ensureWebPollsSchema,
  createPoll: createWebPoll,
  updatePoll: updateWebPoll,
  clearPollResults: clearWebPollResults,
  listPollsForEvent: listWebPollsForEvent,
  getPollById: getWebPollById,
  getPollByToken: getWebPollByToken,
  setPollStatus: setWebPollStatus,
  updatePollDisplayStyle: updateWebPollDisplayStyle,
  setPollOnAir: setWebPollOnAir,
  acquireDesignLock: acquireWebPollDesignLock,
  releaseDesignLock: releaseWebPollDesignLock,
  setDesignConfirmed: setWebPollDesignConfirmed,
  acceptVote: acceptWebPollVote,
  drainInbox: drainWebPollInbox,
  getRollup: getWebPollRollup,
  getPollOverview: getWebPollOverview,
  rotatePollSessionToken: rotateWebPollSessionToken,
  getPublicEventPolls: getWebPublicEventPolls,
  setPollInboxBackend,
  getPollCapacitySettings,
  setPollDrainMode,
  startWebPollDrainWorker,
  redisConfigured: webPollsRedisConfigured,
  clientIp: webPollsClientIp,
} = require('./lib/web-polls');
const {
  ensureEngagementSchema,
  getOrCreateEngagementSession,
  rotateEngagementSessionToken,
  getPublicEngagement,
} = require('./lib/web-engagement');
const {
  isMissingQmOpTableError,
  ensureQmOpLinkSchema,
  assertQuickModeEvent,
  getQmOpLinkByEvent,
  ensureQmOpLink,
  lookupQmOpByToken,
  touchQmOpLinkUsed,
  loadQmOpSessionPayload,
  linkPayload,
  isQmOpToken,
  DEFAULT_HOURS: QM_OP_DEFAULT_HOURS,
} = require('./lib/quick-mode-operator-links');
const {
  isMissingStreamRequestTableError,
  ensureStreamRequestLinkSchema,
  ensureStreamRequestLink,
  lookupStreamRequestByToken,
  touchStreamRequestLinkUsed,
  touchStreamRequestSubmitted,
  loadStreamRequestFormPayload,
  normalizeStreamRequestBody,
  applyStreamRequestToEvent,
  isStreamRequestToken,
} = require('./lib/stream-request-links');
const {
  isMissingTrainingTableError,
  ensureTrainingSchema,
  listAvailableSlots,
  createBooking,
  getBookingById,
  listBookingsAdmin,
  cancelBooking,
  cancelBookingsForSlot,
  listBlockedDatesAdmin,
  listBlockedHoursAdmin,
  blockDate,
  unblockDate,
  blockHour,
  unblockHour,
  buildIcsDownloadMeta,
  trainingTimezone,
  SLOT_START_HOUR,
  SLOT_END_HOUR,
} = require('./lib/training-booking');
const {
  ensureCalendarSoftDeleteSchema,
  softDeleteCalendarEvent,
  restoreCalendarEvent,
  listSoftDeletedWithCounts,
  findOrphanEventData,
  purgeEventData,
} = require('./lib/event-lifecycle');
const {
  ensureAssigneesTable,
  canManageContentReviewAssignees,
  listAssigneeCandidates,
  getEventAssignees,
  replaceEventAssignees,
  isCreativeAssigneeCandidate,
  isProductionAssigneeCandidate,
  MAX_ASSIGNEES_PER_ROLE,
} = require('./lib/content-review-assignees');
const { scheduleContentReviewDigestNotifications, ensureNotifyPendingTable, startContentReviewDigestWorker } = require('./lib/content-review-notify-digest');
const { adminKey: ADMIN_KEY } = loadAdminAuthConfig(isProduction);
const requireAdminAuth = createRequireAdminAuth(ADMIN_KEY);
const requireAdminAccess = createRequireAdminAccess(ADMIN_KEY);
const adminAuthStatus = createAdminAuthStatus(ADMIN_KEY);
const apiAuthConfig = loadApiAuthConfig();
/** Production Socket.IO origins. Extra hosts via SOCKET_CORS_ORIGINS (comma-separated). */
const SOCKET_CORS_ORIGINS_DEFAULT = [
  'http://localhost:3003',
  'http://localhost:3000',
  'https://ros1615.netlify.app',
  'https://sensational-torte-78a11a.netlify.app',
];
const socketCorsOrigins = [
  ...SOCKET_CORS_ORIGINS_DEFAULT,
  ...(process.env.SOCKET_CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
];
function isAllowedSocketOrigin(origin) {
  if (!origin) return false;
  if (socketCorsOrigins.includes(origin)) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    // Allow dual hosting: Netlify + Cloudflare Pages (including preview URLs)
    if (host.endsWith('.netlify.app') || host.endsWith('.pages.dev')) return true;
  } catch {
    /* ignore */
  }
  return false;
}
const io = new Server(server, {
  cors: {
    origin: isProduction
      ? (origin, callback) => {
          callback(null, isAllowedSocketOrigin(origin));
        }
      : true, // allow any origin when not in production (local + LAN)
    methods: ['GET', 'POST'],
  },
});
const PORT = process.env.PORT || 3001;

// Database connection with optimized pooling to reduce Neon compute hours
const pool = new Pool({
  connectionString: process.env.NEON_DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  },
  // Reduce max connections (Railway default is 10, we only need 2-3)
  max: 3,
  // Close idle connections after 30 seconds to allow Neon auto-suspend
  idleTimeoutMillis: 30000,
  // Timeout for acquiring a connection from the pool
  connectionTimeoutMillis: 10000,
  // Allow Neon to reclaim resources faster
  allowExitOnIdle: true
});

// Resolume sync: in-memory flags (clients use WebSocket timerUpdated)
const resolumeTimeSourceByEvent = new Map(); // eventId -> { time_source, item_id, align_seq, align_reason }
const resolumePendingByEvent = new Map(); // eventId -> { item_id } — armed, waiting for OSC align

// Mitti sync: parallel in-memory flags (Companion OSC feedback → one-shot align)
const mittiTimeSourceByEvent = new Map();
const mittiPendingByEvent = new Map();

// AV-Playout / CasparCG sync (Companion WebSocket telemetry → one-shot align)
const avplayoutTimeSourceByEvent = new Map();
const avplayoutPendingByEvent = new Map();

/** DSM Clock layout: eventId -> 'full' | 'led' | 'vid' | 'ppt' (Companion / UI / schedule column) */
/** eventId → { mode, fullZoom } — in-memory event DSM Clock settings */
const dsmClockLayoutByEvent = new Map();

function getDsmClockLayoutState(eventId) {
  const cur = dsmClockLayoutByEvent.get(String(eventId));
  if (!cur || typeof cur !== 'object') {
    // Legacy: Map may still hold a bare mode string from older process state
    if (typeof cur === 'string') {
      return { mode: cur, fullZoom: DSM_FULL_ZOOM_DEFAULT };
    }
    return { mode: '16x9', fullZoom: DSM_FULL_ZOOM_DEFAULT };
  }
  return {
    mode: cur.mode || '16x9',
    fullZoom: normalizeDsmFullZoom(cur.fullZoom),
  };
}

function setDsmClockLayoutState(eventId, { mode: rawMode, fullZoom: rawZoom } = {}) {
  const prev = getDsmClockLayoutState(eventId);
  let nextMode = prev.mode;
  if (rawMode !== undefined && rawMode !== null && rawMode !== '') {
    const m = String(rawMode)
      .toLowerCase()
      .replace(/[\s:_-]+/g, '');
    // Keep explicit 16x9 label for GET/default UX; still forces 16:9 on the clock
    nextMode = m === '16x9' || m === '169' ? '16x9' : normalizeDsmLayoutMode(rawMode);
  }
  const next = {
    mode: nextMode,
    fullZoom:
      rawZoom !== undefined && rawZoom !== null && rawZoom !== ''
        ? normalizeDsmFullZoom(rawZoom)
        : prev.fullZoom,
  };
  dsmClockLayoutByEvent.set(String(eventId), next);
  broadcastUpdate(eventId, 'dsmClockLayout', {
    event_id: eventId,
    mode: next.mode,
    fullZoom: next.fullZoom,
  });
  return next;
}

function setDsmClockLayoutMode(eventId, rawMode) {
  return setDsmClockLayoutState(eventId, { mode: rawMode }).mode;
}

function isEndShowProgramType(programType) {
  return String(programType || '').trim() === 'EndShow';
}

async function getScheduleItemProgramType(eventId, itemId) {
  try {
    const result = await pool.query(
      'SELECT schedule_items FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );
    if (!result.rows.length) return '';
    let items = result.rows[0].schedule_items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    if (!Array.isArray(items)) return '';
    const item = items.find((row) => Number(row.id) === Number(itemId));
    return item?.programType || '';
  } catch (err) {
    console.warn('getScheduleItemProgramType failed:', err.message || err);
    return '';
  }
}

/**
 * EndShow cues must not run into overtime. If a running timer is past its duration
 * and the cue is EndShow, stop it and broadcast (no overtime minutes saved).
 */
async function autoStopEndShowTimerIfExpired(eventId, timerRow) {
  if (!timerRow || !eventId) return timerRow;
  if (timerRow.is_running !== true && timerRow.timer_state !== 'running') return timerRow;
  const duration = Number(timerRow.duration_seconds) || 0;
  if (duration <= 0 || !timerRow.started_at) return timerRow;
  const startedMs = new Date(timerRow.started_at).getTime();
  if (!Number.isFinite(startedMs)) return timerRow;
  const elapsed = Math.floor((Date.now() - startedMs) / 1000);
  if (elapsed < duration) return timerRow;

  const programType = await getScheduleItemProgramType(eventId, timerRow.item_id);
  if (!isEndShowProgramType(programType)) return timerRow;

  try {
    const result = await pool.query(
      `UPDATE active_timers
       SET is_running = false, is_active = false, timer_state = 'stopped', updated_at = NOW()
       WHERE event_id = $1 AND item_id = $2 AND is_running = true
       RETURNING *`,
      [eventId, timerRow.item_id]
    );
    if (!result.rows[0]) return timerRow;
    console.log(
      `🛑 EndShow auto-stop: event ${eventId} item ${timerRow.item_id} hit ${duration}s — stopped (no overtime)`
    );
    broadcastUpdate(eventId, 'timerStopped', result.rows[0]);
    broadcastTimerUpdated(eventId, result.rows[0]);
    return result.rows[0];
  } catch (err) {
    console.warn('EndShow auto-stop failed:', err.message || err);
    return timerRow;
  }
}

/** When a cue is loaded and that row has DSM enabled, push the selected layout to DSM Clock pages. */
async function applyDsmLayoutFromLoadedCue(eventId, itemId) {
  if (!eventId || itemId == null) return;
  try {
    const result = await pool.query(
      'SELECT schedule_items FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );
    if (!result.rows.length) return;
    let items = result.rows[0].schedule_items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    if (!Array.isArray(items)) return;
    const item = items.find((row) => Number(row.id) === Number(itemId));
    if (!item || item.dsmEnabled !== true) return;
    const mode = normalizeDsmLayoutMode(
      item.dsmModeManual ? item.dsmMode : suggestedDsmLayoutMode(item)
    );
    const applied = setDsmClockLayoutMode(eventId, mode);
    console.log(`🖥️ DSM layout from loaded cue ${itemId}: ${applied}`);
  } catch (err) {
    console.warn('DSM layout from cue failed:', err.message || err);
  }
}

function applyResolumeMeta(eventId, timerRow, options = {}) {
  if (!timerRow || typeof timerRow !== 'object') return timerRow;
  const wantsSubCue = options.isSubCue === true;
  const rowItemId = timerRow.item_id != null ? String(timerRow.item_id) : '';

  const synced = resolumeTimeSourceByEvent.get(eventId);
  if (synced?.time_source === 'resolume') {
    if (!!synced.is_sub_cue !== wantsSubCue) {
      return { ...timerRow, time_source: 'schedule', resolume_state: 'none' };
    }
    if (String(synced.item_id) !== rowItemId) {
      return { ...timerRow, time_source: 'schedule', resolume_state: 'none' };
    }
    return {
      ...timerRow,
      time_source: 'resolume',
      resolume_state: 'synced',
      mitti_state: 'none',
      avplayout_state: 'none',
      resolume_align_seq: synced.align_seq ?? 0,
      resolume_align_reason: synced.align_reason ?? null,
    };
  }

  const pending = resolumePendingByEvent.get(eventId);
  if (pending) {
    if (!!pending.is_sub_cue !== wantsSubCue) {
      return { ...timerRow, time_source: 'schedule', resolume_state: 'none' };
    }
    if (rowItemId === String(pending.item_id)) {
      return {
        ...timerRow,
        time_source: 'resolume',
        resolume_state: 'armed',
        mitti_state: 'none',
        avplayout_state: 'none',
      };
    }
  }
  return { ...timerRow, time_source: 'schedule', resolume_state: 'none' };
}

function applyMittiMeta(eventId, timerRow, options = {}) {
  if (!timerRow || typeof timerRow !== 'object') return timerRow;
  const wantsSubCue = options.isSubCue === true;
  const rowItemId = timerRow.item_id != null ? String(timerRow.item_id) : '';

  const synced = mittiTimeSourceByEvent.get(eventId);
  if (synced?.time_source === 'mitti') {
    if (!!synced.is_sub_cue !== wantsSubCue) {
      return { ...timerRow, mitti_state: 'none' };
    }
    if (String(synced.item_id) !== rowItemId) {
      return { ...timerRow, mitti_state: 'none' };
    }
    return {
      ...timerRow,
      time_source: 'mitti',
      mitti_state: 'synced',
      resolume_state: 'none',
      avplayout_state: 'none',
      mitti_align_seq: synced.align_seq ?? 0,
      mitti_align_reason: synced.align_reason ?? null,
    };
  }

  const pending = mittiPendingByEvent.get(eventId);
  if (pending) {
    if (!!pending.is_sub_cue !== wantsSubCue) {
      return { ...timerRow, mitti_state: 'none' };
    }
    if (rowItemId === String(pending.item_id)) {
      return {
        ...timerRow,
        time_source: 'mitti',
        mitti_state: 'armed',
        resolume_state: 'none',
        avplayout_state: 'none',
      };
    }
  }
  return { ...timerRow, mitti_state: 'none' };
}

function applyAvPlayoutMeta(eventId, timerRow, options = {}) {
  if (!timerRow || typeof timerRow !== 'object') return timerRow;
  const wantsSubCue = options.isSubCue === true;
  const rowItemId = timerRow.item_id != null ? String(timerRow.item_id) : '';

  const synced = avplayoutTimeSourceByEvent.get(eventId);
  if (synced?.time_source === 'avplayout') {
    if (!!synced.is_sub_cue !== wantsSubCue) {
      return { ...timerRow, avplayout_state: 'none' };
    }
    if (String(synced.item_id) !== rowItemId) {
      return { ...timerRow, avplayout_state: 'none' };
    }
    return {
      ...timerRow,
      time_source: 'avplayout',
      avplayout_state: 'synced',
      resolume_state: 'none',
      mitti_state: 'none',
      avplayout_align_seq: synced.align_seq ?? 0,
      avplayout_align_reason: synced.align_reason ?? null,
    };
  }

  const pending = avplayoutPendingByEvent.get(eventId);
  if (pending) {
    if (!!pending.is_sub_cue !== wantsSubCue) {
      return { ...timerRow, avplayout_state: 'none' };
    }
    if (rowItemId === String(pending.item_id)) {
      return {
        ...timerRow,
        time_source: 'avplayout',
        avplayout_state: 'armed',
        resolume_state: 'none',
        mitti_state: 'none',
      };
    }
  }
  return { ...timerRow, avplayout_state: 'none' };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Reject non-UUID event ids before Neon cast errors become CRITICAL 500 alerts. */
function requireUuidParam(res, value, name = 'eventId') {
  if (value && UUID_RE.test(String(value))) return true;
  res.status(400).json({
    error: `Invalid ${name}`,
    message: `${name} must be a UUID (got temporary/local id format)`,
  });
  return false;
}

/** active_timers.event_id is UUID in Neon — ensure a calendar_events row exists. */
async function ensureCalendarEventExists(eventId, eventName = 'Quick Mode') {
  if (!eventId || !UUID_RE.test(String(eventId))) return false;
  const existing = await pool.query('SELECT 1 FROM calendar_events WHERE id::text = $1', [eventId]);
  if (existing.rows.length > 0) return true;
  await pool.query(
    `INSERT INTO calendar_events (id, name, date, schedule_data, created_at, updated_at)
     VALUES ($1::uuid, $2, CURRENT_DATE, $3, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING`,
    [eventId, eventName, JSON.stringify({ quickMode: true, source: 'quick-mode' })]
  );
  return true;
}

function scheduleItemDurationSeconds(item) {
  if (!item || typeof item !== 'object') return null;
  const fromParts =
    (Number(item.durationHours) || 0) * 3600 +
    (Number(item.durationMinutes) || 0) * 60 +
    (Number(item.durationSeconds) || 0);
  if (fromParts > 0) return fromParts;
  const fromSec = Number(item.duration_seconds);
  if (Number.isFinite(fromSec) && fromSec > 0) return Math.floor(fromSec);
  return fromParts === 0 ? 0 : null;
}

async function resolveCueDurationSeconds(eventId, itemId, fallback) {
  try {
    const result = await pool.query(
      'SELECT schedule_items FROM run_of_show_data WHERE event_id = $1',
      [String(eventId)]
    );
    let items = result.rows[0]?.schedule_items;
    if (typeof items === 'string') items = JSON.parse(items || '[]');
    if (!Array.isArray(items)) items = [];
    const item = items.find((row) => String(row?.id) === String(itemId));
    const fromSchedule = scheduleItemDurationSeconds(item);
    if (fromSchedule != null && fromSchedule > 0) return fromSchedule;
  } catch (err) {
    console.warn('⚠️ resolveCueDurationSeconds failed:', err.message || err);
  }
  if (fallback == null || fallback === '') return 300;
  const raw = Number(fallback);
  if (!Number.isFinite(raw)) return 300;
  return Math.max(0, Math.floor(raw));
}

/** Last recorded running started_at per `${eventId}:${itemId}` — skips duplicate writes on ticks. */
const cueActualStartCache = new Map();
/** eventId → 'rehearsal' | 'in-show' — avoids a settings read on every timer tick. */
const eventShowModeCache = new Map();

function setEventShowModeCache(eventId, mode) {
  if (!eventId) return;
  if (mode === 'in-show' || mode === 'rehearsal') {
    eventShowModeCache.set(String(eventId), mode);
  }
}

async function getEventShowMode(eventId) {
  if (!eventId || !pool) return 'rehearsal';
  const key = String(eventId);
  if (eventShowModeCache.has(key)) return eventShowModeCache.get(key);
  try {
    const result = await pool.query(
      `SELECT settings->>'show_mode' AS show_mode FROM run_of_show_data WHERE event_id = $1`,
      [key]
    );
    const mode = result.rows[0]?.show_mode === 'in-show' ? 'in-show' : 'rehearsal';
    eventShowModeCache.set(key, mode);
    return mode;
  } catch (err) {
    console.warn('⚠️ getEventShowMode failed:', err.message || err);
    return 'rehearsal';
  }
}

/**
 * Remember when a cue actually ran (web, Companion, OSC, media sync).
 * In-Show only — rehearsal timer practice must not write "ran" under Start.
 */
function recordCueActualStart(eventId, row) {
  void (async () => {
    try {
      if (!pool || !eventId || !row) return;
      if ((await getEventShowMode(eventId)) !== 'in-show') return;
      const running =
        row.timer_state === 'running' || (row.is_running === true && row.is_active !== false);
      if (!running) return;
      const itemId = parseInt(row.item_id, 10);
      if (!Number.isFinite(itemId)) return;
      const ms = new Date(row.started_at).getTime();
      if (!Number.isFinite(ms) || new Date(ms).getUTCFullYear() >= 2090) return;
      const key = `${eventId}:${itemId}`;
      if (cueActualStartCache.get(key) === ms) return;
      cueActualStartCache.set(key, ms);
      pool
        .query(
          `INSERT INTO public.cue_actual_starts (event_id, item_id, started_at, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (event_id, item_id)
           DO UPDATE SET started_at = EXCLUDED.started_at, updated_at = NOW()`,
          [String(eventId), itemId, new Date(ms).toISOString()]
        )
        .catch((err) => {
          cueActualStartCache.delete(key);
          console.warn('⚠️ cue_actual_starts write skipped:', err.message || err);
        });
    } catch (err) {
      console.warn('⚠️ recordCueActualStart failed:', err.message || err);
    }
  })();
}

async function clearCueActualStarts(eventId) {
  const prefix = `${eventId}:`;
  for (const key of cueActualStartCache.keys()) {
    if (key.startsWith(prefix)) cueActualStartCache.delete(key);
  }
  try {
    await pool.query('DELETE FROM public.cue_actual_starts WHERE event_id = $1', [String(eventId)]);
  } catch (err) {
    console.warn('⚠️ cue_actual_starts clear skipped:', err.message || err);
  }
}

/** Drop In-Show tracking rows when leaving live mode (or starting a fresh In-Show). */
async function clearShowTrackingState(eventId) {
  if (!eventId || !pool) return;
  await clearCueActualStarts(eventId);
  try {
    await pool.query('DELETE FROM overtime_minutes WHERE event_id = $1', [String(eventId)]);
  } catch (err) {
    console.warn('⚠️ overtime_minutes clear skipped:', err.message || err);
  }
  try {
    await pool.query('DELETE FROM show_start_overtime WHERE event_id = $1', [String(eventId)]);
  } catch (err) {
    // Table may use a different name in older DBs — non-fatal.
    console.warn('⚠️ show_start_overtime clear skipped:', err.message || err);
  }
}

function broadcastTimerUpdated(eventId, timerRow) {
  recordCueActualStart(eventId, timerRow);
  const followState = timerRow?.timer_state || '';
  if (followState === 'running' || followState === 'loaded') {
    void resolveAndBroadcastScriptCueFollow(eventId, timerRow.item_id);
  }
  let data = applyResolumeMeta(eventId, timerRow, { isSubCue: false });
  data = applyMittiMeta(eventId, data, { isSubCue: false });
  data = applyAvPlayoutMeta(eventId, data, { isSubCue: false });
  io.to(`event:${eventId}`).emit('update', { type: 'timerUpdated', data });
  emitGuestSocketUpdate(io, eventId, 'timerUpdated', data);
  return data;
}

function broadcastSubCueTimerUpdated(eventId, timerRow) {
  let data = applyResolumeMeta(eventId, timerRow, { isSubCue: true });
  data = applyMittiMeta(eventId, data, { isSubCue: true });
  data = applyAvPlayoutMeta(eventId, data, { isSubCue: true });
  io.to(`event:${eventId}`).emit('update', { type: 'subCueTimerStarted', data });
  return data;
}

function clearResolumeTimeSource(eventId) {
  resolumeTimeSourceByEvent.delete(eventId);
}

function clearResolumePending(eventId) {
  resolumePendingByEvent.delete(eventId);
}

function clearAllResolumeState(eventId) {
  clearResolumeTimeSource(eventId);
  clearResolumePending(eventId);
}

function clearMittiTimeSource(eventId) {
  mittiTimeSourceByEvent.delete(eventId);
}

function clearMittiPending(eventId) {
  mittiPendingByEvent.delete(eventId);
}

function clearAllMittiState(eventId) {
  clearMittiTimeSource(eventId);
  clearMittiPending(eventId);
}

/** After Disarm/End, late OSC aligns must not reload the cue the operator just cleared. */
const mittiAlignBlockedByEvent = new Map();

function blockMittiAlign(eventId) {
  if (eventId) mittiAlignBlockedByEvent.set(eventId, true);
}

function allowMittiAlign(eventId) {
  if (eventId) mittiAlignBlockedByEvent.delete(eventId);
}

/** Disarm must drop the companion user or the rundown keeps labeling the cue as synced. */
async function releaseSyncIdentityAndBroadcast(eventId, userId, userName) {
  await pool.query(
    `UPDATE active_timers
     SET user_id = 'operator', user_name = 'Operator', updated_at = NOW()
     WHERE event_id = $1 AND (user_id = $2 OR user_name = $3)`,
    [eventId, userId, userName]
  );
  await pool.query(
    `UPDATE sub_cue_timers
     SET user_id = 'operator', user_name = 'Operator', updated_at = NOW()
     WHERE event_id = $1 AND (user_id = $2 OR user_name = $3)`,
    [eventId, userId, userName]
  );
  const timerResult = await pool.query(
    'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
    [eventId]
  );
  if (timerResult.rows[0]) broadcastTimerUpdated(eventId, timerResult.rows[0]);
  const subResult = await pool.query(
    'SELECT * FROM sub_cue_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
    [eventId]
  );
  if (subResult.rows[0]) broadcastSubCueTimerUpdated(eventId, subResult.rows[0]);
}

/** Disarm unloads the synced cue so the loaded line and countdown clear. */
async function stopSyncedCueAndBroadcast(eventId, userId, userName, itemId) {
  const itemNum = parseInt(itemId, 10);
  const hasItem = Number.isFinite(itemNum);
  const params = hasItem ? [eventId, userId, userName, itemNum] : [eventId, userId, userName];
  const match = hasItem
    ? '(user_id = $2 OR user_name = $3 OR item_id = $4)'
    : '(user_id = $2 OR user_name = $3)';
  const active = await pool.query(
    `UPDATE active_timers
     SET is_running = false,
         is_active = false,
         timer_state = 'stopped',
         user_id = 'operator',
         user_name = 'Operator',
         updated_at = NOW()
     WHERE event_id = $1 AND ${match}
     RETURNING *`,
    params
  );
  const sub = await pool.query(
    `UPDATE sub_cue_timers
     SET is_running = false,
         is_active = false,
         user_id = 'operator',
         user_name = 'Operator',
         updated_at = NOW()
     WHERE event_id = $1 AND ${match}
     RETURNING *`,
    params
  );
  if (active.rows[0]) {
    broadcastTimerUpdated(eventId, active.rows[0]);
    broadcastUpdate(eventId, 'timerStopped', {
      event_id: eventId,
      item_id: active.rows[0].item_id,
      timer_state: 'stopped',
    });
  } else {
    console.warn(
      `Disarm found no Mitti/AV timer to clear for ${eventId} (user ${userId}, item ${itemId ?? 'none'})`
    );
  }
  if (sub.rows.length > 0) {
    broadcastUpdate(eventId, 'subCueTimerStopped', {
      event_id: eventId,
      stopped_count: sub.rows.length,
    });
  }
}

function clearAvPlayoutTimeSource(eventId) {
  avplayoutTimeSourceByEvent.delete(eventId);
}

function clearAvPlayoutPending(eventId) {
  avplayoutPendingByEvent.delete(eventId);
}

function clearAllAvPlayoutState(eventId) {
  clearAvPlayoutTimeSource(eventId);
  clearAvPlayoutPending(eventId);
}

// Upstash Redis REST API helper - for caching graphics data
const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

function getUpstashCacheUrl(key) {
  return new URL(`/get/${encodeURIComponent(String(key))}`, UPSTASH_URL).toString();
}

/** Escape text for use outside CDATA. */
function escapeXmlText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Sanitize text for inside a CDATA section (only ]]> is unsafe). */
function forCdata(value) {
  return String(value ?? '').replace(/]]>/g, ']]]]><![CDATA[>');
}

function buildLowerThirdsXml(eventId, scheduleItems) {
  const lowerThirdsData = [];
  (scheduleItems || []).forEach((item) => {
    const speakers = [];
    if (item.speakersText) {
      try {
        const speakersArray =
          typeof item.speakersText === 'string' ? JSON.parse(item.speakersText) : item.speakersText;
        if (Array.isArray(speakersArray)) {
          speakersArray.forEach((speaker) => {
            speakers.push({
              title: speaker.fullName || speaker.name || '',
              subtitle: [speaker.title, speaker.org].filter(Boolean).join('\n'),
              photo: speaker.photoLink || '',
              slot: speaker.slot || 1,
            });
          });
        }
      } catch (e) {
        console.error('Error parsing speakers:', e);
      }
    }
    lowerThirdsData.push({
      id: String(item.id),
      cue: item.customFields?.cue || '',
      program: item.programType || '',
      segmentName: item.segmentName || '',
      speakers,
    });
  });

  const xmlHeader = '<?xml version="1.0" encoding="UTF-8"?>';
  const xmlContent = `
<data>
  <timestamp>${new Date().toISOString()}</timestamp>
  <event_id>${escapeXmlText(eventId)}</event_id>
  <lower_thirds>
    ${lowerThirdsData
      .map((item) => {
        const speakers = new Array(21).fill('');
        if (item.speakers && item.speakers.length > 0) {
          item.speakers.forEach((speaker) => {
            const slot = speaker.slot || 1;
            if (slot >= 1 && slot <= 7) {
              const baseIdx = (slot - 1) * 3;
              speakers[baseIdx] = speaker.title || '';
              speakers[baseIdx + 1] = speaker.subtitle || '';
              speakers[baseIdx + 2] = speaker.photo || '';
            }
          });
        }
        return `
    <item>
      <id>${escapeXmlText(item.id)}</id>
      <cue><![CDATA[${forCdata(item.cue)}]]></cue>
      <program><![CDATA[${forCdata(item.program)}]]></program>
      <segment_name><![CDATA[${forCdata(item.segmentName)}]]></segment_name>
      <speaker_1_name><![CDATA[${forCdata(speakers[0])}]]></speaker_1_name>
      <speaker_1_title_org><![CDATA[${forCdata(speakers[1])}]]></speaker_1_title_org>
      <speaker_1_photo><![CDATA[${forCdata(speakers[2])}]]></speaker_1_photo>
      <speaker_2_name><![CDATA[${forCdata(speakers[3])}]]></speaker_2_name>
      <speaker_2_title_org><![CDATA[${forCdata(speakers[4])}]]></speaker_2_title_org>
      <speaker_2_photo><![CDATA[${forCdata(speakers[5])}]]></speaker_2_photo>
      <speaker_3_name><![CDATA[${forCdata(speakers[6])}]]></speaker_3_name>
      <speaker_3_title_org><![CDATA[${forCdata(speakers[7])}]]></speaker_3_title_org>
      <speaker_3_photo><![CDATA[${forCdata(speakers[8])}]]></speaker_3_photo>
      <speaker_4_name><![CDATA[${forCdata(speakers[9])}]]></speaker_4_name>
      <speaker_4_title_org><![CDATA[${forCdata(speakers[10])}]]></speaker_4_title_org>
      <speaker_4_photo><![CDATA[${forCdata(speakers[11])}]]></speaker_4_photo>
      <speaker_5_name><![CDATA[${forCdata(speakers[12])}]]></speaker_5_name>
      <speaker_5_title_org><![CDATA[${forCdata(speakers[13])}]]></speaker_5_title_org>
      <speaker_5_photo><![CDATA[${forCdata(speakers[14])}]]></speaker_5_photo>
      <speaker_6_name><![CDATA[${forCdata(speakers[15])}]]></speaker_6_name>
      <speaker_6_title_org><![CDATA[${forCdata(speakers[16])}]]></speaker_6_title_org>
      <speaker_6_photo><![CDATA[${forCdata(speakers[17])}]]></speaker_6_photo>
      <speaker_7_name><![CDATA[${forCdata(speakers[18])}]]></speaker_7_name>
      <speaker_7_title_org><![CDATA[${forCdata(speakers[19])}]]></speaker_7_title_org>
      <speaker_7_photo><![CDATA[${forCdata(speakers[20])}]]></speaker_7_photo>
    </item>`;
      })
      .join('')}
  </lower_thirds>
</data>`;

  return xmlHeader + xmlContent;
}

function buildLowerThirdsCsv(scheduleItems) {
  let csv =
    'Row,Cue,Program,Segment Name,Speaker 1 Name,Speaker 1 Title/Org,Speaker 1 Photo,Speaker 2 Name,Speaker 2 Title/Org,Speaker 2 Photo,Speaker 3 Name,Speaker 3 Title/Org,Speaker 3 Photo,Speaker 4 Name,Speaker 4 Title/Org,Speaker 4 Photo,Speaker 5 Name,Speaker 5 Title/Org,Speaker 5 Photo,Speaker 6 Name,Speaker 6 Title/Org,Speaker 6 Photo,Speaker 7 Name,Speaker 7 Title/Org,Speaker 7 Photo\n';

  (scheduleItems || []).forEach((item, index) => {
    const speakers = new Array(21).fill('');
    if (item.speakersText) {
      try {
        const speakersArray =
          typeof item.speakersText === 'string' ? JSON.parse(item.speakersText) : item.speakersText;
        if (Array.isArray(speakersArray)) {
          speakersArray.forEach((speaker) => {
            const slot = speaker.slot || 1;
            if (slot >= 1 && slot <= 7) {
              const baseIdx = (slot - 1) * 3;
              speakers[baseIdx] = speaker.fullName || speaker.name || '';
              speakers[baseIdx + 1] = [speaker.title, speaker.org].filter(Boolean).join('\n');
              speakers[baseIdx + 2] = speaker.photoLink || '';
            }
          });
        }
      } catch (e) {
        console.error('Error parsing speakers:', e);
      }
    }
    const cue = item.customFields?.cue || '';
    const program = item.programType || '';
    const segmentName = item.segmentName || '';
    csv += `${index + 1},${escapeCsvField(cue)},${escapeCsvField(program)},${escapeCsvField(segmentName)}`;
    for (let i = 0; i < 21; i++) {
      csv += `,${escapeCsvField(speakers[i])}`;
    }
    csv += '\n';
  });
  return csv;
}

function buildScheduleXml(eventId, scheduleItems) {
  const xmlHeader = '<?xml version="1.0" encoding="UTF-8"?>';
  const xmlContent = `
<data>
  <timestamp>${new Date().toISOString()}</timestamp>
  <event_id>${escapeXmlText(eventId)}</event_id>
  <schedule>
    ${(scheduleItems || [])
      .map(
        (item, index) => `
    <item>
      <row>${index + 1}</row>
      <day>${Number(item.day) || 1}</day>
      <cue><![CDATA[${forCdata(item.customFields?.cue || '')}]]></cue>
      <program><![CDATA[${forCdata(item.programType || '')}]]></program>
      <segment_name><![CDATA[${forCdata(item.segmentName || '')}]]></segment_name>
      <duration_hours>${Number(item.durationHours) || 0}</duration_hours>
      <duration_minutes>${Number(item.durationMinutes) || 0}</duration_minutes>
      <duration_seconds>${Number(item.durationSeconds) || 0}</duration_seconds>
      <notes><![CDATA[${forCdata(item.notes || '')}]]></notes>
      <has_ppt>${item.hasPPT ? 'true' : 'false'}</has_ppt>
      <has_qa>${item.hasQA ? 'true' : 'false'}</has_qa>
      <has_poll>${item.hasPoll ? 'true' : 'false'}</has_poll>
    </item>`
      )
      .join('')}
  </schedule>
</data>`;
  return xmlHeader + xmlContent;
}

function buildCustomColumnsXml(eventId, scheduleItems, customColumns) {
  const columnKeys = Object.keys(customColumns || {});
  if (columnKeys.length === 0) return null;
  const xmlHeader = '<?xml version="1.0" encoding="UTF-8"?>';
  // Column keys become element names — keep them XML-safe
  const safeKeys = columnKeys.map((key) => ({
    key,
    tag: String(key).replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^([^A-Za-z_])/, '_$1'),
  }));
  const xmlContent = `
<data>
  <timestamp>${new Date().toISOString()}</timestamp>
  <event_id>${escapeXmlText(eventId)}</event_id>
  <custom_columns>
    ${(scheduleItems || [])
      .map((item, index) => {
        const customFields = item.customFields || {};
        return `
    <item>
      <row>${index + 1}</row>
      <day>${Number(item.day) || 1}</day>
      ${safeKeys
        .map(
          ({ key, tag }) =>
            `<${tag}><![CDATA[${forCdata(customFields[key] || '')}]]></${tag}>`
        )
        .join('\n      ')}
    </item>`;
      })
      .join('')}
  </custom_columns>
</data>`;
  return xmlHeader + xmlContent;
}

function escapeCsvField(str) {
  return `"${String(str || '').replace(/"/g, '""')}"`;
}

/** Optional ?day=N for multi-day events. null = all days. */
function parseDayQuery(queryDay) {
  if (queryDay == null || queryDay === '') return { ok: true, day: null };
  const n = parseInt(String(queryDay), 10);
  if (!Number.isFinite(n) || n < 1) {
    return { ok: false, day: null, error: 'day must be a positive integer (e.g. day=1)' };
  }
  return { ok: true, day: n };
}

function filterScheduleItemsByDay(scheduleItems, day) {
  const list = Array.isArray(scheduleItems) ? scheduleItems : [];
  if (day == null) return list;
  return list.filter((item) => Number(item.day || 1) === day);
}

function listScheduleDays(scheduleItems) {
  const days = new Set();
  for (const item of scheduleItems || []) {
    const d = Number(item.day || 1);
    if (Number.isFinite(d) && d >= 1) days.add(d);
  }
  if (days.size === 0) days.add(1);
  return [...days].sort((a, b) => a - b);
}

function feedCacheKey(kind, eventId, day) {
  return day == null ? `${kind}-${eventId}` : `${kind}-${eventId}-d${day}`;
}

async function cacheScheduleFeedsForEvent(eventId, scheduleItems, customColumns = {}) {
  const days = listScheduleDays(scheduleItems);
  const allXml = buildScheduleXml(eventId, scheduleItems);
  const allCsv = buildScheduleCsv(scheduleItems);
  await setUpstashCache(feedCacheKey('schedule-xml', eventId, null), allXml, 3600);
  await setUpstashCache(feedCacheKey('schedule-csv', eventId, null), allCsv, 3600);

  await setUpstashCache(
    feedCacheKey('lower-thirds-xml', eventId, null),
    buildLowerThirdsXml(eventId, scheduleItems),
    3600
  );
  await setUpstashCache(
    feedCacheKey('lower-thirds-csv', eventId, null),
    buildLowerThirdsCsv(scheduleItems),
    3600
  );

  for (const day of days) {
    const dayItems = filterScheduleItemsByDay(scheduleItems, day);
    await setUpstashCache(
      feedCacheKey('schedule-xml', eventId, day),
      buildScheduleXml(eventId, dayItems),
      3600
    );
    await setUpstashCache(
      feedCacheKey('schedule-csv', eventId, day),
      buildScheduleCsv(dayItems),
      3600
    );
    await setUpstashCache(
      feedCacheKey('lower-thirds-xml', eventId, day),
      buildLowerThirdsXml(eventId, dayItems),
      3600
    );
    await setUpstashCache(
      feedCacheKey('lower-thirds-csv', eventId, day),
      buildLowerThirdsCsv(dayItems),
      3600
    );
  }

  const customColumnsXml = buildCustomColumnsXml(eventId, scheduleItems, customColumns);
  if (customColumnsXml) {
    const customColumnsCsv = buildCustomColumnsCsv(scheduleItems, customColumns);
    await setUpstashCache(feedCacheKey('custom-columns-xml', eventId, null), customColumnsXml, 3600);
    await setUpstashCache(feedCacheKey('custom-columns-csv', eventId, null), customColumnsCsv, 3600);
    for (const day of days) {
      const dayItems = filterScheduleItemsByDay(scheduleItems, day);
      const dayXml = buildCustomColumnsXml(eventId, dayItems, customColumns);
      if (dayXml) {
        await setUpstashCache(feedCacheKey('custom-columns-xml', eventId, day), dayXml, 3600);
        await setUpstashCache(
          feedCacheKey('custom-columns-csv', eventId, day),
          buildCustomColumnsCsv(dayItems, customColumns),
          3600
        );
      }
    }
  }
}

function buildScheduleCsv(scheduleItems) {
  let csv =
    'Row,Day,Cue,Program,Segment Name,Duration Hours,Duration Minutes,Duration Seconds,Notes,Has PPT,Has QA,Has Poll\n';
  (scheduleItems || []).forEach((item, index) => {
    csv += `${index + 1},${Number(item.day) || 1},${escapeCsvField(item.customFields?.cue || '')},${escapeCsvField(item.programType || '')},${escapeCsvField(item.segmentName || '')},${item.durationHours || 0},${item.durationMinutes || 0},${item.durationSeconds || 0},${escapeCsvField(item.notes || '')},${item.hasPPT ? 'Yes' : 'No'},${item.hasQA ? 'Yes' : 'No'},${item.hasPoll ? 'Yes' : 'No'}\n`;
  });
  return csv;
}

function buildCustomColumnsCsv(scheduleItems, customColumns) {
  const columnKeys = Object.keys(customColumns || {});
  if (columnKeys.length === 0) {
    return 'Row,Day\n';
  }
  let csv = 'Row,Day,' + columnKeys.map((key) => `"${key}"`).join(',') + '\n';
  (scheduleItems || []).forEach((item, index) => {
    const customFields = item.customFields || {};
    csv += `${index + 1},${Number(item.day) || 1}`;
    columnKeys.forEach((key) => {
      csv += `,${escapeCsvField(customFields[key] || '')}`;
    });
    csv += '\n';
  });
  return csv;
}

async function setUpstashCache(key, value, expirySeconds = 3600) {
  if (!UPSTASH_URL || !UPSTASH_TOKEN) {
    console.log('⚠️ Upstash not configured, skipping cache update');
    return false;
  }
  
  try {
    const encodedKey = encodeURIComponent(String(key));
    const encodedValue = encodeURIComponent(String(value));
    const safeExpiry = Number.isFinite(Number(expirySeconds))
      ? Math.max(1, Math.floor(Number(expirySeconds)))
      : 3600;
    const upstashEndpoint = new URL(`/set/${encodedKey}/${encodedValue}`, UPSTASH_URL);
    upstashEndpoint.searchParams.set('EX', String(safeExpiry));

    const response = await fetch(upstashEndpoint.toString(), {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${UPSTASH_TOKEN}`
      }
    });
    
    if (response.ok) {
      console.log(`✅ Upstash cache updated: ${key}`);
      return true;
    } else {
      console.error(`❌ Upstash cache update failed for ${key}:`, response.status);
      return false;
    }
  } catch (error) {
    console.error(`❌ Upstash error for ${key}:`, error.message);
    return false;
  }
}

// Regenerate all Upstash cache formats when schedule updates
async function regenerateUpstashCache(eventId, runOfShowData) {
  if (!UPSTASH_URL || !UPSTASH_TOKEN) {
    console.log('⚠️ Upstash not configured, skipping cache regeneration');
    return;
  }
  
  try {
    const scheduleItems = runOfShowData.schedule_items || [];

    // Lower Thirds + Schedule + Custom Columns (all days + per-day)
    await cacheScheduleFeedsForEvent(eventId, scheduleItems, runOfShowData.custom_columns || {});
    
    console.log('✅ Upstash cache regenerated for event (Lower Thirds + Schedule + Custom Columns):', eventId);
  } catch (error) {
    console.error('❌ Error regenerating Upstash cache:', error);
  }
}

// Middleware
app.set('trust proxy', 1);
app.use(helmet());
// In development allow any origin (so other computers on LAN can POST e.g. to /api/auth/check-domain)
const ADMIN_CORS_HEADERS = [
  'Content-Type',
  'Authorization',
  'X-Admin-Key',
  'X-Admin-Pin',
  'X-ROS-Role',
  'X-ROS-Client-Page',
  'X-ROS-Display-Label',
  'X-ROS-Companion-Host',
  'X-ROS-Companion-Module',
  'X-ROS-Event-Id',
];
const RATE_LIMIT_CORS_HEADERS = ['RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'Retry-After'];
const corsOptions = {
  origin: isProduction ? true : true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ADMIN_CORS_HEADERS,
  exposedHeaders: RATE_LIMIT_CORS_HEADERS,
};
app.use(cors(corsOptions));
app.use(morgan('combined'));
app.use(express.json({ limit: '20mb' }));
app.use(createDisplaySyncPollGuard(pool));

// API auth: resolves Bearer/query tokens; enforces REQUIRE_API_AUTH when legacy mode is off
applyAuthRateLimits(app, pool);
installOpsAlerts(app, pool);
app.use(createApiAuthMiddleware(pool, apiAuthConfig));
// After auth so hot-traffic rows can include signed-in user email/name
app.use(createDisplayPollTrackerMiddleware());
registerAuthRoutes(app, pool, { requireAdminAuth });
registerUserReportRoutes(app, pool);
registerAppSettingsRoutes(app, pool, { requireAdminAccess });
registerKeepInTheKnowRoutes(app, pool, {
  requireAdminAccess,
  getCampaignConfig: async () => {
    try {
      await ensureAppSettingsColumns(pool);
      await ensureAcksTable(pool);
      const settings = await readAppSettingsRow(pool);
      return {
        enabled: !!settings.keepInTheKnowEnabled,
        campaignId: settings.keepInTheKnowCampaignId,
      };
    } catch (err) {
      console.warn('[keep-in-the-know] getCampaignConfig failed:', err?.message || err);
      return { enabled: false, campaignId: 'schedule-views-v1' };
    }
  },
});
registerFeatureUpdatesRoutes(app, pool, { requireAdminAccess });
registerElevenLabsVogRoutes(app, { requireAdminAccess });
registerEventVogScriptRoutes(app, { pool, userCanAccessEvent, broadcastUpdate });
registerEventCueFileRoutes(app, pool);
registerAppDownloadRoutes(app);
registerPowerpointRoutes(app, {
  pool,
  isBucketConfigured,
  getS3,
  getBucketConfig,
  broadcastUpdate,
  broadcastTimerUpdated,
  resolveCueDurationSeconds,
  clearSyncState: (eventId) => {
    try {
      clearAllResolumeState(eventId);
    } catch {
      /* ignore */
    }
  },
});
registerPowerpointPlaybackRoutes(app, { pool, broadcastUpdate });
registerVmixDatasourceBridgeRoutes(app, { pool, broadcastUpdate });
const { registerDisplayClientRoutes } = require('./lib/display-clients');
registerDisplayClientRoutes(app, { pool });
registerEventBoardRoutes(app, {
  pool,
  userCanAccessEvent,
  isBucketConfigured,
  getS3,
  getBucketConfig,
  safeOriginalName,
  multer,
});
registerSpeakerRoutes(app, { pool, userCanManageSpeakers });
console.log(
  `[api-auth] require=${apiAuthConfig.requireLevel} legacyPublic=${apiAuthConfig.allowLegacy} sessionTtlHours=${apiAuthConfig.sessionTtlHours}`
);
if (isNeonAuthConfigured()) {
  console.log(`[api-auth] Neon Auth JWT validation enabled (${getNeonAuthBaseUrl()})`);
} else {
  console.warn('[api-auth] NEON_AUTH_BASE_URL not set — using legacy API login tokens only');
}

// Multer for agenda file upload (PDF / Word / Excel)
const agendaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.(pdf|docx|xlsx|xls)$/i.test(file.originalname) ||
      [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel',
      ].includes(file.mimetype);
    if (ok) cb(null, true);
    else cb(new Error('Only PDF, Word (.docx), or Excel (.xlsx/.xls) files are allowed'));
  }
});

const CREATIVE_REVIEW_MAX_FILE_BYTES = 50 * 1024 * 1024;
const CREATIVE_REVIEW_SIGNED_URL_TTL_SEC = 60 * 60;
const CREATIVE_REVIEW_ALLOWED_EXT = new Set(['pdf', 'doc', 'docx', 'ppt', 'pptx']);
const CREATIVE_FILE_REF_PREFIX = 'rosfile://';

function creativeFileExt(name = '') {
  const m = String(name).toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

function creativeFileAllowed(file) {
  if (!file) return false;
  const ext = creativeFileExt(file.originalname || '');
  if (CREATIVE_REVIEW_ALLOWED_EXT.has(ext)) return true;
  const mime = String(file.mimetype || '').toLowerCase();
  return (
    mime === 'application/pdf' ||
    mime === 'application/msword' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/vnd.ms-powerpoint' ||
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  );
}

function isCreativeFileRef(value) {
  return typeof value === 'string' && value.startsWith(CREATIVE_FILE_REF_PREFIX);
}

function creativeFileIdFromRef(value) {
  if (!isCreativeFileRef(value)) return null;
  const id = value.slice(CREATIVE_FILE_REF_PREFIX.length).trim();
  return id || null;
}

function creativeFileRef(fileId) {
  return `${CREATIVE_FILE_REF_PREFIX}${fileId}`;
}

function isLikelySignedStorageUrl(value) {
  const v = String(value || '');
  return (
    v.includes('X-Amz-Algorithm=') ||
    v.includes('X-Amz-Credential=') ||
    v.includes('X-Amz-Signature=') ||
    v.includes('AWSAccessKeyId=')
  );
}

async function buildCreativeEmbedUrlFromRow(row) {
  if (!row || !row.object_key || !isBucketConfigured()) return null;
  const s3 = getS3();
  const { bucket } = getBucketConfig();
  if (!s3 || !bucket) return null;
  const signed = await getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucket,
      Key: row.object_key,
    }),
    { expiresIn: CREATIVE_REVIEW_SIGNED_URL_TTL_SEC }
  );
  const ext = creativeFileExt(row.original_name || '');
  if (ext === 'doc' || ext === 'docx' || ext === 'ppt' || ext === 'pptx') {
    return `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(signed)}`;
  }
  return signed;
}

async function resolveCreativePdfUrl(eventId, rawUrl) {
  if (!isCreativeFileRef(rawUrl)) return rawUrl || null;
  const fileId = creativeFileIdFromRef(rawUrl);
  if (!fileId) return null;
  await ensureEventCueFilesSchema(pool);
  const r = await pool.query(
    `SELECT * FROM public.event_cue_files WHERE id = $1 AND event_id = $2 LIMIT 1`,
    [fileId, eventId]
  );
  const row = r.rows[0];
  if (!row) return null;
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) return null;
  return buildCreativeEmbedUrlFromRow(row);
}

const creativeReviewUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CREATIVE_REVIEW_MAX_FILE_BYTES },
  fileFilter: (req, file, cb) => {
    if (creativeFileAllowed(file)) cb(null, true);
    else cb(new Error('Only PDF, Word (.doc/.docx), or PowerPoint (.ppt/.pptx) files are allowed.'));
  },
});

// Health check endpoint - lightweight version to reduce Neon queries
async function probeUpstashHealth() {
  const configured = !!(UPSTASH_URL && UPSTASH_TOKEN);
  if (!configured) {
    return {
      configured: false,
      connected: false,
      label: 'Upstash',
      error: 'Not configured',
    };
  }
  const started = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const response = await fetch(new URL('/ping', UPSTASH_URL).toString(), {
      method: 'GET',
      headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - started;
    const data = await response.json().catch(() => ({}));
    const connected =
      response.ok && String(data.result || '').toUpperCase() === 'PONG';
    return {
      configured: true,
      connected,
      label: 'Upstash',
      latencyMs,
      error: connected ? null : data.error || `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      label: 'Upstash',
      latencyMs: Date.now() - started,
      error: error.name === 'AbortError' ? 'Timeout' : error.message || 'Unreachable',
    };
  }
}

function buildRailwayHealthMeta() {
  return {
    nodeVersion: process.version,
    uptimeSeconds: Math.floor(process.uptime()),
    env: process.env.NODE_ENV || 'development',
    powerpointRoutes: true,
    // Bump when master should trigger a Railway autodeploy smoke check.
    apiRevision: 'osc-stop-completed-20261119b',
  };
}

async function buildDeepHealthPayload() {
  const timestamp = new Date().toISOString();
  const railwayMeta = buildRailwayHealthMeta();
  const [neonResult, upstash] = await Promise.all([
    pool.query('SELECT 1 AS health, current_database() AS name').then(
      (result) => ({
        ok: true,
        connected: result.rows[0].health === 1,
        dbName: result.rows[0].name || null,
      }),
      (error) => ({ ok: false, connected: false, dbName: null, error: error.message })
    ),
    probeUpstashHealth(),
  ]);
  const upstashConfigured = !!upstash.configured;
  if (neonResult.ok) {
    return {
      status: 'healthy',
      depth: 'deep',
      timestamp,
      dbConnected: neonResult.connected,
      database: 'connected',
      upstashConfigured,
      services: {
        neon: { connected: neonResult.connected, label: 'Neon', dbName: neonResult.dbName },
        railway: { connected: true, label: 'Railway', ...railwayMeta },
        upstash,
      },
    };
  }
  return {
    status: 'unhealthy',
    depth: 'deep',
    error: neonResult.error,
    timestamp,
    dbConnected: false,
    upstashConfigured,
    services: {
      neon: { connected: false, label: 'Neon', dbName: null },
      railway: { connected: true, label: 'Railway', ...railwayMeta },
      upstash,
    },
  };
}

// Liveness: no Neon/Upstash probes (for UptimeRobot — avoids waking the database every few minutes)
app.get('/health', (req, res) => {
  const railwayMeta = buildRailwayHealthMeta();
  res.json({
    status: 'healthy',
    depth: 'live',
    timestamp: new Date().toISOString(),
    services: {
      railway: { connected: true, label: 'Railway', ...railwayMeta },
    },
  });
});

// Readiness: Neon + Upstash (Admin Services, manual checks)
app.get('/health/deep', async (req, res) => {
  const payload = await buildDeepHealthPayload();
  if (payload.status === 'healthy') {
    res.json(payload);
  } else {
    res.status(500).json(payload);
  }
});

// Admin presence: active events and viewers (protected by admin key)
// Registered early with other /api routes. Handler uses presenceByEvent (defined in Socket section).
app.get('/api/admin/auth-status', adminAuthStatus);

app.get('/api/admin/platform-maintenance', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const report = await buildPlatformMaintenanceReport();
    res.json(report);
  } catch (err) {
    console.error('[platform-maintenance]', err);
    res.status(500).json({ error: err.message || 'Failed to build platform maintenance report' });
  }
});

app.get('/api/admin/hot-display-traffic', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const rows = snapshotDisplayPollTraffic();
    const eventIds = [...new Set(rows.map((r) => r.eventId).filter(Boolean))];
    let idToName = new Map();
    let idToSync = new Map();
    if (eventIds.length > 0) {
      const r = await pool.query(
        `SELECT id, name, schedule_data
         FROM calendar_events
         WHERE id::text = ANY($1)`,
        [eventIds]
      );
      idToName = new Map(r.rows.map((row) => [String(row.id).toLowerCase(), row.name || 'Unknown']));
      idToSync = new Map(
        r.rows.map((row) => {
          const sd = row.schedule_data && typeof row.schedule_data === 'object' ? row.schedule_data : {};
          return [String(row.id).toLowerCase(), sd.displaySyncEnabled !== false];
        })
      );
    }
    // Hide display-sync resume-check polls for events already paused — those are expected
    // (tabs checking "can I resume?") and look like kill-list noise when Pause already worked.
    const clients = rows
      .map((row) => {
        const displaySyncEnabled = idToSync.has(row.eventId) ? idToSync.get(row.eventId) : true;
        return {
          ...row,
          eventName: idToName.get(row.eventId) || `Event ${row.eventId.slice(0, 8)}…`,
          displaySyncEnabled,
        };
      })
      .filter((row) => !(row.kind === 'display-sync' && row.displaySyncEnabled === false));
    res.json({
      windowSeconds: 60,
      autoPause: getDisplaySyncAutoPauseStatus(),
      clients,
    });
  } catch (err) {
    console.error('[admin hot-display-traffic] error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/auto-pause-stale-displays', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const report = await autoPauseStaleDisplaySync(pool, { broadcastUpdate });
    res.json({ ok: true, ...report });
  } catch (err) {
    console.error('[admin auto-pause-stale-displays] error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/presence', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const eventIds = Array.from(presenceByEvent.keys());
    console.log('[admin presence] eventIds:', eventIds.length, eventIds.slice(0, 5));
    if (eventIds.length === 0) {
      return res.json({ events: [] });
    }
    const ids = eventIds.map(String);
    const r = await pool.query(
      'SELECT id, name FROM calendar_events WHERE id::text = ANY($1)',
      [ids]
    );
    const idToName = new Map(r.rows.map((row) => [String(row.id), row.name || 'Unknown']));
    const events = eventIds.map((origId) => {
      const eid = String(origId);
      const m = presenceByEvent.get(origId);
      const viewers = m ? Array.from(m.values()).map((v) => {
        const joinedAtMs = typeof v.joinedAt === 'number' ? v.joinedAt : null;
        return {
          userId: v.userId,
          userName: v.userName || '',
          userEmail: v.userEmail || '',
          userRole: v.userRole || 'VIEWER',
          joinedAt: joinedAtMs ? new Date(joinedAtMs).toISOString() : null,
          connectedSeconds: joinedAtMs ? Math.max(0, Math.floor((Date.now() - joinedAtMs) / 1000)) : null,
        };
      }) : [];
      return {
        eventId: eid,
        eventName: idToName.get(eid) || `Event ${eid}`,
        viewers
      };
    });
    res.json({ events });
  } catch (err) {
    console.error('[admin presence] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin puzzle (2nd gate): config and verify. Set ADMIN_PUZZLE_COLORS=red,green,blue in env to enable.
const ADMIN_PUZZLE_COLORS_RAW = process.env.ADMIN_PUZZLE_COLORS || '';
const ADMIN_PUZZLE_COLORS = ADMIN_PUZZLE_COLORS_RAW
  ? ADMIN_PUZZLE_COLORS_RAW.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  : [];

app.get('/api/admin/puzzle-config', (req, res) => {
  // Gate 2 is ADMIN_KEY only — Neon is_admin must not skip the password.
  if (!requireAdminAuth(req, res)) return;
  if (ADMIN_PUZZLE_COLORS.length === 0) {
    return res.json({ enabled: false });
  }
  res.json({ enabled: true, count: ADMIN_PUZZLE_COLORS.length });
});

app.post('/api/admin/puzzle-verify', express.json(), (req, res) => {
  if (!requireAdminAuth(req, res)) return;
  // Require ADMIN_PUZZLE_COLORS to be set; otherwise reject so wrong colors never get in
  if (ADMIN_PUZZLE_COLORS.length === 0) {
    return res.status(401).json({
      error: 'Puzzle not configured. In Railway (API service), add variable ADMIN_PUZZLE_COLORS with value: red,green,blue then redeploy.'
    });
  }
  const submitted = (req.body && req.body.colors ? req.body.colors : [])
    .map((c) => String(c).trim().toLowerCase())
    .filter(Boolean);
  const expected = [...ADMIN_PUZZLE_COLORS].sort();
  const got = [...submitted].sort();
  if (got.length !== expected.length || expected.some((c, i) => c !== got[i])) {
    return res.status(401).json({ error: 'Puzzle incorrect' });
  }
  res.json({ ok: true });
});

// Admin running timers: list events with running timers (protected by admin key)
app.get('/api/admin/running-timers', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const r = await pool.query(
      `SELECT at.event_id, at.item_id, at.cue_is, at.duration_seconds, at.started_at, at.timer_state,
              at.is_active, at.is_running, ce.name AS event_name
       FROM active_timers at
       LEFT JOIN calendar_events ce ON ce.id::text = at.event_id::text
       WHERE at.timer_state = 'running' OR (at.is_active = true AND at.is_running = true)
       ORDER BY at.updated_at DESC`
    );
    const timers = (r.rows || []).map((row) => ({
      eventId: String(row.event_id),
      eventName: row.event_name || `Event ${row.event_id}`,
      itemId: row.item_id,
      cueIs: row.cue_is || `CUE ${row.item_id}`,
      durationSeconds: row.duration_seconds,
      startedAt: row.started_at,
      timerState: row.timer_state,
    }));
    res.json({ timers });
  } catch (err) {
    console.error('[admin running-timers] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin stop timer: stop all timers for an event (protected by admin key)
app.post('/api/admin/stop-timer', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  const { event_id } = req.body || {};
  if (!event_id) {
    return res.status(400).json({ error: 'event_id required' });
  }
  try {
    const result = await pool.query(
      `UPDATE active_timers
       SET is_running = false, is_active = false, timer_state = 'stopped',
           user_name = COALESCE(user_name, 'Admin'), updated_at = NOW()
       WHERE event_id = $1
       RETURNING *`,
      [event_id]
    );
    const eventId = String(event_id);
    broadcastUpdate(eventId, 'timersStopped', { count: result.rows.length, event_id: eventId });
    res.json({
      success: true,
      stoppedCount: result.rows.length,
      message: `Stopped ${result.rows.length} timer(s) for event ${eventId}`,
    });
  } catch (err) {
    console.error('[admin stop-timer] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin force-disconnect a user (protected by admin key)
// Requires presenceByEvent and socketToEvent from Socket section (defined later in file)
app.post('/api/admin/disconnect-user', (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  const { eventId, userId } = req.body || {};
  if (!eventId || !userId) {
    return res.status(400).json({ error: 'eventId and userId required' });
  }
  try {
    const m = presenceByEvent.get(String(eventId));
    if (!m) {
      return res.json({ ok: true, disconnected: 0, message: 'No viewers for this event' });
    }
    const toDisconnect = [];
    for (const [sid, v] of m.entries()) {
      if (String(v.userId) === String(userId)) toDisconnect.push(sid);
    }
    for (const sid of toDisconnect) {
      const sock = io.sockets.sockets.get(sid);
      if (sock) {
        sock.emit('forceDisconnect', { reason: 'admin' });
        sock.disconnect(true);
        m.delete(sid);
        socketToEvent.delete(sid);
      }
    }
    if (toDisconnect.length > 0) {
      broadcastPresence(String(eventId));
    }
    console.log(`[admin disconnect-user] eventId=${eventId} userId=${userId} disconnected=${toDisconnect.length}`);
    res.json({ ok: true, disconnected: toDisconnect.length });
  } catch (err) {
    console.error('[admin disconnect-user] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin: revoke login sessions and kick every live socket for that account.
app.post('/api/admin/logout-user', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  const userId = req.body?.userId != null ? String(req.body.userId).trim() : '';
  const userEmail = typeof req.body?.userEmail === 'string' ? req.body.userEmail.trim() : '';
  if (!userId && !userEmail) {
    return res.status(400).json({ error: 'userId or userEmail required' });
  }
  try {
    const sessions = await revokeUserApiSessions(pool, { neonUserId: userId, email: userEmail });
    const emailLc = userEmail.toLowerCase();
    let disconnected = 0;
    for (const [eventId, m] of presenceByEvent.entries()) {
      const toDisconnect = [];
      for (const [sid, v] of m.entries()) {
        const matchId = userId && String(v.userId) === userId;
        const matchEmail = emailLc && String(v.userEmail || '').trim().toLowerCase() === emailLc;
        if (matchId || matchEmail) toDisconnect.push(sid);
      }
      for (const sid of toDisconnect) {
        const sock = io.sockets.sockets.get(sid);
        if (sock) {
          sock.emit('forceDisconnect', { reason: 'logout' });
          sock.disconnect(true);
        }
        m.delete(sid);
        socketToEvent.delete(sid);
        disconnected += 1;
      }
      if (toDisconnect.length > 0) {
        broadcastPresence(String(eventId));
      }
      if (m.size === 0) presenceByEvent.delete(eventId);
    }
    console.log(
      `[admin logout-user] userId=${userId || '-'} email=${userEmail || '-'} sessions=${sessions.total} sockets=${disconnected}`
    );
    res.json({ ok: true, sessionsRevoked: sessions.total, disconnected });
  } catch (err) {
    console.error('[admin logout-user] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// --- Approved Email Domains (User Domain Admin Auth) ---
// POST /api/auth/check-domain is registered in lib/api-auth.js (registerAuthRoutes)

// Admin: list approved domains
app.get('/api/admin/approved-domains', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const r = await pool.query(
      'SELECT domain FROM public.admin_approved_domains ORDER BY LOWER(domain)'
    );
    const domains = (r.rows || []).map((row) => row.domain || '').filter(Boolean);
    res.json({ domains });
  } catch (err) {
    const msg = err.message || '';
    const missing = err.code === '42P01' || msg.includes('admin_approved_domains') && (msg.includes('does not exist') || msg.includes('doesn\'t exist'));
    if (missing) {
      return res.json({ domains: [], needsMigration: true });
    }
    console.error('[admin approved-domains GET] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin: create approved-domains table if missing (migration 024)
app.post('/api/admin/approved-domains/sync-table', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.admin_approved_domains (
        id SERIAL PRIMARY KEY,
        domain TEXT NOT NULL UNIQUE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_admin_approved_domains_domain
        ON public.admin_approved_domains (LOWER(domain))
    `);
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin approved-domains sync-table] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin: add a domain
function normalizeApprovedDomain(raw) {
  let domain = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!domain) return '';
  if (domain.includes('@')) {
    const parts = domain.split('@').filter(Boolean);
    domain = parts[parts.length - 1] || '';
  }
  domain = domain
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .split('#')[0]
    .trim();
  return domain;
}

app.post('/api/admin/approved-domains', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  const domain = normalizeApprovedDomain((req.body || {}).domain);
  if (!domain || domain.includes(' ') || !domain.includes('.')) {
    return res.status(400).json({ error: 'Valid domain required (e.g. company.com)' });
  }
  try {
    await pool.query(
      'INSERT INTO public.admin_approved_domains (domain) VALUES ($1) ON CONFLICT (domain) DO NOTHING',
      [domain]
    );
    const r = await pool.query('SELECT domain FROM public.admin_approved_domains ORDER BY LOWER(domain)');
    const domains = (r.rows || []).map((row) => row.domain || '').filter(Boolean);
    res.json({ ok: true, domains });
  } catch (err) {
    const msg = err.message || '';
    const missing = err.code === '42P01' || (msg.includes('admin_approved_domains') && (msg.includes('does not exist') || msg.includes('doesn\'t exist')));
    if (missing) {
      return res.status(400).json({ error: 'Table admin_approved_domains does not exist. Run migration 024 on Neon.' });
    }
    console.error('[admin approved-domains POST] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin: remove a domain (domain in URL path)
app.delete('/api/admin/approved-domains/:domain', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  const domain = typeof req.params.domain === 'string' ? req.params.domain.trim().toLowerCase() : '';
  if (!domain) {
    return res.status(400).json({ error: 'Domain required' });
  }
  try {
    await pool.query('DELETE FROM public.admin_approved_domains WHERE LOWER(domain) = $1', [domain]);
    const r = await pool.query('SELECT domain FROM public.admin_approved_domains ORDER BY LOWER(domain)');
    const domains = (r.rows || []).map((row) => row.domain || '').filter(Boolean);
    res.json({ ok: true, domains });
  } catch (err) {
    const msg = err.message || '';
    const missing = err.code === '42P01' || (msg.includes('admin_approved_domains') && (msg.includes('does not exist') || msg.includes('doesn\'t exist')));
    if (missing) {
      return res.status(400).json({ error: 'Table admin_approved_domains does not exist. Run migration 024 on Neon.' });
    }
    console.error('[admin approved-domains DELETE] error:', err);
    res.status(500).json({ error: err.message });
  }
});

const PREFLIGHT_SECTIONS_SET = new Set(['Lighting', 'Audio', 'Broadcast', 'Media Playback']);

function normalizePreflightSection(value) {
  const s = String(value || '').trim();
  return PREFLIGHT_SECTIONS_SET.has(s) ? s : null;
}

// Admin: Pre-Flight standard template
app.get('/api/admin/preflight-template', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await runPreflightTemplateSyncTable(pool);
    await ensurePreflightTemplateSeeded(pool);
    const r = await pool.query(
      `SELECT id, section, label, sort_order, is_enabled, created_at, updated_at
       FROM preflight_checklist_template
       ORDER BY sort_order ASC, created_at ASC`
    );
    res.json({ items: r.rows });
  } catch (err) {
    console.error('[admin preflight-template GET]', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/preflight-template', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await runPreflightTemplateSyncTable(pool);
    const section = normalizePreflightSection(req.body?.section);
    const label = String(req.body?.label || '').trim();
    if (!section || !label) {
      return res.status(400).json({ error: 'section and label are required' });
    }
    const maxOrder = await pool.query(
      `SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM preflight_checklist_template`
    );
    const sortOrder = Number(maxOrder.rows[0]?.max_order ?? -1) + 1;
    const isEnabled = req.body?.is_enabled === false || req.body?.is_enabled === 'false' ? false : true;
    const r = await pool.query(
      `INSERT INTO preflight_checklist_template (section, label, sort_order, is_enabled)
       VALUES ($1, $2, $3, $4)
       RETURNING id, section, label, sort_order, is_enabled, created_at, updated_at`,
      [section, label, sortOrder, isEnabled]
    );
    res.status(201).json(r.rows[0]);
  } catch (err) {
    console.error('[admin preflight-template POST]', err);
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/preflight-template/:id', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const { id } = req.params;
    const body = req.body || {};
    const existing = await pool.query(`SELECT * FROM preflight_checklist_template WHERE id = $1`, [id]);
    if (!existing.rows[0]) return res.status(404).json({ error: 'Template item not found' });

    const updates = [];
    const values = [];
    let param = 1;

    if (body.section !== undefined) {
      const section = normalizePreflightSection(body.section);
      if (!section) return res.status(400).json({ error: 'Invalid section' });
      updates.push(`section = $${param++}`);
      values.push(section);
    }
    if (body.label !== undefined) {
      const label = String(body.label || '').trim();
      if (!label) return res.status(400).json({ error: 'label cannot be empty' });
      updates.push(`label = $${param++}`);
      values.push(label);
    }
    if (body.is_enabled !== undefined) {
      updates.push(`is_enabled = $${param++}`);
      values.push(body.is_enabled === true || body.is_enabled === 'true' || body.is_enabled === 1);
    }
    if (body.sort_order !== undefined) {
      updates.push(`sort_order = $${param++}`);
      values.push(Math.floor(Number(body.sort_order) || 0));
    }
    if (updates.length === 0) return res.status(400).json({ error: 'No changes provided' });
    updates.push('updated_at = NOW()');
    values.push(id);
    const r = await pool.query(
      `UPDATE preflight_checklist_template
       SET ${updates.join(', ')}
       WHERE id = $${param}
       RETURNING id, section, label, sort_order, is_enabled, created_at, updated_at`,
      values
    );
    res.json(r.rows[0]);
  } catch (err) {
    console.error('[admin preflight-template PATCH]', err);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/preflight-template/:id', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const { id } = req.params;
    const r = await pool.query(
      `DELETE FROM preflight_checklist_template WHERE id = $1 RETURNING id`,
      [id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Template item not found' });
    res.json({ ok: true, id });
  } catch (err) {
    console.error('[admin preflight-template DELETE]', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/preflight-template/reset-defaults', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await runPreflightTemplateSyncTable(pool);
    await pool.query(`DELETE FROM preflight_checklist_template`);
    for (let i = 0; i < PREFLIGHT_DEFAULT_TEMPLATE.length; i++) {
      const row = PREFLIGHT_DEFAULT_TEMPLATE[i];
      await pool.query(
        `INSERT INTO preflight_checklist_template (section, label, sort_order, is_enabled)
         VALUES ($1, $2, $3, TRUE)`,
        [row.section, row.label, i]
      );
    }
    const r = await pool.query(
      `SELECT id, section, label, sort_order, is_enabled, created_at, updated_at
       FROM preflight_checklist_template
       ORDER BY sort_order ASC, created_at ASC`
    );
    res.json({ ok: true, items: r.rows });
  } catch (err) {
    console.error('[admin preflight-template reset]', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin backup config: check if table exists (for debugging "migration required" when Neon says it's there)
app.get('/api/admin/backup-config/check-table', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const r = await pool.query(
      `SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'admin_backup_config') AS "exists"`
    );
    res.json({ exists: !!r.rows[0]?.exists });
  } catch (err) {
    res.json({ exists: false, error: err.message || String(err) });
  }
});

// Admin backup config: create table in API's DB (same as migration 022) - use when "API sees table: No"
app.post('/api/admin/backup-config/create-table', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await runBackupConfigSyncTable(pool);
    console.log('[admin backup-config] create-table: table created');
    res.json({ ok: true, message: 'Table created' });
  } catch (err) {
    console.error('[admin backup-config create-table] error:', err);
    res.status(500).json({ error: err.message || String(err) });
  }
});

// Personal notes popout: create table if missing (safe to run on every startup)
async function runUserEventNotesSyncTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.user_event_notes (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT,
      schedule_item_id BIGINT NOT NULL,
      column_key TEXT NOT NULL DEFAULT 'personal',
      content TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (event_id, user_id, schedule_item_id, column_key)
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_user_event_notes_event_user
      ON public.user_event_notes (event_id, user_id)
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_user_event_notes_item
      ON public.user_event_notes (event_id, schedule_item_id)
  `);
}

async function runComplaintLineSyncTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.complaint_line_notes (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT,
      category TEXT NOT NULL DEFAULT 'complaint'
        CHECK (category IN ('complaint', 'technical', 'client', 'other')),
      content TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_complaint_line_event_created
      ON public.complaint_line_notes (event_id, created_at DESC)
  `);
}

async function runCueActualStartsSyncTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.cue_actual_starts (
      event_id TEXT NOT NULL,
      item_id BIGINT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (event_id, item_id)
    )
  `);
  await db.query(`
    ALTER TABLE public.cue_actual_starts
    ALTER COLUMN item_id TYPE BIGINT
  `).catch(() => {});
}

async function runScriptCueBindingsSyncTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.script_cue_bindings (
      event_id TEXT NOT NULL,
      item_id BIGINT NOT NULL,
      script_id UUID NOT NULL REFERENCES public.scripts(id) ON DELETE CASCADE,
      jump_line INTEGER,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (event_id, item_id)
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_script_cue_bindings_script
      ON public.script_cue_bindings (script_id)
  `);
}

function normalizeTeleprompterCueKey(raw) {
  if (raw == null) return null;
  const stripped = String(raw).trim().replace(/^cue\s*/i, '').trim();
  return stripped ? stripped.toLowerCase() : null;
}

function parseTeleprompterCueMarkers(scriptText) {
  const out = {};
  String(scriptText || '').split('\n').forEach((line, index) => {
    const match = line.match(/\[\[\s*cue\s*:?\s*([0-9A-Za-z._-]+)\s*\]\]/i);
    if (!match) return;
    const key = normalizeTeleprompterCueKey(match[1]);
    if (key && out[key] == null) out[key] = index;
  });
  return out;
}

function scheduleCueList(scheduleItems) {
  const items = Array.isArray(scheduleItems) ? scheduleItems : [];
  return items
    .map((item) => {
      const itemId = parseInt(item?.id, 10);
      if (!Number.isFinite(itemId)) return null;
      const rawCue = item?.customFields?.cue ?? item?.custom_fields?.cue ?? '';
      const cueKey = normalizeTeleprompterCueKey(rawCue);
      const name = String(item?.segmentName || item?.segment_name || '').trim();
      return {
        item_id: itemId,
        day: Number(item?.day || 1),
        cue: rawCue ? String(rawCue) : '',
        cue_key: cueKey,
        name,
        label: rawCue ? String(rawCue) : name || `Item ${itemId}`,
      };
    })
    .filter(Boolean);
}

const eventScriptCueFollow = new Map();

async function resolveAndBroadcastScriptCueFollow(eventId, itemId) {
  if (!pool || !eventId) return;
  const id = parseInt(itemId, 10);
  if (!Number.isFinite(id)) return;
  try {
    const [bindRes, rosRes] = await Promise.all([
      pool.query(
        `SELECT b.event_id, b.item_id, b.script_id, b.jump_line,
                s.script_name, s.script_text, s.voice_ignore_lines
         FROM public.script_cue_bindings b
         JOIN public.scripts s ON s.id = b.script_id
         WHERE b.event_id = $1 AND b.item_id = $2`,
        [String(eventId), id]
      ),
      pool.query(
        'SELECT schedule_items FROM public.run_of_show_data WHERE event_id = $1',
        [String(eventId)]
      ),
    ]);
    const schedule = scheduleCueList(rosRes.rows[0]?.schedule_items);
    const cueRow = schedule.find((row) => row.item_id === id);
    const cueKey = cueRow?.cue_key || null;
    const cueLabel = cueRow?.label || (cueKey ? `CUE ${cueKey}` : '');

    let scriptId = null;
    let scriptName = '';
    let scriptText = '';
    let voiceIgnoreLines = [];
    let jumpLine = null;
    let reason = 'marker';

    if (bindRes.rows[0]) {
      const row = bindRes.rows[0];
      scriptId = row.script_id;
      scriptName = row.script_name || '';
      scriptText = row.script_text || '';
      voiceIgnoreLines = Array.isArray(row.voice_ignore_lines) ? row.voice_ignore_lines : [];
      if (row.jump_line != null && Number.isFinite(Number(row.jump_line))) {
        jumpLine = Number(row.jump_line);
      } else {
        const markers = parseTeleprompterCueMarkers(scriptText);
        jumpLine = cueKey != null && markers[cueKey] != null ? markers[cueKey] : 0;
      }
      reason = 'binding';
    } else {
      const active = eventActiveScripts.get(String(eventId));
      if (!active?.scriptText || !cueKey) return;
      const markers = parseTeleprompterCueMarkers(active.scriptText);
      if (markers[cueKey] == null) return;
      scriptId = active.scriptId || null;
      scriptName = active.scriptName || '';
      scriptText = active.scriptText;
      voiceIgnoreLines = Array.isArray(active.voiceIgnoreLines) ? active.voiceIgnoreLines : [];
      jumpLine = markers[cueKey];
      reason = 'marker';
    }

    const commentsRes = scriptId
      ? await pool.query(
          'SELECT * FROM public.script_comments WHERE script_id = $1 ORDER BY line_number ASC',
          [scriptId]
        )
      : { rows: [] };

    const payload = {
      eventId: String(eventId),
      itemId: id,
      cueKey,
      cueLabel,
      scriptId,
      scriptName,
      scriptText,
      comments: commentsRes.rows,
      voiceIgnoreLines,
      jumpLine,
      reason,
    };
    eventScriptCueFollow.set(String(eventId), payload);
    if (reason === 'binding') {
      eventActiveScripts.set(String(eventId), {
        scriptId,
        scriptName,
        scriptText,
        comments: commentsRes.rows,
        voiceIgnoreLines,
        updatedAt: Date.now(),
      });
      io.to(`event:${eventId}`).emit('scriptContentSync', {
        eventId: String(eventId),
        scriptId,
        scriptName,
        scriptText,
        comments: commentsRes.rows,
        voiceIgnoreLines,
        timestamp: Date.now(),
      });
    }
    io.to(`event:${eventId}`).emit('scriptCueFollow', payload);
  } catch (err) {
    console.warn('⚠️ script cue follow skipped:', err.message || err);
  }
}

async function runOperatorCountdownsSyncTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.operator_countdowns (
      event_id UUID PRIMARY KEY,
      label TEXT NOT NULL DEFAULT 'Operator Timer',
      duration_seconds INTEGER NOT NULL DEFAULT 300 CHECK (duration_seconds > 0),
      is_active BOOLEAN NOT NULL DEFAULT false,
      is_running BOOLEAN NOT NULL DEFAULT false,
      started_at TIMESTAMPTZ,
      sent_by TEXT,
      sent_by_name TEXT,
      sent_by_role TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_operator_countdowns_active
      ON public.operator_countdowns (event_id)
      WHERE is_active = true AND is_running = true
  `);
}

async function runCueCardsSyncTables(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.cue_card_decks (
      event_id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT 'Cue Cards',
      slides JSONB NOT NULL DEFAULT '[]'::jsonb,
      cue_ranges JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT
    )
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.cue_card_comments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id TEXT NOT NULL,
      slide_id TEXT NOT NULL,
      comment_text TEXT NOT NULL DEFAULT '',
      comment_type VARCHAR(50) NOT NULL DEFAULT 'GENERAL',
      author TEXT NOT NULL DEFAULT 'Unknown',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_cue_card_comments_event
      ON public.cue_card_comments (event_id)
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_cue_card_comments_slide
      ON public.cue_card_comments (event_id, slide_id)
  `);
}

async function runCateringNotesSyncTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.catering_notes (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT,
      category TEXT NOT NULL DEFAULT 'general'
        CHECK (category IN ('general', 'break', 'plating', 'meal', 'other')),
      content TEXT NOT NULL,
      schedule_item_id BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_catering_notes_event_created
      ON public.catering_notes (event_id, created_at DESC)
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_catering_notes_item
      ON public.catering_notes (event_id, schedule_item_id)
      WHERE schedule_item_id IS NOT NULL
  `);
}

async function runCateringRoleColumnSync(db) {
  await db.query(`
    ALTER TABLE public.api_user_access
      ADD COLUMN IF NOT EXISTS is_catering BOOLEAN NOT NULL DEFAULT FALSE
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_api_user_access_catering
      ON public.api_user_access (is_catering)
      WHERE is_catering = TRUE
  `);
}

async function runBtsCrewRoleColumnSync(db) {
  await db.query(`
    ALTER TABLE public.api_user_access
      ADD COLUMN IF NOT EXISTS is_bts_crew BOOLEAN NOT NULL DEFAULT FALSE
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_api_user_access_bts_crew
      ON public.api_user_access (is_bts_crew)
      WHERE is_bts_crew = TRUE
  `);
}

async function runCommsRoleColumnSync(db) {
  await db.query(`
    ALTER TABLE public.api_user_access
      ADD COLUMN IF NOT EXISTS is_comms BOOLEAN NOT NULL DEFAULT FALSE
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_api_user_access_comms
      ON public.api_user_access (is_comms)
      WHERE is_comms = TRUE
  `);
}

async function runCreativeRoleColumnSync(db) {
  await db.query(`
    ALTER TABLE public.api_user_access
      ADD COLUMN IF NOT EXISTS is_creative BOOLEAN NOT NULL DEFAULT FALSE
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_api_user_access_creative
      ON public.api_user_access (is_creative)
      WHERE is_creative = TRUE
  `);
}

async function runProducerRoleColumnSync(db) {
  await db.query(`
    ALTER TABLE public.api_user_access
      ADD COLUMN IF NOT EXISTS is_producer BOOLEAN NOT NULL DEFAULT FALSE
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_api_user_access_producer
      ON public.api_user_access (is_producer)
      WHERE is_producer = TRUE
  `);
}

async function runContentReviewAssigneesSyncTable(db) {
  await ensureAssigneesTable(db);
  await ensureNotifyPendingTable(db);
}

async function runPreflightChecklistSyncTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.preflight_checklist_items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id TEXT NOT NULL,
      section TEXT NOT NULL,
      label TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_custom BOOLEAN NOT NULL DEFAULT FALSE,
      is_checked BOOLEAN NOT NULL DEFAULT FALSE,
      checked_by_user_id TEXT,
      checked_by_name TEXT,
      checked_at TIMESTAMPTZ,
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    ALTER TABLE public.preflight_checklist_items
      ADD COLUMN IF NOT EXISTS day INTEGER NOT NULL DEFAULT 1
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_preflight_checklist_event_section
      ON public.preflight_checklist_items (event_id, section, sort_order)
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_preflight_checklist_event_checked
      ON public.preflight_checklist_items (event_id, is_checked)
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_preflight_checklist_event_day
      ON public.preflight_checklist_items (event_id, day, sort_order)
  `);
}

async function runPreflightTemplateSyncTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.preflight_checklist_template (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      section TEXT NOT NULL,
      label TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_preflight_template_section_order
      ON public.preflight_checklist_template (section, sort_order)
  `);
}

/** Default Pre-Flight template (keep in sync with src/lib/preflightChecklist.ts). */
const PREFLIGHT_DEFAULT_TEMPLATE = [
  { section: 'Lighting', label: 'House lights preset confirmed' },
  { section: 'Lighting', label: 'Stage wash / specials verified' },
  { section: 'Lighting', label: 'Cue look matches show caller brief' },
  { section: 'Lighting', label: 'Backup / emergency lighting path known' },
  { section: 'Lighting', label: 'Followspot / movers (if used) checked' },
  { section: 'Audio', label: 'Room PA on and level-checked' },
  { section: 'Audio', label: 'Mics labeled (handheld / lav / podium)' },
  { section: 'Audio', label: 'RF scan / batteries confirmed' },
  { section: 'Audio', label: 'Speaker walk-on / walk-off music path tested' },
  { section: 'Audio', label: 'Comms / IFB (if used) verified' },
  { section: 'Broadcast', label: 'Program audio feed clean' },
  { section: 'Broadcast', label: 'Record / stream path armed' },
  { section: 'Broadcast', label: 'Levels / meters checked (no clip, not too quiet)' },
  { section: 'Broadcast', label: 'Camera / ISO / framing (if applicable) confirmed' },
  { section: 'Broadcast', label: 'Lower thirds / CG source linked and updating' },
  { section: 'Media Playback', label: 'Playback machine / playlist armed' },
  { section: 'Media Playback', label: 'Videos / decks on correct machine and output' },
  { section: 'Media Playback', label: 'Resolume / Mitti / Companion path tested (if used)' },
  { section: 'Media Playback', label: 'Confidence monitor shows correct content' },
  { section: 'Media Playback', label: 'Backup media / spare drive available' },
];

async function ensurePreflightTemplateSeeded(db) {
  const count = await db.query(`SELECT COUNT(*)::int AS n FROM preflight_checklist_template`);
  if ((count.rows[0]?.n || 0) > 0) return;
  for (let i = 0; i < PREFLIGHT_DEFAULT_TEMPLATE.length; i++) {
    const row = PREFLIGHT_DEFAULT_TEMPLATE[i];
    await db.query(
      `INSERT INTO preflight_checklist_template (section, label, sort_order, is_enabled)
       VALUES ($1, $2, $3, TRUE)`,
      [row.section, row.label, i]
    );
  }
}

async function loadEnabledPreflightTemplate(db) {
  await ensurePreflightTemplateSeeded(db);
  const result = await db.query(
    `SELECT section, label, sort_order
     FROM preflight_checklist_template
     WHERE is_enabled = TRUE
     ORDER BY sort_order ASC, created_at ASC`
  );
  return result.rows;
}

function requirePreflightAccess(req, res) {
  if (userCanAccessPreflightChecklist(req.auth)) return true;
  res.status(403).json({
    error: 'Forbidden',
    message: 'Pre-Flight checklist is limited to BTS Crew and administrators.',
  });
  return false;
}

function normalizePreflightDay(value) {
  const n = parseInt(String(value ?? '1'), 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

async function ensurePreflightItemsForEvent(db, eventId, day = 1) {
  const dayNum = normalizePreflightDay(day);
  const existing = await db.query(
    `SELECT id FROM preflight_checklist_items WHERE event_id = $1 AND day = $2 LIMIT 1`,
    [eventId, dayNum]
  );
  if (existing.rows.length > 0) return;
  const template = await loadEnabledPreflightTemplate(db);
  const rows = template.length > 0 ? template : PREFLIGHT_DEFAULT_TEMPLATE;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    await db.query(
      `INSERT INTO preflight_checklist_items
         (event_id, day, section, label, sort_order, is_custom, is_checked)
       VALUES ($1, $2, $3, $4, $5, FALSE, FALSE)`,
      [eventId, dayNum, row.section, row.label, row.sort_order != null ? row.sort_order : i]
    );
  }
}

// Full sync: create table if missing with all columns, or add any missing columns. Safe to run anytime.
async function runBackupConfigSyncTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.admin_backup_config (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      gdrive_enabled BOOLEAN NOT NULL DEFAULT false,
      gdrive_folder_id TEXT,
      gdrive_last_run_at TIMESTAMPTZ,
      gdrive_last_status TEXT,
      gdrive_service_account_json TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    INSERT INTO public.admin_backup_config (id, gdrive_enabled, gdrive_folder_id, updated_at)
    VALUES (1, false, NULL, NOW())
    ON CONFLICT (id) DO NOTHING
  `);
  await db.query(`
    ALTER TABLE public.admin_backup_config ADD COLUMN IF NOT EXISTS gdrive_service_account_json TEXT
  `);
}

// Admin backup config: sync table (create if not exists, add missing columns). Use when Neon branch schema is wrong.
app.post('/api/admin/backup-config/sync-table', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await runBackupConfigSyncTable(pool);
    console.log('[admin backup-config] sync-table: schema synced');
    res.json({ ok: true, message: 'Table created or updated with correct schema' });
  } catch (err) {
    console.error('[admin backup-config sync-table] error:', err);
    res.status(500).json({ error: err.message || String(err) });
  }
});

// Admin backup config: GET (protected by admin key)
// If table does not exist (migration not run), returns default config + needsMigration so Admin page still loads
app.get('/api/admin/backup-config', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const r = await pool.query(
      'SELECT gdrive_enabled, gdrive_folder_id, gdrive_last_run_at, gdrive_last_status, updated_at FROM public.admin_backup_config WHERE id = 1'
    );
    if (r.rows.length === 0) {
      return res.json({
        enabled: false,
        folderId: '',
        lastRunAt: null,
        lastStatus: null,
        updatedAt: null,
        needsMigration: false,
        hasServiceAccount: false
      });
    }
    const row = r.rows[0];
    let hasServiceAccount = false;
    try {
      const r2 = await pool.query(
        `SELECT (gdrive_service_account_json IS NOT NULL AND TRIM(COALESCE(gdrive_service_account_json,'')) != '') AS has FROM public.admin_backup_config WHERE id = 1`
      );
      if (r2.rows[0]) hasServiceAccount = !!r2.rows[0].has;
    } catch (_) { /* column may not exist before migration 023 */ }
    res.json({
      enabled: !!row.gdrive_enabled,
      folderId: row.gdrive_folder_id || '',
      lastRunAt: row.gdrive_last_run_at,
      lastStatus: row.gdrive_last_status || null,
      updatedAt: row.updated_at,
      needsMigration: false,
      hasServiceAccount
    });
  } catch (err) {
    const msg = err.message || '';
    const isMissingTable = err.code === '42P01' || (msg.includes('admin_backup_config') && (msg.includes('does not exist') || msg.includes('doesn\'t exist')));
    if (isMissingTable) {
      console.warn('[admin backup-config GET] Table missing. Code:', err.code, 'Message:', msg);
      return res.json({
        enabled: false,
        folderId: '',
        lastRunAt: null,
        lastStatus: null,
        updatedAt: null,
        needsMigration: true,
        hasServiceAccount: false
      });
    }
    console.error('[admin backup-config GET] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin backup config: PUT (protected by admin key). Partial update: only provided fields are updated.
// serviceAccountJson: set from Admin (never returned by GET). Send null or '' to clear.
app.put('/api/admin/backup-config', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  const { enabled, folderId, serviceAccountJson } = req.body || {};
  try {
    const existing = await pool.query(
      'SELECT gdrive_enabled, gdrive_folder_id FROM public.admin_backup_config WHERE id = 1'
    );
    const row = existing.rows[0];
    const newEnabled = enabled !== undefined ? !!enabled : (row && row.gdrive_enabled);
    const newFolderId = folderId !== undefined
      ? (folderId != null && String(folderId).trim() ? String(folderId).trim() : null)
      : (row && row.gdrive_folder_id);

    await pool.query(
      `INSERT INTO public.admin_backup_config (id, gdrive_enabled, gdrive_folder_id, updated_at)
       VALUES (1, $1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET
         gdrive_enabled = $1,
         gdrive_folder_id = $2,
         updated_at = NOW()`,
      [newEnabled, newFolderId]
    );
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'serviceAccountJson')) {
      const jsonVal = serviceAccountJson == null || String(serviceAccountJson).trim() === ''
        ? null
        : String(serviceAccountJson).trim();
      try {
        await pool.query(
          'UPDATE public.admin_backup_config SET gdrive_service_account_json = $1, updated_at = NOW() WHERE id = 1',
          [jsonVal]
        );
      } catch (e) {
        if (e.code === '42703') { /* column does not exist */ }
        else throw e;
      }
    }
    const r = await pool.query(
      'SELECT gdrive_enabled, gdrive_folder_id, updated_at FROM public.admin_backup_config WHERE id = 1'
    );
    const out = r.rows[0] || {};
    res.json({
      enabled: !!out.gdrive_enabled,
      folderId: out.gdrive_folder_id || '',
      updatedAt: out.updated_at
    });
  } catch (err) {
    const msg = err.message || '';
    const isMissingTable = err.code === '42P01' || (msg.includes('admin_backup_config') && (msg.includes('does not exist') || msg.includes('doesn\'t exist')));
    if (isMissingTable) {
      return res.status(400).json({
        error: 'Table admin_backup_config does not exist. Run migration 022 on the same Neon database your API uses (Railway NEON_DATABASE_URL).'
      });
    }
    console.error('[admin backup-config PUT] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// --- Weekly backup to Google Drive (upcoming events, weekly subfolders) ---
function getISOWeekString(date) {
  const d = new Date(date);
  const day = d.getDay();
  const mon = new Date(d);
  mon.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
  const y = mon.getFullYear();
  const jan1 = new Date(y, 0, 1);
  const w = 1 + Math.floor((mon - jan1) / (7 * 24 * 3600 * 1000));
  return `${y}-W${String(w).padStart(2, '0')}`;
}

function escapeCsvCell(val) {
  if (val == null) return '';
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function buildRunOfShowCSV(row) {
  let scheduleItems = row.schedule_items;
  if (typeof scheduleItems === 'string') scheduleItems = JSON.parse(scheduleItems || '[]');
  if (!Array.isArray(scheduleItems)) scheduleItems = [];
  const customColumns = row.custom_columns || [];
  const customColumnHeaders = (Array.isArray(customColumns) ? customColumns : []).map((c) => c.name || c.id || '');
  const csvHeaders = [
    'ROW', 'CUE', 'Program Type', 'Shot Type', 'Segment Name', 'Duration',
    'Start Time', 'End Time', 'Notes', 'Assets', 'Speakers', 'Has PPT', 'Has QA', 'Has Poll',
    'Timer ID', 'Is Public', 'Is Indented', 'Day'
  ].concat(customColumnHeaders);
  const cleanNotes = (html) => {
    if (!html) return '';
    return String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  };
  const rows = scheduleItems.map((item, index) => {
    const durH = item.durationHours ?? 0;
    const durM = item.durationMinutes ?? 0;
    const durS = item.durationSeconds ?? 0;
    const duration = `${durH}:${String(durM).padStart(2, '0')}:${String(durS).padStart(2, '0')}`;
    const programType = item.programType === 'Break F&B/B2B' ? 'Break' : (item.programType || '');
    const base = [
      index + 1,
      item.customFields?.cue || `CUE ${index + 1}`,
      programType,
      item.shotType || '',
      item.segmentName || '',
      duration,
      '', // Start Time - leave empty for backup
      '', // End Time
      cleanNotes(item.notes),
      item.assets || '',
      item.speakersText || '',
      item.hasPPT ? 'Yes' : 'No',
      item.hasQA ? 'Yes' : 'No',
      item.hasPoll ? 'Yes' : 'No',
      item.timerId || '',
      item.isPublic ? 'Yes' : 'No',
      item.isIndented ? 'Yes' : 'No',
      item.day ?? 1
    ];
    const customVals = customColumnHeaders.map(() => '');
    if (item.customFields && Array.isArray(customColumns)) {
      customColumns.forEach((col, i) => {
        const id = col.id ?? col.name;
        if (id != null) {
          const v = item.customFields[id] ?? item.customFields[String(id)];
          customVals[i] = v != null ? String(v) : '';
        }
      });
    }
    return base.concat(customVals).map(escapeCsvCell).join(',');
  });
  const headerLine = csvHeaders.map(escapeCsvCell).join(',');
  return '\uFEFF' + [headerLine, ...rows].join('\n');
}

async function runWeeklyBackupToDrive() {
  const configResult = await pool.query(
    'SELECT gdrive_enabled, gdrive_folder_id FROM public.admin_backup_config WHERE id = 1'
  );
  const config = configResult.rows[0];
  if (!config || !config.gdrive_folder_id || !String(config.gdrive_folder_id).trim()) {
    return { ok: false, error: 'Folder ID not set. Set and save the folder ID in Admin.' };
  }
  const folderId = String(config.gdrive_folder_id).trim();
  if (!folderId || folderId === '.' || folderId.length < 10) {
    return { ok: false, error: 'Invalid folder ID. Use the ID from the folder URL (e.g. drive.google.com/drive/folders/XXXXXXXX).' };
  }
  let serviceAccountJson = null;
  try {
    const r2 = await pool.query('SELECT gdrive_service_account_json FROM public.admin_backup_config WHERE id = 1');
    if (r2.rows[0] && r2.rows[0].gdrive_service_account_json) {
      const s = String(r2.rows[0].gdrive_service_account_json).trim();
      if (s) serviceAccountJson = s;
    }
  } catch (_) { /* column may not exist before migration 023 */ }
  if (!serviceAccountJson) serviceAccountJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!serviceAccountJson) {
    await pool.query(
      `UPDATE public.admin_backup_config SET gdrive_last_run_at = NOW(), gdrive_last_status = $1 WHERE id = 1`,
      ['Error: Set service account JSON in Admin (paste below) or set GOOGLE_SERVICE_ACCOUNT_JSON in API env']
    );
    return { ok: false, error: 'Set service account JSON in Admin or set GOOGLE_SERVICE_ACCOUNT_JSON in API env' };
  }
  let credentials;
  try {
    credentials = typeof serviceAccountJson === 'string' ? JSON.parse(serviceAccountJson) : serviceAccountJson;
  } catch (e) {
    await pool.query(
      `UPDATE public.admin_backup_config SET gdrive_last_run_at = NOW(), gdrive_last_status = $1 WHERE id = 1`,
      ['Error: Invalid service account JSON']
    );
    return { ok: false, error: 'Invalid service account JSON' };
  }
  const { google } = require('googleapis');
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/drive']
  });
  const client = await auth.getClient();
  const token = (await client.getAccessToken()).token;
  if (!token) {
    await pool.query(
      `UPDATE public.admin_backup_config SET gdrive_last_run_at = NOW(), gdrive_last_status = $1 WHERE id = 1`,
      ['Error: Could not get Drive access token']
    );
    return { ok: false, error: 'Could not get Drive access token' };
  }
  const weekName = getISOWeekString(new Date());
  let weekFolderId;
  try {
    const q = encodeURIComponent(`'${folderId}' in parents and name = '${weekName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
    const listRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&supportsAllDrives=true`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!listRes.ok) {
      const errBody = await listRes.text();
      throw new Error(`Drive list: ${listRes.status} ${errBody}`);
    }
    const listData = await listRes.json();
    if (listData.files && listData.files.length > 0) {
      weekFolderId = listData.files[0].id;
    } else {
      const createRes = await fetch('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: weekName, mimeType: 'application/vnd.google-apps.folder', parents: [folderId] })
      });
      if (!createRes.ok) {
        const errBody = await createRes.text();
        throw new Error(`Drive create folder: ${createRes.status} ${errBody}`);
      }
      const createData = await createRes.json();
      weekFolderId = createData.id;
    }
  } catch (e) {
    const msg = e.message || String(e);
    await pool.query(
      `UPDATE public.admin_backup_config SET gdrive_last_run_at = NOW(), gdrive_last_status = $1 WHERE id = 1`,
      [`Drive error: ${msg}`]
    );
    return { ok: false, error: msg };
  }
  const upcomingResult = await pool.query(
    `SELECT event_id, event_name, event_date, schedule_items, custom_columns
     FROM run_of_show_data
     WHERE ${UPCOMING_ROS_EVENT_DATE_SQL}
     ORDER BY event_date::date ASC`
  );
  const rows = upcomingResult.rows || [];
  const seen = new Map();
  for (const row of rows) {
    const eventDate = row.event_date
      ? (typeof row.event_date === 'string' ? row.event_date : row.event_date.toISOString().slice(0, 10))
      : '';
    const name = String(row.event_name || '').trim();
    const key = `${name}|${eventDate}`;
    if (!key || key === '|') continue;
    if (!seen.has(key)) seen.set(key, row);
  }
  const events = Array.from(seen.values()).sort((a, b) => {
    const dA = a.event_date ? (typeof a.event_date === 'string' ? a.event_date : a.event_date.toISOString().slice(0, 10)) : '';
    const dB = b.event_date ? (typeof b.event_date === 'string' ? b.event_date : b.event_date.toISOString().slice(0, 10)) : '';
    return dA.localeCompare(dB);
  });

  let uploaded = 0;
  const uploadErrors = [];
  for (const row of events) {
    try {
      const csv = buildRunOfShowCSV(row);
      const eventDate = row.event_date ? (typeof row.event_date === 'string' ? row.event_date : row.event_date.toISOString().slice(0, 10)) : new Date().toISOString().slice(0, 10);
      const safeName = (row.event_name || `Event_${row.event_id}`).replace(/[<>:"/\\|?*]/g, '_').slice(0, 100);
      const fileName = `${safeName}_${eventDate}.csv`;
      const boundary = '----ROSBackup_' + Date.now() + '_' + Math.random().toString(36).slice(2);
      const metaPart = JSON.stringify({ name: fileName, parents: [weekFolderId] });
      const body = [
        `--${boundary}\r\n`,
        'Content-Type: application/json; charset=UTF-8\r\n\r\n',
        metaPart,
        `\r\n--${boundary}\r\n`,
        'Content-Type: text/csv; charset=UTF-8\r\n\r\n',
        csv,
        `\r\n--${boundary}--\r\n`
      ].join('');
      const uploadRes = await fetch(`https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id&supportsAllDrives=true`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body
      });
      if (!uploadRes.ok) {
        const errBody = await uploadRes.text();
        throw new Error(`${uploadRes.status}: ${errBody.slice(0, 200)}`);
      }
      uploaded++;
    } catch (e) {
      const msg = e.message || String(e);
      console.error('[backup] upload failed for event', row.event_id, msg);
      uploadErrors.push((row.event_name || row.event_id) + ': ' + msg);
    }
  }
  const status = events.length === 0
    ? 'No upcoming events'
    : uploadErrors.length === events.length && events.length > 0
      ? `Found ${events.length} event(s) but upload failed: ${uploadErrors[0]}`
      : `Uploaded ${uploaded}/${events.length} to ${weekName}`;
  await pool.query(
    `UPDATE public.admin_backup_config SET gdrive_last_run_at = NOW(), gdrive_last_status = $1 WHERE id = 1`,
    [status]
  );
  return { ok: true, weekFolder: weekName, uploaded, total: events.length };
}

// Export upcoming events as JSON (for Google Apps Script or other schedulers to fetch and save to Drive)
// GET /api/backup/upcoming-export → { events: [ { eventId, eventName, eventDate, csv }, ... ] }
// Auth: Integration token with backup:export (or admin) scope, or ADMIN_KEY / Neon is_admin.
app.get('/api/backup/upcoming-export', async (req, res) => {
  const scopes = req.auth?.scopes || [];
  const integrationOk =
    req.auth?.type === 'integration' &&
    (scopes.includes('backup:export') || scopes.includes('admin'));
  if (!integrationOk && !requireAdminAccess(req, res)) return;
  try {
    const result = await pool.query(
      `SELECT event_id, event_name, event_date, schedule_items, custom_columns
       FROM run_of_show_data
       WHERE ${UPCOMING_ROS_EVENT_DATE_SQL}
       ORDER BY event_date::date ASC`
    );
    const rows = result.rows || [];
    const seen = new Map();
    for (const row of rows) {
      const eventDate = row.event_date
        ? (typeof row.event_date === 'string' ? row.event_date : row.event_date.toISOString().slice(0, 10))
        : '';
      const name = String(row.event_name || '').trim();
      const key = `${name}|${eventDate}`;
      if (!key || key === '|') continue;
      if (!seen.has(key)) seen.set(key, row);
    }
    const uniqueRows = Array.from(seen.values()).sort((a, b) => {
      const dA = a.event_date ? (typeof a.event_date === 'string' ? a.event_date : a.event_date.toISOString().slice(0, 10)) : '';
      const dB = b.event_date ? (typeof b.event_date === 'string' ? b.event_date : b.event_date.toISOString().slice(0, 10)) : '';
      return dA.localeCompare(dB);
    });
    const events = uniqueRows.map((row) => {
      const csv = buildRunOfShowCSV(row);
      const eventDate = row.event_date
        ? (typeof row.event_date === 'string' ? row.event_date : row.event_date.toISOString().slice(0, 10))
        : new Date().toISOString().slice(0, 10);
      return {
        eventId: row.event_id,
        eventName: row.event_name || `Event_${row.event_id}`,
        eventDate,
        csv
      };
    });
    res.json({ events });
  } catch (err) {
    console.error('[backup/upcoming-export] error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/backup-config/run-now', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const result = await runWeeklyBackupToDrive();
    if (!result.ok) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (err) {
    const msg = err && (err.message || String(err));
    const stack = err && err.stack;
    console.error('[admin backup-config run-now] error:', msg, stack || '');
    res.status(500).json({
      error: msg,
      ok: false,
      ...(stack && { errorDetail: stack })
    });
  }
});

// Soft-deleted calendar events (restorable) + orphan ROS data from older hard deletes
app.get('/api/admin/event-lifecycle', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await ensureCalendarSoftDeleteSchema(pool);
    const [deletedEvents, orphans] = await Promise.all([
      listSoftDeletedWithCounts(pool),
      findOrphanEventData(pool),
    ]);
    res.json({ deletedEvents, orphans });
  } catch (err) {
    console.error('[admin event-lifecycle] error:', err);
    res.status(500).json({ error: err.message || 'Failed to load event lifecycle data' });
  }
});

app.post('/api/admin/event-lifecycle/:id/restore', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await ensureCalendarSoftDeleteSchema(pool);
    const row = await restoreCalendarEvent(pool, req.params.id);
    if (!row) {
      return res.status(404).json({ error: 'Deleted calendar event not found' });
    }
    res.json({ ok: true, event: normalizeCalendarEvent(row) });
  } catch (err) {
    console.error('[admin event-lifecycle restore] error:', err);
    res.status(500).json({ error: err.message || 'Failed to restore event' });
  }
});

app.post('/api/admin/event-lifecycle/:id/purge', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await ensureCalendarSoftDeleteSchema(pool);
    const id = String(req.params.id);
    const confirm = String(req.body?.confirm || '');
    if (confirm !== `PURGE ${id}`) {
      return res.status(400).json({
        error: `Type confirm exactly as: PURGE ${id}`,
      });
    }

    // Prefer soft-deleted calendar row metadata for linked legacy eventId
    const cal = await pool.query(
      `SELECT id, schedule_data FROM calendar_events WHERE id = $1`,
      [id]
    );
    const linkedIds = [];
    if (cal.rows[0]) {
      const sd = cal.rows[0].schedule_data;
      let parsed = sd;
      if (typeof sd === 'string') {
        try {
          parsed = JSON.parse(sd);
        } catch {
          parsed = {};
        }
      }
      if (parsed && parsed.eventId) linkedIds.push(String(parsed.eventId));
    }
    if (req.body?.linkedEventId) linkedIds.push(String(req.body.linkedEventId));

    const result = await purgeEventData(pool, {
      eventId: id,
      linkedIds,
      deleteCalendarRow: true,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('[admin event-lifecycle purge] error:', err);
    res.status(500).json({ error: err.message || 'Failed to purge event data' });
  }
});

app.post('/api/admin/event-lifecycle/orphans/:eventId/purge', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const eventId = String(req.params.eventId);
    const confirm = String(req.body?.confirm || '');
    if (confirm !== `PURGE ${eventId}`) {
      return res.status(400).json({
        error: `Type confirm exactly as: PURGE ${eventId}`,
      });
    }
    const result = await purgeEventData(pool, {
      eventId,
      linkedIds: Array.isArray(req.body?.linkedIds) ? req.body.linkedIds : [],
      deleteCalendarRow: false,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('[admin event-lifecycle orphan purge] error:', err);
    res.status(500).json({ error: err.message || 'Failed to purge orphan data' });
  }
});

app.post('/api/admin/event-lifecycle/bulk-purge', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await ensureCalendarSoftDeleteSchema(pool);
    const type = String(req.body?.type || '');
    const confirm = String(req.body?.confirm || '');
    const ids = Array.isArray(req.body?.ids)
      ? [...new Set(req.body.ids.map((id) => String(id || '').trim()).filter(Boolean))]
      : [];

    if (type !== 'orphans' && type !== 'deleted') {
      return res.status(400).json({ error: 'type must be "orphans" or "deleted"' });
    }
    if (!ids.length) {
      return res.status(400).json({ error: 'No event ids provided' });
    }
    if (ids.length > 200) {
      return res.status(400).json({ error: 'Bulk purge limited to 200 items at a time' });
    }
    if (confirm !== 'PURGE SELECTED') {
      return res.status(400).json({ error: 'Type confirm exactly as: PURGE SELECTED' });
    }

    const linkedById =
      req.body?.linkedById && typeof req.body.linkedById === 'object' ? req.body.linkedById : {};
    const results = [];
    for (const id of ids) {
      const linkedIds = [];
      const extra = linkedById[id];
      if (typeof extra === 'string' && extra.trim()) linkedIds.push(extra.trim());
      else if (Array.isArray(extra)) {
        for (const v of extra) {
          if (v != null && String(v).trim()) linkedIds.push(String(v).trim());
        }
      }

      if (type === 'deleted') {
        const cal = await pool.query(
          `SELECT id, schedule_data FROM calendar_events WHERE id = $1`,
          [id]
        );
        if (cal.rows[0]) {
          const sd = cal.rows[0].schedule_data;
          let parsed = sd;
          if (typeof sd === 'string') {
            try {
              parsed = JSON.parse(sd);
            } catch {
              parsed = {};
            }
          }
          if (parsed && parsed.eventId) linkedIds.push(String(parsed.eventId));
        }
      }

      const result = await purgeEventData(pool, {
        eventId: id,
        linkedIds,
        deleteCalendarRow: type === 'deleted',
      });
      results.push({ id, ok: true, ...result });
    }

    res.json({ ok: true, purged: results.length, results });
  } catch (err) {
    console.error('[admin event-lifecycle bulk-purge] error:', err);
    res.status(500).json({ error: err.message || 'Failed to bulk purge' });
  }
});

// Test endpoint to verify Upstash is working
app.get('/api/test-upstash', async (req, res) => {
  try {
    if (!UPSTASH_URL || !UPSTASH_TOKEN) {
      return res.json({
        configured: false,
        message: 'Upstash environment variables not set',
        hasURL: !!UPSTASH_URL,
        hasToken: !!UPSTASH_TOKEN
      });
    }
    
    // Try to write a test value
    const testKey = 'test-key';
    const testValue = 'test-value-' + Date.now();
    
    const writeSuccess = await setUpstashCache(testKey, testValue, 3600);
    
    if (!writeSuccess) {
      return res.json({
        configured: true,
        writeSuccess: false,
        message: 'Upstash write failed'
      });
    }
    
    // Try to read it back
    const readResponse = await fetch(getUpstashCacheUrl(testKey), {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${UPSTASH_TOKEN}` }
    });
    
    if (readResponse.ok) {
      const data = await readResponse.json();
      return res.json({
        configured: true,
        writeSuccess: true,
        readSuccess: true,
        testValue: data.result,
        message: 'Upstash is working correctly!'
      });
    }
    
    return res.json({
      configured: true,
      writeSuccess: true,
      readSuccess: false,
      readStatus: readResponse.status
    });
    
  } catch (error) {
    res.status(500).json({
      configured: true,
      error: error.message
    });
  }
});

// Parse agenda from PDF, Word, or Excel (server-side, no external APIs)
app.get('/api/parse-agenda', (req, res) => {
  res.json({ ok: true, message: 'POST a PDF, .docx, or Excel (.xlsx/.xls) file as "file" to parse agenda.' });
});

app.post('/api/parse-agenda', agendaUpload.single('file'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'No file uploaded. Send a PDF, Word (.docx), or Excel (.xlsx/.xls) file as "file".' });
    }
    const buf = req.file.buffer;
    const name = (req.file.originalname || '').toLowerCase();
    const mime = req.file.mimetype || '';
    const isPdf = name.endsWith('.pdf') || mime === 'application/pdf';
    const isDocx = name.endsWith('.docx') || mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const isExcel = /\.(xlsx|xls)$/i.test(name) ||
      mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      mime === 'application/vnd.ms-excel';

    let rawText = '';
    if (isPdf) {
      const data = await pdf(buf);
      rawText = data.text || '';
    } else if (isDocx) {
      const result = await mammoth.extractRawText({ buffer: buf });
      rawText = result.value || '';
    } else if (isExcel) {
      const wb = XLSX.read(buf, { type: 'buffer', cellDates: true });
      const lines = [];
      for (const sheetName of wb.SheetNames) {
        const sheet = wb.Sheets[sheetName];
        if (!sheet) continue;
        if (wb.SheetNames.length > 1) {
          lines.push(`[Sheet: ${sheetName}]`);
          lines.push('');
        }
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
        for (const row of rows) {
          const cells = (Array.isArray(row) ? row : []).map((c) => String(c ?? '').trim());
          if (cells.every((c) => !c)) {
            lines.push('');
            continue;
          }
          lines.push(cells.join('\t'));
        }
        lines.push('');
      }
      rawText = lines.join('\n');
    } else {
      return res.status(400).json({ error: 'Unsupported format. Use PDF, Word (.docx), or Excel (.xlsx/.xls).' });
    }

    const extractOnly = /^(1|true|yes)$/i.test(String(req.query.extractOnly ?? req.body?.extractOnly ?? '').trim());
    if (extractOnly) {
      const raw = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const rawLines = raw.split('\n');
      const suggestedStartLineIndex = findFirstTimeLineIndex(rawLines);
      return res.json({ rawText: raw, rawLines, suggestedStartLineIndex });
    }

    let startLineIndex = -1;
    const raw = String(req.query.startLineIndex ?? req.body?.startLineIndex ?? '').trim();
    if (raw !== '') {
      const n = parseInt(raw, 10);
      if (!isNaN(n) && n >= 0) startLineIndex = n;
    }

    const { items, rawText: parsedRaw, firstTimeLineIndex, rawLines } = parseAgenda(rawText, startLineIndex);
    res.json({ items, rawText: parsedRaw, firstTimeLineIndex, rawLines: rawLines || [] });
  } catch (err) {
    console.error('Parse agenda error:', err);
    res.status(500).json({ error: err.message || 'Failed to parse agenda document.' });
  }
});

// Parse agenda from raw text only (no file). Start line is enforced client-side by slicing before sending.
// Body: { rawText: string }. Always parses from line 0 of the provided text.
app.post('/api/parse-agenda-from-text', async (req, res) => {
  try {
    const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText : '';
    if (!rawText.trim()) {
      return res.status(400).json({ error: 'Missing or empty rawText. Send JSON body: { rawText: string }.' });
    }
    const { items, rawText: parsedRaw, firstTimeLineIndex, rawLines } = parseAgenda(rawText, 0);
    res.json({ items, rawText: parsedRaw, firstTimeLineIndex, rawLines: rawLines || [] });
  } catch (err) {
    console.error('Parse agenda from text error:', err);
    res.status(500).json({ error: err.message || 'Failed to parse agenda text.' });
  }
});

// Note: Authentication is now handled by Neon Auth
// Users are automatically synced to neon_auth.users_sync table
// No custom authentication endpoints needed

// Calendar Events endpoints – ensure schedule_data is always an object for consumers
/** Calendar DATE / ISO → YYYY-MM-DD (calendar day, no US timezone day-shift). */
function calendarDateOnly(value) {
  if (value == null || value === '') return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    const d = String(value.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const raw = String(value).trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : raw.slice(0, 10);
}

function normalizeCalendarEvent(row) {
  if (!row) return row;
  const sd = row.schedule_data;
  if (typeof sd === 'string') {
    try {
      row.schedule_data = JSON.parse(sd);
    } catch (e) {
      row.schedule_data = {};
    }
  } else if (sd == null || typeof sd !== 'object') {
    row.schedule_data = row.schedule_data || {};
  }
  const days = Number(row.schedule_data?.numberOfDays ?? row.schedule_data?.number_of_days ?? row.numberOfDays);
  row.numberOfDays = Math.max(1, Math.floor(Number.isFinite(days) ? days : 1));
  // Always expose a stable calendar-day string for Bridge / Event List filters.
  const dateOnly = calendarDateOnly(row.date);
  if (dateOnly) row.date = dateOnly;
  return row;
}

function isQuickModeScheduleData(scheduleData, name) {
  const sd = scheduleData && typeof scheduleData === 'object' ? scheduleData : {};
  if (sd.quickMode === true) return true;
  if (sd.source === 'quick-mode') return true;
  if (/^Quick Mode/i.test(String(name || ''))) return true;
  return false;
}

function parseHHMMToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return 9 * 60;
  const parts = hhmm.split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 9 * 60;
  return h * 60 + m;
}

function computeDayDurationMinutes(scheduleItems, day) {
  let minutes = 0;
  for (const item of scheduleItems || []) {
    if ((item.day || 1) !== day) continue;
    minutes += (item.durationHours || 0) * 60 + (item.durationMinutes || 0);
    minutes += Math.floor((item.durationSeconds || 0) / 60);
  }
  return minutes;
}

function summarizeContentReviews(reviews, scheduleItems) {
  const items = scheduleItems || [];
  let approvedCues = 0;
  let pendingCues = 0;
  let needsUpdateCues = 0;
  const reviewMap = reviews && typeof reviews === 'object' ? reviews : {};

  for (const item of items) {
    const key = String(item.id);
    const entry = reviewMap[key] || reviewMap[item.id] || null;
    const creative = entry?.creative?.status || 'pending';
    const ros = entry?.ros?.status || 'pending';
    if (creative === 'approved' && ros === 'approved') {
      approvedCues += 1;
    } else if (
      creative === 'needs_update' ||
      ros === 'needs_update' ||
      creative === 'edits_made'
    ) {
      needsUpdateCues += 1;
    } else {
      pendingCues += 1;
    }
  }

  const totalCues = items.length;
  const openCues = totalCues - approvedCues;
  return {
    totalCues,
    approvedCues,
    pendingCues,
    needsUpdateCues,
    openCues,
    hasReviewData: Object.keys(reviewMap).length > 0,
  };
}

function addDaysToDateString(dateStr, daysToAdd) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + daysToAdd);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function buildDashboardDayBlocks(eventDate, numberOfDays, settings, scheduleItems) {
  const sd = settings && typeof settings === 'object' ? settings : {};
  const masterStartTime = sd.masterStartTime || sd.dayStartTimes?.['1'] || '09:00';
  const dayStartTimes = sd.dayStartTimes && typeof sd.dayStartTimes === 'object' ? sd.dayStartTimes : {};
  const days = Math.max(1, parseInt(numberOfDays, 10) || 1);
  const blocks = [];

  for (let day = 1; day <= days; day++) {
    const durationMinutes = computeDayDurationMinutes(scheduleItems, day);
    const hasTimes = (scheduleItems || []).length > 0 && durationMinutes > 0;

    if (!hasTimes) {
      blocks.push({
        dayNumber: day,
        calendarDate: addDaysToDateString(eventDate, day - 1),
        dateOnly: true,
        startMinutes: 0,
        endMinutes: 0,
      });
      continue;
    }

    const startMinutes = parseHHMMToMinutes(dayStartTimes[day] || dayStartTimes[String(day)] || masterStartTime);
    blocks.push({
      dayNumber: day,
      calendarDate: addDaysToDateString(eventDate, day - 1),
      dateOnly: false,
      startMinutes,
      endMinutes: startMinutes + durationMinutes,
    });
  }

  return { blocks, masterStartTime, dayStartTimes, hasScheduleTimes: (scheduleItems || []).length > 0 };
}

app.get('/api/calendar-events', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM calendar_events
       WHERE deleted_at IS NULL
       ORDER BY date DESC`
    );
    const rows = await annotateCalendarEventsForList(
      pool,
      (result.rows || []).map(normalizeCalendarEvent),
      req.auth
    );

    // Prefer ROS settings.numberOfDays when calendar schedule_data is stale/missing —
    // otherwise PPT Bridge marks multi-day "today" shows as Past after day 1.
    try {
      const rosResult = await pool.query(
        `SELECT event_id, settings FROM run_of_show_data`
      );
      const daysByEventId = new Map();
      for (const ros of rosResult.rows || []) {
        const settings =
          typeof ros.settings === 'string'
            ? (() => {
                try {
                  return JSON.parse(ros.settings);
                } catch {
                  return {};
                }
              })()
            : ros.settings && typeof ros.settings === 'object'
              ? ros.settings
              : {};
        const n = Number(settings.numberOfDays ?? settings.number_of_days);
        if (Number.isFinite(n) && n >= 1) {
          daysByEventId.set(String(ros.event_id), Math.floor(n));
        }
      }
      for (const row of rows) {
        const candidates = [
          String(row.id),
          row.schedule_data?.eventId ? String(row.schedule_data.eventId) : '',
        ].filter(Boolean);
        let rosDays = null;
        for (const id of candidates) {
          if (daysByEventId.has(id)) {
            rosDays = daysByEventId.get(id);
            break;
          }
        }
        if (rosDays != null && rosDays > (row.numberOfDays || 1)) {
          row.numberOfDays = rosDays;
          if (!row.schedule_data || typeof row.schedule_data !== 'object') {
            row.schedule_data = {};
          }
          row.schedule_data.numberOfDays = rosDays;
        }
      }
    } catch (rosErr) {
      console.warn('⚠️ Could not attach ROS numberOfDays to calendar list:', rosErr.message || rosErr);
    }

    try {
      await ensureExtendedEventDataSchema(pool);
      const extMap = await loadExtendEventControlsMap(
        pool,
        rows.map((r) => r.id)
      );
      for (const row of rows) {
        const ext = extMap.get(String(row.id));
        if (!ext) continue;
        row.extendEventControlsEnabled = ext.enabled;
        row.extendEventControlModules = ext.modules;
        if (!row.schedule_data || typeof row.schedule_data !== 'object') {
          row.schedule_data = {};
        }
        row.schedule_data.extendEventControls = {
          enabled: ext.enabled,
          modules: ext.modules,
        };
      }
    } catch (extErr) {
      console.warn('⚠️ Could not attach extended_event_data to calendar list:', extErr.message || extErr);
    }

    res.json(rows);
  } catch (error) {
    console.error('Error fetching calendar events:', error);
    res.status(500).json({ error: 'Failed to fetch calendar events' });
  }
});

registerEventAccessRequestRoutes(app, pool);

app.get('/api/dashboard/summary', async (req, res) => {
  try {
    if (!userCanAccessDashboard(req.auth)) {
      return res.status(403).json({ error: 'Production dashboard is not enabled for your account.' });
    }
    const [calendarResult, rosResult, reviewResult] = await Promise.all([
      pool.query(`SELECT * FROM calendar_events WHERE deleted_at IS NULL ORDER BY date ASC`),
      pool.query('SELECT event_id, settings, schedule_items, updated_at FROM run_of_show_data'),
      pool.query('SELECT event_id, reviews FROM content_review_data').catch((err) => {
        if (err.code === '42P01') return { rows: [] };
        throw err;
      }),
    ]);

    const rosByEventId = new Map();
    for (const row of rosResult.rows || []) {
      rosByEventId.set(String(row.event_id), row);
    }

    const reviewByEventId = new Map();
    for (const row of reviewResult.rows || []) {
      reviewByEventId.set(String(row.event_id), row.reviews || {});
    }

    function resolveLinkedId(map, calendarRow) {
      const sd = calendarRow.schedule_data || {};
      const candidates = [String(calendarRow.id), sd.eventId].filter(Boolean);
      for (const id of candidates) {
        if (map.has(id)) return id;
      }
      return null;
    }

    function resolveLinkedRow(map, calendarRow) {
      const id = resolveLinkedId(map, calendarRow);
      return id ? { id, row: map.get(id) } : { id: null, row: null };
    }

    const events = filterCalendarEventsForAuth(
      (calendarResult.rows || []).map((row) => {
      const normalized = normalizeCalendarEvent(row);
      const sd = normalized.schedule_data || {};
      const eventDate =
        typeof normalized.date === 'string'
          ? normalized.date.slice(0, 10)
          : normalized.date instanceof Date
            ? normalized.date.toISOString().slice(0, 10)
            : String(normalized.date || '').slice(0, 10);

      const rosLink = resolveLinkedRow(rosByEventId, normalized);
      const rosRow = rosLink.row;
      const scheduleItems = rosRow?.schedule_items || [];
      const settings = rosRow?.settings || {};
      const numberOfDays = sd.numberOfDays || 1;
      const dayInfo = buildDashboardDayBlocks(eventDate, numberOfDays, settings, scheduleItems);
      const rosEventId = rosLink.id;
      const reviewEventId = resolveLinkedId(reviewByEventId, normalized);
      const reviews = reviewEventId ? reviewByEventId.get(reviewEventId) : {};

      return {
        id: String(normalized.id),
        name: normalized.name || 'Untitled event',
        date: eventDate,
        location: sd.location || 'Great Hall',
        numberOfDays,
        timezone: sd.timezone || 'America/New_York',
        eventType: sd.eventType || 'Staged Production',
        recordStreaming: sd.recordStreaming || 'None',
        isQuickMode: isQuickModeScheduleData(sd, normalized.name),
        rosEventId,
        masterStartTime: dayInfo.masterStartTime,
        dayStartTimes: dayInfo.dayStartTimes,
        scheduleItemCount: scheduleItems.length,
        dayBlocks: dayInfo.blocks,
        hasScheduleTimes: dayInfo.hasScheduleTimes,
        contentReview: summarizeContentReviews(reviews, scheduleItems),
        rosUpdatedAt: rosRow?.updated_at || null,
      };
    }),
      req.auth
    );

    res.json({ events, generatedAt: new Date().toISOString() });
  } catch (error) {
    console.error('Error fetching dashboard summary:', error);
    res.status(500).json({ error: 'Failed to fetch dashboard summary' });
  }
});

/** Public TV guide — Streaming / Stream+Rec calendar events only (no auth). */
function isPublicStreamGuideMode(recordStreaming) {
  const v = String(recordStreaming || '').trim();
  return v === 'Streaming' || v === 'Stream+Rec';
}

app.get('/api/stream-guide/summary', async (req, res) => {
  try {
    const [calendarResult, rosResult] = await Promise.all([
      pool.query(`SELECT * FROM calendar_events WHERE deleted_at IS NULL ORDER BY date ASC`),
      pool.query('SELECT event_id, settings, schedule_items, updated_at FROM run_of_show_data'),
    ]);

    const rosByEventId = new Map();
    for (const row of rosResult.rows || []) {
      rosByEventId.set(String(row.event_id), row);
    }

    function resolveLinkedId(map, calendarRow) {
      const sd = calendarRow.schedule_data || {};
      const candidates = [String(calendarRow.id), sd.eventId].filter(Boolean);
      for (const id of candidates) {
        if (map.has(id)) return id;
      }
      return null;
    }

    function resolveLinkedRow(map, calendarRow) {
      const id = resolveLinkedId(map, calendarRow);
      return id ? { id, row: map.get(id) } : { id: null, row: null };
    }

    const emptyReview = {
      totalCues: 0,
      approvedCues: 0,
      pendingCues: 0,
      needsUpdateCues: 0,
      openCues: 0,
      hasReviewData: false,
    };

    const events = [];
    for (const row of calendarResult.rows || []) {
      const normalized = normalizeCalendarEvent(row);
      const sd = normalized.schedule_data || {};
      const recordStreaming = sd.recordStreaming || 'None';
      if (!isPublicStreamGuideMode(recordStreaming)) continue;
      if (isQuickModeScheduleData(sd, normalized.name)) continue;

      const eventDate =
        typeof normalized.date === 'string'
          ? normalized.date.slice(0, 10)
          : normalized.date instanceof Date
            ? normalized.date.toISOString().slice(0, 10)
            : String(normalized.date || '').slice(0, 10);

      const rosLink = resolveLinkedRow(rosByEventId, normalized);
      const rosRow = rosLink.row;
      const scheduleItems = rosRow?.schedule_items || [];
      const settings = rosRow?.settings || {};
      const numberOfDays = sd.numberOfDays || 1;
      const dayInfo = buildDashboardDayBlocks(eventDate, numberOfDays, settings, scheduleItems);

      events.push({
        id: String(normalized.id),
        name: normalized.name || 'Untitled event',
        date: eventDate,
        location: sd.location || 'Great Hall',
        numberOfDays,
        timezone: sd.timezone || 'America/New_York',
        eventType: sd.eventType || 'Staged Production',
        recordStreaming,
        isQuickMode: false,
        rosEventId: rosLink.id,
        masterStartTime: dayInfo.masterStartTime,
        dayStartTimes: dayInfo.dayStartTimes,
        scheduleItemCount: scheduleItems.length,
        dayBlocks: dayInfo.blocks,
        hasScheduleTimes: dayInfo.hasScheduleTimes,
        contentReview: emptyReview,
        rosUpdatedAt: rosRow?.updated_at || null,
      });
    }

    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ events, generatedAt: new Date().toISOString() });
  } catch (error) {
    console.error('Error fetching public stream guide summary:', error);
    res.status(500).json({ error: 'Failed to fetch stream guide' });
  }
});

app.get('/api/calendar-events/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!requireUuidParam(res, id, 'id')) return;
    if (!userCanAccessEvent(req.auth, id)) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to this event.' });
    }
    const result = await pool.query(
      `SELECT * FROM calendar_events WHERE id = $1 AND deleted_at IS NULL`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    const row = normalizeCalendarEvent(result.rows[0]);
    try {
      const ext = await loadExtendEventControls(pool, id);
      row.extendEventControlsEnabled = ext.enabled;
      row.extendEventControlModules = ext.modules;
      if (!row.schedule_data || typeof row.schedule_data !== 'object') {
        row.schedule_data = {};
      }
      row.schedule_data.extendEventControls = {
        enabled: ext.enabled,
        modules: ext.modules,
      };
    } catch (extErr) {
      console.warn('⚠️ Could not attach extended_event_data:', extErr.message || extErr);
    }
    res.json(row);
  } catch (error) {
    console.error('Error fetching calendar event:', error);
    res.status(500).json({ error: 'Failed to fetch calendar event' });
  }
});

/** Create or reuse a share-access invite link for an event the caller can already see. */
app.post('/api/calendar-events/:id/share-access', async (req, res) => {
  try {
    if (!req.auth || (req.auth.type !== 'user' && req.auth.type !== 'neon_user')) {
      return res.status(401).json({ error: 'Sign in required.' });
    }
    const eventId = String(req.params.id || '').trim();
    if (!eventId) return res.status(400).json({ error: 'Event id required.' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'You do not have access to this event.' });
    }
    await ensureEventShareSchema(pool);
    const summary = await loadEventSummary(pool, eventId);
    if (!summary) return res.status(404).json({ error: 'Event not found.' });

    const rotate = req.body?.rotate === true;
    const token = await ensureEventShareToken(pool, {
      eventId,
      accessId: req.auth.accessId,
      req,
      rotate,
    });
    res.json({
      ok: true,
      event: summary,
      shareUrl: token.shareUrl,
      reused: !!token.reused,
      createdAt: token.createdAt,
    });
  } catch (error) {
    if (isMissingShareTableError(error)) {
      return res.status(503).json({
        error: 'Run migration 051_create_event_share_access.sql on Neon to enable share access links.',
        needsMigration: true,
      });
    }
    console.error('[share-access create]', error);
    res.status(500).json({ error: error.message || 'Failed to create share link' });
  }
});

/** Preview a share-access invite (signed-in approved users). */
app.get('/api/event-share/:token', async (req, res) => {
  try {
    if (!req.auth || (req.auth.type !== 'user' && req.auth.type !== 'neon_user')) {
      return res.status(401).json({ error: 'Sign in required.' });
    }
    const rawToken = String(req.params.token || '').trim();
    if (!isShareToken(rawToken)) {
      return res.status(404).json({ error: 'Invalid or expired invite link.' });
    }
    await ensureEventShareSchema(pool);
    const share = await lookupShareByToken(pool, rawToken);
    if (!share || share.revoked_at) {
      return res.status(404).json({ error: 'Invalid or expired invite link.' });
    }
    const event = await loadEventSummary(pool, share.event_id);
    if (!event) {
      return res.status(404).json({ error: 'This event is no longer available.' });
    }

    let accessStatus = 'needs_add';
    let message = 'Add this event to your list to see it on the Event List.';
    if (req.auth.isAdmin) {
      accessStatus = 'already';
      message = 'Administrators already have access to all events.';
    } else if (!req.auth.allowedEventIds) {
      accessStatus = 'unrestricted';
      message = 'You already have access to all events.';
    } else if (req.auth.allowedEventIds.has(String(event.id))) {
      accessStatus = 'already';
      message = 'This event is already on your list.';
    }

    res.json({
      ok: true,
      event,
      accessStatus,
      message,
      canAdd: accessStatus === 'needs_add',
    });
  } catch (error) {
    if (isMissingShareTableError(error)) {
      return res.status(503).json({
        error: 'Run migration 051_create_event_share_access.sql on Neon to enable share access links.',
        needsMigration: true,
      });
    }
    console.error('[event-share GET]', error);
    res.status(500).json({ error: error.message || 'Failed to load invite' });
  }
});

/** Accept share invite: append event to the signed-in user's selected-events list. */
app.post('/api/event-share/:token/accept', async (req, res) => {
  try {
    if (!req.auth || (req.auth.type !== 'user' && req.auth.type !== 'neon_user')) {
      return res.status(401).json({ error: 'Sign in required.' });
    }
    if (!req.auth.accessId) {
      return res.status(403).json({ error: 'Your account is not set up for event access yet.' });
    }
    const rawToken = String(req.params.token || '').trim();
    if (!isShareToken(rawToken)) {
      return res.status(404).json({ error: 'Invalid or expired invite link.' });
    }
    await ensureEventShareSchema(pool);
    const share = await lookupShareByToken(pool, rawToken);
    if (!share || share.revoked_at) {
      return res.status(404).json({ error: 'Invalid or expired invite link.' });
    }
    const event = await loadEventSummary(pool, share.event_id);
    if (!event) {
      return res.status(404).json({ error: 'This event is no longer available.' });
    }

    if (req.auth.isAdmin || !req.auth.allowedEventIds) {
      await touchShareTokenUsed(pool, share.id);
      return res.json({
        ok: true,
        status: req.auth.isAdmin ? 'already' : 'unrestricted',
        event,
        message: req.auth.isAdmin
          ? 'Administrators already have access to all events.'
          : 'You already have access to all events.',
      });
    }

    const result = await appendEventToUserAllowlist(pool, req.auth.accessId, event.id);
    await touchShareTokenUsed(pool, share.id);
    if (result.status === 'added' && req.auth.allowedEventIds) {
      req.auth.allowedEventIds.add(String(event.id));
    }
    res.json({
      ok: true,
      status: result.status,
      event,
      message: result.message,
    });
  } catch (error) {
    if (isMissingShareTableError(error)) {
      return res.status(503).json({
        error: 'Run migration 051_create_event_share_access.sql on Neon to enable share access links.',
        needsMigration: true,
      });
    }
    console.error('[event-share accept]', error);
    res.status(500).json({ error: error.message || 'Failed to accept invite' });
  }
});

/** Create or reuse a public guest view link for an event the caller can already see. */
app.post('/api/calendar-events/:id/guest-link', async (req, res) => {
  try {
    if (!req.auth || (req.auth.type !== 'user' && req.auth.type !== 'neon_user')) {
      return res.status(401).json({ error: 'Sign in required.' });
    }
    const eventId = String(req.params.id || '').trim();
    if (!eventId) return res.status(400).json({ error: 'Event id required.' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'You do not have access to this event.' });
    }
    await ensureGuestLinkSchema(pool);
    const summary = await loadEventSummary(pool, eventId);
    if (!summary) return res.status(404).json({ error: 'Event not found.' });

    const rotate = req.body?.rotate === true;
    const link = await ensureGuestLink(pool, {
      eventId,
      accessId: req.auth.accessId,
      req,
      rotate,
    });
    res.json({
      ok: true,
      event: summary,
      guestUrl: link.guestUrl,
      reused: !!link.reused,
      createdAt: link.createdAt,
    });
  } catch (error) {
    if (isMissingGuestTableError(error)) {
      return res.status(503).json({
        error: 'Run migration 052_create_event_guest_links.sql on Neon to enable guest links.',
        needsMigration: true,
      });
    }
    console.error('[guest-link create]', error);
    res.status(500).json({ error: error.message || 'Failed to create guest link' });
  }
});

/** Get stable public Quick Mode operator link status (signed-in). */
app.get('/api/calendar-events/:id/quick-mode-operator-link', async (req, res) => {
  try {
    if (!req.auth || (req.auth.type !== 'user' && req.auth.type !== 'neon_user')) {
      return res.status(401).json({ error: 'Sign in required.' });
    }
    const eventId = String(req.params.id || '').trim();
    if (!eventId) return res.status(400).json({ error: 'Event id required.' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'You do not have access to this event.' });
    }
    await ensureQmOpLinkSchema(pool);
    const check = await assertQuickModeEvent(pool, eventId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const row = await getQmOpLinkByEvent(pool, eventId);
    if (!row) {
      return res.json({ ok: true, exists: false, active: false, defaultHours: QM_OP_DEFAULT_HOURS });
    }
    return res.json({ ok: true, exists: true, ...linkPayload(row, req) });
  } catch (error) {
    if (isMissingQmOpTableError(error)) {
      return res.status(503).json({
        error: 'Run migration 066_create_quick_mode_operator_links.sql on Neon to enable public Quick Mode links.',
        needsMigration: true,
      });
    }
    console.error('[qm-op-link GET]', error);
    res.status(500).json({ error: error.message || 'Failed to load Quick Mode operator link' });
  }
});

/**
 * Create or update public Quick Mode operator link (stable token).
 * Body: { hours?: number, expireNow?: boolean, rotate?: boolean }
 */
app.post('/api/calendar-events/:id/quick-mode-operator-link', async (req, res) => {
  try {
    if (!req.auth || (req.auth.type !== 'user' && req.auth.type !== 'neon_user')) {
      return res.status(401).json({ error: 'Sign in required.' });
    }
    const eventId = String(req.params.id || '').trim();
    if (!eventId) return res.status(400).json({ error: 'Event id required.' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'You do not have access to this event.' });
    }
    await ensureQmOpLinkSchema(pool);
    const check = await assertQuickModeEvent(pool, eventId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const hours = req.body?.hours != null ? Number(req.body.hours) : QM_OP_DEFAULT_HOURS;
    const expireNow = req.body?.expireNow === true;
    const rotate = req.body?.rotate === true;
    const link = await ensureQmOpLink(pool, {
      eventId,
      accessId: req.auth.accessId,
      req,
      hours,
      expireNow,
      rotate,
    });
    res.json({ ok: true, ...link });
  } catch (error) {
    if (isMissingQmOpTableError(error)) {
      return res.status(503).json({
        error: 'Run migration 066_create_quick_mode_operator_links.sql on Neon to enable public Quick Mode links.',
        needsMigration: true,
      });
    }
    console.error('[qm-op-link POST]', error);
    res.status(500).json({ error: error.message || 'Failed to update Quick Mode operator link' });
  }
});

/** Public bootstrap for unsigned Quick Mode operator page — no sign-in. */
app.get('/api/quick-mode-operator/:token', async (req, res) => {
  try {
    const rawToken = String(req.params.token || '').trim();
    if (!isQmOpToken(rawToken)) {
      return res.status(404).json({ error: 'Invalid Quick Mode operator link.', expired: false });
    }
    await ensureQmOpLinkSchema(pool);
    const row = await lookupQmOpByToken(pool, rawToken);
    if (!row) {
      return res.status(404).json({ error: 'Invalid Quick Mode operator link.', expired: false });
    }
    const expired = !row.expires_at || new Date(row.expires_at) <= new Date();
    if (expired) {
      return res.status(410).json({
        ok: false,
        expired: true,
        eventId: String(row.event_id),
        expiresAt: row.expires_at,
        error: 'This Quick Mode operator link has expired.',
      });
    }
    const session = await loadQmOpSessionPayload(pool, row.event_id);
    if (!session) {
      return res.status(404).json({ error: 'This Quick Mode session is no longer available.' });
    }
    await touchQmOpLinkUsed(pool, row.id);
    res.json({
      ok: true,
      expired: false,
      expiresAt: row.expires_at,
      token: rawToken,
      ...session,
    });
  } catch (error) {
    if (isMissingQmOpTableError(error)) {
      return res.status(503).json({
        error: 'Public Quick Mode operator links are not available yet.',
        needsMigration: true,
      });
    }
    console.error('[quick-mode-operator GET]', error);
    res.status(500).json({ error: error.message || 'Failed to load Quick Mode operator session' });
  }
});

/** Public guest view payload — no sign-in. Token grants read-only schedule + live timer. */
app.get('/api/guest-event/:token', async (req, res) => {
  try {
    const rawToken = String(req.params.token || '').trim();
    if (!isGuestToken(rawToken)) {
      return res.status(404).json({ error: 'Invalid or expired guest link.' });
    }
    await ensureGuestLinkSchema(pool);
    const guest = await lookupGuestByToken(pool, rawToken);
    if (!guest || guest.revoked_at) {
      return res.status(404).json({ error: 'Invalid or expired guest link.' });
    }
    if (String(req.query.scope || '') === 'live') {
      const live = await loadGuestLiveState(pool, guest.event_id);
      return res.json({ ok: true, ...live });
    }
    const payload = await loadGuestEventPayload(pool, guest.event_id);
    if (!payload) {
      return res.status(404).json({ error: 'This event is no longer available.' });
    }
    await touchGuestLinkUsed(pool, guest.id);
    res.json({ ok: true, ...payload });
  } catch (error) {
    if (isMissingGuestTableError(error)) {
      return res.status(503).json({
        error: 'Guest links are not available yet.',
        needsMigration: true,
      });
    }
    console.error('[guest-event GET]', error);
    res.status(500).json({ error: error.message || 'Failed to load guest view' });
  }
});

/** Create or reuse a public Stream Request form link for an event. */
app.post('/api/calendar-events/:id/stream-request-link', async (req, res) => {
  try {
    if (!req.auth || (req.auth.type !== 'user' && req.auth.type !== 'neon_user')) {
      return res.status(401).json({ error: 'Sign in required.' });
    }
    const eventId = String(req.params.id || '').trim();
    if (!eventId) return res.status(400).json({ error: 'Event id required.' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'You do not have access to this event.' });
    }
    await ensureStreamRequestLinkSchema(pool);
    const payload = await loadStreamRequestFormPayload(pool, eventId);
    if (!payload) return res.status(404).json({ error: 'Event not found.' });

    const rotate = req.body?.rotate === true;
    const link = await ensureStreamRequestLink(pool, {
      eventId: payload.event.id,
      accessId: req.auth.accessId,
      req,
      rotate,
    });
    res.json({
      ok: true,
      event: payload.event,
      streamRequestUrl: link.streamRequestUrl,
      reused: !!link.reused,
      createdAt: link.createdAt,
    });
  } catch (error) {
    if (isMissingStreamRequestTableError(error)) {
      return res.status(503).json({
        error: 'Run migration 064_event_stream_request_links.sql on Neon to enable Stream Request links.',
        needsMigration: true,
      });
    }
    console.error('[stream-request-link create]', error);
    res.status(500).json({ error: error.message || 'Failed to create stream request link' });
  }
});

/** Public Stream Request form — load event summary + existing answers. */
app.get('/api/stream-request/:token', async (req, res) => {
  try {
    const rawToken = String(req.params.token || '').trim();
    if (!isStreamRequestToken(rawToken)) {
      return res.status(404).json({ error: 'Invalid or expired stream request link.' });
    }
    await ensureStreamRequestLinkSchema(pool);
    const link = await lookupStreamRequestByToken(pool, rawToken);
    if (!link || link.revoked_at) {
      return res.status(404).json({ error: 'Invalid or expired stream request link.' });
    }
    const payload = await loadStreamRequestFormPayload(pool, link.event_id);
    if (!payload) {
      return res.status(404).json({ error: 'This event is no longer available.' });
    }
    await touchStreamRequestLinkUsed(pool, link.id);
    res.json({ ok: true, ...payload });
  } catch (error) {
    if (isMissingStreamRequestTableError(error)) {
      return res.status(503).json({
        error: 'Stream Request forms are not available yet.',
        needsMigration: true,
      });
    }
    console.error('[stream-request GET]', error);
    res.status(500).json({ error: error.message || 'Failed to load stream request form' });
  }
});

/** Public Stream Request form — submit answers into event streamDetails. */
app.post('/api/stream-request/:token', async (req, res) => {
  try {
    const rawToken = String(req.params.token || '').trim();
    if (!isStreamRequestToken(rawToken)) {
      return res.status(404).json({ error: 'Invalid or expired stream request link.' });
    }
    await ensureStreamRequestLinkSchema(pool);
    const link = await lookupStreamRequestByToken(pool, rawToken);
    if (!link || link.revoked_at) {
      return res.status(404).json({ error: 'Invalid or expired stream request link.' });
    }
    const normalized = normalizeStreamRequestBody(req.body || {});
    if (normalized.error) {
      return res.status(400).json({ error: normalized.error });
    }
    const applied = await applyStreamRequestToEvent(pool, link.event_id, normalized);
    if (!applied) {
      return res.status(404).json({ error: 'This event is no longer available.' });
    }
    await touchStreamRequestSubmitted(pool, link.id);

    const editUrl = `${getAppPublicOrigin(req).replace(/\/$/, '')}/`;
    notifyAdminsStreamRequestSubmitted(pool, {
      eventName: applied.eventName,
      eventDate: applied.eventDate,
      eventId: applied.eventId,
      editUrl,
      youtubeChannel: normalized.youtubeChannel,
      youtubeChannelOther: normalized.youtubeChannelOther,
      youtubeVideoTitle: normalized.youtubeVideoTitle,
      youtubeDescription: normalized.youtubeDescription,
      visibility: normalized.visibility,
      streamStartTime: normalized.streamStartTime,
      shareWith: normalized.shareWith,
      requestContactName: normalized.requestContactName,
      requestContactEmail: normalized.requestContactEmail,
      requestSubmittedAt: normalized.requestSubmittedAt,
    }).catch((err) => {
      console.warn('[stream-request POST] admin email failed:', err?.message || err);
    });

    res.json({
      ok: true,
      message: 'Thanks — your stream request was saved for this event.',
      event: { id: applied.eventId },
      submitted: {
        youtubeChannel: normalized.youtubeChannel,
        youtubeChannelOther: normalized.youtubeChannelOther,
        youtubeVideoTitle: normalized.youtubeVideoTitle,
        youtubeDescription: normalized.youtubeDescription,
        visibility: normalized.visibility,
        streamStartTime: normalized.streamStartTime,
        shareWith: normalized.shareWith,
        requestSubmittedAt: normalized.requestSubmittedAt,
      },
    });
  } catch (error) {
    if (isMissingStreamRequestTableError(error)) {
      return res.status(503).json({
        error: 'Stream Request forms are not available yet.',
        needsMigration: true,
      });
    }
    console.error('[stream-request POST]', error);
    res.status(500).json({ error: error.message || 'Failed to submit stream request' });
  }
});

/** Authenticated Creative role — guest-style read-only schedule + live timer for assigned events. */
app.get('/api/creative-event/:eventId', async (req, res) => {
  try {
    const eventId = String(req.params.eventId || '').trim();
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    if (!canAccessCreativeAuth(req.auth)) {
      return res.status(403).json({ error: 'Creative access required.' });
    }
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (String(req.query.scope || '') === 'live') {
      const live = await loadGuestLiveState(pool, eventId);
      return res.json({ ok: true, ...live });
    }
    const payload = await loadGuestEventPayload(pool, eventId);
    if (!payload) {
      return res.status(404).json({ error: 'Event not found.' });
    }
    res.json({ ok: true, ...payload });
  } catch (error) {
    console.error('[creative-event GET]', error);
    res.status(500).json({ error: error.message || 'Failed to load creative event view' });
  }
});

/** Creative may Keep a spelling or push a row onto ROS for a check. */
app.patch('/api/creative-event/:eventId/segment-spelling', async (req, res) => {
  try {
    const eventId = String(req.params.eventId || '').trim();
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    if (!canAccessCreativeAuth(req.auth)) {
      return res.status(403).json({ error: 'Creative access required.' });
    }
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const body = req.body || {};
    const itemId = Number(body.itemId ?? body.item_id ?? body.id);
    if (!Number.isFinite(itemId)) {
      return res.status(400).json({ error: 'itemId is required' });
    }
    const hasAsk = typeof body.segmentSpellingAskRos === 'boolean' || typeof body.askRos === 'boolean';
    const hasOk = Array.isArray(body.segmentSpellingOk) || Array.isArray(body.spellingOk);
    if (!hasAsk && !hasOk) {
      return res.status(400).json({ error: 'No spelling fields provided' });
    }

    const existing = await pool.query('SELECT * FROM run_of_show_data WHERE event_id = $1', [eventId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    const items = parseScheduleItemsJson(existing.rows[0].schedule_items);
    let found = false;
    const nextItems = items.map((item) => {
      if (Number(item.id) !== itemId) return item;
      found = true;
      const next = { ...item };
      if (hasAsk) {
        next.segmentSpellingAskRos =
          typeof body.segmentSpellingAskRos === 'boolean' ? body.segmentSpellingAskRos : !!body.askRos;
      }
      if (hasOk) {
        const raw = Array.isArray(body.segmentSpellingOk) ? body.segmentSpellingOk : body.spellingOk;
        const seen = new Set();
        next.segmentSpellingOk = [];
        for (const value of raw) {
          const key = String(value || '').trim().toLowerCase();
          if (!key || seen.has(key)) continue;
          seen.add(key);
          next.segmentSpellingOk.push(key);
        }
      }
      return next;
    });
    if (!found) {
      return res.status(404).json({ error: 'Cue not found' });
    }

    await persistScheduleItemsPatch(eventId, nextItems, {
      userId: req.auth?.userId,
      userName: req.auth?.fullName || req.auth?.email || 'Creative',
      userRole: 'CREATIVE',
    });
    res.json({ ok: true });
  } catch (error) {
    console.error('[creative-event spelling PATCH]', error);
    res.status(500).json({ error: error.message || 'Failed to update spelling' });
  }
});

/** Public — available Mon–Fri hourly training slots (excludes blocked days; booked hours stay listed). */
app.get('/api/training/slots', async (req, res) => {
  try {
    await ensureTrainingSchema(pool);
    const data = await listAvailableSlots(pool, {
      fromDateKey: req.query.from,
      days: req.query.days,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, ...data });
  } catch (error) {
    if (isMissingTrainingTableError(error)) {
      return res.status(503).json({ error: 'Training booking is not available yet.', needsMigration: true });
    }
    console.error('[training/slots]', error);
    res.status(500).json({ error: error.message || 'Failed to load training slots' });
  }
});

/** Public — book a slot (multiple people may book the same hour). */
app.post('/api/training/book', async (req, res) => {
  try {
    await ensureTrainingSchema(pool);
    const booking = await createBooking(pool, req.body || {});
    const ics = buildIcsDownloadMeta(booking, req);
    const origin = getAppPublicOrigin(req);
    const icsUrl = `${origin}/api/training/booking/${booking.id}/ics`;
    const tz = trainingTimezone();
    try {
      await notifyTrainingBooking(pool, booking, {
        timezone: tz,
        manageUrl: `${origin}/training/manage`,
      });
    } catch (mailErr) {
      console.error('[training/book] admin notify email failed:', mailErr.message || mailErr);
    }
    try {
      await notifyTrainingBookingConfirmation(booking, {
        timezone: tz,
        icsUrl,
        icsFilename: ics.filename,
        icsBody: ics.body,
      });
    } catch (mailErr) {
      console.error('[training/book] confirmation email failed:', mailErr.message || mailErr);
    }
    res.status(201).json({
      ok: true,
      booking,
      timezone: tz,
      icsUrl: `/api/training/booking/${booking.id}/ics`,
      icsFilename: ics.filename,
    });
  } catch (error) {
    if (isMissingTrainingTableError(error)) {
      return res.status(503).json({ error: 'Training booking is not available yet.', needsMigration: true });
    }
    const status = error.status || 500;
    if (status >= 500) console.error('[training/book]', error);
    res.status(status).json({ error: error.message || 'Failed to book training' });
  }
});

/** Public — download .ics for a booking (add to personal calendar). */
app.get('/api/training/booking/:id/ics', async (req, res) => {
  try {
    await ensureTrainingSchema(pool);
    const booking = await getBookingById(pool, req.params.id);
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });
    const ics = buildIcsDownloadMeta(booking, req);
    res.setHeader('Content-Type', ics.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${ics.filename}"`);
    res.send(ics.body);
  } catch (error) {
    console.error('[training/ics]', error);
    res.status(500).json({ error: error.message || 'Failed to build calendar file' });
  }
});

app.get('/api/admin/training/bookings', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await ensureTrainingSchema(pool);
    const bookings = await listBookingsAdmin(pool, {
      includeCancelled: String(req.query.includeCancelled || '') === '1',
      includePast: String(req.query.includePast || '') === '1',
    });
    res.json({ ok: true, timezone: trainingTimezone(), bookings });
  } catch (error) {
    console.error('[admin training bookings]', error);
    res.status(500).json({ error: error.message || 'Failed to list bookings' });
  }
});

app.post('/api/admin/training/bookings/:id/cancel', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await ensureTrainingSchema(pool);
    const booking = await cancelBooking(pool, req.params.id);
    if (!booking) return res.status(404).json({ error: 'Booking not found or already cancelled.' });
    res.json({ ok: true, booking });
  } catch (error) {
    console.error('[admin training cancel]', error);
    res.status(500).json({ error: error.message || 'Failed to cancel booking' });
  }
});

/** Cancel everyone booked in the same hour block. */
app.post('/api/admin/training/slots/cancel', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await ensureTrainingSchema(pool);
    const bookings = await cancelBookingsForSlot(pool, req.body?.startsAt);
    res.json({ ok: true, cancelled: bookings.length, bookings });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[admin training cancel slot]', error);
    res.status(status).json({ error: error.message || 'Failed to cancel slot bookings' });
  }
});

app.get('/api/admin/training/blocked-dates', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await ensureTrainingSchema(pool);
    const [blockedDates, blockedHours] = await Promise.all([
      listBlockedDatesAdmin(pool),
      listBlockedHoursAdmin(pool),
    ]);
    res.json({
      ok: true,
      blockedDates,
      blockedHours,
      slotHours: { start: SLOT_START_HOUR, end: SLOT_END_HOUR },
      timezone: trainingTimezone(),
    });
  } catch (error) {
    console.error('[admin training blocked]', error);
    res.status(500).json({ error: error.message || 'Failed to list blocked dates' });
  }
});

app.post('/api/admin/training/blocked-dates', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await ensureTrainingSchema(pool);
    const hour = req.body?.hour;
    if (hour != null && hour !== '' && Number.isFinite(Number(hour))) {
      const row = await blockHour(pool, req.body?.date, Number(hour), req.body?.reason);
      return res.status(201).json({ ok: true, blocked: row, kind: 'hour' });
    }
    const row = await blockDate(pool, req.body?.date, req.body?.reason);
    res.status(201).json({ ok: true, blocked: row, kind: 'day' });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[admin training block]', error);
    res.status(status).json({ error: error.message || 'Failed to block date' });
  }
});

app.delete('/api/admin/training/blocked-dates/:date', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    await ensureTrainingSchema(pool);
    const hour = req.query.hour;
    if (hour != null && hour !== '') {
      const result = await unblockHour(pool, req.params.date, Number(hour));
      return res.json(result);
    }
    const result = await unblockDate(pool, req.params.date);
    res.json(result);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[admin training unblock]', error);
    res.status(status).json({ error: error.message || 'Failed to unblock date' });
  }
});

app.post('/api/calendar-events', async (req, res) => {
  try {
    const { name, date, schedule_data } = req.body;
    const result = await pool.query(
      `INSERT INTO calendar_events (name, date, schedule_data, created_at, updated_at) 
       VALUES ($1, $2, $3, NOW(), NOW()) 
       RETURNING *`,
      [name, date, JSON.stringify(schedule_data)]
    );
    const created = normalizeCalendarEvent(result.rows[0]);
    // Restricted users: auto-add events they create to their selected-events list
    try {
      await grantCreatedEventToRestrictedUser(pool, req.auth, created?.id);
    } catch (grantErr) {
      console.error('Warning: could not grant creator access to new calendar event:', grantErr.message);
    }
    res.json(created);
  } catch (error) {
    console.error('Error creating calendar event:', error);
    res.status(500).json({ error: 'Failed to create calendar event' });
  }
});

// Update calendar event
app.put('/api/calendar-events/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, date, schedule_data } = req.body;
    
    console.log('📝 Updating calendar event:', { id, name, date, schedule_data });
    
    const result = await pool.query(
      `UPDATE calendar_events 
       SET name = $1, date = $2, schedule_data = $3, updated_at = NOW()
       WHERE id = $4 AND deleted_at IS NULL
       RETURNING *`,
      [name, date, JSON.stringify(schedule_data), id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Calendar event not found' });
    }
    
    console.log('✅ Calendar event updated successfully:', result.rows[0]);
    res.json(result.rows[0]);
  } catch (error) {
    console.error('❌ Error updating calendar event:', error);
    res.status(500).json({ error: 'Failed to update calendar event' });
  }
});

// Split multi-day event: keep some days on original, move the rest to a new event
app.post('/api/calendar-events/:id/split-days', async (req, res) => {
  try {
    if (!userCanManageAccess(req.auth)) {
      return res.status(403).json({
        error: 'Only Admin, Event Manager, Producer, or Crew can split event days',
      });
    }
    const { id } = req.params;
    if (!userCanAccessEvent(req.auth, id)) {
      return res.status(403).json({ error: 'You do not have access to this event' });
    }

    const keepDays = req.body?.keepDays;
    const moveDays = req.body?.moveDays;
    const deleteDays = req.body?.deleteDays;
    const newEventName =
      typeof req.body?.newEventName === 'string' ? req.body.newEventName : undefined;

    const result = await splitEventDays(pool, {
      calendarEventId: id,
      keepDays,
      moveDays,
      deleteDays,
      newEventName,
      modifiedBy: {
        userId: req.auth?.userId || req.auth?.accessId || null,
        userName: req.auth?.fullName || req.auth?.email || 'Unknown',
        userRole: req.auth?.isAdmin ? 'ADMIN' : 'EDITOR',
      },
    });

    if (!result.ok) {
      return res.status(result.status || 500).json({ error: result.error || 'Split failed' });
    }

    if (result.created?.calendarEventId) {
      try {
        await grantCreatedEventToRestrictedUser(pool, req.auth, result.created.calendarEventId);
      } catch (grantErr) {
        console.warn('split-days: grant access warning:', grantErr.message);
      }
    }

    res.json(result);
  } catch (error) {
    console.error('❌ Error splitting event days:', error);
    res.status(500).json({ error: 'Failed to split event days' });
  }
});

// Per-event display/follower sync (Green Room, Photo View, etc.) — admin only
app.patch('/api/calendar-events/:id/display-sync', async (req, res) => {
  try {
    if (!req.auth?.isAdmin && !requireAdminAccess(req, res)) return;

    const { id } = req.params;
    const { displaySyncEnabled } = req.body || {};
    if (typeof displaySyncEnabled !== 'boolean') {
      return res.status(400).json({ error: 'displaySyncEnabled (boolean) is required' });
    }

    const result = await setDisplaySyncEnabledCached(pool, id, displaySyncEnabled);
    if (!result.ok) {
      return res.status(result.status || 500).json({ error: result.error || 'Update failed' });
    }

    const eventId = String(id);
    broadcastUpdate(eventId, 'displaySyncUpdate', {
      event_id: eventId,
      displaySyncEnabled: displaySyncEnabled === true,
    });

    res.json({
      id: eventId,
      displaySyncEnabled: displaySyncEnabled === true,
    });
  } catch (error) {
    console.error('❌ Error updating display sync:', error);
    res.status(500).json({ error: 'Failed to update display sync' });
  }
});

app.get('/api/display-sync/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const displaySyncEnabled = await loadDisplaySyncEnabled(pool, eventId);
    res.json({ eventId, displaySyncEnabled });
  } catch (error) {
    console.error('❌ Error fetching display sync:', error);
    res.status(500).json({ error: 'Failed to fetch display sync' });
  }
});

// Per-event Pre-Flight checklist (admin) — also gated by global app_settings.preflight_checklist_enabled
app.patch('/api/calendar-events/:id/preflight-checklist', async (req, res) => {
  try {
    if (!req.auth?.isAdmin && !requireAdminAccess(req, res)) return;

    const { id } = req.params;
    const { preflightChecklistEnabled } = req.body || {};
    if (typeof preflightChecklistEnabled !== 'boolean') {
      return res.status(400).json({ error: 'preflightChecklistEnabled (boolean) is required' });
    }

    const result = await setPreflightChecklistEnabled(pool, id, preflightChecklistEnabled);
    if (!result.ok) {
      return res.status(result.status || 500).json({ error: result.error || 'Update failed' });
    }

    res.json({
      id: String(id),
      preflightChecklistEnabled: preflightChecklistEnabled === true,
    });
  } catch (error) {
    console.error('❌ Error updating Pre-Flight checklist flag:', error);
    res.status(500).json({ error: 'Failed to update Pre-Flight checklist flag' });
  }
});

// Per-event Extend Event Controls (admin) — specialty modules like Civics Bee
app.patch('/api/calendar-events/:id/extend-controls', async (req, res) => {
  try {
    if (!req.auth?.isAdmin && !requireAdminAccess(req, res)) return;

    const { id } = req.params;
    const { enabled, modules } = req.body || {};
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'enabled (boolean) is required' });
    }

    const result = await setExtendEventControls(pool, id, { enabled, modules });
    if (!result.ok) {
      return res.status(result.status || 500).json({ error: result.error || 'Update failed' });
    }

    res.json({
      id: String(id),
      enabled: result.config.enabled,
      modules: result.config.modules,
    });
  } catch (error) {
    console.error('❌ Error updating extend event controls:', error);
    res.status(500).json({ error: 'Failed to update extend event controls' });
  }
});

app.get('/api/extend-controls/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const config = await loadExtendEventControls(pool, eventId);
    res.json({
      eventId,
      enabled: config.enabled,
      modules: config.modules,
      moduleData: config.moduleData,
    });
  } catch (error) {
    console.error('❌ Error fetching extend event controls:', error);
    res.status(500).json({ error: 'Failed to fetch extend event controls' });
  }
});

app.put('/api/extend-controls/:eventId/modules/:moduleKey', async (req, res) => {
  try {
    const { eventId, moduleKey } = req.params;
    const payload = req.body?.data ?? req.body;
    if (payload == null || typeof payload !== 'object') {
      return res.status(400).json({ error: 'JSON module payload required' });
    }

    const result = await saveExtendModuleData(pool, eventId, moduleKey, payload);
    if (!result.ok) {
      return res.status(result.status || 500).json({ error: result.error || 'Save failed' });
    }

    res.json({
      eventId: String(eventId),
      moduleKey,
      enabled: result.config.enabled,
      modules: result.config.modules,
      moduleData: result.config.moduleData,
    });
  } catch (error) {
    console.error('❌ Error saving extend module data:', error);
    res.status(500).json({ error: 'Failed to save extend module data' });
  }
});

// Civics Bee students CSV for custom graphics (First Name, Last Initial, State)
app.get('/api/civics-bee.csv', async (req, res) => {
  try {
    // The old Civics vMix Bridge (Electron, default "node" user agent) redrew Companion buttons
    // whenever this list changed. Companion buttons now come only from Civics Bridge V2.
    const userAgent = String(req.get('user-agent') || '').trim().toLowerCase();
    if (userAgent === 'node' || userAgent === 'undici') {
      res.set('Content-Type', 'text/csv; charset=utf-8');
      return res
        .status(410)
        .send('Error,The old Civics vMix Bridge is turned off. Use Civics Bridge V2 and the Companion buttons tab.\n');
    }
    const eventId = req.query.eventId;
    if (!eventId) {
      res.set('Content-Type', 'text/csv; charset=utf-8');
      return res.status(400).send('Error,Event ID is required\n');
    }

    const config = await loadExtendEventControls(pool, eventId);
    const fullLastName =
      req.query.fullName === '1' ||
      req.query.fullName === 'true' ||
      req.query.fullLastName === '1';
    const csv = buildCivicsBeeGraphicsCsv(config.moduleData?.civicsBee, req.query.filter, {
      fullLastName,
    });

    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
    return res.send(csv);
  } catch (error) {
    console.error('Error in civics-bee.csv:', error);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    return res.status(500).send('Error,Failed to build Civics Bee CSV\n');
  }
});

/** Public poll target for the Civics vMix bridge (selected Name row — not ROS cue). */
app.get('/api/civics-bee/selection', async (req, res) => {
  try {
    const eventId = String(req.query.eventId || '').trim();
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    const config = await loadExtendEventControls(pool, eventId);
    const roster = config.moduleData?.civicsBee;
    const selection =
      roster && typeof roster === 'object' && roster.graphicsSelection && typeof roster.graphicsSelection === 'object'
        ? roster.graphicsSelection
        : null;
    res.set({
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
    return res.json({
      eventId,
      selection,
      updatedAt: selection?.updatedAt || roster?.updatedAt || null,
    });
  } catch (error) {
    console.error('Error in civics-bee/selection:', error);
    return res.status(500).json({ error: 'Failed to load Civics selection' });
  }
});

/** Set / clear on-air Civics graphics selection (auth required). */
app.put('/api/civics-bee/selection', async (req, res) => {
  try {
    const eventId = String(req.body?.eventId || req.query.eventId || '').trim();
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }

    const clear = req.body?.clear === true || req.body?.selection === null;
    let selection = null;
    if (!clear) {
      const raw = req.body?.selection && typeof req.body.selection === 'object' ? req.body.selection : req.body;
      const filter = String(raw?.filter || '').trim();
      const code = String(raw?.code || '')
        .trim()
        .toUpperCase();
      const name = String(raw?.name || '').trim();
      if (!['top25', 'top10', 'top5'].includes(filter) || !code || !name) {
        return res.status(400).json({
          error: 'selection requires filter (top25|top10|top5), code, and name',
        });
      }
      selection = {
        code,
        name,
        state: String(raw?.state || '').trim(),
        filter,
        updatedAt: new Date().toISOString(),
      };
    }

    const config = await loadExtendEventControls(pool, eventId);
    const prev =
      config.moduleData?.civicsBee && typeof config.moduleData.civicsBee === 'object'
        ? config.moduleData.civicsBee
        : { entries: [] };
    const nextPayload = {
      ...prev,
      graphicsSelection: selection,
      updatedAt: new Date().toISOString(),
    };

    const result = await saveExtendModuleData(pool, eventId, 'civicsBee', nextPayload);
    if (!result.ok) {
      return res.status(result.status || 500).json({ error: result.error || 'Save failed' });
    }

    return res.json({
      eventId,
      selection,
      moduleData: result.config.moduleData,
    });
  } catch (error) {
    console.error('Error saving civics-bee/selection:', error);
    return res.status(500).json({ error: 'Failed to save Civics selection' });
  }
});

/** Public poll target for Civics Bridge V2. Pictures are built only after a web push. */
app.get('/api/civics-bee/button-build', async (req, res) => {
  try {
    const eventId = String(req.query.eventId || '').trim();
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    const config = await loadExtendEventControls(pool, eventId);
    const roster = config.moduleData?.civicsBee;
    const stored =
      roster && typeof roster === 'object' && roster.buttonBuild && typeof roster.buttonBuild === 'object'
        ? roster.buttonBuild
        : null;
    // Bridges before 2.1.10 upload on any request, so they only get a build when they ask for protocol 2.
    const build = String(req.query.protocol || '') === '2' ? stored : null;
    res.set({
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
    return res.json({
      eventId,
      build,
      updatedAt: build?.requestedAt || roster?.updatedAt || null,
    });
  } catch (error) {
    console.error('Error in civics-bee/button-build:', error);
    return res.status(500).json({ error: 'Failed to load Companion button build' });
  }
});

const civicsBridgeLogs = new Map();

function bridgeLogRecord(eventId) {
  const current = civicsBridgeLogs.get(eventId);
  if (current && Array.isArray(current.lines) && current.bridges) return current;
  return { lines: [], bridges: {}, result: null };
}

app.get('/api/civics-bee/bridge-log', (req, res) => {
  const eventId = String(req.query.eventId || '').trim();
  if (!eventId) return res.status(400).json({ error: 'eventId is required' });
  const record = bridgeLogRecord(eventId);
  const cutoff = Date.now() - 30000;
  const bridges = Object.entries(record.bridges)
    .filter(([, s]) => new Date(s.at).getTime() >= cutoff)
    .map(([instanceId, s]) => ({ instanceId, ...s }));
  res.set({ 'Cache-Control': 'no-cache, no-store, must-revalidate', Pragma: 'no-cache', Expires: '0' });
  return res.json({ eventId, now: new Date().toISOString(), lines: record.lines, bridges, result: record.result });
});

app.post('/api/civics-bee/bridge-log', (req, res) => {
  const eventId = String(req.body?.eventId || '').trim();
  const instanceId = String(req.body?.instanceId || 'unknown').slice(0, 40);
  const message = String(req.body?.message || '').trim().slice(0, 500);
  const status = req.body?.status;
  const result = req.body?.result;
  if (!eventId) return res.status(400).json({ error: 'eventId is required' });
  const record = bridgeLogRecord(eventId);
  const at = new Date().toISOString();
  if (status && typeof status === 'object') {
    record.bridges[instanceId] = {
      at,
      host: String(status.host || '').slice(0, 80),
      port: Number(status.port) || 0,
      page: Number(status.page) || 0,
      version: String(status.version || '').slice(0, 20),
      perRow: Number(status.perRow) || 0,
      count: Number(status.count) || 0,
      spots: Array.isArray(status.spots) ? status.spots.slice(0, 32).map((s) => String(s).slice(0, 40)) : [],
      layoutError: String(status.layoutError || '').slice(0, 200),
      bridgeVersion: String(status.bridgeVersion || '').slice(0, 20),
    };
  }
  if (result && typeof result === 'object') {
    record.result = {
      at,
      instanceId,
      requestedAt: String(result.requestedAt || ''),
      action: String(result.action || ''),
      done: result.done === true,
      buttons: Array.isArray(result.buttons)
        ? result.buttons.slice(0, 32).map((b) => ({
            n: Number(b.n) || 0,
            where: String(b.where || '').slice(0, 40),
            state: String(b.state || '').slice(0, 20),
            message: String(b.message || '').slice(0, 200),
            png:
              typeof b.png === 'string' && b.png.startsWith('data:image/png;base64,') && b.png.length < 120000
                ? b.png
                : '',
          }))
        : [],
    };
  }
  if (message) {
    record.lines.unshift({ at, message: instanceId === 'unknown' ? message : `[${instanceId}] ${message}` });
    record.lines = record.lines.slice(0, 60);
  }
  civicsBridgeLogs.set(eventId, record);
  return res.json({ ok: true });
});

// Soft-delete calendar event by default; admins may pass ?permanent=1 to purge fully
app.delete('/api/calendar-events/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const permanent =
      req.query.permanent === '1' ||
      req.query.permanent === 'true' ||
      req.body?.permanent === true;

    await ensureCalendarSoftDeleteSchema(pool);

    if (permanent) {
      if (!req.auth?.isAdmin) {
        return res.status(403).json({
          error: 'Only administrators can permanently delete events and related data.',
        });
      }

      console.log('🗑️ Permanently purging calendar event:', id);

      // Prefer active row; fall back to any row (including already soft-deleted)
      const cal = await pool.query(
        `SELECT id, schedule_data FROM calendar_events WHERE id = $1`,
        [id]
      );
      if (!cal.rows[0]) {
        return res.status(404).json({ error: 'Calendar event not found' });
      }

      const sd = cal.rows[0].schedule_data;
      let parsed = sd;
      if (typeof sd === 'string') {
        try {
          parsed = JSON.parse(sd);
        } catch {
          parsed = {};
        }
      }
      const linkedIds = [];
      if (parsed && parsed.eventId) linkedIds.push(String(parsed.eventId));

      const result = await purgeEventData(pool, {
        eventId: id,
        linkedIds,
        deleteCalendarRow: true,
      });

      console.log('✅ Calendar event permanently purged');
      return res.json({
        message: 'Calendar event and related data permanently deleted.',
        softDeleted: false,
        permanent: true,
        id: String(id),
        ...result,
      });
    }

    console.log('🗑️ Soft-deleting calendar event:', id);

    const row = await softDeleteCalendarEvent(pool, id);

    if (!row) {
      return res.status(404).json({ error: 'Calendar event not found' });
    }

    console.log('✅ Calendar event soft-deleted (ROS data retained)');
    res.json({
      message: 'Calendar event removed from calendar. Run of Show data was kept and can be restored by an admin.',
      softDeleted: true,
      id: String(row.id),
    });
  } catch (error) {
    console.error('❌ Error deleting calendar event:', error);
    res.status(500).json({ error: 'Failed to delete calendar event' });
  }
});

// Show mode (rehearsal vs in-show) - global per event, stored in run_of_show_data.settings
app.get('/api/show-mode/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const result = await pool.query(
      'SELECT settings FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );
    if (result.rows.length === 0) {
      return res.json({
        showMode: 'rehearsal',
        trackWasDurations: false,
        showCompletedHighlight: true,
        rehearsalBaseline: null,
        lockedStartTimes: null,
        preshowShowDay: null,
        autoRoll: null,
        liveStartProjection: false,
        displaySyncEnabled: await loadDisplaySyncEnabled(pool, eventId),
      });
    }
    const settings = result.rows[0].settings || {};
    const showMode = (settings.show_mode === 'in-show' || settings.show_mode === 'rehearsal')
      ? settings.show_mode
      : 'rehearsal';
    const trackWasDurations = settings.track_was_durations === true;
    const showCompletedHighlight = settings.show_completed_highlight !== false;
    const rehearsalBaseline =
      settings.rehearsal_baseline && typeof settings.rehearsal_baseline === 'object'
        ? settings.rehearsal_baseline
        : null;
    const lockedStartTimes =
      settings.locked_start_times && typeof settings.locked_start_times === 'object'
        ? settings.locked_start_times
        : null;
    const preshowShowDay =
      settings.preshow_show_day && typeof settings.preshow_show_day === 'object'
        ? settings.preshow_show_day
        : null;
    const autoRoll =
      settings.auto_roll && typeof settings.auto_roll === 'object' ? settings.auto_roll : null;
    const liveStartProjection = settings.live_start_projection === true;
    const displaySyncEnabled = await loadDisplaySyncEnabled(pool, eventId);
    res.json({
      showMode,
      trackWasDurations,
      showCompletedHighlight,
      rehearsalBaseline,
      lockedStartTimes,
      preshowShowDay,
      autoRoll,
      liveStartProjection,
      displaySyncEnabled,
    });
  } catch (error) {
    console.error('Error fetching show mode:', error);
    res.status(500).json({ error: 'Failed to fetch show mode' });
  }
});

app.patch('/api/show-mode/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const {
      showMode,
      trackWasDurations,
      showCompletedHighlight,
      rehearsalBaseline,
      clearRehearsalBaseline,
      lockedStartTimes,
      clearLockedStartTimes,
      preshowShowDay,
      clearPreshowShowDay,
      autoRoll,
      clearAutoRoll,
      liveStartProjection,
    } = req.body;
    const updates = {};
    if (showMode === 'rehearsal' || showMode === 'in-show') {
      updates.show_mode = showMode;
    }
    if (typeof trackWasDurations === 'boolean') {
      updates.track_was_durations = trackWasDurations;
    }
    if (typeof showCompletedHighlight === 'boolean') {
      updates.show_completed_highlight = showCompletedHighlight;
    }
    if (typeof liveStartProjection === 'boolean') {
      updates.live_start_projection = liveStartProjection;
    }
    if (clearRehearsalBaseline === true) {
      updates.rehearsal_baseline = null;
    } else if (rehearsalBaseline && typeof rehearsalBaseline === 'object') {
      updates.rehearsal_baseline = rehearsalBaseline;
    }
    if (clearLockedStartTimes === true) {
      updates.locked_start_times = null;
    } else if (lockedStartTimes && typeof lockedStartTimes === 'object') {
      updates.locked_start_times = lockedStartTimes;
    }
    if (clearAutoRoll === true) {
      updates.auto_roll = null;
    } else if (autoRoll && typeof autoRoll === 'object' && autoRoll.armed === true) {
      updates.auto_roll = {
        armed: true,
        armedAt: String(autoRoll.armedAt || new Date().toISOString()),
        armedBy: autoRoll.armedBy != null ? String(autoRoll.armedBy) : null,
        armedByName: autoRoll.armedByName != null ? String(autoRoll.armedByName) : null,
      };
    }
    if (clearPreshowShowDay === true) {
      updates.preshow_show_day = null;
    } else if (preshowShowDay && typeof preshowShowDay === 'object') {
      // First confirm wins — do not overwrite an existing arm for this key
      const existingRow = await pool.query(
        'SELECT settings FROM run_of_show_data WHERE event_id = $1',
        [eventId]
      );
      const existingSettings = existingRow.rows[0]?.settings || {};
      const already = existingSettings.preshow_show_day;
      if (
        already &&
        typeof already === 'object' &&
        already.confirmed === true &&
        already.key &&
        already.key === String(preshowShowDay.key || '')
      ) {
        // Already armed for this key — return current settings without rewrite
        return res.json({
          showMode:
            existingSettings.show_mode === 'in-show' || existingSettings.show_mode === 'rehearsal'
              ? existingSettings.show_mode
              : 'rehearsal',
          trackWasDurations: existingSettings.track_was_durations === true,
          rehearsalBaseline:
            existingSettings.rehearsal_baseline && typeof existingSettings.rehearsal_baseline === 'object'
              ? existingSettings.rehearsal_baseline
              : null,
          lockedStartTimes:
            existingSettings.locked_start_times && typeof existingSettings.locked_start_times === 'object'
              ? existingSettings.locked_start_times
              : null,
          preshowShowDay: already,
        });
      }
      updates.preshow_show_day = {
        confirmed: true,
        day: Number(preshowShowDay.day) || 1,
        key: String(preshowShowDay.key || ''),
        cueId: Number(preshowShowDay.cueId) || null,
        startHHMM: String(preshowShowDay.startHHMM || ''),
        confirmedAt: String(preshowShowDay.confirmedAt || new Date().toISOString()),
        confirmedBy: preshowShowDay.confirmedBy != null ? String(preshowShowDay.confirmedBy) : null,
        confirmedByName:
          preshowShowDay.confirmedByName != null ? String(preshowShowDay.confirmedByName) : null,
      };
    }
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        error:
          'Provide showMode, trackWasDurations, showCompletedHighlight, rehearsalBaseline, lockedStartTimes, preshowShowDay, autoRoll, and/or liveStartProjection',
      });
    }
    const result = await pool.query(
      `UPDATE run_of_show_data 
       SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb, updated_at = NOW()
       WHERE event_id = $1
       RETURNING *`,
      [eventId, JSON.stringify(updates)]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    const settings = result.rows[0].settings || {};
    const currentShowMode = (settings.show_mode === 'in-show' || settings.show_mode === 'rehearsal')
      ? settings.show_mode
      : 'rehearsal';
    // Keep tick-path cache aligned; leaving In-Show drops ran / OT so rehearsal stays clean.
    if (showMode === 'rehearsal' || showMode === 'in-show') {
      setEventShowModeCache(eventId, currentShowMode);
    }
    if (showMode === 'rehearsal') {
      await clearShowTrackingState(eventId);
      broadcastUpdate(eventId, 'overtimeUpdate', { event_id: eventId, cleared: true });
      broadcastUpdate(eventId, 'showStartOvertimeUpdate', {
        event_id: eventId,
        showStartOvertime: 0,
        cleared: true,
      });
    }
    const currentTrackWasDurations = settings.track_was_durations === true;
    const currentShowCompletedHighlight = settings.show_completed_highlight !== false;
    const currentBaseline =
      settings.rehearsal_baseline && typeof settings.rehearsal_baseline === 'object'
        ? settings.rehearsal_baseline
        : null;
    const currentLockedStartTimes =
      settings.locked_start_times && typeof settings.locked_start_times === 'object'
        ? settings.locked_start_times
        : null;
    const currentPreshowShowDay =
      settings.preshow_show_day && typeof settings.preshow_show_day === 'object'
        ? settings.preshow_show_day
        : null;
    const currentAutoRoll =
      settings.auto_roll && typeof settings.auto_roll === 'object' ? settings.auto_roll : null;
    const currentLiveStartProjection = settings.live_start_projection === true;
    // CRITICAL: Only include showMode in broadcast when we actually updated it.
    // When only trackWasDurations was sent, omit showMode so clients don't overwrite in-show with stale/default.
    const payload = { event_id: eventId, trackWasDurations: currentTrackWasDurations };
    if (showMode === 'rehearsal' || showMode === 'in-show') payload.showMode = currentShowMode;
    if (typeof showCompletedHighlight === 'boolean') {
      payload.showCompletedHighlight = currentShowCompletedHighlight;
    }
    if (rehearsalBaseline || clearRehearsalBaseline === true) {
      payload.rehearsalBaseline = currentBaseline;
    }
    if (lockedStartTimes || clearLockedStartTimes === true) {
      payload.lockedStartTimes = currentLockedStartTimes;
    }
    if (preshowShowDay || clearPreshowShowDay === true) {
      payload.preshowShowDay = currentPreshowShowDay;
    }
    if (autoRoll || clearAutoRoll === true) {
      payload.autoRoll = currentAutoRoll;
    }
    if (typeof liveStartProjection === 'boolean') {
      payload.liveStartProjection = currentLiveStartProjection;
    }
    broadcastUpdate(eventId, 'showModeUpdate', payload);
    res.json({
      showMode: currentShowMode,
      trackWasDurations: currentTrackWasDurations,
      showCompletedHighlight: currentShowCompletedHighlight,
      rehearsalBaseline: currentBaseline,
      lockedStartTimes: currentLockedStartTimes,
      preshowShowDay: currentPreshowShowDay,
      autoRoll: currentAutoRoll,
      liveStartProjection: currentLiveStartProjection,
    });
  } catch (error) {
    console.error('Error updating show mode:', error);
    res.status(500).json({ error: 'Failed to update show mode' });
  }
});

/**
 * Single-flight Pre-Show auto-start claim.
 * First client for a cue/start key wins; losers must not load+start (avoids multi-tab restarts).
 */
app.post('/api/show-mode/:eventId/preshow-auto-claim', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!UUID_RE.test(String(eventId))) {
      return res.status(400).json({ error: 'Invalid event id', won: false });
    }
    const key = String(req.body?.key || '').trim();
    const cueId = Number(req.body?.cueId);
    if (!key || !Number.isFinite(cueId)) {
      return res.status(400).json({ error: 'key and cueId required', won: false });
    }

    // Already running this cue → treat as lost claim (do not restart).
    const running = await pool.query(
      `SELECT item_id, started_at, is_running FROM active_timers
       WHERE event_id = $1
         AND is_running = true
         AND is_active IS NOT FALSE
         AND COALESCE(timer_state, '') <> 'stopped'
       LIMIT 1`,
      [eventId]
    );
    if (running.rows[0] && Number(running.rows[0].item_id) === cueId) {
      return res.json({
        won: false,
        reason: 'already_running',
        claim: null,
        startedAt: running.rows[0].started_at,
      });
    }

    const claim = {
      key,
      cueId,
      startHHMM: String(req.body?.startHHMM || ''),
      claimedAt: new Date().toISOString(),
      claimedBy: req.body?.claimedBy != null ? String(req.body.claimedBy) : null,
      claimedByName: req.body?.claimedByName != null ? String(req.body.claimedByName) : null,
    };

    // Atomic: only write if no claim exists for this key yet.
    const result = await pool.query(
      `UPDATE run_of_show_data
       SET settings = COALESCE(settings, '{}'::jsonb) || jsonb_build_object('preshow_auto_claim', $2::jsonb),
           updated_at = NOW()
       WHERE event_id = $1
         AND (
           settings->'preshow_auto_claim' IS NULL
           OR jsonb_typeof(settings->'preshow_auto_claim') = 'null'
           OR COALESCE(settings->'preshow_auto_claim'->>'key', '') <> $3
         )
       RETURNING settings->'preshow_auto_claim' AS claim`,
      [eventId, JSON.stringify(claim), key]
    );

    if (result.rows.length > 0) {
      console.log('🎬 PreShow auto-claim WON', { eventId, key, by: claim.claimedByName });
      return res.json({ won: true, reason: 'claimed', claim: result.rows[0].claim || claim });
    }

    const existing = await pool.query(
      `SELECT settings->'preshow_auto_claim' AS claim FROM run_of_show_data WHERE event_id = $1`,
      [eventId]
    );
    console.log('🎬 PreShow auto-claim LOST', {
      eventId,
      key,
      existing: existing.rows[0]?.claim,
    });
    return res.json({
      won: false,
      reason: 'already_claimed',
      claim: existing.rows[0]?.claim || null,
    });
  } catch (error) {
    console.error('Error claiming PreShow auto-start:', error);
    res.status(500).json({ error: 'Failed to claim PreShow auto-start', won: false });
  }
});

// Mic Manager assignments — stored in run_of_show_data.settings (mic_assignments / mic_assignment_changes)
app.get('/api/mic-assignments/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to this event.' });
    }
    const result = await pool.query(
      'SELECT settings FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );
    if (result.rows.length === 0) {
      return res.json({ assignments: {}, changes: [] });
    }
    const settings = result.rows[0].settings || {};
    const assignments =
      settings.mic_assignments && typeof settings.mic_assignments === 'object'
        ? settings.mic_assignments
        : {};
    const changes = Array.isArray(settings.mic_assignment_changes)
      ? settings.mic_assignment_changes
      : [];
    res.json({ assignments, changes });
  } catch (error) {
    console.error('Error fetching mic assignments:', error);
    res.status(500).json({ error: 'Failed to fetch mic assignments' });
  }
});

app.put('/api/mic-assignments/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to this event.' });
    }
    const body = req.body || {};
    if (!body.assignments || typeof body.assignments !== 'object' || Array.isArray(body.assignments)) {
      return res.status(400).json({ error: 'assignments object is required' });
    }
    const changes = Array.isArray(body.changes) ? body.changes.slice(0, 250) : [];
    const updates = {
      mic_assignments: body.assignments,
      mic_assignment_changes: changes,
    };
    const result = await pool.query(
      `UPDATE run_of_show_data
       SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb, updated_at = NOW()
       WHERE event_id = $1
       RETURNING settings`,
      [eventId, JSON.stringify(updates)]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    const settings = result.rows[0].settings || {};
    const payload = {
      event_id: eventId,
      assignments: settings.mic_assignments || {},
      changes: Array.isArray(settings.mic_assignment_changes) ? settings.mic_assignment_changes : [],
    };
    broadcastUpdate(eventId, 'micAssignmentsUpdate', payload);
    res.json({
      assignments: payload.assignments,
      changes: payload.changes,
    });
  } catch (error) {
    console.error('Error saving mic assignments:', error);
    res.status(500).json({ error: 'Failed to save mic assignments' });
  }
});

// Run of Show Data endpoints
app.get('/api/run-of-show-data/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to this event.' });
    }
    const result = await pool.query(
      'SELECT * FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const row = result.rows[0];
    try {
      const indentedResult = await pool.query(
        'SELECT item_id FROM indented_cues WHERE event_id = $1',
        [eventId]
      );
      const indentedIds = new Set(
        indentedResult.rows.map((r) => String(r.item_id))
      );
      if (indentedIds.size > 0 && row.schedule_items) {
        let items =
          typeof row.schedule_items === 'string'
            ? JSON.parse(row.schedule_items)
            : row.schedule_items;
        if (Array.isArray(items)) {
          items = items.map((item) => ({
            ...item,
            isIndented: !!(item.isIndented || indentedIds.has(String(item.id))),
          }));
          row.schedule_items =
            typeof result.rows[0].schedule_items === 'string'
              ? JSON.stringify(items)
              : items;
        }
      }
    } catch (indentErr) {
      console.warn('Could not merge indented_cues into schedule_items:', indentErr.message);
    }

    try {
      const mergedVog = await mergeVogScriptsIntoScheduleItems(pool, eventId, row.schedule_items);
      row.schedule_items =
        typeof result.rows[0].schedule_items === 'string'
          ? JSON.stringify(mergedVog)
          : mergedVog;
    } catch (vogErr) {
      console.warn('Could not merge event_vog_scripts into schedule_items:', vogErr.message);
    }

    res.json(row);
  } catch (error) {
    console.error('Error fetching run of show data:', error);
    res.status(500).json({ error: 'Failed to fetch run of show data' });
  }
});

function canWriteCueRecording(auth) {
  if (!auth) return false;
  // Creative is read-only on ROS; everyone else with event access may toggle REC
  // (Comms page + main Run of Show editors/operators).
  if (isCreativeOnlyAuth(auth)) return false;
  return true;
}

const SCHEDULE_CHECKBOX_FIELDS = [
  'hasPPT',
  'hasQA',
  'hasPoll',
  'needsRecording',
  'recordingSource',
  'mittiWatch',
  'avWatch',
  'dsmEnabled',
  'isPublic',
];

function checkboxStampMap(item) {
  const raw = item?.checkboxStamps && typeof item.checkboxStamps === 'object' ? item.checkboxStamps : {};
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) out[key] = n;
  }
  const recAt = Number(item?.recordingUpdatedAt ?? item?.recording_updated_at ?? 0);
  if (Number.isFinite(recAt) && recAt > (out.needsRecording || 0)) {
    out.needsRecording = recAt;
    out.recordingSource = Math.max(out.recordingSource || 0, recAt);
  }
  return out;
}

function stampScheduleCheckboxes(item, fields, at) {
  const checkboxStamps = { ...checkboxStampMap(item) };
  for (const field of fields) checkboxStamps[field] = at;
  const next = { ...item, checkboxStamps };
  if (fields.includes('needsRecording')) next.recordingUpdatedAt = at;
  return next;
}

function mergeNewerCheckboxFields(incoming, existing) {
  if (!incoming) return existing;
  if (!existing) return incoming;
  const inStamps = checkboxStampMap(incoming);
  const exStamps = checkboxStampMap(existing);
  const next = { ...incoming };
  const checkboxStamps = { ...exStamps, ...inStamps };
  for (const field of SCHEDULE_CHECKBOX_FIELDS) {
    const inAt = inStamps[field] || 0;
    const exAt = exStamps[field] || 0;
    if (exAt > inAt) {
      next[field] = existing[field];
      checkboxStamps[field] = exAt;
    }
  }
  next.checkboxStamps = checkboxStamps;
  if (checkboxStamps.needsRecording) next.recordingUpdatedAt = checkboxStamps.needsRecording;
  return next;
}

function applyNewerCheckboxFields(incomingItems, existingItems) {
  if (!Array.isArray(incomingItems) || !Array.isArray(existingItems) || existingItems.length === 0) {
    return incomingItems;
  }
  const existingById = new Map(existingItems.map((item) => [Number(item.id), item]));
  return incomingItems.map((item) => mergeNewerCheckboxFields(item, existingById.get(Number(item.id))));
}

function isCommsOnlyAuth(auth) {
  if (!auth) return false;
  if (auth.isAdmin || auth.isEventManager || auth.isBtsCrew) return false;
  return auth.isComms === true;
}

function isCreativeOnlyAuth(auth) {
  if (!auth) return false;
  if (auth.isAdmin || auth.isEventManager || auth.isBtsCrew) return false;
  return auth.isCreative === true;
}

function canAccessCreativeAuth(auth) {
  if (!auth) return false;
  return !!(auth.isAdmin || auth.isEventManager || auth.isBtsCrew || auth.isCreative);
}

async function persistScheduleItemsPatch(eventId, nextItems, { userId, userName, userRole }) {
  const result = await pool.query(
    `UPDATE run_of_show_data SET
       schedule_items = $1,
       last_modified_by = $2,
       last_modified_by_name = $3,
       last_modified_by_role = $4,
       last_change_at = NOW(),
       updated_at = NOW(),
       version = COALESCE(version, 1) + 1
     WHERE event_id = $5
     RETURNING *`,
    [JSON.stringify(nextItems), userId || null, userName || 'Editor', userRole || 'EDITOR', eventId]
  );
  const savedData = result.rows[0];
  await regenerateUpstashCache(eventId, savedData);
  broadcastUpdate(eventId, 'runOfShowDataUpdated', savedData);
  return savedData;
}

function parseScheduleItemsJson(raw) {
  let items = raw;
  if (typeof items === 'string') {
    try {
      items = JSON.parse(items);
    } catch {
      items = [];
    }
  }
  return Array.isArray(items) ? items : [];
}

// PPT / Q&A / Public / REC — immediate single-row write so a later stale full-row save cannot drop the check.
app.patch('/api/run-of-show-data/:eventId/schedule-checkboxes', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    if (!canWriteCueRecording(req.auth)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const body = req.body || {};
    const id = Number(body.item_id ?? body.itemId ?? body.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'item_id is required' });
    }
    const patch = {};
    const fields = [];
    if (typeof body.hasPPT === 'boolean') {
      patch.hasPPT = body.hasPPT;
      fields.push('hasPPT');
    }
    if (typeof body.hasQA === 'boolean') {
      patch.hasQA = body.hasQA;
      fields.push('hasQA');
    }
    if (typeof body.hasPoll === 'boolean') {
      patch.hasPoll = body.hasPoll;
      fields.push('hasPoll');
    }
    if (typeof body.isPublic === 'boolean') {
      patch.isPublic = body.isPublic;
      fields.push('isPublic');
    }
    const recFlag = body.needs_recording ?? body.needsRecording;
    if (typeof recFlag === 'boolean') {
      patch.needsRecording = recFlag;
      fields.push('needsRecording');
      const markSource =
        body.source === 'comms' || body.recording_source === 'comms' || req.auth?.isComms === true
          ? 'comms'
          : 'ros';
      patch.recordingSource = recFlag ? markSource : null;
      fields.push('recordingSource');
    }
    if (fields.length === 0) {
      return res.status(400).json({ error: 'No checkbox fields provided' });
    }

    const existing = await pool.query('SELECT * FROM run_of_show_data WHERE event_id = $1', [eventId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    const items = parseScheduleItemsJson(existing.rows[0].schedule_items);
    const stampedAt = Date.now();
    let found = false;
    const nextItems = items.map((item) => {
      if (Number(item.id) !== id) return item;
      found = true;
      return stampScheduleCheckboxes({ ...item, ...patch }, fields, stampedAt);
    });
    if (!found) {
      return res.status(404).json({ error: 'Cue not found' });
    }

    const savedData = await persistScheduleItemsPatch(eventId, nextItems, {
      userId: req.auth?.userId,
      userName: req.auth?.fullName || req.auth?.email || 'Editor',
      userRole:
        patch.recordingSource === 'comms' ? 'COMMS' : (req.auth?.role || 'EDITOR'),
    });
    res.json(savedData);
  } catch (error) {
    console.error('Error updating schedule checkboxes:', error);
    res.status(500).json({ error: 'Failed to update schedule checkboxes' });
  }
});

app.patch('/api/run-of-show-data/:eventId/recording', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    if (!canWriteCueRecording(req.auth)) {
      return res.status(403).json({
        error: 'Only Comms, event managers, and administrators can mark cues for recording.',
      });
    }
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const body = req.body || {};
    const updates = [];
    if (Array.isArray(body.items)) {
      for (const row of body.items) {
        const id = Number(row?.id ?? row?.item_id);
        if (!Number.isFinite(id)) continue;
        updates.push({
          id,
          needsRecording: row.needsRecording === true || row.needs_recording === true,
        });
      }
    } else {
      const id = Number(body.item_id ?? body.itemId ?? body.id);
      if (!Number.isFinite(id)) {
        return res.status(400).json({ error: 'item_id is required' });
      }
      const flag = body.needs_recording ?? body.needsRecording;
      if (typeof flag !== 'boolean') {
        return res.status(400).json({ error: 'needs_recording must be a boolean' });
      }
      updates.push({ id, needsRecording: flag });
    }
    if (updates.length === 0) {
      return res.status(400).json({ error: 'No recording updates provided' });
    }

    const existing = await pool.query('SELECT * FROM run_of_show_data WHERE event_id = $1', [eventId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    const currentRow = existing.rows[0];
    let items = currentRow.schedule_items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    if (!Array.isArray(items)) items = [];

    const byId = new Map(updates.map((u) => [u.id, u.needsRecording]));
    const markSource =
      body.source === 'comms' || body.recording_source === 'comms' || req.auth?.isComms === true
        ? 'comms'
        : 'ros';
    const stampedAt = Date.now();
    const nextItems = items.map((item) => {
      const id = Number(item.id);
      if (!byId.has(id)) return item;
      const needsRecording = byId.get(id);
      return stampScheduleCheckboxes(
        {
          ...item,
          needsRecording,
          recordingSource: needsRecording ? markSource : null,
        },
        ['needsRecording', 'recordingSource'],
        stampedAt
      );
    });

    const result = await pool.query(
      `UPDATE run_of_show_data SET
         schedule_items = $1,
         last_modified_by = $2,
         last_modified_by_name = $3,
         last_modified_by_role = $4,
         last_change_at = NOW(),
         updated_at = NOW(),
         version = COALESCE(version, 1) + 1
       WHERE event_id = $5
       RETURNING *`,
      [
        JSON.stringify(nextItems),
        req.auth?.userId || null,
        req.auth?.fullName || req.auth?.email || 'Comms',
        markSource === 'comms' ? 'COMMS' : (req.auth?.role || 'EDITOR'),
        eventId,
      ]
    );
    const savedData = result.rows[0];
    await regenerateUpstashCache(eventId, savedData);
    broadcastUpdate(eventId, 'runOfShowDataUpdated', savedData);
    res.json(savedData);
  } catch (error) {
    console.error('Error updating cue recording flags:', error);
    res.status(500).json({ error: 'Failed to update recording flags' });
  }
});

// One rundown row is the next Mitti play. Checking a row clears every other row.
app.patch('/api/run-of-show-data/:eventId/mitti-watch', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const body = req.body || {};
    const clearAll = body.clear_all === true || body.clearAll === true;
    const itemId = Number(body.item_id ?? body.itemId ?? body.id);
    if (!clearAll && !Number.isFinite(itemId)) {
      return res.status(400).json({ error: 'item_id is required' });
    }
    const enabled =
      !clearAll && (body.enabled === true || body.mitti_watch === true || body.mittiWatch === true);

    const existing = await pool.query('SELECT * FROM run_of_show_data WHERE event_id = $1', [eventId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    let items = existing.rows[0].schedule_items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    if (!Array.isArray(items)) items = [];

    let found = clearAll;
    const stampedAt = Date.now();
    const nextItems = items.map((item) => {
      const id = Number(item.id);
      if (clearAll) return stampScheduleCheckboxes({ ...item, mittiWatch: false }, ['mittiWatch'], stampedAt);
      if (enabled) {
        const on = id === itemId;
        if (on) found = true;
        const nextValue = on;
        if (!!item.mittiWatch === nextValue) return item;
        return stampScheduleCheckboxes({ ...item, mittiWatch: nextValue }, ['mittiWatch'], stampedAt);
      }
      if (id === itemId) {
        found = true;
        return stampScheduleCheckboxes({ ...item, mittiWatch: false }, ['mittiWatch'], stampedAt);
      }
      return item;
    });
    if (!found) return res.status(404).json({ error: 'Cue not found' });

    const result = await pool.query(
      `UPDATE run_of_show_data SET
         schedule_items = $1,
         last_change_at = NOW(),
         updated_at = NOW(),
         version = COALESCE(version, 1) + 1
       WHERE event_id = $2
       RETURNING *`,
      [JSON.stringify(nextItems), eventId]
    );
    const savedData = result.rows[0];
    await regenerateUpstashCache(eventId, savedData);
    broadcastUpdate(eventId, 'runOfShowDataUpdated', savedData);
    const watched = nextItems.find((item) => item.mittiWatch === true) || null;
    res.json({
      success: true,
      item_id: itemId,
      enabled: enabled && !!watched && Number(watched.id) === itemId,
      mitti_watch_item_id: watched ? Number(watched.id) : null,
      schedule_items: savedData.schedule_items,
      version: savedData.version,
    });
  } catch (error) {
    console.error('Error updating Mitti watch cue:', error);
    res.status(500).json({ error: 'Failed to update Mitti watch cue' });
  }
});

app.patch('/api/run-of-show-data/:eventId/mitti-watch-column', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const enabled = req.body?.enabled === true;
    const result = await pool.query(
      `UPDATE run_of_show_data
       SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb, updated_at = NOW()
       WHERE event_id = $1
       RETURNING settings`,
      [eventId, JSON.stringify({ mittiWatchColumn: enabled })]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    broadcastUpdate(eventId, 'mittiWatchColumnUpdate', { event_id: eventId, enabled });
    res.json({ enabled });
  } catch (error) {
    console.error('Error updating Mitti watch column:', error);
    res.status(500).json({ error: 'Failed to update Mitti watch column' });
  }
});

// One rundown row is the next AV-Playout play. Checking a row clears every other AV row.
app.patch('/api/run-of-show-data/:eventId/av-watch', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const body = req.body || {};
    const clearAll = body.clear_all === true || body.clearAll === true;
    const itemId = Number(body.item_id ?? body.itemId ?? body.id);
    if (!clearAll && !Number.isFinite(itemId)) {
      return res.status(400).json({ error: 'item_id is required' });
    }
    const enabled =
      !clearAll && (body.enabled === true || body.av_watch === true || body.avWatch === true);

    const existing = await pool.query('SELECT * FROM run_of_show_data WHERE event_id = $1', [eventId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    let items = existing.rows[0].schedule_items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    if (!Array.isArray(items)) items = [];

    let found = clearAll;
    const stampedAt = Date.now();
    const nextItems = items.map((item) => {
      const id = Number(item.id);
      if (clearAll) return stampScheduleCheckboxes({ ...item, avWatch: false }, ['avWatch'], stampedAt);
      if (enabled) {
        const on = id === itemId;
        if (on) found = true;
        const nextValue = on;
        if (!!item.avWatch === nextValue) return item;
        return stampScheduleCheckboxes({ ...item, avWatch: nextValue }, ['avWatch'], stampedAt);
      }
      if (id === itemId) {
        found = true;
        return stampScheduleCheckboxes({ ...item, avWatch: false }, ['avWatch'], stampedAt);
      }
      return item;
    });
    if (!found) return res.status(404).json({ error: 'Cue not found' });

    const result = await pool.query(
      `UPDATE run_of_show_data SET
         schedule_items = $1,
         last_change_at = NOW(),
         updated_at = NOW(),
         version = COALESCE(version, 1) + 1
       WHERE event_id = $2
       RETURNING *`,
      [JSON.stringify(nextItems), eventId]
    );
    const savedData = result.rows[0];
    await regenerateUpstashCache(eventId, savedData);
    broadcastUpdate(eventId, 'runOfShowDataUpdated', savedData);
    const watched = nextItems.find((item) => item.avWatch === true) || null;
    res.json({
      success: true,
      item_id: itemId,
      enabled: enabled && !!watched && Number(watched.id) === itemId,
      av_watch_item_id: watched ? Number(watched.id) : null,
      schedule_items: savedData.schedule_items,
      version: savedData.version,
    });
  } catch (error) {
    console.error('Error updating AV watch cue:', error);
    res.status(500).json({ error: 'Failed to update AV watch cue' });
  }
});

app.patch('/api/run-of-show-data/:eventId/av-watch-column', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const enabled = req.body?.enabled === true;
    const result = await pool.query(
      `UPDATE run_of_show_data
       SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb, updated_at = NOW()
       WHERE event_id = $1
       RETURNING settings`,
      [eventId, JSON.stringify({ avWatchColumn: enabled })]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    broadcastUpdate(eventId, 'avWatchColumnUpdate', { event_id: eventId, enabled });
    res.json({ enabled });
  } catch (error) {
    console.error('Error updating AV watch column:', error);
    res.status(500).json({ error: 'Failed to update AV watch column' });
  }
});

// Per-row DSM: enable + mode (Full / LED / VID / PPT). Multiple rows may be enabled.
app.patch('/api/run-of-show-data/:eventId/dsm-cue', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const body = req.body || {};
    const itemId = Number(body.item_id ?? body.itemId ?? body.id);
    if (!Number.isFinite(itemId)) {
      return res.status(400).json({ error: 'item_id is required' });
    }

    const existing = await pool.query('SELECT * FROM run_of_show_data WHERE event_id = $1', [eventId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    let items = existing.rows[0].schedule_items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    if (!Array.isArray(items)) items = [];

    let found = false;
    const stampedAt = Date.now();
    const hasEnabled =
      body.enabled !== undefined ||
      body.dsm_enabled !== undefined ||
      body.dsmEnabled !== undefined;
    const hasMode = body.mode !== undefined || body.dsm_mode !== undefined || body.dsmMode !== undefined;
    const hasManual =
      body.mode_manual !== undefined ||
      body.dsm_mode_manual !== undefined ||
      body.dsmModeManual !== undefined;

    const nextItems = items.map((item) => {
      if (Number(item.id) !== itemId) return item;
      found = true;
      let next = { ...item };
      const stampFields = [];
      if (hasEnabled) {
        next.dsmEnabled =
          body.enabled === true || body.dsm_enabled === true || body.dsmEnabled === true;
        stampFields.push('dsmEnabled');
      }
      if (hasMode) {
        next.dsmMode = normalizeDsmLayoutMode(body.mode ?? body.dsm_mode ?? body.dsmMode);
      }
      if (hasManual) {
        next.dsmModeManual =
          body.mode_manual === true ||
          body.dsm_mode_manual === true ||
          body.dsmModeManual === true;
      }
      if (!next.dsmMode) {
        next.dsmMode = suggestedDsmLayoutMode(next);
      }
      if (stampFields.length) {
        next = stampScheduleCheckboxes(next, stampFields, stampedAt);
      }
      return next;
    });
    if (!found) return res.status(404).json({ error: 'Cue not found' });

    const result = await pool.query(
      `UPDATE run_of_show_data SET
         schedule_items = $1,
         last_change_at = NOW(),
         updated_at = NOW(),
         version = COALESCE(version, 1) + 1
       WHERE event_id = $2
       RETURNING *`,
      [JSON.stringify(nextItems), eventId]
    );
    const savedData = result.rows[0];
    await regenerateUpstashCache(eventId, savedData);
    broadcastUpdate(eventId, 'runOfShowDataUpdated', savedData);
    const row = nextItems.find((item) => Number(item.id) === itemId);
    res.json({
      success: true,
      item_id: itemId,
      enabled: row?.dsmEnabled === true,
      mode: normalizeDsmLayoutMode(row?.dsmMode),
      mode_manual: row?.dsmModeManual === true,
      schedule_items: savedData.schedule_items,
      version: savedData.version,
    });
  } catch (error) {
    console.error('Error updating DSM cue:', error);
    res.status(500).json({ error: 'Failed to update DSM cue' });
  }
});

app.patch('/api/run-of-show-data/:eventId/dsm-column', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const enabled = req.body?.enabled === true;
    const result = await pool.query(
      `UPDATE run_of_show_data
       SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb, updated_at = NOW()
       WHERE event_id = $1
       RETURNING settings`,
      [eventId, JSON.stringify({ dsmColumn: enabled })]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    broadcastUpdate(eventId, 'dsmColumnUpdate', { event_id: eventId, enabled });
    res.json({ enabled });
  } catch (error) {
    console.error('Error updating DSM column:', error);
    res.status(500).json({ error: 'Failed to update DSM column' });
  }
});

// Lower Thirds XML endpoint
app.get('/api/lower-thirds.xml', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    
    if (!eventId) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send('<?xml version="1.0" encoding="UTF-8"?><error>Event ID is required</error>');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send(`<?xml version="1.0" encoding="UTF-8"?><error>${escapeXmlText(dayParsed.error)}</error>`);
    }

    const result = await pool.query(
      'SELECT * FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );

    const runOfShowData = result.rows[0];
    const allItems = runOfShowData?.schedule_items || [];
    const scheduleItems = filterScheduleItemsByDay(allItems, dayParsed.day);
    const fullXML = buildLowerThirdsXml(eventId, scheduleItems);

    await setUpstashCache(feedCacheKey('lower-thirds-xml', eventId, dayParsed.day), fullXML, 3600);
    
    res.set({
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    res.send(fullXML);
  } catch (error) {
    console.error('Error in lower-thirds.xml:', error);
    res.set('Content-Type', 'application/xml');
    res.status(500).send('<?xml version="1.0" encoding="UTF-8"?><error>Internal server error</error>');
  }
});

// ========================================
// UPSTASH CACHED ENDPOINTS
// These endpoints read from Upstash cache for fast, low-cost access
// Perfect for Singular.Live, vMix, and other graphics platforms
// ========================================

// Upstash-cached Lower Thirds XML - for Singular.Live
app.get('/api/cache/lower-thirds.xml', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    console.log('🔄 CACHE REQUEST: Lower Thirds XML for event:', eventId, 'day:', dayParsed.day);
    
    if (!eventId) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send('<?xml version="1.0" encoding="UTF-8"?><error>Event ID is required</error>');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send(`<?xml version="1.0" encoding="UTF-8"?><error>${escapeXmlText(dayParsed.error)}</error>`);
    }
    
    if (!UPSTASH_URL || !UPSTASH_TOKEN) {
      console.log('❌ Upstash not configured!');
      return res.status(503).send('<?xml version="1.0" encoding="UTF-8"?><error>Cache service not configured</error>');
    }
    
    console.log('📦 Reading from Upstash cache (NOT Neon database)');
    const response = await fetch(getUpstashCacheUrl(feedCacheKey('lower-thirds-xml', eventId, dayParsed.day)), {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${UPSTASH_TOKEN}` }
    });
    
    if (response.ok) {
      const data = await response.json();
      if (data.result) {
        const xmlContent = decodeURIComponent(data.result);
        console.log('✅ CACHE HIT: Serving from Upstash (zero Neon queries!)');
        res.set('Content-Type', 'application/xml; charset=utf-8');
        return res.send(xmlContent);
      }
    }
    
    console.log('❌ CACHE MISS: Data not in Upstash yet');
    res.set('Content-Type', 'application/xml');
    res.status(404).send('<?xml version="1.0" encoding="UTF-8"?><error>Data not yet cached. Please update your schedule first.</error>');
    
  } catch (error) {
    console.error('❌ Upstash read error:', error);
    res.set('Content-Type', 'application/xml');
    res.status(500).send('<?xml version="1.0" encoding="UTF-8"?><error>Cache read error</error>');
  }
});

// Upstash-cached Lower Thirds CSV - for vMix, Singular.Live
app.get('/api/cache/lower-thirds.csv', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    console.log('🔄 CACHE REQUEST: Lower Thirds CSV for event:', eventId, 'day:', dayParsed.day);
    
    if (!eventId) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send('Error,Event ID is required');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send(`Error,${dayParsed.error}`);
    }
    
    if (!UPSTASH_URL || !UPSTASH_TOKEN) {
      console.log('❌ Upstash not configured!');
      return res.status(503).send('Error,Cache service not configured');
    }
    
    console.log('📦 Reading from Upstash cache (NOT Neon database)');
    const response = await fetch(getUpstashCacheUrl(feedCacheKey('lower-thirds-csv', eventId, dayParsed.day)), {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${UPSTASH_TOKEN}` }
    });
    
    if (response.ok) {
      const data = await response.json();
      if (data.result) {
        const csvContent = decodeURIComponent(data.result);
        console.log('✅ CACHE HIT: Serving from Upstash (zero Neon queries!)');
        res.set('Content-Type', 'text/csv; charset=utf-8');
        return res.send(csvContent);
      }
    }
    
    // If not in cache, return error
    console.log('❌ CACHE MISS: Data not in Upstash yet');
    res.set('Content-Type', 'text/csv');
    res.status(404).send('Error,Data not yet cached. Please update your schedule first.');
    
  } catch (error) {
    console.error('❌ Upstash read error:', error);
    res.set('Content-Type', 'text/csv');
    res.status(500).send('Error,Cache read error');
  }
});

// Upstash-cached Schedule XML
app.get('/api/cache/schedule.xml', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    console.log('🔄 CACHE REQUEST: Schedule XML for event:', eventId, 'day:', dayParsed.day);
    
    if (!eventId) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send('<?xml version="1.0" encoding="UTF-8"?><error>Event ID is required</error>');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send(`<?xml version="1.0" encoding="UTF-8"?><error>${escapeXmlText(dayParsed.error)}</error>`);
    }
    
    if (!UPSTASH_URL || !UPSTASH_TOKEN) {
      console.log('❌ Upstash not configured!');
      return res.status(503).send('<?xml version="1.0" encoding="UTF-8"?><error>Cache service not configured</error>');
    }
    
    console.log('📦 Reading from Upstash cache (NOT Neon database)');
    const response = await fetch(getUpstashCacheUrl(feedCacheKey('schedule-xml', eventId, dayParsed.day)), {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${UPSTASH_TOKEN}` }
    });
    
    if (response.ok) {
      const data = await response.json();
      if (data.result) {
        const xmlContent = decodeURIComponent(data.result);
        console.log('✅ CACHE HIT: Serving Schedule XML from Upstash (zero Neon queries!)');
        res.set('Content-Type', 'application/xml; charset=utf-8');
        return res.send(xmlContent);
      }
    }
    
    console.log('❌ CACHE MISS: Data not in Upstash yet');
    res.set('Content-Type', 'application/xml');
    res.status(404).send('<?xml version="1.0" encoding="UTF-8"?><error>Data not yet cached. Please update your schedule first.</error>');
    
  } catch (error) {
    console.error('❌ Upstash read error:', error);
    res.set('Content-Type', 'application/xml');
    res.status(500).send('<?xml version="1.0" encoding="UTF-8"?><error>Cache read error</error>');
  }
});

// Upstash-cached Schedule CSV
app.get('/api/cache/schedule.csv', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    console.log('🔄 CACHE REQUEST: Schedule CSV for event:', eventId, 'day:', dayParsed.day);
    
    if (!eventId) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send('Error,Event ID is required');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send(`Error,${dayParsed.error}`);
    }
    
    if (!UPSTASH_URL || !UPSTASH_TOKEN) {
      console.log('❌ Upstash not configured!');
      return res.status(503).send('Error,Cache service not configured');
    }
    
    console.log('📦 Reading from Upstash cache (NOT Neon database)');
    const response = await fetch(getUpstashCacheUrl(feedCacheKey('schedule-csv', eventId, dayParsed.day)), {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${UPSTASH_TOKEN}` }
    });
    
    if (response.ok) {
      const data = await response.json();
      if (data.result) {
        const csvContent = decodeURIComponent(data.result);
        console.log('✅ CACHE HIT: Serving Schedule CSV from Upstash (zero Neon queries!)');
        res.set('Content-Type', 'text/csv; charset=utf-8');
        return res.send(csvContent);
      }
    }
    
    console.log('❌ CACHE MISS: Data not in Upstash yet');
    res.set('Content-Type', 'text/csv');
    res.status(404).send('Error,Data not yet cached. Please update your schedule first.');
    
  } catch (error) {
    console.error('❌ Upstash read error:', error);
    res.set('Content-Type', 'text/csv');
    res.status(500).send('Error,Cache read error');
  }
});

// Upstash-cached Custom Columns XML
app.get('/api/cache/custom-columns.xml', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    console.log('🔄 CACHE REQUEST: Custom Columns XML for event:', eventId, 'day:', dayParsed.day);
    
    if (!eventId) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send('<?xml version="1.0" encoding="UTF-8"?><error>Event ID is required</error>');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send(`<?xml version="1.0" encoding="UTF-8"?><error>${escapeXmlText(dayParsed.error)}</error>`);
    }
    
    if (!UPSTASH_URL || !UPSTASH_TOKEN) {
      console.log('❌ Upstash not configured!');
      return res.status(503).send('<?xml version="1.0" encoding="UTF-8"?><error>Cache service not configured</error>');
    }
    
    console.log('📦 Reading from Upstash cache (NOT Neon database)');
    const response = await fetch(getUpstashCacheUrl(feedCacheKey('custom-columns-xml', eventId, dayParsed.day)), {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${UPSTASH_TOKEN}` }
    });
    
    if (response.ok) {
      const data = await response.json();
      if (data.result) {
        const xmlContent = decodeURIComponent(data.result);
        console.log('✅ CACHE HIT: Serving Custom Columns XML from Upstash (zero Neon queries!)');
        res.set('Content-Type', 'application/xml; charset=utf-8');
        return res.send(xmlContent);
      }
    }
    
    console.log('❌ CACHE MISS: Data not in Upstash yet');
    res.set('Content-Type', 'application/xml');
    res.status(404).send('<?xml version="1.0" encoding="UTF-8"?><error>Data not yet cached. Please update your schedule first.</error>');
    
  } catch (error) {
    console.error('❌ Upstash read error:', error);
    res.set('Content-Type', 'application/xml');
    res.status(500).send('<?xml version="1.0" encoding="UTF-8"?><error>Cache read error</error>');
  }
});

// Upstash-cached Custom Columns CSV
app.get('/api/cache/custom-columns.csv', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    console.log('🔄 CACHE REQUEST: Custom Columns CSV for event:', eventId, 'day:', dayParsed.day);
    
    if (!eventId) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send('Error,Event ID is required');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send(`Error,${dayParsed.error}`);
    }
    
    if (!UPSTASH_URL || !UPSTASH_TOKEN) {
      console.log('❌ Upstash not configured!');
      return res.status(503).send('Error,Cache service not configured');
    }
    
    console.log('📦 Reading from Upstash cache (NOT Neon database)');
    const response = await fetch(getUpstashCacheUrl(feedCacheKey('custom-columns-csv', eventId, dayParsed.day)), {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${UPSTASH_TOKEN}` }
    });
    
    if (response.ok) {
      const data = await response.json();
      if (data.result) {
        const csvContent = decodeURIComponent(data.result);
        console.log('✅ CACHE HIT: Serving Custom Columns CSV from Upstash (zero Neon queries!)');
        res.set('Content-Type', 'text/csv; charset=utf-8');
        return res.send(csvContent);
      }
    }
    
    console.log('❌ CACHE MISS: Data not in Upstash yet');
    res.set('Content-Type', 'text/csv');
    res.status(404).send('Error,Data not yet cached. Please update your schedule first.');
    
  } catch (error) {
    console.error('❌ Upstash read error:', error);
    res.set('Content-Type', 'text/csv');
    res.status(500).send('Error,Cache read error');
  }
});

// Lower Thirds CSV endpoint
app.get('/api/lower-thirds.csv', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    
    if (!eventId) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send('Error,Event ID is required');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send(`Error,${dayParsed.error}`);
    }

    const result = await pool.query(
      'SELECT * FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );

    const runOfShowData = result.rows[0];

    if (!runOfShowData || !runOfShowData.schedule_items) {
      res.set('Content-Type', 'text/csv');
      return res.send('Row,Cue,Program,Segment Name,Speaker 1 Name,Speaker 1 Title/Org,Speaker 1 Photo,Speaker 2 Name,Speaker 2 Title/Org,Speaker 2 Photo,Speaker 3 Name,Speaker 3 Title/Org,Speaker 3 Photo,Speaker 4 Name,Speaker 4 Title/Org,Speaker 4 Photo,Speaker 5 Name,Speaker 5 Title/Org,Speaker 5 Photo,Speaker 6 Name,Speaker 6 Title/Org,Speaker 6 Photo,Speaker 7 Name,Speaker 7 Title/Org,Speaker 7 Photo\n');
    }

    const scheduleItems = filterScheduleItemsByDay(runOfShowData.schedule_items, dayParsed.day);
    const csv = buildLowerThirdsCsv(scheduleItems);

    await setUpstashCache(feedCacheKey('lower-thirds-csv', eventId, dayParsed.day), csv, 3600);
    
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    res.send(csv);
  } catch (error) {
    console.error('Error in lower-thirds.csv:', error);
    res.set('Content-Type', 'text/csv');
    res.status(500).send('Error,Internal server error');
  }
});

// Live Schedule XML (Neon) — also refreshes Upstash cache
app.get('/api/schedule.xml', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    if (!eventId) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send('<?xml version="1.0" encoding="UTF-8"?><error>Event ID is required</error>');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send(`<?xml version="1.0" encoding="UTF-8"?><error>${escapeXmlText(dayParsed.error)}</error>`);
    }

    const result = await pool.query(
      'SELECT * FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );
    const allItems = result.rows[0]?.schedule_items || [];
    const scheduleItems = filterScheduleItemsByDay(allItems, dayParsed.day);
    const fullXML = buildScheduleXml(eventId, scheduleItems);
    await setUpstashCache(feedCacheKey('schedule-xml', eventId, dayParsed.day), fullXML, 3600);

    res.set({
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    res.send(fullXML);
  } catch (error) {
    console.error('Error in schedule.xml:', error);
    res.set('Content-Type', 'application/xml');
    res.status(500).send('<?xml version="1.0" encoding="UTF-8"?><error>Internal server error</error>');
  }
});

app.get('/api/schedule.csv', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    if (!eventId) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send('Error,Event ID is required');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send(`Error,${dayParsed.error}`);
    }

    const result = await pool.query(
      'SELECT * FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );
    const allItems = result.rows[0]?.schedule_items || [];
    const scheduleItems = filterScheduleItemsByDay(allItems, dayParsed.day);
    const csv = buildScheduleCsv(scheduleItems);
    await setUpstashCache(feedCacheKey('schedule-csv', eventId, dayParsed.day), csv, 3600);

    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    res.send(csv);
  } catch (error) {
    console.error('Error in schedule.csv:', error);
    res.set('Content-Type', 'text/csv');
    res.status(500).send('Error,Internal server error');
  }
});

// Live Custom Columns XML/CSV (Neon) — also refreshes Upstash cache
app.get('/api/custom-columns.xml', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    if (!eventId) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send('<?xml version="1.0" encoding="UTF-8"?><error>Event ID is required</error>');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'application/xml');
      return res.status(400).send(`<?xml version="1.0" encoding="UTF-8"?><error>${escapeXmlText(dayParsed.error)}</error>`);
    }

    const result = await pool.query(
      'SELECT * FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );
    const row = result.rows[0];
    const allItems = row?.schedule_items || [];
    const scheduleItems = filterScheduleItemsByDay(allItems, dayParsed.day);
    const customColumns = row?.custom_columns || {};
    const fullXML =
      buildCustomColumnsXml(eventId, scheduleItems, customColumns) ||
      `<?xml version="1.0" encoding="UTF-8"?>
<data>
  <timestamp>${new Date().toISOString()}</timestamp>
  <event_id>${escapeXmlText(eventId)}</event_id>
  <custom_columns>
  </custom_columns>
</data>`;

    if (Object.keys(customColumns).length > 0) {
      await setUpstashCache(feedCacheKey('custom-columns-xml', eventId, dayParsed.day), fullXML, 3600);
    }

    res.set({
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    res.send(fullXML);
  } catch (error) {
    console.error('Error in custom-columns.xml:', error);
    res.set('Content-Type', 'application/xml');
    res.status(500).send('<?xml version="1.0" encoding="UTF-8"?><error>Internal server error</error>');
  }
});

app.get('/api/custom-columns.csv', async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const dayParsed = parseDayQuery(req.query.day);
    if (!eventId) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send('Error,Event ID is required');
    }
    if (!dayParsed.ok) {
      res.set('Content-Type', 'text/csv');
      return res.status(400).send(`Error,${dayParsed.error}`);
    }

    const result = await pool.query(
      'SELECT * FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );
    const row = result.rows[0];
    const allItems = row?.schedule_items || [];
    const scheduleItems = filterScheduleItemsByDay(allItems, dayParsed.day);
    const customColumns = row?.custom_columns || {};
    const csv = buildCustomColumnsCsv(scheduleItems, customColumns);

    if (Object.keys(customColumns).length > 0) {
      await setUpstashCache(feedCacheKey('custom-columns-csv', eventId, dayParsed.day), csv, 3600);
    }

    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    res.send(csv);
  } catch (error) {
    console.error('Error in custom-columns.csv:', error);
    res.set('Content-Type', 'text/csv');
    res.status(500).send('Error,Internal server error');
  }
});

/** Keep LED layout / outputAnimation when a schedule save omits them (e.g. stale ROS tab). */
function mergeLedLayoutsPreservingAnimation(incomingItems, existingItems) {
  if (!Array.isArray(incomingItems) || !Array.isArray(existingItems) || !existingItems.length) {
    return incomingItems;
  }

  const parseLayout = (raw) => {
    if (!raw) return null;
    if (typeof raw === 'string') {
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    }
    return typeof raw === 'object' ? raw : null;
  };

  const byId = new Map(existingItems.map((item) => [Number(item.id), item]));
  return incomingItems.map((item) => {
    const prev = byId.get(Number(item.id));
    if (!prev) return item;

    const prevCf = prev.customFields || prev.custom_fields || {};
    const nextCf = { ...(item.customFields || item.custom_fields || {}) };
    const prevLayout = parseLayout(prevCf.ledLayout);
    const nextLayout = parseLayout(nextCf.ledLayout);

    if (prevLayout && !nextLayout) {
      return { ...item, customFields: { ...nextCf, ledLayout: prevLayout } };
    }

    if (
      nextLayout &&
      prevLayout &&
      prevLayout.outputAnimation != null &&
      nextLayout.outputAnimation == null
    ) {
      return {
        ...item,
        customFields: {
          ...nextCf,
          ledLayout: { ...nextLayout, outputAnimation: prevLayout.outputAnimation },
        },
      };
    }

    return item;
  });
}

app.post('/api/run-of-show-data', async (req, res) => {
  try {
    const {
      event_id,
      event_name,
      event_date,
      schedule_items,
      custom_columns,
      settings: incomingSettings,
      last_modified_by,
      last_modified_by_name,
      last_modified_by_role,
      version: expectedVersion,
      allow_empty_schedule: allowEmptySchedule,
    } = req.body;

    if (!event_id) {
      return res.status(400).json({ error: 'event_id is required' });
    }
    if (isCommsOnlyAuth(req.auth)) {
      return res.status(403).json({
        error: 'Comms users can only update recording flags.',
        hint: 'PATCH /api/run-of-show-data/:eventId/recording',
      });
    }
    if (isCreativeOnlyAuth(req.auth)) {
      return res.status(403).json({
        error: 'Creative users have read-only run of show access.',
      });
    }

    // VIEWER must never overwrite schedule_items (Sync / autosave mis-fires).
    // Role is the ROS session role from the client; UI already treats VIEWER as read-only.
    const sessionRole = String(last_modified_by_role || '').trim().toUpperCase();
    if (sessionRole === 'VIEWER') {
      console.warn(
        `🛑 Blocked VIEWER schedule save for event ${event_id} by ${last_modified_by_name || last_modified_by || 'unknown'}`
      );
      return res.status(403).json({
        error: 'viewer_write_forbidden',
        message:
          'VIEWER cannot save the run of show. Switch role to EDITOR or OPERATOR, or reload — a stale Viewer Sync was blocked.',
      });
    }

    // Preserve show_mode and track_was_durations from DB when not in payload
    // (schedule saves don't include them, which was overwriting In-Show state)
    let settingsToSave = incomingSettings || {};
    const existing = await pool.query(
      'SELECT * FROM run_of_show_data WHERE event_id = $1',
      [event_id]
    );

    let currentRow = existing.rows[0] || null;
    if (currentRow) {
      const current = currentRow.settings || {};
      if (incomingSettings?.show_mode === undefined && (current.show_mode === 'in-show' || current.show_mode === 'rehearsal')) {
        settingsToSave = { ...settingsToSave, show_mode: current.show_mode };
      }
      if (incomingSettings?.track_was_durations === undefined && typeof current.track_was_durations === 'boolean') {
        settingsToSave = { ...settingsToSave, track_was_durations: current.track_was_durations };
      }
      if (incomingSettings?.original_durations === undefined && current.original_durations && typeof current.original_durations === 'object') {
        settingsToSave = { ...settingsToSave, original_durations: current.original_durations };
      }
      if (incomingSettings?.locked_start_times === undefined && current.locked_start_times && typeof current.locked_start_times === 'object') {
        settingsToSave = { ...settingsToSave, locked_start_times: current.locked_start_times };
      }
      if (incomingSettings?.rehearsal_baseline === undefined && current.rehearsal_baseline && typeof current.rehearsal_baseline === 'object') {
        settingsToSave = { ...settingsToSave, rehearsal_baseline: current.rehearsal_baseline };
      }
      if (incomingSettings?.preshow_show_day === undefined && current.preshow_show_day && typeof current.preshow_show_day === 'object') {
        settingsToSave = { ...settingsToSave, preshow_show_day: current.preshow_show_day };
      }
      if (incomingSettings?.auto_roll === undefined && current.auto_roll && typeof current.auto_roll === 'object') {
        settingsToSave = { ...settingsToSave, auto_roll: current.auto_roll };
      }
      if (incomingSettings?.live_start_projection === undefined && typeof current.live_start_projection === 'boolean') {
        settingsToSave = { ...settingsToSave, live_start_projection: current.live_start_projection };
      }
    }

    // Optimistic concurrency: existing docs require a matching version so a stale
    // Editor/Operator/Viewer tab cannot silently overwrite newer work (Sync / autosave).
    // Quick Mode is exempt — it owns its own event clock and often has no prior version.
    const dbVersion = currentRow ? Number(currentRow.version ?? 1) : null;
    const isQuickModeSave =
      incomingSettings?.quickMode === true ||
      String(incomingSettings?.source || '').toLowerCase() === 'quick-mode';
    if (currentRow && !isQuickModeSave) {
      const hasVersion =
        expectedVersion != null &&
        expectedVersion !== '' &&
        !Number.isNaN(Number(expectedVersion));
      if (!hasVersion || Number(expectedVersion) !== dbVersion) {
        console.warn(
          `⚠️ Version conflict for event ${event_id}: client=${expectedVersion} db=${dbVersion} (missing=${!hasVersion})`
        );
        return res.status(409).json({
          error: 'version_conflict',
          message:
            'Schedule was updated elsewhere (or this tab is stale). Reload — your save was blocked so newer work is not overwritten.',
          current: currentRow,
        });
      }
    }

    // Preserve rows locked by someone other than this saver (server-side safety net)
    let scheduleToSave = Array.isArray(schedule_items) ? schedule_items : [];
    const scheduleRowPatch = req.body?.schedule_row_patch === true;
    const editedItemIds = new Set(
      (Array.isArray(req.body?.edited_item_ids) ? req.body.edited_item_ids : [])
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id))
    );
    if (currentRow) {
      let existingItems = currentRow.schedule_items;
      if (typeof existingItems === 'string') {
        try {
          existingItems = JSON.parse(existingItems);
        } catch {
          existingItems = [];
        }
      }
      if (!Array.isArray(existingItems)) existingItems = [];

      // Cell/modal edits write only the rows this browser changed. Other rows stay as stored,
      // even if this client still has an older copy because someone else is editing.
      if (scheduleRowPatch) {
        const incomingById = new Map(scheduleToSave.map((item) => [Number(item.id), item]));
        const locks = typeof locksByEvent !== 'undefined' ? locksByEvent.get(String(event_id)) : null;
        const saverId = last_modified_by ? String(last_modified_by) : '';
        const patched = existingItems.map((item) => {
          const id = Number(item.id);
          if (!editedItemIds.has(id)) return item;
          const lock = locks?.get(String(id));
          if (lock && saverId && lock.userId !== saverId) return item;
          return incomingById.get(id) || item;
        });
        const existingIds = new Set(patched.map((item) => Number(item.id)));
        for (const id of editedItemIds) {
          if (existingIds.has(id) || !incomingById.has(id)) continue;
          const lock = locks?.get(String(id));
          if (lock && saverId && lock.userId !== saverId) continue;
          patched.push(incomingById.get(id));
        }
        scheduleToSave = patched;
        console.log(
          `🔒 Row patch for event ${event_id}: ${editedItemIds.size} edited row(s), schedule stays ${scheduleToSave.length} row(s)`
        );
      }

      // Guard: refuse accidental wipe of a non-empty schedule with []
      // Intentional clears must send allow_empty_schedule: true (e.g. Excel Delete All).
      if (
        existingItems.length > 0 &&
        scheduleToSave.length === 0 &&
        allowEmptySchedule !== true
      ) {
        console.warn(
          `🛑 Blocked empty schedule save for event ${event_id}: DB has ${existingItems.length} row(s), incoming was empty (no allow_empty_schedule)`
        );
        return res.status(409).json({
          error: 'empty_schedule_rejected',
          message:
            'Refusing to overwrite a non-empty schedule with an empty one. Reload the event, or confirm Delete All.',
          current: currentRow,
          existing_count: existingItems.length,
        });
      }

      const locks = typeof locksByEvent !== 'undefined' ? locksByEvent.get(String(event_id)) : null;
      if (locks && locks.size > 0) {
        const byId = new Map(existingItems.map((item) => [Number(item.id), item]));
        const saverId = last_modified_by ? String(last_modified_by) : '';
        let preserved = 0;
        scheduleToSave = scheduleToSave.map((item) => {
          const lock = locks.get(String(item.id));
          if (lock && saverId && lock.userId !== saverId) {
            const kept = byId.get(Number(item.id));
            if (kept) {
              preserved += 1;
              return kept;
            }
          }
          return item;
        });
        // Don't drop locked rows the saver omitted
        const incomingIds = new Set(scheduleToSave.map((item) => Number(item.id)));
        for (const [rowId, lock] of locks.entries()) {
          if (saverId && lock.userId !== saverId && !incomingIds.has(Number(rowId))) {
            const kept = byId.get(Number(rowId));
            if (kept) {
              scheduleToSave.push(kept);
              preserved += 1;
            }
          }
        }
        console.log(`🔒 Save merge: preserved ${preserved} locked row(s) for event ${event_id} (activeLocks=${locks.size})`);
      } else {
        console.log(`🔒 Save merge: no active row locks for event ${event_id}`);
      }

      scheduleToSave = mergeLedLayoutsPreservingAnimation(scheduleToSave, existingItems);
      scheduleToSave = applyNewerCheckboxFields(scheduleToSave, existingItems);
    }

    const resolvedEventDate = await resolveRunOfShowEventDate(pool, event_id, {
      incoming: event_date,
      existingRow: currentRow,
    });
    if (!resolvedEventDate) {
      return res.status(400).json({
        error: 'event_date_required',
        message:
          'Could not determine the event date. Set the date on the event in the event list, then save again.',
      });
    }

    let columnsToSave = custom_columns;
    if (scheduleRowPatch && req.body?.include_settings !== true && currentRow) {
      settingsToSave = currentRow.settings || {};
      columnsToSave = currentRow.custom_columns;
    }

    // Keep VOG in event_vog_scripts; do not bloat schedule_items JSON.
    scheduleToSave = await syncAndStripVogFromScheduleSave(pool, event_id, scheduleToSave, {
      updatedBy: last_modified_by || null,
      updatedByName: last_modified_by_name || null,
    });

    let result;
    if (!currentRow) {
      result = await pool.query(
        `INSERT INTO run_of_show_data 
         (event_id, event_name, event_date, schedule_items, custom_columns, settings,
          last_modified_by, last_modified_by_name, last_modified_by_role, version, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, NOW(), NOW())
         RETURNING *`,
        [
          event_id,
          event_name,
          resolvedEventDate,
          JSON.stringify(scheduleToSave),
          JSON.stringify(columnsToSave),
          JSON.stringify(settingsToSave),
          last_modified_by,
          last_modified_by_name,
          last_modified_by_role,
        ]
      );
    } else {
      // Atomic OCC bump: only succeeds if version is still what we checked
      const versionGuard = expectedVersion != null && expectedVersion !== '' && !Number.isNaN(Number(expectedVersion))
        ? Number(expectedVersion)
        : dbVersion;

      result = await pool.query(
        `UPDATE run_of_show_data SET
           event_name = $1,
           event_date = $2,
           schedule_items = $3,
           custom_columns = $4,
           settings = $5,
           last_modified_by = $6,
           last_modified_by_name = $7,
           last_modified_by_role = $8,
           last_change_at = NOW(),
           updated_at = NOW(),
           version = COALESCE(version, 1) + 1
         WHERE event_id = $9 AND COALESCE(version, 1) = $10
         RETURNING *`,
        [
          event_name,
          resolvedEventDate,
          JSON.stringify(scheduleToSave),
          JSON.stringify(columnsToSave),
          JSON.stringify(settingsToSave),
          last_modified_by,
          last_modified_by_name,
          last_modified_by_role,
          event_id,
          versionGuard,
        ]
      );

      if (result.rows.length === 0) {
        const latest = await pool.query('SELECT * FROM run_of_show_data WHERE event_id = $1', [event_id]);
        console.warn(`⚠️ Version conflict (atomic) for event ${event_id}`);
        return res.status(409).json({
          error: 'version_conflict',
          message: 'Schedule was updated by someone else. Reload and try again.',
          current: latest.rows[0] || null,
        });
      }
    }
    
    const savedData = result.rows[0];
    try {
      const withVog = await mergeVogScriptsIntoScheduleItems(pool, event_id, savedData.schedule_items);
      savedData.schedule_items =
        typeof savedData.schedule_items === 'string' ? JSON.stringify(withVog) : withVog;
    } catch (vogMergeErr) {
      console.warn('Could not re-merge VOG scripts into save response:', vogMergeErr.message);
    }
    
    // Update Upstash cache immediately when schedule changes
    console.log('🔄 Schedule updated - regenerating Upstash cache for all formats...');
    await regenerateUpstashCache(event_id, savedData);
    
    // Broadcast update via SSE
    broadcastUpdate(event_id, 'runOfShowDataUpdated', savedData);
    
    res.json(savedData);
  } catch (error) {
    console.error('Error saving run of show data:', error);
    res.status(500).json({ error: 'Failed to save run of show data' });
  }
});

app.post('/api/led-output/clear', async (req, res) => {
  try {
    const { event_id: eventId } = req.body || {};
    if (!eventId) {
      return res.status(400).json({ error: 'event_id is required' });
    }
    broadcastUpdate(eventId, 'ledOutputClear', { eventId });
    res.json({ ok: true });
  } catch (error) {
    console.error('Error clearing LED output:', error);
    res.status(500).json({ error: 'Failed to clear LED output' });
  }
});

/** DSM Clock: set layout mode and/or Full zoom (80–100). Companion + DSM UI + Display modal. */
app.post('/api/dsm-clock/layout', async (req, res) => {
  try {
    const body = req.body || {};
    const eventId = body.event_id;
    if (!eventId) {
      return res.status(400).json({ error: 'event_id is required' });
    }
    const hasMode = body.mode !== undefined && body.mode !== null && body.mode !== '';
    const rawZoom = body.full_zoom ?? body.fullZoom ?? body.full_zoom_percent;
    const hasZoom = rawZoom !== undefined && rawZoom !== null && rawZoom !== '';
    if (!hasMode && !hasZoom) {
      return res.status(400).json({ error: 'mode and/or full_zoom is required' });
    }
    const state = setDsmClockLayoutState(eventId, {
      mode: hasMode ? body.mode : undefined,
      fullZoom: hasZoom ? rawZoom : undefined,
    });
    res.json({
      ok: true,
      event_id: eventId,
      mode: state.mode,
      fullZoom: state.fullZoom,
    });
  } catch (error) {
    console.error('Error setting DSM clock layout:', error);
    res.status(500).json({ error: 'Failed to set DSM clock layout' });
  }
});

app.get('/api/dsm-clock/layout/:eventId', async (req, res) => {
  try {
    const eventId = String(req.params.eventId || '');
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    // Default 16:9 — Full only after an explicit Companion / UI / cue set.
    const state = getDsmClockLayoutState(eventId);
    res.json({
      event_id: eventId,
      mode: state.mode,
      fullZoom: state.fullZoom,
    });
  } catch (error) {
    console.error('Error reading DSM clock layout:', error);
    res.status(500).json({ error: 'Failed to read DSM clock layout' });
  }
});

// Completed Cues endpoints
app.get('/api/completed-cues/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const result = await pool.query(
      'SELECT * FROM completed_cues WHERE event_id = $1',
      [eventId]
    );
    // Do not broadcast on GET — reads were re-pushing stale completed lists to every
    // client (including ones with a cue still running) and overwrote green with dimmed.
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching completed cues:', error);
    res.status(500).json({ error: 'Failed to fetch completed cues' });
  }
});

/**
 * LOAD/JUMP replace must never grey priors. Any completed_cues POST during that window
 * is rejected (204) so Neon cannot gain rows-above from a load/replace.
 * Explicit Stop uses PUT /api/active-timers/stop (server upsert) and is not blocked.
 */
const loadReplaceGuardByEvent = new Map(); // eventId -> { until: number, reason: string, loadedItemId?: number }

function armLoadReplaceGuard(eventId, { ms = 6000, reason = 'load_replace', loadedItemId = null } = {}) {
  if (eventId == null || eventId === '') return;
  const eid = String(eventId);
  loadReplaceGuardByEvent.set(eid, {
    until: Date.now() + Math.max(500, Number(ms) || 6000),
    reason: String(reason || 'load_replace'),
    loadedItemId: loadedItemId == null ? null : Number(loadedItemId),
  });
  console.log(`🛡️ Armed completed_cues load-replace guard for ${eid} (${ms}ms, ${reason})`);
}

function getActiveLoadReplaceGuard(eventId) {
  if (eventId == null || eventId === '') return null;
  const eid = String(eventId);
  const g = loadReplaceGuardByEvent.get(eid);
  if (!g) return null;
  if (Date.now() > g.until) {
    loadReplaceGuardByEvent.delete(eid);
    return null;
  }
  return g;
}

/** Stopped cue + indented kids BELOW only — never schedule rows above. */
async function idsForStoppedCueGroupServer(eventId, itemId) {
  const id = Number(itemId);
  if (!Number.isFinite(id)) return [];
  const ids = [id];
  try {
    const [rosRes, indentedRes] = await Promise.all([
      pool.query('SELECT schedule_items FROM run_of_show_data WHERE event_id = $1', [eventId]),
      pool.query('SELECT item_id FROM indented_cues WHERE event_id = $1', [eventId]),
    ]);
    let items = rosRes.rows[0]?.schedule_items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    if (!Array.isArray(items) || items.length === 0) return ids;
    const indented = new Set(
      (indentedRes.rows || []).map((r) => Number(r.item_id)).filter((n) => Number.isFinite(n))
    );
    const idx = items.findIndex((s) => Number(s?.id) === id);
    if (idx === -1) return ids;
    for (let i = idx + 1; i < items.length; i++) {
      const row = items[i];
      const rowId = Number(row?.id);
      if (!Number.isFinite(rowId)) break;
      const isIndented = !!(row?.isIndented || indented.has(rowId));
      if (!isIndented) break;
      ids.push(rowId);
    }
  } catch (err) {
    console.warn('⚠️ idsForStoppedCueGroupServer failed:', err.message || err);
  }
  return ids;
}

/**
 * Persist one completed cue (one grey per event+item).
 * Production still has legacy cue_id/user_name/user_role columns — always supply cue_id
 * so NOT NULL schemas never reject the insert (that was wiping greys on refresh).
 */
async function upsertCompletedCueRow(event_id, item_id, user_id, extras = {}) {
  const eid = String(event_id);
  const iid = Number(item_id);
  const uid = String(user_id || 'system');
  const cueId = String(extras.cue_id ?? extras.cueId ?? '');
  const userName = extras.user_name != null ? String(extras.user_name) : null;
  const userRole = extras.user_role != null ? String(extras.user_role) : null;
  if (!eid || !Number.isFinite(iid)) return null;
  // One row per event+item — replace so Stop never stacks duplicates / stale L1 priors stay untouched
  await pool.query(
    `DELETE FROM completed_cues WHERE event_id = $1 AND item_id = $2`,
    [eid, iid]
  );
  try {
    const result = await pool.query(
      `INSERT INTO completed_cues (event_id, item_id, cue_id, user_id, user_name, user_role, completed_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW()) RETURNING *`,
      [eid, iid, cueId, uid, userName, userRole]
    );
    return result.rows[0] || null;
  } catch (err) {
    // Narrower schema (cue_id dropped) — core columns only
    const msg = String(err?.message || err);
    if (!/column .* does not exist/i.test(msg)) throw err;
    const result = await pool.query(
      `INSERT INTO completed_cues (event_id, item_id, user_id, completed_at)
       VALUES ($1, $2, $3, NOW()) RETURNING *`,
      [eid, iid, uid]
    );
    return result.rows[0] || null;
  }
}

app.post('/api/completed-cues', async (req, res) => {
  try {
    const { event_id, item_id, user_id, cue_id, user_name, user_role } = req.body;
    
    if (!event_id || item_id == null || !user_id) {
      return res.status(400).json({ error: 'event_id, item_id, and user_id are required' });
    }

    const guard = getActiveLoadReplaceGuard(event_id);
    if (guard) {
      console.warn('⛔ Blocked completed_cues POST during LOAD/JUMP replace', {
        event_id,
        item_id,
        user_id,
        user_name,
        reason: guard.reason,
        loadedItemId: guard.loadedItemId,
        origin: req.headers.origin || null,
        referer: req.headers.referer || null,
        userAgent: req.headers['user-agent'] || null,
      });
      return res.status(204).end();
    }

    console.log('🟣 completed_cues POST', {
      event_id,
      item_id,
      user_id,
      user_name,
      user_role,
      origin: req.headers.origin || null,
      referer: req.headers.referer || null,
    });
    
    const row = await upsertCompletedCueRow(event_id, item_id, user_id, {
      cue_id,
      user_name,
      user_role,
    });
    if (!row) {
      return res.status(400).json({ error: 'Invalid event_id or item_id' });
    }
    
    // Broadcast update via SSE
    broadcastUpdate(event_id, 'completedCuesUpdated', row);
    
    res.status(201).json(row);
  } catch (error) {
    console.error('Error marking cue as completed:', error.message || error);
    res.status(500).json({ error: 'Failed to mark cue as completed', details: error.message });
  }
});

// Delete all completed cues for an event (MUST come first - more specific route)
app.delete('/api/completed-cues/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    console.log(`🗑️ Deleting all completed cues for event: ${eventId}`);
    
    const result = await pool.query(
      'DELETE FROM completed_cues WHERE event_id = $1 RETURNING id',
      [eventId]
    );
    await clearCueActualStarts(eventId);
    
    console.log(`✅ Deleted ${result.rows.length} completed cues from Neon database for event: ${eventId}`);
    
    // Broadcast so every client drops greys (ROS Reset includes completed rows)
    broadcastUpdate(eventId, 'completedCuesUpdated', { cleared: true, count: result.rows.length });
    
    // 200 + JSON (not 204) so api-client can parse without throwing
    res.status(200).json({ cleared: true, event_id: eventId, count: result.rows.length });
  } catch (error) {
    console.error('❌ Error clearing all completed cues from Neon:', error);
    res.status(500).json({ error: 'Failed to clear all completed cues' });
  }
});

// Delete a single completed cue (by event + item — not per-user; one grey per cue)
app.delete('/api/completed-cues', async (req, res) => {
  try {
    const { event_id, item_id } = req.body;
    if (!event_id || item_id == null) {
      return res.status(400).json({ error: 'event_id and item_id are required' });
    }
    const result = await pool.query(
      'DELETE FROM completed_cues WHERE event_id = $1 AND item_id = $2 RETURNING *',
      [event_id, item_id]
    );
    
    // Broadcast update via SSE
    broadcastUpdate(event_id, 'completedCuesUpdated', { removed: true, item_id });
    
    res.status(200).json({ success: true, removed: result.rows.length });
  } catch (error) {
    console.error('Error unmarking cue as completed:', error);
    res.status(500).json({ error: 'Failed to unmark cue as completed' });
  }
});

// Personal notes for Notes popout (per user, per event — not stored in run_of_show_data)
async function listUserEventNoteOperators(eventId) {
  const result = await pool.query(
    `SELECT user_id,
            MAX(user_name) AS user_name,
            COUNT(*)::int AS note_count,
            MAX(updated_at) AS updated_at
     FROM user_event_notes
     WHERE event_id = $1
       AND TRIM(COALESCE(content, '')) <> ''
     GROUP BY user_id
     ORDER BY MAX(user_name) NULLS LAST, user_id`,
    [eventId]
  );
  return result.rows;
}

async function ensureUserUiPreferencesTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.user_ui_preferences (
      user_id TEXT PRIMARY KEY,
      preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `);
}

// Account-level UI preferences (ROS column filter/order, etc.)
app.get('/api/user-ui-preferences', async (req, res) => {
  try {
    const userId = String(req.query.user_id || '').trim();
    if (!userId) {
      return res.status(400).json({ error: 'user_id is required' });
    }
    await ensureUserUiPreferencesTable();
    const result = await pool.query(
      `SELECT user_id, preferences, updated_at
       FROM user_ui_preferences
       WHERE user_id = $1
       LIMIT 1`,
      [userId]
    );
    if (!result.rows.length) {
      return res.json({ user_id: userId, preferences: {}, updated_at: null });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error fetching user UI preferences:', error);
    res.status(500).json({ error: 'Failed to fetch user UI preferences' });
  }
});

app.put('/api/user-ui-preferences', async (req, res) => {
  try {
    const userId = String(req.body?.user_id || '').trim();
    const preferences = req.body?.preferences;
    if (!userId) {
      return res.status(400).json({ error: 'user_id is required' });
    }
    if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) {
      return res.status(400).json({ error: 'preferences object is required' });
    }
    await ensureUserUiPreferencesTable();
    const result = await pool.query(
      `INSERT INTO user_ui_preferences (user_id, preferences, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         preferences = EXCLUDED.preferences,
         updated_at = NOW()
       RETURNING user_id, preferences, updated_at`,
      [userId, JSON.stringify(preferences)]
    );
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error saving user UI preferences:', error);
    res.status(500).json({ error: 'Failed to save user UI preferences' });
  }
});

app.get('/api/user-event-notes/:eventId/operators', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    const operators = await listUserEventNoteOperators(eventId);
    res.json({ operators });
  } catch (error) {
    console.error('Error listing user event note operators:', error);
    res.status(500).json({ error: 'Failed to list note operators' });
  }
});

app.get('/api/user-event-notes/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const { user_id, list } = req.query;
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    if (list === 'operators') {
      const operators = await listUserEventNoteOperators(eventId);
      return res.json({ operators });
    }
    if (!user_id) {
      return res.status(400).json({ error: 'eventId and user_id are required' });
    }
    const result = await pool.query(
      `SELECT schedule_item_id, column_key, content, updated_at
       FROM user_event_notes
       WHERE event_id = $1 AND user_id = $2
       ORDER BY schedule_item_id, column_key`,
      [eventId, user_id]
    );
    res.json({ notes: result.rows });
  } catch (error) {
    console.error('Error fetching user event notes:', error);
    res.status(500).json({ error: 'Failed to fetch user event notes' });
  }
});

app.put('/api/user-event-notes', async (req, res) => {
  try {
    const { event_id, user_id, user_name, schedule_item_id, column_key, content } = req.body;
    if (!event_id || !user_id || schedule_item_id == null) {
      return res.status(400).json({ error: 'event_id, user_id, and schedule_item_id are required' });
    }
    const key = column_key || 'personal';
    const text = content != null ? String(content) : '';

    // Empty content removes the row so deleted/cleared notes don't keep people in the operator list.
    if (!text.trim()) {
      await pool.query(
        `DELETE FROM user_event_notes
         WHERE event_id = $1 AND user_id = $2 AND schedule_item_id = $3 AND column_key = $4`,
        [event_id, user_id, schedule_item_id, key]
      );
      return res.json({
        schedule_item_id,
        column_key: key,
        content: '',
        deleted: true,
      });
    }

    const result = await pool.query(
      `INSERT INTO user_event_notes
         (event_id, user_id, user_name, schedule_item_id, column_key, content, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (event_id, user_id, schedule_item_id, column_key)
       DO UPDATE SET
         content = EXCLUDED.content,
         user_name = COALESCE(EXCLUDED.user_name, user_event_notes.user_name),
         updated_at = NOW()
       RETURNING schedule_item_id, column_key, content, updated_at`,
      [event_id, user_id, user_name || null, schedule_item_id, key, text]
    );
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error saving user event note:', error);
    res.status(500).json({ error: 'Failed to save user event note' });
  }
});

/** Copy personal popout notes from one event to another (remap schedule_item_id). */
app.post('/api/user-event-notes/copy', async (req, res) => {
  try {
    const { source_event_id, target_event_id, item_id_map } = req.body || {};
    if (!source_event_id || !target_event_id || !item_id_map || typeof item_id_map !== 'object') {
      return res.status(400).json({
        error: 'source_event_id, target_event_id, and item_id_map are required',
      });
    }
    if (String(source_event_id) === String(target_event_id)) {
      return res.status(400).json({ error: 'source and target event must differ' });
    }

    const idMap = new Map();
    for (const [fromKey, toVal] of Object.entries(item_id_map)) {
      const fromId = Number(fromKey);
      const toId = Number(toVal);
      if (Number.isFinite(fromId) && Number.isFinite(toId)) {
        idMap.set(fromId, toId);
      }
    }
    if (idMap.size === 0) {
      return res.status(400).json({ error: 'item_id_map must contain at least one valid id pair' });
    }

    const source = await pool.query(
      `SELECT user_id, user_name, schedule_item_id, column_key, content
       FROM user_event_notes
       WHERE event_id = $1
         AND TRIM(COALESCE(content, '')) <> ''`,
      [String(source_event_id)]
    );

    let copied = 0;
    let skipped = 0;
    for (const row of source.rows) {
      const oldId = Number(row.schedule_item_id);
      const newId = idMap.get(oldId);
      if (newId == null) {
        skipped += 1;
        continue;
      }
      const key = row.column_key || 'personal';
      await pool.query(
        `INSERT INTO user_event_notes
           (event_id, user_id, user_name, schedule_item_id, column_key, content, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (event_id, user_id, schedule_item_id, column_key)
         DO UPDATE SET
           content = EXCLUDED.content,
           user_name = COALESCE(EXCLUDED.user_name, user_event_notes.user_name),
           updated_at = NOW()`,
        [
          String(target_event_id),
          row.user_id,
          row.user_name || null,
          newId,
          key,
          String(row.content ?? ''),
        ]
      );
      copied += 1;
    }

    console.log(
      `✅ Copied user_event_notes ${source_event_id} → ${target_event_id}: ${copied} copied, ${skipped} skipped`
    );
    res.json({
      ok: true,
      copied,
      skipped,
      total: source.rows.length,
      source_event_id,
      target_event_id,
    });
  } catch (error) {
    console.error('Error copying user event notes:', error);
    res.status(500).json({ error: 'Failed to copy user event notes' });
  }
});

// Delete all personal notes for one person on an event (Notes popout manage)
app.delete('/api/user-event-notes/:eventId/:userId', async (req, res) => {
  try {
    const { eventId, userId } = req.params;
    if (!eventId || !userId) {
      return res.status(400).json({ error: 'eventId and userId are required' });
    }
    const decodedUserId = decodeURIComponent(userId);
    const result = await pool.query(
      `DELETE FROM user_event_notes
       WHERE event_id = $1 AND user_id = $2`,
      [eventId, decodedUserId]
    );
    res.json({
      ok: true,
      deleted: result.rowCount || 0,
      event_id: eventId,
      user_id: decodedUserId,
    });
  } catch (error) {
    console.error('Error deleting user event notes:', error);
    res.status(500).json({ error: 'Failed to delete user event notes' });
  }
});

const COMPLAINT_LINE_CATEGORIES = new Set(['complaint', 'technical', 'client', 'other']);

function normalizeComplaintCategory(value) {
  const key = String(value || '').trim().toLowerCase();
  return COMPLAINT_LINE_CATEGORIES.has(key) ? key : 'complaint';
}

// Complaint Line — Event Manager / Admin notes for post-show reports
app.get('/api/complaint-line/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    const result = await pool.query(
      `SELECT id, event_id, user_id, user_name, category, content, created_at, updated_at
       FROM complaint_line_notes
       WHERE event_id = $1
       ORDER BY created_at ASC`,
      [eventId]
    );
    res.json({ notes: result.rows });
  } catch (error) {
    console.error('Error fetching complaint line notes:', error);
    res.status(500).json({ error: 'Failed to fetch complaint line notes' });
  }
});

app.post('/api/complaint-line', async (req, res) => {
  try {
    const { event_id, user_id, user_name, category, content } = req.body || {};
    const text = content != null ? String(content).trim() : '';
    if (!event_id || !user_id || !text) {
      return res.status(400).json({ error: 'event_id, user_id, and content are required' });
    }
    const cat = normalizeComplaintCategory(category);
    const result = await pool.query(
      `INSERT INTO complaint_line_notes
         (event_id, user_id, user_name, category, content, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       RETURNING id, event_id, user_id, user_name, category, content, created_at, updated_at`,
      [event_id, user_id, user_name || null, cat, text]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error creating complaint line note:', error);
    res.status(500).json({ error: 'Failed to create complaint line note' });
  }
});

app.patch('/api/complaint-line/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { content, category } = req.body || {};
    if (!id) {
      return res.status(400).json({ error: 'id is required' });
    }
    const updates = [];
    const params = [];
    if (content != null) {
      const text = String(content).trim();
      if (!text) {
        return res.status(400).json({ error: 'content cannot be empty' });
      }
      params.push(text);
      updates.push(`content = $${params.length}`);
    }
    if (category != null) {
      params.push(normalizeComplaintCategory(category));
      updates.push(`category = $${params.length}`);
    }
    if (updates.length === 0) {
      return res.status(400).json({ error: 'content or category is required' });
    }
    updates.push('updated_at = NOW()');
    params.push(id);
    const result = await pool.query(
      `UPDATE complaint_line_notes
       SET ${updates.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, event_id, user_id, user_name, category, content, created_at, updated_at`,
      params
    );
    if (!result.rows[0]) {
      return res.status(404).json({ error: 'Note not found' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating complaint line note:', error);
    res.status(500).json({ error: 'Failed to update complaint line note' });
  }
});

app.delete('/api/complaint-line/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ error: 'id is required' });
    }
    const result = await pool.query(
      `DELETE FROM complaint_line_notes WHERE id = $1 RETURNING id, event_id`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ error: 'Note not found' });
    }
    res.json({ ok: true, deleted: 1, id: result.rows[0].id, event_id: result.rows[0].event_id });
  } catch (error) {
    console.error('Error deleting complaint line note:', error);
    res.status(500).json({ error: 'Failed to delete complaint line note' });
  }
});

// —— Live web Q&A (moderation queue + public audience submit) ——
app.get('/api/web-qa/:eventId/overview', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureWebQaSchema(pool);
    const overview = await buildWebQaOverview(pool, eventId, req.query.title || null);
    res.json(overview);
  } catch (error) {
    console.error('[web-qa] overview', error);
    res.status(500).json({ error: error.message || 'Failed to load Q&A overview' });
  }
});

app.get('/api/web-qa/:eventId/session', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureWebQaSchema(pool);
    const sync = await syncWebQaSessionOpenFromCue(pool, eventId, req.query.title || null);
    res.json({ session: sync.session, in_qa_cue: sync.context?.in_qa_cue === true });
  } catch (error) {
    console.error('[web-qa] get session', error);
    res.status(500).json({ error: error.message || 'Failed to load Q&A session' });
  }
});

app.patch('/api/web-qa/:eventId/session', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureWebQaSchema(pool);
    await getOrCreateWebQaSession(pool, eventId);
    const session = await updateWebQaSession(pool, eventId, {
      is_open: req.body?.is_open,
      title: req.body?.title,
    });
    res.json({ session });
  } catch (error) {
    console.error('[web-qa] patch session', error);
    res.status(500).json({ error: error.message || 'Failed to update Q&A session' });
  }
});

app.post('/api/web-qa/:eventId/session/rotate', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureWebQaSchema(pool);
    await getOrCreateWebQaSession(pool, eventId);
    const session = await rotateWebQaSessionToken(pool, eventId);
    res.json({ session });
  } catch (error) {
    console.error('[web-qa] rotate session', error);
    res.status(500).json({ error: error.message || 'Failed to rotate Q&A link' });
  }
});

app.get('/api/web-qa/:eventId/questions', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureWebQaSchema(pool);
    const includeOverflow =
      req.query.include_overflow === '1' ||
      req.query.include_overflow === 'true' ||
      req.query.includeOverflow === '1' ||
      req.query.includeOverflow === 'true';
    const questions = await listWebQaQuestions(pool, eventId, req.query.status || 'all', {
      includeOverflow,
    });
    res.json({ questions, include_overflow: includeOverflow });
  } catch (error) {
    console.error('[web-qa] list questions', error);
    res.status(500).json({ error: error.message || 'Failed to list questions' });
  }
});

app.patch('/api/web-qa/questions/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id is required' });
    await ensureWebQaSchema(pool);
    const question = await updateWebQaQuestion(pool, id, {
      status: req.body?.status,
      is_queued: typeof req.body?.is_queued === 'boolean' ? req.body.is_queued : undefined,
      is_active: typeof req.body?.is_active === 'boolean' ? req.body.is_active : undefined,
      mark_done: req.body?.mark_done === true || req.body?.complete === true,
      queue_order:
        req.body?.queue_order != null && Number.isFinite(Number(req.body.queue_order))
          ? Number(req.body.queue_order)
          : undefined,
      moderated_by: req.body?.moderated_by || req.body?.user_name || null,
    });
    if (!question) return res.status(404).json({ error: 'Question not found' });
    res.json({ question });
  } catch (error) {
    const status = error.status || 500;
    console.error('[web-qa] update question', error);
    res.status(status).json({ error: error.message || 'Failed to update question' });
  }
});

app.put('/api/web-qa/:eventId/queue', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureWebQaSchema(pool);
    const scope =
      String(req.body?.scope || req.query.scope || 'queued').toLowerCase() === 'approved'
        ? 'approved'
        : 'queued';
    const questions = await reorderWebQaQueuedQuestions(
      pool,
      eventId,
      req.body?.ordered_ids || req.body?.ids || [],
      req.body?.moderated_by || req.body?.user_name || null,
      { scope }
    );
    res.json({ questions, scope });
  } catch (error) {
    console.error('[web-qa] reorder queue', error);
    res.status(500).json({ error: error.message || 'Failed to reorder queue' });
  }
});

app.delete('/api/web-qa/questions/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id is required' });
    await ensureWebQaSchema(pool);
    const deleted = await deleteWebQaQuestion(pool, id);
    if (!deleted) return res.status(404).json({ error: 'Question not found' });
    res.json({ ok: true, id: deleted.id, event_id: deleted.event_id });
  } catch (error) {
    console.error('[web-qa] delete question', error);
    res.status(500).json({ error: error.message || 'Failed to delete question' });
  }
});

app.get('/api/web-qa/public/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'token is required' });
    await ensureWebQaSchema(pool);
    const session = await getWebQaSessionByToken(pool, token);
    if (!session) return res.status(404).json({ error: 'Invalid Q&A link' });
    const sync = await syncWebQaSessionOpenFromCue(pool, session.event_id, session.title);
    const cue = sync.context?.current_cue || null;
    const soft = await getWebQaSoftLimitState(pool, session.event_id);
    res.json({
      title: sync.session.title || 'Live Q&A',
      is_open: sync.session.is_open === true,
      event_id: sync.session.event_id,
      in_qa_cue: sync.context?.in_qa_cue === true,
      soft_limit: soft.soft_limit,
      visible_count: soft.visible_count,
      at_soft_limit: soft.at_soft_limit,
      current_cue: cue
        ? {
            id: cue.id,
            cue: cue.cue || null,
            segment_name: cue.segment_name || null,
            has_qa: cue.has_qa === true,
          }
        : null,
    });
  } catch (error) {
    console.error('[web-qa] public session', error);
    res.status(500).json({ error: 'Failed to load Q&A' });
  }
});

/** Public vMix/graphics CSV of showcase-queued questions (waiting, not ACTIVE). */
app.get('/api/web-qa-queue.csv', async (req, res) => {
  try {
    const eventId = String(req.query.eventId || '').trim();
    if (!eventId) {
      res.set('Content-Type', 'text/csv; charset=utf-8');
      return res.status(400).send('Row,Author,Question,Cue,Segment\n');
    }
    await ensureWebQaSchema(pool);
    const csv = await buildWebQaQueueCsv(pool, eventId, { row: req.query.row });
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    return res.send(csv);
  } catch (error) {
    console.error('[web-qa] queue.csv', error);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    return res.status(500).send('Row,Author,Question,Cue,Segment\n');
  }
});

/** Public vMix/graphics CSV for the single on-air ACTIVE question. */
app.get('/api/web-qa-active.csv', async (req, res) => {
  try {
    const eventId = String(req.query.eventId || '').trim();
    if (!eventId) {
      res.set('Content-Type', 'text/csv; charset=utf-8');
      return res.status(400).send('Row,Author,Question,Cue,Segment\n');
    }
    await ensureWebQaSchema(pool);
    const csv = await buildWebQaActiveCsv(pool, eventId);
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    return res.send(csv);
  } catch (error) {
    console.error('[web-qa] active.csv', error);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    return res.status(500).send('Row,Author,Question,Cue,Segment\n');
  }
});

app.post('/api/web-qa/public/:token/questions', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'token is required' });
    await ensureWebQaSchema(pool);
    const session = await getWebQaSessionByToken(pool, token);
    if (!session) return res.status(404).json({ error: 'Invalid Q&A link' });
    const question = await submitWebQaQuestion(pool, session, {
      body: req.body?.body ?? req.body?.question,
      author_name: req.body?.author_name ?? req.body?.name,
      author_email: req.body?.author_email ?? req.body?.email,
      cue_item_id: req.body?.cue_item_id,
    });
    res.status(201).json({
      ok: true,
      id: question.id,
      status: question.status,
      created_at: question.created_at,
      cue_item_id: question.cue_item_id,
      is_overflow: question.is_overflow === true,
    });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-qa] public submit', error);
    res.status(status).json({ error: error.message || 'Failed to submit question' });
  }
});

// ─── Live web polls (soft Neon inbox → drain → counters / snapshot) ───
app.get('/api/web-polls/inbox-backend', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const settings = await getPollCapacitySettings(pool);
    res.json(settings);
  } catch (error) {
    console.error('[web-polls] get inbox backend', error);
    res.status(500).json({ error: error.message || 'Failed to load poll capacity settings' });
  }
});

app.put('/api/web-polls/inbox-backend', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const body = req.body || {};
    let next = null;
    if (body.poll_drain_mode != null || body.drain_mode != null) {
      next = await setPollDrainMode(pool, body.poll_drain_mode ?? body.drain_mode);
    }
    if (body.poll_inbox_backend != null || body.backend != null) {
      next = await setPollInboxBackend(pool, body.poll_inbox_backend ?? body.backend);
    }
    if (!next) next = await getPollCapacitySettings(pool);
    res.json(next);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] set inbox backend', error);
    res.status(status).json({ error: error.message || 'Failed to set poll capacity settings' });
  }
});

app.get('/api/web-polls/poll/:pollId', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const poll = await getWebPollById(pool, req.params.pollId);
    if (!poll) return res.status(404).json({ error: 'Poll not found' });
    res.json({ poll });
  } catch (error) {
    console.error('[web-polls] get poll', error);
    res.status(500).json({ error: error.message || 'Failed to load poll' });
  }
});

app.get('/api/web-polls/poll/:pollId/rollup', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const rollup = await getWebPollRollup(pool, req.params.pollId);
    if (!rollup) return res.status(404).json({ error: 'Poll not found' });
    res.json(rollup);
  } catch (error) {
    console.error('[web-polls] rollup', error);
    res.status(500).json({ error: error.message || 'Failed to load rollup' });
  }
});

app.patch('/api/web-polls/poll/:pollId/status', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const poll = await setWebPollStatus(
      pool,
      req.params.pollId,
      req.body?.status
    );
    res.json({ poll });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] status', error);
    res.status(status).json({ error: error.message || 'Failed to update status' });
  }
});

app.patch('/api/web-polls/poll/:pollId', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const poll = await updateWebPoll(pool, req.params.pollId, {
      question: req.body?.question,
      pollType: req.body?.poll_type ?? req.body?.pollType,
      options: req.body?.options,
    });
    res.json({ poll });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] update poll', error);
    res.status(status).json({ error: error.message || 'Failed to update poll' });
  }
});

app.patch('/api/web-polls/poll/:pollId/display-style', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const poll = await updateWebPollDisplayStyle(
      pool,
      req.params.pollId,
      req.body?.display_style ?? req.body?.displayStyle ?? req.body,
      {
        recolorOptions:
          req.body?.recolorOptions !== false && req.body?.recolor_options !== false,
        auth: req.auth,
        designConfirmed:
          req.body?.design_confirmed ??
          req.body?.designConfirmed ??
          req.body?.confirmed,
      }
    );
    res.json({ poll });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] display-style', error);
    res.status(status).json({ error: error.message || 'Failed to update display style' });
  }
});

app.patch('/api/web-polls/poll/:pollId/on-air', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const onAir = req.body?.onAir ?? req.body?.on_air;
    if (onAir === undefined) {
      return res.status(400).json({ error: 'onAir is required' });
    }
    const poll = await setWebPollOnAir(pool, req.params.pollId, onAir);
    res.json({ poll });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] on-air', error);
    res.status(status).json({ error: error.message || 'Failed to update on-air' });
  }
});

app.post('/api/web-polls/poll/:pollId/design-lock', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const poll = await acquireWebPollDesignLock(pool, req.params.pollId, req.auth);
    res.json({ poll });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] design-lock', error);
    res.status(status).json({ error: error.message || 'Failed to lock design' });
  }
});

app.delete('/api/web-polls/poll/:pollId/design-lock', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const poll = await releaseWebPollDesignLock(pool, req.params.pollId, req.auth, {
      force: req.body?.force === true || req.query?.force === '1',
    });
    res.json({ poll });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] design-unlock', error);
    res.status(status).json({ error: error.message || 'Failed to unlock design' });
  }
});

app.patch('/api/web-polls/poll/:pollId/design-confirmed', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const confirmed = req.body?.design_confirmed ?? req.body?.confirmed ?? req.body?.designConfirmed;
    if (confirmed === undefined) {
      return res.status(400).json({ error: 'design_confirmed is required' });
    }
    const poll = await setWebPollDesignConfirmed(
      pool,
      req.params.pollId,
      confirmed,
      req.auth
    );
    res.json({ poll });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] design-confirmed', error);
    res.status(status).json({ error: error.message || 'Failed to update design confirmation' });
  }
});

app.post('/api/web-polls/poll/:pollId/drain', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const result = await drainWebPollInbox(pool, {
      pollId: req.params.pollId,
      limit: req.body?.limit ?? req.query?.limit,
    });
    const rollup = await getWebPollRollup(pool, req.params.pollId);
    res.json({ ...result, rollup });
  } catch (error) {
    console.error('[web-polls] drain', error);
    res.status(500).json({ error: error.message || 'Failed to drain inbox' });
  }
});

app.post('/api/web-polls/poll/:pollId/clear-results', async (req, res) => {
  try {
    await ensureWebPollsSchema(pool);
    const result = await clearWebPollResults(pool, req.params.pollId);
    res.json(result);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] clear-results', error);
    res.status(status).json({ error: error.message || 'Failed to clear results' });
  }
});

app.get('/api/web-polls/public/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'token is required' });
    await ensureWebPollsSchema(pool);
    const poll = await getWebPollByToken(pool, token);
    if (!poll) return res.status(404).json({ error: 'Invalid poll link' });
    res.json({
      poll: {
        id: poll.id,
        question: poll.question,
        poll_type: poll.poll_type,
        status: poll.status,
        display_style: poll.display_style,
        options: (poll.options || []).map((o) => ({
          id: o.id,
          label: o.label,
          color: o.color,
          sort_order: o.sort_order,
        })),
        results_snapshot: poll.status === 'open' || poll.status === 'draft'
          ? undefined
          : poll.results_snapshot,
      },
    });
  } catch (error) {
    console.error('[web-polls] public get', error);
    res.status(500).json({ error: error.message || 'Failed to load poll' });
  }
});

app.get('/api/web-polls/public/:token/rollup', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'token is required' });
    await ensureWebPollsSchema(pool);
    const poll = await getWebPollByToken(pool, token);
    if (!poll) return res.status(404).json({ error: 'Invalid poll link' });
    const rollup = await getWebPollRollup(pool, poll.id);
    res.json({
      received: rollup.received,
      counted: rollup.counted,
      pending_inbox: rollup.pending_inbox,
      status: poll.status,
      results_snapshot: rollup.results_snapshot,
      display_style: rollup.display_style || poll.display_style,
      question: poll.question,
      poll_type: poll.poll_type,
      options: poll.options || [],
    });
  } catch (error) {
    console.error('[web-polls] public rollup', error);
    res.status(500).json({ error: error.message || 'Failed to load rollup' });
  }
});

app.post('/api/web-polls/public/:token/vote', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'token is required' });
    await ensureWebPollsSchema(pool);
    const poll = await getWebPollByToken(pool, token);
    if (!poll) return res.status(404).json({ error: 'Invalid poll link' });
    const voterKey =
      String(req.body?.voter_key || req.body?.voterKey || '').trim() ||
      webPollsClientIp(req);
    const result = await acceptWebPollVote(pool, poll, {
      voterKey,
      payload: req.body?.payload ?? req.body,
    });
    res.status(202).json(result);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] public vote', error);
    res.status(status).json({ error: error.message || 'Failed to accept vote' });
  }
});

// One QR / link per event (not per poll)
app.get('/api/web-polls/public-event/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'token is required' });
    await ensureWebPollsSchema(pool);
    const data = await getWebPublicEventPolls(pool, token);
    res.json(data);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] public event', error);
    res.status(status).json({ error: error.message || 'Failed to load event polls' });
  }
});

// Per-event engagement (Q&A + Polls under one audience QR)
app.get('/api/engagement/:eventId/session', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureEngagementSchema(pool);
    const session = await getOrCreateEngagementSession(
      pool,
      eventId,
      req.query?.title || req.body?.title
    );
    res.json({ session });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[engagement] session', error);
    res.status(status).json({ error: error.message || 'Failed to load engagement session' });
  }
});

app.post('/api/engagement/:eventId/session/rotate', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureEngagementSchema(pool);
    const session = await rotateEngagementSessionToken(pool, eventId);
    res.json({ session });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[engagement] rotate', error);
    res.status(status).json({ error: error.message || 'Failed to rotate engagement link' });
  }
});

app.get('/api/engagement/public/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'token is required' });
    await ensureEngagementSchema(pool);
    const data = await getPublicEngagement(pool, token);
    res.json(data);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[engagement] public', error);
    res.status(status).json({ error: error.message || 'Failed to load engagement' });
  }
});

// Event-scoped overview/list/create — after /public and /poll so :eventId does not capture them
app.get('/api/web-polls/:eventId/overview', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureWebPollsSchema(pool);
    const overview = await getWebPollOverview(pool, eventId);
    res.json(overview);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] overview', error);
    res.status(status).json({ error: error.message || 'Failed to load poll overview' });
  }
});

app.post('/api/web-polls/:eventId/session/rotate', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureWebPollsSchema(pool);
    const session = await rotateWebPollSessionToken(pool, eventId);
    res.json({ session });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] rotate session', error);
    res.status(status).json({ error: error.message || 'Failed to rotate poll link' });
  }
});

app.get('/api/web-polls/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureWebPollsSchema(pool);
    const polls = await listWebPollsForEvent(pool, eventId);
    res.json({ polls });
  } catch (error) {
    console.error('[web-polls] list', error);
    res.status(500).json({ error: error.message || 'Failed to list polls' });
  }
});

app.post('/api/web-polls/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });
    await ensureWebPollsSchema(pool);
    const poll = await createWebPoll(pool, {
      eventId,
      question: req.body?.question,
      pollType: req.body?.poll_type ?? req.body?.pollType,
      options: req.body?.options,
      cueItemId: req.body?.cue_item_id ?? req.body?.cueItemId,
      displayStyle: req.body?.display_style ?? req.body?.displayStyle,
    });
    res.status(201).json({ poll });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[web-polls] create', error);
    res.status(status).json({ error: error.message || 'Failed to create poll' });
  }
});

// Pre-Flight / Show Checklist — BTS Crew + Admin (per event day)
app.get('/api/preflight-checklist/:eventId', async (req, res) => {
  if (!requirePreflightAccess(req, res)) return;
  try {
    const { eventId } = req.params;
    const day = normalizePreflightDay(req.query.day);
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden', message: 'No access to this event.' });
    }
    await ensurePreflightItemsForEvent(pool, eventId, day);
    const result = await pool.query(
      `SELECT id, event_id, day, section, label, sort_order, is_custom, is_checked,
              checked_by_user_id, checked_by_name, checked_at, note, created_at, updated_at
       FROM preflight_checklist_items
       WHERE event_id = $1 AND day = $2
       ORDER BY sort_order ASC, created_at ASC`,
      [eventId, day]
    );
    const items = result.rows;
    const checked = items.filter((i) => i.is_checked).length;
    res.json({
      day,
      items,
      progress: { total: items.length, checked, complete: items.length > 0 && checked === items.length },
    });
  } catch (error) {
    if (error.code === '42P01') {
      return res.status(503).json({
        error: 'Run migration 045_create_preflight_checklist.sql on Neon (or restart API to sync the table).',
      });
    }
    console.error('Error fetching preflight checklist:', error);
    res.status(500).json({ error: 'Failed to fetch preflight checklist' });
  }
});

app.patch('/api/preflight-checklist/:id', async (req, res) => {
  if (!requirePreflightAccess(req, res)) return;
  try {
    const { id } = req.params;
    const body = req.body || {};
    const existing = await pool.query(
      `SELECT * FROM preflight_checklist_items WHERE id = $1`,
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Checklist item not found' });
    }
    const row = existing.rows[0];
    if (!userCanAccessEvent(req.auth, row.event_id)) {
      return res.status(403).json({ error: 'Forbidden', message: 'No access to this event.' });
    }

    const updates = [];
    const values = [];
    let param = 1;

    if (body.is_checked !== undefined) {
      const checked = body.is_checked === true || body.is_checked === 'true' || body.is_checked === 1;
      updates.push(`is_checked = $${param++}`);
      values.push(checked);
      if (checked) {
        updates.push(`checked_by_user_id = $${param++}`);
        values.push(String(body.user_id || req.auth?.userId || ''));
        updates.push(`checked_by_name = $${param++}`);
        values.push(String(body.user_name || req.auth?.fullName || req.auth?.email || ''));
        updates.push('checked_at = NOW()');
      } else {
        updates.push('checked_by_user_id = NULL');
        updates.push('checked_by_name = NULL');
        updates.push('checked_at = NULL');
      }
    }

    if (body.note !== undefined) {
      updates.push(`note = $${param++}`);
      values.push(body.note == null ? null : String(body.note).trim() || null);
    }

    if (body.label !== undefined && row.is_custom) {
      const label = String(body.label || '').trim();
      if (!label) {
        return res.status(400).json({ error: 'label cannot be empty' });
      }
      updates.push(`label = $${param++}`);
      values.push(label);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No changes provided' });
    }

    updates.push('updated_at = NOW()');
    values.push(id);
    const result = await pool.query(
      `UPDATE preflight_checklist_items
       SET ${updates.join(', ')}
       WHERE id = $${param}
       RETURNING id, event_id, day, section, label, sort_order, is_custom, is_checked,
                 checked_by_user_id, checked_by_name, checked_at, note, created_at, updated_at`,
      values
    );
    res.json(result.rows[0]);
  } catch (error) {
    if (error.code === '42P01') {
      return res.status(503).json({
        error: 'Run migration 045_create_preflight_checklist.sql on Neon (or restart API to sync the table).',
      });
    }
    console.error('Error updating preflight checklist item:', error);
    res.status(500).json({ error: 'Failed to update checklist item' });
  }
});

app.post('/api/preflight-checklist', async (req, res) => {
  if (!requirePreflightAccess(req, res)) return;
  try {
    const { event_id, section, label, day } = req.body || {};
    const eventId = String(event_id || '').trim();
    const sectionName = String(section || '').trim();
    const itemLabel = String(label || '').trim();
    const dayNum = normalizePreflightDay(day);
    if (!eventId || !sectionName || !itemLabel) {
      return res.status(400).json({ error: 'event_id, section, and label are required' });
    }
    if (!userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden', message: 'No access to this event.' });
    }
    await ensurePreflightItemsForEvent(pool, eventId, dayNum);
    const maxOrder = await pool.query(
      `SELECT COALESCE(MAX(sort_order), -1) AS max_order
       FROM preflight_checklist_items WHERE event_id = $1 AND day = $2`,
      [eventId, dayNum]
    );
    const sortOrder = Number(maxOrder.rows[0]?.max_order ?? -1) + 1;
    const result = await pool.query(
      `INSERT INTO preflight_checklist_items
         (event_id, day, section, label, sort_order, is_custom, is_checked)
       VALUES ($1, $2, $3, $4, $5, TRUE, FALSE)
       RETURNING id, event_id, day, section, label, sort_order, is_custom, is_checked,
                 checked_by_user_id, checked_by_name, checked_at, note, created_at, updated_at`,
      [eventId, dayNum, sectionName, itemLabel, sortOrder]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '42P01') {
      return res.status(503).json({
        error: 'Run migration 045_create_preflight_checklist.sql on Neon (or restart API to sync the table).',
      });
    }
    console.error('Error creating preflight checklist item:', error);
    res.status(500).json({ error: 'Failed to add checklist item' });
  }
});

app.delete('/api/preflight-checklist/:id', async (req, res) => {
  if (!requirePreflightAccess(req, res)) return;
  try {
    const { id } = req.params;
    const existing = await pool.query(
      `SELECT id, event_id, is_custom FROM preflight_checklist_items WHERE id = $1`,
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Checklist item not found' });
    }
    const row = existing.rows[0];
    if (!userCanAccessEvent(req.auth, row.event_id)) {
      return res.status(403).json({ error: 'Forbidden', message: 'No access to this event.' });
    }
    if (!row.is_custom) {
      return res.status(400).json({ error: 'Only event-specific (custom) items can be deleted.' });
    }
    await pool.query(`DELETE FROM preflight_checklist_items WHERE id = $1`, [id]);
    res.json({ ok: true, id });
  } catch (error) {
    if (error.code === '42P01') {
      return res.status(503).json({
        error: 'Run migration 045_create_preflight_checklist.sql on Neon (or restart API to sync the table).',
      });
    }
    console.error('Error deleting preflight checklist item:', error);
    res.status(500).json({ error: 'Failed to delete checklist item' });
  }
});

const CATERING_NOTE_CATEGORIES = new Set(['general', 'break', 'plating', 'meal', 'other']);

function normalizeCateringNoteCategory(value) {
  const key = String(value || '').trim().toLowerCase();
  return CATERING_NOTE_CATEGORIES.has(key) ? key : 'general';
}

function canWriteCateringNotes(auth) {
  // Admin + Event Managers + BTS Crew write; catering users are read-only.
  if (!auth) return false;
  return !!(auth.isAdmin || auth.isEventManager || auth.isBtsCrew);
}

// Catering notes — shared board for catering role / EM / Admin
app.get('/api/catering-notes/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) {
      return res.status(400).json({ error: 'eventId is required' });
    }
    if (req.auth && !userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const result = await pool.query(
      `SELECT id, event_id, user_id, user_name, category, content, schedule_item_id, created_at, updated_at
       FROM catering_notes
       WHERE event_id = $1
       ORDER BY created_at ASC`,
      [eventId]
    );
    res.json({ notes: result.rows });
  } catch (error) {
    console.error('Error fetching catering notes:', error);
    res.status(500).json({ error: 'Failed to fetch catering notes' });
  }
});

app.post('/api/catering-notes', async (req, res) => {
  try {
    const { event_id, user_id, user_name, category, content, schedule_item_id } = req.body || {};
    const text = content != null ? String(content).trim() : '';
    if (!event_id || !user_id || !text) {
      return res.status(400).json({ error: 'event_id, user_id, and content are required' });
    }
    if (!canWriteCateringNotes(req.auth)) {
      return res.status(403).json({
        error: 'Only administrators and event managers can add or edit catering notes.',
      });
    }
    if (req.auth && !userCanAccessEvent(req.auth, event_id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const cat = normalizeCateringNoteCategory(category);
    const itemId =
      schedule_item_id == null || schedule_item_id === ''
        ? null
        : Number(schedule_item_id);
    const result = await pool.query(
      `INSERT INTO catering_notes
         (event_id, user_id, user_name, category, content, schedule_item_id, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       RETURNING id, event_id, user_id, user_name, category, content, schedule_item_id, created_at, updated_at`,
      [event_id, user_id, user_name || null, cat, text, Number.isFinite(itemId) ? itemId : null]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error creating catering note:', error);
    res.status(500).json({ error: 'Failed to create catering note' });
  }
});

app.patch('/api/catering-notes/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { content, category, schedule_item_id } = req.body || {};
    if (!id) {
      return res.status(400).json({ error: 'id is required' });
    }
    if (!canWriteCateringNotes(req.auth)) {
      return res.status(403).json({
        error: 'Only administrators and event managers can add or edit catering notes.',
      });
    }
    const updates = [];
    const params = [];
    if (content != null) {
      const text = String(content).trim();
      if (!text) {
        return res.status(400).json({ error: 'content cannot be empty' });
      }
      params.push(text);
      updates.push(`content = $${params.length}`);
    }
    if (category != null) {
      params.push(normalizeCateringNoteCategory(category));
      updates.push(`category = $${params.length}`);
    }
    if (schedule_item_id !== undefined) {
      const itemId =
        schedule_item_id == null || schedule_item_id === ''
          ? null
          : Number(schedule_item_id);
      params.push(Number.isFinite(itemId) ? itemId : null);
      updates.push(`schedule_item_id = $${params.length}`);
    }
    if (updates.length === 0) {
      return res.status(400).json({ error: 'content, category, or schedule_item_id is required' });
    }
    updates.push('updated_at = NOW()');
    params.push(id);
    const result = await pool.query(
      `UPDATE catering_notes
       SET ${updates.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, event_id, user_id, user_name, category, content, schedule_item_id, created_at, updated_at`,
      params
    );
    if (!result.rows[0]) {
      return res.status(404).json({ error: 'Note not found' });
    }
    if (req.auth && !userCanAccessEvent(req.auth, result.rows[0].event_id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating catering note:', error);
    res.status(500).json({ error: 'Failed to update catering note' });
  }
});

app.delete('/api/catering-notes/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ error: 'id is required' });
    }
    if (!canWriteCateringNotes(req.auth)) {
      return res.status(403).json({
        error: 'Only administrators and event managers can add or edit catering notes.',
      });
    }
    const existing = await pool.query(
      `SELECT id, event_id FROM catering_notes WHERE id = $1`,
      [id]
    );
    if (!existing.rows[0]) {
      return res.status(404).json({ error: 'Note not found' });
    }
    if (req.auth && !userCanAccessEvent(req.auth, existing.rows[0].event_id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    await pool.query(`DELETE FROM catering_notes WHERE id = $1`, [id]);
    res.json({
      ok: true,
      deleted: 1,
      id: existing.rows[0].id,
      event_id: existing.rows[0].event_id,
    });
  } catch (error) {
    console.error('Error deleting catering note:', error);
    res.status(500).json({ error: 'Failed to delete catering note' });
  }
});

// Content Review endpoints (Neon: content_review_data)

async function loadCalendarEventName(pool, eventId) {
  try {
    const r = await pool.query(`SELECT name FROM calendar_events WHERE id = $1 LIMIT 1`, [eventId]);
    return r.rows[0]?.name || 'Event';
  } catch {
    return 'Event';
  }
}

function queueContentReviewActivityEmails(pool, opts) {
  scheduleContentReviewDigestNotifications(pool, opts);
}

app.get('/api/content-review/:eventId/assignees', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (req.auth && !userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const assignees = await getEventAssignees(pool, eventId);
    const canManage = canManageContentReviewAssignees(req.auth);
    let candidates = { creative: [], production: [] };
    if (canManage) {
      const all = await listAssigneeCandidates(pool);
      candidates = {
        creative: all.filter(isCreativeAssigneeCandidate),
        production: all.filter(isProductionAssigneeCandidate),
      };
    }
    res.json({
      event_id: eventId,
      assignees,
      candidates,
      can_manage: canManage,
      max_per_role: MAX_ASSIGNEES_PER_ROLE,
    });
  } catch (error) {
    console.error('Error loading content review assignees:', error);
    if (error.code === '42P01') {
      return res.status(503).json({
        error: 'event_content_review_assignees table missing — run migration 057 on Neon',
      });
    }
    res.status(500).json({ error: 'Failed to load content review assignees' });
  }
});

app.put('/api/content-review/:eventId/assignees', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!canManageContentReviewAssignees(req.auth)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (req.auth && !userCanAccessEvent(req.auth, eventId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const body = req.body || {};
    const result = await replaceEventAssignees(
      pool,
      eventId,
      {
        creative: body.creative,
        production: body.production,
      },
      req.auth?.accessId || null
    );
    if (result.error) {
      return res.status(400).json({ error: result.error });
    }
    const eventName = await loadCalendarEventName(pool, eventId);
    if (result.newlyAssigned?.length) {
      void notifyContentReviewAssignedBatch(result.newlyAssigned, { eventName, eventId }).catch((err) => {
        console.warn('[content-review-notify] assignment email failed:', err.message || err);
      });
    }
    res.json({
      event_id: eventId,
      assignees: result.assignees,
      max_per_role: MAX_ASSIGNEES_PER_ROLE,
    });
  } catch (error) {
    console.error('Error saving content review assignees:', error);
    res.status(500).json({ error: 'Failed to save content review assignees' });
  }
});

app.get('/api/content-review/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    let result;
    try {
      result = await pool.query('SELECT * FROM content_review_data WHERE event_id = $1', [eventId]);
    } catch (selectErr) {
      if (selectErr.code === '42703' && /creative_cue_pages/i.test(String(selectErr.message || ''))) {
        result = await pool.query(
          `SELECT event_id, reviews, stream_url, creative_pdf_url, active_stage, side_rail_width_px,
                  last_modified_by, last_modified_by_name, updated_at
           FROM content_review_data WHERE event_id = $1`,
          [eventId]
        );
      } else {
        throw selectErr;
      }
    }
    if (result.rows.length === 0) {
      return res.json({
        event_id: eventId,
        reviews: {},
        stream_url: null,
        creative_pdf_url: null,
        creative_cue_pages: {},
        active_stage: 'creative',
        side_rail_width_px: null,
      });
    }
    const row = result.rows[0];
    const creativePdfUrl = await resolveCreativePdfUrl(eventId, row.creative_pdf_url || null);
    res.json({
      event_id: row.event_id,
      reviews: row.reviews || {},
      stream_url: row.stream_url || null,
      creative_pdf_url: creativePdfUrl,
      creative_cue_pages: row.creative_cue_pages && typeof row.creative_cue_pages === 'object' ? row.creative_cue_pages : {},
      active_stage: row.active_stage === 'ros' ? 'ros' : 'creative',
      side_rail_width_px: row.side_rail_width_px ?? null,
      last_modified_by: row.last_modified_by,
      last_modified_by_name: row.last_modified_by_name,
      updated_at: row.updated_at,
    });
  } catch (error) {
    console.error('Error fetching content review data:', error);
    if (error.code === '42P01') {
      return res.status(503).json({
        error: 'content_review_data table missing — run migrations/025_create_content_review_data.sql on Neon',
      });
    }
    res.status(500).json({ error: 'Failed to fetch content review data' });
  }
});

/** Merge creative-only contributor updates into existing review JSON (creative responses + edits_made only). */
function sanitizeCreativeResponseComments(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const text = String(item.text ?? '').trim().slice(0, 10000);
    if (!text) continue;
    out.push({
      id: String(item.id ?? '').slice(0, 80) || `c-${out.length}`,
      text,
      createdAt: String(item.createdAt ?? '').slice(0, 40),
      createdBy: String(item.createdBy ?? '').slice(0, 200),
      createdById: String(item.createdById ?? '').slice(0, 80),
    });
    if (out.length >= 200) break;
  }
  return out;
}

function mergeCreativeContributorReviews(currentReviews, incomingReviews, modifierName, modifierId) {
  const merged =
    currentReviews && typeof currentReviews === 'object'
      ? JSON.parse(JSON.stringify(currentReviews))
      : {};
  if (!incomingReviews || typeof incomingReviews !== 'object') {
    return { error: 'reviews object is required.' };
  }

  const now = new Date().toISOString();
  const by = String(modifierName || modifierId || 'creative').slice(0, 200);
  let anyChanged = false;

  for (const [key, val] of Object.entries(incomingReviews)) {
    if (!val || typeof val !== 'object') continue;
    const incomingCreative = val.creative;
    if (!incomingCreative || typeof incomingCreative !== 'object') continue;

    const storeKey = String(key);
    const existing = merged[storeKey] || merged[key] || { creative: {}, ros: {} };
    const creative =
      existing.creative && typeof existing.creative === 'object' ? { ...existing.creative } : {};
    const ros = existing.ros && typeof existing.ros === 'object' ? { ...existing.ros } : {};
    let itemChanged = false;

    if (incomingCreative.responseComments !== undefined) {
      const nextComments = sanitizeCreativeResponseComments(incomingCreative.responseComments);
      const prevComments = sanitizeCreativeResponseComments(creative.responseComments);
      if (JSON.stringify(nextComments) !== JSON.stringify(prevComments)) {
        creative.responseComments = nextComments;
        creative.response = '';
        creative.updatedAt = now;
        creative.updatedBy = by;
        itemChanged = true;
      }
    } else if (incomingCreative.response !== undefined) {
      const nextResponse = String(incomingCreative.response ?? '').slice(0, 10000);
      if (nextResponse !== String(creative.response ?? '')) {
        creative.response = nextResponse;
        creative.updatedAt = now;
        creative.updatedBy = by;
        itemChanged = true;
      }
    }
    if (incomingCreative.status === 'edits_made' && creative.status !== 'edits_made') {
      creative.status = 'edits_made';
      creative.updatedAt = now;
      creative.updatedBy = by;
      itemChanged = true;
    }

    if (itemChanged) {
      merged[storeKey] = { creative, ros };
      anyChanged = true;
    }
  }

  if (!anyChanged) {
    return { error: 'No allowed creative review updates in payload.' };
  }
  return { reviews: merged };
}

app.put('/api/content-review/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (isCreativeOnlyAuth(req.auth)) {
      if (!userCanAccessEvent(req.auth, eventId)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      const { reviews, creative_cue_pages, last_modified_by, last_modified_by_name } = req.body || {};
      const current = await pool.query(
        'SELECT reviews, creative_cue_pages FROM content_review_data WHERE event_id = $1 LIMIT 1',
        [eventId]
      );
      const hasReviewsPayload = reviews != null && typeof reviews === 'object';
      const hasCuePagesPayload =
        creative_cue_pages != null && typeof creative_cue_pages === 'object' && !Array.isArray(creative_cue_pages);

      let nextReviews = current.rows[0]?.reviews || {};
      let reviewsChanged = false;
      if (hasReviewsPayload) {
        const mergeResult = mergeCreativeContributorReviews(
          current.rows[0]?.reviews,
          reviews,
          last_modified_by_name,
          last_modified_by
        );
        // Ignore "no review field changes" when this save is mainly cue-page map / autosave noise.
        if (mergeResult.error && !hasCuePagesPayload) {
          return res.status(400).json({ error: mergeResult.error });
        }
        if (!mergeResult.error) {
          nextReviews = mergeResult.reviews;
          reviewsChanged = true;
        }
      } else if (!hasCuePagesPayload) {
        return res.status(400).json({ error: 'reviews object is required.' });
      }

      const nextCuePages = hasCuePagesPayload
        ? creative_cue_pages
        : current.rows[0]?.creative_cue_pages && typeof current.rows[0].creative_cue_pages === 'object'
          ? current.rows[0].creative_cue_pages
          : {};

      const reviewsJson = JSON.stringify(nextReviews);
      const cuePagesJson = JSON.stringify(nextCuePages || {});
      const result = await pool.query(
        `INSERT INTO content_review_data (
           event_id, reviews, creative_cue_pages, last_modified_by, last_modified_by_name, updated_at
         ) VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, NOW())
         ON CONFLICT (event_id) DO UPDATE SET
           reviews = EXCLUDED.reviews,
           creative_cue_pages = EXCLUDED.creative_cue_pages,
           last_modified_by = EXCLUDED.last_modified_by,
           last_modified_by_name = EXCLUDED.last_modified_by_name,
           updated_at = NOW()
         RETURNING *`,
        [eventId, reviewsJson, cuePagesJson, last_modified_by || null, last_modified_by_name || null]
      );
      const row = result.rows[0];
      const creativePdfUrl = await resolveCreativePdfUrl(eventId, row.creative_pdf_url || null);
      const payload = {
        event_id: row.event_id,
        reviews: row.reviews || {},
        stream_url: row.stream_url || null,
        creative_pdf_url: creativePdfUrl,
        creative_cue_pages:
          row.creative_cue_pages && typeof row.creative_cue_pages === 'object' ? row.creative_cue_pages : {},
        active_stage: row.active_stage === 'ros' ? 'ros' : 'creative',
        side_rail_width_px: row.side_rail_width_px ?? null,
        updated_at: row.updated_at,
      };
      broadcastUpdate(eventId, 'contentReviewDataUpdated', payload);
      if (reviewsChanged) {
        queueContentReviewActivityEmails(pool, {
          eventId,
          beforeReviews: current.rows[0]?.reviews || {},
          afterReviews: nextReviews,
          modifierAccessId: last_modified_by || req.auth?.accessId || null,
          modifierName: last_modified_by_name || null,
        });
      }
      return res.json(payload);
    }
    const {
      reviews,
      stream_url,
      creative_pdf_url,
      creative_cue_pages,
      active_stage,
      side_rail_width_px,
      last_modified_by,
      last_modified_by_name,
    } = req.body || {};

    const beforeReviewRow = await pool.query(
      'SELECT reviews FROM content_review_data WHERE event_id = $1 LIMIT 1',
      [eventId]
    );
    const beforeReviews = beforeReviewRow.rows[0]?.reviews || {};

    let nextCreativePdfValue = creative_pdf_url ?? null;
    if (nextCreativePdfValue && !isCreativeFileRef(nextCreativePdfValue) && isLikelySignedStorageUrl(nextCreativePdfValue)) {
      const current = await pool.query(
        'SELECT creative_pdf_url FROM content_review_data WHERE event_id = $1 LIMIT 1',
        [eventId]
      );
      const currentRef = current.rows[0]?.creative_pdf_url || null;
      if (isCreativeFileRef(currentRef)) {
        nextCreativePdfValue = currentRef;
      }
    }

    const reviewsJson =
      reviews != null && typeof reviews === 'object' ? JSON.stringify(reviews) : '{}';
    const stage = active_stage === 'ros' ? 'ros' : 'creative';
    const cuePagesJson =
      creative_cue_pages != null && typeof creative_cue_pages === 'object'
        ? JSON.stringify(creative_cue_pages)
        : null;

    let result;
    try {
      if (cuePagesJson != null) {
        result = await pool.query(
          `INSERT INTO content_review_data (
             event_id, reviews, stream_url, creative_pdf_url, creative_cue_pages, active_stage, side_rail_width_px,
             last_modified_by, last_modified_by_name, updated_at
           ) VALUES ($1, $2::jsonb, $3, $4, $5::jsonb, $6, $7, $8, $9, NOW())
           ON CONFLICT (event_id) DO UPDATE SET
             reviews = EXCLUDED.reviews,
             stream_url = EXCLUDED.stream_url,
             creative_pdf_url = EXCLUDED.creative_pdf_url,
             creative_cue_pages = EXCLUDED.creative_cue_pages,
             active_stage = EXCLUDED.active_stage,
             side_rail_width_px = EXCLUDED.side_rail_width_px,
             last_modified_by = EXCLUDED.last_modified_by,
             last_modified_by_name = EXCLUDED.last_modified_by_name,
             updated_at = NOW()
           RETURNING *`,
          [
            eventId,
            reviewsJson,
            stream_url ?? null,
            nextCreativePdfValue,
            cuePagesJson,
            stage,
            side_rail_width_px != null ? parseInt(side_rail_width_px, 10) : null,
            last_modified_by || null,
            last_modified_by_name || null,
          ]
        );
      } else {
        result = await pool.query(
          `INSERT INTO content_review_data (
             event_id, reviews, stream_url, creative_pdf_url, active_stage, side_rail_width_px,
             last_modified_by, last_modified_by_name, updated_at
           ) VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7, $8, NOW())
           ON CONFLICT (event_id) DO UPDATE SET
             reviews = EXCLUDED.reviews,
             stream_url = EXCLUDED.stream_url,
             creative_pdf_url = EXCLUDED.creative_pdf_url,
             active_stage = EXCLUDED.active_stage,
             side_rail_width_px = EXCLUDED.side_rail_width_px,
             last_modified_by = EXCLUDED.last_modified_by,
             last_modified_by_name = EXCLUDED.last_modified_by_name,
             updated_at = NOW()
           RETURNING *`,
          [
            eventId,
            reviewsJson,
            stream_url ?? null,
            nextCreativePdfValue,
            stage,
            side_rail_width_px != null ? parseInt(side_rail_width_px, 10) : null,
            last_modified_by || null,
            last_modified_by_name || null,
          ]
        );
      }
    } catch (updateErr) {
      if (updateErr.code === '42703' && /creative_cue_pages/i.test(String(updateErr.message || ''))) {
        result = await pool.query(
          `INSERT INTO content_review_data (
             event_id, reviews, stream_url, creative_pdf_url, active_stage, side_rail_width_px,
             last_modified_by, last_modified_by_name, updated_at
           ) VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7, $8, NOW())
           ON CONFLICT (event_id) DO UPDATE SET
             reviews = EXCLUDED.reviews,
             stream_url = EXCLUDED.stream_url,
             creative_pdf_url = EXCLUDED.creative_pdf_url,
             active_stage = EXCLUDED.active_stage,
             side_rail_width_px = EXCLUDED.side_rail_width_px,
             last_modified_by = EXCLUDED.last_modified_by,
             last_modified_by_name = EXCLUDED.last_modified_by_name,
             updated_at = NOW()
           RETURNING *`,
          [
            eventId,
            reviewsJson,
            stream_url ?? null,
            nextCreativePdfValue,
            stage,
            side_rail_width_px != null ? parseInt(side_rail_width_px, 10) : null,
            last_modified_by || null,
            last_modified_by_name || null,
          ]
        );
      } else {
        throw updateErr;
      }
    }

    const row = result.rows[0];
    const creativePdfUrl = await resolveCreativePdfUrl(eventId, row.creative_pdf_url || null);
    const payload = {
      event_id: row.event_id,
      reviews: row.reviews || {},
      stream_url: row.stream_url || null,
      creative_pdf_url: creativePdfUrl,
      creative_cue_pages: row.creative_cue_pages && typeof row.creative_cue_pages === 'object' ? row.creative_cue_pages : {},
      active_stage: row.active_stage === 'ros' ? 'ros' : 'creative',
      side_rail_width_px: row.side_rail_width_px ?? null,
      updated_at: row.updated_at,
    };
    broadcastUpdate(eventId, 'contentReviewDataUpdated', payload);
    queueContentReviewActivityEmails(pool, {
      eventId,
      beforeReviews,
      afterReviews: row.reviews || {},
      modifierAccessId: last_modified_by || req.auth?.accessId || null,
      modifierName: last_modified_by_name || null,
    });
    res.json(payload);
  } catch (error) {
    console.error('Error saving content review data:', error);
    if (error.code === '42P01') {
      return res.status(503).json({
        error: 'content_review_data table missing — run migrations/025_create_content_review_data.sql on Neon',
      });
    }
    res.status(500).json({ error: 'Failed to save content review data' });
  }
});

app.post(
  '/api/content-review/:eventId/creative-file',
  (req, res, next) => {
    creativeReviewUpload.single('file')(req, res, (err) => {
      if (!err) return next();
      const msg = err.message || 'Upload failed';
      const status = /file too large/i.test(msg) ? 413 : 400;
      return res.status(status).json({
        error:
          status === 413
            ? `File is too large. Max size is ${Math.round(CREATIVE_REVIEW_MAX_FILE_BYTES / (1024 * 1024))} MB.`
            : msg,
      });
    });
  },
  async (req, res) => {
    try {
      if (!isBucketConfigured()) {
        return res.status(503).json({
          error: 'Platform file storage is not configured yet. Use a URL until bucket credentials are available.',
        });
      }
      const { eventId } = req.params;
      if (!eventId) {
        return res.status(400).json({ error: 'eventId is required' });
      }
      if (req.auth && !userCanAccessEvent(req.auth, eventId)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      // Creative assignees (and admins/managers) may upload the deck used for review.
      if (!req.file?.buffer || !creativeFileAllowed(req.file)) {
        return res.status(400).json({ error: 'No file uploaded or unsupported file type.' });
      }

      await ensureEventCueFilesSchema(pool);
      const originalName = safeOriginalName(req.file.originalname || 'creative-file');
      const fileId = crypto.randomUUID();
      const objectKey = `content-review/${eventId}/${fileId}/${originalName}`;
      const createdAt = new Date();
      const expiresAt = new Date(createdAt.getTime());
      expiresAt.setMonth(expiresAt.getMonth() + 4);
      const auth = req.auth || {};
      const uploaderId = auth.userId || auth.email || auth.accessId || null;
      const uploaderName = auth.fullName || auth.email || auth.userName || null;

      const s3 = getS3();
      const { bucket } = getBucketConfig();
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: objectKey,
          Body: req.file.buffer,
          ContentType: req.file.mimetype || 'application/octet-stream',
        })
      );

      await pool.query(
        `INSERT INTO public.event_cue_files (
           id, event_id, item_id, object_key, original_name, mime_type, size_bytes,
           uploaded_by, uploaded_by_name, created_at, expires_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          fileId,
          eventId,
          0,
          objectKey,
          originalName,
          req.file.mimetype || null,
          req.file.size || req.file.buffer.length,
          uploaderId,
          uploaderName,
          createdAt.toISOString(),
          expiresAt.toISOString(),
        ]
      );

      const fileRef = creativeFileRef(fileId);
      const upsert = await pool.query(
        `INSERT INTO content_review_data (
           event_id, reviews, stream_url, creative_pdf_url, active_stage, side_rail_width_px,
           last_modified_by, last_modified_by_name, updated_at
         ) VALUES ($1, '{}'::jsonb, NULL, $2, 'creative', NULL, $3, $4, NOW())
         ON CONFLICT (event_id) DO UPDATE SET
           creative_pdf_url = EXCLUDED.creative_pdf_url,
           last_modified_by = EXCLUDED.last_modified_by,
           last_modified_by_name = EXCLUDED.last_modified_by_name,
           updated_at = NOW()
         RETURNING *`,
        [eventId, fileRef, uploaderId, uploaderName]
      );
      const row = upsert.rows[0];
      const creativePdfUrl = await resolveCreativePdfUrl(eventId, row.creative_pdf_url || null);
      const payload = {
        event_id: row.event_id,
        reviews: row.reviews || {},
        stream_url: row.stream_url || null,
        creative_pdf_url: creativePdfUrl,
        active_stage: row.active_stage === 'ros' ? 'ros' : 'creative',
        side_rail_width_px: row.side_rail_width_px ?? null,
        updated_at: row.updated_at,
      };
      broadcastUpdate(eventId, 'contentReviewDataUpdated', payload);
      res.status(201).json({
        ok: true,
        creative_pdf_url: creativePdfUrl,
        file: {
          id: fileId,
          original_name: originalName,
          mime_type: req.file.mimetype || null,
          size_bytes: req.file.size || req.file.buffer.length,
        },
      });
    } catch (error) {
      console.error('Error uploading content review creative file:', error);
      res.status(500).json({ error: error.message || 'Failed to upload creative file' });
    }
  }
);

// Indented Cues endpoints
app.get('/api/indented-cues/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const result = await pool.query(
      'SELECT * FROM indented_cues WHERE event_id = $1',
      [eventId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching indented cues:', error);
    res.status(500).json({ error: 'Failed to fetch indented cues' });
  }
});

app.post('/api/indented-cues', async (req, res) => {
  try {
    const { event_id, item_id, parent_item_id, user_id, user_name, user_role } = req.body;
    
    if (!event_id || !item_id || !parent_item_id || !user_id) {
      return res.status(400).json({ error: 'event_id, item_id, parent_item_id, and user_id are required' });
    }
    
    const result = await pool.query(
      `INSERT INTO indented_cues (event_id, item_id, parent_item_id, user_id, user_name, user_role, indented_at) 
       VALUES ($1, $2, $3, $4, $5, $6, NOW()) RETURNING *`,
      [
        event_id, 
        item_id, 
        parent_item_id,
        user_id,
        user_name || 'Unknown User',
        user_role || 'VIEWER'
      ]
    );
    
    // Broadcast update via SSE
    broadcastUpdate(event_id, 'indentedCuesUpdated', result.rows[0]);
    
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error marking cue as indented:', error);
    res.status(500).json({ error: 'Failed to mark cue as indented' });
  }
});

// Delete all indented cues for an event
app.delete('/api/indented-cues/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    console.log(`🗑️ Deleting all indented cues for event: ${eventId}`);
    
    const result = await pool.query(
      'DELETE FROM indented_cues WHERE event_id = $1 RETURNING *',
      [eventId]
    );
    
    console.log(`✅ Deleted ${result.rows.length} indented cues from Neon database for event: ${eventId}`);
    
    // Broadcast update via SSE
    broadcastUpdate(eventId, 'indentedCuesUpdated', { cleared: true, count: result.rows.length });
    
    res.status(204).send();
  } catch (error) {
    console.error('❌ Error clearing all indented cues from Neon:', error);
    res.status(500).json({ error: 'Failed to clear all indented cues' });
  }
});

// Delete a single indented cue
app.delete('/api/indented-cues/:eventId/:itemId', async (req, res) => {
  try {
    const { eventId, itemId } = req.params;
    const result = await pool.query(
      'DELETE FROM indented_cues WHERE event_id = $1 AND item_id = $2 RETURNING *',
      [eventId, itemId]
    );
    
    // Broadcast update via SSE
    broadcastUpdate(eventId, 'indentedCuesUpdated', { removed: true, itemId });
    
    res.status(204).send();
  } catch (error) {
    console.error('Error removing indented cue:', error);
    res.status(500).json({ error: 'Failed to remove indented cue' });
  }
});

// Active Timers endpoints
app.get('/api/active-timers/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!UUID_RE.test(String(eventId))) {
      return res.json([]);
    }
    const result = await pool.query(
      `SELECT *,
        CASE
          WHEN is_running = true AND started_at IS NOT NULL AND started_at < TIMESTAMPTZ '2090-01-01'
          THEN EXTRACT(EPOCH FROM (NOW() - started_at))::integer
          ELSE COALESCE(elapsed_seconds, 0)
        END AS elapsed_seconds
       FROM active_timers
       WHERE event_id = $1
         AND is_active IS NOT FALSE
         AND COALESCE(timer_state, '') <> 'stopped'
       ORDER BY updated_at DESC LIMIT 1`,
      [eventId]
    );
    const rows = [];
    for (const row of result.rows) {
      const maybeStopped = await autoStopEndShowTimerIfExpired(eventId, row);
      if (
        maybeStopped &&
        maybeStopped.is_running !== true &&
        maybeStopped.timer_state === 'stopped'
      ) {
        // Expired EndShow — omit from active list (clients get timerStopped broadcast).
        continue;
      }
      rows.push(
        applyAvPlayoutMeta(eventId, applyMittiMeta(eventId, applyResolumeMeta(eventId, maybeStopped)))
      );
    }
    // Do not broadcast on GET — every fetch was pushing activeTimersUpdated to all clients and clearing loaded timers
    res.json(rows);
  } catch (error) {
    console.error('Error fetching active timers:', error);
    res.status(500).json({ error: 'Failed to fetch active timers' });
  }
});

app.post('/api/active-timers', async (req, res) => {
  try {
    const { event_id, item_id, user_id, timer_state, is_active, is_running, started_at, last_loaded_cue_id, cue_is, duration_seconds } = req.body;

    if (!event_id || !UUID_RE.test(String(event_id))) {
      return res.status(400).json({
        error: 'event_id must be a valid UUID. Quick Mode must register a calendar event first.'
      });
    }
    await ensureCalendarEventExists(event_id, `Quick Mode ${event_id}`);

    // Same cue already running → keep started_at (blocks multi-tab PreShow restarts).
    if (timer_state === 'running' && item_id != null) {
      const existingRunning = await pool.query(
        `SELECT * FROM active_timers
         WHERE event_id = $1
           AND item_id = $2
           AND is_running = true
           AND is_active IS NOT FALSE
           AND COALESCE(timer_state, '') <> 'stopped'
         LIMIT 1`,
        [event_id, item_id]
      );
      if (existingRunning.rows[0]) {
        const row = applyAvPlayoutMeta(
          event_id,
          applyMittiMeta(event_id, applyResolumeMeta(event_id, existingRunning.rows[0]))
        );
        console.log('⏰ active-timers: same cue already running — not resetting started_at', {
          event_id,
          item_id,
          started_at: row.started_at,
        });
        broadcastUpdate(event_id, 'timerUpdated', row);
        return res.json(row);
      }
    }
    
    // Provide default values for required fields
    const user_name = 'Unknown User';
    const user_role = 'OPERATOR';
    
    // Determine if we should use SQL NOW() for started_at to avoid clock drift
    const useServerTime = !started_at || started_at === 'null';
    
    // Handle started_at based on timer state
    let started_at_value;
    if (timer_state === 'running') {
      // For running timers, use provided started_at or we'll use SQL NOW() below
      started_at_value = (started_at && started_at !== 'null') ? started_at : null;
    } else {
      // For loaded timers, use a placeholder timestamp (NOT NULL constraint requires a value)
      started_at_value = (started_at && started_at !== 'null') ? started_at : '2099-12-31T23:59:59.999Z';
    }
    
    console.log('🔄 Processing active timer request:', {
      event_id, item_id, timer_state, is_active, is_running, 
      started_at_original: started_at, started_at_value, useServerTime, duration_seconds
    });
    
    // Build SQL query - use NOW() for started_at when starting timer to avoid clock drift
    let query, params;
    if (useServerTime && timer_state === 'running') {
      // Use SQL NOW() for perfect server time sync
      query = `INSERT INTO active_timers (event_id, item_id, user_id, user_name, user_role, timer_state, is_active, is_running, started_at, last_loaded_cue_id, cue_is, duration_seconds, elapsed_seconds, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9, $10, $11, $12, NOW(), NOW())
       ON CONFLICT (event_id) 
       DO UPDATE SET 
         item_id = EXCLUDED.item_id,
         user_id = EXCLUDED.user_id,
         user_name = EXCLUDED.user_name,
         user_role = EXCLUDED.user_role,
         timer_state = EXCLUDED.timer_state,
         is_active = EXCLUDED.is_active,
         is_running = EXCLUDED.is_running,
         started_at = NOW(),
         last_loaded_cue_id = EXCLUDED.last_loaded_cue_id,
         cue_is = EXCLUDED.cue_is,
         duration_seconds = EXCLUDED.duration_seconds,
         elapsed_seconds = EXCLUDED.elapsed_seconds,
         updated_at = NOW()
       RETURNING *`;
      params = [event_id, item_id, user_id, user_name, user_role, timer_state, is_active, is_running, last_loaded_cue_id, cue_is, duration_seconds ?? 300, 0];
    } else {
      // Use provided started_at
      query = `INSERT INTO active_timers (event_id, item_id, user_id, user_name, user_role, timer_state, is_active, is_running, started_at, last_loaded_cue_id, cue_is, duration_seconds, elapsed_seconds, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW())
       ON CONFLICT (event_id) 
       DO UPDATE SET 
         item_id = EXCLUDED.item_id,
         user_id = EXCLUDED.user_id,
         user_name = EXCLUDED.user_name,
         user_role = EXCLUDED.user_role,
         timer_state = EXCLUDED.timer_state,
         is_active = EXCLUDED.is_active,
         is_running = EXCLUDED.is_running,
         started_at = EXCLUDED.started_at,
         last_loaded_cue_id = EXCLUDED.last_loaded_cue_id,
         cue_is = EXCLUDED.cue_is,
         duration_seconds = EXCLUDED.duration_seconds,
         elapsed_seconds = EXCLUDED.elapsed_seconds,
         updated_at = NOW()
       RETURNING *`;
      params = [event_id, item_id, user_id, user_name, user_role, timer_state, is_active, is_running, started_at_value, last_loaded_cue_id, cue_is, duration_seconds ?? 300, 0];
    }
    
    const result = await pool.query(query, params);
    
    // For debugging: log what we're broadcasting
    console.log('⏰ Timer sync debug:', {
      timer_state,
      db_started_at: result.rows[0].started_at,
      db_elapsed_seconds: result.rows[0].elapsed_seconds,
      duration_seconds: result.rows[0].duration_seconds,
      is_running: result.rows[0].is_running
    });
    
    // Use the elapsed_seconds from the database (which we set to 0 in the SQL)
    // Don't recalculate - it adds delay!
    const timerData = applyAvPlayoutMeta(
      event_id,
      applyMittiMeta(event_id, applyResolumeMeta(event_id, result.rows[0]))
    );
    
    // Broadcast update via WebSocket with database elapsed_seconds
    recordCueActualStart(event_id, timerData);
    const followState = timerData?.timer_state || timer_state || '';
    if (followState === 'running' || followState === 'loaded') {
      void resolveAndBroadcastScriptCueFollow(event_id, timerData.item_id ?? item_id);
    }
    if (followState === 'loaded') {
      void applyDsmLayoutFromLoadedCue(event_id, timerData.item_id ?? item_id);
    }
    broadcastUpdate(event_id, 'timerUpdated', timerData);
    
    res.status(201).json(timerData);
  } catch (error) {
    console.error('Error saving active timer:', error.message || error);
    res.status(500).json({ error: 'Failed to save active timer' });
  }
});

// Stop all timers for an event
app.put('/api/active-timers/stop-all', async (req, res) => {
  try {
    const { event_id, user_id, user_name, user_role, skip_complete } = req.body;
    // LOAD/JUMP replace passes skip_complete so clients never grey prior cues.
    const skipComplete = skip_complete !== false;
    if (skipComplete) {
      // LOAD/JUMP replace — do not allow completed_cues POSTs for this window.
      armLoadReplaceGuard(event_id, { ms: 6000, reason: 'stop_all_load_replace' });
    }
    
    // Stop the single active timer for the event
    const result = await pool.query(
      `UPDATE active_timers 
       SET is_running = false, is_active = false, timer_state = 'stopped',
           user_id = COALESCE($2, user_id), user_name = COALESCE($3, user_name), user_role = COALESCE($4, user_role),
           updated_at = NOW()
       WHERE event_id = $1
       RETURNING *`,
      [event_id, user_id, user_name, user_role]
    );
    
    // Broadcast update via WebSocket (include event_id so clients can verify).
    // skipComplete: true = replace/clear only — do not mark cues completed.
    broadcastUpdate(event_id, 'timersStopped', {
      count: result.rows.length,
      event_id,
      skipComplete: !!skipComplete,
      reason: skipComplete ? 'load_replace' : 'stop_all',
    });
    
    res.json({ 
      success: true, 
      stoppedCount: result.rows.length,
      message: `Stopped ${result.rows.length} active timers`
    });
  } catch (error) {
    console.error('Error stopping all timers:', error);
    res.status(500).json({ error: 'Failed to stop all timers' });
  }
});

// Stop a specific timer
app.put('/api/active-timers/stop', async (req, res) => {
  try {
    const { event_id, item_id, user_id, user_name, user_role, skip_complete } = req.body;
    // Explicit Stop completes the cue. LOAD/JUMP must use stop-all (skip_complete), not this.
    const skipComplete = skip_complete === true;
    
    // Get timer data BEFORE stopping to calculate overtime
    const timerBeforeStop = await pool.query(
      'SELECT * FROM active_timers WHERE event_id = $1 AND item_id = $2',
      [event_id, item_id]
    );
    
    // Update the single active timer record for this event
    const result = await pool.query(
      `UPDATE active_timers 
       SET is_running = false, is_active = false, timer_state = 'stopped', 
           user_id = COALESCE($3, user_id), user_name = COALESCE($4, user_name), user_role = COALESCE($5, user_role),
           updated_at = NOW()
       WHERE event_id = $1 AND (item_id = $2 OR item_id IS NULL)
       RETURNING *`,
      [event_id, item_id, user_id, user_name, user_role]
    );
    
    // Calculate and save overtime if timer was running (In-Show only; skip EndShow — those stop at 00:00).
    if (timerBeforeStop.rows.length > 0 && timerBeforeStop.rows[0].is_running) {
      const timer = timerBeforeStop.rows[0];
      const endShowType = await getScheduleItemProgramType(event_id, item_id);
      if (isEndShowProgramType(endShowType)) {
        console.log(`🛑 Server: EndShow stop for item ${item_id} — skipping overtime save`);
      } else if ((await getEventShowMode(event_id)) !== 'in-show') {
        console.log(
          `⏱️ Server: Rehearsal mode — skipping overtime save for item ${item_id}`
        );
      } else {
        const startedAt = new Date(timer.started_at);
        const stoppedAt = new Date();
        const actualSeconds = Math.floor((stoppedAt - startedAt) / 1000);
        const scheduledSeconds = timer.duration_seconds || 0;
        const overtimeMinutes = Math.round((actualSeconds - scheduledSeconds) / 60);

        if (Math.abs(overtimeMinutes) >= 1) {
          console.log(`⏰ Server: Overtime detected: ${overtimeMinutes} minutes for item ${item_id}`);

          // Save overtime to database
          await pool.query(
            `INSERT INTO overtime_minutes (event_id, item_id, overtime_minutes, created_at, updated_at)
             VALUES ($1, $2, $3, NOW(), NOW())
             ON CONFLICT (event_id, item_id)
             DO UPDATE SET
               overtime_minutes = EXCLUDED.overtime_minutes,
               updated_at = NOW()`,
            [event_id, item_id, overtimeMinutes]
          );

          // Broadcast overtime update
          broadcastUpdate(event_id, 'overtimeUpdate', {
            event_id,
            item_id,
            overtimeMinutes
          });

          console.log(`✅ Server: Overtime saved and broadcasted: ${overtimeMinutes} minutes`);
        }
      }
    }

    // Only mark THIS cue (+ indented kids below) when an actually RUNNING timer is explicitly stopped.
    // Never complete a merely LOADED cue; never write priors (LOAD/JUMP must not grey above).
    const wasRunning =
      timerBeforeStop.rows.length > 0 && timerBeforeStop.rows[0].is_running === true;
    if (!skipComplete && wasRunning && item_id != null) {
      try {
        const groupIds = await idsForStoppedCueGroupServer(event_id, item_id);
        for (const cueItemId of groupIds) {
          const completedRow = await upsertCompletedCueRow(
            event_id,
            cueItemId,
            user_id || 'system',
            {
              cue_id: '',
              user_name: user_name || null,
              user_role: user_role || null,
            }
          );
          if (completedRow) {
            broadcastUpdate(event_id, 'completedCuesUpdated', completedRow);
          }
        }
      } catch (markErr) {
        console.warn('⚠️ stop: completed_cues mark failed:', markErr.message || markErr);
      }
    }
    
    // Broadcast timer stop update via WebSocket (UI clear only — not a complete signal)
    const stoppedRow = result.rows[0] || { event_id, item_id, timer_state: 'stopped' };
    broadcastUpdate(event_id, 'timerStopped', {
      ...stoppedRow,
      skipComplete: !!skipComplete,
      reason: skipComplete ? 'load_replace' : 'explicit_stop',
    });
    
    res.json({ 
      success: true, 
      stopped: result.rows.length > 0,
      timer: result.rows[0] || null
    });
  } catch (error) {
    console.error('Error stopping timer:', error);
    res.status(500).json({ error: 'Failed to stop timer' });
  }
});

// Update timer duration (active_timers counter and schedule row duration so the row stays in sync)
app.put('/api/active-timers/:eventId/:itemId/duration', async (req, res) => {
  try {
    const { eventId, itemId } = req.params;
    const itemIdNum = parseInt(itemId, 10);
    const { duration_seconds } = req.body;

    if (duration_seconds == null || Number(duration_seconds) < 0) {
      return res.status(400).json({ error: 'duration_seconds must be a non-negative number' });
    }

    // 1. Update the schedule row duration (run_of_show_data.schedule_items) so the row shows the new duration
    let scheduleUpdated = false;
    const totalSec = Math.floor(Number(duration_seconds)) || 0;
    const durationHours = Math.floor(totalSec / 3600);
    const durationMinutes = Math.floor((totalSec % 3600) / 60);
    const durationSeconds = totalSec % 60;

    const rowResult = await pool.query(
      'SELECT schedule_items FROM run_of_show_data WHERE event_id = $1',
      [eventId]
    );
    if (rowResult.rows.length > 0 && rowResult.rows[0].schedule_items != null) {
      let scheduleItems = rowResult.rows[0].schedule_items;
      if (typeof scheduleItems === 'string') {
        try {
          scheduleItems = JSON.parse(scheduleItems);
        } catch (e) {
          scheduleItems = [];
        }
      }
      if (Array.isArray(scheduleItems)) {
        const idx = scheduleItems.findIndex((item) => {
          const id = item && (item.id !== undefined && item.id !== null) ? item.id : null;
          if (id == null) return false;
          return String(id) === String(itemId) || Number(id) === itemIdNum || String(id) === String(itemIdNum);
        });
        if (idx >= 0) {
          const updated = scheduleItems.map((it, i) =>
            i === idx
              ? { ...it, durationHours, durationMinutes, durationSeconds }
              : it
          );
          await pool.query(
            "UPDATE run_of_show_data SET schedule_items = $2, last_modified_by = 'companion-resolume', updated_at = NOW() WHERE event_id = $1",
            [eventId, JSON.stringify(updated)]
          );
          scheduleUpdated = true;
          const savedRow = await pool.query('SELECT * FROM run_of_show_data WHERE event_id = $1', [eventId]);
          if (savedRow.rows[0]) {
            const payload = savedRow.rows[0];
            if (typeof payload.schedule_items === 'string') {
              try {
                payload.schedule_items = JSON.parse(payload.schedule_items);
              } catch (e) {}
            }
            broadcastUpdate(eventId, 'runOfShowDataUpdated', payload);
            console.log('⏱️ Row duration updated and broadcast for item_id', itemId);
          }
        } else {
          console.warn('⏱️ Timer duration: schedule item not found for item_id', itemId, '(schedule length:', scheduleItems.length, ')');
        }
      }
    }

    if (!scheduleUpdated) {
      return res.status(404).json({ error: 'Schedule item not found for this event' });
    }

    // 2. Update active timer counter when one is loaded for this cue (optional)
    const result = await pool.query(
      'UPDATE active_timers SET duration_seconds = $1, updated_at = NOW() WHERE event_id = $2 AND item_id = $3',
      [duration_seconds, eventId, itemIdNum]
    );

    // Get the updated timer data with server-calculated elapsed_seconds (if any)
    const timerResult = await pool.query(
      `SELECT *, 
        CASE 
          WHEN is_running = true AND started_at IS NOT NULL 
          THEN EXTRACT(EPOCH FROM (NOW() - started_at))::integer
          ELSE 0
        END as server_elapsed_seconds
      FROM active_timers 
      WHERE event_id = $1 AND item_id = $2`,
      [eventId, itemIdNum]
    );

    let timerData = null;
    if (timerResult.rows[0]) {
      timerData = {
        ...timerResult.rows[0],
        elapsed_seconds: timerResult.rows[0].server_elapsed_seconds
      };
      broadcastUpdate(eventId, 'timerUpdated', timerData);
    }

    console.log('⏱️ Timer duration updated (row' + (timerData ? ' + active timer' : ' only') + '):', {
      itemId,
      duration_seconds,
      durationHours,
      durationMinutes,
      durationSeconds,
    });

    res.json({
      success: true,
      message: timerData ? 'Schedule and active timer duration updated' : 'Schedule duration updated',
      schedule_updated: true,
      timer: timerData
    });
  } catch (error) {
    console.error('Error updating timer duration:', error);
    res.status(500).json({ error: 'Failed to update timer duration' });
  }
});

// Sub Cue Timers endpoints
app.get('/api/sub-cue-timers/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!requireUuidParam(res, eventId)) return;
    const result = await pool.query(
      'SELECT * FROM sub_cue_timers WHERE event_id = $1 AND is_running = true ORDER BY created_at DESC',
      [eventId]
    );
    const rows = result.rows.map((row) =>
      applyAvPlayoutMeta(
        eventId,
        applyMittiMeta(eventId, applyResolumeMeta(eventId, row, { isSubCue: true }), { isSubCue: true }),
        { isSubCue: true }
      )
    );
    res.json(rows);
  } catch (error) {
    console.error('Error fetching sub-cue timers:', error);
    res.status(500).json({ error: 'Failed to fetch sub-cue timers' });
  }
});

app.post('/api/sub-cue-timers', async (req, res) => {
  try {
    const { 
      event_id, 
      item_id, 
      user_id, 
      user_name,
      user_role,
      duration_seconds, 
      row_number, 
      cue_display,
      segment_name,
      timer_id,
      is_active,
      is_running,
      started_at
    } = req.body;
    
    // Use UPSERT to ensure only one sub-cue timer per event (like active_timers)
    const valuesWithSegment = [
      event_id,
      item_id,
      user_id,
      user_name || 'Unknown User',
      user_role || 'VIEWER',
      duration_seconds,
      row_number,
      cue_display,
      segment_name || null,
      timer_id,
      is_active !== undefined ? is_active : true,
      is_running !== undefined ? is_running : true,
      started_at || new Date().toISOString()
    ];
    let result;
    try {
      result = await pool.query(
        `INSERT INTO sub_cue_timers 
         (event_id, item_id, user_id, user_name, user_role, duration_seconds, row_number, cue_display, segment_name, timer_id, 
          is_active, is_running, started_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW())
         ON CONFLICT (event_id) DO UPDATE SET
           item_id = EXCLUDED.item_id,
           user_id = EXCLUDED.user_id,
           user_name = EXCLUDED.user_name,
           user_role = EXCLUDED.user_role,
           duration_seconds = EXCLUDED.duration_seconds,
           row_number = EXCLUDED.row_number,
           cue_display = EXCLUDED.cue_display,
           segment_name = EXCLUDED.segment_name,
           timer_id = EXCLUDED.timer_id,
           is_active = EXCLUDED.is_active,
           is_running = EXCLUDED.is_running,
           -- Same item already running: keep started_at so a second auto POST cannot restart the clock.
           started_at = CASE
             WHEN sub_cue_timers.is_running IS TRUE
               AND sub_cue_timers.is_active IS TRUE
               AND sub_cue_timers.item_id IS NOT DISTINCT FROM EXCLUDED.item_id
             THEN sub_cue_timers.started_at
             ELSE EXCLUDED.started_at
           END,
           updated_at = NOW()
         RETURNING *`,
        valuesWithSegment
      );
    } catch (insertErr) {
      // Fallback if segment_name column is not migrated yet — still start the timer
      if (!String(insertErr?.message || '').includes('segment_name')) throw insertErr;
      console.warn('⚠️ sub_cue_timers.segment_name missing; inserting without it');
      result = await pool.query(
        `INSERT INTO sub_cue_timers 
         (event_id, item_id, user_id, user_name, user_role, duration_seconds, row_number, cue_display, timer_id, 
          is_active, is_running, started_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())
         ON CONFLICT (event_id) DO UPDATE SET
           item_id = EXCLUDED.item_id,
           user_id = EXCLUDED.user_id,
           user_name = EXCLUDED.user_name,
           user_role = EXCLUDED.user_role,
           duration_seconds = EXCLUDED.duration_seconds,
           row_number = EXCLUDED.row_number,
           cue_display = EXCLUDED.cue_display,
           timer_id = EXCLUDED.timer_id,
           is_active = EXCLUDED.is_active,
           is_running = EXCLUDED.is_running,
           started_at = CASE
             WHEN sub_cue_timers.is_running IS TRUE
               AND sub_cue_timers.is_active IS TRUE
               AND sub_cue_timers.item_id IS NOT DISTINCT FROM EXCLUDED.item_id
             THEN sub_cue_timers.started_at
             ELSE EXCLUDED.started_at
           END,
           updated_at = NOW()
         RETURNING *`,
        [
          event_id,
          item_id,
          user_id,
          user_name || 'Unknown User',
          user_role || 'VIEWER',
          duration_seconds,
          row_number,
          cue_display,
          timer_id,
          is_active !== undefined ? is_active : true,
          is_running !== undefined ? is_running : true,
          started_at || new Date().toISOString()
        ]
      );
    }
    
    // Broadcast update via WebSocket (includes Resolume meta when sub-cue is Resolume-synced)
    broadcastSubCueTimerUpdated(event_id, result.rows[0]);
    
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error starting sub-cue timer:', error);
    res.status(500).json({ error: 'Failed to start sub-cue timer' });
  }
});

// Change Log endpoints
app.get('/api/change-log/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const requestedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(requestedLimit) && requestedLimit > 0 ? requestedLimit : null;
    
    // Try change_log_batches first, fallback to change_log
    const batchesResult = await pool.query(
      `SELECT * FROM change_log_batches
       WHERE event_id = $1
       ORDER BY created_at DESC
       ${limit ? 'LIMIT $2' : ''}`,
      limit ? [eventId, limit] : [eventId]
    );

    if (batchesResult.rows.length > 0) {
      // Flatten batches
      const allChanges = [];
      for (const batch of batchesResult.rows) {
        if (batch.changes && Array.isArray(batch.changes)) {
          for (const change of batch.changes) {
            allChanges.push({
              ...change,
              batch_id: batch.id,
              batch_created_at: batch.created_at
            });
          }
        }
      }
      return res.json(allChanges);
    }

    // Fallback to regular change_log
    const result = await pool.query(
      `SELECT * FROM change_log
       WHERE event_id = $1
       ORDER BY created_at DESC
       ${limit ? 'LIMIT $2' : ''}`,
      limit ? [eventId, limit] : [eventId]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching change log:', error);
    res.status(500).json({ error: 'Failed to fetch change log' });
  }
});

// POST endpoint to create a change log entry
app.post('/api/change-log', async (req, res) => {
  try {
    const {
      event_id,
      user_id,
      user_name,
      user_role,
      action,
      table_name,
      record_id,
      field_name,
      old_value,
      new_value,
      description,
      row_number,
      cue_number,
      metadata
    } = req.body;

    console.log('📝 Logging change:', { event_id, action, user_name, user_role, description, row_number, cue_number });

    const result = await pool.query(
      `INSERT INTO change_log (
        event_id, user_id, user_name, user_role, action, table_name, record_id,
        field_name, old_value, new_value, description, row_number, cue_number,
        old_values_json, new_values_json, metadata
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      RETURNING id, created_at`,
      [
        event_id,
        user_id,
        user_name,
        user_role,
        action,
        table_name,
        record_id,
        field_name,
        old_value,
        new_value,
        description,
        row_number,
        cue_number,
        old_value ? JSON.stringify(old_value) : null,
        new_value ? JSON.stringify(new_value) : null,
        metadata ? JSON.stringify(metadata) : null
      ]
    );

    console.log('✅ Change logged:', result.rows[0].id);
    res.status(201).json({ id: result.rows[0].id, created_at: result.rows[0].created_at, success: true });
  } catch (error) {
    console.error('Error logging change:', error);
    console.error('Error details:', error.message);
    res.status(500).json({ error: 'Failed to log change', details: error.message });
  }
});

// DELETE endpoint to clear change log for an event
app.delete('/api/change-log/:eventId', async (req, res) => {
  if (!requireAdminAccess(req, res)) return;
  try {
    const { eventId } = req.params;
    
    console.log('🗑️ Clearing change log for event:', eventId);

    const result = await pool.query(
      'DELETE FROM change_log WHERE event_id = $1 RETURNING id',
      [eventId]
    );

    console.log(`✅ Cleared ${result.rowCount} change log entries`);
    res.json({ success: true, deletedCount: result.rowCount });
  } catch (error) {
    console.error('Error clearing change log:', error);
    res.status(500).json({ error: 'Failed to clear change log' });
  }
});

// Timer Messages endpoints
app.get('/api/timer-messages/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!requireUuidParam(res, eventId)) return;
    const result = await pool.query(
      'SELECT * FROM timer_messages WHERE event_id = $1 ORDER BY created_at DESC',
      [eventId]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching timer messages:', error);
    res.status(500).json({ error: 'Failed to fetch timer messages' });
  }
});

// Create a new timer message
app.post('/api/timer-messages', async (req, res) => {
  try {
    const {
      event_id,
      message,
      enabled,
      flashing,
      sent_by,
      sent_by_name,
      sent_by_role,
      message_type,
      priority,
    } = req.body;
    
    if (!event_id || !message) {
      return res.status(400).json({ error: 'event_id and message are required' });
    }

    // Ensure columns exist (safe if already migrated)
    try {
      await pool.query(
        'ALTER TABLE timer_messages ADD COLUMN IF NOT EXISTS flashing BOOLEAN NOT NULL DEFAULT false'
      );
    } catch (migErr) {
      console.warn('⚠️ timer_messages.flashing ensure skipped:', migErr.message || migErr);
    }
    try {
      await pool.query(
        'ALTER TABLE timer_messages ADD COLUMN IF NOT EXISTS message_type TEXT'
      );
    } catch (migErr) {
      console.warn('⚠️ timer_messages.message_type ensure skipped:', migErr.message || migErr);
    }
    try {
      await pool.query(
        'ALTER TABLE timer_messages ADD COLUMN IF NOT EXISTS priority INTEGER'
      );
    } catch (migErr) {
      console.warn('⚠️ timer_messages.priority ensure skipped:', migErr.message || migErr);
    }
    
    // First, disable any existing active messages for this event
    await pool.query(
      'UPDATE timer_messages SET enabled = false WHERE event_id = $1 AND enabled = true',
      [event_id]
    );
    
    const isEnabled = enabled !== undefined ? enabled : true;
    const isFlashing = flashing === true;
    const msgType = message_type || null;
    const msgPriority = priority != null ? Number(priority) : null;
    let result;
    try {
      result = await pool.query(
        `INSERT INTO timer_messages 
         (event_id, message, enabled, flashing, sent_by, sent_by_name, sent_by_role, message_type, priority, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
         RETURNING *`,
        [event_id, message, isEnabled, isFlashing, sent_by, sent_by_name, sent_by_role, msgType, msgPriority]
      );
    } catch (insertErr) {
      // Older DBs without flashing/message_type — insert without those columns
      console.warn('⚠️ timer message insert with extras failed, retrying minimal columns:', insertErr.message || insertErr);
      try {
        result = await pool.query(
          `INSERT INTO timer_messages 
           (event_id, message, enabled, flashing, sent_by, sent_by_name, sent_by_role, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
           RETURNING *`,
          [event_id, message, isEnabled, isFlashing, sent_by, sent_by_name, sent_by_role]
        );
      } catch (insertErr2) {
        result = await pool.query(
          `INSERT INTO timer_messages 
           (event_id, message, enabled, sent_by, sent_by_name, sent_by_role, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
           RETURNING *`,
          [event_id, message, isEnabled, sent_by, sent_by_name, sent_by_role]
        );
      }
      if (result.rows[0]) {
        result.rows[0].flashing = isFlashing;
        if (msgType) result.rows[0].message_type = msgType;
        if (msgPriority != null) result.rows[0].priority = msgPriority;
      }
    }
    
    // Broadcast update via WebSocket
    broadcastUpdate(event_id, 'timerMessageUpdated', result.rows[0]);
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error creating timer message:', error);
    res.status(500).json({ error: 'Failed to create timer message' });
  }
});

// --- Operator countdown (programmable, one per event; Clock / FS / Photo) ---
app.get('/api/operator-countdown/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!requireUuidParam(res, eventId)) return;
    const result = await pool.query(
      'SELECT * FROM operator_countdowns WHERE event_id = $1',
      [eventId]
    );
    if (!result.rows.length) {
      return res.json(null);
    }
    res.json(result.rows[0]);
  } catch (error) {
    if (String(error?.message || '').includes('operator_countdowns')) {
      return res.json(null);
    }
    console.error('Error fetching operator countdown:', error);
    res.status(500).json({ error: 'Failed to fetch operator countdown' });
  }
});

app.put('/api/operator-countdown/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!requireUuidParam(res, eventId)) return;
    const { label, duration_seconds } = req.body || {};
    const dur = Math.max(1, Math.floor(Number(duration_seconds) || 300));
    const name = String(label || 'Operator Timer').trim() || 'Operator Timer';
    const result = await pool.query(
      `INSERT INTO operator_countdowns (event_id, label, duration_seconds, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (event_id) DO UPDATE SET
         label = EXCLUDED.label,
         duration_seconds = EXCLUDED.duration_seconds,
         updated_at = NOW()
       RETURNING *`,
      [eventId, name, dur]
    );
    broadcastUpdate(eventId, 'operatorCountdownUpdated', result.rows[0]);
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error saving operator countdown program:', error);
    res.status(500).json({ error: 'Failed to save operator countdown' });
  }
});

app.post('/api/operator-countdown/:eventId/start', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!requireUuidParam(res, eventId)) return;
    const { user_id, user_name, user_role, label, duration_seconds } = req.body || {};
    let dur = duration_seconds != null ? Math.max(1, Math.floor(Number(duration_seconds))) : null;
    let name = label != null ? String(label).trim() : null;

    const existing = await pool.query(
      'SELECT * FROM operator_countdowns WHERE event_id = $1',
      [eventId]
    );
    if (existing.rows.length) {
      if (dur == null) dur = existing.rows[0].duration_seconds;
      if (!name) name = existing.rows[0].label;
    }
    if (dur == null) dur = 300;
    if (!name) name = 'Operator Timer';

    const result = await pool.query(
      `INSERT INTO operator_countdowns (
         event_id, label, duration_seconds, is_active, is_running, started_at,
         sent_by, sent_by_name, sent_by_role, updated_at
       ) VALUES ($1, $2, $3, true, true, NOW(), $4, $5, $6, NOW())
       ON CONFLICT (event_id) DO UPDATE SET
         label = EXCLUDED.label,
         duration_seconds = EXCLUDED.duration_seconds,
         is_active = true,
         is_running = true,
         started_at = NOW(),
         sent_by = EXCLUDED.sent_by,
         sent_by_name = EXCLUDED.sent_by_name,
         sent_by_role = EXCLUDED.sent_by_role,
         updated_at = NOW()
       RETURNING *`,
      [
        eventId,
        name,
        dur,
        user_id || null,
        user_name || 'Unknown User',
        user_role || 'VIEWER',
      ]
    );
    broadcastUpdate(eventId, 'operatorCountdownUpdated', result.rows[0]);
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error starting operator countdown:', error);
    res.status(500).json({ error: 'Failed to start operator countdown' });
  }
});

app.put('/api/operator-countdown/:eventId/adjust', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!requireUuidParam(res, eventId)) return;
    const { delta_seconds, duration_seconds, restart } = req.body || {};
    const existing = await pool.query(
      'SELECT * FROM operator_countdowns WHERE event_id = $1',
      [eventId]
    );
    if (!existing.rows.length || !existing.rows[0].is_active) {
      return res.status(404).json({ error: 'No active operator countdown' });
    }
    const row = existing.rows[0];
    let nextDuration = Number(row.duration_seconds) || 60;
    let nextStartedAt = row.started_at;

    if (restart === true) {
      nextDuration =
        duration_seconds != null
          ? Math.max(1, Math.floor(Number(duration_seconds)))
          : nextDuration;
      nextStartedAt = new Date().toISOString();
    } else if (duration_seconds != null) {
      nextDuration = Math.max(1, Math.floor(Number(duration_seconds)));
    } else if (delta_seconds != null) {
      const delta = Math.floor(Number(delta_seconds));
      const startedMs = row.started_at ? new Date(row.started_at).getTime() : Date.now();
      const elapsed = Math.max(0, (Date.now() - startedMs) / 1000);
      const remaining = nextDuration - elapsed;
      const newRemaining = Math.max(1, remaining + delta);
      nextDuration = Math.max(1, Math.floor(elapsed + newRemaining));
    } else {
      return res.status(400).json({ error: 'Provide delta_seconds, duration_seconds, or restart' });
    }

    const result = await pool.query(
      `UPDATE operator_countdowns SET
         duration_seconds = $2,
         started_at = $3,
         is_active = true,
         is_running = true,
         updated_at = NOW()
       WHERE event_id = $1
       RETURNING *`,
      [eventId, nextDuration, nextStartedAt || new Date().toISOString()]
    );
    broadcastUpdate(eventId, 'operatorCountdownUpdated', result.rows[0]);
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error adjusting operator countdown:', error);
    res.status(500).json({ error: 'Failed to adjust operator countdown' });
  }
});

app.put('/api/operator-countdown/:eventId/clear', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!requireUuidParam(res, eventId)) return;
    const result = await pool.query(
      `UPDATE operator_countdowns SET
         is_active = false,
         is_running = false,
         started_at = NULL,
         updated_at = NOW()
       WHERE event_id = $1
       RETURNING *`,
      [eventId]
    );
    broadcastUpdate(eventId, 'operatorCountdownCleared', { event_id: eventId });
    res.json({
      message: 'Operator countdown cleared',
      row: result.rows[0] || null,
    });
  } catch (error) {
    console.error('Error clearing operator countdown:', error);
    res.status(500).json({ error: 'Failed to clear operator countdown' });
  }
});

// Stop sub-cue timers
app.put('/api/sub-cue-timers/stop', async (req, res) => {
  try {
    const { event_id, item_id } = req.body;
    
    if (!event_id) {
      return res.status(400).json({ error: 'event_id is required' });
    }
    
    // Stop sub-cue timers (all for event, or specific item if provided)
    const query = item_id 
      ? 'UPDATE sub_cue_timers SET is_running = false, is_active = false, updated_at = NOW() WHERE event_id = $1 AND item_id = $2 RETURNING *'
      : 'UPDATE sub_cue_timers SET is_running = false, is_active = false, updated_at = NOW() WHERE event_id = $1 RETURNING *';
    
    const params = item_id ? [event_id, item_id] : [event_id];
    const result = await pool.query(query, params);
    
    // Broadcast update via WebSocket
    broadcastUpdate(event_id, 'subCueTimerStopped', { event_id, item_id, stopped_count: result.rows.length });
    
    res.json({ 
      message: `Stopped ${result.rows.length} sub-cue timer(s)`,
      stopped_count: result.rows.length,
      timers: result.rows
    });
  } catch (error) {
    console.error('Error stopping sub-cue timers:', error);
    res.status(500).json({ error: 'Failed to stop sub-cue timers' });
  }
});

// Update a timer message
app.put('/api/timer-messages/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;
    
    // Build dynamic update query
    const updateFields = [];
    const values = [];
    let paramCount = 1;
    
    Object.keys(updates).forEach(key => {
      if (key !== 'id' && key !== 'created_at') {
        updateFields.push(`${key} = $${paramCount}`);
        values.push(updates[key]);
        paramCount++;
      }
    });
    
    if (updateFields.length === 0) {
      return res.status(400).json({ error: 'No valid fields to update' });
    }
    
    updateFields.push(`updated_at = NOW()`);
    values.push(id);
    
    const query = `UPDATE timer_messages SET ${updateFields.join(', ')} WHERE id = $${paramCount} RETURNING *`;
    const result = await pool.query(query, values);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Timer message not found' });
    }
    
    // Broadcast update via WebSocket
    broadcastUpdate(result.rows[0].event_id, 'timerMessageUpdated', result.rows[0]);
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating timer message:', error);
    res.status(500).json({ error: 'Failed to update timer message' });
  }
});

// Save overtime minutes for a schedule item
app.post('/api/overtime-minutes', async (req, res) => {
  try {
    const { event_id, item_id, overtime_minutes } = req.body;
    
    if (!event_id || !item_id || typeof overtime_minutes !== 'number') {
      return res.status(400).json({ error: 'event_id, item_id, and overtime_minutes are required' });
    }

    if ((await getEventShowMode(event_id)) !== 'in-show') {
      console.log(`⏱️ Rehearsal mode — rejecting overtime save for item ${item_id}`);
      return res.json({ success: false, skipped: true, reason: 'rehearsal' });
    }
    
    console.log(`⏰ Saving overtime minutes: Event ${event_id}, Item ${item_id}, Overtime: ${overtime_minutes} minutes`);
    
    // Insert or update overtime in dedicated table (like completed_cues)
    const result = await pool.query(
      `INSERT INTO overtime_minutes (event_id, item_id, overtime_minutes, created_at, updated_at)
       VALUES ($1, $2, $3, NOW(), NOW())
       ON CONFLICT (event_id, item_id)
       DO UPDATE SET 
         overtime_minutes = EXCLUDED.overtime_minutes,
         updated_at = NOW()
       RETURNING *`,
      [event_id, item_id, overtime_minutes]
    );
    
    const savedData = result.rows[0];
    console.log(`✅ Overtime saved to database:`, savedData);
    
    // Broadcast update via WebSocket for real-time sync
    broadcastUpdate(event_id, 'overtimeUpdate', {
      event_id,
      item_id,
      overtimeMinutes: overtime_minutes
    });
    
    console.log(`📡 Overtime update broadcasted via WebSocket: ${overtime_minutes} minutes for item ${item_id}`);
    res.json({ success: true, overtime_minutes, item_id, data: savedData });
    
  } catch (error) {
    console.error('❌ Error saving overtime minutes:', error);
    res.status(500).json({ error: 'Failed to save overtime minutes', details: error.message });
  }
});

// Get overtime minutes for an event
app.get('/api/overtime-minutes/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    
    console.log(`📊 Fetching overtime minutes for event: ${eventId}`);
    console.log(`🔍 Query: SELECT * FROM overtime_minutes WHERE event_id = $1 with eventId: ${eventId}`);
    
    const result = await pool.query(
      'SELECT * FROM overtime_minutes WHERE event_id = $1',
      [eventId]
    );
    
    console.log(`✅ Found ${result.rows.length} overtime records for event ${eventId}`);
    console.log(`📊 Overtime data:`, result.rows.map(row => ({ 
      item_id: row.item_id, 
      overtime_minutes: row.overtime_minutes,
      created_at: row.created_at 
    })));
    
    res.json(result.rows);
    
  } catch (error) {
    console.error('❌ Error fetching overtime minutes:', error);
    console.error('❌ Error details:', error.message, error.stack);
    res.status(500).json({ error: 'Failed to fetch overtime minutes', details: error.message });
  }
});

// When each cue actually started running (for "ran h:mm" + live Start projection)
app.get('/api/cue-actual-starts/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const result = await pool.query(
      'SELECT item_id, started_at FROM public.cue_actual_starts WHERE event_id = $1',
      [String(eventId)]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('❌ Error fetching cue actual starts:', error);
    res.status(500).json({ error: 'Failed to fetch cue actual starts', details: error.message });
  }
});

// Persist a cue's actual run time (ROS, Companion, OSC). Idempotent per event+item.
app.post('/api/cue-actual-starts', async (req, res) => {
  try {
    const eventId = req.body?.event_id;
    const itemId = parseInt(req.body?.item_id, 10);
    const startedAt = req.body?.started_at;
    if (!eventId || !Number.isFinite(itemId) || startedAt == null) {
      return res.status(400).json({ error: 'event_id, item_id, and started_at are required' });
    }
    recordCueActualStart(eventId, {
      item_id: itemId,
      started_at: startedAt,
      timer_state: 'running',
      is_running: true,
      is_active: true,
    });
    res.json({ ok: true, event_id: eventId, item_id: itemId, started_at: startedAt });
  } catch (error) {
    console.error('❌ Error saving cue actual start:', error);
    res.status(500).json({ error: 'Failed to save cue actual start', details: error.message });
  }
});

app.delete('/api/cue-actual-starts/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    await clearCueActualStarts(eventId);
    broadcastUpdate(eventId, 'cueActualStartsCleared', { event_id: eventId });
    res.status(204).send();
  } catch (error) {
    console.error('❌ Error clearing cue actual starts:', error);
    res.status(500).json({ error: 'Failed to clear cue actual starts', details: error.message });
  }
});

// Delete all overtime minutes for an event (used during reset)
app.delete('/api/overtime-minutes/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    
    console.log(`⏰ Deleting all overtime minutes for event: ${eventId}`);
    
    const result = await pool.query(
      'DELETE FROM overtime_minutes WHERE event_id = $1 RETURNING *',
      [eventId]
    );
    
    console.log(`✅ Deleted ${result.rows.length} overtime records for event ${eventId}`);
    
    // Broadcast the reset to other clients
    broadcastUpdate(eventId, 'overtimeReset', { event_id: eventId });
    
    res.json({ 
      success: true, 
      deletedCount: result.rows.length,
      message: `Deleted ${result.rows.length} overtime records` 
    });
    
  } catch (error) {
    console.error('❌ Error deleting overtime minutes:', error);
    res.status(500).json({ error: 'Failed to delete overtime minutes', details: error.message });
  }
});

// Save show start overtime for a schedule item (separate from duration overtime)
app.post('/api/show-start-overtime', async (req, res) => {
  try {
    const { event_id, item_id, show_start_overtime, scheduled_time, actual_time } = req.body;
    
    if (!event_id || !item_id || typeof show_start_overtime !== 'number') {
      return res.status(400).json({ error: 'event_id, item_id, and show_start_overtime are required' });
    }

    if ((await getEventShowMode(event_id)) !== 'in-show') {
      console.log(`⏱️ Rehearsal mode — rejecting show-start overtime save for item ${item_id}`);
      return res.json({ success: false, skipped: true, reason: 'rehearsal' });
    }
    
    console.log(`⭐ Saving show start overtime: Event ${event_id}, Item ${item_id}, Overtime: ${show_start_overtime} minutes`);
    
    // Insert or update show start overtime in dedicated table
    const result = await pool.query(
      `INSERT INTO show_start_overtime (event_id, item_id, show_start_overtime, scheduled_time, actual_time, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
       ON CONFLICT (event_id, item_id)
       DO UPDATE SET 
         show_start_overtime = EXCLUDED.show_start_overtime,
         scheduled_time = EXCLUDED.scheduled_time,
         actual_time = EXCLUDED.actual_time,
         updated_at = NOW()
       RETURNING *`,
      [event_id, item_id, show_start_overtime, scheduled_time, actual_time]
    );
    
    const savedData = result.rows[0];
    console.log(`✅ Show start overtime saved to database:`, savedData);
    
    // Broadcast update via WebSocket for real-time sync
    broadcastUpdate(event_id, 'showStartOvertimeUpdate', {
      event_id,
      item_id,
      showStartOvertime: show_start_overtime,
      scheduledTime: scheduled_time,
      actualTime: actual_time
    });
    
    console.log(`📡 Show start overtime update broadcasted via WebSocket: ${show_start_overtime} minutes for item ${item_id}`);
    res.json({ success: true, show_start_overtime, item_id, data: savedData });
    
  } catch (error) {
    console.error('❌ Error saving show start overtime:', error);
    res.status(500).json({ error: 'Failed to save show start overtime', details: error.message });
  }
});

// Get show start overtime for an event
app.get('/api/show-start-overtime/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    
    console.log(`📊 Fetching show start overtime for event: ${eventId}`);
    
    const result = await pool.query(
      'SELECT * FROM show_start_overtime WHERE event_id = $1 ORDER BY updated_at DESC NULLS LAST LIMIT 1',
      [eventId]
    );
    
    console.log(`✅ Found ${result.rows.length} show start overtime records for event ${eventId}`);
    
    // Return the first record (there should only be one per event)
    const data = result.rows.length > 0 ? result.rows[0] : null;
    res.json(data);
    
  } catch (error) {
    console.error('❌ Error fetching show start overtime:', error);
    console.error('❌ Error details:', error.message, error.stack);
    res.status(500).json({ error: 'Failed to fetch show start overtime', details: error.message });
  }
});

// Delete show start overtime for an event (used during reset)
app.delete('/api/show-start-overtime/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    
    console.log(`⭐ Deleting show start overtime for event: ${eventId}`);
    
    const result = await pool.query(
      'DELETE FROM show_start_overtime WHERE event_id = $1 RETURNING *',
      [eventId]
    );
    
    console.log(`✅ Deleted ${result.rows.length} show start overtime records for event ${eventId}`);
    
    // Broadcast the reset to other clients
    broadcastUpdate(eventId, 'showStartOvertimeReset', { event_id: eventId });
    
    res.json({ 
      success: true, 
      deletedCount: result.rows.length,
      message: `Deleted ${result.rows.length} show start overtime records` 
    });
    
  } catch (error) {
    console.error('❌ Error deleting show start overtime:', error);
    res.status(500).json({ error: 'Failed to delete show start overtime', details: error.message });
  }
});

// Save which cue is marked as START (star selection)
app.post('/api/start-cue-selection', async (req, res) => {
  try {
    const { event_id, item_id } = req.body;
    
    if (!event_id || !item_id) {
      return res.status(400).json({ error: 'event_id and item_id are required' });
    }
    
    console.log(`⭐ Saving START cue selection: Event ${event_id}, Item ${item_id}`);
    
    // Convert item_id to BigInt to match the table schema (BIGINT)
    const itemIdBigInt = BigInt(item_id);
    console.log(`🔍 Using item_id as BigInt: ${itemIdBigInt}`);
    
    // One START row per event. Moving the star must not keep an old overtime value.
    await pool.query('DELETE FROM show_start_overtime WHERE event_id = $1', [event_id]);
    const result = await pool.query(
      `INSERT INTO show_start_overtime (event_id, item_id, show_start_overtime, created_at, updated_at)
       VALUES ($1, $2, 0, NOW(), NOW())
       RETURNING *`,
      [event_id, itemIdBigInt.toString()]
    );
    
    const savedData = result.rows[0];
    console.log(`✅ START cue selection saved to database:`, savedData);
    
    // Broadcast update via WebSocket for real-time sync
    broadcastUpdate(event_id, 'startCueSelectionUpdate', {
      event_id,
      item_id
    });
    
    console.log(`📡 START cue selection broadcasted via WebSocket: item ${item_id}`);
    res.json({ success: true, item_id, data: savedData });
    
  } catch (error) {
    console.error('❌ Error saving START cue selection:', error);
    console.error('❌ Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      hint: error.hint,
      query: error.query
    });
    res.status(500).json({ 
      error: 'Failed to save START cue selection', 
      details: error.message,
      code: error.code,
      hint: error.hint
    });
  }
});

// Get which cue is marked as START
app.get('/api/start-cue-selection/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    
    console.log(`📊 Fetching START cue selection for event: ${eventId}`);
    
    const result = await pool.query(
      'SELECT item_id FROM show_start_overtime WHERE event_id = $1',
      [eventId]
    );
    
    console.log(`✅ Found START cue selection for event ${eventId}:`, result.rows.length > 0 ? result.rows[0].item_id : 'none');
    
    // Return the item_id if found, null if not
    const data = result.rows.length > 0 ? { itemId: result.rows[0].item_id } : null;
    res.json(data);
    
  } catch (error) {
    console.error('❌ Error fetching START cue selection:', error);
    console.error('❌ Error details:', error.message, error.stack);
    res.status(500).json({ error: 'Failed to fetch START cue selection', details: error.message });
  }
});

// Server-Sent Events support - DISABLED (redundant with Socket.IO)
// SSE was causing high egress due to heartbeat every 30s per client
// Socket.IO handles all real-time updates more efficiently
const SSEConnections = new Map(); // Store active SSE connections by eventId

// SSE endpoint for real-time updates - DISABLED
app.get('/api/events/:eventId/stream', (req, res) => {
  const { eventId } = req.params;
  
  // DISABLED: SSE is redundant with Socket.IO and causes high egress
  // Just send a message that SSE is disabled and close the connection
  res.writeHead(200, {
    'Content-Type': 'text/plain',
    'Access-Control-Allow-Origin': '*'
  });
  res.end('SSE disabled - using Socket.IO for real-time updates');
  
  console.log(`⚠️ SSE connection attempt for event ${eventId} - SSE is disabled, use Socket.IO instead`);
});

// Helper function to broadcast updates via Socket.IO only (SSE disabled)
function broadcastUpdate(eventId, updateType, data) {
  if (updateType === 'timerUpdated') {
    recordCueActualStart(eventId, data);
    const followState = data?.timer_state || '';
    if (followState === 'running' || followState === 'loaded') {
      void resolveAndBroadcastScriptCueFollow(eventId, data.item_id);
    }
  }
  const message = {
    type: updateType,
    eventId,
    data,
    timestamp: new Date().toISOString()
  };
  
  // SSE DISABLED - only using Socket.IO to reduce egress
  // const sseConnection = SSEConnections.get(eventId);
  // if (sseConnection) { ... }
  
  // Send via WebSocket (Socket.IO) - ONLY method now
  if (io) {
    io.to(`event:${eventId}`).emit('update', message);
    if (updateType === 'pptClockSync') {
      io.to(`event:${eventId}`).emit('pptClockSync', data);
    }
    emitGuestSocketUpdate(io, eventId, updateType, data);
    console.log(`🔌 WebSocket broadcast sent for event ${eventId}: ${updateType}`);
  }
}

// Helper function to broadcast to all connected clients for an event
function broadcastToAll(eventId, updateType, data) {
  const message = {
    type: updateType,
    eventId,
    data,
    timestamp: new Date().toISOString()
  };
  
  // Broadcast via SSE
  broadcastUpdate(eventId, updateType, data);
  
  // Broadcast via Socket.IO to all clients in the event room
  io.to(`event:${eventId}`).emit('update', message);
  console.log(`📡 Socket.IO broadcast sent to event:${eventId} - ${updateType}`);
}

// ========================================
// OSC Control Endpoints
// ========================================

app.post('/api/cues/load', async (req, res) => {
  try {
    const { event_id, item_id, user_id, duration_seconds, row_is, cue_is, timer_id, preserve_running } = req.body;
    
    console.log(`🎯 OSC: Loading cue - Event: ${event_id}, Item: ${item_id}, Cue: ${cue_is}`);
    clearAllResolumeState(event_id);
    const resolvedDuration = await resolveCueDurationSeconds(event_id, item_id, duration_seconds);

    // Read current timer before replace: complete a different RUNNING cue (+ indented kids).
    // Companion/OSC Load should grey the prior row the same way explicit Stop does.
    const existingBeforeLoad = await pool.query(
      'SELECT * FROM active_timers WHERE event_id = $1 LIMIT 1',
      [event_id]
    );
    const priorRow = existingBeforeLoad.rows[0];

    if (preserve_running) {
      const row = priorRow;
      if (
        row &&
        String(row.item_id) === String(item_id) &&
        row.is_running === true &&
        row.timer_state === 'running'
      ) {
        console.log(`🎯 OSC: preserve_running — parent cue ${item_id} stays RUNNING`);
        const broadcastData = broadcastTimerUpdated(event_id, row);
        return res.json({
          success: true,
          message: 'Cue already running — state preserved',
          event_id,
          item_id,
          preserved: true,
          broadcast: broadcastData,
        });
      }
    }

    if (
      priorRow &&
      priorRow.is_running === true &&
      item_id != null &&
      String(priorRow.item_id) !== String(item_id)
    ) {
      try {
        const groupIds = await idsForStoppedCueGroupServer(event_id, priorRow.item_id);
        for (const cueItemId of groupIds) {
          const completedRow = await upsertCompletedCueRow(
            event_id,
            cueItemId,
            user_id || priorRow.user_id || 'system',
            {
              cue_id: '',
              user_name: priorRow.user_name || null,
              user_role: priorRow.user_role || null,
            }
          );
          if (completedRow) {
            broadcastUpdate(event_id, 'completedCuesUpdated', completedRow);
          }
        }
        console.log(
          `🟣 cues/load: completed prior running cue ${priorRow.item_id} (+kids) before load ${item_id}`
        );
      } catch (priorErr) {
        console.warn(
          '⚠️ cues/load: prior running complete failed:',
          priorErr.message || priorErr
        );
      }
    }

    // After completing the prior running cue, arm guard so load replace does not grey extras.
    armLoadReplaceGuard(event_id, {
      ms: 6000,
      reason: 'cues_load',
      loadedItemId: item_id != null ? Number(item_id) : null,
    });
    
    // ONLY write to active_timers table (like Supabase RPC did)
    // Match the EXACT same fields as React app's /api/active-timers endpoint
    // Use far future date for started_at to indicate "not started yet" (NOT NULL constraint)
    await pool.query(`
      INSERT INTO active_timers (
        event_id, item_id, user_id, user_name, user_role, timer_state, is_active, is_running,
        started_at, last_loaded_cue_id, cue_is, duration_seconds, elapsed_seconds, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, 'loaded', true, false, '2099-12-31T23:59:59.999Z', $2, $6, $7, 0, NOW(), NOW())
      ON CONFLICT (event_id) 
      DO UPDATE SET 
        item_id = $2,
        user_id = $3,
        user_name = $4,
        user_role = $5,
        timer_state = 'loaded',
        is_active = true,
        is_running = false,
        started_at = '2099-12-31T23:59:59.999Z',
        last_loaded_cue_id = $2,
        cue_is = $6,
        duration_seconds = $7,
        elapsed_seconds = 0,
        updated_at = NOW()
    `, [
      event_id, 
      parseInt(item_id), 
      user_id || 'python-osc-server',
      'OSC User',
      'OPERATOR',
      cue_is || `CUE ${item_id}`, 
      resolvedDuration
    ]);
    
    console.log(`✅ OSC: Cue loaded - Item ${item_id} written to active_timers table`);
    
    // Fetch the complete timer record to send via Socket.IO
    const timerResult = await pool.query(
      'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
      [event_id]
    );
    const timerData = timerResult.rows[0];
    
    res.json({ 
      success: true, 
      message: 'Cue loaded in active_timers',
      event_id,
      item_id
    });
    
    void applyDsmLayoutFromLoadedCue(event_id, item_id);
    const broadcastData = broadcastTimerUpdated(event_id, timerData);
    console.log(`📡 Socket.IO: timerUpdated broadcast to event:${event_id}`, broadcastData);
    
  } catch (error) {
    console.error('Error loading cue:', error);
    res.status(500).json({ error: 'Failed to load cue', details: error.message });
  }
});

app.post('/api/timers/start', async (req, res) => {
  try {
    const { event_id, item_id, user_id, started_at } = req.body;
    
    console.log(`⏱️ OSC: Starting timer - Event: ${event_id}, Item: ${item_id}, Started_at: ${started_at}`);
    
    // Use provided started_at timestamp or NOW() as fallback
    const startedAtValue = started_at || 'NOW()';
    const startedAtParam = started_at ? '$3' : 'NOW()';
    const params = started_at ? [event_id, parseInt(item_id), started_at] : [event_id, parseInt(item_id)];
    
    // ONLY update active_timers table (like Supabase RPC did)
    await pool.query(`
      UPDATE active_timers 
      SET 
        is_active = true,
        is_running = true,
        timer_state = 'running',
        started_at = ${startedAtParam},
        updated_at = NOW()
      WHERE event_id = $1 AND item_id = $2
    `, params);
    
    console.log(`✅ OSC: Timer started for item ${item_id} in active_timers table`);
    
    // Fetch the complete timer record to send via Socket.IO
    const timerResult = await pool.query(
      'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
      [event_id]
    );
    const timerData = timerResult.rows[0];
    
    res.json({ 
      success: true, 
      message: 'Timer started',
      event_id,
      item_id
    });
    
    broadcastTimerUpdated(event_id, timerData);
    console.log(`📡 Socket.IO: timerUpdated broadcast to event:${event_id}`);
    
  } catch (error) {
    console.error('Error starting timer:', error);
    res.status(500).json({ error: 'Failed to start timer', details: error.message });
  }
});

app.post('/api/timers/stop', async (req, res) => {
  try {
    const { event_id, item_id, user_id, user_name, user_role } = req.body;
    const numericItemId = parseInt(item_id, 10);
    
    console.log(`⏹️ OSC: Stopping timer - Event: ${event_id}, Item: ${item_id}`);
    clearAllResolumeState(event_id);
    
    // Get timer data BEFORE stopping to calculate overtime
    const timerBeforeStop = await pool.query(
      'SELECT * FROM active_timers WHERE event_id = $1 AND item_id = $2',
      [event_id, numericItemId]
    );
    
    // Update active_timers table
    await pool.query(`
      UPDATE active_timers 
      SET 
        is_running = false,
        is_active = false,
        timer_state = 'stopped',
        updated_at = NOW()
      WHERE event_id = $1 AND item_id = $2
    `, [event_id, numericItemId]);
    
    console.log(`✅ OSC: Timer stopped for item ${item_id} in active_timers table`);
    
    const wasRunning =
      timerBeforeStop.rows.length > 0 && timerBeforeStop.rows[0].is_running === true;

    // Calculate and save overtime if timer was running
    if (wasRunning) {
      const timer = timerBeforeStop.rows[0];
      const startedAt = new Date(timer.started_at);
      const stoppedAt = new Date();
      const actualSeconds = Math.floor((stoppedAt - startedAt) / 1000);
      const scheduledSeconds = timer.duration_seconds || 0;
      const overtimeMinutes = Math.round((actualSeconds - scheduledSeconds) / 60);
      
      if (Math.abs(overtimeMinutes) >= 1) {
        console.log(`⏰ OSC: Overtime detected: ${overtimeMinutes} minutes for item ${item_id}`);
        
        // Save overtime to database
        await pool.query(
          `INSERT INTO overtime_minutes (event_id, item_id, overtime_minutes, created_at, updated_at)
           VALUES ($1, $2, $3, NOW(), NOW())
           ON CONFLICT (event_id, item_id)
           DO UPDATE SET 
             overtime_minutes = EXCLUDED.overtime_minutes,
             updated_at = NOW()`,
          [event_id, numericItemId, overtimeMinutes]
        );
        
        // Broadcast overtime update
        broadcastUpdate(event_id, 'overtimeUpdate', {
          event_id,
          item_id: numericItemId,
          overtimeMinutes
        });
        
        console.log(`✅ OSC: Overtime saved and broadcasted: ${overtimeMinutes} minutes`);
      }
    }

    // Match ROS page Stop: only a RUNNING cue becomes completed (+ indented kids below).
    if (wasRunning && Number.isFinite(numericItemId)) {
      try {
        const groupIds = await idsForStoppedCueGroupServer(event_id, numericItemId);
        for (const cueItemId of groupIds) {
          const completedRow = await upsertCompletedCueRow(
            event_id,
            cueItemId,
            user_id || timerBeforeStop.rows[0]?.user_id || 'osc',
            {
              cue_id: '',
              user_name: user_name || timerBeforeStop.rows[0]?.user_name || 'OSC User',
              user_role: user_role || timerBeforeStop.rows[0]?.user_role || 'OPERATOR',
            }
          );
          if (completedRow) {
            broadcastUpdate(event_id, 'completedCuesUpdated', completedRow);
          }
        }
      } catch (markErr) {
        console.warn('⚠️ OSC stop: completed_cues mark failed:', markErr.message || markErr);
      }
    }
    
    // Fetch the complete timer record to send via Socket.IO
    const timerResult = await pool.query(
      'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
      [event_id]
    );
    const timerData = timerResult.rows[0];
    
    res.json({ 
      success: true, 
      message: 'Timer stopped',
      event_id,
      item_id
    });
    
    // Broadcast via Socket.IO to event room with FULL timer data (match /api/active-timers)
    broadcastUpdate(event_id, 'timerStopped', {
      ...(timerData || { event_id, item_id: numericItemId, timer_state: 'stopped' }),
      skipComplete: false,
      reason: 'explicit_stop',
    });
    console.log(`📡 Socket.IO: timerStopped broadcast to event:${event_id}`);
    
  } catch (error) {
    console.error('Error stopping timer:', error);
    res.status(500).json({ error: 'Failed to stop timer', details: error.message });
  }
});

app.post('/api/timers/reset', async (req, res) => {
  try {
    const { event_id, item_id } = req.body;
    
    console.log(`🔄 OSC: Resetting timer - Event: ${event_id}`);
    clearAllResolumeState(event_id);
    clearAllMittiState(event_id);
    clearAllAvPlayoutState(event_id);
    
    // Clear all timer tables (like old Supabase reset did)
    // DO NOT touch run_of_show_data table
    
    // 1. Clear active_timers
    await pool.query(`DELETE FROM active_timers WHERE event_id = $1`, [event_id]);
    
    // 2. Clear completed_cues (if table exists)
    try {
      await pool.query(`DELETE FROM completed_cues WHERE event_id = $1`, [event_id]);
    } catch (e) {
      console.log('completed_cues table may not exist:', e.message);
    }
    await clearCueActualStarts(event_id);
    
    // 3. Clear sub_cue_timers (if table exists)
    try {
      await pool.query(`DELETE FROM sub_cue_timers WHERE event_id = $1`, [event_id]);
    } catch (e) {
      console.log('sub_cue_timers table may not exist:', e.message);
    }
    
    console.log(`✅ OSC: Timer reset complete - all timer tables cleared for event ${event_id}`);
    
    res.json({ 
      success: true, 
      message: 'Timer reset - all timer tables cleared',
      event_id,
      item_id
    });
    
    // Broadcast via Socket.IO to event room
    io.to(`event:${event_id}`).emit('update', {
      type: 'resetAllStates',
      data: { event_id }
    });
    console.log(`📡 Socket.IO: resetAllStates broadcast to event:${event_id}`);
    
  } catch (error) {
    console.error('Error resetting timer:', error);
    res.status(500).json({ error: 'Failed to reset timer', details: error.message });
  }
});

// Resolume: mark cue armed (loaded, waiting for OSC) — UI shows "armed" on Run of Show
app.post('/api/timers/resolume-arm', async (req, res) => {
  try {
    const { event_id, item_id, is_sub_cue } = req.body;
    if (!event_id || item_id == null) {
      return res.status(400).json({ error: 'event_id and item_id are required' });
    }
    const isSubCue = !!is_sub_cue;
    // Only one external sync source at a time
    clearAllMittiState(event_id);
    clearAllAvPlayoutState(event_id);
    clearResolumeTimeSource(event_id);
    resolumePendingByEvent.set(event_id, { item_id: parseInt(item_id, 10), is_sub_cue: isSubCue });
    if (isSubCue) {
      const subResult = await pool.query(
        'SELECT * FROM sub_cue_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      if (subResult.rows[0]) broadcastSubCueTimerUpdated(event_id, subResult.rows[0]);
    } else {
      const timerResult = await pool.query(
        'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      const timerData = timerResult.rows[0];
      if (timerData) broadcastTimerUpdated(event_id, timerData);
    }
    res.json({
      success: true,
      event_id,
      item_id: parseInt(item_id, 10),
      is_sub_cue: isSubCue,
      resolume_state: 'armed',
    });
  } catch (error) {
    console.error('Error in resolume-arm:', error);
    res.status(500).json({ error: 'Failed to resolume-arm', details: error.message });
  }
});

app.post('/api/timers/resolume-disarm', async (req, res) => {
  try {
    const { event_id } = req.body;
    if (!event_id) return res.status(400).json({ error: 'event_id is required' });
    clearAllResolumeState(event_id);
    const timerResult = await pool.query(
      'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
      [event_id]
    );
    const timerData = timerResult.rows[0];
    if (timerData) broadcastTimerUpdated(event_id, timerData);
    res.json({ success: true, event_id });
  } catch (error) {
    console.error('Error in resolume-disarm:', error);
    res.status(500).json({ error: 'Failed to resolume-disarm', details: error.message });
  }
});

// Resolume: one-shot align from Companion OSC (low egress — not per-tick HTTP)
app.post('/api/timers/resolume-sync-align', async (req, res) => {
  try {
    const {
      event_id,
      item_id,
      duration_seconds,
      remaining_seconds,
      cue_is,
      user_id,
      align_at,
      latency_compensation_ms,
      align_reason,
      is_sub_cue,
      row_number,
    } = req.body;
    if (!event_id || item_id == null) {
      return res.status(400).json({ error: 'event_id and item_id are required' });
    }
    if (remaining_seconds == null || remaining_seconds === '') {
      return res.status(400).json({ error: 'remaining_seconds is required' });
    }

    const isSubCue = !!is_sub_cue;
    const dur = Math.max(1, Math.floor(Number(duration_seconds) || 300));
    let rem = Math.max(0, Math.min(dur, Number(remaining_seconds)));

    const existingTable = isSubCue ? 'sub_cue_timers' : 'active_timers';
    const existingTimer = await pool.query(
      `SELECT started_at, duration_seconds, is_running FROM ${existingTable} WHERE event_id = $1 LIMIT 1`,
      [event_id]
    );
    if (existingTimer.rows[0]?.is_running && existingTimer.rows[0].started_at) {
      const existingDur = Number(existingTimer.rows[0].duration_seconds) || dur;
      const startedMs = new Date(existingTimer.rows[0].started_at).getTime();
      if (Number.isFinite(startedMs) && startedMs < Date.now() + 86400000) {
        const existingRem = existingDur - (Date.now() - startedMs) / 1000;
        if (existingRem <= 15 && rem > existingDur * 0.85) {
          console.log(
            `🎬 Resolume sync-align: clamping full-clip reset (was ~${Math.round(existingRem)}s left, align wanted ${Math.round(rem)}s)`
          );
          rem = Math.max(0, Math.min(rem, Math.max(0, existingRem)));
        }
      }
    }

    const elapsed = dur - rem; // fractional OK — tighter started_at
    const alignMs = align_at ? new Date(align_at).getTime() : Date.now();
    const compensationMs = Math.max(0, Math.min(15000, parseInt(latency_compensation_ms, 10) || 0));
    const startedAt = new Date(
      (Number.isFinite(alignMs) ? alignMs : Date.now()) - elapsed * 1000 - compensationMs
    ).toISOString();

    clearResolumePending(event_id);
    const prevSynced = resolumeTimeSourceByEvent.get(event_id);
    const alignSeq = (prevSynced?.align_seq || 0) + 1;
    const reason =
      typeof align_reason === 'string' && align_reason.trim() ? align_reason.trim() : 'align';
    resolumeTimeSourceByEvent.set(event_id, {
      time_source: 'resolume',
      item_id: parseInt(item_id, 10),
      align_seq: alignSeq,
      align_reason: reason,
      is_sub_cue: isSubCue,
    });

    console.log(
      `🎬 Resolume sync-align #${alignSeq} (${reason})${isSubCue ? ' [sub-cue]' : ''} - Event: ${event_id}, Item: ${item_id}, dur: ${dur}s, rem: ${rem}s, latency_ms: ${compensationMs}`
    );

    let broadcastData;
    if (isSubCue) {
      const rowNum = Number.isFinite(Number(row_number)) ? parseInt(row_number, 10) : 0;
      await pool.query(
        `INSERT INTO sub_cue_timers
         (event_id, item_id, user_id, user_name, user_role, duration_seconds, row_number, cue_display, timer_id,
          is_active, is_running, started_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, true, $10::timestamptz, NOW(), NOW())
         ON CONFLICT (event_id) DO UPDATE SET
           item_id = EXCLUDED.item_id,
           user_id = EXCLUDED.user_id,
           user_name = EXCLUDED.user_name,
           user_role = EXCLUDED.user_role,
           duration_seconds = EXCLUDED.duration_seconds,
           row_number = EXCLUDED.row_number,
           cue_display = EXCLUDED.cue_display,
           is_active = true,
           is_running = true,
           started_at = EXCLUDED.started_at,
           updated_at = NOW()`,
        [
          event_id,
          parseInt(item_id, 10),
          user_id || 'companion-resolume',
          'Resolume Sync',
          'OPERATOR',
          dur,
          rowNum,
          cue_is || `CUE ${item_id}`,
          null,
          startedAt,
        ]
      );
      const subResult = await pool.query(
        'SELECT * FROM sub_cue_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      broadcastData = broadcastSubCueTimerUpdated(event_id, subResult.rows[0]);
      // Refresh main timer UI without changing DB — parent must stay RUNNING during sub-cue
      const mainResult = await pool.query(
        'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      if (mainResult.rows[0]) {
        broadcastTimerUpdated(event_id, mainResult.rows[0]);
      }
    } else {
      await pool.query(`
        INSERT INTO active_timers (
          event_id, item_id, user_id, user_name, user_role, timer_state, is_active, is_running,
          started_at, last_loaded_cue_id, cue_is, duration_seconds, elapsed_seconds, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, 'running', true, true, $8::timestamptz, $2, $6, $7, 0, NOW(), NOW())
        ON CONFLICT (event_id)
        DO UPDATE SET
          item_id = $2,
          user_id = $3,
          user_name = $4,
          user_role = $5,
          timer_state = 'running',
          is_active = true,
          is_running = true,
          started_at = $8::timestamptz,
          last_loaded_cue_id = $2,
          cue_is = COALESCE($6, active_timers.cue_is),
          duration_seconds = $7,
          elapsed_seconds = 0,
          updated_at = NOW()
      `, [
        event_id,
        parseInt(item_id, 10),
        user_id || 'companion-resolume',
        'Resolume Sync',
        'OPERATOR',
        cue_is || `CUE ${item_id}`,
        dur,
        startedAt,
      ]);

      const timerResult = await pool.query(
        'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      const timerData = timerResult.rows[0];
      broadcastData = broadcastTimerUpdated(event_id, timerData);
    }

    res.json({
      success: true,
      message: isSubCue ? 'Resolume sub-cue timer aligned' : 'Resolume timer aligned',
      event_id,
      item_id: parseInt(item_id, 10),
      is_sub_cue: isSubCue,
      duration_seconds: dur,
      remaining_seconds: rem,
      time_source: 'resolume',
      resolume_state: 'synced',
      resolume_align_seq: alignSeq,
      resolume_align_reason: reason,
      latency_compensation_ms: compensationMs,
    });
    console.log(`📡 Resolume sync-align broadcast to event:${event_id}`, broadcastData);
  } catch (error) {
    console.error('Error in resolume-sync-align:', error);
    res.status(500).json({ error: 'Failed to resolume-sync-align', details: error.message });
  }
});

// Resolume: clear resolume time source (timer may keep running on schedule math)
app.post('/api/timers/resolume-end', async (req, res) => {
  try {
    const { event_id } = req.body;
    if (!event_id) {
      return res.status(400).json({ error: 'event_id is required' });
    }
    const synced = resolumeTimeSourceByEvent.get(event_id);
    const pending = resolumePendingByEvent.get(event_id);
    const wasSubCue = !!(synced?.is_sub_cue ?? pending?.is_sub_cue);
    clearAllResolumeState(event_id);
    console.log(
      `🎬 Resolume end - cleared Resolume state for event: ${event_id}${wasSubCue ? ' [sub-cue]' : ''}`
    );

    const timerResult = await pool.query(
      'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
      [event_id]
    );
    const timerData = timerResult.rows[0] || null;
    if (timerData) {
      broadcastTimerUpdated(event_id, timerData);
    }

    if (wasSubCue) {
      const stopResult = await pool.query(
        `UPDATE sub_cue_timers
         SET is_running = false, is_active = false, updated_at = NOW()
         WHERE event_id = $1 AND is_running = true
         RETURNING *`,
        [event_id]
      );
      if (stopResult.rows.length > 0) {
        broadcastUpdate(event_id, 'subCueTimerStopped', {
          event_id,
          stopped_count: stopResult.rows.length,
        });
        console.log(`🎬 Resolume end - stopped ${stopResult.rows.length} sub-cue timer(s)`);
      }
    }

    res.json({ success: true, message: 'Resolume time source cleared', event_id });
  } catch (error) {
    console.error('Error in resolume-end:', error);
    res.status(500).json({ error: 'Failed to resolume-end', details: error.message });
  }
});

// Mitti: mark cue armed (loaded, waiting for OSC feedback)
app.post('/api/timers/mitti-arm', async (req, res) => {
  try {
    const { event_id, item_id, is_sub_cue } = req.body;
    if (!event_id || item_id == null) {
      return res.status(400).json({ error: 'event_id and item_id are required' });
    }
    const isSubCue = !!is_sub_cue;
    // Only one external sync source at a time
    clearAllResolumeState(event_id);
    clearAllAvPlayoutState(event_id);
    clearMittiTimeSource(event_id);
    allowMittiAlign(event_id);
    mittiPendingByEvent.set(event_id, { item_id: parseInt(item_id, 10), is_sub_cue: isSubCue });
    if (isSubCue) {
      const subResult = await pool.query(
        'SELECT * FROM sub_cue_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      if (subResult.rows[0]) broadcastSubCueTimerUpdated(event_id, subResult.rows[0]);
    } else {
      const timerResult = await pool.query(
        'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      if (timerResult.rows[0]) broadcastTimerUpdated(event_id, timerResult.rows[0]);
    }
    res.json({
      success: true,
      event_id,
      item_id: parseInt(item_id, 10),
      is_sub_cue: isSubCue,
      mitti_state: 'armed',
    });
  } catch (error) {
    console.error('Error in mitti-arm:', error);
    res.status(500).json({ error: 'Failed to mitti-arm', details: error.message });
  }
});

app.post('/api/timers/mitti-disarm', async (req, res) => {
  try {
    const { event_id } = req.body;
    if (!event_id) return res.status(400).json({ error: 'event_id is required' });
    const synced = mittiTimeSourceByEvent.get(event_id);
    const pending = mittiPendingByEvent.get(event_id);
    const itemId = synced?.item_id ?? pending?.item_id;
    blockMittiAlign(event_id);
    clearAllMittiState(event_id);
    await stopSyncedCueAndBroadcast(event_id, 'companion-mitti', 'Mitti Sync', itemId);
    res.json({ success: true, event_id });
  } catch (error) {
    console.error('Error in mitti-disarm:', error);
    res.status(500).json({ error: 'Failed to mitti-disarm', details: error.message });
  }
});

// Mitti: one-shot align from Companion OSC feedback (low egress — not per-tick HTTP)
app.post('/api/timers/mitti-sync-align', async (req, res) => {
  try {
    const {
      event_id,
      item_id,
      duration_seconds,
      remaining_seconds,
      cue_is,
      user_id,
      align_at,
      latency_compensation_ms,
      align_reason,
      is_sub_cue,
      row_number,
    } = req.body;
    if (!event_id || item_id == null) {
      return res.status(400).json({ error: 'event_id and item_id are required' });
    }
    if (remaining_seconds == null || remaining_seconds === '') {
      return res.status(400).json({ error: 'remaining_seconds is required' });
    }
    if (mittiAlignBlockedByEvent.get(event_id) === true) {
      return res.json({ success: true, ignored: true, reason: 'disarmed', event_id });
    }

    const isSubCue = !!is_sub_cue;
    const dur = Math.max(1, Math.floor(Number(duration_seconds) || 300));
    let rem = Math.max(0, Math.min(dur, Number(remaining_seconds)));

    const existingTable = isSubCue ? 'sub_cue_timers' : 'active_timers';
    const existingTimer = await pool.query(
      `SELECT started_at, duration_seconds, is_running FROM ${existingTable} WHERE event_id = $1 LIMIT 1`,
      [event_id]
    );
    if (existingTimer.rows[0]?.is_running && existingTimer.rows[0].started_at) {
      const existingDur = Number(existingTimer.rows[0].duration_seconds) || dur;
      const startedMs = new Date(existingTimer.rows[0].started_at).getTime();
      if (Number.isFinite(startedMs) && startedMs < Date.now() + 86400000) {
        const existingRem = existingDur - (Date.now() - startedMs) / 1000;
        if (existingRem <= 15 && rem > existingDur * 0.85) {
          console.log(
            `🎬 Mitti sync-align: clamping full-cue reset (was ~${Math.round(existingRem)}s left, align wanted ${Math.round(rem)}s)`
          );
          rem = Math.max(0, Math.min(rem, Math.max(0, existingRem)));
        }
      }
    }

    const elapsed = dur - rem;
    const alignMs = align_at ? new Date(align_at).getTime() : Date.now();
    const compensationMs = Math.max(0, Math.min(15000, parseInt(latency_compensation_ms, 10) || 0));
    const startedAt = new Date(
      (Number.isFinite(alignMs) ? alignMs : Date.now()) - elapsed * 1000 - compensationMs
    ).toISOString();

    clearMittiPending(event_id);
    const prevSynced = mittiTimeSourceByEvent.get(event_id);
    const alignSeq = (prevSynced?.align_seq || 0) + 1;
    const reason =
      typeof align_reason === 'string' && align_reason.trim() ? align_reason.trim() : 'align';
    mittiTimeSourceByEvent.set(event_id, {
      time_source: 'mitti',
      item_id: parseInt(item_id, 10),
      align_seq: alignSeq,
      align_reason: reason,
      is_sub_cue: isSubCue,
    });

    console.log(
      `🎬 Mitti sync-align #${alignSeq} (${reason})${isSubCue ? ' [sub-cue]' : ''} - Event: ${event_id}, Item: ${item_id}, dur: ${dur}s, rem: ${rem}s, latency_ms: ${compensationMs}`
    );

    let broadcastData;
    if (isSubCue) {
      const rowNum = Number.isFinite(Number(row_number)) ? parseInt(row_number, 10) : 0;
      await pool.query(
        `INSERT INTO sub_cue_timers
         (event_id, item_id, user_id, user_name, user_role, duration_seconds, row_number, cue_display, timer_id,
          is_active, is_running, started_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, true, $10::timestamptz, NOW(), NOW())
         ON CONFLICT (event_id) DO UPDATE SET
           item_id = EXCLUDED.item_id,
           user_id = EXCLUDED.user_id,
           user_name = EXCLUDED.user_name,
           user_role = EXCLUDED.user_role,
           duration_seconds = EXCLUDED.duration_seconds,
           row_number = EXCLUDED.row_number,
           cue_display = EXCLUDED.cue_display,
           is_active = true,
           is_running = true,
           started_at = EXCLUDED.started_at,
           updated_at = NOW()`,
        [
          event_id,
          parseInt(item_id, 10),
          user_id || 'companion-mitti',
          'Mitti Sync',
          'OPERATOR',
          dur,
          rowNum,
          cue_is || `CUE ${item_id}`,
          null,
          startedAt,
        ]
      );
      const subResult = await pool.query(
        'SELECT * FROM sub_cue_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      broadcastData = broadcastSubCueTimerUpdated(event_id, subResult.rows[0]);
      const mainResult = await pool.query(
        'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      if (mainResult.rows[0]) broadcastTimerUpdated(event_id, mainResult.rows[0]);
    } else {
      await pool.query(
        `
        INSERT INTO active_timers (
          event_id, item_id, user_id, user_name, user_role, timer_state, is_active, is_running,
          started_at, last_loaded_cue_id, cue_is, duration_seconds, elapsed_seconds, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, 'running', true, true, $8::timestamptz, $2, $6, $7, 0, NOW(), NOW())
        ON CONFLICT (event_id)
        DO UPDATE SET
          item_id = $2,
          user_id = $3,
          user_name = $4,
          user_role = $5,
          timer_state = 'running',
          is_active = true,
          is_running = true,
          started_at = $8::timestamptz,
          last_loaded_cue_id = $2,
          cue_is = COALESCE($6, active_timers.cue_is),
          duration_seconds = $7,
          elapsed_seconds = 0,
          updated_at = NOW()
      `,
        [
          event_id,
          parseInt(item_id, 10),
          user_id || 'companion-mitti',
          'Mitti Sync',
          'OPERATOR',
          cue_is || `CUE ${item_id}`,
          dur,
          startedAt,
        ]
      );

      const timerResult = await pool.query(
        'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      broadcastData = broadcastTimerUpdated(event_id, timerResult.rows[0]);
    }

    res.json({
      success: true,
      message: isSubCue ? 'Mitti sub-cue timer aligned' : 'Mitti timer aligned',
      event_id,
      item_id: parseInt(item_id, 10),
      is_sub_cue: isSubCue,
      duration_seconds: dur,
      remaining_seconds: rem,
      time_source: 'mitti',
      mitti_state: 'synced',
      mitti_align_seq: alignSeq,
      mitti_align_reason: reason,
      latency_compensation_ms: compensationMs,
    });
    console.log(`📡 Mitti sync-align broadcast to event:${event_id}`, broadcastData);
  } catch (error) {
    console.error('Error in mitti-sync-align:', error);
    res.status(500).json({ error: 'Failed to mitti-sync-align', details: error.message });
  }
});

app.post('/api/timers/mitti-end', async (req, res) => {
  try {
    const { event_id } = req.body;
    if (!event_id) {
      return res.status(400).json({ error: 'event_id is required' });
    }
    const synced = mittiTimeSourceByEvent.get(event_id);
    const pending = mittiPendingByEvent.get(event_id);
    const wasSubCue = !!(synced?.is_sub_cue ?? pending?.is_sub_cue);
    blockMittiAlign(event_id);
    clearAllMittiState(event_id);
    console.log(
      `🎬 Mitti end - cleared Mitti state for event: ${event_id}${wasSubCue ? ' [sub-cue]' : ''}`
    );
    await releaseSyncIdentityAndBroadcast(event_id, 'companion-mitti', 'Mitti Sync');

    if (wasSubCue) {
      const stopResult = await pool.query(
        `UPDATE sub_cue_timers
         SET is_running = false, is_active = false, updated_at = NOW()
         WHERE event_id = $1 AND is_running = true
         RETURNING *`,
        [event_id]
      );
      if (stopResult.rows.length > 0) {
        broadcastUpdate(event_id, 'subCueTimerStopped', {
          event_id,
          stopped_count: stopResult.rows.length,
        });
        console.log(`🎬 Mitti end - stopped ${stopResult.rows.length} sub-cue timer(s)`);
      }
    }

    res.json({ success: true, message: 'Mitti time source cleared', event_id });
  } catch (error) {
    console.error('Error in mitti-end:', error);
    res.status(500).json({ error: 'Failed to mitti-end', details: error.message });
  }
});

// AV-Playout / CasparCG: mark cue armed (loaded, waiting for WebSocket telemetry)
app.post('/api/timers/avplayout-arm', async (req, res) => {
  try {
    const { event_id, item_id, is_sub_cue } = req.body;
    if (!event_id || item_id == null) {
      return res.status(400).json({ error: 'event_id and item_id are required' });
    }
    const isSubCue = !!is_sub_cue;
    clearAllResolumeState(event_id);
    clearAllMittiState(event_id);
    clearAvPlayoutTimeSource(event_id);
    avplayoutPendingByEvent.set(event_id, { item_id: parseInt(item_id, 10), is_sub_cue: isSubCue });
    if (isSubCue) {
      const subResult = await pool.query(
        'SELECT * FROM sub_cue_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      if (subResult.rows[0]) broadcastSubCueTimerUpdated(event_id, subResult.rows[0]);
    } else {
      const timerResult = await pool.query(
        'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      if (timerResult.rows[0]) broadcastTimerUpdated(event_id, timerResult.rows[0]);
    }
    res.json({
      success: true,
      event_id,
      item_id: parseInt(item_id, 10),
      is_sub_cue: isSubCue,
      avplayout_state: 'armed',
    });
  } catch (error) {
    console.error('Error in avplayout-arm:', error);
    res.status(500).json({ error: 'Failed to avplayout-arm', details: error.message });
  }
});

app.post('/api/timers/avplayout-disarm', async (req, res) => {
  try {
    const { event_id } = req.body;
    if (!event_id) return res.status(400).json({ error: 'event_id is required' });
    const synced = avplayoutTimeSourceByEvent.get(event_id);
    const pending = avplayoutPendingByEvent.get(event_id);
    const itemId = synced?.item_id ?? pending?.item_id;
    clearAllAvPlayoutState(event_id);
    await stopSyncedCueAndBroadcast(event_id, 'companion-avplayout', 'AV-Playout Sync', itemId);
    res.json({ success: true, event_id });
  } catch (error) {
    console.error('Error in avplayout-disarm:', error);
    res.status(500).json({ error: 'Failed to avplayout-disarm', details: error.message });
  }
});

// AV-Playout: one-shot align from Companion WebSocket telemetry
app.post('/api/timers/avplayout-sync-align', async (req, res) => {
  try {
    const {
      event_id,
      item_id,
      duration_seconds,
      remaining_seconds,
      cue_is,
      user_id,
      align_at,
      latency_compensation_ms,
      align_reason,
      is_sub_cue,
      row_number,
    } = req.body;
    if (!event_id || item_id == null) {
      return res.status(400).json({ error: 'event_id and item_id are required' });
    }
    if (remaining_seconds == null || remaining_seconds === '') {
      return res.status(400).json({ error: 'remaining_seconds is required' });
    }

    const isSubCue = !!is_sub_cue;
    const dur = Math.max(1, Math.floor(Number(duration_seconds) || 300));
    let rem = Math.max(0, Math.min(dur, Number(remaining_seconds)));

    const existingTable = isSubCue ? 'sub_cue_timers' : 'active_timers';
    const existingTimer = await pool.query(
      `SELECT started_at, duration_seconds, is_running FROM ${existingTable} WHERE event_id = $1 LIMIT 1`,
      [event_id]
    );
    const reasonEarly =
      typeof align_reason === 'string' && align_reason.trim() ? align_reason.trim() : 'align';
    // Allow loop restarts to reset remaining (Caspar looped clip)
    const allowLoopReset = reasonEarly === 'loop';
    if (!allowLoopReset && existingTimer.rows[0]?.is_running && existingTimer.rows[0].started_at) {
      const existingDur = Number(existingTimer.rows[0].duration_seconds) || dur;
      const startedMs = new Date(existingTimer.rows[0].started_at).getTime();
      if (Number.isFinite(startedMs) && startedMs < Date.now() + 86400000) {
        const existingRem = existingDur - (Date.now() - startedMs) / 1000;
        if (existingRem <= 15 && rem > existingDur * 0.85) {
          console.log(
            `🎬 AV-Playout sync-align: clamping full-cue reset (was ~${Math.round(existingRem)}s left, align wanted ${Math.round(rem)}s)`
          );
          rem = Math.max(0, Math.min(rem, Math.max(0, existingRem)));
        }
      }
    }

    const elapsed = dur - rem;
    const alignMs = align_at ? new Date(align_at).getTime() : Date.now();
    const compensationMs = Math.max(0, Math.min(15000, parseInt(latency_compensation_ms, 10) || 0));
    const startedAt = new Date(
      (Number.isFinite(alignMs) ? alignMs : Date.now()) - elapsed * 1000 - compensationMs
    ).toISOString();

    clearAvPlayoutPending(event_id);
    const prevSynced = avplayoutTimeSourceByEvent.get(event_id);
    const alignSeq = (prevSynced?.align_seq || 0) + 1;
    const reason = reasonEarly;
    avplayoutTimeSourceByEvent.set(event_id, {
      time_source: 'avplayout',
      item_id: parseInt(item_id, 10),
      align_seq: alignSeq,
      align_reason: reason,
      is_sub_cue: isSubCue,
    });

    console.log(
      `🎬 AV-Playout sync-align #${alignSeq} (${reason})${isSubCue ? ' [sub-cue]' : ''} - Event: ${event_id}, Item: ${item_id}, dur: ${dur}s, rem: ${rem}s, latency_ms: ${compensationMs}`
    );

    let broadcastData;
    if (isSubCue) {
      const rowNum = Number.isFinite(Number(row_number)) ? parseInt(row_number, 10) : 0;
      await pool.query(
        `INSERT INTO sub_cue_timers
         (event_id, item_id, user_id, user_name, user_role, duration_seconds, row_number, cue_display, timer_id,
          is_active, is_running, started_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, true, $10::timestamptz, NOW(), NOW())
         ON CONFLICT (event_id) DO UPDATE SET
           item_id = EXCLUDED.item_id,
           user_id = EXCLUDED.user_id,
           user_name = EXCLUDED.user_name,
           user_role = EXCLUDED.user_role,
           duration_seconds = EXCLUDED.duration_seconds,
           row_number = EXCLUDED.row_number,
           cue_display = EXCLUDED.cue_display,
           is_active = true,
           is_running = true,
           started_at = EXCLUDED.started_at,
           updated_at = NOW()`,
        [
          event_id,
          parseInt(item_id, 10),
          user_id || 'companion-avplayout',
          'AV-Playout Sync',
          'OPERATOR',
          dur,
          rowNum,
          cue_is || `CUE ${item_id}`,
          null,
          startedAt,
        ]
      );
      const subResult = await pool.query(
        'SELECT * FROM sub_cue_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      broadcastData = broadcastSubCueTimerUpdated(event_id, subResult.rows[0]);
      const mainResult = await pool.query(
        'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      if (mainResult.rows[0]) broadcastTimerUpdated(event_id, mainResult.rows[0]);
    } else {
      await pool.query(
        `
        INSERT INTO active_timers (
          event_id, item_id, user_id, user_name, user_role, timer_state, is_active, is_running,
          started_at, last_loaded_cue_id, cue_is, duration_seconds, elapsed_seconds, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, 'running', true, true, $8::timestamptz, $2, $6, $7, 0, NOW(), NOW())
        ON CONFLICT (event_id)
        DO UPDATE SET
          item_id = $2,
          user_id = $3,
          user_name = $4,
          user_role = $5,
          timer_state = 'running',
          is_active = true,
          is_running = true,
          started_at = $8::timestamptz,
          last_loaded_cue_id = $2,
          cue_is = COALESCE($6, active_timers.cue_is),
          duration_seconds = $7,
          elapsed_seconds = 0,
          updated_at = NOW()
      `,
        [
          event_id,
          parseInt(item_id, 10),
          user_id || 'companion-avplayout',
          'AV-Playout Sync',
          'OPERATOR',
          cue_is || `CUE ${item_id}`,
          dur,
          startedAt,
        ]
      );

      const timerResult = await pool.query(
        'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [event_id]
      );
      broadcastData = broadcastTimerUpdated(event_id, timerResult.rows[0]);
    }

    res.json({
      success: true,
      message: isSubCue ? 'AV-Playout sub-cue timer aligned' : 'AV-Playout timer aligned',
      event_id,
      item_id: parseInt(item_id, 10),
      is_sub_cue: isSubCue,
      duration_seconds: dur,
      remaining_seconds: rem,
      time_source: 'avplayout',
      avplayout_state: 'synced',
      avplayout_align_seq: alignSeq,
      avplayout_align_reason: reason,
      latency_compensation_ms: compensationMs,
    });
    console.log(`📡 AV-Playout sync-align broadcast to event:${event_id}`, broadcastData);
  } catch (error) {
    console.error('Error in avplayout-sync-align:', error);
    res.status(500).json({ error: 'Failed to avplayout-sync-align', details: error.message });
  }
});

app.post('/api/timers/avplayout-end', async (req, res) => {
  try {
    const { event_id } = req.body;
    if (!event_id) {
      return res.status(400).json({ error: 'event_id is required' });
    }
    const synced = avplayoutTimeSourceByEvent.get(event_id);
    const pending = avplayoutPendingByEvent.get(event_id);
    const wasSubCue = !!(synced?.is_sub_cue ?? pending?.is_sub_cue);
    clearAllAvPlayoutState(event_id);
    console.log(
      `🎬 AV-Playout end - cleared state for event: ${event_id}${wasSubCue ? ' [sub-cue]' : ''}`
    );
    await releaseSyncIdentityAndBroadcast(event_id, 'companion-avplayout', 'AV-Playout Sync');

    if (wasSubCue) {
      const stopResult = await pool.query(
        `UPDATE sub_cue_timers
         SET is_running = false, is_active = false, updated_at = NOW()
         WHERE event_id = $1 AND is_running = true
         RETURNING *`,
        [event_id]
      );
      if (stopResult.rows.length > 0) {
        broadcastUpdate(event_id, 'subCueTimerStopped', {
          event_id,
          stopped_count: stopResult.rows.length,
        });
      }
    }

    res.json({ success: true, message: 'AV-Playout time source cleared', event_id });
  } catch (error) {
    console.error('Error in avplayout-end:', error);
    res.status(500).json({ error: 'Failed to avplayout-end', details: error.message });
  }
});

// ========================================
// Socket.IO connection handling
// ========================================

// Presence: who's viewing Run of Show per event (in-memory, no DB)
const presenceByEvent = new Map(); // eventId -> Map(socketId -> { userId, userName, userEmail, userRole, joinedAt })
/** Latest Content Review cue selection per event (master/slave follow). */
const contentReviewLastSelection = new Map(); // eventId -> { itemId, fromUserId, fromUserName }
/** Last loaded/shared script per event (catch-up for late joiners / Director View). */
const eventActiveScripts = new Map(); // eventId -> { scriptId, scriptName, scriptText, comments, updatedAt }
const socketToEvent = new Map();   // socketId -> eventId (for cleanup on disconnect)

/** Per-row edit locks: eventId -> Map(rowId -> { userId, userName, socketId, timestamp }) */
const locksByEvent = new Map();
const ROW_LOCK_TTL_MS = 30000;

function broadcastPresence(eventId) {
  const m = presenceByEvent.get(eventId);
  const list = m ? Array.from(m.values()).map((v) => ({ userId: v.userId, userName: v.userName, userEmail: v.userEmail || '', userRole: v.userRole })) : [];
  io.to(`event:${eventId}`).emit('update', { type: 'presenceUpdated', data: list });
}

function getEventLocks(eventId) {
  const key = String(eventId);
  if (!locksByEvent.has(key)) locksByEvent.set(key, new Map());
  return locksByEvent.get(key);
}

function locksSnapshot(eventId) {
  const locks = locksByEvent.get(String(eventId));
  if (!locks || locks.size === 0) return [];
  return Array.from(locks.entries()).map(([rowId, lock]) => ({
    rowId: Number(rowId),
    userId: lock.userId,
    userName: lock.userName || '',
  }));
}

function broadcastRowLocked(eventId, rowId, lock) {
  io.to(`event:${eventId}`).emit('update', {
    type: 'rowLocked',
    data: { eventId: String(eventId), rowId: Number(rowId), userId: lock.userId, userName: lock.userName || '' },
  });
}

function broadcastRowUnlocked(eventId, rowId) {
  io.to(`event:${eventId}`).emit('update', {
    type: 'rowUnlocked',
    data: { eventId: String(eventId), rowId: Number(rowId) },
  });
}

function releaseRowLock(eventId, rowId) {
  const locks = locksByEvent.get(String(eventId));
  if (!locks) return false;
  const key = String(rowId);
  if (!locks.has(key)) return false;
  locks.delete(key);
  if (locks.size === 0) locksByEvent.delete(String(eventId));
  broadcastRowUnlocked(eventId, rowId);
  return true;
}

function releaseSocketRowLocks(socketId) {
  for (const [eventId, locks] of locksByEvent.entries()) {
    const toRelease = [];
    for (const [rowId, lock] of locks.entries()) {
      if (lock.socketId === socketId) toRelease.push(rowId);
    }
    for (const rowId of toRelease) {
      locks.delete(rowId);
      broadcastRowUnlocked(eventId, rowId);
      console.log(`🔒 Row lock released (disconnect): event=${eventId} row=${rowId}`);
    }
    if (locks.size === 0) locksByEvent.delete(eventId);
  }
}

// Expire idle row locks so they never stick after a crash / lost connection
setInterval(() => {
  const now = Date.now();
  for (const [eventId, locks] of locksByEvent.entries()) {
    const expired = [];
    for (const [rowId, lock] of locks.entries()) {
      if (now - (lock.timestamp || 0) > ROW_LOCK_TTL_MS) expired.push(rowId);
    }
    for (const rowId of expired) {
      locks.delete(rowId);
      broadcastRowUnlocked(eventId, rowId);
      console.log(`🔒 Row lock expired (idle): event=${eventId} row=${rowId}`);
    }
    if (locks.size === 0) locksByEvent.delete(eventId);
  }
}, 5000);

io.on('connection', (socket) => {
  console.log(`🔌 Socket.IO client connected: ${socket.id}`);
  
  // Send server time to client immediately on connection for clock sync
  socket.emit('serverTime', { serverTime: new Date().toISOString() });
  
  // Join event room
  socket.on('joinEvent', (eventId) => {
    socket.join(`event:${eventId}`);
    console.log(`🔌 Socket.IO client ${socket.id} joined event:${eventId}`);
    // Send server time again when joining event
    socket.emit('serverTime', { serverTime: new Date().toISOString() });
    // Catch up late joiners / reconnects with current row locks
    const snapshot = locksSnapshot(eventId);
    if (snapshot.length > 0) {
      socket.emit('update', { type: 'rowLocksSnapshot', data: { eventId: String(eventId), locks: snapshot } });
    }
    // Catch up with active script for this event (Scripts Follow / Director View)
    const activeScript = eventActiveScripts.get(String(eventId));
    if (activeScript && activeScript.scriptText) {
      socket.emit('scriptContentSync', {
        eventId: String(eventId),
        scriptId: activeScript.scriptId || null,
        scriptName: activeScript.scriptName || '',
        scriptText: activeScript.scriptText,
        comments: activeScript.comments || [],
        catchUp: true,
        timestamp: activeScript.updatedAt || Date.now(),
      });
    }
    const followCatchUp = eventScriptCueFollow.get(String(eventId));
    if (followCatchUp) socket.emit('scriptCueFollow', followCatchUp);
  });
  
  // Leave event room
  socket.on('leaveEvent', (eventId) => {
    socket.leave(`event:${eventId}`);
    console.log(`🔌 Socket.IO client ${socket.id} left event:${eventId}`);
  });

  /** Public guest view — token validates access; joins guest-event room only. */
  socket.on('joinGuestEvent', async (rawToken) => {
    const token = String(rawToken || '').trim();
    if (!isGuestToken(token)) {
      socket.emit('guestJoinError', { error: 'Invalid or expired guest link.' });
      return;
    }
    try {
      await ensureGuestLinkSchema(pool);
      const guest = await lookupGuestByToken(pool, token);
      if (!guest || guest.revoked_at) {
        socket.emit('guestJoinError', { error: 'Invalid or expired guest link.' });
        return;
      }
      const eventId = String(guest.event_id);
      const room = guestEventRoom(eventId);
      if (socket.data.guestEventId && socket.data.guestEventId !== eventId) {
        socket.leave(guestEventRoom(socket.data.guestEventId));
      }
      socket.join(room);
      socket.data.guestEventId = eventId;
      socket.data.guestLinkId = guest.id;
      console.log(`👤 Guest socket ${socket.id} joined ${room}`);

      const payload = await loadGuestEventPayload(pool, eventId);
      if (!payload) {
        socket.emit('guestJoinError', { error: 'This event is no longer available.' });
        return;
      }
      await touchGuestLinkUsed(pool, guest.id);
      socket.emit('guestInitialSync', { ok: true, ...payload });
      socket.emit('serverTime', { serverTime: new Date().toISOString() });
    } catch (error) {
      if (isMissingGuestTableError(error)) {
        socket.emit('guestJoinError', { error: 'Guest links are not available yet.', needsMigration: true });
        return;
      }
      console.error('[joinGuestEvent]', error);
      socket.emit('guestJoinError', { error: 'Failed to join guest view.' });
    }
  });

  socket.on('leaveGuestEvent', () => {
    const eventId = socket.data.guestEventId;
    if (eventId) {
      socket.leave(guestEventRoom(eventId));
      delete socket.data.guestEventId;
      delete socket.data.guestLinkId;
      console.log(`👤 Guest socket ${socket.id} left ${guestEventRoom(eventId)}`);
    }
  });

  // Presence: user viewing Run of Show for this event
  socket.on('presenceJoin', (data) => {
    const { eventId, userId, userName, userEmail, userRole } = data || {};
    if (!eventId || !userId) return;
    if (!presenceByEvent.has(eventId)) presenceByEvent.set(eventId, new Map());
    const eventPresence = presenceByEvent.get(eventId);
    const existing = eventPresence.get(socket.id);
    // Keep original join time across role/name refreshes on the same socket
    const joinedAt = existing?.joinedAt || Date.now();
    eventPresence.set(socket.id, {
      userId,
      userName: userName || '',
      userEmail: userEmail || '',
      userRole: userRole || 'VIEWER',
      joinedAt,
    });
    socketToEvent.set(socket.id, eventId);
    console.log(`👁️ Presence: ${userName || userId} joined event:${eventId}`);
    broadcastPresence(eventId);
  });

  // Per-row edit lock: claim (or refresh) a schedule row while editing
  socket.on('rowEditStart', (data) => {
    const { eventId, rowId, userId, userName } = data || {};
    if (!eventId || rowId == null || Number.isNaN(Number(rowId)) || !userId) return;
    const nid = Number(rowId);
    const locks = getEventLocks(eventId);
    const key = String(nid);
    const existing = locks.get(key);
    if (existing && existing.userId !== String(userId)) {
      // Already locked by someone else — re-send current lock so requester stays in sync
      socket.emit('update', {
        type: 'rowLocked',
        data: { eventId: String(eventId), rowId: nid, userId: existing.userId, userName: existing.userName || '' },
      });
      return;
    }
    // Same owner refreshing (heartbeat / re-focus): bump TTL only, don't re-broadcast
    if (existing && existing.userId === String(userId)) {
      existing.timestamp = Date.now();
      existing.socketId = socket.id;
      if (userName) existing.userName = String(userName);
      locks.set(key, existing);
      return;
    }
    const lock = {
      userId: String(userId),
      userName: userName ? String(userName) : '',
      socketId: socket.id,
      timestamp: Date.now(),
    };
    locks.set(key, lock);
    socketToEvent.set(socket.id, String(eventId));
    broadcastRowLocked(eventId, nid, lock);
    console.log(`🔒 Row lock start: event=${eventId} row=${nid} by ${lock.userName || lock.userId}`);
  });

  socket.on('rowEditEnd', (data) => {
    const { eventId, rowId, userId } = data || {};
    if (!eventId || rowId == null || Number.isNaN(Number(rowId))) return;
    const nid = Number(rowId);
    const locks = locksByEvent.get(String(eventId));
    if (!locks) return;
    const existing = locks.get(String(nid));
    if (!existing) return;
    // Only the lock owner (or same socket) can release
    if (userId && existing.userId !== String(userId) && existing.socketId !== socket.id) return;
    releaseRowLock(eventId, nid);
    console.log(`🔒 Row lock end: event=${eventId} row=${nid}`);
  });

  socket.on('rowLocksRequest', (data) => {
    const { eventId } = data || {};
    if (!eventId) return;
    socket.emit('update', {
      type: 'rowLocksSnapshot',
      data: { eventId: String(eventId), locks: locksSnapshot(eventId) },
    });
  });
  
  // Handle reset all states event
  socket.on('resetAllStates', (data) => {
    console.log(`🔄 Reset all states requested for event: ${data.eventId}`);
    // Broadcast reset event to all clients in the event room
    io.to(`event:${data.eventId}`).emit('update', {
      type: 'resetAllStates',
      data: { eventId: data.eventId }
    });
    
    // Also broadcast completed cues cleared event
    io.to(`event:${data.eventId}`).emit('update', {
      type: 'completedCuesUpdated',
      data: { cleared: true, eventId: data.eventId }
    });
    
    console.log(`📡 Reset all states and completed cues cleared broadcasted to event:${data.eventId}`);
  });

  socket.on('ledOutputClear', (data) => {
    const { eventId } = data || {};
    if (!eventId) return;
    console.log(`📺 LED output clear requested for event: ${eventId}`);
    io.to(`event:${eventId}`).emit('update', {
      type: 'ledOutputClear',
      data: { eventId },
    });
  });

  // Content Review: one browser drives cue selection; others can follow (same event room).
  socket.on('contentReviewSelectionUpdate', (data) => {
    const { eventId, itemId, userId, userName } = data || {};
    if (!eventId || itemId == null || Number.isNaN(Number(itemId))) return;
    const nid = Number(itemId);
    contentReviewLastSelection.set(String(eventId), {
      itemId: nid,
      fromUserId: userId ? String(userId) : '',
      fromUserName: userName ? String(userName) : ''
    });
    socket.to(`event:${eventId}`).emit('contentReviewSelectionSync', {
      eventId: String(eventId),
      itemId: nid,
      fromUserId: userId ? String(userId) : '',
      fromUserName: userName ? String(userName) : ''
    });
  });

  socket.on('contentReviewRequestState', (data) => {
    const { eventId } = data || {};
    if (!eventId) return;
    const last = contentReviewLastSelection.get(String(eventId));
    if (!last) return;
    socket.emit('contentReviewSelectionSync', {
      eventId: String(eventId),
      itemId: last.itemId,
      fromUserId: last.fromUserId,
      fromUserName: last.fromUserName,
      catchUp: true
    });
  });

  // Handle script scroll position updates (+ optional teleprompter viewport for Director Follow)
  socket.on('scriptScrollUpdate', (data) => {
    const {
      eventId,
      scrollPosition,
      lineNumber,
      fontSize,
      voiceHighlight,
      guideLinePosition,
      settings,
    } = data || {};
    console.log(`📜 Script scroll update for event:${eventId} - position: ${scrollPosition}, line: ${lineNumber}, fontSize: ${fontSize}`);
    
    // Broadcast to all other clients in the event room (except sender)
    socket.to(`event:${eventId}`).emit('scriptScrollSync', {
      eventId,
      scrollPosition,
      lineNumber,
      fontSize,
      voiceHighlight: voiceHighlight ?? null,
      guideLinePosition:
        typeof guideLinePosition === 'number' ? guideLinePosition : undefined,
      settings: settings && typeof settings === 'object' ? settings : undefined,
      timestamp: Date.now()
    });
  });

  // Active script for an event — load/save/import broadcasts to everyone on the event
  socket.on('scriptContentUpdate', (data) => {
    const eventId = data?.eventId != null ? String(data.eventId) : '';
    if (!eventId) return;
    const scriptText = typeof data.scriptText === 'string' ? data.scriptText : '';
    const voiceIgnoreLines = Array.isArray(data.voiceIgnoreLines)
      ? data.voiceIgnoreLines
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 0)
      : [];
    const payload = {
      eventId,
      scriptId: data.scriptId != null ? String(data.scriptId) : null,
      scriptName: typeof data.scriptName === 'string' ? data.scriptName : '',
      scriptText,
      comments: Array.isArray(data.comments) ? data.comments : [],
      voiceIgnoreLines,
      fromUserId: data.fromUserId != null ? String(data.fromUserId) : '',
      fromUserName: data.fromUserName != null ? String(data.fromUserName) : '',
      timestamp: Date.now(),
    };
    eventActiveScripts.set(eventId, {
      scriptId: payload.scriptId,
      scriptName: payload.scriptName,
      scriptText: payload.scriptText,
      comments: payload.comments,
      voiceIgnoreLines: payload.voiceIgnoreLines,
      updatedAt: payload.timestamp,
    });
    console.log(
      `📜 Script content sync for event:${eventId} (${payload.scriptName || 'untitled'}, ${payload.scriptText.length} chars)`
    );
    io.to(`event:${eventId}`).emit('scriptContentSync', payload);
  });

  socket.on('scriptContentRequest', (data) => {
    const eventId = data?.eventId != null ? String(data.eventId) : '';
    if (!eventId) return;
    const activeScript = eventActiveScripts.get(eventId);
    if (!activeScript || !activeScript.scriptText) return;
    socket.emit('scriptContentSync', {
      eventId,
      scriptId: activeScript.scriptId || null,
      scriptName: activeScript.scriptName || '',
      scriptText: activeScript.scriptText,
      comments: activeScript.comments || [],
      voiceIgnoreLines: activeScript.voiceIgnoreLines || [],
      catchUp: true,
      timestamp: activeScript.updatedAt || Date.now(),
    });
  });

  // Handle comment updates (add, edit, delete)
  socket.on('scriptCommentUpdate', (data) => {
    const { eventId, action, comment, commentId } = data;
    console.log(`💬 Script comment ${action} for event:${eventId}`, commentId);
    
    // Broadcast to all clients in the event room (including sender for confirmation)
    io.to(`event:${eventId}`).emit('scriptCommentSync', {
      action, // 'add', 'edit', 'delete'
      comment,
      commentId,
      timestamp: Date.now()
    });
  });

  // Handle teleprompter settings updates
  socket.on('teleprompterSettingsUpdate', (data) => {
    const { eventId, settings } = data;
    console.log(`🎨 Teleprompter settings update for event:${eventId}`);
    
    // Broadcast to all other clients in the event room (except sender)
    socket.to(`event:${eventId}`).emit('teleprompterSettingsUpdated', {
      eventId,
      settings,
      timestamp: Date.now()
    });
  });

  // Handle teleprompter guide line position updates
  socket.on('teleprompterGuideLineUpdate', (data) => {
    const { eventId, guideLinePosition } = data;
    console.log(`📏 Teleprompter guide line update for event:${eventId}, position:${guideLinePosition}%`);
    
    // Broadcast to all other clients in the event room (except sender)
    socket.to(`event:${eventId}`).emit('teleprompterGuideLineUpdated', {
      eventId,
      guideLinePosition,
      timestamp: Date.now()
    });
  });

  // Cue Cards → Clock / Fullscreen Timer overlay (scroller push)
  socket.on('cueCardsClockUpdate', (data) => {
    const { eventId, enabled, slideIndex, slide, comments } = data || {};
    if (!eventId) return;
    io.to(`event:${eventId}`).emit('cueCardsClockSync', {
      eventId,
      enabled: !!enabled,
      slideIndex: slideIndex ?? null,
      slide: enabled ? slide || null : null,
      comments: enabled ? comments || [] : [],
      timestamp: Date.now(),
    });
  });

  // PowerPoint → Clock / Fullscreen Timer overlay (manual or auto-push)
  socket.on('pptClockUpdate', (data) => {
    const {
      eventId,
      enabled,
      imageUrl,
      liveCaptureUrl,
      liveCaptureActive,
      slideIndex,
      deckName,
      itemId,
      auto,
    } = data || {};
    if (!eventId) return;
    io.to(`event:${eventId}`).emit('pptClockSync', {
      eventId,
      enabled: !!enabled,
      imageUrl: enabled ? imageUrl || '' : '',
      liveCaptureUrl: enabled ? liveCaptureUrl || '' : '',
      liveCaptureActive: !!(enabled && liveCaptureActive),
      slideIndex: enabled ? slideIndex ?? null : null,
      deckName: enabled ? deckName || '' : '',
      itemId: enabled ? itemId ?? null : null,
      auto: !!(enabled && auto),
      timestamp: Date.now(),
    });
  });

  // Teleprompter → Clock / Fullscreen Timer overlay (scroller push)
  socket.on('teleprompterClockUpdate', (data) => {
    const {
      eventId,
      enabled,
      scriptText,
      scrollPosition,
      settings,
      guideLinePosition,
      comments,
      voiceIgnoreLines,
      scriptName,
      voiceHighlight,
    } = data || {};
    if (!eventId) return;
    io.to(`event:${eventId}`).emit('teleprompterClockSync', {
      eventId,
      enabled: !!enabled,
      scriptText,
      scrollPosition: scrollPosition ?? 0,
      settings: settings || null,
      guideLinePosition: guideLinePosition ?? null,
      comments: comments || null,
      voiceIgnoreLines: Array.isArray(voiceIgnoreLines) ? voiceIgnoreLines : [],
      scriptName: scriptName || null,
      voiceHighlight: voiceHighlight ?? null,
      timestamp: Date.now(),
    });
  });

  // Cue Cards: scroller slide index → viewers
  socket.on('cueCardsSlideUpdate', (data) => {
    const { eventId, slideIndex, slideId } = data || {};
    if (!eventId) return;
    socket.to(`event:${eventId}`).emit('cueCardsSlideSync', {
      eventId,
      slideIndex,
      slideId,
      timestamp: Date.now(),
    });
  });

  // Cue Cards: deck content changed (slides / cue ranges)
  socket.on('cueCardsDeckUpdate', (data) => {
    const { eventId, deck } = data || {};
    if (!eventId) return;
    socket.to(`event:${eventId}`).emit('cueCardsDeckSync', {
      eventId,
      deck,
      timestamp: Date.now(),
    });
  });

  // Cue Cards: comment add/edit/delete
  socket.on('cueCardsCommentUpdate', (data) => {
    const { eventId, action, comment, commentId } = data || {};
    if (!eventId) return;
    io.to(`event:${eventId}`).emit('cueCardsCommentSync', {
      eventId,
      action,
      comment,
      commentId,
      timestamp: Date.now(),
    });
  });

  // Handle overtime update event
  socket.on('overtimeUpdate', (data) => {
    const { event_id, item_id, overtimeMinutes } = data;
    console.log(`⏰ Overtime update for event:${event_id}, item:${item_id}, overtime:${overtimeMinutes} minutes`);
    
    // Broadcast to all other clients in the event room (except sender)
    socket.to(`event:${event_id}`).emit('overtimeUpdate', {
      event_id,
      item_id,
      overtimeMinutes
    });
  });

  // Handle show start overtime update event
  socket.on('showStartOvertimeUpdate', (data) => {
    const { event_id, item_id, showStartOvertime, scheduledTime, actualTime } = data;
    console.log(`⭐ Show start overtime update for event:${event_id}, item:${item_id}, overtime:${showStartOvertime} minutes`);
    
    // Broadcast to all other clients in the event room (except sender)
    socket.to(`event:${event_id}`).emit('showStartOvertimeUpdate', {
      event_id,
      item_id,
      showStartOvertime,
      scheduledTime,
      actualTime
    });
  });

  // Handle start cue selection update event
  socket.on('startCueSelectionUpdate', (data) => {
    const { event_id, item_id } = data;
    console.log(`⭐ Start cue selection update for event:${event_id}, item:${item_id}`);
    
    // Broadcast to all other clients in the event room (except sender)
    socket.to(`event:${event_id}`).emit('startCueSelectionUpdate', {
      event_id,
      item_id
    });
  });

  // Handle sync request event
  socket.on('requestSync', async (data) => {
    console.log(`🔄 Sync request received for event: ${data.eventId}`);
    
    try {
      // Get fresh data from database
      const runOfShowData = await pool.query(
        'SELECT * FROM run_of_show_data WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
        [data.eventId]
      );
      
      if (runOfShowData.rows.length > 0) {
        const freshData = runOfShowData.rows[0];
        console.log(`📡 Sync: Broadcasting fresh data for event: ${data.eventId}`);
        
        // Broadcast fresh data to all clients in the event room
        io.to(`event:${data.eventId}`).emit('update', {
          type: 'runOfShowDataUpdated',
          data: freshData
        });
        
        console.log(`✅ Sync: Fresh data broadcasted to event:${data.eventId}`);
      } else {
        console.log(`⚠️ Sync: No data found for event: ${data.eventId}`);
      }
    } catch (error) {
      console.error('❌ Sync request error:', error);
    }
  });

  socket.on('forceClockSync', async (data) => {
    const eventId = data?.eventId != null ? String(data.eventId) : '';
    if (!eventId || String(socketToEvent.get(socket.id) || '') !== eventId) return;
    const presence = presenceByEvent.get(eventId)?.get(socket.id);
    if (presence?.userRole !== 'OPERATOR') {
      console.warn(`🕐 Rejected force clock sync from non-operator socket: ${socket.id}`);
      return;
    }

    console.log(`🕐 Force clock sync requested for event: ${eventId}`);
    try {
      const [activeResult, subCueResult, messageResult] = await Promise.all([
        pool.query(
          'SELECT * FROM active_timers WHERE event_id = $1 ORDER BY updated_at DESC LIMIT 1',
          [eventId]
        ),
        pool.query(
          'SELECT * FROM sub_cue_timers WHERE event_id = $1 AND is_running = true ORDER BY created_at DESC',
          [eventId]
        ),
        pool.query(
          'SELECT * FROM timer_messages WHERE event_id = $1 AND enabled = true ORDER BY created_at DESC LIMIT 1',
          [eventId]
        ),
      ]);

      const activeTimer = activeResult.rows[0];
      if (activeTimer && activeTimer.is_active !== false && activeTimer.timer_state !== 'stopped') {
        broadcastTimerUpdated(eventId, activeTimer);
      } else {
        io.to(`event:${eventId}`).emit('update', {
          type: 'timersStopped',
          data: { event_id: eventId },
        });
      }

      if (subCueResult.rows.length > 0) {
        for (const timerRow of subCueResult.rows) {
          broadcastSubCueTimerUpdated(eventId, timerRow);
        }
      } else {
        io.to(`event:${eventId}`).emit('update', {
          type: 'subCueTimerStopped',
          data: { event_id: eventId },
        });
      }

      io.to(`event:${eventId}`).emit('update', {
        type: 'timerMessageUpdated',
        data: messageResult.rows[0] || { event_id: eventId, message: '', enabled: false },
      });
      io.to(`event:${eventId}`).emit('serverTime', {
        serverTime: new Date().toISOString(),
      });
      console.log(`✅ Force clock sync broadcast for event: ${eventId}`);
    } catch (error) {
      console.error('❌ Force clock sync error:', error);
    }
  });

  // Handle disconnection
  socket.on('disconnect', () => {
    releaseSocketRowLocks(socket.id);
    if (socket.data.guestEventId) {
      socket.leave(guestEventRoom(socket.data.guestEventId));
    }
    const eventId = socketToEvent.get(socket.id);
    if (eventId) {
      const m = presenceByEvent.get(eventId);
      if (m) {
        m.delete(socket.id);
        if (m.size === 0) presenceByEvent.delete(eventId);
      }
      socketToEvent.delete(socket.id);
      broadcastPresence(eventId);
      console.log(`👁️ Presence: socket ${socket.id} left event:${eventId}`);
    }
    console.log(`🔌 Socket.IO client disconnected: ${socket.id}`);
  });
});

// ===========================================
// BACKUP API ENDPOINTS
// ===========================================

/** Inactive auto-backup owners lose the lease after this (others can enable Auto). */
const AUTO_BACKUP_LEASE_TTL_MS = 12 * 60 * 1000;

async function ensureAutoBackupLeaseTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.auto_backup_lease (
      event_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT,
      interval_minutes INTEGER NOT NULL DEFAULT 10,
      heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

function isAutoBackupLeaseFresh(heartbeatAt) {
  if (!heartbeatAt) return false;
  const t = new Date(heartbeatAt).getTime();
  if (Number.isNaN(t)) return false;
  return Date.now() - t < AUTO_BACKUP_LEASE_TTL_MS;
}

function mapAutoBackupLeaseRow(row) {
  if (!row) return null;
  const active = isAutoBackupLeaseFresh(row.heartbeat_at);
  return {
    eventId: row.event_id,
    userId: row.user_id,
    userName: row.user_name || 'Someone',
    intervalMinutes: Number(row.interval_minutes) || 10,
    heartbeatAt: row.heartbeat_at ? new Date(row.heartbeat_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    active,
  };
}

function emitAutoBackupLeaseUpdate(eventId, lease) {
  try {
    io.to(`event:${eventId}`).emit('update', {
      type: 'autoBackupLeaseUpdate',
      data: { event_id: eventId, lease },
    });
  } catch (err) {
    console.warn('⚠️ Failed to emit autoBackupLeaseUpdate:', err?.message || err);
  }
}

// Get current auto-backup lease for an event (null / inactive if expired)
app.get('/api/auto-backup-lease/:eventId', async (req, res) => {
  try {
    await ensureAutoBackupLeaseTable();
    const eventId = String(req.params.eventId || '');
    const result = await pool.query(
      'SELECT * FROM auto_backup_lease WHERE event_id = $1 LIMIT 1',
      [eventId]
    );
    const lease = mapAutoBackupLeaseRow(result.rows[0]);
    res.json({ lease: lease && lease.active ? lease : null });
  } catch (error) {
    console.error('❌ Get auto-backup lease failed:', error);
    res.status(500).json({ error: 'Failed to get auto-backup lease' });
  }
});

// Claim (or refresh) exclusive auto-backup ownership for this event
app.post('/api/auto-backup-lease/:eventId/claim', async (req, res) => {
  try {
    await ensureAutoBackupLeaseTable();
    const eventId = String(req.params.eventId || '');
    const { userId, userName, intervalMinutes } = req.body || {};
    if (!eventId || !userId) {
      return res.status(400).json({ error: 'eventId and userId are required' });
    }
    const mins = Math.max(
      1,
      Math.min(120, Number(intervalMinutes) || 10)
    );
    const name = String(userName || 'Someone').slice(0, 200);

    const existing = await pool.query(
      'SELECT * FROM auto_backup_lease WHERE event_id = $1 LIMIT 1',
      [eventId]
    );
    const row = existing.rows[0];
    if (row && isAutoBackupLeaseFresh(row.heartbeat_at) && String(row.user_id) !== String(userId)) {
      return res.status(409).json({
        error: 'Auto backup is already enabled by another user',
        lease: mapAutoBackupLeaseRow(row),
      });
    }

    const upsert = await pool.query(
      `INSERT INTO auto_backup_lease (event_id, user_id, user_name, interval_minutes, heartbeat_at, created_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW())
       ON CONFLICT (event_id) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         user_name = EXCLUDED.user_name,
         interval_minutes = EXCLUDED.interval_minutes,
         heartbeat_at = NOW()
       RETURNING *`,
      [eventId, String(userId), name, mins]
    );
    const lease = mapAutoBackupLeaseRow(upsert.rows[0]);
    emitAutoBackupLeaseUpdate(eventId, lease);
    res.json({ ok: true, lease });
  } catch (error) {
    console.error('❌ Claim auto-backup lease failed:', error);
    res.status(500).json({ error: 'Failed to claim auto-backup lease' });
  }
});

// Heartbeat while Auto is on (keeps yellow ownership alive for others)
app.post('/api/auto-backup-lease/:eventId/heartbeat', async (req, res) => {
  try {
    await ensureAutoBackupLeaseTable();
    const eventId = String(req.params.eventId || '');
    const { userId, intervalMinutes } = req.body || {};
    if (!eventId || !userId) {
      return res.status(400).json({ error: 'eventId and userId are required' });
    }

    const existing = await pool.query(
      'SELECT * FROM auto_backup_lease WHERE event_id = $1 LIMIT 1',
      [eventId]
    );
    const row = existing.rows[0];
    if (!row || String(row.user_id) !== String(userId)) {
      return res.status(409).json({
        error: 'You do not hold the auto-backup lease',
        lease: mapAutoBackupLeaseRow(row),
      });
    }

    const mins =
      intervalMinutes != null
        ? Math.max(1, Math.min(120, Number(intervalMinutes) || 10))
        : Number(row.interval_minutes) || 10;

    const updated = await pool.query(
      `UPDATE auto_backup_lease
       SET heartbeat_at = NOW(), interval_minutes = $2
       WHERE event_id = $1 AND user_id = $3
       RETURNING *`,
      [eventId, mins, String(userId)]
    );
    const lease = mapAutoBackupLeaseRow(updated.rows[0]);
    emitAutoBackupLeaseUpdate(eventId, lease);
    res.json({ ok: true, lease });
  } catch (error) {
    console.error('❌ Heartbeat auto-backup lease failed:', error);
    res.status(500).json({ error: 'Failed to heartbeat auto-backup lease' });
  }
});

// Release lease (owner turns Auto off or leaves)
app.delete('/api/auto-backup-lease/:eventId', async (req, res) => {
  try {
    await ensureAutoBackupLeaseTable();
    const eventId = String(req.params.eventId || '');
    const userId = String(req.query.userId || req.body?.userId || '');
    if (!eventId || !userId) {
      return res.status(400).json({ error: 'eventId and userId are required' });
    }

    const deleted = await pool.query(
      'DELETE FROM auto_backup_lease WHERE event_id = $1 AND user_id = $2 RETURNING *',
      [eventId, userId]
    );
    if (deleted.rowCount > 0) {
      emitAutoBackupLeaseUpdate(eventId, null);
    }
    res.json({ ok: true, released: deleted.rowCount > 0 });
  } catch (error) {
    console.error('❌ Release auto-backup lease failed:', error);
    res.status(500).json({ error: 'Failed to release auto-backup lease' });
  }
});

async function ensureRunOfShowBackupsTable(queryable = pool) {
  await queryable.query(`
    CREATE TABLE IF NOT EXISTS public.run_of_show_backups (
      id SERIAL PRIMARY KEY,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      event_id VARCHAR(255) NOT NULL,
      event_name VARCHAR(255) NOT NULL,
      event_date DATE NOT NULL,
      event_location VARCHAR(255),
      backup_name VARCHAR(255) NOT NULL,
      backup_timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      backup_type VARCHAR(20) NOT NULL CHECK (backup_type IN ('auto', 'manual')),
      schedule_data JSONB NOT NULL DEFAULT '[]',
      custom_columns_data JSONB NOT NULL DEFAULT '[]',
      event_data JSONB NOT NULL DEFAULT '{}',
      schedule_items_count INTEGER DEFAULT 0,
      custom_columns_count INTEGER DEFAULT 0,
      created_by VARCHAR(255) NOT NULL,
      created_by_name VARCHAR(255),
      created_by_role VARCHAR(50) DEFAULT 'VIEWER'
    )
  `);
  await queryable.query(
    `CREATE INDEX IF NOT EXISTS idx_run_of_show_backups_event_id ON public.run_of_show_backups(event_id)`
  );
  await queryable.query(
    `CREATE INDEX IF NOT EXISTS idx_run_of_show_backups_backup_timestamp ON public.run_of_show_backups(backup_timestamp)`
  );
  try {
    await queryable.query('DROP INDEX IF EXISTS idx_run_of_show_backups_unique_event_date');
    await queryable.query('DROP INDEX IF EXISTS idx_run_of_show_backups_event_date_unique');
  } catch (_) {
    /* ignore */
  }
}

// Test backup table access
app.get('/api/backups/test', async (req, res) => {
  try {
    await ensureRunOfShowBackupsTable();
    const result = await pool.query('SELECT 1 FROM run_of_show_backups LIMIT 1');
    res.json({ status: 'success', message: 'Backup table accessible' });
  } catch (error) {
    console.error('❌ Backup table test failed:', error);
    res.status(500).json({ error: 'Backup table not accessible' });
  }
});

// Create or update backup
app.post('/api/backups', async (req, res) => {
  const client = await pool.connect();
  try {
    const {
      event_id,
      event_name,
      event_date,
      event_location,
      backup_name,
      backup_type,
      schedule_data,
      custom_columns_data,
      event_data,
      schedule_items_count,
      custom_columns_count,
      created_by,
      created_by_name,
      created_by_role,
      min_interval_minutes
    } = req.body;

    if (!event_id) {
      res.status(400).json({ error: 'event_id is required' });
      return;
    }

    const type = backup_type === 'manual' ? 'manual' : 'auto';
    console.log(`🔄 Creating ${type} backup for event: ${event_id}`);

    await ensureRunOfShowBackupsTable(client);

    // Allow multiple backups per event/day (legacy unique indexes blocked this)
    try {
      await client.query('DROP INDEX IF EXISTS idx_run_of_show_backups_unique_event_date');
      await client.query('DROP INDEX IF EXISTS idx_run_of_show_backups_event_date_unique');
    } catch (dropErr) {
      console.warn('⚠️ Could not drop legacy backup unique indexes:', dropErr.message);
    }

    await client.query('BEGIN');

    // Serialize auto backups per event so multiple open ROS tabs/users only keep one saver per window
    if (type === 'auto') {
      const lockKey = `ros-auto-backup:${event_id}`;
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey]);

      const intervalMins = Math.max(
        1,
        Math.min(120, Number(min_interval_minutes) || 5)
      );
      const recent = await client.query(
        `SELECT id, backup_name, backup_timestamp, created_at, created_by_name
         FROM run_of_show_backups
         WHERE event_id = $1 AND backup_type = 'auto'
         ORDER BY COALESCE(backup_timestamp, created_at) DESC
         LIMIT 1`,
        [event_id]
      );
      if (recent.rows.length > 0) {
        const last = recent.rows[0];
        const lastAt = new Date(last.backup_timestamp || last.created_at).getTime();
        const ageMs = Date.now() - lastAt;
        if (Number.isFinite(lastAt) && ageMs < intervalMins * 60 * 1000) {
          await client.query('COMMIT');
          console.log(
            `⏭️ Auto backup skipped for ${event_id} — last was ${Math.round(ageMs / 1000)}s ago by ${last.created_by_name || 'unknown'} (min ${intervalMins}m)`
          );
          return res.json({
            skipped: true,
            reason: 'too_soon',
            min_interval_minutes: intervalMins,
            last_backup_at: last.backup_timestamp || last.created_at,
            last_backup_by: last.created_by_name || null,
            last_backup: last,
          });
        }
      }
    }

    const insertResult = await client.query(`
      INSERT INTO run_of_show_backups (
        event_id, event_name, event_date, event_location,
        backup_name, backup_type, schedule_data, custom_columns_data,
        event_data, schedule_items_count, custom_columns_count,
        created_by, created_by_name, created_by_role,
        backup_timestamp
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())
      RETURNING *
    `, [
      event_id, event_name, event_date, event_location,
      backup_name, type, JSON.stringify(schedule_data),
      JSON.stringify(custom_columns_data), JSON.stringify(event_data),
      schedule_items_count, custom_columns_count,
      created_by, created_by_name, created_by_role
    ]);

    const result = insertResult.rows[0];
    console.log(`✅ Backup created successfully: ${result.backup_name}`);

    // Keep a rolling window of auto backups so interval snapshots don't fill the DB
    if (type === 'auto') {
      const AUTO_KEEP = 24;
      try {
        const prune = await client.query(
          `DELETE FROM run_of_show_backups
           WHERE id IN (
             SELECT id FROM run_of_show_backups
             WHERE event_id = $1 AND backup_type = 'auto'
             ORDER BY COALESCE(backup_timestamp, created_at) DESC
             OFFSET $2
           )
           RETURNING id`,
          [event_id, AUTO_KEEP]
        );
        if (prune.rowCount > 0) {
          console.log(`🧹 Pruned ${prune.rowCount} old auto backup(s) for event ${event_id} (keep ${AUTO_KEEP})`);
        }
      } catch (pruneErr) {
        console.warn('⚠️ Auto backup prune failed:', pruneErr.message);
      }
    }

    await client.query('COMMIT');
    res.json(result);
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
    console.error('❌ Error creating backup:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Get backups for specific event
app.get('/api/backups/event/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    console.log(`🔄 Fetching backups for event: ${eventId}`);
    await ensureRunOfShowBackupsTable();

    const result = await pool.query(`
      SELECT * FROM run_of_show_backups 
      WHERE event_id = $1 
      ORDER BY backup_timestamp DESC
    `, [eventId]);

    console.log(`✅ Found ${result.rows.length} backups for event: ${eventId}`);
    res.json(result.rows);
  } catch (error) {
    console.error('❌ Error fetching backups:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get backups with filters
app.get('/api/backups', async (req, res) => {
  try {
    const { eventId, eventName, eventDate, backupType, sortBy, limit } = req.query;
    console.log('🔄 Fetching backups with filters:', req.query);

    let query = 'SELECT * FROM run_of_show_backups WHERE 1=1';
    const params = [];
    let paramCount = 0;

    if (eventId) {
      query += ` AND event_id = $${++paramCount}`;
      params.push(eventId);
    }
    if (eventName) {
      query += ` AND event_name ILIKE $${++paramCount}`;
      params.push(`%${eventName}%`);
    }
    if (eventDate) {
      query += ` AND event_date = $${++paramCount}`;
      params.push(eventDate);
    }
    if (backupType) {
      query += ` AND backup_type = $${++paramCount}`;
      params.push(backupType);
    }

    // Apply sorting
    switch (sortBy) {
      case 'oldest':
        query += ' ORDER BY backup_timestamp ASC';
        break;
      case 'event':
        query += ' ORDER BY event_name ASC';
        break;
      case 'type':
        query += ' ORDER BY backup_type ASC';
        break;
      case 'newest':
      default:
        query += ' ORDER BY backup_timestamp DESC';
        break;
    }

    if (limit) {
      query += ` LIMIT $${++paramCount}`;
      params.push(parseInt(limit));
    }

    const result = await pool.query(query, params);
    console.log(`✅ Found ${result.rows.length} backups with filters`);
    res.json(result.rows);
  } catch (error) {
    console.error('❌ Error fetching backups with filters:', error);
    res.status(500).json({ error: error.message });
  }
});

// Restore from backup
app.get('/api/backups/:backupId/restore', async (req, res) => {
  try {
    const { backupId } = req.params;
    console.log(`🔄 Restoring from backup: ${backupId}`);

    const result = await pool.query(
      'SELECT * FROM run_of_show_backups WHERE id = $1',
      [backupId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Backup not found' });
    }

    const backup = result.rows[0];
    console.log(`✅ Restored from backup: ${backup.backup_name}`);
    
    res.json({
      schedule_data: backup.schedule_data,
      custom_columns_data: backup.custom_columns_data,
      event_data: backup.event_data,
      backup_name: backup.backup_name,
      backup_timestamp: backup.backup_timestamp
    });
  } catch (error) {
    console.error('❌ Error restoring from backup:', error);
    res.status(500).json({ error: error.message });
  }
});

// Delete backup
app.delete('/api/backups/:backupId', async (req, res) => {
  try {
    const { backupId } = req.params;
    console.log(`🔄 Deleting backup: ${backupId}`);

    const result = await pool.query(
      'DELETE FROM run_of_show_backups WHERE id = $1 RETURNING backup_name',
      [backupId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Backup not found' });
    }

    console.log(`✅ Backup deleted successfully: ${result.rows[0].backup_name}`);
    res.json({ success: true, message: 'Backup deleted successfully' });
  } catch (error) {
    console.error('❌ Error deleting backup:', error);
    res.status(500).json({ error: error.message });
  }
});

// Auth is now handled via direct database connection

// ========================================
// Scripts Follow API Endpoints
// ========================================

app.get('/api/script-cue-bindings/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const [bindRes, rosRes] = await Promise.all([
      pool.query(
        `SELECT event_id, item_id, script_id, jump_line, updated_at
         FROM public.script_cue_bindings WHERE event_id = $1`,
        [String(eventId)]
      ),
      pool.query(
        'SELECT schedule_items FROM public.run_of_show_data WHERE event_id = $1',
        [String(eventId)]
      ),
    ]);
    res.json({
      bindings: bindRes.rows,
      cues: scheduleCueList(rosRes.rows[0]?.schedule_items),
    });
  } catch (error) {
    console.error('Error fetching script cue bindings:', error);
    res.status(500).json({ error: 'Failed to fetch script cue bindings' });
  }
});

app.put('/api/script-cue-bindings/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const itemId = parseInt(req.body?.item_id, 10);
    const scriptId = req.body?.script_id;
    const jumpRaw = req.body?.jump_line;
    const jumpLine =
      jumpRaw == null || jumpRaw === '' ? null : parseInt(jumpRaw, 10);
    if (!eventId || !Number.isFinite(itemId) || !scriptId) {
      return res.status(400).json({ error: 'event_id, item_id, and script_id are required' });
    }
    const result = await pool.query(
      `INSERT INTO public.script_cue_bindings (event_id, item_id, script_id, jump_line, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (event_id, item_id)
       DO UPDATE SET script_id = EXCLUDED.script_id, jump_line = EXCLUDED.jump_line, updated_at = NOW()
       RETURNING *`,
      [String(eventId), itemId, scriptId, Number.isFinite(jumpLine) ? jumpLine : null]
    );
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error saving script cue binding:', error);
    res.status(500).json({ error: 'Failed to save script cue binding' });
  }
});

app.delete('/api/script-cue-bindings/:eventId/:itemId', async (req, res) => {
  try {
    const itemId = parseInt(req.params.itemId, 10);
    await pool.query(
      'DELETE FROM public.script_cue_bindings WHERE event_id = $1 AND item_id = $2',
      [String(req.params.eventId), itemId]
    );
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting script cue binding:', error);
    res.status(500).json({ error: 'Failed to delete script cue binding' });
  }
});

// Get all scripts (list)
app.get('/api/scripts', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, script_name, created_at, updated_at, created_by FROM scripts ORDER BY updated_at DESC'
    );
    
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching scripts:', error);
    res.status(500).json({ error: 'Failed to fetch scripts' });
  }
});

// Get specific script with comments
app.get('/api/scripts/:scriptId', async (req, res) => {
  try {
    const { scriptId } = req.params;
    const result = await pool.query(
      'SELECT * FROM scripts WHERE id = $1',
      [scriptId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Script not found' });
    }
    
    const script = result.rows[0];
    
    // Get comments for this script
    const commentsResult = await pool.query(
      'SELECT * FROM script_comments WHERE script_id = $1 ORDER BY line_number ASC',
      [script.id]
    );
    
    res.json({
      script: script,
      comments: commentsResult.rows
    });
  } catch (error) {
    console.error('Error fetching script:', error);
    res.status(500).json({ error: 'Failed to fetch script' });
  }
});

function normalizeVoiceIgnoreLinesBody(raw) {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0)
    ),
  ].sort((a, b) => a - b);
}

// Create new script
app.post('/api/scripts', async (req, res) => {
  try {
    const { script_name, script_text, created_by, voice_ignore_lines } = req.body;
    const ignoreLines = normalizeVoiceIgnoreLinesBody(voice_ignore_lines);
    
    const result = await pool.query(
      `INSERT INTO scripts (script_name, script_text, created_by, voice_ignore_lines)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [script_name, script_text, created_by, ignoreLines]
    );
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error creating script:', error);
    res.status(500).json({ error: 'Failed to create script' });
  }
});

// Update script
app.put('/api/scripts/:scriptId', async (req, res) => {
  try {
    const { scriptId } = req.params;
    const { script_name, script_text, voice_ignore_lines } = req.body;
    const hasIgnore = Object.prototype.hasOwnProperty.call(req.body, 'voice_ignore_lines');
    const ignoreLines = normalizeVoiceIgnoreLinesBody(voice_ignore_lines);

    const result = hasIgnore
      ? await pool.query(
          `UPDATE scripts
           SET script_name = $1, script_text = $2, voice_ignore_lines = $3, updated_at = NOW()
           WHERE id = $4 RETURNING *`,
          [script_name, script_text, ignoreLines, scriptId]
        )
      : await pool.query(
          `UPDATE scripts
           SET script_name = $1, script_text = $2, updated_at = NOW()
           WHERE id = $3 RETURNING *`,
          [script_name, script_text, scriptId]
        );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Script not found' });
    }
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating script:', error);
    res.status(500).json({ error: 'Failed to update script' });
  }
});

// Delete script
app.delete('/api/scripts/:scriptId', async (req, res) => {
  try {
    const { scriptId } = req.params;
    
    await pool.query('DELETE FROM scripts WHERE id = $1', [scriptId]);
    
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting script:', error);
    res.status(500).json({ error: 'Failed to delete script' });
  }
});

// Delete all comments for a script
app.delete('/api/script-comments/script/:scriptId', async (req, res) => {
  try {
    const { scriptId } = req.params;
    
    await pool.query('DELETE FROM script_comments WHERE script_id = $1', [scriptId]);
    
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting script comments:', error);
    res.status(500).json({ error: 'Failed to delete comments' });
  }
});

// Add comment
app.post('/api/script-comments', async (req, res) => {
  try {
    const { script_id, line_number, comment_text, comment_type, author } = req.body;
    
    const result = await pool.query(
      'INSERT INTO script_comments (script_id, line_number, comment_text, comment_type, author) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [script_id, line_number, comment_text, comment_type || 'GENERAL', author]
    );
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error adding comment:', error);
    res.status(500).json({ error: 'Failed to add comment' });
  }
});

// Update comment
app.put('/api/script-comments/:commentId', async (req, res) => {
  try {
    const { commentId} = req.params;
    const { comment_text } = req.body;
    
    const result = await pool.query(
      'UPDATE script_comments SET comment_text = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [comment_text, commentId]
    );
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating comment:', error);
    res.status(500).json({ error: 'Failed to update comment' });
  }
});

// Delete comment
app.delete('/api/script-comments/:commentId', async (req, res) => {
  try {
    const { commentId } = req.params;
    
    await pool.query('DELETE FROM script_comments WHERE id = $1', [commentId]);
    
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting comment:', error);
    res.status(500).json({ error: 'Failed to delete comment' });
  }
});

// ========================================
// Cue Cards API (web slides + comments)
// ========================================

app.get('/api/cue-cards/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    if (!eventId) return res.status(400).json({ error: 'eventId required' });

    let deckResult = await pool.query(
      'SELECT * FROM cue_card_decks WHERE event_id = $1',
      [eventId]
    );
    if (deckResult.rows.length === 0) {
      deckResult = await pool.query(
        `INSERT INTO cue_card_decks (event_id, title, slides, cue_ranges)
         VALUES ($1, 'Cue Cards', '[]'::jsonb, '[]'::jsonb)
         ON CONFLICT (event_id) DO UPDATE SET event_id = EXCLUDED.event_id
         RETURNING *`,
        [eventId]
      );
    }

    const commentsResult = await pool.query(
      'SELECT * FROM cue_card_comments WHERE event_id = $1 ORDER BY created_at ASC',
      [eventId]
    );

    res.json({
      deck: deckResult.rows[0],
      comments: commentsResult.rows,
    });
  } catch (error) {
    console.error('Error fetching cue cards:', error);
    res.status(500).json({ error: 'Failed to fetch cue cards' });
  }
});

app.put('/api/cue-cards/:eventId', async (req, res) => {
  try {
    const { eventId } = req.params;
    const { title, slides, cueRanges, cue_ranges, updatedBy, updated_by } = req.body || {};
    if (!eventId) return res.status(400).json({ error: 'eventId required' });

    const slidesJson = JSON.stringify(Array.isArray(slides) ? slides : []);
    const rangesJson = JSON.stringify(
      Array.isArray(cueRanges) ? cueRanges : Array.isArray(cue_ranges) ? cue_ranges : []
    );
    const who = updatedBy || updated_by || null;
    const titleVal = typeof title === 'string' && title.trim() ? title.trim() : 'Cue Cards';

    const result = await pool.query(
      `INSERT INTO cue_card_decks (event_id, title, slides, cue_ranges, updated_at, updated_by)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, NOW(), $5)
       ON CONFLICT (event_id) DO UPDATE SET
         title = EXCLUDED.title,
         slides = EXCLUDED.slides,
         cue_ranges = EXCLUDED.cue_ranges,
         updated_at = NOW(),
         updated_by = EXCLUDED.updated_by
       RETURNING *`,
      [eventId, titleVal, slidesJson, rangesJson, who]
    );

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error saving cue cards:', error);
    res.status(500).json({ error: 'Failed to save cue cards' });
  }
});

app.post('/api/cue-cards/:eventId/comments', async (req, res) => {
  try {
    const { eventId } = req.params;
    const { slideId, slide_id, text, comment_text, type, comment_type, author } = req.body || {};
    const slide = slideId || slide_id;
    const body = text ?? comment_text ?? '';
    const commentType = type || comment_type || 'GENERAL';
    if (!eventId || !slide) {
      return res.status(400).json({ error: 'eventId and slideId required' });
    }

    const result = await pool.query(
      `INSERT INTO cue_card_comments (event_id, slide_id, comment_text, comment_type, author)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [eventId, String(slide), String(body), String(commentType), String(author || 'Unknown')]
    );
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error creating cue card comment:', error);
    res.status(500).json({ error: 'Failed to create comment' });
  }
});

app.put('/api/cue-cards/:eventId/comments/:commentId', async (req, res) => {
  try {
    const { eventId, commentId } = req.params;
    const { text, comment_text, type, comment_type } = req.body || {};
    const body = text ?? comment_text;
    const commentType = type || comment_type;

    const result = await pool.query(
      `UPDATE cue_card_comments
       SET comment_text = COALESCE($1, comment_text),
           comment_type = COALESCE($2, comment_type),
           updated_at = NOW()
       WHERE id = $3 AND event_id = $4
       RETURNING *`,
      [body != null ? String(body) : null, commentType != null ? String(commentType) : null, commentId, eventId]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Comment not found' });
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating cue card comment:', error);
    res.status(500).json({ error: 'Failed to update comment' });
  }
});

app.delete('/api/cue-cards/:eventId/comments/:commentId', async (req, res) => {
  try {
    const { eventId, commentId } = req.params;
    await pool.query('DELETE FROM cue_card_comments WHERE id = $1 AND event_id = $2', [
      commentId,
      eventId,
    ]);
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting cue card comment:', error);
    res.status(500).json({ error: 'Failed to delete comment' });
  }
});

// Error handler for multer / parse-agenda and unhandled API errors
app.get('/api/monitor/snapshot', async (req, res) => {
  try {
    const timestamp = new Date().toISOString();
    const eventIds = Array.from(presenceByEvent.keys());
    let events = [];
    let totalViewers = 0;

    if (eventIds.length > 0) {
      const r = await pool.query(
        'SELECT id, name FROM calendar_events WHERE id::text = ANY($1)',
        [eventIds.map(String)]
      );
      const idToName = new Map(r.rows.map((row) => [String(row.id), row.name || 'Unknown']));
      events = eventIds
        .map((origId) => {
          const eid = String(origId);
          const m = presenceByEvent.get(origId);
          const viewerCount = m ? m.size : 0;
          totalViewers += viewerCount;
          return {
            eventId: eid,
            eventName: idToName.get(eid) || `Event ${eid}`,
            viewerCount,
          };
        })
        .filter((e) => e.viewerCount > 0)
        .sort((a, b) => b.viewerCount - a.viewerCount);
    }

    const timersR = await pool.query(
      `SELECT at.event_id, at.item_id, at.cue_is, at.started_at, ce.name AS event_name
       FROM active_timers at
       LEFT JOIN calendar_events ce ON ce.id::text = at.event_id::text
       WHERE at.timer_state = 'running' OR (at.is_active = true AND at.is_running = true)
       ORDER BY at.updated_at DESC
       LIMIT 20`
    );
    const runningTimers = (timersR.rows || []).map((row) => ({
      eventId: String(row.event_id),
      eventName: row.event_name || `Event ${row.event_id}`,
      cueIs: row.cue_is || `CUE ${row.item_id}`,
      startedAt: row.started_at,
    }));

    res.json({
      timestamp,
      ops: {
        activeEventCount: events.length,
        totalViewers,
        socketConnections: io.engine?.clientsCount ?? null,
        events,
        runningTimers,
      },
    });
  } catch (err) {
    console.error('[monitor snapshot] error:', err);
    res.status(500).json({ error: err.message, timestamp: new Date().toISOString() });
  }
});

setupSentryExpressErrorHandler(app);
app.use(createOpsErrorHandler(pool));

// Start server on all network interfaces (allows local network access)
server.listen(PORT, '0.0.0.0', async () => {
  console.log(`🚀 API Server running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`🌐 Network access: http://<your-ip>:${PORT}/health`);
  console.log(`🔗 Database: ${process.env.NEON_DATABASE_URL ? 'Connected to Neon' : 'Not configured'}`);
  console.log(`📡 SSE endpoint: http://localhost:${PORT}/api/events/:eventId/stream`);
  console.log(`🔌 Socket.IO endpoint: ws://localhost:${PORT}`);
  console.log(`🔐 Auth: Using direct database connection`);
  if (isAdminEmailNotifyConfigured()) {
    console.log(`📧 Admin emails: Resend configured (from ${(process.env.ADMIN_NOTIFY_FROM || '').trim()})`);
    console.log('🔐 Login security emails: enabled at 5 failed attempts (warning) and 8 (lockout)');
  } else {
    console.warn('📧 Admin emails: disabled — set RESEND_API_KEY and ADMIN_NOTIFY_FROM on Railway');
    console.warn('🔐 Login security emails: disabled until Resend is configured');
  }
  const { isOpsAlertsDisabled } = require('./lib/ops-alerts');
  if (!isOpsAlertsDisabled() && isAdminEmailNotifyConfigured()) {
    console.log('🚨 Ops alerts: API errors and security events will email admins');
    startPlatformMaintenanceAlerts(pool);
  }
  startDisplaySyncAutoPause(pool, { broadcastUpdate });
  console.log(`💡 Tip: Use 'ipconfig' (Windows) or 'ifconfig' (Mac/Linux) to find your IP address`);
  if (process.env.NEON_DATABASE_URL) {
    try {
      await ensureCalendarSoftDeleteSchema(pool);
      console.log('✅ calendar_events.deleted_at column ready');
    } catch (err) {
      console.warn('⚠️ calendar_events soft-delete migration skipped:', err.message || err);
    }
    try {
      await runUserEventNotesSyncTable(pool);
      console.log('✅ user_event_notes table synced');
    } catch (err) {
      console.warn('⚠️ user_event_notes sync skipped:', err.message || err);
    }
    try {
      await runComplaintLineSyncTable(pool);
      console.log('✅ complaint_line_notes table synced');
    } catch (err) {
      console.warn('⚠️ complaint_line_notes sync skipped:', err.message || err);
    }
    try {
      await ensureWebQaSchema(pool);
      console.log('✅ event_web_qa tables synced');
    } catch (err) {
      console.warn('⚠️ event_web_qa sync skipped:', err.message || err);
    }
    try {
      await ensureWebPollsSchema(pool);
      startWebPollDrainWorker(pool);
      console.log('✅ event_web_polls tables synced + drain worker');
    } catch (err) {
      console.warn('⚠️ event_web_polls sync skipped:', err.message || err);
    }
    try {
      await runCueCardsSyncTables(pool);
      console.log('✅ cue_card_decks / cue_card_comments tables synced');
    } catch (err) {
      console.warn('⚠️ cue cards sync skipped:', err.message || err);
    }
    try {
      await runOperatorCountdownsSyncTable(pool);
      console.log('✅ operator_countdowns table synced');
    } catch (err) {
      console.warn('⚠️ operator_countdowns sync skipped:', err.message || err);
    }
    try {
      await runScriptCueBindingsSyncTable(pool);
      console.log('✅ script_cue_bindings table synced');
    } catch (err) {
      console.warn('⚠️ script_cue_bindings sync skipped:', err.message || err);
    }
    try {
      await ensurePowerpointSchema(pool);
      await ensurePowerpointPlaybackSchema(pool);
      startPowerpointStillsCleanup(pool, {
        getS3,
        getBucketConfig,
        isBucketConfigured,
        broadcastUpdate,
      });
      startPowerpointPlaybackCleanup(pool);
      console.log('✅ powerpoint stills / bindings / playback tables synced');
    } catch (err) {
      console.warn('⚠️ powerpoint stills sync skipped:', err.message || err);
    }
    try {
      await ensureVmixDatasourceSchema(pool);
      console.log('✅ vmix_datasource_sessions table synced');
    } catch (err) {
      console.warn('⚠️ vmix_datasource_sessions sync skipped:', err.message || err);
    }
    try {
      await runCueActualStartsSyncTable(pool);
      console.log('✅ cue_actual_starts table synced');
    } catch (err) {
      console.warn('⚠️ cue_actual_starts sync skipped:', err.message || err);
    }
    try {
      await runCateringNotesSyncTable(pool);
      console.log('✅ catering_notes table synced');
    } catch (err) {
      console.warn('⚠️ catering_notes sync skipped:', err.message || err);
    }
    try {
      await ensureEventVogScriptsSchema(pool);
      console.log('✅ event_vog_scripts table synced');
    } catch (err) {
      console.warn('⚠️ event_vog_scripts sync skipped:', err.message || err);
    }
    try {
      await runCateringRoleColumnSync(pool);
      console.log('✅ api_user_access.is_catering column ready');
    } catch (err) {
      console.warn('⚠️ is_catering column sync skipped:', err.message || err);
    }
    try {
      await runBtsCrewRoleColumnSync(pool);
      console.log('✅ api_user_access.is_bts_crew column ready');
    } catch (err) {
      console.warn('⚠️ is_bts_crew column sync skipped:', err.message || err);
    }
    try {
      await runCommsRoleColumnSync(pool);
      console.log('✅ api_user_access.is_comms column ready');
    } catch (err) {
      console.warn('⚠️ is_comms column sync skipped:', err.message || err);
    }
    try {
      await runCreativeRoleColumnSync(pool);
      console.log('✅ api_user_access.is_creative column ready');
    } catch (err) {
      console.warn('⚠️ is_creative column sync skipped:', err.message || err);
    }
    try {
      await runProducerRoleColumnSync(pool);
      console.log('✅ api_user_access.is_producer column ready');
    } catch (err) {
      console.warn('⚠️ is_producer column sync skipped:', err.message || err);
    }
    try {
      await ensureSpeakersSchema(pool);
      console.log('✅ speakers table synced');
    } catch (err) {
      console.warn('⚠️ speakers table sync skipped:', err.message || err);
    }
    try {
      await ensureEventAccessRequestsSchema(pool);
      console.log('✅ api_event_access_requests table synced');
    } catch (err) {
      console.warn('⚠️ api_event_access_requests sync skipped:', err.message || err);
    }
    try {
      await runContentReviewAssigneesSyncTable(pool);
      console.log('✅ event_content_review_assignees table synced');
      if (isAdminEmailNotifyConfigured()) {
        startContentReviewDigestWorker(pool);
        const { debounceMinutes } = require('./lib/content-review-notify-digest');
        console.log(
          `📧 Content review digests: assignees only, ${debounceMinutes()}-minute quiet period (event-driven timers, no idle polling)`
        );
      }
    } catch (err) {
      console.warn('⚠️ event_content_review_assignees sync skipped:', err.message || err);
    }
    try {
      await runPreflightChecklistSyncTable(pool);
      console.log('✅ preflight_checklist_items table synced');
    } catch (err) {
      console.warn('⚠️ preflight_checklist_items sync skipped:', err.message || err);
    }
    try {
      await runPreflightTemplateSyncTable(pool);
      await ensurePreflightTemplateSeeded(pool);
      console.log('✅ preflight_checklist_template table synced');
    } catch (err) {
      console.warn('⚠️ preflight_checklist_template sync skipped:', err.message || err);
    }
    try {
      const backfilled = await backfillBlankRunOfShowEventDates(pool);
      if (backfilled > 0) {
        console.log(`✅ Backfilled event_date on ${backfilled} run_of_show_data row(s) from calendar_events`);
      }
    } catch (err) {
      console.warn('⚠️ run_of_show_data event_date backfill skipped:', err.message || err);
    }
    try {
      await pool.query(
        'ALTER TABLE run_of_show_data ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1'
      );
      console.log('✅ run_of_show_data.version column ready');
    } catch (err) {
      console.warn('⚠️ run_of_show_data.version migration skipped:', err.message || err);
    }
    try {
      await pool.query(
        'ALTER TABLE timer_messages ADD COLUMN IF NOT EXISTS flashing BOOLEAN NOT NULL DEFAULT false'
      );
      console.log('✅ timer_messages.flashing column ready');
    } catch (err) {
      console.warn('⚠️ timer_messages.flashing migration skipped:', err.message || err);
    }
    try {
      await pool.query(
        'ALTER TABLE sub_cue_timers ADD COLUMN IF NOT EXISTS segment_name TEXT'
      );
      console.log('✅ sub_cue_timers.segment_name column ready');
    } catch (err) {
      console.warn('⚠️ sub_cue_timers.segment_name migration skipped:', err.message || err);
    }
    try {
      await ensureEventCueFilesSchema(pool);
      console.log('✅ event_cue_files table ready');
      startEventCueFileCleanup(pool);
    } catch (err) {
      console.warn('⚠️ event_cue_files sync skipped:', err.message || err);
    }
    try {
      await ensureEventBoardSchema(pool);
      console.log('✅ event_board tables ready');
    } catch (err) {
      console.warn('⚠️ event_board sync skipped:', err.message || err);
    }
    try {
      await ensureExtendedEventDataSchema(pool);
      console.log('✅ extended_event_data table ready');
    } catch (err) {
      console.warn('⚠️ extended_event_data sync skipped:', err.message || err);
    }
    try {
      await pool.query(
        `ALTER TABLE public.scripts
         ADD COLUMN IF NOT EXISTS voice_ignore_lines INTEGER[] NOT NULL DEFAULT '{}'::integer[]`
      );
      console.log('✅ scripts.voice_ignore_lines column ready');
    } catch (err) {
      console.warn('⚠️ scripts.voice_ignore_lines migration skipped:', err.message || err);
    }
  }
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🛑 Shutting down API server...');
  await pool.end();
  process.exit(0);
});

module.exports = app;

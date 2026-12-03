/**
 * Operational alerts: API errors and security events emailed to admins (Resend).
 *
 * Env (optional):
 *   OPS_ALERTS_DISABLED=true
 *   OPS_ALERT_API_ERROR_MIN_STATUS=500
 *   OPS_ALERT_API_ERROR_COOLDOWN_MIN=15
 *   OPS_ALERT_SECURITY_COOLDOWN_MIN=15
 *   OPS_ALERT_UNAUTHORIZED_API_MAX=10   — per IP per window before security email
 *   OPS_ALERT_UNAUTHORIZED_API_WINDOW_MIN=15
 *   OPS_ALERT_UNAUTHORIZED_SPA_MAX=500  — higher bar for Netlify/CF Pages/OBS/localhost (stale session)
 *   OPS_ALERT_UNAUTHORIZED_SPA_QUARANTINE=25 — after this many SPA 401s per IP+path, return 429 and stop counting
 *   OPS_ALERT_UNAUTHORIZED_GR_MAX=40 — Green Room tray (PowerShell) bad-token heartbeats
 *   OPS_ALERT_UNAUTHORIZED_GR_QUARANTINE=40
 *   OPS_ALERT_TRUSTED_REFERER_HOSTS=    — optional comma-separated extra SPA hosts (custom domains)
 */

const { ipKeyGenerator } = require('express-rate-limit');
const { notifyAdminsOpsAlert } = require('./admin-notify-email');

let alertPool = null;

function setOpsAlertPool(pool) {
  alertPool = pool;
}

function isOpsAlertsDisabled() {
  if (process.env.OPS_ALERTS_DISABLED === 'true') return true;
  if (process.env.NODE_ENV !== 'production' && process.env.OPS_ALERTS_DISABLED !== 'false') {
    return true;
  }
  return false;
}

function readPositiveInt(name, fallback) {
  const value = parseInt(process.env[name] || '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clientIp(req) {
  return ipKeyGenerator(req?.ip || req?.socket?.remoteAddress || '');
}

function requestPath(req) {
  return (req?.originalUrl || req?.url || '').split('?')[0] || '';
}

function requestMethod(req) {
  return (req?.method || 'GET').toUpperCase();
}

function pruneMap(map) {
  const now = Date.now();
  for (const [key, expiresAt] of map) {
    if (expiresAt <= now) map.delete(key);
  }
}

const dedupeCache = new Map();

function shouldSendDedupedAlert(dedupeKey, cooldownMinutes) {
  pruneMap(dedupeCache);
  const ttlMs = cooldownMinutes * 60 * 1000;
  const existing = dedupeCache.get(dedupeKey);
  if (existing && existing > Date.now()) return false;
  dedupeCache.set(dedupeKey, Date.now() + ttlMs);
  return true;
}

function logOpsEvent(level, message, meta = {}) {
  const suffix = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
  const line = `[ops-alerts] ${message}${suffix}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

async function queueOpsAlert(pool, payload) {
  const dbPool = pool || alertPool;
  if (!dbPool) return;
  if (isOpsAlertsDisabled()) return;

  const cooldownMinutes = payload.cooldownMinutes ?? readPositiveInt('OPS_ALERT_SECURITY_COOLDOWN_MIN', 15);
  const dedupeKey = payload.dedupeKey;
  if (dedupeKey && !shouldSendDedupedAlert(dedupeKey, cooldownMinutes)) {
    logOpsEvent('info', 'Suppressed duplicate alert', { dedupeKey });
    return;
  }

  try {
    await notifyAdminsOpsAlert(dbPool, payload);
    logOpsEvent('info', 'Sent ops alert', { category: payload.category, severity: payload.severity });
  } catch (err) {
    logOpsEvent('error', 'Failed to send ops alert', { error: err.message });
  }
}

function queueApiErrorAlert(pool, req, details = {}) {
  const statusCode = details.statusCode || 500;
  const minStatus = readPositiveInt('OPS_ALERT_API_ERROR_MIN_STATUS', 500);
  if (statusCode < minStatus) return;

  const path = details.path || requestPath(req);
  if (path === '/health') return;

  const message = String(details.message || 'Server error').slice(0, 500);
  const method = details.method || requestMethod(req);
  const dedupeKey = `api_error:${statusCode}:${method}:${path}:${message.slice(0, 120)}`;
  const cooldownMinutes = readPositiveInt('OPS_ALERT_API_ERROR_COOLDOWN_MIN', 15);
  const identity = companionIdentityFromRequest(req, path);

  void queueOpsAlert(pool, {
    category: 'api_error',
    severity: statusCode >= 500 ? 'critical' : 'warning',
    title: `API error ${statusCode} on ${method} ${path}`,
    summary: message,
    details: {
      statusCode,
      method,
      path,
      ip: clientIp(req),
      durationMs: details.durationMs,
      errorCode: details.errorCode,
      stack: details.stack ? String(details.stack).split('\n').slice(0, 8).join('\n') : undefined,
      ...identity,
      flaggedAt: new Date().toISOString(),
    },
    dedupeKey,
    cooldownMinutes,
  });
}

const unauthorizedCounters = new Map();
/** IP+path quarantine after repeated SPA/unauthorized hits — middleware returns 429. */
const unauthorizedQuarantine = new Map();

function pruneCounterMap(map, windowMs) {
  const now = Date.now();
  for (const [key, entry] of map) {
    if (!entry || entry.resetAt <= now) map.delete(key);
  }
}

function isKnownGreenRoomClient(req) {
  const ua = String(req?.headers?.['user-agent'] || '');
  // PowerShell Invoke-RestMethod default UA, or our explicit tray UA.
  return /WindowsPowerShell/i.test(ua) || /ROS-GreenRoom-Client/i.test(ua);
}

/** Bitfocus Companion / Node integration clients (Bearer present but often stale). */
function isKnownIntegrationClient(req) {
  const ua = String(req?.headers?.['user-agent'] || '');
  if (/ROS-Companion/i.test(ua)) return true;
  if (/ROS-Offline-Kiosk/i.test(ua) || /ROS-Offline-Show/i.test(ua)) return true;
  if (/companion-module-runofshow/i.test(ua)) return true;
  // Bare Node fetch/http default UA — Companion before we set ROS-Companion/*
  if (/^node($|\/)/i.test(ua.trim())) return true;
  return false;
}

function unauthorizedNoiseKind(req) {
  if (isFirstPartySpaClient(req)) return 'spa';
  if (isKnownGreenRoomClient(req)) return 'gr';
  if (isKnownIntegrationClient(req)) return 'integ';
  // Bearer on a protected route from an unknown UA is usually a bad Integration token paste
  // (Companion, script, bridge) — not a random scanner with no credential.
  if (hasBearerOrQueryToken(req)) return 'integ';
  return 'ext';
}

function unauthorizedKey(req, pathname, kind) {
  const ip = clientIp(req);
  const bucket = kind === true ? 'spa' : kind === false ? 'ext' : kind || 'ext';
  return `${ip}:${pathname || requestPath(req)}:${bucket}`;
}

/**
 * True when this IP+path was quarantined for repeated unauthorized hits.
 * Middleware returns 429 only when auth is still missing after token lookup.
 */
function isUnauthorizedQuarantined(req, pathname) {
  const key = unauthorizedKey(req, pathname, unauthorizedNoiseKind(req));
  const entry = unauthorizedQuarantine.get(key);
  if (!entry) return false;
  if (entry.until <= Date.now()) {
    unauthorizedQuarantine.delete(key);
    return false;
  }
  return true;
}

function setUnauthorizedQuarantine(key, untilMs) {
  unauthorizedQuarantine.set(key, { until: untilMs });
}

/** Drop quarantine for this IP+path once a valid token authenticates. */
function clearUnauthorizedQuarantine(req, pathname) {
  for (const kind of ['spa', 'gr', 'integ', 'ext']) {
    const key = unauthorizedKey(req, pathname, kind);
    unauthorizedQuarantine.delete(key);
    unauthorizedCounters.delete(key);
  }
}

function quarantineRetryAfterSec(req, pathname) {
  const key = unauthorizedKey(req, pathname, unauthorizedNoiseKind(req));
  const entry = unauthorizedQuarantine.get(key);
  if (!entry) return 60;
  return Math.max(1, Math.ceil((entry.until - Date.now()) / 1000));
}

function requestRefererHost(req) {
  const raw = String(req?.headers?.referer || req?.headers?.referrer || '');
  if (!raw) return '';
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function hasBearerOrQueryToken(req) {
  const authHeader = req?.headers?.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ') && authHeader.length > 7) {
    return true;
  }
  if (typeof req?.query?.token === 'string' && req.query.token.trim()) {
    return true;
  }
  return false;
}

/**
 * Our Netlify / Cloudflare Pages / localhost SPA (including OBS Browser Sources)
 * hitting protected routes with a missing OR expired session. Not an external
 * scanner — referer + normal browser/OBS UA. Spoofable, so we still count, but
 * email only at a much higher threshold.
 */
function isFirstPartySpaClient(req) {
  const ua = String(req?.headers?.['user-agent'] || '');
  if (!/mozilla\/\d/i.test(ua)) return false;
  const host = requestRefererHost(req);
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1') return true;
  // Dual hosting: Netlify + Cloudflare Pages (incl. preview *.pages.dev)
  if (host.endsWith('.netlify.app') || host.endsWith('.pages.dev')) return true;
  const extra = String(process.env.OPS_ALERT_TRUSTED_REFERER_HOSTS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return extra.includes(host);
}

function headerValue(req, name) {
  const raw = req?.headers?.[String(name || '').toLowerCase()];
  if (Array.isArray(raw)) return String(raw[0] || '').trim();
  return String(raw || '').trim();
}

/** Event UUID from Companion header or from common /api/.../:eventId paths. */
function eventIdFromRequest(req, pathname) {
  const fromHeader = headerValue(req, 'x-ros-event-id');
  if (fromHeader) return fromHeader.slice(0, 64);
  const path = pathname || requestPath(req);
  const m = String(path).match(
    /\/(?:active-timers|run-of-show-data|operator-countdown|timer-messages|powerpoint|dsm-clock|indented-cues|calendar-events)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i
  );
  if (m) return m[1];
  const any = String(path).match(
    /\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i
  );
  return any ? any[1] : undefined;
}

/**
 * Companion / display identity headers (hostname, station nickname, module, event).
 * Lets Resend alerts name the PC even when Railway only sees CDN/VPN egress.
 */
function companionIdentityFromRequest(req, pathname) {
  const out = {};
  const moduleName = headerValue(req, 'x-ros-companion-module');
  const host = headerValue(req, 'x-ros-companion-host');
  const station = headerValue(req, 'x-ros-display-label');
  const page = headerValue(req, 'x-ros-client-page');
  const eventId = eventIdFromRequest(req, pathname);
  if (moduleName) out.companionModule = moduleName.slice(0, 40);
  if (host) out.companionHost = host.slice(0, 64);
  if (station) out.stationLabel = station.slice(0, 64);
  if (page) out.clientPage = page.slice(0, 40);
  if (eventId) out.eventId = eventId.slice(0, 64);
  return out;
}

function userAgentHint(req) {
  const ua = String(req?.headers?.['user-agent'] || '');
  const moduleName = headerValue(req, 'x-ros-companion-module');
  const host = headerValue(req, 'x-ros-companion-host');
  if (/ROS-GreenRoom-Client/i.test(ua)) return 'Green Room Client';
  if (/WindowsPowerShell/i.test(ua)) return 'Green Room Client (PowerShell)';
  if (/ROS-Offline-Kiosk/i.test(ua)) {
    const parts = ['Offline Kiosk', moduleName || undefined, host || undefined].filter(Boolean);
    return parts.join(' · ');
  }
  if (/ROS-Offline-Show/i.test(ua)) {
    const parts = ['Offline Show', moduleName || undefined, host || undefined].filter(Boolean);
    return parts.join(' · ');
  }
  if (/ROS-Companion/i.test(ua) || /companion-module-runofshow/i.test(ua)) {
    const parts = ['Companion', moduleName || undefined, host || undefined].filter(Boolean);
    return parts.join(' · ');
  }
  if (/^node($|\/)/i.test(ua.trim())) {
    const parts = ['node (Companion / script)', moduleName || undefined, host || undefined].filter(
      Boolean
    );
    return parts.join(' · ');
  }
  if (/OBS\//i.test(ua)) return 'OBS Browser Source';
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/Chrome\//i.test(ua)) return 'Chrome';
  return ua ? ua.slice(0, 80) : undefined;
}

function recordUnauthorizedApiAccess(pool, req, pathname) {
  if (isOpsAlertsDisabled()) return { quarantined: false };

  const windowMin = readPositiveInt('OPS_ALERT_UNAUTHORIZED_API_WINDOW_MIN', 15);
  // Expired Bearer from OBS/SPA must count as spa noise too (not only missing token).
  // Green Room tray heartbeats with a bad/revoked token are first-party too.
  const kind = unauthorizedNoiseKind(req);
  const spaNoise = kind === 'spa';
  const grClient = kind === 'gr';
  const integClient = kind === 'integ';
  const threshold = spaNoise
    ? readPositiveInt('OPS_ALERT_UNAUTHORIZED_SPA_MAX', 500)
    : grClient
      ? readPositiveInt('OPS_ALERT_UNAUTHORIZED_GR_MAX', 40)
      : integClient
        ? readPositiveInt('OPS_ALERT_UNAUTHORIZED_INTEG_MAX', 25)
        : readPositiveInt('OPS_ALERT_UNAUTHORIZED_API_MAX', 10);
  const quarantineAt = spaNoise
    ? readPositiveInt('OPS_ALERT_UNAUTHORIZED_SPA_QUARANTINE', 25)
    : grClient
      ? readPositiveInt('OPS_ALERT_UNAUTHORIZED_GR_QUARANTINE', 40)
      : integClient
        ? readPositiveInt('OPS_ALERT_UNAUTHORIZED_INTEG_QUARANTINE', 40)
        : readPositiveInt('OPS_ALERT_UNAUTHORIZED_API_MAX', 10);
  const ip = clientIp(req);
  const key = unauthorizedKey(req, pathname, kind);
  const now = Date.now();
  const windowMs = windowMin * 60 * 1000;

  pruneCounterMap(unauthorizedCounters, windowMs);
  for (const [qKey, qEntry] of unauthorizedQuarantine) {
    if (!qEntry || qEntry.until <= now) unauthorizedQuarantine.delete(qKey);
  }

  let entry = unauthorizedCounters.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
  }
  entry.count += 1;
  unauthorizedCounters.set(key, entry);

  let quarantined = false;
  if (entry.count >= quarantineAt) {
    setUnauthorizedQuarantine(key, entry.resetAt);
    quarantined = true;
  }

  if (entry.count === threshold) {
    const uaHint = userAgentHint(req);
    const identity = companionIdentityFromRequest(req, pathname);
    const where =
      identity.stationLabel || identity.companionHost || identity.companionModule || ip;
    const summary = spaNoise
      ? `${entry.count} unauthorized requests from our web app/OBS (${uaHint || 'browser'}) — missing or expired session — in the last ${windowMin} minutes. Usually a stale display tab or OBS Browser Source, not an external scan. Pause Displays for the event on the Event List (or Admin → Timers → Kill display sync) and close/refresh stale OBS/Edge tabs.`
      : grClient
        ? `${entry.count} unauthorized Green Room Client heartbeats from this IP in the last ${windowMin} minutes. Token was present but rejected (revoked, expired, wrong paste, or missing read+control). Open tray Settings → paste a fresh Integration token → Test connection.`
        : integClient
          ? `${entry.count} unauthorized Companion/integration API calls from this IP in the last ${windowMin} minutes (${uaHint || 'node'}). Bearer token was sent but rejected — paste a fresh Integration token in Companion (Admin → Integration API tokens), save, and turn sync back on.`
          : `${entry.count} unauthorized requests to protected API routes from this IP in the last ${windowMin} minutes.`;
    void queueOpsAlert(pool, {
      category: 'security_unauthorized_api',
      severity: 'warning',
      title: grClient
        ? `Green Room Client token rejected (${where})`
        : integClient
          ? `Companion / integration token rejected (${where})`
          : `Repeated unauthorized API access (${where})`,
      summary,
      details: {
        ip,
        path: pathname || requestPath(req),
        method: requestMethod(req),
        attempts: entry.count,
        windowMinutes: windowMin,
        refererHost: requestRefererHost(req) || undefined,
        clientHint: uaHint,
        hadBearerToken: hasBearerOrQueryToken(req) || undefined,
        firstPartySpaClient: spaNoise || undefined,
        greenRoomClient: grClient || undefined,
        integrationClient: integClient || undefined,
        quarantined: quarantined || undefined,
        ...identity,
        flaggedAt: new Date().toISOString(),
      },
      dedupeKey: `security_unauthorized_api:${key}`,
      cooldownMinutes: windowMin,
    });
  }

  return { quarantined, count: entry.count };
}

function recordAdminAuthFailure(pool, req) {
  const ip = clientIp(req);
  const path = requestPath(req);
  void queueOpsAlert(pool, {
    category: 'security_admin_denied',
    severity: 'warning',
    title: 'Invalid admin API credentials attempted',
    summary: 'Someone tried to access an admin API route with an invalid admin key or PIN.',
    details: {
      ip,
      path,
      method: requestMethod(req),
      flaggedAt: new Date().toISOString(),
    },
    dedupeKey: `security_admin_denied:${ip}:${path}`,
    cooldownMinutes: readPositiveInt('OPS_ALERT_SECURITY_COOLDOWN_MIN', 15),
  });
}

function recordIntegrationForbidden(pool, req, pathname) {
  const ip = clientIp(req);
  const identity = companionIdentityFromRequest(req, pathname);
  const where =
    identity.stationLabel || identity.companionHost || identity.companionModule || ip;
  void queueOpsAlert(pool, {
    category: 'security_integration_forbidden',
    severity: 'warning',
    title: `Integration token permission denied (${where})`,
    summary: 'An integration API token attempted an action it is not allowed to perform.',
    details: {
      ip,
      path: pathname || requestPath(req),
      method: requestMethod(req),
      tokenName: req.auth?.tokenName || undefined,
      ...identity,
      flaggedAt: new Date().toISOString(),
    },
    dedupeKey: `security_integration_forbidden:${ip}:${pathname || requestPath(req)}`,
    cooldownMinutes: readPositiveInt('OPS_ALERT_SECURITY_COOLDOWN_MIN', 15),
  });
}

function recordProcessFailure(pool, kind, err) {
  const message = String(err?.message || err || 'Unknown process error').slice(0, 500);
  void queueOpsAlert(pool, {
    category: 'process_error',
    severity: 'critical',
    title: `API process ${kind}`,
    summary: message,
    details: {
      kind,
      stack: err?.stack ? String(err.stack).split('\n').slice(0, 10).join('\n') : undefined,
      flaggedAt: new Date().toISOString(),
    },
    dedupeKey: `process_error:${kind}:${message.slice(0, 120)}`,
    cooldownMinutes: readPositiveInt('OPS_ALERT_API_ERROR_COOLDOWN_MIN', 15),
  });
}

function createOpsResponseMonitor(pool) {
  return function opsResponseMonitor(req, res, next) {
    const startedAt = Date.now();
    const originalJson = res.json.bind(res);
    res.json = function captureOpsJson(body) {
      const status = res.statusCode;
      const minStatus = readPositiveInt('OPS_ALERT_API_ERROR_MIN_STATUS', 500);
      if (status >= minStatus && body && typeof body === 'object' && body !== null) {
        const parts = [];
        if (typeof body.error === 'string') parts.push(body.error);
        if (typeof body.detail === 'string') parts.push(body.detail);
        if (typeof body.message === 'string') parts.push(body.message);
        if (parts.length) res.locals.opsErrorDetail = parts.join(' — ').slice(0, 500);
      }
      return originalJson(body);
    };

    res.on('finish', () => {
      const statusCode = res.statusCode;
      const minStatus = readPositiveInt('OPS_ALERT_API_ERROR_MIN_STATUS', 500);
      if (statusCode < minStatus) return;
      queueApiErrorAlert(pool, req, {
        statusCode,
        message: res.locals.opsErrorDetail || `HTTP ${statusCode}`,
        durationMs: Date.now() - startedAt,
        path: requestPath(req),
        method: requestMethod(req),
      });
    });

    next();
  };
}

function createOpsErrorHandler(pool) {
  return function opsErrorHandler(err, req, res, next) {
    const url = requestPath(req);
    if (url.startsWith('/api/parse-agenda')) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'File too large. Maximum size is 10MB.'
          : err.message || 'Upload failed.';
      return res.status(400).json({ error: msg });
    }

    if (res.headersSent) return next(err);

    const statusCode = err.status || err.statusCode || 500;
    res.locals.opsErrorDetail = err.message || 'Internal server error';
    queueApiErrorAlert(pool, req, {
      statusCode,
      message: res.locals.opsErrorDetail,
      stack: err.stack,
      path: url,
      method: requestMethod(req),
      errorCode: err.code,
    });

    res.status(statusCode).json({
      error: statusCode >= 500 ? 'Internal server error' : err.message || 'Request failed',
      ...(process.env.NODE_ENV !== 'production' && statusCode >= 500 ? { detail: err.message } : {}),
    });
  };
}

function installProcessOpsHandlers(pool) {
  const dbPool = pool || alertPool;
  process.on('unhandledRejection', (reason) => {
    logOpsEvent('error', 'Unhandled promise rejection', { reason: String(reason) });
    recordProcessFailure(dbPool, 'unhandledRejection', reason instanceof Error ? reason : new Error(String(reason)));
  });
  process.on('uncaughtException', (err) => {
    logOpsEvent('error', 'Uncaught exception', { error: err.message });
    recordProcessFailure(dbPool, 'uncaughtException', err);
  });
}

function installOpsAlerts(app, pool) {
  setOpsAlertPool(pool);
  if (isOpsAlertsDisabled()) {
    console.log('[ops-alerts] disabled');
    return;
  }

  app.use(createOpsResponseMonitor(pool));
  installProcessOpsHandlers(pool);
  console.log(
    `[ops-alerts] enabled apiError>=${readPositiveInt('OPS_ALERT_API_ERROR_MIN_STATUS', 500)} cooldown=${readPositiveInt('OPS_ALERT_API_ERROR_COOLDOWN_MIN', 15)}m`
  );
}

module.exports = {
  setOpsAlertPool,
  installOpsAlerts,
  createOpsErrorHandler,
  createOpsResponseMonitor,
  queueApiErrorAlert,
  queueOpsAlert,
  recordUnauthorizedApiAccess,
  isUnauthorizedQuarantined,
  quarantineRetryAfterSec,
  clearUnauthorizedQuarantine,
  recordAdminAuthFailure,
  recordIntegrationForbidden,
  recordProcessFailure,
  isOpsAlertsDisabled,
};

const MAX_DISPLAYS = 8;
const DISPLAYS_STORAGE_KEY = 'ros-offline-kiosk-v2-displays-v5';

const REMOTE_DEFAULTS = {
  vdo: 'https://vdo.ninja/',
  meshcast: 'https://app.meshcast.io/',
};

const TIMER_MODES = [
  { id: 'clock', label: 'Clock', route: '/timer' },
  { id: 'dsm', label: 'DSM', route: '/dsm-clock' },
];

const DISPLAY_PRESETS = [
  {
    id: 'timer',
    name: 'Stage Timer',
    route: '/timer',
    timerMode: 'clock',
    desc: 'Stage / confidence timer. Default to Clock or DSM for this kiosk.',
    ready: true,
    preset: true,
  },
  {
    id: 'photo',
    name: 'Photo View',
    route: '/photo-view',
    desc: 'Speaker photos and cue context for photo ops.',
    ready: true,
    preset: true,
  },
  {
    id: 'oplarge',
    name: 'Operator Large',
    route: '/operator-cue-display',
    desc: 'Large-type cue board for floor / remote ops.',
    ready: true,
    preset: true,
  },
  {
    id: 'custom',
    name: 'Custom URL',
    route: 'custom',
    desc: 'Any local Offline Show page or LAN graphic.',
    ready: true,
    preset: true,
  },
];

function newDisplayId() {
  return `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeTimerMode(value) {
  return value === 'dsm' ? 'dsm' : 'clock';
}

function timerModeMeta(mode) {
  return TIMER_MODES.find((m) => m.id === normalizeTimerMode(mode)) || TIMER_MODES[0];
}

function defaultNdiNameForDisplay(row) {
  const id = String(row?.id || '');
  if (id === 'timer') return 'SINOR-Timer';
  if (id === 'photo') return 'SINOR-Photo';
  if (id === 'oplarge') return 'SINOR-OpLarge';
  if (id === 'custom') return 'SINOR-Custom';
  const slug = String(row?.name || id || 'Display')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  return `SINOR-${slug || 'Display'}`;
}

function defaultWlSettingsForDisplay(row) {
  return {
    format: '1080p50',
    previewFactor: 4,
    sharedName: defaultNdiNameForDisplay(row),
    screenDisplay: 0,
    decklinkDevice: 0,
    decklinkKeying: '',
    // Alpha off by default: Spark / many receivers show blank on BGRA keyed NDI.
    ndi: [{ name: defaultNdiNameForDisplay(row), alpha: false }],
    outputs: {
      ndi: true,
      shared: false,
      screen: false,
      decklink: false,
      omt: false,
    },
  };
}

function normalizeWlSettings(raw, row) {
  const fallback = defaultWlSettingsForDisplay(row);
  const src = raw && typeof raw === 'object' ? raw : {};
  const outs = src.outputs && typeof src.outputs === 'object' ? src.outputs : {};
  const ndi = Array.isArray(src.ndi)
    ? src.ndi
        .map((n) => ({
          name: String(n?.name || '').trim(),
          alpha: n?.alpha === true,
        }))
        .filter((n) => n.name)
    : [];
  const screenDisplay = Number.isFinite(Number(src.screenDisplay))
    ? Math.max(0, Math.floor(Number(src.screenDisplay)))
    : fallback.screenDisplay;
  const decklinkDevice = Number.isFinite(Number(src.decklinkDevice))
    ? Math.max(0, Math.floor(Number(src.decklinkDevice)))
    : fallback.decklinkDevice;
  const keyingRaw = typeof src.decklinkKeying === 'string' ? src.decklinkKeying.trim() : '';
  const decklinkKeying =
    keyingRaw === 'external' || keyingRaw === 'internal' ? keyingRaw : '';
  return {
    format: typeof src.format === 'string' && src.format.trim() ? src.format.trim() : fallback.format,
    previewFactor: [1, 2, 4, 8].includes(Number(src.previewFactor))
      ? Number(src.previewFactor)
      : fallback.previewFactor,
    sharedName:
      typeof src.sharedName === 'string' && src.sharedName.trim()
        ? src.sharedName.trim()
        : fallback.sharedName,
    screenDisplay,
    decklinkDevice,
    decklinkKeying,
    ndi: ndi.length ? ndi : fallback.ndi,
    outputs: {
      ndi: typeof outs.ndi === 'boolean' ? outs.ndi : true,
      shared: Boolean(outs.shared),
      screen: Boolean(outs.screen),
      decklink: Boolean(outs.decklink),
      omt: Boolean(outs.omt),
    },
  };
}

function presetTemplate(p) {
  const row = {
    id: p.id,
    name: p.name,
    route: p.route,
    desc: p.desc,
    ready: p.ready !== false,
    preset: true,
    url: '',
  };
  if (p.id === 'timer') {
    row.timerMode = normalizeTimerMode(p.timerMode);
    row.route = timerModeMeta(row.timerMode).route;
  }
  row.wlSettings = defaultWlSettingsForDisplay(row);
  row.pageZoomSteps = 0;
  return row;
}

function defaultDisplays() {
  return DISPLAY_PRESETS.map(presetTemplate);
}

function normalizeDisplayRow(row, i = 0) {
  const preset = DISPLAY_PRESETS.find((p) => p.id === row?.id);
  if (preset) {
    const next = {
      ...presetTemplate(preset),
      url: typeof row?.url === 'string' ? row.url.trim() : '',
      name: preset.name,
    };
    if (preset.id === 'timer') {
      const mode = normalizeTimerMode(row?.timerMode || (row?.route === '/dsm-clock' ? 'dsm' : 'clock'));
      next.timerMode = mode;
      next.route = timerModeMeta(mode).route;
    }
    next.wlSettings = normalizeWlSettings(row?.wlSettings, next);
    next.pageZoomSteps = normalizePageZoomSteps(row?.pageZoomSteps);
    return next;
  }
  const extra = {
    id: typeof row?.id === 'string' && row.id ? row.id : newDisplayId(),
    name: String(row?.name || `Display ${i + 1}`).slice(0, 64),
    route: 'custom',
    desc: 'Extra URL slot.',
    ready: true,
    preset: false,
    url: typeof row?.url === 'string' ? row.url.trim() : '',
  };
  extra.wlSettings = normalizeWlSettings(row?.wlSettings, extra);
  extra.pageZoomSteps = normalizePageZoomSteps(row?.pageZoomSteps);
  return extra;
}

/** Chromium-like zoom ladder steps (−8…+8). Per display card — not shared. */
function normalizePageZoomSteps(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-8, Math.min(8, Math.round(n)));
}

function loadDisplays() {
  try {
    const raw =
      localStorage.getItem(DISPLAYS_STORAGE_KEY) ||
      localStorage.getItem('ros-offline-kiosk-v2-displays-v4') ||
      localStorage.getItem('ros-offline-kiosk-v2-displays-v3') ||
      localStorage.getItem('ros-offline-kiosk-v2-displays-v2');
    if (!raw) return defaultDisplays();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return defaultDisplays();

    const extras = parsed
      .filter((row) => row && !DISPLAY_PRESETS.some((p) => p.id === row.id))
      .map((row, i) => normalizeDisplayRow(row, i));

    const presets = DISPLAY_PRESETS.map((p) => {
      const saved = parsed.find((row) => row?.id === p.id);
      return normalizeDisplayRow(saved || p);
    });

    return [...presets, ...extras].slice(0, MAX_DISPLAYS);
  } catch {
    return defaultDisplays();
  }
}

function saveDisplays() {
  try {
    localStorage.setItem(
      DISPLAYS_STORAGE_KEY,
      JSON.stringify(
        state.displays.map((d) => ({
          id: d.id,
          name: d.name,
          url: d.url,
          route: d.route || 'custom',
          timerMode: d.id === 'timer' ? normalizeTimerMode(d.timerMode) : undefined,
          wlSettings: normalizeWlSettings(d.wlSettings, d),
          pageZoomSteps: normalizePageZoomSteps(d.pageZoomSteps),
          preset: Boolean(d.preset),
        }))
      )
    );
  } catch {
    /* ignore quota */
  }
}

function pageUrlForDisplay(row) {
  if (!row) return '';
  if (row.route === 'custom' || !row.route) return row.url || '';
  if (!state.eventId) return '';

  const base = 'http://127.0.0.1:3004';
  const ev = selectedEvent();
  const params = new URLSearchParams();
  // Prefer calendar UUID — Neon timers / ROS live under calEvent.id.
  // Nested schedule_data.eventId (event-…) is often an empty shell (HOH Gala).
  params.set('eventId', rosDisplayEventId() || state.eventId);

  if (row.id === 'timer') {
    const path = timerModeMeta(row.timerMode).route;
    return `${base}${path}?${params.toString()}`;
  }

  if (row.id === 'photo' || row.id === 'oplarge') {
    if (ev?.name) params.set('eventName', ev.name);
    if (ev?.date) params.set('eventDate', String(ev.date));
    if (ev?.location) params.set('eventLocation', ev.location);
    return `${base}${row.route}?${params.toString()}`;
  }

  return `${base}${row.route}?${params.toString()}`;
}

function syncPresetDisplayUrls() {
  let changed = false;
  for (const row of state.displays) {
    if (!row.preset || row.route === 'custom') continue;
    if (row.id === 'timer') {
      const path = timerModeMeta(row.timerMode).route;
      if (row.route !== path) {
        row.route = path;
        changed = true;
      }
    }
    const next = pageUrlForDisplay(row);
    if (row.url !== next) {
      row.url = next;
      changed = true;
    }
  }
  if (changed) saveDisplays();
}

const state = {
  tab: 'status',
  displays: loadDisplays(),
  /** @type {{ index: number, label: string, primary?: boolean }[]} */
  systemDisplays: [],
  /** @type {Array<{ index: number, name?: string, has_output?: boolean, has_input?: boolean, duplex?: string, profile?: string, note?: string, external_key?: boolean, internal_key?: boolean }>} */
  decklinkDevices: [],
  /** @type {string[]} display ids with a live WebLinked source */
  armedDisplayIds: [],
  /** which card's pipeline the dock/overlay preview is showing */
  previewDisplayId: null,
  settingsDisplayId: null,
  weblinked: { running: false, baseUrl: null, port: null, error: '' },
  remoteProvider: null,
  remoteOpen: false,
  offlineShowRunning: false,
  events: [],
  eventId: '',
  eventScope: 'upcoming',
  eventSearch: '',
  busy: false,
  statusNote: '',
  cloudConnected: false,
  lanOnly: true,
  tokenConfigured: false,
  tokenPrefix: '',
  connectivity: null,
  /** @type {Record<string, any> | null} */
  pptBridge: null,
  /** @type {Record<string, any> | null} */
  vmixBridge: null,
  /** @type {{ ok?: boolean, clients?: any[], error?: string, reason?: string, message?: string } | null} */
  displayClients: null,
  displayClientBusyId: '',
  /** @type {string} */
  grStartClientId: '',
};

let pptBridgePollTimer = null;
let pptBridgeFetchSeq = 0;
let vmixBridgePollTimer = null;
let vmixBridgeFetchSeq = 0;
let displayClientsPollTimer = null;
let displayClientsFetchSeq = 0;

function wlSourceId(rowOrId) {
  const id = typeof rowOrId === 'string' ? rowOrId : rowOrId?.id;
  return String(id || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function isDisplayArmed(id) {
  return state.armedDisplayIds.includes(id);
}

function markDisplayArmed(id) {
  if (!id || isDisplayArmed(id)) return;
  state.armedDisplayIds = [...state.armedDisplayIds, id];
}

function markDisplayDisarmed(id) {
  state.armedDisplayIds = state.armedDisplayIds.filter((x) => x !== id);
  if (state.previewDisplayId === id) state.previewDisplayId = state.armedDisplayIds[0] || null;
}

function primaryArmedDisplayId() {
  return state.armedDisplayIds[0] || null;
}

/** Display id currently shown / controlled in the live preview dock. */
function activePreviewDisplayId() {
  if (state.previewDisplayId) return state.previewDisplayId;
  return primaryArmedDisplayId();
}

let embedObserver = null;

function $(sel) {
  return document.querySelector(sel);
}

function $$(sel) {
  return Array.from(document.querySelectorAll(sel));
}

function selectedEvent() {
  return state.events.find((e) => e.id === state.eventId) || null;
}

/**
 * Prefer calendar UUID over nested schedule_data.eventId (event-…).
 * Web ROS saves under the calendar id; the event-… row is often an empty shell.
 * PPT Bridge already used this; Green Room Start must too.
 */
function rosDisplayEventId() {
  const ev = selectedEvent();
  return String(ev?.calendarId || state.eventId || '').trim();
}

/** PPT Bridge heartbeats use the calendar UUID, not the logical ROS event-… id. */
function pptStatusEventId() {
  return rosDisplayEventId();
}

function findDisplay(id) {
  return state.displays.find((d) => d.id === id) || null;
}

function setDisplayNote(text) {
  const el = $('#displayNote');
  if (!el) return;
  const msg = text || '';
  el.textContent = msg;
  el.hidden = !msg;
}

function renderWebLinkedStatus() {
  const host = $('#weblinkedStatus');
  const text = $('#weblinkedStatusText');
  const startBtn = $('#startWebLinkedBtn');
  const stopBtn = $('#stopWebLinkedBtn');
  if (!host || !text) return;
  const w = state.weblinked;
  if (w.running) {
    host.dataset.state = 'ok';
    text.textContent = `WebLinked online · ${w.baseUrl || `:${w.port || '—'}`}`;
  } else {
    host.dataset.state = 'bad';
    text.textContent = w.error || 'WebLinked offline — start the engine (HTTP :7655 Sinor)';
  }
  const busy = Boolean(w.starting || w.stopping);
  if (startBtn) {
    startBtn.hidden = false;
    startBtn.disabled = busy;
    startBtn.textContent = w.starting
      ? 'Starting…'
      : w.running
        ? 'Restart WebLinked'
        : 'Start WebLinked';
  }
  if (stopBtn) {
    stopBtn.hidden = false;
    stopBtn.disabled = busy || !w.running;
    stopBtn.textContent = w.stopping ? 'Stopping…' : 'Stop WebLinked';
  }
}

async function refreshWebLinkedStatus() {
  if (!window.kiosk?.weblinkedStatus) {
    state.weblinked = { running: false, baseUrl: null, port: null, error: 'Bridge unavailable' };
    renderWebLinkedStatus();
    return;
  }
  const wasStarting = Boolean(state.weblinked.starting);
  const wasStopping = Boolean(state.weblinked.stopping);
  const result = await window.kiosk.weblinkedStatus();
  state.weblinked = {
    ...state.weblinked,
    running: Boolean(result?.running),
    baseUrl: result?.baseUrl || null,
    port: result?.port || null,
    error: wasStarting || wasStopping ? state.weblinked.error || '' : result?.error || '',
    // Status polls must not clear an in-flight Start/Stop (that re-enabled the button mid-boot).
    starting: wasStarting,
    stopping: wasStopping,
  };
  renderWebLinkedStatus();
}

function formatWebLinkedDiagnosticsText(result) {
  return [
    '=== ROS Offline Kiosk · WebLinked diagnostics ===',
    `When: ${new Date().toISOString()}`,
    '',
    '--- diagnostics ---',
    JSON.stringify(result?.diagnostics || result?.status?.diagnostics || {}, null, 2),
    '',
    '--- status ---',
    JSON.stringify(
      {
        ok: result?.status?.ok,
        running: result?.status?.running,
        error: result?.status?.error,
        baseUrl: result?.status?.baseUrl,
        exe: result?.status?.exe,
        logPath: result?.status?.logPath || result?.log?.path,
      },
      null,
      2
    ),
    '',
    `--- log (${result?.log?.path || 'n/a'}) ---`,
    result?.log?.text || result?.error || '(empty)',
    '',
  ].join('\n');
}

function probeLine(label, probe) {
  if (!probe) return `${label}: (missing)`;
  const dnsOk = probe.dns?.ok;
  const dnsDetail = dnsOk
    ? (probe.dns.records || []).map((r) => r.address).join(', ') || 'ok'
    : probe.dns?.error || 'fail';
  const fetchOk = probe.fetch?.ok;
  const httpsOk = probe.https?.ok;
  const fetchBit = fetchOk
    ? `fetch OK ${probe.fetch.status ?? ''} ${probe.fetch.latencyMs != null ? `${probe.fetch.latencyMs}ms` : ''}`.trim()
    : `fetch FAIL ${probe.fetch?.error || ''}`.trim();
  const httpsBit = httpsOk
    ? `https.get OK ${probe.https.status ?? ''} ${probe.https.latencyMs != null ? `${probe.https.latencyMs}ms` : ''}`.trim()
    : `https.get FAIL ${probe.https?.error || ''}`.trim();
  const neonBit =
    probe.fetch?.dbConnected != null || probe.https?.dbConnected != null
      ? ` | neon/dbConnected fetch=${probe.fetch?.dbConnected ?? '—'} https=${probe.https?.dbConnected ?? '—'}`
      : '';
  return [
    `${label}: ${probe.url || ''}`,
    `  DNS (${probe.hostname || '?'}): ${dnsOk ? 'OK' : 'FAIL'} ${dnsDetail}`,
    `  ${fetchBit}`,
    `  ${httpsBit}${neonBit}`,
  ].join('\n');
}

function formatCloudDiagnosticsText(result) {
  const report = result?.report || null;
  const meta = report?.meta || {};
  const probes = report?.probes || {};
  const conn = report?.connectivity || {};
  const lines = [
    '=== ROS Offline Kiosk · Cloud diagnostics ===',
    `When: ${meta.at || new Date().toISOString()}`,
    `ok: ${result?.ok ? 'yes' : 'no'}${result?.error ? ` | error: ${result.error}` : ''}`,
    '',
    '--- hint ---',
    report?.hint || result?.error || '(no hint)',
    '',
    '--- mode / token ---',
    `cloudMode: ${meta.cloudMode ?? '—'}  lanOnly: ${meta.lanOnly ?? '—'}  cloudConnected: ${meta.cloudConnected ?? '—'}`,
    `tokenConfigured: ${meta.tokenConfigured ?? '—'}  prefix: ${meta.tokenPrefix || '—'}`,
    `node: ${meta.node || '—'}  platform: ${meta.platform || '—'}`,
    '',
    '--- pills (probeConnectivity) ---',
    `internet: ${conn.internet?.ok ?? '—'}  railway: ${conn.railway?.ok ?? '—'}  neon: ${conn.neon?.ok ?? '—'}  lan: ${conn.localLan?.ok ?? '—'}  lanOnly: ${conn.lanOnly ?? '—'}`,
    '',
    '--- railway /health (fetch vs https.get) ---',
    probeLine('Railway health', probes.railwayHealth),
    '',
    '--- railway /health/deep (neon) ---',
    probeLine('Railway deep', probes.railwayDeep),
    '',
    '--- internet ---',
    probeLine('Internet', probes.internet),
    '',
    '--- log paths ---',
    `kiosk logsDir: ${result?.logsDir || meta.logsDir || '—'}`,
    `server cloud log: ${report?.log?.path || meta.logPath || '—'}`,
    `kiosk cloud log: ${result?.kioskLog?.path || '—'}`,
    `offline-show log: ${result?.showLog?.path || '—'}`,
    '',
    '--- server cloud log tail ---',
    report?.log?.text || '(none)',
    '',
    '--- kiosk cloud log tail ---',
    result?.kioskLog?.text || '(none)',
    '',
    '--- offline-show log tail ---',
    result?.showLog?.text || '(none)',
    '',
    '--- raw report (JSON) ---',
    JSON.stringify(report || result, null, 2),
    '',
  ];
  return lines.join('\n');
}

let cloudDiagCacheText = '';

function showCloudDiagPanel(text) {
  const panel = $('#cloudDiagPanel');
  const out = $('#cloudDiagOut');
  if (panel) panel.hidden = false;
  if (out) {
    out.textContent = text || '(no report yet)';
    out.scrollTop = 0;
  }
}

async function runCloudDiagnosticsUi() {
  if (!window.kiosk?.runCloudDiagnostics) {
    setEventNote('Cloud diagnostics only available in the Electron kiosk.');
    showCloudDiagPanel('Cloud diagnostics require the Offline Kiosk Electron shell.');
    return;
  }
  setEventNote('Running Cloud diagnostics (DNS + fetch + https.get)…');
  showCloudDiagPanel('Running…');
  let result = null;
  try {
    result = await window.kiosk.runCloudDiagnostics();
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message : 'Diagnostics failed' };
  }
  cloudDiagCacheText = formatCloudDiagnosticsText(result);
  showCloudDiagPanel(cloudDiagCacheText);
  // Mirror key outcome to renderer console (DevTools) — full probes still in Cloud diag / log files.
  try {
    const hint = result?.report?.hint || result?.error || '';
    const rf = result?.report?.probes?.railwayHealth?.fetch;
    const rh = result?.report?.probes?.railwayHealth?.https;
    console.log('[ROS Kiosk Cloud diag]', {
      ok: Boolean(result?.ok),
      hint,
      railwayFetch: rf?.ok,
      railwayFetchError: rf?.error || rf?.code,
      railwayHttps: rh?.ok,
      railwayHttpsError: rh?.error || rh?.code,
      logsDir: result?.logsDir || result?.report?.meta?.logsDir,
    });
  } catch {
    /* ignore */
  }
  if (result?.ok) {
    if (result?.report?.connectivity) {
      applyConnectivity({
        connectivity: result.report.connectivity,
        token: result.report.connectivity.railwayApiToken,
      });
    }
    const rf = result?.report?.probes?.railwayHealth?.fetch?.ok;
    const rh = result?.report?.probes?.railwayHealth?.https?.ok;
    const lanOnly = result?.report?.meta?.lanOnly;
    if (lanOnly) setEventNote('Cloud diag: LAN only — turn Cloud on, then re-run.');
    else if (rf || rh) setEventNote('Cloud diag done — Node reached Railway (see panel).');
    else setEventNote('Cloud diag done — Node could not reach Railway (browser may still work).');
  } else {
    setEventNote(result?.error || 'Cloud diagnostics failed.');
  }
}

async function copyTextToClipboard(text) {
  const value = text == null ? '' : String(text);
  if (window.kiosk?.writeClipboardText) {
    try {
      const result = await window.kiosk.writeClipboardText(value);
      if (result?.ok) return true;
    } catch {
      /* fall through */
    }
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch {
    return false;
  }
}

async function copyCloudDiagnosticsReport() {
  const text =
    cloudDiagCacheText ||
    ($('#cloudDiagOut')?.textContent || '').trim() ||
    '(no report yet — click Cloud diag first)';
  const ok = await copyTextToClipboard(text);
  if (ok) {
    setEventNote('Cloud diagnostics report copied to clipboard.');
  } else {
    setEventNote('Could not copy — select the report text and copy manually.');
    showCloudDiagPanel(text);
  }
}

async function openKioskDevTools() {
  if (!window.kiosk?.openDevTools) {
    setEventNote('DevTools only available in the Electron kiosk.');
    return;
  }
  const result = await window.kiosk.openDevTools();
  const logsDir = result?.logsDir || 'kiosk-data/logs';
  // Cloud probes run in the Offline Show Node child — not this renderer Console/Network tab.
  console.log(
    `[ROS Kiosk] DevTools Console/Network are renderer-only. Cloud TLS probes live in Status → Cloud diag and ${logsDir} (cloud-*.log / offline-show-*.log).`
  );
  if (result?.ok) {
    setEventNote(
      `DevTools opened (renderer-only). Cloud probes: Status → Cloud diag or ${logsDir}.`
    );
    const hint = $('#cloudDiagHint');
    if (hint) {
      hint.textContent =
        'DevTools Console/Network are the kiosk UI only. Cloud/Railway/Neon probes run in Offline Show Node — use Cloud diag here, or open Logs folder (cloud-*.log / offline-show-*.log).';
    }
    showCloudDiagPanel(
      ($('#cloudDiagOut')?.textContent || '').trim() ||
        `DevTools tip: renderer Console will not show Node cloud probes.\nUse Cloud diag, or check:\n${logsDir}\\cloud-*.log\n${logsDir}\\offline-show-*.log`
    );
  } else {
    setEventNote(result?.error || 'Could not open DevTools.');
  }
}

async function openKioskLogsFolder() {
  if (!window.kiosk?.openLogsFolder) {
    setEventNote('Logs folder only available in the Electron kiosk.');
    return;
  }
  const result = await window.kiosk.openLogsFolder();
  if (result?.ok) setEventNote(`Opened logs: ${result.path || ''}`);
  else setEventNote(result?.error || 'Could not open logs folder.');
}

let wlLogCacheText = '';

async function fetchWebLinkedDiagnostics() {
  if (!window.kiosk?.weblinkedDiagnostics) return null;
  return window.kiosk.weblinkedDiagnostics();
}

async function fillWebLinkedLogViewer(result) {
  const pathEl = $('#wlLogPath');
  const bodyEl = $('#wlLogBody');
  if (!pathEl || !bodyEl) return;
  const payload = result || (await fetchWebLinkedDiagnostics());
  if (!payload) {
    pathEl.textContent = 'Diagnostics unavailable outside Electron.';
    bodyEl.textContent = '';
    wlLogCacheText = '';
    return;
  }
  const path =
    payload?.log?.path ||
    payload?.diagnostics?.logPath ||
    payload?.status?.logPath ||
    '(no log path)';
  pathEl.textContent = path;
  wlLogCacheText = formatWebLinkedDiagnosticsText(payload);
  bodyEl.textContent = wlLogCacheText;
  bodyEl.scrollTop = bodyEl.scrollHeight;
}

async function openWebLinkedLogViewer() {
  const overlay = $('#wlLogOverlay');
  if (!overlay) return;
  overlay.hidden = false;
  const bodyEl = $('#wlLogBody');
  if (bodyEl) bodyEl.textContent = 'Loading…';
  await fillWebLinkedLogViewer();
}

function closeWebLinkedLogViewer() {
  const overlay = $('#wlLogOverlay');
  if (overlay) overlay.hidden = true;
}

async function copyWebLinkedDiagnostics() {
  if (!window.kiosk?.weblinkedDiagnostics) {
    setDisplayNote('Diagnostics only available in the Electron kiosk.');
    return;
  }
  setDisplayNote('Collecting WebLinked log…');
  const result = await fetchWebLinkedDiagnostics();
  const text = formatWebLinkedDiagnosticsText(result);
  wlLogCacheText = text;
  try {
    await navigator.clipboard.writeText(text);
    setDisplayNote(
      `WebLinked log copied. File also at: ${result?.log?.path || result?.diagnostics?.logPath || 'see clipboard'}`
    );
  } catch {
    setDisplayNote(
      `Could not copy clipboard. Use View log — path: ${result?.log?.path || result?.diagnostics?.logPath || '(unknown)'}`
    );
    await openWebLinkedLogViewer();
  }
}

async function startWebLinkedEngine() {
  if (!window.kiosk?.startWebLinked) {
    setDisplayNote('Start WebLinked is only available in the Electron kiosk.');
    return;
  }
  if (state.weblinked.starting || state.weblinked.stopping) return;
  const force = Boolean(state.weblinked.running);
  state.weblinked = { ...state.weblinked, starting: true, stopping: false, error: '' };
  renderWebLinkedStatus();
  setDisplayNote(
    force
      ? 'Restarting WebLinked…'
      : 'Starting WebLinked (first boot can take up to ~90s while CEF loads)…'
  );
  const result = await window.kiosk.startWebLinked({ force });
  state.weblinked = {
    running: Boolean(result?.running || result?.ok),
    baseUrl: result?.baseUrl || null,
    port: result?.port || null,
    error: result?.ok ? '' : result?.error || 'Start failed',
    starting: false,
    stopping: false,
    logPath: result?.logPath || null,
  };
  renderWebLinkedStatus();
  if (result?.ok) {
    setDisplayNote(
      force
        ? `WebLinked restarted · ${result.baseUrl || ':7655'}`
        : result.alreadyRunning
          ? 'WebLinked already running.'
          : `WebLinked started · ${result.baseUrl || ':7655'}`
    );
  } else {
    const logHint = result?.logPath ? ' · opening log…' : '';
    setDisplayNote((result?.error || 'Could not start WebLinked.') + logHint);
    if (window.kiosk?.weblinkedDiagnostics) void openWebLinkedLogViewer();
  }
}

async function stopWebLinkedEngine() {
  if (!window.kiosk?.stopWebLinked) {
    setDisplayNote('Stop WebLinked is only available in the Electron kiosk.');
    return;
  }
  state.weblinked = { ...state.weblinked, stopping: true, starting: false, error: '' };
  renderWebLinkedStatus();
  setDisplayNote('Stopping WebLinked…');

  // Tear down each armed card (NDI/outputs) before killing the process when possible.
  const armedIds = [...(state.armedDisplayIds || [])];
  for (const id of armedIds) {
    try {
      if (window.kiosk?.setOutputArmed) {
        await window.kiosk.setOutputArmed({
          id,
          source: wlSourceId(id),
          armed: false,
          url: '',
        });
      }
    } catch {
      /* process may already be gone */
    }
    markDisplayDisarmed(id);
  }
  state.previewDisplayId = null;

  const result = await window.kiosk.stopWebLinked();
  state.weblinked = {
    running: Boolean(result?.running),
    baseUrl: null,
    port: null,
    error: result?.ok ? '' : result?.error || 'Stop failed',
    starting: false,
    stopping: false,
  };
  renderWebLinkedStatus();
  renderDisplays();
  setDisplayNote(
    result?.ok
      ? result.alreadyStopped
        ? 'WebLinked was already stopped.'
        : 'WebLinked stopped — all display cards disabled.'
      : result?.error || 'Could not stop WebLinked.'
  );
}

function startOfTodayLocal() {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}

function parseEventDateLocal(dateStr) {
  const raw = String(dateStr || '').trim();
  if (!raw) return null;
  // YYYY-MM-DD or ISO midnight-Z: use the calendar date prefix, not local Date parts
  // (UTC midnight is "yesterday" in US timezones — HOH Gala showed as Past).
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (![y, mo, d].every((n) => Number.isFinite(n))) return null;
    return new Date(y, mo - 1, d);
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

function getEventLastDay(start, numberOfDays) {
  const days = Math.max(1, Math.floor(Number(numberOfDays) || 1));
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  end.setDate(end.getDate() + (days - 1));
  return end;
}

function isEventUpcoming(ev, today = startOfTodayLocal()) {
  const start = parseEventDateLocal(ev.date);
  if (!start) return true;
  return getEventLastDay(start, ev.numberOfDays) >= today;
}

function isEventPast(ev, today = startOfTodayLocal()) {
  const start = parseEventDateLocal(ev.date);
  if (!start) return false;
  return getEventLastDay(start, ev.numberOfDays) < today;
}

function formatEventDate(dateStr) {
  const start = parseEventDateLocal(dateStr);
  if (!start) return dateStr || '';
  return start.toLocaleDateString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function standardEvents() {
  return state.events.filter((ev) => !ev.isQuickMode);
}

function countByScope() {
  const list = standardEvents();
  return {
    upcoming: list.filter((ev) => isEventUpcoming(ev)).length,
    past: list.filter((ev) => isEventPast(ev)).length,
    all: list.length,
  };
}

function filteredEvents() {
  const q = state.eventSearch.trim().toLowerCase();
  let list = standardEvents();
  if (state.eventScope === 'upcoming') list = list.filter((ev) => isEventUpcoming(ev));
  else list = list.filter((ev) => isEventPast(ev));
  if (q) {
    list = list.filter(
      (ev) =>
        String(ev.name || '')
          .toLowerCase()
          .includes(q) ||
        String(ev.location || '')
          .toLowerCase()
          .includes(q)
    );
  }
  list.sort((a, b) => {
    const da = a.date || '';
    const db = b.date || '';
    return state.eventScope === 'past' ? db.localeCompare(da) : da.localeCompare(db);
  });
  return list;
}

function setEventNote(text) {
  state.statusNote = text || '';
  const el = $('#eventStatusNote');
  if (el) el.textContent = state.statusNote;
}

function applyConnectivity(payload) {
  const cloud = payload?.cloudMode || payload?.connectivity || payload;
  const conn = payload?.connectivity || state.connectivity;
  if (conn) state.connectivity = conn;

  if (cloud && typeof cloud.cloudConnected === 'boolean') {
    state.cloudConnected = cloud.cloudConnected;
    state.lanOnly = cloud.lanOnly !== false && !cloud.cloudConnected;
  } else if (conn) {
    state.cloudConnected = Boolean(conn.cloudConnected);
    state.lanOnly = Boolean(conn.lanOnly) || !conn.cloudConnected;
  }

  const token = payload?.token || conn?.railwayApiToken || null;
  if (token) {
    // Trust merged token status from the kiosk bridge (includes kioskSaved).
    // configured/kioskSaved true → show saved; explicit false → clear UI (after Clear).
    if (token.configured || token.kioskSaved) {
      state.tokenConfigured = true;
      state.tokenPrefix = token.prefix || state.tokenPrefix || '';
    } else {
      state.tokenConfigured = false;
      state.tokenPrefix = '';
    }
  }

  renderConnectivity();
}

function setSvc(id, stateName, text) {
  const el = document.querySelector(`.svc[data-svc="${id}"]`);
  const map = {
    show: 'svcShow',
    mode: 'svcMode',
    internet: 'svcInternet',
    railway: 'svcRailway',
    neon: 'svcNeon',
    lan: 'svcLan',
    token: 'svcToken',
    ppt: 'svcPpt',
    vmix: 'svcVmix',
    gr: 'svcGr',
  };
  if (id === 'token') {
    const line = $('#tokenStatusLine');
    if (line) line.dataset.state = stateName || 'skip';
  }
  const valueEl = $(`#${map[id]}`);
  if (el) el.dataset.state = stateName || 'skip';
  if (valueEl) valueEl.textContent = text;
}

function formatPptAge(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return 'just now';
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  if (min < 60) return rem ? `${min}m ${rem}s ago` : `${min}m ago`;
  return `${Math.floor(min / 60)}h ago`;
}

function setPptText(id, text) {
  const el = $(id);
  if (el) el.textContent = text;
}

function renderPptBridgeTab(view) {
  const hero = $('#pptHero');
  if (hero) hero.dataset.state = view.state || 'skip';
  setPptText('#pptStatusWord', view.statusWord || '—');
  setPptText('#pptHeroLabel', view.label || '—');
  setPptText('#pptHeroDetail', view.detail || '');
  setPptText('#pptModePill', view.mode || '—');
  setPptText('#pptEventValue', view.event || '—');
  setPptText('#pptEventPptsValue', view.eventPpts || '—');
  setPptText('#pptDeckValue', view.deck || '—');
  setPptText('#pptShowValue', view.show || '—');
  setPptText('#pptSlideValue', view.slide || '—');
  setPptText('#pptHeartbeatValue', view.heartbeat || '—');
  setPptText('#pptLastSeenValue', view.lastSeen || '—');
  setPptText('#pptCacheValue', view.cache || '—');
  setPptText('#pptCommandValue', view.command || '—');
  setPptText('#pptCueValue', view.cue || '—');

  const err = $('#pptErrorNote');
  if (err) {
    if (view.error) {
      err.hidden = false;
      err.textContent = view.error;
    } else {
      err.hidden = true;
      err.textContent = '';
    }
  }

  const card = $('#sessionPptCard');
  if (card) card.dataset.state = view.state === 'ok' ? 'ready' : view.state === 'bad' ? 'warn' : 'empty';
  setPptText('#statusPptCard', view.cardValue || view.statusWord || view.label || '—');
  setPptText('#statusPptCardHint', view.cardHint || 'Open PPT Bridge tab');
}

function renderPptBridgeStatus() {
  const note = $('#pptBridgeNote');
  const ppt = state.pptBridge;
  const ev = selectedEvent();

  const blankTab = (partial) => {
    renderPptBridgeTab({
      state: 'skip',
      statusWord: '—',
      label: '—',
      detail: '',
      mode: '—',
      event: '—',
      eventPpts: '—',
      deck: '—',
      show: '—',
      slide: '—',
      heartbeat: '—',
      lastSeen: '—',
      cache: '—',
      command: '—',
      cue: '—',
      cardValue: '—',
      cardHint: 'Open PPT Bridge tab',
      ...partial,
    });
  };

  if (!state.offlineShowRunning) {
    setSvc('ppt', 'skip', '—');
    if (note) {
      note.hidden = true;
      note.textContent = '';
    }
    blankTab({
      statusWord: 'Off',
      label: 'Offline Show not started',
      detail: 'Start Offline Show on Status first.',
      cardValue: 'Show off',
      cardHint: 'Start Offline Show first',
    });
    return;
  }
  if (!state.eventId) {
    setSvc('ppt', 'skip', 'Pick event');
    if (note) {
      note.hidden = false;
      note.textContent = 'Select an event on the Event tab to see PPT Bridge status.';
    }
    blankTab({
      statusWord: 'Wait',
      label: 'Pick an event',
      detail: 'Select an event on the Event tab.',
      cardValue: 'Pick event',
      cardHint: 'Needs a selected event',
    });
    return;
  }
  if (!ppt) {
    setSvc('ppt', 'skip', 'Checking…');
    if (note) {
      note.hidden = false;
      note.textContent = `Checking PPT Bridge for ${ev?.name || state.eventId}…`;
    }
    blankTab({
      statusWord: '…',
      label: 'Checking…',
      detail: `Looking up ${ev?.name || state.eventId}.`,
      event: ev?.name || state.eventId,
      cardValue: 'Checking…',
      cardHint: 'Polling Railway',
    });
    return;
  }
  if (ppt.reason === 'no-token' || (!state.tokenConfigured && ppt.online !== true)) {
    setSvc('ppt', 'skip', 'Need token');
    if (note) {
      note.hidden = false;
      note.textContent = ppt.message || 'Save an Integration token to check PPT Bridge on Railway.';
    }
    blankTab({
      statusWord: 'Token',
      label: 'Need Integration token',
      detail: 'Save a token on Status to check Railway.',
      event: ppt.eventName || ev?.name || state.eventId,
      cardValue: 'Need token',
      cardHint: 'Save token on Status',
      error: ppt.message || null,
    });
    return;
  }
  if (ppt.error && ppt.online !== true) {
    setSvc('ppt', 'bad', 'Error');
    if (note) {
      note.hidden = false;
      note.textContent = ppt.error;
    }
    blankTab({
      state: 'bad',
      statusWord: 'Error',
      label: 'Could not check PPT Bridge',
      detail: ppt.error,
      event: ppt.eventName || ev?.name || state.eventId,
      cardValue: 'Error',
      cardHint: ppt.error,
      error: ppt.error,
    });
    return;
  }

  const eventLabel = ppt.eventName || ev?.name || state.eventId;
  const mode = ppt.modeLabel || (ppt.online ? 'PPT Bridge' : 'No bridge');
  const age = formatPptAge(ppt.lastSeenAgeMs);
  const lastSeenText = ppt.lastSeen
    ? (() => {
        try {
          return new Date(ppt.lastSeen).toLocaleTimeString();
        } catch {
          return String(ppt.lastSeen);
        }
      })()
    : 'Never';

  if (ppt.online) {
    setSvc('ppt', 'ok', 'Online');
    if (note) {
      note.hidden = false;
      const deck = ppt.deckName ? ` · ${ppt.deckName}` : '';
      note.textContent = `${mode} online · ${eventLabel}${deck}`;
    }
  } else {
    setSvc('ppt', 'bad', 'Offline');
    if (note) {
      note.hidden = false;
      note.textContent = `No PPT Bridge online for ${eventLabel} (last ~25s).`;
    }
  }

  const live = ppt.online === true;
  const eventHasPpt = ppt.eventHasPpt === true || Number(ppt.pptCueCount) > 0;
  const pptCount = Number(ppt.pptCueCount) || 0;
  const eventPptsLine = eventHasPpt
    ? pptCount === 1
      ? 'Yes · 1 PPT cue'
      : `Yes · ${pptCount} PPT cues`
    : 'No PPT cues on this event';

  const slideParts = [];
  if (live && ppt.currentIndex != null && Number.isFinite(Number(ppt.currentIndex))) {
    slideParts.push(`#${Number(ppt.currentIndex) + 1}`);
  }
  if (live && ppt.slideCount > 0) slideParts.push(`of ${ppt.slideCount}`);
  const slideValue = live
    ? slideParts.length
      ? slideParts.join(' ')
      : ppt.slideCount > 0
        ? `${ppt.slideCount} slides`
        : '—'
    : '—';

  let showLine = '—';
  if (live) {
    if (ppt.slideshowActive) showLine = 'Slideshow running';
    else showLine = 'Connected · idle';
    if (ppt.liveCaptureActive) {
      showLine += ppt.liveCaptureSource ? ` · live capture (${ppt.liveCaptureSource})` : ' · live capture';
    }
  }

  const cueLine = live
    ? ppt.loadedCueLabel
      ? `${ppt.loadedCueLabel}${ppt.cueFollowAuto === false ? ' · manual' : ' · auto'}`
      : ppt.cueFollowAuto === false
        ? 'Manual'
        : 'Auto'
    : '—';

  let deckLine = '—';
  if (live && ppt.deckName) {
    if (ppt.deckOnEvent === false) deckLine = `${ppt.deckName} · not from this event`;
    else if (!eventHasPpt) deckLine = `${ppt.deckName} · event has no PPT cues`;
    else deckLine = ppt.deckName;
  } else if (live) {
    deckLine = 'No deck open';
  }

  const warnings = [];
  if (!live) {
    warnings.push(
      'No fresh bridge heartbeat. On the bridge PC: confirm Show with Timers / Launcher is linked to this event. Older builds go quiet when PowerPoint is closed — update Bridge V2.'
    );
  }
  if (!eventHasPpt) {
    warnings.push('This event has no PPT cues in the run of show.');
  }
  if (live && ppt.deckName && (ppt.deckOnEvent === false || !eventHasPpt)) {
    warnings.push('Open file does not match this event’s PPT cues (may be leftover from another show).');
  }
  if (ppt.lastError && !live) warnings.push(String(ppt.lastError));
  if (live && ppt.openStale) warnings.push('Open deck looks stale vs sync folder.');
  if (live && ppt.queuedCommand) {
    warnings.push(`Queued: ${typeof ppt.queuedCommand === 'string' ? ppt.queuedCommand : 'command pending'}`);
  }

  renderPptBridgeTab({
    state: live ? 'ok' : 'bad',
    statusWord: live ? 'Online' : 'Offline',
    label: live ? mode : 'PPT Bridge offline',
    detail: live
      ? `${eventHasPpt ? eventPptsLine : 'No event PPT cues'} · seen ${age}`
      : ppt.lastSeen
        ? `Last seen ${age}. Bridge must be running on the event (open PowerPoint is optional on newer Bridge builds).`
        : 'No bridge heartbeat yet for this event.',
    mode: live ? mode : '—',
    event: eventLabel,
    eventPpts: eventPptsLine,
    deck: deckLine,
    show: showLine,
    slide: slideValue,
    lastSeen: lastSeenText,
    heartbeat: live ? `Fresh · ${age}` : ppt.lastSeen ? `Stale · ${age}` : 'None',
    cache: live
      ? ppt.cacheLabel || (ppt.cacheTotal > 0 ? `${ppt.cacheOk}/${ppt.cacheTotal}` : '—')
      : '—',
    command: live && ppt.lastCommand ? ppt.lastCommand : '—',
    cue: cueLine,
    cardValue: live ? 'Online' : 'Offline',
    cardHint: eventHasPpt ? eventPptsLine : 'No event PPTs',
    error: warnings.length ? warnings.join(' · ') : null,
  });
}

async function refreshPptBridgeStatus() {
  if (!window.kiosk?.pptBridgeStatus) {
    state.pptBridge = { online: false, error: 'PPT status not available in this build.' };
    renderPptBridgeStatus();
    return;
  }
  if (!state.offlineShowRunning || !state.eventId) {
    state.pptBridge = null;
    renderPptBridgeStatus();
    return;
  }
  const seq = ++pptBridgeFetchSeq;
  const askedId = pptStatusEventId();
  try {
    const result = await window.kiosk.pptBridgeStatus({ eventId: askedId });
    // Ignore stale responses after the user switches events.
    if (seq !== pptBridgeFetchSeq || pptStatusEventId() !== askedId) return;
    state.pptBridge = result && typeof result === 'object' ? result : { online: false, error: 'Bad response' };
  } catch (e) {
    if (seq !== pptBridgeFetchSeq || pptStatusEventId() !== askedId) return;
    state.pptBridge = {
      online: false,
      error: e instanceof Error ? e.message : 'PPT status failed',
    };
  }
  renderPptBridgeStatus();
}

function startPptBridgePoll() {
  stopPptBridgePoll();
  void refreshPptBridgeStatus();
  const ms = state.tab === 'ppt' ? 5_000 : 12_000;
  pptBridgePollTimer = window.setInterval(() => {
    void refreshPptBridgeStatus();
  }, ms);
}

function stopPptBridgePoll() {
  if (pptBridgePollTimer) {
    clearInterval(pptBridgePollTimer);
    pptBridgePollTimer = null;
  }
}

function setVmixText(sel, text) {
  const el = $(sel);
  if (el) el.textContent = text == null || text === '' ? '—' : String(text);
}

function renderVmixBridgeTab(view) {
  const hero = $('#vmixHero');
  if (hero) hero.dataset.state = view.state || 'skip';
  setVmixText('#vmixStatusWord', view.statusWord || '—');
  setVmixText('#vmixHeroLabel', view.label || '—');
  setVmixText('#vmixHeroDetail', view.detail || '');
  setVmixText('#vmixModePill', view.mode || '—');
  setVmixText('#vmixEventValue', view.event || '—');
  setVmixText('#vmixHostValue', view.host || '—');
  setVmixText('#vmixHostnameValue', view.hostname || '—');
  setVmixText('#vmixBindingsValue', view.bindings || '—');
  setVmixText('#vmixCueValue', view.cue || '—');
  setVmixText('#vmixHeartbeatValue', view.heartbeat || '—');
  setVmixText('#vmixLastSeenValue', view.lastSeen || '—');
  setVmixText('#vmixMatchesValue', view.matches || '—');

  const err = $('#vmixErrorNote');
  if (err) {
    if (view.error) {
      err.hidden = false;
      err.textContent = view.error;
    } else {
      err.hidden = true;
      err.textContent = '';
    }
  }

  const card = $('#sessionVmixCard');
  if (card) card.dataset.state = view.state === 'ok' ? 'ready' : view.state === 'bad' ? 'warn' : 'empty';
  setVmixText('#statusVmixCard', view.cardValue || view.statusWord || view.label || '—');
  setVmixText('#statusVmixCardHint', view.cardHint || 'Open vMix Bridge tab');
}

function renderVmixBridgeStatus() {
  const note = $('#vmixBridgeNote');
  const vmix = state.vmixBridge;
  const ev = selectedEvent();

  const blankTab = (partial) => {
    renderVmixBridgeTab({
      state: 'skip',
      statusWord: '—',
      label: '—',
      detail: '',
      mode: '—',
      event: '—',
      host: '—',
      hostname: '—',
      bindings: '—',
      cue: '—',
      heartbeat: '—',
      lastSeen: '—',
      matches: '—',
      cardValue: '—',
      cardHint: 'Open vMix Bridge tab',
      ...partial,
    });
  };

  if (!state.offlineShowRunning) {
    setSvc('vmix', 'skip', '—');
    if (note) {
      note.hidden = true;
      note.textContent = '';
    }
    blankTab({
      statusWord: 'Off',
      label: 'Offline Show not started',
      detail: 'Start Offline Show on Status first.',
      cardValue: 'Show off',
      cardHint: 'Start Offline Show first',
    });
    return;
  }
  if (!state.eventId) {
    setSvc('vmix', 'skip', 'Pick event');
    if (note) {
      note.hidden = false;
      note.textContent = 'Select an event on the Event tab to see vMix Bridge status.';
    }
    blankTab({
      statusWord: 'Wait',
      label: 'Pick an event',
      detail: 'Select an event on the Event tab.',
      cardValue: 'Pick event',
      cardHint: 'Needs a selected event',
    });
    return;
  }
  if (!vmix) {
    setSvc('vmix', 'skip', 'Checking…');
    if (note) {
      note.hidden = false;
      note.textContent = `Checking vMix Bridge for ${ev?.name || state.eventId}…`;
    }
    blankTab({
      statusWord: '…',
      label: 'Checking…',
      detail: `Looking up ${ev?.name || state.eventId}.`,
      event: ev?.name || state.eventId,
      cardValue: 'Checking…',
      cardHint: 'Polling Railway',
    });
    return;
  }
  if (vmix.reason === 'no-token' || (!state.tokenConfigured && vmix.online !== true)) {
    setSvc('vmix', 'skip', 'Need token');
    if (note) {
      note.hidden = false;
      note.textContent = vmix.message || 'Save an Integration token to check vMix Bridge on Railway.';
    }
    blankTab({
      statusWord: 'Token',
      label: 'Need Integration token',
      detail: 'Save a token on Status to check Railway.',
      event: vmix.eventName || ev?.name || state.eventId,
      cardValue: 'Need token',
      cardHint: 'Save token on Status',
      error: vmix.message || null,
    });
    return;
  }
  if (vmix.error && vmix.online !== true) {
    setSvc('vmix', 'bad', 'Error');
    if (note) {
      note.hidden = false;
      note.textContent = vmix.error;
    }
    blankTab({
      state: 'bad',
      statusWord: 'Error',
      label: 'Could not check vMix Bridge',
      detail: vmix.error,
      event: vmix.eventName || ev?.name || state.eventId,
      cardValue: 'Error',
      cardHint: vmix.error,
      error: vmix.error,
    });
    return;
  }

  const eventLabel = vmix.eventName || ev?.name || state.eventId;
  const age = formatPptAge(vmix.lastSeenAgeMs);
  const lastSeenText = vmix.lastSeen
    ? (() => {
        try {
          return new Date(vmix.lastSeen).toLocaleTimeString();
        } catch {
          return String(vmix.lastSeen);
        }
      })()
    : 'Never';
  const live = vmix.online === true;

  if (live) {
    setSvc('vmix', 'ok', 'Online');
    if (note) {
      note.hidden = false;
      const host = vmix.vmixHost ? ` · ${vmix.vmixHost}` : '';
      note.textContent = `vMix Bridge online · ${eventLabel}${host}`;
    }
  } else {
    setSvc('vmix', 'bad', 'Offline');
    if (note) {
      note.hidden = false;
      note.textContent = `No vMix Bridge online for ${eventLabel} (last ~25s).`;
    }
  }

  const bindingsLine = live
    ? Number(vmix.bindingCount) > 0
      ? `${vmix.bindingCount} source${Number(vmix.bindingCount) === 1 ? '' : 's'}`
      : 'No sources bound'
    : '—';
  const cueLine = live
    ? vmix.cueLabel
      ? String(vmix.cueLabel)
      : vmix.cueItemId != null
        ? `Item ${vmix.cueItemId}`
        : 'Waiting for cue'
    : '—';
  const matchesLine = live
    ? `${Number(vmix.matchOkCount) || 0} ok`
    : '—';

  renderVmixBridgeTab({
    state: live ? 'ok' : 'bad',
    statusWord: live ? 'Online' : 'Offline',
    label: live ? 'vMix DataSource Bridge' : 'vMix Bridge offline',
    detail: live
      ? `Seen ${age}${vmix.vmixOk === false ? ' · vMix API not OK' : ''}`
      : vmix.lastSeen
        ? `Last seen ${age}. Start the vMix DataSource Bridge on the show PC for this event.`
        : 'No bridge heartbeat yet for this event.',
    mode: live ? (vmix.vmixOk ? 'vMix OK' : 'vMix warn') : '—',
    event: eventLabel,
    host: live ? vmix.vmixHost || '—' : '—',
    hostname: live ? vmix.hostname || '—' : '—',
    bindings: bindingsLine,
    cue: cueLine,
    lastSeen: lastSeenText,
    heartbeat: live ? `Fresh · ${age}` : vmix.lastSeen ? `Stale · ${age}` : 'None',
    matches: matchesLine,
    cardValue: live ? 'Online' : 'Offline',
    cardHint: live ? bindingsLine : 'No heartbeat',
    error: !live
      ? 'Start ros-vmix-datasource-bridge on the show PC, pick this event, and press Start.'
      : vmix.lastError
        ? String(vmix.lastError)
        : vmix.vmixOk === false
          ? 'Bridge is online but vMix API reported not OK.'
          : null,
  });
}

async function refreshVmixBridgeStatus() {
  if (!window.kiosk?.vmixBridgeStatus) {
    state.vmixBridge = { online: false, error: 'vMix status not available in this build.' };
    renderVmixBridgeStatus();
    return;
  }
  if (!state.offlineShowRunning || !state.eventId) {
    state.vmixBridge = null;
    renderVmixBridgeStatus();
    return;
  }
  const seq = ++vmixBridgeFetchSeq;
  const askedId = pptStatusEventId();
  try {
    const result = await window.kiosk.vmixBridgeStatus({ eventId: askedId });
    if (seq !== vmixBridgeFetchSeq || pptStatusEventId() !== askedId) return;
    state.vmixBridge = result && typeof result === 'object' ? result : { online: false, error: 'Bad response' };
  } catch (e) {
    if (seq !== vmixBridgeFetchSeq || pptStatusEventId() !== askedId) return;
    state.vmixBridge = {
      online: false,
      error: e instanceof Error ? e.message : 'vMix status failed',
    };
  }
  renderVmixBridgeStatus();
}

function startVmixBridgePoll() {
  stopVmixBridgePoll();
  void refreshVmixBridgeStatus();
  const ms = state.tab === 'vmix' ? 5_000 : 12_000;
  vmixBridgePollTimer = window.setInterval(() => {
    void refreshVmixBridgeStatus();
  }, ms);
}

function stopVmixBridgePoll() {
  if (vmixBridgePollTimer) {
    clearInterval(vmixBridgePollTimer);
    vmixBridgePollTimer = null;
  }
}

function formatAgeMs(ms) {
  if (ms == null || !Number.isFinite(ms)) return 'never';
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.round(m / 60)}h ago`;
}

function renderDisplayClients() {
  const list = $('#grClientList');
  const note = $('#grClientsNote');
  const lead = $('#grClientsLead');
  const pack = state.displayClients;
  const clients = Array.isArray(pack?.clients) ? pack.clients : [];
  const online = clients.filter((c) => c.online || c.status === 'standby' || c.status === 'active');
  const standby = online.filter((c) => c.status === 'standby').length;
  const active = online.filter((c) => c.status === 'active').length;

  if (lead) {
    if (!state.offlineShowRunning) lead.textContent = 'Start Offline Show to see Green Room clients.';
    else if (pack?.reason === 'no-token' || (!state.tokenConfigured && !clients.length)) {
      lead.textContent = 'Save an Integration token to see Green Room clients.';
    } else if (pack?.error) lead.textContent = 'Could not reach Green Room clients.';
    else if (!clients.length) {
      const pref = state.tokenPrefix ? ` (kiosk token ${state.tokenPrefix})` : '';
      lead.textContent = `No Green Room Client app checking in yet${pref} — standby requires the client on the AV PC.`;
    } else {
      lead.textContent = `${online.length} online · ${standby} standby · ${active} active`;
    }
  }

  if (!state.offlineShowRunning) {
    setSvc('gr', 'skip', '—');
  } else if (pack?.error) {
    setSvc('gr', 'bad', 'Error');
  } else if (!state.tokenConfigured && !clients.length) {
    setSvc('gr', 'skip', 'No token');
  } else if (!clients.length) {
    setSvc('gr', 'skip', 'None');
  } else if (online.length) {
    setSvc('gr', 'ok', `${online.length} online`);
  } else {
    setSvc('gr', 'bad', 'Offline');
  }

  if (note) {
    let msg = '';
    if (!state.offlineShowRunning) msg = 'Start Offline Show on Status first.';
    else if (pack?.message) msg = pack.message;
    else if (pack?.error) msg = pack.error;
    else if (!clients.length) {
      msg =
        'No Green Room Client heartbeats on Railway yet. On the AV PC: run the Green Room Client app (tray icon / Start Green Room Client.bat) with an Integration token from this same Admin account, then Settings → Test connection. Standby is cloud check-in (not LAN discovery) — the kiosk will not see a PC that only has a browser open.';
    } else if (!state.eventId) msg = 'Select an event on the Event tab, then Start a standby client.';
    else if (clients.length && !online.length) {
      msg =
        'Clients listed but none have heartbeated in the last ~45s — restart the Green Room Client on that PC if it should still be in standby.';
    }
    note.textContent = msg;
    note.hidden = !msg;
  }

  if (!list) return;
  list.innerHTML = '';
  if (!state.offlineShowRunning || !clients.length) return;

  for (const c of clients) {
    const status = String(c.status || (c.online ? 'standby' : 'offline')).toLowerCase();
    const li = document.createElement('li');
    li.className = 'gr-client-row';
    li.dataset.state = status;
    li.dataset.clientId = c.clientId || '';

    const meta = document.createElement('div');
    meta.className = 'gr-client-meta';
    const name = document.createElement('p');
    name.className = 'gr-client-name';
    // Prefer the name/id set in Green Room Client Settings over the Windows computer name.
    const customName = String(c.name || '').trim();
    const customId = String(c.clientId || '').trim();
    name.textContent = customName || customId || c.hostname || 'Client';
    const sub = document.createElement('p');
    sub.className = 'gr-client-sub';
    const parts = [];
    if (customId) parts.push(`id ${customId}`);
    parts.push(formatAgeMs(c.lastSeenAgeMs));
    if (c.eventId) parts.push(`event ${c.eventId}`);
    if (c.queuedCommand?.action) parts.push(`queued ${c.queuedCommand.action}`);
    if (c.lastError) parts.push(c.lastError);
    sub.textContent = parts.join(' · ');
    meta.append(name, sub);

    const badge = document.createElement('span');
    badge.className = 'gr-client-badge';
    badge.textContent = status;

    const actions = document.createElement('div');
    actions.className = 'gr-client-actions';
    const busy = state.displayClientBusyId === c.clientId;
    const canCommand = Boolean(c.online || status === 'standby' || status === 'active');

    const startBtn = document.createElement('button');
    startBtn.type = 'button';
    startBtn.className = 'primary-btn';
    startBtn.textContent = busy ? '…' : 'Start';
    // Keep Start clickable when online so we can show a clear "pick an event" message
    // (disabled buttons feel like "nothing happens").
    startBtn.disabled = busy || !canCommand || status === 'offline';
    startBtn.title = state.eventId
      ? `Open Green Room for ${selectedEvent()?.name || state.eventId}`
      : 'Select an event on the Event tab, then Start';
    startBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!state.eventId) {
        const note = $('#grClientsNote');
        if (note) {
          note.hidden = false;
          note.textContent = 'Select an event on the Event tab first, then hit Start.';
        }
        window.alert('Select an event on the Event tab first, then hit Start on this Green Room client.');
        return;
      }
      openGrStartModal(c);
    });

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'ghost-btn';
    stopBtn.textContent = 'Standby';
    stopBtn.disabled = busy || !canCommand || status === 'offline' || status === 'standby';
    stopBtn.title = status === 'standby' ? 'Already on standby' : 'Send standby to this PC';
    stopBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void commandDisplayClient(c.clientId, 'stop');
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'ghost-btn gr-client-remove';
    removeBtn.textContent = 'Remove';
    removeBtn.disabled = busy || !c.clientId;
    removeBtn.title =
      'Remove this client from the list. If the PC is still running the Green Room client, it may reappear on the next heartbeat.';
    removeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void removeDisplayClient(c);
    });

    actions.append(startBtn, stopBtn, removeBtn);
    li.append(meta, badge, actions);
    list.appendChild(li);
  }
}

async function refreshDisplayClients() {
  if (!window.kiosk?.listDisplayClients) {
    state.displayClients = { ok: false, clients: [], error: 'Not available in this build.' };
    renderDisplayClients();
    return;
  }
  if (!state.offlineShowRunning) {
    state.displayClients = null;
    renderDisplayClients();
    return;
  }
  const seq = ++displayClientsFetchSeq;
  try {
    const result = await window.kiosk.listDisplayClients({ kind: 'green-room' });
    if (seq !== displayClientsFetchSeq) return;
    state.displayClients =
      result && typeof result === 'object'
        ? result
        : { ok: false, clients: [], error: 'Bad response' };
  } catch (e) {
    if (seq !== displayClientsFetchSeq) return;
    state.displayClients = {
      ok: false,
      clients: [],
      error: e instanceof Error ? e.message : 'Display clients failed',
    };
  }
  renderDisplayClients();
}

function clientDisplays(client) {
  const meta = client?.meta && typeof client.meta === 'object' ? client.meta : null;
  const list = meta?.displays || client?.displays || [];
  return Array.isArray(list) ? list : [];
}

function addDaysYmd(ymd, dayOffset) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + Math.max(0, dayOffset));
  return dt.toISOString().slice(0, 10);
}

function openGrStartModal(client) {
  if (!state.eventId) {
    const note = $('#grClientsNote');
    if (note) {
      note.hidden = false;
      note.textContent = 'Select an event on the Event tab before starting a client.';
    }
    return;
  }
  const ev = selectedEvent();
  const days = Math.max(1, Number(ev?.numberOfDays) || 1);
  state.grStartClientId = String(client?.clientId || '').trim();
  const overlay = $('#grStartOverlay');
  const lead = $('#grStartLead');
  const dayRow = $('#grStartDayRow');
  const daySelect = $('#grStartDay');
  const displaySelect = $('#grStartDisplay');
  const err = $('#grStartError');
  if (err) {
    err.hidden = true;
    err.textContent = '';
  }
  if (lead) {
    lead.textContent = `Start ${client?.name || client?.clientId || client?.hostname || 'client'} on ${ev?.name || state.eventId}.`;
  }
  if (daySelect) {
    daySelect.innerHTML = '';
    for (let d = 1; d <= days; d += 1) {
      const opt = document.createElement('option');
      opt.value = String(d);
      const dateLabel = addDaysYmd(ev?.date, d - 1);
      opt.textContent = dateLabel ? `Day ${d} (${dateLabel})` : `Day ${d}`;
      daySelect.appendChild(opt);
    }
    // Prefer today's date within the event range when possible.
    let pick = 1;
    const today = new Date();
    const todayYmd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    for (let d = 1; d <= days; d += 1) {
      if (addDaysYmd(ev?.date, d - 1) === todayYmd) pick = d;
    }
    daySelect.value = String(pick);
  }
  if (dayRow) dayRow.hidden = days <= 1;
  if (displaySelect) {
    displaySelect.innerHTML = '';
    const displays = clientDisplays(client);
    if (!displays.length) {
      const opt = document.createElement('option');
      opt.value = '0';
      opt.textContent = 'Primary display';
      displaySelect.appendChild(opt);
    } else {
      displays.forEach((d, i) => {
        const opt = document.createElement('option');
        opt.value = String(d.index != null ? d.index : i);
        const label = d.label || d.deviceName || `Display ${i + 1}`;
        const size = d.width && d.height ? ` · ${d.width}×${d.height}` : '';
        opt.textContent = `${label}${d.primary ? ' (primary)' : ''}${size}`;
        displaySelect.appendChild(opt);
      });
    }
  }
  const hint = $('#grStartDisplayHint');
  if (hint) {
    const n = clientDisplays(client).length;
    hint.textContent = n
      ? `${n} display(s) reported by this PC.`
      : 'No displays reported yet — uses primary. Refresh after the client updates.';
  }
  const hours = $('#grStartHours');
  if (hours) hours.value = hours.value || '4';
  const fs = $('#grStartFullscreen');
  if (fs) fs.checked = true;
  if (overlay) {
    overlay.hidden = false;
    overlay.removeAttribute('hidden');
    overlay.style.display = 'grid';
    overlay.style.zIndex = '5000';
  } else {
    window.alert('Start dialog missing — restart the Offline Kiosk.');
  }
}

function closeGrStartModal() {
  const overlay = $('#grStartOverlay');
  if (overlay) {
    overlay.hidden = true;
    overlay.setAttribute('hidden', '');
    overlay.style.display = '';
  }
  state.grStartClientId = '';
}

async function confirmGrStartModal() {
  const id = String(state.grStartClientId || '').trim();
  const err = $('#grStartError');
  if (!id) {
    closeGrStartModal();
    return;
  }
  if (!state.eventId) {
    if (err) {
      err.hidden = false;
      err.textContent = 'Select an event first.';
    }
    return;
  }
  const ev = selectedEvent();
  const hours = Math.min(24, Math.max(2, Number($('#grStartHours')?.value || 4) || 4));
  const day = Math.max(1, Number($('#grStartDay')?.value || 1) || 1);
  const displayIndex = Math.max(0, Number($('#grStartDisplay')?.value || 0) || 0);
  const fullscreen = Boolean($('#grStartFullscreen')?.checked);
  const client =
    (Array.isArray(state.displayClients?.clients) ? state.displayClients.clients : []).find(
      (c) => c.clientId === id
    ) || null;
  const displays = clientDisplays(client);
  const display =
    displays.find((d) => Number(d.index) === displayIndex) || displays[displayIndex] || null;

  closeGrStartModal();
  const note = $('#grClientsNote');
  if (note) {
    note.hidden = false;
    note.textContent = `Sending Start (${hours}h, day ${day}) to ${id}…`;
  }
  await commandDisplayClient(id, 'start', {
    durationHours: hours,
    day,
    eventName: ev?.name || '',
    eventDate: addDaysYmd(ev?.date, day - 1) || ev?.date || '',
    fullscreen,
    displayIndex,
    display,
  });
}

async function commandDisplayClient(clientId, action, extras = {}) {
  const id = String(clientId || '').trim();
  if (!id || !window.kiosk?.commandDisplayClient) return;
  if (action === 'start' && !state.eventId) {
    const note = $('#grClientsNote');
    if (note) {
      note.hidden = false;
      note.textContent = 'Select an event on the Event tab before starting a client.';
    }
    return;
  }
  state.displayClientBusyId = id;
  renderDisplayClients();
  const note = $('#grClientsNote');
  try {
    const result = await window.kiosk.commandDisplayClient({
      clientId: id,
      action,
      eventId:
        action === 'start' || action === 'assign' ? rosDisplayEventId() || state.eventId : undefined,
      page: 'green-room',
      ...extras,
    });
    if (note) {
      if (!result?.ok && result?.error) {
        note.hidden = false;
        note.textContent = result.error;
      } else if (action === 'start') {
        const hrs = extras.durationHours ? ` for ${extras.durationHours}h` : '';
        const day = extras.day && extras.day > 1 ? ` · day ${extras.day}` : '';
        note.hidden = false;
        note.textContent = `Start queued${hrs}${day} — client should open Green Room within ~20s.`;
      } else if (action === 'stop') {
        note.hidden = false;
        note.textContent = 'Standby queued — client will stop opening new Green Room tabs.';
      }
    }
  } catch (e) {
    if (note) {
      note.hidden = false;
      note.textContent = e instanceof Error ? e.message : 'Command failed';
    }
  } finally {
    state.displayClientBusyId = '';
  }
  await refreshDisplayClients();
}

async function removeDisplayClient(client) {
  const id = String(client?.clientId || '').trim();
  if (!id || !window.kiosk?.deleteDisplayClient) return;
  const label =
    String(client?.name || '').trim() ||
    id ||
    String(client?.hostname || '').trim() ||
    'this client';
  if (
    !window.confirm(
      `Remove “${label}” from Green Room clients?\n\nIf that PC is still running the client app, it can show up again after the next heartbeat.`
    )
  ) {
    return;
  }
  state.displayClientBusyId = id;
  renderDisplayClients();
  const note = $('#grClientsNote');
  try {
    const result = await window.kiosk.deleteDisplayClient({ clientId: id });
    if (note) {
      note.hidden = false;
      note.textContent =
        result?.ok === false && result?.error
          ? result.error
          : `Removed “${label}” from the Green Room list.`;
    }
  } catch (e) {
    if (note) {
      note.hidden = false;
      note.textContent = e instanceof Error ? e.message : 'Remove failed';
    }
  } finally {
    state.displayClientBusyId = '';
  }
  await refreshDisplayClients();
}

function startDisplayClientsPoll() {
  stopDisplayClientsPoll();
  void refreshDisplayClients();
  displayClientsPollTimer = window.setInterval(() => {
    void refreshDisplayClients();
  }, state.tab === 'status' ? 8_000 : 20_000);
}

function stopDisplayClientsPoll() {
  if (displayClientsPollTimer) {
    clearInterval(displayClientsPollTimer);
    displayClientsPollTimer = null;
  }
}

function pillState(pill) {
  if (!pill) return { state: 'skip', text: '—' };
  if (pill.skipped) return { state: 'skip', text: pill.reason || 'Skipped' };
  if (pill.ok) return { state: 'ok', text: pill.label || 'OK' };
  return { state: 'bad', text: pill.error || pill.label || 'Down' };
}

function renderConnectivity() {
  const running = state.offlineShowRunning;
  const syncBtn = $('#syncCloudBtn');
  const refreshBtn = $('#refreshConnBtn');
  const modeLan = $('#modeLanBtn');
  const modeCloud = $('#modeCloudBtn');
  const tokenInput = $('#railwayTokenInput');
  const saveTokenBtn = $('#saveTokenBtn');
  const clearTokenBtn = $('#clearTokenBtn');

  if (syncBtn) syncBtn.hidden = !(running && state.cloudConnected);
  if (refreshBtn) refreshBtn.hidden = !running;
  // Token can be entered before Offline Show starts; Cloud mode needs the show.
  [modeLan, modeCloud].forEach((el) => {
    if (el) el.disabled = !running;
  });
  if (tokenInput) tokenInput.disabled = false;
  if (saveTokenBtn) saveTokenBtn.disabled = false;
  if (clearTokenBtn) clearTokenBtn.disabled = !state.tokenConfigured;

  modeLan?.classList.toggle('is-active', running && (state.lanOnly || !state.cloudConnected));
  modeCloud?.classList.toggle('is-active', running && state.cloudConnected);

  setSvc('show', running ? 'ok' : 'bad', running ? 'Running' : 'Off');
  setSvc(
    'mode',
    running ? (state.cloudConnected ? 'ok' : 'skip') : 'skip',
    running ? (state.cloudConnected ? 'Cloud on' : 'LAN only') : '—'
  );

  const c = state.connectivity;
  renderPptBridgeStatus();
  renderVmixBridgeStatus();
  renderDisplayClients();

  if (!running) {
    setSvc('internet', 'skip', '—');
    setSvc('railway', 'skip', '—');
    setSvc('neon', 'skip', '—');
    setSvc('lan', 'skip', '—');
    setSvc(
      'token',
      state.tokenConfigured ? 'ok' : 'bad',
      state.tokenConfigured ? state.tokenPrefix || 'Saved' : 'Missing'
    );
  } else if (!c) {
    setSvc('internet', 'skip', 'Checking…');
    setSvc('railway', 'skip', 'Checking…');
    setSvc('neon', 'skip', 'Checking…');
    setSvc('lan', 'skip', 'Checking…');
    setSvc('token', state.tokenConfigured ? 'ok' : 'bad', state.tokenConfigured ? state.tokenPrefix || 'Set' : 'Missing');
  } else {
    const internet = pillState(c.internet);
    const railway = pillState(c.railway);
    const neon = pillState(c.neon);
    const lan = pillState(c.localLan);
    setSvc('internet', internet.state, internet.text);
    setSvc('railway', railway.state, railway.text);
    setSvc('neon', neon.state, neon.text);
    setSvc('lan', lan.state, lan.text);
    setSvc(
      'token',
      state.tokenConfigured ? 'ok' : state.cloudConnected ? 'bad' : 'skip',
      state.tokenConfigured ? state.tokenPrefix || 'Set' : 'Missing'
    );
  }

  const hero = $('#statusHero');
  const heroLabel = $('#statusHeroLabel');
  const heroDetail = $('#statusHeroDetail');
  const tokenNote = $('#tokenStatusNote');

  if (!running) {
    if (hero) hero.dataset.state = 'off';
    if (heroLabel) heroLabel.textContent = 'Offline Show not started';
    if (heroDetail) {
      heroDetail.textContent = state.tokenConfigured
        ? 'Token saved on this kiosk — it will apply when Offline Show starts. Start the show for Cloud / LAN status.'
        : 'Paste an Integration token below anytime, then Start Offline Show for Cloud / LAN status.';
    }
    if (tokenNote) {
      tokenNote.textContent = state.tokenConfigured
        ? `Token saved locally${state.tokenPrefix ? ` (${state.tokenPrefix})` : ''} — applied when Offline Show starts.`
        : 'Paste ros_itok_… from Admin → Integration tokens (read + control + write), then Save — works before Start.';
    }
    return;
  }

  const cloudOk =
    state.cloudConnected &&
    c?.internet?.ok &&
    c?.railway?.ok &&
    c?.neon?.ok &&
    state.tokenConfigured;

  if (!state.cloudConnected) {
    if (hero) hero.dataset.state = 'lan';
    if (heroLabel) heroLabel.textContent = 'LAN only — local SQLite';
    if (heroDetail) {
      heroDetail.textContent =
        'Not using hosted calendar. Turn Cloud on (needs Integration token) to reach Railway / Neon.';
    }
  } else if (cloudOk) {
    if (hero) hero.dataset.state = 'cloud-ok';
    if (heroLabel) heroLabel.textContent = 'Cloud on — services OK';
    if (heroDetail) {
      heroDetail.textContent = 'Internet, Railway, Neon, and API token look good. Event list can sync from cloud.';
    }
  } else {
    if (hero) hero.dataset.state = 'cloud-bad';
    if (heroLabel) heroLabel.textContent = 'Cloud on — something is down';
    const problems = [];
    if (!state.tokenConfigured) problems.push('API token');
    if (c?.internet && !c.internet.ok && !c.internet.skipped) problems.push('Internet');
    if (c?.railway && !c.railway.ok && !c.railway.skipped) problems.push('Railway');
    if (c?.neon && !c.neon.ok && !c.neon.skipped) problems.push('Neon');
    if (heroDetail) {
      heroDetail.textContent = problems.length
        ? `Check: ${problems.join(', ')}.`
        : 'Cloud mode is on, but connectivity is incomplete. Hit Recheck.';
    }
  }

  if (tokenNote) {
    tokenNote.textContent = state.tokenConfigured
      ? `Token saved${state.tokenPrefix ? ` (${state.tokenPrefix})` : ''}.`
      : 'Paste ros_itok_… from Admin → Integration tokens (read + control + write), then Save.';
  }

  updateConnBar();
}

function remoteWebview() {
  return document.getElementById('remoteWebview');
}

function setRemoteWebviewVisible(on) {
  const host = $('#remoteEmbedHost');
  const wv = remoteWebview();
  if (host) host.classList.toggle('is-live', Boolean(on));
  if (wv) wv.style.visibility = on ? 'visible' : 'hidden';
}

function loadRemoteWebview(url) {
  const wv = remoteWebview();
  if (!wv || !url) return false;
  try {
    if (wv.getAttribute('src') === url) {
      wv.reload?.();
    } else {
      wv.setAttribute('src', url);
    }
    setRemoteWebviewVisible(true);
    return true;
  } catch {
    return false;
  }
}

function clearRemoteWebview() {
  const wv = remoteWebview();
  if (!wv) return;
  try {
    wv.stop?.();
    wv.setAttribute('src', 'about:blank');
  } catch {
    /* ignore */
  }
  setRemoteWebviewVisible(false);
}

function syncRemoteSubtabs() {
  document.querySelectorAll('.remoteop-subtab').forEach((btn) => {
    const active = btn.dataset.remote === state.remoteProvider;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}

function showRemotePicker() {
  $('#remoteopPicker').hidden = false;
  $('#remoteopLive').hidden = true;
}

function showRemoteLive() {
  $('#remoteopPicker').hidden = true;
  $('#remoteopLive').hidden = false;
}

async function resetRemoteChoice() {
  state.remoteProvider = null;
  state.remoteOpen = false;
  clearRemoteWebview();
  if (window.kiosk?.remoteEmbedClose) await window.kiosk.remoteEmbedClose();
  showRemotePicker();
  syncStatus();
}

async function loadRemoteProvider(provider, { force = false } = {}) {
  if (!provider) return;
  if (!force && state.remoteProvider === provider && state.remoteOpen) {
    syncRemoteSubtabs();
    showRemoteLive();
    setRemoteWebviewVisible(true);
    return;
  }

  state.remoteProvider = provider;
  syncRemoteSubtabs();
  showRemoteLive();

  const url = REMOTE_DEFAULTS[provider] || REMOTE_DEFAULTS.vdo;
  // Prefer in-page <webview> (clipped by CSS). IPC stub clears any old BrowserView.
  if (window.kiosk?.remoteEmbedOpen) {
    await window.kiosk.remoteEmbedOpen({ url, provider });
  }
  const ok = loadRemoteWebview(url);
  state.remoteOpen = ok;
  if (!ok) showRemotePicker();
  syncStatus();
}

async function refreshConnectivityOnly({ warm = true } = {}) {
  if (!state.offlineShowRunning) return;
  setEventNote(warm ? 'Rechecking Railway / Neon (TLS warm)…' : 'Refreshing connectivity…');
  let result = null;
  if (window.kiosk?.refreshConnectivity) {
    result = await window.kiosk.refreshConnectivity({ warm });
  } else if (window.kiosk?.getConnectivity) {
    result = await window.kiosk.getConnectivity();
  }
  if (result?.ok && result.connectivity) {
    applyConnectivity({
      connectivity: result.connectivity,
      token: result.connectivity.railwayApiToken,
    });
  }
  const railwayOk = result?.connectivity?.railway?.ok;
  const neonOk = result?.connectivity?.neon?.ok;
  if (railwayOk && neonOk) setEventNote('Railway and Neon look good.');
  else if (railwayOk && !neonOk) setEventNote('Railway up — Neon still waking. Hit Recheck again if needed.');
  else if (result?.ok) setEventNote('Connectivity refreshed — check the pills above.');
  else setEventNote(result?.error || 'Connectivity refresh failed.');
  renderConnectivity();
  void refreshPptBridgeStatus();
  void refreshDisplayClients();
}

async function setTab(tabId) {
  state.tab = tabId;
  document.querySelectorAll('.tab').forEach((tab) => {
    const active = tab.dataset.tab === tabId;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    const active = panel.id === `panel-${tabId}`;
    panel.classList.toggle('is-active', active);
    panel.hidden = !active;
  });

  if (tabId === 'remoteop') {
    if (state.remoteProvider) {
      await loadRemoteProvider(state.remoteProvider, { force: !state.remoteOpen });
    } else {
      showRemotePicker();
      setRemoteWebviewVisible(false);
      if (window.kiosk?.remoteEmbedHide) await window.kiosk.remoteEmbedHide();
    }
  } else if (state.remoteOpen) {
    setRemoteWebviewVisible(false);
    if (window.kiosk?.remoteEmbedHide) await window.kiosk.remoteEmbedHide();
  }

  if (tabId === 'status') {
    if (state.offlineShowRunning) void refreshConnectivityOnly();
    startPerfHealthLoop();
  } else {
    stopPerfHealthLoop();
  }
  if (tabId === 'ppt' || tabId === 'status' || (state.offlineShowRunning && state.eventId)) {
    startPptBridgePoll();
  } else {
    stopPptBridgePoll();
  }
  if (tabId === 'vmix' || tabId === 'status' || (state.offlineShowRunning && state.eventId)) {
    startVmixBridgePoll();
  } else {
    stopVmixBridgePoll();
  }
  if (tabId === 'status' || state.offlineShowRunning) {
    startDisplayClientsPoll();
  } else {
    stopDisplayClientsPoll();
  }
  if (tabId === 'displays') {
    void refreshWebLinkedStatus();
    startWlLivePreviewLoop();
    // Prune leftover engine sources when opening Displays.
    if (state.weblinked?.running) void reconcileWebLinkedOrphans({ quiet: true });
  } else {
    stopWlLivePreviewLoop();
  }
}

function pickDefaultScope() {
  const counts = countByScope();
  if (state.eventScope === 'upcoming' && counts.upcoming === 0 && counts.past > 0) {
    state.eventScope = 'past';
  }
}

function renderEventBrowser() {
  const browser = $('#eventBrowser');
  if (!browser) return;
  browser.hidden = false;
  renderConnectivity();

  const counts = countByScope();
  document.querySelectorAll('.scope-chip').forEach((chip) => {
    const scope = chip.dataset.scope;
    chip.classList.toggle('is-active', scope === state.eventScope);
    if (scope === 'upcoming') chip.textContent = `Upcoming Events (${counts.upcoming})`;
    if (scope === 'past') chip.textContent = `Past Events (${counts.past})`;
  });

  const list = $('#eventList');
  const empty = $('#eventListEmpty');
  const rows = state.offlineShowRunning ? filteredEvents() : [];
  list.innerHTML = '';
  empty.hidden = rows.length > 0;

  if (!state.offlineShowRunning) {
    empty.textContent = 'Start Offline Show on Status, then return here to pick an event.';
  } else if (counts.all === 0) {
    empty.textContent = state.cloudConnected
      ? 'No calendar events from cloud yet. On Status: check token / pills, then Sync from cloud.'
      : 'No events in local SQLite. On Status: turn Cloud on with an Integration token, or add events in Offline Show.';
  } else if (state.eventScope === 'upcoming' && counts.upcoming === 0) {
    empty.textContent = `No upcoming events (${counts.past} past). Switch to Past Events.`;
  } else {
    empty.textContent = 'No events match this search.';
  }

  for (const ev of rows) {
    const tr = document.createElement('tr');
    tr.className = ev.id === state.eventId ? 'is-selected' : '';
    tr.innerHTML = `
      <td class="col-name">${ev.name}</td>
      <td class="col-date">${formatEventDate(ev.date)}</td>
      <td class="col-loc">${ev.location || '—'}</td>
      <td class="col-type">${ev.eventType || '—'}</td>
      <td class="col-tz">${ev.timezone || '—'}</td>
      <td class="col-actions"></td>
    `;
    const actions = tr.querySelector('.col-actions');
    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = `select-event-btn${ev.id === state.eventId ? ' is-selected' : ''}`;
    selectBtn.textContent = ev.id === state.eventId ? 'Selected' : 'Select';
    selectBtn.addEventListener('click', () => {
      state.eventId = ev.id;
      state.pptBridge = null;
      state.vmixBridge = null;
      syncEventChrome();
      renderEventBrowser();
      renderPptBridgeStatus();
      renderVmixBridgeStatus();
      renderDisplayClients();
      startPptBridgePoll();
      startVmixBridgePoll();
      // Re-push armed WebLinked views onto the calendar UUID (fixes 00:00 clocks).
      void rearmArmedDisplaysForEvent();
    });
    actions.appendChild(selectBtn);
    list.appendChild(tr);
  }

  if (state.statusNote) setEventNote(state.statusNote);
}

function syncEventChrome() {
  const ev = selectedEvent();
  $('#headerSub').textContent = ev
    ? ev.name
    : state.offlineShowRunning
      ? state.cloudConnected
        ? 'Cloud on · pick an event'
        : 'LAN only · pick an event'
      : 'No event selected';
  syncPresetDisplayUrls();
  renderDisplays();
}

/** After event select, reload any armed Clock/DSM/Photo/OpLarge onto rosDisplayEventId(). */
async function rearmArmedDisplaysForEvent() {
  if (!window.kiosk?.setOutputArmed || !state.eventId) return;
  if (!state.weblinked?.running) return;
  const armed = state.displays.filter((d) => isDisplayArmed(d.id) && d.preset && d.route !== 'custom');
  if (!armed.length) return;
  let ok = 0;
  for (const row of armed) {
    const url = (row.url || pageUrlForDisplay(row) || '').trim();
    if (!/^https?:\/\//i.test(url)) continue;
    try {
      const result = await window.kiosk.setOutputArmed({
        id: row.id,
        source: wlSourceId(row),
        name: row.name,
        armed: true,
        url,
        force: true,
      });
      if (result?.ok) {
        ok += 1;
        if (getDisplayZoomSteps(row.id) !== 0) {
          window.setTimeout(() => void applyWlPageZoom(row.id, { quiet: true }), 400);
        }
      }
    } catch {
      /* ignore one card */
    }
  }
  if (ok) {
    setDisplayNote(`Reloaded ${ok} WebLinked view(s) for ${selectedEvent()?.name || 'event'}.`);
    void refreshWebLinkedStatus();
  }
}

function renderDisplays() {
  const list = $('#displayList');
  const countEl = $('#displayListCount');
  const addBtn = $('#addDisplayBtn');
  if (!list) return;

  syncPresetDisplayUrls();
  list.innerHTML = '';
  if (countEl) countEl.textContent = `${state.displays.length} / ${MAX_DISPLAYS}`;
  if (addBtn) addBtn.disabled = state.displays.length >= MAX_DISPLAYS;

  state.displays.forEach((row, index) => {
    const ready = row.ready !== false;
    const card = document.createElement('div');
    const isPreview = activePreviewDisplayId() === row.id;
    card.className = `output-card display-card${isDisplayArmed(row.id) ? ' is-armed' : ''}${
      isPreview ? ' is-preview' : ''
    }${ready ? '' : ' is-soon'}`;
    card.setAttribute('role', 'listitem');
    card.dataset.id = row.id;
    card.title = isPreview
      ? 'Selected for live preview — Exit fullscreen targets this source'
      : 'Click to select for live preview control';
    card.addEventListener('click', (e) => {
      if (e.target.closest('button, input, select, a, label')) return;
      void selectDisplayForPreview(row.id);
    });

    const nameEl = document.createElement(row.preset ? 'span' : 'input');
    if (row.preset) {
      nameEl.className = 'display-card-title';
      nameEl.textContent = row.name;
    } else {
      nameEl.className = 'display-card-name';
      nameEl.type = 'text';
      nameEl.maxLength = 64;
      nameEl.value = row.name || `Display ${index + 1}`;
      nameEl.addEventListener('change', () => {
        row.name = nameEl.value.trim().slice(0, 64) || `Display ${index + 1}`;
        saveDisplays();
        renderDisplays();
      });
    }

    const badge = document.createElement('span');
    badge.className = 'badge';
    // Enable is multi-select; Preview/Selected is only which card the live dock follows.
    badge.textContent = !ready
      ? 'Soon'
      : isDisplayArmed(row.id)
        ? isPreview
          ? 'Enabled · Live'
          : 'Enabled'
        : isPreview
          ? 'Selected'
          : 'Disabled';

    const urlInput = document.createElement('input');
    urlInput.className = 'display-card-url';
    urlInput.type = 'url';
    urlInput.autocomplete = 'off';
    urlInput.spellcheck = false;
    const lockedRoute = row.preset && row.route && row.route !== 'custom';
    if (lockedRoute) {
      urlInput.readOnly = true;
      urlInput.value = row.url || (state.eventId ? pageUrlForDisplay(row) : '');
      urlInput.placeholder = state.eventId ? '' : 'Select an event on the Event tab';
    } else {
      urlInput.value = row.url || '';
      urlInput.placeholder = 'https://… or http://127.0.0.1:3004/…';
      urlInput.addEventListener('input', () => {
        row.url = urlInput.value.trim();
        saveDisplays();
      });
      urlInput.addEventListener('change', () => {
        row.url = urlInput.value.trim();
        saveDisplays();
      });
    }

    const desc = document.createElement('span');
    desc.className = 'desc';
    desc.textContent =
      row.desc || 'Preview shows this URL on the live 16:9 WebLinked feed. Settings for outputs.';

    const actions = document.createElement('div');
    actions.className = 'display-card-actions';

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'ghost-btn display-row-btn';
    settingsBtn.textContent = 'Settings';
    settingsBtn.title = `Settings for ${row.name} only (NDI name, outputs, format)`;
    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void openSimpleWlSettings(row.id);
    });

    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = 'primary-btn display-row-btn';
    previewBtn.textContent = 'Preview';
    previewBtn.disabled = !ready;
    previewBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void openDisplayPreview(row.id);
    });

    const pushBtn = document.createElement('button');
    pushBtn.type = 'button';
    pushBtn.className = isDisplayArmed(row.id)
      ? 'ghost-btn display-row-btn'
      : 'primary-btn display-row-btn';
    pushBtn.textContent = isDisplayArmed(row.id) ? 'Disable' : 'Enable';
    pushBtn.title = isDisplayArmed(row.id)
      ? 'Fully disable this card (removes NDI / outputs / WebLinked source)'
      : 'Enable this card (load page + apply NDI / outputs)';
    pushBtn.disabled = !ready;
    pushBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void togglePushWebLinked(row.id);
    });

    const exitFsBtn = document.createElement('button');
    exitFsBtn.type = 'button';
    exitFsBtn.className = 'ghost-btn display-row-btn';
    exitFsBtn.textContent = 'Exit FS';
    exitFsBtn.title =
      'Leave page fullscreen on this WebLinked source (same as Esc / Exit page fullscreen)';
    exitFsBtn.disabled = !ready || !isDisplayArmed(row.id) || !state.weblinked?.running;
    exitFsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void exitWlPageFullscreen(row.id);
    });

    actions.appendChild(settingsBtn);
    actions.appendChild(previewBtn);
    actions.appendChild(pushBtn);
    actions.appendChild(exitFsBtn);

    const screenOn = Boolean(normalizeWlSettings(row.wlSettings, row).outputs?.screen);
    if (screenOn && isDisplayArmed(row.id)) {
      const exitScreenBtn = document.createElement('button');
      exitScreenBtn.type = 'button';
      exitScreenBtn.className = 'ghost-btn display-row-btn';
      exitScreenBtn.textContent = 'Exit Screen';
      exitScreenBtn.title = 'Turn off this card’s fullscreen Screen monitor output';
      exitScreenBtn.disabled = !state.weblinked?.running;
      exitScreenBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void exitWlScreenOutput(row.id);
      });
      actions.appendChild(exitScreenBtn);
    }

    if (!row.preset) {
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'ghost-btn display-row-btn';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void removeDisplayCard(row.id);
      });
      actions.appendChild(removeBtn);
    }

    card.appendChild(nameEl);
    card.appendChild(badge);

    if (row.id === 'timer') {
      const modeWrap = document.createElement('label');
      modeWrap.className = 'display-timer-mode';
      modeWrap.textContent = 'Default ';
      const modeSel = document.createElement('select');
      modeSel.className = 'display-timer-mode-select';
      modeSel.setAttribute('aria-label', 'Stage Timer default display');
      for (const mode of TIMER_MODES) {
        const opt = document.createElement('option');
        opt.value = mode.id;
        opt.textContent = mode.label;
        modeSel.appendChild(opt);
      }
      modeSel.value = normalizeTimerMode(row.timerMode);
      modeSel.addEventListener('change', () => {
        row.timerMode = normalizeTimerMode(modeSel.value);
        row.route = timerModeMeta(row.timerMode).route;
        row.url = pageUrlForDisplay(row);
        saveDisplays();
        renderDisplays();
        setDisplayNote(
          `Stage Timer default → ${timerModeMeta(row.timerMode).label}${
            state.eventId ? '' : ' (select an event to fill the URL)'
          }`
        );
      });
      modeWrap.appendChild(modeSel);
      card.appendChild(modeWrap);
    }

    card.appendChild(urlInput);
    card.appendChild(desc);
    card.appendChild(actions);
    list.appendChild(card);
  });

  syncStatus();
}

function addDisplayRow() {
  if (state.displays.length >= MAX_DISPLAYS) {
    setDisplayNote(`Maximum ${MAX_DISPLAYS} URLs.`);
    return;
  }
  const n = state.displays.filter((d) => !d.preset).length + 1;
  const extra = {
    id: newDisplayId(),
    name: `Extra ${n}`,
    route: 'custom',
    desc: 'Extra URL slot.',
    ready: true,
    preset: false,
    url: '',
  };
  extra.wlSettings = defaultWlSettingsForDisplay(extra);
  state.displays.push(extra);
  saveDisplays();
  renderDisplays();
  setDisplayNote(`Added Extra ${n}.`);
}

const WL_RATE_GROUPS = [
  {
    label: 'PAL',
    rates: [
      { value: 'p25', label: '25p' },
      { value: 'p50', label: '50p' },
      { value: 'i25', label: '50i (25 Hz)' },
    ],
  },
  {
    label: 'NTSC',
    rates: [
      { value: 'p23.98', label: '23.98p' },
      { value: 'p29.97', label: '29.97p' },
      { value: 'p59.94', label: '59.94p' },
      { value: 'i29.97', label: '59.94i (29.97 Hz)' },
    ],
  },
  {
    label: 'Integer',
    rates: [
      { value: 'p24', label: '24p' },
      { value: 'p30', label: '30p' },
      { value: 'p60', label: '60p' },
    ],
  },
];

function closeSimpleWlSettings() {
  const overlay = $('#wlSettingsOverlay');
  if (overlay) overlay.hidden = true;
  state.settingsDisplayId = null;
}

function setWlSettingsNote(text) {
  const el = $('#wlSettingsNote');
  if (el) el.textContent = text || '';
}

function parseWlFormat(text) {
  const m = String(text || '')
    .toLowerCase()
    .match(/^(?:(\d+)x)?(\d+)([pi])([0-9.]+)$/);
  if (!m) return { raster: '1080', rate: 'p50' };
  const width = m[1] ? Number(m[1]) : 0;
  const height = Number(m[2]);
  const rate = m[3] + m[4];
  let raster = '1080';
  if (height === 720) raster = '720';
  else if (height === 1080 && (!width || width === 1920)) raster = '1080';
  else if (height === 2160 && (!width || width === 3840)) raster = '2160';
  return { raster, rate };
}

function fillWlRateSelect(preferred) {
  const raster = $('#wlRasterSelect')?.value || '1080';
  const rateEl = $('#wlRateSelect');
  if (!rateEl) return;
  const skipInterlace = raster === '720' || raster === '2160';
  rateEl.innerHTML = '';
  for (const group of WL_RATE_GROUPS) {
    const rates = group.rates.filter((r) => !skipInterlace || r.value[0] === 'p');
    if (!rates.length) continue;
    const og = document.createElement('optgroup');
    og.label = group.label;
    for (const r of rates) {
      const opt = document.createElement('option');
      opt.value = r.value;
      opt.textContent = r.label;
      og.appendChild(opt);
    }
    rateEl.appendChild(og);
  }
  const values = Array.from(rateEl.options).map((o) => o.value);
  rateEl.value = values.includes(preferred)
    ? preferred
    : values.includes('p50')
      ? 'p50'
      : values[0] || '';
}

function syncWlFormatControls(formatText) {
  const parsed = parseWlFormat(formatText || '1080p50');
  const rasterEl = $('#wlRasterSelect');
  if (rasterEl) rasterEl.value = parsed.raster;
  fillWlRateSelect(parsed.rate);
}

function currentWlFormatSpec() {
  const raster = $('#wlRasterSelect')?.value || '1080';
  const rate = $('#wlRateSelect')?.value || 'p50';
  return `${raster}${rate}`;
}

function renderWlNdiRows(rows) {
  const host = $('#wlNdiList');
  if (!host) return;
  host.innerHTML = '';
  const list = Array.isArray(rows) && rows.length ? rows : [{ name: 'SINOR', alpha: false }];
  for (const row of list) {
    const wrap = document.createElement('div');
    wrap.className = 'wl-ndi-row';
    const input = document.createElement('input');
    input.className = 'wl-settings-input';
    input.type = 'text';
    input.maxLength = 64;
    input.placeholder = 'NDI name';
    input.value = row.name || '';
    input.dataset.ndiName = '1';
    const alphaLabel = document.createElement('label');
    alphaLabel.className = 'wl-ndi-alpha';
    const alpha = document.createElement('input');
    alpha.type = 'checkbox';
    alpha.checked = row.alpha === true;
    alpha.dataset.ndiAlpha = '1';
    alphaLabel.appendChild(alpha);
    alphaLabel.appendChild(document.createTextNode('Alpha'));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'ghost-btn wl-ndi-remove';
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => {
      wrap.remove();
      if (!$('#wlNdiList')?.querySelector('.wl-ndi-row')) {
        renderWlNdiRows([{ name: '', alpha: false }]);
      }
    });
    wrap.appendChild(input);
    wrap.appendChild(alphaLabel);
    wrap.appendChild(remove);
    host.appendChild(wrap);
  }
}

function collectWlNdiRows() {
  const rows = [];
  const seen = new Set();
  for (const wrap of $$('#wlNdiList .wl-ndi-row')) {
    const name = (wrap.querySelector('[data-ndi-name]')?.value || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      name,
      alpha: wrap.querySelector('[data-ndi-alpha]')?.checked === true,
    });
  }
  return rows;
}

function gateWlBackend(id, kind, backends) {
  const el = $(id);
  if (!el) return;
  const ok = !backends.length || backends.includes(kind);
  el.disabled = !ok;
  if (!ok) el.checked = false;
  const label = el.closest('label');
  if (label) label.style.opacity = ok ? '' : '0.45';
}

function syncWlNdiSectionEnabled() {
  const on = Boolean($('#wlOutNdi')?.checked) && !$('#wlOutNdi')?.disabled;
  const section = $('#wlNdiSection');
  if (section) section.classList.toggle('is-disabled', !on);
  const addBtn = $('#wlNdiAddBtn');
  if (addBtn) addBtn.disabled = !on;
  for (const input of $$('#wlNdiList input, #wlNdiList button')) {
    input.disabled = !on;
  }
}

function syncWlScreenSectionEnabled() {
  const on = Boolean($('#wlOutScreen')?.checked) && !$('#wlOutScreen')?.disabled;
  const section = $('#wlScreenSection');
  if (section) section.classList.toggle('is-disabled', !on);
  const sel = $('#wlScreenDisplay');
  if (sel) sel.disabled = !on;
}

function syncWlDeckLinkSectionEnabled() {
  const on = Boolean($('#wlOutDeckLink')?.checked) && !$('#wlOutDeckLink')?.disabled;
  const section = $('#wlDeckLinkSection');
  if (section) section.classList.toggle('is-disabled', !on);
  const device = $('#wlDeckLinkDevice');
  if (device) device.disabled = !on;
  const keying = $('#wlDeckLinkKeying');
  if (keying) keying.disabled = !on;
  const refresh = $('#wlDeckLinkRefreshBtn');
  if (refresh) refresh.disabled = !on;
}

function fillWlScreenDisplayOptions(displays, selectedIndex = 0) {
  const sel = $('#wlScreenDisplay');
  if (!sel) return;
  const list = Array.isArray(displays) && displays.length
    ? displays
    : [{ index: 0, label: 'Display 1' }];
  const want = Number.isFinite(Number(selectedIndex))
    ? Math.max(0, Math.floor(Number(selectedIndex)))
    : 0;
  sel.innerHTML = '';
  for (const d of list) {
    const opt = document.createElement('option');
    opt.value = String(d.index);
    opt.textContent = d.label || `Display ${Number(d.index) + 1}`;
    sel.appendChild(opt);
  }
  const max = list.length - 1;
  sel.value = String(Math.min(want, Math.max(0, max)));
}

function formatWlDeckLinkLabel(device) {
  const name = String(device?.name || `DeckLink ${device?.index ?? 0}`).trim();
  const bits = [];
  if (device?.has_output) bits.push('Output');
  else if (device?.duplex === 'inactive') bits.push('Parked — change Desktop Video profile');
  else if (device?.has_input) bits.push('Capture mapping');
  else bits.push('Parked — no I/O');
  if (device?.has_input && device?.has_output) bits.push('In');
  if (device?.profile) bits.push(String(device.profile));
  else if (device?.duplex && device.duplex !== 'inactive') bits.push(String(device.duplex));
  if (device?.external_key) bits.push('ext key');
  if (device?.internal_key) bits.push('int key');
  return `[${device?.index ?? 0}] ${name}${bits.length ? ` — ${bits.join(', ')}` : ''}`;
}

function updateWlDeckLinkHint() {
  const hint = $('#wlDeckLinkHint');
  if (!hint) return;
  const sel = $('#wlDeckLinkDevice');
  const list = Array.isArray(state.decklinkDevices) ? state.decklinkDevices : [];
  const idx = Number(sel?.value);
  const device = list.find((d) => Number(d.index) === idx);
  const outputs = list.filter((d) => d.has_output).length;
  if (!list.length) {
    hint.textContent =
      'No DeckLink devices found. Install Blackmagic Desktop Video, then start WebLinked and reopen settings.';
    return;
  }
  if (device?.note) {
    hint.textContent = device.note;
    return;
  }
  if (outputs === 0) {
    hint.textContent =
      'No sub-device reports Output yet. For DeckLink 8K Pro: open Blackmagic Desktop Video Setup → pick a profile that activates the SDI ports you need (e.g. 4 sub-devices half duplex) → set those connectors to Playback/Output → Apply → Refresh list. Parked rows cannot output until the profile activates them.';
    return;
  }
  hint.textContent =
    'Pick a row marked Output. Key + fill uses two SDI connectors; Overlay uses the card keyer.';
}

function fillWlDeckLinkDeviceOptions(devices, selectedIndex = 0) {
  const sel = $('#wlDeckLinkDevice');
  if (!sel) return;
  const list = Array.isArray(devices) ? devices : [];
  const want = Number.isFinite(Number(selectedIndex))
    ? Math.max(0, Math.floor(Number(selectedIndex)))
    : 0;
  sel.innerHTML = '';

  if (!list.length) {
    const opt = document.createElement('option');
    opt.value = String(want);
    opt.textContent =
      'No DeckLink devices found (is Desktop Video installed / WebLinked running?)';
    sel.appendChild(opt);
    sel.value = opt.value;
    updateWlDeckLinkHint();
    return;
  }

  let firstOutputIndex = null;
  for (const d of list) {
    const opt = document.createElement('option');
    opt.value = String(d.index);
    opt.textContent = formatWlDeckLinkLabel(d);
    if (d.note) opt.title = String(d.note);
    if (d.has_output && firstOutputIndex == null) {
      firstOutputIndex = Number(d.index);
    }
    sel.appendChild(opt);
  }

  if (list.some((d) => Number(d.index) === want)) {
    sel.value = String(want);
  } else if (firstOutputIndex != null) {
    sel.value = String(firstOutputIndex);
  } else {
    sel.value = String(list[0].index);
  }
  updateWlDeckLinkHint();
}

async function refreshWlDeckLinkDevices() {
  if (!window.kiosk?.weblinkedGetState) return;
  setWlSettingsNote('Refreshing DeckLink list…');
  try {
    const result = await window.kiosk.weblinkedGetState();
    if (!result?.ok) {
      setWlSettingsNote(result?.error || 'Could not refresh DeckLink list');
      return;
    }
    state.decklinkDevices = Array.isArray(result.decklinkDevices) ? result.decklinkDevices : [];
    const selected = Number($('#wlDeckLinkDevice')?.value || 0);
    fillWlDeckLinkDeviceOptions(state.decklinkDevices, selected);
    const outs = state.decklinkDevices.filter((d) => d.has_output).length;
    setWlSettingsNote(
      `SDI list refreshed · ${outs}/${state.decklinkDevices.length} report Output`
    );
  } catch (e) {
    setWlSettingsNote(e instanceof Error ? e.message : 'DeckLink refresh failed');
  }
}

/** Machine-wide NDI Access Manager NIC (not per card). */
async function refreshWlNdiNetworkSelect() {
  const sel = $('#wlNdiNetwork');
  const hint = $('#wlNdiNetworkHint');
  if (!sel) return null;
  if (!window.kiosk?.getNdiNetwork) {
    sel.innerHTML = '<option value="">Auto (NDI Tools not managed here)</option>';
    if (hint) hint.textContent = 'NDI network picker needs the Electron kiosk.';
    return null;
  }
  const status = await window.kiosk.getNdiNetwork();
  const adapters = Array.isArray(status?.adapters) ? status.adapters : [];
  const selected = String(status?.selected || '');
  sel.innerHTML = '';
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = 'Auto (all adapters)';
  sel.appendChild(auto);
  for (const a of adapters) {
    const opt = document.createElement('option');
    opt.value = a.address;
    opt.textContent = a.label || `${a.name} · ${a.address}`;
    sel.appendChild(opt);
  }
  if (selected && adapters.some((a) => a.address === selected)) {
    sel.value = selected;
  } else {
    sel.value = '';
  }
  if (hint) {
    const mode = selected ? `Locked to ${selected}` : 'Auto';
    hint.textContent = `${mode}. Writes NDI Access Manager (%ProgramData%\\NDI). Restart WebLinked after change.`;
  }
  return status;
}

async function applyWlNdiNetworkSelection() {
  if (!window.kiosk?.setNdiNetwork) {
    return { ok: true, skipped: true };
  }
  const sel = $('#wlNdiNetwork');
  const address = sel ? String(sel.value || '').trim() : '';
  return window.kiosk.setNdiNetwork({ address });
}

function collectWlSettingsFromForm() {
  const ndiOn = Boolean($('#wlOutNdi')?.checked);
  return normalizeWlSettings(
    {
      format: currentWlFormatSpec(),
      previewFactor: Number($('#wlPreviewFactor')?.value || 4),
      sharedName: ($('#wlSharedName')?.value || '').trim(),
      screenDisplay: Number($('#wlScreenDisplay')?.value || 0),
      decklinkDevice: Number($('#wlDeckLinkDevice')?.value || 0),
      decklinkKeying: ($('#wlDeckLinkKeying')?.value || '').trim(),
      ndi: ndiOn ? collectWlNdiRows() : [],
      outputs: {
        ndi: ndiOn,
        shared: Boolean($('#wlOutShared')?.checked),
        screen: Boolean($('#wlOutScreen')?.checked),
        decklink: Boolean($('#wlOutDeckLink')?.checked),
        omt: Boolean($('#wlOutOmt')?.checked),
      },
    },
    findDisplay(state.settingsDisplayId) || { id: 'custom', name: 'Display' }
  );
}

function wlSettingsToPayload(settings, row, { save = false } = {}) {
  const s = normalizeWlSettings(settings, row || { id: 'custom', name: 'Display' });
  return {
    source: wlSourceId(row),
    format: s.format,
    previewFactor: s.previewFactor,
    sharedName: s.sharedName,
    screenDisplay: s.screenDisplay,
    decklinkDevice: s.decklinkDevice,
    decklinkKeying: s.decklinkKeying,
    ndi: s.outputs.ndi ? s.ndi : [],
    outputs: {
      preview: true,
      ndi: Boolean(s.outputs.ndi),
      shared: Boolean(s.outputs.shared),
      screen: Boolean(s.outputs.screen),
      decklink: Boolean(s.outputs.decklink),
      omt: Boolean(s.outputs.omt),
    },
    // Persist engine settings only from the Settings Apply button — not on every Preview.
    save: Boolean(save),
  };
}

async function applyDisplayWlSettings(displayId, { quiet = false, save = false } = {}) {
  const row = findDisplay(displayId);
  if (!row || !window.kiosk?.weblinkedApplySimpleSettings) {
    return { ok: false, error: 'WebLinked settings unavailable' };
  }
  const settings = normalizeWlSettings(row.wlSettings, row);
  row.wlSettings = settings;
  const result = await window.kiosk.weblinkedApplySimpleSettings(
    wlSettingsToPayload(settings, row, { save })
  );
  if (!quiet) {
    if (!result?.ok) setDisplayNote(result?.error || `Could not apply settings for ${row.name}.`);
    else setDisplayNote(`Applied ${row.name} output settings.`);
  }
  return result;
}

function fillWlSettingsForm(settings, backends = []) {
  const s = normalizeWlSettings(settings, findDisplay(state.settingsDisplayId) || {});
  const factorSel = $('#wlPreviewFactor');
  if (factorSel) factorSel.value = String(s.previewFactor);
  syncWlFormatControls(s.format);

  const setCheck = (id, on) => {
    const el = $(id);
    if (el) el.checked = Boolean(on);
  };
  setCheck('#wlOutNdi', s.outputs.ndi);
  setCheck('#wlOutShared', s.outputs.shared);
  setCheck('#wlOutScreen', s.outputs.screen);
  setCheck('#wlOutDeckLink', s.outputs.decklink);
  setCheck('#wlOutOmt', s.outputs.omt);

  const sharedName = $('#wlSharedName');
  if (sharedName) sharedName.value = s.sharedName;
  const deckKeying = $('#wlDeckLinkKeying');
  if (deckKeying) deckKeying.value = s.decklinkKeying || '';
  renderWlNdiRows(s.ndi);
  fillWlScreenDisplayOptions(state.systemDisplays || [], s.screenDisplay);
  fillWlDeckLinkDeviceOptions(state.decklinkDevices || [], s.decklinkDevice);

  gateWlBackend('#wlOutNdi', 'ndi', backends);
  gateWlBackend('#wlOutShared', 'shared', backends);
  gateWlBackend('#wlOutScreen', 'screen', backends);
  gateWlBackend('#wlOutDeckLink', 'decklink', backends);
  gateWlBackend('#wlOutOmt', 'omt', backends);
  syncWlNdiSectionEnabled();
  syncWlScreenSectionEnabled();
  syncWlDeckLinkSectionEnabled();
  void refreshWlNdiNetworkSelect();
}

async function openSimpleWlSettings(displayId) {
  const row = findDisplay(displayId);
  if (!row) {
    setDisplayNote('Display card not found.');
    return;
  }
  if (!window.kiosk?.weblinkedGetState) {
    setDisplayNote('Display settings only available in the Electron kiosk.');
    return;
  }

  state.settingsDisplayId = row.id;
  const title = $('#wlSettingsTitle');
  if (title) title.textContent = `${row.name} settings`;
  const lead = $('#wlSettingsLead');
  if (lead) {
    lead.textContent = `Settings for this card only. NDI / Spout / SDI names and outputs do not affect other cards.`;
  }

  setDisplayNote(`Loading settings for ${row.name}…`);
  setWlSettingsNote('Loading…');
  const overlay = $('#wlSettingsOverlay');
  if (overlay) overlay.hidden = false;

  if (window.kiosk?.listSystemDisplays) {
    try {
      const screens = await window.kiosk.listSystemDisplays();
      state.systemDisplays = Array.isArray(screens?.displays) ? screens.displays : [];
    } catch {
      state.systemDisplays = [];
    }
  } else {
    state.systemDisplays = [];
  }

  // Prefill from this card immediately so cards never share another card's form values.
  fillWlSettingsForm(row.wlSettings || defaultWlSettingsForDisplay(row), []);

  const result = await window.kiosk.weblinkedGetState();
  if (!result?.ok) {
    setWlSettingsNote(
      `${result?.error || 'WebLinked offline'} · editing saved card settings only`
    );
    setDisplayNote(`Editing ${row.name} settings (engine offline).`);
    return;
  }

  state.weblinked = {
    ...state.weblinked,
    running: true,
    baseUrl: result.baseUrl || null,
    port: result.baseUrl ? Number(new URL(result.baseUrl).port) || null : null,
  };
  state.decklinkDevices = Array.isArray(result.decklinkDevices) ? result.decklinkDevices : [];
  renderWebLinkedStatus();

  fillWlSettingsForm(row.wlSettings || defaultWlSettingsForDisplay(row), result.compiledBackends || []);

  const created = result.createdSource ? ' · started main source' : '';
  const deckOut = state.decklinkDevices.filter((d) => d.has_output).length;
  const deckNote =
    state.decklinkDevices.length > 0
      ? ` · SDI ${deckOut}/${state.decklinkDevices.length} output-capable`
      : '';
  setWlSettingsNote(`Card · ${row.name} · ${result.baseUrl || ''}${created}${deckNote}`);
  setDisplayNote(`${row.name} settings ready.`);
}

async function applySimpleWlSettings() {
  if (!window.kiosk?.weblinkedApplySimpleSettings) return;
  const row = findDisplay(state.settingsDisplayId);
  if (!row) {
    setWlSettingsNote('No display card selected.');
    return;
  }

  const applyBtn = $('#wlSettingsApplyBtn');
  if (applyBtn) applyBtn.disabled = true;
  setWlSettingsNote(`Saving ${row.name}…`);

  const settings = collectWlSettingsFromForm();
  row.wlSettings = settings;
  saveDisplays();

  const nicResult = await applyWlNdiNetworkSelection();
  if (nicResult && nicResult.ok === false) {
    if (applyBtn) applyBtn.disabled = false;
    setWlSettingsNote(nicResult.error || 'Could not set NDI network adapter.');
    setDisplayNote(nicResult.error || 'NDI network adapter change failed.');
    return;
  }

  // Disabled cards: persist settings only — do not create WebLinked sources / NDI ghosts.
  if (!isDisplayArmed(row.id)) {
    if (applyBtn) applyBtn.disabled = false;
    const nicNote =
      nicResult?.restartedNeeded || nicResult?.mode === 'manual'
        ? ' NDI NIC saved — Restart WebLinked when you Enable.'
        : '';
    const sdiOn = Boolean(settings?.outputs?.decklink);
    setWlSettingsNote(
      `Saved ${row.name} (card disabled — Enable to push ${
        sdiOn ? 'SDI/NDI' : 'outputs'
      }).${nicNote}`
    );
    setDisplayNote(
      sdiOn
        ? `${row.name} SDI settings saved, but the card is not Enabled — click Enable on the display card to start DeckLink output.`
        : `${row.name} settings saved. Enable the card to start NDI/outputs.`
    );
    renderDisplays();
    return;
  }

  // Enabled card: Apply targets this card’s live WebLinked source only.
  let result = await window.kiosk.weblinkedApplySimpleSettings(
    wlSettingsToPayload(settings, row, { save: true })
  );
  if (result?.ok) {
    const notes = Array.isArray(result.notes) ? result.notes.filter(Boolean) : [];
    result.notes = [`Saved ${row.name}`, ...notes];
  }

  // Re-assert URL after output changes so a blank/stale CEF tab is not left
  // advertising NDI with zero frames.
  if (result?.ok && window.kiosk?.setOutputArmed) {
    const url = (row.url || pageUrlForDisplay(row) || '').trim();
    if (/^https?:\/\//i.test(url)) {
      const touched = await window.kiosk.setOutputArmed({
        id: row.id,
        source: wlSourceId(row),
        name: row.name,
        armed: true,
        url,
        force: true,
      });
      if (!touched?.ok) {
        result = {
          ...result,
          warning: touched?.error || 'Outputs saved but URL reload failed',
        };
      }
    }
  }

  if (applyBtn) applyBtn.disabled = false;

  if (!result?.ok) {
    setWlSettingsNote(result?.error || 'Apply failed.');
    setDisplayNote(result?.error || `Could not apply ${row.name} settings.`);
    void refreshWebLinkedStatus();
    return;
  }

  const notes = Array.isArray(result.notes) ? result.notes.filter(Boolean) : [];
  if (nicResult?.selected) notes.push(`NDI NIC · ${nicResult.selected}`);
  else if (nicResult?.ok && !nicResult.skipped) notes.push('NDI NIC · Auto');
  if (nicResult?.restartedNeeded) notes.push('Restart WebLinked for NIC');
  const warn = result.warning ? ` · ${result.warning}` : '';
  setWlSettingsNote((notes.length ? notes.join(' · ') : 'Saved.') + warn);
  const sdiNote = notes.find((n) => /^SDI live/i.test(String(n)));
  setDisplayNote(
    sdiNote
      ? `${row.name}: ${sdiNote}`
      : `${row.name} settings applied (this card’s source only).`
  );
  renderDisplays();
  void refreshWebLinkedStatus();
  void refreshWlNdiNetworkSelect();
}

let wlPreviewBusy = false;
let wlPreviewTimer = null;
let wlPreviewLastSeq = -1;
let wlPreviewPlace = 'dock'; // 'dock' | 'overlay'
let wlInteractive = false;
let wlPendingMove = null;
let wlMoveScheduled = false;
let wlInputWired = false;

function wlPreviewCanvas() {
  return $('#wlLivePreviewCanvas');
}

function wlPreviewContext() {
  const canvas = wlPreviewCanvas();
  return canvas ? canvas.getContext('2d', { alpha: false }) : null;
}

function placeWlLivePreview(where) {
  const canvas = wlPreviewCanvas();
  const dock = $('#wlLivePreviewSlot');
  const overlaySlot = $('#wlPreviewOverlaySlot');
  const overlay = $('#wlPreviewOverlay');
  if (!canvas || !dock || !overlaySlot || !overlay) return;
  wlPreviewPlace = where === 'overlay' ? 'overlay' : 'dock';
  const slot = wlPreviewPlace === 'overlay' ? overlaySlot : dock;
  if (canvas.parentNode !== slot) slot.appendChild(canvas);
  overlay.hidden = wlPreviewPlace !== 'overlay';
  startWlLivePreviewLoop();
}

function setWlLivePreviewMeta(text) {
  const el = $('#wlLivePreviewMeta');
  if (el) el.textContent = text || 'WebLinked output · 16:9';
}

function wlModifiersOf(e) {
  let m = 0;
  if (e.getModifierState && e.getModifierState('CapsLock')) m |= 1 << 0;
  if (e.shiftKey) m |= 1 << 1;
  if (e.ctrlKey) m |= 1 << 2;
  if (e.altKey) m |= 1 << 3;
  if (e.metaKey) m |= 1 << 7;
  if (e.buttons & 1) m |= 1 << 4;
  if (e.buttons & 4) m |= 1 << 5;
  if (e.buttons & 2) m |= 1 << 6;
  return m;
}

function wlEventPosition(e) {
  const canvas = wlPreviewCanvas();
  if (!canvas) return { nx: 0, ny: 0 };
  const box = canvas.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return { nx: 0, ny: 0 };
  // Preview canvas uses object-fit: fill — map directly onto the element box.
  return {
    nx: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
    ny: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)),
  };
}

async function wlSendInput(event) {
  if (!window.kiosk?.weblinkedSendInput) return;
  const source = wlSourceId(activePreviewDisplayId());
  try {
    await window.kiosk.weblinkedSendInput({ ...(event || {}), source: source || undefined });
    // Pull a fresh frame soon after click/key so the dock doesn't feel a beat behind.
    if (event?.type === 'up' || event?.type === 'down' || event?.type === 'key') {
      scheduleWlPreviewSoon();
    }
  } catch {
    /* ignore */
  }
}

/** Leave Element.requestFullscreen on the active WebLinked source (Esc + Escape synth). */
async function exitWlPageFullscreen(displayId = null) {
  const id = displayId || activePreviewDisplayId();
  if (!window.kiosk?.weblinkedSendInput) {
    setDisplayNote('Exit fullscreen only available in the Electron kiosk.');
    return { ok: false };
  }
  if (!state.weblinked?.running) {
    setDisplayNote('Start WebLinked first.');
    return { ok: false };
  }
  if (!id) {
    setDisplayNote('Select a display card (or Preview / Push) first.');
    return { ok: false };
  }
  // Keep the dock preview locked to this source so Esc / Exit FS match what you see.
  if (!displayId) state.previewDisplayId = id;
  const source = wlSourceId(id);
  if (!source) {
    setDisplayNote('No WebLinked source id for the selected display.');
    return { ok: false };
  }
  try {
    // Match WebLinked control page: focus the page, then exit HTML fullscreen.
    // Clock/DSM treat Escape as document.exitFullscreen (not window.close) when FS is on.
    if (!wlInteractive) setWlInteractive(true);
    await window.kiosk.weblinkedSendInput({ type: 'focus', focused: true, source });
    const result = await window.kiosk.weblinkedSendInput({
      type: 'exit_fullscreen',
      source,
    });
    // Belt-and-suspenders: also send a raw Escape key in case CEF IsFullscreen was false.
    await window.kiosk.weblinkedSendInput({
      type: 'key',
      action: 'down',
      key_code: 27,
      character: 0,
      modifiers: 0,
      source,
    });
    await window.kiosk.weblinkedSendInput({
      type: 'key',
      action: 'up',
      key_code: 27,
      character: 0,
      modifiers: 0,
      source,
    });
    const row = findDisplay(id);
    setDisplayNote(
      result?.ok === false
        ? result?.error || 'Could not exit page fullscreen.'
        : `Exited page fullscreen · ${row?.name || source}`
    );
    return result?.ok === false ? result : { ok: true, ...(result || {}) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Exit fullscreen failed';
    setDisplayNote(msg);
    return { ok: false, error: msg };
  }
}

/** Select which armed (or soon-to-load) card the live preview / Exit FS controls. */
async function selectDisplayForPreview(id) {
  const row = findDisplay(id);
  if (!row) return;
  if (row.ready === false) {
    setDisplayNote(`${row.name} is coming soon.`);
    return;
  }
  state.previewDisplayId = row.id;
  syncWlPageZoomButtons();
  renderDisplays();
  if (isDisplayArmed(row.id) && state.weblinked?.running) {
    placeWlLivePreview('dock');
    startWlLivePreviewLoop();
    setDisplayNote(`Live preview control · ${row.name}`);
    void pullWlLivePreviewFrame();
    return;
  }
  setDisplayNote(
    `${row.name} selected for preview — click Preview or Push WL to load it into WebLinked.`
  );
}

function getDisplayZoomSteps(id) {
  return normalizePageZoomSteps(findDisplay(id)?.pageZoomSteps);
}

function setDisplayZoomSteps(id, steps) {
  const row = findDisplay(id);
  if (!row) return 0;
  row.pageZoomSteps = normalizePageZoomSteps(steps);
  saveDisplays();
  return row.pageZoomSteps;
}

function wlPageZoomLabel(steps) {
  const n = normalizePageZoomSteps(steps);
  // Chromium-like ~20% steps from 100%.
  const pct = Math.round(100 * Math.pow(1.2, n));
  return `${pct}%`;
}

function syncWlPageZoomButtons() {
  const id = activePreviewDisplayId();
  const steps = id ? getDisplayZoomSteps(id) : 0;
  const label = wlPageZoomLabel(steps);
  for (const el of [$('#wlPageZoomResetBtn'), $('#wlPageZoomResetBtnPop')]) {
    if (el) {
      el.textContent = label;
      el.title = id
        ? `Browser zoom for ${findDisplay(id)?.name || id} only (Ctrl± / Ctrl+0)`
        : 'Reset browser zoom to 100%';
    }
  }
}

const WL_MOD_CTRL = 1 << 2;
/** Windows VK codes for Chromium Ctrl+/- / Ctrl+0 page zoom. */
const WL_VK_OEM_PLUS = 0xbb;
const WL_VK_OEM_MINUS = 0xbd;
const WL_VK_0 = 0x30;

/**
 * Chromium page zoom on one WebLinked source (CEF Ctrl±), not CSS display scale.
 * Scoped with ?source= so other cards stay untouched.
 */
async function wlSendCtrlKey(source, keyCode) {
  if (!window.kiosk?.weblinkedSendInput) {
    return { ok: false, error: 'Page zoom only available in the Electron kiosk.' };
  }
  try {
    if (!wlInteractive) setWlInteractive(true);
    await window.kiosk.weblinkedSendInput({ type: 'focus', focused: true, source });
    const mods = WL_MOD_CTRL;
    await window.kiosk.weblinkedSendInput({
      type: 'key',
      action: 'down',
      key_code: keyCode,
      character: 0,
      modifiers: mods,
      source,
    });
    await window.kiosk.weblinkedSendInput({
      type: 'key',
      action: 'up',
      key_code: keyCode,
      character: 0,
      modifiers: mods,
      source,
    });
    return { ok: true, source };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Zoom failed' };
  }
}

/** Clear leftover CSS zoom so it cannot stack on top of browser zoom. */
async function clearWlCssZoom(source) {
  if (!window.kiosk?.weblinkedExecuteScript || !source) return;
  const script =
    "(function(){try{document.documentElement.style.zoom='';if(document.body)document.body.style.zoom='';}catch(e){}})();";
  try {
    await window.kiosk.weblinkedExecuteScript({ source, script });
  } catch {
    /* ignore */
  }
}

/**
 * Apply absolute Chromium zoom for one card: Ctrl+0, then ± steps.
 */
async function applyWlPageZoom(id, { quiet = false } = {}) {
  const row = findDisplay(id);
  const source = id ? wlSourceId(id) : '';
  if (!row || !source) return { ok: false, error: 'No display' };
  if (!state.weblinked?.running) {
    if (!quiet) setDisplayNote('Start WebLinked first.');
    return { ok: false, error: 'WebLinked not running' };
  }
  if (!isDisplayArmed(id)) {
    if (!quiet) setDisplayNote(`Enable ${row.name} before zooming.`);
    return { ok: false, error: 'Display disabled' };
  }
  if (!window.kiosk?.weblinkedSendInput) {
    if (!quiet) setDisplayNote('Page zoom only available in the Electron kiosk.');
    return { ok: false, error: 'Bridge unavailable' };
  }

  await clearWlCssZoom(source);

  const steps = getDisplayZoomSteps(id);
  const reset = await wlSendCtrlKey(source, WL_VK_0);
  if (!reset?.ok) {
    if (!quiet) setDisplayNote(reset?.error || `Zoom failed · ${row.name}`);
    return reset || { ok: false };
  }
  const keyCode = steps > 0 ? WL_VK_OEM_PLUS : WL_VK_OEM_MINUS;
  const n = Math.abs(steps);
  for (let i = 0; i < n; i += 1) {
    const step = await wlSendCtrlKey(source, keyCode);
    if (!step?.ok) {
      if (!quiet) setDisplayNote(step?.error || `Zoom failed · ${row.name}`);
      return step || { ok: false };
    }
  }
  return { ok: true, steps, source };
}

/** Zoom the selected WebLinked display page in / out / reset — this card only. */
async function wlPageZoom(delta) {
  const id = activePreviewDisplayId();
  if (!id) {
    setDisplayNote('Select a display card (or Preview / Enable) first.');
    return { ok: false };
  }
  const prev = getDisplayZoomSteps(id);
  const next =
    delta === 0 ? 0 : normalizePageZoomSteps(prev + (delta > 0 ? 1 : -1));
  setDisplayZoomSteps(id, next);
  syncWlPageZoomButtons();
  const result = await applyWlPageZoom(id);
  if (!result?.ok) return result;
  const row = findDisplay(id);
  setDisplayNote(
    delta === 0
      ? `Browser zoom reset · ${row?.name || id}`
      : `Browser zoom ${wlPageZoomLabel(next)} · ${row?.name || id}`
  );
  return { ok: true, steps: next };
}

/** Turn off this card’s Screen (monitor) output — leaves NDI / Shared / URL alone. */
async function exitWlScreenOutput(displayId) {
  const row = findDisplay(displayId);
  if (!row) return { ok: false, error: 'Display not found' };
  if (!state.weblinked?.running) {
    setDisplayNote('Start WebLinked first.');
    return { ok: false };
  }
  if (!window.kiosk?.weblinkedApplySimpleSettings) {
    setDisplayNote('Screen control only available in the Electron kiosk.');
    return { ok: false };
  }
  const settings = normalizeWlSettings(row.wlSettings, row);
  if (!settings.outputs.screen) {
    setDisplayNote(`${row.name} Screen output is already off.`);
    return { ok: true, skipped: true };
  }
  settings.outputs.screen = false;
  row.wlSettings = settings;
  saveDisplays();
  const result = await window.kiosk.weblinkedApplySimpleSettings(
    wlSettingsToPayload(settings, row, { save: false })
  );
  if (!result?.ok) {
    setDisplayNote(result?.error || `Could not exit Screen on ${row.name}.`);
    void refreshWebLinkedStatus();
    return result;
  }
  renderDisplays();
  setDisplayNote(`${row.name} Screen output off (NDI / feed unchanged).`);
  void refreshWebLinkedStatus();
  return result;
}

function flushWlMove() {
  wlMoveScheduled = false;
  if (wlPendingMove) {
    void wlSendInput(wlPendingMove);
    wlPendingMove = null;
  }
}

function setWlInteractive(on) {
  wlInteractive = Boolean(on);
  const canvas = wlPreviewCanvas();
  const dockToggle = $('#wlInteractiveToggle');
  const popToggle = $('#wlInteractiveTogglePop');
  const hint = $('#wlInteractiveHint');
  if (dockToggle) dockToggle.checked = wlInteractive;
  if (popToggle) popToggle.checked = wlInteractive;
  if (canvas) canvas.classList.toggle('is-interactive', wlInteractive);
  if (hint) hint.hidden = !wlInteractive;
  void wlSendInput({ type: 'focus', focused: wlInteractive });
  if (wlInteractive) canvas?.focus();
}

function wireWlPreviewInput() {
  if (wlInputWired) return;
  const canvas = wlPreviewCanvas();
  if (!canvas) return;
  wlInputWired = true;

  canvas.addEventListener('mousemove', (e) => {
    if (!wlInteractive) return;
    wlPendingMove = { type: 'move', ...wlEventPosition(e), modifiers: wlModifiersOf(e) };
    if (!wlMoveScheduled) {
      wlMoveScheduled = true;
      requestAnimationFrame(flushWlMove);
    }
  });
  canvas.addEventListener('mouseleave', (e) => {
    if (!wlInteractive) return;
    void wlSendInput({ type: 'move', ...wlEventPosition(e), leaving: true, modifiers: 0 });
  });
  canvas.addEventListener('mousedown', (e) => {
    if (!wlInteractive) return;
    e.preventDefault();
    canvas.focus();
    void wlSendInput({
      type: 'down',
      ...wlEventPosition(e),
      button: e.button,
      clicks: e.detail || 1,
      modifiers: wlModifiersOf(e),
    });
  });
  canvas.addEventListener('mouseup', (e) => {
    if (!wlInteractive) return;
    e.preventDefault();
    void wlSendInput({
      type: 'up',
      ...wlEventPosition(e),
      button: e.button,
      clicks: e.detail || 1,
      modifiers: wlModifiersOf(e),
    });
  });
  canvas.addEventListener('contextmenu', (e) => {
    if (wlInteractive) e.preventDefault();
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!wlInteractive) return;
      e.preventDefault();
      const scale = e.deltaMode === 1 ? 40 : 1;
      void wlSendInput({
        type: 'wheel',
        ...wlEventPosition(e),
        dx: Math.round(-e.deltaX * scale),
        dy: Math.round(-e.deltaY * scale),
        modifiers: wlModifiersOf(e),
      });
    },
    { passive: false }
  );
  canvas.addEventListener('keydown', (e) => {
    if (!wlInteractive) return;
    e.preventDefault();
    e.stopPropagation();
    // Match WebLinked control page: Esc leaves Element.requestFullscreen
    // (raw Escape alone is not enough in windowless CEF).
    if (e.key === 'Escape') {
      void exitWlPageFullscreen();
      return;
    }
    const modifiers = wlModifiersOf(e);
    const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    const character = printable ? e.key.charCodeAt(0) : 0;
    const vk = e.keyCode || e.which || 0;
    void wlSendInput({ type: 'key', action: 'down', key_code: vk, character: 0, modifiers });
    if (printable) {
      void wlSendInput({ type: 'key', action: 'char', key_code: character, character, modifiers });
    } else if (e.key === 'Enter') {
      void wlSendInput({ type: 'key', action: 'char', key_code: 13, character: 13, modifiers });
    }
  });
  canvas.addEventListener('keyup', (e) => {
    if (!wlInteractive) return;
    e.preventDefault();
    e.stopPropagation();
    const vk = e.keyCode || e.which || 0;
    void wlSendInput({
      type: 'key',
      action: 'up',
      key_code: vk,
      character: 0,
      modifiers: wlModifiersOf(e),
    });
  });
}

let wlPreviewSoonTimer = null;
let wlImageData = null;

function wlPreviewIntervalMs() {
  if (wlInteractive || wlPreviewPlace === 'overlay') return 50;
  return 90;
}

function scheduleWlPreviewSoon() {
  if (wlPreviewSoonTimer) return;
  wlPreviewSoonTimer = window.setTimeout(() => {
    wlPreviewSoonTimer = null;
    void pullWlLivePreviewFrame();
  }, 40);
}

async function pullWlLivePreviewFrame() {
  if (wlPreviewBusy || !window.kiosk?.weblinkedGetPreviewFrame) return;
  if (document.hidden && wlPreviewPlace === 'dock') return;
  const panel = $('#panel-displays');
  if (wlPreviewPlace === 'dock' && panel?.hidden) return;
  // Do not poke the engine while it is stopped — preview must not auto-start WebLinked.
  if (!state.weblinked?.running) {
    setWlLivePreviewMeta('Start WebLinked to see live preview');
    return;
  }

  wlPreviewBusy = true;
  try {
    const previewId = activePreviewDisplayId();
    const source = wlSourceId(previewId);
    const previewRow = findDisplay(previewId);
    const frame = await window.kiosk.weblinkedGetPreviewFrame({
      source: source || undefined,
    });
    if (!frame?.ok) {
      setWlLivePreviewMeta(frame?.error || 'Waiting for WebLinked…');
      return;
    }
    if (frame.sequence === wlPreviewLastSeq) return;
    wlPreviewLastSeq = frame.sequence;

    const canvas = wlPreviewCanvas();
    const ctx = wlPreviewContext();
    if (!canvas || !ctx) return;
    const { width, height } = frame;
    const pixels = frame.rgba || frame.bgra;
    if (!width || !height || !pixels) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      wlImageData = null;
    }

    const bytes =
      pixels instanceof Uint8Array
        ? pixels
        : pixels?.type === 'Buffer' && Array.isArray(pixels.data)
          ? new Uint8Array(pixels.data)
          : new Uint8Array(pixels);
    if (!wlImageData || wlImageData.width !== width || wlImageData.height !== height) {
      wlImageData = ctx.createImageData(width, height);
    }
    // Main process already converts BGRA→RGBA; fall back to swap if older bridge sends bgra.
    if (frame.rgba || frame.pixelFormat === 'rgba') {
      wlImageData.data.set(bytes);
    } else {
      const dst = wlImageData.data;
      const n = width * height * 4;
      for (let i = 0; i < n; i += 4) {
        dst[i] = bytes[i + 2];
        dst[i + 1] = bytes[i + 1];
        dst[i + 2] = bytes[i];
        dst[i + 3] = 255;
      }
    }
    ctx.putImageData(wlImageData, 0, 0);
    const label = previewRow?.name || source || 'source';
    setWlLivePreviewMeta(`${label} · ${width}×${height}`);
  } catch {
    setWlLivePreviewMeta('Preview unavailable');
  } finally {
    wlPreviewBusy = false;
  }
}

function startWlLivePreviewLoop() {
  if (wlPreviewTimer) return;
  // Chained timeout (not setInterval) so a slow frame cannot stack overlapping fetches.
  const tick = () => {
    wlPreviewTimer = window.setTimeout(async () => {
      await pullWlLivePreviewFrame();
      if (wlPreviewTimer != null) tick();
    }, wlPreviewIntervalMs());
  };
  tick();
  void pullWlLivePreviewFrame();
}

function stopWlLivePreviewLoop() {
  if (wlPreviewPlace === 'overlay') return;
  if (wlPreviewTimer) {
    clearTimeout(wlPreviewTimer);
    wlPreviewTimer = null;
  }
  if (wlPreviewSoonTimer) {
    clearTimeout(wlPreviewSoonTimer);
    wlPreviewSoonTimer = null;
  }
}

async function openDisplayPreview(id) {
  const row = findDisplay(id);
  if (!row) return;
  if (row.ready === false) {
    setDisplayNote(`${row.name} is coming soon.`);
    return;
  }
  if (row.preset && row.route !== 'custom' && !state.eventId) {
    setDisplayNote('Choose an event on the Event tab first.');
    return;
  }
  if (!state.weblinked?.running) {
    setDisplayNote('Start WebLinked first, then Preview or Push.');
    return;
  }
  const url = (row.url || pageUrlForDisplay(row) || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    setDisplayNote('Enter a valid http(s) URL before Preview.');
    return;
  }
  if (!window.kiosk?.weblinkedGetPreviewFrame) {
    setDisplayNote('Live preview only available in the Electron kiosk.');
    return;
  }

  // Card already has its own WebLinked source — switch the dock feed only.
  // CEF LoadURL always navigates (even to the same address), so do not re-apply
  // or re-POST /api/url when this pipeline is already up.
  if (isDisplayArmed(row.id)) {
    state.previewDisplayId = row.id;
    syncWlPageZoomButtons();
    renderDisplays();
    await setTab('displays');
    placeWlLivePreview('dock');
    // Touch setUrl with skip-if-same so a changed URL still updates once.
    if (window.kiosk?.setOutputArmed) {
      const touched = await window.kiosk.setOutputArmed({
        id: row.id,
        source: wlSourceId(row),
        name: row.name,
        armed: true,
        url,
      });
      const skipped = touched?.weblinked?.skipped || touched?.skipped;
      setDisplayNote(
        skipped || touched?.ok
          ? `Live preview · ${row.name} (already loaded — no reload)`
          : touched?.error || `Live preview · ${row.name}`
      );
    } else {
      setDisplayNote(`Live preview · ${row.name} (already loaded — no reload)`);
    }
    // Re-assert this card's own zoom (does not touch other sources).
    if (getDisplayZoomSteps(row.id) !== 0) {
      void applyWlPageZoom(row.id, { quiet: true });
    }
    return;
  }

  setDisplayNote(`Loading ${row.name} into live preview…`);
  // Arm first so Status orphan cleanup cannot delete this source mid-load.
  const wasArmed = isDisplayArmed(row.id);
  markDisplayArmed(row.id);
  state.previewDisplayId = row.id;
  const applied = await applyDisplayWlSettings(row.id, { quiet: true, save: false });
  if (!applied?.ok) {
    if (!wasArmed) markDisplayDisarmed(row.id);
    setDisplayNote(applied?.error || `Could not apply ${row.name} output settings.`);
    void refreshWebLinkedStatus();
    return;
  }
  const pushed = window.kiosk?.setOutputArmed
    ? await window.kiosk.setOutputArmed({
        id: row.id,
        source: wlSourceId(row),
        name: row.name,
        armed: true,
        url,
      })
    : { ok: false, error: 'WebLinked bridge not available.' };
  if (!pushed?.ok) {
    if (!wasArmed) markDisplayDisarmed(row.id);
    setDisplayNote(pushed?.error || 'Could not load URL into WebLinked.');
    void refreshWebLinkedStatus();
    return;
  }
  syncWlPageZoomButtons();
  renderDisplays();
  await setTab('displays');
  placeWlLivePreview('dock');
  const skipped = pushed?.weblinked?.skipped || pushed?.skipped;
  setDisplayNote(
    skipped
      ? `Live preview · ${row.name} (already loaded — no reload)`
      : `Live preview · ${row.name} (use Larger to expand)`
  );
  void refreshWebLinkedStatus();
  // Page just loaded — apply this card's saved zoom after a short settle.
  if (getDisplayZoomSteps(row.id) !== 0) {
    window.setTimeout(() => void applyWlPageZoom(row.id, { quiet: true }), 400);
  }
}

async function togglePushWebLinked(id) {
  const row = findDisplay(id);
  if (!row) return;
  if (row.ready === false && !isDisplayArmed(id)) {
    setDisplayNote(`${row.name} is coming soon.`);
    return;
  }

  if (isDisplayArmed(id)) {
    const result = window.kiosk?.setOutputArmed
      ? await window.kiosk.setOutputArmed({
          id,
          source: wlSourceId(id),
          armed: false,
          url: '',
        })
      : { ok: true };
    if (!result?.ok) {
      setDisplayNote(result?.error || 'Could not clear WebLinked.');
      return;
    }
    markDisplayDisarmed(id);
    renderDisplays();
    setDisplayNote(`${row.name} disabled — NDI/outputs removed (other cards unchanged).`);
    void refreshWebLinkedStatus();
    void reconcileWebLinkedOrphans({ quiet: true });
    return;
  }

  if (row.preset && row.route !== 'custom' && !state.eventId) {
    setDisplayNote('Choose an event on the Event tab first.');
    return;
  }
  if (!state.weblinked?.running) {
    setDisplayNote('Start WebLinked first, then Enable.');
    return;
  }
  const url = (row.url || pageUrlForDisplay(row) || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    setDisplayNote('Enter a valid http(s) URL before pushing to WebLinked.');
    return;
  }
  setDisplayNote(`Enabling ${row.name}…`);
  // Arm first so Status orphan cleanup cannot delete this source mid-enable
  // (race when WebLinked already has more pipelines than armed cards).
  markDisplayArmed(row.id);
  state.previewDisplayId = row.id;
  renderDisplays();
  const applied = await applyDisplayWlSettings(row.id, { quiet: true, save: false });
  if (!applied?.ok) {
    markDisplayDisarmed(row.id);
    renderDisplays();
    setDisplayNote(applied?.error || `Could not apply ${row.name} output settings.`);
    void refreshWebLinkedStatus();
    return;
  }
  const result = window.kiosk?.setOutputArmed
    ? await window.kiosk.setOutputArmed({
        id: row.id,
        source: wlSourceId(row),
        name: row.name,
        armed: true,
        url,
        force: true,
      })
    : { ok: false, error: 'WebLinked bridge not available.' };
  if (!result?.ok) {
    markDisplayDisarmed(row.id);
    renderDisplays();
    setDisplayNote(result?.error || 'WebLinked did not accept the URL.');
    void refreshWebLinkedStatus();
    return;
  }
  syncWlPageZoomButtons();
  renderDisplays();
  const armedN = state.armedDisplayIds.length;
  setDisplayNote(
    `${row.name} enabled (${armedN} display${armedN === 1 ? '' : 's'} on). Enable others independently.`
  );
  void refreshWebLinkedStatus();
  if (getDisplayZoomSteps(row.id) !== 0) {
    window.setTimeout(() => void applyWlPageZoom(row.id, { quiet: true }), 400);
  }
}

async function removeDisplayCard(id) {
  const row = findDisplay(id);
  if (row?.preset) {
    setDisplayNote('Preset display cards stay on the board.');
    return;
  }
  if (isDisplayArmed(id)) {
    await togglePushWebLinked(id);
  }
  if (window.kiosk?.closeDisplayPreview) await window.kiosk.closeDisplayPreview({ id });
  state.displays = state.displays.filter((d) => d.id !== id);
  saveDisplays();
  renderDisplays();
  setDisplayNote('Display removed.');
}

let perfHealthTimer = null;
let perfHealthBusy = false;
/** @type {object | null} */
let lastPerfHealth = null;

function setPerfMeter(barId, valueId, percent, label) {
  const bar = $(barId);
  const value = $(valueId);
  const pct = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  if (bar) bar.style.width = `${pct}%`;
  if (value) value.textContent = label;
}

function bumpPerfLevel(current, next) {
  const order = { ok: 0, warn: 1, hot: 2 };
  return (order[next] || 0) > (order[current] || 0) ? next : current;
}

function renderPerfHealth(snap) {
  lastPerfHealth = snap;
  const panel = $('#perfPanel');
  if (!panel) return;

  const armedCount = state.armedDisplayIds.length;
  const remoteOpen = Boolean(state.remoteOpen);
  let level = snap?.level || 'warn';
  const tips = Array.isArray(snap?.tips) ? [...snap.tips] : [];

  if (armedCount >= 6) {
    level = bumpPerfLevel(level, 'hot');
    tips.unshift(`${armedCount} display cards armed — heavy for one machine.`);
  } else if (armedCount >= 4) {
    level = bumpPerfLevel(level, 'warn');
    tips.unshift(`${armedCount} display cards armed.`);
  }
  if (remoteOpen) {
    tips.push('RemoteOp multiview is open in this window.');
  }

  const label =
    !snap?.ok
      ? 'Unavailable'
      : level === 'hot'
        ? 'Overloaded'
        : level === 'warn'
          ? 'Busy'
          : snap.label || 'Healthy';

  panel.dataset.level = level;
  const labelEl = $('#perfLabel');
  const tipEl = $('#perfTip');
  if (labelEl) labelEl.textContent = label;
  if (tipEl) tipEl.textContent = tips.filter(Boolean)[0] || '—';

  const cpu = snap?.host?.cpuPercent;
  const mem = snap?.host?.memPercent;
  setPerfMeter(
    '#perfCpuBar',
    '#perfCpuValue',
    cpu,
    Number.isFinite(cpu) ? `${cpu.toFixed(0)}%` : 'Sampling…'
  );
  setPerfMeter(
    '#perfRamBar',
    '#perfRamValue',
    mem,
    Number.isFinite(mem)
      ? `${mem.toFixed(0)}% · ${snap.host.memUsedLabel} / ${snap.host.memTotalLabel}`
      : '—'
  );

  const wlSources = Number(snap?.weblinked?.sources) || 0;
  const wlEl = $('#perfWl');
  if (wlEl) {
    if (!snap?.ok) wlEl.textContent = '—';
    else if (!snap.weblinked?.running) wlEl.textContent = 'Off';
    else {
      wlEl.textContent = wlSources === 1 ? '1 source' : `${wlSources} sources`;
      if (wlSources > armedCount) {
        wlEl.title = `Engine pipelines: ${(snap.weblinked.sourceIds || []).join(', ') || wlSources}. Only ${armedCount} card(s) Enabled — extras are leftovers.`;
      } else {
        wlEl.title = (snap.weblinked.sourceIds || []).join(', ') || '';
      }
    }
  }

  const armedEl = $('#perfArmed');
  if (armedEl) {
    // RemoteOp is a separate Electron webview — not a WebLinked source count.
    armedEl.textContent = String(armedCount);
    armedEl.title = remoteOpen
      ? `${armedCount} Enabled display card(s); RemoteOp tab is also open (separate from WebLinked).`
      : `${armedCount} Enabled display card(s)`;
  }

  if (snap?.weblinked?.running && wlSources > Math.max(armedCount, 0)) {
    tips.unshift(
      `WebLinked has ${wlSources} pipelines but only ${armedCount} Enabled card(s) — leftover sources still use CPU/NDI.`
    );
    if (tipEl) tipEl.textContent = tips.filter(Boolean)[0] || tipEl.textContent;
  }

  const stackEl = $('#perfStack');
  if (stackEl) {
    const mb = snap?.processes?.relatedMb;
    stackEl.textContent = Number.isFinite(mb) ? `~${mb.toFixed(0)} MB` : '—';
  }

  const showEl = $('#perfShow');
  if (showEl) {
    showEl.textContent = snap?.offlineShow?.running
      ? 'Running'
      : state.offlineShowRunning
        ? 'Running'
        : 'Off';
  }
}

/** Drop WebLinked sources that are not Enabled (ghost NDI / CPU). */
async function reconcileWebLinkedOrphans({ quiet = false } = {}) {
  if (!window.kiosk?.weblinkedRemoveOrphans) return { ok: false, error: 'Unavailable' };
  if (!state.weblinked?.running) return { ok: true, skipped: true, removed: [] };
  // Keep only Enabled cards — Standby/Preview selection must not preserve leftovers.
  const keepIds = [
    ...new Set((state.armedDisplayIds || []).filter(Boolean).map((id) => wlSourceId(id))),
  ];
  try {
    const result = await window.kiosk.weblinkedRemoveOrphans({ keepIds });
    if (!quiet && result?.ok && (result.removed || []).length) {
      setDisplayNote(
        `Removed ${result.removed.length} unused WebLinked source(s): ${result.removed.join(', ')}`
      );
    }
    return result;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Cleanup failed', removed: [] };
  }
}

let orphanCleanupBusy = false;
let lastOrphanCleanupAt = 0;

async function refreshPerfHealth() {
  if (perfHealthBusy || !window.kiosk?.getSystemHealth) return;
  if (state.tab !== 'status') return;
  perfHealthBusy = true;
  try {
    let snap = await window.kiosk.getSystemHealth();
    const wlN = Number(snap?.weblinked?.sources) || 0;
    const armedN = state.armedDisplayIds.length;
    // Auto-prune leftovers when engine has more pipelines than Enabled cards.
    if (
      snap?.weblinked?.running &&
      wlN > armedN &&
      !orphanCleanupBusy &&
      Date.now() - lastOrphanCleanupAt > 20_000
    ) {
      orphanCleanupBusy = true;
      lastOrphanCleanupAt = Date.now();
      try {
        const cleaned = await reconcileWebLinkedOrphans({ quiet: false });
        if (cleaned?.ok && (cleaned.removed || []).length) {
          snap = await window.kiosk.getSystemHealth();
        }
      } finally {
        orphanCleanupBusy = false;
      }
    }
    renderPerfHealth(snap && typeof snap === 'object' ? snap : { ok: false, level: 'warn' });
  } catch (e) {
    renderPerfHealth({
      ok: false,
      level: 'warn',
      label: 'Unavailable',
      tips: [e instanceof Error ? e.message : 'Could not read system load'],
    });
  } finally {
    perfHealthBusy = false;
  }
}

function startPerfHealthLoop() {
  if (perfHealthTimer) return;
  void refreshPerfHealth();
  // Second tick fills in CPU % (needs a delta between samples).
  setTimeout(() => void refreshPerfHealth(), 1200);
  perfHealthTimer = setInterval(() => void refreshPerfHealth(), 4000);
}

function stopPerfHealthLoop() {
  if (perfHealthTimer) {
    clearInterval(perfHealthTimer);
    perfHealthTimer = null;
  }
}

function syncStatus() {
  const ev = selectedEvent();
  const armed = findDisplay(primaryArmedDisplayId());
  const filled = state.displays.filter((d) => (d.url || '').trim()).length;
  if (state.tab === 'status' && lastPerfHealth) renderPerfHealth(lastPerfHealth);

  const eventEl = $('#statusEvent');
  const eventHint = $('#statusEventHint');
  const eventCard = $('#sessionEventCard');
  if (eventEl) eventEl.textContent = ev ? ev.name : 'No event';
  if (eventHint) {
    eventHint.textContent = ev
      ? formatEventDate(ev.date) || 'Selected'
      : state.offlineShowRunning
        ? 'Pick a calendar event'
        : 'Start the show, then pick an event';
  }
  if (eventCard) eventCard.dataset.state = ev ? 'ready' : state.offlineShowRunning ? 'warn' : 'empty';

  const outEl = $('#statusOutputs');
  const outHint = $('#statusOutputsHint');
  const outCard = $('#sessionDisplaysCard');
  const armedCount = state.armedDisplayIds.length;
  const wlOn = Boolean(state.weblinked?.running);
  // Status = what’s actually Enabled — not how many cards have a URL typed in.
  if (outEl) {
    outEl.textContent = armedCount
      ? armedCount === 1
        ? armed?.name || '1 source'
        : `${armedCount} sources`
      : 'None';
  }
  if (outHint) {
    outHint.textContent = armedCount
      ? armedCount === 1
        ? wlOn
          ? 'Enabled on WebLinked'
          : 'Enabled (start WebLinked)'
        : `${armedCount} Enabled · WebLinked ${wlOn ? 'on' : 'off'}`
      : filled
        ? 'No displays Enabled'
        : 'Enable from Displays';
  }
  if (outCard) outCard.dataset.state = armedCount && wlOn ? 'ready' : armedCount ? 'warn' : 'empty';

  const camEl = $('#statusCamera');
  const camHint = $('#statusCameraHint');
  const camCard = $('#sessionRemoteCard');
  const remoteLabel = state.remoteOpen
    ? state.remoteProvider === 'vdo'
      ? 'VDO.Ninja'
      : 'Meshcast'
    : 'Not open';
  if (camEl) camEl.textContent = remoteLabel;
  if (camHint) {
    camHint.textContent = state.remoteOpen ? 'Multiview in this kiosk' : 'Open VDO or Meshcast';
  }
  if (camCard) camCard.dataset.state = state.remoteOpen ? 'ready' : 'empty';

  const startBtn = $('#startShowBtn');
  if (startBtn && !state.busy) {
    startBtn.textContent = state.offlineShowRunning ? 'Stop Offline Show' : 'Start Offline Show';
  }
  const openRosBtn = $('#openOfflineRosBtn');
  if (openRosBtn) {
    openRosBtn.hidden = !state.offlineShowRunning;
    openRosBtn.disabled = state.busy || !state.offlineShowRunning;
  }
  renderConnectivity();
}

function applyEventsResult(result) {
  const prev = state.eventId;
  state.events = Array.isArray(result?.events) ? result.events : [];
  if (prev && state.events.some((e) => e.id === prev)) state.eventId = prev;
  else if (!state.events.some((e) => e.id === state.eventId)) state.eventId = '';

  applyConnectivity(result);
  pickDefaultScope();

  const counts = countByScope();
  const notes = Array.isArray(result?.notes) ? result.notes.filter(Boolean) : [];
  notes.push(
    `${counts.all} event${counts.all === 1 ? '' : 's'} loaded (${counts.upcoming} upcoming · ${counts.past} past).`
  );
  setEventNote(notes.join(' '));
  renderEventBrowser();
  syncEventChrome();
}

async function refreshEventsFromShow() {
  if (!window.kiosk?.listEvents) {
    setEventNote('Offline Show bridge not available.');
    return;
  }

  // Phase 1: paint local SQLite ASAP (no soft Cloud-on, no Railway sync/warm).
  setEventNote('Loading events…');
  let local = null;
  try {
    local = await window.kiosk.listEvents({
      preferCloud: false,
      sync: false,
      warm: false,
      calendarOnly: true,
    });
  } catch (e) {
    local = { ok: false, error: e instanceof Error ? e.message : 'Local list failed' };
  }
  if (local?.ok) {
    applyEventsResult({
      ...local,
      notes: [
        ...(Array.isArray(local.notes) ? local.notes.filter(Boolean) : []),
        local.events?.length
          ? 'Showing local events…'
          : 'No local events yet — syncing from cloud…',
      ],
    });
  }

  // Phase 2: soft Cloud-on (if needed) + calendar-only sync into SQLite, then re-list.
  setEventNote(
    state.tokenConfigured || state.cloudConnected || local?.token?.configured
      ? 'Syncing from cloud…'
      : 'Checking cloud / loading events…'
  );
  const result = await window.kiosk.listEvents({
    preferCloud: true,
    sync: true,
    warm: false,
    calendarOnly: true,
  });
  if (!result?.ok) {
    if (!local?.ok) {
      setEventNote(result?.error || 'Could not load events.');
      state.events = [];
      renderEventBrowser();
      syncEventChrome();
    } else {
      setEventNote(
        `${result?.error || 'Cloud sync failed'} — showing local events.`
      );
    }
    return;
  }
  applyEventsResult(result);
}

async function syncCloudNow({ calendarOnly = false } = {}) {
  if (!window.kiosk?.syncFromCloud) return;
  setEventNote(calendarOnly ? 'Syncing from cloud…' : 'Deep sync from cloud…');
  const result = await window.kiosk.syncFromCloud({ calendarOnly: Boolean(calendarOnly) });
  if (!result?.ok) {
    setEventNote(result?.error || 'Cloud sync failed.');
    return;
  }
  applyEventsResult({
    ...result,
    notes: [
      calendarOnly
        ? 'Cloud calendar sync finished.'
        : 'Manual deep cloud sync finished (calendar + run-of-show).',
    ],
  });
}

let confirmResolver = null;

function askConfirm({ title, message, okLabel = 'Confirm' }) {
  return new Promise((resolve) => {
    const overlay = $('#confirmOverlay');
    const titleEl = $('#confirmTitle');
    const messageEl = $('#confirmMessage');
    const okBtn = $('#confirmOkBtn');
    if (!overlay || !titleEl || !messageEl || !okBtn) {
      resolve(window.confirm(message));
      return;
    }
    confirmResolver = resolve;
    titleEl.textContent = title;
    messageEl.textContent = message;
    okBtn.textContent = okLabel;
    overlay.hidden = false;
  });
}

function closeConfirm(result) {
  const overlay = $('#confirmOverlay');
  if (overlay) overlay.hidden = true;
  const resolve = confirmResolver;
  confirmResolver = null;
  if (resolve) resolve(result);
}

function barPillClass(pill) {
  if (!pill) return 'is-skip';
  if (pill.skipped) return 'is-skip';
  return pill.ok ? 'is-ok' : 'is-bad';
}

function barPillText(label, pill) {
  if (!pill) return label;
  if (pill.skipped) return label;
  if (pill.ok) return label;
  return `${label}!`;
}

function updateConnBar() {
  const modeBtn = $('#connBarModeBtn');
  const pills = $('#connBarPills');
  const host = $('#connBarHost');
  if (host) host.textContent = '127.0.0.1:3004';

  if (!modeBtn) return;

  if (!state.offlineShowRunning) {
    modeBtn.dataset.mode = 'off';
    modeBtn.textContent = 'Not started';
    modeBtn.disabled = true;
    if (pills) {
      pills.innerHTML = ['Internet', 'Railway', 'Neon', 'Local LAN']
        .map((label) => `<span class="conn-bar-pill is-skip">${label}</span>`)
        .join('');
    }
    return;
  }

  modeBtn.disabled = false;
  if (state.cloudConnected) {
    modeBtn.dataset.mode = 'cloud';
    modeBtn.textContent = 'Cloud on';
  } else {
    modeBtn.dataset.mode = 'lan';
    modeBtn.textContent = 'LAN only';
  }

  if (pills) {
    const c = state.connectivity;
    if (!c) {
      pills.innerHTML = ['Internet', 'Railway', 'Neon', 'Local LAN']
        .map((label) => `<span class="conn-bar-pill is-skip">${label}</span>`)
        .join('');
      return;
    }
    const items = [
      ['Internet', c.internet],
      ['Railway', c.railway],
      ['Neon', c.neon],
      ['Local LAN', c.localLan],
    ];
    pills.innerHTML = items
      .map(
        ([label, pill]) =>
          `<span class="conn-bar-pill ${barPillClass(pill)}" title="${
            pill?.error || pill?.reason || pill?.label || label
          }">${barPillText(label, pill)}</span>`
      )
      .join('');
  }
}

async function applyMode(mode) {
  if (!window.kiosk?.setCloudMode) return;
  setEventNote(mode === 'cloud-connected' ? 'Enabling Cloud on…' : 'Switching to LAN only…');
  const result = await window.kiosk.setCloudMode({ mode, soft: true });
  if (!result?.ok) {
    setEventNote(result?.error || 'Could not change mode.');
    renderConnectivity();
    return;
  }
  applyConnectivity({ cloudMode: result.cloudMode });
  updateConnBar();
  if (mode === 'cloud-connected') {
    if (result.cloudMode?.sync?.warning) {
      setEventNote(`Cloud on — warming Railway/Neon (${result.cloudMode.sync.warning})…`);
    } else {
      setEventNote('Cloud on — refreshing Railway / Neon status…');
    }
    // Same warm + apply path as Recheck — do this before sync so pills update immediately.
    await refreshConnectivityOnly({ warm: true });
    // Calendar-only so the Event list updates quickly; use Sync Cloud for deep ROS pull.
    await syncCloudNow({ calendarOnly: true });
    // Sync can take a while; one more non-warm probe so pills match post-sync reality.
    await refreshConnectivityOnly({ warm: false });
  } else {
    await refreshConnectivityOnly({ warm: false });
    await refreshEventsFromShow();
  }
}

async function requestModeChange(mode) {
  if (!state.offlineShowRunning) return;
  const alreadyCloud = state.cloudConnected;
  const alreadyLan = !state.cloudConnected;
  if (mode === 'cloud-connected' && alreadyCloud) return;
  if (mode === 'lan-only' && alreadyLan) return;

  if (mode === 'lan-only') {
    const ok = await askConfirm({
      title: 'Switch to LAN only',
      message:
        'Switch to LAN only? Event list and schedules use the local SQLite copy on this machine. No Railway/Neon reads or writes while LAN only is on.',
      okLabel: 'Switch to LAN only',
    });
    if (!ok) return;
    await applyMode('lan-only');
    return;
  }

  const tokenReady = state.tokenConfigured;
  const ok = await askConfirm({
    title: 'Turn Cloud on',
    message: tokenReady
      ? 'Turn Cloud on? Offline Show will connect to Railway / Neon for hosted calendars, then sync events into this kiosk. This is connect-only (no local show upload).'
      : 'Warning: no Railway Integration token saved yet. Cloud calendar sync may fail until you paste ros_itok_… (read + control + write).\n\nTurn Cloud on anyway?',
    okLabel: 'Turn Cloud on',
  });
  if (!ok) return;
  await applyMode('cloud-connected');
}

async function saveToken() {
  const token = ($('#railwayTokenInput')?.value || '').trim();
  if (!token) {
    setEventNote('Paste an Integration token first.');
    return;
  }
  if (!window.kiosk?.saveRailwayToken) return;
  // Optimistic: show Saved immediately; Railway check runs after (was blocking ~2s).
  const prefixHint = token.length > 12 ? `${token.slice(0, 12)}…` : token;
  setEventNote(`Saving token (${prefixHint})…`);
  const result = await window.kiosk.saveRailwayToken({ token });
  if (!result?.ok) {
    setEventNote(result?.error || 'Token save failed.');
    return;
  }
  if ($('#railwayTokenInput')) $('#railwayTokenInput').value = '';
  applyConnectivity({ token: result.token });
  renderConnectivity();
  if (!state.offlineShowRunning) {
    setEventNote(
      `Token saved${result.token?.prefix ? ` (${result.token.prefix})` : ''} — applies when Offline Show starts.`
    );
    return;
  }
  setEventNote(
    `Token saved${result.token?.prefix ? ` (${result.token.prefix})` : ''}. Turning Cloud on…`
  );
  // Cloud / sync after UI already shows saved — do not block the Save click on probes.
  void (async () => {
    try {
      if (!state.cloudConnected) await applyMode('cloud-connected');
      else {
        await refreshConnectivityOnly({ warm: true });
        await syncCloudNow();
      }
    } catch (e) {
      setEventNote(e instanceof Error ? e.message : 'Cloud follow-up failed after token save.');
    }
  })();
}

async function saveStationLabel() {
  const label = ($('#stationLabelInput')?.value || '').trim();
  if (!window.kiosk?.saveStationLabel) return;
  const result = await window.kiosk.saveStationLabel({ label });
  if (!result?.ok) {
    setEventNote(result?.error || 'Station nickname save failed.');
    return;
  }
  if ($('#stationLabelInput')) $('#stationLabelInput').value = result.station?.label || '';
  const host = result.station?.hostname ? ` · host ${result.station.hostname}` : '';
  setEventNote(
    result.station?.label
      ? `Station nickname saved: ${result.station.label}${host}`
      : `Station nickname cleared${host} — hostname still sent on API calls.`
  );
}

async function loadStationLabelIntoUi() {
  if (!window.kiosk?.getStationLabel) return;
  try {
    const result = await window.kiosk.getStationLabel();
    if (result?.ok && $('#stationLabelInput')) {
      $('#stationLabelInput').value = result.station?.label || '';
    }
  } catch {
    /* ignore */
  }
}

async function clearToken() {
  if (!window.kiosk?.clearRailwayToken) return;
  const ok = await askConfirm({
    title: 'Clear API token',
    message:
      'Remove the Integration token saved on this kiosk? Cloud sync will need a new token. Offline Show stays running.',
    okLabel: 'Clear token',
  });
  if (!ok) return;
  setEventNote('Clearing token…');
  const result = await window.kiosk.clearRailwayToken();
  if (!result?.ok) {
    setEventNote(result?.error || 'Could not clear token.');
    return;
  }
  applyConnectivity({
    token: result.token || {
      configured: false,
      prefix: null,
      kioskSaved: false,
      pending: false,
    },
  });
  setEventNote('API token cleared on this kiosk.');
  renderConnectivity();
}

let sessionActive = false;
let pendingStartAfterSession = false;
let sessionTickTimer = null;

function selectedSessionMode() {
  const checked = document.querySelector('input[name="sessionMode"]:checked');
  return checked ? checked.value : 'testing';
}

function syncSessionModeUi() {
  const hours = $('#sessionLiveHours');
  if (hours) hours.hidden = selectedSessionMode() !== 'live';
}

function applySession(sessionState) {
  sessionActive = !!(sessionState && sessionState.active);
  const pill = $('#sessionPill');
  if (pill) {
    pill.classList.toggle('is-active', sessionActive);
    if (sessionActive) {
      const left = sessionState.remaining || '';
      pill.textContent = left
        ? `${sessionState.label || 'Session'} · ${left}`
        : sessionState.label || 'Session active';
    } else {
      pill.textContent = 'No session';
    }
  }
  const cancel = $('#sessionCancelBtn');
  if (cancel) cancel.hidden = !sessionActive;
  const modal = $('#sessionModal');
  if (modal && sessionActive && !pendingStartAfterSession) modal.hidden = true;
}

function openSessionModal({ force = false, startAfter = false } = {}) {
  const modal = $('#sessionModal');
  if (!modal) return;
  pendingStartAfterSession = !!startAfter;
  const err = $('#sessionModalError');
  if (err) err.textContent = '';
  syncSessionModeUi();
  if (force || !sessionActive || startAfter) modal.hidden = false;
}

function closeSessionModal() {
  pendingStartAfterSession = false;
  const modal = $('#sessionModal');
  if (modal && sessionActive) modal.hidden = true;
}

async function refreshSession() {
  if (!window.kiosk?.getSession) return { active: false };
  const sessionState = await window.kiosk.getSession();
  applySession(sessionState);
  return sessionState;
}

async function confirmKioskSession() {
  if (!window.kiosk?.startSession) return;
  const err = $('#sessionModalError');
  if (err) err.textContent = '';
  const result = await window.kiosk.startSession({
    mode: selectedSessionMode(),
    hours: Number($('#sessionHours')?.value || 4),
  });
  if (!result?.ok) {
    if (err) err.textContent = result?.error || 'Could not start session';
    return;
  }
  applySession(result);
  const shouldStart = pendingStartAfterSession;
  pendingStartAfterSession = false;
  const modal = $('#sessionModal');
  if (modal) modal.hidden = true;
  setEventNote(result.label || 'Session started');
  if (shouldStart) await connectOfflineShow();
}

async function connectOfflineShow() {
  if (!window.kiosk?.startOfflineShow) {
    setEventNote('Start Offline Show is only available in the Electron kiosk.');
    return;
  }
  if (!sessionActive) {
    openSessionModal({ force: true, startAfter: true });
    return;
  }
  state.busy = true;
  const btn = $('#startShowBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Starting…';
  }
  setEventNote('Starting Offline Show on :3004…');
  try {
    const result = await window.kiosk.startOfflineShow();
    if (!result?.ok) {
      state.offlineShowRunning = false;
      setEventNote(result?.error || 'Failed to start Offline Show.');
      if (/session/i.test(String(result?.error || ''))) {
        openSessionModal({ force: true, startAfter: true });
      }
      return;
    }
    state.offlineShowRunning = true;
    // Paint Cloud mode + probe pills immediately from Start (before slower event sync).
    applyConnectivity({
      connectivity: result.connectivity || undefined,
      cloudMode: result.cloudMode,
      token: result.token,
    });
    // Start bridge / Green Room polls before event sync so Status is live while list loads.
    startPptBridgePoll();
    startVmixBridgePoll();
    startDisplayClientsPoll();
    setEventNote(
      result.alreadyRunning
        ? 'Offline Show already running — loading local events…'
        : result.tokenApplied
          ? 'Offline Show started — applied saved API token / loading events…'
          : 'Offline Show started — loading local events…'
    );
    await refreshEventsFromShow();
    // Belt-and-suspenders: if prepareEvents left us LAN-only but a token exists, force Cloud.
    if (!state.cloudConnected && state.tokenConfigured && window.kiosk?.setCloudMode) {
      setEventNote('Token present — turning Cloud on…');
      await applyMode('cloud-connected');
    } else {
      // Same path as Recheck — warm result must land in UI state without a manual click.
      await refreshConnectivityOnly({ warm: Boolean(state.cloudConnected) });
    }
  } finally {
    state.busy = false;
    if (btn) btn.disabled = false;
    syncStatus();
  }
}

async function disconnectOfflineShow() {
  state.busy = true;
  const btn = $('#startShowBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Stopping…';
  }
  try {
    if (window.kiosk?.stopOfflineShow) {
      const stop = await window.kiosk.stopOfflineShow();
      if (stop?.stopped) setEventNote('Stopped Offline Show (started by this kiosk).');
      else setEventNote(stop?.note || 'Disconnected. Offline Show left running.');
    } else {
      setEventNote('Disconnected.');
    }
    state.offlineShowRunning = false;
    state.events = [];
    state.eventId = '';
    state.connectivity = null;
    state.pptBridge = null;
    state.vmixBridge = null;
    state.displayClients = null;
    stopPptBridgePoll();
    stopVmixBridgePoll();
    stopDisplayClientsPoll();
    renderEventBrowser();
    syncEventChrome();
    renderPptBridgeStatus();
    renderVmixBridgeStatus();
    renderDisplayClients();
  } finally {
    state.busy = false;
    if (btn) btn.disabled = false;
    syncStatus();
  }
}

async function toggleOfflineShow() {
  if (state.busy) return;
  if (state.offlineShowRunning) await disconnectOfflineShow();
  else await connectOfflineShow();
}

async function openOfflineRosInBrowser() {
  if (!state.offlineShowRunning) {
    setEventNote('Start Offline Show first, then Open Offline ROS.');
    return;
  }
  if (!window.kiosk?.openOfflineShowUi) {
    setEventNote('Open Offline ROS is only available in the Electron kiosk.');
    return;
  }
  const result = await window.kiosk.openOfflineShowUi({ path: '/' });
  if (!result?.ok) {
    setEventNote(result?.error || 'Could not open Offline Show in the browser.');
    return;
  }
  setEventNote(
    `Opened Offline ROS in your browser (${result.url || 'http://127.0.0.1:3004'}). Pick an event → Run of Show.`
  );
}

async function bootstrap() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => void setTab(tab.dataset.tab));
  });

  document.querySelectorAll('.remoteop-subtab').forEach((btn) => {
    btn.addEventListener('click', () => void loadRemoteProvider(btn.dataset.remote, { force: true }));
  });

  $('#pickVdoBtn')?.addEventListener('click', () => void loadRemoteProvider('vdo', { force: true }));
  $('#pickMeshcastBtn')?.addEventListener('click', () => void loadRemoteProvider('meshcast', { force: true }));
  $('#remoteopChangeBtn')?.addEventListener('click', () => void resetRemoteChoice());

  document.querySelectorAll('.scope-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.eventScope = chip.dataset.scope;
      renderEventBrowser();
    });
  });

  $('#eventSearch')?.addEventListener('input', (e) => {
    state.eventSearch = e.target.value;
    renderEventBrowser();
  });

  document.querySelectorAll('.session-card[data-goto]').forEach((card) => {
    card.addEventListener('click', () => void setTab(card.dataset.goto));
  });

  $('#startShowBtn')?.addEventListener('click', () => void toggleOfflineShow());
  $('#openOfflineRosBtn')?.addEventListener('click', () => void openOfflineRosInBrowser());
  $('#sessionBtn')?.addEventListener('click', () => openSessionModal({ force: true }));
  $('#sessionStartBtn')?.addEventListener('click', () => void confirmKioskSession());
  $('#sessionCancelBtn')?.addEventListener('click', () => closeSessionModal());
  document.querySelectorAll('input[name="sessionMode"]').forEach((input) => {
    input.addEventListener('change', syncSessionModeUi);
  });
  if (window.kiosk?.onSession) {
    window.kiosk.onSession((sessionState) => {
      applySession(sessionState);
      if (sessionState?.ended) {
        state.offlineShowRunning = false;
        state.events = [];
        state.eventId = '';
        renderEventBrowser();
        syncEventChrome();
        syncStatus();
        setEventNote(sessionState.reason || 'Session ended — Offline Show stopped');
        openSessionModal({ force: true });
      }
    });
  }
  void refreshSession().then((sessionState) => {
    if (!sessionState?.active) openSessionModal({ force: true });
    if (sessionTickTimer) clearInterval(sessionTickTimer);
    sessionTickTimer = setInterval(() => {
      if (sessionActive) void refreshSession();
    }, 30_000);
  });
  $('#startWebLinkedBtn')?.addEventListener('click', () => void startWebLinkedEngine());
  $('#stopWebLinkedBtn')?.addEventListener('click', () => void stopWebLinkedEngine());
  $('#refreshWebLinkedBtn')?.addEventListener('click', () => void refreshWebLinkedStatus());
  $('#viewWebLinkedLogBtn')?.addEventListener('click', () => void openWebLinkedLogViewer());
  $('#copyWebLinkedLogBtn')?.addEventListener('click', () => void copyWebLinkedDiagnostics());
  $('#wlLogCloseBtn')?.addEventListener('click', () => closeWebLinkedLogViewer());
  $('#wlLogRefreshBtn')?.addEventListener('click', () => void fillWebLinkedLogViewer());
  $('#wlLogCopyBtn')?.addEventListener('click', async () => {
    const text = wlLogCacheText || formatWebLinkedDiagnosticsText(await fetchWebLinkedDiagnostics());
    try {
      await navigator.clipboard.writeText(text);
      setDisplayNote('WebLinked log copied.');
    } catch {
      setDisplayNote('Could not copy — select text in the log viewer instead.');
    }
  });
  $('#wlLogOverlay')?.addEventListener('click', (e) => {
    if (e.target?.id === 'wlLogOverlay') closeWebLinkedLogViewer();
  });
  $('#refreshPptBtn')?.addEventListener('click', () => void refreshPptBridgeStatus());
  $('#refreshVmixBtn')?.addEventListener('click', () => void refreshVmixBridgeStatus());
  $('#refreshGrClientsBtn')?.addEventListener('click', () => void refreshDisplayClients());
  $('#grStartCancelBtn')?.addEventListener('click', () => closeGrStartModal());
  $('#grStartConfirmBtn')?.addEventListener('click', () => void confirmGrStartModal());
  $('#grStartOverlay')?.addEventListener('click', (e) => {
    if (e.target?.id === 'grStartOverlay') closeGrStartModal();
  });
  $('#wlSettingsCancelBtn')?.addEventListener('click', () => closeSimpleWlSettings());
  $('#wlSettingsApplyBtn')?.addEventListener('click', () => void applySimpleWlSettings());
  $('#wlSettingsOverlay')?.addEventListener('click', (e) => {
    if (e.target === $('#wlSettingsOverlay')) closeSimpleWlSettings();
  });
  $('#wlOutNdi')?.addEventListener('change', () => syncWlNdiSectionEnabled());
  $('#wlOutScreen')?.addEventListener('change', () => syncWlScreenSectionEnabled());
  $('#wlOutDeckLink')?.addEventListener('change', () => syncWlDeckLinkSectionEnabled());
  $('#wlDeckLinkDevice')?.addEventListener('change', () => updateWlDeckLinkHint());
  $('#wlDeckLinkRefreshBtn')?.addEventListener('click', () => void refreshWlDeckLinkDevices());
  $('#wlRasterSelect')?.addEventListener('change', () => {
    fillWlRateSelect($('#wlRateSelect')?.value || 'p50');
  });
  $('#wlNdiAddBtn')?.addEventListener('click', () => {
    const existing = collectWlNdiRows();
    existing.push({ name: '', alpha: false });
    renderWlNdiRows(existing);
    syncWlNdiSectionEnabled();
    const last = $('#wlNdiList')?.querySelector('.wl-ndi-row:last-child input[data-ndi-name]');
    last?.focus();
  });
  fillWlRateSelect('p50');
  wireWlPreviewInput();
  $('#wlInteractiveToggle')?.addEventListener('change', (e) => {
    setWlInteractive(Boolean(e.target.checked));
  });
  $('#wlInteractiveTogglePop')?.addEventListener('change', (e) => {
    setWlInteractive(Boolean(e.target.checked));
  });
  $('#wlLivePreviewLargerBtn')?.addEventListener('click', () => {
    setWlInteractive(true);
    placeWlLivePreview('overlay');
  });
  $('#wlPageZoomOutBtn')?.addEventListener('click', () => void wlPageZoom(-1));
  $('#wlPageZoomInBtn')?.addEventListener('click', () => void wlPageZoom(1));
  $('#wlPageZoomResetBtn')?.addEventListener('click', () => void wlPageZoom(0));
  $('#wlPageZoomOutBtnPop')?.addEventListener('click', () => void wlPageZoom(-1));
  $('#wlPageZoomInBtnPop')?.addEventListener('click', () => void wlPageZoom(1));
  $('#wlPageZoomResetBtnPop')?.addEventListener('click', () => void wlPageZoom(0));
  syncWlPageZoomButtons();
  $('#wlExitPageFullscreenBtn')?.addEventListener('click', () => void exitWlPageFullscreen());
  $('#wlExitPageFullscreenBtnPop')?.addEventListener('click', () => void exitWlPageFullscreen());
  $('#wlPreviewOverlayCloseBtn')?.addEventListener('click', () => placeWlLivePreview('dock'));
  $('#shutdownKioskBtn')?.addEventListener('click', () => {
    void (async () => {
      const ok = await askConfirm({
        title: 'Shutdown Offline Kiosk?',
        message:
          'Stops WebLinked and Offline Show, then quits so the install folder is not locked.',
        okLabel: 'Shutdown',
      });
      if (!ok) return;
      if (!window.kiosk?.shutdownKiosk) {
        window.close();
        return;
      }
      try {
        await window.kiosk.shutdownKiosk({ reason: 'operator-shutdown' });
      } catch {
        window.close();
      }
    })();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (wlInteractive && document.activeElement === wlPreviewCanvas()) return;
    const settings = $('#wlSettingsOverlay');
    if (settings && !settings.hidden) {
      closeSimpleWlSettings();
      return;
    }
    const previewOverlay = $('#wlPreviewOverlay');
    if (previewOverlay && !previewOverlay.hidden) {
      // Prefer leaving page fullscreen over closing the enlarged preview.
      if (state.weblinked?.running && activePreviewDisplayId()) {
        void exitWlPageFullscreen();
        return;
      }
      placeWlLivePreview('dock');
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.tab === 'displays') startWlLivePreviewLoop();
  });
  $('#addDisplayBtn')?.addEventListener('click', () => addDisplayRow());
  $('#refreshEventsBtn')?.addEventListener('click', () => void refreshEventsFromShow());
  $('#refreshConnBtn')?.addEventListener('click', () => void refreshConnectivityOnly());
  $('#cloudDiagBtn')?.addEventListener('click', () => void runCloudDiagnosticsUi());
  $('#copyCloudDiagBtn')?.addEventListener('click', () => void copyCloudDiagnosticsReport());
  $('#openDevToolsBtn')?.addEventListener('click', () => void openKioskDevTools());
  $('#openLogsBtn')?.addEventListener('click', () => void openKioskLogsFolder());
  $('#refreshPerfBtn')?.addEventListener('click', () => void refreshPerfHealth());
  $('#cleanWlOrphansBtn')?.addEventListener('click', () => {
    void (async () => {
      const result = await reconcileWebLinkedOrphans({ quiet: false });
      if (result?.ok && !(result.removed || []).length) {
        setDisplayNote(
          result.skipped
            ? 'WebLinked is off — nothing to clean.'
            : 'No unused WebLinked sources (engine matches Enabled cards).'
        );
      }
      void refreshPerfHealth();
      void refreshWebLinkedStatus();
    })();
  });
  $('#syncCloudBtn')?.addEventListener('click', () => void syncCloudNow({ calendarOnly: false }));
  $('#modeLanBtn')?.addEventListener('click', () => void requestModeChange('lan-only'));
  $('#modeCloudBtn')?.addEventListener('click', () => void requestModeChange('cloud-connected'));
  $('#connBarModeBtn')?.addEventListener('click', () => {
    if (!state.offlineShowRunning) return;
    void requestModeChange(state.cloudConnected ? 'lan-only' : 'cloud-connected');
  });
  $('#saveTokenBtn')?.addEventListener('click', () => void saveToken());
  $('#clearTokenBtn')?.addEventListener('click', () => void clearToken());
  $('#saveStationLabelBtn')?.addEventListener('click', () => void saveStationLabel());
  void loadStationLabelIntoUi();
  $('#confirmCancelBtn')?.addEventListener('click', () => closeConfirm(false));
  $('#confirmOkBtn')?.addEventListener('click', () => closeConfirm(true));
  $('#confirmOverlay')?.addEventListener('click', (e) => {
    if (e.target === $('#confirmOverlay')) closeConfirm(false);
  });
  updateConnBar();

  showRemotePicker();
  renderEventBrowser();
  syncEventChrome();
  renderWebLinkedStatus();
  void setTab('status');

  try {
    const data = window.kiosk ? await window.kiosk.getBootstrap() : null;
    if ($('#footerMeta')) {
      $('#footerMeta').textContent = data?.version || 'V5';
    }
    if (data?.token) {
      applyConnectivity({ token: data.token });
    }
    void refreshWebLinkedStatus();
    if (data?.offlineShowRunning) {
      state.offlineShowRunning = true;
      startPptBridgePoll();
      startVmixBridgePoll();
      startDisplayClientsPoll();
      setEventNote('Offline Show already running — loading local events…');
      await refreshEventsFromShow();
      await refreshConnectivityOnly({ warm: Boolean(state.cloudConnected) });
    } else {
      renderConnectivity();
    }
  } catch {
    /* ignore */
  }
}

void bootstrap();

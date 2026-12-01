'use strict';

/**
 * NDI preferred NIC for WebLinked (and all NDI apps on this PC).
 * Writes Access Manager config: %ProgramData%/NDI/ndi-config.v1.json
 * adapters.allowed = [ "x.x.x.x" ] — see Vizrt NIC Selection docs.
 * Changes apply the next time WebLinked / NDI starts.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const NDI_CONFIG_PATH =
  process.platform === 'win32'
    ? path.join(process.env.ProgramData || 'C:\\ProgramData', 'NDI', 'ndi-config.v1.json')
    : path.join(os.homedir(), '.ndi', 'ndi-config.v1.json');

function listAdapters() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const name of Object.keys(nets || {})) {
    for (const net of nets[name] || []) {
      const family = net.family;
      const isV4 = family === 'IPv4' || family === 4;
      if (!isV4 || net.internal) continue;
      out.push({
        name,
        address: net.address,
        netmask: net.netmask || '',
        mac: net.mac || '',
        label: `${name} · ${net.address}`,
      });
    }
  }
  out.sort((a, b) => String(a.label).localeCompare(String(b.label)));
  return out;
}

function readRawConfig() {
  try {
    if (!fs.existsSync(NDI_CONFIG_PATH)) {
      return { ndi: { groups: { send: 'Public,', recv: 'Public,' } } };
    }
    const raw = fs.readFileSync(NDI_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ndi: {} };
    }
    if (!parsed.ndi || typeof parsed.ndi !== 'object') {
      parsed.ndi = {};
    }
    return parsed;
  } catch {
    return { ndi: { groups: { send: 'Public,', recv: 'Public,' } } };
  }
}

function parseAllowedIps(config) {
  const allowed = config?.ndi?.adapters?.allowed;
  if (!Array.isArray(allowed) || allowed.length === 0) return [];
  const ips = [];
  for (const entry of allowed) {
    for (const part of String(entry || '').split(',')) {
      const ip = part.trim();
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) ips.push(ip);
    }
  }
  return [...new Set(ips)];
}

function getNdiNetworkStatus() {
  const adapters = listAdapters();
  const config = readRawConfig();
  const allowed = parseAllowedIps(config);
  const selected =
    allowed.find((ip) => adapters.some((a) => a.address === ip)) || allowed[0] || '';
  return {
    ok: true,
    configPath: NDI_CONFIG_PATH,
    adapters,
    allowed,
    selected: selected || '',
    mode: selected ? 'manual' : 'auto',
    groups: {
      send: String(config?.ndi?.groups?.send || 'Public,'),
      recv: String(config?.ndi?.groups?.recv || 'Public,'),
    },
  };
}

/**
 * @param {{ address?: string }} payload empty/ falsy address = Auto (clear adapters.allowed)
 */
function setNdiNetwork(payload = {}) {
  const address = String(payload.address || '').trim();
  const adapters = listAdapters();
  if (address && !adapters.some((a) => a.address === address)) {
    return {
      ok: false,
      error: `NIC ${address} is not on this PC right now`,
      ...getNdiNetworkStatus(),
    };
  }

  const config = readRawConfig();
  if (!config.ndi) config.ndi = {};
  if (!config.ndi.groups) {
    config.ndi.groups = { send: 'Public,', recv: 'Public,' };
  }
  if (!config.ndi.adapters || typeof config.ndi.adapters !== 'object') {
    config.ndi.adapters = {};
  }

  if (!address) {
    config.ndi.adapters.allowed = [];
  } else {
    // Vizrt examples use a single comma-joined string entry inside the array.
    config.ndi.adapters.allowed = [`${address},`];
  }

  try {
    const dir = path.dirname(NDI_CONFIG_PATH);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(NDI_CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof Error
          ? e.message
          : 'Could not write NDI config (try running the kiosk as admin once)',
      configPath: NDI_CONFIG_PATH,
    };
  }

  return {
    ok: true,
    restartedNeeded: true,
    note: 'Restart WebLinked so NDI picks up the NIC',
    ...getNdiNetworkStatus(),
  };
}

/** Apply current selection before spawning WebLinked (no-op if auto). */
function ensureNdiNetworkBeforeLaunch() {
  try {
    return getNdiNetworkStatus();
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'NDI network status failed',
    };
  }
}

module.exports = {
  NDI_CONFIG_PATH,
  listAdapters,
  getNdiNetworkStatus,
  setNdiNetwork,
  ensureNdiNetworkBeforeLaunch,
};

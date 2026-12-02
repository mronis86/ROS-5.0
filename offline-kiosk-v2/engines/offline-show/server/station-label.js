'use strict';

const { nowIso } = require('./db');

const SETTING_KEY = 'station_label';

function ensureSettingsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

function getStationLabel(db) {
  if (!db) return '';
  ensureSettingsTable(db);
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(SETTING_KEY);
  return typeof row?.value === 'string' ? row.value.trim().slice(0, 64) : '';
}

function getStationLabelStatus(db) {
  const label = getStationLabel(db);
  return {
    label,
    configured: !!label,
    hostname: (() => {
      try {
        return require('os').hostname();
      } catch {
        return '';
      }
    })(),
  };
}

function setStationLabel(db, label) {
  const trimmed = typeof label === 'string' ? label.trim().slice(0, 64) : '';
  ensureSettingsTable(db);
  if (!trimmed) {
    db.prepare('DELETE FROM system_settings WHERE key = ?').run(SETTING_KEY);
    return getStationLabelStatus(db);
  }
  const ts = nowIso();
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(SETTING_KEY, trimmed, ts);
  return getStationLabelStatus(db);
}

module.exports = {
  SETTING_KEY,
  getStationLabel,
  getStationLabelStatus,
  setStationLabel,
};

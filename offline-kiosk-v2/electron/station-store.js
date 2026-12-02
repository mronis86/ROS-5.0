const fs = require('fs');
const path = require('path');
const { app } = require('electron');

function storeDir() {
  try {
    if (app && app.isPackaged) {
      return path.join(path.dirname(app.getPath('exe')), 'kiosk-data');
    }
  } catch {
    /* fall through */
  }
  return app.getPath('userData');
}

function storePath() {
  return path.join(storeDir(), 'ros-offline-kiosk-station.json');
}

function loadStationLabel() {
  try {
    const raw = fs.readFileSync(storePath(), 'utf8');
    const data = JSON.parse(raw);
    const label = typeof data?.label === 'string' ? data.label.trim().slice(0, 64) : '';
    return { label, configured: !!label };
  } catch {
    return { label: '', configured: false };
  }
}

function saveStationLabel(label) {
  const trimmed = typeof label === 'string' ? label.trim().slice(0, 64) : '';
  fs.mkdirSync(path.dirname(storePath()), { recursive: true });
  if (!trimmed) {
    try {
      fs.unlinkSync(storePath());
    } catch {
      /* ignore */
    }
    return { label: '', configured: false };
  }
  fs.writeFileSync(storePath(), JSON.stringify({ label: trimmed }, null, 2), 'utf8');
  return { label: trimmed, configured: true };
}

module.exports = {
  loadStationLabel,
  saveStationLabel,
  storePath,
};

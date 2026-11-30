/**
 * Zip tools/companion-network-fix → public/companion-network-fix.zip
 * Small Windows toolkit for show PCs where Companion logs "fetch failed"
 * against Railway (Cisco Umbrella / TLS inspection).
 */
const path = require('path');
const fs = require('fs');

const projectRoot = path.resolve(__dirname, '..');
const sourcePath = path.join(projectRoot, 'tools', 'companion-network-fix');
const zipPath = path.join(projectRoot, 'public', 'companion-network-fix.zip');
const FOLDER = 'companion-network-fix';

if (!fs.existsSync(sourcePath)) {
  console.warn('scripts/zip-companion-network-fix.js: tools/companion-network-fix not found, skipping.');
  process.exit(0);
}

const archiver = require('archiver');

const publicDir = path.dirname(zipPath);
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}

const output = fs.createWriteStream(zipPath);
const archive = archiver('zip', { zlib: { level: 9 } });

const done = new Promise((resolve, reject) => {
  output.on('close', resolve);
  archive.on('error', reject);
  output.on('error', reject);
});

archive.pipe(output);
archive.glob(
  '**/*',
  {
    cwd: sourcePath,
    dot: false,
    ignore: ['certs/**', 'node_modules/**', '.git/**'],
  },
  { prefix: FOLDER }
);
archive.finalize();

done
  .then(() => {
    const sizeMB = (fs.statSync(zipPath).size / (1024 * 1024)).toFixed(2);
    console.log('Created public/companion-network-fix.zip (' + sizeMB + ' MB)');
  })
  .catch((err) => {
    console.error('zip-companion-network-fix error:', err);
    process.exit(1);
  });

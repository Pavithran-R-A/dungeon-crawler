'use strict';
// Stage the Windows build MANUALLY from the official Electron zip.
// electron-packager win32 FAILS on Linux without Wine, so this script does
// exactly what packager would do: unzip the official electron-v45.5.0-win32-x64
// release, rename electron.exe -> TheMossyCrypt.exe, drop default_app.asar,
// and stage this project's files into resources/app/.
//
// The executable is named for the PRODUCT (TheMossyCrypt.exe), not the
// internal project codename (2026-12-06, W-STORE: product-identity fix;
// prior builds shipped DungeonCrawler.exe — see MC9_PACKAGING_AUDIT.md).
//
// Usage: npm run pack   (or: node scripts/stage-win32.js)
// Requires the cached zip at ~/.cache/electron/<hash>/electron-v45.5.0-win32-x64.zip
// (sha256 20155c8b8aa5b1f575f3757bdf21490e0bac2f19a65a26ce9ba99bcf9f2c69bd,
//  per the official SHASUMS256.txt) — or set ELECTRON_WIN32_ZIP to a path.
// The produced .exe is assembled, NOT executed: it needs a real Windows
// machine to run. No version metadata is stamped (needs Wine — owner's call).

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..');
const OUT = path.join(PROJECT, 'dist', 'TheMossyCrypt-win32-x64');
const EXPECTED_SHA256 = '20155c8b8aa5b1f575f3757bdf21490e0bac2f19a65a26ce9ba99bcf9f2c69bd';

function findZip() {
  if (process.env.ELECTRON_WIN32_ZIP) return process.env.ELECTRON_WIN32_ZIP;
  const cache = path.join(os.homedir(), '.cache', 'electron');
  if (fs.existsSync(cache)) {
    for (const d of fs.readdirSync(cache)) {
      const p = path.join(cache, d, 'electron-v45.5.0-win32-x64.zip');
      if (fs.existsSync(p)) return p;
    }
  }
  throw new Error('electron-v45.5.0-win32-x64.zip not found in ~/.cache/electron — download it from https://github.com/electron/electron/releases/tag/v45.5.0');
}

function sh(cmd, args) { execFileSync(cmd, args, { stdio: 'inherit' }); }

const zip = findZip();
const sha = execFileSync('sha256sum', [zip], { encoding: 'utf8' }).split(/\s+/)[0];
if (sha !== EXPECTED_SHA256) {
  throw new Error(`zip sha256 mismatch: got ${sha}, expected ${EXPECTED_SHA256}`);
}
console.log(`zip OK: ${zip}`);
console.log(`sha256 ${sha}`);

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
sh('unzip', ['-q', '-o', zip, '-d', OUT]);

// Rename the launcher the way electron-packager does.
fs.renameSync(path.join(OUT, 'electron.exe'), path.join(OUT, 'TheMossyCrypt.exe'));

// Drop the default app bundle; stage our app instead.
fs.rmSync(path.join(OUT, 'resources', 'default_app.asar'), { force: true });
const appDir = path.join(OUT, 'resources', 'app');
fs.mkdirSync(path.join(appDir, 'app'), { recursive: true });
fs.copyFileSync(path.join(PROJECT, 'package.json'), path.join(appDir, 'package.json'));
fs.copyFileSync(path.join(PROJECT, 'main.js'), path.join(appDir, 'main.js'));
// Window icon (main.js BrowserWindow `icon`) + exe-icon source + notices.
// The exe's own icon resource still needs stamping (VERSION_METADATA.md);
// these staged files are what the running app can actually load.
fs.copyFileSync(path.join(PROJECT, 'icon.png'), path.join(appDir, 'icon.png'));
fs.copyFileSync(path.join(PROJECT, 'icon.ico'), path.join(appDir, 'icon.ico'));
fs.copyFileSync(path.join(PROJECT, 'NOTICES.md'), path.join(appDir, 'NOTICES.md'));
fs.copyFileSync(path.join(PROJECT, 'app', 'index.html'), path.join(appDir, 'app', 'index.html'));
// Phase 2: the game code lives in src/ modules loaded by index.html —
// stage them alongside app/, or the packaged game references missing files.
fs.cpSync(path.join(PROJECT, 'src'), path.join(appDir, 'src'), { recursive: true });

const exe = path.join(OUT, 'TheMossyCrypt.exe');
const stat = fs.statSync(exe);
console.log(`\nBuilt: ${exe}`);
console.log(`Size: ${stat.size} bytes (${(stat.size / 1024 / 1024).toFixed(1)} MB)`);
console.log('NOTE: assembled, NOT executed — needs a real Windows machine. No FileVersion stamped.');

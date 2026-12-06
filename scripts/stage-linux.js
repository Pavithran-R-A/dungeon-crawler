'use strict';
// Stage the Linux build MANUALLY from the official Electron zip — the
// Linux mirror of scripts/stage-win32.js. Unzips the official
// electron-v45.5.0-linux-x64 release, renames electron -> TheMossyCrypt,
// drops default_app.asar, and stages this project's files into
// resources/app/.
//
// Usage: npm run pack:linux   (or: node scripts/stage-linux.js)
// Requires the cached zip at ~/.cache/electron/<hash>/electron-v45.5.0-linux-x64.zip
// (sha256 36b44cd0c3d355ee74557bea2353e4539f96e1a09733a52a052bd093134a6142,
//  per the official SHASUMS256.txt) — or set ELECTRON_LINUX_ZIP to a path.
//
// The Linux build is a TEST and portability artifact only. It proves the
// staged app launches and plays on Linux; it is NOT Windows proof and
// must never be presented as evidence that the Windows build works.
// The Windows build is still assembled, never executed (stage-win32.js).

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..');
const OUT = path.join(PROJECT, 'dist', 'TheMossyCrypt-linux-x64');
const EXPECTED_SHA256 = '36b44cd0c3d355ee74557bea2353e4539f96e1a09733a52a052bd093134a6142';

function findZip() {
  if (process.env.ELECTRON_LINUX_ZIP) return process.env.ELECTRON_LINUX_ZIP;
  const cache = path.join(os.homedir(), '.cache', 'electron');
  if (fs.existsSync(cache)) {
    for (const d of fs.readdirSync(cache)) {
      const p = path.join(cache, d, 'electron-v45.5.0-linux-x64.zip');
      if (fs.existsSync(p)) return p;
    }
  }
  throw new Error('electron-v45.5.0-linux-x64.zip not found in ~/.cache/electron — download it from https://github.com/electron/electron/releases/tag/v45.5.0');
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
fs.renameSync(path.join(OUT, 'electron'), path.join(OUT, 'TheMossyCrypt'));

// Drop the default app bundle; stage our app instead.
fs.rmSync(path.join(OUT, 'resources', 'default_app.asar'), { force: true });
const appDir = path.join(OUT, 'resources', 'app');
fs.mkdirSync(path.join(appDir, 'app'), { recursive: true });
fs.copyFileSync(path.join(PROJECT, 'package.json'), path.join(appDir, 'package.json'));
fs.copyFileSync(path.join(PROJECT, 'main.js'), path.join(appDir, 'main.js'));
fs.copyFileSync(path.join(PROJECT, 'icon.png'), path.join(appDir, 'icon.png'));
fs.copyFileSync(path.join(PROJECT, 'icon.ico'), path.join(appDir, 'icon.ico'));
fs.copyFileSync(path.join(PROJECT, 'NOTICES.md'), path.join(appDir, 'NOTICES.md'));
fs.copyFileSync(path.join(PROJECT, 'app', 'index.html'), path.join(appDir, 'app', 'index.html'));
fs.cpSync(path.join(PROJECT, 'src'), path.join(appDir, 'src'), { recursive: true });

const bin = path.join(OUT, 'TheMossyCrypt');
const stat = fs.statSync(bin);
console.log(`\nBuilt: ${bin}`);
console.log(`Size: ${stat.size} bytes (${(stat.size / 1024 / 1024).toFixed(1)} MB)`);
console.log('NOTE: Linux build is a test/portability artifact only — NOT Windows proof.');

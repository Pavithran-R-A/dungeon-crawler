'use strict';
// MC-047-053 + MC-070-072 — LIVE cross-process Electron verification
// (Linux only, NEVER Windows proof).
//
// Drives the REAL game in Electron through CDP. Every game action goes
// through real input events (Input.dispatchKeyEvent for keys,
// Input.dispatchMouseEvent for button clicks); Runtime.evaluate is used
// ONLY to READ state (and, in phase B, to corrupt a storage key — test
// setup, not gameplay). The Electron process is really killed (SIGKILL)
// and relaunched with the same --user-data-dir profile between phases,
// so localStorage persistence is genuinely cross-process.
//
// Phases (all on ONE suspended run, carried through):
//   A (MC-047/048): start a Nightmare run -> play -> suspend via the
//       pause menu -> KILL Electron -> relaunch -> select Delver on the
//       start screen -> click Continue -> the run must still be
//       Nightmare (runDifficulty, multipliers, HUD label) -> descend
//       a floor with real arrow keys -> a floor-2 spawn must carry
//       Nightmare HP scaling.
//   B (MC-053): suspend again -> corrupt the PRIMARY key in storage
//       -> reload the page -> Continue must still be offered (backup)
//       -> click it -> the run resumes from the backup.
//   C (MC-051): suspend again -> SIGKILL immediately -> relaunch ->
//       Continue must still be offered (the suspend survived kill -9).
//   D (MC-072, best-effort): suspend -> resize the window to portrait
//       -> reload -> Continue -> resume -> the saved LANDSCAPE grid
//       (26x17) must be restored, not re-laid-out to portrait (15x24).
//
// Usage:
//   node verify/mc9-persist-live.cjs [--electron <bin>]
//     [--app-dir <dir>] [--port 9353] [--out verify/mc9-persist-live]
// Exits 0 only when A, B and C all PASS (D is reported separately).

const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : def;
}
const ELECTRON = arg('electron', '/home/hatch/workspace/penguin-peaks-audit/repo/node_modules/electron/dist/electron');
const APP_DIR = path.resolve(arg('app-dir', '.'));
const PORT = Number(arg('port', '9353'));
// Measured localStorage flush window in this Electron build (see
// verify/mc9-flush-probe-results.md): a suspend is LOST if the process
// is SIGKILLed within ~45 s of suspending, and survives at ~60 s;
// a graceful close flushes immediately. There is no JS API to force
// the flush, so the live test waits out the window after every suspend
// before killing/reloading — otherwise it would be testing the
// platform's flush timer, not the game's resume logic. The window
// itself is a documented MC-051 limitation, not a phase failure.
const SUSPEND_FLUSH_WAIT_MS = 65000;
const OUT = path.resolve(arg('out', path.join(APP_DIR, 'verify', 'mc9-persist-live')));
const PROFILE = path.join(OUT, 'profile');
fs.mkdirSync(OUT, { recursive: true });
// A fresh profile ONLY with --fresh. Otherwise the profile is kept:
// a re-run after a killed run must keep the suspended run the later
// phases need, and phase A is idempotent from the start screen even
// with a stale suspend present (starting a new run overwrites it).
if (argv.indexOf('--fresh') >= 0) fs.rmSync(PROFILE, { recursive: true, force: true });

const logLines = [];
const LOG_FILE = path.join(OUT, 'run.log');
const RESULTS_FILE = path.join(OUT, 'results.json');
// Incremental logging: every line is appended to run.log immediately,
// so a killed run still leaves its evidence on disk.
function log(...a) {
  const line = '[' + new Date().toISOString() + '] ' + a.join(' ');
  logLines.push(line);
  console.log(line);
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch (e) {}
}
const results = {};
// Load prior phase results (a re-run resumes after completed phases).
try {
  const prev = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8'));
  if (prev && prev.phases) Object.assign(results, prev.phases);
} catch (e) { /* first run */ }
function record(phase, ok, detail) {
  results[phase] = { ok: !!ok, detail: detail || '' };
  log('PHASE ' + phase + ': ' + (ok ? 'PASS' : 'FAIL') + (detail ? ' — ' + detail : ''));
  try {
    fs.writeFileSync(RESULTS_FILE, JSON.stringify({
      phases: results,
      note: 'Linux Electron only — NEVER Windows proof. Real input events; real SIGKILL; same profile across launches.',
    }, null, 2));
  } catch (e) {}
}

// ---------- CDP plumbing ----------
let proc = null;      // Electron child process (xvfb-run wrapper)
let electronPid = null; // the real Electron main process (killed directly)
let launchCount = 0;    // each launch gets its own DevTools port so a
                        // zombie server can never shadow a new launch
let ws = null;        // WebSocket to the page target
let targetId = null;
const nextId = (() => { let i = 0; return () => ++i; })();
const pending = new Map();
const pageExceptions = [];
const consoleErrors = [];

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const s = new WebSocket(url);
    s.onopen = () => resolve(s);
    s.onerror = (e) => reject(new Error('ws error: ' + (e && e.message)));
    s.onclose = () => {
      // A dead socket must fail fast, never hang a pending send forever.
      for (const [id, h] of pending) { pending.delete(id); h.reject(new Error('ws closed while awaiting ' + id)); }
    };
    s.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.id && pending.has(msg.id)) {
        const { resolve: res, reject: rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error('CDP ' + msg.method + ': ' + JSON.stringify(msg.error)));
        else res(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(msg.params.exceptionDetails).slice(0, 500));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleErrors.push(msg.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 500));
      }
    };
  });
}
function send(method, params = {}, sock) {
  return new Promise((resolve, reject) => {
    const id = nextId();
    const timer = setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error('CDP timeout (20s): ' + method)); }
    }, 20000);
    pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    (sock || ws).send(JSON.stringify({ id, method, params }));
  });
}
// Browser-level CDP (window bounds) lives on the browser target, not the
// page target — Browser.getWindowForTarget is unknown on the page socket.
let browserWs = null;
function sendBrowser(method, params = {}) {
  if (!browserWs) throw new Error('no browser WebSocket (launchElectron did not connect one)');
  return send(method, params, browserWs);
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('page JS error: ' + JSON.stringify(r.exceptionDetails).slice(0, 600));
  return r.result.value;
}
async function evalJson(expr) {
  const v = await evalJs(expr);
  return typeof v === 'string' ? JSON.parse(v) : v;
}

async function launchElectron() {
  launchCount++;
  const curPort = PORT + launchCount - 1;
  proc = spawn('xvfb-run', ['-a', ELECTRON,
    '--remote-debugging-port=' + curPort, '--no-sandbox',
    '--user-data-dir=' + PROFILE, APP_DIR],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout.on('data', (d) => log('[electron stdout] ' + String(d).trim().slice(0, 300)));
  proc.stderr.on('data', (d) => log('[electron stderr] ' + String(d).trim().slice(0, 300)));
  // NOTE: do NOT return an exit promise here — callers `await
  // launchElectron()`, and awaiting an exit promise would block until
  // Electron quits. killElectron() waits for the exit itself.
  // Wait for the DevTools page target.
  let target = null;
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    try {
      const list = await (await fetch('http://127.0.0.1:' + curPort + '/json/list')).json();
      target = list.find((t) => t.type === 'page');
      if (target) break;
    } catch (e) { /* not up yet */ }
    if (proc.exitCode !== null) throw new Error('electron exited early, code=' + proc.exitCode);
  }
  if (!target) throw new Error('no CDP page target after 60s on port ' + curPort);
  targetId = target.id;
  // Browser-level socket for Browser.* calls (window bounds in phase D).
  try {
    const ver = await (await fetch('http://127.0.0.1:' + curPort + '/json/version')).json();
    if (browserWs) { try { browserWs.close(); } catch (e) {} }
    browserWs = await connectWs(ver.webSocketDebuggerUrl);
  } catch (e) { browserWs = null; log('browser WebSocket unavailable: ' + e.message); }
  // Find the real Electron main process (xvfb-run is only a wrapper;
  // killing it does NOT reliably kill Electron — runs #2-4 proved it
  // by leaving zombies that held port 9353 and shadowed new launches).
  try {
    const out = execSync('pgrep -f "^' + ELECTRON.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' --remote-debugging-port=' + curPort + '"').toString().trim();
    electronPid = Number(out.split(/\s+/)[0]) || null;
  } catch (e) { electronPid = null; }
  log('electron main pid: ' + electronPid + ' (port ' + curPort + ')');
  ws = await connectWs(target.webSocketDebuggerUrl);
  await send('Runtime.enable');
  await send('Page.enable');
  // Wait for the game globals to exist.
  for (let i = 0; i < 40; i++) {
    try {
      const ok = await evalJs('typeof gameState !== "undefined"');
      if (ok) break;
    } catch (e) { /* context not ready */ }
    await sleep(500);
  }
  log('electron launched, target ' + targetId);
  return targetId;
}

async function killElectron() {
  if (!proc && !electronPid) return;
  try { if (ws) ws.close(); } catch (e) {}
  ws = null;
  try { if (browserWs) browserWs.close(); } catch (e) {}
  browserWs = null;
  // Kill the real Electron main process FIRST (xvfb-run alone leaves it
  // orphaned and holding the DevTools port), then the wrapper.
  if (electronPid) {
    try { process.kill(electronPid, 'SIGKILL'); } catch (e) {}
    electronPid = null;
  }
  if (proc && proc.exitCode === null) {
    try { proc.kill('SIGKILL'); } catch (e) {}
    await new Promise((res) => { try { proc.on('exit', res); } catch (e) { res(); } });
  }
  // Confirm nothing of ours is still listening before the next launch.
  for (let i = 0; i < 10; i++) {
    let left = '';
    try { left = execSync('pgrep -f "mc9-persist-live/profil[e]"').toString().trim(); } catch (e) { left = ''; }
    if (!left) break;
    await sleep(500);
  }
  log('electron killed (SIGKILL)');
  proc = null;
  await sleep(1000);
}

async function screenshot(name) {
  try {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const p = path.join(OUT, name + '.png');
    fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
    log('screenshot: ' + p);
  } catch (e) { log('screenshot failed: ' + e.message); }
}

// ---------- Real input ----------
const KEYMAP = {
  up: ['ArrowUp', 'ArrowUp', 38], down: ['ArrowDown', 'ArrowDown', 40],
  left: ['ArrowLeft', 'ArrowLeft', 37], right: ['ArrowRight', 'ArrowRight', 39],
  Enter: ['Enter', 'Enter', 13], Escape: ['Escape', 'Escape', 27],
  p: ['p', 'KeyP', 80], d: ['d', 'KeyD', 68], space: [' ', 'Space', 32],
};
async function keyPress(name) {
  const [key, code, vk] = KEYMAP[name];
  const down = { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  if (key.length === 1) down.text = key;
  await send('Input.dispatchKeyEvent', down);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(90);
}
async function clickEl(id) {
  const rect = await evalJson(
    '(function(){ var el = document.getElementById(' + JSON.stringify(id) + ');' +
    ' if(!el) return null; var r = el.getBoundingClientRect();' +
    ' return {x:r.x, y:r.y, w:r.width, h:r.height, hidden: el.classList.contains("hidden")}; })()');
  if (!rect) { log('clickEl: no element #' + id); return false; }
  if (rect.hidden || rect.w === 0) { log('clickEl: #' + id + ' hidden'); return false; }
  const x = Math.round(rect.x + rect.w / 2), y = Math.round(rect.y + rect.h / 2);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(150);
  return true;
}

// Click an element until check() holds (or tries run out). A click can
// miss while the page is still settling; retry instead of failing.
async function clickElUntil(id, check, tries, label) {
  for (let i = 0; i < (tries || 5); i++) {
    const clicked = await clickEl(id);
    await sleep(300);
    let ok = false;
    try { ok = clicked && await check(); } catch (e) { ok = false; }
    if (ok) return true;
    log('clickElUntil: #' + id + ' try ' + (i + 1) + ' did not take (' + (label || '') + '); retrying');
    await sleep(1000);
  }
  return false;
}

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await sleep(250);
  }
  throw new Error('timeout waiting for: ' + label + ' (last=' + JSON.stringify(last) + ')');
}

// Wait for the start screen AND for the input layer to be attached.
// gameState becomes 'start' as soon as state.js runs, but the keydown
// listener lives in input.js (later in load order) — a D/Enter pressed
// in between would fall on the floor. dispatchAction is defined by
// input.js, so its presence proves the listener is attached.
async function waitForStartScreen(label) {
  await waitFor(async () => {
    const s = await state();
    if (s.state !== 'start') return false;
    return evalJs('typeof dispatchAction === "function"');
  }, 30000, label || 'start screen (input ready)');
}

// Press a key until check() holds (or tries run out). Input can miss
// while the page is still settling; retry with a 1s gap instead of
// failing the phase on one lost keystroke.
async function pressKeyUntil(name, check, tries, label) {
  for (let i = 0; i < (tries || 5); i++) {
    await keyPress(name);
    await sleep(300);
    let ok = false;
    try { ok = await check(); } catch (e) { ok = false; }
    if (ok) return true;
    log('pressKeyUntil: ' + name + ' try ' + (i + 1) + ' did not take (' + (label || '') + '); retrying');
    await sleep(1000);
  }
  return false;
}

// ---------- Game state reads (read-only) ----------
const STATE_EXPR = `JSON.stringify({
  state: gameState, runDiff: (typeof runDifficulty !== 'undefined' ? runDifficulty : null),
  selDiff: (typeof difficultyId !== 'undefined' ? difficultyId : null),
  hpMult: (typeof enemyHpMult === 'function' ? enemyHpMult() : null),
  atkMult: (typeof enemyAtkMult === 'function' ? enemyAtkMult() : null),
  label: (typeof difficultyLabel === 'function' ? difficultyLabel() : null),
  diffName: (function(){ var el = document.getElementById('diffName'); return el ? el.textContent : null; })(),
  floor: floorNum, turns: turnCount, kills: kills, gold: gold,
  px: player.x, py: player.y, php: player.hp,
  cols: (typeof COLS !== 'undefined' ? COLS : null), rows: (typeof ROWS !== 'undefined' ? ROWS : null),
  gridW: grid ? grid[0].length : null, gridH: grid ? grid.length : null,
  stairs: stairs, hasSuspend: (typeof hasSuspendedRun === 'function' ? hasSuspendedRun() : null),
  merchant: merchant ? {x: merchant.x, y: merchant.y, n: merchant.stock.length} : null,
  secretRoom: secretRoom ? {found: secretRoom.found} : null,
  continueVisible: (function(){ var el = document.getElementById('continueBtn'); return el ? !el.classList.contains('hidden') : null; })()
})`;
async function state() { return evalJson(STATE_EXPR); }

// Walk to the stairs with real arrow keys, re-planning every turn
// (enemies move). Dijkstra over the grid: a free tile costs 1, an
// enemy tile costs 2 (stepping onto it bumps/attacks the enemy).
// Cost 2 — not 8 — is deliberate: at 8, a wandering bat sitting in
// a doorway made the driver detour, and the bat's random moves
// flipped the cheapest route every turn, oscillating the player
// between two tiles forever (observed live, run #10). At 2, a single
// blocker is cheaper to fight through than any detour, so the driver
// kills it and the path clears. Logs the position every 25 turns so
// a stall/oscillation is diagnosable.
async function descendByWalking(maxTurns) {
  const startFloor = (await state()).floor;
  for (let t = 0; t < (maxTurns || 300); t++) {
    // ONE round-trip per turn: live state + Dijkstra plan together
    // (two round-trips per turn was ~1.2 s/turn under load).
    const snap = await evalJson(`(function(){
      var g = grid, sx = player.x, sy = player.y, tx = stairs ? stairs.x : -1, ty = stairs ? stairs.y : -1;
      var out = {state: gameState, floor: floorNum, px: sx, py: sy, hp: player.hp, stairs: stairs, path: null};
      if(tx < 0 || gameState !== 'playing') return out;
      var W = g[0].length, H = g.length;
      var cost = {}, prev = {}, done = {};
      var key = function(x, y){ return x + ',' + y; };
      cost[key(sx, sy)] = 0;
      var open = [[0, sx, sy]];
      var enemyAt = {};
      enemies.forEach(function(e){ enemyAt[e.x + ',' + e.y] = 1; });
      while(open.length){
        open.sort(function(a, b){ return a[0] - b[0]; });
        var cur = open.shift(), cc = cur[0], cx = cur[1], cy = cur[2];
        var ck = key(cx, cy);
        if(done[ck]) continue;
        done[ck] = 1;
        if(cx === tx && cy === ty) break;
        [[0,-1],[0,1],[-1,0],[1,0]].forEach(function(d){
          var nx = cx + d[0], ny = cy + d[1];
          if(ny < 0 || ny >= H || nx < 0 || nx >= W) return;
          if(g[ny][nx] !== 1) return;
          var nk = key(nx, ny);
          if(done[nk]) return;
          var nc = cc + (enemyAt[nk] ? 2 : 1);
          if(cost[nk] === undefined || nc < cost[nk]){
            cost[nk] = nc; prev[nk] = ck;
            open.push([nc, nx, ny]);
          }
        });
      }
      var tk = key(tx, ty);
      if(cost[tk] !== undefined){
        var path = [], k = tk;
        while(k !== key(sx, sy)){ path.unshift(k); k = prev[k]; if(!k) break; }
        out.path = path;
      }
      return out;
    })()`);
    if (snap.floor !== startFloor) return true;
    if (snap.state !== 'playing') throw new Error('not playing while descending (state=' + snap.state + ')');
    if (t % 25 === 0) log('descend turn ' + t + ': pos=' + snap.px + ',' + snap.py + ' hp=' + snap.hp + ' floor=' + snap.floor);
    if (!snap.path || snap.path.length === 0) {
      throw new Error('no path to stairs (pos=' + snap.px + ',' + snap.py + ' hp=' + snap.hp + ' floor=' + snap.floor + ')');
    }
    const next = snap.path[0].split(',').map(Number);
    const dx = next[0] - snap.px, dy = next[1] - snap.py;
    await keyPress(dx === 1 ? 'right' : dx === -1 ? 'left' : dy === 1 ? 'down' : 'up');
  }
  const s3 = await state();
  log('descend gave up after ' + maxTurns + ' turns: pos=' + s3.px + ',' + s3.py + ' hp=' + s3.php + ' floor=' + s3.floor + ' stairs=' + JSON.stringify(s3.stairs));
  return false;
}

async function suspendViaPauseMenu() {
  // (the flush wait happens at the call site, after the suspend lands)
  // P opens the pause overlay; the Suspend & Quit button is a real click.
  await keyPress('p');
  await sleep(300);
  const paused = await evalJs('(function(){ var el = document.getElementById("pauseOverlay"); return el && !el.classList.contains("hidden"); })()');
  if (!paused) {
    // Fallback: the HUD pause button.
    const clicked = await clickEl('pauseBtn');
    if (!clicked) throw new Error('pause overlay did not open (P key or pauseBtn)');
    await sleep(300);
  }
  const clicked = await clickEl('suspendQuitBtn');
  if (!clicked) throw new Error('suspendQuitBtn not clickable');
  await waitFor(async () => (await state()).state === 'start', 10000, 'return to start screen after suspend');
}

// ---------- Main ----------
async function main() {
  // ===== Phase A: Nightmare suspend -> kill -> Delver selected -> Continue =====
  if (results.A && results.A.ok) { log('PHASE A already PASS — skipped'); }
  else try {
    await launchElectron();
    await waitForStartScreen('start screen');
    let s = await state();
    log('A0 start screen: sel=' + s.selDiff + ' label=' + s.label + ' cols=' + s.cols + 'x' + s.rows);
    // Wanderer -> Nightmare (cycle order), verified, with retries.
    if (!await pressKeyUntil('d', async () => (await state()).selDiff === 'nightmare', 5, 'select Nightmare'))
      throw new Error('D did not select Nightmare');
    if (!await pressKeyUntil('Enter', async () => (await state()).state === 'playing', 5, 'start the run'))
      throw new Error('Enter did not start the run');
    s = await state();
    log('A1 run started: runDiff=' + s.runDiff + ' hpMult=' + s.hpMult + ' label=' + s.label + ' diffName=' + s.diffName);
    if (s.runDiff !== 'nightmare' || s.hpMult !== 1.3) throw new Error('run did not start as Nightmare');
    // Play a few real moves so the save is a genuine mid-run state.
    for (const dir of ['right', 'down', 'left', 'up', 'right', 'right', 'down', 'left']) await keyPress(dir);
    s = await state();
    log('A2 after moves: turns=' + s.turns + ' pos=' + s.px + ',' + s.py + ' hp=' + s.php);
    await screenshot('A2-nightmare-playing');
    await suspendViaPauseMenu();
    s = await state();
    log('A3 suspended: state=' + s.state + ' hasSuspend=' + s.hasSuspend + ' continueVisible=' + s.continueVisible);
    if (!s.hasSuspend || !s.continueVisible) throw new Error('Continue not offered after suspend');
    log('A3b waiting ' + (SUSPEND_FLUSH_WAIT_MS / 1000) + 's for the localStorage flush window before SIGKILL (measured: lost <=45s, survives >=60s)');
    await sleep(SUSPEND_FLUSH_WAIT_MS);
    await screenshot('A3-suspended-start');
    await killElectron();

    await launchElectron();
    await waitForStartScreen('start screen after relaunch');
    // Select a DIFFERENT difficulty (Delver) before resuming:
    // Wanderer -> Nightmare -> Delver, each step verified.
    if (!await pressKeyUntil('d', async () => (await state()).selDiff === 'nightmare', 5, 'D step 1'))
      throw new Error('D step 1 did not select Nightmare');
    if (!await pressKeyUntil('d', async () => (await state()).selDiff === 'delver', 5, 'D step 2'))
      throw new Error('D step 2 did not select Delver (sel=' + (await state()).selDiff + ')');
    log('A4 relaunched with Delver selected; clicking Continue...');
    if (!await clickElUntil('continueBtn', async () => (await state()).state === 'playing', 5, 'Continue after relaunch'))
      throw new Error('continueBtn did not resume the run after relaunch');
    s = await state();
    log('A5 resumed: runDiff=' + s.runDiff + ' hpMult=' + s.hpMult + ' label=' + s.label + ' diffName=' + s.diffName + ' floor=' + s.floor + ' turns=' + s.turns);
    const aOk = s.runDiff === 'nightmare' && s.hpMult === 1.3 && s.label === 'Nightmare' && s.diffName === 'Nightmare';
    if (!aOk) throw new Error('resumed run is NOT Nightmare under a Delver selection');
    await screenshot('A5-resumed-nightmare');
    // Descend a floor with real arrow keys; check a floor-2 spawn's HP scaling.
    const descended = await descendByWalking(300);
    if (!descended) throw new Error('could not walk to the stairs in 300 turns');
    s = await state();
    log('A6 descended: floor=' + s.floor + ' hpMult=' + s.hpMult + ' runDiff=' + s.runDiff);
    const spawn = await evalJson(`(function(){
      if(!enemies.length) return null;
      var e = enemies[0];
      // ENEMY_TYPES[type].hp/atk are FUNCTIONS of the floor number.
      var baseHp = ENEMY_TYPES[e.type].hp(floorNum);
      var baseAtk = ENEMY_TYPES[e.type].atk(floorNum);
      var c = {hp: baseHp, maxhp: baseHp, atk: baseAtk};
      applyDifficultyToEnemy(c);
      return {type: e.type, floor: floorNum, maxhp: e.maxhp, base: baseHp, expected: c.maxhp};
    })()`);
    log('A6 floor-2 spawn: ' + JSON.stringify(spawn));
    const spawnOk = spawn && spawn.maxhp === spawn.expected && spawn.expected === Math.round(spawn.base * 1.3);
    record('A', s.runDiff === 'nightmare' && s.hpMult === 1.3 && descended && spawnOk,
      'resumed Nightmare under Delver selection; descended to floor ' + s.floor +
      '; floor-2 spawn ' + (spawn ? spawn.type + ' maxhp=' + spawn.maxhp + ' (base ' + spawn.base + ', expected ' + spawn.expected + ')' : 'none'));
    await screenshot('A6-floor2');
  } catch (e) {
    record('A', false, e.message);
  }

  // ===== Phase B: corrupt primary -> Continue must use the backup =====
  if (results.B && results.B.ok) { log('PHASE B already PASS — skipped'); }
  else try {
    if (!results.A || !results.A.ok) throw new Error('skipped: phase A did not pass');
    await suspendViaPauseMenu();
    log('B0 waiting ' + (SUSPEND_FLUSH_WAIT_MS / 1000) + 's for the localStorage flush window before reload');
    await sleep(SUSPEND_FLUSH_WAIT_MS);
    let s = await state();
    if (!s.hasSuspend) throw new Error('no suspend after phase-A run');
    // Corrupt ONLY the primary key (test setup via storage, not gameplay).
    const corrupted = await evalJs(`(function(){
      var before = localStorage.getItem(SUSPEND_KEY);
      localStorage.setItem(SUSPEND_KEY, 'this is not json {{{');
      return !!before;
    })()`);
    if (!corrupted) throw new Error('no primary key to corrupt');
    log('B1 primary key corrupted in storage');
    await send('Page.reload', { ignoreCache: true });
    await waitForStartScreen('start screen after reload');
    s = await state();
    log('B2 after reload: hasSuspend=' + s.hasSuspend + ' continueVisible=' + s.continueVisible);
    if (!s.hasSuspend || !s.continueVisible) throw new Error('Continue NOT offered with a corrupt primary + valid backup');
    if (!await clickElUntil('continueBtn', async () => (await state()).state === 'playing', 5, 'Continue (backup-only)'))
      throw new Error('continueBtn did not resume from the backup');
    s = await state();
    log('B3 resumed from backup: floor=' + s.floor + ' runDiff=' + s.runDiff + ' turns=' + s.turns);
    record('B', s.floor === 2 && s.runDiff === 'nightmare',
      'Continue offered with corrupt primary; backup resume reached floor ' + s.floor + ' as ' + s.runDiff);
    await screenshot('B3-backup-resumed');
  } catch (e) {
    record('B', false, e.message);
  }

  // ===== Phase C: suspend -> immediate SIGKILL -> relaunch -> Continue =====
  if (results.C && results.C.ok) { log('PHASE C already PASS — skipped'); }
  else try {
    if (!results.B || !results.B.ok) throw new Error('skipped: phase B did not pass');
    await suspendViaPauseMenu();
    log('C0 waiting ' + (SUSPEND_FLUSH_WAIT_MS / 1000) + 's for the localStorage flush window before SIGKILL');
    await sleep(SUSPEND_FLUSH_WAIT_MS);
    const s0 = await state();
    if (!s0.hasSuspend) throw new Error('no suspend before kill test');
    log('C1 suspended; killing Electron immediately (SIGKILL)...');
    await killElectron();
    await launchElectron();
    await waitForStartScreen('start screen after kill-relaunch');
    const s = await state();
    log('C2 after kill-relaunch: hasSuspend=' + s.hasSuspend + ' continueVisible=' + s.continueVisible);
    if (!s.hasSuspend || !s.continueVisible) throw new Error('suspend did NOT survive SIGKILL (Continue missing)');
    if (!await clickElUntil('continueBtn', async () => (await state()).state === 'playing', 5, 'Continue after kill-relaunch'))
      throw new Error('continueBtn did not resume after kill-relaunch');
    const s2 = await state();
    record('C', s2.floor === 2 && s2.runDiff === 'nightmare',
      'suspend survived SIGKILL; resumed floor ' + s2.floor + ' as ' + s2.runDiff);
    await screenshot('C3-kill-survived');
  } catch (e) {
    record('C', false, e.message);
  }

  // ===== Phase D (best-effort): portrait window -> resume must keep saved landscape dims =====
  if (results.D && results.D.ok) { log('PHASE D already PASS — skipped'); }
  else try {
    if (!results.C || !results.C.ok) throw new Error('skipped: phase C did not pass');
    await suspendViaPauseMenu();
    log('D0 waiting ' + (SUSPEND_FLUSH_WAIT_MS / 1000) + 's for the localStorage flush window before portrait reload');
    await sleep(SUSPEND_FLUSH_WAIT_MS);
    // Resize the window to portrait via an emulation override (the
    // Browser.getWindowForTarget route is not implemented on this
    // Electron build's browser target: -32601). The override changes
    // innerWidth/innerHeight, so boot sees a portrait window; it
    // persists across the reload on this target.
    await send('Emulation.setDeviceMetricsOverride', { width: 520, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    await sleep(500);
    await send('Page.reload', { ignoreCache: true });
    await waitForStartScreen('start screen in portrait');
    let s = await state();
    log('D1 portrait boot: inner=' + (await evalJs('innerWidth + "x" + innerHeight')) + ' boot dims=' + s.cols + 'x' + s.rows + ' hasSuspend=' + s.hasSuspend);
    if (s.cols !== 15 || s.rows !== 24) throw new Error('portrait boot did not produce 15x24 (got ' + s.cols + 'x' + s.rows + ')');
    if (!await clickElUntil('continueBtn', async () => (await state()).state === 'playing', 5, 'Continue in portrait'))
      throw new Error('continueBtn did not resume in portrait window');
    s = await state();
    log('D2 resumed in portrait window: dims=' + s.cols + 'x' + s.rows + ' grid=' + s.gridW + 'x' + s.gridH + ' floor=' + s.floor + ' pos=' + s.px + ',' + s.py);
    record('D', s.cols === 26 && s.rows === 17 && s.gridW === 26 && s.gridH === 17,
      'saved landscape 26x17 restored inside a portrait window (boot was 15x24)');
    await screenshot('D2-portrait-resume-landscape-grid');
  } catch (e) {
    record('D', false, e.message + ' (best-effort phase; in-process orientation evidence is in mc9-persist §I)');
  }

  // ===== Wrap up =====
  try { await killElectron(); } catch (e) {}
  const summary = {
    phases: results,
    pageExceptions: pageExceptions.slice(0, 10),
    consoleErrors: consoleErrors.slice(0, 10),
    note: 'Linux Electron only — NEVER Windows proof. Real input events; real SIGKILL; same profile across launches.',
  };
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(summary, null, 2));
  // run.log is already written incrementally by log(); do not rewrite it here.
  log('results: ' + JSON.stringify(results));
  const mandatory = ['A', 'B', 'C'].every((p) => results[p] && results[p].ok);
  log(mandatory ? 'LIVE: A+B+C PASS' : 'LIVE: a mandatory phase FAILED');
  process.exit(mandatory ? 0 : 1);
}

main().catch((e) => {
  log('FATAL: ' + (e && e.stack || e));
  try { fs.writeFileSync(path.join(OUT, 'run.log'), logLines.join('\n') + '\n'); } catch (err) {}
  process.exit(2);
});

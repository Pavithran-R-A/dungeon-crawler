'use strict';
// WS-6 supplementary live check: the game must remain fully playable with
// NO AudioContext at all (Phase 6 design §3 — "fully playable with audio
// entirely absent"). Deletes window.AudioContext before page scripts run,
// then drives a real run: start -> move -> kill -> screenshot. Any throw
// or stuck state fails the check.
//
// Usage:
//   node verify/drive-noac-check.cjs <electron-bin> <app-dir> <port> <out-dir>
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
let [,, ELECTRON, APP_DIR, PORT, OUT] = process.argv;
if (!ELECTRON || !APP_DIR || !PORT || !OUT) {
  console.error('usage: node drive-noac-check.cjs <electron-bin> <app-dir> <port> <out-dir>');
  process.exit(2);
}
APP_DIR = path.resolve(APP_DIR);
OUT = path.resolve(OUT);
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(a.join(' '));
let ws;
const nextId = (() => { let i = 0; return () => ++i; })();
const pending = new Map();
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId();
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.exceptionDetails) throw new Error('page JS error: ' + JSON.stringify(r.exceptionDetails).slice(0, 600));
  return r.result.value;
}
async function keyPress(key, code, vk) {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(150);
}
const ARROWS = {
  up: ['ArrowUp', 'ArrowUp', 38], down: ['ArrowDown', 'ArrowDown', 40],
  left: ['ArrowLeft', 'ArrowLeft', 37], right: ['ArrowRight', 'ArrowRight', 39],
};
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
function bfsStep(grid, sx, sy, enemies, stairs) {
  const R = grid.length, C = grid[0].length;
  const occ = new Set(enemies.map(e => e.x + ',' + e.y));
  const targets = new Set();
  for (const e of enemies) {
    for (const [dx, dy] of Object.values(DIRS)) {
      const x = e.x + dx, y = e.y + dy;
      if (x >= 0 && y >= 0 && x < C && y < R && grid[y][x] === 1 && !occ.has(x + ',' + y)) targets.add(x + ',' + y);
    }
  }
  if (targets.has(sx + ',' + sy)) return 'adjacent';
  const prev = new Map([[sx + ',' + sy, null]]);
  const q = [[sx, sy]];
  while (q.length) {
    const [x, y] = q.shift();
    for (const [name, [dx, dy]] of Object.entries(DIRS)) {
      const nx = x + dx, ny = y + dy;
      const k = nx + ',' + ny;
      if (nx < 0 || ny < 0 || nx >= C || ny >= R || grid[ny][nx] !== 1) continue;
      if (occ.has(k) || prev.has(k)) continue;
      if (stairs && stairs.x === nx && stairs.y === ny) continue;
      prev.set(k, [x, y, name]);
      if (targets.has(k)) {
        let cur = [nx, ny, name], first = name;
        while (prev.get(cur[0] + ',' + cur[1])) { const p = prev.get(cur[0] + ',' + cur[1]); if (!p) break; first = p[2]; cur = p; }
        return first;
      }
      q.push([nx, ny]);
    }
  }
  return null;
}
async function main() {
  let targets;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      targets = await res.json();
      if (targets && targets.length) break;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  if (!targets || !targets.length) throw new Error('DevTools endpoint never came up');
  const page = targets.find(t => t.type === 'page');
  if (!page) throw new Error('no page target');
  log('page target:', page.url);
  const expectedUrl = 'file://' + path.join(APP_DIR, 'app', 'index.html');
  if (page.url !== expectedUrl) throw new Error(`WRONG PAGE TARGET — expected ${expectedUrl} but got ${page.url}`);
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const pageExceptions = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id).resolve(m.result || {}); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(m.params.exceptionDetails).slice(0, 300));
      log('PAGE EXCEPTION:', JSON.stringify(m.params.exceptionDetails).slice(0, 300));
    }
  };
  await send('Runtime.enable');
  await send('Page.enable');
  const failures = [];
  const check = (name, ok, extra = '') => {
    log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
    if (!ok) failures.push(name);
  };
  // Delete AudioContext before any page script runs.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.AudioContext = undefined; window.webkitAudioContext = undefined;',
  });
  await send('Page.reload', { ignoreCache: true });
  await sleep(2000);
  const noAC = await evalJs(`JSON.stringify({
    hasAC: (typeof window.AudioContext !== 'undefined' && !!window.AudioContext),
    state: window.gameState, startVisible: !document.getElementById('startScreen').classList.contains('hidden'),
    audioReady: (typeof audioReady === 'function') ? audioReady() : null })`);
  const n0 = JSON.parse(noAC);
  log('no-AC start screen:', noAC);
  check('page loads with no AudioContext present', n0.hasAC === false, 'hasAC=' + n0.hasAC);
  check('start screen reached with no AC', n0.startVisible && n0.state === 'start', n0.state);
  check('audioReady() false with no AC', n0.audioReady === false, 'ready=' + n0.audioReady);
  await keyPress('Enter', 'Enter', 13);
  await sleep(500);
  const gs = JSON.parse(await evalJs(`JSON.stringify({ state: gameState,
    hp: document.getElementById('hpnum').textContent,
    acNull: (typeof AC !== 'undefined') ? AC === null : 'undef' })`));
  log('after Enter (no AC):', JSON.stringify(gs));
  check('Enter starts the run with no AC', gs.state === 'playing', 'state=' + gs.state);
  check('no AudioContext created (AC stays null)', gs.acNull === true, 'acNull=' + gs.acNull);
  // Move + kill with no audio at all.
  const b = JSON.parse(await evalJs('JSON.stringify({x: player.x, y: player.y})'));
  let moved = null;
  for (const dir of ['right', 'left', 'down', 'up']) {
    await keyPress(...ARROWS[dir]);
    const now = JSON.parse(await evalJs('JSON.stringify({x: player.x, y: player.y})'));
    if (now.x !== b.x || now.y !== b.y) { moved = dir; break; }
  }
  check('hero moves with no AC', !!moved, moved || ('stuck at ' + JSON.stringify(b)));
  const kills0 = Number(await evalJs('kills'));
  let steps = 0, killSeen = false;
  while (steps < 300) {
    steps++;
    const st = JSON.parse(await evalJs(`JSON.stringify({ state: gameState,
      p: {x: player.x, y: player.y}, kills: kills,
      enemies: enemies.map(e => ({x: e.x, y: e.y})), stairs: stairs, grid: grid })`));
    if (st.state !== 'playing') break;
    if (st.kills > kills0) { killSeen = true; break; }
    if (!st.enemies.length) break;
    const adj = st.enemies.find(e => Math.abs(e.x - st.p.x) + Math.abs(e.y - st.p.y) === 1);
    if (adj) {
      const dx = Math.sign(adj.x - st.p.x), dy = Math.sign(adj.y - st.p.y);
      const dir = dx === 1 ? 'right' : dx === -1 ? 'left' : dy === 1 ? 'down' : 'up';
      await keyPress(...ARROWS[dir]);
      continue;
    }
    const step = bfsStep(st.grid, st.p.x, st.p.y, st.enemies, st.stairs);
    if (!step || step === 'adjacent') break;
    await keyPress(...ARROWS[step]);
  }
  const end = JSON.parse(await evalJs(`JSON.stringify({ state: gameState, kills: kills, gold: gold, hp: player.hp })`));
  log('no-AC kill drive end:', JSON.stringify(end), '| steps:', steps);
  check('bump-attack kill works with no AC', killSeen && end.kills > kills0, JSON.stringify(end));
  check('no uncaught page exceptions with no AC', pageExceptions.length === 0,
    pageExceptions.length ? pageExceptions[0] : '0 exceptions');
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'p6-screenshot-noac-after-kill.png'), Buffer.from(shot.data, 'base64'));
  log('saved p6-screenshot-noac-after-kill.png');
  try { await Promise.race([send('Browser.close'), sleep(3000)]); } catch (e) { log('Browser.close:', e.message); }
  await sleep(1000);
  try { ws.close(); } catch { /* already closed */ }
  if (failures.length) { log('FAILURES:', failures.join(', ')); process.exitCode = 1; }
  else log('ALL NO-AC CHECKS PASSED');
}
main().catch(e => { console.error('DRIVER ERROR:', e); process.exit(1); });

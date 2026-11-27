'use strict';
// Live verification driver for The Mossy Crypt (Electron, Linux build).
// Drives the REAL app through CDP: start screen -> Enter -> arrow-key
// movement -> BFS walk to the nearest enemy -> bump-attack until a kill
// registers -> screenshots -> clean quit. No game code is modified; the
// only page-side reads are state inspection (player/enemies/grid) to
// decide which REAL arrow key to press next.
//
// Usage:
//   node verify/drive-verify.mjs <electron-bin> <app-dir> <port> <out-dir>
// Exits 0 only if every check passes.

const fs = require('fs');
const path = require('path');

const [,, ELECTRON, APP_DIR, PORT, OUT] = process.argv;
if (!ELECTRON || !APP_DIR || !PORT || !OUT) {
  console.error('usage: node drive-verify.mjs <electron-bin> <app-dir> <port> <out-dir>');
  process.exit(2);
}
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const log = (...a) => { const line = a.join(' '); console.log(line); };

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
  if (r.exceptionDetails) throw new Error('page JS error: ' + JSON.stringify(r.exceptionDetails).slice(0, 500));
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

// BFS on grid (1 = floor) from (sx,sy) to the nearest free tile adjacent to
// any enemy; returns the first step direction, or null.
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
      if (stairs && stairs.x === nx && stairs.y === ny) continue; // never step on stairs
      prev.set(k, [x, y, name]);
      if (targets.has(k)) {
        let cur = [nx, ny, name], first = name;
        while (prev.get(cur[0] + ',' + cur[1])) { const p = prev.get(cur[0] + ',' + cur[1]); if (!p) break; first = cur[2]; cur = p; }
        return first;
      }
      q.push([nx, ny]);
    }
  }
  return null;
}

async function main() {
  // Wait for the DevTools endpoint.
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
  if (!page) throw new Error('no page target: ' + JSON.stringify(targets).slice(0, 300));
  log('page target:', page.url);
  // Guard: never drive a stale session — the page must be THIS app's file.
  const expectedUrl = 'file://' + path.join(APP_DIR, 'app', 'index.html');
  if (page.url !== expectedUrl) {
    throw new Error(`WRONG PAGE TARGET — expected ${expectedUrl} but got ${page.url} (stale DevTools session on this port?)`);
  }

  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id).resolve(m.result || {}); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') log('PAGE EXCEPTION:', JSON.stringify(m.params.exceptionDetails).slice(0, 400));
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await sleep(1500);

  const failures = [];
  const check = (name, ok, extra = '') => {
    log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
    if (!ok) failures.push(name);
  };

  // 1. Start screen renders.
  const start = await evalJs(`JSON.stringify({
    title: document.title,
    h1: (document.querySelector('#startScreen h1')||{}).textContent,
    startVisible: !document.getElementById('startScreen').classList.contains('hidden'),
    canvas: !!document.querySelector('#game'),
    state: window.gameState })`);
  const s = JSON.parse(start);
  log('start screen state:', start);
  check('app launches, start screen visible', s.startVisible && /Mossy Crypt/.test(s.h1 || '') && s.state === 'start', s.h1);
  const shot1 = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'screenshot-start.png'), Buffer.from(shot1.data, 'base64'));
  log('saved screenshot-start.png');

  // 2. Enter starts the game.
  await keyPress('Enter', 'Enter', 13);
  await sleep(400);
  const gs = await evalJs(`JSON.stringify({ state: gameState, startHidden: document.getElementById('startScreen').classList.contains('hidden'), p: player, hp: document.getElementById('hpnum').textContent })`);
  const g0 = JSON.parse(gs);
  log('after Enter:', gs);
  check('Enter starts the run', g0.state === 'playing' && g0.startHidden, 'hp=' + g0.hp);

  // 3. Arrow-key movement.
  const before = await evalJs('JSON.stringify({x: player.x, y: player.y})');
  const b = JSON.parse(before);
  let moved = null;
  for (const dir of ['right', 'left', 'down', 'up']) {
    await keyPress(...ARROWS[dir]);
    const now = JSON.parse(await evalJs('JSON.stringify({x: player.x, y: player.y})'));
    if (now.x !== b.x || now.y !== b.y) { moved = dir + ' ' + JSON.stringify(b) + ' -> ' + JSON.stringify(now); break; }
  }
  check('hero moves with arrow keys', !!moved, moved || ('stuck at ' + before));

  // 4. Walk to nearest enemy (real arrow keys, BFS re-path each step) and
  //    bump-attack until a kill registers.
  const kills0 = Number(await evalJs('kills'));
  const gold0 = Number(await evalJs('gold'));
  let steps = 0, bumped = 0, killSeen = false, lastState = '';
  while (steps < 300) {
    steps++;
    const st = JSON.parse(await evalJs(`JSON.stringify({
      state: gameState, p: {x: player.x, y: player.y}, hp: player.hp,
      kills: kills, gold: gold,
      enemies: enemies.map(e => ({x: e.x, y: e.y, hp: e.hp, type: e.type})),
      stairs: stairs, grid: grid })`));
    lastState = `step ${steps} hp=${st.hp} kills=${st.kills} p=(${st.p.x},${st.p.y}) enemies=${st.enemies.length}`;
    if (st.state !== 'playing') { log('game left playing state:', st.state); break; }
    if (st.kills > kills0) { killSeen = true; break; }
    if (!st.enemies.length) { log('no enemies left?!'); break; }
    // Adjacent to an enemy? Bump into it.
    const adj = st.enemies.find(e => Math.abs(e.x - st.p.x) + Math.abs(e.y - st.p.y) === 1);
    if (adj) {
      const dx = Math.sign(adj.x - st.p.x), dy = Math.sign(adj.y - st.p.y);
      const dir = dx === 1 ? 'right' : dx === -1 ? 'left' : dy === 1 ? 'down' : 'up';
      await keyPress(...ARROWS[dir]);
      bumped++;
      continue;
    }
    const step = bfsStep(st.grid, st.p.x, st.p.y, st.enemies, st.stairs);
    if (!step || step === 'adjacent') { log('BFS failed at', lastState); break; }
    await keyPress(...ARROWS[step]);
  }
  const end = JSON.parse(await evalJs(`JSON.stringify({ state: gameState, kills: kills, gold: gold, hp: player.hp, hudKills: document.getElementById('killNum').textContent, log: document.getElementById('log').textContent.slice(-160) })`));
  log('final:', JSON.stringify(end), '| steps:', steps, '| bumps:', bumped);
  check('bump-attack kill works', killSeen && end.kills > kills0, `kills ${kills0} -> ${end.kills}, gold ${gold0} -> ${end.gold}, hud=${end.hudKills}`);
  check('hero survives the fight', end.hp > 0 && end.state === 'playing', 'hp=' + end.hp);
  const shot2 = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'screenshot-after-kill.png'), Buffer.from(shot2.data, 'base64'));
  log('saved screenshot-after-kill.png');
  log('combat log tail:', end.log);

  // 6. Clean quit: close the window via CDP, then the launcher checks the process.
  // Browser.close drops the socket, so never await it bare (its reply never
  // arrives) — race it against a timeout so the summary below still prints.
  try { await Promise.race([send('Browser.close'), sleep(3000)]); } catch (e) { log('Browser.close:', e.message); }
  await sleep(1000);
  try { ws.close(); } catch { /* already closed */ }

  if (failures.length) { log('FAILURES:', failures.join(', ')); process.exitCode = 1; }
  else log('ALL CHECKS PASSED');
}

main().catch(e => { console.error('DRIVER ERROR:', e); process.exit(1); });

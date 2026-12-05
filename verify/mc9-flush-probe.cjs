'use strict';
// Measure Chromium's localStorage flush window for a real suspend:
// launch -> start Nightmare run -> suspend via real pause-menu click ->
// wait N seconds -> SIGKILL main process -> relaunch -> read hasSuspendedRun().
// Usage: node /tmp/mc9-flush-probe.cjs <delaySeconds> [graceful]
const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DELAY = Number(process.argv[2] || '15');
const GRACEFUL = process.argv[3] === 'graceful';
const ELECTRON = '/home/hatch/workspace/penguin-peaks-audit/repo/node_modules/electron/dist/electron';
const APP_DIR = '/home/hatch/workspace/dungeon-crawler-worktrees/ws-mc9-f3';
const PORT = 9360 + Math.floor(Math.random() * 20);
const PROFILE = '/tmp/mc9-flush-profile-' + PORT;
fs.rmSync(PROFILE, { recursive: true, force: true });
let proc = null, ws = null, electronPid = null;
const nextId = (() => { let i = 0; return () => ++i; })();
const pending = new Map();
function log(...a) { console.log('[' + new Date().toISOString() + ']', ...a); }
function connectWs(url) {
  return new Promise((resolve, reject) => {
    const s = new WebSocket(url);
    s.onopen = () => resolve(s);
    s.onerror = (e) => reject(new Error('ws error'));
    s.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) { const h = pending.get(msg.id); pending.delete(msg.id); h(msg.result); }
    };
  });
}
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId();
    const t = setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('CDP timeout ' + method)); } }, 20000);
    pending.set(id, (v) => { clearTimeout(t); resolve(v); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.exceptionDetails) throw new Error('page JS error: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result.value;
}
const KEYMAP = { up: ['ArrowUp', 'ArrowUp', 38], down: ['ArrowDown', 'ArrowDown', 40], left: ['ArrowLeft', 'ArrowLeft', 37], right: ['ArrowRight', 'ArrowRight', 39], Enter: ['Enter', 'Enter', 13], p: ['p', 'KeyP', 80], d: ['d', 'KeyD', 68] };
async function keyPress(name) {
  const [key, code, vk] = KEYMAP[name];
  const down = { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  if (key.length === 1) down.text = key;
  await send('Input.dispatchKeyEvent', down);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(90);
}
async function clickEl(id) {
  const rect = await evalJs('(function(){ var el = document.getElementById(' + JSON.stringify(id) + '); if(!el) return null; var r = el.getBoundingClientRect(); return JSON.stringify({x:r.x, y:r.y, w:r.width, h:r.height, hidden: el.classList.contains("hidden")}); })()');
  const rc = JSON.parse(rect);
  if (!rc || rc.hidden || rc.w === 0) return false;
  const x = Math.round(rc.x + rc.w / 2), y = Math.round(rc.y + rc.h / 2);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(150);
  return true;
}
async function launch() {
  proc = spawn('xvfb-run', ['-a', ELECTRON, '--remote-debugging-port=' + PORT, '--no-sandbox', '--user-data-dir=' + PROFILE, APP_DIR], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    try { const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); target = list.find((t) => t.type === 'page'); if (target) break; } catch (e) {}
  }
  if (!target) throw new Error('no target');
  ws = await connectWs(target.webSocketDebuggerUrl);
  await send('Runtime.enable');
  for (let i = 0; i < 40; i++) { try { if (await evalJs('typeof gameState !== "undefined"')) break; } catch (e) {} await sleep(500); }
  try { electronPid = Number(execSync('pgrep -f "^' + ELECTRON.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&') + ' --remote-debugging-port=' + PORT + '"').toString().trim().split(/\s+/)[0]); } catch (e) { electronPid = null; }
  log('launched, electron pid', electronPid);
}
async function killProc(sig) {
  try { if (ws) ws.close(); } catch (e) {}
  ws = null;
  if (electronPid) { try { process.kill(electronPid, sig); } catch (e) {} electronPid = null; }
  if (proc && proc.exitCode === null) { try { proc.kill('SIGKILL'); } catch (e) {} }
  await sleep(1500);
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(250); }
  throw new Error('timeout: ' + label);
}
async function main() {
  await launch();
  await waitFor(async () => (await evalJs('gameState')) === 'start', 30000, 'start');
  await keyPress('d');
  await keyPress('Enter');
  await waitFor(async () => (await evalJs('gameState')) === 'playing', 10000, 'playing');
  log('run started, runDifficulty=', await evalJs('runDifficulty'));
  for (const d of ['right', 'down', 'left', 'up']) await keyPress(d);
  await keyPress('p');
  await sleep(300);
  if (!await clickEl('suspendQuitBtn')) throw new Error('suspend btn not clickable');
  await waitFor(async () => (await evalJs('gameState')) === 'start', 10000, 'back to start');
  const has = await evalJs('hasSuspendedRun()');
  log('suspended; hasSuspendedRun (same process) =', has);
  log('waiting ' + DELAY + 's before ' + (GRACEFUL ? 'graceful close' : 'SIGKILL') + '...');
  await sleep(DELAY * 1000);
  if (GRACEFUL) {
    // Close the window gracefully (fires pagehide/unload -> storage flush).
    await evalJs('window.close()');
    await sleep(3000);
    await killProc('SIGKILL'); // mop up anything still alive
  } else {
    await killProc('SIGKILL');
  }
  await launch();
  await waitFor(async () => (await evalJs('gameState')) === 'start', 30000, 'start after relaunch');
  const has2 = await evalJs('hasSuspendedRun()');
  const vis = await evalJs('(function(){ var el = document.getElementById("continueBtn"); return el ? !el.classList.contains("hidden") : null; })()');
  log('RESULT delay=' + DELAY + 's ' + (GRACEFUL ? 'graceful' : 'SIGKILL') + ': hasSuspendedRun after relaunch =', has2, '| Continue visible =', vis);
  await killProc('SIGKILL');
  process.exit(has2 === true ? 0 : 1);
}
main().catch((e) => { console.error('FATAL', e.message); process.exit(2); });

'use strict';
// Phase 8 WS-6 — INDEPENDENT live Electron spot-check (Linux only, NEVER Windows proof).
//
// Drives the REAL game in Electron through CDP with real dispatched key events
// (pattern copied from verify/drive-phase8-100.cjs, WS-4). The skilled bot
// (verify/phase8-bot-policy.cjs) plays; the driver additionally performs two
// SCRIPTED real-input actions the bot never does on its own (the bot treats
// the merchant tile as blocked, WS-4 §merchant):
//   (a) when the hero stands adjacent to a merchant, bump into the merchant
//       tile with a real arrow-key event to open the shop, screenshot it,
//       read the stock, then close with Escape;
//   (b) nothing else scripted — elite kills happen through the bot's normal
//       adjacent attacks; the driver only WATCHES runStats.eliteKills /
//       goldEarned and the #log text around the increment.
// Objectives: play at least 3 floors; confirm movement/combat work; confirm
// an elite kill pays the bonus and the HUD/log reflect it; confirm the
// merchant opens; confirm no console errors / page exceptions; screenshots
// at floor 1, floor 3, merchant-open, end. Stops an attempt once floor >= 4
// AND >= 1 elite kill observed AND merchant opened once (or death / 1200
// turns / 300 s). Tries seeds in order until the objectives are met
// (max 3 attempts).
//
// Usage:
//   node verify/mc-phase8-ws6-live.cjs [--electron <bin>] [--app-dir <dir>]
//     [--port 9343] [--out verify/phase8-ws6-live]
// Exits 0 when the objectives were met (or honestly reports which were not).

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const policy = require('/home/hatch/workspace/dungeon-crawler-worktrees/mc-phase8/verify/phase8-bot-policy.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : def;
}
const ELECTRON = arg('electron', '/home/hatch/workspace/penguin-peaks-audit/repo/node_modules/electron/dist/electron');
const APP_DIR = path.resolve(arg('app-dir', '.'));
const PORT = Number(arg('port', '9343'));
const OUT = path.resolve(arg('out', path.join(APP_DIR, 'verify', 'phase8-ws6-live')));
const SEEDS = [{ seed: 80013, difficulty: 'delver', class: 'knight' },
  { seed: 80051, difficulty: 'delver', class: 'acolyte' },
  { seed: 80063, difficulty: 'delver', class: 'acolyte' }];
const TURN_CAP = 1200;
const TIME_CAP_MS = 300000;
const STEP_MS = 45;
fs.mkdirSync(OUT, { recursive: true });

const logLines = [];
function log(...a) {
  const line = '[' + new Date().toISOString() + '] ' + a.join(' ');
  logLines.push(line);
  console.log(line);
}

let ws;
const nextId = (() => { let i = 0; return () => ++i; })();
const pending = new Map();
const pageExceptions = [];
const consoleErrors = [];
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
async function evalJson(expr) {
  const v = await evalJs(expr);
  return typeof v === 'string' ? JSON.parse(v) : v;
}
const KEYMAP = {
  up: ['ArrowUp', 'ArrowUp', 38], down: ['ArrowDown', 'ArrowDown', 40],
  left: ['ArrowLeft', 'ArrowLeft', 37], right: ['ArrowRight', 'ArrowRight', 39],
  Enter: ['Enter', 'Enter', 13], Escape: ['Escape', 'Escape', 27], Tab: ['Tab', 'Tab', 9],
  q: ['q', 'KeyQ', 81], d: ['d', 'KeyD', 68],
};
for (let n = 0; n <= 9; n++) KEYMAP[String(n)] = [String(n), 'Digit' + n, 48 + n];
async function keyPress(name) {
  const [key, code, vk] = KEYMAP[name];
  const text = (key.length === 1) ? key : undefined;
  const down = { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  if (text) down.text = text;
  await send('Input.dispatchKeyEvent', down);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(60);
}
function fireArrow(dir) {
  const [key, code, vk] = KEYMAP[dir];
  send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }).catch(() => {});
  send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }).catch(() => {});
}
function fireKey(name) {
  const [key, code, vk] = KEYMAP[name];
  const down = { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  if (key.length === 1) down.text = key;
  send('Input.dispatchKeyEvent', down).catch(() => {});
  send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }).catch(() => {});
}
async function screenshot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const p = path.join(OUT, name + '.png');
  fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
  log('screenshot:', p);
  return p;
}

const STATE_EXPR = `JSON.stringify({
  state: gameState,
  x: player.x, y: player.y, hp: player.hp, maxhp: player.maxhp, potions: player.potions,
  enemies: enemies.map(function(e){ return {x:e.x,y:e.y,hp:e.hp,boss:!!e.boss,elite:!!e.elite,type:e.type,name:e.name}; }),
  stairs: stairs ? {x:stairs.x, y:stairs.y} : null,
  grid: grid, floor: floorNum, kills: kills, gold: gold, turns: turnCount,
  merchant: (typeof merchant !== 'undefined' && merchant) ? {x:merchant.x, y:merchant.y} : null,
  merchantOpen: (typeof merchantOpen !== 'undefined') ? !!merchantOpen : false,
  bossFloor: (typeof isBossFloor === 'function') ? isBossFloor(floorNum) : false,
  stats: (typeof runStats !== 'undefined' && runStats) ? {
    damageDealt: runStats.damageDealt, damageTaken: runStats.damageTaken,
    potionsDrunk: runStats.potionsDrunk, goldEarned: runStats.goldEarned,
    goldSpent: runStats.goldSpent, bossesSlain: runStats.bossesSlain,
    eliteKills: runStats.eliteKills, relicsFound: runStats.relicsFound,
    merchantBuys: runStats.merchantBuys } : null,
  seed: (typeof getRunSeed === 'function') ? getRunSeed() : null,
  classId: player.classId,
  difficulty: (typeof runDifficulty !== 'undefined') ? runDifficulty : null,
  hud: { hp: (document.getElementById('hpnum')||{}).textContent,
    floor: (document.getElementById('floorNum')||{}).textContent,
    gold: (document.getElementById('goldNum')||{}).textContent,
    kills: (document.getElementById('killNum')||{}).textContent },
  logTail: (document.getElementById('log')||{textContent:''}).textContent.slice(-600)
})`;
async function readState() { return evalJson(STATE_EXPR); }

const CLASS_KEYS = { knight: '1', rogue: '2', acolyte: '3', ranger: '4' };
const D_PRESSES_FROM_DEFAULT = { wanderer: 0, nightmare: 1, delver: 2 };

async function setupAttempt(spec) {
  await send('Page.reload', { ignoreCache: true });
  await sleep(1800);
  const startOk = await evalJson(`JSON.stringify({ state: gameState,
    startVisible: !document.getElementById('startScreen').classList.contains('hidden') })`);
  if (startOk.state !== 'start' || !startOk.startVisible)
    return { ok: false, why: 'start screen not visible after reload: ' + JSON.stringify(startOk) };
  for (let i = 0; i < 5; i++) await keyPress('Tab');
  const focused = await evalJson(`JSON.stringify({ active: document.activeElement ? document.activeElement.id : null })`);
  if (focused.active !== 'seedInput') return { ok: false, why: 'Tab did not reach seedInput, focus=' + JSON.stringify(focused) };
  for (const ch of String(spec.seed)) await keyPress(ch);
  await sleep(150);
  await keyPress('Tab');
  await sleep(150);
  const focus = await evalJson(`JSON.stringify({
    pendingSeed: (typeof getPendingSeed === 'function') ? getPendingSeed() : null,
    active: document.activeElement ? document.activeElement.id : null })`);
  if (focus.pendingSeed !== spec.seed)
    return { ok: false, why: 'pending seed mismatch: wanted ' + spec.seed + ' got ' + JSON.stringify(focus) };
  await keyPress(CLASS_KEYS[spec.class]);
  for (let i = 0; i < D_PRESSES_FROM_DEFAULT[spec.difficulty]; i++) await keyPress('d');
  const sel = await evalJson(`JSON.stringify({
    cls: (typeof selectedClassId !== 'undefined') ? selectedClassId : null,
    diff: (typeof difficultyId !== 'undefined') ? difficultyId : null })`);
  if (sel.cls !== spec.class || sel.diff !== spec.difficulty)
    return { ok: false, why: 'selection mismatch: wanted ' + spec.class + '/' + spec.difficulty + ' got ' + JSON.stringify(sel) };
  await keyPress('Enter');
  await sleep(500);
  const st = await readState();
  if (st.state !== 'playing') return { ok: false, why: 'run did not start, state=' + st.state };
  if (st.seed !== spec.seed) return { ok: false, why: 'run seed mismatch: wanted ' + spec.seed + ' got ' + st.seed };
  return { ok: true };
}

async function playAttempt(spec, attemptNo) {
  const t0 = Date.now();
  const setup = await setupAttempt(spec);
  const rec = {
    attempt: attemptNo, seed: spec.seed, difficulty: spec.difficulty, class: spec.class,
    outcome: null, floorsReached: 0, turns: 0, kills: 0, gold: 0,
    eliteKillsObserved: [], merchantOpens: [], screenshots: [],
    setupError: setup.ok ? null : setup.why, stallReason: null, durationMs: 0,
  };
  if (!setup.ok) { rec.outcome = 'setup-failed'; rec.durationMs = Date.now() - t0; return rec; }
  await screenshot('ws6-a' + attemptNo + '-floor1');
  rec.screenshots.push('floor1');
  const stuck = new policy.StuckDetector();
  let prevPos = null;
  let prevEliteKills = 0, prevGoldEarned = 0;
  let maxFloor = 1, shotFloor3 = false;
  let merchantDone = false;
  let outcome = null, stallReason = null;
  let snap = null;
  while (true) {
    snap = await readState();
    if (snap.state !== 'playing') { outcome = snap.state === 'won' ? 'won' : 'dead'; break; }
    if (snap.turns >= TURN_CAP) { outcome = 'stalled'; stallReason = 'turn-cap-' + TURN_CAP; break; }
    if (Date.now() - t0 > TIME_CAP_MS) { outcome = 'stalled'; stallReason = 'time-cap-ms'; break; }
    maxFloor = Math.max(maxFloor, snap.floor);
    if (snap.floor >= 3 && !shotFloor3) { shotFloor3 = true; await screenshot('ws6-a' + attemptNo + '-floor3'); rec.screenshots.push('floor3'); }
    // Elite-kill watch: increment of runStats.eliteKills between reads.
    const ek = (snap.stats && snap.stats.eliteKills) || 0;
    const ge = (snap.stats && snap.stats.goldEarned) || 0;
    if (ek > prevEliteKills) {
      rec.eliteKillsObserved.push({
        turn: snap.turns, floor: snap.floor, eliteKills: ek,
        goldEarnedBefore: prevGoldEarned, goldEarnedAfter: ge,
        goldEarnedDelta: ge - prevGoldEarned, gold: snap.gold,
        hudGold: snap.hud.gold, logTail: snap.logTail,
      });
      log('ELITE KILL observed: turn=' + snap.turns + ' floor=' + snap.floor
        + ' goldEarned ' + prevGoldEarned + ' -> ' + ge + ' (delta ' + (ge - prevGoldEarned) + ')'
        + ' gold=' + snap.gold + ' hudGold=' + snap.hud.gold);
    }
    prevEliteKills = ek; prevGoldEarned = ge;
    // Merchant: scripted real-input bump when adjacent and not yet opened.
    if (!merchantDone && snap.merchant && !snap.merchantOpen) {
      const d = Math.abs(snap.merchant.x - snap.x) + Math.abs(snap.merchant.y - snap.y);
      if (d === 1) {
        const dir = snap.merchant.x > snap.x ? 'right' : snap.merchant.x < snap.x ? 'left'
          : snap.merchant.y > snap.y ? 'down' : 'up';
        log('MERCHANT adjacent at floor ' + snap.floor + '; bumping ' + dir + ' with a real key event');
        fireArrow(dir);
        await sleep(STEP_MS + 200);
        const after = await readState();
        if (after.merchantOpen) {
          const merch = await evalJson(`JSON.stringify({
            gold: (document.getElementById('merchantGold')||{}).textContent,
            stock: (document.getElementById('merchantStock')||{}).textContent,
            overlayHidden: document.getElementById('merchantOverlay').classList.contains('hidden'),
            logTail: (document.getElementById('log')||{textContent:''}).textContent.slice(-300) })`);
          rec.merchantOpens.push({ turn: after.turns, floor: after.floor, gold: after.gold,
            merchantGoldText: merch.gold, merchantStockText: merch.stock,
            overlayHidden: merch.overlayHidden, logTail: merch.logTail });
          log('MERCHANT OPENED: turn=' + after.turns + ' floor=' + after.floor
            + ' merchantGold=' + JSON.stringify(merch.gold) + ' stock=' + JSON.stringify(merch.stock)
            + ' overlayHidden=' + merch.overlayHidden);
          await screenshot('ws6-a' + attemptNo + '-merchant');
          rec.screenshots.push('merchant');
          merchantDone = true;
          fireKey('Escape');
          await sleep(STEP_MS + 100);
        } else {
          log('MERCHANT bump did NOT open the shop (state=' + after.state + ' merchantOpen=' + after.merchantOpen + ')');
        }
        continue;
      }
    }
    const stalled = stuck.observe(snap);
    if (stalled) { outcome = 'stalled'; stallReason = 'bot-' + stalled; break; }
    const decision = policy.decide({
      x: snap.x, y: snap.y, hp: snap.hp, maxhp: snap.maxhp, potions: snap.potions,
      enemies: snap.enemies, stairs: snap.stairs, grid: snap.grid, floor: snap.floor,
      bossFloor: snap.bossFloor, merchant: snap.merchant, merchantOpen: snap.merchantOpen,
      kills: snap.kills, turns: snap.turns,
      prevX: prevPos ? prevPos.x : undefined, prevY: prevPos ? prevPos.y : undefined,
    });
    prevPos = { x: snap.x, y: snap.y };
    if (decision.kind === 'drink') { fireKey('q'); await sleep(STEP_MS); }
    else if (decision.kind === 'close-merchant') { fireKey('Escape'); await sleep(STEP_MS); }
    else if (decision.kind === 'attack' || decision.kind === 'move') {
      const dir = decision.dx === 1 ? 'right' : decision.dx === -1 ? 'left'
        : decision.dy === 1 ? 'down' : 'up';
      fireArrow(dir);
      await sleep(STEP_MS);
    } else { outcome = 'stalled'; stallReason = 'bot-no-move'; break; }
    // Objectives met? floor >= 4 + >=1 elite kill + merchant opened.
    if (maxFloor >= 4 && rec.eliteKillsObserved.length >= 1 && merchantDone) {
      outcome = 'objectives-met';
      break;
    }
  }
  rec.outcome = outcome;
  rec.stallReason = stallReason;
  rec.durationMs = Date.now() - t0;
  const fin = await readState().catch(() => null);
  if (fin) {
    rec.floorsReached = fin.floor; rec.turns = fin.turns; rec.kills = fin.kills; rec.gold = fin.gold;
    rec.finalState = fin.state; rec.finalHud = fin.hud; rec.finalLogTail = fin.logTail;
    rec.finalStats = fin.stats;
  }
  await screenshot('ws6-a' + attemptNo + '-end');
  rec.screenshots.push('end');
  rec.maxFloor = maxFloor;
  rec.merchantOpened = merchantDone;
  return rec;
}

let electronProc = null;
async function main() {
  let revision = 'unknown';
  try { revision = require('child_process').execSync('git rev-parse HEAD', { cwd: APP_DIR, encoding: 'utf8' }).trim(); } catch (e) { /* ignore */ }
  let version = 'unknown';
  try { version = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).version; } catch (e) { /* ignore */ }
  let electronVersion = 'unknown';
  try { electronVersion = fs.readFileSync(path.join(path.dirname(ELECTRON), 'version'), 'utf8').trim(); } catch (e) { /* ignore */ }
  const profileDir = path.join(OUT, 'profile');
  log('launching Electron:', ELECTRON, '| app:', APP_DIR, '| port:', PORT);
  electronProc = spawn('xvfb-run', ['-a', ELECTRON, '--remote-debugging-port=' + PORT,
    '--no-sandbox', '--user-data-dir=' + profileDir, APP_DIR],
    { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const elog = fs.createWriteStream(path.join(OUT, 'electron.log'));
  electronProc.stdout.pipe(elog);
  electronProc.stderr.pipe(elog);

  let targets;
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      targets = await res.json();
      if (targets && targets.length) break;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  if (!targets || !targets.length) throw new Error('DevTools endpoint never came up on port ' + PORT);
  const expectedUrl = 'file://' + path.join(APP_DIR, 'app', 'index.html');
  const page = targets.find((t) => t.type === 'page' && t.url === expectedUrl);
  if (!page) throw new Error('no page target for ' + expectedUrl + ' (got: ' + JSON.stringify(targets.map((t) => t.url)) + ')');
  log('page target:', page.url);

  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id).resolve(m.result || {}); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(m.params.exceptionDetails).slice(0, 500));
      log('PAGE EXCEPTION:', JSON.stringify(m.params.exceptionDetails).slice(0, 500));
    }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
      const txt = (m.params.args || []).map((a) => (a.value !== undefined ? String(a.value) : (a.description || ''))).join(' ');
      consoleErrors.push(m.params.type + ': ' + txt.slice(0, 400));
      if (m.params.type === 'error') log('CONSOLE ERROR:', txt.slice(0, 400));
    }
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await sleep(1500);

  const meta = {
    driver: 'verify/mc-phase8-ws6-live.cjs', gameVersion: version, revision,
    electron: ELECTRON, electronVersion, platform: 'Linux Electron (NOT Windows proof)',
    turnCap: TURN_CAP, timeCapMs: TIME_CAP_MS, stepMs: STEP_MS,
    seeds: SEEDS, startedAt: new Date().toISOString(),
  };
  const attempts = [];
  let objectivesMet = false;
  for (let i = 0; i < SEEDS.length && !objectivesMet; i++) {
    const spec = SEEDS[i];
    log('--- live attempt ' + (i + 1) + '/' + SEEDS.length + ' seed=' + spec.seed + ' ' + spec.difficulty + '/' + spec.class + ' ---');
    let rec;
    try { rec = await playAttempt(spec, i + 1); }
    catch (e) {
      log('ATTEMPT ERROR:', e.message);
      rec = { attempt: i + 1, seed: spec.seed, difficulty: spec.difficulty, class: spec.class,
        outcome: 'driver-error', setupError: 'driver exception: ' + e.message,
        floorsReached: 0, turns: 0, kills: 0, gold: 0, eliteKillsObserved: [], merchantOpens: [],
        screenshots: [], stallReason: null, durationMs: 0 };
    }
    attempts.push(rec);
    log('result ' + (i + 1) + ': outcome=' + rec.outcome + ' maxFloor=' + (rec.maxFloor || rec.floorsReached)
      + ' turns=' + rec.turns + ' kills=' + rec.kills + ' eliteKills=' + rec.eliteKillsObserved.length
      + ' merchantOpened=' + !!rec.merchantOpened + ' ' + Math.round(rec.durationMs / 1000) + 's');
    if (rec.outcome === 'objectives-met') objectivesMet = true;
  }
  meta.finishedAt = new Date().toISOString();
  meta.pageExceptions = pageExceptions.length;
  meta.consoleErrors = consoleErrors.length;
  meta.objectivesMet = objectivesMet;
  const outJson = path.join(OUT, 'phase8-ws6-live-results.json');
  fs.writeFileSync(outJson, JSON.stringify({ meta, attempts, pageExceptions, consoleErrors }, null, 2));
  fs.writeFileSync(path.join(OUT, 'phase8-ws6-live-driver.log'), logLines.join('\n') + '\n');

  try { await Promise.race([send('Browser.close'), sleep(3000)]); } catch (e) { log('Browser.close:', e.message); }
  await sleep(800);
  try { ws.close(); } catch { /* already closed */ }
  if (electronProc && !electronProc.killed) {
    try { process.kill(-electronProc.pid, 'SIGTERM'); } catch (e) { /* already gone */ }
  }
  log('DONE. objectivesMet=' + objectivesMet + ' pageExceptions=' + pageExceptions.length + ' consoleErrors=' + consoleErrors.length);
  process.exit(objectivesMet ? 0 : 1);
}
main().catch((e) => { console.error('DRIVER FATAL:', e); process.exit(2); });

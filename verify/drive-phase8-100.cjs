'use strict';
// Phase 8 WS-4 — live input-driven gameplay attempts for The Mossy Crypt.
//
// Drives the REAL game in Electron (Linux only — NEVER Windows proof)
// through CDP: every gameplay action is a real dispatched input event
// (Input.dispatchKeyEvent arrow keys / Q / digits / Tab / D / Enter).
// Seed entry tabs to the seed box like a player does (a mouse click
// cannot focus it: the #hud div overlays it — verified live).
// Page-side Runtime.evaluate reads are STATE INSPECTION ONLY
// (deciding which real key to press next, and capturing per-attempt
// results); no game function is ever called from the driver.
//
// Bot policy: the shared "skilled bot" (verify/phase8-bot-policy.cjs) —
// BFS stair-seeking + attack adjacent enemies incl. bosses + drink at
// low HP (D-8.8). Bot stalls are reported as BOT stalls, never as
// game-difficulty evidence.
//
// Turn cap (D-8.9): seeded sims use the 600-turn Phase 4 precedent.
// A live attempt must be ALLOWED to win 25 floors, which needs far
// more than 600 turns (~25 floors x 30-50 turns), so WS-4 uses a
// 1200-turn cap with a 300 s wall-clock cap per attempt, justified
// here in writing. A run ending at either cap is STALLED, never a
// win or a death.
//
// Distribution: 100 attempts round-robin over 3 difficulties x 4
// classes (cells 0-3 get 9 attempts, cells 4-11 get 8), seeds
// seedBase+i (deterministic). Targeted mode runs a plan file instead
// (victory / death / restart probes).
//
// Usage:
//   node verify/drive-phase8-100.cjs --electron <bin> --app-dir <dir>
//     [--port 9342] [--out verify/phase8-ws4-run] [--mode full|smoke|targeted]
//     [--attempts 100] [--seed-base 80001] [--turn-cap 1200]
//     [--time-cap-ms 150000] [--step-ms 45] [--plan <plan.json>]
// The driver spawns Electron itself under xvfb-run and kills it on exit.
// Exits 0 when every planned attempt produced a record (even a stalled
// or setup-failed one — those are data, not driver failures); exits 1
// only on driver errors (Electron never came up, CDP lost, ...).
//
// Outputs in --out:
//   phase8-ws4-attempts.json  per-attempt records (D-8.10) + metadata
//   phase8-ws4-results.md     per-attempt + aggregate tables
//   phase8-ws4-driver.log     full driver log

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const policy = require('./phase8-bot-policy.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logLines = [];
function log(...a) {
  const line = '[' + new Date().toISOString() + '] ' + a.join(' ');
  logLines.push(line);
  console.log(line);
}

// ---------- args ----------
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : def;
}
const ELECTRON = arg('electron', '/home/hatch/workspace/penguin-peaks-audit/repo/node_modules/electron/dist/electron');
const APP_DIR = path.resolve(arg('app-dir', '.'));
const PORT = Number(arg('port', '9342'));
const OUT = path.resolve(arg('out', path.join(APP_DIR, 'verify', 'phase8-ws4-run')));
const MODE = arg('mode', 'full');
const ATTEMPTS_N = Number(arg('attempts', '100'));
const SEED_BASE = Number(arg('seed-base', '80001'));
const TURN_CAP = Number(arg('turn-cap', '1200'));
const TIME_CAP_MS = Number(arg('time-cap-ms', '300000'));
const STEP_MS = Number(arg('step-ms', '20'));
const PLAN_FILE = arg('plan', null);
fs.mkdirSync(OUT, { recursive: true });

const DIFFICULTIES = ['delver', 'wanderer', 'nightmare'];
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const CLASS_KEYS = { knight: '1', rogue: '2', acolyte: '3', ranger: '4' };
// Cycle order from difficulty.js: Wanderer -> Nightmare -> Delver -> Wanderer.
// A fresh page starts at Wanderer, so D-presses from default:
// delver 2, wanderer 0, nightmare 1.
const D_PRESSES_FROM_DEFAULT = { wanderer: 0, nightmare: 1, delver: 2 };

// ---------- plan ----------
let plan = [];
if (MODE === 'targeted') {
  if (!PLAN_FILE) { console.error('targeted mode needs --plan <plan.json>'); process.exit(2); }
  plan = JSON.parse(fs.readFileSync(path.resolve(PLAN_FILE), 'utf8'));
} else if (MODE === 'smoke') {
  plan = [{ seed: SEED_BASE, difficulty: 'delver', class: 'knight', label: 'smoke' }];
} else {
  for (let i = 0; i < ATTEMPTS_N; i++) {
    const cell = i % 12;
    plan.push({
      seed: SEED_BASE + i,
      difficulty: DIFFICULTIES[Math.floor(cell / 4)],
      class: CLASSES[cell % 4],
      label: 'full-' + (i + 1),
    });
  }
}

// ---------- CDP plumbing ----------
let ws;
const nextId = (() => { let i = 0; return () => ++i; })();
const pending = new Map();
const pageExceptions = [];
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId();
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evalJs(expr, awaitPromise) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: !!awaitPromise });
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
  // keyDown (with text for typeable keys, so a focused text field
  // receives the character) then keyUp — a real key event pair.
  const text = (key.length === 1) ? key : undefined;
  const down = { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  if (text) down.text = text;
  await send('Input.dispatchKeyEvent', down);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(60);
}
// Fire-and-forget key pair for the play loop: the two dispatchKeyEvent
// messages go out in order on the same WebSocket, and the NEXT awaited
// Runtime.evaluate can only resolve after the target processed them,
// so the move is guaranteed applied before the next state read. This
// avoids two ~100 ms round-trips per turn under CPU contention (the
// awaited pair measured 230 ms/turn; the pipelined form ~90 ms/turn
// including the evaluate). Setup keys keep the awaited keyPress()
// above — correctness there matters more than speed.
function fireKeyPair(key, code, vk, type, text) {
  const down = { type: type || 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  if (text) down.text = text;
  send('Input.dispatchKeyEvent', down).catch(() => {});
  send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }).catch(() => {});
}
function fireArrow(dir) {
  const [key, code, vk] = KEYMAP[dir];
  fireKeyPair(key, code, vk, 'rawKeyDown');
}
function fireKey(name) {
  const [key, code, vk] = KEYMAP[name];
  fireKeyPair(key, code, vk, 'keyDown', (key.length === 1) ? key : undefined);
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
    dodges: runStats.dodges, relicsFound: runStats.relicsFound } : null,
  seed: (typeof getRunSeed === 'function') ? getRunSeed() : null,
  classId: player.classId,
  difficulty: (typeof runDifficulty !== 'undefined') ? runDifficulty : null
})`;
async function readState() { return evalJson(STATE_EXPR); }

// ---------- per-attempt setup (real input only) ----------
async function setupAttempt(spec) {
  // Fresh page: default Wanderer, default Knight, empty seed box.
  await send('Page.reload', { ignoreCache: true });
  await sleep(1800);
  const startOk = await evalJson(`JSON.stringify({ state: gameState,
    startVisible: !document.getElementById('startScreen').classList.contains('hidden') })`);
  if (startOk.state !== 'start' || !startOk.startVisible)
    return { ok: false, why: 'start screen not visible after reload: ' + JSON.stringify(startOk) };

  // 1. Tab to the seed input and type the seed as real key events.
  // Boot focuses #startBtn; the tab order is startBtn -> tutorial ->
  // achievements -> stats -> credits -> seedInput (5 Tabs). A mouse
  // click does NOT work here: the #hud div overlays the seed box and
  // intercepts clicks (verified live), so keyboard tabbing is the
  // genuine input path a player uses.
  for (let i = 0; i < 5; i++) await keyPress('Tab');
  const focused = await evalJson(`JSON.stringify({
    active: document.activeElement ? document.activeElement.id : null })`);
  if (focused.active !== 'seedInput')
    return { ok: false, why: 'Tab did not reach seedInput, focus=' + JSON.stringify(focused) };
  for (const ch of String(spec.seed)) await keyPress(ch);
  await sleep(150);

  // 2. Tab once more (focus -> dailyBtn) so the seed box is blurred.
  // This matters: parseSeedInput rejects non-digits, so a later 'd'
  // (difficulty) or digit (class) typed while the box is focused
  // would CLEAR the seed.
  await keyPress('Tab');
  await sleep(150);
  const focus = await evalJson(`JSON.stringify({
    pendingSeed: (typeof getPendingSeed === 'function') ? getPendingSeed() : null,
    active: document.activeElement ? document.activeElement.id : null })`);
  if (focus.pendingSeed !== spec.seed)
    return { ok: false, why: 'pending seed mismatch: wanted ' + spec.seed + ' got ' + JSON.stringify(focus) };

  // 3. Class key (1-4), then D-presses to the target difficulty.
  await keyPress(CLASS_KEYS[spec.class]);
  for (let i = 0; i < D_PRESSES_FROM_DEFAULT[spec.difficulty]; i++) await keyPress('d');
  const sel = await evalJson(`JSON.stringify({
    cls: (typeof selectedClassId !== 'undefined') ? selectedClassId : null,
    diff: (typeof difficultyId !== 'undefined') ? difficultyId : null,
    boon: (typeof selectedBoonId !== 'undefined') ? selectedBoonId : null })`);
  if (sel.cls !== spec.class || sel.diff !== spec.difficulty)
    return { ok: false, why: 'selection mismatch: wanted ' + spec.class + '/' + spec.difficulty + ' got ' + JSON.stringify(sel) };

  // 4. Enter starts the run.
  await keyPress('Enter');
  await sleep(500);
  const st = await readState();
  if (st.state !== 'playing')
    return { ok: false, why: 'run did not start, state=' + st.state };
  if (st.seed !== spec.seed)
    return { ok: false, why: 'run seed mismatch: wanted ' + spec.seed + ' got ' + st.seed };
  if (st.classId !== spec.class || st.difficulty !== spec.difficulty)
    return { ok: false, why: 'run class/difficulty mismatch: ' + JSON.stringify({ c: st.classId, d: st.difficulty }) };
  return { ok: true, boon: sel.boon };
}

// ---------- play one attempt ----------
async function playAttempt(spec, attemptNo) {
  const t0 = Date.now();
  const setup = await setupAttempt(spec);
  if (!setup.ok) {
    return { attempt: attemptNo, seed: spec.seed, difficulty: spec.difficulty, class: spec.class,
      label: spec.label, outcome: 'setup-failed', floorsReached: 0, deathCause: null,
      killerName: null, equipment: { weapon: null, relics: [] }, damageDealt: 0,
      damageTaken: 0, potionsUsed: 0, goldEarned: 0, goldSpent: 0, gold: 0, turns: 0,
      kills: 0, bossesSlain: 0, durationMs: Date.now() - t0, stalledStates: [],
      invalidTransitions: [], setupError: setup.why, boon: null };
  }
  const stuck = new policy.StuckDetector();
  const stalledStates = [];
  const invalidTransitions = [];
  let prevPos = null;
  let outcome = null, stallReason = null;
  let snap = null;
  let actions = 0;
  while (true) {
    snap = await readState();
    if (['playing', 'dead', 'won'].indexOf(snap.state) === -1)
      invalidTransitions.push({ turn: snap.turns, state: snap.state });
    if (snap.state !== 'playing') { outcome = snap.state === 'won' ? 'won' : 'dead'; break; }
    if (snap.turns >= TURN_CAP) { outcome = 'stalled'; stallReason = 'turn-cap-' + TURN_CAP; break; }
    if (Date.now() - t0 > TIME_CAP_MS) { outcome = 'stalled'; stallReason = 'time-cap-ms'; break; }
    const stalled = stuck.observe(snap);
    if (stalled) {
      outcome = 'stalled'; stallReason = 'bot-' + stalled;
      stalledStates.push({ turn: snap.turns, floor: snap.floor, reason: stalled });
      break;
    }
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
    } else { outcome = 'stalled'; stallReason = 'bot-no-move'; stalledStates.push({ turn: snap.turns, floor: snap.floor, reason: 'no-move' }); break; }
    actions++;
  }
  const durationMs = Date.now() - t0;
  // Final capture (state inspection only).
  const fin = await evalJson(`JSON.stringify({
    state: gameState,
    recap: (typeof buildDeathRecap === 'function') ? buildDeathRecap() : null,
    stats: (typeof runStats !== 'undefined' && runStats) ? runStats : null,
    weapon: (typeof WEAPONS !== 'undefined' && WEAPONS[player.weaponIdx]) ? WEAPONS[player.weaponIdx].name : ('idx:' + player.weaponIdx),
    relics: player.relics.slice(),
    unidentified: player.unidentifiedRelics ? player.unidentifiedRelics.slice() : [],
    consumables: player.consumables,
    floor: floorNum, kills: kills, gold: gold, turns: turnCount,
    endTitle: (document.getElementById('endTitle')||{}).textContent,
    logTail: (document.getElementById('log')||{textContent:''}).textContent.slice(-400)
  })`);
  const s = fin.stats || {};
  const rec = {
    attempt: attemptNo, seed: spec.seed, difficulty: spec.difficulty, class: spec.class,
    label: spec.label, outcome,
    floorsReached: fin.floor, deathCause: null, killerName: null,
    equipment: { weapon: fin.weapon, relics: fin.relics, unidentifiedRelics: fin.unidentified,
      consumables: fin.consumables },
    damageDealt: s.damageDealt || 0, damageTaken: s.damageTaken || 0,
    potionsUsed: s.potionsDrunk || 0, goldEarned: s.goldEarned || 0, goldSpent: s.goldSpent || 0,
    gold: fin.gold, turns: fin.turns, kills: fin.kills, bossesSlain: s.bossesSlain || 0,
    dodges: s.dodges || 0, relicsFound: s.relicsFound || 0,
    durationMs, actions, stalledStates, invalidTransitions,
    stallReason: stallReason || null, boon: setup.boon || null,
    endTitle: fin.endTitle || null, logTail: fin.logTail || '',
  };
  if (outcome === 'dead' && fin.recap) {
    rec.deathCause = fin.recap.cause;
    rec.killerName = fin.recap.killerName;
    rec.killerType = fin.recap.killerType;
    rec.deathFloor = fin.recap.floor;
  }
  return rec;
}

// ---------- restart probe (targeted mode): after a death, Enter on the
// end screen must start a fresh run (turns 0, floor 1, new random seed).
async function probeRestart(prevSeed) {
  const before = await evalJson(`JSON.stringify({ state: gameState,
    endVisible: !document.getElementById('endScreen').classList.contains('hidden') })`);
  if (before.state !== 'dead' || !before.endVisible) return { restartOk: false, why: 'not on death screen: ' + JSON.stringify(before) };
  await keyPress('Enter');
  await sleep(600);
  const st = await readState();
  const ok = st.state === 'playing' && st.turns === 0 && st.floor === 1 && st.seed !== prevSeed;
  return { restartOk: ok, newSeed: st.seed, prevSeed, state: st.state, turns: st.turns, floor: st.floor };
}

// ---------- main ----------
let electronProc = null;
async function main() {
  // Metadata: game version + revision (read-only).
  let revision = 'unknown';
  try { revision = require('child_process').execSync('git rev-parse HEAD', { cwd: APP_DIR, encoding: 'utf8' }).trim(); } catch (e) { /* not a git checkout */ }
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
      pageExceptions.push(JSON.stringify(m.params.exceptionDetails).slice(0, 400));
      log('PAGE EXCEPTION:', JSON.stringify(m.params.exceptionDetails).slice(0, 400));
    }
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await sleep(1500);

  const meta = {
    driver: 'verify/drive-phase8-100.cjs', mode: MODE,
    policy: 'skilled-bot (BFS stair-seeking + attack adjacent incl. bosses + drink <=35% HP)',
    gameVersion: version, revision, electron: ELECTRON, electronVersion,
    platform: 'Linux Electron (NOT Windows proof)',
    turnCap: TURN_CAP, timeCapMs: TIME_CAP_MS, stepMs: STEP_MS,
    seedBase: SEED_BASE, startedAt: new Date().toISOString(),
    design: 'docs/release/PHASE8-DESIGN.md D-8.1..D-8.10',
  };
  const attempts = [];
  const restarts = [];
  const outJson = path.join(OUT, 'phase8-ws4-attempts.json');
  const save = () => fs.writeFileSync(outJson, JSON.stringify({ meta, attempts, restarts, pageExceptions }, null, 2));

  for (let i = 0; i < plan.length; i++) {
    const spec = plan[i];
    log(`--- attempt ${i + 1}/${plan.length} label=${spec.label} seed=${spec.seed} ${spec.difficulty}/${spec.class} ---`);
    let rec;
    try {
      rec = await playAttempt(spec, i + 1);
    } catch (e) {
      log('ATTEMPT ERROR:', e.message);
      rec = { attempt: i + 1, seed: spec.seed, difficulty: spec.difficulty, class: spec.class,
        label: spec.label, outcome: 'setup-failed', floorsReached: 0, deathCause: null,
        killerName: null, equipment: { weapon: null, relics: [] }, damageDealt: 0,
        damageTaken: 0, potionsUsed: 0, goldEarned: 0, goldSpent: 0, gold: 0, turns: 0,
        kills: 0, bossesSlain: 0, durationMs: 0, stalledStates: [],
        invalidTransitions: [], setupError: 'driver exception: ' + e.message };
    }
    attempts.push(rec);
    save();
    log(`result ${i + 1}: outcome=${rec.outcome} floors=${rec.floorsReached} turns=${rec.turns} ` +
      `kills=${rec.kills} dmg=${rec.damageDealt}/${rec.damageTaken} cause=${rec.deathCause || '-'} ` +
      `killer=${rec.killerName || '-'}${rec.stallReason ? ' stall=' + rec.stallReason : ''} ` +
      `${Math.round(rec.durationMs / 1000)}s`);
    if (MODE === 'targeted' && rec.outcome === 'dead') {
      const r = await probeRestart(spec.seed).catch((e) => ({ restartOk: false, why: String(e) }));
      restarts.push({ afterAttempt: i + 1, ...r });
      log('restart probe:', JSON.stringify(r));
      save();
    }
  }

  const agg = policy.aggregate(attempts);
  meta.finishedAt = new Date().toISOString();
  meta.pageExceptions = pageExceptions.length;
  save();
  writeResultsMd(meta, attempts, restarts, agg);
  log('aggregate overall:', JSON.stringify(agg.overall));

  try { await Promise.race([send('Browser.close'), sleep(3000)]); } catch (e) { log('Browser.close:', e.message); }
  await sleep(800);
  try { ws.close(); } catch { /* already closed */ }
  if (electronProc && !electronProc.killed) {
    try { process.kill(-electronProc.pid, 'SIGTERM'); } catch (e) { /* already gone */ }
  }
  fs.writeFileSync(path.join(OUT, 'phase8-ws4-driver.log'), logLines.join('\n') + '\n');
  log('DONE. attempts=' + attempts.length + ' pageExceptions=' + pageExceptions.length);
}

function writeResultsMd(meta, attempts, restarts, agg) {
  const pct = (x) => (x * 100).toFixed(1) + '%';
  const avg = (x) => (Math.round(x * 10) / 10).toString();
  let md = '# Phase 8 WS-4 — Live input-driven attempts (LIVE-INPUT measurements)\n\n';
  md += 'Driver: `' + meta.driver + '` · mode `' + meta.mode + '` · policy: ' + meta.policy + '\n\n';
  md += '| Field | Value |\n|---|---|\n';
  md += '| Game version | ' + meta.gameVersion + ' |\n';
  md += '| Revision | ' + meta.revision + ' |\n';
  md += '| Electron | ' + meta.electron + ' (' + meta.electronVersion + ') — ' + meta.platform + ' |\n';
  md += '| Turn cap | ' + meta.turnCap + ' (D-8.9 justification: a 25-floor win needs far more than the 600-turn sim cap; runs ending at the cap are STALLED) |\n';
  md += '| Time cap / attempt | ' + meta.timeCapMs + ' ms |\n';
  md += '| Step delay | ' + meta.stepMs + ' ms between real key events |\n';
  md += '| Started | ' + meta.startedAt + ' |\n';
  md += '| Finished | ' + (meta.finishedAt || '-') + ' |\n';
  md += '| Page exceptions | ' + meta.pageExceptions + ' |\n\n';
  md += '> These are LIVE-INPUT measurements only (real key/mouse events into the real Electron game). ';
  md += 'They are NEVER merged with the seeded-sim numbers (WS-3) or the historical statistics (D-8.1).\n\n';
  md += '## Aggregate — overall\n\n';
  const o = agg.overall;
  md += '| attempts | wins | deaths | stalled | setup-failed | win rate | mean floors | mean turns | mean dmg dealt | mean dmg taken | mean kills |\n|---|---|---|---|---|---|---|---|---|---|---|\n';
  md += `| ${o.attempts} | ${o.wins} | ${o.deaths} | ${o.stalled} | ${o.setupFailed} | ${pct(o.winRate)} | ${avg(o.meanFloors)} | ${avg(o.meanTurns)} | ${avg(o.meanDamageDealt)} | ${avg(o.meanDamageTaken)} | ${avg(o.meanKills)} |\n\n`;
  md += 'Death causes (overall): ' + JSON.stringify(o.deathCauses) + '\n\n';
  md += '## Aggregate — per difficulty\n\n';
  md += '| difficulty | attempts | wins | deaths | stalled | win rate | mean floors | mean turns |\n|---|---|---|---|---|---|---|---|\n';
  Object.keys(agg.byDifficulty).forEach((k) => {
    const c = agg.byDifficulty[k];
    md += `| ${k} | ${c.attempts} | ${c.wins} | ${c.deaths} | ${c.stalled} | ${pct(c.winRate)} | ${avg(c.meanFloors)} | ${avg(c.meanTurns)} |\n`;
  });
  md += '\n## Aggregate — per class\n\n';
  md += '| class | attempts | wins | deaths | stalled | win rate | mean floors | mean turns |\n|---|---|---|---|---|---|---|---|\n';
  Object.keys(agg.byClass).forEach((k) => {
    const c = agg.byClass[k];
    md += `| ${k} | ${c.attempts} | ${c.wins} | ${c.deaths} | ${c.stalled} | ${pct(c.winRate)} | ${avg(c.meanFloors)} | ${avg(c.meanTurns)} |\n`;
  });
  md += '\n## Aggregate — per difficulty × class cell\n\n';
  md += '| cell | attempts | wins | deaths | stalled | win rate | mean floors | mean turns | death causes |\n|---|---|---|---|---|---|---|---|---|\n';
  Object.keys(agg.byCell).forEach((k) => {
    const c = agg.byCell[k];
    md += `| ${k} | ${c.attempts} | ${c.wins} | ${c.deaths} | ${c.stalled} | ${pct(c.winRate)} | ${avg(c.meanFloors)} | ${avg(c.meanTurns)} | ${JSON.stringify(c.deathCauses)} |\n`;
  });
  if (restarts.length) {
    md += '\n## Targeted restart probes\n\n';
    restarts.forEach((r) => { md += '- after attempt ' + r.afterAttempt + ': ' + JSON.stringify(r) + '\n'; });
  }
  md += '\n## Per-attempt table\n\n';
  md += '| # | seed | difficulty | class | outcome | floors | turns | kills | dmg dealt | dmg taken | potions | gold | weapon | relics | death cause | killer | stall reason | duration s |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n';
  attempts.forEach((a) => {
    md += `| ${a.attempt} | ${a.seed} | ${a.difficulty} | ${a.class} | ${a.outcome} | ${a.floorsReached} | ${a.turns} | ${a.kills} | ${a.damageDealt} | ${a.damageTaken} | ${a.potionsUsed} | ${a.gold} | ${a.equipment ? a.equipment.weapon : ''} | ${(a.equipment && a.equipment.relics ? a.equipment.relics.join(',') : '')} | ${a.deathCause || ''} | ${a.killerName || ''} | ${a.stallReason || ''} | ${Math.round(a.durationMs / 1000)} |\n`;
  });
  md += '\n## Notes\n\n';
  md += '- Turn cap ' + meta.turnCap + ': runs ending at the cap are STALLED (D-8.9).\n';
  md += '- Stalled states and invalid transitions are recorded per attempt in phase8-ws4-attempts.json.\n';
  md += '- Setup-failed attempts (seed/class/difficulty could not be established via real input) are counted separately and never counted as wins, deaths, or stalls.\n';
  fs.writeFileSync(path.join(OUT, 'phase8-ws4-results.md'), md);
}

main().catch((e) => {
  console.error('DRIVER ERROR:', e);
  if (electronProc && !electronProc.killed) {
    try { process.kill(-electronProc.pid, 'SIGTERM'); } catch { /* already gone */ }
  }
  try { fs.writeFileSync(path.join(OUT, 'phase8-ws4-driver.log'), logLines.join('\n') + '\n'); } catch { /* out dir may not exist */ }
  process.exit(1);
});

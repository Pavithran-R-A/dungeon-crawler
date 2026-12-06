'use strict';
// THE MOSSY CRYPT — Phase 4 WS-2 (Daily + seeded runs) harness.
//
// Proves the WS-2 deliverable: src/core/daily.js + the patch spec
// docs/release/PHASE4-PATCHES-ws2.md.
//
// The patch spec is the single source of truth for the shared-file code:
// this harness extracts its `@patch-block` fenced blocks, applies them to
// a booted game (full-function replacements are eval'd; insertions are
// spliced into the live function via toString), and then proves the
// behaviour. If the spec code is wrong, this harness fails — that is the
// point: the coordinator must apply the spec exactly as written.
//
//   S   spec blocks present + anchors match the unpatched tree
//   A   dailySeedForDate: pure UTC-date -> YYYYMMDD integer
//   B   parseSeedInput: accepts plain digits, rejects the rest
//   C   pending seed: set / get / consume-once
//   D   resetRun seed seam: same seed => identical dungeon; seeds differ
//   E   seeded determinism: same seed + same actions = same state
//   F   player-entered seed reproduces the same dungeon
//   G   daily run: startDailyRun / Y key / Daily button / dispatcher gate
//   H   seed-box wiring: typed seed starts a seeded run, then clears
//   I   daily-best: records, improves, never records a non-daily run
//   J   daily-best survives a meta round-trip; sanitize drops bad entries
//   K   end screen shows the true build (class + weapon + relics + seed)
//   L   start-screen daily display shows the true seed + best
//
// Usage: node tests/harness/mc-phase4-ws2.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SPEC = path.join(ROOT, 'docs', 'release', 'PHASE4-PATCHES-ws2.md');

const failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (ok) passes++; else failures.push(name);
};

// ============ Read the patch spec; extract @patch-block code ============
const specText = fs.readFileSync(SPEC, 'utf8');
function block(name) {
  const re = new RegExp('```js @patch-block ' + name + '\\n([\\s\\S]*?)```');
  const m = specText.match(re);
  if (!m) { check('spec block present: ' + name, false, 'not found in ' + SPEC); return ''; }
  return m[1];
}
const B = {};
for (const n of ['resetRun', 'endRun', 'defaultMeta', 'sanitizeMeta', 'showEnd',
  'updateDailyDisplay', 'bindings', 'dispatchAction-insert', 'keydown-insert',
  'startGame', 'boot-insert']) B[n] = block(n);
check('spec: all 11 @patch-block blocks present',
  Object.values(B).every((b) => b.length > 0));

// ============ Boot stub (adapted from mc-phase3-integration.cjs) ============
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], value: '',
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => ctxStub,
  };
  return el;
}
const gradStub = { addColorStop: () => {} };
const ctxStub = new Proxy({}, {
  get: (t, p) => {
    if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => gradStub;
    if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
    if (p === 'measureText') return () => ({ width: 10 });
    if (typeof p === 'string') return (...a) => undefined;
    return undefined;
  },
  set: () => true,
});
function boot() {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'sumTurns',
    'runSummaryLine', 'newAchievementsLine', 'buildSummaryLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke', 'merchantOverlay',
    'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1', 'merchantBuy2',
    'merchantRerollBtn', 'merchantCloseBtn', 'seedInput', 'dailyBtn', 'dailyInfo'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  const docListeners = {};
  const documentStub = {
    getElementById: (id) => elements[id] || (elements[id] = makeEl(id)),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docListeners[t] = docListeners[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
  };
  const sandbox = {
    console, Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null, addEventListener: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const { gameScript } = require('./load-game.cjs');
  const dailySrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'daily.js'), 'utf8');
  // daily.js is not in load-order.json yet (coordinator registers it);
  // append it explicitly, exactly as the design doc prescribes for WS tests.
  vm.runInContext(gameScript() + '\n// ---- src/core/daily.js ----\n' + dailySrc,
    sandbox, { filename: 'game+daily' });
  sandbox.__elements = elements;
  sandbox.__docListeners = docListeners;
  return sandbox;
}

// Apply a full-function replacement block from the spec.
function applyFull(G, fnName, blockName) {
  try {
    vm.runInContext(B[blockName], G, { filename: 'patch-' + blockName });
    check('patch applied: ' + blockName + ' -> ' + fnName, true);
  } catch (e) {
    check('patch applied: ' + blockName + ' -> ' + fnName, false, e.message);
  }
}
// Splice an insertion block into a live function via its source text.
function applyInsert(G, fnName, anchor, insertion, label) {
  const src = G[fnName].toString();
  const first = src.indexOf(anchor);
  const ok = first !== -1 && src.indexOf(anchor, first + 1) === -1;
  check('patch anchor present once: ' + label, ok);
  if (!ok) return;
  const patched = src.slice(0, first) + insertion + '\n' + src.slice(first);
  try {
    vm.runInContext(fnName + ' = ' + patched, G, { filename: 'patch-' + label });
    check('patch applied: ' + label, true);
  } catch (e) {
    check('patch applied: ' + label, false, e.message);
  }
}

const G = boot();

// ============ S: spec anchors match the unpatched tree ============
const stateSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'state.js'), 'utf8');
const serSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'serialization.js'), 'utf8');
const ifaceSrc = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'interface.js'), 'utf8');
const inputSrc = fs.readFileSync(path.join(ROOT, 'src', 'platform', 'input.js'), 'utf8');
const persistSrc = fs.readFileSync(path.join(ROOT, 'src', 'platform', 'persistence.js'), 'utf8');
const bootSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'boot.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
check('S1 state.js anchor: resetRun(classId) unpatched',
  stateSrc.includes('function resetRun(classId){'));
check('S2 serialization.js anchor: endRun recordRun block',
  serSrc.includes('if(typeof recordRun === "function") recordRun(summary);'));
check('S3 interface.js anchor: showEnd signature',
  ifaceSrc.includes('function showEnd(win, title, sub){'));
check('S4 input.js anchor: startGame signature',
  inputSrc.includes('function startGame(){'));
check('S5 input.js anchor: dispatchAction menu gate',
  inputSrc.includes('if(gameState !== "playing") return false; // menus: only "start" gets through'));
check('S6 input.js anchor: keydown final else (move branch)',
  inputSrc.includes('  } else {\n    var d = DIRS[action];'));
check('S7 input.js anchor: BINDINGS merchant line',
  inputSrc.includes('m: "merchant", b: "bomb", n: "bandage", v: "smoke"'));
check('S8 persistence.js anchor: defaultMeta runs line',
  persistSrc.includes('    totals:newTotals(),\n    runs:[]'));
check('S9 boot.js anchor: updateClassDisplay() call',
  bootSrc.includes('updateClassDisplay(); // Phase 3 WS-2: show the class list on the start screen'));
check('S10 index.html anchor: Difficulty controls line',
  htmlSrc.includes('<div class="controls"><div><b>Difficulty</b> — <span id="diffName">Wanderer</span>'));
check('S11 index.html anchor: runSummaryLine div',
  htmlSrc.includes('<div id="runSummaryLine"></div>'));
check('S12 index.html anchor: persistence.js script tag',
  htmlSrc.includes('<script src="../src/platform/persistence.js"></script>'));
check('S13 spec HTML patch adds #seedInput, #dailyBtn, #dailyInfo, #buildSummaryLine',
  specText.includes('id="seedInput"') && specText.includes('id="dailyBtn"')
  && specText.includes('id="dailyInfo"') && specText.includes('id="buildSummaryLine"'));

// ---- Apply the spec's patches to the booted game ----
applyFull(G, 'resetRun', 'resetRun');
applyFull(G, 'endRun', 'endRun');
applyFull(G, 'showEnd', 'showEnd');
applyFull(G, 'startGame', 'startGame');
applyFull(G, 'defaultMeta', 'defaultMeta');
applyFull(G, '_sanitizeMeta', 'sanitizeMeta');
applyFull(G, 'updateDailyDisplay', 'updateDailyDisplay');
applyInsert(G, 'dispatchAction',
  '  if(gameState !== "playing") return false; // menus: only "start" gets through',
  B['dispatchAction-insert'],
  'dispatchAction daily branch');
(function patchKeydown() {
  const handlers = G.__docListeners.keydown || [];
  check('keydown handler captured at boot', handlers.length === 1, 'got ' + handlers.length);
  if (handlers.length !== 1) return;
  const src = handlers[0].toString();
  const anchor = '  } else {\n    var d = DIRS[action];';
  const first = src.indexOf(anchor);
  check('keydown patch anchor present once', first !== -1 && src.indexOf(anchor, first + 1) === -1);
  if (first === -1) return;
  const patched = src.slice(0, first) + B['keydown-insert'] + '\n' + src.slice(first);
  try {
    vm.runInContext('__patchedKeydown = ' + patched, G, { filename: 'patch-keydown' });
    handlers[0] = G.__patchedKeydown;
    check('patch applied: keydown daily branch', true);
  } catch (e) {
    check('patch applied: keydown daily branch', false, e.message);
  }
})();
// BINDINGS block in the spec is a fragment of the object literal, not a
// standalone statement: verify its text names the mapping, then apply it.
check('spec bindings block maps y -> daily', B.bindings.includes('y: "daily"'));
check('key y is unconflicted before patch', G.BINDINGS.y === undefined);
G.BINDINGS.y = 'daily';
check('BINDINGS.y is daily after patch', G.BINDINGS.y === 'daily');
// Boot wiring: eval the standalone boot-insert block (in the real game it
// runs inside boot.js at load; here the game already booted).
try {
  vm.runInContext(B['boot-insert'], G, { filename: 'patch-boot-insert' });
  check('patch applied: boot-insert (seed/daily wiring)', true);
} catch (e) {
  check('patch applied: boot-insert (seed/daily wiring)', false, e.message);
}

function fireKey(key, repeat = false) {
  const ev = { key, repeat, preventDefault: () => {} };
  for (const fn of (G.__docListeners.keydown || [])) fn(ev);
}

// Canonical dungeon snapshot (grid + entities + stream position).
function snapshot(Gg) {
  const byKeys = (arr, keys) => arr.slice().sort((a, b) => {
    for (const k of keys) { if (a[k] < b[k]) return -1; if (a[k] > b[k]) return 1; }
    return 0;
  });
  return JSON.stringify({
    grid: Gg.grid,
    enemies: byKeys(Gg.enemies, ['type', 'x', 'y']).map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp, maxhp: e.maxhp, elite: !!e.elite, boss: !!e.boss })),
    items: byKeys(Gg.items, ['kind', 'x', 'y']).map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx, amt: i.amt })),
    stairs: Gg.stairs, px: Gg.player.x, py: Gg.player.y,
    gold: Gg.gold, kills: Gg.kills, rngState: Gg.RNG._state,
  });
}
// Deterministic drive policy: drink when hurt, else step toward the first
// open direction in order right/down/left/up.
function drive(Gg, steps) {
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  for (let n = 0; n < steps && Gg.gameState === 'playing'; n++) {
    if (Gg.player.hp < 20 && Gg.player.potions > 0) { Gg.dispatchAction('drink'); continue; }
    let moved = false;
    for (const [dx, dy] of dirs) {
      if (Gg.isFloor(Gg.player.x + dx, Gg.player.y + dy)) {
        Gg.dispatchAction('move', { dx, dy }); moved = true; break;
      }
    }
    if (!moved) break;
  }
}

// ============ A: dailySeedForDate ============
check('A1 dailySeedForDate(2026-12-04 UTC) is 20261204',
  G.dailySeedForDate(new Date(Date.UTC(2026, 11, 4, 0, 0, 0))) === 20261204);
check('A2 dailySeedForDate pads single-digit month/day (2026-01-05 -> 20260105)',
  G.dailySeedForDate(new Date(Date.UTC(2026, 0, 5, 12, 0, 0))) === 20260105);
check('A3 dailySeedForDate(2026-12-31) is 20261231',
  G.dailySeedForDate(new Date(Date.UTC(2026, 11, 31, 23, 59, 59))) === 20261231);
check('A4 UTC boundary: 23:00 Dec 3 UTC and 00:30 Dec 4 UTC differ',
  G.dailySeedForDate(new Date(Date.UTC(2026, 11, 3, 23, 0, 0))) === 20261203
  && G.dailySeedForDate(new Date(Date.UTC(2026, 11, 4, 0, 30, 0))) === 20261204);
check('A5 same UTC date, different times => same seed (pure function)',
  G.dailySeedForDate(new Date(Date.UTC(2026, 11, 4, 0, 0, 1)))
  === G.dailySeedForDate(new Date(Date.UTC(2026, 11, 4, 23, 59, 59))));
check('A6 dailyDateKey zero-pads to an 8-char string',
  G.dailyDateKey(new Date(Date.UTC(2026, 0, 5))) === '20260105'
  && G.dailyDateKey(new Date(Date.UTC(2026, 11, 4))) === '20261204');

// ============ B: parseSeedInput ============
check('B1 parseSeedInput("20261204") is 20261204', G.parseSeedInput('20261204') === 20261204);
check('B2 parseSeedInput("  777  ") trims to 777', G.parseSeedInput('  777  ') === 777);
check('B3 parseSeedInput("0") normalises to 1 (RNG degenerate state)',
  G.parseSeedInput('0') === 1);
check('B4 parseSeedInput("") is null', G.parseSeedInput('') === null);
check('B5 parseSeedInput("abc") is null', G.parseSeedInput('abc') === null);
check('B6 parseSeedInput("12x") is null', G.parseSeedInput('12x') === null);
check('B7 parseSeedInput("-5") is null (no silent wrap)', G.parseSeedInput('-5') === null);
check('B8 parseSeedInput(null/undefined) is null',
  G.parseSeedInput(null) === null && G.parseSeedInput(undefined) === null);
check('B9 parseSeedInput(42) accepts a number', G.parseSeedInput(42) === 42);

// ============ C: pending seed ============
check('C1 pending seed starts null', G.getPendingSeed() === null);
G.setPendingSeed(777);
check('C2 setPendingSeed(777) / getPendingSeed() round-trips', G.getPendingSeed() === 777);
check('C3 consumePendingSeed returns 777 and clears',
  G.consumePendingSeed() === 777 && G.getPendingSeed() === null);
check('C4 consumePendingSeed with none pending returns undefined',
  G.consumePendingSeed() === undefined);
check('C5 setPendingSeed("x") clears to null', G.setPendingSeed('x') === null);

// ============ D: resetRun seed seam ============
G.resetRun('knight', 20261204);
const snapD1 = snapshot(G);
G.resetRun('knight', 20261204);
const snapD2 = snapshot(G);
check('D1 same seed => identical dungeon snapshot', snapD1 === snapD2);
G.resetRun('knight', 20261205);
const snapD3 = snapshot(G);
check('D2 different seed => different dungeon', snapD1 !== snapD3,
  'grids ' + (JSON.parse(snapD1).grid === JSON.parse(snapD3).grid ? 'same' : 'differ'));
check('D3 getRunSeed reports the seeded run seed', G.getRunSeed() === 20261205);
G.resetRun('knight', '424242');
check('D4 string seed works through the seam', G.getRunSeed() === 424242);
G.resetRun('knight', 0);
check('D5 seed 0 normalises to 1 via RNG.setSeed', G.getRunSeed() === 1);
G.resetRun('knight');
check('D6 no seed => random run (positive integer seed)',
  Number.isInteger(G.getRunSeed()) && G.getRunSeed() >= 1);
G.resetRun('knight', null);
check('D7 null seed => random run', Number.isInteger(G.getRunSeed()) && G.getRunSeed() >= 1);
G.resetRun('knight', '');
check('D8 empty-string seed => random run', Number.isInteger(G.getRunSeed()) && G.getRunSeed() >= 1);
G.resetRun('rogue', 20261204);
check('D9 seed seam keeps the class (rogue, not knight)', G.player.classId === 'rogue');

// ============ E: seeded determinism with actions ============
G.resetRun('knight', 4242);
drive(G, 40);
const snapE1 = snapshot(G);
G.resetRun('knight', 4242);
drive(G, 40);
const snapE2 = snapshot(G);
check('E1 same seed + same 40 actions => identical state', snapE1 === snapE2);
G.resetRun('knight', 4243);
drive(G, 40);
const snapE3 = snapshot(G);
check('E2 different seed + same actions => different state', snapE1 !== snapE3);

// ============ F: player-entered seed reproduces the dungeon ============
G.setPendingSeed(G.parseSeedInput('20261204'));
G.startGame();
const snapF1 = snapshot(G);
check('F1 typed seed 20261204 starts a run with that seed', G.getRunSeed() === 20261204);
G.resetRun('knight', 20261204);
const snapF2 = snapshot(G);
check('F2 typed-seed run matches a direct seeded run', snapF1 === snapF2);
check('F3 pending seed is consumed by start (not reused)',
  G.getPendingSeed() === null);

// ============ G: daily run ============
const todaySeed = G.dailySeedForDate(new Date());
G.gameState = 'start';
check('G1 startDailyRun starts with today\'s daily seed',
  G.startDailyRun() === true && G.gameState === 'playing' && G.getRunSeed() === todaySeed,
  'seed=' + G.getRunSeed() + ' expected=' + todaySeed);
check('G2 startDailyRun while playing refuses', G.startDailyRun() === false);
check('G3 dispatchAction("daily") while playing is ignored',
  G.dispatchAction('daily') === false && G.getRunSeed() === todaySeed);
G.gameState = 'start';
fireKey('y');
check('G4 Y key on the start screen starts the daily run',
  G.gameState === 'playing' && G.getRunSeed() === todaySeed);
const turnsBeforeY = G.turnCount;
fireKey('y');
check('G5 Y key while playing spends no turn and restarts nothing',
  G.gameState === 'playing' && G.turnCount === turnsBeforeY && G.getRunSeed() === todaySeed);
G.gameState = 'start';
fireKey('y', true);
check('G6 held Y (repeat) does not start', G.gameState === 'start');
G.__elements.dailyBtn._handlers.click[0]();
check('G7 Daily button starts the daily run',
  G.gameState === 'playing' && G.getRunSeed() === todaySeed);
G.gameState = 'dead';
fireKey('y');
check('G8 Y key on the end screen starts a daily run',
  G.gameState === 'playing' && G.getRunSeed() === todaySeed);

// ============ H: seed-box wiring ============
G.gameState = 'start';
G.__elements.seedInput.value = '777';
G.__elements.seedInput._handlers.input[0]({ target: G.__elements.seedInput });
check('H1 typing 777 in the seed box sets the pending seed', G.getPendingSeed() === 777);
G.dispatchAction('start');
check('H2 Enter starts a run with the typed seed 777',
  G.gameState === 'playing' && G.getRunSeed() === 777);
check('H3 typed seed is cleared after the start', G.getPendingSeed() === null);
G.gameState = 'start';
G.__elements.seedInput.value = 'abc';
G.__elements.seedInput._handlers.input[0]({ target: G.__elements.seedInput });
check('H4 invalid seed input clears the pending seed', G.getPendingSeed() === null);

// ============ I: daily-best recording ============
// MC-075/MC-076 contract update (ws-mc9-economy-daily): a run records
// a daily best ONLY via startDailyRun() (explicit daily identity +
// fixed Knight/Wanderer/no-boon config). The old seed-only checks
// below drove daily runs through resetRun('knight', todaySeed) —
// i.e. through the custom-seed path, which no longer records. The
// outcomes asserted are unchanged (record / improve / tie-stands /
// win-beats-loss); only the entry point is now the genuine daily.
G.resetMeta();
const todayKey = G.dailyDateKey(new Date());
check('I1 no daily best recorded yet today', G.getDailyBest() === null);
G.gameState = 'start'; // startDailyRun gates on a run already playing
G.startDailyRun();
G.floorNum = 7; G.kills = 42;
const sumI1 = G.endRun(false);
check('I2 a daily run ending records the daily best',
  sumI1.seed === todaySeed && G.getDailyBest() !== null
  && G.getDailyBest().floorsReached === 7 && G.getDailyBest().kills === 42
  && G.getDailyBest().won === false && G.getDailyBest().date === todayKey,
  JSON.stringify(G.getDailyBest()));
check('I3 recordDailyResult returns false for a worse result',
  G.recordDailyResult({ isDaily: true, classId: 'knight', difficultyId: 'wanderer', startingBoonId: 'none', seed: todaySeed, floorsReached: 3, kills: 1, wins: 0 }) === false
  && G.getDailyBest().floorsReached === 7);
G.gameState = 'dead';
G.startDailyRun();
G.floorNum = 9; G.kills = 50;
G.endRun(false);
check('I4 a deeper daily run improves the best',
  G.getDailyBest().floorsReached === 9 && G.getDailyBest().kills === 50);
check('I5 a tie does not overwrite (first best stands)',
  G.recordDailyResult({ isDaily: true, classId: 'knight', difficultyId: 'wanderer', startingBoonId: 'none', seed: todaySeed, floorsReached: 9, kills: 50, wins: 0 }) === false
  && G.getDailyBest().floorsReached === 9);
G.gameState = 'dead';
G.startDailyRun();
G.floorNum = 5; G.kills = 1;
G.endRun(true);
check('I6 a win beats a deeper loss',
  G.getDailyBest().won === true && G.getDailyBest().floorsReached === 5);
check('I7 a deeper loss never beats a recorded win',
  G.recordDailyResult({ isDaily: true, classId: 'knight', difficultyId: 'wanderer', startingBoonId: 'none', seed: todaySeed, floorsReached: 25, kills: 99, wins: 0 }) === false
  && G.getDailyBest().won === true);
check('I8 getDailyBest accepts Date / "YYYYMMDD" / YYYYMMDD',
  JSON.stringify(G.getDailyBest(new Date())) === JSON.stringify(G.getDailyBest())
  && JSON.stringify(G.getDailyBest(todayKey)) === JSON.stringify(G.getDailyBest())
  && JSON.stringify(G.getDailyBest(Number(todayKey))) === JSON.stringify(G.getDailyBest()));
G.resetRun('knight', 12345);
G.floorNum = 20; G.kills = 99;
G.endRun(false);
check('I9 a non-daily run never touches the daily best',
  G.getDailyBest().won === true && G.getDailyBest().floorsReached === 5);
check('I10 recordDailyResult(null) is false, never throws',
  G.recordDailyResult(null) === false && G.recordDailyResult('nope') === false);
// MC-075: a custom-seed run whose typed seed EQUALS today's date must
// NOT enter the daily results — the old seed-only check admitted it.
G.gameState = 'dead';
G.setPendingSeed(todaySeed);
G.startGame();
G.floorNum = 20; G.kills = 99;
G.endRun(false);
check('I11 a custom-seed run with today\'s date seed never touches the daily best (MC-075)',
  G.getDailyBest().won === true && G.getDailyBest().floorsReached === 5);
// MC-075: a summary without the daily stamp is refused even with the daily seed.
check('I12 recordDailyResult refuses an unstamped summary with the daily seed (MC-075)',
  G.recordDailyResult({ seed: todaySeed, floorsReached: 25, kills: 99, wins: 1 }) === false
  && G.getDailyBest().floorsReached === 5);
// MC-076: a stamped summary with a non-fixed config is refused.
check('I13 recordDailyResult refuses a stamped summary with a non-fixed config (MC-076)',
  G.recordDailyResult({ isDaily: true, classId: 'rogue', difficultyId: 'nightmare', startingBoonId: 'none', seed: todaySeed, floorsReached: 25, kills: 99, wins: 1 }) === false
  && G.getDailyBest().floorsReached === 5);
// MC-076 config-on-entry is NOT asserted here: this harness applies
// the Phase 4 spec's sanitizeMeta patch block (spec line ~254), which
// rebuilds entries as {date, floorsReached, kills, won} and strips
// the new config fields on every loadMeta — a harness-world artifact,
// not the tree's behaviour. The tree's own sanitizer preserves the
// fields; the config-on-entry is proven by the Group D verify harness
// (verify/mc9-economy-daily-verify.cjs checks C3/C3b/C3c) against the
// unpatched tree.

// ============ J: meta round-trip + sanitize ============
const storedJson = G.storageGet(G.META_KEY);
const parsedMeta = JSON.parse(storedJson);
// MC-101: the best is stored under "YYYYMMDD|COLSxROWS" (one result
// category per layout) — resolve the entry by its date prefix.
const dailyKey = Object.keys(parsedMeta.dailyBest || {}).find((k) => k.indexOf(todayKey) === 0);
// NOTE: the `date` field on the raw entry is NOT asserted here — this
// harness runtime-patches _sanitizeMeta with the pre-MC-101 Phase 4
// spec version, which sets date to the full key (a known harness-world
// artifact; see the I-section comment). The tree's own sanitizer keeps
// `date` as the pure date and `layout` as the category, proven by
// mc9-persist-94101 Q1–Q2.
check('J1 stored meta JSON carries dailyBest for today',
  dailyKey && parsedMeta.dailyBest[dailyKey].won === true);
const sanitized = G._sanitizeMeta(parsedMeta);
check('J2 _sanitizeMeta preserves a well-formed dailyBest',
  JSON.stringify(sanitized.dailyBest) === JSON.stringify(parsedMeta.dailyBest));
const reloaded = G.loadMeta();
check('J3 loadMeta round-trip keeps the daily best',
  reloaded.dailyBest && reloaded.dailyBest[dailyKey]
  && reloaded.dailyBest[dailyKey].floorsReached === 5);
const corrupt = { version: 1, dailyBest: {
  '20261204': { floorsReached: 'seven', kills: 1, won: false },
  '20261205': { floorsReached: 3, kills: 2, won: true },
}, totals: {}, runs: [] };
const sCorrupt = G._sanitizeMeta(corrupt);
check('J4 _sanitizeMeta drops a mistyped entry, keeps a valid one',
  sCorrupt.dailyBest['20261204'] === undefined
  && sCorrupt.dailyBest['20261205'] && sCorrupt.dailyBest['20261205'].floorsReached === 3);
check('J5 defaultMeta() includes an empty dailyBest',
  JSON.stringify(G.defaultMeta().dailyBest) === '{}');
check('J6 saveMeta/loadMeta round-trip keeps the best',
  G.saveMeta(G.loadMeta()) === true
  && G.loadMeta().dailyBest[todayKey].won === true);

// ============ K: end-screen build summary ============
G.resetRun('knight', 777);
const relicA = G.RELICS[0].id, relicB = G.RELICS[1].id;
G.applyRelic(G.player, relicA);
G.applyRelic(G.player, relicB);
G.player.weaponIdx = 5;
const weaponName = G.WEAPONS[5].name;
G.showEnd(false, 'You Died', 'The crypt keeps its secrets.');
const bsText = G.__elements.buildSummaryLine.textContent;
check('K1 build summary names the class', bsText.includes('Knight'), bsText);
check('K2 build summary names the weapon', bsText.includes(weaponName), bsText);
check('K3 build summary names both relics',
  bsText.includes(G.getRelic(relicA).name) && bsText.includes(G.getRelic(relicB).name), bsText);
check('K4 build summary names difficulty + seed',
  bsText.includes('Wanderer') && bsText.includes('Seed 777'), bsText);
G.resetRun('rogue', 888);
G.showEnd(false, 'You Died', 'The crypt keeps its secrets.');
const bsText2 = G.__elements.buildSummaryLine.textContent;
check('K5 no relics reads "No relics", class + seed still shown',
  bsText2.includes('No relics') && bsText2.includes('Rogue') && bsText2.includes('Seed 888'), bsText2);

// ============ L: start-screen daily display ============
G.updateDailyDisplay();
const diText = G.__elements.dailyInfo.textContent;
check('L1 daily display shows today\'s true seed',
  diText.includes('Daily run') && diText.includes(String(todaySeed)), diText);
check('L2 daily display shows today\'s recorded best',
  diText.includes("Today's best") && diText.includes('Floor 5'), diText);

// ============ Summary ============
console.log('\n' + passes + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — FAILURES: ' + failures.join('; ') : ''));
process.exit(failures.length ? 1 : 0);

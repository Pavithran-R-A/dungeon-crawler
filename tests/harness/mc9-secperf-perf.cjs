'use strict';
// THE MOSSY CRYPT — W-SEC-PERF: performance measurement harness (§20).
//
// Measures, on THIS machine only (Linux VM — never Windows/hardware
// numbers): vm boot time, dungeon-generation time per floor band,
// enemy-AI turn cost, full-turn dispatch cost, memory over an extended
// generation session, repeated-restart cost + determinism.
//
// Method: the real game code (src/ via tests/harness/load-game.cjs)
// booted in a vm sandbox with the same stub DOM as mc-phase8-ws2.cjs
// (stub canvas ctx, no AudioContext, performance.now() pinned to 0
// inside the sandbox — all timings are taken OUTSIDE the sandbox with
// perf_hooks, so the stub clock cannot skew results). Nothing in the
// game is modified; this harness only reads and calls public seams
// (resetRun / genFloor / enemyTurn / dispatchAction).
//
// Usage: node tests/harness/mc9-secperf-perf.cjs
// Writes JSON results to $MC9_SECPERF_OUT or
// ~/workspace/dungeon-crawler-release-mission/mc9-secperf-perf-results.json
// Exits 0 when every measurement completes (this is a measurement
// harness, not a pass/fail gate — numbers are reported, not asserted).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { performance } = require('perf_hooks');

const ROOT = path.join(__dirname, '..', '..');
const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const script = gameScript();
void loadOrder; void gameHtml;

let COMMIT = 'unknown';
try { COMMIT = require('child_process').execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8' }).trim(); } catch (e) { /* not a git checkout */ }

// ---------- vm boot (same stub DOM as mc-phase8-ws2.cjs) ----------
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90,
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
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'seedInput', 'dailyBtn', 'dailyInfo', 'boonLine', 'inventoryBody', 'achievementsBody',
    'statsBody', 'runsBody', 'pauseOverlay', 'inventoryOverlay', 'achievementsOverlay',
    'statsOverlay', 'tutorialOverlay', 'creditsOverlay', 'merchantTitle'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
  };
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'mc9-secperf-perf' });
  return sandbox;
}

// ---------- stats ----------
function stats(arr) {
  if (!arr.length) return { n: 0, mean: null, p50: null, p95: null, max: null, min: null };
  const s = arr.slice().sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, mean: +mean.toFixed(4), p50: +q(0.5).toFixed(4), p95: +q(0.95).toFixed(4), max: +s[s.length - 1].toFixed(4), min: +s[0].toFixed(4) };
}
function mem() {
  const m = process.memoryUsage();
  return { rssMB: +(m.rss / 1048576).toFixed(1), heapUsedMB: +(m.heapUsed / 1048576).toFixed(1), heapTotalMB: +(m.heapTotal / 1048576).toFixed(1) };
}
function floorFingerprint(G) {
  return JSON.stringify({
    grid: G.grid,
    enemies: (G.enemies || []).map((e) => [e.type, e.x, e.y, e.hp]),
    items: (G.items || []).map((i) => [i.kind, i.x, i.y]),
    stairs: G.stairs, merchant: G.merchant ? [G.merchant.x, G.merchant.y] : null,
  });
}

const results = {
  commit: COMMIT, node: process.version, date: new Date().toISOString(),
  machine: { cpu: 'see report (read from /proc/cpuinfo)', platform: process.platform, arch: process.arch },
};
const OUT_PATH = process.env.MC9_SECPERF_OUT ||
  '/home/hatch/workspace/dungeon-crawler-release-mission/mc9-secperf-perf-results.json';
const T0 = Date.now();
function progress(section) {
  console.log('[progress ' + ((Date.now() - T0) / 1000).toFixed(1) + 's] ' + section + ' — partial results flushed');
  fs.writeFileSync(OUT_PATH, JSON.stringify(results, null, 2) + '\n');
}

// ---------- A. vm boot time ----------
{
  const boots = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    boot();
    boots.push(performance.now() - t0);
  }
  results.bootMs = stats(boots);
  console.log('A boot (vm load+run of all game scripts, n=5):', JSON.stringify(results.bootMs));
  progress('A boot done');
}

// ---------- B. generation time per floor band ----------
const G = boot();
{
  const BANDS = { '1-5': [], '6-10': [], '11-15': [], '16-20': [], '21-25': [] };
  const attempts = [];
  const WALKS = 12;
  for (let w = 0; w < WALKS; w++) {
    const seed = 1000003 + w * 7919;
    G.setDifficulty('wanderer');
    G.resetRun('knight', seed);
    for (let f = 1; f <= 25; f++) {
      G.floorNum = f;
      const t0 = performance.now();
      G.genFloor();
      const dt = performance.now() - t0;
      const band = f <= 5 ? '1-5' : f <= 10 ? '6-10' : f <= 15 ? '11-15' : f <= 20 ? '16-20' : '21-25';
      BANDS[band].push(dt);
      attempts.push(G.lastGenAttempts);
    }
  }
  results.generationMsPerBand = {};
  for (const b of Object.keys(BANDS)) results.generationMsPerBand[b] = stats(BANDS[b]);
  const att = {};
  for (const a of attempts) att[a] = (att[a] || 0) + 1;
  results.generationAttempts = att; // lastGenAttempts histogram over 300 floors
  console.log('B generation ms per band (n=60/band, 12 walks x 25 floors):');
  for (const b of Object.keys(BANDS)) console.log('  floors ' + b + ':', JSON.stringify(results.generationMsPerBand[b]));
  console.log('  genFloor attempts histogram (300 floors):', JSON.stringify(att));
  progress('B generation done');
}

// ---------- C. enemy-AI turn cost ----------
{
  const perFloor = {};
  for (const f of [8, 15, 22]) {
    G.setDifficulty('wanderer');
    G.resetRun('knight', 424242 + f);
    G.floorNum = f;
    G.genFloor();
    const enemyCount = G.enemies.length;
    const times = [];
    let regen = 0;
    for (let i = 0; i < 150; i++) {
      if (G.gameState !== 'playing' || !G.player || G.player.hp <= 0) {
        G.resetRun('knight', 424242 + f + i);
        G.floorNum = f;
        G.genFloor();
        regen++;
        continue;
      }
      const t0 = performance.now();
      G.enemyTurn();
      times.push(performance.now() - t0);
    }
    perFloor['floor' + f] = Object.assign({ enemies: enemyCount, regens: regen }, stats(times));
  }
  results.enemyTurnMs = perFloor;
  console.log('C enemyTurn() ms per call (n=150/floor):');
  for (const k of Object.keys(perFloor)) console.log('  ' + k + ':', JSON.stringify(perFloor[k]));
  progress('C enemy AI done');
}

// ---------- D. full-turn dispatch cost ----------
{
  G.setDifficulty('wanderer');
  G.resetRun('knight', 777001);
  G.floorNum = 3;
  G.genFloor();
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const times = [];
  let ok = 0, regen = 0;
  for (let i = 0; i < 300; i++) {
    if (G.gameState !== 'playing' || !G.player || G.player.hp <= 0) {
      G.resetRun('knight', 777001 + i);
      G.floorNum = 3;
      G.genFloor();
      regen++;
      continue;
    }
    const d = dirs[i % 4];
    const t0 = performance.now();
    const r = G.dispatchAction('move', { dx: d[0], dy: d[1] });
    times.push(performance.now() - t0);
    if (r) ok++;
  }
  results.fullTurnMs = Object.assign({ acceptedMoves: ok, regens: regen }, stats(times));
  console.log('D dispatchAction(move) ms per call (n<=300, floor 3):', JSON.stringify(results.fullTurnMs));
  progress('D full-turn done');
}

// ---------- E. memory over an extended session ----------
{
  const samples = [];
  samples.push(Object.assign({ step: 'start' }, mem()));
  G.setDifficulty('wanderer');
  for (let loop = 0; loop < 2; loop++) {
    for (let i = 0; i < 300; i++) {
      G.resetRun('knight', 900000 + loop * 1000 + i);
      G.floorNum = 1 + (i % 25);
      G.genFloor();
      if (i % 50 === 49) samples.push(Object.assign({ step: 'loop' + loop + '-gen' + (i + 1) }, mem()));
    }
    samples.push(Object.assign({ step: 'after-loop' + loop }, mem()));
    // 1500 enemy turns on a late floor inside the same session
    G.resetRun('knight', 555000 + loop);
    G.floorNum = 22;
    G.genFloor();
    for (let i = 0; i < 1500; i++) {
      if (G.gameState !== 'playing' || !G.player || G.player.hp <= 0) {
        G.resetRun('knight', 555000 + loop + i);
        G.floorNum = 22;
        G.genFloor();
        continue;
      }
      G.enemyTurn();
    }
    samples.push(Object.assign({ step: 'after-enemyTurn-x1500-loop' + loop }, mem()));
  }
  results.memorySamples = samples;
  console.log('E memory (600 gens + 3000 enemyTurns, same process):');
  for (const s of samples) console.log('  ' + s.step + ': rss ' + s.rssMB + 'MB heapUsed ' + s.heapUsedMB + 'MB heapTotal ' + s.heapTotalMB + 'MB');
  progress('E memory done');
}

// ---------- F. repeated restart + determinism ----------
{
  const times = [];
  for (let i = 0; i < 100; i++) {
    const t0 = performance.now();
    G.setDifficulty('wanderer');
    G.resetRun('knight', 31337000 + i);
    times.push(performance.now() - t0);
  }
  const fp = [];
  for (let i = 0; i < 3; i++) {
    G.setDifficulty('wanderer');
    G.resetRun('knight', 1234567);
    G.floorNum = 1;
    G.genFloor();
    fp.push(floorFingerprint(G));
  }
  results.restartMs = stats(times);
  results.determinismSameSeed = (fp[0] === fp[1] && fp[1] === fp[2]);
  console.log('F resetRun ms (n=100):', JSON.stringify(results.restartMs));
  console.log('F determinism (same seed, 3 boots, floor-1 fingerprint identical):', results.determinismSameSeed);
  progress('F restart done');
}

const outPath = OUT_PATH;
fs.writeFileSync(outPath, JSON.stringify(results, null, 2) + '\n');
console.log('results JSON: ' + outPath);
console.log('commit: ' + COMMIT);

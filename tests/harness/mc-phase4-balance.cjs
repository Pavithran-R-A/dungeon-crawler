'use strict';
// THE MOSSY CRYPT — Phase 4 WS-6 (integration revision): R-2 bounded
// seeded balance sweep.
//
// Measurement, NOT a verdict: 4 classes x 3 difficulties x 25 seeds
// (seeds 1-25, same set in every cell) = 300 seeded bot runs per
// policy, turn cap 600 per run, against the INTEGRATED Phase 4 game
// (R-1 patch + coordinator follow-on guard already applied in-tree;
// no in-memory patch application any more — the WS-6 spec anchors are
// spent). No retuning follows from these numbers.
//
// TWO policies, reported as TWO separate tables (never merged):
//   (1) drive policy (frozen, docs/release/PHASE4-DESIGN.md §5): the
//       harness drive() policy — drink when hp < 20 and potions
//       remain, else step toward the first open direction in order
//       right/down/left/up — PLUS sane boss targeting: attack an
//       adjacent boss before other targets (the Loop 3 stall lesson).
//       As measured by WS-6: 0/300 wins, 292/300 turn-cap stalls
//       (8 dead) — it measures the bot, not the game.
//   (2) BFS policy (Phase 4 integration improvement): drink when
//       hp < 20 and potions remain; attack an adjacent boss before
//       other targets; else attack any adjacent enemy; else move one
//       step toward the stairs via BFS over floor tiles (on boss
//       floors, where stairs is null, BFS toward the boss instead);
//       fall back to the first open direction when no path exists.
//       One dispatchAction per turn; a run ends won, dead, or stalled
//       (turn cap reached while still playing).
//
// Reported per class x difficulty (never merged across test types):
// attempts, wins, mean floors reached, death-cause distribution
// (classified from the killing log line), mean distinct tiles visited,
// mean turns. These are SEEDED-BOT measurements only: the bot policy
// and seeds are recorded with the numbers. Do NOT compare them with
// the live CDP-driven play numbers or the pre-mission competent-bot
// sim in docs/release/BALANCE-REPORT.md — different test types,
// drivers, seeds, and revisions. Full Phase 8 verification (10,000
// generation cases, 2,000 sims, 100 input-driven attempts) remains
// Phase 8's job.
//
// TRUNCATED-CAP-FLOOR-METRIC (MC-079, Addendum Group E): this driver is
// FROZEN at the fixed 600-turn cap on purpose and is NOT converted to
// the adaptive cap. Its cap is a controlled constant for a PAIRED
// two-policy comparison on identical seeds against the frozen Phase 4
// game — the comparison metric is mean floors / tiles / death causes,
// not a win rate. Win counts are truncated-cap floor metrics, reported
// never asserted, and must NEVER be read as a D-8.2 band claim. Current
// bands are adjudicated ONLY by adaptive-cap sweeps (mc9-step1-sweep.cjs,
// mc-phase8-ws6-cap1200.cjs). MC-082: runSweep enters through the
// canonical seeded-run entry point resetRun(cls, seed) (mc9-measure.cjs).
//
// Usage: node tests/harness/mc-phase4-balance.cjs
// Exits 0 only if each sweep completes with every run in a valid state
// (structural checks); win rates are reported, never asserted.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { gameScript } = require('./load-game.cjs');
const measure = require('./mc9-measure.cjs'); // MC-082: canonical seeded-run entry point
const script = gameScript();

// The integrated tree carries the R-1 fix + the coordinator follow-on
// guard; assert both markers are present instead of re-applying the
// (spent) spec patch in-memory.
check('SWEEP integrated game carries the R-1 blast-kill fix (blastBoss marker)',
  script.indexOf('var blastBoss = null;') !== -1);
check('SWEEP integrated game carries the coordinator follow-on guard (combat.js)',
  script.indexOf('blast boss-kill may') !== -1);

// ---------- stub DOM (same shape as mc-phase3-integration.cjs §9.2) ----------
function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], value: '',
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
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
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

function boot(sc) {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'buildSummaryLine',
    'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine',
    'boonLine', 'dailyInfo', 'seedInput', 'dailyBtn', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id, {}); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, {}),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', {}),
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
  vm.runInContext(sc, sandbox, { filename: 'mc-phase4-balance' });
  return sandbox;
}

// ---- Policy (1): documented drive() policy + sane boss targeting.
// Returns { tiles: distinct tiles visited }.
function driveSweep(G, maxTurns) {
  const seen = new Set();
  for (let s = 0; s < maxTurns; s++) {
    if (G.gameState !== 'playing') break;
    seen.add(G.player.x + ',' + G.player.y);
    if (G.player.hp < 20 && G.player.potions > 0) {
      G.dispatchAction('drink');
      continue;
    }
    let boss = null;
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.boss && G.dist(e.x, e.y, G.player.x, G.player.y) === 1) { boss = e; break; }
    }
    if (boss) {
      G.dispatchAction('move', { dx: Math.sign(boss.x - G.player.x), dy: Math.sign(boss.y - G.player.y) });
      continue;
    }
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const nx = G.player.x + dx, ny = G.player.y + dy;
      if (G.isFloor(nx, ny)) { G.dispatchAction('move', { dx, dy }); break; }
    }
  }
  return { tiles: seen.size };
}

// ---- Policy (2): BFS-guided stair-seeking policy (integration improvement).
// One BFS step toward the stairs (boss on boss floors) when no enemy is
// adjacent; attack adjacent enemies (boss first); drink at hp < 20.
function bfsStep(G, tx, ty) {
  const sx = G.player.x, sy = G.player.y;
  if (sx === tx && sy === ty) return null;
  const startK = sx + ',' + sy;
  const parent = {};
  parent[startK] = null;
  const q = [[sx, sy]];
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  let found = false;
  while (q.length && !found) {
    const cur = q.shift();
    for (let d = 0; d < 4; d++) {
      const nx = cur[0] + DIRS[d][0], ny = cur[1] + DIRS[d][1];
      const k = nx + ',' + ny;
      if (parent[k] !== undefined || !G.isFloor(nx, ny)) continue;
      parent[k] = cur[0] + ',' + cur[1];
      if (nx === tx && ny === ty) { found = true; break; }
      q.push([nx, ny]);
    }
  }
  const targetK = tx + ',' + ty;
  if (parent[targetK] === undefined) return null;
  let curK = targetK;
  while (parent[curK] !== startK) curK = parent[curK];
  const parts = curK.split(',');
  return [parseInt(parts[0], 10) - sx, parseInt(parts[1], 10) - sy];
}
function bfsSweep(G, maxTurns) {
  const seen = new Set();
  for (let s = 0; s < maxTurns; s++) {
    if (G.gameState !== 'playing') break;
    seen.add(G.player.x + ',' + G.player.y);
    if (G.player.hp < 20 && G.player.potions > 0) {
      G.dispatchAction('drink');
      continue;
    }
    let target = null;
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.boss && G.dist(e.x, e.y, G.player.x, G.player.y) === 1) { target = e; break; }
    }
    if (!target) {
      for (let i = 0; i < G.enemies.length; i++) {
        const e = G.enemies[i];
        if (G.dist(e.x, e.y, G.player.x, G.player.y) === 1) { target = e; break; }
      }
    }
    if (target) {
      G.dispatchAction('move', { dx: Math.sign(target.x - G.player.x), dy: Math.sign(target.y - G.player.y) });
      continue;
    }
    let goal = null;
    if (G.stairs) goal = { x: G.stairs.x, y: G.stairs.y };
    else {
      for (let i = 0; i < G.enemies.length; i++) {
        if (G.enemies[i].boss) { goal = { x: G.enemies[i].x, y: G.enemies[i].y }; break; }
      }
    }
    let stepped = false;
    if (goal) {
      const step = bfsStep(G, goal.x, goal.y);
      if (step) { G.dispatchAction('move', { dx: step[0], dy: step[1] }); stepped = true; }
    }
    if (!stepped) {
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        if (G.isFloor(G.player.x + dx, G.player.y + dy)) { G.dispatchAction('move', { dx, dy }); break; }
      }
    }
  }
  return { tiles: seen.size };
}

// Death cause from the killing log line: loseGame() logs the death line
// first (messages[0]), so messages[1] is the blow that killed the hero.
function deathCause(G) {
  const m = (G.messages && G.messages[1]) || '';
  if (/Spikes shoot up|poison dart hisses|dart trap fires/.test(m)) return 'trap';
  if (/explodes for 4/.test(m)) return 'exploder blast';
  if (/BONE SHATTER|TIDAL SURGE|EMBER NOVA|SPORE BURST|GRAVE CALL/.test(m)) return 'boss special';
  if (/spits acid|shoots you|hurls a fireball|spores choke/.test(m)) return 'ranged enemy';
  if (/Bone King|Drowned Duchess|Ember Matriarch|Spore Mother|Crypt Sovereign/.test(m)) return 'boss melee';
  if (/hits you for|slams you for/.test(m)) return 'melee enemy';
  return 'other';
}

const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const SEEDS = [];
for (let s = 1; s <= 25; s++) SEEDS.push(s);
const TURN_CAP = 600;

function runSweep(tag, policyLabel, policyFn) {
  const cells = [];
  let runsExecuted = 0;
  let invalidRuns = 0;
  let exceptions = 0;
  const t0 = Date.now();
  for (const cls of CLASSES) {
    for (const diff of DIFFS) {
      const runs = [];
      for (const seed of SEEDS) {
        try {
          const G = boot(script);
          measure.startSeededRun(G, cls, diff, seed); // MC-082: canonical entry point
          const { tiles } = policyFn(G, TURN_CAP);
          const outcome = G.gameState === 'won' ? 'won' : (G.gameState === 'dead' ? 'dead' : 'stalled');
          const rec = {
            seed, outcome,
            floors: (G.runStats && G.runStats.floorsReached) || G.floorNum,
            turns: G.turnCount, tiles,
            cause: outcome === 'dead' ? deathCause(G) : null,
          };
          if (!(G.floorNum >= 1 && G.floorNum <= 25)
            || ['won', 'dead', 'playing'].indexOf(G.gameState) === -1
            || G.turnCount > TURN_CAP
            || !(rec.floors >= 1 && rec.floors <= 25)) {
            invalidRuns++;
          }
          runs.push(rec);
          runsExecuted++;
        } catch (e) {
          exceptions++;
          runs.push({ seed, outcome: 'ERROR', floors: 0, turns: 0, tiles: 0, cause: String(e && e.message ? e.message : e) });
          runsExecuted++;
        }
      }
      const wins = runs.filter((r) => r.outcome === 'won').length;
      const dead = runs.filter((r) => r.outcome === 'dead');
      const stalled = runs.filter((r) => r.outcome === 'stalled').length;
      const mean = (f) => (runs.reduce((a, r) => a + f(r), 0) / runs.length);
      const causes = {};
      dead.forEach((r) => { causes[r.cause] = (causes[r.cause] || 0) + 1; });
      cells.push({ cls, diff, runs, wins, dead: dead.length, stalled,
        meanFloors: mean((r) => r.floors), meanTurns: mean((r) => r.turns),
        meanTiles: mean((r) => r.tiles), causes });
      console.log('CELL | ' + tag + ' | ' + cls + ' / ' + diff + ' | wins ' + wins + '/25, dead ' + dead.length + ', stalled ' + stalled
        + ' | mean floors ' + mean((r) => r.floors).toFixed(2) + ' | outcomes(seeds 1-25): '
        + runs.map((r) => (r.outcome === 'won' ? 'W' : r.outcome === 'dead' ? 'D' : r.outcome === 'stalled' ? 'S' : 'E')).join(''));
    }
  }
  console.log('\n=== R-2 SWEEP [' + tag + '] — SEEDED-BOT MEASUREMENTS ONLY ===');
  console.log('Policy: ' + policyLabel);
  console.log('Seeds: 1-25 (same set in every cell). Turn cap: ' + TURN_CAP + '/run. Game: integrated Phase 4 (R-1 + follow-on guard).');
  console.log('These numbers must NEVER be merged with the live CDP play (2/25) or the pre-mission sim (21/30) in BALANCE-REPORT.md.');
  console.log('');
  console.log('class     difficulty  att  wins  meanFloor  meanTurns  meanTiles  dead  stalled  death causes');
  for (const c of cells) {
    const causeStr = Object.keys(c.causes).sort().map((k) => k + ':' + c.causes[k]).join(', ') || '-';
    console.log(
      c.cls.padEnd(10) + c.diff.padEnd(12)
      + String(25).padStart(4) + String(c.wins).padStart(6)
      + c.meanFloors.toFixed(2).padStart(11)
      + c.meanTurns.toFixed(0).padStart(11)
      + c.meanTiles.toFixed(1).padStart(11)
      + String(c.dead).padStart(6) + String(c.stalled).padStart(9)
      + '  ' + causeStr);
  }
  const totalWins = cells.reduce((a, c) => a + c.wins, 0);
  const totalDead = cells.reduce((a, c) => a + c.dead, 0);
  const totalStalled = cells.reduce((a, c) => a + c.stalled, 0);
  const overallMeanFloors = cells.reduce((a, c) => a + c.meanFloors, 0) / cells.length;
  const overallMeanTiles = cells.reduce((a, c) => a + c.meanTiles, 0) / cells.length;
  console.log('');
  console.log('TOTAL [' + tag + '] | 300 runs: ' + totalWins + ' wins, ' + totalDead + ' dead, ' + totalStalled + ' stalled'
    + ' | mean floors reached ' + overallMeanFloors.toFixed(2) + ' | mean distinct tiles visited ' + overallMeanTiles.toFixed(1));
  console.log('Sweep wall time: ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  check('SWEEP [' + tag + '] executed all 300 runs (4 classes x 3 difficulties x 25 seeds)', runsExecuted === 300, 'executed=' + runsExecuted);
  check('SWEEP [' + tag + '] every run ended in a valid state (floor 1-25, won/dead/playing, turns <= cap)', invalidRuns === 0, 'invalid=' + invalidRuns);
  check('SWEEP [' + tag + '] no run threw an exception', exceptions === 0, 'exceptions=' + exceptions);
  check('SWEEP [' + tag + '] every cell has 25 recorded runs', cells.every((c) => c.runs.length === 25));
  return { cells, totalWins, totalDead, totalStalled, overallMeanFloors, overallMeanTiles };
}

const driveResult = runSweep('DRIVE',
  'drive() (drink hp<20, else first open dir right/down/left/up) + attack adjacent boss first.',
  driveSweep);
const bfsResult = runSweep('BFS',
  'BFS stair-seeking (drink hp<20; attack adjacent boss first, then any adjacent enemy; else one BFS step toward stairs, or toward the boss on boss floors).',
  bfsSweep);

console.log('\n=== R-2 SUMMARY (both policies, seeded-bot measurements only) ===');
console.log('DRIVE: ' + driveResult.totalWins + ' wins, ' + driveResult.totalDead + ' dead, ' + driveResult.totalStalled + ' stalled / 300 | mean floors ' + driveResult.overallMeanFloors.toFixed(2));
console.log('BFS:   ' + bfsResult.totalWins + ' wins, ' + bfsResult.totalDead + ' dead, ' + bfsResult.totalStalled + ' stalled / 300 | mean floors ' + bfsResult.overallMeanFloors.toFixed(2));
console.log('No retuning follows from either table.');

console.log('\nmc-phase4-balance: ' + passes + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES:\n- ' + failures.join('\n- '));
  process.exit(1);
}

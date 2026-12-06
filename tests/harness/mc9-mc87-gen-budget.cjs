'use strict';
// THE MOSSY CRYPT — MC-087: validate actual enemy populations
// against generation budgets.
//
// generation.js states a nominal budget per floor (Step 1 P1/P2):
//   F1 3, F2 5, F3 6, F4 8, F6+ 2*floorNum; boss floors (5/10/15/20/25)
//   1 boss + 3 adds = 4.
// The P2 comment claims the budget accounting makes "nominal counts
// honest": a swarmer group (3-5 enemies) consumes 2 budget points
// instead of 1. That claim is arithmetic, not evidence: a group
// still spawns 3-5 enemies for 2 points, so the actual population
// can systematically exceed the nominal budget whenever swarmers
// are picked — and the Step 1 balance retune was calibrated against
// the nominal counts. This harness MEASURES the actual population
// per floor across 100 seeds on the current tree and compares it
// with the nominal budget.
//
// Mismatch criteria (fixed before measuring):
//   MISMATCH on a floor when mean actual is outside nominal +/-10%
//   (with a +/-1 absolute floor), i.e. the average floor carries
//   materially more (or fewer) enemies than the budget states.
// The harness FAILS when any floor mismatches, and always prints the
// full per-floor table (mean/min/max, share over/under budget) plus
// per-band aggregates, so the finding is evidence either way.
//
// NOTE (ownership): generation.js is owned by W-MC102-110. If this
// harness finds a mismatch, the FIX (re-charge swarmer groups, cap
// groups, or redefine the budget — each with balance consequences)
// is a flagged dependency for that worker, not an edit made here.
//
// Usage: node tests/harness/mc9-mc87-gen-budget.cjs
// Exits 0 only when every floor is within tolerance of its budget.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { gameScript } = require('./load-game.cjs');

const ROOT = path.join(__dirname, '..', '..');
const script = gameScript();

// Boot stub copied from tests/harness/mc9-step1-gen.cjs.
function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], value: '',
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: { add: (c) => el._cls.add(c), remove: (c) => el._cls.delete(c), contains: (c) => el._cls.has(c) },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
    querySelector: () => null, querySelectorAll: () => [], focus: () => {},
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
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, {}),
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener: () => {}, createElement: () => makeEl('dyn', {}), title: 'The Mossy Crypt',
  };
  const sandbox = {
    console, Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 }, document: documentStub,
    navigator: { getGamepads: () => [] }, window: null,
    addEventListener: () => {}, requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {}, AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'mc9-mc87-gen' });
  return sandbox;
}

// Nominal budget, exactly as generation.js computes it.
const BOSS_FLOORS = [5, 10, 15, 20, 25];
function nominalBudget(f) {
  if (BOSS_FLOORS.indexOf(f) !== -1) return 4; // 1 boss + 3 adds
  if (f === 1) return 3;
  if (f === 2) return 5;
  if (f === 3) return 6;
  if (f === 4) return 8;
  return 2 * f;
}

const SEEDS = 100;
const perFloor = {};
for (let f = 1; f <= 25; f++) perFloor[f] = [];
let genFailures = 0;
for (let seed = 1; seed <= SEEDS; seed++) {
  const G = boot();
  G.setDifficulty('wanderer');
  G.resetRun('knight', seed);
  for (let f = 1; f <= 25; f++) {
    G.floorNum = f;
    G.genFloor();
    const v = G.validateFloor();
    if (v !== true && !(v && v.ok)) genFailures++;
    perFloor[f].push(G.enemies.length);
  }
}

function mean(a) { return a.reduce((x, y) => x + y, 0) / a.length; }

const failures = [];
console.log('MC-087 | floor | nominal | mean | min | max | mean/nominal | %over | %under | verdict');
const bandAgg = {};
for (let f = 1; f <= 25; f++) {
  const arr = perFloor[f];
  const n = nominalBudget(f);
  const m = mean(arr);
  const mn = Math.min.apply(null, arr), mx = Math.max.apply(null, arr);
  const over = arr.filter((x) => x > n).length / arr.length;
  const under = arr.filter((x) => x < n).length / arr.length;
  const tol = Math.max(1, 0.10 * n);
  const mismatch = (m > n + tol) || (m < n - tol);
  if (mismatch) failures.push('F' + f + ' mean ' + m.toFixed(2) + ' vs nominal ' + n);
  const band = f <= 5 ? 'F1-5' : f <= 10 ? 'F6-10' : f <= 15 ? 'F11-15' : f <= 20 ? 'F16-20' : 'F21-25';
  bandAgg[band] = bandAgg[band] || { floors: [], meanRatio: 0, n: 0 };
  bandAgg[band].floors.push(f);
  bandAgg[band].meanRatio += m / n;
  bandAgg[band].n++;
  console.log('MC-087 | F' + String(f).padStart(2, ' ') + ' | ' + String(n).padStart(3, ' ') + ' | '
    + m.toFixed(2).padStart(6, ' ') + ' | ' + String(mn).padStart(2, ' ') + ' | ' + String(mx).padStart(2, ' ')
    + ' | ' + (m / n).toFixed(2) + 'x | ' + (over * 100).toFixed(0).padStart(3, ' ') + '% | '
    + (under * 100).toFixed(0).padStart(3, ' ') + '% | ' + (mismatch ? 'MISMATCH' : 'ok'));
}
console.log('MC-087 | band aggregates (mean of mean/nominal per floor):');
for (const b of ['F1-5', 'F6-10', 'F11-15', 'F16-20', 'F21-25']) {
  const a = bandAgg[b];
  console.log('MC-087 | ' + b + ' | mean ratio ' + (a.meanRatio / a.n).toFixed(3) + 'x');
}
console.log('MC-087 | genFloor validateFloor failures: ' + genFailures + ' / ' + (SEEDS * 25));
console.log('MC-087 | seeds=' + SEEDS + ' diff=wanderer class=knight');
if (failures.length) {
  console.log('MC-087 MISMATCH: ' + failures.length + ' floor(s) outside nominal +/-10%: ' + failures.join('; '));
  console.log('MC-087 | fix is owned by W-MC102-110 (generation.js) — see harness header.');
} else {
  console.log('MC-087 | all floors within nominal +/-10%: populations match budgets.');
}
process.exit(failures.length ? 1 : 0);

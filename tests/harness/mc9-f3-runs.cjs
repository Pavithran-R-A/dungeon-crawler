'use strict';
// MC9-F3 E1/E2 — skilled-bot runs with per-floor telemetry + paired
// harness-side interventions (diagnostic only: the game files are NOT
// modified; interventions mutate sandbox state after genFloor, exactly
// like a probe, so each arm is a paired-seed counterfactual).
//
// TRUNCATED-CAP-FLOOR-METRIC (MC-079, Addendum Group E): this driver is
// FROZEN at its TURN_CAP (default 600, env-overridable) on purpose and
// is NOT converted to the adaptive cap. Its cap is a controlled constant
// for PAIRED arm comparisons on identical seeds — the comparison metric
// is mean floors / floor-3 death share / per-floor telemetry, not a win
// rate. The `wins` count in the summary JSON is a raw truncated-cap
// count, never a rate and never a D-8.2 band claim. Current bands are
// adjudicated ONLY by adaptive-cap sweeps (mc9-step1-sweep.cjs,
// mc-phase8-ws6-cap1200.cjs). MC-082: runAttempt enters through the
// canonical seeded-run entry point resetRun(cls, seed) (mc9-measure.cjs).
//
// Policy (stepSkilled + helpers) is extracted VERBATIM at runtime from
// tests/harness/mc-phase8-integration.cjs and written to
// /tmp/mc9-f3-policy.cjs, then required — byte-identical policy, no
// transcription. The extraction is hash-checked in the log header.
//
// Usage:
//   ARM=baseline node tests/harness/mc9-f3-runs.cjs
//   ARM=count6|noelite|archer|potion1|weapon|trapsoff|ratsingle node tests/harness/mc9-f3-runs.cjs
//   SEEDS=1-12 TURN_CAP=600 node tests/harness/mc9-f3-runs.cjs
// Output: verify/mc9-f3/runs-<arm>.json + summary on stdout.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { gameScript } = require('./load-game.cjs');
const measure = require('./mc9-measure.cjs'); // MC-082: canonical seeded-run entry point

const ROOT = path.join(__dirname, '..', '..');
const script = gameScript();
const ARM = process.env.ARM || 'baseline';
const TURN_CAP = parseInt(process.env.TURN_CAP || '600', 10);
const SEED_SPEC = process.env.SEEDS || '1-12';
const [sLo, sHi] = SEED_SPEC.split('-').map(Number);
const SEEDS = [];
for (let s = sLo; s <= sHi; s++) SEEDS.push(s);
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const ITER_CAP = 5000;
const STALL_WINDOW = 100;

// ---- Extract the skilled policy verbatim from the integration harness ----
const integSrc = fs.readFileSync(path.join(__dirname, 'mc-phase8-integration.cjs'), 'utf8');
function slice(fromMarker, toMarker) {
  const a = integSrc.indexOf(fromMarker);
  const b = integSrc.indexOf(toMarker, a);
  if (a < 0 || b < 0) throw new Error('policy slice marker missing: ' + fromMarker + ' / ' + toMarker);
  return integSrc.slice(a, b);
}
const policySrc = slice('function mulberry32', 'function progressSig')
  + slice('function deathCause', 'function runAttempt');
const policyHash = crypto.createHash('sha256').update(policySrc).digest('hex').slice(0, 16);
const policyPath = '/tmp/mc9-f3-policy.cjs';
fs.writeFileSync(policyPath, policySrc + '\nmodule.exports = { mulberry32, stepSkilled, deathCause };\n');
const { mulberry32, stepSkilled, deathCause } = require(policyPath);

// ---- Boot stub (same shape as mc-phase8-integration.cjs) ----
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
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', {}), title: 'The Mossy Crypt',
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
  vm.runInContext(sc, sandbox, { filename: 'mc9-f3-runs' });
  return sandbox;
}

// ---- Helpers ----
function floorNeighbours(G, x, y) {
  let n = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (G.isFloor(x + dx, y + dy)) n++;
  return n;
}
function adjCount(G) {
  let n = 0;
  for (const e of G.enemies) if (G.dist(e.x, e.y, G.player.x, G.player.y) === 1) n++;
  return n;
}
function snapshot(G) {
  const types = {};
  let elites = 0;
  for (const e of G.enemies) { types[e.type] = (types[e.type] || 0) + 1; if (e.elite) elites++; }
  return {
    hp: G.player.hp, maxhp: G.player.maxhp, potions: G.player.potions,
    weaponIdx: G.player.weaponIdx, weaponAtk: (G.WEAPONS[G.player.weaponIdx] || {}).atk,
    gold: G.gold, enemies: G.enemies.length, types, elites,
    potionsOnFloor: G.items.filter((i) => i.kind === 'potion').length,
    merchant: !!G.merchant, traps: (G.traps || []).length,
    damageTaken: (G.runStats && G.runStats.damageTaken) || 0,
    potionsDrunk: G.totalPotionsDrunk || 0,
    merchantBuys: (G.runStats && G.runStats.merchantBuys) || 0,
    kills: G.kills,
  };
}

// ---- Harness-side interventions (applied once, on entering a floor) ----
// These mutate sandbox state AFTER genFloor; they never touch game files.
function intervene(G, floor) {
  if (ARM === 'baseline') return null;
  if (ARM === 'count6' && floor === 3) {
    const before = G.enemies.length;
    if (before > 6) {
      const sorted = G.enemies.slice().sort((a, b) =>
        G.dist(b.x, b.y, G.player.x, G.player.y) - G.dist(a.x, a.y, G.player.x, G.player.y));
      for (const e of sorted.slice(0, before - 6)) G.enemies.splice(G.enemies.indexOf(e), 1);
    }
    return { arm: ARM, floor, before, after: G.enemies.length };
  }
  if (ARM === 'noelite' && floor === 3) {
    let n = 0;
    for (const e of G.enemies) if (e.elite) {
      e.elite = false; e.maxhp = Math.max(1, Math.round(e.maxhp / 2)); e.hp = Math.min(e.hp, e.maxhp);
      e.atk = Math.max(1, e.atk - 2); e.name = e.name.replace(/^Elite /, ''); n++;
    }
    return { arm: ARM, floor, deElited: n };
  }
  if (ARM === 'archer' && floor === 3) {
    let n = 0;
    for (let i = G.enemies.length - 1; i >= 0; i--) {
      const e = G.enemies[i];
      if (e.type === 'archer') {
        G.enemies.splice(i, 1);
        G.enemies.push(G.applyDifficultyToEnemy(G.makeEnemy('skeleton', e.x, e.y)));
        n++;
      }
    }
    return { arm: ARM, floor, replaced: n };
  }
  if (ARM === 'potion1' && floor === 3) { G.player.potions += 1; return { arm: ARM, floor, potionsAdded: 1 }; }
  if (ARM === 'weapon' && floor === 2) {
    if (G.player.weaponIdx < 4) { G.player.weaponIdx = 4; return { arm: ARM, floor, weaponSetTo: 4 }; }
    return { arm: ARM, floor, weaponSetTo: null };
  }
  if (ARM === 'trapsoff' && floor === 3) {
    let n = 0;
    for (const t of (G.traps || [])) if (t.armed) { t.armed = false; n++; }
    return { arm: ARM, floor, disarmed: n };
  }
  if (ARM === 'ratsingle' && floor === 3) {
    const rats = G.enemies.filter((e) => e.type === 'rat')
      .sort((a, b) => G.dist(a.x, a.y, G.player.x, G.player.y) - G.dist(b.x, b.y, G.player.x, G.player.y));
    const before = G.enemies.length;
    for (const e of rats.slice(3)) G.enemies.splice(G.enemies.indexOf(e), 1);
    return { arm: ARM, floor, before, after: G.enemies.length, ratsRemoved: rats.length - Math.min(3, rats.length) };
  }
  return null;
}

function progressSig(G) {
  const rs = G.runStats || {};
  return G.floorNum + '|' + G.kills + '|' + G.gold + '|' + G.items.length
    + '|' + (G.player.relics ? G.player.relics.length : 0)
    + '|' + G.player.weaponIdx + '|' + (rs.merchantBuys || 0);
}

function runAttempt(cls, diff, seed) {
  const G = boot(script);
  measure.startSeededRun(G, cls, diff, seed); // MC-082: canonical entry point
  const ctx = { rng: mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0 };
  const perFloor = {};
  const entries = {};
  const interventions = [];
  function ensureFloor(f) {
    if (!perFloor[f]) perFloor[f] = {
      floor: f, turns: 0, combatTurns: 0, sumAdj: 0, turnsAdj2plus: 0,
      corridorCombatTurns: 0, damage: 0, turnsWithDamage: 0, maxAdj: 0,
      minMerchantDist: null, entry: null,
    };
    return perFloor[f];
  }
  // Floor-1 entry snapshot (post-genFloor, pre-intervention; F1 has no arm).
  entries[1] = snapshot(G);
  ensureFloor(1).entry = entries[1];
  let lastSig = progressSig(G);
  let lastProgressTurn = 0;
  let iters = 0, iterationBoundHit = false;
  const stalledStates = [];
  const invalidTransitions = [];
  while (G.gameState === 'playing' && G.turnCount < TURN_CAP && iters < ITER_CAP) {
    iters++;
    const fBefore = G.floorNum;
    const pf = ensureFloor(fBefore);
    const adjBefore = adjCount(G);
    const corridor = floorNeighbours(G, G.player.x, G.player.y) <= 2;
    const dmgBefore = (G.runStats && G.runStats.damageTaken) || 0;
    if (G.merchant) {
      const md = G.dist(G.player.x, G.player.y, G.merchant.x, G.merchant.y);
      if (pf.minMerchantDist === null || md < pf.minMerchantDist) pf.minMerchantDist = md;
    }
    stepSkilled(G, ctx);
    const dmgAfter = (G.runStats && G.runStats.damageTaken) || 0;
    const dDmg = dmgAfter - dmgBefore;
    pf.turns++;
    if (adjBefore > 0) {
      pf.combatTurns++;
      pf.sumAdj += adjBefore;
      if (adjBefore >= 2) pf.turnsAdj2plus++;
      if (adjBefore > pf.maxAdj) pf.maxAdj = adjBefore;
      if (corridor) pf.corridorCombatTurns++;
    }
    if (dDmg > 0) { pf.damage += dDmg; pf.turnsWithDamage++; }
    if (G.gameState !== 'playing') break;
    if (G.floorNum !== fBefore) {
      // Entered a new floor: snapshot BEFORE intervention, then intervene.
      entries[G.floorNum] = snapshot(G);
      ensureFloor(G.floorNum).entry = entries[G.floorNum];
      const iv = intervene(G, G.floorNum);
      if (iv) interventions.push(iv);
    }
    const sig = progressSig(G);
    if (sig !== lastSig) { lastSig = sig; lastProgressTurn = G.turnCount; }
    else if (G.turnCount - lastProgressTurn >= STALL_WINDOW) {
      stalledStates.push({ turn: G.turnCount, floor: G.floorNum });
      lastProgressTurn = G.turnCount;
    }
  }
  if (G.gameState === 'playing' && iters >= ITER_CAP) iterationBoundHit = true;
  const outcome = G.gameState === 'won' ? 'won' : (G.gameState === 'dead' ? 'dead' : 'stalled');
  const rs = G.runStats || {};
  if (outcome === 'stalled' && G.turnCount < TURN_CAP && !iterationBoundHit) {
    invalidTransitions.push({ detail: 'stalled with turnCount ' + G.turnCount + ' < cap ' + TURN_CAP });
  }
  const dc = outcome === 'dead' ? deathCause(G) : { cause: null, blow: null };
  return {
    seed, difficulty: diff, class: cls, policy: 'skilled', arm: ARM,
    outcome, floorsReached: (rs.floorsReached && rs.floorsReached >= G.floorNum) ? rs.floorsReached : G.floorNum,
    floorAtEnd: G.floorNum, turns: G.turnCount, deathCause: dc.cause,
    invalidTransitions, stalledStates: stalledStates.length,
    perFloor, entries, interventions,
    endStats: { kills: G.kills, gold: G.gold, potionsDrunk: G.totalPotionsDrunk, merchantBuys: rs.merchantBuys || 0, damageTaken: rs.damageTaken || 0 },
  };
}

const t0 = Date.now();
const results = [];
let exceptions = 0;
for (const cls of CLASSES) for (const diff of DIFFS) for (const seed of SEEDS) {
  try { results.push(runAttempt(cls, diff, seed)); }
  catch (e) { exceptions++; results.push({ seed, difficulty: diff, class: cls, policy: 'skilled', arm: ARM, outcome: 'ERROR', floorsReached: 0, floorAtEnd: 0, turns: 0, deathCause: null, invalidTransitions: [{ detail: 'exception: ' + String(e && e.message ? e.message : e) }], stalledStates: 0, perFloor: {}, entries: {}, interventions: [], endStats: {} }); }
}
const wall = ((Date.now() - t0) / 1000).toFixed(1);
const wins = results.filter((r) => r.outcome === 'won').length;
const deaths = results.filter((r) => r.outcome === 'dead');
const stalled = results.filter((r) => r.outcome === 'stalled').length;
const f3deaths = deaths.filter((r) => r.floorsReached === 3).length;
const meanByDiff = {};
for (const diff of DIFFS) {
  const sub = results.filter((r) => r.difficulty === diff);
  meanByDiff[diff] = sub.reduce((a, r) => a + r.floorsReached, 0) / sub.length;
}
const deathFloorDist = {};
for (const d of deaths) deathFloorDist[d.floorsReached] = (deathFloorDist[d.floorsReached] || 0) + 1;
const causeDist = {};
for (const d of deaths) causeDist[d.deathCause] = (causeDist[d.deathCause] || 0) + 1;
const perClassF3 = {};
for (const cls of CLASSES) {
  const sub = deaths.filter((r) => r.class === cls);
  perClassF3[cls] = { deaths: sub.length, f3: sub.filter((r) => r.floorsReached === 3).length };
}
const perDiffF3 = {};
for (const diff of DIFFS) {
  const sub = deaths.filter((r) => r.difficulty === diff);
  perDiffF3[diff] = { deaths: sub.length, f3: sub.filter((r) => r.floorsReached === 3).length };
}
// Per-floor telemetry aggregates (floors 1-4).
const floorAgg = {};
for (let f = 1; f <= 4; f++) {
  const rows = results.map((r) => r.perFloor[f]).filter(Boolean);
  const n = rows.length;
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  floorAgg[f] = n ? {
    runsReaching: n,
    meanTurns: +(sum('turns') / n).toFixed(1),
    meanCombatTurns: +(sum('combatTurns') / n).toFixed(1),
    meanAdjInCombat: +(sum('sumAdj') / Math.max(1, sum('combatTurns'))).toFixed(2),
    shareCombatTurnsAdj2plus: +(sum('turnsAdj2plus') / Math.max(1, sum('combatTurns'))).toFixed(3),
    shareCombatTurnsCorridor: +(sum('corridorCombatTurns') / Math.max(1, sum('combatTurns'))).toFixed(3),
    meanDamagePerCombatTurn: +(sum('damage') / Math.max(1, sum('combatTurns'))).toFixed(2),
    meanDamagePerTurn: +(sum('damage') / Math.max(1, sum('turns'))).toFixed(2),
    shareTurnsWithDamage: +(sum('turnsWithDamage') / Math.max(1, sum('turns'))).toFixed(3),
    maxAdjSeen: Math.max(...rows.map((r) => r.maxAdj || 0)),
  } : null;
}
// Entry snapshots: weapon / potions / hp / gold / enemies on entering F2/F3/F4.
const entryAgg = {};
for (let f = 2; f <= 4; f++) {
  const rows = results.map((r) => r.entries[f]).filter(Boolean);
  const n = rows.length;
  if (!n) { entryAgg[f] = null; continue; }
  const mean = (k) => +(rows.reduce((a, r) => a + (r[k] || 0), 0) / n).toFixed(2);
  const wdist = {};
  for (const r of rows) wdist[r.weaponIdx] = (wdist[r.weaponIdx] || 0) + 1;
  entryAgg[f] = {
    n, meanHp: mean('hp'), meanPotions: mean('potions'), meanGold: mean('gold'),
    meanEnemies: mean('enemies'), meanElites: mean('elites'),
    meanPotionsOnFloor: mean('potionsOnFloor'),
    shareHpBelowHalf: +(rows.filter((r) => r.hp < r.maxhp / 2).length / n).toFixed(3),
    shareZeroPotions: +(rows.filter((r) => r.potions === 0).length / n).toFixed(3),
    weaponIdxDist: wdist,
    merchantPresent: rows.filter((r) => r.merchant).length,
  };
}
const summary = {
  arm: ARM, policyHash, seeds: SEED_SPEC, turnCap: TURN_CAP,
  capTruncated: true, // MC-079: fixed TURN_CAP — wins count is a floor metric, never a D-8.2 band claim
  capNote: 'Fixed TURN_CAP=' + TURN_CAP + ' (default 600) is a controlled constant for paired arm comparison; wins is a raw truncated-cap count, not a win rate. Band claims come from adaptive-cap sweeps only.',
  runs: results.length, exceptions, wallSec: +wall,
  wins, deaths: deaths.length, stalled,
  f3deaths, f3share: deaths.length ? +(f3deaths / deaths.length).toFixed(4) : 0,
  meanFloorsByDiff: Object.fromEntries(Object.entries(meanByDiff).map(([k, v]) => [k, +v.toFixed(4)])),
  deathFloorDist, causeDist, perClassF3, perDiffF3, floorAgg, entryAgg,
  interventionsApplied: results.reduce((a, r) => a + (r.interventions || []).length, 0),
};
const outDir = path.join(ROOT, 'verify', 'mc9-f3');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'runs-' + ARM + '.json'), JSON.stringify({ summary, results }, null, 1));
console.log(JSON.stringify(summary, null, 1));

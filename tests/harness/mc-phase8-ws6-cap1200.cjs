'use strict';
// THE MOSSY CRYPT — Phase 8 WS-6 independent verification: cap-1200 skilled sweep.
//
// Measurement harness ONLY (not a pass/fail gate for humans). Skilled policy
// (stepSkilled + helpers + runAttempt) copied VERBATIM from
// tests/harness/mc-phase8-integration.cjs §D — the policy code below is
// byte-identical to the integration harness except the two measurement
// parameters: TURN_CAP 600 -> 1200 (D-8.9 revision, PHASE8-INTEGRATION.md §4)
// and the seed range 1-24 -> 1-42 (504 runs: 4 classes x 3 difficulties x 42
// seeds). ITER_CAP, STALL_WINDOW, boot(), makeEl/ctxStub unchanged.
// The §A/§B/§C checks of the integration harness are NOT reproduced here;
// the runner below prints per-difficulty wins, mean floors, floor-3 death
// share, and mean turns of wins, and compares wins against the revised
// D-8.2 bands (Delver 10-25%, Wanderer 3-10%, Nightmare 0-5%) as REPORT
// lines only. Exit 0 iff every run executed with no exception and no
// invalid transition (execution validity); band misses are reported, not
// exit-gated.
// Exits 0 only if every check passes. The §D spot re-run (288 runs)
// takes ~5.5 min.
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

const { loadOrder, gameScript } = require('./load-game.cjs');
const script = gameScript();

// Paired baselines (pre-retune, WS-3 results JSON, skilled, seeds 1-24, cap 600).
// Pooled SEs: Delver 0.32 / Wanderer 0.30 / Nightmare 0.09 floors;
// floor-3 share SE 0.029 (n=268 deaths).
const BASELINE = {
  meanFloors: { delver: 7.1146, wanderer: 4.9792, nightmare: 2.9792 },
  floor3Share: 88 / 268, // 0.3284
};
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const DIFFS = ['delver', 'wanderer', 'nightmare'];
// Default paired sample: seeds 1-24 (baselines in BASELINE above).
// MC8_SEEDS="1-12" or "13-24" runs a single 144-run half-sample; its
// baselines must be computed from tests/harness/mc-phase8-ws3-results.json
// for the same seed range and passed via MC8_BASELINE_MEAN_D/W/N +
// MC8_BASELINE_F3 (else the D4-D7 comparisons use the seeds-1-24
// baselines and are meaningless). Added for the D5/D7 investigation —
// see PHASE8-INTEGRATION.md §3.
const SEEDS = (() => {
  const m = /^(\d+)-(\d+)$/.exec(process.env.MC8_SEEDS || '');
  if (!m) return Array.from({length: 42}, (_, i) => i + 1);
  const out = [];
  for (let s = parseInt(m[1], 10); s <= parseInt(m[2], 10); s++) out.push(s);
  return out;
})();
const BASELINE_OVERRIDES = {
  meanFloors: {
    delver: parseFloat(process.env.MC8_BASELINE_MEAN_D || 'NaN'),
    wanderer: parseFloat(process.env.MC8_BASELINE_MEAN_W || 'NaN'),
    nightmare: parseFloat(process.env.MC8_BASELINE_MEAN_N || 'NaN'),
  },
  floor3Share: parseFloat(process.env.MC8_BASELINE_F3 || 'NaN'),
};
const BASE = (process.env.MC8_SEEDS && !isNaN(BASELINE_OVERRIDES.meanFloors.delver)) ? BASELINE_OVERRIDES : BASELINE;
const TURN_CAP = 1200; // D-8.9 REVISED cap for the post-retune re-measurement
const ITER_CAP = 5000;
const STALL_WINDOW = 100;

// ---------- stub DOM (WS-3 shape: all Phase 4-7 UI ids present) ----------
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
    querySelector: () => null,
    querySelectorAll: () => [],
    focus: () => {},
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
  vm.runInContext(sc, sandbox, { filename: 'mc-phase8-integration' });
  return sandbox;
}

// ---------- §D. Paired skilled spot re-run (seeds 1-12, cap 600) ----------
// Skilled policy definition copied VERBATIM from mc-phase8-ws3.cjs §1
// (stepSkilled + its helpers). Same seeds, same cap, same policy —
// only the retuned game differs, so the comparison is paired.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const DIRS4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
function adjacentEnemies(G) {
  const out = [];
  for (let i = 0; i < G.enemies.length; i++) {
    const e = G.enemies[i];
    if (G.dist(e.x, e.y, G.player.x, G.player.y) === 1) out.push(e);
  }
  return out;
}
function adjacentBoss(G) {
  const list = adjacentEnemies(G);
  for (let i = 0; i < list.length; i++) if (list[i].boss) return list[i];
  return null;
}
function lowestHpAdjacent(G) {
  const list = adjacentEnemies(G);
  if (!list.length) return null;
  let best = list[0];
  for (let i = 1; i < list.length; i++) if (list[i].hp < best.hp) best = list[i];
  return best;
}
function attack(G, e) {
  G.dispatchAction('move', { dx: Math.sign(e.x - G.player.x), dy: Math.sign(e.y - G.player.y) });
}
function walkable(G, x, y) {
  if (!G.isFloor(x, y)) return false;
  for (let i = 0; i < G.enemies.length; i++) if (G.enemies[i].x === x && G.enemies[i].y === y) return false;
  if (G.merchant && G.merchant.x === x && G.merchant.y === y) return false;
  return true;
}
function bfsFirstStep(G, isGoal) {
  const sx = G.player.x, sy = G.player.y;
  if (isGoal(sx, sy)) return { step: null, dist: 0 };
  const startK = sx + ',' + sy;
  const parent = {};
  const distMap = {};
  parent[startK] = null; distMap[startK] = 0;
  const q = [[sx, sy]];
  let goalK = null;
  while (q.length) {
    const cur = q.shift();
    for (let d = 0; d < 4; d++) {
      const nx = cur[0] + DIRS4[d][0], ny = cur[1] + DIRS4[d][1];
      const k = nx + ',' + ny;
      if (parent[k] !== undefined) continue;
      if (G.merchant && G.merchant.x === nx && G.merchant.y === ny) continue;
      if (!G.isFloor(nx, ny) && !isGoal(nx, ny)) continue;
      parent[k] = cur[0] + ',' + cur[1];
      distMap[k] = distMap[cur[0] + ',' + cur[1]] + 1;
      if (isGoal(nx, ny)) { goalK = k; q.length = 0; break; }
      q.push([nx, ny]);
    }
  }
  if (goalK === null) return null;
  let curK = goalK;
  while (parent[curK] !== startK) curK = parent[curK];
  const parts = curK.split(',');
  return { step: [parseInt(parts[0], 10) - sx, parseInt(parts[1], 10) - sy], dist: distMap[goalK] };
}
function stepTowardStairsOrBoss(G) {
  if (G.stairs) {
    const r = bfsFirstStep(G, (x, y) => G.stairs && x === G.stairs.x && y === G.stairs.y);
    if (r && r.step) return r.step;
    return null;
  }
  for (let i = 0; i < G.enemies.length; i++) {
    if (G.enemies[i].boss) {
      const b = G.enemies[i];
      const r = bfsFirstStep(G, (x, y) => G.isFloor(x, y) && G.dist(x, y, b.x, b.y) === 1);
      if (r && r.step) return r.step;
      return null;
    }
  }
  return null;
}
function firstOpenStep(G) {
  for (let d = 0; d < 4; d++) {
    const nx = G.player.x + DIRS4[d][0], ny = G.player.y + DIRS4[d][1];
    if (walkable(G, nx, ny)) return DIRS4[d];
  }
  return null;
}
function safestStep(G) {
  let best = null, bestScore = -1;
  for (let d = 0; d < 4; d++) {
    const nx = G.player.x + DIRS4[d][0], ny = G.player.y + DIRS4[d][1];
    if (!walkable(G, nx, ny)) continue;
    let minD = Infinity;
    for (let i = 0; i < G.enemies.length; i++) {
      minD = Math.min(minD, G.dist(nx, ny, G.enemies[i].x, G.enemies[i].y));
    }
    if (minD > bestScore) { bestScore = minD; best = DIRS4[d]; }
  }
  return best;
}
function moveStep(G, step) {
  if (!step) return false;
  G.dispatchAction('move', { dx: step[0], dy: step[1] });
  return true;
}
function tradeAtMerchant(G, ctx, want) {
  if (!G.merchant || ctx.tradedFloor === G.floorNum) return;
  if (G.dist(G.player.x, G.player.y, G.merchant.x, G.merchant.y) !== 1) return;
  ctx.tradedFloor = G.floorNum;
  G.dispatchAction('merchant');
  try {
    if (!G.merchantOpen) return;
    const stock = (typeof G.merchantStock === 'function') ? G.merchantStock() : null;
    if (!stock) return;
    const slots = [];
    if (want.potionMax !== undefined) slots.push({ slot: 0, reserve: 0 });
    if (want.weapon) slots.push({ slot: 1, reserve: want.reserve || 0 });
    if (want.relic) slots.push({ slot: 2, reserve: want.relicReserve || 0 });
    for (let i = 0; i < slots.length; i++) {
      const entry = stock[slots[i].slot];
      if (!entry || entry.sold) continue;
      if (slots[i].slot === 0 && G.player.potions >= want.potionMax) continue;
      if (G.gold < entry.price + slots[i].reserve) continue;
      G.dispatchAction('buy', { slot: slots[i].slot });
    }
  } finally {
    if (G.merchantOpen) G.dispatchAction('merchant');
  }
}
function stepSkilled(G, ctx) {
  const hpFrac = G.player.hp / G.player.maxhp;
  if (hpFrac <= 0.3 && G.player.potions > 0) { G.dispatchAction('drink'); return; }
  if (hpFrac <= 0.3 && G.player.potions <= 0 && (G.player.consumables.bandage | 0) > 0) {
    G.dispatchAction('bandage'); return;
  }
  const adj = adjacentEnemies(G);
  const hasEliteOrBoss = adj.some((e) => e.boss || e.elite);
  if (adj.length >= 2 && (G.player.consumables.bomb | 0) > 0 && (hasEliteOrBoss || hpFrac < 0.5)) {
    G.dispatchAction('bomb'); return;
  }
  const alertedAdj = adj.filter((e) => e.alerted);
  if (alertedAdj.length >= 2 && hpFrac <= 0.3 && (G.player.consumables.smoke | 0) > 0) {
    G.dispatchAction('smoke'); return;
  }
  if (hpFrac <= 0.2 && adj.length && G.player.potions <= 0 && (G.player.consumables.bandage | 0) <= 0) {
    const s = safestStep(G);
    if (s) { moveStep(G, s); return; }
  }
  const boss = adjacentBoss(G);
  if (boss) { attack(G, boss); return; }
  if (adj.length) { attack(G, lowestHpAdjacent(G)); return; }
  tradeAtMerchant(G, ctx, { potionMax: 3, weapon: true, relic: true, relicReserve: 30 });
  const s = stepTowardStairsOrBoss(G);
  if (moveStep(G, s)) return;
  const f = firstOpenStep(G);
  if (moveStep(G, f)) return;
  G.dispatchAction('move', { dx: 1, dy: 0 });
}
function progressSig(G) {
  const rs = G.runStats || {};
  return G.floorNum + '|' + G.kills + '|' + G.gold + '|' + G.items.length
    + '|' + (G.player.relics ? G.player.relics.length : 0)
    + '|' + G.player.weaponIdx + '|' + (rs.merchantBuys || 0);
}
function deathCause(G) {
  const msgs = G.messages || [];
  for (let i = 1; i <= 4 && i < msgs.length; i++) {
    const m = msgs[i] || '';
    if (/^Thorns strike/.test(m)) continue;
    if (/Spikes shoot up|poison dart hisses|dart trap fires/.test(m)) return { cause: 'trap', blow: m };
    if (/explodes for 4/.test(m)) return { cause: 'exploder blast', blow: m };
    if (/unleashes (BONE SHATTER|TIDAL SURGE|EMBER NOVA|SPORE BURST|GRAVE CALL)/.test(m)) return { cause: 'boss special', blow: m };
    if (/spits acid|shoots you|hurls a fireball|spores choke/.test(m)) return { cause: 'ranged enemy', blow: m };
    if (/Bone King|Drowned Duchess|Ember Matriarch|Spore Mother|Crypt Sovereign/.test(m)
      && /hits you for|slams you for/.test(m)) return { cause: 'boss melee', blow: m };
    if (/hits you for|slams you for/.test(m)) return { cause: 'melee enemy', blow: m };
  }
  return { cause: 'other', blow: (msgs[1] || null) };
}
function runAttempt(cls, diff, seed) {
  const G = boot(script);
  G.setDifficulty(diff);
  G.resetRun(cls);
  G.RNG.setSeed(seed);
  G.genFloor();
  const ctx = { rng: mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0 };
  const tiles = new Set();
  const floorTurns = {};
  const stalledStates = [];
  const invalidTransitions = [];
  let lastSig = progressSig(G);
  let lastProgressTurn = 0;
  let iters = 0;
  let iterationBoundHit = false;
  function checkInvariants() {
    const problems = [];
    if (['playing', 'dead', 'won'].indexOf(G.gameState) === -1) problems.push('gameState=' + G.gameState);
    if (!(G.floorNum >= 1 && G.floorNum <= 25)) problems.push('floorNum=' + G.floorNum);
    if (G.turnCount > TURN_CAP) problems.push('turnCount=' + G.turnCount);
    if (!(G.player.hp >= 0 && G.player.hp <= G.player.maxhp)) problems.push('hp=' + G.player.hp + '/' + G.player.maxhp);
    if (G.gold < 0) problems.push('gold=' + G.gold);
    if (!G.isFloor(G.player.x, G.player.y)) problems.push('player off-floor at ' + G.player.x + ',' + G.player.y);
    return problems;
  }
  while (G.gameState === 'playing' && G.turnCount < TURN_CAP && iters < ITER_CAP) {
    iters++;
    const bad = checkInvariants();
    if (bad.length) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: bad.join('; ') });
    tiles.add(G.player.x + ',' + G.player.y);
    const floorBefore = G.floorNum;
    const turnsBefore = G.turnCount;
    stepSkilled(G, ctx);
    const spent = G.turnCount - turnsBefore;
    if (spent > 0) floorTurns[floorBefore] = (floorTurns[floorBefore] || 0) + spent;
    if (G.gameState !== 'playing') break;
    const sig = progressSig(G);
    if (sig !== lastSig) { lastSig = sig; lastProgressTurn = G.turnCount; }
    else if (G.turnCount - lastProgressTurn >= STALL_WINDOW) {
      stalledStates.push({ turn: G.turnCount, floor: G.floorNum, x: G.player.x, y: G.player.y });
      lastProgressTurn = G.turnCount;
    }
  }
  if (G.gameState === 'playing' && iters >= ITER_CAP) iterationBoundHit = true;
  const outcome = G.gameState === 'won' ? 'won' : (G.gameState === 'dead' ? 'dead' : 'stalled');
  const rs = G.runStats || {};
  const finalBad = checkInvariants();
  finalBad.forEach((d) => invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'end-state: ' + d }));
  if (outcome === 'won' && G.floorNum !== 25) {
    invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'won on floor ' + G.floorNum + ' (expected 25)' });
  }
  if (outcome === 'dead' && G.player.hp !== 0) {
    invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'dead with hp=' + G.player.hp + ' (expected 0)' });
  }
  if (outcome === 'stalled' && G.turnCount < TURN_CAP && !iterationBoundHit) {
    invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'stalled with turnCount ' + G.turnCount + ' < cap ' + TURN_CAP });
  }
  const dc = outcome === 'dead' ? deathCause(G) : { cause: null, blow: null };
  return {
    seed, difficulty: diff, class: cls, policy: 'skilled',
    outcome,
    floorsReached: (rs.floorsReached && rs.floorsReached >= G.floorNum) ? rs.floorsReached : G.floorNum,
    floorAtEnd: G.floorNum,
    turns: G.turnCount,
    deathCause: dc.cause,
    invalidTransitions,
    stalledStates,
  };
}

{
  const t0 = Date.now();
  const results = [];
  let exceptions = 0;
  let invalidRuns = 0;
  let iterBoundHits = 0;
  for (const cls of CLASSES) {
    for (const diff of DIFFS) {
      let cellFloors = 0;
      let cellWins = 0;
      for (const seed of SEEDS) {
        try {
          const rec = runAttempt(cls, diff, seed);
          if (rec.invalidTransitions.length || rec.outcome === 'ERROR') invalidRuns++;
          if (rec.stalledStates.length && rec.outcome === 'stalled' && rec.turns < TURN_CAP) iterBoundHits++;
          results.push(rec);
          cellFloors += rec.floorsReached;
          if (rec.outcome === 'won') cellWins++;
        } catch (e) {
          exceptions++;
          invalidRuns++;
          results.push({ seed, difficulty: diff, class: cls, policy: 'skilled', outcome: 'ERROR',
            floorsReached: 0, floorAtEnd: 0, turns: 0, deathCause: null,
            invalidTransitions: [{ detail: 'exception: ' + String(e && e.message ? e.message : e) }], stalledStates: [] });
        }
      }
      console.log('CELL | skilled cap1200 | ' + cls + ' / ' + diff + ' | wins ' + cellWins + '/' + SEEDS.length + ' | mean floors ' + (cellFloors / SEEDS.length).toFixed(2));
    }
  }
  console.log('Cap-1200 sweep wall time: ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  const BANDS = { delver: [0.10, 0.25], wanderer: [0.03, 0.10], nightmare: [0.00, 0.05] };
  const wins = results.filter((r) => r.outcome === 'won');
  const deaths = results.filter((r) => r.outcome === 'dead');
  const stalled = results.filter((r) => r.outcome === 'stalled');
  const f3deaths = deaths.filter((r) => r.floorsReached === 3).length;
  const f3share = deaths.length ? f3deaths / deaths.length : 0;
  console.log('TOTAL | skilled cap1200: ' + results.length + ' runs, ' + wins.length + ' wins, ' + deaths.length + ' dead, '
    + stalled.length + ' stalled, ' + exceptions + ' exceptions, ' + invalidRuns + ' invalid runs'
    + ' | floor-3 death share ' + f3deaths + '/' + deaths.length + ' = ' + f3share.toFixed(4));
  for (const diff of DIFFS) {
    const sub = results.filter((r) => r.difficulty === diff);
    const dw = sub.filter((r) => r.outcome === 'won');
    const dd = sub.filter((r) => r.outcome === 'dead');
    const df3 = dd.filter((r) => r.floorsReached === 3).length;
    const meanF = sub.reduce((a, r) => a + r.floorsReached, 0) / sub.length;
    const meanWinTurns = dw.length ? (dw.reduce((a, r) => a + r.turns, 0) / dw.length).toFixed(1) : 'n/a';
    const rate = dw.length / sub.length;
    const band = BANDS[diff];
    const met = rate >= band[0] && rate <= band[1];
    console.log('BAND | ' + diff + ' | wins ' + dw.length + '/' + sub.length + ' = ' + (rate * 100).toFixed(2) + '%'
      + ' | band ' + (band[0] * 100) + '-' + (band[1] * 100) + '% | ' + (met ? 'MET' : 'NOT MET')
      + ' | mean floors ' + meanF.toFixed(4)
      + ' | floor-3 death share ' + df3 + '/' + dd.length + ' = ' + (dd.length ? (df3 / dd.length).toFixed(4) : 'n/a')
      + ' | mean turns of wins ' + meanWinTurns);
  }
  const winTurns = wins.map((r) => r.turns);
  console.log('WINS | mean turns ' + (wins.length ? (winTurns.reduce((a, b) => a + b, 0) / wins.length).toFixed(1) : 'n/a')
    + ' | min ' + (wins.length ? Math.min.apply(null, winTurns) : 'n/a')
    + ' | max ' + (wins.length ? Math.max.apply(null, winTurns) : 'n/a')
    + ' | iteration-bound stalls (turns<cap) ' + iterBoundHits);
  const fs2 = require('fs');
  fs2.writeFileSync(require('path').join(__dirname, '..', '..', 'verify', 'mc-phase8-ws6-cap1200-results.json'),
    JSON.stringify({ driver: 'mc-phase8-ws6-cap1200.cjs', policy: 'skilled (verbatim from mc-phase8-integration.cjs §D)',
      turnCap: TURN_CAP, seeds: SEEDS, classes: CLASSES, difficulties: DIFFS,
      totalRuns: results.length, wins: wins.length, deaths: deaths.length, stalled: stalled.length,
      exceptions, invalidRuns, floor3DeathShare: f3share, results }, null, 2));
  console.log(failures.length || exceptions || invalidRuns
    ? '\nWS-6 CAP-1200 EXECUTION PROBLEM: failures=' + failures.length + ' exceptions=' + exceptions + ' invalid=' + invalidRuns
    : '\nWS-6 CAP-1200 EXECUTION VALID: all ' + results.length + ' runs executed, 0 exceptions, 0 invalid transitions');
  process.exit((failures.length || exceptions || invalidRuns) ? 1 : 0);
}

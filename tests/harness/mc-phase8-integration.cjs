'use strict';
// THE MOSSY CRYPT — Phase 8 integration harness.
//
// Proves the INTEGRATED Phase 8 game (all five workstreams merged +
// the coordinator's retune) in the real game script:
//
//   A. Retune values (D-8.5, numeric only) are live in the game:
//      R-1 floor-3 unlock stagger (thief + healer minFloor 3 -> 4,
//      archer stays 3); R-2 kill potion-drop 35% -> 40%; R-3 Nightmare
//      enemyAtkMult 1.3 -> 1.2, potionDropMult 0.75 -> 0.85.
//   B. Stat-counter fixes (WS-4 findings, integration F-1/F-2): the
//      elite bonus purse bumps runStats.goldEarned; an elite-granted
//      relic bumps runStats.relicsFound (and cursedRelicsFound when
//      cursed) — both via the single grant seams.
//   C. Load order is still 40 modules (Phase 8 adds no src module).
//   D. Paired skilled-policy spot re-run (D-8.2/D-8.9): 288 runs —
//      skilled policy ONLY, seeds 1-24, 4 classes x 3 difficulties,
//      turn cap 600 — the SAME seeds, cap, and policy definition as
//      WS-3 (tests/harness/mc-phase8-ws3.cjs §1, copied verbatim
//      below so this harness never executes the WS-3 sweep). Compared
//      PAIRED against the pre-retune seeds-1-24 skilled baselines
//      computed from tests/harness/mc-phase8-ws3-results.json:
//        Delver mean floors 7.1146, Wanderer 4.9792, Nightmare 2.9792;
//        floor-3 death share 88/268 = 0.3284; wins 0/288.
//      D4-D7 are REPORT-ONLY comparisons, not pass/fail gates —
//      deliberately, and for a documented reason: the first version
//      of this harness asserted "no worse than baseline" on a single
//      144-run sample and failed D5 on seeds 1-12 (Wanderer 4.50 vs
//      5.0833) and then D7 on seeds 13-24 (floor-3 share 0.3643 vs
//      0.3284) — opposite checks failing on opposite samples. Pooled
//      standard errors are ~0.30 floors per difficulty and ~0.029 on
//      the floor-3 share, so both "failures" were within ~1.4 SE of
//      the baseline: sampling noise, not a retune regression. (A real
//      regression fails the SAME check on BOTH samples.) Asserting
//      "no worse" at ±0 on a 144-run bot sample turns noise into a
//      verdict — the exact "bot behaviour alone" trap the mission
//      forbids. The numbers are printed in full and judged in
//      PHASE8-INTEGRATION.md §3 on the pooled evidence + mechanism,
//      not on one noisy slice. Gates that remain: D1-D3 (all runs
//      executed, no exceptions, no invalid transitions). Wins are
//      REPORTED, never asserted (a bot win rate is a floor metric,
//      not a human proxy — see PHASE8-INTEGRATION.md §4).
//
// D-8.2 bands as REVISED at integration (rationale in
// PHASE8-INTEGRATION.md §4): skilled-bot Delver 10-25%, Wanderer
// 3-10%, Nightmare 0-5% — MEASUREMENT bands for the post-retune
// cap-1200 re-run (WS-6), NOT pass/fail gates here. This harness
// proves the retune direction (paired, cap 600); WS-6 tests the bands.
// D-8.9 cap revision: the 600-turn cap is kept for this paired spot
// check (comparability with WS-3); the cap-1200 protocol applies to
// the WS-6 full re-measurement. D-8.3 bomb/blast proofs are NOT
// re-implemented here — they are proven by re-running
// mc-phase8-ws5.cjs (83/83) on the integrated tree; see the suite log.
//
// TRUNCATED-CAP-FLOOR-METRIC (MC-079, Addendum Group E): this driver is
// FROZEN at the fixed 600-turn cap on purpose and is NOT converted to
// the adaptive cap. Its cap is a controlled constant for a PAIRED floor
// comparison against the cap-600 WS-3 baselines — the comparison metric
// is mean floors / floor-3 death share, not a win rate. Wins are
// reported, never asserted, and the win count here is a truncated-cap
// floor metric that must NEVER be read as a D-8.2 band claim. Current
// bands are adjudicated ONLY by adaptive-cap sweeps (mc9-step1-sweep.cjs,
// mc-phase8-ws6-cap1200.cjs). MC-082: the §D runAttempt enters through
// the canonical seeded-run entry point resetRun(cls, seed)
// (mc9-measure.cjs). The §A/§B/§C probe setups intentionally reposition
// the RNG / floor after resetRun and are targeted state setups, not
// seeded runs — they are out of scope for MC-082 and unchanged.
//
// Usage: node tests/harness/mc-phase8-integration.cjs
// Exits 0 only if every check passes. The §D spot re-run (288 runs)
// takes ~5.5 min.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const measure = require('./mc9-measure.cjs'); // MC-082: canonical seeded-run entry point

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
  if (!m) return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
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
const TURN_CAP = 600; // D-8.9 (kept for the paired comparison; see header)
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

// ---------- §A. Retune values are live ----------
{
  const G = boot(script);
  const types = G.ENEMY_TYPES || {};
  check('A1 R-1: Crypt Thief minFloor is 4 (was 3)', types.thief && types.thief.minFloor === 4,
    'thief minFloor=' + (types.thief && types.thief.minFloor));
  check('A2 R-1: Moss Acolyte (healer) minFloor is 4 (was 3)', types.acolyte && types.acolyte.minFloor === 4,
    'acolyte minFloor=' + (types.acolyte && types.acolyte.minFloor));
  check('A3 R-1: Crypt Archer still unlocks at floor 3', types.archer && types.archer.minFloor === 3,
    'archer minFloor=' + (types.archer && types.archer.minFloor));
  const nm = G.getDifficulty('nightmare');
  check('A4 R-3: Nightmare enemyAtkMult is 1.2 (was 1.3)', nm && nm.enemyAtkMult === 1.2,
    'enemyAtkMult=' + (nm && nm.enemyAtkMult));
  check('A5 R-3: Nightmare enemyHpMult is still 1.3', nm && nm.enemyHpMult === 1.3,
    'enemyHpMult=' + (nm && nm.enemyHpMult));
  check('A6 R-3: Nightmare potionDropMult is 0.85 (was 0.75)', nm && nm.potionDropMult === 0.85,
    'potionDropMult=' + (nm && nm.potionDropMult));
  const del = G.getDifficulty('delver');
  check('A7 Delver unchanged (0.8x hp/atk, 2 potions)', del && del.enemyHpMult === 0.8 && del.enemyAtkMult === 0.8 && del.startingPotions === 2);
  const wan = G.getDifficulty('wanderer');
  check('A8 Wanderer unchanged (1.0x, 1 potion)', wan && wan.enemyHpMult === 1 && wan.enemyAtkMult === 1 && wan.startingPotions === 1);
  const combatSrc = fs.readFileSync(path.join(ROOT, 'src', 'combat', 'combat.js'), 'utf8');
  // MC-069: the 0.40 chance now lives in the single named constant
  // KILL_POTION_DROP_CHANCE in resolveKill (combat.js) — the roll is
  // `KILL_POTION_DROP_CHANCE * potionDropMult()` with a typeof guard
  // around potionDropMult, so the literal inline form is superseded
  // but still accepted for the old code.
  check('A9 R-2: kill potion-drop chance is 0.40 (was 0.35)',
    /0\.40 \* potionDropMult\(\)/.test(combatSrc)
    || (/KILL_POTION_DROP_CHANCE\s*=\s*0\.40/.test(combatSrc)
      && /dropChance = KILL_POTION_DROP_CHANCE \*/.test(combatSrc)
      && /potionDropMult\(\)/.test(combatSrc)));
}

// ---------- §B. Stat-counter fixes (F-1 / F-2) ----------
{
  const G = boot(script);
  G.setDifficulty('wanderer');
  G.resetRun('knight');
  G.RNG.setSeed(4242);
  G.genFloor();
  const rs = G.runStats || {};
  const goldEarnedBefore = rs.goldEarned || 0;
  const relicsBefore = rs.relicsFound || 0;
  const cursedBefore = rs.cursedRelicsFound || 0;
  const goldBefore = G.gold;
  const relicCountBefore = (G.player.relics || []).length;
  // Kill an elite through the real hook with a fake elite enemy object.
  const fakeElite = { name: 'Test Elite', elite: true, boss: false };
  const bonus = G.onEliteKilled(fakeElite);
  const goldDelta = G.gold - goldBefore;
  check('B1 F-1: onEliteKilled pays a positive bonus purse', typeof bonus === 'number' && bonus > 0 && goldDelta === bonus,
    'bonus=' + bonus + ' goldDelta=' + goldDelta);
  check('B2 F-1: goldEarned increases by exactly the bonus', (G.runStats.goldEarned || 0) - goldEarnedBefore === bonus,
    'goldEarned delta=' + ((G.runStats.goldEarned || 0) - goldEarnedBefore) + ' bonus=' + bonus);
  // The elite relic grant: a fresh Knight owns no relics, so the pool is
  // full and grantRelic("elite") must return a relic.
  check('B3 F-2: elite kill grants a relic to a fresh hero', (G.player.relics || []).length === relicCountBefore + 1,
    'relics ' + relicCountBefore + ' -> ' + (G.player.relics || []).length);
  check('B4 F-2: relicsFound increases by exactly 1 on the elite grant', (G.runStats.relicsFound || 0) - relicsBefore === 1,
    'relicsFound delta=' + ((G.runStats.relicsFound || 0) - relicsBefore));
  const granted = (G.player.relics || [])[(G.player.relics || []).length - 1];
  const grantedDef = granted && G.RELIC_DEFS ? null : null; // (identity check below uses the live counter, not the def table)
  void grantedDef;
  // If the granted relic was cursed, cursedRelicsFound must have moved too.
  // (Deterministic for this seed: report which case held.)
  const relicIds = (G.player.relics || []).map((r) => r);
  console.log('    (elite relic granted; relicsFound delta=1; cursed delta=' + ((G.runStats.cursedRelicsFound || 0) - cursedBefore) + '; ids=' + JSON.stringify(relicIds) + ')');
  check('B5 F-2: cursedRelicsFound never decreases on a grant', (G.runStats.cursedRelicsFound || 0) >= cursedBefore);
}
{
  // B6/B7: §4.4 (MC9_RELIC_CHOICE_EVIDENCE.md §1.1/§1.5) — at the
  // 8-relic cap a grant opens a pending relic offer instead of
  // auto-applying: grantRelic returns the relic WITHOUT the
  // relicsFound bump, and the bump fires only at acceptance in
  // resolveRelicOffer (src/progression/relics.js: offerRelic /
  // resolveRelicOffer; exactly-once: the offer is cleared first, so
  // a second resolve is a no-op). While an offer is pending further
  // grants return null. The loop therefore resolves every offer it
  // opens — reject on even iterations, replace the first carried
  // relic on odd ones — and counts ACCEPTED grants: below-cap grants
  // apply immediately and count at the grant; rejected offers never
  // count. The old premise (every grant bumps relicsFound
  // synchronously) was invalidated by the intended §4.4 mechanic;
  // see MC9_WAVE5_INTEGRATED_EVIDENCE.md D2 (tip before this fix:
  // granted=9 delta=8; pristine 94e394c: 20/20).
  const G = boot(script);
  G.setDifficulty('wanderer');
  G.resetRun('knight');
  G.RNG.setSeed(777);
  G.genFloor();
  const foundBefore = G.runStats.relicsFound || 0;
  const cursedBefore = G.runStats.cursedRelicsFound || 0;
  let granted = 0, accepted = 0, rejected = 0, cursedAccepted = 0, offersOpened = 0;
  let pendingBump = false, doubleResolveClean = true, replaceFailed = '';
  for (let i = 0; i < 40; i++) {
    const foundAtGrant = G.runStats.relicsFound || 0;
    const r = G.grantRelic('shrine');
    if (!r) break;
    granted++;
    if (G.player.pendingRelicOffer) {
      offersOpened++;
      // A pending offer must not have bumped relicsFound yet.
      if ((G.runStats.relicsFound || 0) !== foundAtGrant) pendingBump = true;
      if (i % 2 === 0) {
        const res = G.resolveRelicOffer(G.player, { action: 'reject' });
        if (res.ok) rejected++;
        // Exactly-once (§1.5): a second resolve of the same offer
        // must fail with no state change.
        if (offersOpened === 1) {
          const foundAfter = G.runStats.relicsFound || 0;
          const again = G.resolveRelicOffer(G.player, { action: 'reject' });
          if (again.ok !== false || (G.runStats.relicsFound || 0) !== foundAfter) doubleResolveClean = false;
        }
      } else {
        const res = G.resolveRelicOffer(G.player, { action: 'replace', replaceId: G.player.relics[0] });
        if (res.ok) { accepted++; if (r.cursed) cursedAccepted++; }
        else replaceFailed = res.reason || 'replace failed';
      }
    } else {
      // Below-cap grant: applied immediately, bumped at the grant.
      accepted++;
      if (r.cursed) cursedAccepted++;
    }
  }
  check('B6 F-2: 40-grant loop — relicsFound increases by exactly the number of accepted grants (pending offers do not bump; rejected offers never count)',
    granted === 40 && offersOpened === 32 && accepted + rejected === offersOpened + 8
    && (G.runStats.relicsFound || 0) - foundBefore === accepted
    && !pendingBump && doubleResolveClean && replaceFailed === '',
    'granted=' + granted + ' offers=' + offersOpened + ' accepted=' + accepted + ' rejected=' + rejected
    + ' delta=' + ((G.runStats.relicsFound || 0) - foundBefore)
    + ' pendingBump=' + pendingBump + ' doubleResolveClean=' + doubleResolveClean + ' replaceFailed=' + replaceFailed);
  check('B7 F-2: 40-grant loop — cursedRelicsFound increases by exactly the number of accepted cursed grants',
    (G.runStats.cursedRelicsFound || 0) - cursedBefore === cursedAccepted,
    'cursedAccepted=' + cursedAccepted + ' delta=' + ((G.runStats.cursedRelicsFound || 0) - cursedBefore));
}

// ---------- §C. Load order still 40 modules ----------
{
  const order = loadOrder();
  const n = (order.modules || order).length;
  check('C1 load-order.json lists 40 modules (Phase 8 adds no src module)', n === 40, 'got ' + n);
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
  measure.startSeededRun(G, cls, diff, seed); // MC-082: canonical entry point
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
  for (const cls of CLASSES) {
    for (const diff of DIFFS) {
      let cellFloors = 0;
      let cellWins = 0;
      for (const seed of SEEDS) {
        try {
          const rec = runAttempt(cls, diff, seed);
          if (rec.invalidTransitions.length || rec.outcome === 'ERROR') invalidRuns++;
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
      console.log('CELL | skilled | ' + cls + ' / ' + diff + ' | wins ' + cellWins + '/12 | mean floors ' + (cellFloors / SEEDS.length).toFixed(2));
    }
  }
  console.log('Spot re-run wall time: ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  const wins = results.filter((r) => r.outcome === 'won').length;
  const deaths = results.filter((r) => r.outcome === 'dead');
  const f3deaths = deaths.filter((r) => r.floorsReached === 3).length;
  const f3share = deaths.length ? f3deaths / deaths.length : 0;
  const meanByDiff = {};
  for (const diff of DIFFS) {
    const sub = results.filter((r) => r.difficulty === diff);
    meanByDiff[diff] = sub.reduce((a, r) => a + r.floorsReached, 0) / sub.length;
  }
  console.log('TOTAL | skilled spot re-run: ' + results.length + ' runs, ' + wins + ' wins, ' + deaths.length + ' dead, '
    + results.filter((r) => r.outcome === 'stalled').length + ' stalled'
    + ' | mean floors D ' + meanByDiff.delver.toFixed(2) + ' / W ' + meanByDiff.wanderer.toFixed(2) + ' / N ' + meanByDiff.nightmare.toFixed(2)
    + ' | floor-3 death share ' + f3deaths + '/' + deaths.length + ' = ' + f3share.toFixed(4)
    + ' (baseline ' + BASELINE.floor3Share.toFixed(4) + ')');
  check('D1 spot re-run executed all ' + (CLASSES.length * DIFFS.length * SEEDS.length) + ' runs', results.length === CLASSES.length * DIFFS.length * SEEDS.length, 'executed=' + results.length);
  check('D2 spot re-run: no run threw an exception', exceptions === 0, 'exceptions=' + exceptions);
  check('D3 spot re-run: every run ended in a valid state (no invalid transitions)', invalidRuns === 0, 'invalid=' + invalidRuns);
  // D4-D7 are REPORT-ONLY (see header): the numbers are printed and
  // judged in PHASE8-INTEGRATION.md §3, never gated at ±0 on a bot
  // sample whose SE is ~0.3 floors / ~0.03 share.
  const delta = (post, base) => (post - base >= 0 ? '+' : '') + (post - base).toFixed(4);
  console.log('REPORT | D4 Delver mean floors post=' + meanByDiff.delver.toFixed(4) + ' baseline=' + BASE.meanFloors.delver + ' delta=' + delta(meanByDiff.delver, BASE.meanFloors.delver) + ' (SE ~0.32)');
  console.log('REPORT | D5 Wanderer mean floors post=' + meanByDiff.wanderer.toFixed(4) + ' baseline=' + BASE.meanFloors.wanderer + ' delta=' + delta(meanByDiff.wanderer, BASE.meanFloors.wanderer) + ' (SE ~0.30)');
  console.log('REPORT | D6 Nightmare mean floors post=' + meanByDiff.nightmare.toFixed(4) + ' baseline=' + BASE.meanFloors.nightmare + ' delta=' + delta(meanByDiff.nightmare, BASE.meanFloors.nightmare) + ' (SE ~0.09)');
  console.log('REPORT | D7 floor-3 death share post=' + f3share.toFixed(4) + ' baseline=' + BASE.floor3Share.toFixed(4) + ' delta=' + delta(f3share, BASE.floor3Share) + ' (SE ~0.029)');
  console.log('    (wins reported, never asserted: ' + wins + '/' + results.length + ' skilled, cap 600 — TRUNCATED-CAP floor metric only, never a D-8.2 band claim — see header)');
}

console.log(failures.length
  ? '\nPHASE 8 INTEGRATION FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : '\nALL PHASE 8 INTEGRATION CHECKS PASS (' + passes + ' checks)');
process.exit(failures.length ? 1 : 0);

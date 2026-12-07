'use strict';
// THE MOSSY CRYPT — MC9 power telemetry (W-INSTRUMENT, §4.2/§4.3).
//
// DIAGNOSTICS ONLY. No game balance is changed here: this driver runs
// bot v1.2 (stepSkilledV12) over paired seeds and records per-event
// power telemetry — floor entry, boss entry, boss exit, relic
// acquisition, relic retirement, merchant open/buy/close — plus
// per-floor aggregates. It never writes game state except through the
// bot's own inputs, and it adds NO RNG calls, so a run's trajectory is
// identical to the same cell in mc9-balance-sweep.cjs (verified by the
// paired-cell check in the evidence doc: baseline telemetry cells must
// match mc9-retune-before-seeds13-24.json outcome + floor reached).
//
// Two models are compared on PAIRED seeds 13-24 (144 runs each):
//   (a) baseline — the frozen integrated candidate (4d41ce1), loaded
//       from this worktree (MC9_GAME_ROOT unset).
//   (b) overlay — the D-3a diagnostic model: pre-MC-074 retirement
//       persistence (one line in a /tmp copy, NEVER committed).
//       Run with MC9_GAME_ROOT=/tmp/mc9-instrument-overlay-game and
//       --candidate=<40-hex-sha>; the driver then refuses the git
//       provenance path and stamps gameCommitSource 'candidate-flag'
//       plus summary.overlay. MODEL=overlay labels the output files.
//
// Instrumentation is host-side wrapping only (no game-code edits):
//   - G.applyRelic is wrapped: before/after power snapshots give the
//     exact net effect of each grant + retirement (fields, deltas,
//     retired relic's table delta via _relicEffectDelta).
//   - G.dispatchAction is wrapped: 'buy' records the purchase and the
//     stock entry bought; 'merchant' open/close records the full stock
//     snapshot (missed opportunities are derived at analysis time
//     from stock + hero state at close).
//   - Per-turn polling (same loop shape as mc9-balance-sweep.cjs)
//     detects floor entry/exit, boss kills, death, win, stall.
// The wrappers call no RNG and write no game state, so trajectories
// are unperturbed. The relic source is recorded as 'merchant' when
// the grant happens inside a buy dispatch; all other grants are
// 'field' (floor pickup / elite / shrine — not distinguished; see
// evidence doc limitation L-1).
//
// Expected damage per action: (getPlayerAtk() + 1) * (1 + critChance)
// — rnd(0,2) averages +1, crit is x2 (combat.js playerAttack). Ranger
// ranged shots pay -1 (classRangedPenalty); expDmgRanged is reported
// alongside for the Ranger. Armor (Aegis, 2) is not subtracted —
// reported separately as armour on the floor's threat line.
// Expected incoming damage is NOT modelled as a single number (no
// honest closed form exists for alerted/adjacent counts); instead the
// harness reports the floor-entry threat aggregates (enemy count,
// elite count, enemy HP pool, enemy atk sum, boss stats) plus the
// MEASURED damage-taken-per-turn on that floor, and turns-to-clear =
// enemyHpPool / expDmgPerAction (optimistic lower bound: every hero
// action lands on an enemy).
//
// Usage:
//   SEEDS=13-24 MODE=telemetry node tests/harness/mc9-power-telemetry.cjs
//   MODEL=overlay MC9_GAME_ROOT=/tmp/mc9-instrument-overlay-game \
//     node tests/harness/mc9-power-telemetry.cjs --candidate=4d41ce1...
//   SELFTEST=1 node tests/harness/mc9-power-telemetry.cjs
// Output: per-run JSONs verify/mc9-balance/telemetry/
//   mc9-telemetry-<model>-<class>-<diff>-s<seed>.json
//   + mc9-telemetry-<model>-summary-seeds<lo>-<hi>.json
//   + mc9-telemetry-model-table.json (theoretical Stage A table)
// Exit codes: 0 = executed clean (this is diagnostics, not a band
// gate — band verdicts are recorded in the summary for reference
// only); 1 = execution problem (exception / invalid transition /
// self-test failure). Seeds 101-200 and 201+ are NEVER used here.
const fs = require('fs');
const path = require('path');
const { boot } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');
const measure = require('./mc9-measure.cjs');

const ROOT = path.join(__dirname, '..', '..');
const GAME_ROOT = process.env.MC9_GAME_ROOT
  ? path.resolve(process.env.MC9_GAME_ROOT) : ROOT;
const MODEL = process.env.MODEL || 'baseline';
const SELFTEST = process.env.SELFTEST === '1';
const SEED_SPEC = SELFTEST ? '13-13' : (process.env.SEEDS || '13-24');
const [sLo, sHi] = SEED_SPEC.split('-').map(Number);
const SEEDS = [];
for (let s = sLo; s <= sHi; s++) SEEDS.push(s);
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const BASE_CAP = 1200, HARD_CEILING = 3000, NO_PROGRESS_CUT = 300;
const STALL_WINDOW = 100, ITER_CAP = 10000;
const OUT_DIR = process.env.MC9_OUT_DIR
  ? path.resolve(process.env.MC9_OUT_DIR)
  : path.join(ROOT, 'verify', 'mc9-balance', 'telemetry');
const OVERLAY_LABEL = process.env.MC9_OVERLAY_LABEL ||
  (MODEL === 'overlay'
    ? 'd3a-overlay: pre-MC-074 retirement persistence — applyRelic does NOT call _removeRelicEffect on retirement (one line, /tmp copy only, never committed); duplicate refusal + receipts kept'
    : null);

// Game script from an arbitrary root (same concatenation as
// load-game.cjs gameScript(), which is pinned to this worktree).
function gameScriptFromRoot(root) {
  const order = JSON.parse(fs.readFileSync(path.join(root, 'src', 'load-order.json'), 'utf8')).modules;
  return order.map((rel) => '\n// ---- ' + rel + ' ----\n' + fs.readFileSync(path.join(root, rel), 'utf8')).join('\n');
}
const SCRIPT = gameScriptFromRoot(GAME_ROOT);

// Provenance (MC-088): git HEAD when loading this worktree; when a
// /tmp game root is in use the git path is REFUSED (the worktree HEAD
// would misdescribe the patched copy) and --candidate is mandatory.
function resolveGameCommit() {
  if (GAME_ROOT !== ROOT) {
    const flag = process.argv.find((a) => a.indexOf('--candidate=') === 0);
    if (flag) {
      const v = flag.slice('--candidate='.length);
      if (/^[0-9a-f]{40}$/.test(v)) return { commit: v, source: 'candidate-flag' };
      console.error('--candidate value is not a 40-hex commit SHA: ' + v);
    }
    console.error('FATAL: MC9_GAME_ROOT is set (overlay/diagnostic game copy) — --candidate=<40-hex-sha> is mandatory for provenance. Refusing to run.');
    process.exit(2);
  }
  try {
    const out = require('child_process').execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (/^[0-9a-f]{40}$/.test(out)) return { commit: out, source: 'git' };
  } catch (e) { /* fall through to --candidate */ }
  const flag = process.argv.find((a) => a.indexOf('--candidate=') === 0);
  if (flag) {
    const v = flag.slice('--candidate='.length);
    if (/^[0-9a-f]{40}$/.test(v)) return { commit: v, source: 'candidate-flag' };
    console.error('--candidate value is not a 40-hex commit SHA: ' + v);
  }
  console.error('FATAL: cannot determine the game commit (no git HEAD and no --candidate=<sha>). Refusing to run.');
  process.exit(2);
}
const _gc = resolveGameCommit();
const GAME_COMMIT = _gc.commit;
const GAME_COMMIT_SOURCE = _gc.source;

// ---- power snapshot (read-only over the vm game object) ----
function powerSnapshot(G, ctx) {
  const p = G.player;
  const w = (G.WEAPONS && G.WEAPONS[p.weaponIdx]) || {};
  const atk = (typeof G.getPlayerAtk === 'function') ? G.getPlayerAtk() : 0;
  const crit = (typeof G.getCritChance === 'function') ? G.getCritChance() : 0;
  const dodge = (typeof G.getDodgeChance === 'function') ? G.getDodgeChance() : 0;
  const lifesteal = (typeof G.getLifesteal === 'function') ? G.getLifesteal() : 0;
  const thorns = (typeof G.getThorns === 'function') ? G.getThorns() : 0;
  const goldMult = (typeof G.getGoldMult === 'function') ? G.getGoldMult() : 1;
  // Threat aggregates at this moment (difficulty-scaled values as spawned).
  let enemyHpPool = 0, enemyAtkSum = 0, elites = 0, armored = 0;
  const types = {};
  let boss = null;
  for (const e of G.enemies) {
    types[e.type] = (types[e.type] || 0) + 1;
    enemyHpPool += e.hp; enemyAtkSum += e.atk;
    if (e.elite) elites++;
    if (e.armor) armored++;
    if (e.boss) boss = { type: e.type, name: e.name, hp: e.hp, maxhp: e.maxhp, atk: e.atk, specialName: e.specialName || null, specialBonus: e.specialBonus || null, specialCycle: e.specialCycle || null };
  }
  const rs = G.runStats || {};
  const fountainsAvailable = (G.fountains || []).filter((f) => !f.used).length;
  return {
    floor: G.floorNum, turn: G.turnCount,
    hp: p.hp, maxhp: p.maxhp, hpFrac: +(p.hp / p.maxhp).toFixed(3),
    weaponIdx: p.weaponIdx, weaponName: w.name || null, weaponAtk: (typeof w.atk === 'number') ? w.atk : null,
    weaponTier: (typeof w.tier === 'number') ? w.tier : null, weaponSpecial: w.special || null,
    atk, bonusAtk: p.bonusAtk || 0, bonusMaxHp: p.bonusMaxHp || 0,
    classAtkBonus: p.classAtkBonus || 0,
    crit: +crit.toFixed(3), dodge: +dodge.toFixed(3),
    lifesteal: +lifesteal.toFixed(3), thorns,
    potionBonus: p.potionBonus || 0, goldMult: +goldMult.toFixed(2),
    potionHeal: 16 + (p.potionBonus || 0),
    expDmgPerAction: +(((atk + 1) * (1 + crit)).toFixed(2)),
    expDmgRanged: +(((Math.max(1, atk + 1 - 1)) * (1 + crit)).toFixed(2)),
    potions: p.potions,
    consumables: p.consumables ? { bomb: p.consumables.bomb | 0, bandage: p.consumables.bandage | 0, smoke: p.consumables.smoke | 0 } : null,
    fountainsAvailable,
    gold: G.gold, relics: (p.relics || []).slice(), relicCount: (p.relics || []).length,
    retired: (ctx.retired || []).slice(),
    retiredPower: Object.assign({}, ctx.retiredPower),
    enemies: G.enemies.length, elites, armored, types,
    enemyHpPool, enemyAtkSum,
    meanEnemyAtk: G.enemies.length ? +(enemyAtkSum / G.enemies.length).toFixed(2) : 0,
    turnsToClear: (atk > 0 && enemyHpPool > 0) ? +(enemyHpPool / ((atk + 1) * (1 + crit))).toFixed(1) : null,
    boss,
    merchantPresent: !!G.merchant,
    kills: G.kills, damageTaken: rs.damageTaken || 0, damageDealt: rs.damageDealt || 0,
    goldEarned: rs.goldEarned || 0, goldSpent: rs.goldSpent || 0,
    merchantBuys: rs.merchantBuys || 0, potionsDrunk: rs.potionsDrunk || 0,
    bossesSlain: rs.bossesSlain || 0, eliteKills: rs.eliteKills || 0,
    dodges: rs.dodges || 0, overheal: rs.overheal || 0,
  };
}

// Net statistical effect of a relic replacement: before/after diff of
// the relic effect fields (exact, including HP clamping), plus the
// retired relic's table delta (the power the overlay would retain).
function relicFieldDiff(before, after) {
  const fields = ['bonusMaxHp', 'maxhp', 'hp', 'bonusAtk', 'potionBonus', 'goldMult', 'critChance', 'dodgeChance', 'lifesteal', 'thorns'];
  const out = {};
  for (const f of fields) {
    const b = (before[f] === undefined ? (f === 'goldMult' ? 1 : 0) : before[f]);
    const a = (after[f] === undefined ? (f === 'goldMult' ? 1 : 0) : after[f]);
    const d = +(a - b).toFixed(3);
    if (d !== 0) out[f] = d;
  }
  return out;
}
function playerEffectFields(p) {
  return { bonusMaxHp: p.bonusMaxHp || 0, maxhp: p.maxhp, hp: p.hp, bonusAtk: p.bonusAtk || 0,
    potionBonus: p.potionBonus || 0, goldMult: p.goldMult || 1, critChance: p.critChance || 0,
    dodgeChance: p.dodgeChance || 0, lifesteal: p.lifesteal || 0, thorns: p.thorns || 0 };
}

// ---- one instrumented run ----
function runAttempt(cls, diff, seed) {
  const G = boot(SCRIPT);
  const ctx = {
    rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0,
    retired: [], retiredPower: { bonusAtk: 0, bonusMaxHp: 0, critChance: 0, dodgeChance: 0, lifesteal: 0, thorns: 0, potionBonus: 0, goldMult: 0 },
    events: [], applyRelicCalls: 0, merchantOpens: 0, merchantBuysSeen: 0,
    pendingRelicSource: null, // 'merchant' while inside a buy dispatch
  };
  const events = ctx.events;
  function pushEvent(ev) { ev.seq = events.length; events.push(ev); }

  // Wrap applyRelic (relic grant / retirement). No RNG, no game-state
  // writes — pure observation around the original call.
  const origApplyRelic = G.applyRelic;
  G.applyRelic = function (p, id, opts) {
    const before = playerEffectFields(p);
    const relicsBefore = (p.relics || []).slice();
    const result = origApplyRelic(p, id, opts);
    ctx.applyRelicCalls++;
    if (result && result.ok) {
      const after = playerEffectFields(p);
      const netEffect = relicFieldDiff(before, after);
      let retiredTableDelta = null;
      if (result.removed) {
        try { retiredTableDelta = (typeof G._relicEffectDelta === 'function') ? G._relicEffectDelta(result.removed) : null; } catch (e) { retiredTableDelta = null; }
        ctx.retired.push(result.removed);
        if (retiredTableDelta) {
          for (const k of ['bonusAtk', 'bonusMaxHp', 'critChance', 'dodgeChance', 'lifesteal', 'thorns', 'potionBonus', 'goldMult']) {
            if (typeof retiredTableDelta[k] === 'number') ctx.retiredPower[k] = +(ctx.retiredPower[k] + retiredTableDelta[k]).toFixed(3);
          }
        }
      }
      pushEvent({
        kind: 'relic', floor: G.floorNum, turn: G.turnCount,
        id, source: ctx.pendingRelicSource || 'field',
        removed: result.removed || null, retiredTableDelta,
        netEffect, relicsBefore, relicsAfter: (p.relics || []).slice(),
        snap: powerSnapshot(G, ctx),
      });
    }
    return result;
  };

  // §4.4: wrap resolveRelicOffer (deliberate replacement at the cap).
  // Cap retirements no longer flow through applyRelic's retirement
  // block — the outgoing relic is retired inside resolveRelicOffer,
  // and the incoming relic is then applied via applyRelic (length 7,
  // no second retirement). Without this wrapper the telemetry is blind
  // to every replacement: the SELFTEST "retirements recorded" check
  // reads 0 on a branch where 120 replacements happen in 48 Delver
  // runs (MC9_RELIC_CHOICE_EVIDENCE.md §5). Same shape as the
  // applyRelic wrapper above; the inner applyRelic call for the
  // incoming relic records its own event (removed null), so
  // retirements are counted exactly once, here.
  const origResolveRelicOffer = G.resolveRelicOffer;
  if (typeof origResolveRelicOffer === 'function') {
    G.resolveRelicOffer = function (p, choice) {
      const offerBefore = p && p.pendingRelicOffer;
      const before = playerEffectFields(p);
      const relicsBefore = (p.relics || []).slice();
      const result = origResolveRelicOffer(p, choice);
      if (result && result.ok && result.action === 'replace' && result.replaced) {
        const after = playerEffectFields(p);
        const netEffect = relicFieldDiff(before, after);
        let retiredTableDelta = null;
        try { retiredTableDelta = (typeof G._relicEffectDelta === 'function') ? G._relicEffectDelta(result.replaced) : null; } catch (e) { retiredTableDelta = null; }
        ctx.retired.push(result.replaced);
        if (retiredTableDelta) {
          for (const k of ['bonusAtk', 'bonusMaxHp', 'critChance', 'dodgeChance', 'lifesteal', 'thorns', 'potionBonus', 'goldMult']) {
            if (typeof retiredTableDelta[k] === 'number') ctx.retiredPower[k] = +(ctx.retiredPower[k] + retiredTableDelta[k]).toFixed(3);
          }
        }
        pushEvent({
          kind: 'relic', floor: G.floorNum, turn: G.turnCount,
          id: offerBefore ? offerBefore.id : null,
          source: (offerBefore && offerBefore.source) || ctx.pendingRelicSource || 'field',
          removed: result.replaced, retiredTableDelta,
          netEffect, relicsBefore, relicsAfter: (p.relics || []).slice(),
          snap: powerSnapshot(G, ctx),
        });
      }
      return result;
    };
  }

  // Wrap dispatchAction (merchant open/buy/close). No RNG, no writes.
  const origDispatch = G.dispatchAction;
  G.dispatchAction = function (type, payload) {
    if (type === 'buy' && G.merchantOpen && typeof G.merchantStock === 'function') {
      const stock = G.merchantStock();
      const slot = payload && typeof payload.slot === 'number' ? payload.slot : null;
      const entry = (stock && slot !== null) ? stock[slot] : null;
      const goldBefore = G.gold, buysBefore = (G.runStats && G.runStats.merchantBuys) || 0;
      ctx.pendingRelicSource = (entry && entry.type === 'relic') ? 'merchant' : null;
      const ret = origDispatch(type, payload);
      ctx.pendingRelicSource = null;
      if (ret) {
        ctx.merchantBuysSeen++;
        pushEvent({
          kind: 'merchant_buy', floor: G.floorNum, turn: G.turnCount,
          slot, entry: entry ? { type: entry.type, name: entry.name, price: entry.price, idx: entry.idx, qty: entry.qty, atk: (entry.type === 'weapon' && entry.idx !== undefined && G.WEAPONS && G.WEAPONS[entry.idx]) ? G.WEAPONS[entry.idx].atk : undefined } : null,
          goldBefore, goldAfter: G.gold, buysBefore, buysAfter: (G.runStats && G.runStats.merchantBuys) || 0,
        });
      }
      return ret;
    }
    if (type === 'merchant') {
      const wasOpen = !!G.merchantOpen;
      const stockBefore = (!wasOpen && G.merchant && typeof G.merchantStock === 'function')
        ? G.merchantStock() : null;
      const ret = origDispatch(type, payload);
      if (!wasOpen && G.merchantOpen && stockBefore) {
        ctx.merchantOpens++;
        pushEvent({
          kind: 'merchant_open', floor: G.floorNum, turn: G.turnCount,
          gold: G.gold, potions: G.player.potions, relics: (G.player.relics || []).length,
          weaponIdx: G.player.weaponIdx,
          weaponAtk: (G.WEAPONS && G.WEAPONS[G.player.weaponIdx]) ? G.WEAPONS[G.player.weaponIdx].atk : null,
          stock: stockBefore.map((e) => ({ slot: e.slot, type: e.type, name: e.name, price: e.price, idx: e.idx, qty: e.qty, sold: !!e.sold, atk: (e.type === 'weapon' && e.idx !== undefined && G.WEAPONS && G.WEAPONS[e.idx]) ? G.WEAPONS[e.idx].atk : undefined })),
        });
      } else if (wasOpen && !G.merchantOpen) {
        const stockAfter = (typeof G.merchantStock === 'function') ? G.merchantStock() : null;
        pushEvent({
          kind: 'merchant_close', floor: G.floorNum, turn: G.turnCount,
          gold: G.gold, potions: G.player.potions, relics: (G.player.relics || []).length,
          weaponIdx: G.player.weaponIdx,
          weaponAtk: (G.WEAPONS && G.WEAPONS[G.player.weaponIdx]) ? G.WEAPONS[G.player.weaponIdx].atk : null,
          stock: stockAfter ? stockAfter.map((e) => ({ slot: e.slot, type: e.type, name: e.name, price: e.price, idx: e.idx, qty: e.qty, sold: !!e.sold, atk: (e.type === 'weapon' && e.idx !== undefined && G.WEAPONS && G.WEAPONS[e.idx]) ? G.WEAPONS[e.idx].atk : undefined })) : null,
        });
      }
      return ret;
    }
    return origDispatch(type, payload);
  };

  measure.startSeededRun(G, cls, diff, seed);
  const perFloor = {};
  const floorEntries = {};
  function ensureFloor(f) {
    if (!perFloor[f]) perFloor[f] = {
      floor: f, turns: 0, combatTurns: 0, sumAdj: 0, turnsAdj2plus: 0,
      damage: 0, turnsWithDamage: 0, maxAdj: 0, kills: 0, damageDealt: 0,
      potionsDrunk: 0, entry: null, entryTurn: G.turnCount,
    };
    return perFloor[f];
  }
  function adjCount() {
    let n = 0;
    for (const e of G.enemies) if (G.dist(e.x, e.y, G.player.x, G.player.y) === 1) n++;
    return n;
  }
  function recordFloorEntry(f) {
    const snap = powerSnapshot(G, ctx);
    floorEntries[f] = snap;
    ensureFloor(f).entry = snap;
    ensureFloor(f).entryTurn = G.turnCount;
    pushEvent({
      kind: (G.floorNum === 5 || G.floorNum === 10 || G.floorNum === 15 || G.floorNum === 20 || G.floorNum === 25) ? 'boss_entry' : 'floor_entry',
      floor: f, turn: G.turnCount, biome: (typeof G.getBiomeForFloor === 'function') ? (G.getBiomeForFloor(f).shortId || G.getBiomeForFloor(f).id) : null,
      snap,
    });
  }
  recordFloorEntry(1);
  let lastSig = bot.progressSig(G);
  let lastSigChangeTurn = 0;
  let nextStallMark = STALL_WINDOW;
  let iters = 0, iterationBoundHit = false, ceilingHit = false, noProgressCut = false;
  const stalledStates = [];
  const invalidTransitions = [];
  let bossesSlainSeen = 0;
  let bossFloorEntryTurn = null, bossFloorEntryHp = null, bossFloorEntryDmg = 0;
  function checkInvariants() {
    const problems = [];
    if (['playing', 'dead', 'won'].indexOf(G.gameState) === -1) problems.push('gameState=' + G.gameState);
    if (!(G.floorNum >= 1 && G.floorNum <= 25)) problems.push('floorNum=' + G.floorNum);
    if (G.turnCount > HARD_CEILING) problems.push('turnCount=' + G.turnCount);
    if (!(G.player.hp >= 0 && G.player.hp <= G.player.maxhp)) problems.push('hp=' + G.player.hp + '/' + G.player.maxhp);
    if (G.gold < 0) problems.push('gold=' + G.gold);
    if (!G.isFloor(G.player.x, G.player.y)) problems.push('player off-floor at ' + G.player.x + ',' + G.player.y);
    return problems;
  }
  while (G.gameState === 'playing' && G.turnCount < HARD_CEILING && iters < ITER_CAP) {
    iters++;
    const bad = checkInvariants();
    if (bad.length) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: bad.join('; ') });
    const fBefore = G.floorNum;
    const pf = ensureFloor(fBefore);
    const adjBefore = adjCount();
    const rs0 = G.runStats || {};
    const dmgBefore = rs0.damageTaken || 0, dealtBefore = rs0.damageDealt || 0;
    const killsBefore = G.kills, potionsBefore = rs0.potionsDrunk || 0;
    const bossesBefore = rs0.bossesSlain || 0;
    if (fBefore === 5 || fBefore === 10 || fBefore === 15 || fBefore === 20 || fBefore === 25) {
      if (bossFloorEntryTurn === null) { bossFloorEntryTurn = G.turnCount; bossFloorEntryHp = G.player.hp; bossFloorEntryDmg = dmgBefore; }
    }
    bot.stepSkilledV12(G, ctx);
    const rs1 = G.runStats || {};
    const dmgAfter = rs1.damageTaken || 0, dealtAfter = rs1.damageDealt || 0;
    const dDmg = dmgAfter - dmgBefore;
    pf.turns++;
    if (adjBefore > 0) {
      pf.combatTurns++;
      pf.sumAdj += adjBefore;
      if (adjBefore >= 2) pf.turnsAdj2plus++;
      if (adjBefore > pf.maxAdj) pf.maxAdj = adjBefore;
    }
    if (dDmg > 0) { pf.damage += dDmg; pf.turnsWithDamage++; }
    pf.kills += (G.kills - killsBefore);
    pf.damageDealt += (dealtAfter - dealtBefore);
    pf.potionsDrunk += ((rs1.potionsDrunk || 0) - potionsBefore);
    // Boss kill this turn -> boss_exit event.
    if ((rs1.bossesSlain || 0) > bossesBefore) {
      bossesSlainSeen = rs1.bossesSlain || 0;
      pushEvent({
        kind: 'boss_exit', floor: fBefore, turn: G.turnCount,
        bossSlain: true, turnsOnBossFloor: bossFloorEntryTurn === null ? null : (G.turnCount - bossFloorEntryTurn),
        hpAtEntry: bossFloorEntryHp, hpAtExit: G.player.hp,
        damageTakenOnBossFloor: bossFloorEntryTurn === null ? null : (dmgAfter - bossFloorEntryDmg),
        snap: powerSnapshot(G, ctx),
      });
      bossFloorEntryTurn = null;
    }
    if (G.gameState !== 'playing') break;
    if (G.floorNum !== fBefore) {
      bossFloorEntryTurn = null;
      recordFloorEntry(G.floorNum);
    }
    const sig = bot.progressSig(G);
    if (sig !== lastSig) {
      lastSig = sig; lastSigChangeTurn = G.turnCount; nextStallMark = STALL_WINDOW;
    } else {
      const idle = G.turnCount - lastSigChangeTurn;
      if (idle >= nextStallMark) {
        stalledStates.push({ turn: G.turnCount, floor: G.floorNum, x: G.player.x, y: G.player.y });
        nextStallMark += STALL_WINDOW;
      }
      if (idle >= NO_PROGRESS_CUT) { noProgressCut = true; break; }
    }
  }
  if (G.gameState === 'playing' && iters >= ITER_CAP) iterationBoundHit = true;
  if (G.gameState === 'playing' && G.turnCount >= HARD_CEILING) ceilingHit = true;
  const outcome = G.gameState === 'won' ? 'won' : (G.gameState === 'dead' ? 'dead' : 'stalled');
  const rs = G.runStats || {};
  if (outcome === 'won' && G.floorNum !== 25) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'won on floor ' + G.floorNum + ' (expected 25)' });
  if (outcome === 'dead' && G.player.hp !== 0) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'dead with hp=' + G.player.hp + ' (expected 0)' });
  if (outcome === 'stalled' && G.turnCount < BASE_CAP && !iterationBoundHit && !noProgressCut) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'stalled with turnCount ' + G.turnCount + ' < base cap ' + BASE_CAP });
  const weapon = (G.WEAPONS && G.WEAPONS[G.player.weaponIdx]) || {};
  const dc = outcome === 'dead' ? bot.deathCause(G) : { cause: null, blow: null };
  // Final floor summary: close out the last floor's aggregates.
  const floorSummaries = [];
  for (let f = 1; f <= 25; f++) {
    if (!perFloor[f]) continue;
    const pf = perFloor[f];
    floorSummaries.push({
      floor: f, entryTurn: pf.entryTurn,
      turns: pf.turns, combatTurns: pf.combatTurns,
      meanAdjInCombat: pf.combatTurns ? +(pf.sumAdj / pf.combatTurns).toFixed(2) : 0,
      shareCombatTurnsAdj2plus: pf.combatTurns ? +(pf.turnsAdj2plus / pf.combatTurns).toFixed(3) : 0,
      damageTaken: pf.damage, damageTakenPerTurn: pf.turns ? +(pf.damage / pf.turns).toFixed(2) : 0,
      shareTurnsWithDamage: pf.turns ? +(pf.turnsWithDamage / pf.turns).toFixed(3) : 0,
      maxAdj: pf.maxAdj, kills: pf.kills, damageDealt: pf.damageDealt,
      damageDealtPerTurn: pf.turns ? +(pf.damageDealt / pf.turns).toFixed(2) : 0,
      potionsDrunk: pf.potionsDrunk,
      entry: pf.entry,
    });
  }
  pushEvent({
    kind: 'run_end', floor: G.floorNum, turn: G.turnCount, outcome,
    deathCause: dc.cause, deathBlow: dc.blow,
    snap: powerSnapshot(G, ctx),
  });
  return {
    seed, difficulty: diff, class: cls, policy: 'v1.2',
    botVersion: bot.BOT_VERSION_V12, gameCommit: GAME_COMMIT,
    gameCommitSource: GAME_COMMIT_SOURCE, model: MODEL,
    overlay: OVERLAY_LABEL,
    baseCap: BASE_CAP, hardCeiling: HARD_CEILING, noProgressCutTurns: NO_PROGRESS_CUT,
    outcome, outcomeDetail: outcome === 'stalled' ? (noProgressCut ? 'bot-stalled' : (ceilingHit ? 'ceiling-censored' : 'iter-bound')) : outcome,
    floorsReached: (rs.floorsReached && rs.floorsReached >= G.floorNum) ? rs.floorsReached : G.floorNum,
    floorAtEnd: G.floorNum, turns: G.turnCount, iterations: iters, iterationBoundHit,
    ceilingHit, noProgressCut,
    deathCause: dc.cause, deathBlow: dc.blow,
    kills: G.kills, bossesSlain: rs.bossesSlain || 0,
    weaponFinal: weapon.name || null, weaponAtk: (typeof weapon.atk === 'number') ? weapon.atk : null,
    relicsFinal: (G.player.relics || []).length,
    retiredFinal: ctx.retired.slice(), retiredPowerFinal: Object.assign({}, ctx.retiredPower),
    consumablesFinal: G.player.consumables ? { bomb: G.player.consumables.bomb | 0, bandage: G.player.consumables.bandage | 0, smoke: G.player.consumables.smoke | 0 } : null,
    potionsLeft: G.player.potions, hpAtEnd: G.player.hp, maxhpAtEnd: G.player.maxhp,
    goldEarned: rs.goldEarned || 0, goldSpent: rs.goldSpent || 0, goldFinal: G.gold,
    merchantBuys: rs.merchantBuys || 0, merchantOpens: ctx.merchantOpens,
    potionsUsed: rs.potionsDrunk || 0, overheal: rs.overheal || 0, dodges: rs.dodges || 0,
    damageDealt: rs.damageDealt || 0, damageTaken: rs.damageTaken || 0,
    applyRelicCalls: ctx.applyRelicCalls,
    stalledStates, invalidTransitions,
    floorSummaries, events,
  };
}

// ---- Stage A theoretical model table (from the live game tables) ----
// Per floor: weapon tier unlocked + atk range, eligible enemy types'
// mean HP/atk (unweighted, Delver-scaled), nominal enemy count,
// boss stats (Delver-scaled), relic-pool mean per-grant effect.
// This is the causal-model baseline the measured curves are judged
// against; it is computed from the booted game, not hand-typed.
function modelTable() {
  const G = boot(SCRIPT);
  G.setDifficulty('delver');
  const out = { difficulty: 'delver', enemyHpMult: 0.8, enemyAtkMult: 0.8, floors: [], relicPool: null };
  // Relic pool means (table deltas via _relicEffectDelta on a scratch run).
  const pool = [];
  for (const r of G.RELICS) {
    const d = G._relicEffectDelta(r.id);
    if (d) pool.push({ id: r.id, cursed: !!r.cursed, delta: d });
  }
  function meanPool(k, cursedOnly) {
    const rows = pool.filter((p) => cursedOnly === undefined || p.cursed === cursedOnly);
    return +(rows.reduce((a, p) => a + (p.delta[k] || 0), 0) / rows.length).toFixed(3);
  }
  out.relicPool = {
    n: pool.length, cursed: pool.filter((p) => p.cursed).length,
    meanBonusAtk: meanPool('bonusAtk'), meanBonusMaxHp: meanPool('bonusMaxHp'),
    meanCrit: meanPool('critChance'), meanDodge: meanPool('dodgeChance'),
    meanLifesteal: meanPool('lifesteal'), meanThorns: meanPool('thorns'),
    meanPotionBonus: meanPool('potionBonus'), meanGoldMult: meanPool('goldMult'),
    meanBonusAtkBeneficialOnly: meanPool('bonusAtk', false),
    meanBonusMaxHpBeneficialOnly: meanPool('bonusMaxHp', false),
  };
  for (let f = 1; f <= 25; f++) {
    const biome = G.getBiomeForFloor(f);
    const shortId = biome.shortId || biome.id;
    const eligible = [];
    for (const t in G.ENEMY_TYPES) {
      const def = G.ENEMY_TYPES[t];
      if (def.boss) continue;
      if (f < (def.minFloor || 1)) continue;
      if (!((def.weights && def.weights[shortId]) || 0)) continue;
      eligible.push({ type: t, hp: Math.max(1, Math.round(def.hp(f) * 0.8)), atk: Math.max(1, Math.round(def.atk(f) * 0.8)), weight: def.weights[shortId], armor: def.armor || 0 });
    }
    const meanHp = +(eligible.reduce((a, e) => a + e.hp, 0) / eligible.length).toFixed(1);
    const meanAtk = +(eligible.reduce((a, e) => a + e.atk, 0) / eligible.length).toFixed(2);
    const wMeanHp = +(eligible.reduce((a, e) => a + e.hp * e.weight, 0) / eligible.reduce((a, e) => a + e.weight, 0)).toFixed(1);
    const wMeanAtk = +(eligible.reduce((a, e) => a + e.atk * e.weight, 0) / eligible.reduce((a, e) => a + e.weight, 0)).toFixed(2);
    const tier = G.tierForFloor(f);
    const tierWeapons = G.WEAPONS.filter((w) => w.tier === tier);
    const nominalCount = (f === 5 || f === 10 || f === 15 || f === 20 || f === 25) ? 4
      : (f === 1 ? 3 : f === 2 ? 5 : f === 3 ? 6 : f === 4 ? 8 : 2 * f);
    let boss = null;
    if (f === 5) boss = { type: 'king', hp: Math.round(50 * 0.8), atk: Math.round(6 * 0.8) };
    else if (G.BOSS_TABLE && G.BOSS_TABLE[f]) {
      const b = G.BOSS_TABLE[f];
      boss = { type: b.type, hp: Math.round(b.hp * 0.8), atk: Math.round(b.atk * 0.8), specialBonus: b.specialBonus, specialCycle: b.specialCycle };
    }
    out.floors.push({
      floor: f, biome: shortId, isBossFloor: [5, 10, 15, 20, 25].indexOf(f) !== -1,
      tierUnlocked: tier, tierWeaponAtkMin: Math.min.apply(null, tierWeapons.map((w) => w.atk)),
      tierWeaponAtkMax: Math.max.apply(null, tierWeapons.map((w) => w.atk)),
      eligibleEnemyTypes: eligible.length, meanEnemyHp: meanHp, meanEnemyAtk: meanAtk,
      weightedMeanEnemyHp: wMeanHp, weightedMeanEnemyAtk: wMeanAtk,
      nominalEnemyCount: nominalCount, boss,
      merchantFloor: (G.MERCHANT_FLOORS || []).indexOf(f) !== -1,
    });
  }
  return out;
}

// ---- aggregation across runs ----
function meanOf(rows, f) {
  if (!rows.length) return null;
  return +(rows.reduce((a, r) => a + (f(r) || 0), 0) / rows.length).toFixed(2);
}
function medianOf(rows, f) {
  if (!rows.length) return null;
  const v = rows.map(f).sort((a, b) => a - b);
  const m = v[Math.floor(v.length / 2)];
  return +m.toFixed(2);
}
function summarize(runs) {
  const n = runs.length || 1;
  const wins = runs.filter((r) => r.outcome === 'won');
  const dead = runs.filter((r) => r.outcome === 'dead');
  const stalled = runs.filter((r) => r.outcome === 'stalled');
  // Per-floor entry curves (all runs reaching the floor).
  const perFloor = {};
  for (let f = 1; f <= 25; f++) {
    const entries = runs.map((r) => (r.floorSummaries.find((s) => s.floor === f) || {}).entry).filter(Boolean);
    if (!entries.length) { perFloor[f] = null; continue; }
    const sums = runs.map((r) => r.floorSummaries.find((s) => s.floor === f)).filter(Boolean);
    perFloor[f] = {
      n: entries.length,
      meanHp: meanOf(entries, (e) => e.hp), medianHp: medianOf(entries, (e) => e.hp),
      meanMaxhp: meanOf(entries, (e) => e.maxhp), medianMaxhp: medianOf(entries, (e) => e.maxhp),
      meanAtk: meanOf(entries, (e) => e.atk), medianAtk: medianOf(entries, (e) => e.atk),
      meanExpDmg: meanOf(entries, (e) => e.expDmgPerAction), medianExpDmg: medianOf(entries, (e) => e.expDmgPerAction),
      meanCrit: meanOf(entries, (e) => e.crit), meanDodge: meanOf(entries, (e) => e.dodge),
      meanLifesteal: meanOf(entries, (e) => e.lifesteal), meanThorns: meanOf(entries, (e) => e.thorns),
      meanPotionBonus: meanOf(entries, (e) => e.potionBonus), meanPotionHeal: meanOf(entries, (e) => e.potionHeal),
      meanPotions: meanOf(entries, (e) => e.potions), meanGold: meanOf(entries, (e) => e.gold),
      meanRelics: meanOf(entries, (e) => e.relicCount),
      meanWeaponAtk: meanOf(entries, (e) => e.weaponAtk),
      meanRetiredBonusAtk: meanOf(entries, (e) => (e.retiredPower || {}).bonusAtk || 0),
      meanRetiredBonusMaxHp: meanOf(entries, (e) => (e.retiredPower || {}).bonusMaxHp || 0),
      meanRetiredCount: meanOf(entries, (e) => (e.retired || []).length),
      meanEnemies: meanOf(entries, (e) => e.enemies), meanElites: meanOf(entries, (e) => e.elites),
      meanEnemyHpPool: meanOf(entries, (e) => e.enemyHpPool), meanEnemyAtkSum: meanOf(entries, (e) => e.enemyAtkSum),
      meanTurnsToClear: meanOf(entries, (e) => e.turnsToClear),
      meanDamageTakenPerTurn: meanOf(sums, (s) => s.damageTakenPerTurn),
      meanTurnsOnFloor: meanOf(sums, (s) => s.turns),
      meanKillsOnFloor: meanOf(sums, (s) => s.kills),
      meanDamageDealtPerTurn: meanOf(sums, (s) => s.damageDealtPerTurn),
      meanPotionsDrunkOnFloor: meanOf(sums, (s) => s.potionsDrunk),
    };
  }
  // Per-difficulty floor curves (entry means only — the comparison axis).
  const byDiffFloor = {};
  for (const diff of DIFFS) {
    const sub = runs.filter((r) => r.difficulty === diff);
    byDiffFloor[diff] = {};
    for (let f = 1; f <= 25; f++) {
      const entries = sub.map((r) => (r.floorSummaries.find((s) => s.floor === f) || {}).entry).filter(Boolean);
      if (!entries.length) { byDiffFloor[diff][f] = null; continue; }
      byDiffFloor[diff][f] = {
        n: entries.length,
        meanHp: meanOf(entries, (e) => e.hp), meanMaxhp: meanOf(entries, (e) => e.maxhp),
        meanAtk: meanOf(entries, (e) => e.atk), meanExpDmg: meanOf(entries, (e) => e.expDmgPerAction),
        meanCrit: meanOf(entries, (e) => e.crit), meanDodge: meanOf(entries, (e) => e.dodge),
        meanLifesteal: meanOf(entries, (e) => e.lifesteal), meanThorns: meanOf(entries, (e) => e.thorns),
        meanPotions: meanOf(entries, (e) => e.potions), meanGold: meanOf(entries, (e) => e.gold),
        meanRelics: meanOf(entries, (e) => e.relicCount),
        meanRetiredBonusAtk: meanOf(entries, (e) => (e.retiredPower || {}).bonusAtk || 0),
        meanRetiredBonusMaxHp: meanOf(entries, (e) => (e.retiredPower || {}).bonusMaxHp || 0),
        meanEnemyHpPool: meanOf(entries, (e) => e.enemyHpPool),
        meanTurnsToClear: meanOf(entries, (e) => e.turnsToClear),
      };
    }
  }
  // Class progression by floor band (Delver only — the band that must pass).
  const bands = [[1, 5], [6, 10], [11, 15], [16, 20], [21, 25]];
  const byClassBand = {};
  for (const cls of CLASSES) {
    byClassBand[cls] = {};
    for (const [lo, hi] of bands) {
      const entries = [];
      for (const r of runs) {
        if (r.class !== cls || r.difficulty !== 'delver') continue;
        for (let f = lo; f <= hi; f++) {
          const e = (r.floorSummaries.find((s) => s.floor === f) || {}).entry;
          if (e) entries.push(e);
        }
      }
      byClassBand[cls][lo + '-' + hi] = entries.length ? {
        n: entries.length,
        meanHp: meanOf(entries, (e) => e.hp), meanMaxhp: meanOf(entries, (e) => e.maxhp),
        meanAtk: meanOf(entries, (e) => e.atk), meanExpDmg: meanOf(entries, (e) => e.expDmgPerAction),
        meanCrit: meanOf(entries, (e) => e.crit), meanDodge: meanOf(entries, (e) => e.dodge),
        meanLifesteal: meanOf(entries, (e) => e.lifesteal),
        meanWeaponAtk: meanOf(entries, (e) => e.weaponAtk),
        meanRelics: meanOf(entries, (e) => e.relicCount),
        meanRetiredBonusAtk: meanOf(entries, (e) => (e.retiredPower || {}).bonusAtk || 0),
      } : null;
    }
  }
  // Conditional survival.
  function condSurv(fromFloor, toFloor, subset) {
    const reachFrom = subset.filter((r) => r.floorsReached >= fromFloor);
    const reachTo = subset.filter((r) => r.floorsReached >= toFloor);
    return {
      from: reachFrom.length, to: reachTo.length,
      rate: reachFrom.length ? +(reachTo.length / reachFrom.length).toFixed(3) : null,
    };
  }
  const conditionalSurvival = {
    overall: {
      'F6->F10': condSurv(6, 10, runs), 'F10+->F15+': condSurv(10, 15, runs),
      'F15+->F20+': condSurv(15, 20, runs), 'F20+->F25': condSurv(20, 25, runs),
      'F10+->F25': condSurv(10, 25, runs),
    },
    byDiff: {},
  };
  for (const diff of DIFFS) {
    const sub = runs.filter((r) => r.difficulty === diff);
    conditionalSurvival.byDiff[diff] = {
      'F6->F10': condSurv(6, 10, sub), 'F10+->F15+': condSurv(10, 15, sub),
      'F15+->F20+': condSurv(15, 20, sub), 'F20+->F25': condSurv(20, 25, sub),
      'F10+->F25': condSurv(10, 25, sub),
    };
  }
  // Death causes by floor band + economy at death.
  const deathBands = [[1, 5], [6, 9], [10, 10], [11, 14], [15, 15], [16, 19], [20, 20], [21, 24], [25, 25]];
  const deathByBand = {};
  for (const [lo, hi] of deathBands) {
    const sub = dead.filter((d) => d.floorsReached >= lo && d.floorsReached <= hi);
    const causes = {};
    for (const d of sub) causes[d.deathCause] = (causes[d.deathCause] || 0) + 1;
    const endSnaps = sub.map((d) => (d.events.find((e) => e.kind === 'run_end') || {}).snap).filter(Boolean);
    deathByBand[lo + '-' + hi] = {
      deaths: sub.length, causes,
      meanPotionsLeft: meanOf(endSnaps, (e) => e.potions),
      meanGoldLeft: meanOf(endSnaps, (e) => e.gold),
      meanRelics: meanOf(endSnaps, (e) => e.relicCount),
      meanHpFracAtEntry: null, // filled below from floor-entry snapshots
      meanTurns: meanOf(sub, (r) => r.turns), meanKills: meanOf(sub, (r) => r.kills),
      meanDamageTaken: meanOf(sub, (r) => r.damageTaken),
      meanPotionsUsed: meanOf(sub, (r) => r.potionsUsed),
      meanOverheal: meanOf(sub, (r) => r.overheal),
      meanRetiredBonusAtk: meanOf(endSnaps, (e) => (e.retiredPower || {}).bonusAtk || 0),
      meanRetiredBonusMaxHp: meanOf(endSnaps, (e) => (e.retiredPower || {}).bonusMaxHp || 0),
    };
  }
  // Boss floors: entry HP, exit HP on kills, turns, deaths.
  const bossFloors = {};
  for (const bf of [5, 10, 15, 20, 25]) {
    const entries = runs.map((r) => (r.floorSummaries.find((s) => s.floor === bf) || {}).entry).filter(Boolean);
    const exits = [];
    for (const r of runs) for (const e of r.events) if (e.kind === 'boss_exit' && e.floor === bf) exits.push(e);
    const deathsHere = dead.filter((d) => d.floorsReached === bf).length;
    bossFloors[bf] = {
      reached: entries.length, slain: exits.length,
      meanHpAtEntry: meanOf(entries, (e) => e.hp), meanMaxhpAtEntry: meanOf(entries, (e) => e.maxhp),
      meanBossHp: meanOf(entries, (e) => (e.boss || {}).hp), meanBossAtk: meanOf(entries, (e) => (e.boss || {}).atk),
      meanHpAtExit: meanOf(exits, (e) => e.hpAtExit),
      meanTurnsOnBossFloor: meanOf(exits, (e) => e.turnsOnBossFloor),
      meanDamageTakenOnBossFloor: meanOf(exits, (e) => e.damageTakenOnBossFloor),
      deathsOnFloor: deathsHere,
    };
  }
  // Relic accounting.
  let grants = 0, retirements = 0, merchantGrants = 0;
  const grantsByFloor = {};
  for (const r of runs) {
    for (const e of r.events) {
      if (e.kind !== 'relic') continue;
      grants++;
      if (e.source === 'merchant') merchantGrants++;
      if (e.removed) retirements++;
      grantsByFloor[e.floor] = (grantsByFloor[e.floor] || 0) + 1;
    }
  }
  // Merchant economy + missed opportunities.
  let opens = 0, buys = 0, goldSpentMerchant = 0;
  const buysBySlot = { 0: 0, 1: 0, 2: 0 };
  const missed = { potionCap: 0, weaponNoUpgrade: 0, relicCap: 0, goldShort: 0, other: 0, total: 0 };
  for (const r of runs) {
    for (let i = 0; i < r.events.length; i++) {
      const e = r.events[i];
      if (e.kind === 'merchant_open') {
        opens++;
        const closeEv = r.events.slice(i + 1).find((x) => x.kind === 'merchant_close' && x.floor === e.floor);
        const close = closeEv || e; // fall back to open state if never closed
        for (const entry of (close.stock || [])) {
          if (entry.sold) continue;
          missed.total++;
          if (entry.type === 'potion') {
            if (close.potions >= 3) missed.potionCap++;
            else if (close.gold < entry.price) missed.goldShort++;
            else missed.other++;
          } else if (entry.type === 'weapon') {
            if (entry.atk !== undefined && entry.atk !== null && close.weaponAtk !== null && entry.atk <= close.weaponAtk) missed.weaponNoUpgrade++;
            else if (close.gold < entry.price) missed.goldShort++;
            else missed.other++;
          } else if (entry.type === 'relic') {
            if (close.relics >= 8) missed.relicCap++;
            else if (close.gold < entry.price + 30) missed.goldShort++;
            else missed.other++;
          } else missed.other++;
        }
      }
      if (e.kind === 'merchant_buy') { buys++; buysBySlot[e.slot] = (buysBySlot[e.slot] || 0) + 1; goldSpentMerchant += (e.entry ? e.entry.price : 0); }
    }
  }
  const byDiff = {};
  for (const diff of DIFFS) {
    const sub = runs.filter((r) => r.difficulty === diff);
    const dw = sub.filter((r) => r.outcome === 'won').length;
    const dd = sub.filter((r) => r.outcome === 'dead');
    byDiff[diff] = {
      runs: sub.length, wins: dw, deaths: dd.length, stalled: sub.filter((r) => r.outcome === 'stalled').length,
      allAttemptWinRate: +(dw / sub.length).toFixed(4),
      completedRunWinRate: (dw + dd.length) ? +(dw / (dw + dd.length)).toFixed(4) : null,
      meanFloors: +(sub.reduce((a, r) => a + r.floorsReached, 0) / sub.length).toFixed(2),
      meanKills: +(sub.reduce((a, r) => a + r.kills, 0) / sub.length).toFixed(1),
      meanTurns: +(sub.reduce((a, r) => a + r.turns, 0) / sub.length).toFixed(1),
      meanDamageTaken: +(sub.reduce((a, r) => a + r.damageTaken, 0) / sub.length).toFixed(1),
      meanPotionsUsed: +(sub.reduce((a, r) => a + r.potionsUsed, 0) / sub.length).toFixed(2),
      meanMerchantBuys: +(sub.reduce((a, r) => a + r.merchantBuys, 0) / sub.length).toFixed(2),
      meanGoldSpent: +(sub.reduce((a, r) => a + r.goldSpent, 0) / sub.length).toFixed(1),
      meanRelicsFinal: +(sub.reduce((a, r) => a + r.relicsFinal, 0) / sub.length).toFixed(2),
      meanRetiredFinal: +(sub.reduce((a, r) => a + r.retiredFinal.length, 0) / sub.length).toFixed(2),
    };
  }
  const byClass = {};
  for (const cls of CLASSES) {
    const sub = runs.filter((r) => r.class === cls);
    byClass[cls] = {
      runs: sub.length, wins: sub.filter((r) => r.outcome === 'won').length,
      deaths: sub.filter((r) => r.outcome === 'dead').length,
      stalled: sub.filter((r) => r.outcome === 'stalled').length,
      meanFloors: +(sub.reduce((a, r) => a + r.floorsReached, 0) / sub.length).toFixed(2),
      meanKills: +(sub.reduce((a, r) => a + r.kills, 0) / sub.length).toFixed(1),
    };
  }
  const deathFloorDist = {};
  for (const d of dead) deathFloorDist[d.floorsReached] = (deathFloorDist[d.floorsReached] || 0) + 1;
  const causeDist = {};
  for (const d of dead) causeDist[d.deathCause] = (causeDist[d.deathCause] || 0) + 1;
  return {
    runs: runs.length, wins: wins.length, deaths: dead.length, stalled: stalled.length,
    allAttemptWinRate: +(wins.length / runs.length).toFixed(4),
    completedRunWinRate: (wins.length + dead.length) ? +(wins.length / (wins.length + dead.length)).toFixed(4) : null,
    stalledProgressing: stalled.filter((r) => r.stalledStates.length === 0).length,
    stalledLooping: stalled.filter((r) => r.stalledStates.length > 0).length,
    meanFloors: +meanOf(runs, (r) => r.floorsReached).toFixed(2),
    meanTurns: +meanOf(runs, (r) => r.turns).toFixed(1),
    deathFloorDist, causeDist,
    byDiff, byClass, perFloor, byDiffFloor, byClassBand,
    conditionalSurvival, deathByBand, bossFloors,
    relics: { grants, grantsPerRun: +(grants / runs.length).toFixed(2), retirements,
      retirementsPerRun: +(retirements / runs.length).toFixed(2), merchantGrants, grantsByFloor },
    merchant: { opens, buys, buysBySlot, goldSpentMerchant, missed },
  };
}

// ---- main ----
const t0 = Date.now();
const results = [];
let exceptions = 0, invalidRuns = 0;
for (const cls of CLASSES) for (const diff of DIFFS) for (const seed of SEEDS) {
  try {
    const rec = runAttempt(cls, diff, seed);
    if (rec.invalidTransitions.length) invalidRuns++;
    results.push(rec);
    if ((results.length % 36) === 0) console.log('  ... ' + results.length + ' runs, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's elapsed');
  } catch (e) {
    exceptions++; invalidRuns++;
    console.log('EXCEPTION ' + cls + '/' + diff + '/seed' + seed + ': ' + (e && e.message ? e.message : e));
    results.push({ seed, difficulty: diff, class: cls, policy: 'v1.2', botVersion: bot.BOT_VERSION_V12, gameCommit: GAME_COMMIT, model: MODEL, outcome: 'ERROR', outcomeDetail: 'exception', floorsReached: 0, floorAtEnd: 0, turns: 0, deathCause: null, invalidTransitions: [{ detail: 'exception: ' + String(e && e.message ? e.message : e) }], stalledStates: [], floorSummaries: [], events: [] });
  }
}
const wall = ((Date.now() - t0) / 1000).toFixed(1);
const summary = summarize(results);
summary.mode = 'telemetry';
summary.model = MODEL;
summary.overlay = OVERLAY_LABEL;
summary.seeds = SEED_SPEC;
summary.runs = results.length;
summary.wallSec = +wall;
summary.exceptions = exceptions;
summary.invalidRuns = invalidRuns;
summary.botVersion = bot.BOT_VERSION_V12;
summary.gameCommit = GAME_COMMIT;
summary.gameCommitSource = GAME_COMMIT_SOURCE;
summary.gameRoot = GAME_ROOT;
summary.capKind = 'adaptive-bounded';
summary.baseCap = BASE_CAP;
summary.hardCeiling = HARD_CEILING;
summary.noProgressCutTurns = NO_PROGRESS_CUT;
summary.stallWindow = STALL_WINDOW;
summary.iterCap = ITER_CAP;
const bandCheck = measure.checkBands(results);
for (const line of measure.formatBandLines(bandCheck)) console.log(line);
summary.bandVerdict = { pass: bandCheck.pass, failures: bandCheck.failures };

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const rec of results) {
  const fn = 'mc9-telemetry-' + MODEL + '-' + rec.class + '-' + rec.difficulty + '-s' + rec.seed + '.json';
  fs.writeFileSync(path.join(OUT_DIR, fn), JSON.stringify(rec, null, 1));
}
const summaryFn = 'mc9-telemetry-' + MODEL + '-summary-seeds' + sLo + '-' + sHi + '.json';
fs.writeFileSync(path.join(OUT_DIR, summaryFn), JSON.stringify({ driver: 'mc9-power-telemetry.cjs', summary }, null, 1));
// Stage A model table (same game tables for both models; provenance stamped).
const table = modelTable();
table.gameCommit = GAME_COMMIT;
table.gameCommitSource = GAME_COMMIT_SOURCE;
table.model = MODEL;
fs.writeFileSync(path.join(OUT_DIR, 'mc9-telemetry-model-table.json'), JSON.stringify(table, null, 1));
console.log(JSON.stringify({ model: MODEL, runs: results.length, wins: summary.wins, deaths: summary.deaths, stalled: summary.stalled, wallSec: +wall, exceptions, invalidRuns }, null, 1));
console.log('wrote ' + results.length + ' per-run JSONs + ' + summaryFn + ' + mc9-telemetry-model-table.json -> ' + OUT_DIR);

if (SELFTEST) {
  const fails = [];
  function check(name, ok, detail) {
    console.log((ok ? 'SELFTEST-PASS | ' : 'SELFTEST-FAIL | ') + name + (detail ? ' | ' + detail : ''));
    if (!ok) fails.push(name);
  }
  const totalRelicEvents = results.reduce((a, r) => a + r.events.filter((e) => e.kind === 'relic').length, 0);
  const totalFloorEntries = results.reduce((a, r) => a + r.events.filter((e) => e.kind === 'floor_entry' || e.kind === 'boss_entry').length, 0);
  const totalMerchantOpens = results.reduce((a, r) => a + r.events.filter((e) => e.kind === 'merchant_open').length, 0);
  const totalRetirements = results.reduce((a, r) => a + r.events.filter((e) => e.kind === 'relic' && e.removed).length, 0);
  check('all 12 runs executed, 0 exceptions', results.length === 12 && exceptions === 0, results.length + ' runs, ' + exceptions + ' exceptions');
  check('applyRelic wrapper intercepted grants', totalRelicEvents > 0, totalRelicEvents + ' relic events');
  check('floor/boss entry events recorded for every floor reached', totalFloorEntries === results.reduce((a, r) => a + r.floorsReached, 0), totalFloorEntries + ' entries vs ' + results.reduce((a, r) => a + r.floorsReached, 0) + ' floors reached');
  check('merchant stock captured at least once', totalMerchantOpens > 0, totalMerchantOpens + ' opens');
  check('retirements recorded (cap binds in 12 runs)', totalRetirements > 0, totalRetirements + ' retirements');
  // expDmg formula check on a live snapshot.
  const snap = results[0] && results[0].floorSummaries[0] && results[0].floorSummaries[0].entry;
  check('expDmgPerAction == (atk+1)*(1+crit)', !!snap && Math.abs(snap.expDmgPerAction - ((snap.atk + 1) * (1 + snap.crit))) < 0.011, snap ? ('atk ' + snap.atk + ' crit ' + snap.crit + ' expDmg ' + snap.expDmgPerAction) : 'no snapshot');
  // Retired-power accounting reconciles: sum of retired table deltas in
  // events == retiredPowerFinal on each run.
  let reconOk = true, reconDetail = '';
  for (const r of results) {
    const acc = { bonusAtk: 0, bonusMaxHp: 0 };
    for (const e of r.events) {
      if (e.kind === 'relic' && e.removed && e.retiredTableDelta) {
        acc.bonusAtk += e.retiredTableDelta.bonusAtk || 0;
        acc.bonusMaxHp += e.retiredTableDelta.bonusMaxHp || 0;
      }
    }
    if (Math.abs(acc.bonusAtk - (r.retiredPowerFinal.bonusAtk || 0)) > 0.001 ||
        Math.abs(acc.bonusMaxHp - (r.retiredPowerFinal.bonusMaxHp || 0)) > 0.001) {
      reconOk = false; reconDetail = r.class + '/' + r.difficulty + '/s' + r.seed + ' acc=' + JSON.stringify(acc) + ' final=' + JSON.stringify(r.retiredPowerFinal);
      break;
    }
  }
  check('retired-power accounting reconciles (events vs final)', reconOk, reconDetail);
  // No invalid transitions in the self-test runs.
  check('0 invalid transitions', invalidRuns === 0, invalidRuns + ' invalid');
  if (fails.length) { console.log('SELFTEST FAILURES: ' + fails.join('; ')); process.exit(1); }
  console.log('SELFTEST ALL PASS');
  process.exit(0);
}
process.exit(exceptions || invalidRuns ? 1 : 0);

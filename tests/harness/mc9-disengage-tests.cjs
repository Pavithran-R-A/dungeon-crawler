'use strict';
// THE MOSSY CRYPT — regression tests for the W-DISENGAGE bot policy
// (MC9_DISENGAGE_EVIDENCE.md §2): disengage while holding healing.
//
// The policy lives in stepSkilledV12 ONLY (stepSkilledV11 is FROZEN).
// These are unit-level decision tests: a synthetic game object G with
// a recording dispatchAction, one stepSkilledV12 call per case, and an
// assertion on the single dispatched action. No VM, no game code, no
// RNG — every case is deterministic.
//
// Cases:
//   D1  doomed (burst >= hp + heal) with a free tile -> retreat step
//   D2  lost (3+ adjacent, hpFrac <= 0.35, burst >= hp) -> retreat step
//   D3  doomed and cornered (no free tile) -> smoke
//   D4  doomed with the retreat budget spent -> smoke (not a 7th step)
//   D5  burst >= hp, not lost, potions held -> drink early (hpFrac > 0.3)
//   D6  burst >= hp just above the old 30% drink line -> drink early
//   D7  burst >= hp, not lost, 0 potions, bandage held -> bandage early
//   D8  burst < hp, multi-adjacent -> attack (no disengage; old behaviour)
//   D9  single adjacent, lethal burst, low HP -> old drink rule (unchanged)
//   D10 low HP, 0 potions, non-lethal burst, smoke held -> old smoke rule
//   D11 burst estimate counts alerted adjacent atk only (unalerted /
//       distance-2 enemies excluded)
//   D12 potionBonus counts in the doomed check (heal 26 saves the phase)
//   D13 retreat budget resets when contact breaks / hero heals above
//       the retreat line / floor changes
//   D14 V11 FROZEN: the doomed state attacks under V11 (no retreat,
//       no smoke with potions in hand)
//   D15 telegraph dodge still fires first (precedence preserved)
//
// Usage: node tests/harness/mc9-disengage-tests.cjs
// Exits 0 only when every check passes.

const bot = require('./skilled-bot.cjs');

const failures = [];
const passes = [];
function check(name, ok, extra) {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}

// --- Synthetic game object -------------------------------------------
// Hero at (5,5) on open floor. Enemies are placed by relative offsets.
// dispatchAction only records; it never simulates (one bot step = one
// recorded action, which is exactly what each case asserts).
function makeG(o) {
  o = o || {};
  const actions = [];
  const enemies = (o.enemies || []).map((e, i) => ({
    x: 5 + (e.dx || 0), y: 5 + (e.dy || 0),
    atk: e.atk === undefined ? 5 : e.atk,
    hp: e.hp === undefined ? 10 : e.hp,
    alerted: e.alerted === undefined ? true : e.alerted,
    boss: !!e.boss, elite: !!e.elite,
    telegraph: !!e.telegraph,
    specialRange: e.specialRange === undefined ? 1 : e.specialRange,
    type: e.type || 'skeleton', name: e.name || ('foe' + i),
  }));
  const G = {
    player: {
      x: 5, y: 5,
      hp: o.hp === undefined ? 40 : o.hp,
      maxhp: o.maxhp === undefined ? 60 : o.maxhp,
      potions: o.potions === undefined ? 2 : o.potions,
      potionBonus: o.potionBonus || 0,
      consumables: {
        bomb: o.bomb || 0,
        bandage: o.bandage || 0,
        smoke: o.smoke || 0,
      },
      relics: [], weaponIdx: 0, classId: 'knight',
      pendingRelicOffer: null,
    },
    enemies,
    merchant: null,
    stairs: null,
    floorNum: o.floorNum || 12,
    gold: 0,
    kills: 0,
    runStats: {},
    messages: [],
    WEAPONS: [{ name: 'Rusty Sword', atk: 4, special: null }],
    classAttackRange: function () { return 1; },
    isFloor: function (x, y) {
      if (o.walls) {
        for (let i = 0; i < o.walls.length; i++) {
          if (o.walls[i][0] === x && o.walls[i][1] === y) return false;
        }
      }
      return x >= 0 && x <= 10 && y >= 0 && y <= 10;
    },
    dist: function (x1, y1, x2, y2) { return Math.abs(x1 - x2) + Math.abs(y1 - y2); },
    dispatchAction: function (action, args) { actions.push({ action, args: args || null }); },
    _actions: actions,
  };
  return G;
}
function step(G, ctx) {
  ctx = ctx || { tradedFloor: 0 };
  G._actions.length = 0;
  bot.stepSkilledV12(G, ctx);
  return { actions: G._actions.slice(), ctx };
}
function firstAction(r) { return r.actions.length ? r.actions[0] : null; }

// D1 — doomed with a free tile: burst 45 >= hp 20 + heal 16 -> retreat.
(function () {
  const G = makeG({ hp: 20, potions: 2, enemies: [
    { dx: 1, atk: 15 }, { dx: -1, atk: 15 }, { dy: 1, atk: 15 },
  ] });
  const r = step(G, { tradedFloor: 0, retreats: 0 });
  const a = firstAction(r);
  check('D1 doomed retreats to the only free tile', !!a && a.action === 'move'
    && a.args && a.args.dx === 0 && a.args.dy === -1,
    a ? a.action + ' ' + JSON.stringify(a.args) : 'no action');
  check('D1 retreat budget increments', r.ctx.retreats === 1, 'retreats=' + r.ctx.retreats);
})();

// D2 — lost, not doomed: 3 adjacent, hpFrac 0.30, burst 24 >= hp 18,
// hp+heal 34 > burst -> retreat (drinking would survive one phase only).
(function () {
  const G = makeG({ hp: 18, potions: 3, enemies: [
    { dx: 1, atk: 8 }, { dx: -1, atk: 8 }, { dy: 1, atk: 8 },
  ] });
  const r = step(G, { tradedFloor: 0, retreats: 0 });
  const a = firstAction(r);
  check('D2 lost (3-adj low-HP lethal) retreats', !!a && a.action === 'move'
    && a.args && a.args.dx === 0 && a.args.dy === -1,
    a ? a.action + ' ' + JSON.stringify(a.args) : 'no action');
})();

// D3 — doomed and cornered: all four neighbours occupied -> smoke.
(function () {
  const G = makeG({ hp: 20, potions: 2, smoke: 1, enemies: [
    { dx: 1, atk: 12 }, { dx: -1, atk: 12 }, { dy: 1, atk: 12 }, { dy: -1, atk: 12 },
  ] });
  const r = step(G, { tradedFloor: 0, retreats: 0 });
  const a = firstAction(r);
  check('D3 doomed cornered smokes (potions in hand)', !!a && a.action === 'smoke',
    a ? a.action : 'no action');
})();

// D4 — doomed with the retreat budget spent -> smoke, never a 7th step.
(function () {
  const G = makeG({ hp: 20, potions: 2, smoke: 1, enemies: [
    { dx: 1, atk: 15 }, { dx: -1, atk: 15 }, { dy: 1, atk: 15 },
  ] });
  const r = step(G, { tradedFloor: 0, retreats: 6 });
  const a = firstAction(r);
  check('D4 budget spent smokes instead of retreating', !!a && a.action === 'smoke',
    a ? a.action : 'no action');
  check('D4 retreat budget stays at cap', r.ctx.retreats === 6, 'retreats=' + r.ctx.retreats);
})();

// D5 — burst >= hp, not lost, potions held, hpFrac 0.58 -> drink early.
(function () {
  const G = makeG({ hp: 35, potions: 2, enemies: [
    { dx: 1, atk: 20 }, { dx: -1, atk: 20 },
  ] });
  const r = step(G, { tradedFloor: 0 });
  const a = firstAction(r);
  check('D5 lethal burst above the 30% line drinks early', !!a && a.action === 'drink',
    a ? a.action : 'no action');
})();

// D6 — burst >= hp just above the old drink line (hpFrac 0.33) -> drink.
(function () {
  const G = makeG({ hp: 20, potions: 1, enemies: [
    { dx: 1, atk: 11 }, { dx: -1, atk: 11 },
  ] });
  const r = step(G, { tradedFloor: 0 });
  const a = firstAction(r);
  check('D6 hpFrac 0.33 with lethal burst drinks (old rule would not)',
    !!a && a.action === 'drink', a ? a.action : 'no action');
})();

// D7 — burst >= hp, not lost, 0 potions, bandage held -> bandage early.
(function () {
  const G = makeG({ hp: 35, potions: 0, bandage: 2, enemies: [
    { dx: 1, atk: 20 }, { dx: -1, atk: 20 },
  ] });
  const r = step(G, { tradedFloor: 0 });
  const a = firstAction(r);
  check('D7 lethal burst with no potions bandages early', !!a && a.action === 'bandage',
    a ? a.action : 'no action');
})();

// D8 — burst < hp, multi-adjacent -> attack lowest-HP adjacent (unchanged).
(function () {
  const G = makeG({ hp: 40, potions: 2, enemies: [
    { dx: 1, atk: 5, hp: 6 }, { dx: -1, atk: 5, hp: 3 },
  ] });
  const r = step(G, { tradedFloor: 0 });
  const a = firstAction(r);
  check('D8 non-lethal burst attacks lowest-HP adjacent', !!a && a.action === 'move'
    && a.args && a.args.dx === -1 && a.args.dy === 0,
    a ? a.action + ' ' + JSON.stringify(a.args) : 'no action');
})();

// D9 — single adjacent, lethal burst, low HP -> old drink rule (unchanged).
(function () {
  const G = makeG({ hp: 15, potions: 2, enemies: [{ dx: 1, atk: 30 }] });
  const r = step(G, { tradedFloor: 0 });
  const a = firstAction(r);
  check('D9 single adjacent still drinks via the old rule', !!a && a.action === 'drink',
    a ? a.action : 'no action');
})();

// D10 — low HP, 0 potions, non-lethal burst, smoke held -> old smoke rule.
(function () {
  const G = makeG({ hp: 15, potions: 0, bandage: 0, smoke: 1, enemies: [
    { dx: 1, atk: 5 }, { dx: -1, atk: 5 },
  ] });
  const r = step(G, { tradedFloor: 0 });
  const a = firstAction(r);
  check('D10 non-lethal low-HP smoke fallback preserved', !!a && a.action === 'smoke',
    a ? a.action : 'no action');
})();

// D11 — burst estimate: only alerted adjacent atk counts.
(function () {
  const G = makeG({ hp: 50, enemies: [
    { dx: 1, atk: 10 }, // alerted adjacent: counts
    { dx: -1, atk: 7, alerted: false }, // adjacent but unalerted: excluded
    { dx: 2, atk: 99 }, // distance 2: excluded
    { dy: 1, atk: 4 }, // alerted adjacent: counts
  ] });
  const ab = bot.alertedAdjacentBurst(G);
  check('D11 burst counts alerted adjacent only', ab.count === 2 && ab.burst === 14,
    'count=' + ab.count + ' burst=' + ab.burst);
})();

// D12 — potionBonus counts: heal 26, burst 44 < hp 20 + 26 -> drink, not retreat.
(function () {
  const G = makeG({ hp: 20, potions: 2, potionBonus: 10, enemies: [
    { dx: 1, atk: 22 }, { dx: -1, atk: 22 },
  ] });
  const r = step(G, { tradedFloor: 0 });
  const a = firstAction(r);
  check('D12 potionBonus in the doomed check drinks instead of retreating',
    !!a && a.action === 'drink', a ? a.action : 'no action');
})();

// D13 — retreat budget resets: no adjacent enemies, or healed above 0.35.
(function () {
  const G = makeG({ hp: 40, potions: 2, enemies: [] });
  const ctx = { tradedFloor: 0, retreats: 3, lastFloor: 12 };
  bot.stepSkilledV12(G, ctx);
  check('D13 budget resets when contact breaks', ctx.retreats === 0, 'retreats=' + ctx.retreats);
  const G2 = makeG({ hp: 40, potions: 2, enemies: [{ dx: 1, atk: 5 }] });
  const ctx2 = { tradedFloor: 0, retreats: 4, lastFloor: 12 };
  bot.stepSkilledV12(G2, ctx2);
  check('D13 budget resets when healed above the retreat line', ctx2.retreats === 0,
    'retreats=' + ctx2.retreats);
})();

// D14 — V11 FROZEN: the D1 doomed state attacks under V11.
(function () {
  const G = makeG({ hp: 20, potions: 2, enemies: [
    { dx: 1, atk: 15, hp: 9 }, { dx: -1, atk: 15, hp: 4 }, { dy: 1, atk: 15, hp: 7 },
  ] });
  const ctx = { tradedFloor: 0, retreats: 0 };
  G._actions.length = 0;
  bot.stepSkilledV11(G, ctx);
  const a = G._actions[0];
  check('D14 V11 frozen: doomed state attacks, does not disengage',
    !!a && a.action === 'move' && a.args && a.args.dx === -1 && a.args.dy === 0,
    a ? a.action + ' ' + JSON.stringify(a.args) : 'no action');
  check('D14 V11 version string unchanged', bot.BOT_VERSION === 'MC9-1.1',
    bot.BOT_VERSION);
})();

// D15 — telegraph dodge still fires first.
(function () {
  const G = makeG({ hp: 55, potions: 2, enemies: [
    { dx: 1, atk: 5, boss: true, telegraph: true, specialRange: 3, hp: 40 },
  ] });
  const r = step(G, { tradedFloor: 0 });
  const a = firstAction(r);
  check('D15 telegraphing boss dodged before any disengage rule',
    !!a && a.action === 'move', a ? a.action : 'no action');
})();

// Version pins.
check('V12 version string unchanged', bot.BOT_VERSION_V12 === 'MC9-1.2', bot.BOT_VERSION_V12);
check('RETREAT_MAX unchanged', bot.RETREAT_MAX === 6, 'RETREAT_MAX=' + bot.RETREAT_MAX);

console.log('---');
console.log('mc9-disengage-tests: ' + passes.length + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) { console.log('FAILURES: ' + failures.join('; ')); process.exit(1); }
process.exit(0);

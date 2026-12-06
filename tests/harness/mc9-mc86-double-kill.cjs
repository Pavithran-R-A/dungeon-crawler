'use strict';
// THE MOSSY CRYPT — MC-086: duplicate kill resolution in nested
// pierce/explosion scenarios.
//
// resolveKill() is the ONE authoritative death-resolution pipeline
// (MC-069), but it was not idempotent: it paid the full kill sequence
// (splice + kills++ + gold + potion roll + Acolyte heal + elite/boss
// stats + achievements) for ANY enemy object passed to it, even one
// already resolved and spliced out of `enemies` by an earlier nested
// resolution. The concrete case: a pierce kill detonates a Volatile
// Wisp adjacent to the original target; the blast kills the original
// target (resolveKill #1, inside onEnemyDeath); playerAttack then
// reaches its own `e.hp <= 0` check and calls resolveKill(e) AGAIN
// (resolveKill #2) — one death, two kills, double gold, a second
// potion roll, a second Acolyte heal, a second elite/boss stat.
// The same double-resolution happens when the direct hit already
// killed the target and the pierce blast re-kills the corpse.
//
// The fix (combat.js resolveKill): exactly-once enforcement at the
// top of the pipeline — an enemy no longer in the live `enemies`
// array has already been resolved (or was never live), so the call
// returns {ended:false, bossKilled:false, duplicate:true} and pays
// nothing. Every live kill path passes array members, so no
// legitimate resolution is affected.
//
// This harness reproduces the defect on the base code (variant A/B
// fail there: kills 3 for 2 enemies, double gold) and passes on the
// fixed code. Boot pattern follows
// tests/harness/mc9-addendum-combat-pipeline.cjs.
//
// Usage: node tests/harness/mc9-mc86-double-kill.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript } = require('./load-game.cjs');
const ROOT = path.join(__dirname, '..', '..');

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}

// ---------- stub DOM (mc9-addendum-combat-pipeline.cjs shape) ----------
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

function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], value: '',
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {}, _attrs: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
      toggle: (c, f) => { if (f === undefined) { if (el._cls.has(c)) el._cls.delete(c); else el._cls.add(c); } else if (f) el._cls.add(c); else el._cls.delete(c); },
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getAttribute: (a) => el._attrs[a],
    setAttribute: (a, v) => { el._attrs[a] = String(v); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
    querySelector: () => null,
    querySelectorAll: () => [],
    focus: () => {},
    click: () => { (el._handlers.click || []).forEach((fn) => fn()); },
  };
  return el;
}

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
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn', 'attackModeBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id, {}); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, {}),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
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
  vm.runInContext(gameScript(), sandbox, { filename: 'mc9-mc86-game' });
  sandbox.__elements = elements;
  return sandbox;
}

// Flat all-floor board: deterministic placement tests.
function flatFloor(G, seed) {
  G.startGame();
  if (seed !== undefined) G.RNG.setSeed(seed);
  G.grid = [];
  for (let y = 0; y < G.ROWS; y++) G.grid.push(new Array(G.COLS).fill(G.TILE_FLOOR));
  G.enemies = [];
  G.items = [];
  G.floats = [];
  G.traps = [];
  G.merchant = null;
  G.stairs = { x: G.COLS - 2, y: G.ROWS - 2 };
  G.player.x = 13; G.player.y = 8;
  G.gameState = 'playing';
  G.floorNum = 1;
}

// Run fn with RNG.next stubbed to a constant; restore afterwards.
// With next() === 0 every rnd(a,b) returns a and no crit can roll,
// so damage and loot are fully deterministic.
function withRng(G, value, fn) {
  const orig = G.RNG.next;
  G.RNG.next = function () { return value; };
  try { return fn(); } finally { G.RNG.next = orig; }
}

// Pierce setup: Ember Axe (idx 9, atk 14, pierce) vs a skeleton
// target at (14,8) with a wisp at (15,8) adjacent to the target.
// The hero stands at (13,8): two tiles from the wisp, so the blast
// never hits the hero. Returns { target, wisp, dmg } where dmg is the
// deterministic direct-hit damage (RNG.next() === 0).
function setupPierceBlast(G, targetHp) {
  flatFloor(G, 51);
  G.player.weaponIdx = 9; // Ember Axe, pierce
  G.player.classId = 'knight';
  G.player.hp = G.player.maxhp;
  G.gold = 0;
  const dmg = withRng(G, 0, () => G.getPlayerAtk());
  const target = G.makeEnemy('skeleton', 14, 8);
  target.hp = targetHp(dmg); target.maxhp = Math.max(target.hp, target.maxhp);
  const wisp = G.makeEnemy('wisp', 15, 8);
  wisp.hp = 1; wisp.maxhp = 1;
  G.enemies = [target, wisp];
  return { target, wisp, dmg };
}

// ================= Variant A: blast kills the original target =================
// Target survives the direct hit (hp = dmg + 3) and dies to the wisp
// blast's 3 damage. One death per enemy: exactly 2 kills, 2 loot
// rolls (2 gold each at RNG 0) = 4 gold.
{
  const G = boot();
  const s = setupPierceBlast(G, (dmg) => dmg + 3);
  const killsBefore = G.kills;
  const goldBefore = G.gold;
  withRng(G, 0, () => G.playerAttack(s.target));
  check('MC-086 A pierce-blast kill resolves the target exactly once (kills +2)',
    G.kills === killsBefore + 2, 'kills ' + killsBefore + ' -> ' + G.kills + ' (expected +2)');
  check('MC-086 A pierce-blast kill pays loot exactly once per enemy (gold +4)',
    G.gold === goldBefore + 4, 'gold ' + goldBefore + ' -> ' + G.gold + ' (expected +4)');
  check('MC-086 A no enemy remains after the nested kill',
    G.enemies.length === 0, 'enemies left: ' + G.enemies.length);
  check('MC-086 A run is still playing (no spurious descend/win)',
    G.gameState === 'playing' && G.floorNum === 1,
    'state=' + G.gameState + ' floor=' + G.floorNum);
}

// ================= Variant A-elite: elite stat paid once =================
{
  const G = boot();
  const s = setupPierceBlast(G, (dmg) => dmg + 3);
  G.makeElite(s.target);
  s.target.hp = s.dmg + 3; // makeElite may reset hp; restore the scenario
  const eliteBefore = (G.runStats && G.runStats.eliteKills) || 0;
  const killsBefore = G.kills;
  withRng(G, 0, () => G.playerAttack(s.target));
  check('MC-086 A-elite blast-killed elite counts once in eliteKills',
    ((G.runStats && G.runStats.eliteKills) || 0) === eliteBefore + 1,
    'eliteKills ' + eliteBefore + ' -> ' + ((G.runStats && G.runStats.eliteKills) || 0));
  check('MC-086 A-elite kills still +2 total',
    G.kills === killsBefore + 2, 'kills ' + killsBefore + ' -> ' + G.kills);
}

// ================= Variant A-acolyte: heal-on-kill paid once per kill =================
{
  const G = boot();
  const s = setupPierceBlast(G, (dmg) => dmg + 3);
  G.player.classId = 'acolyte';
  G.player.hp = G.player.maxhp - 10;
  const hpBefore = G.player.hp;
  withRng(G, 0, () => G.playerAttack(s.target));
  // Two kills -> +8 (4 per kill). The bug pays +12 (3 resolutions).
  check('MC-086 A-acolyte heal-on-kill is +4 per kill, not per resolution',
    G.player.hp === hpBefore + 8, 'hp ' + hpBefore + ' -> ' + G.player.hp + ' (expected +8)');
}

// ================= Variant B: direct hit kills, blast re-kills the corpse =================
// Target dies to the direct hit (hp = 1); the pierce blast then
// damages the corpse again (hp already <= 0) and must NOT resolve it
// a second time.
{
  const G = boot();
  const s = setupPierceBlast(G, () => 1);
  const killsBefore = G.kills;
  const goldBefore = G.gold;
  withRng(G, 0, () => G.playerAttack(s.target));
  check('MC-086 B direct-kill + blast re-kill resolves the target once (kills +2)',
    G.kills === killsBefore + 2, 'kills ' + killsBefore + ' -> ' + G.kills + ' (expected +2)');
  check('MC-086 B direct-kill + blast re-kill pays loot once per enemy (gold +4)',
    G.gold === goldBefore + 4, 'gold ' + goldBefore + ' -> ' + G.gold + ' (expected +4)');
}

// ================= Variant C: blast-killed boss descends exactly once =================
// The pierce blast kills the Bone King; onBossKilled must descend
// exactly one floor and the king must be counted once.
{
  const G = boot();
  flatFloor(G, 52);
  G.player.weaponIdx = 9; // Ember Axe, pierce
  G.player.classId = 'knight';
  G.player.hp = G.player.maxhp;
  G.gold = 0;
  G.floorNum = 5;
  const dmg = withRng(G, 0, () => G.getPlayerAtk());
  const king = G.makeEnemy('king', 14, 8);
  king.hp = dmg + 3; king.maxhp = Math.max(king.hp, king.maxhp);
  const wisp = G.makeEnemy('wisp', 15, 8);
  wisp.hp = 1; wisp.maxhp = 1;
  G.enemies = [king, wisp];
  const killsBefore = G.kills;
  const bossesBefore = (G.runStats && G.runStats.bossesSlain) || 0;
  withRng(G, 0, () => G.playerAttack(king));
  check('MC-086 C blast-killed boss counts once (kills +2)',
    G.kills === killsBefore + 2, 'kills ' + killsBefore + ' -> ' + G.kills + ' (expected +2)');
  check('MC-086 C blast-killed boss counts once in bossesSlain',
    ((G.runStats && G.runStats.bossesSlain) || 0) === bossesBefore + 1,
    'bossesSlain ' + bossesBefore + ' -> ' + ((G.runStats && G.runStats.bossesSlain) || 0));
  check('MC-086 C blast-killed boss descends exactly one floor (5 -> 6)',
    G.floorNum === 6, 'floor=' + G.floorNum);
}

// ================= Variant D: direct resolveKill on a resolved enemy is a no-op =================
{
  const G = boot();
  flatFloor(G, 53);
  G.player.weaponIdx = 0;
  G.player.classId = 'knight';
  G.gold = 0;
  const foe = G.makeEnemy('skeleton', 14, 8);
  foe.hp = 1; foe.maxhp = 1;
  G.enemies = [foe];
  const killsBefore = G.kills;
  const r1 = withRng(G, 0, () => G.resolveKill(foe, foe.x, foe.y, {}));
  check('MC-086 D first resolution pays (not a duplicate)',
    r1 && r1.duplicate !== true && G.kills === killsBefore + 1,
    'kills ' + killsBefore + ' -> ' + G.kills);
  const goldAfterFirst = G.gold;
  const r2 = withRng(G, 0, () => G.resolveKill(foe, foe.x, foe.y, {}));
  check('MC-086 D second resolution of the same enemy pays nothing',
    r2 && r2.duplicate === true && G.kills === killsBefore + 1 && G.gold === goldAfterFirst,
    'duplicate=' + (r2 && r2.duplicate) + ' kills=' + G.kills + ' gold=' + G.gold);
}

console.log('\n' + (failures.length
  ? 'MC-086 DOUBLE-KILL CHECKS FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : 'ALL MC-086 DOUBLE-KILL CHECKS PASS (' + passes.length + ' checks)'));
process.exit(failures.length ? 1 : 0);

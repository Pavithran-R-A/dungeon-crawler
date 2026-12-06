'use strict';
// THE MOSSY CRYPT — MC-091: boss differentiation behavior checks.
//
// Verifies each new per-boss behavior fires (combat.js enemyTurn,
// WS-3 boss branch) and that the counterplay invariants still hold:
// the telegraphed special still arms only with an escape, still
// strikes only inside range 1, and still fizzles when the hero
// steps out. Balance impact (slain rates) is measured separately
// by tests/harness/mc9-boss-balance.cjs against its committed
// baseline — this harness is the behavior contract, not the balance
// verdict.
//
//   Matriarch: advances 2 tiles/turn (relentless — charger pattern).
//   Spore Mother: 2 spore damage at distance exactly 2 (area denial;
//     range 3+ safe, adjacent damage unchanged).
//   Sovereign: GRAVE CALL raises 1 mite when the special arms.
//   Duchess: ebbs away to the farthest free adjacent tile after a hit.
//   Bone King: baseline — bites, never moves after a hit.
//
// Usage: node tests/harness/mc9-mc91-boss-behavior.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript } = require('./load-game.cjs');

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
  vm.runInContext(gameScript(), sandbox, { filename: 'mc9-mc91-game' });
  return sandbox;
}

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
  G.player.hp = G.player.maxhp;
  G.gameState = 'playing';
  G.floorNum = 1;
}

// Matriarch: two steps a turn when closing in (d=5 -> d=3).
{
  const G = boot();
  flatFloor(G, 61);
  const boss = G.makeBoss(15, 18, 8);
  G.enemies = [boss];
  G.turnCount = 1; // not a cycle turn (cycle 4)
  const d0 = G.dist(boss.x, boss.y, G.player.x, G.player.y);
  G.enemyTurn();
  const d1 = G.dist(boss.x, boss.y, G.player.x, G.player.y);
  check('MC-091 Matriarch advances 2 tiles when closing in',
    d0 === 5 && d1 === 3, 'dist ' + d0 + ' -> ' + d1 + ' (expected 5 -> 3)');
  check('MC-091 Matriarch does not attack while closing in',
    G.player.hp === G.player.maxhp, 'hero hp=' + G.player.hp);
}

// Spore Mother: 2 spore damage at d=2, none at d=3.
{
  const G = boot();
  flatFloor(G, 62);
  const boss = G.makeBoss(20, 15, 8);
  G.enemies = [boss];
  G.turnCount = 1; // not a cycle turn (cycle 6)
  const hp0 = G.player.hp;
  G.enemyTurn();
  check('MC-091 Spore Mother aura deals exactly 2 at distance 2',
    G.player.hp === hp0 - 2, 'hp ' + hp0 + ' -> ' + G.player.hp + ' (expected -2)');
  check('MC-091 Spore Mother still closes in after the aura',
    G.dist(boss.x, boss.y, G.player.x, G.player.y) === 1,
    'dist=' + G.dist(boss.x, boss.y, G.player.x, G.player.y));
}
{
  const G = boot();
  flatFloor(G, 63);
  const boss = G.makeBoss(20, 16, 8);
  G.enemies = [boss];
  G.turnCount = 1;
  const hp0 = G.player.hp;
  G.enemyTurn();
  check('MC-091 Spore Mother aura does NOT fire at distance 3',
    G.player.hp === hp0, 'hp ' + hp0 + ' -> ' + G.player.hp);
}

// Sovereign: GRAVE CALL raises 1 mite when the special arms.
{
  const G = boot();
  flatFloor(G, 64);
  const boss = G.makeBoss(25, 14, 8);
  G.enemies = [boss];
  G.turnCount = 5; // cycle turn (cycle 5), hero adjacent
  G.enemyTurn();
  check('MC-091 Sovereign telegraph still arms on a cycle turn',
    boss.telegraph === true, 'telegraph=' + boss.telegraph);
  check('MC-091 Sovereign GRAVE CALL raises exactly 1 mite',
    G.enemies.length === 2 && G.enemies.some((e) => e.type === 'mite'),
    'enemies=' + G.enemies.length + ' types=' + G.enemies.map((e) => e.type).join(','));
  check('MC-091 Sovereign mite spawns adjacent to the boss, never on the hero',
    G.enemies.some((e) => e.type === 'mite' && G.dist(e.x, e.y, boss.x, boss.y) === 1
      && !(e.x === G.player.x && e.y === G.player.y)),
    'mite at ' + JSON.stringify(G.enemies.filter((e) => e.type === 'mite').map((e) => [e.x, e.y])));
  check('MC-091 Sovereign arming turn deals no damage (telegraph only)',
    G.player.hp === G.player.maxhp, 'hero hp=' + G.player.hp);
}

// Duchess: bites, then ebbs to the farthest free adjacent tile.
{
  const G = boot();
  flatFloor(G, 65);
  const boss = G.makeBoss(10, 14, 8);
  G.enemies = [boss];
  G.turnCount = 1; // not a cycle turn (cycle 5)
  const hp0 = G.player.hp;
  G.enemyTurn();
  check('MC-091 Duchess bite still lands (atk 8)',
    G.player.hp === hp0 - 8, 'hp ' + hp0 + ' -> ' + G.player.hp + ' (expected -8)');
  check('MC-091 Duchess ebbs away after the bite (dist 1 -> 3)',
    G.dist(boss.x, boss.y, G.player.x, G.player.y) === 3,
    'boss at (' + boss.x + ',' + boss.y + ') dist=' + G.dist(boss.x, boss.y, G.player.x, G.player.y));
}

// Bone King: baseline — bites, never moves after a hit.
{
  const G = boot();
  flatFloor(G, 66);
  const boss = G.makeEnemy('king', 14, 8);
  G.enemies = [boss];
  G.turnCount = 1; // not a cycle turn (cycle 4)
  const hp0 = G.player.hp;
  G.enemyTurn();
  check('MC-091 Bone King bite still lands (atk 6)',
    G.player.hp === hp0 - 6, 'hp ' + hp0 + ' -> ' + G.player.hp + ' (expected -6)');
  check('MC-091 Bone King does not move after a bite (baseline)',
    boss.x === 14 && boss.y === 8, 'king at (' + boss.x + ',' + boss.y + ')');
}

// Counterplay invariant: a telegraphed special still fizzles when
// the hero steps out of range (Sovereign, the summoning boss).
{
  const G = boot();
  flatFloor(G, 67);
  const boss = G.makeBoss(25, 14, 8);
  G.enemies = [boss];
  G.turnCount = 5; // arm the telegraph
  G.enemyTurn();
  check('MC-091 Sovereign telegraph arms (counterplay setup)', boss.telegraph === true);
  // Hero steps out of range 1 before the strike turn.
  G.player.x = 11; G.player.y = 8;
  const hp0 = G.player.hp;
  G.turnCount = 6;
  G.enemyTurn();
  check('MC-091 Sovereign special fizzles when the hero steps out',
    boss.telegraph === false && G.player.hp === hp0,
    'telegraph=' + boss.telegraph + ' hp ' + hp0 + ' -> ' + G.player.hp);
}

// Counterplay invariant: a telegraph never arms when the hero has
// no escape (corridor case, Matriarch).
{
  const G = boot();
  flatFloor(G, 68);
  // 1-wide corridor: walls everywhere except the hero/boss row.
  for (let y = 0; y < G.ROWS; y++)
    for (let x = 0; x < G.COLS; x++) G.grid[y][x] = G.TILE_WALL;
  for (let x = 10; x <= 16; x++) G.grid[8][x] = G.TILE_FLOOR;
  const boss = G.makeBoss(15, 14, 8);
  // Block the only escape: an add behind the hero.
  const add = G.makeEnemy('skeleton', 12, 8);
  G.enemies = [boss, add];
  G.player.x = 13; G.player.y = 8;
  G.turnCount = 4; // Matriarch cycle turn (cycle 4)
  G.enemyTurn();
  check('MC-091 Matriarch telegraph does NOT arm with no escape (corridor)',
    boss.telegraph === false, 'telegraph=' + boss.telegraph);
}

console.log('\n' + (failures.length
  ? 'MC-091 BOSS BEHAVIOR CHECKS FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : 'ALL MC-091 BOSS BEHAVIOR CHECKS PASS (' + passes.length + ' checks)'));
process.exit(failures.length ? 1 : 0);

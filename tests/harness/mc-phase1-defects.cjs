'use strict';
// THE MOSSY CRYPT — Phase 1 failing-regression probes.
// Each check FAILS on the Phase 0 baseline (commit 00d9424) and must PASS
// after the Phase 1 workstream that owns it. These are the acceptance
// contracts the workstreams implement to — the contract for each probe is
// stated in its comment block; do not weaken a probe to make it pass.
//
// Contracts:
//  P-G01 (WS-1): BFS/A* pathfinding. stepToward/enemyTurn must route
//    around walls; an enemy with a valid route must reach the player.
//  P-G02 (WS-1): deterministic RNG. Game exposes G.RNG.setSeed(seed),
//    G.RNG.next() (0..1), and G.getRunSeed() returning the recorded seed.
//    Same seed + same actions => identical state.
//  P-G03 (WS-2): potion float + log report the ACTUAL HP restored.
//  P-G04 (WS-2): G.validateFloor() exists; returns {ok:true} (or true)
//    for a good floor and {ok:false} (or false) for a corrupted one;
//    genFloor() validates and bounded-retries on violation.
//  P-G05 (WS-3): unified dispatcher G.dispatchAction(type, payload),
//    types 'move' {dx,dy} / 'drink' / 'start'; unknown types ignored
//    (no throw, no turn). G.setWindowFocused(false) blocks dispatch.
//  P-G08 (WS-4): null 2D context sets G.canvasErrorShown === true and
//    the HTML contains a canvasError overlay.
//  P-G09 (WS-4): boss special is telegraphed — on the telegraph turn the
//    boss sets e.telegraph === true, logs a warning, and deals NO damage;
//    the strike lands only on the following turn from that state.
//  P-FRAME (WS-5): floats decay by elapsed time, not per frame — the
//    source must not contain the fixed `f.life -= 0.016` decrement.
//  P-TILE (WS-5): at a 240x320 stage the tile size is >= 10.
//  P-BRAND (WS-5): no "Demo" branding remains in the title/markup.
//
// Usage: node tests/harness/mc-phase1-defects.cjs
// Exits 0 only when every probe passes (i.e. Phase 1 is complete).

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript, gameHtml } = require('./load-game.cjs');
const html = gameHtml();
const script = gameScript();

const failures = [];
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

// ---------- stub DOM (same pattern as mc-baseline.cjs) ----------
function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: (opts && opts.stageW) || 1280, clientHeight: (opts && opts.stageH) || 652,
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

function boot(opts) {
  opts = opts || {};
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');
  const docHandlers = {};
  const touchBtns = ['left', 'up', 'down', 'right'].map((dir) => {
    const b = makeEl('touch-' + dir, opts);
    b.getAttribute = (a) => (a === 'data-dir' ? dir : null);
    return b;
  });
  const winHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, opts),
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '#touch button' ? touchBtns : []),
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', opts),
    title: 'Dungeon Crawler Demo',
  };
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: (t, fn) => { (winHandlers[t] = winHandlers[t] || []).push(fn); },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'index.html-game' });
  return { G: sandbox, docHandlers, elements, winHandlers, touchBtns };
}
function state(G) {
  return { state: G.gameState, floor: G.floorNum, hp: G.player.hp, x: G.player.x, y: G.player.y, turns: G.turnCount };
}
function dist(G, e) { return Math.abs(e.x - G.player.x) + Math.abs(e.y - G.player.y); }

// ============ P-G01: greedy stepToward stalls behind a U-wall ============
{
  const { G } = boot();
  G.startGame();
  // Hand-built arena: all floor, except a wall column x=10, y=2..8 with a
  // gap at y=9. Player (5,5), skeleton (15,5). Greedy Manhattan stalls
  // at (11,5) (every adjacent tile is farther); BFS routes via (11,9).
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) G.grid[y][x] = 1;
  for (let y = 2; y <= 8; y++) G.grid[y][10] = 0;
  G.player.x = 5; G.player.y = 5;
  G.stairs = null; G.items = [];
  G.enemies = [G.makeEnemy('skeleton', 15, 5)];
  const e = G.enemies[0];
  let reached = false;
  for (let t = 0; t < 40 && G.gameState === 'playing'; t++) {
    G.enemyTurn();
    if (dist(G, e) <= 1) { reached = true; break; }
  }
  check('P-G01 enemy routes around a U-wall and reaches the player (<=1 in 40 turns)',
    reached, 'final dist ' + dist(G, e) + ' enemy@(' + e.x + ',' + e.y + ')');
}

// ============ P-G02: seeded RNG contract ============
{
  const { G } = boot();
  const hasApi = typeof G.RNG === 'object' && G.RNG !== null
    && typeof G.RNG.setSeed === 'function' && typeof G.RNG.next === 'function'
    && typeof G.getRunSeed === 'function';
  check('P-G02a seeded-RNG API exists (G.RNG.setSeed/next, G.getRunSeed)', hasApi);
  if (hasApi) {
    G.RNG.setSeed(12345);
    const r1 = [G.RNG.next(), G.RNG.next(), G.RNG.next()];
    G.RNG.setSeed(12345);
    const r2 = [G.RNG.next(), G.RNG.next(), G.RNG.next()];
    check('P-G02b same seed reproduces the same RNG sequence',
      r1.join(',') === r2.join(','), r1.join(',') + ' vs ' + r2.join(','));
    G.startGame();
    G.RNG.setSeed(777);
    G.genFloor();
    const snapA = JSON.stringify({ grid: G.grid, enemies: G.enemies.map((e) => [e.type, e.x, e.y, e.hp]), items: G.items });
    G.RNG.setSeed(777);
    G.genFloor();
    const snapB = JSON.stringify({ grid: G.grid, enemies: G.enemies.map((e) => [e.type, e.x, e.y, e.hp]), items: G.items });
    check('P-G02c same seed reproduces the same generated floor', snapA === snapB);
    check('P-G02d run seed is recorded', G.getRunSeed() === 777, 'seed=' + G.getRunSeed());
  } else {
    check('P-G02b same seed reproduces the same RNG sequence', false, 'no API');
    check('P-G02c same seed reproduces the same generated floor', false, 'no API');
    check('P-G02d run seed is recorded', false, 'no API');
  }
}

// ============ P-G03: potion reports ACTUAL HP restored ============
{
  const { G } = boot();
  G.startGame();
  // Clear the board so no enemy counterattacks muddy the float/log.
  G.enemies = [];
  G.player.hp = 30; G.player.potions = 1; G.floats = []; G.messages = [];
  G.drinkPotion();
  const floatTexts = G.floats.map((f) => f.text);
  check('P-G03a heal float shows actual restored HP (+2, not +16)',
    floatTexts.includes('+2') && !floatTexts.includes('+16'), 'floats: ' + floatTexts.join(','));
  check('P-G03b log message reports actual restored HP (recover 2 HP)',
    G.messages.some((m) => /recover 2 HP/.test(m)) && !G.messages.some((m) => /recover 16 HP/.test(m)),
    'messages: ' + G.messages.join(' | '));
  check('P-G03c HP actually 32 after healing 30 -> 32', G.player.hp === 32, 'hp=' + G.player.hp);
}

// ============ P-G04: generation validation + bounded regenerate ============
{
  const { G } = boot();
  const hasApi = typeof G.validateFloor === 'function';
  check('P-G04a G.validateFloor() exists', hasApi);
  if (hasApi) {
    let good = 0;
    for (let i = 0; i < 50; i++) {
      G.floorNum = 1 + (i % 5);
      G.genFloor();
      const v = G.validateFloor();
      if (v === true || (v && v.ok === true)) good++;
    }
    check('P-G04b validateFloor passes 50 generated floors', good === 50, good + '/50');
    G.floorNum = 1; G.genFloor();
    // Corrupt: wall off the stairs tile.
    if (G.stairs) G.grid[G.stairs.y][G.stairs.x] = 0;
    const v = G.validateFloor();
    const bad = (v === false) || (v && v.ok === false);
    check('P-G04c validateFloor rejects a floor with walled-off stairs', bad, JSON.stringify(v));
  } else {
    check('P-G04b validateFloor passes 50 generated floors', false, 'no API');
    check('P-G04c validateFloor rejects a floor with walled-off stairs', false, 'no API');
  }
}

// ============ P-G03 extras (WS-2): full-HP, critical-HP, zero-potion cases ============
{
  const { G } = boot();
  G.startGame();
  G.enemies = [];
  // full HP: no consume, no turn, no float, no recover log (N-04 preserved)
  G.player.hp = G.player.maxhp; G.player.potions = 2; G.floats = []; G.messages = [];
  const t0 = G.turnCount;
  G.drinkPotion();
  check('P-G03d potion at full HP: not consumed, no turn, no heal float/log',
    G.player.potions === 2 && G.turnCount === t0 && G.floats.length === 0
      && !G.messages.some((m) => /recover/.test(m)),
    'potions=' + G.player.potions + ' turns=' + G.turnCount + ' floats=' + G.floats.length);
  // critical HP: exact +16
  G.player.hp = 5; G.player.potions = 1; G.floats = []; G.messages = [];
  const t1 = G.turnCount;
  G.drinkPotion();
  check('P-G03e potion at 5 HP: heals exactly 16 (float +16, log recover 16 HP, HP 21)',
    G.player.hp === 21 && G.player.potions === 0 && G.turnCount === t1 + 1
      && G.floats.map((f) => f.text).includes('+16')
      && G.messages.some((m) => /recover 16 HP/.test(m)),
    'hp=' + G.player.hp + ' floats=' + G.floats.map((f) => f.text).join(','));
  // zero potions: nothing happens
  G.player.hp = 5; G.player.potions = 0; G.floats = []; G.messages = [];
  const t2 = G.turnCount;
  G.drinkPotion();
  check('P-G03f potion with 0 potions: no turn, no HP change, no heal float',
    G.player.hp === 5 && G.turnCount === t2 && G.floats.length === 0,
    'hp=' + G.player.hp + ' turns=' + G.turnCount);
}

// ============ P-G04 extras (WS-2): validation rejects each violated invariant ============
{
  // walled-off boss (floor 5)
  const { G } = boot();
  G.startGame();
  G.floorNum = 5; G.genFloor();
  const king = G.enemies.find((e) => e.boss);
  if (!king) check('P-G04d setup: Bone King present', false, 'no boss');
  else {
    G.grid[king.y][king.x] = 0;
    const v = G.validateFloor();
    check('P-G04d validateFloor rejects a floor with a walled-off boss',
      v === false || (v && v.ok === false), JSON.stringify(v));
  }
}
{
  // missing weapon upgrade when due (floor 1)
  const { G } = boot();
  G.startGame();
  G.floorNum = 1; G.genFloor();
  const wi = G.items.findIndex((it) => it.kind === 'weapon');
  if (wi === -1) check('P-G04e setup: weapon item present', false, 'no weapon');
  else {
    G.items.splice(wi, 1);
    const v = G.validateFloor();
    check('P-G04e validateFloor rejects a floor with the due weapon upgrade missing',
      v === false || (v && v.ok === false), JSON.stringify(v));
  }
}
{
  // no potion at all (floor 1) — healing guarantee violated
  const { G } = boot();
  G.startGame();
  G.floorNum = 1; G.genFloor();
  G.items = G.items.filter((it) => it.kind !== 'potion');
  const v = G.validateFloor();
  check('P-G04f validateFloor rejects a floor with no potion (healing shortfall)',
    v === false || (v && v.ok === false), JSON.stringify(v));
}
{
  // retry: corrupt the first attempt's stairs; genFloor must regenerate
  // (genFloorAttempt is a sandbox global, so the harness can wrap it;
  // the real validateFloor runs on each attempt)
  const { G } = boot();
  G.startGame();
  const origAttempt = G.genFloorAttempt;
  const origValidate = G.validateFloor;
  let attempts = 0;
  G.genFloorAttempt = function () {
    origAttempt();
    attempts++;
    if (attempts === 1 && G.stairs) G.grid[G.stairs.y][G.stairs.x] = 0;
  };
  G.floorNum = 2;
  G.genFloor();
  const v = origValidate();
  check('P-G04g genFloor retries after a validation failure and lands a valid floor',
    attempts === 2 && G.lastGenAttempts === 2 && v && v.ok === true,
    'attempts=' + attempts + ' lastGenAttempts=' + G.lastGenAttempts + ' final=' + JSON.stringify(v));
  G.genFloorAttempt = origAttempt;
}
{
  // overlap: an item on the stairs tile
  const { G } = boot();
  G.startGame();
  G.floorNum = 1; G.genFloor();
  if (!G.stairs) check('P-G04h setup: stairs present', false, 'no stairs');
  else {
    G.items.push({ kind: 'potion', x: G.stairs.x, y: G.stairs.y });
    const v = G.validateFloor();
    check('P-G04h validateFloor rejects an item overlapping the stairs',
      v === false || (v && v.ok === false), JSON.stringify(v));
  }
}

// ============ P-G05: unified input dispatcher ============
{
  const { G } = boot();
  const hasApi = typeof G.dispatchAction === 'function' && typeof G.setWindowFocused === 'function';
  check('P-G05a dispatcher API exists (G.dispatchAction, G.setWindowFocused)', hasApi);
  if (hasApi) {
    G.startGame();
    const b = state(G);
    // find a free adjacent tile for the move
    let d = null;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (G.isFloor(G.player.x + dx, G.player.y + dy) && !G.enemyAt(G.player.x + dx, G.player.y + dy)) { d = [dx, dy]; break; }
    }
    if (d) {
      G.dispatchAction('move', { dx: d[0], dy: d[1] });
      const a = state(G);
      check('P-G05b dispatchAction move: exactly 1 tile, +1 turn',
        a.x === b.x + d[0] && a.y === b.y + d[1] && a.turns === b.turns + 1, JSON.stringify({ before: b, after: a }));
    } else check('P-G05b dispatchAction move (no free tile — skipped)', false);
    const tBefore = G.turnCount;
    let threw = false;
    try { G.dispatchAction('bogus', {}); } catch (e) { threw = true; }
    check('P-G05c unknown action ignored (no throw, no turn)', !threw && G.turnCount === tBefore, 'threw=' + threw);
    G.setWindowFocused(false);
    const b2 = state(G);
    if (d) G.dispatchAction('move', { dx: d[0], dy: d[1] });
    const a2 = state(G);
    check('P-G05d no input while window unfocused', a2.x === b2.x && a2.y === b2.y && a2.turns === b2.turns, JSON.stringify({ before: b2, after: a2 }));
    G.setWindowFocused(true);
  } else {
    check('P-G05b dispatchAction move: exactly 1 tile, +1 turn', false, 'no API');
    check('P-G05c unknown action ignored (no throw, no turn)', false, 'no API');
    check('P-G05d no input while window unfocused', false, 'no API');
  }
}

// ============ P-G08: canvas failure shows an error screen ============
{
  const { G } = boot({ nullCtx: true });
  let threw = null;
  try { G.startGame(); G.draw(16); } catch (e) { threw = e; }
  check('P-G08a null-ctx boot/draw does not throw', threw === null, threw ? String(threw) : 'clean');
  check('P-G08b canvas error flag is set (G.canvasErrorShown === true)', G.canvasErrorShown === true, 'flag=' + G.canvasErrorShown);
  check('P-G08c canvasError overlay exists in the HTML', /id="canvasError"/.test(html), 'overlay id present');
}

// ============ P-G09: boss special is telegraphed, not instant ============
{
  const { G } = boot();
  G.startGame();
  G.floorNum = 5; G.genFloor();
  const king = G.enemies.find((e) => e.boss);
  if (!king) {
    check('P-G09a setup: Bone King present', false, 'no boss');
    check('P-G09b telegraph turn deals no damage and warns', false, 'no boss');
  } else {
    // Place hero adjacent to the king and arm the special (turnCount % 4 === 0).
    let placed = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const hx = king.x + dx, hy = king.y + dy;
      if (G.isFloor(hx, hy) && !G.enemyAt(hx, hy)) { G.player.x = hx; G.player.y = hy; placed = true; break; }
    }
    check('P-G09a setup: hero adjacent to the Bone King', placed);
    if (placed) {
      // Isolate the king: any other enemy adjacent to the hero's placed
      // tile could hit during the same enemyTurn and drop hp below 32,
      // failing this probe for a reason unrelated to the telegraph
      // (flake seen once by the coordinator after the WS-1 merge; the
      // telegraph itself was fine). The probe is about the king only.
      G.enemies = G.enemies.filter((e) => e.boss);
      G.player.hp = 32; G.turnCount = 4; G.messages = [];
      G.enemyTurn();
      check('P-G09b telegraph turn: no damage, boss telegraphs, warning logged',
        G.player.hp === 32 && king.telegraph === true
          && G.messages.some((m) => /Bone King/i.test(m) && /(rais|wind|gather|shatter|telegraph)/i.test(m)),
        'hp=' + G.player.hp + ' telegraph=' + king.telegraph + ' msgs: ' + G.messages.join(' | '));
    }
  }
}

// ============ P-G05e–k: WS-3 regression probes (held keys, touch, gamepad, focus, bindings) ============
function keyEv(ctx, key, extra) {
  const ev = Object.assign({ key, preventDefault: () => {} }, extra || {});
  (ctx.docHandlers.keydown || []).forEach((fn) => fn(ev));
}
function clickEl(el) { (el._handlers.click || []).forEach((fn) => fn()); }
function flatArena(G) {
  // All-floor arena, no enemies/items/stairs: moves are always free and
  // no counterattack can muddy turn/HP assertions.
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) G.grid[y][x] = 1;
  G.enemies = []; G.items = []; G.stairs = null;
  G.player.x = 5; G.player.y = 5;
}

// P-G05e: held movement key repeats are throttled to ~120 ms.
{
  const { G, docHandlers } = boot();
  const ctx = { docHandlers };
  G.startGame();
  flatArena(G);
  const b = state(G);
  keyEv(ctx, 'ArrowRight', { repeat: false, timeStamp: 1000 });
  const s1 = state(G);
  keyEv(ctx, 'ArrowRight', { repeat: true, timeStamp: 1030 });
  const s2 = state(G);
  keyEv(ctx, 'ArrowRight', { repeat: true, timeStamp: 1120 });
  const s3 = state(G);
  keyEv(ctx, 'ArrowRight', { repeat: true, timeStamp: 1150 });
  const s4 = state(G);
  keyEv(ctx, 'ArrowRight', { repeat: true, timeStamp: 1240 });
  const s5 = state(G);
  check('P-G05e held movement key: fresh moves, +30ms repeat dropped, +120ms repeat moves (cadence ~120ms)',
    s1.turns === b.turns + 1 && s1.x === 6 && s2.turns === s1.turns && s2.x === 6
    && s3.turns === s2.turns + 1 && s3.x === 7 && s4.turns === s3.turns && s4.x === 7
    && s5.turns === s4.turns + 1 && s5.x === 8,
    JSON.stringify({ b, s1, s2, s3, s4, s5 }));
}

// P-G05f: held Q drinks exactly once per press; uppercase Q still drinks.
{
  const { G, docHandlers } = boot();
  const ctx = { docHandlers };
  G.startGame();
  G.enemies = [];
  G.player.hp = 10; G.player.potions = 2;
  const b = state(G);
  keyEv(ctx, 'q', { repeat: false, timeStamp: 1000 });
  const s1 = state(G), p1 = G.player.potions;
  keyEv(ctx, 'q', { repeat: true, timeStamp: 1030 });
  const s2 = state(G), p2 = G.player.potions;
  keyEv(ctx, 'q', { repeat: true, timeStamp: 5000 });
  const s3 = state(G), p3 = G.player.potions;
  check('P-G05f held Q drinks exactly once per press (repeats dropped even seconds later)',
    p1 === 1 && s1.turns === b.turns + 1 && p2 === 1 && s2.turns === s1.turns
    && p3 === 1 && s3.turns === s1.turns,
    JSON.stringify({ b, s1, p1, s2, p2, s3, p3 }));
  keyEv(ctx, 'Q', { repeat: false, timeStamp: 6000 });
  const s4 = state(G), p4 = G.player.potions;
  check('P-G05f2 uppercase Q still drinks (case-insensitive binding preserved)',
    p4 === 0 && s4.turns === s3.turns + 1, JSON.stringify({ s3, p3, s4, p4 }));
}

// P-G05g: menu priority + held Enter never restarts twice.
{
  const { G, docHandlers } = boot();
  const ctx = { docHandlers };
  const b0 = state(G);
  keyEv(ctx, 'ArrowRight', { repeat: false, timeStamp: 100 });
  keyEv(ctx, 'q', { repeat: false, timeStamp: 100 });
  check('P-G05g start screen: move/drink inert, only start accepted',
    G.gameState === 'start' && G.turnCount === b0.turns, JSON.stringify(state(G)));
  keyEv(ctx, ' ', { repeat: false, timeStamp: 200 });
  check('P-G05g2 Space starts the run', G.gameState === 'playing' && G.turnCount === 0, JSON.stringify(state(G)));
  flatArena(G);
  keyEv(ctx, 'ArrowRight', { repeat: false, timeStamp: 300 });
  check('P-G05g3 setup: one move taken', G.turnCount === 1, JSON.stringify(state(G)));
  keyEv(ctx, 'Enter', { repeat: true, timeStamp: 400 });
  keyEv(ctx, 'Enter', { repeat: true, timeStamp: 500 });
  check('P-G05g4 held Enter while playing does not restart',
    G.gameState === 'playing' && G.turnCount === 1, JSON.stringify(state(G)));
  G.loseGame();
  keyEv(ctx, 'ArrowRight', { repeat: false, timeStamp: 600 });
  check('P-G05g5 death screen: move inert', G.gameState === 'dead', JSON.stringify(state(G)));
  keyEv(ctx, 'Enter', { repeat: false, timeStamp: 700 });
  check('P-G05g6 Enter restarts from death', G.gameState === 'playing' && G.turnCount === 0, JSON.stringify(state(G)));
  flatArena(G);
  keyEv(ctx, 'ArrowRight', { repeat: false, timeStamp: 800 });
  keyEv(ctx, 'Enter', { repeat: true, timeStamp: 900 });
  check('P-G05g7 held Enter after a restart does not restart again',
    G.gameState === 'playing' && G.turnCount === 1, JSON.stringify(state(G)));
}

// P-G05m (Phase 2): keyboard start with focus ON the start/again button.
// The old handler returned early when ev.target was startBtn/againBtn and
// relied on the button's native click — but it had just preventDefaulted
// the keydown, which cancels that click, so Enter/Space could never start
// the game from the keyboard. The vm probes had masked it: their fake
// events carry no ev.target. Found by the Phase 2 live Electron boot test.
{
  const { G, docHandlers, elements } = boot();
  const ctx = { docHandlers };
  keyEv(ctx, 'Enter', { repeat: false, timeStamp: 100, target: elements.startBtn });
  check('P-G05m Enter with focus on startBtn starts the run',
    G.gameState === 'playing' && G.turnCount === 0, JSON.stringify(state(G)));
  // The native click (if it also fires) must not restart: the gate ignores it.
  const b = state(G);
  clickEl(elements.startBtn);
  check('P-G05m2 startBtn click after keyboard start does not restart',
    G.gameState === 'playing' && G.turnCount === b.turns && G.player.x === b.x && G.player.y === b.y,
    JSON.stringify(state(G)));
}
{
  const { G, docHandlers, elements } = boot();
  const ctx = { docHandlers };
  keyEv(ctx, ' ', { repeat: false, timeStamp: 100, target: elements.startBtn });
  check('P-G05m3 Space with focus on startBtn starts the run',
    G.gameState === 'playing' && G.turnCount === 0, JSON.stringify(state(G)));
}
{
  const { G, docHandlers, elements } = boot();
  const ctx = { docHandlers };
  G.startGame();
  G.loseGame();
  keyEv(ctx, 'Enter', { repeat: false, timeStamp: 100, target: elements.againBtn });
  check('P-G05m4 Enter with focus on againBtn restarts from death',
    G.gameState === 'playing' && G.turnCount === 0, JSON.stringify(state(G)));
}

// P-G05h: touch pad, Drink button and Start button all route through dispatchAction.
{
  const { G, docHandlers, elements, touchBtns } = boot();
  const ctx = { docHandlers };
  const calls = [];
  const orig = G.dispatchAction;
  G.dispatchAction = function (type, payload) {
    calls.push([type, payload ? { dx: payload.dx, dy: payload.dy } : null]);
    return orig.call(G, type, payload);
  };
  clickEl(elements.startBtn);
  check('P-G05h Start button routes through dispatchAction',
    G.gameState === 'playing' && calls.some((c) => c[0] === 'start'), JSON.stringify(calls));
  flatArena(G);
  calls.length = 0;
  clickEl(touchBtns.find((b) => b.getAttribute('data-dir') === 'right'));
  const a = state(G);
  check('P-G05h2 touch pad routes through dispatchAction (move +1 tile, +1 turn)',
    calls.some((c) => c[0] === 'move' && c[1] && c[1].dx === 1 && c[1].dy === 0)
    && a.x === 6 && a.y === 5 && a.turns === 1,
    JSON.stringify({ calls, after: a }));
  G.player.hp = 10; G.player.potions = 1; calls.length = 0;
  clickEl(elements.drinkBtn);
  check('P-G05h3 Drink button routes through dispatchAction',
    calls.some((c) => c[0] === 'drink') && G.player.potions === 0, JSON.stringify(calls));
  G.dispatchAction = orig;
}

// P-G05i: gamepad routes through dispatchAction; one action per poll.
{
  const { G, docHandlers } = boot();
  const ctx = { docHandlers };
  const calls = [];
  const orig = G.dispatchAction;
  G.dispatchAction = function (type, payload) { calls.push(type); return orig.call(G, type, payload); };
  const mockPad = { connected: true, buttons: [], axes: [0, 0] };
  G.navigator.getGamepads = () => [{
    connected: true,
    buttons: mockPad.buttons.map((p) => ({ pressed: !!p })),
    axes: mockPad.axes.slice(),
  }];
  const setButtons = (map) => {
    const arr = [];
    for (let i = 0; i < 17; i++) arr[i] = !!map[i];
    mockPad.buttons = arr;
  };
  const releaseAll = () => { setButtons({}); G.pollGamepad(G.__padLastMove + 200); };
  setButtons({ 0: true }); G.pollGamepad(100);
  check('P-G05i gamepad A routes through dispatchAction (start)',
    G.gameState === 'playing' && calls.includes('start'), JSON.stringify(calls));
  releaseAll(); calls.length = 0;
  flatArena(G);
  setButtons({ 15: true }); G.pollGamepad(1000);
  check('P-G05i2 gamepad D-pad routes through dispatchAction (move)',
    calls.includes('move') && G.player.x === 6 && G.turnCount === 1,
    JSON.stringify({ calls, after: state(G) }));
  releaseAll(); calls.length = 0;
  G.player.hp = 10; G.player.potions = 1;
  const tBefore = G.turnCount;
  setButtons({ 2: true, 15: true }); G.pollGamepad(2000);
  check('P-G05i3 simultaneous X + D-pad: exactly one dispatched action, at most +1 turn',
    calls.length === 1 && G.turnCount === tBefore + 1,
    JSON.stringify({ calls, turns: G.turnCount }));
  releaseAll();
  G.dispatchAction = orig;
}

// P-G05j: blur/focus listeners gate and restore input; unfocused start is blocked.
{
  const { G, docHandlers, winHandlers } = boot();
  const ctx = { docHandlers };
  G.startGame();
  flatArena(G);
  (winHandlers.blur || []).forEach((fn) => fn());
  const b = state(G);
  G.dispatchAction('move', { dx: 1, dy: 0 });
  keyEv(ctx, 'ArrowRight', { repeat: false, timeStamp: 1000 });
  const a = state(G);
  check('P-G05j window blur listener gates all input (dispatch + keyboard)',
    a.x === b.x && a.y === b.y && a.turns === b.turns, JSON.stringify({ before: b, after: a }));
  (winHandlers.focus || []).forEach((fn) => fn());
  G.dispatchAction('move', { dx: 1, dy: 0 });
  const c = state(G);
  check('P-G05j2 window focus listener restores input',
    c.x === b.x + 1 && c.turns === b.turns + 1, JSON.stringify({ before: b, after: c }));
  const boot2 = boot();
  boot2.G.setWindowFocused(false);
  keyEv({ docHandlers: boot2.docHandlers }, 'Enter', { repeat: false, timeStamp: 100 });
  check('P-G05j3 unfocused start screen: Enter does not start',
    boot2.G.gameState === 'start', boot2.G.gameState);
}

// P-G05k: BINDINGS map exists with the exact default keys and is rebindable.
{
  const { G, docHandlers } = boot();
  const ctx = { docHandlers };
  const isMap = typeof G.BINDINGS === 'object' && G.BINDINGS !== null;
  check('P-G05k BINDINGS map exists with the default keys (arrows/WASD move, Q drink, Enter/Space start)',
    isMap && G.BINDINGS.ArrowUp === 'up' && G.BINDINGS.ArrowDown === 'down'
    && G.BINDINGS.ArrowLeft === 'left' && G.BINDINGS.ArrowRight === 'right'
    && G.BINDINGS.w === 'up' && G.BINDINGS.s === 'down' && G.BINDINGS.a === 'left' && G.BINDINGS.d === 'right'
    && G.BINDINGS.q === 'drink' && G.BINDINGS.Enter === 'start' && G.BINDINGS[' '] === 'start',
    JSON.stringify(G.BINDINGS));
  G.startGame();
  G.enemies = [];
  G.player.hp = 10; G.player.potions = 1;
  G.BINDINGS.z = 'drink';
  const b = state(G);
  keyEv(ctx, 'z', { repeat: false, timeStamp: 1000 });
  const a = state(G), pa = G.player.potions;
  check('P-G05k2 rebinding BINDINGS.z = drink makes Z drink (no handler edit)',
    pa === 0 && a.turns === b.turns + 1, JSON.stringify({ before: b, after: a, potions: pa }));
  G.player.hp = 10; G.player.potions = 1;
  delete G.BINDINGS.q;
  const b2 = state(G), pb2 = G.player.potions;
  keyEv(ctx, 'q', { repeat: false, timeStamp: 2000 });
  const a2 = state(G), pa2 = G.player.potions;
  check('P-G05k3 deleting BINDINGS.q disables Q',
    pa2 === 1 && a2.turns === b2.turns, JSON.stringify({ before: b2, potionsBefore: pb2, after: a2, potionsAfter: pa2 }));
}

// ============ P-FRAME: floats decay by elapsed time, not per frame ============
check('P-FRAME no fixed per-frame float decay (f.life -= 0.016)',
  !/f\.life\s*-=\s*0\.016/.test(script), 'fixed 0.016 decrement still present');

// ============ P-TILE: minimum tile size at a small stage ============
{
  const { G } = boot({ stageW: 240, stageH: 320 });
  G.resize();
  check('P-TILE tile >= 10 at a 240x320 stage', G.tile >= 10, 'tile=' + G.tile);
}

// ============ P-BRAND: no "Demo" branding ============
check('P-BRAND no Demo branding in title/markup', !/\bDemo\b/.test(html), 'Demo still present');

console.log(failures.length ? '\nPHASE 1 DEFECT PROBES FAILING: ' + failures.length + ' — ' + failures.join(', ') : '\nALL PHASE 1 DEFECT PROBES PASS');
process.exit(failures.length ? 1 : 0);

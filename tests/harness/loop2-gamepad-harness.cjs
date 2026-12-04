'use strict';
// LOOP 2 — gamepad + accessibility harness (Worker E).
// Boots the REAL game script (src/ modules since Phase 2) in Node vm with a stubbed DOM/canvas/
// audio layer (Worker B style) and a MOCKED navigator.getGamepads.
// Proves each gamepad input maps to the SAME action as its keyboard
// equivalent (same code path: tryMove / drinkPotion / startGame), plus
// edge-triggering, stick deadzone, held-direction repeat, and no-pad safety.
// Also checks the accessibility facts statically from the HTML source.
// Usage: node loop2-gamepad-harness.cjs
// Exits 0 only if every check passes.

const fs = require('fs');
const vm = require('vm');

const path = require('path');
const { gameScript, gameHtml } = require('./load-game.cjs');
const html = gameHtml();
const script = gameScript();

const failures = [];
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

// ---------- stub DOM ----------
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90, clientHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => ctxStub,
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
const elements = {};
['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
 'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
 'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
 'touch'].forEach((id) => { elements[id] = makeEl(id); });
// start screen visible at boot, end screen hidden (mirrors the real markup)
elements.endScreen._cls.add('hidden');

const docHandlers = {};
const documentStub = {
  getElementById: (id) => elements[id] || makeEl(id),
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
  createElement: () => makeEl('dyn'),
  title: 'Dungeon Crawler Demo',
};

// Mock gamepad: mutable from the test. buttons[] = {pressed}, axes = [x, y].
const mockPad = { connected: true, id: 'Mock Pad 360', buttons: [], axes: [0, 0] };
function setPad(buttons, axes) {
  mockPad.buttons = buttons; // array of booleans -> {pressed}
  mockPad.axes = axes || [0, 0];
}
function padState() {
  return {
    connected: true, id: 'Mock Pad 360',
    buttons: mockPad.buttons.map((p) => ({ pressed: !!p })),
    axes: mockPad.axes.slice(),
  };
}
let getGamepadsImpl = () => [padState()];
const navigatorStub = { getGamepads: () => getGamepadsImpl() };

let rafCb = null;
const winHandlers = {};
const sandbox = {
  console,
  Math, JSON, parseInt, parseFloat, isNaN, isFinite,
  setTimeout, clearTimeout, setInterval, clearInterval,
  performance: { now: () => 0 },
  document: documentStub,
  navigator: navigatorStub,
  window: null, // set to sandbox itself below
  addEventListener: (t, fn) => { (winHandlers[t] = winHandlers[t] || []).push(fn); },
  requestAnimationFrame: (cb) => { rafCb = cb; return 1; },
  cancelAnimationFrame: () => {},
  AudioContext: undefined,
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(script, sandbox, { filename: 'index.html-game' });
const G = sandbox; // game globals live on the context

// helpers
function keydown(key) {
  const ev = { key, preventDefault: () => {} };
  (docHandlers.keydown || []).forEach((fn) => fn(ev));
}
function padPoll(t) { G.pollGamepad(t); }
function setButtons(map) {
  // map: {0:true,...} button index -> pressed
  const arr = [];
  for (let i = 0; i < 17; i++) arr[i] = !!map[i];
  setPad(arr, mockPad.axes);
}
function releaseAll() { setButtons({}); padPoll(G.__padLastMove + 200); }
function state() {
  return {
    state: G.gameState, floor: G.floorNum, hp: G.player.hp, maxhp: G.player.maxhp,
    x: G.player.x, y: G.player.y, kills: G.kills, gold: G.gold,
    potions: G.player.potions, turns: G.turnCount,
    weapon: G.WEAPONS[G.player.weaponIdx].name, atk: G.WEAPONS[G.player.weaponIdx].atk,
    enemies: G.enemies.length,
  };
}
// find a free floor tile adjacent to the player in direction [dx,dy]
function freeDir() {
  for (const [name, dx, dy] of [['right', 1, 0], ['left', -1, 0], ['down', 0, 1], ['up', 0, -1]]) {
    const nx = G.player.x + dx, ny = G.player.y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)) return { name, dx, dy };
  }
  return null;
}
const DPAD = { up: 12, down: 13, left: 14, right: 15 };

// ============ 1. Boot state ============
check('boot state is start screen', G.gameState === 'start', JSON.stringify(state()));
check('pollGamepad exists and is a function', typeof G.pollGamepad === 'function');

// ============ 2. No pad / no API never throws ============
getGamepadsImpl = () => [];
check('empty getGamepads[] polls without throwing', (() => { try { padPoll(0); return true; } catch { return false; } })());
G.navigator.getGamepads = undefined;
check('missing getGamepads polls without throwing', (() => { try { padPoll(0); return true; } catch { return false; } })());
G.navigator.getGamepads = () => getGamepadsImpl();
getGamepadsImpl = () => [padState()];
check('pad present again, still start screen', G.gameState === 'start');

// ============ 3. A button (0) starts — same as Enter ============
setButtons({ 0: true }); padPoll(100);
check('A button starts the run', G.gameState === 'playing' && G.player.hp === 40 && G.turnCount === 0, JSON.stringify(state()));
releaseAll();
// A while playing must NOT restart (turns/hp/pos unchanged)
{
  const before = state();
  setButtons({ 0: true }); padPoll(500);
  const after = state();
  check('A while playing does nothing (no restart)', after.turns === before.turns && after.hp === before.hp && after.x === before.x, JSON.stringify(after));
  releaseAll();
}

// ============ 4. D-pad move == arrow-key move (same path, 1 tile, +1 turn) ============
{
  const d = freeDir();
  check('a free adjacent tile exists for the move test', !!d, d ? d.name : 'none');
  if (d) {
    const b = state();
    setButtons({ [DPAD[d.name]]: true }); padPoll(1000);
    const a = state();
    check('D-pad ' + d.name + ' moves exactly 1 tile, +1 turn',
      a.x === b.x + d.dx && a.y === b.y + d.dy && a.turns === b.turns + 1,
      JSON.stringify({ before: b, after: a }));
    releaseAll();
    // keyboard arrow back: same tile delta, same turn delta
    const b2 = state();
    keydown(d.name === 'right' ? 'ArrowLeft' : d.name === 'left' ? 'ArrowRight' : d.name === 'down' ? 'ArrowUp' : 'ArrowDown');
    const a2 = state();
    check('arrow key back: same 1-tile / +1-turn step as D-pad',
      a2.x === b2.x - d.dx && a2.y === b2.y - d.dy && a2.turns === b2.turns + 1,
      JSON.stringify({ before: b2, after: a2 }));
  }
}

// ============ 5. Held D-pad repeats at ~170ms, not every poll ============
{
  const d = freeDir();
  if (d) {
    // walk the pad in one direction with polls at 0 / +100 / +200 ms
    const b = state();
    setButtons({ [DPAD[d.name]]: true });
    padPoll(5000); const s1 = state();   // first press: moves
    padPoll(5100); const s2 = state();   // +100ms: held, must NOT move
    padPoll(5200); const s3 = state();   // +200ms: repeat window, moves again
    check('held D-pad: moves on press, not at +100ms, repeats by +200ms',
      s1.turns === b.turns + 1 && s2.turns === s1.turns && s3.turns === s2.turns + 1,
      JSON.stringify({ b: b.turns, s1: s1.turns, s2: s2.turns, s3: s3.turns }));
    releaseAll();
  } else check('held D-pad repeat (no free tile — skipped)', false);
}

// ============ 6. Left stick moves; deadzone blocks small deflection ============
{
  const d = freeDir();
  if (d) {
    const axisFor = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] }[d.name];
    const b = state();
    setPad([], axisFor); padPoll(10000);
    const a = state();
    check('left stick ' + d.name + ' moves exactly 1 tile, +1 turn',
      a.x === b.x + d.dx && a.y === b.y + d.dy && a.turns === b.turns + 1,
      JSON.stringify({ before: b, after: a }));
    setPad([], axisFor); padPoll(10200); // held stick repeats too — release first
    setPad([], [0, 0]); padPoll(10400);
    const b2 = state();
    setPad([], [0.3, 0]); padPoll(11000); // inside deadzone
    const a2 = state();
    check('stick deadzone: 0.3 deflection does not move',
      a2.x === b2.x && a2.y === b2.y && a2.turns === b2.turns,
      JSON.stringify({ before: b2, after: a2 }));
    setPad([], [0, 0]); padPoll(11200);
  } else check('left-stick test (no free tile — skipped)', false);
}

// ============ 7. X (2) and B (1) drink — same as Q ============
function potionCase(buttonIdx, label) {
  G.player.hp = 10; G.player.potions = 1;
  G.floats = [];
  const b = state();
  setButtons({ [buttonIdx]: true }); padPoll(20000 + buttonIdx * 100);
  const a = state();
  // Heal is +16 (proven by the "+16" float); the enemy turn that follows
  // the drink may counterattack, so final HP is 10+16-minus-counterattack.
  check(label + ' drinks: +16 heal float, -1 potion, +1 turn (same as Q)',
    G.floats.some((f) => f.text === '+16') && a.potions === 0 && a.turns === b.turns + 1 && a.hp > b.hp && a.hp <= 26,
    JSON.stringify({ before: b, after: a, floats: G.floats }));
  releaseAll();
}
potionCase(2, 'X button (2)');
potionCase(1, 'B button (1)');
{
  // Q keyboard equivalence on the same setup
  G.player.hp = 10; G.player.potions = 1;
  G.floats = [];
  const b = state();
  keydown('q');
  const a = state();
  check('Q key drinks: +16 heal float, -1 potion, +1 turn (matches X/B)',
    G.floats.some((f) => f.text === '+16') && a.potions === 0 && a.turns === b.turns + 1 && a.hp > b.hp && a.hp <= 26,
    JSON.stringify({ before: b, after: a, floats: G.floats }));
}
{
  // Edge-trigger: holding X across 3 polls heals exactly once
  G.player.hp = 10; G.player.potions = 1;
  G.floats = [];
  const b = state();
  setButtons({ 2: true });
  padPoll(30000); const s1 = state();
  padPoll(30100); const s2 = state();
  padPoll(30200); const s3 = state();
  check('holding X heals exactly once (edge-triggered)',
    G.floats.filter((f) => f.text === '+16').length === 1 && s1.potions === 0 && s1.turns === b.turns + 1
      && s2.potions === 0 && s3.potions === 0 && s2.turns === s1.turns && s3.turns === s1.turns,
    JSON.stringify({ s1, s2, s3, floats: G.floats }));
  releaseAll();
}

// ============ 8. Start (9) restarts from the death screen — same as Enter ============
// (death reached via the game's own loseGame() as test setup; the RESTART
// action under test is the gamepad button / Enter key, not an internal call)
G.loseGame();
check('setup: death screen reached', G.gameState === 'dead', JSON.stringify(state()));
{
  const turnsBefore = G.turnCount;
  setButtons({ 9: true }); padPoll(40000);
  const a = state();
  check('Start button (9) restarts from death: fresh run, turns 0',
    a.state === 'playing' && a.hp === 40 && a.turns === 0 && a.floor === 1 && a.kills === 0,
    JSON.stringify(a) + ' (turns before: ' + turnsBefore + ')');
  releaseAll();
}
G.loseGame();
{
  keydown('Enter');
  const a = state();
  check('Enter restarts from death (keyboard parity with Start)',
    a.state === 'playing' && a.hp === 40 && a.turns === 0, JSON.stringify(a));
}

// ============ 9. D-pad bump-attack == keyboard bump-attack ============
// Walk (keyboard BFS-free: use tryMove-adjacent enemy) — place hero next to
// an enemy by direct setup, then bump with the D-pad and compare damage.
{
  const e = G.enemies[0];
  // put the hero on a free tile adjacent to the enemy
  let placed = false;
  for (const [dx, dy, name] of [[1, 0, 'left'], [-1, 0, 'right'], [0, 1, 'up'], [0, -1, 'down']]) {
    const hx = e.x + dx, hy = e.y + dy;
    if (G.isFloor(hx, hy) && !G.enemyAt(hx, hy) && !(G.stairs && G.stairs.x === hx && G.stairs.y === hy)) {
      G.player.x = hx; G.player.y = hy; placed = name; break;
    }
  }
  check('setup: hero placed adjacent to an enemy', !!placed, placed || '');
  if (placed) {
    const dirToEnemy = placed; // 'left' etc. already names the bump direction toward the enemy
    const hpBefore = e.hp, killsBefore = G.kills, turnsBefore = G.turnCount;
    setButtons({ [DPAD[dirToEnemy]]: true }); padPoll(50000);
    const a = state();
    const eAfter = G.enemies.find((en) => en.x === e.x && en.y === e.y);
    check('D-pad bump attacks the enemy (HP drops, +1 turn)',
      (eAfter ? eAfter.hp < hpBefore : G.kills > killsBefore) && a.turns === turnsBefore + 1,
      JSON.stringify({ enemyHpBefore: hpBefore, enemyHpAfter: eAfter ? eAfter.hp : 'dead', killsBefore, killsAfter: a.kills }));
    releaseAll();
  }
}

// ============ 10. Accessibility — static DOM facts from the HTML source ============
check('log region has aria-live="polite"',
  /<div id="log"[^>]*aria-live="polite"/.test(html));
check('focus-visible outline CSS present for buttons',
  /button:focus-visible\s*\{\s*outline:\s*3px solid var\(--gold\)/.test(html));
{
  const btns = [...html.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
  const bad = btns.filter((b) => /tabindex="-1"/.test(b) || /disabled/.test(b));
  check('all buttons keyboard-focusable (native <button>, no tabindex=-1/disabled)',
    btns.length >= 4 && bad.length === 0, btns.length + ' buttons: ' + btns.map((b) => (b.match(/id="([^"]+)"/) || [,'?'])[1]).join(','));
}
check('start + restart buttons present with ids startBtn/againBtn',
  html.includes('id="startBtn"') && html.includes('id="againBtn"'));
check('touch buttons keep aria-labels', (html.match(/aria-label="Move /g) || []).length === 4);
check('gamepad hint line present on the start screen',
  html.includes('Gamepad') && html.includes('D-pad / left stick to move'));

// ============ 11. No balance/difficulty change (spot constants) ============
// Phase 3: 24 weapons (atk 4..36), 25 floors — the Phase 2 constants
// (5 weapons, 5 floors) are intentionally superseded.
check('balance constants (24 weapons atk 4..36, base heal 16, floors 25)',
  G.WEAPONS.length === 24 && G.WEAPONS[0].atk === 4 && G.WEAPONS[23].atk === 36 && G.LAST_FLOOR === 25);
{
  const healLine = script.match(/var heal = 16 \+ \(player\.potionBonus \|\| 0\);/);
  check('potion base heal still 16 (plus relic potionBonus)', !!healLine);
}

console.log(failures.length ? '\nHARNESS FAILURES: ' + failures.join(', ') : '\nALL HARNESS CHECKS PASSED');
process.exit(failures.length ? 1 : 0);

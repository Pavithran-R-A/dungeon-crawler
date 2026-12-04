'use strict';
// THE MOSSY CRYPT — Phase 3 WS-2 (Classes) harness.
//
// Proves the WS-2 deliverable: src/progression/classes.js + the patch spec
// docs/release/PHASE3-PATCHES-ws2.md.
//
// The patch spec is the single source of truth for the shared-file code:
// this harness extracts its `@patch-block` fenced blocks, applies them to
// a booted game (full-function replacements are eval'd; insertions are
// spliced into the live function via toString), and then proves the
// behaviour. If the spec code is wrong, this harness fails — that is the
// point: the coordinator must apply the spec exactly as written.
//
//   C1  class table: 4 classes, exact documented stats, getClass/selectClass
//   C2  resetRun(classId): hp/maxhp/potions/weaponIdx/classId per class;
//       default + unknown id fall back to Knight
//   C3  Rogue crit: ~20% x2 over 1000 seeded trials (bounds 12%-28%);
//       Knight never crits
//   C4  Rogue dodge: ~10% over 1000 seeded trials (bounds 5%-15%);
//       Knight never dodges
//   C5  Acolyte heals 4 HP on kill, capped at max HP; Knight does not heal
//   C6  Ranger shoots from 2 tiles (-1 dmg), cannot from 3, still bumps
//       adjacent, and cannot shoot through a wall
//   C7  Determinism: same seed + same actions = identical state
//   C8  Input path: keys 1-4 select a class on the start screen only;
//       Enter starts the run with the selected class; the class list shows it
//
// Usage: node tests/harness/mc-phase3-ws2.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SPEC = path.join(ROOT, 'docs', 'release', 'PHASE3-PATCHES-ws2.md');

const failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (ok) passes++; else failures.push(name);
};

// ============ Read the patch spec; extract @patch-block code ============
const specText = fs.readFileSync(SPEC, 'utf8');
function block(name) {
  const re = new RegExp('```js @patch-block ' + name + '\\n([\\s\\S]*?)```');
  const m = specText.match(re);
  if (!m) { check('spec block present: ' + name, false, 'not found in ' + SPEC); return ''; }
  return m[1];
}
const B = {};
for (const n of ['resetRun', 'playerAttack', 'enemyDamagePlayer', 'tryRangedAttack',
  'startGame', 'updateClassDisplay', 'tryMove-insert', 'dispatchAction-insert',
  'keydown-insert', 'bindings']) B[n] = block(n);
check('spec: all 10 @patch-block blocks present',
  Object.values(B).every((b) => b.length > 0));

// ============ Boot stub (adapted from mc-phase2-extraction.cjs) ============
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90,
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
function boot() {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'classSelect'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  const docListeners = {};
  const documentStub = {
    getElementById: (id) => elements[id] || (elements[id] = makeEl(id)),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docListeners[t] = docListeners[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
  };
  const sandbox = {
    console, Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null, addEventListener: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const { gameScript } = require('./load-game.cjs');
  const classesSrc = fs.readFileSync(path.join(ROOT, 'src', 'progression', 'classes.js'), 'utf8');
  // classes.js is not in load-order.json yet (coordinator registers it);
  // append it explicitly, exactly as the design doc prescribes for WS tests.
  vm.runInContext(gameScript() + '\n// ---- src/progression/classes.js ----\n' + classesSrc,
    sandbox, { filename: 'game+classes' });
  sandbox.__elements = elements;
  sandbox.__docListeners = docListeners;
  return sandbox;
}

// Apply a full-function replacement block from the spec.
function applyFull(G, fnName, blockName) {
  try {
    vm.runInContext(B[blockName], G, { filename: 'patch-' + blockName });
    check('patch applied: ' + blockName + ' -> ' + fnName, true);
  } catch (e) {
    check('patch applied: ' + blockName + ' -> ' + fnName, false, e.message);
  }
}
// Splice an insertion block into a live function via its source text.
function applyInsert(G, fnName, anchor, insertion, label) {
  const src = G[fnName].toString();
  const first = src.indexOf(anchor);
  const ok = first !== -1 && src.indexOf(anchor, first + 1) === -1;
  check('patch anchor present once: ' + label, ok);
  if (!ok) return;
  const patched = src.slice(0, first) + insertion + '\n' + src.slice(first);
  try {
    vm.runInContext(fnName + ' = ' + patched, G, { filename: 'patch-' + label });
    check('patch applied: ' + label, true);
  } catch (e) {
    check('patch applied: ' + label, false, e.message);
  }
}

const G = boot();

// ---- Apply the spec's patches to the booted game ----
applyFull(G, 'resetRun', 'resetRun');
applyFull(G, 'playerAttack', 'playerAttack');
applyFull(G, 'enemyDamagePlayer', 'enemyDamagePlayer');
applyFull(G, 'tryRangedAttack', 'tryRangedAttack');
applyFull(G, 'startGame', 'startGame');
applyFull(G, 'updateClassDisplay', 'updateClassDisplay');
applyInsert(G, 'dispatchAction',
  '  if(gameState !== "playing") return false; // menus: only "start" gets through',
  B['dispatchAction-insert'],
  'dispatchAction select-* branch');
applyInsert(G, 'tryMove',
  '  if(!isFloor(nx, ny)){ sfx.bump(); return; } // bumping a wall costs no turn',
  B['tryMove-insert'],
  'tryMove ranged hook');
// BINDINGS block in the spec is a fragment of the object literal, not a
// standalone statement: verify its text names all four mappings, then
// apply the equivalent assignments.
for (const [k, v] of [['1', 'select-knight'], ['2', 'select-rogue'],
  ['3', 'select-acolyte'], ['4', 'select-ranger']]) {
  check('spec bindings block maps key ' + k + ' -> ' + v,
    B.bindings.includes('"' + k + '": "' + v + '"'));
  G.BINDINGS[k] = v;
}
// Keydown handler: patch the captured document listener via its source.
(function patchKeydown() {
  const handlers = G.__docListeners.keydown || [];
  check('keydown handler captured at boot', handlers.length === 1, 'got ' + handlers.length);
  if (handlers.length !== 1) return;
  const src = handlers[0].toString();
  const anchor = '  } else if(action === "drink"){\n    dispatchAction("drink", { repeat: ev.repeat });\n  } else {';
  const first = src.indexOf(anchor);
  check('keydown patch anchor present once', first !== -1 && src.indexOf(anchor, first + 1) === -1);
  if (first === -1) return;
  const patched = src.slice(0, first)
    + '  } else if(action === "drink"){\n    dispatchAction("drink", { repeat: ev.repeat });\n'
    + B['keydown-insert'] + '\n  else {'
    + src.slice(first + anchor.length);
  try {
    vm.runInContext('__patchedKeydown = ' + patched, G, { filename: 'patch-keydown' });
    handlers[0] = G.__patchedKeydown;
    check('patch applied: keydown select-* branch', true);
  } catch (e) {
    check('patch applied: keydown select-* branch', false, e.message);
  }
})();

function fireKey(key, repeat = false) {
  const ev = { key, repeat, preventDefault: () => {} };
  for (const fn of (G.__docListeners.keydown || [])) fn(ev);
}

// ============ C1: class table ============
check('C1a CLASSES has exactly 4 classes', G.CLASSES.length === 4,
  'got ' + G.CLASSES.length);
check('C1b class ids in order knight/rogue/acolyte/ranger',
  JSON.stringify(G.CLASSES.map((c) => c.id)) === '["knight","rogue","acolyte","ranger"]');
check('C1c getClass(unknown) returns null', G.getClass('nope') === null);
check('C1d getClass returns the class object', G.getClass('ranger').name === 'Ranger');
const EXPECTED = {
  knight:  { hp: 40, potions: 2, weaponKind: 'sword',  critChance: 0,    dodgeChance: 0,    bonusAtk: 2, healOnKill: 0, attackRange: 1, rangedPenalty: 0 },
  rogue:   { hp: 28, potions: 1, weaponKind: 'dagger', critChance: 0.20, dodgeChance: 0.10, bonusAtk: 0, healOnKill: 0, attackRange: 1, rangedPenalty: 0 },
  acolyte: { hp: 30, potions: 2, weaponKind: 'mace',   critChance: 0,    dodgeChance: 0,    bonusAtk: 0, healOnKill: 4, attackRange: 1, rangedPenalty: 0 },
  ranger:  { hp: 30, potions: 1, weaponKind: 'bow',    critChance: 0,    dodgeChance: 0,    bonusAtk: 0, healOnKill: 0, attackRange: 2, rangedPenalty: 1 },
};
for (const [id, exp] of Object.entries(EXPECTED)) {
  const c = G.getClass(id);
  const ok = c.hp === exp.hp && c.potions === exp.potions && c.weaponKind === exp.weaponKind
    && c.critChance === exp.critChance && c.dodgeChance === exp.dodgeChance
    && c.bonusAtk === exp.bonusAtk && c.healOnKill === exp.healOnKill
    && c.attackRange === exp.attackRange && c.rangedPenalty === exp.rangedPenalty
    && c.weaponIdx === 0 && typeof c.weaponName === 'string' && typeof c.desc === 'string'
    && c.key === ({ knight: '1', rogue: '2', acolyte: '3', ranger: '4' })[id];
  check('C1e documented stats: ' + id, ok, JSON.stringify(c));
}
// classStartingWeapon: 0 in the Phase 2 sword-only table; resolves by name
// once WS-4 adds the named weapon.
check('C1f classStartingWeapon is 0 for every class in the current table',
  ['knight', 'rogue', 'acolyte', 'ranger'].every((id) => G.classStartingWeapon(id) === 0));
G.WEAPONS.push({ name: 'Worn Dagger', atk: 3 });
check('C1g classStartingWeapon resolves the named weapon when the table has it',
  G.classStartingWeapon('rogue') === G.WEAPONS.length - 1,
  'got ' + G.classStartingWeapon('rogue'));
G.WEAPONS.pop();
check('C1h passive helpers match the table',
  G.classCritChance('rogue') === 0.20 && G.classDodgeChance('rogue') === 0.10
  && G.classBonusAtk('knight') === 2 && G.classHealOnKill('acolyte') === 4
  && G.classAttackRange('ranger') === 2 && G.classRangedPenalty('ranger') === 1
  && G.classCritChance('knight') === 0 && G.classAttackRange('knight') === 1);

// ============ C2: resetRun per class ============
for (const [id, exp] of Object.entries(EXPECTED)) {
  G.resetRun(id);
  const p = G.player;
  check('C2 resetRun(' + id + ') stats', G.gameState === 'playing'
    && p.classId === id && p.hp === exp.hp && p.maxhp === exp.hp
    && p.potions === exp.potions && p.weaponIdx === 0,
    'hp=' + p.hp + '/' + p.maxhp + ' potions=' + p.potions + ' weaponIdx=' + p.weaponIdx + ' classId=' + p.classId);
}
G.resetRun();
check('C2e resetRun() with no arg defaults to Knight',
  G.player.classId === 'knight' && G.player.hp === 40 && G.player.potions === 2);
G.resetRun('bogus');
check('C2f resetRun(unknown) falls back to Knight',
  G.player.classId === 'knight' && G.player.hp === 40);

// ============ Helpers for combat trials ============
function armEnemy(hp) {
  const e = G.makeEnemy('skeleton', G.player.x + 1, G.player.y);
  e.hp = hp; e.maxhp = hp;
  G.enemies.push(e);
  return e;
}

// ============ C3: Rogue crit rate ============
G.resetRun('rogue');
G.RNG.setSeed(20261204);
let crits = 0;
const CRIT_TRIALS = 1000;
for (let i = 0; i < CRIT_TRIALS; i++) {
  const e = armEnemy(100000);
  const before = e.hp;
  G.playerAttack(e);
  const dmg = before - e.hp;
  // Rogue dagger: base 4 + rnd(0,2) = 4..6; a crit doubles it to 8..12.
  if (dmg >= 8) crits++;
  G.enemies.splice(G.enemies.indexOf(e), 1);
}
check('C3a Rogue crits ~20% over ' + CRIT_TRIALS + ' seeded trials',
  crits >= 120 && crits <= 280, crits + ' crits (' + (crits / 10).toFixed(1) + '%)');
G.resetRun('knight');
G.RNG.setSeed(20261204);
let knightCrits = 0;
for (let i = 0; i < 200; i++) {
  const e = armEnemy(100000);
  const before = e.hp;
  G.playerAttack(e);
  // Knight: 4 + 2 bonus + rnd(0,2) = 6..8, never doubled.
  if (before - e.hp > 8) knightCrits++;
  G.enemies.splice(G.enemies.indexOf(e), 1);
}
check('C3b Knight never crits (200 trials)', knightCrits === 0, knightCrits + ' over-8 hits');

// ============ C4: Rogue dodge rate ============
G.resetRun('rogue');
G.RNG.setSeed(777001);
let dodges = 0;
const DODGE_TRIALS = 1000;
for (let i = 0; i < DODGE_TRIALS; i++) {
  G.player.hp = 1000;
  const e = G.makeEnemy('skeleton', 1, 1);
  G.enemyDamagePlayer(e, 5);
  if (G.player.hp === 1000) dodges++;
}
check('C4a Rogue dodges ~10% over ' + DODGE_TRIALS + ' seeded trials',
  dodges >= 50 && dodges <= 150, dodges + ' dodges (' + (dodges / 10).toFixed(1) + '%)');
G.resetRun('knight');
G.RNG.setSeed(777001);
let knightDodges = 0;
for (let i = 0; i < 200; i++) {
  G.player.hp = 1000;
  const e = G.makeEnemy('skeleton', 1, 1);
  G.enemyDamagePlayer(e, 5);
  if (G.player.hp === 1000) knightDodges++;
}
check('C4b Knight never dodges (200 trials)', knightDodges === 0, knightDodges + ' dodges');

// ============ C5: Acolyte heal on kill ============
G.resetRun('acolyte');
G.player.hp = 10;
let e = armEnemy(1);
G.playerAttack(e);
check('C5a Acolyte heals 4 HP on kill (10 -> 14)', G.player.hp === 14, 'hp=' + G.player.hp);
G.player.hp = 29;
e = armEnemy(1);
G.playerAttack(e);
check('C5b Acolyte heal caps at max HP (29 -> 30)', G.player.hp === 30, 'hp=' + G.player.hp);
G.resetRun('knight');
G.player.hp = 10;
e = armEnemy(1);
G.playerAttack(e);
check('C5c Knight does not heal on kill', G.player.hp === 10, 'hp=' + G.player.hp);

// ============ C6: Ranger range ============
function openGrid() {
  G.grid = [];
  for (let y = 0; y < G.ROWS; y++) G.grid.push(new Array(G.COLS).fill(G.TILE_FLOOR));
  G.stairs = null; G.items = []; G.enemies = [];
  G.player.x = 5; G.player.y = 5;
}
G.resetRun('ranger');
G.RNG.setSeed(99);
openGrid();
let turnsBefore = G.turnCount;
e = armEnemy(100000); e.x = 7; e.y = 5;
G.dispatchAction('move', { dx: 1, dy: 0 });
let dmg2 = 100000 - e.hp;
check('C6a Ranger shoots from 2 tiles (player unmoved, turn spent)',
  G.player.x === 5 && G.player.y === 5 && G.turnCount === turnsBefore + 1,
  'player=(' + G.player.x + ',' + G.player.y + ') turns=' + G.turnCount);
check('C6b Ranger 2-tile shot deals base -1 (3..5 dmg)', dmg2 >= 3 && dmg2 <= 5, 'dmg=' + dmg2);
openGrid();
e = armEnemy(100000); e.x = 8; e.y = 5;
turnsBefore = G.turnCount;
G.dispatchAction('move', { dx: 1, dy: 0 });
check('C6c Ranger cannot shoot from 3 tiles (steps forward instead)',
  G.player.x === 6 && G.player.y === 5 && e.hp === 100000,
  'player=(' + G.player.x + ',' + G.player.y + ') enemyHp=' + e.hp);
openGrid();
e = armEnemy(100000); e.x = 6; e.y = 5;
G.dispatchAction('move', { dx: 1, dy: 0 });
check('C6d Ranger still bump-attacks adjacent enemies',
  G.player.x === 5 && e.hp < 100000, 'enemyHp=' + e.hp);
openGrid();
G.grid[5][6] = G.TILE_WALL; // wall between hero and the 2-tile target
e = armEnemy(100000); e.x = 7; e.y = 5;
turnsBefore = G.turnCount;
G.dispatchAction('move', { dx: 1, dy: 0 });
check('C6e Ranger cannot shoot through a wall (no turn spent)',
  G.player.x === 5 && e.hp === 100000 && G.turnCount === turnsBefore,
  'player=(' + G.player.x + ',' + G.player.y + ') enemyHp=' + e.hp + ' turns=' + G.turnCount);

// ============ C7: determinism ============
function snapshot(Gg) {
  const sortBy = (arr, key) => [...arr].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return JSON.stringify({
    floor: Gg.floorNum, turns: Gg.turnCount, state: Gg.gameState,
    player: { x: Gg.player.x, y: Gg.player.y, hp: Gg.player.hp, maxhp: Gg.player.maxhp,
      potions: Gg.player.potions, weaponIdx: Gg.player.weaponIdx, classId: Gg.player.classId },
    gold: Gg.gold, kills: Gg.kills,
    enemies: sortBy(Gg.enemies, (x) => x.type + x.x + ',' + x.y)
      .map((x) => ({ t: x.type, x: x.x, y: x.y, hp: x.hp })),
    items: sortBy(Gg.items, (i) => i.kind + i.x + ',' + i.y)
      .map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx || 0, amt: i.amt || 0 })),
    grid: Gg.grid.map((row) => row.join('')).join('/'),
    messages: [...Gg.messages],
  });
}
function drive(Gg, steps) {
  for (let s = 1; s <= steps; s++) {
    if (Gg.gameState !== 'playing') break;
    if (Gg.player.hp < 20 && Gg.player.potions > 0) {
      Gg.dispatchAction('drink');
    } else {
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const nx = Gg.player.x + dx, ny = Gg.player.y + dy;
        if (Gg.isFloor(nx, ny)) { Gg.dispatchAction('move', { dx, dy }); break; }
      }
    }
  }
}
function seededRun(seed, classId) {
  // resetRun directly: dispatchAction('start') is menu-gated and would be
  // rejected while a previous run is still playing, leaving stale state.
  G.resetRun(classId);
  G.RNG.setSeed(seed);
  G.genFloor();
  drive(G, 120);
  return snapshot(G);
}
const snapA = seededRun(424242, 'ranger');
const snapB = seededRun(424242, 'ranger');
check('C7a same seed + same class + same actions = identical state', snapA === snapB);
const snapC = seededRun(424243, 'ranger');
check('C7b a different seed gives a different state (test is not vacuous)', snapA !== snapC);
const snapD = seededRun(424242, 'rogue');
check('C7c same seed, different class = different state', snapA !== snapD);

// ============ C8: class selection via the input path ============
// Back to the start screen: fresh boot state is "start"; the C7 runs ended
// playing, so reboot a clean sandbox for the input tests.
const H = boot();
applyFull(H, 'resetRun', 'resetRun');
applyFull(H, 'startGame', 'startGame');
applyFull(H, 'updateClassDisplay', 'updateClassDisplay');
for (const [k, v] of [['1', 'select-knight'], ['2', 'select-rogue'],
  ['3', 'select-acolyte'], ['4', 'select-ranger']]) H.BINDINGS[k] = v;
(function patchKeydownH() {
  const handlers = H.__docListeners.keydown || [];
  const src = handlers[0].toString();
  const anchor = '  } else if(action === "drink"){\n    dispatchAction("drink", { repeat: ev.repeat });\n  } else {';
  const first = src.indexOf(anchor);
  const patched = src.slice(0, first)
    + '  } else if(action === "drink"){\n    dispatchAction("drink", { repeat: ev.repeat });\n'
    + B['keydown-insert'] + '\n  else {'
    + src.slice(first + anchor.length);
  vm.runInContext('__patchedKeydown = ' + patched, H, { filename: 'patch-keydown' });
  handlers[0] = H.__patchedKeydown;
  // dispatchAction also needs its select-* branch in this sandbox.
  const dSrc = H.dispatchAction.toString();
  const dAnchor = '    startGame();\n    return true;\n  }\n  if(gameState !== "playing") return false; // menus: only "start" gets through';
  const dFirst = dSrc.indexOf(dAnchor);
  const dPatched = dSrc.slice(0, dFirst)
    + '    startGame();\n    return true;\n  }\n' + B['dispatchAction-insert']
    + '\n  if(gameState !== "playing") return false; // menus: only "start" gets through'
    + dSrc.slice(dFirst + dAnchor.length);
  vm.runInContext('dispatchAction = ' + dPatched, H, { filename: 'patch-dispatch' });
})();
function fireKeyH(key, repeat = false) {
  const ev = { key, repeat, preventDefault: () => {} };
  for (const fn of (H.__docListeners.keydown || [])) fn(ev);
}
check('C8a boot state is the start screen', H.gameState === 'start');
fireKeyH('2');
check('C8b key 2 selects Rogue', H.selectedClassId === 'rogue', H.selectedClassId);
fireKeyH('4');
check('C8c key 4 selects Ranger', H.selectedClassId === 'ranger', H.selectedClassId);
fireKeyH('9');
check('C8d unbound key changes nothing', H.selectedClassId === 'ranger', H.selectedClassId);
fireKeyH('2', true);
check('C8e held-key repeat does not reselect', H.selectedClassId === 'ranger', H.selectedClassId);
H.updateClassDisplay();
check('C8f class list shows the current class',
  H.__elements.classSelect.innerHTML.includes('<b>Ranger</b>')
  && H.__elements.classSelect.innerHTML.includes('★'),
  H.__elements.classSelect.innerHTML.slice(0, 120));
check('C8g selectClass(unknown) returns false and changes nothing',
  H.selectClass('bogus') === false && H.selectedClassId === 'ranger');
check('C8h dispatchAction select-* works directly',
  H.dispatchAction('select-acolyte') === true && H.selectedClassId === 'acolyte');
fireKeyH('3');
H.dispatchAction('start');
check('C8i Enter starts the run with the selected class (Acolyte)',
  H.gameState === 'playing' && H.player.classId === 'acolyte'
  && H.player.hp === 30 && H.player.maxhp === 30 && H.player.potions === 2,
  'classId=' + H.player.classId + ' hp=' + H.player.hp + ' potions=' + H.player.potions);
fireKeyH('2');
check('C8j keys 1-4 are inert while playing', H.selectedClassId === 'acolyte', H.selectedClassId);
check('C8k dispatchAction select-* is rejected while playing',
  H.dispatchAction('select-rogue') === false && H.selectedClassId === 'acolyte');

console.log('\nWS-2 CLASSES: ' + passes + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — ' + failures.join(', ') : ''));
process.exit(failures.length ? 1 : 0);

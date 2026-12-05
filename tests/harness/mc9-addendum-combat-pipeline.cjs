'use strict';
// THE MOSSY CRYPT — MC9 Addendum Group B: consistent combat/reward
// resolution (MC-069, MC-074, MC-077, MC-078).
//
// Regression + reproduction harness for the combat-pipeline work on
// branch ws-mc9-combat-pipeline (base 1df2976). Boots the REAL game
// script in Node vm with a stubbed DOM/canvas layer (same pattern as
// tests/harness/vm-boot.cjs), plus a captured keydown listener and
// stub touch buttons so the keyboard / gamepad / touch input contract
// can be tested live.
//
// Usage: node tests/harness/mc9-addendum-combat-pipeline.cjs
// Exits 0 only when every check passes.
//
// Method per finding (audit addendum: revalidate first, then reproduce
// -> define acceptance -> implement -> test -> measure):
//   MC-069: deterministic RNG-stub checks per kill path (0.36
//     discriminates the old 35% from the unified 40%; 0.41 is the
//     negative control) + Acolyte heal + eliteKills stat per path.
//     Statistical sampling lives in verify/mc9-combat-pipeline/
//     mc69-drop-rates.cjs (n=2000/path, rates + CI).
//   MC-074: acquire -> retire -> reacquire cycles on a plain player
//     object; stats must return to exactly the acquire-once values.
//   MC-077: freeTile / stepToward / splitter children must never use
//     the merchant tile (forced scenarios) + generated-floor fuzz.
//   MC-078: move-near-enemy steps (no attack) vs explicit attack
//     (dispatchAction "attack", Shift+direction, gamepad Y+direction,
//     touch ATK toggle) for every class and every reach weapon.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { loadOrder, gameScript } = require('./load-game.cjs');
const ROOT = path.join(__dirname, '..', '..');

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}

// ---------- stub DOM (vm-boot.cjs shape + listener capture) ----------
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
  // Stub touch D-pad buttons so the input.js wiring attaches in the
  // sandbox and the ATK-toggle flow can be driven by clicks.
  const touchBtns = ['left', 'up', 'down', 'right'].map((dir) => {
    const b = makeEl('touch-' + dir, {});
    b._attrs['data-dir'] = dir;
    return b;
  });
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, {}),
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '#touch button' ? touchBtns : []),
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
  vm.runInContext(gameScript(), sandbox, { filename: 'mc9-combat-pipeline-game' });
  sandbox.__docListeners = docHandlers;
  sandbox.__elements = elements;
  sandbox.__touchBtns = touchBtns;
  return sandbox;
}

function fireKey(G, key, opts) {
  const ev = {
    key, repeat: !!(opts && opts.repeat), shiftKey: !!(opts && opts.shiftKey),
    timeStamp: (opts && typeof opts.timeStamp === 'number') ? opts.timeStamp : 1000,
    preventDefault: () => {},
  };
  for (const fn of (G.__docListeners.keydown || [])) fn(ev);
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

function freshPlayer(G) {
  return {
    x: 1, y: 1, hp: 30, maxhp: 30, weaponIdx: 0, potions: 2, flash: 0,
    classId: 'knight', classAtkBonus: 0, classCritBonus: 0, classDodgeBonus: 0,
    relics: [], bonusMaxHp: 0, bonusAtk: 0, potionBonus: 0, goldMult: 1,
    critChance: 0, dodgeChance: 0, lifesteal: 0, thorns: 0,
    consumables: { bomb: 1, bandage: 1, smoke: 0 },
  };
}

// Run fn with RNG.next stubbed to a constant; restore afterwards.
function withRng(G, value, fn) {
  const orig = G.RNG.next;
  G.RNG.next = function () { return value; };
  try { return fn(); } finally { G.RNG.next = orig; }
}

// Count potions on one tile.
function potionsAt(G, x, y) {
  return G.items.filter((it) => it.kind === 'potion' && it.x === x && it.y === y).length;
}

// Kill-path setups. Each returns { foe, tile } where tile is the death
// tile to inspect for a potion. The caller sets the RNG stub.
function setupPrimary(G) {
  flatFloor(G, 11);
  G.player.weaponIdx = 0; // Rusty Sword, no special
  G.player.classId = 'knight';
  const foe = G.makeEnemy('skeleton', 14, 8);
  foe.hp = 1; foe.maxhp = 1;
  G.enemies = [foe];
  return { foe, tile: { x: 14, y: 8 } };
}
function setupPierce(G) {
  flatFloor(G, 12);
  G.player.weaponIdx = 9; // Ember Axe, pierce
  G.player.classId = 'knight';
  const target = G.makeEnemy('skeleton', 14, 8);
  target.hp = 1; target.maxhp = 1;
  const victim = G.makeEnemy('skeleton', 15, 8);
  victim.hp = 1; victim.maxhp = 1;
  G.enemies = [target, victim];
  return { foe: target, victim, tile: { x: 15, y: 8 } };
}
function setupBomb(G) {
  flatFloor(G, 13);
  G.player.weaponIdx = 0;
  G.player.classId = 'knight';
  const foe = G.makeEnemy('skeleton', 14, 8);
  foe.hp = 1; foe.maxhp = 1;
  G.enemies = [foe];
  return { foe, tile: { x: 14, y: 8 } };
}
function setupBlast(G) {
  flatFloor(G, 14);
  G.player.weaponIdx = 0;
  G.player.classId = 'knight';
  // Wisp far from the hero (no self-blast); victim adjacent to wisp.
  const wisp = G.makeEnemy('wisp', 18, 8);
  wisp.hp = 1; wisp.maxhp = 1;
  const victim = G.makeEnemy('skeleton', 19, 8);
  victim.hp = 1; victim.maxhp = 1;
  G.enemies = [wisp, victim];
  return { foe: wisp, victim, tile: { x: 19, y: 8 } };
}
function killByPath(G, path, s) {
  if (path === 'primary') G.playerAttack(s.foe);
  else if (path === 'pierce') G.playerAttack(s.foe);
  else if (path === 'bomb') G.damageEnemy(s.foe, 8, 'The bomb blasts the ' + s.foe.name);
  else if (path === 'blast') G.playerAttack(s.foe);
  else throw new Error('unknown path ' + path);
}

// ================= MC-069: one death-resolution pipeline =================
{
  const G = boot();
  check('MC-069 setup: potionDropMult is 1 on the default difficulty',
    G.potionDropMult() === 1, 'got ' + G.potionDropMult());
  // 0.36 discriminates the old 35% paths (no drop) from the unified
  // 40% (drop); 0.41 is the negative control (no path drops).
  for (const path of ['primary', 'pierce', 'bomb', 'blast']) {
    const s = path === 'pierce' ? setupPierce(G)
      : path === 'bomb' ? setupBomb(G)
      : path === 'blast' ? setupBlast(G) : setupPrimary(G);
    const dropped36 = withRng(G, 0.36, () => {
      killByPath(G, path, s);
      return potionsAt(G, s.tile.x, s.tile.y);
    });
    check('MC-069 ' + path + ' kill drops a potion at RNG 0.36 (unified 40%)',
      dropped36 === 1, 'potions at death tile: ' + dropped36);
  }
  for (const path of ['primary', 'pierce', 'bomb', 'blast']) {
    const s = path === 'pierce' ? setupPierce(G)
      : path === 'bomb' ? setupBomb(G)
      : path === 'blast' ? setupBlast(G) : setupPrimary(G);
    const dropped41 = withRng(G, 0.41, () => {
      killByPath(G, path, s);
      return potionsAt(G, s.tile.x, s.tile.y);
    });
    check('MC-069 ' + path + ' kill drops NO potion at RNG 0.41 (negative control)',
      dropped41 === 0, 'potions at death tile: ' + dropped41);
  }
  // Acolyte heal-on-kill ("heals 4 HP on every kill") on every path.
  for (const path of ['primary', 'pierce', 'bomb', 'blast']) {
    const s = path === 'pierce' ? setupPierce(G)
      : path === 'bomb' ? setupBomb(G)
      : path === 'blast' ? setupBlast(G) : setupPrimary(G);
    G.player.classId = 'acolyte';
    G.player.hp = G.player.maxhp - 10;
    const hpBefore = G.player.hp;
    killByPath(G, path, s);
    // Primary/pierce/blast setups kill TWO enemies (pierce victim,
    // blast victim; primary kills one + the wisp kill is the primary
    // itself... blast setup: wisp kill + victim kill = 2 kills).
    // Pierce setup: target + victim = 2 kills. Bomb: 1 kill.
    const expected = (path === 'bomb') ? hpBefore + 4
      : (path === 'primary') ? hpBefore + 4 : hpBefore + 8;
    check('MC-069 ' + path + ' kill heals the Acolyte (+4 per kill)',
      G.player.hp === expected, 'hp ' + hpBefore + ' -> ' + G.player.hp + ' (expected ' + expected + ')');
    G.player.classId = 'knight';
  }
  // Elite kills: eliteKills stat + eliteKill achievement event on
  // every path (pierce previously paid the relic but not the stat).
  for (const path of ['primary', 'pierce', 'bomb', 'blast']) {
    const s = path === 'pierce' ? setupPierce(G)
      : path === 'bomb' ? setupBomb(G)
      : path === 'blast' ? setupBlast(G) : setupPrimary(G);
    const victim = (path === 'pierce' || path === 'blast') ? s.victim : s.foe;
    G.makeElite(victim);
    victim.hp = 1;
    const before = (G.runStats && G.runStats.eliteKills) || 0;
    withRng(G, 0.5, () => killByPath(G, path, s));
    const after = (G.runStats && G.runStats.eliteKills) || 0;
    check('MC-069 ' + path + ' elite kill bumps runStats.eliteKills',
      after === before + 1, before + ' -> ' + after);
  }
  // Boss kills through every path still descend / win (no regression
  // in the pipeline's boss handling).
  {
    const s = setupBomb(G);
    const boss = G.makeEnemy('king', 14, 8);
    boss.hp = 1; boss.maxhp = 1;
    G.enemies = [boss];
    G.floorNum = 5;
    const floorBefore = G.floorNum;
    withRng(G, 0.5, () => G.damageEnemy(boss, 8, 'The bomb blasts the ' + boss.name));
    check('MC-069 bomb boss kill descends (floor 5 -> 6)',
      G.floorNum === floorBefore + 1, 'floor ' + floorBefore + ' -> ' + G.floorNum);
  }
}

// ================= MC-074: retired relics =================
{
  const G = boot();
  // Delta derivation matches a manual snapshot for every relic.
  // (_relicEffectDelta is the fallback derivation used when a retiring
  // relic has no apply-time receipt, e.g. a pre-fix save.)
  let deltaBad = [];
  if (typeof G._relicEffectDelta !== 'function') {
    check('MC-074 _relicEffectDelta exists', false, 'function missing');
  } else {
    for (const r of G.RELICS) {
    const p = freshPlayer(G);
    const before = {
      bonusMaxHp: p.bonusMaxHp, maxhp: p.maxhp, hp: p.hp, bonusAtk: p.bonusAtk,
      potionBonus: p.potionBonus, goldMult: p.goldMult, critChance: p.critChance,
      dodgeChance: p.dodgeChance, lifesteal: p.lifesteal, thorns: p.thorns,
    };
    G.applyRelic(p, r.id);
    const actual = {};
    for (const k of Object.keys(before)) actual[k] = p[k] - before[k];
    const derived = G._relicEffectDelta(r.id);
    for (const k of Object.keys(before)) {
      if (Math.abs((derived[k] || 0) - actual[k]) > 1e-9) deltaBad.push(r.id + '.' + k);
    }
    }
    check('MC-074 _relicEffectDelta matches the applied delta for all 36 relics',
      deltaBad.length === 0, deltaBad.slice(0, 5).join('; '));
  }
  // Acquire -> retire -> reacquire: stats return to acquire-once values.
  // `others` are chosen to not touch the field under test, so the
  // retire/reacquire values are unambiguous.
  const NO_ATK = ['heart-vessel', 'vampiric-fang', 'lucky-coin', 'swift-boots',
    'thornmail', 'golden-chalice', 'alchemists-flask', 'bears-endurance'];
  const NO_MAXHP = ['whetstone', 'vampiric-fang', 'lucky-coin', 'swift-boots',
    'thornmail', 'golden-chalice', 'alchemists-flask', 'sharp-edge'];
  function cycleCheck(relicId, field, others) {
    const p = freshPlayer(G);
    G.applyRelic(p, relicId);
    const afterAcquire = p[field];
    // Fill the rack with 8 other relics: the first retires.
    for (const id of others) G.applyRelic(p, id);
    const retired = !p.relics.includes(relicId);
    const afterRetire = p[field];
    G.applyRelic(p, relicId);
    const afterReacquire = p[field];
    return { retired, afterAcquire, afterRetire, afterReacquire };
  }
  const w = cycleCheck('whetstone', 'bonusAtk', NO_ATK);
  check('MC-074 whetstone cycle: retire removes +2 atk, reacquire restores exactly +2',
    w.retired && w.afterAcquire === 2 && w.afterRetire === 0 && w.afterReacquire === 2,
    JSON.stringify(w));
  const h = cycleCheck('heart-vessel', 'maxhp', NO_MAXHP);
  check('MC-074 heart-vessel cycle: retire removes +8 max HP, reacquire restores exactly +8',
    h.retired && h.afterAcquire === 38 && h.afterRetire === 30 && h.afterReacquire === 38,
    JSON.stringify(h));
  // Blood-pact touches BOTH bonusAtk and maxhp, so its fill list must
  // be neutral in both (NO_MAXHP is not: whetstone +2 atk and
  // sharp-edge +3 atk would pollute the atk assertions).
  const NO_ATK_MAXHP = ['vampiric-fang', 'lucky-coin', 'swift-boots',
    'thornmail', 'golden-chalice', 'alchemists-flask', 'crimson-thirst', 'iron-spikes'];
  check('MC-074 blood-pact (cursed) cycle: retire reverses BOTH +4 atk and -10 max HP',
    (() => {
      const p = freshPlayer(G);
      G.applyRelic(p, 'blood-pact');
      const atk1 = p.bonusAtk, hp1 = p.maxhp;
      for (const id of NO_ATK_MAXHP) G.applyRelic(p, id);
      const atkR = p.bonusAtk, hpR = p.maxhp;
      const retired = !p.relics.includes('blood-pact');
      G.applyRelic(p, 'blood-pact');
      return retired && atk1 === 4 && hp1 === 20 && atkR === 0 && hpR === 30
        && p.bonusAtk === 4 && p.maxhp === 20;
    })(), 'see cycle values');
  check('MC-074 duplicate applyRelic is refused (no double application)',
    (() => {
      const p = freshPlayer(G);
      const r1 = G.applyRelic(p, 'whetstone');
      const r2 = G.applyRelic(p, 'whetstone');
      return r1.ok === true && r2.ok === false && p.bonusAtk === 2 && p.relics.length === 1;
    })(), '');
  check('MC-074 retirement never drops the hero below 1 HP',
    (() => {
      const p = freshPlayer(G);
      p.hp = 5; p.maxhp = 30;
      G.applyRelic(p, 'heart-vessel'); // hp 13 / maxhp 38
      p.hp = 3; // took damage after gaining
      for (const id of NO_MAXHP) G.applyRelic(p, id);
      return p.hp >= 1 && p.maxhp === 30;
    })(), '');
}

// ================= MC-077: merchant tiles are reserved =================
{
  const G = boot();
  check('MC-077 freeTile excludes the merchant tile',
    (() => {
      flatFloor(G, 21);
      G.merchant = { x: 14, y: 8, stock: [] };
      return G.freeTile(14, 8) === false && G.freeTile(15, 8) === true;
    })(), '');
  check('MC-077 stepToward never steps onto the merchant tile (forced corridor)',
    (() => {
      flatFloor(G, 22);
      // Player (13,8); merchant directly between hero and enemy.
      G.merchant = { x: 14, y: 8, stock: [] };
      const e = G.makeEnemy('skeleton', 16, 8);
      e.alerted = true;
      G.enemies = [e];
      for (let i = 0; i < 6; i++) G.stepToward(e);
      return !(e.x === 14 && e.y === 8);
    })(), '');
  check('MC-077 splitter children never spawn on the merchant tile',
    (() => {
      flatFloor(G, 23);
      G.merchant = { x: 15, y: 8, stock: [] };
      const slime = G.makeEnemy('broodslime', 14, 8);
      slime.hp = 1; slime.maxhp = 1;
      G.enemies = [slime];
      G.player.weaponIdx = 0;
      G.playerAttack(slime);
      return !G.enemies.some((e) => e.x === 15 && e.y === 8);
    })(), '');
  // Fuzz: generated merchant floors (3/8/13/18/23) across seeds, many
  // enemy turns each — no enemy ever occupies a merchant tile.
  let fuzzViolations = 0, fuzzFloors = 0, fuzzMerchantFloors = 0;
  G.selectClass('knight');
  for (let seed = 1000; seed < 1100; seed++) {
    G.RNG.setSeed(seed);
    G.resetRun('knight', seed);
    for (const f of [3, 8, 13, 18, 23]) {
      G.floorNum = f;
      G.genFloor();
      fuzzFloors++;
      if (!G.merchant) continue;
      fuzzMerchantFloors++;
      if (G.freeTile(G.merchant.x, G.merchant.y)) fuzzViolations++;
      for (let t = 0; t < 25; t++) {
        if (G.gameState !== 'playing') break;
        G.player.hp = G.player.maxhp; // keep the hero alive so the fuzz runs the full 25 turns
        G.enemyTurn();
        G.turnCount++;
        if (G.enemies.some((e) => e.x === G.merchant.x && e.y === G.merchant.y)) fuzzViolations++;
      }
    }
  }
  check('MC-077 fuzz: 500 merchant floors, no enemy ever occupies a merchant tile',
    fuzzViolations === 0 && fuzzMerchantFloors > 0,
    fuzzFloors + ' floors, ' + fuzzMerchantFloors + ' with a merchant, violations=' + fuzzViolations);
}

// ================= MC-078: move vs attack =================
{
  const G = boot();
  const REACH_WEAPONS = [5, 12, 17]; // Hunter's Bow, Floodcaller Spear, Sporebow
  function rangedSetup(G, classId, weaponIdx) {
    G.selectClass(classId);
    flatFloor(G, 31);
    if (weaponIdx !== undefined && weaponIdx !== null) G.player.weaponIdx = weaponIdx;
    const foe = G.makeEnemy('skeleton', 15, 8);
    foe.hp = 1000; foe.maxhp = 1000;
    G.enemies = [foe];
    return foe;
  }
  // Move input steps forward and never attacks, for every class and
  // every reach weapon.
  const moveCases = [
    ['knight', null], ['rogue', null], ['acolyte', null], ['ranger', null],
  ];
  for (const w of REACH_WEAPONS) moveCases.push(['knight', w]);
  for (const [classId, weaponIdx] of moveCases) {
    const foe = rangedSetup(G, classId, weaponIdx);
    const turnsBefore = G.turnCount;
    const px = G.player.x, py = G.player.y;
    // Thorns (Oak Club) retaliates when the foe hits the hero after
    // the step — that is defensive retaliation, not a move-attack.
    const thorns = G.getThorns();
    G.tryMove(1, 0);
    const label = classId + (weaponIdx !== null ? '/weapon' + weaponIdx : '');
    check('MC-078 move steps (no attack): ' + label,
      G.player.x === px + 1 && G.player.y === py && foe.hp === 1000 - thorns && G.turnCount === turnsBefore + 1,
      'player=(' + G.player.x + ',' + G.player.y + ') foe hp=' + foe.hp + ' (thorns ' + thorns + ')');
  }
  // Explicit attack fires the 2-tile shot / reach strike.
  for (const [classId, weaponIdx] of moveCases) {
    const foe = rangedSetup(G, classId, weaponIdx);
    const turnsBefore = G.turnCount;
    const px = G.player.x, py = G.player.y;
    const ok = G.dispatchAction('attack', { dx: 1, dy: 0 });
    const label = classId + (weaponIdx !== null ? '/weapon' + weaponIdx : '');
    const canShoot = classId === 'ranger' || weaponIdx !== null;
    if (canShoot) {
      check('MC-078 explicit attack shoots from 2 tiles: ' + label,
        ok === true && G.player.x === px && G.player.y === py && foe.hp < 1000 && G.turnCount === turnsBefore + 1,
        'foe hp=' + foe.hp + ' player=(' + G.player.x + ',' + G.player.y + ')');
    } else {
      check('MC-078 explicit attack with no reach does NOT shoot from 2 tiles: ' + label,
        ok === true && G.player.x === px && G.player.y === py && foe.hp === 1000 && G.turnCount === turnsBefore,
        'foe hp=' + foe.hp + ' turns=' + G.turnCount);
    }
  }
  // Adjacent bump-attack (the deliberate convention) is unchanged, via
  // both move and explicit attack.
  for (const action of ['move', 'attack']) {
    const foe = rangedSetup(G, 'knight', null);
    foe.x = 14; foe.y = 8; foe.hp = 1000;
    const turnsBefore = G.turnCount;
    G.dispatchAction(action, { dx: 1, dy: 0 });
    check('MC-078 adjacent ' + action + ' still bump-attacks (deliberate convention)',
      foe.hp < 1000 && G.player.x === 13 && G.turnCount === turnsBefore + 1,
      'foe hp=' + foe.hp);
  }
  // Attack at empty air spends no turn.
  {
    const foe = rangedSetup(G, 'ranger', null);
    G.enemies = [];
    const turnsBefore = G.turnCount;
    G.dispatchAction('attack', { dx: 0, dy: -1 });
    check('MC-078 explicit attack at empty air spends no turn',
      G.turnCount === turnsBefore && G.player.x === 13 && G.player.y === 8, '');
  }
  // Keyboard: Shift+direction attacks; plain direction moves.
  {
    const foe = rangedSetup(G, 'ranger', null);
    fireKey(G, 'ArrowRight', { shiftKey: true });
    check('MC-078 Shift+ArrowRight attacks from 2 tiles (keyboard)',
      foe.hp < 1000 && G.player.x === 13 && G.player.y === 8, 'foe hp=' + foe.hp);
  }
  {
    const foe = rangedSetup(G, 'ranger', null);
    fireKey(G, 'ArrowRight', {});
    check('MC-078 plain ArrowRight steps (keyboard, no attack)',
      G.player.x === 14 && foe.hp === 1000, 'player=(' + G.player.x + ',' + G.player.y + ') foe hp=' + foe.hp);
  }
  {
    const foe = rangedSetup(G, 'ranger', null);
    fireKey(G, 'D', { shiftKey: true });
    check('MC-078 Shift+D attacks from 2 tiles (WASD)',
      foe.hp < 1000 && G.player.x === 13, 'foe hp=' + foe.hp);
  }
  // Gamepad: Y + direction attacks; direction alone moves.
  {
    const foe = rangedSetup(G, 'ranger', null);
    const mkPad = (yHeld, dirIdx) => {
      const buttons = [];
      for (let i = 0; i < 17; i++) buttons.push({ pressed: false });
      if (yHeld) buttons[3].pressed = true;
      if (dirIdx !== null) buttons[dirIdx].pressed = true;
      return { connected: true, buttons, axes: [0, 0] };
    };
    G.navigator.getGamepads = () => [mkPad(true, 15)]; // Y + D-pad right
    G.pollGamepad(1000);
    check('MC-078 gamepad Y+D-pad attacks from 2 tiles',
      foe.hp < 1000 && G.player.x === 13, 'foe hp=' + foe.hp);
    foe.x = 15; foe.y = 8; // the shot's enemyTurn closed the foe in; reset the geometry
    G.navigator.getGamepads = () => [mkPad(false, 15)]; // D-pad right only
    G.pollGamepad(2000);
    check('MC-078 gamepad D-pad alone steps (no attack)',
      G.player.x === 14 && foe.hp < 1000, 'player=(' + G.player.x + ',' + G.player.y + ')');
    G.navigator.getGamepads = () => [];
  }
  // Touch: ATK toggle arms the next D-pad press as an attack.
  {
    const foe = rangedSetup(G, 'ranger', null);
    const atkBtn = G.__elements.attackModeBtn;
    const rightBtn = G.__touchBtns[3];
    atkBtn.click();
    rightBtn.click();
    check('MC-078 touch ATK toggle + D-pad attacks from 2 tiles',
      foe.hp < 1000 && G.player.x === 13, 'foe hp=' + foe.hp);
    foe.x = 15; foe.y = 8; // the shot's enemyTurn closed the foe in; reset the geometry
    rightBtn.click();
    check('MC-078 touch D-pad after the armed attack steps normally',
      G.player.x === 14 && foe.hp < 1000, 'player=(' + G.player.x + ',' + G.player.y + ')');
  }
}

console.log('\n' + (failures.length
  ? 'MC9 COMBAT PIPELINE FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : 'ALL MC9 COMBAT PIPELINE CHECKS PASS (' + passes.length + ' checks)'));
process.exit(failures.length ? 1 : 0);

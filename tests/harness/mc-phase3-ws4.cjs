'use strict';
// THE MOSSY CRYPT — Phase 3 WS-4 (Weapons & Relics) harness.
//
// Proves src/progression/equipment.js (24 weapons / 6 tiers) and
// src/progression/relics.js (36 relics: 32 beneficial + 4 cursed)
// load cleanly alongside the Phase 2 modules, behave per
// docs/release/PHASE3-DESIGN.md §1, and are deterministic.
//
// The WS-4 patch spec (docs/release/PHASE3-PATCHES-ws4.md) is NOT
// applied here — shared files are untouched by this workstream — so
// combat/turn-engine/state integration is proven only as far as the
// new modules + their helpers reach; the patch spec's anchor lines
// are verified present so the coordinator can apply it cleanly.
//
// Usage: node tests/harness/mc-phase3-ws4.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const failures = [];
let passCount = 0;
const check = (name, ok, extra = '') => {
  if (ok) passCount++;
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

const { gameScript } = require('./load-game.cjs');
const equipSrc = fs.readFileSync(path.join(ROOT, 'src', 'progression', 'equipment.js'), 'utf8');
const relicSrc = fs.readFileSync(path.join(ROOT, 'src', 'progression', 'relics.js'), 'utf8');

// ============ S0: new files compile standalone ============
for (const [label, src] of [['equipment.js', equipSrc], ['relics.js', relicSrc]]) {
  try { new Function(src); check('S0 syntax: ' + label, true); }
  catch (e) { check('S0 syntax: ' + label, false, e.message); }
}

// ============ Boot: Phase 2 modules + WS-4 modules appended ============
// (load-order.json is coordinator-owned; the harness appends the new
// modules explicitly, exactly as the design doc prescribes.)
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
function boot(code) {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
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
  vm.runInContext(code, sandbox, { filename: 'mc-phase3-ws4' });
  return sandbox;
}

const script = gameScript()
  + '\n// ---- src/progression/equipment.js (WS-4, appended by harness) ----\n' + equipSrc
  + '\n// ---- src/progression/relics.js (WS-4, appended by harness) ----\n' + relicSrc;
const G = boot(script);
check('S0 game+WS-4 boots in vm (WEAPONS/RELICS globals present)',
  Array.isArray(G.WEAPONS) && Array.isArray(G.RELICS));

// Fresh player factory (mirrors resetRun's player shape + WS-4 fields).
function freshPlayer() {
  return {
    x: 1, y: 1, hp: 32, maxhp: 32, weaponIdx: 0, potions: 1, flash: 0,
    relics: [], bonusMaxHp: 0, bonusAtk: 0, potionBonus: 0, goldMult: 1,
    critChance: 0, dodgeChance: 0, lifesteal: 0, thorns: 0,
    consumables: { bomb: 0, bandage: 0, smoke: 0 },
  };
}
const STAT_FIELDS = ['bonusMaxHp', 'bonusAtk', 'potionBonus', 'goldMult',
  'critChance', 'dodgeChance', 'lifesteal', 'thorns', 'maxhp', 'hp'];

// ============ W1: weapon table ============
check('W1a 24 weapons', G.WEAPONS.length === 24, 'got ' + G.WEAPONS.length);
check('W1b weapon names unique',
  new Set(G.WEAPONS.map((w) => w.name)).size === 24);
const SPECIALS = new Set(['none', 'crit', 'lifesteal', 'reach', 'pierce', 'thorns']);
check('W1c every weapon has name/atk/tier/kind/valid special',
  G.WEAPONS.every((w) => typeof w.name === 'string' && w.name.length > 0
    && Number.isInteger(w.atk) && w.atk > 0
    && Number.isInteger(w.tier) && w.tier >= 1 && w.tier <= 6
    && typeof w.kind === 'string' && SPECIALS.has(w.special)));
for (let t = 1; t <= 6; t++) {
  const inTier = G.WEAPONS.filter((w) => w.tier === t);
  check('W1d tier ' + t + ' has exactly 4 weapons', inTier.length === 4,
    'got ' + inTier.length);
  check('W1e tierOf matches declared tier for tier ' + t,
    inTier.every((w) => G.tierOf(G.WEAPONS.indexOf(w)) === t));
}
check('W1f atk strictly increases with weapon index',
  G.WEAPONS.every((w, i) => i === 0 || w.atk > G.WEAPONS[i - 1].atk),
  'atk=' + G.WEAPONS.map((w) => w.atk).join(','));
check('W1g tier 1 starts at Rusty Sword atk 4, tier 6 tops at 36',
  G.WEAPONS[0].name === 'Rusty Sword' && G.WEAPONS[0].atk === 4
  && G.WEAPONS[23].atk === 36);
for (const s of ['crit', 'lifesteal', 'reach', 'pierce', 'thorns']) {
  check('W1h special "' + s + '" appears on >= 2 weapons',
    G.WEAPONS.filter((w) => w.special === s).length >= 2,
    'got ' + G.WEAPONS.filter((w) => w.special === s).length);
}

// Time-to-kill sanity vs makeEnemy scaling (skeleton 6+3f, slime 8+3f):
// worst weapon of the floor's unlocked tier kills either in <= 3 hits
// at average damage (atk + 1, from rnd(0,2)).
let ttkBad = [];
for (let f = 1; f <= 25; f++) {
  const tier = G.tierForFloor(f);
  const worst = Math.min(...G.WEAPONS.filter((w) => w.tier === tier).map((w) => w.atk));
  for (const hp of [6 + 3 * f, 8 + 3 * f]) {
    const hits = Math.ceil(hp / (worst + 1));
    if (hits > 3 || hits < 1) ttkBad.push('f' + f + ' hp' + hp + ' worstAtk' + worst + ' hits' + hits);
  }
}
check('W1i worst weapon of floor tier kills skeleton/slime in 1-3 hits, all 25 floors',
  ttkBad.length === 0, ttkBad.slice(0, 3).join('; '));
check('W1j starting weapon (atk 4) kills floor-1 skeleton (9 hp) in 2 hits',
  Math.ceil(9 / (G.WEAPONS[0].atk + 1)) === 2);

// ============ W2: weaponIdxForFloor ============
const EXPECTED_TIER = (f) => (f <= 5 ? 2 : f <= 10 ? 3 : f <= 15 ? 4 : f <= 20 ? 5 : 6);
let tierBad = [];
for (let f = 1; f <= 25; f++) {
  if (G.tierForFloor(f) !== EXPECTED_TIER(f)) tierBad.push('f' + f);
}
check('W2a tierForFloor: 1-5->2, 6-10->3, 11-15->4, 16-20->5, 21-25->6',
  tierBad.length === 0, tierBad.join(','));
G.RNG.setSeed(42);
const picks = [];
for (let f = 1; f <= 25; f++) picks.push(G.weaponIdxForFloor(f));
check('W2b weaponIdxForFloor lands in the floor tier, all 25 floors',
  picks.every((idx, i) => G.tierOf(idx) === EXPECTED_TIER(i + 1)),
  'picks=' + picks.join(','));
G.RNG.setSeed(42);
const picks2 = [];
for (let f = 1; f <= 25; f++) picks2.push(G.weaponIdxForFloor(f));
check('W2c weaponIdxForFloor deterministic: same seed, same 25 picks',
  JSON.stringify(picks) === JSON.stringify(picks2));
check('W2d weaponIdxForFloor picks vary within a tier (not a constant)',
  new Set(picks.slice(0, 5)).size > 1, 'band1-5 picks=' + picks.slice(0, 5).join(','));

// ============ R1: relic table ============
check('R1a 36 relics', G.RELICS.length === 36, 'got ' + G.RELICS.length);
const beneficial = G.RELICS.filter((r) => !r.cursed);
const cursed = G.RELICS.filter((r) => r.cursed);
check('R1b 32 beneficial + 4 cursed',
  beneficial.length === 32 && cursed.length === 4,
  'beneficial=' + beneficial.length + ' cursed=' + cursed.length);
check('R1c relic ids unique', new Set(G.RELICS.map((r) => r.id)).size === 36);
check('R1d relic names unique', new Set(G.RELICS.map((r) => r.name)).size === 36);
check('R1e every relic has id/name/desc/cursed/apply-function',
  G.RELICS.every((r) => typeof r.id === 'string' && r.id.length > 0
    && typeof r.name === 'string' && typeof r.desc === 'string'
    && typeof r.cursed === 'boolean' && typeof r.apply === 'function'));
check('R1f cursed relics clearly labelled (name has "(Cursed)", desc starts "CURSED:")',
  cursed.every((r) => r.name.includes('(Cursed)') && r.desc.startsWith('CURSED:')));
check('R1g getRelic finds each relic by id; unknown id returns null',
  G.RELICS.every((r) => G.getRelic(r.id) === r) && G.getRelic('no-such-relic') === null);
check('R1h every relic effect touches a listed player field (bonusMaxHp/bonusAtk/potionBonus/goldMult/critChance/dodgeChance/lifesteal/thorns)',
  G.RELICS.every((r) => {
    const src = String(r.apply);
    return ['bonusMaxHp', 'bonusAtk', 'potionBonus', 'goldMult',
      'critChance', 'dodgeChance', 'lifesteal', 'thorns', '_gainMaxHp', '_loseMaxHp']
      .some((f) => src.includes(f));
  }));

// ============ R2: every relic's effect is measurable ============
let noEffect = [];
let cursedNoDownside = [];
for (const r of G.RELICS) {
  const p = freshPlayer();
  const before = {};
  for (const f of STAT_FIELDS) before[f] = p[f];
  const res = G.applyRelic(p, r.id);
  const changed = STAT_FIELDS.filter((f) => p[f] !== before[f]);
  if (!res.ok || changed.length === 0 || !p.relics.includes(r.id)) {
    noEffect.push(r.id + ' changed=[' + changed.join(',') + ']');
  }
  if (r.cursed) {
    // A cursed relic must carry a real downside: some field got worse.
    const worse = (p.bonusMaxHp < before.bonusMaxHp)
      || (p.dodgeChance < before.dodgeChance)
      || (p.maxhp < before.maxhp);
    if (!worse) cursedNoDownside.push(r.id);
  }
}
check('R2a every relic (36/36) changes a measurable stat when applied',
  noEffect.length === 0, noEffect.join('; '));
check('R2b every cursed relic (4/4) carries a measurable downside',
  cursedNoDownside.length === 0, cursedNoDownside.join(','));
check('R2c applyRelic on unknown id fails cleanly, adds nothing',
  (() => {
    const p = freshPlayer();
    const res = G.applyRelic(p, 'no-such-relic');
    return res.ok === false && p.relics.length === 0;
  })());
check('R2d applyRelic works on a minimal player (fields defaulted)',
  (() => {
    const p = { hp: 20, maxhp: 20, weaponIdx: 0 };
    const res = G.applyRelic(p, 'whetstone');
    return res.ok === true && p.bonusAtk === 2 && p.relics.length === 1
      && p.goldMult === 1 && p.critChance === 0;
  })());

// ============ R3: relic cap swap ============
check('R3a 9th pickup swaps out the oldest (max 8 carried)',
  (() => {
    const p = freshPlayer();
    const ids = G.RELICS.slice(0, 9).map((r) => r.id);
    let last = null;
    for (const id of ids) last = G.applyRelic(p, id);
    return p.relics.length === 8
      && !p.relics.includes(ids[0])
      && p.relics.includes(ids[8])
      && p.relics[0] === ids[1]
      && last.removed === ids[0];
  })());
check('R3b 8 pickups keep all 8, no swap',
  (() => {
    const p = freshPlayer();
    let last = null;
    for (const r of G.RELICS.slice(0, 8)) last = G.applyRelic(p, r.id);
    return p.relics.length === 8 && last.removed === null;
  })());

// ============ R4: derived-stat helpers ============
check('R4a getPlayerAtk = weapon atk + bonusAtk (+classAtkBonus when set)',
  (() => {
    const p = freshPlayer();
    p.weaponIdx = 10; // Thornbrand atk 15
    if (G.getPlayerAtk(p) !== 15) return false;
    G.applyRelic(p, 'whetstone'); // +2
    if (G.getPlayerAtk(p) !== 17) return false;
    p.classAtkBonus = 2; // WS-2 Knight hook
    return G.getPlayerAtk(p) === 19;
  })());
check('R4b getCritChance: relic + crit-weapon special (+class hook)',
  (() => {
    const p = freshPlayer();
    p.weaponIdx = 1; // Chipped Dagger, crit special
    if (Math.abs(G.getCritChance(p) - 0.10) > 1e-9) return false;
    G.applyRelic(p, 'lucky-coin'); // +0.05
    return Math.abs(G.getCritChance(p) - 0.15) < 1e-9;
  })());
check('R4c getDodgeChance: relic dodge, clamped >= 0 after cursed penalty',
  (() => {
    const p = freshPlayer();
    G.applyRelic(p, 'swift-boots'); // +0.10
    if (Math.abs(G.getDodgeChance(p) - 0.10) > 1e-9) return false;
    const q = freshPlayer();
    G.applyRelic(q, 'greed-idol'); // dodge -0.10
    return G.getDodgeChance(q) === 0 && q.dodgeChance === -0.10;
  })());
check('R4d getLifesteal/getThorns add weapon-special bonuses',
  (() => {
    const p = freshPlayer();
    p.weaponIdx = 6; // Vampire Fang, lifesteal special
    if (Math.abs(G.getLifesteal(p) - 0.15) > 1e-9) return false;
    p.weaponIdx = 2; // Oak Club, thorns special
    return G.getThorns(p) === 2 && G.getLifesteal(p) === 0;
  })());
check('R4e getGoldMult reflects gold relics',
  (() => {
    const p = freshPlayer();
    if (G.getGoldMult(p) !== 1) return false;
    G.applyRelic(p, 'golden-chalice');
    return Math.abs(G.getGoldMult(p) - 1.25) < 1e-9;
  })());
check('R4f helpers accept no arg (use global player) after a real resetRun',
  (() => {
    G.RNG.setSeed(7);
    G.resetRun();
    // Phase 3: the default Knight adds +2 class attack, so getPlayerAtk
    // is weapon atk + classAtkBonus (0 relics, Rusty Sword, no crit).
    return G.getPlayerAtk() === G.WEAPONS[G.player.weaponIdx].atk + (G.player.classAtkBonus || 0)
      && G.getCritChance() === (G.WEAPONS[G.player.weaponIdx].special === 'crit' ? 0.10 : 0)
      && G.getDodgeChance() === 0;
  })());

// ============ D1: seeded determinism (same seed + actions = same state) ============
function snapshot(G2) {
  return JSON.stringify({
    floor: G2.floorNum, turns: G2.turnCount, state: G2.gameState,
    player: {
      x: G2.player.x, y: G2.player.y, hp: G2.player.hp, maxhp: G2.player.maxhp,
      potions: G2.player.potions, weaponIdx: G2.player.weaponIdx,
      // player.relics exists only once the state.js patch is applied;
      // until then the field is absent — tolerate it here.
      relics: [...(G2.player.relics || [])],
    },
    gold: G2.gold, kills: G2.kills,
    enemies: [...G2.enemies].sort((a, b) => (a.type + a.x + ',' + a.y < b.type + b.x + ',' + b.y ? -1 : 1))
      .map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp })),
    items: [...G2.items].sort((a, b) => (a.kind + a.x + ',' + a.y < b.kind + b.x + ',' + b.y ? -1 : 1))
      .map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx || 0, amt: i.amt || 0 })),
  });
}
function drive(G2, steps) {
  for (let s = 1; s <= steps; s++) {
    if (G2.gameState !== 'playing') break;
    if (G2.player.hp < 20 && G2.player.potions > 0) {
      G2.dispatchAction('drink');
    } else {
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const nx = G2.player.x + dx, ny = G2.player.y + dy;
        if (G2.isFloor(nx, ny)) { G2.dispatchAction('move', { dx, dy }); break; }
      }
    }
  }
  return snapshot(G2);
}
function seededRun(seed) {
  const G2 = boot(script);
  G2.dispatchAction('start');
  G2.RNG.setSeed(seed);
  G2.genFloor();
  return drive(G2, 100);
}
check('D1a same seed + same 100 actions = identical state (seed 1234567)',
  seededRun(1234567) === seededRun(1234567));
check('D1b same seed + same 100 actions = identical state (seed 987654321)',
  seededRun(987654321) === seededRun(987654321));
check('D1c different seeds diverge (sanity: determinism is seed-sensitive)',
  seededRun(111) !== seededRun(222));

// ============ P1: patch-spec anchors present (coordinator can apply) ============
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const anchors = [
  ['config.js drops WEAPONS table', 'src/core/config.js', 'var WEAPONS = ['],
  ['combat.js playerAttack damage line', 'src/combat/combat.js', 'var dmg = WEAPONS[player.weaponIdx].atk + rnd(0,2);'],
  ['combat.js enemyDamagePlayer signature', 'src/combat/combat.js', 'function enemyDamagePlayer(e, dmg, label){'],
  ['combat.js enemyDamagePlayer hp line', 'src/combat/combat.js', 'player.hp -= dmg; player.flash = 1;'],
  ['turn-engine.js weapon pickup line', 'src/core/turn-engine.js', 'if(it.kind === "weapon")'],
  ['turn-engine.js gold pickup line', 'src/core/turn-engine.js', 'if(it.kind === "gold")'],
  ['turn-engine.js potion heal line', 'src/core/turn-engine.js', 'var heal = 16;'],
  ['turn-engine.js pickup block anchor', 'src/core/turn-engine.js', 'if(it){'],
  ['state.js resetRun player literal', 'src/core/state.js', 'player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0 };'],
  ['generation.js weapon-due line', 'src/dungeon/generation.js', 'genWeaponDueIdx = player.weaponIdx+1;'],
  ['generation.js weapon item line', 'src/dungeon/generation.js', 'idx:player.weaponIdx+1'],
];
for (const [name, rel, anchor] of anchors) {
  check('P1 anchor present: ' + name, readSrc(rel).includes(anchor));
}

console.log('\nWS-4: ' + passCount + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — ' + failures.join(', ') : ' — ALL WS-4 CHECKS PASS'));
process.exit(failures.length ? 1 : 0);

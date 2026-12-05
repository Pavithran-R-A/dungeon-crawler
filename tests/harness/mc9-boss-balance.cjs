'use strict';
// THE MOSSY CRYPT — MC-9 Boss Balance Diagnosis (Phase 8 recovery, §4.4).
//
// DIAGNOSE ONLY. No balance constants and no game code are changed by
// this workstream; the retune worker implements fixes from the report
// (docs: ~/workspace/dungeon-crawler-release-mission/MC9_BOSS_BALANCE.md).
//
// Base: mc-phase8-ws6 HEAD 6799f06. Worktree branch: ws-mc9-boss.
// Driver: Node `vm` harness, same stub-DOM shape as mc-phase8-ws5.cjs.
// All combat goes through the real game code (enemyTurn, playerAttack,
// dispatchAction, drinkPotion, useBomb/useBandage/useSmoke) — no
// in-memory patches, no simulated combat.
//
// Parts (reported as SEPARATE tables, never merged):
//   (A) Telegraph avoidability, computed live from the boss table:
//       from d=1 (melee) and d=2 (ranged) a hero gets exactly ONE
//       orthogonal move between the telegraph and the strike, so the
//       max reachable distance is d+1. A special is dodgeable by
//       movement iff specialRange < d+1. Smoke buys one extra move.
//   (B) Arena duels: every boss x every difficulty x all 4 classes x
//       3 loadouts (UNDER / EXPECTED / STRONG, derived in §0 below
//       from the progression/economy code + WS-3 whole-run evidence)
//       x 3 avoidance policies (STAND / DODGE / KITE). The hero starts
//       at FULL HP in an open all-floor room, no adds, no traps — so
//       these rates are an UPPER BOUND on real-run boss performance.
//   (C) Layout probe: 200 generated boss floors per boss floor — boss
//       room size (recovered by centre-candidate rectangle search, see
//       bossRoomBlob()), max in-room escape distance vs specialRange,
//       adds and traps near the boss.
//   (D) Real-floor spot check: the genuine generated boss floor
//       (adds + room + traps), EXPECTED loadout, DODGE policy.
//
// Usage: node tests/harness/mc9-boss-balance.cjs [--quick]
//   --quick runs a smoke subset (2 seeds/cell, 10 layout seeds).
// Exits 0 iff every attempt executed without an exception and every
// outcome is a valid state. No balance assertions: this is diagnosis.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const QUICK = process.argv.indexOf('--quick') !== -1;

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { gameScript } = require('./load-game.cjs');
const script = gameScript();

// ---------- stub DOM (same shape as mc-phase8-ws5.cjs) ----------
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
  vm.runInContext(script, sandbox, { filename: 'mc9-boss-balance' });
  return sandbox;
}

// ---------- boss table (read live from the game) ----------
const BOSS_FLOORS = [5, 10, 15, 20, 25];
const BOSS_NAMES = { 5: 'The Bone King', 10: 'The Drowned Duchess', 15: 'The Ember Matriarch', 20: 'The Spore Mother', 25: 'The Crypt Sovereign' };
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];

function bossSpecial(G, boss) {
  if (boss.type === 'king' || !boss.specialCycle) return { name: 'BONE SHATTER', cycle: 4, range: 1, bonus: 4 };
  return { name: boss.specialName, cycle: boss.specialCycle, range: boss.specialRange, bonus: boss.specialBonus };
}
function makeBossForFloor(G, floor) {
  let b;
  if (floor === 5) b = G.makeEnemy('king', 12, 10);
  else b = G.makeBoss(floor, 12, 10);
  return G.applyDifficultyToEnemy(b);
}
function weaponIdxByName(G, name) {
  for (let i = 0; i < G.WEAPONS.length; i++) if (G.WEAPONS[i].name === name) return i;
  throw new Error('unknown weapon: ' + name);
}

// ============================================================
// §0 LOADOUT DERIVATION (see MC9_BOSS_BALANCE.md §2 for the full
// reasoning; every number below traces to code or WS-3 evidence).
//
// Weapon tiers (equipment.js): tierForFloor unlocks tier 2 on floors
// 1-5, tier 3 on 6-10, tier 4 on 11-15, tier 5 on 16-20, tier 6 on
// 21-25; genFloorAttempt places ONE due weapon per non-boss floor,
// clamped strictly above the current weapon (monotonic). A competent
// player who picks up due weapons therefore arrives at each boss with
// the unlocked tier. EXPECTED = low-mid of the unlocked tier (a
// typical run misses some pickups); UNDER = low-mid of the PREVIOUS
// tier (starting tier at floor 5); STRONG = top of the unlocked tier.
// Specials were chosen to be ~neutral in a solo duel (pierce needs a
// second adjacent enemy; thorns/crit/lifesteal are noted where used).
//
// Relics: elites are 1-2/floor from floor 3 (features.js placeElites,
// 50/50 one or two), each elite kill grants a relic (grantRelic);
// vaults/shrines/merchant add more. WS-3 skilled runs that reached a
// boss floor carried a median 4 relics at floor 5 and 8 (the carry
// cap) at floor 10. EXPECTED relic counts follow that: 4 / 6 / 7 / 8 /
// 8. UNDER = 1 (+8 HP only). STRONG = 8 synergistic relics.
// Relic bonuses are permanent even after the 8-carry cap retires the
// oldest, so the EXPECTED sets (which use only the carried set, no
// retired-bonus accumulation) are conservative for floors 15+.
//
// Potions: 1-2 placed per floor + 40% kill drops (combat.js R-2) +
// merchant stock (floors 3/8/13/18/23). WS-3 skilled bots arrive at
// bosses with a median 0 potions left (they drink at <=30% maxhp
// through 5 floors of fighting) — a human who nurses potions arrives
// with more. EXPECTED = 2 potions (between the bot-observed 0 and a
// stockpiled 4); UNDER = 1; STRONG = 4. Potion heals 16 + potionBonus.
// Consumables: a fresh run starts bomb 1 / bandage 1 / smoke 0
// (state.js resetRun); consumable loot spawns on floors (features.js
// spawnConsumableLoot). EXPECTED = bomb 1 / bandage 1 / smoke 1.
// Hero starts every duel at FULL HP — generous (a real run arrives
// chipped), so arena rates are an UPPER BOUND on real-run rates.
// ============================================================
const LOADOUTS = {
  // floor: { weapon, relics[], potions, bomb, bandage, smoke }
  // NOTE (addendum): UNDER floor 5's table weapon ("Rusty Sword") is
  // overridden in applyLoadout() by the class starting weapon
  // (Knight Rusty Sword / Rogue Chipped Dagger / Acolyte Oak Club /
  // Ranger Hunter's Bow). The table entry is kept as the Knight value.
  UNDER: {
    5:  { weapon: "Rusty Sword",    relics: ["heart-vessel"], potions: 1, bomb: 1, bandage: 1, smoke: 0 },
    10: { weapon: "Knight's Blade", relics: ["heart-vessel"], potions: 1, bomb: 1, bandage: 1, smoke: 0 },
    15: { weapon: "Kingsbane",      relics: ["heart-vessel"], potions: 1, bomb: 1, bandage: 1, smoke: 0 },
    20: { weapon: "Doomhammer",    relics: ["heart-vessel"], potions: 1, bomb: 1, bandage: 1, smoke: 0 },
    25: { weapon: "Hexed Halberd", relics: ["heart-vessel"], potions: 1, bomb: 1, bandage: 1, smoke: 0 },
  },
  EXPECTED: {
    5:  { weapon: "Knight's Blade", relics: ["heart-vessel", "whetstone", "swift-boots", "lucky-coin"], potions: 2, bomb: 1, bandage: 1, smoke: 1 },
    10: { weapon: "Kingsbane",      relics: ["heart-vessel", "bears-endurance", "whetstone", "sharp-edge", "swift-boots", "lucky-coin"], potions: 2, bomb: 1, bandage: 1, smoke: 1 },
    15: { weapon: "Doomhammer",    relics: ["heart-vessel", "bears-endurance", "whetstone", "sharp-edge", "vampiric-fang", "swift-boots", "lucky-coin"], potions: 2, bomb: 1, bandage: 1, smoke: 1 },
    20: { weapon: "Hexed Halberd", relics: ["heart-vessel", "bears-endurance", "mossy-heart", "whetstone", "sharp-edge", "vampiric-fang", "swift-boots", "lucky-coin"], potions: 2, bomb: 1, bandage: 1, smoke: 1 },
    25: { weapon: "Bone King's Bane", relics: ["heart-vessel", "bears-endurance", "mossy-heart", "whetstone", "sharp-edge", "giants-belt", "vampiric-fang", "swift-boots"], potions: 2, bomb: 1, bandage: 1, smoke: 1 },
  },
  STRONG: {
    5:  { weapon: "Rune Sword",      relics: ["heart-vessel", "bears-endurance", "whetstone", "sharp-edge", "vampiric-fang", "leech-charm", "swift-boots", "phantom-cloak"], potions: 4, bomb: 3, bandage: 2, smoke: 2 },
    10: { weapon: "Grave Mace",     relics: ["heart-vessel", "bears-endurance", "whetstone", "sharp-edge", "giants-belt", "vampiric-fang", "leech-charm", "phantom-cloak"], potions: 4, bomb: 3, bandage: 2, smoke: 2 },
    15: { weapon: "Storm Reaper",   relics: ["ember-heart", "bears-endurance", "whetstone", "sharp-edge", "giants-belt", "vampiric-fang", "leech-charm", "phantom-cloak"], potions: 4, bomb: 3, bandage: 2, smoke: 2 },
    20: { weapon: "Soulrender",     relics: ["ember-heart", "bears-endurance", "titan-grip", "sharp-edge", "giants-belt", "crimson-thirst", "leech-charm", "phantom-cloak"], potions: 4, bomb: 3, bandage: 2, smoke: 2 },
    25: { weapon: "Eternal Kingsbane", relics: ["ember-heart", "bears-endurance", "titan-grip", "sharp-edge", "giants-belt", "crimson-thirst", "soul-siphon", "shadow-veil"], potions: 4, bomb: 3, bandage: 2, smoke: 2 },
  },
};

function applyLoadout(G, floor, loadoutName, classId) {
  const L = LOADOUTS[loadoutName][floor];
  // UNDER floor 5 = the class starting weapon (model §2.3), NOT Rusty
  // Sword for every class: Knight Rusty Sword 4, Rogue Chipped Dagger
  // 5 (crit), Acolyte Oak Club 6 (thorns), Ranger Hunter's Bow 9
  // (reach). Resolved live from classStartingWeapon() so the names
  // are code-true, not transcribed. (Addendum fix: the full run used
  // Rusty Sword for all classes here and understated Rogue/Acolyte/
  // Ranger — see MC9_STEP0B_BOSS_TRIALS.md §0.1.)
  let weaponName = L.weapon;
  if (loadoutName === 'UNDER' && floor === 5) {
    weaponName = G.WEAPONS[G.classStartingWeapon(classId)].name;
  }
  G.player.weaponIdx = weaponIdxByName(G, weaponName);
  // HP relics first (they raise maxhp and hp together), then the rest.
  for (const id of L.relics) {
    const r = G.applyRelic(G.player, id);
    if (!r.ok) throw new Error('applyRelic failed: ' + id + ' (' + r.reason + ')');
  }
  G.player.hp = G.player.maxhp; // full HP at fight start (generous; see §0)
  G.player.potions = L.potions;
  G.player.consumables = { bomb: L.bomb, bandage: L.bandage, smoke: L.smoke };
  return L;
}

function loadoutSummary(G, floor, loadoutName, classId) {
  const L = LOADOUTS[loadoutName][floor];
  const weaponName = (loadoutName === 'UNDER' && floor === 5)
    ? G.WEAPONS[G.classStartingWeapon(classId)].name : L.weapon;
  return {
    weapon: weaponName, weaponAtk: G.WEAPONS[G.player.weaponIdx].atk,
    playerAtk: G.getPlayerAtk(), maxhp: G.player.maxhp,
    crit: +G.getCritChance().toFixed(2), dodge: +G.getDodgeChance().toFixed(2),
    lifesteal: +G.getLifesteal().toFixed(2), thorns: G.getThorns(),
    potionHeal: 16 + (G.player.potionBonus || 0),
    relics: L.relics.slice(), potions: L.potions,
    consumables: { bomb: L.bomb, bandage: L.bandage, smoke: L.smoke },
  };
}

// ---------- arena ----------
function arena(G, diff, seed, floor, classId, loadoutName) {
  G.setDifficulty(diff);
  G.resetRun(classId, seed);
  G.RNG.setSeed(seed);
  G.floorNum = floor;
  G.grid = [];
  for (let y = 0; y < G.ROWS; y++) {
    G.grid.push([]);
    for (let x = 0; x < G.COLS; x++) G.grid[y].push(G.TILE_FLOOR);
  }
  const boss = makeBossForFloor(G, floor);
  G.enemies = [boss];
  G.items = [];
  G.stairs = null;
  G.traps = [];
  G.player.x = 11; G.player.y = 10;
  G.gameState = 'playing';
  G.turnCount = 0;
  applyLoadout(G, floor, loadoutName, classId);
  return boss;
}

// ---------- shared bot helpers ----------
function bfsStep(G, tx, ty) {
  const sx = G.player.x, sy = G.player.y;
  if (sx === tx && sy === ty) return null;
  const startK = sx + ',' + sy;
  const parent = {};
  parent[startK] = null;
  const q = [[sx, sy]];
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  let found = false;
  while (q.length && !found) {
    const cur = q.shift();
    for (let d = 0; d < 4; d++) {
      const nx = cur[0] + DIRS[d][0], ny = cur[1] + DIRS[d][1];
      const k = nx + ',' + ny;
      if (parent[k] !== undefined || !G.isFloor(nx, ny)) continue;
      parent[k] = cur[0] + ',' + cur[1];
      if (nx === tx && ny === ty) { found = true; break; }
      q.push([nx, ny]);
    }
  }
  const targetK = tx + ',' + ty;
  if (parent[targetK] === undefined) return null;
  let curK = targetK;
  while (parent[curK] !== startK) curK = parent[curK];
  const parts = curK.split(',');
  return [parseInt(parts[0], 10) - sx, parseInt(parts[1], 10) - sy];
}

// Best orthogonal step from the hero's tile by Manhattan distance to
// the boss (maximise to flee, minimise to close). Returns [dx,dy] or
// null when no floor step exists. Never steps onto the boss tile.
function stepByDist(G, boss, maximise) {
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let best = null, bestD = maximise ? -1 : 1e9;
  for (const d of DIRS) {
    const nx = G.player.x + d[0], ny = G.player.y + d[1];
    if (!G.isFloor(nx, ny) || G.enemyAt(nx, ny)) continue;
    const dd = G.dist(nx, ny, boss.x, boss.y);
    if ((maximise && dd > bestD) || (!maximise && dd < bestD)) { bestD = dd; best = d; }
  }
  return best;
}

function encounterDeathCause(G) {
  const tail = (G.messages || []).join(' | ');
  if (/BONE SHATTER|TIDAL SURGE|EMBER NOVA|SPORE BURST|GRAVE CALL/.test(tail)) return 'boss special';
  if (/Spikes shoot up|poison dart hisses|dart trap fires/.test(tail)) return 'trap';
  if (/spits acid|shoots you|hurls a fireball|spores choke/.test(tail)) return 'ranged enemy';
  if (/hits you for|slams you for/.test(tail)) return 'boss melee';
  if (/explodes for 4/.test(tail)) return 'exploder blast';
  return 'other';
}

// One duel. Policies (all orthogonal moves only — real input):
//   STAND: WS-5 sane-targeting bot (attack adjacent, drink at low HP).
//     Never steps away from a telegraph: the stand-and-fight baseline.
//   DODGE: the counterplay the game teaches ("Get out of range!") —
//     when the boss telegraph is set, step to maximise distance.
//   KITE: rhythm play — the bot knows the fixed special cycle and the
//     coming enemyTurn's turnCount, so on the turn BEFORE a cycle turn
//     it stays out of specialRange instead of closing to attack.
//     This is the strongest legitimate counterplay available.
// Shared: drink at hp <= 30% maxhp (bandage if dry and <= 30%),
// bomb when adjacent and it kills (boss hp <= 8).
function duel(G, diff, seed, floor, classId, loadoutName, policy, smokeOverride) {
  const boss = arena(G, diff, seed, floor, classId, loadoutName);
  // Addendum Gap 2: grant N smokes for a SMOKE trial on a loadout
  // that stocks none (stock UNDER carries 0). Applied after arena()
  // so the smokesUsed accounting below sees the granted count.
  if (typeof smokeOverride === 'number') G.player.consumables.smoke = smokeOverride;
  const sp = bossSpecial(G, boss);
  const bossHp = boss.hp, bossAtk = boss.atk;
  const floorAtStart = G.floorNum;
  const dealt0 = G.runStats.damageDealt, taken0 = G.runStats.damageTaken;
  const drunk0 = G.totalPotionsDrunk;
  const bombs0 = (G.player.consumables || {}).bomb || 0;
  const band0 = (G.player.consumables || {}).bandage || 0;
  const smoke0 = (G.player.consumables || {}).smoke || 0;
  const slain0 = G.runStats.bossesSlain;
  const CAP = policy === 'KITE' ? 300 : 200;
  let turns = 0, teleStruck = 0, teleDodged = 0, teleKilled = 0;
  let bossSlainFlag = false;
  for (let t = 0; t < CAP; t++) {
    if (G.gameState !== 'playing') break;
    if (G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0) { bossSlainFlag = true; break; }
    turns++;
    const teleSet = !!boss.telegraph;
    const d = G.dist(boss.x, boss.y, G.player.x, G.player.y);
    const lowHp = G.player.hp <= Math.max(1, Math.floor(G.player.maxhp * 0.3));
    let acted = false;
    // justSmoked: a successful smoke skips the boss's next enemyTurn
    // entirely, so no strike/fizzle can resolve on this iteration —
    // the telegraph-resolution accounting below must be skipped for
    // this iteration or the telegraph WARNING line ("BONE SHATTER is
    // coming!", still in the 4-message tail) would false-count as a
    // strike. The resolution is counted on the following turn, when
    // the strike/fizzle actually happens (telegraph still set).
    let justSmoked = false;
    // Healing first (a potion/bandage spends the turn; the strike, if
    // telegraphed, still lands — healing never dodges a special).
    if (lowHp && G.player.potions > 0) { G.dispatchAction('drink'); acted = true; }
    else if (lowHp && G.player.potions === 0 && (G.player.consumables.bandage | 0) > 0) { G.dispatchAction('bandage'); acted = true; }
    else if (policy === 'KITE' && !teleSet && ((G.turnCount + 1) % sp.cycle === 0) && d <= sp.range) {
      // The coming enemyTurn is a cycle turn: do NOT end it in range.
      const step = stepByDist(G, boss, true);
      if (step) { G.dispatchAction('move', { dx: step[0], dy: step[1] }); acted = true; }
    }
    else if (policy === 'KITE' && !teleSet && ((G.turnCount + 1) % sp.cycle === 0) && d > sp.range) {
      // Already out of range for the coming cycle turn: hold ground
      // (lateral step that keeps d > range; never close to attack).
      const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let hold = null;
      for (const dd of DIRS) {
        const nx = G.player.x + dd[0], ny = G.player.y + dd[1];
        if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && G.dist(nx, ny, boss.x, boss.y) > sp.range) { hold = dd; break; }
      }
      if (hold) { G.dispatchAction('move', { dx: hold[0], dy: hold[1] }); acted = true; }
    }
    else if (policy === 'SMOKE' && teleSet) {
      // Smoke as a dodge aid (addendum Gap 2): on a telegraph turn,
      // if the hero holds a smoke, spend it — useSmoke() skips the
      // boss's next enemyTurn with the telegraph STILL set — then
      // step away on the following turn. useSmoke() only fires
      // against an alerted enemy at d=1 and consumes no turn when it
      // cannot fire, so a failed smoke falls through to the plain
      // step-away in the same iteration. After the smoke is spent,
      // later telegraphs behave exactly like DODGE.
      let smoked = false;
      if ((G.player.consumables.smoke | 0) > 0) {
        const before = G.player.consumables.smoke;
        G.dispatchAction('smoke');
        smoked = G.player.consumables.smoke < before;
      }
      if (smoked) justSmoked = true;
      if (!smoked) {
        const step = stepByDist(G, boss, true);
        if (step) { G.dispatchAction('move', { dx: step[0], dy: step[1] }); }
      }
      acted = true;
    }
    else if ((policy === 'DODGE' || policy === 'KITE') && teleSet) {
      // Telegraph live: one move to get out of range (max distance).
      const step = stepByDist(G, boss, true);
      if (step) { G.dispatchAction('move', { dx: step[0], dy: step[1] }); acted = true; }
    }
    if (!acted) {
      if (d === 1 && boss.hp <= 8 && (G.player.consumables.bomb | 0) > 0) {
        G.dispatchAction('bomb');
      } else if (d === 1) {
        G.dispatchAction('move', { dx: Math.sign(boss.x - G.player.x), dy: Math.sign(boss.y - G.player.y) });
      } else if (d === 2 && (G.classAttackRange(G.player.classId) >= 2 || G.WEAPONS[G.player.weaponIdx].special === 'reach')) {
        // Ranger / reach weapon: shoot from 2 tiles via the EXPLICIT
        // attack input (MC-078: a move input steps, it never shoots).
        G.dispatchAction('attack', { dx: Math.sign(boss.x - G.player.x), dy: Math.sign(boss.y - G.player.y) });
      } else {
        const step = bfsStep(G, boss.x, boss.y);
        if (step) G.dispatchAction('move', { dx: step[0], dy: step[1] });
        else break;
      }
    }
    // Telegraph resolution accounting: if a telegraph was set when the
    // hero acted, this enemyTurn either struck (special name in the
    // log), fizzled (fizzle line), or the boss died first. Skipped on
    // a successful-smoke turn (justSmoked): no enemyTurn ran, so
    // nothing resolved — counting here would false-positive on the
    // telegraph warning line still in the 4-message tail.
    if (teleSet && !justSmoked) {
      if (G.enemies.indexOf(boss) === -1) { teleKilled++; }
      else {
        const tail = (G.messages || []).join(' | ');
        if (/fizzles/.test(tail)) teleDodged++;
        else if (new RegExp(sp.name).test(tail)) teleStruck++;
        else if (!boss.telegraph) teleStruck++; // strike landed, log scrolled (count conservatively as struck)
      }
    }
    if (G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0) { bossSlainFlag = true; break; }
  }
  if (!bossSlainFlag && (G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0)) bossSlainFlag = true;
  let outcome;
  if (bossSlainFlag) outcome = (G.gameState === 'dead') ? 'slainThenDied' : 'bossSlain';
  else if (G.gameState === 'dead') outcome = 'dead';
  else if (G.gameState === 'won') outcome = 'bossSlain';
  else outcome = 'stalled';
  return {
    seed, diff, floor, class: classId, loadout: loadoutName, policy, outcome, turns,
    bossHp, bossAtk, special: sp.name, cycle: sp.cycle, range: sp.range, bonus: sp.bonus,
    heroHpEnd: G.player.hp, bossHpEnd: G.enemies.indexOf(boss) === -1 ? 0 : boss.hp,
    damageDealt: G.runStats.damageDealt - dealt0,
    damageTaken: G.runStats.damageTaken - taken0,
    potionsUsed: G.totalPotionsDrunk - drunk0,
    bombsUsed: bombs0 - ((G.player.consumables || {}).bomb || 0),
    bandagesUsed: band0 - ((G.player.consumables || {}).bandage || 0),
    smokesUsed: smoke0 - ((G.player.consumables || {}).smoke || 0),
    smokeStart: smoke0,
    teleStruck, teleDodged, teleKilled,
    cause: (outcome === 'dead' || outcome === 'slainThenDied') ? encounterDeathCause(G) : null,
    floorsReached: G.floorNum,
  };
}

// ============================================================
// ADDENDUM MODE (--addendum): Wave 2 Step 0(b) gap-closers.
// Runs ONLY the gap cells and exits before Parts A-D, so the
// full-run path (6,000 duels) is never re-executed from here.
//   Gap 1: King/UNDER with the corrected class starting weapons
//     (applyLoadout fix above): 3 diffs x 4 classes x STAND/DODGE,
//     10 seeds/cell — the same seed counts as the full run's UNDER
//     cells, so the numbers compare seed-for-seed.
//   Gap 2: SMOKE policy on EXPECTED: 5 bosses x 3 diffs x 4
//     classes, 20 seeds/cell (same as STAND/DODGE on EXPECTED);
//     plus SMOKE on UNDER floor 5 (Bone King only), 10 seeds/cell,
//     with 1 smoke granted (stock UNDER carries 0 smokes, so the
//     policy could never fire there; the variant is labelled
//     UNDER+smoke1 in the output and must not be quoted as UNDER).
// Writes mc9-boss-balance-addendum-results.json next to the full
// results file. The full-run results JSON is never overwritten.
// ============================================================
const ADDENDUM = process.argv.indexOf('--addendum') !== -1;
if (ADDENDUM) {
  const ADD_SEEDS_EXP = QUICK ? [1, 2] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const ADD_SEEDS_OTHER = QUICK ? [1, 2] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const addCells = [];
  const addSummaries = {};
  let addErrors = 0, addInvalid = 0;
  function runAddCell(G, floor, diff, cls, loadoutName, policy, seeds, smokeOverride) {
    const runs = [];
    for (const seed of seeds) {
      try {
        const r = duel(G, diff, seed, floor, cls, loadoutName, policy, smokeOverride);
        if (['bossSlain', 'slainThenDied', 'dead', 'stalled'].indexOf(r.outcome) === -1
          || r.damageTaken < 0 || r.damageDealt < 0 || r.potionsUsed < 0) addInvalid++;
        runs.push(r);
      } catch (e) {
        addErrors++;
        runs.push({ seed, diff, floor, class: cls, loadout: loadoutName, policy, outcome: 'ERROR',
          turns: 0, damageDealt: 0, damageTaken: 0, potionsUsed: 0, cause: String(e && e.message ? e.message : e) });
      }
    }
    const mean = (f) => runs.reduce((a, r) => a + (f(r) || 0), 0) / runs.length;
    const causes = {};
    runs.filter((r) => r.outcome === 'dead' || r.outcome === 'slainThenDied').forEach((r) => { causes[r.cause] = (causes[r.cause] || 0) + 1; });
    const cell = { floor, name: BOSS_NAMES[floor], diff, class: cls, loadout: loadoutName, policy,
      smokeOverride: (typeof smokeOverride === 'number' ? smokeOverride : null), runs,
      n: runs.length, slain: runs.filter((r) => r.outcome === 'bossSlain').length,
      slainThenDied: runs.filter((r) => r.outcome === 'slainThenDied').length,
      dead: runs.filter((r) => r.outcome === 'dead').length,
      stalled: runs.filter((r) => r.outcome === 'stalled').length,
      meanTurns: mean((r) => r.turns), meanTaken: mean((r) => r.damageTaken),
      meanDealt: mean((r) => r.damageDealt), meanPotions: mean((r) => r.potionsUsed),
      meanBombs: mean((r) => r.bombsUsed || 0), meanSmokes: mean((r) => r.smokesUsed || 0),
      teleStruck: runs.reduce((a, r) => a + (r.teleStruck || 0), 0),
      teleDodged: runs.reduce((a, r) => a + (r.teleDodged || 0), 0),
      teleKilled: runs.reduce((a, r) => a + (r.teleKilled || 0), 0),
      causes };
    addCells.push(cell);
    console.log('ADD-CELL | ' + BOSS_NAMES[floor] + ' / ' + diff + ' / ' + cls + ' / ' + loadoutName
      + (typeof smokeOverride === 'number' ? '+smoke' + smokeOverride : '') + ' / ' + policy
      + ' | W ' + cell.slain + '/' + cell.n + ' sD ' + cell.slainThenDied + ' D ' + cell.dead + ' S ' + cell.stalled
      + ' | tele struck ' + cell.teleStruck + ' dodged ' + cell.teleDodged
      + ' | smokes used ' + runs.reduce((a, r) => a + (r.smokesUsed || 0), 0)
      + ' | ' + runs.map((r) => (r.outcome === 'bossSlain' ? 'W' : r.outcome === 'slainThenDied' ? 'w' : r.outcome === 'dead' ? 'D' : r.outcome === 'stalled' ? 'S' : 'E')).join(''));
    return cell;
  }
  {
    const G = boot();
    // Gap 1 — corrected UNDER floor-5 weapons, Bone King only.
    for (const diff of DIFFS) {
      for (const cls of CLASSES) {
        if (!addSummaries['5/' + cls + '/UNDER']) {
          arena(G, diff, 1, 5, cls, 'UNDER');
          addSummaries['5/' + cls + '/UNDER'] = loadoutSummary(G, 5, 'UNDER', cls);
        }
        for (const policy of ['STAND', 'DODGE']) {
          runAddCell(G, 5, diff, cls, 'UNDER', policy, ADD_SEEDS_OTHER);
        }
      }
    }
    // Gap 2 — SMOKE policy, EXPECTED loadout, all bosses.
    for (const floor of BOSS_FLOORS) {
      for (const diff of DIFFS) {
        for (const cls of CLASSES) {
          if (!addSummaries[floor + '/' + cls + '/EXPECTED']) {
            arena(G, diff, 1, floor, cls, 'EXPECTED');
            addSummaries[floor + '/' + cls + '/EXPECTED'] = loadoutSummary(G, floor, 'EXPECTED', cls);
          }
          runAddCell(G, floor, diff, cls, 'EXPECTED', 'SMOKE', ADD_SEEDS_EXP);
        }
      }
    }
    // Gap 2 — SMOKE policy, UNDER floor 5 (Bone King), 1 smoke granted.
    for (const diff of DIFFS) {
      for (const cls of CLASSES) {
        runAddCell(G, 5, diff, cls, 'UNDER', 'SMOKE', ADD_SEEDS_OTHER, 1);
      }
    }
  }
  check('ADD: all gap cells executed', addCells.length === 96,
    'cells=' + addCells.length + ' attempts=' + addCells.reduce((a, c) => a + c.n, 0));
  check('ADD: no gap attempt threw an exception', addErrors === 0, 'errors=' + addErrors);
  check('ADD: every gap duel ended in a valid state', addInvalid === 0, 'invalid=' + addInvalid);
  check('ADD: corrected UNDER floor-5 weapons are the class starting weapons',
    addSummaries['5/knight/UNDER'].weapon === 'Rusty Sword'
    && addSummaries['5/rogue/UNDER'].weapon === 'Chipped Dagger'
    && addSummaries['5/acolyte/UNDER'].weapon === 'Oak Club'
    && addSummaries['5/ranger/UNDER'].weapon === "Hunter's Bow",
    JSON.stringify({ knight: addSummaries['5/knight/UNDER'].weapon, rogue: addSummaries['5/rogue/UNDER'].weapon,
      acolyte: addSummaries['5/acolyte/UNDER'].weapon, ranger: addSummaries['5/ranger/UNDER'].weapon }));
  const addOutFile = path.join(__dirname, 'mc9-boss-balance-addendum-results.json');
  fs.writeFileSync(addOutFile, JSON.stringify({
    meta: { base: 'mc-phase8-ws6 6799f06', branch: 'ws-mc9-boss', quick: QUICK,
      date: new Date().toISOString(),
      note: 'Gap-closer addendum to mc9-boss-balance-results.json (commit f1a6eb3). Gap 1 re-runs King/UNDER with class starting weapons; Gap 2 adds the SMOKE policy. UNDER+smoke1 cells grant 1 smoke to stock UNDER (which carries 0); do not quote them as UNDER.' },
    loadoutSummaries: addSummaries,
    addendumCells: addCells,
  }, null, 2));
  console.log('\nAddendum results written: ' + addOutFile);
  console.log('\nmc9-boss-balance --addendum: ' + passes + ' PASS, ' + failures.length + ' FAIL');
  if (failures.length) {
    console.log('FAILURES:\n- ' + failures.join('\n- '));
    process.exit(1);
  }
  process.exit(0);
}

// ============================================================
// (A) TELEGRAPH AVOIDABILITY — computed live from the boss table
// ============================================================
// Mechanics (combat.js enemyTurn, boss branch): on a cycle turn
// (turnCount % specialCycle === 0) with the hero within specialRange
// the boss TELEGRAPHS (0 damage). On the FOLLOWING enemy turn the
// special strikes iff the hero is still within specialRange. The hero
// gets exactly ONE action between telegraph and strike, and moves are
// orthogonal (Manhattan dist), so from distance d the hero can reach
// at most d+1. The special is movement-dodgeable iff range < d+1.
// Smoke (features.js useSmoke) skips the boss's next enemyTurn only
// (smokeUntil = turnCount+1; the telegraph STAYS set), buying exactly
// one extra hero move — so with smoke the hero reaches at most d+2.
console.log('\n=== (A) TELEGRAPH AVOIDABILITY (live from BOSS_TABLE + makeBoss) ===');
console.log('One hero action sits between telegraph and strike; orthogonal moves change Manhattan d by at most 1.');
console.log('Smoke skips one enemyTurn with the telegraph still set: one extra move (max d+2 from the telegraph tile).');
const avoidRows = [];
{
  const G = boot();
  for (const floor of BOSS_FLOORS) {
    for (const diff of ['wanderer']) {
      G.setDifficulty(diff);
      const boss = makeBossForFloor(G, floor);
      const sp = bossSpecial(G, boss);
      const fromMelee = sp.range < 2;      // d=1 -> max d=2
      const fromRanged = sp.range < 3;     // d=2 -> max d=3
      const fromMeleeSmoke = sp.range < 3; // d=1 -> max d=3 with smoke
      const fromRangedSmoke = sp.range < 4;// d=2 -> max d=4 with smoke
      avoidRows.push({ floor, name: BOSS_NAMES[floor], hp: boss.hp, atk: boss.atk,
        special: sp.name, cycle: sp.cycle, range: sp.range, bonus: sp.bonus,
        strike: boss.atk + sp.bonus, fromMelee, fromRanged, fromMeleeSmoke, fromRangedSmoke });
      console.log(BOSS_NAMES[floor].padEnd(22) + ' atk ' + String(boss.atk).padStart(2) + ' + ' + sp.bonus
        + ' = strike ' + String(boss.atk + sp.bonus).padStart(2) + ' | cycle ' + sp.cycle + ' range ' + sp.range
        + ' | dodge from d=1 (melee): ' + (fromMelee ? 'YES' : 'NO ')
        + ' | from d=2 (ranged): ' + (fromRanged ? 'YES' : 'NO ')
        + ' | from d=1 + smoke: ' + (fromMeleeSmoke ? 'YES' : 'NO ')
        + ' | from d=2 + smoke: ' + (fromRangedSmoke ? 'YES' : 'NO '));
    }
  }
}
check('A: avoidability computed for all 5 bosses', avoidRows.length === 5);

// ============================================================
// (B) ARENA DUELS
// ============================================================
const SEEDS_EXP = QUICK ? [1, 2] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const SEEDS_OTHER = QUICK ? [1, 2] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const POLICIES = ['STAND', 'DODGE', 'KITE'];
const LOADOUT_NAMES = ['UNDER', 'EXPECTED', 'STRONG'];

const duelRows = [];
const loadoutSummaries = {};
let duelErrors = 0, duelInvalid = 0;
{
  const G = boot();
  for (const floor of BOSS_FLOORS) {
    for (const diff of DIFFS) {
      for (const cls of CLASSES) {
        for (const ln of LOADOUT_NAMES) {
          // Record the effective hero stats once per (floor, class, loadout).
          if (!loadoutSummaries[floor + '/' + cls + '/' + ln]) {
            arena(G, diff, 1, floor, cls, ln);
            loadoutSummaries[floor + '/' + cls + '/' + ln] = loadoutSummary(G, floor, ln, cls);
          }
          const seeds = ln === 'EXPECTED' ? SEEDS_EXP : SEEDS_OTHER;
          for (const policy of POLICIES) {
            // KITE only on EXPECTED (the headline loadout): the rhythm
            // policy is the expensive probe and its verdict is the
            // same question at every loadout (is ANY counterplay real?).
            if (policy === 'KITE' && ln !== 'EXPECTED') continue;
            const runs = [];
            for (const seed of seeds) {
              try {
                const r = duel(G, diff, seed, floor, cls, ln, policy);
                if (['bossSlain', 'slainThenDied', 'dead', 'stalled'].indexOf(r.outcome) === -1
                  || r.damageTaken < 0 || r.damageDealt < 0 || r.potionsUsed < 0) duelInvalid++;
                runs.push(r);
              } catch (e) {
                duelErrors++;
                runs.push({ seed, diff, floor, class: cls, loadout: ln, policy, outcome: 'ERROR',
                  turns: 0, damageDealt: 0, damageTaken: 0, potionsUsed: 0, cause: String(e && e.message ? e.message : e) });
              }
            }
            const slain = runs.filter((r) => r.outcome === 'bossSlain').length;
            const sd = runs.filter((r) => r.outcome === 'slainThenDied').length;
            const dead = runs.filter((r) => r.outcome === 'dead').length;
            const stalled = runs.filter((r) => r.outcome === 'stalled').length;
            const mean = (f) => runs.reduce((a, r) => a + (f(r) || 0), 0) / runs.length;
            const causes = {};
            runs.filter((r) => r.outcome === 'dead' || r.outcome === 'slainThenDied').forEach((r) => { causes[r.cause] = (causes[r.cause] || 0) + 1; });
            duelRows.push({ floor, name: BOSS_NAMES[floor], diff, class: cls, loadout: ln, policy, runs,
              n: runs.length, slain, slainThenDied: sd, dead, stalled,
              meanTurns: mean((r) => r.turns), meanTaken: mean((r) => r.damageTaken),
              meanDealt: mean((r) => r.damageDealt), meanPotions: mean((r) => r.potionsUsed),
              meanBombs: mean((r) => r.bombsUsed || 0),
              teleStruck: runs.reduce((a, r) => a + (r.teleStruck || 0), 0),
              teleDodged: runs.reduce((a, r) => a + (r.teleDodged || 0), 0),
              teleKilled: runs.reduce((a, r) => a + (r.teleKilled || 0), 0),
              causes });
            console.log('CELL | ' + BOSS_NAMES[floor] + ' / ' + diff + ' / ' + cls + ' / ' + ln + ' / ' + policy
              + ' | W ' + slain + '/' + runs.length + ' sD ' + sd + ' D ' + dead + ' S ' + stalled
              + ' | tele struck ' + duelRows[duelRows.length - 1].teleStruck + ' dodged ' + duelRows[duelRows.length - 1].teleDodged
              + ' | ' + runs.map((r) => (r.outcome === 'bossSlain' ? 'W' : r.outcome === 'slainThenDied' ? 'w' : r.outcome === 'dead' ? 'D' : r.outcome === 'stalled' ? 'S' : 'E')).join(''));
          }
        }
      }
    }
  }
}
check('B: all duel cells executed', duelRows.length > 0, 'cells=' + duelRows.length + ' attempts=' + duelRows.reduce((a, c) => a + c.n, 0));
check('B: no duel attempt threw an exception', duelErrors === 0, 'errors=' + duelErrors);
check('B: every duel ended in a valid state', duelInvalid === 0, 'invalid=' + duelInvalid);

// ============================================================
// (C) LAYOUT PROBE — real generated boss floors
// ============================================================
// The boss room is recovered by bossRoomBlob() (centre-candidate
// method — see its comment; the earlier corridor-pruning version
// returned the whole dungeon and was replaced). Also recorded: max
// Manhattan distance from the boss to any tile inside the room
// (in-room escape ceiling) and to any floor tile on the floor
// (whole-dungeon escape ceiling), the number of adds on the floor
// and their distance to the boss, and traps within Chebyshev 3 of
// the boss.
// The boss room is recovered from the grid WITHOUT corridor pruning:
// the corridor-pruning version was WRONG (it returned the whole
// dungeon — rooms merge with 1-wide corridors wherever a corridor leg
// runs alongside a room edge, so nothing pruned; quick-run blobs were
// 19-24 x 10-15, 101-161 tiles, and the 100% "escape" figures were
// meaningless). Correct method: the boss spawns at the CENTRE of the
// farthest room (generation.js: bossPos = far.cx, far.cy;
// cx = x + floor(w/2), cy = y + floor(h/2)), except the single-room
// edge case where it is shifted +1 in x. Rooms are solid w 4-7 x h 3-5
// rectangles, so for each (w,h) the room origin is (nearly) forced by
// the boss position. A candidate validates iff every tile inside is
// floor. Sub-rectangles of the true room also validate, so among
// validating candidates pick the one with the FEWEST floor tiles on
// its outer border ring (the true room's border is wall except the
// corridor crossings; a sub-rectangle's border is mostly floor).
// Tie-break: largest area.
function bossRoomBlob(G) {
  const boss = G.enemies.find((e) => e.boss);
  let best = null, nValid = 0;
  for (let w = 4; w <= 7; w++) {
    for (let h = 3; h <= 5; h++) {
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const x0 = boss.x - Math.floor(w / 2) + ox;
          const y0 = boss.y - Math.floor(h / 2) + oy;
          let allFloor = true;
          for (let yy = y0; yy < y0 + h && allFloor; yy++) {
            for (let xx = x0; xx < x0 + w; xx++) {
              if (!G.isFloor(xx, yy)) { allFloor = false; break; }
            }
          }
          if (!allFloor) continue;
          nValid++;
          let borderFloor = 0;
          for (let xx = x0 - 1; xx <= x0 + w; xx++) {
            if (G.isFloor(xx, y0 - 1)) borderFloor++;
            if (G.isFloor(xx, y0 + h)) borderFloor++;
          }
          for (let yy = y0; yy < y0 + h; yy++) {
            if (G.isFloor(x0 - 1, yy)) borderFloor++;
            if (G.isFloor(x0 + w, yy)) borderFloor++;
          }
          const cand = { x0, y0, w, h, borderFloor };
          if (!best || cand.borderFloor < best.borderFloor ||
            (cand.borderFloor === best.borderFloor && w * h > best.w * best.h)) best = cand;
        }
      }
    }
  }
  if (!best) throw new Error('no boss-room rectangle recovered at ' + boss.x + ',' + boss.y);
  let maxD = 0;
  for (let yy = best.y0; yy < best.y0 + best.h; yy++) {
    for (let xx = best.x0; xx < best.x0 + best.w; xx++) {
      const dd = Math.abs(xx - boss.x) + Math.abs(yy - boss.y);
      if (dd > maxD) maxD = dd;
    }
  }
  return { boss, tiles: best.w * best.h, w: best.w, h: best.h, maxD, borderFloor: best.borderFloor, nValid };
}

const LAYOUT_SEEDS = QUICK ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] : (() => { const s = []; for (let i = 1; i <= 200; i++) s.push(i); return s; })();
const layoutRows = [];
let layoutErrors = 0;
{
  const G = boot();
  for (const floor of BOSS_FLOORS) {
    for (const seed of LAYOUT_SEEDS) {
      try {
        G.setDifficulty('wanderer');
        G.resetRun('knight', seed);
        G.RNG.setSeed(seed);
        G.floorNum = floor;
        G.genFloor();
        const boss = G.enemies.find((e) => e.boss);
        if (!boss) throw new Error('no boss on generated floor ' + floor + ' seed ' + seed);
        const blob = bossRoomBlob(G);
        // Max Manhattan distance from the boss to ANY floor tile.
        let maxDAll = 0;
        for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) {
          if (G.grid[y][x] === G.TILE_FLOOR) {
            const dd = Math.abs(x - boss.x) + Math.abs(y - boss.y);
            if (dd > maxDAll) maxDAll = dd;
          }
        }
        const adds = G.enemies.filter((e) => !e.boss);
        const addDists = adds.map((e) => G.dist(e.x, e.y, boss.x, boss.y));
        const trapsNear = (G.traps || []).filter((t) => Math.max(Math.abs(t.x - boss.x), Math.abs(t.y - boss.y)) <= 3).length;
        layoutRows.push({ floor, seed, roomW: blob.w, roomH: blob.h, roomTiles: blob.tiles,
          maxDInRoom: blob.maxD, maxDAll, adds: adds.length,
          minAddDist: addDists.length ? Math.min.apply(null, addDists) : null,
          trapsNear, bossX: boss.x, bossY: boss.y,
          borderFloor: blob.borderFloor, nValid: blob.nValid });
      } catch (e) {
        layoutErrors++;
        layoutRows.push({ floor, seed, error: String(e && e.message ? e.message : e) });
      }
    }
    const cells = layoutRows.filter((r) => r.floor === floor && !r.error);
    const mean = (f) => cells.reduce((a, r) => a + f(r), 0) / cells.length;
    const sp = bossSpecial(G, G.makeBoss(floor === 5 ? 5 : floor, 0, 0) || { type: 'king' });
    const range = floor === 5 ? 1 : G.BOSS_TABLE[floor].specialRange;
    const escapeFrac = cells.filter((r) => r.maxDInRoom > range).length / cells.length;
    console.log('LAYOUT | ' + BOSS_NAMES[floor] + ' (n=' + cells.length + ') | room ' + mean((r) => r.roomW).toFixed(2) + 'x' + mean((r) => r.roomH).toFixed(2)
      + ' tiles ' + mean((r) => r.roomTiles).toFixed(1) + ' | maxD in-room mean ' + mean((r) => r.maxDInRoom).toFixed(2)
      + ' | floors where in-room escape past range ' + range + ' exists: ' + (escapeFrac * 100).toFixed(0) + '%'
      + ' | adds mean ' + mean((r) => r.adds).toFixed(2) + ' min-dist ' + mean((r) => r.minAddDist || 0).toFixed(1)
      + ' | traps<=3 mean ' + mean((r) => r.trapsNear).toFixed(2));
  }
}
check('C: layout probe executed for all 5 boss floors', layoutRows.filter((r) => !r.error).length === BOSS_FLOORS.length * LAYOUT_SEEDS.length,
  'ok=' + layoutRows.filter((r) => !r.error).length + ' errors=' + layoutErrors);
check('C: recovered boss-room sizes fall in the code range w 4-7 x h 3-5 (generation.js)',
  layoutRows.filter((r) => !r.error).every((r) => r.roomW >= 4 && r.roomW <= 7 && r.roomH >= 3 && r.roomH <= 5),
  'w range ' + Math.min.apply(null, layoutRows.filter((r) => !r.error).map((r) => r.roomW)) + '-'
  + Math.max.apply(null, layoutRows.filter((r) => !r.error).map((r) => r.roomW)) + ', h range '
  + Math.min.apply(null, layoutRows.filter((r) => !r.error).map((r) => r.roomH)) + '-'
  + Math.max.apply(null, layoutRows.filter((r) => !r.error).map((r) => r.roomH)));

// ASCII spot-check of the boss room on 3 generated floors (visual
// validation of the blob recovery).
{
  const G = boot();
  for (const [floor, seed] of [[5, 1], [15, 7], [25, 42]]) {
    G.setDifficulty('wanderer');
    G.resetRun('knight', seed);
    G.RNG.setSeed(seed);
    G.floorNum = floor;
    G.genFloor();
    const blob = bossRoomBlob(G);
    console.log('ROOM-DUMP | ' + BOSS_NAMES[floor] + ' seed ' + seed + ' blob ' + blob.w + 'x' + blob.h
      + ' tiles ' + blob.tiles + ' maxD ' + blob.maxD + ' boss @' + blob.boss.x + ',' + blob.boss.y
      + ' player @' + G.player.x + ',' + G.player.y);
    for (let y = 0; y < G.ROWS; y++) {
      let line = '';
      for (let x = 0; x < G.COLS; x++) {
        if (G.player.x === x && G.player.y === y) line += '@';
        else if (G.enemies.some((e) => e.x === x && e.y === y)) line += G.enemies.find((e) => e.x === x && e.y === y).boss ? 'B' : 'e';
        else line += G.grid[y][x] === G.TILE_FLOOR ? '.' : '#';
      }
      console.log('  ' + line);
    }
  }
}

// ============================================================
// (D) REAL-FLOOR SPOT CHECK — genuine generated boss floor
// ============================================================
// Hero enters the real floor at the generated spawn with the
// EXPECTED loadout at full HP, DODGE policy, BFS to the boss,
// fighting adds on the way (lowest-HP adjacent first). Turn cap 300.
const REAL_SEEDS = QUICK ? [1, 2] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const realRows = [];
let realErrors = 0;
function realFloorAttempt(G, diff, seed, floor, classId) {
  G.setDifficulty(diff);
  G.resetRun(classId, seed);
  G.RNG.setSeed(seed + 1000);
  G.floorNum = floor;
  G.genFloor();
  const boss = G.enemies.find((e) => e.boss);
  if (!boss) throw new Error('no boss on real floor ' + floor + ' seed ' + seed);
  applyLoadout(G, floor, 'EXPECTED', classId);
  G.gameState = 'playing';
  const floorAtStart = G.floorNum;
  const dealt0 = G.runStats.damageDealt, taken0 = G.runStats.damageTaken;
  const drunk0 = G.totalPotionsDrunk;
  const slain0 = G.runStats.bossesSlain;
  let turns = 0, bossSlainFlag = false;
  for (let t = 0; t < 300; t++) {
    if (G.gameState !== 'playing') break;
    if (G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0) { bossSlainFlag = true; break; }
    turns++;
    const lowHp = G.player.hp <= Math.max(1, Math.floor(G.player.maxhp * 0.3));
    if (lowHp && G.player.potions > 0) { G.dispatchAction('drink'); continue; }
    if (lowHp && G.player.potions === 0 && (G.player.consumables.bandage | 0) > 0) { G.dispatchAction('bandage'); continue; }
    // Adjacent enemies first (lowest HP), boss included.
    let adj = null;
    for (const e of G.enemies) {
      if (G.dist(e.x, e.y, G.player.x, G.player.y) === 1 && (!adj || e.hp < adj.hp || e.boss)) adj = e;
    }
    if (adj) {
      if (adj.boss && adj.telegraph) {
        const step = stepByDist(G, adj, true);
        if (step) { G.dispatchAction('move', { dx: step[0], dy: step[1] }); continue; }
      }
      G.dispatchAction('move', { dx: Math.sign(adj.x - G.player.x), dy: Math.sign(adj.y - G.player.y) });
      continue;
    }
    // No adjacent enemy: BFS toward the boss (adds in the way get
    // bumped when stepped onto, via tryMove).
    const step = bfsStep(G, boss.x, boss.y);
    if (step) G.dispatchAction('move', { dx: step[0], dy: step[1] });
    else break;
    if (G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0) { bossSlainFlag = true; break; }
  }
  if (!bossSlainFlag && (G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0)) bossSlainFlag = true;
  let outcome;
  if (bossSlainFlag) outcome = (G.gameState === 'dead') ? 'slainThenDied' : 'bossSlain';
  else if (G.gameState === 'dead') outcome = 'dead';
  else if (G.gameState === 'won') outcome = 'bossSlain';
  else outcome = 'stalled';
  return { seed, diff, floor, class: classId, loadout: 'EXPECTED', policy: 'DODGE-real', outcome, turns,
    damageDealt: G.runStats.damageDealt - dealt0, damageTaken: G.runStats.damageTaken - taken0,
    potionsUsed: G.totalPotionsDrunk - drunk0, heroHpEnd: G.player.hp,
    cause: (outcome === 'dead' || outcome === 'slainThenDied') ? encounterDeathCause(G) : null,
    floorsReached: G.floorNum };
}
{
  const G = boot();
  for (const floor of BOSS_FLOORS) {
    for (const seed of REAL_SEEDS) {
      try {
        const r = realFloorAttempt(G, 'wanderer', seed, floor, 'knight');
        realRows.push(r);
      } catch (e) {
        realErrors++;
        realRows.push({ seed, floor, class: 'knight', outcome: 'ERROR', cause: String(e && e.message ? e.message : e) });
      }
    }
    const cells = realRows.filter((r) => r.floor === floor);
    const w = cells.filter((r) => r.outcome === 'bossSlain').length;
    const d = cells.filter((r) => r.outcome === 'dead').length;
    const s = cells.filter((r) => r.outcome === 'stalled').length;
    const causes = {};
    cells.filter((r) => r.outcome === 'dead').forEach((r) => { causes[r.cause] = (causes[r.cause] || 0) + 1; });
    console.log('REAL | ' + BOSS_NAMES[floor] + ' / wanderer / knight / EXPECTED / DODGE | W ' + w + '/' + cells.length
      + ' D ' + d + ' S ' + s + ' | ' + cells.map((r) => (r.outcome === 'bossSlain' ? 'W' : r.outcome === 'dead' ? 'D' : r.outcome === 'stalled' ? 'S' : 'E')).join('')
      + ' | death causes ' + JSON.stringify(causes));
  }
}
check('D: real-floor spot check executed', realRows.length === BOSS_FLOORS.length * REAL_SEEDS.length, 'n=' + realRows.length);
check('D: no real-floor attempt threw', realErrors === 0, 'errors=' + realErrors);

// ============================================================
// SUMMARY TABLES + RESULTS FILE
// ============================================================
function pct(n, d) { return d ? (100 * n / d).toFixed(0) + '%' : '-'; }
console.log('\n=== (B) SUMMARY — EXPECTED loadout, DODGE policy (headline: taught counterplay, progressed gear) ===');
console.log('boss                  diff       knight  rogue   acolyte ranger  | pooled');
for (const floor of BOSS_FLOORS) {
  for (const diff of DIFFS) {
    let line = BOSS_NAMES[floor].padEnd(22) + diff.padEnd(11);
    let tw = 0, tn = 0;
    for (const cls of CLASSES) {
      const c = duelRows.find((r) => r.floor === floor && r.diff === diff && r.class === cls && r.loadout === 'EXPECTED' && r.policy === 'DODGE');
      line += String(c.slain + '/' + c.n).padStart(8);
      tw += c.slain; tn += c.n;
    }
    console.log(line + ' | ' + tw + '/' + tn + ' = ' + pct(tw, tn));
  }
}
console.log('\n=== (B) SUMMARY — EXPECTED loadout, STAND policy (no avoidance; WS-5-comparable baseline) ===');
for (const floor of BOSS_FLOORS) {
  for (const diff of DIFFS) {
    let line = BOSS_NAMES[floor].padEnd(22) + diff.padEnd(11);
    let tw = 0, tn = 0;
    for (const cls of CLASSES) {
      const c = duelRows.find((r) => r.floor === floor && r.diff === diff && r.class === cls && r.loadout === 'EXPECTED' && r.policy === 'STAND');
      line += String(c.slain + '/' + c.n).padStart(8);
      tw += c.slain; tn += c.n;
    }
    console.log(line + ' | ' + tw + '/' + tn + ' = ' + pct(tw, tn));
  }
}
console.log('\n=== (B) SUMMARY — EXPECTED loadout, KITE policy (rhythm-knowledgeable counterplay) ===');
for (const floor of BOSS_FLOORS) {
  for (const diff of DIFFS) {
    let line = BOSS_NAMES[floor].padEnd(22) + diff.padEnd(11);
    let tw = 0, tn = 0;
    for (const cls of CLASSES) {
      const c = duelRows.find((r) => r.floor === floor && r.diff === diff && r.class === cls && r.loadout === 'EXPECTED' && r.policy === 'KITE');
      line += String(c.slain + '/' + c.n).padStart(8);
      tw += c.slain; tn += c.n;
    }
    console.log(line + ' | ' + tw + '/' + tn + ' = ' + pct(tw, tn));
  }
}
console.log('\n=== (B) SUMMARY — UNDER vs STRONG (DODGE policy, pooled classes) ===');
for (const floor of BOSS_FLOORS) {
  for (const diff of DIFFS) {
    let line = BOSS_NAMES[floor].padEnd(22) + diff.padEnd(11);
    for (const ln of LOADOUT_NAMES) {
      const cells = duelRows.filter((r) => r.floor === floor && r.diff === diff && r.loadout === ln && r.policy === 'DODGE');
      const tw = cells.reduce((a, c) => a + c.slain, 0), tn = cells.reduce((a, c) => a + c.n, 0);
      line += (ln + ' ' + tw + '/' + tn).padStart(16);
    }
    console.log(line);
  }
}
console.log('\n=== (B) TELEGRAPH RESOLUTION — EXPECTED / DODGE (struck vs dodged, pooled classes) ===');
for (const floor of BOSS_FLOORS) {
  for (const diff of DIFFS) {
    const cells = duelRows.filter((r) => r.floor === floor && r.diff === diff && r.loadout === 'EXPECTED' && r.policy === 'DODGE');
    const s = cells.reduce((a, c) => a + c.teleStruck, 0), d = cells.reduce((a, c) => a + c.teleDodged, 0);
    console.log(BOSS_NAMES[floor].padEnd(22) + diff.padEnd(11) + 'telegraphs struck ' + s + ' | fizzled (dodged) ' + d
      + (s + d ? ' | dodge rate ' + pct(d, s + d) : ''));
  }
}
console.log('\n=== (B) DEATH CAUSES — EXPECTED / DODGE (pooled classes) ===');
for (const floor of BOSS_FLOORS) {
  for (const diff of DIFFS) {
    const cells = duelRows.filter((r) => r.floor === floor && r.diff === diff && r.loadout === 'EXPECTED' && r.policy === 'DODGE');
    const causes = {};
    cells.forEach((c) => Object.keys(c.causes).forEach((k) => { causes[k] = (causes[k] || 0) + c.causes[k]; }));
    console.log(BOSS_NAMES[floor].padEnd(22) + diff.padEnd(11) + JSON.stringify(causes));
  }
}

const outFile = path.join(__dirname, 'mc9-boss-balance-results.json');
fs.writeFileSync(outFile, JSON.stringify({
  meta: { base: 'mc-phase8-ws6 6799f06', branch: 'ws-mc9-boss', quick: QUICK,
    date: new Date().toISOString(), policies: POLICIES, loadouts: LOADOUT_NAMES,
    seedsExpected: SEEDS_EXP, seedsOther: SEEDS_OTHER,
    note: 'Arena duels start at FULL HP with no adds/traps: UPPER BOUND on real-run boss win rates. Never merge with WS-3 whole-run rates.' },
  avoidability: avoidRows,
  loadoutSummaries,
  duelCells: duelRows,
  layout: layoutRows,
  realFloor: realRows,
}, null, 2));
console.log('\nResults written: ' + outFile);

console.log('\nmc9-boss-balance: ' + passes + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES:\n- ' + failures.join('\n- '));
  process.exit(1);
}

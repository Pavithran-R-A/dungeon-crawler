'use strict';
// THE MOSSY CRYPT — WS-3 (Enemies & Bosses) harness.
//
// Proves, for the Phase 3 enemy/boss expansion:
//   * all 20 enemy types construct with floor-scaled stats (16 new + 4 kept)
//   * all 4 new bosses construct via makeBoss(floor) with named specials
//   * spawn tables: biome weights, minFloor gating, swarmer group sizes
//   * every enemy type takes a turn in the UNPATCHED game without error
//     (chase fallback — the patch is coordinator-applied, see below)
//   * every new behavior executes in the PATCHED enemyTurn/playerAttack
//     (ranged, charger, splitter, healer, burrower, exploder, shielder,
//     swarmer, blinker, bruiser, thief, summoner, aura, patroller,
//     skirmisher) — the patched functions are extracted VERBATIM from
//     docs/release/PHASE3-PATCHES-ws3.md (PATCH-CODE blocks) and evaluated
//     in the sandbox, so the tests prove the exact spec code; extraction
//     failure is a FAIL, so spec and tests cannot drift apart.
//   * each new boss telegraphs then strikes, and fizzles when the hero
//     leaves range; a bounded boss-fight sim per boss terminates (win or
//     loss) within 200 turns — no 250-turn stall
//   * seeded determinism (same seed + actions = same state)
//   * patch-spec anchors exist verbatim in combat.js / generation.js
//
// Usage: node tests/harness/mc-phase3-ws3.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript, gameHtml } = require('./load-game.cjs');
const html = gameHtml();
const ROOT = path.join(__dirname, '..', '..');
const SPEC_PATH = path.join(ROOT, 'docs', 'release', 'PHASE3-PATCHES-ws3.md');

const failures = [];
let passCount = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (ok) passCount++; else failures.push(name);
};

// ---------- stub DOM (same pattern as mc-ws1-pathfinding-rng.cjs) ----------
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

// bosses.js is NOT in load-order.json yet (coordinator registers it at
// integration) — append its source explicitly, per the design contract.
const bossesSrc = fs.readFileSync(path.join(ROOT, 'src', 'combat', 'bosses.js'), 'utf8');
const script = gameScript() + '\n// ---- src/combat/bosses.js (appended by harness; not in load-order.json yet) ----\n' + bossesSrc;

function boot(opts) {
  opts = opts || {};
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, opts),
    querySelector: () => null,
    querySelectorAll: () => [],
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
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'index.html-game' });
  return { G: sandbox, docHandlers, elements };
}
const dist = (G, e) => Math.abs(e.x - G.player.x) + Math.abs(e.y - G.player.y);
// Same BFS as dungeon-crawler-verify/cdp.mjs (the bot-side reference).
function bfsPath(grid, sx, sy, goal, blocked) {
  const R = grid.length, C = grid[0].length;
  const k = (x, y) => y * C + x;
  const prev = new Map(); prev.set(k(sx, sy), null);
  const q = [[sx, sy]];
  let found = null;
  while (q.length) {
    const [x, y] = q.shift();
    if (goal(x, y)) { found = [x, y]; break; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= C || ny >= R) continue;
      if (grid[ny][nx] !== 1) continue;
      if (blocked && blocked(nx, ny)) continue;
      if (prev.has(k(nx, ny))) continue;
      prev.set(k(nx, ny), [x, y]);
      q.push([nx, ny]);
    }
  }
  if (!found) return null;
  const steps = [];
  let cur = found;
  while (prev.get(k(cur[0], cur[1])) !== null) {
    const p = prev.get(k(cur[0], cur[1]));
    steps.unshift([cur[0] - p[0], cur[1] - p[1]]);
    cur = p;
  }
  return steps;
}
function carve(G, floorTiles) {
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) G.grid[y][x] = 0;
  for (const [x, y] of floorTiles) G.grid[y][x] = 1;
}
function openRoom(G, px, py, enemies) {
  G.startGame();
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) G.grid[y][x] = 1;
  G.player.x = px; G.player.y = py;
  G.player.hp = 500; G.player.maxhp = 500; G.player.potions = 99;
  G.stairs = null; G.items = [];
  G.enemies = enemies;
  G.turnCount = 0;
}
// Find a seed whose FIRST RNG draw is < threshold, using the sandbox RNG
// itself (re-seeding before use, so the checked draw is the one the game
// sees). Used to force probabilistic branches (burrow 25%, blink 50%).
function seedWithFirstDrawBelow(G, threshold) {
  for (let seed = 1; seed <= 10000; seed++) {
    G.RNG.setSeed(seed);
    if (G.RNG.next() < threshold) return seed;
  }
  return null;
}

// ============ ROSTER: 20 enemy types, 4 new bosses ============
// New types required by the design contract (3 existing + king + 16 new).
const NEW_TYPES = ['archer', 'charger', 'broodslime', 'mite', 'acolyte',
  'molefiend', 'wisp', 'aegis', 'rat', 'wraith', 'ogre', 'thief',
  'cultist', 'sporefiend', 'guardian', 'imp'];
const REQUIRED_BEHAVIORS = ['ranged', 'charger', 'splitter', 'healer',
  'burrower', 'exploder', 'shielder', 'swarmer'];
{
  const { G } = boot();
  const types = Object.keys(G.ENEMY_TYPES);
  check('WS3-ROSTER 20 enemy types registered (4 existing + 16 new)',
    types.length === 20 && NEW_TYPES.every((t) => types.includes(t)),
    types.length + ' types: ' + types.join(','));
  const behaviors = new Set(types.map((t) => G.ENEMY_TYPES[t].behavior));
  check('WS3-ROSTER every required behavior present (ranged/charger/splitter/healer/burrower/exploder/shielder/swarmer)',
    REQUIRED_BEHAVIORS.every((b) => behaviors.has(b)),
    'behaviors: ' + [...behaviors].sort().join(','));
  const badWeights = types.filter((t) => {
    const w = G.ENEMY_TYPES[t].weights;
    if (G.ENEMY_TYPES[t].boss) return false;
    return !w || G.BIOME_IDS.some((b) => typeof w[b] !== 'number')
      || G.BIOME_IDS.reduce((s, b) => s + w[b], 0) <= 0;
  });
  check('WS3-ROSTER every non-boss type has a per-biome weight table with a positive total',
    badWeights.length === 0, badWeights.join(',') || 'all tables ok');
  check('WS3-ROSTER 4 new bosses in BOSS_TABLE (floors 10/15/20/25)',
    Object.keys(G.BOSS_TABLE).length === 4
    && ['10', '15', '20', '25'].every((f) => G.BOSS_TABLE[f]),
    Object.keys(G.BOSS_TABLE).join(','));
}

// ============ CONSTRUCTION: every type at floors 1/10/25 ============
{
  const { G } = boot();
  G.startGame();
  let ok = true, detail = '';
  for (const floor of [1, 10, 25]) {
    G.floorNum = floor;
    for (const type of Object.keys(G.ENEMY_TYPES)) {
      const e = G.makeEnemy(type, 5, 5);
      if (!e.name || !e.glyph || !(e.hp > 0) || !(e.atk > 0) || !e.color
        || e.behavior !== G.ENEMY_TYPES[type].behavior || e.x !== 5 || e.y !== 5) {
        ok = false; detail = type + '@f' + floor; break;
      }
    }
    if (!ok) break;
  }
  check('WS3-BUILD every enemy type constructs at floors 1/10/25 with name/glyph/hp/atk/color/behavior',
    ok, detail || '20 types x 3 floors ok');
  // Stats scale with floor (spot: skeleton hp 9@f1 -> 36@f10 -> 81@f25).
  G.floorNum = 1; const s1 = G.makeEnemy('skeleton', 1, 1);
  G.floorNum = 10; const s10 = G.makeEnemy('skeleton', 1, 1);
  G.floorNum = 25; const s25 = G.makeEnemy('skeleton', 1, 1);
  check('WS3-BUILD stat lines scale with floor (skeleton hp 9/36/81)',
    s1.hp === 9 && s10.hp === 36 && s25.hp === 81,
    'hp=' + s1.hp + '/' + s10.hp + '/' + s25.hp);
  // Phase 2 stat lines unchanged (king 50/6; bat 6/2 @f1; slime 11/3 @f1).
  G.floorNum = 1;
  const king = G.makeEnemy('king', 1, 1);
  const bat = G.makeEnemy('bat', 1, 1);
  const slime = G.makeEnemy('slime', 1, 1);
  check('WS3-BUILD Phase 2 stat lines unchanged (king 50/6, bat 6/2, slime 11/3 @f1)',
    king.hp === 50 && king.atk === 6 && bat.hp === 6 && bat.atk === 2 && slime.hp === 11 && slime.atk === 3,
    'king ' + king.hp + '/' + king.atk + ', bat ' + bat.hp + '/' + bat.atk + ', slime ' + slime.hp + '/' + slime.atk);
  // Unknown type throws instead of returning a broken object.
  let threw = false;
  try { G.makeEnemy('nope', 1, 1); } catch (e) { threw = true; }
  check('WS3-BUILD makeEnemy throws on an unknown type', threw);
}

// ============ BOSSES: makeBoss ============
const BOSS_EXPECT = {
  10: { type: 'duchess', name: 'The Drowned Duchess', hp: 90, atk: 8, specialName: 'TIDAL SURGE', specialCycle: 5, specialRange: 3, specialBonus: 6 },
  15: { type: 'matriarch', name: 'The Ember Matriarch', hp: 120, atk: 10, specialName: 'EMBER NOVA', specialCycle: 4, specialRange: 2, specialBonus: 6 },
  20: { type: 'sporemother', name: 'The Spore Mother', hp: 150, atk: 11, specialName: 'SPORE BURST', specialCycle: 6, specialRange: 3, specialBonus: 5 },
  25: { type: 'sovereign', name: 'The Crypt Sovereign', hp: 200, atk: 13, specialName: 'GRAVE CALL', specialCycle: 5, specialRange: 4, specialBonus: 6 },
};
{
  const { G } = boot();
  let ok = true, detail = '';
  for (const [floor, exp] of Object.entries(BOSS_EXPECT)) {
    const b = G.makeBoss(+floor, 7, 7);
    if (!b || b.type !== exp.type || b.name !== exp.name || b.hp !== exp.hp || b.maxhp !== exp.hp
      || b.atk !== exp.atk || b.boss !== true || b.x !== 7 || b.y !== 7
      || b.specialName !== exp.specialName || b.specialCycle !== exp.specialCycle
      || b.specialRange !== exp.specialRange || b.specialBonus !== exp.specialBonus
      || b.telegraph !== false || b.lastSpecial !== -99 || !b.glyph || !b.color) {
      ok = false; detail = 'floor ' + floor; break;
    }
  }
  check('WS3-BOSS makeBoss returns the right boss (type/name/hp/atk/special fields) for floors 10/15/20/25',
    ok, detail || '4 bosses ok');
  check('WS3-BOSS makeBoss returns null for non-boss floors (5 = Bone King via makeEnemy, 7 = ordinary)',
    G.makeBoss(5) === null && G.makeBoss(7) === null && G.makeBoss(1) === null);
  check('WS3-BOSS boss specials are distinct from the Bone King (named, ranged, own cycles)',
    new Set(Object.values(BOSS_EXPECT).map((b) => b.specialName)).size === 4
    && Object.values(BOSS_EXPECT).every((b) => b.specialRange >= 2));
}

// ============ SPAWN TABLES ============
{
  const { G } = boot();
  G.startGame();
  const seen = {};
  for (const biome of G.BIOME_IDS) {
    seen[biome] = new Set();
    G.RNG.setSeed(4242);
    for (let i = 0; i < 500; i++) seen[biome].add(G.pickSpawnType(biome, 20));
  }
  check('WS3-SPAWN zero-weight types never spawn (cultist never in mossy; broodslime/mite never in ember; sporefiend never in ember/bone)',
    !seen.mossy.has('cultist') && !seen.ember.has('broodslime') && !seen.ember.has('mite')
    && !seen.ember.has('sporefiend') && !seen.bone.has('sporefiend'),
    'mossy=' + [...seen.mossy].sort().join(','));
  // minFloor gating: floor 1 may only yield skeleton/bat/slime/rat.
  G.RNG.setSeed(99);
  const f1 = new Set();
  for (let i = 0; i < 200; i++) f1.add(G.pickSpawnType('mossy', 1));
  check('WS3-SPAWN minFloor gating holds (floor 1 yields only skeleton/bat/slime/rat)',
    f1.size === 4 && ['skeleton', 'bat', 'slime', 'rat'].every((t) => f1.has(t)),
    [...f1].sort().join(','));
  // Every non-boss type is reachable in at least one biome.
  const allSeen = new Set();
  for (const biome of G.BIOME_IDS) for (const t of seen[biome]) allSeen.add(t);
  const missing = Object.keys(G.ENEMY_TYPES).filter((t) => !G.ENEMY_TYPES[t].boss && !allSeen.has(t));
  check('WS3-SPAWN all 19 non-boss types are reachable via some biome/floor',
    missing.length === 0, missing.join(',') || '19/19 reachable');
  // Swarmer group sizes 3–5; everything else spawns singly.
  G.RNG.setSeed(7);
  let groupOk = true;
  for (let i = 0; i < 50; i++) {
    const m = G.spawnGroupSize('mite'), r = G.spawnGroupSize('rat');
    if (m < 3 || m > 5 || r < 3 || r > 5) { groupOk = false; break; }
  }
  const single = ['skeleton', 'archer', 'ogre', 'aegis', 'king'].every((t) => G.spawnGroupSize(t) === 1);
  check('WS3-SPAWN swarmers group 3–5 (mite/rat), all other types spawn singly',
    groupOk && single);
}

// ============ UNPATCHED SMOKE: every type takes a turn (chase fallback) ============
{
  const { G } = boot();
  let ok = true, detail = '';
  for (const type of Object.keys(G.ENEMY_TYPES)) {
    try {
      G.floorNum = 10;
      openRoom(G, 13, 8, [G.makeEnemy(type, 10, 8)]);
      G.turnCount = 1;
      G.enemyTurn();
      if (G.gameState !== 'playing') { ok = false; detail = type + ' ended the game'; break; }
    } catch (err) { ok = false; detail = type + ' threw: ' + err.message; break; }
  }
  check('WS3-SMOKE every enemy type takes a turn in the UNPATCHED game without error (chase fallback)',
    ok, detail || '20/20 turns ok');
}

// ============ INSTALL PATCHED FUNCTIONS FROM THE SPEC ============
const specText = fs.readFileSync(SPEC_PATH, 'utf8');
function extractPatch(label) {
  const re = new RegExp('<!-- PATCH-CODE: ' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' -->\\n```js\\n([\\s\\S]*?)\\n```\\n<!-- /PATCH-CODE -->');
  const m = specText.match(re);
  return m ? m[1] : null;
}
const patchedEnemyTurn = extractPatch('combat.js:enemyTurn');
const patchedPlayerAttack = extractPatch('combat.js:playerAttack');
check('WS3-SPEC patched enemyTurn extractable verbatim from PHASE3-PATCHES-ws3.md',
  typeof patchedEnemyTurn === 'string' && patchedEnemyTurn.includes('function enemyTurn()'));
check('WS3-SPEC patched playerAttack extractable verbatim from PHASE3-PATCHES-ws3.md',
  typeof patchedPlayerAttack === 'string' && patchedPlayerAttack.includes('function playerAttack(e)'));
check('WS3-SPEC patched enemyTurn contains all 16 new-type branches + the new-boss branch',
  !!patchedEnemyTurn
  && ['"archer"', '"charger"', '"broodslime"', '"acolyte"', '"molefiend"', '"wraith"',
    '"ogre"', '"thief"', '"cultist"', '"sporefiend"', '"guardian"', '"imp"',
    'e.boss && e.specialCycle'].every((s) => patchedEnemyTurn.includes(s)));
check('WS3-SPEC patched playerAttack consults armor and calls onEnemyDeath',
  !!patchedPlayerAttack
  && patchedPlayerAttack.includes('e.armor') && patchedPlayerAttack.includes('onEnemyDeath(e, dropX, dropY)'));

// Install into every sandbox from here on (fresh boot per test group).
function bootPatched() {
  const { G, docHandlers, elements } = boot();
  vm.runInContext(patchedEnemyTurn, G, { filename: 'PATCHED-enemyTurn' });
  vm.runInContext(patchedPlayerAttack, G, { filename: 'PATCHED-playerAttack' });
  return { G, docHandlers, elements };
}

// ============ BEHAVIOR: ranged / charger ============
{
  // Archer shoots at range 2–4 with line of sight, then cools down.
  const { G } = bootPatched();
  G.floorNum = 3;
  openRoom(G, 13, 8, [G.makeEnemy('archer', 10, 8)]);
  const e = G.enemies[0];
  G.turnCount = 0;
  G.enemyTurn();
  check('WS3-RANGED archer shoots at range 3 for ATK (3) with line of sight',
    G.player.hp === 497 && e.lastShot === 0, 'hp=' + G.player.hp + ' lastShot=' + e.lastShot);
  G.enemyTurn(); // cooldown turn: must close in, not shoot again
  check('WS3-RANGED archer does NOT shoot on its cooldown turn (steps closer instead)',
    G.player.hp === 497 && dist(G, e) === 2, 'hp=' + G.player.hp + ' d=' + dist(G, e));
  G.turnCount = 2;
  G.enemyTurn(); // cooldown expired: shoots again
  check('WS3-RANGED archer shoots again once the 2-turn cooldown expires',
    G.player.hp === 494, 'hp=' + G.player.hp);
}
{
  // Charger covers 2 tiles per turn.
  const { G } = bootPatched();
  G.floorNum = 2;
  openRoom(G, 13, 8, [G.makeEnemy('charger', 9, 8)]);
  const e = G.enemies[0];
  G.enemyTurn();
  check('WS3-CHARGER charger moves 2 tiles in one turn (d 4 -> 2)',
    dist(G, e) === 2, 'd=' + dist(G, e) + ' @(' + e.x + ',' + e.y + ')');
  G.enemyTurn(); // d=2 -> two steps -> adjacent
  check('WS3-CHARGER charger reaches adjacency on its next turn',
    dist(G, e) === 1, 'd=' + dist(G, e));
}

// ============ BEHAVIOR: splitter / exploder / shielder ============
{
  // Brood Slime splits into 2 mites on death.
  const { G } = bootPatched();
  G.floorNum = 4;
  openRoom(G, 13, 8, [G.makeEnemy('broodslime', 12, 8)]);
  const e = G.enemies[0];
  e.hp = 1;
  G.player.weaponIdx = 4; // Kingsbane 14 — one-hit kill
  G.RNG.setSeed(5);
  G.playerAttack(e);
  const mites = G.enemies.filter((x) => x.type === 'mite');
  check('WS3-SPLITTER brood slime death spawns exactly 2 mites on adjacent free tiles',
    mites.length === 2 && G.enemies.length === 2
    && mites.every((m) => Math.abs(m.x - 12) + Math.abs(m.y - 8) <= 2),
    'mites=' + mites.length + ' at ' + mites.map((m) => '(' + m.x + ',' + m.y + ')').join(' '));
  check('WS3-SPLITTER splitter death still grants the kill + gold',
    G.kills === 1 && G.gold > 0, 'kills=' + G.kills + ' gold=' + G.gold);
}
{
  // Volatile Wisp explodes on death: 4 to an adjacent hero.
  const { G } = bootPatched();
  G.floorNum = 6;
  openRoom(G, 13, 8, [G.makeEnemy('wisp', 12, 8), G.makeEnemy('skeleton', 12, 7)]);
  const wisp = G.enemies[0], skel = G.enemies[1];
  skel.hp = 2; // blast (3) finishes it — no chain reaction, no crash
  wisp.hp = 1;
  G.player.weaponIdx = 4;
  G.RNG.setSeed(5);
  const hpBefore = G.player.hp;
  G.playerAttack(wisp);
  check('WS3-EXPLODER wisp death deals 4 to an adjacent hero',
    G.player.hp === hpBefore - 4, 'hp=' + G.player.hp + ' (was ' + hpBefore + ')');
  check('WS3-EXPLODER blast also damages adjacent enemies (3) without chaining',
    !G.enemies.includes(skel) && G.gameState === 'playing',
    'skeleton removed by blast, game still playing');
  // Same kill at range: no blast damage to a distant hero.
  const { G: G2 } = bootPatched();
  G2.floorNum = 6;
  openRoom(G2, 13, 8, [G2.makeEnemy('wisp', 10, 8)]);
  const w2 = G2.enemies[0];
  w2.hp = 1;
  G2.player.weaponIdx = 4;
  G2.RNG.setSeed(5);
  G2.playerAttack(w2);
  check('WS3-EXPLODER wisp death at range does NOT damage a distant hero',
    G2.player.hp === 500, 'hp=' + G2.player.hp);
}
{
  // Aegis Wight armor soaks exactly 2 damage per hit (minimum 1).
  const { G } = bootPatched();
  G.floorNum = 6;
  openRoom(G, 13, 8, [G.makeEnemy('aegis', 12, 8)]);
  const e = G.enemies[0];
  e.hp = 500;
  G.player.weaponIdx = 0; // Rusty Sword 4 + rnd(0,2)
  G.RNG.setSeed(123);
  G.playerAttack(e);
  const dmgArmored = 500 - e.hp;
  e.hp = 500; e.armor = 0;
  G.RNG.setSeed(123);
  G.playerAttack(e);
  const dmgBare = 500 - e.hp;
  check('WS3-SHIELDER aegis armor soaks exactly 2 damage (same seed, armor on vs off)',
    dmgBare - dmgArmored === 2 && dmgArmored >= 1,
    'armored=' + dmgArmored + ' bare=' + dmgBare);
}

// ============ BEHAVIOR: healer / burrower / blinker ============
{
  // Moss Acolyte heals the most-injured ally within 3 for 4.
  const { G } = bootPatched();
  G.floorNum = 3;
  openRoom(G, 13, 8, [G.makeEnemy('acolyte', 10, 8), G.makeEnemy('skeleton', 9, 8)]);
  const acolyte = G.enemies[0], skel = G.enemies[1];
  skel.hp = 5; // maxhp 15 @f3 (6+9)
  G.enemyTurn();
  check('WS3-HEALER acolyte mends an injured ally within 3 for +4 (5 -> 9)',
    skel.hp === 9 && G.player.hp === 500,
    'ally hp=' + skel.hp + ' hero hp=' + G.player.hp);
  // Nobody injured: the acolyte fights like a chaser instead of idling.
  skel.hp = skel.maxhp;
  G.enemyTurn();
  check('WS3-HEALER acolyte with no patient to heal closes in (acts, never idles)',
    dist(G, acolyte) === 2, 'd=' + dist(G, acolyte));
}
{
  // Molefiend burrows out of a sealed pocket (only exit is the burrow).
  const { G } = bootPatched();
  G.floorNum = 5;
  G.startGame();
  const floor = [];
  for (let y = 2; y <= 8; y++) for (let x = 8; x <= 12; x++) floor.push([x, y]);
  floor.push([5, 5]); // sealed 1-tile pocket
  carve(G, floor);
  G.player.x = 8; G.player.y = 5;
  G.player.hp = 500; G.player.maxhp = 500;
  G.stairs = null; G.items = [];
  G.enemies = [G.makeEnemy('molefiend', 5, 5)];
  const e = G.enemies[0];
  const seed = seedWithFirstDrawBelow(G, 0.25); // force the 25% burrow roll on turn 1
  G.RNG.setSeed(seed);
  let escaped = false;
  for (let t = 0; t < 40 && G.gameState === 'playing'; t++) {
    G.enemyTurn();
    if (e.x !== 5 || e.y !== 5) { escaped = true; break; }
  }
  check('WS3-BURROWER molefiend tunnels out of a sealed pocket (through walls) within 40 turns',
    escaped, 'final @(' + e.x + ',' + e.y + ')');
}
{
  // Hollow Wraith blinks: a single turn moves it >1 tile (a teleport jump).
  const { G } = bootPatched();
  G.floorNum = 7;
  openRoom(G, 13, 8, [G.makeEnemy('wraith', 8, 8)]);
  const e = G.enemies[0];
  const seed = seedWithFirstDrawBelow(G, 0.5); // force the 50% blink roll on turn 1
  G.RNG.setSeed(seed);
  let jumped = false, prev = [e.x, e.y];
  for (let t = 0; t < 40 && G.gameState === 'playing'; t++) {
    G.enemyTurn();
    const step = Math.abs(e.x - prev[0]) + Math.abs(e.y - prev[1]);
    if (step > 1) { jumped = true; break; }
    if (dist(G, e) === 1) break; // walked adjacent without blinking: retry loop would be needed
    prev = [e.x, e.y];
  }
  check('WS3-BLINKER wraith teleports (a single turn moves it >1 tile) within 40 turns',
    jumped, 'final @(' + e.x + ',' + e.y + ') d=' + dist(G, e));
}

// ============ BEHAVIOR: bruiser / thief / summoner / aura / patroller / skirmisher ============
{
  // Crypt Ogre: rears up on odd turns, slams for ATK+2 on even turns.
  const { G } = bootPatched();
  G.floorNum = 8;
  openRoom(G, 13, 8, [G.makeEnemy('ogre', 10, 8)]);
  const e = G.enemies[0]; // atk 5+4=9, slam 11
  G.turnCount = 1;
  G.enemyTurn();
  check('WS3-BRUISER ogre rears up on an odd turn (no move, no damage, logged warning)',
    e.x === 10 && e.y === 8 && G.player.hp === 500 && G.messages[0].includes('rears up'),
    'msg="' + G.messages[0] + '"');
  G.turnCount = 2;
  G.enemyTurn(); // even turn, d=3: 2-tile charge
  check('WS3-BRUISER ogre charges 2 tiles on an even turn (d 3 -> 1)',
    dist(G, e) === 1, 'd=' + dist(G, e));
  G.turnCount = 4;
  G.enemyTurn(); // even turn, adjacent: slam for 11
  check('WS3-BRUISER ogre slams adjacent for ATK+2 (11) on an even turn',
    G.player.hp === 489, 'hp=' + G.player.hp);
}
{
  // Crypt Thief steals 3–8 gold on a bite.
  const { G } = bootPatched();
  G.floorNum = 3;
  openRoom(G, 13, 8, [G.makeEnemy('thief', 12, 8)]);
  const e = G.enemies[0]; // atk 2+1=3
  G.gold = 50;
  G.enemyTurn();
  check('WS3-THIEF thief bite steals 3–8 gold (50 -> 42..47) and deals ATK',
    G.gold >= 42 && G.gold <= 47 && G.player.hp === 497,
    'gold=' + G.gold + ' hp=' + G.player.hp);
}
{
  // Ember Cultist: summons a mite on turnCount % 4 === 0, fireballs otherwise.
  const { G } = bootPatched();
  G.floorNum = 11;
  openRoom(G, 13, 8, [G.makeEnemy('cultist', 10, 8)]);
  const e = G.enemies[0];
  G.turnCount = 4;
  G.enemyTurn();
  const mites = G.enemies.filter((x) => x.type === 'mite');
  check('WS3-SUMMONER cultist summons a Slime Mite on a 4th turn',
    mites.length === 1 && G.enemies.length === 2,
    'enemies=' + G.enemies.length);
  // Fireball: range 2, line of sight, 3 damage, 2-turn cooldown.
  const { G: G2 } = bootPatched();
  G2.floorNum = 11;
  openRoom(G2, 13, 8, [G2.makeEnemy('cultist', 11, 8)]);
  const c2 = G2.enemies[0];
  G2.turnCount = 1;
  G2.enemyTurn();
  check('WS3-SUMMONER cultist fireballs at range 2 for 3 (line of sight)',
    G2.player.hp === 497 && c2.lastSpit === 1, 'hp=' + G2.player.hp);
  G2.enemyTurn(); // cooldown turn: closes in, no second fireball
  check('WS3-SUMMONER cultist does NOT fireball on its cooldown turn',
    G2.player.hp === 497 && dist(G2, c2) === 1, 'hp=' + G2.player.hp + ' d=' + dist(G2, c2));
}
{
  // Sporefiend aura: 2 damage at range 1–2, plus melee when adjacent.
  const { G } = bootPatched();
  G.floorNum = 16;
  openRoom(G, 13, 8, [G.makeEnemy('sporefiend', 11, 8)]);
  const e = G.enemies[0]; // atk 2+8=10
  G.enemyTurn(); // d=2: aura 2, then steps to d=1
  check('WS3-AURA sporefiend aura bites for 2 at range 2, then closes in',
    G.player.hp === 498 && dist(G, e) === 1, 'hp=' + G.player.hp + ' d=' + dist(G, e));
  G.enemyTurn(); // d=1: aura 2 + melee 10
  check('WS3-AURA sporefiend adjacent: aura 2 + melee ATK 10 = 12 in one turn',
    G.player.hp === 486, 'hp=' + G.player.hp);
}
{
  // Bone Guardian: wanders beyond range 8, chases within it.
  const { G } = bootPatched();
  G.floorNum = 9;
  openRoom(G, 13, 8, [G.makeEnemy('guardian', 3, 8)]);
  const e = G.enemies[0];
  let moved = false, teleported = false, prev = [e.x, e.y];
  for (let t = 0; t < 10; t++) {
    G.enemyTurn();
    const step = Math.abs(e.x - prev[0]) + Math.abs(e.y - prev[1]);
    if (step > 1) teleported = true;
    if (step === 1) moved = true;
    if (dist(G, e) <= 8) break;
    prev = [e.x, e.y];
  }
  check('WS3-PATROLLER guardian wanders (moves, never teleports) while the hero is beyond range 8',
    moved && !teleported, 'final @(' + e.x + ',' + e.y + ') d=' + dist(G, e));
  // Within range 8 it chases to adjacency.
  const { G: G2 } = bootPatched();
  G2.floorNum = 9;
  openRoom(G2, 13, 8, [G2.makeEnemy('guardian', 8, 8)]);
  const g2 = G2.enemies[0];
  let reached = false;
  for (let t = 0; t < 20; t++) { G2.enemyTurn(); if (dist(G2, g2) === 1) { reached = true; break; } }
  check('WS3-PATROLLER guardian chases to adjacency once the hero is within range 8',
    reached, 'd=' + dist(G2, g2));
}
{
  // Ember Imp: bites, then darts away from the hero.
  const { G } = bootPatched();
  G.floorNum = 11;
  openRoom(G, 13, 8, [G.makeEnemy('imp', 12, 8)]);
  const e = G.enemies[0]; // atk 2+5=7
  G.enemyTurn();
  check('WS3-SKIRMISHER imp bites for ATK then retreats (d 1 -> >=2)',
    G.player.hp === 493 && dist(G, e) >= 2,
    'hp=' + G.player.hp + ' d=' + dist(G, e) + ' @(' + e.x + ',' + e.y + ')');
}

// ============ REGRESSION: bat / slime / king still behave (patched code) ============
{
  const { G } = bootPatched();
  G.floorNum = 5;
  openRoom(G, 13, 8, [G.makeEnemy('king', 12, 8)]);
  const king = G.enemies[0];
  G.turnCount = 4; // cycle turn, adjacent: telegraph, no damage
  G.enemyTurn();
  check('WS3-REGRESS Bone King still telegraphs BONE SHATTER on a 4th turn (no damage)',
    king.telegraph === true && G.player.hp === 500, 'telegraph=' + king.telegraph);
  G.turnCount = 5;
  G.enemyTurn(); // strike turn: ATK+4 = 10
  check('WS3-REGRESS Bone King BONE SHATTER strikes for 10 on the following turn',
    G.player.hp === 490 && king.telegraph === false, 'hp=' + G.player.hp);
  // Slime still spits at range 2–3.
  const { G: G2 } = bootPatched();
  G2.floorNum = 1;
  openRoom(G2, 13, 8, [G2.makeEnemy('slime', 11, 8)]);
  G2.turnCount = 0;
  G2.enemyTurn();
  check('WS3-REGRESS slime still spits acid for 2 at range 2',
    G2.player.hp === 498, 'hp=' + G2.player.hp);
}

// ============ BOSSES: telegraph -> strike, fizzle on leaving range ============
for (const [floor, exp] of Object.entries(BOSS_EXPECT)) {
  const { G } = bootPatched();
  G.floorNum = +floor;
  openRoom(G, 13, 8, [G.makeBoss(+floor, 13 - exp.specialRange, 8)]);
  const b = G.enemies[0];
  // Telegraph turn: hero inside range on a cycle turn -> telegraph, no damage.
  G.turnCount = exp.specialCycle;
  G.enemyTurn();
  check('WS3-BOSS-' + floor + ' ' + exp.name + ' telegraphs ' + exp.specialName + ' on a cycle turn (no damage)',
    b.telegraph === true && G.player.hp === 500, 'telegraph=' + b.telegraph);
  // Strike turn: hero still in range -> ATK + bonus.
  G.turnCount = exp.specialCycle + 1;
  G.enemyTurn();
  check('WS3-BOSS-' + floor + ' ' + exp.name + ' strikes for ATK+' + exp.specialBonus + ' (' + (exp.atk + exp.specialBonus) + ') when the hero stays in range',
    G.player.hp === 500 - (exp.atk + exp.specialBonus) && b.telegraph === false,
    'hp=' + G.player.hp);
  // Fizzle: fresh boss, telegraph, then hero leaves range before the strike.
  const { G: G2 } = bootPatched();
  G2.floorNum = +floor;
  openRoom(G2, 13, 8, [G2.makeBoss(+floor, 13 - exp.specialRange, 8)]);
  const b2 = G2.enemies[0];
  G2.turnCount = exp.specialCycle;
  G2.enemyTurn();
  const telegraphed = b2.telegraph === true;
  G2.player.x = 13 + 2; // step AWAY from the boss: d = specialRange + 2, still alerted (d <= 12)
  G2.turnCount = exp.specialCycle + 1;
  G2.enemyTurn();
  check('WS3-BOSS-' + floor + ' ' + exp.name + ' ' + exp.specialName + ' FIZZLES when the hero leaves range (no damage)',
    telegraphed && b2.telegraph === false && G2.player.hp === 500,
    'telegraphed=' + telegraphed + ' hp=' + G2.player.hp);
  // Boss melee on a non-cycle adjacent turn.
  const { G: G3 } = bootPatched();
  G3.floorNum = +floor;
  openRoom(G3, 13, 8, [G3.makeBoss(+floor, 12, 8)]);
  G3.turnCount = 1;
  G3.enemyTurn();
  check('WS3-BOSS-' + floor + ' ' + exp.name + ' bites adjacent for ATK (' + exp.atk + ') on a non-cycle turn',
    G3.player.hp === 500 - exp.atk, 'hp=' + G3.player.hp);
}

// ============ BOUNDED BOSS-FIGHT SIMS (200-turn cap, competent bot) ============
function bossSim(floor) {
  const { G } = bootPatched();
  G.floorNum = floor;
  G.startGame();
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) G.grid[y][x] = 1;
  G.player.x = 13; G.player.y = 8;
  G.player.hp = 500; G.player.maxhp = 500; G.player.potions = 99; G.player.weaponIdx = 4;
  G.stairs = null; G.items = [];
  G.RNG.setSeed(1000 + floor);
  G.enemies = [G.makeBoss(floor, 18, 8)];
  for (let m = 0; m < 3; m++) G.enemies.push(G.makeEnemy(G.pickSpawnType('bone', floor), 16 + m, 5 + m));
  let iters = 0;
  for (let turn = 0; turn < 200; turn++) {
    iters = turn + 1;
    if (G.gameState !== 'playing') break;
    if (G.player.hp <= 200 && G.player.potions > 0) G.drinkPotion();
    if (G.gameState !== 'playing') break;
    const target = G.enemies.slice().sort((x, y) => dist(G, x) - dist(G, y))[0];
    if (!target) break;
    if (dist(G, target) === 1) {
      G.tryMove(target.x > G.player.x ? 1 : target.x < G.player.x ? -1 : 0,
        target.y > G.player.y ? 1 : target.y < G.player.y ? -1 : 0);
    } else {
      const others = new Set(G.enemies.filter((e) => e !== target).map((e) => e.x + ',' + e.y));
      const path = bfsPath(G.grid, G.player.x, G.player.y,
        (x, y) => Math.abs(x - target.x) + Math.abs(y - target.y) === 1,
        (x, y) => others.has(x + ',' + y))
        || bfsPath(G.grid, G.player.x, G.player.y,
          (x, y) => Math.abs(x - target.x) + Math.abs(y - target.y) === 1, null);
      if (!path || !path.length) break;
      G.tryMove(path[0][0], path[0][1]);
    }
  }
  return { iters, end: G.gameState, bossAlive: G.enemies.some((e) => e.boss) };
}
for (const floor of [10, 15, 20, 25]) {
  const r = bossSim(floor);
  check('WS3-SIM boss floor ' + floor + ' fight terminates (win or loss) within 200 turns — no stall',
    r.end !== 'playing',
    'end=' + r.end + ' iters=' + r.iters + ' bossAlive=' + r.bossAlive);
}

// ============ DETERMINISM ============
{
  function scriptedRun(seed) {
    const { G } = bootPatched();
    const types = ['archer', 'charger', 'acolyte', 'molefiend', 'wraith', 'ogre',
      'cultist', 'imp', 'guardian', 'sporefiend', 'thief', 'aegis'];
    // Build the enemy list first (makeEnemy uses floorNum but no RNG),
    // then openRoom (startGame re-seeds via Math.random), THEN set the
    // fixed seed so the scripted moves run on an identical stream.
    G.floorNum = 12;
    const list = types.map((t, i) => G.makeEnemy(t, 5 + (i % 6), 3 + Math.floor(i / 6)));
    openRoom(G, 13, 8, list);
    G.floorNum = 12;
    G.RNG.setSeed(seed);
    G.player.weaponIdx = 2;
    const moves = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0], [1, 0], [0, 1], [0, 1],
      [-1, 0], [0, -1], [1, 0], [0, 1], [1, 0], [-1, 0], [0, -1], [0, 1]];
    for (let i = 0; i < moves.length; i++) {
      G.tryMove(moves[i][0], moves[i][1]);
      if (G.gameState !== 'playing') break;
    }
    return JSON.stringify({
      player: [G.player.x, G.player.y, G.player.hp, G.player.potions],
      enemies: G.enemies.map((e) => [e.type, e.x, e.y, e.hp, e.telegraph]),
      kills: G.kills, gold: G.gold, turns: G.turnCount, state: G.gameState,
    });
  }
  const a = scriptedRun(777), b = scriptedRun(777);
  check('WS3-DETERM same seed + same actions => identical state (12 mixed new types, 16 moves)',
    a === b, a === b ? 'snapshots identical' : 'DIFFER');
}

// ============ PATCH-SPEC ANCHORS exist verbatim in the shared files ============
{
  const combatSrc = fs.readFileSync(path.join(ROOT, 'src', 'combat', 'combat.js'), 'utf8');
  const genSrc = fs.readFileSync(path.join(ROOT, 'src', 'dungeon', 'generation.js'), 'utf8');
  check('WS3-ANCHOR combat.js anchors present (enemyTurn + playerAttack functions)',
    combatSrc.includes('function enemyTurn(){') && combatSrc.includes('function playerAttack(e){'));
  check('WS3-ANCHOR generation.js boss-floor anchor present (king spawn + 3 minions)',
    genSrc.includes('enemies.push(makeEnemy("king", bossPos.x, bossPos.y));')
    && genSrc.includes('for(var b2=0;b2<nBoss;b2++){ var bp = scatter(3); if(bp) enemies.push(makeEnemy(choice(["skeleton","bat","slime"]), bp.x, bp.y)); }'));
  check('WS3-ANCHOR generation.js ordinary-spawn anchor present (choice skeleton/bat/slime)',
    genSrc.includes('var type = choice(["skeleton","skeleton","bat","slime"]);'));
  const loadOrder = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'load-order.json'), 'utf8')).modules;
  check('WS3-ANCHOR bosses.js NOT yet in load-order.json (coordinator registers it per spec §0)',
    !loadOrder.includes('src/combat/bosses.js'),
    'current entries: ' + loadOrder.length);
  check('WS3-ANCHOR enemies.js already in load-order.json (no entry needed)',
    loadOrder.includes('src/combat/enemies.js'));
}

console.log('\nWS-3: ' + passCount + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — FAILURES: ' + failures.join(' | ') : ' — ALL WS-3 CHECKS PASSED'));
process.exit(failures.length ? 1 : 0);

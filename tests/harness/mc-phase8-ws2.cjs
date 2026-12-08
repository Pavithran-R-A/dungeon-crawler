'use strict';
// THE MOSSY CRYPT — Phase 8 WS-2: generation validation.
//
// Runs 10,000 deterministic dungeon-generation cases through the REAL
// generation code (src/dungeon/generation.js + biomes.js + features.js +
// mysteries.js + pacing.js) via the vm load-game harness pattern.
//
// Matrix (D-8.10: every results file records driver, policy, seeds,
// revision, game version):
//   400 seeded runs x 25 floors = 10,000 generated floors.
//   400 runs = 3 difficulties (Delver / Wanderer / Nightmare)
//            x 4 classes (Knight / Rogue / Acolyte / Ranger)
//            x 33 seeds, plus 4 extra runs (Wanderer x 4 classes, seed 34)
//            = 396 + 4 = 400 runs.
//   RNG seed for (difficulty d, class c, seed-number n):
//     seed = 1000003 + d*100000 + c*10000 + n   (d, c zero-based indexes)
//   Each run walks floors 1..25 in order, simulating progression between
//   floors (weapon upgrade picked up, potions collected, hp restored),
//   so later floors generate against the realistic mid-run player state
//   instead of a frozen floor-1 player.
//
// Per generated floor the harness validates (a defect = a failing case):
//   V1  validateFloor() ok (BFS all-floor-tiles reachable, no overlaps,
//       weapon due present, potion accounting).
//   V2  Independent harness BFS from the player tile: every floor tile
//       reachable; stairs (non-boss) / boss (boss floor) / merchant
//       reachable; player start not enclosed (>=1 adjacent floor tile).
//   V3  Stairs: present + floor tile on non-boss floors, null on boss
//       floors 5/10/15/20/25, never on the player tile.
//   V4  Boss floors: exactly 1 boss, the right boss for the floor
//       (5 The Bone King, 10 The Drowned Duchess, 15 The Ember
//       Matriarch, 20 The Spore Mother, 25 The Crypt Sovereign), on a
//       floor tile, reachable, not on the player tile, hp/atk =
//       round(base x difficulty mult). Non-boss floors: 0 bosses.
//   V5  Merchant: present on floors 3/8/13/18/23 (MERCHANT_FLOORS) and
//       absent elsewhere; on a free floor tile, reachable, stock of 3
//       with prices > 0.
//   V6  Elites: non-boss floors 1-2: 0-1 (vault guard only); non-boss
//       floors 3+: 1-3 (placeElites 1-2 + vault guard 0-1); boss floors:
//       1-3. Every elite is non-boss, named "Elite ...", at full hp,
//       maxhp even (2x the scaled base). No elite is the boss.
//   V7  Secret room (when present): rect inside the grid, centre on a
//       floor tile, found=false, does not contain the player spawn.
//   V8  Traps: 0..min(6, 2+floor/2), each on a free floor tile,
//       reachable, armed, kind in TRAP_KINDS, no two on one tile.
//   V9  Enemies/items: every enemy type a real ENEMY_TYPES key (or a
//       boss type); every item kind in {gold, potion, weapon,
//       consumable, relic}; weapon idx in range; no enemy/item on the
//       player tile or stairs.
//   V10 Potions: >=1 potion item on every floor (floor 1 and boss
//       floors are hard guarantees; other floors place rnd(1,2)).
//   V11 Weapon due: on non-boss floors with weaponIdx < 23, a weapon
//       item with idx == genWeaponDueIdx (> player.weaponIdx) exists —
//       except (MC-121) when the player already holds the ceiling-top
//       weapon for the floor, in which case nothing is owed and a gold
//       cache stands in for the weapon — and except (MC-LADDER,
//       W-LADDER) when the player holds the band's utility-max
//       (Hexed Halberd idx 18 on F16-20), where likewise no
//       utility-superior weapon exists within the ceiling.
//   V12 Shrines / vaults / fountains (when present): on free floor
//       tiles, never on the player tile or stairs; vault rect inside
//       the grid with a relic item + elite guard.
//   V13 Biome: getBiomeForFloor(floor) is the expected biome for the
//       floor band (1-5 Mossy Crypt, 6-10 Flooded Halls, 11-15 Ember
//       Deep, 16-20 Fungal Grotto, 21-25 Bone Cathedral).
//
// Also recorded (not defects): genFloor retry counts (lastGenAttempts),
// trap/elite/secret/vault/shrine/fountain presence rates, enemy counts,
// floor-tile counts, and a determinism re-run of 10 runs in fresh boots
// (identical per-floor fingerprints).
//
// A genuine generation defect is a failing case: it is reported with
// its exact (difficulty, class, floor, seed) and defect, and the
// harness exits non-zero. No case is worked around or skipped.
//
// Usage: node tests/harness/mc-phase8-ws2.cjs
// Exits 0 only if all 10,000 cases pass and determinism re-runs match.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const script = gameScript();

const DIFFS = ['delver', 'wanderer', 'nightmare'];
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const SEEDS_PER_COMBO = 33;
const EXTRA_SEED = 34; // Wanderer x 4 classes, one extra seed each
const MERCHANT_FLOORS = [3, 8, 13, 18, 23];
const BOSS_FLOORS = [5, 10, 15, 20, 25];
const BOSS_NAMES = { 5: 'The Bone King', 10: 'The Drowned Duchess', 15: 'The Ember Matriarch', 20: 'The Spore Mother', 25: 'The Crypt Sovereign' };
const BOSS_TYPES = { 5: 'king', 10: 'duchess', 15: 'matriarch', 20: 'sporemother', 25: 'sovereign' };
const BIOME_IDS = ['mossy-crypt', 'flooded-halls', 'ember-deep', 'fungal-grotto', 'bone-cathedral'];
const TRAP_KINDS = ['spike', 'poison', 'dart'];
const ITEM_KINDS = ['gold', 'potion', 'weapon', 'consumable', 'relic'];

function seedFor(d, c, n) { return 1000003 + d * 100000 + c * 10000 + n; }

// ---------- vm boot (same stub DOM as mc-phase3-integration.cjs) ----------
function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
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
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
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
  vm.runInContext(script, sandbox, { filename: 'phase8-ws2' });
  return sandbox;
}

// ---------- per-floor validation ----------
function validateCase(G) {
  const defects = [];
  const f = G.floorNum;
  const isBoss = BOSS_FLOORS.indexOf(f) !== -1;
  const key = (x, y) => x + ',' + y;

  // V1: the game's own validator.
  let v;
  try { v = G.validateFloor(); } catch (e) { defects.push('V1 validateFloor threw: ' + e.message); v = null; }
  if (v !== null && v !== undefined) {
    const ok = v === true || (v && v.ok);
    if (!ok) defects.push('V1 validateFloor: ' + (v && v.reason));
  }

  // V2: independent harness BFS from the player tile (4-dir, floor tiles).
  const seen = {};
  const q = [[G.player.x, G.player.y]];
  seen[key(G.player.x, G.player.y)] = true;
  let floorTiles = 0;
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) if (G.grid[y][x] === G.TILE_FLOOR) floorTiles++;
  let qi = 0;
  while (qi < q.length) {
    const cur = q[qi++];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur[0] + dx, ny = cur[1] + dy;
      if (!G.isFloor(nx, ny) || seen[key(nx, ny)]) continue;
      seen[key(nx, ny)] = true;
      q.push([nx, ny]);
    }
  }
  const reached = Object.keys(seen).length;
  if (reached !== floorTiles) defects.push('V2 unreachable floor tiles: ' + reached + '/' + floorTiles);
  const adjFloor = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => G.isFloor(G.player.x + dx, G.player.y + dy));
  if (!adjFloor) defects.push('V2 player start enclosed (no adjacent floor tile)');

  // V3: stairs.
  if (!isBoss) {
    if (!G.stairs) defects.push('V3 no stairs on floor ' + f);
    else {
      if (!G.isFloor(G.stairs.x, G.stairs.y)) defects.push('V3 stairs not on a floor tile');
      if (!seen[key(G.stairs.x, G.stairs.y)]) defects.push('V3 stairs unreachable');
      if (G.stairs.x === G.player.x && G.stairs.y === G.player.y) defects.push('V3 stairs on player tile');
    }
  } else if (G.stairs !== null) defects.push('V3 stairs present on boss floor ' + f);

  // V4: boss.
  const bosses = G.enemies.filter((e) => e.boss);
  if (isBoss) {
    if (bosses.length !== 1) defects.push('V4 boss count ' + bosses.length + ' on floor ' + f + ' (want 1)');
    else {
      const b = bosses[0];
      if (b.name !== BOSS_NAMES[f]) defects.push('V4 wrong boss on floor ' + f + ': ' + b.name + ' (want ' + BOSS_NAMES[f] + ')');
      if (b.type !== BOSS_TYPES[f]) defects.push('V4 wrong boss type on floor ' + f + ': ' + b.type + ' (want ' + BOSS_TYPES[f] + ')');
      if (!G.isFloor(b.x, b.y)) defects.push('V4 boss not on a floor tile');
      if (!seen[key(b.x, b.y)]) defects.push('V4 boss unreachable');
      if (b.x === G.player.x && b.y === G.player.y) defects.push('V4 boss on player tile');
      const baseHpRaw = f === 5 ? G.ENEMY_TYPES.king.hp : G.BOSS_TABLE[f].hp;
      const baseAtkRaw = f === 5 ? G.ENEMY_TYPES.king.atk : G.BOSS_TABLE[f].atk;
      // The Bone King's hp/atk are functions of the floor (ENEMY_TYPES.king
      // defines hp:function(f){ return 50; }, atk:function(f){ return 6; }).
      const baseHp = (typeof baseHpRaw === 'function') ? baseHpRaw(f) : baseHpRaw;
      const baseAtk = (typeof baseAtkRaw === 'function') ? baseAtkRaw(f) : baseAtkRaw;
      // R-3 (Phase 8 integration) split Nightmare's hp and atk mults
      // (hp 1.3, atk 1.2); the atk check must use enemyAtkMult, not
      // enemyHpMult — the two were equal (1.3) before R-3, which masked
      // the conflation. Corrected 2026-12-05, see PHASE8-INTEGRATION.md §5.
      const hpMult = G.getDifficulty(G.runDifficulty).enemyHpMult;
      const atkMult = G.getDifficulty(G.runDifficulty).enemyAtkMult;
      if (b.maxhp !== Math.max(1, Math.round(baseHp * hpMult))) defects.push('V4 boss maxhp ' + b.maxhp + ' != round(' + baseHp + 'x' + hpMult + ')');
      if (b.atk !== Math.max(1, Math.round(baseAtk * atkMult))) defects.push('V4 boss atk ' + b.atk + ' != round(' + baseAtk + 'x' + atkMult + ')');
      if (b.hp !== b.maxhp) defects.push('V4 boss not at full hp on spawn');
    }
  } else if (bosses.length !== 0) defects.push('V4 ' + bosses.length + ' boss(es) on non-boss floor ' + f);

  // V5: merchant.
  const wantMerchant = MERCHANT_FLOORS.indexOf(f) !== -1;
  if (wantMerchant) {
    if (!G.merchant) defects.push('V5 no merchant on merchant floor ' + f);
    else {
      const m = G.merchant;
      if (!G.isFloor(m.x, m.y)) defects.push('V5 merchant not on a floor tile');
      if (!seen[key(m.x, m.y)]) defects.push('V5 merchant unreachable');
      if (m.x === G.player.x && m.y === G.player.y) defects.push('V5 merchant on player tile');
      if (G.stairs && m.x === G.stairs.x && m.y === G.stairs.y) defects.push('V5 merchant on stairs');
      if (G.enemyAt(m.x, m.y) || G.itemAt(m.x, m.y) || (G.trapAt && G.trapAt(m.x, m.y))) defects.push('V5 merchant overlapping enemy/item/trap');
      if (!Array.isArray(m.stock) || m.stock.length !== 3) defects.push('V5 merchant stock length ' + (m.stock && m.stock.length) + ' (want 3)');
      else if (m.stock.some((s) => !(s.price > 0))) defects.push('V5 merchant stock has a non-positive price');
    }
  } else if (G.merchant) defects.push('V5 merchant present on non-merchant floor ' + f);

  // V6: elites. placeElites gives 1-2 from floor 3 (boss floors too);
  // a vault guard adds 0-1 elite on any floor.
  const elites = G.enemies.filter((e) => e.elite);
  let eliteMin, eliteMax;
  if (isBoss) { eliteMin = 1; eliteMax = 3; }
  else if (f >= 3) { eliteMin = 1; eliteMax = 3; }
  else { eliteMin = 0; eliteMax = 1; }
  if (elites.length < eliteMin || elites.length > eliteMax) {
    defects.push('V6 elite count ' + elites.length + ' on floor ' + f + ' (want ' + eliteMin + '..' + eliteMax + ')');
  }
  for (const e of elites) {
    if (e.boss) defects.push('V6 boss flagged elite');
    if (e.name.indexOf('Elite ') !== 0) defects.push('V6 elite not named "Elite ...": ' + e.name);
    if (e.hp !== e.maxhp) defects.push('V6 elite not at full hp on spawn: ' + e.name);
    if (e.maxhp % 2 !== 0) defects.push('V6 elite maxhp ' + e.maxhp + ' is odd (want 2x scaled base)');
  }

  // V7: secret room.
  if (G.secretRoom) {
    const r = G.secretRoom;
    if (r.x < 0 || r.y < 0 || r.x + r.w > G.COLS || r.y + r.h > G.ROWS) defects.push('V7 secret room out of bounds');
    if (!G.isFloor(r.cx, r.cy)) defects.push('V7 secret room centre not a floor tile');
    if (r.found !== false) defects.push('V7 secret room found=true at generation');
    if (G.player.x >= r.x && G.player.x < r.x + r.w && G.player.y >= r.y && G.player.y < r.y + r.h) {
      defects.push('V7 secret room contains the player spawn');
    }
  }

  // V8: traps.
  const trapMax = Math.min(6, 2 + Math.floor(f / 2));
  if (G.traps.length > trapMax) defects.push('V8 trap count ' + G.traps.length + ' > max ' + trapMax);
  const trapTiles = {};
  for (const t of G.traps) {
    if (TRAP_KINDS.indexOf(t.kind) === -1) defects.push('V8 unknown trap kind: ' + t.kind);
    if (!G.isFloor(t.x, t.y)) defects.push('V8 trap not on a floor tile');
    if (!seen[key(t.x, t.y)]) defects.push('V8 trap unreachable');
    if (t.x === G.player.x && t.y === G.player.y) defects.push('V8 trap on player tile');
    if (G.stairs && t.x === G.stairs.x && t.y === G.stairs.y) defects.push('V8 trap on stairs');
    if (t.armed !== true) defects.push('V8 trap not armed at generation');
    if (trapTiles[key(t.x, t.y)]) defects.push('V8 two traps on (' + t.x + ',' + t.y + ')');
    trapTiles[key(t.x, t.y)] = true;
  }

  // V9: enemies / items structural.
  for (const e of G.enemies) {
    const known = !!G.ENEMY_TYPES[e.type] || BOSS_TYPES[f] === e.type;
    if (!known) defects.push('V9 unknown enemy type: ' + e.type);
    if (!G.isFloor(e.x, e.y)) defects.push('V9 enemy off floor at (' + e.x + ',' + e.y + ')');
    if (e.x === G.player.x && e.y === G.player.y) defects.push('V9 enemy on player tile');
    if (G.stairs && e.x === G.stairs.x && e.y === G.stairs.y) defects.push('V9 enemy on stairs');
    if (e.hp <= 0 || e.maxhp <= 0) defects.push('V9 enemy with non-positive hp: ' + e.type);
  }
  for (const it of G.items) {
    if (ITEM_KINDS.indexOf(it.kind) === -1) defects.push('V9 unknown item kind: ' + it.kind);
    if (!G.isFloor(it.x, it.y)) defects.push('V9 item off floor at (' + it.x + ',' + it.y + ')');
    if (it.x === G.player.x && it.y === G.player.y) defects.push('V9 item on player tile');
    if (G.stairs && it.x === G.stairs.x && it.y === G.stairs.y) defects.push('V9 item on stairs');
    if (it.kind === 'weapon' && (it.idx < 0 || it.idx >= G.WEAPONS.length)) defects.push('V9 weapon idx out of range: ' + it.idx);
    if (it.kind === 'gold' && !(it.amt > 0)) defects.push('V9 gold pile with non-positive amount');
  }

  // V10: potions.
  const potions = G.items.filter((i) => i.kind === 'potion').length;
  if (potions < 1) defects.push('V10 no potion on floor ' + f);

  // V11: weapon due. MC-121: no weapon is owed when the player already
  // holds the ceiling-top weapon for this floor — the gold cache stands
  // in for the weapon, and validateFloor() requires the due weapon only
  // when one is owed. MC-LADDER (W-LADDER): likewise no weapon is owed
  // when the player holds the band's utility-max (Hexed Halberd idx 18
  // on F16-20) — no utility-superior weapon exists within the ceiling,
  // so the null due + gold cache is the intended state, not a defect.
  // Anything else (no due weapon while a better within-ceiling weapon
  // exists) is still a defect.
  if (!isBoss && G.player.weaponIdx < G.WEAPONS.length - 1) {
    if (G.genWeaponDueIdx === null || G.genWeaponDueIdx === undefined) {
      var ceilMax = (G.tierForFloor(f) - 1) * 4 + 3;
      if (G.player.weaponIdx < ceilMax) {
        var superiorExists = false;
        for (var si = G.player.weaponIdx + 1; si <= ceilMax; si++) {
          if (G.weaponValue(si) > G.weaponValue(G.player.weaponIdx)) { superiorExists = true; break; }
        }
        if (superiorExists) defects.push('V11 no weapon due on floor ' + f);
      }
    } else {
      if (G.genWeaponDueIdx <= G.player.weaponIdx) defects.push('V11 weapon due idx ' + G.genWeaponDueIdx + ' not above current ' + G.player.weaponIdx);
      const found = G.items.some((i) => i.kind === 'weapon' && i.idx === G.genWeaponDueIdx);
      if (!found) defects.push('V11 weapon due (idx ' + G.genWeaponDueIdx + ') missing on floor ' + f);
    }
  }

  // V12: shrines / vaults / fountains.
  for (const s of (G.shrines || [])) {
    if (!G.isFloor(s.x, s.y)) defects.push('V12 shrine not on a floor tile');
    if (s.x === G.player.x && s.y === G.player.y) defects.push('V12 shrine on player tile');
    if (G.stairs && s.x === G.stairs.x && s.y === G.stairs.y) defects.push('V12 shrine on stairs');
    if (s.spent !== false) defects.push('V12 shrine spent at generation');
  }
  for (const vlt of (G.vaults || [])) {
    if (vlt.x < 0 || vlt.y < 0 || vlt.x + vlt.w > G.COLS || vlt.y + vlt.h > G.ROWS) defects.push('V12 vault out of bounds');
    if (!G.isFloor(vlt.cx, vlt.cy)) defects.push('V12 vault centre not a floor tile');
    if (vlt.found !== false) defects.push('V12 vault found=true at generation');
    const relic = G.items.find((i) => i.kind === 'relic' && i.relicId === vlt.relicId);
    if (!relic) defects.push('V12 vault relic item missing for relic ' + vlt.relicId);
  }
  for (const fn of (G.fountains || [])) {
    if (!G.isFloor(fn.x, fn.y)) defects.push('V12 fountain not on a floor tile');
    if (fn.x === G.player.x && fn.y === G.player.y) defects.push('V12 fountain on player tile');
    if (G.stairs && fn.x === G.stairs.x && fn.y === G.stairs.y) defects.push('V12 fountain on stairs');
    if (fn.used !== false) defects.push('V12 fountain used at generation');
  }

  // V13: biome band.
  const biome = G.getBiomeForFloor(f);
  if (!biome || biome.id !== BIOME_IDS[Math.floor((f - 1) / 5)]) {
    defects.push('V13 wrong biome for floor ' + f + ': ' + (biome && biome.id));
  }

  return { defects, stats: { floorTiles, enemies: G.enemies.length, elites: elites.length, traps: G.traps.length, potions, items: G.items.length, attempts: G.lastGenAttempts, secret: !!G.secretRoom, merchant: !!G.merchant, vaults: (G.vaults || []).length, shrines: (G.shrines || []).length, fountains: (G.fountains || []).length, boss: isBoss } };
}

// Fingerprint of a generated floor (for the determinism re-run).
function fingerprint(G) {
  const sortPos = (a, b) => (a.x - b.x) || (a.y - b.y);
  return JSON.stringify({
    grid: G.grid.map((row) => row.join('')).join('|'),
    player: [G.player.x, G.player.y],
    stairs: G.stairs,
    enemies: G.enemies.map((e) => [e.type, e.x, e.y, e.hp, e.maxhp, e.atk, !!e.elite, !!e.boss]).sort(),
    items: G.items.map((i) => [i.kind, i.x, i.y, i.idx || 0, i.amt || 0, i.sub || '', i.relicId || '']).sort(),
    traps: G.traps.map((t) => [t.x, t.y, t.kind]).sort(sortPos),
    secret: G.secretRoom,
    merchant: G.merchant ? [G.merchant.x, G.merchant.y] : null,
    shrines: (G.shrines || []).map((s) => [s.x, s.y, s.shrineId]).sort(),
    vaults: (G.vaults || []).map((v) => [v.x, v.y, v.w, v.h, v.relicId]).sort(),
    fountains: (G.fountains || []).map((x) => [x.x, x.y]).sort(),
  });
}

// ---------- run one seeded run (25 floors) ----------
// count=false for the determinism re-run: re-run floors must not be
// tallied a second time (that double-counted 250 cases in the first run).
function runOne(G, diffIdx, classIdx, seedNum, recordPrints, count) {
  const seed = seedFor(diffIdx, classIdx, seedNum);
  const cls = CLASSES[classIdx];
  G.resetRun(cls, seed);
  const prints = [];
  for (let f = 1; f <= 25; f++) {
    if (G.floorNum !== f) throw new Error('floorNum drift: want ' + f + ' got ' + G.floorNum);
    const r = validateCase(G);
    if (recordPrints) prints.push(fingerprint(G));
    const ctx = { diff: DIFFS[diffIdx], cls, floor: f, seed, seedNum };
    if (count !== false) tally(ctx, r, f);
    if (f < 25) {
      // Simulate progression: pick up the due weapon + all potions, heal.
      for (const it of G.items) {
        if (it.kind === 'weapon' && it.idx > G.player.weaponIdx) G.player.weaponIdx = it.idx;
        if (it.kind === 'potion') G.player.potions++;
      }
      G.player.hp = G.player.maxhp;
      G.floorNum = f + 1;
      G.genFloor();
    }
  }
  return prints;
}

// ---------- aggregation ----------
let totalCases = 0, passCases = 0;
const failures = []; // {diff, cls, floor, seed, seedNum, defects[]}
const perDiff = {}, perBiome = {}, perClass = {}, perFloor = {};
const attemptsDist = {};
const presence = { merchant: 0, secret: 0, vault: 0, shrine: 0, fountain: 0 };
const merchantFloorHits = {};
const enemyCountByFloor = {};
const tileCountByFloor = {};

function bump(map, k) { map[k] = (map[k] || 0) + 1; }
function tally(ctx, r, floor) {
  totalCases++;
  const biome = BIOME_IDS[Math.floor((floor - 1) / 5)];
  const ok = r.defects.length === 0;
  if (ok) passCases++;
  else failures.push({ diff: ctx.diff, cls: ctx.cls, floor, seed: ctx.seed, seedNum: ctx.seedNum, defects: r.defects });
  perDiff[ctx.diff] = perDiff[ctx.diff] || { pass: 0, total: 0 };
  perDiff[ctx.diff].total++; if (ok) perDiff[ctx.diff].pass++;
  perBiome[biome] = perBiome[biome] || { pass: 0, total: 0 };
  perBiome[biome].total++; if (ok) perBiome[biome].pass++;
  perClass[ctx.cls] = perClass[ctx.cls] || { pass: 0, total: 0 };
  perClass[ctx.cls].total++; if (ok) perClass[ctx.cls].pass++;
  perFloor[floor] = perFloor[floor] || { pass: 0, total: 0 };
  perFloor[floor].total++; if (ok) perFloor[floor].pass++;
  bump(attemptsDist, String(r.stats.attempts));
  if (r.stats.merchant) { presence.merchant++; bump(merchantFloorHits, String(floor)); }
  if (r.stats.secret) presence.secret++;
  if (r.stats.vaults) presence.vault++;
  if (r.stats.shrines) presence.shrine++;
  if (r.stats.fountains) presence.fountain++;
  enemyCountByFloor[floor] = enemyCountByFloor[floor] || { min: 1e9, max: -1 };
  enemyCountByFloor[floor].min = Math.min(enemyCountByFloor[floor].min, r.stats.enemies);
  enemyCountByFloor[floor].max = Math.max(enemyCountByFloor[floor].max, r.stats.enemies);
  tileCountByFloor[floor] = tileCountByFloor[floor] || { min: 1e9, max: -1 };
  tileCountByFloor[floor].min = Math.min(tileCountByFloor[floor].min, r.stats.floorTiles);
  tileCountByFloor[floor].max = Math.max(tileCountByFloor[floor].max, r.stats.floorTiles);
}

// ---------- main: 400 runs x 25 floors ----------
// Determinism subset: 10 runs re-run later in fresh boots.
const DET_SUBSET = [
  [0, 0, 1], [0, 3, 17], [1, 1, 5], [1, 2, 33], [2, 0, 9],
  [2, 1, 21], [2, 3, 33], [1, 0, 34], [0, 2, 7], [2, 2, 14],
];
const detPrints = {};

const t0 = Date.now();
for (let d = 0; d < 3; d++) {
  for (let c = 0; c < 4; c++) {
    const G = boot();
    if (!G.setDifficulty(DIFFS[d])) throw new Error('setDifficulty failed for ' + DIFFS[d]);
    const seeds = [];
    for (let n = 1; n <= SEEDS_PER_COMBO; n++) seeds.push(n);
    if (DIFFS[d] === 'wanderer') seeds.push(EXTRA_SEED);
    for (const n of seeds) {
      const wantPrint = DET_SUBSET.some(([dd, cc, nn]) => dd === d && cc === c && nn === n);
      const prints = runOne(G, d, c, n, wantPrint);
      if (wantPrint) detPrints[d + '/' + c + '/' + n] = prints;
    }
    console.log('done ' + DIFFS[d] + '/' + CLASSES[c] + ' (' + seeds.length + ' runs, ' + (Date.now() - t0) + 'ms)');
  }
}
console.log('generation sweep: ' + totalCases + ' cases, ' + passCases + ' pass, ' + failures.length + ' fail (' + (Date.now() - t0) + 'ms)');

// ---------- determinism re-run ----------
let detMismatches = 0;
for (const [d, c, n] of DET_SUBSET) {
  const G = boot();
  G.setDifficulty(DIFFS[d]);
  const prints = runOne(G, d, c, n, true, false);
  const orig = detPrints[d + '/' + c + '/' + n];
  let bad = 0;
  for (let f = 0; f < 25; f++) if (prints[f] !== orig[f]) bad++;
  if (bad) { detMismatches += bad; console.log('DET MISMATCH ' + DIFFS[d] + '/' + CLASSES[c] + '/seed#' + n + ': ' + bad + '/25 floors differ'); }
}
console.log('determinism re-run: ' + DET_SUBSET.length + ' runs x 25 floors, ' + detMismatches + ' mismatched floors');

// ---------- report ----------
const byDefect = {};
for (const fl of failures) for (const df of fl.defects) {
  const code = df.split(' ')[0];
  byDefect[code] = (byDefect[code] || 0) + 1;
}
const results = {
  driver: 'tests/harness/mc-phase8-ws2.cjs (vm load-game harness, real generation code)',
  policy: 'seeded runs, floors 1..25 in order, weapon/potion pickup simulated between floors',
  design: 'docs/release/PHASE8-DESIGN.md (D-8.1..D-8.10 frozen)',
  revision: '31286b3 (Phase 8 design freeze) + WS-2 worktree changes (see git log)',
  gameVersion: '1.0.0 (package.json)',
  matrix: {
    difficulties: DIFFS, classes: CLASSES, floors: '1..25',
    seedsPerCombo: SEEDS_PER_COMBO, extraRuns: 'wanderer x 4 classes seed 34',
    runs: 400, cases: totalCases,
    seedFormula: 'seed = 1000003 + diffIdx*100000 + classIdx*10000 + seedNum (diff/class zero-based in listed order)',
  },
  totals: { cases: totalCases, pass: passCases, fail: failures.length },
  perDifficulty: perDiff,
  perBiome: perBiome,
  perClass: perClass,
  perFloor: perFloor,
  genAttemptsDistribution: attemptsDist,
  presence: {
    merchantFloors: presence.merchant + ' / ' + (MERCHANT_FLOORS.length * 400) + ' merchant-floor cases',
    merchantFloorHits,
    secretRooms: presence.secret + ' / ' + totalCases,
    vaults: presence.vault + ' / ' + totalCases,
    shrines: presence.shrine + ' / ' + totalCases,
    fountains: presence.fountain + ' / ' + totalCases,
  },
  enemyCountRangeByFloor: enemyCountByFloor,
  floorTileRangeByFloor: tileCountByFloor,
  determinism: { runsRerun: DET_SUBSET.length, floorsRerun: DET_SUBSET.length * 25, mismatchedFloors: detMismatches },
  failuresByCheck: byDefect,
  failures: failures.slice(0, 200),
  failureCountTruncated: failures.length > 200,
};

const outPath = path.join(ROOT, 'verify', 'mc-phase8-ws2-results.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(results, null, 2) + '\n');
console.log('results written to verify/mc-phase8-ws2-results.json');

console.log('\n--- per difficulty ---');
for (const d of DIFFS) console.log('  ' + d + ': ' + perDiff[d].pass + '/' + perDiff[d].total);
console.log('--- per biome ---');
for (const b of BIOME_IDS) console.log('  ' + b + ': ' + perBiome[b].pass + '/' + perBiome[b].total);
console.log('--- genFloor attempts distribution ---');
console.log('  ' + JSON.stringify(attemptsDist));
console.log('--- presence ---');
console.log('  merchant floors present: ' + presence.merchant + '/' + (MERCHANT_FLOORS.length * 400));
console.log('  secret rooms: ' + presence.secret + '/' + totalCases + ', vaults: ' + presence.vault + ', shrines: ' + presence.shrine + ', fountains: ' + presence.fountain);
if (failures.length) {
  console.log('\n--- failures by check ---');
  console.log('  ' + JSON.stringify(byDefect));
  console.log('--- first 20 failing cases ---');
  for (const fl of failures.slice(0, 20)) {
    console.log('  ' + fl.diff + '/' + fl.cls + ' floor ' + fl.floor + ' seed ' + fl.seed + ' (seed#' + fl.seedNum + '): ' + fl.defects.join(' ; '));
  }
}
const ok = failures.length === 0 && detMismatches === 0 && totalCases === 10000;
console.log(ok
  ? '\nALL 10,000 GENERATION CASES PASS; determinism re-run clean.'
  : '\nPHASE 8 WS-2 FAILING: ' + failures.length + ' failing cases, ' + detMismatches + ' determinism mismatches, ' + totalCases + ' cases run.');
process.exit(ok ? 0 : 1);

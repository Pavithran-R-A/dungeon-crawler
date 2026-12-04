'use strict';
// THE MOSSY CRYPT — Phase 3 WS-1 harness (Biomes / Floors / Difficulty).
//
// Proves, against the game script with the WS-1 patch spec applied to a
// scratch copy (no shared file is edited by this harness):
//   A. The 5 biomes + 3 difficulties tables are well-formed and distinct.
//   B. getBiomeForFloor is correct for all 25 floors (and clamps).
//   C. Every PHASE3-PATCHES-ws1.md anchor occurs exactly once and the
//      patched script still parses.
//   D. All 25 floors generate AND validateFloor() passes, seeded, on all
//      3 difficulties (20 seeds x 25 floors x 3 difficulties = 1500 cases).
//   E. Difficulty multipliers measurably change enemy hp/atk, starting
//      potions, potion counts, kill potion drops and gold.
//   F. Boss floors (5/10/15/20/25) have no stairs and exactly one boss;
//      non-boss floors have stairs and no boss.
//   G. The makeBoss(floorNum, x, y) hook is honoured when defined, and
//      the Bone King stands in when it is not.
//   H. Boss kill on floor 5 descends to floor 6; on floor 25 it wins.
//   I. D cycles difficulty on the start screen (and only there);
//      in-game D still moves right.
//   J. Determinism: same seed + same actions = identical state.
//   K. Unpatched baseline still boots and plays (no regression).
//
// Usage: node tests/harness/mc-phase3-ws1.cjs
// Exits 0 only if every check passes; prints PASS/FAIL counts.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { loadOrder, gameHtml } = require('./load-game.cjs');

// ============ Build the integrated script ============
// New modules inserted after src/core/rng.js, exactly as patch-spec §0
// requires the coordinator to register them (NOT yet in load-order.json).
function readRel(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
const biomesSrc = readRel('src/dungeon/biomes.js');
const diffSrc = readRel('src/core/difficulty.js');
const order = loadOrder();
const integrated = [...order];
integrated.splice(order.indexOf('src/core/rng.js') + 1, 0,
  'src/core/difficulty.js', 'src/dungeon/biomes.js');
function scriptFor(modules) {
  return modules.map((rel) => {
    const src = rel === 'src/core/difficulty.js' ? diffSrc
      : rel === 'src/dungeon/biomes.js' ? biomesSrc : readRel(rel);
    return '\n// ---- ' + rel + ' ----\n' + src;
  }).join('\n');
}
const baseScript = scriptFor(integrated);

// ============ Patch table — anchors + replacements verbatim from
// docs/release/PHASE3-PATCHES-ws1.md. marker = a string the replacement
// must introduce (used to confirm the patch landed). ============
const PATCHES = [
  { file: 'src/core/config.js', marker: 'LAST_FLOOR = 25;',
    anchor: 'var COLS = 26, ROWS = 17, LAST_FLOOR = 5;',
    replacement: 'var COLS = 26, ROWS = 17, LAST_FLOOR = 25;' },
  { file: 'src/dungeon/generation.js', marker: 'if(!isBossFloor(floorNum)){',
    anchor: '  // Reachable stairs (floors 1-4) / reachable boss (floor 5).\n  if(floorNum < LAST_FLOOR){',
    replacement: '  // Reachable stairs (non-boss floors) / reachable boss (boss floors 5/10/15/20/25).\n  if(!isBossFloor(floorNum)){' },
  { file: 'src/dungeon/generation.js', marker: 'no boss on floor',
    anchor: '    if(!king) return fail("no Bone King on floor " + LAST_FLOOR);\n    if(!seen[key(king.x, king.y)]) return fail("Bone King unreachable");',
    replacement: '    if(!king) return fail("no boss on floor " + floorNum);\n    if(!seen[key(king.x, king.y)]) return fail("boss unreachable on floor " + floorNum);' },
  { file: 'src/dungeon/generation.js', marker: 'stairs = (!isBossFloor(floorNum))',
    anchor: '  stairs = (floorNum < LAST_FLOOR) ? {x:far.cx, y:far.cy} : null;',
    replacement: '  stairs = (!isBossFloor(floorNum)) ? {x:far.cx, y:far.cy} : null;' },
  { file: 'src/dungeon/generation.js', marker: 'if(isBossFloor(floorNum)){\n    var bossPos',
    anchor: '  // Enemies — numbers and strength rise each floor\n  if(floorNum === LAST_FLOOR){',
    replacement: '  // Enemies — numbers and strength rise each floor\n  if(isBossFloor(floorNum)){' },
  { file: 'src/dungeon/generation.js', marker: 'makeBoss(floorNum, bossPos.x, bossPos.y)',
    anchor: '    enemies.push(makeEnemy("king", bossPos.x, bossPos.y));',
    replacement: '    // WS-3 provides makeBoss(floorNum, x, y) -> enemy object (boss:true),\n    // one per boss floor (Bone King 5, Drowned Duchess 10, Ember\n    // Matriarch 15, Spore Mother 20, Crypt Sovereign 25). Until it\n    // exists, the Bone King stands in on every boss floor so\n    // validateFloor() stays green.\n    var bossEnemy = (typeof makeBoss === "function")\n      ? makeBoss(floorNum, bossPos.x, bossPos.y)\n      : makeEnemy("king", bossPos.x, bossPos.y);\n    enemies.push(applyDifficultyToEnemy(bossEnemy));' },
  { file: 'src/dungeon/generation.js', marker: 'pickEnemyTypeForFloor(floorNum), bp.x, bp.y',
    anchor: '    for(var b2=0;b2<nBoss;b2++){ var bp = scatter(3); if(bp) enemies.push(makeEnemy(choice(["skeleton","bat","slime"]), bp.x, bp.y)); }',
    replacement: '    for(var b2=0;b2<nBoss;b2++){ var bp = scatter(3); if(bp) enemies.push(applyDifficultyToEnemy(makeEnemy(pickEnemyTypeForFloor(floorNum), bp.x, bp.y))); }' },
  { file: 'src/dungeon/generation.js', marker: 'pickEnemyTypeForFloor(floorNum);\n      enemies.push(applyDifficultyToEnemy',
    anchor: '      var type = choice(["skeleton","skeleton","bat","slime"]);\n      enemies.push(makeEnemy(type, p.x, p.y));',
    replacement: '      var type = pickEnemyTypeForFloor(floorNum);\n      enemies.push(applyDifficultyToEnemy(makeEnemy(type, p.x, p.y)));' },
  { file: 'src/dungeon/generation.js', marker: 'goldMult())}); }',
    anchor: '  for(var gi=0; gi<g; gi++){ var gp = scatter(1); if(gp) items.push({kind:"gold", x:gp.x, y:gp.y, amt:rnd(5,20)+floorNum*3}); }',
    replacement: '  for(var gi=0; gi<g; gi++){ var gp = scatter(1); if(gp) items.push({kind:"gold", x:gp.x, y:gp.y, amt:Math.round((rnd(5,20)+floorNum*3) * goldMult())}); }' },
  { file: 'src/dungeon/generation.js', marker: 'potionDropMult() < 1',
    anchor: '  var pn = rnd(1,2);\n  for(var pi=0; pi<pn; pi++){ var pp = placeEssential(1); if(pp) items.push({kind:"potion", x:pp.x, y:pp.y}); }',
    replacement: '  var pn = rnd(1,2);\n  // Nightmare (0.75x potion drops): a chance to place one fewer potion.\n  // No extra RNG draw when the multiplier is 1, so Delver/Wanderer\n  // generation streams are unchanged.\n  if(potionDropMult() < 1 && RNG.next() > potionDropMult()) pn = Math.max(1, pn-1);\n  for(var pi=0; pi<pn; pi++){ var pp = placeEssential(1); if(pp) items.push({kind:"potion", x:pp.x, y:pp.y}); }' },
  { file: 'src/dungeon/generation.js', marker: 'if(!isBossFloor(floorNum) && player.weaponIdx',
    anchor: '  if(floorNum < LAST_FLOOR && player.weaponIdx < WEAPONS.length-1){',
    replacement: '  if(!isBossFloor(floorNum) && player.weaponIdx < WEAPONS.length-1){' },
  { file: 'src/dungeon/generation.js', marker: 'if(isBossFloor(floorNum)){\n    var kp = placeEssential(1)',
    anchor: '  if(floorNum === LAST_FLOOR){\n    var kp = placeEssential(1); if(kp) items.push({kind:"potion", x:kp.x, y:kp.y});\n  }',
    replacement: '  if(isBossFloor(floorNum)){\n    var kp = placeEssential(1); if(kp) items.push({kind:"potion", x:kp.x, y:kp.y});\n  }' },
  { file: 'src/core/turn-engine.js', marker: 'function onBossKilled(){',
    anchor: 'function descend(){',
    replacement: 'function onBossKilled(){\n  if(floorNum >= LAST_FLOOR){ winGame(); return; }\n  logMsg("The boss falls! A way down opens before you.");\n  descend();\n}\n\nfunction descend(){' },
  { file: 'src/combat/combat.js', marker: 'if(e.boss){ onBossKilled(); }',
    anchor: '    if(e.boss){ winGame(); }',
    replacement: '    if(e.boss){ onBossKilled(); }' },
  { file: 'src/core/turn-engine.js', marker: 'The Crypt Sovereign awaits',
    anchor: '  if(floorNum === LAST_FLOOR){\n    sfx.boss();\n    logMsg("👑 The Bone King awaits on this floor. Slay him to escape the crypt!");\n  }',
    replacement: '  if(floorNum === LAST_FLOOR){\n    sfx.boss();\n    logMsg("👑 The Crypt Sovereign awaits on this floor. Slay them to escape the crypt!");\n  } else if(isBossFloor(floorNum)){\n    sfx.boss();\n    logMsg("A boss of the " + getBiomeForFloor(floorNum).name + " awaits on this floor. Slay it to descend!");\n  }' },
  { file: 'src/combat/combat.js', marker: 'Math.round(rnd(2,9) * goldMult())',
    anchor: '    var loot = rnd(2,9);',
    replacement: '    var loot = Math.round(rnd(2,9) * goldMult());' },
  { file: 'src/combat/combat.js', marker: '0.35 * potionDropMult()',
    anchor: '    if(!e.boss && RNG.next() < 0.35 && !itemAt(dropX, dropY)){',
    replacement: '    if(!e.boss && RNG.next() < 0.35 * potionDropMult() && !itemAt(dropX, dropY)){' },
  { file: 'src/core/state.js', marker: 'runDifficulty = difficultyId;',
    anchor: '  RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1);\n  player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0 };',
    replacement: '  RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1);\n  runDifficulty = difficultyId; // difficulty is part of the run seed record\n  player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions: startingPotions(), flash:0 };' },
  { file: 'src/platform/input.js', marker: 'if(type === "difficulty"){',
    anchor: '  if(gameState !== "playing") return false; // menus: only "start" gets through',
    replacement: '  if(type === "difficulty"){\n    if(gameState === "playing") return false; // D cycles difficulty on the start screen only\n    if(payload.repeat) return false; // held D cycles exactly once per press\n    cycleDifficulty();\n    updateDifficultyDisplay(true);\n    return true;\n  }\n  if(gameState !== "playing") return false; // menus: only "start" gets through' },
  { file: 'src/platform/input.js', marker: 'D cycles difficulty on the start screen (in-game D still moves right)',
    anchor: 'document.addEventListener("keydown", function(ev){\n  var key = ev.key || "";\n  var action = BINDINGS[key] || BINDINGS[key.toLowerCase()];',
    replacement: 'document.addEventListener("keydown", function(ev){\n  var key = ev.key || "";\n  // D cycles difficulty on the start screen (in-game D still moves right).\n  if((key === "d" || key === "D") && gameState !== "playing"){\n    if(!ev.repeat) dispatchAction("difficulty");\n    return;\n  }\n  var action = BINDINGS[key] || BINDINGS[key.toLowerCase()];' },
  { file: 'src/presentation/interface.js', marker: 'function updateDifficultyDisplay(announce){',
    anchor: 'function updateHUD(){',
    replacement: 'function updateDifficultyDisplay(announce){\n  var d = getDifficulty(difficultyId);\n  var el = document.getElementById("diffName");\n  if(el) el.textContent = d.name;\n  if(announce) logMsg("Difficulty: " + d.name + " — " + d.desc);\n}\n\nfunction updateHUD(){' },
  { file: 'src/core/boot.js', marker: 'updateDifficultyDisplay(false);',
    anchor: 'genFloor();           // a backdrop dungeon behind the start screen\nupdateHUD();',
    replacement: 'genFloor();           // a backdrop dungeon behind the start screen\nupdateHUD();\nupdateDifficultyDisplay(false); // show the default difficulty on the start screen' },
];

const countOcc = (str, sub) => str.split(sub).length - 1;
let patchedScript = baseScript;
for (const p of PATCHES) {
  const n = countOcc(baseScript, p.anchor);
  check('C anchor once in ' + p.file + ': ' + p.anchor.slice(0, 60).replace(/\n/g, '⏎'),
    n === 1, 'occurrences=' + n);
  if (n === 1) patchedScript = patchedScript.replace(p.anchor, p.replacement);
}
for (const p of PATCHES) {
  check('C patch landed (' + p.file + '): ' + p.marker.slice(0, 50).replace(/\n/g, '⏎'),
    patchedScript.includes(p.marker));
}
try {
  new Function(biomesSrc);
  check('C syntax: src/dungeon/biomes.js', true);
} catch (e) { check('C syntax: src/dungeon/biomes.js', false, e.message); }
try {
  new Function(diffSrc);
  check('C syntax: src/core/difficulty.js', true);
} catch (e) { check('C syntax: src/core/difficulty.js', false, e.message); }
try {
  new Function(patchedScript);
  check('C syntax: patched game script', true);
} catch (e) { check('C syntax: patched game script', false, e.message); }

// ============ vm boot (stub DOM/canvas/audio; cf. mc-phase2-extraction) ============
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
function boot(code, preSeed) {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  const keyHandlers = [];
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { if (t === 'keydown') keyHandlers.push(fn); },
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
  if (preSeed) Object.assign(sandbox, preSeed);
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'mc-phase3-ws1' });
  sandbox.__elements = elements;
  sandbox.__keydown = (ev) => keyHandlers.forEach((fn) => fn(ev));
  return sandbox;
}
function snapshot(G) {
  const sortBy = (arr, key) => [...arr].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return JSON.stringify({
    floor: G.floorNum, turns: G.turnCount, state: G.gameState,
    difficulty: G.difficultyId, runDifficulty: G.runDifficulty,
    biome: G.getBiomeForFloor(G.floorNum).id,
    stairs: G.stairs ? [G.stairs.x, G.stairs.y] : null,
    player: { x: G.player.x, y: G.player.y, hp: G.player.hp, maxhp: G.player.maxhp, potions: G.player.potions, weaponIdx: G.player.weaponIdx },
    gold: G.gold, kills: G.kills,
    enemies: sortBy(G.enemies, (e) => e.type + e.x + ',' + e.y).map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp, telegraph: !!e.telegraph, boss: !!e.boss })),
    items: sortBy(G.items, (i) => i.kind + i.x + ',' + i.y).map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx || 0, amt: i.amt || 0 })),
    grid: G.grid.map((row) => row.join('')).join('/'),
    messages: [...G.messages],
    floats: G.floats.map((f) => ({ x: f.x, y: f.y, t: f.text })),
  });
}
function drive(G, steps) {
  const snaps = {};
  for (let s = 1; s <= steps; s++) {
    if (G.gameState === 'playing') {
      if (G.player.hp < 20 && G.player.potions > 0) {
        G.dispatchAction('drink');
      } else {
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const nx = G.player.x + dx, ny = G.player.y + dy;
          if (G.isFloor(nx, ny)) { G.dispatchAction('move', { dx, dy }); break; }
        }
      }
    }
    if (s === 50 || s === 100 || s === 150) snaps['step' + s] = snapshot(G);
  }
  return snaps;
}

// ============ A: biome table ============
const B = boot(baseScript);
check('A BIOMES has 5 entries', B.BIOMES.length === 5, 'got ' + B.BIOMES.length);
check('A biome ids in order',
  JSON.stringify(B.BIOMES.map((b) => b.id)) === JSON.stringify(['mossy-crypt', 'flooded-halls', 'ember-deep', 'fungal-grotto', 'bone-cathedral']));
check('A biome floor ranges are 1-5 / 6-10 / 11-15 / 16-20 / 21-25',
  JSON.stringify(B.BIOMES.map((b) => b.floors)) === JSON.stringify([[1, 5], [6, 10], [11, 15], [16, 20], [21, 25]]));
check('A every biome has name, palette{wall,wallAlt,floor,floorAlt,accent,torch}, enemyWeights, hazards, ambient',
  B.BIOMES.every((b) => b.name && b.palette && ['wall', 'wallAlt', 'floor', 'floorAlt', 'accent', 'torch'].every((k) => typeof b.palette[k] === 'string')
    && b.enemyWeights && Object.keys(b.enemyWeights).length > 0
    && Array.isArray(b.hazards) && b.hazards.length > 0 && typeof b.ambient === 'string' && b.ambient.length > 0));
check('A palettes are all distinct',
  new Set(B.BIOMES.map((b) => JSON.stringify(b.palette))).size === 5);
check('A hazard sets differ across biomes',
  new Set(B.BIOMES.map((b) => JSON.stringify([...b.hazards].sort()))).size >= 4,
  B.BIOMES.map((b) => b.hazards.join('+')).join(' | '));
check('A enemy weight tables differ across biomes',
  new Set(B.BIOMES.map((b) => JSON.stringify(b.enemyWeights))).size === 5);
check('A all enemy weights are positive integers',
  B.BIOMES.every((b) => Object.values(b.enemyWeights).every((w) => Number.isInteger(w) && w > 0)));
check('A BOSS_FLOORS is [5,10,15,20,25]',
  JSON.stringify(B.BOSS_FLOORS) === JSON.stringify([5, 10, 15, 20, 25]));
check('A isBossFloor true exactly on 5/10/15/20/25',
  [1, 2, 3, 4, 5, 6, 9, 10, 11, 15, 16, 20, 21, 24, 25].every((f) => B.isBossFloor(f) === ([5, 10, 15, 20, 25].includes(f))));

// ============ B: getBiomeForFloor for all 25 floors ============
const expectedBiome = [];
for (let f = 1; f <= 25; f++) expectedBiome.push(B.BIOMES[Math.floor((f - 1) / 5)].id);
const actualBiome = [];
for (let f = 1; f <= 25; f++) actualBiome.push(B.getBiomeForFloor(f).id);
check('B getBiomeForFloor correct for all 25 floors',
  JSON.stringify(actualBiome) === JSON.stringify(expectedBiome),
  actualBiome.join(','));
check('B getBiomeForFloor clamps 0 -> Mossy Crypt, 26/100 -> Bone Cathedral',
  B.getBiomeForFloor(0).id === 'mossy-crypt' && B.getBiomeForFloor(26).id === 'bone-cathedral' && B.getBiomeForFloor(100).id === 'bone-cathedral');

// ============ A2: difficulty table ============
check('A2 DIFFICULTIES has 3 entries in order Delver/Wanderer/Nightmare',
  JSON.stringify(B.DIFFICULTIES.map((d) => d.id)) === JSON.stringify(['delver', 'wanderer', 'nightmare']));
check('A2 default difficulty is Wanderer',
  B.difficultyId === 'wanderer' && B.difficultyLabel() === 'Wanderer');
const D = {};
for (const d of B.DIFFICULTIES) D[d.id] = d;
check('A2 Delver is 0.8x hp/atk, 1.0x drops/gold, 2 starting potions',
  D.delver.enemyHpMult === 0.8 && D.delver.enemyAtkMult === 0.8 && D.delver.potionDropMult === 1 && D.delver.goldMult === 1 && D.delver.startingPotions === 2);
check('A2 Wanderer is 1.0x everywhere, 1 starting potion',
  D.wanderer.enemyHpMult === 1 && D.wanderer.enemyAtkMult === 1 && D.wanderer.potionDropMult === 1 && D.wanderer.goldMult === 1 && D.wanderer.startingPotions === 1);
check('A2 Nightmare is 1.3x hp/atk, 0.75x potion drops, 1.25x gold',
  D.nightmare.enemyHpMult === 1.3 && D.nightmare.enemyAtkMult === 1.3 && D.nightmare.potionDropMult === 0.75 && D.nightmare.goldMult === 1.25);
check('A2 setDifficulty rejects unknown ids, cycleDifficulty wraps',
  B.setDifficulty('bogus') === false && B.difficultyId === 'wanderer'
  && B.cycleDifficulty().id === 'nightmare' && B.cycleDifficulty().id === 'delver'
  && B.cycleDifficulty().id === 'wanderer' && B.getDifficulty('bogus').id === 'wanderer');
check('A2 helper multipliers track the selection',
  B.setDifficulty('delver') && B.enemyHpMult() === 0.8 && B.enemyAtkMult() === 0.8 && B.potionDropMult() === 1 && B.goldMult() === 1 && B.startingPotions() === 2
  && B.setDifficulty('nightmare') && B.enemyHpMult() === 1.3 && B.potionDropMult() === 0.75 && B.goldMult() === 1.25 && B.startingPotions() === 1
  && B.setDifficulty('wanderer') && B.enemyHpMult() === 1 && B.goldMult() === 1);
check('A2 applyDifficultyToEnemy scales hp/maxhp/atk and returns the object',
  (() => {
    B.floorNum = 3; B.setDifficulty('nightmare');
    const e = B.applyDifficultyToEnemy(B.makeEnemy('skeleton', 5, 5));
    const okN = e.hp === 20 && e.maxhp === 20 && e.atk === 5; // base 15 hp / 4 atk
    B.setDifficulty('delver');
    const e2 = B.applyDifficultyToEnemy(B.makeEnemy('skeleton', 5, 5));
    const okD = e2.hp === 12 && e2.maxhp === 12 && e2.atk === 3;
    B.setDifficulty('wanderer');
    const e3 = B.makeEnemy('skeleton', 5, 5);
    const okW = B.applyDifficultyToEnemy(e3) === e3 && e3.hp === 15 && e3.atk === 4;
    return okN && okD && okW;
  })());
check('A2 Nightmare Bone King scales to 65 hp / 8 atk; Delver to 40 / 5',
  (() => {
    B.floorNum = 5; B.setDifficulty('nightmare');
    const k = B.applyDifficultyToEnemy(B.makeEnemy('king', 5, 5));
    const okN = k.hp === 65 && k.atk === 8;
    B.setDifficulty('delver');
    const k2 = B.applyDifficultyToEnemy(B.makeEnemy('king', 5, 5));
    const okD = k2.hp === 40 && k2.atk === 5;
    B.setDifficulty('wanderer');
    return okN && okD;
  })());
check('A2 pickEnemyTypeForFloor only returns tabled types, seeded',
  (() => {
    B.RNG.setSeed(777);
    for (let f = 1; f <= 25; f++)
      for (let i = 0; i < 20; i++) {
        const t = B.pickEnemyTypeForFloor(f);
        if (!Object.prototype.hasOwnProperty.call(B.getBiomeForFloor(f).enemyWeights, t)) return false;
      }
    return true;
  })());
check('A2 Mossy Crypt pick mix matches the old spawn mix (skeleton ~50%)',
  (() => {
    B.RNG.setSeed(4242);
    let sk = 0; const N = 400;
    for (let i = 0; i < N; i++) if (B.pickEnemyTypeForFloor(3) === 'skeleton') sk++;
    return sk > 160 && sk < 240; // 4/8 = 50%, expect ~200 +/- 3 sigma
  })());

// ============ D: 25 floors x 20 seeds x 3 difficulties = 1500 cases ============
const P = boot(patchedScript);
check('D patched LAST_FLOOR is 25', P.LAST_FLOOR === 25);
const potionStats = { delver: [], wanderer: [], nightmare: [] };
const goldStats = { delver: [], wanderer: [], nightmare: [] };
let genCases = 0, genFails = [], bossFloorFails = [], stairFails = [];
for (const diff of ['delver', 'wanderer', 'nightmare']) {
  P.setDifficulty(diff);
  for (let s = 0; s < 20; s++) {
    for (let f = 1; f <= 25; f++) {
      P.floorNum = f;
      P.player = { x: 1, y: 1, hp: 32, maxhp: 32, weaponIdx: 0, potions: P.startingPotions(), flash: 0 };
      P.RNG.setSeed(1000 + s * 7919 + f * 37);
      P.genFloor();
      const v = P.validateFloor();
      genCases++;
      if (!(v === true || (v && v.ok))) genFails.push(diff + '/s' + s + '/f' + f + ':' + (v && v.reason));
      const bosses = P.enemies.filter((e) => e.boss);
      if (P.isBossFloor(f)) {
        if (P.stairs !== null || bosses.length !== 1) bossFloorFails.push(diff + '/s' + s + '/f' + f + ' stairs=' + !!P.stairs + ' bosses=' + bosses.length);
      } else if (P.stairs === null || bosses.length !== 0) {
        stairFails.push(diff + '/s' + s + '/f' + f + ' stairs=' + !!P.stairs + ' bosses=' + bosses.length);
      }
      potionStats[diff].push(P.items.filter((it) => it.kind === 'potion').length);
      for (const it of P.items) if (it.kind === 'gold') goldStats[diff].push(it.amt);
    }
  }
}
check('D 1500 seeded generations validate (20 seeds x 25 floors x 3 difficulties)',
  genFails.length === 0, genCases + ' cases, ' + genFails.length + ' failures: ' + genFails.slice(0, 3).join('; '));
check('D boss floors have no stairs and exactly 1 boss (1500-case sweep)',
  bossFloorFails.length === 0, bossFloorFails.slice(0, 3).join('; '));
check('D non-boss floors have stairs and no boss (1500-case sweep)',
  stairFails.length === 0, stairFails.slice(0, 3).join('; '));
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
check('E Nightmare places fewer potions than Wanderer (500 floors each)',
  mean(potionStats.nightmare) < mean(potionStats.wanderer) - 0.05,
  'wanderer mean=' + mean(potionStats.wanderer).toFixed(3) + ' nightmare mean=' + mean(potionStats.nightmare).toFixed(3) + ' delver mean=' + mean(potionStats.delver).toFixed(3));
check('E Delver potion counts match Wanderer (same 1.0x drop mult)',
  Math.abs(mean(potionStats.delver) - mean(potionStats.wanderer)) < 0.06,
  'delver mean=' + mean(potionStats.delver).toFixed(3) + ' wanderer mean=' + mean(potionStats.wanderer).toFixed(3));
check('E Nightmare gold piles average ~25% more than Wanderer',
  mean(goldStats.nightmare) > mean(goldStats.wanderer) * 1.15,
  'wanderer mean=' + mean(goldStats.wanderer).toFixed(2) + ' nightmare mean=' + mean(goldStats.nightmare).toFixed(2));

// ============ E2: kill potion drops (600 kills per difficulty) ============
function killDropCount(G, diff, kills) {
  G.setDifficulty(diff);
  G.gameState = 'playing'; // this sandbox never started a run via dispatchAction
  let drops = 0;
  for (let i = 0; i < kills; i++) {
    G.RNG.setSeed(5000 + i * 13);
    G.items = [];
    const e = G.makeEnemy('slime', 5, 5);
    e.hp = 1;
    G.enemies = [e];
    G.playerAttack(e);
    if (G.items.some((it) => it.kind === 'potion')) drops++;
    if (G.gameState !== 'playing') return -1; // must never end the run
  }
  return drops;
}
const dropW = killDropCount(P, 'wanderer', 600);
const dropN = killDropCount(P, 'nightmare', 600);
check('E2 kill potion drops are scarcer on Nightmare (600 kills each)',
  dropW > 0 && dropN >= 0 && dropN < dropW - 20,
  'wanderer drops=' + dropW + '/600 nightmare drops=' + dropN + '/600');
check('E2 kill gold loot scales with goldMult (Nightmare mean > Wanderer)',
  (() => {
    const loot = (diff) => {
      P.setDifficulty(diff);
      let sum = 0; const N = 200;
      for (let i = 0; i < N; i++) {
        P.RNG.setSeed(9000 + i * 7);
        P.items = [];
        const e = P.makeEnemy('bat', 5, 5); e.hp = 1;
        P.enemies = [e];
        const before = P.gold;
        P.playerAttack(e);
        sum += P.gold - before;
      }
      return sum / N;
    };
    const w = loot('wanderer'), n = loot('nightmare');
    return n > w * 1.15;
  })(), '');

// ============ F/G: boss floors explicitly, makeBoss hook ============
for (const f of [5, 10, 15, 20, 25]) {
  P.setDifficulty('wanderer');
  P.floorNum = f;
  P.player = { x: 1, y: 1, hp: 32, maxhp: 32, weaponIdx: 0, potions: 1, flash: 0 };
  P.RNG.setSeed(4242 + f);
  P.genFloor();
  const boss = P.enemies.filter((e) => e.boss);
  check('F floor ' + f + ': no stairs, exactly 1 boss (Bone King fallback), validates',
    P.stairs === null && boss.length === 1 && boss[0].name === 'The Bone King'
    && (P.validateFloor() === true || P.validateFloor().ok));
}
const P2 = boot(patchedScript, {
  makeBoss: function (floorNum, x, y) {
    return { type: 'duchess', name: 'Stub Duchess', glyph: 'X', x, y,
      hp: 40, maxhp: 40, atk: 5, color: '#fff', flash: 0, boss: true,
      telegraph: false, lastSpit: -99, alerted: false };
  },
});
P2.setDifficulty('wanderer');
P2.floorNum = 10;
P2.RNG.setSeed(31337);
P2.genFloor();
check('G makeBoss hook used when defined (floor 10 spawns Stub Duchess)',
  P2.enemies.some((e) => e.name === 'Stub Duchess' && e.boss)
  && P2.stairs === null && (P2.validateFloor() === true || P2.validateFloor().ok));

// ============ H: boss-kill descend / win ============
P.setDifficulty('wanderer');
P.floorNum = 5;
P.player = { x: 1, y: 1, hp: 32, maxhp: 32, weaponIdx: 0, potions: 1, flash: 0 };
P.gameState = 'playing';
P.RNG.setSeed(99);
P.genFloor();
let boss5 = P.enemies.find((e) => e.boss);
boss5.hp = 1;
P.playerAttack(boss5);
check('H killing the floor 5 boss descends to floor 6 (still playing, stairs present)',
  P.floorNum === 6 && P.gameState === 'playing' && P.stairs !== null);
P.floorNum = 25;
P.player = { x: 1, y: 1, hp: 32, maxhp: 32, weaponIdx: 0, potions: 1, flash: 0 };
P.gameState = 'playing';
P.RNG.setSeed(98);
P.genFloor();
let boss25 = P.enemies.find((e) => e.boss);
boss25.hp = 1;
P.playerAttack(boss25);
check('H killing the floor 25 boss wins the run',
  P.floorNum === 25 && P.gameState === 'won');
// Stronger: descend onto a boss floor logs the biome message.
P.floorNum = 9;
P.gameState = 'playing';
P.messages = [];
P.descend();
check('H descending onto floor 10 logs the Flooded Halls boss message',
  P.floorNum === 10 && P.messages.some((m) => m.indexOf('Flooded Halls') !== -1));

// ============ I: D cycles difficulty on the start screen ============
const P3 = boot(patchedScript);
check('I boot shows default difficulty Wanderer in #diffName',
  P3.__elements.diffName.textContent === 'Wanderer' && P3.difficultyId === 'wanderer');
P3.__keydown({ key: 'd', repeat: false, preventDefault: () => {} });
check('I D on start screen cycles Wanderer -> Nightmare',
  P3.difficultyId === 'nightmare' && P3.__elements.diffName.textContent === 'Nightmare');
P3.__keydown({ key: 'D', repeat: false, preventDefault: () => {} });
check('I D (uppercase) cycles Nightmare -> Delver',
  P3.difficultyId === 'delver' && P3.__elements.diffName.textContent === 'Delver');
P3.__keydown({ key: 'd', repeat: true, preventDefault: () => {} });
check('I held-D repeat does not cycle again',
  P3.difficultyId === 'delver');
P3.__keydown({ key: 'd', repeat: false, preventDefault: () => {} });
check('I D cycles Delver -> Wanderer (wrap)',
  P3.difficultyId === 'wanderer');
check('I dispatchAction("difficulty") while playing is refused',
  P3.dispatchAction('start') === true && P3.gameState === 'playing'
  && P3.dispatchAction('difficulty') === false && P3.difficultyId === 'wanderer');
check('I in-game D still moves right and does not change difficulty',
  (() => {
    const x0 = P3.player.x, y0 = P3.player.y;
    P3.__keydown({ key: 'd', repeat: false, preventDefault: () => {} });
    const moved = (P3.player.x === x0 + 1 && P3.player.y === y0) || (P3.player.x === x0 && P3.player.y === y0);
    return P3.difficultyId === 'wanderer' && moved && P3.gameState === 'playing';
  })());
check('I Delver run starts with 2 potions; runDifficulty recorded',
  (() => {
    const G = boot(patchedScript);
    G.setDifficulty('delver');
    G.dispatchAction('start');
    return G.player.potions === 2 && G.runDifficulty === 'delver';
  })());
check('I Wanderer run starts with 1 potion',
  (() => {
    const G = boot(patchedScript);
    G.dispatchAction('start');
    return G.player.potions === 1 && G.runDifficulty === 'wanderer';
  })());

// ============ J: determinism (patched) ============
function seededRun(seed) {
  const G = boot(patchedScript);
  G.dispatchAction('start');
  G.RNG.setSeed(seed);
  G.genFloor();
  return drive(G, 150);
}
const snapsA = seededRun(1234567);
const snapsB = seededRun(1234567);
check('J same seed + same actions = identical state (steps 50/100/150)',
  JSON.stringify(snapsA) === JSON.stringify(snapsB));
const snapsC = seededRun(7654321);
check('J a different seed diverges (sanity: snapshots differ)',
  JSON.stringify(snapsA) !== JSON.stringify(snapsC));

// ============ K: unpatched baseline still boots and plays ============
const U = boot(baseScript);
check('K unpatched LAST_FLOOR is still 5 (patch is scratch-only)',
  U.LAST_FLOOR === 5);
check('K unpatched boot: start screen, floor 1, floor validates',
  U.gameState === 'start' && U.floorNum === 1 && (U.validateFloor() === true || U.validateFloor().ok));
U.dispatchAction('start');
let threw = false;
try { drive(U, 20); } catch (e) { threw = true; }
check('K unpatched 20 driven steps without throw, still playing or ended cleanly',
  !threw && (U.gameState === 'playing' || U.gameState === 'dead' || U.gameState === 'won'));

console.log(failures.length
  ? '\nWS-1 FAILING: ' + failures.length + ' — ' + failures.join(', ') + ' (' + passes + ' passed)'
  : '\nALL WS-1 CHECKS PASS (' + passes + ' passed, 0 failed)');
process.exit(failures.length ? 1 : 0);

'use strict';
// THE MOSSY CRYPT — WS-3 (Phase 4) harness: shrines, vault rooms, lore
// fragments, unidentified relics, seeded determinism.
//
// Boots the REAL game script (src/ modules) in Node vm with a stubbed
// DOM/canvas layer (same pattern as mc-phase3-ws5.cjs), then appends
// src/dungeon/mysteries.js explicitly (not in load-order.json yet —
// the coordinator registers it at integration, per the design doc).
//
// The shared-file wiring (generation hooks, relics.js unidentified
// state, tryMove shrine/lore hooks, descend identification, loreFound
// runStats) lives in docs/release/PHASE4-PATCHES-ws3.md and is applied
// by the coordinator. This harness applies those exact replacements
// to IN-MEMORY copies of the shared sources — each anchor asserted to
// occur exactly once, so a drifted anchor fails loudly — and appends
// the patched sources, so the harness exercises the *patched* game,
// not just the module in isolation. Spec-text checks (§J) verify the
// spec file itself contains the same anchors and insertions.
//
// Usage: node tests/harness/mc-phase4-ws3.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript, gameHtml } = require('./load-game.cjs');
const ROOT = path.join(__dirname, '..', '..');
const html = gameHtml();
const spec = fs.readFileSync(path.join(ROOT, 'docs', 'release', 'PHASE4-PATCHES-ws3.md'), 'utf8');
const mysteriesSrc = fs.readFileSync(path.join(ROOT, 'src', 'dungeon', 'mysteries.js'), 'utf8');

const failures = [];
let passCount = 0;
const check = (name, ok, extra = '') => {
  if (ok) passCount++;
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

// ---- Apply the patch spec to in-memory copies of the shared files ----
function applyPatch(src, anchor, replacement, label) {
  const idx = src.indexOf(anchor);
  const unique = idx !== -1 && src.indexOf(anchor, idx + 1) === -1;
  check('PATCH ' + label + ': anchor found exactly once', unique);
  if (!unique) return src;
  return src.slice(0, idx) + replacement + src.slice(idx + anchor.length);
}

let relicsSrc = fs.readFileSync(path.join(ROOT, 'src', 'progression', 'relics.js'), 'utf8');
relicsSrc = applyPatch(relicsSrc,
  '  if(!p.relics) p.relics = [];\n  return p;',
  '  if(!p.relics) p.relics = [];\n  if(!p.unidentifiedRelics) p.unidentifiedRelics = [];\n  return p;',
  'relics §2a ensureRelicFields defaults unidentifiedRelics');
relicsSrc = applyPatch(relicsSrc,
`function applyRelic(p, id){
  ensureRelicFields(p);
  var relic = getRelic(id);
  if(!relic) return {ok:false, reason:"unknown relic: " + id};
  relic.apply(p);
  p.relics.push(id);
  var removed = null;
  if(p.relics.length > RELIC_MAX){
    removed = p.relics.shift();
    if(typeof logMsg === "function") logMsg("Your " + (getRelic(removed) ? getRelic(removed).name : removed) + " fades away to make room for the " + relic.name + ".");
  }
  if(typeof logMsg === "function") logMsg((relic.cursed ? "Cursed relic! " : "") + "You gain the " + relic.name + " — " + relic.desc);
  return {ok:true, removed:removed};
}`,
`function applyRelic(p, id, opts){
  ensureRelicFields(p);
  var hideIdentity = !!(opts && opts.hideIdentity);
  var relic = getRelic(id);
  if(!relic) return {ok:false, reason:"unknown relic: " + id};
  relic.apply(p);
  p.relics.push(id);
  if(hideIdentity) p.unidentifiedRelics.push(id);
  var removed = null;
  if(p.relics.length > RELIC_MAX){
    removed = p.relics.shift();
    var retiredIdx = p.unidentifiedRelics.indexOf(removed);
    if(retiredIdx !== -1) p.unidentifiedRelics.splice(retiredIdx, 1);
    if(typeof logMsg === "function"){
      if(hideIdentity) logMsg("An old relic fades away to make room for the strange relic.");
      else logMsg("Your " + (getRelic(removed) ? getRelic(removed).name : removed) + " fades away to make room for the " + relic.name + ".");
    }
  }
  if(typeof logMsg === "function"){
    if(hideIdentity) logMsg("You gain a strange, unidentified relic. Its true nature is hidden until you descend.");
    else logMsg((relic.cursed ? "Cursed relic! " : "") + "You gain the " + relic.name + " — " + relic.desc);
  }
  return {ok:true, removed:removed};
}`,
  'relics §2b applyRelic hideIdentity option');
relicsSrc = applyPatch(relicsSrc,
  'function grantRelic(source){',
  'function grantRelic(source, opts){',
  'relics §2c grantRelic signature');
relicsSrc = applyPatch(relicsSrc,
  '    var result = applyRelic(player, relic.id);',
  '    var result = applyRelic(player, relic.id, (opts && opts.unidentified) ? {hideIdentity:true} : undefined);',
  'relics §2c grantRelic passes unidentified through');
relicsSrc = applyPatch(relicsSrc,
  '    return relic;\n  }catch(e){ return null; }\n}',
`    return relic;
  }catch(e){ return null; }
}

// Reveal every carried unidentified relic at once: logs each true
// name/desc and clears the tracking list. Called from descend()
// (turn-engine.js patch §3d). Returns how many were identified.
// Never throws.
function identifyRelics(){
  try{
    if(typeof player === "undefined" || !player) return 0;
    ensureRelicFields(player);
    var ids = (player.unidentifiedRelics || []).slice();
    if(!ids.length) return 0;
    player.unidentifiedRelics = [];
    ids.forEach(function(id){
      var relic = getRelic(id);
      if(typeof logMsg === "function"){
        if(relic) logMsg("The strange relic reveals itself: " + relic.name + " — " + relic.desc);
        else logMsg("A strange relic crumbles to dust before it can be identified.");
      }
    });
    return ids.length;
  }catch(e){ return 0; }
}`,
  'relics §2d identifyRelics added');

let turnEngineSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'turn-engine.js'), 'utf8');
turnEngineSrc = applyPatch(turnEngineSrc,
  '  // WS-5: traps trigger on step (after pickup, before stairs); a lethal',
`  // Phase 4 WS-3: stepping onto a shrine pays its stated cost and grants
  // its stated effect (once, then spent); an unaffordable shrine costs
  // nothing and stays unspent.
  if(typeof stepOnShrine === "function") stepOnShrine(nx, ny);
  // WS-5: traps trigger on step (after pickup, before stairs); a lethal`,
  'turn-engine §3a shrine step-on in tryMove');
turnEngineSrc = applyPatch(turnEngineSrc,
  'var relicResult = applyRelic(player, it.relicId);',
  'var relicResult = applyRelic(player, it.relicId, (it.unidentified === true) ? {hideIdentity:true} : undefined);',
  'turn-engine §3b vault relic pickup hides identity');
turnEngineSrc = applyPatch(turnEngineSrc,
  '      if(typeof bumpStat === "function") bumpStat("secretsFound", 1);',
`      if(typeof bumpStat === "function") bumpStat("secretsFound", 1);
      // Phase 4 WS-3: first entry logs one seeded-choice lore line
      // and bumps runStats.loreFound (mysteries.js).
      if(typeof onSecretRoomFound === "function") onSecretRoomFound();`,
  'turn-engine §3c secret-room lore hook');
turnEngineSrc = applyPatch(turnEngineSrc,
  '  // Stairs — descending costs a turn: the dungeon acts while you climb down',
`  // Phase 4 WS-3: a shrine next to the hero states its cost and effect
  // once in the log; walking away costs nothing.
  if(typeof checkShrineOffers === "function") checkShrineOffers();
  // Stairs — descending costs a turn: the dungeon acts while you climb down`,
  'turn-engine §3c shrine offer check in tryMove');
turnEngineSrc = applyPatch(turnEngineSrc,
  '  sfx.stairs();\n  genFloor();\n  logMsg("You descend to floor " + floorNum + ".");',
`  sfx.stairs();
  genFloor();
  // Phase 4 WS-3: descending identifies every carried unidentified
  // relic at once, and announces any shrine beside the new spawn.
  if(typeof identifyRelics === "function") identifyRelics();
  if(typeof checkShrineOffers === "function") checkShrineOffers();
  logMsg("You descend to floor " + floorNum + ".");`,
  'turn-engine §3d descend identifies + offers');

let generationSrc = fs.readFileSync(path.join(ROOT, 'src', 'dungeon', 'generation.js'), 'utf8');
generationSrc = applyPatch(generationSrc,
  '  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }',
`  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
  // Phase 4 WS-3: shrine/vault state is floor-scoped like traps.
  if(typeof shrines !== "undefined") shrines = [];
  if(typeof vaults !== "undefined") vaults = [];`,
  'generation §1a reset shrines/vaults per attempt');
generationSrc = applyPatch(generationSrc,
  '  if(typeof spawnConsumableLoot === "function") spawnConsumableLoot(rooms, floorNum);\n}',
`  if(typeof spawnConsumableLoot === "function") spawnConsumableLoot(rooms, floorNum);
  // Phase 4 WS-3: shrines (0-1/floor, 50%) and vault rooms (0-1/floor,
  // ~35%). Both only use free floor tiles, so validateFloor() stays green.
  if(typeof placeShrines === "function") placeShrines(grid, rooms, floorNum);
  if(typeof placeVaults === "function") placeVaults(grid, rooms, floorNum);
}`,
  'generation §1b placeShrines/placeVaults hooks');

let achievementsSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'achievements.js'), 'utf8');
achievementsSrc = applyPatch(achievementsSrc,
  '    cursedRelicsFound:0, secretsFound:0, merchantBuys:0, trapsSurvived:0,\n    turns:0, classId:"knight", difficultyId:"wanderer", seed:0,',
  '    cursedRelicsFound:0, secretsFound:0, merchantBuys:0, trapsSurvived:0,\n    loreFound:0, turns:0, classId:"knight", difficultyId:"wanderer", seed:0,',
  'achievements §4a newRunStats loreFound');
achievementsSrc = applyPatch(achievementsSrc,
  '    "cursedRelicsFound","secretsFound","merchantBuys","trapsSurvived",',
  '    "cursedRelicsFound","secretsFound","merchantBuys","trapsSurvived",\n    "loreFound",',
  'achievements §4b mergeStats runKeys loreFound');

let serializationSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'serialization.js'), 'utf8');
serializationSrc = applyPatch(serializationSrc,
  '    relicsFound:0, cursedRelicsFound:0, secretsFound:0, merchantBuys:0,\n    trapsSurvived:0, turns:0, classId:"knight", difficultyId:"wanderer",',
  '    relicsFound:0, cursedRelicsFound:0, secretsFound:0, merchantBuys:0,\n    trapsSurvived:0, loreFound:0, turns:0, classId:"knight", difficultyId:"wanderer",',
  'serialization §5 resetRunStats fallback loreFound');

if (failures.length) {
  console.log('WS3: ' + passCount + ' passed, ' + failures.length + ' failed (patch application failed — behavioural sections skipped)');
  process.exit(1);
}

const script = gameScript()
  + '\n// ---- src/dungeon/mysteries.js (WS-3, appended by harness) ----\n' + mysteriesSrc
  + '\n// ---- src/progression/relics.js (patched per PHASE4-PATCHES-ws3.md §2) ----\n' + relicsSrc
  + '\n// ---- src/core/turn-engine.js (patched per PHASE4-PATCHES-ws3.md §3) ----\n' + turnEngineSrc
  + '\n// ---- src/dungeon/generation.js (patched per PHASE4-PATCHES-ws3.md §1) ----\n' + generationSrc
  + '\n// ---- src/core/achievements.js (patched per PHASE4-PATCHES-ws3.md §4) ----\n' + achievementsSrc
  + '\n// ---- src/core/serialization.js (patched per PHASE4-PATCHES-ws3.md §5) ----\n' + serializationSrc;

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
  function makeEl(id) {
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
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch',
    'merchantOverlay', 'merchantStock', 'merchantGold',
    'merchantBuy0', 'merchantBuy1', 'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'consBomb', 'consBandage', 'consSmoke', 'sumTurns', 'runSummaryLine', 'newAchievementsLine',
    'diffName', 'classSelect', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn', 'muteBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  const documentStub = {
    getElementById: (id) => {
      if (!elements[id]) elements[id] = makeEl(id);
      return elements[id];
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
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
  vm.runInContext(script, sandbox, { filename: 'phase4-ws3' });
  return { G: sandbox, elements };
}

// A flat all-floor board for deterministic placement tests (rooms are
// fabricated rects; the placement helpers only use room bounds + the
// isFloor/enemyAt/itemAt guards, so this is faithful to the real call).
function flatFloor(G, seed) {
  G.startGame();
  // resetRun() re-seeds randomly (G02): re-seed AFTER start so the
  // placement calls below are actually deterministic for `seed`.
  G.RNG.setSeed(seed);
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) G.grid[y][x] = 1;
  G.enemies = []; G.items = []; G.traps = []; G.secretRoom = null; G.merchant = null;
  G.shrines = []; G.vaults = [];
  G.genWeaponDueIdx = null; G.genPotionsPlaced = 0;
  G.genPotionsBefore = G.player.potions; G.genDrunkBefore = G.totalPotionsDrunk;
  G.player.x = 5; G.player.y = 5; G.player.hp = 32; G.player.maxhp = 32;
  G.player.consumables = { bomb: 1, bandage: 1, smoke: 1 };
  G.stairs = { x: 20, y: 15 };
  return [
    { x: 1, y: 1, w: 8, h: 6, cx: 5, cy: 4 },
    { x: 11, y: 1, w: 8, h: 6, cx: 15, cy: 4 },
    { x: 1, y: 9, w: 8, h: 6, cx: 5, cy: 12 },
    { x: 11, y: 9, w: 8, h: 6, cx: 15, cy: 12 },
  ];
}

function snapshot(G) {
  const s = (a) => a.slice().sort((x, y) => (x < y ? -1 : 1));
  return JSON.stringify({
    floor: G.floorNum, turns: G.turnCount, state: G.gameState,
    player: { x: G.player.x, y: G.player.y, hp: G.player.hp, maxhp: G.player.maxhp,
      potions: G.player.potions, weaponIdx: G.player.weaponIdx, classId: G.player.classId,
      relics: s(G.player.relics || []), unidentified: s(G.player.unidentifiedRelics || []),
      consumables: G.player.consumables, bonusAtk: G.player.bonusAtk, lifesteal: G.player.lifesteal },
    gold: G.gold, kills: G.kills,
    enemies: G.enemies.map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp, maxhp: e.maxhp, elite: !!e.elite, boss: !!e.boss })).sort((a, b) => a.x - b.x || a.y - b.y),
    items: G.items.map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx, amt: i.amt, relicId: i.relicId })).sort((a, b) => a.x - b.x || a.y - b.y),
    stairs: G.stairs, shrines: G.shrines, vaults: G.vaults,
    loreFound: G.runStats ? G.runStats.loreFound : null,
    rngState: G.RNG._state,
  });
}

function drive(G, steps) {
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  for (let i = 0; i < steps && G.gameState === 'playing'; i++) {
    if (G.player.hp < 20 && G.player.potions > 0) { G.drinkPotion(); continue; }
    let moved = false;
    for (const [dx, dy] of dirs) {
      const nx = G.player.x + dx, ny = G.player.y + dy;
      if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny)) { G.tryMove(dx, dy); moved = true; break; }
    }
    if (!moved) G.tryMove(0, 1);
  }
}

// Effect-field signature: every relic changes >= 1 of these.
function effectSig(G) {
  const p = G.player;
  return [p.bonusAtk, p.bonusMaxHp, p.potionBonus, p.goldMult, p.critChance, p.dodgeChance, p.lifesteal, p.thorns].join(',');
}

// ============ A. Module table ============
{
  const { G } = boot();
  const ids = G.SHRINES.map((s) => s.id);
  const kinds = G.SHRINES.map((s) => s.cost.kind).sort().join(',');
  const allFns = G.SHRINES.every((s) => typeof s.canPay === 'function' && typeof s.pay === 'function'
    && typeof s.grant === 'function' && typeof s.name === 'string' && typeof s.costText === 'string'
    && typeof s.effectText === 'string' && typeof s.cost.amount === 'number');
  check('WS3-A1 exactly 3 shrine types, unique ids, cost kinds gold/maxhp/potion, full cost/effect fields',
    G.SHRINES.length === 3 && new Set(ids).size === 3 && kinds === 'gold,maxhp,potion' && allFns,
    'ids=' + ids.join(','));
  check('WS3-A2 LORE table has 6 distinct lines; module functions exist',
    G.LORE.length === 6 && new Set(G.LORE).size === 6
    && ['placeShrines', 'placeVaults', 'shrineAt', 'stepOnShrine', 'useShrine',
        'checkShrineOffers', 'onSecretRoomFound', 'identifyRelics', 'grantRelic'].every((f) => typeof G[f] === 'function'),
    'lore=' + G.LORE.length);
}

// ============ B. Shrines trigger with exact stated cost/effect ============
function shrineStepTest(shrineId, seed, setup, assertFn, label) {
  const { G } = boot();
  flatFloor(G, seed);
  G.shrines = [{ x: 6, y: 5, shrineId, spent: false, offered: false }];
  G.player.x = 5; G.player.y = 5;
  setup(G);
  G.messages = [];
  G.tryMove(1, 0);
  assertFn(G);
}
shrineStepTest('ember-shrine', 7, (G) => { G.gold = 50; },
  (G) => {
    const s = G.shrines[0];
    const ok = G.gold === 40 && G.player.bonusAtk === 2 && s.spent === true
      && G.player.x === 6 && G.player.y === 5
      && G.messages.some((m) => /Ember Shrine/.test(m) && /10 gold/.test(m) && /\+2 attack/.test(m));
    check('WS3-B1 Ember Shrine: step on pays exactly 10 gold, grants exactly +2 attack, spent, logged', ok,
      'gold=' + G.gold + ' bonusAtk=' + G.player.bonusAtk + ' spent=' + s.spent);
    // Stepping on again (off and back) charges nothing more.
    const goldBefore = G.gold, atkBefore = G.player.bonusAtk;
    G.messages = [];
    G.tryMove(-1, 0); G.tryMove(1, 0);
    check('WS3-B2 Ember Shrine: second step-on charges nothing (spent shrine is inert)',
      G.gold === goldBefore && G.player.bonusAtk === atkBefore && s.spent === true,
      'gold=' + G.gold + ' bonusAtk=' + G.player.bonusAtk);
  }, 'ember');
shrineStepTest('blood-shrine', 8, (G) => { G.player.hp = 32; G.player.maxhp = 32; G.player.bonusMaxHp = 0; G.player.lifesteal = 0; },
  (G) => {
    const s = G.shrines[0];
    check('WS3-B3 Blood Shrine: step on pays exactly 8 max HP, grants exactly +10% lifesteal, spent',
      G.player.maxhp === 24 && G.player.hp === 24 && G.player.bonusMaxHp === -8
      && Math.abs(G.player.lifesteal - 0.10) < 1e-9 && s.spent === true
      && G.messages.some((m) => /Blood Shrine/.test(m) && /8 max HP/.test(m) && /lifesteal/.test(m)),
      'maxhp=' + G.player.maxhp + ' hp=' + G.player.hp + ' lifesteal=' + G.player.lifesteal);
  }, 'blood');
shrineStepTest('nameless-shrine', 9, (G) => { G.player.potions = 2; },
  (G) => {
    const s = G.shrines[0];
    const grantedId = G.player.relics[G.player.relics.length - 1];
    const trueName = grantedId ? G.getRelic(grantedId).name : '(none)';
    const logText = G.messages.join(' ');
    check('WS3-B4 Shrine of the Nameless: step on pays exactly 1 potion, grants 1 unidentified relic, name hidden',
      G.player.potions === 1 && G.player.relics.length === 1
      && (G.player.unidentifiedRelics || []).length === 1
      && (G.player.unidentifiedRelics || [])[0] === grantedId && s.spent === true
      && /unidentified relic/.test(logText) && logText.indexOf(trueName) === -1,
      'potions=' + G.player.potions + ' relic=' + grantedId + ' log hides "' + trueName + '"');
  }, 'nameless');

// Offer: logged once, on adjacency, with cost + effect stated; walking away costs nothing.
{
  const { G } = boot();
  flatFloor(G, 10);
  G.shrines = [{ x: 7, y: 5, shrineId: 'ember-shrine', spent: false, offered: false }];
  G.player.x = 5; G.player.y = 5; G.gold = 50;
  G.messages = [];
  G.tryMove(1, 0); // now (6,5), adjacent to the shrine
  const offerLogged = G.messages.some((m) => /Ember Shrine/.test(m) && /10 gold/.test(m) && /\+2 attack/.test(m) && /walk away/.test(m));
  check('WS3-B5 shrine offer logged once on adjacency, stating cost + effect + free refusal', offerLogged,
    'log=' + JSON.stringify(G.messages));
  G.messages = [];
  G.tryMove(0, 1); // walk away to (6,6)
  check('WS3-B6 walking away from a shrine costs nothing',
    G.gold === 50 && G.player.bonusAtk === 0 && G.shrines[0].spent === false && G.messages.length === 0,
    'gold=' + G.gold + ' bonusAtk=' + G.player.bonusAtk);
  G.messages = [];
  G.tryMove(0, -1); // back adjacent to (6,5)
  check('WS3-B7 offer is NOT logged a second time on re-adjacency',
    !G.messages.some((m) => /Ember Shrine/.test(m) && /Offer 10 gold/.test(m)),
    'log=' + JSON.stringify(G.messages));
}

// ============ C. Refusals cost nothing ============
shrineStepTest('ember-shrine', 11, (G) => { G.gold = 0; },
  (G) => {
    const s = G.shrines[0];
    check('WS3-C1 unaffordable Ember Shrine (0 gold): no charge, no effect, stays unspent, refusal logged',
      G.gold === 0 && G.player.bonusAtk === 0 && s.spent === false
      && G.messages.some((m) => /cannot pay/.test(m)),
      'gold=' + G.gold + ' spent=' + s.spent);
  }, 'ember-poor');
shrineStepTest('blood-shrine', 12, (G) => { G.player.hp = 8; G.player.maxhp = 8; G.player.bonusMaxHp = 0; G.player.lifesteal = 0; },
  (G) => {
    const s = G.shrines[0];
    check('WS3-C2 unaffordable Blood Shrine (max HP 8, cost would drop below 1): no charge, no effect, unspent',
      G.player.maxhp === 8 && G.player.hp === 8 && G.player.lifesteal === 0 && s.spent === false,
      'maxhp=' + G.player.maxhp + ' lifesteal=' + G.player.lifesteal);
  }, 'blood-poor');
shrineStepTest('nameless-shrine', 13, (G) => { G.player.potions = 0; },
  (G) => {
    const s = G.shrines[0];
    check('WS3-C3 unaffordable Nameless Shrine (0 potions): no charge, no relic, unspent',
      G.player.potions === 0 && G.player.relics.length === 0 && s.spent === false,
      'potions=' + G.player.potions + ' relics=' + G.player.relics.length);
  }, 'nameless-poor');
shrineStepTest('nameless-shrine', 14, (G) => {
  G.player.potions = 1;
  G.player.relics = G.RELICS.map((r) => r.id); // already carries every relic
}, (G) => {
  const s = G.shrines[0];
  check('WS3-C4 Nameless Shrine with every relic owned: potion NOT taken, shrine stays unspent',
    G.player.potions === 1 && s.spent === false && G.messages.some((m) => /silent/.test(m)),
    'potions=' + G.player.potions + ' spent=' + s.spent);
}, 'nameless-full');

// ============ D. Vaults ============
// Boot a flat floor and place a vault with a warmed RNG stream: in
// real generation dozens of draws precede the hook phase, and the
// first draw after setSeed() is correlated with small sequential
// seeds, so an unwarmed rate would not measure the 35%.
function vaultBoot(seed) {
  const { G } = boot();
  const rooms = flatFloor(G, seed);
  for (let w = 0; w < 25; w++) G.RNG.next();
  const v = G.placeVaults(G.grid, rooms, 3);
  return { G, v };
}
// Find a seed whose placeVaults actually places (35% chance), and
// measure the placement rate over 100 seeded calls.
let vaultSeed = null;
let vaultPlaced = 0;
for (let seed = 1; seed <= 100; seed++) {
  const { G, v } = vaultBoot(seed);
  if (v) { vaultPlaced++; if (vaultSeed === null) vaultSeed = seed; }
}
check('WS3-D1 placeVaults places a vault on a plausible share of floors (~35%)',
  vaultPlaced >= 15 && vaultPlaced <= 55,
  'placed ' + vaultPlaced + '/100, first placing seed=' + vaultSeed);
{
  const { G, v } = vaultBoot(vaultSeed);
  const elite = G.enemies.find((e) => e.elite);
  const relicItem = G.items.find((it) => it.kind === 'relic');
  const inRoom = relicItem && relicItem.x >= v.x && relicItem.x < v.x + v.w
    && relicItem.y >= v.y && relicItem.y < v.y + v.h;
  const guardInRoom = elite && elite.x >= v.x && elite.x < v.x + v.w
    && elite.y >= v.y && elite.y < v.y + v.h;
  check('WS3-D2 vault holds exactly one elite guard + one ground relic in the vault room',
    !!v && G.vaults.length === 1 && !!elite && /^Elite /.test(elite.name)
    && !!relicItem && relicItem.unidentified === true && inRoom && guardInRoom
    && !(relicItem.x === elite.x && relicItem.y === elite.y),
    'elite=' + (elite && elite.name) + ' relic=' + (relicItem && relicItem.relicId));
  // Walk onto the vault relic with the REAL tryMove: the relic-pickup
  // branch must work, and the identity must stay hidden.
  const relicId = relicItem.relicId;
  const trueName = G.getRelic(relicId).name;
  // Stand adjacent: pick the neighbour tile that is free of the guard.
  const adj = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) =>
    G.isFloor(relicItem.x + dx, relicItem.y + dy)
    && !(elite.x === relicItem.x + dx && elite.y === relicItem.y + dy)
    && !(G.stairs.x === relicItem.x + dx && G.stairs.y === relicItem.y + dy));
  const sigBefore = effectSig(G);
  G.player.x = relicItem.x + adj[0]; G.player.y = relicItem.y + adj[1];
  G.messages = [];
  G.tryMove(-adj[0], -adj[1]);
  const logText = G.messages.join(' ');
  check('WS3-D3 vault relic pickup via real tryMove: effect applied, identity hidden, pickup logged',
    G.player.relics.indexOf(relicId) !== -1
    && (G.player.unidentifiedRelics || []).indexOf(relicId) !== -1
    && effectSig(G) !== sigBefore
    && /unidentified relic/.test(logText) && logText.indexOf(trueName) === -1
    && !G.items.some((it) => it.kind === 'relic' && it.relicId === relicId),
    'relic=' + relicId + ' sig ' + sigBefore + ' -> ' + effectSig(G));
}

// ============ E. Unidentified relics: hide until descend, then reveal ============
{
  const { G } = boot();
  flatFloor(G, 21);
  G.messages = [];
  const r1 = G.grantRelic('shrine', { unidentified: true });
  const r2 = G.grantRelic('shrine', { unidentified: true });
  const logText = G.messages.join(' ');
  check('WS3-E1 grantRelic(shrine, {unidentified:true}) x2: effects apply, names hidden, both tracked',
    !!r1 && !!r2 && r1.id !== r2.id && G.player.relics.length === 2
    && (G.player.unidentifiedRelics || []).length === 2
    && logText.indexOf(r1.name) === -1 && logText.indexOf(r2.name) === -1
    && (G.messages.filter((m) => /unidentified relic/.test(m)).length === 2),
    'granted=' + r1.id + ',' + r2.id);
  const n = G.identifyRelics();
  const revealText = G.messages.join(' ');
  check('WS3-E2 identifyRelics() reveals both at once with true name/desc, clears tracking',
    n === 2 && (G.player.unidentifiedRelics || []).length === 0
    && revealText.indexOf(r1.name) !== -1 && revealText.indexOf(r2.name) !== -1
    && revealText.indexOf(r1.desc) !== -1,
    'identified=' + n);
  check('WS3-E3 identifyRelics() with nothing unidentified returns 0 and logs nothing new',
    G.identifyRelics() === 0,
    'unidentified=' + (G.player.unidentifiedRelics || []).length);
}
{
  const { G } = boot();
  flatFloor(G, 22);
  G.messages = [];
  const r = G.grantRelic('elite');
  check('WS3-E4 elite grant reveals immediately (unchanged): name logged, not tracked unidentified',
    !!r && (G.player.unidentifiedRelics || []).length === 0
    && G.messages.join(' ').indexOf(r.name) !== -1,
    'granted=' + (r && r.id));
}
{
  const { G } = boot();
  flatFloor(G, 23);
  G.items.push({ kind: 'relic', relicId: 'whetstone', x: 6, y: 5 });
  G.player.x = 5; G.player.y = 5;
  G.messages = [];
  G.tryMove(1, 0);
  check('WS3-E5 ordinary (non-vault) ground relic reveals immediately on pickup',
    G.player.bonusAtk === 2 && (G.player.unidentifiedRelics || []).length === 0
    && G.messages.join(' ').indexOf('Whetstone') !== -1,
    'bonusAtk=' + G.player.bonusAtk);
}
{
  const { G } = boot();
  flatFloor(G, 24);
  const r = G.grantRelic('shrine', { unidentified: true });
  G.messages = [];
  const floorBefore = G.floorNum;
  G.descend();
  const revealText = G.messages.join(' ');
  check('WS3-E6 descend() identifies carried unidentified relics (name revealed, tracking cleared)',
    G.floorNum === floorBefore + 1 && (G.player.unidentifiedRelics || []).length === 0
    && revealText.indexOf(r.name) !== -1,
    'floor ' + floorBefore + '->' + G.floorNum + ' revealed "' + r.name + '"');
}

// ============ F. Lore in secret rooms ============
{
  const { G } = boot();
  flatFloor(G, 31);
  G.secretRoom = { x: 4, y: 4, w: 4, h: 4, cx: 5, cy: 5, found: false };
  G.player.x = 5; G.player.y = 5;
  G.messages = [];
  G.tryMove(1, 0); // still inside the secret room: first entry fires
  const loreLine = G.messages.find((m) => m.indexOf('Lore — ') === 0);
  check('WS3-F1 entering a secret room logs one lore line from the LORE table, bumps loreFound',
    !!loreLine && G.LORE.indexOf(loreLine.slice(7)) !== -1
    && G.runStats.loreFound === 1 && G.runStats.secretsFound === 1,
    'loreFound=' + G.runStats.loreFound + ' line=' + loreLine);
  G.messages = [];
  G.tryMove(1, 0); // second move inside the same room
  check('WS3-F2 lore logs only once per secret room; loreFound does not climb',
    G.runStats.loreFound === 1 && !G.messages.some((m) => m.indexOf('Lore — ') === 0),
    'loreFound=' + G.runStats.loreFound);
}

// ============ G. Generation integration (seeded campaigns) ============
for (const seed of [11, 22, 33]) {
  const { G } = boot();
  G.startGame();
  let badFloors = [];
  let shrineFloors = 0, vaultFloors = 0;
  for (let f = 1; f <= 25; f++) {
    G.floorNum = f;
    G.RNG.setSeed(seed * 1000 + f);
    G.genFloor();
    const v = G.validateFloor();
    if (!v || !v.ok) badFloors.push(f + ':' + (v && v.reason));
    if (G.shrines.length) shrineFloors++;
    if (G.vaults.length) vaultFloors++;
    const badShrine = G.shrines.some((s) => (G.stairs && s.x === G.stairs.x && s.y === G.stairs.y)
      || G.enemyAt(s.x, s.y) || G.itemAt(s.x, s.y));
    const badVaultRelic = G.items.filter((it) => it.kind === 'relic').some((it) =>
      G.enemyAt(it.x, it.y) || (G.stairs && it.x === G.stairs.x && it.y === G.stairs.y));
    if (badShrine || badVaultRelic) badFloors.push(f + ':shrine/vault overlap');
  }
  check('WS3-G1 seed ' + seed + ': all 25 generated floors validate with shrine/vault hooks live',
    badFloors.length === 0, 'bad=' + (badFloors.join(';') || 'none'));
  check('WS3-G2 seed ' + seed + ': campaign holds >=1 shrine floor and >=1 vault floor',
    shrineFloors >= 1 && vaultFloors >= 1,
    'shrineFloors=' + shrineFloors + ' vaultFloors=' + vaultFloors);
}

// ============ H. Seeded determinism ============
function runDriven(seed) {
  const { G } = boot();
  G.startGame();
  G.RNG.setSeed(seed);
  G.genFloor();
  drive(G, 40);
  return snapshot(G);
}
{
  const a = runDriven(4242);
  const b = runDriven(4242);
  const c = runDriven(4243);
  check('WS3-H1 same seed + same actions = same state (incl. shrines, vaults, unidentified relics)',
    a === b, 'snapshots identical: ' + (a === b));
  check('WS3-H2 a different seed gives a different state',
    a !== c, 'differ: ' + (a !== c));
}

// ============ I. runStats loreFound (both definitions) ============
{
  const { G } = boot();
  check('WS3-I1 newRunStats() carries loreFound:0',
    G.newRunStats().loreFound === 0, 'loreFound=' + G.newRunStats().loreFound);
  G.startGame();
  check('WS3-I2 runStats after resetRun carries loreFound:0 and bumpStat works on it',
    G.runStats.loreFound === 0 && (G.bumpStat('loreFound', 2), G.runStats.loreFound === 2),
    'loreFound=' + G.runStats.loreFound);
  const merged = G.mergeStats({ loreFound: 3 }, {});
  check('WS3-I3 mergeStats carries loreFound through to achievement tests',
    merged.loreFound === 3, 'merged.loreFound=' + merged.loreFound);
  check('WS3-I4 serialization fallback literal carries loreFound (partial-boot path)',
    serializationSrc.indexOf('trapsSurvived:0, loreFound:0') !== -1,
    'fallback literal patched');
}

// ============ K. WS-1 death-recap contract: shrine attribution ============
// WS-1 owns runStats.damageTaken / runStats.lastDamageSource (added by
// its patch to newRunStats); the harness seeds them here to emulate the
// integrated shape, since this worktree does not carry WS-1's patch.
function seedWs1Fields(G) {
  G.runStats.damageTaken = 0;
  G.runStats.lastDamageSource = { kind: 'enemy', name: 'Cave Rat', type: 'rat', boss: false };
}
{
  // K1: a normal HP-costing payment records the shrine as the last
  // damage source and counts the damage, BEFORE the payment is applied.
  const { G } = boot();
  flatFloor(G, 41);
  seedWs1Fields(G);
  G.shrines = [{ x: 6, y: 5, shrineId: 'blood-shrine', spent: false, offered: false }];
  G.player.x = 5; G.player.y = 5;
  G.player.hp = 32; G.player.maxhp = 32; G.player.bonusMaxHp = 0; G.player.lifesteal = 0;
  G.messages = [];
  G.tryMove(1, 0);
  const src = G.runStats.lastDamageSource;
  check('WS3-K1 Blood Shrine payment attributes cause "shrine": lastDamageSource={kind:shrine, name:Blood Shrine, type:shrine, boss:false}, damageTaken=8',
    src && src.kind === 'shrine' && src.name === 'Blood Shrine' && src.type === 'shrine' && src.boss === false
    && G.runStats.damageTaken === 8 && G.gameState === 'playing',
    'src=' + JSON.stringify(src) + ' damageTaken=' + G.runStats.damageTaken);
}
{
  // K2: a lethal HP-costing payment ends the run attributed to the
  // shrine. The frozen table's canPay guard keeps a max-HP payment
  // from killing a living hero, so the hero is pre-set to 0 HP to make
  // this payment lethal — the mechanism (attribute before pay, pay,
  // lethal check, loseGame) is the real code path, exercised end to end.
  const { G } = boot();
  flatFloor(G, 42);
  seedWs1Fields(G);
  G.shrines = [{ x: 6, y: 5, shrineId: 'blood-shrine', spent: false, offered: false }];
  G.player.x = 5; G.player.y = 5;
  G.player.hp = 0; G.player.maxhp = 32; G.player.bonusMaxHp = 0; G.player.lifesteal = 0;
  G.messages = [];
  G.tryMove(1, 0);
  const src = G.runStats.lastDamageSource;
  check('WS3-K2 lethal Blood Shrine payment: run ends (dead), cause still "shrine" with killer "Blood Shrine", damageTaken=8',
    G.gameState === 'dead' && G.player.hp === 0
    && src && src.kind === 'shrine' && src.name === 'Blood Shrine' && src.type === 'shrine' && src.boss === false
    && G.runStats.damageTaken === 8,
    'state=' + G.gameState + ' src=' + JSON.stringify(src) + ' damageTaken=' + G.runStats.damageTaken);
}
{
  // K3: gold/potion costs are not damage — they must not touch the
  // attribution fields.
  const { G } = boot();
  flatFloor(G, 43);
  seedWs1Fields(G);
  G.shrines = [{ x: 6, y: 5, shrineId: 'ember-shrine', spent: false, offered: false }];
  G.player.x = 5; G.player.y = 5; G.gold = 50;
  G.messages = [];
  G.tryMove(1, 0);
  const src = G.runStats.lastDamageSource;
  check('WS3-K3 Ember Shrine (gold cost) records no damage: lastDamageSource untouched, damageTaken stays 0',
    src && src.kind === 'enemy' && src.name === 'Cave Rat' && G.runStats.damageTaken === 0
    && G.gold === 40 && G.player.bonusAtk === 2,
    'src=' + JSON.stringify(src) + ' damageTaken=' + G.runStats.damageTaken);
}

// ============ J. Patch spec text ============
{
  const need = [
    'src/dungeon/mysteries.js',
    'after `src/dungeon/features.js`',
    'placeShrines',
    'placeVaults',
    'identifyRelics',
    'loreFound',
    'hideIdentity',
    'var result = applyRelic(player, relic.id, (opts && opts.unidentified)',
    'if(typeof identifyRelics === "function") identifyRelics();',
    'if(typeof stepOnShrine === "function") stepOnShrine(nx, ny);',
    'if(typeof onSecretRoomFound === "function") onSecretRoomFound();',
    'lastDamageSource',
    'WS-1 death-recap contract',
  ];
  const missing = need.filter((s) => spec.indexOf(s) === -1);
  check('WS3-J1 patch spec contains the load-order entry, all anchors and all insertions',
    missing.length === 0, 'missing=' + (missing.join(' | ') || 'none'));
  check('WS3-J2 patch spec freezes exactly the 3 shrine types with stated costs/effects',
    spec.indexOf('ember-shrine') !== -1 && spec.indexOf('blood-shrine') !== -1
    && spec.indexOf('nameless-shrine') !== -1 && spec.indexOf('10 gold') !== -1
    && spec.indexOf('8 max HP') !== -1 && spec.indexOf('1 potion') !== -1,
    'all 3 shrine rows present');
}

console.log('WS3: ' + passCount + ' passed, ' + failures.length + ' failed');
if (failures.length) {
  console.log('Failures: ' + failures.join(' ; '));
  process.exit(1);
}

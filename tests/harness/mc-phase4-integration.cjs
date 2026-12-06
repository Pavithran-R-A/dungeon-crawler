'use strict';
// THE MOSSY CRYPT — Phase 4 integration harness.
//
// Proves the MERGED Phase 4 game (all six workstreams integrated by the
// coordinator) works end-to-end in the real game script — NO in-memory
// patch application: the per-workstream harnesses (mc-phase4-ws1..6)
// verified each workstream's module + patch applicability BEFORE
// integration; their patch-application sections are spent once the
// patches are applied (anchors consumed, modules registered) and are
// superseded by this harness. Where a WS harness fails against the
// integrated tree only because it re-applies an already-applied patch
// in-memory (or its negative controls assume the unpatched tree), that
// is recorded in docs/release/PHASE4-INTEGRATION.md — the behaviour
// itself is proven here, directly against the merged game.
//
//   A. Load order (33 modules, exact dependency order) + index.html
//      script tags mirror + all new element ids present; boot + draw
//      with shrine/fountain glyphs does not throw.
//   B. Daily: same UTC date => same seed => same dungeon; daily-best
//      recorded; Y key / Daily button route through the dispatcher.
//   C. Seeded runs: player-entered seed reproduces the same dungeon;
//      pending seed consumed once.
//   D. Shrines: all 3 types pay the stated cost and grant the stated
//      effect; refusal costs nothing; adjacency offer is logged.
//   E. Vaults: >=1 shrine and >=1 vault reachable per campaign;
//      vault elite kill grants a relic; vault ground relic pickup
//      hides its identity.
//   F. Unidentified relics: hidden until descend, then revealed;
//      merchant/elite grants reveal immediately.
//   G. Lore: first secret-room entry logs a lore line + loreFound.
//   H. Fountain: heals 10 once per floor, not at full health; relief
//      gap <= 4 and relic-source gap <= 3 over campaigns (pacing audit).
//   I. HUD objective line: boss floor vs ordinary floor.
//   J. Boons: achievement-gated unlock (live flow), apply on run
//      start, cycle with U, display, locked boon never applies.
//   K. Death recap: combat / trap / blast / boss / shrine causes name
//      the true killer; competence + personal bests + build summary
//      lines render on the end screen.
//   L. R-1 blast kills: elite relic, boss descend (floor 5) / win
//      (floor 25), hero-killed-by-blast never descends; no chain
//      reactions, no splitter children; coordinator follow-on guard:
//      40/40 blast descends correct AND 0 wall potions.
//   M. Determinism with all systems on: same seed + actions = same
//      state (shrines, vaults, fountains, relief tracking, runStats).
//   N. Generation validation: 25 floors x 3 difficulties x 14 seeds
//      = 1,050 seeded cases, every floor validates.
//   O. Serialization: unidentified relics + new runStats fields
//      survive a save/load round-trip; dailyBest + unlock flags
//      survive a meta round-trip.
//
// Usage: node tests/harness/mc-phase4-integration.cjs
// Exits 0 only if every check passes.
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

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const html = gameHtml();
const script = gameScript();

// ---------- stub DOM (mc-phase3-integration pattern + Phase 4 ids) ----------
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

const PHASE4_IDS = ['boonLine', 'dailyInfo', 'seedInput', 'dailyBtn',
  'buildSummaryLine', 'deathRecapLine', 'competenceLine', 'personalBestsLine',
  'objectiveLine'];

function boot(opts) {
  opts = opts || {};
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'].concat(PHASE4_IDS);
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');

  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, opts),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', opts),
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
  vm.runInContext(script, sandbox, { filename: 'phase4-integration' });
  return { G: sandbox, docHandlers, elements };
}

function keydown(ctx, key) {
  const ev = { key, preventDefault: () => {} };
  (ctx.docHandlers.keydown || []).forEach((fn) => fn(ev));
}
function snapshot(G) {
  return JSON.stringify({
    floor: G.floorNum, turns: G.turnCount, state: G.gameState,
    player: { x: G.player.x, y: G.player.y, hp: G.player.hp, maxhp: G.player.maxhp,
      potions: G.player.potions, weaponIdx: G.player.weaponIdx, classId: G.player.classId,
      relics: [...(G.player.relics || [])],
      unidentifiedRelics: [...(G.player.unidentifiedRelics || [])],
      consumables: G.player.consumables || null,
      bonusAtk: G.player.bonusAtk || 0, lifesteal: G.player.lifesteal || 0 },
    gold: G.gold, kills: G.kills,
    enemies: [...G.enemies].sort((a, b) => (a.type + a.x + ',' + a.y < b.type + b.x + ',' + b.y ? -1 : 1))
      .map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp, maxhp: e.maxhp, elite: !!e.elite, boss: !!e.boss })),
    items: [...G.items].sort((a, b) => (a.kind + a.x + ',' + a.y < b.kind + b.x + ',' + b.y ? -1 : 1))
      .map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx || 0, amt: i.amt || 0, rid: i.relicId || null, unid: !!i.unidentified })),
    stairs: G.stairs, traps: (G.traps || []).length, merchant: !!G.merchant,
    shrines: (G.shrines || []).map((s) => ({ x: s.x, y: s.y, id: s.shrineId, spent: !!s.spent })),
    vaults: (G.vaults || []).length,
    fountains: (G.fountains || []).map((f) => ({ x: f.x, y: f.y, used: !!f.used })),
    lastReliefFloor: (typeof G.lastReliefFloor !== 'undefined') ? G.lastReliefFloor : null,
    runStats: G.runStats ? { kills: G.runStats.kills, goldEarned: G.runStats.goldEarned,
      bossesSlain: G.runStats.bossesSlain, relicsFound: G.runStats.relicsFound,
      damageDealt: G.runStats.damageDealt, damageTaken: G.runStats.damageTaken,
      dodges: G.runStats.dodges, overheal: G.runStats.overheal,
      loreFound: G.runStats.loreFound,
      lastDamageSource: G.runStats.lastDamageSource || null } : null,
    rngState: G.RNG._state,
  });
}
// Fixed deterministic policy (Phase 3 drive): drink when hurt and able,
// else step toward the first open direction (right, down, left, up).
function drive(G, steps) {
  for (let s = 1; s <= steps; s++) {
    if (G.gameState !== 'playing') break;
    if (G.player.hp < 20 && G.player.potions > 0) {
      G.dispatchAction('drink');
    } else {
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const nx = G.player.x + dx, ny = G.player.y + dy;
        if (G.isFloor(nx, ny)) { G.dispatchAction('move', { dx, dy }); break; }
      }
    }
  }
}
// First free floor tile adjacent to the player (for manual placements).
function adjacentFreeTile(G) {
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const x = G.player.x + dx, y = G.player.y + dy;
    if (G.isFloor(x, y) && !G.enemyAt(x, y) && !(G.stairs && G.stairs.x === x && G.stairs.y === y)) {
      return { x, y, dx, dy };
    }
  }
  return null;
}
function clearField(G) {
  G.enemies = []; G.items = []; G.traps = [];
  G.shrines = []; G.vaults = []; G.fountains = [];
  G.merchant = null; G.merchantOpen = false; G.secretRoom = null;
}
function freshRun(G, cls, seed) {
  if (typeof seed !== 'undefined') G.resetRun(cls || 'knight', seed);
  else G.startGame();
  clearField(G);
  return G;
}

// ============ A. Load order + HTML + boot + glyphs ============
{
  const EXPECTED = ['src/core/config.js', 'src/core/rng.js', 'src/core/difficulty.js',
    'src/dungeon/biomes.js', 'src/progression/classes.js', 'src/progression/equipment.js',
    'src/progression/relics.js', 'src/core/state.js', 'src/core/achievements.js',
    'src/platform/persistence.js', 'src/core/daily.js', 'src/progression/unlocks.js',
    'src/presentation/audio.js', 'src/dungeon/generation.js', 'src/dungeon/pathfinding.js',
    'src/dungeon/features.js', 'src/dungeon/mysteries.js', 'src/progression/pacing.js',
    'src/combat/enemies.js', 'src/combat/bosses.js', 'src/combat/combat.js',
    'src/progression/economy.js', 'src/core/turn-engine.js', 'src/core/serialization.js',
    'src/progression/recap.js', 'src/presentation/sprites.js', 'src/presentation/sprites-tiles.js', 'src/presentation/sprites-entities.js', 'src/presentation/sprites-items.js', 'src/presentation/interface.js', 'src/presentation/renderer.js',
    'src/platform/input.js', 'src/core/boot.js'];
  const order = loadOrder();
  check('A1 load-order.json lists 33 modules in the required dependency order',
    JSON.stringify(order) === JSON.stringify(EXPECTED), 'got ' + order.length + ' modules');
  const tagOrder = [...html.matchAll(/<script src="\.\.\/(src\/[^"]+\.js)"><\/script>/g)].map((m) => m[1]);
  check('A2 index.html script tags mirror load-order.json (33, same order)',
    JSON.stringify(tagOrder) === JSON.stringify(EXPECTED), 'got ' + tagOrder.length + ' tags');
  for (const id of PHASE4_IDS) {
    check('A3 index.html contains #' + id, html.includes('id="' + id + '"'));
  }
  const ctxA = boot();
  const vA = ctxA.G.validateFloor();
  check('A4 boot reaches the start screen, floor 1 validates',
    ctxA.G.gameState === 'start' && (vA === true || (vA && vA.ok)),
    'state=' + ctxA.G.gameState + ' validate=' + JSON.stringify(vA));
  // Shrine + fountain glyphs draw without throwing (coordinator (b), WS-4 §6).
  const GA = ctxA.G;
  GA.startGame();
  const t = adjacentFreeTile(GA);
  GA.shrines = [{ x: t.x, y: t.y, shrineId: 'ember-shrine', spent: false, offered: false }];
  GA.fountains = [{ x: t.x, y: t.y, used: false }];
  let drawOk = true;
  try { GA.draw(16); GA.draw(32); } catch (e) { drawOk = false; }
  check('A5 draw() with an unspent shrine + live fountain does not throw', drawOk);
  GA.shrines[0].spent = true; GA.fountains[0].used = true;
  try { GA.draw(48); } catch (e) { drawOk = false; }
  check('A6 draw() with a spent shrine + dry fountain does not throw', drawOk);
}

// ============ B. Daily runs ============
{
  const ctxB = boot();
  const G = ctxB.G;
  check('B1 dailySeedForDate(2026-12-04 UTC) is 20261204 (frozen YYYYMMDD integer)',
    G.dailySeedForDate(new Date(Date.UTC(2026, 11, 4))) === 20261204);
  check('B2 dailySeedForDate is pure: same UTC date, different Date objects, same seed',
    G.dailySeedForDate(new Date(Date.UTC(2026, 11, 4, 0, 0, 0)))
    === G.dailySeedForDate(new Date(Date.UTC(2026, 11, 4, 23, 59, 59))));
  check('B3 different UTC dates give different daily seeds',
    G.dailySeedForDate(new Date(Date.UTC(2026, 11, 4)))
    !== G.dailySeedForDate(new Date(Date.UTC(2026, 11, 5))));
  // Same daily seed => same dungeon (two independent boots).
  const seed = G.dailySeedForDate(new Date(Date.UTC(2026, 11, 4)));
  const b1 = boot(); b1.G.resetRun('knight', seed);
  const snap1 = snapshot(b1.G);
  const b2 = boot(); b2.G.resetRun('knight', seed);
  const snap2 = snapshot(b2.G);
  check('B4 same daily seed reproduces the identical dungeon (two boots)',
    snap1 === snap2);
  // startDailyRun uses today's UTC seed, through the dispatcher.
  const today = G.dailySeedForDate(new Date());
  const b3 = boot();
  const okDaily = b3.G.dispatchAction('daily');
  check('B5 dispatchAction("daily") starts a run on today\'s daily seed',
    okDaily === true && b3.G.gameState === 'playing' && b3.G.getRunSeed() === today,
    'seed=' + b3.G.getRunSeed() + ' today=' + today);
  check('B6 daily run is refused while a run is already playing',
    b3.G.dispatchAction('daily') === false);
  // Y key starts the daily run from the start screen.
  const b4 = boot();
  keydown(b4, 'y');
  check('B7 Y key starts the daily run from the start screen',
    b4.G.gameState === 'playing' && b4.G.getRunSeed() === today);
  // Daily-best is recorded only for a GENUINE daily run, via endRun
  // (MC-075/076 contract update, ws-mc9-economy-daily: the old
  // resetRun('knight', today) path is the custom-seed path and no
  // longer records — a run counts as daily only via startDailyRun).
  const b5 = boot(); b5.G.resetMeta(); b5.G.achievements.reset();
  b5.G.startDailyRun();
  b5.G.kills = 3;
  b5.G.endRun(false);
  const best = b5.G.getDailyBest();
  check('B8 daily-best recorded for a genuine daily run (floor 1, 3 kills, lost)',
    best && best.floorsReached === 1 && best.kills === 3 && best.won === false,
    JSON.stringify(best));
  // MC-075: a custom-seed run whose seed equals today's date does NOT record.
  const b5b = boot(); b5b.G.resetMeta(); b5b.G.achievements.reset();
  b5b.G.setPendingSeed(today);
  b5b.G.startGame();
  b5b.G.kills = 9;
  b5b.G.endRun(false);
  check('B8b custom-seed run with today\'s date seed never touches the daily best (MC-075)',
    b5b.G.getRunSeed() === today && b5b.G.getDailyBest() === null,
    'seed=' + b5b.G.getRunSeed() + ' today=' + today);
  // A random-seeded run never touches the daily best.
  const b6 = boot(); b6.G.resetMeta(); b6.G.achievements.reset();
  b6.G.resetRun('knight', 424242);
  b6.G.kills = 9;
  b6.G.endRun(false);
  check('B9 a non-daily run never touches the daily best',
    b6.G.getDailyBest() === null);
  // updateDailyDisplay shows today's true seed + the fixed daily
  // config (MC-076: the copy now reads 'Daily run — Knight,
  // Wanderer, no starting boon — seed <today> ...').
  const b7 = boot(); b7.G.updateDailyDisplay();
  check('B10 daily display shows today\'s seed + fixed daily config',
    b7.elements.dailyInfo.textContent.indexOf('seed ' + today) !== -1
    && b7.elements.dailyInfo.textContent.indexOf('Knight, Wanderer, no starting boon') !== -1,
    b7.elements.dailyInfo.textContent);
}

// ============ C. Seeded runs ============
{
  const c1 = boot(); c1.G.resetRun('knight', 777); drive(c1.G, 40);
  const s1 = snapshot(c1.G);
  const c2 = boot(); c2.G.resetRun('knight', 777); drive(c2.G, 40);
  const s2 = snapshot(c2.G);
  check('C1 same player-entered seed + same actions = same state',
    s1 === s2);
  const c3 = boot(); c3.G.resetRun('knight', 778); drive(c3.G, 40);
  check('C2 a different seed diverges', snapshot(c3.G) !== s1);
  // Pending seed: typed once, consumed once, later restart is random.
  const c4 = boot();
  c4.G.setPendingSeed(123456);
  check('C3 setPendingSeed stores the typed seed',
    c4.G.getPendingSeed() === 123456);
  c4.G.startGame();
  check('C4 startGame consumes the pending seed (run uses it)',
    c4.G.getRunSeed() === 123456 && c4.G.getPendingSeed() === null);
  check('C5 parseSeedInput rejects junk, accepts plain digits',
    c4.G.parseSeedInput('12x') === null && c4.G.parseSeedInput('-5') === null
    && c4.G.parseSeedInput('') === null && c4.G.parseSeedInput('777') === 777);
}

// ============ D. Shrines ============
{
  const ctxD = boot(); const G = ctxD.G;
  // Ember Shrine: 10 gold -> +2 attack.
  freshRun(G, 'knight', 1001);
  G.gold = 20;
  let t = adjacentFreeTile(G);
  G.shrines = [{ x: t.x, y: t.y, shrineId: 'ember-shrine', spent: false, offered: false }];
  const atkBefore = G.player.bonusAtk;
  G.dispatchAction('move', { dx: t.dx, dy: t.dy });
  check('D1 Ember Shrine: stepping on pays 10 gold, grants +2 attack, spends the shrine',
    G.gold === 10 && G.player.bonusAtk === atkBefore + 2 && G.shrines[0].spent === true,
    'gold=' + G.gold + ' bonusAtk=' + G.player.bonusAtk);
  // Refusal: unaffordable shrine costs nothing and stays unspent.
  freshRun(G, 'knight', 1002);
  G.gold = 5;
  t = adjacentFreeTile(G);
  G.shrines = [{ x: t.x, y: t.y, shrineId: 'ember-shrine', spent: false, offered: false }];
  G.dispatchAction('move', { dx: t.dx, dy: t.dy });
  check('D2 Ember Shrine refusal: 5 gold cannot pay 10 — no cost, shrine unspent',
    G.gold === 5 && G.player.bonusAtk === 0 && G.shrines[0].spent === false);
  // Blood Shrine: 8 max HP -> +10% lifesteal.
  freshRun(G, 'knight', 1003);
  t = adjacentFreeTile(G);
  G.shrines = [{ x: t.x, y: t.y, shrineId: 'blood-shrine', spent: false, offered: false }];
  const maxBefore = G.player.maxhp;
  G.dispatchAction('move', { dx: t.dx, dy: t.dy });
  check('D3 Blood Shrine: pays 8 max HP, grants +10% lifesteal',
    G.player.maxhp === maxBefore - 8 && G.player.lifesteal === 0.10 && G.shrines[0].spent === true,
    'maxhp=' + G.player.maxhp + ' lifesteal=' + G.player.lifesteal);
  // Shrine of the Nameless: 1 potion -> one strange, unidentified relic.
  freshRun(G, 'knight', 1004);
  const potBefore = G.player.potions;
  t = adjacentFreeTile(G);
  G.shrines = [{ x: t.x, y: t.y, shrineId: 'nameless-shrine', spent: false, offered: false }];
  G.dispatchAction('move', { dx: t.dx, dy: t.dy });
  check('D4 Nameless Shrine: pays 1 potion, grants one unidentified relic',
    G.player.potions === potBefore - 1 && G.player.relics.length === 1
    && (G.player.unidentifiedRelics || []).length === 1 && G.shrines[0].spent === true,
    'potions=' + G.player.potions + ' relics=' + JSON.stringify(G.player.relics));
  // Adjacency offer: the cost/effect is stated in the log before committing.
  freshRun(G, 'knight', 1005);
  G.gold = 20;
  // Place the shrine two tiles away and step one tile toward it, so the
  // hero ends adjacent (dist 1) without stepping on it.
  let shrine2 = null, step2 = null;
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const x1 = G.player.x + dx, y1 = G.player.y + dy;
    const x2 = G.player.x + 2 * dx, y2 = G.player.y + 2 * dy;
    if (G.isFloor(x1, y1) && G.isFloor(x2, y2)
        && !(G.stairs && G.stairs.x === x1 && G.stairs.y === y1)) {
      shrine2 = { x: x2, y: y2 }; step2 = { dx, dy }; break;
    }
  }
  G.shrines = [{ x: shrine2.x, y: shrine2.y, shrineId: 'ember-shrine', spent: false, offered: false }];
  G.messages = [];
  G.dispatchAction('move', step2);
  const offerLogged = G.messages.join(' ').indexOf('Ember Shrine') !== -1
    && G.messages.join(' ').indexOf('10 gold') !== -1;
  check('D5 adjacency offer states the shrine cost in the log before committing',
    offerLogged && G.shrines[0].spent === false,
    G.messages.join(' | '));
}

// ============ E. Vaults ============
{
  // >=1 shrine and >=1 vault reachable per campaign (seeded campaigns).
  let campaignsWithShrine = 0, campaignsWithVault = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const ctxE = boot(); const G = ctxE.G;
    G.resetRun('knight', seed * 7919);
    let sawShrine = false, sawVault = false;
    for (let f = 1; f <= 25; f++) {
      G.floorNum = f;
      G.genFloor();
      if ((G.shrines || []).length > 0) sawShrine = true;
      if ((G.vaults || []).length > 0) sawVault = true;
    }
    if (sawShrine) campaignsWithShrine++;
    if (sawVault) campaignsWithVault++;
  }
  check('E1 every seeded campaign (8/8) holds >=1 shrine',
    campaignsWithShrine === 8, campaignsWithShrine + '/8');
  check('E2 every seeded campaign (8/8) holds >=1 vault',
    campaignsWithVault === 8, campaignsWithVault + '/8');
  // Vault mechanics: elite guard kill grants a relic; ground relic hides identity.
  const ctxV = boot(); const G = ctxV.G;
  freshRun(G, 'knight', 2001);
  let t = adjacentFreeTile(G);
  const elite = G.makeElite(G.makeEnemy('skeleton', t.x, t.y));
  elite.hp = 2; elite.maxhp = 2;
  G.enemies = [elite];
  const relicsBefore = G.player.relics.length;
  G.playerAttack(elite);
  check('E3 vault elite kill grants a relic (onEliteKilled) and records the elite kill',
    G.player.relics.length === relicsBefore + 1 && G.runStats.eliteKills === 1,
    'relics=' + G.player.relics.length + ' eliteKills=' + G.runStats.eliteKills);
  // Ground vault relic: step on it, identity hidden.
  // NOTE (Phase 8 integration, F-2 fix): the E3 elite kill above now
  // correctly bumps runStats.relicsFound (the F-2 bug meant it did
  // not), so E4 asserts the pickup adds ONE more, not a total of 1.
  // The old `=== 1` encoded the bug; corrected 2026-12-05, see
  // PHASE8-INTEGRATION.md §5.
  t = adjacentFreeTile(G);
  G.items = [{ kind: 'relic', relicId: 'lucky-coin', x: t.x, y: t.y, unidentified: true }];
  const foundBeforeE4 = G.runStats.relicsFound;
  const logBefore = G.messages.join(' ');
  G.dispatchAction('move', { dx: t.dx, dy: t.dy });
  const logAfter = G.messages.join(' ');
  check('E4 vault ground relic pickup applies hidden (unidentifiedRelics tracks it)',
    G.player.relics.indexOf('lucky-coin') !== -1
    && (G.player.unidentifiedRelics || []).indexOf('lucky-coin') !== -1
    && G.runStats.relicsFound === foundBeforeE4 + 1,
    'relics=' + JSON.stringify(G.player.relics) + ' relicsFound ' + foundBeforeE4 + ' -> ' + G.runStats.relicsFound);
  check('E5 vault pickup log never names the hidden relic',
    logAfter.indexOf('Lucky Coin') === -1
    && logAfter.indexOf('strange, unidentified relic') !== -1,
    logAfter);
}

// ============ F. Unidentified relics ============
{
  const ctxF = boot(); const G = ctxF.G;
  freshRun(G, 'knight', 3001);
  G.messages = [];
  const granted = G.grantRelic('shrine', { unidentified: true });
  check('F1 shrine grant with {unidentified:true} returns a relic and hides it',
    granted && (G.player.unidentifiedRelics || []).length === 1
    && G.player.relics.length === 1,
    'granted=' + (granted && granted.id));
  check('F2 the hidden grant log never names the relic',
    G.messages.join(' ').indexOf(granted.name) === -1
    && G.messages.join(' ').indexOf('strange, unidentified relic') !== -1);
  // Descend identifies it: true name revealed, tracking cleared.
  G.messages = [];
  const floorBefore = G.floorNum;
  G.descend();
  check('F3 descend() identifies every carried unidentified relic at once',
    (G.player.unidentifiedRelics || []).length === 0 && G.floorNum === floorBefore + 1);
  check('F4 identification log reveals the true name',
    G.messages.join(' ').indexOf('reveals itself: ' + granted.name) !== -1,
    G.messages.join(' | '));
  // Merchant / elite grants reveal immediately, unchanged.
  G.messages = [];
  const g2 = G.grantRelic('elite');
  check('F5 elite grant reveals immediately (name in the log, never hidden)',
    g2 && G.messages.join(' ').indexOf(g2.name) !== -1
    && (G.player.unidentifiedRelics || []).length === 0);
}

// ============ G. Lore ============
{
  const ctxG = boot(); const G = ctxG.G;
  freshRun(G, 'knight', 4001);
  // Craft a secret room the hero stands inside; stepping anywhere triggers entry.
  G.secretRoom = { x: G.player.x - 1, y: G.player.y - 1, w: 3, h: 3,
    cx: G.player.x, cy: G.player.y, found: false };
  const loreBefore = G.runStats.loreFound;
  G.messages = [];
  const t = adjacentFreeTile(G);
  G.dispatchAction('move', { dx: t.dx, dy: t.dy });
  check('G1 first secret-room entry logs a lore line and bumps loreFound',
    G.runStats.loreFound === loreBefore + 1
    && G.messages.some((m) => m.indexOf('Lore — ') === 0)
    && G.secretRoom.found === true,
    'loreFound=' + G.runStats.loreFound);
  const loreAfterFirst = G.runStats.loreFound;
  G.dispatchAction('move', { dx: -t.dx, dy: -t.dy });
  check('G2 re-entering the same secret room logs no second lore line',
    G.runStats.loreFound === loreAfterFirst);
}

// ============ H. Fountain + relief pacing ============
{
  const ctxH = boot(); const G = ctxH.G;
  // Fountain heals exactly 10 HP once per floor.
  freshRun(G, 'knight', 5001);
  G.player.hp = 20;
  let t = adjacentFreeTile(G);
  G.fountains = [{ x: t.x, y: t.y, used: false }];
  G.dispatchAction('move', { dx: t.dx, dy: t.dy });
  check('H1 fountain step-on heals 10 HP and runs dry',
    G.player.hp === 30 && G.fountains[0].used === true, 'hp=' + G.player.hp);
  G.player.hp = 15;
  G.dispatchAction('move', { dx: -t.dx, dy: -t.dy });
  G.dispatchAction('move', { dx: t.dx, dy: t.dy });
  check('H2 a dry fountain heals nothing on a second step',
    G.player.hp === 15);
  // At full health the fountain is not consumed.
  freshRun(G, 'knight', 5002);
  t = adjacentFreeTile(G);
  G.fountains = [{ x: t.x, y: t.y, used: false }];
  const hpFull = G.player.hp;
  G.dispatchAction('move', { dx: t.dx, dy: t.dy });
  check('H3 stepping on a fountain at full health wastes nothing (still usable)',
    G.player.hp === hpFull && G.fountains[0].used === false);
  // Relief tracking resets with a fresh run.
  G.resetRun('knight', 5003);
  check('H4 resetRun resets relief tracking (lastReliefFloor 0, no fountains)',
    G.lastReliefFloor === 0 && (G.fountains || []).length === 0,
    'lastReliefFloor=' + G.lastReliefFloor + ' fountains=' + (G.fountains || []).length);
  // Pacing audit over 15 campaigns: relief gap <= 4, relic gap <= 3.
  const audit = G.pacingAudit([101, 202, 303, 404, 505], ['delver', 'wanderer', 'nightmare']);
  check('H5 pacing audit: 15 campaigns, relief gap <= 4 floors',
    audit.ok && audit.campaigns === 15 && audit.maxReliefGap <= 4,
    'campaigns=' + audit.campaigns + ' maxReliefGap=' + audit.maxReliefGap
    + ' failures=' + JSON.stringify(audit.failures));
  check('H6 pacing audit: relic-source gap <= 3 floors for floors >= 3',
    audit.maxRelicGap <= 3, 'maxRelicGap=' + audit.maxRelicGap);
}

// ============ I. HUD objective line ============
{
  const ctxI = boot(); const G = ctxI.G;
  G.startGame();
  G.updateHUD();
  check('I1 objective line on floor 1: "Find the stairs down — floor 1 of 25"',
    ctxI.elements.objectiveLine.textContent === 'Find the stairs down — floor 1 of 25',
    ctxI.elements.objectiveLine.textContent);
  G.floorNum = 5;
  G.genFloor();
  G.updateHUD();
  check('I2 objective line on a boss floor names the boss ("Slay the Bone King to descend")',
    ctxI.elements.objectiveLine.textContent === 'Slay the Bone King to descend',
    ctxI.elements.objectiveLine.textContent);
  G.floorNum = 10;
  G.genFloor();
  G.updateHUD();
  check('I3 objective line on floor 10 names its boss',
    ctxI.elements.objectiveLine.textContent === 'Slay the Drowned Duchess to descend',
    ctxI.elements.objectiveLine.textContent);
  G.floorNum = 7;
  G.genFloor();
  G.updateHUD();
  check('I4 objective line returns to the stairs goal off boss floors',
    ctxI.elements.objectiveLine.textContent === 'Find the stairs down — floor 7 of 25',
    ctxI.elements.objectiveLine.textContent);
}

// ============ J. Boons ============
{
  const ctxJ = boot(); const G = ctxJ.G;
  G.resetMeta(); G.achievements.reset();
  // Live flow: drinking the 5th potion unlocks potion-chugger, and the
  // fireAchievementEvent hook unlocks Trail Rations in the same run.
  G.startGame();
  G.runStats.potionsDrunk = 5; G.totalPotionsDrunk = 5;
  const ev = G.fireAchievementEvent('potion');
  check('J1 live flow: potion event unlocks potion-chugger AND the Trail Rations boon',
    ev.indexOf('potion-chugger') !== -1 && G.isBoonUnlocked('trail-rations'),
    'events=' + JSON.stringify(ev));
  check('J2 the boon flag persists in meta.unlocks (survives a meta round-trip)',
    (() => {
      const m1 = G.loadMeta();
      const has = !!(m1.unlocks && m1.unlocks['trail-rations']);
      G.saveMeta(G.loadMeta());
      const m2 = G.loadMeta();
      return has && !!(m2.unlocks && m2.unlocks['trail-rations']);
    })());
  // Selecting Trail Rations applies +1 potion on the next run start.
  G.setSelectedBoon('trail-rations');
  G.startGame();
  check('J3 selected boon applies on run start (Knight 2 -> 3 potions)',
    G.player.potions === 3, 'potions=' + G.player.potions);
  // U cycles the selection on the start screen only.
  const b2 = boot(); b2.G.resetMeta(); b2.G.achievements.reset();
  b2.G.checkUnlocks(b2.G.mergeStats(b2.G.newRunStats(), b2.G.newTotals()));
  // Unlock two boons by stats so cycling has somewhere to go.
  const st = b2.G.mergeStats(b2.G.newRunStats(), b2.G.newTotals());
  st.potionsDrunk = 5; st.floorsReached = 5;
  b2.G.checkUnlocks(st);
  b2.G.updateBoonDisplay();
  check('J4 unlocked boons are listed on the start screen with the selected one starred',
    b2.elements.boonLine.textContent.indexOf('Trail Rations') !== -1
    && b2.elements.boonLine.textContent.indexOf('Iron Constitution') !== -1,
    b2.elements.boonLine.textContent);
  const selBefore = b2.G.getSelectedBoon();
  b2.G.dispatchAction('cycle-boon');
  check('J5 dispatchAction("cycle-boon") cycles the selection on the start screen',
    b2.G.getSelectedBoon() !== selBefore, selBefore + ' -> ' + b2.G.getSelectedBoon());
  keydown(b2, 'u');
  check('J6 U key cycles the boon (keyboard route through the dispatcher)',
    b2.G.getSelectedBoon() !== selBefore);
  b2.G.startGame();
  const selPlaying = b2.G.getSelectedBoon();
  b2.G.dispatchAction('cycle-boon');
  check('J7 cycle-boon is inert while a run is playing (start screen only)',
    b2.G.getSelectedBoon() === selPlaying);
  // A locked boon can never be applied, even if selected by force.
  const b3 = boot(); b3.G.resetMeta(); b3.G.achievements.reset();
  b3.G.selectedBoonId = 'trail-rations'; // bypass the setSelectedBoon guard
  b3.G.startGame();
  check('J8 a locked boon never applies on run start',
    b3.G.player.potions === 2, 'potions=' + b3.G.player.potions);
  // Double-apply on the same player is a no-op.
  const b4 = boot(); b4.G.resetMeta(); b4.G.achievements.reset();
  const st4 = b4.G.mergeStats(b4.G.newRunStats(), b4.G.newTotals());
  st4.potionsDrunk = 5;
  b4.G.checkUnlocks(st4);
  b4.G.setSelectedBoon('trail-rations');
  b4.G.startGame();
  const r1 = b4.G.applyStartingBoon(b4.G.player);
  check('J9 applyStartingBoon is a no-op once the boon is already applied (boonApplied guard)',
    r1.ok === false && b4.G.player.potions === 3, 'potions=' + b4.G.player.potions);
}

// ============ K. Death recap ============
{
  // Combat death names the killer.
  const k1 = boot(); const G1 = k1.G;
  freshRun(G1, 'knight', 6001);
  const skel = G1.makeEnemy('skeleton', G1.player.x + 1, G1.player.y);
  G1.enemies = [skel];
  G1.player.hp = 3;
  G1.enemyDamagePlayer(skel, 5);
  check('K1 combat death: recap names the Skeleton, cause combat',
    k1.elements.deathRecapLine.textContent.indexOf('Skeleton') !== -1
    && k1.elements.deathRecapLine.textContent.indexOf('Slain by the Skeleton') !== -1,
    k1.elements.deathRecapLine.textContent);
  check('K2 combat death: competence line reports damage dealt',
    k1.elements.competenceLine.textContent.indexOf('You dealt') !== -1,
    k1.elements.competenceLine.textContent);
  check('K3 combat death: personal bests line renders',
    k1.elements.personalBestsLine.textContent.indexOf('Personal bests:') !== -1,
    k1.elements.personalBestsLine.textContent);
  // Trap death names the trap.
  const k2 = boot(); const G2 = k2.G;
  freshRun(G2, 'knight', 6002);
  G2.player.hp = 1;
  const t2 = adjacentFreeTile(G2);
  G2.traps = [{ x: t2.x, y: t2.y, kind: 'spike', armed: true, triggered: false }];
  G2.dispatchAction('move', { dx: t2.dx, dy: t2.dy });
  check('K4 trap death: recap names the Spike Trap, cause trap',
    k2.elements.deathRecapLine.textContent.indexOf('Spike Trap') !== -1
    && k2.elements.deathRecapLine.textContent.indexOf('Slain by a Spike Trap') !== -1,
    k2.elements.deathRecapLine.textContent);
  // Blast death names the explosion.
  const k3 = boot(); const G3 = k3.G;
  freshRun(G3, 'knight', 6003);
  G3.player.hp = 4;
  const t3 = adjacentFreeTile(G3);
  const wisp = G3.makeEnemy('wisp', t3.x, t3.y);
  wisp.hp = 1; wisp.maxhp = 1;
  G3.enemies = [wisp];
  G3.playerAttack(wisp);
  check('K5 blast death: recap names the explosion, cause exploder',
    G3.gameState === 'dead'
    && k3.elements.deathRecapLine.textContent.indexOf('explosion') !== -1
    && k3.elements.deathRecapLine.textContent.indexOf('Volatile Wisp') !== -1,
    k3.elements.deathRecapLine.textContent);
  // Boss death names the boss.
  const k4 = boot(); const G4 = k4.G;
  freshRun(G4, 'knight', 6004);
  const king = G4.makeEnemy('king', G4.player.x + 1, G4.player.y);
  G4.enemies = [king];
  G4.player.hp = 5;
  G4.enemyDamagePlayer(king, 6);
  check('K6 boss death: recap names The Bone King, cause boss',
    k4.elements.deathRecapLine.textContent.indexOf('The Bone King') !== -1,
    k4.elements.deathRecapLine.textContent);
  // Shrine death (synthetic lastDamageSource — a lethal shrine payment is
  // unreachable with the frozen table, so the attribution is seeded as
  // the WS-1 harness does).
  const k5 = boot(); const G5 = k5.G;
  freshRun(G5, 'knight', 6005);
  G5.runStats.lastDamageSource = { kind: 'shrine', name: 'Blood Shrine', type: 'shrine', boss: false };
  G5.loseGame();
  check('K7 shrine death: recap names the shrine bargain',
    k5.elements.deathRecapLine.textContent.indexOf('Blood Shrine') !== -1
    && k5.elements.deathRecapLine.textContent.indexOf('price claimed you') !== -1,
    k5.elements.deathRecapLine.textContent);
  // Win: no death recap, but competence + bests + build summary show.
  const k6 = boot(); const G6 = k6.G;
  freshRun(G6, 'knight', 6006);
  G6.player.relics = [];
  G6.winGame();
  check('K8 win: death recap line is empty, competence + bests show',
    k6.elements.deathRecapLine.textContent === ''
    && k6.elements.competenceLine.textContent.indexOf('You dealt') !== -1
    && k6.elements.personalBestsLine.textContent.indexOf('Personal bests:') !== -1);
  check('K9 win: build summary line names the true build (class, weapon, seed)',
    k6.elements.buildSummaryLine.textContent.indexOf('Build: Knight') !== -1
    && k6.elements.buildSummaryLine.textContent.indexOf('Rusty Sword') !== -1
    && k6.elements.buildSummaryLine.textContent.indexOf('Seed ' + G6.getRunSeed()) !== -1,
    k6.elements.buildSummaryLine.textContent);
}

// ============ L. R-1 blast kills + coordinator follow-on guard ============
{
  // Blast-killed elite drops its relic (+ bonus gold, elite kill recorded).
  const l1 = boot(); const G = l1.G;
  freshRun(G, 'knight', 7001);
  G.player.hp = 40;
  let t = adjacentFreeTile(G);
  const wisp = G.makeEnemy('wisp', t.x, t.y);
  wisp.hp = 1; wisp.maxhp = 1;
  const t2 = { x: t.x + 1, y: t.y };
  let eliteTile = null;
  if (G.isFloor(t2.x, t2.y)) eliteTile = t2;
  else {
    const alt = adjacentFreeTile(G);
    eliteTile = { x: alt.x, y: alt.y };
  }
  const elite = G.makeElite(G.makeEnemy('skeleton', eliteTile.x, eliteTile.y));
  elite.hp = 3; elite.maxhp = 3;
  G.enemies = [wisp, elite];
  // The wisp must be adjacent to the elite for the blast to reach it.
  const blastReaches = G.dist(wisp.x, wisp.y, elite.x, elite.y) === 1;
  const relicsBefore = G.player.relics.length;
  const goldBefore = G.gold;
  G.playerAttack(wisp);
  check('L1 blast-killed elite: relic granted, elite kill recorded, loot paid',
    blastReaches && G.enemies.indexOf(elite) === -1
    && G.player.relics.length === relicsBefore + 1 && G.runStats.eliteKills === 1
    && G.gold > goldBefore,
    'relics=' + G.player.relics.length + ' eliteKills=' + G.runStats.eliteKills + ' gold=' + G.gold);
  // Blast-killed boss on floor 5 descends to floor 6.
  const l2 = boot(); const G2 = l2.G;
  freshRun(G2, 'knight', 7002);
  G2.floorNum = 5;
  G2.genFloor();
  clearField(G2);
  G2.player.hp = 40;
  t = adjacentFreeTile(G2);
  const w2 = G2.makeEnemy('wisp', t.x, t.y);
  w2.hp = 1; w2.maxhp = 1;
  const boss = G2.makeEnemy('king', t.x + 1, t.y); // floor 5 boss is the Bone King (makeBoss returns null for 5)
  boss.hp = 3; boss.maxhp = 3;
  G2.enemies = [w2, boss];
  G2.playerAttack(w2);
  check('L2 blast-killed floor-5 boss descends to floor 6 (no soft-lock)',
    G2.floorNum === 6 && G2.gameState === 'playing' && G2.runStats.bossesSlain === 1,
    'floor=' + G2.floorNum + ' state=' + G2.gameState);
  // Blast-killed boss on floor 25 wins the run.
  const l3 = boot(); const G3 = l3.G;
  freshRun(G3, 'knight', 7003);
  G3.floorNum = 25;
  G3.genFloor();
  clearField(G3);
  G3.player.hp = 40;
  t = adjacentFreeTile(G3);
  const w3 = G3.makeEnemy('wisp', t.x, t.y);
  w3.hp = 1; w3.maxhp = 1;
  const sov = G3.makeBoss(25, t.x + 1, t.y);
  sov.hp = 3; sov.maxhp = 3;
  G3.enemies = [w3, sov];
  G3.playerAttack(w3);
  check('L3 blast-killed floor-25 boss wins the run',
    G3.gameState === 'won' && G3.runStats.bossesSlain === 1,
    'state=' + G3.gameState);
  // Blast kills the hero too: dead, floor unchanged, no descend/win.
  const l4 = boot(); const G4 = l4.G;
  freshRun(G4, 'knight', 7004);
  G4.floorNum = 5;
  G4.genFloor();
  clearField(G4);
  G4.player.hp = 4;
  t = adjacentFreeTile(G4);
  const w4 = G4.makeEnemy('wisp', t.x, t.y);
  w4.hp = 1; w4.maxhp = 1;
  const b4 = G4.makeEnemy('king', t.x + 1, t.y); // floor 5 boss is the Bone King
  b4.hp = 3; b4.maxhp = 3;
  G4.enemies = [w4, b4];
  G4.playerAttack(w4);
  check('L4 blast kills hero AND boss: dead, floor stays 5 (no descend)',
    G4.gameState === 'dead' && G4.floorNum === 5,
    'state=' + G4.gameState + ' floor=' + G4.floorNum);
  // No chain reactions: a blast-killed wisp does not explode.
  const l5 = boot(); const G5 = l5.G;
  freshRun(G5, 'knight', 7005);
  G5.player.hp = 40;
  t = adjacentFreeTile(G5);
  const wa = G5.makeEnemy('wisp', t.x, t.y);
  wa.hp = 1; wa.maxhp = 1;
  const wb = G5.makeEnemy('wisp', t.x + 1, t.y);
  wb.hp = 10; wb.maxhp = 10;
  G5.enemies = [wa, wb];
  G5.playerAttack(wa);
  check('L5 no chain reaction: blast-killed wisp takes 3 but does not explode (hero takes exactly 4)',
    wb.hp === 7 && G5.player.hp === 36 && G5.enemies.indexOf(wb) !== -1,
    'wispB hp=' + wb.hp + ' hero hp=' + G5.player.hp);
  // No splitter children from blast kills.
  const l6 = boot(); const G6 = l6.G;
  freshRun(G6, 'knight', 7006);
  G6.player.hp = 40;
  t = adjacentFreeTile(G6);
  const w6 = G6.makeEnemy('wisp', t.x, t.y);
  w6.hp = 1; w6.maxhp = 1;
  const slime = G6.makeEnemy('broodslime', t.x + 1, t.y);
  slime.hp = 3; slime.maxhp = 3;
  G6.enemies = [w6, slime];
  G6.playerAttack(w6);
  check('L6 no splitter children from a blast kill (brood slime dies silently)',
    G6.enemies.filter((e) => e.type === 'mite').length === 0
    && G6.enemies.indexOf(slime) === -1,
    'enemies=' + G6.enemies.length);
  // Coordinator follow-on guard (WS-6 §4): 40 seeds, blast boss-kill on
  // floor 5 — 40/40 descend correctly AND 0 items land on wall tiles.
  let guardDescends = 0, guardWallItems = 0, guardRuns = 0;
  for (let s = 1; s <= 40; s++) {
    const ctx = boot(); const GG = ctx.G;
    freshRun(GG, 'knight', s);
    GG.floorNum = 5;
    GG.genFloor();
    clearField(GG);
    GG.player.hp = 40;
    const tt = adjacentFreeTile(GG);
    if (!tt) continue;
    const ww = GG.makeEnemy('wisp', tt.x, tt.y);
    ww.hp = 1; ww.maxhp = 1;
    // Boss adjacent to the wisp (any free tile next to it).
    let bt = null;
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const bx = tt.x + dx, by = tt.y + dy;
      if (GG.isFloor(bx, by) && !(bx === GG.player.x && by === GG.player.y)) { bt = { x: bx, y: by }; break; }
    }
    if (!bt) continue;
    const bb = GG.makeEnemy('king', bt.x, bt.y); // floor 5 boss is the Bone King
    bb.hp = 3; bb.maxhp = 3;
    GG.enemies = [ww, bb];
    GG.RNG.setSeed(s * 131);
    GG.playerAttack(ww);
    guardRuns++;
    if (GG.floorNum === 6 && GG.gameState === 'playing') guardDescends++;
    for (const it of GG.items) {
      if (!GG.isFloor(it.x, it.y)) guardWallItems++;
    }
  }
  check('L7 follow-on guard: 40/40 blast boss-kills descend to floor 6',
    guardDescends === 40 && guardRuns === 40,
    'descends=' + guardDescends + '/' + guardRuns);
  check('L8 follow-on guard: 0 items on wall tiles after those 40 descends',
    guardWallItems === 0, 'wallItems=' + guardWallItems);
}

// ============ M. Determinism with all systems on ============
{
  const m1 = boot(); m1.G.resetRun('knight', 4242); drive(m1.G, 60);
  const s1 = snapshot(m1.G);
  const m2 = boot(); m2.G.resetRun('knight', 4242); drive(m2.G, 60);
  const s2 = snapshot(m2.G);
  check('M1 same seed + same 60 driven actions = same state (all systems on)',
    s1 === s2);
  const m3 = boot(); m3.G.resetRun('knight', 4243); drive(m3.G, 60);
  check('M2 a different seed diverges with all systems on',
    snapshot(m3.G) !== s1);
  // Save/load determinism: serialize mid-run, restore, continue identically.
  const m4 = boot(); m4.G.resetRun('rogue', 5150); drive(m4.G, 25);
  const json = m4.G.serializeRun();
  const m5 = boot();
  const restored = m5.G.restoreRun(json);
  // Core snapshot: everything SERIAL_VERSION 1 persists (player,
  // enemies, items, stairs, turns, runStats, RNG stream). Shrines,
  // vaults, fountains and lastReliefFloor are NOT in the v1 save
  // (documented WS-4 §8 limitation; Phase 7 owns the save shape), so
  // they are excluded here and asserted separately below.
  const coreSnap = (GG) => {
    const o = JSON.parse(snapshot(GG));
    delete o.shrines; delete o.vaults; delete o.fountains; delete o.lastReliefFloor;
    return JSON.stringify(o);
  };
  check('M3 serialize/restore round-trips the persisted mid-run core',
    restored.ok === true && coreSnap(m5.G) === coreSnap(m4.G));
  drive(m4.G, 10); drive(m5.G, 10);
  check('M4 restored run continues identically to the original (persisted core)',
    coreSnap(m5.G) === coreSnap(m4.G));
  check('M5 restore leaves the non-persisted v1 fields at boot defaults (no throw, Phase 7 owns the save shape)',
    Array.isArray(m5.G.shrines) && Array.isArray(m5.G.fountains)
    && typeof m5.G.lastReliefFloor === 'number');
}

// ============ N. Generation validation (25 x 3 x 14 = 1,050) ============
{
  const ctxN = boot(); const G = ctxN.G;
  let cases = 0, bad = 0;
  for (const diff of ['delver', 'wanderer', 'nightmare']) {
    G.setDifficulty(diff);
    for (let seed = 1; seed <= 14; seed++) {
      for (let f = 1; f <= 25; f++) {
        G.floorNum = f;
        G.RNG.setSeed(seed * 1000 + f);
        G.genFloor();
        const v = G.validateFloor();
        cases++;
        if (v !== true && !(v && v.ok)) bad++;
      }
    }
  }
  check('N1 generation validation: 25 floors x 3 difficulties x 14 seeds = 1,050 cases, all validate',
    cases === 1050 && bad === 0, 'cases=' + cases + ' bad=' + bad);
}

// ============ O. Serialization round-trips ============
{
  const ctxO = boot(); const G = ctxO.G;
  freshRun(G, 'knight', 8001);
  // New runStats fields + unidentified relics survive save/load.
  const foe = G.makeEnemy('skeleton', G.player.x + 1, G.player.y);
  foe.hp = 999; foe.maxhp = 999;
  G.enemies = [foe];
  G.playerAttack(foe);
  G.grantRelic('shrine', { unidentified: true });
  G.runStats.loreFound = 2;
  const dealtBefore = G.runStats.damageDealt;
  const json = G.serializeRun();
  const o2 = boot();
  const res = o2.G.restoreRun(json);
  check('O1 save/load preserves damageDealt + loreFound + unidentifiedRelics',
    res.ok === true && o2.G.runStats.damageDealt === dealtBefore
    && o2.G.runStats.loreFound === 2
    && (o2.G.player.unidentifiedRelics || []).length === 1,
    'damageDealt=' + o2.G.runStats.damageDealt + ' loreFound=' + o2.G.runStats.loreFound
    + ' unidentified=' + JSON.stringify(o2.G.player.unidentifiedRelics));
  // Meta round-trip: dailyBest + unlock flags survive save/load.
  G.resetMeta(); G.achievements.reset();
  const today = G.dailySeedForDate(new Date());
  // MC-075 contract: the daily best comes from a genuine daily run
  // (startDailyRun), not from a custom-seed run with the daily seed.
  G.gameState = 'start';
  G.startDailyRun();
  G.kills = 2;
  G.endRun(false);
  const st = G.mergeStats(G.newRunStats(), G.loadMeta().totals);
  st.potionsDrunk = 5;
  G.checkUnlocks(st);
  const m1 = G.loadMeta();
  // MC-101: the best is stored under "YYYYMMDD|COLSxROWS" (one result
  // category per layout) — resolve the entry by its date prefix.
  const dk = G.dailyDateKey(new Date());
  const dailyKeyOf = (m) => m.dailyBest && Object.keys(m.dailyBest).find((k) => k.indexOf(dk) === 0);
  const hasDaily = !!dailyKeyOf(m1) && m1.dailyBest[dailyKeyOf(m1)].date === dk;
  const hasUnlock = !!(m1.unlocks && m1.unlocks['trail-rations']);
  G.saveMeta(G.loadMeta());
  const m2 = G.loadMeta();
  check('O2 meta round-trip preserves dailyBest + unlock flags',
    hasDaily && hasUnlock
    && !!dailyKeyOf(m2) && m2.dailyBest[dailyKeyOf(m2)].date === dk
    && !!(m2.unlocks && m2.unlocks['trail-rations']),
    'daily=' + hasDaily + ' unlock=' + hasUnlock);
}

console.log('\nmc-phase4-integration: ' + passes + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES:\n- ' + failures.join('\n- '));
  process.exit(1);
}

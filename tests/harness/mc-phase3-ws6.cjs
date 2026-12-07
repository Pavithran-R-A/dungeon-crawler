'use strict';
// THE MOSSY CRYPT — WS-6 (achievements / persistence / serialization /
// run stats) harness.
//
// Proves, in node vm sandboxes booting the real game modules plus the
// three new WS-6 modules (appended explicitly — they are not in
// load-order.json yet; the coordinator registers them at integration):
//   A. All 30 achievements exist, are unique, well-formed, and each one
//      unlocks under its documented condition (synthetic events) and
//      does NOT unlock below it, or on the wrong event.
//   B. Persistence round-trips meta with localStorage stubbed AND with
//      localStorage absent (in-memory fallback); corrupted JSON and
//      unknown versions fall back to defaults without throwing;
//      recordRun folds a run into lifetime totals; unlockAchievement
//      persists and dedupes.
//   C. Serialization: serialize -> reset -> restore reproduces identical
//      state (seed, floor, player, enemies, items, grid, gold, kills,
//      turns) and the RNG stream continues identically; corrupted saves
//      and unknown versions fail cleanly ({ok:false}) without throwing
//      and without mutating live state; suspend/resume round-trips.
//   D. Run statistics: runSummary() returns every required field;
//      endRun() records the run in meta. Determinism: same seed +
//      same actions = identical serialize output.
//
// Usage: node tests/harness/mc-phase3-ws6.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const { gameScript, gameHtml } = require('./load-game.cjs');

const failures = [];
let passCount = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (ok) passCount++; else failures.push(name);
};

const WS6_MODULES = [
  'src/core/achievements.js',
  'src/platform/persistence.js',
  'src/core/serialization.js',
];
const ws6Script = WS6_MODULES.map((rel) =>
  '\n// ---- ' + rel + ' ----\n' + fs.readFileSync(path.join(ROOT, rel), 'utf8')).join('\n');
const script = gameScript() + ws6Script;

// ---------- stub DOM (same pattern as mc-baseline / mc-phase2-extraction) ----------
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

// withLocalStorage: false -> sandbox has no localStorage (in-memory
// fallback path); true -> a Map-backed stub (round-trip path).
function boot(withLocalStorage) {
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
  const store = new Map();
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
  if (withLocalStorage) {
    sandbox.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    };
    sandbox.__lsStore = store; // harness-side handle to corrupt/inspect raw storage
  }
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'mc-phase3-ws6' });
  return sandbox;
}

function snapshot(G) {
  const sortBy = (arr, key) => [...arr].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return JSON.stringify({
    floor: G.floorNum, turns: G.turnCount, state: G.gameState,
    seed: G.getRunSeed(), rngState: G.RNG._state,
    player: { x: G.player.x, y: G.player.y, hp: G.player.hp, maxhp: G.player.maxhp, potions: G.player.potions, weaponIdx: G.player.weaponIdx },
    gold: G.gold, kills: G.kills,
    enemies: sortBy(G.enemies, (e) => e.type + e.x + ',' + e.y).map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp, telegraph: !!e.telegraph })),
    items: sortBy(G.items, (i) => i.kind + i.x + ',' + i.y).map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx || 0, amt: i.amt || 0 })),
    grid: G.grid.map((row) => row.join('')).join('/'),
    stairs: G.stairs, messages: [...G.messages],
  });
}
function drive(G, steps) {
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
  }
}

// ============ A: achievements — 30, unique, well-formed ============
const A = boot(false); // no localStorage here: achievements are pure + in-memory
check('A1 ACHIEVEMENTS has exactly 30 entries', A.ACHIEVEMENTS.length === 30, 'got ' + A.ACHIEVEMENTS.length);
check('A2 achievement ids are unique', new Set(A.ACHIEVEMENTS.map((a) => a.id)).size === 30);
check('A3 every achievement has id/name/desc/event/test',
  A.ACHIEVEMENTS.every((a) => typeof a.id === 'string' && a.id && typeof a.name === 'string' && a.name
    && typeof a.desc === 'string' && a.desc && typeof a.event === 'string'
    && typeof a.test === 'function'));
check('A4 every achievement event is in the 14-event contract',
  A.ACHIEVEMENTS.every((a) => A.ACHIEVEMENT_EVENTS.indexOf(a.event) !== -1));
check('A5 all 14 contract events have >=1 achievement',
  A.ACHIEVEMENT_EVENTS.every((ev) => A.ACHIEVEMENTS.some((a) => a.event === ev)),
  'events=' + A.ACHIEVEMENT_EVENTS.join(','));

// Each achievement: documented condition unlocks it; below-threshold
// does not; the wrong event does not. Stats are built with the same
// factories the game hooks use (newRunStats + newTotals + mergeStats).
const ACH_CASES = [
  // [id, event, setup(stats) — below-threshold first, then at-threshold]
  ['first-blood', 'kill', (s) => { s.kills = 0; }, (s) => { s.kills = 1; }],
  ['grave-digger', 'kill', (s) => { s.kills = 24; }, (s) => { s.kills = 25; }],
  ['crypt-purge', 'kill', (s) => { s.totalKills = 99; }, (s) => { s.totalKills = 100; }],
  ['death-incarnate', 'kill', (s) => { s.totalKills = 499; }, (s) => { s.totalKills = 500; }],
  ['bone-breaker', 'bossKill', (s) => { s.bossesSlain = 0; }, (s) => { s.bossesSlain = 1; }],
  ['boss-hunter', 'bossKill', (s) => { s.totalBossesSlain = 2; }, (s) => { s.totalBossesSlain = 3; }],
  ['sovereign-slayer', 'bossKill', (s) => { s.totalBossesSlain = 4; }, (s) => { s.totalBossesSlain = 5; }],
  ['elite-hunter', 'eliteKill', (s) => { s.eliteKills = 0; }, (s) => { s.eliteKills = 1; }],
  ['elite-bane', 'eliteKill', (s) => { s.totalEliteKills = 9; }, (s) => { s.totalEliteKills = 10; }],
  ['delver', 'descend', (s) => { s.floorsReached = 4; }, (s) => { s.floorsReached = 5; }],
  ['deep-delver', 'floorReach', (s) => { s.floorsReached = 14; }, (s) => { s.floorsReached = 15; }],
  ['crypt-bottom', 'floorReach', (s) => { s.floorsReached = 24; }, (s) => { s.floorsReached = 25; }],
  ['escape-artist', 'win', (s) => { s.wins = 0; }, (s) => { s.wins = 1; }],
  ['repeat-offender', 'win', (s) => { s.totalWins = 2; }, (s) => { s.totalWins = 3; }],
  ['nightmare-conqueror', 'win', (s) => { s.nightmareWinsTotal = 0; }, (s) => { s.nightmareWinsTotal = 1; }],
  ['knights-oath', 'classWin', (s) => { s.classWinsTotal.knight = 0; }, (s) => { s.classWinsTotal.knight = 1; }],
  ['shadows-grace', 'classWin', (s) => { s.classWinsTotal.rogue = 0; }, (s) => { s.classWinsTotal.rogue = 1; }],
  ['holy-light', 'classWin', (s) => { s.classWinsTotal.acolyte = 0; }, (s) => { s.classWinsTotal.acolyte = 1; }],
  ['deadeye', 'classWin', (s) => { s.classWinsTotal.ranger = 0; }, (s) => { s.classWinsTotal.ranger = 1; }],
  ['gold-hoarder', 'gold', (s) => { s.goldEarned = 499; }, (s) => { s.goldEarned = 500; }],
  ['treasure-magnate', 'gold', (s) => { s.totalGoldEarned = 4999; }, (s) => { s.totalGoldEarned = 5000; }],
  ['potion-chugger', 'potion', (s) => { s.potionsDrunk = 4; }, (s) => { s.potionsDrunk = 5; }],
  ['alchemist', 'potion', (s) => { s.totalPotionsDrunk = 49; }, (s) => { s.totalPotionsDrunk = 50; }],
  ['relic-hunter', 'relic', (s) => { s.relicsFound = 2; }, (s) => { s.relicsFound = 3; }],
  ['relic-master', 'relic', (s) => { s.totalRelicsFound = 24; }, (s) => { s.totalRelicsFound = 25; }],
  ['secret-seeker', 'secretFound', (s) => { s.secretsFound = 0; }, (s) => { s.secretsFound = 1; }],
  ['master-explorer', 'secretFound', (s) => { s.totalSecretsFound = 9; }, (s) => { s.totalSecretsFound = 10; }],
  ['merchant-friend', 'merchantBuy', (s) => { s.merchantBuys = 0; }, (s) => { s.merchantBuys = 1; }],
  ['back-from-the-dead', 'death', (s) => { s.totalDeaths = 9; }, (s) => { s.totalDeaths = 10; }],
  ['that-tickled', 'trapSurvived', (s) => { s.trapsSurvived = 0; }, (s) => { s.trapsSurvived = 1; }],
];
check('A6 test table covers all 30 achievements', ACH_CASES.length === 30, 'got ' + ACH_CASES.length);
for (const [id, event, below, at] of ACH_CASES) {
  const def = A.ACHIEVEMENTS.find((a) => a.id === id);
  check('A7 def exists for ' + id, !!def && def.event === event);
  // below threshold: no unlock, nothing returned
  A.achievements.reset();
  let stats = A.mergeStats(A.newRunStats(), A.newTotals());
  below(stats);
  const noUnlock = A.achievements.check(event, stats);
  check('A8 ' + id + ' does NOT unlock below threshold',
    noUnlock.indexOf(id) === -1 && !A.achievements.isUnlocked(id));
  // at threshold but wrong event: no unlock
  A.achievements.reset();
  stats = A.mergeStats(A.newRunStats(), A.newTotals());
  at(stats);
  const wrongEvent = A.ACHIEVEMENT_EVENTS.find((e) => e !== event);
  const wrongUnlock = A.achievements.check(wrongEvent, stats);
  check('A9 ' + id + ' does NOT unlock on wrong event (' + wrongEvent + ')',
    wrongUnlock.indexOf(id) === -1 && !A.achievements.isUnlocked(id));
  // at threshold, right event: unlocks, returned, isUnlocked, no re-fire
  A.achievements.reset();
  stats = A.mergeStats(A.newRunStats(), A.newTotals());
  at(stats);
  const got = A.achievements.check(event, stats);
  check('A10 ' + id + ' unlocks at documented condition',
    got.indexOf(id) !== -1 && A.achievements.isUnlocked(id));
  const again = A.achievements.check(event, stats);
  check('A11 ' + id + ' is not re-reported once unlocked', again.indexOf(id) === -1);
}
// check() robustness: unknown event / missing stats never throw.
let threw = false;
try { A.achievements.check('nope', {}); A.achievements.check('kill'); A.achievements.check(null, null); } catch (e) { threw = true; }
check('A12 check() never throws on unknown event / missing stats', !threw);
check('A13 getUnlocked() lists exactly the unlocked ids',
  (() => { A.achievements.reset(); const s = A.mergeStats(A.newRunStats(), A.newTotals()); s.kills = 1; A.achievements.check('kill', s); return JSON.stringify(A.achievements.getUnlocked()) === JSON.stringify(['first-blood']); })());
check('A14 reset() clears the unlocked set',
  (() => { A.achievements.reset(); return A.achievements.getUnlocked().length === 0; })());
check('A15 loadUnlocked() restores a persisted set',
  (() => { A.achievements.reset(); A.achievements.loadUnlocked(['first-blood', 'delver']); return A.achievements.isUnlocked('first-blood') && A.achievements.isUnlocked('delver') && !A.achievements.isUnlocked('grave-digger'); })());

// ============ B: persistence ============
const B = boot(true); // stubbed localStorage
check('B1 loadMeta() defaults on empty storage',
  (() => { const m = B.loadMeta(); return m.version === 1 && m.totals.totalRuns === 0 && Array.isArray(m.achievements) && m.achievements.length === 0 && Array.isArray(m.runs); })());
check('B2 saveMeta/loadMeta round-trips meta (stubbed localStorage)',
  (() => { const m = B.loadMeta(); m.settings.sound = false; m.totals.totalKills = 42; m.achievements = ['first-blood']; B.saveMeta(m); const m2 = B.loadMeta(); return m2.settings.sound === false && m2.totals.totalKills === 42 && m2.achievements[0] === 'first-blood'; })());
check('B3 corrupted meta JSON falls back to defaults without throwing',
  (() => { B.__lsStore.set(B.META_KEY, '{{{not json'); let m = null; try { m = B.loadMeta(); } catch (e) { return false; } return m.version === 1 && m.totals.totalRuns === 0; })());
check('B4 unknown meta version falls back to defaults without throwing',
  (() => { B.__lsStore.set(B.META_KEY, JSON.stringify({ version: 99, totals: { totalRuns: 7 } })); let m = null; try { m = B.loadMeta(); } catch (e) { return false; } return m.version === 1 && m.totals.totalRuns === 0; })());
check('B5 recordRun folds a run into totals + capped runs list',
  (() => {
    B.resetMeta();
    const summary = { seed: 7, classId: 'rogue', difficultyId: 'nightmare', floorNum: 6, floorsReached: 6, kills: 30, gold: 120, goldEarned: 150, goldSpent: 30, potionsDrunk: 2, relicsFound: 1, cursedRelicsFound: 0, bossesSlain: 1, eliteKills: 2, secretsFound: 1, merchantBuys: 1, trapsSurvived: 1, turns: 90, wins: 1, deaths: 0, nightmareWins: 1, classWins: { knight: 0, rogue: 1, acolyte: 0, ranger: 0 } };
    const stored = B.recordRun(summary);
    const m = B.loadMeta();
    return stored !== null && m.totals.totalRuns === 1 && m.totals.totalKills === 30
      && m.totals.totalWins === 1 && m.totals.bestFloor === 6
      && m.totals.nightmareWinsTotal === 1 && m.totals.classWinsTotal.rogue === 1
      && m.totals.totalGoldEarned === 150 && m.runs.length === 1 && m.runs[0].seed === 7;
  })());
check('B6 unlockAchievement persists and dedupes',
  (() => { B.resetMeta(); const first = B.unlockAchievement('delver'); const second = B.unlockAchievement('delver'); const m = B.loadMeta(); return first === true && second === false && m.achievements.length === 1 && m.achievements[0] === 'delver'; })());
check('B7 recordRun(null) returns null without throwing',
  (() => { try { return B.recordRun(null) === null && B.recordRun('x') === null; } catch (e) { return false; } })());
check('B8 runs list caps at 50 entries',
  (() => { B.resetMeta(); for (let i = 0; i < 55; i++) B.recordRun({ kills: 1, floorsReached: 1 }); const m = B.loadMeta(); return m.runs.length === 50 && m.totals.totalRuns === 55; })());

const C = boot(false); // NO localStorage: in-memory fallback path
check('B9 persistence round-trips with localStorage ABSENT (in-memory fallback)',
  (() => { const m = C.loadMeta(); m.totals.totalKills = 5; C.saveMeta(m); return C.loadMeta().totals.totalKills === 5; })());
check('B10 recordRun + unlockAchievement work with localStorage absent',
  (() => { C.resetMeta(); C.recordRun({ kills: 3, floorsReached: 2 }); C.unlockAchievement('first-blood'); const m = C.loadMeta(); return m.totals.totalRuns === 1 && m.totals.totalKills === 3 && m.achievements[0] === 'first-blood'; })());
check('B11 loadMeta() never throws when storage access throws',
  (() => {
    // A storage object whose methods throw: the guarded layer must fall back.
    const G = boot(false);
    G.localStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
    try { const m = G.loadMeta(); G.saveMeta(m); return m.version === 1; } catch (e) { return false; }
  })());

// ============ C: serialization round-trip ============
const D = boot(false);
D.dispatchAction('start');
D.RNG.setSeed(424242);
D.genFloor();
drive(D, 60);
const savedJson = D.serializeRun();
check('C1 serializeRun() returns a version-1 JSON string', (() => {
  try { const o = JSON.parse(savedJson); return o.version === 1 && o.seed === 424242 && o.floorNum === D.floorNum; } catch (e) { return false; }
})());
const snapBefore = snapshot(D);
const rngStateBefore = D.RNG._state;
D.resetRun(); // fresh random run — must be fully overwritten by restore
const restored = D.restoreRun(savedJson);
check('C2 restoreRun() reports ok', restored.ok === true, restored.reason || '');
check('C3 serialize -> reset -> restore reproduces identical state',
  snapshot(D) === snapBefore);
check('C4 restore reproduces the RNG stream position',
  D.RNG._state === rngStateBefore);
// RNG continuation: next 5 draws after restore match a parallel run
// driven identically from the same seed without any reset.
const E = boot(false);
E.dispatchAction('start');
E.RNG.setSeed(424242);
E.genFloor();
drive(E, 60);
const seqE = [E.rnd(0, 100), E.rnd(0, 100), E.rnd(0, 100), E.rnd(0, 100), E.rnd(0, 100)];
const seqD = [D.rnd(0, 100), D.rnd(0, 100), D.rnd(0, 100), D.rnd(0, 100), D.rnd(0, 100)];
check('C5 post-restore RNG draws match the uninterrupted parallel run',
  JSON.stringify(seqD) === JSON.stringify(seqE), 'D=' + seqD.join(',') + ' E=' + seqE.join(','));
// Determinism: same seed + same actions = identical serialize output.
const F = boot(false);
F.dispatchAction('start');
F.RNG.setSeed(424242);
F.genFloor();
drive(F, 60);
check('C6 determinism: identical seed+actions give identical serialize output',
  F.serializeRun() === savedJson);
// Corrupted / wrong-version saves fail cleanly, state untouched.
const snapBadBefore = snapshot(D);
const bad1 = D.restoreRun('{{{not json');
const bad2 = D.restoreRun(JSON.stringify({ version: 99, seed: 1, floorNum: 1 }));
const bad3 = D.restoreRun(JSON.stringify({ version: 1 }));
const bad4 = D.restoreRun(JSON.stringify({ version: 1, seed: 1, floorNum: 1, player: { x: 1 }, grid: [], enemies: [], items: [], gold: 0, kills: 0, turnCount: 0 }));
const bad5 = D.restoreRun(JSON.stringify({ version: 1, seed: 1, floorNum: 1, player: { x: 1, y: 1, hp: 10, maxhp: 10 }, grid: [[1]], enemies: [], items: [], gold: 0, kills: 0, turnCount: 0, gameState: 'dead' }));
check('C7 corrupted JSON fails cleanly (no throw, ok:false)', bad1.ok === false, bad1.reason || '');
check('C8 unknown version fails cleanly (no throw, ok:false)', bad2.ok === false, bad2.reason || '');
check('C9 missing-fields save fails cleanly (no throw, ok:false)', bad3.ok === false, bad3.reason || '');
check('C10 invalid player fields fail cleanly (no throw, ok:false)', bad4.ok === false, bad4.reason || '');
check('C11 finished-run save fails cleanly (no throw, ok:false)', bad5.ok === false, bad5.reason || '');
check('C12 failed restores leave live state untouched', snapshot(D) === snapBadBefore);
check('C13 restoreRun accepts an already-parsed object',
  (() => { const o = JSON.parse(savedJson); D.resetRun(); const r = D.restoreRun(o); return r.ok === true && snapshot(D) === snapBefore; })());

// Suspend / resume (stubbed localStorage sandbox).
const G2 = boot(true);
G2.dispatchAction('start');
G2.RNG.setSeed(777);
G2.genFloor();
drive(G2, 30);
const snapG = snapshot(G2);
check('C14 suspendRun() stores the run', G2.suspendRun().ok === true && G2.hasSuspendedRun() === true);
// MC-111 (MC9_MC111_113_EVIDENCE.md §1.2): resumeRun() refuses while
// a DIFFERENT run is live, so a fresh run started after the suspend
// must be ended before the suspended run can resume. The old setup
// called resetRun() and resumed straight into the new live run; the
// guard now refuses that with "cannot resume while a run is in
// progress" (see MC9_WAVE5_INTEGRATED_EVIDENCE.md D3). The live run
// is therefore ended the way the player ends one — quitToMenu()
// (src/presentation/screens.js: discards the live run and leaves a
// suspend stored by an earlier run resumable) — and the guard refusal
// itself is pinned first: the refused resume must leave the live run
// untouched and the suspend intact.
G2.resetRun();
const snapLive = snapshot(G2);
const refused = G2.resumeRun();
const guardHolds = refused.ok === false
  && refused.reason === 'cannot resume while a run is in progress'
  && snapshot(G2) === snapLive && G2.hasSuspendedRun() === true;
G2.quitToMenu();
const resumed = G2.resumeRun();
check('C15 resumeRun() restores the suspended run', guardHolds && resumed.ok === true && snapshot(G2) === snapG,
  'guard=' + (guardHolds ? 'refused-live-run-intact' : ('reason=' + (refused.reason || ''))) + ' resume=' + (resumed.reason || 'ok'));
check('C16 resumed run is consumed (second resume fails cleanly)',
  G2.resumeRun().ok === false && G2.hasSuspendedRun() === false);
check('C17 resumeRun() with nothing suspended fails cleanly',
  (() => { const H = boot(true); return H.resumeRun().ok === false; })());

// ============ D: run statistics ============
const I = boot(true);
I.dispatchAction('start');
I.RNG.setSeed(99);
I.genFloor();
drive(I, 20);
const summary = I.runSummary();
const SUMMARY_FIELDS = ['seed', 'classId', 'difficultyId', 'floorNum', 'floorsReached', 'kills', 'gold', 'goldEarned', 'goldSpent', 'potionsDrunk', 'relicsFound', 'bossesSlain', 'eliteKills', 'secretsFound', 'merchantBuys', 'trapsSurvived', 'turns', 'wins', 'deaths'];
check('D1 runSummary() returns every required field',
  SUMMARY_FIELDS.every((f) => summary[f] !== undefined), 'missing=' + SUMMARY_FIELDS.filter((f) => summary[f] === undefined).join(','));
check('D2 runSummary() reflects live globals (seed/floor/kills/turns)',
  summary.seed === 99 && summary.floorNum === I.floorNum && summary.kills === I.kills && summary.turns === I.turnCount);
check('D3 bumpStat accumulates event counters', (() => {
  I.resetRunStats(); I.bumpStat('relicsFound', 2); I.bumpStat('eliteKills'); return I.runStats.relicsFound === 2 && I.runStats.eliteKills === 1;
})());
check('D4 endRun(true) records the run in meta (win counted, totals folded)',
  (() => {
    I.resetMeta(); I.resetRunStats();
    I.dispatchAction('start'); I.RNG.setSeed(5); I.genFloor(); drive(I, 5);
    const s = I.endRun(true);
    const m = I.loadMeta();
    return s.wins === 1 && m.totals.totalRuns === 1 && m.totals.totalWins === 1 && m.runs.length === 1;
  })());
check('D5 endRun(false) records a death, not a win',
  (() => {
    I.resetMeta(); I.resetRunStats();
    I.dispatchAction('start'); I.RNG.setSeed(6); I.genFloor(); drive(I, 5);
    const s = I.endRun(false);
    const m = I.loadMeta();
    return s.deaths === 1 && s.wins === 0 && m.totals.totalDeaths === 1 && m.totals.totalWins === 0;
  })());
check('D6 endRun marks a class win in the summary',
  (() => {
    I.resetMeta(); I.resetRunStats();
    I.player.classId = 'ranger'; I.runStats.classId = 'ranger';
    const s = I.endRun(true);
    return s.classWins.ranger === 1 && s.classId === 'ranger';
  })());
check('D7 fireAchievementEvent unlocks + persists via the live hook path',
  (() => {
    I.resetMeta(); I.achievements.reset(); I.resetRunStats();
    I.dispatchAction('start'); I.RNG.setSeed(11); I.genFloor();
    I.kills = 1; // live global, as playerAttack would have set it
    const newly = I.fireAchievementEvent('kill');
    const m = I.loadMeta();
    return newly.indexOf('first-blood') !== -1 && I.achievements.isUnlocked('first-blood')
      && m.achievements.indexOf('first-blood') !== -1
      && I.lastNewAchievements.indexOf('first-blood') !== -1;
  })());
check('D8 fireAchievementEvent never throws on a bogus event',
  (() => { try { I.fireAchievementEvent('no-such-event'); I.fireAchievementEvent(null); return true; } catch (e) { return false; } })());

// ============ E: new modules are syntactically valid standalone ============
for (const rel of WS6_MODULES) {
  try {
    new Function(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    check('E syntax: ' + rel, true);
  } catch (e) {
    check('E syntax: ' + rel, false, e.message);
  }
}

console.log('\nWS-6: ' + passCount + ' PASS, ' + failures.length + ' FAIL' + (failures.length ? ': ' + failures.join(', ') : ''));
console.log(failures.length ? 'WS-6 FAILING' : 'ALL WS-6 CHECKS PASS');
process.exit(failures.length ? 1 : 0);

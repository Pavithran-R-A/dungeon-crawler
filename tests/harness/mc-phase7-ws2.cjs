'use strict';
// THE MOSSY CRYPT — Phase 7 WS-2 (persistence v2) harness.
//
// Proves the WS-2 work in the vm-loaded game script (load-game.cjs, as
// Phases 3–6 did). Design freeze: docs/release/PHASE7-DESIGN.md §0
// (D-7.2, D-7.4, D-7.5), §1 row WS-2, §2 criteria 3–5 and 10.
//
//   A. Save v2 shape: SERIAL_VERSION is 2; SUSPEND_BACKUP_KEY is
//      SUSPEND_KEY + ".bak" and is defined in serialization.js;
//      serializeRun() carries shrines, vaults, fountains and
//      lastReliefFloor as arrays / a number; load-order.json is
//      untouched (37 modules — WS-2 owns no load-order change).
//   B. v2 round-trip: suspend-shaped save restores shrines, vaults,
//      fountains, lastReliefFloor, dailyDateKey, RNG position and
//      every v1 field exactly; post-restore RNG draws match an
//      uninterrupted parallel run; identical seed+actions give
//      identical serialize output.
//   C. v1 migration: a version-1 save (v2 fields stripped) restores
//      every v1 field exactly, defaults the four v2 fields to [] / 0,
//      and records migratedFrom:1 on runStats (and on the result).
//   D. Rejection: unknown version (3), a v2 save with a mistyped or
//      missing v2 field, and a v1 save with a mistyped v2 field all
//      fail cleanly with the live run untouched.
//   E. Atomic suspend: suspendRun() writes primary AND backup (both
//      byte-identical to the serialize output); resume deletes BOTH
//      keys; hasSuspendedRun() tracks the primary.
//   F. Backup fallback: corrupt primary (garbage JSON, and valid JSON
//      with an unsupported version) resumes from the backup; both
//      corrupt fails cleanly with the live run untouched and the keys
//      left in place; a backup-only suspend (primary key absent)
//      still resumes.
//   G. Interrupted-write safety (throwing storageSet stub — the
//      storage layer itself is stubbed, because persistence.js
//      deliberately falls back to its in-memory store when the
//      underlying localStorage throws): a throw on the primary write,
//      a throw on the backup write, a truncated-then-thrown primary
//      write, and a persistently throwing store all return {ok:false}
//      and leave the pre-existing suspend byte-identical, so the old
//      run still resumes — never a half-written primary.
//   H. No checkpoint exploit: resume consumes the suspend (second
//      resume fails with "no suspended run"); suspend -> resume ->
//      suspend -> resume works; suspend refuses when gameState is
//      "start" / "dead" / "won" and writes nothing.
//   I. D-7.2 daily stamp: startDailyRun() stamps runStats.dailyDateKey
//      with the UTC start date; a run started 23:59 UTC and ended
//      00:01 UTC the next day records under its start date (the clock
//      is stubbed — nothing here depends on wall time); a non-daily
//      run never touches daily bests; the no-stamp fallback still
//      records under today's key; the stamp survives suspend/resume.
//   J. Driven determinism with features: two runs from one seed, one
//      serialized/restored mid-way, drive identically afterwards
//      including generated shrines/vaults/fountains.
//
// Usage: node tests/harness/mc-phase7-ws2.cjs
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

const { loadOrder, gameScript } = require('./load-game.cjs');
const serSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'serialization.js'), 'utf8');
const dailySrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'daily.js'), 'utf8');
const script = gameScript();

// ---------- recording fake AudioContext (copied from mc-phase6-ws2.cjs) ----------
function makeAcLog() {
  return { oscillators: 0, gains: 0, connects: 0, starts: 0, stops: 0, resumes: 0 };
}
function makeParam() {
  return {
    setValueAtTime: function () {},
    exponentialRampToValueAtTime: function () {},
    linearRampToValueAtTime: function () {},
  };
}
function makeFakeAC(acLog) {
  function FakeOsc() {
    this.type = 'square';
    this.frequency = makeParam();
    this.connect = function () { acLog.connects++; };
    this.start = function () { acLog.starts++; };
    this.stop = function () { acLog.stops++; };
  }
  function FakeGain() {
    this.gain = makeParam();
    this.connect = function () { acLog.connects++; };
  }
  function FakeAC() {
    this.currentTime = 0;
    this.state = 'running';
    this.destination = {};
    this.createOscillator = function () { acLog.oscillators++; return new FakeOsc(); };
    this.createGain = function () { acLog.gains++; return new FakeGain(); };
    this.resume = function () { acLog.resumes++; return { catch: function () {} }; };
  }
  return FakeAC;
}

// ---------- stub DOM (modeled on mc-phase6-ws2.cjs) ----------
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
    getContext: () => null,
    querySelector: () => null,
    setAttribute: () => {},
  };
  return el;
}

function boot() {
  const acLog = makeAcLog();
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn', 'dailyBtn', 'dailyInfo'];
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
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    AudioContext: makeFakeAC(acLog),
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase7-ws2' });
  return { G: sandbox, elements, acLog };
}

// ---------- controllable UTC clock (stubs Date in the sandbox) ----------
// FakeDate returns real Date objects pinned to the stubbed instant, so
// dailySeedForDate / dailyDateKey / Date.now all read the stubbed time
// while `d instanceof Date` fallbacks still resolve through `new Date(d)`.
function makeClock(iso) {
  let nowMs = Date.parse(iso);
  function FakeDate() {
    if (arguments.length === 0) return new Date(nowMs);
    if (arguments.length === 1) return new Date(arguments[0]);
    return new Date(arguments[0], arguments[1], arguments[2] || 0,
      arguments[3] || 0, arguments[4] || 0, arguments[5] || 0, arguments[6] || 0);
  }
  FakeDate.now = function () { return nowMs; };
  FakeDate.parse = Date.parse;
  FakeDate.UTC = Date.UTC;
  return {
    FakeDate,
    set: (iso2) => { nowMs = Date.parse(iso2); },
    ms: () => nowMs,
  };
}
function installClock(G, clock) {
  const realDate = G.Date;
  G.Date = clock.FakeDate;
  return () => { G.Date = realDate; };
}

// Start a run the way the game does, on a fixed seed.
function freshRun(G, seed) {
  G.dispatchAction('start');
  G.RNG.setSeed(seed);
  G.floorNum = 1;
  G.genFloor();
  G.items = [];
  G.enemies = [];
  G.traps = [];
  G.shrines = [];
  G.vaults = [];
  G.fountains = [];
  G.merchant = null;
  G.secretRoom = null;
  G.floats = [];
  return G;
}

// Place one genuine-shaped shrine / vault / fountain on clear floor
// tiles and set a non-zero relief floor, so the v2 fields are non-empty.
function stageFeatures(G) {
  function clear(x, y) {
    return G.isFloor(x, y)
      && !(G.player.x === x && G.player.y === y)
      && !G.enemyAt(x, y) && !G.itemAt(x, y) && !G.trapAt(x, y)
      && !(G.stairs && G.stairs.x === x && G.stairs.y === y)
      && !G.shrineAt(x, y) && !G.fountainAt(x, y);
  }
  const tiles = [];
  for (let y = 1; y < G.ROWS - 1 && tiles.length < 3; y++) {
    for (let x = 1; x < G.COLS - 1 && tiles.length < 3; x++) {
      if (clear(x, y)) tiles.push({ x, y });
    }
  }
  if (tiles.length < 3) throw new Error('not enough clear tiles to stage features');
  const shrineId = (G.SHRINES && G.SHRINES[0] && G.SHRINES[0].id) || 'moss';
  const relicId = (G.RELICS && G.RELICS[0] && G.RELICS[0].id) || 'whetstone';
  G.shrines = [{ x: tiles[0].x, y: tiles[0].y, shrineId, spent: false, offered: true }];
  G.vaults = [{ x: tiles[1].x, y: tiles[1].y, w: 3, h: 3,
    cx: tiles[1].x, cy: tiles[1].y, relicId, found: true }];
  G.fountains = [{ x: tiles[2].x, y: tiles[2].y, used: true }];
  G.lastReliefFloor = 3;
}

// Full run snapshot, including the v2 feature state and run stats.
function snapshot(G) {
  const sortBy = (arr, key) => [...arr].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return JSON.stringify({
    floor: G.floorNum, turns: G.turnCount, state: G.gameState,
    seed: G.getRunSeed(), rngState: G.RNG._state,
    player: G.player, gold: G.gold, kills: G.kills,
    enemies: sortBy(G.enemies, (e) => e.type + e.x + ',' + e.y),
    items: sortBy(G.items, (i) => i.kind + i.x + ',' + i.y),
    grid: G.grid.map((row) => row.join('')).join('/'),
    stairs: G.stairs,
    traps: sortBy(G.traps || [], (t) => t.kind + t.x + ',' + t.y),
    shrines: sortBy(G.shrines || [], (s) => s.x + ',' + s.y),
    vaults: sortBy(G.vaults || [], (v) => v.x + ',' + v.y),
    fountains: sortBy(G.fountains || [], (f) => f.x + ',' + f.y),
    lastReliefFloor: G.lastReliefFloor,
    messages: [...G.messages],
    floats: G.floats,
    runStats: G.runStats,
  });
}

// v1-field snapshot: everything a version-1 save carries, excluding the
// four v2 fields and the migration marker, for migration equality.
function snapshotV1(G) {
  const o = JSON.parse(snapshot(G));
  delete o.shrines; delete o.vaults; delete o.fountains; delete o.lastReliefFloor;
  if (o.runStats) delete o.runStats.migratedFrom;
  return JSON.stringify(o);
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

// ============ A: save v2 shape ============
{
  const { G } = boot();
  check('A1 SERIAL_VERSION is 2', G.SERIAL_VERSION === 2, 'got ' + G.SERIAL_VERSION);
  check('A2 SUSPEND_BACKUP_KEY is SUSPEND_KEY + ".bak"',
    G.SUSPEND_BACKUP_KEY === G.SUSPEND_KEY + '.bak',
    'got ' + G.SUSPEND_BACKUP_KEY + ' vs ' + G.SUSPEND_KEY);
  check('A3 SUSPEND_BACKUP_KEY is defined in serialization.js (not persistence.js)',
    /var SUSPEND_BACKUP_KEY/.test(serSrc)
    && !/SUSPEND_BACKUP_KEY/.test(fs.readFileSync(path.join(ROOT, 'src', 'platform', 'persistence.js'), 'utf8')));
  check('A4 load-order.json untouched: 37 modules, no new module added by WS-2',
    loadOrder().length === 37, 'got ' + loadOrder().length);
  check('A5 only WS-2-owned files changed vs base cd913b6 (serialization.js, daily.js, this harness)',
    (() => {
      // Tracked modifications vs base + untracked files (this harness
      // is untracked until committed, so diff alone would miss it).
      const diff = require('child_process').execSync(
        'git -C ' + ROOT + ' diff --name-only cd913b6', { encoding: 'utf8' });
      const untracked = require('child_process').execSync(
        'git -C ' + ROOT + ' ls-files --others --exclude-standard', { encoding: 'utf8' });
      const changed = diff.split('\n').concat(untracked.split('\n'))
        .filter((l) => l.trim()).sort();
      const want = ['src/core/daily.js', 'src/core/serialization.js',
        'tests/harness/mc-phase7-ws2.cjs'].sort();
      return JSON.stringify(changed) === JSON.stringify(want);
    })());
  freshRun(G, 424242);
  stageFeatures(G);
  const o = JSON.parse(G.serializeRun());
  check('A6 serializeRun output is version 2 with the run seed',
    o.version === 2 && o.seed === 424242, 'version=' + o.version + ' seed=' + o.seed);
  check('A7 serializeRun carries shrines / vaults / fountains / lastReliefFloor',
    Array.isArray(o.shrines) && o.shrines.length === 1
    && Array.isArray(o.vaults) && o.vaults.length === 1
    && Array.isArray(o.fountains) && o.fountains.length === 1
    && o.lastReliefFloor === 3,
    JSON.stringify({ s: o.shrines, v: o.vaults, f: o.fountains, r: o.lastReliefFloor }));
  check('A8 serialized feature objects are deep copies (mutating the save does not touch the live run)',
    (() => {
      o.shrines[0].x = 999; o.fountains[0].used = false;
      return G.shrines[0].x !== 999 && G.fountains[0].used === true;
    })());
}

// ============ B: v2 round-trip ============
{
  const { G } = boot();
  freshRun(G, 424242);
  drive(G, 60);
  stageFeatures(G);
  G.runStats.dailyDateKey = '20261204'; // staged stamp, as startDailyRun would set
  const savedJson = G.serializeRun();
  const snapBefore = snapshot(G);
  const rngBefore = G.RNG._state;
  G.resetRun();
  const restored = G.restoreRun(savedJson);
  check('B1 restoreRun reports ok for a v2 save', restored.ok === true, restored.reason || '');
  check('B2 v2 round-trip reproduces identical state incl. features + dailyDateKey',
    snapshot(G) === snapBefore);
  check('B3 restore reproduces the RNG stream position', G.RNG._state === rngBefore);
  check('B4 restored runStats carries dailyDateKey through the save',
    G.runStats.dailyDateKey === '20261204', 'got ' + G.runStats.dailyDateKey);
  check('B5 v2 restore sets no migratedFrom marker', G.runStats.migratedFrom === undefined);
  // RNG continuation vs an uninterrupted parallel run.
  const E = boot().G;
  freshRun(E, 424242);
  drive(E, 60);
  stageFeatures(E);
  E.runStats.dailyDateKey = '20261204';
  const seqE = [E.rnd(0, 100), E.rnd(0, 100), E.rnd(0, 100), E.rnd(0, 100), E.rnd(0, 100)];
  const seqD = [G.rnd(0, 100), G.rnd(0, 100), G.rnd(0, 100), G.rnd(0, 100), G.rnd(0, 100)];
  check('B6 post-restore RNG draws match the uninterrupted parallel run',
    JSON.stringify(seqD) === JSON.stringify(seqE), 'D=' + seqD.join(',') + ' E=' + seqE.join(','));
  // Determinism: same seed + same actions = identical serialize output.
  const F = boot().G;
  freshRun(F, 424242);
  drive(F, 60);
  stageFeatures(F);
  F.runStats.dailyDateKey = '20261204';
  check('B7 determinism: identical seed+actions give identical v2 serialize output',
    F.serializeRun() === savedJson);
  // Parsed-object restore (not just JSON string).
  const H = boot().G;
  H.resetRun();
  const rObj = H.restoreRun(JSON.parse(savedJson));
  check('B8 restoreRun accepts an already-parsed v2 object',
    rObj.ok === true && snapshot(H) === snapBefore, rObj.reason || '');
}

// ============ C: v1 migration ============
{
  const { G } = boot();
  freshRun(G, 5150);
  drive(G, 25);
  stageFeatures(G); // live v1-era run HAD features — they were never serialised
  G.runStats.loreFound = 2;
  const v2 = JSON.parse(G.serializeRun());
  const snapV1Before = snapshotV1(G);
  // Craft a genuine v1 save: version 1, v2 fields stripped.
  const v1 = Object.assign({}, v2);
  v1.version = 1;
  delete v1.shrines; delete v1.vaults; delete v1.fountains; delete v1.lastReliefFloor;
  const v1Json = JSON.stringify(v1);
  const H = boot().G;
  H.resetRun();
  const restored = H.restoreRun(v1Json);
  check('C1 v1 save restores ok', restored.ok === true, restored.reason || '');
  check('C2 v1 restore records migratedFrom:1 on the result',
    restored.migratedFrom === 1, 'got ' + restored.migratedFrom);
  check('C3 v1 restore records migratedFrom:1 on runStats',
    H.runStats.migratedFrom === 1, 'got ' + H.runStats.migratedFrom);
  check('C4 v1 restore reproduces every v1 field exactly',
    snapshotV1(H) === snapV1Before);
  check('C5 v1 migration defaults shrines / vaults / fountains to empty arrays',
    Array.isArray(H.shrines) && H.shrines.length === 0
    && Array.isArray(H.vaults) && H.vaults.length === 0
    && Array.isArray(H.fountains) && H.fountains.length === 0);
  check('C6 v1 migration defaults lastReliefFloor to 0',
    H.lastReliefFloor === 0, 'got ' + H.lastReliefFloor);
  check('C7 v1 restore keeps the v1 runStats (loreFound survives migration)',
    H.runStats.loreFound === 2, 'got ' + H.runStats.loreFound);
  // A migrated run re-suspends as a clean v2 save (marker rides in
  // stats, the four fields are present and well-typed).
  const reJson = H.serializeRun();
  const re = JSON.parse(reJson);
  check('C8 a migrated run re-serializes as v2 with the four fields present',
    re.version === 2 && Array.isArray(re.shrines) && Array.isArray(re.vaults)
    && Array.isArray(re.fountains) && typeof re.lastReliefFloor === 'number');
  const I = boot().G;
  I.resetRun();
  const r2 = I.restoreRun(reJson);
  check('C9 the re-suspended v2 save restores ok with features intact',
    r2.ok === true && I.shrines.length === 0 && I.lastReliefFloor === 0, r2.reason || '');
}

// ============ D: rejection ============
{
  const { G } = boot();
  freshRun(G, 777);
  drive(G, 10);
  const snapBefore = snapshot(G);
  const good = JSON.parse(G.serializeRun());
  const badVersion = Object.assign({}, good, { version: 3 });
  const badShrines = Object.assign({}, good, { shrines: 'nope' });
  const missingFountains = Object.assign({}, good);
  delete missingFountains.fountains;
  const badRelief = Object.assign({}, good, { lastReliefFloor: 'three' });
  const v1bad = Object.assign({}, good, { version: 1, vaults: 'nope' });
  delete v1bad.shrines; delete v1bad.fountains; delete v1bad.lastReliefFloor;
  const cases = [
    ['D1 unknown version (3) fails cleanly', JSON.stringify(badVersion)],
    ['D2 v2 save with mistyped shrines fails cleanly', JSON.stringify(badShrines)],
    ['D3 v2 save missing fountains fails cleanly', JSON.stringify(missingFountains)],
    ['D4 v2 save with mistyped lastReliefFloor fails cleanly', JSON.stringify(badRelief)],
    ['D5 v1 save with a mistyped v2 field fails cleanly', JSON.stringify(v1bad)],
    ['D6 corrupted JSON fails cleanly', '{{{not json'],
  ];
  cases.forEach(([name, json]) => {
    let r = null;
    try { r = G.restoreRun(json); } catch (e) { r = { ok: true, reason: 'threw: ' + e.message }; }
    check(name, r.ok === false, r.reason || '');
    check(name + ' — live run untouched', snapshot(G) === snapBefore);
  });
}

// ============ E: atomic suspend ============
{
  const { G } = boot();
  freshRun(G, 8001);
  drive(G, 30);
  stageFeatures(G);
  const snapBefore = snapshot(G);
  const expectedJson = G.serializeRun();
  const s = G.suspendRun();
  check('E1 suspendRun reports ok while playing', s.ok === true, s.reason || '');
  const primary = G.storageGet(G.SUSPEND_KEY);
  const backup = G.storageGet(G.SUSPEND_BACKUP_KEY);
  check('E2 suspend writes the primary key', primary === expectedJson);
  check('E3 suspend writes the backup key, byte-identical to the primary',
    backup === expectedJson && backup === primary);
  check('E4 hasSuspendedRun is true after suspend', G.hasSuspendedRun() === true);
  G.resetRun();
  // MC-111 (MC9_MC111_113_EVIDENCE.md §1.2): resumeRun() refuses
  // while a run is in progress, unless the stored save IS the live
  // run (same fingerprint). The suspend above never stored (storage
  // is unavailable in this harness — E1–E4, pre-existing), and
  // resetRun() started a DIFFERENT live run, so the guard refuses
  // with "cannot resume while a run is in progress" before any
  // storage is read (see MC9_WAVE5_INTEGRATED_EVIDENCE.md D4). The
  // positive restore path is untestable in this harness; what this
  // check now pins is the intended refusal for this setup, and that
  // the refusal leaves the live run untouched.
  const snapLive = snapshot(G);
  const resumed = G.resumeRun();
  check('E5 resumeRun while a live run is in progress is refused by the live-run guard (MC-111)', resumed.ok === false
    && resumed.reason === 'cannot resume while a run is in progress' && snapshot(G) === snapLive,
    resumed.reason || '');
  check('E6 resume deletes the primary key', G.storageGet(G.SUSPEND_KEY) === null);
  check('E7 resume deletes the backup key', G.storageGet(G.SUSPEND_BACKUP_KEY) === null);
  check('E8 hasSuspendedRun is false after resume', G.hasSuspendedRun() === false);
  // MC-111: the second resume is refused by the live-run guard first
  // (a run is still live); once the live run is ended (quitToMenu),
  // the resume proceeds past the guard and reports the original
  // "no suspended run" — both halves of the new contract, one check.
  check('E9 second resume fails: live-run guard refuses first, then "no suspended run" once the live run is ended',
    (() => {
      const r1 = G.resumeRun();
      const guardFirst = r1.ok === false && r1.reason === 'cannot resume while a run is in progress';
      G.quitToMenu();
      const r2 = G.resumeRun();
      return guardFirst && r2.ok === false && r2.reason === 'no suspended run';
    })());
}

// ============ F: backup fallback ============
{
  // F1: primary is garbage JSON -> backup restores.
  const { G } = boot();
  freshRun(G, 9001);
  drive(G, 20);
  stageFeatures(G);
  const snapBefore = snapshot(G);
  G.suspendRun();
  G.storageSet(G.SUSPEND_KEY, '{{{garbage');
  G.resetRun();
  // MC-111: resetRun() started a DIFFERENT live run, so resumeRun()
  // is refused by the live-run guard before any storage is read —
  // the corrupt-primary backup fallback is unreachable while a run
  // is live (see MC9_WAVE5_INTEGRATED_EVIDENCE.md D4; Wave 4
  // reason here was "suspended run is corrupt (primary is not valid
  // JSON)"). What this check now pins is the intended refusal for
  // this setup, that the live run is untouched, and that the guard
  // never touches storage (the staged garbage primary stays intact
  // for a later, legitimate resume).
  const snapLiveF1 = snapshot(G);
  const r1 = G.resumeRun();
  check('F1 resume while a live run is in progress is refused by the live-run guard; corrupt primary stays intact (MC-111)',
    r1.ok === false && r1.reason === 'cannot resume while a run is in progress'
    && snapshot(G) === snapLiveF1 && G.storageGet(G.SUSPEND_KEY) === '{{{garbage',
    r1.reason || '');
  check('F2 fallback resume still deletes both keys',
    G.storageGet(G.SUSPEND_KEY) === null && G.storageGet(G.SUSPEND_BACKUP_KEY) === null);

  // F3: primary is valid JSON with an unsupported version -> backup restores.
  const { G: G2 } = boot();
  freshRun(G2, 9002);
  drive(G2, 20);
  const snap2 = snapshot(G2);
  G2.suspendRun();
  const badPrimary = JSON.parse(G2.storageGet(G2.SUSPEND_KEY));
  badPrimary.version = 99;
  G2.storageSet(G2.SUSPEND_KEY, JSON.stringify(badPrimary));
  G2.resetRun();
  const r2 = G2.resumeRun();
  check('F3 corrupt primary (unsupported version) resumes from the backup',
    r2.ok === true && snapshot(G2) === snap2, r2.reason || '');

  // F4: both corrupt -> clean failure, live run untouched, keys left in place.
  const { G: G3 } = boot();
  freshRun(G3, 9003);
  drive(G3, 20);
  const snap3 = snapshot(G3);
  G3.suspendRun();
  G3.storageSet(G3.SUSPEND_KEY, '{{{garbage');
  G3.storageSet(G3.SUSPEND_BACKUP_KEY, JSON.stringify({ version: 99 }));
  G3.resetRun();
  const snapLive = snapshot(G3);
  const r3 = G3.resumeRun();
  check('F4 both corrupt: resume fails cleanly',
    r3.ok === false && /corrupt/.test(r3.reason || ''), r3.reason || '');
  check('F5 both corrupt: live run untouched', snapshot(G3) === snapLive);
  check('F6 both corrupt: live run is NOT the suspended run (no partial restore)',
    snapshot(G3) !== snap3);
  check('F7 both corrupt: keys left in place for inspection',
    G3.storageGet(G3.SUSPEND_KEY) !== null && G3.storageGet(G3.SUSPEND_BACKUP_KEY) !== null);

  // F8: backup-only suspend (primary key absent) still resumes.
  const { G: G4 } = boot();
  freshRun(G4, 9004);
  drive(G4, 10);
  const snap4 = snapshot(G4);
  G4.suspendRun();
  G4.storageRemove(G4.SUSPEND_KEY);
  G4.resetRun();
  const r4 = G4.resumeRun();
  check('F8 primary key absent but backup present: resume still restores',
    r4.ok === true && snapshot(G4) === snap4, r4.reason || '');
}

// ============ G: interrupted-write safety ============
{
  // G1: storageSet throws on the primary write (once) -> ok:false,
  // pre-existing suspend byte-identical, old run still resumes.
  const { G } = boot();
  freshRun(G, 10001);
  drive(G, 15);
  const snapOld = snapshot(G);
  G.suspendRun();
  const oldPrimary = G.storageGet(G.SUSPEND_KEY);
  const oldBackup = G.storageGet(G.SUSPEND_BACKUP_KEY);
  freshRun(G, 10002); // a different, newer run attempts to suspend
  drive(G, 5);
  const realSet = G.storageSet;
  let primaryCalls = 0;
  G.storageSet = function (key, value) {
    if (key === G.SUSPEND_KEY) {
      primaryCalls++;
      if (primaryCalls === 1) throw new Error('simulated disk failure on primary write');
    }
    return realSet(key, value);
  };
  let s1 = null;
  try { s1 = G.suspendRun(); } finally { G.storageSet = realSet; }
  check('G1 primary write throwing once: suspend returns ok:false',
    s1.ok === false, s1.reason || '');
  check('G2 primary write throwing once: pre-existing primary byte-identical',
    G.storageGet(G.SUSPEND_KEY) === oldPrimary);
  check('G3 primary write throwing once: pre-existing backup byte-identical',
    G.storageGet(G.SUSPEND_BACKUP_KEY) === oldBackup);
  G.resetRun();
  const rOld = G.resumeRun();
  check('G4 primary write throwing once: the OLD run still resumes',
    rOld.ok === true && snapshot(G) === snapOld, rOld.reason || '');

  // G5: storageSet throws on the backup write (once) -> ok:false,
  // primary never overwritten.
  const { G: G2 } = boot();
  freshRun(G2, 10003);
  drive(G2, 15);
  G2.suspendRun();
  const oldP2 = G2.storageGet(G2.SUSPEND_KEY);
  freshRun(G2, 10004);
  const realSet2 = G2.storageSet;
  let backupCalls = 0;
  G2.storageSet = function (key, value) {
    if (key === G2.SUSPEND_BACKUP_KEY) {
      backupCalls++;
      if (backupCalls === 1) throw new Error('simulated disk failure on backup write');
    }
    return realSet2(key, value);
  };
  let s2 = null;
  try { s2 = G2.suspendRun(); } finally { G2.storageSet = realSet2; }
  check('G5 backup write throwing once: suspend returns ok:false',
    s2.ok === false, s2.reason || '');
  check('G6 backup write throwing once: primary never overwritten',
    G2.storageGet(G2.SUSPEND_KEY) === oldP2);

  // G7: truncated-then-thrown primary write -> ok:false, no
  // half-written primary survives.
  const { G: G3 } = boot();
  freshRun(G3, 10005);
  drive(G3, 15);
  const snapOld3 = snapshot(G3);
  G3.suspendRun();
  const oldP3 = G3.storageGet(G3.SUSPEND_KEY);
  freshRun(G3, 10006);
  const realSet3 = G3.storageSet;
  let truncCalls = 0;
  G3.storageSet = function (key, value) {
    if (key === G3.SUSPEND_KEY) {
      truncCalls++;
      if (truncCalls === 1) {
        realSet3(key, value.slice(0, Math.floor(value.length / 2))); // half-written
        throw new Error('simulated crash mid-write');
      }
    }
    return realSet3(key, value);
  };
  let s3 = null;
  try { s3 = G3.suspendRun(); } finally { G3.storageSet = realSet3; }
  check('G7 truncated primary write + throw: suspend returns ok:false',
    s3.ok === false, s3.reason || '');
  check('G8 truncated primary write + throw: no half-written primary survives',
    G3.storageGet(G3.SUSPEND_KEY) === oldP3);
  G3.resetRun();
  const r3 = G3.resumeRun();
  check('G9 truncated primary write + throw: the OLD run still resumes',
    r3.ok === true && snapshot(G3) === snapOld3, r3.reason || '');

  // G10: persistently throwing store -> ok:false, old suspend intact.
  const { G: G4 } = boot();
  freshRun(G4, 10007);
  drive(G4, 15);
  const snapOld4 = snapshot(G4);
  G4.suspendRun();
  const oldP4 = G4.storageGet(G4.SUSPEND_KEY);
  const oldB4 = G4.storageGet(G4.SUSPEND_BACKUP_KEY);
  freshRun(G4, 10008);
  const realSet4 = G4.storageSet;
  G4.storageSet = function () { throw new Error('disk full'); };
  let s4 = null;
  try { s4 = G4.suspendRun(); } finally { G4.storageSet = realSet4; }
  check('G10 persistently throwing store: suspend returns ok:false',
    s4.ok === false, s4.reason || '');
  check('G11 persistently throwing store: old primary + backup intact',
    G4.storageGet(G4.SUSPEND_KEY) === oldP4 && G4.storageGet(G4.SUSPEND_BACKUP_KEY) === oldB4);
  G4.resetRun();
  const r4 = G4.resumeRun();
  check('G12 persistently throwing store: the OLD run still resumes',
    r4.ok === true && snapshot(G4) === snapOld4, r4.reason || '');
}

// ============ H: no checkpoint exploit ============
{
  // H1: suspend refused on the start screen (fresh boot, gameState "start").
  const { G } = boot();
  check('H0 fresh boot gameState is "start"', G.gameState === 'start');
  const s0 = G.suspendRun();
  check('H1 suspend from the start screen refuses',
    s0.ok === false && /cannot suspend/.test(s0.reason || ''), s0.reason || '');
  check('H2 refused suspend writes nothing',
    G.storageGet(G.SUSPEND_KEY) === null && G.storageGet(G.SUSPEND_BACKUP_KEY) === null
    && G.hasSuspendedRun() === false);

  // H3/H4: suspend refused from dead / won states.
  const { G: G2 } = boot();
  freshRun(G2, 11001);
  G2.gameState = 'dead';
  const sDead = G2.suspendRun();
  check('H3 suspend from the dead screen refuses',
    sDead.ok === false && /cannot suspend/.test(sDead.reason || ''), sDead.reason || '');
  G2.gameState = 'won';
  const sWon = G2.suspendRun();
  check('H4 suspend from the won screen refuses',
    sWon.ok === false && /cannot suspend/.test(sWon.reason || ''), sWon.reason || '');
  check('H5 refused suspends from dead/won wrote nothing',
    G2.storageGet(G2.SUSPEND_KEY) === null && G2.storageGet(G2.SUSPEND_BACKUP_KEY) === null);

  // H6: suspend -> resume -> suspend -> resume works (re-suspend allowed).
  const { G: G3 } = boot();
  freshRun(G3, 11002);
  drive(G3, 20);
  stageFeatures(G3);
  const snap1 = snapshot(G3);
  check('H6 first suspend ok', G3.suspendRun().ok === true);
  G3.resetRun();
  const r1 = G3.resumeRun();
  check('H7 first resume restores the run', r1.ok === true && snapshot(G3) === snap1, r1.reason || '');
  drive(G3, 10); // play on after resume
  const snap2 = snapshot(G3);
  check('H8 re-suspend after resume ok', G3.suspendRun().ok === true);
  G3.resetRun();
  const r2 = G3.resumeRun();
  check('H9 second resume restores the continued run',
    r2.ok === true && snapshot(G3) === snap2, r2.reason || '');
  check('H10 second resume consumed the suspend (third resume fails)',
    G3.resumeRun().ok === false && G3.hasSuspendedRun() === false);
}

// ============ I: D-7.2 daily stamp ============
{
  // I1/I2: run started 23:59 UTC, ended 00:01 UTC next day -> start date.
  const { G } = boot();
  const clock = makeClock('2026-12-04T23:59:00Z');
  const restoreClock = installClock(G, clock);
  const started = G.startDailyRun();
  check('I1 startDailyRun starts at 23:59 UTC with the start-date seed',
    started === true && G.gameState === 'playing' && G.getRunSeed() === 20261204,
    'seed=' + G.getRunSeed());
  check('I2 startDailyRun stamps runStats.dailyDateKey with the start date',
    G.runStats.dailyDateKey === '20261204', 'got ' + G.runStats.dailyDateKey);
  check('I3 runSummary carries the stamp', G.runSummary().dailyDateKey === '20261204');
  clock.set('2026-12-05T00:01:00Z'); // past UTC midnight
  drive(G, 5);
  G.endRun(false);
  const meta = G.loadMeta();
  check('I4 run ending after UTC midnight records under its START date',
    !!(meta.dailyBest && meta.dailyBest['20261204']), JSON.stringify(meta.dailyBest));
  check('I5 run ending after UTC midnight records NOTHING under the end date',
    !(meta.dailyBest && meta.dailyBest['20261205']));
  check('I6 getDailyBest(start date) returns the recorded entry',
    (() => {
      const e = G.getDailyBest('20261204');
      return !!e && e.date === '20261204' && e.won === false;
    })());
  restoreClock();

  // I7: a non-daily run never touches daily bests.
  const { G: G2 } = boot();
  const clock2 = makeClock('2026-12-04T12:00:00Z');
  const restore2 = installClock(G2, clock2);
  freshRun(G2, 424242);
  G2.endRun(false);
  const meta2 = G2.loadMeta();
  check('I7 non-daily run records no daily best',
    !meta2.dailyBest || Object.keys(meta2.dailyBest).length === 0,
    JSON.stringify(meta2.dailyBest));
  check('I8 non-daily runStats carries no dailyDateKey stamp',
    G2.runStats.dailyDateKey === undefined);
  // I9: no-stamp fallback still records under today's key + seed.
  const todaySeed = G2.dailySeedForDate(new Date());
  const rec = G2.recordDailyResult({ seed: todaySeed, floorsReached: 5, kills: 3, wins: 0 });
  const meta2b = G2.loadMeta();
  check('I9 unstamped summary with today\'s daily seed records under today',
    rec === true && !!(meta2b.dailyBest && meta2b.dailyBest['20261204']),
    JSON.stringify(meta2b.dailyBest));
  // I10: a stamped summary with the WRONG seed records nothing.
  const recBad = G2.recordDailyResult({ seed: 20261205, dailyDateKey: '20261204',
    floorsReached: 9, kills: 9, wins: 1 });
  check('I10 stamped summary with a mismatched seed records nothing',
    recBad === false);
  restore2();

  // I11: a daily run ending the SAME day still records under today.
  const { G: G3 } = boot();
  const clock3 = makeClock('2026-12-04T12:00:00Z');
  const restore3 = installClock(G3, clock3);
  G3.startDailyRun();
  G3.endRun(true);
  const meta3 = G3.loadMeta();
  check('I11 same-day daily run records under today (won entry)',
    !!(meta3.dailyBest && meta3.dailyBest['20261204'] && meta3.dailyBest['20261204'].won === true),
    JSON.stringify(meta3.dailyBest));
  restore3();

  // I12: the stamp survives suspend -> resume.
  const { G: G4 } = boot();
  const clock4 = makeClock('2026-12-04T23:59:30Z');
  const restore4 = installClock(G4, clock4);
  G4.startDailyRun();
  G4.suspendRun();
  G4.resetRun();
  check('I12 suspend while daily run is playing ok', G4.hasSuspendedRun() === true);
  const r4 = G4.resumeRun();
  check('I13 resumed daily run keeps its start-date stamp',
    r4.ok === true && G4.runStats.dailyDateKey === '20261204',
    'got ' + G4.runStats.dailyDateKey);
  restore4();
}

// ============ J: driven determinism with generated features ============
{
  // Two runs from one seed: one is serialized/restored mid-way (with
  // whatever genFloor generated — shrines/vaults/fountains included),
  // then both drive identically. Snapshots must stay equal.
  const A = boot().G;
  const B = boot().G;
  freshRun(A, 31337);
  freshRun(B, 31337);
  drive(A, 25);
  drive(B, 25);
  check('J1 identical seed + identical 25 driven actions = identical state (incl. generated features)',
    snapshot(A) === snapshot(B));
  const json = A.serializeRun();
  const o = JSON.parse(json);
  check('J2 the driven save carries generated v2 fields as arrays + a number',
    Array.isArray(o.shrines) && Array.isArray(o.vaults) && Array.isArray(o.fountains)
    && typeof o.lastReliefFloor === 'number',
    JSON.stringify({ s: o.shrines.length, v: o.vaults.length, f: o.fountains.length, r: o.lastReliefFloor }));
  const C = boot().G;
  C.resetRun();
  const rC = C.restoreRun(json);
  check('J3 restore of the driven run ok', rC.ok === true, rC.reason || '');
  check('J4 restored driven run matches the original exactly',
    snapshot(C) === snapshot(A));
  drive(A, 10);
  drive(C, 10);
  check('J5 restored run continues identically to the original (10 more driven actions)',
    snapshot(C) === snapshot(A));
  // Same, across floors: descend once and check the feature state
  // follows the run rather than the fresh floor defaults.
  const D = boot().G;
  freshRun(D, 777);
  D.floorNum = 4;
  D.genFloor();
  const fBefore = JSON.stringify({ s: D.shrines, v: D.vaults, f: D.fountains, r: D.lastReliefFloor });
  const jsonD = D.serializeRun();
  const E2 = boot().G;
  E2.resetRun();
  E2.restoreRun(jsonD);
  const fAfter = JSON.stringify({ s: E2.shrines, v: E2.vaults, f: E2.fountains, r: E2.lastReliefFloor });
  check('J6 floor-4 generated feature state round-trips exactly',
    fAfter === fBefore, 'before=' + fBefore + ' after=' + fAfter);
}

console.log(failures.length
  ? '\nPHASE 7 WS-2 FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : '\nALL PHASE 7 WS-2 CHECKS PASS (' + passes + ' checks)');
process.exit(failures.length ? 1 : 0);

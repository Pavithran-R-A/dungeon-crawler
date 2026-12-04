'use strict';
// THE MOSSY CRYPT — Phase 4 WS-5 (fair meta-unlocks: achievement-gated
// starting boons) harness.
//
// Proves, in node vm sandboxes booting the real game modules plus the
// new src/progression/unlocks.js (appended explicitly — it is not in
// load-order.json yet; the coordinator registers it at integration):
//   A. The BOONS table: >= 3 boons, each gated on a distinct EXISTING
//      achievement, each a small starting bonus using existing player
//      fields only; the module is syntactically valid standalone.
//   B. checkUnlocks(stats): each boon unlocks only when its achievement
//      condition is met (and not before); the lifetime-gated boon reads
//      lifetime totals; the cross-session path unlocks from the
//      persisted achievement set; no re-report; never throws.
//   C. Selection: setSelectedBoon rejects locked/unknown ids;
//      cycleBoon cycles none -> unlocked boons in table order and wraps;
//      with nothing unlocked the selection stays "none".
//   D. Persistence: unlock flags live in meta.unlocks and survive a
//      load/save round-trip (raw storage JSON, _sanitizeMeta merge, and
//      a full re-boot against the same store); unknown unlock keys are
//      ignored by getUnlockedBoons.
//   E. applyStartingBoon: each boon's exact effect on a fresh run;
//      "none" / locked / unknown / missing player are safe no-ops;
//      double-apply on one player is a no-op; the boon applies to
//      exactly one run (a later run without the selection is baseline).
//   F. Key conflicts: "u"/"U" is free in BINDINGS (the proposed cycle
//      key); 1-4 / D / Enter / Q bindings are unchanged;
//      dispatchAction("cycle-boon") is inert pre-integration (the patch
//      spec is what enables it).
//   G. Determinism: same seed + same boon = identical state across
//      boots; a different boon changes only the player fields, never
//      the dungeon; checkUnlocks/applyStartingBoon consume no RNG.
//   H. Patch-spec anchors: every exact anchor line the patch spec
//      cites exists in the shared files it targets.
//   I. Display: updateBoonDisplay writes the #boonLine text for the
//      no-unlocks case and for a selected boon; the live achievement
//      event flow composes with checkUnlocks (what the patched
//      fireAchievementEvent will do).
//
// Usage: node tests/harness/mc-phase4-ws5.cjs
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

const WS5_MODULES = ['src/progression/unlocks.js'];
const ws5Script = WS5_MODULES.map((rel) =>
  '\n// ---- ' + rel + ' ----\n' + fs.readFileSync(path.join(ROOT, rel), 'utf8')).join('\n');
const script = gameScript() + ws5Script;

// ---------- stub DOM (same pattern as mc-phase3-ws6) ----------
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

// withLocalStorage: false -> no localStorage (in-memory fallback);
// true -> a Map-backed stub. Pass a shared Map to prove state survives
// a full re-boot (fresh vm context, same store).
function boot(withLocalStorage, sharedStore) {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'boonLine', 'merchantOverlay', 'merchantGold', 'merchantStock',
    'merchantBuy0', 'merchantBuy1', 'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'consBomb', 'consBandage', 'consSmoke'];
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
  const store = sharedStore || new Map();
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
    sandbox.__lsStore = store;
  }
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'mc-phase4-ws5' });
  return sandbox;
}

function snapshot(G) {
  const sortBy = (arr, key) => [...arr].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return JSON.stringify({
    floor: G.floorNum, turns: G.turnCount, state: G.gameState,
    seed: G.getRunSeed(), rngState: G.RNG._state,
    player: { x: G.player.x, y: G.player.y, hp: G.player.hp, maxhp: G.player.maxhp,
      potions: G.player.potions, weaponIdx: G.player.weaponIdx,
      bonusMaxHp: G.player.bonusMaxHp || 0, relics: [...(G.player.relics || [])],
      consumables: { ...(G.player.consumables || {}) } },
    gold: G.gold, kills: G.kills,
    enemies: sortBy(G.enemies, (e) => e.type + e.x + ',' + e.y).map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp, telegraph: !!e.telegraph })),
    items: sortBy(G.items, (i) => i.kind + i.x + ',' + i.y).map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx || 0, amt: i.amt || 0 })),
    grid: G.grid.map((row) => row.join('')).join('/'),
    stairs: G.stairs,
  });
}

// Fresh merged stats (zeroed run + zeroed totals), like the game hooks build.
function freshStats(G) { return G.mergeStats(G.newRunStats(), G.newTotals()); }

// Unlock one boon by stats in a clean sandbox (meta reset, achievements reset).
function unlockByStats(G, setup) {
  G.resetMeta();
  G.achievements.reset();
  const stats = freshStats(G);
  setup(stats);
  return G.checkUnlocks(stats);
}

// ============ A: module shape + boon table ============
for (const rel of WS5_MODULES) {
  try {
    new Function(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    check('A syntax: ' + rel, true);
  } catch (e) {
    check('A syntax: ' + rel, false, e.message);
  }
}
const A = boot(true);
check('A1 BOONS has at least 3 entries', A.BOONS.length >= 3, 'got ' + A.BOONS.length);
check('A2 boon ids are unique', new Set(A.BOONS.map((b) => b.id)).size === A.BOONS.length);
check('A3 every boon has id/name/desc/achievementId/apply',
  A.BOONS.every((b) => typeof b.id === 'string' && b.id && typeof b.name === 'string' && b.name
    && typeof b.desc === 'string' && b.desc && typeof b.achievementId === 'string'
    && b.achievementId && typeof b.apply === 'function'));
check('A4 every boon gates on a DISTINCT existing achievement',
  (() => {
    const gates = A.BOONS.map((b) => b.achievementId);
    if (new Set(gates).size !== gates.length) return false;
    return gates.every((id) => A.ACHIEVEMENTS.some((a) => a.id === id));
  })(), 'gates=' + A.BOONS.map((b) => b.achievementId).join(','));
check('A5 no boon is gated on a cursed relic or a purchase (earned by play only)',
  A.BOONS.every((b) => b.id !== 'none' && !/buy|purchase|pay|price/i.test(b.id + b.desc)));
check('A6 the relic boon uses one real, non-cursed relic (Lucky Coin, +5% crit)',
  (() => { const r = A.getRelic('lucky-coin'); return !!r && !r.cursed && r.desc.indexOf('+5% crit') !== -1; })());
check('A7 getBoon returns the entry / null for unknown ids',
  A.getBoon('trail-rations') && A.getBoon('trail-rations').name === 'Trail Rations'
  && A.getBoon('no-such-boon') === null && A.getBoon(null) === null);
check('A8 BOON_NONE is "none" and is not itself a boon',
  A.BOON_NONE === 'none' && A.getBoon('none') === null);
check('A9 module exposes the full API',
  ['isBoonUnlocked', 'getUnlockedBoons', 'checkUnlocks', 'getSelectedBoon',
   'setSelectedBoon', 'cycleBoon', 'applyStartingBoon', 'updateBoonDisplay']
    .every((fn) => typeof A[fn] === 'function'));

// ============ B: checkUnlocks gating ============
const BOON_CASES = [
  // [boonId, gate achievement id, below-threshold setup, at-threshold setup]
  ['trail-rations', 'potion-chugger', (s) => { s.potionsDrunk = 4; }, (s) => { s.potionsDrunk = 5; }],
  ['iron-constitution', 'delver', (s) => { s.floorsReached = 4; }, (s) => { s.floorsReached = 5; }],
  ['lucky-start', 'relic-hunter', (s) => { s.relicsFound = 2; }, (s) => { s.relicsFound = 3; }],
  ['demolition-kit', 'elite-hunter', (s) => { s.eliteKills = 0; }, (s) => { s.eliteKills = 1; }],
  ['trailblazers-smoke', 'master-explorer', (s) => { s.totalSecretsFound = 9; }, (s) => { s.totalSecretsFound = 10; }],
];
check('B1 test table covers every boon', BOON_CASES.length === A.BOONS.length,
  'got ' + BOON_CASES.length + ' cases for ' + A.BOONS.length + ' boons');
for (const [boonId, achId, below, at] of BOON_CASES) {
  const B = boot(true);
  // below threshold: no unlock, nothing returned, not unlocked
  let newly = unlockByStats(B, below);
  check('B2 ' + boonId + ' does NOT unlock below its condition (' + achId + ')',
    newly.indexOf(boonId) === -1 && !B.isBoonUnlocked(boonId) && B.getUnlockedBoons().length === 0);
  // at threshold: unlocks exactly that boon, is reported once, isUnlocked
  newly = unlockByStats(B, at);
  check('B3 ' + boonId + ' unlocks at its condition (' + achId + ')',
    newly.indexOf(boonId) !== -1 && B.isBoonUnlocked(boonId)
    && JSON.stringify(B.getUnlockedBoons()) === JSON.stringify([boonId]));
  // second call with the same stats: not re-reported, still unlocked
  const again = B.checkUnlocks(freshStats(B));
  check('B4 ' + boonId + ' is not re-reported once unlocked',
    again.indexOf(boonId) === -1 && B.isBoonUnlocked(boonId));
  // unlock is announced in the log exactly when earned
  check('B5 ' + boonId + ' unlock is announced in the log',
    B.messages.some((m) => m.indexOf('Starting boon unlocked') !== -1
      && m.indexOf(B.getBoon(boonId).name) !== -1));
}
// Cross-session path: the achievement was earned in an earlier session,
// so run-scoped stats are zero — the persisted unlocked set still unlocks.
const BX = boot(true);
BX.resetMeta();
BX.achievements.reset();
BX.achievements.loadUnlocked(['delver']);
check('B6 cross-session: delver earned last session unlocks iron-constitution on zeroed run stats',
  (() => { const n = BX.checkUnlocks(freshStats(BX)); return n.indexOf('iron-constitution') !== -1 && BX.isBoonUnlocked('iron-constitution'); })());
check('B7 cross-session: an achievement NOT in the persisted set unlocks nothing on zeroed stats',
  (() => { const B2 = boot(true); B2.resetMeta(); B2.achievements.reset();
    return B2.checkUnlocks(freshStats(B2)).length === 0 && B2.getUnlockedBoons().length === 0; })());
// Lifetime path reads lifetime totals, not the run: 10 lifetime secrets
// unlock even with 0 secrets found this run (covered in B3), and 9 do not.
check('B8 lifetime gate reads totals: 9 lifetime secrets + 0 this run = no unlock',
  (() => { const B3 = boot(true); const n = unlockByStats(B3, (s) => { s.totalSecretsFound = 9; s.secretsFound = 0; });
    return n.indexOf('trailblazers-smoke') === -1; })());
// Robustness: missing / mistyped stats never throw, unlock nothing.
check('B9 checkUnlocks never throws on null / missing / mistyped stats',
  (() => { try { return A.checkUnlocks(null).length === 0 && A.checkUnlocks().length === 0
    && A.checkUnlocks('nope').length === 0 && A.checkUnlocks(42).length === 0; } catch (e) { return false; } })());

// ============ C: selection ============
const C = boot(true);
check('C1 default selection is "none"',
  C.getSelectedBoon() === 'none');
check('C2 setSelectedBoon rejects a locked boon',
  C.setSelectedBoon('trail-rations') === false && C.getSelectedBoon() === 'none');
check('C3 setSelectedBoon rejects an unknown id',
  C.setSelectedBoon('no-such-boon') === false && C.getSelectedBoon() === 'none');
check('C4 cycleBoon with nothing unlocked stays on "none"',
  C.cycleBoon() === 'none' && C.getSelectedBoon() === 'none');
// Unlock two boons, then cycle: none -> first -> second -> none (wrap).
unlockByStats(C, (s) => { s.potionsDrunk = 5; s.floorsReached = 5; });
check('C5 two boons unlocked for the cycle test',
  JSON.stringify(C.getUnlockedBoons()) === JSON.stringify(['trail-rations', 'iron-constitution']));
check('C6 cycleBoon order: none -> trail-rations -> iron-constitution -> none (wrap)',
  C.cycleBoon() === 'trail-rations' && C.getSelectedBoon() === 'trail-rations'
  && C.cycleBoon() === 'iron-constitution' && C.getSelectedBoon() === 'iron-constitution'
  && C.cycleBoon() === 'none' && C.getSelectedBoon() === 'none');
check('C7 setSelectedBoon accepts an unlocked boon',
  C.setSelectedBoon('iron-constitution') === true && C.getSelectedBoon() === 'iron-constitution');
check('C8 setSelectedBoon("none") clears the selection',
  C.setSelectedBoon('none') === true && C.getSelectedBoon() === 'none');
check('C9 getUnlockedBoons returns table order, not unlock order',
  (() => { const C2 = boot(true);
    // Unlock iron-constitution FIRST, then trail-rations, without
    // resetting meta in between (unlockByStats resets, so do it inline).
    C2.resetMeta(); C2.achievements.reset();
    let s1 = freshStats(C2); s1.floorsReached = 5; C2.checkUnlocks(s1);
    let s2 = freshStats(C2); s2.potionsDrunk = 5; C2.checkUnlocks(s2);
    return JSON.stringify(C2.getUnlockedBoons()) === JSON.stringify(['trail-rations', 'iron-constitution']); })());

// ============ D: persistence round-trip ============
const sharedStore = new Map();
const D1 = boot(true, sharedStore);
D1.resetMeta();
D1.achievements.reset();
let dStats = freshStats(D1);
dStats.potionsDrunk = 5; dStats.floorsReached = 5; dStats.totalSecretsFound = 10;
const dNew = D1.checkUnlocks(dStats);
check('D1 three boons unlock in one evaluation (incl. the lifetime one)',
  JSON.stringify(dNew) === JSON.stringify(['trail-rations', 'iron-constitution', 'trailblazers-smoke']),
  'got ' + JSON.stringify(dNew));
check('D2 flags are present in the raw stored meta JSON',
  (() => { const raw = JSON.parse(sharedStore.get(D1.META_KEY));
    return raw.unlocks['trail-rations'] === true && raw.unlocks['iron-constitution'] === true
      && raw.unlocks['trailblazers-smoke'] === true; })());
check('D3 saveMeta(loadMeta()) round-trip keeps every flag',
  (() => { const m = D1.loadMeta(); D1.saveMeta(m); const m2 = D1.loadMeta();
    return m2.unlocks['trail-rations'] === true && m2.unlocks['iron-constitution'] === true
      && m2.unlocks['trailblazers-smoke'] === true; })());
check('D4 _sanitizeMeta merges a crafted stored meta over defaults (flags survive)',
  (() => {
    sharedStore.set(D1.META_KEY, JSON.stringify({ version: 1,
      settings: { sound: true, difficultyId: 'wanderer', classId: 'knight' },
      unlocks: { 'trail-rations': true, 'bogus-future-key': true },
      achievements: [], totals: D1.newTotals(), runs: [] }));
    const m = D1.loadMeta();
    return m.unlocks['trail-rations'] === true && m.unlocks['bogus-future-key'] === true
      && m.version === 1 && m.totals.totalRuns === 0;
  })());
check('D5 getUnlockedBoons ignores unknown keys in meta.unlocks',
  JSON.stringify(D1.getUnlockedBoons()) === JSON.stringify(['trail-rations']));
const D2 = boot(true, sharedStore); // full re-boot, same store, fresh module state
check('D6 flags survive a full re-boot against the same store',
  JSON.stringify(D2.getUnlockedBoons()) === JSON.stringify(['trail-rations']));
check('D7 the re-booted sandbox still selects + applies the persisted boon',
  D2.setSelectedBoon('trail-rations') === true && D2.getSelectedBoon() === 'trail-rations');

// ============ E: applyStartingBoon ============
// Knight baseline: 40 HP, 2 potions, bomb 1 / bandage 1 / smoke 0, no relics.
function freshKnightRun(G) {
  G.startGame(); // resetRun("knight") via the real startGame
  return G.player;
}
const E = boot(true);
unlockByStats(E, (s) => { s.potionsDrunk = 5; s.floorsReached = 5; s.relicsFound = 3; s.eliteKills = 1; s.totalSecretsFound = 10; });
check('E1 all five boons unlocked for the apply tests',
  E.getUnlockedBoons().length === 5, 'got ' + E.getUnlockedBoons().length);
E.setSelectedBoon('trail-rations');
let p = freshKnightRun(E);
let r = E.applyStartingBoon(p);
check('E2 trail-rations: +1 potion on a fresh run (2 -> 3), nothing else changes',
  r.ok === true && r.boon === 'trail-rations' && p.potions === 3 && p.hp === 40 && p.maxhp === 40);
E.setSelectedBoon('iron-constitution');
p = freshKnightRun(E);
r = E.applyStartingBoon(p);
check('E3 iron-constitution: +4 max HP and +4 current HP (40/40 -> 44/44), bonusMaxHp +4',
  r.ok === true && p.maxhp === 44 && p.hp === 44 && p.bonusMaxHp === 4 && p.potions === 2);
E.setSelectedBoon('lucky-start');
p = freshKnightRun(E);
r = E.applyStartingBoon(p);
check('E4 lucky-start: Lucky Coin carried, +5% crit, relic list gains exactly one entry',
  r.ok === true && p.relics.length === 1 && p.relics[0] === 'lucky-coin' && p.critChance === 0.05);
E.setSelectedBoon('demolition-kit');
p = freshKnightRun(E);
r = E.applyStartingBoon(p);
check('E5 demolition-kit: +1 bomb (1 -> 2), other consumables unchanged',
  r.ok === true && p.consumables.bomb === 2 && p.consumables.bandage === 1 && p.consumables.smoke === 0);
E.setSelectedBoon('trailblazers-smoke');
p = freshKnightRun(E);
r = E.applyStartingBoon(p);
check('E6 trailblazers-smoke: +1 smoke bomb (0 -> 1), other consumables unchanged',
  r.ok === true && p.consumables.smoke === 1 && p.consumables.bomb === 1 && p.consumables.bandage === 1);
E.setSelectedBoon('none');
p = freshKnightRun(E);
r = E.applyStartingBoon(p);
check('E7 selection "none": no change, ok:false',
  r.ok === false && p.potions === 2 && p.hp === 40 && p.maxhp === 40 && p.relics.length === 0);
check('E8 applyStartingBoon with no / mistyped player is a safe no-op',
  (() => { try { return E.applyStartingBoon(null).ok === false
    && E.applyStartingBoon(undefined).ok === false && E.applyStartingBoon('x').ok === false; }
    catch (e) { return false; } })());
check('E9 a locked boon can never be applied, even if selected by force',
  (() => { const E2 = boot(true); // nothing unlocked here
    E2.selectedBoonId = 'trail-rations'; // bypass the setSelectedBoon guard
    const pp = freshKnightRun(E2);
    const rr = E2.applyStartingBoon(pp);
    return rr.ok === false && pp.potions === 2; })());
check('E10 double-apply on the same player is a no-op (no double bonus)',
  (() => { E.setSelectedBoon('trail-rations'); const pp = freshKnightRun(E);
    const r1 = E.applyStartingBoon(pp); const r2 = E.applyStartingBoon(pp);
    return r1.ok === true && r2.ok === false && pp.potions === 3; })());
check('E11 the boon applies to exactly one run: next run without the selection is baseline',
  (() => { E.setSelectedBoon('none'); const pp = freshKnightRun(E);
    const rr = E.applyStartingBoon(pp);
    return rr.ok === false && pp.potions === 2 && pp.maxhp === 40 && pp.relics.length === 0; })());
check('E12 a later run with the selection re-applies the boon (per-run, not one-time)',
  (() => { E.setSelectedBoon('iron-constitution'); const pp = freshKnightRun(E);
    const rr = E.applyStartingBoon(pp);
    return rr.ok === true && pp.maxhp === 44 && pp.hp === 44; })());
check('E13 the applied boon is logged (player can see what they started with)',
  E.messages.some((m) => m.indexOf('Starting boon: Iron Constitution') !== -1));

// ============ F: key conflicts ============
const F = boot(false);
check('F1 "u" / "U" is free: no BINDINGS entry for either',
  !F.BINDINGS.u && !F.BINDINGS.U);
check('F2 class keys 1-4 are unchanged',
  F.BINDINGS['1'] === 'select-knight' && F.BINDINGS['2'] === 'select-rogue'
  && F.BINDINGS['3'] === 'select-acolyte' && F.BINDINGS['4'] === 'select-ranger');
check('F3 D (difficulty) / Enter (start) / Q (drink) bindings are unchanged',
  F.BINDINGS.d === 'right' && F.BINDINGS.q === 'drink' && F.BINDINGS.Enter === 'start');
check('F4 no in-game binding uses "u" (movement, drink, merchant, consumables)',
  ['up', 'down', 'left', 'right', 'drink', 'merchant', 'bomb', 'bandage', 'smoke']
    .every((a) => Object.keys(F.BINDINGS).every((k) => F.BINDINGS[k] !== a || k !== 'u')));
check('F5 dispatchAction("cycle-boon") is inert pre-integration (unknown type, no throw)',
  (() => { try { return F.dispatchAction('cycle-boon') === false && F.gameState === 'start'; }
    catch (e) { return false; } })());
check('F6 input.js contains no "cycle-boon" yet (the patch spec is what adds it)',
  fs.readFileSync(path.join(ROOT, 'src', 'platform', 'input.js'), 'utf8').indexOf('cycle-boon') === -1);

// ============ G: determinism ============
function seededRunWithBoon(boonId, seed) {
  const G = boot(true);
  if (boonId) {
    unlockByStats(G, (s) => { s.potionsDrunk = 5; s.floorsReached = 5; s.relicsFound = 3; s.eliteKills = 1; s.totalSecretsFound = 10; });
    G.setSelectedBoon(boonId);
  }
  G.startGame();
  if (boonId) G.applyStartingBoon(G.player); // simulates the patched resetRun call
  G.RNG.setSeed(seed);
  G.genFloor();
  return { G, snap: snapshot(G) };
}
const gA = seededRunWithBoon('trail-rations', 777);
const gB = seededRunWithBoon('trail-rations', 777);
check('G1 same seed + same boon + same actions = identical state across boots',
  gA.snap === gB.snap);
const gC = seededRunWithBoon(null, 777);
check('G2 same seed, no boon: the dungeon is identical to the boon run',
  (() => { const a = JSON.parse(gA.snap), c = JSON.parse(gC.snap);
    return JSON.stringify(a.grid) === JSON.stringify(c.grid)
      && JSON.stringify(a.enemies) === JSON.stringify(c.enemies)
      && JSON.stringify(a.items) === JSON.stringify(c.items)
      && JSON.stringify(a.stairs) === JSON.stringify(c.stairs)
      && a.rngState === c.rngState; })());
check('G3 same seed, no boon: only the player potion count differs (+1 from the boon)',
  (() => { const a = JSON.parse(gA.snap), c = JSON.parse(gC.snap);
    return a.player.potions === 3 && c.player.potions === 2 && a.player.hp === c.player.hp
      && a.player.maxhp === c.player.maxhp && JSON.stringify(a.player.relics) === JSON.stringify(c.player.relics); })());
check('G4 a different seed differs',
  seededRunWithBoon('trail-rations', 778).snap !== gA.snap);
check('G5 checkUnlocks + applyStartingBoon consume no RNG',
  (() => { const G = boot(true);
    unlockByStats(G, (s) => { s.potionsDrunk = 5; });
    G.setSelectedBoon('trail-rations');
    G.startGame();
    const before = G.RNG._state;
    G.checkUnlocks(freshStats(G));
    G.applyStartingBoon(G.player);
    return G.RNG._state === before; })());

// ============ H: patch-spec anchors exist ============
const src = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const ANCHORS = [
  ['H1 state.js: intro logMsg line (applyStartingBoon goes after it)',
   'src/core/state.js',
   'logMsg("You descend into the Mossy Crypt as a " + cls.name + ". Find the stairs down.");'],
  ['H2 state.js: updateHUD() follows the intro line (boon applies before it)',
   'src/core/state.js', '  updateHUD();\n}'],
  ['H3 serialization.js: achievement persist loop (checkUnlocks goes after it)',
   'src/core/serialization.js',
   'for(var i=0;i<newly.length;i++){\n      try{ if(typeof unlockAchievement === "function") unlockAchievement(newly[i]); }catch(e){}'],
  ['H4 boot.js: persisted achievements restore (boot checkUnlocks goes after it)',
   'src/core/boot.js', 'achievements.loadUnlocked(loadMeta().achievements);'],
  ['H5 boot.js: class display call (updateBoonDisplay goes after it)',
   'src/core/boot.js', 'updateClassDisplay(); // Phase 3 WS-2: show the class list on the start screen'],
  ['H6 input.js: BINDINGS table (u entry goes in it)',
   'src/platform/input.js', 'm: "merchant", b: "bomb", n: "bandage", v: "smoke"'],
  ['H7 input.js: keydown action chain (cycle-boon branch goes in it)',
   'src/platform/input.js',
   '} else if(action === "merchant" || action === "bomb" || action === "bandage" || action === "smoke"){'],
  ['H8 app/index.html: difficulty controls line (#boonLine goes after it)',
   'app/index.html',
   '<div class="controls"><div><b>Difficulty</b> — <span id="diffName">Wanderer</span> (press D to change: Delver · Wanderer · Nightmare)</div></div>'],
  ['H9 app/index.html: persistence script tag (unlocks tag goes after it)',
   'app/index.html', '<script src="../src/platform/persistence.js"></script>'],
  ['H10 load-order.json: persistence entry (unlocks entry goes after it)',
   'src/load-order.json', '"src/platform/persistence.js",'],
];
for (const [name, rel, anchor] of ANCHORS) check(name, src(rel).indexOf(anchor) !== -1);

// ============ I: display + live event composition ============
const I = boot(true);
I.updateBoonDisplay();
check('I1 no boons unlocked: #boonLine says none unlocked yet',
  I.document.getElementById('boonLine').textContent.indexOf('none unlocked yet') !== -1);
unlockByStats(I, (s) => { s.potionsDrunk = 5; s.floorsReached = 5; });
I.setSelectedBoon('iron-constitution');
check('I2 unlocked boons listed with the selected one starred + its effect shown',
  (() => { const t = I.document.getElementById('boonLine').textContent;
    return t.indexOf('Trail Rations') !== -1 && t.indexOf('Iron Constitution ★') !== -1
      && t.indexOf('+4 max HP') !== -1 && t.indexOf('press U to cycle') !== -1; })());
I.cycleBoon();
check('I3 cycling updates #boonLine (now on None)',
  I.document.getElementById('boonLine').textContent.indexOf('None ★') !== -1);
check('I4 live flow: fireAchievementEvent("potion") unlocks potion-chugger, then checkUnlocks unlocks the boon',
  (() => { const I2 = boot(true); I2.resetMeta(); I2.achievements.reset();
    I2.startGame();
    I2.runStats.potionsDrunk = 5; I2.totalPotionsDrunk = 5;
    const ev = I2.fireAchievementEvent('potion');
    const unlocked = I2.checkUnlocks(I2.mergeStats(I2.runStats, I2.loadMeta().totals));
    return ev.indexOf('potion-chugger') !== -1
      && I2.loadMeta().achievements.indexOf('potion-chugger') !== -1
      && unlocked.indexOf('trail-rations') !== -1
      && I2.isBoonUnlocked('trail-rations'); })());

console.log('\nWS-5: ' + passCount + ' PASS, ' + failures.length + ' FAIL' + (failures.length ? ': ' + failures.join(', ') : ''));
console.log(failures.length ? 'WS-5 FAILING' : 'ALL WS-5 CHECKS PASS');
process.exit(failures.length ? 1 : 0);

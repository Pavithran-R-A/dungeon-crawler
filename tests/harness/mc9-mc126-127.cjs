'use strict';
// THE MOSSY CRYPT — MC-126 + MC-127 regression harness (W-MC126-128, Wave D).
//
//   MC-126  Generation fallback failure: genFloor() must never throw
//           out of a caller, and a failed generation must restore the
//           last valid floor instead of leaving a destroyed one.
//           Every section FIRST reproduces its finding on the 411eaf5
//           baseline — each check is written to FAIL there (the throw
//           propagates, the floor is destroyed, the app is unusable)
//           — then passes after the root-cause fix. Failure injection
//           (stubbing validateFloor / makeBoss in the vm sandbox) is
//           harness-only; no release path is ever stubbed.
//   MC-127  Milestone ledger consistency: claims are validated against
//           the recorded progression history (stats.floorsReached) and
//           the applicable difficulty (save.difficultyId, falling back
//           to save.stats.difficultyId); a pre-milestone save restores
//           with the empty ledger it was promised instead of leaving
//           the fields undefined. bossesSlain is DELIBERATELY not a
//           claim gate: the sanctioned killBossAt model drives
//           onBossKilled without resolveKill, so a harness-legitimate
//           save can hold claims with bossesSlain 0 — the validator's
//           own promise ("a legitimate ledger can never fail it")
//           forbids gating on it. That non-gate is pinned here.
//
// Boot model: the mc9-milestone.cjs vm boot (stub DOM + store-backed
// localStorage stub shared across boots), plus a split-boot variant
// that runs every module except src/core/boot.js first, so the boot
// backdrop call itself can run under a stubbed validateFloor.
// Usage: node tests/harness/mc9-mc126-127.cjs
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

const { makeEl, ctxStub, gameScript } = require('./vm-boot.cjs');
const { loadOrder } = require('./load-game.cjs');
const script = gameScript();

const ALL_IDS = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
  'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
  'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
  'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
  'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
  'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
  'consBombLabel', 'consBandageLabel', 'consSmokeLabel',
  'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
  'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
  'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
  'volMasterOut', 'volMusicOut', 'volAmbienceOut', 'volSfxOut',
  'seedInput', 'dailyBtn', 'dailyInfo', 'buildSummaryLine',
  'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine',
  'boonLine',
  'pauseBtn', 'pauseOverlay', 'pauseTitle', 'resumeBtn', 'suspendQuitBtn',
  'quitMenuBtn', 'quitConfirmRow', 'quitConfirmYes', 'quitConfirmNo',
  'tutorialOverlay', 'tutorialTitle', 'tutorialBtn', 'tutorialCloseBtn',
  'inventoryOverlay', 'inventoryTitle', 'inventoryCloseBtn', 'inventoryBody',
  'achievementsOverlay', 'achievementsTitle', 'achievementsBtn',
  'achievementsCloseBtn', 'achievementsBody', 'achievementsCount',
  'statsOverlay', 'statsTitle', 'statsBtn', 'statsCloseBtn', 'statsBody', 'runsBody',
  'creditsOverlay', 'creditsTitle', 'creditsBtn', 'creditsCloseBtn',
  'continueBtn', 'srAnnouncer', 'srAnnouncerAssertive',
  'a11ySettings', 'a11yTextScale', 'a11yDarkness', 'a11yContrast', 'a11yReducedMotion',
  'a11yFlashing', 'a11yColorblind'];

function makeSandbox(sc, opts) {
  opts = opts || {};
  const elements = {};
  ALL_IDS.forEach((id) => {
    const el = makeEl(id, {});
    el.appendChild = (child) => { el.children.push(child); return child; };
    elements[id] = el;
  });
  ['endScreen', 'merchantOverlay', 'canvasError', 'pauseOverlay',
    'tutorialOverlay', 'inventoryOverlay', 'achievementsOverlay',
    'statsOverlay', 'creditsOverlay', 'continueBtn', 'quitConfirmRow'
  ].forEach((id) => elements[id]._cls.add('hidden'));
  const store = (opts.store) || {};
  const lsStub = {
    getItem: (k) => (typeof store[k] === 'string' ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, {}),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', {}),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
    body: makeEl('body', {}),
  };
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    localStorage: lsStub,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    Date,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  if (sc) vm.runInContext(sc, sandbox, { filename: 'mc9-mc126-127-boot' });
  return { G: sandbox, elements, store };
}

function boot(opts) { return makeSandbox(script, opts); }

function startRun(G, diff, cls, seed) {
  G.setDifficulty(diff);
  G.resetRun(cls || 'knight', seed === undefined ? 4242 : seed);
}

// Kill the boss of `floor` through the real hook (sanctioned model
// from mc9-milestone.cjs: floorNum is set directly, then the single
// boss-kill entry point runs — which descends and syncs floorsReached,
// but never calls resolveKill, so bossesSlain stays 0).
function killBossAt(G, floor) {
  G.floorNum = floor;
  G.onBossKilled();
  return G.floorNum;
}

function expectedGrant(floor, diff) {
  const base = { 5: { atk: 1, maxHp: 4, potionBonus: 0, thorns: 0, lifesteal: 0 },
    10: { atk: 1, maxHp: 4, potionBonus: 3, thorns: 0, lifesteal: 0 },
    15: { atk: 1, maxHp: 4, potionBonus: 0, thorns: 2, lifesteal: 0 },
    20: { atk: 1, maxHp: 4, potionBonus: 0, thorns: 0, lifesteal: 0.05 } }[floor];
  const f = { delver: 1.0, wanderer: 1.25, nightmare: 1.5 }[diff];
  const rhu = (x) => Math.floor(x + 0.5);
  return { atk: rhu(base.atk * f), maxHp: rhu(base.maxHp * f),
    potionBonus: rhu(base.potionBonus * f), thorns: base.thorns, lifesteal: base.lifesteal };
}
function sumGrants(floors, diff) {
  const t = { atk: 0, maxHp: 0, potionBonus: 0, thorns: 0, lifesteal: 0 };
  floors.forEach((fl) => { const g = expectedGrant(fl, diff);
    t.atk += g.atk; t.maxHp += g.maxHp; t.potionBonus += g.potionBonus;
    t.thorns += g.thorns; t.lifesteal += g.lifesteal; });
  return t;
}

// Stage a save carrying the given milestone ledger, with an explicit
// recorded progression history (stats.floorsReached / bossesSlain).
// Unlike the mc9-milestone.cjs fixture, the history is staged too —
// a real save always carries both — so the history cross-checks can
// be exercised in isolation. `history` defaults to the consistent
// values for the staged floor/claims.
function stagedSave(diff, floor, claimed, bonus, history) {
  const { G } = boot();
  startRun(G, diff, 'knight', 4242);
  G.floorNum = floor;
  G.player.milestoneBoons = claimed.slice();
  G.player.milestoneBonus = { atk: bonus.atk, maxHp: bonus.maxHp,
    potionBonus: bonus.potionBonus, thorns: bonus.thorns, lifesteal: bonus.lifesteal };
  const h = history || { floorsReached: floor, bossesSlain: claimed.length };
  if (G.runStats) {
    if (typeof h.floorsReached === 'number') G.runStats.floorsReached = h.floorsReached;
    if (typeof h.bossesSlain === 'number') G.runStats.bossesSlain = h.bossesSlain;
  }
  return JSON.parse(G.serializeRun());
}
function restoreExpect(claim, save, wantOk) {
  const { G } = boot();
  let r = null;
  try { r = G.restoreRun(JSON.stringify(save)); }
  catch (e) { r = { ok: false, reason: 'threw: ' + (e && e.message) }; }
  check('MC127-' + claim, wantOk ? !!(r && r.ok) : !(r && r.ok),
    'restore ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
  return { G, r };
}
function floorSnapshot(G) {
  return {
    floorNum: G.floorNum,
    grid: JSON.stringify(G.grid),
    enemies: JSON.stringify(G.enemies),
    items: JSON.stringify(G.items),
    stairs: JSON.stringify(G.stairs),
    playerX: G.player && G.player.x,
    playerY: G.player && G.player.y,
    gameState: G.gameState,
  };
}
function snapshotIntact(G, snap) {
  return G.floorNum === snap.floorNum &&
    JSON.stringify(G.grid) === snap.grid &&
    JSON.stringify(G.enemies) === snap.enemies &&
    JSON.stringify(G.items) === snap.items &&
    JSON.stringify(G.stairs) === snap.stairs &&
    G.player && G.player.x === snap.playerX && G.player.y === snap.playerY;
}

// ============ MC-126-A. Fallback validation failure must not throw out of descend ============
// Injection (harness-only): validateFloor always fails, so every
// attempt fails and the fallback floor fails validation too.
{
  const { G } = boot();
  startRun(G, 'delver', 'knight', 4242);
  const snap = floorSnapshot(G);
  G.validateFloor = () => ({ ok: false, reason: 'injected-fallback-failure' });
  let threw = null;
  try { G.descend(); } catch (e) { threw = e; }
  check('MC126-A-descend-does-not-throw', threw === null,
    threw ? 'threw: ' + threw.message : 'no throw');
  check('MC126-A-floorNum-rolled-back', G.floorNum === snap.floorNum,
    'floorNum ' + snap.floorNum + ' -> ' + G.floorNum);
  check('MC126-A-floor-intact', snapshotIntact(G, snap),
    'grid/enemies/items/stairs/player ' + (snapshotIntact(G, snap) ? 'intact' : 'CHANGED'));
  check('MC126-A-still-playing', G.gameState === 'playing', 'gameState=' + G.gameState);
  check('MC126-A-failure-recorded',
    !!(G.lastGenFailure && typeof G.lastGenFailure.reason === 'string' &&
      G.lastGenFailure.reason.indexOf('injected-fallback-failure') !== -1),
    'lastGenFailure=' + JSON.stringify(G.lastGenFailure || null));
  check('MC126-A-fallback-not-claimed', G.lastGenFallback === false,
    'lastGenFallback=' + G.lastGenFallback);
  const msgs = (G.messages || []).join(' | ');
  check('MC126-A-customer-message',
    /crumble|remain|stay on floor|generation failed/i.test(msgs),
    msgs.slice(0, 200));
}

// ============ MC-126-B. An exception inside the fallback must not throw either ============
// Injection (harness-only): attempts fail validation, and makeBoss
// returns null ONLY for the fallback's call (call 11+) — the exact
// shape of the real makeBoss null path (BOSS_TABLE miss) — so
// applyDifficultyToEnemy(null) throws inside genFallbackFloor.
{
  const { G } = boot();
  startRun(G, 'delver', 'knight', 4242);
  G.floorNum = 9; // next descend is the F10 boss floor
  const snap = floorSnapshot(G);
  const realMakeBoss = G.makeBoss;
  let calls = 0;
  G.makeBoss = function (fl, x, y) {
    calls++;
    if (calls > 10) return null; // fallback's call only
    return realMakeBoss(fl, x, y);
  };
  G.validateFloor = () => ({ ok: false, reason: 'injected-attempt-failure' });
  let threw = null;
  try { G.descend(); } catch (e) { threw = e; }
  check('MC126-B-descend-does-not-throw', threw === null,
    threw ? 'threw: ' + threw.message : 'no throw');
  check('MC126-B-floorNum-rolled-back', G.floorNum === snap.floorNum,
    'floorNum ' + snap.floorNum + ' -> ' + G.floorNum);
  check('MC126-B-floor-intact', snapshotIntact(G, snap),
    'grid/enemies/items/stairs/player ' + (snapshotIntact(G, snap) ? 'intact' : 'CHANGED'));
  check('MC126-B-still-playing', G.gameState === 'playing', 'gameState=' + G.gameState);
  check('MC126-B-failure-recorded',
    !!(G.lastGenFailure && typeof G.lastGenFailure.reason === 'string'),
    'lastGenFailure=' + JSON.stringify(G.lastGenFailure || null));
  check('MC126-B-fallback-was-reached', calls > 10, 'makeBoss calls=' + calls);
}

// ============ MC-126-B2. A failed descend from a boss floor regenerates it in place ============
// The player is on boss floor 5, the boss is dead (grant NOT yet made
// — MC-135: the milestone is granted only once the run actually leaves
// the floor, because a claim for the floor the run is still standing
// on fails _validateSave rules 3+5 and the recovered run could never
// be suspended), and the descend to floor 6 fails — so the player
// would be stranded on a boss-less boss floor with no stairs. The
// recovery regenerates floor 5 once, in place, so a live boss returns
// and the player can re-kill it and retry the descend (the re-kill
// grants the milestone then, exactly once, via the claimed set).
// Injection (harness-only): validateFloor fails for exactly the first
// generation (11 calls), then delegates to the real validator.
{
  const { G } = boot();
  startRun(G, 'delver', 'knight', 4242);
  let calls = 0;
  const realValidate = G.validateFloor;
  G.validateFloor = () => {
    calls++;
    return calls <= 11 ? { ok: false, reason: 'injected-boss-descend-failure' } : realValidate();
  };
  G.floorNum = 5;
  let threw = null;
  try { G.onBossKilled(); } catch (e) { threw = e; }
  check('MC126-B2-descend-does-not-throw', threw === null,
    threw ? 'threw: ' + threw.message : 'no throw');
  check('MC126-B2-stays-on-boss-floor', G.floorNum === 5, 'floorNum=' + G.floorNum);
  check('MC126-B2-live-boss-returns',
    Array.isArray(G.enemies) && G.enemies.some((e) => e && e.boss === true),
    'enemies=' + (G.enemies || []).length + ' boss=' +
    (Array.isArray(G.enemies) && G.enemies.some((e) => e && e.boss === true)));
  // MC-135: after the failed descend the run is still standing on
  // floor 5, so the milestone is NOT claimed yet — claiming it here
  // would leave a state _validateSave rejects (a claim for the
  // current floor), and the recovered run could never be suspended.
  // The re-kill below grants it, exactly once.
  check('MC126-B2-grant-not-yet-claimed',
    JSON.stringify(G.player.milestoneBoons) === JSON.stringify([]),
    JSON.stringify(G.player.milestoneBoons));
  const msgs = (G.messages || []).join(' | ');
  check('MC126-B2-regen-message', /stirs again/i.test(msgs), msgs.slice(0, 200));
  check('MC126-B2-no-stale-failure', !G.lastGenFailure,
    'lastGenFailure=' + JSON.stringify(G.lastGenFailure || null));
  // Re-killing the returned boss retries the descend — and cannot
  // re-grant the already-claimed milestone.
  G.validateFloor = realValidate;
  killBossAt(G, 5);
  check('MC126-B2-rekill-retries-descend', G.floorNum === 6, 'floorNum=' + G.floorNum);
  check('MC126-B2-no-double-grant',
    JSON.stringify(G.player.milestoneBoons) === JSON.stringify([5]),
    JSON.stringify(G.player.milestoneBoons));
}

// ============ MC-126-C. resetRun failure is a controlled result, not a throw ============
{
  const { G } = boot();
  G.validateFloor = () => ({ ok: false, reason: 'injected-reset-failure' });
  let threw = null;
  let res = null;
  try { res = G.resetRun('knight', 4242); } catch (e) { threw = e; }
  check('MC126-C-resetRun-does-not-throw', threw === null,
    threw ? 'threw: ' + threw.message : 'no throw');
  check('MC126-C-resetRun-reports-failure', !!(res && res.ok === false),
    'resetRun returned ' + JSON.stringify(res || null));
  check('MC126-C-back-on-start-screen', G.gameState === 'start',
    'gameState=' + G.gameState);
  check('MC126-C-failure-recorded',
    !!(G.lastGenFailure && typeof G.lastGenFailure.reason === 'string' &&
      G.lastGenFailure.reason.indexOf('injected-reset-failure') !== -1),
    'lastGenFailure=' + JSON.stringify(G.lastGenFailure || null));
}

// ============ MC-126-C2. Unseeded resetRun retries with fresh seeds ============
// Injection (harness-only): validateFloor fails for the first whole
// generation (10 attempts + fallback = 11 calls), then passes. The
// first genFloor fails, the seed retry succeeds, and the run starts.
{
  const { G } = boot();
  let calls = 0;
  const realValidate = G.validateFloor;
  G.validateFloor = () => {
    calls++;
    return calls <= 11 ? { ok: false, reason: 'injected-first-seed-failure' } : realValidate();
  };
  let threw = null;
  let res = null;
  try { res = G.resetRun('knight'); } catch (e) { threw = e; }
  check('MC126-C2-resetRun-does-not-throw', threw === null,
    threw ? 'threw: ' + threw.message : 'no throw');
  check('MC126-C2-resetRun-retries-to-success', !!(res && res.ok === true),
    'resetRun returned ' + JSON.stringify(res || null));
  check('MC126-C2-run-playing', G.gameState === 'playing', 'gameState=' + G.gameState);
  check('MC126-C2-no-stale-failure', !G.lastGenFailure,
    'lastGenFailure=' + JSON.stringify(G.lastGenFailure || null));
}

// ============ MC-126-D. Boot backdrop failure must not break boot ============
// Split-boot: run every module except boot.js, stub validateFloor,
// then run boot.js itself. On the baseline the bare genFloor() call
// throws and boot aborts; after the fix the guard builds a minimal
// static backdrop and boot completes.
{
  const mods = loadOrder().filter((m) => m !== 'src/core/boot.js');
  const scriptMinusBoot = mods.map((rel) =>
    '\n// ---- ' + rel + ' ----\n' + fs.readFileSync(path.join(ROOT, rel), 'utf8')).join('\n');
  const bootSrc = fs.readFileSync(path.join(ROOT, 'src/core/boot.js'), 'utf8');
  const { G } = makeSandbox(scriptMinusBoot);
  G.validateFloor = () => ({ ok: false, reason: 'injected-boot-failure' });
  let threw = null;
  try { vm.runInContext(bootSrc, G, { filename: 'mc9-mc126-127-bootjs' }); }
  catch (e) { threw = e; }
  check('MC126-D-boot-does-not-throw', threw === null,
    threw ? 'threw: ' + threw.message : 'no throw');
  check('MC126-D-start-screen-state', G.gameState === 'start',
    'gameState=' + G.gameState);
  check('MC126-D-backdrop-grid-exists',
    Array.isArray(G.grid) && G.grid.length === G.ROWS &&
    Array.isArray(G.grid[0]) && G.grid[0].length === G.COLS,
    'grid=' + (Array.isArray(G.grid) ? G.grid.length + 'x' + (G.grid[0] || []).length : typeof G.grid));
  check('MC126-D-failure-recorded',
    !!(G.lastGenFailure && typeof G.lastGenFailure.reason === 'string' &&
      G.lastGenFailure.reason.indexOf('injected-boot-failure') !== -1),
    'lastGenFailure=' + JSON.stringify(G.lastGenFailure || null));
}

// ============ MC-126-E. The new genFloor/resetRun contract (positive controls) ============
{
  const { G } = boot();
  const res = G.resetRun('knight', 4242);
  check('MC126-E-resetRun-reports-success', !!(res && res.ok === true),
    'resetRun returned ' + JSON.stringify(res || null));
  const gres = G.genFloor();
  check('MC126-E-genFloor-reports-success',
    !!(gres && gres.ok === true && gres.fallback === false),
    'genFloor returned ' + JSON.stringify(gres || null));
  check('MC126-E-no-stale-failure', !G.lastGenFailure,
    'lastGenFailure=' + JSON.stringify(G.lastGenFailure || null));
  check('MC126-E-descend-succeeds', (() => {
    const f0 = G.floorNum;
    G.descend();
    return G.floorNum === f0 + 1 && G.gameState === 'playing';
  })(), 'floorNum=' + G.floorNum);
}

// ============ MC-126-F. The pacing campaign stops cleanly on generation failure ============
{
  const { G } = boot();
  G.validateFloor = () => ({ ok: false, reason: 'injected-campaign-failure' });
  let threw = null;
  let res = null;
  try { res = G._pacingCampaign(4242, 'delver'); } catch (e) { threw = e; }
  check('MC126-F-campaign-does-not-throw', threw === null,
    threw ? 'threw: ' + threw.message : 'no throw');
  check('MC126-F-campaign-reports-failure', !!(res && res.genFailed === true),
    'campaign returned ' + JSON.stringify(res || null));
}

// ============ MC-127-A. Claims must agree with the recorded progression history ============
// floorsReached=6 with claims [5,10] on floor 11: the F10 claim
// contradicts the history (the run never reached floor 10's far side).
{
  const save = stagedSave('delver', 11, [5, 10], sumGrants([5, 10], 'delver'),
    { floorsReached: 6, bossesSlain: 2 });
  restoreExpect('history-floorsReached-contradiction-rejected', save, false);
}

// ============ MC-127-B. bossesSlain is NOT a claim gate (pinned decision) ============
// Same ledger, consistent floorsReached, but bossesSlain 0 — the
// sanctioned killBossAt model (mc9-milestone.cjs E2/R) suspends exactly
// such saves, so the validator must accept them.
{
  const save = stagedSave('delver', 11, [5, 10], sumGrants([5, 10], 'delver'),
    { floorsReached: 11, bossesSlain: 0 });
  restoreExpect('bossesSlain-zero-still-valid', save, true);
}

// ============ MC-127-C. Difficulty falls back to save.stats.difficultyId ============
// No top-level difficultyId: a Wanderer-scaled ledger validates via the
// stats difficulty; a Delver-scaled ledger under the same stats must not.
{
  const wand = stagedSave('wanderer', 11, [5, 10], sumGrants([5, 10], 'wanderer'));
  delete wand.difficultyId;
  restoreExpect('stats-difficulty-wanderer-ok', wand, true);
  const delv = stagedSave('wanderer', 11, [5, 10], sumGrants([5, 10], 'delver'));
  delete delv.difficultyId;
  restoreExpect('stats-difficulty-delver-rejected', delv, false);
}

// ============ MC-127-D. Pre-milestone saves restore with the promised empty ledger ============
// The restore itself must own the reconstruction: on the baseline the
// ledger only appears as an incidental side effect of updateHUD()
// (restoreRun's trailing refresh calls getPlayerAtk, which calls
// ensureRelicFields), so these restores run with updateHUD/resize
// stubbed out — the UI must never be load-bearing for save data.
function restoreWithoutUI(save) {
  const b = boot();
  b.G.updateHUD = () => {};
  b.G.resize = () => {};
  let r = null;
  try { r = b.G.restoreRun(JSON.stringify(save)); }
  catch (e) { r = { ok: false, reason: 'threw: ' + (e && e.message) }; }
  return { G: b.G, r };
}
{
  // v2 save, ledger fields deleted (the mc9-milestone.cjs legacy shape).
  const legacy = stagedSave('delver', 11, [], sumGrants([], 'delver'));
  delete legacy.player.milestoneBoons;
  delete legacy.player.milestoneBonus;
  const { G, r } = restoreWithoutUI(legacy);
  check('MC127-D-legacy-v2-ok', !!(r && r.ok), 'restore ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
  check('MC127-D-legacy-ledger-defaulted',
    Array.isArray(G.player.milestoneBoons) && G.player.milestoneBoons.length === 0 &&
    G.player.milestoneBonus && G.player.milestoneBonus.atk === 0 &&
    G.player.milestoneBonus.maxHp === 0 && G.player.milestoneBonus.potionBonus === 0 &&
    G.player.milestoneBonus.thorns === 0 && G.player.milestoneBonus.lifesteal === 0,
    'boons=' + JSON.stringify(G.player.milestoneBoons) +
    ' bonus=' + JSON.stringify(G.player.milestoneBonus));
  const reser = JSON.parse(G.serializeRun());
  check('MC127-D-legacy-reserialize-carries-ledger',
    Array.isArray(reser.player.milestoneBoons) && reser.player.milestoneBoons.length === 0 &&
    reser.player.milestoneBonus && reser.player.milestoneBonus.atk === 0,
    'reserialized boons=' + JSON.stringify(reser.player.milestoneBoons));
  // The first boss kill after loading a legacy save grants normally.
  killBossAt(G, 5);
  check('MC127-D-legacy-first-grant-works',
    JSON.stringify(G.player.milestoneBoons) === JSON.stringify([5]),
    JSON.stringify(G.player.milestoneBoons));

  // True v1 save: version 1, v2 feature fields absent, ledger absent,
  // and a STALE recorded history (floorsReached 6 on floor 11 — the
  // shape a pre-milestone save can legitimately carry, since the
  // milestone-era descend sync did not exist when it was written).
  const v1 = stagedSave('delver', 11, [], sumGrants([], 'delver'));
  v1.version = 1;
  delete v1.shrines; delete v1.vaults; delete v1.fountains; delete v1.lastReliefFloor;
  delete v1.player.milestoneBoons;
  delete v1.player.milestoneBonus;
  if (v1.stats) v1.stats.floorsReached = 6;
  const v1res = restoreWithoutUI(v1);
  check('MC127-D-v1-ok', !!(v1res.r && v1res.r.ok),
    'restore ok=' + (v1res.r && v1res.r.ok) + ' reason=' + (v1res.r && v1res.r.reason));
  check('MC127-D-v1-migrated-flag', !!(v1res.r && v1res.r.migratedFrom === 1),
    'restore=' + JSON.stringify(v1res.r || null));
  check('MC127-D-v1-ledger-defaulted',
    Array.isArray(v1res.G.player.milestoneBoons) && v1res.G.player.milestoneBoons.length === 0,
    'boons=' + JSON.stringify(v1res.G.player.milestoneBoons));
  check('MC127-D-v1-floorsReached-normalized',
    v1res.G.runStats && v1res.G.runStats.floorsReached === 11,
    'floorsReached=' + JSON.stringify(v1res.G.runStats && v1res.G.runStats.floorsReached));
}

// ============ MC-127-E/F. Controls: tampering still rejected, consistent history still valid ============
{
  const exact = stagedSave('delver', 11, [5, 10], sumGrants([5, 10], 'delver'));
  restoreExpect('consistent-history-exact-ok', exact, true);
  const tampered = JSON.parse(JSON.stringify(exact));
  tampered.player.milestoneBonus.atk += 1;
  restoreExpect('consistent-history-tampered-rejected', tampered, false);
  // A claim for a floor the history never reached is rejected even
  // when the bonus matches the table exactly.
  const early = stagedSave('delver', 11, [5, 10], sumGrants([5, 10], 'delver'),
    { floorsReached: 10, bossesSlain: 2 });
  restoreExpect('history-boundary-F10-at-10-rejected', early, false);
}

// ============ summary ============
console.log('\nmc9-mc126-127: ' + passes + ' passed, ' + failures.length + ' failed');
if (failures.length) { console.log('FAILURES: ' + failures.join(', ')); process.exit(1); }

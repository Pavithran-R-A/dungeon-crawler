'use strict';
// THE MOSSY CRYPT — Boss Milestone Boons (§4.5 M1, MC-112) regression harness.
//   M. Grant values per milestone per difficulty (Delver ×1.0, Wanderer
//      ×1.25, Nightmare ×1.5, round-half-up on atk/maxHp/potionBonus;
//      thorns/lifesteal unscaled) + derived-stat wiring (getPlayerAtk,
//      getLifesteal, getThorns, potion heal) + the log announcement.
//   E. Exactly-once: defeating the same boss twice (floor reset +
//      onBossKilled again), suspend/resume across a grant, and a second
//      grant after resume never re-grants.
//   V. Save validator: accepts the exact milestone ledger, rejects
//      out-of-envelope values (bonus too large, unknown floor, claimed
//      floor not yet reached, unsorted/duplicate claims); pre-milestone
//      saves (fields absent) still validate.
//   R. Save/load round-trip preserves boons byte-identical.
//   T. Relic retirement does not remove boons (grant, fill to 8, 9th
//      grant retires the oldest — milestone ledger + derived stats
//      unchanged; the retired relic's own bonus is removed exactly).
//   F. F25 (Sovereign) grants nothing — the run ends on victory.
//
// Boot model: compact vm boot reusing vm-boot.cjs exports (makeEl /
// ctxStub / gameScript) plus a store-backed localStorage stub shared
// across boots, so suspend in one boot resumes in a fresh boot.
// Usage: node tests/harness/mc9-milestone.cjs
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

function boot(opts) {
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
  vm.runInContext(script, sandbox, { filename: 'mc9-milestone-boot' });
  return { G: sandbox, elements, store };
}

function startRun(G, diff, cls, seed) {
  G.setDifficulty(diff);
  G.resetRun(cls || 'knight', seed === undefined ? 4242 : seed);
}

// Kill the boss of `floor` through the real hook: set the floor, then
// run the single boss-kill entry point (every kill path funnels here).
// Returns the floor the run descended to.
function killBossAt(G, floor) {
  G.floorNum = floor;
  G.onBossKilled();
  return G.floorNum;
}

// Expected scaled grant for one milestone (mirrors the design table;
// the harness hardcodes the table so a wrong table in the game fails).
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
const eqBonus = (a, b) => a && b && a.atk === b.atk && a.maxHp === b.maxHp &&
  a.potionBonus === b.potionBonus && a.thorns === b.thorns &&
  Math.abs(a.lifesteal - b.lifesteal) < 1e-9;

// ============ M. Grant values per milestone per difficulty ============
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const MILESTONES = [5, 10, 15, 20];
for (const diff of DIFFS) {
  for (const fl of MILESTONES) {
    const { G } = boot();
    startRun(G, diff, 'knight', 4242);
    const atk0 = G.getPlayerAtk();
    const maxHp0 = G.player.maxhp;
    const hp0 = G.player.hp;
    const ls0 = G.getLifesteal();
    const th0 = G.getThorns();
    const pot0 = G.player.potionBonus || 0;
    const g = expectedGrant(fl, diff);
    const descendedTo = killBossAt(G, fl);
    check('M-grant-' + diff + '-F' + fl + '-descends', descendedTo === fl + 1,
      'floor ' + fl + ' -> ' + descendedTo);
    check('M-grant-' + diff + '-F' + fl + '-claimed',
      JSON.stringify(G.player.milestoneBoons) === JSON.stringify([fl]),
      JSON.stringify(G.player.milestoneBoons));
    check('M-grant-' + diff + '-F' + fl + '-ledger',
      eqBonus(G.player.milestoneBonus, g), JSON.stringify(G.player.milestoneBonus));
    check('M-grant-' + diff + '-F' + fl + '-atk',
      G.getPlayerAtk() === atk0 + g.atk, atk0 + ' -> ' + G.getPlayerAtk());
    check('M-grant-' + diff + '-F' + fl + '-maxhp',
      G.player.maxhp === maxHp0 + g.maxHp && G.player.hp === hp0 + g.maxHp,
      maxHp0 + '/' + hp0 + ' -> ' + G.player.maxhp + '/' + G.player.hp);
    check('M-grant-' + diff + '-F' + fl + '-lifesteal-thorns',
      Math.abs(G.getLifesteal() - (ls0 + g.lifesteal)) < 1e-9 &&
      G.getThorns() === th0 + g.thorns,
      'ls ' + ls0 + ' -> ' + G.getLifesteal() + ', th ' + th0 + ' -> ' + G.getThorns());
    check('M-grant-' + diff + '-F' + fl + '-potionBonus-field-untouched',
      (G.player.potionBonus || 0) === pot0,
      'relic potionBonus stays ' + pot0 + ' (milestone rides the ledger)');
  }
}

// Cumulative grants: all four milestones on one run (Delver).
{
  const { G } = boot();
  startRun(G, 'delver', 'knight', 4242);
  const atk0 = G.getPlayerAtk();
  const maxHp0 = G.player.maxhp;
  for (const fl of MILESTONES) killBossAt(G, fl);
  const tot = sumGrants(MILESTONES, 'delver');
  check('M-cumulative-delver-ledger', eqBonus(G.player.milestoneBonus, tot),
    JSON.stringify(G.player.milestoneBonus));
  check('M-cumulative-delver-claimed',
    JSON.stringify(G.player.milestoneBoons) === JSON.stringify(MILESTONES),
    JSON.stringify(G.player.milestoneBoons));
  check('M-cumulative-delver-atk', G.getPlayerAtk() === atk0 + tot.atk,
    atk0 + ' -> ' + G.getPlayerAtk());
  check('M-cumulative-delver-maxhp', G.player.maxhp === maxHp0 + tot.maxHp,
    maxHp0 + ' -> ' + G.player.maxhp);
  check('M-cumulative-delver-thorns-lifesteal',
    G.getThorns() === tot.thorns &&
    Math.abs(G.getLifesteal() - tot.lifesteal) < 1e-9,
    'th ' + G.getThorns() + ' ls ' + G.getLifesteal());
}

// Potion heal carries the milestone potionBonus (F10 Delver +3).
{
  const { G } = boot();
  startRun(G, 'delver', 'knight', 4242);
  killBossAt(G, 10);
  G.player.hp = 10;
  const before = G.player.hp;
  G.drinkPotion();
  check('M-potion-heal-F10', G.player.hp - before === 16 + 3,
    'healed ' + (G.player.hp - before) + ', expected 19');
}

// Log announcement names the milestone — and it is the NEWEST line
// after the kill (the log keeps only 4 lines, so an announcement
// logged before the descend would be buried by the descend's lines).
{
  const { G } = boot();
  startRun(G, 'delver', 'knight', 4242);
  killBossAt(G, 5);
  const msgs = G.messages || [];
  check('M-log-announcement',
    /Milestone/i.test(String(msgs[0])) && /\+1 Attack/i.test(String(msgs[0])),
    JSON.stringify(msgs.slice(0, 2)));
  // A direct grant (no descend) announces immediately too.
  const b2 = boot();
  startRun(b2.G, 'delver', 'knight', 4242);
  const r = b2.G.grantMilestoneBoon(b2.G.player, 5);
  check('M-log-announcement-direct',
    !!(r && r.granted) && /Milestone/i.test(String((b2.G.messages || [])[0])),
    JSON.stringify((b2.G.messages || []).slice(0, 1)));
}

// Inventory lists the claimed milestones.
{
  const b = boot();
  const { G } = b;
  startRun(G, 'delver', 'knight', 4242);
  killBossAt(G, 5);
  killBossAt(G, 10);
  G.showInventory();
  const body = b.elements.inventoryBody;
  const text = (body.children || []).map((c) => c.textContent || '').join(' | ');
  check('M-inventory-line', /Milestone/i.test(text) && /F5/.test(text) && /F10/.test(text), text.slice(0, 200));
}

// ============ F. F25 grants nothing ============
{
  const { G } = boot();
  startRun(G, 'delver', 'knight', 4242);
  G.floorNum = 25;
  G.onBossKilled();
  check('F-sovereign-no-grant',
    Array.isArray(G.player.milestoneBoons) && G.player.milestoneBoons.length === 0,
    JSON.stringify(G.player.milestoneBoons));
  check('F-sovereign-wins', G.gameState === 'won', 'gameState=' + G.gameState);
}

// ============ E. Exactly-once ============
// E1: defeating the same boss twice (floor reset + hook again).
{
  const { G } = boot();
  startRun(G, 'delver', 'knight', 4242);
  killBossAt(G, 5);
  const bonusAfterFirst = JSON.stringify(G.player.milestoneBonus);
  const atkAfterFirst = G.getPlayerAtk();
  G.floorNum = 5; // simulate re-entering the boss floor
  G.onBossKilled();
  check('E-double-defeat-no-regrant',
    JSON.stringify(G.player.milestoneBonus) === bonusAfterFirst &&
    G.getPlayerAtk() === atkAfterFirst,
    JSON.stringify(G.player.milestoneBonus));
  check('E-double-defeat-claimed-once',
    JSON.stringify(G.player.milestoneBoons) === JSON.stringify([5]),
    JSON.stringify(G.player.milestoneBoons));
}

// E2: suspend/resume across a grant, then no re-grant after resume.
{
  const store = {};
  const b1 = boot({ store });
  startRun(b1.G, 'delver', 'knight', 4242);
  killBossAt(b1.G, 5);
  killBossAt(b1.G, 10);
  const before = JSON.stringify({ b: b1.G.player.milestoneBoons, m: b1.G.player.milestoneBonus });
  const sus = b1.G.suspendRun();
  check('E-suspend-ok', !!(sus && sus.ok), JSON.stringify(sus && sus.ok));
  const b2 = boot({ store });
  const res = b2.G.resumeRun();
  check('E-resume-ok', !!(res && res.ok), JSON.stringify(res && (res.ok || res.reason)));
  const after = JSON.stringify({ b: b2.G.player.milestoneBoons, m: b2.G.player.milestoneBonus });
  check('E-resume-preserves-boons', after === before, after);
  b2.G.floorNum = 10; // re-enter the F10 boss floor after resume
  b2.G.onBossKilled();
  check('E-no-regrant-after-resume',
    JSON.stringify(b2.G.player.milestoneBoons) === JSON.stringify([5, 10]),
    JSON.stringify(b2.G.player.milestoneBoons));
}

// E3: the real kill pipeline grants exactly once (resolveKill -> onBossKilled).
{
  const { G } = boot();
  startRun(G, 'delver', 'knight', 4242);
  G.floorNum = 5;
  // F5's boss is the Bone King: makeEnemy('king', ...), not makeBoss
  // (makeBoss returns null for F5 — the boss-balance harness does the same).
  const boss = G.makeEnemy('king', 12, 10);
  G.applyDifficultyToEnemy(boss);
  boss.x = G.player.x + 1; boss.y = G.player.y;
  G.enemies.push(boss);
  const kr = G.resolveKill(boss, boss.x, boss.y, {});
  check('E-pipeline-bossKilled', !!(kr && kr.bossKilled), JSON.stringify(kr));
  if (kr && kr.bossKilled) G.onBossKilled();
  check('E-pipeline-grant-once',
    JSON.stringify(G.player.milestoneBoons) === JSON.stringify([5]),
    JSON.stringify(G.player.milestoneBoons));
  // A duplicate resolveKill of the same corpse pays nothing (MC-086)
  // and must not grant again.
  const kr2 = G.resolveKill(boss, boss.x, boss.y, {});
  check('E-pipeline-duplicate-no-grant',
    !!(kr2 && kr2.duplicate) && JSON.stringify(G.player.milestoneBoons) === JSON.stringify([5]),
    JSON.stringify(kr2));
}

// ============ V. Validator ============
function stagedSaveWithMilestones(diff, floor, claimed, bonus) {
  const { G } = boot();
  startRun(G, diff, 'knight', 4242);
  G.floorNum = floor;
  // Stage the milestone fields on the live player, then serialise:
  // serializeRun deep-copies the player, so the staged values ride in.
  G.player.milestoneBoons = claimed.slice();
  G.player.milestoneBonus = { atk: bonus.atk, maxHp: bonus.maxHp,
    potionBonus: bonus.potionBonus, thorns: bonus.thorns, lifesteal: bonus.lifesteal };
  // MC-127: the validator now cross-checks claims against the recorded
  // progression history (save.stats.floorsReached / bossesSlain), so
  // the staged history must be consistent with the staged claims —
  // exactly what a real save carries (a run on floor N reached N and
  // slew one boss per claimed milestone). A staged save with a
  // deliberately inconsistent history belongs in mc9-mc126-127.cjs,
  // which owns the history-rejection cases.
  if (G.runStats) {
    G.runStats.floorsReached = floor;
    G.runStats.bossesSlain = claimed.length;
  }
  // Keep maxhp consistent with the staged bonus (a real save always is).
  const json = G.serializeRun();
  return JSON.parse(json);
}
function restoreExpect(claim, save, wantOk) {
  const { G } = boot();
  const r = G.restoreRun(JSON.stringify(save));
  check('V-' + claim, wantOk ? !!(r && r.ok) : !(r && r.ok),
    'restore ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
  return r;
}
{
  // Exact ledger validates.
  const exact = stagedSaveWithMilestones('delver', 11, [5, 10], sumGrants([5, 10], 'delver'));
  restoreExpect('exact-ledger-ok', exact, true);
  // Tampered bonus (+1 atk) rejected.
  const tamperedAtk = JSON.parse(JSON.stringify(exact));
  tamperedAtk.player.milestoneBonus.atk += 1;
  restoreExpect('tampered-atk-rejected', tamperedAtk, false);
  // Tampered bonus (+1 maxHp) rejected.
  const tamperedHp = JSON.parse(JSON.stringify(exact));
  tamperedHp.player.milestoneBonus.maxHp += 1;
  restoreExpect('tampered-maxhp-rejected', tamperedHp, false);
  // Tampered bonus (+1 potionBonus) rejected.
  const tamperedPot = JSON.parse(JSON.stringify(exact));
  tamperedPot.player.milestoneBonus.potionBonus += 1;
  restoreExpect('tampered-potionBonus-rejected', tamperedPot, false);
  // Unknown claimed floor (7) rejected.
  const unknownFloor = JSON.parse(JSON.stringify(exact));
  unknownFloor.player.milestoneBoons = [5, 7];
  restoreExpect('unknown-floor-rejected', unknownFloor, false);
  // Claimed floor not yet reached (F10 claimed while on F6) rejected.
  const tooEarly = stagedSaveWithMilestones('delver', 6, [5, 10], sumGrants([5, 10], 'delver'));
  restoreExpect('unreached-floor-rejected', tooEarly, false);
  // Duplicate claim rejected.
  const dup = JSON.parse(JSON.stringify(exact));
  dup.player.milestoneBoons = [5, 5, 10];
  restoreExpect('duplicate-claim-rejected', dup, false);
  // Unsorted claims rejected (canonical form is sorted ascending).
  const unsorted = JSON.parse(JSON.stringify(exact));
  unsorted.player.milestoneBoons = [10, 5];
  restoreExpect('unsorted-claims-rejected', unsorted, false);
  // Non-integer bonus rejected.
  const nonInt = JSON.parse(JSON.stringify(exact));
  nonInt.player.milestoneBonus.atk = 1.5;
  restoreExpect('noninteger-bonus-rejected', nonInt, false);
  // Pre-milestone save (fields absent) still validates.
  const legacy = JSON.parse(JSON.stringify(exact));
  delete legacy.player.milestoneBoons;
  delete legacy.player.milestoneBonus;
  restoreExpect('legacy-save-ok', legacy, true);
  // Wanderer exact ledger validates (difficulty-scaled sum).
  const wand = stagedSaveWithMilestones('wanderer', 11, [5, 10], sumGrants([5, 10], 'wanderer'));
  restoreExpect('wanderer-exact-ledger-ok', wand, true);
  // Delver ledger under a Wanderer save rejected (scaling differs).
  const wrongDiff = stagedSaveWithMilestones('wanderer', 11, [5, 10], sumGrants([5, 10], 'delver'));
  restoreExpect('wrong-difficulty-ledger-rejected', wrongDiff, false);
}

// ============ R. Round-trip preserves boons ============
{
  const store = {};
  const b1 = boot({ store });
  startRun(b1.G, 'wanderer', 'acolyte', 777);
  killBossAt(b1.G, 5);
  killBossAt(b1.G, 10);
  killBossAt(b1.G, 15);
  const s1 = b1.G.serializeRun();
  const sus = b1.G.suspendRun();
  check('R-suspend-ok', !!(sus && sus.ok));
  const b2 = boot({ store });
  const res = b2.G.resumeRun();
  check('R-resume-ok', !!(res && res.ok));
  const s2 = b2.G.serializeRun();
  const p1 = JSON.parse(s1).player;
  const p2 = JSON.parse(s2).player;
  check('R-boons-identical',
    JSON.stringify(p1.milestoneBoons) === JSON.stringify(p2.milestoneBoons) &&
    JSON.stringify(p1.milestoneBonus) === JSON.stringify(p2.milestoneBonus),
    JSON.stringify(p2.milestoneBonus));
  check('R-derived-stats-identical',
    b2.G.getPlayerAtk() === b1.G.getPlayerAtk() &&
    b2.G.getThorns() === b1.G.getThorns() &&
    Math.abs(b2.G.getLifesteal() - b1.G.getLifesteal()) < 1e-9,
    'atk ' + b2.G.getPlayerAtk() + ' th ' + b2.G.getThorns());
}

// ============ T. Retirement does not remove boons ============
{
  const { G } = boot();
  startRun(G, 'delver', 'knight', 4242);
  killBossAt(G, 5);
  const bonusBefore = JSON.stringify(G.player.milestoneBonus);
  const atkWithMilestone = G.getPlayerAtk();
  // Fill the 8-relic build with distinct non-cursed relics, then a 9th
  // grant retires the oldest (MC-074 FIFO via applyRelic).
  const fill = ['titan-grip', 'giants-belt', 'whetstone', 'moonwater',
    'saints-bandage', 'bramble-vest', 'phantom-cloak', 'executioners-mask'];
  for (const id of fill) {
    const r = G.applyRelic(G.player, id, {});
    if (!r.ok) throw new Error('fill apply failed: ' + id + ' ' + r.reason);
  }
  check('T-build-full', G.player.relics.length === 8, String(G.player.relics.length));
  const atkBeforeRetire = G.getPlayerAtk();
  const ninth = G.applyRelic(G.player, 'vampiric-fang', {});
  check('T-ninth-grant-ok', !!(ninth && ninth.ok), JSON.stringify(ninth));
  check('T-retirement-happened', ninth.removed === 'titan-grip',
    'removed=' + ninth.removed);
  check('T-boons-survive-retirement',
    JSON.stringify(G.player.milestoneBonus) === bonusBefore,
    JSON.stringify(G.player.milestoneBonus));
  // The retired relic's own bonus IS removed exactly (titan-grip +5 atk),
  // while the milestone +1 atk survives inside the total.
  check('T-retired-bonus-removed-exactly',
    G.getPlayerAtk() === atkBeforeRetire - 5 &&
    G.player.relics.indexOf('titan-grip') === -1,
    'atk ' + atkBeforeRetire + ' -> ' + G.getPlayerAtk());
}

// ============ summary ============
console.log('\nmc9-milestone: ' + passes + ' passed, ' + failures.length + ' failed');
if (failures.length) { console.log('FAILURES: ' + failures.join(', ')); process.exit(1); }

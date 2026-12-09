'use strict';
// THE MOSSY CRYPT — MC-129 + MC-130 (Wave 10 stabilization, W-STAB-A).
//
//   MC-129 — Persist deterministic damage accumulators: the three
//     gameplay-affecting dose residues (_mc9F6DoseAcc/_mc9F6DoseFloor,
//     _mc9ArmaAcc/_mc9ArmaFloor, _mc9F21Acc/_mc9F21Floor in
//     src/combat/combat.js) are module-level globals that serializeRun()
//     never writes and restoreRun() never reads. A suspend/restart/
//     resume therefore restarts every residue at zero mid-floor, so the
//     resumed run deals DIFFERENT damage from the uninterrupted run
//     with the same seed and the same actions. The fix is ONE
//     authoritative run-state contract (mc9DoseSerialize /
//     mc9DoseRestore / mc9DoseReset / mc9DoseValidate in combat.js),
//     serialized into the EXISTING save path only — no new persistence
//     backend (MC-051 Option B stays BLOCKED).
//   MC-130 — Cross-run state isolation: a new run after death /
//     victory / abandonment must never inherit accumulator values or
//     stale floor markers. The sharpest form of the defect is the
//     stale-marker carry: the lazy floor-change reset keys on
//     floorNum CHANGE as seen by the next hit, so a run that ends on
//     F7 with acc=50 and is followed (same process) by a run that
//     re-enters F7 inherits acc=50 on its very first F7 hit.
//
// Boot model: vm-boot.cjs (shared game boot) + a localStorage stub
// attached to the sandbox AFTER boot (the game resolves localStorage
// at call time, so a post-boot attach is exact). A "process restart"
// is a fresh vm context sharing ONLY the backing store object —
// exactly the mc9-persist.cjs / mc9-mc111-113.cjs model.
//
// Sections:
//   R  reproduction (pre-fix these FAIL — the defect, demonstrated):
//      R1 serializeRun carries no dose field; R2 a fresh boot +
//      restore loses the residue; R3 paired bot traces diverge after
//      suspend/resume.
//   V  validation / migration of the dose block in _validateSave.
//   F  floor-transition handling after a restore.
//   C  MC-130 cross-run isolation (death / victory / abandonment /
//      same-seed repeat in one process / legacy dose-less restore).
//   P  paired bot proofs: suspend/resume trace identity + behaviour
//      preservation (uninterrupted trace hash — compare against the
//      pre-fix baseline hash recorded in MC9_MC129_130_EVIDENCE.md).
//
// Usage: node tests/harness/mc9-mc129-130.cjs
// Exits 0 only when every check passes.
const fs = require('fs');
const path = require('path');
const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');
const measure = require('./mc9-measure.cjs');

const ROOT = path.join(__dirname, '..', '..');

let passes = 0;
const failures = [];
function check(name, ok, extra = '') {
  if (ok) { passes++; console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}
function hashOf(obj) {
  const s = JSON.stringify(obj);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return 'h' + h.toString(36) + '-' + s.length.toString(36);
}

// ---- boot: one "process" sharing only the store object ----
function bootProcess(store) {
  const G = boot(script);
  const lsStub = {
    getItem: (k) => (typeof store[k] === 'string' ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  G.localStorage = lsStub;
  G.Date = Date;
  return G;
}

const FOE = { name: 'Skeleton', type: 'skeleton', hp: 100, maxhp: 100, atk: 5, boss: false, x: 0, y: 0 };
function freshPlayer() {
  return {
    x: 1, y: 1, hp: 1000, maxhp: 1000, weaponIdx: 0, potions: 2, flash: 0,
    classId: 'knight', classAtkBonus: 0, classCritBonus: 0, classDodgeBonus: 0,
    relics: [], bonusMaxHp: 0, bonusAtk: 0, potionBonus: 0, goldMult: 1,
    critChance: 0, dodgeChance: 0, lifesteal: 0, thorns: 0,
    consumables: { bomb: 0, bandage: 0, smoke: 0 },
  };
}
function doseState(G) {
  return {
    f6acc: G._mc9F6DoseAcc, f6floor: G._mc9F6DoseFloor,
    armaAcc: G._mc9ArmaAcc, armaFloor: G._mc9ArmaFloor,
    f21acc: G._mc9F21Acc, f21floor: G._mc9F21Floor,
  };
}
function doseZeroed(G) {
  const d = doseState(G);
  return d.f6acc === 0 && d.f6floor === -1 && d.armaAcc === 0 && d.armaFloor === -1
    && d.f21acc === 0 && d.f21floor === -1;
}
// One landed hit of `dmg` on the current floor; returns HP lost.
function hit(G, dmg) {
  const before = G.player.hp;
  G.enemyDamagePlayer(FOE, dmg);
  return before - G.player.hp;
}
// Per-step trace record for paired comparison.
function traceStep(G) {
  const d = doseState(G);
  return {
    t: G.turnCount, f: G.floorNum, hp: G.player.hp, gold: G.gold, kills: G.kills,
    rng: (G.RNG && G.RNG._state) || 0,
    dmgTaken: (G.runStats && G.runStats.damageTaken) || 0,
    f6a: d.f6acc, f6f: d.f6floor, arma: d.armaAcc, armaf: d.armaFloor,
    f21a: d.f21acc, f21f: d.f21floor,
    x: G.player.x, y: G.player.y, foes: G.enemies.length, st: G.gameState,
  };
}
function botCtx(seed) {
  return { rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0 };
}
function stepBot(G, ctx) { bot.stepSkilledV12(G, ctx); }

// Drive the bot until pred(G, steps) is true or maxSteps is hit.
// Returns { steps, trace } with a per-step trace.
function drive(G, ctx, pred, maxSteps) {
  const trace = [];
  let steps = 0;
  while (G.gameState === 'playing' && steps < maxSteps && !pred(G, steps)) {
    stepBot(G, ctx);
    steps++;
    trace.push(traceStep(G));
  }
  return { steps, trace };
}

// Find a seed whose bot run reaches a dose band with a non-zero
// residue, so the paired tests have something to lose. Returns
// { seed, stepsToSuspend, preTrace } or null.
function findDoseSeed(seeds, cls, diff) {
  for (const seed of seeds) {
    const G = bootProcess({});
    measure.startSeededRun(G, cls, diff, seed);
    const ctx = botCtx(seed);
    const r = drive(G, ctx, (g) => g.floorNum >= 6 && g.floorNum <= 9 && g._mc9F6DoseAcc !== 0, 1500);
    if (G.gameState === 'playing' && G.floorNum >= 6 && G.floorNum <= 9 && G._mc9F6DoseAcc !== 0) {
      return { seed, stepsToSuspend: r.steps, preTrace: r.trace, floor: G.floorNum, acc: G._mc9F6DoseAcc };
    }
  }
  return null;
}

console.log('--- R: reproduction (dose residue is not serialized) ---');
// R1: build a non-zero F6 residue with direct hits, then serialize.
// Unit saves are built from a REAL run (resetRun -> genFloor) with
// floorNum then moved to 7: the save grid is F1's, which validates
// (stairs present, player/enemies on floor tiles, connected), while
// the dose functions key only on floorNum. A save built from a bare
// freshPlayer() has no generated grid and can never validate.
function runOnFloor7(seed) {
  const G = bootProcess({});
  measure.startSeededRun(G, 'knight', 'delver', seed || 4242);
  G.floorNum = 7;
  return G;
}
{
  const G = runOnFloor7();
  hit(G, 10); hit(G, 10); hit(G, 5); // residue: 10+10+5 dmg at 10% -> acc 50
  const accBefore = G._mc9F6DoseAcc;
  check('R1 residue is non-zero before serialize', accBefore === 50, 'acc=' + accBefore);
  const json = G.serializeRun();
  check('R1 serializeRun returns JSON', typeof json === 'string' && json.length > 0);
  const save = JSON.parse(json);
  check('R1 save carries the dose block', !!save.dose && typeof save.dose === 'object',
    save.dose ? JSON.stringify(save.dose) : 'no dose field');
  if (save.dose) {
    check('R1 dose block holds the F6 residue', save.dose.f6Acc === 50 && save.dose.f6Floor === 7,
      JSON.stringify(save.dose));
  }
}
// R2: fresh boot + restore loses the residue (pre-fix) / keeps it (post-fix).
{
  const store = {};
  const G1 = runOnFloor7();
  hit(G1, 10); hit(G1, 10); hit(G1, 5);
  const json = G1.serializeRun();
  const G2 = bootProcess(store);
  const res = G2.restoreRun(json);
  check('R2 restoreRun accepts the save', res.ok === true, res.reason || '');
  check('R2 restored F6 residue is 50', G2._mc9F6DoseAcc === 50, 'acc=' + G2._mc9F6DoseAcc);
  check('R2 restored F6 floor marker is 7', G2._mc9F6DoseFloor === 7, 'floor=' + G2._mc9F6DoseFloor);
  // And the resumed run cuts exactly like the uninterrupted one.
  // 11 hits of 5 on F7: from acc=50 the cut count is 6 (lost 49);
  // from acc=0 (the pre-fix resumed residue) it is 5 (lost 50).
  // (10-damage hits cannot distinguish: they cut exactly 1 each
  // time whether the residue starts at 0 or 50.)
  G2.player.hp = 1000;
  let lost = 0;
  for (let i = 0; i < 11; i++) lost += hit(G2, 5);
  check('R2 resumed hit sequence loses 49 (acc 50 carries)', lost === 49, 'lost=' + lost);
}

console.log('--- V: validation + legacy migration of the dose block ---');
function validSaveWithDose() {
  const G = runOnFloor7();
  hit(G, 10); // acc 100 -> cut 1 -> acc 0
  hit(G, 5); // acc 50 (hp stays under maxhp — never set hp above it:
  // a save with hp > maxhp fails validation for its own reasons)
  return G.serializeRun();
}
function tryRestore(mutatedJson) {
  const G = bootProcess({});
  return { G, res: G.restoreRun(mutatedJson) };
}
{
  const base = JSON.parse(validSaveWithDose());
  // V1: tampered acc values are rejected.
  const tampers = [
    ['acc negative', (s) => { s.dose.f6Acc = -1; }],
    ['acc non-integer', (s) => { s.dose.f6Acc = 1.5; }],
    ['acc huge', (s) => { s.dose.f6Acc = 9999999; }],
    ['acc string', (s) => { s.dose.f6Acc = '50'; }],
    ['floor out of range', (s) => { s.dose.f6Floor = 26; }],
    ['floor non-integer', (s) => { s.dose.f6Floor = 7.5; }],
    ['acc>0 outside the band', (s) => { s.dose.f6Floor = 3; }],
    ['acc>0 with floor -1', (s) => { s.dose.f6Floor = -1; }],
    ['dose not an object', (s) => { s.dose = 'x'; }],
    ['arma acc>0 outside 16-19', (s) => { s.dose.armaAcc = 10; s.dose.armaFloor = 20; }],
    ['f21 acc>0 outside 21-24', (s) => { s.dose.f21Acc = 10; s.dose.f21Floor = 25; }],
  ];
  for (const [name, fn] of tampers) {
    const s = JSON.parse(JSON.stringify(base));
    if (!s.dose || typeof s.dose !== 'object') {
      check('V1 restore rejects tampered dose: ' + name, false, 'no dose field to tamper (pre-fix)');
      continue;
    }
    fn(s);
    const { res } = tryRestore(JSON.stringify(s));
    check('V1 restore rejects tampered dose: ' + name, res.ok === false, res.ok ? 'accepted!' : res.reason);
  }
  // V2: a well-formed dose block restores exactly (all three doses).
  {
    const s = JSON.parse(JSON.stringify(base));
    s.dose = { f6Acc: 50, f6Floor: 7, armaAcc: 28, armaFloor: 17, f21Acc: 56, f21Floor: 22 };
    const { G, res } = tryRestore(JSON.stringify(s));
    check('V2 well-formed dose restores', res.ok === true, res.reason || '');
    const d = doseState(G);
    check('V2 all six values restored exactly',
      d.f6acc === 50 && d.f6floor === 7 && d.armaAcc === 28 && d.armaFloor === 17
      && d.f21acc === 56 && d.f21floor === 22, JSON.stringify(d));
  }
  // V3: legacy save (no dose field at all) migrates to zeros.
  {
    const s = JSON.parse(JSON.stringify(base));
    delete s.dose;
    const { G, res } = tryRestore(JSON.stringify(s));
    check('V3 dose-less legacy save restores', res.ok === true, res.reason || '');
    check('V3 legacy restore zeroes the residues', doseZeroed(G), JSON.stringify(doseState(G)));
  }
  // V4: a failed (tampered) restore leaves live state untouched.
  {
    const G = runOnFloor7();
    hit(G, 10); hit(G, 5); // acc 50+... 10->acc 100 cut 1 acc 0; 5->acc 50
    const before = JSON.stringify(doseState(G));
    const s = JSON.parse(JSON.stringify(base));
    if (!s.dose || typeof s.dose !== 'object') {
      check('V4 tampered restore fails', false, 'no dose field to tamper (pre-fix)');
      check('V4 failed restore leaves residues untouched', false, 'no dose field to tamper (pre-fix)');
    } else {
      s.dose.f6Acc = -5;
      const res = G.restoreRun(JSON.stringify(s));
      check('V4 tampered restore fails', res.ok === false);
      check('V4 failed restore leaves residues untouched',
        JSON.stringify(doseState(G)) === before, JSON.stringify(doseState(G)));
    }
  }
}

console.log('--- F: floor-transition handling after a restore ---');
{
  const store = {};
  const G1 = runOnFloor7();
  hit(G1, 10); hit(G1, 5); // acc 50 on F7
  const json = G1.serializeRun();
  const G2 = bootProcess(store);
  const res = G2.restoreRun(json);
  check('F1 restore ok', res.ok === true, res.reason || '');
  // F2: same floor continues the residue (the MC-129 core).
  // 11 hits of 5 from acc=50 lose 49 (6 cuts); from acc=0 they lose 50.
  G2.player.hp = 1000;
  let lost = 0;
  for (let i = 0; i < 11; i++) lost += hit(G2, 5);
  check('F2 resumed F7 hits continue the residue (lost 49)', lost === 49, 'lost=' + lost);
  // F3: descending to F8 resets the residue on the first F8 hit.
  G2.floorNum = 8;
  G2.player.hp = 1000;
  let lost8 = 0;
  for (let i = 0; i < 10; i++) lost8 += hit(G2, 10);
  check('F3 F8 sequence from a fresh residue loses 90', lost8 === 90, 'lost=' + lost8);
  check('F3 floor marker followed the descend', G2._mc9F6DoseFloor === 8, 'floor=' + G2._mc9F6DoseFloor);
}

console.log('--- C: MC-130 cross-run isolation ---');
{
  // C1: death, then a new run in the SAME process, re-entering the
  // same floor — the stale-marker carry. Pre-fix the second run's
  // first F7 hits inherit run 1's acc=50; post-fix they start at 0.
  const G = bootProcess({});
  G.player = freshPlayer();
  G.gameState = 'playing';
  G.floats = [];
  G.floorNum = 7;
  hit(G, 10); hit(G, 5); // run 1: acc 50 on F7
  check('C1 run 1 residue is 50', G._mc9F6DoseAcc === 50, 'acc=' + G._mc9F6DoseAcc);
  // Kill run 1 through the real damage path. The killing blow is a
  // 10-damage hit: acc 50 + 100 -> cut 1 -> acc stays 50, so the
  // residue SURVIVES the death (a 5-damage killing blow would spend
  // it: 50 + 50 -> cut 1 -> acc 0 — and hide the defect).
  G.player.hp = 1;
  hit(G, 10);
  check('C1 run 1 died', G.gameState === 'dead', 'state=' + G.gameState);
  check('C1 run 1 residue survived its death', G._mc9F6DoseAcc === 50, 'acc=' + G._mc9F6DoseAcc);
  // New run, same process, same seed path as a real restart.
  G.setDifficulty('delver');
  G.resetRun('knight', 4242);
  check('C1 new run zeroes the residues', doseZeroed(G), JSON.stringify(doseState(G)));
  // Re-enter F7 in the new run and measure the first hits.
  // 11 hits of 5 from a zero residue lose 50; from a stale acc=50
  // they would lose 49 — the residue, not just the total, is the test.
  G.floorNum = 7;
  G.player.hp = 1000;
  let lost = 0;
  for (let i = 0; i < 11; i++) lost += hit(G, 5);
  check('C1 new-run F7 sequence loses 50 (no stale carry)', lost === 50, 'lost=' + lost);
}
{
  // C2: victory, then a new run in the same process.
  const G = bootProcess({});
  G.player = freshPlayer();
  G.gameState = 'playing';
  G.floats = [];
  G.floorNum = 17;
  hit(G, 10); hit(G, 10); // arma acc: 10*28=280 cut 2 acc 80; +280=360 cut 3 acc 60
  check('C2 run 1 arma residue is 60', G._mc9ArmaAcc === 60, 'acc=' + G._mc9ArmaAcc);
  G.winGame();
  check('C2 run 1 won', G.gameState === 'won', 'state=' + G.gameState);
  G.setDifficulty('delver');
  G.resetRun('knight', 4242);
  check('C2 new run after victory zeroes the residues', doseZeroed(G), JSON.stringify(doseState(G)));
}
{
  // C3: abandonment (quit to menu), then a new run.
  const G = bootProcess({});
  G.player = freshPlayer();
  G.gameState = 'playing';
  G.floats = [];
  G.floorNum = 22;
  hit(G, 10); // f21 acc 280 -> cut 2 -> acc 80
  check('C3 run 1 f21 residue is 80', G._mc9F21Acc === 80, 'acc=' + G._mc9F21Acc);
  G.quitToMenu();
  check('C3 run 1 abandoned', G.gameState === 'start', 'state=' + G.gameState);
  G.setDifficulty('delver');
  G.resetRun('knight', 4242);
  check('C3 new run after abandonment zeroes the residues', doseZeroed(G), JSON.stringify(doseState(G)));
}
{
  // C4: restoring a LEGACY (dose-less) save in a process whose stale
  // residues are non-zero must zero them, not inherit them.
  const G = runOnFloor7();
  hit(G, 10); hit(G, 5); // stale acc 50 in this process
  const legacy = JSON.parse(G.serializeRun());
  delete legacy.dose;
  const res = G.restoreRun(JSON.stringify(legacy));
  check('C4 legacy restore in a dirty process succeeds', res.ok === true, res.reason || '');
  check('C4 legacy restore zeroes the residues', doseZeroed(G), JSON.stringify(doseState(G)));
}
{
  // C5: the contract functions exist and round-trip standalone.
  const G = bootProcess({});
  check('C5 mc9DoseSerialize exists', typeof G.mc9DoseSerialize === 'function');
  check('C5 mc9DoseRestore exists', typeof G.mc9DoseRestore === 'function');
  check('C5 mc9DoseReset exists', typeof G.mc9DoseReset === 'function');
  if (typeof G.mc9DoseSerialize === 'function') {
    G.floorNum = 7;
    G.player = freshPlayer();
    G.gameState = 'playing';
    G.floats = [];
    hit(G, 5);
    const snap = G.mc9DoseSerialize();
    check('C5 serialize captures the residue', snap && snap.f6Acc === 50 && snap.f6Floor === 7,
      JSON.stringify(snap));
    G.mc9DoseReset();
    check('C5 reset zeroes', doseZeroed(G), JSON.stringify(doseState(G)));
    const ok = G.mc9DoseRestore(snap);
    check('C5 restore returns true', ok === true);
    check('C5 restore brings the residue back',
      G._mc9F6DoseAcc === 50 && G._mc9F6DoseFloor === 7,
      JSON.stringify(doseState(G)));
    const bad = G.mc9DoseRestore({ f6Acc: -1, f6Floor: 7, armaAcc: 0, armaFloor: -1, f21Acc: 0, f21Floor: -1 });
    check('C5 restore rejects a bad block', bad === false);
    check('C5 rejected restore leaves state untouched',
      G._mc9F6DoseAcc === 50 && G._mc9F6DoseFloor === 7, JSON.stringify(doseState(G)));
  }
}

console.log('--- P: paired bot proofs (suspend/resume + behaviour preservation) ---');
const found = findDoseSeed([61, 62, 63, 64, 65, 66, 67, 68], 'knight', 'delver');
check('P0 a seed reaches F6-9 with a non-zero residue', !!found,
  found ? ('seed ' + found.seed + ' F' + found.floor + ' acc ' + found.acc + ' after ' + found.stepsToSuspend + ' steps') : 'no seed in 61-68 reached F6-9 with acc!=0');
if (found) {
  const { seed } = found;
  const POST_STEPS = 200;
  // P1: uninterrupted run A — drive to the suspend point, then on.
  const storeA = {};
  const GA = bootProcess(storeA);
  measure.startSeededRun(GA, 'knight', 'delver', seed);
  const ctxA = botCtx(seed);
  const driveA1 = drive(GA, ctxA, () => false, found.stepsToSuspend);
  const traceApre = driveA1.trace;
  const driveA2 = drive(GA, ctxA, () => false, POST_STEPS);
  const traceApost = driveA2.trace;
  const outcomeA = GA.gameState;
  check('P1 run A reached the suspend point', driveA1.steps === found.stepsToSuspend,
    'steps=' + driveA1.steps + ' expected=' + found.stepsToSuspend);
  // P2: run B — same seed, same steps, then suspend / fresh boot / resume.
  const storeB = {};
  const GB = bootProcess(storeB);
  measure.startSeededRun(GB, 'knight', 'delver', seed);
  const ctxB = botCtx(seed);
  const driveB1 = drive(GB, ctxB, () => false, found.stepsToSuspend);
  check('P2 run B pre-suspend trace matches run A exactly',
    JSON.stringify(driveB1.trace) === JSON.stringify(traceApre),
    'B steps=' + driveB1.steps + ' A steps=' + driveA1.steps);
  const doseAtSuspend = doseState(GB);
  check('P2 residue non-zero at suspend', doseAtSuspend.f6acc !== 0, JSON.stringify(doseAtSuspend));
  const sus = GB.suspendRun();
  check('P2 suspendRun ok + durable', sus.ok === true && sus.durability === 'durable',
    JSON.stringify(sus));
  check('P2 Continue is offered after suspend', GB.hasSuspendedRun() === true);
  // Fresh "process", same store: the restart.
  const GB2 = bootProcess(storeB);
  const res = GB2.resumeRun();
  check('P2 resumeRun ok after restart', res.ok === true, res.reason || JSON.stringify(res));
  check('P2 resumed residue equals the suspended residue',
    JSON.stringify(doseState(GB2)) === JSON.stringify(doseAtSuspend),
    JSON.stringify(doseState(GB2)) + ' vs ' + JSON.stringify(doseAtSuspend));
  const driveB2 = drive(GB2, ctxB, () => false, POST_STEPS);
  const traceBpost = driveB2.trace;
  check('P3 post-resume trace matches the uninterrupted trace exactly',
    JSON.stringify(traceBpost) === JSON.stringify(traceApost),
    'B steps=' + driveB2.steps + ' A steps=' + driveA2.steps
    + (JSON.stringify(traceBpost) !== JSON.stringify(traceApost) ? ' | first diff at index '
      + (function () { for (let i = 0; i < Math.min(traceBpost.length, traceApost.length); i++) if (JSON.stringify(traceBpost[i]) !== JSON.stringify(traceApost[i])) return i + ' A=' + JSON.stringify(traceApost[i]) + ' B=' + JSON.stringify(traceBpost[i]); return 'length ' + traceApost.length + ' vs ' + traceBpost.length; })() : ''));
  // P4: behaviour preservation — the uninterrupted trace hash is the
  // frozen-balance fingerprint. It must equal the pre-fix baseline
  // hash in MC9_MC129_130_EVIDENCE.md; any change means the fix
  // altered live play and must be reported to the coordinator.
  const traceHash = hashOf({ pre: traceApre, post: traceApost });
  console.log('TRACE-HASH | seed ' + seed + ' knight/delver | ' + traceHash
    + ' | preSteps=' + traceApre.length + ' postSteps=' + traceApost.length
    + ' outcome=' + outcomeA);
  try {
    fs.mkdirSync(path.join(ROOT, 'verify', 'mc9-mc129-130'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'verify', 'mc9-mc129-130', 'trace-' + seed + '-knight-delver.json'),
      JSON.stringify({ seed, cls: 'knight', diff: 'delver', hash: traceHash, pre: traceApre, post: traceApost }, null, 1));
  } catch (e) { console.log('TRACE-WRITE-FAILED | ' + e.message); }

  // P5: same-seed repeat in ONE process (MC-130 end-to-end). Run 1
  // is bot-driven to the dose floor and dies there with a live
  // residue. Run 2 (same process, same seed, real resetRun) then
  // re-enters that floor and takes the distinguishing hit sequence.
  // The re-entry is direct (floorNum set, no intervening hits) —
  // the exact condition under which a stale floor marker bites: a
  // real run that reaches the floor without a landed hit (every
  // swing dodged — a dodge never reaches the dose apply, so the
  // marker is never re-keyed) hits the same path. A natural bot
  // climb masks the defect instead: the first landed hit on F1-F5
  // re-keys the marker and zeroes the residue, so a bot-only repeat
  // passes pre-fix too — the C1 unit check is the sharp version of
  // that climb, this is the sharp version of the repeat.
  function bandTrace(G, ctx, targetFloor, maxSteps) {
    const band = [];
    let steps = 0;
    // Stop while STILL on the band floor once the residue there is
    // non-zero (so the caller can kill the run on that floor with a
    // live residue — the exact stale-marker setup for MC-130), or
    // when the run leaves / ends.
    const bandAcc = () => (targetFloor >= 6 && targetFloor <= 9) ? G._mc9F6DoseAcc
      : (targetFloor >= 16 && targetFloor <= 19) ? G._mc9ArmaAcc : G._mc9F21Acc;
    while (G.gameState === 'playing' && steps < maxSteps) {
      stepBot(G, ctx);
      steps++;
      if (G.floorNum === targetFloor) {
        band.push(traceStep(G));
        if (band.length >= 30 && bandAcc() !== 0) break;
      }
      if (G.floorNum > targetFloor) break;
    }
    return { band, steps };
  }
  // The distinguishing sequence is 3 hits of 3. An F6 residue is
  // always a multiple of 10 (dmg * 10 per hit, cuts remove 100s),
  // so ANY non-zero stale residue s >= 10 pushes the third hit
  // across a hundred-boundary: fresh loses 9, stale loses 8. (The
  // 11x5 sequence used in C1 only distinguishes s >= 50.)
  function distinguishingLoss(G, floor) {
    G.floorNum = floor;
    G.player.hp = 1000;
    let lost = 0;
    for (let i = 0; i < 3; i++) lost += hit(G, 3);
    return lost;
  }
  const G1 = bootProcess({});
  measure.startSeededRun(G1, 'knight', 'delver', seed);
  const r1 = bandTrace(G1, botCtx(seed), found.floor, 1500);
  check('P5 run 1 reached F' + found.floor + ' with hits', r1.band.length > 5, 'bandSteps=' + r1.band.length);
  check('P5 run 1 stopped on F' + found.floor + ' with a live residue',
    G1.gameState === 'playing' && G1.floorNum === found.floor && G1._mc9F6DoseAcc !== 0,
    'state=' + G1.gameState + ' floor=' + G1.floorNum + ' acc=' + G1._mc9F6DoseAcc);
  // Force death through the real damage path, on the band floor.
  // 10-damage killing blow: acc + 100 -> cut 1 -> the residue
  // SURVIVES the death (see C1).
  G1.player.hp = 1;
  hit(G1, 10);
  if (G1.gameState === 'playing') G1.loseGame();
  check('P5 run 1 died on the band floor', G1.gameState === 'dead', 'state=' + G1.gameState);
  const staleAcc = G1._mc9F6DoseAcc;
  check('P5 run 1 residue survived its death', staleAcc !== 0, 'acc=' + staleAcc);
  // Run 2: same process, same seed, real resetRun — then re-enter.
  measure.startSeededRun(G1, 'knight', 'delver', seed);
  const lost2 = distinguishingLoss(G1, found.floor);
  // Fresh-process control: same seed, same re-entry, no history.
  const G3 = bootProcess({});
  measure.startSeededRun(G3, 'knight', 'delver', seed);
  const lost3 = distinguishingLoss(G3, found.floor);
  check('P5 same-process repeat loses 9 on re-entry (no stale carry)',
    lost2 === 9, 'lost=' + lost2 + ' (stale acc was ' + staleAcc + ')');
  check('P5 same-process repeat matches a fresh process',
    lost2 === lost3, 'repeat=' + lost2 + ' fresh=' + lost3);
}

console.log('\n' + passes + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — ' + failures.join('; ') : ''));
process.exit(failures.length ? 1 : 0);

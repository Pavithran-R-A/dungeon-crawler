'use strict';
// THE MOSSY CRYPT — MC9 measurement-infrastructure regression tests
// (Addendum Group E: MC-079, MC-082, MC-083).
//
// Harness-only; no game code is touched. Fast by design (init-only
// boots + JSON reads + CLI spawns; no full sweeps) so it can run inside
// run-suite.sh's 600 s per-harness budget and on every change to the
// measurement drivers.
//
//   T1 (MC-082): sim-init == canonical-init on a fixed seed set.
//       Three entry points must produce byte-identical floor-1 state
//       when no boon is selected: (A) the live path
//       dispatchAction('start') with a pending seed (startGame ->
//       resetRun(cls, seed)); (B) the canonical seam resetRun(cls, seed);
//       (C) the legacy sim pattern resetRun(cls) + RNG.setSeed(seed) +
//       genFloor(). If any of them diverges, a simulation is not
//       measuring the game the player starts.
//   T2 (MC-082): the legacy pattern is NOT equivalent in general.
//       With Trail Rations (+1 potion) selected, the legacy pattern
//       records a different genPotionsBefore than the canonical seam
//       (the boon is applied before the second genFloor in the legacy
//       pattern, after it in the canonical one). The test asserts the
//       divergence is exactly that one field — and that the canonical
//       seam still matches the live path with the boon on. This is why
//       the drivers were switched to the canonical entry point instead
//       of relying on an equivalence proof.
//   T3 (MC-079): sweep-report validation. A truncated-cap summary (no
//       adaptive cap, no truncation label) fails validation; the
//       committed adaptive-cap Step 1 summaries pass; the committed
//       fixed-cap-1200 JSON fails (it is a frozen truncated record).
//   T4 (MC-079): static driver scan. No sweep driver in tests/harness
//       may report a win rate from a fixed truncating cap unless it
//       carries the TRUNCATED-CAP-FLOOR-METRIC marker (frozen paired
//       floor-metric drivers), and no driver may check the current
//       D-8.2 bands without the adaptive cap.
//   T5 (MC-083): band-check CLI exit codes on committed real data —
//       the Step 1 retune JSON passes (exit 0), the cap-1200 JSON fails
//       (exit 2), a missing file is an input error (exit 1).
//   T6 (MC-083): exit-code contract unit checks (0 / 1 / 2 distinct).
//
// Usage: node tests/harness/mc9-measure-tests.cjs
// Exits 0 only if every check passes. Bot version note: all sweep
// measurements in this workstream use bot v1.1 (mc9-step1-sweep.cjs)
// or the frozen v1.0 policy (cap1200 / ws3 / integration §D); bot v1.2
// (ws-mc9-f3verify, stairs-tile seek fix) is NOT in this base and is
// NOT the instrument here.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { boot, script } = require('./vm-boot.cjs');
const measure = require('./mc9-measure.cjs');

const ROOT = path.join(__dirname, '..', '..');
let failures = [];
let passes = 0;
function check(name, ok, extra) {
  if (ok) passes++;
  else failures.push(name + (extra ? ' — ' + extra : ''));
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
}

// ---------- shared snapshot ----------
function snapshot(G) {
  const pick = (o) => JSON.parse(JSON.stringify(o));
  return {
    grid: pick(G.grid), enemies: pick(G.enemies), items: pick(G.items),
    stairs: pick(G.stairs), player: pick(G.player),
    floorNum: G.floorNum, turnCount: G.turnCount, gold: G.gold, kills: G.kills,
    gameState: G.gameState, rngState: G.RNG._state, runSeed: G.getRunSeed(),
    runStats: pick(G.runStats), messages: pick(G.messages),
    genPotionsBefore: G.genPotionsBefore, genPotionsPlaced: G.genPotionsPlaced,
    genDrunkBefore: G.genDrunkBefore, genWeaponDueIdx: G.genWeaponDueIdx,
    lastGenAttempts: G.lastGenAttempts, lastReliefFloor: G.lastReliefFloor,
    traps: pick(G.traps), merchant: pick(G.merchant), secretRoom: pick(G.secretRoom),
    shrines: pick(G.shrines), vaults: pick(G.vaults), fountains: pick(G.fountains),
    merchantOpen: G.merchantOpen, runDifficulty: G.runDifficulty,
  };
}
function diffKeys(a, b) {
  const out = [];
  for (const k of Object.keys(a)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(k);
  return out;
}
function initLive(cls, diff, seed) { // (A) live path
  const G = boot(script);
  G.setDifficulty(diff);
  G.selectedClassId = cls;
  G.setPendingSeed(seed);
  if (!G.dispatchAction('start')) throw new Error('dispatchAction(start) refused');
  return snapshot(G);
}
function initCanonical(cls, diff, seed) { // (B) canonical seam
  const G = boot(script);
  measure.startSeededRun(G, cls, diff, seed);
  return snapshot(G);
}
function initLegacy(cls, diff, seed) { // (C) legacy sim pattern
  const G = boot(script);
  G.setDifficulty(diff);
  G.resetRun(cls);
  G.RNG.setSeed(seed);
  G.genFloor();
  return snapshot(G);
}

// ---------- T1: sim-init == canonical-init ----------
(function t1() {
  const cases = [];
  for (const seed of [1, 7, 13, 25, 42])
    for (const cls of ['knight', 'acolyte'])
      for (const diff of ['delver', 'wanderer']) cases.push([cls, diff, seed]);
  let abBad = 0, bcBad = 0, badDetail = '';
  for (const [cls, diff, seed] of cases) {
    const a = initLive(cls, diff, seed);
    const b = initCanonical(cls, diff, seed);
    const c = initLegacy(cls, diff, seed);
    const dab = diffKeys(a, b);
    const dbc = diffKeys(b, c);
    if (dab.length) { abBad++; badDetail = cls + '/' + diff + '/s' + seed + ' live!=canonical: ' + dab.join(','); }
    if (dbc.length) { bcBad++; badDetail = cls + '/' + diff + '/s' + seed + ' canonical!=legacy: ' + dbc.join(','); }
  }
  check('T1a live-path init == canonical-seam init on ' + cases.length + ' fixed cases (no boon)', abBad === 0, abBad ? badDetail : cases.length + ' cases identical');
  check('T1b legacy-pattern init == canonical-seam init on the same cases (no boon)', bcBad === 0, bcBad ? badDetail : cases.length + ' cases identical — existing sweep data unaffected by the entry switch');
})();

// ---------- T2: legacy pattern diverges with Trail Rations ----------
(function t2() {
  function withBoon(initFn, cls, diff, seed) {
    // Probe override: pretend the Trail Rations achievement is earned so
    // the boon can be selected in the headless boot (no meta on disk).
    const G = boot(script);
    G.setDifficulty(diff);
    G.isBoonUnlocked = () => true;
    G.setSelectedBoon('trail-rations');
    // Re-run the init inside this sandbox by replaying the same calls
    // initFn would make — simpler: call initFn on a fresh boot is wrong
    // (boon selection lives on the sandbox), so inline each pattern:
    if (initFn === 'live') {
      G.selectedClassId = cls;
      G.setPendingSeed(seed);
      if (!G.dispatchAction('start')) throw new Error('dispatchAction(start) refused');
    } else if (initFn === 'canonical') {
      measure.startSeededRun(G, cls, diff, seed);
    } else { // legacy
      G.resetRun(cls);
      G.RNG.setSeed(seed);
      G.genFloor();
    }
    return snapshot(G);
  }
  for (const seed of [1, 13]) {
    const a = withBoon('live', 'knight', 'delver', seed);
    const b = withBoon('canonical', 'knight', 'delver', seed);
    const c = withBoon('legacy', 'knight', 'delver', seed);
    const dab = diffKeys(a, b);
    const dbc = diffKeys(b, c);
    check('T2a Trail Rations s' + seed + ': live-path init == canonical-seam init', dab.length === 0, dab.length ? dab.join(',') : 'identical');
    check('T2b Trail Rations s' + seed + ': legacy pattern diverges from canonical ONLY on genPotionsBefore',
      dbc.length === 1 && dbc[0] === 'genPotionsBefore',
      'differs on: ' + (dbc.join(',') || '(none)') + ' | canonical genPotionsBefore=' + b.genPotionsBefore + ' legacy=' + c.genPotionsBefore + ' (potions=' + b.player.potions + ' both)');
  }
})();

// ---------- T3: sweep-report validation ----------
(function t3() {
  const truncated = { turnCap: 1200, allAttemptWinRate: 0.006, completedRunWinRate: 0.007 };
  check('T3a truncated-cap summary (fixed 1200, no label) FAILS validation',
    measure.validateSweepSummary(truncated).length > 0,
    measure.validateSweepSummary(truncated).join('; '));
  const adaptive = {
    capKind: 'adaptive-bounded', baseCap: 1200, hardCeiling: 3000, noProgressCutTurns: 300,
    allAttemptWinRate: 0.0952, completedRunWinRate: 0.0972, stalledProgressing: 2, stalledLooping: 8,
    byDiff: {
      delver: { allAttemptWinRate: 0.2381, completedRunWinRate: 0.2484, stalledProgressing: 2, stalledLooping: 5 },
      wanderer: { allAttemptWinRate: 0.0476, completedRunWinRate: 0.0482, stalledProgressing: 0, stalledLooping: 1 },
      nightmare: { allAttemptWinRate: 0, completedRunWinRate: 0, stalledProgressing: 0, stalledLooping: 2 },
    },
  };
  check('T3b adaptive-cap summary with rates + A/B split PASSES validation',
    measure.validateSweepSummary(adaptive).length === 0,
    measure.validateSweepSummary(adaptive).join('; '));
  const noSplit = Object.assign({}, adaptive);
  delete noSplit.stalledProgressing;
  check('T3c adaptive-cap summary WITHOUT the stall A/B split FAILS validation',
    measure.validateSweepSummary(noSplit).length > 0);
  const frozen = { capTruncated: true, capNote: 'Fixed 600 for paired comparison; floor metric only.', allAttemptWinRate: 0, completedRunWinRate: 0, stalledProgressing: 0, stalledLooping: 0 };
  check('T3d labelled frozen floor-metric summary PASSES validation (capTruncated + capNote)',
    measure.validateSweepSummary(frozen).length === 0,
    measure.validateSweepSummary(frozen).join('; '));
  for (const mode of ['retune', 'baseline']) {
    const p = path.join(ROOT, 'verify', 'mc9-step1', 'sweep-' + mode + '.json');
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const v = measure.validateSweepSummary(j.summary);
    check('T3e committed Step 1 ' + mode + ' summary PASSES validation (adaptive cap + rates + A/B split)', v.length === 0, v.join('; '));
  }
  const cap1200 = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify', 'mc-phase8-ws6-cap1200-results.json'), 'utf8'));
  const v1200 = measure.validateSweepSummary(cap1200);
  check('T3f committed fixed-cap-1200 JSON FAILS validation (frozen truncated record, no A/B split)',
    v1200.length > 0, v1200.join('; '));
})();

// ---------- T4: static driver scan ----------
(function t4() {
  const dir = path.join(ROOT, 'tests', 'harness');
  const files = fs.readdirSync(dir).filter((f) => /^(mc-|mc9-).*\.cjs$/.test(f));
  const skip = new Set(['mc9-measure.cjs', 'mc9-measure-tests.cjs', 'mc9-band-check.cjs']);
  const bad = [];
  for (const f of files) {
    if (skip.has(f)) continue;
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const fixedCap = /const TURN_CAP = (600|1200)\b/.test(src) || /TURN_CAP = parseInt\(process\.env\.TURN_CAP/.test(src);
    const reportsWinRate = /winRate|allAttemptWinRate|BAND \|/.test(src);
    const marker = src.indexOf('TRUNCATED-CAP-FLOOR-METRIC') !== -1;
    const checksCurrentBands = /D82_BANDS|checkBands\(/.test(src);
    const adaptive = src.indexOf("require('./mc9-measure.cjs')") !== -1 || src.indexOf("capKind: 'adaptive-bounded'") !== -1;
    if (fixedCap && reportsWinRate && !marker && !adaptive) bad.push(f + ': fixed truncating cap + win-rate report, no floor-metric marker');
    if (checksCurrentBands && !adaptive) bad.push(f + ': checks current D-8.2 bands without the adaptive cap');
  }
  check('T4a no sweep driver reports a win rate from an unlabelled truncating cap', bad.length === 0, bad.join('; ') || files.length + ' drivers scanned');
  for (const f of ['mc-phase8-ws3.cjs', 'mc-phase8-integration.cjs', 'mc-phase4-balance.cjs', 'mc9-f3-runs.cjs']) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    check('T4b ' + f + ' carries the frozen floor-metric marker', src.indexOf('TRUNCATED-CAP-FLOOR-METRIC') !== -1);
  }
})();

// ---------- T5: band-check CLI exit codes on committed real data ----------
(function t5() {
  function runCli(args) {
    return spawnSync(process.execPath, [path.join(ROOT, 'tests', 'harness', 'mc9-band-check.cjs')].concat(args), { encoding: 'utf8' });
  }
  const retune = runCli([path.join(ROOT, 'verify', 'mc9-step1', 'sweep-retune.json')]);
  check('T5a band-check on committed Step 1 retune JSON exits 0 (all bands pass)', retune.status === 0, 'exit=' + retune.status + ' ' + (retune.stdout || '').split('\n').slice(-2).join(' '));
  const cap1200 = runCli([path.join(ROOT, 'verify', 'mc-phase8-ws6-cap1200-results.json')]);
  // MC-088/089 (2026-12-06, Wave 1 integration): the hardened band-check
  // exits 1 on this file — it was never stamped with a 40-hex gameCommit,
  // so it is a validity error (missing provenance), not a band failure
  // (exit 2). The old expectation (exit 2) asserted the pre-hardening
  // tool contract; see MC9_MC84_93_EVIDENCE.md §MC-088/089.
  check('T5b band-check on committed cap-1200 JSON exits 1 (no provenance — validity error, not a band failure)', cap1200.status === 1, 'exit=' + cap1200.status);
  const missing = runCli([path.join(ROOT, 'verify', 'does-not-exist.json')]);
  check('T5c band-check on a missing file exits 1 (input error, distinct from band failure)', missing.status === 1, 'exit=' + missing.status);
})();

// ---------- T6: exit-code contract ----------
(function t6() {
  check('T6a execution valid + bands pass -> 0', measure.bandExitCode({ executionOk: true, bandPass: true }) === 0);
  check('T6b execution valid + bands fail -> 2', measure.bandExitCode({ executionOk: true, bandPass: false }) === 2);
  check('T6c execution invalid + bands pass -> 1', measure.bandExitCode({ executionOk: false, bandPass: true }) === 1);
  check('T6d execution invalid + bands fail -> 1 (execution error, not band failure)', measure.bandExitCode({ executionOk: false, bandPass: false }) === 1);
})();

console.log('\nmc9-measure-tests: ' + passes + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES:\n- ' + failures.join('\n- '));
  process.exit(1);
}

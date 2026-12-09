'use strict';
// THE MOSSY CRYPT — regression tests for the MC-140 full-tuple
// coverage checker (tests/harness/mc9-coverage.cjs).
//
// Asserts on synthetic fixtures and on the REAL committed sweep
// JSONs:
//   - an exact complete tuple passes;
//   - one missing cell, one duplicate, one unexpected seed, one
//     unknown class, one wrong candidate, one wrong bot version,
//     one wrong cap each fail with the right violation kind;
//   - the real arm 13-24 file passes its own spec exactly;
//   - pooling all five Wave 10 / Alt1 files against the four-set
//     spec is caught as 144 DUPLICATES (the integrated 13-24
//     reproduction) — the double-count the checker exists to catch;
//   - the CLI exits 0 on a pass and 1 on a violation.
//
// Usage: node tests/harness/mc9-coverage-tests.cjs
// Exits 0 only when every check passes.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const cov = require('./mc9-coverage.cjs');

const ROOT = path.join(__dirname, '..', '..');
const TOOL = path.join(__dirname, 'mc9-coverage.cjs');

const COMMIT_A = '287c3314515b21bc452feb394b9db633cd4353a3';
const COMMIT_B = '1676597a4d40b8d686d9dd4d27bfb078093a4d12';
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const CAP = { capKind: 'adaptive-bounded', baseCap: 1200, hardCeiling: 3000, noProgressCutTurns: 300, stallWindow: 100 };

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }

function spec(seeds) {
  return {
    candidate: COMMIT_A, driver: 'mc9-step1-sweep.cjs', botVersion: 'MC9-1.2',
    mode: 'validate', cap: clone(CAP), seeds,
  };
}
function record(diff, cls, seed, overrides) {
  const r = {
    seed, difficulty: diff, class: cls, outcome: 'dead',
    gameCommit: COMMIT_A, botVersion: 'MC9-1.2', mode: 'validate',
    baseCap: 1200, hardCeiling: 3000, noProgressCutTurns: 300,
  };
  return Object.assign(r, overrides || {});
}
function buildData(records) {
  return {
    driver: 'mc9-step1-sweep.cjs',
    summary: { capKind: 'adaptive-bounded', stallWindow: 100 },
    results: records,
  };
}
function fullRecords(seeds) {
  const out = [];
  for (const diff of DIFFS)
    for (const cls of CLASSES)
      for (const s of seeds) out.push(record(diff, cls, s));
  return out;
}

// ---- T1: exact complete tuple passes ----
{
  const r = cov.checkFullCoverage(buildData(fullRecords([1, 2])), spec([1, 2]));
  check('T1 exact 24-cell tuple passes', r.pass && r.stats.seen === 24,
    'seen=' + r.stats.seen + ' expected=' + r.stats.expectedCells);
}

// ---- T2: one missing cell fails ----
{
  const recs = fullRecords([1, 2]).filter((r) => !(r.difficulty === 'nightmare' && r.class === 'ranger' && r.seed === 2));
  const r = cov.checkFullCoverage(buildData(recs), spec([1, 2]));
  check('T2 one missing cell fails', !r.pass && r.stats.missing.length === 1,
    r.violations.join('; '));
  check('T2 missing cell names the tuple',
    r.stats.missing[0].indexOf('nightmare') !== -1 && r.stats.missing[0].indexOf('ranger') !== -1);
}

// ---- T3: one duplicate fails ----
{
  const recs = fullRecords([1, 2]);
  recs.push(clone(recs[0]));
  const r = cov.checkFullCoverage(buildData(recs), spec([1, 2]));
  check('T3 one duplicate fails', !r.pass && r.stats.duplicates.length === 1,
    r.violations.join('; '));
}

// ---- T4: incompatible measurement versions fail ----
{
  const cases = [];
  const recsA = fullRecords([1, 2]); recsA[0].gameCommit = COMMIT_B;
  cases.push(['wrong candidate', recsA]);
  const recsB = fullRecords([1, 2]); recsB[0].botVersion = 'MC9-1.1';
  cases.push(['wrong botVersion', recsB]);
  const recsC = fullRecords([1, 2]); recsC[0].hardCeiling = 2500;
  cases.push(['wrong cap', recsC]);
  const recsD = fullRecords([1, 2]); recsD[0].mode = 'retune';
  cases.push(['wrong mode', recsD]);
  for (const [name, recs] of cases) {
    const r = cov.checkFullCoverage(buildData(recs), spec([1, 2]));
    check('T4 ' + name + ' rejected as incompatible',
      !r.pass && r.stats.incompatible.length === 1, r.violations.join('; '));
  }
  const wrongDriver = buildData(fullRecords([1, 2]));
  wrongDriver.driver = 'mc9-balance-sweep.cjs';
  const rD = cov.checkFullCoverage(wrongDriver, spec([1, 2]));
  check('T4 wrong driver stamp rejected', !rD.pass && rD.violations.some((v) => v.indexOf('driver stamp') !== -1));
}

// ---- T5: unexpected cell + unsupported config fail ----
{
  const recs = fullRecords([1, 2]);
  recs.push(record('delver', 'knight', 3)); // seed outside the spec
  const r = cov.checkFullCoverage(buildData(recs), spec([1, 2]));
  check('T5 seed outside the spec is an unexpected cell',
    !r.pass && r.stats.unexpected.length === 1, r.violations.join('; '));
  const recs2 = fullRecords([1, 2]);
  recs2.push(record('delver', 'bard', 1)); // unknown class
  const r2 = cov.checkFullCoverage(buildData(recs2), spec([1, 2]));
  check('T5 unknown class is an unsupported config',
    !r2.pass && r2.stats.unsupported.length === 1, r2.violations.join('; '));
  const recs3 = fullRecords([1, 2]);
  recs3.push(record('mythic', 'knight', 1)); // unknown difficulty
  const r3 = cov.checkFullCoverage(buildData(recs3), spec([1, 2]));
  check('T5 unknown difficulty is an unsupported config',
    !r3.pass && r3.stats.unsupported.length === 1);
}

// ---- T6: summary-only files cannot pass the full-tuple check ----
{
  const r = cov.checkFullCoverage({ summary: { byDiff: {} } }, spec([1, 2]));
  check('T6 summary-only file fails (no records to key)',
    !r.pass && r.violations[0].indexOf('summary-only') !== -1);
}

// ---- T7: the real arm 13-24 file passes its own spec exactly ----
{
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/mc9-balance/mc9-alt1-arm-seeds13-24.json'), 'utf8'));
  const r = cov.checkFullCoverage(data, spec({ from: 13, to: 24 }));
  check('T7 real arm seeds13-24 passes its exact spec (144/144)',
    r.pass && r.stats.seen === 144, 'seen=' + r.stats.seen + ' | ' + r.violations.join('; '));
}

// ---- T8: pooling all five files double-counts 13-24 (144 duplicates) ----
{
  const files = [
    'verify/mc9-balance/mc9-alt1-arm-seeds13-24.json',
    'verify/mc9-balance/mc9-alt1-arm-seeds25-36.json',
    'verify/mc9-balance/mc9-alt1-arm-seeds37-60.json',
    'verify/mc9-balance/mc9-wave10-fresh-seeds61-84.json',
    'verify/mc9-balance/mc9-wave10-integrated-seeds13-24.json',
  ];
  // A naive pool stamps one candidate on every record; the checker
  // must refuse it. Here the five files carry TWO candidates, so a
  // single-candidate spec already rejects the wave10 files as
  // incompatible — which is the correct verdict for a one-candidate
  // pool. The duplicate test therefore runs per-candidate: the arm
  // spec accepts the three arm files, and the wave10 spec accepts
  // the two wave10 files; merging the two accepted sets is a
  // provenance decision (MC-139), not a coverage decision.
  const armSpec = spec({ from: 13, to: 60 });
  let armRecs = [];
  for (const f of files.slice(0, 3)) {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    armRecs = armRecs.concat(d.results);
  }
  const armData = { driver: 'mc9-step1-sweep.cjs', summary: { capKind: 'adaptive-bounded', stallWindow: 100 }, results: armRecs };
  const rArm = cov.checkFullCoverage(armData, armSpec);
  check('T8 three arm files pass the 13-60 spec (576/576)',
    rArm.pass && rArm.stats.seen === 576, 'seen=' + rArm.stats.seen);
  // Now the double-count: the integrated 13-24 reproduction appended
  // to the arm set, under ONE candidate stamp, is 144 duplicates.
  const dupRecs = armRecs.concat(JSON.parse(fs.readFileSync(path.join(ROOT, files[4]), 'utf8')).results
    .map((r) => { const c = clone(r); c.gameCommit = COMMIT_A; return c; }));
  const dupData = { driver: 'mc9-step1-sweep.cjs', summary: { capKind: 'adaptive-bounded', stallWindow: 100 }, results: dupRecs };
  const rDup = cov.checkFullCoverage(dupData, armSpec);
  check('T8 re-stamped reproduction caught as 144 duplicates',
    !rDup.pass && rDup.stats.duplicates.length === 144, 'duplicates=' + rDup.stats.duplicates.length);
}

// ---- T9: CLI exit codes ----
{
  const specPath = path.join(__dirname, 'mc9-coverage-tests-spec.json');
  fs.writeFileSync(specPath, JSON.stringify(spec({ from: 13, to: 24 }), null, 1));
  function run(args) {
    const r = spawnSync('node', [TOOL].concat(args), { encoding: 'utf8', cwd: ROOT });
    return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
  }
  const ok = run(['--spec', specPath, 'verify/mc9-balance/mc9-alt1-arm-seeds13-24.json']);
  check('T9 CLI exits 0 on the exact real file', ok.code === 0, ok.out.trim().split('\n').pop());
  const bad = run(['--spec', specPath, 'verify/mc9-balance/mc9-alt1-arm-seeds25-36.json']);
  check('T9 CLI exits 1 on a wrong-cohort file', bad.code === 1);
  fs.unlinkSync(specPath);
}

console.log('---');
console.log(passes.length + ' passed, ' + failures.length + ' failed');
if (failures.length) { console.log('FAILURES: ' + failures.join('; ')); process.exit(1); }
process.exit(0);

'use strict';
// THE MOSSY CRYPT — regression tests for the MC-138 statistical
// confirmation library (tests/harness/mc9-stats.cjs).
//
// Asserts, against the REAL committed pooled evidence (the five Wave 10
// / Alt1 sweep JSONs) and synthetic counts:
//   - the Wilson implementation reproduces the published pooled
//     intervals exactly (Delver [16.9%, 26.3%], Wanderer [2.4%, 7.1%],
//     Nightmare [0.1%, 1.9%]);
//   - a point estimate in band with a straddling interval is
//     NOT_CONFIRMED, never a pass (the MC-138 rule);
//   - the seed-clustered bootstrap agrees on the pooled verdicts;
//   - the ICC/DEFF estimates and the required-n calculation reproduce
//     the protocol §4 numbers (Delver 488, Wanderer 756 at DEFF 1,
//     Wanderer 932 at DEFF 1.229; the old 2,000-total minimum fails
//     the width test);
//   - the bootstrap is deterministic for a fixed seed.
//
// Usage: node tests/harness/mc9-stats-tests.cjs
// Exits 0 only when every check passes.
const fs = require('fs');
const path = require('path');
const stats = require('./mc9-stats.cjs');

const ROOT = path.join(__dirname, '..', '..');
const POOLED_FILES = [
  'verify/mc9-balance/mc9-alt1-arm-seeds13-24.json',
  'verify/mc9-balance/mc9-alt1-arm-seeds25-36.json',
  'verify/mc9-balance/mc9-alt1-arm-seeds37-60.json',
  'verify/mc9-balance/mc9-wave10-fresh-seeds61-84.json',
  'verify/mc9-balance/mc9-wave10-integrated-seeds13-24.json',
];

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}
function approx(a, b, tol) { return Math.abs(a - b) <= tol; }

function loadPooledRecords() {
  const records = [];
  for (const f of POOLED_FILES) {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    for (const r of d.results) records.push(r);
  }
  return records;
}

// ---- T1: Wilson reproduces the published pooled intervals ----
{
  const cases = [
    ['delver', 61, 288, 16.9, 26.3],
    ['wanderer', 12, 288, 2.4, 7.1],
    ['nightmare', 1, 288, 0.1, 1.9],
  ];
  for (const [diff, w, n, elo, ehi] of cases) {
    const [lo, hi] = stats.wilsonInterval(w, n);
    check('T1 Wilson ' + diff + ' ' + w + '/' + n,
      approx(lo * 100, elo, 0.05) && approx(hi * 100, ehi, 0.05),
      'got [' + (lo * 100).toFixed(2) + '%, ' + (hi * 100).toFixed(2) + '%], published [' + elo + '%, ' + ehi + '%]');
  }
}

// ---- T2: MC-138 rule on the pooled counts — straddle is NOT a pass ----
{
  const r = stats.confirmFromCounts({
    delver: { wins: 61, attempts: 288 },
    wanderer: { wins: 12, attempts: 288 },
    nightmare: { wins: 1, attempts: 288 },
  });
  check('T2 pooled Delver NOT_CONFIRMED (point in band, CI straddles 25%)',
    r.perDiff.delver.status === 'NOT_CONFIRMED', JSON.stringify(r.perDiff.delver.wilson));
  check('T2 pooled Wanderer NOT_CONFIRMED (point in band, CI dips below 3%)',
    r.perDiff.wanderer.status === 'NOT_CONFIRMED', JSON.stringify(r.perDiff.wanderer.wilson));
  check('T2 pooled Nightmare CONFIRMED (CI entirely inside 0-5%)',
    r.perDiff.nightmare.status === 'CONFIRMED', JSON.stringify(r.perDiff.nightmare.wilson));
  check('T2 pooled verdict NOT_CONFIRMED (not a pass, not a band fail)',
    r.verdict === 'NOT_CONFIRMED', 'verdict=' + r.verdict);
}

// ---- T3: FAIL is decided by the point estimate alone ----
{
  const r = stats.confirmFromCounts({
    delver: { wins: 30, attempts: 100 },   // 30% > 25% top
    wanderer: { wins: 5, attempts: 100 },  // in band, tight enough
    nightmare: { wins: 2, attempts: 100 }, // in band
  });
  check('T3 Delver 30/100 FAIL', r.perDiff.delver.status === 'FAIL');
  check('T3 verdict FAIL when any point estimate is out of band', r.verdict === 'FAIL');
}

// ---- T4: a genuinely tight interval CONFIRMS ----
{
  const r = stats.confirmFromCounts({
    delver: { wins: 210, attempts: 1000 },
    wanderer: { wins: 55, attempts: 1000 },
    nightmare: { wins: 20, attempts: 1000 },
  });
  check('T4 tight intervals CONFIRM all three',
    r.verdict === 'CONFIRMED', JSON.stringify(Object.keys(r.perDiff).map((d) => d + ':' + r.perDiff[d].status)));
}

// ---- T5: small-n zero-win case is NOT_CONFIRMED, not confirmed ----
{
  const r = stats.confirmFromCounts({
    delver: { wins: 6, attempts: 48 },
    wanderer: { wins: 1, attempts: 48 },
    nightmare: { wins: 0, attempts: 48 },
  });
  check('T5 Nightmare 0/48 NOT_CONFIRMED (Wilson upper 7.4% crosses 5%)',
    r.perDiff.nightmare.status === 'NOT_CONFIRMED', JSON.stringify(r.perDiff.nightmare.wilson));
}

// ---- T6: required-n calculation (protocol §4) ----
{
  const d = stats.requiredN(61 / 288, 0.25, 'upper');
  check('T6 Delver width requirement n=488 (DEFF 1)',
    d.n === 488 && d.wilsonN === 488, 'n=' + d.n + ' interval=[' + (d.interval[0] * 100).toFixed(2) + '%, ' + (d.interval[1] * 100).toFixed(2) + '%]');
  const w = stats.requiredN(12 / 288, 0.03, 'lower');
  check('T6 Wanderer width requirement n=756 (DEFF 1)',
    w.n === 756 && w.wilsonN === 756, 'n=' + w.n + ' interval=[' + (w.interval[0] * 100).toFixed(2) + '%, ' + (w.interval[1] * 100).toFixed(2) + '%]');
  const wAdj = stats.requiredN(12 / 288, 0.03, 'lower', { deff: 1.229 });
  check('T6 Wanderer DEFF-adjusted n=932 (DEFF 1.229)',
    wAdj.n === 932, 'n=' + wAdj.n);
  const dNeg = stats.requiredN(61 / 288, 0.25, 'upper', { deff: 0.911 });
  check('T6 negative DEFF never shrinks n (Delver DEFF 0.911 -> still 488)',
    dNeg.n === 488, 'n=' + dNeg.n);
  // The old "2,000 seeded sims" minimum is 667/difficulty — below the
  // 756 width floor. At 667 the Wanderer lower bound is still < 3%.
  const oldN = 667; // 2,000 total sims split across 3 difficulties
  const [oldLo] = stats.wilsonInterval(Math.round((12 / 288) * oldN), oldN);
  check('T6 old 2,000-sim minimum (667/diff) FAILS the width test',
    oldN === 667 && oldLo < 0.03, 'n=' + oldN + ' Wanderer lower=' + (oldLo * 100).toFixed(2) + '% < 3%');
  let threw = false;
  try { stats.requiredN(0, 0.25, 'upper'); } catch (e) { threw = true; }
  check('T6 requiredN rejects p=0', threw);
}

// ---- T7: ICC / DEFF from the real pooled records (72 seed clusters) ----
{
  const records = loadPooledRecords();
  check('T7 five committed files hold 1008 records (4 distinct sets + the 13-24 reproduction)',
    records.length === 1008, 'n=' + records.length);
  // The pooled acceptance population per the coordinator is the four
  // DISTINCT sets (13-24, 25-36, 37-60, 61-84); the Wave 10
  // integrated 13-24 file is a reproduction of the arm 13-24 set and
  // must NOT be double-counted. Every ICC / confirmation number in
  // this file and in the protocol is computed on the four-set subset.
  const fourSet = records.filter((r) => !(r.gameCommit === '1676597a4d40b8d686d9dd4d27bfb078093a4d12' && r.seed >= 13 && r.seed <= 24));
  const wins = (diff) => fourSet.filter((r) => r.difficulty === diff && r.outcome === 'won').length;
  check('T7 four distinct sets give the published pooled counts',
    fourSet.length === 864 && wins('delver') === 61 && wins('wanderer') === 12 && wins('nightmare') === 1,
    'n=' + fourSet.length + ' wins D/W/N=' + wins('delver') + '/' + wins('wanderer') + '/' + wins('nightmare'));
  const iccD = stats.estimateICC(fourSet, 'delver');
  const iccW = stats.estimateICC(fourSet, 'wanderer');
  const iccN = stats.estimateICC(fourSet, 'nightmare');
  check('T7 Delver ICC ~ -0.030 (72 clusters)',
    approx(iccD.icc, -0.030, 0.005), 'ICC=' + iccD.icc.toFixed(4) + ' DEFF=' + iccD.deff.toFixed(3));
  check('T7 Wanderer ICC ~ 0.076, DEFF ~ 1.229',
    approx(iccW.icc, 0.076, 0.005) && approx(iccW.deff, 1.229, 0.005),
    'ICC=' + iccW.icc.toFixed(4) + ' DEFF=' + iccW.deff.toFixed(3));
  check('T7 Nightmare ICC ~ 0.000, DEFF ~ 1.000',
    approx(iccN.icc, 0.000, 0.005) && approx(iccN.deff, 1.000, 0.005),
    'ICC=' + iccN.icc.toFixed(4) + ' DEFF=' + iccN.deff.toFixed(3));
}

// ---- T8: cluster bootstrap on the real pooled records ----
{
  const records = loadPooledRecords();
  // Use the four distinct sets (see T7) for the acceptance population.
  const fourSet = records.filter((r) => !(r.gameCommit === '1676597a4d40b8d686d9dd4d27bfb078093a4d12' && r.seed >= 13 && r.seed <= 24));
  const r = stats.confirmFromRecords(fourSet, { replicates: 10000, seed: 20261208 });
  check('T8 pooled bootstrap Delver NOT_CONFIRMED',
    r.perDiff.delver.status === 'NOT_CONFIRMED',
    'bootstrap [' + (r.perDiff.delver.bootstrap[0] * 100).toFixed(1) + '%, ' + (r.perDiff.delver.bootstrap[1] * 100).toFixed(1) + '%], 72 clusters');
  check('T8 pooled bootstrap Wanderer NOT_CONFIRMED',
    r.perDiff.wanderer.status === 'NOT_CONFIRMED',
    'bootstrap [' + (r.perDiff.wanderer.bootstrap[0] * 100).toFixed(1) + '%, ' + (r.perDiff.wanderer.bootstrap[1] * 100).toFixed(1) + '%]');
  check('T8 pooled bootstrap Nightmare CONFIRMED',
    r.perDiff.nightmare.status === 'CONFIRMED',
    'bootstrap [' + (r.perDiff.nightmare.bootstrap[0] * 100).toFixed(1) + '%, ' + (r.perDiff.nightmare.bootstrap[1] * 100).toFixed(1) + '%]');
  check('T8 pooled records verdict NOT_CONFIRMED', r.verdict === 'NOT_CONFIRMED');
  // Bootstrap intervals are close to the Wilson intervals but not
  // identical (clustering widens the low-rate end).
  check('T8 bootstrap Delver upper still above 25%',
    r.perDiff.delver.bootstrap[1] > 0.25, 'upper=' + (r.perDiff.delver.bootstrap[1] * 100).toFixed(1) + '%');
  check('T8 bootstrap Wanderer lower still below 3%',
    r.perDiff.wanderer.bootstrap[0] < 0.03, 'lower=' + (r.perDiff.wanderer.bootstrap[0] * 100).toFixed(1) + '%');
}

// ---- T9: bootstrap determinism ----
{
  const records = loadPooledRecords();
  const clusters = stats.clustersFromRecords(records).delver;
  const a = stats.clusterBootstrapCI(clusters, { replicates: 2000, seed: 42 });
  const b = stats.clusterBootstrapCI(clusters, { replicates: 2000, seed: 42 });
  const c = stats.clusterBootstrapCI(clusters, { replicates: 2000, seed: 43 });
  check('T9 same seed -> identical bootstrap CI', a[0] === b[0] && a[1] === b[1]);
  check('T9 different seed -> CI within 0.5pp (same data, MC noise only)',
    Math.abs(a[0] - c[0]) < 0.005 && Math.abs(a[1] - c[1]) < 0.005,
    'seed42 [' + (a[0] * 100).toFixed(2) + '%, ' + (a[1] * 100).toFixed(2) + '%] vs seed43 [' + (c[0] * 100).toFixed(2) + '%, ' + (c[1] * 100).toFixed(2) + '%]');
}

console.log('---');
console.log(passes.length + ' passed, ' + failures.length + ' failed');
if (failures.length) { console.log('FAILURES: ' + failures.join('; ')); process.exit(1); }
process.exit(0);

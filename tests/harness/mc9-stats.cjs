'use strict';
// THE MOSSY CRYPT — MC9 statistical confirmation library (MC-138, §5).
//
// The point-estimate band check in mc9-measure.cjs (MC-083) answers
// "is the observed rate inside the band". That is NOT a confirmation:
// the pooled Wave 10 evidence (Delver 61/288 = 21.18%, Wilson 95%
// [16.9%, 26.3%]) has its point estimate in band while its interval
// straddles the 25% top, and calling that "confirmed" was the exact
// error MC-138 exists to prevent. This module enforces the
// statistical confirmation policy:
//
//   CONFIRMED     — the point estimate is in band AND the 95%
//                     interval lies ENTIRELY inside the band.
//   NOT_CONFIRMED — the point estimate is in band but the 95%
//                     interval crosses a band boundary. This is a
//                     verdict of "not established", never a pass.
//   FAIL          — the point estimate is outside the band.
//
// Two intervals are computed, and BOTH must clear the band for
// CONFIRMED:
//   (a) the Wilson score interval (the pre-existing convention — the
//       Wave 9/10 evidence already reports Wilson 95% CIs), and
//   (b) the seed-clustered bootstrap interval (§5.2): the same seed
//       across 4 classes is NOT 4 independent observations, so
//       clusters are seeds, resampled with replacement, stratified
//       by difficulty. The bootstrap is the BINDING interval; the
//       Wilson interval is retained as a cross-check and because the
//       historical evidence is reported in Wilson terms.
//
// The bootstrap is deterministic: a seeded PRNG (mulberry32) with a
// fixed default seed (20261208, the protocol date). Same inputs +
// same seed = same interval, so a confirmation verdict is
// reproducible from the committed JSON alone.
//
// Also in this module: the sample-size machinery the protocol (§5)
// is built on — Wilson inversion for the required interval width,
// one-way random-effects ICC / design effect from clustered runs,
// and the max(1, DEFF) rule (a negative ICC estimate never shrinks
// the required n below the independence-based value).
//
// Harness-only; no game code, no balance constants are touched.
// Bands are the FROZEN D-8.2 bands (Delver 10-25%, Wanderer 3-10%,
// Nightmare 0-5%). Do NOT lower them here or anywhere else.
//
// Usage (library): const stats = require('./mc9-stats.cjs');
//   stats.wilsonInterval(wins, n); stats.confirmFromCounts({...});
//   stats.confirmFromRecords(records); stats.requiredN(...);
//   stats.estimateICC(records, 'wanderer');
const measure = require('./mc9-measure.cjs');

const Z95 = 1.959963984540054; // 97.5% normal quantile
const BOOTSTRAP_REPLICATES = 10000; // §5: pre-registered replicate count
const BOOTSTRAP_SEED = 20261208;    // §5: pre-registered bootstrap seed
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];

// Deterministic PRNG (mulberry32). The bootstrap's only randomness
// source, so a verdict reproduces exactly from the same inputs.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Wilson score interval for wins/n at two-sided 95% (z = 1.96).
// Returns [lo, hi] as proportions in [0, 1].
function wilsonInterval(wins, n, z) {
  if (!Number.isFinite(wins) || !Number.isFinite(n) || n <= 0 || wins < 0 || wins > n)
    throw new Error('wilsonInterval: need 0 <= wins <= n, n > 0 (got wins=' + wins + ', n=' + n + ')');
  const zz = (z === undefined) ? Z95 : z;
  const p = wins / n;
  const d = 1 + (zz * zz) / n;
  const c = p + (zz * zz) / (2 * n);
  const h = zz * Math.sqrt((p * (1 - p)) / n + (zz * zz) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}

// Interval-clearance test: is [lo, hi] entirely inside [bandLo, bandHi]?
function intervalInsideBand(lo, hi, band) {
  return lo >= band[0] && hi <= band[1];
}

// Confirmation status for one difficulty from its counts.
//   CONFIRMED     — point in band and Wilson CI entirely inside band.
//   NOT_CONFIRMED — point in band but Wilson CI crosses a boundary.
//   FAIL          — point outside the band.
function confirmOne(wins, attempts, band) {
  const rate = attempts ? wins / attempts : 0;
  const wilson = wilsonInterval(wins, attempts);
  const pointInBand = rate >= band[0] && rate <= band[1];
  if (!pointInBand) return { wins, attempts, rate, wilson, status: 'FAIL' };
  if (intervalInsideBand(wilson[0], wilson[1], band))
    return { wins, attempts, rate, wilson, status: 'CONFIRMED' };
  return { wins, attempts, rate, wilson, status: 'NOT_CONFIRMED' };
}

// Confirmation verdict from per-difficulty counts:
//   { delver: {wins, attempts}, wanderer: {...}, nightmare: {...} }
// Returns { verdict, perDiff } where verdict is CONFIRMED (all three
// CONFIRMED), FAIL (any FAIL), or NOT_CONFIRMED (otherwise).
function confirmFromCounts(counts) {
  const perDiff = {};
  for (const diff of measure.DIFFS) {
    const c = counts[diff];
    if (!c || typeof c.wins !== 'number' || typeof c.attempts !== 'number')
      throw new Error('confirmFromCounts: missing counts for ' + diff);
    perDiff[diff] = confirmOne(c.wins, c.attempts, measure.D82_BANDS[diff]);
  }
  let verdict = 'CONFIRMED';
  for (const diff of measure.DIFFS) {
    if (perDiff[diff].status === 'FAIL') { verdict = 'FAIL'; break; }
    if (perDiff[diff].status === 'NOT_CONFIRMED') verdict = 'NOT_CONFIRMED';
  }
  return { verdict, perDiff };
}

// Seed-clustered bootstrap percentile CI. clusters is an array of
// clusters; each cluster is an array of 0/1 outcomes (one seed's runs
// in one difficulty). Resamples whole clusters with replacement.
// Deterministic for a fixed (replicates, seed). Returns [lo, hi].
function clusterBootstrapCI(clusters, opts) {
  const o = opts || {};
  const reps = o.replicates || BOOTSTRAP_REPLICATES;
  const rng = mulberry32(o.seed === undefined ? BOOTSTRAP_SEED : o.seed);
  const k = clusters.length;
  if (k < 2) throw new Error('clusterBootstrapCI: need >= 2 clusters (got ' + k + ')');
  const clusterWins = clusters.map((c) => c.reduce((a, b) => a + b, 0));
  const clusterN = clusters.map((c) => c.length);
  const rates = new Float64Array(reps);
  for (let b = 0; b < reps; b++) {
    let w = 0, n = 0;
    for (let i = 0; i < k; i++) {
      const j = (rng() * k) | 0;
      w += clusterWins[j]; n += clusterN[j];
    }
    rates[b] = w / n;
  }
  const sorted = Array.from(rates).sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(reps - 1, Math.max(0, Math.floor(p * reps)))];
  return [q(0.025), q(0.975)];
}

// Group per-attempt records into per-difficulty seed clusters:
// { delver: [[0/1 per run of seed s], ...], ... }. A record counts
// as a win iff outcome === 'won'. Stalled (censored) runs are
// non-wins in the denominator — the MC-079 rule, same as the
// all-attempt rate.
function clustersFromRecords(records) {
  const out = {};
  for (const diff of measure.DIFFS) out[diff] = {};
  for (const r of records) {
    if (!r || measure.DIFFS.indexOf(r.difficulty) === -1) continue;
    if (r.seed === undefined || r.seed === null) continue;
    (out[r.difficulty][r.seed] = out[r.difficulty][r.seed] || [])
      .push(r.outcome === 'won' ? 1 : 0);
  }
  const clusters = {};
  for (const diff of measure.DIFFS) {
    clusters[diff] = Object.keys(out[diff]).sort((a, b) => a - b)
      .map((s) => out[diff][s]);
  }
  return clusters;
}

// Full confirmation verdict from per-attempt records. Per difficulty
// computes BOTH the Wilson interval and the seed-clustered bootstrap
// interval; CONFIRMED requires the point estimate in band AND both
// intervals entirely inside the band. The bootstrap is binding: if
// it crosses a boundary, the verdict is NOT_CONFIRMED even when the
// Wilson interval clears it. FAIL is decided by the point estimate
// alone, exactly as in confirmFromCounts.
function confirmFromRecords(records, opts) {
  const o = opts || {};
  const clusters = clustersFromRecords(records);
  const perDiff = {};
  for (const diff of measure.DIFFS) {
    const sub = records.filter((r) => r.difficulty === diff);
    const wins = sub.filter((r) => r.outcome === 'won').length;
    const base = confirmOne(wins, sub.length, measure.D82_BANDS[diff]);
    const boot = clusterBootstrapCI(clusters[diff], {
      replicates: o.replicates || BOOTSTRAP_REPLICATES,
      seed: o.seed === undefined ? BOOTSTRAP_SEED : o.seed,
    });
    let status = base.status;
    if (status === 'CONFIRMED' && !intervalInsideBand(boot[0], boot[1], measure.D82_BANDS[diff]))
      status = 'NOT_CONFIRMED';
    perDiff[diff] = {
      wins, attempts: sub.length, rate: base.rate,
      wilson: base.wilson, bootstrap: boot,
      clusters: clusters[diff].length,
      status,
    };
  }
  let verdict = 'CONFIRMED';
  for (const diff of measure.DIFFS) {
    if (perDiff[diff].status === 'FAIL') { verdict = 'FAIL'; break; }
    if (perDiff[diff].status === 'NOT_CONFIRMED') verdict = 'NOT_CONFIRMED';
  }
  return { verdict, perDiff };
}

// One-way random-effects ICC(1) for binary outcomes clustered by
// seed, plus the design effect DEFF = 1 + (m - 1) * ICC (m = runs
// per cluster, 4 here: one per class). A negative ICC estimate means
// the clusters are LESS alike than independent draws; it is reported
// as-is but never used to shrink a sample size (see requiredN).
// Returns { clusters, mean, msb, msw, icc, deff }.
function estimateICC(records, diff) {
  const bySeed = {};
  for (const r of records) {
    if (!r || r.difficulty !== diff) continue;
    if (r.seed === undefined || r.seed === null) continue;
    (bySeed[r.seed] = bySeed[r.seed] || []).push(r.outcome === 'won' ? 1 : 0);
  }
  const keys = Object.keys(bySeed);
  const k = keys.length;
  if (k < 2) throw new Error('estimateICC: need >= 2 seeds for ' + diff + ' (got ' + k + ')');
  const m = bySeed[keys[0]].length;
  for (const s of keys)
    if (bySeed[s].length !== m)
      throw new Error('estimateICC: unbalanced clusters for ' + diff + ' (seed ' + s + ' has ' + bySeed[s].length + ' runs, expected ' + m + ')');
  const N = k * m;
  let total = 0;
  for (const s of keys) total += bySeed[s].reduce((a, b) => a + b, 0);
  const grand = total / N;
  let ssb = 0, ssw = 0;
  for (const s of keys) {
    const ys = bySeed[s];
    const mean = ys.reduce((a, b) => a + b, 0) / m;
    ssb += m * (mean - grand) * (mean - grand);
    for (const y of ys) ssw += (y - mean) * (y - mean);
  }
  const msb = ssb / (k - 1), msw = ssw / (N - k);
  const icc = (msb - msw) / (msb + (m - 1) * msw);
  return { clusters: k, runsPerCluster: m, mean: grand, msb, msw, icc, deff: 1 + (m - 1) * icc };
}

// Required attempts per difficulty for the Wilson 95% interval, at
// a FIXED assumed observed rate p, to clear the given boundary:
//   side 'upper' — Wilson upper bound <= boundary (Delver 25%);
//   side 'lower' — Wilson lower bound >= boundary (Wanderer 3%).
// The future observed rate is ASSUMED to equal p exactly; if it
// comes in worse, the interval will not clear and the verdict is
// NOT_CONFIRMED — the sample size buys the possibility of
// confirmation, not its guarantee (see the protocol §4 power note).
// DEFF inflates n (clustered runs carry less information); the
// inflation is max(1, deff) — a DEFF below 1 never shrinks n below
// the independence value. n is rounded UP to a multiple of 4 (4
// classes per seed), so seeds = n / 4.
function requiredN(p, boundary, side, opts) {
  const o = opts || {};
  if (!(p > 0 && p < 1)) throw new Error('requiredN: p must be in (0, 1) (got ' + p + ')');
  if (side !== 'upper' && side !== 'lower') throw new Error('requiredN: side must be upper|lower');
  const deff = Math.max(1, o.deff === undefined ? 1 : o.deff);
  // Independence (DEFF 1) width requirement first: smallest multiple
  // of 4 whose Wilson interval, at observed rate exactly p, clears.
  let wilsonN = null;
  for (let n = 4; n <= 400000; n += 4) {
    const wins = Math.round(p * n);
    const interval = wilsonInterval(wins, n);
    if ((side === 'upper' && interval[1] <= boundary) || (side === 'lower' && interval[0] >= boundary)) {
      wilsonN = n;
      break;
    }
  }
  if (wilsonN === null) throw new Error('requiredN: no n <= 400000 clears the boundary');
  // Inflate for clustering, then re-verify clearance at the final n
  // (win-count rounding can jitter the interval by a fraction of a
  // point); step up by one seed (4 runs) until it clears.
  let n = Math.ceil((wilsonN * deff) / 4) * 4;
  for (;;) {
    const wins = Math.round(p * n);
    const interval = wilsonInterval(wins, n);
    if ((side === 'upper' && interval[1] <= boundary) || (side === 'lower' && interval[0] >= boundary))
      return { n, wilsonN, wins, interval, deff };
    n += 4;
    if (n > 400000) throw new Error('requiredN: no n <= 400000 clears the boundary after DEFF inflation');
  }
}

function formatConfirmLines(result) {
  const lines = [];
  for (const diff of measure.DIFFS) {
    const d = result.perDiff[diff];
    const band = measure.D82_BANDS[diff];
    lines.push('CONFIRM-' + d.status + ' | ' + diff
      + ' | ' + d.wins + '/' + d.attempts + ' = ' + (d.rate * 100).toFixed(2) + '%'
      + ' | Wilson 95% [' + (d.wilson[0] * 100).toFixed(1) + '%, ' + (d.wilson[1] * 100).toFixed(1) + '%]'
      + (d.bootstrap ? ' | cluster-bootstrap 95% [' + (d.bootstrap[0] * 100).toFixed(1) + '%, ' + (d.bootstrap[1] * 100).toFixed(1) + '%] (' + d.clusters + ' seed clusters)' : '')
      + ' | band ' + (band[0] * 100) + '-' + (band[1] * 100) + '%');
  }
  lines.push(result.verdict === 'CONFIRMED'
    ? 'CONFIRM-VERDICT | CONFIRMED — every 95% interval lies entirely inside its band'
    : (result.verdict === 'FAIL'
      ? 'CONFIRM-VERDICT | FAIL — a point estimate is outside its band'
      : 'CONFIRM-VERDICT | NOT CONFIRMED — a point estimate is in band but its 95% interval crosses a boundary; this is not a pass'));
  return lines;
}

module.exports = {
  Z95, BOOTSTRAP_REPLICATES, BOOTSTRAP_SEED, CLASSES,
  mulberry32, wilsonInterval, intervalInsideBand,
  confirmOne, confirmFromCounts, clusterBootstrapCI,
  clustersFromRecords, confirmFromRecords, estimateICC, requiredN,
  formatConfirmLines,
};

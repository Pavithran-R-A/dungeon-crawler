'use strict';
// THE MOSSY CRYPT — MC9 shared measurement infrastructure (Addendum Group E).
//
// MC-079 / MC-082 / MC-083. Harness-only; no game code, no balance
// constants, no boss stats, no generation counts are touched here.
//
//   MC-079 — the validated measurement cap is the BOUNDED-ADAPTIVE cap
//     (base 1200, continue only while progressing, +500-turn steps to a
//     3000 hard ceiling, 300-turn no-progress cut; never cap 600 for
//     win-rate claims). ADAPTIVE_CAP below is that standard. Every sweep
//     report must show all-attempt AND completed-run win rates plus the
//     stall A/B split (progressing vs looping stalls).
//   MC-082 — the canonical seeded-run entry point is resetRun(cls, seed)
//     (the single seam the live game uses via startGame() /
//     startDailyRun()). startSeededRun() is that entry point. The legacy
//     resetRun(cls) + RNG.setSeed(seed) + genFloor() pattern is NOT
//     equivalent in general: with the Trail Rations boon selected it
//     records a different genPotionsBefore (see MC9_ADDENDUM_
//     MEASUREMENT_INFRA_MC079_082_083.md §MC-082 and
//     tests/harness/mc9-measure-tests.cjs T2).
//   MC-083 — execution validity, gameplay measurement and balance
//     acceptance are three separate concerns. bandExitCode() maps them
//     to distinct exit codes: 0 = execution valid AND all D-8.2 bands
//     pass; 1 = execution invalid (exception / invalid transition /
//     harness failure); 2 = execution valid but at least one D-8.2 band
//     fails. A driver must never exit 0 while a band fails.
//
// D-8.2 bands are FROZEN (Delver 10-25%, Wanderer 3-10%, Nightmare
// 0-5%). Do NOT lower them here or anywhere else.
const D82_BANDS = { delver: [0.10, 0.25], wanderer: [0.03, 0.10], nightmare: [0.00, 0.05] };
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const EXIT_OK = 0;         // execution valid AND all bands pass
const EXIT_EXECUTION = 1;  // execution invalid (exception / invalid transition)
const EXIT_BANDS = 2;      // execution valid, at least one D-8.2 band fails
const ADAPTIVE_CAP = { baseCap: 1200, hardCeiling: 3000, noProgressCutTurns: 300, stallWindow: 100 };

// Canonical seeded-run entry point (MC-082). The live game starts a
// seeded run through resetRun(classId, seed) — startGame() via
// consumePendingSeed(), startDailyRun() via the daily seed — and every
// simulation must enter the same way. setDifficulty() stays before
// resetRun(), exactly as the start screen selects difficulty before
// startGame() runs. Returns G.
function startSeededRun(G, cls, diff, seed) {
  G.setDifficulty(diff);
  G.resetRun(cls, seed);
  return G;
}

// Stall A/B split (MC-079 / MC9_MEASUREMENT_AUDIT §3, §7.9). A stalled
// run with zero detector firings was alive and progressing when the cap
// hit (Group A — censored win-in-waiting); >=1 firing means the bot
// looped without progress (Group B — bot-policy stall, never a death).
function classifyStall(stalledStates) {
  return (stalledStates && stalledStates.length) ? 'looping' : 'progressing';
}

// Per-difficulty band summary from per-attempt records. Records use the
// outcome vocabulary 'won' / 'dead' / 'stalled' (never 'win').
function summarizeBands(results) {
  const perDiff = {};
  for (const diff of DIFFS) {
    const sub = results.filter((r) => r.difficulty === diff);
    const wins = sub.filter((r) => r.outcome === 'won').length;
    const dead = sub.filter((r) => r.outcome === 'dead').length;
    const stalled = sub.filter((r) => r.outcome === 'stalled');
    const rate = sub.length ? wins / sub.length : 0;
    const completed = wins + dead;
    const band = D82_BANDS[diff];
    perDiff[diff] = {
      attempts: sub.length, wins, deaths: dead, stalled: stalled.length,
      allAttemptWinRate: sub.length ? +(wins / sub.length).toFixed(4) : 0,
      completedRunWinRate: completed ? +(wins / completed).toFixed(4) : null,
      stalledProgressing: stalled.filter((r) => classifyStall(r.stalledStates) === 'progressing').length,
      stalledLooping: stalled.filter((r) => classifyStall(r.stalledStates) === 'looping').length,
      stallEvents: stalled.reduce((a, r) => a + (r.stalledStates ? r.stalledStates.length : 0), 0),
      band: [band[0], band[1]],
      met: rate >= band[0] && rate <= band[1],
    };
  }
  return perDiff;
}

// Mandatory balance acceptance (MC-083). Returns { pass, failures, perDiff }.
// failures[] names each failing band with its observed rate — the verdict
// is machine-readable so a caller can write it into the sweep JSON.
function checkBands(results) {
  const perDiff = summarizeBands(results);
  const failures = [];
  for (const diff of DIFFS) {
    const d = perDiff[diff];
    if (!d.met) failures.push({ difficulty: diff, rate: d.allAttemptWinRate, wins: d.wins, attempts: d.attempts, band: d.band });
  }
  return { pass: failures.length === 0, failures, perDiff };
}

// Distinct exit codes (MC-083). Execution errors stay distinguishable
// from band failures: 1 = the harness itself failed, 2 = the game ran
// fine but a band failed, 0 = ran fine and every band passed.
function bandExitCode(opts) {
  if (!opts.executionOk) return EXIT_EXECUTION;
  if (!opts.bandPass) return EXIT_BANDS;
  return EXIT_OK;
}

function formatBandLines(check) {
  const lines = [];
  for (const diff of DIFFS) {
    const d = check.perDiff[diff];
    lines.push((d.met ? 'BAND-PASS | ' : 'BAND-FAIL | ') + diff
      + ' | wins ' + d.wins + '/' + d.attempts + ' = ' + (d.allAttemptWinRate * 100).toFixed(2) + '%'
      + ' | band ' + (d.band[0] * 100) + '-' + (d.band[1] * 100) + '%'
      + ' | completed-run ' + (d.completedRunWinRate === null ? 'n/a' : (d.completedRunWinRate * 100).toFixed(2) + '%')
      + ' | stalled ' + d.stalled + ' (progressing ' + d.stalledProgressing + ' / looping ' + d.stalledLooping + ')');
  }
  lines.push(check.pass
    ? 'BAND-VERDICT | PASS — all D-8.2 bands met (all-attempt rates)'
    : 'BAND-VERDICT | FAIL — ' + check.failures.map((f) => f.difficulty + ' ' + (f.rate * 100).toFixed(2) + '% vs band ' + (f.band[0] * 100) + '-' + (f.band[1] * 100) + '%').join('; '));
  return lines;
}

// MC-079 sweep-report validation. A summary object passes only when:
//  (a) its cap is the validated bounded-adaptive cap (capKind
//      'adaptive-bounded', or numeric baseCap + hardCeiling +
//      noProgressCutTurns), OR it is an explicitly labelled frozen
//      floor-metric report (capTruncated === true with a non-empty
//      capNote — a historical driver whose fixed cap is a controlled
//      constant for paired comparison, never a win-rate claim); and
//  (b) it carries all-attempt AND completed-run win rates, overall and
//      per difficulty; and
//  (c) it carries the stall A/B split (stalledProgressing /
//      stalledLooping), overall and per difficulty.
// Returns an array of violation strings (empty = valid). A truncating
// cap with no label, a missing completed-run rate, or a missing stall
// split each fail.
function validateSweepSummary(s) {
  const violations = [];
  if (!s || typeof s !== 'object') return ['summary is not an object'];
  const adaptive = s.capKind === 'adaptive-bounded'
    || (typeof s.baseCap === 'number' && typeof s.hardCeiling === 'number' && typeof s.noProgressCutTurns === 'number');
  const labelledFrozen = s.capTruncated === true && typeof s.capNote === 'string' && s.capNote.length > 0;
  if (!adaptive && !labelledFrozen) violations.push('truncating cap: no bounded-adaptive cap declaration (baseCap/hardCeiling/noProgressCutTurns or capKind adaptive-bounded) and no labelled capTruncated floor-metric note');
  if (typeof s.allAttemptWinRate !== 'number') violations.push('missing all-attempt win rate (allAttemptWinRate)');
  if (!('completedRunWinRate' in s) || (s.completedRunWinRate !== null && typeof s.completedRunWinRate !== 'number')) violations.push('missing completed-run win rate (completedRunWinRate)');
  if (typeof s.stalledProgressing !== 'number' || typeof s.stalledLooping !== 'number') violations.push('missing stall A/B split (stalledProgressing/stalledLooping)');
  const byDiff = s.byDiff || null;
  if (byDiff) {
    for (const diff of DIFFS) {
      const d = byDiff[diff];
      if (!d) { violations.push('missing byDiff.' + diff); continue; }
      if (typeof d.allAttemptWinRate !== 'number') violations.push('missing byDiff.' + diff + '.allAttemptWinRate');
      if (!('completedRunWinRate' in d) || (d.completedRunWinRate !== null && typeof d.completedRunWinRate !== 'number')) violations.push('missing byDiff.' + diff + '.completedRunWinRate');
      if (typeof d.stalledProgressing !== 'number' || typeof d.stalledLooping !== 'number') violations.push('missing byDiff.' + diff + ' stall A/B split');
    }
  }
  return violations;
}

module.exports = {
  D82_BANDS, DIFFS, EXIT_OK, EXIT_EXECUTION, EXIT_BANDS, ADAPTIVE_CAP,
  startSeededRun, classifyStall, summarizeBands, checkBands, bandExitCode,
  formatBandLines, validateSweepSummary,
};

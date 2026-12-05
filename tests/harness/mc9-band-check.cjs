'use strict';
// THE MOSSY CRYPT — MC9 band-check CLI (Addendum Group E, MC-083).
//
// Applies the mandatory D-8.2 balance acceptance to an already-written
// sweep results JSON — the same verdict the sweep drivers print and
// exit-gate on — without re-running the sweep. Useful for adjudicating
// committed results and for CI.
//
// Accepts two shapes:
//   (a) step1-style: { summary: {...}, results: [...] } — verdict is
//       computed from the per-attempt records (outcome 'won'/'dead'/
//       'stalled', all-attempt rates, stall A/B split from stalledStates).
//   (b) cap1200-style: { results: [...] } — same computation.
//   (c) summary-only: { summary: { byDiff: {...} } } — verdict is read
//       off the recorded per-difficulty all-attempt rates.
//
// Exit codes (MC-083, same contract as the sweep drivers):
//   0 = all D-8.2 bands pass (all-attempt rates)
//   2 = at least one D-8.2 band fails (execution was valid — the JSON
//       exists and parses; the game simply missed a band)
//   1 = input problem (missing file, unparseable JSON, no usable
//       results/summary) — distinguishable from a band failure.
// The full per-difficulty verdict is printed on stdout in all cases.
// D-8.2 bands are frozen (Delver 10-25%, Wanderer 3-10%, Nightmare 0-5%).
//
// Usage:
//   node tests/harness/mc9-band-check.cjs verify/mc9-step1/sweep-retune.json
//   node tests/harness/mc9-band-check.cjs verify/mc-phase8-ws6-cap1200-results.json
const fs = require('fs');
const path = require('path');
const measure = require('./mc9-measure.cjs');

function checkFromSummary(summary) {
  const perDiff = {};
  const failures = [];
  for (const diff of measure.DIFFS) {
    const d = (summary.byDiff || {})[diff];
    if (!d || typeof d.allAttemptWinRate !== 'number') return null;
    const band = measure.D82_BANDS[diff];
    const met = d.allAttemptWinRate >= band[0] && d.allAttemptWinRate <= band[1];
    perDiff[diff] = {
      attempts: d.attempts || d.runs || 0, wins: d.wins || 0,
      allAttemptWinRate: d.allAttemptWinRate,
      completedRunWinRate: ('completedRunWinRate' in d) ? d.completedRunWinRate : null,
      stalled: d.stalled || 0,
      stalledProgressing: d.stalledProgressing || 0,
      stalledLooping: d.stalledLooping || 0,
      band: [band[0], band[1]], met,
    };
    if (!met) failures.push({ difficulty: diff, rate: d.allAttemptWinRate, wins: d.wins || 0, attempts: d.attempts || 0, band: [band[0], band[1]] });
  }
  return { pass: failures.length === 0, failures, perDiff };
}

function main() {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('Usage: node tests/harness/mc9-band-check.cjs <sweep-json> [...]');
    process.exit(1);
  }
  let overallPass = true;
  for (const file of files) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      console.error('BAND-CHECK INPUT ERROR | ' + file + ' | ' + (e && e.message ? e.message : e));
      process.exit(1);
    }
    let check = null;
    if (Array.isArray(data.results) && data.results.length) check = measure.checkBands(data.results);
    else if (data.summary) check = checkFromSummary(data.summary);
    if (!check) {
      console.error('BAND-CHECK INPUT ERROR | ' + file + ' | no per-attempt results and no summary.byDiff to adjudicate');
      process.exit(1);
    }
    console.log('BAND-CHECK | ' + path.basename(file));
    for (const line of measure.formatBandLines(check)) console.log(line);
    if (!check.pass) overallPass = false;
  }
  process.exit(overallPass ? measure.EXIT_OK : measure.EXIT_BANDS);
}

if (require.main === module) main();
module.exports = { checkFromSummary };

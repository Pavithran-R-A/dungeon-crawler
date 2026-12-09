'use strict';
// THE MOSSY CRYPT — MC9 band-check CLI (Addendum Group E, MC-083,
// hardened by MC-088 / MC-089).
//
// Applies the mandatory D-8.2 balance acceptance to an already-written
// sweep results JSON — the same verdict the sweep drivers print and
// exit-gate on — without re-running the sweep. Useful for adjudicating
// committed results and for CI.
//
// MC-088 — the verdict is tied to the EXACT candidate: every
// per-attempt record must carry one unanimous 40-hex gameCommit, and
// that commit is printed as the CANDIDATE the verdict belongs to.
// With --candidate <sha> the tool additionally verifies the file's
// candidate IS that commit (full-SHA equality) and refuses to
// adjudicate anything else. A file with no recorded candidate, with
// disagreeing record commits, or with a candidate that differs from
// --candidate is a validity failure (exit 1), never a band verdict.
//
// MC-089 — the verdict enforces representative sample coverage,
// provenance and execution validity, in addition to the numerical
// bands:
//   Coverage: >=100 attempts per difficulty, all 3 difficulties,
//     >=20 distinct seeds, all 4 classes with >=10 attempts in each
//     difficulty (records shape); the same per-difficulty attempt
//     floor plus a declared class breakdown (summary-only shape).
//   Provenance: see MC-088 above. The tool validates the JSON's own
//     claims; it cannot detect a driver that stamped a STALE
//     hardcoded commit — the sweep drivers must obtain GAME_COMMIT
//     from git at runtime (flagged dependency, not this tool).
//   Execution validity: every record outcome must be exactly one of
//     'won' / 'dead' / 'stalled' — a timeout, exception or other
//     fourth outcome is a validity failure, never silently dropped
//     or counted as a death. Censored runs (stalled, including
//     ceiling/no-progress cuts) sit in the denominator of the
//     all-attempt rate and are never deaths: the tool recomputes
//     wins/deaths/stalled per difficulty from the records and
//     reconciles them against any declared summary (counts AND
//     rates, within rounding tolerance). Top-level exceptions /
//     invalidRuns must be 0. Records flagged ceilingHit /
//     noProgressCut / iterationBoundHit must be 'stalled'.
//   The band verdict is computed from the RECOMPUTED record rates,
//   never from a summary's declared rates alone.
//
// MC-138 — --confirm: the point-estimate band verdict above is NOT
// a confirmation. With --confirm the tool additionally applies the
// statistical confirmation policy (tests/harness/mc9-stats.cjs):
// per difficulty the point estimate must be in band AND the 95%
// Wilson interval AND the seed-clustered bootstrap interval must
// lie ENTIRELY inside the band (CONFIRMED); a point in band whose
// interval crosses a boundary is NOT_CONFIRMED — never a pass.
// Records shape uses both intervals; summary-only shape uses the
// Wilson interval only (no per-run records exist to cluster) and
// says so. Multi-commit pooled populations are adjudicated through
// mc9-stats.cjs directly, after MC-139 equivalence is proven;
// this CLI adjudicates single-candidate files (MC-088).
//
// Accepts three shapes:
//   (a) step1-style: { summary: {...}, results: [...] } — verdict is
//       computed from the per-attempt records (outcome 'won'/'dead'/
//       'stalled', all-attempt rates, stall A/B split from stalledStates).
//   (b) cap1200-style: { results: [...] } — same computation.
//   (c) summary-only: { summary: { byDiff: {...} } } — verdict is read
//       off the recorded per-difficulty all-attempt rates, after the
//       summary's own counts and rates reconcile (see MC-089 above).
//
// Exit codes (MC-083, same contract as the sweep drivers, extended
// by MC-088/MC-089 and MC-138):
//   0 = execution valid AND all D-8.2 bands pass (all-attempt rates)
//       — with --confirm, all three difficulties CONFIRMED
//   2 = execution valid but at least one D-8.2 band fails
//       (execution was valid — the JSON exists and parses, provenance
//       and coverage check out; the game simply missed a band)
//   3 = (only with --confirm) execution valid and every point
//       estimate in band, but confirmation NOT established: at
//       least one difficulty's 95% interval crosses a band boundary
//   1 = input / validity problem (missing file, unparseable JSON, no
//       usable results/summary, missing or disagreeing candidate
//       commit, --candidate mismatch, coverage shortfall, or any
//       execution-validity violation) — distinguishable from a band
//       failure. Validity errors are printed as
//       BAND-CHECK VALIDITY ERROR lines.
// The full per-difficulty verdict is printed on stdout in all cases.
// D-8.2 bands are frozen (Delver 10-25%, Wanderer 3-10%, Nightmare 0-5%).
//
// Usage:
//   node tests/harness/mc9-band-check.cjs verify/mc9-step1/sweep-retune.json
//   node tests/harness/mc9-band-check.cjs --candidate <40-hex-sha> verify/mc9-step1/sweep-retune.json
//   node tests/harness/mc9-band-check.cjs verify/mc-phase8-ws6-cap1200-results.json
//   node tests/harness/mc9-band-check.cjs --confirm verify/mc9-balance/sweep-validate-seeds101-200.json
const fs = require('fs');
const path = require('path');
const measure = require('./mc9-measure.cjs');
const stats = require('./mc9-stats.cjs'); // MC-138: interval confirmation

// Coverage floors (MC-089). Rationale, not tuning: the D-8.2 bands
// are percentages, and a verdict on fewer than 100 attempts per
// difficulty (95% CI ~+/-8pp at a 24% rate, wider at the band edges)
// or on a handful of seeds / a single class is not a representative
// sample. Every balance sweep committed so far runs 168 attempts
// per difficulty over 42 seeds and all 4 classes, so these floors
// accept the real sweeps and reject thin ones.
const MIN_ATTEMPTS_PER_DIFF = 100;
const MIN_SEEDS = 20;
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const MIN_CLASS_ATTEMPTS_PER_DIFF = 10;
const SHA40 = /^[0-9a-f]{40}$/;

function isSha40(s) { return typeof s === 'string' && SHA40.test(s); }

// ---- validation helpers (exported for mc9-band-check-tests.cjs) ----

// Provenance (MC-088). Returns { candidate, violations[] }.
// candidate is the file's unanimous record commit, else its
// top-level/summary commit, else null.
function validateProvenance(data, expectedCandidate) {
  const violations = [];
  let candidate = null;
  const results = Array.isArray(data.results) ? data.results : null;
  if (results && results.length) {
    const commits = {};
    let missing = 0;
    for (const r of results) {
      if (!r || !isSha40(r.gameCommit)) { missing++; continue; }
      commits[r.gameCommit] = (commits[r.gameCommit] || 0) + 1;
    }
    const distinct = Object.keys(commits);
    if (missing > 0)
      violations.push(missing + ' of ' + results.length + ' records carry no gameCommit (provenance missing)');
    if (distinct.length > 1)
      violations.push('records disagree on gameCommit: ' + distinct.length + ' distinct commits (' + distinct.join(', ') + ')');
    if (distinct.length === 1) candidate = distinct[0];
    const summaryCommit = (data.summary && data.summary.gameCommit) || data.gameCommit || data.candidate || null;
    if (candidate && summaryCommit && summaryCommit !== candidate)
      violations.push('summary/top-level commit ' + summaryCommit + ' disagrees with the records\' unanimous commit ' + candidate);
    if (!candidate && isSha40(summaryCommit)) candidate = summaryCommit;
  } else {
    const summaryCommit = (data.summary && data.summary.gameCommit) || data.gameCommit || data.candidate || null;
    if (isSha40(summaryCommit)) candidate = summaryCommit;
  }
  if (!candidate)
    violations.push('no candidate commit recorded (no gameCommit on records, summary, or top level)');
  if (expectedCandidate !== null && expectedCandidate !== undefined) {
    if (!isSha40(expectedCandidate))
      violations.push('--candidate must be a full 40-hex commit SHA, got: ' + expectedCandidate);
    else if (candidate && candidate !== expectedCandidate)
      violations.push('candidate mismatch: file records ' + candidate + ' but --candidate requires ' + expectedCandidate);
  }
  return { candidate, violations };
}

// Coverage (MC-089, records shape). Returns violations[].
function validateCoverageFromRecords(results) {
  const violations = [];
  const seeds = {};
  for (const diff of measure.DIFFS) {
    const sub = results.filter((r) => r.difficulty === diff);
    if (sub.length < MIN_ATTEMPTS_PER_DIFF)
      violations.push('coverage: ' + diff + ' has ' + sub.length + ' attempts (minimum ' + MIN_ATTEMPTS_PER_DIFF + ')');
    for (const cls of CLASSES) {
      const n = sub.filter((r) => r.class === cls).length;
      if (n < MIN_CLASS_ATTEMPTS_PER_DIFF)
        violations.push('coverage: ' + diff + '/' + cls + ' has ' + n + ' attempts (minimum ' + MIN_CLASS_ATTEMPTS_PER_DIFF + ')');
    }
    for (const r of sub) if (r.seed !== undefined && r.seed !== null) seeds[r.seed] = true;
  }
  const nSeeds = Object.keys(seeds).length;
  if (nSeeds < MIN_SEEDS)
    violations.push('coverage: only ' + nSeeds + ' distinct seeds (minimum ' + MIN_SEEDS + ')');
  return violations;
}

// Execution validity (MC-089, records shape). Returns violations[].
// Also returns the recomputed per-difficulty counts for reconciliation.
function validateExecutionFromRecords(data) {
  const violations = [];
  const results = data.results;
  const badOutcomes = {};
  for (const r of results) {
    if (!r || ['won', 'dead', 'stalled'].indexOf(r.outcome) === -1)
      badOutcomes[(r && r.outcome) || '(missing)'] = (badOutcomes[(r && r.outcome) || '(missing)'] || 0) + 1;
  }
  for (const o in badOutcomes)
    violations.push('execution validity: ' + badOutcomes[o] + ' record(s) with outcome ' + JSON.stringify(o) + ' — only won/dead/stalled are valid (a timeout/exception must be recorded as stalled/censored or not be an attempt at all, never as a fourth outcome)');
  // Censored runs are in the denominator, never deaths: a record
  // flagged as a cap cut must be 'stalled', not 'dead' or 'won'.
  let censoredNotStalled = 0;
  for (const r of results) {
    if (!r) continue;
    if ((r.ceilingHit === true || r.noProgressCut === true || r.iterationBoundHit === true) && r.outcome !== 'stalled')
      censoredNotStalled++;
  }
  if (censoredNotStalled > 0)
    violations.push('execution validity: ' + censoredNotStalled + ' record(s) flagged ceilingHit/noProgressCut/iterationBoundHit but not outcome stalled — censored runs must sit in the denominator, never as deaths');
  if (typeof data.exceptions === 'number' && data.exceptions !== 0)
    violations.push('execution validity: top-level exceptions = ' + data.exceptions + ' (must be 0)');
  if (typeof data.invalidRuns === 'number' && data.invalidRuns !== 0)
    violations.push('execution validity: top-level invalidRuns = ' + data.invalidRuns + ' (must be 0)');
  if (data.summary && typeof data.summary.exceptions === 'number' && data.summary.exceptions !== 0)
    violations.push('execution validity: summary.exceptions = ' + data.summary.exceptions + ' (must be 0)');
  if (data.summary && typeof data.summary.invalidRuns === 'number' && data.summary.invalidRuns !== 0)
    violations.push('execution validity: summary.invalidRuns = ' + data.summary.invalidRuns + ' (must be 0)');
  // Reconcile any declared summary against the recomputed records.
  const recomputed = {};
  for (const diff of measure.DIFFS) {
    const sub = results.filter((r) => r.difficulty === diff);
    const wins = sub.filter((r) => r.outcome === 'won').length;
    const deaths = sub.filter((r) => r.outcome === 'dead').length;
    const stalled = sub.filter((r) => r.outcome === 'stalled').length;
    recomputed[diff] = { attempts: sub.length, wins, deaths, stalled,
      allAttemptWinRate: sub.length ? wins / sub.length : 0,
      completedRunWinRate: (wins + deaths) ? wins / (wins + deaths) : null };
  }
  const byDiff = data.summary && data.summary.byDiff;
  if (byDiff) {
    for (const diff of measure.DIFFS) {
      const d = byDiff[diff];
      if (!d) { violations.push('execution validity: summary.byDiff.' + diff + ' is missing'); continue; }
      const rc = recomputed[diff];
      if (typeof d.runs === 'number' && d.runs !== rc.attempts)
        violations.push('execution validity: summary.byDiff.' + diff + '.runs (' + d.runs + ') disagrees with recomputed attempts (' + rc.attempts + ')');
      if (typeof d.attempts === 'number' && d.attempts !== rc.attempts)
        violations.push('execution validity: summary.byDiff.' + diff + '.attempts (' + d.attempts + ') disagrees with recomputed attempts (' + rc.attempts + ')');
      if (typeof d.wins === 'number' && d.wins !== rc.wins)
        violations.push('execution validity: summary.byDiff.' + diff + '.wins (' + d.wins + ') disagrees with recomputed wins (' + rc.wins + ')');
      if (typeof d.deaths === 'number' && d.deaths !== rc.deaths)
        violations.push('execution validity: summary.byDiff.' + diff + '.deaths (' + d.deaths + ') disagrees with recomputed deaths (' + rc.deaths + ') — stalled runs must never be counted as deaths');
      if (typeof d.stalled === 'number' && d.stalled !== rc.stalled)
        violations.push('execution validity: summary.byDiff.' + diff + '.stalled (' + d.stalled + ') disagrees with recomputed stalled (' + rc.stalled + ')');
      if (typeof d.allAttemptWinRate === 'number' && Math.abs(d.allAttemptWinRate - rc.allAttemptWinRate) > 0.00015)
        violations.push('execution validity: summary.byDiff.' + diff + '.allAttemptWinRate (' + d.allAttemptWinRate + ') disagrees with recomputed wins/attempts (' + rc.allAttemptWinRate.toFixed(4) + ') — the denominator must include stalled (censored) runs');
      if ('completedRunWinRate' in d) {
        const c = d.completedRunWinRate;
        if (!((c === null && rc.completedRunWinRate === null) || (typeof c === 'number' && rc.completedRunWinRate !== null && Math.abs(c - rc.completedRunWinRate) <= 0.00015)))
          violations.push('execution validity: summary.byDiff.' + diff + '.completedRunWinRate (' + c + ') disagrees with recomputed ' + rc.completedRunWinRate);
      }
    }
    const s = data.summary;
    if (typeof s.runs === 'number' && s.runs !== results.length)
      violations.push('execution validity: summary.runs (' + s.runs + ') disagrees with record count (' + results.length + ')');
    if (typeof s.wins === 'number' && s.wins !== results.filter((r) => r.outcome === 'won').length)
      violations.push('execution validity: summary.wins disagrees with recomputed wins');
    if (typeof s.deaths === 'number' && s.deaths !== results.filter((r) => r.outcome === 'dead').length)
      violations.push('execution validity: summary.deaths disagrees with recomputed deaths');
    if (typeof s.stalled === 'number' && s.stalled !== results.filter((r) => r.outcome === 'stalled').length)
      violations.push('execution validity: summary.stalled disagrees with recomputed stalled');
    if (typeof s.allAttemptWinRate === 'number') {
      const rw = results.filter((r) => r.outcome === 'won').length / results.length;
      if (Math.abs(s.allAttemptWinRate - rw) > 0.00015)
        violations.push('execution validity: summary.allAttemptWinRate (' + s.allAttemptWinRate + ') disagrees with recomputed wins/attempts (' + rw.toFixed(4) + ')');
    }
  }
  return { violations, recomputed };
}

// Coverage + execution validity (MC-089, summary-only shape).
function validateSummaryOnly(data) {
  const violations = [];
  const s = data.summary;
  if (!s || !s.byDiff) { violations.push('summary-only file has no summary.byDiff to adjudicate'); return { violations }; }
  for (const diff of measure.DIFFS) {
    const d = s.byDiff[diff];
    if (!d) { violations.push('coverage: summary.byDiff.' + diff + ' is missing'); continue; }
    const attempts = (typeof d.attempts === 'number') ? d.attempts : d.runs;
    if (typeof attempts !== 'number' || attempts < MIN_ATTEMPTS_PER_DIFF)
      violations.push('coverage: ' + diff + ' has ' + attempts + ' attempts (minimum ' + MIN_ATTEMPTS_PER_DIFF + ')');
    if (typeof d.wins !== 'number' || typeof d.deaths !== 'number' || typeof d.stalled !== 'number') {
      violations.push('execution validity: summary.byDiff.' + diff + ' lacks wins/deaths/stalled counts — the denominator (including censored runs) cannot be audited');
      continue;
    }
    if (d.wins + d.deaths + d.stalled !== attempts)
      violations.push('execution validity: summary.byDiff.' + diff + ' wins+deaths+stalled (' + (d.wins + d.deaths + d.stalled) + ') != attempts (' + attempts + ')');
    if (typeof d.allAttemptWinRate === 'number') {
      const rw = attempts ? d.wins / attempts : 0;
      if (Math.abs(d.allAttemptWinRate - rw) > 0.00015)
        violations.push('execution validity: summary.byDiff.' + diff + '.allAttemptWinRate (' + d.allAttemptWinRate + ') disagrees with wins/attempts (' + rw.toFixed(4) + ') — the denominator must include stalled (censored) runs');
    } else {
      violations.push('execution validity: summary.byDiff.' + diff + ' lacks allAttemptWinRate');
    }
  }
  const classes = s.classes || data.classes || null;
  if (!classes) {
    violations.push('coverage: summary-only file declares no classes — class coverage cannot be verified');
  } else {
    for (const cls of CLASSES)
      if (classes.indexOf(cls) === -1)
        violations.push('coverage: class ' + cls + ' is not in the declared classes [' + classes.join(', ') + ']');
  }
  if (typeof s.exceptions === 'number' && s.exceptions !== 0)
    violations.push('execution validity: summary.exceptions = ' + s.exceptions + ' (must be 0)');
  if (typeof s.invalidRuns === 'number' && s.invalidRuns !== 0)
    violations.push('execution validity: summary.invalidRuns = ' + s.invalidRuns + ' (must be 0)');
  if (typeof data.exceptions === 'number' && data.exceptions !== 0)
    violations.push('execution validity: top-level exceptions = ' + data.exceptions + ' (must be 0)');
  if (typeof data.invalidRuns === 'number' && data.invalidRuns !== 0)
    violations.push('execution validity: top-level invalidRuns = ' + data.invalidRuns + ' (must be 0)');
  return { violations };
}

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

function coverageLine(results) {
  const parts = [];
  for (const diff of measure.DIFFS) {
    const sub = results.filter((r) => r.difficulty === diff);
    const seeds = {};
    for (const r of sub) if (r.seed !== undefined && r.seed !== null) seeds[r.seed] = true;
    const clsCounts = CLASSES.map((c) => c + ':' + sub.filter((r) => r.class === c).length).join(',');
    parts.push(diff + ' ' + sub.length + ' attempts, ' + Object.keys(seeds).length + ' seeds, ' + clsCounts);
  }
  return parts.join(' | ');
}

function main() {
  const args = process.argv.slice(2);
  let expectedCandidate = null;
  let confirm = false; // MC-138: --confirm applies the interval policy
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--confirm') {
      confirm = true;
    } else if (args[i] === '--candidate') {
      expectedCandidate = args[++i];
      if (expectedCandidate === undefined) {
        console.error('BAND-CHECK INPUT ERROR | --candidate needs a 40-hex commit SHA');
        process.exit(1);
      }
    } else if (args[i].indexOf('--candidate=') === 0) {
      expectedCandidate = args[i].slice('--candidate='.length);
    } else {
      files.push(args[i]);
    }
  }
  if (!files.length) {
    console.error('Usage: node tests/harness/mc9-band-check.cjs [--confirm] [--candidate <40-hex-sha>] <sweep-json> [...]');
    process.exit(1);
  }
  let overallCode = measure.EXIT_OK;
  for (const file of files) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      console.error('BAND-CHECK INPUT ERROR | ' + file + ' | ' + (e && e.message ? e.message : e));
      process.exit(1);
    }
    // ---- MC-088 provenance + MC-089 coverage/validity, BEFORE any band verdict ----
    const prov = validateProvenance(data, expectedCandidate);
    let violations = prov.violations.slice();
    let check = null;
    let isRecords = false;
    if (Array.isArray(data.results) && data.results.length) {
      isRecords = true;
      violations = violations.concat(validateCoverageFromRecords(data.results));
      const exec = validateExecutionFromRecords(data);
      violations = violations.concat(exec.violations);
      check = measure.checkBands(data.results);
    } else if (data.summary) {
      violations = violations.concat(validateSummaryOnly(data).violations);
      check = checkFromSummary(data.summary);
    }
    if (!check) {
      console.error('BAND-CHECK INPUT ERROR | ' + file + ' | no per-attempt results and no summary.byDiff to adjudicate');
      process.exit(1);
    }
    console.log('BAND-CHECK | ' + path.basename(file));
    console.log('CANDIDATE | ' + (prov.candidate || '(none recorded)')
      + (expectedCandidate ? ' | --candidate ' + expectedCandidate + (prov.candidate === expectedCandidate ? ' MATCH' : ' MISMATCH') : ' | no --candidate given: verdict is tied to the recorded candidate only'));
    if (isRecords) console.log('COVERAGE | ' + coverageLine(data.results));
    if (violations.length) {
      for (const v of violations) console.error('BAND-CHECK VALIDITY ERROR | ' + file + ' | ' + v);
      console.error('BAND-CHECK VALIDITY | FAIL — ' + violations.length + ' violation(s); no band verdict is adjudicated for this file');
      process.exit(1);
    }
    console.log('VALIDITY | PASS — provenance, coverage and execution validity hold; censored (stalled) runs are in the denominator, never deaths');
    for (const line of measure.formatBandLines(check)) console.log(line);
    if (confirm) {
      // MC-138: point estimates in band is not confirmation. Records
      // shape gets Wilson + seed-clustered bootstrap; summary-only
      // gets Wilson only (no records to cluster) and says so. The
      // confirmation verdict is printed even when a point-estimate
      // band fails (then it reads FAIL); the exit code stays 2.
      let confirmResult = null;
      if (isRecords) {
        confirmResult = stats.confirmFromRecords(data.results);
      } else {
        const counts = {};
        for (const diff of measure.DIFFS) {
          const d = data.summary.byDiff[diff];
          counts[diff] = { wins: d.wins, attempts: d.attempts || d.runs };
        }
        confirmResult = stats.confirmFromCounts(counts);
        console.log('CONFIRM | summary-only file: Wilson interval only (no per-run records to cluster-bootstrap)');
      }
      for (const line of stats.formatConfirmLines(confirmResult)) console.log(line);
      if (!check.pass) overallCode = measure.EXIT_BANDS;
      else if (confirmResult.verdict !== 'CONFIRMED' && overallCode === measure.EXIT_OK)
        overallCode = 3; // valid + in band, but NOT confirmed (exit 2 keeps precedence)
    } else if (!check.pass) {
      overallCode = measure.EXIT_BANDS;
    }
  }
  process.exit(overallCode);
}

if (require.main === module) main();
module.exports = {
  checkFromSummary, validateProvenance, validateCoverageFromRecords,
  validateExecutionFromRecords, validateSummaryOnly,
  MIN_ATTEMPTS_PER_DIFF, MIN_SEEDS, MIN_CLASS_ATTEMPTS_PER_DIFF, CLASSES,
};

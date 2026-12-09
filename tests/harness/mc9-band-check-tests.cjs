'use strict';
// THE MOSSY CRYPT — regression tests for the MC-088/MC-089-hardened
// band-check tool (tests/harness/mc9-band-check.cjs).
//
// Builds small fixture sweep JSONs in a temp dir and invokes the tool
// as a subprocess, asserting exit codes and key output lines:
//   0 = valid + bands pass; 2 = valid + a band fails;
//   1 = input / validity problem (provenance, coverage, execution).
// Also adjudicates two real committed files: the Step 1 retune sweep
// (must pass, candidate 82c38984...) and the old cap1200 results
// (must fail validity — no provenance was ever stamped on it).
//
// Usage: node tests/harness/mc9-band-check-tests.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const TOOL = path.join(__dirname, 'mc9-band-check.cjs');
const ROOT = path.join(__dirname, '..', '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mc9-band-check-'));

const COMMIT_A = '82c38984a669281b1a740e99cd32fe7da8bef0b2';
const COMMIT_B = 'a3d400ef04722900742f8f8c504e6116be7f22a6';
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}

function runTool(args) {
  const r = spawnSync('node', [TOOL].concat(args), { encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

// Build a records-shape fixture. winsByDiff maps diff -> wins;
// the rest split into dead/stalled in the same proportions as the
// real Step 1 retune sweep (168 attempts/diff, 42 seeds, 4 classes).
function buildRecords(opts) {
  opts = opts || {};
  const winsByDiff = opts.winsByDiff || { delver: 40, wanderer: 8, nightmare: 0 };
  const stalledByDiff = opts.stalledByDiff || { delver: 7, wanderer: 1, nightmare: 2 };
  const commit = opts.commit === undefined ? COMMIT_A : opts.commit;
  const nSeeds = opts.seeds || 42;
  const results = [];
  for (const diff of DIFFS) {
    let wins = winsByDiff[diff], stalled = stalledByDiff[diff];
    let dead = 168 - wins - stalled;
    let i = 0;
    for (const cls of CLASSES) {
      for (let s = 1; s <= nSeeds; s++) {
        let outcome;
        if (wins > 0) { outcome = 'won'; wins--; }
        else if (stalled > 0) { outcome = 'stalled'; stalled--; }
        else { outcome = 'dead'; dead--; }
        const rec = { seed: s, difficulty: diff, class: cls, policy: 'v1.1',
          botVersion: 'MC9-1.1', mode: 'retune', outcome,
          floorsReached: outcome === 'won' ? 25 : 8, turns: 300,
          stalledStates: outcome === 'stalled' ? [] : [],
          deathCause: outcome === 'dead' ? 'melee enemy' : null };
        if (commit !== null) rec.gameCommit = commit;
        if (opts.commitFn) rec.gameCommit = opts.commitFn(rec, i);
        if (opts.mutate) opts.mutate(rec, i);
        results.push(rec);
        i++;
      }
    }
  }
  return results;
}

function byDiffFromRecords(results) {
  const byDiff = {};
  for (const diff of DIFFS) {
    const sub = results.filter((r) => r.difficulty === diff);
    const wins = sub.filter((r) => r.outcome === 'won').length;
    const deaths = sub.filter((r) => r.outcome === 'dead').length;
    const stalled = sub.filter((r) => r.outcome === 'stalled').length;
    byDiff[diff] = { runs: sub.length, wins, deaths, stalled,
      allAttemptWinRate: +(wins / sub.length).toFixed(4),
      completedRunWinRate: (wins + deaths) ? +(wins / (wins + deaths)).toFixed(4) : null,
      stalledProgressing: stalled, stalledLooping: 0, stallEvents: 0 };
  }
  return byDiff;
}

function writeFixture(name, data) {
  const p = path.join(TMP, name);
  fs.writeFileSync(p, JSON.stringify(data, null, 1));
  return p;
}

function summaryFor(results, extra) {
  const s = { mode: 'retune', seeds: '1-42', runs: results.length,
    wins: results.filter((r) => r.outcome === 'won').length,
    deaths: results.filter((r) => r.outcome === 'dead').length,
    stalled: results.filter((r) => r.outcome === 'stalled').length,
    allAttemptWinRate: +(results.filter((r) => r.outcome === 'won').length / results.length).toFixed(4),
    completedRunWinRate: null, stalledProgressing: 0, stalledLooping: 0,
    classes: ['knight', 'rogue', 'acolyte', 'ranger'],
    byDiff: byDiffFromRecords(results), gameCommit: COMMIT_A,
    exceptions: 0, invalidRuns: 0, capKind: 'adaptive-bounded',
    baseCap: 1200, hardCeiling: 3000, noProgressCutTurns: 300 };
  if (extra) Object.assign(s, extra);
  return s;
}

// ---- 1. valid records file: exit 0, candidate recorded ----
{
  const results = buildRecords();
  const p = writeFixture('valid.json', { driver: 'mc9-step1-sweep.cjs', summary: summaryFor(results), results });
  const r = runTool([p]);
  check('band-check valid file exits 0', r.code === 0, 'code=' + r.code + ' | ' + r.out.slice(-200));
  check('band-check valid file prints the recorded candidate',
    r.out.indexOf('CANDIDATE | ' + COMMIT_A) !== -1, '');
  check('band-check valid file prints VALIDITY PASS', r.out.indexOf('VALIDITY | PASS') !== -1, '');
  check('band-check valid file prints BAND-VERDICT PASS', r.out.indexOf('BAND-VERDICT | PASS') !== -1, '');
}

// ---- 2. --candidate matching the file: exit 0 with MATCH ----
{
  const results = buildRecords();
  const p = writeFixture('valid-cand.json', { driver: 'mc9-step1-sweep.cjs', summary: summaryFor(results), results });
  const r = runTool(['--candidate', COMMIT_A, p]);
  check('--candidate matching the file exits 0', r.code === 0, 'code=' + r.code);
  check('--candidate matching prints MATCH', r.out.indexOf('MATCH') !== -1, '');
}

// ---- 3. --candidate differing from the file: exit 1 ----
{
  const results = buildRecords();
  const p = writeFixture('valid-cand2.json', { driver: 'mc9-step1-sweep.cjs', summary: summaryFor(results), results });
  const r = runTool(['--candidate', COMMIT_B, p]);
  check('--candidate mismatch exits 1', r.code === 1, 'code=' + r.code);
  check('--candidate mismatch names the mismatch', r.out.indexOf('candidate mismatch') !== -1, '');
}

// ---- 4. records disagree on gameCommit: exit 1 ----
{
  const results = buildRecords({ commitFn: (rec, i) => (i % 2 === 0 ? COMMIT_A : COMMIT_B) });
  const p = writeFixture('mixed-commits.json', { driver: 'mc9-step1-sweep.cjs', summary: summaryFor(results), results });
  const r = runTool([p]);
  check('mixed record commits exit 1', r.code === 1, 'code=' + r.code);
  check('mixed record commits are flagged', r.out.indexOf('disagree on gameCommit') !== -1, '');
}

// ---- 5. records carry no gameCommit: exit 1 ----
{
  const results = buildRecords({ commit: null });
  const s = summaryFor(results); delete s.gameCommit;
  const p = writeFixture('no-commit.json', { driver: 'mc9-step1-sweep.cjs', summary: s, results });
  const r = runTool([p]);
  check('missing provenance exits 1', r.code === 1, 'code=' + r.code);
  check('missing provenance is flagged', r.out.indexOf('no candidate commit recorded') !== -1, '');
}

// ---- 6. summary counts stalled as deaths: exit 1 (reconciliation) ----
{
  const results = buildRecords();
  const s = summaryFor(results);
  // Inflate delver deaths by the stalled count and drop stalled to 0,
  // i.e. the summary counted censored runs as deaths.
  s.byDiff.delver.deaths += s.byDiff.delver.stalled;
  s.byDiff.delver.stalled = 0;
  s.deaths += 7; s.stalled -= 7;
  const p = writeFixture('stalled-as-deaths.json', { driver: 'mc9-step1-sweep.cjs', summary: s, results });
  const r = runTool([p]);
  check('summary counting stalled as deaths exits 1', r.code === 1, 'code=' + r.code);
  check('stalled-as-deaths is flagged', r.out.indexOf('never be counted as deaths') !== -1, '');
}

// ---- 7. a record with outcome ERROR: exit 1 ----
{
  const results = buildRecords();
  results[0].outcome = 'ERROR';
  const p = writeFixture('error-outcome.json', { driver: 'mc9-step1-sweep.cjs', summary: summaryFor(results), results });
  const r = runTool([p]);
  check('ERROR outcome record exits 1', r.code === 1, 'code=' + r.code);
  check('ERROR outcome is flagged', r.out.indexOf('outcome "ERROR"') !== -1, '');
}

// ---- 8. a ceiling-cut record counted as dead: exit 1 ----
{
  const results = buildRecords();
  const dead = results.find((x) => x.outcome === 'dead');
  dead.ceilingHit = true;
  const p = writeFixture('censored-as-dead.json', { driver: 'mc9-step1-sweep.cjs', summary: summaryFor(results), results });
  const r = runTool([p]);
  check('censored run counted as a death exits 1', r.code === 1, 'code=' + r.code);
  check('censored-as-dead is flagged', r.out.indexOf('never as deaths') !== -1, '');
}

// ---- 9. thin sample (12 seeds, 48/diff): exit 1 (coverage) ----
{
  const results = buildRecords({ seeds: 12 });
  const p = writeFixture('thin.json', { driver: 'mc9-step1-sweep.cjs', summary: summaryFor(results), results });
  const r = runTool([p]);
  check('thin sample exits 1', r.code === 1, 'code=' + r.code);
  check('thin sample coverage is flagged', r.out.indexOf('coverage:') !== -1, '');
}

// ---- 10. top-level exceptions > 0: exit 1 ----
{
  const results = buildRecords();
  const p = writeFixture('exceptions.json', { driver: 'mc9-step1-sweep.cjs', summary: summaryFor(results), results, exceptions: 2, invalidRuns: 2 });
  const r = runTool([p]);
  check('exceptions > 0 exits 1', r.code === 1, 'code=' + r.code);
  check('exceptions are flagged', r.out.indexOf('exceptions = 2') !== -1, '');
}

// ---- 11. valid file, band fails: exit 2 (not 1) ----
{
  const results = buildRecords({ winsByDiff: { delver: 70, wanderer: 8, nightmare: 0 } });
  const p = writeFixture('band-fail.json', { driver: 'mc9-step1-sweep.cjs', summary: summaryFor(results), results });
  const r = runTool([p]);
  check('band failure exits 2', r.code === 2, 'code=' + r.code);
  check('band failure still prints VALIDITY PASS', r.out.indexOf('VALIDITY | PASS') !== -1, '');
  check('band failure prints BAND-VERDICT FAIL', r.out.indexOf('BAND-VERDICT | FAIL') !== -1, '');
}

// ---- 12. summary-only valid file: exit 0 ----
{
  const results = buildRecords();
  const s = summaryFor(results);
  const p = writeFixture('summary-only.json', { summary: s });
  const r = runTool([p]);
  check('summary-only valid file exits 0', r.code === 0, 'code=' + r.code + ' | ' + r.out.slice(-200));
}

// ---- 13. summary-only with no candidate: exit 1 ----
{
  const results = buildRecords();
  const s = summaryFor(results); delete s.gameCommit;
  const p = writeFixture('summary-only-nocand.json', { summary: s });
  const r = runTool([p]);
  check('summary-only without a candidate exits 1', r.code === 1, 'code=' + r.code);
}

// ---- 14. summary-only with irreconcilable counts: exit 1 ----
{
  const results = buildRecords();
  const s = summaryFor(results);
  s.byDiff.delver.wins += 5; // wins+deaths+stalled != attempts now
  const p = writeFixture('summary-only-badcounts.json', { summary: s });
  const r = runTool([p]);
  check('summary-only irreconcilable counts exit 1', r.code === 1, 'code=' + r.code);
}

// ---- 15. real Step 1 retune sweep: exit 0; wrong --candidate: exit 1 ----
{
  const p = path.join(ROOT, 'verify', 'mc9-step1', 'sweep-retune.json');
  const r = runTool([p]);
  check('real sweep-retune.json exits 0', r.code === 0, 'code=' + r.code + ' | ' + r.out.slice(-300));
  check('real sweep-retune.json candidate is 82c38984...',
    r.out.indexOf('CANDIDATE | ' + COMMIT_A) !== -1, '');
  const r2 = runTool(['--candidate', COMMIT_B, p]);
  check('real sweep-retune.json vs --candidate a3d400e exits 1', r2.code === 1, 'code=' + r2.code);
}

// ---- 16. real cap1200 results (no provenance ever stamped): exit 1 ----
{
  const p = path.join(ROOT, 'verify', 'mc-phase8-ws6-cap1200-results.json');
  const r = runTool([p]);
  check('real cap1200 results exit 1 (no provenance)', r.code === 1, 'code=' + r.code);
  check('cap1200 failure names the missing candidate', r.out.indexOf('no candidate commit recorded') !== -1, '');
}

// ---- 17. MC-138 --confirm: interval policy (records shape) ----
{
  // Flexible builder: attemptsPerDiff runs per difficulty over
  // `seeds` seeds x 4 classes, bot MC9-1.2, mode validate. Wins are
  // spread EVENLY across the records (every k-th run) so the
  // fixture has near-zero seed clustering — the way real sweep data
  // behaves. (Assigning all wins to the first seeds would create
  // extreme artificial clustering and the bootstrap would rightly
  // refuse to confirm.)
  function buildConfirmRecords(attemptsPerDiff, winsByDiff, seeds) {
    const results = [];
    for (const diff of DIFFS) {
      const wins = winsByDiff[diff];
      const step = attemptsPerDiff / wins;
      let i = 0;
      for (let s = 1; s <= seeds; s++) {
        for (const cls of CLASSES) {
          if (i >= attemptsPerDiff) break;
          // Win on records 0, step, 2*step, ... (evenly spaced).
          const prev = Math.floor(i * wins / attemptsPerDiff);
          const next = Math.floor((i + 1) * wins / attemptsPerDiff);
          const outcome = next > prev ? 'won' : 'dead';
          results.push({ seed: s, difficulty: diff, class: cls, policy: 'v1.2',
            botVersion: 'MC9-1.2', mode: 'validate', outcome,
            gameCommit: COMMIT_A, floorsReached: outcome === 'won' ? 25 : 8,
            turns: 300, stalledStates: [], deathCause: outcome === 'dead' ? 'melee enemy' : null });
          i++;
        }
      }
    }
    return results;
  }
  // (a) Pooled-like counts: point in band, intervals straddle -> exit 3.
  const pA = writeFixture('confirm-straddle.json', { results: buildConfirmRecords(288, { delver: 61, wanderer: 12, nightmare: 1 }, 72) });
  const rA = runTool(['--confirm', pA]);
  check('--confirm pooled-like straddle exits 3 (not a pass)', rA.code === 3, 'code=' + rA.code);
  check('--confirm names Delver NOT_CONFIRMED', rA.out.indexOf('CONFIRM-NOT_CONFIRMED | delver') !== -1, '');
  check('--confirm names Wanderer NOT_CONFIRMED', rA.out.indexOf('CONFIRM-NOT_CONFIRMED | wanderer') !== -1, '');
  check('--confirm names Nightmare CONFIRMED', rA.out.indexOf('CONFIRM-CONFIRMED | nightmare') !== -1, '');
  check('--confirm verdict line says NOT CONFIRMED', rA.out.indexOf('CONFIRM-VERDICT | NOT CONFIRMED') !== -1, '');
  // Without --confirm the same file exits 0 (point estimates pass) —
  // the exact gap MC-138 closes.
  const rA0 = runTool([pA]);
  check('same file WITHOUT --confirm exits 0 (the MC-138 gap)', rA0.code === 0, 'code=' + rA0.code);
  // (b) Tight intervals confirm -> exit 0.
  const pB = writeFixture('confirm-tight.json', { results: buildConfirmRecords(1000, { delver: 210, wanderer: 55, nightmare: 20 }, 250) });
  const rB = runTool(['--confirm', pB]);
  check('--confirm tight intervals exits 0', rB.code === 0, 'code=' + rB.code + ' | ' + rB.out.slice(-200));
  // (c) Point estimate outside the band -> exit 2 (band fail, not 3).
  const pC = writeFixture('confirm-bandfail.json', { results: buildConfirmRecords(288, { delver: 90, wanderer: 12, nightmare: 1 }, 72) });
  const rC = runTool(['--confirm', pC]);
  check('--confirm band fail exits 2', rC.code === 2, 'code=' + rC.code);
  check('--confirm band fail names Delver FAIL', rC.out.indexOf('CONFIRM-FAIL | delver') !== -1, '');
}

// ---- 18. MC-138 --confirm: summary-only shape (Wilson only) ----
{
  function summaryOnlyConfirm(winsByDiff, attempts) {
    const byDiff = {};
    for (const diff of DIFFS) {
      const wins = winsByDiff[diff];
      byDiff[diff] = { attempts, wins, deaths: attempts - wins, stalled: 0,
        allAttemptWinRate: +(wins / attempts).toFixed(4),
        completedRunWinRate: +(wins / attempts).toFixed(4) };
    }
    return { summary: { byDiff, classes: CLASSES.slice(), exceptions: 0, invalidRuns: 0, gameCommit: COMMIT_A } };
  }
  const pA = writeFixture('confirm-summary-straddle.json', summaryOnlyConfirm({ delver: 61, wanderer: 12, nightmare: 1 }, 288));
  const rA = runTool(['--confirm', pA]);
  check('--confirm summary-only straddle exits 3', rA.code === 3, 'code=' + rA.code);
  check('--confirm summary-only notes Wilson-only (no bootstrap)', rA.out.indexOf('Wilson interval only') !== -1, '');
  const pB = writeFixture('confirm-summary-tight.json', summaryOnlyConfirm({ delver: 210, wanderer: 55, nightmare: 20 }, 1000));
  const rB = runTool(['--confirm', pB]);
  check('--confirm summary-only tight exits 0', rB.code === 0, 'code=' + rB.code);
}

console.log('\n' + (failures.length
  ? 'MC-088/089 BAND-CHECK TESTS FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : 'ALL MC-088/089 BAND-CHECK TESTS PASS (' + passes.length + ' checks)'));
process.exit(failures.length ? 1 : 0);

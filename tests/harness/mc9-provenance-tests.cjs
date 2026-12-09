'use strict';
// THE MOSSY CRYPT — regression tests for the MC-139 provenance /
// pooling-equivalence checker (tests/harness/mc9-provenance.cjs).
//
// Asserts:
//   - identical cohort entries are equivalent; a single differing
//     field (bot blob, driver blob, gameplay tree, bot version,
//     driver name, cap config) refuses pooling;
//   - fingerprints are stable and sensitive to every field;
//   - the two real measurement commits (arm 287c331, wave10 1676597)
//     have IDENTICAL git fingerprints;
//   - verifyRecordedProof() re-proves the coordinator's pooling
//     proof from the local repo (ancestry, empty gameplay/harness
//     diff, exactly-6-file full diff, agreeing JSON stamps);
//   - a genuinely different commit (Wave 9 tip b5c00ec, before the
//     Alt1 mechanism) is NOT equivalent to the arm commit.
//   - the CLI exits 0 for the recorded proof and 1 for a
//     non-equivalent pair.
//
// Usage: node tests/harness/mc9-provenance-tests.cjs
// Exits 0 only when every check passes.
const path = require('path');
const { spawnSync } = require('child_process');
const prov = require('./mc9-provenance.cjs');

const ROOT = path.join(__dirname, '..', '..');
const TOOL = path.join(__dirname, 'mc9-provenance.cjs');

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}

function baseEntry(label) {
  return {
    label,
    candidate: '287c3314515b21bc452feb394b9db633cd4353a3',
    gameplay: { src: 'aaa', app: 'bbb', 'main.js': 'ccc' },
    botBlob: 'bot1',
    driverBlobs: { 'mc9-step1-sweep.cjs': 'd1', 'mc9-balance-sweep.cjs': 'd2', 'mc9-measure.cjs': 'd3', 'mc9-alt1.cjs': 'd4' },
    botVersion: 'MC9-1.2',
    driver: 'mc9-step1-sweep.cjs',
    cap: { capKind: 'adaptive-bounded', baseCap: 1200, hardCeiling: 3000, noProgressCutTurns: 300, stallWindow: 100 },
  };
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }

// ---- T1: identical entries are equivalent ----
{
  const r = prov.checkEquivalence([baseEntry('a'), baseEntry('b')]);
  check('T1 identical entries equivalent', r.equivalent && r.violations.length === 0);
}

// ---- T2: one differing field refuses pooling (each field) ----
{
  const cases = [];
  const eBot = clone(baseEntry('x')); eBot.botBlob = 'bot2'; cases.push(['botBlob', eBot]);
  const eDrv = clone(baseEntry('x')); eDrv.driverBlobs['mc9-step1-sweep.cjs'] = 'dX'; cases.push(['driver blob', eDrv]);
  const eGame = clone(baseEntry('x')); eGame.gameplay.src = 'zzz'; cases.push(['gameplay src tree', eGame]);
  const eVer = clone(baseEntry('x')); eVer.botVersion = 'MC9-1.1'; cases.push(['botVersion', eVer]);
  const eName = clone(baseEntry('x')); eName.driver = 'mc9-balance-sweep.cjs'; cases.push(['driver name', eName]);
  const eCap = clone(baseEntry('x')); eCap.cap.hardCeiling = 2500; cases.push(['cap hardCeiling', eCap]);
  const eStall = clone(baseEntry('x')); eStall.cap.stallWindow = 50; cases.push(['cap stallWindow', eStall]);
  for (const [name, mutated] of cases) {
    const r = prov.checkEquivalence([baseEntry('a'), mutated]);
    check('T2 differing ' + name + ' refuses pooling',
      !r.equivalent && r.violations.length === 1, r.violations.join('; '));
  }
  check('T2 fewer than 2 entries cannot pool',
    !prov.checkEquivalence([baseEntry('a')]).equivalent);
}

// ---- T3: fingerprint stability + sensitivity ----
{
  const a = prov.fingerprint(baseEntry('a'));
  const b = prov.fingerprint(baseEntry('b'));
  const c = prov.fingerprint(clone(baseEntry('a')));
  check('T3 same entry -> same fingerprint', a === b && a === c, a.slice(0, 16) + '...');
  const d = clone(baseEntry('a')); d.cap.baseCap = 600;
  check('T3 changed cap -> different fingerprint', prov.fingerprint(d) !== a);
  check('T3 fingerprint is a 64-hex sha256', /^[0-9a-f]{64}$/.test(a));
}

// ---- T4: the two real measurement commits are fingerprint-identical ----
{
  const arm = prov.gitFingerprintForCommit(ROOT, prov.RECORDED_PROOF.commits.arm);
  const w10 = prov.gitFingerprintForCommit(ROOT, prov.RECORDED_PROOF.commits.wave10);
  const r = prov.checkEquivalence([arm, w10]);
  check('T4 arm 287c331 vs wave10 1676597 equivalent (real git blobs)',
    r.equivalent, r.violations.join('; '));
  check('T4 fingerprints identical',
    prov.fingerprint(arm) === prov.fingerprint(w10),
    prov.fingerprint(arm).slice(0, 16) + '...');
}

// ---- T5: the recorded proof re-proves from the repo ----
{
  const r = prov.verifyRecordedProof(ROOT);
  check('T5 recorded pooling proof re-proves', r.proven, r.violations.join('; '));
  check('T5 both measurement commits are ancestors of d279b8f',
    r.details.armAncestor === true && r.details.wave10Ancestor === true);
  check('T5 gameplay/harness diff arm -> tip is empty',
    r.details.equivalentPathsDiff === '', JSON.stringify(r.details.equivalentPathsDiff));
  check('T5 full diff is exactly the recorded 6 files',
    JSON.stringify(r.details.fullDiff) === JSON.stringify(prov.RECORDED_PROOF.onlyDiffs.slice().sort()),
    (r.details.fullDiff || []).join(', '));
  check('T5 all five sweep JSONs carry the expected stamps',
    Array.isArray(r.details.sweepStamps) && r.details.sweepStamps.length === 5,
    (r.details.sweepStamps || []).map((s) => s.file.split('/').pop() + ':' + s.gameCommit.slice(0, 7)).join(' '));
}

// ---- T6: a genuinely different commit is NOT equivalent ----
{
  // Wave 9 tip b5c00ec predates the Alt1 mechanism (combat.js differs).
  const wave9 = prov.gitFingerprintForCommit(ROOT, 'b5c00ecf36b44984e1a30ac149654132e16e0799');
  const arm = prov.gitFingerprintForCommit(ROOT, prov.RECORDED_PROOF.commits.arm);
  const r = prov.checkEquivalence([wave9, arm]);
  check('T6 Wave 9 tip b5c00ec NOT equivalent to arm 287c331',
    !r.equivalent && r.violations.some((v) => v.indexOf('gameplay.src') !== -1),
    r.violations.join('; '));
}

// ---- T7: CLI exit codes ----
{
  function run(args) {
    const r = spawnSync('node', [TOOL].concat(args), { encoding: 'utf8', cwd: ROOT });
    return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
  }
  const ok = run(['--repo', ROOT, '--recorded-proof']);
  check('T7 CLI --recorded-proof exits 0', ok.code === 0, ok.out.split('\n').slice(-2).join(' | '));
  const eq = run(['--repo', ROOT, '--check', '287c3314515b21bc452feb394b9db633cd4353a3', '1676597a4d40b8d686d9dd4d27bfb078093a4d12']);
  check('T7 CLI --check arm+wave10 exits 0', eq.code === 0);
  const ne = run(['--repo', ROOT, '--check', 'b5c00ecf36b44984e1a30ac149654132e16e0799', '287c3314515b21bc452feb394b9db633cd4353a3']);
  check('T7 CLI --check wave9+arm exits 1', ne.code === 1, ne.out.split('\n').filter((l) => l.indexOf('VIOLATION') !== -1).join(' | '));
}

console.log('---');
console.log(passes.length + ' passed, ' + failures.length + ' failed');
if (failures.length) { console.log('FAILURES: ' + failures.join('; ')); process.exit(1); }
process.exit(0);

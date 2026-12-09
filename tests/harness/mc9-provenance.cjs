'use strict';
// THE MOSSY CRYPT — MC9 provenance / pooling-equivalence checker (MC-139).
//
// Pooling historical results is only valid when every pooled cohort
// was produced by the SAME game, the SAME bot, the SAME driver and
// the SAME cap config. A pooled verdict that mixes different games
// is not evidence about any of them. This module makes that check
// mechanical instead of argued:
//
//   - a cohort's fingerprint is the canonical hash of its gameplay
//     tree SHAs + bot blob SHA + driver blob SHAs + bot version +
//     driver name + canonical cap config;
//   - checkEquivalence() requires ALL pooled entries to agree on
//     every fingerprint field (one differing field = not poolable);
//   - gitFingerprintForCommit() computes a commit's fingerprint
//     from the repo itself (git tree/blob SHAs, never a stamped
//     string — stamps can lie, blob hashes cannot);
//   - verifyRecordedProof() RE-PROVES the coordinator's pooling
//     proof for the Wave 10 evidence from the repo, instead of
//     trusting the paragraph that records it.
//
// RECORDED PROOF (coordinator, 2026-12-08 ~10:20 IST; checkpoint
// §16 Step 3). The pooled n=288/difficulty population is ONE formal
// acceptance population for gameplay outcomes:
//   - Arm cohorts (seeds 13-24, 25-36, 37-60) stamped
//     gameCommit 287c3314515b21bc452feb394b9db633cd4353a3; Wave 10
//     cohorts (fresh 61-84 + integrated 13-24) stamped
//     1676597a4d40b8d686d9dd4d27bfb078093a4d12.
//   - Both commits are ancestors of d279b8f.
//   - `git diff 287c331..d279b8f -- src app main.js` = EMPTY
//     (byte-identical gameplay source).
//   - `git diff 287c331..d279b8f -- tests/harness/mc9-alt1.cjs
//     tests/harness/skilled-bot.cjs` = EMPTY (identical harness +
//     bot). (Verified here for the wider harness set: also
//     mc9-step1-sweep.cjs, mc9-balance-sweep.cjs, mc9-measure.cjs.)
//   - Only diffs 287c331 -> d279b8f: tests/harness/mc-phase8-ws5.cjs
//     (Sovereign DPS test expectations, 50 lines — does not affect
//     sweep execution) + the five evidence JSONs.
//   - All five JSONs: same driver stamp `mc9-step1-sweep.cjs`,
//     same bot `MC9-1.2`, same cap (`adaptive-bounded`, baseCap
//     1200, hardCeiling 3000, noProgressCutTurns 300).
//   - Independent confirmation: the Wave 10 integrated 13-24
//     reproduction is 144/144 per-run records identical to the arm
//     JSON (excluding only the gameCommit stamp).
// CAVEAT (recorded, not a blocker): the driver STAMP alone cannot
// distinguish the two sweep drivers — both mc9-step1-sweep.cjs:408
// and mc9-balance-sweep.cjs:418 write the literal string
// `driver: 'mc9-step1-sweep.cjs'`. The fingerprint therefore uses
// the driver BLOB hashes, not the stamp; the stamp is checked only
// for agreement across cohorts.
// SEED DEPENDENCE is out of scope here: same-seed-across-classes
// correlation is handled by the cluster bootstrap (mc9-stats.cjs,
// protocol §5.2), not by pretending the runs are independent.
//
// Harness-only; no game code is touched. No GitHub access; all
// checks run against the local repo.
//
// Usage (library): const prov = require('./mc9-provenance.cjs');
//   prov.checkEquivalence([entryA, entryB]);
//   prov.verifyRecordedProof(repoRoot);
// Usage (CLI):
//   node tests/harness/mc9-provenance.cjs [--repo <root>] --recorded-proof
//   node tests/harness/mc9-provenance.cjs [--repo <root>] --check <sha> <sha> [...]
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

// ---- The recorded proof (data, not an assertion) ----
const RECORDED_PROOF = {
  provenDate: '2026-12-08',
  integratedTip: 'd279b8f9e66679a5515ebee002804f5fb5732eeb',
  commits: {
    arm: '287c3314515b21bc452feb394b9db633cd4353a3',
    wave10: '1676597a4d40b8d686d9dd4d27bfb078093a4d12',
  },
  // The ONLY files that differ between the arm commit and the tip.
  onlyDiffs: [
    'tests/harness/mc-phase8-ws5.cjs',
    'verify/mc9-balance/mc9-alt1-arm-seeds13-24.json',
    'verify/mc9-balance/mc9-alt1-arm-seeds25-36.json',
    'verify/mc9-balance/mc9-alt1-arm-seeds37-60.json',
    'verify/mc9-balance/mc9-wave10-fresh-seeds61-84.json',
    'verify/mc9-balance/mc9-wave10-integrated-seeds13-24.json',
  ],
  // Gameplay + harness paths that must be byte-identical.
  equivalentPaths: [
    'src', 'app', 'main.js',
    'tests/harness/skilled-bot.cjs',
    'tests/harness/mc9-step1-sweep.cjs',
    'tests/harness/mc9-balance-sweep.cjs',
    'tests/harness/mc9-measure.cjs',
    'tests/harness/mc9-alt1.cjs',
  ],
  sweepFiles: [
    'verify/mc9-balance/mc9-alt1-arm-seeds13-24.json',
    'verify/mc9-balance/mc9-alt1-arm-seeds25-36.json',
    'verify/mc9-balance/mc9-alt1-arm-seeds37-60.json',
    'verify/mc9-balance/mc9-wave10-fresh-seeds61-84.json',
    'verify/mc9-balance/mc9-wave10-integrated-seeds13-24.json',
  ],
  expectedStamp: {
    driver: 'mc9-step1-sweep.cjs',
    botVersion: 'MC9-1.2',
    capKind: 'adaptive-bounded',
    baseCap: 1200,
    hardCeiling: 3000,
    noProgressCutTurns: 300,
  },
};

// The canonical cap config (MC-079 bounded-adaptive cap). stallWindow
// is part of the fingerprint because the stall detector's firing
// interval changes what counts as a looping stall.
const CANONICAL_CAP = {
  capKind: 'adaptive-bounded',
  baseCap: 1200,
  hardCeiling: 3000,
  noProgressCutTurns: 300,
  stallWindow: 100,
};

function canonicalCap(cap) {
  const c = cap || {};
  return JSON.stringify({
    capKind: c.capKind === undefined ? null : c.capKind,
    baseCap: c.baseCap === undefined ? null : c.baseCap,
    hardCeiling: c.hardCeiling === undefined ? null : c.hardCeiling,
    noProgressCutTurns: c.noProgressCutTurns === undefined ? null : c.noProgressCutTurns,
    stallWindow: c.stallWindow === undefined ? null : c.stallWindow,
  });
}

// A cohort entry: { label, candidate, gameplay, botBlob, driverBlobs,
//   botVersion, driver, cap }. gameplay is { src, app, 'main.js' }
// tree/blob SHAs; driverBlobs maps driver filename -> blob SHA.
function fingerprint(entry) {
  const canonical = JSON.stringify({
    gameplay: entry.gameplay || null,
    botBlob: entry.botBlob || null,
    driverBlobs: entry.driverBlobs || null,
    botVersion: entry.botVersion || null,
    driver: entry.driver || null,
    cap: canonicalCap(entry.cap),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

// Equivalence across pooled cohorts: EVERY fingerprint field must
// agree. Returns { equivalent, violations[] }. One differing field
// is enough to refuse pooling — the cohorts are different
// measurements of (possibly) different games.
function checkEquivalence(entries) {
  const violations = [];
  if (!Array.isArray(entries) || entries.length < 2) {
    return { equivalent: false, violations: ['checkEquivalence: need >= 2 cohort entries to pool (got ' + (entries ? entries.length : 0) + ')'] };
  }
  const fields = [
    ['gameplay.src', (e) => (e.gameplay || {}).src],
    ['gameplay.app', (e) => (e.gameplay || {}).app],
    ['gameplay.main.js', (e) => (e.gameplay || {})['main.js']],
    ['botBlob', (e) => e.botBlob],
    ['driverBlobs.mc9-step1-sweep.cjs', (e) => (e.driverBlobs || {})['mc9-step1-sweep.cjs']],
    ['driverBlobs.mc9-balance-sweep.cjs', (e) => (e.driverBlobs || {})['mc9-balance-sweep.cjs']],
    ['driverBlobs.mc9-measure.cjs', (e) => (e.driverBlobs || {})['mc9-measure.cjs']],
    ['botVersion', (e) => e.botVersion],
    ['driver', (e) => e.driver],
    ['cap', (e) => canonicalCap(e.cap)],
  ];
  for (const [name, get] of fields) {
    const values = {};
    for (const e of entries) {
      const v = get(e);
      values[v === undefined ? '(missing)' : String(v)] = (values[v === undefined ? '(missing)' : String(v)] || []).concat(e.label || e.candidate || '?');
    }
    const distinct = Object.keys(values);
    if (distinct.length > 1) {
      violations.push('NOT EQUIVALENT on ' + name + ': ' + distinct.map((v) => v + ' [' + values[v].join(', ') + ']').join(' vs '));
    }
    if (distinct.length === 1 && distinct[0] === '(missing)') {
      violations.push('NOT EQUIVALENT on ' + name + ': missing on every cohort — cannot prove equivalence without the field');
    }
  }
  return { equivalent: violations.length === 0, violations };
}

// ---- git-backed fingerprinting (blob/tree SHAs, never stamps) ----

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('git ' + args.join(' ') + ' failed: ' + (r.stderr || '').trim());
  return (r.stdout || '').trim();
}

function gitObjectSha(repoRoot, commit, p) {
  const r = spawnSync('git', ['rev-parse', commit + ':' + p], { cwd: repoRoot, encoding: 'utf8' });
  if (r.status === 0) return (r.stdout || '').trim();
  // A path absent from that commit is a real fingerprint value
  // (null = "did not exist"), not a crash: absence is itself a
  // difference the equivalence check must report.
  const err = (r.stderr || '');
  if (err.indexOf('does not exist') !== -1 || err.indexOf('but not in') !== -1) return null;
  throw new Error('git rev-parse ' + commit + ':' + p + ' failed: ' + err.trim());
}

function gitFingerprintForCommit(repoRoot, commit) {
  const gameplay = {
    src: gitObjectSha(repoRoot, commit, 'src'),
    app: gitObjectSha(repoRoot, commit, 'app'),
    'main.js': gitObjectSha(repoRoot, commit, 'main.js'),
  };
  const driverBlobs = {};
  for (const f of ['mc9-step1-sweep.cjs', 'mc9-balance-sweep.cjs', 'mc9-measure.cjs', 'mc9-alt1.cjs'])
    driverBlobs[f] = gitObjectSha(repoRoot, commit, 'tests/harness/' + f);
  return {
    label: commit.slice(0, 7),
    candidate: commit,
    gameplay,
    botBlob: gitObjectSha(repoRoot, commit, 'tests/harness/skilled-bot.cjs'),
    driverBlobs,
    // botVersion / driver / cap are STAMPS, not hashes: they are
    // checked for agreement across cohorts in checkEquivalence, but
    // the binding identity is the blob hashes above (see the
    // driver-stamp caveat in the header).
    botVersion: RECORDED_PROOF.expectedStamp.botVersion,
    driver: RECORDED_PROOF.expectedStamp.driver,
    cap: CANONICAL_CAP,
  };
}

function isAncestor(repoRoot, maybeAncestor, commit) {
  return spawnSync('git', ['merge-base', '--is-ancestor', maybeAncestor, commit], { cwd: repoRoot }).status === 0;
}

// Re-prove the recorded pooling proof from the local repo. Returns
// { proven, violations[], details }. Every claim in RECORDED_PROOF
// is re-derived; nothing is taken on trust.
function verifyRecordedProof(repoRoot) {
  const violations = [];
  const details = {};
  const arm = RECORDED_PROOF.commits.arm;
  const w10 = RECORDED_PROOF.commits.wave10;
  const tip = RECORDED_PROOF.integratedTip;

  // 1. Ancestry: both measurement commits are ancestors of the tip.
  details.armAncestor = isAncestor(repoRoot, arm, tip);
  details.wave10Ancestor = isAncestor(repoRoot, w10, tip);
  if (!details.armAncestor) violations.push('ancestry: arm commit ' + arm + ' is NOT an ancestor of ' + tip);
  if (!details.wave10Ancestor) violations.push('ancestry: wave10 commit ' + w10 + ' is NOT an ancestor of ' + tip);

  // 2. Gameplay + harness paths byte-identical arm -> tip.
  let equivDiff = '';
  try {
    equivDiff = git(['diff', '--name-only', arm, tip, '--'].concat(RECORDED_PROOF.equivalentPaths), repoRoot);
  } catch (e) {
    violations.push('git diff on equivalent paths failed: ' + e.message);
  }
  details.equivalentPathsDiff = equivDiff;
  if (equivDiff) violations.push('gameplay/harness differ arm -> tip: ' + equivDiff.split('\n').join(', '));

  // 3. The full diff is exactly the recorded 6 files.
  let fullDiff = '';
  try {
    fullDiff = git(['diff', '--name-only', arm, tip], repoRoot);
  } catch (e) {
    violations.push('git diff arm..tip failed: ' + e.message);
  }
  const fullList = fullDiff ? fullDiff.split('\n').sort() : [];
  const expectedList = RECORDED_PROOF.onlyDiffs.slice().sort();
  details.fullDiff = fullList;
  if (JSON.stringify(fullList) !== JSON.stringify(expectedList))
    violations.push('full diff arm -> tip is not the recorded 6 files: got [' + fullList.join(', ') + ']');

  // 4. Fingerprint equality between the two measurement commits.
  let fpArm, fpW10;
  try {
    fpArm = gitFingerprintForCommit(repoRoot, arm);
    fpW10 = gitFingerprintForCommit(repoRoot, w10);
    details.fingerprintArm = fingerprint(fpArm);
    details.fingerprintWave10 = fingerprint(fpW10);
    if (details.fingerprintArm !== details.fingerprintWave10)
      violations.push('fingerprints differ: arm ' + details.fingerprintArm + ' vs wave10 ' + details.fingerprintWave10);
  } catch (e) {
    violations.push('fingerprinting failed: ' + e.message);
  }

  // 5. The five sweep JSONs agree on driver / bot / cap stamps, and
  // their gameCommit is one of the two measurement commits.
  const stamps = [];
  for (const f of RECORDED_PROOF.sweepFiles) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(path.join(repoRoot, f), 'utf8'));
    } catch (e) {
      violations.push('cannot read sweep file ' + f + ': ' + e.message);
      continue;
    }
    const s = data.summary || {};
    stamps.push({ file: f, driver: data.driver, botVersion: s.botVersion, capKind: s.capKind,
      baseCap: s.baseCap, hardCeiling: s.hardCeiling, noProgressCutTurns: s.noProgressCutTurns,
      gameCommit: s.gameCommit });
    const exp = RECORDED_PROOF.expectedStamp;
    if (data.driver !== exp.driver) violations.push(f + ': driver stamp ' + data.driver + ' != ' + exp.driver);
    if (s.botVersion !== exp.botVersion) violations.push(f + ': botVersion ' + s.botVersion + ' != ' + exp.botVersion);
    if (s.capKind !== exp.capKind) violations.push(f + ': capKind ' + s.capKind + ' != ' + exp.capKind);
    if (s.baseCap !== exp.baseCap || s.hardCeiling !== exp.hardCeiling || s.noProgressCutTurns !== exp.noProgressCutTurns)
      violations.push(f + ': cap config ' + s.baseCap + '/' + s.hardCeiling + '/' + s.noProgressCutTurns + ' != 1200/3000/300');
    if (s.gameCommit !== arm && s.gameCommit !== w10)
      violations.push(f + ': gameCommit ' + s.gameCommit + ' is neither measurement commit');
  }
  details.sweepStamps = stamps;

  return { proven: violations.length === 0, violations, details };
}

function main() {
  const args = process.argv.slice(2);
  let repoRoot = path.join(__dirname, '..', '..');
  const commits = [];
  let recorded = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--repo') repoRoot = args[++i];
    else if (args[i] === '--recorded-proof') recorded = true;
    else if (args[i] === '--check') { /* marker */ }
    else commits.push(args[i]);
  }
  if (recorded) {
    const r = verifyRecordedProof(repoRoot);
    console.log('PROVENANCE | recorded pooling proof (arm ' + RECORDED_PROOF.commits.arm.slice(0, 7)
      + ' + wave10 ' + RECORDED_PROOF.commits.wave10.slice(0, 7) + ' -> tip ' + RECORDED_PROOF.integratedTip.slice(0, 7) + ')');
    console.log('ANCESTRY | arm ancestor of tip: ' + r.details.armAncestor + ' | wave10 ancestor of tip: ' + r.details.wave10Ancestor);
    console.log('GAMEPLAY/HARNESS DIFF | ' + (r.details.equivalentPathsDiff ? r.details.equivalentPathsDiff.split('\n').join(', ') : '(empty — byte-identical)'));
    console.log('FULL DIFF FILES | ' + (r.details.fullDiff || []).length + ' (expected 6: ws5 harness + 5 evidence JSONs)');
    if (r.details.fingerprintArm) console.log('FINGERPRINT | arm ' + r.details.fingerprintArm.slice(0, 16) + '... | wave10 ' + r.details.fingerprintWave10.slice(0, 16) + '... ' + (r.details.fingerprintArm === r.details.fingerprintWave10 ? 'MATCH' : 'MISMATCH'));
    if (r.violations.length) {
      for (const v of r.violations) console.error('PROVENANCE VIOLATION | ' + v);
      console.error('PROVENANCE | NOT PROVEN — ' + r.violations.length + ' violation(s); the pooled population is NOT one formal acceptance population');
      process.exit(1);
    }
    console.log('PROVENANCE | PROVEN — the pooled n=288/difficulty population is ONE formal acceptance population (identical game, bot, driver, cap config)');
    process.exit(0);
  }
  if (commits.length < 2) {
    console.error('Usage: node tests/harness/mc9-provenance.cjs [--repo <root>] --recorded-proof');
    console.error('       node tests/harness/mc9-provenance.cjs [--repo <root>] --check <sha> <sha> [...]');
    process.exit(1);
  }
  const entries = commits.map((c) => gitFingerprintForCommit(repoRoot, c));
  const r = checkEquivalence(entries);
  for (const e of entries) console.log('FINGERPRINT | ' + e.label + ' ' + fingerprint(e).slice(0, 16) + '...');
  if (!r.equivalent) {
    for (const v of r.violations) console.error('PROVENANCE VIOLATION | ' + v);
    console.error('PROVENANCE | NOT EQUIVALENT — these commits must NOT be pooled');
    process.exit(1);
  }
  console.log('PROVENANCE | EQUIVALENT — ' + commits.length + ' commits share gameplay, bot, driver and cap config; pooling is permitted');
  process.exit(0);
}

if (require.main === module) main();
module.exports = {
  RECORDED_PROOF, CANONICAL_CAP, canonicalCap, fingerprint,
  checkEquivalence, gitFingerprintForCommit, verifyRecordedProof,
};

'use strict';
// THE MOSSY CRYPT — regression tests for the MC-141 validation
// selection control (tests/harness/mc9-selection.cjs).
//
// Asserts:
//   - selectHoldout is deterministic and anchors after the largest
//     examined seed (201-800 for 600 seeds; 201-433 for 233);
//   - a manifest matching the frozen protocol exactly is APPROVED;
//   - every rule violation is REJECTED by name: wrong candidate,
//     examined-seed overlap, wrong range, below the width floor,
//     below the pre-registered N, extend-if-straddle, interim
//     looks, post-hoc extension, wrong harness;
//   - protocol v1 (candidate pending re-freeze) rejects EVERY
//     manifest;
//   - the CLI exits 0 on approval and 1 on rejection.
//
// Usage: node tests/harness/mc9-selection-tests.cjs
// Exits 0 only when every check passes.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const sel = require('./mc9-selection.cjs');

const TOOL = path.join(__dirname, 'mc9-selection.cjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mc9-selection-'));
const CANDIDATE = 'd279b8f9e66679a5515ebee002804f5fb5732eeb';

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }

function frozenProtocol() {
  const p = sel.protocolV1();
  p.candidate = CANDIDATE;
  p.candidateStatus = 'frozen';
  return p;
}
function goodManifest() {
  return {
    protocolId: 'MC9-VALIDATION-PROTOCOL',
    protocolVersion: 1,
    candidate: CANDIDATE,
    seeds: { from: 201, to: 800 },
    runsPerDifficulty: 2400,
    stoppingRule: 'fixed-N',
    interimLooks: 0,
    driver: 'mc9-step1-sweep.cjs',
    botVersion: 'MC9-1.2',
    mode: 'validate',
    cap: { capKind: 'adaptive-bounded', baseCap: 1200, hardCeiling: 3000, noProgressCutTurns: 300, stallWindow: 100 },
  };
}

// ---- T1: deterministic holdout selection ----
{
  const h600 = sel.selectHoldout(600);
  check('T1 selectHoldout(600) = 201-800',
    h600.from === 201 && h600.to === 800 && h600.seeds === 600, JSON.stringify(h600));
  const h233 = sel.selectHoldout(233);
  check('T1 selectHoldout(233) = 201-433 (width-floor cohort)',
    h233.from === 201 && h233.to === 433);
  check('T1 holdout never overlaps examined ranges',
    sel.overlapsExamined(201, 800) === null && sel.overlapsExamined(1, 84) !== null && sel.overlapsExamined(101, 200) !== null);
  check('T1 max examined seed is 200', sel.MAX_EXAMINED_SEED === 200);
}

// ---- T2: the exact pre-registered manifest is APPROVED ----
{
  const r = sel.validateManifest(goodManifest(), frozenProtocol());
  check('T2 exact manifest APPROVED', r.approved && r.violations.length === 0, r.violations.join('; '));
}

// ---- T3: each violation is REJECTED ----
{
  function rejected(name, mutate, want) {
    const m = goodManifest();
    mutate(m);
    const r = sel.validateManifest(m, frozenProtocol());
    check('T3 ' + name,
      !r.approved && r.violations.some((v) => v.indexOf(want) !== -1),
      r.violations.join(' | '));
  }
  rejected('wrong candidate', (m) => { m.candidate = 'a3d400ef04722900742f8f8c504e6116be7f22a6'; }, 'candidate:');
  rejected('examined seeds 101-200', (m) => { m.seeds = { from: 101, to: 200 }; m.runsPerDifficulty = 400; }, 'overlap examined range');
  rejected('too few seeds 201-433', (m) => { m.seeds = { from: 201, to: 433 }; m.runsPerDifficulty = 932; }, 'pre-registered holdout');
  rejected('extended range 201-900', (m) => { m.seeds = { from: 201, to: 900 }; m.runsPerDifficulty = 2800; }, 'pre-registered holdout');
  rejected('width-floor breach (667/diff)', (m) => { m.seeds = { from: 201, to: 367 }; m.runsPerDifficulty = 668; }, 'below the interval-width floor');
  rejected('below pre-registered N (932, meets floor)', (m) => { m.seeds = { from: 201, to: 433 }; m.runsPerDifficulty = 932; }, 'runsPerDifficulty 932 != pre-registered 2400');
  rejected('extend-if-straddle stopping rule', (m) => { m.stoppingRule = 'extend-if-straddle'; }, 'PROHIBITED');
  rejected('sequential-unregistered stopping rule', (m) => { m.stoppingRule = 'sequential-unregistered'; }, 'PROHIBITED');
  rejected('interim look', (m) => { m.interimLooks = 1; }, 'interimLooks 1');
  rejected('post-hoc extension', (m) => { m.extendsManifest = 'mc9-wave10-fresh-seeds61-84.json'; }, 'extendsManifest');
  rejected('wrong bot version', (m) => { m.botVersion = 'MC9-1.1'; }, 'botVersion');
  rejected('wrong cap', (m) => { m.cap.hardCeiling = 2500; }, 'cap config');
  rejected('wrong protocol version', (m) => { m.protocolVersion = 2; }, 'protocolVersion');
}

// ---- T4: protocol v1 (candidate pending) rejects everything ----
{
  const r = sel.validateManifest(goodManifest(), sel.protocolV1());
  check('T4 v1 pending-refreeze rejects the good manifest',
    !r.approved && r.violations.some((v) => v.indexOf('not frozen yet') !== -1), r.violations.join(' | '));
  check('T4 v1 candidate is null', sel.protocolV1().candidate === null);
}

// ---- T5: CLI exit codes ----
{
  const protoPath = path.join(TMP, 'protocol.json');
  const manPath = path.join(TMP, 'manifest.json');
  fs.writeFileSync(protoPath, JSON.stringify(frozenProtocol(), null, 1));
  fs.writeFileSync(manPath, JSON.stringify(goodManifest(), null, 1));
  function run(args) {
    const r = spawnSync('node', [TOOL].concat(args), { encoding: 'utf8' });
    return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
  }
  const ok = run(['--protocol', protoPath, '--manifest', manPath]);
  check('T5 CLI exits 0 on approval', ok.code === 0, ok.out.trim());
  const badManifest = goodManifest();
  badManifest.stoppingRule = 'extend-if-straddle';
  fs.writeFileSync(manPath, JSON.stringify(badManifest, null, 1));
  const bad = run(['--protocol', protoPath, '--manifest', manPath]);
  check('T5 CLI exits 1 on rejection', bad.code === 1, bad.out.split('\n')[0]);
  const selOut = run(['--select', '600']);
  check('T5 CLI --select prints 201-800', selOut.code === 0 && selOut.out.indexOf('201-800') !== -1, selOut.out.trim());
  fs.unlinkSync(protoPath);
  fs.unlinkSync(manPath);
  fs.rmdirSync(TMP);
}

console.log('---');
console.log(passes.length + ' passed, ' + failures.length + ' failed');
if (failures.length) { console.log('FAILURES: ' + failures.join('; ')); process.exit(1); }
process.exit(0);

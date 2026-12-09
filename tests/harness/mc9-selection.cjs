'use strict';
// THE MOSSY CRYPT — MC9 validation-selection control (MC-141, §5).
//
// A confirmation sweep is only meaningful if its cohort, its size
// and its stopping rule were fixed BEFORE any of its results were
// seen. This module is the gate that enforces that: a sweep manifest
// is APPROVED only when it is exactly the pre-registered selection,
// and REJECTED otherwise. There is no "close enough".
//
// The rules it enforces (protocol MC9_VALIDATION_PROTOCOL.md):
//   1. HOLDOUT — the cohort is the next consecutive seeds after the
//      largest examined seed (200): 201-800. Every examined range
//      is in EXAMINED_RANGES; any overlap is rejected. Seeds 85-100
//      have no examination record, but they are NOT used: they are
//      too small (16 seeds) and the rule anchors at the maximum
//      examined seed, so there is no judgment call to argue about.
//   2. SIZE — runsPerDifficulty must equal the pre-registered N
//      (2,400) AND clear the width floor (932). The floor is the
//      interval-width calculation (protocol §4): 932/difficulty is
//      the smallest N that can confirm at all; the pre-registered
//      2,400 is the smallest N that confirms with 80% power.
//      Anything below the floor is rejected outright; anything
//      between the floor and the pre-registered N is rejected as
//      "not the pre-registered selection".
//   3. STOPPING RULE — exactly 'fixed-N': one preplanned sample,
//      one look, no interim analysis, no extension. The Wave 9
//      pattern ("extend the validation if the CI straddles") is
//      explicitly prohibited: an interim look or an extension
//      invalidates the 95% coverage the verdict claims. A manifest
//      with stoppingRule 'extend-if-straddle', with interimLooks >
//      0, or with extendsManifest set is rejected by name.
//   4. CANDIDATE — the manifest's candidate must equal the
//      protocol's frozen candidate. While the protocol's candidate
//      is null (pending the MC-129/130 re-freeze), EVERY manifest
//      is rejected: no confirmation sweep may be selected yet.
//   5. HARNESS — driver, bot version, mode and cap config must
//      equal the frozen harness exactly.
//
// A rejection names every violated rule, so a manifest can be
// corrected and re-submitted — but a corrected manifest is a NEW
// selection, and if the sweep has already started, no correction
// is possible: the selection is frozen at first run.
//
// Harness-only; no game code is touched.
//
// Usage (library): const sel = require('./mc9-selection.cjs');
//   sel.selectHoldout(600);
//   sel.validateManifest(manifest, protocol);
// Usage (CLI):
//   node tests/harness/mc9-selection.cjs --select 600
//   node tests/harness/mc9-selection.cjs --protocol <protocol.json> --manifest <manifest.json>
const fs = require('fs');

const PROTOCOL_ID = 'MC9-VALIDATION-PROTOCOL';
const PROTOCOL_VERSION = 1;

// Every seed range examined by any balance sweep or diagnostic, per
// the mission record (task brief + MC9_BALANCE_EVIDENCE.md §3, §7 +
// the step1 sweeps on 1-42). Union: 1-84 and 101-200.
const EXAMINED_RANGES = [
  { from: 1, to: 84, note: 'step1 sweeps 1-42 (v1.1/v1.2) + Alt1/Wave 10 arms 13-24, 25-36, 37-60, 61-84' },
  { from: 101, to: 200, note: 'promotion validation sweep, 1,200 runs, bot v1.2 (MC9_BALANCE_EVIDENCE.md §3)' },
];
const MAX_EXAMINED_SEED = 200;

// The pre-registered confirmation selection (protocol §3-§4).
const REQUIRED = {
  runsPerDifficulty: 2400,
  seeds: 600,
  holdoutFrom: MAX_EXAMINED_SEED + 1, // 201
  holdoutTo: MAX_EXAMINED_SEED + 600, // 800
};
// The interval-width floor (protocol §4): below this N confirmation
// is impossible even if the future rate equals the current estimate.
const WIDTH_FLOOR = { runsPerDifficulty: 932, seeds: 233 };

const FROZEN_HARNESS = {
  driver: 'mc9-step1-sweep.cjs',
  botVersion: 'MC9-1.2',
  mode: 'validate',
  cap: { capKind: 'adaptive-bounded', baseCap: 1200, hardCeiling: 3000, noProgressCutTurns: 300, stallWindow: 100 },
};

const SHA40 = /^[0-9a-f]{40}$/;
const ALLOWED_STOPPING_RULES = ['fixed-N'];
const PROHIBITED_STOPPING_RULES = ['extend-if-straddle', 'extend-if-not-confirmed', 'sequential-unregistered', 'peek-and-extend'];

// Deterministic holdout selection: the next `count` consecutive
// seeds after the largest examined seed. No randomness, no choice.
function selectHoldout(count) {
  if (!Number.isInteger(count) || count <= 0)
    throw new Error('selectHoldout: count must be a positive integer (got ' + count + ')');
  return { from: MAX_EXAMINED_SEED + 1, to: MAX_EXAMINED_SEED + count, seeds: count };
}

function overlapsExamined(from, to) {
  for (const r of EXAMINED_RANGES)
    if (from <= r.to && to >= r.from) return r;
  return null;
}

// The protocol v1 object as documented: candidate PENDING the
// MC-129/130 behavior-neutral re-freeze. Any manifest validated
// against v1 must be rejected (rule 4).
function protocolV1() {
  return {
    id: PROTOCOL_ID,
    version: PROTOCOL_VERSION,
    candidate: null,
    candidateStatus: 'pending-refreeze-after-MC-129-130',
    requiredRunsPerDifficulty: REQUIRED.runsPerDifficulty,
    requiredSeeds: REQUIRED.seeds,
    holdoutFrom: REQUIRED.holdoutFrom,
    holdoutTo: REQUIRED.holdoutTo,
    harness: JSON.parse(JSON.stringify(FROZEN_HARNESS)),
  };
}

// Validate a sweep manifest against a protocol object. Returns
// { approved, violations[] }. All rules are checked (no fail-fast)
// so a rejected manifest lists everything that must change.
function validateManifest(manifest, protocol) {
  const violations = [];
  const m = manifest || {};
  const p = protocol || {};
  if (!m || typeof m !== 'object') return { approved: false, violations: ['manifest is not an object'] };

  // 0. Protocol binding.
  if (m.protocolId !== p.id || m.protocolId !== PROTOCOL_ID)
    violations.push('protocol binding: manifest.protocolId ' + m.protocolId + ' != ' + PROTOCOL_ID);
  if (m.protocolVersion !== p.version)
    violations.push('protocol binding: manifest.protocolVersion ' + m.protocolVersion + ' != protocol version ' + p.version);

  // 4. Candidate (checked early: nothing else matters without one).
  if (!p.candidate || !SHA40.test(p.candidate)) {
    violations.push('candidate: protocol candidate is not frozen yet (' + (p.candidateStatus || 'no candidateStatus') + ') — no confirmation sweep may be selected until the candidate is re-frozen after MC-129/130');
  } else if (m.candidate !== p.candidate) {
    violations.push('candidate: manifest candidate ' + m.candidate + ' != frozen protocol candidate ' + p.candidate);
  }

  // 1. Holdout range: exactly the pre-registered range, and disjoint
  // from every examined range.
  const from = m.seeds && m.seeds.from;
  const to = m.seeds && m.seeds.to;
  if (!Number.isInteger(from) || !Number.isInteger(to) || to < from) {
    violations.push('holdout: manifest.seeds must be a contiguous {from, to} range');
  } else {
    if (from !== p.holdoutFrom || to !== p.holdoutTo)
      violations.push('holdout: manifest seeds ' + from + '-' + to + ' != pre-registered holdout ' + p.holdoutFrom + '-' + p.holdoutTo + ' — any other range needs a protocol amendment (new version), not a manifest edit');
    const overlap = overlapsExamined(from, to);
    if (overlap)
      violations.push('holdout: seeds ' + from + '-' + to + ' overlap examined range ' + overlap.from + '-' + overlap.to + ' (' + overlap.note + ') — examined seeds are NOT untouched holdouts');
    if ((to - from + 1) !== p.requiredSeeds)
      violations.push('holdout: seed count ' + (to - from + 1) + ' != pre-registered ' + p.requiredSeeds);
  }

  // 2. Size: the pre-registered N, above the width floor.
  if (m.runsPerDifficulty !== p.requiredRunsPerDifficulty)
    violations.push('size: runsPerDifficulty ' + m.runsPerDifficulty + ' != pre-registered ' + p.requiredRunsPerDifficulty);
  if (typeof m.runsPerDifficulty === 'number' && m.runsPerDifficulty < WIDTH_FLOOR.runsPerDifficulty)
    violations.push('size: runsPerDifficulty ' + m.runsPerDifficulty + ' is below the interval-width floor ' + WIDTH_FLOOR.runsPerDifficulty + '/difficulty — confirmation is impossible at that N (protocol §4)');
  if (Number.isInteger(from) && Number.isInteger(to) && typeof m.runsPerDifficulty === 'number'
    && m.runsPerDifficulty !== (to - from + 1) * 4)
    violations.push('size: runsPerDifficulty ' + m.runsPerDifficulty + ' != seeds x 4 classes (' + ((to - from + 1) * 4) + ')');

  // 3. Stopping rule: fixed-N only; interim looks and extensions
  // are prohibited by name.
  if (ALLOWED_STOPPING_RULES.indexOf(m.stoppingRule) === -1) {
    if (PROHIBITED_STOPPING_RULES.indexOf(m.stoppingRule) !== -1)
      violations.push('stopping rule: ' + m.stoppingRule + ' is PROHIBITED — an interim look or a post-hoc extension invalidates the 95% coverage the verdict claims (protocol §9; the Wave 9 extend-if-straddles pattern)');
    else
      violations.push('stopping rule: ' + m.stoppingRule + ' is not a pre-registered rule (only fixed-N is registered)');
  }
  if (typeof m.interimLooks === 'number' && m.interimLooks !== 0)
    violations.push('stopping rule: interimLooks ' + m.interimLooks + ' != 0 — the fixed-N design permits no interim analysis');
  if (m.interimAnalysis === true)
    violations.push('stopping rule: interimAnalysis is set — the fixed-N design permits no interim analysis');
  if (m.extendsManifest !== undefined && m.extendsManifest !== null)
    violations.push('stopping rule: extendsManifest is set (' + m.extendsManifest + ') — post-hoc extension of a prior sweep is prohibited; a new attempt needs a new pre-registration and a new untouched holdout');

  // 5. Frozen harness.
  const h = p.harness || FROZEN_HARNESS;
  if (m.driver !== h.driver) violations.push('harness: driver ' + m.driver + ' != frozen ' + h.driver);
  if (m.botVersion !== h.botVersion) violations.push('harness: botVersion ' + m.botVersion + ' != frozen ' + h.botVersion);
  if (m.mode !== h.mode) violations.push('harness: mode ' + m.mode + ' != frozen ' + h.mode);
  const cap = m.cap || {};
  const hc = h.cap || {};
  if (cap.capKind !== hc.capKind || cap.baseCap !== hc.baseCap || cap.hardCeiling !== hc.hardCeiling
    || cap.noProgressCutTurns !== hc.noProgressCutTurns || cap.stallWindow !== hc.stallWindow)
    violations.push('harness: cap config ' + JSON.stringify(cap) + ' != frozen ' + JSON.stringify(hc));

  return { approved: violations.length === 0, violations };
}

function main() {
  const args = process.argv.slice(2);
  let protocolPath = null, manifestPath = null, selectCount = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--protocol') protocolPath = args[++i];
    else if (args[i] === '--manifest') manifestPath = args[++i];
    else if (args[i] === '--select') selectCount = parseInt(args[++i], 10);
  }
  if (selectCount !== null && !Number.isNaN(selectCount)) {
    const h = selectHoldout(selectCount);
    console.log('SELECTION | holdout seeds ' + h.from + '-' + h.to + ' (' + h.seeds + ' seeds, '
      + (h.seeds * 4) + ' runs/difficulty, ' + (h.seeds * 12) + ' runs total) — the next ' + h.seeds
      + ' consecutive seeds after the largest examined seed (' + MAX_EXAMINED_SEED + ')');
    process.exit(0);
  }
  if (!protocolPath || !manifestPath) {
    console.error('Usage: node tests/harness/mc9-selection.cjs --select <seed-count>');
    console.error('       node tests/harness/mc9-selection.cjs --protocol <protocol.json> --manifest <manifest.json>');
    process.exit(1);
  }
  let protocol, manifest;
  try {
    protocol = JSON.parse(fs.readFileSync(protocolPath, 'utf8'));
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    console.error('SELECTION INPUT ERROR | ' + e.message);
    process.exit(1);
  }
  const r = validateManifest(manifest, protocol);
  if (!r.approved) {
    for (const v of r.violations) console.error('SELECTION REJECTED | ' + v);
    console.error('SELECTION | REJECTED — ' + r.violations.length + ' violation(s); this sweep must NOT run');
    process.exit(1);
  }
  console.log('SELECTION | APPROVED — manifest matches the pre-registered protocol ' + PROTOCOL_ID + ' v' + protocol.version
    + ': candidate ' + manifest.candidate.slice(0, 7) + ', seeds ' + manifest.seeds.from + '-' + manifest.seeds.to
    + ', ' + manifest.runsPerDifficulty + ' runs/difficulty, stopping rule ' + manifest.stoppingRule);
  process.exit(0);
}

if (require.main === module) main();
module.exports = {
  PROTOCOL_ID, PROTOCOL_VERSION, EXAMINED_RANGES, MAX_EXAMINED_SEED,
  REQUIRED, WIDTH_FLOOR, FROZEN_HARNESS, ALLOWED_STOPPING_RULES,
  selectHoldout, overlapsExamined, protocolV1, validateManifest,
};

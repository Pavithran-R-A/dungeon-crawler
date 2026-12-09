'use strict';
// THE MOSSY CRYPT — MC9 full-tuple coverage checker (MC-140).
//
// MC-089 (mc9-band-check.cjs) enforces coverage FLOORS: >=100
// attempts per difficulty, >=20 seeds, >=10 attempts per class per
// difficulty. Floors accept a sweep that is missing a cell, that
// double-counts a cohort, or that mixes measurement versions — all
// of which corrupt a pooled verdict silently. This module is the
// strict gate for confirmation sweeps: it verifies the COMPLETE
// expected unique tuple
//
//   (candidate, driver, botVersion, cap config, mode,
//    difficulty, class, seed)
//
// and rejects:
//   - MISSING cells: an expected tuple with no record;
//   - DUPLICATES: the same tuple twice. (Real case: pooling all
//     five Wave 10 / Alt1 JSONs double-counts seeds 13-24 — the
//     integrated reproduction is 144 records identical to the arm
//     set. A naive pool would count 1,008 records as 1,008
//     independent runs; the acceptance population is 864.)
//   - UNEXPECTED cells: a record outside the expected set (a seed
//     outside the pre-registered range, an extra class) — scope
//     creep must be declared, never silent;
//   - UNSUPPORTED configs: an unknown difficulty / class / outcome
//     value that cannot be keyed into the tuple at all;
//   - INCOMPATIBLE measurement versions: a record whose candidate,
//     bot version, driver, mode or cap config differs from the
//     expected measurement version. A v1.1 record in a v1.2 sweep,
//     or a 600-cap record in an adaptive-cap sweep, is rejected,
//     not averaged in.
//
// The checker adjudicates already-written sweep JSONs; it does not
// run sweeps. Record-level fields come from each record; file-level
// fields (driver stamp, capKind, stallWindow) come from the file's
// top level / summary and must agree with every record's cap triple.
//
// Harness-only; no game code is touched.
//
// Usage (library): const cov = require('./mc9-coverage.cjs');
//   cov.checkFullCoverage(data, spec);
// Usage (CLI):
//   node tests/harness/mc9-coverage.cjs --spec <spec.json> <sweep.json...>
//   spec: { candidate, driver, botVersion, mode,
//           cap: { capKind, baseCap, hardCeiling, noProgressCutTurns, stallWindow },
//           seeds: { from, to } | [ ... ], classes?, difficulties? }
const fs = require('fs');
const measure = require('./mc9-measure.cjs');

const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const OUTCOMES = ['won', 'dead', 'stalled'];
const SHA40 = /^[0-9a-f]{40}$/;

function seedList(spec) {
  if (Array.isArray(spec.seeds)) return spec.seeds.slice();
  if (spec.seeds && typeof spec.seeds.from === 'number' && typeof spec.seeds.to === 'number') {
    const out = [];
    for (let s = spec.seeds.from; s <= spec.seeds.to; s++) out.push(s);
    return out;
  }
  throw new Error('coverage spec: seeds must be an array or {from, to}');
}

// The full expected tuple key. File-level fields (driver, capKind,
// stallWindow) are passed in; record-level fields come from r.
function tupleKey(r, fileFields) {
  return [
    r.gameCommit, fileFields.driver, r.botVersion,
    fileFields.capKind, r.baseCap, r.hardCeiling, r.noProgressCutTurns,
    fileFields.stallWindow, r.mode, r.difficulty, r.class, r.seed,
  ].join('|');
}

function expectedKeySet(spec) {
  const seeds = seedList(spec);
  const classes = spec.classes || CLASSES;
  const diffs = spec.difficulties || measure.DIFFS;
  const set = new Set();
  const cap = spec.cap || {};
  for (const diff of diffs)
    for (const cls of classes)
      for (const seed of seeds)
        set.add([
          spec.candidate, spec.driver, spec.botVersion,
          cap.capKind, cap.baseCap, cap.hardCeiling, cap.noProgressCutTurns,
          cap.stallWindow, spec.mode, diff, cls, seed,
        ].join('|'));
  return { set, seeds, classes, diffs };
}

// Adjudicate one parsed sweep JSON against the expected spec.
// Returns { pass, violations[], stats }.
function checkFullCoverage(data, spec) {
  const violations = [];
  const { set: expected, seeds, classes, diffs } = expectedKeySet(spec);
  const stats = {
    expectedCells: expected.size,
    records: 0, seen: 0,
    missing: [], duplicates: [], unexpected: [], incompatible: [], unsupported: [],
  };
  if (!data || typeof data !== 'object') return { pass: false, violations: ['coverage: sweep data is not an object'], stats };
  const results = data.results;
  if (!Array.isArray(results) || !results.length)
    return { pass: false, violations: ['coverage: no per-attempt results to adjudicate (summary-only files cannot pass the full-tuple check)'], stats };

  // File-level measurement version (driver stamp, capKind, stallWindow).
  const fileFields = {
    driver: data.driver || null,
    capKind: (data.summary && data.summary.capKind) || null,
    stallWindow: (data.summary && typeof data.summary.stallWindow === 'number') ? data.summary.stallWindow : null,
  };
  const cap = spec.cap || {};
  if (fileFields.driver !== spec.driver)
    violations.push('incompatible measurement version: file driver stamp ' + fileFields.driver + ' != expected ' + spec.driver);
  if (fileFields.capKind !== cap.capKind)
    violations.push('incompatible measurement version: file capKind ' + fileFields.capKind + ' != expected ' + cap.capKind);
  if (fileFields.stallWindow !== cap.stallWindow)
    violations.push('incompatible measurement version: file stallWindow ' + fileFields.stallWindow + ' != expected ' + cap.stallWindow);

  const seen = new Set();
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    stats.records++;
    if (!r || typeof r !== 'object') { stats.unsupported.push('record[' + i + '] is not an object'); continue; }
    // Unsupported configs: values outside the supported vocabularies.
    if (measure.DIFFS.indexOf(r.difficulty) === -1) {
      stats.unsupported.push('record[' + i + '] unsupported difficulty ' + JSON.stringify(r.difficulty));
      continue;
    }
    if (CLASSES.indexOf(r.class) === -1) {
      stats.unsupported.push('record[' + i + '] unsupported class ' + JSON.stringify(r.class));
      continue;
    }
    if (OUTCOMES.indexOf(r.outcome) === -1) {
      stats.unsupported.push('record[' + i + '] unsupported outcome ' + JSON.stringify(r.outcome));
      continue;
    }
    // Incompatible measurement version (record-level fields).
    const mismatches = [];
    if (r.gameCommit !== spec.candidate) mismatches.push('gameCommit ' + r.gameCommit + ' != ' + spec.candidate);
    if (r.botVersion !== spec.botVersion) mismatches.push('botVersion ' + r.botVersion + ' != ' + spec.botVersion);
    if (r.mode !== spec.mode) mismatches.push('mode ' + r.mode + ' != ' + spec.mode);
    if (r.baseCap !== cap.baseCap) mismatches.push('baseCap ' + r.baseCap + ' != ' + cap.baseCap);
    if (r.hardCeiling !== cap.hardCeiling) mismatches.push('hardCeiling ' + r.hardCeiling + ' != ' + cap.hardCeiling);
    if (r.noProgressCutTurns !== cap.noProgressCutTurns) mismatches.push('noProgressCutTurns ' + r.noProgressCutTurns + ' != ' + cap.noProgressCutTurns);
    if (mismatches.length) {
      stats.incompatible.push('record[' + i + '] ' + r.difficulty + '/' + r.class + '/seed ' + r.seed + ': ' + mismatches.join('; '));
      continue;
    }
    const key = tupleKey(r, fileFields);
    if (seen.has(key)) { stats.duplicates.push(key); continue; }
    seen.add(key);
    if (!expected.has(key)) { stats.unexpected.push(key); continue; }
    stats.seen++;
  }
  for (const key of expected) if (!seen.has(key)) stats.missing.push(key);

  if (stats.missing.length)
    violations.push('coverage: ' + stats.missing.length + ' expected cell(s) missing (e.g. ' + stats.missing.slice(0, 3).join(' ; ') + (stats.missing.length > 3 ? ' ...' : '') + ')');
  if (stats.duplicates.length)
    violations.push('coverage: ' + stats.duplicates.length + ' duplicate record(s) for the same tuple (e.g. ' + stats.duplicates.slice(0, 3).join(' ; ') + (stats.duplicates.length > 3 ? ' ...' : '') + ') — duplicates must be rejected, never double-counted');
  if (stats.unexpected.length)
    violations.push('coverage: ' + stats.unexpected.length + ' unexpected record(s) outside the expected set (e.g. ' + stats.unexpected.slice(0, 3).join(' ; ') + (stats.unexpected.length > 3 ? ' ...' : '') + ') — scope creep must be declared, never silent');
  if (stats.incompatible.length)
    violations.push('incompatible measurement version: ' + stats.incompatible.length + ' record(s) (e.g. ' + stats.incompatible.slice(0, 3).join(' ; ') + (stats.incompatible.length > 3 ? ' ...' : '') + ')');
  if (stats.unsupported.length)
    violations.push('unsupported config: ' + stats.unsupported.length + ' record(s) (e.g. ' + stats.unsupported.slice(0, 3).join(' ; ') + (stats.unsupported.length > 3 ? ' ...' : '') + ')');
  return { pass: violations.length === 0, violations, stats };
}

function main() {
  const args = process.argv.slice(2);
  let specPath = null;
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--spec') specPath = args[++i];
    else if (args[i].indexOf('--spec=') === 0) specPath = args[i].slice('--spec='.length);
    else files.push(args[i]);
  }
  if (!specPath || !files.length) {
    console.error('Usage: node tests/harness/mc9-coverage.cjs --spec <spec.json> <sweep.json...>');
    process.exit(1);
  }
  let spec;
  try {
    spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  } catch (e) {
    console.error('COVERAGE INPUT ERROR | cannot read spec ' + specPath + ': ' + e.message);
    process.exit(1);
  }
  let ok = true;
  for (const file of files) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      console.error('COVERAGE INPUT ERROR | ' + file + ' | ' + e.message);
      process.exit(1);
    }
    const r = checkFullCoverage(data, spec);
    console.log('COVERAGE | ' + file + ' | expected ' + r.stats.expectedCells + ' cells, ' + r.stats.records + ' records, ' + r.stats.seen + ' expected cells seen'
      + ' | missing ' + r.stats.missing.length + ' | duplicates ' + r.stats.duplicates.length
      + ' | unexpected ' + r.stats.unexpected.length + ' | incompatible ' + r.stats.incompatible.length
      + ' | unsupported ' + r.stats.unsupported.length);
    if (!r.pass) {
      for (const v of r.violations) console.error('COVERAGE VIOLATION | ' + file + ' | ' + v);
      ok = false;
    } else {
      console.log('COVERAGE | PASS — the complete expected unique tuple is present exactly once, on one measurement version');
    }
  }
  process.exit(ok ? 0 : 1);
}

if (require.main === module) main();
module.exports = { CLASSES, OUTCOMES, seedList, tupleKey, expectedKeySet, checkFullCoverage };

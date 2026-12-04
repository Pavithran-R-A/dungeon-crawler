'use strict';
// Shared game-script loader for the vm harnesses (Phase 2).
//
// The game code now lives in src/ modules, loaded in the order listed in
// src/load-order.json. This loader concatenates them (with per-file
// markers) into the single script string the harnesses run in the vm
// sandbox — the same shared global scope the old inline <script> had, so
// every probe global (RNG, dispatchAction, genFloor, stepToward, ...)
// resolves identically. The first module's "use strict" directive sits
// at the top of the concatenated script, so the whole script stays
// strict, exactly like the original inline block.
//
// gameHtml() still reads app/index.html for the markup checks
// (overlay ids, button labels, CSS) — those never moved.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function loadOrder() {
  const p = path.join(ROOT, 'src', 'load-order.json');
  return JSON.parse(fs.readFileSync(p, 'utf8')).modules;
}

function gameScript() {
  return loadOrder().map((rel) => {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    return '\n// ---- ' + rel + ' ----\n' + src;
  }).join('\n');
}

function gameHtml() {
  return fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
}

module.exports = { loadOrder, gameScript, gameHtml };

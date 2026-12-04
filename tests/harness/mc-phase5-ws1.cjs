#!/usr/bin/env node
/* tests/harness/mc-phase5-ws1.cjs
 * WS-1 (Phase 5 design) harness. Asserts:
 *   (a) PHASE5-DESIGN.md lists every sprite id in the §3 catalog.
 *   (b) ART-ASSET-MANIFEST.md records the provenance phrase for
 *       every sprite id (per-sprite provenance, not a blanket line).
 *   (c) No emoji codepoints in the three WS-1 files.
 * Run from the repo root: node tests/harness/mc-phase5-ws1.cjs
 * Exit 0 only if ALL checks pass.
 */
"use strict";
var fs = require("fs");
var path = require("path");

var ROOT = path.resolve(__dirname, "..", "..");
var DESIGN = path.join(ROOT, "docs", "release", "PHASE5-DESIGN.md");
var MANIFEST = path.join(ROOT, "docs", "release", "ART-ASSET-MANIFEST.md");
var PATCHES = path.join(ROOT, "docs", "release", "PHASE5-PATCHES-ws1.md");

// The 58-id catalog from PHASE5-DESIGN.md §3. Keep in sync with the doc.
var IDS = [
  // players (4)
  "player-knight", "player-rogue", "player-acolyte", "player-ranger",
  // enemies (20)
  "enemy-skeleton", "enemy-bat", "enemy-slime", "enemy-king",
  "enemy-archer", "enemy-charger", "enemy-broodslime", "enemy-mite",
  "enemy-acolyte", "enemy-molefiend", "enemy-wisp", "enemy-aegis",
  "enemy-rat", "enemy-wraith", "enemy-ogre", "enemy-thief",
  "enemy-cultist", "enemy-sporefiend", "enemy-guardian", "enemy-imp",
  // bosses (4; king uses enemy-king at boss size)
  "boss-duchess", "boss-matriarch", "boss-sporemother", "boss-sovereign",
  // tiles (10)
  "tile-floor-mossy", "tile-wall-mossy",
  "tile-floor-flooded", "tile-wall-flooded",
  "tile-floor-ember", "tile-wall-ember",
  "tile-floor-fungal", "tile-wall-fungal",
  "tile-floor-bone", "tile-wall-bone",
  // props (8)
  "prop-stairs", "prop-torch", "prop-fountain",
  "prop-shrine-ember", "prop-shrine-blood", "prop-shrine-nameless",
  "prop-merchant", "prop-vault",
  // items (8)
  "item-gold", "item-potion", "item-bomb", "item-bandage",
  "item-smoke", "item-relic", "item-relic-unidentified", "item-weapon",
  // traps (3)
  "trap-spike", "trap-poison", "trap-dart",
  // effects (1)
  "fx-elite-star"
];
var PROVENANCE = "Original - drawn in code, no third-party source";

// Emoji / pictograph ranges: emoticons, symbols, pictographs,
// dingbats, transport, flags, variation selector, ZWJ.
var EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}\u{2300}-\u{23FF}\u{2190}-\u{21FF}\u{2C00}-\u{2C5F}]/u;

var failures = [];
function check(name, ok, detail) {
  console.log((ok ? "PASS" : "FAIL") + "  " + name + (detail ? "  (" + detail + ")" : ""));
  if (!ok) failures.push(name);
}

function read(p) {
  if (!fs.existsSync(p)) { failures.push("missing file: " + p); return ""; }
  return fs.readFileSync(p, "utf8");
}

var design = read(DESIGN);
var manifest = read(MANIFEST);
var patches = read(PATCHES);

// (a) design doc lists every catalog id
var missingDesign = IDS.filter(function (id) { return design.indexOf(id) === -1; });
check("(a) design doc lists all 58 catalog ids", missingDesign.length === 0,
  IDS.length + " ids, missing: " + (missingDesign.join(", ") || "none"));

// (a2) design doc states the catalog total
check("(a2) design doc states 58-id total", design.indexOf("58 sprite ids") !== -1);

// (a3) design doc ratifies the API contract names
["SPRITES", "registerSprite", "drawSprite", "spriteExists"].forEach(function (name) {
  check("(a3) design doc ratifies API name " + name, design.indexOf(name) !== -1);
});

// (b) manifest records provenance for every sprite id (same line)
var missingProv = IDS.filter(function (id) {
  var lines = manifest.split("\n");
  return !lines.some(function (ln) {
    return ln.indexOf(id) !== -1 && ln.indexOf(PROVENANCE) !== -1;
  });
});
check("(b) manifest records provenance for all 58 sprite ids", missingProv.length === 0,
  IDS.length + " ids, missing provenance: " + (missingProv.join(", ") || "none"));

// (b2) manifest records the sprite registry module
check("(b2) manifest records sprites.js module",
  manifest.indexOf("src/presentation/sprites.js") !== -1 &&
  manifest.indexOf(PROVENANCE) !== -1);

// (c) no emoji codepoints in the three WS-1 files
[[DESIGN, design], [MANIFEST, manifest], [PATCHES, patches]].forEach(function (pair) {
  var file = pair[0], text = pair[1];
  var m = text.match(EMOJI_RE);
  check("(c) no emoji in " + path.relative(ROOT, file),
    !m, m ? "first match U+" + m[0].codePointAt(0).toString(16).toUpperCase() : "clean");
});

console.log("----");
if (failures.length) {
  console.log("RESULT: FAIL (" + failures.length + " failing check(s))");
  process.exit(1);
}
console.log("RESULT: PASS (all checks passed, " + IDS.length + " sprite ids)");
process.exit(0);

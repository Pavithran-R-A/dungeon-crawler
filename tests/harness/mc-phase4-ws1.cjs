'use strict';
// THE MOSSY CRYPT — Phase 4 WS-1 harness (Death recap + competence feedback).
//
// Proves, against the game script with the WS-1 patch spec applied to a
// scratch copy (no shared file is edited by this harness) + the new
// src/progression/recap.js appended explicitly (it is not in
// load-order.json yet):
//   A. The recap module API exists; every death cause has a label + tip;
//      tips explain, never blame.
//   B. Every PHASE4-PATCHES-ws1.md anchor occurs exactly once in its file
//      and the patched script still parses; recap.js parses standalone.
//   C. The new runStats fields are zeroed on a new run (both definitions:
//      newRunStats() and the serialization.js fallback literal).
//   D. damageDealt is exact under seeded play (main target + pierce,
//      matched against the floating damage numbers shown).
//   E. enemyDamagePlayer: damageTaken is exact; dodges are counted only
//      on a real dodge; lastDamageSource records enemy/boss identity.
//   F. triggerTrap: all three trap kinds record damageTaken + a trap
//      damage source with the right display name.
//   G. drinkPotion: overheal is exact (14 when 2 HP short of full,
//      0 when the full potion takes effect).
//   H. Exploder blast death: hero slain by the blast gets cause
//      "exploder" with the wisp as killer and damageTaken +4.
//   I. Every death cause produces a correct recap through the real
//      loseGame path (combat, trap, exploder, boss) + shrine and
//      unknown causes via a seeded lastDamageSource; build summary
//      (class / weapon / relics), floor, biome and turns are exact.
//   J. buildCompetenceLine strings are exact for known stat sets.
//   K. personalBestsLine reads bestFloor + max single-run kills from
//      existing meta (no schema change); empty meta reads 0 / 0.
//   L. showEnd integration: death shows the recap + competence +
//      personal-bests lines; a win shows competence + bests and an
//      empty recap line.
//   M. Determinism: same seed + same actions = identical state,
//      including the new tracking fields.
//   N. Unpatched baseline still boots and plays (no regression; the
//      recap module is absent there and the game does not need it).
//
// Usage: node tests/harness/mc-phase4-ws1.cjs
// Exits 0 only if every check passes; prints PASS/FAIL counts.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');

// ============ Build the patched script ============
// New module inserted after src/core/serialization.js, exactly as patch
// spec §0a requires the coordinator to register it (NOT yet in
// load-order.json).
function readRel(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
const recapSrc = readRel('src/progression/recap.js');
const order = loadOrder();
const patchedOrder = [...order];
patchedOrder.splice(order.indexOf('src/core/serialization.js') + 1, 0,
  'src/progression/recap.js');

// ============ Patch table — anchors + replacements verbatim from
// docs/release/PHASE4-PATCHES-ws1.md. marker = a string the replacement
// must introduce in that file's patched source. ============
const PATCHES = [
  { file: 'src/core/achievements.js', marker: 'lastDamageSource:null,\n    classWins',
    anchor: '    turns:0, classId:"knight", difficultyId:"wanderer", seed:0,\n    nightmareWins:0,\n    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 }',
    replacement: '    turns:0, classId:"knight", difficultyId:"wanderer", seed:0,\n    nightmareWins:0,\n    damageDealt:0, damageTaken:0, dodges:0, overheal:0,\n    lastDamageSource:null,\n    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 }' },
  { file: 'src/core/serialization.js', marker: 'damageDealt:0, damageTaken:0, dodges:0, overheal:0,',
    anchor: '    seed:0, nightmareWins:0,\n    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 } };',
    replacement: '    seed:0, nightmareWins:0,\n    damageDealt:0, damageTaken:0, dodges:0, overheal:0,\n    lastDamageSource:null,\n    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 } };' },
  { file: 'src/combat/combat.js', marker: 'bumpStat("damageDealt", dmg)',
    anchor: '  e.hp -= dmg; e.flash = 1;\n  addFloat(e.x, e.y, "-"+dmg + (isCrit ? "!" : ""), "#ffd166");',
    replacement: '  e.hp -= dmg; e.flash = 1;\n  addFloat(e.x, e.y, "-"+dmg + (isCrit ? "!" : ""), "#ffd166");\n  // Phase 4 WS-1: total damage dealt (matches the float shown). Counts\n  // the post-armor, post-crit damage actually applied, including\n  // overkill — the same number the player sees.\n  if(typeof bumpStat === "function") bumpStat("damageDealt", dmg);' },
  { file: 'src/combat/combat.js', marker: 'bumpStat("damageDealt", pdmg)',
    anchor: '        var pdmg = Math.max(1, Math.floor(dmg/2));\n        pe.hp -= pdmg; pe.flash = 1;',
    replacement: '        var pdmg = Math.max(1, Math.floor(dmg/2));\n        pe.hp -= pdmg; pe.flash = 1;\n        // Phase 4 WS-1: pierce damage is damage dealt too.\n        if(typeof bumpStat === "function") bumpStat("damageDealt", pdmg);' },
  { file: 'src/combat/combat.js', marker: 'function enemyDamagePlayer(e, dmg, label, sourceKind)',
    anchor: 'function enemyDamagePlayer(e, dmg, label){',
    replacement: '// Phase 4 WS-1: optional 4th arg sourceKind — "enemy" (default) or\n// "blast" (exploder death blast, passed by onEnemyDeath). It decides\n// the death cause the recap reports; it never changes the damage.\nfunction enemyDamagePlayer(e, dmg, label, sourceKind){' },
  { file: 'src/combat/combat.js', marker: 'bumpStat("dodges", 1)',
    anchor: '  if(dodgeChance > 0 && RNG.next() < dodgeChance){\n    addFloat(player.x, player.y, "DODGED", "#b088d8");\n    logMsg("You dodge the " + e.name + "\'s attack!");\n    return;\n  }\n  player.hp -= dmg; player.flash = 1;',
    replacement: '  if(dodgeChance > 0 && RNG.next() < dodgeChance){\n    addFloat(player.x, player.y, "DODGED", "#b088d8");\n    logMsg("You dodge the " + e.name + "\'s attack!");\n    // Phase 4 WS-1: a dodged attack deals no damage and is not\n    // damage taken — it is a counted dodge.\n    if(typeof bumpStat === "function") bumpStat("dodges", 1);\n    return;\n  }\n  // Phase 4 WS-1: record who hit the player last, and how much damage\n  // the player has taken. Set BEFORE the lethal check so a killing\n  // blow is attributed to its source.\n  if(typeof runStats !== "undefined" && runStats){\n    runStats.lastDamageSource = { kind:(typeof sourceKind === "string" ? sourceKind : "enemy"),\n      name:(e && e.name) || "Unknown foe", type:(e && e.type) || "",\n      boss:!!(e && e.boss) };\n  }\n  if(typeof bumpStat === "function") bumpStat("damageTaken", dmg);\n  player.hp -= dmg; player.flash = 1;' },
  { file: 'src/combat/enemies.js', marker: 'explodes for 4!", "blast"',
    anchor: '      enemyDamagePlayer(e, 4, "💥 The " + e.name + " explodes for 4!");',
    replacement: '      // Phase 4 WS-1: the blast is its own damage source — the recap\n      // must say "explosion", not "combat".\n      enemyDamagePlayer(e, 4, "💥 The " + e.name + " explodes for 4!", "blast");' },
  { file: 'src/dungeon/features.js', marker: 'trapDisplayName(t.kind)',
    anchor: '  var dmg = trapDamage(t.kind);\n  player.hp -= dmg;',
    replacement: '  var dmg = trapDamage(t.kind);\n  // Phase 4 WS-1: record the trap as the last damage source, and count\n  // the damage taken. Set BEFORE the lethal check so a killing trap is\n  // attributed to the trap, not to an earlier enemy hit.\n  if(typeof runStats !== "undefined" && runStats){\n    runStats.lastDamageSource = { kind:"trap",\n      name:(typeof trapDisplayName === "function") ? trapDisplayName(t.kind) : "Trap",\n      type:"trap", boss:false };\n  }\n  if(typeof bumpStat === "function") bumpStat("damageTaken", dmg);\n  player.hp -= dmg;' },
  { file: 'src/core/turn-engine.js', marker: 'bumpStat("overheal", heal - healed)',
    anchor: '  var healed = Math.min(player.maxhp - player.hp, heal);\n  player.hp += healed;',
    replacement: '  var healed = Math.min(player.maxhp - player.hp, heal);\n  // Phase 4 WS-1: potion healing wasted to overheal (nominal heal minus\n  // HP actually restored). 0 when the full potion took effect.\n  if(typeof bumpStat === "function") bumpStat("overheal", heal - healed);\n  player.hp += healed;' },
  { file: 'src/presentation/interface.js', marker: 'deathRecapLine',
    anchor: '  document.getElementById("endScreen").classList.remove("hidden");',
    replacement: '  // Phase 4 WS-1: death recap + competence line + personal bests.\n  // Every line is guarded: pre-integration (no markup yet) each\n  // getElementById returns a stub/no-op, and a missing recap module\n  // never breaks the end screen. The recap line shows only on death;\n  // the competence and personal-bests lines show on death and on win.\n  var recapLine = document.getElementById("deathRecapLine");\n  if(recapLine){\n    if(!win && typeof buildDeathRecap === "function" && typeof deathRecapText === "function"){\n      recapLine.textContent = deathRecapText(buildDeathRecap());\n    } else {\n      recapLine.textContent = "";\n    }\n  }\n  var compLine = document.getElementById("competenceLine");\n  if(compLine && typeof buildCompetenceLine === "function"){\n    compLine.textContent = buildCompetenceLine();\n  }\n  var pbLine = document.getElementById("personalBestsLine");\n  if(pbLine && typeof personalBestsLine === "function"){\n    pbLine.textContent = personalBestsLine();\n  }\n  document.getElementById("endScreen").classList.remove("hidden");' },
];

const countOcc = (str, sub) => str.split(sub).length - 1;
const sources = {};
for (const rel of order) sources[rel] = readRel(rel);
sources['src/progression/recap.js'] = recapSrc;
for (const p of PATCHES) {
  const n = countOcc(sources[p.file], p.anchor);
  check('B anchor once in ' + p.file + ': ' + p.anchor.slice(0, 60).replace(/\n/g, '⏎'),
    n === 1, 'occurrences=' + n);
  if (n === 1) sources[p.file] = sources[p.file].replace(p.anchor, p.replacement);
}
for (const p of PATCHES) {
  check('B patch landed (' + p.file + '): ' + p.marker.slice(0, 50).replace(/\n/g, '⏎'),
    sources[p.file].includes(p.marker));
}
try {
  new Function(recapSrc);
  check('B syntax: src/progression/recap.js', true);
} catch (e) { check('B syntax: src/progression/recap.js', false, e.message); }
const patchedScript = patchedOrder.map((rel) =>
  '\n// ---- ' + rel + ' ----\n' + sources[rel]).join('\n');
try {
  new Function(patchedScript);
  check('B syntax: patched game script', true);
} catch (e) { check('B syntax: patched game script', false, e.message); }

// §0c / §0a spec-consistency: the HTML anchor and the load-order entry
// are the coordinator's to apply; the spec must name them exactly.
const specText = readRel('docs/release/PHASE4-PATCHES-ws1.md');
const html = gameHtml();
check('B HTML anchor present (runSummaryLine + newAchievementsLine + againBtn)',
  html.includes('id="runSummaryLine"') && html.includes('id="newAchievementsLine"')
  && html.includes('id="againBtn"'));
check('B spec §0c names the three new end-screen ids',
  specText.includes('id="deathRecapLine"') && specText.includes('id="competenceLine"')
  && specText.includes('id="personalBestsLine"'));
check('B spec §0a registers recap.js after serialization.js',
  specText.includes('"src/progression/recap.js"') && specText.includes('"src/core/serialization.js"'));
check('B recap.js is NOT in load-order.json yet (coordinator registers it)',
  !order.includes('src/progression/recap.js'));

// ============ vm boot (stub DOM/canvas/audio; cf. mc-phase3-integration) ============
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => ctxStub,
  };
  return el;
}
const gradStub = { addColorStop: () => {} };
const ctxStub = new Proxy({}, {
  get: (t, p) => {
    if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => gradStub;
    if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
    if (p === 'measureText') return () => ({ width: 10 });
    if (typeof p === 'string') return (...a) => undefined;
    return undefined;
  },
  set: () => true,
});
function boot(code, preSeed) {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'sumTurns',
    'runSummaryLine', 'newAchievementsLine', 'deathRecapLine', 'competenceLine',
    'personalBestsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke', 'merchantOverlay',
    'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1', 'merchantBuy2',
    'merchantRerollBtn', 'merchantCloseBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  const keyHandlers = [];
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { if (t === 'keydown') keyHandlers.push(fn); },
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
  };
  const sandbox = {
    console, Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null, addEventListener: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  if (preSeed) Object.assign(sandbox, preSeed);
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'mc-phase4-ws1' });
  sandbox.__elements = elements;
  sandbox.__keydown = (ev) => keyHandlers.forEach((fn) => fn(ev));
  return sandbox;
}
function snapshot(G) {
  const sortBy = (arr, key) => [...arr].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return JSON.stringify({
    floor: G.floorNum, turns: G.turnCount, state: G.gameState,
    player: { x: G.player.x, y: G.player.y, hp: G.player.hp, maxhp: G.player.maxhp, potions: G.player.potions, weaponIdx: G.player.weaponIdx },
    gold: G.gold, kills: G.kills,
    enemies: sortBy(G.enemies, (e) => e.type + e.x + ',' + e.y).map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp, boss: !!e.boss })),
    items: sortBy(G.items, (i) => i.kind + i.x + ',' + i.y).map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx || 0, amt: i.amt || 0 })),
    grid: G.grid.map((row) => row.join('')).join('/'),
    messages: [...G.messages],
    runStats: { damageDealt: G.runStats.damageDealt, damageTaken: G.runStats.damageTaken,
      dodges: G.runStats.dodges, overheal: G.runStats.overheal,
      lastDamageSource: G.runStats.lastDamageSource, kills: G.runStats.kills,
      trapsSurvived: G.runStats.trapsSurvived, potionsDrunk: G.runStats.potionsDrunk },
    rngState: G.RNG._state,
  });
}
function drive(G, steps) {
  const snaps = {};
  for (let s = 1; s <= steps; s++) {
    if (G.gameState === 'playing') {
      if (G.player.hp < 20 && G.player.potions > 0) {
        G.dispatchAction('drink');
      } else {
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const nx = G.player.x + dx, ny = G.player.y + dy;
          if (G.isFloor(nx, ny)) { G.dispatchAction('move', { dx, dy }); break; }
        }
      }
    }
    if (s === 50 || s === 100 || s === 150) snaps['step' + s] = snapshot(G);
  }
  return snaps;
}
// Fresh run with no live enemies (so endTurn-driven enemy attacks cannot
// pollute the counters under test).
function freshRun() {
  const G = boot(patchedScript);
  G.dispatchAction('start');
  G.enemies = [];
  G.items = [];
  return G;
}
function lastFloatDamage(G) {
  for (let i = G.floats.length - 1; i >= 0; i--) {
    const m = /^-(\d+)$/.exec(G.floats[i].text);
    if (m) return parseInt(m[1], 10);
  }
  return null;
}
function lastFloatDamages(G, n) {
  const out = [];
  for (let i = G.floats.length - 1; i >= 0 && out.length < n; i--) {
    const m = /^-(\d+)$/.exec(G.floats[i].text);
    if (m) out.unshift(parseInt(m[1], 10));
  }
  return out;
}

// ============ A: module API + cause table ============
const A = boot(patchedScript);
check('A recap functions exist',
  typeof A.buildDeathRecap === 'function' && typeof A.deathRecapText === 'function'
  && typeof A.buildCompetenceLine === 'function' && typeof A.personalBestsLine === 'function'
  && typeof A.trapDisplayName === 'function' && typeof A.causeFromSource === 'function'
  && typeof A.buildBuildSummary === 'function');
check('A DEATH_CAUSES has combat/trap/exploder/boss/shrine/unknown, each with label + tip',
  ['combat', 'trap', 'exploder', 'boss', 'shrine', 'unknown'].every((c) =>
    A.DEATH_CAUSES[c] && typeof A.DEATH_CAUSES[c].label === 'string' && A.DEATH_CAUSES[c].label.length > 0
    && typeof A.DEATH_CAUSES[c].tip === 'string' && A.DEATH_CAUSES[c].tip.length > 20));
check('A tips never blame the player (no fault/shame language)',
  ['combat', 'trap', 'exploder', 'boss', 'shrine', 'unknown'].every((c) => {
    const t = A.DEATH_CAUSES[c].tip.toLowerCase();
    return !/your fault|you failed|stupid|bad at|you should have known|pathetic|useless/.test(t);
  }));
check('A trapDisplayName maps all three kinds',
  A.trapDisplayName('spike') === 'Spike Trap' && A.trapDisplayName('poison') === 'Poison Trap'
  && A.trapDisplayName('dart') === 'Dart Trap' && A.trapDisplayName('bogus') === 'Trap');
check('A causeFromSource maps every source kind (incl. null -> unknown)',
  A.causeFromSource({ kind: 'enemy', boss: false }) === 'combat'
  && A.causeFromSource({ kind: 'enemy', boss: true }) === 'boss'
  && A.causeFromSource({ kind: 'trap' }) === 'trap'
  && A.causeFromSource({ kind: 'blast' }) === 'exploder'
  && A.causeFromSource({ kind: 'shrine' }) === 'shrine'
  && A.causeFromSource(null) === 'unknown'
  && A.causeFromSource({ kind: 'bogus' }) === 'unknown');

// ============ C: runStats fields zeroed (both definitions) ============
const C = freshRun();
check('C new run zeroes the tracking fields (newRunStats path)',
  C.runStats.damageDealt === 0 && C.runStats.damageTaken === 0 && C.runStats.dodges === 0
  && C.runStats.overheal === 0 && C.runStats.lastDamageSource === null);
check('C newRunStats() itself returns the fields',
  (() => {
    const s = C.newRunStats();
    return s.damageDealt === 0 && s.damageTaken === 0 && s.dodges === 0
      && s.overheal === 0 && s.lastDamageSource === null;
  })());
check('C serialization.js fallback literal has the fields (newRunStats removed)',
  (() => {
    const G = boot(patchedScript);
    G.newRunStats = undefined;
    G.resetRunStats();
    return G.runStats.damageDealt === 0 && G.runStats.damageTaken === 0
      && G.runStats.dodges === 0 && G.runStats.overheal === 0
      && G.runStats.lastDamageSource === null;
  })());
check('C a second run re-zeroes the fields after they were used',
  (() => {
    C.runStats.damageDealt = 99; C.runStats.damageTaken = 50;
    C.runStats.dodges = 3; C.runStats.overheal = 7;
    C.runStats.lastDamageSource = { kind: 'enemy', name: 'Skeleton' };
    C.gameState = 'dead'; // 'start' is only accepted when not playing
    C.dispatchAction('start');
    return C.runStats.damageDealt === 0 && C.runStats.damageTaken === 0
      && C.runStats.dodges === 0 && C.runStats.overheal === 0
      && C.runStats.lastDamageSource === null;
  })());

// ============ D: damageDealt exact ============
const D = freshRun();
D.RNG.setSeed(12345);
D.floats = [];
const foe = D.makeEnemy('skeleton', D.player.x + 1, D.player.y);
foe.hp = 999; foe.maxhp = 999;
D.enemies = [foe];
D.playerAttack(foe);
const dealt1 = lastFloatDamage(D);
check('D main-target damageDealt equals the float shown (seeded)',
  dealt1 !== null && D.runStats.damageDealt === dealt1,
  'float=-' + dealt1 + ' damageDealt=' + D.runStats.damageDealt);
const pierceIdx = D.WEAPONS.findIndex((w) => w.special === 'pierce');
D.player.weaponIdx = pierceIdx;
D.runStats.damageDealt = 0;
D.floats = [];
const tgt = D.makeEnemy('skeleton', D.player.x + 1, D.player.y);
tgt.hp = 999; tgt.maxhp = 999;
const adj = D.makeEnemy('bat', D.player.x + 2, D.player.y);
adj.hp = 999; adj.maxhp = 999;
D.enemies = [tgt, adj];
D.playerAttack(tgt);
const pair = lastFloatDamages(D, 2);
check('D pierce damageDealt = main + pierce floats (seeded)',
  pair.length === 2 && D.runStats.damageDealt === pair[0] + pair[1],
  'floats=-' + pair.join('/-') + ' damageDealt=' + D.runStats.damageDealt);
check('D damageDealt accumulates across attacks',
  (() => {
    const before = D.runStats.damageDealt;
    D.floats = [];
    D.playerAttack(tgt);
    const d = lastFloatDamages(D, 2).reduce((a, b) => a + b, 0);
    return D.runStats.damageDealt === before + d;
  })());

// ============ E: enemyDamagePlayer tracking ============
const E = freshRun();
E.player.hp = 32;
const skel = E.makeEnemy('skeleton', E.player.x + 1, E.player.y);
E.enemies = [skel];
E.enemyDamagePlayer(skel, skel.atk);
check('E damageTaken equals the hit taken (skeleton atk)',
  E.runStats.damageTaken === skel.atk && E.player.hp === 32 - skel.atk,
  'atk=' + skel.atk + ' damageTaken=' + E.runStats.damageTaken);
check('E lastDamageSource records the enemy (kind/name/type, not boss)',
  E.runStats.lastDamageSource && E.runStats.lastDamageSource.kind === 'enemy'
  && E.runStats.lastDamageSource.name === 'Skeleton'
  && E.runStats.lastDamageSource.type === 'skeleton'
  && E.runStats.lastDamageSource.boss === false);
const king = E.makeEnemy('king', E.player.x + 1, E.player.y);
E.enemyDamagePlayer(king, 6);
check('E boss hit records boss:true and the boss name',
  E.runStats.lastDamageSource.kind === 'enemy' && E.runStats.lastDamageSource.name === 'The Bone King'
  && E.runStats.lastDamageSource.boss === true);
check('E damageTaken accumulates across hits',
  E.runStats.damageTaken === skel.atk + 6);
// Dodge: find seeds whose next RNG draw dodges / does not dodge at 0.6.
function findDodgeSeeds(G) {
  let dodgeSeed = null, hitSeed = null;
  for (let s = 1; s <= 500 && (dodgeSeed === null || hitSeed === null); s++) {
    G.RNG.setSeed(s);
    const v = G.RNG.next();
    if (v < 0.6 && dodgeSeed === null) dodgeSeed = s;
    if (v >= 0.6 && hitSeed === null) hitSeed = s;
  }
  return { dodgeSeed, hitSeed };
}
const Ed = freshRun();
Ed.player.dodgeChance = 0.6;
const seeds = findDodgeSeeds(Ed);
check('E dodge test seeds found (one dodging, one hitting at 0.6 chance)',
  seeds.dodgeSeed !== null && seeds.hitSeed !== null,
  'dodgeSeed=' + seeds.dodgeSeed + ' hitSeed=' + seeds.hitSeed);
Ed.RNG.setSeed(seeds.dodgeSeed);
Ed.player.hp = 32;
Ed.runStats.damageTaken = 0; Ed.runStats.dodges = 0;
Ed.runStats.lastDamageSource = null;
const bat = Ed.makeEnemy('bat', Ed.player.x + 1, Ed.player.y);
Ed.enemyDamagePlayer(bat, 5);
check('E a dodged attack counts a dodge, takes no damage, sets no source',
  Ed.player.hp === 32 && Ed.runStats.dodges === 1 && Ed.runStats.damageTaken === 0
  && Ed.runStats.lastDamageSource === null);
Ed.RNG.setSeed(seeds.hitSeed);
Ed.enemyDamagePlayer(bat, 5);
check('E a non-dodged attack at the same chance takes damage, no dodge',
  Ed.player.hp === 27 && Ed.runStats.dodges === 1 && Ed.runStats.damageTaken === 5
  && Ed.runStats.lastDamageSource && Ed.runStats.lastDamageSource.name === 'Bat');

// ============ F: trap tracking (all three kinds) ============
for (const kind of ['spike', 'poison', 'dart']) {
  const F = freshRun();
  F.player.hp = 32;
  F.floats = [];
  const t = { x: F.player.x, y: F.player.y, kind, armed: true, triggered: false };
  F.triggerTrap(t);
  const tdmg = lastFloatDamage(F);
  check('F ' + kind + ' trap: damageTaken equals the float, source is the trap',
    tdmg !== null && F.runStats.damageTaken === tdmg
    && F.runStats.lastDamageSource && F.runStats.lastDamageSource.kind === 'trap'
    && F.runStats.lastDamageSource.name === F.trapDisplayName(kind)
    && F.runStats.lastDamageSource.type === 'trap'
    && F.runStats.lastDamageSource.boss === false,
    'float=-' + tdmg + ' damageTaken=' + F.runStats.damageTaken
    + ' name=' + (F.runStats.lastDamageSource && F.runStats.lastDamageSource.name));
}

// ============ G: potion overheal ============
const G1 = freshRun();
G1.enemies = [];
G1.player.hp = G1.player.maxhp - 2; // 2 short of full: potion heals 16, only 2 take effect
G1.player.potions = 1;
G1.drinkPotion();
check('G overheal is exact: 2 HP short of full -> 14 wasted',
  G1.player.hp === G1.player.maxhp && G1.runStats.overheal === 14,
  'hp=' + G1.player.hp + '/' + G1.player.maxhp + ' overheal=' + G1.runStats.overheal);
const G2 = freshRun();
G2.enemies = [];
G2.player.hp = 10; // far from full: the whole 16 takes effect
G2.player.potions = 1;
G2.drinkPotion();
check('G overheal is 0 when the full potion takes effect',
  G2.player.hp === 26 && G2.runStats.overheal === 0,
  'hp=' + G2.player.hp + ' overheal=' + G2.runStats.overheal);

// ============ H: exploder blast death ============
const H = freshRun();
H.player.hp = 3; // the 4-damage blast is lethal
const wisp = H.makeEnemy('wisp', H.player.x + 1, H.player.y);
wisp.hp = 1;
H.enemies = [wisp];
H.playerAttack(wisp);
check('H blast kills the hero (hp 3 vs 4 blast damage)',
  H.gameState === 'dead' && H.player.hp === 0);
check('H blast damageTaken is exactly 4',
  H.runStats.damageTaken === 4, 'damageTaken=' + H.runStats.damageTaken);
check('H blast lastDamageSource is kind blast, the wisp',
  H.runStats.lastDamageSource && H.runStats.lastDamageSource.kind === 'blast'
  && H.runStats.lastDamageSource.name === 'Volatile Wisp'
  && H.runStats.lastDamageSource.type === 'wisp');
const hRecap = H.buildDeathRecap();
check('H blast death recap: cause exploder, killer Volatile Wisp, floor 1, Mossy Crypt',
  hRecap.cause === 'exploder' && hRecap.killerName === 'Volatile Wisp'
  && hRecap.killerType === 'wisp' && hRecap.floor === 1 && hRecap.biome === 'Mossy Crypt'
  && hRecap.turnsSurvived === H.turnCount,
  JSON.stringify(hRecap));
check('H blast recap text names the explosion, floor, biome and tip',
  H.deathRecapText(hRecap).indexOf("Volatile Wisp's explosion") !== -1
  && H.deathRecapText(hRecap).indexOf('floor 1 (Mossy Crypt)') !== -1
  && H.deathRecapText(hRecap).indexOf('Volatile Wisps burst') !== -1);

// ============ I: every death cause through the real loseGame path ============
function deathBy(G, setup) {
  setup(G);
  return G.buildDeathRecap();
}
// Combat: skeleton kills a 1-HP hero.
const I1 = freshRun();
I1.player.hp = 1;
const iSkel = I1.makeEnemy('skeleton', I1.player.x + 1, I1.player.y);
I1.enemies = [iSkel];
I1.enemyDamagePlayer(iSkel, iSkel.atk);
check('I combat death: gameState dead, recap cause combat / Skeleton',
  I1.gameState === 'dead'
  && deathBy(I1, () => {}).cause === 'combat'
  && I1.buildDeathRecap().killerName === 'Skeleton'
  && I1.buildDeathRecap().killerType === 'skeleton');
check('I combat recap text: "Slain by the Skeleton", floor, biome, tip',
  (() => {
    const t = I1.deathRecapText(I1.buildDeathRecap());
    return t.indexOf('Slain by the Skeleton') === 0
      && t.indexOf('floor 1 (Mossy Crypt)') !== -1
      && t.indexOf('caught you in the open') !== -1;
  })());
// Trap: a lethal spike trap.
const I2 = freshRun();
I2.player.hp = 1;
I2.triggerTrap({ x: I2.player.x, y: I2.player.y, kind: 'spike', armed: true, triggered: false });
check('I trap death: recap cause trap / Spike Trap, damageTaken > 0',
  I2.gameState === 'dead' && I2.buildDeathRecap().cause === 'trap'
  && I2.buildDeathRecap().killerName === 'Spike Trap'
  && I2.buildDeathRecap().killerType === 'trap' && I2.runStats.damageTaken > 0);
check('I trap recap text names the trap and its tip',
  I2.deathRecapText(I2.buildDeathRecap()).indexOf('Slain by a Spike Trap') === 0
  && I2.deathRecapText(I2.buildDeathRecap()).indexOf('hidden until they fire') !== -1);
// Boss: the Bone King kills a 1-HP hero.
const I3 = freshRun();
I3.player.hp = 1;
const iKing = I3.makeEnemy('king', I3.player.x + 1, I3.player.y);
I3.enemies = [iKing];
I3.enemyDamagePlayer(iKing, iKing.atk);
check('I boss death: recap cause boss / The Bone King',
  I3.gameState === 'dead' && I3.buildDeathRecap().cause === 'boss'
  && I3.buildDeathRecap().killerName === 'The Bone King');
check('I boss recap text carries the telegraph tip',
  I3.deathRecapText(I3.buildDeathRecap()).indexOf('telegraph') !== -1);
// Exploder: covered in H; re-prove the text shape here via a fresh blast.
const I4 = freshRun();
I4.player.hp = 3;
const iWisp = I4.makeEnemy('wisp', I4.player.x + 1, I4.player.y);
iWisp.hp = 1;
I4.enemies = [iWisp];
I4.playerAttack(iWisp);
check('I exploder death (fresh): recap cause exploder',
  I4.gameState === 'dead' && I4.buildDeathRecap().cause === 'exploder');
// Shrine: no shrines exist in Phase 3 — prove the recap handles the
// cause once WS-3 records it, by seeding lastDamageSource directly.
const I5 = freshRun();
I5.runStats.lastDamageSource = { kind: 'shrine', name: 'Shrine of Embers', type: 'shrine', boss: false };
const sRecap = I5.buildDeathRecap();
check('I shrine cause (seeded source): cause shrine, killer Shrine of Embers',
  sRecap.cause === 'shrine' && sRecap.killerName === 'Shrine of Embers'
  && sRecap.killerType === 'shrine');
check('I shrine recap text: price + optional-bargain tip',
  I5.deathRecapText(sRecap).indexOf("Shrine of Embers's price claimed you") !== -1
  && I5.deathRecapText(sRecap).indexOf('always optional') !== -1);
// Unknown: no damage source at all.
const I6 = freshRun();
const uRecap = I6.buildDeathRecap();
check('I unknown cause: no source -> unknown / Unknown foe, generic tip',
  uRecap.cause === 'unknown' && uRecap.killerName === 'Unknown foe'
  && I6.deathRecapText(uRecap).indexOf('every run teaches something') !== -1);
// Build summary / floor / biome / turns are exact.
const I7 = freshRun();
I7.floorNum = 7;
I7.turnCount = 42;
I7.player.weaponIdx = 5; // Hunter's Bow
I7.applyRelic(I7.player, 'ember-heart');
const bRecap = I7.buildDeathRecap();
check('I build summary: class Knight, weapon Hunter\'s Bow, relic named',
  bRecap.buildSummary.classId === 'knight' && bRecap.buildSummary.className === 'Knight'
  && bRecap.buildSummary.weaponName === "Hunter's Bow"
  && bRecap.buildSummary.relics.indexOf('Ember Heart') !== -1,
  JSON.stringify(bRecap.buildSummary));
check('I floor/biome/turns exact: floor 7, Flooded Halls, 42 turns',
  bRecap.floor === 7 && bRecap.biome === 'Flooded Halls' && bRecap.turnsSurvived === 42);

// ============ J: competence line exact strings ============
const J = freshRun();
check('J full line: damage, dodges, traps, overheal waste',
  J.buildCompetenceLine({ damageDealt: 87, damageTaken: 40, dodges: 2, overheal: 6, potionsDrunk: 3, trapsSurvived: 1 })
  === 'You dealt 87 damage, dodged 2 attacks, survived 1 trap, wasted 6 HP of potion healing to overheal.');
check('J singular forms: 1 attack, 1 trap',
  J.buildCompetenceLine({ damageDealt: 5, dodges: 1, overheal: 0, potionsDrunk: 1, trapsSurvived: 1 })
  === 'You dealt 5 damage, dodged 1 attack, survived 1 trap, wasted no potion healing.');
check('J no potions drunk: no potion clause at all',
  J.buildCompetenceLine({ damageDealt: 12, dodges: 0, overheal: 0, potionsDrunk: 0, trapsSurvived: 0 })
  === 'You dealt 12 damage.');
check('J empty stats: only the damage clause',
  J.buildCompetenceLine({}) === 'You dealt 0 damage.');
check('J live runStats default: line reflects the tracked counters',
  (() => {
    J.runStats.damageDealt = 33; J.runStats.dodges = 0;
    J.runStats.overheal = 0; J.runStats.potionsDrunk = 0; J.runStats.trapsSurvived = 0;
    return J.buildCompetenceLine() === 'You dealt 33 damage.';
  })());

// ============ K: personal bests from existing meta ============
const K = freshRun();
check('K empty meta: deepest floor 0, most kills 0',
  K.personalBestsLine() === 'Personal bests: deepest floor 0 · most kills in one run 0.');
const CW = { knight: 0, rogue: 0, acolyte: 0, ranger: 0 };
K.recordRun({ seed: 1, classId: 'knight', difficultyId: 'wanderer', floorNum: 3, floorsReached: 3,
  kills: 5, gold: 10, goldEarned: 10, goldSpent: 0, potionsDrunk: 1, relicsFound: 0,
  cursedRelicsFound: 0, bossesSlain: 0, eliteKills: 0, secretsFound: 0, merchantBuys: 0,
  trapsSurvived: 0, turns: 20, wins: 0, deaths: 1, nightmareWins: 0, endedAt: 0, classWins: CW });
K.recordRun({ seed: 2, classId: 'rogue', difficultyId: 'wanderer', floorNum: 7, floorsReached: 7,
  kills: 12, gold: 40, goldEarned: 40, goldSpent: 0, potionsDrunk: 2, relicsFound: 1,
  cursedRelicsFound: 0, bossesSlain: 1, eliteKills: 0, secretsFound: 0, merchantBuys: 0,
  trapsSurvived: 0, turns: 60, wins: 0, deaths: 1, nightmareWins: 0, endedAt: 0, classWins: CW });
check('K bests from meta.runs: deepest floor 7, most kills 12',
  K.personalBestsLine() === 'Personal bests: deepest floor 7 · most kills in one run 12.',
  K.personalBestsLine());
check('K bestFloor in meta.totals agrees (7)',
  K.loadMeta().totals.bestFloor === 7);
check('K explicit-meta arg works the same',
  K.personalBestsLine(K.loadMeta()) === 'Personal bests: deepest floor 7 · most kills in one run 12.');

// ============ L: showEnd integration ============
const L1 = freshRun();
L1.player.hp = 1;
const lSkel = L1.makeEnemy('skeleton', L1.player.x + 1, L1.player.y);
L1.enemies = [lSkel];
L1.runStats.damageDealt = 25;
L1.enemyDamagePlayer(lSkel, lSkel.atk);
check('L death end screen: recap line names killer + floor + biome + tip',
  (() => {
    const t = L1.__elements.deathRecapLine.textContent;
    return t.indexOf('Slain by the Skeleton') === 0
      && t.indexOf('floor 1 (Mossy Crypt)') !== -1
      && t.indexOf('caught you in the open') !== -1;
  })(), L1.__elements.deathRecapLine.textContent);
check('L death end screen: competence line shows tracked damage',
  L1.__elements.competenceLine.textContent === 'You dealt 25 damage.',
  L1.__elements.competenceLine.textContent);
check('L death end screen: personal bests line present (run already recorded)',
  L1.__elements.personalBestsLine.textContent.indexOf('Personal bests: deepest floor 1') === 0,
  L1.__elements.personalBestsLine.textContent);
const L2 = freshRun();
L2.runStats.damageDealt = 40;
L2.winGame();
check('L win end screen: recap line empty, competence + bests shown',
  L2.__elements.deathRecapLine.textContent === ''
  && L2.__elements.competenceLine.textContent === 'You dealt 40 damage.'
  && L2.__elements.personalBestsLine.textContent.indexOf('Personal bests:') === 0,
  'recap="' + L2.__elements.deathRecapLine.textContent
  + '" comp="' + L2.__elements.competenceLine.textContent + '"');

// ============ M: determinism (patched, tracking included) ============
function seededRun(seed) {
  const G = boot(patchedScript);
  G.dispatchAction('start');
  G.RNG.setSeed(seed);
  G.genFloor();
  return drive(G, 150);
}
const snapsA = seededRun(1234567);
const snapsB = seededRun(1234567);
check('M same seed + same actions = identical state incl. tracking fields (steps 50/100/150)',
  JSON.stringify(snapsA) === JSON.stringify(snapsB));
const snapsC = seededRun(7654321);
check('M a different seed diverges (sanity: snapshots differ)',
  JSON.stringify(snapsA) !== JSON.stringify(snapsC));

// ============ N: unpatched baseline still boots and plays ============
const U = boot(gameScript());
check('N unpatched: recap module absent (not in load-order)',
  typeof U.buildDeathRecap === 'undefined' && typeof U.buildCompetenceLine === 'undefined');
check('N unpatched boot: start screen, floor 1, floor validates',
  U.gameState === 'start' && U.floorNum === 1 && (U.validateFloor() === true || U.validateFloor().ok));
U.dispatchAction('start');
let threw = false;
try { drive(U, 20); } catch (e) { threw = true; }
check('N unpatched 20 driven steps without throw, still playing or ended cleanly',
  !threw && (U.gameState === 'playing' || U.gameState === 'dead' || U.gameState === 'won'));

console.log(failures.length
  ? '\nWS-1 FAILING: ' + failures.length + ' — ' + failures.join(', ') + ' (' + passes + ' passed)'
  : '\nALL WS-1 CHECKS PASS (' + passes + ' passed, 0 failed)');
process.exit(failures.length ? 1 : 0);

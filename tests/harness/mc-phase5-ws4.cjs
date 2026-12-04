'use strict';
// THE MOSSY CRYPT — WS-4 (Phase 5) harness: item/feature/icon sprites,
// DOM icon migration, and log-string migration.
//
// Verifies, without a browser:
//  A. Every sprite id in src/presentation/sprites-items.js exists, draws
//     under a stub canvas context without throwing, issues >=1 call,
//     uses vector paths only (no fillText), and is deterministic
//     (two runs produce identical call records). Also verifies the
//     registerSprite path registers all ids when the registry exists.
//  B. app/index.html contains zero emoji codepoints; the mute button
//     holds an inline SVG plus a <span class="lbl"> label; the drink
//     button and the three consumable stat labels hold inline SVGs.
//  C. src/presentation/interface.js and audio.js contain zero emoji
//     (the ★ class-selection marker is a retained text star, not an
//     emoji, and is asserted as still present — other live harnesses
//     depend on it).
//  D. The migrated log strings are present verbatim in source, and the
//     old emoji-prefixed strings are gone from the migrated files.
//  E. TRAP_SPRITE (features.js) and FOUNTAIN_SPRITE (pacing.js) map to
//     the new sprite ids; the retained TRAP_GLYPH data is unchanged.
//
// Usage: node tests/harness/mc-phase5-ws4.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const failures = [];
let passCount = 0;
const check = (name, ok, extra = '') => {
  if (ok) passCount++;
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/u;
const PICTOGRAPH_RE = /[\u{1F000}-\u{1FAFF}]/u;
const REMOVED = ['🏆', '☠️', '👑', '🔇', '🔊', '🧪', '💣', '🩹', '💨', '⚔️', '🧑‍🌾',
  '🌿', '🦡', '👻', '👹', '🥷', '🧙', '🦠', '😈', '🔍', '📜', '⛩️'];

const EXPECTED_IDS = [
  'item-gold', 'item-potion', 'item-bomb', 'item-bandage', 'item-smoke',
  'item-relic', 'item-relic-unidentified', 'item-weapon',
  'trap-spike', 'trap-poison', 'trap-dart',
  'prop-fountain', 'prop-shrine-ember', 'prop-shrine-blood',
  'prop-shrine-nameless', 'prop-merchant', 'prop-vault',
];

// ---------- A. Sprites ----------
const spritesSrc = read('src/presentation/sprites-items.js');
check('A0 sprites file has no fillText / Math.random calls (vector paths only)',
  spritesSrc.indexOf('.fillText(') === -1 && spritesSrc.indexOf('.strokeText(') === -1
  && spritesSrc.indexOf('Math.random(') === -1);

function makeCtx() {
  const rec = [];
  const stub = new Proxy({}, {
    get(t, p) {
      if (p === 'then') return undefined;
      return function (...args) { rec.push([String(p), args]); };
    },
    set(t, p, v) { rec.push(['set:' + String(p), v]); return true; },
  });
  return { stub, rec };
}

function loadSprites(withRegistry) {
  const registered = [];
  const sandbox = { console, Math, JSON };
  if (withRegistry) sandbox.registerSprite = (id, fn) => { registered.push(id); };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(spritesSrc, sandbox, { filename: 'sprites-items.js' });
  return { table: sandbox.ITEM_SPRITES, registered };
}

const withReg = loadSprites(true);
check('A1 ITEM_SPRITES table exposed with all 17 ids',
  withReg.table && EXPECTED_IDS.every((id) => typeof withReg.table[id] === 'function'),
  withReg.table ? Object.keys(withReg.table).length + ' ids' : 'no table');
check('A2 registerSprite path registers all 17 ids',
  EXPECTED_IDS.every((id) => withReg.registered.indexOf(id) !== -1),
  withReg.registered.length + ' registered');

const noReg = loadSprites(false);
check('A3 table exposed without a registry (harness fallback path)',
  noReg.table && EXPECTED_IDS.every((id) => typeof noReg.table[id] === 'function'));

for (const id of EXPECTED_IDS) {
  const fn = withReg.table[id];
  let ok = true, detail = '';
  try {
    const run1 = makeCtx();
    fn(run1.stub, 32, {});
    const run2 = makeCtx();
    fn(run2.stub, 32, {});
    const calls1 = run1.rec.map((r) => r[0]);
    const drew = run1.rec.length >= 1;
    const noText = calls1.indexOf('fillText') === -1 && calls1.indexOf('strokeText') === -1;
    const deterministic = JSON.stringify(run1.rec) === JSON.stringify(run2.rec);
    ok = drew && noText && deterministic;
    detail = run1.rec.length + ' calls, deterministic=' + deterministic;
    if (!drew) detail += ' (no calls)';
    if (!noText) detail += ' (uses fillText)';
    // Readable at 10px: the same draw must also work at a tiny tile.
    const tiny = makeCtx();
    fn(tiny.stub, 10, {});
    if (tiny.rec.length < 1) { ok = false; detail += ' (nothing at 10px)'; }
  } catch (e) {
    ok = false;
    detail = 'threw: ' + e.message;
  }
  check('A-draw ' + id + ' draws, vector-only, deterministic', ok, detail);
}

// ---------- B. index.html ----------
const html = read('app/index.html');
check('B1 index.html contains zero emoji codepoints',
  !EMOJI_RE.test(html), (html.match(EMOJI_RE) || ['none'])[0]);
check('B2 mute button: inline SVG + <span class="lbl">Sound</span>, ids kept',
  html.indexOf('id="muteBtn"') !== -1
  && /id="muteBtn"[^>]*>[\s\S]*?<svg[\s\S]*?<span class="lbl">Sound<\/span>/.test(html)
  && html.indexOf('title="Mute sound"') !== -1
  && html.indexOf('aria-pressed="false"') !== -1);
check('B3 drink button: inline SVG + "Drink", id/title kept',
  html.indexOf('id="drinkBtn"') !== -1
  && /id="drinkBtn"[^>]*>[\s\S]*?<svg[\s\S]*?Drink<\/button>/.test(html)
  && html.indexOf('title="Drink a potion (Q)"') !== -1);
check('B4 consumable stat labels hold inline SVGs (bomb/bandage/smoke)',
  (html.match(/<span class="lbl"><svg/g) || []).length === 3);
check('B5 title + merchant headings are emoji-free text/SVG',
  html.indexOf('The Mossy Crypt</h1>') !== -1
  && html.indexOf('id="merchantTitle">Wandering Merchant</h1>') !== -1
  && html.indexOf('<h1><svg') !== -1);
for (const e of REMOVED) {
  check('B6 index.html has no removed emoji ' + e, html.indexOf(e) === -1);
}

// ---------- C. interface.js / audio.js ----------
const iface = read('src/presentation/interface.js');
const audio = read('src/presentation/audio.js');
for (const [label, src] of [['interface.js', iface], ['audio.js', audio]]) {
  check('C1 ' + label + ' has no pictograph emoji codepoints', !PICTOGRAPH_RE.test(src));
  check('C2 ' + label + ' has no removed emoji ' + REMOVED.slice(0, 6).join(' '),
    REMOVED.every((e) => src.indexOf(e) === -1));
}
check('C3 interface.js keeps the ★ class-selection marker (text star, retained)',
  iface.indexOf('" ★"') !== -1);
check('C4 audio.js updates only the .lbl span, never wipes the button',
  audio.indexOf('querySelector(".lbl")') !== -1
  && audio.indexOf('lbl.textContent') !== -1
  && audio.indexOf('🔇') === -1 && audio.indexOf('🔊') === -1);

// ---------- D. Migrated log strings ----------
function hasAll(src, strs) { return strs.every((s) => src.indexOf(s) !== -1); }
function hasNone(src, strs) { return strs.every((s) => src.indexOf(s) === -1); }

const combat = read('src/combat/combat.js');
check('D1 combat.js: new log strings present',
  hasAll(combat, [
    'logMsg("The Bone King\'s BONE SHATTER fizzles as you slip away into the dark.");',
    'logMsg("The " + e.name + " mends the " + patient.name + " for " + healed + ".");',
    'logMsg("The Molefiend burrows through the dark!");',
    'logMsg("The Hollow Wraith blinks through the dark!");',
    'logMsg("The Crypt Ogre rears up — get clear!");',
    '"The Crypt Ogre slams you for " + (e.atk+2) + "!"',
    'logMsg("The Crypt Thief snatches " + stolen + " gold!");',
    'logMsg("The Ember Cultist summons a Slime Mite!");',
    '"The Sporefiend\'s spores choke you for 2."',
    '"The Bone King unleashes BONE SHATTER for " + (e.atk+4) + "!"',
    'logMsg("The Bone King raises his shattered blade — BONE SHATTER is coming! Step away!");',
    'logMsg("The Bone King\'s BONE SHATTER fizzles — you stepped out of reach!");',
  ]));
check('D2 combat.js: old emoji-prefixed log strings gone',
  hasNone(combat, ['👑 The Bone King', '🌿 The ', '🦡 The Molefiend', '👻 The Hollow',
    '👹 The Crypt Ogre', '🥷 The Crypt Thief', '🧙 The Ember', '🦠 The Sporefiend']));

const relics = read('src/progression/relics.js');
check('D3 relics.js: new log strings present',
  hasAll(relics, [
    '(relic.cursed ? "Cursed relic! " : "")',
    'logMsg("The strange relic reveals itself: " + relic.name + " — " + relic.desc);',
    'logMsg("A strange relic crumbles to dust before it can be identified.");',
  ]));
check('D4 relics.js: old 😈/🔍 prefixes gone',
  hasNone(relics, ['😈 Cursed relic! ', '🔍 The strange relic', '🔍 A strange relic']));

const mysteries = read('src/dungeon/mysteries.js');
check('D5 mysteries.js: new lore + shrine strings present',
  hasAll(mysteries, [
    'logMsg("Lore — " + line);',
    'return "The " + def.name + " hums before you. Offer " + def.costText +',
  ]));
check('D6 mysteries.js: old 📜/⛩️ prefixes gone',
  hasNone(mysteries, ['📜 ', '⛩️ The ']));

const turnEngine = read('src/core/turn-engine.js');
check('D7 turn-engine.js: Sovereign line without 👑',
  turnEngine.indexOf('logMsg("The Crypt Sovereign awaits on this floor. Slay them to escape the crypt!");') !== -1
  && turnEngine.indexOf('👑 The Crypt Sovereign') === -1);

check('D8 interface.js: end-screen + unlock strings without emoji',
  hasAll(iface, [
    'naLine.textContent = "Unlocked: " + names.join(", ");',
    'showEnd(false, "You Died", "The Bone King\'s crypt claims another knight.");',
    'logMsg("The Crypt Sovereign crumbles to dust. You win!");',
    'showEnd(true, "Victory!", "The Crypt Sovereign is defeated and the crypt\'s gold is yours.");',
  ])
  && hasNone(iface, ['🏆 Unlocked: ', '☠️ You Died', '👑 Victory!', '👑 The Crypt Sovereign']));

// ---------- E. Sprite-id maps ----------
const features = read('src/dungeon/features.js');
check('E1 features.js TRAP_SPRITE maps all three kinds to sprite ids',
  features.indexOf('var TRAP_SPRITE = { spike: "trap-spike", poison: "trap-poison", dart: "trap-dart" };') !== -1);
check('E2 features.js TRAP_GLYPH data retained unchanged (deprecated, never rendered)',
  features.indexOf('var TRAP_GLYPH = { spike: "▲", poison: "☠", dart: "➶" };') !== -1
  && features.indexOf('TRAP_GLYPH is retained as data only') !== -1);

const pacing = read('src/progression/pacing.js');
check('E3 pacing.js FOUNTAIN_SPRITE is prop-fountain; FOUNTAIN_GLYPH gone',
  pacing.indexOf('var FOUNTAIN_SPRITE = "prop-fountain";') !== -1
  && pacing.indexOf('FOUNTAIN_GLYPH') === -1);

// ---------- Summary ----------
console.log('\nmc-phase5-ws4: ' + passCount + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES: ' + failures.join(' | '));
  process.exit(1);
}

'use strict';
// THE MOSSY CRYPT — MC9 Wave 10 stabilization, workstream W-STAB-B:
// MC-131 (accurate combat feedback), MC-132 (explicit attack
// classification), MC-133 (actual melee intent), MC-134 (enemy-phase
// lifecycle), MC-135 (boss-floor generation recovery).
//
// Failing-first: on the frozen Wave 10 tip (d279b8f) the MC-131 label
// checks, the MC-134 lifecycle checks and the MC-135 recovery checks
// FAIL (the defects reproduce); the MC-132 enumeration PASSES (the
// inference is exact for the current enemy table — disproof, no code
// change) and the MC-133 slot checks PASS on the frozen tip as well
// (they lock the DEFINED intended behaviour — cap as an upper bound,
// no backfill — and the phenomenon they measure is the confirmation).
// After the fixes every check passes; exit 0 only then.
//
// Usage: node tests/harness/mc9-mc131-135.cjs
//
// Conventions (mirrors mc9-armb.cjs): the vm-boot sandbox, synthetic
// enemies with explicit atk, an all-floor board for line of sight.
// Dose expectations come from an independent integer-residue oracle
// (doseOut), never from the implementation under test.
const { boot, script } = require('./vm-boot.cjs');
const { gameHtml } = require('./load-game.cjs');

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}

const G = boot(script);

// ---------- shared helpers ----------
function freshPlayer() {
  return {
    x: 5, y: 5, hp: 1000, maxhp: 1000, weaponIdx: 0, potions: 2, flash: 0,
    classId: 'knight', classAtkBonus: 0, classCritBonus: 0, classDodgeBonus: 0,
    relics: [], bonusMaxHp: 0, bonusAtk: 0, potionBonus: 0, goldMult: 1,
    critChance: 0, dodgeChance: 0, lifesteal: 0, thorns: 0,
    milestoneBoons: [], milestoneBonus: { atk: 0, maxHp: 0, potionBonus: 0, thorns: 0, lifesteal: 0 },
    pendingRelicOffer: null, deferredTileEntry: null,
    consumables: { bomb: 0, bandage: 0, smoke: 0 },
  };
}
function foe(type, name, atk, x, y, extra) {
  const e = { name, type, hp: 100, maxhp: 100, atk, boss: false, x, y,
    behavior: (G.ENEMY_TYPES[type] && G.ENEMY_TYPES[type].behavior) || 'chase',
    telegraph: false, lastSpit: -99, lastShot: -99, lastSpecial: -99, alerted: false };
  if (extra) Object.assign(e, extra);
  return e;
}
// All-floor board (line of sight is clear everywhere; stepToward works).
function setupBoard() {
  G.grid = [];
  for (let y = 0; y < G.ROWS; y++) {
    const row = [];
    for (let x = 0; x < G.COLS; x++) row.push(G.TILE_FLOOR);
    G.grid.push(row);
  }
  G.stairs = null; G.traps = []; G.secretRoom = null; G.merchant = null; G.merchantOpen = false;
  G.shrines = []; G.vaults = []; G.fountains = [];
  G.items = []; G.floats = []; G.messages = [];
  G.gameState = 'playing';
}
// The dose oracle: integer-residue cut, mirroring the SPEC in combat.js
// (acc in percent-points; a hit is never cut below 1). Returns [out, accOut].
function doseOut(dmg, pct, acc) {
  let a = acc + dmg * pct;
  let cut = Math.floor(a / 100);
  if (cut > dmg - 1) cut = dmg - 1;
  return [dmg - cut, a - cut * 100];
}
function bandPct(floor) {
  if (floor >= 6 && floor <= 9) return 10;
  if (floor >= 16 && floor <= 19) return 28;
  if (floor >= 21 && floor <= 24) return 28;
  return 0;
}
// Expected actual damage for `dmg` on `floor` after an optional pre-load
// hit of `preDmg` (0 = none), both from a zero residue.
function scaledHit(floor, preDmg, dmg) {
  const pct = bandPct(floor);
  if (pct === 0) return dmg;
  let acc = 0;
  if (preDmg) acc = doseOut(preDmg, pct, 0)[1];
  return doseOut(dmg, pct, acc)[0];
}
// Force every dose accumulator to a zero residue on `floor`: park the
// floor number on a detour floor OUTSIDE every dose band, deal one
// 1-damage hit there (each apply() sees a changed floor, zeroes its
// residue and records the detour floor), then move to the target — the
// next hit on the target resets the in-band accumulator to zero.
// (Merely assigning floorNum twice does NOT reset: the stored floor
// still equals the target when the next hit lands. This is the
// mc9-armb.cjs freshFloor pattern.)
function resetDose(floor) {
  const detour = (floor === 1 ? 2 : 1);
  G.floorNum = detour;
  directHit(foe('skeleton', 'Skeleton', 1, 6, 5), 1);
  G.floorNum = floor;
}
// Set up one enemy phase: fresh hero + foes + floor + turn count.
function setupPhase(floor, foes, turn) {
  setupBoard();
  G.player = freshPlayer();
  G.enemies = foes;
  G.floorNum = floor;
  G.turnCount = (turn === undefined ? 2 : turn);
  resetDose(floor);
  if (typeof G.resetRunStats === 'function') G.resetRunStats();
}
// A direct enemyDamagePlayer hit with the EXACT label expression the
// named branch builds (verbatim from combat.js / enemies.js). Returns
// the observed {actual, stat, floatNum, log, logNum}.
function directHit(foeObj, dmg, label, sourceKind) {
  const hpBefore = G.player.hp;
  const dtBefore = G.runStats.damageTaken;
  G.enemyDamagePlayer(foeObj, dmg, label, sourceKind);
  const actual = hpBefore - G.player.hp;
  const stat = G.runStats.damageTaken - dtBefore;
  const fl = G.floats[G.floats.length - 1];
  const floatNum = fl ? parseInt(String(fl.text).replace(/[^0-9]/g, ''), 10) : null;
  const log = G.messages[0] || '';
  const m = log.match(/for (\d+)/);
  return { actual, stat, floatNum, log, logNum: m ? parseInt(m[1], 10) : null };
}
// Pre-load the in-band dose residue with a plain melee hit (default
// label — never the label under test), so a small fixed-damage hit
// that follows is actually cut. Returns the pre-load's actual damage.
function preload(preDmg) {
  const d = foe('skeleton', 'Skeleton', preDmg, 6, 5);
  return directHit(d, preDmg).actual;
}
// The newest log line mentioning `frag`, or ''.
function logLine(frag) {
  for (let i = 0; i < G.messages.length; i++) {
    if (G.messages[i].indexOf(frag) !== -1) return G.messages[i];
  }
  return '';
}
function logNumOf(line) {
  const m = (line || '').match(/for (\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

// ============ MC-131 — Accurate combat feedback ============
// The defect: enemyDamagePlayer receives PRECONSTRUCTED labels
// ("shoots you for 10") built from the UNSCALED damage, while the
// dose (F6 10%, F16-19 28%, F21-24 28%) is applied inside the funnel
// afterwards. The float, the damageTaken stat and the death
// attribution already use the scaled value — only the log line (which
// IS the screen-reader announcement: #log is aria-live=polite) lies.
// Each check below asserts log == actual AND that the dose really cut
// (actual < nominal), so a vacuous pass is impossible.
// Kinds are driven through the real enemyTurn branches wherever the
// branch is reachable in one turn; the blast is driven through the
// real onEnemyDeath call, and the two telegraphed specials through
// their real two-turn telegraph flow.
function mc131TurnCheck(name, floor, foes, turn, nominal, preDmg, logFrag) {
  setupPhase(floor, foes, turn);
  if (preDmg) preload(preDmg);
  const hpBefore = G.player.hp;
  const dtBefore = G.runStats.damageTaken;
  const flBefore = G.floats.length;
  G.enemyTurn();
  const actual = hpBefore - G.player.hp;
  const stat = G.runStats.damageTaken - dtBefore;
  const fl = G.floats[G.floats.length - 1];
  const floatNum = fl ? parseInt(String(fl.text).replace(/[^0-9]/g, ''), 10) : null;
  const line = logLine(logFrag);
  const logNum = logNumOf(line);
  const expected = scaledHit(floor, preDmg || 0, nominal);
  const ok = actual === expected && logNum === actual && actual < nominal
    && floatNum === actual && stat === actual;
  check(name, ok, 'nominal ' + nominal + ' -> actual ' + actual + ' (expected ' + expected
    + '), log "' + line + '" (num ' + logNum + '), float ' + floatNum + ', stat +' + stat);
}

// F17 (28% band): every preconstructed label, plus the melee control.
mc131TurnCheck('MC131-F17 melee default label is scaled (10->8)',
  17, [foe('skeleton', 'Skeleton', 10, 6, 5)], 2, 10, 0, 'hits you for');
mc131TurnCheck('MC131-F17 archer shot label is scaled (10->8)',
  17, [foe('archer', 'Crypt Archer', 10, 8, 5)], 2, 10, 0, 'shoots you for');
mc131TurnCheck('MC131-F17 ogre slam label is scaled (15->11)',
  17, [foe('ogre', 'Crypt Ogre', 13, 6, 5)], 2, 15, 0, 'slams you for');
mc131TurnCheck('MC131-F17 slime spit label is scaled (2->1, residue pre-loaded)',
  17, [foe('slime', 'Slime', 10, 7, 5)], 2, 2, 10, 'spits acid');
mc131TurnCheck('MC131-F17 cultist fireball label is scaled (3->2, residue pre-loaded)',
  17, [foe('cultist', 'Ember Cultist', 10, 8, 5)], 3, 3, 10, 'fireball');
mc131TurnCheck('MC131-F17 sporefiend aura label is scaled (2->1, residue pre-loaded)',
  17, [foe('sporefiend', 'Sporefiend', 10, 7, 5)], 2, 2, 10, 'spores choke');
// Spore Mother aura at d=2 (aura only — at d=1 the melee hit follows).
mc131TurnCheck('MC131-F17 spore mother aura label is scaled (2->1, residue pre-loaded)',
  17, [foe('sporemother', 'The Spore Mother', 11, 7, 5, { boss: true, specialName: 'SPORE BURST', specialCycle: 6, specialRange: 1, specialBonus: 5 })], 1, 2, 10, 'spores choke');
// Telegraphed specials: turn 1 arms, turn 2 strikes. Duchess 8+6=14 -> 11.
(function () {
  setupPhase(17, [foe('duchess', 'The Drowned Duchess', 8, 6, 5, { boss: true, specialName: 'TIDAL SURGE', specialCycle: 5, specialRange: 1, specialBonus: 6 })], 5);
  G.enemyTurn(); // telegraph, no damage
  const armed = G.enemies[0].telegraph === true;
  const hpBefore = G.player.hp;
  const dtBefore = G.runStats.damageTaken;
  G.turnCount = 6;
  G.enemyTurn(); // strike
  const actual = hpBefore - G.player.hp;
  const stat = G.runStats.damageTaken - dtBefore;
  const fl = G.floats[G.floats.length - 1];
  const floatNum = fl ? parseInt(String(fl.text).replace(/[^0-9]/g, ''), 10) : null;
  const line = logLine('unleashes');
  check('MC131-F17 boss special label is scaled (14->11)',
    armed && actual === 11 && logNumOf(line) === actual && actual < 14 && floatNum === actual && stat === actual,
    'armed ' + armed + ', actual ' + actual + ', log "' + line + '", float ' + floatNum + ', stat +' + stat);
})();
// Bone King BONE SHATTER 6+4=10 -> 9 on F7 (10% band).
(function () {
  setupPhase(7, [foe('king', 'The Bone King', 6, 6, 5, { boss: true })], 4);
  G.enemyTurn(); // telegraph, no damage
  const armed = G.enemies[0].telegraph === true;
  const hpBefore = G.player.hp;
  const dtBefore = G.runStats.damageTaken;
  G.turnCount = 5;
  G.enemyTurn(); // strike
  const actual = hpBefore - G.player.hp;
  const stat = G.runStats.damageTaken - dtBefore;
  const fl = G.floats[G.floats.length - 1];
  const floatNum = fl ? parseInt(String(fl.text).replace(/[^0-9]/g, ''), 10) : null;
  const line = logLine('BONE SHATTER');
  check('MC131-F7 Bone King shatter label is scaled (10->9)',
    armed && actual === 9 && logNumOf(line) === actual && actual < 10 && floatNum === actual && stat === actual,
    'armed ' + armed + ', actual ' + actual + ', log "' + line + '", float ' + floatNum + ', stat +' + stat);
})();
// Wisp blast through the real onEnemyDeath call (F22, 28% band).
(function () {
  setupPhase(22, [], 2);
  preload(10); // residue 80: blast 4 -> 80+112=192 -> cut 1 -> 3
  const wisp = foe('wisp', 'Volatile Wisp', 10, 6, 5);
  G.enemies = [wisp];
  const hpBefore = G.player.hp;
  const dtBefore = G.runStats.damageTaken;
  G.onEnemyDeath(wisp, 6, 5);
  const actual = hpBefore - G.player.hp;
  const stat = G.runStats.damageTaken - dtBefore;
  const fl = G.floats[G.floats.length - 1];
  const floatNum = fl ? parseInt(String(fl.text).replace(/[^0-9]/g, ''), 10) : null;
  const line = logLine('explodes for');
  check('MC131-F22 wisp blast label is scaled (4->3, residue pre-loaded)',
    actual === 3 && logNumOf(line) === actual && actual < 4 && floatNum === actual && stat === actual,
    'actual ' + actual + ', log "' + line + '", float ' + floatNum + ', stat +' + stat);
})();
// Other bands: archer + ogre on F7 (10%), archer + ogre + aura on F22 (28%).
mc131TurnCheck('MC131-F7 archer shot label is scaled (10->9)',
  7, [foe('archer', 'Crypt Archer', 10, 8, 5)], 2, 10, 0, 'shoots you for');
mc131TurnCheck('MC131-F7 ogre slam label is scaled (15->14)',
  7, [foe('ogre', 'Crypt Ogre', 13, 6, 5)], 2, 15, 0, 'slams you for');
mc131TurnCheck('MC131-F7 slime spit label is scaled (2->1, residue pre-loaded)',
  7, [foe('slime', 'Slime', 10, 7, 5)], 2, 2, 9, 'spits acid');
mc131TurnCheck('MC131-F7 cultist fireball label is scaled (3->2, residue pre-loaded)',
  7, [foe('cultist', 'Ember Cultist', 10, 8, 5)], 3, 3, 9, 'fireball');
mc131TurnCheck('MC131-F22 archer shot label is scaled (10->8)',
  22, [foe('archer', 'Crypt Archer', 10, 8, 5)], 2, 10, 0, 'shoots you for');
mc131TurnCheck('MC131-F22 ogre slam label is scaled (15->11)',
  22, [foe('ogre', 'Crypt Ogre', 13, 6, 5)], 2, 15, 0, 'slams you for');
mc131TurnCheck('MC131-F22 sporefiend aura label is scaled (2->1, residue pre-loaded)',
  22, [foe('sporefiend', 'Sporefiend', 10, 7, 5)], 2, 2, 10, 'spores choke');
// Unscaled control: F5 has no dose, so the label is already right —
// no cut is expected here, so this check asserts exactness only.
(function () {
  setupPhase(5, [foe('archer', 'Crypt Archer', 10, 8, 5)], 2);
  const hpBefore = G.player.hp;
  G.enemyTurn();
  const actual = hpBefore - G.player.hp;
  const line = logLine('shoots you for');
  check('MC131-F5 archer shot label is exact with no dose (10->10)',
    actual === 10 && logNumOf(line) === 10, 'actual ' + actual + ', log "' + line + '"');
})();
// Controls that already agree pre-fix: float, stat and death attribution.
// (These PASS on the frozen tip too — they pin the defect to the log line.)
(function () {
  setupPhase(17, [foe('ogre', 'Crypt Ogre', 13, 6, 5)], 2);
  const hpBefore = G.player.hp;
  const dtBefore = G.runStats.damageTaken;
  G.enemyTurn();
  const actual = hpBefore - G.player.hp;
  const stat = G.runStats.damageTaken - dtBefore;
  const fl = G.floats[G.floats.length - 1];
  const floatNum = fl ? parseInt(String(fl.text).replace(/[^0-9]/g, ''), 10) : null;
  check('MC131-CTRL float + damageTaken already show scaled damage (ogre F17: 11)',
    actual === 11 && floatNum === 11 && stat === 11,
    'actual ' + actual + ', float ' + floatNum + ', stat +' + stat);
})();
(function () {
  setupPhase(17, [foe('ogre', 'Crypt Ogre', 13, 6, 5)], 2);
  G.player.hp = 5; G.player.maxhp = 1000;
  G.enemyTurn(); // lethal scaled slam (11)
  const src = G.runStats.lastDamageSource;
  check('MC131-CTRL death attribution already names the scaled killer (ogre)',
    G.gameState === 'dead' && src && src.kind === 'enemy' && src.name === 'Crypt Ogre',
    'gameState ' + G.gameState + ', src ' + JSON.stringify(src));
})();
(function () {
  setupPhase(22, [], 2);
  preload(10);
  const wisp = foe('wisp', 'Volatile Wisp', 10, 6, 5);
  G.enemies = [wisp];
  G.player.hp = 2; G.player.maxhp = 1000;
  G.onEnemyDeath(wisp, 6, 5); // lethal scaled blast (3)
  const src = G.runStats.lastDamageSource;
  check('MC131-CTRL death attribution already names the blast (kind=blast)',
    G.gameState === 'dead' && src && src.kind === 'blast' && src.name === 'Volatile Wisp',
    'gameState ' + G.gameState + ', src ' + JSON.stringify(src));
})();
// Accessibility: the log line IS the announcement — #log is
// aria-live=polite and enemyDamagePlayer never calls announce().
(function () {
  const html = gameHtml();
  const logLive = /<div id="log"[^>]*aria-live="polite"/.test(html);
  const src = script;
  const edpStart = src.indexOf('function enemyDamagePlayer');
  const edpEnd = src.indexOf('function bossEscapeExists');
  const edpBody = src.slice(edpStart, edpEnd);
  const noAnnounce = edpBody.indexOf('announce(') === -1;
  check('MC131-A11Y #log is the aria-live damage announcement surface',
    logLive && noAnnounce, 'log aria-live=polite: ' + logLive + '; enemyDamagePlayer calls announce: ' + !noAnnounce);
})();

// ============ MC-132 — Explicit attack classification ============
// The crowding gate infers "melee" as `dmg === e.atk || dmg === e.atk + 2`.
// Reproduction = exhaustive enumeration: every enemy type x every floor
// 16-25 x every difficulty (Delver 0.8 / Wanderer 1.0 / Nightmare 1.2,
// rounded exactly as applyDifficultyToEnemy does, plus the elite +2)
// x every damage source the type can produce at each distance. For each
// source the FULL gate predicate is modelled (in-phase, F16+, not a
// boss, dist===1, dmg equality) against the true classification
// (ordinary melee / heavy melee at dist 1). Any mismatch is ambiguity.
// The boss special (atk+bonus, bonus 5/6) and the Bone King shatter
// (atk+4) are boss-exempt, so the gate never sees them; the wisp blast
// runs outside enemy phases, so the flag is false there.
// RESULT on the frozen tip: ZERO mismatches — the inference is exact
// for the current table, so no replacement is made (see the evidence
// file). The enumeration stays as the regression lock: a future enemy
// whose aura / ranged shot / blast collides with atk or atk+2 at
// dist 1 fails this check instead of silently misclassifying.
(function () {
  const types = G.ENEMY_TYPES;
  const diffs = G.DIFFICULTIES.map((d) => ({ id: d.id, mult: d.enemyAtkMult }));
  const floors = [];
  for (let f = 16; f <= 25; f++) floors.push(f);
  let cases = 0;
  let mismatches = 0;
  const mismatchDetail = [];
  function gateDecides(e, dmg, d, inPhase, floor) {
    // The real gate, modelled exactly: mc9ArmbStrikeSuppressed.
    if (!inPhase) return false;
    if (typeof floor !== 'number' || floor < G.MC9_ARMB_FLOOR_MIN) return false;
    if (!e || e.boss) return false;
    if (d !== 1) return false;
    if (!(dmg === e.atk || dmg === e.atk + 2)) return false;
    return true;
  }
  for (const tname in types) {
    const def = types[tname];
    for (const f of floors) {
      const baseAtk = def.atk(f);
      for (const diff of diffs) {
        const scaledAtk = Math.max(1, Math.round(baseAtk * diff.mult));
        for (const elite of [false, true]) {
          const atk = elite ? scaledAtk + 2 : scaledAtk;
          const e = { type: tname, boss: !!def.boss, atk };
          // Damage sources this type can produce: [kind, dmg, dist, inPhase].
          const sources = [];
          if (def.boss) {
            sources.push(['melee', atk, 1, true]);
            const bonus = (tname === 'king') ? 4 : (G.BOSS_TABLE[f] ? G.BOSS_TABLE[f].specialBonus : 6);
            sources.push(['boss-special', atk + bonus, 1, true]);
          } else {
            sources.push(['melee', atk, 1, true]);
            if (tname === 'ogre') sources.push(['heavy-melee', atk + 2, 1, true]);
            if (tname === 'archer') sources.push(['ranged', atk, 2, true], ['ranged', atk, 3, true], ['ranged', atk, 4, true]);
            if (tname === 'slime') sources.push(['ranged', 2, 2, true], ['ranged', 2, 3, true]);
            if (tname === 'cultist') sources.push(['ranged', 3, 2, true], ['ranged', 3, 3, true]);
            if (tname === 'sporefiend') sources.push(['aura', 2, 1, true], ['aura', 2, 2, true]);
            if (tname === 'wisp') sources.push(['explosion', 4, 1, false]); // blast: outside any phase
          }
          for (const s of sources) {
            const kind = s[0], dmg = s[1], d = s[2], inPhase = s[3];
            const gated = gateDecides(e, dmg, d, inPhase, f);
            const shouldGate = inPhase && !e.boss && d === 1 && (kind === 'melee' || kind === 'heavy-melee');
            cases++;
            if (gated !== shouldGate) {
              mismatches++;
              if (mismatchDetail.length < 5) {
                mismatchDetail.push(tname + ' F' + f + ' ' + diff.id + (elite ? ' elite' : '')
                  + ' atk ' + atk + ' ' + kind + ' dmg ' + dmg + ' d' + d + ': gate ' + gated + ' vs should ' + shouldGate);
              }
            }
          }
        }
      }
    }
  }
  // The WS-3 bosses (BOSS_TABLE, not ENEMY_TYPES) on their floors in
  // range: melee + telegraphed special, plus the Spore Mother's aura.
  // All boss sources are exempt from the gate by e.boss, whatever the
  // damage number — the enumeration pins that exemption too.
  for (const f of [20, 25]) {
    const bdef = G.BOSS_TABLE[f];
    if (!bdef) continue;
    for (const diff of diffs) {
      const atk = Math.max(1, Math.round(bdef.atk * diff.mult));
      const e = { type: bdef.type, boss: true, atk };
      const sources = [
        ['melee', atk, 1, true],
        ['boss-special', atk + bdef.specialBonus, 1, true],
      ];
      if (bdef.type === 'sporemother') sources.push(['aura', 2, 2, true]);
      for (const s of sources) {
        const kind = s[0], dmg = s[1], d = s[2], inPhase = s[3];
        const gated = gateDecides(e, dmg, d, inPhase, f);
        const shouldGate = false; // bosses are always exempt
        cases++;
        if (gated !== shouldGate) {
          mismatches++;
          if (mismatchDetail.length < 5) {
            mismatchDetail.push(bdef.type + ' F' + f + ' ' + diff.id + ' atk ' + atk
              + ' ' + kind + ' dmg ' + dmg + ' d' + d + ': gate ' + gated + ' vs should ' + shouldGate);
          }
        }
      }
    }
  }
  check('MC132 enumeration: dmg-equality inference == true melee classification',
    mismatches === 0, cases + ' cases, ' + mismatches + ' mismatches'
    + (mismatchDetail.length ? ' | ' + mismatchDetail.join(' ; ') : ''));
})();
// Live probes for the boundary cases the enumeration flags as closest:
// the same enemy's aura must land while its melee is suppressed, a
// distant archer shot must land with the budget exhausted, and a wisp
// blast must land even with the phase flag set (its 4 never equals atk).
(function () {
  // Sporefiend (atk 1, NOT in the top-2 snapshot) adjacent, budget exhausted.
  setupPhase(21, [
    foe('skeleton', 'Skeleton', 10, 6, 5),
    foe('skeleton', 'Skeleton', 8, 4, 5),
    foe('sporefiend', 'Sporefiend', 1, 5, 6),
  ], 2);
  G.mc9ArmbBeginPhase();
  const aura = directHit(G.enemies[2], 2, 'The Sporefiend\'s spores choke you for 2.');
  check('MC132-LIVE sporefiend aura lands with budget exhausted (2, not suppressed)',
    aura.actual === 2, 'actual ' + aura.actual);
  const melee = directHit(G.enemies[2], 1);
  check('MC132-LIVE same sporefiend melee IS suppressed with budget exhausted (0)',
    melee.actual === 0, 'actual ' + melee.actual);
  const archer = foe('archer', 'Crypt Archer', 9, 8, 5);
  resetDose(21); // the aura probe above left residue in the F21 accumulator
  const shot = directHit(archer, 9, 'Crypt Archer shoots you for 9.');
  check('MC132-LIVE distant archer shot lands with budget exhausted (7, dose-cut from 9)',
    shot.actual === 7, 'actual ' + shot.actual + ' (dose oracle: ' + scaledHit(21, 0, 9) + ')');
  const wisp = foe('wisp', 'Volatile Wisp', 10, 6, 5);
  resetDose(21);
  const blast = directHit(wisp, 4, 'The Volatile Wisp explodes for 4!', 'blast');
  check('MC132-LIVE wisp blast lands with phase flag set (3, dose-cut from 4)',
    blast.actual === 3, 'actual ' + blast.actual + ' (dose oracle: ' + scaledHit(21, 0, 4) + ')');
})();

// ============ MC-133 — Actual melee intent ============
// CONFIRMED phenomenon: the phase-start snapshot can include adjacent
// enemies that then heal / burrow / rear up instead of striking, and
// they consume a strike slot while dealing no damage — the 3rd+ real
// striker stays crowded out. The DEFINED intended behaviour (locked
// by these checks): the cap is an UPPER BOUND on strikes per phase,
// not a guarantee of N strikes; the snapshot is taken at phase start
// from positions; a selected enemy that heals, burrows or rears
// wastes its slot; there is NO backfill. Backfilling would INCREASE
// incoming damage vs the frozen Wave 10 evidence (measured with
// slot-wasting in place) — a balance change needing measurement, so
// no code change is made here. FLAG to the coordinator (see evidence).
// Ogre (top atk, rears on odd turns) + 2 skeletons, F21 Wanderer cap 2.
(function () {
  setupPhase(21, [
    foe('ogre', 'Crypt Ogre', 20, 6, 5),
    foe('skeleton', 'Skeleton', 10, 4, 5),
    foe('skeleton', 'Skeleton', 8, 5, 6),
  ], 3); // odd turn: ogre rears, does not strike
  const hpBefore = G.player.hp;
  G.enemyTurn();
  const loss = hpBefore - G.player.hp;
  check('MC133 ogre rearing wastes its slot: only 1 strike lands (8, dose-cut from 10)',
    loss === 8, 'loss ' + loss);
  check('MC133 ogre rearing: the 3rd skeleton is still crowded out (log)',
    logLine('crowded out').indexOf('Skeleton') !== -1, '"' + logLine('crowded out') + '"');
  check('MC133 ogre rearing: the rear-up is logged, the ogre deals no damage',
    logLine('rears up').indexOf('Crypt Ogre') !== -1, '"' + logLine('rears up') + '"');
})();
(function () {
  setupPhase(21, [
    foe('ogre', 'Crypt Ogre', 20, 6, 5),
    foe('skeleton', 'Skeleton', 10, 4, 5),
    foe('skeleton', 'Skeleton', 8, 5, 6),
  ], 2); // even turn: ogre slams 22 -> 16, skeleton 10 -> 8
  const hpBefore = G.player.hp;
  G.enemyTurn();
  const loss = hpBefore - G.player.hp;
  check('MC133-CTRL ogre slamming on an even turn: both allowed strikes land (24 = 16+8)',
    loss === 24, 'loss ' + loss);
})();
// Acolyte (top atk) heals an injured ally instead of striking.
(function () {
  const ally = foe('skeleton', 'Skeleton', 10, 7, 5);
  ally.hp = 50;
  setupPhase(21, [
    foe('acolyte', 'Moss Acolyte', 20, 6, 5),
    foe('skeleton', 'Skeleton', 10, 4, 5),
    foe('skeleton', 'Skeleton', 8, 5, 6),
    ally,
  ], 2);
  const hpBefore = G.player.hp;
  G.enemyTurn();
  const loss = hpBefore - G.player.hp;
  check('MC133 acolyte healing wastes its slot: only 1 strike lands (8)',
    loss === 8, 'loss ' + loss);
  check('MC133 acolyte healing: the ally is mended for 4 (54/100)',
    ally.hp === 54, 'ally hp ' + ally.hp);
  check('MC133 acolyte healing: the 3rd skeleton is still crowded out (log)',
    logLine('crowded out').indexOf('Skeleton') !== -1, '"' + logLine('crowded out') + '"');
})();
(function () {
  const ally = foe('skeleton', 'Skeleton', 10, 7, 5);
  ally.hp = 50;
  setupPhase(10, [
    foe('acolyte', 'Moss Acolyte', 20, 6, 5),
    foe('skeleton', 'Skeleton', 10, 4, 5),
    foe('skeleton', 'Skeleton', 8, 5, 6),
    ally,
  ], 2);
  const hpBefore = G.player.hp;
  G.enemyTurn();
  const loss = hpBefore - G.player.hp;
  check('MC133-CTRL F10 (no cap): acolyte heals AND both skeletons strike (18)',
    loss === 18 && ally.hp === 54, 'loss ' + loss + ', ally hp ' + ally.hp);
})();
// Molefiend (top atk) burrows on 25% of turns instead of striking.
// Fixed seed sequence; run phases until both outcomes are observed.
(function () {
  let sawBurrow = false;
  let sawStrike = false;
  let phases = 0;
  for (let i = 0; i < 120 && !(sawBurrow && sawStrike); i++) {
    setupPhase(21, [
      foe('molefiend', 'Molefiend', 20, 6, 5),
      foe('skeleton', 'Skeleton', 10, 4, 5),
      foe('skeleton', 'Skeleton', 8, 5, 6),
    ], 2);
    G.RNG.setSeed(7000 + i); // molefiend acts first: its burrow roll is the first draw
    const hpBefore = G.player.hp;
    G.enemyTurn();
    const loss = hpBefore - G.player.hp;
    phases++;
    // Burrow: only the 10-atk skeleton strikes (8). Strike: molefiend
    // 20 -> 15 + skeleton 10 -> 7 = 22.
    if (loss === 8) sawBurrow = true;
    else if (loss === 22) sawStrike = true;
    else check('MC133 molefiend phase loss is one of the two expected totals', false, 'phase ' + i + ' loss ' + loss);
  }
  check('MC133 molefiend burrow wastes its slot on some phases (loss 8 seen)',
    sawBurrow, 'after ' + phases + ' phases');
  check('MC133 molefiend strikes on other phases (loss 22 seen)',
    sawStrike, 'after ' + phases + ' phases');
})();

// ============ MC-134 — Enemy-phase lifecycle ============
// The phase flag _mc9ArmbInPhase is set by mc9ArmbBeginPhase and cleared
// only at the end of a normally-completing enemyTurn. Every early
// return inside the loop (player death, lethal aura, nested terminal
// events) and every exception leaves it set, and neither resetRun nor
// descend() clears it — the flag's only reader (the crowding gate)
// also requires gameState === 'playing', so the stale flag is harmless
// TODAY, but the invariant "true only between mc9ArmbBeginPhase and
// enemyTurn end" is violated and any future damage call in that window
// would be wrongly gated. The fix (try/finally in enemyTurn + clears
// in resetRun/descend) makes the clearing unconditional.
(function () {
  // R1: lethal striker, then a second enemy's iteration returns early.
  setupPhase(21, [
    foe('skeleton', 'Skeleton', 10, 6, 5),
    foe('skeleton', 'Skeleton', 10, 4, 5),
  ], 2);
  G.player.hp = 5; G.player.maxhp = 1000;
  G.enemyTurn();
  check('MC134-R1 phase flag cleared after lethal early return (death mid-phase)',
    G.gameState === 'dead' && G._mc9ArmbInPhase === false,
    'gameState ' + G.gameState + ', _mc9ArmbInPhase ' + G._mc9ArmbInPhase);
  // R2: a new run must not inherit the stale flag.
  G.resetRun('knight', 999);
  check('MC134-R2 phase flag cleared by resetRun (new run after death)',
    G._mc9ArmbInPhase === false, '_mc9ArmbInPhase ' + G._mc9ArmbInPhase);
})();
(function () {
  // R3: an exception inside the phase (stepToward throws).
  setupPhase(21, [foe('skeleton', 'Skeleton', 10, 7, 5)], 2);
  const realStepToward = G.stepToward;
  G.stepToward = function () { throw new Error('injected-stepToward-failure'); };
  let threw = false;
  try { G.enemyTurn(); } catch (e) { threw = (e && e.message === 'injected-stepToward-failure'); }
  G.stepToward = realStepToward;
  check('MC134-R3 phase flag cleared after an exception inside enemyTurn',
    threw && G._mc9ArmbInPhase === false && G.stepToward === realStepToward,
    'threw ' + threw + ', _mc9ArmbInPhase ' + G._mc9ArmbInPhase + ', stepToward restored ' + (G.stepToward === realStepToward));
})();
(function () {
  // R4: lethal aura — the sporefiend branch returns early after the kill.
  setupPhase(21, [foe('sporefiend', 'Sporefiend', 10, 7, 5)], 2);
  G.player.hp = 1; G.player.maxhp = 1000;
  G.enemyTurn();
  check('MC134-R4 phase flag cleared after lethal aura early return',
    G.gameState === 'dead' && G._mc9ArmbInPhase === false,
    'gameState ' + G.gameState + ', _mc9ArmbInPhase ' + G._mc9ArmbInPhase);
})();
(function () {
  // R5 (control): a normally-completing phase clears the flag.
  setupPhase(21, [foe('skeleton', 'Skeleton', 10, 6, 5)], 2);
  G.enemyTurn();
  check('MC134-R5 phase flag cleared after normal completion (control)',
    G._mc9ArmbInPhase === false, '_mc9ArmbInPhase ' + G._mc9ArmbInPhase);
})();
(function () {
  // R6: a floor transition clears an injected stale flag.
  G.resetRun('knight', 4242);
  G._mc9ArmbInPhase = true; // injected stale state
  G.player.x = G.stairs.x; G.player.y = G.stairs.y;
  G.descend();
  check('MC134-R6 phase flag cleared by descend() (floor transition)',
    G.floorNum === 2 && G._mc9ArmbInPhase === false,
    'floorNum ' + G.floorNum + ', _mc9ArmbInPhase ' + G._mc9ArmbInPhase);
})();

// ============ MC-135 — Boss-floor generation recovery ============
// Contract under test (see the evidence file for the full contract):
//   1. A failed descend from a boss floor never leaves a permanent
//      boss-less, stair-less floor: the same boss floor regenerates
//      (existing path); if THAT fails too, a static arena — a bare
//      but valid boss floor built without the generator, the validator
//      or RNG — is built instead, so the player always has a boss to
//      kill and a way down.
//   2. No duplicated boss rewards / milestones: the original kill
//      pays exactly once (MC-086); the milestone is granted only once
//      the descend SUCCEEDS (it is not claimed for a floor the run is
//      still standing on — otherwise the recovery state fails
//      _validateSave, rules 3+5, and can never be suspended); the
//      arena boss is a distinct encounter whose single kill pays once.
//   3. No lost progress: HP / gold / kills / position survive the
//      recovery; floorsReached never credits the unentered floor.
//   4. Valid save representation: serialize + _validateSave passes
//      from the recovered state, and suspendRun accepts it.
// Failure injection (harness-only): validateFloor is stubbed —
// exactly the mc9-mc126-127.cjs technique.
function bossFloorRun(seed) {
  G.setDifficulty('wanderer');
  G.resetRun('knight', seed);
  G.floorNum = 5;
  G.genFloor();
  // Real-play progression history for F5 (a real descend would sync it).
  if (G.runStats) G.runStats.floorsReached = 5;
  const boss = G.enemies.filter((e) => e.boss);
  return boss;
}
function saveIsValid() {
  const json = G.serializeRun();
  if (!json) return { ok: false, reason: 'serializeRun returned null' };
  let parsed = null;
  try { parsed = JSON.parse(json); } catch (e) { return { ok: false, reason: 'serializeRun is not JSON' }; }
  const err = G._validateSave(parsed);
  return err ? { ok: false, reason: err } : { ok: true };
}
(function () {
  // Double failure: the F6 generation AND the F5 regeneration both fail.
  const bosses = bossFloorRun(135135);
  check('MC135-SETUP F5 boss floor built (exactly 1 king, no stairs)',
    bosses.length === 1 && bosses[0].type === 'king' && G.stairs === null,
    'bosses ' + bosses.length + ', stairs ' + JSON.stringify(G.stairs));
  const boss = bosses[0];
  const pxBefore = G.player.x, pyBefore = G.player.y;
  const hpBefore = G.player.hp, goldBefore = G.gold, killsBefore = G.kills;
  const kr = G.resolveKill(boss, boss.x, boss.y, {});
  check('MC135-SETUP boss kill resolves once (bossKilled, kills +1)',
    kr.bossKilled === true && G.kills === killsBefore + 1 && G.gold > goldBefore,
    'kills ' + G.kills + ', gold ' + goldBefore + ' -> ' + G.gold);
  const realValidate = G.validateFloor;
  G.validateFloor = () => ({ ok: false, reason: 'injected-mc135-double-failure' });
  G.onBossKilled(); // descend fails, regen fails, arena must save the run
  G.validateFloor = realValidate;
  const arenaBosses = G.enemies.filter((e) => e.boss);
  check('MC135-D1 double failure: floor stays 5 (no credit for unentered F6)',
    G.floorNum === 5, 'floorNum ' + G.floorNum);
  check('MC135-D2 double failure: exactly one boss of the right type returns',
    arenaBosses.length === 1 && arenaBosses[0].type === 'king',
    'bosses ' + arenaBosses.length + (arenaBosses[0] ? ' (' + arenaBosses[0].type + ')' : ''));
  check('MC135-D3 double failure: still a boss floor (no stairs)',
    G.stairs === null, 'stairs ' + JSON.stringify(G.stairs));
  check('MC135-D4 double failure: the recovered floor validates (real validator)',
    (function () { const v = G.validateFloor(); return v === true || (v && v.ok); })(),
    JSON.stringify(G.validateFloor()));
  const sv = saveIsValid();
  check('MC135-D5 double failure: the recovered state is a valid, suspendable save',
    sv.ok, sv.reason || 'valid');
  check('MC135-D6 double failure: the static arena is flagged (lastGenStaticArena)',
    G.lastGenStaticArena === true, 'lastGenStaticArena ' + G.lastGenStaticArena);
  check('MC135-D7 double failure: no progress lost (HP/gold/position intact)',
    G.player.hp === hpBefore && G.gold >= goldBefore && G.kills === killsBefore + 1
    && G.player.x === pxBefore && G.player.y === pyBefore,
    'hp ' + hpBefore + '->' + G.player.hp + ', gold ' + goldBefore + '->' + G.gold
    + ', kills ' + killsBefore + '->' + G.kills + ', pos (' + pxBefore + ',' + pyBefore + ')->(' + G.player.x + ',' + G.player.y + ')');
  check('MC135-D8 double failure: milestone NOT claimed while the run is still on F5',
    JSON.stringify(G.player.milestoneBoons) === JSON.stringify([]),
    'milestoneBoons ' + JSON.stringify(G.player.milestoneBoons));
  check('MC135-D9 double failure: the recovery is announced in the log',
    logLine('arena').length > 0,
    '"' + logLine('arena') + '"');
  check('MC135-D10 double failure: floorsReached never credits F6',
    G.runStats.floorsReached === 5, 'floorsReached ' + G.runStats.floorsReached);
  // The arena boss is a distinct encounter: re-kill it, descend for real.
  // (Guarded: on the frozen tip there is no arena boss — the D-checks
  // above already recorded that failure; do not crash the harness.)
  if (arenaBosses.length !== 1) {
    check('MC135-SETUP arena boss present for re-kill', false, 'bosses ' + arenaBosses.length);
  } else {
  const arenaBoss = arenaBosses[0];
  const kr2 = G.resolveKill(arenaBoss, arenaBoss.x, arenaBoss.y, {});
  check('MC135-SETUP arena boss kill resolves once (bossKilled)',
    kr2.bossKilled === true, 'bossKilled ' + kr2.bossKilled);
  G.onBossKilled(); // real validator restored: descend to F6 succeeds
  check('MC135-D11 re-kill descends to F6',
    G.floorNum === 6, 'floorNum ' + G.floorNum);
  check('MC135-D12 re-kill does NOT re-grant the F5 milestone',
    JSON.stringify(G.player.milestoneBoons) === JSON.stringify([5]),
    'milestoneBoons ' + JSON.stringify(G.player.milestoneBoons));
  check('MC135-D13 two boss instances slain (original + arena), each paid once',
    G.runStats.bossesSlain === 2, 'bossesSlain ' + G.runStats.bossesSlain);
  const grantAgain = G.grantMilestoneBoon(G.player, 5, {});
  check('MC135-D14 grantMilestoneBoon(5) refuses a second claim',
    grantAgain.granted === false && grantAgain.reason === 'already claimed',
    JSON.stringify(grantAgain));
  }
})();
(function () {
  // Single failure (control): the F6 generation fails, the F5
  // regeneration succeeds — the existing path, no arena. The recovery
  // state must STILL be a valid save (the milestone is not claimed
  // for a floor the run is still on).
  const bosses = bossFloorRun(135136);
  check('MC135-SETUP-2 F5 boss floor built (exactly 1 king)',
    bosses.length === 1 && bosses[0].type === 'king', 'bosses ' + bosses.length);
  const boss = bosses[0];
  G.resolveKill(boss, boss.x, boss.y, {});
  const realValidate = G.validateFloor;
  let calls = 0;
  G.validateFloor = function () {
    calls++;
    // Fail exactly one whole genFloor() call: 10 attempts + fallback.
    if (calls <= 11) return { ok: false, reason: 'injected-mc135-single-failure' };
    return realValidate();
  };
  G.onBossKilled(); // F6 gen fails; F5 regen succeeds
  G.validateFloor = realValidate;
  const regBosses = G.enemies.filter((e) => e.boss);
  check('MC135-S1 single failure: floor stays 5, boss regenerated',
    G.floorNum === 5 && regBosses.length === 1 && regBosses[0].type === 'king',
    'floorNum ' + G.floorNum + ', bosses ' + regBosses.length);
  check('MC135-S2 single failure: the static arena was NOT used',
    G.lastGenStaticArena === false, 'lastGenStaticArena ' + G.lastGenStaticArena);
  const sv = saveIsValid();
  check('MC135-S3 single failure: the recovered state is a valid save',
    sv.ok, sv.reason || 'valid');
  check('MC135-S4 single failure: milestone NOT claimed while the run is still on F5',
    JSON.stringify(G.player.milestoneBoons) === JSON.stringify([]),
    'milestoneBoons ' + JSON.stringify(G.player.milestoneBoons));
  // The re-kill after a single failure grants the milestone on the
  // successful retry — exactly once.
  const regBoss = G.enemies.filter((e) => e.boss)[0];
  G.resolveKill(regBoss, regBoss.x, regBoss.y, {});
  G.onBossKilled();
  check('MC135-S5 single failure: re-kill descends to F6 and grants F5 exactly once',
    G.floorNum === 6 && JSON.stringify(G.player.milestoneBoons) === JSON.stringify([5]),
    'floorNum ' + G.floorNum + ', milestoneBoons ' + JSON.stringify(G.player.milestoneBoons));
})();

// ---------- summary ----------
console.log('\nMC9-MC131-135: ' + passes.length + ' passed, ' + failures.length + ' failed.');
if (failures.length) {
  console.log('FAILURES:\n' + failures.map((f) => '  - ' + f).join('\n'));
  process.exit(1);
}
console.log('ALL MC131-135 CHECKS PASS');

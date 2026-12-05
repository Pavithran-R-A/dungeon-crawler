'use strict';
// THE MOSSY CRYPT — MC9 Addendum Group A live probe (MC-065 + MC-080).
//
// Revalidation instrument, NOT a game change. Drives REAL generated
// boss floors (Part D method) and open-arena duels with three policies:
//   DODGE — the duel harness's scripted counterplay (heal-first, then
//           step to max distance on a telegraph), the policy behind the
//           committed 1200/1200 arena figure.
//   BOT11 — the committed skilled bot v1.1 (stepSkilledV11): telegraph
//           dodge checked FIRST, before drink/bomb/attack.
//   BOT10 — the v1.0 control (stepSkilledV10): no telegraph dodge.
// and a synthetic blocked-escape probe (adds parked on every escape
// tile) that isolates the one case the open arena cannot produce.
//
// Per telegraph turn it records: escape tiles available (orthogonal
// neighbour tiles that are floor, unoccupied, and at d > specialRange
// from the boss), hero HP fraction (the DODGE heal-first trigger), the
// action's outcome (escaped / drank-and-ate-it / struck / fizzled /
// boss killed on the turn), and classifies every special strike as
// BLOCKED (0 escape tiles), DRINK-FIRST (hero drank at <=30% HP
// instead of stepping away), or OTHER (escape existed and the policy
// did not take it).
//
// Scope (diagnostic scale, paired seeds): arena bot duels 5 bosses x
// 3 difficulties x 4 classes x 10 seeds per bot version; real floors
// Wanderer/Knight/EXPECTED 10 seeds x 5 bosses per policy (DODGE /
// BOT11 / BOT10). EXPECTED loadout table copied from
// tests/harness/mc9-boss-balance.cjs (LOADOUTS.EXPECTED +
// applyLoadout) so the floor state matches Part D exactly.
// Writes verify/mc9-counterplay-live-probe-results.json.
// Exit 0 iff every attempt executed cleanly (no exception, no stall
// mis-recorded as a win); win counts are REPORT lines, not gates.
const fs = require('fs');
const path = require('path');
const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');

const BOSS_FLOORS = [5, 10, 15, 20, 25];
const BOSS_NAMES = { 5: 'Bone King', 10: 'Drowned Duchess', 15: 'Ember Matriarch', 20: 'Spore Mother', 25: 'Crypt Sovereign' };
const SPECIAL_NAMES = { 5: 'BONE SHATTER', 10: 'TIDAL SURGE', 15: 'EMBER NOVA', 20: 'SPORE BURST', 25: 'GRAVE CALL' };
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const ARENA_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const REAL_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const LOADOUT_EXPECTED = {
  5: { weapon: "Knight's Blade", relics: ["heart-vessel", "whetstone", "swift-boots", "lucky-coin"], potions: 2, bomb: 1, bandage: 1, smoke: 1 },
  10: { weapon: "Kingsbane", relics: ["heart-vessel", "bears-endurance", "whetstone", "sharp-edge", "swift-boots", "lucky-coin"], potions: 2, bomb: 1, bandage: 1, smoke: 1 },
  15: { weapon: "Doomhammer", relics: ["heart-vessel", "bears-endurance", "whetstone", "sharp-edge", "vampiric-fang", "swift-boots", "lucky-coin"], potions: 2, bomb: 1, bandage: 1, smoke: 1 },
  20: { weapon: "Hexed Halberd", relics: ["heart-vessel", "bears-endurance", "mossy-heart", "whetstone", "sharp-edge", "vampiric-fang", "swift-boots", "lucky-coin"], potions: 2, bomb: 1, bandage: 1, smoke: 1 },
  25: { weapon: "Bone King's Bane", relics: ["heart-vessel", "bears-endurance", "mossy-heart", "whetstone", "sharp-edge", "giants-belt", "vampiric-fang", "swift-boots"], potions: 2, bomb: 1, bandage: 1, smoke: 1 },
};

function weaponIdxByName(G, name) {
  for (let i = 0; i < G.WEAPONS.length; i++) if (G.WEAPONS[i].name === name) return i;
  throw new Error('unknown weapon: ' + name);
}
function applyExpectedLoadout(G, floor) {
  const L = LOADOUT_EXPECTED[floor];
  G.player.weaponIdx = weaponIdxByName(G, L.weapon);
  for (const id of L.relics) {
    const r = G.applyRelic(G.player, id);
    if (!r.ok) throw new Error('applyRelic failed: ' + id + ' (' + r.reason + ')');
  }
  G.player.hp = G.player.maxhp;
  G.player.potions = L.potions;
  G.player.consumables = { bomb: L.bomb, bandage: L.bandage, smoke: L.smoke };
}
function makeBossForFloor(G, floor) {
  let b;
  if (floor === 5) b = G.makeEnemy('king', 12, 10);
  else b = G.makeBoss(floor, 12, 10);
  return G.applyDifficultyToEnemy(b);
}
function bossRange(G, boss) {
  return (typeof boss.specialRange === 'number') ? boss.specialRange : 1;
}
// Orthogonal neighbour tiles the hero could step to this turn that
// would put it OUT of the special's range. (Same walkability rule the
// duel harness stepByDist uses: floor + unoccupied.)
function escapeTiles(G, boss) {
  const range = bossRange(G, boss);
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const out = [];
  for (const d of DIRS) {
    const nx = G.player.x + d[0], ny = G.player.y + d[1];
    if (!G.isFloor(nx, ny) || G.enemyAt(nx, ny)) continue;
    if (G.dist(nx, ny, boss.x, boss.y) > range) out.push([nx, ny]);
  }
  return out;
}
function tailText(G) {
  // Prefer the probe's full message capture when present: the game's
  // logMsg keeps only the last 4 lines, so a guarded 'falters' line
  // followed by 3+ add attacks is evicted before the probe reads it
  // (section C blocked-3: the strike-time guard fired — traced — but
  // the falter line was popped by the skeletons' messages, so the old
  // classifier read 'resolved' with faltered=false). The capture is
  // probe-only instrumentation; no game code changes.
  const msgs = G.__allMsgs || G.messages || [];
  return msgs.slice(-6).join(' | ');
}

// Boot the game with full message capture (see tailText note above).
function bootLogged() {
  const G = boot(script);
  const all = [];
  const orig = G.logMsg;
  G.logMsg = function (m) { all.push(m); return orig(m); };
  G.__allMsgs = all;
  return G;
}
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function stepByDist(G, boss, maximise) {
  let best = null, bestD = maximise ? -1 : 1e9;
  for (const d of DIRS4) {
    const nx = G.player.x + d[0], ny = G.player.y + d[1];
    if (!G.isFloor(nx, ny) || G.enemyAt(nx, ny)) continue;
    const dd = G.dist(nx, ny, boss.x, boss.y);
    if ((maximise && dd > bestD) || (!maximise && dd < bestD)) { bestD = dd; best = d; }
  }
  return best;
}
function bfsStep(G, tx, ty) {
  const sx = G.player.x, sy = G.player.y;
  if (sx === tx && sy === ty) return null;
  const startK = sx + ',' + sy;
  const parent = {};
  parent[startK] = null;
  const q = [[sx, sy]];
  let found = false;
  while (q.length && !found) {
    const cur = q.shift();
    for (let d = 0; d < 4; d++) {
      const nx = cur[0] + DIRS4[d][0], ny = cur[1] + DIRS4[d][1];
      const k = nx + ',' + ny;
      if (parent[k] !== undefined || !G.isFloor(nx, ny)) continue;
      parent[k] = cur[0] + ',' + cur[1];
      if (nx === tx && ny === ty) { found = true; break; }
      q.push([nx, ny]);
    }
  }
  const targetK = tx + ',' + ty;
  if (parent[targetK] === undefined) return null;
  let curK = targetK;
  while (parent[curK] !== startK) curK = parent[curK];
  const parts = curK.split(',');
  return [parseInt(parts[0], 10) - sx, parseInt(parts[1], 10) - sy];
}

// One hero turn under the DODGE script (harness Part B/D policy:
// heal first at <=30% HP, else step to max distance on a telegraph,
// else attack adjacent / close in). Returns 'acted' or 'noact'.
function dodgeAct(G, boss) {
  const d = G.dist(boss.x, boss.y, G.player.x, G.player.y);
  const lowHp = G.player.hp <= Math.max(1, Math.floor(G.player.maxhp * 0.3));
  if (lowHp && G.player.potions > 0) { G.dispatchAction('drink'); return 'drink'; }
  if (lowHp && G.player.potions === 0 && (G.player.consumables.bandage | 0) > 0) { G.dispatchAction('bandage'); return 'bandage'; }
  if (boss.telegraph) {
    const step = stepByDist(G, boss, true);
    if (step) { G.dispatchAction('move', { dx: step[0], dy: step[1] }); return 'dodge-step'; }
  }
  if (d === 1 && boss.hp <= 8 && (G.player.consumables.bomb | 0) > 0) { G.dispatchAction('bomb'); return 'bomb'; }
  if (d === 1) { G.dispatchAction('move', { dx: Math.sign(boss.x - G.player.x), dy: Math.sign(boss.y - G.player.y) }); return 'attack'; }
  const step = bfsStep(G, boss.x, boss.y);
  if (step) { G.dispatchAction('move', { dx: step[0], dy: step[1] }); return 'close'; }
  return 'noact';
}

// Shared attempt driver. `act` is (G, boss, ctx) => actionLabel.
// Instruments every turn on which the boss telegraph is set when the
// hero acts, and classifies the strike resolution.
function runAttempt(G, boss, floor, act, ctx, turnCap) {
  const floorAtStart = G.floorNum;
  const slain0 = G.runStats.bossesSlain;
  const taken0 = G.runStats.damageTaken;
  const tele = { events: 0, struck: 0, dodged: 0, killed: 0, blocked: 0, drinkFirst: 0, otherStruck: 0, escaped: 0, noEscapeAvailable: 0, guarded: 0 };
  const blockedCases = [];
  let turns = 0, iters = 0;
  const spName = SPECIAL_NAMES[floor];
  while (G.gameState === 'playing' && turns < turnCap && iters < turnCap + 200) {
    if (G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0) break;
    iters++;
    const teleSet = !!boss.telegraph;
    let pre = null;
    if (teleSet) {
      pre = {
        d: G.dist(boss.x, boss.y, G.player.x, G.player.y),
        escapes: escapeTiles(G, boss).length,
        hpFrac: +(G.player.hp / G.player.maxhp).toFixed(3),
        potions: G.player.potions,
      };
    }
    const tcBefore = G.turnCount;
    const label = act(G, boss, ctx);
    if (label === 'noact') break;
    // A merchant/shop-only call spends no turn: keep looping without
    // counting a turn (the bot's own loop does the same implicitly).
    if (G.turnCount === tcBefore) continue;
    turns++;
    if (pre) {
      tele.events++;
      if (G.enemies.indexOf(boss) === -1) { tele.killed++; continue; }
      const tail = tailText(G);
      if (/fizzles/.test(tail)) { tele.dodged++; if (G.dist(boss.x, boss.y, G.player.x, G.player.y) > bossRange(G, boss)) tele.escaped++; }
      // Strike-time guard (MC-065, both-guards tree): the special
      // faltered into a normal melee because the hero's escape had
      // closed — the special NEVER landed, so this is neither a strike
      // nor a dodge. Must be checked BEFORE the struck fallback below
      // (a falter also clears the telegraph, which the fallback would
      // misread as a strike).
      else if (/falters/.test(tail)) { tele.guarded++; }
      else if (new RegExp(spName).test(tail)) {
        tele.struck++;
        if (pre.escapes === 0) { tele.blocked++; tele.noEscapeAvailable++; blockedCases.push({ turn: turns, d: pre.d, hpFrac: pre.hpFrac, hero: [G.player.x, G.player.y], boss: [boss.x, boss.y] }); }
        else if (pre.hpFrac <= 0.3 && pre.potions > 0 && (label === 'drink' || label === 'bandage')) { tele.drinkFirst++; }
        else { tele.otherStruck++; blockedCases.push({ turn: turns, d: pre.d, escapes: pre.escapes, hpFrac: pre.hpFrac, label, kind: 'OTHER', hero: [G.player.x, G.player.y], boss: [boss.x, boss.y] }); }
      } else if (!boss.telegraph) { tele.struck++; tele.otherStruck++; blockedCases.push({ turn: turns, d: pre.d, escapes: pre.escapes, hpFrac: pre.hpFrac, label, kind: 'OTHER-nolog', hero: [G.player.x, G.player.y], boss: [boss.x, boss.y] }); }
      // else: telegraph still set (smoke skipped the enemy turn) — no
      // resolution this turn; do not count.
    }
  }
  const bossSlainFlag = G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0;
  let outcome;
  if (bossSlainFlag) outcome = (G.gameState === 'dead') ? 'slainThenDied' : 'bossSlain';
  else if (G.gameState === 'dead') outcome = 'dead';
  else if (G.gameState === 'won') outcome = 'bossSlain';
  else outcome = 'stalled';
  return { outcome, turns, damageTaken: G.runStats.damageTaken - taken0, tele, blockedCases };
}

const results = { meta: { branch: 'ws-mc9-counterplay', base: '1df2976', botVersion: bot.BOT_VERSION, date: new Date().toISOString() }, arena: [], real: [], blockedEscape: [] };
let errors = 0;

// ---------- (A) Arena bot duels ----------
console.log('=== (A) arena bot duels: BOT11 vs BOT10, EXPECTED, 10 seeds/cell ===');
for (const floor of BOSS_FLOORS) {
  for (const diff of DIFFS) {
    for (const cls of CLASSES) {
      for (const seed of ARENA_SEEDS) {
        for (const ver of ['BOT11', 'BOT10']) {
          try {
            const G = bootLogged();
            G.setDifficulty(diff);
            G.resetRun(cls, seed);
            G.RNG.setSeed(seed);
            G.floorNum = floor;
            G.grid = [];
            for (let y = 0; y < G.ROWS; y++) { G.grid.push([]); for (let x = 0; x < G.COLS; x++) G.grid[y].push(G.TILE_FLOOR); }
            const boss = makeBossForFloor(G, floor);
            G.enemies = [boss];
            G.items = []; G.stairs = null; G.traps = [];
            G.player.x = 11; G.player.y = 10;
            G.gameState = 'playing'; G.turnCount = 0;
            applyExpectedLoadout(G, floor);
            const ctx = { tradedFloor: 0, retreats: 0 };
            const act = (G2, b) => {
              if (ver === 'BOT11') { bot.stepSkilledV11(G2, ctx); return 'bot11'; }
              bot.stepSkilledV10(G2, ctx); return 'bot10';
            };
            const r = runAttempt(G, boss, floor, act, ctx, 200);
            results.arena.push({ floor, boss: BOSS_NAMES[floor], diff, class: cls, seed, policy: ver, outcome: r.outcome, turns: r.turns, damageTaken: r.damageTaken, tele: r.tele });
          } catch (e) { errors++; console.log('ERROR arena', floor, diff, cls, seed, ver, String(e && e.message || e)); }
        }
      }
    }
  }
  const a11 = results.arena.filter((r) => r.floor === floor && r.policy === 'BOT11');
  const a10 = results.arena.filter((r) => r.floor === floor && r.policy === 'BOT10');
  const sum = (rows) => ({ w: rows.filter((r) => r.outcome === 'bossSlain').length, n: rows.length, struck: rows.reduce((a, r) => a + r.tele.struck, 0), dodged: rows.reduce((a, r) => a + r.tele.dodged, 0), blocked: rows.reduce((a, r) => a + r.tele.blocked, 0) });
  console.log(BOSS_NAMES[floor].padEnd(20) + ' BOT11 ' + JSON.stringify(sum(a11)) + ' | BOT10 ' + JSON.stringify(sum(a10)));
}

// ---------- (B) Real floors, Wanderer/Knight/EXPECTED ----------
console.log('=== (B) real floors: DODGE vs BOT11 vs BOT10, wanderer/knight/EXPECTED, 10 seeds/boss ===');
for (const floor of BOSS_FLOORS) {
  for (const seed of REAL_SEEDS) {
    for (const ver of ['DODGE', 'BOT11', 'BOT10']) {
      try {
        const G = bootLogged();
        G.setDifficulty('wanderer');
        G.resetRun('knight', seed);
        G.RNG.setSeed(seed + 1000);
        G.floorNum = floor;
        G.genFloor();
        const boss = G.enemies.find((e) => e.boss);
        if (!boss) throw new Error('no boss on real floor ' + floor + ' seed ' + seed);
        applyExpectedLoadout(G, floor);
        G.gameState = 'playing';
        const ctx = { tradedFloor: 0, retreats: 0 };
        let act;
        if (ver === 'DODGE') act = (G2, b) => dodgeAct(G2, b);
        else if (ver === 'BOT11') act = (G2) => { bot.stepSkilledV11(G2, ctx); return 'bot11'; };
        else act = (G2) => { bot.stepSkilledV10(G2, ctx); return 'bot10'; };
        const r = runAttempt(G, boss, floor, act, ctx, 300);
        results.real.push({ floor, boss: BOSS_NAMES[floor], seed, policy: ver, outcome: r.outcome, turns: r.turns, damageTaken: r.damageTaken, tele: r.tele, blockedCases: r.blockedCases });
      } catch (e) { errors++; console.log('ERROR real', floor, seed, ver, String(e && e.message || e)); }
    }
  }
  for (const ver of ['DODGE', 'BOT11', 'BOT10']) {
    const rows = results.real.filter((r) => r.floor === floor && r.policy === ver);
    const w = rows.filter((r) => r.outcome === 'bossSlain').length;
    const struck = rows.reduce((a, r) => a + r.tele.struck, 0);
    const dodged = rows.reduce((a, r) => a + r.tele.dodged, 0);
    const blocked = rows.reduce((a, r) => a + r.tele.blocked, 0);
    const drinkFirst = rows.reduce((a, r) => a + r.tele.drinkFirst, 0);
    const other = rows.reduce((a, r) => a + r.tele.otherStruck, 0);
    const guarded = rows.reduce((a, r) => a + (r.tele.guarded || 0), 0);
    const ev = rows.reduce((a, r) => a + r.tele.events, 0);
    console.log(BOSS_NAMES[floor].padEnd(20) + ' ' + ver.padEnd(6) + ' W ' + w + '/10 struck ' + struck + ' dodged ' + dodged + ' events ' + ev + ' blocked ' + blocked + ' drinkFirst ' + drinkFirst + ' other ' + other + ' guarded ' + guarded);
  }
}

// ---------- (C) Synthetic blocked-escape probe ----------
// Hero adjacent, telegraph set, adds parked on escape tiles. Runs
// seeds 7-11 (one seed would correlate the 10% swift-boots dodge roll
// across all five bosses). Classifier: the special RESOLVED on the
// hero when the telegraph clears with the hero still in range and no
// fizzle line — whether the blow landed or the hero's dodge roll
// negated it ("You dodge the ... attack!"); damageTaken delta tells
// the two apart. A fizzle line means the hero escaped.
console.log('=== (C) synthetic blocked escape: hero adjacent, telegraph set, adds on escape tiles ===');
for (const floor of BOSS_FLOORS) {
  for (const seed of [7, 8, 9, 10, 11]) {
    for (const blockedCount of [0, 1, 2, 3]) {
      try {
        const G = bootLogged();
        G.setDifficulty('wanderer');
        G.resetRun('knight', seed);
        G.RNG.setSeed(seed);
        G.floorNum = floor;
        G.grid = [];
        for (let y = 0; y < G.ROWS; y++) { G.grid.push([]); for (let x = 0; x < G.COLS; x++) G.grid[y].push(G.TILE_FLOOR); }
        const boss = makeBossForFloor(G, floor);
        boss.telegraph = true; boss.alerted = true;
        G.enemies = [boss];
        G.items = []; G.stairs = null; G.traps = [];
        G.player.x = 11; G.player.y = 10; // d=1 west of boss (12,10)
        G.gameState = 'playing'; G.turnCount = 0;
        applyExpectedLoadout(G, floor);
        // Escape tiles from (11,10): (10,10) d=2, (11,9) d=2, (11,11) d=2.
        // Park adds on the first `blockedCount` of them.
        const esc = [[10, 10], [11, 9], [11, 11]];
        for (let i = 0; i < blockedCount; i++) {
          const a = G.makeEnemy('skeleton', esc[i][0], esc[i][1]);
          a.alerted = true;
          G.enemies.push(a);
        }
        const preEsc = escapeTiles(G, boss).length;
        const taken0 = G.runStats.damageTaken;
        const ctx = { tradedFloor: 0, retreats: 0 };
        const hx0 = G.player.x, hy0 = G.player.y;
        bot.stepSkilledV11(G, ctx);
        const dAfter = G.dist(boss.x, boss.y, G.player.x, G.player.y);
        const tail = tailText(G);
        const fizzled = /fizzles/.test(tail);
        // Strike-time guard (both-guards tree): a manually-set
        // telegraph with no escape now falters into a melee instead of
        // landing the special — record it separately from a landed
        // strike (the old 'resolved' also fires for a falter, since
        // the telegraph clears with the hero in range).
        const faltered = /falters/.test(tail);
        const resolved = !boss.telegraph && !fizzled && dAfter <= bossRange(G, boss);
        const dmg = G.runStats.damageTaken - taken0;
        results.blockedEscape.push({ floor, boss: BOSS_NAMES[floor], seed, blockedCount, escapeTilesBefore: preEsc, heroBefore: [hx0, hy0], heroAfter: [G.player.x, G.player.y], dAfter, resolved, fizzled, faltered, damageTaken: dmg });
        if (blockedCount === 3 || seed === 7) console.log(BOSS_NAMES[floor].padEnd(20) + ' seed ' + seed + ' blocked ' + blockedCount + ' escapesBefore ' + preEsc + ' hero ' + hx0 + ',' + hy0 + ' -> ' + G.player.x + ',' + G.player.y + ' dAfter ' + dAfter + ' resolved ' + resolved + ' fizzled ' + fizzled + ' faltered ' + faltered + ' dmg ' + dmg);
      } catch (e) { errors++; console.log('ERROR blocked', floor, seed, blockedCount, String(e && e.message || e)); }
    }
  }
}

const outDir = path.join(__dirname, '..', '..', 'verify');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'mc9-counterplay-live-probe-results.json'), JSON.stringify(results, null, 2));
console.log('\nerrors=' + errors + ' arena=' + results.arena.length + ' real=' + results.real.length + ' blocked=' + results.blockedEscape.length);
console.log('wrote verify/mc9-counterplay-live-probe-results.json');
process.exit(errors ? 1 : 0);

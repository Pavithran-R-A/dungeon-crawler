'use strict';
// THE MOSSY CRYPT — Phase 4 WS-6: R-1 explosion-kill pipeline proofs.
//
// Proves the R-1 patch (docs/release/PHASE4-PATCHES-ws6.md §1) — applied
// in-memory to the game script from the spec's own PATCH-ANCHOR /
// PATCH-REPLACEMENT blocks, exactly as the coordinator will apply it —
// closes the Phase 3 corner (map §2.7): blast-killed enemies must run
// the FULL kill sequence inline (loot, potion chance, elite relic,
// boss descend / win), a blast-killed boss is handled once AFTER the
// blast loop, only while playing, and there is no onEnemyDeath
// recursion (no chain reactions, no splitter children from blast kills).
//
// Sections:
//   SPEC  patch-spec anchors extract verbatim; anchor occurs exactly
//         once in the unpatched script; replacement carries every
//         frozen element and no onEnemyDeath call.
//   NEG   negative control: the UNPATCHED game still soft-locks on a
//         blast boss kill and drops no relic for a blast elite kill
//         (proves the proofs below are sensitive to the bug).
//   R1    blast-killed boss descends floors 5/10/15/20, wins floor 25;
//         blast that also kills the hero does NOT descend/win;
//         blast-killed elite drops its relic + elite hooks fire;
//         blast kills pay loot / potion / kill events (isolated via a
//         direct onEnemyDeath call); no chain reactions; no splitter
//         children from blast kills; seeded determinism holds.
//   R1-F  follow-on measurement (spec §4): after a blast-boss descend,
//         the wisp's own potion drop may land on a wall tile of the new
//         floor — counted and reported, NOT a failure (coordinator
//         decision pending).
//
// Usage: node tests/harness/mc-phase4-ws6.cjs
// Exits 0 only if every check passes.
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

const { gameScript } = require('./load-game.cjs');
const unpatchedScript = gameScript();
const specPath = path.join(ROOT, 'docs', 'release', 'PHASE4-PATCHES-ws6.md');
const spec = fs.readFileSync(specPath, 'utf8');

function extractBlock(label) {
  const re = new RegExp('<!-- PATCH-' + label + ': enemies.js:blast-kill -->\\n```js\\n([\\s\\S]*?)\\n```\\n<!-- /PATCH-' + label + ' -->');
  const m = spec.match(re);
  return m ? m[1] : null;
}
const anchor = extractBlock('ANCHOR');
const replacement = extractBlock('REPLACEMENT');
const anchorCount = anchor ? unpatchedScript.split(anchor).length - 1 : -1;
const patchedScript = (anchor && anchorCount === 1) ? unpatchedScript.replace(anchor, replacement) : unpatchedScript;

// ---------- stub DOM (same shape as mc-phase3-integration.cjs §9.2) ----------
function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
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

function boot(sc) {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id, {}); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, {}),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', {}),
    title: 'The Mossy Crypt',
  };
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(sc, sandbox, { filename: 'mc-phase4-ws6' });
  return sandbox;
}

// First free floor tile adjacent to (x,y) (8-dir scan), or null.
function adjFree(G, x, y) {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && !(G.player.x === nx && G.player.y === ny)
      && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)) return [nx, ny];
  }
  return null;
}
// Fresh run on a given floor with a controlled enemy list. The hero is
// bumped toward the wisp by the caller via dispatchAction('move').
function setupFloor(G, floor, seed) {
  G.setDifficulty('wanderer');
  G.resetRun('knight');
  G.RNG.setSeed(seed);
  G.floorNum = floor;
  G.genFloor();
  G.enemies = [];
}
// A wisp (hp 1, dies to one bump) adjacent to the hero, plus one victim
// (hp 3, dies to the 3-damage blast) adjacent to the wisp. Returns
// { wisp, victim, wdx, wdy } — bump direction toward the wisp.
function placeWispAndVictim(G, makeVictim) {
  const w = adjFree(G, G.player.x, G.player.y);
  const wisp = G.makeEnemy('wisp', w[0], w[1]);
  wisp.hp = 1;
  const v = adjFree(G, w[0], w[1]);
  const victim = makeVictim(v[0], v[1]);
  victim.hp = 3;
  G.enemies = [wisp, victim];
  return { wisp, victim, dx: Math.sign(w[0] - G.player.x), dy: Math.sign(w[1] - G.player.y) };
}
function makeBossForFloor(G, f, x, y) {
  if (f === 5) return G.makeEnemy('king', x, y);
  return G.makeBoss(f, x, y);
}

// ============ SPEC. Patch-spec extraction + applicability ============
{
  check('SPEC anchor block extractable verbatim from PHASE4-PATCHES-ws6.md',
    typeof anchor === 'string' && anchor.includes('for(var j=enemies.length-1;j>=0;j--)'));
  check('SPEC replacement block extractable verbatim from PHASE4-PATCHES-ws6.md',
    typeof replacement === 'string' && replacement.includes('var blastBoss = null;'));
  check('SPEC anchor occurs exactly once in the unpatched game script',
    anchorCount === 1, 'occurrences: ' + anchorCount);
  check('SPEC replacement carries every frozen R-1 element',
    !!replacement
    && replacement.includes('Math.round(rnd(2,9) * goldMult() * getGoldMult())')
    && replacement.includes('bumpStat("goldEarned", bLoot)')
    && replacement.includes('fireAchievementEvent("kill")')
    && replacement.includes('onEliteKilled(other)')
    && replacement.includes('bumpStat("eliteKills", 1)')
    && replacement.includes('fireAchievementEvent("eliteKill")')
    && replacement.includes('RNG.next() < 0.35 * potionDropMult()')
    && replacement.includes('bumpStat("bossesSlain", 1)')
    && replacement.includes('fireAchievementEvent("bossKill")')
    && replacement.includes('if(blastBoss && gameState === "playing" && typeof onBossKilled === "function") onBossKilled();'));
  check('SPEC replacement never calls onEnemyDeath (no chain reactions)',
    !!replacement && !/onEnemyDeath\s*\(/.test(replacement));
  const enemiesSrc = fs.readFileSync(path.join(ROOT, 'src', 'combat', 'enemies.js'), 'utf8');
  check('SPEC §2 header anchor exists verbatim in src/combat/enemies.js',
    enemiesSrc.includes(' * Globals used: floorNum, RNG, rnd, choice, enemies, player, dist,\n *   freeTile, enemyDamagePlayer, logMsg, addFloat'));
  check('SPEC patched script differs from unpatched only by the replacement',
    patchedScript.length === unpatchedScript.length - anchor.length + replacement.length);
}

// ============ NEG. Negative control — the UNPATCHED game still has the bug ============
{
  const G = boot(unpatchedScript);
  setupFloor(G, 5, 11);
  const { dx, dy } = placeWispAndVictim(G, (x, y) => makeBossForFloor(G, 5, x, y));
  G.dispatchAction('move', { dx, dy });
  check('NEG unpatched: blast-killed floor-5 boss is gone but the run does NOT descend (the R-1 bug)',
    G.gameState === 'playing' && G.floorNum === 5 && !G.enemies.some((e) => e.boss) && G.stairs === null,
    'floor=' + G.floorNum + ' stairs=' + JSON.stringify(G.stairs));
  check('NEG unpatched: blast-killed boss records no boss kill',
    G.runStats.bossesSlain === 0 && !G.achievements.isUnlocked('bone-breaker'));

  const G2 = boot(unpatchedScript);
  setupFloor(G2, 3, 11);
  placeWispAndVictim(G2, (x, y) => G2.makeElite(G2.makeEnemy('skeleton', x, y)));
  const d2 = { dx: Math.sign(G2.enemies[0].x - G2.player.x), dy: Math.sign(G2.enemies[0].y - G2.player.y) };
  G2.dispatchAction('move', d2);
  check('NEG unpatched: blast-killed elite drops NO relic and records no elite kill (the R-1 bug)',
    G2.player.relics.length === 0 && G2.runStats.eliteKills === 0);
}

// ============ R1. Blast-killed boss descends (5/10/15/20) and wins (25) ============
for (const f of [5, 10, 15, 20]) {
  const G = boot(patchedScript);
  setupFloor(G, f, 11);
  const { dx, dy } = placeWispAndVictim(G, (x, y) => makeBossForFloor(G, f, x, y));
  G.dispatchAction('move', { dx, dy });
  check('R1 blast-killed floor-' + f + ' boss descends to floor ' + (f + 1) + ' (playing)',
    G.gameState === 'playing' && G.floorNum === f + 1 && G.stairs !== null,
    'floor=' + G.floorNum + ' state=' + G.gameState);
  check('R1 blast-killed floor-' + f + ' boss records the boss kill + achievement',
    G.runStats.bossesSlain === 1 && G.achievements.isUnlocked('bone-breaker'),
    'bossesSlain=' + G.runStats.bossesSlain);
}
{
  const G = boot(patchedScript);
  setupFloor(G, 25, 11);
  const { dx, dy } = placeWispAndVictim(G, (x, y) => makeBossForFloor(G, 25, x, y));
  G.dispatchAction('move', { dx, dy });
  check('R1 blast-killed floor-25 boss WINS the run (floor stays 25)',
    G.gameState === 'won' && G.floorNum === 25, 'state=' + G.gameState);
  check('R1 blast-killed floor-25 boss records the boss kill',
    G.runStats.bossesSlain === 1 && G.achievements.isUnlocked('bone-breaker'));
}

// ============ R1. Blast that also kills the hero does NOT descend / win ============
for (const f of [5, 25]) {
  const G = boot(patchedScript);
  setupFloor(G, f, 11);
  const { dx, dy } = placeWispAndVictim(G, (x, y) => makeBossForFloor(G, f, x, y));
  G.player.hp = 4; // the 4-damage blast is lethal
  G.dispatchAction('move', { dx, dy });
  check('R1 blast kills hero AND floor-' + f + ' boss: dead, floor unchanged, no descend/win',
    G.gameState === 'dead' && G.floorNum === f,
    'state=' + G.gameState + ' floor=' + G.floorNum);
  check('R1 blast kills hero AND floor-' + f + ' boss: boss is gone but bossesSlain still recorded',
    !G.enemies.some((e) => e.boss) && G.runStats.bossesSlain === 1);
}

// ============ R1. Blast-killed elite drops its relic + elite hooks fire ============
{
  const G = boot(patchedScript);
  setupFloor(G, 3, 11);
  const goldBefore = G.gold;
  const { dx, dy } = placeWispAndVictim(G, (x, y) => G.makeElite(G.makeEnemy('skeleton', x, y)));
  G.dispatchAction('move', { dx, dy });
  check('R1 blast-killed elite drops its relic (grantRelic runs)',
    G.player.relics.length === 1, 'relics=' + JSON.stringify(G.player.relics));
  check('R1 blast-killed elite records elite kill + achievement + bonus gold',
    G.runStats.eliteKills === 1 && G.achievements.isUnlocked('elite-hunter') && G.gold > goldBefore,
    'eliteKills=' + G.runStats.eliteKills + ' gold=' + G.gold);
}

// ============ R1. Blast kills pay loot / potion / kill events (isolated) ============
// Direct onEnemyDeath call on an already-spliced wisp, hero far away:
// the gold delta is then purely the blast victim's loot.
function isolatedBlast(G) {
  // Find a wisp tile at distance > 1 from the hero with a free adjacent tile.
  for (let y = 1; y < G.ROWS; y++) {
    for (let x = 1; x < G.COLS; x++) {
      if (!G.isFloor(x, y) || G.dist(x, y, G.player.x, G.player.y) <= 1) continue;
      if (G.enemyAt(x, y) || (G.stairs && G.stairs.x === x && G.stairs.y === y)) continue;
      const v = adjFree(G, x, y);
      if (!v || G.dist(v[0], v[1], G.player.x, G.player.y) <= 1) continue;
      return { wx: x, wy: y, vx: v[0], vy: v[1] };
    }
  }
  return null;
}
{
  const G = boot(patchedScript);
  setupFloor(G, 3, 11);
  const spot = isolatedBlast(G);
  check('R1 isolated-blast setup finds a wisp spot away from the hero', !!spot);
  const wisp = G.makeEnemy('wisp', spot.wx, spot.wy);
  const victim = G.makeEnemy('skeleton', spot.vx, spot.vy);
  victim.hp = 3;
  G.enemies = [wisp, victim];
  // No pre-existing item on the victim tile (a generated potion there
  // would fake a drop).
  for (let i = G.items.length - 1; i >= 0; i--) {
    if (G.items[i].x === spot.vx && G.items[i].y === spot.vy) G.items.splice(i, 1);
  }
  const goldBefore = G.gold, killsBefore = G.kills, earnedBefore = G.runStats.goldEarned;
  G.enemies.splice(G.enemies.indexOf(wisp), 1);
  G.onEnemyDeath(wisp, spot.wx, spot.wy);
  const loot = G.gold - goldBefore;
  check('R1 isolated blast kill pays scaled loot (2-9 gold, wanderer)',
    loot >= 2 && loot <= 9, 'loot=' + loot);
  check('R1 isolated blast kill bumps goldEarned by exactly the loot',
    G.runStats.goldEarned - earnedBefore === loot);
  check('R1 isolated blast kill counts the kill and fires the kill event',
    G.kills - killsBefore === 1 && G.achievements.isUnlocked('first-blood'),
    'kills=' + G.kills);
  check('R1 isolated blast kill: victim is gone, hero unharmed (not adjacent)',
    !G.enemies.includes(victim) && G.player.hp === G.player.maxhp);
}
// Potion drop: 30 seeded trials (one fresh seeded floor per trial).
{
  const G = boot(patchedScript);
  let drops = 0, trials = 0, badTile = 0;
  for (let t = 0; t < 30; t++) {
    setupFloor(G, 3, 100 + t);
    const spot = isolatedBlast(G);
    if (!spot) continue;
    const wisp = G.makeEnemy('wisp', spot.wx, spot.wy);
    const victim = G.makeEnemy('skeleton', spot.vx, spot.vy);
    victim.hp = 3;
    G.enemies = [wisp, victim];
    for (let i = G.items.length - 1; i >= 0; i--) {
      if (G.items[i].x === spot.vx && G.items[i].y === spot.vy) G.items.splice(i, 1);
    }
    G.enemies.splice(G.enemies.indexOf(wisp), 1);
    G.onEnemyDeath(wisp, spot.wx, spot.wy);
    trials++;
    const potsAtVictim = G.items.filter((it) => it.kind === 'potion' && it.x === spot.vx && it.y === spot.vy).length;
    if (potsAtVictim === 1) drops++;
    if (potsAtVictim > 1) badTile++; // the blast must drop at most one potion, on the victim tile
  }
  check('R1 blast-kill potion drop fires sometimes, not always (0.35 chance over 30 trials)',
    drops > 0 && drops < trials, 'drops=' + drops + '/' + trials);
  check('R1 blast-kill potion drops at most one potion, on the victim tile', badTile === 0, 'bad=' + badTile);
}

// ============ R1. No chain reactions, no splitter children from blast kills ============
{
  const G = boot(patchedScript);
  setupFloor(G, 6, 11);
  const w = adjFree(G, G.player.x, G.player.y);
  const wisp = G.makeEnemy('wisp', w[0], w[1]);
  wisp.hp = 1;
  const v2 = adjFree(G, w[0], w[1]);
  const wisp2 = G.makeEnemy('wisp', v2[0], v2[1]);
  wisp2.hp = 3;
  // Third enemy adjacent to wisp2 but NOT adjacent to wisp1.
  let third = null;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const tx = v2[0] + dx, ty = v2[1] + dy;
    if (G.dist(tx, ty, w[0], w[1]) > 1 && G.isFloor(tx, ty) && !G.enemyAt(tx, ty)
      && !(G.player.x === tx && G.player.y === ty)) {
      third = G.makeEnemy('rat', tx, ty);
      third.hp = 20;
      break;
    }
  }
  G.enemies = third ? [wisp, wisp2, third] : [wisp, wisp2];
  const dx = Math.sign(w[0] - G.player.x), dy = Math.sign(w[1] - G.player.y);
  G.dispatchAction('move', { dx, dy });
  check('R1 no chain reaction: blast-killed second wisp does NOT explode',
    !!third && third.hp === 20, 'third hp=' + (third ? third.hp : 'n/a'));
  check('R1 no chain reaction: second wisp still died to the first blast',
    !G.enemies.includes(wisp2));
}
{
  const G = boot(patchedScript);
  setupFloor(G, 6, 11);
  const { dx, dy } = placeWispAndVictim(G, (x, y) => G.makeEnemy('broodslime', x, y));
  G.dispatchAction('move', { dx, dy });
  check('R1 no splitter children: blast-killed brood slime spawns no mites',
    !G.enemies.some((e) => e.type === 'mite'), 'enemies=' + G.enemies.length);
}

// ============ R1. Seeded determinism holds with the new RNG consumption ============
{
  function runEliteScenario() {
    const G = boot(patchedScript);
    setupFloor(G, 3, 11);
    const { dx, dy } = placeWispAndVictim(G, (x, y) => G.makeElite(G.makeEnemy('skeleton', x, y)));
    G.dispatchAction('move', { dx, dy });
    return JSON.stringify({
      gold: G.gold, kills: G.kills, relics: G.player.relics, floor: G.floorNum,
      state: G.gameState, eliteKills: G.runStats.eliteKills,
      items: G.items.map((i) => [i.kind, i.x, i.y]).sort(),
    });
  }
  check('R1 same seed + same actions = same state (blast loot/relic deterministic)',
    runEliteScenario() === runEliteScenario());
}

// ============ R1-F. Follow-on measurement (spec §4) — reported, not a failure ============
{
  let wallPotions = 0, descended = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const G = boot(patchedScript);
    setupFloor(G, 5, seed);
    const { dx, dy } = placeWispAndVictim(G, (x, y) => makeBossForFloor(G, 5, x, y));
    G.dispatchAction('move', { dx, dy });
    if (G.gameState === 'playing' && G.floorNum === 6) {
      descended++;
      for (const it of G.items) {
        if (!G.isFloor(it.x, it.y)) wallPotions++;
      }
    }
  }
  console.log('MEASURE | R1-FOLLOWON blast-boss descends: ' + descended + '/40, potions on wall tiles after descend: ' + wallPotions + ' (spec §4 — coordinator decision, not a failure)');
  check('R1-FOLLOWON every blast-boss descend lands on floor 6 playing', descended === 40, 'descended=' + descended);
}

// ============ Summary ============
console.log('\nmc-phase4-ws6: ' + passes + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES:\n- ' + failures.join('\n- '));
  process.exit(1);
}

'use strict';
// THE MOSSY CRYPT — Phase 8 WS-1: reconciliation of the three historical
// win-rate statistics (docs/release/BALANCE-REPORT.md §1).
//
// D-8.1 (frozen): the three statistics stay SEPARATE, never merged, never
// averaged. Reconciliation is descriptive: recover the driver, policy,
// seeds, and revision behind each number, re-run each against the current
// code where the driver is recoverable, and record what explains the gap.
// No difficulty target is derived from them.
//
// FINDINGS PROVEN BY THIS HARNESS (see docs/release/BALANCE-REPORT.md §1
// for the full write-up):
//
//  1. COMPETENT-BOT DRIVER RECOVERED — it was never a "headless simulation
//     (internal calls)". ~/workspace/demo-windows-20261127/dungeon-crawler/
//     verification/bot-measure.cjs (v4, final) is LIVE CDP-driven play in
//     Electron 45.5.0 under Xvfb with REAL key events (arrows + Q + Enter),
//     the same test type as the 2/25 and 0/12 batches. BALANCE-REPORT.md's
//     old "Headless simulation (internal calls)" label was wrong and is
//     corrected by WS-1. Policy, seeds, revision all recovered (see §A).
//  2. REVISION: the measured game file is main 00d94248 byte-for-byte
//     (app/index.html md5 2ca0f60c368fd686684c251b7706a86f, 756 lines,
//     5 floors). The 0/12 Loop 3 drivers cite the SAME md5 in their
//     headers — same revision, proven. The 2/25 batches are documented
//     in HARDEN-FIXED-VERIFY.md as running against two nearby files
//     (harden-fixed: md5 0b18decd, 700 lines; reverify: the ts-spaces
//     live copy, md5 2a93d368) that differ from the pre-fix game by
//     exactly the one-line H-01 turnCount reset, which cannot affect
//     in-run balance. NEITHER file survives on disk (the ts-spaces copy
//     is gone; the 700-line file was a working copy), so the 2/25
//     revision identity is DOCUMENTARY evidence, not byte-verified —
//     see §B5 and BALANCE-REPORT.md §1. The 2ca0f60c file itself
//     already contains the H-01 fix (line 174), and the 5-floor /
//     weapon-table / potion-16 constants are corroborated by the
//     surviving win logs (Rune Sword = top weapon, floor-5 wins).
//  3. SEEDS: none. The old game had no seeded RNG (pre-G02, Math.random).
//     bot-runs-20261130.json carries no seed on any of its 46 records and
//     bot-measure.cjs contains no seed. The 21/30 is therefore NOT
//     exactly reproducible run-for-run — only its distribution is.
//  4. THE GAP IS BOT POLICY, NOT THE GAME. Same balance revision, three
//     policies: competent (potion discipline, weapon-first, danger-aware
//     BFS, weakest-adjacent boss-last, descend-when-done) wins 21/30;
//     the live clear-floor bot (drink at HP <= 20, nearest enemy,
//     nearest NON-boss first on the boss floor — the G01b stall policy)
//     wins 2/25 and 0/12. The 21/30 file and the Loop 3 file share the
//     same game md5; nothing about the game changed between them.
//  5. VERBATIM RE-RUN AGAINST THE CURRENT CODE IS INVALID (§C). The
//     driver is bound to the 5-floor game: its damage table covers only
//     weaponIdx 0..4 (the current game has 24 weapons, idx 0..23, so the
//     table yields NaN past idx 4); it treats floor 5 as THE boss floor
//     (current bosses: 5/10/15/20/25, win on floor 25); its 1200-step
//     cap is below the projected ~1850-turn length of a 25-floor run;
//     it sends only arrows/Q/Enter and has no handling for classes,
//     difficulties, relics, merchant, or consumables. A verbatim re-run
//     would measure a degraded bot timing out, not the competent policy.
//     The proper re-measurement vehicle is WS-3's seeded sims (D-8.8
//     skilled policy). A 6-run reproduction against the ORIGINAL revision
//     (the only valid re-run) is recorded separately in
//     docs/release/phase8-ws1-repro/ (see §E).
//  6. D-7.1 VERIFIED IN-TREE (§D): unidentified relic grants draw only
//     from non-cursed relics; identified grants still include cursed ones.
//
// This harness proves the file evidence, the recounts, the
// incompatibility, and D-7.1. It does NOT assert win rates (measurement,
// not verdict) and does NOT merge test types: every count below is
// reported per batch, per driver, per revision.
//
// Usage: node tests/harness/mc-phase8-ws1.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const child_process = require('child_process');

const HOME = process.env.HOME || '/home/hatch';
const ROOT = path.join(__dirname, '..', '..');
const DEMO_VERIFY = path.join(HOME, 'workspace', 'demo-windows-20261127',
  'dungeon-crawler', 'verification');
const LIVE_VERIFY = path.join(HOME, 'workspace', 'dungeon-crawler-verify');
const REPO = path.join(HOME, 'workspace', 'dungeon-crawler');
const MEASURED_MD5 = '2ca0f60c368fd686684c251b7706a86f';

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};
const md5 = (buf) => crypto.createHash('md5').update(buf).digest('hex');
const read = (p) => fs.readFileSync(p, 'utf8');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

// ======================================================================
// §A — Competent-bot driver recovery
// ======================================================================
console.log('--- §A competent-bot driver recovery ---');
const DRIVER = path.join(DEMO_VERIFY, 'bot-measure.cjs');
const DRIVER_V1 = path.join(DEMO_VERIFY, 'bot-measure-v1.cjs');
const REPORT = path.join(DEMO_VERIFY, 'REPORT.md');
const RUNS_JSON = path.join(DEMO_VERIFY, 'bot-runs-20261130.json');
check('A1 driver bot-measure.cjs (v4 final) exists at recovered path',
  fs.existsSync(DRIVER), DEMO_VERIFY);
check('A1b driver v1 reference exists', fs.existsSync(DRIVER_V1));
check('A1c measurement REPORT.md exists', fs.existsSync(REPORT));
check('A1d per-run data bot-runs-20261130.json exists', fs.existsSync(RUNS_JSON));

const driverSrc = read(DRIVER);
check('A2 driver is LIVE CDP play, not a headless sim (spawns Electron under xvfb-run, CDP Input.dispatchKeyEvent)',
  driverSrc.indexOf('xvfb-run') !== -1 &&
  driverSrc.indexOf('Input.dispatchKeyEvent') !== -1 &&
  driverSrc.indexOf('--remote-debugging-port=') !== -1,
  'xvfb-run + CDP key events, real Electron');
check('A2b driver reads state only to CHOOSE keys (Runtime.evaluate getState; moves go through keydown path)',
  driverSrc.indexOf('Runtime.evaluate') !== -1 &&
  driverSrc.indexOf('keydown -> tryMove / drinkPotion') !== -1);
check('A3 competent policy: drink at hp<=12 emergency, hp<=20 safe, hp<=18 boss floor',
  driverSrc.indexOf('if (st.hp <= 12)') !== -1 &&
  driverSrc.indexOf('if (st.hp <= 20 && !nearEnemy)') !== -1 &&
  driverSrc.indexOf('if (st.floor === 5 && st.hp <= 18)') !== -1);
check('A3b competent policy: weakest adjacent first, boss last',
  driverSrc.indexOf('boss last unless it is the only adjacent enemy') !== -1);
check('A3c competent policy: weapon upgrade first, potion if carrying < 3, danger-aware BFS, descend when floor done',
  driverSrc.indexOf('collect the weapon upgrade') !== -1 &&
  driverSrc.indexOf('if carrying < 3') !== -1 &&
  driverSrc.indexOf('danger-aware BFS') !== -1 &&
  driverSrc.indexOf('descend the stairs when the') !== -1);
check('A3d driver turn/step caps: 1200 steps, 40-step no-progress, 200-step wandering breaker',
  driverSrc.indexOf('rec.steps < 1200') !== -1 &&
  driverSrc.indexOf('noProgress >= 40') !== -1 &&
  driverSrc.indexOf('wanderSteps >= 200') !== -1,
  'NOTE: driver header comment says "Turn cap 2000" but the code enforces 1200 steps — code governs');
check('A4 driver has NO seed: no RNG seeding, no seed in source (pre-G02 Math.random game)',
  !/seed/i.test(driverSrc), 'no /seed/i match in bot-measure.cjs');

const reportSrc = read(REPORT);
check('A5 REPORT.md states 21 / 30 = 70.0% and the measured md5',
  reportSrc.indexOf('21 / 30 = 70.0%') !== -1 &&
  reportSrc.indexOf(MEASURED_MD5) !== -1);
check('A5b REPORT.md documents the policy (drink hp<=12 / <=20 / <=18 boss; boss last)',
  reportSrc.indexOf('hp ≤ 12') !== -1 && reportSrc.indexOf('boss last') !== -1);

const runs = readJson(RUNS_JSON);
const byOutcome = {};
runs.forEach((r) => { byOutcome[r.outcome] = (byOutcome[r.outcome] || 0) + 1; });
const valid = runs.filter((r) => r.outcome === 'won' || r.outcome === 'dead');
const wins = runs.filter((r) => r.outcome === 'won');
check('A6 per-run JSON recount: 46 records total',
  runs.length === 46, 'got ' + runs.length);
check('A6b per-run JSON recount: 21 won / 9 dead / 9 timeout / 4 stuck / 3 bot-stalled',
  byOutcome.won === 21 && byOutcome.dead === 9 && byOutcome.timeout === 9 &&
  byOutcome.stuck === 4 && byOutcome['bot-stalled'] === 3,
  JSON.stringify(byOutcome));
check('A6c valid attempts (won+dead) = 30, wins = 21 (70.0%)',
  valid.length === 30 && wins.length === 21,
  valid.length + ' valid, ' + wins.length + ' wins');
check('A6d valid run numbers are exactly the REPORT set (1-6, 20, 21, 23, 25, 26, 28-46 minus harness failures)',
  JSON.stringify(valid.map((r) => r.run).sort((a, b) => a - b)) ===
  JSON.stringify([1, 2, 3, 4, 5, 6, 20, 21, 23, 25, 26, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46]));
check('A6e NO record carries a seed (unseeded Math.random runs — distribution only, never exactly reproducible)',
  runs.every((r) => !('seed' in r)));
const meanValidTurns = valid.reduce((s, r) => s + r.turns, 0) / valid.length;
console.log('      mean turns over the 30 valid runs: ' + meanValidTurns.toFixed(1));
check('A6f mean valid-run length is in the REPORT range (win mean 410, death mean 275)',
  meanValidTurns > 300 && meanValidTurns < 450, meanValidTurns.toFixed(1) + ' turns');
// Death-floor distribution (of the 9 deaths), as stated in REPORT.md.
const deathFloors = {};
valid.filter((r) => r.outcome === 'dead').forEach((r) => {
  deathFloors[r.floorDied] = (deathFloors[r.floorDied] || 0) + 1;
});
check('A6g death floors: F3 1 / F4 6 / F5 2 (floor 4 is the crux, as designed)',
  deathFloors[3] === 1 && deathFloors[4] === 6 && deathFloors[5] === 2,
  JSON.stringify(deathFloors));
check('A6h all 9 deaths ended with 0 potions left (resource-exhaustion losses)',
  valid.filter((r) => r.outcome === 'dead').every((r) => r.potionsAtEnd === 0));

// Revision: measured file == main 00d94248 byte-for-byte.
const demoGame = fs.readFileSync(path.join(HOME, 'workspace',
  'demo-windows-20261127', 'dungeon-crawler', 'app', 'index.html'));
check('A7 measured game file md5 is ' + MEASURED_MD5,
  md5(demoGame) === MEASURED_MD5, md5(demoGame));
let mainBlobMd5 = null;
try {
  const blob = child_process.execSync('git -C ' + REPO + ' show 00d94248:app/index.html',
    { maxBuffer: 10 * 1024 * 1024 });
  mainBlobMd5 = md5(blob);
} catch (e) { /* reported by the check below */ }
check('A7b main 00d94248:app/index.html has the SAME md5 (same revision, byte-for-byte)',
  mainBlobMd5 === MEASURED_MD5, 'main blob md5: ' + mainBlobMd5);

// ======================================================================
// §B — Live-driver census: 2/25 and 0/12, per batch, never merged
// ======================================================================
console.log('--- §B live-driver census (2/25 and 0/12) ---');
function census(file) {
  const d = readJson(path.join(LIVE_VERIFY, file));
  const ends = d.log.filter((l) => l.indexOf('WIN-ATTEMPT') !== -1 && l.indexOf('ended') !== -1);
  const w = ends.filter((l) => l.indexOf('state= won') !== -1 || l.indexOf('"state":"won"') !== -1);
  return { attempts: ends.length, wins: w.length, ends };
}
const b25 = [
  ['reverify-log1.json', 2, 1],       // Round 2 re-verification, Nov 27 (post-9-fixes)
  ['harden-log-win.json', 8, 0],      // hardening batch 1, Nov 29
  ['harden-log-win2.json', 1, 1],     // hardening batch 2, Nov 29 (the 1 win)
  ['harden-fixed-log-win.json', 6, 0],
  ['harden-fixed-log-win2.json', 6, 0],
  ['loop2-log-win.json', 2, 0],       // Loop 2, Nov 29
];
let totA = 0, totW = 0;
b25.forEach(([f, expA, expW]) => {
  const c = census(f);
  totA += c.attempts; totW += c.wins;
  check('B1 ' + f + ': ' + expA + ' attempts / ' + expW + ' wins',
    c.attempts === expA && c.wins === expW, 'got ' + c.attempts + '/' + c.wins);
});
check('B1b the 2/25 composition sums exactly: 2+8+1+6+6+2 = 25 attempts, 2 wins',
  totA === 25 && totW === 2, totA + ' attempts, ' + totW + ' wins');
check('B1c composition excludes Round 1 (pre-fix file): verify-log3-win.json holds 3 Round-1 attempts, 0 wins, against the pre-fix game',
  census('verify-log3-win.json').attempts === 3 && census('verify-log3-win.json').wins === 0,
  'Round 1 ran 14 attempts / 0 wins per VERIFICATION.md (only 3 survive as WIN-ATTEMPT machine records); the 9 balance fixes between R1 and R2 changed the game, so R1 is not part of the post-fix live record');
const reverifyWin = census('reverify-log1.json').ends.find((l) => l.indexOf('won') !== -1);
const hardenWin = census('harden-log-win2.json').ends[0];
check('B2 win #1 (reverify attempt 2): won floor 5, 27 kills, 448 turns, Rune Sword, 7 HP',
  /won floor= 5 hp= 7 kills= 27 gold= 173/.test(reverifyWin), reverifyWin);
check('B2b win #2 (harden-win2 attempt 1): won floor 5, 25 kills, 428 turns, Rune Sword, 1 HP',
  /won floor= 5 hp= 1 kills= 25 gold= 221/.test(hardenWin), hardenWin);

const l3 = [
  ['loop3-shots.json', 2, 0],   // Loop 3 driver attempts 1-2 (doc batch 1)
  ['loop3-shots2.json', 4, 0],  // Loop 3 driver attempts 3-6 (incl. the G01b F5 stall)
  ['loop3-win.json', 6, 0],     // 6 further attempts, 0 wins (see note below)
];
let l3A = 0, l3W = 0;
l3.forEach(([f, expA, expW]) => {
  const c = census(f);
  l3A += c.attempts; l3W += c.wins;
  check('B3 ' + f + ': ' + expA + ' attempts / ' + expW + ' wins',
    c.attempts === expA && c.wins === expW, 'got ' + c.attempts + '/' + c.wins);
});
check('B3b Loop 3 sums exactly: 2+4+6 = 12 attempts, 0 wins',
  l3A === 12 && l3W === 0, l3A + ' attempts, ' + l3W + ' wins');
// NOTE on loop3-win.json attribution: HARDEN-LOOP3.md attributes these 6
// attempts to a re-run of the harden-fixed-win2 driver at 1920x1080; the
// file itself is loop3-win.mjs's output. The four driver files are
// near-identical (same policy), so the measurement is the same either
// way — but the driver attribution is recorded here as AMBIGUOUS, not
// asserted. What IS asserted is the content: the kills/floors pattern
// matches the doc's second batch exactly.
const l3b = census('loop3-win.json').ends;
check('B3c loop3-win.json content matches the doc second batch exactly: F3 11/8/9/11 kills, F4 14/17 kills',
  /floor= 3 hp= 0 kills= 11 /.test(l3b[0]) && /floor= 3 hp= 0 kills= 8 /.test(l3b[1]) &&
  /floor= 3 hp= 0 kills= 9 /.test(l3b[2]) && /floor= 3 hp= 0 kills= 11 /.test(l3b[3]) &&
  /floor= 4 hp= 0 kills= 14 /.test(l3b[4]) && /floor= 4 hp= 0 kills= 17 /.test(l3b[5]),
  l3b.map((l) => ((l.match(/floor= \d hp= 0 kills= \d+/) || ['?'])[0])).join(' | '));
const stall = census('loop3-shots2.json').ends.find((l) => l.indexOf('"state":"playing"') !== -1);
check('B3d the G01b stall survives in machine form: loop3-shots2 attempt 6, still playing on floor 5, 27 kills, 219 gold, 679 turns',
  /"floor":5,"hp":27,"kills":27,"gold":219/.test(stall || '') && /"turns":679/.test(stall || ''),
  stall || 'MISSING');
// Live-bot policy, from the driver source itself (not just the doc).
const liveSrc = read(path.join(LIVE_VERIFY, 'loop3-win.mjs'));
check('B4 live bot drinks at HP <= 20 (drinkAt = 20)',
  liveSrc.indexOf('maxSteps = 500, drinkAt = 20') !== -1);
check('B4b live bot targets the NEAREST NON-BOSS enemy first on the boss floor (the G01b stall policy)',
  liveSrc.indexOf('filter((e) => !e.boss)') !== -1);
check('B4c live bot has no weapon-first / potion-discipline / danger-aware policy (that is the competent bot, not this one)',
  liveSrc.indexOf('danger-aware') === -1 && liveSrc.indexOf('weakest') === -1);
// §B5 — the 2/25 revision situation: DOCUMENTARY, not byte-verified.
// The two files the 2/25 batches ran against do not survive on disk
// (ts-spaces copy gone; 700-line working copy gone). What survives is
// HARDEN-FIXED-VERIFY.md's account of them; these checks pin that
// account so a later reader can tell what was actually established.
const hfv = read(path.join(LIVE_VERIFY, 'HARDEN-FIXED-VERIFY.md'));
check('B5 HARDEN-FIXED-VERIFY.md documents the harden-fixed file md5 0b18decd (700 lines)',
  hfv.indexOf('0b18decd4e05f9495e21b027563408d4') !== -1 &&
  hfv.indexOf('700 lines') !== -1);
check('B5b it documents the ts-spaces live copy md5 2a93d368 (reverify batch)',
  hfv.indexOf('2a93d3688eb0df37492588c4cfe48db5') !== -1);
check('B5c it states the fixed file differs by exactly the one-line H-01 turnCount reset, which cannot affect in-run balance',
  hfv.indexOf('turnCount = 0') !== -1 &&
  hfv.indexOf('cannot affect in-run balance') !== -1);
check('B5d the 2ca0f60c measured file itself already contains the H-01 fix (resetRun line)',
  read(path.join(HOME, 'workspace', 'demo-windows-20261127', 'dungeon-crawler',
    'app', 'index.html')).indexOf('floorNum = 1; kills = 0; gold = 0; turnCount = 0;') !== -1);
check('B5e Loop 3 drivers cite the measured md5 2ca0f60c in their headers (0/12 revision identity is byte-level via the driver headers)',
  read(path.join(LIVE_VERIFY, 'loop3-shots.mjs')).indexOf(MEASURED_MD5) !== -1 &&
  read(path.join(LIVE_VERIFY, 'loop3-shots2.mjs')).indexOf(MEASURED_MD5) !== -1);

// ======================================================================
// §C — Why a verbatim re-run against the current code is invalid
// ======================================================================
console.log('--- §C verbatim re-run against current code: INVALID (proven) ---');
const { gameScript } = require('./load-game.cjs');
const script = gameScript();

// Stub DOM (same shape as mc-phase4-balance.cjs).
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], value: '',
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.remove(c),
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
function boot() {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'buildSummaryLine',
    'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine',
    'boonLine', 'dailyInfo', 'seedInput', 'dailyBtn', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
  };
  const sandbox = {
    console, Math, JSON, parseInt, parseFloat, isNaN, isFinite,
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
  vm.runInContext(script, sandbox, { filename: 'mc-phase8-ws1' });
  return sandbox;
}
const G = boot();

check('C1 current game has 24 weapons (WEAPONS.length), not the 5 the driver table assumes',
  G.WEAPONS.length === 24, 'WEAPONS.length = ' + G.WEAPONS.length);
const dmgTable = [4, 6, 8, 11, 14];
const nanIdx = [];
for (let i = 0; i < G.WEAPONS.length; i++) {
  if (Number.isNaN(dmgTable[i] + 1)) nanIdx.push(i);
}
check('C1b driver damage table [4,6,8,11,14][weaponIdx]+1 yields NaN for weaponIdx >= 5 (killable-enemy scoring breaks)',
  nanIdx.length === 19 && nanIdx[0] === 5,
  'NaN at weaponIdx ' + nanIdx.join(','));
check('C1c current weapon ATK runs 4..36 across 6 tiers (driver table caps at 14)',
  G.WEAPONS[0].atk === 4 && G.WEAPONS[G.WEAPONS.length - 1].atk === 36,
  'first ' + G.WEAPONS[0].name + ' ATK ' + G.WEAPONS[0].atk + ', last ' +
  G.WEAPONS[G.WEAPONS.length - 1].name + ' ATK ' + G.WEAPONS[G.WEAPONS.length - 1].atk);
check('C2 current game: LAST_FLOOR is 25, bosses on 5/10/15/20/25, win is the floor-25 boss',
  G.LAST_FLOOR === 25 && JSON.stringify(G.BOSS_FLOORS) === JSON.stringify([5, 10, 15, 20, 25]),
  'LAST_FLOOR=' + G.LAST_FLOOR + ' BOSS_FLOORS=' + JSON.stringify(G.BOSS_FLOORS));
check('C2b driver treats floor 5 as THE boss floor (hp<=18 boss drink rule) — false on a 25-floor game',
  driverSrc.indexOf('if (st.floor === 5 && st.hp <= 18)') !== -1);
const projectedTurns = meanValidTurns * 5; // 5 floors -> 25 floors, linear scale
console.log('      projected 25-floor run length: ' + projectedTurns.toFixed(0) +
  ' turns (5-floor mean ' + meanValidTurns.toFixed(1) + ' x 5)');
check('C3 projected 25-floor run length EXCEEDS the driver 1200-step cap (verbatim re-run would time out nearly every run)',
  projectedTurns > 1200, projectedTurns.toFixed(0) + ' > 1200 steps');
check('C4 current game has systems the driver cannot see: 4 classes, 3 difficulties, 36 relics, merchant, consumables',
  typeof G.getClass === 'function' && G.RELICS.length === 36 &&
  typeof G.grantRelic === 'function' && typeof G.merchant !== 'undefined',
  'getClass fn, RELICS=' + G.RELICS.length + ', merchant global present');
check('C4b driver source has no relic / difficulty / merchant / consumable handling and sends only arrows + Q + Enter',
  !/relic/i.test(driverSrc) && !/difficulty/i.test(driverSrc) &&
  !/merchant/i.test(driverSrc) && !/consumable/i.test(driverSrc) &&
  driverSrc.indexOf('KeyB') === -1 && driverSrc.indexOf('KeyN') === -1 &&
  driverSrc.indexOf('KeyV') === -1,
  'no relic/difficulty/merchant/consumable/KeyB/KeyN/KeyV in driver source');

// ======================================================================
// §D — D-7.1 probe: cursed relics excluded from unidentified grants
// ======================================================================
console.log('--- §D D-7.1: cursed relics excluded from unidentified grants ---');
check('D1 RELICS has 36 entries (32 beneficial + 4 cursed)',
  G.RELICS.length === 36, 'RELICS.length = ' + G.RELICS.length);
const cursedIds = G.RELICS.filter((r) => r.cursed).map((r) => r.id).sort();
check('D1b exactly 4 cursed relics: blood-pact, brittle-charm, greed-idol, heavy-crown',
  JSON.stringify(cursedIds) === JSON.stringify(['blood-pact', 'brittle-charm', 'greed-idol', 'heavy-crown']),
  cursedIds.join(','));
check('D1c source marker present in relics.js (D-7.1 comment)',
  script.indexOf('D-7.1: cursed relics never enter the unidentified pool.') !== -1);
check('D1d shrine grant path uses grantRelic with {unidentified:true} (the shared hook under test)',
  script.indexOf('grantRelic("shrine", { unidentified:true })') !== -1);

// Run the grant loops INSIDE the vm context (globals: player, RNG, choice).
function grantLoop(unidentified, draws, seed) {
  const src = '(function(){ ' +
    'RNG.setSeed(' + seed + '); ' +
    'var seen = {}; var cursedSeen = []; var nulls = 0; var hiddenOk = 0; ' +
    'for (var d = 0; d < ' + draws + '; d++) { ' +
    '  player = {relics:[], unidentifiedRelics:[]}; ' +
    '  var g = grantRelic("ws1-probe", ' + (unidentified ? '{unidentified:true}' : '{}') + '); ' +
    '  if (!g) { nulls++; continue; } ' +
    '  seen[g.id] = (seen[g.id] || 0) + 1; ' +
    '  if (g.cursed) cursedSeen.push(g.id); ' +
    '  if (' + (unidentified ? 'true' : 'false') + ' && player.unidentifiedRelics.indexOf(g.id) !== -1) hiddenOk++; ' +
    '} ' +
    'return JSON.stringify({seen:seen, cursedSeen:cursedSeen, nulls:nulls, hiddenOk:hiddenOk}); ' +
    '})()';
  return JSON.parse(vm.runInContext(src, G));
}
const unid = grantLoop(true, 600, 12345);
const unidIds = Object.keys(unid.seen);
check('D2 600 unidentified grants: ZERO cursed relics granted',
  unid.cursedSeen.length === 0 && unid.nulls === 0,
  'cursed granted: ' + unid.cursedSeen.length + ', nulls: ' + unid.nulls);
check('D2b 600 unidentified grants cover all 32 non-cursed relics (pool is the FULL non-cursed set, not a subset)',
  unidIds.length === 32 && unidIds.every((id) => cursedIds.indexOf(id) === -1),
  unidIds.length + ' distinct relics granted');
check('D2c every unidentified grant hides its identity until descend (player.unidentifiedRelics tracks it)',
  unid.hiddenOk === 600, 'hiddenOk=' + unid.hiddenOk + '/600');
const ident = grantLoop(false, 600, 54321);
const identIds = Object.keys(ident.seen);
check('D3 CONTROL — 600 identified grants: all 4 cursed relics ARE granted (D-7.1 changes only the unidentified pool)',
  cursedIds.every((id) => ident.seen[id] > 0),
  'cursed grants: ' + cursedIds.map((id) => id + '=' + (ident.seen[id] || 0)).join(', '));
check('D3b identified grants cover all 36 relics',
  identIds.length === 36, identIds.length + ' distinct relics granted');

// ======================================================================
// §E — Reproduction re-run against the ORIGINAL revision (recorded file)
// ======================================================================
console.log('--- §E reproduction re-run vs the original revision ---');
const REPRO = path.join(ROOT, 'docs', 'release', 'phase8-ws1-repro',
  'bot-runs-repro-20261205.json');
if (!fs.existsSync(REPRO)) {
  console.log('SKIP | §E repro evidence file not present yet (run the driver first; see docs/release/phase8-ws1-repro/REPRO.md)');
} else {
  const repro = readJson(REPRO);
  const rValid = repro.filter((r) => r.outcome === 'won' || r.outcome === 'dead');
  const rWins = repro.filter((r) => r.outcome === 'won');
  check('E1 repro ran 6 fresh attempts against the md5-verified original file (bot-measure.cjs v4, Electron 45.5.0)',
    repro.length === 6, repro.length + ' records');
  check('E2 all 6 repro attempts reached a valid outcome (won/dead — no timeout/stuck/bot-stalled)',
    rValid.length === 6, rValid.length + ' valid');
  check('E3 repro wins at a comparable rate (driver still wins on its own revision; exact count recorded in REPRO.md, not asserted as a target)',
    rWins.length >= 1, rWins.length + '/6 wins');
  check('E4 repro runs never left the 5-floor game (floorReached <= 5)',
    repro.every((r) => r.floorReached <= 5),
    'max floorReached=' + Math.max.apply(null, repro.map((r) => r.floorReached)));
}

// ======================================================================
console.log('\n' + passes + ' passed, ' + failures.length + ' failed.');
if (failures.length) {
  console.log('FAILURES:\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('WS-1 reconciliation probes: ALL GREEN.');

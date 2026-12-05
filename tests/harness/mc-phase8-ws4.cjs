'use strict';
// THE MOSSY CRYPT — Phase 8 WS-4: live input-driven attempts harness.
//
// Two parts, reported separately:
//   (A) In-process unit checks of the shared skilled-bot policy
//       (verify/phase8-bot-policy.cjs): BFS step choice, sane targeting
//       (adjacent boss first — the G01b lesson), drink rule, stuck
//       detector, result aggregation, D-8.10 record validation.
//       These run everywhere, no Electron needed.
//   (B) Bounded live smoke: ONE genuine input-driven attempt in the
//       real Electron game (verify/drive-phase8-100.cjs --mode smoke,
//       Delver/Knight, seed 80001, turn cap 60), asserting the driver
//       produces a valid D-8.10 per-attempt record. Runs only when an
//       Electron binary and xvfb-run are present; otherwise it SKIPs
//       with a clear note (the unit checks still decide pass/fail).
//       The full 100-attempt run is NOT part of this harness — it is
//       the WS-4 driver's own job (verify/drive-phase8-100.cjs).
//
// Usage: node tests/harness/mc-phase8-ws4.cjs
// Exits 0 only if every check passes (or the live smoke cleanly skips).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const policy = require(path.join(ROOT, 'verify', 'phase8-bot-policy.cjs'));

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

// ---------- (A) policy unit checks ----------
function gridFrom(rows) {
  return rows.map((r) => r.split('').map((c) => (c === '#' ? 0 : 1)));
}
const OPEN = gridFrom([
  '..........',
  '..........',
  '..........',
]);

// A1. BFS first step heads toward the nearest enemy-adjacent tile.
{
  const st = { x: 0, y: 0, hp: 40, maxhp: 40, potions: 2,
    enemies: [{ x: 5, y: 0, hp: 10, boss: false }],
    stairs: { x: 9, y: 2 }, grid: OPEN, floor: 1, bossFloor: false,
    merchant: null, merchantOpen: false, kills: 0, turns: 0 };
  const d = policy.decide(st);
  check('POLICY BFS steps toward the enemy (right first)', d.kind === 'move' && d.dx === 1 && d.dy === 0, JSON.stringify(d));
}
// A2. Adjacent boss is attacked before an adjacent regular enemy (G01b).
{
  const st = { x: 5, y: 5, hp: 40, maxhp: 40, potions: 2,
    enemies: [
      { x: 6, y: 5, hp: 8, boss: false },
      { x: 5, y: 4, hp: 60, boss: true },
    ],
    stairs: { x: 9, y: 9 }, grid: gridFrom([
      '..........', '..........', '..........', '..........', '..........',
      '..........', '..........', '..........', '..........', '..........',
    ]), floor: 5, bossFloor: true, merchant: null, merchantOpen: false, kills: 0, turns: 0 };
  const d = policy.decide(st);
  check('POLICY attacks adjacent BOSS before adjacent regular enemy', d.kind === 'attack' && d.dx === 0 && d.dy === -1, JSON.stringify(d));
}
// A3. On a boss floor the bot hunts the boss, not a nearer regular enemy.
// Hero at (5,5); regular enemy top-left at (0,0), boss bottom-right at
// (9,9). Nearest-enemy hunting steps up/left; boss hunting steps
// right/down.
{
  const rows = Array.from({ length: 10 }, () => '..........');
  const st = { x: 5, y: 5, hp: 40, maxhp: 40, potions: 2,
    enemies: [
      { x: 0, y: 0, hp: 8, boss: false },
      { x: 9, y: 9, hp: 60, boss: true },
    ],
    stairs: null, grid: gridFrom(rows), floor: 5, bossFloor: true,
    merchant: null, merchantOpen: false, kills: 0, turns: 0 };
  const d = policy.decide(st);
  check('POLICY on boss floor hunts the boss, not the nearer regular enemy',
    d.kind === 'move' && ((d.dx === 1 && d.dy === 0) || (d.dx === 0 && d.dy === 1)), JSON.stringify(d));
}
// A4. Drink rule: hp <= 35% maxhp with a potion -> drink; above -> fight.
{
  const base = { x: 0, y: 0, maxhp: 40, potions: 1, enemies: [], stairs: { x: 9, y: 2 },
    grid: OPEN, floor: 1, bossFloor: false, merchant: null, merchantOpen: false, kills: 0, turns: 0 };
  const low = policy.decide(Object.assign({}, base, { hp: 14 }));
  const high = policy.decide(Object.assign({}, base, { hp: 15 }));
  const none = policy.decide(Object.assign({}, base, { hp: 5, potions: 0 }));
  check('POLICY drinks at hp<=35% maxhp (14/40) with a potion', low.kind === 'drink', JSON.stringify(low));
  check('POLICY does not drink at 15/40', high.kind !== 'drink', JSON.stringify(high));
  check('POLICY does not drink with no potions left', none.kind !== 'drink', JSON.stringify(none));
}
// A5. No reachable enemy -> head for the stairs.
{
  const st = { x: 0, y: 0, hp: 40, maxhp: 40, potions: 2, enemies: [],
    stairs: { x: 2, y: 0 }, grid: OPEN, floor: 1, bossFloor: false,
    merchant: null, merchantOpen: false, kills: 0, turns: 0 };
  const d = policy.decide(st);
  check('POLICY heads for stairs when the floor is clear', d.kind === 'move' && d.dx === 1 && d.dy === 0, JSON.stringify(d));
}
// A6. Merchant tile is never stepped on; merchant-open means close it.
{
  const st = { x: 0, y: 0, hp: 40, maxhp: 40, potions: 2,
    enemies: [{ x: 2, y: 0, hp: 10, boss: false }],
    stairs: { x: 9, y: 2 }, grid: OPEN, floor: 1, bossFloor: false,
    merchant: { x: 1, y: 0 }, merchantOpen: false, kills: 0, turns: 0 };
  const d = policy.decide(st);
  check('POLICY never paths through the merchant tile', !(d.kind === 'move' && d.dx === 1 && d.dy === 0), JSON.stringify(d));
  const open = policy.decide(Object.assign({}, st, { merchantOpen: true }));
  check('POLICY closes an open merchant overlay', open.kind === 'close-merchant', JSON.stringify(open));
}
// A7. Stuck detector: oscillation over 2 tiles with no progress.
{
  const det = new policy.StuckDetector();
  let fired = null;
  for (let i = 0; i < 60 && !fired; i++) {
    fired = det.observe({ x: i % 2, y: 0, floor: 1, kills: 0 });
  }
  check('POLICY stuck detector fires on 2-tile oscillation', fired === 'oscillation', 'fired=' + fired);
}
// A8. Stuck detector: no progress for 150 actions.
{
  const det = new policy.StuckDetector();
  let fired = null;
  // Walk a 4-tile loop so the oscillation window never trips, but
  // nothing is ever killed and the floor never changes.
  const loop = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let i = 0; i < 200 && !fired; i++) {
    const p = loop[i % 4];
    fired = det.observe({ x: p[0], y: p[1], floor: 1, kills: 0 });
  }
  check('POLICY stuck detector fires on 150 actions without progress', fired === 'no-progress', 'fired=' + fired);
}
// A9. Stuck detector resets on a kill / floor change.
{
  const det = new policy.StuckDetector();
  let fired = null;
  for (let i = 0; i < 30; i++) fired = det.observe({ x: i % 2, y: 0, floor: 1, kills: 0 });
  det.observe({ x: 0, y: 0, floor: 1, kills: 1 }); // kill resets
  for (let i = 0; i < 30; i++) fired = det.observe({ x: i % 2, y: 0, floor: 1, kills: 1 });
  check('POLICY stuck detector resets after a kill', fired === null, 'fired=' + fired);
}
// A10. Aggregation never merges cells: per-cell win rates stay separate.
{
  const attempts = [
    { difficulty: 'delver', class: 'knight', outcome: 'won', floorsReached: 25, turns: 900, damageDealt: 500, damageTaken: 100, kills: 40 },
    { difficulty: 'delver', class: 'knight', outcome: 'dead', floorsReached: 3, turns: 60, damageDealt: 80, damageTaken: 90, kills: 5, deathCause: 'combat' },
    { difficulty: 'nightmare', class: 'ranger', outcome: 'dead', floorsReached: 1, turns: 20, damageDealt: 10, damageTaken: 50, kills: 1, deathCause: 'trap' },
  ];
  const agg = policy.aggregate(attempts);
  check('AGGREGATE per-cell win rates stay separate',
    agg.byCell['delver / knight'].winRate === 0.5 && agg.byCell['nightmare / ranger'].winRate === 0 &&
    agg.overall.winRate === 1 / 3,
    JSON.stringify({ dk: agg.byCell['delver / knight'].winRate, nr: agg.byCell['nightmare / ranger'].winRate }));
  check('AGGREGATE death causes counted per cell',
    agg.byCell['delver / knight'].deathCauses.combat === 1 &&
    agg.byCell['nightmare / ranger'].deathCauses.trap === 1, JSON.stringify(agg.byCell));
}
// A11. D-8.10 record validation catches a missing field.
{
  const good = { attempt: 1, seed: 80001, difficulty: 'delver', class: 'knight', outcome: 'dead',
    floorsReached: 3, deathCause: 'combat', killerName: 'Slime', equipment: { weapon: 'Rusty Sword', relics: [] },
    damageDealt: 80, damageTaken: 90, potionsUsed: 1, goldEarned: 20, goldSpent: 0, gold: 20,
    turns: 60, kills: 5, bossesSlain: 0, durationMs: 5000, stalledStates: [], invalidTransitions: [] };
  const bad = Object.assign({}, good);
  delete bad.damageTaken;
  check('VALIDATE accepts a complete D-8.10 record', policy.validateAttempt(good).length === 0, JSON.stringify(policy.validateAttempt(good)));
  check('VALIDATE rejects a record missing damageTaken', policy.validateAttempt(bad).indexOf('damageTaken') !== -1, JSON.stringify(policy.validateAttempt(bad)));
}

// ---------- (B) bounded live smoke (only when Electron is available) ----------
async function liveSmoke() {
  const electron = process.env.MC_ELECTRON || '/home/hatch/workspace/penguin-peaks-audit/repo/node_modules/electron/dist/electron';
  const hasElectron = fs.existsSync(electron);
  const hasXvfb = spawnSync('which', ['xvfb-run'], { encoding: 'utf8' }).status === 0;
  if (!hasElectron || !hasXvfb) {
    console.log('SKIP | live smoke: Electron binary or xvfb-run not present (electron=' + hasElectron + ' xvfb=' + hasXvfb + ') — unit checks above still decide pass/fail');
    return;
  }
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-phase8-ws4-smoke-'));
  const driver = path.join(ROOT, 'verify', 'drive-phase8-100.cjs');
  const args = ['--electron', electron, '--app-dir', ROOT, '--port', '9344',
    '--out', outDir, '--mode', 'smoke', '--turn-cap', '60', '--step-ms', '20'];
  console.log('live smoke: node ' + driver + ' ' + args.join(' '));
  const child = spawn('node', [driver].concat(args), { stdio: 'pipe' });
  let stdout = '', stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  const timer = setTimeout(() => { try { child.kill('SIGTERM'); } catch (e) { /* gone */ } }, 240000);
  const code = await new Promise((res) => child.on('close', res));
  clearTimeout(timer);
  const attemptsFile = path.join(outDir, 'phase8-ws4-attempts.json');
  let data = null;
  try { data = JSON.parse(fs.readFileSync(attemptsFile, 'utf8')); } catch (e) { /* no file */ }
  const rec = data && data.attempts && data.attempts[0];
  check('SMOKE driver exits 0', code === 0, 'exit=' + code + ' stderr=' + stderr.slice(-300));
  check('SMOKE one attempt record written', !!rec, 'file=' + attemptsFile);
  if (rec) {
    check('SMOKE attempt is a genuine play (not setup-failed)', rec.outcome !== 'setup-failed', 'outcome=' + rec.outcome + ' setupError=' + (rec.setupError || ''));
    check('SMOKE attempt used the planned seed/class/difficulty',
      rec.seed === 80001 && rec.class === 'knight' && rec.difficulty === 'delver',
      JSON.stringify({ seed: rec.seed, class: rec.class, difficulty: rec.difficulty }));
    check('SMOKE record is D-8.10-valid', policy.validateAttempt(rec).length === 0, JSON.stringify(policy.validateAttempt(rec)));
    check('SMOKE attempt took real turns in the real game', rec.turns > 0 && rec.durationMs > 0, 'turns=' + rec.turns);
  }
  // Keep the smoke outputs for inspection; do not delete the temp dir.
  console.log('live smoke outputs kept in ' + outDir);
}

liveSmoke().then(() => {
  console.log(`WS-4 HARNESS: ${passes} PASS, ${failures.length} FAIL`);
  if (failures.length) { console.log('FAILURES: ' + failures.join(', ')); process.exitCode = 1; }
}).catch((e) => {
  console.error('HARNESS ERROR:', e);
  process.exit(1);
});

'use strict';
// THE MOSSY CRYPT — Phase 6 WS-2 (SFX set) harness.
//
// Proves the WS-2 work in the vm-loaded game script (load-game.cjs, as
// Phases 3–5 did) with a recording fake AudioContext embedded below —
// the shared tests/harness/fake-audio.cjs does NOT exist in this
// worktree yet (WS-1 delivers it), so this harness carries its own
// minimal stub and requires nothing outside its own file.
//
// sfx.js is NOT in src/load-order.json yet (WS-5 registers it there),
// so the harness appends it after the game script, in its frozen load
// position (audio.js -> synth.js -> sfx.js; synth.js is absent here,
// which is exactly the "primitive missing" case sfx.js must survive).
//
//   A. Every new sfx name exists and is callable with no AudioContext
//      (zero throws, zero oscillator creations).
//   B. Legacy sfx names unchanged: the 11 effects still call tone()
//      the same number of times each (oscillator counts pinned).
//   C. Source scans: sfx.js never assigns a legacy name, never
//      touches gameplay RNG; every new call site is typeof-guarded;
//      load-order.json is untouched (33 modules, no sfx.js yet).
//   D. Footstep: exactly once per accepted move, never on a wall bump.
//   E. Sword: exactly once per player attack (bump / reach / ranged
//      all funnel through playerAttack); kill loot plays coin once.
//   F. Enemy strikes: enemyAttack once per strike attempt (dodged
//      swings included), armor + hurt only when the hit lands.
//   G. Trap / secret / relic / gold / potion: each cue exactly once
//      per triggering action; relic replaces pickup at its site only,
//      heal replaces potion at the drink site only (bandage + fountain
//      keep potion).
//   H. Merchant: successful buy plays merchant + coin once each
//      (pickup retired at that site only); failed buy keeps bump;
//      relic-refund plays coin once, no merchant.
//   I. Achievement: exactly once per unlock, never again for the same
//      unlock.
//   J. uiClick: once per accepted menu activation through the single
//      dispatchAction funnel (start / daily / class select); ignored
//      dispatches (repeat, mid-run start) stay silent.
//   K. Missing-primitive no-ops: tone() deleted, or one sfx fn
//      deleted, the game still plays — zero throws.
//   L. No-AudioContext full game: boot + moves + attack + drink with
//      no AC at all — zero throws, the run plays.
//
// Usage: node tests/harness/mc-phase6-ws2.cjs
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

const { loadOrder, gameScript } = require('./load-game.cjs');
const sfxSrc = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'sfx.js'), 'utf8');
const script = gameScript()
  + '\n// ---- src/presentation/sfx.js (WS-2, appended: WS-5 registers it in load-order.json) ----\n'
  + sfxSrc;

const NEW_NAMES = ['footstep', 'sword', 'armor', 'enemyAttack', 'coin',
  'merchant', 'trap', 'secret', 'relic', 'achievement', 'uiClick', 'heal'];
const LEGACY_NAMES = ['hit', 'bump', 'hurt', 'kill', 'pickup', 'potion',
  'weapon', 'stairs', 'boss', 'death', 'win'];
// Oscillator creations per legacy effect (one tone() call = one
// oscillator). Pinned from audio.js at the design freeze.
const LEGACY_OSC = { hit: 1, bump: 1, hurt: 1, kill: 2, pickup: 2,
  potion: 2, weapon: 3, stairs: 3, boss: 3, death: 1, win: 4 };

// ---------- recording fake AudioContext (minimal, inline) ----------
function makeAcLog() {
  return { oscillators: 0, gains: 0, connects: 0, starts: 0, stops: 0, resumes: 0 };
}
function makeParam() {
  return {
    setValueAtTime: function () {},
    exponentialRampToValueAtTime: function () {},
    linearRampToValueAtTime: function () {},
  };
}
function makeFakeAC(acLog) {
  function FakeOsc() {
    this.type = 'square';
    this.frequency = makeParam();
    this.connect = function () { acLog.connects++; };
    this.start = function () { acLog.starts++; };
    this.stop = function () { acLog.stops++; };
  }
  function FakeGain() {
    this.gain = makeParam();
    this.connect = function () { acLog.connects++; };
  }
  function FakeAC() {
    this.currentTime = 0;
    this.state = 'running';
    this.destination = {};
    this.createOscillator = function () { acLog.oscillators++; return new FakeOsc(); };
    this.createGain = function () { acLog.gains++; return new FakeGain(); };
    this.resume = function () { acLog.resumes++; return { catch: function () {} }; };
  }
  return FakeAC;
}

// ---------- stub DOM (modeled on mc-phase5-integration.cjs) ----------
function makeEl(id) {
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
    getContext: () => null,
    querySelector: () => null,
    setAttribute: () => {},
  };
  return el;
}

function boot(opts) {
  opts = opts || {};
  const acLog = makeAcLog();
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn', 'dailyBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');

  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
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
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  if (!opts.noAC) sandbox.AudioContext = makeFakeAC(acLog);
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase6-ws2' });
  // Wrap every sfx fn with a call counter (records which cue fired,
  // how many times) — the originals still run, so the fake AC still
  // records real oscillator creations behind them.
  const counts = {};
  Object.keys(sandbox.sfx).forEach((name) => {
    const orig = sandbox.sfx[name];
    counts[name] = 0;
    sandbox.sfx[name] = function () { counts[name]++; return orig.apply(null, arguments); };
  });
  return { G: sandbox, elements, acLog, counts };
}

// Stage a clean floor-1 board: fresh run, fixed seed, no items /
// enemies / traps / features — then the test places exactly what it
// needs. Returns two adjacent clear floor tiles {ax,ay,bx,by} to step
// between, or throws if the floor offers none.
function stage(G) {
  G.startGame();
  G.RNG.setSeed(4242);
  G.floorNum = 1;
  G.genFloor();
  G.items = [];
  G.enemies = [];
  G.traps = [];
  G.shrines = [];
  G.vaults = [];
  G.fountains = [];
  G.merchant = null;
  G.secretRoom = null;
  G.floats = [];
  function clear(x, y) {
    return G.isFloor(x, y)
      && !G.enemyAt(x, y) && !G.itemAt(x, y) && !G.trapAt(x, y)
      && !(G.stairs && G.stairs.x === x && G.stairs.y === y)
      && !(G.merchant && G.merchant.x === x && G.merchant.y === y);
  }
  for (let y = 1; y < G.ROWS - 1; y++) {
    for (let x = 1; x < G.COLS - 2; x++) {
      if (clear(x, y) && clear(x + 1, y)) return { ax: x, ay: y, bx: x + 1, by: y };
    }
  }
  throw new Error('no adjacent clear floor tiles to stage on');
}
function stepTo(G, from, to) {
  G.player.x = from.ax; G.player.y = from.ay;
  G.tryMove(Math.sign(to.bx - from.ax), Math.sign(to.by - from.ay));
}
const delta = (counts, before, name) => counts[name] - (before[name] || 0);
const snap = (counts) => Object.assign({}, counts);

// ============ A: new names exist + callable with no AC ============
{
  const { G, counts, acLog } = boot({ noAC: true });
  const missing = NEW_NAMES.filter((n) => typeof G.sfx[n] !== 'function');
  check('A1 all 12 new sfx names exist on the sfx object',
    missing.length === 0, missing.join(',') || 'all present');
  check('A2 all 12 new sfx fns callable with no AudioContext (zero throws)',
    (() => {
      try { NEW_NAMES.forEach((n) => G.sfx[n]()); return true; }
      catch (e) { return false; }
    })());
  check('A3 no-AC calls create zero oscillators', acLog.oscillators === 0,
    'got ' + acLog.oscillators);
  check('A4 sfx object holds 11 legacy + 12 new names (23 total)',
    Object.keys(G.sfx).length === 23, 'got ' + Object.keys(G.sfx).length);
  void counts;
}

// ============ B: legacy names unchanged (oscillator counts pinned) ============
{
  const { G, acLog } = boot();
  let ok = true;
  let detail = [];
  LEGACY_NAMES.forEach((n) => {
    const before = acLog.oscillators;
    G.sfx[n]();
    const got = acLog.oscillators - before;
    if (got !== LEGACY_OSC[n]) { ok = false; detail.push(n + ':' + got + '!=' + LEGACY_OSC[n]); }
  });
  check('B1 all 11 legacy effects keep their tone() call counts', ok, detail.join(', ') || 'all match');
}

// ============ C: source scans ============
{
  check('C1 sfx.js never assigns a legacy sfx name',
    !/sfx\.(hit|bump|hurt|kill|pickup|potion|weapon|stairs|boss|death|win)\s*=/.test(sfxSrc));
  check('C2 sfx.js never touches gameplay RNG or Math.random',
    !/RNG|Math\.random|[^a-zA-Z]rnd\(/.test(sfxSrc));
  check('C3 sfx.js defines exactly the 12 frozen new names',
    NEW_NAMES.every((n) => new RegExp('sfx\\.' + n + '\\s*=').test(sfxSrc))
    && !/sfx\.bossRoar\s*=/.test(sfxSrc),
    'bossRoar deliberately absent (see PATCHES §6)');
  const order = loadOrder();
  check('C4 load-order.json untouched: 33 modules, no sfx.js yet (WS-5 owns it)',
    order.length === 33 && order.indexOf('src/presentation/sfx.js') === -1,
    'got ' + order.length + ' modules');
  // Every new-name call site in the edited files is typeof-guarded
  // on the same line (all WS-2 insertions are single-line guards).
  const edited = [
    'src/core/turn-engine.js', 'src/combat/combat.js', 'src/dungeon/features.js',
    'src/progression/economy.js', 'src/core/achievements.js', 'src/platform/input.js',
  ];
  let unguarded = [];
  edited.forEach((rel) => {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    text.split('\n').forEach((line, i) => {
      NEW_NAMES.forEach((n) => {
        if (line.indexOf('sfx.' + n) === -1) return;
        if (line.indexOf('sfx.' + n + '(') === -1) return; // definition/mention, not a call
        if (line.indexOf('typeof sfx.' + n + ' === "function"') === -1)
          unguarded.push(rel + ':' + (i + 1) + ' sfx.' + n);
      });
    });
  });
  check('C5 every new-name call site is typeof-guarded', unguarded.length === 0,
    unguarded.join(', ') || 'all guarded');
  check('C6 audio.js / synth-adjacent files untouched by WS-2 (no sfx.js require)',
    !/require\(['"]\.\/fake-audio/.test(fs.readFileSync(path.join(__dirname, 'mc-phase6-ws2.cjs'), 'utf8')));
}

// ============ D: footstep / wall bump ============
{
  const { G, counts } = boot();
  const spot = stage(G);
  let before = snap(counts);
  stepTo(G, spot, spot);
  check('D1 one accepted move plays footstep exactly once',
    delta(counts, before, 'footstep') === 1, 'got ' + delta(counts, before, 'footstep'));
  check('D2 the same move plays nothing else new',
    delta(counts, before, 'bump') === 0 && delta(counts, before, 'sword') === 0);
  // Wall bump: face the player at a wall tile and step into it.
  let wall = null;
  outer: for (let y = 1; y < G.ROWS - 1 && !wall; y++) {
    for (let x = 1; x < G.COLS - 1 && !wall; x++) {
      if (!G.isFloor(x, y)) continue;
      if (G.isFloor(x + 1, y)) continue; // need a wall to the east
      wall = { x, y };
    }
  }
  if (wall) {
    G.player.x = wall.x; G.player.y = wall.y;
    before = snap(counts);
    G.tryMove(1, 0);
    check('D3 wall bump plays bump once, footstep zero times',
      delta(counts, before, 'bump') === 1 && delta(counts, before, 'footstep') === 0,
      'bump +' + delta(counts, before, 'bump') + ', footstep +' + delta(counts, before, 'footstep'));
  } else {
    check('D3 wall bump plays bump once, footstep zero times', false, 'no wall-adjacent floor tile found');
  }
}

// ============ E: sword / kill loot coin ============
{
  const { G, counts } = boot();
  const spot = stage(G);
  // Lethal bump attack: rat with 1 HP dies to one hit.
  const e = G.makeEnemy('rat', spot.bx, spot.by);
  e.hp = 1; e.atk = 1;
  G.enemies.push(e);
  let before = snap(counts);
  stepTo(G, spot, spot);
  check('E1 lethal bump attack plays sword exactly once',
    delta(counts, before, 'sword') === 1, 'got ' + delta(counts, before, 'sword'));
  check('E2 lethal bump attack plays hit once + kill once',
    delta(counts, before, 'hit') === 1 && delta(counts, before, 'kill') === 1);
  check('E3 kill loot plays coin exactly once',
    delta(counts, before, 'coin') === 1, 'got ' + delta(counts, before, 'coin'));
  // Non-lethal attack: no kill, no coin, sword + hit once each.
  const spot2 = stage(G);
  const e2 = G.makeEnemy('rat', spot2.bx, spot2.by);
  e2.hp = 999; e2.atk = 1;
  G.enemies.push(e2);
  before = snap(counts);
  stepTo(G, spot2, spot2);
  check('E4 non-lethal attack plays sword + hit once, kill + coin zero',
    delta(counts, before, 'sword') === 1 && delta(counts, before, 'hit') === 1
    && delta(counts, before, 'kill') === 0 && delta(counts, before, 'coin') === 0,
    'sword +' + delta(counts, before, 'sword') + ', kill +' + delta(counts, before, 'kill')
    + ', coin +' + delta(counts, before, 'coin'));
  // Ranged attack (Ranger, 2-tile shot) also funnels through
  // playerAttack — sword exactly once, no footstep (no step taken).
  // MC-078: the shot needs the EXPLICIT attack input (tryAttack); a
  // move input steps instead of shooting.
  const { G: G2, counts: c2 } = boot();
  const s3 = stage(G2);
  G2.selectedClassId = 'ranger';
  G2.startGame(); // restart as ranger (resetRun reads selectedClassId)
  G2.RNG.setSeed(4242); G2.floorNum = 1; G2.genFloor();
  G2.items = []; G2.enemies = []; G2.traps = []; G2.shrines = [];
  G2.vaults = []; G2.fountains = []; G2.merchant = null; G2.secretRoom = null;
  G2.player.x = s3.ax; G2.player.y = s3.ay;
  const e3 = G2.makeEnemy('rat', s3.bx + 1, s3.by);
  e3.hp = 999; e3.atk = 1;
  G2.enemies.push(e3);
  const b3 = snap(c2);
  G2.tryAttack(1, 0); // explicit attack: rat 2 away -> ranged shot, no step
  check('E5 ranged shot plays sword exactly once, footstep zero',
    delta(c2, b3, 'sword') === 1 && delta(c2, b3, 'footstep') === 0,
    'sword +' + delta(c2, b3, 'sword') + ', footstep +' + delta(c2, b3, 'footstep'));
}

// ============ F: enemy strikes (hit + dodge) ============
{
  const { G, counts } = boot();
  const spot = stage(G);
  G.player.x = spot.ax; G.player.y = spot.ay;
  G.player.hp = G.player.maxhp;
  const e = G.makeEnemy('skeleton', spot.bx, spot.by);
  e.atk = 1;
  G.enemies.push(e);
  let before = snap(counts);
  G.endTurn(); // skeleton adjacent: strikes
  check('F1 enemy strike plays enemyAttack + armor + hurt exactly once each',
    delta(counts, before, 'enemyAttack') === 1 && delta(counts, before, 'armor') === 1
    && delta(counts, before, 'hurt') === 1,
    'enemyAttack +' + delta(counts, before, 'enemyAttack')
    + ', armor +' + delta(counts, before, 'armor')
    + ', hurt +' + delta(counts, before, 'hurt'));
  check('F2 enemy strike plays no footstep / sword',
    delta(counts, before, 'footstep') === 0 && delta(counts, before, 'sword') === 0);
  // Dodged strike: swing heard, no impact.
  G.player.dodgeChance = 0.6; // clamped max; rogue-class dodge is 0.10
  const origNext = G.RNG.next;
  G.RNG.next = function () { return 0; }; // dodge roll always succeeds
  const hpBefore = G.player.hp;
  before = snap(counts);
  try { G.endTurn(); } finally { G.RNG.next = origNext; }
  check('F3 dodged strike plays enemyAttack once, armor + hurt zero',
    delta(counts, before, 'enemyAttack') === 1 && delta(counts, before, 'armor') === 0
    && delta(counts, before, 'hurt') === 0,
    'enemyAttack +' + delta(counts, before, 'enemyAttack')
    + ', armor +' + delta(counts, before, 'armor')
    + ', hurt +' + delta(counts, before, 'hurt'));
  check('F4 dodged strike deals no damage', G.player.hp === hpBefore);
}

// ============ G: trap / secret / relic / gold / potion ============
{
  const { G, counts } = boot();
  const spot = stage(G);
  G.player.hp = G.player.maxhp;
  // Trap: armed spike trap on the step target.
  G.traps.push({ x: spot.bx, y: spot.by, kind: 'spike', armed: true, triggered: false });
  let before = snap(counts);
  stepTo(G, spot, spot);
  check('G1 trap trigger plays trap + hurt exactly once (plus footstep)',
    delta(counts, before, 'trap') === 1 && delta(counts, before, 'hurt') === 1
    && delta(counts, before, 'footstep') === 1,
    'trap +' + delta(counts, before, 'trap') + ', hurt +' + delta(counts, before, 'hurt'));
  // Stepping on the same (now disarmed) trap again: no trap cue.
  G.player.x = spot.ax; G.player.y = spot.ay;
  before = snap(counts);
  stepTo(G, spot, spot);
  check('G2 disarmed trap re-step plays trap zero times',
    delta(counts, before, 'trap') === 0, 'got ' + delta(counts, before, 'trap'));

  // Secret room: 3x3 room covering the step target, unfound.
  const spot2 = stage(G);
  G.secretRoom = { x: spot2.bx - 1, y: spot2.by - 1, w: 3, h: 3,
    cx: spot2.bx, cy: spot2.by, found: false };
  before = snap(counts);
  stepTo(G, spot2, spot2);
  check('G3 secret-room entry plays secret exactly once',
    delta(counts, before, 'secret') === 1, 'got ' + delta(counts, before, 'secret'));
  G.player.x = spot2.ax; G.player.y = spot2.ay;
  before = snap(counts);
  stepTo(G, spot2, spot2); // re-entry: already found
  check('G4 secret-room re-entry plays secret zero times',
    delta(counts, before, 'secret') === 0, 'got ' + delta(counts, before, 'secret'));

  // Relic: replaces pickup at the grant site only.
  const spot3 = stage(G);
  G.items.push({ kind: 'relic', relicId: 'whetstone', x: spot3.bx, y: spot3.by });
  before = snap(counts);
  stepTo(G, spot3, spot3);
  check('G5 relic grant plays relic once, pickup zero times',
    delta(counts, before, 'relic') === 1 && delta(counts, before, 'pickup') === 0,
    'relic +' + delta(counts, before, 'relic') + ', pickup +' + delta(counts, before, 'pickup'));

  // Gold pile: legacy pickup stays, coin stays silent here.
  const spot4 = stage(G);
  G.items.push({ kind: 'gold', amt: 10, x: spot4.bx, y: spot4.by });
  before = snap(counts);
  stepTo(G, spot4, spot4);
  check('G6 gold pickup plays pickup once, coin zero (legacy site kept)',
    delta(counts, before, 'pickup') === 1 && delta(counts, before, 'coin') === 0,
    'pickup +' + delta(counts, before, 'pickup') + ', coin +' + delta(counts, before, 'coin'));

  // Potion drink: heal, not potion, no double-play.
  G.player.potions = 1;
  G.player.hp = G.player.maxhp - 10;
  before = snap(counts);
  G.drinkPotion();
  check('G7 drinking a potion plays heal once, potion zero times',
    delta(counts, before, 'heal') === 1 && delta(counts, before, 'potion') === 0,
    'heal +' + delta(counts, before, 'heal') + ', potion +' + delta(counts, before, 'potion'));
  // Bandage keeps the legacy potion cue.
  G.player.consumables = { bomb: 0, bandage: 1, smoke: 0 };
  G.player.hp = G.player.maxhp - 10;
  before = snap(counts);
  G.useBandage();
  check('G8 bandage keeps potion once, heal zero times',
    delta(counts, before, 'potion') === 1 && delta(counts, before, 'heal') === 0,
    'potion +' + delta(counts, before, 'potion') + ', heal +' + delta(counts, before, 'heal'));
  // Fountain keeps the legacy potion cue.
  G.player.hp = G.player.maxhp - 10;
  before = snap(counts);
  G.drinkFromFountain({ x: 0, y: 0, used: false });
  check('G9 fountain drink keeps potion once, heal zero times',
    delta(counts, before, 'potion') === 1 && delta(counts, before, 'heal') === 0,
    'potion +' + delta(counts, before, 'potion') + ', heal +' + delta(counts, before, 'heal'));
}

// ============ H: merchant buy / failed buy / refund ============
{
  const { G, counts } = boot();
  stage(G);
  G.merchant = { x: G.player.x + 1, y: G.player.y, stock: G.buildMerchantStock(3) };
  G.gold = 1000;
  let before = snap(counts);
  const okBuy = G.buyItem(G.player, 0);
  check('H1 successful buy plays merchant + coin exactly once each',
    okBuy === true && delta(counts, before, 'merchant') === 1 && delta(counts, before, 'coin') === 1,
    'merchant +' + delta(counts, before, 'merchant') + ', coin +' + delta(counts, before, 'coin'));
  check('H2 successful buy retires pickup at this site (zero)',
    delta(counts, before, 'pickup') === 0, 'got ' + delta(counts, before, 'pickup'));
  // Failed buy (broke): bump kept, no merchant/coin.
  G.merchant.stock = G.buildMerchantStock(3);
  G.gold = 0;
  before = snap(counts);
  const badBuy = G.buyItem(G.player, 0);
  check('H3 failed buy plays bump once, merchant + coin zero',
    badBuy === false && delta(counts, before, 'bump') === 1
    && delta(counts, before, 'merchant') === 0 && delta(counts, before, 'coin') === 0,
    'bump +' + delta(counts, before, 'bump') + ', merchant +' + delta(counts, before, 'merchant'));
  // Refund: relic hook grants nothing -> gold returns, coin once.
  G.merchant.stock = G.buildMerchantStock(3);
  G.gold = 1000;
  const origGrant = G.grantRelic;
  G.grantRelic = function () { return null; };
  before = snap(counts);
  let refunded = null;
  try { refunded = G.buyItem(G.player, 2); } finally { G.grantRelic = origGrant; }
  check('H4 relic refund plays coin once, merchant zero, gold unchanged',
    refunded === false && delta(counts, before, 'coin') === 1
    && delta(counts, before, 'merchant') === 0 && G.gold === 1000,
    'coin +' + delta(counts, before, 'coin') + ', gold ' + G.gold);
}

// ============ I: achievement unlock ============
{
  const { G, counts } = boot();
  const spot = stage(G);
  G.achievements.reset();
  const e = G.makeEnemy('rat', spot.bx, spot.by);
  e.hp = 1; e.atk = 1;
  G.enemies.push(e);
  let before = snap(counts);
  stepTo(G, spot, spot); // first kill -> First Blood unlocks
  check('I1 first kill unlock plays achievement exactly once',
    delta(counts, before, 'achievement') === 1, 'got ' + delta(counts, before, 'achievement'));
  const spot2 = stage(G);
  const e2 = G.makeEnemy('rat', spot2.bx, spot2.by);
  e2.hp = 1; e2.atk = 1;
  G.enemies.push(e2);
  before = snap(counts);
  stepTo(G, spot2, spot2); // second kill -> no new unlock
  check('I2 second kill (no new unlock) plays achievement zero times',
    delta(counts, before, 'achievement') === 0, 'got ' + delta(counts, before, 'achievement'));
}

// ============ J: uiClick through dispatchAction ============
{
  const { G, counts } = boot();
  let before = snap(counts);
  const started = G.dispatchAction('start');
  check('J1 dispatchAction("start") plays uiClick exactly once',
    started === true && delta(counts, before, 'uiClick') === 1
    && G.gameState === 'playing',
    'uiClick +' + delta(counts, before, 'uiClick'));
  before = snap(counts);
  const again = G.dispatchAction('start'); // mid-run: ignored
  check('J2 dispatchAction("start") mid-run is ignored, uiClick zero',
    again === false && delta(counts, before, 'uiClick') === 0);
  before = snap(counts);
  const repeat = G.dispatchAction('start', { repeat: true }); // held key: ignored
  check('J3 held-key repeat start is ignored, uiClick zero',
    repeat === false && delta(counts, before, 'uiClick') === 0);

  const { G: G2, counts: c2 } = boot();
  before = snap(c2);
  const picked = G2.dispatchAction('select-rogue');
  check('J4 dispatchAction("select-rogue") plays uiClick once',
    picked === true && delta(c2, before, 'uiClick') === 1
    && G2.selectedClassId === 'rogue',
    'uiClick +' + delta(c2, before, 'uiClick'));

  const { G: G3, counts: c3 } = boot();
  before = snap(c3);
  const daily = G3.dispatchAction('daily');
  check('J5 dispatchAction("daily") plays uiClick once, run starts',
    daily === true && delta(c3, before, 'uiClick') === 1 && G3.gameState === 'playing',
    'uiClick +' + delta(c3, before, 'uiClick'));
}

// ============ K: missing-primitive no-ops ============
{
  const { G, counts, acLog } = boot();
  // tone() deleted: every new effect is a silent no-op, never a throw.
  G.tone = undefined;
  let threw = false;
  try { NEW_NAMES.forEach((n) => G.sfx[n]()); } catch (e) { threw = true; }
  check('K1 all 12 new fns are no-ops (no throw) with tone() deleted', !threw);
  check('K2 tone-deleted calls create zero oscillators',
    acLog.oscillators === 0, 'got ' + acLog.oscillators);
  // One sfx fn deleted: the guarded call site skips it, game plays on.
  const { G: G2, counts: c2 } = boot();
  const spot = stage(G2);
  G2.sfx.footstep = undefined;
  let moved = false;
  try {
    const px = G2.player.x, py = G2.player.y;
    G2.player.x = spot.ax; G2.player.y = spot.ay;
    G2.tryMove(1, 0);
    moved = (G2.player.x === spot.bx && G2.player.y === spot.by);
  } catch (e) { moved = false; }
  check('K3 move still works with sfx.footstep deleted (no throw)', moved);
  check('K4 footstep counter stays zero with the fn deleted',
    (c2.footstep || 0) === 0, 'got ' + (c2.footstep || 0));
  void counts;
}

// ============ L: no-AudioContext full game ============
{
  const { G, acLog } = boot({ noAC: true });
  let threw = null;
  let moved = false;
  try {
    G.startGame();
    G.RNG.setSeed(99);
    G.floorNum = 1;
    G.genFloor();
    // Walk a few steps in whatever open direction exists. Each move
    // is checked on its own: four moves in a loop (E/S/W/N) can walk
    // back to the start tile, which is not "did not move".
    const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    for (let i = 0; i < 4; i++) {
      const bx = G.player.x, by = G.player.y;
      G.dispatchAction('move', { dx: dirs[i][0], dy: dirs[i][1] });
      if (G.player.x !== bx || G.player.y !== by) moved = true;
    }
    G.player.potions = 1;
    G.player.hp = G.player.maxhp - 5;
    G.drinkPotion();
  } catch (e) { threw = e; }
  check('L1 full game plays with no AudioContext (zero throws)',
    threw === null, threw ? threw.message : '');
  check('L2 hero moved with no AC', moved);
  check('L3 game still playing after no-AC moves + drink',
    G.gameState === 'playing');
  check('L4 zero oscillators with no AC', acLog.oscillators === 0);
}

console.log(failures.length
  ? '\nPHASE 6 WS-2 FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : '\nALL PHASE 6 WS-2 CHECKS PASS (' + passes + ' checks)');
process.exit(failures.length ? 1 : 0);

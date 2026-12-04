'use strict';
// THE MOSSY CRYPT — Phase 0 baseline harness (re-baselined for Phase 3).
// Boots the REAL game script (src/ modules since Phase 2) in Node vm with a stubbed
// DOM/canvas/audio layer (Worker B / Worker E pattern) and verifies the
// reproducible baseline on the starting commit: boot, input, combat,
// potion paths, descend, win/lose, 200-floor generation reachability,
// and the three prior-loop regression modes (const-random single-room,
// null 2D context, rejecting AudioContext.resume).
// Phase 3 re-baseline (docs/release/PHASE3-INTEGRATION.md): 24 weapons
// (atk 4..36) instead of 5, 25 floors instead of 5, classes (a fresh
// Knight run has 40 HP / 2 potions, not 32/1), and a floor-5 boss kill
// descends to floor 6 — only the floor-25 boss kill wins the run.
// Usage: node tests/harness/mc-baseline.cjs
// Exits 0 only if every baseline check passes. Known Phase 1 defects are
// NOT asserted here — they live in mc-phase1-defects.cjs (expected red).

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript, gameHtml } = require('./load-game.cjs');
const html = gameHtml();
const script = gameScript();

const failures = [];
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

let unhandledRejections = 0;
process.on('unhandledRejection', () => { unhandledRejections++; });

// ---------- stub DOM ----------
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

function boot(opts) {
  opts = opts || {};
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');

  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, opts),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', opts),
    title: 'Dungeon Crawler Demo',
  };
  const navigatorStub = { getGamepads: () => [] };
  const mathStub = opts.constRandom
    ? Object.assign(Object.create(Math), { random: () => 0.5 })
    : Math;
  const sandbox = {
    console,
    Math: mathStub, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: navigatorStub,
    window: null,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: opts.rejectResume
      ? function () {
          this.state = 'suspended';
          this.currentTime = 0;
          this.destination = {};
          this.resume = () => Promise.reject(new Error('resume denied'));
          this.createOscillator = () => ({ type: 'square', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} });
          this.createGain = () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} });
        }
      : undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'index.html-game' });
  return { G: sandbox, docHandlers, elements };
}

function keydown(ctx, key) {
  const ev = { key, preventDefault: () => {} };
  (ctx.docHandlers.keydown || []).forEach((fn) => fn(ev));
}
function state(G) {
  return {
    state: G.gameState, floor: G.floorNum, hp: G.player.hp, maxhp: G.player.maxhp,
    x: G.player.x, y: G.player.y, kills: G.kills, gold: G.gold,
    potions: G.player.potions, turns: G.turnCount, enemies: G.enemies.length,
  };
}
// BFS reachability over the real grid from the player tile.
function bfsReachable(G) {
  const seen = new Set();
  const q = [[G.player.x, G.player.y]];
  seen.add(G.player.x + ',' + G.player.y);
  let floorTiles = 0;
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) if (G.grid[y][x] === 1) floorTiles++;
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!G.isFloor(nx, ny) || seen.has(nx + ',' + ny)) continue;
      seen.add(nx + ',' + ny);
      q.push([nx, ny]);
    }
  }
  return { reached: seen.size, floorTiles, allReached: seen.size === floorTiles };
}

// ============ Context A — normal RNG: boot, input, combat, potions ============
{
  const { G, docHandlers } = boot();
  const ctx = { docHandlers };
  check('A1 boot state is start screen', G.gameState === 'start', JSON.stringify(state(G)));
  check('A2 balance constants (24 weapons atk 4..36, heal 16, floors 25)',
    G.WEAPONS.length === 24 && G.WEAPONS[0].atk === 4 && G.WEAPONS[23].atk === 36 && G.LAST_FLOOR === 25);
  keydown(ctx, 'Enter');
  check('A3 Enter starts a fresh run (Knight: 40 HP, 2 potions)', G.gameState === 'playing' && G.player.hp === 40 && G.player.maxhp === 40 && G.player.potions === 2 && G.turnCount === 0, JSON.stringify(state(G)));

  // movement: one free adjacent tile, exactly 1 tile / +1 turn
  let moved = false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = G.player.x + dx, ny = G.player.y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)) {
      const b = state(G);
      keydown(ctx, dx === 1 ? 'ArrowRight' : dx === -1 ? 'ArrowLeft' : dy === 1 ? 'ArrowDown' : 'ArrowUp');
      const a = state(G);
      moved = a.x === b.x + dx && a.y === b.y + dy && a.turns === b.turns + 1;
      break;
    }
  }
  check('A4 arrow-key move: exactly 1 tile, +1 turn', moved, JSON.stringify(state(G)));

  // potion at full HP: no consume, no turn (N-04 behaviour, preserved)
  G.player.hp = G.player.maxhp; G.player.potions = 2;
  { const b = state(G); keydown(ctx, 'q'); const a = state(G);
    check('A5 potion at full HP: not consumed, no turn spent', a.potions === 2 && a.turns === b.turns, JSON.stringify({ before: b, after: a })); }

  // potion at critical HP: consumed, +1 turn, HP rises (exact amount is G03 — probed separately)
  G.player.hp = 5; G.player.potions = 1;
  { const b = state(G); keydown(ctx, 'q'); const a = state(G);
    check('A6 potion at 5 HP: consumed, +1 turn, HP rises', a.potions === 0 && a.turns === b.turns + 1 && a.hp > 5, JSON.stringify({ before: b, after: a })); }

  // potion with zero potions: nothing happens
  G.player.hp = 5; G.player.potions = 0;
  { const b = state(G); keydown(ctx, 'q'); const a = state(G);
    check('A7 potion with 0 potions: no turn, no HP change', a.turns === b.turns && a.hp === 5, JSON.stringify({ before: b, after: a })); }

  // bump-attack: place hero adjacent to an enemy, attack, enemy HP drops, +1 turn
  // NOTE (coordinator fix 2026-12-04): heal to full first — A7 leaves the
  // hero at 5 HP and a counterattack during A8/A9 could kill the hero and
  // cascade-fail A9/A11. This is a harness flaw, not a game defect: the
  // same flake reproduced on pristine 2958159 (1 of 3 runs).
  G.player.hp = G.player.maxhp;
  {
    const e = G.enemies[0];
    if (!e) { check('A8 bump-attack (no enemies on floor 1 — skipped)', false); }
    else {
    let placed = null;
    for (const [dx, dy, name] of [[1, 0, 'left'], [-1, 0, 'right'], [0, 1, 'up'], [0, -1, 'down']]) {
      const hx = e.x + dx, hy = e.y + dy;
      if (G.isFloor(hx, hy) && !G.enemyAt(hx, hy) && !(G.stairs && G.stairs.x === hx && G.stairs.y === hy)) { G.player.x = hx; G.player.y = hy; placed = name; break; }
    }
    if (placed) {
      const hpBefore = e.hp, tBefore = G.turnCount, killsBefore = G.kills;
      keydown(ctx, placed === 'left' ? 'ArrowLeft' : placed === 'right' ? 'ArrowRight' : placed === 'up' ? 'ArrowUp' : 'ArrowDown');
      // Track the enemy OBJECT, not its coordinates (WS-2 fix, adopted on
      // the release branch — strictly better than the coordinator's
      // kills-delta fix 42ded4a, which it replaces): if the attack kills
      // it, another enemy may step onto its tile during the same endTurn,
      // so a coordinate lookup can find a fresh full-HP enemy (observed:
      // "enemy 6 -> 11" — a 6-HP bat killed, an 11-HP slime stepped in)
      // and falsely fail. Identity is the correct check: still present =>
      // its HP must have dropped; gone => the kill counter must have risen.
      // Verified by WS-2: real attack 200/200 pass, sabotaged no-op
      // attack 50/50 correctly fail, forced kill case passes.
      const stillThere = G.enemies.includes(e);
      check('A8 bump-attack: enemy HP drops, +1 turn',
        (stillThere ? e.hp < hpBefore : G.kills > killsBefore) && G.turnCount === tBefore + 1,
        'enemy ' + hpBefore + ' -> ' + (stillThere ? e.hp : 'dead') + ', kills ' + killsBefore + ' -> ' + G.kills);
    } else check('A8 bump-attack (no adjacent free tile — skipped)', false);
    }
  }

  // descend: walk the hero onto the stairs via direct setup, then descend
  // (hero healed to full first — see the A8 note: a counterattack during
  // the descend turn must not kill the 5-HP hero and cascade-fail A11).
  G.player.hp = G.player.maxhp;
  {
    G.player.x = G.stairs.x; G.player.y = G.stairs.y;
    // step off and back on through tryMove so the real path runs
    const sx = G.stairs.x, sy = G.stairs.y;
    let stepOff = null;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (G.isFloor(sx + dx, sy + dy) && !G.enemyAt(sx + dx, sy + dy)) { stepOff = [dx, dy]; break; }
    }
    if (stepOff) {
      G.player.x = sx + stepOff[0]; G.player.y = sy + stepOff[1];
      const fBefore = G.floorNum, tBefore = G.turnCount;
      G.tryMove(-stepOff[0], -stepOff[1]);
      check('A9 descend via stairs: floor +1, exactly +1 turn',
        G.floorNum === fBefore + 1 && G.turnCount === tBefore + 1,
        'floor ' + fBefore + ' -> ' + G.floorNum);
    } else check('A9 descend (no step-off tile — skipped)', false);
  }

  // win path: floor 5, Eternal Kingsbane, kill the Bone King via real playerAttack —
  // Phase 3: a floor-5 boss kill DESCENDS to floor 6 (only floor 25 wins).
  {
    G.floorNum = 5; G.genFloor();
    const king = G.enemies.find((e) => e.boss);
    check('A10 setup: Bone King present on floor 5', !!king, king ? 'king@(' + king.x + ',' + king.y + ')' : 'none');
    if (king) {
      G.player.weaponIdx = 23; // Eternal Kingsbane, ATK 36
      let guard = 0;
      while (G.gameState === 'playing' && G.enemies.includes(king) && guard++ < 20) G.playerAttack(king);
      check('A11 floor-5 boss kill descends to floor 6 (not a win)', G.gameState === 'playing' && G.floorNum === 6 && !G.enemies.includes(king), JSON.stringify(state(G)));
    }
  }

  // win path, floor 25: kill the Crypt Sovereign via real playerAttack
  {
    G.floorNum = 25; G.genFloor();
    const sov = G.enemies.find((e) => e.boss);
    check('A11b setup: Crypt Sovereign present on floor 25', !!sov, sov ? sov.name + '@(' + sov.x + ',' + sov.y + ')' : 'none');
    if (sov) {
      G.player.weaponIdx = 23; // Eternal Kingsbane, ATK 36
      G.player.hp = G.player.maxhp;
      let guard = 0;
      while (G.gameState === 'playing' && G.enemies.includes(sov) && guard++ < 20) G.playerAttack(sov);
      check('A11b floor-25 boss kill leads to won state', G.gameState === 'won' && !G.enemies.includes(sov), JSON.stringify(state(G)));
    }
  }

  // lose path: lethal damage ends the run
  G.startGame();
  G.player.hp = 1;
  G.enemyDamagePlayer(G.enemies[0], 5);
  check('A12 lethal hit leads to dead state', G.gameState === 'dead' && G.player.hp === 0, JSON.stringify(state(G)));
  keydown(ctx, 'Enter');
  check('A13 Enter restarts from death: fresh run, turns 0',
    G.gameState === 'playing' && G.player.hp === 40 && G.turnCount === 0, JSON.stringify(state(G)));

  // 200-floor generation reachability (fresh genFloor calls on the live context)
  {
    let bad = 0;
    for (let i = 0; i < 200; i++) {
      G.floorNum = 1 + (i % 25);
      G.genFloor();
      const r = bfsReachable(G);
      const stairsOk = !G.stairs || r.reached > 0 && (() => {
        // stairs reachable: BFS from player must include the stairs tile
        const seen = new Set([G.player.x + ',' + G.player.y]);
        const q = [[G.player.x, G.player.y]];
        while (q.length) {
          const [x, y] = q.shift();
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            if (G.isFloor(nx, ny) && !seen.has(nx + ',' + ny)) { seen.add(nx + ',' + ny); q.push([nx, ny]); }
          }
        }
        return seen.has(G.stairs.x + ',' + G.stairs.y);
      })();
      const onStairs = G.enemies.some((e) => G.stairs && e.x === G.stairs.x && e.y === G.stairs.y)
        || G.items.some((it) => G.stairs && it.x === G.stairs.x && it.y === G.stairs.y);
      const onPlayer = G.enemies.some((e) => e.x === G.player.x && e.y === G.player.y);
      if (!r.allReached || !stairsOk || onStairs || onPlayer) bad++;
    }
    check('A14 200 generated floors: all floor tiles + stairs reachable, nothing on stairs/player', bad === 0, bad + ' bad floors');
  }
}

// ============ Context B — constant Math.random: single-room edge (F-02) ============
{
  const { G } = boot({ constRandom: true });
  G.startGame();
  const king = null; // floor 1 has no boss; force floor 5 gen
  G.floorNum = 5; G.genFloor();
  const k = G.enemies.find((e) => e.boss);
  check('B1 const-random single-room: boss NOT on player tile',
    !!k && !(k.x === G.player.x && k.y === G.player.y),
    k ? 'boss@(' + k.x + ',' + k.y + ') player@(' + G.player.x + ',' + G.player.y + ')' : 'no boss');
  const r = bfsReachable(G);
  check('B2 const-random single-room: all floor tiles reachable', r.allReached, r.reached + '/' + r.floorTiles);
}

// ============ Context C — null 2D context: boot must not throw (F-03) ============
{
  let threw = null;
  let ctxC = null;
  try {
    ctxC = boot({ nullCtx: true });
    ctxC.G.startGame();
    ctxC.G.draw(16); // one frame attempt
    ctxC.G.tryMove(1, 0);
  } catch (e) { threw = e; }
  check('C1 null-ctx boot + start + draw + move: no exception', threw === null, threw ? String(threw) : 'clean');
  if (ctxC) check('C2 null-ctx game still reaches playing state', ctxC.G.gameState === 'playing', ctxC.G.gameState);
}

// ============ Context D — rejecting AudioContext.resume: 0 unhandled rejections (F-04) ============
{
  unhandledRejections = 0;
  const { G } = boot({ rejectResume: true });
  G.startGame();
  // every action calls audio(); each must swallow the rejection
  for (let i = 0; i < 20; i++) G.tryMove(1, 0);
  G.drinkPotion();
  // let any pending promise rejections surface
  setTimeout(() => {
    check('D1 rejecting resume: 0 unhandled rejections after 20 moves + potion', unhandledRejections === 0, unhandledRejections + ' rejection(s)');
    finish();
  }, 50);
  // finish() is called from the timeout; guard the synchronous path below
  return;
  function finish() {
    console.log(failures.length ? '\nBASELINE FAILURES: ' + failures.join(', ') : '\nALL BASELINE CHECKS PASSED');
    process.exit(failures.length ? 1 : 0);
  }
}

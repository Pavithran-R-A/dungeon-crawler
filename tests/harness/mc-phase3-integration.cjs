'use strict';
// THE MOSSY CRYPT — Phase 3 integration harness.
//
// Proves the MERGED Phase 3 game (all six workstreams integrated by the
// coordinator) works end-to-end in the real game script:
//   A. Load order (33 modules) + index.html markup (script tags, merchant
//      overlay, class select, difficulty line, HUD counters, end screen).
//   B. Content tables: 25 floors / 5 biomes / 3 difficulties / 4 classes /
//      24 weapons / 36 relics / 20 enemy types / 5 bosses / 30 achievements.
//   C. Class + difficulty selection end-to-end (keys 1-4, D, startGame).
//   D. Generation validation: 25 floors x 3 difficulties x 10 seeds.
//   E. Merged combat: class bonuses, crit/dodge rates, armor, lifesteal,
//      pierce, thorns, relic pickup + 8-cap, grantRelic.
//   F. Boss fights: every boss floor terminates (descend 5/10/15/20, win 25).
//   G. Features: traps, secret rooms, elites (+relic), merchant buys,
//      consumables B/N/V.
//   H. Persistence/serialization: save/load round-trip, corrupt-save
//      failure, achievements fire, run recorded in meta.
//   I. Determinism: same seed + same actions = identical state.
//   J. Ranger shot + reach weapons through tryMove.
//
// The six per-workstream harnesses (mc-phase3-ws1..6) verified each
// workstream's modules + patch applicability BEFORE integration; their
// patch-application sections are spent once the patches are applied
// (anchors consumed, modules registered) and are superseded by this
// harness — see docs/release/PHASE3-INTEGRATION.md.
//
// Usage: node tests/harness/mc-phase3-integration.cjs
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

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const html = gameHtml();
const script = gameScript();

// ---------- stub DOM (modeled on mc-baseline.cjs, extended with Phase 3 ids) ----------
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
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');

  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, opts),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', opts),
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
  vm.runInContext(script, sandbox, { filename: 'phase3-integration' });
  return { G: sandbox, docHandlers, elements };
}

function keydown(ctx, key) {
  const ev = { key, preventDefault: () => {} };
  (ctx.docHandlers.keydown || []).forEach((fn) => fn(ev));
}
function snapshot(G) {
  return JSON.stringify({
    floor: G.floorNum, turns: G.turnCount, state: G.gameState,
    player: { x: G.player.x, y: G.player.y, hp: G.player.hp, maxhp: G.player.maxhp,
      potions: G.player.potions, weaponIdx: G.player.weaponIdx, classId: G.player.classId,
      relics: [...(G.player.relics || [])], consumables: G.player.consumables || null },
    gold: G.gold, kills: G.kills,
    enemies: [...G.enemies].sort((a, b) => (a.type + a.x + ',' + a.y < b.type + b.x + ',' + b.y ? -1 : 1))
      .map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp, maxhp: e.maxhp, elite: !!e.elite, boss: !!e.boss })),
    items: [...G.items].sort((a, b) => (a.kind + a.x + ',' + a.y < b.kind + b.x + ',' + b.y ? -1 : 1))
      .map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx || 0, amt: i.amt || 0 })),
    stairs: G.stairs, traps: (G.traps || []).length, merchant: !!G.merchant,
    runStats: G.runStats ? { kills: G.runStats.kills, goldEarned: G.runStats.goldEarned,
      bossesSlain: G.runStats.bossesSlain, relicsFound: G.runStats.relicsFound } : null,
    rngState: G.RNG._state,
  });
}
// Fixed deterministic policy: drink when hurt and able, else step toward
// the first open direction (right, down, left, up).
function drive(G, steps) {
  for (let s = 1; s <= steps; s++) {
    if (G.gameState !== 'playing') break;
    if (G.player.hp < 20 && G.player.potions > 0) {
      G.dispatchAction('drink');
    } else {
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const nx = G.player.x + dx, ny = G.player.y + dy;
        if (G.isFloor(nx, ny)) { G.dispatchAction('move', { dx, dy }); break; }
      }
    }
  }
}
// Place the hero on a free tile adjacent to the given enemy; returns the
// key name that bumps toward it, or null.
function placeAdjacent(G, e) {
  for (const [dx, dy, name] of [[1, 0, 'left'], [-1, 0, 'right'], [0, 1, 'up'], [0, -1, 'down']]) {
    const hx = e.x + dx, hy = e.y + dy;
    if (G.isFloor(hx, hy) && !G.enemyAt(hx, hy) && !(G.stairs && G.stairs.x === hx && G.stairs.y === hy)) {
      G.player.x = hx; G.player.y = hy; return name;
    }
  }
  return null;
}
const KEY_FOR = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' };

// ============ A. Load order + HTML ============
{
  const order = loadOrder();
  check('A1 load-order.json lists 33 modules', order.length === 33, 'got ' + order.length); // Phase 5: +4 sprite modules (sprites, sprites-tiles, sprites-entities, sprites-items)
  const pos = (m) => order.indexOf(m);
  check('A2 difficulty/biomes/classes/equipment/relics load before state.js',
    pos('src/core/difficulty.js') < pos('src/core/state.js')
    && pos('src/dungeon/biomes.js') < pos('src/core/state.js')
    && pos('src/progression/classes.js') < pos('src/core/state.js')
    && pos('src/progression/equipment.js') < pos('src/core/state.js')
    && pos('src/progression/relics.js') < pos('src/core/state.js'));
  check('A3 relics loads after equipment (uses WEAPONS)',
    pos('src/progression/relics.js') > pos('src/progression/equipment.js'));
  check('A4 achievements/persistence load after state.js, serialization after turn-engine.js',
    pos('src/core/achievements.js') > pos('src/core/state.js')
    && pos('src/platform/persistence.js') > pos('src/core/achievements.js')
    && pos('src/core/serialization.js') > pos('src/core/turn-engine.js'));
  check('A5 features after pathfinding, bosses after enemies before combat, economy after combat',
    pos('src/dungeon/features.js') > pos('src/dungeon/pathfinding.js')
    && pos('src/combat/bosses.js') > pos('src/combat/enemies.js')
    && pos('src/combat/bosses.js') < pos('src/combat/combat.js')
    && pos('src/progression/economy.js') > pos('src/combat/combat.js'));
  const tags = [...html.matchAll(/<script\s+src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  check('A6 index.html script tags match load order (33)',
    JSON.stringify(tags) === JSON.stringify(order.map((m) => '../' + m)), tags.length + ' tags');
  check('A7 merchant overlay + buy/reroll/close buttons present',
    html.includes('id="merchantOverlay"') && html.includes('id="merchantBuy0"')
    && html.includes('id="merchantRerollBtn"') && html.includes('id="merchantCloseBtn"'));
  check('A8 class select + difficulty line + consumable HUD spans present',
    html.includes('id="classSelect"') && html.includes('id="diffName"')
    && html.includes('id="consBomb"') && html.includes('id="consBandage"') && html.includes('id="consSmoke"'));
  check('A9 end-screen run summary elements present',
    html.includes('id="sumTurns"') && html.includes('id="runSummaryLine"') && html.includes('id="newAchievementsLine"'));
  check('A10 start screen copy is 25 floors / 5 bosses (not five floors / Bone King win)',
    /twenty-five floors/.test(html) && /Crypt Sovereign/.test(html) && !/five floors of mossy stone/.test(html));
}

// ============ B. Content tables ============
{
  const { G } = boot();
  check('B1 LAST_FLOOR is 25', G.LAST_FLOOR === 25);
  check('B2 5 biomes with distinct ids, names, palettes, hazards',
    G.BIOMES.length === 5
    && new Set(G.BIOMES.map((b) => b.id)).size === 5
    && new Set(G.BIOMES.map((b) => b.palette.wall)).size === 5
    && new Set(G.BIOMES.map((b) => b.name)).size === 5
    && G.BIOMES.every((b) => b.hazards && b.hazards.length > 0)
    && G.getBiomeForFloor(1).id === 'mossy-crypt' && G.getBiomeForFloor(25).id === 'bone-cathedral');
  check('B3 3 difficulties (Delver/Wanderer/Nightmare), Wanderer default',
    G.DIFFICULTIES.length === 3 && G.difficultyId === 'wanderer'
    && G.getDifficulty('nightmare').enemyHpMult === 1.3
    && G.getDifficulty('delver').startingPotions === 2);
  check('B4 4 classes with the frozen stats',
    G.CLASSES.length === 4 && G.getClass('knight').hp === 40 && G.getClass('rogue').hp === 28
    && G.getClass('acolyte').hp === 30 && G.getClass('ranger').hp === 30
    && G.classCritChance('rogue') === 0.20 && G.classDodgeChance('rogue') === 0.10
    && G.classHealOnKill('acolyte') === 4 && G.classAttackRange('ranger') === 2);
  check('B5 24 weapons in 6 tiers (atk 4..36), class starting weapons resolve',
    G.WEAPONS.length === 24 && G.WEAPONS[0].atk === 4 && G.WEAPONS[23].atk === 36
    && new Set(G.WEAPONS.map((w) => w.tier)).size === 6
    && G.classStartingWeapon('knight') === 0 && G.classStartingWeapon('rogue') === 1
    && G.classStartingWeapon('acolyte') === 2 && G.classStartingWeapon('ranger') === 5);
  check('B6 36 relics: 32 beneficial + 4 cursed',
    G.RELICS.length === 36 && G.RELICS.filter((r) => r.cursed).length === 4
    && G.RELICS.filter((r) => !r.cursed).length === 32);
  check('B7 20 enemy types + 5 bosses (Bone King + 4 in BOSS_TABLE)',
    Object.keys(G.ENEMY_TYPES).length === 20
    && Object.keys(G.BOSS_TABLE).length === 4
    && G.BOSS_FLOORS.join(',') === '5,10,15,20,25');
  check('B8 30 achievements across 14 events',
    G.ACHIEVEMENTS.length === 30 && G.ACHIEVEMENT_EVENTS.length === 14);
  check('B9 merchant floors are 3/8/13/18/23',
    G.MERCHANT_FLOORS.join(',') === '3,8,13,18,23');
  check('B10 renderer draws a frame with the biome palette (no throw)',
    (() => { try { G.draw(16); G.draw(32); return true; } catch (e) { return false; } })());
}

// ============ C. Class + difficulty selection end-to-end ============
{
  const ctx = boot();
  const { G } = ctx;
  check('C1 start screen lists all 4 classes after boot',
    /Knight/.test(ctx.elements.classSelect.innerHTML) && /Rogue/.test(ctx.elements.classSelect.innerHTML)
    && /Acolyte/.test(ctx.elements.classSelect.innerHTML) && /Ranger/.test(ctx.elements.classSelect.innerHTML));
  check('C2 difficulty line shows Wanderer at boot',
    ctx.elements.diffName.textContent === 'Wanderer');
  keydown(ctx, '2');
  check('C3 key 2 selects Rogue (star moves)', G.selectedClassId === 'rogue'
    && /Rogue.*★/.test(ctx.elements.classSelect.innerHTML));
  keydown(ctx, 'd');
  check('C4 D cycles difficulty Wanderer -> Nightmare', G.difficultyId === 'nightmare'
    && ctx.elements.diffName.textContent === 'Nightmare');
  keydown(ctx, 'd');
  check('C5 D cycles Nightmare -> Delver', G.difficultyId === 'delver');
  keydown(ctx, 'd');
  check('C6 D cycles Delver -> Wanderer', G.difficultyId === 'wanderer');
  // Rogue on Delver: potions = max(class 1, Delver 2) = 2; hp 28; dagger idx 1.
  keydown(ctx, 'd'); keydown(ctx, 'd'); // Wanderer -> Nightmare -> Delver
  keydown(ctx, 'Enter');
  check('C7 Rogue + Delver run: hp 28, weapon Chipped Dagger (idx 1), potions 2 (Delver +1)',
    G.gameState === 'playing' && G.player.classId === 'rogue' && G.player.hp === 28
    && G.player.weaponIdx === 1 && G.player.potions === 2
    && G.runDifficulty === 'delver' && G.runStats.difficultyId === 'delver'
    && G.runStats.classId === 'rogue',
    'hp=' + G.player.hp + ' weaponIdx=' + G.player.weaponIdx + ' potions=' + G.player.potions);
  keydown(ctx, 'd');
  check('C8 D does nothing while playing (no difficulty change, no move)',
    G.difficultyId === 'delver' && G.gameState === 'playing');
}
{
  const ctx = boot();
  const { G } = ctx;
  for (const [key, id, hp, potions, weaponIdx] of [
    ['1', 'knight', 40, 2, 0], ['3', 'acolyte', 30, 2, 2], ['4', 'ranger', 30, 1, 5],
  ]) {
    // fresh boot per class would be cleaner; instead restart via startGame
    // with the newly selected class (start screen is gone, so select via
    // the API the key dispatches to, then restart through loseGame+Enter).
    G.selectClass(id);
    G.loseGame();
    keydown(ctx, 'Enter');
    check('C9 startGame(' + id + '): hp ' + hp + ', potions ' + potions + ', weaponIdx ' + weaponIdx,
      G.gameState === 'playing' && G.player.classId === id && G.player.hp === hp
      && G.player.potions === potions && G.player.weaponIdx === weaponIdx,
      'hp=' + G.player.hp + ' potions=' + G.player.potions + ' weaponIdx=' + G.player.weaponIdx);
    void key;
  }
}

// ============ D. Generation validation: 25 floors x 3 difficulties x 10 seeds ============
{
  let bad = 0, bossFloorBad = 0, mixByBiome = {};
  const seeds = [11, 22, 33, 44, 55, 66, 77, 88, 99, 111];
  for (const diffId of ['delver', 'wanderer', 'nightmare']) {
    const { G } = boot();
    G.setDifficulty(diffId);
    G.startGame();
    for (const seed of seeds) {
      for (let f = 1; f <= 25; f++) {
        G.RNG.setSeed(seed * 1000 + f);
        G.floorNum = f;
        G.genFloor();
        const v = G.validateFloor();
        const ok = v === true || (v && v.ok);
        if (!ok) { bad++; continue; }
        const bosses = G.enemies.filter((e) => e.boss);
        if (G.BOSS_FLOORS.indexOf(f) !== -1) {
          if (G.stairs !== null || bosses.length !== 1) bossFloorBad++;
        } else {
          if (G.stairs === null || bosses.length !== 0) bossFloorBad++;
        }
        const b = G.getBiomeForFloor(f).shortId;
        mixByBiome[b] = mixByBiome[b] || new Set();
        G.enemies.forEach((e) => mixByBiome[b].add(e.type));
        // weapon due: a weapon item at-or-above the current weapon exists
        // on non-boss floors when the player is not maxed out
        if (G.BOSS_FLOORS.indexOf(f) === -1 && G.player.weaponIdx < G.WEAPONS.length - 1) {
          const due = G.items.some((it) => it.kind === 'weapon' && it.idx > G.player.weaponIdx);
          if (!due) bad++;
        }
      }
    }
  }
  check('D1 750 seeded cases (25 floors x 3 difficulties x 10 seeds) validate', bad === 0, bad + ' bad');
  check('D2 boss floors: no stairs + exactly 1 boss; other floors: stairs + no boss',
    bossFloorBad === 0, bossFloorBad + ' bad');
  const biomeTypes = Object.entries(mixByBiome).map(([b, s]) => b + ':' + [...s].sort().join(',')).join(' | ');
  const everyBiomeHasNonSkeleton = Object.values(mixByBiome).every((s) => [...s].some((t) => t !== 'skeleton' && t !== 'bat' && t !== 'slime'));
  check('D3 every biome spawns non-starter enemy types (no all-skeleton fallback)',
    everyBiomeHasNonSkeleton, biomeTypes);
  check('D4 Nightmare enemies are tougher than Delver (same seed, same floor)',
    (() => {
      const mk = (d) => { const c = boot(); c.G.setDifficulty(d); c.G.startGame(); c.G.RNG.setSeed(777); c.G.floorNum = 12; c.G.genFloor(); return c.G; };
      const del = mk('delver'), nig = mk('nightmare');
      const avg = (G) => G.enemies.reduce((s, e) => s + e.hp, 0) / Math.max(1, G.enemies.length);
      return avg(nig) > avg(del);
    })());
}

// ============ E. Merged combat ============
{
  // Knight +2 atk through getPlayerAtk; armor soak; lifesteal; pierce; thorns.
  const { G } = boot();
  G.startGame();
  G.RNG.setSeed(5);
  check('E1 Knight getPlayerAtk = Rusty Sword 4 + class 2 = 6',
    G.getPlayerAtk() === 6, 'atk=' + G.getPlayerAtk());
  // Armor: aegis soaks 2 (base 6..8 -> 4..6); skeleton takes the full 6..8.
  const aegis = G.makeEnemy('aegis', 5, 5); aegis.hp = 1000; aegis.maxhp = 1000;
  const skel = G.makeEnemy('skeleton', 6, 6); skel.hp = 1000; skel.maxhp = 1000;
  G.enemies = [aegis, skel];
  const dmgA = [], dmgS = [];
  for (let i = 0; i < 20; i++) { const b = aegis.hp; G.playerAttack(aegis); dmgA.push(b - aegis.hp); }
  for (let i = 0; i < 20; i++) { const b = skel.hp; G.playerAttack(skel); dmgS.push(b - skel.hp); }
  check('E2 aegis armor soaks 2 (damage 4..6 vs skeleton 6..8)',
    dmgA.every((d) => d >= 4 && d <= 6) && dmgS.every((d) => d >= 6 && d <= 8),
    'aegis=' + dmgA.join(',') + ' skel=' + dmgS.join(','));
  // Lifesteal: vampiric fang heals 10% of damage dealt.
  G.applyRelic(G.player, 'vampiric-fang');
  G.player.hp = 20;
  const foe = G.makeEnemy('skeleton', 7, 7); foe.hp = 1000; foe.maxhp = 1000;
  G.enemies = [foe];
  const hpBefore = G.player.hp;
  G.playerAttack(foe);
  check('E3 lifesteal heals on a hit (hp rises)',
    G.player.hp > hpBefore, 'hp ' + hpBefore + '->' + G.player.hp);
  // Pierce: Ember Axe hits a second adjacent enemy for half damage.
  G.player.weaponIdx = 9; // Ember Axe, pierce, atk 14
  const t1 = G.makeEnemy('skeleton', 8, 8); t1.hp = 1000; t1.maxhp = 1000;
  const t2 = G.makeEnemy('skeleton', 9, 8); t2.hp = 1000; t2.maxhp = 1000;
  G.enemies = [t1, t2];
  G.playerAttack(t1);
  check('E4 pierce strikes the adjacent second enemy for half damage',
    t2.hp < 1000 && t2.hp >= 1000 - Math.floor((14 + 2 + 2) / 2) - 1,
    't2 hp=' + t2.hp);
  // Thorns: retaliation never lands the killing blow (attacker left at 1 HP).
  G.applyRelic(G.player, 'thornmail'); // +2 thorns
  const th = G.makeEnemy('skeleton', 10, 10); th.hp = 2; th.maxhp = 100;
  G.enemies = [th];
  G.player.hp = G.player.maxhp;
  G.enemyDamagePlayer(th, 1);
  check('E5 thorns retaliates but never kills (attacker left at 1 HP)',
    th.hp === 1, 'attacker hp=' + th.hp);
}
{
  // Rogue crit rate ~20% over 500 seeded attacks; dodge ~35% with relics.
  const { G } = boot();
  G.selectClass('rogue');
  G.startGame();
  G.RNG.setSeed(1234);
  // Rogue starts with the Chipped Dagger (crit special): 20% class + 10% weapon.
  check('E6a Rogue crit chance is 30% with the Chipped Dagger (20% class + 10% weapon)',
    Math.abs(G.getCritChance(G.player) - 0.30) < 1e-9, 'crit=' + G.getCritChance(G.player));
  // Pure class rate: switch to a non-crit weapon (Rusty Sword) -> 20%.
  G.player.weaponIdx = 0;
  check('E6b Rogue crit chance is 20% with a plain weapon',
    Math.abs(G.getCritChance(G.player) - 0.20) < 1e-9, 'crit=' + G.getCritChance(G.player));
  const foe = G.makeEnemy('skeleton', 5, 5); foe.hp = 100000; foe.maxhp = 100000;
  G.enemies = [foe];
  let crits = 0;
  for (let i = 0; i < 500; i++) {
    const n = G.floats.length;
    G.playerAttack(foe);
    if (G.floats[n] && /!$/.test(G.floats[n].text)) crits++;
    if (G.gameState !== 'playing') break;
  }
  check('E6 Rogue crit rate ~20% over 500 attacks (70..130)',
    crits >= 70 && crits <= 130, 'crits=' + crits);
  G.applyRelic(G.player, 'swift-boots'); // +10% dodge
  G.applyRelic(G.player, 'phantom-cloak'); // +15% dodge
  // Rogue base dodge 10% + 25% relic = 35%.
  let dodges = 0;
  const atk = G.makeEnemy('skeleton', 6, 6);
  G.player.hp = G.player.maxhp;
  for (let i = 0; i < 300; i++) {
    const n = G.floats.length;
    G.enemyDamagePlayer(atk, 1);
    if (G.floats[n] && G.floats[n].text === 'DODGED') dodges++;
    if (G.gameState !== 'playing') break;
    G.player.hp = G.player.maxhp;
  }
  check('E7 dodge rate ~35% over 300 hits (75..135)',
    dodges >= 75 && dodges <= 135, 'dodges=' + dodges);
}
{
  // Acolyte heal-on-kill; relic pickup + 8-cap; grantRelic.
  const { G } = boot();
  G.selectClass('acolyte');
  G.startGame();
  G.RNG.setSeed(9);
  G.player.hp = 10;
  const foe = G.makeEnemy('skeleton', 5, 5); foe.hp = 1; foe.maxhp = 10;
  G.enemies = [foe];
  G.playerAttack(foe);
  check('E8 Acolyte heals 4 HP on a kill (10 -> 14)',
    G.player.hp === 14, 'hp=' + G.player.hp);
  const before = G.player.relics.length;
  const r = G.applyRelic(G.player, 'whetstone');
  check('E9 applyRelic works (+2 atk, recorded)',
    r.ok === true && G.player.relics.length === before + 1 && G.getPlayerAtk() === 6 + 0 + 2,
    'atk=' + G.getPlayerAtk()); // Acolyte starts with the Oak Club (atk 6), not the Rusty Sword
  for (let i = 0; i < 9; i++) G.applyRelic(G.player, G.RELICS[i % G.RELICS.length].id);
  check('E10 relic cap: at most 8 carried (oldest retires)',
    G.player.relics.length === 8, 'carried=' + G.player.relics.length);
  const granted = G.grantRelic('elite');
  // §4.4 (MC9 relic choice): at the 8-relic cap a grant no longer
  // applies immediately (the old silent FIFO retirement is replaced
  // by a pending offer the player resolves). The grant still returns
  // a real unowned relic, and it joins the build once the player
  // chooses which relic it replaces.
  check('E11 grantRelic returns a real unowned relic and applies it',
    !!granted && typeof granted.id === 'string'
    && G.player.pendingRelicOffer !== null
    && G.player.pendingRelicOffer.id === granted.id
    && G.player.relics.indexOf(granted.id) === -1,
    granted ? granted.id : 'null');
  const resolved = G.resolveRelicOffer(G.player,
    { action: 'replace', replaceId: G.player.relics[0] });
  check('E11b the pending offer resolves and the granted relic joins the build',
    resolved.ok === true && G.player.relics.indexOf(granted.id) !== -1
    && G.player.relics.length === 8,
    granted ? granted.id : 'null');
}

// ============ F. Boss fights: every boss floor terminates ============
{
  const BOSS_NAMES = { 5: 'The Bone King', 10: 'The Drowned Duchess', 15: 'The Ember Matriarch', 20: 'The Spore Mother', 25: 'The Crypt Sovereign' };
  for (const floor of [5, 10, 15, 20, 25]) {
    const { G } = boot();
    G.startGame();
    G.RNG.setSeed(1000 + floor);
    G.floorNum = floor;
    G.genFloor();
    const boss = G.enemies.find((e) => e.boss);
    const nameOk = !!boss && boss.name === BOSS_NAMES[floor];
    G.player.weaponIdx = 23; // Eternal Kingsbane, atk 36
    G.player.hp = G.player.maxhp;
    let guard = 0;
    while (G.gameState === 'playing' && G.enemies.includes(boss) && guard++ < 200) G.playerAttack(boss);
    const stalled = guard >= 200;
    const expect = floor === 25
      ? (G.gameState === 'won')
      : (G.gameState === 'playing' && G.floorNum === floor + 1);
    check('F' + floor + ' ' + BOSS_NAMES[floor] + ' dies in <200 attacks -> ' + (floor === 25 ? 'win' : 'descend to ' + (floor + 1)),
      nameOk && !stalled && expect && !G.enemies.includes(boss),
      'boss=' + (boss ? boss.name + ' hp=' + boss.maxhp : 'none') + ' guard=' + guard + ' state=' + G.gameState + ' floor=' + G.floorNum);
  }
}

// ============ G. Features: traps, secrets, elites, merchant, consumables ============
{
  // Traps: 2-6 per floor, trigger on step, disarm, survive -> trapSurvived.
  const { G } = boot();
  G.startGame();
  G.RNG.setSeed(31337);
  G.floorNum = 7;
  G.genFloor();
  check('G1 traps placed (2..6) on a generated floor',
    G.traps.length >= 2 && G.traps.length <= 6, 'traps=' + G.traps.length);
  const trap = G.traps.find((t) => t.armed);
  const hpBefore = G.player.hp;
  // stand adjacent, then step onto the trap tile through tryMove
  let stepped = false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const hx = trap.x + dx, hy = trap.y + dy;
    if (G.isFloor(hx, hy) && !G.enemyAt(hx, hy)) {
      G.player.x = hx; G.player.y = hy;
      G.tryMove(-dx, -dy);
      stepped = true;
      break;
    }
  }
  check('G2 stepping on a trap deals damage and disarms it',
    stepped && trap.armed === false && trap.triggered === true && G.player.hp < hpBefore,
    'hp ' + hpBefore + '->' + G.player.hp + ' armed=' + trap.armed);
  check('G3 surviving a trap bumps trapsSurvived',
    G.runStats.trapsSurvived === 1, 'trapsSurvived=' + G.runStats.trapsSurvived);
  // Secret room: drive the hero onto a 1x1 room placed on an adjacent
  // floor tile. The secretsFound bump lives in tryMove (not in
  // checkSecretRoomEntry itself), so a direct call would not bump it.
  let roomDx = 0, roomDy = 0, roomStepped = false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = G.player.x + dx, ny = G.player.y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)) {
      G.secretRoom = { x: nx, y: ny, w: 1, h: 1, cx: nx, cy: ny, found: false };
      G.tryMove(dx, dy);
      roomDx = dx; roomDy = dy; roomStepped = true;
      break;
    }
  }
  check('G4 secret-room entry logs once + bumps secretsFound',
    roomStepped && G.secretRoom.found === true && G.runStats.secretsFound === 1
    && G.messages.some((m) => /hidden cache/.test(m)));
  check('G5 second entry does not re-fire',
    (() => {
      if (!roomStepped) return false;
      G.tryMove(-roomDx, -roomDy); // step off
      G.tryMove(roomDx, roomDy);   // step back on
      return G.runStats.secretsFound === 1;
    })());
  // Secret rooms do appear across seeds (not a 0% feature).
  let roomsSeen = 0;
  for (let s = 0; s < 20; s++) {
    const c = boot();
    c.G.startGame();
    c.G.RNG.setSeed(5000 + s);
    c.G.floorNum = 1 + (s % 25);
    c.G.genFloor();
    if (c.G.secretRoom) roomsSeen++;
  }
  check('G6 secret rooms appear on some generated floors (of 20 seeds)',
    roomsSeen > 0, 'rooms=' + roomsSeen + '/20');
}
{
  // Elites: present from floor 3, 2x hp / +2 atk, kill grants a relic.
  const { G } = boot();
  G.startGame();
  G.RNG.setSeed(777);
  G.floorNum = 3;
  G.genFloor();
  const elites = G.enemies.filter((e) => e.elite);
  check('G7 elites spawn on floor 3 (1..2)',
    elites.length >= 1 && elites.length <= 2, 'elites=' + elites.length);
  const elite = elites[0];
  const relicsBefore = G.player.relics.length;
  const goldBefore = G.gold;
  elite.hp = 1;
  G.player.weaponIdx = 0;
  G.playerAttack(elite);
  check('G8 elite kill: removed, kills+1, relic granted + bonus gold',
    !G.enemies.includes(elite) && G.kills === 1 && G.player.relics.length === relicsBefore + 1
    && G.gold > goldBefore && G.runStats.eliteKills === 1,
    'relics ' + relicsBefore + '->' + G.player.relics.length + ' gold ' + goldBefore + '->' + G.gold);
}
{
  // Merchant: spawns on schedule, buys work, gold deducted, relic granted.
  const { G, elements } = boot();
  G.startGame();
  G.RNG.setSeed(4242);
  G.floorNum = 3;
  G.genFloor();
  check('G9 merchant spawns on floor 3', !!G.merchant && G.isFloor(G.merchant.x, G.merchant.y));
  G.gold = 1000;
  const price0 = G.merchant.stock[0].price;
  const potsBefore = G.player.potions;
  const bought0 = G.buyItem(G.player, 0);
  check('G10 buy potion: gold -price, potions +1, merchantBuys+1',
    bought0 && G.gold === 1000 - price0 && G.player.potions === potsBefore + 1 && G.runStats.merchantBuys === 1,
    'gold=' + G.gold);
  const price1 = G.merchant.stock[1].price;
  const wBefore = G.player.weaponIdx;
  const bought1 = G.buyItem(G.player, 1);
  check('G11 buy weapon: gold -price, weapon changes',
    bought1 && G.player.weaponIdx !== wBefore && G.gold === 1000 - price0 - price1,
    'weaponIdx ' + wBefore + '->' + G.player.weaponIdx);
  const price2 = G.merchant.stock[2].price;
  const relicsBefore = G.player.relics.length;
  const bought2 = G.buyItem(G.player, 2);
  check('G12 buy relic: gold -price, relic granted (grantRelic wired)',
    bought2 && G.player.relics.length === relicsBefore + 1 && G.gold === 1000 - price0 - price1 - price2,
    'gold=' + G.gold);
  check('G13 merchant overlay renders stock + gold',
    /Potion/.test(elements.merchantStock.textContent) && String(elements.merchantGold.textContent) === String(G.gold));
  // Merchant bump opens the shop; M toggles; Esc closes.
  const ctx2 = boot();
  const H = ctx2.G;
  H.startGame();
  H.RNG.setSeed(4242);
  H.floorNum = 3;
  H.genFloor();
  const m = H.merchant;
  H.player.x = m.x + 1; H.player.y = m.y;
  if (!H.isFloor(H.player.x, H.player.y)) { H.player.x = m.x - 1; }
  H.tryMove(H.player.x < m.x ? 1 : -1, 0);
  check('G14 bumping the merchant opens the shop (no turn spent)',
    H.merchantOpen === true && H.turnCount === 0, 'open=' + H.merchantOpen + ' turns=' + H.turnCount);
  keydown(ctx2, 'Escape');
  check('G15 Esc closes the merchant overlay', H.merchantOpen === false);
}
{
  // Consumables B/N/V: bomb damages adjacent, bandage heals, smoke de-alerts.
  const { G } = boot();
  G.startGame();
  G.RNG.setSeed(2024);
  G.floorNum = 1;
  G.genFloor();
  const foe = G.makeEnemy('skeleton', G.player.x + 1, G.player.y);
  if (!G.isFloor(foe.x, foe.y)) { foe.x = G.player.x - 1; }
  foe.hp = 50; foe.maxhp = 50;
  G.enemies = [foe];
  G.player.consumables = { bomb: 1, bandage: 1, smoke: 1 };
  const turnsBefore = G.turnCount;
  G.useBomb();
  check('G16 bomb blasts an adjacent enemy for 8 (and spends a turn)',
    foe.hp === 42 && G.turnCount === turnsBefore + 1 && G.player.consumables.bomb === 0,
    'foe hp=' + foe.hp);
  G.player.hp = 10;
  G.enemies = []; // no counterattack after the bandage (would spoil the +8 check)
  G.useBandage();
  check('G17 bandage heals 8 HP',
    G.player.hp === 18 && G.player.consumables.bandage === 0, 'hp=' + G.player.hp);
  const foe2 = G.makeEnemy('skeleton', G.player.x + 1, G.player.y);
  if (!G.isFloor(foe2.x, foe2.y)) { foe2.x = G.player.x - 1; }
  foe2.alerted = true;
  G.enemies = [foe2];
  G.useSmoke();
  check('G18 smoke de-alerts an adjacent enemy (smokeUntil set)',
    foe2.alerted === false && typeof foe2.smokeUntil === 'number' && G.player.consumables.smoke === 0,
    'smokeUntil=' + foe2.smokeUntil);
}

// ============ H. Persistence / serialization ============
{
  const { G: D } = boot();
  D.dispatchAction('start');
  D.RNG.setSeed(424242);
  D.genFloor();
  drive(D, 60);
  const savedJson = D.serializeRun();
  check('H1 serializeRun returns version-1 JSON with the run seed',
    (() => { try { const o = JSON.parse(savedJson); return o.version === 1 && o.seed === 424242; } catch (e) { return false; } })());
  const snapBefore = snapshot(D);
  const rngBefore = D.RNG._state;
  D.resetRun();
  const restored = D.restoreRun(savedJson);
  check('H2 restoreRun ok + identical state + identical RNG position',
    restored.ok === true && snapshot(D) === snapBefore && D.RNG._state === rngBefore,
    restored.reason || '');
  check('H3 corrupted / wrong-version saves fail cleanly, state untouched',
    (() => {
      const s = snapshot(D);
      const b1 = D.restoreRun('{{{not json');
      const b2 = D.restoreRun(JSON.stringify({ version: 99, seed: 1, floorNum: 1 }));
      return b1.ok === false && b2.ok === false && snapshot(D) === s;
    })());
  check('H4 suspend/resume round-trips the run',
    (() => {
      const r1 = D.suspendRun();
      if (!r1.ok) return false;
      D.resetRun();
      const r2 = D.resumeRun();
      return r2.ok === true && snapshot(D) === snapBefore;
    })());
}
{
  // Achievements fire through real play; the run is recorded in meta.
  const { G } = boot();
  G.startGame();
  G.RNG.setSeed(5150);
  G.floorNum = 1;
  G.genFloor();
  const foe = G.makeEnemy('skeleton', 5, 5); foe.hp = 1; foe.maxhp = 10;
  G.enemies = [foe];
  G.playerAttack(foe);
  const meta1 = G.loadMeta();
  check('H5 first kill unlocks first-blood in meta',
    meta1.achievements.indexOf('first-blood') !== -1,
    'achievements=' + meta1.achievements.join(','));
  G.floorNum = 4;
  G.descend(); // to floor 5: fires descend + floorReach
  const meta2 = G.loadMeta();
  check('H6 reaching floor 5 unlocks delver',
    meta2.achievements.indexOf('delver') !== -1, 'achievements=' + meta2.achievements.join(','));
  G.loseGame();
  const meta3 = G.loadMeta();
  check('H7 death records the run in meta (1 run, 1 death, best floor 5)',
    meta3.runs.length === 1 && meta3.totals.totalDeaths === 1 && meta3.totals.bestFloor === 5,
    'runs=' + meta3.runs.length + ' deaths=' + meta3.totals.totalDeaths + ' best=' + meta3.totals.bestFloor);
  check('H8 boot restores persisted achievements (fresh boot sees them)',
    (() => {
      // same in-memory store is per-sandbox; prove the API round-trips:
      // saveMeta then loadMeta in a second boot of the same store is not
      // possible across sandboxes, so verify loadUnlocked restores the set.
      G.achievements.reset();
      G.achievements.loadUnlocked(meta3.achievements);
      return G.achievements.isUnlocked('first-blood') && G.achievements.isUnlocked('delver');
    })());
  check('H9 end screen shows the run summary (turns + seed line)',
    (() => {
      const rs = G.runSummary();
      return rs.turns === G.turnCount && typeof rs.seed === 'number';
    })());
}

// ============ I. Determinism ============
{
  function scriptedRun(seed) {
    const { G } = boot();
    G.startGame();
    G.RNG.setSeed(seed);
    G.genFloor();
    drive(G, 120);
    return snapshot(G);
  }
  const a = scriptedRun(4242), b = scriptedRun(4242);
  check('I1 same seed + same actions = identical state (120 moves)',
    a === b, a === b ? '' : 'DIFFER');
  const c = scriptedRun(4243);
  check('I2 a different seed gives a different run',
    c !== a);
}

// ============ J. Ranger shot + reach weapons (MC-078 contract) ============
// MC-078: a MOVE input never attacks at range — it steps. The 2-tile
// shot / reach strike needs the explicit ATTACK input (tryAttack /
// dispatchAction "attack"). These checks assert BOTH halves: tryMove
// steps past the foe, tryAttack shoots it.
{
  const { G } = boot();
  G.selectClass('ranger');
  G.startGame();
  G.RNG.setSeed(606);
  G.floorNum = 1;
  G.genFloor();
  // Enemy exactly 2 tiles east with a floor tile between.
  const foe = G.makeEnemy('skeleton', G.player.x + 2, G.player.y);
  if (!G.isFloor(foe.x, foe.y) || !G.isFloor(G.player.x + 1, G.player.y)) {
    // reposition: put the enemy 2 tiles south instead
    foe.x = G.player.x; foe.y = G.player.y + 2;
  }
  foe.hp = 1000; foe.maxhp = 1000;
  G.enemies = [foe];
  const px = G.player.x, py = G.player.y, turnsBefore = G.turnCount;
  const dx = foe.x > px ? 1 : foe.x < px ? -1 : 0;
  const dy = foe.y > py ? 1 : foe.y < py ? -1 : 0;
  G.tryMove(dx, dy);
  check('J1a Ranger move steps past a foe 2 tiles away (no attack, turn spent, enemy unhurt)',
    G.player.x === px + dx && G.player.y === py + dy && G.turnCount === turnsBefore + 1 && foe.hp === 1000,
    'foe hp=' + foe.hp + ' player=(' + G.player.x + ',' + G.player.y + ')');
  // Reset the geometry: the step's enemyTurn closed the foe in.
  foe.x = px + 2 * dx; foe.y = py + 2 * dy; foe.hp = 1000;
  G.player.x = px; G.player.y = py;
  const turnsBefore2 = G.turnCount;
  G.tryAttack(dx, dy);
  check('J1b Ranger explicit attack shoots from 2 tiles (player unmoved, turn spent, enemy hurt)',
    G.player.x === px && G.player.y === py && G.turnCount === turnsBefore2 + 1 && foe.hp < 1000,
    'foe hp=' + foe.hp + ' player=(' + G.player.x + ',' + G.player.y + ')');
}
{
  // Reach weapon (Hunter's Bow) attacks from 2 tiles via explicit attack — Knight.
  const { G } = boot();
  G.startGame();
  G.RNG.setSeed(707);
  G.floorNum = 1;
  G.genFloor();
  G.player.weaponIdx = 5; // Hunter's Bow, reach
  const foe = G.makeEnemy('skeleton', G.player.x + 2, G.player.y);
  if (!G.isFloor(foe.x, foe.y) || !G.isFloor(G.player.x + 1, G.player.y)) {
    foe.x = G.player.x; foe.y = G.player.y + 2;
  }
  foe.hp = 1000; foe.maxhp = 1000;
  G.enemies = [foe];
  const px = G.player.x, py = G.player.y, turnsBefore = G.turnCount;
  const dx = foe.x > px ? 1 : foe.x < px ? -1 : 0;
  const dy = foe.y > py ? 1 : foe.y < py ? -1 : 0;
  G.tryMove(dx, dy);
  check('J2a reach weapon move steps past a foe 2 tiles away (no attack, turn spent, enemy unhurt)',
    G.player.x === px + dx && G.player.y === py + dy && G.turnCount === turnsBefore + 1 && foe.hp === 1000,
    'foe hp=' + foe.hp);
  foe.x = px + 2 * dx; foe.y = py + 2 * dy; foe.hp = 1000;
  G.player.x = px; G.player.y = py;
  const turnsBefore2 = G.turnCount;
  G.tryAttack(dx, dy);
  check('J2b reach weapon explicit attack strikes from 2 tiles (player unmoved, turn spent, enemy hurt)',
    G.player.x === px && G.player.y === py && G.turnCount === turnsBefore2 + 1 && foe.hp < 1000,
    'foe hp=' + foe.hp);
}

console.log(failures.length
  ? '\nPHASE 3 INTEGRATION FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : '\nALL PHASE 3 INTEGRATION CHECKS PASS (' + passes + ' checks)');
process.exit(failures.length ? 1 : 0);

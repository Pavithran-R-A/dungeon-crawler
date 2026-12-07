'use strict';
// THE MOSSY CRYPT — MC9 Wave 2 W-COMBAT: combat/event integrity matrix.
//
// Systematic exactly-once matrix over every kill/event path: primary
// bump, ranged shot, reach strike, pierce secondary, bomb, explosion
// blast, thorns, splitter deaths, elite rewards, class healing, relic
// effects, simultaneous lethal events, boss death + player death in the
// SAME action, and floor transitions during nested events. Every cell
// reproduces the scenario in a vm-booted real game and asserts the
// resolution happened EXACTLY ONCE — no duplicate gold / potions /
// kills / achievements / healing / boss progression — and that no kill
// was silently LOST either (M2-25: a pierce-killed boss used to descend
// mid-swing, discarding the main target's unresolved death).
//
// Boot pattern follows tests/harness/mc9-mc86-double-kill.cjs.
// RNG convention: withRng(0.5) makes every rnd(2,9) loot roll exactly 6
// and every 40% potion roll a MISS (0.5 >= 0.40); withRng(0.36) makes
// loot 4 and the potion roll a HIT. All gold assertions are exact.
//
// Usage: node tests/harness/mc9-combat2-matrix.cjs
// Exits 0 only when every check passes.
const { boot, script } = require('./vm-boot.cjs');

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}

// Flat all-floor board: deterministic placement tests.
function flatFloor(G, seed) {
  G.startGame();
  if (seed !== undefined) G.RNG.setSeed(seed);
  G.grid = [];
  for (let y = 0; y < G.ROWS; y++) G.grid.push(new Array(G.COLS).fill(G.TILE_FLOOR));
  G.enemies = [];
  G.items = [];
  G.floats = [];
  G.traps = [];
  G.merchant = null;
  G.stairs = { x: G.COLS - 2, y: G.ROWS - 2 };
  G.player.x = 13; G.player.y = 8;
  G.player.hp = G.player.maxhp;
  G.gold = 0;
  G.gameState = 'playing';
  G.floorNum = 1;
}

function withRng(G, value, fn) {
  const orig = G.RNG.next;
  G.RNG.next = function () { return value; };
  try { return fn(); } finally { G.RNG.next = orig; }
}

function potionsAt(G, x, y) {
  return G.items.filter((it) => it.kind === 'potion' && it.x === x && it.y === y).length;
}
function eliteKills(G) { return (G.runStats && G.runStats.eliteKills) || 0; }
function bossesSlain(G) { return (G.runStats && G.runStats.bossesSlain) || 0; }

function skel(G, x, y, hp) {
  const e = G.makeEnemy('skeleton', x, y);
  e.hp = hp; e.maxhp = Math.max(hp, e.maxhp);
  return e;
}
function wisp(G, x, y, hp) {
  const e = G.makeEnemy('wisp', x, y);
  e.hp = hp; e.maxhp = Math.max(hp, e.maxhp);
  return e;
}
function king(G, x, y, hp) {
  const e = G.makeEnemy('king', x, y);
  e.hp = hp; e.maxhp = Math.max(hp, e.maxhp);
  return e;
}

// ================= M2-01..03: primary / ranged / reach kills =================
{
  const G = boot(script);
  flatFloor(G, 101);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const foe = skel(G, 14, 8, 1);
  G.enemies = [foe];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.playerAttack(foe));
  check('M2-01 primary bump kill resolves exactly once (kills +1, gold +6, no potion)',
    G.kills === k0 + 1 && G.gold === g0 + 6 && potionsAt(G, 14, 8) === 0,
    'kills=' + G.kills + ' gold=' + G.gold + ' potions=' + potionsAt(G, 14, 8));
}
{
  const G = boot(script);
  flatFloor(G, 102);
  G.player.classId = 'ranger'; G.player.weaponIdx = 0;
  const foe = skel(G, 15, 8, 1);
  G.enemies = [foe];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.tryAttack(1, 0));
  check('M2-02 Ranger 2-tile shot kill resolves exactly once (kills +1, gold +6)',
    G.kills === k0 + 1 && G.gold === g0 + 6 && G.enemies.length === 0,
    'kills=' + G.kills + ' gold=' + G.gold + ' enemies=' + G.enemies.length);
}
{
  const G = boot(script);
  flatFloor(G, 103);
  G.player.classId = 'knight'; G.player.weaponIdx = 5; // Hunter's Bow, reach
  const foe = skel(G, 15, 8, 1);
  G.enemies = [foe];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.tryAttack(1, 0));
  check('M2-03 reach-weapon 2-tile strike kill resolves exactly once (kills +1, gold +6)',
    G.kills === k0 + 1 && G.gold === g0 + 6 && G.enemies.length === 0,
    'kills=' + G.kills + ' gold=' + G.gold + ' enemies=' + G.enemies.length);
}

// ================= M2-04..06: pierce / bomb kills =================
{
  const G = boot(script);
  flatFloor(G, 104);
  G.player.weaponIdx = 9; // Ember Axe, pierce
  G.player.classId = 'knight';
  const target = skel(G, 14, 8, 1);
  const victim = skel(G, 15, 8, 1);
  G.enemies = [target, victim];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.playerAttack(target));
  check('M2-04 pierce secondary kill: both deaths pay once (kills +2, gold +12)',
    G.kills === k0 + 2 && G.gold === g0 + 12 && G.enemies.length === 0,
    'kills=' + G.kills + ' gold=' + G.gold);
}
{
  const G = boot(script);
  flatFloor(G, 105);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const foe = skel(G, 14, 8, 1);
  G.enemies = [foe];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.damageEnemy(foe, 8, 'The bomb blasts the ' + foe.name));
  check('M2-05 bomb kill resolves exactly once (kills +1, gold +6)',
    G.kills === k0 + 1 && G.gold === g0 + 6 && G.enemies.length === 0,
    'kills=' + G.kills + ' gold=' + G.gold);
}
{
  const G = boot(script);
  flatFloor(G, 106);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  G.player.consumables = { bomb: 1, bandage: 1, smoke: 0 };
  const a = skel(G, 14, 8, 1);
  const b = skel(G, 13, 7, 1);
  G.enemies = [a, b];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.useBomb());
  check('M2-06 bomb multi-kill: each adjacent enemy pays once (kills +2, gold +12, bomb spent)',
    G.kills === k0 + 2 && G.gold === g0 + 12 && G.enemies.length === 0
    && G.player.consumables.bomb === 0,
    'kills=' + G.kills + ' gold=' + G.gold + ' bombs=' + G.player.consumables.bomb);
}

// ================= M2-07..08: explosion kill / thorns =================
{
  const G = boot(script);
  flatFloor(G, 107);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const w = wisp(G, 18, 8, 1);
  const v = skel(G, 19, 8, 1);
  G.enemies = [w, v];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.playerAttack(w));
  check('M2-07 explosion kill: wisp + blast victim pay once each (kills +2, gold +12)',
    G.kills === k0 + 2 && G.gold === g0 + 12 && G.enemies.length === 0,
    'kills=' + G.kills + ' gold=' + G.gold);
}
{
  const G = boot(script);
  flatFloor(G, 108);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  G.applyRelic(G.player, 'thornmail'); // thorns +2
  const foe = skel(G, 14, 8, 2);
  G.enemies = [foe];
  const k0 = G.kills, g0 = G.gold;
  G.enemyDamagePlayer(foe, foe.atk);
  const afterFirst = foe.hp;
  G.enemyDamagePlayer(foe, foe.atk);
  check('M2-08 thorns can never kill (capped below lethal): foe survives at 1 HP, kills +0',
    foe.hp === 1 && afterFirst === 1 && G.kills === k0 && G.gold === g0 && G.enemies.length === 1,
    'foe hp after 1st/2nd hit: ' + afterFirst + '/' + foe.hp + ' kills=' + G.kills);
}

// ================= M2-09..11: splitter deaths =================
{
  const G = boot(script);
  flatFloor(G, 109);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const slime = G.makeEnemy('broodslime', 14, 8);
  slime.hp = 1; slime.maxhp = 1;
  G.enemies = [slime];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.playerAttack(slime));
  check('M2-09 splitter bump-kill spawns exactly 2 mites, kills +1, gold +6',
    G.kills === k0 + 1 && G.gold === g0 + 6 && G.enemies.length === 2
    && G.enemies.every((e) => e.type === 'mite'),
    'kills=' + G.kills + ' gold=' + G.gold + ' enemies=' + G.enemies.map((e) => e.type).join(','));
}
{
  const G = boot(script);
  flatFloor(G, 110);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const w = wisp(G, 14, 8, 1);
  const slime = G.makeEnemy('broodslime', 15, 8);
  slime.hp = 1; slime.maxhp = 1;
  G.enemies = [w, slime];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.playerAttack(w));
  check('M2-10 splitter killed by blast spawns NO children (deathEffects:false), kills +2',
    G.kills === k0 + 2 && G.gold === g0 + 12 && G.enemies.length === 0,
    'kills=' + G.kills + ' gold=' + G.gold + ' enemies=' + G.enemies.length);
}
{
  const G = boot(script);
  flatFloor(G, 111);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const slime = G.makeEnemy('broodslime', 14, 8);
  slime.hp = 1; slime.maxhp = 1;
  G.enemies = [slime];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.damageEnemy(slime, 8, 'The bomb blasts the ' + slime.name));
  check('M2-11 splitter bomb-kill spawns exactly 2 mites (death effects run on bomb path)',
    G.kills === k0 + 1 && G.gold === g0 + 6 && G.enemies.length === 2
    && G.enemies.every((e) => e.type === 'mite'),
    'kills=' + G.kills + ' gold=' + G.gold + ' enemies=' + G.enemies.map((e) => e.type).join(','));
}

// ================= M2-12..14: elite rewards, every path =================
{
  const G = boot(script);
  flatFloor(G, 112);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const foe = skel(G, 14, 8, 1);
  G.makeElite(foe);
  foe.hp = 1;
  G.enemies = [foe];
  const k0 = G.kills, g0 = G.gold, e0 = eliteKills(G), r0 = G.player.relics.length;
  withRng(G, 0.5, () => G.playerAttack(foe));
  // Loot 6 + elite bonus rnd(10,20)=15 + floor*5=5 -> 20; total +26.
  check('M2-12 elite primary kill: bonus gold + relic paid once (gold +26, eliteKills +1, relics +1)',
    G.kills === k0 + 1 && G.gold === g0 + 26 && eliteKills(G) === e0 + 1
    && G.player.relics.length === r0 + 1,
    'kills=' + G.kills + ' gold=' + G.gold + ' eliteKills=' + eliteKills(G) + ' relics=' + G.player.relics.length);
}
{
  const G = boot(script);
  flatFloor(G, 113);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const w = wisp(G, 14, 8, 1);
  const foe = skel(G, 15, 8, 1);
  G.makeElite(foe);
  foe.hp = 1;
  G.enemies = [w, foe];
  const k0 = G.kills, g0 = G.gold, e0 = eliteKills(G), r0 = G.player.relics.length;
  withRng(G, 0.5, () => G.playerAttack(w));
  // Wisp loot 6 + elite loot 6 + elite bonus 20 -> +32.
  check('M2-13 elite blast kill: bonus gold + relic paid once (gold +32, eliteKills +1, relics +1)',
    G.kills === k0 + 2 && G.gold === g0 + 32 && eliteKills(G) === e0 + 1
    && G.player.relics.length === r0 + 1,
    'kills=' + G.kills + ' gold=' + G.gold + ' eliteKills=' + eliteKills(G) + ' relics=' + G.player.relics.length);
}
{
  const G = boot(script);
  flatFloor(G, 114);
  G.player.classId = 'ranger'; G.player.weaponIdx = 0;
  const foe = skel(G, 15, 8, 1);
  G.makeElite(foe);
  foe.hp = 1;
  G.enemies = [foe];
  const k0 = G.kills, g0 = G.gold, e0 = eliteKills(G), r0 = G.player.relics.length;
  withRng(G, 0.5, () => G.tryAttack(1, 0));
  check('M2-14 elite ranged kill: bonus gold + relic paid once (gold +26, eliteKills +1)',
    G.kills === k0 + 1 && G.gold === g0 + 26 && eliteKills(G) === e0 + 1
    && G.player.relics.length === r0 + 1,
    'kills=' + G.kills + ' gold=' + G.gold + ' eliteKills=' + eliteKills(G));
}

// ================= M2-15..16: Acolyte heal-on-kill, every path =================
{
  const G = boot(script);
  flatFloor(G, 115);
  G.player.weaponIdx = 0; G.player.classId = 'acolyte';
  G.player.hp = G.player.maxhp - 10;
  const foe = skel(G, 14, 8, 1);
  G.enemies = [foe];
  const hp0 = G.player.hp;
  withRng(G, 0.5, () => G.playerAttack(foe));
  check('M2-15a Acolyte primary kill heals +4 exactly once',
    G.player.hp === hp0 + 4, 'hp ' + hp0 + ' -> ' + G.player.hp);
}
{
  const G = boot(script);
  flatFloor(G, 116);
  G.player.weaponIdx = 0; G.player.classId = 'acolyte';
  G.player.hp = G.player.maxhp - 10;
  const foe = skel(G, 14, 8, 1);
  G.enemies = [foe];
  const hp0 = G.player.hp;
  withRng(G, 0.5, () => G.damageEnemy(foe, 8, 'The bomb blasts the ' + foe.name));
  check('M2-15b Acolyte bomb kill heals +4 exactly once',
    G.player.hp === hp0 + 4, 'hp ' + hp0 + ' -> ' + G.player.hp);
}
{
  const G = boot(script);
  flatFloor(G, 117);
  G.player.weaponIdx = 0; G.player.classId = 'acolyte';
  G.player.hp = G.player.maxhp - 10;
  const w = wisp(G, 18, 8, 1);
  const v = skel(G, 19, 8, 1);
  G.enemies = [w, v];
  const hp0 = G.player.hp;
  withRng(G, 0.5, () => G.playerAttack(w));
  check('M2-15c Acolyte blast 2-kill heals +8 (+4 per kill, not per resolution)',
    G.player.hp === hp0 + 8, 'hp ' + hp0 + ' -> ' + G.player.hp);
}
{
  const G = boot(script);
  flatFloor(G, 118);
  G.player.weaponIdx = 9; // Ember Axe, pierce
  G.player.classId = 'acolyte';
  G.player.hp = G.player.maxhp - 10;
  const target = skel(G, 14, 8, 1);
  const victim = skel(G, 15, 8, 1);
  G.enemies = [target, victim];
  const hp0 = G.player.hp;
  withRng(G, 0.5, () => G.playerAttack(target));
  check('M2-15d Acolyte pierce 2-kill heals +8 (+4 per kill)',
    G.player.hp === hp0 + 8, 'hp ' + hp0 + ' -> ' + G.player.hp);
}
{
  const G = boot(script);
  flatFloor(G, 119);
  G.player.weaponIdx = 0; G.player.classId = 'acolyte';
  G.player.hp = G.player.maxhp - 2;
  const foe = skel(G, 14, 8, 1);
  G.enemies = [foe];
  withRng(G, 0.5, () => G.playerAttack(foe));
  check('M2-16 Acolyte heal never overheals (maxhp-2 kill -> exactly maxhp)',
    G.player.hp === G.player.maxhp, 'hp=' + G.player.hp + ' maxhp=' + G.player.maxhp);
}

// ================= M2-17..19: relic effects on kill/damage =================
{
  const G = boot(script);
  flatFloor(G, 120);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  G.applyRelic(G.player, 'vampiric-fang'); // lifesteal 0.10
  G.player.hp = G.player.maxhp - 5;
  const foe = skel(G, 14, 8, 100);
  G.enemies = [foe];
  const hp0 = G.player.hp;
  withRng(G, 0.5, () => G.playerAttack(foe));
  // Dmg = (4 + knight 2) + rnd(0,2)=1 -> 7; lifesteal max(1, floor(7*0.10)) = 1.
  check('M2-17 lifesteal heals exactly once per attack (+1 on a 7-damage hit)',
    G.player.hp === hp0 + 1 && G.kills === 0, 'hp ' + hp0 + ' -> ' + G.player.hp + ' kills=' + G.kills);
}
{
  const G = boot(script);
  flatFloor(G, 121);
  G.player.weaponIdx = 9; // Ember Axe, pierce
  G.player.classId = 'knight';
  G.applyRelic(G.player, 'vampiric-fang'); // lifesteal 0.10
  G.player.hp = G.player.maxhp - 5;
  const target = skel(G, 14, 8, 100);
  const victim = skel(G, 15, 8, 100);
  G.enemies = [target, victim];
  const hp0 = G.player.hp;
  withRng(G, 0.5, () => G.playerAttack(target));
  // Main dmg = (14 + 2) + 1 = 17; lifesteal max(1, floor(17*0.10)) = 1, once.
  check('M2-18 lifesteal with pierce heals once from main damage only (+1, not +2)',
    G.player.hp === hp0 + 1 && G.kills === 0, 'hp ' + hp0 + ' -> ' + G.player.hp);
}
{
  const G = boot(script);
  flatFloor(G, 122);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  G.applyRelic(G.player, 'golden-chalice'); // goldMult 1.25
  const foe = skel(G, 14, 8, 1);
  G.enemies = [foe];
  const g0 = G.gold;
  const expected = Math.round(6 * G.goldMult() * G.getGoldMult());
  withRng(G, 0.5, () => G.playerAttack(foe));
  check('M2-19 Golden Chalice gold multiplier applied exactly once (gold +' + expected + ')',
    G.gold === g0 + expected, 'gold ' + g0 + ' -> ' + G.gold + ' (expected +' + expected + ')');
}

// ================= M2-20..22: potion drops / chain reactions =================
{
  const G = boot(script);
  flatFloor(G, 123);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const w = wisp(G, 18, 8, 1);
  const v = skel(G, 19, 8, 1);
  G.enemies = [w, v];
  withRng(G, 0.36, () => G.playerAttack(w));
  check('M2-20 potion drops exactly once per kill at RNG 0.36 (1 at each death tile)',
    potionsAt(G, 18, 8) === 1 && potionsAt(G, 19, 8) === 1,
    'potions (18,8)=' + potionsAt(G, 18, 8) + ' (19,8)=' + potionsAt(G, 19, 8));
}
{
  const G = boot(script);
  flatFloor(G, 124);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  G.items.push({ kind: 'potion', x: 14, y: 8 });
  const foe = skel(G, 14, 8, 1);
  G.enemies = [foe];
  withRng(G, 0.36, () => G.playerAttack(foe));
  check('M2-21 no second potion when the death tile already holds one (still exactly 1)',
    potionsAt(G, 14, 8) === 1, 'potions at (14,8)=' + potionsAt(G, 14, 8));
}
{
  const G = boot(script);
  flatFloor(G, 125);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const a = wisp(G, 14, 8, 1);
  const b = wisp(G, 15, 8, 1);
  const c = skel(G, 16, 8, 3);
  G.enemies = [a, b, c];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.playerAttack(a));
  check('M2-22 NO chain reactions: blast-killed wisp does not explode (C survives at full HP)',
    G.kills === k0 + 2 && G.gold === g0 + 12 && G.enemies.length === 1
    && G.enemies[0] === c && c.hp === 3,
    'kills=' + G.kills + ' gold=' + G.gold + ' enemies=' + G.enemies.length + ' C hp=' + c.hp);
}

// ================= M2-23..24: boss + hero die in the SAME action =================
{
  const G = boot(script);
  flatFloor(G, 126);
  G.floorNum = 5;
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  G.player.hp = 4;
  const w = wisp(G, 14, 8, 1);
  const k = king(G, 15, 8, 3);
  G.enemies = [w, k];
  const k0 = G.kills, g0 = G.gold, b0 = bossesSlain(G);
  withRng(G, 0.5, () => G.playerAttack(w));
  // Wisp loot unpaid (run ended — frozen payAfterDeath rule); king loot +6 paid.
  check('M2-23 blast kills boss AND hero: boss recorded once, NO descend, run dead (kills +2, gold +6, floor 5)',
    G.kills === k0 + 2 && G.gold === g0 + 6 && bossesSlain(G) === b0 + 1
    && G.floorNum === 5 && G.gameState === 'dead',
    'kills=' + G.kills + ' gold=' + G.gold + ' bossesSlain=' + bossesSlain(G) + ' floor=' + G.floorNum + ' state=' + G.gameState);
}
{
  const G = boot(script);
  flatFloor(G, 127);
  G.floorNum = 5;
  G.player.weaponIdx = 9; // Ember Axe, pierce
  G.player.classId = 'knight';
  G.player.hp = 4;
  const w = wisp(G, 14, 8, 1);
  const s = skel(G, 15, 8, 1);
  const k = king(G, 14, 7, 3);
  G.enemies = [w, s, k];
  const k0 = G.kills, g0 = G.gold, b0 = bossesSlain(G);
  withRng(G, 0.5, () => G.playerAttack(w));
  // Skeleton loot +6 (pierce, while playing); king loot +6 (blast, payAfterDeath); wisp unpaid.
  check('M2-24 pierce + blast kill boss AND hero: boss once, NO descend, run dead (kills +3, gold +12, floor 5)',
    G.kills === k0 + 3 && G.gold === g0 + 12 && bossesSlain(G) === b0 + 1
    && G.floorNum === 5 && G.gameState === 'dead',
    'kills=' + G.kills + ' gold=' + G.gold + ' bossesSlain=' + bossesSlain(G) + ' floor=' + G.floorNum + ' state=' + G.gameState);
}

// ================= M2-25: pierce-killed boss must not lose the main kill =================
{
  const G = boot(script);
  flatFloor(G, 128);
  G.floorNum = 5;
  G.player.weaponIdx = 9; // Ember Axe, pierce
  G.player.classId = 'knight';
  const target = skel(G, 14, 8, 1);
  const k = king(G, 15, 8, 1);
  G.enemies = [target, k];
  const k0 = G.kills, g0 = G.gold, b0 = bossesSlain(G);
  withRng(G, 0.5, () => G.playerAttack(target));
  check('M2-25a pierce-killed boss descends AFTER the main kill is resolved (kills +2, gold +12, floor 6)',
    G.kills === k0 + 2 && G.gold === g0 + 12 && bossesSlain(G) === b0 + 1 && G.floorNum === 6,
    'kills=' + G.kills + ' gold=' + G.gold + ' bossesSlain=' + bossesSlain(G) + ' floor=' + G.floorNum);
}
{
  const G = boot(script);
  flatFloor(G, 129);
  G.floorNum = 5;
  G.player.weaponIdx = 9; // Ember Axe, pierce
  G.player.classId = 'knight';
  const w = wisp(G, 14, 8, 1);
  const k = king(G, 15, 8, 1);
  G.enemies = [w, k];
  const k0 = G.kills, g0 = G.gold, b0 = bossesSlain(G);
  withRng(G, 0.5, () => G.playerAttack(w));
  check('M2-25b main-target wisp is not lost when its pierce victim is a boss (kills +2, gold +12, floor 6)',
    G.kills === k0 + 2 && G.gold === g0 + 12 && bossesSlain(G) === b0 + 1 && G.floorNum === 6,
    'kills=' + G.kills + ' gold=' + G.gold + ' bossesSlain=' + bossesSlain(G) + ' floor=' + G.floorNum);
}

// ================= M2-26..28: boss kills descend / win, exactly once =================
{
  const G = boot(script);
  flatFloor(G, 130);
  G.floorNum = 5;
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const k = king(G, 14, 8, 1);
  G.enemies = [k];
  const k0 = G.kills, g0 = G.gold, b0 = bossesSlain(G);
  withRng(G, 0.5, () => G.damageEnemy(k, 8, 'The bomb blasts the ' + k.name));
  check('M2-26 bomb-killed boss descends exactly one floor (5 -> 6, kills +1, gold +6)',
    G.kills === k0 + 1 && G.gold === g0 + 6 && bossesSlain(G) === b0 + 1 && G.floorNum === 6,
    'kills=' + G.kills + ' gold=' + G.gold + ' bossesSlain=' + bossesSlain(G) + ' floor=' + G.floorNum);
}
{
  const G = boot(script);
  flatFloor(G, 131);
  G.floorNum = 25;
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const k = king(G, 14, 8, 1);
  G.enemies = [k];
  const k0 = G.kills, b0 = bossesSlain(G);
  withRng(G, 0.5, () => G.damageEnemy(k, 8, 'The bomb blasts the ' + k.name));
  check('M2-27 bomb-killed boss on floor 25 WINS the run (bossesSlain +1, state won)',
    G.kills === k0 + 1 && bossesSlain(G) === b0 + 1 && G.gameState === 'won',
    'kills=' + G.kills + ' bossesSlain=' + bossesSlain(G) + ' state=' + G.gameState);
}
{
  const G = boot(script);
  flatFloor(G, 132);
  G.floorNum = 5;
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const w = wisp(G, 14, 8, 1);
  const k = king(G, 15, 8, 3);
  G.enemies = [w, k];
  const k0 = G.kills, g0 = G.gold, b0 = bossesSlain(G);
  withRng(G, 0.5, () => G.damageEnemy(w, 8, 'The bomb blasts the ' + w.name));
  // Wisp loot unpaid (floor changed inside its death effects); king loot +6 paid.
  check('M2-28 bomb-blast-killed boss descends exactly one floor (5 -> 6, kills +2, gold +6)',
    G.kills === k0 + 2 && G.gold === g0 + 6 && bossesSlain(G) === b0 + 1 && G.floorNum === 6,
    'kills=' + G.kills + ' gold=' + G.gold + ' bossesSlain=' + bossesSlain(G) + ' floor=' + G.floorNum);
}

// ================= M2-29..31: simultaneous lethal events =================
{
  const G = boot(script);
  flatFloor(G, 133);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  const w = wisp(G, 14, 8, 1);
  const a = skel(G, 15, 8, 1);
  const b = skel(G, 14, 7, 1);
  G.enemies = [w, a, b];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.playerAttack(w));
  check('M2-29 one blast kills two enemies: both pay once (kills +3, gold +18)',
    G.kills === k0 + 3 && G.gold === g0 + 18 && G.enemies.length === 0,
    'kills=' + G.kills + ' gold=' + G.gold + ' enemies=' + G.enemies.length);
}
{
  const G = boot(script);
  flatFloor(G, 134);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  G.player.hp = 3;
  const a = skel(G, 14, 8, 9);
  const b = skel(G, 13, 7, 9);
  G.enemies = [a, b];
  G.enemyTurn();
  check('M2-30 enemy turn stops when the hero dies: only the first lethal hit lands (damageTaken 3, state dead)',
    G.gameState === 'dead' && G.player.hp === 0
    && ((G.runStats && G.runStats.damageTaken) || 0) === 3,
    'state=' + G.gameState + ' hp=' + G.player.hp + ' damageTaken=' + ((G.runStats && G.runStats.damageTaken) || 0));
}
{
  const G = boot(script);
  flatFloor(G, 135);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  G.player.hp = 4;
  const w = wisp(G, 14, 8, 1);
  G.enemies = [w];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.damageEnemy(w, 8, 'The bomb blasts the ' + w.name));
  check('M2-31 bomb-blast kills the hero: wisp counted, loot unpaid on a dead run (kills +1, gold +0, state dead)',
    G.kills === k0 + 1 && G.gold === g0 && G.gameState === 'dead' && G.enemies.length === 0,
    'kills=' + G.kills + ' gold=' + G.gold + ' state=' + G.gameState);
}

// ================= M2-32..36: nested-event floor transitions =================
{
  const G = boot(script);
  flatFloor(G, 136);
  G.player.weaponIdx = 0; G.player.classId = 'knight';
  G.player.consumables = { bomb: 1, bandage: 1, smoke: 0 };
  const a = skel(G, 14, 8, 1);
  const slime = G.makeEnemy('broodslime', 13, 7);
  slime.hp = 1; slime.maxhp = 1;
  G.enemies = [a, slime];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0.5, () => G.useBomb());
  check('M2-32 bomb kills skeleton + splitter: kills +2, gold +12, exactly 2 mites spawn',
    G.kills === k0 + 2 && G.gold === g0 + 12 && G.enemies.length === 2
    && G.enemies.every((e) => e.type === 'mite'),
    'kills=' + G.kills + ' gold=' + G.gold + ' enemies=' + G.enemies.map((e) => e.type).join(','));
}
{
  const G = boot(script);
  flatFloor(G, 137);
  G.floorNum = 5;
  G.player.classId = 'ranger'; G.player.weaponIdx = 0;
  const k = king(G, 15, 8, 1);
  G.enemies = [k];
  const k0 = G.kills, g0 = G.gold, b0 = bossesSlain(G);
  withRng(G, 0.5, () => G.tryAttack(1, 0));
  check('M2-33 ranged boss kill descends exactly one floor (5 -> 6, kills +1, gold +6)',
    G.kills === k0 + 1 && G.gold === g0 + 6 && bossesSlain(G) === b0 + 1 && G.floorNum === 6,
    'kills=' + G.kills + ' gold=' + G.gold + ' bossesSlain=' + bossesSlain(G) + ' floor=' + G.floorNum);
}
{
  const G = boot(script);
  flatFloor(G, 138);
  G.floorNum = 5;
  G.player.classId = 'knight'; G.player.weaponIdx = 5; // Hunter's Bow, reach
  const k = king(G, 15, 8, 1);
  G.enemies = [k];
  const k0 = G.kills, g0 = G.gold, b0 = bossesSlain(G);
  withRng(G, 0.5, () => G.tryAttack(1, 0));
  check('M2-34 reach boss kill descends exactly one floor (5 -> 6, kills +1, gold +6)',
    G.kills === k0 + 1 && G.gold === g0 + 6 && bossesSlain(G) === b0 + 1 && G.floorNum === 6,
    'kills=' + G.kills + ' gold=' + G.gold + ' bossesSlain=' + bossesSlain(G) + ' floor=' + G.floorNum);
}
{
  const G = boot(script);
  flatFloor(G, 139);
  G.floorNum = 5;
  G.player.weaponIdx = 0; G.player.classId = 'acolyte';
  G.player.hp = G.player.maxhp - 10;
  const w = wisp(G, 18, 8, 1);
  const k = king(G, 19, 8, 3);
  G.enemies = [w, k];
  const hp0 = G.player.hp, maxhp0 = G.player.maxhp, k0 = G.kills, b0 = bossesSlain(G);
  const g0 = G.gold;
  withRng(G, 0.5, () => G.playerAttack(w));
  // FROZEN RULE (MC-069 / resolveKill floor-gone guard): the wisp's
  // OWN rewards are NOT paid — its blast descended the floor inside
  // onEnemyDeath, so its resolveKill returns ended before paying.
  // Only the blast victim's payAfterDeath rewards are recorded: the
  // king's heal +4 and loot +6. Asserting +8/+12 here would contradict
  // the documented contract (see the evidence log §M2-35).
  // §4.5 M1 (MC-112) PIN UPDATE — the boss kill now also grants the
  // F5 Boss Milestone Boon. This harness never calls setDifficulty,
  // so the run is Wanderer (difficulty.js default), and the Wanderer
  // F5 grant is +1 atk / +5 max HP (round-half-up of 4 x 1.25), which
  // heals +5 current HP like every max-HP grant (_gainMaxHp). So the
  // expected HP is hp0 + 4 (Acolyte heal-on-kill for the king) + 5
  // (milestone max-HP heal) = hp0 + 9, and maxhp is maxhp0 + 5. The
  // frozen rule is unchanged: the wisp's own heal/loot stay unpaid.
  check('M2-35 Acolyte blast-kills boss + wisp: victim heal +4 / loot +6 paid, wisp own unpaid per frozen rule (floor 6)',
    G.player.hp === hp0 + 9 && G.player.maxhp === maxhp0 + 5 && G.gold === g0 + 6 && G.kills === k0 + 2 && bossesSlain(G) === b0 + 1 && G.floorNum === 6,
    'hp ' + hp0 + ' -> ' + G.player.hp + ' (maxhp ' + maxhp0 + ' -> ' + G.player.maxhp + ') gold ' + g0 + ' -> ' + G.gold + ' kills=' + G.kills + ' bossesSlain=' + bossesSlain(G) + ' floor=' + G.floorNum);
}
{
  // MC-086 A re-checked inside the matrix: pierce-triggered explosion
  // kills the original target — exactly once (kills +2, gold +12).
  const G = boot(script);
  flatFloor(G, 140);
  G.player.weaponIdx = 9; // Ember Axe, pierce
  G.player.classId = 'knight';
  G.player.hp = G.player.maxhp;
  const dmg = withRng(G, 0, () => G.getPlayerAtk());
  const target = skel(G, 14, 8, dmg + 3);
  const w = wisp(G, 15, 8, 1);
  G.enemies = [target, w];
  const k0 = G.kills, g0 = G.gold;
  withRng(G, 0, () => G.playerAttack(target));
  check('M2-36 MC-086 case in-matrix: pierce blast kills the original target once (kills +2, gold +4)',
    G.kills === k0 + 2 && G.gold === g0 + 4 && G.enemies.length === 0,
    'kills=' + G.kills + ' gold=' + G.gold + ' enemies=' + G.enemies.length);
}

console.log('\n' + (failures.length
  ? 'MC9 COMBAT2 MATRIX FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : 'ALL MC9 COMBAT2 MATRIX CHECKS PASS (' + passes.length + ' checks)'));
process.exit(failures.length ? 1 : 0);

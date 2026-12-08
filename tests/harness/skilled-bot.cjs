'use strict';
// THE MOSSY CRYPT — MC9 shared skilled-bot policy module.
//
// BOT_VERSION_V10 ('WS3/CAP1200-1.0') is the skilled policy EXACTLY as
// measured in the WS-3 cap-600 sweep (2,016 runs, tests/harness/
// mc-phase8-ws3.cjs §1) and the WS-6 cap-1200 sweep (504 runs,
// tests/harness/mc-phase8-ws6-cap1200.cjs §D): stepSkilledV10 and its
// helpers below are copied VERBATIM from the cap-1200 harness, with the
// single exception of the function name (stepSkilled -> stepSkilledV10)
// so both policies can run side by side. tradeAtMerchant is the v1.0
// trader (buys only when the stair path happens to pass within 1 tile
// of the merchant; never seeks it).
//
// BOT_VERSION ('MC9-1.1') is the MC9 competence upgrade (see
// MC9_BOT_COMPETENCE.md): (1) merchant-seeking shopping, (2) bounded
// retreat with re-engagement, (3) boss-telegraph dodge. Game code is
// untouched; the policy uses ONLY information a real player has —
// rendered positions (merchant, stairs, enemies, items), the merchant
// overlay stock read AFTER opening it while adjacent, the HUD (gold,
// potions, weapon attack), and the combat log (telegraph warnings).
// No hidden state is read: stock is never read from across the map,
// and no RNG, seed, or unrevealed dungeon state is consulted.
//
// BOT_VERSION_V12 ('MC9-1.2') is the Addendum Group C fix (see
// MC9_ADDENDUM_F3_BOT_MC068_081.md): v1.1's merchant-seek BFS could
// route the bot ONTO the stairs tile (P3b places the merchant adjacent
// to the stairs, so the stairs tile is often the nearest tile adjacent
// to the merchant) — stepping on it descends without ever shopping.
// v1.2 excludes the stairs tile from the seek BFS (goal and path), so
// the bot walks to a non-stairs tile adjacent to the merchant and shops
// before descending. stepSkilledV11 is FROZEN (never edited) so v1.1
// sweeps stay reproducible; v1.2 is a separate step function.
//
// Pure functions over the vm game object G (same shape the ws3/cap1200
// harnesses use). No DOM, no game globals, no I/O.
var BOT_VERSION_V10 = 'WS3/CAP1200-1.0';
var BOT_VERSION = 'MC9-1.1';
var BOT_VERSION_V12 = 'MC9-1.2'; // Addendum Group C: seek BFS excludes the stairs tile (see header)

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const DIRS4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
function adjacentEnemies(G) {
  const out = [];
  for (let i = 0; i < G.enemies.length; i++) {
    const e = G.enemies[i];
    if (G.dist(e.x, e.y, G.player.x, G.player.y) === 1) out.push(e);
  }
  return out;
}
function adjacentBoss(G) {
  const list = adjacentEnemies(G);
  for (let i = 0; i < list.length; i++) if (list[i].boss) return list[i];
  return null;
}
function lowestHpAdjacent(G) {
  const list = adjacentEnemies(G);
  if (!list.length) return null;
  let best = list[0];
  for (let i = 1; i < list.length; i++) if (list[i].hp < best.hp) best = list[i];
  return best;
}
function attack(G, e) {
  G.dispatchAction('move', { dx: Math.sign(e.x - G.player.x), dy: Math.sign(e.y - G.player.y) });
}
// MC-078: is there an enemy exactly 2 tiles away in direction `step`
// that the hero can hit with the EXPLICIT attack (Ranger range or a
// reach weapon), with a floor tile between? Read-only mirror of
// tryRangedAttack / the reach block in tryAttack — spends no turn.
// The old move input auto-fired this shot; the bot now fires it
// explicitly so its Ranger / reach play is unchanged by the new
// input contract.
function rangedShotTarget(G, step) {
  if (!step) return false;
  const canShoot = G.classAttackRange(G.player.classId) >= 2
    || (G.WEAPONS[G.player.weaponIdx] && G.WEAPONS[G.player.weaponIdx].special === 'reach');
  if (!canShoot) return false;
  const mx = G.player.x + step[0], my = G.player.y + step[1];
  if (!G.isFloor(mx, my)) return false;
  for (let i = 0; i < G.enemies.length; i++) {
    if (G.enemies[i].x === mx && G.enemies[i].y === my) return false; // adjacent foe: bump-attack instead
  }
  const tx = G.player.x + step[0] * 2, ty = G.player.y + step[1] * 2;
  for (let i = 0; i < G.enemies.length; i++) {
    if (G.enemies[i].x === tx && G.enemies[i].y === ty) return true;
  }
  return false;
}
function walkable(G, x, y) {
  if (!G.isFloor(x, y)) return false;
  for (let i = 0; i < G.enemies.length; i++) if (G.enemies[i].x === x && G.enemies[i].y === y) return false;
  if (G.merchant && G.merchant.x === x && G.merchant.y === y) return false;
  return true;
}
function bfsFirstStep(G, isGoal, isBlocked) {
  const sx = G.player.x, sy = G.player.y;
  if (isGoal(sx, sy)) return { step: null, dist: 0 };
  const startK = sx + ',' + sy;
  const parent = {};
  const distMap = {};
  parent[startK] = null; distMap[startK] = 0;
  const q = [[sx, sy]];
  let goalK = null;
  while (q.length) {
    const cur = q.shift();
    for (let d = 0; d < 4; d++) {
      const nx = cur[0] + DIRS4[d][0], ny = cur[1] + DIRS4[d][1];
      const k = nx + ',' + ny;
      if (parent[k] !== undefined) continue;
      if (G.merchant && G.merchant.x === nx && G.merchant.y === ny) continue;
      // v1.2: optional blocked tiles (the stairs tile for merchant-seek
      // — stepping on it descends, so it must never be a seek goal or
      // a seek path tile). Omitted callers are unaffected.
      if (isBlocked && isBlocked(nx, ny)) continue;
      if (!G.isFloor(nx, ny) && !isGoal(nx, ny)) continue;
      parent[k] = cur[0] + ',' + cur[1];
      distMap[k] = distMap[cur[0] + ',' + cur[1]] + 1;
      if (isGoal(nx, ny)) { goalK = k; q.length = 0; break; }
      q.push([nx, ny]);
    }
  }
  if (goalK === null) return null;
  let curK = goalK;
  while (parent[curK] !== startK) curK = parent[curK];
  const parts = curK.split(',');
  return { step: [parseInt(parts[0], 10) - sx, parseInt(parts[1], 10) - sy], dist: distMap[goalK] };
}
function stepTowardStairsOrBoss(G) {
  if (G.stairs) {
    const r = bfsFirstStep(G, (x, y) => G.stairs && x === G.stairs.x && y === G.stairs.y);
    if (r && r.step) return r.step;
    return null;
  }
  for (let i = 0; i < G.enemies.length; i++) {
    if (G.enemies[i].boss) {
      const b = G.enemies[i];
      const r = bfsFirstStep(G, (x, y) => G.isFloor(x, y) && G.dist(x, y, b.x, b.y) === 1);
      if (r && r.step) return r.step;
      return null;
    }
  }
  return null;
}
function firstOpenStep(G) {
  for (let d = 0; d < 4; d++) {
    const nx = G.player.x + DIRS4[d][0], ny = G.player.y + DIRS4[d][1];
    if (walkable(G, nx, ny)) return DIRS4[d];
  }
  return null;
}
function safestStep(G) {
  let best = null, bestScore = -1;
  for (let d = 0; d < 4; d++) {
    const nx = G.player.x + DIRS4[d][0], ny = G.player.y + DIRS4[d][1];
    if (!walkable(G, nx, ny)) continue;
    let minD = Infinity;
    for (let i = 0; i < G.enemies.length; i++) {
      minD = Math.min(minD, G.dist(nx, ny, G.enemies[i].x, G.enemies[i].y));
    }
    if (minD > bestScore) { bestScore = minD; best = DIRS4[d]; }
  }
  return best;
}
function moveStep(G, step) {
  if (!step) return false;
  G.dispatchAction('move', { dx: step[0], dy: step[1] });
  return true;
}
function tradeAtMerchant(G, ctx, want) {
  if (!G.merchant || ctx.tradedFloor === G.floorNum) return;
  if (G.dist(G.player.x, G.player.y, G.merchant.x, G.merchant.y) !== 1) return;
  ctx.tradedFloor = G.floorNum;
  G.dispatchAction('merchant');
  try {
    if (!G.merchantOpen) return;
    const stock = (typeof G.merchantStock === 'function') ? G.merchantStock() : null;
    if (!stock) return;
    const slots = [];
    if (want.potionMax !== undefined) slots.push({ slot: 0, reserve: 0 });
    if (want.weapon) slots.push({ slot: 1, reserve: want.reserve || 0 });
    if (want.relic) slots.push({ slot: 2, reserve: want.relicReserve || 0 });
    for (let i = 0; i < slots.length; i++) {
      const entry = stock[slots[i].slot];
      if (!entry || entry.sold) continue;
      if (slots[i].slot === 0 && G.player.potions >= want.potionMax) continue;
      if (G.gold < entry.price + slots[i].reserve) continue;
      G.dispatchAction('buy', { slot: slots[i].slot });
    }
  } finally {
    if (G.merchantOpen) G.dispatchAction('merchant');
  }
}
function stepSkilledV10(G, ctx) {
  const hpFrac = G.player.hp / G.player.maxhp;
  if (hpFrac <= 0.3 && G.player.potions > 0) { G.dispatchAction('drink'); return; }
  if (hpFrac <= 0.3 && G.player.potions <= 0 && (G.player.consumables.bandage | 0) > 0) {
    G.dispatchAction('bandage'); return;
  }
  const adj = adjacentEnemies(G);
  const hasEliteOrBoss = adj.some((e) => e.boss || e.elite);
  if (adj.length >= 2 && (G.player.consumables.bomb | 0) > 0 && (hasEliteOrBoss || hpFrac < 0.5)) {
    G.dispatchAction('bomb'); return;
  }
  const alertedAdj = adj.filter((e) => e.alerted);
  if (alertedAdj.length >= 2 && hpFrac <= 0.3 && (G.player.consumables.smoke | 0) > 0) {
    G.dispatchAction('smoke'); return;
  }
  if (hpFrac <= 0.2 && adj.length && G.player.potions <= 0 && (G.player.consumables.bandage | 0) <= 0) {
    const s = safestStep(G);
    if (s) { moveStep(G, s); return; }
  }
  const boss = adjacentBoss(G);
  if (boss) { attack(G, boss); return; }
  if (adj.length) { attack(G, lowestHpAdjacent(G)); return; }
  tradeAtMerchant(G, ctx, { potionMax: 3, weapon: true, relic: true, relicReserve: 30 });
  const s = stepTowardStairsOrBoss(G);
  // MC-078: if the approach step faces an enemy 2 tiles away that the
  // hero can shoot, fire explicitly through the attack input — the
  // same shot the old move input used to auto-fire, same turn cost.
  // Retreat / shuffle steps below keep moving (they must never attack
  // by accident — that is the point of the new contract).
  if (s && rangedShotTarget(G, s)) { G.dispatchAction('attack', { dx: s[0], dy: s[1] }); return; }
  if (moveStep(G, s)) return;
  const f = firstOpenStep(G);
  if (moveStep(G, f)) return;
  G.dispatchAction('move', { dx: 1, dy: 0 });
}
function progressSig(G) {
  const rs = G.runStats || {};
  return G.floorNum + '|' + G.kills + '|' + G.gold + '|' + G.items.length
    + '|' + (G.player.relics ? G.player.relics.length : 0)
    + '|' + G.player.weaponIdx + '|' + (rs.merchantBuys || 0);
}
function deathCause(G) {
  const msgs = G.messages || [];
  for (let i = 1; i <= 4 && i < msgs.length; i++) {
    const m = msgs[i] || '';
    if (/^Thorns strike/.test(m)) continue;
    if (/Spikes shoot up|poison dart hisses|dart trap fires/.test(m)) return { cause: 'trap', blow: m };
    if (/explodes for 4/.test(m)) return { cause: 'exploder blast', blow: m };
    if (/unleashes (BONE SHATTER|TIDAL SURGE|EMBER NOVA|SPORE BURST|GRAVE CALL)/.test(m)) return { cause: 'boss special', blow: m };
    if (/spits acid|shoots you|hurls a fireball|spores choke/.test(m)) return { cause: 'ranged enemy', blow: m };
    if (/Bone King|Drowned Duchess|Ember Matriarch|Spore Mother|Crypt Sovereign/.test(m)
      && /hits you for|slams you for/.test(m)) return { cause: 'boss melee', blow: m };
    if (/hits you for|slams you for/.test(m)) return { cause: 'melee enemy', blow: m };
  }
  return { cause: 'other', blow: (msgs[1] || null) };
}

// ================= MC9-1.1: competence upgrades =================
// Three deltas over v1.0, each labeled. Nothing else in stepSkilled
// changed: drink/bandage/bomb/smoke thresholds, targeting order and
// stair-seeking are byte-identical to v1.0, so A/B differences measure
// exactly these three deltas.
var RETREAT_MAX = 6;

// (3) Boss-telegraph dodge. A boss with an active telegraph whose
// special range covers the hero: the combat log announces this
// ("gathers power — X is coming! Get out of range!") and the telegraph
// is rendered state, so a player sees it. Step to the tile farthest
// from all enemies for one turn; the special fizzles if the hero is
// out of range when it lands (combat.js telegraph branch).
function telegraphedBossInRange(G) {
  for (var i = 0; i < G.enemies.length; i++) {
    var e = G.enemies[i];
    if (!e.boss || !e.telegraph) continue;
    var range = (typeof e.specialRange === 'number') ? e.specialRange : 1;
    if (G.dist(G.player.x, G.player.y, e.x, e.y) <= range) return e;
  }
  return null;
}

// (1) Merchant-seeking shopping. The merchant's position is rendered
// on the map (player-visible). BFS to a free floor tile adjacent to
// the merchant; shop inline on arrival. Returns a step [dx,dy] toward
// the merchant, or null when already adjacent (shopped inline),
// already shopped this floor, or unreachable (marked traded so the
// bot never stalls on it — it proceeds to the stairs instead).
function merchantSeekStep(G, ctx) {
  if (!G.merchant || ctx.tradedFloor === G.floorNum) return null;
  if (G.dist(G.player.x, G.player.y, G.merchant.x, G.merchant.y) === 1) {
    shopNow(G, ctx);
    return null;
  }
  var r = bfsFirstStep(G, function (x, y) {
    return G.isFloor(x, y) && G.dist(x, y, G.merchant.x, G.merchant.y) === 1;
  });
  if (!r || !r.step) { ctx.tradedFloor = G.floorNum; return null; }
  return r.step;
}

// Shop once adjacent. Opens the overlay (adjacency-gated exactly as a
// player must — openMerchant refuses from farther away), reads ONLY
// the displayed stock via merchantStock() AFTER the open (never from
// across the map), buys by value, closes. Buying/opening/closing
// costs no turn (economy.js); the caller still spends this turn's
// move afterwards, exactly like v1.0's trade-then-walk shape.
function shopNow(G, ctx) {
  ctx.tradedFloor = G.floorNum;
  G.dispatchAction('merchant');
  try {
    if (!G.merchantOpen) return;
    var stock = (typeof G.merchantStock === 'function') ? G.merchantStock() : null;
    if (!stock) return;
    // MC-122: the weapon decision uses the shared weaponValue utility
    // (reach / lifesteal / thorns / crit / pierce), not raw attack —
    // the same rule the game itself enforces in buyItem (MC-105) and
    // shows in the merchant comparison line. Falls back to raw attack
    // when the utility is unavailable (a partial game boot).
    var weaponVal = (typeof G.weaponValueOrAtk === 'function')
      ? G.weaponValueOrAtk
      : function (idx) { return (G.WEAPONS && G.WEAPONS[idx]) ? G.WEAPONS[idx].atk : 0; };
    var curVal = weaponVal(G.player.weaponIdx);
    var potion = stock[0], weapon = stock[1], relic = stock[2];
    // Slot 0 — potion: top up to 3 (v1.0 rule, unchanged).
    if (potion && !potion.sold && G.player.potions < 3 && G.gold >= potion.price)
      G.dispatchAction('buy', { slot: 0 });
    // Slot 1 — weapon: only when the offered weapon's utility beats
    // the carried weapon's. v1.0 bought unconditionally; at the top
    // of the ladder the offer IS the current weapon, so that buy spent
    // gold for nothing. (The base offer is always weaponIdx+1, so by
    // raw attack it is strictly better — but by utility it is not
    // always: Hexed Halberd 31.05 beats Soulrender 30.8.)
    if (weapon && !weapon.sold && weapon.idx !== undefined && G.WEAPONS
        && G.WEAPONS[weapon.idx] && weaponVal(weapon.idx) > curVal
        && G.gold >= weapon.price)
      G.dispatchAction('buy', { slot: 1 });
    // Slot 2 — relic: only with room under the 8-relic carry cap,
    // keeping the v1.0 30-gold reserve for later floors.
    // §4.4: the cap guard is REMOVED — at the cap the purchase opens a
    // pending offer and relicChoiceForOffer decides after the reveal.
    // MC-123: the cap purchase is ESCROW — the gold is paid only on
    // accept, so a reject costs nothing (the choice is which relic it
    // replaces, or decline at the cost of the offer, not the price).
    // Below the cap unchanged.
    if (relic && !relic.sold && G.gold >= relic.price + 30)
      G.dispatchAction('buy', { slot: 2 });
  } finally {
    if (G.merchantOpen) G.dispatchAction('merchant');
  }
}

function stepSkilledV11(G, ctx) {
  var hpFrac = G.player.hp / G.player.maxhp;
  var adj0 = adjacentEnemies(G);
  // Retreat-budget reset: pressure gone (no adjacent enemy), healed
  // above the retreat line, or a new floor.
  if (!adj0.length || hpFrac > 0.2
      || (ctx.lastFloor !== undefined && ctx.lastFloor !== G.floorNum)) ctx.retreats = 0;
  ctx.lastFloor = G.floorNum;
  // (3) Telegraph dodge first: stepping out of range avoids the special
  // entirely, which dominates drinking through it.
  if (telegraphedBossInRange(G)) {
    var dodge = safestStep(G);
    if (dodge) { moveStep(G, dodge); return; }
  }
  if (hpFrac <= 0.3 && G.player.potions > 0) { G.dispatchAction('drink'); return; }
  if (hpFrac <= 0.3 && G.player.potions <= 0 && (G.player.consumables.bandage | 0) > 0) {
    G.dispatchAction('bandage'); return;
  }
  var adj = adjacentEnemies(G);
  var hasEliteOrBoss = adj.some(function (e) { return e.boss || e.elite; });
  if (adj.length >= 2 && (G.player.consumables.bomb | 0) > 0 && (hasEliteOrBoss || hpFrac < 0.5)) {
    G.dispatchAction('bomb'); return;
  }
  var alertedAdj = adj.filter(function (e) { return e.alerted; });
  if (alertedAdj.length >= 2 && hpFrac <= 0.3 && (G.player.consumables.smoke | 0) > 0) {
    G.dispatchAction('smoke'); return;
  }
  // (2) Bounded retreat: at most RETREAT_MAX consecutive fleeing steps
  // with no healing available, then re-engage and fight. v1.0 fled
  // forever — an adjacent self-healing acolyte shadows the hero
  // tile-for-tile, so the bot oscillated for 900+ turns with no
  // progress (cap-1200 knight/delver/seed 5: (19,6)<->(18,6), floor 5).
  if (hpFrac <= 0.2 && adj.length && G.player.potions <= 0 && (G.player.consumables.bandage | 0) <= 0) {
    if ((ctx.retreats | 0) < RETREAT_MAX) {
      var s = safestStep(G);
      if (s) { ctx.retreats = (ctx.retreats | 0) + 1; moveStep(G, s); return; }
    }
    // Retreat budget spent: fall through to attack below.
  }
  var boss = adjacentBoss(G);
  if (boss) { attack(G, boss); return; }
  if (adj.length) { attack(G, lowestHpAdjacent(G)); return; }
  // (1) Merchant-seeking shopping BEFORE heading for the stairs.
  // v1.0 only traded when the stair path happened to pass within 1
  // tile of the merchant — 86.7% of WS-3 skilled runs never bought
  // anything (437/504 zero gold spent).
  var ms = merchantSeekStep(G, ctx);
  if (ms && moveStep(G, ms)) return;
  var st = stepTowardStairsOrBoss(G);
  if (moveStep(G, st)) return;
  var f = firstOpenStep(G);
  if (moveStep(G, f)) return;
  G.dispatchAction('move', { dx: 1, dy: 0 });
}

// ================= MC9-1.2: stairs-tile exclusion from merchant-seek =================
// v1.1 defect (Group C revalidation, MC-081): merchantSeekStep's BFS
// treated the stairs tile as a valid goal/path tile. P3b places the
// merchant adjacent to the stairs on every merchant floor, so the
// stairs tile is often the NEAREST tile adjacent to the merchant — the
// bot stepped onto it and descended without ever shopping (traced:
// knight/wanderer/seed 4, F3: (18,4) -> stairs (19,4), minMerchantDist
// stuck at 2, 0 buys; S2 seek-from-afar: v1.1 reached/bought 4/8, the
// other 4 all left the floor at minMerchantDist 2 with 0 buys).
// v1.2 passes the stairs tile as a blocked tile to bfsFirstStep, so the
// seek routes to a NON-stairs tile adjacent to the merchant and shops
// before descending. Everything else is byte-identical to v1.1:
// stepSkilledV12 is a copy of stepSkilledV11 with only the seek call
// changed. stepSkilledV11 above is FROZEN and untouched.
//
// MC9-W-DISENGAGE: stepSkilledV12 also carries the disengage policy
// (alertedAdjacentBurst / disengageStep, defined just above it):
// retreat / smoke / drink-early while holding healing, for the
// measured D-3B gap — the old order could only smoke or retreat once
// the hero was already out of all healing, so deep runs died
// surrounded with potions unspent (MC9_D3B_EVIDENCE.md §5.2).
// stepSkilledV11 is FROZEN and untouched by this change as well.
function merchantSeekStepV12(G, ctx) {
  if (!G.merchant || ctx.tradedFloor === G.floorNum) return null;
  if (G.dist(G.player.x, G.player.y, G.merchant.x, G.merchant.y) === 1) {
    shopNow(G, ctx);
    return null;
  }
  var stairsBlocked = function (x, y) {
    return !!(G.stairs && x === G.stairs.x && y === G.stairs.y);
  };
  var r = bfsFirstStep(G, function (x, y) {
    return G.isFloor(x, y) && G.dist(x, y, G.merchant.x, G.merchant.y) === 1;
  }, stairsBlocked);
  if (!r || !r.step) { ctx.tradedFloor = G.floorNum; return null; }
  return r.step;
}

// ================= MC9-§4.4: deliberate relic replacement =================
// relicChoiceForOffer(G) — the V12 policy for a pending relic offer
// (relics.js offerRelic / resolveRelicOffer). Explicit, deterministic:
//   1. No pending offer -> null (no action).
//   2. Unidentified offer -> REJECT. The bot uses only information a
//      real player has; a hidden identity must never be evaluated.
//   3. Otherwise compare the incoming relic's measured value
//      (G.relicValue, the shared ranking in relics.js) against the
//      WEAKEST carried relic: incoming strictly greater -> REPLACE the
//      weakest (first minimum on ties); incoming <= weakest -> REJECT
//      (ties keep the existing build — stability, no churn). A
//      net-negative incoming relic (e.g. Brittle Charm) is rejected by
//      this rule automatically. Merchant offers use the same rule —
//      the gold is escrowed (MC-123: paid only on accept), so
//      replacing the weakest with anything better is still the right
//      call, and rejecting costs nothing but forfeits the offer.
// Returns {action:'reject'} | {action:'replace', replaceId} | null.
// Never reads hidden state (no RNG, seed, or unrevealed dungeon data);
// the offered id and the carried relics are player-visible state.
function relicChoiceForOffer(G) {
  if (!G.player || !G.player.pendingRelicOffer) return null;
  var offer = G.player.pendingRelicOffer;
  if (offer.unidentified) return { action: 'reject' };
  if (typeof G.relicValue !== 'function') return { action: 'reject' };
  var vIn = G.relicValue(offer.id);
  var carried = G.player.relics || [];
  if (!carried.length) return { action: 'reject' };
  var weakestId = carried[0], weakestVal = G.relicValue(carried[0]);
  for (var i = 1; i < carried.length; i++) {
    var v = G.relicValue(carried[i]);
    if (v < weakestVal) { weakestVal = v; weakestId = carried[i]; }
  }
  if (vIn > weakestVal) return { action: 'replace', replaceId: weakestId };
  return { action: 'reject' };
}

// ================= MC9-W-DISENGAGE: disengage while holding healing =================
// Diagnosis (MC9_D3B_EVIDENCE.md §5.2): the old V12 order could only
// smoke or retreat once the hero was out of ALL healing, so deep runs
// died surrounded (F11-14 deaths: 61% of combat turns with >=2
// adjacent enemies) with potions unspent (42% of all deaths, 76% at
// F11-14). Three rules, in this order, inserted after the telegraph
// dodge and before the old drink / bandage / bomb block:
//
//   D-RETREAT — break contact when the position is LOST.
//   D-SMOKE   — smoke when LOST and cornered (no free tile) or the
//               retreat budget is spent. Unshadows smoke: it can now
//               fire with potions in hand.
//   D-DRINK-EARLY / D-BANDAGE-EARLY — drink (or bandage) before a
//               lethal burst lands, when drinking still saves the
//               phase. New coverage is hpFrac > 0.3.
//
// Definitions (deterministic; player-visible information only — HUD,
// rendered board, combat log):
//   burst    = sum of e.atk over ALERTED adjacent enemies: the exact
//              pre-dodge upper bound on the next enemy phase's
//              adjacent melee damage (enemyTurn strikes each adjacent
//              enemy for exactly e.atk; dodge can only reduce it).
//              Ranged attackers at distance 2 are NOT counted.
//   saveHeal = healing available this turn: 16 + potionBonus with a
//              potion held, else 8 with a bandage, else 0.
//   healedHp = min(maxhp, hp + saveHeal): HP after drinking now.
//   LOST     = burst >= healedHp (DOOMED: even drinking now does not
//              survive the next phase — only breaking contact saves
//              the hero) OR (>=3 alerted adjacent AND hpFrac <= 0.35
//              AND burst >= hp: surrounded at low HP with a lethal
//              burst; drinking survives one phase but leaves the hero
//              surrounded at low HP for the next).
// One retreat step breaks ALL adjacent contact (walkable() forbids
// stepping onto an enemy tile, so every previously-adjacent enemy is
// at distance >= 2 afterwards and steps toward instead of striking),
// so a retreat step zeroes the next phase's adjacent burst. Smoke
// buys exactly one attack-free turn (useSmoke de-alerts adjacent
// enemies until turnCount + 1). The RETREAT_MAX = 6 per-episode
// budget is unchanged; the V12 budget-reset line moves from
// hpFrac > 0.2 to hpFrac > 0.35 so one budget covers one disengage
// episode (reset on breaking contact, healing above the retreat
// line, or changing floor). No consumable-pickup seeking, no
// teleport, no hidden state, no RNG/seed/unrevealed-dungeon reads.
function alertedAdjacentBurst(G) {
  var count = 0, burst = 0;
  for (var i = 0; i < G.enemies.length; i++) {
    var e = G.enemies[i];
    if (e.alerted && G.dist(e.x, e.y, G.player.x, G.player.y) === 1) {
      count++;
      burst += (typeof e.atk === 'number') ? e.atk : 0;
    }
  }
  return { count: count, burst: burst };
}
function disengageStep(G, ctx) {
  var hp = G.player.hp, maxhp = G.player.maxhp;
  var hpFrac = hp / maxhp;
  var potions = G.player.potions | 0;
  var bandage = (G.player.consumables && G.player.consumables.bandage | 0) || 0;
  var smoke = (G.player.consumables && G.player.consumables.smoke | 0) || 0;
  var saveHeal = potions > 0 ? 16 + (G.player.potionBonus | 0) : (bandage > 0 ? 8 : 0);
  var healedHp = Math.min(maxhp, hp + saveHeal);
  var ab = alertedAdjacentBurst(G);
  if (ab.count < 2) return false;
  var lost = ab.burst >= healedHp
    || (ab.count >= 3 && hpFrac <= 0.35 && ab.burst >= hp);
  if (lost) {
    // D-RETREAT: break contact while a step and budget remain.
    if ((ctx.retreats | 0) < RETREAT_MAX) {
      var s = safestStep(G);
      if (s) { ctx.retreats = (ctx.retreats | 0) + 1; moveStep(G, s); return true; }
    }
    // D-SMOKE: cornered, or the budget is spent — smoke is the escape
    // of last resort, and it may now fire with potions in hand.
    if (smoke > 0) { G.dispatchAction('smoke'); return true; }
    return false;
  }
  // D-DRINK-EARLY / D-BANDAGE-EARLY: the burst is lethal at current
  // HP but drinking now still saves the phase (that is what "not
  // LOST" means). No hpFrac cap — a lethal burst is lethal.
  if (ab.burst >= hp) {
    if (potions > 0) { G.dispatchAction('drink'); return true; }
    if (bandage > 0) { G.dispatchAction('bandage'); return true; }
  }
  return false;
}

function stepSkilledV12(G, ctx) {
  // §4.4: a pending relic offer is resolved FIRST each step, before
  // any board action — the modal gate would refuse the board action
  // anyway. Resolution costs no turn, so this step ends here.
  if (G.player && G.player.pendingRelicOffer) {
    var choice = relicChoiceForOffer(G);
    if (choice) G.dispatchAction('relicOffer', choice);
    return;
  }
  var hpFrac = G.player.hp / G.player.maxhp;
  var adj0 = adjacentEnemies(G);
  // Retreat-budget reset (W-DISENGAGE: 0.35, was 0.2): pressure gone
  // (no adjacent enemy), healed above the retreat line, or a new
  // floor. One budget per disengage episode.
  if (!adj0.length || hpFrac > 0.35
      || (ctx.lastFloor !== undefined && ctx.lastFloor !== G.floorNum)) ctx.retreats = 0;
  ctx.lastFloor = G.floorNum;
  if (telegraphedBossInRange(G)) {
    var dodge = safestStep(G);
    if (dodge) { moveStep(G, dodge); return; }
  }
  // MC9-W-DISENGAGE: retreat / smoke / drink-early while holding
  // healing (see the §D block above). Returns true when it acted;
  // falls through to the old rules otherwise.
  if (disengageStep(G, ctx)) return;
  if (hpFrac <= 0.3 && G.player.potions > 0) { G.dispatchAction('drink'); return; }
  if (hpFrac <= 0.3 && G.player.potions <= 0 && (G.player.consumables.bandage | 0) > 0) {
    G.dispatchAction('bandage'); return;
  }
  var adj = adjacentEnemies(G);
  var hasEliteOrBoss = adj.some(function (e) { return e.boss || e.elite; });
  if (adj.length >= 2 && (G.player.consumables.bomb | 0) > 0 && (hasEliteOrBoss || hpFrac < 0.5)) {
    G.dispatchAction('bomb'); return;
  }
  var alertedAdj = adj.filter(function (e) { return e.alerted; });
  if (alertedAdj.length >= 2 && hpFrac <= 0.3 && (G.player.consumables.smoke | 0) > 0) {
    G.dispatchAction('smoke'); return;
  }
  if (hpFrac <= 0.2 && adj.length && G.player.potions <= 0 && (G.player.consumables.bandage | 0) <= 0) {
    if ((ctx.retreats | 0) < RETREAT_MAX) {
      var s = safestStep(G);
      if (s) { ctx.retreats = (ctx.retreats | 0) + 1; moveStep(G, s); return; }
    }
  }
  var boss = adjacentBoss(G);
  if (boss) { attack(G, boss); return; }
  if (adj.length) { attack(G, lowestHpAdjacent(G)); return; }
  // v1.2: merchant-seek that never routes through the stairs tile.
  var ms = merchantSeekStepV12(G, ctx);
  if (ms && moveStep(G, ms)) return;
  var st = stepTowardStairsOrBoss(G);
  // MC9-D3B: port of the MC-078 explicit-attack block from stepSkilledV10 —
  // if the approach step faces an enemy 2 tiles away the hero can shoot,
  // fire explicitly through the attack input (the same shot the old move
  // input used to auto-fire, same turn cost). stepSkilledV11 is FROZEN
  // and untouched; the merchant-seek step above is not shot-checked
  // (no V10 analogue — V10 has no seek step).
  if (st && rangedShotTarget(G, st)) { G.dispatchAction('attack', { dx: st[0], dy: st[1] }); return; }
  if (moveStep(G, st)) return;
  var f = firstOpenStep(G);
  if (moveStep(G, f)) return;
  G.dispatchAction('move', { dx: 1, dy: 0 });
}

module.exports = { BOT_VERSION_V10, BOT_VERSION, BOT_VERSION_V12, RETREAT_MAX,
  mulberry32, DIRS4, adjacentEnemies, adjacentBoss, lowestHpAdjacent,
  attack, walkable, bfsFirstStep, stepTowardStairsOrBoss, firstOpenStep,
  safestStep, moveStep, tradeAtMerchant, stepSkilledV10, progressSig,
  deathCause, telegraphedBossInRange, merchantSeekStep, shopNow,
  stepSkilledV11, merchantSeekStepV12, stepSkilledV12, relicChoiceForOffer,
  alertedAdjacentBurst, disengageStep };

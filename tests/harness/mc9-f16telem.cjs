'use strict';
// THE MOSSY CRYPT — MC9 F16–F19 encounter-pressure telemetry (W-F16TELEM, brief §7.1).
//
// DIAGNOSTICS ONLY. No game-code balance changes, no src/ changes at all.
// This driver runs bot v1.2 (stepSkilledV12, MC9-1.2 — WITH the W-DISENGAGE
// policy integrated in Wave 6) over paired seeds 13–24 (144 runs) on the
// integrated tip 411eaf5, and records a PER-ACTION encounter trace for
// every player action on floors 11+ (the F11–14 build-up band plus the
// F16–19 wall): hero HP/max HP, adjacent attackers, potential enemy
// actions, melee / ranged / aura damage (predicted + actual, split by
// bucket), status effects, escape tiles, healing opportunity, consumable
// availability, enemy movement / aggression, predicted vs actual incoming
// damage, the action selected, and whether another legitimate action
// could reasonably have survived (counterfactual table, §7.1 item 1).
//
// The re-derivation target (§7.1 items 2–3): the F16WALL numbers were
// measured on a9341eb with the PRE-disengage bot (drink only at
// hpFrac <= 0.3, no retreat/smoke/drink-early while holding healing).
// This baseline's bot CAN disengage, so every wall number is re-derived
// here from 411eaf5 — nothing is copied from MC9_F16WALL_EVIDENCE.md.
//
// Instrumentation is host-side wrapping only (no game-code edits):
//   - G.dispatchAction is wrapped: every dispatch in a bot step is
//     logged; the turn-consuming action is the one after which
//     turnCount advances (merchant / relicOffer dispatches cost no
//     turn and are logged as free actions).
//   - G.enemyTurn is wrapped: a phase-start snapshot (exact pre-phase
//     state) feeds the predictor, a phase-end snapshot measures enemy
//     movement (moved / closed-distance / spawned) and the phase is
//     flagged truncated when the hero dies mid-phase.
//   - G.enemyDamagePlayer is wrapped: every attempted strike is logged
//     with its bucket (melee / ranged / aura / special / blast, from
//     the log label + sourceKind) and whether it was dodged (damageTaken
//     unchanged across the call). No RNG, no game-state writes.
//   - G.triggerTrap is wrapped: trap damage is logged separately from
//     enemy-phase damage (traps fire during the player's move).
// The wrappers call no RNG and write no game state, so trajectories
// are unperturbed. PROOF: this driver first runs an UNINSTRUMENTED
// control pass (the mc9-balance-sweep.cjs loop shape, same caps, same
// bot, same seeds) and compares all 144 cells on outcome + floors +
// kills + turns + death cause + hp/gold at end; the instrumented
// numbers are only trusted if the control matches 144/144.
//
// Predictor (predictIncoming): a pure function of (hero position,
// turnCount of the coming phase, enemy list). It mirrors enemyTurn()
// (src/combat/combat.js) branch-for-branch — see the per-type table
// inside — and returns TWO numbers: a PRE-DODGE UPPER bound (u,
// split into melee / ranged / aura / special) and a LIKELY value
// (the phase-start-state most-likely damage). The two differ only on
// the branches whose outcome is decided live during the phase
// (acolyte heal-or-melee, cultist summon-or-fireball on a turn where
// the live summon cap can flip it, molefiend 25% burrow); the upper
// bound counts the damage, the likely value counts the phase-start
// outcome (heal / summon / 0.75 x atk). Enemy movement never deals
// damage in the same phase (an enemy that steps toward the hero does
// not strike), so the predictor only counts enemies already in
// striking range at phase start. Stochastic branches are taken at
// their upper bound EXCEPT the deterministic ones, which are
// modelled exactly: ogre rears up on odd turns, cultist summons on
// turnCount%4===0 instead of fireballing (subject to the live-cap
// note above), bosses telegraph (0 damage) on cycle turns instead of
// striking, acolytes heal an injured ally within 3 instead of
// attacking, smoked enemies skip the phase, unalerted enemies beyond
// 12 slumber. Validation runs IN the harness, every phase:
// actualEnemyDamage <= predictedUpper, and any gap must be explained
// by dodged strikes or a burrowed molefiend; violations are recorded
// on the run (never silently dropped).
//
// Counterfactuals ("another legitimate action could reasonably
// survive", §7.1 item 1): at decision time, for every legal
// alternative — drink, bandage, smoke, bomb, attack the lowest-HP
// adjacent enemy, move to each escape tile — the predictor is
// re-run from the resulting position / enemy set and the resulting
// HP is compared against the predicted incoming damage. An
// alternative SURVIVES (upper-bound) when hpAfter - predictedUpper
// > 0. The bomb counterfactual models certain kills only (adjacent
// enemies with hp <= 8) and IGNORES wisp-blast / broodslime-split
// second-order effects (recorded as a limitation); drink / bandage /
// smoke / move counterfactuals are exact. Traps are invisible to the
// player, so no counterfactual assumes trap knowledge.
//
// Player status effects: the game has NO persistent player status
// (no poisoned / burning / stunned state — traps deal instant damage
// only; verified by grep over src/). The record therefore carries
// statusEffects: [] with that provenance note, rather than inventing
// a status model.
//
// Evidence hygiene (MC-128): only CONCISE per-run summary JSONs are
// committed to the repo (verify/mc9-balance/telemetry-f16telem/);
// raw per-action traces live in MC9_TRACE_DIR (mission dir) as one
// JSON per run with F11+ records, plus a SHA-256 manifest.
//
// Usage (BOTH env vars are MANDATORY — the harness refuses to run
// without them; this is the I-1 lesson from W-F16WALL: a defaulted
// output dir once overwrote 13 committed files):
//   MODEL=f16telem MC9_OUT_DIR=<repo>/verify/mc9-balance/telemetry-f16telem \
//     MC9_TRACE_DIR=<mission>/f16telem-traces \
//     SEEDS=13-24 node tests/harness/mc9-f16telem.cjs
//   SELFTEST=1 MODEL=f16telem MC9_OUT_DIR=<...> MC9_TRACE_DIR=<...> \
//     node tests/harness/mc9-f16telem.cjs
//   (SELFTEST runs one cell — knight/delver/seed 13 — with the full
//   predictor validation, and writes no files.)
// Exit codes: 0 = executed clean (diagnostics, not a band gate);
// 1 = execution problem (exception / invalid transition / paired-cell
// mismatch / predictor violation above the self-test threshold).
// Seeds 101-200 and 201+ are NEVER used here.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { boot } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');
const measure = require('./mc9-measure.cjs');

const ROOT = path.join(__dirname, '..', '..');
const MODEL = process.env.MODEL || 'f16telem';
const SELFTEST = process.env.SELFTEST === '1';
const SEED_SPEC = SELFTEST ? '13-13' : (process.env.SEEDS || '13-24');
const [sLo, sHi] = SEED_SPEC.split('-').map(Number);
const SEEDS = [];
for (let s = sLo; s <= sHi; s++) SEEDS.push(s);
const CLASSES = SELFTEST ? ['knight'] : ['knight', 'rogue', 'acolyte', 'ranger'];
const DIFFS = SELFTEST ? ['delver'] : ['delver', 'wanderer', 'nightmare'];
const BASE_CAP = 1200, HARD_CEILING = 3000, NO_PROGRESS_CUT = 300;
const STALL_WINDOW = 100, ITER_CAP = 10000;
const TRACE_MIN_FLOOR = SELFTEST ? 1 : 11; // full per-action records from F11 up (all floors in self-test, so the record checks are not vacuous)
const OUT_DIR = process.env.MC9_OUT_DIR ? path.resolve(process.env.MC9_OUT_DIR) : null;
const TRACE_DIR = process.env.MC9_TRACE_DIR ? path.resolve(process.env.MC9_TRACE_DIR) : null;
if (!OUT_DIR || !TRACE_DIR) {
  console.error('FATAL: MC9_OUT_DIR and MC9_TRACE_DIR are both mandatory (explicit dirs only — never defaulted). Refusing to run.');
  process.exit(2);
}

// Game script from this worktree (same concatenation as load-game.cjs).
function gameScriptFromRoot(root) {
  const order = JSON.parse(fs.readFileSync(path.join(root, 'src', 'load-order.json'), 'utf8')).modules;
  return order.map((rel) => '\n// ---- ' + rel + ' ----\n' + fs.readFileSync(path.join(root, rel), 'utf8')).join('\n');
}
const SCRIPT = gameScriptFromRoot(ROOT);

// Provenance (MC-088): git HEAD of this worktree.
function resolveGameCommit() {
  try {
    const out = require('child_process').execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (/^[0-9a-f]{40}$/.test(out)) return { commit: out, source: 'git' };
  } catch (e) { /* fall through */ }
  const flag = process.argv.find((a) => a.indexOf('--candidate=') === 0);
  if (flag) {
    const v = flag.slice('--candidate='.length);
    if (/^[0-9a-f]{40}$/.test(v)) return { commit: v, source: 'candidate-flag' };
  }
  console.error('FATAL: cannot determine the game commit (no git HEAD and no --candidate=<sha>). Refusing to run.');
  process.exit(2);
}
const _gc = resolveGameCommit();
const GAME_COMMIT = _gc.commit;
const GAME_COMMIT_SOURCE = _gc.source;

// ---- pure helpers (mirrors of game geometry, parameterized by hero pos) ----
function mdist(ax, ay, bx, by) { return Math.abs(ax - bx) + Math.abs(ay - by); }
function losFrom(G, hx, hy, e) {
  // Mirror of hasLineOfSight (pathfinding.js): same row/col, no wall
  // between. Enemies on the line do not block (the game checks
  // isFloor only). Parameterized by hero position for counterfactuals.
  if (e.x !== hx && e.y !== hy) return false;
  const dx = Math.sign(hx - e.x), dy = Math.sign(hy - e.y);
  let x = e.x + dx, y = e.y + dy;
  while (x !== hx || y !== hy) {
    if (!G.isFloor(x, y)) return false;
    x += dx; y += dy;
  }
  return true;
}
function enemyAtPos(G, x, y) {
  for (let i = 0; i < G.enemies.length; i++) if (G.enemies[i].x === x && G.enemies[i].y === y) return G.enemies[i];
  return null;
}
function freeTileFor(G, x, y, hx, hy) {
  // Mirror of freeTile (state.js): floor + unoccupied, with the
  // hero-tile exclusion taken against the HYPOTHETICAL hero pos.
  // The stairs tile is excluded (stepping on it descends — it is a
  // floor change, not an escape step) and so is the merchant tile
  // (bumping it opens the shop and spends no turn).
  if (!G.isFloor(x, y)) return false;
  if (enemyAtPos(G, x, y)) return false;
  if (x === hx && y === hy) return false;
  if (G.stairs && G.stairs.x === x && G.stairs.y === y) return false;
  if (G.merchant && G.merchant.x === x && G.merchant.y === y) return false;
  return true;
}
function bossEscapeExistsAt(G, e, hx, hy) {
  // Mirror of bossEscapeExists (combat.js), parameterized by hero pos:
  // an orthogonal step onto a steppable tile outside the special range.
  const range = (typeof e.specialRange === 'number') ? e.specialRange : 1;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let i = 0; i < DIRS.length; i++) {
    const nx = hx + DIRS[i][0], ny = hy + DIRS[i][1];
    if (freeTileFor(G, nx, ny, hx, hy) && mdist(nx, ny, e.x, e.y) > range) return true;
  }
  return false;
}
function nearestInjuredAlly(G, e, range) {
  // Mirror of nearestInjuredAlly (enemies.js); prefer the game's own
  // when available (it reads the same live state).
  if (typeof G.nearestInjuredAlly === 'function') return G.nearestInjuredAlly(e, range);
  let best = null, bestFrac = 1;
  for (let i = 0; i < G.enemies.length; i++) {
    const a = G.enemies[i];
    if (a === e) continue;
    if (mdist(a.x, a.y, e.x, e.y) > range) continue;
    const frac = a.hp / a.maxhp;
    if (frac < 1 && frac < bestFrac) { best = a; bestFrac = frac; }
  }
  return best;
}

// ---- the predictor: what the NEXT enemy phase deals from (hx,hy) ----
// turnNew = the turnCount value DURING the coming enemy phase
// (endTurn increments before enemyTurn, so at decision time this is
// G.turnCount + 1; inside the enemyTurn wrapper it is G.turnCount).
// opts: { enemies (default G.enemies), removed (Set of enemy refs the
//   hypothetical action kills), smoked (Set of enemy refs de-alerted
//   by a hypothetical smoke), enemyCount (live count for the cultist
//   summon cap), dodge (hero dodge chance, for the expected value),
//   liveChecks (bool: also compare losFrom/bossEscapeExistsAt against
//   the game's own functions when (hx,hy) is the live hero pos —
//   mismatches are counted on opts.checks, never thrown) }.
// Returns { u, e, m, r, a, s, nDmg, byEnemy, byEnemyShort } where
// u = pre-dodge upper bound, e = dodge-adjusted expectation,
// m/r/a/s = melee / ranged / aura / special splits, nDmg = enemies
// dealing damage, byEnemy = per-enemy action records (kept only for
// adjacent + non-adjacent damage dealers; movers are counted, not
// listed, to keep trace records compact).
function predictIncoming(G, hx, hy, turnNew, opts) {
  opts = opts || {};
  const enemies = opts.enemies || G.enemies;
  const removed = opts.removed || null;
  const smoked = opts.smoked || null;
  const enemyCount = (typeof opts.enemyCount === 'number') ? opts.enemyCount : enemies.length;
  const dodge = (typeof opts.dodge === 'number') ? dodgeClamp(opts.dodge) : 0;
  const out = { u: 0, e: 0, m: 0, r: 0, a: 0, s: 0, likely: 0, likelyE: 0, nDmg: 0, byEnemy: [] };
  function dodgeClamp(d) { return Math.max(0, Math.min(1, d)); }
  // add(): books `dmg` into the pre-dodge UPPER bound (u + bucket) and
  // `likelyAmt` (default = dmg) into the LIKELY prediction — the
  // phase-start-state most-likely damage. The two differ only on the
  // branches whose outcome is decided live during the phase:
  //   - acolyte heal-or-melee: likely 0 (it heals when a patient is
  //     present at phase start; the upper bound counts the strike);
  //   - cultist summon-or-fireball: likely 0 (it summons when the cap
  //     allows at phase start; the upper bound counts the fireball);
  //   - molefiend burrow: likely 0.75 x atk (25% burrow, no strike).
  function add(kind, dmg, e, d, action, note, likelyAmt) {
    if (dmg <= 0) return;
    out.u += dmg;
    out.likely += (likelyAmt === undefined ? dmg : likelyAmt);
    if (kind === 'melee') out.m += dmg;
    else if (kind === 'ranged') out.r += dmg;
    else if (kind === 'aura') out.a += dmg;
    else if (kind === 'special') out.s += dmg;
    out.byEnemy.push({ ty: e.type, nm: e.name, d, act: action, kind, dmg, el: !!e.elite, bo: !!e.boss, note: note || null });
  }
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (removed && removed.has(e)) continue;
    // Smoke skip FIRST (enemyTurn): smoked enemies lose track for one
    // turn even though d<=12 would re-alert them.
    if ((e.smokeUntil !== undefined && turnNew <= e.smokeUntil) || (smoked && smoked.has(e))) continue;
    const d = mdist(e.x, e.y, hx, hy);
    const alerted = !!e.alerted || d <= 12; // d<=12 latches alerted at the start of its action
    if (d > 12 && !alerted) continue; // slumbers
    // Bosses with a telegraphed special cycle (duchess / matriarch /
    // sporemother / sovereign). specialRange is 1 for all bosses.
    if (e.boss && e.specialCycle) {
      if (e.type === 'sporemother' && d === 2) {
        add('aura', 2, e, d, 'aura', null); // MC-091 spore aura, then it steps toward
        out.nDmg++;
        continue;
      }
      const inRange = d <= ((typeof e.specialRange === 'number') ? e.specialRange : 1);
      if (e.telegraph) {
        if (inRange) { add('special', e.atk + (e.specialBonus || 0), e, d, 'special-strike', null); out.nDmg++; }
        // else: fizzles, steps toward — 0 damage.
      } else if (inRange && turnNew % e.specialCycle === 0 && bossEscapeExistsAt(G, e, hx, hy)) {
        // Telegraph arms this phase: warns, deals NO damage.
        if (opts.checks && hx === G.player.x && hy === G.player.y && typeof G.bossEscapeExists === 'function') {
          if (!!G.bossEscapeExists(e) !== true) opts.checks.escapeMismatch++;
        }
      } else if (d === 1) {
        add('melee', e.atk, e, d, 'melee', null); out.nDmg++;
      }
      continue;
    }
    // Bone King (boss without specialCycle): BONE SHATTER cycle.
    if (e.boss) {
      if (e.telegraph) {
        if (d === 1) { add('special', e.atk + 4, e, d, 'special-strike', null); out.nDmg++; }
      } else if (d === 1 && turnNew % 4 === 0 && bossEscapeExistsAt(G, e, hx, hy)) {
        // Telegraph arms: no damage this phase.
      } else if (d === 1) {
        add('melee', e.atk, e, d, 'melee', null); out.nDmg++;
      }
      continue;
    }
    // Ordinary enemies, by type branch in enemyTurn().
    if (e.type === 'bat') {
      if (d === 1) { add('melee', e.atk, e, d, 'melee', null); out.nDmg++; }
    } else if (e.type === 'slime') {
      if (d === 1) { add('melee', e.atk, e, d, 'melee', null); out.nDmg++; }
      else if (d <= 3 && losFrom(G, hx, hy, e) && turnNew - (e.lastSpit || -99) >= 2) {
        if (opts.checks && hx === G.player.x && hy === G.player.y && typeof G.hasLineOfSight === 'function') {
          if (!!G.hasLineOfSight(e) !== true) opts.checks.losMismatch++;
        }
        add('ranged', 2, e, d, 'spit', null); out.nDmg++;
      }
    } else if (e.type === 'archer') {
      if (d === 1) { add('melee', e.atk, e, d, 'melee', null); out.nDmg++; }
      else if (d <= 4 && losFrom(G, hx, hy, e) && turnNew - (e.lastShot || -99) >= 2) {
        if (opts.checks && hx === G.player.x && hy === G.player.y && typeof G.hasLineOfSight === 'function') {
          if (!!G.hasLineOfSight(e) !== true) opts.checks.losMismatch++;
        }
        add('ranged', e.atk, e, d, 'shoot', null); out.nDmg++;
      }
    } else if (e.type === 'charger' || e.type === 'broodslime' || e.type === 'mite' ||
               e.type === 'rat' || e.type === 'wisp' || e.type === 'aegis' ||
               e.type === 'skeleton' || e.type === 'thief' || e.type === 'imp' ||
               e.type === 'guardian') {
      // Chasers / swarmers / shielder / skirmisher / patroller (d<=8):
      // bite when adjacent, otherwise step toward (no strike).
      if (d === 1 && (e.type !== 'guardian' || d <= 8)) { add('melee', e.atk, e, d, 'melee', null); out.nDmg++; }
    } else if (e.type === 'acolyte') {
      // Heals an injured ally within 3 instead of attacking — BUT the
      // patient set is live: an earlier acolyte may heal the only
      // patient to full, or the patient may step out of range, before
      // this acolyte acts. The upper bound therefore counts the melee
      // strike whenever adjacent (note 'heal-or-melee'); the likely
      // action is still recorded, and the analysis can price the
      // over-prediction from the note.
      if (d === 1) {
        const patient = nearestInjuredAlly(G, e, 3);
        add('melee', e.atk, e, d, patient ? 'heal-or-melee' : 'melee', patient ? 'acolyte-may-heal-instead' : null, patient ? 0 : e.atk);
        out.nDmg++;
      }
    } else if (e.type === 'molefiend') {
      if (d === 1) { add('melee', e.atk, e, d, 'melee', 'stochastic-burrow-25pct', +(e.atk * 0.75).toFixed(2)); out.nDmg++; }
    } else if (e.type === 'wraith') {
      if (d === 1) { add('melee', e.atk, e, d, 'melee', null); out.nDmg++; }
      // d 3–7: 50% blink to adjacent (no strike that phase) — 0.
    } else if (e.type === 'ogre') {
      if (turnNew % 2 === 1) {
        // Rears up on odd turns: no damage.
      } else if (d === 1) { add('melee', e.atk + 2, e, d, 'melee', 'ogre-even-turn-plus2'); out.nDmg++; }
    } else if (e.type === 'cultist') {
      if (d === 1) { add('melee', e.atk, e, d, 'melee', null); out.nDmg++; }
      else if (turnNew % 4 === 0 && enemyCount < 24) {
        // Summon turn — BUT the cap is evaluated live: an earlier
        // cultist's summon this phase can push enemies.length to 24
        // and flip this cultist to its fireball (self-test: turn 364,
        // F11 — predicted 10, actual 13). The upper bound therefore
        // counts the fireball whenever it is eligible (note
        // 'summon-or-fireball-cap-live'); when it is not eligible the
        // summon / step deals 0 either way.
        if (d <= 3 && losFrom(G, hx, hy, e) && turnNew - (e.lastSpit || -99) >= 2) {
          if (opts.checks && hx === G.player.x && hy === G.player.y && typeof G.hasLineOfSight === 'function') {
            if (!!G.hasLineOfSight(e) !== true) opts.checks.losMismatch++;
          }
          add('ranged', 3, e, d, 'summon-or-fireball', 'cap-live-may-fireball', 0); out.nDmg++;
        }
      } else if (d <= 3 && losFrom(G, hx, hy, e) && turnNew - (e.lastSpit || -99) >= 2) {
        if (opts.checks && hx === G.player.x && hy === G.player.y && typeof G.hasLineOfSight === 'function') {
          if (!!G.hasLineOfSight(e) !== true) opts.checks.losMismatch++;
        }
        add('ranged', 3, e, d, 'fireball', null); out.nDmg++;
      }
    } else if (e.type === 'sporefiend') {
      if (d <= 2) {
        add('aura', 2, e, d, 'aura', null); out.nDmg++;
        if (d === 1) add('melee', e.atk, e, d, 'melee', null);
      }
    } else {
      // Unknown type: defensive fallback — adjacent is assumed melee.
      // Should never fire (self-test asserts the type set is closed);
      // flagged on the record when it does.
      if (d === 1) { add('melee', e.atk, e, d, 'melee', 'unknown-type-assumed-melee'); out.nDmg++; }
      out.unknownType = e.type;
    }
  }
  out.e = +(out.u * (1 - dodge)).toFixed(2);
  out.likely = +out.likely.toFixed(2);
  out.likelyE = +(out.likely * (1 - dodge)).toFixed(2);
  // Compact the per-enemy list: keep damage dealers only (movers are
  // counted in nDmg's complement via nAlert/nNear12 on the record).
  return out;
}

// ---- hero-state helpers ----
function potionHealAmt(p) {
  return 16 + (p.potionBonus || 0) + ((p.milestoneBonus && p.milestoneBonus.potionBonus) || 0);
}
function heroStats(G) {
  const p = G.player;
  const atk = (typeof G.getPlayerAtk === 'function') ? G.getPlayerAtk() : 0;
  const crit = (typeof G.getCritChance === 'function') ? G.getCritChance() : 0;
  const dodge = (typeof G.getDodgeChance === 'function') ? G.getDodgeChance() : 0;
  const ls = (typeof G.getLifesteal === 'function') ? G.getLifesteal() : 0;
  const th = (typeof G.getThorns === 'function') ? G.getThorns() : 0;
  const w = (G.WEAPONS && G.WEAPONS[p.weaponIdx]) || {};
  return {
    hp: p.hp, mh: p.maxhp, pot: p.potions | 0,
    bo: (p.consumables && p.consumables.bomb | 0) || 0,
    ba: (p.consumables && p.consumables.bandage | 0) || 0,
    sm: (p.consumables && p.consumables.smoke | 0) || 0,
    gold: G.gold, atk, exp: +(((atk + 1) * (1 + crit)).toFixed(2)),
    cr: +crit.toFixed(3), dg: +dodge.toFixed(3), ls: +ls.toFixed(3), th,
    pb: p.potionBonus || 0, mb: (p.milestoneBonus && p.milestoneBonus.potionBonus) || 0,
    rel: (p.relics || []).length, wAtk: (typeof w.atk === 'number') ? w.atk : null,
    wName: w.name || null, potHeal: potionHealAmt(p),
  };
}
function adjacentAttackers(G) {
  const out = [];
  for (let i = 0; i < G.enemies.length; i++) {
    const e = G.enemies[i];
    if (mdist(e.x, e.y, G.player.x, G.player.y) === 1) {
      out.push({ ty: e.type, x: e.x, y: e.y, atk: e.atk, al: !!e.alerted, el: !!e.elite, bo: !!e.boss, hp: e.hp, mh: e.maxhp, arm: e.armor || 0 });
    }
  }
  return out;
}
function escapeTiles(G, turnNew) {
  // 4-dir freeTile neighbours of the hero, each with the predicted
  // incoming damage (upper bound) and upper-bound survival if the
  // hero stepped there (fountain on the tile heals +10 when unused
  // and the hero is hurt — fountains are rendered, player-visible).
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const out = [];
  const dodge = (typeof G.getDodgeChance === 'function') ? G.getDodgeChance() : 0;
  for (let i = 0; i < DIRS.length; i++) {
    const nx = G.player.x + DIRS[i][0], ny = G.player.y + DIRS[i][1];
    if (!freeTileFor(G, nx, ny, G.player.x, G.player.y)) continue;
    const pred = predictIncoming(G, nx, ny, turnNew, { dodge });
    let fount = 0;
    for (let j = 0; j < (G.fountains || []).length; j++) {
      if (G.fountains[j].x === nx && G.fountains[j].y === ny && !G.fountains[j].used) { fount = 1; break; }
    }
    const hpA = Math.min(G.player.maxhp, G.player.hp + (fount && G.player.hp < G.player.maxhp ? 10 : 0));
    out.push({ x: nx, y: ny, predU: pred.u, predE: pred.e, predL: pred.likely, survU: hpA - pred.u > 0 ? 1 : 0, survE: hpA - pred.e > 0 ? 1 : 0, survL: hpA - pred.likely > 0 ? 1 : 0, fount });
  }
  return out;
}
function healingOpportunity(G) {
  // Fountain availability + potion items lying on the floor (the bot
  // picks them up by walking over them; potion cap 99 never binds
  // here). Distances are Manhattan, from the hero.
  let fountN = 0, fountNear = null, potItems = 0, potNear = null;
  for (let i = 0; i < (G.fountains || []).length; i++) {
    const f = G.fountains[i];
    if (!f.used) { fountN++; const d = mdist(f.x, f.y, G.player.x, G.player.y); if (fountNear === null || d < fountNear) fountNear = d; }
  }
  for (let i = 0; i < (G.items || []).length; i++) {
    const it = G.items[i];
    if (it.kind === 'potion') { potItems++; const d = mdist(it.x, it.y, G.player.x, G.player.y); if (potNear === null || d < potNear) potNear = d; }
  }
  return { fountN, fountNear, potItems, potNear };
}

// ---- counterfactual alternatives at decision time ----
// Every legal alternative the bot could have taken instead, with the
// predicted incoming damage and the resulting HP. survU = survives
// the PRE-DODGE upper bound (strong claim); survE = survives the
// dodge-adjusted expectation (weaker claim). Returns
// { drink, bandage, smoke, bomb, attack, escBest } — each either null
// (not legal now) or { hpA, predU, predE, survU, survE, ... }.
function alternatives(G, turnNew, predStay, esc) {
  const p = G.player;
  const dodge = (typeof G.getDodgeChance === 'function') ? G.getDodgeChance() : 0;
  const out = { drink: null, bandage: null, smoke: null, bomb: null, attack: null, escBest: null };
  function surv(hpA, pred) {
    return { hpA, predU: pred.u, predE: pred.e, predL: pred.likely, survU: hpA - pred.u > 0 ? 1 : 0, survE: hpA - pred.e > 0 ? 1 : 0, survL: hpA - pred.likely > 0 ? 1 : 0 };
  }
  // Drink / bandage: hero stays put; the same incoming damage.
  if (p.potions > 0 && p.hp < p.maxhp) {
    out.drink = surv(Math.min(p.maxhp, p.hp + potionHealAmt(p)), predStay);
  }
  if ((p.consumables && (p.consumables.bandage | 0) > 0) && p.hp < p.maxhp) {
    out.bandage = surv(Math.min(p.maxhp, p.hp + 8), predStay);
  }
  // Smoke: adjacent ALERTED enemies skip the phase (useSmoke's exact
  // target set). Ranged / aura attackers beyond range 1 are unaffected.
  const adjAlerted = [];
  for (let i = 0; i < G.enemies.length; i++) {
    const e = G.enemies[i];
    if (e.alerted && mdist(e.x, e.y, p.x, p.y) === 1) adjAlerted.push(e);
  }
  if ((p.consumables && (p.consumables.smoke | 0) > 0) && adjAlerted.length) {
    const pred = predictIncoming(G, p.x, p.y, turnNew, { dodge, smoked: new Set(adjAlerted) });
    out.smoke = surv(p.hp, pred);
  }
  // Bomb: 8 damage to every adjacent enemy; certain kills (hp <= 8)
  // are removed from the phase. LIMITATION (recorded): wisp-blast
  // (4 to the hero) and broodslime-split second-order effects are NOT
  // modelled — the bomb counterfactual is approximate by design.
  const adj = [];
  for (let i = 0; i < G.enemies.length; i++) {
    const e = G.enemies[i];
    if (mdist(e.x, e.y, p.x, p.y) === 1) adj.push(e);
  }
  if ((p.consumables && (p.consumables.bomb | 0) > 0) && adj.length) {
    const killed = adj.filter((e) => e.hp <= 8);
    const pred = predictIncoming(G, p.x, p.y, turnNew, { dodge, removed: new Set(killed), enemyCount: G.enemies.length - killed.length });
    const r = surv(p.hp, pred);
    r.kills = killed.length; r.approx = 'ignores-blast-split';
    out.bomb = r;
  }
  // Attack the lowest-HP adjacent enemy (the bot's targeting rule).
  // Kill certain iff MINIMUM damage (no crit, rnd 0, minus armor)
  // kills; impossible iff MAXIMUM damage (crit, rnd 2, minus armor)
  // does not. Lifesteal / Acolyte +4 on kill are credited only on a
  // certain kill; otherwise the target is assumed to survive
  // (conservative — overestimates the incoming damage).
  if (adj.length) {
    const atk = (typeof G.getPlayerAtk === 'function') ? G.getPlayerAtk() : 0;
    const crit = (typeof G.getCritChance === 'function') ? G.getCritChance() : 0;
    const ls = (typeof G.getLifesteal === 'function') ? G.getLifesteal() : 0;
    let tgt = adj[0];
    for (let i = 1; i < adj.length; i++) if (adj[i].hp < tgt.hp) tgt = adj[i];
    const minDmg = Math.max(1, atk - (tgt.armor || 0));
    const maxDmg = Math.max(1, (atk + 2) * 2 - (tgt.armor || 0));
    const kill = minDmg >= tgt.hp ? 'certain' : (maxDmg < tgt.hp ? 'no' : 'possible');
    const expDmg = (atk + 1) * (1 + crit);
    let hpA = p.hp;
    if (kill === 'certain') {
      if (ls > 0 && p.hp < p.maxhp) hpA = Math.min(p.maxhp, hpA + Math.max(1, Math.floor(Math.max(1, expDmg - (tgt.armor || 0)) * ls)));
      if (typeof G.classHealOnKill === 'function') hpA = Math.min(p.maxhp, hpA + (G.classHealOnKill(p.classId) || 0));
    }
    const removed = kill === 'certain' ? new Set([tgt]) : null;
    const pred = predictIncoming(G, p.x, p.y, turnNew, { dodge, removed, enemyCount: G.enemies.length - (kill === 'certain' ? 1 : 0) });
    const r = surv(hpA, pred);
    r.kill = kill; r.tgt = tgt.type;
    out.attack = r;
  }
  // Best escape tile (from the escape-tile table, which already
  // prices fountains on the destination tile).
  if (esc.length) {
    let best = esc[0];
    for (let i = 1; i < esc.length; i++) if (esc[i].predU < best.predU) best = esc[i];
    const hpA = Math.min(G.player.maxhp, G.player.hp + (best.fount && G.player.hp < G.player.maxhp ? 10 : 0));
    out.escBest = { hpA, predU: best.predU, predE: best.predE, predL: best.predL, survU: best.survU, survE: best.survE, survL: best.survL, x: best.x, y: best.y };
  }
  return out;
}

// ---- per-floor entry snapshot (slim; all floors, in the summary) ----
function floorEntrySnap(G) {
  const hs = heroStats(G);
  let pool = 0, atkSum = 0, elites = 0;
  for (const e of G.enemies) { pool += e.hp; atkSum += e.atk; if (e.elite) elites++; }
  return {
    f: G.floorNum, t: G.turnCount, hp: hs.hp, mh: hs.mh, atk: hs.atk, exp: hs.exp,
    pot: hs.pot, gold: hs.gold, rel: hs.rel, weap: hs.wName, weapAtk: hs.wAtk,
    en: G.enemies.length, pool, atkSum, el: elites,
    fo: (G.fountains || []).filter((x) => !x.used).length,
    ls: hs.ls, th: hs.th, pb: hs.pb, cr: hs.cr, dg: hs.dg,
    ttc: hs.exp > 0 && pool > 0 ? +(pool / hs.exp).toFixed(1) : null,
  };
}

// ---- one instrumented run ----
function runAttempt(cls, diff, seed) {
  const G = boot(SCRIPT);
  const ctx = {
    rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0,
    retired: [], retiredPower: {},
  };
  // ---- instrumentation state (local to this run; reset per step) ----
  const inst = {
    dispatches: [],          // dispatches during the current bot step
    phase: null,             // phase record for the current step (set by the enemyTurn wrapper)
    dmgEvents: [],           // enemyDamagePlayer calls during the current step
    trapEvents: [],          // triggerTrap calls during the current step
    checks: { losMismatch: 0, escapeMismatch: 0 },
    violations: [],          // predictor violations (actual > predictedUpper)
    unknownTypes: {},        // enemy types the predictor fell back on (must stay empty)
    phases: 0, predUSum: 0, actSum: 0, dodgedSum: 0,
    phasesF16: 0, predUSumF16: 0, actSumF16: 0,
    geometrySweep: 0, geometryMismatch: 0,
  };
  let inEnemyPhase = false;
  let phaseCtx = null; // { predU, predE, byEnemy, enemyBefore: Map, turnNew, floorAtPhase }

  function classifyDamage(e, dmg, label, sourceKind) {
    if (sourceKind === 'blast' || /explodes for 4/.test(label || '')) return 'blast';
    if (/spores choke/.test(label || '')) return 'aura';
    if (/unleashes/.test(label || '')) return 'special';
    if (/shoots you|spits acid|hurls a fireball/.test(label || '')) return 'ranged';
    return 'melee';
  }
  const origDispatch = G.dispatchAction;
  G.dispatchAction = function (type, payload) {
    const tB = G.turnCount;
    const ret = origDispatch(type, payload);
    inst.dispatches.push({ ty: type, dx: payload && payload.dx, dy: payload && payload.dy, slot: payload && payload.slot, tB, tA: G.turnCount, ret: !!ret });
    return ret;
  };
  const origEnemyDamagePlayer = G.enemyDamagePlayer;
  if (typeof origEnemyDamagePlayer === 'function') {
    G.enemyDamagePlayer = function (e, dmg, label, sourceKind) {
      const dtB = (G.runStats && G.runStats.damageTaken) || 0;
      const hpB = G.player.hp;
      const ret = origEnemyDamagePlayer(e, dmg, label, sourceKind);
      const dtA = (G.runStats && G.runStats.damageTaken) || 0;
      const dodged = dtA === dtB;
      inst.dmgEvents.push({
        ph: inEnemyPhase ? 'enemy' : 'player',
        kind: classifyDamage(e, dmg, label, sourceKind),
        ty: (e && e.type) || null, bo: !!(e && e.boss),
        nom: dmg, landed: dodged ? 0 : dmg, dodged: dodged ? 1 : 0,
        hpB, hpA: G.player.hp,
      });
      return ret;
    };
  }
  const origTriggerTrap = G.triggerTrap;
  if (typeof origTriggerTrap === 'function') {
    G.triggerTrap = function (t) {
      const dtB = (G.runStats && G.runStats.damageTaken) || 0;
      const ret = origTriggerTrap(t);
      const dtA = (G.runStats && G.runStats.damageTaken) || 0;
      inst.trapEvents.push({ kind: t && t.kind, dmg: dtA - dtB });
      return ret;
    };
  }
  const origEnemyTurn = G.enemyTurn;
  if (typeof origEnemyTurn === 'function') {
    G.enemyTurn = function () {
      // Phase-start snapshot: the exact state the phase plays from.
      const turnNew = G.turnCount;
      const px = G.player.x, py = G.player.y;
      const dodge = (typeof G.getDodgeChance === 'function') ? G.getDodgeChance() : 0;
      const checks = { losMismatch: 0, escapeMismatch: 0 };
      const pred = predictIncoming(G, px, py, turnNew, { dodge, checks });
      if (pred.unknownType) inst.unknownTypes[pred.unknownType] = (inst.unknownTypes[pred.unknownType] || 0) + 1;
      inst.checks.losMismatch += checks.losMismatch;
      inst.checks.escapeMismatch += checks.escapeMismatch;
      // Geometry sweep (validation): my parameterized los/escape
      // helpers must agree with the game's own on the live position.
      if (typeof G.hasLineOfSight === 'function' || typeof G.bossEscapeExists === 'function') {
        for (let i = 0; i < G.enemies.length; i++) {
          const e = G.enemies[i];
          inst.geometrySweep++;
          if (typeof G.hasLineOfSight === 'function' && losFrom(G, px, py, e) !== !!G.hasLineOfSight(e)) inst.geometryMismatch++;
          if (e.boss && typeof G.bossEscapeExists === 'function' && bossEscapeExistsAt(G, e, px, py) !== !!G.bossEscapeExists(e)) inst.geometryMismatch++;
        }
      }
      const before = new Map();
      for (let i = 0; i < G.enemies.length; i++) {
        const e = G.enemies[i];
        before.set(e, { x: e.x, y: e.y, d: mdist(e.x, e.y, px, py) });
      }
      const hpBefore = G.player.hp;
      const dtBefore = (G.runStats && G.runStats.damageTaken) || 0;
      const dgBefore = (G.runStats && G.runStats.dodges) || 0;
      const evMark = inst.dmgEvents.length;
      inEnemyPhase = true;
      phaseCtx = { predU: pred.u, predE: pred.e, byEnemy: pred.byEnemy, floor: G.floorNum };
      let ret;
      try {
        ret = origEnemyTurn();
      } finally {
        inEnemyPhase = false;
      }
      // Phase-end: movement accounting + actual damage + validation.
      let moved = 0, closed = 0, spawned = 0;
      for (let i = 0; i < G.enemies.length; i++) {
        const e = G.enemies[i];
        const b = before.get(e);
        if (!b) { spawned++; continue; }
        if (e.x !== b.x || e.y !== b.y) moved++;
        if (mdist(e.x, e.y, px, py) < b.d) closed++;
      }
      const evs = inst.dmgEvents.slice(evMark);
      let aM = 0, aR = 0, aA = 0, aS = 0, dodged = 0;
      for (const ev of evs) {
        if (ev.ph !== 'enemy') continue;
        if (ev.kind === 'melee') aM += ev.landed;
        else if (ev.kind === 'ranged') aR += ev.landed;
        else if (ev.kind === 'aura') aA += ev.landed;
        else if (ev.kind === 'special') aS += ev.landed;
        if (ev.dodged) dodged += ev.nom;
      }
      const actTotal = aM + aR + aA + aS;
      const truncated = G.gameState !== 'playing';
      // Validation: actual (landed) damage can never exceed the
      // pre-dodge upper bound — every strike the phase could land is
      // in the prediction. A violation means the model missed a
      // damage source and must be investigated, not smoothed over.
      // (Death truncation only ever REDUCES actual: later attackers
      // never act — so truncation cannot explain an excess.)
      if (actTotal > pred.u) {
        inst.violations.push({ turn: turnNew, floor: phaseCtx.floor, predU: pred.u, actual: actTotal, hpBefore, byEnemy: pred.byEnemy });
      }
      inst.phases++;
      inst.predUSum += pred.u; inst.actSum += actTotal; inst.dodgedSum += dodged;
      if (G.floorNum >= 16) { inst.phasesF16++; inst.predUSumF16 += pred.u; inst.actSumF16 += actTotal; }
      inst.phase = {
        predU: pred.u, predE: pred.e, predL: pred.likely, aM, aR, aA, aS, dodged,
        hpB: hpBefore, hpA: G.player.hp, moved, closed, spawned,
        trunc: truncated ? 1 : 0, dt: ((G.runStats && G.runStats.damageTaken) || 0) - dtBefore,
        dg: ((G.runStats && G.runStats.dodges) || 0) - dgBefore,
      };
      phaseCtx = null;
      return ret;
    };
  }

  measure.startSeededRun(G, cls, diff, seed);
  const actions = []; // full per-action records (floors >= TRACE_MIN_FLOOR)
  const floorEntries = [];
  const floorAgg = {};
  function ensureAgg(f) {
    if (!floorAgg[f]) floorAgg[f] = { f, turns: 0, dmg: 0, maxAdj: 0, shAdj2: 0, combat: 0, kills: 0, dealt: 0, pot: 0 };
    return floorAgg[f];
  }
  function adjCount() {
    let n = 0;
    for (const e of G.enemies) if (mdist(e.x, e.y, G.player.x, G.player.y) === 1) n++;
    return n;
  }
  floorEntries.push(floorEntrySnap(G));
  let lastSig = bot.progressSig(G);
  let lastSigChangeTurn = 0;
  let nextStallMark = STALL_WINDOW;
  let iters = 0, iterationBoundHit = false, ceilingHit = false, noProgressCut = false;
  const stalledStates = [];
  const invalidTransitions = [];
  let lethalTurn = null;
  function checkInvariants() {
    const problems = [];
    if (['playing', 'dead', 'won'].indexOf(G.gameState) === -1) problems.push('gameState=' + G.gameState);
    if (!(G.floorNum >= 1 && G.floorNum <= 25)) problems.push('floorNum=' + G.floorNum);
    if (G.turnCount > HARD_CEILING) problems.push('turnCount=' + G.turnCount);
    if (!(G.player.hp >= 0 && G.player.hp <= G.player.maxhp)) problems.push('hp=' + G.player.hp + '/' + G.player.maxhp);
    if (G.gold < 0) problems.push('gold=' + G.gold);
    if (!G.isFloor(G.player.x, G.player.y)) problems.push('player off-floor at ' + G.player.x + ',' + G.player.y);
    return problems;
  }
  while (G.gameState === 'playing' && G.turnCount < HARD_CEILING && iters < ITER_CAP) {
    iters++;
    const bad = checkInvariants();
    if (bad.length) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: bad.join('; ') });
    const fBefore = G.floorNum;
    const agg = ensureAgg(fBefore);
    const adjB = adjCount();
    const rs0 = G.runStats || {};
    const dmgB = rs0.damageTaken || 0, dealtB = rs0.damageDealt || 0;
    const killsB = G.kills, potB = rs0.potionsDrunk || 0;
    const hpB = G.player.hp;
    // ---- decision-time snapshot (before the bot acts) ----
    const turnNew = G.turnCount + 1;
    const hs = heroStats(G);
    const dodge = hs.dg;
    const predStay = predictIncoming(G, G.player.x, G.player.y, turnNew, { dodge, checks: inst.checks });
    if (predStay.unknownType) inst.unknownTypes[predStay.unknownType] = (inst.unknownTypes[predStay.unknownType] || 0) + 1;
    const esc = escapeTiles(G, turnNew);
    const alt = alternatives(G, turnNew, predStay, esc);
    const healOpp = healingOpportunity(G);
    let nAl = 0, n12 = 0;
    for (let i = 0; i < G.enemies.length; i++) {
      if (G.enemies[i].alerted) nAl++;
      if (mdist(G.enemies[i].x, G.enemies[i].y, G.player.x, G.player.y) <= 12) n12++;
    }
    const csvU = (alt.drink && alt.drink.survU) || (alt.bandage && alt.bandage.survU) ||
      (alt.smoke && alt.smoke.survU) || (alt.bomb && alt.bomb.survU) ||
      (alt.attack && alt.attack.survU) || (alt.escBest && alt.escBest.survU) ? 1 : 0;
    const csvE = (alt.drink && alt.drink.survE) || (alt.bandage && alt.bandage.survE) ||
      (alt.smoke && alt.smoke.survE) || (alt.bomb && alt.bomb.survE) ||
      (alt.attack && alt.attack.survE) || (alt.escBest && alt.escBest.survE) ? 1 : 0;
    const csvL = (alt.drink && alt.drink.survL) || (alt.bandage && alt.bandage.survL) ||
      (alt.smoke && alt.smoke.survL) || (alt.bomb && alt.bomb.survL) ||
      (alt.attack && alt.attack.survL) || (alt.escBest && alt.escBest.survL) ? 1 : 0;
    // ---- pre-action position/enemies (the bot is about to change them) ----
    const preX = G.player.x, preY = G.player.y;
    const preAdj = adjacentAttackers(G);
    // ---- the bot acts (exactly one stepSkilledV12 call, as in the sweep) ----
    inst.dispatches = []; inst.phase = null; inst.dmgEvents = []; inst.trapEvents = [];
    bot.stepSkilledV12(G, ctx);
    const rs1 = G.runStats || {};
    const dmgA = rs1.damageTaken || 0, dealtA = rs1.damageDealt || 0;
    // Turn-consuming action: the dispatch after which turnCount rose.
    let act = null;
    for (let i = 0; i < inst.dispatches.length; i++) {
      const d0 = inst.dispatches[i];
      if (d0.tA > d0.tB) { act = [d0.ty, d0.dx === undefined ? null : d0.dx, d0.dy === undefined ? null : d0.dy, 1]; break; }
    }
    if (!act && inst.dispatches.length) {
      const last = inst.dispatches[inst.dispatches.length - 1];
      act = [last.ty, last.dx === undefined ? null : last.dx, last.dy === undefined ? null : last.dy, 0];
    }
    // Player-phase damage this step (trap + blast, before the phase).
    let ppTrap = 0, ppBlast = 0;
    for (const ev of inst.dmgEvents) if (ev.ph === 'player') { if (ev.kind === 'blast') ppBlast += ev.landed; }
    for (const te of inst.trapEvents) ppTrap += te.dmg;
    // Chosen action's upper-bound survival (from the alternatives
    // table; null when the step spent no turn / was a free action).
    // A bump-attack is a 'move' dispatch into a tile that held an
    // adjacent enemy pre-step (exact — positions were captured above).
    let chosenSurvU = null, chosenSurvE = null, chosenSurvL = null;
    if (act && act[3] === 1) {
      if (act[0] === 'drink' && alt.drink) { chosenSurvU = alt.drink.survU; chosenSurvE = alt.drink.survE; chosenSurvL = alt.drink.survL; }
      else if (act[0] === 'bandage' && alt.bandage) { chosenSurvU = alt.bandage.survU; chosenSurvE = alt.bandage.survE; chosenSurvL = alt.bandage.survL; }
      else if (act[0] === 'smoke' && alt.smoke) { chosenSurvU = alt.smoke.survU; chosenSurvE = alt.smoke.survE; chosenSurvL = alt.smoke.survL; }
      else if (act[0] === 'bomb' && alt.bomb) { chosenSurvU = alt.bomb.survU; chosenSurvE = alt.bomb.survE; chosenSurvL = alt.bomb.survL; }
      else if (act[0] === 'attack' && alt.attack) { chosenSurvU = alt.attack.survU; chosenSurvE = alt.attack.survE; chosenSurvL = alt.attack.survL; }
      else if (act[0] === 'move') {
        const bumped = preAdj.some((a) => a.x === preX + act[1] && a.y === preY + act[2]);
        if (bumped && alt.attack) { chosenSurvU = alt.attack.survU; chosenSurvE = alt.attack.survE; chosenSurvL = alt.attack.survL; }
        else if (!bumped) {
          for (let i = 0; i < esc.length; i++) {
            if (esc[i].x === G.player.x && esc[i].y === G.player.y) { chosenSurvU = esc[i].survU; chosenSurvE = esc[i].survE; chosenSurvL = esc[i].survL; break; }
          }
          if (chosenSurvU === null) { chosenSurvU = 0; chosenSurvE = 0; chosenSurvL = 0; } // stepped somewhere unmodelled (stairs / trap tile)
        }
      }
    }
    // Per-floor aggregates (all floors).
    agg.turns++;
    if (adjB > 0) { agg.combat++; if (adjB >= 2) agg.shAdj2++; if (adjB > agg.maxAdj) agg.maxAdj = adjB; }
    agg.dmg += (dmgA - dmgB);
    agg.kills += (G.kills - killsB);
    agg.dealt += (dealtA - dealtB);
    agg.pot += ((rs1.potionsDrunk || 0) - potB);
    // Full per-action record (floors >= TRACE_MIN_FLOOR, by either
    // the decision floor or the floor the step ends on). The lethal
    // turn is always kept (in the trace when in range, otherwise in
    // the summary only).
    const keepTrace = fBefore >= TRACE_MIN_FLOOR || G.floorNum >= TRACE_MIN_FLOOR;
    const rec = {
      t: G.turnCount, f: fBefore, x: preX, y: preY,
      hp: hs.hp, mh: hs.mh, pot: hs.pot, bo: hs.bo, ba: hs.ba, sm: hs.sm,
      gold: hs.gold, atk: hs.atk, exp: hs.exp, cr: hs.cr, dg: hs.dg, ls: hs.ls, th: hs.th, pb: hs.pb, rel: hs.rel,
      adj: preAdj, nAl, n12,
      esc: esc.map((e0) => [e0.x, e0.y, e0.predU, e0.survU, e0.fount, e0.predL, e0.survL]),
      stAdj: !!(G.stairs && mdist(G.stairs.x, G.stairs.y, preX, preY) === 1),
      fountN: healOpp.fountN, fountNear: healOpp.fountNear, potItems: healOpp.potItems, potNear: healOpp.potNear,
      heal: [hs.potHeal, 8],
      pred: [predStay.u, predStay.e, predStay.m, predStay.r, predStay.a, predStay.s, predStay.likely],
      rng: predStay.byEnemy.filter((b) => b.d >= 2).map((b) => [b.ty, b.d, b.kind, b.dmg]),
      alt: {
        dr: alt.drink ? [alt.drink.hpA, alt.drink.predU, alt.drink.survU, alt.drink.survE, alt.drink.predL, alt.drink.survL] : 0,
        ba: alt.bandage ? [alt.bandage.hpA, alt.bandage.predU, alt.bandage.survU, alt.bandage.survE, alt.bandage.predL, alt.bandage.survL] : 0,
        sm: alt.smoke ? [alt.smoke.hpA, alt.smoke.predU, alt.smoke.survU, alt.smoke.survE, alt.smoke.predL, alt.smoke.survL] : 0,
        bo: alt.bomb ? [alt.bomb.hpA, alt.bomb.predU, alt.bomb.survU, alt.bomb.survE, alt.bomb.predL, alt.bomb.survL, alt.bomb.kills] : 0,
        at: alt.attack ? [alt.attack.hpA, alt.attack.predU, alt.attack.survU, alt.attack.survE, alt.attack.predL, alt.attack.survL, alt.attack.kill] : 0,
        eb: alt.escBest ? [alt.escBest.hpA, alt.escBest.predU, alt.escBest.survU, alt.escBest.survE, alt.escBest.predL, alt.escBest.survL] : 0,
      },
      csvU, csvE, csvL, chU: chosenSurvU, chE: chosenSurvE, chL: chosenSurvL,
      act, ph: inst.phase ? [inst.phase.predU, inst.phase.predE, inst.phase.aM, inst.phase.aR, inst.phase.aA, inst.phase.aS, inst.phase.dodged, inst.phase.hpA, inst.phase.moved, inst.phase.closed, inst.phase.spawned, inst.phase.trunc, inst.phase.predL, inst.phase.hpB] : null,
      pp: [ppTrap, ppBlast], dHp: G.player.hp - hpB, dDmg: dmgA - dmgB, kills: G.kills - killsB,
      fEnd: G.floorNum,
    };
    if (keepTrace) actions.push(rec);
    if (G.gameState === 'dead') lethalTurn = rec;
    if (G.gameState !== 'playing') break;
    if (G.floorNum !== fBefore) {
      floorEntries.push(floorEntrySnap(G));
    }
    const sig = bot.progressSig(G);
    if (sig !== lastSig) {
      lastSig = sig; lastSigChangeTurn = G.turnCount; nextStallMark = STALL_WINDOW;
    } else {
      const idle = G.turnCount - lastSigChangeTurn;
      if (idle >= nextStallMark) {
        stalledStates.push({ turn: G.turnCount, floor: G.floorNum, x: G.player.x, y: G.player.y });
        nextStallMark += STALL_WINDOW;
      }
      if (idle >= NO_PROGRESS_CUT) { noProgressCut = true; break; }
    }
  }
  if (G.gameState === 'playing' && iters >= ITER_CAP) iterationBoundHit = true;
  if (G.gameState === 'playing' && G.turnCount >= HARD_CEILING) ceilingHit = true;
  const outcome = G.gameState === 'won' ? 'won' : (G.gameState === 'dead' ? 'dead' : 'stalled');
  const rs = G.runStats || {};
  if (outcome === 'won' && G.floorNum !== 25) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'won on floor ' + G.floorNum + ' (expected 25)' });
  if (outcome === 'dead' && G.player.hp !== 0) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'dead with hp=' + G.player.hp + ' (expected 0)' });
  if (outcome === 'stalled' && G.turnCount < BASE_CAP && !iterationBoundHit && !noProgressCut) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'stalled with turnCount ' + G.turnCount + ' < base cap ' + BASE_CAP });
  const weapon = (G.WEAPONS && G.WEAPONS[G.player.weaponIdx]) || {};
  const dc = outcome === 'dead' ? bot.deathCause(G) : { cause: null, blow: null };
  // Floor aggregates (all floors reached).
  const floorAggArr = [];
  for (let f = 1; f <= 25; f++) {
    if (!floorAgg[f]) continue;
    const a = floorAgg[f];
    floorAggArr.push({
      f, turns: a.turns, dmg: a.dmg,
      dmgT: a.turns ? +(a.dmg / a.turns).toFixed(2) : 0,
      maxAdj: a.maxAdj, shAdj2: a.combat ? +(a.shAdj2 / a.combat).toFixed(3) : 0,
      combat: a.combat, kills: a.kills, dealt: a.dealt, pot: a.pot,
    });
  }
  // Death ledger (F16WALL §5.5 shape, re-derived on this baseline).
  let deathLedger = null;
  if (outcome === 'dead') {
    const df = G.floorNum;
    const entry = floorEntries.find((e) => e.f === df) || null;
    const aggD = floorAgg[df] || { dmg: 0, turns: 0, ttc: null };
    const potHeal = entry ? 16 + entry.pb : 16;
    const lsUB = entry ? +(entry.ls * (floorAgg[df] ? floorAgg[df].dealt : 0)).toFixed(1) : 0;
    const entryHp = entry ? entry.hp : null;
    const potAtEntry = entry ? entry.pot : null;
    const effHp = (entryHp || 0) + (potAtEntry || 0) * potHeal + lsUB;
    deathLedger = {
      deathFloor: df, entryHp, potAtEntry, potHeal, lsUB,
      effHp: +effHp.toFixed(1), dmgOnDeathFloor: aggD.dmg,
      shortfall: +(aggD.dmg - effHp).toFixed(1),
      turnsOnDeathFloor: aggD.turns, ttcAtEntry: entry ? entry.ttc : null,
      potionsLeft: G.player.potions, goldLeft: G.gold,
      mode: (aggD.dmg - effHp) > 0 ? 'attrition' : 'burst',
    };
  }
  return {
    seed, difficulty: diff, class: cls, policy: 'v1.2',
    botVersion: bot.BOT_VERSION_V12, gameCommit: GAME_COMMIT,
    gameCommitSource: GAME_COMMIT_SOURCE, model: MODEL,
    baseCap: BASE_CAP, hardCeiling: HARD_CEILING, noProgressCutTurns: NO_PROGRESS_CUT,
    outcome, outcomeDetail: outcome === 'stalled' ? (noProgressCut ? 'bot-stalled' : (ceilingHit ? 'ceiling-censored' : 'iter-bound')) : outcome,
    floorsReached: (rs.floorsReached && rs.floorsReached >= G.floorNum) ? rs.floorsReached : G.floorNum,
    floorAtEnd: G.floorNum, turns: G.turnCount, iterations: iters, iterationBoundHit,
    ceilingHit, noProgressCut,
    deathCause: dc.cause, deathBlow: dc.blow,
    kills: G.kills, bossesSlain: rs.bossesSlain || 0,
    weaponFinal: weapon.name || null, weaponAtk: (typeof weapon.atk === 'number') ? weapon.atk : null,
    relicsFinal: (G.player.relics || []).length,
    consumablesFinal: G.player.consumables ? { bomb: G.player.consumables.bomb | 0, bandage: G.player.consumables.bandage | 0, smoke: G.player.consumables.smoke | 0 } : null,
    potionsLeft: G.player.potions, hpAtEnd: G.player.hp, maxhpAtEnd: G.player.maxhp,
    goldEarned: rs.goldEarned || 0, goldSpent: rs.goldSpent || 0, goldFinal: G.gold,
    merchantBuys: rs.merchantBuys || 0, potionsUsed: rs.potionsDrunk || 0,
    overheal: rs.overheal || 0, dodges: rs.dodges || 0,
    damageDealt: rs.damageDealt || 0, damageTaken: rs.damageTaken || 0,
    deepRun: ((rs.floorsReached || G.floorNum) >= 15),
    stalledStates, invalidTransitions,
    floorEntries, floorAgg: floorAggArr,
    deathLedger, lethalTurn,
    predAcc: {
      nPh: inst.phases, meanPredU: inst.phases ? +(inst.predUSum / inst.phases).toFixed(2) : 0,
      meanAct: inst.phases ? +(inst.actSum / inst.phases).toFixed(2) : 0,
      meanDodged: inst.phases ? +(inst.dodgedSum / inst.phases).toFixed(2) : 0,
      violations: inst.violations.length,
      losMismatch: inst.checks.losMismatch, escapeMismatch: inst.checks.escapeMismatch,
      geometrySweep: inst.geometrySweep, geometryMismatch: inst.geometryMismatch,
    },
    predAccF16: {
      nPh: inst.phasesF16, meanPredU: inst.phasesF16 ? +(inst.predUSumF16 / inst.phasesF16).toFixed(2) : 0,
      meanAct: inst.phasesF16 ? +(inst.actSumF16 / inst.phasesF16).toFixed(2) : 0,
    },
    actions, // full per-action records, floors >= 11 (returned for the trace bundle; stripped from the repo summary below)
    violations: inst.violations.slice(0, 5),
    unknownTypes: inst.unknownTypes,
  };
}
// (No globals: pre-step position/enemies are loop locals in runAttempt.)

// ---- uninstrumented control pass (the sweep loop shape, no wrappers) ----
// Identical caps, bot, seeds, stall detection and outcome rules as
// runAttempt — the ONLY difference is the absence of instrumentation.
// If the instrumented cells match these 144/144, the wrappers did not
// perturb any trajectory.
function runControl(cls, diff, seed) {
  const G = boot(SCRIPT);
  const ctx = {
    rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0,
    retired: [], retiredPower: {},
  };
  measure.startSeededRun(G, cls, diff, seed);
  let lastSig = bot.progressSig(G);
  let lastSigChangeTurn = 0;
  let nextStallMark = STALL_WINDOW;
  let iters = 0, iterationBoundHit = false, ceilingHit = false, noProgressCut = false;
  const stalledStates = [];
  const invalidTransitions = [];
  function checkInvariants() {
    const problems = [];
    if (['playing', 'dead', 'won'].indexOf(G.gameState) === -1) problems.push('gameState=' + G.gameState);
    if (!(G.floorNum >= 1 && G.floorNum <= 25)) problems.push('floorNum=' + G.floorNum);
    if (G.turnCount > HARD_CEILING) problems.push('turnCount=' + G.turnCount);
    if (!(G.player.hp >= 0 && G.player.hp <= G.player.maxhp)) problems.push('hp=' + G.player.hp + '/' + G.player.maxhp);
    if (G.gold < 0) problems.push('gold=' + G.gold);
    if (!G.isFloor(G.player.x, G.player.y)) problems.push('player off-floor at ' + G.player.x + ',' + G.player.y);
    return problems;
  }
  while (G.gameState === 'playing' && G.turnCount < HARD_CEILING && iters < ITER_CAP) {
    iters++;
    const bad = checkInvariants();
    if (bad.length) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: bad.join('; ') });
    bot.stepSkilledV12(G, ctx);
    if (G.gameState !== 'playing') break;
    const sig = bot.progressSig(G);
    if (sig !== lastSig) {
      lastSig = sig; lastSigChangeTurn = G.turnCount; nextStallMark = STALL_WINDOW;
    } else {
      const idle = G.turnCount - lastSigChangeTurn;
      if (idle >= nextStallMark) {
        stalledStates.push({ turn: G.turnCount, floor: G.floorNum, x: G.player.x, y: G.player.y });
        nextStallMark += STALL_WINDOW;
      }
      if (idle >= NO_PROGRESS_CUT) { noProgressCut = true; break; }
    }
  }
  if (G.gameState === 'playing' && iters >= ITER_CAP) iterationBoundHit = true;
  if (G.gameState === 'playing' && G.turnCount >= HARD_CEILING) ceilingHit = true;
  const outcome = G.gameState === 'won' ? 'won' : (G.gameState === 'dead' ? 'dead' : 'stalled');
  const rs = G.runStats || {};
  const dc = outcome === 'dead' ? bot.deathCause(G) : { cause: null, blow: null };
  return {
    seed, difficulty: diff, class: cls, outcome,
    floorsReached: (rs.floorsReached && rs.floorsReached >= G.floorNum) ? rs.floorsReached : G.floorNum,
    kills: G.kills, turns: G.turnCount, deathCause: dc.cause,
    hpAtEnd: G.player.hp, goldFinal: G.gold, potionsLeft: G.player.potions,
    damageTaken: rs.damageTaken || 0, invalidTransitions,
  };
}

// ---- aggregation over instrumented runs ----
function meanOf(rows, f) {
  if (!rows.length) return null;
  return +(rows.reduce((a, r) => a + (f(r) || 0), 0) / rows.length).toFixed(2);
}
function summarize(runs) {
  const n = runs.length || 1;
  const wins = runs.filter((r) => r.outcome === 'won');
  const dead = runs.filter((r) => r.outcome === 'dead');
  const stalled = runs.filter((r) => r.outcome === 'stalled');
  const deep = runs.filter((r) => r.deepRun);
  const deepDelver = deep.filter((r) => r.difficulty === 'delver');
  const deepDead = deepDelver.filter((r) => r.outcome === 'dead');
  const deathFloorDist = {};
  for (const d of deepDead) deathFloorDist[d.floorAtEnd] = (deathFloorDist[d.floorAtEnd] || 0) + 1;
  const ledgers = deepDead.map((r) => r.deathLedger).filter(Boolean);
  const byDiff = {};
  for (const diff of DIFFS) {
    const sub = runs.filter((r) => r.difficulty === diff);
    byDiff[diff] = {
      runs: sub.length, wins: sub.filter((r) => r.outcome === 'won').length,
      deaths: sub.filter((r) => r.outcome === 'dead').length,
      stalled: sub.filter((r) => r.outcome === 'stalled').length,
      deepRuns: sub.filter((r) => r.deepRun).length,
      meanFloors: meanOf(sub, (r) => r.floorsReached),
    };
  }
  let phases = 0, predU = 0, act = 0, dodged = 0, violations = 0;
  let phasesF16 = 0, predUF16 = 0, actF16 = 0;
  let losMis = 0, escMis = 0, geoMis = 0, geoSweep = 0;
  for (const r of runs) {
    phases += r.predAcc.nPh; predU += r.predAcc.nPh * r.predAcc.meanPredU;
    act += r.predAcc.nPh * r.predAcc.meanAct; dodged += r.predAcc.nPh * r.predAcc.meanDodged;
    violations += r.predAcc.violations;
    phasesF16 += r.predAccF16.nPh; predUF16 += r.predAccF16.nPh * r.predAccF16.meanPredU;
    actF16 += r.predAccF16.nPh * r.predAccF16.meanAct;
    losMis += r.predAcc.losMismatch; escMis += r.predAcc.escapeMismatch;
    geoMis += r.predAcc.geometryMismatch; geoSweep += r.predAcc.geometrySweep;
  }
  return {
    runs: runs.length, wins: wins.length, deaths: dead.length, stalled: stalled.length,
    allAttemptWinRate: +(wins.length / runs.length).toFixed(4),
    byDiff,
    deepRuns: deep.length, deepDelver: deepDelver.length,
    deepDelverDeaths: deepDead.length, deepDelverWins: deepDelver.filter((r) => r.outcome === 'won').length,
    deepDeathFloorDist: deathFloorDist,
    deepDeathPotionsLeftMean: meanOf(ledgers, (l) => l.potionsLeft),
    deepDeathGoldLeftMean: meanOf(ledgers, (l) => l.goldLeft),
    deepDeathModeBurst: ledgers.filter((l) => l.mode === 'burst').length,
    deepDeathModeAttrition: ledgers.filter((l) => l.mode === 'attrition').length,
    predAccAll: {
      phases, meanPredU: phases ? +(predU / phases).toFixed(2) : 0,
      meanAct: phases ? +(act / phases).toFixed(2) : 0,
      meanDodged: phases ? +(dodged / phases).toFixed(2) : 0,
      violations, losMismatch: losMis, escapeMismatch: escMis,
      geometrySweep: geoSweep, geometryMismatch: geoMis,
    },
    predAccF16: {
      phases: phasesF16, meanPredU: phasesF16 ? +(predUF16 / phasesF16).toFixed(2) : 0,
      meanAct: phasesF16 ? +(actF16 / phasesF16).toFixed(2) : 0,
    },
  };
}

// ---- main ----
const t0 = Date.now();
const controlRecs = [];
const runRecs = [];
let exceptions = 0, invalidRuns = 0;
const cells = [];
for (const cls of CLASSES) for (const diff of DIFFS) for (const seed of SEEDS) cells.push([cls, diff, seed]);
// Pass 1 — uninstrumented control (proves the wrappers do not perturb).
for (const [cls, diff, seed] of cells) {
  try {
    controlRecs.push(runControl(cls, diff, seed));
  } catch (e) {
    exceptions++;
    console.log('CONTROL EXCEPTION ' + cls + '/' + diff + '/seed' + seed + ': ' + (e && e.message ? e.message : e));
    controlRecs.push({ seed, difficulty: diff, class: cls, outcome: 'ERROR', floorsReached: 0, kills: 0, turns: 0, deathCause: null, hpAtEnd: -1, goldFinal: -1, potionsLeft: -1, damageTaken: -1, invalidTransitions: [{ detail: 'exception: ' + String(e && e.message ? e.message : e) }] });
  }
  if ((controlRecs.length % 36) === 0) console.log('  control ... ' + controlRecs.length + ' runs, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's elapsed');
}
// Pass 2 — instrumented.
for (const [cls, diff, seed] of cells) {
  try {
    const rec = runAttempt(cls, diff, seed);
    if (rec.invalidTransitions.length) invalidRuns++;
    runRecs.push(rec);
  } catch (e) {
    exceptions++; invalidRuns++;
    console.log('EXCEPTION ' + cls + '/' + diff + '/seed' + seed + ': ' + (e && e.message ? e.message : e));
    runRecs.push({ seed, difficulty: diff, class: cls, policy: 'v1.2', botVersion: bot.BOT_VERSION_V12, gameCommit: GAME_COMMIT, model: MODEL, outcome: 'ERROR', outcomeDetail: 'exception', floorsReached: 0, floorAtEnd: 0, turns: 0, deathCause: null, invalidTransitions: [{ detail: 'exception: ' + String(e && e.message ? e.message : e) }], stalledStates: [], floorEntries: [], floorAgg: [], deathLedger: null, lethalTurn: null, predAcc: { nPh: 0, meanPredU: 0, meanAct: 0, meanDodged: 0, violations: 0, losMismatch: 0, escapeMismatch: 0, geometrySweep: 0, geometryMismatch: 0 }, predAccF16: { nPh: 0, meanPredU: 0, meanAct: 0 }, actions: [], violations: [] });
  }
  if ((runRecs.length % 36) === 0) console.log('  instrumented ... ' + runRecs.length + ' runs, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's elapsed');
}
const wall = ((Date.now() - t0) / 1000).toFixed(1);
// Paired-cell comparison (control vs instrumented, same cells).
const pairedCellCheck = { cells: cells.length, match: 0, mismatches: [] };
for (let i = 0; i < cells.length; i++) {
  const c = controlRecs[i], r = runRecs[i];
  const fields = ['outcome', 'floorsReached', 'kills', 'turns', 'deathCause', 'hpAtEnd', 'goldFinal', 'potionsLeft', 'damageTaken'];
  const bad = fields.filter((f) => c[f] !== r[f]);
  if (!bad.length) pairedCellCheck.match++;
  else pairedCellCheck.mismatches.push({ cell: cells[i].join('/'), fields: bad, control: fields.map((f) => c[f]), instrumented: fields.map((f) => r[f]) });
}
const summary = summarize(runRecs);
summary.mode = 'f16telem';
summary.model = MODEL;
summary.seeds = SEED_SPEC;
summary.runs = runRecs.length;
summary.wallSec = +wall;
summary.exceptions = exceptions;
summary.invalidRuns = invalidRuns;
summary.botVersion = bot.BOT_VERSION_V12;
summary.gameCommit = GAME_COMMIT;
summary.gameCommitSource = GAME_COMMIT_SOURCE;
summary.capKind = 'adaptive-bounded';
summary.baseCap = BASE_CAP;
summary.hardCeiling = HARD_CEILING;
summary.noProgressCutTurns = NO_PROGRESS_CUT;
summary.stallWindow = STALL_WINDOW;
summary.iterCap = ITER_CAP;
summary.traceMinFloor = TRACE_MIN_FLOOR;
summary.pairedCellCheck = pairedCellCheck;
summary.bandVerdict = measure.checkBands(runRecs);
for (const line of measure.formatBandLines(summary.bandVerdict)) console.log(line);
console.log(JSON.stringify({ model: MODEL, runs: runRecs.length, wins: summary.wins, deaths: summary.deaths, stalled: summary.stalled, deepRuns: summary.deepRuns, deepDelverDeaths: summary.deepDelverDeaths, wallSec: +wall, exceptions, invalidRuns, pairedCellMatch: pairedCellCheck.match + '/' + pairedCellCheck.cells }, null, 1));

if (SELFTEST) {
  const fails = [];
  function check(name, ok, detail) {
    console.log((ok ? 'SELFTEST-PASS | ' : 'SELFTEST-FAIL | ') + name + (detail ? ' | ' + detail : ''));
    if (!ok) fails.push(name);
  }
  const r0 = runRecs[0];
  check('one instrumented run executed, 0 exceptions', runRecs.length === 1 && exceptions === 0, runRecs.length + ' runs, ' + exceptions + ' exceptions');
  check('enemyTurn wrapper intercepted phases', r0.predAcc.nPh > 0, r0.predAcc.nPh + ' phases');
  check('control cell matches instrumented cell', pairedCellCheck.match === 1, JSON.stringify(pairedCellCheck.mismatches.slice(0, 2)));
  check('predictor: 0 violations (actual <= predictedUpper, every phase)', r0.predAcc.violations === 0, r0.predAcc.violations + ' violations');
  if (r0.violations && r0.violations.length) console.log('VIOLATIONS: ' + JSON.stringify(r0.violations, null, 1));
  check('predictor type set closed (no unknown-type fallback)', Object.keys(r0.unknownTypes || {}).length === 0, JSON.stringify(r0.unknownTypes));
  check('geometry sweep: 0 mismatches (my los/escape == game functions)', r0.predAcc.geometryMismatch === 0, r0.predAcc.geometryMismatch + ' / ' + r0.predAcc.geometrySweep + ' checks');
  check('predictor live-checks: 0 los/escape mismatches', r0.predAcc.losMismatch === 0 && r0.predAcc.escapeMismatch === 0, 'los ' + r0.predAcc.losMismatch + ' esc ' + r0.predAcc.escapeMismatch);
  check('0 invalid transitions', invalidRuns === 0, invalidRuns + ' invalid');
  // Stored-record re-validation: the per-action records must satisfy
  // the same invariant the harness checked live (predicted upper >=
  // actual by bucket, per phase), and every record must carry a
  // complete counterfactual table.
  let recBad = 0, recN = 0, altBad = 0;
  const KNOWN_TYPES = { bat: 1, slime: 1, skeleton: 1, archer: 1, charger: 1, broodslime: 1, mite: 1, rat: 1, wisp: 1, aegis: 1, acolyte: 1, molefiend: 1, wraith: 1, ogre: 1, thief: 1, cultist: 1, sporefiend: 1, guardian: 1, imp: 1, king: 1, duchess: 1, matriarch: 1, sporemother: 1, sovereign: 1 };
  let unknownTy = null;
  for (const rec of r0.actions) {
    recN++;
    if (rec.ph) {
      const actSum = rec.ph[2] + rec.ph[3] + rec.ph[4] + rec.ph[5];
      if (actSum > rec.ph[0]) recBad++;
    }
    if (!rec.alt || rec.csvU === undefined || rec.pred === undefined) altBad++;
    for (const a of rec.adj) if (!KNOWN_TYPES[a.ty]) unknownTy = a.ty;
    for (const g of rec.rng) if (!KNOWN_TYPES[g[0]]) unknownTy = g[0];
  }
  check('stored records re-validate (phase actual <= predicted upper)', recBad === 0, recBad + ' bad / ' + recN + ' records');
  check('counterfactual table present on every record', altBad === 0, altBad + ' bad / ' + recN + ' records');
  check('enemy-type set is closed (predictor covers every type seen)', unknownTy === null, 'unknown: ' + unknownTy);
  check('dispatch wrapper fired (records carry a turn action)', r0.actions.some((r) => r.act && r.act[3] === 1), 'no turn action recorded');
  check('damage-event wrapper fired (phases record landed damage)', r0.actions.some((r) => r.ph && (r.ph[2] + r.ph[3] + r.ph[4] + r.ph[5]) > 0), 'no landed damage recorded');
  if (fails.length) { console.log('SELFTEST FAILURES: ' + fails.join('; ')); process.exit(1); }
  console.log('SELFTEST ALL PASS');
  process.exit(0);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TRACE_DIR, { recursive: true });
// Repo files (concise summaries only — MC-128): per-run summary JSONs
// with the raw action arrays stripped, + overall summary + control.
for (const rec of runRecs) {
  const { actions, ...rest } = rec;
  const fn = 'mc9-f16telem-' + rec.class + '-' + rec.difficulty + '-s' + rec.seed + '.json';
  fs.writeFileSync(path.join(OUT_DIR, fn), JSON.stringify(rest, null, 1));
}
const summaryFn = 'mc9-f16telem-summary-seeds' + sLo + '-' + sHi + '.json';
fs.writeFileSync(path.join(OUT_DIR, summaryFn), JSON.stringify({ driver: 'mc9-f16telem.cjs', summary }, null, 1));
fs.writeFileSync(path.join(OUT_DIR, 'mc9-f16telem-control-seeds' + sLo + '-' + sHi + '.json'), JSON.stringify({ driver: 'mc9-f16telem.cjs (control pass)', gameCommit: GAME_COMMIT, gameCommitSource: GAME_COMMIT_SOURCE, model: MODEL, seeds: SEED_SPEC, runs: controlRecs }, null, 1));
// Mission-dir trace bundles (raw per-action records, floors >= 11) +
// SHA-256 manifest + index.
const traceIndex = [];
for (const rec of runRecs) {
  if (!rec.actions || !rec.actions.length) continue;
  const bundle = {
    driver: 'mc9-f16telem.cjs', model: MODEL, gameCommit: GAME_COMMIT,
    gameCommitSource: GAME_COMMIT_SOURCE, seed: rec.seed,
    class: rec.class, difficulty: rec.difficulty, outcome: rec.outcome,
    floorsReached: rec.floorsReached, floorAtEnd: rec.floorAtEnd,
    turns: rec.turns, deepRun: rec.deepRun,
    traceMinFloor: TRACE_MIN_FLOOR, recordKeys: 'see MC9_F16TELEM_EVIDENCE.md §1 (record schema)',
    actions: rec.actions,
  };
  const fn = 'mc9-f16telem-trace-' + rec.class + '-' + rec.difficulty + '-s' + rec.seed + '.json';
  const body = JSON.stringify(bundle);
  fs.writeFileSync(path.join(TRACE_DIR, fn), body);
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  traceIndex.push({ file: fn, sha256: sha, bytes: body.length, records: rec.actions.length, seed: rec.seed, class: rec.class, difficulty: rec.difficulty, outcome: rec.outcome, floorsReached: rec.floorsReached });
}
traceIndex.sort((a, b) => (a.class + a.difficulty + String(a.seed).padStart(3, '0')).localeCompare(b.class + b.difficulty + String(b.seed).padStart(3, '0')));
fs.writeFileSync(path.join(TRACE_DIR, 'trace-index.json'), JSON.stringify({ driver: 'mc9-f16telem.cjs', model: MODEL, gameCommit: GAME_COMMIT, seeds: SEED_SPEC, traceMinFloor: TRACE_MIN_FLOOR, bundles: traceIndex }, null, 1));
const manifestLines = traceIndex.map((t) => t.sha256 + '  ' + t.file);
fs.writeFileSync(path.join(TRACE_DIR, 'manifest-sha256.txt'), manifestLines.join('\n') + '\n');
console.log('wrote ' + runRecs.length + ' per-run summaries + ' + summaryFn + ' + control -> ' + OUT_DIR);
console.log('wrote ' + traceIndex.length + ' trace bundles + trace-index.json + manifest-sha256.txt -> ' + TRACE_DIR);

const hardFail = exceptions || invalidRuns || pairedCellCheck.mismatches.length ||
  summary.predAccAll.violations || summary.predAccAll.geometryMismatch;
process.exit(hardFail ? 1 : 0);

/*
 * src/core/rng.js
 * Defines: RNG, getRunSeed, rnd, choice, dist
 * Uses: (none — Math only)
 * Source: app/index.html lines 257-285 at c01e2a1 (Phase 2).
 * Extracted verbatim from app/index.html lines 257-285 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";
/* ================= Helpers ================= */
/* ---- Deterministic RNG (G02) ----
 * All GAMEPLAY randomness flows through one seeded stream (mulberry32),
 * so a run is reproducible from its seed: same seed + same actions =>
 * identical state, regardless of frame rate. G.RNG.setSeed(seed) resets
 * the stream AND records the run seed; G.RNG.next() returns [0,1);
 * G.getRunSeed() returns the recorded run seed. Cosmetic randomness
 * (torch flicker in draw()) still uses Math.random and is marked
 * COSMETIC below — it never consumes gameplay randomness. */
var RNG = {
  _state: 1,
  _runSeed: 1,
  setSeed: function(seed){
    seed = (Math.floor(Number(seed)) >>> 0) || 1; // 0 is a degenerate mulberry32 state
    this._state = seed;
    this._runSeed = seed;
  },
  next: function(){
    var t = this._state += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
};
function getRunSeed(){ return RNG._runSeed; }

function rnd(a,b){ return a + Math.floor(RNG.next()*(b-a+1)); }
function choice(arr){ return arr[Math.floor(RNG.next()*arr.length)]; }
function dist(ax,ay,bx,by){ return Math.abs(ax-bx)+Math.abs(ay-by); }

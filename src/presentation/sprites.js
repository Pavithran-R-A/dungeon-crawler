/*
 * src/presentation/sprites.js
 *
 * The Mossy Crypt — Phase 5 (WS-2): procedural vector sprite engine.
 * Defines: SPRITES, registerSprite, spriteExists, spriteIds, hash2,
 *   drawSprite, enableSpriteAtlas, disableSpriteAtlas, spriteAtlasEnabled
 * Uses: document (only inside the guarded atlas path, never at load
 *   time), Math (sin/imuli only — see the contract below).
 *
 * Sprite contract (every sprite function must obey it):
 *   - fn(ctx, s, o): draws ONLY vector path / fill / stroke calls inside
 *     a 0..s box, origin top-left. s is the unit-box size in the caller's
 *     transform; drawSprite scales that unit box to the requested pixel
 *     size, so sprite code works in fractions of s.
 *   - No text drawing of any kind inside a sprite function.
 *   - No unseeded randomness: all variation comes from o.seed through
 *     hash2() (deterministic per tile), and all animation comes from
 *     o.t (a millisecond timestamp) through sin/cos only.
 *   - No document access at load time, and none inside sprite functions.
 *   - Sprite functions must never throw for any finite s > 0 and any
 *     finite o.t / o.seed.
 * drawSprite() never throws for an unknown id: it draws a magenta
 * square with a white X (vector only) so a missing sprite is visible
 * instead of crashing the frame.
 * Lazy atlas cache: pre-rendering to an offscreen canvas is OPTIONAL
 * (off by default; enable with enableSpriteAtlas()). Every step of it
 * is feature-detected and wrapped in try/catch; if anything is
 * unavailable the engine draws vector functions directly every frame.
 */
"use strict";

/* Registry: id -> sprite function. Plain object; ids are exact strings. */
var SPRITES = {};

/* Atlas state. Off by default: the direct vector path is the safe
   default everywhere (including headless / stubbed environments). */
var spriteAtlasOn = false;
var spriteAtlasCache = {};
var SPRITE_ATLAS_SIZE = 64;

function registerSprite(id, fn){
  if(typeof id !== "string" || id.length === 0)
    throw new Error("registerSprite: id must be a non-empty string");
  if(typeof fn !== "function")
    throw new Error("registerSprite: sprite '" + id + "' must be a function");
  if(Object.prototype.hasOwnProperty.call(SPRITES, id))
    throw new Error("registerSprite: duplicate sprite id '" + id + "'");
  SPRITES[id] = fn;
}

function spriteExists(id){
  return typeof id === "string"
    && Object.prototype.hasOwnProperty.call(SPRITES, id);
}

function spriteIds(){
  return Object.keys(SPRITES);
}

/* Deterministic integer hash of a tile coordinate pair. Pure integer
   arithmetic (no unseeded randomness anywhere in sprite code): the
   same (x, y) always yields the same 32-bit unsigned integer, so
   per-tile speckle / crack / moss variation is stable across frames,
   reloads and machines. */
function hash2(x, y){
  var h = (Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h;
}

/* hash2 output in [0, 1): convenience for placing speckles. */
function hash01(x, y){
  return hash2(x, y) / 4294967296;
}

function enableSpriteAtlas(){ spriteAtlasOn = true; }
function disableSpriteAtlas(){ spriteAtlasOn = false; spriteAtlasCache = {}; }
function spriteAtlasEnabled(){ return spriteAtlasOn; }

/* Try to fetch (or pre-render) an atlas canvas for one sprite. Returns
   the canvas, or null on any failure — the caller then draws the vector
   function directly. Never throws. Animated sprites are bucketed by
   time (100 ms) so a torch flame still animates, just in 100 ms steps. */
function spriteAtlasCanvas(id, fn, size, seed, t){
  var canvas = null, cctx = null, key;
  try{
    if(typeof document === "undefined" || !document
      || typeof document.createElement !== "function") return null;
    key = id + "|" + size + "|" + seed + "|" + Math.floor(t / 100);
    if(Object.prototype.hasOwnProperty.call(spriteAtlasCache, key))
      return spriteAtlasCache[key];
    canvas = document.createElement("canvas");
    if(!canvas || typeof canvas.getContext !== "function") return null;
    canvas.width = SPRITE_ATLAS_SIZE;
    canvas.height = SPRITE_ATLAS_SIZE;
    cctx = canvas.getContext("2d");
    if(!cctx) return null;
    cctx.save();
    try{
      fn(cctx, SPRITE_ATLAS_SIZE, { t: t, flip: false, flash: false, tint: null, seed: seed });
    } finally {
      cctx.restore();
    }
    spriteAtlasCache[key] = canvas;
    return canvas;
  } catch(e){
    return null;
  }
}

/* Draw the magenta-square + white-X fallback for an unknown sprite id.
   Caller must already have translated/scaled so the unit box is 0..1. */
function drawSpriteFallback(ctx){
  ctx.fillStyle = "#ff00ff";
  ctx.fillRect(0, 0, 1, 1);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  ctx.moveTo(0.08, 0.08); ctx.lineTo(0.92, 0.92);
  ctx.moveTo(0.92, 0.08); ctx.lineTo(0.08, 0.92);
  ctx.stroke();
}

/* Draw sprite `id` with its top-left corner at (x, y), scaled so its
   unit box is `size` pixels square.
 * opts: { t: ms timestamp (default 0), flip: bool (default false),
 *   flash: bool (default false — white flash overlay, e.g. on hit),
 *   tint: colour string or null (default null — translucent overlay),
 *   seed: int (default 0 — per-tile variation seed) }.
 * Saves and restores ctx state. Unknown id draws the fallback; a
 * missing/invalid ctx returns false instead of throwing. Returns true
 * when a registered sprite was drawn, false for the fallback path. */
function drawSprite(ctx, id, x, y, size, opts){
  if(!ctx || typeof ctx.save !== "function" || typeof ctx.restore !== "function") return false;
  opts = opts || {};
  var t = (typeof opts.t === "number" && isFinite(opts.t)) ? opts.t : 0;
  var seed = (typeof opts.seed === "number" && isFinite(opts.seed)) ? (opts.seed | 0) : 0;
  var flip = !!opts.flip;
  var flash = !!opts.flash;
  var tint = (typeof opts.tint === "string") ? opts.tint : null;
  if(!(size > 0) || !isFinite(size)) size = 16;
  var o = { t: t, flip: flip, flash: flash, tint: tint, seed: seed };
  var fn = spriteExists(id) ? SPRITES[id] : null;
  var atlasCanvas = null;
  if(fn && spriteAtlasOn && typeof ctx.drawImage === "function"){
    try{ atlasCanvas = spriteAtlasCanvas(id, fn, size, seed, t); } catch(e){ atlasCanvas = null; }
  }
  ctx.save();
  try{
    ctx.translate(x, y);
    if(flip){ ctx.translate(size, 0); ctx.scale(-1, 1); }
    ctx.scale(size, size);
    if(fn){
      if(atlasCanvas){
        ctx.drawImage(atlasCanvas, 0, 0, 1, 1);
      } else {
        fn(ctx, 1, o);
      }
      if(tint){
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = tint;
        ctx.fillRect(0, 0, 1, 1);
        ctx.globalAlpha = 1;
      }
      if(flash){
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, 1, 1);
        ctx.globalAlpha = 1;
      }
    } else {
      drawSpriteFallback(ctx);
    }
  } finally {
    ctx.restore();
  }
  return !!fn;
}

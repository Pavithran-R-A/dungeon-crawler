/* src/presentation/renderer.js
 *
 * Globals defined: canvas, ctx, light, lctx, canvasErrorShown, canvasErrorDismissed,
 *   canvasErrorEl, canvasErrorDetailEl, canvasRetryBtn, canvasContinueBtn,
 *   showCanvasError, hideCanvasError, retryCanvas, continueWithoutGraphics,
 *   onCanvasContextLost, tile, offX, offY, lastDrawNow, resize, draw
 * Globals used: MIN_TILE, COLS, ROWS, TILE_WALL, grid, stairs, player, enemies,
 *   items, floats, gameState, logMsg, pollGamepad, requestAnimationFrame, document, window
 *   bossDangerTiles (src/combat/bosses.js — the shared special geometry)
 * Source: app/index.html lines 803-1052
 * Extracted verbatim from app/index.html lines 803-1052 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";

/* ================= Rendering ================= */
var canvas = document.getElementById("game");
var ctx = canvas.getContext("2d");
var light = document.createElement("canvas");
var lctx = light.getContext("2d");
// A 2D context can come back null (context loss / constrained environment).
// resize() and draw() no-op on a missing context instead of throwing at
// boot, so the HUD/log keep working — and showCanvasError() (below) puts
// up an error screen with recovery options instead of a silent blank board.

/* ---- Canvas failure recovery (G08) ---- */
// canvasErrorShown: the error overlay is currently visible (the probe
// contract: true whenever the board cannot be drawn and the error is up).
// canvasErrorDismissed: the player chose "Continue without graphics" —
// suppress re-showing the overlay while the board stays blank, so the
// game remains playable by HUD/log/input alone.
var canvasErrorShown = false;
var canvasErrorDismissed = false;
var canvasErrorEl = document.getElementById("canvasError");
var canvasErrorDetailEl = document.getElementById("canvasErrorDetail");
var canvasRetryBtn = document.getElementById("canvasRetryBtn");
var canvasContinueBtn = document.getElementById("canvasContinueBtn");

function showCanvasError(which){
  canvasErrorShown = true;
  var label = (which === "lighting") ? "lighting layer" : "game board";
  if(canvasErrorDetailEl) canvasErrorDetailEl.textContent =
    "Diagnostic: getContext(\"2d\") returned null for the " + label +
    " canvas, so the dungeon map cannot be drawn. Your progress is safe — only the picture is missing.";
  if(canvasErrorEl) canvasErrorEl.classList.remove("hidden");
  // Phase 7 WS-3 (D-7.6): trap Tab inside the error overlay while it
  // is visible (replaces any start-overlay trap: the error is topmost).
  try{ if(typeof trapFocus === "function") trapFocus(canvasErrorEl); }catch(e){}
  logMsg("WARNING: The game board can't be drawn (" + label + " unavailable) — the game continues by log and HUD.");
}
function hideCanvasError(){
  canvasErrorShown = false;
  if(canvasErrorEl) canvasErrorEl.classList.add("hidden");
  // Phase 7 WS-3 (D-7.6): release the error overlay's trap; when the
  // board failed at boot the start screen is still up, so re-trap it
  // and Tab keeps cycling inside the start overlay.
  try{ if(typeof releaseFocus === "function") releaseFocus(); }catch(e){}
  try{
    if(typeof gameState !== "undefined" && gameState === "start"
      && typeof trapFocus === "function"){
      var _ss = document.getElementById("startScreen");
      if(_ss && _ss.classList && typeof _ss.classList.contains === "function"
        && !_ss.classList.contains("hidden")) trapFocus(_ss);
    }
  }catch(e){}
}
function retryCanvas(){
  // Re-attempt context creation for whichever canvas lost it. A browser
  // may hand a context back after a transient GPU-process failure; if it
  // still returns null, the error stays up with a fresh diagnostic.
  if(!ctx) ctx = canvas.getContext("2d");
  if(!lctx) lctx = light.getContext("2d");
  if(ctx && lctx){
    canvasErrorDismissed = false;
    hideCanvasError();
    logMsg("The board is drawing again.");
    resize();
  } else {
    showCanvasError(!ctx ? "game board" : "lighting");
    logMsg("Still can't draw the board — the game continues without graphics.");
  }
}
function continueWithoutGraphics(){
  // The board stays blank, but the HUD, log and controls keep working:
  // the player can keep playing by log/HUD alone.
  canvasErrorDismissed = true;
  hideCanvasError();
  logMsg("Continuing without graphics — the board stays blank, but the HUD, log and controls keep working.");
}
if(canvasRetryBtn) canvasRetryBtn.addEventListener("click", retryCanvas);
if(canvasContinueBtn) canvasContinueBtn.addEventListener("click", continueWithoutGraphics);

// Mid-run context loss fires "contextlost" on the canvas in browsers that
// implement 2D context loss (Chrome/Firefox do; Safari support is limited).
// Surface the same error screen instead of silently freezing on a dead
// board. Honest limit: a lost 2D context object stays truthy in JS, so
// there is no synchronous per-frame validity test for a lost-but-non-null
// context — detection depends on the browser firing this event. The
// per-frame null check in draw() covers the case where the context
// reference itself is gone.
function onCanvasContextLost(which){
  return function(ev){ if(ev && ev.preventDefault) ev.preventDefault(); showCanvasError(which); };
}
if(canvas && canvas.addEventListener) canvas.addEventListener("contextlost", onCanvasContextLost("game board"));
if(light && light.addEventListener) light.addEventListener("contextlost", onCanvasContextLost("lighting"));

var tile = 32, offX = 0, offY = 0;
// G12: timestamp of the previous draw() call, for time-based animation.
var lastDrawNow = null;

function resize(){
  // G13: re-layout ONLY — never regenerate the dungeon here. COLS/ROWS and
  // the grid are fixed for the whole run; rotating mid-run just re-fits the
  // same board into the new aspect, letterboxed/pillarboxed by the centred
  // offsets below. Called on window resize AND orientationchange.
  var stage = document.getElementById("stage");
  var w = stage.clientWidth, h = stage.clientHeight;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = w*dpr; canvas.height = h*dpr; if(ctx) ctx.setTransform(dpr,0,0,dpr,0,0);
  // G11: the darkness canvas is DPR-sized exactly like the main canvas,
  // with the same transform, so torch light is drawn in CSS pixels and
  // stays crisp on high-DPI displays instead of being upscaled from
  // CSS-pixel resolution. drawImage(light, 0, 0, w, h) downscales it back
  // to the CSS-pixel board.
  light.width = w*dpr; light.height = h*dpr; if(lctx) lctx.setTransform(dpr,0,0,dpr,0,0);
  // G10: clamp the tile size to MIN_TILE. At a 240x320 stage the natural
  // tile is 9; clamped to 10 the 26-wide board is 260px wide, 20px wider
  // than the stage, so offX goes to -10 and the outer (wall) columns are
  // cropped 10px on each side. The board stays centred and every tile
  // stays readable; height still fits (17*10 = 170 < 320).
  tile = Math.max(MIN_TILE, Math.floor(Math.min(w/COLS, h/ROWS)));
  offX = Math.floor((w - tile*COLS)/2); offY = Math.floor((h - tile*ROWS)/2);
}
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", resize);

/* Phase 3: "#rrggbb" -> "rgba(r,g,b,a)" for palette accents; falls back
   to the raw value on bad input (never throws). */
function _hexA(hex, a){
  if(typeof hex !== "string" || hex.length !== 7 || hex.charAt(0) !== "#") return hex;
  var r = parseInt(hex.slice(1,3), 16), g = parseInt(hex.slice(3,5), 16), b = parseInt(hex.slice(5,7), 16);
  if(isNaN(r) || isNaN(g) || isNaN(b)) return hex;
  return "rgba(" + r + "," + g + "," + b + "," + a + ")";
}

/* ---- Phase 5 sprite integration (WS-5) ----
 * The sprite engine (src/presentation/sprites*.js) provides the globals
 * drawSprite(ctx, id, x, y, size, opts) and spriteExists(id); the sprite
 * modules load before renderer.js (see src/load-order.json). Every
 * sprite call below is guarded: when the engine is absent (partial boot
 * in an old harness, or a sprite module that failed to load) the
 * renderer falls back to plain coloured rectangles in the entity colour
 * — never emoji, never a throw — so the game keeps drawing.
 * _spritesOn() is evaluated on every draw() call (not cached at load),
 * so a harness can remove the engine mid-run and watch the fallback
 * take over on the next frame. */
function _spritesOn(){
  return (typeof drawSprite === "function") && (typeof spriteExists === "function");
}

/* Tiny deterministic 2D hash for per-tile sprite variation (the seed
 * opt). Used only when the sprite engine's hash2 is absent (partial
 * boot); the engine's hash is preferred at integration so all callers
 * agree on the same per-tile seed. */
function _ws5Hash2(x, y){
  var h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  h = (h ^ (h >> 16)) | 0;
  return (h >>> 0) / 4294967296;
}
function _tileSeed(x, y){
  return (typeof hash2 === "function") ? hash2(x, y) : _ws5Hash2(x, y);
}

/* Item -> sprite id. Relic shape (dungeon/mysteries.js): a vault/shrine
 * relic carries unidentified:true and draws as item-relic-unidentified;
 * an ordinary relic draws as item-relic. Unknown kinds/subs keep the
 * old defaults (weapon / smoke) so an unexpected item still draws. */
function _itemSpriteId(it){
  if(it.kind === "gold") return "item-gold";
  if(it.kind === "potion") return "item-potion";
  if(it.kind === "consumable"){
    if(it.sub === "bomb") return "item-bomb";
    if(it.sub === "bandage") return "item-bandage";
    return "item-smoke";
  }
  if(it.kind === "relic") return (it.unidentified) ? "item-relic-unidentified" : "item-relic";
  return "item-weapon";
}
/* Fallback (no-sprite) colours, keyed by sprite id — the plain-rect
 * rendering the game falls back to when the sprite engine is absent. */
var _ITEM_FALLBACK_COLOR = {
  "item-gold": "#e9c46a", "item-potion": "#e4572e", "item-bomb": "#4a4a4a",
  "item-bandage": "#f2e6c9", "item-smoke": "#9db8c9", "item-relic": "#7fc8e8",
  "item-relic-unidentified": "#b48ce8", "item-weapon": "#c9a86a"
};

/* ---- Phase 7 WS-4: accessibility hooks (D-7.7) ----
 * _a11y() reads the applied settings from window.__a11y, published
 * by applyA11ySettings() (src/presentation/a11y.js). Guarded: when
 * a11y.js is absent (window.__a11y undefined) every field falls back
 * to today's behaviour exactly. _a11yProbe records what draw() actually
 * used this frame (torch alpha, flicker, float rise, whether a hit
 * flash was drawn, how many colourblind markers) so the vm harness
 * can prove the settings take effect without a real canvas. */
var _a11yProbe = { torchAlpha: 0.6, flick: 0, floatRise: 1.1, floatY: null, flashDrawn: false, markers: 0 };
function _a11y(){
  try{
    if(typeof window !== "undefined" && window && window.__a11y && typeof window.__a11y === "object"){
      var a = window.__a11y;
      return {
        textScale: (typeof a.textScale === "number" && !isNaN(a.textScale)) ? a.textScale : 1,
        darkness: (typeof a.darkness === "number" && !isNaN(a.darkness)) ? a.darkness : 0.6,
        contrast: (typeof a.contrast === "number" && !isNaN(a.contrast)) ? a.contrast : 1,
        reducedMotion: !!a.reducedMotion,
        flashing: (typeof a.flashing === "boolean") ? a.flashing : true,
        colorblind: !!a.colorblind
      };
    }
  }catch(e){}
  return { textScale:1, darkness:0.6, contrast:1, reducedMotion:false, flashing:true, colorblind:false };
}
/* Non-colour tile marker for colorblind mode: distinct shape per
 * feature (trap = triangle, shrine = circle, fountain = square) plus
 * a corner letter glyph, all in white so shape — never colour — is
 * the differentiator. Drawn by the caller only when colorblind is on. */
function _drawA11yMarker(ctx, kind, px, py){
  var cx = px + tile/2, cy = py + tile/2, r = tile*0.32;
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
  ctx.beginPath();
  if(kind === "trap"){
    ctx.moveTo(cx, cy-r); ctx.lineTo(cx+r, cy+r*0.8); ctx.lineTo(cx-r, cy+r*0.8); ctx.closePath();
  } else if(kind === "shrine"){
    ctx.arc(cx, cy, r, 0, Math.PI*2);
  } else if(kind === "danger"){
    // MC-066: danger-tile marker — an X across the tile, so a telegraphed
    // strike zone reads without colour.
    ctx.moveTo(cx-r, cy-r); ctx.lineTo(cx+r, cy+r);
    ctx.moveTo(cx+r, cy-r); ctx.lineTo(cx-r, cy+r);
  } else {
    ctx.rect(px+tile*0.18, py+tile*0.18, tile*0.64, tile*0.64);
  }
  ctx.stroke();
  ctx.font = "bold " + Math.max(9, Math.floor(tile*0.34)) + "px Georgia,serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.lineWidth = 3;
  var glyph = (kind === "trap") ? "T" : (kind === "shrine") ? "S" : (kind === "danger") ? "!" : "F";
  ctx.strokeText(glyph, px+tile*0.16, py+tile*0.16);
  ctx.fillText(glyph, px+tile*0.16, py+tile*0.16);
  _a11yProbe.markers++;
}

function draw(now){
  requestAnimationFrame(draw);
  pollGamepad(now);
  // G12: frame timestamp delta for time-based animation. Clamped to 100ms
  // so a long pause (hidden tab) cannot wipe all floats in one frame.
  // First frame / missing timestamp decays nothing.
  var dtMs = 0;
  if(typeof now === "number"){
    if(lastDrawNow !== null) dtMs = Math.max(0, Math.min(now - lastDrawNow, 100));
    lastDrawNow = now;
  }
  if(canvasErrorShown) return; // error screen is up: don't paint behind it
  if(!ctx || !lctx){
    // The context reference is gone (or never existed): surface the error
    // once, unless the player already chose to continue without graphics.
    if(!canvasErrorDismissed) showCanvasError(!ctx ? "game board" : "lighting");
    return; // no 2D context: skip the frame, keep the loop alive
  }
  var w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.clearRect(0,0,w,h);
  ctx.fillStyle = "#060705"; ctx.fillRect(0,0,w,h);
  if(!grid) return;

  // Phase 5: sprite engine present? Re-evaluated every frame (see
  // _spritesOn) so removing the engine mid-run falls back cleanly.
  var spritesOn = _spritesOn();

  // Phase 3: biome palette (dungeon/biomes.js) — the floor's colours
  // come from its biome. The Mossy Crypt values are the fallback when
  // the module is absent (partial harness boot), so the board looks
  // exactly as before.
  var biomePal = (typeof getBiomeForFloor === "function") ? getBiomeForFloor(floorNum).palette : null;
  var wallCol = (biomePal && biomePal.wall) || "#454c40";
  var wallAltCol = (biomePal && biomePal.wallAlt) || "#3d4438";
  var floorCol = (biomePal && biomePal.floor) || "#585d50";
  var floorAltCol = (biomePal && biomePal.floorAlt) || "#52584c";
  var accentCol = (biomePal && biomePal.accent) || "#5a7247";
  var torchCol = (biomePal && biomePal.torch) || "#e9c46a";

  // Torch flicker is already time-based (driven by the frame timestamp),
  // not a per-frame step, so it needs no change for G12.
  // COSMETIC: the Math.random() flicker term below is visual only — it
  // never consumes gameplay RNG (G02).
  // Phase 7 WS-4: reducedMotion fixes the flick at its mean (0.125 =
  // the mean of the random term; the two sine terms average 0), so the
  // torch burns steady instead of flickering.
  var a11y = _a11y();
  _a11yProbe.markers = 0; _a11yProbe.flashDrawn = false; _a11yProbe.floatY = null;
  var flick = a11y.reducedMotion ? 0.125 : (Math.sin(now/90)*0.5 + Math.sin(now/37)*0.3 + Math.random()*0.25);
  _a11yProbe.flick = flick;

  // Tiles — Phase 5 sprite tilesets, one sprite per tile, keyed by the
  // floor's biome short id (mossy/flooded/ember/fungal/bone; "mossy"
  // when the biome module is absent, as the palette code above does).
  // seed: hash2(x,y) makes per-tile variation stable frame to frame.
  // The strokeRect grid lines are kept. Without the sprite engine the
  // old flat palette rendering below is used instead.
  var biomeShort = "mossy";
  if(typeof getBiomeForFloor === "function"){
    var _biome = getBiomeForFloor(floorNum);
    if(_biome && typeof _biome.shortId === "string") biomeShort = _biome.shortId;
  }
  for(var y=0;y<ROWS;y++) for(var x=0;x<COLS;x++){
    var px = offX + x*tile, py = offY + y*tile;
    if(spritesOn){
      drawSprite(ctx, (grid[y][x] === TILE_WALL ? "tile-wall-" : "tile-floor-") + biomeShort,
        px, py, tile, {seed: _tileSeed(x, y)});
      ctx.strokeStyle = (grid[y][x] === TILE_WALL) ? "rgba(0,0,0,.35)" : "rgba(0,0,0,.18)";
      ctx.strokeRect(px+0.5,py+0.5,tile-1,tile-1);
    } else if(grid[y][x] === TILE_WALL){
      ctx.fillStyle = ((x*7+y*13)%5===0) ? wallAltCol : wallCol;
      ctx.fillRect(px,py,tile,tile);
      ctx.fillStyle = _hexA(accentCol, 0.35); // moss patches
      if((x*31+y*17)%4===0) ctx.fillRect(px+tile*0.15, py+tile*0.55, tile*0.4, tile*0.25);
      ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.strokeRect(px+0.5,py+0.5,tile-1,tile-1);
    } else {
      ctx.fillStyle = ((x+y)%2===0) ? floorCol : floorAltCol;
      ctx.fillRect(px,py,tile,tile);
      ctx.fillStyle = _hexA(accentCol, 0.18);
      if((x*13+y*29)%6===0) ctx.fillRect(px+tile*0.6, py+tile*0.1, tile*0.3, tile*0.2);
      ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.strokeRect(px+0.5,py+0.5,tile-1,tile-1);
    }
  }

  // Stairs (label drawn after entities — see below — so an enemy on the
  // stairs can never cover it; Phase 5 WS-6 F6)
  if(stairs){
    var sx = offX + stairs.x*tile, sy = offY + stairs.y*tile;
    if(spritesOn) drawSprite(ctx, "prop-stairs", sx, sy, tile);
    else { ctx.fillStyle = "#2c2f28"; ctx.fillRect(sx+2,sy+2,tile-4,tile-4); }
  }

  // Items
  items.forEach(function(it){
    var px = offX + it.x*tile, py = offY + it.y*tile;
    var id = _itemSpriteId(it);
    if(spritesOn) drawSprite(ctx, id, px, py, tile);
    else {
      ctx.fillStyle = _ITEM_FALLBACK_COLOR[id] || "#c9a86a";
      ctx.fillRect(px+tile*0.2, py+tile*0.2, tile*0.6, tile*0.6);
    }
  });

  // WS-5: triggered traps show their sprite (hidden until first trigger);
  // the merchant is drawn on his tile.
  if(typeof traps !== "undefined") traps.forEach(function(t){
    if(!t.triggered) return;
    var tx = offX + t.x*tile, ty = offY + t.y*tile;
    // TRAP_SPRITE is added by WS-4 (Phase 5); absent here, every trap
    // falls back to the spike sprite.
    var tid = (typeof TRAP_SPRITE !== "undefined" && TRAP_SPRITE && TRAP_SPRITE[t.kind]) || "trap-spike";
    if(spritesOn) drawSprite(ctx, tid, tx, ty, tile);
    else { ctx.fillStyle = "#c9a227"; ctx.fillRect(tx+tile*0.25, ty+tile*0.25, tile*0.5, tile*0.5); }
    if(a11y.colorblind) _drawA11yMarker(ctx, "trap", tx, ty);
  });
  if(typeof merchant !== "undefined" && merchant){
    var mx = offX + merchant.x*tile, my = offY + merchant.y*tile;
    if(spritesOn) drawSprite(ctx, "prop-merchant", mx, my, tile);
    else { ctx.fillStyle = "#c9a86a"; ctx.fillRect(mx+tile*0.2, my+tile*0.2, tile*0.6, tile*0.6); }
  }
  // WS-4 (Phase 4): fountains — a live fountain draws its sprite so the
  // player can see the relief; a dry one draws nothing (it is spent).
  if(typeof fountains !== "undefined") fountains.forEach(function(fn){
    if(fn.used) return;
    var fx = offX + fn.x*tile, fy = offY + fn.y*tile;
    if(spritesOn) drawSprite(ctx, "prop-fountain", fx, fy, tile);
    else { ctx.fillStyle = "#7fc8e8"; ctx.fillRect(fx+tile*0.2, fy+tile*0.2, tile*0.6, tile*0.6); }
    if(a11y.colorblind) _drawA11yMarker(ctx, "fountain", fx, fy);
  });
  // Phase 4 coordinator (b): shrines — an unspent shrine draws its sprite
  // so the player can see it on the board before the adjacency log fires;
  // a spent shrine draws nothing. No logic change (WS-3 §6 follow-up).
  // Shrine ids are "ember-shrine" / "blood-shrine" / "nameless-shrine"
  // (dungeon/mysteries.js); the "-shrine" suffix is stripped for the
  // sprite id, and an unknown id falls back to the ember shrine sprite.
  if(typeof shrines !== "undefined") shrines.forEach(function(sh){
    if(sh.spent) return;
    var sx = offX + sh.x*tile, sy = offY + sh.y*tile;
    var suffix = (typeof sh.shrineId === "string") ? sh.shrineId.replace(/-shrine$/, "") : "";
    var shid = "prop-shrine-" + suffix;
    if(spritesOn){
      if(!spriteExists(shid)) shid = "prop-shrine-ember";
      drawSprite(ctx, shid, sx, sy, tile);
    } else { ctx.fillStyle = "#b48ce8"; ctx.fillRect(sx+tile*0.2, sy+tile*0.2, tile*0.6, tile*0.6); }
    if(a11y.colorblind) _drawA11yMarker(ctx, "shrine", sx, sy);
  });

  // Enemies (with HP number + bar)
  enemies.forEach(function(e){
    var px = offX + e.x*tile, py = offY + e.y*tile;
    var size = e.boss ? tile*1.7 : tile*0.95;
    // Phase 7 WS-4: flashing:false skips the hit-flash draw (the flash
    // value still decays, so re-enabling flashing never replays a stale
    // hit). The draw is the discrete flash the setting controls.
    if(e.flash > 0){ if(a11y.flashing){ ctx.fillStyle = "rgba(255,80,50,.55)"; ctx.fillRect(px- (e.boss?tile*0.35:0), py-(e.boss?tile*0.35:0), e.boss?tile*1.7:tile, e.boss?tile*1.7:tile); _a11yProbe.flashDrawn = true; } e.flash = Math.max(0, e.flash-0.08); }
    // MC-066 (Addendum Group A): danger tiles. While a boss telegraph
    // is set, tint exactly the tiles the special would strike, from the
    // SAME geometry combat.js uses (bossDangerTiles, bosses.js — the one
    // shared source of truth; never a parallel computation). The old
    // render drew only the pulsing ring below, so the strike zone itself
    // was invisible. Drawn under the boss sprite (drawn next) and the
    // hero, over the floor tiles. Static translucent red, not flashing,
    // so it reads with reduced-motion / flashing off; colorblind mode
    // adds a "!" marker per tile (see _drawA11yMarker "danger").
    if(e.boss && e.telegraph && typeof bossDangerTiles === "function"){
      var _danger = bossDangerTiles(e);
      ctx.fillStyle = "rgba(255,60,40,0.32)";
      for(var _di=0;_di<_danger.length;_di++){
        ctx.fillRect(offX + _danger[_di].x*tile, offY + _danger[_di].y*tile, tile, tile);
      }
      if(a11y.colorblind){
        for(var _dj=0;_dj<_danger.length;_dj++){
          _drawA11yMarker(ctx, "danger", offX + _danger[_dj].x*tile, offY + _danger[_dj].y*tile);
        }
      }
    }
    // Phase 5: boss sprites are "boss-<type>" when the engine has one
    // (duchess/matriarch/sporemother/sovereign); the Bone King has no
    // boss sprite, so he uses "enemy-king" at boss size. The sprite is
    // centred on the tile, as the old glyph was.
    var eid = (spritesOn && e.boss && spriteExists("boss-" + e.type)) ? ("boss-" + e.type) : ("enemy-" + e.type);
    if(spritesOn) drawSprite(ctx, eid, px+tile/2-size/2, py+tile/2-size/2, size);
    else { ctx.fillStyle = e.color || "#e8e4cf"; ctx.fillRect(px+tile/2-size/2, py+tile/2-size/2, size, size); }
    if(e.elite){
      if(spritesOn) drawSprite(ctx, "fx-elite-star", px+tile/2-tile*0.25, py-tile*0.35-tile*0.25, tile*0.5);
      else { ctx.fillStyle = "#e9c46a"; ctx.fillRect(px+tile/2-tile*0.1, py-tile*0.35-tile*0.1, tile*0.2, tile*0.2); }
    }
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    if(e.boss && e.telegraph){
      // Telegraph cue (G09): a pulsing red ring and "!" above the boss, so
      // the incoming special reads on the board as well as in the log.
      // (MC-066: the danger tiles themselves are tinted above.)
      var pulse = 0.55 + 0.45*Math.sin(now/120);
      ctx.strokeStyle = "rgba(255,60,40," + pulse + ")";
      ctx.lineWidth = 3;
      ctx.strokeRect(px - tile*0.2, py - tile*0.2, tile*1.4, tile*1.4);
      ctx.font = "bold " + Math.max(10, Math.floor(tile*0.5)) + "px Georgia,serif";
      ctx.fillStyle = "#ff5040";
      ctx.fillText("!", px+tile/2, py - tile*0.35);
    }
    // HP bar + number
    var bw = e.boss ? tile*1.6 : tile-4, bx = px+tile/2-bw/2, by = py-7;
    ctx.fillStyle = "#1a0d08"; ctx.fillRect(bx, by, bw, 5);
    ctx.fillStyle = e.boss ? "#e9c46a" : "#e4572e"; ctx.fillRect(bx, by, bw*Math.max(0,e.hp/e.maxhp), 5);
    ctx.font = "bold " + Math.max(9, Math.floor(tile*0.34)) + "px Georgia,serif";
    ctx.fillStyle = "#fff"; ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 3;
    // MC-067 (Addendum Group A): the label carries THIS boss's own name
    // (e.name — "The Bone King" / "The Drowned Duchess" / "The Ember
    // Matriarch" / "The Spore Mother" / "The Crypt Sovereign"), upper-
    // cased like the old hard-coded text. The old code wrote " BONE KING"
    // for every boss.
    var label = e.hp + (e.boss ? " " + (e.name || "BONE KING").toUpperCase() : "");
    ctx.strokeText(label, px+tile/2, by-6); ctx.fillText(label, px+tile/2, by-6);
  });

  // Hero — torch-bearing knight
  var hx = offX + player.x*tile, hy = offY + player.y*tile;
  if(player.flash > 0){ if(a11y.flashing){ ctx.fillStyle = "rgba(255,80,50,.5)"; ctx.fillRect(hx,hy,tile,tile); _a11yProbe.flashDrawn = true; } player.flash = Math.max(0, player.flash-0.08); }
  // Phase 5: the hero sprite follows the selected class (player-knight /
  // player-rogue / player-acolyte / player-ranger); an unknown class
  // falls back to the knight sprite. The torch is its own animated
  // sprite (t: now) at the old flame offset, same size as the old glyph.
  var heroSize = tile*0.95;
  var hid = "player-" + ((typeof selectedClassId === "string" && selectedClassId) || "knight");
  if(spritesOn){
    if(!spriteExists(hid)) hid = "player-knight";
    drawSprite(ctx, hid, hx+tile/2-heroSize/2, hy+tile/2-heroSize/2, heroSize);
    drawSprite(ctx, "prop-torch", hx+tile*0.82-tile*0.25, hy+tile*0.16-tile*0.25, tile*0.5, {t: now});
  } else {
    ctx.fillStyle = "#e9c46a";
    ctx.fillRect(hx+tile/2-heroSize/2, hy+tile/2-heroSize/2, heroSize, heroSize);
    ctx.fillStyle = "#ff9f43";
    ctx.fillRect(hx+tile*0.82-tile*0.25, hy+tile*0.16-tile*0.25, tile*0.5, tile*0.5);
  }
  // hero HP number
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "bold " + Math.max(9, Math.floor(tile*0.34)) + "px Georgia,serif";
  ctx.fillStyle = "#bff0bf"; ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 3;
  ctx.strokeText(player.hp+"", hx+tile/2, hy-6); ctx.fillText(player.hp+"", hx+tile/2, hy-6);

  // Stairs label, drawn after entities so an enemy standing on the stairs
  // can never cover it (Phase 5 WS-6 F6). The sprite itself is drawn with
  // the tiles above; only the text moves here.
  if(stairs){
    var lx = offX + stairs.x*tile, ly = offY + stairs.y*tile;
    ctx.font = "bold " + Math.max(9, tile*0.32) + "px Georgia,serif"; ctx.fillStyle = "#e9c46a";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("DOWN", lx+tile/2, ly+tile-5);
  }

  /* Torch light: darkness with a flickering hole around the hero.
   * Phase 7 WS-4: the darkness alpha is settings.a11y.darkness
   * (default 0.6 = today's literal 0.60). */
  lctx.clearRect(0,0,w,h);
  var torchAlpha = a11y.darkness;
  lctx.fillStyle = "rgba(4,5,2," + torchAlpha + ")"; lctx.fillRect(0,0,w,h);
  _a11yProbe.torchAlpha = torchAlpha;
  lctx.globalCompositeOperation = "destination-out";
  var cxp = hx+tile/2, cyp = hy+tile/2;
  var radius = tile*(6 + flick*0.35);
  var grad = lctx.createRadialGradient(cxp,cyp,tile*0.6, cxp,cyp,radius);
  grad.addColorStop(0,"rgba(0,0,0,1)"); grad.addColorStop(0.65,"rgba(0,0,0,0.92)"); grad.addColorStop(1,"rgba(0,0,0,0)");
  lctx.fillStyle = grad;
  lctx.beginPath(); lctx.arc(cxp,cyp,radius,0,Math.PI*2); lctx.fill();
  // small glows on the stairs so the goal is always findable
  if(stairs){
    var sg = lctx.createRadialGradient(offX+stairs.x*tile+tile/2, offY+stairs.y*tile+tile/2, 2, offX+stairs.x*tile+tile/2, offY+stairs.y*tile+tile/2, tile*1.1);
    sg.addColorStop(0,"rgba(0,0,0,0.85)"); sg.addColorStop(1,"rgba(0,0,0,0)");
    lctx.fillStyle = sg;
    lctx.beginPath(); lctx.arc(offX+stairs.x*tile+tile/2, offY+stairs.y*tile+tile/2, tile*1.1, 0, Math.PI*2); lctx.fill();
  }
  lctx.globalCompositeOperation = "source-over";
  ctx.drawImage(light, 0, 0, w, h);
  // warm tint near the torch
  var warm = ctx.createRadialGradient(cxp,cyp,4, cxp,cyp,radius*0.8);
  warm.addColorStop(0,_hexA(torchCol, 0.14)); warm.addColorStop(1,_hexA(torchCol, 0));
  ctx.fillStyle = warm; ctx.fillRect(0,0,w,h);

  // Floating damage numbers (drawn above the dark so they always read).
  // G12: decay by elapsed real time (1s lifetime), not per frame — at
  // 120Hz the old fixed 0.016/frame faded twice as fast as at 60Hz.
  floats = floats.filter(function(f){ return f.life > 0; });
  // Phase 7 WS-1 (F5): floats spawned on the same tile in the same
  // frame used to draw exactly on top of each other. Cap how many may
  // coexist on one tile — the oldest expire early instead of stacking —
  // and spread the survivors across the tile in lanes (lane = index
  // among the same-tile live floats). Lifetime, colours and the G12
  // real-time decay are unchanged.
  var MAX_FLOATS_PER_TILE = 4;
  var _floatsByTile = {};
  floats.forEach(function(f){
    var k = f.x + "," + f.y;
    (_floatsByTile[k] = _floatsByTile[k] || []).push(f);
  });
  Object.keys(_floatsByTile).forEach(function(k){
    var list = _floatsByTile[k], i;
    for(i = 0; i < list.length - MAX_FLOATS_PER_TILE; i++) list[i].life = 0;
  });
  floats = floats.filter(function(f){ return f.life > 0; });
  _floatsByTile = {};
  floats.forEach(function(f){
    var k = f.x + "," + f.y;
    (_floatsByTile[k] = _floatsByTile[k] || []).push(f);
  });
  // Phase 7 WS-4: reducedMotion kills the float rise (fade only) —
  // the rise factor is 0 instead of today's 1.1.
  var floatRise = a11y.reducedMotion ? 0 : 1.1;
  _a11yProbe.floatRise = floatRise;
  floats.forEach(function(f){
    f.life -= dtMs / 1000;
    var _list = _floatsByTile[f.x + "," + f.y];
    var _lane = _list.indexOf(f);
    var _spread = (_lane - (_list.length - 1) / 2) * tile * 0.22;
    var px2 = offX + f.x*tile + tile/2 + _spread, py2 = offY + f.y*tile - (1-f.life)*tile*floatRise;
    _a11yProbe.floatY = py2;
    ctx.font = "bold " + Math.max(12, Math.floor(tile*0.5)) + "px Georgia,serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.globalAlpha = Math.max(0, f.life);
    ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.lineWidth = 4;
    ctx.strokeText(f.text, px2, py2); ctx.fillStyle = f.color; ctx.fillText(f.text, px2, py2);
    ctx.globalAlpha = 1;
  });
}

/* src/presentation/renderer.js
 *
 * Globals defined: canvas, ctx, light, lctx, canvasErrorShown, canvasErrorDismissed,
 *   canvasErrorEl, canvasErrorDetailEl, canvasRetryBtn, canvasContinueBtn,
 *   showCanvasError, hideCanvasError, retryCanvas, continueWithoutGraphics,
 *   onCanvasContextLost, tile, offX, offY, lastDrawNow, resize, draw
 * Globals used: MIN_TILE, COLS, ROWS, TILE_WALL, grid, stairs, player, enemies,
 *   items, floats, gameState, logMsg, pollGamepad, requestAnimationFrame, document, window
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
  logMsg("⚠️ The game board can't be drawn (" + label + " unavailable) — the game continues by log and HUD.");
}
function hideCanvasError(){
  canvasErrorShown = false;
  if(canvasErrorEl) canvasErrorEl.classList.add("hidden");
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
  var flick = Math.sin(now/90)*0.5 + Math.sin(now/37)*0.3 + Math.random()*0.25;

  // Tiles — mossy stone
  for(var y=0;y<ROWS;y++) for(var x=0;x<COLS;x++){
    var px = offX + x*tile, py = offY + y*tile;
    if(grid[y][x] === TILE_WALL){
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

  // Stairs
  if(stairs){
    var sx = offX + stairs.x*tile, sy = offY + stairs.y*tile;
    ctx.fillStyle = "#2c2f28"; ctx.fillRect(sx+2,sy+2,tile-4,tile-4);
    ctx.font = Math.floor(tile*0.85) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("🪜", sx+tile/2, sy+tile/2+1);
    ctx.font = "bold " + Math.max(9, tile*0.32) + "px Georgia,serif"; ctx.fillStyle = "#e9c46a";
    ctx.fillText("DOWN", sx+tile/2, sy+tile-5);
  }

  // Items
  items.forEach(function(it){
    var px = offX + it.x*tile, py = offY + it.y*tile;
    ctx.font = Math.floor(tile*0.72) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    var glyph = it.kind==="gold" ? "🪙" : it.kind==="potion" ? "🧪" : it.kind==="consumable" ? (it.sub==="bomb" ? "💣" : it.sub==="bandage" ? "🩹" : "💨") : it.kind==="relic" ? "💎" : "🗡️";
    ctx.fillText(glyph, px+tile/2, py+tile/2);
  });

  // WS-5: triggered traps show their glyph (hidden until first trigger);
  // the merchant is drawn on his tile.
  if(typeof traps !== "undefined") traps.forEach(function(t){
    if(!t.triggered) return;
    var tx = offX + t.x*tile, ty = offY + t.y*tile;
    ctx.font = Math.floor(tile*0.72) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#c9a227";
    ctx.fillText(TRAP_GLYPH[t.kind] || "▲", tx+tile/2, ty+tile/2);
  });
  if(typeof merchant !== "undefined" && merchant){
    var mx = offX + merchant.x*tile, my = offY + merchant.y*tile;
    ctx.font = Math.floor(tile*0.95) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("🧑‍🌾", mx+tile/2, my+tile/2);
  }
  // WS-4 (Phase 4): fountains — a live fountain draws ⛲ so the player
  // can see the relief; a dry one draws nothing (it is spent).
  if(typeof fountains !== "undefined") fountains.forEach(function(fn){
    if(fn.used) return;
    var fx = offX + fn.x*tile, fy = offY + fn.y*tile;
    ctx.font = Math.floor(tile*0.85) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("⛲", fx+tile/2, fy+tile/2);
  });
  // Phase 4 coordinator (b): shrines — an unspent shrine draws ⛩️ so
  // the player can see it on the board before the adjacency log fires;
  // a spent shrine draws nothing. No logic change (WS-3 §6 follow-up).
  if(typeof shrines !== "undefined") shrines.forEach(function(sh){
    if(sh.spent) return;
    var sx = offX + sh.x*tile, sy = offY + sh.y*tile;
    ctx.font = Math.floor(tile*0.85) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("⛩️", sx+tile/2, sy+tile/2);
  });

  // Enemies (with HP number + bar)
  enemies.forEach(function(e){
    var px = offX + e.x*tile, py = offY + e.y*tile;
    var size = e.boss ? tile*1.7 : tile*0.95;
    if(e.flash > 0){ ctx.fillStyle = "rgba(255,80,50,.55)"; ctx.fillRect(px- (e.boss?tile*0.35:0), py-(e.boss?tile*0.35:0), e.boss?tile*1.7:tile, e.boss?tile*1.7:tile); e.flash = Math.max(0, e.flash-0.08); }
    ctx.font = Math.floor(size) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(e.glyph, px+tile/2, py+tile/2);
    if(e.elite){
      ctx.font = "bold " + Math.max(10, Math.floor(tile*0.5)) + "px Georgia,serif";
      ctx.fillStyle = "#e9c46a";
      ctx.fillText("★", px+tile/2, py - tile*0.35);
    }
    if(e.boss && e.telegraph){
      // Telegraph cue (G09): a pulsing red ring and "!" above the king, so
      // the incoming BONE SHATTER reads on the board as well as in the log.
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
    var label = e.hp + (e.boss ? " BONE KING" : "");
    ctx.strokeText(label, px+tile/2, by-6); ctx.fillText(label, px+tile/2, by-6);
  });

  // Hero — torch-bearing knight
  var hx = offX + player.x*tile, hy = offY + player.y*tile;
  if(player.flash > 0){ ctx.fillStyle = "rgba(255,80,50,.5)"; ctx.fillRect(hx,hy,tile,tile); player.flash = Math.max(0, player.flash-0.08); }
  ctx.font = Math.floor(tile*0.95) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("🛡️", hx+tile/2, hy+tile/2);
  ctx.font = Math.floor(tile*0.5) + "px serif";
  ctx.fillText("🔥", hx+tile*0.82, hy+tile*0.16); // the torch
  // hero HP number
  ctx.font = "bold " + Math.max(9, Math.floor(tile*0.34)) + "px Georgia,serif";
  ctx.fillStyle = "#bff0bf"; ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 3;
  ctx.strokeText(player.hp+"", hx+tile/2, hy-6); ctx.fillText(player.hp+"", hx+tile/2, hy-6);

  /* Torch light: darkness with a flickering hole around the hero */
  lctx.clearRect(0,0,w,h);
  lctx.fillStyle = "rgba(4,5,2,0.70)"; lctx.fillRect(0,0,w,h);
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
  floats.forEach(function(f){
    f.life -= dtMs / 1000;
    var px2 = offX + f.x*tile + tile/2, py2 = offY + f.y*tile - (1-f.life)*tile*1.1;
    ctx.font = "bold " + Math.max(12, Math.floor(tile*0.5)) + "px Georgia,serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.globalAlpha = Math.max(0, f.life);
    ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.lineWidth = 4;
    ctx.strokeText(f.text, px2, py2); ctx.fillStyle = f.color; ctx.fillText(f.text, px2, py2);
    ctx.globalAlpha = 1;
  });
}

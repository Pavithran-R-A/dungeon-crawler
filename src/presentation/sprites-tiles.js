/*
 * src/presentation/sprites-tiles.js
 *
 * The Mossy Crypt — Phase 5 (WS-2): dungeon tile + prop sprites.
 * Defines: (registers sprites only — no new globals besides the
 *   registration calls below)
 * Uses: SPRITES, registerSprite, hash2, hash01 (presentation/sprites.js),
 *   BIOMES (dungeon/biomes.js, when loaded — palette source of truth).
 * Load order: sprites.js, then this file. WS-5 registers both in
 *   src/load-order.json before the renderer.
 *
 * Every sprite draws ONLY vector path / fill / stroke calls inside a
 * 0..s box (see the contract in sprites.js). No text drawing, no
 * unseeded randomness, no document access. All per-tile variation is
 * keyed by o.seed through hash2/hash01, so the same tile always looks
 * the same. Every sprite is drawn to read at 10 px (MIN_TILE): bold
 * shapes, 2-3 colours plus a dark outline, no fine detail below ~1 px
 * at minimum size.
 *
 * Palettes: tilePaletteFor() reads the live biome palette from BIOMES
 * when it is loaded; TILE_PALETTES below is the verbatim fallback
 * (same hex values as src/dungeon/biomes.js) so the tiles stay correct
 * even if this file is loaded standalone in a harness.
 */
"use strict";

/* Verbatim copy of the biome palettes in src/dungeon/biomes.js. */
var TILE_PALETTES = {
  mossy:   { wall: "#454c40", wallAlt: "#3d4438", floor: "#585d50",
             floorAlt: "#52584c", accent: "#5a7247", torch: "#e9c46a" },
  flooded: { wall: "#2e3d46", wallAlt: "#28363f", floor: "#3a4d57",
             floorAlt: "#354750", accent: "#4a7a8c", torch: "#7fd4c0" },
  ember:   { wall: "#4a2c22", wallAlt: "#40261e", floor: "#5d3a2c",
             floorAlt: "#553527", accent: "#c65a2e", torch: "#ff9a3c" },
  fungal:  { wall: "#3d3a4d", wallAlt: "#353244", floor: "#4d4862",
             floorAlt: "#47425a", accent: "#9a7fd4", torch: "#c9a7ff" },
  bone:    { wall: "#4a463c", wallAlt: "#413d34", floor: "#5e594a",
             floorAlt: "#565145", accent: "#d8cfae", torch: "#f2e6b8" }
};

var TILE_BIOMES = ["mossy", "flooded", "ember", "fungal", "bone"];

/* Near-black shared outline: the same on every tile so the grid reads
   as one dungeon at any tile size. */
var TILE_OUTLINE = "#14161a";

function tilePaletteFor(shortId){
  if(typeof BIOMES !== "undefined" && BIOMES){
    for(var i = 0; i < BIOMES.length; i++){
      if(BIOMES[i].shortId === shortId) return BIOMES[i].palette;
    }
  }
  return TILE_PALETTES[shortId];
}

/* ---- Floor tile factory: base + deterministic speckles/cracks ---- */
function makeFloorTile(shortId){
  var p = tilePaletteFor(shortId);
  return function floorTile(ctx, s, o){
    var seed = o.seed;
    /* Base: floor vs floorAlt alternates deterministically per seed,
       so adjacent tiles never form a flat slab. */
    ctx.fillStyle = (hash2(seed, 1) % 2 === 0) ? p.floor : p.floorAlt;
    ctx.fillRect(0, 0, s, s);
    /* Moss / speckle dots: 4 accent dots, positions and sizes from
       the seed. Big enough to read at 10 px, small enough to stay
       texture rather than clutter. */
    var i, px, py, r;
    ctx.fillStyle = p.accent;
    ctx.globalAlpha = 0.55;
    for(i = 0; i < 4; i++){
      px = 0.12 + 0.76 * hash01(seed, 10 + i);
      py = 0.12 + 0.76 * hash01(seed, 20 + i);
      r = (0.045 + 0.05 * hash01(seed, 30 + i)) * s;
      ctx.beginPath();
      ctx.arc(px * s, py * s, r, 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    /* Crack: one in three seeds gets a dark jagged crack (wall colour)
       across the tile; the kink points come from the seed. */
    if(hash2(seed, 40) % 3 === 0){
      ctx.strokeStyle = p.wall;
      ctx.lineWidth = 0.05 * s;
      ctx.beginPath();
      ctx.moveTo((0.1 + 0.25 * hash01(seed, 41)) * s, 0.05 * s);
      ctx.lineTo((0.35 + 0.3 * hash01(seed, 42)) * s, 0.5 * s);
      ctx.lineTo((0.6 + 0.3 * hash01(seed, 43)) * s, 0.95 * s);
      ctx.stroke();
    }
    /* Root / vein: one in four seeds gets a pale accent stroke. */
    if(hash2(seed, 50) % 4 === 0){
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 0.04 * s;
      ctx.beginPath();
      ctx.moveTo(0.05 * s, (0.2 + 0.5 * hash01(seed, 51)) * s);
      ctx.quadraticCurveTo(0.5 * s, (0.1 + 0.7 * hash01(seed, 52)) * s,
        0.95 * s, (0.25 + 0.5 * hash01(seed, 53)) * s);
      ctx.stroke();
    }
    /* Thin dark edge so the tile grid stays legible at small sizes. */
    ctx.strokeStyle = p.wall;
    ctx.lineWidth = 0.06 * s;
    ctx.strokeRect(0.03 * s, 0.03 * s, 0.94 * s, 0.94 * s);
  };
}

/* ---- Wall tile factory: stone blocks + mortar + moss ---- */
function makeWallTile(shortId){
  var p = tilePaletteFor(shortId);
  return function wallTile(ctx, s, o){
    var seed = o.seed;
    /* Base: wall colour, deliberately darker than the floor so walls
       read as solid and floors as walkable at a glance. */
    ctx.fillStyle = p.wall;
    ctx.fillRect(0, 0, s, s);
    /* Light catching the top edge of the block course. */
    ctx.fillStyle = p.floor;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(0, 0, s, 0.1 * s);
    ctx.globalAlpha = 1;
    /* Mortar lines: two horizontal courses plus staggered vertical
       joints, in the darker wallAlt. */
    ctx.strokeStyle = p.wallAlt;
    ctx.lineWidth = 0.07 * s;
    ctx.beginPath();
    ctx.moveTo(0, 0.36 * s); ctx.lineTo(s, 0.36 * s);
    ctx.moveTo(0, 0.70 * s); ctx.lineTo(s, 0.70 * s);
    ctx.moveTo(0.52 * s, 0); ctx.lineTo(0.52 * s, 0.36 * s);
    ctx.moveTo(0.24 * s, 0.36 * s); ctx.lineTo(0.24 * s, 0.70 * s);
    ctx.moveTo(0.78 * s, 0.36 * s); ctx.lineTo(0.78 * s, 0.70 * s);
    ctx.moveTo(0.48 * s, 0.70 * s); ctx.lineTo(0.48 * s, s);
    ctx.stroke();
    /* Moss patches: 2 accent blobs, positions from the seed. */
    var i, px, py, r;
    ctx.fillStyle = p.accent;
    ctx.globalAlpha = 0.6;
    for(i = 0; i < 2; i++){
      px = 0.15 + 0.7 * hash01(seed, 60 + i);
      py = 0.12 + 0.7 * hash01(seed, 70 + i);
      r = (0.09 + 0.06 * hash01(seed, 80 + i)) * s;
      ctx.beginPath();
      ctx.arc(px * s, py * s, r, 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    /* High-contrast dark outline: walls must never blur into floors. */
    ctx.strokeStyle = TILE_OUTLINE;
    ctx.lineWidth = 0.08 * s;
    ctx.strokeRect(0.04 * s, 0.04 * s, 0.92 * s, 0.92 * s);
  };
}

/* ---- Stairs down: dark pit, three descending stone steps, and a
   warm gold chevron + glow so the exit is findable at 10 px. The
   stairs look the same in every biome (stone is stone); the glow uses
   the Mossy Crypt torch gold. ---- */
function drawStairs(ctx, s, o){
  /* Dark opening. */
  ctx.fillStyle = "#1c1d1f";
  ctx.fillRect(0.06 * s, 0.06 * s, 0.88 * s, 0.88 * s);
  /* Three steps, each lower step narrower and lighter, descending
     into the dark. */
  ctx.fillStyle = "#454843";
  ctx.fillRect(0.12 * s, 0.30 * s, 0.76 * s, 0.16 * s);
  ctx.fillStyle = "#5d615a";
  ctx.fillRect(0.20 * s, 0.48 * s, 0.60 * s, 0.16 * s);
  ctx.fillStyle = "#74786f";
  ctx.fillRect(0.28 * s, 0.66 * s, 0.44 * s, 0.16 * s);
  /* Warm glow behind the marker chevron. */
  ctx.fillStyle = "#e9c46a";
  ctx.globalAlpha = 0.3;
  ctx.beginPath();
  ctx.arc(0.5 * s, 0.16 * s, 0.17 * s, 0, 6.2832);
  ctx.fill();
  ctx.globalAlpha = 1;
  /* Downward chevron: the "go down here" marker. */
  ctx.fillStyle = "#e9c46a";
  ctx.beginPath();
  ctx.moveTo(0.36 * s, 0.08 * s);
  ctx.lineTo(0.64 * s, 0.08 * s);
  ctx.lineTo(0.5 * s, 0.24 * s);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = TILE_OUTLINE;
  ctx.lineWidth = 0.08 * s;
  ctx.strokeRect(0.04 * s, 0.04 * s, 0.92 * s, 0.92 * s);
}

/* ---- Wall torch: iron bracket + animated flame. The flame height
   and sway come from o.t through sin only, so the animation is
   deterministic for a given timestamp and identical on every run. ---- */
function drawTorch(ctx, s, o){
  var t = o.t;
  var sway = 0.02 * Math.sin(t / 170);
  var ph = (0.30 + 0.07 * Math.sin(t / 240)) * s; /* flame height */
  var cx = (0.5 + sway) * s;
  var baseY = 0.62 * s;
  /* Warm halo. */
  ctx.fillStyle = "#ff9a3c";
  ctx.globalAlpha = 0.18;
  ctx.beginPath();
  ctx.arc(cx, 0.42 * s, 0.42 * s, 0, 6.2832);
  ctx.fill();
  ctx.globalAlpha = 1;
  /* Iron bracket: wall mount, arm and cup. */
  ctx.fillStyle = "#2a2c2e";
  ctx.fillRect(0.44 * s, 0.62 * s, 0.12 * s, 0.30 * s);
  ctx.fillRect(0.38 * s, 0.58 * s, 0.24 * s, 0.08 * s);
  ctx.fillStyle = "#3a3d3f";
  ctx.fillRect(0.40 * s, 0.52 * s, 0.20 * s, 0.10 * s);
  /* Outer flame: teardrop, tip at baseY - ph. */
  ctx.fillStyle = "#ff9a3c";
  ctx.beginPath();
  ctx.moveTo(cx, baseY - ph);
  ctx.bezierCurveTo(cx + 0.22 * s, baseY - ph + ph * 0.45,
    cx + 0.18 * s, baseY - 0.14 * s, cx, baseY);
  ctx.bezierCurveTo(cx - 0.18 * s, baseY - 0.14 * s,
    cx - 0.22 * s, baseY - ph + ph * 0.45, cx, baseY - ph);
  ctx.fill();
  /* Inner flame: smaller, paler, same sway. */
  var ph2 = ph * 0.55;
  var baseY2 = 0.60 * s;
  ctx.fillStyle = "#ffd97a";
  ctx.beginPath();
  ctx.moveTo(cx, baseY2 - ph2);
  ctx.bezierCurveTo(cx + 0.13 * s, baseY2 - ph2 + ph2 * 0.45,
    cx + 0.11 * s, baseY2 - 0.08 * s, cx, baseY2);
  ctx.bezierCurveTo(cx - 0.11 * s, baseY2 - 0.08 * s,
    cx - 0.13 * s, baseY2 - ph2 + ph2 * 0.45, cx, baseY2 - ph2);
  ctx.fill();
}

/* ---- Registration: 5 biomes x floor/wall, plus the two props. ---- */
(function registerTileSprites(){
  var i, b;
  for(i = 0; i < TILE_BIOMES.length; i++){
    b = TILE_BIOMES[i];
    registerSprite("tile-floor-" + b, makeFloorTile(b));
    registerSprite("tile-wall-" + b, makeWallTile(b));
  }
  registerSprite("prop-stairs", drawStairs);
  registerSprite("prop-torch", drawTorch);
})();

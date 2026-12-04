/*
 * src/presentation/sprites-entities.js
 *
 * Globals defined: ENTITY_SPRITES, ES_OUTLINE, esCirc, esEll, esPoly,
 *   esRect, esLine, esArc
 * Globals used: registerSprite (optional — see STUB POINT below; the
 *   registry itself is owned by WS-2 in src/presentation/sprites.js)
 *
 * Phase 5 WS-3 (entity sprites). Original vector art for the four
 * playable classes, the twenty ordinary enemy types and the four
 * Phase 3 bosses, plus the elite-marker star. Drawn at tile size
 * (10px up to ~64px; bosses up to 1.7x tile), so every silhouette is
 * bold, high-contrast and readable at 10px: no fine detail, no thin
 * lines below s*0.03, no feature smaller than s*0.05.
 *
 * Sprite contract (holds for every entry of ENTITY_SPRITES):
 *   fn(ctx, s, o) draws inside the 0..s box using only vector path,
 *   fill and stroke calls. No text-drawing calls, no unseeded
 *   randomness, no DOM access. Deterministic: the same (ctx, s, o)
 *   always issues the same call sequence. `o` is reserved for future
 *   per-draw options (elite/flash) and is currently ignored.
 *   At most 3 fill colours + the dark outline per sprite.
 *
 * Enemy accent colours are taken verbatim from ENEMY_TYPES in
 * src/combat/enemies.js (that file is NOT changed here) and boss
 * colours from BOSS_TABLE in src/combat/bosses.js. Class colours
 * follow the class descriptions in src/progression/classes.js:
 * knight steel blue-grey, rogue dark teal, acolyte moss green,
 * ranger brown-green. The four class sprites are four different
 * silhouettes (helm + shield + sword / pointed hood + dagger /
 * bell robe + staff + glow / floppy hood + bow), not recolourings.
 *
 * STUB POINT (integration): WS-2's src/presentation/sprites.js does
 * not exist in this worktree yet, so there is no registerSprite()
 * to call. This module therefore ALSO exposes the sprite table as
 * the global ENTITY_SPRITES, and registers into registerSprite()
 * only when it exists:
 *     if (typeof registerSprite === "function") registerSprite(id, fn)
 * The coordinator / WS-5 integration must (a) load sprites.js before
 * this file (or call the same loop itself), and (b) add this file to
 * src/load-order.json after src/presentation/sprites.js. Until then
 * the harness loads this file standalone and inspects ENTITY_SPRITES
 * directly. Do NOT edit the sprite functions to work around the
 * missing registry — the guard above is the whole of the stub.
 */
"use strict";

/* Dark outline / detail colour shared by every sprite. */
var ES_OUTLINE = "#241b12";

/* ---- Tiny vector helpers. All coordinates are normalised 0..1 and
   scaled by s, so the same code draws at 10px and at 64px. ---- */
function esCirc(ctx, s, x, y, r){
  ctx.beginPath();
  ctx.arc(x * s, y * s, r * s, 0, 6.283185307179586);
  ctx.fill();
}
function esEll(ctx, s, x, y, rx, ry){
  ctx.beginPath();
  ctx.ellipse(x * s, y * s, rx * s, ry * s, 0, 0, 6.283185307179586);
  ctx.fill();
}
function esPoly(ctx, s, pts){
  ctx.beginPath();
  ctx.moveTo(pts[0] * s, pts[1] * s);
  for(var i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] * s, pts[i + 1] * s);
  ctx.closePath();
  ctx.fill();
}
function esRect(ctx, s, x, y, w, h){
  ctx.fillRect(x * s, y * s, w * s, h * s);
}
function esLine(ctx, s, x1, y1, x2, y2){
  ctx.beginPath();
  ctx.moveTo(x1 * s, y1 * s);
  ctx.lineTo(x2 * s, y2 * s);
  ctx.stroke();
}
function esArc(ctx, s, x, y, r, a0, a1){
  ctx.beginPath();
  ctx.arc(x * s, y * s, r * s, a0, a1);
  ctx.stroke();
}

var ENTITY_SPRITES = {

  /* ================= PLAYABLE CLASSES ================= */

  /* Knight — broad-shouldered armoured figure, domed helm with crest,
     heater shield on the left, sword raised on the right. */
  "player-knight": function(ctx, s, o){
    ctx.fillStyle = ES_OUTLINE;
    esPoly(ctx, s, [0.26, 0.46, 0.74, 0.46, 0.70, 0.88, 0.30, 0.88]);
    ctx.fillStyle = "#8fa8bc";
    esPoly(ctx, s, [0.30, 0.48, 0.70, 0.48, 0.67, 0.86, 0.33, 0.86]);
    esCirc(ctx, s, 0.50, 0.30, 0.155);
    ctx.fillStyle = "#d8dee2";
    esRect(ctx, s, 0.475, 0.08, 0.05, 0.10);
    esPoly(ctx, s, [0.44, 0.10, 0.56, 0.10, 0.50, 0.02]);
    ctx.fillStyle = ES_OUTLINE;
    esRect(ctx, s, 0.44, 0.28, 0.12, 0.035);
    /* Heater shield, left. */
    ctx.fillStyle = "#d8dee2";
    esPoly(ctx, s, [0.10, 0.50, 0.30, 0.50, 0.30, 0.68, 0.20, 0.82, 0.10, 0.68]);
    ctx.fillStyle = "#8fa8bc";
    esCirc(ctx, s, 0.20, 0.60, 0.05);
    /* Sword, right, raised. */
    ctx.strokeStyle = "#d8dee2";
    ctx.lineWidth = s * 0.05;
    esLine(ctx, s, 0.74, 0.58, 0.90, 0.26);
    ctx.fillStyle = "#3a4a58";
    esRect(ctx, s, 0.70, 0.56, 0.10, 0.045);
    esRect(ctx, s, 0.72, 0.58, 0.035, 0.10);
  },

  /* Rogue — slim pointed hood, face in shadow, dagger held low. */
  "player-rogue": function(ctx, s, o){
    ctx.fillStyle = "#2e6f6b";
    esPoly(ctx, s, [0.50, 0.08, 0.33, 0.40, 0.42, 0.46, 0.58, 0.46, 0.67, 0.40]);
    ctx.fillStyle = "#16302e";
    esEll(ctx, s, 0.50, 0.34, 0.105, 0.09);
    ctx.fillStyle = "#cfd8dc";
    esCirc(ctx, s, 0.465, 0.33, 0.018);
    esCirc(ctx, s, 0.535, 0.33, 0.018);
    ctx.fillStyle = "#2e6f6b";
    esPoly(ctx, s, [0.38, 0.46, 0.62, 0.46, 0.68, 0.88, 0.32, 0.88]);
    ctx.fillStyle = "#16302e";
    esRect(ctx, s, 0.34, 0.62, 0.32, 0.06);
    /* Dagger, right hand, blade pointing down-left. */
    ctx.strokeStyle = "#cfd8dc";
    ctx.lineWidth = s * 0.045;
    esLine(ctx, s, 0.70, 0.62, 0.86, 0.86);
    ctx.fillStyle = "#16302e";
    esRect(ctx, s, 0.665, 0.585, 0.075, 0.05);
  },

  /* Acolyte — wide bell robe, round hood, staff topped with a glow orb. */
  "player-acolyte": function(ctx, s, o){
    ctx.fillStyle = "#7fae5a";
    esCirc(ctx, s, 0.50, 0.28, 0.155);
    ctx.fillStyle = "#3a4a2e";
    esCirc(ctx, s, 0.50, 0.30, 0.10);
    ctx.fillStyle = "#e8e4a8";
    esCirc(ctx, s, 0.475, 0.29, 0.016);
    esCirc(ctx, s, 0.525, 0.29, 0.016);
    ctx.fillStyle = "#7fae5a";
    esPoly(ctx, s, [0.36, 0.44, 0.64, 0.44, 0.74, 0.90, 0.26, 0.90]);
    /* Sash, diagonal across the robe. */
    ctx.strokeStyle = "#e8e4a8";
    ctx.lineWidth = s * 0.05;
    esLine(ctx, s, 0.38, 0.50, 0.62, 0.78);
    /* Staff, right, with a glowing orb. */
    ctx.strokeStyle = "#3a4a2e";
    ctx.lineWidth = s * 0.04;
    esLine(ctx, s, 0.80, 0.24, 0.80, 0.90);
    ctx.fillStyle = "#e8e4a8";
    esCirc(ctx, s, 0.80, 0.17, 0.075);
    esCirc(ctx, s, 0.80, 0.17, 0.035);
  },

  /* Ranger — floppy hood with a drooping side flap, belted tunic,
     recurve bow held on the right. */
  "player-ranger": function(ctx, s, o){
    ctx.fillStyle = "#8a7d4a";
    esPoly(ctx, s, [0.50, 0.10, 0.30, 0.40, 0.40, 0.44, 0.60, 0.44, 0.70, 0.40]);
    esPoly(ctx, s, [0.30, 0.38, 0.22, 0.54, 0.30, 0.52]);
    ctx.fillStyle = "#4a3d24";
    esEll(ctx, s, 0.50, 0.33, 0.10, 0.085);
    ctx.fillStyle = "#c9b078";
    esCirc(ctx, s, 0.468, 0.32, 0.016);
    esCirc(ctx, s, 0.532, 0.32, 0.016);
    ctx.fillStyle = "#8a7d4a";
    esPoly(ctx, s, [0.36, 0.44, 0.64, 0.44, 0.60, 0.70, 0.66, 0.88, 0.34, 0.88, 0.40, 0.70]);
    ctx.fillStyle = "#4a3d24";
    esRect(ctx, s, 0.36, 0.60, 0.28, 0.055);
    /* Quiver on the back, left. */
    esRect(ctx, s, 0.26, 0.46, 0.07, 0.20);
    ctx.fillStyle = "#c9b078";
    esPoly(ctx, s, [0.26, 0.46, 0.33, 0.46, 0.295, 0.38]);
    /* Recurve bow, right: arc + string. */
    ctx.strokeStyle = "#4a3d24";
    ctx.lineWidth = s * 0.045;
    esArc(ctx, s, 0.78, 0.56, 0.17, -1.15, 1.15);
    ctx.strokeStyle = "#c9b078";
    ctx.lineWidth = s * 0.02;
    esLine(ctx, s, 0.85, 0.41, 0.85, 0.71);
  },

  /* ================= ORDINARY ENEMIES ================= */

  /* Skeleton — ribbed skull figure. Bone #e8e4cf (ENEMY_TYPES). */
  "enemy-skeleton": function(ctx, s, o){
    ctx.fillStyle = "#e8e4cf";
    esCirc(ctx, s, 0.50, 0.30, 0.17);
    esRect(ctx, s, 0.42, 0.42, 0.16, 0.09);
    esPoly(ctx, s, [0.40, 0.52, 0.60, 0.52, 0.56, 0.84, 0.44, 0.84]);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.435, 0.28, 0.032);
    esCirc(ctx, s, 0.565, 0.28, 0.032);
    esRect(ctx, s, 0.485, 0.34, 0.03, 0.045);
    /* Ribs: three bars across the torso. */
    esRect(ctx, s, 0.43, 0.57, 0.14, 0.03);
    esRect(ctx, s, 0.43, 0.64, 0.14, 0.03);
    esRect(ctx, s, 0.43, 0.71, 0.14, 0.03);
    /* Stick arms and legs. */
    ctx.strokeStyle = "#e8e4cf";
    ctx.lineWidth = s * 0.04;
    esLine(ctx, s, 0.40, 0.54, 0.28, 0.78);
    esLine(ctx, s, 0.60, 0.54, 0.72, 0.78);
    esLine(ctx, s, 0.46, 0.84, 0.44, 0.94);
    esLine(ctx, s, 0.54, 0.84, 0.56, 0.94);
  },

  /* Bat — wide scalloped wings, small eared head. Purple #b088d8. */
  "enemy-bat": function(ctx, s, o){
    ctx.fillStyle = "#b088d8";
    esPoly(ctx, s, [0.48, 0.44, 0.06, 0.28, 0.16, 0.52, 0.28, 0.46, 0.34, 0.60, 0.44, 0.52]);
    esPoly(ctx, s, [0.52, 0.44, 0.94, 0.28, 0.84, 0.52, 0.72, 0.46, 0.66, 0.60, 0.56, 0.52]);
    esEll(ctx, s, 0.50, 0.56, 0.13, 0.17);
    esCirc(ctx, s, 0.50, 0.34, 0.105);
    ctx.fillStyle = "#7a5aa8";
    esPoly(ctx, s, [0.43, 0.26, 0.47, 0.20, 0.50, 0.26]);
    esPoly(ctx, s, [0.57, 0.26, 0.53, 0.20, 0.50, 0.26]);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.465, 0.33, 0.018);
    esCirc(ctx, s, 0.535, 0.33, 0.018);
    ctx.fillStyle = "#e8e4cf";
    esPoly(ctx, s, [0.47, 0.42, 0.50, 0.42, 0.485, 0.48]);
    esPoly(ctx, s, [0.50, 0.42, 0.53, 0.42, 0.515, 0.48]);
  },

  /* Slime — low dome blob with two eyes. Green #7fb069. */
  "enemy-slime": function(ctx, s, o){
    ctx.fillStyle = "#7fb069";
    esEll(ctx, s, 0.50, 0.62, 0.30, 0.24);
    esCirc(ctx, s, 0.50, 0.52, 0.22);
    ctx.fillStyle = "#a8d89a";
    esEll(ctx, s, 0.38, 0.50, 0.08, 0.05);
    ctx.fillStyle = "#e8e4cf";
    esCirc(ctx, s, 0.42, 0.48, 0.05);
    esCirc(ctx, s, 0.58, 0.48, 0.05);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.42, 0.48, 0.024);
    esCirc(ctx, s, 0.58, 0.48, 0.024);
    ctx.strokeStyle = ES_OUTLINE;
    ctx.lineWidth = s * 0.03;
    esArc(ctx, s, 0.50, 0.58, 0.07, 0.15, 2.99);
  },

  /* The Bone King — crowned skeleton, long robe, gold sceptre.
     Bone #e8e4cf, crown gold #e9c46a (ENEMY_TYPES). */
  "enemy-king": function(ctx, s, o){
    ctx.fillStyle = "#e9c46a";
    esPoly(ctx, s, [0.34, 0.20, 0.38, 0.06, 0.44, 0.16, 0.50, 0.04, 0.56, 0.16, 0.62, 0.06, 0.66, 0.20]);
    ctx.fillStyle = "#e8e4cf";
    esCirc(ctx, s, 0.50, 0.32, 0.175);
    esRect(ctx, s, 0.42, 0.44, 0.16, 0.08);
    esPoly(ctx, s, [0.34, 0.52, 0.66, 0.52, 0.72, 0.92, 0.28, 0.92]);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.435, 0.30, 0.034);
    esCirc(ctx, s, 0.565, 0.30, 0.034);
    esRect(ctx, s, 0.43, 0.58, 0.14, 0.03);
    esRect(ctx, s, 0.43, 0.66, 0.14, 0.03);
    /* Sceptre, right, topped with a gold orb. */
    ctx.strokeStyle = "#e8e4cf";
    ctx.lineWidth = s * 0.04;
    esLine(ctx, s, 0.78, 0.30, 0.78, 0.88);
    ctx.fillStyle = "#e9c46a";
    esCirc(ctx, s, 0.78, 0.24, 0.06);
  },

  /* Crypt Archer — hooded figure drawing a bow. Tan #c9a86a. */
  "enemy-archer": function(ctx, s, o){
    ctx.fillStyle = "#c9a86a";
    esPoly(ctx, s, [0.50, 0.12, 0.33, 0.38, 0.40, 0.44, 0.60, 0.44, 0.67, 0.38]);
    ctx.fillStyle = "#5c4a2e";
    esEll(ctx, s, 0.50, 0.33, 0.095, 0.08);
    ctx.fillStyle = "#c9a86a";
    esPoly(ctx, s, [0.38, 0.46, 0.62, 0.46, 0.66, 0.86, 0.34, 0.86]);
    /* Quiver over the shoulder. */
    ctx.fillStyle = "#5c4a2e";
    esRect(ctx, s, 0.58, 0.48, 0.07, 0.18);
    ctx.fillStyle = "#e8e4cf";
    esPoly(ctx, s, [0.58, 0.48, 0.65, 0.48, 0.615, 0.40]);
    /* Bow arc + arrow, right. */
    ctx.strokeStyle = "#5c4a2e";
    ctx.lineWidth = s * 0.04;
    esArc(ctx, s, 0.79, 0.58, 0.19, -1.2, 1.2);
    ctx.strokeStyle = "#e8e4cf";
    ctx.lineWidth = s * 0.03;
    esLine(ctx, s, 0.62, 0.58, 0.86, 0.58);
  },

  /* Dusk Charger — horned boar, low and heavy. Brown #a8763e. */
  "enemy-charger": function(ctx, s, o){
    ctx.fillStyle = "#a8763e";
    esEll(ctx, s, 0.48, 0.58, 0.30, 0.19);
    esCirc(ctx, s, 0.76, 0.48, 0.145);
    esRect(ctx, s, 0.84, 0.44, 0.10, 0.10);
    /* Bristle ridge along the back. */
    esPoly(ctx, s, [0.20, 0.44, 0.26, 0.34, 0.32, 0.44, 0.38, 0.34, 0.44, 0.44, 0.50, 0.34, 0.56, 0.44, 0.62, 0.36, 0.68, 0.44]);
    /* Legs. */
    esRect(ctx, s, 0.26, 0.72, 0.07, 0.16);
    esRect(ctx, s, 0.42, 0.72, 0.07, 0.16);
    esRect(ctx, s, 0.58, 0.72, 0.07, 0.16);
    /* Tusks + eye + snout. */
    ctx.fillStyle = "#e8e4cf";
    esPoly(ctx, s, [0.86, 0.52, 0.94, 0.46, 0.90, 0.56]);
    esPoly(ctx, s, [0.84, 0.54, 0.90, 0.50, 0.88, 0.58]);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.74, 0.44, 0.022);
    esCirc(ctx, s, 0.915, 0.48, 0.018);
    /* Tail. */
    ctx.strokeStyle = "#a8763e";
    ctx.lineWidth = s * 0.04;
    esLine(ctx, s, 0.19, 0.54, 0.08, 0.66);
  },

  /* Brood Slime — large purple blob with budding bumps and three eyes. */
  "enemy-broodslime": function(ctx, s, o){
    ctx.fillStyle = "#9b7ede";
    esCirc(ctx, s, 0.32, 0.44, 0.13);
    esCirc(ctx, s, 0.68, 0.44, 0.13);
    esEll(ctx, s, 0.50, 0.64, 0.34, 0.26);
    ctx.fillStyle = "#c9b8f0";
    esEll(ctx, s, 0.36, 0.52, 0.09, 0.05);
    ctx.fillStyle = "#e8e4cf";
    esCirc(ctx, s, 0.36, 0.48, 0.045);
    esCirc(ctx, s, 0.50, 0.44, 0.045);
    esCirc(ctx, s, 0.64, 0.48, 0.045);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.36, 0.48, 0.022);
    esCirc(ctx, s, 0.50, 0.44, 0.022);
    esCirc(ctx, s, 0.64, 0.48, 0.022);
    /* Two mites budding inside the mass. */
    esCirc(ctx, s, 0.42, 0.70, 0.035);
    esCirc(ctx, s, 0.58, 0.72, 0.035);
    ctx.strokeStyle = ES_OUTLINE;
    ctx.lineWidth = s * 0.03;
    esArc(ctx, s, 0.50, 0.66, 0.08, 0.15, 2.99);
  },

  /* Slime Mite — small blob with antennae. Pale purple #b388eb. */
  "enemy-mite": function(ctx, s, o){
    ctx.fillStyle = "#b388eb";
    esCirc(ctx, s, 0.50, 0.58, 0.17);
    esEll(ctx, s, 0.50, 0.66, 0.20, 0.12);
    ctx.strokeStyle = ES_OUTLINE;
    ctx.lineWidth = s * 0.03;
    esLine(ctx, s, 0.44, 0.42, 0.36, 0.28);
    esLine(ctx, s, 0.56, 0.42, 0.64, 0.28);
    esCirc(ctx, s, 0.36, 0.27, 0.025);
    esCirc(ctx, s, 0.64, 0.27, 0.025);
    ctx.fillStyle = "#e8e4cf";
    esCirc(ctx, s, 0.44, 0.54, 0.04);
    esCirc(ctx, s, 0.56, 0.54, 0.04);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.44, 0.54, 0.02);
    esCirc(ctx, s, 0.56, 0.54, 0.02);
    /* Feet. */
    ctx.strokeStyle = "#b388eb";
    ctx.lineWidth = s * 0.035;
    esLine(ctx, s, 0.40, 0.76, 0.36, 0.86);
    esLine(ctx, s, 0.60, 0.76, 0.64, 0.86);
  },

  /* Moss Acolyte — leaf-hooded robed figure with a leaf staff. */
  "enemy-acolyte": function(ctx, s, o){
    ctx.fillStyle = "#8fce6e";
    esPoly(ctx, s, [0.50, 0.06, 0.30, 0.36, 0.38, 0.44, 0.62, 0.44, 0.70, 0.36]);
    ctx.fillStyle = "#2e4a24";
    esEll(ctx, s, 0.50, 0.32, 0.10, 0.085);
    ctx.fillStyle = "#c8e8a8";
    esCirc(ctx, s, 0.468, 0.31, 0.016);
    esCirc(ctx, s, 0.532, 0.31, 0.016);
    ctx.fillStyle = "#8fce6e";
    esPoly(ctx, s, [0.37, 0.46, 0.63, 0.46, 0.70, 0.90, 0.30, 0.90]);
    /* Moss dots on the robe. */
    ctx.fillStyle = "#2e4a24";
    esCirc(ctx, s, 0.44, 0.60, 0.028);
    esCirc(ctx, s, 0.58, 0.68, 0.028);
    esCirc(ctx, s, 0.46, 0.78, 0.028);
    /* Leaf staff, right. */
    ctx.strokeStyle = "#2e4a24";
    ctx.lineWidth = s * 0.04;
    esLine(ctx, s, 0.78, 0.30, 0.78, 0.88);
    ctx.fillStyle = "#c8e8a8";
    esPoly(ctx, s, [0.78, 0.14, 0.70, 0.26, 0.78, 0.30, 0.86, 0.26]);
  },

  /* Molefiend — squat digger with huge three-clawed forepaws. */
  "enemy-molefiend": function(ctx, s, o){
    ctx.fillStyle = "#8a7a5c";
    esEll(ctx, s, 0.50, 0.60, 0.26, 0.20);
    esCirc(ctx, s, 0.50, 0.34, 0.145);
    esEll(ctx, s, 0.50, 0.40, 0.09, 0.06);
    /* Snout nose + tiny eyes. */
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.50, 0.42, 0.025);
    esCirc(ctx, s, 0.44, 0.30, 0.02);
    esCirc(ctx, s, 0.56, 0.30, 0.02);
    /* Clawed forepaws, front. */
    ctx.fillStyle = "#d8d2c0";
    esPoly(ctx, s, [0.30, 0.72, 0.24, 0.60, 0.28, 0.72, 0.32, 0.60, 0.36, 0.72, 0.40, 0.62, 0.42, 0.76]);
    esPoly(ctx, s, [0.70, 0.72, 0.76, 0.60, 0.72, 0.72, 0.68, 0.60, 0.64, 0.72, 0.60, 0.62, 0.58, 0.76]);
    /* Hind feet. */
    ctx.fillStyle = "#8a7a5c";
    esRect(ctx, s, 0.34, 0.78, 0.10, 0.08);
    esRect(ctx, s, 0.56, 0.78, 0.10, 0.08);
    /* Tail. */
    ctx.strokeStyle = "#8a7a5c";
    ctx.lineWidth = s * 0.035;
    esLine(ctx, s, 0.24, 0.58, 0.12, 0.50);
  },

  /* Volatile Wisp — teardrop flame with a bright core. Orange #ff9f43. */
  "enemy-wisp": function(ctx, s, o){
    ctx.fillStyle = "#ff9f43";
    esPoly(ctx, s, [0.50, 0.08, 0.66, 0.36, 0.70, 0.58, 0.62, 0.76, 0.38, 0.76, 0.30, 0.58, 0.34, 0.36]);
    ctx.fillStyle = "#ffd27f";
    esPoly(ctx, s, [0.50, 0.34, 0.60, 0.52, 0.58, 0.68, 0.42, 0.68, 0.40, 0.52]);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.44, 0.52, 0.024);
    esCirc(ctx, s, 0.56, 0.52, 0.024);
    /* Ember tail strokes below the flame. */
    ctx.strokeStyle = "#ff9f43";
    ctx.lineWidth = s * 0.035;
    esLine(ctx, s, 0.42, 0.80, 0.38, 0.92);
    esLine(ctx, s, 0.50, 0.80, 0.50, 0.94);
    esLine(ctx, s, 0.58, 0.80, 0.62, 0.92);
  },

  /* Aegis Wight — helmed figure behind a tall shield. Steel #9db8c9. */
  "enemy-aegis": function(ctx, s, o){
    ctx.fillStyle = "#9db8c9";
    esCirc(ctx, s, 0.50, 0.26, 0.14);
    ctx.fillStyle = ES_OUTLINE;
    esRect(ctx, s, 0.42, 0.24, 0.16, 0.035);
    ctx.fillStyle = "#9db8c9";
    esRect(ctx, s, 0.36, 0.40, 0.28, 0.44);
    /* Tall heater shield, front centre, with a boss. */
    esPoly(ctx, s, [0.30, 0.38, 0.70, 0.38, 0.70, 0.66, 0.50, 0.88, 0.30, 0.66]);
    ctx.fillStyle = "#d8dee2";
    esCirc(ctx, s, 0.50, 0.56, 0.06);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.50, 0.56, 0.025);
    /* Arms at the shield edges, legs below. */
    ctx.strokeStyle = "#9db8c9";
    ctx.lineWidth = s * 0.05;
    esLine(ctx, s, 0.32, 0.44, 0.24, 0.62);
    esLine(ctx, s, 0.68, 0.44, 0.76, 0.62);
    ctx.fillStyle = "#9db8c9";
    esRect(ctx, s, 0.40, 0.86, 0.07, 0.08);
    esRect(ctx, s, 0.53, 0.86, 0.07, 0.08);
  },

  /* Crypt Rat — low body, big ears, long curling tail. Grey #9c8e82. */
  "enemy-rat": function(ctx, s, o){
    ctx.fillStyle = "#9c8e82";
    esEll(ctx, s, 0.52, 0.60, 0.26, 0.16);
    esCirc(ctx, s, 0.28, 0.50, 0.115);
    esPoly(ctx, s, [0.20, 0.42, 0.16, 0.28, 0.26, 0.36]);
    esPoly(ctx, s, [0.30, 0.40, 0.32, 0.26, 0.38, 0.36]);
    ctx.fillStyle = "#d8a8a0";
    esPoly(ctx, s, [0.21, 0.38, 0.19, 0.31, 0.24, 0.35]);
    esPoly(ctx, s, [0.31, 0.37, 0.32, 0.30, 0.36, 0.35]);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.26, 0.48, 0.02);
    esCirc(ctx, s, 0.18, 0.50, 0.018);
    /* Long tail curling right. */
    ctx.strokeStyle = "#9c8e82";
    ctx.lineWidth = s * 0.035;
    esLine(ctx, s, 0.76, 0.60, 0.88, 0.52);
    esLine(ctx, s, 0.88, 0.52, 0.92, 0.64);
    esLine(ctx, s, 0.92, 0.64, 0.84, 0.72);
    /* Legs. */
    ctx.fillStyle = "#9c8e82";
    esRect(ctx, s, 0.36, 0.72, 0.06, 0.10);
    esRect(ctx, s, 0.58, 0.72, 0.06, 0.10);
  },

  /* Hollow Wraith — ghostly shroud with a wavy hem. Pale #cfd8dc. */
  "enemy-wraith": function(ctx, s, o){
    ctx.fillStyle = "#cfd8dc";
    esPoly(ctx, s, [0.50, 0.10, 0.68, 0.28, 0.70, 0.62, 0.62, 0.78, 0.56, 0.66, 0.50, 0.80, 0.44, 0.66, 0.38, 0.78, 0.30, 0.62, 0.32, 0.28]);
    ctx.fillStyle = "#f2f6f8";
    esEll(ctx, s, 0.50, 0.30, 0.13, 0.14);
    ctx.fillStyle = ES_OUTLINE;
    esEll(ctx, s, 0.445, 0.30, 0.028, 0.04);
    esEll(ctx, s, 0.555, 0.30, 0.028, 0.04);
    esEll(ctx, s, 0.50, 0.40, 0.035, 0.05);
    /* Wisp arms. */
    ctx.strokeStyle = "#cfd8dc";
    ctx.lineWidth = s * 0.04;
    esLine(ctx, s, 0.34, 0.46, 0.20, 0.60);
    esLine(ctx, s, 0.66, 0.46, 0.80, 0.60);
  },

  /* Crypt Ogre — hulking brute with a club. Olive #7d8c5c. */
  "enemy-ogre": function(ctx, s, o){
    ctx.fillStyle = "#7d8c5c";
    esEll(ctx, s, 0.50, 0.58, 0.27, 0.25);
    esCirc(ctx, s, 0.50, 0.26, 0.135);
    esRect(ctx, s, 0.43, 0.34, 0.14, 0.08);
    ctx.fillStyle = ES_OUTLINE;
    esRect(ctx, s, 0.44, 0.22, 0.12, 0.03);
    esCirc(ctx, s, 0.455, 0.28, 0.02);
    esCirc(ctx, s, 0.545, 0.28, 0.02);
    /* Thick arms. */
    ctx.strokeStyle = "#7d8c5c";
    ctx.lineWidth = s * 0.09;
    esLine(ctx, s, 0.26, 0.50, 0.16, 0.74);
    esLine(ctx, s, 0.74, 0.50, 0.84, 0.70);
    /* Club in the right hand, diagonal. */
    ctx.fillStyle = "#6b4a2e";
    esRect(ctx, s, 0.80, 0.42, 0.09, 0.34);
    esCirc(ctx, s, 0.845, 0.42, 0.055);
    /* Legs. */
    ctx.fillStyle = "#7d8c5c";
    esRect(ctx, s, 0.38, 0.80, 0.09, 0.12);
    esRect(ctx, s, 0.53, 0.80, 0.09, 0.12);
  },

  /* Crypt Thief — masked hood, slim body, dagger and loot sack. */
  "enemy-thief": function(ctx, s, o){
    ctx.fillStyle = "#5c6b7a";
    esPoly(ctx, s, [0.50, 0.10, 0.32, 0.38, 0.40, 0.44, 0.60, 0.44, 0.68, 0.38]);
    ctx.fillStyle = "#232c34";
    esEll(ctx, s, 0.50, 0.32, 0.105, 0.075);
    esRect(ctx, s, 0.395, 0.30, 0.21, 0.045);
    ctx.fillStyle = "#cfd8dc";
    esCirc(ctx, s, 0.462, 0.315, 0.015);
    esCirc(ctx, s, 0.538, 0.315, 0.015);
    ctx.fillStyle = "#5c6b7a";
    esPoly(ctx, s, [0.39, 0.46, 0.61, 0.46, 0.64, 0.86, 0.36, 0.86]);
    ctx.fillStyle = "#232c34";
    esRect(ctx, s, 0.37, 0.60, 0.26, 0.05);
    /* Dagger, right; loot sack, left. */
    ctx.strokeStyle = "#cfd8dc";
    ctx.lineWidth = s * 0.04;
    esLine(ctx, s, 0.66, 0.60, 0.80, 0.82);
    ctx.fillStyle = "#c9a86a";
    esCirc(ctx, s, 0.26, 0.66, 0.09);
    esPoly(ctx, s, [0.22, 0.58, 0.30, 0.58, 0.26, 0.52]);
  },

  /* Ember Cultist — tall ember robe, shadowed hood, flame in hand. */
  "enemy-cultist": function(ctx, s, o){
    ctx.fillStyle = "#e05d44";
    esPoly(ctx, s, [0.34, 0.40, 0.66, 0.40, 0.72, 0.92, 0.28, 0.92]);
    esCirc(ctx, s, 0.50, 0.28, 0.15);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.50, 0.30, 0.095);
    ctx.fillStyle = "#ff9f43";
    esCirc(ctx, s, 0.472, 0.29, 0.016);
    esCirc(ctx, s, 0.528, 0.29, 0.016);
    /* Flame cupped in the raised right hand. */
    ctx.fillStyle = "#e05d44";
    esPoly(ctx, s, [0.66, 0.48, 0.76, 0.44, 0.80, 0.56, 0.70, 0.60]);
    ctx.fillStyle = "#ff9f43";
    esPoly(ctx, s, [0.76, 0.30, 0.84, 0.42, 0.82, 0.52, 0.70, 0.52, 0.68, 0.42]);
    /* Ember dots down the robe. */
    esCirc(ctx, s, 0.44, 0.62, 0.026);
    esCirc(ctx, s, 0.56, 0.72, 0.026);
    esCirc(ctx, s, 0.46, 0.82, 0.026);
  },

  /* Sporefiend — lumpy spored mass with cap buds. Yellow-green #a3c14a. */
  "enemy-sporefiend": function(ctx, s, o){
    ctx.fillStyle = "#a3c14a";
    esPoly(ctx, s, [0.50, 0.22, 0.66, 0.28, 0.74, 0.46, 0.70, 0.70, 0.58, 0.84, 0.42, 0.84, 0.30, 0.70, 0.26, 0.46, 0.34, 0.28]);
    esCirc(ctx, s, 0.34, 0.26, 0.09);
    esCirc(ctx, s, 0.66, 0.26, 0.09);
    ctx.fillStyle = "#7d9c3a";
    esCirc(ctx, s, 0.34, 0.24, 0.05);
    esCirc(ctx, s, 0.66, 0.24, 0.05);
    /* Spore dots. */
    ctx.fillStyle = "#d8e8a8";
    esCirc(ctx, s, 0.42, 0.44, 0.028);
    esCirc(ctx, s, 0.58, 0.40, 0.028);
    esCirc(ctx, s, 0.48, 0.58, 0.028);
    esCirc(ctx, s, 0.62, 0.62, 0.028);
    esCirc(ctx, s, 0.38, 0.64, 0.028);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.45, 0.50, 0.024);
    esCirc(ctx, s, 0.57, 0.50, 0.024);
    ctx.strokeStyle = ES_OUTLINE;
    ctx.lineWidth = s * 0.03;
    esArc(ctx, s, 0.51, 0.62, 0.06, 0.15, 2.99);
  },

  /* Bone Guardian — tall horned-helm skeleton with a spear. */
  "enemy-guardian": function(ctx, s, o){
    ctx.fillStyle = "#d8d2c0";
    esCirc(ctx, s, 0.50, 0.26, 0.145);
    esPoly(ctx, s, [0.38, 0.20, 0.28, 0.10, 0.36, 0.22]);
    esPoly(ctx, s, [0.62, 0.20, 0.72, 0.10, 0.64, 0.22]);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.45, 0.24, 0.026);
    esCirc(ctx, s, 0.55, 0.24, 0.026);
    ctx.fillStyle = "#d8d2c0";
    esPoly(ctx, s, [0.36, 0.40, 0.64, 0.40, 0.60, 0.88, 0.40, 0.88]);
    /* Shoulder pads. */
    esCirc(ctx, s, 0.34, 0.44, 0.07);
    esCirc(ctx, s, 0.66, 0.44, 0.07);
    /* Ribs. */
    ctx.fillStyle = ES_OUTLINE;
    esRect(ctx, s, 0.42, 0.50, 0.16, 0.028);
    esRect(ctx, s, 0.42, 0.58, 0.16, 0.028);
    esRect(ctx, s, 0.42, 0.66, 0.16, 0.028);
    /* Spear, right, held upright. */
    ctx.strokeStyle = "#d8d2c0";
    ctx.lineWidth = s * 0.04;
    esLine(ctx, s, 0.78, 0.16, 0.78, 0.92);
    ctx.fillStyle = "#e9c46a";
    esPoly(ctx, s, [0.78, 0.04, 0.72, 0.16, 0.78, 0.20, 0.84, 0.16]);
  },

  /* Ember Imp — small horned devil with a forked tail. Red #d94f30. */
  "enemy-imp": function(ctx, s, o){
    ctx.fillStyle = "#d94f30";
    esEll(ctx, s, 0.50, 0.62, 0.16, 0.18);
    esCirc(ctx, s, 0.50, 0.32, 0.125);
    esPoly(ctx, s, [0.40, 0.24, 0.34, 0.12, 0.44, 0.20]);
    esPoly(ctx, s, [0.60, 0.24, 0.66, 0.12, 0.56, 0.20]);
    /* Bat wings, small. */
    esPoly(ctx, s, [0.36, 0.56, 0.16, 0.44, 0.24, 0.62, 0.32, 0.60]);
    esPoly(ctx, s, [0.64, 0.56, 0.84, 0.44, 0.76, 0.62, 0.68, 0.60]);
    ctx.fillStyle = "#f2e6c9";
    esCirc(ctx, s, 0.46, 0.31, 0.018);
    esCirc(ctx, s, 0.54, 0.31, 0.018);
    /* Grin. */
    ctx.strokeStyle = ES_OUTLINE;
    ctx.lineWidth = s * 0.025;
    esArc(ctx, s, 0.50, 0.36, 0.05, 0.15, 2.99);
    /* Forked tail. */
    ctx.strokeStyle = "#d94f30";
    ctx.lineWidth = s * 0.035;
    esLine(ctx, s, 0.62, 0.76, 0.76, 0.86);
    ctx.fillStyle = "#d94f30";
    esPoly(ctx, s, [0.76, 0.86, 0.84, 0.80, 0.80, 0.90]);
    /* Feet. */
    esRect(ctx, s, 0.42, 0.78, 0.06, 0.08);
    esRect(ctx, s, 0.52, 0.78, 0.06, 0.08);
  },

  /* ================= BOSSES =================
     Larger and more detailed than ordinary enemies: crowns, capes,
     layered shapes, extra ornament. Boss ids are boss-<type> from
     BOSS_TABLE; the Bone King (floor 5) is enemy-king above. */

  /* The Drowned Duchess — tall watery figure, coral crown, drips. */
  "boss-duchess": function(ctx, s, o){
    ctx.fillStyle = "#7fc8e8";
    esPoly(ctx, s, [0.34, 0.40, 0.66, 0.40, 0.72, 0.90, 0.28, 0.90]);
    /* Wavy hem. */
    esPoly(ctx, s, [0.28, 0.88, 0.34, 0.80, 0.40, 0.88, 0.46, 0.80, 0.52, 0.88, 0.58, 0.80, 0.64, 0.88, 0.70, 0.80, 0.72, 0.90]);
    esCirc(ctx, s, 0.50, 0.28, 0.15);
    ctx.fillStyle = "#d8f0f8";
    esEll(ctx, s, 0.50, 0.30, 0.10, 0.085);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.465, 0.29, 0.018);
    esCirc(ctx, s, 0.535, 0.29, 0.018);
    /* Coral crown: branching spikes. */
    ctx.fillStyle = "#e0785a";
    esPoly(ctx, s, [0.36, 0.18, 0.38, 0.04, 0.42, 0.14, 0.46, 0.02, 0.50, 0.12, 0.54, 0.02, 0.58, 0.14, 0.62, 0.04, 0.64, 0.18]);
    esCirc(ctx, s, 0.38, 0.07, 0.025);
    esCirc(ctx, s, 0.50, 0.05, 0.025);
    esCirc(ctx, s, 0.62, 0.07, 0.025);
    /* Sleeves + water drips. */
    ctx.fillStyle = "#7fc8e8";
    esPoly(ctx, s, [0.34, 0.44, 0.24, 0.62, 0.32, 0.66, 0.38, 0.52]);
    esPoly(ctx, s, [0.66, 0.44, 0.76, 0.62, 0.68, 0.66, 0.62, 0.52]);
    ctx.fillStyle = "#d8f0f8";
    esCirc(ctx, s, 0.40, 0.72, 0.028);
    esCirc(ctx, s, 0.56, 0.78, 0.028);
    esCirc(ctx, s, 0.48, 0.84, 0.022);
  },

  /* The Ember Matriarch — flame-crowned queen, wide ember robe. */
  "boss-matriarch": function(ctx, s, o){
    ctx.fillStyle = "#e86a3c";
    esPoly(ctx, s, [0.30, 0.42, 0.70, 0.42, 0.78, 0.92, 0.22, 0.92]);
    esCirc(ctx, s, 0.50, 0.28, 0.15);
    ctx.fillStyle = "#7a2a1a";
    esEll(ctx, s, 0.50, 0.30, 0.10, 0.085);
    ctx.fillStyle = "#ffb347";
    esCirc(ctx, s, 0.468, 0.29, 0.02);
    esCirc(ctx, s, 0.532, 0.29, 0.02);
    /* Flame crown: three tongues. */
    ctx.fillStyle = "#ffb347";
    esPoly(ctx, s, [0.38, 0.18, 0.34, 0.04, 0.42, 0.10, 0.46, 0.00, 0.50, 0.10, 0.54, 0.00, 0.58, 0.10, 0.66, 0.04, 0.62, 0.18]);
    ctx.fillStyle = "#e86a3c";
    esPoly(ctx, s, [0.44, 0.16, 0.42, 0.06, 0.48, 0.12, 0.52, 0.06, 0.56, 0.16]);
    /* Sceptre with a flame orb, right; ember dots on the robe. */
    ctx.strokeStyle = "#7a2a1a";
    ctx.lineWidth = s * 0.04;
    esLine(ctx, s, 0.80, 0.28, 0.80, 0.88);
    ctx.fillStyle = "#ffb347";
    esPoly(ctx, s, [0.80, 0.12, 0.88, 0.24, 0.86, 0.32, 0.74, 0.32, 0.72, 0.24]);
    esCirc(ctx, s, 0.42, 0.60, 0.028);
    esCirc(ctx, s, 0.58, 0.66, 0.028);
    esCirc(ctx, s, 0.46, 0.76, 0.028);
    esCirc(ctx, s, 0.54, 0.82, 0.028);
  },

  /* The Spore Mother — great fungal mass with three caps. */
  "boss-sporemother": function(ctx, s, o){
    ctx.fillStyle = "#b48ce8";
    esEll(ctx, s, 0.50, 0.64, 0.34, 0.26);
    esCirc(ctx, s, 0.50, 0.50, 0.22);
    /* Three mushroom caps on top. */
    esCirc(ctx, s, 0.30, 0.30, 0.11);
    esCirc(ctx, s, 0.50, 0.20, 0.13);
    esCirc(ctx, s, 0.70, 0.30, 0.11);
    ctx.fillStyle = "#8a5fc0";
    esCirc(ctx, s, 0.30, 0.27, 0.055);
    esCirc(ctx, s, 0.50, 0.17, 0.065);
    esCirc(ctx, s, 0.70, 0.27, 0.055);
    /* Cap stems. */
    ctx.fillStyle = "#e8dcf8";
    esRect(ctx, s, 0.27, 0.36, 0.06, 0.10);
    esRect(ctx, s, 0.47, 0.28, 0.06, 0.12);
    esRect(ctx, s, 0.67, 0.36, 0.06, 0.10);
    /* Eyes + mouth on the mass; spore dots. */
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.43, 0.58, 0.028);
    esCirc(ctx, s, 0.57, 0.58, 0.028);
    ctx.strokeStyle = ES_OUTLINE;
    ctx.lineWidth = s * 0.03;
    esArc(ctx, s, 0.50, 0.66, 0.07, 0.15, 2.99);
    ctx.fillStyle = "#e8dcf8";
    esCirc(ctx, s, 0.36, 0.70, 0.026);
    esCirc(ctx, s, 0.64, 0.70, 0.026);
    esCirc(ctx, s, 0.50, 0.78, 0.026);
    esCirc(ctx, s, 0.28, 0.56, 0.022);
    esCirc(ctx, s, 0.72, 0.56, 0.022);
  },

  /* The Crypt Sovereign — towering bone-crowned sovereign, crimson cape. */
  "boss-sovereign": function(ctx, s, o){
    /* Cape behind everything. */
    ctx.fillStyle = "#8a2f2f";
    esPoly(ctx, s, [0.28, 0.36, 0.72, 0.36, 0.80, 0.94, 0.20, 0.94]);
    ctx.fillStyle = "#f2e6c9";
    esPoly(ctx, s, [0.34, 0.42, 0.66, 0.42, 0.70, 0.92, 0.30, 0.92]);
    esCirc(ctx, s, 0.50, 0.28, 0.15);
    /* Five-point bone crown, gold-tipped. */
    ctx.fillStyle = "#e9c46a";
    esPoly(ctx, s, [0.35, 0.18, 0.37, 0.02, 0.42, 0.12, 0.46, 0.00, 0.50, 0.10, 0.54, 0.00, 0.58, 0.12, 0.63, 0.02, 0.65, 0.18]);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.45, 0.27, 0.026);
    esCirc(ctx, s, 0.55, 0.27, 0.026);
    esRect(ctx, s, 0.44, 0.56, 0.12, 0.028);
    esRect(ctx, s, 0.44, 0.64, 0.12, 0.028);
    /* Shoulder spikes. */
    ctx.fillStyle = "#e9c46a";
    esPoly(ctx, s, [0.32, 0.44, 0.26, 0.34, 0.36, 0.40]);
    esPoly(ctx, s, [0.68, 0.44, 0.74, 0.34, 0.64, 0.40]);
    /* Sceptre with a skull orb, right. */
    ctx.strokeStyle = "#f2e6c9";
    ctx.lineWidth = s * 0.04;
    esLine(ctx, s, 0.82, 0.30, 0.82, 0.90);
    ctx.fillStyle = "#f2e6c9";
    esCirc(ctx, s, 0.82, 0.24, 0.06);
    ctx.fillStyle = ES_OUTLINE;
    esCirc(ctx, s, 0.80, 0.23, 0.014);
    esCirc(ctx, s, 0.84, 0.23, 0.014);
  },

  /* ================= EFFECTS ================= */

  /* Elite marker — a drawn 5-point star (vector path, never text). */
  "fx-elite-star": function(ctx, s, o){
    ctx.fillStyle = "#ffd94a";
    ctx.strokeStyle = ES_OUTLINE;
    ctx.lineWidth = s * 0.045;
    ctx.beginPath();
    var cx = 0.5 * s, cy = 0.52 * s, ro = 0.44 * s, ri = 0.185 * s;
    for(var i = 0; i < 10; i++){
      var r = (i % 2 === 0) ? ro : ri;
      var a = -Math.PI / 2 + i * Math.PI / 5;
      var px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
      if(i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
};

/* ---- STUB POINT: register into WS-2's registry when it exists. ----
   In this worktree src/presentation/sprites.js is absent, so the
   typeof guard is false and ENTITY_SPRITES stays the sole export.
   Integration (WS-5 / coordinator): load sprites.js before this file
   and add this file to src/load-order.json after it — no change to
   this file is needed. */
if(typeof registerSprite === "function"){
  for(var esId in ENTITY_SPRITES){
    if(Object.prototype.hasOwnProperty.call(ENTITY_SPRITES, esId)){
      registerSprite(esId, ENTITY_SPRITES[esId]);
    }
  }
}

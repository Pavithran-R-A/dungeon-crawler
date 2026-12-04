/* src/presentation/sprites-items.js — Phase 5 WS-4
 *
 * Original vector sprites for floor items, traps and props (the
 * item/feature half of the Phase 5 emoji migration; WS-2 owns tiles,
 * WS-3 owns entities, WS-5 owns the renderer that draws these).
 *
 * Sprite fn contract: fn(ctx, s, o) — ctx is a Canvas 2D context, s is
 * the tile/box size in px, o is an optional state bag (unused today,
 * reserved for e.g. {used:true} on a dry fountain). Each fn draws its
 * sprite centred in an s×s box whose top-left is the current origin
 * (the caller translates to the tile origin first), working in a
 * 32×32 unit space scaled by s/32. Vector paths only: no fillText,
 * no Math.random, fully deterministic, readable at 10px.
 *
 * Registration: if a global registerSprite(id, fn) exists (the sprite
 * registry WS-5 wires up), every id registers under its name. The
 * ITEM_SPRITES table is always exposed as a global so the harness
 * (and any loader that runs before the registry exists) can draw or
 * inspect the sprites directly. Load order is owned by WS-5
 * (src/load-order.json); this file has no dependencies and is safe
 * to load standalone.
 *
 * Ids (17): item-gold, item-potion, item-bomb, item-bandage,
 * item-smoke, item-relic, item-relic-unidentified, item-weapon,
 * trap-spike, trap-poison, trap-dart, prop-fountain,
 * prop-shrine-ember, prop-shrine-blood, prop-shrine-nameless,
 * prop-merchant, prop-vault.
 */
"use strict";

var ITEM_SPRITES = {};

/* Coin pile: three stacked gold coins with a dark rim and a highlight. */
ITEM_SPRITES["item-gold"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#8a6d1f"; ctx.fillStyle = "#e9c46a";
  ctx.beginPath(); ctx.arc(11, 22, 6, 0, 6.2832); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(21, 22, 6, 0, 6.2832); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(16, 14, 6, 0, 6.2832); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "#f7e3a1"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(16, 14, 3.5, 3.4, 5.6); ctx.stroke();
  ctx.restore();
};

/* Potion flask: corked neck, round red body, pale highlight. */
ITEM_SPRITES["item-potion"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.fillStyle = "#c9a86a"; ctx.fillRect(14, 3, 4, 4);
  ctx.fillStyle = "#8a6d3f"; ctx.fillRect(13, 6, 6, 3);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#5c1a12"; ctx.fillStyle = "#e05d44";
  ctx.beginPath(); ctx.arc(16, 20, 9, 0, 6.2832); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#f2e6c9";
  ctx.beginPath(); ctx.arc(13, 17, 2.5, 0, 6.2832); ctx.fill();
  ctx.restore();
};

/* Round bomb: black sphere, curved fuse, gold spark. */
ITEM_SPRITES["item-bomb"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#1c1a16"; ctx.fillStyle = "#2a2723";
  ctx.beginPath(); ctx.arc(15, 20, 8, 0, 6.2832); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#a8ad8f";
  ctx.beginPath(); ctx.arc(12, 17, 2, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = "#c9a86a"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(20, 13); ctx.quadraticCurveTo(24, 8, 25, 5); ctx.stroke();
  ctx.strokeStyle = "#e9c46a"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(25, 2); ctx.lineTo(25, 8); ctx.moveTo(22, 5); ctx.lineTo(28, 5);
  ctx.moveTo(23, 3); ctx.lineTo(27, 7); ctx.moveTo(27, 3); ctx.lineTo(23, 7); ctx.stroke();
  ctx.restore();
};

/* Rolled bandage: pale wrap with binding lines and a rolled end. */
ITEM_SPRITES["item-bandage"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#8a7a5c"; ctx.fillStyle = "#f2e6c9";
  ctx.beginPath(); ctx.rect(5, 12, 18, 9); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "#b09a6a"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(10, 12); ctx.lineTo(10, 21); ctx.moveTo(15, 12); ctx.lineTo(15, 21);
  ctx.moveTo(20, 12); ctx.lineTo(20, 21); ctx.stroke();
  ctx.fillStyle = "#e8e4cf"; ctx.strokeStyle = "#8a7a5c"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(24, 16, 5, 0, 6.2832); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(24, 16, 2.5, 0, 6.2832); ctx.stroke();
  ctx.restore();
};

/* Smoke puff: three overlapping grey puffs, no hard outline. */
ITEM_SPRITES["item-smoke"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.fillStyle = "#a8ad8f";
  ctx.beginPath(); ctx.arc(12, 20, 6, 0, 6.2832); ctx.fill();
  ctx.beginPath(); ctx.arc(20, 20, 6, 0, 6.2832); ctx.fill();
  ctx.beginPath(); ctx.arc(16, 13, 7, 0, 6.2832); ctx.fill();
  ctx.fillStyle = "#cfd8dc";
  ctx.beginPath(); ctx.arc(14, 11, 2.5, 0, 6.2832); ctx.fill();
  ctx.beginPath(); ctx.arc(19, 18, 2, 0, 6.2832); ctx.fill();
  ctx.restore();
};

/* Identified relic: bright blue faceted gem. */
ITEM_SPRITES["item-relic"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#3a6a8a"; ctx.fillStyle = "#7fc8e8";
  ctx.beginPath(); ctx.moveTo(16, 4); ctx.lineTo(26, 16); ctx.lineTo(16, 28); ctx.lineTo(6, 16);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "#d8f0fa"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(16, 4); ctx.lineTo(16, 28); ctx.moveTo(6, 16); ctx.lineTo(26, 16); ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(13, 11, 1.8, 0, 6.2832); ctx.fill();
  ctx.restore();
};

/* Unidentified relic: the same gem, dark and shrouded in violet cloth
 * with a knotted tie — deliberately distinct from the identified gem. */
ITEM_SPRITES["item-relic-unidentified"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#2e2a33"; ctx.fillStyle = "#4a4f45";
  ctx.beginPath(); ctx.moveTo(16, 5); ctx.lineTo(25, 16); ctx.lineTo(16, 27); ctx.lineTo(7, 16);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#6a5a7a";
  ctx.beginPath(); ctx.moveTo(7, 16); ctx.quadraticCurveTo(16, 8, 25, 16);
  ctx.quadraticCurveTo(16, 13, 7, 16); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#3a2f4a"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(7, 16); ctx.quadraticCurveTo(16, 8, 25, 16); ctx.stroke();
  ctx.fillStyle = "#8a7ab0";
  ctx.beginPath(); ctx.arc(16, 9, 2.2, 0, 6.2832); ctx.fill();
  ctx.restore();
};

/* Sword: diagonal steel blade, gold guard, brown hilt, gold pommel. */
ITEM_SPRITES["item-weapon"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.2; ctx.strokeStyle = "#5a5e62"; ctx.fillStyle = "#cfd8dc";
  ctx.beginPath(); ctx.moveTo(21, 4); ctx.lineTo(25, 8); ctx.lineTo(13, 22); ctx.lineTo(9, 18);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#e9c46a";
  ctx.beginPath(); ctx.moveTo(7, 19); ctx.lineTo(13, 25); ctx.lineTo(11, 27); ctx.lineTo(5, 21);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#6d4c1f";
  ctx.beginPath(); ctx.moveTo(6, 22); ctx.lineTo(9, 25); ctx.lineTo(6, 28); ctx.lineTo(3, 25);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#e9c46a";
  ctx.beginPath(); ctx.arc(4, 27, 1.8, 0, 6.2832); ctx.fill();
  ctx.restore();
};

/* Spike trap: stone base plate with three steel spikes. */
ITEM_SPRITES["trap-spike"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.fillStyle = "#4a4f45"; ctx.fillRect(5, 24, 22, 3);
  ctx.lineWidth = 1; ctx.strokeStyle = "#5a5e62"; ctx.fillStyle = "#b8bcc0";
  var xs = [8, 14, 20];
  for(var i = 0; i < xs.length; i++){
    ctx.beginPath(); ctx.moveTo(xs[i], 24); ctx.lineTo(xs[i] + 2, 9); ctx.lineTo(xs[i] + 4, 24);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
};

/* Poison trap: a wall dart plus a green poison cloud — deliberately
 * skull-free (the old skull glyph is retired, not redrawn). */
ITEM_SPRITES["trap-poison"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.strokeStyle = "#5a5e62"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(4, 26); ctx.lineTo(14, 18); ctx.stroke();
  ctx.lineWidth = 1.2; ctx.strokeStyle = "#3a3f45"; ctx.fillStyle = "#b8bcc0";
  ctx.beginPath(); ctx.moveTo(14, 18); ctx.lineTo(10, 19); ctx.lineTo(13, 15); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#a3c14a";
  ctx.beginPath(); ctx.arc(20, 10, 5, 0, 6.2832); ctx.fill();
  ctx.beginPath(); ctx.arc(25, 14, 4, 0, 6.2832); ctx.fill();
  ctx.beginPath(); ctx.arc(16, 14, 3.5, 0, 6.2832); ctx.fill();
  ctx.fillStyle = "#d8e8a0";
  ctx.beginPath(); ctx.arc(19, 8, 1.8, 0, 6.2832); ctx.fill();
  ctx.restore();
};

/* Dart trap: stone wall plate firing a horizontal dart. */
ITEM_SPRITES["trap-dart"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.fillStyle = "#4a4f45"; ctx.fillRect(3, 9, 5, 14);
  ctx.strokeStyle = "#2e2a26"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(3, 13); ctx.lineTo(8, 13); ctx.moveTo(3, 19); ctx.lineTo(8, 19); ctx.stroke();
  ctx.strokeStyle = "#5a5e62"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(8, 16); ctx.lineTo(25, 16); ctx.stroke();
  ctx.lineWidth = 1.2; ctx.strokeStyle = "#3a3f45"; ctx.fillStyle = "#b8bcc0";
  ctx.beginPath(); ctx.moveTo(25, 16); ctx.lineTo(20, 13); ctx.lineTo(20, 19); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#8a7a5c";
  ctx.beginPath(); ctx.moveTo(8, 16); ctx.lineTo(12, 12); ctx.lineTo(12, 20); ctx.closePath(); ctx.fill();
  ctx.restore();
};

/* Fountain: stone basin with a pedestal bowl and blue water. */
ITEM_SPRITES["prop-fountain"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#3a3f45"; ctx.fillStyle = "#8a8a7a";
  ctx.beginPath(); ctx.rect(6, 20, 20, 7); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.rect(13, 11, 6, 9); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(9, 11); ctx.quadraticCurveTo(16, 4, 23, 11); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#7fc8e8";
  ctx.beginPath(); ctx.ellipse(16, 22, 8, 2.5, 0, 0, 6.2832); ctx.fill();
  ctx.beginPath(); ctx.ellipse(16, 9, 5, 1.8, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = "#d8f0fa";
  ctx.beginPath(); ctx.arc(14, 21, 1.5, 0, 6.2832); ctx.fill();
  ctx.restore();
};

/* Ember shrine: stone brazier with a two-tone flame. */
ITEM_SPRITES["prop-shrine-ember"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#2e2a26"; ctx.fillStyle = "#4a4f45";
  ctx.beginPath(); ctx.moveTo(9, 28); ctx.lineTo(13, 16); ctx.lineTo(19, 16); ctx.lineTo(23, 28);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.rect(7, 14, 18, 3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#e86a3c";
  ctx.beginPath(); ctx.moveTo(16, 3); ctx.quadraticCurveTo(22, 9, 20, 14);
  ctx.quadraticCurveTo(16, 16, 12, 14); ctx.quadraticCurveTo(10, 9, 16, 3);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#e9c46a";
  ctx.beginPath(); ctx.moveTo(16, 8); ctx.quadraticCurveTo(19, 11, 18, 14);
  ctx.quadraticCurveTo(16, 15, 14, 14); ctx.quadraticCurveTo(13, 11, 16, 8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
};

/* Blood shrine: dark altar slab with red drips. */
ITEM_SPRITES["prop-shrine-blood"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#1c1a16"; ctx.fillStyle = "#3a3f45";
  ctx.beginPath(); ctx.rect(7, 12, 18, 15); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#2a2d33";
  ctx.beginPath(); ctx.rect(5, 9, 22, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#a83232";
  ctx.beginPath(); ctx.arc(12, 13, 2.2, 0, 6.2832); ctx.fill();
  ctx.beginPath(); ctx.arc(20, 13, 2.2, 0, 6.2832); ctx.fill();
  ctx.fillRect(11, 13, 2, 6); ctx.fillRect(19, 13, 2, 4);
  ctx.beginPath(); ctx.arc(12, 20, 1.5, 0, 6.2832); ctx.fill();
  ctx.restore();
};

/* Nameless shrine: a blank standing stone, deliberately uncarved. */
ITEM_SPRITES["prop-shrine-nameless"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#2e2a26"; ctx.fillStyle = "#6a6e66";
  ctx.beginPath(); ctx.moveTo(10, 28); ctx.lineTo(10, 12);
  ctx.quadraticCurveTo(10, 5, 16, 5); ctx.quadraticCurveTo(22, 5, 22, 12);
  ctx.lineTo(22, 28); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "#4a4f45"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(11, 22); ctx.lineTo(21, 22); ctx.stroke();
  ctx.fillStyle = "#8a8e82";
  ctx.beginPath(); ctx.arc(13, 10, 1.5, 0, 6.2832); ctx.fill();
  ctx.restore();
};

/* Wandering merchant: hooded trader in a violet cloak with a pack. */
ITEM_SPRITES["prop-merchant"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#2e2a33"; ctx.fillStyle = "#4a3f5c";
  ctx.beginPath(); ctx.moveTo(9, 28); ctx.lineTo(11, 16); ctx.lineTo(21, 16); ctx.lineTo(23, 28);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#5c4a6a";
  ctx.beginPath(); ctx.moveTo(16, 4); ctx.quadraticCurveTo(23, 4, 23, 11);
  ctx.quadraticCurveTo(23, 16, 16, 16); ctx.quadraticCurveTo(9, 16, 9, 11);
  ctx.quadraticCurveTo(9, 4, 16, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#1c1a16";
  ctx.beginPath(); ctx.arc(16, 11, 3.5, 0, 6.2832); ctx.fill();
  ctx.fillStyle = "#6d4c1f";
  ctx.beginPath(); ctx.rect(21, 18, 5, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#e9c46a";
  ctx.beginPath(); ctx.arc(23, 21, 1.5, 0, 6.2832); ctx.fill();
  ctx.restore();
};

/* Vault: banded treasure chest with a gold lock and spilling coins. */
ITEM_SPRITES["prop-vault"] = function(ctx, s, o){
  ctx.save(); ctx.scale(s / 32, s / 32);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#2e2010"; ctx.fillStyle = "#6d4c1f";
  ctx.beginPath(); ctx.moveTo(6, 16); ctx.lineTo(6, 12);
  ctx.quadraticCurveTo(6, 6, 16, 6); ctx.quadraticCurveTo(26, 6, 26, 12);
  ctx.lineTo(26, 16); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.rect(6, 16, 20, 11); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "#e9c46a"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(11, 7); ctx.lineTo(11, 27); ctx.moveTo(21, 7); ctx.lineTo(21, 27); ctx.stroke();
  ctx.fillStyle = "#e9c46a"; ctx.strokeStyle = "#8a6d1f"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(16, 17, 3.5, 0, 6.2832); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#2e2010";
  ctx.beginPath(); ctx.arc(16, 17, 1.2, 0, 6.2832); ctx.fill();
  ctx.restore();
};

if(typeof registerSprite === "function"){
  Object.keys(ITEM_SPRITES).forEach(function(id){
    registerSprite(id, ITEM_SPRITES[id]);
  });
}

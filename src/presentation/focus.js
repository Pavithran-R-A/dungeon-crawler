/* src/presentation/focus.js — Phase 7 WS-3 (D-7.6)
 *
 * Focus trap for modal overlays (start, end, merchant, canvas-error,
 * and every new Phase 7 overlay).
 *
 * Globals defined: trapFocus, releaseFocus, getFocusTrapState
 * Globals used: document
 *
 * Behaviour:
 *   - trapFocus(overlayEl[, focusables][, invokerEl]) activates a trap
 *     on one overlay. While active, Tab / Shift+Tab cycle ONLY within
 *     that overlay's focusable elements (DOM order); focus can never
 *     Tab out to a background element. The element focused when the
 *     trap activates (document.activeElement, or the explicit invokerEl)
 *     is recorded, and releaseFocus() restores focus to it.
 *   - Trapping a second overlay REPLACES the first: there is only ever
 *     one active trap (the topmost overlay). No stack.
 *   - releaseFocus() with no active trap is a no-op (returns false).
 *   - The trap ADDS Tab cycling to the existing focusEl() behaviour
 *     (focus moved, canvas tabindex="-1"); it never replaces it.
 *   - Escape is NOT handled here: G14 semantics live in input.js
 *     (Esc is a no-op everywhere except closing the merchant overlay).
 *
 * Focusable discovery: querySelectorAll on the overlay when it exists
 * (real browsers), else the explicit focusables list passed by the
 * caller — so the vm harness's stub DOM (elements with
 * addEventListener/focus, getElementById, and a small querySelectorAll
 * shim) can prove the trap without a real browser. Elements are
 * skipped when disabled, tabindex="-1", hidden via the .hidden class
 * or display:none, or (in a real browser) with an empty client rect.
 *
 * Never throws: every DOM access is guarded, so a stub document (or
 * no document at all) degrades to a harmless no-op instead of an
 * exception. No gameplay RNG, no Math.random, no audio.
 */
"use strict";

/* Single active trap: only the topmost overlay ever traps. */
var _trapOverlay = null;
var _trapInvoker = null;
var _trapFocusables = null; /* explicit caller list, or null to discover */
var _trapListenerInstalled = false;

function _focusSafe(el){
  try{
    if(el && typeof el.focus === "function") el.focus();
  }catch(e){}
}

function _attr(el, name){
  try{
    if(el && typeof el.getAttribute === "function"){
      var v = el.getAttribute(name);
      if(v !== null && typeof v !== "undefined") return String(v);
    }
    if(el && typeof el[name] !== "undefined" && el[name] !== null) return String(el[name]);
  }catch(e){}
  return null;
}

/* Is this element a Tab stop inside a visible overlay? Every check is
   guarded so stub elements (which lack most DOM APIs) still work: a
   missing API means "no evidence it is unfocusable", never a throw. */
function _isFocusable(el){
  try{
    if(!el || typeof el !== "object") return false;
    if(el.disabled) return false;
    var tabindex = _attr(el, "tabindex");
    if(tabindex !== null && parseInt(tabindex, 10) === -1) return false;
    var type = _attr(el, "type");
    if(type === "hidden") return false;
    if(el.classList && typeof el.classList.contains === "function" && el.classList.contains("hidden")) return false;
    if(el.style && typeof el.style.display === "string" && el.style.display === "none") return false;
    /* Real browsers only: an element with no client rect is not
       rendered (display:none via stylesheet, visibility collapse).
       Stub elements have no getClientRects — skip the check there. */
    if(typeof el.getClientRects === "function"){
      var rects = el.getClientRects();
      if(rects && typeof rects.length === "number" && rects.length === 0) return false;
    }
    return true;
  }catch(e){ return false; }
}

var _FOCUSABLE_SELECTOR = "a[href], button, input, select, textarea, [tabindex]";

function _discoverFocusables(overlayEl){
  var out = [];
  try{
    if(Array.isArray(_trapFocusables)){
      for(var i = 0; i < _trapFocusables.length; i++){
        if(_isFocusable(_trapFocusables[i])) out.push(_trapFocusables[i]);
      }
      return out;
    }
    if(overlayEl && typeof overlayEl.querySelectorAll === "function"){
      var found = overlayEl.querySelectorAll(_FOCUSABLE_SELECTOR);
      if(found){
        var n = (typeof found.length === "number") ? found.length : 0;
        for(var j = 0; j < n; j++){
          if(_isFocusable(found[j])) out.push(found[j]);
        }
      }
    }
  }catch(e){ return []; }
  return out;
}

function _activeElement(){
  try{
    if(typeof document !== "undefined" && document && document.activeElement) return document.activeElement;
  }catch(e){}
  return null;
}

/* The one document keydown listener. Installed once, at first trap
   (and never removed — it no-ops while no trap is active, so overlay
   open/close never churns listeners). Only Tab is intercepted, and
   only while a trap is active; every other key passes through
   untouched, so G14 Esc semantics are unaffected. */
function _trapKeydown(ev){
  try{
    if(!_trapOverlay) return;
    if(!ev || ev.key !== "Tab") return;
    var list = _discoverFocusables(_trapOverlay);
    if(typeof ev.preventDefault === "function") ev.preventDefault();
    if(!list.length) return;
    var current = _activeElement();
    var idx = -1;
    for(var i = 0; i < list.length; i++){
      if(list[i] === current){ idx = i; break; }
    }
    /* Focus is outside the overlay (e.g. it was on a background
       element when the trap activated): Tab lands on the first
       focusable inside, never outside. */
    if(idx === -1){ _focusSafe(list[0]); return; }
    var next = ev.shiftKey
      ? (idx - 1 + list.length) % list.length
      : (idx + 1) % list.length;
    _focusSafe(list[next]);
  }catch(e){ /* a trap must never break the game */ }
}

function _installTrapListener(){
  if(_trapListenerInstalled) return;
  try{
    if(typeof document !== "undefined" && document && typeof document.addEventListener === "function"){
      document.addEventListener("keydown", _trapKeydown);
      _trapListenerInstalled = true;
    }
  }catch(e){}
}

/* Activate a trap on overlayEl.
   focusables: optional explicit array of focusable elements (stub-DOM
     path; when omitted, discovery uses querySelectorAll on the overlay).
   invokerEl: optional element to restore focus to on release; defaults
     to document.activeElement at trap time.
   Returns true when a trap is now active, false when overlayEl is
   unusable (never throws). Trapping a second overlay replaces the
   first: only the topmost overlay traps. */
function trapFocus(overlayEl, focusables, invokerEl){
  try{
    if(!overlayEl || typeof overlayEl !== "object") return false;
    _installTrapListener();
    _trapOverlay = overlayEl;
    _trapFocusables = (Array.isArray(focusables)) ? focusables : null;
    var invoker = null;
    if(invokerEl && typeof invokerEl === "object" && typeof invokerEl.focus === "function"){
      invoker = invokerEl;
    } else {
      var active = _activeElement();
      if(active && typeof active.focus === "function") invoker = active;
    }
    _trapInvoker = invoker;
    /* Land inside the overlay if focus is currently outside it, so a
       keyboard user is never left Tabbing from a background element.
       When focus is already inside (e.g. showEnd focused againBtn),
       leave it exactly where it is. */
    var list = _discoverFocusables(overlayEl);
    var current = _activeElement();
    var inside = false;
    for(var i = 0; i < list.length; i++){
      if(list[i] === current){ inside = true; break; }
    }
    if(!inside && list.length) _focusSafe(list[0]);
    return true;
  }catch(e){ return false; }
}

/* Release the active trap and restore focus to the invoking element.
   No active trap -> no-op, returns false. Returns true when a trap
   was released. Never throws. */
function releaseFocus(){
  try{
    if(!_trapOverlay) return false;
    var invoker = _trapInvoker;
    _trapOverlay = null;
    _trapInvoker = null;
    _trapFocusables = null;
    _focusSafe(invoker);
    return true;
  }catch(e){ return false; }
}

/* Inspectable snapshot for harnesses and debugging. Never throws. */
function getFocusTrapState(){
  try{
    var count = 0;
    if(_trapOverlay) count = _discoverFocusables(_trapOverlay).length;
    return {
      active: !!_trapOverlay,
      overlayId: (_trapOverlay && typeof _trapOverlay.id === "string") ? _trapOverlay.id : null,
      invokerId: (_trapInvoker && typeof _trapInvoker.id === "string") ? _trapInvoker.id : null,
      focusableCount: count
    };
  }catch(e){
    return { active: false, overlayId: null, invokerId: null, focusableCount: 0 };
  }
}

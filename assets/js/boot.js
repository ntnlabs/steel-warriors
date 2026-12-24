/* ============================================================
   STEEL LEGION '89 — js/boot.js
   Ochrana pred zákazom gamepad API v iframe; musí bežať pred Babylonom.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* Babylon polls navigator.getGamepads() for gamepad input. Inside an iframe
   whose permissions policy disallows the "gamepad" feature that call throws
   a SecurityError instead of returning [], which kills the render loop.
   Wrap it so a denied gamepad API simply looks like "no gamepads". */
(function () {
  var nav = window.navigator;
  if (!nav || typeof nav.getGamepads !== "function") return;
  var original = nav.getGamepads.bind(nav);
  var denied = false;
  function safeGetGamepads() {
    if (denied) return [];
    try { return original(); }
    catch (e) { denied = true; return []; }
  }
  try {
    Object.defineProperty(nav, "getGamepads", { value: safeGetGamepads, configurable: true, writable: true });
  } catch (e) {
    try { nav.getGamepads = safeGetGamepads; } catch (e2) { /* leave as is */ }
  }
})();

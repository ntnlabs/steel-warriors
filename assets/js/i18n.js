/* ============================================================
   STEEL LEGION '89 — js/i18n.js
   Naplní texty z jazykového súboru (assets/i18n/sk.js) do kostry stránky.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* Kostra v index.html nesie len data-i18n kľúče; skutočné texty žijú
   v jazykovom súbore. Preklad hry = kópia sk.js (napr. en.js), preklad
   hodnôt a výmena odkazu na jazykový súbor v index.html. Kód hry číta
   texty cez T.* (sekcia str) a definície cez SL_TEXTS.defs. */
window.T = (window.SL_TEXTS && SL_TEXTS.str) || {};
(function applyTexts() {
  var root = window.SL_TEXTS || {};
  if (window.SL_LANG) document.documentElement.lang = window.SL_LANG;
  function lookup(path) {
    var cur = root, parts = path.split(".");
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return null;
      cur = cur[parts[i]];
    }
    return typeof cur === "string" ? cur : null;
  }
  function fill(attr, apply) {
    var els = document.querySelectorAll("[" + attr + "]");
    for (var i = 0; i < els.length; i++) {
      var v = lookup(els[i].getAttribute(attr));
      if (v != null) apply(els[i], v);
    }
  }
  fill("data-i18n", function (el, v) { el.textContent = v; });
  fill("data-i18n-html", function (el, v) { el.innerHTML = v; });
  fill("data-i18n-title", function (el, v) { el.title = v; });
  fill("data-i18n-aria-label", function (el, v) { el.setAttribute("aria-label", v); });
  fill("data-i18n-alt", function (el, v) { el.alt = v; });
})();

/* ============================================================
   STEEL LEGION '89 — js/i18n.js
   Vyberie jazyk a naplní texty z jazykového súboru (assets/i18n/) do kostry stránky.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js a en.js (T.*).
   ============================================================ */
"use strict";
/* Kostra v index.html nesie len data-i18n kľúče; skutočné texty žijú
   v jazykových súboroch SL_LANGS.<jazyk>. Kód hry číta texty cez T.*
   (sekcia str) a definície cez SL_TEXTS.defs až vo chvíli, keď ich
   vypisuje: text uložený do premennej pri načítaní by po prepnutí
   jazyka zostal starý. */
function setLang(lang) {
  window.SL_LANG = lang;
  window.SL_TEXTS = SL_LANGS[lang];
  window.T = SL_TEXTS.str;
  document.documentElement.lang = lang;
  function fill(attr, apply) {
    document.querySelectorAll("[" + attr + "]").forEach(function (el) {
      var v = SL_TEXTS;
      el.getAttribute(attr).split(".").forEach(function (k) { v = v && v[k]; });
      if (typeof v === "string") apply(el, v);
    });
  }
  fill("data-i18n", function (el, v) { el.textContent = v; });
  fill("data-i18n-html", function (el, v) { el.innerHTML = v; });
  fill("data-i18n-title", function (el, v) { el.title = v; });
  fill("data-i18n-aria-label", function (el, v) { el.setAttribute("aria-label", v); });
  fill("data-i18n-alt", function (el, v) { el.alt = v; });
  document.querySelectorAll("[data-lang]").forEach(function (b) {
    b.setAttribute("aria-pressed", b.getAttribute("data-lang") === lang);
  });
}
/* Jazyk pri štarte: čo si hráč naposledy vybral vlajkou, inak podľa
   prehliadača — slovenský dostane slovenčinu, každý iný angličtinu. */
(function () {
  var saved = null;
  try { saved = localStorage.getItem("sl89-lang"); } catch (e) { /* úložisko zakázané: rozhodne prehliadač */ }
  setLang(SL_LANGS[saved] ? saved : /^sk\b/i.test(navigator.language) ? "sk" : "en");
})();

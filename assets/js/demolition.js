/* ============================================================
   STEEL LEGION '89 — js/demolition.js
   Misia DEMOLITION DERBY: za DERBY_TIME sekúnd zbúrať čo najviac domov.
   Klasický skript (globálny rozsah), poradie načítania určuje index.html.

   Ráta sa len dom, ktorý zbúral hráč (aj sudom, čo sám odpálil). Kto
   prežije do konca času, misiu splnil. Nepriatelia prichádzajú stále
   a idú po hráčovi. Žltých sudov je v meste viac ako inde, búrajú domy.
   ============================================================ */
"use strict";
var DERBY_TIME = 180;
var DERBY_MECHS = 2;       /* koľko nepriateľov je naraz na mape */
var DERBY_WAIT = [10, 20]; /* po koľkých sekundách príde náhrada */
var DERBY_HARD = 70;       /* posledné sekundy, keď už chodia aj stredné mechy, dovtedy len ľahké */
var DERBY_KEGS = 12;      /* žlté sudy navyše */

function derbyEnemy() {
  var hard = G.special && G.special.left < DERBY_HARD;
  var p = findSpawnPoint(0, Math.PI);
  spawnEnemy(p[0], p[1], false, { hunt: true, cls: hard ? "medium" : "light" });
  G.spawned++;
}
function spawnDerby() {
  derbyEnemy(); derbyEnemy();
  G.special = { objT: 0, left: DERBY_TIME, houses: 0, next: DERBY_WAIT[1] };
}
function updateDerby(dt) {
  var sp = G.special;
  sp.left -= dt;
  if (sp.left <= 0) {
    DRIVER.derby = Math.max(DRIVER.derby || 0, sp.houses);
    gameOver(true);
    return;
  }
  if (G.enemies.length < DERBY_MECHS && (sp.next -= dt) <= 0) {
    derbyEnemy();
    sp.next = DERBY_WAIT[0] + Math.random() * (DERBY_WAIT[1] - DERBY_WAIT[0]);
  }
}
function derbyText() {
  var sp = G.special || { left: DERBY_TIME, houses: 0 }, s = Math.max(0, Math.ceil(sp.left));
  return T.data_derby_cas + Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2) + T.data_derby_domy + sp.houses;
}
/* na križovatkách, nech jeden sud zasiahne domy zo všetkých strán */
function derbyKegs(barrel) {
  var c = MAP.city, spots = [];
  for (var i = 1; i < c.cols; i++) for (var j = 1; j < c.rows; j++) spots.push([i, j]);
  spots.sort(function () { return Math.random() - 0.5; });
  spots.slice(0, DERBY_KEGS).forEach(function (s) {
    barrel(c.x + (s[0] - c.cols / 2) * 24 + (Math.random() - 0.5) * 6, c.z + (s[1] - c.rows / 2) * 24 + (Math.random() - 0.5) * 6, "mega");
  });
}

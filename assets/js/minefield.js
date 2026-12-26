/* ============================================================
   STEEL LEGION '89 — js/minefield.js
   Misia MÍNOVÉ POLE: prejsť mestom, ktorého ulice sú plné sudov.
   Klasický skript (globálny rozsah), poradie načítania určuje index.html.

   Len v tejto misii sud vybuchne, keď oň mech zavadí, a aj červený
   ničí domy. Poškodený dom stojí body, zrútený dom je koniec misie.
   Zamínované sú rady blokov MAP.mined, medzi nimi je voľno.
   ============================================================ */
"use strict";
var MINE_TOUCH = 0.5;   /* polomer suda pri zavadení */
var MINE_HOUSE = 28;    /* červený sud ubere domu pri stene, na dosah výbuchu nič (dom má 130) */
var MINE_SPARE = 0.4;   /* rezerva po oboch stranách zaručenej cesty */

function spawnMinefield() { cityGoal(); }
function updateMinefield() {
  mineTouch(G.px, G.pz, G.mech.scale);
  waveFlag(G.special.flag);
  if (!G.over && G.pz > cityEnd()) gameOver(true);
}
function mineTouch(x, z, scale) {
  var r = 1.4 * scale + MINE_TOUCH;
  props.slice().forEach(function (p) {
    if (BOOMS[p.kind] && props.indexOf(p) >= 0 && Math.hypot(p.mesh.position.x - x, p.mesh.position.z - z) < r) explode(p);
  });
}

/* ---------- kladenie sudov ---------- */
/* Skupiny sudov v strede úseku ulice medzi dvoma križovatkami:
   [naprieč, pozdĺž, poschodie]. Výbuch prejde na sudy do 11 m, takže
   skupina letí celá, ďalšia už len cez sud na križovatke. */
var MINE_WALLS = [
  [[-4.6, 0], [-1.6, 0.6], [1.5, -0.4], [4.5, 0.3]],
  [[-4.5, 0], [-3.4, 0], [-3.9, 0, 1], [-0.6, 0.4], [2.2, -0.3], [4.8, 0.2]],
  [[-4.7, 2], [-1.9, 0.8], [0.9, -0.6], [3.4, -2], [4.7, -4.2]]
];
var MINE_LANES = [ /* tadiaľ sa dá, keď si dáš pozor */
  [[-2.1, -5], [2.1, 0], [-2.1, 5]],
  [[-4.2, 0], [-4.2, 1.1], [-4.2, 0.55, 1], [4.2, -0.6]],
  [[4.6, -6], [4.3, -2.2], [4.6, 1.8], [4.3, 5.6]],
  [[-4.4, -4], [4.4, 0], [-4.4, 4]]
];
function layMines(barrel) {
  var c = MAP.city, mines = [], line, row, wall;
  function group(set, x, z, alongX) {
    var flip = Math.random() < 0.5 ? 1 : -1, turn = Math.random() < 0.5 ? 1 : -1;
    set.forEach(function (s) {
      var u = s[0] * flip + (Math.random() - 0.5) * 0.3, v = s[1] * turn;
      mines.push({ x: x + (alongX ? v : u), z: z + (alongX ? u : v), up: (s[2] || 0) * 1.5 });
    });
  }
  function any(sets) { return sets[Math.floor(Math.random() * sets.length)]; }
  function lineX(i) { return c.x + (i - c.cols / 2) * 24; }
  function lineZ(i) { return c.z + (i - c.rows / 2) * 24; }
  MAP.mined.forEach(function (part) {
    var from = part[0], to = part[1];
    for (line = 0; line <= c.cols; line++) {
      wall = from + Math.floor(Math.random() * (to - from + 1)); /* rovno neprejdeš žiadnou ulicou */
      for (row = from; row <= to; row++)
        if (row === wall && (line === 0 || line === c.cols)) { /* krajná ulica: rad od domu až po svah, mesto sa obísť nedá */
          for (var out = -4.6; Math.abs(lineX(line) - c.x) + out < MAP.w / 2 - 13; out += 2.7)
            mines.push({ x: lineX(line) + out * (line ? 1 : -1), z: lineZ(row) + 12 + Math.random() - 0.5, up: 0 });
        } else if (row === wall) group(any(MINE_WALLS), lineX(line), lineZ(row) + 12);
        else if (Math.random() < 0.9) group(any(Math.random() < 0.25 ? MINE_WALLS : MINE_LANES), lineX(line), lineZ(row) + 12);
    }
    for (row = from + 1; row <= to; row++) for (line = 0; line <= c.cols; line++) { /* priečne ulice vnútri úseku */
      if (Math.random() < 0.3) mines.push({ x: lineX(line) + (Math.random() - 0.5) * 7, z: lineZ(row) + (Math.random() - 0.5) * 7, up: 0 });
      if (line < c.cols && Math.random() < 0.75) group(any(Math.random() < 0.2 ? MINE_WALLS : MINE_LANES), lineX(line) + 12, lineZ(row), true);
    }
  });
  clearMinePath(mines).forEach(function (m) { barrel(m.x, m.z, true, m.up); });
}
/* Aj najširší mech musí prejsť: nájde cestu mestom, na ktorej prekáža
   najmenej sudov, a tie, čo jej ešte stoja v ceste, vynechá. */
function clearMinePath(mines) {
  var c = MAP.city, big = 0, hx = c.cols * 12 + 3, z0 = c.z - c.rows * 12 - 3;
  MECHS.forEach(function (m) { big = Math.max(big, m.scale); });
  var reach = 1.4 * big + MINE_TOUCH + MINE_SPARE, w = Math.round(hx * 2) + 1, h = c.rows * 24 + 7;
  var hits = new Uint8Array(w * h), cost = new Int32Array(w * h).fill(1e9), from = new Int32Array(w * h).fill(-1);
  function at(i) { return [c.x - hx + i % w, z0 + Math.floor(i / w)]; }
  mines.forEach(function (m) {
    for (var a = Math.floor(m.x - reach - c.x + hx); a <= m.x + reach - c.x + hx; a++)
      for (var b = Math.floor(m.z - reach - z0); b <= m.z + reach - z0; b++)
        if (a >= 0 && a < w && b >= 0 && b < h && Math.hypot(c.x - hx + a - m.x, z0 + b - m.z) < reach) hits[b * w + a] = 1;
  });
  for (var i = 0; i < w * h; i++) {
    var p = at(i), s = collideBuildings(p[0], p[1], 1.9 * big);
    if (s[0] !== p[0] || s[1] !== p[1]) hits[i] = 2; /* tu stojí dom */
  }
  var now = [], next = [], price = 0, end = -1;
  for (i = 0; i < w; i++) { cost[i] = 0; now.push(i); }
  while (now.length && end < 0) { /* zadarmo cez voľné miesta, za 1 cez miesto pri sude */
    while (now.length) {
      var k = now.pop();
      if (cost[k] < price) continue;
      if (k >= w * (h - 1)) { end = k; break; }
      [k % w ? k - 1 : -1, k % w < w - 1 ? k + 1 : -1, k - w, k + w].forEach(function (n) {
        if (n < 0 || n >= w * h || hits[n] === 2 || cost[n] <= price + hits[n]) return;
        cost[n] = price + hits[n]; from[n] = k;
        (hits[n] ? next : now).push(n);
      });
    }
    now = next; next = []; price++;
  }
  for (; end >= 0; end = from[end]) if (hits[end]) {
    p = at(end);
    mines = mines.filter(function (m) { return Math.hypot(m.x - p[0], m.z - p[1]) >= reach; });
  }
  return mines;
}

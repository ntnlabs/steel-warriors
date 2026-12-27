/* ============================================================
   STEEL LEGION '89 — js/decks.js
   Plošiny, rampy a mosty nad zemou. Klasický skript (globálny rozsah),
   poradie načítania určuje index.html.

   Na mape je na každom mieste jediná výška (terrainH): kde je plošina,
   platí jej vrch, takže pod ňu ani pod most sa nechodí. Schod vyšší ako
   DECK_STEP mech neprejde, ani zdola na plošinu, ani z nej dole. Platí
   to rovnako pre hráča aj nepriateľov.
   ============================================================ */
"use strict";
var DECK_CELL = 6, DECK_STEP = 1;

/* deck = {x, z, w, d, y, gx, gz}: stred, rozmery, výška v strede a sklon */
function addDeck(deck) {
  if (!G.decks) { G.decks = {}; G.deckNear = {}; }
  deck.gx = deck.gx || 0; deck.gz = deck.gz || 0;
  var x0 = Math.floor((deck.x - deck.w / 2) / DECK_CELL), x1 = Math.floor((deck.x + deck.w / 2) / DECK_CELL);
  var z0 = Math.floor((deck.z - deck.d / 2) / DECK_CELL), z1 = Math.floor((deck.z + deck.d / 2) / DECK_CELL);
  for (var i = x0 - 1; i <= x1 + 1; i++) for (var j = z0 - 1; j <= z1 + 1; j++) {
    var key = i * 1000 + j;
    G.deckNear[key] = true; /* aj susedné políčka: odtiaľ sa do plošiny dá naraziť */
    if (i >= x0 && i <= x1 && j >= z0 && j <= z1) (G.decks[key] || (G.decks[key] = [])).push(deck);
  }
  return deck;
}
function dropDeck(deck) {
  Object.keys(G.decks).forEach(function (key) {
    G.decks[key] = G.decks[key].filter(function (d) { return d !== deck; });
  });
}
function deckKey(x, z) { return Math.floor(x / DECK_CELL) * 1000 + Math.floor(z / DECK_CELL); }
/* výška plošiny v bode, −99 = žiadna tam nie je */
function deckH(x, z) {
  var list = G.decks[deckKey(x, z)], best = -99;
  for (var i = 0; list && i < list.length; i++) {
    var d = list[i];
    if (Math.abs(x - d.x) <= d.w / 2 && Math.abs(z - d.z) <= d.d / 2)
      best = Math.max(best, d.y + d.gx * (x - d.x) + d.gz * (z - d.z));
  }
  return best;
}
function onDeck(x, z) { return !!(G.decks && deckH(x, z) > -90); }
/* Koľko z ôsmich bodov po obvode mecha je za hranou plošiny. */
function deckEdges(x, z, rad) {
  if (!G.deckNear[deckKey(x, z)]) return 0;
  var h = terrainH(x, z), up = onDeck(x, z), n = 0;
  for (var i = 0; i < 8; i++) {
    var px = x + Math.sin(i * Math.PI / 4) * rad, pz = z + Math.cos(i * Math.PI / 4) * rad;
    if ((up || onDeck(px, pz)) && Math.abs(terrainH(px, pz) - h) > DECK_STEP) n++;
  }
  return n;
}
/* Krok z (ox, oz) do (x, z) zastaví na hrane, popri nej mech kĺže.
   Kto už cez hranu trčí (náraz ho posunul), smie len dovnútra. */
function keepLevel(ox, oz, x, z, rad) {
  if (!G.decks || (!G.deckNear[deckKey(x, z)] && !G.deckNear[deckKey(ox, oz)])) return [x, z];
  var limit = deckEdges(ox, oz, rad);
  if (deckEdges(x, z, rad) <= limit && Math.abs(terrainH(x, z) - terrainH(ox, oz)) < DECK_STEP * 1.5) return [x, z];
  if (deckEdges(x, oz, rad) <= limit && Math.abs(terrainH(x, oz) - terrainH(ox, oz)) < DECK_STEP * 1.5) return [x, oz];
  if (deckEdges(ox, z, rad) <= limit && Math.abs(terrainH(ox, z) - terrainH(ox, oz)) < DECK_STEP * 1.5) return [ox, z];
  return [ox, oz];
}
/* O koľko stúpa zem na r metrov pred a za mechom; hrana plošiny nie je svah. */
function groundRise(x, z, dirX, dirZ, r) {
  var ahead = terrainH(x + dirX * r, z + dirZ * r), behind = terrainH(x - dirX * r, z - dirZ * r);
  if (G.decks && G.deckNear[deckKey(x, z)]) {
    var h = terrainH(x, z);
    if (Math.abs(ahead - h) > r * 0.45) ahead = h;
    if (Math.abs(behind - h) > r * 0.45) behind = h;
  }
  return ahead - behind;
}

/* ---------- cesta po križovatkách, rampách a mostoch ---------- */
/* prejde mech rovno: popri domoch aj po plošinách? */
function clearPath(x1, z1, x2, z2) {
  if (!clearWay(x1, z1, x2, z2)) return false;
  var len = Math.hypot(x2 - x1, z2 - z1), n = Math.ceil(len / 2.5), was = terrainH(x1, z1);
  var from = deckEdges(x1, z1, 2.2), goal = deckEdges(x2, z2, 2.2); /* oba konce smú byť tesne pri hrane */
  for (var i = 1; i <= n; i++) {
    var x = x1 + (x2 - x1) * i / n, z = z1 + (z2 - z1) * i / n, h = terrainH(x, z);
    if (deckEdges(x, z, 2.2) > (len * i / n < 5 ? from : len * (1 - i / n) < 5 ? goal : 0) || (Math.abs(h - was) > DECK_STEP * 1.5 && (onDeck(x, z) || onDeck(x1, z1)))) return false;
    was = h;
  }
  return true;
}
function streetNet() {
  if (G.streets) return G.streets;
  var c = MAP.city, w = c.cols + 1, net = G.streets = [];
  for (var j = 0; j <= c.rows; j++) for (var i = 0; i < w; i++)
    net.push({ x: c.x + (i - c.cols / 2) * 24, z: c.z + (j - c.rows / 2) * 24, to: [] });
  net.forEach(function (a, n) {
    [n % w < w - 1 ? n + 1 : -1, n + w].forEach(function (m) {
      var b = net[m];
      if (!b || !clearPath(a.x, a.z, b.x, b.z)) return;
      var cost = isWater(a.x, a.z) || isWater(b.x, b.z) ? 40 : 24; /* brodiť sa je pomalšie */
      a.to.push([m, cost]); b.to.push([n, cost]);
    });
  });
  return net;
}
/* Kam má nepriateľ vykročiť, aby sa dostal k (tx, tz): najkratšia cesta
   po križovatkách, z nej najďalší bod, na ktorý vidí. */
function deckWay(e, tx, tz) {
  var net = streetNet(), cost = [], next = [], open = [], n, best = -1;
  net.forEach(function (a, i) { /* od cieľa smerom k nepriateľovi */
    var d = Math.hypot(a.x - tx, a.z - tz);
    cost[i] = d < 36 && clearPath(a.x, a.z, tx, tz) ? d : 1e9;
    if (cost[i] < 1e9) open.push(i);
  });
  if (!open.length) net.forEach(function (a, i) { /* cieľ je nalepený na stene: stačí ku križovatke pri ňom */
    var d = Math.hypot(a.x - tx, a.z - tz);
    if (d < 20 && Math.abs(terrainH(a.x, a.z) - terrainH(tx, tz)) < DECK_STEP) { cost[i] = d; open.push(i); }
  });
  while (open.length) {
    n = 0;
    for (var k = 1; k < open.length; k++) if (cost[open[k]] < cost[open[n]]) n = k;
    var at = open.splice(n, 1)[0];
    net[at].to.forEach(function (edge) {
      if (cost[at] + edge[1] >= cost[edge[0]]) return;
      cost[edge[0]] = cost[at] + edge[1]; next[edge[0]] = at;
      if (open.indexOf(edge[0]) < 0) open.push(edge[0]);
    });
  }
  net.forEach(function (a, i) {
    var d = Math.hypot(a.x - e.x, a.z - e.z);
    if (d > 36 || cost[i] > 1e8 || (best >= 0 && cost[i] + d >= cost[best] + Math.hypot(net[best].x - e.x, net[best].z - e.z))) return;
    if (clearPath(e.x, e.z, a.x, a.z)) best = i;
  });
  if (best < 0) return nextCrossing(e, tx - e.x, tz - e.z);
  for (n = 0; n < 4 && next[best] != null && clearPath(e.x, e.z, net[next[best]].x, net[next[best]].z); n++) best = next[best];
  return [net[best].x, net[best].z];
}

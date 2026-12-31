/* ============================================================
   STEEL LEGION '89 — js/decks.js
   Plošiny, rampy a mosty nad zemou. Klasický skript (globálny rozsah),
   poradie načítania určuje index.html.

   Na mape je na každom mieste jediná výška (terrainH): kde je plošina,
   platí jej vrch, takže pod ňu ani pod most sa nechodí. Schod vyšší ako
   DECK_STEP mech neprejde: nahor vôbec, dole len zoskokom (hopStep).
   Platí to rovnako pre hráča aj nepriateľov.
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
  var h = terrainH(x, z), up = !!MAP.faults || onDeck(x, z), step = MAP.faults ? CLIFF_STEP : DECK_STEP, n = 0;
  for (var i = 0; i < 8; i++) {
    var px = x + Math.sin(i * Math.PI / 4) * rad, pz = z + Math.cos(i * Math.PI / 4) * rad;
    if ((up || onDeck(px, pz)) && Math.abs(terrainH(px, pz) - h) > step) n++;
  }
  return n;
}
/* Krok z (ox, oz) do (x, z) zastaví na hrane, popri nej mech kĺže.
   Kto už cez hranu trčí (náraz ho posunul), smie len dovnútra. */
function keepLevel(ox, oz, x, z, rad) {
  if (!G.decks || (!G.deckNear[deckKey(x, z)] && !G.deckNear[deckKey(ox, oz)])) return [x, z];
  if (MAP.faults) return keepOnCliff(ox, oz, x, z, rad);
  var limit = deckEdges(ox, oz, rad);
  if (deckEdges(x, z, rad) <= limit && Math.abs(terrainH(x, z) - terrainH(ox, oz)) < DECK_STEP * 1.5) return [x, z];
  if (deckEdges(x, oz, rad) <= limit && Math.abs(terrainH(x, oz) - terrainH(ox, oz)) < DECK_STEP * 1.5) return [x, oz];
  if (deckEdges(ox, z, rad) <= limit && Math.abs(terrainH(ox, z) - terrainH(ox, oz)) < DECK_STEP * 1.5) return [ox, z];
  return [ox, oz];
}
/* ZOSKOK. Kto ide popri hrane, len po nej kĺže; kto sa do nej zaprie,
   skočí. Letí rovno na najbližšie miesto, kam sa zmestí celý. */
var HOP_G = 18, HOP_UP = 3.5;
/* ako ďaleko v smere (dx, dz) je to miesto; 0 = niet kam */
function hopSpot(x, z, dx, dz, rad) {
  var h = terrainH(x, z), edge = 0, bump = MAP.faults ? 1.5 : 0.5; /* prírodná hrana je hrboľatá a širšia */
  for (var s = 0.5; s <= (MAP.faults ? 20 : 13); s += 0.5) {
    var px = x + dx * s, pz = z + dz * s, t = terrainH(px, pz);
    if (Math.abs(px) > MAP.w / 2 - 14 || t > h + bump || buildingBlock(px, pz, rad)) return 0;
    if (t < h - (MAP.faults ? 4 : DECK_STEP)) edge = edge || s;
    else if (edge || s > rad + (MAP.faults ? 6 : 2)) return 0;
    if (edge && !deckEdges(px, pz, rad)) return s;
  }
  return 0;
}
/* Volá sa po každom kroku mecha z (ox, oz) do pc; wants = smie skočiť.
   Vráti, kde naozaj je. */
function hopStep(o, ox, oz, pc, rad, dt, wants) {
  var a = o.air;
  if (a) {
    a.vy -= HOP_G * dt;
    if (a.y < WATER_Y && isWater(ox, oz)) a.vy = Math.max(a.vy, -4.5); /* vo vode sa už len ponára */
    a.y += a.vy * dt;
    var step = Math.min(a.left, a.v * dt);
    a.left -= step; ox += a.dx * step; oz += a.dz * step;
    var ground = o === G ? mechBaseY(ox, oz, G.mech.scale) : mechBaseY(ox, oz, o.esc);
    if (a.y <= ground && a.left < 0.01) hopLand(o, ox, ground, oz, a);
    else a.y = Math.max(a.y, ground);
    return [ox, oz];
  }
  var pace = groundPace(o), dx = o.velX / pace, dz = o.velZ / pace;
  if (!wants || !(pace > 0.8) || !G.deckNear[deckKey(ox, oz)]
      || (pc[0] - ox) * dx + (pc[1] - oz) * dz > 0.35 * pace * dt) { o.hopPush = 0; return pc; }
  o.hopPush = (o.hopPush || 0) + dt;
  if (o.hopPush < 0.2) return pc;
  o.hopPush = 0;
  var s = hopSpot(ox, oz, dx, dz, rad);
  if (!s) return pc;
  var y = terrainH(ox, oz), drop = y - terrainH(ox + dx * s, oz + dz * s);
  o.air = { y: y, top: y, vy: HOP_UP, dx: dx, dz: dz, left: s,
    v: s / ((HOP_UP + Math.sqrt(HOP_UP * HOP_UP + 2 * HOP_G * drop)) / HOP_G) };
  return [ox, oz];
}
function hopLand(o, x, y, z, a) {
  var at = new B.Vector3(x, y, z), wet = isWater(x, z), def = o === G ? G.mech : o.def, k = clamp((a.top - y) / 8, 0.3, 1);
  o.air = null; o.hopBend = 0.35 + 0.65 * k;
  spawnDust(x, splashY(o, x, z), z, splashKind(o, x, z), 14, 2.2 * k);
  sndWreck("slam", at, def.tons * (0.4 + 0.4 * k));
  if (o === G) shake = Math.min(0.5, shake + 0.3 * k);
}
/* kolená: vo vzduchu mierne pokrčené, po dopade pruží */
function hopBend(o, crouch, dt) {
  if (o.air) return Math.max(crouch, 0.25);
  if (!(o.hopBend > 0.01)) return crouch;
  o.hopBend *= Math.exp(-dt * 4.5);
  return Math.max(crouch, o.hopBend);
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
      if (!b) return;
      if (!clearPath(a.x, a.z, b.x, b.z)) { hopLink(a, n, b, m); hopLink(b, m, a, n); return; }
      var cost = isWater(a.x, a.z) || isWater(b.x, b.z) ? (MAP.lake.deep ? 55 : 40) : 24; /* brodiť sa je pomalšie */
      a.to.push([m, cost]); b.to.push([n, cost]);
    });
  });
  return net;
}
/* z križovatky a sa na susednú b dá len zoskočiť: hrana iba jedným smerom */
function hopLink(a, n, b, m) {
  if (terrainH(a.x, a.z) - terrainH(b.x, b.z) > DECK_STEP && onDeck(a.x, a.z) && clearWay(a.x, a.z, b.x, b.z)
    && hopEdge(a, b)) b.to.push([n, 30, true]);
}
/* prvá hrana na ceste z a do b vedie dole a pod ňou je miesto */
function hopEdge(a, b) {
  var dx = (b.x - a.x) / 24, dz = (b.z - a.z) / 24, h = terrainH(a.x, a.z);
  for (var s = 1; s < 24; s++) {
    var t = terrainH(a.x + dx * s, a.z + dz * s);
    if (Math.abs(t - h) > DECK_STEP) return t < h && hopSpot(a.x + dx * (s - 3), a.z + dz * (s - 3), dx, dz, 2.4) > 0;
    h = t;
  }
  return false;
}
/* Kam má nepriateľ vykročiť, aby sa dostal k (tx, tz): najkratšia cesta
   po križovatkách, z nej najďalší bod, na ktorý vidí. */
function deckWay(e, tx, tz) {
  var net = streetNet(), cost = [], next = [], hop = [], open = [], n, best = -1;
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
      cost[edge[0]] = cost[at] + edge[1]; next[edge[0]] = at; hop[edge[0]] = edge[2];
      if (open.indexOf(edge[0]) < 0) open.push(edge[0]);
    });
  }
  net.forEach(function (a, i) {
    var d = Math.hypot(a.x - e.x, a.z - e.z);
    if (d > 36 || cost[i] > 1e8 || (best >= 0 && cost[i] + d >= cost[best] + Math.hypot(net[best].x - e.x, net[best].z - e.z))) return;
    if (clearPath(e.x, e.z, a.x, a.z)) best = i;
  });
  if (best < 0) return nextCrossing(e, tx - e.x, tz - e.z);
  if (hop[best] && (e.hopT > G.elapsed || Math.hypot(net[best].x - e.x, net[best].z - e.z) < 4)) {
    e.hopT = G.elapsed + 1.2; best = next[best];
    return [net[best].x, net[best].z];
  }
  for (n = 0; n < 4 && next[best] != null && !hop[best] && clearPath(e.x, e.z, net[next[best]].x, net[next[best]].z); n++) best = next[best];
  return [net[best].x, net[best].z];
}

/* ============================================================
   STEEL LEGION '89 — js/cliffs.js
   Zlomy terénu, skalné steny a masívy. Klasický skript (globálny
   rozsah), poradie načítania určuje index.html.

   Zlom delí mapu naprieč: severná strana je o up metrov vyššie. Hore sa
   dá len tam, kde sa zlom rozloží do svahu (pass), inde je to stena.
   Dole sa z neho dá zoskočiť (hopStep v decks.js). Skalná stena je lomená
   čiara (walls), cez ktorú sa neprejde vôbec, masív (mesas) je to isté
   široké desiatky metrov. Všetko je súčasťou výšky terénu (terrainH),
   takže to kryje výhľad aj paľbu; balvany sú už len na pohľad. Pre
   hráča aj nepriateľov platí rovnako. Mapa s nimi má faults, aj prázdne.
   ============================================================ */
"use strict";
var CLIFF_STEP = 1.7;             /* väčší rozdiel výšok po obvode mecha je stena */
var FAULT_RUN = 7, PASS_RUN = 74; /* koľko metrov má stena zlomu a koľko svah v prechode */
var PASS_HALF = 52;               /* od stredu prechodu po miesto, kde je už všade stena */
var WALL_HALF = 5, WALL_H = 11, MESA_H = 15;
var WAY_CELL = 8;                 /* štvorec siete, po ktorej hľadajú cestu nepriatelia */

/* ---------- tvar ---------- */
/* kde zlom na x leží a na akej dĺžke stúpa */
function faultLine(f, x) { return f.z + 13 * Math.sin(x * 0.019 + f.z) + 5 * Math.sin(x * 0.057 + f.z * 2); }
function faultRun(f, x) {
  var near = 1e9;
  f.at.forEach(function (a) { near = Math.min(near, Math.abs(x - a)); });
  return FAULT_RUN + (PASS_RUN - FAULT_RUN) * smooth01(1 - near / PASS_HALF);
}
function faultRise(x, z) {
  var h = 0;
  MAP.faults.forEach(function (f) {
    h += f.up * clamp((z - faultLine(f, x)) / faultRun(f, x) + 0.5, 0, 1);
  });
  return h;
}
function lineDist(line, x, z) {
  var best = 1e9;
  for (var i = 1; i < line.length; i++) best = Math.min(best, segDist(x, z, line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]));
  return best;
}
function wallDist(x, z) {
  var best = 1e9;
  (MAP.walls || []).forEach(function (w) { best = Math.min(best, lineDist(w, x, z)); });
  return best;
}
/* koľko metrov je bod vnútri masívu (mínus = pred ním); okraj je nerovný */
function mesaIn(x, z) {
  var best = -1e9, wave = 4 * Math.sin(x * 0.061 + z * 0.027) + 2.5 * Math.sin(z * 0.113 - x * 0.048);
  MAP.mesas.forEach(function (m) { best = Math.max(best, m.r + wave - lineDist(m.line, x, z)); });
  return best;
}
function mesaRise(x, z) {
  if (!MAP.mesas || (G && G.mesaNear && !G.mesaNear[deckKey(x, z)])) return 0;
  return MESA_H * clamp(mesaIn(x, z) / FAULT_RUN + 0.5, 0, 1);
}
/* stena sa do terénu nepočíta, kým sa kreslí zem pod ňou */
function wallRise(x, z) {
  if (!G || !G.deckNear || !G.deckNear[deckKey(x, z)]) return 0;
  return WALL_H * clamp((WALL_HALF - wallDist(x, z)) / 1.2, 0, 1);
}
/* oblúk okolo bodu s otvorom na stranu open (0 = sever, π/2 = východ) */
function wallArc(x, z, r, open, gap) {
  var out = [], n = 18, i, a;
  for (i = 0; i <= n; i++) {
    a = open + gap + (2 * Math.PI - 2 * gap) * i / n;
    out.push([x + Math.sin(a) * r, z + Math.cos(a) * r]);
  }
  return out;
}
/* Pred stavbou sveta: prechody sú pri každom spustení misie trochu inde. */
function placeCliffs() {
  if (!MAP.faults) return;
  MAP.faults.forEach(function (f) { f.at = f.pass.map(function (x) { return x + (Math.random() - 0.5) * 50; }); });
  if (!MAP.mesas) return;
  var near = {};
  eachCliffCell(function (x, z, key) { if (mesaIn(x, z) > -FAULT_RUN / 2 - DECK_CELL) near[key] = true; });
  G.mesaNear = near; /* mimo týchto políčok netreba nič počítať */
}
function eachCliffCell(fn) {
  for (var i = Math.floor(-MAP.w / 2 / DECK_CELL); i <= MAP.w / 2 / DECK_CELL; i++)
    for (var j = Math.floor(-MAP.d / 2 / DECK_CELL); j <= MAP.d / 2 / DECK_CELL; j++)
      fn((i + 0.5) * DECK_CELL, (j + 0.5) * DECK_CELL, i * 1000 + j);
}
/* Po stavbe zeme: políčka, kde sa treba na hrany pozerať. */
function markCliffs() {
  if (!MAP.faults) return;
  G.decks = {}; G.deckNear = {};
  var pad = DECK_CELL + 4;
  eachCliffCell(function (x, z, key) {
    if (wallDist(x, z) < WALL_HALF + pad || (MAP.mesas && Math.abs(mesaIn(x, z)) < FAULT_RUN / 2 + pad) || MAP.faults.some(function (f) {
      var run = faultRun(f, x);
      return run < PASS_RUN * 0.6 && Math.abs(z - faultLine(f, x)) < run / 2 + pad;
    })) G.deckNear[key] = true;
  });
  raiseCliffs();
}
/* je v okruhu r nejaká hrana alebo je bod na stene? tam sa nič nesadí ani nestavia */
function rough(x, z, r) { return !!MAP.faults && (deckEdges(x, z, r) > 0 || wallRise(x, z) > 0 || mesaRise(x, z) > 1); }

/* ---------- balvany ---------- */
/* Je ich vyše štyristo; všetky z jedného políčka sú jedna sieť. */
var CLIFF_LUMP = 40;
function raiseCliffs() {
  var keys = Object.keys(ROCKS), lumps = {};
  /* balvan od y0 po y1 široký 2 × r */
  function boulder(x, z, y0, y1, r) {
    if (!rockModelsReady) { greyBoulder(x, z, y0, y1, r); return; }
    var key = keys[Math.floor(Math.random() * keys.length)], size = ROCKS[key], tall = (y1 - y0) / (size[1] + ROCK_BASE);
    var spot = Math.floor(x / CLIFF_LUMP) + ":" + Math.floor(z / CLIFF_LUMP), wide = r / size[0], a = Math.random() * 6.3;
    var tint = ROCK_LOOKS[biomeAt(x, z, terrainH(x, z) - mesaRise(x, z))];
    propShapes[key].forEach(function (part) {
      var lump = lumps[spot] || (lumps[spot] = { mat: part.mat, p: [], n: [], c: [], u: [], i: [] });
      var vd = part.vd, first = lump.p.length / 3, c = Math.cos(a), s = Math.sin(a), k;
      for (k = 0; k < vd.positions.length; k += 3) {
        var px = vd.positions[k] * wide, pz = vd.positions[k + 2] * wide;
        lump.p.push(x + px * c + pz * s, y0 + (ROCK_BASE + vd.positions[k + 1]) * tall, z - px * s + pz * c);
        var nx = vd.normals[k] / wide, ny = vd.normals[k + 1] / tall, nz = vd.normals[k + 2] / wide, l = Math.hypot(nx, ny, nz) || 1;
        lump.n.push((nx * c + nz * s) / l, ny / l, (nz * c - nx * s) / l);
      }
      for (k = 0; k < vd.colors.length; k++) {
        var dye = tint && k % 4 < 3 ? tint(lump.n[first * 3 + Math.floor(k / 4) * 3 + 1])[k % 4] : 1;
        lump.c.push(vd.colors[k] * dye);
      }
      for (k = 0; k < vd.uvs.length; k++) lump.u.push(vd.uvs[k]);
      for (k = 0; k < vd.indices.length; k++) lump.i.push(first + vd.indices[k]);
    });
  }
  function greyBoulder(x, z, y0, y1, r) {
    var m = B.MeshBuilder.CreatePolyhedron("rock", { type: 2, size: 1 }, scene);
    m.position.set(x, (y0 + y1) / 2, z); m.rotation.y = Math.random() * 6.3;
    m.scaling.set(r, (y1 - y0) / 2, r); m.material = MAT.rock; m.parent = worldRoot;
    reg(m, true, true, true); m.freezeWorldMatrix();
  }
  MAP.faults.forEach(function (f) {
    for (var x = -MAP.w / 2 + 4; x < MAP.w / 2 - 2; x += 4.6 + Math.random() * 1.6) {
      var z = faultLine(f, x), run = faultRun(f, x);
      if (run > 24) continue;
      var low = terrainH(x, z - run / 2 - 1), high = terrainH(x, z + run / 2 + 1);
      boulder(x, z + 0.8, low - 2, high + 0.2 - Math.random() * 1.2, 4 + Math.random() * 1.2);
      if (Math.random() < 0.5) boulder(x + 2, z - run / 2 + 0.6, low - 1.5, low + (high - low) * (0.25 + Math.random() * 0.35), 2.2 + Math.random());
    }
  });
  for (var mx = -MAP.w / 2 + 6; MAP.mesas && mx < MAP.w / 2 - 6; mx += 5.6) for (var mz = -MAP.d / 2 + 6; mz < MAP.d / 2 - 6; mz += 5.6) {
    var bx = mx + Math.random() * 2 - 1, bz = mz + Math.random() * 2 - 1;
    if (Math.abs(mesaIn(bx, bz) - 0.6) > 2.9) continue;
    var foot = terrainH(bx, bz) - mesaRise(bx, bz);
    boulder(bx, bz, foot - 2, foot + MESA_H * (0.85 + Math.random() * 0.3), 4.8 + Math.random() * 1.6);
  }
  (MAP.walls || []).forEach(function (w) {
    for (var i = 1; i < w.length; i++) {
      var a = w[i - 1], b = w[i], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4.8));
      for (var k = i === 1 ? 0 : 1; k <= n; k++) {
        var x = a[0] + (b[0] - a[0]) * k / n + Math.random() - 0.5, z = a[1] + (b[1] - a[1]) * k / n + Math.random() - 0.5;
        var g = terrainH(x, z) - wallRise(x, z);
        boulder(x, z, g - 2, g + WALL_H * (0.85 + Math.random() * 0.45), 4.6 + Math.random() * 1.3);
      }
    }
  });
  Object.keys(lumps).forEach(function (spot) {
    var l = lumps[spot], vd = new B.VertexData(), m = new B.Mesh("cliff", scene);
    vd.positions = l.p; vd.normals = l.n; vd.colors = l.c; vd.uvs = l.u; vd.indices = l.i;
    vd.applyToMesh(m);
    m.material = l.mat; m.parent = worldRoot;
    reg(m, false, true, true);
    m.freezeWorldMatrix();
  });
}

/* ---------- pohyb pri hrane ---------- */
/* Krok, ktorý by viedol do steny, sa stočí popri nej; čím kolmejšie do nej
   mech ide, tým je kratší. Kto sa zaprie, zo zlomu skočí (hopStep). */
var CLIFF_TURNS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2];
function keepOnCliff(ox, oz, x, z, rad) {
  var vx = x - ox, vz = z - oz, limit = deckEdges(ox, oz, rad);
  for (var i = 0; i < CLIFF_TURNS.length; i++) {
    var c = Math.cos(CLIFF_TURNS[i]), s = Math.sin(CLIFF_TURNS[i]);
    var px = ox + (vx * c - vz * s) * c, pz = oz + (vz * c + vx * s) * c;
    if (deckEdges(px, pz, rad) <= limit) return [px, pz];
  }
  return [ox, oz];
}
/* prejde mech od (x1, z1) k (x2, z2) rovno? */
function cliffClear(x1, z1, x2, z2) {
  var n = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 2.5);
  for (var i = 1; i <= n; i++) if (rough(x1 + (x2 - x1) * i / n, z1 + (z2 - z1) * i / n, 2.6)) return false;
  return true;
}

/* ---------- cesta pre nepriateľov ---------- */
/* Sieť štvorcov: kde sa dá stáť, kam sa z nich dá prejsť a kde zoskočiť. */
function cliffNet() {
  if (G.cliffNet) return G.cliffNet;
  var w = Math.floor((MAP.w - 28) / WAY_CELL), h = Math.floor((MAP.d - 28) / WAY_CELL);
  var net = G.cliffNet = { w: w, h: h, x0: -w * WAY_CELL / 2, z0: -h * WAY_CELL / 2, free: new Uint8Array(w * h), drop: {}, routes: [] };
  for (var c = 0; c < w * h; c++) {
    var p = cellAt(c);
    net.free[c] = rough(p[0], p[1], 2.7) ? 0 : isWater(p[0], p[1]) ? 2 : 1;
  }
  for (c = 0; c < w * h; c++) { /* zo severného okraja zlomu dole na juh */
    if (!net.free[c] || net.free[c - w]) continue;
    for (var k = 2; k < 4; k++) if (net.free[c - k * w]) {
      var a = cellAt(c), b = cellAt(c - k * w);
      if (terrainH(a[0], a[1]) - terrainH(b[0], b[1]) > 4 && hopSpot(a[0], a[1] + 2, 0, -1, 2.4)) (net.drop[c - k * w] || (net.drop[c - k * w] = [])).push(c);
      break;
    }
  }
  return net;
}
function cellAt(c) { var n = G.cliffNet; return [n.x0 + (c % n.w + 0.5) * WAY_CELL, n.z0 + (Math.floor(c / n.w) + 0.5) * WAY_CELL]; }
/* najbližší štvorec, na ktorom sa dá stáť, v tej istej výške */
function freeCell(x, z) {
  var n = cliffNet(), i = clamp(Math.floor((x - n.x0) / WAY_CELL), 0, n.w - 1), j = clamp(Math.floor((z - n.z0) / WAY_CELL), 0, n.h - 1);
  var best = -1, score = 1e9, y = terrainH(x, z);
  for (var a = Math.max(0, i - 2); a <= Math.min(n.w - 1, i + 2); a++) for (var b = Math.max(0, j - 2); b <= Math.min(n.h - 1, j + 2); b++) {
    var c = b * n.w + a;
    if (!n.free[c]) continue;
    var p = cellAt(c), s = Math.hypot(p[0] - x, p[1] - z) + 4 * Math.max(0, Math.abs(terrainH(p[0], p[1]) - y) - 1.5);
    if (s < score) { score = s; best = c; }
  }
  return best;
}
/* Z každého štvorca ďalší krok k cieľu; posledné ciele si pamätá. */
function cliffRoute(goal) {
  var net = cliffNet(), w = net.w, found = net.routes.filter(function (r) { return r.goal === goal; })[0];
  if (found) return found;
  var cost = new Int32Array(w * net.h).fill(1e9), next = new Int32Array(w * net.h).fill(-1), queue = [[goal]], at, d;
  cost[goal] = 0;
  function reach(from, to, price) {
    if (cost[to] <= price) return;
    cost[to] = price; next[to] = from;
    (queue[price] || (queue[price] = [])).push(to);
  }
  for (d = 0; d < queue.length; d++) while (queue[d] && queue[d].length) {
    at = queue[d].pop();
    if (cost[at] < d) continue;
    var x = at % w, z = Math.floor(at / w);
    for (var i = -1; i < 2; i++) for (var j = -1; j < 2; j++) {
      if ((!i && !j) || x + i < 0 || x + i >= w || z + j < 0 || z + j >= net.h) continue;
      var n = at + i + j * w;
      if (net.free[n] && (!i || !j || (net.free[at + i] && net.free[at + j * w]))) reach(at, n, d + (i && j ? 3 : 2) * net.free[n]);
    }
    (net.drop[at] || []).forEach(function (up) { reach(at, up, d + 7); });
  }
  found = { goal: goal, next: next };
  net.routes.unshift(found); net.routes.length = Math.min(net.routes.length, 6);
  return found;
}
/* Kam má nepriateľ vykročiť, aby sa dostal k (tx, tz). */
function cliffWay(e, tx, tz) {
  var from = freeCell(e.x, e.z), goal = freeCell(tx, tz);
  if (from < 0 || goal < 0 || from === goal) return [tx, tz];
  var next = cliffRoute(goal).next, w = G.cliffNet.w, best = cellAt(from), c = from;
  if (next[c] < 0) return [tx, tz];
  for (var n = 0; n < 9 && next[c] >= 0; n++) {
    var to = cellAt(next[c]);
    if (c - next[c] > w + 1) { /* ďalej sa už len skáče */
      if (n && Math.hypot(best[0] - e.x, best[1] - e.z) > 5) return best;
      e.hopT = G.elapsed + 1.2;
      return to;
    }
    if (!cliffClear(e.x, e.z, to[0], to[1])) break;
    best = to; c = next[c];
  }
  return best;
}

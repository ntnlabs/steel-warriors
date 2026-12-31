/* ============================================================
   STEEL LEGION '89 — js/forest.js
   Kreslenie lesa po dávkach. Klasický skript (globálny rozsah),
   poradie načítania určuje index.html.

   V hustom lese sú tisíce stromov. Stojace stromy preto obraz,
   žiara ani tieň neberú po jednom: ich mriežky (inForest) sú len na
   zásahy, kreslí ich pár spoločných dávok s maticami viditeľných
   stromov. Ďalej od kamery majú dávky redšiu korunu a hrubo tesaný
   kmeň. Vyvrátený strom z lesa odíde (uproot) a kreslí sa sám.
   ============================================================ */
"use strict";
var FOREST_FAR = 205;       /* ďalej ako TREE_LOD aj táto hranica: najredšia koruna */
var FOREST_STEP = 1.5, FOREST_TURN = 0.05; /* o koľko sa kamera pohne, kým sa výber obnoví */
var forest = { trees: [], batches: {}, sorted: null, eye: null, look: null, sun: null };

/* dávka jedného tvaru; kind: img = obraz, glow = len do žiary, cast = len tieň */
function forestBatch(key, kind) {
  var id = kind + "|" + key, b = forest.batches[id];
  if (b) return b;
  var src = treeShapes[key], m = new B.Mesh("forest_" + key, scene);
  src.treeData.applyToMesh(m); /* vlastná geometria: matice inštancií sú uložené v nej */
  m.material = src.material; m.receiveShadows = kind === "img"; m.isPickable = false;
  m.alwaysSelectAsActiveMesh = m.doNotSyncBoundingInfo = true;
  m.freezeWorldMatrix(); m.setEnabled(false);
  if (kind !== "img") m.layerMask = 0;
  m.nearTree = kind === "img"; /* v žiare ho zastúpi najredší */
  if (kind === "cast") shadows.addShadowCaster(m, false);
  return forest.batches[id] = { mesh: m, kind: kind, data: null, n: 0 };
}
function forestPut(b, tree) {
  if (!b.data || (b.n + 1) * 16 > b.data.length) {
    var bigger = new Float32Array(Math.max(1024, (b.data ? b.data.length : 0) * 2));
    if (b.data) bigger.set(b.data);
    b.data = bigger; b.fresh = true;
  }
  b.data.set(tree.at, b.n++ * 16);
}
function forestSend(kinds) {
  Object.keys(forest.batches).forEach(function (id) {
    var b = forest.batches[id];
    if (kinds.indexOf(b.kind) < 0) return;
    b.mesh.setEnabled(b.n > 0);
    if (!b.n) return;
    if (b.fresh) { b.mesh.thinInstanceSetBuffer("matrix", b.data, 16, false); b.fresh = false; }
    b.mesh.thinInstanceCount = b.n;
    b.mesh.thinInstanceBufferUpdated("matrix");
  });
}
function forestEmpty(kinds) {
  Object.keys(forest.batches).forEach(function (id) { if (kinds.indexOf(forest.batches[id].kind) >= 0) forest.batches[id].n = 0; });
}

/* Tieň vzdialených a vyvrátených stromov má vlastné programy; bez tohto by
   sa prekladali až pri prvom strome a hra by trhla. Vráti, či sú hotové. */
function warmTreeShadows() {
  return Object.keys(treeShapes).map(function (key) {
    return [0, 1].map(function (many) { /* po jednom a v dávke */
      var m = treeShapes[key];
      m.forcedInstanceCount = many;
      var ok = shadows.isReady(m.subMeshes[0], true, false);
      m.forcedInstanceCount = 0;
      return ok;
    }).every(Boolean);
  }).every(Boolean);
}
/* strom z modelu sa prihlási do lesa; volá sa, keď už má mriežky na mieste */
function plantInForest(d) {
  var kids = d.mesh.getChildMeshes(), m = kids[0].getWorldMatrix().m;
  kids.forEach(function (k) { k.inForest = true; });
  d.forest = { d: d, x: d.x, z: d.z, y: m[13] + d.top / 2, r: d.top * 0.75, at: Float32Array.from(m),
    trunk: d.model + ".trunk", crown: d.kind === "cactus" ? null : d.model + (d.snowy ? ".snow" : ".crown"), far: 0 };
  forest.trees.push(d.forest); forest.sorted = null;
}
function uproot(d) {
  if (!d.forest) return;
  forest.trees.splice(forest.trees.indexOf(d.forest), 1);
  d.forest = forest.eye = forest.sun = null;
}
function clearForest() {
  forest.trees = []; forest.sorted = forest.eye = forest.sun = null;
  forestEmpty(["img", "glow", "cast"]); forestSend(["img", "glow", "cast"]);
}

/* Vyberie stromy v zábere (s okrajom, aby stačilo raz za pár krokov) a
   rozdelí ich podľa vzdialenosti; bližšie sa kreslia prvé. */
function drawForest() {
  if (!forest.trees.length) return;
  var eye = camera.globalPosition, look = camera.getDirection(B.Axis.Z);
  if (forest.eye && B.Vector3.DistanceSquared(eye, forest.eye) < FOREST_STEP * FOREST_STEP
    && Math.abs(camera.fov - forest.fov) < 0.02 && forest.glow === glow.isEnabled && B.Vector3.Dot(look, forest.look) > Math.cos(FOREST_TURN)) return;
  if (!forest.sorted || B.Vector3.DistanceSquared(eye, forest.sorted) > 100) {
    forest.trees.forEach(function (t) { t.far = (t.x - eye.x) * (t.x - eye.x) + (t.z - eye.z) * (t.z - eye.z); });
    forest.trees.sort(function (a, b) { return a.far - b.far; });
    forest.sorted = eye.clone();
  }
  forest.eye = eye.clone(); forest.look = look; forest.fov = camera.fov; forest.glow = glow.isEnabled;
  forestEmpty(["img", "glow"]);
  var sides = scene.frustumPlanes, trees = forest.trees;
  for (var i = 0; i < trees.length; i++) {
    var t = trees[i], dx = t.x - eye.x, dz = t.z - eye.z, dist = Math.sqrt(dx * dx + dz * dz);
    var pad = t.r + FOREST_STEP + dist * FOREST_TURN * 1.5, out = false;
    for (var k = 0; k < sides.length && !out; k++) {
      var s = sides[k];
      out = s.normal.x * t.x + s.normal.y * t.y + s.normal.z * t.z + s.d < -pad;
    }
    if (out) continue;
    var how = dist < TREE_LOD ? "" : dist < FOREST_FAR ? ".far" : ".farther";
    forestPut(forestBatch(t.trunk + (how ? ".far" : ""), "img"), t);
    if (t.crown) forestPut(forestBatch(t.crown + how, "img"), t);
    if (!glow.isEnabled) continue;
    /* do žiary, kde strom len zakrýva svetlá za sebou, stačí najredší aj blízky */
    forestPut(forestBatch(t.trunk + ".far", "glow"), t);
    if (t.crown) forestPut(forestBatch(t.crown + ".farther", "glow"), t);
  }
  forestSend(["img", "glow"]);
}
/* tiene stojacich stromov v dosahu tieňovej mapy okolo hráča; volá sa až
   z nej, keď už poznáme jej štvorec */
function castForest() {
  if (forest.sun && Math.hypot(G.px - forest.sun[0], G.pz - forest.sun[1]) < 8 && Math.abs(G.time - forest.sun[2]) < 0.2) return;
  forest.sun = [G.px, G.pz, G.time];
  forestEmpty(["cast"]);
  forest.trees.forEach(function (t) {
    var dist = Math.hypot(t.x - G.px, t.z - G.pz), far = dist > 40 ? ".far" : "";
    if (dist > 115) return;
    for (var i = 2; i < 6; i++) /* do štvorca tieňovej mapy; 12 m = kým sa výber obnoví */
      if (shadowSides[i].normal.x * t.x + shadowSides[i].normal.y * t.y + shadowSides[i].normal.z * t.z + shadowSides[i].d < -t.r - 12) return;
    forestPut(forestBatch(t.trunk + far, "cast"), t);
    if (t.crown) forestPut(forestBatch(t.crown + far, "cast"), t);
  });
  forestSend(["cast"]);
}

/* Kmeň do diaľky: päťboká rúrka po pätu koruny. Obrys z diaľky sedí,
   konáre sú aj tak v listí. */
function farTrunk(vd, height) {
  var p = vd.positions, n = p.length / 3, SIDES = 5, rows = [], i, k;
  var uv = [1, 1, 0, 0], tint = [0, 0, 0, 0];
  for (i = 0; i < n; i++) {
    for (k = 0; k < 2; k++) { uv[k] = Math.min(uv[k], vd.uvs[i * 2 + k]); uv[k + 2] = Math.max(uv[k + 2], vd.uvs[i * 2 + k]); }
    for (k = 0; k < 4; k++) tint[k] += (vd.colors.length ? vd.colors[i * 4 + k] : 1) / n;
  }
  var was = [0, 0];
  [0, 0.12, 0.35, 0.6, 0.85].forEach(function (share) { /* rez kmeňom: stred a polomer v tejto výške */
    var y = share * height, near = [], lo = 1e9;
    for (i = 0; i < n; i++) lo = Math.min(lo, Math.abs(p[i * 3 + 1] - y) + Math.hypot(p[i * 3] - was[0], p[i * 3 + 2] - was[1]) * 0.5);
    for (i = 0; i < n; i++) if (Math.abs(p[i * 3 + 1] - y) + Math.hypot(p[i * 3] - was[0], p[i * 3 + 2] - was[1]) * 0.5 < lo + 0.3) near.push(i);
    var cx = 0, cz = 0, r = 0;
    near.forEach(function (j) { cx += p[j * 3] / near.length; cz += p[j * 3 + 2] / near.length; });
    near.forEach(function (j) { r += Math.hypot(p[j * 3] - cx, p[j * 3 + 2] - cz) / near.length; });
    rows.push([cx, y, cz, rows.length ? Math.min(r, rows[rows.length - 1][3]) : r]); was = [cx, cz];
  });
  var out = new B.VertexData();
  out.positions = []; out.normals = []; out.uvs = []; out.colors = []; out.indices = [];
  rows.forEach(function (row, j) {
    for (k = 0; k <= SIDES; k++) {
      var a = k / SIDES * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      out.positions.push(row[0] + c * row[3], row[1], row[2] + s * row[3]);
      out.normals.push(c, 0, s);
      out.uvs.push(uv[0] + (uv[2] - uv[0]) * (0.1 + 0.8 * k / SIDES), uv[1] + (uv[3] - uv[1]) * (0.1 + 0.8 * j / (rows.length - 1)));
      out.colors.push(tint[0], tint[1], tint[2], 1);
      if (j && k < SIDES) {
        var q = j * (SIDES + 1) + k, w = q - SIDES - 1;
        out.indices.push(w, q, q + 1, w, q + 1, w + 1);
      }
    }
  });
  return out;
}
/* ďaleké podoby všetkých druhov; po načítaní modelov */
function thinForest() {
  Object.keys(treeShapes).forEach(function (key) {
    var src = treeShapes[key];
    if (/\.(crown|snow)$/.test(key)) treeShape(key + ".farther", farCrown(treeShapes[key + ".far"].treeData), src.material);
    else if (/\.trunk$/.test(key)) {
      var name = key.slice(0, -6), slim = TREE_MODELS.conifer.indexOf(name) >= 0 || TREE_MODELS.broadleaf.indexOf(name) >= 0;
      treeShape(key + ".far", slim ? farTrunk(src.treeData, treeHeight[name] * (/^con/.test(name) ? 0.9 : 0.62)) : src.treeData, src.material);
    }
  });
}

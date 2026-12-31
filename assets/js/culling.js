/* ============================================================
   STEEL LEGION '89 — js/culling.js
   Šetrenie grafiky: nekreslí sa to, čo na obraze aj tak nevidno.
   Klasický skript (globálny rozsah), poradie načítania určuje index.html.

   Mech má okolo sto dielov a kreslí sa až trikrát (obraz, žiara, tieň).
   V meste ich väčšina stojí celá za domami. Na obraze sa tým nesmie
   zmeniť ani bod: keď sa to nedá povedať naisto, mech sa kreslí.
   ============================================================ */
"use strict";
/* Kváder, ktorý je celý schovaný v dome, nech sa naň pozeráš odkiaľkoľvek:
   [podiel pôdorysu, podiel výšky]. Zmerané na modeloch. */
var SOLID = {
  farm_01: [0.9, 0.6], farm_02: [0.9, 0.6],
  tower_01: [0.8, 1], tower_02: [0.86, 0.84], tower_03: [0.8, 0.35], low_01: [0.8, 0.9], low_02: [0.86, 0.84]
}, SOLID_HOUSE = [0.97, 1];

/* obal mecha: polomer a výška od päty, s rezervou na krok, otočenie veže a spätný ráz */
function wrapMech(e) {
  var at = e.refs.pivot.getAbsolutePosition(), r = 0, top = 0, outline = [];
  e.refs.pivot.getChildMeshes().forEach(function (m) {
    if (m.name === "beam" || m.isShade) return; /* kužeľ svetla siaha ďaleko pred mecha a spoza rohu ho vidno */
    m.ofMech = e;
    if (m.isOutline) outline.push(m);
    m.computeWorldMatrix(true);
    m.getBoundingInfo().boundingBox.vectorsWorld.forEach(function (v) {
      r = Math.max(r, Math.hypot(v.x - at.x, v.z - at.z)); top = Math.max(top, v.y - at.y);
    });
  });
  e.wrap = { r: r + 1.2, top: top + 1.2, outline: outline };
}
/* Kryje JEDEN dom všetkých osem rohov obalu? Obal aj kváder sú vypuklé,
   takže potom kryje aj všetko medzi nimi. */
function behindHouse(e, eye) {
  var p = e.refs.pivot.position, dx = p.x - eye.x, dz = p.z - eye.z, far = Math.hypot(dx, dz), r = e.wrap.r;
  if (far < r + 6) return false;
  dx *= r / far; dz *= r / far;
  var y = [p.y - 0.3, p.y + e.wrap.top], list = houses();
  for (var i = 0; i < list.length; i++) {
    var d = list[i];
    if (d.dead || !d.model || d.convoy) continue;
    var wx = d.x - eye.x, wz = d.z - eye.z, along = (wx * dx + wz * dz) / r;
    if (along < 0 || along > far || Math.abs(wx * dz - wz * dx) / r > r + 12) continue;
    var s = SOLID[d.model] || SOLID_HOUSE, base = d.mesh.position.y;
    var hw = d.w / 2 * s[0], hd = d.d / 2 * s[0], top = base + d.h * s[1], a = toLocal(d, eye.x, eye.z);
    if (Math.abs(a[0]) < d.w / 2 + 1 && Math.abs(a[1]) < d.d / 2 + 1) continue; /* kamera pri stene či v dome */
    var hidden = true;
    for (var c = 0; c < 8 && hidden; c++) {
      var u = c & 1 ? 1 : -1, v = c & 2 ? 1 : -1;
      var b = toLocal(d, p.x + dx * u + dz * v, p.z + dz * u - dx * v);
      hidden = crossesBox(a[0], eye.y, a[1], b[0], y[c >> 2], b[1], hw, base - 0.3, top, hd);
    }
    if (hidden) return true;
  }
  return false;
}
/* úsečka A–B a kváder so stredom v osi, ±hw × y0..y1 × ±hd */
function crossesBox(ax, ay, az, bx, by, bz, hw, y0, y1, hd) {
  var t0 = 0, t1 = 1;
  function slab(a, b, lo, hi) {
    var d = b - a;
    if (Math.abs(d) < 1e-6) return a >= lo && a <= hi;
    var p = (lo - a) / d, q = (hi - a) / d;
    t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
    return t0 <= t1;
  }
  return slab(ax, bx, -hw, hw) && slab(ay, by, y0, y1) && slab(az, bz, -hd, hd);
}
/* Schovaný mech sa vynechá z obrazu aj zo žiary, tieň hádže ďalej. Stojace
   stromy kreslí po dávkach forest.js. */
var seenMeshes = { data: [], length: 0 };
function hideUnseen() {
  var some = false;
  if (glow.mainTexture) glow.mainTexture.getCustomRenderList = glowList; /* pri zmene okna vzniká nová */
  if (G && G.enemies) G.enemies.forEach(function (e) {
    if (!e.wrap) wrapMech(e);
    e.unseen = !e.fallen && !e.dead && behindHouse(e, camera.globalPosition);
    some = some || e.unseen;
  });
  drawForest();
  var n = 0, all = scene.meshes, seen = seenMeshes.data;
  for (var i = 0; i < all.length; i++) if (!all[i].inForest && !(some && all[i].ofMech && all[i].ofMech.unseen)) seen[n++] = all[i];
  seen.length = seenMeshes.length = n;
}
scene.getActiveMeshCandidates = function () { hideUnseen(); return seenMeshes; };

/* Žiara: z nepriateľa sa kreslia svietiace diely, ostatné nahradí obrys. */
function glowList(layer, list, count) {
  var out = [], i, m;
  for (i = 0; i < count; i++) {
    m = list[i];
    if (deep.on && B.Vector3.Distance(m.getBoundingInfo().boundingSphere.centerWorld, camera.position) > 34) continue; /* cez vodu ďaleké neóny nevidno */
    if (!(m.outlined && m.ofMech) && !m.nearTree && !m.isShade) out.push(m);
  }
  Object.keys(forest.batches).forEach(function (id) {
    var b = forest.batches[id];
    if (b.kind === "glow" && b.n) out.push(b.mesh);
  });
  if (G && G.enemies) G.enemies.forEach(function (e) {
    if (!e.unseen && e.wrap && e.refs.pivot.isEnabled()) e.wrap.outline.forEach(function (o) {
      if (!o.isDisposed() && o.isEnabled() && o.isInFrustum(scene.frustumPlanes)) out.push(o);
    });
  });
  return out;
}

/* Tieň: čo leží mimo štvorca, ktorý tieňová mapa pokrýva, tam nič nenakreslí. */
var shadowSides = [0, 1, 2, 3, 4, 5].map(function () { return new B.Plane(0, 0, 0, 0); });
shadows.getShadowMap().getCustomRenderList = function (layer, list) {
  B.Frustum.GetPlanesToRef(shadows.getTransformMatrix(), shadowSides);
  if (G && forest.trees.length) castForest();
  return list.filter(function (m) {
    if (m.hasThinInstances) return true; /* les: vybral castForest */
    if (m.ofMech && m.ofMech.unseen) m.computeWorldMatrix(); /* v obraze sa vynechal, polohu má starú */
    var ball = m.getBoundingInfo().boundingSphere, c = ball.centerWorld, r = ball.radiusWorld;
    for (var i = 2; i < 6; i++) if (shadowSides[i].dotCoordinate(c) < -r) return false; /* bez prednej a zadnej roviny */
    return true;
  });
};

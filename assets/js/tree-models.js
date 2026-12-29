/* ============================================================
   STEEL LEGION '89 — js/tree-models.js
   Hotové 3D modely stromov a kríkov (glTF, assets/models/trees/).
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html.

   Každý druh je v pamäti raz, na mape stoja jeho inštancie: kmeň a
   koruna na spoločnom uzle. Diely majú počiatok na zemi v osi kmeňa,
   1 = 1 m. Kde rastú, určuje buildVegetation(), pád robí fallTree()
   (obe vo world.js). Keď sa modely nenačítajú (alebo s ?stary),
   postavia sa stromy po starom z kužeľov a gúľ.
   ============================================================ */
"use strict";
var TREE_MODELS = {
  conifer: ["conifer_01", "conifer_02", "conifer_03"],       /* smrek, borovica, jedľa */
  broadleaf: ["broadleaf_01", "broadleaf_02", "broadleaf_03"], /* dub, breza, jesenný javor */
  palm: ["palm"], cactus: ["cactus"],
  shrub: ["shrub_01", "shrub_02", "shrub_03"],               /* borievka, lieska, šípka */
  broken: ["stump", "roots"]
};
/* kôra v spoločnej textúre (stĺpec horného radu), 0 = hnedá */
var TREE_BARK = { broadleaf_02: 1, palm: 2, cactus: 3 };
var STUMP_CUT = 0.47; /* výška lomu na modeli pňa */
var TREE_LOD = 95;    /* ďalej má koruna tretinu väčších listov */
var treeShapes = {};  /* "druh.diel" -> predloha pre inštancie */
var treeMats = {}, treeHeight = {};

/* predloha: sama sa nekreslí, len jej inštancie */
function sourceMesh(name, vd, mat) {
  var m = new B.Mesh(name, scene);
  vd.applyToMesh(m);
  m.material = mat; m.receiveShadows = true;
  m.setEnabled(false);
  return m;
}
function treeShape(key, vd, mat) {
  var m = treeShapes[key] = sourceMesh("tree_" + key, vd, mat);
  m.treeData = vd;
  return m;
}
/* Rozoberie načítaný súbor (stromy, domy aj drobnosti): take(sieť, tvar, materiál).
   Materiál rovnakého mena sa vezme raz do mats, zvyšok súboru sa uvoľní. */
function takeModel(container, mats, take) {
  container.addAllToScene();
  container.meshes.forEach(function (mesh) {
    if (!mesh.getTotalVertices()) return;
    var vd = B.VertexData.ExtractFromMesh(mesh, true), mat = mats[mesh.material.name], i;
    /* glTF má x naopak ako hra (rovnako ako pri mechoch) */
    for (i = 0; i < vd.positions.length; i += 3) { vd.positions[i] *= -1; vd.normals[i] *= -1; }
    if (vd.colors.length < vd.positions.length / 3 * 4) {
      var c = [];
      for (i = 0; i < vd.colors.length; i += 3) c.push(vd.colors[i], vd.colors[i + 1], vd.colors[i + 2], 1);
      vd.colors = c;
    }
    if (!mat) {
      mat = mats[mesh.material.name] = mesh.material;
      mat.sideOrientation = B.Material.CounterClockWiseSideOrientation;
      mat.maxSimultaneousLights = MAX_SIM_LIGHTS;
      container.materials.splice(container.materials.indexOf(mat), 1);
      mat.getActiveTextures().forEach(function (t) { container.textures.splice(container.textures.indexOf(t), 1); });
    }
    take(mesh, vd, mat);
  });
  container.dispose();
}
/* kópia tvaru; edit(p, uv, i) môže posunúť vrchol, keep(p, i) vyradiť trojuholník */
function reshape(vd, edit, keep) {
  var out = new B.VertexData();
  out.positions = Array.from(vd.positions); out.normals = vd.normals; out.colors = vd.colors;
  out.uvs = Array.from(vd.uvs);
  out.indices = !keep ? vd.indices : Array.from(vd.indices).filter(function (_, k, all) {
    return keep(vd.positions, all[k - k % 3]);
  });
  if (edit) for (var i = 0; i < out.positions.length / 3; i++) edit(out.positions, out.uvs, i);
  return out;
}
/* riedka koruna do diaľky: každý tretí list, o to väčší */
function farCrown(vd) {
  var n = vd.positions.length / 3, root = [], i, leaves = {}, order = 0;
  for (i = 0; i < n; i++) root[i] = i;
  function find(a) { while (root[a] !== a) a = root[a] = root[root[a]]; return a; }
  for (i = 0; i < vd.indices.length; i += 3) {
    root[find(vd.indices[i + 1])] = find(vd.indices[i]);
    root[find(vd.indices[i + 2])] = find(vd.indices[i]);
  }
  for (i = 0; i < n; i++) {
    var l = leaves[find(i)] || (leaves[find(i)] = { n: 0, at: [0, 0, 0], keep: order++ % 3 === 0 });
    l.n++;
    for (var k = 0; k < 3; k++) l.at[k] += vd.positions[i * 3 + k];
  }
  return reshape(vd, function (p, uv, i) {
    var l = leaves[find(i)];
    for (var k = 0; k < 3; k++) { var c = l.at[k] / l.n; p[i * 3 + k] = c + (p[i * 3 + k] - c) * 1.6; }
  }, function (p, i) { return leaves[find(i)].keep; });
}
function crownShape(key, vd, mat) {
  treeShape(key, vd, mat).addLODLevel(TREE_LOD, treeShape(key + ".far", farCrown(vd), mat));
}
function takeTreeModel(name, container) {
  takeModel(container, treeMats, function (mesh, vd, mat) {
    if (/crown/.test(mesh.name)) crownShape(name + ".crown", vd, mat); else treeShape(name + ".trunk", vd, mat);
    treeHeight[name] = Math.max(treeHeight[name] || 0, mesh.getBoundingInfo().maximum.y);
  });
}
/* zasnežené ihličie: svetlé konce listov v textúre zbelejú */
function snowyCrowns() {
  var leaf = treeMats["SL foliage"], tex = leaf.albedoTexture, size = tex.getSize();
  return tex.readPixels().then(function (px) {
    px = new Uint8Array(px.buffer.slice(px.byteOffset, px.byteOffset + px.byteLength));
    for (var i = 0; i < px.length; i += 4) {
      var t = clamp((Math.max(px[i], px[i + 1], px[i + 2]) - 78) / 45, 0, 1) * 0.92;
      px[i] += (232 - px[i]) * t; px[i + 1] += (240 - px[i + 1]) * t; px[i + 2] += (247 - px[i + 2]) * t;
    }
    var snowy = B.RawTexture.CreateRGBATexture(px, size.width, size.height, scene, true, false,
      B.Texture.TRILINEAR_SAMPLINGMODE);
    snowy.hasAlpha = true;
    var mat = leaf.clone("SL snowy"); mat.albedoTexture = snowy;
    TREE_MODELS.conifer.forEach(function (name) {
      crownShape(name + ".snow", treeShapes[name + ".crown"].treeData, mat);
    });
  });
}
/* Všetko alebo nič: keď chýba čo i len jeden súbor, zostanú staré stromy. */
function loadTreeModels() {
  if (testParam("stary") !== null) return Promise.resolve();
  var names = [].concat.apply([], Object.keys(TREE_MODELS).map(function (k) { return TREE_MODELS[k]; }));
  return Promise.all(names.map(function (name) {
    return B.SceneLoader.LoadAssetContainerAsync(MODEL_DIR + "trees/", name + ".glb" + MODEL_VER, scene);
  })).then(function (all) {
    all.forEach(function (c, i) { takeTreeModel(names[i], c); });
    return snowyCrowns();
  }).then(function () { thinForest(); treeModelsReady = true; })
    .catch(function (err) { if (window.console) console.warn("stromy:", err); });
}
var treeModelsReady = false;

/* inštancia dielu na uzle; above = len časť nad touto výškou (zlomený strom) */
function hangTreePart(key, parent, above) {
  var src = treeShapes[key];
  if (above) {
    var cutKey = key + ">" + above, crown = !/trunk$/.test(key);
    if (!treeShapes[cutKey]) {
      var vd = reshape(src.treeData, crown ? null : function (p, uv, i) {
        var y = p[i * 3 + 1], r = Math.hypot(p[i * 3], p[i * 3 + 2]);
        if (y >= above) return;
        p[i * 3 + 1] = above; /* koreňové nábehy ostali na pni */
        if (r > 0.26) { p[i * 3] *= 0.26 / r; p[i * 3 + 2] *= 0.26 / r; }
      }, crown ? function (p, i) { return p[i * 3 + 1] > above; } : null);
      if (crown) crownShape(cutKey, vd, src.material); else treeShape(cutKey, vd, src.material);
    }
    src = treeShapes[cutKey];
  }
  var m = src.createInstance(key);
  m.parent = parent; m.position.y = -(above || 0);
  m.metadata = {};
  return m;
}
/* peň (cut = výška lomu) alebo koreňový bal s kôrou daného druhu */
function treeBrokenPart(name, cut) {
  var bark = TREE_BARK[name] || 0, what = cut ? "stump" : "roots", key = what + "." + bark + "." + cut;
  if (!treeShapes[key]) {
    var src = treeShapes[what + ".trunk"];
    treeShape(key, reshape(src.treeData, function (p, uv, i) {
      if (uv[i * 2] < 0.25 && uv[i * 2 + 1] < 0.25) uv[i * 2] += bark * 0.25;
      if (cut && p[i * 3 + 1] > 0.25) p[i * 3 + 1] += cut - STUMP_CUT;
    }), src.material);
  }
  return treeShapes[key].createInstance(what);
}
/* Tieň vrhajú len stromy, domy, skaly a autá v dosahu tieňovej mapy okolo hráča. */
var treeShadowAt = null;
function castTree(d, on) {
  d.casts = on;
  d.mesh.getChildMeshes().concat(d.stump || []).forEach(function (m) {
    if (on) shadows.addShadowCaster(m, false); else shadows.removeShadowCaster(m, false);
  });
}
function updateTreeShadows() {
  if (!treeModelsReady && !buildingModelsReady && !rockModelsReady) return;
  if (treeShadowAt && Math.hypot(G.px - treeShadowAt[0], G.pz - treeShadowAt[1]) < 12) return;
  treeShadowAt = [G.px, G.pz];
  G.destructibles.concat(G.rocks, G.cars).forEach(function (d) {
    if (!d.model || d.forest) return; /* stojace stromy: castForest */
    var near = Math.hypot(d.x - G.px, d.z - G.pz) < 115;
    if (near !== !!d.casts) castTree(d, near);
  });
}

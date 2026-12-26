/* ============================================================
   STEEL LEGION '89 — js/prop-models.js
   Hotové 3D modely skál a drobností (glTF, assets/models/rocks/
   a assets/models/props/). Klasický skript (globálny rozsah),
   poradie načítania určuje index.html.

   Každý model je v pamäti raz, na mape stoja jeho inštancie. Debna,
   sud a blok majú počiatok v strede, ostatné na zemi; predok na +Z,
   1 = 1 m. Kde čo stojí, určuje world.js, konvoj enemies.js. Keď sa
   modely nenačítajú (alebo s ?stary), postavia sa staré tvary.
   ============================================================ */
"use strict";
/* polomer pri zemi, do ktorého mech narazí, a výška (pri mierke 1) */
var ROCKS = { rock_01: [1.75, 2], rock_02: [1.9, 2.6], rock_03: [1.55, 3] }, PILES = ["pile_01", "pile_02"];
var ROCK_BASE = 0.8, PILE_BASE = 1.5; /* koľko z modelu pokračuje pod zem */
var PROP_FILES = ["crate", "barrel", "block", "lamp", "truck"];
var propShapes = {}; /* "crate", "wreck"… -> diely {vd, mat, dyed: farba -> predloha} */
var rockMats = {}, propMats = {};
var rockModelsReady = false, propModelsReady = false;

function takePropModel(mats, container) {
  takeModel(container, mats, function (mesh, vd, mat) {
    var key = /^[a-z]+(_\d+)?/.exec(mesh.name)[0];
    (propShapes[key] || (propShapes[key] = [])).push({ vd: vd, mat: mat, dyed: {} });
  });
}
/* Všetko alebo nič, skaly a drobnosti každé za seba. */
function loadPropModels() {
  if (testParam("stary") !== null) return Promise.resolve();
  function group(dir, names, mats, done) {
    return Promise.all(names.map(function (name) {
      return B.SceneLoader.LoadAssetContainerAsync(MODEL_DIR + dir, name + ".glb" + MODEL_VER, scene);
    })).then(function (all) { all.forEach(function (c) { takePropModel(mats, c); }); done(); })
      .catch(function (err) { if (window.console) console.warn(dir, err); });
  }
  return Promise.all([
    group("rocks/", Object.keys(ROCKS).concat(PILES), rockMats, function () { rockModelsReady = true; }),
    group("props/", PROP_FILES, propMats, function () { propModelsReady = true; })]);
}

/* Farba sa vpečie do vrcholov: lak podľa zadaného odtieňa, skala podľa
   miesta — v piesku teplejšia, na snehu má zhora biely poprašok. */
var ROCK_LOOKS = {
  sand: function () { return [1.32, 1.04, 0.7]; }, dry: function () { return [1.16, 1.02, 0.8]; },
  snow: function (up) {
    var k = clamp((up - 0.15) / 0.65, 0, 1);
    return [1 + 1.5 * k, 1 + 1.65 * k, 1 + 1.9 * k];
  }
};
function dyedShape(key, part, look) {
  var tint = null;
  if (part.mat.name === "SL rock") tint = ROCK_LOOKS[look];
  else if (part.mat.name === "SL paint") {
    var c = B.Color3.FromHexString(look).toLinearSpace();
    tint = function () { return [c.r, c.g, c.b]; };
  }
  if (!tint) look = "";
  if (!part.dyed[look]) {
    var vd = part.vd;
    if (tint) {
      vd = reshape(vd);
      vd.colors = Array.from(part.vd.colors);
      for (var i = 0; i < vd.colors.length; i += 4) {
        var rgb = tint(vd.normals[i / 4 * 3 + 1]);
        for (var k = 0; k < 3; k++) vd.colors[i + k] *= rgb[k];
      }
    }
    part.dyed[look] = sourceMesh(key, vd, part.mat);
  }
  return part.dyed[look];
}
/* inštancie modelu na uzle; meta = čo sa stane pri zásahu, bez nej strely neprekáža */
function hangProp(key, parent, look, meta) {
  return propShapes[key].map(function (part) {
    var m = dyedShape(key, part, look).createInstance(/^(rock|pile)/.test(key) ? "rock" : key);
    m.parent = parent; m.isPickable = !!meta;
    m.metadata = Object.assign({ shootable: !!meta }, meta);
    return m;
  });
}

/* náhodná samostatná skala, najviac 3 m vysoká, nech nekryje viac než treba */
function pickRock(x, z) {
  var keys = Object.keys(ROCKS), key = keys[Math.floor(Math.random() * keys.length)];
  placeRock(key, x, z, .4 + Math.random() * (3 / ROCKS[key][1] - .4));
}
/* Skala alebo kopa: vo svahu sa posadí tak nízko, aby spodok nikde nevisel. */
function placeRock(key, x, z, scale) {
  var pile = !ROCKS[key], r = pile ? 5 : 2 * scale, h = terrainH(x, z), low = h;
  for (var a = 0; a < 8; a++) low = Math.min(low, terrainH(x + Math.sin(a * Math.PI / 4) * r, z + Math.cos(a * Math.PI / 4) * r));
  var at = node(worldRoot, "rockAt", x, Math.min(h, low + (pile ? PILE_BASE : ROCK_BASE * scale) * 0.85), z);
  at.rotation.y = Math.random() * 6.3; at.scaling.setAll(scale);
  hangProp(key, at, biomeAt(x, z, h), {});
  freezeHouse(at);
  G.rocks.push({ x: x, z: z, r: pile ? 4.8 : ROCKS[key][0] * scale, mesh: at, model: key });
}

/* Debna, sud a blok: teleso pre fyziku a strely ostáva jednoduché
   a neviditeľné, model visí na ňom. */
function dressProp(prop, look, turn) {
  if (!propModelsReady) return prop;
  prop.mesh.isVisible = false;
  hangProp(prop.kind === "barrelBoom" ? "barrel" : prop.kind, prop.mesh, look).forEach(function (m) {
    m.rotation.y = turn || 0;
    shadows.addShadowCaster(m);
  });
  return prop;
}
/* úlomok: doska z debny alebo kus betónu, farba z políčka atlasu */
function propChunk(kind, w, h, d) {
  var u = kind === "crate" ? 0.5 : 0.25, v = kind === "crate" ? 0 : 0.25, face = new B.Vector4(u + 0.02, v + 0.02, u + 0.23, v + 0.23);
  var m = B.MeshBuilder.CreateBox("chunk", { width: w, height: h, depth: d, faceUV: [face, face, face, face, face, face] }, scene);
  m.material = propMats["SL props"];
  return m;
}
/* v noci svietia pouličné lampy a svetlomety konvoja (0 = deň) */
function lightLamps(night) {
  if (propModelsReady) propMats["SL lamp"].emissiveColor = new B.Color3(1, 0.72, 0.36).scale(night * 2.2);
}
/* zvalená lampa zhasne */
function killLamp(post) {
  post.getChildMeshes().forEach(function (m) { if (m.material.name === "SL lamp") m.setEnabled(false); });
}

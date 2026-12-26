/* ============================================================
   STEEL LEGION '89 — js/building-models.js
   Hotové 3D modely domov a zrúcanín (glTF, assets/models/buildings/).
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html.

   Každý dom je v pamäti raz, na mape stoja jeho inštancie. Súbor má
   uzly "house" a "ruin" s počiatkom v strede pôdorysu na zemi, vchod
   na +Z, 1 = 1 m. Kde stoja, určuje buildBuildings(), kedy padnú,
   collapseBuilding() (obe vo world.js). Keď sa modely nenačítajú
   (alebo s ?stary), postavia sa domy po starom z kvádrov.
   ============================================================ */
"use strict";
/* pôdorys a výška, ktorú počíta kolízia, kryt aj strely [š, h, v] */
var HOUSES = {
  flat_01: [11, 10, 9.5], flat_02: [12, 11, 15.5], office_01: [10, 10, 12.5], office_02: [12, 12, 18],
  hall_01: [16, 12, 7], hall_02: [12, 12, 6.5], farm_01: [8, 7, 5], farm_02: [8, 7, 5]
};
/* farby omietky; násobia svetlú textúru */
var PLASTERS = ["#d9c08e", "#c08a68", "#a7b394", "#9fb0ba", "#d6d0c0", "#c29a4c"];
var houseShapes = {}; /* "dom.house|ruin", "chunk_01"… -> predlohy; omietka má zoznam podľa farby */
var houseMats = {};
var buildingModelsReady = false;

function takeBuildingModel(name, container) {
  takeModel(container, houseMats, function (mesh, vd, mat) {
    var key = /^chunk_\d+/.test(mesh.name) ? mesh.name.match(/^chunk_\d+/)[0]
      : name + "." + (/^ruin/.test(mesh.name) ? "ruin" : "house");
    var list = houseShapes[key] || (houseShapes[key] = []);
    list.push(mat.name !== "SL plaster" ? [sourceMesh(key, vd, mat)] : PLASTERS.map(function (hex) {
      var tint = B.Color3.FromHexString(hex).toLinearSpace(), own = new B.VertexData();
      own.positions = vd.positions; own.normals = vd.normals; own.uvs = vd.uvs; own.indices = vd.indices;
      own.colors = Array.from(vd.colors).map(function (c, i) { return c * [tint.r, tint.g, tint.b, 1][i % 4]; });
      return sourceMesh(key, own, mat);
    }));
  });
}
/* Mapa svietiacich okien z atlasu: svieti sklo (prvé dve políčka
   tretieho radu), rámy a siluety za ním ostanú tmavšie. */
function litWindows() {
  var tex = houseMats["SL window"].albedoTexture, W = tex.getSize().width, half = W / 2;
  return tex.readPixels().then(function (px) {
    px = new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
    var out = new Uint8Array(half * half * 4);
    for (var y = 0; y < half; y++) for (var x = 0; x < half; x++) {
      var i = (y * 2 * W + x * 2) * 4, o = (y * half + x) * 4;
      var glass = x < half / 2 && y >= half / 2 && y < half * 0.75 && px[i + 2] - px[i] > 14;
      var t = glass ? clamp((px[i] + px[i + 1] + px[i + 2]) / 255, 0.35, 1) : 0;
      out[o] = 255 * t; out[o + 1] = 196 * t; out[o + 2] = 118 * t; out[o + 3] = 255;
    }
    houseMats["SL window"].emissiveTexture = B.RawTexture.CreateRGBATexture(out, half, half, scene, true, false,
      B.Texture.TRILINEAR_SAMPLINGMODE);
  });
}
/* Všetko alebo nič: keď chýba čo i len jeden súbor, zostanú staré domy. */
function loadBuildingModels() {
  if (testParam("stary") !== null) return Promise.resolve();
  var names = Object.keys(HOUSES).concat("debris");
  return Promise.all(names.map(function (name) {
    return B.SceneLoader.LoadAssetContainerAsync(MODEL_DIR + "buildings/", name + ".glb" + MODEL_VER, scene);
  })).then(function (all) {
    all.forEach(function (c, i) { takeBuildingModel(names[i], c); });
    return litWindows();
  }).then(function () { buildingModelsReady = true; })
    .catch(function (err) { if (window.console) console.warn("domy:", err); });
}
/* v noci svietia okná (0 = deň) */
function lightWindows(night) {
  if (buildingModelsReady) houseMats["SL window"].emissiveColor = new B.Color3(night, night, night).scale(1.5);
}

/* inštancie jedného domu, zrúcaniny alebo kusa na uzle */
function hangHouse(key, parent, tint, dest) {
  houseShapes[key].forEach(function (byTint) {
    var m = byTint[tint % byTint.length].createInstance(key);
    m.parent = parent; m.isPickable = !!dest;
    m.metadata = dest ? { shootable: true, destRef: dest } : {};
  });
}
function freezeHouse(at) {
  at.computeWorldMatrix(true);
  at.getChildMeshes().forEach(function (m) { m.freezeWorldMatrix(); });
}
function raiseHouse(d) {
  d.tint = Math.floor(Math.random() * PLASTERS.length);
  d.house = node(d.mesh, "house", 0, 0, 0);
  hangHouse(d.model + ".house", d.house, d.tint, d);
  freezeHouse(d.house);
}
/* Mesto: haly na jednom kraji, k stredu vyššie domy. */
function pickCityHouse(col, row) {
  var city = MAP.city, wide = city.cols >= city.rows;
  if ((wide ? col : row) === 0 && Math.random() < 0.7) return Math.random() < 0.5 ? "hall_01" : "hall_02";
  var out = Math.max(Math.abs(2 * col / (city.cols - 1) - 1), Math.abs(2 * row / (city.rows - 1) - 1));
  if (Math.random() < 0.35 + 0.2 * out) return "flat_01";
  return ["flat_02", "office_01", "office_02"][Math.floor(Math.random() * 3)];
}
/* prach okolo päty padajúceho domu */
function houseDust(d) {
  var rot = Math.random() * 6.3;
  for (var i = 0; i < 6; i++) {
    var a = rot + i * Math.PI / 3;
    burst(new B.Vector3(d.x + Math.sin(a) * d.w * 0.68, d.mesh.position.y + 1.5, d.z + Math.cos(a) * d.d * 0.68), 26,
      new B.Color4(0.6, 0.58, 0.52, 0.75), new B.Color4(0.42, 0.41, 0.37, 0.65), 5, 5.5, 2.4, 0.3, "dust");
  }
}
/* Pád: dom sa v prachu prepadne do zeme, na jeho mieste vyrastie
   zrúcanina a zhora letia kusy. Vracia krok animácie pre čas k 0–1. */
function sinkHouse(d) {
  var house = d.house, ruin = node(d.mesh, "ruin", 0, 0, 0), chunks = [], last = performance.now(), puffs = 0;
  var leanX = (Math.random() - 0.5) * 0.16, leanZ = (Math.random() - 0.5) * 0.16;
  hangHouse(d.model + ".ruin", ruin, d.tint, d);
  ruin.scaling.y = 0.05;
  house.getChildMeshes().forEach(function (m) { m.unfreezeWorldMatrix(); m.isPickable = false; });
  for (var i = 0; i < 8 + d.h / 2; i++) {
    var a = Math.random() * Math.PI * 2, out = 2 + Math.random() * 5;
    var at = node(worldRoot, "chunk", d.x + Math.sin(a) * d.w * 0.4, d.mesh.position.y + d.h * (0.35 + Math.random() * 0.6),
      d.z + Math.cos(a) * d.d * 0.4);
    hangHouse("chunk_0" + (1 + i % 4), at, d.tint);
    at.scaling.setAll(0.9 + Math.random() * 0.8);
    at.setEnabled(false);
    chunks.push({ at: at, wall: i % 4 === 0, from: Math.random() * 0.45, vx: Math.sin(a) * out, vy: Math.random() * 5, vz: Math.cos(a) * out,
      spin: Math.random() * 5 - 2.5 });
  }
  if (d.casts) castTree(d, true);
  return function (k, e) {
    var now = performance.now(), dt = Math.min(0.05, (now - last) / 1000), flying = false;
    last = now;
    if (house) {
      if (k * 4 >= puffs) { puffs++; houseDust(d); }
      house.position.y = -(d.h + 3.6) * e;
      house.rotation.set(leanX * e, 0, leanZ * e);
      ruin.scaling.y = Math.max(0.05, Math.min(1, e * 1.4));
      if (k >= 1) { house.dispose(); house = d.house = null; freezeHouse(ruin); }
    }
    chunks.forEach(function (c) {
      if (c.done) return;
      flying = true;
      if (k < c.from) return;
      var p = c.at.position;
      c.at.setEnabled(true);
      c.vy -= 12 * dt;
      p.x += c.vx * dt; p.y += c.vy * dt; p.z += c.vz * dt;
      c.at.rotation.x += c.spin * dt; c.at.rotation.z += c.spin * 0.7 * dt;
      var floor = terrainH(p.x, p.z) + 0.12;
      if (p.y > floor) return;
      c.done = true; p.y = floor;
      /* kus steny je vymodelovaný nastojato, ostatné naležato */
      c.at.rotation.set((c.wall ? Math.PI / 2 : 0) + (Math.random() - 0.5) * 0.4, Math.random() * 6, (Math.random() - 0.5) * 0.4);
      freezeHouse(c.at);
    });
    return flying;
  };
}

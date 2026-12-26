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
  flat_03: [12, 12, 24.5], flat_04: [12, 12, 36.5], corner_01: [12, 12, 13],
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
    var made = mat.name !== "SL plaster" ? [sourceMesh(key, vd, mat)] : PLASTERS.map(function (hex) {
      var tint = B.Color3.FromHexString(hex).toLinearSpace(), own = new B.VertexData();
      own.positions = vd.positions; own.normals = vd.normals; own.uvs = vd.uvs; own.indices = vd.indices;
      own.colors = Array.from(vd.colors).map(function (c, i) { return c * [tint.r, tint.g, tint.b, 1][i % 4]; });
      return sourceMesh(key, own, mat);
    });
    list.push(made);
    if (key === GATE_HALL.model + ".house") {
      var open = GATE_HALL.model + ".open";
      (houseShapes[open] || (houseShapes[open] = [])).push(mat.name === "SL building" ? [cutGate(open, vd, mat)] : made);
    }
  });
}
/* HALA S BRÁNOU, do ktorej vojde konvoj. Brána je v modeli jedna rovná
   plocha; tu sa z haly vyreže a rozdelí na dve krídla, čo zájdu za múr. Rozmery v súradniciach domu: stred x, šírka, výška, rovina z. */
var GATE_HALL = { model: "hall_02", x: 2.66, w: 4.5, h: 5.09, z: 5.54, deep: 3 };
function cutGate(name, vd, mat) {
  var p = vd.positions, out = reshape(vd), leaves = [new B.VertexData(), new B.VertexData()];
  out.indices = [];
  leaves.forEach(function (l) { l.positions = []; l.normals = []; l.colors = []; l.uvs = []; l.indices = []; });
  for (var k = 0; k < vd.indices.length; k += 3) {
    var tri = [vd.indices[k], vd.indices[k + 1], vd.indices[k + 2]];
    var gate = tri.every(function (v) {
      return Math.abs(p[v * 3 + 2] - GATE_HALL.z) < 0.02 && Math.abs(p[v * 3] - GATE_HALL.x) < GATE_HALL.w / 2 + 0.02;
    }) && tri.some(function (v) { return p[v * 3 + 1] > 5; });
    if (!gate) { out.indices.push(tri[0], tri[1], tri[2]); continue; }
    /* krídlo je celá brána, ktorej druhá hrana sa posunie do stredu */
    var us = tri.map(function (v) { return vd.uvs[v * 2]; }), mid = (Math.min.apply(null, us) + Math.max.apply(null, us)) / 2;
    leaves.forEach(function (l, side) {
      tri.forEach(function (v) {
        var keep = (p[v * 3] > GATE_HALL.x) === !!side;
        l.indices.push(l.positions.length / 3);
        l.positions.push(keep ? p[v * 3] : GATE_HALL.x, p[v * 3 + 1], p[v * 3 + 2]);
        l.normals.push(vd.normals[v * 3], vd.normals[v * 3 + 1], vd.normals[v * 3 + 2]);
        l.colors.push(vd.colors[v * 4], vd.colors[v * 4 + 1], vd.colors[v * 4 + 2], 1);
        l.uvs.push(keep ? vd.uvs[v * 2] : mid, vd.uvs[v * 2 + 1]);
      });
    });
  }
  houseShapes.gate = leaves.map(function (l) { return [sourceMesh("gate", l, mat)]; });
  return sourceMesh(name, out, mat);
}
/* vnútro za bránou: dlážka, steny a strop tmavnú do čiernej, v ktorej auto zmizne */
function hallInside() {
  var g = GATE_HALL, x0 = g.x - g.w / 2, x1 = g.x + g.w / 2, z0 = g.z - 0.02, z1 = g.z - g.deep, y0 = 0.06, y1 = g.h;
  var vd = new B.VertexData();
  vd.positions = []; vd.normals = []; vd.colors = []; vd.indices = [];
  [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, 1, 0], [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], 0, -1, 0],
    [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], 1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], -1, 0, 0],
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1]].forEach(function (q) {
    var n = vd.positions.length / 3;
    for (var i = 0; i < 4; i++) {
      var lit = q[i][2] === z0 ? 1 : 0;
      vd.positions.push(q[i][0], q[i][1], q[i][2]); vd.normals.push(q[4], q[5], q[6]); vd.colors.push(lit, lit, lit, 1);
    }
    vd.indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  });
  var m = new B.Mesh("hallInside", scene);
  vd.applyToMesh(m);
  m.material = worldMat("hallInside", function (name) {
    var mat = pbr(name, "#24221f", 1, 0);
    mat.backFaceCulling = false; mat.specularIntensity = 0; mat.environmentIntensity = 0;
    return mat;
  });
  m.receiveShadows = true;
  return m;
}
/* brána: k = 0 zavretá, 1 otvorená; obe krídla idú za múr s oknami,
   na druhej strane brány naň nie je miesto */
function slideGate(d, k) {
  d.gateOpen = k;
  d.gate.forEach(function (m, side) { m.position.x = -(1 + side) * k * (GATE_HALL.w / 2 + 0.05); });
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
  hangHouse(d.model + (d.convoy ? ".open" : ".house"), d.house, d.tint, d);
  if (d.convoy) {
    var inside = hallInside();
    inside.parent = d.house; inside.metadata = { shootable: true, destRef: d };
  }
  freezeHouse(d.house);
  if (d.convoy) {
    var had = d.house.getChildMeshes();
    hangHouse("gate", d.house, 0, d);
    d.gate = d.house.getChildMeshes().filter(function (m) { return had.indexOf(m) < 0; });
    slideGate(d, 0);
  }
}
/* Mesto: haly na jednom kraji, k stredu vyššie domy; paneláky a vežiaky
   len vo väčšom meste, v malom by trčali. */
function pickCityHouse(col, row) {
  var city = MAP.city, wide = city.cols >= city.rows;
  if ((wide ? col : row) === 0 && Math.random() < 0.7) return Math.random() < 0.5 ? "hall_01" : "hall_02";
  var out = Math.max(Math.abs(2 * col / (city.cols - 1) - 1), Math.abs(2 * row / (city.rows - 1) - 1));
  if (Math.random() < 0.13) return "corner_01";
  if (city.cols * city.rows >= 16 && Math.random() < 0.42 - 0.38 * out) return Math.random() < 0.65 ? "flat_03" : "flat_04";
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

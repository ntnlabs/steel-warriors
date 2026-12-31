/* ============================================================
   STEEL LEGION '89 — js/dubai.js
   Misia DUBAJ: hi-tech mesto rozdelené riekou, strážne veže s mechmi a
   jadro reaktora, ktoré treba ukradnúť. Klasický skript (globálny
   rozsah), poradie načítania určuje index.html.

   Mesto stojí podľa plánu MAP.plan, plošiny a mosty počíta decks.js.
   Kým hráč jadro nevezme, stráže o ňom nevedia; potom spustí poplach
   celé mesto a treba sa vrátiť na štart. Modely sú v
   assets/models/dubai/; bez nich (alebo s ?stary) stoja kvádre.
   ============================================================ */
"use strict";
/* Plán, sever hore, písmeno = miesto pre dom medzi ulicami:
   T mrakodrap, L nízky dom, v strážna veža (DUBAI_GUARDS), p voľné
   miesto s vypnutým mechom, . voľno (na okraji palmy) */
var DUBAI_PLAN = [
  "TLTTLTTLTT",
  "LTLv..TTLT",
  "TTT....TTT",
  "LTT....TTL",
  "TLTTTTLLTT",
  "TTLTTLTLTT",
  "TLTLTTLTLT",
  "..........", /* rieka */
  "..........",
  "..........",
  "LTLT..TLTL",
  "TTTLv.LTTT",
  "TLTTTTTLTT",
  "LTTpLTTTLT",
  "TTLTTLpTLT",
  "TLTTTTLTTL",
  "TTL....LTT"
];
/* [x, z, poschodie, natočenie]; jeden diel má 24 m, poschodie 4 m */
var DUBAI_PLATFORMS = [[0, 0, 0], [0, 132, 0], [-24, 132, 0], [24, 132, 0], [0, 156, 0], [0, 156, 1]];
var DUBAI_RAMPS = [[0, -42, 0, 2], [0, 42, 0, 0], [0, 114, 0, 2], [0, 138, 1, 2], [-42, 132, 0, -1], [42, 132, 0, 1]];
var DUBAI_BRIDGES = [[0, -24], [0, 24]];
var DUBAI_LOOT = [0, 156, 2]; /* reaktor na najvyššej plošine */
/* Strážne veže [x, z, trieda]. BATTLEMASTER stojí uprostred ulice za mostom:
   domy po stranách mu nechajú výhľad len na most, rieku vedľa nevidí. */
var DUBAI_GUARDS = [[-12, -72, "medium"], [0, 72, "heavy"], [-36, 168, "medium"]];
/* Hliadky na zemi: trieda a križovatky, medzi ktorými chodí. Držia sa pri
   moste a pri reaktore; krajné ulice nechávajú voľné tomu, kto sa brodí. */
var DUBAI_ROUNDS = [
  ["light", [[-48, 36], [-48, 84], [48, 84], [48, 36]]],
  ["light", [[48, 108], [48, 180], [-48, 180], [-48, 108]]]
];
var TOWERS = { tower_01: [12, 12, 40], tower_02: [12, 12, 60], tower_03: [12, 12, 80], low_01: [12, 12, 9.5], low_02: [12, 12, 12] };
var GUARD_H = 10, GUARD_HP = 170;
var NEONS = { cyan: "#1fd8ff", amber: "#ffa632", rose: "#ff3f7a", red: "#ff2a1c", core: "#2fff86" };
var ALARM = "#ff1c12";
var dubaiMats = {}, dubaiReady = false;

/* ---------- modely ---------- */
/* Neónové plochy sú v modeli biele, farbu im dáva hra: domy striedajú tri,
   ostatné majú svoju. Rovnaká farba = jeden materiál. */
function neonMat(name) {
  return worldMat("neon_" + name, function (n) {
    var m = pbr(n, NEONS[name], 0.6, 0);
    m.albedoColor = m.albedoColor.toLinearSpace().scale(0.3);
    return m;
  });
}
function loadDubaiModels() {
  if (testParam("stary") !== null) return Promise.resolve();
  var names = Object.keys(TOWERS).concat("guard", "platform", "ramp", "bridge", "pier", "reactor", "car_01", "car_02");
  return Promise.all(names.map(function (name) {
    return B.SceneLoader.LoadAssetContainerAsync(MODEL_DIR + "dubai/", name + ".glb" + MODEL_VER, scene);
  })).then(function (all) {
    all.forEach(function (c, i) { takeDubaiModel(names[i], c); });
    return dubaiWindows();
  }).then(function () { dubaiReady = true; })
    .catch(function (err) { if (window.console) console.warn("dubaj:", err); });
}
function takeDubaiModel(name, container) {
  var car = /^car/.test(name);
  takeModel(container, dubaiMats, function (mesh, vd, mat) {
    var part = mesh.name.replace(/[^a-z].*$/, ""), neon = mat.name === "SL neon";
    if (car) { /* autá idú tou istou cestou ako mestské (cars.js), len pod vlastným menom */
      var key = name.replace("car", "dxb") + "." + part;
      (propShapes[key] || (propShapes[key] = [])).push({ vd: vd, mat: neon ? neonMat("cyan") : mat, dyed: {} });
      return;
    }
    var looks = !neon ? [mat] : (TOWERS[name] ? ["cyan", "amber", "rose"]
      : [name === "guard" ? "red" : part === "core" ? "core" : part === "pedestal" ? "amber" : "cyan"]).map(neonMat);
    var shape = name + "." + part;
    (houseShapes[shape] || (houseShapes[shape] = [])).push(looks.map(function (m) { return sourceMesh(shape, vd, m); }));
  });
}
/* v noci svietia panely, ktoré sú v textúre sklených stien jednofarebné; ostatné sklo je tmavé */
function dubaiWindows() {
  var tex = dubaiMats["SL glass"].albedoTexture, W = tex.getSize().width, half = W / 2;
  return tex.readPixels().then(function (px) {
    px = new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
    var out = new Uint8Array(half * half * 4);
    for (var y = half / 4; y < half / 2; y++) for (var x = 0; x < half / 2; x++) {
      var i = (y * 2 * W + x * 2) * 4, o = (y * half + x) * 4;
      if (Math.abs(px[i] - 61) > 1 || Math.abs(px[i + 1] - 87) > 1 || Math.abs(px[i + 2] - 105) > 1) continue; /* hladký panel */
      var tone = x < half / 4 ? [255, 190, 112] : [150, 205, 255];
      out[o] = tone[0]; out[o + 1] = tone[1]; out[o + 2] = tone[2]; out[o + 3] = 255;
    }
    dubaiMats["SL glass"].emissiveTexture = B.RawTexture.CreateRGBATexture(out, half, half, scene, true, false,
      B.Texture.TRILINEAR_SAMPLINGMODE);
  });
}
/* night 0–1; alarm = všetko okrem reaktora pulzuje do červena. Farby sa
   prepisujú cez copyFrom: priradenie novej obehne všetky objekty mapy. */
function lightDubai(night, alarm) {
  if (!MAP.plan) return;
  var pulse = alarm ? 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(G.elapsed * 3.4), 2) : 1;
  Object.keys(NEONS).forEach(function (n) {
    var c = B.Color3.FromHexString(alarm && n !== "core" ? ALARM : NEONS[n]).toLinearSpace();
    neonMat(n).emissiveColor.copyFrom(c.scale((0.4 + 2.2 * night) * (n === "core" ? 1.15 + 0.35 * Math.sin(performance.now() / 420) : pulse)));
    if (worldMatCache["pool_" + n]) worldMatCache["pool_" + n].emissiveColor.copyFrom(c.scale(night * (n === "core" ? 0.4 : 0.15 * pulse)));
  });
  if (dubaiMats["SL glass"]) dubaiMats["SL glass"].emissiveColor.set(night * 0.9, night * 0.9, night * 0.9);
}
/* odlesk neónu na zemi okolo domu alebo plošiny */
var poolShapes = {};
function lightPool(x, y, z, size, color) {
  var key = "pool_" + color;
  if (!poolShapes[key] || poolShapes[key].isDisposed()) {
    var m = poolShapes[key] = B.MeshBuilder.CreateGround(key, { width: 1, height: 1 }, scene);
    m.material = worldMat(key, function (n) {
      var mat = new B.StandardMaterial(n, scene), t = new B.DynamicTexture(n, { width: 128, height: 128 }, scene, true), c = t.getContext();
      var g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      [[0, "#fff"], [0.35, "#a0a0a0"], [0.7, "#2c2c2c"], [1, "#000"]].forEach(function (s) { g.addColorStop(s[0], s[1]); });
      c.fillStyle = g; c.fillRect(0, 0, 128, 128); t.update();
      mat.emissiveTexture = t; mat.disableLighting = true; mat.disableDepthWrite = true;
      mat.diffuseColor = new B.Color3(0, 0, 0); mat.specularColor = new B.Color3(0, 0, 0);
      mat.alphaMode = B.Engine.ALPHA_ADD; mat.alpha = 0.999; mat.zOffset = -2;
      return mat;
    });
    m.setEnabled(false); m.isPickable = false; m.metadata = { shootable: false };
  }
  var p = poolShapes[key].createInstance(key);
  p.parent = worldRoot; p.isPickable = false; p.metadata = { shootable: false };
  p.position.set(x, y + 0.12, z); p.scaling.set(size, 1, size);
  p.freezeWorldMatrix();
  return p;
}

/* ---------- stavba ---------- */
function planX(col) { return MAP.city.x + (col - (MAP.city.cols - 1) / 2) * 24; }
function planZ(row) { return MAP.city.z + ((MAP.city.rows - 1) / 2 - row) * 24; }
function eachPlot(run) {
  MAP.plan.forEach(function (line, row) {
    for (var col = 0; col < line.length; col++) run(line.charAt(col), planX(col), planZ(row));
  });
}
/* diel stavby: model, alebo bez modelov kváder [š, v, h] */
function dubaiPart(shape, x, y, z, turn, size, meta) {
  var at = node(worldRoot, shape, x, y, z);
  at.rotation.y = turn || 0;
  if (dubaiReady) hangHouse(shape, at, 0);
  else {
    var steel = worldMat("dubaiSteel", function (n) { return pbr(n, "#5f7384", 0.7, 0.2); });
    var b = box(at, shape, size[0], size[1], size[2], 0, size[1] / 2, 0, steel);
    if (/ramp/.test(shape)) { b.scaling.y = 0.1; b.rotation.x = Math.atan(1 / 3); }
    if (/bridge/.test(shape)) { b.scaling.y = 0.3; b.position.y = 3.4; }
  }
  at.getChildMeshes().forEach(function (m) {
    m.isPickable = true; m.metadata = Object.assign({ shootable: true }, meta); m.receiveShadows = true;
  });
  freezeHouse(at);
  return at;
}
/* ODRAZ MESTA V RIEKE: tie isté modely visia hlavou dolu pod hladinou
   (otočené, nie prevrátené) a cez vodu ich vidno. Pod riekou preto terén
   nie je a dno (deep.js) sa kreslí, len keď je pod hladinou aj kamera. */
function openRiver(pos) {
  var idx = terrainMesh.getIndices(), keep = [], r = MAP.lake;
  for (var i = 0; i < idx.length; i += 3)
    if ([0, 1, 2].every(function (k) { return Math.abs(pos[idx[i + k] * 3 + 2] - r.z) > r.rz + 1.3; })) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  terrainMesh.setIndices(keep);
  buildBed();
}
function mirrorPart(shape, x, y, z, turn, look) {
  if (!dubaiReady) return null;
  var at = node(worldRoot, "mirror", x, 2 * WATER_Y - y, z);
  at.rotation.set(Math.PI, turn || 0, 0);
  hangHouse(shape, at, look || 0);
  freezeHouse(at);
  deep.mirrors.push(at);
  return at;
}
function castParts(at) { at.getChildMeshes().forEach(function (m) { shadows.addShadowCaster(m, false); }); }
/* plošiny, rampy a most; až po teréne, ten je pod nimi rovný */
function buildDecks() {
  var base = MAP.city.flat;
  function solid(x, z, w, d, top) { /* aby cez ne neprepadli sudy a trosky */
    if (!physicsReady) return;
    var low = Math.min(0, terrainH(x, z + d / 2), terrainH(x, z - d / 2));
    var b = B.MeshBuilder.CreateBox("deckSolid", { width: w, height: top - low, depth: d }, scene);
    b.position.set(x, (top + low) / 2, z); b.isVisible = false; b.isPickable = false; b.parent = worldRoot;
    try { worldAggs.push(new B.PhysicsAggregate(b, B.PhysicsShapeType.BOX, { mass: 0, friction: 1, restitution: 0 }, scene)); }
    catch (e) { /* bez nej to len prepadne dnu */ }
  }
  DUBAI_PLATFORMS.forEach(function (p) {
    var y = base + p[2] * 4;
    castParts(dubaiPart("platform.platform", p[0], y, p[1], 0, [24, 4, 24]));
    addDeck({ x: p[0], z: p[1], w: 24, d: 24, y: y + 4 });
    solid(p[0], p[1], 24, 24, y + 4);
    if (!p[2]) lightPool(p[0], base, p[1], 46, "cyan");
    if (p[1] === MAP.lake.z) { mirrorPart("platform.platform", p[0], y, p[1]); buildCaisson(p[0], p[1], 24, 24); }
  });
  DUBAI_RAMPS.forEach(function (r) {
    var turn = r[3] * Math.PI / 2, y = base + r[2] * 4;
    dubaiPart("ramp.ramp", r[0], y, r[1], turn, [12, 4, 12]);
    addDeck({ x: r[0], z: r[1], w: 12, d: 12, y: y + 2, gx: -Math.round(Math.sin(turn)) / 3, gz: -Math.round(Math.cos(turn)) / 3 });
  });
  DUBAI_BRIDGES.forEach(function (b) {
    castParts(dubaiPart("bridge.bridge", b[0], base, b[1], 0, [12, 4, 24]));
    dubaiPart("pier.pier", b[0], base, b[1], 0, [11, 2.7, 4]);
    mirrorPart("bridge.bridge", b[0], base, b[1]);
    addDeck({ x: b[0], z: b[1], w: 12, d: 24, y: base + 4 });
    solid(b[0], b[1], 12, 24, base + 4);
    buildCaisson(b[0], b[1], 12, 24);
  });
  furnishRiver();
  var l = DUBAI_LOOT, y = base + l[2] * 4, quay = worldMat("quay", function (n) { return pbr(n, "#77848e", 0.9, 0); });
  dubaiPart("reactor.pedestal", l[0], y, l[1], 0, [8, 2.3, 8]);
  G.core = dubaiPart("reactor.core", l[0], y, l[1], 0, [4, 7, 4]);
  if (!dubaiReady) G.core.getChildMeshes()[0].material = neonMat("core");
  addDeck({ x: l[0], z: l[1], w: 8, d: 8, y: y + 2.29 });
  G.coreDeck = addDeck({ x: l[0], z: l[1], w: 5, d: 5.6, y: y + 8 });
  G.corePool = lightPool(l[0], y, l[1], 23, "core");
  /* nábrežie: betónová hrana so svetelným pásom */
  [-1, 1].forEach(function (side) {
    var edge = MAP.lake.z + side * (MAP.lake.rz + 1.1);
    reg(box(worldRoot, "quay", MAP.w, 1.4, 1.5, 0, base - 0.55, edge, quay), false, true, true).freezeWorldMatrix();
    reg(box(worldRoot, "quayLight", MAP.w, 0.14, 0.12, 0, base - 0.08, edge - side * 0.74, neonMat("cyan")), false, false, false).freezeWorldMatrix();
  });
}
/* domy podľa plánu; building() je z buildBuildings() vo world.js */
function buildDubai(building) {
  if (dubaiReady && !houseShapes["tower_01.ruin"]) Object.keys(TOWERS).forEach(function (name) {
    houseShapes[name + ".ruin"] = houseShapes["office_02.ruin"].map(function (looks) { return [looks[3 % looks.length]]; });
  });
  G.guards = [];
  DUBAI_GUARDS.forEach(function (g) { raiseGuard(g[0], g[1], g[2]); });
  eachPlot(function (what, x, z) {
    if (what !== "T" && what !== "L") return;
    var model = what === "L" ? (Math.random() < 0.5 ? "low_01" : "low_02") : "tower_0" + (1 + Math.floor(Math.random() * 3));
    var size = TOWERS[model], d = building(x, z, size[0], size[2], size[1], true, dubaiReady && model);
    d.hp = d.maxHp = Math.round(130 * Math.max(1, size[2] / 18)); /* čím vyšší, tým viac znesie */
    lightPool(x, MAP.city.flat, z, 34, ["cyan", "amber", "rose"][(d.tint || 0) % 3]);
    if (Math.abs(z - MAP.lake.z) < 80) d.mirror = mirrorPart(model + ".house", x, MAP.city.flat, z, d.mesh.rotation.y, d.tint);
  });
  buildSkyline();
}
function raiseGuard(x, z, cls) {
  var d = { x: x, z: z, w: 8, d: 8, h: GUARD_H, hp: GUARD_HP, maxHp: GUARD_HP, type: "guard", model: "guard", radius: 5, dead: false, cls: cls };
  d.mesh = dubaiPart("guard.guard", x, terrainH(x, z), z, 0, [8, GUARD_H, 8], { destRef: d });
  d.deck = addDeck({ x: x, z: z, w: 8, d: 8, y: MAP.city.flat + GUARD_H });
  d.pool = lightPool(x, MAP.city.flat, z, 24, "red");
  if (Math.abs(z - MAP.lake.z) < 80) d.mirror = mirrorPart("guard.guard", x, MAP.city.flat, z);
  G.destructibles.push(d); G.guards.push(d);
}
/* Veža sa zrúti aj s mechom, ktorý na nej stojí. Dole je z neho obyčajný
   mech, len pád ho stojí časť panciera; kto už na nej ležal, padá mŕtvy. */
function fellGuard(d) {
  var t0 = performance.now(), base = MAP.city.flat, puffs = 0, e = d.guard, ruin = null;
  sndFallCreak(new B.Vector3(d.x, base + 5, d.z));
  sndWreck("houseFall", new B.Vector3(d.x, base + 3, d.z), 60);
  d.mesh.getChildMeshes().forEach(function (m) { m.unfreezeWorldMatrix(); m.isPickable = false; });
  if (dubaiReady) { ruin = dubaiPart("guard.ruin", d.x, base, d.z); ruin.getChildMeshes().forEach(function (m) { m.isPickable = false; }); }
  d.pool.dispose();
  if (d.mirror) d.mirror.dispose();
  G.anims.push(function () {
    var k = Math.min(1, (performance.now() - t0) / 1300), drop = k * k * GUARD_H;
    d.deck.y = base + GUARD_H - drop;
    d.mesh.position.y = base - drop * 1.1;
    d.mesh.rotation.z = 0.12 * k * k;
    if (k * 5 >= puffs) { puffs++; houseDust(d); }
    if (k < 1) return true;
    dropDeck(d.deck); G.streets = null; /* tadiaľ sa už dá prejsť */
    d.mesh.dispose(); d.mesh = ruin || node(worldRoot, "guardGone", d.x, base, d.z);
    addCrater(d.x, d.z, 5);
    if (!e || e.dead) return false;
    e.perch = null; e.homeX = e.x; e.homeZ = e.z;
    damageEnemy(e, e.fallen ? e.hp + 1 : e.maxHp * 0.3, new B.Vector3(e.x, base + 1.2, e.z), "legs");
    return false;
  });
}
/* mrakodrapy za okrajom mapy; na juhu je púšť, odtiaľ hráč prichádza */
function buildSkyline() {
  if (!dubaiReady) return;
  for (var i = 0; i < 64; i++) {
    var side = i % 3 - 1, far = 26 + Math.random() * 190, name = "tower_0" + (1 + Math.floor(Math.random() * 3));
    var x = side ? side * (MAP.w / 2 + far) : (Math.random() - 0.5) * (MAP.w + 120);
    var z = side ? -110 + Math.random() * 380 : MAP.d / 2 + far;
    if (Math.abs(z - MAP.lake.z) < MAP.lake.rz + 14) continue;
    var at = node(worldRoot, "skyline", x, -2, z), k = 1.1 + Math.random() * 0.6 + far / 260;
    at.scaling.set(1.1 + far / 300, k * (i % 11 ? 1 : 1.7), 1.1 + far / 300);
    at.rotation.y = Math.floor(Math.random() * 4) * Math.PI / 2;
    hangHouse(name + ".house", at, Math.floor(Math.random() * 3));
    freezeHouse(at);
  }
}
/* palmy: na voľných miestach pri dome a pozdĺž príjazdu od štartu */
function dubaiPalms() {
  var spots = [];
  function palm(x, z) {
    if (lakeQ(x, z) < 1.15 || G.deckNear[deckKey(x, z)] || Math.random() < 0.2) return;
    spots.push({ x: x + Math.random() - 0.5, z: z + Math.random() - 0.5, kind: "palm", model: "palm", size: 1 + Math.random() * 0.5 });
  }
  eachPlot(function (what, x, z) {
    if (what === ".") [[-5, -5], [5, -5], [5, 5], [-5, 5]].forEach(function (o) { palm(x + o[0], z + o[1]); });
  });
  for (var z = MAP.start[1] - 10; z < -MAP.city.rows * 12 - 5; z += 8) { palm(-10, z); palm(10, z); }
  return spots;
}
/* miesto na ulici, kde smie niečo stáť: nie vo vode, ani na plošine či pri nej */
function dryStreet(x, z) { return lakeQ(x, z) > 1.1 && !(G.decks && G.deckNear[deckKey(x, z)]); }
/* svetlá dlažba, tmavý asfalt, tenké svetlé čiary; rozmery ako cityRoadTexture() */
function dubaiRoadTexture() {
  var S = IS_MOBILE ? 512 : 1024, dt = new B.DynamicTexture("dubaiRoads", { width: S, height: S }, scene, true);
  var c = dt.getContext(), k = S / 24, m;
  function rect(x, z, w, d) { c.fillRect(x * k, z * k, w * k, d * k); }
  c.fillStyle = "#8d9499"; rect(0, 0, 24, 24);
  c.fillStyle = "#7b8388";
  for (m = 0; m < 24; m += 1.5) { rect(m, 0, 0.05, 24); rect(0, m, 24, 0.05); }
  c.fillStyle = "#23282e";
  rect(0, 0, 3.2, 24); rect(20.8, 0, 3.2, 24); rect(0, 0, 24, 3.2); rect(0, 20.8, 24, 3.2);
  c.fillStyle = "#c6d6de";
  [3.2, 20.65].forEach(function (e) { rect(e, 3.2, 0.15, 17.6); rect(3.2, e, 17.6, 0.15); });
  for (m = 5; m < 20; m += 5.4) {
    rect(0, m, 0.1, 2.6); rect(23.9, m, 0.1, 2.6); rect(m, 0, 2.6, 0.1); rect(m, 23.9, 2.6, 0.1);
  }
  dt.update(false);
  dt.anisotropicFilteringLevel = 8; dt.coordinatesIndex = 1;
  dt.wrapU = dt.wrapV = B.Texture.WRAP_ADDRESSMODE;
  return dt;
}

/* ---------- misia ---------- */
function spawnDubai() {
  function add(x, z, opts, turn) {
    var e = spawnEnemy(x, z, false, opts);
    e.heading = e.ref.heading = e.refs.root.rotation.y = turn;
    G.spawned++;
    return e;
  }
  G.guards.forEach(function (d) {
    var turn = d.z > 100 ? Math.atan2(-d.x, 132 - d.z) : Math.PI; /* pri reaktore pozerajú naň, inak na juh */
    var e = add(d.x, d.z, { cls: d.cls }, turn);
    e.perch = d; e.watch = turn; d.guard = e;
  });
  DUBAI_ROUNDS.forEach(function (r) {
    var e = add(r[1][0][0], r[1][0][1], { cls: r[0] }, 0);
    e.round = r[1]; e.roundAt = 0;
  });
  eachPlot(function (what, x, z) {
    if (what === "p") add(x, z, { cls: Math.random() < 0.5 ? "light" : "medium", dark: true }, Math.random() * 6.3);
  });
  G.special = { phase: 0, objT: 0, x: DUBAI_LOOT[0], z: DUBAI_LOOT[1], homeX: MAP.start[0], homeZ: MAP.start[1] };
}
function updateDubai(dt) {
  var sp = G.special;
  G.enemies.forEach(function (e) {
    walkRound(e);
    if (e.alarmT > 0 && (e.alarmT -= dt) <= 0 && e.state !== "combat") enemyAlert(e, G.px, G.pz);
  });
  lightDubai(nightFactor(), sp.phase > 0);
  if (!sp.phase) {
    if (Math.hypot(sp.x - G.px, sp.z - G.pz) < 10.5 && terrainH(G.px, G.pz) > MAP.city.flat + 7) stealCore();
    return;
  }
  if (sp.siren > 0) { /* siréna na začiatku úteku */
    if ((sp.wail = (sp.wail || 0) - dt) <= 0) {
      sp.wail = 1.5; sp.siren--;
      tone(sp.siren % 2 ? 460 : 620, 1.4, "sawtooth", 0.018 + 0.002 * sp.siren, sp.siren % 2 ? 620 : 460);
    }
  }
  if (Math.hypot(sp.homeX - G.px, sp.homeZ - G.pz) < 24) {
    sp.phase = 2; addScore(150); updateObjective(); gameOver(true);
  }
}
/* jadro zmizne z podstavca a hráč ho nesie na chrbte */
function stealCore() {
  var sp = G.special, back = playerRefs.torso, k = 0.3 / G.mech.scale;
  sp.phase = 1; sp.siren = 14;
  addScore(150);
  showMsg(T.dubaj_jadro_mas, T.combat_navrat_na_start, 2600);
  tone(880, 0.18, "sine", 0.06, 1320);
  dropDeck(G.coreDeck); G.corePool.dispose();
  G.core.getChildMeshes().forEach(function (m) { m.unfreezeWorldMatrix(); m.isPickable = false; m.metadata = { shootable: false }; });
  G.core.parent = back;
  G.core.scaling.setAll(k); G.core.rotation.set(0, 0, 0);
  G.core.position.set(0, 1.6 - 5 * k, -torsoBack(back) - 2.4 * k);
  sp.beacon = makeBeacon(sp.homeX, sp.homeZ, "#8dff6a");
  G.enemies.forEach(function (e, i) {
    e.hunt = !e.perch; e.huntT = 14 + Math.random() * 8; e.round = null;
    if (e.powerState === "dark") e.bootDelay = 2 + i;
    else e.alarmT = 2 + Math.random() * 4; /* kým sa správa o krádeži rozletí */
  });
  updateObjective();
}
/* ako ďaleko dozadu siaha trup (v jeho súradniciach) */
function torsoBack(torso) {
  var inv = B.Matrix.Invert(torso.computeWorldMatrix(true)), back = 0;
  torso.getChildMeshes().forEach(function (m) {
    if (!m.isEnabled() || !m.isVisible || (m.metadata || {}).beam || (m.metadata || {}).mount) return;
    m.computeWorldMatrix(true);
    m.getBoundingInfo().boundingBox.vectorsWorld.forEach(function (v) {
      var p = B.Vector3.TransformCoordinates(v, inv);
      if (Math.abs(p.x) < 1.2) back = Math.max(back, -p.z);
    });
  });
  return Math.min(back, 2.6);
}
/* hliadka obchádza svoj okruh, kým o hráčovi nevie */
function walkRound(e) {
  if (!e.round || e.state !== "patrol" || e.fallen) return;
  var p = e.round[e.roundAt];
  if (Math.hypot(p[0] - e.x, p[1] - e.z) < 9) { e.roundAt = (e.roundAt + 1) % e.round.length; p = e.round[e.roundAt]; }
  e.patrolX = p[0]; e.patrolZ = p[1]; e.patrolT = 24; e.waitT = 0;
}
/* Mech na veži nekráča, len sa otáča: kým nič nevie, prehľadáva okolie
   svetlom, potom sleduje miesto, kde hráča videl naposledy. */
function perchTurn(e, dt) {
  if (e.state === "patrol") return e.watch + Math.sin(G.elapsed * 0.22 + e.phase) * 1.1;
  if (e.state === "alert" && (e.searchT += dt) > 16) { e.state = "patrol"; e.searchT = 0; }
  return Math.atan2(e.knownX - e.x, e.knownZ - e.z);
}

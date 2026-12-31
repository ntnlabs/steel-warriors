/* ============================================================
   STEEL LEGION '89 — js/world.js
   Svet: stavba mapy podľa misie, vegetácia, budovy, props, ničiteľné objekty.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- SVET V2: mapa podľa misie (MAPS) v Babylone ----------
   Rozloženie určuje MAP (veľkosť, jazero, mesto, vrch, púšť, hrebene,
   lesy), grafika je z laboratória: PBR materiály s procedurálnymi
   textúrami, shader voda, tiene a Havok props. */
var worldRoot = null, terrainMesh = null, roadMesh = null, routeMesh = null, waterMesh = null, waterMat = null;
var starMesh = null, moonMesh = null, worldAggs = [];

/* Materiály sveta majú dva režimy, aby sa pri reštarte misie nehromadili:
   - worldMat(): vzhľad je v každej misii rovnaký a za hry sa nemení —
     vyrobí sa raz a ďalšie misie ho použijú znova (stromy, strechy,
     fasády, dvere, cesta konvoja). Nikdy sa neničí.
   - ownWorldMat(): patrí jednej misii (závisí od mapy alebo sa za hry
     mení — obloha, voda, fasáda konkrétneho domu). cleanupWorld() ho
     zničí; textúru zničí len vtedy, keď ju materiál dostal ako vlastnú. */
var worldMatCache = {};
function worldMat(name, make) {
  if (!worldMatCache[name]) worldMatCache[name] = make(name);
  return worldMatCache[name];
}
function ownWorldMat(mat, ownTexture) {
  mat._own = true;
  if (ownTexture) mat._ownTexture = ownTexture;
  return mat;
}

/* ZEM: dve textúry v rôznej mierke, aby sa vzor na mape neopakoval.
   patches = svetlejšie a tmavšie fľaky (raz za 64 m), grain = zrno,
   kamienky a ich reliéf (raz za 7,3 m). Obe na okrajoch nadväzujú.
   Farbu určujú vrcholy terénu; textúry sú spoločné pre všetky misie. */
var groundTex = null;
function groundTextures() {
  if (groundTex) return groundTex;
  function tex(px, N) {
    var t = B.RawTexture.CreateRGBATexture(px, N, N, scene, true, false, B.Texture.TRILINEAR_SAMPLINGMODE);
    t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 16;
    return t;
  }
  var N = 512, big = tileNoise(N, 8, 256, 0.72), px = new Uint8Array(N * N * 4), i, k, x, z;
  for (i = 0; i < N * N; i++) {
    k = 1 + (big[i] - 0.5) * 0.45;
    px[i * 4] = clamp(170 * k, 0, 255); px[i * 4 + 1] = clamp(156 * k, 0, 255);
    px[i * 4 + 2] = clamp(132 * k, 0, 255); px[i * 4 + 3] = 255;
  }
  var patches = tex(px, N);
  N = 1024;
  var h = tileNoise(N, 32, 512, 0.8), rnd = rng(1989);
  for (i = 0; i < 1500; i++) { /* kamienky: hladké kopčeky */
    var r = 3 + rnd() * rnd() * 13, cx = Math.floor(rnd() * N), cz = Math.floor(rnd() * N), up = 0.1 + rnd() * 0.25;
    for (z = -Math.ceil(r); z <= r; z++) for (x = -Math.ceil(r); x <= r; x++) {
      k = 1 - (x * x + z * z) / (r * r);
      if (k > 0) h[((cz + z + N) % N) * N + (cx + x + N) % N] += up * Math.sqrt(k);
    }
  }
  var mean = 0;
  for (i = 0; i < N * N; i++) mean += h[i] / (N * N);
  px = new Uint8Array(N * N * 4);
  for (z = 0; z < N; z++) for (x = 0; x < N; x++) { /* R = svetlosť, A a G = sklon, B = drsnosť */
    i = z * N + x;
    var nx = (h[z * N + (x + N - 1) % N] - h[z * N + (x + 1) % N]) * 1.7,
        nz = (h[((z + N - 1) % N) * N + x] - h[((z + 1) % N) * N + x]) * 1.7, len = Math.hypot(nx, nz, 1);
    px[i * 4] = clamp(127.5 + (h[i] - mean) * 130, 0, 255);
    px[i * 4 + 1] = 127.5 + nz / len * 127; px[i * 4 + 2] = 128; px[i * 4 + 3] = 127.5 + nx / len * 127;
  }
  return groundTex = { patches: patches, grain: tex(px, N) };
}
function facadeMaterial(baseHex, seed) {
  var rnd = rng(seed);
  var dt = new B.DynamicTexture("facade" + seed, { width: 256, height: 256 }, scene, true);
  var c = dt.getContext();
  c.fillStyle = baseHex; c.fillRect(0, 0, 256, 256);
  for (var i = 0; i < 2600; i++) {
    c.fillStyle = rnd() < 0.5 ? "rgba(0,0,0,0.10)" : "rgba(255,246,230,0.08)";
    c.fillRect(rnd() * 256, rnd() * 256, 1.8, 1.8);
  }
  for (var y = 18; y < 220; y += 42) for (var x = 16; x < 230; x += 42) {
    if (rnd() < 0.3) continue;
    c.fillStyle = "#2e2c2a"; c.fillRect(x - 3, y - 3, 26, 32);
    c.fillStyle = rnd() < 0.4 ? "#ffe1a1" : "#b9d2de"; c.fillRect(x, y, 20, 26);
    c.fillStyle = "rgba(255,255,255,0.35)"; c.fillRect(x + 2, y + 2, 7, 10);
  }
  c.fillStyle = "rgba(30,26,22,0.85)"; c.fillRect(0, 236, 256, 20);
  dt.update(); dt.anisotropicFilteringLevel = 8;
  var m = new B.PBRMaterial("facadeMat" + seed, scene);
  m.albedoTexture = dt; m.roughness = 0.88; m.metallic = 0.04;
  m.maxSimultaneousLights = MAX_SIM_LIGHTS;
  m.emissiveTexture = dt; m.emissiveColor = new B.Color3(0.06, 0.05, 0.04);
  return m;
}
function cityRoadTexture() {
  /* jeden blok mesta 24 × 24 m s križovatkou v rohu; opakuje sa po celom meste */
  var S = IS_MOBILE ? 512 : 1024, dt = new B.DynamicTexture("cityRoads", { width: S, height: S }, scene, true);
  var c = dt.getContext(), k = S / 24, m;
  function rect(x, z, w, d) { c.fillRect(x * k, z * k, w * k, d * k); }
  c.clearRect(0, 0, S, S);
  /* chodníky, potom vozovky, aby na križovatke chodník nepreťal cestu */
  [["#8b8d88", 3.8], ["#4b4e50", 2.8]].forEach(function (band) {
    var h = band[1];
    c.fillStyle = band[0];
    rect(0, 0, h, 24); rect(24 - h, 0, h, 24); rect(0, 0, 24, h); rect(0, 24 - h, 24, h);
  });
  /* prerušovaná stredná čiara, mimo križovatiek */
  c.fillStyle = "#c9b264";
  for (m = 5; m < 20; m += 5.4) {
    rect(0, m, 0.14, 2.6); rect(23.86, m, 0.14, 2.6); rect(m, 0, 2.6, 0.14); rect(m, 23.86, 2.6, 0.14);
  }
  dt.update(false);
  dt.hasAlpha = true; dt.anisotropicFilteringLevel = 8; dt.coordinatesIndex = 1;
  dt.wrapU = dt.wrapV = B.Texture.WRAP_ADDRESSMODE;
  return dt;
}
/* PÁSY NA ZEMI (ulice, cesta konvoja) sú vyrezané z trojuholníkov terénu:
   ležia presne na ňom a kráter ich preliači spolu so zemou (addCrater).
   Bod = [x, y, z, normála 3, uv terénu 2, prípadne ďalšie súradnice].
   cutPoly nechá časť mnohouholníka, kde je hodnota n na dir strane od lim. */
function cutPoly(poly, n, dir, lim) {
  var out = [];
  poly.forEach(function (a, i) {
    var b = poly[(i + 1) % poly.length], da = (a[n] - lim) * dir, db = (b[n] - lim) * dir;
    if (da >= 0) out.push(a);
    if (da * db < 0) out.push(a.map(function (q, j) { return q + (b[j] - q) * da / (da - db); }));
  });
  return out;
}
/* trojuholníky terénu ako trojice bodov; extra(x, z) pridá ďalšie súradnice, null bod vynechá */
function groundPolys(extra) {
  var pos = terrainMesh.getVerticesData(B.VertexBuffer.PositionKind), nor = terrainMesh.getVerticesData(B.VertexBuffer.NormalKind);
  var uv = terrainMesh.getVerticesData(B.VertexBuffer.UVKind), idx = terrainMesh.getIndices(), at = [], out = [], v;
  for (v = 0; v < pos.length / 3; v++) {
    var more = extra(pos[v * 3], pos[v * 3 + 2]);
    at.push(more && [pos[v * 3], pos[v * 3 + 1] + 0.03, pos[v * 3 + 2],
      nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2], uv[v * 2], uv[v * 2 + 1]].concat(more));
  }
  for (v = 0; v < idx.length; v += 3)
    if (at[idx[v]] && at[idx[v + 1]] && at[idx[v + 2]]) out.push([at[idx[v]], at[idx[v + 1]], at[idx[v + 2]]]);
  return out;
}
function groundPatch() {
  var vd = new B.VertexData(), at = {};
  vd.positions = []; vd.normals = []; vd.uvs = []; vd.uvs2 = []; vd.indices = [];
  return {
    lay: function (poly, uv2) {
      var ids = poly.map(function (p) {
        var key = p[0].toFixed(2) + "," + p[2].toFixed(2);
        if (at[key] == null) {
          at[key] = vd.positions.length / 3;
          vd.positions.push(p[0], p[1], p[2]); vd.normals.push(p[3], p[4], p[5]); vd.uvs.push(p[6], p[7]);
          vd.uvs2.push.apply(vd.uvs2, uv2(p));
        }
        return at[key];
      });
      for (var n = 2; n < ids.length; n++) vd.indices.push(ids[0], ids[n - 1], ids[n]);
    },
    mesh: function (name) {
      var m = new B.Mesh(name, scene);
      vd.applyToMesh(m, true);
      m.isPickable = false; m.parent = worldRoot;
      return reg(m, false, true, false);
    }
  };
}
/* ulice medzi domami mriežky MAP.city (rozstup 24 m), 3 m za krajnú os */
function buildRoads() {
  var city = MAP.city, x0 = city.x - city.cols * 12, z0 = city.z - city.rows * 12;
  var hx = city.cols * 12 + 3, hz = city.rows * 12 + 3, patch = groundPatch();
  groundPolys(function (x, z) {
    return Math.abs(x - city.x) < hx + 16 && Math.abs(z - city.z) < hz + 16 && [];
  }).forEach(function (poly) {
    [[0, city.x, hx], [2, city.z, hz]].forEach(function (s) {
      poly = cutPoly(cutPoly(poly, s[0], 1, s[1] - s[2]), s[0], -1, s[1] + s[2]);
    });
    (MAP.lake && MAP.lake.river ? [-1, 1].map(function (side) { /* ulice končia na nábreží */
      return cutPoly(poly, 2, side, MAP.lake.z + side * (MAP.lake.rz + 1.4));
    }) : [poly]).forEach(function (part) {
      patch.lay(part, function (p) { return [(p[0] - x0) / 24, (p[2] - z0) / 24]; });
    });
  });
  roadMesh = patch.mesh("cityRoads");
  roadMesh.material = worldMat(MAP.plan ? "dubaiRoad" : "roadMat", function (n) {
    var mat = groundPatchMat(n, MAP.plan ? dubaiRoadTexture() : cityRoadTexture());
    mat.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHATEST;
    mat.zOffset = -1;
    return mat;
  });
}
function groundPatchMat(name, tex) {
  var mat = new B.PBRMaterial(name, scene);
  mat.albedoTexture = tex;
  mat.detailMap.isEnabled = true; /* zrno zeme zdrsní aj asfalt */
  mat.detailMap.texture = terrainMesh.material.detailMap.texture;
  mat.detailMap.diffuseBlendLevel = 0.5; mat.detailMap.bumpLevel = 0.5;
  mat.metallic = 0; mat.maxSimultaneousLights = MAX_SIM_LIGHTS;
  return mat;
}

/* CESTA (MAP.route) je vyrezaná z trojuholníkov terénu, takže na ňom leží
   ako ulice a nikde sa neponorí. Vedie od začiatku trasy po prvú ulicu
   mestečka na jej konci. Textúra: naprieč 11 m, pozdĺž 14 m. */
var ROUTE_HALF = 5.5;
function routeTexture() {
  var dt = new B.DynamicTexture("routeTex", { width: 256, height: 512 }, scene, true), c = dt.getContext();
  c.fillStyle = "#4b4e50"; c.fillRect(0, 0, 256, 512);
  c.fillStyle = "#c9b264"; c.fillRect(124, 200, 8, 117); /* čiara 0,35 × 3,2 m */
  dt.update(false);
  dt.anisotropicFilteringLevel = 8; dt.coordinatesIndex = 1;
  dt.wrapV = B.Texture.WRAP_ADDRESSMODE;
  return dt;
}
function buildRoute() {
  var end = routeLengths().total + 2, last = routePointAt(end), town = MAP.city && MAP.city.z - MAP.city.rows * 12 - 2.1;
  if (town && inCity(last.x, town, 0)) end += (town - last.z) / Math.cos(last.yaw) - 2;
  var hall = convoyHall(), patch = groundPatch();
  groundPolys(function (x, z) { /* 8 = do strany od osi, 9 = pozdĺž */
    var rc = routeCoords(x, z);
    return Math.abs(rc.side) <= 22 && [rc.side, rc.s];
  }).forEach(function (poly) {
    if (hall) /* vjazd z ulice k bráne */
      patch.lay(cutPoly(cutPoly(cutPoly(cutPoly(poly, 0, 1, hall.gate - 2.5), 0, -1, hall.gate + 2.5), 2, 1, hall.street), 2, -1, hall.front + 0.2),
        function (p) { return [(p[0] - hall.gate) / (2 * ROUTE_HALF) + 0.24, p[9] / 14]; });
    patch.lay(cutPoly(cutPoly(cutPoly(cutPoly(poly, 8, 1, -ROUTE_HALF), 8, -1, ROUTE_HALF), 9, 1, -2), 9, -1, end),
      function (p) { return [p[8] / (2 * ROUTE_HALF) + 0.5, p[9] / 14]; });
  });
  routeMesh = patch.mesh("convoyRoad");
  routeMesh.material = worldMat("convoyRoad", function (n) {
    var m = groundPatchMat(n, routeTexture());
    m.zOffset = -2;
    return m;
  });
}

/* mokrá zem je tmavšia a leskne sa, asfalt viac než hlina */
function soakGround() {
  var wet = G.weather.wet;
  [terrainMesh, roadMesh, routeMesh].forEach(function (m, road) {
    if (!m) return;
    m.material.roughness = road ? 0.92 - 0.55 * wet : 0.96 - 0.5 * wet;
    m.material.albedoColor.set(1 - 0.4 * wet, 1 - 0.4 * wet, 1 - 0.4 * wet);
  });
}

function buildWorld() {
  worldRoot = node(null, "worldRoot", 0, 0, 0);
  G.destructibles = []; G.rocks = []; G.craters = []; G.anims = [];
  G.cityTotal = 0; G.cityLost = 0;
  placeCliffs();

  /* terén s vrcholovými farbami podľa biómu; veľkosť podľa mapy misie */
  var seg = Math.round(Math.max(96, Math.min(IS_MOBILE ? 144 : 196,
    Math.max(MAP.w, MAP.d) * (IS_MOBILE ? 0.16 : 0.22))));
  terrainMesh = B.MeshBuilder.CreateGround("ground",
    { width: MAP.w, height: MAP.d, subdivisions: seg, updatable: true }, scene);
  var pos = terrainMesh.getVerticesData(B.VertexBuffer.PositionKind);
  var colors = new Float32Array(pos.length / 3 * 4);
  var pal = {
    grassA: [0.36, 0.51, 0.26], grassB: [0.28, 0.41, 0.20], meadow: [0.54, 0.65, 0.33],
    sandA: [0.85, 0.73, 0.47], sandB: [0.74, 0.60, 0.35], sandWet: [0.60, 0.50, 0.32],
    snowA: [1.22, 1.40, 1.72], snowB: [1.06, 1.24, 1.55], snowRock: [0.42, 0.45, 0.50],
    rockA: [0.43, 0.40, 0.37], rockB: [0.29, 0.27, 0.25], dirt: [0.49, 0.42, 0.26],
    forestFloor: [0.25, 0.35, 0.18], steppe: [0.56, 0.54, 0.31]
  };
  function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  for (var i = 0; i < pos.length; i += 3) {
    var x = pos[i], z = pos[i + 2], h = terrainH(x, z);
    pos[i + 1] = h;
    var b = biomeAt(x, z, h), n = hash(Math.floor(x * 1.7), Math.floor(z * 1.7)),
        n2 = hash(Math.floor(x / 9) + 31, Math.floor(z / 9) + 7);
    var slope = Math.abs(terrainH(x + 3, z) - h) + Math.abs(terrainH(x, z + 3) - h), col;
    if (b === "snow") { col = mixc(pal.snowA, pal.snowB, n * .65); if (slope > 2.4) col = mixc(col, pal.snowRock, .6); }
    else if (h < 0.9) col = mixc(mixc(pal.sandA, pal.sandB, n * .7), pal.sandWet, .55);
    else if (b === "rock") col = mixc(pal.rockA, pal.rockB, n * .75);
    else {
      col = mixc(pal.grassA, pal.grassB, n * .62);
      if (n2 > .72) col = mixc(col, pal.meadow, .55);
      else if (n2 < .14) col = mixc(col, pal.forestFloor, .6);
      if (n > .9) col = mixc(col, pal.dirt, .45);
      var dry = dryAt(x, z);
      if (dry) col = mixc(col, MAP.hot ? mixc(pal.sandA, pal.sandB, n * .7) : mixc(pal.steppe, pal.dirt, n * .8), dry);
      if (h < 1.5) col = mixc(col, pal.sandWet, .4 * (1 - dry));
      if (slope > 2.1) col = mixc(col, pal.rockB, .6);
    }
    var ci = i / 3 * 4;
    colors[ci] = col[0]; colors[ci + 1] = col[1]; colors[ci + 2] = col[2]; colors[ci + 3] = 1;
  }
  var normals = [];
  B.VertexData.ComputeNormals(pos, terrainMesh.getIndices(), normals);
  terrainMesh.updateVerticesData(B.VertexBuffer.PositionKind, pos);
  terrainMesh.updateVerticesData(B.VertexBuffer.NormalKind, normals);
  if (MAP.plan) openRiver(pos);
  terrainMesh.setVerticesData(B.VertexBuffer.ColorKind, colors);
  terrainMesh.useVertexColors = true;
  var terrainMat = new B.PBRMaterial("terrainMat", scene);
  ownWorldMat(terrainMat);
  var ground = groundTextures();
  terrainMat.albedoTexture = ground.patches;
  ground.patches.uScale = MAP.w / 64; ground.patches.vScale = MAP.d / 64;
  terrainMat.detailMap.isEnabled = true;
  terrainMat.detailMap.texture = ground.grain;
  terrainMat.detailMap.diffuseBlendLevel = 0.8; terrainMat.detailMap.bumpLevel = 0.8;
  ground.grain.uScale = MAP.w / 7.3; ground.grain.vScale = MAP.d / 7.3;
  terrainMat.metallic = 0;
  terrainMat.maxSimultaneousLights = MAX_SIM_LIGHTS;
  terrainMesh.material = terrainMat;
  terrainMesh.parent = worldRoot;
  reg(terrainMesh, false, true, true);
  roadMesh = null; routeMesh = null;
  if (MAP.city) buildRoads();
  if (MAP.route) buildRoute();
  /* fyzikálny terén v nízkom rozlíšení pre Havok props */
  if (physicsReady) {
    var physGround = B.MeshBuilder.CreateGround("physGround",
      { width: MAP.w, height: MAP.d,
        subdivisions: MAP.faults ? 150 : Math.round(Math.max(40, Math.min(84, Math.max(MAP.w, MAP.d) / 10))) }, scene);
    var pp = physGround.getVerticesData(B.VertexBuffer.PositionKind);
    for (var pi = 0; pi < pp.length; pi += 3) pp[pi + 1] = terrainH(pp[pi], pp[pi + 2]);
    var pn = [];
    B.VertexData.ComputeNormals(pp, physGround.getIndices(), pn);
    physGround.updateVerticesData(B.VertexBuffer.PositionKind, pp);
    physGround.updateVerticesData(B.VertexBuffer.NormalKind, pn);
    physGround.isVisible = false; physGround.isPickable = false;
    physGround.parent = worldRoot;
    try {
      worldAggs.push(new B.PhysicsAggregate(physGround, B.PhysicsShapeType.MESH,
        { mass: 0, friction: 1.0, restitution: 0 }, scene));
    } catch (e) { /* props bez terénu spadnú na rovinu — lepšie než pád hry */ }
  }
  if (MAP.plan) buildDecks();
  markCliffs();

  /* jazero: shader voda z laboratória, elipsa podľa mapy */
  waterMesh = null;
  if (MAP.lake) {
  var river = MAP.lake.river;
  if (!river) {
  var wet = B.MeshBuilder.CreateDisc("lakeWet", { radius: 1, tessellation: 56 }, scene);
  wet.scaling.set(MAP.lake.rx * 1.07, MAP.lake.rz * 1.07, 1);
  wet.rotation.x = -Math.PI / 2; wet.position.set(MAP.lake.x, 0.68, MAP.lake.z);
  var wetMat = ownWorldMat(new B.PBRMaterial("wetMat", scene));
  wetMat.albedoColor = B.Color3.FromHexString("#8a7355"); wetMat.roughness = 0.6;
  wetMat.maxSimultaneousLights = MAX_SIM_LIGHTS;
  wet.material = wetMat; wet.isPickable = false; wet.parent = worldRoot;
  reg(wet, false, true, false);
  }
  waterMat = new B.ShaderMaterial("waterMat", scene, {
    vertexSource: "precision highp float; attribute vec3 position; attribute vec3 normal;" +
      "uniform mat4 worldViewProjection; uniform mat4 world; varying vec3 vW; varying vec3 vN;" +
      "void main(){ vec4 wp = world * vec4(position,1.0); vW = wp.xyz;" +
      " vN = normalize(mat3(world[0].xyz, world[1].xyz, world[2].xyz) * normal);" +
      " gl_Position = worldViewProjection * vec4(position,1.0); }",
    fragmentSource: "precision highp float; varying vec3 vW; varying vec3 vN;" +
      "uniform float time; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 deep; uniform vec3 skyCol; uniform vec3 cameraPosition;" +
      "uniform vec3 hazeCol; uniform float hazeDensity; uniform float rain; uniform float alpha; uniform vec4 sunk[4];" +
      /* kruhy po kvapkách: v každom štvorci siete sa rozbieha jeden, zakaždým inde */
      "float drops(vec2 g){ vec2 c = floor(g); float h = fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453);" +
      " float age = time * 1.3 + h, t = fract(age), r = fract(h * 57.3 + floor(age) * 0.618);" +
      " if (r > rain) return 0.0;" +
      " float d = distance(fract(g), vec2(0.5) + (vec2(r / rain, fract(r * 91.7)) - 0.5) * 0.3);" +
      " return smoothstep(0.045, 0.0, abs(d - t * 0.3)) * (1.0 - t) * (1.0 - t); }" +
      "void main(){ vec3 rip = vec3(" +
      " sin(vW.x*0.55 + time*1.4) + sin(vW.z*0.8 - time*1.1) + sin((vW.x+vW.z)*0.34 + time*0.7)," +
      " 0.0," +
      " cos(vW.z*0.62 + time*1.3) + sin(vW.x*0.47 - time*0.9) + cos((vW.x-vW.z)*0.3 - time*0.6));" +
      " vec3 n = normalize(vN + rip * 0.05);" +
      " vec3 viewDir = normalize(cameraPosition - vW);" +
      " float haze = distance(cameraPosition, vW) * hazeDensity;" +
      /* zospodu: v kruhu nad hlavou svet nad hladinou, okolo neho len odraz hĺbky */
      " if (cameraPosition.y < vW.y) {" +
      "  vec3 m = normalize(vec3(rip.x * 0.045, 1.0, rip.z * 0.045)); float up = max(dot(m, -viewDir), 0.0);" +
      "  float open = smoothstep(0.62, 0.74, up);" +
      "  vec3 through = skyCol * vec3(0.55, 0.95, 0.95) * (0.35 + 0.75 * up) + sunCol * vec3(0.7, 1.0, 0.9)" +
      "   * (0.9 * pow(max(dot(refract(-viewDir, -m, 1.33), normalize(sunDir)), 0.0), 60.0) + 0.10);" +
      "  vec3 c = mix(hazeCol * (0.75 + 0.5 * m.x * 8.0), through, open) + skyCol * 0.25 * smoothstep(0.05, 0.0, abs(up - 0.68));" +
      "  gl_FragColor = vec4(mix(hazeCol, c, exp(-haze * haze)), mix(0.98, 0.8, open)); return; }" +
      " float fres = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);" +
      " vec3 col = mix(deep, skyCol, 0.12 + 0.45 * fres);" +
      /* disk jazera má normálu nadol — odlesk slnka a mesiaca ju potrebuje nahor */
      " n = normalize(vec3(rip.x * 0.05, 1.0, rip.z * 0.05));" +
      " vec3 hv = normalize(normalize(sunDir) + viewDir);" +
      " col += sunCol * pow(max(dot(n, hv), 0.0), 110.0) * 1.15;" +
      " col += sunCol * pow(max(dot(n, hv), 0.0), 9.0) * 0.10;" +
      " if (rain > 0.0) col += (skyCol + 0.04) * (drops(vW.xz * 0.8) + drops(vW.zx * 1.2 + 3.7))" +
      " * 0.45 * exp(-distance(cameraPosition, vW) * 0.02);" +
      /* opar rovnako, ako ho PBR materiály rátajú na teréne okolo */
      " col = mix(hazeCol, col, pow(exp(-haze * haze), 2.2));" +
      /* mech v hlbokej vode: čím dlhšia cesta vodou k nemu, tým menej ho vidno */
      " float a = alpha;" +
      " for (int i = 0; i < 4; i++) if (sunk[i].w > 0.0) {" +
      "  float far = dot(vW - sunk[i].xyz, viewDir), off = distance(vW - viewDir * far, sunk[i].xyz);" +
      "  if (far > 0.0) a = max(a, mix(alpha, 1.0, (1.0 - exp(-far * 0.22)) * smoothstep(sunk[i].w * 1.7, sunk[i].w * 0.7, off))); }" +
      " gl_FragColor = vec4(col, a); }"
  }, { attributes: ["position", "normal"],
       uniforms: ["worldViewProjection", "world", "time", "sunDir", "sunCol", "deep", "skyCol", "cameraPosition", "hazeCol", "hazeDensity", "rain", "alpha", "sunk"],
       needAlphaBlending: true });
  waterMat.backFaceCulling = false;
  ownWorldMat(waterMat);
  waterMat.setFloat("time", 0);
  waterMat.setFloat("alpha", MAP.plan ? 0.62 : 0.88);
  waterMat.setArray4("sunk", new Array(16).fill(0));
  waterMesh = river ? B.MeshBuilder.CreatePlane("lake", { size: 2 }, scene)
    : B.MeshBuilder.CreateDisc("lake", { radius: 1, tessellation: 64 }, scene);
  waterMesh.scaling.set(river ? MAP.w / 2 + 260 : MAP.lake.rx, MAP.lake.rz + (river ? 0.6 : 0), 1);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(MAP.lake.x, WATER_Y, MAP.lake.z);
  waterMesh.material = waterMat;
  waterMesh.isPickable = false;
  waterMesh.parent = worldRoot;
  }

  /* vzdialené hory + oblaky + hviezdy + mesiac */
  var hillMat = worldMat("hillMat", function (n) { return pbr(n, "#71806e", 1, 0); });
  for (i = MAP.plan ? 14 : 0; i < 14; i++) { /* za Dubajom sú mrakodrapy */
    var a = i / 14 * Math.PI * 2 + Math.sin(i * 7.3) * 0.14, r = Math.max(MAP.w, MAP.d) / 2 + 150 + (i % 4) * 42;
    var hill = B.MeshBuilder.CreateCylinder("hill" + i, {
      height: 44 + (i % 5) * 15, diameterTop: 14 + (i % 3) * 22,
      diameterBottom: 190 + (i % 4) * 60, tessellation: 9 }, scene);
    hill.position.set(Math.sin(a) * r, 8, Math.cos(a) * r);
    hill.rotation.y = i * 1.7;
    hill.material = hillMat; hill.isPickable = false; hill.parent = worldRoot;
    hill.freezeWorldMatrix();
  }
  resetClouds();
  rainWind = Math.random() * 6.28;
  var starMat = ownWorldMat(new B.StandardMaterial("starMat", scene));
  starMat.emissiveColor = new B.Color3(1, 1, 1);
  starMat.diffuseColor = new B.Color3(0, 0, 0);
  starMat.alpha = 0; starMat.disableLighting = true;
  starMat.fogEnabled = false; /* hviezdy a mesiac sú za oparom, inak by v ňom stmavli */
  starMesh = B.MeshBuilder.CreateSphere("star", { diameter: 1.7, segments: 6 }, scene);
  starMesh.material = starMat; starMesh.isPickable = false; starMesh.parent = skyDome;
  starMesh.alphaIndex = 0; /* pod oblakmi */
  for (i = 0; i < 420; i++) {
    var sa = Math.random() * Math.PI * 2, se = Math.random() * Math.PI * .46 + 0.06;
    var mtx = B.Matrix.Translation(Math.cos(sa) * Math.cos(se) * 720,
      Math.sin(se) * 720, Math.sin(sa) * Math.cos(se) * 720);
    starMesh.thinInstanceAdd(mtx);
  }
  starMesh.thinInstanceRefreshBoundingInfo();
  buildMoon();

  buildVegetation();
  buildBuildings();
  spawnWorldProps();
  buildConvoyWorld();
}

/* MESIAC: každá misia dostane náhodný deň 30-dňového cyklu. Dni 13–16 sú
   spln (4 z 30), okolo dňa 0 je nov. lag = o koľko mesiac zaostáva za
   slnkom na oblohe: spln vychádza pri západe slnka, prvá štvrť vtedy už
   stojí vysoko a okolo polnoci zapadne. light = podiel svetla splnu.
   V testovacej verzii sa deň dá určiť napevno: ?mesiac=14 */
function buildMoon() {
  var day = parseInt(testParam("mesiac"), 10);
  day = day >= 0 ? day % 30 : Math.floor(Math.random() * 30);
  var lag = (day + 0.5) / 30 * Math.PI * 2;
  var edge = day >= 13 && day <= 16 ? -1 : Math.cos(lag); /* hranica tieňa: 1 nov, -1 spln */
  var mat = new B.StandardMaterial("moonMat", scene);
  mat.emissiveColor = B.Color3.FromHexString("#dfe9ff");
  mat.diffuseColor = new B.Color3(0, 0, 0);
  mat.disableLighting = true; mat.backFaceCulling = false; mat.fogEnabled = false;
  /* osvetlená časť kotúča: od okraja (+x, k slnku ho natáča updateSky) po tieň */
  var shape = new B.VertexData(), pos = [], idx = [], col = [], R = 26, N = 32;
  for (var i = 0; i <= N; i++) {
    var a = (i / N - 0.5) * Math.PI, x = Math.cos(a) * R, y = Math.sin(a) * R, v = i * 2;
    pos.push(x, y, 0, x * edge, y, 0);
    col.push(1.9, 1.9, 1.9, 1, 1.9, 1.9, 1.9, 1);
    if (i) idx.push(v - 2, v - 1, v, v, v - 1, v + 1);
  }
  shape.positions = pos; shape.indices = idx; shape.colors = col;
  moonMesh = new B.Mesh("moon", scene);
  shape.applyToMesh(moonMesh);
  moonMesh.material = mat; moonMesh.isPickable = false; moonMesh.parent = skyDome;
  moonMesh.alphaIndex = 1; /* nad hviezdami, pod oblakmi */
  moonMesh.userData = { lag: lag, light: Math.pow((1 - edge) / 2, 1.5) };
}

/* listy, ihličie, kôra: farba s jemným flakatým šumom (spoločná textúra) */
var plantTex = null;
function plantMat(name, hex) {
  return worldMat(name, function (n) {
    if (!plantTex) {
      var N = 128, noise = tileNoise(N, 8, 64, 0.8), px = new Uint8Array(N * N * 4);
      for (var i = 0; i < N * N; i++) {
        px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = clamp(225 + (noise[i] - 0.5) * 230, 0, 255);
        px[i * 4 + 3] = 255;
      }
      plantTex = B.RawTexture.CreateRGBATexture(px, N, N, scene, true, false, B.Texture.TRILINEAR_SAMPLINGMODE);
      plantTex.wrapU = plantTex.wrapV = B.Texture.WRAP_ADDRESSMODE;
      plantTex.uScale = 3; plantTex.vScale = 2;
    }
    var m = pbr(n, hex, 0.93, 0);
    m.albedoColor = m.albedoColor.toLinearSpace();
    m.albedoTexture = plantTex;
    return m;
  });
}
/* časť pokusov kedysi padla na zakázané miesta (mesto, jazero, cesta) a strom
   nevyrástol; dnes sa miesto nájde vždy, preto menej, nech je stromov ako predtým */
var TREE_FILL = 0.88;
function buildVegetation() {
  var leafMats = ["#63803e", "#708a48", "#58743a", "#7a8f4c"].map(function (hex, i) { return plantMat("leaf" + i, hex); });
  var pineMats = ["#46603a", "#506a40", "#3d5535"].map(function (hex, i) { return plantMat("pine" + i, hex); });
  var bark = plantMat("bark", "#7a5f42");
  var snowMat = worldMat("snowTop", function (n) { return pbr(n, "#e8f0f6", 0.85, 0); });
  var cactusMat = plantMat("cactus", "#5c7a4c");
  /* LES, NIE SÁD: na miestach lesov mapy rastú väčšie lesy, hustejšie
     v strede a redšie na okraji; medzi nimi sú skupinky po pár stromov
     a samotári. Porast sa rozrastá od prvého stromu (každý ďalší sa chytí
     pár metrov od niektorého staršieho), preto má nepravidelný tvar;
     druh drží spolu. Na horúcej mape sú lesy palmové háje a zvyšok
     kaktusy; v suchej stepi rastú listnáče a suché kríky. */
  var areaK = MAP.w * MAP.d / 1000;
  var treeCap = IS_MOBILE ? (MAP.treeCapMobile || 330) : (MAP.treeCap || 480);
  var count = MAP.trees != null ? MAP.trees : Math.round(TREE_FILL * Math.max(170, Math.min(treeCap,
    areaK * (MAP.forest || 1.6) * (IS_MOBILE ? 0.72 : 1))));
  var spots = [];
  function treeFits(x, z) {
    var h = terrainH(x, z);
    return Math.abs(x) < MAP.w / 2 - 14 && Math.abs(z) < MAP.d / 2 - 14 && h >= (MAP.deep ? 0.3 : 1.1) && h <= (MAP.treeLine || 24) && !rough(x, z, 3.5)
      && !inCity(x, z, 6) && routeDist(x, z) >= 11 && lakeQ(x, z) >= 1.08 /* mesto, cesta konvoja, jazero */
      && Math.hypot(x - MAP.start[0], z - MAP.start[1]) >= 16             /* čistinka pri štarte */
      && !nearFlag(x, z, FLAG_R - 1)
      && !(MAP.clear && Math.hypot(x - MAP.clear[0], z - MAP.clear[1]) < MAP.clear[2])
      && !(MAP.farms || []).some(function (f) { return Math.hypot(x - f[0], z - f[1]) < 10; });
  }
  function crowded(list, x, z, r) {
    return list.some(function (s) { return Math.hypot(s.x - x, s.z - z) < r; });
  }
  function plant(cx, cz, size, spread) {
    var alone = size === 1, where = biomeAt(cx, cz, terrainH(cx, cz));
    if (!treeFits(cx, cz) || crowded(spots, cx, cz, alone ? 14 : 9)) return;
    var pine = where === "dry" ? 0 : alone ? 0.4 : where === "snow" || Math.random() < 0.55 ? 0.92 : 0.1, stand = [{ x: cx, z: cz }];
    for (var grow = 0; grow < size * 8 && stand.length < size; grow++) {
      var by = stand[Math.floor(Math.random() * stand.length)], a = Math.random() * Math.PI * 2;
      var edge = stand.length / size, gap = (MAP.deep ? 5.2 : 2.9) + Math.random() * (2.6 + spread * edge);
      var gx = by.x + Math.sin(a) * gap, gz = by.z + Math.cos(a) * gap;
      if (treeFits(gx, gz) && !crowded(MAP.deep ? spots.concat(stand) : stand, gx, gz, MAP.deep ? 4.6 : 2.8 + spread * 0.35 * edge)) stand.push({ x: gx, z: gz });
    }
    var main = { conifer: Math.floor(Math.random() * 3), broadleaf: Math.floor(Math.random() * (alone ? 3 : 2)) };
    stand.forEach(function (s, i) {
      s.kind = MAP.hot ? (spread > 1 || where === "grass" ? "palm" : "cactus")
        : biomeAt(s.x, s.z, terrainH(s.x, s.z)) === "snow" || Math.random() < pine ? "conifer" : "broadleaf";
      var models = TREE_MODELS[s.kind];
      s.model = models[Math.random() < 0.85 ? main[s.kind] || 0 : Math.floor(Math.random() * models.length)];
      s.size = alone ? 1.05 + Math.random() * 0.55 : 0.75 + Math.random() * 0.85 * (1 - 0.45 * i / size);
      spots.push(s);
    });
  }
  var woods = MAP.forests || [];
  for (var tries = 0; spots.length < count && tries < 3000; tries++) { /* MAP.deep = les všade, redší, ale bez lúk */
    if (tries < woods.length * 2) { /* každý les z dvoch porastov, ktoré sa dotýkajú alebo je medzi nimi čistina */
      var fc = woods[tries % woods.length], fa = Math.random() * Math.PI * 2, fr = Math.random() * 0.45 * fc[2];
      plant(fc[0] + Math.sin(fa) * fr, fc[1] + Math.cos(fa) * fr,
        Math.round(count * 0.31 / woods.length * (0.5 + Math.random())), 6);
    } else
      plant((Math.random() * 2 - 1) * (MAP.w / 2 - 18), (Math.random() * 2 - 1) * (MAP.d / 2 - 18),
        MAP.deep ? 6 + Math.floor(Math.random() * 20) : Math.random() < 0.5 ? 1 : 2 + Math.floor(Math.random() * 6), MAP.deep ? 2 : 1);
  }
  if (MAP.plan) spots = spots.concat(dubaiPalms());
  spots.forEach(function (spot) {
    var x = spot.x, z = spot.z, h = terrainH(x, z);
    var b = biomeAt(x, z, h);
    var grp = node(worldRoot, "tree", x, h - .2, z);
    grp.rotation.y = Math.random() * Math.PI * 2;
    var sc = spot.size;
    grp.scaling.set(sc, sc, sc);
    var entry = { mesh: grp, x: x, z: z, hp: 22, maxHp: 22, type: "tree",
      radius: 1.6 * sc, dead: false, kind: spot.kind, model: treeModelsReady && spot.model };
    entry.top = entry.model ? treeHeight[entry.model] * sc : 7; /* po vrchol zastaví strelu */
    function part(mesh, cast) {
      mesh.parent = grp; mesh.metadata = mesh.metadata || {};
      mesh.metadata.shootable = true; mesh.metadata.destRef = entry;
      if (cast) shadows.addShadowCaster(mesh);
      mesh.receiveShadows = true;
      return mesh;
    }
    if (entry.model) {
      hangTreePart(spot.model + ".trunk", grp).metadata = { shootable: true, destRef: entry };
      if (spot.kind !== "cactus")
        hangTreePart(spot.model + (b === "snow" ? ".snow" : ".crown"), grp).metadata = { shootable: true, destRef: entry };
      entry.snowy = b === "snow";
      grp.getChildMeshes().forEach(function (m) { m.freezeWorldMatrix(); });
      plantInForest(entry);
    } else if (spot.kind === "cactus") {
      part(cyl(null, "cactusTrunk", 2.9, 0.48, 0.64, 0, 1.45, 0, cactusMat, 0, 0, 0, 9), true);
      part(cyl(null, "cactusArm", 1.25, 0.3, 0.3, .58, 2.0, 0, cactusMat, 0, 0, .45, 8), false);
      part(cyl(null, "cactusArmUp", .85, 0.3, 0.3, .92, 2.55, 0, cactusMat, 0, 0, 0, 8), false);
      part(cyl(null, "cactusArm2", 1.25, 0.3, 0.3, -.58, 2.0, 0, cactusMat, 0, 0, -.45, 8), false);
    } else if (spot.kind === "palm") {
      part(cyl(null, "palmTrunk", 3.4, 0.32, 0.52, 0, 1.7, 0, bark, 0, 0, .14, 8), true);
      for (var lf = 0; lf < 6; lf++) {
        var leaf = B.MeshBuilder.CreateCylinder("palmLeaf",
          { height: 2.6, diameterTop: 0.04, diameterBottom: 0.55, tessellation: 5 }, scene);
        leaf.position.set(.5, 3.55, 0); leaf.rotation.z = 1.15;
        leaf.material = leafMats[1];
        var holder = node(grp, "leafHolder", 0, 0, 0);
        holder.rotation.y = lf / 6 * Math.PI * 2;
        leaf.parent = holder;
        leaf.metadata = { shootable: true, destRef: entry };
      }
    } else if (spot.kind === "conifer") {
      var snowTop = b === "snow"; /* biele špičky len tam, kde je biela aj zem */
      var pc = pineMats[Math.floor(Math.random() * pineMats.length)];
      part(cyl(null, "trunk", 2.4, 0.52, 0.84, 0, 1.2, 0, bark, 0, 0, 0, 8), false);
      [[4.0, 3.2, 3.3], [3.0, 2.8, 5.0], [1.9, 2.1, 6.5]].forEach(function (cone, ci) {
        var cm = B.MeshBuilder.CreateCylinder("pineCone",
          { height: cone[1], diameterTop: 0.08, diameterBottom: cone[0], tessellation: 14 }, scene);
        cm.position.y = cone[2];
        cm.material = (ci === 2 && snowTop) ? snowMat : pc;
        part(cm, ci === 0);
      });
    } else {
      var lc = leafMats[Math.floor(Math.random() * leafMats.length)];
      part(cyl(null, "trunk", 2.5, 0.48, 0.8, 0, 1.25, 0, bark, 0, 0, 0, 8), false);
      [[0, 3.9, 0, 1.78], [.95, 3.3, .3, 1.2], [-.85, 3.45, -.25, 1.12], [.15, 4.6, -.4, .96]]
        .forEach(function (bl, bi) {
          var blob = B.MeshBuilder.CreateSphere("canopy",
            { diameter: bl[3] * 2, segments: 10 }, scene);
          blob.position.set(bl[0], bl[1], bl[2]);
          blob.scaling.set(1, 0.8, 1);
          blob.rotation.y = Math.random() * 3;
          blob.material = lc;
          part(blob, bi === 0);
        });
    }
    G.destructibles.push(entry);
  });
  treeShadowAt = null; /* nové stromy: tiene rozdeliť znova */
  /* kríky a trsy sú dekorácia, väčšina rastie pri stromoch; skaly zastavia strely aj mechy */
  var bushMats = [leafMats[0], leafMats[2],
    worldMat("dryBush", function (n) { return pbr(n, "#b59a5e", 0.95, 0); })];
  for (var bs = 0; bs < Math.min(IS_MOBILE ? 95 : 145, areaK * 0.42); bs++) {
    var bx = (Math.random() * 2 - 1) * (MAP.w / 2 - 16), bz = (Math.random() * 2 - 1) * (MAP.d / 2 - 16);
    if (spots.length && Math.random() < 0.65) {
      var host = spots[Math.floor(Math.random() * spots.length)];
      bx = host.x + (Math.random() - 0.5) * 9; bz = host.z + (Math.random() - 0.5) * 9;
    }
    var bh = terrainH(bx, bz);
    if (bh < 1.05 || bh > (MAP.treeLine || 10) || rough(bx, bz, 2)) continue;
    if (inCity(bx, bz, 4) || lakeQ(bx, bz) < 1.05 || routeDist(bx, bz) < 8) continue;
    var bb = biomeAt(bx, bz, bh);
    if (treeModelsReady) { /* v suchu rastú holé konáre a šípky, inde všetky tri druhy */
      var arid = bb === "sand" || bb === "dry", shrub = node(worldRoot, "bush", bx, bh - .05, bz);
      var kind = TREE_MODELS.shrub[arid ? (!MAP.hot && Math.random() < 0.4 ? 2 : 1) : Math.floor(Math.random() * 3)];
      shrub.rotation.y = Math.random() * 6.3; shrub.scaling.setAll(0.8 + Math.random() * 0.6);
      hangTreePart(kind + ".trunk", shrub);
      if (!arid || kind !== "shrub_02") hangTreePart(kind + ".crown", shrub);
      shrub.getChildMeshes().forEach(function (m) { m.isPickable = false; m.freezeWorldMatrix(); });
      continue;
    }
    var bush = B.MeshBuilder.CreateSphere("bush", { diameter: 1.1 + Math.random() * 1.2, segments: 8 }, scene);
    bush.position.set(bx, bh + .35, bz); bush.scaling.y = .7; bush.rotation.y = Math.random() * 3;
    bush.material = bb === "sand" || bb === "dry" ? bushMats[2] : bushMats[bs % 2];
    bush.parent = worldRoot; bush.isPickable = false;
    bush.receiveShadows = true; bush.freezeWorldMatrix();
  }
  function addRock(x, z, size, lift) {
    var rock = B.MeshBuilder.CreatePolyhedron("rock", { type: 2, size: size }, scene);
    rock.position.set(x, terrainH(x, z) + .25 + lift, z);
    rock.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    rock.scaling.y = .75; rock.material = MAT.rock; rock.parent = worldRoot;
    reg(rock, true, true, true);
    rock.freezeWorldMatrix();
    return rock.getBoundingInfo().boundingBox.extendSizeWorld;
  }
  /* G.rocks = pevné prekážky pre mechy (collideSolids): kruh o niečo
     menší než obrys, lebo kameň je hranatý a pri zemi užší */
  for (var rk = 0; rk < Math.min(85, areaK * 0.24); rk++) {
    var rx = (Math.random() * 2 - 1) * (MAP.w / 2 - 16), rz = (Math.random() * 2 - 1) * (MAP.d / 2 - 16), rh = terrainH(rx, rz);
    if (rh < 1 || inCity(rx, rz, 2) || routeDist(rx, rz) < 8 || nearFlag(rx, rz, FLAG_R + 2) || rough(rx, rz, 7)
      || (MAP.plan && Math.hypot(rx - MAP.start[0], rz - MAP.start[1]) < 14)) continue;
    if (rockModelsReady) { pickRock(rx, rz); continue; }
    var rext = addRock(rx, rz, .7 + Math.random() * 1.9, 0);
    G.rocks.push({ x: rx, z: rz, r: (rext.x + rext.z) / 2 * 0.85 });
  }
  /* kopy skál, 2 až 4 na mapu: veľký balvan, veniec okolo neho a zopár
     kameňov navrchu; pre pohyb sú jedna okrúhla prekážka */
  var piles = 2 + Math.floor(Math.random() * 3);
  for (var pt = 0; pt < 80 && piles > 0; pt++) {
    var px = (Math.random() * 2 - 1) * (MAP.w / 2 - 60), pz = (Math.random() * 2 - 1) * (MAP.d / 2 - 60), ph = terrainH(px, pz);
    if (ph < 1.05 || ph > (MAP.treeLine || 24) || inCity(px, pz, 14) || routeDist(px, pz) < 18 || lakeQ(px, pz) < 1.15 || nearFlag(px, pz, FLAG_R + 6) || rough(px, pz, 12)) continue;
    if (Math.hypot(px - MAP.start[0], pz - MAP.start[1]) < 45) continue;
    if ((MAP.farms || []).some(function (f) { return Math.hypot(px - f[0], pz - f[1]) < 22; })) continue;
    if (G.destructibles.some(function (d) { return Math.hypot(px - d.x, pz - d.z) < 8; })) continue; /* stromy */
    piles--;
    if (rockModelsReady) { placeRock(PILES[piles % 2], px, pz, 1); continue; }
    addRock(px, pz, 2.7, 0.4);
    var ringN = 6 + Math.floor(Math.random() * 3), pa = Math.random() * 6;
    for (var ri = 0; ri < ringN; ri++) {
      var ra = pa + ri / ringN * Math.PI * 2, rd = 3 + Math.random() * 1.1;
      addRock(px + Math.sin(ra) * rd, pz + Math.cos(ra) * rd, 1.1 + Math.random() * 0.8, 0);
    }
    for (var ti = 0; ti < 3; ti++) {
      var ta = pa + 0.5 + ti * 2.1;
      addRock(px + Math.sin(ta) * 1.5, pz + Math.cos(ta) * 1.5, 1 + Math.random() * 0.5, 2.6);
    }
    G.rocks.push({ x: px, z: pz, r: 4.8 });
  }
}

function buildBuildings() {
  var facadeCols = ["#8a7a5e", "#7a6248", "#94876a", "#6e7a84", "#86684e", "#9a8a6c", "#74866e", "#8f7458"];
  var facades = facadeCols.map(function (hex, i) {
    return worldMat("facade" + i, function () { return facadeMaterial(hex, 7300 + i * 131); });
  });
  var roofMats = ["#7a3f2e", "#4a4a50", "#5d4a38", "#6e3a30"].map(function (hex, i) {
    return worldMat("roof" + i, function (n) {
      return panelMaterial(n, hex, 7400 + i * 37, 0.9, 0.05, { size: 128, wear: 0.7 });
    });
  });
  var trimMat = worldMat("bldTrim", function (n) { return pbr(n, "#3f3a36", 0.8, 0.1); });
  var tankMat = worldMat("tankMat", function (n) { return pbr(n, "#6e5a44", 0.85, 0.1); });
  var doorMat = worldMat("doorMat", function (n) { return pbr(n, "#3a2e24", 0.7, 0.1); });
  var awnMats = ["#b03a2e", "#2e6e8a", "#3a7a44"].map(function (hex, i) {
    return worldMat("awnMat" + i, function (n) { return pbr(n, hex, 0.8, 0); });
  });
  function building(x, z, w, hh, d, isCity, model, convoy) {
    var y = terrainH(x, z);
    var grp = node(worldRoot, "building", x, model ? y : y - 0.35, z);
    grp.rotation.y = convoy ? Math.PI : model ? Math.floor(Math.random() * 4) * Math.PI / 2
      : (Math.random() < .5 ? 0 : Math.PI / 2) * (Math.random() < .25 ? 1 : 0);
    var entry = { mesh: grp, x: x, z: z, hp: 130, maxHp: 130, type: "building",
      radius: Math.max(w, d) * .62, dead: false, h: hh, w: w, d: d, parts: [],
      city: !!isCity, model: model, convoy: !!convoy };
    if (convoy) G.convoyHall = entry;
    if (isCity) G.cityTotal++;
    function part(mesh, cast) {
      mesh.parent = grp; mesh.metadata = mesh.metadata || {};
      mesh.metadata.shootable = true; mesh.metadata.destRef = entry;
      if (cast) shadows.addShadowCaster(mesh);
      mesh.receiveShadows = true;
      /* každá časť sa eviduje, aby pri kolapse padla s domom —
         inak rímsa, klimatizácia a anténa zostali visieť vo vzduchu
         a vyzerali ako strecha, ktorá prežila zničenie domu */
      entry.parts.push({ m: mesh, name: mesh.name,
        x: mesh.position.x, y: mesh.position.y, z: mesh.position.z,
        rx: mesh.rotation.x, ry: mesh.rotation.y, rz: mesh.rotation.z });
      return mesh;
    }
    if (model) raiseHouse(entry); else blockHouse();
    if (!MAP.plan && Math.random() < .45) streetLamp();
    G.destructibles.push(entry);
    return entry;
    function blockHouse() {
      /* dom má vlastný klon fasády: v noci svieti a po kolapse očernie sám */
      var bodyMat = ownWorldMat(cloneMatShared(facades[Math.floor(Math.random() * facades.length)], "facadeC"));
      var body = part(box(null, "bldBody", w, hh, d, 0, hh / 2, 0, bodyMat), true);
      entry.body = body; entry.bodyMat = bodyMat;
      part(box(null, "plinth", w + .35, .7, d + .35, 0, .35, 0, trimMat), false);
      part(box(null, "cornice", w + .45, .32, d + .45, 0, hh - .1, 0, trimMat), false);
      var roof = part(box(null, "roof", w + .25, .42, d + .25, 0, hh + .22, 0,
        roofMats[Math.floor(Math.random() * roofMats.length)]), true);
      entry.roof = roof;
      if (Math.random() < .75)
        part(box(null, "roofAC", 1.3, .7, 1.1, (Math.random() - .5) * w * .5, hh + .75,
          (Math.random() - .5) * d * .4, MAT.steel), false);
      if (Math.random() < .5) {
        part(cyl(null, "antenna", 2.4, 0.08, 0.08, w * .32, hh + 1.5, -d * .3, MAT.dark, 0, 0, 0, 6), false);
        part(box(null, "antennaBar", 1.1, .07, .07, w * .32, hh + 2.2, -d * .3, MAT.dark), false);
      }
      if (Math.random() < .3)
        part(cyl(null, "roofTank", 1.3, 1.5, 1.5, -w * .28, hh + 1.05, d * .22,
          tankMat, 0, 0, 0, 12), false);
      part(box(null, "door", 1.15, 2.15, .12, -w * .22, 1.08, d / 2 + .06,
        doorMat), false);
      part(box(null, "awning", 2.3, .12, 1.0, -w * .22, 2.42, d / 2 + .5,
        awnMats[Math.floor(Math.random() * 3)], .35), false);
    }
    function streetLamp() {
      if (propModelsReady) {
        var lx = w / 2 + 1.1, lz = d / 2 + 1.1, c = Math.cos(grp.rotation.y), s = Math.sin(grp.rotation.y);
        var post = node(grp, "lampPost", lx, terrainH(x + lx * c + lz * s, z - lx * s + lz * c) - grp.position.y, lz);
        hangProp("lamp", post, "", { destRef: entry });
        part(post, false);
        return;
      }
      part(cyl(null, "lampPole", 3.4, 0.12, 0.16, w / 2 + 1.1, 1.7, d / 2 + 1.1, MAT.dark, 0, 0, 0, 8), false);
      var lamp = B.MeshBuilder.CreateSphere("lampHead", { diameter: .34, segments: 10 }, scene);
      lamp.position.set(w / 2 + 1.1, 3.45, d / 2 + 1.1);
      lamp.material = MAT.lampAmber;
      part(lamp, false);
    }
  }
  if (MAP.plan) buildDubai(building);
  else if (MAP.city) {
    var skip = G.mission.id === "minefield" ? 0 : G.mission.guard ? .06 : .14, hall = convoyHall(), size;
    for (var bx = 0; bx < MAP.city.cols; bx++) for (var bz = 0; bz < MAP.city.rows; bz++) {
      if (hall && hall.col === bx && hall.row === bz) {
        size = HOUSES[GATE_HALL.model];
        building(hall.x, hall.z, size[0], size[2], size[1], true, GATE_HALL.model, true);
        continue;
      }
      if (Math.random() < skip) continue;
      var model = buildingModelsReady && pickCityHouse(bx, bz);
      size = HOUSES[model];
      building(MAP.city.x + (bx - (MAP.city.cols - 1) / 2) * 24,
        MAP.city.z + (bz - (MAP.city.rows - 1) / 2) * 24,
        size ? size[0] : 9 + Math.random() * 4, size ? size[2] : 6 + Math.random() * 12,
        size ? size[1] : 9 + Math.random() * 4, true, model);
    }
  }
  (MAP.farms || []).forEach(function (p) {
    building(p[0], p[1], 8, 5, 7, false, buildingModelsReady && (Math.random() < 0.6 ? "farm_01" : "farm_02"));
  });
}

function spawnWorldProps() {
  props.forEach(function (p) { if (p.agg) p.agg.dispose(); p.mesh.dispose(); });
  props = [];
  function crate(x, z, yOff) {
    var m = B.MeshBuilder.CreateBox("crate", { width: 1.25, height: 1.25, depth: 1.25 }, scene);
    m.position.set(x, terrainH(x, z) + 0.625 + (yOff || 0), z);
    m.material = crateMat; m.parent = worldRoot;
    return dressProp(addProp(m, "crate", T.world_debna, 55, B.PhysicsShapeType.BOX, 3));
  }
  /* boom: false modrý, true červený (výbušný), "mega" žltý */
  function barrel(x, z, boom, yOff) {
    var m = B.MeshBuilder.CreateCylinder("barrel", { height: 1.5, diameter: 0.95, tessellation: 18 }, scene);
    m.position.set(x, terrainH(x, z) + 0.75 + (yOff || 0), z);
    var mega = boom === "mega";
    m.material = mega ? MAT.barrelYellow : boom ? MAT.barrelRed : MAT.barrelBlue; m.parent = worldRoot;
    if (!propModelsReady) {
      var band = B.MeshBuilder.CreateCylinder("band", { height: 0.14, diameter: 0.99, tessellation: 18 }, scene);
      band.position.y = 0.35; band.material = MAT.dark; band.parent = m; band.isPickable = false;
    }
    return dressProp(addProp(m, mega ? "barrelMega" : boom ? "barrelBoom" : "barrel",
      mega ? T.world_sud_mega : boom ? T.world_sud_vybusny : T.world_sud,
      40, B.PhysicsShapeType.CYLINDER, 1), mega ? BOOMS.barrelMega.dye : boom ? BOOMS.barrelBoom.dye : "#3d6590");
  }
  function block(x, z, yOff, alongX) {
    var m = B.MeshBuilder.CreateBox("block",
      { width: alongX ? 3.4 : 1.1, height: 0.95, depth: alongX ? 1.1 : 3.4 }, scene);
    m.position.set(x, terrainH(x, z) + 0.475 + (yOff || 0), z);
    m.material = Math.random() < .5 ? MAT.block : MAT.blockB; m.parent = worldRoot;
    return dressProp(addProp(m, "block", T.world_blok, 260, B.PhysicsShapeType.BOX, 6), "", alongX ? 0 : Math.PI / 2);
  }
  /* zásobovacie body podľa mapy: štart, ulice mesta, breh jazera, farmy */
  var sf = { x: Math.sin(MAP.heading), z: Math.cos(MAP.heading) };
  var sr = { x: Math.cos(MAP.heading), z: -Math.sin(MAP.heading) };
  var sx0 = MAP.start[0], sz0 = MAP.start[1];
  crate(sx0 + sr.x * 8 + sf.x * 4, sz0 + sr.z * 8 + sf.z * 4);
  crate(sx0 + sr.x * 9.3 + sf.x * 3.8, sz0 + sr.z * 9.3 + sf.z * 3.8);
  crate(sx0 + sr.x * 8.6 + sf.x * 3.9, sz0 + sr.z * 8.6 + sf.z * 3.9, 1.25);
  barrel(sx0 + sr.x * 11 + sf.x * 6, sz0 + sr.z * 11 + sf.z * 6, true);
  barrel(sx0 + sr.x * 12.1 + sf.x * 5.4, sz0 + sr.z * 12.1 + sf.z * 5.4, true);
  crate(sx0 - sr.x * 9 + sf.x * 8, sz0 - sr.z * 9 + sf.z * 8);
  barrel(sx0 - sr.x * 11 + sf.x * 10, sz0 - sr.z * 11 + sf.z * 10, true);
  if (G.mission.id === "minefield") layMines(barrel);
  else if (MAP.city && MAP.city.narrow) { streetClutter(); if (G.mission.id === "derby") derbyKegs(barrel); }
  else if (MAP.city) {
    [[-12, 0], [12, -24], [36, 24], [-36, 24], [12, 24]].forEach(function (o) {
      var px = MAP.city.x + o[0], pz = MAP.city.z + o[1];
      crate(px, pz); crate(px + 1.3, pz + .2);
      barrel(px - 1.6, pz + 1, true); barrel(px - 2.6, pz + .4, false);
    });
    block(MAP.city.x + 12, MAP.city.z, 0, true);
    block(MAP.city.x + 12, MAP.city.z, .95, false);
    crate(MAP.city.x + 12, MAP.city.z, 1.9);
  }
  if (MAP.lake && !MAP.lake.river) {
    var la = Math.atan2(-MAP.lake.x, -MAP.lake.z); /* breh smerom k stredu mapy */
    var lx = MAP.lake.x + Math.sin(la) * MAP.lake.rx * 1.16;
    var lz = MAP.lake.z + Math.cos(la) * MAP.lake.rz * 1.16;
    barrel(lx, lz, true); barrel(lx + 1.1, lz + .6, true); crate(lx + 2.4, lz - .8);
  }
  (MAP.farms || []).forEach(function (p, i) {
    crate(p[0] + 7, p[1] + 3);
    if (i % 2 === 0) barrel(p[0] + 8.4, p[1] + 4, true);
  });
  block(sx0 + sf.x * 26 - sr.x * 14, sz0 + sf.z * 26 - sr.z * 14, 0, true);
  block(sx0 + sf.x * 26 - sr.x * 14, sz0 + sf.z * 26 - sr.z * 14, .95, true);
  if (!(MAP.city && MAP.city.narrow)) megaBarrels();
  parkCars();
  placeBonuses();
  bodiesLabel();
  /* dlhé mesto: v každej druhej-tretej uličke niečo stojí, pri kraji chodníka */
  function streetClutter() {
    var c = MAP.city;
    for (var row = 1; row <= c.rows; row++) for (var side = -1; side < 2; side += 2) {
      if (Math.random() < 0.35) continue;
      var x = c.x + side * (12 + 24 * Math.floor(Math.random() * c.cols / 2)) + (Math.random() - 0.5) * 6;
      var z = c.z + (row - c.rows / 2) * 24 + (Math.random() < 0.5 ? 3.3 : -3.3), pick = Math.random();
      if (!dryStreet(x, z)) continue;
      if (pick < 0.22) barrel(x, z, "mega");
      else if (pick < 0.55) { barrel(x, z, true); barrel(x + 1.1, z + 0.4, true); barrel(x - 1.2, z + 0.2, false); }
      else if (pick < 0.8) { crate(x, z); crate(x + 1.4, z + 0.2); crate(x + 0.6, z + 0.1, 1.25); }
      else { block(x, z, 0, true); block(x, z, .95, true); }
    }
  }
  /* žltý sud: jeden v meste, ďalší pri osamotenom dome alebo jazere. Nie
     pri štarte, pri ceste konvoja ani v meste, ktoré má hráč chrániť. */
  function megaBarrels() {
    var spots = (MAP.farms || []).map(function (f) { return [f[0] + 7.5, f[1] - 5]; });
    if (MAP.lake) spots.push([lx - 3, lz + 2]);
    spots.sort(function () { return Math.random() - 0.5; });
    if (MAP.city && !G.mission.guard) spots.unshift([MAP.city.x + 33.5, MAP.city.z + 27]);
    spots.filter(function (p) {
      return Math.hypot(p[0] - sx0, p[1] - sz0) > 50 && routeDist(p[0], p[1]) > 40
        && terrainH(p[0], p[1]) > 1 && !buildingBlock(p[0], p[1], 1);
    }).slice(0, 2).forEach(function (p) { barrel(p[0], p[1], "mega"); });
  }
}

/* ---------- efekty sveta ---------- */
function explodeFx(x, y, z, power, smoke, size) {
  var pos = new B.Vector3(x, y, z);
  /* malé zásahy (power < 0,85) sú potichu: zvuk zásahu robí pancier /
     drvenie, nie ďalší malý výbuch pri každej strele — z toho bolo
     klopkanie pri súvislej paľbe, aj keď mech stál */
  if (power >= 0.85) sndBoom(power > 1.5, pos, size || power * 18);
  function ball(diam, col, alpha, life, kind) {
    var mesh = B.MeshBuilder.CreateSphere("boomBall", { diameter: diam, segments: 16 }, scene);
    mesh.position.copyFrom(pos); mesh.material = boomMat("boomMat", col, alpha); mesh.isPickable = false;
    addEffect(mesh, kind, life);
  }
  ball(1.5 * power, new B.Color3(1, 0.5, 0.14), 0.78, 0.45, "fireball");
  ball(0.85 * power, new B.Color3(1, 0.84, 0.48), 0.88, 0.34, "fireball");
  ball(1.1 * power, new B.Color3(1, 0.72, 0.42), 0.3, 0.52, "shock");
  burst(pos, Math.round(46 * power), new B.Color4(1, 0.74, 0.3, 1),
    new B.Color4(1, 0.36, 0.1, 1), 8 * power, 0.8, 0.65, -4);
  if (underWater(pos)) deepBlast(pos, power);
  else if (smoke || power > 1.2)
    burst(pos, Math.round(30 * power), new B.Color4(0.34, 0.3, 0.26, 0.72),
      new B.Color4(0.16, 0.14, 0.12, 0.65), 3.6, 1.9, 1.9, 1.6, "standard");
  flash.position.copyFrom(pos);
  flash.intensity = Math.max(flash.intensity, 320 * power);
  if (G) {
    var dP = Math.hypot(G.px - x, G.pz - z);
    shake = Math.min(0.5, shake + Math.max(0.02, 0.3 * power - dP * 0.008));
    if (dP < 26) {
      var fl = document.getElementById("dmgFlash");
      fl.style.opacity = Math.max(0, .8 - dP / 30);
      setTimeout(function () { fl.style.opacity = 0; }, 130);
    }
  }
}
/* Disk, ktorý kopíruje terén (stred + dva prstence, každý vrchol
   na výške terénu). Vodorovný disk na svahu visel okrajom nad
   terénom a z diaľky vyzeral ako čierne úlomky po zničenom
   mechovi — kráter aj scorch preto musia sedieť na zemi. */
function makeGroundDisc(x, z, r, mat, depress) {
  var seg = 24, rings = [0.45, 0.78, 1], positions = [], normals = [], indices = [];
  function discY(vx, vz) {
    var y = terrainH(vx, vz) + 0.07;
    if (depress) {
      var d = Math.hypot(vx - x, vz - z);
      y -= depress * Math.max(0, 1 - d / (r * 1.6));
    }
    return y;
  }
  positions.push(x, discY(x, z), z); normals.push(0, 1, 0);
  rings.forEach(function (rk) {
    for (var i = 0; i < seg; i++) {
      var a = i / seg * Math.PI * 2;
      var vx = x + Math.cos(a) * r * rk, vz = z + Math.sin(a) * r * rk;
      positions.push(vx, discY(vx, vz), vz);
      normals.push(0, 1, 0);
    }
  });
  for (var i2 = 0; i2 < seg; i2++) {
    var n2 = (i2 + 1) % seg;
    indices.push(0, 1 + n2, 1 + i2);
    for (var ring = 0; ring < rings.length - 1; ring++) {
      var a0 = 1 + ring * seg + i2, b0 = 1 + ring * seg + n2;
      var a1 = a0 + seg, b1 = b0 + seg;
      indices.push(a0, b0, a1, b0, b1, a1);
    }
  }
  var mesh = new B.Mesh("groundDisc", scene);
  var vd = new B.VertexData();
  vd.positions = positions; vd.normals = normals; vd.indices = indices;
  vd.applyToMesh(mesh);
  mesh.material = mat; mesh.isPickable = false;
  if (typeof worldRoot !== "undefined" && worldRoot) mesh.parent = worldRoot;
  return mesh;
}
function addCrater(x, z, r) {
  if (deepRiver() && isWater(x, z)) return;
  if (!G || (G.decks && G.deckNear[deckKey(x, z)] && deckEdges(x, z, r) + onDeck(x, z))) return; /* do plošiny jamu nespraví */
  if (G.craters.length > 60) { var old = G.craters.shift(); disposeEffectMesh(old); }
  /* deformácia terénu (a ulíc na ňom) v okolí krátera */
  [terrainMesh, roadMesh, routeMesh].forEach(function (mesh) {
    if (!mesh) return;
    var pos = mesh.getVerticesData(B.VertexBuffer.PositionKind);
    var changed = false;
    for (var i = 0; i < pos.length; i += 3) {
      var d = Math.hypot(pos[i] - x, pos[i + 2] - z);
      if (d < r * 1.6) { pos[i + 1] -= .5 * (1 - d / (r * 1.6)); changed = true; }
    }
    if (changed) {
      var normals = [];
      B.VertexData.ComputeNormals(pos, mesh.getIndices(), normals);
      mesh.updateVerticesData(B.VertexBuffer.PositionKind, pos);
      mesh.updateVerticesData(B.VertexBuffer.NormalKind, normals);
    }
  });
  /* disk až po deformácii, nech kopíruje už preliačený terén */
  var cm = quietMats(function () {
    var m = new B.StandardMaterial("craterMat", scene);
    m.diffuseColor = B.Color3.FromHexString("#241c14"); m.alpha = 0.88;
    m.disableLighting = true; m._own = true;
    return m;
  });
  var c = makeGroundDisc(x, z, r, cm, 0.5);
  G.craters.push(c);
}
function spawnDust(x, y, z, bio, count, spread) {
  if (G.weather.wet > 0.3 && bio !== "snow" && bio !== "silt") bio = "water"; /* mokrá zem nepráši, špliecha */
  var col = bio === "water" ? new B.Color4(0.75, 0.9, 0.95, 0.9)
    : bio === "snow" ? new B.Color4(0.92, 0.95, 0.98, 0.85)
    : bio === "silt" ? new B.Color4(0.34, 0.4, 0.34, 0.7) /* zvírené dno */
    : bio === "sand" || bio === "dry" ? new B.Color4(0.85, 0.72, 0.48, 0.8)
    : new B.Color4(0.62, 0.52, 0.4, 0.8);
  burst(new B.Vector3(x, y + .3, z), count * 5, col,
    new B.Color4(col.r * .7, col.g * .7, col.b * .7, 0.6),
    1.6 * (spread || 1), bio === "silt" ? 2.4 : 0.85, bio === "silt" ? 1.5 : 0.9, bio === "water" ? -7 : bio === "silt" ? -0.15 : -2.5, "standard");
}
function showHitmarker(kind) {
  var hm = document.getElementById("hitmarker");
  var crit = kind === "head" || kind === true, rear = kind === "rear";
  hm.textContent = crit ? T.world_hlava : rear ? T.world_chrbat : "✕";
  hm.style.fontSize = (crit || rear) ? "25px" : "";
  hm.style.color = crit ? "#ffb000" : rear ? "#ff6a3a" : "";
  hm.style.opacity = 1;
  clearTimeout(showHitmarker._t);
  showHitmarker._t = setTimeout(function () { hm.style.opacity = 0; }, (crit || rear) ? 340 : 90);
}
function buildingBoomSize(d) {
  return clamp(18 + Math.sqrt(Math.max(1, d.w * d.d * d.h)) * 1.6, 30, 105);
}
function damageObject(d, dmg, point, byEnemy, attacker) {
  /* po konci misie už nič nedopisuje štatistiky ani skóre — strely
     v lete po gameOver patria do skončenej misie, nie do ďalšej */
  if (!d || d.dead || !G || G.over || G.pilotStatsFinalized) return;
  if (attacker && attacker.statRec && d.type !== "tree") {
    var objCapped = Math.min(dmg, Math.max(0, d.hp));
    attacker.statRec.objDmg += objCapped;
    pilotStatsOf(attacker.pilot.name).objDmg += objCapped;
  }
  if (G.mission.id === "minefield" && d.type !== "tree") /* už poškodený dom stojí body, celý 50 */
    addScore(-Math.round(Math.min(dmg, d.hp) / d.maxHp * 50));
  d.hp -= dmg;
  if (!byEnemy) showHitmarker();
  var px = point ? point.x : d.x, py = point ? point.y : terrainH(d.x, d.z) + 3,
      pz = point ? point.z : d.z;
  burst(new B.Vector3(px, py, pz), 16, new B.Color4(1, 0.82, 0.45, 1),
    new B.Color4(0.85, 0.5, 0.25, 0.9), 5.5, 0.4, 0.45, -9);
  if (d.hp <= 0) {
    d.dead = true;
    if (d.type === "tree") {
      G.treesDestroyed++;
      if (!byEnemy) addScore(5);
      explodeFx(d.x, terrainH(d.x, d.z) + 2, d.z, 1.1, false, 9);
      fallTree(d);
    } else {
      G.bldDestroyed++;
      explodeFx(d.x, terrainH(d.x, d.z) + 3, d.z,
        Math.min(2.9, 1.7 + buildingBoomSize(d) / 55), true, buildingBoomSize(d));
      (d.type === "guard" ? fellGuard : collapseBuilding)(d);
      if (d.city && G.mission.guard) {
        G.cityLost++;
        var standing = G.cityTotal - G.cityLost;
        if (byEnemy) {
          showMsg(T.world_budova_mesta_znicena, standing + " / " + G.cityTotal);
          tone(220, .3, "sawtooth", .07, 110);
        } else {
          addScore(-50);
          showMsg(T.world_budova_mesta, "−50 · " + standing + " / " + G.cityTotal);
          tone(220, .3, "sawtooth", .07, 110);
        }
      } else if (!byEnemy && G.mission.id !== "minefield") {
        /* budova je civilný cieľ: −50 bodov. Výnimky: BOJ O NOVÚ BAŇU,
           kde je demolícia rozkaz, a FREE ROAM bez rozkazov — tam +50.
           Budovu zničenú nepriateľom hráč neplatí. */
        if (G.mission.id === "derby") G.special.houses++;
        if (G.mission.id === "derby" || G.mission.id === "city" || G.mission.id === "free" || d.type === "guard") addScore(50);
        else {
          addScore(-50);
          showMsg(T.world_civilna_budova, "−50");
          tone(220, .3, "sawtooth", .07, 110);
        }
      }
    }
    updateObjective(); checkWin();
  }
}
/* PÄŤ PODÔB ZVALENÉHO STROMU, nech na zemi neležia všetky rovnako.
   stump = výška pňa, roots = vyvrátený aj s koreňmi, split = o koľko od
   kmeňa odletí odlomená koruna, flat = na koľko sa rozmliaždi do výšky,
   lift = ako vysoko leží päta kmeňa. Rozmery sa násobia veľkosťou stromu. */
var TREE_FALLS = [
  { stump: 0.6, lift: 0.5 },
  { roots: true, lift: 0.5 },
  { stump: 1.4, lift: 1.4, snap: true }, /* zlomený vo výške, opretý o pahýľ */
  { stump: 0.5, lift: 0.45, split: 0.9 },
  { stump: 0.35, lift: 0.3, flat: 0.45 }
];
/* peň s trieskami alebo koreňový bal; jeden mesh na strom */
function treeStump(d, how, bark, cut) {
  var s = d.mesh.scaling.y, bits = [], i, a, r, m;
  if (d.model) {
    m = treeBrokenPart(d.model, cut);
    m.isPickable = false; m.metadata = { shootable: false };
    m.scaling.setAll(s);
    if (d.kind === "palm" || d.kind === "cactus") { m.scaling.x *= 0.7; m.scaling.z *= 0.7; }
    if (how.roots) m.position.y = -0.45 * s; /* spoj balu je v päte kmeňa */
    return m;
  }
  function bit(h, top, bottom, x, y, z, rx, rz, tess) {
    bits.push(cyl(null, "stump", h, top, bottom, x, y, z, how.roots ? MAT.hill : bark, rx, 0, rz, tess));
  }
  if (how.roots) {
    bit(0.4, 2.0, 1.5, 0, 0.05, 0, 0, 0, 7);
    for (i = 0; i < 6; i++) {
      a = i + Math.random(); r = 0.9 + Math.random() * 0.4;
      bit(r, 0.04, 0.24, Math.sin(a) * 0.95, -0.12, Math.cos(a) * 0.95,
        Math.cos(a) * 1.9, -Math.sin(a) * 1.9, 5);
    }
  } else {
    bit(how.stump + 0.4, 0.7, 0.84, 0, how.stump / 2 - 0.2, 0, 0, 0, 9);
    for (i = 0; i < 4; i++) {
      a = i * 1.6 + Math.random(); r = 0.3 + Math.random() * 0.5;
      bit(r, 0.02, 0.22, Math.sin(a) * 0.2, how.stump + r / 2 - 0.05, Math.cos(a) * 0.2,
        Math.cos(a) * 0.2, -Math.sin(a) * 0.2, 5);
    }
  }
  m = B.Mesh.MergeMeshes(bits, true);
  m.name = "stump"; m.isPickable = false; m.receiveShadows = true;
  m.metadata = { shootable: false };
  m.scaling.setAll(s);
  shadows.addShadowCaster(m);
  return m;
}
/* Strom padne v smere (fx, fz), inak náhodne, a ostane ležať podľa svahu.
   Ležiaci už strelám ani mechom neprekáža. */
function fallTree(d, fx, fz) {
  var dir = fx == null ? Math.random() * Math.PI * 2 : Math.atan2(fx, fz) + (Math.random() - 0.5) * 0.3;
  fx = Math.sin(dir); fz = Math.cos(dir);
  uproot(d);
  /* nikdy nie dvakrát po sebe tá istá podoba */
  G.treeFall = ((G.treeFall || 0) + 1 + Math.floor(Math.random() * 4)) % TREE_FALLS.length;
  var how = TREE_FALLS[G.treeFall], grp = d.mesh, s = grp.scaling.y, t0 = performance.now();
  var kids = grp.getChildren(null, true), trunk = kids[0];
  if (how.split && d.kind === "cactus") how = TREE_FALLS[0]; /* kaktus korunu nemá */
  /* výška, v ktorej sa kmeň oddelil; starý strom z valcov sa láme len nad pahýľom */
  var cut = how.snap ? how.lift : d.model && !how.roots ? STUMP_CUT : 0;
  var L = (d.model ? treeHeight[d.model] * 0.8 - cut : how.snap ? 4.6 : 6) * s, h0 = terrainH(d.x, d.z), rise = Math.max(
    terrainH(d.x + fx * L, d.z + fz * L) - h0, 2 * (terrainH(d.x + fx * L / 2, d.z + fz * L / 2) - h0));
  d.lies = [d.x + fx * L, d.z + fz * L]; /* kam siaha kmeň (wreckSpeedMul) */
  sndWreck("treeFall", new B.Vector3(d.x, h0 + 2, d.z), 10);
  /* koruna drží kmeň trochu nad zemou; zlomený vo výške vrcholom klesá */
  var lying = Math.PI / 2 - Math.atan2(rise, L)
    + (how.snap ? Math.asin(how.lift * s / L) - 0.05 : how.flat ? 0 : -0.1);
  /* pád = otáčanie päty kmeňa: os z mieri v smere pádu, na nej sa aj mliaždi */
  var foot = node(worldRoot, "fallen", d.x, h0, d.z);
  foot.rotation.y = dir;
  grp.parent = foot; grp.position.set(0, 0, 0); grp.rotation.y -= dir;
  var len = d.model ? treeHeight[d.model] * 0.5 : 2 * trunk.position.y, crown = null;
  var stump = treeStump(d, how, trunk.material, cut);
  if (how.roots) stump.parent = foot;
  else { stump.parent = worldRoot; stump.position.set(d.x, h0, d.z); }
  if (d.model) { /* spodok kmeňa ostal stáť ako peň */
    kids.forEach(function (m) { m.dispose(); });
    kids = [hangTreePart(d.model + ".trunk", grp, cut)];
    if (d.kind !== "cactus") kids.push(hangTreePart(d.model + (d.snowy ? ".snow" : ".crown"), grp, cut));
    d.stump = stump;
  } else if (how.snap) { /* spodok kmeňa ostal stáť */
    kids.forEach(function (m) { m.position.y -= how.lift; });
    trunk.scaling.y = (len - how.lift) / len; trunk.position.y = (len - how.lift) / 2;
  }
  if (how.split) {
    crown = node(grp, "crown", 0, len, 0);
    kids.slice(1).forEach(function (m) { m.parent = crown; m.position.y -= len; });
  }
  if (d.model) castTree(d, Math.hypot(d.x - G.px, d.z - G.pz) < 115);
  G.anims.push(function () {
    var k = Math.min(1, (performance.now() - t0) / 700), e = k * k;
    foot.rotation.x = e * lying;
    foot.scaling.z = 1 - e * (1 - (how.flat || 1));
    foot.position.y = h0 + (cut + k * (how.lift - cut)) * s;
    if (crown) { crown.position.y = len + e * how.split; crown.rotation.set(0.3 * e, 0, 0.4 * e); }
    if (k < 1) return true;
    foot.computeWorldMatrix(true);
    foot.getChildMeshes().concat(stump).forEach(function (m) {
      m.isPickable = m.metadata.shootable = false;
      m.freezeWorldMatrix();
    });
    return false;
  });
}
/* Mech je silnejší ako strom: keď doň kráčajúci mech (hráč aj nepriateľ,
   vpred aj cúvaním) narazí, strom sa prevalí v smere jazdy a mech ide
   ďalej — žiadna neviditeľná stena z kmeňa. Budovy zostávajú pevné. */
function ramTree(d, fx, fz, byPlayer) {
  if (!d || d.dead) return;
  d.dead = true;
  G.treesDestroyed++;
  if (byPlayer && G && !G.over) addScore(5); /* strom prevalený nepriateľom body nedáva */
  fallTree(d, fx, fz);
  burst(new B.Vector3(d.x, terrainH(d.x, d.z) + 3.4, d.z), 22,
    new B.Color4(0.45, 0.62, 0.3, 0.9), new B.Color4(0.55, 0.42, 0.26, 0.9),
    4.5, 0.55, 0.9, -6);
  updateObjective(); checkWin();
}
/* Výbuch rakety láme stromy naokolo, komukoľvek patrí: do 1,5 m od kmeňa
   stačí jedna, ďalej slabne a za 6,5 m už nič. Strom padá od výbuchu. */
function blastTrees(at, dmg, byPlayer) {
  if (!G || G.over || G.pilotStatsFinalized) return;
  G.destructibles.forEach(function (d) {
    if (d.dead || d.type !== "tree") return;
    var dx = d.x - at.x, dz = d.z - at.z, dist = Math.hypot(dx, dz);
    if (dist > 6.5 || at.y > terrainH(d.x, d.z) + d.top + 2) return;
    d.hp -= dmg * 3.2 * Math.min(1, 1 - (dist - 1.5) / 5);
    if (d.hp <= 0) ramTree(d, dx, dz, byPlayer);
  });
}
function collapseBuilding(d) {
  if (d.mirror) d.mirror.dispose();
  if (d.bodyMat) {
    d.bodyMat.albedoColor = new B.Color3(0.32, 0.3, 0.28);
    d.bodyMat.emissiveColor = new B.Color3(0, 0, 0);
  }
  /* KOLAPS, nie zmiznutie strechy: telo sa zrúti na nízku ruinu a
     VŠETKO, čo bolo hore — strecha, rímsa, klimatizácia, nádrž,
     anténa — padá s ním a pristane naklonené na troskách. Dvere a
     markíza padnú von na zem, lampa sa prevalí. Nič nezostane
     visieť vo vzduchu v pôvodnej výške. */
  var body = d.body, h0 = d.h, t0 = performance.now(), sink = d.model && sinkHouse(d);
  var fallMs = d.model ? 1000 + h0 * 45 : 1150; /* skutočná výška padá dlhšie */
  var ruinH = Math.max(1.1, h0 * 0.22);
  var targets = (d.parts || []).map(function (pt) {
    var t = { pt: pt, x: pt.x, y: pt.y, z: pt.z, rx: pt.rx, ry: pt.ry, rz: pt.rz };
    if (pt.name === "roof") { t.y = ruinH + 0.30; t.x = pt.x + 0.55; t.rz = 0.17; t.rx = 0.08; }
    else if (pt.name === "cornice") { t.y = ruinH + 0.04; t.x = pt.x - 0.35; t.rz = -0.11; }
    else if (pt.name === "roofAC" || pt.name === "roofTank") { t.y = ruinH + 0.78; t.rz = 0.55; t.rx = 0.3; }
    else if (pt.name === "antenna" || pt.name === "antennaBar") { t.y = ruinH + 0.55; t.rz = 1.38; }
    else if (pt.name === "lampPost") { t.y += 0.12; t.rz = -1.5; killLamp(pt.m); } /* od domu */
    else if (pt.name === "lampPole") { t.y = 0.45; t.rz = 1.45; }
    else if (pt.name === "lampHead") { t.y = 0.35; t.x = pt.x + 2.6; }
    else if (pt.name === "door") { t.y = 0.28; t.z = pt.z + 0.9; t.rx = -1.35; }
    else if (pt.name === "awning") { t.y = 0.32; t.z = pt.z + 0.7; t.rx = 1.25; }
    else if (pt.name !== "plinth" && pt.name !== "bldBody") t.y = Math.min(pt.y, ruinH);
    return t;
  });
  var dusted = false, landed = false;
  sndWreck("houseFall", new B.Vector3(d.x, terrainH(d.x, d.z) + 3, d.z), buildingBoomSize(d));
  G.anims.push(function () {
    var k = Math.min(1, (performance.now() - t0) / fallMs);
    var e = k * k; /* gravitácia: pomalý začiatok, tvrdý dopad */
    var flying = sink && sink(k, e);
    if (landed) return flying;
    if (body) {
      var sy = 1 - e * (1 - ruinH / h0);
      body.scaling.y = sy;
      body.position.y = h0 * sy / 2;
      body.rotation.z = 0.035 * e;
    }
    targets.forEach(function (t) {
      if (t.pt.name === "bldBody" || t.pt.name === "plinth") return;
      var m = t.pt.m;
      m.position.set(t.pt.x + (t.x - t.pt.x) * e,
        t.pt.y + (t.y - t.pt.y) * e,
        t.pt.z + (t.z - t.pt.z) * e);
      m.rotation.set(t.pt.rx + (t.rx - t.pt.rx) * e,
        t.pt.ry + (t.ry - t.pt.ry) * e,
        t.pt.rz + (t.rz - t.pt.rz) * e);
    });
    if (k > 0.45 && !dusted) {
      dusted = true;
      burst(new B.Vector3(d.x, terrainH(d.x, d.z) + ruinH, d.z), 70,
        new B.Color4(0.62, 0.55, 0.45, 0.85), new B.Color4(0.4, 0.36, 0.3, 0.7),
        5.5, d.model ? 4 : 2.2, Math.max(2, d.radius * 0.55), 0.35, "dust");
    }
    if (k >= 1 && !landed) {
      landed = true;
      /* trosky na vrchu ruiny, nech to nie je len sploštená krabica */
      for (var i = 0; i < 7 && body; i++) {
        var chunk = box(d.mesh, "rubble",
          0.7 + Math.random() * 1.6, 0.4 + Math.random() * 0.7,
          0.7 + Math.random() * 1.4,
          (Math.random() - 0.5) * d.w * 0.75, ruinH + 0.25 + Math.random() * 0.35,
          (Math.random() - 0.5) * d.d * 0.75, d.bodyMat,
          Math.random() * 0.7, Math.random() * 3, Math.random() * 0.7);
        chunk.isPickable = false; chunk.receiveShadows = true;
      }
      return flying;
    }
    return k < 1;
  });
  addCrater(d.x, d.z, d.radius * 1.2);
}
function cleanupWorld() {
  dryOff();
  clearForest();
  props.forEach(function (p) { if (p.agg) p.agg.dispose(); });
  props = [];
  worldAggs.forEach(function (a) { try { a.dispose(); } catch (e) {} });
  worldAggs = [];
  /* disposeEffectMesh ničí aj vlastné (_own) materiály efektov a kráterov,
     zdieľané necháva — reštart uprostred efektu tak nič neunikne */
  effects.forEach(function (e) { disposeEffectMesh(e.mesh); }); effects = [];
  if (G && G.craters) { G.craters.forEach(disposeEffectMesh); G.craters = []; }
  tracers.forEach(function (t) { t.mesh.dispose(); }); tracers = [];
  debrisBodies.forEach(function (d) { if (d.agg) d.agg.dispose(); d.mesh.dispose(); });
  debrisBodies = [];
  pendingBooms = []; pendingWeaponBooms = [];
  /* len meshe — fasády/stromy zdieľajú materiály a textúry s cache,
     dispose(false, true) by ich zabil pre ďalšiu misiu. Vlastné (_own)
     materiály tejto misie sa pozbierajú vopred a zničia po meshoch. */
  if (worldRoot) {
    var ownMats = new Set();
    worldRoot.getChildMeshes(false).forEach(function (m) {
      if (m.material && m.material._own) ownMats.add(m.material);
    });
    worldRoot.dispose(false, false); worldRoot = null;
    ownMats.forEach(function (m) {
      if (m._ownTexture) m._ownTexture.dispose();
      m.dispose();
    });
  }
  /* hviezdy a mesiac visia na oblohe, nie na worldRoot */
  if (starMesh) starMesh.dispose(false, true);
  if (moonMesh) moonMesh.dispose(false, true);
  waterMat = null;
  terrainMesh = null; roadMesh = null; routeMesh = null; waterMesh = null;
  starMesh = null; moonMesh = null;
  cloudDome.setEnabled(false);
  sunFlare.power = 0; updateSunFlare(0); /* v hangári slnko nesvieti */
}

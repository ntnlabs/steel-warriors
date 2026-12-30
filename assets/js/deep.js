/* ============================================================
   STEEL LEGION '89 — js/deep.js
   HLBOKÁ RIEKA (MAP.lake.deep): kráča sa po dne a uprostred voda zavrie
   aj kabínu najväčšieho mecha. Pohľad, svetlo a zvuk pod hladinou,
   bubliny a to, čo voda robí so zbraňami. Klasický skript (globálny
   rozsah), poradie načítania určuje index.html.

   Nad hladinou je pod riekou zrkadlový obraz mesta (dubai.js), pod
   hladinou dno. Naraz sa preto kreslí len jedno: rozhoduje, kde je
   kamera. Ostatné jazerá sú po starom na brodenie.

   Zbrane, rovnako pre hráča aj nepriateľov:
   - laser po pár metroch vyhasne, na hladine sa láme a šikmo zospodu
     sa od nej odrazí,
   - PPC sa vybije do vody okolo; komu je do nej blízko, aj strelcovi,
   - guľky voda hneď zabrzdí, plocho vystrelené sa od hladiny odrazia,
   - rakety sú pomalé kľukaté torpéda, von vyletia ako rakety.
   ============================================================ */
"use strict";
var BEAM_WET = 24, BEAM_FADE = 9;          /* laser: kam dosiahne a na koľkých metroch slabne */
var BULLET_FADE = { mg: 5, ac: 8 };        /* metre, na ktorých guľka stratí dve tretiny rýchlosti */
var TORPEDO = { speed: 26, range: 70 };
var ZAP_R = 16;
var deep = { on: false, meshes: [], mirrors: [], queue: [], due: 0, wave: 0, drip: 0, day: 1, gurgle: 0, post: null, shown: false };

function deepRiver() { return !!(G && MAP.lake && MAP.lake.deep); }
function underWater(v) {
  return v.y < WATER_Y && deepRiver() && Math.abs(v.z - MAP.lake.z) < MAP.lake.rz + 1 && terrainH(v.x, v.z) < WATER_Y;
}
/* o koľko je koryto hlbšie než pri nábreží */
function riverBed(z) {
  var t = clamp((MAP.lake.rz - 2 - Math.abs(z - MAP.lake.z)) / 16, 0, 1);
  return MAP.lake.deep * t * t * (3 - 2 * t);
}
/* odkiaľ a čo šplieche pod nohami: voda na hladine, alebo bahno na dne */
function splashY(o, x, z) { return isWater(x, z) && !o.sunk ? WATER_Y : terrainH(x, z); }
function splashKind(o, x, z) { return !isWater(x, z) ? biomeAt(x, z, terrainH(x, z)) : o.sunk ? "silt" : "water"; }

/* ---------- častice ---------- */
var bubbles = steamPuffs("bubbles", 900), plankton = steamPuffs("plankton", 240);
(function () {
  var dt = new B.DynamicTexture("bubbleTex", { width: 64, height: 64 }, scene, true), c = dt.getContext();
  var g = c.createRadialGradient(32, 32, 14, 32, 32, 30);
  g.addColorStop(0, "rgba(255,255,255,0.1)"); g.addColorStop(0.7, "rgba(255,255,255,0.35)");
  g.addColorStop(0.9, "rgba(255,255,255,0.95)"); g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  c.fillStyle = "rgba(255,255,255,0.9)"; c.beginPath(); c.arc(23, 22, 5, 0, 7); c.fill();
  dt.update(); dt.hasAlpha = true;
  bubbles.particleTexture = dt;
})();
bubbles.emitter = B.Vector3.Zero(); bubbles.applyFog = true;
bubbles.minSize = 0.07; bubbles.maxSize = 0.34;
bubbles.minLifeTime = bubbles.maxLifeTime = 1;
bubbles.color1 = new B.Color4(0.75, 0.95, 1, 0.8); bubbles.color2 = new B.Color4(0.5, 0.8, 0.85, 0.55);
bubbles.colorDead = new B.Color4(0.6, 0.9, 0.95, 0.5);
bubbles.manualEmitCount = 0;
bubbles.startPositionFunction = function (world, pos, part) {
  var q = deep.queue.shift() || { x: 0, y: WATER_Y, z: 0, r: 0 };
  pos.set(q.x + (Math.random() - 0.5) * q.r, q.y + (Math.random() - 0.5) * q.r, q.z + (Math.random() - 0.5) * q.r);
  part._up = 1.7 + Math.random() * 2; /* praskne na hladine */
  part.lifeTime = clamp((WATER_Y - pos.y) / part._up, 0.05, 7);
};
bubbles.startDirectionFunction = function (world, dir, part) {
  dir.set((Math.random() - 0.5) * 0.7, part._up, (Math.random() - 0.5) * 0.7);
};
bubbles.start();
plankton.particleTexture = dustTex;
plankton.emitter = new B.Vector3(0, 0, 0);
plankton.minEmitBox = new B.Vector3(-11, -5, -11); plankton.maxEmitBox = new B.Vector3(11, 5, 11);
plankton.direction1 = new B.Vector3(-0.3, -0.12, -0.3); plankton.direction2 = new B.Vector3(0.5, 0.1, 0.3);
plankton.minLifeTime = 2.5; plankton.maxLifeTime = 5; plankton.minSize = 0.03; plankton.maxSize = 0.1;
plankton.applyFog = true;
plankton.start();
/* n bublín okolo bodu; pri zlomku rozhodne náhoda */
function bubble(at, n, r) {
  n = Math.floor(n + Math.random());
  while (n-- > 0 && deep.queue.length < 260) deep.queue.push({ x: at.x, y: Math.min(at.y, WATER_Y - 0.1), z: at.z, r: r || 0.3 });
}

/* ---------- dno a čo na ňom je ---------- */
function deepMesh(m) { m.isVisible = deep.on; deep.meshes.push(m); return m; }
function buildBed() {
  var w = MAP.w + 80, d = MAP.lake.rz * 2 + 2.6;
  var bed = B.MeshBuilder.CreateGround("riverBed", { width: w, height: d, subdivisionsX: 110, subdivisionsY: 30, updatable: true }, scene);
  var pos = bed.getVerticesData(B.VertexBuffer.PositionKind), nor = [], col = [];
  for (var i = 0; i < pos.length; i += 3) {
    var x = pos[i], z = pos[i + 2] + MAP.lake.z, lump = hash(Math.floor(x / 3), Math.floor(z / 3));
    pos[i + 1] = terrainH(x, z) - 0.12 * lump; /* nohy sú na rovnom, hrboľky len pod nimi */
    var c = 0.55 + 0.3 * hash(Math.floor(x / 5) + 7, Math.floor(z / 4)) + 0.15 * lump;
    col.push(c * 0.72, c * 0.74, c * 0.6, 1);
  }
  B.VertexData.ComputeNormals(pos, bed.getIndices(), nor);
  bed.updateVerticesData(B.VertexBuffer.PositionKind, pos); bed.updateVerticesData(B.VertexBuffer.NormalKind, nor);
  bed.setVerticesData(B.VertexBuffer.ColorKind, col); bed.useVertexColors = true;
  bed.position.z = MAP.lake.z; bed.parent = worldRoot; bed.refreshBoundingInfo();
  bed.material = deepMat("riverMud", "#7d7458", w / 14, d / 14);
  mudGrain(bed.material, w, d);
  reg(deepMesh(bed), false, true, true);
  makeDeepPost(); /* nech je hotový skôr, než sa niekto ponorí */
}
/* povrch dna je ten istý šum ako na súši, len v inej mierke */
function mudGrain(mat, w, d) {
  if (mat.albedoTexture) return;
  var ground = groundTextures();
  mat.albedoTexture = ground.patches.clone();
  mat.detailMap.texture = ground.grain.clone();
  mat.detailMap.isEnabled = true; mat.detailMap.diffuseBlendLevel = 1; mat.detailMap.bumpLevel = 1.4;
  [[mat.albedoTexture, 40], [mat.detailMap.texture, 5]].forEach(function (t) {
    t[0].wrapU = t[0].wrapV = B.Texture.WRAP_ADDRESSMODE;
    t[0].uScale = w / t[1]; t[0].vScale = d / t[1];
  });
}
/* Hmota pod vodou; po nej sa hýbe sieť svetla lámaného vlnami. */
function deepMat(name, color, u, v) {
  return worldMat(name, function (n) {
    var m = pbr(n, color, 0.95, 0);
    m.emissiveTexture = causticTexture().clone();
    m.emissiveTexture.uScale = u; m.emissiveTexture.vScale = v;
    m.caustic = true;
    return m;
  });
}
var causticTex = null;
function causticTexture() {
  if (causticTex) return causticTex;
  var N = 192, px = new Uint8Array(N * N * 4), pts = [], i;
  for (i = 0; i < 26; i++) pts.push([Math.random() * N, Math.random() * N]);
  for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
    var a = 1e9, b = 1e9, k = 2 * Math.PI / N;
    var u = x + 6 * Math.sin(y * k * 2) + 3 * Math.sin(y * k * 5 + 1), v = y + 6 * Math.sin(x * k * 2 + 2) + 3 * Math.sin(x * k * 5);
    for (i = 0; i < pts.length; i++) {
      var dx = Math.abs(pts[i][0] - u) % N, dy = Math.abs(pts[i][1] - v) % N;
      dx = Math.min(dx, N - dx); dy = Math.min(dy, N - dy);
      var d = dx * dx + dy * dy;
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    var web = Math.pow(clamp(1 - (Math.sqrt(b) - Math.sqrt(a)) / 13, 0, 1), 3.2) * 255, o = (y * N + x) * 4;
    px[o] = px[o + 1] = px[o + 2] = web; px[o + 3] = 255;
  }
  causticTex = B.RawTexture.CreateRGBATexture(px, N, N, scene, true, false, B.Texture.TRILINEAR_SAMPLINGMODE);
  causticTex.wrapU = causticTex.wrapV = B.Texture.WRAP_ADDRESSMODE;
  return causticTex;
}
/* Mosty a plošina stoja v rieke na betóne až po dno (jedno miesto = jedna
   výška, popod ne sa neprejde); po rohoch majú svetlá. */
function buildCaisson(x, z, w, d) {
  var top = MAP.city.flat, low = -2.4 - MAP.lake.deep, h = top - low, concrete = deepMat("caisson", "#6d7a80", 1.6, 1.2);
  reg(deepMesh(box(worldRoot, "caisson", w, h, d, x, low + h / 2, z, concrete)), false, true, true).freezeWorldMatrix();
  [-1, 1].forEach(function (side) {
    for (var k = -1; k <= 1; k++) {
      var at = z + k * (d / 2 - 1.2);
      if (terrainHNoDeck(x, at) > -3) continue;
      reg(deepMesh(box(worldRoot, "caissonLight", 0.1, h - 3.4, 0.22, x + side * (w / 2 + 0.05), low + h / 2 - 0.6, at, neonMat("cyan"))), false, false, false).freezeWorldMatrix();
    }
    reg(deepMesh(box(worldRoot, "caissonRib", 0.5, 0.7, d, x + side * (w / 2 + 0.2), low + h * 0.52, z, concrete)), false, true, false).freezeWorldMatrix();
  });
}
function terrainHNoDeck(x, z) {
  var decks = G.decks; G.decks = null;
  var h = terrainH(x, z);
  G.decks = decks;
  return h;
}
function thinCrowd(mesh, spots) { /* spots: [x, y, z, otočenie, šírka, výška] */
  var all = new Float32Array(spots.length * 16), m = new B.Matrix();
  spots.forEach(function (s, i) {
    B.Matrix.ComposeToRef(new B.Vector3(s[4], s[5], s[4]), B.Quaternion.RotationYawPitchRoll(s[3], s[6] || 0, 0), new B.Vector3(s[0], s[1], s[2]), m);
    m.copyToArray(all, i * 16);
  });
  mesh.thinInstanceSetBuffer("matrix", all, 16, true);
  mesh.alwaysSelectAsActiveMesh = true; mesh.isPickable = false; mesh.parent = worldRoot;
  reg(deepMesh(mesh), false, true, false);
}
function weedMat() {
  return worldMat("riverWeed", function (n) {
    var dt = new B.DynamicTexture(n, { width: 256, height: 256 }, scene, true), c = dt.getContext();
    c.clearRect(0, 0, 256, 256); c.lineCap = "round";
    for (var i = 0; i < 15; i++) {
      var x = 24 + Math.random() * 208, lean = (Math.random() - 0.5) * 60, tall = 90 + Math.random() * 150;
      c.strokeStyle = ["#2f5a33", "#47703a", "#5d7d3c", "#234a34"][i % 4];
      for (var s = 0; s < 14; s++) { /* list sa hore zužuje */
        var t = s / 14, bend = function (q) { return x + lean * q * q + Math.sin(q * 7 + i) * 7; };
        c.lineWidth = 9 * (1 - t) + 1.5; c.beginPath();
        c.moveTo(bend(t), 256 - tall * t); c.lineTo(bend(t + 1 / 14), 256 - tall * (t + 1 / 14)); c.stroke();
      }
    }
    dt.update(); dt.hasAlpha = true;
    var m = pbr(n, "#ffffff", 1, 0);
    m.albedoTexture = dt; m.transparencyMode = 1; m.alphaCutOff = 0.4;
    m.backFaceCulling = false; m.twoSidedLighting = true;
    return m;
  });
}
function furnishRiver() {
  var weeds = [], stones = [], i;
  function spot(depth) {
    for (var n = 0; n < 12; n++) {
      var x = (Math.random() - 0.5) * (MAP.w + 30), z = MAP.lake.z + (Math.random() - 0.5) * MAP.lake.rz * 1.8;
      if (terrainHNoDeck(x, z) < depth && !(G.deckNear && G.deckNear[deckKey(x, z)])) return [x, terrainHNoDeck(x, z), z];
    }
    return null;
  }
  for (i = 0; i < 70; i++) { /* trsy, nie rovnomerne */
    var c = spot(-3.5);
    if (c) for (var k = 0; k < 9; k++) {
      var x = c[0] + (Math.random() - 0.5) * 8, z = c[2] + (Math.random() - 0.5) * 6, tall = 1.2 + Math.random() * 2.6;
      weeds.push([x, terrainHNoDeck(x, z) - 0.1, z, Math.random() * 3.1, 1.2 + Math.random(), tall]);
    }
  }
  for (i = 0; i < 150; i++) {
    var s = spot(-2.5), r = 0.25 + Math.pow(Math.random(), 3) * 1.5;
    if (s) stones.push([s[0], s[1], s[2], Math.random() * 6, r, r * (0.4 + Math.random() * 0.4)]);
  }
  var blade = new B.Mesh("riverWeed", scene), vd = new B.VertexData();
  vd.positions = []; vd.indices = []; vd.uvs = []; vd.normals = [];
  for (i = 0; i < 3; i++) {
    var a = i * Math.PI / 3, dx = Math.cos(a) / 2, dz = Math.sin(a) / 2;
    vd.positions.push(-dx, 0, -dz, dx, 0, dz, dx, 1, dz, -dx, 1, -dz);
    vd.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (k = 0; k < 4; k++) vd.normals.push(0, 1, 0);
    vd.indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  vd.applyToMesh(blade); blade.material = weedMat();
  thinCrowd(blade, weeds);
  var stone = B.MeshBuilder.CreateIcoSphere("riverStone", { radius: 1, subdivisions: 2, flat: true }, scene);
  stone.material = deepMat("riverStone", "#50544a", 2, 2);
  thinCrowd(stone, stones);
  if (dubaiReady) for (i = 0; i < 9; i++) { /* čo kedy spadlo z mosta */
    var w = spot(-5);
    if (!w) continue;
    var at = node(worldRoot, "sunkCar", w[0], w[1] - 0.25, w[2]);
    at.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * 6.3, (Math.random() - 0.5) * 0.9 + (i % 4 ? 0 : 3));
    if (!(i % 4)) at.position.y += 1.3; /* na streche */
    hangProp((i % 2 ? "dxb_01" : "dxb_02") + ".car", at, "#4c5a4e").forEach(function (m) { deepMesh(m); m.receiveShadows = true; });
  }
}

/* ---------- pohľad pod hladinou ---------- */
B.Effect.ShadersStore.deepFragmentShader = "precision highp float; varying vec2 vUV; uniform sampler2D textureSampler;" +
  "uniform float time; uniform float wave; uniform float bend; uniform float drip; uniform float glass; uniform float rays; uniform vec2 sunAt; uniform float aspect;" +
  "void main(){ vec2 uv = vUV;" +
  " uv += vec2(sin(uv.y*13.0+time*1.7)+0.6*sin(uv.y*29.0-time*2.3), cos(uv.x*11.0+time*1.4)+0.5*sin(uv.x*23.0+time*1.9))*0.0017*bend;" +
  /* po vynorení steká voda po skle */
  " if (drip > 0.0){ float lane = vUV.x*26.0 + sin(vUV.y*9.0)*0.35, id = floor(lane), r = fract(sin(id*91.7)*437.5);" +
  "  float body = smoothstep(0.5,0.1,abs(fract(lane)-0.5)) * smoothstep(0.0,0.3,drip*1.5-0.3-r);" +
  "  uv += vec2((fract(lane)-0.5)*0.022, 0.014+0.008*sin(vUV.y*31.0+r*40.0-time*5.0))*body*glass*(0.25+0.75*fract(r*7.3)); }" +
  " uv = clamp(uv, 0.002, 0.998);" +
  " vec3 c = vec3(texture2D(textureSampler, uv+vec2(0.0007*bend,0.0)).r, texture2D(textureSampler, uv).g, texture2D(textureSampler, uv-vec2(0.0007*bend,0.0)).b);" +
  " if (wave > 0.0){ vec2 d = vec2((vUV.x-sunAt.x)*aspect, sunAt.y-vUV.y); float a = atan(d.x, max(d.y,0.001));" +
  "  float ray = pow(0.5+0.5*sin(a*17.0+time*0.33+sin(a*5.0)*2.0), 3.0)*(0.4+0.6*sin(a*41.0-time*0.47+1.7)*sin(a*41.0-time*0.47+1.7))*(0.6+0.4*sin(a*7.0+time*0.21));" +
  "  c += vec3(0.30,0.78,0.74)*ray*rays*smoothstep(2.1,0.2,length(d))*smoothstep(0.0,0.35,d.y)*wave;" +
  "  c *= 1.0-0.5*wave*smoothstep(0.35,0.8,length((vUV-0.5)*vec2(1.0,0.85))); }" +
  " gl_FragColor = vec4(c, 1.0); }";
function makeDeepPost() {
  if (deep.post) return;
  deep.post = new B.PostProcess("deep", "deep", ["time", "wave", "bend", "drip", "glass", "rays", "sunAt", "aspect"], null, 1, null,
    B.Texture.BILINEAR_SAMPLINGMODE, engine);
  deep.post.onApply = function (fx) {
    fx.setFloat("time", performance.now() / 1000 % 1000);
    fx.setFloat("wave", deep.wave);
    fx.setFloat("bend", G && G.camMode === 2 ? 0.2 * deep.wave : deep.wave); /* prístroje v kabíne sú v suchu */
    fx.setFloat("drip", deep.drip);
    fx.setFloat("glass", G && G.camMode === 2 ? 0.45 : 1);
    fx.setFloat("rays", (0.1 + 1.15 * deep.day) * (G && G.camMode === 2 ? 0.3 : 1) * (1 - 0.55 * deepShare()));
    var to = sun.direction.scale(-1), at = projectToScreen(camera.position.x + to.x * 60, camera.position.y + Math.max(to.y, 0.9) * 60, camera.position.z + to.z * 60);
    fx.setFloat2("sunAt", at.behind ? 0.5 : clamp(at.x / innerWidth, -0.5, 1.5), at.behind ? 1.7 : clamp(1 - at.y / innerHeight, 1.1, 2));
    fx.setFloat("aspect", engine.getAspectRatio(camera));
  };
}
function deepPost(on) {
  if (on === deep.shown) return;
  deep.shown = on;
  if (on) camera.attachPostProcess(deep.post); else camera.detachPostProcess(deep.post);
}
/* 0 pri hladine, 1 na dne */
function deepShare() { return clamp((WATER_Y - camera.position.y) / 11, 0, 1); }
function dive(on) {
  if (on === deep.on) return;
  deep.on = on;
  deep.meshes = deep.meshes.filter(function (m) { return !m.isDisposed(); });
  deep.meshes.forEach(function (m) { m.isVisible = on; });
  deep.mirrors = deep.mirrors.filter(function (m) { return !m.isDisposed(); });
  deep.mirrors.forEach(function (m) { m.setEnabled(!on); });
  if (skyDome) skyDome.setEnabled(!on);
  cloudDome.isVisible = rainMesh.isVisible = !on;
  glow.intensity = on ? 0.16 : 0.26;
  if (on) deepPost(true); else deep.drip = 1;
  muffleSound(on);
  camera.maxZ = on ? 160 : VIEW_FAR; /* ďalej aj tak nevidno */
  if (G && G.running && waterMat) updateSky(); /* prefarbí všetko naraz */
}
/* volá updateSky, keď je kamera pod vodou: svetlo sem preniká slabé a zelené */
function soakSky() {
  deep.day = clamp((scene.environmentIntensity - 0.06) / 1.34, 0, 1);
  sun.intensity *= 0.6; sun.diffuse.multiplyInPlace(new B.Color3(0.45, 0.95, 0.95));
  hemi.intensity = hemi.intensity * 1.1 + 0.05;
  hemi.diffuse.multiplyInPlace(new B.Color3(0.45, 0.95, 1)); hemi.groundColor.set(0.03, 0.14, 0.15);
  fill.intensity *= 0.45;
  scene.environmentIntensity *= 0.5;
  sunFlare.power = 0;
  murk();
}
function murk() {
  var d = deepShare(), k = 0.1 + 0.9 * deep.day;
  var col = B.Color3.Lerp(new B.Color3(0.028, 0.2, 0.215), new B.Color3(0.008, 0.075, 0.095), d).scale(k);
  scene.fogColor.copyFrom(col.toGammaSpace()); scene.fogDensity = 0.026 + 0.01 * d;
  scene.clearColor.set(col.r, col.g, col.b, 1);
  waterMat.setColor3("hazeCol", col); waterMat.setFloat("hazeDensity", scene.fogDensity * 0.7);
  plankton.color1.set(0.5 * k + 0.1, 0.7 * k + 0.1, 0.65 * k + 0.1, 0.55); plankton.color2.copyFrom(plankton.color1);
  plankton.colorDead.set(0.4 * k, 0.6 * k, 0.55 * k, 0);
  ["riverMud", "caisson", "riverStone"].forEach(function (n) {
    var m = worldMatCache[n], t = performance.now() / 1000;
    if (!m) return;
    m.emissiveTexture.uOffset = Math.sin(t * 0.31) * 0.12 + t * 0.021; m.emissiveTexture.vOffset = Math.cos(t * 0.27) * 0.12;
    m.emissiveColor.set(0.2, 0.46, 0.4).scaleInPlace(deep.day * (0.8 + 0.2 * Math.sin(t * 1.3)));
  });
}
/* Kamera za mechom, ktorý je celý pod vodou, ide s ním; hladinu nikdy nepretne. */
function deepCam(pivot, at) {
  var arm = at.subtract(pivot), far = arm.length();
  if (far > 20) at = pivot.add(arm.scale(20 / far)); /* ďalej by v kale svojho mecha nevidel */
  for (var i = 0; i < 14 && terrainH(at.x, at.z) + 1.4 > WATER_Y - 1; i++) at = pivot.add(at.subtract(pivot).scale(0.86));
  at.y = clamp(at.y, terrainH(at.x, at.z) + 1.4, WATER_Y - 1);
  return at;
}

/* ---------- každý snímok ---------- */
function deepMechs() {
  return [G].concat(G.enemies.filter(function (e) { return !e.dead; })).map(function (o) {
    return { o: o, refs: o === G ? playerRefs : o.refs, ref: o === G ? playerRef : o.ref, x: o === G ? G.px : o.x, z: o === G ? G.pz : o.z,
      scale: o === G ? G.mech.scale : o.esc, id: o === G ? G.mech.id : o.def.id, tons: o === G ? G.mech.tons : o.def.tons };
  });
}
function splash(x, z, big) {
  var at = new B.Vector3(x, WATER_Y, z);
  spawnDust(x, WATER_Y - 0.2, z, "water", Math.round(9 * big), 2.6 * Math.sqrt(big));
  bubble(new B.Vector3(x, WATER_Y - 1.5, z), 16 * big, 3);
  sndSplash(at, big);
}
function updateDeep(dt) {
  var live = deepRiver() && G.running;
  dive(live && camera.position.y < WATER_Y && isWater(camera.position.x, camera.position.z));
  if (live && !G.paused) {
    var murky = [];
    deepMechs().forEach(function (m) {
      var foot = footY(m.o), wet = isWater(m.x, m.z), top = m.o.fallen ? foot + 2 : m.refs.head.getAbsolutePosition().y;
      var was = !!m.o.sunk, now = wet && top < WATER_Y + (was ? 0.2 : -0.3);
      if (now !== was) { m.o.sunk = m.ref.sunk = now; splash(m.x, m.z, 1.4 * m.scale); }
      if (wet && foot < WATER_Y - 2.4) murky.push(m);
      if (!now) return;
      var hurt = m.o === G ? G.hp / G.hpMax : m.o.hp / m.o.maxHp;
      for (var side = -1; side < 2; side += 2) /* reaktor dýcha; prestrelený pancier púšťa vzduch */
        bubble(ventOf(m.refs, m.id, side).at, dt * (5 + 26 * clamp(0.62 - hurt, 0, 1)), 0.4);
    });
    if (!deep.on) { /* zhora sa ponorený mech stráca v hĺbke */
      murky.sort(function (a, b) { return Math.hypot(a.x - camera.position.x, a.z - camera.position.z) - Math.hypot(b.x - camera.position.x, b.z - camera.position.z); });
      var spots = [];
      for (var i = 0; i < 4; i++) { var s = murky[i]; if (s) spots.push(s.x, footY(s.o) + 4 * s.scale, s.z, 4.4 * s.scale); else spots.push(0, 0, 0, 0); }
      waterMat.setArray4("sunk", spots);
    }
  }
  deep.wave += ((deep.on ? 1 : 0) - deep.wave) * (deep.on ? Math.min(1, dt * 6) : 1);
  deep.drip = deep.on ? 0 : Math.max(0, deep.drip - dt / 2.2);
  if (deep.shown && !deep.on && !deep.drip) deepPost(false);
  bubbles.manualEmitCount = deep.queue.length;
  plankton.emitRate = deep.on ? 55 : 0;
  if (!deep.on) return;
  plankton.emitter.copyFrom(camera.position);
  murk();
  gurgle(dt);
}
/* koniec misie; hangár je suchý */
function dryOff() {
  dive(false);
  deep.meshes = []; deep.mirrors = []; deep.queue = []; deep.drip = 0;
  deepPost(false);
  if (G) G.sunk = false;
}

/* ---------- zvuk ---------- */
/* muffler = dolná priepusť pred výstupom (audio.js) */
function muffleSound(on) {
  if (muffler) muffler.frequency.setTargetAtTime(on ? 480 : AC.sampleRate / 2, AC.currentTime, on ? 0.05 : 0.12);
}
function sndSplash(at, big) {
  if (!audio()) return;
  var bp = boomParams(at, 16 * big);
  if (bp) playBuf(pick(SND.stepWater), { gain: 1.3 * bp.gain, pan: bp.pan, dark: 9000, wet: bp.wet, rate: clamp(0.85 - 0.12 * big, 0.5, 0.8), at: bp.at });
}
function gurgle(dt) {
  deep.gurgle -= dt;
  if (deep.gurgle > 0 || G.paused) return;
  deep.gurgle = 0.12 + Math.random() * Math.random() * 1.6;
  var f = 150 + Math.random() * 190;
  tone(f, 0.06 + Math.random() * 0.08, "sine", 0.05, f * (1.7 + Math.random()));
}

/* ---------- zbrane ---------- */
/* Kde lúč pretne hladinu rieky; 0 = nikde do vzdialenosti far. */
function surfaceAt(from, dir, far) {
  if (Math.abs(dir.y) < 1e-4) return 0;
  var t = (WATER_Y - from.y) / dir.y;
  if (t <= 0.02 || t > far) return 0;
  return isWater(from.x + dir.x * t, from.z + dir.z * t) ? t : 0;
}
/* Laser: úseky cesty { from, dir, len, wet } až po zásah. power = koľko sily zostalo. */
function fireBeam(from, dir, range) {
  var beam = { legs: [], hit: null, end: null, power: 1, mirror: false }, soak = 0, off = 0, wet = underWater(from), far = range;
  for (var n = 0; n < 4; n++) {
    var cross = deepRiver() ? surfaceAt(from, dir, far) : 0, len = cross || far, dies = wet && soak + len > BEAM_WET;
    if (dies) len = BEAM_WET - soak;
    var hit = pickShootable(from, dir, len), leg = { from: from, dir: dir, len: hit ? hit.distance : len, wet: wet };
    beam.legs.push(leg);
    beam.end = hit ? hit.pickedPoint : from.add(dir.scale(len));
    if (wet) soak += leg.len;
    if (hit) { hit.distance += off; beam.hit = hit; break; }
    if (!cross || dies) break;
    off += len; far -= len;
    /* lom: zospodu príliš šikmý lúč hladina odrazí späť */
    var k = wet ? 1.33 : 1 / 1.33, flat = Math.hypot(dir.x, dir.z) * k;
    if (flat >= 1) { dir = new B.Vector3(dir.x, -dir.y, dir.z); beam.mirror = true; }
    else { dir = new B.Vector3(dir.x * k, Math.sign(dir.y) * Math.sqrt(1 - flat * flat), dir.z * k); wet = !wet; }
    from = beam.end.add(dir.scale(0.05));
  }
  beam.len = off + beam.legs[beam.legs.length - 1].len;
  beam.power = Math.exp(-soak / BEAM_FADE);
  return beam;
}
/* Laser nepriateľa: koľko sily mu voda po to nechá a ako mu pomýli mieridlo. */
function wetBeam(from, to) {
  if (!deepRiver()) return { power: 1, aim: 1 };
  var a = underWater(from), b = underWater(to), dir = to.subtract(from), len = dir.length();
  if (!a && !b) return { power: 1, aim: 1 };
  dir.normalize();
  var wet = a && b ? len : clamp(((a ? from.y : to.y) - WATER_Y) / (a ? -dir.y : dir.y), 0, len);
  boil(a ? from : to, a ? dir : dir.scale(-1), wet);
  return { power: Math.exp(-wet / BEAM_FADE), aim: a === b ? 1 : 0.6 };
}
/* voda okolo lúča zovrie */
function boil(from, dir, len) {
  for (var s = 0.6; s < len; s += 0.8) bubble(from.add(dir.scale(s)), 0.9 * Math.exp(-s / BEAM_FADE), 0.2);
}
function drawBeam(beam, mat, width) {
  beam.legs.forEach(function (l, i) {
    var to = i === beam.legs.length - 1 ? beam.end : l.from.add(l.dir.scale(l.len));
    spawnTracer(l.from, to, mat, width * (l.wet ? 1.7 : 1), 0.15);
    if (l.wet) boil(l.from, l.dir, l.len);
  });
}
/* PPC sa vybije do vody: dostane každý, kto v nej do ZAP_R metrov stojí. by = nepriateľ, null = hráč */
function waterZap(at, dmg, by, level) {
  var mat = ensureProjMats().ppc, hits = [];
  sndExplosion(at, 20);
  flash.position.copyFrom(at); flash.intensity = 420;
  bubble(at, 60, 4);
  deepMechs().forEach(function (m) {
    var d = Math.hypot(m.x - at.x, m.z - at.z);
    if (d > ZAP_R || !isWater(m.x, m.z) || footY(m.o) > WATER_Y - 0.5) return;
    hits.push({ m: m, at: new B.Vector3(m.x, Math.min(WATER_Y - 0.3, footY(m.o) + 3.4 * m.scale), m.z), dmg: dmg * 0.85 * (1 - d / ZAP_R) });
  });
  function arc(to) { /* kľukatý výboj */
    var a = at;
    for (var i = 1; i <= 5; i++) {
      var b = B.Vector3.Lerp(at, to, i / 5), j = i < 5 ? 1.6 : 0.3;
      b.x += (Math.random() - 0.5) * j; b.y = Math.min(WATER_Y - 0.05, b.y + (Math.random() - 0.5) * j); b.z += (Math.random() - 0.5) * j;
      spawnTracer(a, b, mat, 0.09, 0.12 + Math.random() * 0.22); a = b;
    }
  }
  for (var n = 0; n < 11; n++) {
    var g = Math.random() * 6.28, r = ZAP_R * (0.35 + 0.5 * Math.random());
    arc(new B.Vector3(at.x + Math.cos(g) * r, at.y + (Math.random() - 0.5) * 5, at.z + Math.sin(g) * r));
  }
  hits.forEach(function (h) {
    arc(h.at);
    if (h.m.o === G) damagePlayer(h.dmg, at.x, at.z, "ppc", level || 0, h.at, by && by.def ? by : null, true);
    else damageEnemy(h.m.o, h.dmg, h.at, "torso", "ppc", null, by ? { x: at.x, z: at.z, enemy: by, boom: true } : null);
  });
}
/* Strela spravila krok dlhý step; true = vo vode skončila. */
function shotInWater(p, step) {
  var at = p.mesh.position, wet = underWater(at), rocket = p.kind === "missile" || p.kind === "srm";
  if (wet && !p.wet) {
    if (p.kind === "ppc") { waterZap(new B.Vector3(at.x, Math.min(at.y, WATER_Y - 0.2), at.z), p.dmg, p.fromEnemy ? p.attacker || {} : null, p.level); return p.gone = true; }
    splash(at.x, at.z, rocket ? 0.6 : 0.25);
    if (!rocket && !p.skips && -p.vel.y < p.vel.length() * 0.2) { /* žabka */
      p.skips = 1; at.y = WATER_Y + 0.05; p.dmg0 *= 0.6;
      p.vel.scaleInPlace(0.7); p.vel.y = Math.abs(p.vel.y) * 0.6 + 2;
      return false;
    }
    p.wet = true; p.swim = 0;
  } else if (!wet && p.wet) {
    p.wet = false; splash(at.x, at.z, 0.5);
    if (rocket) p.vel.normalize().scaleInPlace(p.speed0 * 0.8);
  }
  if (!wet || rocket) return false;
  var k = Math.exp(-step / BULLET_FADE[p.kind]);
  p.vel.scaleInPlace(k); p.dmg0 *= k; p.vel.y -= step * 0.35;
  bubble(at, 0.35, 0.1);
  return p.vel.length() < 16 ? p.gone = true : false;
}
/* torpédo: raz za snímok; true = došla mu para */
function swimRocket(p, dt) {
  var v = p.vel.length(), d = p.vel.scale(1 / v), w = p.wob || (p.wob = Math.random() < 0.5 ? -1 : 1), turn = Math.cos(p.t * 5.5) * w * 1.1 * dt;
  v += (TORPEDO.speed - v) * Math.min(1, dt * 7);
  d.set(d.x + d.z * turn, d.y + Math.cos(p.t * 7.3) * 0.6 * dt, d.z - d.x * turn); /* kľučkuje okolo svojho smeru */
  p.vel = d.normalize().scale(v); p.swim = (p.swim || 0) + v * dt;
  bubble(p.mesh.position, dt * 45, 0.25);
  if (p.swim < TORPEDO.range) return false;
  explodeFx(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, 0.5, false);
  return true;
}
/* výbuch pod vodou: bublina, biely stĺp na hladine */
function deepBlast(pos, power) {
  bubble(pos, 40 * power, 2.5 * power);
  if (pos.y > WATER_Y - 7) splash(pos.x, pos.z, clamp(power * (1 - (WATER_Y - pos.y) / 9), 0.2, 2.4));
}
/* Stopa sa stráca na hladine: kým je hráč pod vodou, nepriateľ do nej
   neskočí ani cez ňu nejde na druhý breh. Prezerá svoj. */
function waitAshore(e) {
  if (!deepRiver()) return;
  var side = e.z < MAP.lake.z ? -1 : 1, edge = MAP.lake.rz + 9;
  if ((e.knownZ - MAP.lake.z) * side >= edge - 1) return;
  var spot = streetSpot(e.knownX, MAP.lake.z + side * edge);
  if ((spot[1] - MAP.lake.z) * side < edge - 1) spot = [e.x, e.z]; /* križovatka je až pri vode */
  e.knownX = spot[0]; e.knownZ = spot[1];
}
/* Má zmysel touto zbraňou teraz strieľať? Pilot vie, čo s ňou voda spraví. */
function waterLets(e, w) {
  if (!deepRiver() || !w.muzzle) return true;
  var from = w.muzzle.getAbsolutePosition(), to = playerBodyPoint(4, 0), out = underWater(from), under = underWater(to);
  if (!out && !under) return true;
  if (w.key === "ppc") return !out;
  var d = to.subtract(from), len = d.length(), wet = out && under ? len : len * Math.abs((out ? from.y : to.y) - WATER_Y) / Math.max(0.1, Math.abs(d.y));
  if (isRocketKey(w.key)) return wet < TORPEDO.range * 0.7;
  if (out !== under && Math.abs(d.y) / len < 0.3) return false; /* od hladiny by sa to odrazilo */
  return wet < (w.key === "laser" ? 12 : w.key === "mg" ? 6 : 10);
}

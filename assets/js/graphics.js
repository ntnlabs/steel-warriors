/* ============================================================
   STEEL LEGION '89 — js/graphics.js
   Grafika: materiály, procedurálne textúry panciera, decaly, obloha, terén, stavba zbraní a mechov.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- material helpers ---------- */
/* Babylon PBR svieti predvolene max 4 svetlami na materiál a scéna už
   má hemi + slnko + fill + záblesk — reflektory by bez tohto limitu
   nesvietili vôbec. 8 = základné 4 + hráčove dva reflektory (blízky
   a diaľkový) + 2 najbližší nepriatelia (ďalší majú len viditeľný
   kužeľ svetla). */
var MAX_SIM_LIGHTS = 9; /* + Wolverine track lampa */
function pbr(name, hex, rough, metal) {
  var m = new B.PBRMaterial(name, scene);
  m.albedoColor = B.Color3.FromHexString(hex);
  m.roughness = rough; m.metallic = metal;
  m.maxSimultaneousLights = MAX_SIM_LIGHTS;
  return m;
}
function emissive(name, hex, k) {
  var m = new B.StandardMaterial(name, scene);
  m.diffuseColor = new B.Color3(0.05, 0.05, 0.05);
  m.emissiveColor = B.Color3.FromHexString(hex).scale(k || 1);
  m.disableLighting = true;
  return m;
}
var MAT = {
  armor:  pbr("armor",  "#5c6448", 0.52, 0.55),
  armor2: pbr("armor2", "#47503a", 0.58, 0.5),
  dark:   pbr("dark",   "#2b2d30", 0.42, 0.8),
  steel:  pbr("steel",  "#8b9096", 0.3, 0.95),
  accent: pbr("accent", "#8f4f24", 0.5, 0.4),
  rubber: pbr("rubber", "#1d1d1f", 0.9, 0.05),
  glass:  emissive("glass", "#2a9d8f", 0.85),
  lampAmber: emissive("lampAmber", "#d99a4e", 1.05),
  lampRed:   emissive("lampRed", "#b03a2e", 1.1),
  tracer: emissive("tracer", "#ffc46b", 3.2),
  rock:   pbr("rock", "#6e5c4c", 0.95, 0.0),
  hill:   pbr("hill", "#5d4128", 1.0, 0.0),
  pine:   pbr("pine", "#2e4230", 0.95, 0.0),
  containerA: pbr("contA", "#66503a", 0.6, 0.45),
  containerB: pbr("contB", "#46545a", 0.6, 0.45),
  barrelRed: pbr("barrelRed", "#7e2a20", 0.45, 0.5),
  barrelYellow: pbr("barrelYellow", "#c79a1c", 0.45, 0.5),
  barrelBlue: pbr("barrelBlue", "#2c4a6e", 0.45, 0.5),
  block: pbr("block", "#a89a86", 0.85, 0.05),
  blockB: pbr("blockB", "#8f8271", 0.85, 0.05)
};

/* kužeľ reflektora: len jemný opar v tme, skutočné osvetlenie robia
   SpotLighty (updateLights). Okraje sa rozplývajú (fresnel), do diaľky
   mizne (alfa vrcholov). beamGoMat = lampy pod nohy, tie sú najslabšie. */
function beamMaterial(name) {
  var m = new B.StandardMaterial(name, scene);
  m.emissiveColor = B.Color3.FromHexString("#ffdf9e").scale(0.55);
  m.diffuseColor = new B.Color3(0, 0, 0);
  m.alpha = 0.04; m.disableLighting = true; m.backFaceCulling = false;
  m.disableDepthWrite = true; m.fogEnabled = false;
  m.alphaMode = B.Engine.ALPHA_ADD;
  m.emissiveFresnelParameters = new B.FresnelParameters({
    leftColor: B.Color3.Black(), rightColor: B.Color3.White(), bias: 0, power: 1.6 });
  return m;
}
var beamMat = beamMaterial("beamMat"), beamGoMat = beamMaterial("beamGoMat");
/* kužeľ pozdĺž osi z, začína v bode [x, y, z] rodiča */
function beamCone(parent, len, nearDia, farDia, x, y, z, mat) {
  var m = B.MeshBuilder.CreateCylinder("beam", { height: len, diameterTop: farDia,
    diameterBottom: nearDia, tessellation: 24, subdivisions: 6, cap: B.Mesh.NO_CAP }, scene);
  var pos = m.getVerticesData("position"), col = [];
  for (var i = 1; i < pos.length; i += 3)
    col.push(1, 1, 1, Math.pow(Math.max(0, 0.5 - pos[i] / len), 1.5));
  m.setVerticesData("color", col);
  m.hasVertexAlpha = true;
  m.position.set(x, y, z + len / 2);
  m.rotation.x = Math.PI / 2;
  m.material = mat; m.parent = parent;
  m.isPickable = false; m.receiveShadows = false;
  m.metadata = { shootable: false, beam: true };
  m.setEnabled(false);
  return m;
}
var lampGlowMat = (function () {
  var m = new B.StandardMaterial("lampGlowMat", scene);
  m.emissiveColor = B.Color3.FromHexString("#ffe9b0").scale(2.4);
  m.diffuseColor = new B.Color3(0, 0, 0);
  m.alpha = 0.85; m.disableLighting = true; m.disableDepthWrite = true;
  m.fogEnabled = false; m.alphaMode = B.Engine.ALPHA_ADD;
  return m;
})();

function reg(mesh, cast, receive, shootable) {
  if (cast) shadows.addShadowCaster(mesh);
  mesh.receiveShadows = !!receive;
  mesh.metadata = mesh.metadata || {};
  mesh.metadata.shootable = !!shootable;
  if (typeof BUILD_CTX !== "undefined" && BUILD_CTX) {
    mesh.metadata.part = BUILD_CTX.part;
    /* zbraň nesie aj svoj mount: zásah priamo do nej poškodzuje ju,
       nie len ruku, na ktorej visí — a po zničení vybuchne */
    if (BUILD_CTX.mount) { mesh.metadata.mount = BUILD_CTX.mount; mesh.metadata.weapon = BUILD_CTX.weapon; }
  }
  return mesh;
}
function box(parent, name, w, h, d, x, y, z, mat, rx, ry, rz) {
  if (BUILD_BARE) return null;
  var m = B.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
  m.position.set(x, y, z);
  if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; if (rz) m.rotation.z = rz;
  m.material = mat; if (parent) m.parent = parent;
  return reg(m, true, true, false);
}
function cyl(parent, name, h, dTop, dBot, x, y, z, mat, rx, ry, rz, tess) {
  if (BUILD_BARE) return null;
  var m = B.MeshBuilder.CreateCylinder(name, { height: h, diameterTop: dTop, diameterBottom: dBot, tessellation: tess || 20 }, scene);
  m.position.set(x, y, z);
  if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; if (rz) m.rotation.z = rz;
  m.material = mat; if (parent) m.parent = parent;
  return reg(m, true, true, false);
}
function node(parent, name, x, y, z) {
  var n = new B.TransformNode(name, scene);
  n.position.set(x, y, z);
  if (parent) n.parent = parent;
  return n;
}

/* ---------- procedural PBR armor textures ----------
   Each material gets a painted albedo map (panels, rivets, scratches,
   chipped paint, dirt, worn edges), a normal map derived from the same
   panel layout, and a metallic/roughness map (G = roughness, B = metal). */
function rng(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function shade(hex, f, a) {
  var n = parseInt(hex.slice(1), 16);
  var r = Math.min(255, ((n >> 16) & 255) * f), g = Math.min(255, ((n >> 8) & 255) * f), b = Math.min(255, (n & 255) * f);
  return "rgba(" + (r | 0) + "," + (g | 0) + "," + (b | 0) + "," + (a === undefined ? 1 : a) + ")";
}
function makeCanvas(s) { var c = document.createElement("canvas"); c.width = s; c.height = s; return c; }
function dynTex(name, canvas, linear) {
  var dt = new B.DynamicTexture(name, { width: canvas.width, height: canvas.height }, scene, true);
  dt.getContext().drawImage(canvas, 0, 0);
  dt.update();
  dt.wrapU = dt.wrapV = B.Texture.WRAP_ADDRESSMODE;
  dt.anisotropicFilteringLevel = 8;
  if (linear) dt.gammaSpace = false;
  return dt;
}
function normalFromHeight(heightCanvas, strength) {
  var s = heightCanvas.width;
  var src = heightCanvas.getContext("2d").getImageData(0, 0, s, s).data;
  var out = makeCanvas(s), octx = out.getContext("2d");
  var img = octx.createImageData(s, s), dst = img.data;
  function hAt(x, y) {
    x = (x + s) % s; y = (y + s) % s;
    return src[(y * s + x) * 4] / 255;
  }
  for (var y = 0; y < s; y++) for (var x = 0; x < s; x++) {
    var dx = (hAt(x - 1, y) - hAt(x + 1, y)) * strength;
    var dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
    var len = Math.sqrt(dx * dx + dy * dy + 1);
    var i = (y * s + x) * 4;
    dst[i] = (dx / len * 0.5 + 0.5) * 255;
    dst[i + 1] = (dy / len * 0.5 + 0.5) * 255;
    dst[i + 2] = (1 / len * 0.5 + 0.5) * 255;
    dst[i + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  return out;
}
function panelMaterial(name, base, seed, rough, metal, opts) {
  opts = opts || {};
  var S = opts.size || 512, rnd = rng(seed);
  var aC = makeCanvas(S), hC = makeCanvas(S), rC = makeCanvas(S);
  var a = aC.getContext("2d"), h = hC.getContext("2d"), r = rC.getContext("2d");
  var i, x, y, g;
  a.fillStyle = base; a.fillRect(0, 0, S, S);
  h.fillStyle = "#808080"; h.fillRect(0, 0, S, S);
  r.fillStyle = "rgb(255," + Math.round(rough * 255) + "," + Math.round(metal * 255) + ")";
  r.fillRect(0, 0, S, S);
  /* large tonal blotches + roughness variation */
  for (i = 0; i < 64; i++) {
    x = rnd() * S; y = rnd() * S;
    var rad = 40 + rnd() * 170, dark = rnd() < 0.55;
    g = a.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, shade(base, dark ? 0.78 : 1.2, 0.1));
    g.addColorStop(1, "rgba(0,0,0,0)");
    a.fillStyle = g; a.beginPath(); a.arc(x, y, rad, 0, 7); a.fill();
    g = r.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, dark ? "rgba(255,255,0,0.20)" : "rgba(255,40,0,0.20)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    r.fillStyle = g; r.beginPath(); r.arc(x, y, rad, 0, 7); r.fill();
  }
  /* fine grain */
  for (i = 0; i < S * 11; i++) {
    a.fillStyle = rnd() < 0.5 ? "rgba(0,0,0,0.13)" : "rgba(255,246,230,0.10)";
    a.fillRect(rnd() * S, rnd() * S, 1.6, 1.6);
  }
  if (opts.brushed) {
    for (i = 0; i < 420; i++) {
      y = rnd() * S;
      a.strokeStyle = rnd() < 0.5 ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.12)";
      a.lineWidth = 1;
      a.beginPath(); a.moveTo(0, y); a.lineTo(S, y + (rnd() - 0.5) * 6); a.stroke();
      h.strokeStyle = rnd() < 0.5 ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.25)";
      h.beginPath(); h.moveTo(0, y); h.lineTo(S, y); h.stroke();
    }
  }
  var seamsX = [0], seamsY = [0];
  if (opts.panels !== false) {
    seamsX = [0, S * (0.32 + rnd() * 0.12), S * (0.66 + rnd() * 0.1), S];
    seamsY = [0, S * (0.3 + rnd() * 0.14), S * (0.64 + rnd() * 0.12), S];
    function seam(x1, y1, x2, y2) {
      a.strokeStyle = "rgba(12,10,8,0.62)"; a.lineWidth = 3.4;
      a.beginPath(); a.moveTo(x1, y1); a.lineTo(x2, y2); a.stroke();
      a.strokeStyle = "rgba(255,244,220,0.20)"; a.lineWidth = 1.4;
      a.beginPath(); a.moveTo(x1 + 2.4, y1 + 2.4); a.lineTo(x2 + 2.4, y2 + 2.4); a.stroke();
      h.strokeStyle = "rgba(0,0,0,0.85)"; h.lineWidth = 4.5;
      h.beginPath(); h.moveTo(x1, y1); h.lineTo(x2, y2); h.stroke();
      r.strokeStyle = "rgba(255,255,0,0.30)"; r.lineWidth = 4;
      r.beginPath(); r.moveTo(x1, y1); r.lineTo(x2, y2); r.stroke();
    }
    seamsX.forEach(function (sx) { if (sx > 0 && sx < S) seam(sx, 0, sx, S); });
    seamsY.forEach(function (sy) { if (sy > 0 && sy < S) seam(0, sy, S, sy); });
    /* inset panel frames */
    for (var cx = 0; cx < seamsX.length - 1; cx++) for (var cy = 0; cy < seamsY.length - 1; cy++) {
      var px = seamsX[cx] + 11, py = seamsY[cy] + 11;
      var pw = seamsX[cx + 1] - seamsX[cx] - 22, ph = seamsY[cy + 1] - seamsY[cy] - 22;
      if (pw < 24 || ph < 24) continue;
      a.strokeStyle = "rgba(0,0,0,0.30)"; a.lineWidth = 2.2; a.strokeRect(px, py, pw, ph);
      a.strokeStyle = "rgba(255,244,220,0.13)"; a.lineWidth = 1.2; a.strokeRect(px + 2, py + 2, pw - 4, ph - 4);
      h.strokeStyle = "rgba(255,255,255,0.4)"; h.lineWidth = 2; h.strokeRect(px, py, pw, ph);
    }
    /* rivets along seams and panel corners */
    function rivet(rx, ry) {
      a.fillStyle = "rgba(0,0,0,0.5)"; a.beginPath(); a.arc(rx + 1, ry + 1.4, 4.4, 0, 7); a.fill();
      a.fillStyle = shade(base, 1.35); a.beginPath(); a.arc(rx, ry, 4.1, 0, 7); a.fill();
      a.fillStyle = "rgba(255,250,235,0.75)"; a.beginPath(); a.arc(rx - 1.3, ry - 1.3, 1.5, 0, 7); a.fill();
      h.fillStyle = "#e8e8e8"; h.beginPath(); h.arc(rx, ry, 4.2, 0, 7); h.fill();
      r.fillStyle = "rgba(255,50,255,0.55)"; r.beginPath(); r.arc(rx, ry, 4.2, 0, 7); r.fill();
    }
    seamsX.forEach(function (sx) {
      if (sx <= 0 || sx >= S) return;
      for (y = 26; y < S; y += 58 + rnd() * 22) { rivet(sx - 13, y); rivet(sx + 13, y + 24); }
    });
    seamsY.forEach(function (sy) {
      if (sy <= 0 || sy >= S) return;
      for (x = 26; x < S; x += 58 + rnd() * 22) { rivet(x, sy - 13); rivet(x + 24, sy + 13); }
    });
  }
  /* dirt streaks running down from seams */
  for (i = 0; i < 26; i++) {
    x = rnd() * S; y = rnd() * S * 0.7;
    var len = 50 + rnd() * 190, wdt = 5 + rnd() * 22;
    g = a.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, "rgba(38,28,18,0.2)"); g.addColorStop(1, "rgba(38,28,18,0)");
    a.fillStyle = g; a.fillRect(x - wdt / 2, y, wdt, len);
    g = r.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, "rgba(255,255,0,0.28)"); g.addColorStop(1, "rgba(0,255,0,0)");
    r.fillStyle = g; r.fillRect(x - wdt / 2, y, wdt, len);
  }
  /* scratches and paint chips down to bare metal */
  var wear = opts.wear === undefined ? 1 : opts.wear;
  for (i = 0; i < 90 * wear; i++) {
    x = rnd() * S; y = rnd() * S;
    var ang = rnd() * Math.PI * 2, sl = 14 + rnd() * 110;
    var x2 = x + Math.cos(ang) * sl, y2 = y + Math.sin(ang) * sl;
    a.strokeStyle = "rgba(226,230,226," + (0.16 + rnd() * 0.3) + ")";
    a.lineWidth = 0.8 + rnd() * 1.5;
    a.beginPath(); a.moveTo(x, y); a.lineTo(x2, y2); a.stroke();
    h.strokeStyle = "rgba(0,0,0,0.55)"; h.lineWidth = 1.4;
    h.beginPath(); h.moveTo(x, y); h.lineTo(x2, y2); h.stroke();
    r.strokeStyle = "rgba(255,45,255,0.5)"; r.lineWidth = 2;
    r.beginPath(); r.moveTo(x, y); r.lineTo(x2, y2); r.stroke();
  }
  for (i = 0; i < 130 * wear; i++) {
    x = rnd() * S; y = rnd() * S;
    var cr = 1.5 + rnd() * 5;
    a.fillStyle = "rgba(205,210,208," + (0.25 + rnd() * 0.45) + ")";
    a.beginPath();
    a.moveTo(x, y);
    a.lineTo(x + cr * (0.6 + rnd()), y + cr * (rnd() - 0.5));
    a.lineTo(x + cr * (rnd() - 0.4), y + cr * (0.6 + rnd()));
    a.closePath(); a.fill();
  }
  /* worn edges: the texture border is the geometry edge on box faces */
  if (opts.edge !== false) {
    a.strokeStyle = "rgba(222,227,222," + 0.42 * wear + ")"; a.lineWidth = 7;
    a.strokeRect(3.5, 3.5, S - 7, S - 7);
    a.strokeStyle = "rgba(0,0,0,0.38)"; a.lineWidth = 2.4;
    a.strokeRect(9, 9, S - 18, S - 18);
    h.strokeStyle = "rgba(255,255,255,0.75)"; h.lineWidth = 6;
    h.strokeRect(3, 3, S - 6, S - 6);
    r.strokeStyle = "rgba(255,60,255,0.55)"; r.lineWidth = 7;
    r.strokeRect(3.5, 3.5, S - 7, S - 7);
    for (i = 0; i < 70 * wear; i++) {
      var sideE = (rnd() * 4) | 0, tE = rnd() * S;
      x = sideE === 0 ? tE : sideE === 1 ? tE : sideE === 2 ? rnd() * 9 : S - rnd() * 9;
      y = sideE === 0 ? rnd() * 9 : sideE === 1 ? S - rnd() * 9 : tE;
      a.fillStyle = "rgba(230,234,230," + (0.3 + rnd() * 0.5) + ")";
      a.beginPath(); a.arc(x, y, 1.6 + rnd() * 4.2, 0, 7); a.fill();
    }
  }
  var m = new B.PBRMaterial(name, scene);
  m.albedoTexture = dynTex(name + "Alb", aC, false);
  m.bumpTexture = dynTex(name + "Nrm", normalFromHeight(hC, 2.1), true);
  m.bumpTexture.level = 0.85;
  m.metallicRoughnessTexture = dynTex(name + "MR", rC, true);
  m.useMetallnessFromMetallicTextureBlue = true;
  m.useAmbientOcclusionFromMetallicTextureRed = false;
  m.useRoughnessFromMetallicTextureGreen = true;
  m.metallic = 1; m.roughness = 1;
  m.maxSimultaneousLights = MAX_SIM_LIGHTS;
  return m;
}
var MECH = {
  armorDark: panelMaterial("mArmorDark", "#5f6652", 2207, 0.6, 0.15, { size: 256, wear: 1.35 }),
  gunmetal:  panelMaterial("mGunmetal", "#4c5257", 4421, 0.5, 0.72, { size: 256, wear: 0.9 }),
  steel:     panelMaterial("mSteel", "#969ca2", 5531, 0.38, 0.92, { size: 256, panels: false, brushed: true, edge: false, wear: 0.5 }),
  rubber:    panelMaterial("mRubber", "#2c2c2e", 6649, 0.92, 0.05, { size: 256, panels: false, wear: 0.35 })
};
MECH.glass = new B.PBRMaterial("mGlass", scene);
MECH.glass.albedoColor = B.Color3.FromHexString("#0c2b28");
MECH.glass.metallic = 0.15; MECH.glass.roughness = 0.12;
MECH.glass.maxSimultaneousLights = MAX_SIM_LIGHTS;
MECH.glass.emissiveColor = B.Color3.FromHexString("#178f7d").scale(0.42);
MECH.heat = new B.StandardMaterial("mHeat", scene);
MECH.heat.diffuseColor = new B.Color3(0.08, 0.07, 0.07);
MECH.heat.emissiveColor = new B.Color3(0, 0, 0);
MECH.laserLens = emissive("mLaserLens", "#a83226", 1.5);
MECH.hazard = (function () {
  var c = makeCanvas(256), x = c.getContext("2d"), rnd = rng(777);
  x.fillStyle = "#9c5426"; x.fillRect(0, 0, 256, 256);
  x.fillStyle = "#23211e";
  for (var i = -4; i < 9; i++) {
    x.beginPath();
    x.moveTo(i * 64, 256); x.lineTo(i * 64 + 128, 0); x.lineTo(i * 64 + 160, 0); x.lineTo(i * 64 + 32, 256);
    x.closePath(); x.fill();
  }
  for (var j = 0; j < 900; j++) {
    x.fillStyle = rnd() < 0.5 ? "rgba(0,0,0,0.25)" : "rgba(230,230,225,0.3)";
    x.fillRect(rnd() * 256, rnd() * 256, 2.4, 2.4);
  }
  var m = new B.PBRMaterial("mHazard", scene);
  m.albedoTexture = dynTex("hazardTex", c, false);
  m.roughness = 0.62; m.metallic = 0.35;
  m.maxSimultaneousLights = MAX_SIM_LIGHTS;
  return m;
})();

/* decals: painted markings on transparent planes */
function decalMaterial(name, w, hgt, draw) {
  var c = document.createElement("canvas"); c.width = w; c.height = hgt;
  var x = c.getContext("2d");
  draw(x, w, hgt);
  var rnd = rng(w * 31 + hgt);
  x.globalCompositeOperation = "destination-out";
  for (var i = 0; i < 260; i++) { x.globalAlpha = 0.25 + rnd() * 0.6; x.fillRect(rnd() * w, rnd() * hgt, 2 + rnd() * 5, 1.6); }
  x.globalAlpha = 1; x.globalCompositeOperation = "source-over";
  var dt = new B.DynamicTexture(name + "Tex", { width: w, height: hgt }, scene, true);
  dt.getContext().drawImage(c, 0, 0); dt.update(); dt.hasAlpha = true;
  var m = new B.StandardMaterial(name, scene);
  m.diffuseTexture = dt;
  m.emissiveTexture = dt;
  m.emissiveColor = new B.Color3(0.52, 0.52, 0.52);
  m.useAlphaFromDiffuseTexture = true;
  m.maxSimultaneousLights = MAX_SIM_LIGHTS;
  m.specularColor = new B.Color3(0.12, 0.12, 0.12);
  m.zOffset = -2;
  return m;
}
var DECAL = {
  number: decalMaterial("decalNum", 256, 256, function (x) {
    x.fillStyle = "#d8d2c2"; x.font = "900 168px Arial"; x.textAlign = "center";
    x.fillText("07", 128, 168);
    x.fillStyle = "#b0622f"; x.fillRect(38, 192, 180, 20);
  }),
  label: decalMaterial("decalLabel", 512, 192, function (x) {
    x.fillStyle = "#d8d2c2"; x.font = "900 92px Arial"; x.textAlign = "left";
    x.fillText("SL-89", 18, 96);
    x.fillStyle = "#b0622f"; x.fillRect(20, 118, 300, 13);
    x.fillStyle = "rgba(232,226,210,0.85)"; x.font = "700 40px Arial";
    x.fillText("STEEL LEGION", 20, 176);
  }),
  insignia: decalMaterial("decalInsignia", 256, 256, function (x) {
    x.fillStyle = "#b0622f";
    x.beginPath(); x.moveTo(128, 26); x.lineTo(226, 128); x.lineTo(128, 230); x.lineTo(30, 128);
    x.closePath(); x.fill();
    x.fillStyle = "#2c2f26";
    x.beginPath(); x.moveTo(128, 66); x.lineTo(188, 128); x.lineTo(128, 190); x.lineTo(68, 128);
    x.closePath(); x.fill();
    x.fillStyle = "#d8d2c2";
    x.beginPath(); x.moveTo(128, 96); x.lineTo(158, 128); x.lineTo(128, 160); x.lineTo(98, 128);
    x.closePath(); x.fill();
  }),
  warning: decalMaterial("decalWarn", 256, 256, function (x) {
    x.fillStyle = "#e8a81c";
    x.beginPath(); x.moveTo(128, 22); x.lineTo(234, 204); x.lineTo(22, 204); x.closePath(); x.fill();
    x.fillStyle = "#23211e"; x.font = "900 104px Arial"; x.textAlign = "center";
    x.fillText("!", 128, 186);
    x.fillStyle = "#d8d2c2"; x.font = "800 38px Arial";
    x.fillText(T.graphics_pozor, 128, 246);
  })
};
function decal(parent, mat, w, hgt, x, y, z, rx, ry, rz) {
  if (BUILD_BARE || !mat) return null;
  var m = B.MeshBuilder.CreatePlane("decal", { width: w, height: hgt }, scene);
  m.position.set(x, y, z);
  if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; if (rz) m.rotation.z = rz;
  m.material = mat; m.parent = parent; m.isPickable = false;
  return reg(m, false, false, false);
}

/* detailed-geometry helpers: tapered armor, bolts, cables, slats */
function taperedBox(parent, name, w, hgt, d, taperTop, taperBot, x, y, z, mat, rx, ry, rz) {
  if (BUILD_BARE) return null;
  var m = B.MeshBuilder.CreateBox(name, { width: w, height: hgt, depth: d }, scene);
  var pos = m.getVerticesData(B.VertexBuffer.PositionKind);
  var idx = m.getIndices();
  for (var i = 0; i < pos.length; i += 3) {
    var t = pos[i + 1] > 0 ? taperTop : taperBot;
    pos[i] *= t[0]; pos[i + 2] *= t[1];
  }
  var nrm = [];
  B.VertexData.ComputeNormals(pos, idx, nrm);
  m.updateVerticesData(B.VertexBuffer.PositionKind, pos);
  m.updateVerticesData(B.VertexBuffer.NormalKind, nrm);
  m.position.set(x, y, z);
  if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; if (rz) m.rotation.z = rz;
  m.material = mat; if (parent) m.parent = parent;
  return reg(m, true, true, false);
}
function dbox(parent, name, w, hgt, d, x, y, z, mat, rx, ry, rz) {
  if (BUILD_BARE) return null;
  if (typeof BUILD_LITE !== "undefined" && BUILD_LITE && Math.max(w, hgt, d) < 0.22) return null;
  var m = B.MeshBuilder.CreateBox(name, { width: w, height: hgt, depth: d }, scene);
  m.position.set(x, y, z);
  if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; if (rz) m.rotation.z = rz;
  m.material = mat; m.parent = parent; m.isPickable = false;
  return reg(m, false, false, false);
}
function dcyl(parent, name, hgt, dTop, dBot, x, y, z, mat, rx, ry, rz, tess) {
  if (BUILD_BARE) return null;
  var m = B.MeshBuilder.CreateCylinder(name, { height: hgt, diameterTop: dTop, diameterBottom: dBot, tessellation: tess || 16 }, scene);
  m.position.set(x, y, z);
  if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; if (rz) m.rotation.z = rz;
  m.material = mat; m.parent = parent; m.isPickable = false;
  return reg(m, false, false, false);
}
function bolt(parent, x, y, z, axis) {
  if (typeof BUILD_LITE !== "undefined" && BUILD_LITE) return null;
  if (axis === "x") return dcyl(parent, "bolt", 0.055, 0.095, 0.095, x, y, z, MECH.steel, 0, 0, Math.PI / 2, 6);
  if (axis === "y") return dcyl(parent, "bolt", 0.055, 0.095, 0.095, x, y, z, MECH.steel, 0, 0, 0, 6);
  return dcyl(parent, "bolt", 0.055, 0.095, 0.095, x, y, z, MECH.steel, Math.PI / 2, 0, 0, 6);
}
function plateBolts(parent, w, hgt, cx, cy, z) {
  bolt(parent, cx - w / 2, cy - hgt / 2, z, "z"); bolt(parent, cx + w / 2, cy - hgt / 2, z, "z");
  bolt(parent, cx - w / 2, cy + hgt / 2, z, "z"); bolt(parent, cx + w / 2, cy + hgt / 2, z, "z");
}
function cable(parent, points, radius, mat) {
  if (BUILD_BARE) return null;
  if (typeof BUILD_LITE !== "undefined" && BUILD_LITE) return null;
  var pts = points.map(function (p) { return new B.Vector3(p[0], p[1], p[2]); });
  var curve = B.Curve3.CreateCatmullRomSpline(pts, 24, false);
  var m = B.MeshBuilder.CreateTube("cable", { path: curve.getPoints(), radius: radius, tessellation: 8 }, scene);
  m.material = mat || MECH.rubber; m.parent = parent; m.isPickable = false;
  return reg(m, true, false, false);
}
function ring(parent, diameter, thickness, x, y, z, mat, rx, ry, rz) {
  if (BUILD_BARE) return null;
  var m = B.MeshBuilder.CreateTorus("ring", { diameter: diameter, thickness: thickness, tessellation: 24 }, scene);
  m.position.set(x, y, z);
  if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; if (rz) m.rotation.z = rz;
  m.material = mat; m.parent = parent; m.isPickable = false;
  return reg(m, false, false, false);
}
function ventSlats(parent, w, count, x, y, z, spacing, mat, ry) {
  if (typeof BUILD_LITE !== "undefined" && BUILD_LITE) return;
  for (var i = 0; i < count; i++)
    dbox(parent, "slat", w, 0.055, 0.07, x, y + i * spacing, z, mat || MECH.gunmetal, 0.5, ry || 0, 0);
}

/* ---------- sky dome ----------
   .xyww = hĺbka vždy najvzdialenejšia: kupola má polomer 850 m a stromy
   aj skaly za ňou by inak prekryla farbou oblohy. */
var skyMat = null;
var skyDome = null;
(function sky() {
  var dome = B.MeshBuilder.CreateSphere("sky", { diameter: 1700, segments: 24, sideOrientation: B.Mesh.BACKSIDE }, scene);
  skyMat = new B.ShaderMaterial("skyMat", scene, {
    vertexSource: "precision highp float; attribute vec3 position; uniform mat4 worldViewProjection; varying vec3 vP;" +
      "void main(){ vP=position; gl_Position=(worldViewProjection*vec4(position,1.0)).xyww; }",
    fragmentSource: "precision highp float; varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunCol;" +
      "void main(){ vec3 d=normalize(vP); float h=clamp(d.y,-1.0,1.0);" +
      " vec3 c = h>0.12 ? mix(mid,top,smoothstep(0.12,0.65,h)) : mix(bot,mid,smoothstep(-0.08,0.12,h));" +
      " float s=max(dot(d,normalize(sunDir)),0.0); c += sunCol*(pow(s,220.0)*1.6 + pow(s,10.0)*0.38);" +
      " gl_FragColor=vec4(c,1.0); }"
  }, { attributes: ["position"], uniforms: ["worldViewProjection", "top", "mid", "bot", "sunDir", "sunCol"] });
  skyMat.disableDepthWrite = true;
  dome.material = skyMat;
  dome.isPickable = false; skyDome = dome; dome.fogEnabled = false;
})();

/* ---------- oblaky ----------
   Priehľadná kupola pred slnkom, mesiacom a hviezdami. Tvar dáva šum
   v textúre premietnutý na rovinu nad hlavou; ten istý šum číta aj
   cloudAt(), aby odlesky slnka vedeli, že je pred ním oblak. */
var cloudDome = null, cloudMat = null;
var CLOUD_N = 512, cloudNoise = null;
var clouds = { cover: 0, x: 0, z: 0 }; /* podiel oblohy a posun vetrom */
/* šum N×N, ktorý na okrajoch nadväzuje: oktávy s from až to bunkami,
   každá ďalšia fall-krát slabšia; výsledok 0..1 */
function tileNoise(N, from, to, fall) {
  var sum = new Float32Array(N * N), amp = 1, total = 0, i, x, z;
  for (var cells = from; cells <= to; cells *= 2, amp *= fall) {
    var grid = new Float32Array(cells * cells), step = cells / N;
    total += amp;
    for (i = 0; i < grid.length; i++) grid[i] = Math.random();
    for (z = 0; z < N; z++) {
      var gz = z * step, z0 = Math.floor(gz), fz = gz - z0, z1 = (z0 + 1) % cells;
      fz = fz * fz * (3 - 2 * fz);
      for (x = 0; x < N; x++) {
        var gx = x * step, x0 = Math.floor(gx), fx = gx - x0, x1 = (x0 + 1) % cells;
        fx = fx * fx * (3 - 2 * fx);
        var a = grid[z0 * cells + x0], b = grid[z0 * cells + x1], c = grid[z1 * cells + x0], d = grid[z1 * cells + x1];
        sum[z * N + x] += amp * (a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz);
      }
    }
  }
  for (i = 0; i < sum.length; i++) sum[i] /= total;
  return sum;
}
(function buildClouds() {
  var N = CLOUD_N, sum = tileNoise(N, 4, 128, 0.52), i;
  /* podľa poradia: hodnota = podiel miest s nižším šumom, takže cover
     naozaj znamená, akú časť oblohy oblaky zakryjú */
  var order = Float32Array.from(sum).sort(), px = new Uint8Array(N * N * 4);
  cloudNoise = new Uint8Array(N * N);
  for (i = 0; i < sum.length; i++) {
    var lo = 0, hi = order.length;
    while (lo < hi) { var m = (lo + hi) >> 1; if (order[m] < sum[i]) lo = m + 1; else hi = m; }
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = cloudNoise[i] = Math.round(lo / order.length * 255);
    px[i * 4 + 3] = 255;
  }
  var tex = B.RawTexture.CreateRGBATexture(px, N, N, scene, true, false, B.Texture.TRILINEAR_SAMPLINGMODE);
  tex.wrapU = tex.wrapV = B.Texture.WRAP_ADDRESSMODE;

  cloudMat = new B.ShaderMaterial("cloudMat", scene, {
    vertexSource: "precision highp float; attribute vec3 position; uniform mat4 worldViewProjection; varying vec3 vP;" +
      "void main(){ vP=position; gl_Position=(worldViewProjection*vec4(position,1.0)).xyww; }",
    fragmentSource: "precision highp float; varying vec3 vP; uniform sampler2D noise; uniform vec2 wind; uniform float cover;" +
      "uniform vec3 lit; uniform vec3 shade; uniform vec3 sky; uniform vec3 lightDir;" +
      "void main(){ vec3 d=normalize(vP); if(d.y<0.015) discard;" +
      " vec2 uv=d.xz/(d.y+0.14)*0.2+wind;" +
      " float big=texture2D(noise,uv).r, fine=texture2D(noise,uv*3.7+wind*0.6).r;" +
      " float n=big*0.84+fine*0.16;" +
      " float a=smoothstep(1.0-cover,1.0-cover+0.3,n);" +
      /* svetlejšia strana k svetlu, hrubý stred tmavší, okraj proti svetlu žiari */
      " float toward=texture2D(noise,uv+lightDir.xz*0.028).r;" +
      " float l=clamp(0.72+(big-toward)*2.2-a*0.3+fine*0.16,0.0,1.0);" +
      " float s=max(dot(d,lightDir),0.0);" +
      " vec3 c=mix(shade,lit,l)+lit*pow(s,14.0)*(1.0-a)*0.45;" +
      " float far=smoothstep(0.015,0.3,d.y);" +
      " gl_FragColor=vec4(mix(sky,c,0.35+0.65*far),a*far*0.94); }"
  }, { attributes: ["position"], samplers: ["noise"], needAlphaBlending: true,
       uniforms: ["worldViewProjection", "wind", "cover", "lit", "shade", "sky", "lightDir"] });
  cloudMat.setTexture("noise", tex);
  cloudMat.disableDepthWrite = true;
  cloudDome = B.MeshBuilder.CreateSphere("clouds", { diameter: 1690, segments: 24, sideOrientation: B.Mesh.BACKSIDE }, scene);
  cloudDome.material = cloudMat; cloudDome.parent = skyDome;
  cloudDome.isPickable = false; cloudDome.alphaIndex = 2; /* po hviezdach a mesiaci, pred ostatnými priehľadnými */
  cloudDome.setEnabled(false);
})();
function resetClouds() { /* nová misia: iný kus oblohy */
  clouds.x = Math.random(); clouds.z = Math.random();
}
function moveClouds(dt) {
  clouds.x += dt * 0.0011; clouds.z += dt * 0.0004;
  cloudMat.setVector2("wind", new B.Vector2(clouds.x, clouds.z));
}
function lightClouds(lit, shade, sky, lightDir) {
  clouds.cover = hazeNow().cover;
  cloudDome.setEnabled(clouds.cover > 0);
  cloudMat.setFloat("cover", clouds.cover);
  cloudMat.setColor3("lit", lit); cloudMat.setColor3("shade", shade);
  cloudMat.setColor3("sky", sky); cloudMat.setVector3("lightDir", lightDir);
  moveClouds(0);
}
function cloudAt(d) { /* ako husto je zakrytý smer d (0..1), rovnako ako v shaderi */
  if (!clouds.cover || d.y < 0.015) return 0;
  function at(u, v) {
    var N = CLOUD_N, x = Math.floor((u - Math.floor(u)) * N) % N, z = Math.floor((v - Math.floor(v)) * N) % N;
    return cloudNoise[z * N + x] / 255;
  }
  var k = 0.2 / (d.y + 0.14), u = d.x * k + clouds.x, v = d.z * k + clouds.z;
  var n = at(u, v) * 0.84 + at(u * 3.7 + clouds.x * 0.6, v * 3.7 + clouds.z * 0.6) * 0.16;
  function step(a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
  return step(1 - clouds.cover, 1.3 - clouds.cover, n) * step(0.015, 0.3, d.y);
}

/* ---------- dážď ----------
   Kvapky sú jeden mesh: každá je pásik so svojím miestom v kvádri okolo
   kamery. Padanie aj opakovanie kvádra ráta grafická karta, takže počet
   kvapiek procesor nezaťažuje. Sila dažďa = počet, rýchlosť a dĺžka. */
var rainMesh = null, rainMat = null;
var RAIN_BOX = 40, RAIN_MAX = 6500;
var rainFall = new B.Vector3(0, 0, 0), rainShift = new B.Vector3(0, 0, 0);
(function buildRain() {
  var pos = [], uv = [], idx = [];
  for (var i = 0; i < RAIN_MAX; i++) {
    var x = Math.random(), y = Math.random(), z = Math.random(), v = i * 4;
    pos.push(x, y, z, x, y, z, x, y, z, x, y, z);
    uv.push(-1, 0, 1, 0, 1, 1, -1, 1);
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }
  rainMat = new B.ShaderMaterial("rainMat", scene, {
    vertexSource: "precision highp float; attribute vec3 position; attribute vec2 uv;" +
      "uniform mat4 viewProjection; uniform vec3 cameraPosition; uniform vec3 shift; uniform vec3 fall; uniform float box;" +
      "uniform vec3 lampPos[2]; uniform vec3 lampDir[2]; uniform vec2 lampOn;" +
      "varying float vA; varying vec2 vUv; varying float vLit;" +
      /* kvapka v kuželi hráčovho reflektora zasvieti */
      "float glint(vec3 w,vec3 at,vec3 to,float on){ vec3 l=w-at; float d=length(l);" +
      " return on*smoothstep(0.88,0.98,dot(l/d,to))/(d*d+40.0); }" +
      "void main(){ vec3 r=(fract(position+(shift-cameraPosition)/box)-0.5)*box;" +
      " float d=length(r); vec3 dir=normalize(fall);" +
      " float w=max(0.011,d*0.0011);" +
      " vec3 p=r-dir*uv.y*length(fall)*0.032+normalize(cross(dir,r)+vec3(0.0001,0.0,0.0))*uv.x*w;" +
      /* tesne pri oku nič (kokpit), na okraji kvádra kvapky miznú */
      " vA=smoothstep(2.5,6.0,d)*(1.0-smoothstep(box*0.34,box*0.5,d))*min(1.0,0.011/w+0.35); vUv=uv;" +
      " vec3 at=p+cameraPosition;" +
      " vLit=glint(at,lampPos[0],lampDir[0],lampOn.x)+glint(at,lampPos[1],lampDir[1],lampOn.y);" +
      " gl_Position=viewProjection*vec4(at,1.0); }",
    fragmentSource: "precision highp float; varying float vA; varying vec2 vUv; varying float vLit; uniform vec3 tint;" +
      "void main(){ float a=(1.0-abs(vUv.x))*smoothstep(1.0,0.2,vUv.y)*vA; gl_FragColor=vec4(tint+vec3(1.0,0.93,0.8)*vLit,a*0.6); }"
  }, { attributes: ["position", "uv"], needAlphaBlending: true,
       uniforms: ["viewProjection", "cameraPosition", "shift", "fall", "box", "tint", "lampPos", "lampDir", "lampOn"] });
  rainMat.backFaceCulling = false; rainMat.disableDepthWrite = true;
  rainMat.setFloat("box", RAIN_BOX);
  rainMesh = new B.Mesh("rain", scene);
  var vd = new B.VertexData();
  vd.positions = pos; vd.uvs = uv; vd.indices = idx; vd.applyToMesh(rainMesh);
  rainMesh.material = rainMat; rainMesh.isPickable = false;
  rainMesh.alwaysSelectAsActiveMesh = true; rainMesh.alphaIndex = 1e6;
  rainMesh.setEnabled(false);
})();
var rainWind = 0;
function thickenRain() { /* počet, rýchlosť a sklon kvapiek podľa sily dažďa */
  var rain = hazeNow().rain, blow = 1 + 6 * rain * rain;
  rainMesh.setEnabled(rain > 0);
  if (!rain) return;
  rainMesh.subMeshes[0].indexCount = Math.round(RAIN_MAX * rain * (IS_MOBILE ? 0.4 : 1)) * 6;
  rainFall.set(Math.sin(rainWind) * blow, -(13 + 9 * rain), Math.cos(rainWind) * blow);
  rainMat.setVector3("fall", rainFall);
}
function moveRain(dt) {
  if (!rainMesh.isEnabled()) return;
  ["x", "y", "z"].forEach(function (k) { rainShift[k] = (rainShift[k] + rainFall[k] * dt) % RAIN_BOX; });
  rainMat.setVector3("shift", rainShift);
  var spots = [playerSpotGo, playerSpotTrack.intensity > playerSpotAim.intensity ? playerSpotTrack : playerSpotAim];
  function xyz(key) { return spots.reduce(function (a, s) { return a.concat(s[key].asArray()); }, []); }
  rainMat.setArray3("lampPos", xyz("position")); rainMat.setArray3("lampDir", xyz("direction"));
  rainMat.setVector2("lampOn", new B.Vector2(spots[0].intensity * 0.012, spots[1].intensity * 0.004));
}
function lightRain(tint) { rainMat.setColor3("tint", tint); }

/* ---------- odlesky v objektíve pri pohľade do slnka (lens flare) ----------
   Či slnko vidno, zisťuje grafická karta (occlusion query na malej kocke
   v smere slnka), takže ho zakryje kopec, strom, mech aj rám kokpitu.
   Silu (sunFlare.power) a smer (sunFlare.dir) nastavuje updateSky. */
var sunFlare = null, sunProbe = null;
(function lensFlare() {
  var mat = new B.StandardMaterial("sunProbe", scene);
  mat.disableLighting = true; mat.disableColorWrite = true; mat.disableDepthWrite = true;
  mat.alpha = 0.99; mat.fogEnabled = false; /* až po nepriehľadných telesách */
  sunProbe = B.MeshBuilder.CreateBox("sunProbe", { size: 14 }, scene);
  sunProbe.material = mat; sunProbe.isPickable = false; sunProbe.setEnabled(false);
  sunProbe.occlusionType = B.AbstractMesh.OCCLUSION_TYPE_OPTIMISTIC;

  function tex(name, draw) {
    var dt = new B.DynamicTexture(name, 256, scene, true), c = dt.getContext();
    c.fillStyle = "#000"; c.fillRect(0, 0, 256, 256);
    c.globalCompositeOperation = "lighter";
    draw(c); dt.update();
    return dt;
  }
  function radial(c, stops) {
    var g = c.createRadialGradient(128, 128, 0, 128, 128, 127);
    stops.forEach(function (s) { g.addColorStop(s[0], "rgba(255,255,255," + s[1] + ")"); });
    return g;
  }
  /* len mäkký závoj okolo slnka a pár rozostrených kruhov, žiadne lúče */
  var glow = tex("flareGlow", function (c) {
    c.fillStyle = radial(c, [[0, 0.8], [0.06, 0.5], [0.16, 0.24], [0.36, 0.09], [0.65, 0.025], [1, 0]]);
    c.fillRect(0, 0, 256, 256);
  });
  var ghost = tex("flareGhost", function (c) {
    c.fillStyle = radial(c, [[0, 0.3], [0.6, 0.38], [0.8, 0.5], [0.9, 0.3], [1, 0]]);
    c.fillRect(0, 0, 256, 256);
  });

  sunFlare = new B.LensFlareSystem("sunFlare", { position: new B.Vector3(0, 0, 0) }, scene);
  sunFlare.meshesSelectionPredicate = function () { return false; }; /* zákryt rieši sunProbe */
  sunFlare.borderLimit = 90; sunFlare.isEnabled = false;
  sunFlare.power = 0; sunFlare.seen = 0; sunFlare.dir = new B.Vector3(0, 1, 0);
  sunFlare.tint = new B.Color3(1, 1, 1);
  /* poloha: 1 = slnko, 0 = stred obrazu, -1 = oproti slnku */
  [[1.5, 1, glow, 1, 0.93, 0.8, 0.5], [0.06, 0.45, ghost, 1, 0.8, 0.55, 0.13],
   [0.11, 0.2, ghost, 0.6, 0.85, 1, 0.08], [0.05, -0.25, ghost, 0.7, 1, 0.8, 0.12],
   [0.2, -0.6, ghost, 0.75, 0.8, 1, 0.06]].forEach(function (f) {
    var fl = B.LensFlare.AddFlare(f[0], f[1], new B.Color3(0, 0, 0), "", sunFlare);
    fl.texture = f[2]; fl.base = new B.Color3(f[3], f[4], f[5]).scale(f[6]);
  });
})();
function updateSunFlare(dt) {
  var on = sunFlare.power > 0.01;
  sunProbe.setEnabled(on);
  if (on) {
    /* presne na slnko namaľované na kupole; tá je vo výške 0, kamera nie */
    sunProbe.position.copyFrom(sunFlare.dir).scaleInPlace(850).addInPlace(skyDome.position)
      .subtractInPlace(camera.position).normalize().scaleInPlace(1400).addInPlace(camera.position);
    sunFlare.getEmitter().position.copyFrom(sunProbe.position);
    sunProbe.computeWorldMatrix(true);
  }
  if (!on || !camera.isInFrustum(sunProbe)) sunFlare.seen = 0;
  else sunFlare.seen = clamp(sunFlare.seen + (sunProbe.isOccluded ? -dt : dt) * 8, 0, 1);
  var level = sunFlare.power * sunFlare.seen;
  sunFlare.isEnabled = level > 0.01;
  sunFlare.lensFlares.forEach(function (f) {
    f.base.multiplyToRef(sunFlare.tint, f.color); f.color.scaleInPlace(level);
  });
}

/* ---------- ground ---------- */
function groundTexture() {
  var dt = new B.DynamicTexture("groundTex", { width: 1024, height: 1024 }, scene, true);
  var c = dt.getContext();
  c.fillStyle = "#7d6448"; c.fillRect(0, 0, 1024, 1024);
  var i, x, y, r;
  for (i = 0; i < 9000; i++) {
    x = Math.random() * 1024; y = Math.random() * 1024; r = Math.random() * 3 + 0.5;
    c.fillStyle = Math.random() < 0.5 ? "rgba(60,44,28,0.25)" : "rgba(214,182,140,0.22)";
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  }
  for (i = 0; i < 46; i++) {
    x = Math.random() * 1024; y = Math.random() * 1024; r = 30 + Math.random() * 110;
    var gg = c.createRadialGradient(x, y, 2, x, y, r);
    gg.addColorStop(0, Math.random() < 0.5 ? "rgba(70,52,34,0.20)" : "rgba(196,164,120,0.18)");
    gg.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = gg; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  }
  c.strokeStyle = "rgba(52,40,26,0.55)"; c.lineWidth = 5;
  for (i = 0; i <= 4; i++) {
    c.beginPath(); c.moveTo(i * 256, 0); c.lineTo(i * 256, 1024); c.stroke();
    c.beginPath(); c.moveTo(0, i * 256); c.lineTo(1024, i * 256); c.stroke();
  }
  c.strokeStyle = "rgba(190,140,80,0.45)"; c.lineWidth = 7; c.setLineDash([36, 26]);
  c.strokeRect(14, 14, 996, 996); c.setLineDash([]);
  dt.update();
  dt.uScale = 7; dt.vScale = 7;
  dt.wrapU = dt.wrapV = B.Texture.WRAP_ADDRESSMODE;
  return dt;
}
function hash(x,z){ var v=Math.sin(x*127.1+z*311.7)*43758.5453; return v-Math.floor(v); }
function terrainH(x,z){
  var m=MAP, deck=G&&G.decks?deckH(x,z):-99;
  if(deck>-90)return deck;                              // plošina, rampa, most (decks.js)
  var h=4.4+Math.sin(x*.021)*Math.cos(z*.017)*4.6+Math.sin(x*.055+z*.03)*1.7
    +Math.sin(x*.013-z*.019)*2.0+hash(Math.floor(x/14),Math.floor(z/14))*0.6;
  if(h<0.3)h=0.3+(h-0.3)*0.22;                          // mäkké dno údolí
  var beyond=Math.max(Math.abs(x)-(m.w/2-90),Math.abs(z)-(m.d/2-90));
  if(beyond>0)h+=beyond*.34*(m.lake&&m.lake.river?clamp((Math.abs(z-m.lake.z)-m.lake.rz-6)/45,0,1):1); // hory na okraji mapy, rieka medzi nimi vyteká
  (m.ridges||[]).forEach(function(r){                    // horské hrebene
    var rd=segDist(x,z,r.x1,r.z1,r.x2,r.z2);
    if(rd<r.w)h+=r.h*Math.pow(1-rd/r.w,1.5);
  });
  if(m.peak){ var dPeak=Math.hypot(x-m.peak.x,z-m.peak.z);
    if(dPeak<m.peak.r)h+=(m.peak.r-dPeak)/m.peak.r*m.peak.h; }   // snežný vrch
  (m.peaks||[]).forEach(function(pk){                            // ďalšie štíty
    var dp=Math.hypot(x-pk.x,z-pk.z);
    if(dp<pk.r)h+=(pk.r-dp)/pk.r*pk.h;
  });
  if(m.start){ var ds=Math.hypot(x-m.start[0],z-m.start[1]);
    if(ds<38){ var ts=Math.min(1,Math.max(0,(38-ds)/20));
      h=h*(1-ts)+(h*.1+1.65*.9)*ts; } }                 // rovina štartu
  if(m.route){ var rd2=routeDist(x,z);                           // cesta konvoja: rovný pás údolím
    if(rd2<26){ var rt=Math.min(1,Math.max(0,(26-rd2)/14));
      h=h*(1-rt)+(h*.06+1.9*.94)*rt; } }
  if(m.desert){ var ddx=Math.max(Math.abs(x-m.desert.x)-m.desert.hw,0),
      ddz=Math.max(Math.abs(z-m.desert.z)-m.desert.hd,0),
      dd=Math.min(1,Math.max(0,1-Math.hypot(ddx,ddz)/55));
    h=h*(1-dd*.62)+1.1*(dd*.62); }                       // púšť
  if(m.lake&&!m.lake.river){ var q=lakeQ(x,z);
    if(q<1.04)h-=(1.04-q)*9.0+1.6; }                     // jazero (elipsa), hlboké aj v kopcoch
  if(m.city){ var dCity=Math.max(Math.abs(x-m.city.x)-cityHalf(m),Math.abs(z-m.city.z)-cityHalf(m,true));
    if(dCity<20){ var t=Math.min(1,Math.max(0,(20-dCity)/20));
      h=h*(1-t)+(m.city.flat!=null?m.city.flat:h*.08+1.35*.92)*t; } } // rovina mesta
  if(m.lake&&m.lake.river){ var bank=Math.min(1,(m.lake.rz+1.5-Math.abs(z-m.lake.z))/3.5);
    if(bank>0)h=h*(1-bank)-(2.2+(m.lake.deep?riverBed(z):0))*bank; } // koryto rieky medzi nábrežiami
  return m.faults?h+faultRise(x,z)+mesaRise(x,z)+wallRise(x,z):h; // zlomy, masívy, steny (cliffs.js)
}
/* Hladina jazera a brodenie: dno jazera je asi 6 m pod hladinou, takže
   nohy na dne by mech (aj kokpit skauta) ponorili celý. Mech preto brodí
   po kolená až stehná — chodidlá sledujú dno, kým voda nedosiahne
   1,9× mierku mecha, hlbšie už neklesá. Predtým boli chodidlá upnuté na
   0,55 m, tesne pod hladinou 0,78 m, a mech kráčal po vode ako Ježiš. */
var WATER_Y = 0.78;
/* Voda je len tam, kde je jazero: suchá priehlbina rovnako nízko je
   stále súš. Jediné miesto, ktoré o tom rozhoduje. */
function isWater(x, z) { return lakeQ(x, z) < 1 && terrainH(x, z) < 0.75; }
function mechBaseY(x, z, scale) {
  if (MAP.lake && MAP.lake.deep) return terrainH(x, z); /* tu sa chodí po dne (deep.js) */
  return Math.max(terrainH(x, z), WATER_Y - 1.9 * (scale || 1));
}
/* výška chodidiel mecha (hráč = G); počas zoskoku je vo vzduchu (decks.js) */
function footY(o) {
  return o.air ? o.air.y : o === G ? mechBaseY(G.px, G.pz, G.mech.scale) : mechBaseY(o.x, o.z, o.esc);
}
/* Polomer nepriateľa pri stenách (1,7 m) je ladený na mechy do mierky
   1,28; väčší mech (BATTLEMASTER 1,40) ho zväčší pomerne s telom. */
function bigMechMul(scale) { return Math.max(1, (scale || 1) / 1.28); }
/* Spomalenie vo vode podľa veľkosti: veľký mech vodu zvláda, malý sa
   v nej trápi. V plnej hĺbke drží rýchlosť 0,38 + 0,42×mierka
   (LOCUST ~72 %, JENNER ~77 %, WOLVERINE ~82 %, BATTLEMASTER ~95 %),
   na brehu sa spomalenie zapína postupne s hĺbkou. Platí symetricky
   pre hráča aj nepriateľov. */
function waterSpeedMul(x, z, scale) {
  var groundH = terrainH(x, z);
  if (!isWater(x, z)) return 1;
  var sc = scale || 1;
  var depthFrac = Math.min(1, Math.max(0, (WATER_Y - groundH) / (1.9 * sc)));
  var full = Math.min(0.95, Math.max(0.6, 0.38 + 0.42 * sc));
  var over = MAP.lake.deep ? clamp((WATER_Y - groundH - 1.9 * sc) / (6 * sc), 0, 1) : 0; /* voda až nad kabínou */
  return (1 - (1 - full) * depthFrac) * (1 - 0.35 * over);
}
/* Zrúcanina domu je prejazdná, ale v sutinách ide každý mech (hráč aj
   nepriateľ) o štvrtinu pomalšie. */
var RUIN_SPEED = 0.75;
/* Každý ležiaci kmeň pod nohami uberie 2 % (najviac päť kmeňov). */
var TRUNK_SPEED = 0.98;
function wreckSpeedMul(x, z) {
  var trunks = G.destructibles.filter(function (d) {
    return d.lies && segDist(x, z, d.x, d.z, d.lies[0], d.lies[1]) < 1.8;
  }).length;
  return (buildingBlock(x, z, 1, true) ? RUIN_SPEED : 1) * Math.pow(TRUNK_SPEED, Math.min(5, trunks));
}
/* Svah spomaľuje do kopca a pomáha z kopca — symetricky pre hráča
   aj nepriateľov. grade = stúpanie v smere pohybu (1 = 45°). */
function slopeSpeedMul(x,z,dirX,dirZ){
  var grade=groundRise(x,z,dirX,dirZ,4.5)/9;
  if(grade>0)return clamp(1-grade*0.55,0.45,1);
  return clamp(1-grade*0.18,1,1.12);
}
/* sucho 0..1 s mäkkým nerovným okrajom: na zelených mapách suchá step
   v obdĺžniku MAP.desert, na horúcich (MAP.hot) všade okrem oázy pri jazere */
function dryAt(x,z){
  var wave=Math.sin(z*.031+x*.012)+.6*Math.sin(x*.047-z*.019+1.3);
  if(MAP.hot)return MAP.lake?clamp((lakeQ(x,z)-1.5)*2.5+wave*.35,0,1):1;
  if(!MAP.desert)return 0;
  var inside=Math.min(MAP.desert.hw-Math.abs(x-MAP.desert.x),MAP.desert.hd-Math.abs(z-MAP.desert.z));
  return clamp((inside-14+wave*14)/30,0,1);
}
/* jedna mapa = jedno podnebie: na horúcej nie je sneh, na zelenej púšť */
function biomeAt(x,z,h){
  if(h<0.9)return "sand";
  if(MAP.hot)return h>(MAP.rockLine||11)?"rock":dryAt(x,z)>.5?"sand":"grass";
  var snowLine=MAP.snowLine||15, rockLine=MAP.rockLine||11;
  if(h>snowLine)return "snow";
  if(MAP.peak&&h>snowLine*.72&&Math.hypot(x-MAP.peak.x,z-MAP.peak.z)<MAP.peak.r*.55)return "snow";
  if(h>rockLine)return "rock";
  if(dryAt(x,z)>.5)return "dry";
  return "grass";
}
function toLocal(d,x,z){ var rot=d.mesh.rotation.y||0, c=Math.cos(rot), s=Math.sin(rot), dx=x-d.x, dz=z-d.z; return [dx*c-dz*s, dx*s+dz*c]; }
/* budova (ruin = zrúcanina), ktorej pôdorys rozšírený o pad kryje bod */
/* domy bez stromov: pýta sa na ne každý mech v každej snímke a stromov sú v lese tisíce */
function houses(){
  if(G.housesOf!==G.destructibles.length){
    G.housesOf=G.destructibles.length;
    G.houses=G.destructibles.filter(function(d){return d.type==="building";});
  }
  return G.houses;
}
function buildingBlock(x,z,pad,ruin){
  for(var i=0,list=houses();i<list.length;i++){ var d=list[i]; if(!!d.dead!==!!ruin)continue;
    if(Math.hypot(x-d.x,z-d.z)>Math.hypot(d.w,d.d)/2+pad+1.5)continue;
    var l=toLocal(d,x,z);
    if(Math.abs(l[0])<d.w/2+pad&&Math.abs(l[1])<d.d/2+pad)return d;
  }
  return null;
}
function collideBuildings(x,z,rad){
  for(var pass=0;pass<2;pass++){
    var d=buildingBlock(x,z,rad); if(!d)break;
    var l=toLocal(d,x,z), hw=d.w/2+rad, hd=d.d/2+rad;
    var px=hw-Math.abs(l[0]), pz=hd-Math.abs(l[1]);
    if(px<pz)l[0]=(l[0]<0?-hw:hw); else l[1]=(l[1]<0?-hd:hd);
    var rot=d.mesh.rotation.y||0, c=Math.cos(rot), s=Math.sin(rot);
    x=d.x + l[0]*c + l[1]*s;
    z=d.z - l[0]*s + l[1]*c;
  }
  return [x,z];
}
/* Všetko, cez čo mech neprejde: kamene vytlačia do strany, takže sa po
   nich pri chôdzi zošmykne; budovy majú posledné slovo. (ox, oz) =
   odkiaľ mech vykročil, kvôli hranám plošín. */
function collideSolids(x,z,rad,ox,oz){
  G.rocks.forEach(function(r){
    var dx=x-r.x, dz=z-r.z, rr=r.r+rad, dd=Math.hypot(dx,dz);
    if(dd>0.01&&dd<rr){ x=r.x+dx/dd*rr; z=r.z+dz/dd*rr; }
  });
  var free=collideBuildings(x,z,rad);
  return G.decks&&ox!=null?keepLevel(ox,oz,free[0],free[1],rad):free;
}
function pointInBuilding(x,y,z,pad){
  var d=buildingBlock(x,z,pad||0); if(!d)return null;
  var base=terrainH(d.x,d.z);
  return (y>base-.5&&y<base+d.h+.3)?d:null;
}
/* skip = dom, ktorý sa neráta (cieľ výstrelu) */
function segmentBuilding(x1,z1,x2,z2,skip){
  var best=0, segLen=Math.hypot(x2-x1,z2-z1); if(segLen<.01)return 0;
  for(var i=0,list=houses();i<list.length;i++){ var d=list[i]; if(d.dead||d===skip)continue;
    if(Math.hypot((x1+x2)/2-d.x,(z1+z2)/2-d.z)>segLen/2+Math.hypot(d.w,d.d)/2+1)continue;
    var a=toLocal(d,x1,z1), b=toLocal(d,x2,z2);
    var hw=d.w/2+.35, hd=d.d/2+.35, t0=0, t1=1, ok=true;
    var dxl=b[0]-a[0], dzl=b[1]-a[1], ta, tb, tt;
    if(Math.abs(dxl)<1e-6){ if(Math.abs(a[0])>hw)ok=false; }
    else { ta=(-hw-a[0])/dxl; tb=(hw-a[0])/dxl; if(ta>tb){tt=ta;ta=tb;tb=tt;} t0=Math.max(t0,ta); t1=Math.min(t1,tb); }
    if(ok){ if(Math.abs(dzl)<1e-6){ if(Math.abs(a[1])>hd)ok=false; }
      else { ta=(-hd-a[1])/dzl; tb=(hd-a[1])/dzl; if(ta>tb){tt=ta;ta=tb;tb=tt;} t0=Math.max(t0,ta); t1=Math.min(t1,tb); } }
    if(ok&&t0<=t1&&t1>0&&t0<1){ var dh=Math.max(t0,0)*segLen; if(!best||dh<best)best=dh; }
  }
  return best;
}

/* Kryje terén výhľad medzi dvoma mechmi? Lúč medzi trupmi (asi 4,5 m
   nad zemou na oboch koncoch) sa vzorkuje každých ~7 m — hrebeň,
   ktorý doň zasahuje, blokuje senzor aj paľbu. Pod 30 m zachytí
   senzor aj cez kryt (seizmika), to rieši volajúci. */
function segmentTerrain(x1,z1,x2,z2){
  var dist=Math.hypot(x2-x1,z2-z1);
  if(dist<14)return false;
  var y1=terrainH(x1,z1)+4.5, y2=terrainH(x2,z2)+4.5;
  var steps=MAP.faults?Math.ceil(dist/3.5):Math.min(28,Math.max(4,Math.round(dist/7))); // skalná stena je úzka
  for(var i=1;i<steps;i++){
    var t=i/steps;
    if(terrainH(x1+(x2-x1)*t,z1+(z2-z1)*t)>y1+(y2-y1)*t-0.4)return true;
  }
  return false;
}
function shadeHex(hex, f) {
  var n = parseInt(hex.slice(1), 16);
  var c = [Math.min(255, ((n >> 16) & 255) * f), Math.min(255, ((n >> 8) & 255) * f), Math.min(255, (n & 255) * f)];
  return "#" + c.map(function (v) { return ("0" + Math.round(v).toString(16)).slice(-2); }).join("");
}
function seedOf(id) { var s = 0; for (var i = 0; i < id.length; i++) s = s * 31 + id.charCodeAt(i); return s; }

var defMatsCache = {};
function matsFor(def) {
  if (defMatsCache[def.id]) return defMatsCache[def.id];
  var seed = seedOf(def.id);
  var mats = {
    armor:     panelMaterial(def.id + "Armor", shadeHex(def.colHex, 1.5), seed + 11, 0.56, 0.16, { size: 256, wear: 1.3 }),
    armorDark: panelMaterial(def.id + "ArmorDark", shadeHex(def.col2Hex, 1.7), seed + 23, 0.6, 0.15, { size: 256, wear: 1.3 }),
    accent:    panelMaterial(def.id + "Accent", shadeHex(def.accent, 1.15), seed + 37, 0.58, 0.14, { size: 256, wear: 1.4 }),
    glass: MECH.glass,
    number: decalMaterial(def.id + "Num", 256, 256, function (x) {
      x.fillStyle = "#d8d2c2"; x.font = "900 168px Arial"; x.textAlign = "center";
      x.fillText(def.marking, 128, 168);
      x.fillStyle = def.accent; x.fillRect(38, 192, 180, 20);
    }),
    label: decalMaterial(def.id + "Label", 512, 192, function (x) {
      x.fillStyle = "#d8d2c2"; x.font = "900 84px Arial"; x.textAlign = "left";
      x.fillText(def.desig, 18, 92);
      x.fillStyle = def.accent; x.fillRect(20, 114, 300, 13);
      x.fillStyle = "rgba(232,226,210,0.85)"; x.font = "700 42px Arial";
      x.fillText(def.name, 20, 174);
    })
  };
  defMatsCache[def.id] = mats;
  return mats;
}

/* Klon materiálu so zdieľanými textúrami. Obyčajný material.clone() v
   Babylone klonuje aj textúry a Texture.clone() ich stavia znova z URL —
   DynamicTexture (procedurálne textúry panciera a fasád) žiadnu URL nemá,
   takže klon dostane prázdnu priehľadnú textúru a časť modelu zmizne.
   Presne tak sa "rozpadávali" mechy (klonovaný pancier) aj budovy
   (klonované fasády): zostala len kostra z neklonovaných materiálov a
   strechy. Materiál klonujeme kvôli vlastnému alpha/tint/emissive,
   textúry zdieľame s originálom.
   POZOR: zdieľané textúry nesmie nikto zničiť. dispose(false, true) na
   mechovi/budove/strome/projektile zničí materiály AJ textúry všetkých
   častí — vrátane zdieľaných (cache definície, MECH.*, DECAL, fasády).
   Po zabití jedného nepriateľa tak ostatné mechy tej istej definície
   zbieleli alebo úplne zmizli (len nadpis — "cloak device") a hráčovi
   zbieleli zdieľané časti. Preto sa všade dispose-uje len mesh:
   dispose(false, false). Klonované materiály mecha uprace zvlášť
   disposeMechMats() — len materiál, textúry zostávajú, a trosky, ktoré
   ho ešte nesú, najprv dostanú zdieľaný originál. Rovnako ParticleSystem:
   dispose() predvolene ničí aj particleTexture, takže zdieľaný
   sparkTex by umrel po prvom výbuchu — volať dispose(false). */
var cloneMatSeq = 0;
function cloneMatShared(mat, name) {
  /* textúry sa na chvíľu klonovania odpoja: clone() by inak z každej
     vyrobil prázdnu kópiu, ktorú už nikto nepoužije ani nezničí */
  var keys = ["albedoTexture", "bumpTexture", "metallicRoughnessTexture", "metallicTexture", "emissiveTexture",
    "ambientTexture", "opacityTexture", "reflectionTexture", "refractionTexture",
    "lightmapTexture", "diffuseTexture", "specularTexture"].filter(function (k) { return mat[k]; });
  var shared = keys.map(function (k) { return mat[k]; });
  keys.forEach(function (k) { mat[k] = null; });
  var c = mat.clone(name + "_" + (++cloneMatSeq));
  keys.forEach(function (k, i) { mat[k] = shared[i]; c[k] = shared[i]; });
  c.alpha = mat.alpha;
  c.transparencyMode = mat.transparencyMode;
  c.maxSimultaneousLights = mat.maxSimultaneousLights || MAX_SIM_LIGHTS;
  return c;
}
var ppcLensMat = emissive("ppcLens", "#4db8ff", 1.9);
var ppcCoilMat = emissive("ppcCoil", "#2a7fd4", 0.55);

/* jeden materiál na farbu záblesku: mení sa len viditeľnosť a mierka meshu */
var flashMatCache = {};
function flashMat(color) {
  var key = color.toHexString();
  if (!flashMatCache[key]) {
    var fm = new B.StandardMaterial("flashMat", scene);
    fm.diffuseColor = new B.Color3(0, 0, 0);
    fm.emissiveColor = color.scale(2.6);
    fm.alpha = 0.85; fm.disableLighting = true;
    flashMatCache[key] = fm;
  }
  return flashMatCache[key];
}
function muzzleFlash(parent, x, y, z, color, scale) {
  var fn = node(parent, "muzzleFlash", x, y, z);
  var cone = B.MeshBuilder.CreateCylinder("flashCone", { height: 1.25, diameterTop: 0.03, diameterBottom: 0.62, tessellation: 12 }, scene);
  cone.rotation.x = Math.PI / 2; cone.position.z = 0.55;
  cone.material = flashMat(color); cone.parent = fn; cone.isPickable = false;
  var core = B.MeshBuilder.CreateSphere("flashCore", { diameter: 0.52, segments: 10 }, scene);
  core.material = MAT.tracer; core.parent = fn; core.isPickable = false;
  fn.scaling.set(scale, scale, scale);
  fn.setEnabled(false);
  return fn;
}

/* Tvary zbraní podľa definície — tvar sa presúva so zbraňou na jej montáž. */
function buildWeapon(kind, mount, side, mats, big, metal, base) {
  var w = node(mount, "weapon_" + kind, 0, 0, 0);
  /* hotový 3D model, ak ho zbraň má (mech-models.js): tvar, farbu a ústie
     dá súbor, záblesk a posun plecného podu platia ďalej */
  var skin = weaponModels[kind];
  BUILD_BARE = !!skin;
  var s = big ? 1.18 : 1;
  w.scaling.set(s, s, s);
  var muzzle = node(w, "muzzle", 0, 0, 3);
  var flash = null, i, r, c;
  if (kind === "ac10") {
    box(w, "acHousing", 0.82, 0.94, 2.05, 0, -0.12, 0.78, metal.gunmetal);
    taperedBox(w, "acTop", 0.88, 0.2, 1.55, [0.92, 0.9], [1, 1], 0, 0.44, 0.66, mats.armor, -0.05);
    taperedBox(w, "acSideOut", 0.16, 0.78, 1.7, [1, 0.92], [1, 0.85], side * 0.47, -0.12, 0.78, mats.armorDark);
    taperedBox(w, "acSideIn", 0.16, 0.78, 1.7, [1, 0.92], [1, 0.85], -side * 0.47, -0.12, 0.78, mats.armorDark);
    dbox(w, "acStripe", 0.18, 0.18, 1.3, side * 0.56, 0.18, 0.7, mats.accent);
    decal(w, mats.label, 0.95, 0.36, side * 0.565, -0.28, 0.82, 0, side * Math.PI / 2);
    box(w, "acRear", 0.7, 0.8, 0.42, 0, -0.12, -0.42, mats.armorDark);
    ventSlats(w, 0.5, 3, 0, -0.34, -0.66, 0.2, metal.steel);
    cyl(w, "ammoDrum", 0.52, 0.82, 0.82, side * 0.72, -0.2, 0.1, mats.armorDark, 0, 0, Math.PI / 2);
    ring(w, 0.84, 0.06, side * 0.95, -0.2, 0.1, mats.accent, 0, Math.PI / 2);
    dcyl(w, "drumHub", 0.14, 0.34, 0.34, side * 1.0, -0.2, 0.1, metal.steel, 0, 0, Math.PI / 2);
    for (i = 0; i < 5; i++) {
      var fa = i / 4;
      dbox(w, "feedBelt", 0.3, 0.13, 0.24, side * (0.62 - fa * 0.34), 0.22 + Math.sin(fa * Math.PI) * 0.16, 0.12 + fa * 0.3, metal.rubber, 0, 0.5, -0.4 + fa * 0.5);
    }
    cable(w, [[-side * 0.3, 0.3, -0.3], [-side * 0.55, 0.55, 0.5], [-side * 0.4, 0.42, 1.4]], 0.055);
    cyl(w, "acShroud", 0.9, 0.38, 0.44, 0, -0.12, 1.98, metal.gunmetal, Math.PI / 2);
    ring(w, 0.44, 0.055, 0, -0.12, 2.36, mats.accent);
    [-0.18, 0.18].forEach(function (bx) {
      cyl(w, "acBarrel", 1.8, 0.155, 0.185, bx, -0.12, 2.62, metal.steel, Math.PI / 2);
      dcyl(w, "barrelRing", 0.16, 0.23, 0.23, bx, -0.12, 2.2, metal.gunmetal, Math.PI / 2);
      dcyl(w, "barrelRing2", 0.16, 0.23, 0.23, bx, -0.12, 3.05, metal.gunmetal, Math.PI / 2);
      dcyl(w, "bore", 0.05, 0.11, 0.11, bx, -0.12, 3.62, metal.rubber, Math.PI / 2);
    });
    cyl(w, "acBrake", 0.46, 0.46, 0.46, 0, -0.12, 3.42, metal.gunmetal, Math.PI / 2);
    for (i = 0; i < 6; i++) {
      var ba = i / 6 * Math.PI * 2;
      dbox(w, "brakeSlot", 0.1, 0.1, 0.3, Math.cos(ba) * 0.24, -0.12 + Math.sin(ba) * 0.24, 3.42, metal.rubber, 0, 0, ba);
    }
    dcyl(w, "brakeHeat", 0.06, 0.3, 0.3, 0, -0.12, 3.66, MECH.heat, Math.PI / 2);
    muzzle.position.set(0, -0.12, 3.72);
    flash = muzzleFlash(w, 0, -0.12, 3.72, new B.Color3(1, 0.55, 0.16), 1);
  } else if (kind === "laser") {
    box(w, "laserBox", 0.48, 0.48, 1.7, 0, 0, 0.8, metal.gunmetal);
    for (i = 0; i < 6; i++) dbox(w, "laserFin", 0.62, 0.66, 0.06, 0, 0, 0.24 + i * 0.24, mats.armorDark);
    dbox(w, "laserStripe", 0.5, 0.12, 1.1, 0, 0.28, 0.8, mats.accent);
    decal(w, mats.number, 0.34, 0.34, side * 0.32, 0, 0.8, 0, side * Math.PI / 2);
    cyl(w, "laserBarrel", 1.2, 0.14, 0.18, 0, 0, 2.1, metal.steel, Math.PI / 2);
    cyl(w, "laserEmitter", 0.44, 0.32, 0.38, 0, 0, 2.72, metal.gunmetal, Math.PI / 2);
    ring(w, 0.36, 0.045, 0, 0, 2.9, mats.accent);
    if (!skin) {
      var lens = B.MeshBuilder.CreateSphere("laserLens", { diameter: 0.2, segments: 12 }, scene);
      lens.position.set(0, 0, 2.96); lens.material = MECH.laserLens; lens.parent = w;
      reg(lens, false, false, false);
    }
    cable(w, [[-side * 0.2, 0.25, -0.1], [-side * 0.4, 0.45, 0.7], [-side * 0.25, 0.3, 1.5]], 0.045);
    muzzle.position.set(0, 0, 3.05);
    flash = muzzleFlash(w, 0, 0, 3.05, new B.Color3(1, 0.2, 0.12), 0.45);
  } else if (kind === "ppc") {
    box(w, "ppcHousing", 0.95, 1.05, 2.1, 0, 0, 0.75, metal.gunmetal);
    taperedBox(w, "ppcTop", 1.0, 0.24, 1.7, [0.9, 0.9], [1, 1], 0, 0.62, 0.65, mats.armor, -0.04);
    taperedBox(w, "ppcSide", 0.18, 0.85, 1.8, [1, 0.92], [1, 0.85], side * 0.55, 0, 0.75, mats.armorDark);
    dbox(w, "ppcStripe", 0.2, 0.2, 1.4, side * 0.62, 0.3, 0.7, mats.accent);
    decal(w, DECAL.warning, 0.5, 0.5, side * 0.66, -0.2, 0.75, 0, side * Math.PI / 2);
    box(w, "ppcRear", 0.8, 0.9, 0.45, 0, 0, -0.45, mats.armorDark);
    ventSlats(w, 0.55, 4, 0, -0.3, -0.7, 0.2, metal.steel);
    cyl(w, "ppcBarrel", 1.9, 0.34, 0.42, 0, 0, 2.6, metal.steel, Math.PI / 2);
    for (i = 0; i < 4; i++) {
      ring(w, 0.52, 0.09, 0, 0, 2.0 + i * 0.42, ppcCoilMat);
      dcyl(w, "ppcCoilBase", 0.14, 0.46, 0.46, 0, 0, 2.0 + i * 0.42, metal.gunmetal, Math.PI / 2);
    }
    cyl(w, "ppcMuzzle", 0.4, 0.5, 0.44, 0, 0, 3.6, metal.gunmetal, Math.PI / 2);
    var plens = B.MeshBuilder.CreateSphere("ppcLens", { diameter: 0.3, segments: 12 }, scene);
    plens.position.set(0, 0, 3.82); plens.material = ppcLensMat; plens.parent = w;
    reg(plens, false, false, false);
    cable(w, [[-side * 0.35, 0.4, -0.3], [-side * 0.65, 0.7, 0.6], [-side * 0.45, 0.5, 1.6]], 0.06);
    muzzle.position.set(0, 0, 3.9);
    flash = muzzleFlash(w, 0, 0, 3.9, new B.Color3(0.35, 0.65, 1), 1.25);
  } else if (kind === "mg") {
    box(w, "mgHousing", 0.55, 0.6, 1.5, 0, 0, 0.6, metal.gunmetal);
    taperedBox(w, "mgTop", 0.6, 0.16, 1.2, [0.92, 0.9], [1, 1], 0, 0.36, 0.55, mats.armor, -0.04);
    dbox(w, "mgStripe", 0.14, 0.14, 1.0, side * 0.32, 0.12, 0.55, mats.accent);
    cyl(w, "mgDrum", 0.4, 0.55, 0.55, side * 0.48, -0.15, 0.15, mats.armorDark, 0, 0, Math.PI / 2);
    ring(w, 0.57, 0.05, side * 0.66, -0.15, 0.15, mats.accent, 0, Math.PI / 2);
    [[0, 0.13], [-0.12, -0.08], [0.12, -0.08]].forEach(function (bp) {
      cyl(w, "mgBarrel", 1.5, 0.07, 0.09, bp[0], bp[1], 1.95, metal.steel, Math.PI / 2);
      dcyl(w, "mgBore", 0.04, 0.05, 0.05, bp[0], bp[1], 2.71, metal.rubber, Math.PI / 2);
    });
    cyl(w, "mgShroud", 0.55, 0.34, 0.4, 0, 0, 1.45, metal.gunmetal, Math.PI / 2);
    muzzle.position.set(0, 0, 2.78);
    flash = muzzleFlash(w, 0, 0, 2.78, new B.Color3(1, 0.6, 0.2), 0.55);
  } else { /* lrm / srm — raketový pod */
    /* Plecný raketový box sedí posunutý dozadu a von od mountu:
       v pôvodnej polohe trčal výrazne pred kokpit a z kabíny cez
       neho nebolo vidno. Posun platí len pre plecné pody (big),
       ostatné plecné zbrane aj pody na rukách zostávajú na mieste.
       Box pritom stále zasahuje do ramenného panciera, takže
       vizuálne drží na pleci, len čelo s trubicami je až za
       líniou hlavy a ďalej od osi pohľadu. */
    if (big) w.position.set(side * 0.34, -0.06, -0.88);
    var rows = kind === "lrm" ? 3 : 2, cols = 2;
    var pw = 1.04, ph = kind === "lrm" ? 1.14 : 0.86;
    box(w, "pod", pw, ph, 1.88, 0, 0, 0.72, mats.armor);
    taperedBox(w, "podTop", pw + 0.06, 0.22, 1.6, [0.9, 0.92], [1, 1], 0, ph / 2 + 0.08, 0.66, mats.armorDark, -0.04);
    taperedBox(w, "podSide", 0.16, ph - 0.2, 1.65, [1, 0.92], [1, 0.85], side * (pw / 2 + 0.06), 0, 0.72, mats.armorDark);
    dbox(w, "podStripe", 0.18, 0.18, 1.35, side * (pw / 2 + 0.1), ph / 2 - 0.15, 0.68, mats.accent);
    decal(w, DECAL.warning, 0.5, 0.5, side * (pw / 2 + 0.155), -0.15, 0.72, 0, side * Math.PI / 2);
    box(w, "podFace", pw - 0.08, ph - 0.08, 0.18, 0, 0, 1.68, metal.gunmetal);
    plateBolts(w, pw - 0.28, ph - 0.28, 0, 0, 1.79);
    for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) {
      var tx = -0.24 + c * 0.48, ty = (rows - 1) * 0.17 - r * 0.34;
      dcyl(w, "tubeRim", 0.2, 0.36, 0.36, tx, ty, 1.8, metal.steel, Math.PI / 2);
      dcyl(w, "tubeDark", 0.06, 0.28, 0.28, tx, ty, 1.89, metal.rubber, Math.PI / 2);
      dcyl(w, "missileTip", 0.36, 0.03, 0.21, tx, ty, 1.92, mats.accent, Math.PI / 2);
      ring(w, 0.3, 0.03, tx, ty, 1.84, metal.gunmetal);
    }
    box(w, "podRear", 0.84, ph - 0.2, 0.4, 0, 0, -0.38, mats.armorDark);
    ventSlats(w, 0.56, 3, 0, -ph / 2 + 0.25, -0.6, 0.2, metal.steel);
    cable(w, [[-side * 0.35, ph / 2 - 0.1, -0.3], [-side * 0.6, ph / 2 + 0.15, 0.5], [-side * 0.45, ph / 2, 1.35]], 0.055);
    muzzle.position.set(0, 0, 2.0);
  }
  BUILD_BARE = false;
  if (skin) {
    hangModelParts(skin.parts, w, mats, base);
    if (skin.muzzle) {
      muzzle.position.copyFrom(skin.muzzle);
      if (flash) flash.position.copyFrom(skin.muzzle);
    }
  }
  return { muzzle: muzzle, flash: flash, node: w };
}

/* Zničí materiály, ktoré buildMech naklonoval pre jedného mecha (aj sklo
   a šošovky lámp). Textúry sú zdieľané, tých sa nedotýka. Pláty a črepy
   zo zničeného mecha ležia na zemi ešte pár sekúnd s jeho klonom —
   dostanú preto zdieľaný materiál tej istej definície. */
function disposeMechMats(refs) {
  if (!refs || refs.matsDisposed) return;
  refs.matsDisposed = true;
  var base = refs.baseMats;
  var own = Object.keys(refs.mats).filter(function (k) { return refs.mats[k] !== base[k]; });
  debrisBodies.concat(effects).forEach(function (d) {
    own.forEach(function (k) {
      if (d.mesh.material === refs.mats[k]) d.mesh.material = base[k];
    });
  });
  own.forEach(function (k) { refs.mats[k].dispose(); });
  refs.lamps.forEach(function (l) { if (l.lensMat) l.lensMat.dispose(); });
}

function buildMech(def, loadoutOverride, cloneMats) {
  var B_ = def.build;
  var model = mechModels[def.id]; /* hotový 3D model, ak ho mech má (mech-models.js) */
  var baseMats = Object.assign({}, matsFor(def), model ? model.mats : null);
  if (!mechEarned(def)) baseMats.label = null; /* menovka na trupe by prezradila tajný mech */
  var metal = model ? model.metal : MECH; /* kov lámp a zbraní z kociek ladí s mechom */
  var mats = { armor: baseMats.armor, armorDark: baseMats.armorDark, accent: baseMats.accent,
    number: baseMats.number, label: baseMats.label, glass: cloneMatShared(baseMats.glass, def.id + "Glass") };
  if (cloneMats) { /* vlastné kópie materiálov: scorch stmavnutie a auto-priehľadnosť
     hráča nesmú pretiecť na ostatné mechy tej istej definície (textúry sa zdieľajú) */
    mats.armor = cloneMatShared(mats.armor, def.id + "ArmorC");
    mats.armorDark = cloneMatShared(mats.armorDark, def.id + "ArmorDarkC");
    mats.accent = cloneMatShared(mats.accent, def.id + "AccentC");
  }
  var reverse = B_.legStyle === "reverse";
  /* kosti si model nesie sám (dĺžky nôh, výška pása), z kociek platí build */
  var bones = model ? model.at : {}, pose = model && model.cfg.pose;
  var thighLen = bones.knee_L ? -bones.knee_L.y : 1.52 * B_.legLen,
    shinLen = bones.foot_L ? -bones.foot_L.y : 1.4 * B_.legLen,
    waistY = bones.torso ? bones.torso.y : 0.48, hipX = 0.84 * B_.stance;
  var baseHip = pose ? pose.hip : reverse ? -0.4 : 0,
    baseKnee = pose ? pose.knee : reverse ? 0.78 : 0.05;
  var pelvisY = 0.43 + thighLen * Math.cos(baseHip) + shinLen * Math.cos(baseHip + baseKnee);
  var root = node(null, def.id + "Root", 0, 0, 0);
  root.scaling.set(def.scale, def.scale, def.scale);
  var pelvisN = node(root, "pelvis", 0, pelvisY, 0);
  var tw = B_.torsoW, th = B_.torsoH, td = B_.torsoD, lt = B_.legThick;

  BUILD_BARE = !!model;
  BUILD_CTX = { part: "torso" };
  cyl(pelvisN, "waistRing", 0.36, 1.5 * tw, 1.66 * tw, 0, 0.44, 0, MECH.gunmetal);
  ring(pelvisN, 1.58 * tw, 0.09, 0, 0.58, 0, MECH.steel, Math.PI / 2);
  taperedBox(pelvisN, "pelvisBox", 2.0 * tw, 0.92, 1.32 * td, [0.9, 0.92], [0.78, 0.8], 0, 0, 0, mats.armorDark);
  taperedBox(pelvisN, "codpiece", 1.06 * tw, 0.98, 0.24, [0.92, 1], [0.66, 1], 0, -0.1, 0.68 * td, mats.armor, 0.16);
  plateBolts(pelvisN, 0.78 * tw, 0.66, 0, -0.06, 0.83 * td);
  dbox(pelvisN, "pelvisStripe", 1.5 * tw, 0.15, 0.1, 0, 0.34, 0.66 * td, mats.accent, 0.1);
  dbox(pelvisN, "pelvisHazard", 0.92 * tw, 0.17, 0.06, 0, -0.52, 0.72 * td, MECH.hazard, 0.16);
  [-1, 1].forEach(function (side) {
    taperedBox(pelvisN, "hipSkirt", 0.3, 1.0, 1.3 * td, [1, 0.94], [1, 0.8], side * (hipX + 0.22), -0.14, 0, mats.armor, 0, 0, side * -0.09);
    dbox(pelvisN, "skirtTrim", 0.32, 0.13, 1.12 * td, side * (hipX + 0.26), -0.62, 0, mats.accent, 0, 0, side * -0.09);
    bolt(pelvisN, side * (hipX + 0.38), 0.22, 0.42 * td, "x"); bolt(pelvisN, side * (hipX + 0.38), 0.22, -0.42 * td, "x");
    bolt(pelvisN, side * (hipX + 0.4), -0.44, 0.36 * td, "x"); bolt(pelvisN, side * (hipX + 0.4), -0.44, -0.36 * td, "x");
  });
  decal(pelvisN, mats.number, 0.72, 0.72, -(hipX + 0.395), -0.12, 0, 0, -Math.PI / 2);
  decal(pelvisN, DECAL.insignia, 0.66, 0.66, hipX + 0.395, -0.12, 0, 0, Math.PI / 2);
  taperedBox(pelvisN, "pelvisRear", 1.5 * tw, 0.8, 0.22, [0.9, 1], [0.8, 1], 0, 0.02, -0.68 * td, mats.armor, -0.1);
  ventSlats(pelvisN, 0.95 * tw, 3, 0, -0.18, -0.82 * td, 0.17, MECH.gunmetal);

  function buildLeg(side) {
    BUILD_CTX = { part: side < 0 ? "legL" : "legR" };
    var hip = node(pelvisN, "hip", side * hipX, -0.3, 0);
    cyl(hip, "hipJoint", 0.68 * lt, 0.8 * lt, 0.8 * lt, 0, 0, 0, MECH.gunmetal, 0, 0, Math.PI / 2);
    dcyl(hip, "hipCap", 0.16, 0.52 * lt, 0.52 * lt, side * 0.4 * lt, 0, 0, MECH.steel, 0, 0, Math.PI / 2);
    bolt(hip, side * 0.5 * lt, 0, 0, "x");
    ring(hip, 0.82 * lt, 0.07, side * 0.3 * lt, 0, 0, mats.accent, 0, Math.PI / 2);
    taperedBox(hip, "thigh", 0.9 * lt, thighLen, 1.04 * lt, [1, 1], [0.76, 0.82], 0, -thighLen / 2 - 0.04, 0, mats.armor);
    taperedBox(hip, "thighPlate", 0.8 * lt, thighLen * 0.79, 0.2, [0.96, 1], [0.78, 1], 0, -thighLen * 0.49, 0.56 * lt, mats.armorDark, 0.07);
    plateBolts(hip, 0.58 * lt, thighLen * 0.62, 0, -thighLen * 0.49, 0.68 * lt);
    dbox(hip, "thighStripe", 0.84 * lt, 0.17, 0.12, 0, -0.24, 0.58 * lt, mats.accent, 0.07);
    taperedBox(hip, "thighSide", 0.16, thighLen * 0.69, 0.84 * lt, [1, 0.95], [1, 0.8], side * 0.48 * lt, -thighLen * 0.54, 0, mats.armorDark, 0, 0, side * 0.05);
    box(hip, "hamstring", 0.62 * lt, thighLen * 0.76, 0.3, 0, -thighLen * 0.56, -0.55 * lt, MECH.gunmetal);
    ventSlats(hip, 0.44 * lt, 3, 0, -thighLen * 0.78, -0.72 * lt, 0.16, MECH.steel);
    cable(hip, [[side * 0.28 * lt, -0.1, -0.58 * lt], [side * 0.4 * lt, -thighLen * 0.5, -0.74 * lt], [side * 0.3 * lt, -thighLen * 0.94, -0.6 * lt]], 0.075 * lt);
    cable(hip, [[-side * 0.3 * lt, -0.16, -0.52 * lt], [-side * 0.38 * lt, -thighLen * 0.53, -0.66 * lt], [-side * 0.28 * lt, -thighLen * 0.92, -0.54 * lt]], 0.055 * lt, MECH.gunmetal);
    var knee = node(hip, "knee", 0, -thighLen, 0);
    cyl(knee, "kneeJoint", 0.62 * lt, 0.68 * lt, 0.68 * lt, 0, 0, 0, MECH.steel, 0, 0, Math.PI / 2);
    dcyl(knee, "kneeCap", 0.14, 0.44 * lt, 0.44 * lt, side * 0.36 * lt, 0, 0, MECH.gunmetal, 0, 0, Math.PI / 2);
    bolt(knee, side * 0.45 * lt, 0, 0, "x");
    taperedBox(knee, "kneeGuard", 0.74 * lt, 0.76, 0.22, [0.9, 1], [0.68, 1], 0, -0.04, 0.5 * lt, mats.accent, reverse ? 0.35 : -0.12);
    plateBolts(knee, 0.5 * lt, 0.5, 0, -0.04, 0.63 * lt);
    taperedBox(knee, "shin", 0.72 * lt, shinLen * 0.96, 0.88 * lt, [0.94, 0.96], [0.7, 0.74], 0, -shinLen * 0.53, -0.02, mats.armorDark);
    taperedBox(knee, "shinPlate", 0.64 * lt, shinLen * 0.84, 0.18, [0.95, 1], [0.74, 1], 0, -shinLen * 0.5, 0.46 * lt, mats.armor, -0.05);
    plateBolts(knee, 0.44 * lt, shinLen * 0.66, 0, -shinLen * 0.5, 0.57 * lt);
    taperedBox(knee, "calf", 0.6 * lt, shinLen * 0.71, 0.34, [0.9, 1], [0.72, 0.85], 0, -shinLen * 0.51, -0.52 * lt, mats.armor);
    ventSlats(knee, 0.4 * lt, 4, 0, -shinLen * 0.76, -0.72 * lt, 0.17, MECH.gunmetal);
    dcyl(knee, "pistonHouse", 0.66, 0.19 * lt, 0.19 * lt, side * 0.46 * lt, -0.34, -0.3 * lt, MECH.gunmetal, 0.14);
    dcyl(knee, "pistonRod", 0.66, 0.1 * lt, 0.1 * lt, side * 0.46 * lt, -0.96, -0.39 * lt, MECH.steel, 0.14);
    ring(knee, 0.21 * lt, 0.045, side * 0.46 * lt, -0.66, -0.35 * lt, mats.accent, Math.PI / 2 + 0.14);
    dcyl(knee, "pistonRear", shinLen * 0.75, 0.11 * lt, 0.11 * lt, 0, -shinLen * 0.49, -0.78 * lt, MECH.steel, 0.18);
    if (side > 0) decal(knee, DECAL.warning, 0.4, 0.4, 0, -shinLen * 0.37, 0.565 * lt, -0.05);
    else decal(knee, mats.number, 0.44, 0.44, 0, -shinLen * 0.37, 0.565 * lt, -0.05);
    var foot = node(knee, "foot", 0, -shinLen, 0);
    var fl = B_.foot;
    cyl(foot, "ankle", 0.56 * lt, 0.46 * lt, 0.46 * lt, 0, 0.1, 0, MECH.gunmetal, 0, 0, Math.PI / 2);
    dcyl(foot, "ankleCap", 0.12, 0.3 * lt, 0.3 * lt, side * 0.32 * lt, 0.1, 0, MECH.steel, 0, 0, Math.PI / 2);
    taperedBox(foot, "footBox", 0.94 * lt, 0.32, 1.58 * fl, [0.82, 0.9], [1.04, 1.02], 0, 0.02, 0.22 * fl, mats.armorDark);
    box(foot, "sole", 1.0 * lt, 0.13, 1.74 * fl, 0, -0.065, 0.26 * fl, MECH.rubber);
    taperedBox(foot, "toePlate", 0.88 * lt, 0.24, 0.58 * fl, [0.9, 0.85], [1, 1], 0, -0.02, 1.06 * fl, mats.armor, 0.16);
    dbox(foot, "footStripe", 0.7 * lt, 0.07, 0.5 * fl, 0, 0.19, 0.62 * fl, mats.accent, 0.1);
    [-0.3, 0, 0.3].forEach(function (tx) {
      taperedBox(foot, "toeSeg", 0.27 * lt, 0.2, 0.42 * fl, [0.92, 0.8], [1, 1], tx * lt, -0.06, 1.34 * fl, MECH.gunmetal, 0.1);
    });
    taperedBox(foot, "heel", 0.8 * lt, 0.3, 0.44, [0.9, 0.85], [1, 1], 0, 0, -0.66 * fl, MECH.gunmetal, -0.14);
    bolt(foot, -0.34 * lt, 0.16, 0.86 * fl, "y"); bolt(foot, 0.34 * lt, 0.16, 0.86 * fl, "y");
    bolt(foot, -0.36 * lt, 0.16, -0.3 * fl, "y"); bolt(foot, 0.36 * lt, 0.16, -0.3 * fl, "y");
    hip.rotation.x = baseHip; knee.rotation.x = baseKnee;
    foot.rotation.x = -(baseHip + baseKnee) + 0.02;
    return { hip: hip, knee: knee, foot: foot };
  }
  var legL_ = buildLeg(-1), legR_ = buildLeg(1);

  BUILD_CTX = { part: "torso" };
  var torsoN = node(pelvisN, "torso", 0, waistY, 0);
  torsoN.rotation.x = B_.hunch;
  cyl(torsoN, "waistActuator", 0.44, 1.34 * tw, 1.48 * tw, 0, 0.04, 0, MECH.gunmetal);
  ring(torsoN, 1.46 * tw, 0.08, 0, 0.26, 0, MECH.steel, Math.PI / 2);
  taperedBox(torsoN, "belly", 1.78 * tw, 0.66, 1.18 * td, [1.06, 1], [0.8, 0.86], 0, 0.42, 0.05, MECH.gunmetal);
  ventSlats(torsoN, 1.05 * tw, 3, 0, 0.26, 0.66 * td, 0.17, MECH.steel);
  /* červené pozičné svetlá na bruchu — jantárová patrí len reflektorom,
     nech je na prvý pohľad jasné, ktoré svetlá sú tie hlavné */
  dbox(torsoN, "bellyLampL", 0.16, 0.09, 0.06, -0.62 * tw, 0.62, 0.62 * td, MAT.lampRed, 0.2);
  dbox(torsoN, "bellyLampR", 0.16, 0.09, 0.06, 0.62 * tw, 0.62, 0.62 * td, MAT.lampRed, 0.2);
  taperedBox(torsoN, "chest", 3.16 * tw, 1.98 * th, 1.88 * td, [0.82, 0.86], [0.72, 0.78], 0, 1.58 * th, 0, mats.armor);
  [-1, 1].forEach(function (side) {
    taperedBox(torsoN, "chestPlate", 1.34 * tw, 1.48 * th, 0.26, [0.94, 1], [0.82, 1], side * 0.79 * tw, 1.64 * th, 0.94 * td, mats.armorDark, 0.13, side * -0.15);
    plateBolts(torsoN, 1.02 * tw, 1.16 * th, side * 0.79 * tw, 1.64 * th, 1.1 * td);
    taperedBox(torsoN, "sideArmor", 0.3, 1.42 * th, 1.5 * td, [1, 0.9], [1, 0.78], side * 1.56 * tw, 1.4 * th, -0.05, mats.armorDark, 0, 0, side * 0.06);
    ventSlats(torsoN, 0.8 * td, 4, side * 1.72 * tw, 1.06 * th, -0.1, 0.2, MECH.gunmetal, Math.PI / 2);
    dbox(torsoN, "sideLight", 0.07, 0.1, 0.34, side * 1.73 * tw, 2.06 * th, 0.42 * td, side < 0 ? MAT.lampRed : MAT.glass);
    cable(torsoN, [[side * 1.1 * tw, 2.2 * th, -0.85 * td], [side * 1.66 * tw, 2.3 * th, -0.55 * td], [side * 1.88 * tw, 2.08 * th, -0.18]], 0.085);
    cable(torsoN, [[side * 0.9 * tw, 1.0 * th, -0.95 * td], [side * 1.5 * tw, 1.15 * th, -0.7 * td], [side * 1.8 * tw, 1.7 * th, -0.3]], 0.06, MECH.gunmetal);
  });
  decal(torsoN, mats.label, 1.14, 0.43, 0.79 * tw, 1.92 * th, 1.115 * td, 0.13, -0.15);
  decal(torsoN, DECAL.insignia, 0.62, 0.62, -0.79 * tw, 1.86 * th, 1.115 * td, 0.13, 0.15);
  taperedBox(torsoN, "keel", 0.54, 1.66 * th, 0.34, [0.88, 1], [0.7, 1], 0, 1.52 * th, 1.02 * td, MECH.gunmetal, 0.13);
  dbox(torsoN, "keelStripe", 0.16, 1.44 * th, 0.08, 0, 1.52 * th, 1.22 * td, mats.accent, 0.13);
  /* REFLEKTORY — podľa veľkosti mecha, dve úlohy:
     go  = lampy na trupe svietia kam mech IDE (smer nôh, nie veže):
           široký kužeľ, slabšie. Locust 1, Jenner 2,
           BattleMaster 4 rozvejarované do prednej pologule.
     aim = lampy po stranách hlavy svietia kam sa MIERI (veža +
           sklon mieridla celý): úzky kužeľ, silnejšie. Locust 1
           vedľa hlavy (nie v strede pred kokpitom), ostatní 2.
     track = lampy stále sledujú cieľ (kardan nezávislý od veže).
           Wolverine má namiesto aim jednu otočnú track lampu na
           ľavom ramene, oproti zbraňovému podu.
     Každá lampa je skutočný komponent: puzdro + šošovka +
     ochranný rám, vlastné hp, dá sa rozstrieľať
     (metadata.lampIndex) a vtedy zhasne len ona. Rig je
     kardanový: stabilizeLamps drží go v smere nôh aj pri
     otočenej veži a aim v smere mieridla. */
  var lampLayout = def.lights || { hp: 14, go: 2, aim: 2 };
  var beamMeshes = [], lampObjs = [];
  (function buildLamps() {
    BUILD_BARE = false; /* lampy sú herné súčiastky, má ich aj mech s modelom */
    var specs = [];
    var goN = lampLayout.go != null ? lampLayout.go : 2,
        aimN = lampLayout.aim != null ? lampLayout.aim : 2,
        trackN = lampLayout.track || 0;
    var goAngle = lampLayout.goAngle || 0.85;
    for (var gi = 0; gi < goN; gi++) {
      var gt = goN === 1 ? 0 : gi / (goN - 1) * 2 - 1; /* -1..1 */
      specs.push({ role: "go", x: gt * (goN >= 4 ? 0.95 : goN === 3 ? 0.78 : 0.62) * tw,
        y: 2.02 * th, z: 1.10 * td, r: 0.27, yawOff: gt * (lampLayout.goFan || (goN === 3 ? 0.38 : 0.22)),
        tilt: lampLayout.goTilt != null ? lampLayout.goTilt : 0.055, aimFollow: 0, beamLen: 74, beamDia: goAngle / 0.85 * 30, angle: goAngle, range: 125 });
    }
    for (var ai = 0; ai < aimN; ai++) {
      /* Jediná aim lampa (Locust) patrí vedľa hlavy, nie do stredu:
         v strede bola puzdrom aj žiarou presne pred očami pilota
         a v kokpite zakryla celý výhľad. */
      var at = aimN === 1 ? 1 : ai === 0 ? -1 : 1;
      specs.push({ role: "aim", x: at * (aimN === 1 ? 0.78 : 0.85) * tw,
        y: (aimN === 1 ? 3.22 : 2.95) * th,
        z: (aimN === 1 ? 0.80 : 0.88) * td, r: 0.23, yawOff: 0,
        tilt: lampLayout.aimTilt || 0, aimFollow: 1, beamLen: 150, beamDia: 15, angle: 0.42, range: 225 });
    }
    /* track lampa stále pozerá na cieľ (kardan nezávislý od veže),
       kým jej nebráni vlastný mech: trackTo v mech-defs.js */
    for (var ti = 0; ti < trackN; ti++)
      specs.push({ role: "track", x: -1.2 * tw, y: 3.3 * th, z: 0.23 * td,
        r: 0.25, yawOff: 0, tilt: 0, aimFollow: 1, bracketH: 0.85,
        beamLen: 165, beamDia: 17, angle: 0.5, range: 245 });
    /* lampa z modelu: na trupe alebo panve (podľa súboru) sedí len sklo,
       natáča sa iba kužeľ svetla. Kryt je súčasťou modelu, v kokpite sa
       preto nič neskrýva. Track lampa sa otáča celá aj s puzdrom. */
    function modelLamp(li, parts, at, turns) {
      var seat = model.on["lamp_" + li] === "pelvis" ? pelvisN : torsoN;
      var rig = node(seat, "lampRig", at.x, at.y, at.z);
      var lens = parts.find(function (p) { return p.num === "12"; }) || parts[0];
      var lensMat = cloneMatShared(lens.mesh.material, "lampLens" + def.id + li);
      hangModelParts(parts, turns ? rig : node(seat, "lampSeat", at.x, at.y, at.z), mats, baseMats)
        .forEach(function (m, i) {
          if (parts[i] === lens) m.material = lensMat;
          m.metadata.lampIndex = li;
        });
      var box = lens.mesh.getBoundingInfo().boundingBox;
      return { rig: rig, lensMat: lensMat, body: [],
        lensOff: lensMat.albedoColor.clone(),
        r: box.extendSize.x / 0.925, front: turns ? box.maximum.z : 0.24 };
    }
    function blockLamp(li, spec) {
      var lx = spec.x, ly = spec.y, lz = spec.z, r = spec.r;
      /* držiak: go na platni hrude, aim na stĺpiku vedľa hlavy */
      var bracketH = spec.bracketH != null ? spec.bracketH
        : spec.role === "aim" ? 0.62 : r * 1.7;
      var bracket = box(torsoN, "lampBracket", r * 1.7, bracketH, 0.30,
        lx, ly - (spec.role === "go" ? 0 : bracketH / 2 - 0.01),
        lz - 0.30, metal.gunmetal);
      bracket.metadata.lampIndex = li;
      var rig = node(torsoN, "lampRig", lx, ly, lz);
      var housing = cyl(rig, "lampHouse", 0.40, r * 2.15, r * 2.55,
        0, 0, -0.06, metal.gunmetal, Math.PI / 2, 0, 0, 18);
      housing.metadata.lampIndex = li;
      var lensMat = emissive("lampLens" + def.id + li, "#ffb340", 0.95);
      var lens = cyl(rig, "lampLens", 0.09, r * 1.85, r * 1.85,
        0, 0, 0.15, lensMat, Math.PI / 2, 0, 0, 18);
      lens.metadata.lampIndex = li;
      /* ochranný rám pred šošovkou: obruč + dve priečky.
         Držiak patrí k telu lampy tiež — v kokpite sa skrýva
         spolu s ním (setBeams), inak by stĺpik pri hlave zostal
         trčať do výhľadu aj bez puzdra. */
      var bodyMeshes = [bracket, housing, lens,
        ring(rig, r * 2.05, 0.055, 0, 0, 0.22, metal.steel),
        dbox(rig, "lampGuardV", 0.05, r * 2.0, 0.05, 0, 0, 0.23, metal.steel),
        dbox(rig, "lampGuardH", r * 2.0, 0.05, 0.05, 0, 0, 0.23, metal.steel),
        dcyl(rig, "lampPivot", r * 2.7, 0.13, 0.13, 0, 0, -0.10,
          metal.steel, 0, 0, Math.PI / 2, 10)
      ].filter(Boolean);
      return { rig: rig, lensMat: lensMat, body: bodyMeshes, r: r };
    }
    specs.forEach(function (spec, li) {
      var own = model && model.parts["lamp_" + li];
      var lamp = own ? modelLamp(li, own, model.at["lamp_" + li], spec.role === "track") : blockLamp(li, spec);
      var rig = lamp.rig, r = lamp.r;
      var beamLen = spec.beamLen / def.scale;
      var beam = beamCone(rig, beamLen, r * 1.7, spec.beamDia / def.scale, 0, 0, lamp.front || 0.24,
        spec.role === "go" ? beamGoMat : beamMat);
      beamMeshes.push(beam);
      var glowBall = null; /* sklo z modelu svieti samo, guľa žiary by ho zakryla */
      if (!own) {
        glowBall = B.MeshBuilder.CreateSphere("lampGlow",
          { diameter: r * 2.6, segments: 10 }, scene);
        glowBall.position.set(0, 0, 0.30);
        glowBall.material = lampGlowMat; glowBall.parent = rig;
        glowBall.isPickable = false; glowBall.receiveShadows = false;
        glowBall.metadata = { shootable: false, beam: true };
        glowBall.setEnabled(false);
        beamMeshes.push(glowBall);
      }
      var lampHp = spec.role === "go" && lampLayout.goHp || lampLayout.hp;
      lampObjs.push({ idx: li, x: rig.position.x, hp: lampHp, max: lampHp,
        alive: true, rig: rig, hips: rig.parent === pelvisN, lensMat: lamp.lensMat, lensOff: lamp.lensOff, body: lamp.body,
        beam: beam, glow: glowBall, brokenTilt: 0, brokenRoll: 0,
        role: spec.role, yawOff: spec.yawOff, tilt: spec.tilt,
        aimFollow: spec.aimFollow, angle: spec.angle, range: spec.range });
    });
    BUILD_BARE = !!model;
  })();
  dbox(torsoN, "chestHazard", 1.7 * tw, 0.16, 0.07, 0, 0.78 * th, 0.92 * td, MECH.hazard, 0.13);
  /* batoh: reaktor, nádrže, výfuky — veľkosť podľa triedy */
  var pk = B_.pack;
  taperedBox(torsoN, "backpack", 2.06 * tw * pk, 1.88 * th, 0.8 * pk, [0.86, 0.92], [0.96, 1], 0, 1.64 * th, -1.14 * td, mats.armorDark);
  taperedBox(torsoN, "backPanel", 1.6 * tw * pk, 1.4 * th, 0.18, [0.92, 1], [0.98, 1], 0, 1.6 * th, -(1.14 * td + 0.46 * pk), mats.armor, -0.05);
  ventSlats(torsoN, 1.15 * tw * pk, 4, 0, 1.1 * th, -(1.14 * td + 0.58 * pk), 0.19, MECH.gunmetal);
  decal(torsoN, DECAL.warning, 0.46, 0.46, 0, 2.04 * th, -(1.14 * td + 0.58 * pk), -0.05, Math.PI);
  var tankSides = B_.tanks === 2 ? [-1, 1] : B_.tanks === 1 ? [1] : [];
  if (!model) tankSides.forEach(function (side) {
    cyl(torsoN, "tank", 1.52 * th, 0.54, 0.54, side * 0.66 * tw, 1.52 * th, -(1.14 * td + 0.72 * pk), mats.armorDark);
    var capT = B.MeshBuilder.CreateSphere("tankCap", { diameter: 0.54, segments: 14 }, scene);
    capT.position.set(side * 0.66 * tw, 1.52 * th + 0.76 * th, -(1.14 * td + 0.72 * pk)); capT.scaling.y = 0.55;
    capT.material = mats.armorDark; capT.parent = torsoN; reg(capT, true, true, false);
    ring(torsoN, 0.56, 0.05, side * 0.66 * tw, 1.95 * th, -(1.14 * td + 0.72 * pk), mats.accent, Math.PI / 2);
    ring(torsoN, 0.56, 0.05, side * 0.66 * tw, 1.1 * th, -(1.14 * td + 0.72 * pk), MECH.gunmetal, Math.PI / 2);
  });
  [-1, 1].forEach(function (side) {
    cyl(torsoN, "stack", 1.05 * pk, 0.32, 0.4, side * 1.08 * tw, (2.3 + 0.52 * pk) * th, -1.14 * td, MECH.gunmetal);
    ring(torsoN, 0.4, 0.05, side * 1.08 * tw, (2.3 + 0.82 * pk) * th, -1.14 * td, MECH.steel, Math.PI / 2);
    dcyl(torsoN, "stackHeat", 0.07, 0.26, 0.26, side * 1.08 * tw, (2.3 + 1.06 * pk) * th, -1.14 * td, MECH.heat);
    cable(torsoN, [[side * 0.66 * tw, 2.3 * th, -(1.14 * td + 0.66 * pk)], [side * 0.95 * tw, 2.62 * th, -1.5 * td], [side * 1.08 * tw, 2.5 * th, -1.2 * td]], 0.055);
  });
  var antenna = node(torsoN, "antenna", -1.28 * tw, 2.42 * th, -0.92 * td);
  dcyl(antenna, "antennaBase", 0.3, 0.16, 0.22, 0, 0.1, 0, MECH.gunmetal);
  dcyl(antenna, "antennaWhip", B_.antenna, 0.016, 0.045, 0, 0.2 + B_.antenna / 2, 0, MECH.gunmetal);

  /* hlava podľa triedy: senzor / štandard / veliteľská */
  BUILD_CTX = { part: "head" };
  cyl(torsoN, "collar", 0.36, 1.18 * tw, 1.34 * tw, 0, 2.62 * th, 0.1, MECH.gunmetal);
  taperedBox(torsoN, "collarPlate", 1.5 * tw, 0.42, 0.24, [0.9, 1], [1, 1], 0, 2.52 * th, 0.78 * td, mats.armorDark, 0.34);
  var fixedCab = !!(model && model.cfg.top);
  var headAt = model && model.at.head || new B.Vector3(0, 3.12 * th, 0.18);
  var head = node(torsoN, "head", headAt.x, headAt.y, headAt.z);
  dcyl(head, "neck", 0.34, 0.62, 0.72, 0, -0.48, 0, MECH.gunmetal);
  if (B_.head === "sensor") {
    taperedBox(head, "headBox", 0.78, 0.62, 1.05, [0.82, 0.88], [0.95, 1], 0, 0, 0, mats.armor);
    taperedBox(head, "brow", 0.84, 0.2, 0.3, [0.94, 0.9], [1, 1], 0, 0.3, 0.44, mats.armorDark, 0.3);
    box(head, "glass", 0.6, 0.26, 0.1, 0, 0.06, 0.54, mats.glass, 0.18);
    dcyl(head, "sensorEye", 0.08, 0.3, 0.3, 0, 0.06, 0.62, MAT.lampRed, Math.PI / 2);
    ring(head, 0.34, 0.04, 0, 0.06, 0.62, MECH.steel);
    taperedBox(head, "chin", 0.6, 0.3, 0.5, [0.95, 1], [0.78, 0.85], 0, -0.36, 0.28, MECH.gunmetal, 0.32);
    dbox(head, "sensorFin", 0.06, 0.55, 0.6, 0.3, 0.55, -0.25, MECH.gunmetal, -0.2);
    dbox(head, "finLamp", 0.08, 0.08, 0.08, 0.3, 0.84, -0.32, MAT.glass);
    dbox(head, "headStripe", 0.24, 0.08, 0.95, 0, 0.36, -0.02, mats.accent, 0.06);
    [-1, 1].forEach(function (side) {
      cyl(head, "ear", 0.18, 0.34, 0.34, side * 0.46, 0, -0.1, MECH.gunmetal, 0, 0, Math.PI / 2);
      ring(head, 0.35, 0.04, side * 0.55, 0, -0.1, mats.accent, 0, Math.PI / 2);
    });
    decal(head, mats.number, 0.36, 0.36, -0.47, -0.08, 0.12, 0, -Math.PI / 2);
  } else if (B_.head === "command") {
    taperedBox(head, "headBox", 1.45, 0.85, 1.3, [0.88, 0.92], [0.97, 1], 0, 0, 0, mats.armor);
    taperedBox(head, "brow", 1.55, 0.34, 0.4, [0.94, 0.9], [1, 1], 0, 0.4, 0.55, mats.armorDark, 0.3);
    box(head, "glass", 1.15, 0.2, 0.1, 0, 0.14, 0.66, mats.glass, 0.16);
    dbox(head, "visorTop", 1.25, 0.1, 0.14, 0, 0.28, 0.68, MECH.gunmetal, 0.16);
    dbox(head, "visorBot", 1.25, 0.1, 0.14, 0, 0.0, 0.7, MECH.gunmetal, 0.16);
    [-0.38, 0, 0.38].forEach(function (vx) { dbox(head, "visorBar", 0.07, 0.2, 0.1, vx, 0.14, 0.7, MECH.gunmetal, 0.16); });
    dcyl(head, "sensorEye", 0.07, 0.15, 0.15, 0, 0.14, 0.74, MAT.lampRed, Math.PI / 2);
    taperedBox(head, "chin", 1.1, 0.42, 0.62, [0.95, 1], [0.78, 0.85], 0, -0.46, 0.36, MECH.gunmetal, 0.32);
    ventSlats(head, 0.7, 3, 0, -0.58, 0.6, 0.13, MECH.steel);
    dbox(head, "crest", 0.14, 0.34, 1.05, 0, 0.58, -0.08, mats.accent, 0.05);
    [-1, 1].forEach(function (side) {
      taperedBox(head, "cheek", 0.26, 0.7, 1.0, [1, 0.92], [1, 0.85], side * 0.78, -0.08, 0.1, mats.armorDark, 0, side * 0.1, side * 0.06);
      cyl(head, "ear", 0.24, 0.5, 0.5, side * 0.88, 0.02, -0.1, MECH.gunmetal, 0, 0, Math.PI / 2);
      ring(head, 0.51, 0.05, side * 1.0, 0.02, -0.1, mats.accent, 0, Math.PI / 2);
      bolt(head, side * 1.02, 0.02, -0.1, "x");
      dbox(head, "headLamp", 0.08, 0.1, 0.22, side * 0.8, 0.36, 0.52, MAT.glass, 0.2);
    });
    decal(head, mats.number, 0.44, 0.44, -0.93, -0.1, 0.14, 0, -Math.PI / 2);
  } else {
    taperedBox(head, "headBox", 1.14, 0.8, 1.24, [0.86, 0.9], [0.95, 1], 0, 0, 0, mats.armor);
    taperedBox(head, "brow", 1.2, 0.26, 0.34, [0.94, 0.9], [1, 1], 0, 0.36, 0.52, mats.armorDark, 0.28);
    dbox(head, "headStripe", 0.34, 0.09, 1.1, 0, 0.44, -0.02, mats.accent, 0.06);
    box(head, "glass", 0.94, 0.36, 0.1, 0, 0.1, 0.62, mats.glass, 0.18);
    dbox(head, "visorTop", 1.0, 0.09, 0.12, 0, 0.31, 0.64, MECH.gunmetal, 0.18);
    dbox(head, "visorBot", 1.0, 0.09, 0.12, 0, -0.11, 0.66, MECH.gunmetal, 0.18);
    dbox(head, "visorMid", 0.07, 0.36, 0.1, 0, 0.1, 0.66, MECH.gunmetal, 0.18);
    dcyl(head, "sensorEye", 0.07, 0.17, 0.17, 0, 0.1, 0.7, MAT.lampRed, Math.PI / 2);
    ring(head, 0.2, 0.035, 0, 0.1, 0.7, MECH.steel);
    taperedBox(head, "chin", 0.86, 0.38, 0.58, [0.95, 1], [0.78, 0.85], 0, -0.44, 0.34, MECH.gunmetal, 0.32);
    ventSlats(head, 0.52, 3, 0, -0.56, 0.56, 0.13, MECH.steel);
    [-1, 1].forEach(function (side) {
      taperedBox(head, "cheek", 0.2, 0.62, 0.92, [1, 0.92], [1, 0.85], side * 0.6, -0.08, 0.1, mats.armorDark, 0, side * 0.1, side * 0.06);
      cyl(head, "ear", 0.22, 0.44, 0.44, side * 0.68, 0.02, -0.08, MECH.gunmetal, 0, 0, Math.PI / 2);
      ring(head, 0.45, 0.045, side * 0.79, 0.02, -0.08, mats.accent, 0, Math.PI / 2);
      bolt(head, side * 0.81, 0.02, -0.08, "x");
      dbox(head, "headLamp", 0.07, 0.09, 0.2, side * 0.62, 0.34, 0.5, MAT.glass, 0.2);
    });
    dbox(head, "sensorFin", 0.07, 0.42, 0.5, 0.42, 0.62, -0.28, MECH.gunmetal, -0.18);
    dbox(head, "finLamp", 0.09, 0.09, 0.09, 0.42, 0.84, -0.34, MAT.glass);
    decal(head, mats.number, 0.4, 0.4, -0.715, -0.1, 0.14, 0, -Math.PI / 2);
  }
  if (!model) head.scaling.set(0.9, 0.92, 0.95);

  /* ramená a montážne body */
  var shoulderX = 1.58 * tw + 0.3;
  function buildArm(side) {
    BUILD_CTX = { part: side < 0 ? "armL" : "armR" };
    var sh = node(torsoN, "shoulder", side * shoulderX, 2.05 * th, 0);
    var sp = B_.shoulder;
    cyl(sh, "shJoint", 0.74, 0.94 * sp, 0.94 * sp, 0, 0, 0, MECH.gunmetal, 0, 0, Math.PI / 2);
    dcyl(sh, "shCap", 0.16, 0.6 * sp, 0.6 * sp, side * 0.43, 0, 0, MECH.steel, 0, 0, Math.PI / 2);
    bolt(sh, side * 0.53, 0, 0, "x");
    ring(sh, 0.96 * sp, 0.07, side * 0.32, 0, 0, mats.accent, 0, Math.PI / 2);
    taperedBox(sh, "shPad", 1.2 * sp, 0.98 * sp, 1.58 * td, [0.78, 0.88], [1.02, 1], side * 0.24, 0.5 * sp, 0, mats.armor, 0, 0, side * -0.1);
    taperedBox(sh, "shPadTop", 1.02 * sp, 0.3, 1.34 * td, [0.82, 0.88], [1, 1], side * 0.28, 1.02 * sp, 0, mats.armorDark, 0, 0, side * -0.1);
    dbox(sh, "shStripe", 1.06 * sp, 0.16, 0.14, side * 0.24, 0.72 * sp, 0.82 * td, mats.accent, 0.12, 0, side * -0.1);
    taperedBox(sh, "shFront", 0.98 * sp, 0.8 * sp, 0.2, [0.92, 1], [0.8, 1], side * 0.24, 0.34 * sp, 0.84 * td, mats.armorDark, 0.14, 0, side * -0.1);
    plateBolts(sh, 0.7 * sp, 0.52 * sp, side * 0.24, 0.34 * sp, 0.96 * td);
    bolt(sh, side * (0.24 + 0.64 * sp), 0.82 * sp, 0.5 * td, "x"); bolt(sh, side * (0.24 + 0.64 * sp), 0.82 * sp, -0.5 * td, "x");
    bolt(sh, side * (0.24 + 0.66 * sp), 0.2 * sp, 0.56 * td, "x"); bolt(sh, side * (0.24 + 0.66 * sp), 0.2 * sp, -0.56 * td, "x");
    if (side < 0) decal(sh, mats.number, 0.78, 0.78, -(0.24 + 0.645 * sp), 0.52 * sp, 0, 0, -Math.PI / 2);
    else decal(sh, DECAL.insignia, 0.72, 0.72, 0.24 + 0.645 * sp, 0.52 * sp, 0, 0, Math.PI / 2);
    var elbow;
    if (B_.arms) {
      taperedBox(sh, "upperArm", 0.7 * lt, 1.32 * B_.armLen, 0.86, [0.96, 0.98], [0.78, 0.84], side * 0.14, -0.84 * B_.armLen, 0, mats.armorDark);
      taperedBox(sh, "upperPlate", 0.6 * lt, 1.05 * B_.armLen, 0.18, [0.95, 1], [0.8, 1], side * 0.14, -0.82 * B_.armLen, 0.48, mats.armor, 0.05);
      plateBolts(sh, 0.4 * lt, 0.8 * B_.armLen, side * 0.14, -0.82 * B_.armLen, 0.59);
      dbox(sh, "upperStripe", 0.1, 0.9 * B_.armLen, 0.6, side * (0.14 + 0.38 * lt), -0.84 * B_.armLen, 0, mats.accent);
      cable(sh, [[side * 0.3, -0.2, -0.5], [side * 0.42, -0.85 * B_.armLen, -0.62], [side * 0.3, -1.42 * B_.armLen, -0.45]], 0.07);
      elbow = node(sh, "elbow", side * 0.14, -1.54 * B_.armLen, 0);
      cyl(elbow, "elJoint", 0.6, 0.64, 0.64, 0, 0, 0, MECH.steel, 0, 0, Math.PI / 2);
      dcyl(elbow, "elCap", 0.13, 0.42, 0.42, side * 0.35, 0, 0, MECH.gunmetal, 0, 0, Math.PI / 2);
      bolt(elbow, side * 0.43, 0, 0, "x");
    } else {
      /* bez rúk: zbraň sedí v boku trupu, rameno je len kryt kĺbu */
      taperedBox(sh, "sidePodMount", 0.5, 0.8, 1.1, [0.9, 0.9], [1, 1], side * 0.1, -0.55, 0.1, mats.armorDark);
      elbow = node(sh, "elbow", side * 0.1, -0.55, 0.35);
    }
    sh.rotation.x = -0.24 - B_.hunch;
    sh.rotation.z = side < 0 ? 0.05 : -0.05;
    return { shoulder: sh, elbow: elbow, baseShoulderX: -0.24 - B_.hunch };
  }
  var armL_ = buildArm(-1), armR_ = buildArm(1);
  BUILD_BARE = false;

  var pod = model && model.cfg.pods || [1.3 * tw, 2.78 * th, -0.15];
  var mountNodes = {
    armL: { node: armL_.elbow, side: -1, part: "armL" },
    armR: { node: armR_.elbow, side: 1, part: "armR" },
    shoulderL: { node: node(torsoN, "mountShoulderL", -pod[0], pod[1], pod[2]), side: -1, part: "armL" },
    shoulderR: { node: node(torsoN, "mountShoulderR", pod[0], pod[1], pod[2]), side: 1, part: "armR" },
    torsoL: { node: armL_.elbow, side: -1, part: "torso" },
    torsoR: { node: armR_.elbow, side: 1, part: "torso" }
  };
  var loadout = loadoutOverride || def.loadout || {};
  var builtByMount = {};
  def.mounts.forEach(function (m) {
    var weapon = loadout[m.id];
    if (!weapon) return;
    var mn = mountNodes[m.id];
    if (!mn) return;
    BUILD_CTX = { part: mn.part, mount: m.id, weapon: weapon };
    var built = buildWeapon(weapon, mn.node, mn.side, mats, m.kind === "shoulder", metal, baseMats);
    builtByMount[m.id] = { weapon: weapon, muzzle: built.muzzle, flash: built.flash,
      elbow: mn.node, side: mn.side, mount: m.id, part: mn.part, node: built.node,
      label: m.label, kind: m.kind };
  });
  /* všetky osadené zbrane v poradí mountov — hráč z nich strieľa
     ľavou/pravou stranou, na stojacom mechovi každá zvlášť vybuchuje */
  var weapons = def.mounts.map(function (m) { return builtByMount[m.id]; })
    .filter(function (w) { return !!w; });
  /* primárna zbraň: predvolená z definície, inak prvá priama v loadoute */
  var primary = null, primaryWeapon = null;
  var mountOrder = ["armR", "armL", "torsoR", "torsoL", "shoulderR", "shoulderL"];
  mountOrder.forEach(function (id) {
    if (!primary && builtByMount[id] && builtByMount[id].weapon === def.primary) {
      primary = builtByMount[id]; primaryWeapon = def.primary;
    }
  });
  if (!primary) mountOrder.forEach(function (id) {
    var b = builtByMount[id];
    if (!primary && b && ["laser", "ppc", "ac10", "mg"].indexOf(b.weapon) >= 0) {
      primary = b; primaryWeapon = b.weapon;
    }
  });
  BUILD_CTX = null;
  var refs = {
    def: def, root: root, pelvis: pelvisN, torso: torsoN, head: head, antenna: antenna,
    legL: legL_, legR: legR_, armL: armL_, armR: armR_, mats: mats, baseMats: baseMats,
    beams: beamMeshes, lamps: lampObjs, lampLayout: lampLayout,
    muzzle: primary ? primary.muzzle : armL_.elbow,
    flashNode: primary ? primary.flash : null,
    elbowPrimary: primary ? primary.elbow : armL_.elbow,
    primarySide: primary ? primary.side : -1, primaryWeapon: primaryWeapon,
    weapons: weapons, builtByMount: builtByMount,
    headY: pelvisY + waistY + headAt.y, pelvisY: pelvisY,
    /* vrch mecha pre pás zdravia a zásahy; fixedCab = kabína v trupe */
    topY: pelvisY + waistY + (fixedCab ? model.cfg.top : headAt.y + 0.55), fixedCab: fixedCab,
    thighLen: thighLen, shinLen: shinLen, hipX: hipX, footLen: pose ? pose.foot : B_.foot,
    kneeDir: baseKnee < 0 ? -1 : 1, /* 1 = koleno dopredu, -1 = dozadu (vtáčia noha) */
    motion: B_.motion || null,
    /* čupnutie: bedrá klesnú na polovicu dĺžky nohy */
    crouchDrop: pelvisY - 0.47 - 0.5 * (thighLen + shinLen),
    baseHip: baseHip, baseKnee: baseKnee, hunch: B_.hunch,
    /* svetová dĺžka nohy a strop kadencie (krokov/s) podľa tonáže:
       z nich sa počíta fáza kroku, aby nohy nešmýkali a nekrokali ako sliepka */
    gaitL: (thighLen + shinLen) * def.scale,
    cadenceCap: def.tons <= 35 ? 2.8 : def.tons <= 55 ? 2.3 : 1.9
  };
  if (model) {
    if (model.cfg.antenna) antenna.position.fromArray(model.cfg.antenna);
    Object.keys(MODEL_PIVOTS).forEach(function (name) {
      BUILD_CTX = { part: MODEL_PART[name] || "torso" };
      hangModelParts(model.parts[name], MODEL_PIVOTS[name](refs), mats, baseMats);
    });
    BUILD_CTX = null;
  }
  return refs;
}

/* ---------- hráčov mech (Babylon model z laboratória) ----------
   Stav hry drží G (ostrá verzia); mech je len animačný stav modelu:
   fáza kroku, spätný ráz, zbrane s ústami a zábleskami. */

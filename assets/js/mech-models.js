/* ============================================================
   STEEL LEGION '89 — js/mech-models.js
   Hotové 3D modely mechov a zbraní (glTF, assets/models/).
   Stromy sú v tree-models.js. Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).

   mechs/<id mecha>.glb    podvozok bez zbraní
   mechs/textures/         spoločné textúry všetkých mechov
   weapons/<id zbrane>.glb zbraň; visí na hociktorom mechovi
   weapons/textures/       spoločné textúry všetkých zbraní

   Model dáva len TVAR a materiály. Kĺby, chôdzu, veže, lampy,
   zásahy aj poškodenie robí ďalej buildMech(): postaví svoje uzly
   a namiesto kociek do nich zavesí diely modelu. Každý súbor je
   samostatný: čo model nemá (alebo sa nenačíta, napr. pri otvorení
   cez file://), postaví sa po starom z kociek.

   Nový model: pridať súbor a jeho id do MODEL_MECHS alebo
   MODEL_WEAPONS. Porovnanie so starým vzhľadom: index.html?stary

   V assets/models sú súbory zbalené (.glb.gz, .webp), viď loading.js.

   Čo musí .glb spĺňať:
   - neutrálny postoj, bez animácií a mierky (mierku mecha aj
     zväčšenie plecnej zbrane robí hra),
   - mech: uzly kĺbov majú extras.gamePivot podľa MODEL_PIVOTS,
     stred uzla = os otáčania; anténu mať nemusí, mech bez rúk
     (build.arms: false) ani lakte,
   - poloha hlavy, dĺžka stehna a holene a výška trupu nad panvou sa
     berú z modelu, kamera pilota ide s hlavou,
   - lampy: uzly lamp_0, lamp_1…, stred uzla = stred skla, najprv
     lampy na cestu (pod panvou, idú s nohami), potom mieriace (pod
     trupom), nakoniec sledujúce (track, pod trupom); počty: lights
     v mech-defs.js. V uzle je len sklo s vlastným materiálom (12),
     kryt patrí k panve či trupu. Výnimka je track lampa: v uzle má aj
     celé otočné puzdro, stred uzla = os otáčania. Bez nich postaví hra
     lampy z valcov,
   - zbraň: koreň má extras.gamePivot weapon_<id> a stred v mieste
     úchytu, uzol muzzle_<id> je ústie; tvar musí sedieť vľavo aj
     vpravo,
   - meno materiálu začína dvoma znakmi: mechy 01 až 12, zbrane W0
     až W9 (úlohy sú v MODEL_MATS a MODEL_FLAT). Rovnaké celé meno
     = rovnaký materiál vo všetkých súboroch (v pamäti je raz), iná
     farba preto potrebuje iné meno.
   ============================================================ */
"use strict";
var MODEL_DIR = "assets/models/";
/* rovnaké ?v= ako tento skript, aby po výmene modelu neostal starý v pamäti prehliadača */
var MODEL_VER = (/\?.*/.exec((document.currentScript || {}).src || "") || [""])[0];
/* antenna: miesto antény, ktorú na model dáva hra.
   pose: postoj nôh, ak je iný než v build: uhol bedra a kolena v rad
   (záporné koleno = ohýba sa dozadu ako u vtáka), foot = špička / 1,3.
   vents: pravý výduch v trupe a smer, kam fúka paru (ľavý je zrkadlovo).
   steamTop: v kabíne syčí para zo stropu dole, nie spod dosky.
   pods: úchyt zbrane na pravom pleci v trupe (ľavý je zrkadlovo).
   top: kabína je zapustená v trupe a mech končí až nad ňou, v tejto výške
   trupu. Hlava je potom pre zásahy len kabína sama a nesklápa sa */
var MODEL_MECHS = {
  wolverine: { antenna: [-0.84, 2.43, -0.70], vents: [0.43, 1.65, -1.65, 0, 0.1, -1] },
  locust: { vents: [0.5, 2.36, -1.95, 0.1, 0.25, -1],
    pose: { hip: 0.557, knee: -1.168, foot: 0.89 } },
  jenner: { antenna: [-0.25, 2.76, -0.48], vents: [0.92, 1.5, -0.75, 0.8, 0.15, -0.6] },
  battlemaster: { antenna: [-0.29, 3.04, -0.48], vents: [0.82, 1.5, -1.65, 0.1, 0.1, -1], steamTop: true },
  catapult: { antenna: [0, 2.86, -0.78], vents: [0.7, 1.5, -1.55, 0.1, 0.1, -1], steamTop: true, pods: [0.796, 3.836, -0.15], top: 4.5,
    pose: { hip: 0.454, knee: -1.012, foot: 0.815 } }
};
var MODEL_WEAPONS = ["ac10", "laser", "srm", "lrm", "ppc", "mg"];
/* uzol v .glb -> uzol v refs, ktorý vracia buildMech */
var MODEL_PIVOTS = {
  pelvis: function (r) { return r.pelvis; }, torso: function (r) { return r.torso; },
  head: function (r) { return r.head; }, antenna: function (r) { return r.antenna; },
  hip_L: function (r) { return r.legL.hip; }, hip_R: function (r) { return r.legR.hip; },
  knee_L: function (r) { return r.legL.knee; }, knee_R: function (r) { return r.legR.knee; },
  foot_L: function (r) { return r.legL.foot; }, foot_R: function (r) { return r.legR.foot; },
  shoulder_L: function (r) { return r.armL.shoulder; }, shoulder_R: function (r) { return r.armR.shoulder; },
  elbow_L: function (r) { return r.armL.elbow; }, elbow_R: function (r) { return r.armR.elbow; }
};
/* zásahová časť kĺbu; čo tu nie je, patrí trupu */
var MODEL_PART = { head: "head", hip_L: "legL", knee_L: "legL", foot_L: "legL",
  hip_R: "legR", knee_R: "legR", foot_R: "legR",
  shoulder_L: "armL", elbow_L: "armL", shoulder_R: "armR", elbow_R: "armR" };
/* začiatok mena materiálu -> úloha v refs.mats (každý mech má vlastný klon
   kvôli stmavnutiu a priehľadnosti); ostatné materiály sú spoločné. Farba
   sa tým nemení: zbraň má na každom mechovi svoju, zo súboru. */
var MODEL_MATS = { "01": "armor", "02": "armorDark", "04": "accent", "07": "glass",
  "W1": "armor", "W3": "armorDark", "W4": "accent" };
var MODEL_FLAT = { "08": 1, "09": 1, "11": 1, "W7": 1 }; /* kontrolky a nápisy: bez tieňa a zásahov */
var BUILD_BARE = false; /* buildMech stavia len uzly, tvar dodá model */
var mechModels = {};   /* id mecha -> { cfg, parts: {pivot: [diel]}, mats, metal } */
var weaponModels = {}; /* id zbrane -> { parts: [diel], muzzle } */
var modelMats = {};    /* celé meno materiálu -> spoločný materiál */
var modelLens = null;  /* šošovka lasera (W8): { mat, glow }, žeravie s teplom (sim.js) */

/* Kov bez okolia nemá čo odrážať a vyjde čierny. Zvyšok hry mapu okolia
   nemá, modely preto dostanú vlastnú: obloha, svetlý obzor, tmavá zem.
   Jas cez deň a noc riadi scene.environmentIntensity (sim.js). */
var modelEnvTex = null;
function modelEnv() {
  if (modelEnvTex) return modelEnvTex;
  var c = document.createElement("canvas"); c.width = 512; c.height = 256;
  var x = c.getContext("2d"), g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#8fb0cc"); g.addColorStop(0.40, "#c3d2dc");
  g.addColorStop(0.49, "#e6ebea"); g.addColorStop(0.53, "#7f8872"); g.addColorStop(1, "#3c4232");
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  modelEnvTex = new B.EquiRectangularCubeTexture(c.toDataURL(), scene, 128, false, true);
  return modelEnvTex;
}

/* Vyberie z .glb diely podľa kĺbov. glTF je pravotočivé (x doprava voči
   kamere, hra má x naopak), preto sa vrcholy raz prepočítajú do súradníc
   hry a ďalej je to obyčajný Babylon mesh bez prevodného koreňa.
   Vráti { parts: {pivot: [diel]}, at: {pivot: poloha voči rodičovi},
   on: {pivot: rodič},
   mats: {číslo: materiál}, muzzle }. */
function takeModelParts(container) {
  var out = { parts: {}, at: {}, on: {}, mats: {}, muzzle: null };
  function pivotOf(n) { return n.metadata && n.metadata.gltf && n.metadata.gltf.extras && n.metadata.gltf.extras.gamePivot; }
  function toGameFrom(n, pivot) {
    return n.computeWorldMatrix(true)
      .multiply(B.Matrix.Invert(pivot.computeWorldMatrix(true)))
      .multiply(B.Matrix.Scaling(-1, 1, 1));
  }
  container.addAllToScene();
  container.meshes.slice().forEach(function (mesh) {
    if (!mesh.getTotalVertices()) return;
    var pv = mesh, name = null;
    while (pv && !name) {
      name = pivotOf(pv);
      if (!name) pv = pv.parent;
    }
    if (!name) return;
    var toGame = toGameFrom(mesh, pv);
    var vd = new B.VertexData(), v = new B.Vector3(), i;
    var pos = mesh.getVerticesData("position"), nrm = mesh.getVerticesData("normal");
    for (i = 0; i < pos.length; i += 3) {
      B.Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], toGame, v);
      pos[i] = v.x; pos[i + 1] = v.y; pos[i + 2] = v.z;
      B.Vector3.TransformNormalFromFloatsToRef(nrm[i], nrm[i + 1], nrm[i + 2], toGame, v);
      v.normalize(); nrm[i] = v.x; nrm[i + 1] = v.y; nrm[i + 2] = v.z;
    }
    vd.positions = pos; vd.normals = nrm; vd.uvs = mesh.getVerticesData("uv");
    vd.indices = mesh.getIndices();
    var matName = mesh.material.name, num = matName.slice(0, 2);
    var m = modelMats[matName];
    if (!m) {
      m = modelMats[matName] = mesh.material;
      m.sideOrientation = B.Material.CounterClockWiseSideOrientation;
      m.maxSimultaneousLights = MAX_SIM_LIGHTS;
      m.reflectionTexture = modelEnv();
      if (num === "W8") modelLens = { mat: m, glow: m.emissiveColor.clone() };
    }
    if (!out.mats[num]) out.mats[num] = m; /* viac odtieňov jednej úlohy: hlavný je prvý */
    var part = new B.Mesh("model_" + name + "_" + num, scene);
    vd.applyToMesh(part);
    part.material = m;
    part.setEnabled(false); /* predloha: mechy dostanú kópie so spoločnou geometriou */
    (out.parts[name] = out.parts[name] || []).push({ mesh: part, num: num });
  });
  container.transformNodes.forEach(function (n) {
    var piv = pivotOf(n);
    if (piv && n.parent) out.on[piv] = pivotOf(n.parent);
    if (piv && n.parent)
      out.at[piv] = B.Vector3.TransformCoordinates(B.Vector3.Zero(), toGameFrom(n, n.parent));
    if (/^muzzle_/.test(n.name) && n.parent)
      out.muzzle = B.Vector3.TransformCoordinates(B.Vector3.Zero(), toGameFrom(n, n.parent));
  });
  /* prevodné uzly a zdvojené materiály už netreba, použité zostávajú */
  var kept = Object.keys(modelMats).map(function (k) { return modelMats[k]; });
  var keptTex = [];
  kept.forEach(function (m) { keptTex = keptTex.concat(m.getActiveTextures()); });
  container.meshes.concat(container.transformNodes).forEach(function (n) { if (!n.isDisposed()) n.dispose(false, false); });
  container.materials.forEach(function (m) { if (kept.indexOf(m) < 0) m.dispose(false, false); });
  container.textures.slice().forEach(function (t) { if (keptTex.indexOf(t) < 0) t.dispose(); });
  return out;
}
function takeMechModel(id, m) {
  var arms = MECHS.find(function (d) { return d.id === id; }).build.arms;
  Object.keys(MODEL_PIVOTS).forEach(function (k) {
    if (m.parts[k]) return;
    if (k !== "antenna" && (arms || k.indexOf("elbow_") !== 0)) throw new Error("chýba " + k);
    m.parts[k] = [];
  });
  var model = { cfg: MODEL_MECHS[id], parts: m.parts, at: m.at, on: m.on, mats: {},
    metal: { gunmetal: m.mats["05"], steel: m.mats["03"], rubber: m.mats["06"] } };
  Object.keys(MODEL_MATS).forEach(function (n) { if (m.mats[n]) model.mats[MODEL_MATS[n]] = m.mats[n]; });
  mechModels[id] = model;
}
function takeWeaponModel(id, m) {
  if (!m.parts["weapon_" + id]) throw new Error("chýba weapon_" + id);
  weaponModels[id] = { parts: m.parts["weapon_" + id], muzzle: m.muzzle };
}
/* Nikdy nezlyhá: čo sa nenačítalo, zostane z kociek. */
function loadModels() {
  if (testParam("stary") !== null) return Promise.resolve();
  function load(dir, take) {
    return function (id) {
      return Promise.resolve().then(function () {
        return loadModel(dir, id);
      }).then(function (c) { take(id, takeModelParts(c)); })
        .catch(function (err) { if (window.console) console.warn("model " + dir + id + ":", err); });
    };
  }
  return Promise.all(Object.keys(MODEL_MECHS).map(load("mechs/", takeMechModel))
    .concat(MODEL_WEAPONS.map(load("weapons/", takeWeaponModel))));
}
/* Pancier, tmavý pancier, doplnok a sklo má každý mech vlastné (tmavnú
   poškodením, spriehľadnejú pred kamerou). Zbraň z iného materiálu než
   jej mech si preto pridá svoj klon, kľúč "úloha:meno materiálu". */
function modelPartMat(p, mats, base) {
  var role = MODEL_MATS[p.num], m = p.mesh.material;
  if (!role) return m;
  if (base[role] === m) return mats[role];
  var key = role + ":" + m.name;
  if (!mats[key]) { base[key] = m; mats[key] = cloneMatShared(m, m.name); }
  return mats[key];
}
/* OBRYS: nesvietiace diely jedného kĺbu v jednom kuse. Do obrazu nejde
   (layerMask 0), hádže za ne tieň a zakrýva žiaru (culling.js), kde na
   farbe nezáleží. Namiesto šiestich kreslení je tak jedno. */
function outlineOf(parts) {
  if (parts.outline !== undefined) return parts.outline;
  var dull = parts.filter(function (p) {
    var m = p.mesh.material, e = m.emissiveColor;
    return !MODEL_FLAT[p.num] && !m.emissiveTexture && !(e && e.r + e.g + e.b > 0) && p.num !== "07" && p.num !== "12" && p.num !== "W8";
  });
  if (dull.length < 2) return parts.outline = null;
  var vd = new B.VertexData();
  vd.positions = []; vd.normals = []; vd.indices = [];
  dull.forEach(function (p) {
    var from = vd.positions.length / 3;
    p.dull = true;
    [["positions", "position"], ["normals", "normal"]].forEach(function (k) {
      var src = p.mesh.getVerticesData(k[1]);
      for (var i = 0; i < src.length; i++) vd[k[0]].push(src[i]);
    });
    p.mesh.getIndices().forEach(function (i) { vd.indices.push(from + i); });
  });
  var out = new B.Mesh("outline", scene);
  vd.applyToMesh(out);
  out.material = dull[0].mesh.material; /* kvôli strane trojuholníkov */
  out.layerMask = 0; out.isPickable = false; out.setEnabled(false);
  return parts.outline = out;
}
/* Kópia dielu so spoločnou geometriou. mesh.clone() by prenášal stovky
   vlastností po jednej, a mech má dielov vyše sto: príchod nepriateľa by
   bolo vidno ako trhnutie. */
function copyPart(from, name, parent) {
  var m = new B.Mesh(name, scene);
  from.geometry.applyToMesh(m);
  m.layerMask = from.layerMask;
  m.parent = parent;
  return m;
}
/* PLÁTY: pancier v modeli tvoria samostatné uzavreté tvary. Tie primerane
   veľké sa raz vyrežú a odletujú pri zásahoch (effects.js plateFall). */
var PLATE_PIVOTS = { head: ["head"], torso: ["torso"], armL: ["shoulder_L"], armR: ["shoulder_R"],
  legL: ["hip_L", "knee_L"], legR: ["hip_R", "knee_R"] };
function shellsOf(mesh) {
  var pos = mesh.getVerticesData("position"), nrm = mesh.getVerticesData("normal"), uv = mesh.getVerticesData("uv");
  var idx = mesh.getIndices(), up = [], seen = {}, i, out = {};
  function top(a) { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }
  for (i = 0; i < pos.length / 3; i++) { /* na hranách sú vrcholy zdvojené */
    var key = Math.round(pos[i * 3] * 1000) + "," + Math.round(pos[i * 3 + 1] * 1000) + "," + Math.round(pos[i * 3 + 2] * 1000);
    up[i] = seen[key] == null ? (seen[key] = i) : seen[key];
  }
  for (i = 0; i < idx.length; i += 3) { up[top(idx[i + 1])] = top(idx[i]); up[top(idx[i + 2])] = top(idx[i]); }
  for (i = 0; i < idx.length; i += 3) (out[top(idx[i])] = out[top(idx[i])] || []).push(idx[i], idx[i + 1], idx[i + 2]);
  return Object.keys(out).map(function (k) {
    var map = {}, vd = new B.VertexData(), n = 0, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], c;
    vd.positions = []; vd.normals = []; vd.uvs = uv ? [] : null;
    vd.indices = out[k].map(function (v) {
      if (map[v] != null) return map[v];
      for (c = 0; c < 3; c++) {
        vd.positions.push(pos[v * 3 + c]); vd.normals.push(nrm[v * 3 + c]);
        lo[c] = Math.min(lo[c], pos[v * 3 + c]); hi[c] = Math.max(hi[c], pos[v * 3 + c]);
      }
      if (uv) vd.uvs.push(uv[v * 2], uv[v * 2 + 1]);
      return map[v] = n++;
    });
    for (i = 0; i < vd.positions.length; i++) vd.positions[i] -= (lo[i % 3] + hi[i % 3]) / 2;
    vd.big = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    return vd;
  });
}
function platesOf(model, part) {
  if (!model.plates) model.plates = {};
  if (model.plates[part]) return model.plates[part];
  var all = [];
  PLATE_PIVOTS[part].forEach(function (piv) {
    (model.parts[piv] || []).forEach(function (p) {
      if (MODEL_MATS[p.num] !== "armor" && MODEL_MATS[p.num] !== "armorDark") return;
      shellsOf(p.mesh).forEach(function (vd) { if (vd.big > 0.45 && vd.big < 1.7) all.push({ vd: vd, num: p.num, mat: p.mesh.material }); });
    });
  });
  all.sort(function (a, b) { return b.vd.big - a.vd.big; });
  return model.plates[part] = all.slice(0, 5).map(function (a) {
    var m = new B.Mesh("plate", scene);
    a.vd.applyToMesh(m);
    m.material = a.mat; m.setEnabled(false);
    return { mesh: m, num: a.num };
  });
}
/* jeden náhodný plát danej časti mecha, alebo nič */
function armorPlate(ref, part) {
  var model = mechModels[ref.def.id], list = model ? platesOf(model, part) : [];
  if (!list.length && model) list = platesOf(model, "torso");
  if (!list.length) return null;
  var p = list[Math.floor(Math.random() * list.length)], m = copyPart(p.mesh, "fallenPlate", null);
  m.material = modelPartMat(p, ref.refs.mats, ref.refs.baseMats);
  m.scaling.setAll(ref.def.scale);
  return m;
}
/* Čo sa inak chystá až pri prvom mechovi svojho typu, sa pripraví vopred. */
function warmMechs() {
  MECHS.forEach(matsFor);
  Object.keys(mechModels).forEach(function (id) {
    Object.keys(PLATE_PIVOTS).forEach(function (part) { platesOf(mechModels[id], part); });
  });
  [mechModels, weaponModels].forEach(function (all) {
    Object.keys(all).forEach(function (id) {
      var parts = all[id].parts;
      (Array.isArray(parts) ? [parts] : Object.keys(parts).map(function (k) { return parts[k]; })).forEach(outlineOf);
    });
  });
}
/* Zavesí kópie dielov na uzol mecha. Volá sa s nastaveným BUILD_CTX,
   vráti zavesené kópie. */
function hangModelParts(parts, parent, mats, base) {
  var whole = outlineOf(parts);
  if (whole) {
    whole = copyPart(whole, "outline", parent);
    whole.material = outlineOf(parts).material;
    whole.isOutline = true; whole.isPickable = false;
    reg(whole, true, false, false);
  }
  return parts.map(function (p) {
    var flat = !!MODEL_FLAT[p.num];
    var m = copyPart(p.mesh, p.mesh.name, parent);
    m.material = modelPartMat(p, mats, base);
    m.isPickable = !flat;
    m.outlined = !!p.dull;
    reg(m, !flat && !p.dull, true, false);
    return m;
  });
}

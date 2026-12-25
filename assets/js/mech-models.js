/* ============================================================
   STEEL LEGION '89 — js/mech-models.js
   Hotové 3D modely mechov (glTF, assets/models/<mech>/).
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).

   Model dáva mechu len TVAR a materiály. Kĺby, chôdzu, veže,
   zbrane, lampy, zásahy aj poškodenie robí ďalej buildMech():
   postaví svoje uzly a namiesto kociek do nich zavesí diely
   modelu. Mech bez modelu (alebo keď sa model nenačíta, napr.
   pri otvorení cez file://) sa postaví po starom z kociek.

   Porovnanie so starým vzhľadom: index.html?stary

   Čo musí .glb spĺňať (chassis.glb aj zbrane):
   - uzly kĺbov majú extras.gamePivot podľa MODEL_PIVOTS nižšie,
     zbraň má koreň weapon_<zbraň>; stred uzla = os otáčania,
   - model je v neutrálnom postoji, bez animácií a mierky,
   - materiály majú mená z MODEL_MATS (rozhoduje číslo na začiatku);
     rovnaké číslo = rovnaký materiál v podvozku aj v zbraniach,
     textúry preto stačí mať v chassis.glb.
   ============================================================ */
"use strict";
var MECH_MODELS = {
  wolverine: { dir: "assets/models/wolverine/", weapons: ["ac10", "laser", "srm"],
    antenna: [-0.84, 2.43, -0.70], lamps: [null, [-1.14, 3.06, 0.52]] }
};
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
/* číslo materiálu -> úloha v refs.mats (každý mech má vlastný klon kvôli
   stmavnutiu a priehľadnosti); ostatné materiály sú spoločné */
var MODEL_MATS = { "01": "armor", "02": "armorDark", "04": "accent", "07": "glass" };
var MODEL_FLAT = { "08": 1, "09": 1, "11": 1 }; /* kontrolky a nápisy: bez tieňa a zásahov */
var BUILD_BARE = false; /* buildMech stavia len uzly, tvar dodá model */
var mechModels = {}; /* id mecha -> { parts: {pivot: [diel]}, weapons: {zbraň: [diel]}, mats } */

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
   hry a ďalej je to obyčajný Babylon mesh bez prevodného koreňa. */
function takeModelParts(container, mats) {
  var out = {};
  container.addAllToScene();
  container.meshes.slice().forEach(function (mesh) {
    if (!mesh.getTotalVertices()) return;
    var pv = mesh, name = null;
    while (pv && !name) {
      name = pv.metadata && pv.metadata.gltf && pv.metadata.gltf.extras && pv.metadata.gltf.extras.gamePivot;
      if (!name) pv = pv.parent;
    }
    if (!name) return;
    var toGame = mesh.computeWorldMatrix(true)
      .multiply(B.Matrix.Invert(pv.computeWorldMatrix(true)))
      .multiply(B.Matrix.Scaling(-1, 1, 1));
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
    var num = mesh.material.name.slice(0, 2);
    if (!mats[num]) {
      var m = mats[num] = mesh.material;
      m.sideOrientation = B.Material.CounterClockWiseSideOrientation;
      m.maxSimultaneousLights = MAX_SIM_LIGHTS;
      m.reflectionTexture = modelEnv();
    }
    var part = new B.Mesh("model_" + name + "_" + num, scene);
    vd.applyToMesh(part);
    part.material = mats[num];
    part.setEnabled(false); /* predloha: mechy dostanú kópie so spoločnou geometriou */
    (out[name] = out[name] || []).push({ mesh: part, num: num });
  });
  /* prevodné uzly a zdvojené materiály už netreba, použité zostávajú */
  var kept = Object.keys(mats).map(function (k) { return mats[k]; });
  var keptTex = [];
  kept.forEach(function (m) { keptTex = keptTex.concat(m.getActiveTextures()); });
  container.meshes.concat(container.transformNodes).forEach(function (n) { if (!n.isDisposed()) n.dispose(false, false); });
  container.materials.forEach(function (m) { if (kept.indexOf(m) < 0) m.dispose(false, false); });
  container.textures.slice().forEach(function (t) { if (keptTex.indexOf(t) < 0) t.dispose(); });
  return out;
}
function loadMechModel(id) {
  var cfg = MECH_MODELS[id], mats = {};
  var files = ["chassis"].concat(cfg.weapons);
  return Promise.all(files.map(function (f) {
    return B.SceneLoader.LoadAssetContainerAsync(cfg.dir, f + ".glb", scene);
  })).then(function (cs) {
    var model = { cfg: cfg, weapons: {}, mats: {} };
    model.parts = takeModelParts(cs[0], mats); /* podvozok prvý: nesie textúry aj pre zbrane */
    cfg.weapons.forEach(function (w, i) {
      model.weapons[w] = takeModelParts(cs[i + 1], mats)["weapon_" + w];
    });
    Object.keys(MODEL_PIVOTS).concat(cfg.weapons).forEach(function (k) {
      if (!(MODEL_PIVOTS[k] ? model.parts[k] : model.weapons[k])) throw new Error(id + ".glb: chýba " + k);
    });
    Object.keys(MODEL_MATS).forEach(function (n) { if (mats[n]) model.mats[MODEL_MATS[n]] = mats[n]; });
    model.metal = { gunmetal: mats["05"], steel: mats["03"], rubber: mats["06"] };
    mechModels[id] = model;
  });
}
/* Nikdy nezlyhá: mech, ktorého model sa nenačítal, zostane z kociek. */
function loadMechModels() {
  if (/[?&]stary\b/.test(location.search)) return Promise.resolve();
  return Promise.all(Object.keys(MECH_MODELS).map(function (id) {
    return Promise.resolve().then(function () { return loadMechModel(id); })
      .catch(function (err) { if (window.console) console.warn("model " + id + ":", err); });
  }));
}
/* Zavesí kópie dielov na uzol mecha. Volá sa s nastaveným BUILD_CTX. */
function hangModelParts(parts, parent, mats) {
  parts.forEach(function (p) {
    var role = MODEL_MATS[p.num], flat = !!MODEL_FLAT[p.num];
    var m = p.mesh.clone(p.mesh.name, parent, true);
    m.metadata = null;
    m.material = role && mats[role] ? mats[role] : p.mesh.material;
    m.setEnabled(true);
    m.isPickable = !flat;
    reg(m, !flat, true, false);
  });
}

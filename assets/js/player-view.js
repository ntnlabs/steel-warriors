/* ============================================================
   STEEL LEGION '89 — js/player-view.js
   Hráčov mech, kamery a zoom, interiér kokpitu, props/fyzika, častice, reflektory a lampy.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
var G = null;
var BUILD_CTX = null; /* aktuálna časť tela pre značkovanie zásahov */
var BUILD_LITE = false; /* nepriatelia bez skrutiek/káblov, šetrí draw cally */
var IS_MOBILE = (typeof matchMedia !== "undefined" && matchMedia("(pointer:coarse)").matches) || innerWidth < 760;
/* sklon trupu dole 30°, hore 35°: rovnako všetky mechy, tvoje aj nepriateľské */
var PITCH_MIN = -Math.PI / 6, PITCH_MAX = 35 * Math.PI / 180, PITCH_RATE = 1.15; /* rad/s */
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
var WEAPON_HP = { mg: 25, laser: 32, srm: 38, lrm: 38, ac10: 50, ppc: 55 };
var playerDef = MECHS[2] || MECHS[0];
var mech = { phase: 0, recoil: 0, head: null, antenna: null, muzzle: null, flashNode: null,
  elbowPrimary: null, primarySide: -1, primaryWeapon: null, weapons: [],
  topWorldY: 7.85, basePelvisY: 3.35, thighLen: 1.52, shinLen: 1.4, hipX: 0.84,
  baseHip: 0, baseKnee: 0.05, hunch: 0, inWater: false };
var mechRoot = node(null, "mechRoot", 0, 0, 0);
var pelvis = null, torso = null, legL = null, legR = null, armL = null, armR = null;
var playerRefs = null, playerRef = null;
var playerEmitters = { smoke: null, fire: null, anchor: null };

function playerPosVec() {
  if (G) return new B.Vector3(G.px, terrainH(G.px, G.pz) + 3, G.pz);
  return mechRoot.position.clone();
}
function sideOfPart(part) { return part === "armL" ? "la" : part === "armR" ? "ra" : null; }
function partOfSide(side) { return side === "la" ? "armL" : "armR"; }

/* Osadenie z hangára (pole podľa slotov) -> mapa mount -> zbraň pre builder. */
function loadoutMapOf(def, arr) {
  var map = {};
  def.mounts.forEach(function (m, i) { if (arr && arr[i]) map[m.id] = arr[i]; });
  return map;
}
function buildPlayerMech(def, loadoutArr, groupsArr) {
  playerDef = def;
  if (typeof cockpit !== "undefined" && cockpit) cockpit.parent = null;
  if (playerEmitters.anchor && !playerEmitters.anchor.isDisposed()) {
    if (playerEmitters.smoke) playerEmitters.smoke.dispose(false); /* zdieľaný sparkTex prežije */
    if (playerEmitters.fire) playerEmitters.fire.dispose(false);
    playerEmitters = { smoke: null, fire: null, anchor: null };
  }
  mechRoot.getChildren().slice().forEach(function (ch) { ch.dispose(false, false); });
  disposeMechMats(playerRefs); /* klony a šošovky starého mecha */
  mechRoot.rotationQuaternion = null; mechRoot.rotation.set(0, 0, 0); /* po páde vraku (startWreck) */
  var refs = buildMech(def, loadoutMapOf(def, loadoutArr), true);
  refs.root.parent = mechRoot;
  refs.root.position.set(0, 0, 0);
  refs.root.getChildMeshes().forEach(function (mesh) {
    var bb = mesh.getBoundingInfo().boundingBox;
    var ext = bb.maximum.subtract(bb.minimum);
    if (Math.max(ext.x, ext.y, ext.z) < 0.85) shadows.removeShadowCaster(mesh);
  });
  playerRefs = refs;
  pelvis = refs.pelvis; torso = refs.torso;
  legL = refs.legL; legR = refs.legR; armL = refs.armL; armR = refs.armR;
  mech.head = refs.head; mech.antenna = refs.antenna;
  mech.muzzle = refs.muzzle; mech.flashNode = refs.flashNode;
  mech.elbowPrimary = refs.elbowPrimary; mech.primarySide = refs.primarySide;
  mech.primaryWeapon = refs.primaryWeapon;
  mech.topWorldY = refs.topY * def.scale;
  mech.basePelvisY = refs.pelvisY;
  mech.thighLen = refs.thighLen; mech.shinLen = refs.shinLen; mech.hipX = refs.hipX;
  mech.baseHip = refs.baseHip; mech.baseKnee = refs.baseKnee; mech.hunch = refs.hunch;
  mech.phase = 0; mech.recoil = 0;
  /* zbrane hráča: slot = index mountu v hangári, skupina SK1/SK2 z hangára */
  mech.weapons = [];
  var weaponState = {};
  def.mounts.forEach(function (m, i) {
    var built = refs.builtByMount[m.id];
    if (!built) return;
    var w = { idx: i, mount: m.id, weapon: built.weapon, muzzle: built.muzzle,
      flash: built.flash, elbow: built.elbow, side: built.side, part: built.part,
      label: built.label, node: built.node, group: (groupsArr && groupsArr[i]) || 0,
      recoil: 0, baseZ: built.elbow.position.z };
    mech.weapons.push(w);
    weaponState[m.id] = { weapon: built.weapon, part: built.part, side: built.side,
      node: built.node, muzzle: built.muzzle, label: built.label,
      hp: WEAPON_HP[built.weapon] || 35, max: WEAPON_HP[built.weapon] || 35,
      destroyed: false, idx: i };
  });
  playerRef = {
    def: def, refs: refs, isPlayer: true, dead: false, baseY: 0, heading: 0,
    emitters: {}, mountEmitters: {}, weaponState: weaponState,
    partNodes: { head: refs.head, torso: refs.torso, armL: refs.armL.shoulder,
      armR: refs.armR.shoulder, legL: refs.legL.hip, legR: refs.legR.hip },
    onCook: function (cook, pos, dir, ws) {
      if (G && ws.idx != null) G.wInt[ws.idx] = 0;
      var side = sideOfPart(ws.part) || (ws.side < 0 ? "la" : "ra");
      showMsg(T.playerview_zbran_vybuchla, WEAPONS[ws.weapon].name);
      tone(130, .4, "sawtooth", .09, 50); sndOwn("hitExtra", .6);
      if (!G) return;
      G.parts[side] = Math.max(0, G.parts[side] - cook / 150);
      G.hp -= cook * .6;
      if (G.parts[side] <= 0) cookOffPlayerSide(side);
      if (G.hp <= 0 && !G.over) { G.hp = 0; gameOver(false); }
    }
  };
  if (typeof cockpit !== "undefined" && cockpit) attachCockpit();
  if (typeof layoutCockpit === "function") layoutCockpit();
  /* vejár svieti aj do strán a nahor: vlastné ruky by tesne pri lampe
     prepálil a v kabíne by rozsvietil strop */
  [playerSpotGo, playerSpotTrack].forEach(function (sp) {
    sp.excludedMeshes = refs.lampLayout.goFan ? refs.root.getChildMeshes() : [];
  });
  return refs;
}

/* ---------- kamery: za mechom / v kokpite / taktický ---------- */
var bloomOn = true;
function applyBloom() {
  /* Babylon pri tom celý obrazový reťazec postaví znova; materiálov mapy sa
     to netýka, bez quietMats by ich však všetky prerátal a hra zamrzla */
  try { if (typeof pipe !== "undefined" && pipe) quietMats(function () { pipe.bloomEnabled = bloomOn; }); } catch (e) {}
  try { glow.isEnabled = bloomOn; } catch (e) {}
  syncBloomBtn();
}
function syncBloomBtn() {
  var b = document.getElementById("rtxBtn");
  b.textContent = bloomOn ? T.playerview_bloom_on : T.playerview_bloom_off;
  b.classList.toggle("rtx-on", bloomOn);
}
function toggleBloom() {
  bloomOn = !bloomOn;
  applyBloom();
  showMsg(T.playerview_bloom + (bloomOn ? T.playerview_on : T.playerview_off), "", 1200);
  sndClick();
}
/* ZOOM — kým držíš koliesko myši, obraz je priblížený na zvolenú úroveň,
   pustenie = späť. Úroveň (ZOOM_STEPS, optika z marketu pridá ďalšiu)
   prepína ťuknutie na Z alebo na tlačidlo 🔍 ZOOM; podržané robia to isté
   čo koliesko, pre notebook bez myši a mobil. Točenie kolieska nerobí
   nič. Optika funguje v každom pohľade aj pri vypnutom mechu (rozhliadanie
   zo zálohy), senzor ani identifikáciu nemení — vidíš ďalej očami, nie
   radarom. */
var ZOOM_TAP = 250;  /* ms: kratší stisk Z je ťuknutie, dlhší drží zoom */
var zoomPick = 0;    /* zvolená úroveň, prehliadač si ju pamätá */
var zoomPickT = 0;   /* ako dlho ešte svieti nápis po zmene úrovne (s) */
var zoomCur = 1;     /* aktuálne (plynulé) priblíženie, 1 = bez zoomu */
var zoomDown = { wheel: false, key: 0, btn: 0 }; /* key, btn = čas stlačenia */
try { zoomPick = +localStorage.getItem("sl89-zoom") || 0; } catch (e) { /* bez úložiska vždy prvá */ }
function zoomSteps() {
  var top = ZOOM_STEPS[ZOOM_STEPS.length - 1], best = inGear("optics", top);
  return best > top ? ZOOM_STEPS.concat(best) : ZOOM_STEPS;
}
function zoomLevel() { var s = zoomSteps(); return s[clamp(zoomPick, 0, s.length - 1)] || s[0]; }
function zoomHeld() {
  function long(t) { return t && performance.now() - t > ZOOM_TAP; }
  return zoomDown.wheel || long(zoomDown.key) || long(zoomDown.btn);
}
function syncZoomBtn() { document.getElementById("zoomBtn").textContent = SL_TEXTS.ui.btn_zoom + " " + zoomLevel() + "×"; }
/* e = udalosť stlačenia a pustenia: meria sa jej vlastným časom, pri sekaní
   by sa z ťuknutia inak stalo držanie */
function pressZoom(src, e) {
  if (G && G.running && !G.paused && !G.over && !zoomDown[src]) zoomDown[src] = e.timeStamp;
}
function releaseZoom(src, e) {
  var t = zoomDown[src];
  zoomDown[src] = 0;
  if (!t || !e || e.timeStamp - t > ZOOM_TAP) return;
  var s = zoomSteps();
  zoomPick = (s.indexOf(zoomLevel()) + 1) % s.length;
  zoomPickT = 0.9;
  try { localStorage.setItem("sl89-zoom", zoomPick); } catch (e) { /* bez úložiska platí do zatvorenia stránky */ }
  syncZoomBtn(); sndClick();
}
function baseFov() {
  var portrait = window.innerWidth < window.innerHeight;
  return (G && G.running && G.camMode === 2) ? (portrait ? 1.48 : 1.15)
    : (portrait ? 1.18 : 1.08);
}
function applyZoomFov() {
  /* skutočné zväčšenie obrazu: tan(fov/2) sa delí priblížením */
  camera.fov = 2 * Math.atan(Math.tan(baseFov() / 2) / zoomCur);
}
function setCamFov() { applyZoomFov(); }
var zoomHudCache = "";
function updateZoom(dt) {
  var target = (G && G.running && !G.paused && !G.over && zoomHeld()) ? zoomLevel() : 1;
  /* rýchly, ale plynulý nábeh aj návrat — optika, nie skok */
  zoomCur += (target - zoomCur) * (1 - Math.exp(-dt * (target > zoomCur ? 9 : 11)));
  if (Math.abs(target - zoomCur) < 0.002) zoomCur = target;
  applyZoomFov();
  zoomPickT = Math.max(0, zoomPickT - dt);
  var on = zoomCur > 1.04, named = on || zoomPickT > 0;
  var lbl = named ? "🔍 " + String(on ? Math.round(zoomCur * 10) / 10 : zoomLevel()).replace(".", T.decimal) + "×" : "";
  if (lbl !== zoomHudCache) {
    zoomHudCache = lbl;
    var zh = document.getElementById("zoomHud");
    if (zh) { zh.textContent = lbl || "🔍"; zh.classList.toggle("on", named); }
    var ch = document.getElementById("crosshair");
    if (ch) ch.classList.toggle("zoomed", on);
    var zb = document.getElementById("zoomBtn");
    if (zb) { zb.classList.toggle("zoom-on", on); zb.setAttribute("aria-pressed", on ? "true" : "false"); }
  }
}
function applyCamMode() {
  if (!G) return;
  G.camSnap = true; /* prepnutie pohľadu nesmie kameru ťahať cez mech */
  var cock = G.camMode === 2;
  document.getElementById("camBtn").textContent = T[CAM_BTN[G.camMode]];
  document.getElementById("game").classList.toggle("cockpit-on", cock);
  if (typeof cockpit !== "undefined" && cockpit) cockpit.setEnabled(cock);
  if (mech.head) mech.head.setEnabled(!cock);
  /* telá všetkých vlastných lámp patria k hlave: v kokpite
     skryté, vonku viditeľné — hneď pri prepnutí, nie až ďalší frame */
  if (playerRefs) setBeams(playerRefs,
    playerLightsOn() && lampAliveCount(playerRefs) > 0);
  setCamFov();
  if (cock) { layoutCockpit(); G.mfdT = 0; }
}
/* ---------- cockpit interior (anchored to the mech, NOT the camera) ----------
   The whole canopy — frame, dash and the two display tables — is a child
   of the player mech's torso node, sitting where the pilot's eyes are.
   Walking bob, pelvis/torso roll, recoil and idle sway therefore move
   the tables together with the mech body around them; nothing is glued
   to the camera or the screen any more. layoutCockpit() only sizes the
   frame to the viewport aspect (9:16 portrait to widescreen) and keeps
   the displays small and low, out of the centre of the view.
   buildPlayerMech() detaches this node before disposing the old mech
   and re-attaches it to the new torso, so it survives mech switches
   and loadout rebuilds. */
var cockpit = new B.TransformNode("cockpit", scene);
var cockpitMat = pbr("cockpitMat", "#161a1e", 0.78, 0.3);
var cockpitMat2 = pbr("cockpitMat2", "#252c33", 0.62, 0.48);
var CK = { lamps: [] };
function cbox(name, w, h, d, x, y, z, mat, rx, ry, rz) {
  var m = B.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
  m.position.set(x, y, z);
  if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; if (rz) m.rotation.z = rz;
  m.material = mat; m.parent = cockpit; m.isPickable = false;
  CK[name] = m;
  return m;
}
(function buildCockpit() {
  /* slim canopy frame + one low central dash pod the tables sit on;
     layoutCockpit() scales/places the pieces per aspect and mech */
  cbox("dashPod", 1, 1, 1, 0, -0.34, 0.5, cockpitMat, 0.22);
  cbox("dashTop", 1, 1, 1, 0, -0.26, 0.52, cockpitMat2, 0.4);
  /* spodná časť kokpitu: panel pod palubnou doskou až k dolnému
     okraju výhľadu + bočné líce ku konzolám. Bez neho v portréte
     (a na Wolverinovi zvlášť) pod doskou zívala diera na zem. */
  cbox("dashLower", 1, 1, 1, 0, -0.5, 0.58, cockpitMat, 0.1);
  cbox("dashLowerTrim", 1, 1, 0.02, 0, -0.42, 0.55, MAT.lampAmber, 0.1);
  cbox("cheekL", 1, 1, 1, -0.55, -0.48, 0.5, cockpitMat2, 0.1, 0.35);
  cbox("cheekR", 1, 1, 1, 0.55, -0.48, 0.5, cockpitMat2, 0.1, -0.35);
  cbox("pillarL", 1, 1, 0.03, -0.7, 0, 0.62, cockpitMat2, 0, 0, -0.03);
  cbox("pillarR", 1, 1, 0.03, 0.7, 0, 0.62, cockpitMat2, 0, 0, 0.03);
  cbox("pillarTrimL", 1, 1, 0.02, -0.68, 0, 0.56, MAT.lampAmber, 0, 0, -0.03);
  cbox("pillarTrimR", 1, 1, 0.02, 0.68, 0, 0.56, MAT.lampAmber, 0, 0, 0.03);
  cbox("roofBar", 1, 1, 0.03, 0, 0.4, 0.62, cockpitMat);
  /* skutočná strecha kabíny: panel nad hlavou pilota od prednej lišty
     dozadu + bočné koľajnice. Len tenká lišta na hornom okraji obrazu
     pri powerdown (čupnutie + zvesený trup) zmizla z výhľadu a kokpit
     vyzeral bez strechy; panel vidno pri pohľade hore aj pri rozhliadaní
     vypnutého pilota, dopredu výhľad nezakrýva. */
  cbox("roofPanel", 1, 1, 1, 0, 0.42, 0.06, cockpitMat2);
  cbox("roofRailL", 1, 1, 1, -0.7, 0.4, 0.06, cockpitMat2);
  cbox("roofRailR", 1, 1, 1, 0.7, 0.4, 0.06, cockpitMat2);
  cbox("consoleL", 0.2, 0.26, 0.44, -0.62, -0.4, 0.4, cockpitMat, 0.18, 0.3);
  cbox("consoleR", 0.2, 0.26, 0.44, 0.62, -0.4, 0.4, cockpitMat, 0.18, -0.3);
  cbox("stickL", 0.035, 0.24, 0.035, -0.3, -0.36, 0.36, cockpitMat2, -0.3);
  cbox("stickR", 0.035, 0.24, 0.035, 0.3, -0.36, 0.36, cockpitMat2, -0.3);
  [-1, 1].forEach(function (side) {
    var grip = B.MeshBuilder.CreateSphere("grip" + (side < 0 ? "L" : "R"), { diameter: 0.075, segments: 10 }, scene);
    grip.position.set(side * 0.3, -0.25, 0.33);
    grip.scaling.set(0.85, 1.3, 0.85);
    grip.material = MECH.rubber; grip.parent = cockpit; grip.isPickable = false;
    CK["grip" + (side < 0 ? "L" : "R")] = grip;
  });
  for (var i = 0; i < 5; i++) {
    var lamp = cbox("dashLamp" + i, 0.028, 0.028, 0.015, -0.1 + i * 0.05, -0.235, 0.6,
      i === 2 ? MAT.lampRed : MAT.lampAmber, 0.4);
    CK.lamps.push(lamp);
  }
  cockpit.setEnabled(false);
})();

/* Pilot eye point in torso-local space: head centre, a little up and
   forward inside the visor, so the chest and shoulder pads sit low at
   the edges instead of filling the view. The cockpit camera uses the
   same eye point (see the main loop), the tables hang below it. */
function attachCockpit() {
  if (!cockpit || !torso || !playerDef) return;
  cockpit.parent = torso;
  cockpit.position.copyFrom(playerRefs.head.position).addInPlaceFromFloats(0, 0.2, 0.34); /* oči pilota v hlave */
  cockpit.rotationQuaternion = null;
  cockpit.rotation.set(-playerDef.build.hunch, 0, 0);
  cockpit.scaling.set(1, 1, 1);
  cockpit.setEnabled(typeof G !== "undefined" && G && G.camMode === 2);
}
attachCockpit();
/* Mech, ktorý sa v behu nakláňa (build.motion): kabína s pilotom ostáva
   vodorovne, inak by mieridlo a rám kabíny ušli od seba. */
function levelCockpit() {
  if (!cockpit || !playerRefs || !playerRefs.motion) return;
  var t = playerRefs.torso.rotation, g = playerRefs.gait;
  cockpit.rotationQuaternion = B.Quaternion.FromEulerAngles(t.x, t.y, t.z).conjugate()
    .multiply(B.Quaternion.FromEulerAngles(t.x - playerRefs.hunch - g.leanX, t.y, t.z - g.leanZ));
}

function makeScreen(name, x, y, z, ry) {
  var dt = new B.DynamicTexture(name + "Tex", { width: 512, height: 320 }, scene, true);
  dt.update(); /* bez prvého nakreslenia sa scéna nikdy nehlási ako hotová (holdStart) */
  dt.anisotropicFilteringLevel = 8;
  var m = new B.StandardMaterial(name + "Mat", scene);
  m.emissiveTexture = dt; m.diffuseTexture = dt; m.diffuseColor = new B.Color3(1, 1, 1);
  m.backFaceCulling = false;
  m.emissiveColor = new B.Color3(1, 1, 1);
  m.disableLighting = true;
  cbox(name + "Frame", 0.215, 0.14, 0.025, x, y - 0.006, z + 0.018, cockpitMat2, 0.4, ry);
  var plane = B.MeshBuilder.CreatePlane(name, { width: 0.2, height: 0.125 }, scene);
  plane.position.set(x, y, z); plane.rotation.set(0.4, ry, 0);
  plane.material = m; plane.parent = cockpit; plane.isPickable = false;
  CK[name] = plane;
  return dt;
}
var screenL = makeScreen("screenL", -0.115, -0.2, 0.54, 0.17);
var screenR = makeScreen("screenR", 0.115, -0.2, 0.54, -0.17);

/* Text sa zmenší, kým sa zmestí; pod čitateľnú veľkosť už nie,
   radšej sa skráti. Displej je na obrazovke malý: menej textu,
   väčšie písmo. */
function screenText(c, txt, x, y, maxW, size, align) {
  var fit = function (s) { c.font = "bold " + s + "px 'Consolas', monospace"; return c.measureText(txt).width; };
  while (fit(size) > maxW && size > 28) size -= 1;
  while (c.measureText(txt).width > maxW && txt.length > 2) txt = txt.slice(0, -2) + "…";
  c.textAlign = align; c.fillText(txt, x, y);
  return c.measureText(txt).width;
}
/* lines: [popis, hodnota, farba] na celý riadok, alebo pole takých
   dvojíc vedľa seba; corner = text vpravo hore (vzdialenosť cieľa) */
function drawScreen(dt, title, lines, accent, corner) {
  var c = dt.getContext();
  c.fillStyle = "#08120e"; c.fillRect(0, 0, 512, 320);
  c.strokeStyle = accent; c.lineWidth = 4; c.strokeRect(7, 7, 498, 306);
  c.fillStyle = accent; c.font = "bold 36px 'Segoe UI', Arial"; c.textBaseline = "top"; c.textAlign = "left";
  c.fillText(title, 24, 16);
  if (corner) { c.textAlign = "right"; c.fillText(corner, 488, 16); }
  c.fillRect(24, 62, 464, 3);
  var step = Math.min(52, 238 / lines.length);
  lines.forEach(function (ln, i) {
    var cells = Array.isArray(ln[0]) ? ln : [ln], gap = 28;
    var w = (464 - gap * (cells.length - 1)) / cells.length;
    cells.forEach(function (cell, k) {
      var x = 24 + k * (w + gap), y = 76 + i * step;
      c.fillStyle = cell[2] || "#b8f0d8";
      var used = screenText(c, cell[1], x + w, y, w * 0.72, 36, "right");
      screenText(c, cell[0], x, y, w - used - 14, 36, "left");
    });
  });
  dt.update();
}

function layoutCockpit() {
  /* The canopy lives on the mech's torso (attachCockpit); this only
     sizes the frame pieces to the viewport aspect so the pillars hug
     the edges and the two small display tables stay low and fully
     visible from 9:16 portrait to widescreen. Local units are torso
     units at the pilot's eye point, so a table at z=0.54 subtends the
     same angle on every mech; per-mech character comes from the
     definition: LOCUST wide view + one table, BATTLEMASTER thicker
     pillars and a lower roof bar as the heavy mech's downside. */
  var aspect = window.innerWidth / window.innerHeight;
  var portrait = aspect < 1;
  var ck = playerDef.cockpit || { pillar: 1, screens: 2, dash: 1 };
  var fov = portrait ? 1.48 : 1.15;
  if (typeof G !== 'undefined' && G && G.camMode === 2) applyZoomFov(); /* základné fov delené zoomom, nie prepísanie zoomu */
  var zF = 0.62;
  var halfH = Math.tan(fov / 2) * zF, halfW = halfH * aspect;
  /* thin pillars at the very edges — frame, not slabs */
  var pw = (0.009 + 0.009 * ck.pillar) * (portrait ? 0.8 : 1);
  var px = halfW - pw * 0.2;
  CK.pillarL.position.set(-px, 0, zF); CK.pillarL.scaling.set(pw, halfH * 2.2, 1);
  CK.pillarR.position.set(px, 0, zF); CK.pillarR.scaling.set(pw, halfH * 2.2, 1);
  CK.pillarTrimL.position.set(-px + pw / 2 + 0.005, 0, zF - 0.06);
  CK.pillarTrimL.scaling.set(0.005, halfH * 2.05, 1);
  CK.pillarTrimR.position.set(px - pw / 2 - 0.005, 0, zF - 0.06);
  CK.pillarTrimR.scaling.set(0.005, halfH * 2.05, 1);
  /* predná hrana strechy je skutočný header v hornom okraji výhľadu,
     nie čiara na hranici obrazu — hrubší u ťažkého mecha */
  CK.roofBar.position.set(0, halfH * 0.9, zF);
  CK.roofBar.scaling.set(halfW * 2.05, 0.07 + 0.04 * ck.pillar, 1.6);
  CK.roofPanel.position.set(0, halfH * 0.94, zF - 0.56);
  CK.roofPanel.scaling.set(halfW * 2.05, 0.03 + 0.016 * ck.pillar, 1.14);
  CK.roofRailL.position.set(-px, halfH * 0.92, zF - 0.56);
  CK.roofRailL.scaling.set(pw * 1.15, 0.04 + 0.02 * ck.pillar, 1.14);
  CK.roofRailR.position.set(px, halfH * 0.92, zF - 0.56);
  CK.roofRailR.scaling.set(pw * 1.15, 0.04 + 0.02 * ck.pillar, 1.14);
  /* small tables, low on the dash pod, centre of the view stays clear */
  var sw, cx, cy = portrait ? -0.145 : -0.185, sz = 0.54;
  var ang = ck.style === "angled" ? 0.26 : 0.17;
  if (ck.screens === 1) {
    sw = portrait ? 0.2 : 0.24; cx = 0;
    CK.screenL.setEnabled(true); CK.screenLFrame.setEnabled(true);
    CK.screenR.setEnabled(false); CK.screenRFrame.setEnabled(false);
  } else {
    sw = portrait ? 0.135 : 0.185;
    cx = sw / 2 + (portrait ? 0.014 : 0.018);
    CK.screenL.setEnabled(true); CK.screenLFrame.setEnabled(true);
    CK.screenR.setEnabled(true); CK.screenRFrame.setEnabled(true);
  }
  var ss = sw / 0.2;
  CK.screenL.position.set(-cx, cy, sz); CK.screenL.scaling.set(ss, ss, 1);
  CK.screenL.rotation.set(0.34, ck.screens === 1 ? 0 : ang, 0);
  CK.screenLFrame.position.set(-cx, cy - 0.006, sz + 0.018); CK.screenLFrame.scaling.set(ss, ss, 1);
  CK.screenLFrame.rotation.set(0.34, ck.screens === 1 ? 0 : ang, 0);
  CK.screenR.position.set(cx, cy, sz); CK.screenR.scaling.set(ss, ss, 1);
  CK.screenR.rotation.set(0.34, -ang, 0);
  CK.screenRFrame.position.set(cx, cy - 0.006, sz + 0.018); CK.screenRFrame.scaling.set(ss, ss, 1);
  CK.screenRFrame.rotation.set(0.34, -ang, 0);
  /* low dash pod BEHIND and BELOW the tables: it must never cover the
     bottom row of a display (the old pod sat in front of the screens) */
  var dashW = (cx + sw / 2) * 2 + (portrait ? 0.03 : 0.07);
  CK.dashPod.position.set(0, cy - (portrait ? 0.125 : 0.155), 0.62);
  CK.dashPod.scaling.set(dashW, (portrait ? 0.1 : 0.11) * (ck.dash || 1), 0.08);
  CK.dashTop.position.set(0, cy - 0.082, 0.57);
  CK.dashTop.scaling.set(dashW, 0.024, 0.1);
  /* spodný panel vyplní priestor od palubnej dosky po dolný okraj
     obrazu (v portréte je to veľký kus, na šírku len tenký pás);
     je za a pod displejmi, takže ich nikdy nezakryje */
  var podBottom = cy - (portrait ? 0.125 : 0.155)
    - (portrait ? 0.1 : 0.11) * (ck.dash || 1) / 2;
  var lowH = Math.max(0.03, podBottom + halfH + 0.04);
  CK.dashLower.position.set(0, podBottom - lowH / 2 + 0.02, 0.6);
  CK.dashLower.scaling.set(dashW * 1.18, lowH, 0.09);
  CK.dashLowerTrim.position.set(0, podBottom - 0.015, 0.555);
  CK.dashLowerTrim.scaling.set(dashW * 0.9, 0.008, 1);
  var cheekW = Math.max(0.04, halfW - dashW * 0.55);
  CK.cheekL.position.set(-(dashW * 0.56 + cheekW / 2), podBottom - lowH / 2 + 0.02, 0.52);
  CK.cheekL.scaling.set(cheekW, lowH, 0.3);
  CK.cheekR.position.set(dashW * 0.56 + cheekW / 2, podBottom - lowH / 2 + 0.02, 0.52);
  CK.cheekR.scaling.set(cheekW, lowH, 0.3);
  CK.lamps.forEach(function (lamp, i) {
    lamp.position.set((i - 2) * 0.05, cy - 0.072, 0.53);
  });
  var wide = aspect > 0.85;
  CK.consoleL.setEnabled(wide); CK.consoleR.setEnabled(wide);
  if (wide) {
    CK.consoleL.position.set(-halfW * 0.99, -halfH * 1.14, 0.4);
    CK.consoleR.position.set(halfW * 0.99, -halfH * 1.14, 0.4);
  }
  var sx = portrait ? 0.17 : 0.3;
  CK.stickL.position.set(-sx, cy - 0.16, 0.36);
  CK.stickR.position.set(sx, cy - 0.16, 0.36);
  CK.gripL.position.set(-sx, cy - 0.05, 0.33);
  CK.gripR.position.set(sx, cy - 0.05, 0.33);
}
var props = [];
var physicsReady = false;
var crateMat = (function () {
  var dt = new B.DynamicTexture("crateTex", { width: 256, height: 256 }, scene, true);
  var c = dt.getContext();
  c.fillStyle = "#6e5638"; c.fillRect(0, 0, 256, 256);
  for (var i = 0; i < 5; i++) { c.fillStyle = i % 2 ? "rgba(0,0,0,0.10)" : "rgba(255,230,190,0.07)"; c.fillRect(0, i * 52, 256, 52); }
  c.strokeStyle = "#5e4526"; c.lineWidth = 16; c.strokeRect(8, 8, 240, 240);
  c.beginPath(); c.moveTo(0, 0); c.lineTo(256, 256); c.moveTo(256, 0); c.lineTo(0, 256);
  c.lineWidth = 10; c.stroke();
  c.fillStyle = "rgba(40,26,12,0.85)"; c.font = "bold 34px Arial"; c.textAlign = "center";
  c.fillText("SL-89", 128, 140);
  dt.update();
  var m = new B.PBRMaterial("crateMat", scene);
  m.albedoTexture = dt; m.roughness = 0.8; m.metallic = 0.05;
  m.maxSimultaneousLights = MAX_SIM_LIGHTS;
  return m;
})();

function addProp(mesh, kind, label, mass, shapeType, hp) {
  reg(mesh, true, true, true);
  var agg = null;
  if (physicsReady) {
    /* Structures spawn asleep in exact resting contact: they stand still
       indefinitely and only wake when shot, pushed or hit by debris.
       Near-zero restitution + high friction + damping = stiff masonry,
       not rubber bricks that creep apart on their own. */
    agg = new B.PhysicsAggregate(mesh, shapeType, {
      mass: mass, restitution: 0.02, friction: 0.98, startAsleep: true
    }, scene);
    agg.body.setLinearDamping(0.08);
    agg.body.setAngularDamping(0.28);
  }
  var p = { mesh: mesh, agg: agg, kind: kind, label: label, hp: hp || 3 };
  mesh.metadata.prop = p;
  props.push(p);
  return p;
}
function bodiesLabel() {}
/* ---------- particles & effects ---------- */
var sparkTex = (function () {
  var dt = new B.DynamicTexture("sparkTex", { width: 64, height: 64 }, scene, false);
  var c = dt.getContext();
  var g = c.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.4, "rgba(255,220,170,0.8)"); g.addColorStop(1, "rgba(255,160,60,0)");
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  dt.update(); dt.hasAlpha = true;
  return dt;
})();
/* prach padajúceho domu: bezfarebný chumáč, farbu mu dá burst(…, "dust") */
var dustTex = (function () {
  var dt = new B.DynamicTexture("dustTex", { width: 128, height: 128 }, scene, false), c = dt.getContext();
  for (var i = 0; i < 26; i++) {
    var a = i * 2.4, r = 5.6 * Math.sqrt(i), x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, s = 20 + i * 7 % 13;
    var g = c.createRadialGradient(x, y, 1, x, y, s);
    g.addColorStop(0, "rgba(255,255,255," + (0.3 - i * 0.007) + ")"); g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  }
  dt.update(); dt.hasAlpha = true;
  return dt;
})();
/* OPAR na časticiach. Dym v ňom splýva s okolím ako mech pod ním. Oheň
   sa k obrazu pripočítava a farba oparu by ho rozjasnila, preto len
   slabne: hazeAt = koľko z bodu prejde oparom ku kamere (0..1). */
function hazeAt(pos) {
  var d = B.Vector3.Distance(camera.globalPosition, pos) * scene.fogDensity;
  return Math.exp(-d * d);
}
function hazeFires() {
  scene.particleSystems.forEach(function (ps) {
    if (ps.name !== "fire" || !ps.emitRate) return;
    var h = hazeAt(ps.emitter.getAbsolutePosition());
    ps.color1.a = 0.9 * h; ps.color2.a = 0.85 * h;
  });
}
function burst(pos, count, c1, c2, power, size, life, gravity, blend) {
  var ps = new B.ParticleSystem("burst", count, scene);
  ps.particleTexture = sparkTex;
  ps.emitter = pos.clone();
  ps.minEmitBox = new B.Vector3(-0.1, -0.1, -0.1);
  ps.maxEmitBox = new B.Vector3(0.1, 0.1, 0.1);
  ps.color1 = c1; ps.color2 = c2; ps.colorDead = new B.Color4(0.25, 0.18, 0.12, 0);
  ps.minSize = size * 0.5; ps.maxSize = size;
  ps.minLifeTime = life * 0.5; ps.maxLifeTime = life;
  ps.emitRate = count * 4;
  ps.direction1 = new B.Vector3(-1, -0.2, -1);
  ps.direction2 = new B.Vector3(1, 1.2, 1);
  ps.minEmitPower = power * 0.4; ps.maxEmitPower = power;
  ps.gravity = new B.Vector3(0, gravity, 0);
  if (blend === "dust") {
    ps.particleTexture = dustTex; ps.colorDead = new B.Color4(c2.r, c2.g, c2.b, 0);
    ps.minInitialRotation = 0; ps.maxInitialRotation = 6.3;
    ps.minEmitBox = new B.Vector3(-2.4, -0.6, -2.4); ps.maxEmitBox = new B.Vector3(2.4, 1.2, 2.4);
  }
  if (blend === "standard" || blend === "dust") {
    ps.blendMode = B.ParticleSystem.BLENDMODE_STANDARD; ps.applyFog = true;
  } else {
    var h = hazeAt(pos);
    ps.blendMode = B.ParticleSystem.BLENDMODE_ADD;
    ps.color1 = new B.Color4(c1.r, c1.g, c1.b, c1.a * h);
    ps.color2 = new B.Color4(c2.r, c2.g, c2.b, c2.a * h);
  }
  ps.targetStopDuration = 0.24;
  /* NIE disposeOnStop: Babylon by zavolal dispose() a ten predvolene
     zničí aj particleTexture — zdieľaný sparkTex pre všetky častice.
     Upratujeme ručne po dožití poslednej častice, s dispose(false). */
  ps.start();
  setTimeout(function () { try { ps.dispose(false); } catch (e) {} },
    (0.24 + life + 0.3) * 1000);
}
var flash = new B.PointLight("flash", new B.Vector3(0, -10, 0), scene);
flash.intensity = 0; flash.diffuse = new B.Color3(1, 0.62, 0.3); flash.range = 26;

/* REFLEKTORY: hráč má dva skutočné SpotLighty — trupový široký
   slabší v smere nôh a pri hlave úzky silnejší v smere
   mieridla — a pool dvoch pre najbližších nepriateľov (limit
   svetiel na materiál je 8). Ostatní nepriatelia a konvoj majú
   viditeľné kužele bez skutočného svetla. */
function makeSpot(name) {
  var sp = new B.SpotLight(name, new B.Vector3(0, -20, 0),
    new B.Vector3(0, -0.1, 1), 0.54, 0.7, scene);
  sp.diffuse = B.Color3.FromHexString("#ffd9a0");
  sp.specular = B.Color3.FromHexString("#ffe9c0");
  sp.range = 180; sp.intensity = 0;
  /* svetlo zostáva zapnuté s nulovou intenzitou: vypínanie svetla
     mení počet svetiel v shaderi a Babylon by prekompiloval všetky
     materiály pri každom prepnutí reflektorov */
  return sp;
}
var playerSpotGo = makeSpot("playerSpotGo");   /* trup: kam idem, široký slabší */
var playerSpotAim = makeSpot("playerSpotAim"); /* pri hlave: kam mierim, úzky silnejší */
var playerSpotTrack = makeSpot("playerSpotTrack"); /* Wolverine plece: stále na cieľ;
   mech s vejárom lámp (goFan) ním svieti na pravú stranu */
var enemySpots = [makeSpot("enemySpot0"), makeSpot("enemySpot1")];
/* Stav lámp mecha: každá zvlášť živá/rozbitá. Podiel živých určuje
   silu svetla aj to, o koľko ťa zapnuté svetlá prezradia senzoru. */
function lampAliveCount(refs) {
  if (!refs || !refs.lamps) return 0;
  return refs.lamps.filter(function (l) { return l.alive; }).length;
}
function lampFrac(refs) {
  if (!refs || !refs.lamps || !refs.lamps.length) return 1;
  return lampAliveCount(refs) / refs.lamps.length;
}
function lampHpFrac(refs) {
  if (!refs || !refs.lamps || !refs.lamps.length) return 1;
  var hp = 0, max = 0;
  refs.lamps.forEach(function (l) { hp += Math.max(0, l.hp); max += l.max; });
  return max ? hp / max : 1;
}
/* "Noc" pre lampy = fáza NOC na HUD (19:30–05:00). Cez deň, za
   súmraku aj pri svitaní rozbitá lampa AI pilota neovplyvňuje
   a jej rozbitie sa ani neoznamuje — trest aj hláška patria len
   noci. V rámci noci trest plynule nastupuje (19:30→20:30)
   a pred svitaním doznieva (04:00→05:00), nech to nie je skok. */
function lampNight() { return !!G && (G.time >= 19.5 || G.time < 5); }
function lampNightDark() {
  if (!G) return 0;
  var h = G.time;
  if (h >= 19.5) return clamp(h - 19.5, 0, 1);
  if (h < 5) return clamp(5 - h, 0, 1);
  return 0;
}
/* NOC + NESVIETIACE SVETLÁ = AI PILOT VIDÍ HORŠIE. Zámerne
   asymetrické: hráčovi videnie zmeniť nevieme — jeho trest je
   skutočná tma na obrazovke. AI pilotovi sa videnie simuluje
   presnosťou: žiadna svietiaca lampa v hlbokej noci = presnosť
   50 % (rozptyl dvojnásobný, laser polovičná šanca), časť lámp =
   pomerne menej. Platí pre rozbité lampy aj pre pilota, ktorý si
   svetlá sám zhasol (presun potme, zakrádač) — tma je výmena za
   neviditeľnosť, preto si pri útoku rozsvieti. Len v noci — cez
   deň, za súmraku aj pri svitaní nič. Radar ani tracking sa nemenia. */
function nightBlindMul(e) {
  var refs = e && e.refs ? e.refs : e;
  if (!refs || !refs.lamps || !refs.lamps.length) return 1;
  var dark = lampNightDark();
  if (dark <= 0) return 1;
  var frac = (e && e.refs && !enemyLightsOn(e)) ? 0 : lampFrac(refs);
  return 1 - 0.5 * dark * (1 - frac);
}
/* Sklo lampy: svieti / zhasnuté / rozbité. Sklo z 3D modelu (lensOff)
   má PBR materiál a vlastnú farbu zhasnutého skla, z valcov obyčajný. */
function paintLens(l, on) {
  var m = l.lensMat;
  if (l.lensOff) {
    if (on) m.emissiveColor.set(1.6, 1.15, 0.55); else m.emissiveColor.set(0, 0, 0);
    l.lensOff.scaleToRef(l.alive ? 1 : 0.15, m.albedoColor);
    return;
  }
  m.emissiveColor.copyFrom(on ? B.Color3.FromHexString("#ffb340").scale(0.95) : new B.Color3(0.06, 0.03, 0.02));
  m.diffuseColor.copyFrom(on ? new B.Color3(0.05, 0.05, 0.05) : new B.Color3(0.02, 0.02, 0.02));
}
function setBeams(refs, on) {
  if (!refs) return;
  if (refs.lamps) {
    /* Vlastná žiara lámp sa v kokpite nevykresľuje: guľa žiary je
       pár decimetrov od očí pilota a aj lampa vedľa hlavy by
       zaplnila kus výhľadu. Telo KAŽDEJ vlastnej lampy — trupovej
       go, mierených aim pri hlave aj Wolverinovej plecnej track,
       vrátane držiaka — sa v kokpite skrýva rovnako ako samotná
       hlava: puzdro tesne pri očiach by z okraja obrazu trčalo
       ako obrovský blob (Locustova jediná aim lampa v strede
       zakryla celý výhľad) a pri pohľade nadol, v portréte alebo
       pri rozhliadaní vypnutého pilota by do záberu vedela vojsť
       aj trupová či plecná lampa ostatných mechov. Kužeľ svetla
       aj skutočné osvetlenie zostávajú, zvonku lampy aj žiara
       svietia ako doteraz a nepriateľských lámp sa to netýka. */
    var ownCockpit = refs === playerRefs && G && G.camMode === 2;
    refs.lamps.forEach(function (l) {
      var en = !!on && l.alive;
      if (l.beam.isEnabled() !== en) l.beam.setEnabled(en);
      /* šošovka svieti len so zapnutou lampou — vypnutý, prehriaty
         ani rozbitý mech nesmie žiariť do tmy */
      if (l._lensOn !== en) {
        l._lensOn = en;
        paintLens(l, en);
      }
      var glowEn = en && !ownCockpit;
      if (l.glow && l.glow.isEnabled() !== glowEn) l.glow.setEnabled(glowEn);
      if (refs === playerRefs && l.body)
        l.body.forEach(function (m) {
          if (m.isEnabled() === ownCockpit) m.setEnabled(!ownCockpit);
        });
    });
    return;
  }
  if (refs.beams) refs.beams.forEach(function (b) {
    if (b.isEnabled() !== !!on) b.setEnabled(!!on);
  });
}
/* Stabilizácia lámp: go drží smer nôh, aim smer veže so sklonom
   mieridla, track smer na cieľ. Smer sa počíta vo svete a do dielu, na
   ktorom lampa sedí (trup, panva), sa prevedie jeho skutočnou maticou,
   takže kužeľ nededí kývanie panvy pri chôdzi, sklon trupu ani svah.
   Ležiaci mech má lampy pevné v modeli.
   Rozbitá lampa visí nakrivo — vidíš ju aj bez HUD. */
/* Mech s kabínou v trupe má stred lámp priamo v kabíne: svetlo preto
   vychádza až pred nosom, inak by oslepilo palubovku aj vlastný trup. */
function spotOut(sp, refs) {
  if (refs && refs.fixedCab) sp.position.addInPlace(sp.direction.scale(1.5));
}
/* o koľko je track lampa natočená voči veži, keď má svietiť do svetového
   smeru want. Točí sa najviac 3 rad/s a len po medze trackTo: za nimi jej
   bráni vlastný mech (hlava, pod) a cieľ tam neosvetlí */
function trackTurn(refs, want, torsoYaw) {
  var to = refs.lampLayout.trackTo || [-1.5, 1.5], full = Math.PI * 2;
  var d = want - torsoYaw;
  var step = 3 * clamp(G.elapsed - (refs.trackT || 0), 0, 0.1), now = refs.trackYaw || 0;
  refs.trackT = G.elapsed;
  d = clamp(d - Math.round(d / full) * full, to[0], to[1]);
  return refs.trackYaw = now + clamp(d - now, -step, step);
}
function stabilizeLamps(refs, aimPitch, track) {
  if (!refs || !refs.lamps || !refs.torso) return;
  var world = refs.torso.computeWorldMatrix(true), inv = B.Matrix.Invert(world), invHips = null;
  function worldDir(m, v) { return B.Vector3.TransformNormal(v, m).normalize(); }
  var fwd = worldDir(world, B.Axis.Z), legs = worldDir(refs.root.computeWorldMatrix(true), B.Axis.Z);
  var torsoYaw = Math.atan2(fwd.x, fwd.z), legYaw = Math.atan2(legs.x, legs.z);
  var lying = worldDir(world, B.Axis.Y).y < 0.7;
  refs.lamps.forEach(function (l) {
    var tracking = l.role === "track" && track;
    var pitch = tracking ? track.pitch : (aimPitch || 0) * (l.aimFollow || 0) - (l.tilt || 0);
    var yaw = tracking ? torsoYaw + track.yawLocal
      : l.role === "go" ? legYaw + (l.yawOff || 0) : torsoYaw;
    if (l.hips && !invHips) invHips = B.Matrix.Invert(refs.pelvis.computeWorldMatrix(true));
    var d = lying ? B.Axis.Z : worldDir(l.hips ? invHips : inv, new B.Vector3(
      Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)));
    l.rig.rotation.set(-Math.asin(clamp(d.y, -1, 1)) + (l.alive ? 0 : l.brokenTilt),
      Math.atan2(d.x, d.z), l.alive ? 0 : l.brokenRoll);
  });
}
/* Parametre skupiny lámp jednej úlohy (go/aim) zo živých lámp:
   podiel živých v skupine, priemerný sklon/sledovanie mierenia a
   uhol/dosah skutočného svetla. null = skupina nesvieti.
   side (-1/1) = len lampy na tejto strane, yaw je potom ich smer. */
function lampGroup(refs, role, side) {
  if (!refs || !refs.lamps) return null;
  var total = 0, alive = [];
  refs.lamps.forEach(function (l) {
    if (l.role !== role || (side && l.x * side < 0)) return;
    total++;
    if (l.alive) alive.push(l);
  });
  if (!total || !alive.length) return null;
  var g = { role: role, frac: alive.length / total, tilt: 0, aimFollow: 0, angle: 0, range: 0, yaw: 0 };
  alive.forEach(function (l) {
    g.tilt += l.tilt; g.aimFollow += l.aimFollow;
    g.angle += l.angle; g.range += l.range;
    if (side) g.yaw += l.yawOff || 0;
  });
  g.tilt /= alive.length; g.aimFollow /= alive.length;
  g.angle /= alive.length; g.range /= alive.length; g.yaw /= alive.length;
  alive.forEach(function (l) {
    g.angle = Math.max(g.angle, (l.angle || 0) + Math.abs((l.yawOff || 0) - g.yaw));
  });
  return g;
}
/* Svetová poloha stredu živých lámp — skutočné svetlo vychádza
   presne odtiaľ, kde lampy na modeli sú, nie z vymysleného bodu. */
function lampWorldPos(refs, role, side) {
  if (!refs || !refs.lamps) return null;
  var sum = null, n = 0;
  refs.lamps.forEach(function (l) {
    if (!l.alive) return;
    if ((role && l.role !== role) || (side && l.x * side < 0)) return;
    l.rig.computeWorldMatrix(true);
    var p = l.rig.getAbsolutePosition();
    sum = sum ? sum.add(p) : p.clone(); n++;
  });
  return n ? sum.scale(1 / n) : null;
}
/* Rozbitie lampy: zhasne len ona, šošovka stmavne, visí nakrivo,
   iskry. Vracia true, ak práve táto rana lampu dorazila. */
function breakLamp(refs, lamp, point) {
  if (!lamp || !lamp.alive) return false;
  lamp.alive = false; lamp.hp = 0;
  lamp.brokenTilt = 0.38;
  lamp.brokenRoll = lamp.idx % 2 ? -0.22 : 0.22;
  paintLens(lamp, false);
  lamp.beam.setEnabled(false); if (lamp.glow) lamp.glow.setEnabled(false);
  var pos = point;
  if (!pos) { lamp.rig.computeWorldMatrix(true); pos = lamp.rig.getAbsolutePosition(); }
  burst(pos.clone(), 22, new B.Color4(1, 0.85, 0.45, 1),
    new B.Color4(0.9, 0.5, 0.18, 0.9), 5, 0.34, 0.5, -9);
  return true;
}
function syncLightsBtn() {
  var b = document.getElementById("lightsBtn"); if (!b) return;
  var on = !!(G && G.lights);
  var total = playerRefs && playerRefs.lamps ? playerRefs.lamps.length : 0;
  var alive = lampAliveCount(playerRefs);
  if (total && alive === 0) {
    b.textContent = T.playerview_rozbite;
    b.className = "hudbtn lights-dead";
    b.setAttribute("aria-pressed", "false");
    return;
  }
  var frac = total && alive < total ? " " + alive + "/" + total : "";
  b.textContent = T.playerview_svetla + frac + " " + (on ? T.playerview_on : T.playerview_off);
  b.className = "hudbtn" + (on ? " lights-on" : "");
  b.setAttribute("aria-pressed", on ? "true" : "false");
}
function toggleLights() {
  if (!G || !G.running || G.paused || G.over) return;
  audio();
  if (G.power !== "on" || G.overheated) {
    /* bez reaktora niet čo zapínať — svetlá ostanú zhasnuté */
    tone(180, .1, "square", .04, 120);
    syncLightsBtn();
    return;
  }
  if (playerRefs && playerRefs.lamps && lampAliveCount(playerRefs) === 0) {
    showMsg(T.playerview_reflektory_rozbite, "", 1600);
    tone(180, .12, "square", .05, 110);
    syncLightsBtn();
    return;
  }
  G.lights = !G.lights;
  var alive = lampAliveCount(playerRefs),
      total = playerRefs && playerRefs.lamps ? playerRefs.lamps.length : 0;
  showMsg(G.lights ? T.playerview_svetla_on : T.playerview_svetla_off,
    alive < total ? alive + " / " + total : "", 1400);
  tone(G.lights ? 880 : 520, .07, "square", .04);
  syncLightsBtn();
}
/* Aktualizácia reflektorov každý frame: lampy na panve kam idem,
   pri hlave kam mierim; nepriatelia podľa vypínača svojho pilota
   (updateEnemyLights), konvoj svieti v noci tiež. Sila svetla aj
   kužele podľa živých lámp. */
function updateLights() {
  if (!G || !G.running) {
    playerSpotGo.intensity = 0; playerSpotAim.intensity = 0;
    playerSpotTrack.intensity = 0; return;
  }
  var night = nightFactor();
  beamMat.alpha = 0.02 + night * 0.075;
  beamGoMat.alpha = beamMat.alpha * 0.4;
  var flick = G.power === "boot" ? (Math.random() < 0.55 ? 1 : 0.15) : 1;
  var pFrac = lampFrac(playerRefs);
  var pOn = playerLightsOn() && pFrac > 0;
  var trackGrp = lampGroup(playerRefs, "track");
  var trackAim = null;
  if (trackGrp) {
    var tgt = null, tgtD = 1e9;
    G.enemies.forEach(function (en) {
      if (en.dead || !sensorContact(en)) return;
      var d = Math.hypot(en.x - G.px, en.z - G.pz);
      if (d < tgtD) { tgtD = d; tgt = en; }
    });
    var tp = tgt ? { x: tgt.x, y: terrainH(tgt.x, tgt.z) + 4, z: tgt.z }
      : aimPointVec();
    var lp = lampWorldPos(playerRefs, "track");
    if (lp) {
      var dx = tp.x - lp.x, dy = tp.y - lp.y, dz = tp.z - lp.z;
      var turn = trackTurn(playerRefs, Math.atan2(dx, dz), G.heading - G.torso);
      trackAim = { yawLocal: turn,
        pitch: clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.6, 0.6),
        yaw: G.heading - G.torso + turn };
    }
  }
  stabilizeLamps(playerRefs, G.power === "off" ? 0 : G.pitch, trackAim);
  setBeams(playerRefs, pOn && flick > 0.5);
  if (pOn && trackGrp && trackAim) {
    var tPos = lampWorldPos(playerRefs, "track");
    if (tPos) playerSpotTrack.position.copyFrom(tPos);
    playerSpotTrack.direction.set(
      Math.sin(trackAim.yaw) * Math.cos(trackAim.pitch),
      Math.sin(trackAim.pitch),
      Math.cos(trackAim.yaw) * Math.cos(trackAim.pitch));
    playerSpotTrack.angle = trackGrp.angle;
    playerSpotTrack.range = trackGrp.range;
    playerSpotTrack.intensity = 11250 * (0.3 + 0.7 * night) * flick
      * Math.pow(trackGrp.frac, 0.7);
  } else playerSpotTrack.intensity = 0;
  /* go svieti kam idem (smer nôh), aim kam mierim (veža) */
  var fan = playerRefs && playerRefs.lampLayout.goFan;
  function aimSpot(sp, role, power, yaw, side) {
    var grp = pOn ? lampGroup(playerRefs, role, side) : null;
    if (!grp) { sp.intensity = 0; return; }
    var pos = lampWorldPos(playerRefs, role, side);
    var pitch = G.pitch * grp.aimFollow - grp.tilt;
    sp.angle = grp.angle; sp.range = grp.range;
    if (side) {
      /* Vejár do 180°: každá strana má svoje svetlo s veľkým rozptylom.
         Také by bolo najjasnejšie tesne pri nohách, preto svieti z bodu
         2 m pred lampami a 2,8 m nad nimi (sú nízko na panve) a mieri
         vyššie než samotné lampy. Hodnoty sú vyrátané na rovnomerný jas
         v celom oblúku. */
      pos.y += 2.8;
      pos.x += Math.sin(yaw) * 2 + Math.cos(yaw) * side * 1.5;
      pos.z += Math.cos(yaw) * 2 - Math.sin(yaw) * side * 1.5;
      yaw += grp.yaw; pitch += 0.4; sp.angle = 5.15;
    }
    sp.position.copyFrom(pos);
    sp.direction.set(Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    spotOut(sp, playerRefs);
    sp.intensity = power * (0.3 + 0.7 * night) * flick * Math.pow(grp.frac, 0.7);
  }
  var goPower = playerRefs && playerRefs.lampLayout.goPower || 1;
  aimSpot(playerSpotGo, "go", fan ? 2400 : 1700 * goPower, G.heading, fan ? -1 : 0);
  if (fan) aimSpot(playerSpotTrack, "go", 2400, G.heading, 1);
  aimSpot(playerSpotAim, "aim", 9750, G.heading - G.torso);
  /* nepriatelia: kužele všetkým svietiacim, skutočné svetlo len
     dvom najbližším; mech s rozbitými lampami nesvieti vôbec */
  var lit = [];
  G.enemies.forEach(function (e) {
    var eTrack = null;
    if (lampGroup(e.refs, "track")) {
      if (e.state === "combat" && e.tracked) {
        eTrack = { yawLocal: trackTurn(e.refs, Math.atan2(G.px - e.x, G.pz - e.z),
          e.heading + (e.torsoAng || 0)), pitch: e.pitch };
      } else eTrack = { yawLocal: trackTurn(e.refs, 0, 0), pitch: 0 };
    }
    stabilizeLamps(e.refs, e.pitch, eTrack);
    /* kužele podľa vypínača pilota (updateEnemyLights); pri štarte
       reaktora len bliknú, potom rozhoduje pilot — záloha na konvoj
       zostane potme, kým nezaútočí. Cez deň nesvieti nikto. */
    var on = false;
    if (!e.dead && !e.fallen && !e.overheated && night > 0.22 && lampFrac(e.refs) > 0) {
      if (e.powerState === "boot") on = Math.random() < 0.6;
      else if (e.powerState === "on") on = !!e.lights;
    }
    setBeams(e.refs, on);
    if (on && e.powerState !== "boot")
      lit.push({ e: e, d: Math.hypot(e.x - G.px, e.z - G.pz) });
  });
  lit.sort(function (a, b) { return a.d - b.d; });
  enemySpots.forEach(function (sp, i) {
    var item = lit[i];
    if (!item || item.d > 260) { sp.intensity = 0; return; }
    var e = item.e, eyaw = e.heading + (e.torsoAng || 0);
    /* skutočné svetlo nepriateľa = track na pleci (Wolverine,
       stále na teba), inak aim pri hlave, po rozbití cestná go;
       ostatné lampy vidíš ako kužele */
    var grp = lampGroup(e.refs, "track") || lampGroup(e.refs, "aim")
      || lampGroup(e.refs, "go");
    if (!grp) { sp.intensity = 0; return; }
    var pos = lampWorldPos(e.refs, grp.role);
    if (pos) sp.position.copyFrom(pos);
    var eYaw = grp.role === "go" ? e.heading
      : grp.role === "track" ? eyaw + (e.refs.trackYaw || 0) : eyaw;
    var eBeamPitch = e.pitch * grp.aimFollow - grp.tilt;
    sp.direction.set(Math.sin(eYaw) * Math.cos(eBeamPitch),
      Math.sin(eBeamPitch),
      Math.cos(eYaw) * Math.cos(eBeamPitch)).normalize();
    spotOut(sp, e.refs);
    sp.angle = grp.angle; sp.range = grp.range;
    sp.intensity = (grp.role === "go" ? 1500 * (e.refs.lampLayout.goPower || 1) : 5700) * night
      * Math.pow(grp.frac, 0.7);
  });
  (G.convoy || []).forEach(function (v) {
    if (v.beams) v.beams.forEach(function (b) {
      var on = !v.dead && night > 0.22 && !(b.name === "beam" && v.s > G.convoyIn - 20); /* pred bránou zhasne */
      if (b.isEnabled() !== on) b.setEnabled(on);
    });
  });
}

var tracers = [];
function spawnTracer(from, to, mat, width, ttl) {
  var len = B.Vector3.Distance(from, to);
  var seg = ttl && ttl > 0.1 ? len : Math.min(len, 3.2);
  var m = B.MeshBuilder.CreateBox("tracer", { width: width || 0.055, height: width || 0.055, depth: seg }, scene);
  var dir = to.subtract(from).normalize();
  m.position.copyFrom(from.add(dir.scale(Math.max(seg / 2, len - seg / 2 - 0.4))));
  m.lookAt(to);
  m.material = mat || MAT.tracer; m.isPickable = false;
  tracers.push({ mesh: m, ttl: ttl || 0.07 });
}


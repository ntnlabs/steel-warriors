/* ============================================================
   STEEL LEGION '89 — js/steam.js
   Para z prehriateho mecha: z výduchov na chrbte a v kabíne spod
   palubnej dosky, najväčším mechom zo stropu. Začína tam, kde sa hlási VYSOKÉ TEPLO, a hustne
   až po vypnutie reaktora. Rovnako pre hráča aj nepriateľov.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html.
   ============================================================ */
"use strict";
var STEAM_HEAT = 70, STEAM_FAR = 230;
var STEAM_VENT = [0.45, 1.5, -1.6, 0, 0.15, -1]; /* mech bez vlastných výduchov (MODEL_MECHS.vents) */
var steamJets = []; /* výduchy, z ktorých sa práve kúri: { at, dir, go, size, k } */
var steamJet = null; /* z ktorého letí práve vznikajúca častica */
var steamT = 0;

function steamPuffs(name, count) {
  var ps = new B.ParticleSystem(name, count, scene);
  ps.particleTexture = dustTex;
  ps.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
  ps.minEmitPower = ps.maxEmitPower = 1;
  ps.minInitialRotation = 0; ps.maxInitialRotation = 6.3;
  ps.minAngularSpeed = -0.9; ps.maxAngularSpeed = 0.9;
  ps.emitRate = 0;
  ps.updateSpeed = 1 / 60; /* časy a rýchlosti v sekundách a metroch */
  return ps;
}
/* všetky mechy naraz, vo svete: mech svojej pare odíde */
var steamOut = steamPuffs("steam", 700);
steamOut.emitter = B.Vector3.Zero();
steamOut.applyFog = true;
steamOut.minLifeTime = 0.6; steamOut.maxLifeTime = 1.5;
steamOut.gravity = new B.Vector3(0, 2.6, 0);
steamOut.addDragGradient(0, 0.05); steamOut.addDragGradient(1, 0.16);
steamOut.addSizeGradient(0, 0.25, 0.4); steamOut.addSizeGradient(0.25, 0.8, 1.1); steamOut.addSizeGradient(1, 1.7, 2.6);
steamOut.startPositionFunction = function (world, pos) {
  var sum = 0, i;
  for (i = 0; i < steamJets.length; i++) sum += steamJets[i].k;
  sum *= Math.random();
  for (i = 0; i < steamJets.length - 1 && (sum -= steamJets[i].k) > 0; i++);
  steamJet = steamJets[i];
  var s = steamJet.size * 0.16;
  pos.set(steamJet.at.x + (Math.random() - 0.5) * s, steamJet.at.y + (Math.random() - 0.5) * s * 3, steamJet.at.z + (Math.random() - 0.5) * s);
};
steamOut.startDirectionFunction = function (world, dir) {
  var v = (5 + Math.random() * 4) * steamJet.size, r = 0.9;
  dir.set(steamJet.dir.x * v + steamJet.go.x + (Math.random() - 0.5) * r, steamJet.dir.y * v + (Math.random() - 0.5) * r,
    steamJet.dir.z * v + steamJet.go.z + (Math.random() - 0.5) * r);
};
steamOut.start();
/* v kabíne sa hýbe s ňou */
var steamCab = steamPuffs("cabinSteam", 90);
steamCab.emitter = new B.Mesh("cabinVent", scene);
steamCab.emitter.parent = cockpit; steamCab.emitter.isPickable = false;
steamCab.isLocal = true;
steamCab.minLifeTime = 0.7; steamCab.maxLifeTime = 1.5;
steamCab.gravity = new B.Vector3(0, 0.12, 0);
steamCab.addSizeGradient(0, 0.04, 0.07); steamCab.addSizeGradient(1, 0.34, 0.5);
steamCab.startPositionFunction = function (world, pos, part) {
  part._side = Math.random() < 0.5 ? -1 : 1;
  if (steamCab.top) pos.set(part._side * (0.3 + Math.random() * 0.06), 0.36, 0.6);
  else pos.set(part._side * (0.36 + Math.random() * 0.05), -0.3, 0.6);
};
steamCab.startDirectionFunction = function (world, dir, part) {
  dir.set(part._side * (0.08 + Math.random() * 0.2), 0.45 + Math.random() * 0.3, 0.05);
  if (steamCab.top) dir.y *= -1;
};
steamCab.start();

/* 0 = nič, 1 = naplno */
function steamLevel(o) {
  if (o.overheated) return 0.45 + 0.55 * clamp(o.heat / 100, 0, 1);
  return o.heat < STEAM_HEAT ? 0 : 0.3 + 0.7 * clamp((o.heat - STEAM_HEAT) / 25, 0, 1);
}
/* pretlak po vychladnutí nezmizne naraz, vyprchá (rovnako syčí updateHeatSound) */
function steamNow(o, dt) { return o.steam = Math.max(steamLevel(o), (o.steam || 0) - dt * 0.16); }
/* výduch na ľavej (−1) alebo pravej (1) strane: kde je a kam fúka */
function ventOf(refs, id, side) {
  var vent = (mechModels[id] && MODEL_MECHS[id].vents) || STEAM_VENT, world = refs.torso.getWorldMatrix();
  return { at: B.Vector3.TransformCoordinates(new B.Vector3(vent[0] * side, vent[1], vent[2]), world),
    dir: B.Vector3.TransformNormal(new B.Vector3(vent[3] * side, vent[4], vent[5]), world).normalize() };
}
function steamFrom(o, refs, id, size, k) {
  var go = new B.Vector3(o.velX || 0, 0, o.velZ || 0);
  for (var side = -1; side < 2; side += 2) {
    var vent = ventOf(refs, id, side);
    if (o.sunk) { bubble(vent.at, k * 1.5, 0.5); continue; } /* pod vodou bublá */
    steamJets.push({ at: vent.at, dir: vent.dir, go: go, size: size,
      k: k * (0.75 + 0.25 * Math.sin(steamT * 9 + side * 1.7) * Math.sin(steamT * 3.1 + side)) /* syčí v dávkach */
    });
  }
}
function updateSteam(dt) {
  steamJets.length = 0; steamT += dt;
  var on = !!(G && G.running && !G.paused && !G.over), own = on ? steamNow(G, dt) : 0, sum = 0;
  if (own) steamFrom(G, playerRefs, G.mech.id, G.mech.scale, own);
  if (on) G.enemies.forEach(function (e) {
    if (e.dead || e.heat == null) return;
    var k = steamNow(e, dt);
    if (k && Math.hypot(e.x - G.px, e.z - G.pz) < STEAM_FAR) steamFrom(e, e.refs, e.def.id, e.esc, k);
  });
  steamJets.forEach(function (j) { sum += j.k; });
  steamOut.emitRate = Math.min(420, sum * 60);
  steamCab.emitRate = own * 42;
  steamCab.top = on && (MODEL_MECHS[G.mech.id] || {}).steamTop;
  steamCab.gravity.y = steamCab.top ? -0.12 : 0.12;
  /* sama nesvieti: v noci je sivá */
  var c = 0.4 + 0.56 * clamp((scene.environmentIntensity - 0.06) / 1.34, 0, 1);
  steamOut.color1.set(c * 0.96, c * 0.98, c, 0.6); steamOut.color2.set(c * 0.88, c * 0.91, c * 0.94, 0.42);
  steamOut.colorDead.set(c * 0.9, c * 0.93, c * 0.96, 0);
  c = 0.45 + c * 0.5; /* kabína má svoje svetlo */
  steamCab.color1.set(c * 0.9, c * 0.93, c * 0.96, 0.6); steamCab.color2.set(c * 0.8, c * 0.83, c * 0.86, 0.42);
  steamCab.colorDead.set(c * 0.8, c * 0.83, c * 0.86, 0);
}

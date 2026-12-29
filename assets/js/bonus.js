/* ============================================================
   STEEL LEGION '89 — js/bonus.js
   Bonusová krabica: vojenský kontajner so zeleným majákom. Klasický
   skript (globálny rozsah), poradie načítania určuje index.html.

   Hráč ju zoberie tým, že na ňu vojde. Keď má zaseknuté torzo alebo
   menej ako tri štvrtiny panciera, dostane opravu. Inak vyššiu úroveň
   náhodnej funkčnej zbrane; keď sú všetky na Mk III, opravu; keď nie je
   čo opraviť, vyššiu rýchlosť. Všetko platí do konca misie. V dueli
   krabice nie sú, súper by ich zobrať nevedel.
   ============================================================ */
"use strict";
var BONUS_REPAIR = 0.5;  /* oprava: podiel plného panciera, častí, nôh aj zbraní */
var BONUS_HURT = 0.75;   /* pod týmto podielom panciera má oprava prednosť */
var BONUS_SPEED = 0.15;  /* o koľko je mech rýchlejší za každú takú krabicu */

/* maják a svetelný pás; bez modelu len svietiaca krabička na debne */
function bonusSignal() {
  return propModelsReady ? propMats["SL signal"] : worldMat("bonusSignal", function (n) { return pbr(n, "#0c2014", 0.4, 0); });
}
function bonusBox(x, z) {
  var at = node(worldRoot, "bonus", x, terrainH(x, z), z);
  at.rotation.y = Math.random() * 6.3;
  if (propModelsReady) hangProp("supply", at, "#74765a").forEach(function (m) { reg(m, true, true, false); });
  else {
    var steel = worldMat("bonusSteel", function (n) { return pbr(n, "#4c5a3a", 0.55, 0.35); });
    reg(box(at, "bonusBox", 1.8, 1.2, 1.2, 0, 0.6, 0, steel), true, true, false);
    reg(box(at, "bonusLamp", 0.25, 0.25, 0.25, 0, 1.32, 0, bonusSignal()), false, false, false);
  }
  var halo = B.MeshBuilder.CreatePlane("bonusHalo", { size: 3.6 }, scene);
  halo.material = worldMat("bonusHalo", function (n) {
    var h = new B.StandardMaterial(n, scene);
    var t = new B.DynamicTexture(n, { width: 64, height: 64 }, scene, false), c = t.getContext();
    var g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    [[0, "#a8ffcc"], [0.12, "#3fcf80"], [0.4, "#0e4a28"], [1, "#000"]].forEach(function (s) { g.addColorStop(s[0], s[1]); });
    c.fillStyle = g; c.fillRect(0, 0, 64, 64); t.update();
    h.emissiveTexture = t; h.disableLighting = true; h.disableDepthWrite = true;
    h.diffuseColor = new B.Color3(0, 0, 0); h.specularColor = new B.Color3(0, 0, 0);
    h.alphaMode = B.Engine.ALPHA_ADD; h.backFaceCulling = false;
    return h;
  });
  halo.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
  halo.parent = worldRoot; halo.isPickable = false; /* nie na krabici: jej natočenie by žiaru stočilo nabok */
  halo.metadata = { shootable: false };
  G.bonuses.push({ x: x, z: z, at: at, halo: halo });
}
/* Pri dome, v meste alebo pri lese; ďaleko od štartu aj od seba. */
function placeBonuses() {
  G.bonuses = [];
  if (G.mission.id === "duel") return;
  var want = MAP.bonuses != null ? MAP.bonuses : 2, city = MAP.city, spots = [], i;
  (MAP.farms || []).forEach(function (f) { spots.push([f[0], f[1], 9, 15]); });
  (MAP.forests || []).forEach(function (f) { spots.push([f[0], f[1], 0, f[2] * 0.8]); });
  for (i = 0; city && i < (city.narrow ? 60 : 4); i++) /* bočná ulica medzi dvoma križovatkami */
    spots.push([city.x + (Math.floor(Math.random() * city.cols) - (city.cols - 1) / 2) * 24,
      city.z + (Math.floor(Math.random() * (city.rows + 1)) - city.rows / 2) * 24, 0, 2]);
  for (var tries = 0; tries < 400 && G.bonuses.length < want; tries++) {
    var s = spots[Math.floor(Math.random() * spots.length)], a = Math.random() * 6.3, r = s[2] + Math.random() * (s[3] - s[2]);
    var x = s[0] + Math.sin(a) * r, z = s[1] + Math.cos(a) * r, h = terrainH(x, z);
    if (city && city.narrow && !inCity(x, z, -10)) continue;
    if (Math.abs(x) > MAP.w / 2 - 30 || Math.abs(z) > MAP.d / 2 - 30 || h < 1.1 || h > 20) continue;
    if (!dryStreet(x, z) || routeDist(x, z) < 12 || buildingBlock(x, z, 3)) continue;
    if (Math.hypot(x - MAP.start[0], z - MAP.start[1]) < 90) continue;
    if (G.bonuses.some(function (b) { return Math.hypot(b.x - x, b.z - z) < 110; })) continue;
    if (G.rocks.some(function (k) { return Math.hypot(k.x - x, k.z - z) < k.r + 5; })) continue;
    if (G.destructibles.some(function (d) { return d.type === "tree" && Math.hypot(d.x - x, d.z - z) < 4; })) continue;
    if (props.some(function (p) { return Math.hypot(p.mesh.position.x - x, p.mesh.position.z - z) < (p.d || 3); })) continue;
    bonusBox(x, z);
  }
}
function updateBonuses() {
  if (!G.bonuses.length) return;
  var beat = Math.pow(0.5 + 0.5 * Math.sin(performance.now() / 260), 3);
  bonusSignal().emissiveColor.set(0.1 + 0.25 * beat, 0.7 + 1.3 * beat, 0.3 + 0.6 * beat);
  worldMat("bonusHalo").alpha = 0.12 + 0.7 * beat;
  G.bonuses.forEach(function (b) { /* žiara visí medzi majákom a kamerou, inak by krabicu preťala */
    var lamp = b.at.position.add(new B.Vector3(0, 1.35, 0));
    b.halo.setAbsolutePosition(lamp.add(camera.position.subtract(lamp).normalize().scale(1.3)));
  });
  if (G.over || G.power !== "on") return;
  G.bonuses = G.bonuses.filter(function (b) {
    if (Math.hypot(b.x - G.px, b.z - G.pz) > 1.2 + 1.9 * G.mech.scale) return true;
    takeBonus();
    burst(b.at.position.add(new B.Vector3(0, 1.2, 0)), 40, new B.Color4(0.4, 1, 0.6, 1), new B.Color4(0.1, 0.7, 0.35, 1), 6, 0.6, 0.8, 1);
    b.at.dispose(false, false);
    b.halo.dispose(false, false);
    return false;
  });
}
function takeBonus() {
  tone(660, 0.14, "sine", 0.06, 990);
  setTimeout(function () { tone(990, 0.2, "sine", 0.06, 1480); }, 130);
  if ((G.torsoJam != null || G.hp < G.hpMax * BONUS_HURT) && repairPlayer(BONUS_REPAIR)) return;
  var low = [];
  G.loadout.forEach(function (w, i) { if (w && G.wInt[i] > 0 && G.upg[i] < 2) low.push(i); });
  if (low.length) {
    var i = low[Math.floor(Math.random() * low.length)];
    G.upg[i]++;
    buildWeapHUD();
    showMsg(WEAPONS[G.loadout[i]].name + T.hud_mk + ["I", "II", "III"][G.upg[i]], slotSideLabel(i));
  } else if (!repairPlayer(BONUS_REPAIR)) {
    G.boost += BONUS_SPEED;
    showMsg(T.bonus_rychlost + Math.round(G.boost * 100) + " %", "");
  }
}
/* Opraví podiel k zo všetkého, čo ešte drží; odtrhnuté časti a zničené
   zbrane nie. Vráti false, keď nebolo čo opraviť. */
function repairPlayer(k) {
  var fixed = G.hp < G.hpMax - 0.5, hp0 = G.hp;
  function fix(now, max) {
    if (now >= max * 0.995) return now;
    fixed = true;
    return Math.min(max, now + max * k);
  }
  Object.keys(G.parts).forEach(function (p) { if (G.parts[p] > 0) G.parts[p] = fix(G.parts[p], 1); });
  G.wInt.forEach(function (v, i) { if (G.loadout[i] && v > 0) G.wInt[i] = fix(v, 100); });
  G.legWear = 1 - fix(1 - G.legWear, 1);
  if (G.torsoJam != null) { G.torsoJam = null; fixed = true; }
  G.hp = Math.min(G.hpMax, G.hp + G.hpMax * k);
  if (fixed) showMsg(G.hp - hp0 >= 1 ? "+" + Math.round(G.hp - hp0) + T.combat_hp_oprava : T.bonus_oprava, "");
  return fixed;
}

/* ============================================================
   STEEL LEGION — radar.js
   Radar vpravo hore. Kruh je presne dosah senzora mecha (vypnutý
   mech počúva na polovicu) a hore je vždy smer pohľadu. Čo je v
   kruhu, to vidno. Čo je ďalej, ukáže len šípka na okraji, a aj to
   iba keď o tom hráč vie: ciele misie, nepriateľ, ktorého ešte drží
   tracking, miesto, kde ho senzor naposledy videl, a krabice, okolo
   ktorých už išiel. Nič iné na okraji byť nesmie.
   ============================================================ */
"use strict";

var radarCtx = document.getElementById("radarScreen").getContext("2d");
var RADAR_OUT = 75, RADAR_IN = 61;  /* polomer obrazovky a kruhu dosahu, medzi nimi je okraj so šípkami */
var RADAR_KEEP = 30;                /* s: ako dlho si pamätá miesto strateného nepriateľa */
var ALARM_ON = 5, ALARM_FADE = 5;    /* s: výstraha po štarte cudzieho reaktora svieti a potom zhasína */
var RADAR_COL = { enemy: "#ff5347", fallen: "#ffb000", alarm: "#ffe000", goal: "#ffb000", crate: "#53ff9a", friend: "#ffe9a0" }, RADAR_HOUSE = "#d9c98c";

function updateRadar(dt) {
  var r = G.radar || (G.radar = { scanT: 0, drawT: 0, range: playerSensorRange(), near: [], crates: [] });
  if ((r.scanT -= dt) < 0) { r.scanT = 0.18; scanRadar(r); }
  if ((r.drawT -= dt) < 0) { r.drawT = 0.03; drawRadar(r); }
}
/* čo senzor práve vidí a čo si z toho treba zapamätať */
function scanRadar(r) {
  var range = playerSensorRange(), on = G.power !== "boot";
  function within(o) { return Math.hypot(o.x - G.px, o.z - G.pz) <= range; }
  r.near = G.destructibles.filter(function (d) {
    return d.type === "building" && !d.dead && Math.hypot(d.x - G.px, d.z - G.pz) < range + d.radius;
  });
  var found = null; /* kto na radare nebol ani ako stopa, ohlási sa sonarom */
  G.enemies.forEach(function (e) {
    e.onRadar = on && sensorContact(e);
    if (!e.onRadar) return;
    if (!e.radarSpot || G.elapsed - e.radarSpot.t > RADAR_KEEP) found = e;
    e.radarSpot = { x: e.x, z: e.z, t: G.elapsed };
    if (e.powerState !== "boot" && !(e.flareT > 0)) return;
    if (!e.alarm || G.elapsed - e.alarm.t > ALARM_ON + ALARM_FADE) e.alarm = { t: G.elapsed };
    e.alarm.x = e.x; e.alarm.z = e.z;
  });
  if (found) sndSonar(new B.Vector3(found.x, camera.position.y, found.z));
  if (!on) return;
  (G.guards || []).forEach(function (d) { if (within(d)) d.known = true; });
  /* krabica ostáva v pamäti, kým ju hráč nezoberie alebo kým sa nevráti a neuvidí, že tam už nie je */
  G.bonuses.forEach(function (b) { if (within(b) && r.crates.indexOf(b) < 0) r.crates.push(b); });
  r.crates = r.crates.filter(function (b) { return !within(b) || G.bonuses.indexOf(b) >= 0; });
}
/* kam sa v misii ide: [x, z]; vlajky a vozidlá konvoja majú vlastné značky */
function radarGoals() {
  var sp = G.special, m = G.mission, out = [];
  if (sp && !sp.flags && sp.x != null) out.push(sp.phase ? [sp.homeX, sp.homeZ] : [sp.x, sp.z]);
  if (G.convoyHall && !G.convoyHall.dead && m.id === "convoy") out.push([G.convoyHall.x, G.convoyHall.z]);
  return out;
}
function drawRadar(r) {
  var c = radarCtx, passive = G.power === "off", boot = G.power === "boot", flare = bootFlareMul();
  r.range += (playerSensorRange() - r.range) * 0.2; /* vypnutie a dážď kruh plynule priblížia */
  var sc = RADAR_IN / r.range, yaw = G.heading - G.torso + (G.camOrbit || 0), sn = Math.sin(yaw), cs = Math.cos(yaw);
  function disc(rad) { c.beginPath(); c.arc(0, 0, rad, 0, 7); }
  /* bod sveta na radare: poloha od stredu, smer a či je v kruhu */
  function spot(x, z) {
    var dx = x - G.px, dz = z - G.pz, right = dx * cs - dz * sn, up = dx * sn + dz * cs;
    return { x: right * sc, y: -up * sc, a: Math.atan2(right, up), inside: Math.hypot(dx, dz) <= r.range };
  }
  /* tmavý obrys drží značky od seba, aj keď ležia na sebe */
  function outline() { c.save(); c.strokeStyle = "#060a08"; c.lineWidth = 2.4; c.stroke(); c.restore(); c.fill(); }
  var taken = [];
  function arrow(a, col) {
    c.save(); c.rotate(a); c.translate(0, -68); c.fillStyle = col;
    c.beginPath(); c.moveTo(0, -5.5); c.lineTo(5, 4); c.lineTo(-5, 4); c.closePath(); outline(); c.restore();
  }
  /* v kruhu tvar, mimo neho šípka alebo vlastný znak far; far = false: mimo kruhu nič */
  function mark(x, z, col, shape, far) {
    var p = spot(x, z), here = p.inside && !boot;
    if (!here && far === false) return;
    if (!here) taken.push(p.a);
    if (!here && !far) { arrow(p.a, col); return; }
    c.save(); c.translate(here ? p.x : Math.sin(p.a) * 68, here ? p.y : -Math.cos(p.a) * 68);
    c.fillStyle = c.strokeStyle = col; (here ? shape : far)(); c.restore();
  }
  /* nepriateľ naštartoval reaktor: výstražný trojuholník na okraji, v kruhu
     aj za ním. Ukazuje na miesto štartu, nie na mecha, ktorý už odišiel. */
  function alarm(m) {
    var a = spot(m.x, m.z).a, alpha = 1 - (G.elapsed - m.t - ALARM_ON) / ALARM_FADE;
    if (alpha <= 0) return;
    taken.push(a);
    c.save(); c.globalAlpha = Math.min(1, alpha); c.translate(Math.sin(a) * 66, -Math.cos(a) * 66); c.lineJoin = "round"; c.fillStyle = RADAR_COL.alarm;
    c.beginPath(); c.moveTo(0, -8.5); c.lineTo(9, 7); c.lineTo(-9, 7); c.closePath(); outline();
    c.fillStyle = "#10160f"; c.fillRect(-1.1, -3.6, 2.2, 5.6); c.fillRect(-1.1, 3.4, 2.2, 2.2); c.restore();
  }
  function box() { c.beginPath(); c.rect(-3, -3, 6, 6); outline(); }
  function plus() {
    c.beginPath();
    [[-2, -6], [2, -6], [2, -2], [6, -2], [6, 2], [2, 2], [2, 6], [-2, 6], [-2, 2], [-6, 2], [-6, -2], [-2, -2]]
      .forEach(function (p) { c.lineTo(p[0], p[1]); });
    c.closePath(); outline();
  }
  function dot() { disc(3.6); outline(); }

  c.setTransform(2, 0, 0, 2, RADAR_OUT * 2, RADAR_OUT * 2);
  c.clearRect(-RADAR_OUT, -RADAR_OUT, RADAR_OUT * 2, RADAR_OUT * 2);
  c.fillStyle = "rgba(6,10,8,.9)"; disc(RADAR_OUT); c.fill();
  c.fillStyle = passive ? "#1a1608" : "#0b1d13"; disc(RADAR_IN); c.fill();
  c.save(); disc(RADAR_IN); c.clip();
  if (!boot) {
    c.save(); c.rotate(-yaw); radarGround(c, r, sc); c.restore();
    /* výsek, ktorý je práve na obrazovke */
    var half = Math.PI / 2 - Math.atan(Math.tan(camera.fov / 2) * engine.getAspectRatio(camera));
    c.fillStyle = "rgba(190,255,200,.07)";
    c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, RADAR_IN, -Math.PI + half, -half); c.fill();
    /* lúč antény: pasívny radar nič nevysiela, len počúva */
    if (!passive) for (var i = 0, a0 = performance.now() / 420; i < 12; i++) {
      c.fillStyle = "rgba(110,255,150," + (0.2 * (1 - i / 12)).toFixed(3) + ")";
      c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, RADAR_IN, a0 - (i + 1) * 0.07, a0 - i * 0.07); c.fill();
    }
  }
  c.restore();
  c.lineWidth = 1; c.strokeStyle = passive ? "rgba(255,176,0,.2)" : "rgba(55,224,200,.2)"; disc(RADAR_IN / 2); c.stroke();
  c.lineWidth = 1.4; c.strokeStyle = passive ? "rgba(255,176,0,.8)" : "rgba(55,224,200,.75)"; disc(RADAR_IN); c.stroke();
  if (flare > 1.02) { /* výboj štartu reaktora svieti ďaleko za kruh, preto žiari okraj */
    c.lineWidth = (RADAR_OUT - RADAR_IN) * Math.min(1, flare - 1); c.strokeStyle = "rgba(255,140,40,.6)";
    disc(RADAR_IN + c.lineWidth / 2); c.stroke();
  }
  c.save(); c.rotate(-yaw); c.lineWidth = 1; c.strokeStyle = "rgba(200,220,230,.45)"; c.beginPath();
  for (var k = 1; k < 12; k++) {
    var t = k * Math.PI / 6, l = k % 3 ? 3 : 6;
    c.moveTo(Math.sin(t) * RADAR_OUT, -Math.cos(t) * RADAR_OUT); c.lineTo(Math.sin(t) * (RADAR_OUT - l), -Math.cos(t) * (RADAR_OUT - l));
  }
  c.stroke(); c.restore();
  c.textAlign = "center"; c.textBaseline = "middle"; c.font = "bold 10px sans-serif";

  /* vrstvy odspodu: misia, potom vlastní a krabice, navrchu nepriatelia.
     celé mesto ako cieľ: v kruhu ho ukážu samotné domy */
  if (MAP.city && (G.mission.id === "city" || G.mission.guard))
    mark(MAP.city.x, MAP.city.z, RADAR_COL.goal, function () {});
  radarGoals().forEach(function (g) {
    mark(g[0], g[1], RADAR_COL.goal, function () { c.rotate(Math.PI / 4); c.beginPath(); c.rect(-4, -4, 8, 8); outline(); });
  });
  if (G.special && G.special.flags) G.special.flags.forEach(function (f) {
    if (f.busy && performance.now() % 600 < 250) return; /* bliká, kým ju niekto berie */
    function sign() { c.beginPath(); c.rect(-5.5, -5.5, 11, 11); outline(); c.fillStyle = "#10160f"; c.fillText(f.name, 0, 0.5); }
    mark(f.x, f.z, (f.mine ? FLAG_LOOK.mine : FLAG_LOOK.theirs)[1], sign, sign);
  });
  (G.convoy || []).forEach(function (v) {
    mark(v.x, v.z, v.dead ? "#8a4a3e" : v.arrived ? "#8dff6a" : RADAR_COL.friend, box, v.dead ? false : null);
  });
  r.crates.forEach(function (b) { mark(b.x, b.z, RADAR_COL.crate, box, plus); });
  /* strážna veža je nepriateľ, len kým na nej niekto stojí; prázdna je obyčajná stavba */
  (G.guards || []).forEach(function (d) {
    var manned = d.guard && !d.guard.dead && d.guard.perch === d;
    if (d.known && !d.dead) mark(d.x, d.z, manned ? RADAR_COL.enemy : RADAR_HOUSE, box, manned ? null : false);
  });
  G.enemies.forEach(function (e) {
    if (e.dead) return;
    var s = e.radarSpot;
    if (e.onRadar) mark(e.x, e.z, e.fallen ? RADAR_COL.fallen : RADAR_COL.enemy, dot);
    else if (s && G.elapsed - s.t < RADAR_KEEP) { /* kde bol naposledy; kam odišiel, radar nevie */
      c.globalAlpha = 0.75 * (1 - (G.elapsed - s.t) / RADAR_KEEP) + 0.15;
      mark(s.x, s.z, RADAR_COL.enemy, function () { c.lineWidth = 1.4; disc(3.6); c.stroke(); });
      c.globalAlpha = 1;
    }
  });

  G.enemies.forEach(function (e) { if (e.alarm && !e.dead) alarm(e.alarm); });
  /* sever: kompasová šípka, polovica svetlá a polovica tmavá; ustúpi značke, ktorá tam ukazuje */
  if (!taken.some(function (a) { return Math.cos(a + yaw) > 0.97; })) {
    c.save(); c.rotate(-yaw); c.translate(0, -68);
    [[-1, "#fff"], [1, "#7d8f99"]].forEach(function (half) {
      c.fillStyle = half[1]; c.beginPath(); c.moveTo(0, -7); c.lineTo(half[0] * 5, 6); c.lineTo(0, 3); c.closePath(); c.fill();
    });
    c.restore();
  }

  /* ja: trojuholník je veža, čiarka nohy */
  var live = G.power === "on";
  c.save(); c.rotate(G.heading - yaw); c.strokeStyle = live ? "#8dff6a" : "#7a8a94"; c.lineWidth = 2.4;
  c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -10); c.stroke(); c.restore();
  c.save(); c.rotate(G.heading - G.torso - yaw); c.fillStyle = live ? "#fff" : "#7a8a94";
  c.beginPath(); c.moveTo(0, -6); c.lineTo(4, 5); c.lineTo(-4, 5); c.closePath(); c.fill(); c.restore();
  if (boot) {
    c.fillStyle = "rgba(4,8,10,.55)"; disc(RADAR_IN); c.fill();
    c.fillStyle = "#ffb000"; c.font = "bold 14px sans-serif"; c.fillText(T.radar_start, 0, 0);
  }
  var cap = document.querySelector("#radarWrap .cap"), txt = passive ? T.radar_pasivny + playerPassive() + " m"
    : flare > 1.02 ? T.radar_vyboj + Math.round(playerSensor() * flare) + " m" : T.input_senzor + playerSensor() + " m";
  if (cap && cap.textContent !== txt) cap.textContent = txt;
}
/* voda, plošiny, domy a hranica územia; plátno je otočené, stred je mech */
function radarGround(c, r, sc) {
  function X(x) { return (x - G.px) * sc; }
  function Z(z) { return (G.pz - z) * sc; }
  function rect(x, z, w, d) { c.fillRect(X(x - w / 2), Z(z + d / 2), w * sc, d * sc); }
  var lake = MAP.lake;
  if (lake) {
    c.fillStyle = "rgba(60,140,200,.45)";
    if (lake.river) rect(0, lake.z, MAP.w, lake.rz * 2);
    else { c.beginPath(); c.ellipse(X(lake.x), Z(lake.z), lake.rx * sc, lake.rz * sc, 0, 0, 7); c.fill(); }
  }
  if (MAP.plan) {
    c.fillStyle = "#7f95a2";
    DUBAI_PLATFORMS.forEach(function (p) { rect(p[0], p[1], 24, 24); });
    DUBAI_RAMPS.concat(DUBAI_BRIDGES).forEach(function (p) { rect(p[0], p[1], 12, p.length < 3 ? 24 : 12); });
  }
  c.fillStyle = RADAR_HOUSE;
  r.near.forEach(function (d) { rect(d.x, d.z, d.w, d.d); });
  c.strokeStyle = "rgba(255,255,255,.4)"; c.lineWidth = 1.2;
  c.strokeRect(X(-MAP.w / 2), Z(MAP.d / 2), MAP.w * sc, MAP.d * sc);
}

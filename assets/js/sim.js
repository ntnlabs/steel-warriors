/* ============================================================
   STEEL LEGION '89 — js/sim.js
   Simulácia: ukazovateľ torza, displeje kokpitu, deň/noc, animácia chôdze, pohyb hráča, AI nepriateľov, kamery, aktualizácia HUD.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- ukazovateľ otočenia torza voči nohám ----------
   Pohľad zhora na wireframe mecha: nohy pevne hore, trup sa otáča.
   Bez čísel — smer a veľkosť otočenia ukazuje tvar modelu a veľké
   šípky pod ním (▲ = trup v smere nôh, ◀/▶ = nabok, ▼ = dozadu). */
function torsoArrows(torsoDeg) {
  var a = Math.abs(torsoDeg);
  if (a < 4) return "▲";
  if (a > 140) return "▼";
  var side = torsoDeg > 0 ? "◀" : "▶";
  return a < 25 ? side : a < 60 ? side + side : side + side + side;
}
var tdArcCache = "";
function updateTorsoDial(force) {
  var dial = document.getElementById("torsoDial");
  if (!dial || !G) return;
  var limitDeg = G.mech.twist;
  var arcKey = String(limitDeg);
  if (force || tdArcCache !== arcKey) {
    tdArcCache = arcKey;
    var a0 = (-limitDeg - 90) * Math.PI / 180, a1 = (limitDeg - 90) * Math.PI / 180;
    var r = 43;
    var x0 = 50 + Math.cos(a0) * r, y0 = 50 + Math.sin(a0) * r;
    var x1 = 50 + Math.cos(a1) * r, y1 = 50 + Math.sin(a1) * r;
    document.getElementById("tdArc").setAttribute("d",
      "M " + x0.toFixed(1) + " " + y0.toFixed(1) +
      " A " + r + " " + r + " 0 " + (limitDeg > 90 ? 1 : 0) + " 1 " +
      x1.toFixed(1) + " " + y1.toFixed(1));
    /* dorazy: krátke radiálne čiarky na oboch koncoch oblúka */
    [[a0, "tdStopL"], [a1, "tdStopR"]].forEach(function (s) {
      var el = document.getElementById(s[1]);
      if (!el) return;
      el.setAttribute("x1", (50 + Math.cos(s[0]) * 37).toFixed(1));
      el.setAttribute("y1", (50 + Math.sin(s[0]) * 37).toFixed(1));
      el.setAttribute("x2", (50 + Math.cos(s[0]) * 48).toFixed(1));
      el.setAttribute("y2", (50 + Math.sin(s[0]) * 48).toFixed(1));
    });
  }
  var torsoDeg = G.torso * 57.3;
  document.getElementById("tdTorso").setAttribute("transform",
    "rotate(" + (-torsoDeg).toFixed(1) + " 50 50)");
  var jammed = G.torsoJam != null;
  /* veža na doraze: oblúk zosilnie, nech je vidno, že ďalej to nejde
     preto, lebo je na limite mecha — nie preto, lebo myš došla */
  var atLimit = !jammed && Math.abs(torsoDeg) >= limitDeg - 0.6;
  if (updateTorsoDial._atLimit !== atLimit) {
    updateTorsoDial._atLimit = atLimit;
    var arcEl = document.getElementById("tdArc");
    arcEl.setAttribute("stroke", atLimit ? "rgba(255,176,0,.95)" : "rgba(255,176,0,.35)");
    arcEl.setAttribute("stroke-width", atLimit ? "6.5" : "4");
  }
  dial.classList.toggle("jammed", jammed);
  document.getElementById("tdRing").setAttribute("stroke", jammed ? "#ff5347" : "#5b7a94");
  var lbl = document.getElementById("tdLabel");
  var txt = jammed ? T.sim_pas : torsoArrows(torsoDeg);
  if (lbl.textContent !== txt) lbl.textContent = txt;
}

/* ---------- tabuľky v kokpite (3D, z laboratória) ---------- */
function drawCockpitScreens3D(e) { /* e = G.targetView alebo null */
  if (typeof screenL === "undefined") return;
  var armorPct = Math.round(G.hp / G.hpMax * 100);
  var weapons = mech.weapons || [];
  var ownRows = [
    [T.armor, armorPct + T.percent, armorPct < 35 ? "#ff7a5c" : undefined],
    [T.heat, G.overheated ? T.input_offline : Math.round(clamp(G.heat, 0, 100)) + T.percent,
      G.overheated || G.heat >= 90 ? "#ff7a5c" : G.heat >= 70 ? "#ffb000" : undefined],
    [T.hangar_rychlost, Math.round(groundPace(G) * 3.6) + " km/h"],
    [T.part_torso, G.torsoJam != null ? T.sim_pas : torsoArrows(G.torso * 57.3),
      G.torsoJam != null ? "#ff7a5c" : undefined]
  ];
  var targetRows, corner = "";
  if (e) {
    corner = e.dist;
    targetRows = [
      [e.pilot || T.sim_mech, e.name],
      [T.armor, Math.ceil(e.hp * 100) + T.percent, e.hp < .35 ? "#ff7a5c" : undefined]
    ];
    targetRows = targetRows.concat(e.weapons); /* zbrane po dve v riadku */
    targetRows.push([T.sim_stav, e.state, e.live ? undefined : "#ffb000"]);
  } else targetRows = [[T.sim_stav, T.input_bez_ciela],
    [T.input_senzor.trim(), playerSensorRange() + " m"]];
  /* jeden displej (Locust): s cieľom patrí celý cieľu, aj nadpisom */
  if (playerDef.cockpit.screens !== 1 || !e)
    drawScreen(screenL, playerDef.name, ownRows, playerDef.cockpit.accent);
  if (playerDef.cockpit.screens !== 1 || e)
    drawScreen(playerDef.cockpit.screens === 1 ? screenL : screenR, T.sim_ciel, targetRows,
      e && !e.live ? "#8f7452" : "#ffa642", corner); /* bez kontaktu zašednutý */
}
var SKY_PRESETS=null;
function skyPreset(h){
  // kľúčové snímky dňa: [hodina, top, mid, horizonFog, sunFarba, slnkoIntenzita, hemi]
  if(!SKY_PRESETS)SKY_PRESETS=[
    [0,  0x02040c,0x060b18,0x0a0f1c,0x8fb4ff,0,   .05],
    [4.5,0x040818,0x0c162e,0x161e30,0x8fb4ff,0,   .07],
    [6,  0x2e4a7a,0xe08a4e,0xf2b078,0xff9a4a,.35, .34],
    [7.5,0x3d74b8,0x9fc4e8,0xd8e4ea,0xffd9a0,.95, .62],
    [12, 0x2f6fc4,0x8ec2ee,0xcfe4f2,0xfff0c8,1.3, .78],
    [16.5,0x3570b4,0x94bfe4,0xd4e2ea,0xffe6b0,1.15,.7],
    [18, 0x2c4470,0xd97a44,0xeda06a,0xff8a3a,.4,  .36],
    [19.5,0x050a1c,0x101a30,0x181e30,0x8fb4ff,.02,.08],
    [24, 0x02040c,0x060b18,0x0a0f1c,0x8fb4ff,0,   .05]
  ];
  var a=SKY_PRESETS[0],b=SKY_PRESETS[SKY_PRESETS.length-1];
  for(var i=0;i<SKY_PRESETS.length-1;i++){ if(h>=SKY_PRESETS[i][0]&&h<=SKY_PRESETS[i+1][0]){ a=SKY_PRESETS[i]; b=SKY_PRESETS[i+1]; break; } }
  var t=(h-a[0])/Math.max(.001,b[0]-a[0]);
  function L(x,y){ return B.Color3.Lerp(B.Color3.FromHexString('#'+x.toString(16).padStart(6,'0')),B.Color3.FromHexString('#'+y.toString(16).padStart(6,'0')),t); }
  return {top:L(a[1],b[1]),mid:L(a[2],b[2]),fog:L(a[3],b[3]),sun:L(a[4],b[4]),sunI:a[5]+(b[5]-a[5])*t,hemi:a[6]+(b[6]-a[6])*t};
}
/* ---------- DEŇ / NOC v Babylone ---------- */
function updateSky() {
  var h = G.time, sunA = ((h - 6) / 12) * Math.PI;
  var elev = Math.sin(sunA), P = skyPreset(h), dayF = clamp(elev, 0, 1);
  var hz = hazeNow(), mist = hz.mist, wet = hz.rain || 0, zap = storm.light;
  function flashed(c, k) { return zap ? B.Color3.Lerp(c, new B.Color3(0.72, 0.8, 1), Math.min(1, zap) * k) : c; }
  P.sunI *= (1 - 0.4 * mist) * (1 - 0.5 * wet);
  var toSun = new B.Vector3(Math.cos(sunA) * 260, Math.max(elev * 240, 16), -120);
  /* Mesiac svieti tým istým svetlom ako slnko (aj s tieňmi), keď ho v noci
     prevýši. Pri nove alebo pod obzorom takmer nič — tma je tma. */
  var toMoon = null, moonI = 0, sunI = 0.03 + P.sunI * 2.1, moonCol = new B.Color3(0.80, 0.87, 1);
  if (moonMesh) {
    var mA = sunA - moonMesh.userData.lag, dark = clamp(-elev * 2.5, 0, 1);
    toMoon = new B.Vector3(Math.cos(mA) * 700, Math.sin(mA) * 520, 240).normalize();
    moonI = (1.2 - 0.6 * mist) * moonMesh.userData.light * dark * clamp(toMoon.y * 6, 0, 1);
    moonMesh.position.copyFrom(toMoon.scale(740));
    moonMesh.material.alpha = dark * (1 - 0.6 * mist);
    moonMesh.setEnabled(dark > 0 && toMoon.y > -0.05);
    var lit = new B.Vector3(Math.cos(sunA) * 260, elev * 240, -120);
    lit = lit.subtract(toMoon.scale(B.Vector3.Dot(lit, toMoon))).normalize();
    moonMesh.rotationQuaternion = B.Quaternion.RotationQuaternionFromAxis(
      lit, B.Vector3.Cross(toMoon, lit), toMoon);
  }
  /* v hmle sa obloha zatiahne do farby oparu na krajine, v noci ju presvetlí
     mesiac; inak je opar tmavší ako obloha a horizont vystupuje */
  var fogCol = P.fog.toLinearSpace(), top = P.top, mid = P.mid, bot = P.fog;
  if (mist) {
    fogCol = B.Color3.Lerp(fogCol, P.fog, mist * (0.06 + 0.24 * Math.max(dayF, moonI))).scale(1 - 0.3 * wet);
    top = B.Color3.Lerp(top, fogCol, mist * 0.85);
    mid = B.Color3.Lerp(mid, fogCol, mist * 0.95);
    bot = B.Color3.Lerp(bot, fogCol, clamp(mist * 2, 0, 1));
  }
  fogCol = flashed(fogCol, 0.4); top = flashed(top, 0.6); mid = flashed(mid, 0.6); bot = flashed(bot, 0.4); /* blesk */
  if (skyMat) {
    skyMat.setColor3("top", top); skyMat.setColor3("mid", mid);
    skyMat.setColor3("bot", bot);
    skyMat.setColor3("sunCol", P.sun.clone().scale((0.06 + dayF * 1.14) * (1 - 0.7 * mist)));
    skyMat.setVector3("sunDir",
      new B.Vector3(Math.cos(sunA) * 0.82, Math.max(elev, -0.25), -0.42).normalize());
  }
  if (sunFlare) {
    sunFlare.dir.copyFromFloats(Math.cos(sunA) * 0.82, elev, -0.42).normalize();
    sunFlare.tint.copyFrom(P.sun);
    sunFlare.power = clamp(elev * 8, 0, 1) * (1 - mist) * clamp(1 - wet * 4, 0, 1) * clamp(1.25 - 0.5 * hz.fog, 0, 1)
      * (1 - cloudAt(sunFlare.dir)); /* oblak pred slnkom odlesky zhasne */
  }
  if (skyDome) skyDome.position.set(camera.position.x, 0, camera.position.z);
  /* oblaky: cez deň biele, na úsvite a súmraku do farby slnka, v noci ich
     vidno len v svetle mesiaca */
  var day = clamp(elev * 3 + 0.8, 0, 1), cloudLit = B.Color3.Lerp(P.sun, new B.Color3(1, 1, 1), 0.25 + 0.6 * dayF)
    .scale(0.95 * day).add(moonCol.scale(moonI * 0.16));
  if (wet) cloudLit = B.Color3.Lerp(cloudLit,
    B.Color3.Lerp(cloudLit.scale(0.55), fogCol, 0.3 + 0.5 * wet), clamp(wet * 3, 0, 1)); /* dažďové mraky sú sivé */
  cloudLit = flashed(cloudLit, 0.8);
  lightClouds(cloudLit, B.Color3.Lerp(mid, P.fog, 0.6).scale((0.35 + 0.35 * dayF) * (1 - 0.3 * wet)), mid,
    moonI > sunI ? toMoon : new B.Vector3(Math.cos(sunA) * 0.82, elev, -0.42).normalize());
  scene.fogColor.copyFrom(fogCol.toGammaSpace());
  scene.fogDensity = (0.0018 - dayF * 0.0005) * weatherMul(G.mech, "fog"); /* večer a v noci hustejší, ale mech na 450 m vidno (okrem hmly a dažďa) */
  thickenRain(); soakGround();
  lightRain(B.Color3.Lerp(fogCol, P.fog, 0.5).scale(1.5).add(moonCol.scale(moonI * 0.05)));
  scene.clearColor = new B.Color4(bot.r, bot.g, bot.b, 1);
  var byMoon = moonI > sunI, toLight = byMoon ? toMoon.scale(260) : toSun;
  sun.position.set(G.px + toLight.x, Math.max(toLight.y, 16) + 40, G.pz + toLight.z);
  sun.direction = toLight.scale(-1).normalize();
  updateTreeShadows();
  sun.intensity = Math.max(0.03, Math.abs(sunI - moonI)); /* pri striedaní plynule cez tmu */
  sun.diffuse.copyFrom(byMoon ? moonCol : P.sun);
  sun.setEnabled(true);
  shadows.getShadowMap().refreshRate = elev > 0.02 || (byMoon && moonI > 0.1) ? 1 : 0;
  hemi.intensity = 0.10 + P.hemi * 1.5 + moonI * 0.06 + zap * (1.6 - 0.9 * dayF);
  if (MAP.plan) hemi.intensity += 0.5 * clamp(-elev * 3, 0, 1); /* svetlá veľkomesta */
  hemi.diffuse.copyFrom(flashed(B.Color3.Lerp(P.mid, new B.Color3(1, 1, 1), 0.35), 0.8));
  hemi.groundColor = B.Color3.FromHexString(elev > 0.1 ? "#4a5a3a" : "#1c2430");
  fill.intensity = Math.max(G && G.endCam ? 5 : 0, 0.04 + dayF * 0.89); /* kamerový fill v noci nesvieti, len pri záverečnej kamere */
  fill.diffuse.copyFrom(B.Color3.Lerp(P.fog, new B.Color3(1, 1, 1), 0.45));
  try { scene.environmentIntensity = 0.06 + dayF * 1.34; } catch (e) {}
  scene.ambientColor.set(0.03 + dayF * 0.41, 0.03 + dayF * 0.37, 0.035 + dayF * 0.325);
  /* priamo, nie cez exposure: to by pri každej zmene obehlo všetky materiály
     krát všetky objekty mapy a v lese by snímka trvala aj 150 ms */
  if (renderPipe) renderPipe.imageProcessing.imageProcessingConfiguration._exposure = 0.8 + dayF * 0.24;
  if (starMesh) {
    starMesh.material.alpha = clamp(-elev * 2.4 - 0.05, 0, 0.95) * (1 - mist);
    starMesh.setEnabled(starMesh.material.alpha > 0); /* cez deň ich netreba kresliť */
  }
  if (waterMat) {
    waterMat.setVector3("sunDir", toLight.clone().normalize());
    /* odlesk zhasne, keď je slnko pod obzorom, a s mesiacom zase nabehne */
    waterMat.setColor3("sunCol", byMoon ? moonCol.scale(sun.intensity)
      : P.sun.clone().scale((0.25 + dayF) * clamp(1 + elev * 12, 0, 1)));
    waterMat.setColor3("deep", B.Color3.FromHexString(elev > 0.15 ? "#1d4e6e" : "#10283e"));
    waterMat.setColor3("skyCol", mid);
    waterMat.setColor3("hazeCol", fogCol);
    waterMat.setFloat("hazeDensity", scene.fogDensity);
    waterMat.setFloat("rain", wet);
  }
  var night = clamp(-elev + 0.35, 0, 1);
  if (!updateSky._t || performance.now() - updateSky._t > 450) {
    updateSky._t = performance.now();
    G.destructibles.forEach(function (d) {
      if (d.type === "building" && !d.dead && d.bodyMat)
        new B.Color3(0.85, 0.62, 0.3).scaleToRef(0.05 + night * 0.5, d.bodyMat.emissiveColor);
    });
    lightWindows(night); lightLamps(night);
    lightDubai(night, G.special && G.mission.id === "dubai" && G.special.phase > 0);
    B.Color3.FromHexString("#ffb340").scaleToRef(0.35 + night * 2.2, MAT.lampAmber.emissiveColor);
  }
  if (deep.on) soakSky();
  document.getElementById("clockTxt").textContent = fmtHour(h);
  document.getElementById("phaseTxt").textContent =
    phaseName(h) + (G.timePaused ? " · ⏸" : " · ×" + G.timeSpeed);
}

/* ---------- animácia mecha (chôdza z laboratória) ---------- */
/* ---------- chôdza: dlhý ťažký krok, nie slepačie krokovanie ----------
   Fáza sa odvodzuje z dĺžky kroku a rýchlosti (gaitAdvance), kadencia
   má strop podľa tonáže: ťažký mech kráča pomaly a z veľkej výšky.
   Kĺby nôh dopočíta stepLegs z miesta, kde má chodidlo stáť. */
function gaitAmp(speed) { return 0.56 * Math.tanh(Math.abs(speed) / 3.2); }
/* Úkrok (v dĺžkach modelu): o koľko sa každá noha rozkročí a koľko do
   strany prejde v postoji. Druhá noha ju len dostúpi, nikdy neprekročí. */
function sideStance(refs) { return 0.15 * (refs.thighLen + refs.shinLen); }
function sideWay(refs) { return 0.5 + 2 * sideStance(refs); }
function gaitStride(refs, speed, side) {
  /* Podlaha rozkyvu 0,44 rad: bez nej dĺžka kroku pri pomalej chôdzi
     klesala úmerne s rýchlosťou a kadencia (animácia aj zvuk krokov)
     zostávala rovnaká — vo vode mech drobčil rovnako rýchlo, len
     kratšími krokmi. S podlahou krok zostane dlhý a kadencia klesá
     s rýchlosťou: pomalšia chôdza = pomalšie kroky aj ich zvuk. */
  var stride = 2 * (refs.gaitL || 3) * Math.sin(Math.max(gaitAmp(speed), 0.44));
  return side ? Math.min(stride, sideWay(refs) * refs.gaitL / (refs.thighLen + refs.shinLen) * Math.abs(speed / side)) : stride;
}
function gaitAdvance(refs, speed, dt, side) {
  var sp = Math.abs(speed);
  if (sp < 0.02) return 0;
  var rate = Math.PI * sp / gaitStride(refs, speed, side);
  return (speed < 0 ? -1 : 1) * Math.min(rate, Math.PI * (refs.cadenceCap || 2.3)) * dt;
}
/* Točenie na mieste = presľapovanie: mech sa neotáča ako tank na
   pásoch, nohy striedavo prekladá. Uhlová rýchlosť sa prepočíta na
   ekvivalentnú rýchlosť chôdze (krok asi každých 45° otočenia),
   takže animácia, zvuk krokov aj prach bežia tou istou cestou ako
   pri chôdzi. Pri rýchlej jazde príspevok slabne — tam nohy už
   kráčajú a točenie je len zmena smeru. Platí pre hráča aj
   nepriateľov symetricky. */
function turnStepSpeed(yawRate, scale, moveSpeed) {
  var blend = 1 - clamp(Math.abs(moveSpeed) / 4, 0, 1) * 0.75;
  return yawRate * 3.2 * (scale || 1) * blend;
}
/* Nohy: chodidlo v postoji stojí na mieste a mech prejde ponad neho,
   v prenose sa zdvihne a položí o krok ďalej. Bedro a koleno sa z toho
   dopočítajú (dve kosti, koleno podľa kneeDir), takže sa noha nešmýka
   pri chôdzi, cúvaní, úkroku ani pri otáčaní na mieste.
   go: move/side = rýchlosť dopredu/doprava (m/s), yaw = otáčanie
   (rad/s), sag = pokles trupu vypnutého mecha.
   Pri úkroku nohy kráčajú priamo do strany, panva sa neotáča: veža by
   inak musela byť voči nohám natočená viac, než jej mech dovolí. */
function stepLegs(refs, phase, speed, dt, cr, limp, amp, go) {
  var L1 = refs.thighLen, L2 = refs.shinLen, L = L1 + L2, scale = refs.gaitL / L;
  var g = refs.gait || (refs.gait = { dist: 0, side: 0, wide: 0, turn: 0, duty: 0.62, on: 0 });
  var move = go.move || 0, side = go.side || 0, v = Math.hypot(move, side), maxSide = sideWay(refs);
  var sp = Math.abs(speed), perSec = Math.min(sp / gaitStride(refs, speed, side), refs.cadenceCap || 2.3);
  var k = Math.min(1, dt * 6), moving = sp > 0.02;
  var dist = moving ? move / perSec / scale : 0, across = moving ? side / perSec / scale : 0;
  var turn = moving ? (go.yaw || 0) / perSec : 0;
  /* podiel kroku, keď je noha na zemi: pri behu menej než polovica */
  var duty = clamp(Math.min(0.52 * L / Math.max(0.01, Math.hypot(dist, across) + refs.hipX * Math.abs(turn)),
    maxSide / Math.max(0.01, 2 * Math.abs(across))), 0.3, 0.62);
  var wide = v > 0.1 ? sideStance(refs) * Math.abs(side) / v * Math.min(1, Math.abs(side)) : 0;
  g.dist += (dist - g.dist) * k; g.side += (across - g.side) * k; g.wide += (wide - g.wide) * k;
  g.turn += (turn - g.turn) * k;
  g.duty += (duty - g.duty) * k; g.on += (Math.min(1, sp / 0.7) - g.on) * k;
  g.step = Math.floor(phase / Math.PI + g.duty);
  var mo = refs.motion || {}, bend = refs.kneeDir, step = mo.step || 0.34;
  var run = mo.top ? clamp(sp / mo.top, 0, 1) : 0;
  /* panva: v pokluse nižšie, aby noha dočiahla; pri chôdzi najvyššie
     nad stojnou nohou, pri behu naopak v lete */
  var roll = Math.sin(phase) * 0.06 * (mo.roll || 1) * amp + limp * 0.07;
  var twist = Math.cos(phase) * 0.055 * amp;
  refs.pelvis.position.y = refs.pelvisY - 0.04
    - Math.max(0, refs.pelvisY - 0.47 - 0.90 * L) * g.on * (1 - cr)
    + (Math.abs(Math.cos(phase)) - 0.5) * (mo.bob || 0.12) * g.on * clamp((g.duty - 0.42) / 0.08, -1, 1)
    - limp * 0.16 - refs.crouchDrop * cr - (go.sag || 0);
  refs.pelvis.rotation.z = roll;
  refs.pelvis.rotation.y = twist;
  var edge = g.duty * Math.PI, waySide = clamp(2 * g.duty * g.on * g.side, -maxSide, maxSide);
  [refs.legL, refs.legR].forEach(function (leg, i) {
    var sd = i ? 1 : -1, ph = (phase + i * Math.PI) % (2 * Math.PI), at, lift = 0, pitch;
    if (ph > Math.PI) ph -= 2 * Math.PI; else if (ph < -Math.PI) ph += 2 * Math.PI;
    var way = 2 * g.duty * g.on * (g.dist - sd * refs.hipX * g.turn);
    var heel = clamp(way / L, 0, 1);
    if (Math.abs(ph) <= edge) { /* postoj */
      var q = (ph / edge + 1) / 2;
      at = 0.5 - q;
      pitch = heel * (0.35 * Math.pow(Math.max(0, q - 0.55) / 0.45, 2)
        - 0.16 * Math.max(0, 1 - q / 0.12));
    } else { /* prenos */
      var u = (ph > 0 ? ph - edge : ph + 2 * Math.PI - edge) / (2 * Math.PI - 2 * edge);
      at = u * u * (3 - 2 * u) - 0.5;
      lift = Math.sin(u * Math.PI) * (step + (mo.lift || 0) * run) * g.on;
      pitch = heel * (0.35 * (1 - u) * (1 - u) - 0.16 * u * u);
    }
    /* odraz cez špičku, došľap na pätu: členok sa pritom zdvihne */
    var arm = refs.footLen * (pitch > 0 ? 1.3 : -0.65);
    var h = refs.pelvis.position.y - 0.43 + sd * refs.hipX * roll - lift - arm * Math.sin(pitch);
    var z = way * (at - 0.12) + sd * refs.hipX * twist + arm * (1 - Math.cos(pitch));
    var x = waySide * at + sd * g.wide;
    var d = clamp(Math.hypot(h, z, x), 0.4 * L, 0.995 * L);
    var knee = bend * (Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1)));
    /* noha pokrčená v kolene sa v bedre vykloní do strany (out) a až potom dopredu (hip) */
    var len = L1 + L2 * Math.cos(knee), out = Math.asin(clamp(x / len, -0.9, 0.9));
    var hip = Math.atan2(-L2 * Math.sin(knee), len * Math.cos(out)) - Math.atan2(z, h);
    leg.hip.rotation.set(hip, clamp(2 * g.duty * g.on * g.turn, -1, 1) * at - twist, out - roll);
    leg.knee.rotation.x = knee;
    flatFoot(leg.foot.rotation, pitch - hip, -out, -knee);
  });
}
/* Chodidlo ostáva vodorovne: uhly, ktoré zrušia sklon bedra dopredu (a),
   do strany (b) a kolena (c). Bez úkroku je to len ich súčet. */
function flatFoot(rot, a, b, c) {
  if (Math.abs(b) < 1e-4) { rot.set(a + c, 0, 0); return; }
  var sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b), sc = Math.sin(c), cc = Math.cos(c);
  rot.set(Math.asin(clamp(sa * cb * cc + ca * sc, -1, 1)), Math.atan2(sa * sb, ca * cc - sa * cb * sc),
    Math.atan2(sb * cc, ca * cb * cc - sa * sc));
}
/* došľap: zvuk a prach presne vtedy, keď noha dopadne */
function footfall(refs) {
  var g = refs && refs.gait, hit = !!g && g.heard != null && g.step !== g.heard;
  if (g) g.heard = g.step;
  return hit;
}
/* Náklon trupu podľa jazdy (build.motion): v behu dopredu, pri prudkom
   brzdení krátko dozadu. Nakláňa sa v smere nôh, aj keď je veža otočená
   nabok. Zbrane, lampy ani pohľad pilota sa s ním nesklápajú. */
function leanTorso(refs, torsoYaw, dt, move) {
  var m = refs.motion, g = refs.gait;
  if (!m) return g;
  if (g.lastV == null) { g.lastV = move; g.run = 0; g.stop = 0; }
  if (dt > 0) {
    var brake = clamp((g.lastV - move) / dt / 20, 0, 1);
    g.stop += (brake - g.stop) * (1 - Math.exp(-dt / (brake > g.stop ? 0.09 : 0.21)));
    g.run += (clamp(move / m.top, 0, 1) - g.run) * Math.min(1, dt * 5);
    g.lastV = move;
  }
  var along = m.lean * g.run - (m.brake || 0) * g.stop;
  g.leanX = along * Math.cos(torsoYaw); g.leanZ = along * Math.sin(torsoYaw);
  return g;
}
/* RUKY PRI PAĽBE, rovnako u hráča aj nepriateľov: kým mech strieľa a ešte
   AIM_HOLD sekúnd potom, sa ruky nehúpu a každá hlaveň ukazuje presne tam,
   kam z nej strela letí, raketový pod teda do svojho oblúka.
   refs.aimK = 0 voľná chôdza, 1 zbrane držia cieľ. */
var AIM_HOLD = 2.5, GUN_TURN = 0.7; /* s; najväčšie vytočenie zbrane do strany (rad) */
var gunInv = new B.Matrix(), gunDir = new B.Vector3();
function freshNode(n) { if (n.parent) freshNode(n.parent); n.computeWorldMatrix(true); }
/* dirOf(mount) = smer strely zo zbrane na tom mounte, null = zbraň nestrieľa */
function aimGuns(refs, hot, dt, dirOf) {
  var was = refs.aimK || 0, k = refs.aimK = clamp(was + (hot ? dt / 0.08 : -dt / 0.6), 0, 1);
  if (!k && !was) return;
  refs.weapons.forEach(function (w) {
    var joint = w.elbow, dir = k ? dirOf(w.mount) : null, pod = w.kind === "shoulder";
    if (!dir) { joint.rotation.y = 0; if (pod) joint.rotation.x = 0; return; }
    freshNode(joint.parent);
    joint.parent.getWorldMatrix().invertToRef(gunInv);
    B.Vector3.TransformNormalToRef(dir, gunInv, gunDir);
    var rest = pod ? 0 : joint.rotation.x; /* rameno a lakeť už nastavil animateMech */
    joint.rotation.x = rest + (-Math.atan2(gunDir.y, Math.hypot(gunDir.x, gunDir.z)) - rest) * k;
    joint.rotation.y = clamp(Math.atan2(gunDir.x, gunDir.z), -GUN_TURN, GUN_TURN) * k;
    joint.computeWorldMatrix(true); w.node.computeWorldMatrix(true); w.muzzle.computeWorldMatrix(true);
  });
}
function animateMech(refs, phase, speed, limp, torsoYaw, pitch, recoil, armRaise,
    droopL, droopR, dt, crouch, go) {
  if (!refs || !refs.legL) return;
  var cr = crouch || 0; /* čupnutie 0..1: bedrá dozadu, kolená ohnuté, panva dole */
  var amp = Math.tanh(Math.abs(speed) / 3.2) * (1 - limp * 0.45);
  var swing = Math.sin(phase), swingR = -swing;
  var mo = refs.motion || {}, calm = amp * (1 - (refs.aimK || 0)), sway = mo.rigid ? 0 : calm;
  stepLegs(refs, phase, speed, dt, cr, limp, amp, go || {});
  refs.torso.rotation.y = torsoYaw; /* trup mieri nezávisle od nôh */
  var lean = leanTorso(refs, torsoYaw, dt, go && go.move || 0);
  var leanX = lean.leanX || 0;
  refs.tilt = pitch;
  refs.torso.rotation.x = refs.hunch + leanX - pitch + recoil + 0.10 * cr;
  refs.torso.rotation.z = Math.sin(phase + Math.PI / 2) * 0.028 * (mo.roll || 1) * calm + (lean.leanZ || 0);
  if (refs.armL.shoulder) {
    refs.armL.shoulder.rotation.x = -leanX - pitch * 0.65 + swingR * 0.17 * sway - (armRaise || 0) * 0.3;
    refs.armL.shoulder.rotation.z = 0.10 + (droopL || 0) * 0.3;
    refs.armL.elbow.rotation.x = -0.18 - Math.max(0, swing) * 0.1 * sway + (droopL || 0) * 0.35;
  }
  if (refs.armR.shoulder) {
    refs.armR.shoulder.rotation.x = -leanX - pitch * 0.65 + swing * 0.17 * sway - (armRaise || 0) * 0.55;
    refs.armR.shoulder.rotation.z = -0.10 - (droopR || 0) * 0.3;
    refs.armR.elbow.rotation.x = -0.18 - Math.max(0, swingR) * 0.1 * sway + (droopR || 0) * 0.35;
  }
  if (refs.antenna) refs.antenna.rotation.x = Math.sin(performance.now() * 0.004) * 0.05 * (0.4 + amp);
}
function emitterRates(ref, part, pct) {
  if (!ref) return;
  var slot = ensureEmitters(ref, part);
  if (!slot) return;
  var dmg = clamp(1 - pct, 0, 1);
  if (ref.sunk) pct = 1; /* pod vodou nehorí, len bublá (deep.js) */
  if (slot.smoke) slot.smoke.emitRate = pct < 0.62 ? (0.62 - pct) * 90 : 0;
  if (slot.fire) slot.fire.emitRate = pct < 0.34 ? (0.34 - pct) * 160 : 0;
}

/* ---------- hráč: pohyb, veža, teplo ---------- */
var SIDE_PACE = 0.5; /* úkrok: najviac polovica rýchlosti chôdze, ty aj nepriatelia */
/* ŠMYK NA MOKREJ ZEMI: spoločný pre hráča aj nepriateľov. Za sucha ide mech presne
   tam, kam kráčajú nohy (vx, vz v m/s). Na mokrej zemi vie za sekundu zmeniť
   pohyb najviac o grip m/s: pri rozbehu nohy prešmykujú, v zákrute ho vynáša
   von a po zabrzdení sa ešte dokĺže. Pomalý krok drží, beh nie. */
function moveOnGround(o, def, vx, vz, dt) {
  var slip = def.rainproof ? 0 : G.weather.slip, grip = 1 / slip;
  if (!slip) { o.velX = vx; o.velZ = vz; o.skid = 0; o.skidAt = G.elapsed; return; }
  if (!(G.elapsed - o.skidAt < 0.3)) o.velX = o.velZ = 0; /* prvý krok alebo po páde */
  o.skidAt = G.elapsed;
  var dx = vx - o.velX, dz = vz - o.velZ, d = Math.hypot(dx, dz);
  var k = d > grip * dt ? grip * dt / d : 1;
  o.velX += dx * k; o.velZ += dz * k;
  o.skid = d * (1 - k);
}
function groundPace(o) { return Math.hypot(o.velX || 0, o.velZ || 0); }
/* náraz do prekážky (px, pz = o koľko mecha vytlačila) kĺzanie zastaví */
function stopSkidAt(o, px, pz) {
  var p = Math.hypot(px, pz), into = p ? (o.velX * px + o.velZ * pz) / p : 0;
  if (o.skid && into < 0) { o.velX -= into * px / p; o.velZ -= into * pz / p; }
}
function skidSpray(o, x, z, dt) {
  if (o.skid > 1 && Math.random() < dt * 9) spawnDust(x, splashY(o, x, z), z, o.sunk ? "silt" : "water", 2, 0.8);
}
function updatePlayer(dt) {
  var k = G.keys, mechDef = G.mech;
  /* power down/up: vypnutý mech nereaguje na nič; počas štartu už veža
     mieri, ale pohyb a paľba čakajú na nabehnutie systémov */
  if (G.power === "boot") {
    G.bootT -= dt;
    if (G.bootT <= 0) {
      G.power = "on"; syncPowerBtn(); syncCrouchBtn();
      showMsg(T.sim_systemy_online, "", 1200);
      tone(880, .16, "sine", .05, 1320);
    }
  }
  if (G.bootFlareT > 0 && G.power !== "off")
    G.bootFlareT = Math.max(0, G.bootFlareT - dt);
  var powered = G.power === "on", canAim = G.power !== "off";
  G.droop += ((powered ? 0 : 1) - G.droop) * Math.min(1, dt * 2.2);
  /* čupnutie: ťažký stroj si sadá/vstáva asi pol sekundy — ale len
     zapnutý. Vypnutý aj štartujúci mech drží polohu presne tak, ako
     bola pri vypnutí, aj uprostred pohybu: nerobí nič. */
  if (powered) {
    G.crouchAmt += ((G.crouch ? 1 : 0) - G.crouchAmt) * Math.min(1, dt * 2.6);
    if (Math.abs(G.crouchAmt - (G.crouch ? 1 : 0)) < 0.01) G.crouchAmt = G.crouch ? 1 : 0;
  }
  var twistSpd = mechDef.twistRate || 1.1;
  var heading0 = G.heading; /* pre presľapovanie pri točení (A/D aj WW) */
  if (G.centerTorso && canAim && G.torsoJam == null && !mouseEdgeDir) {
    /* QQ/EE: torzo rýchlo späť na nohy; myš alebo ◀/▶ to zruší */
    var cStep = twistSpd * 2.4 * dt;
    if (Math.abs(G.torso) <= cStep) { G.torso = 0; G.centerTorso = false; }
    else G.torso -= Math.sign(G.torso) * cStep;
  } else if (jamFreeLook()) {
    /* zaseknutý pás: Q/E aj mobilné ◀/▶ rozhliadajú kamerou okolo
       mecha ako pri vypnutom mechovi, veža drží zaseknutý uhol */
    var jamOrbRate = twistSpd * 1.5;
    if (k["KeyQ"]) G.camOrbit -= dt * jamOrbRate;
    if (k["KeyE"]) G.camOrbit += dt * jamOrbRate;
    if (G.torsoTouch) G.camOrbit -= G.torsoTouch * dt * jamOrbRate;
    if (mouseEdgeDir) G.camOrbit -= mouseEdgeDir * dt * jamOrbRate;
  } else {
    if (canAim && k["KeyQ"]) G.torso = clamp(G.torso + dt * twistSpd, -torsoLimit(), torsoLimit());
    if (canAim && k["KeyE"]) G.torso = clamp(G.torso - dt * twistSpd, -torsoLimit(), torsoLimit());
    if (canAim && G.torsoTouch) G.torso = clamp(G.torso + G.torsoTouch * dt * twistSpd,
      -torsoLimit(), torsoLimit());
    /* kurzor pri okraji obrazovky bez pointer locku: veža točí ďalej
       rovnakou rýchlosťou ako Q/E až po skutočný limit mecha */
    if (canAim && mouseEdgeDir) {
      G.centerTorso = false; G.centerLegsAmt = 0;
      G.torso = clamp(G.torso + mouseEdgeDir * dt * twistSpd,
        -torsoLimit(), torsoLimit());
    }
  }
  /* WW: nohy sa otáčajú pod vežu tam, kam pozeráš (opak QQ/EE).
     Veža pritom drží smer pohľadu, takže mieridlo stojí a mech sa
     pod ním otáča. So zaseknutým pásom sa torzo voči nohám nehýbe:
     otáča sa celý mech ako jeden celok, relatívny zaseknutý uhol
     zostáva zachovaný a mieridlo sa posunie s mechom — WW torzo
     neodblokuje. Rýchlosť ako otáčanie A/D, len svižnejšia;
     poškodené nohy a čupnutie ju spomalia rovnako.
     Myš/Q/E/◀▶/A/D to rušia (vyššie a vo vstupe). */
  if (G.centerLegsAmt && (k["KeyQ"] || k["KeyE"] || G.torsoTouch || mouseEdgeDir
      || k["KeyA"] || k["KeyD"] || k["ArrowLeft"] || k["ArrowRight"]
      || Math.abs(G.joy.x) > 0.35)) G.centerLegsAmt = 0;
  if (G.centerLegsAmt && !powered) G.centerLegsAmt = 0; /* vypnutý mech nohami nehýbe */
  if (G.centerLegsAmt && powered) {
    var lStep = inGear("legs", mechDef.turn) * 0.85 * 1.6 * dt
      * (1 - G.legWear * 0.25) * (1 - 0.3 * G.crouchAmt);
    var dLeg = clamp(G.centerLegsAmt, -lStep, lStep);
    G.heading -= dLeg;
    if (G.torsoJam == null) G.torso -= dLeg; /* zaseknuté torzo drží uhol voči nohám */
    G.centerLegsAmt -= dLeg;
    if (Math.abs(G.centerLegsAmt) < 0.0001) G.centerLegsAmt = 0;
  }
  if (canAim && k["KeyR"]) G.pitch = clamp(G.pitch + dt * PITCH_RATE, PITCH_MIN, PITCH_MAX);
  if (canAim && k["KeyF"]) G.pitch = clamp(G.pitch - dt * PITCH_RATE, PITCH_MIN, PITCH_MAX);
  if (canAim && G.pitchTouch) G.pitch = clamp(G.pitch + G.pitchTouch * dt * PITCH_RATE, PITCH_MIN, PITCH_MAX);
  if (G.power === "off") {
    /* vypnutý mech: veža sa nehýbe, ale pilot sa rozhliada — Q/E, R/F
       aj mobilné ◀▶/▲▼ otáčajú kamerou okolo mecha, mech stojí */
    var orbRate = twistSpd * 1.5;
    if (k["KeyQ"]) G.camOrbit -= dt * orbRate;
    if (k["KeyE"]) G.camOrbit += dt * orbRate;
    if (G.torsoTouch) G.camOrbit -= G.torsoTouch * dt * orbRate;
    if (mouseEdgeDir) G.camOrbit -= mouseEdgeDir * dt * orbRate;
    if (k["KeyR"]) G.camOrbitPitch = clamp(G.camOrbitPitch + dt * 1.15, -0.9, 0.9);
    if (k["KeyF"]) G.camOrbitPitch = clamp(G.camOrbitPitch - dt * 1.15, -0.9, 0.9);
    if (G.pitchTouch) G.camOrbitPitch = clamp(G.camOrbitPitch + G.pitchTouch * dt * 1.15, -0.9, 0.9);
  }
  if (G.torsoJam != null) G.torso = G.torsoJam;

  var fwd = (k["KeyW"] || k["ArrowUp"] ? 1 : 0) - (k["KeyS"] || k["ArrowDown"] ? 1 : 0) - G.joy.y;
  var turn = (k["KeyA"] || k["ArrowLeft"] ? 1 : 0) - (k["KeyD"] || k["ArrowRight"] ? 1 : 0) - G.joy.x;
  fwd = powered ? clamp(fwd, -1, 1) : 0; turn = powered ? clamp(turn, -1, 1) : 0;
  var shift = k["ShiftLeft"] || k["ShiftRight"], side = 0;
  /* Shift + A/D bez W/S = úkrok do strany; v behu sa mech ďalej zatáča */
  if (shift && !fwd) { side = -turn; turn = 0; }
  G.heading -= turn * inGear("legs", mechDef.turn) * dt * 0.85 * (1 - G.legWear * 0.25)
    * (1 - 0.3 * G.crouchAmt);
  var run = shift && G.crouchAmt < 0.5 ? 1.5 : 1;
  var groundH = terrainH(G.px, G.pz);
  var inWater = isWater(G.px, G.pz);
  G.inWater = inWater; mech.inWater = inWater;
  /* najviac bez Shiftu: náklad -10/+30 %, boost = bonusové krabice */
  var topSpeed = mechDef.speed * 0.25 * (1 + G.boost) * loadoutSpeedMul(G.loadout, mechDef,
    G.loadout.map(function (w, i) { return G.wInt[i] > 0; }), G.gearT);
  /* čupiaci mech kráča o polovicu pomalšie — cena za menšiu signatúru */
  var legPace = topSpeed * Math.max(0.38, 1 - G.legWear) * (1 - 0.5 * G.crouchAmt)
    * wreckSpeedMul(G.px, G.pz);
  if (inWater) legPace *= waterSpeedMul(G.px, G.pz, mechDef.scale);
  var fx = Math.sin(G.heading), fz = Math.cos(G.heading);
  var targetSpeed = fwd * run * legPace, targetSide = side * SIDE_PACE * legPace;
  if (fwd) targetSpeed *= slopeSpeedMul(G.px, G.pz, fx * Math.sign(fwd), fz * Math.sign(fwd));
  if (side) targetSide *= slopeSpeedMul(G.px, G.pz, fz * Math.sign(side), -fx * Math.sign(side));
  G.speed += (targetSpeed - G.speed) * Math.min(1, dt * 2.2);
  G.side += (targetSide - G.side) * Math.min(1, dt * 2.2);
  moveOnGround(G, mechDef, fx * G.speed + fz * G.side, fz * G.speed - fx * G.side, dt);
  var ox = G.px, oz = G.pz, nx = clamp(G.px + G.velX * dt, -MAP.w / 2 + 14, MAP.w / 2 - 14);
  var nz = clamp(G.pz + G.velZ * dt, -MAP.d / 2 + 14, MAP.d / 2 - 14);
  if (terrainH(nx, nz) - groundH < 3.2) { G.px = nx; G.pz = nz; }
  var pc = collideSolids(G.px, G.pz, 1.9 * mechDef.scale, ox, oz), pace = groundPace(G);
  if (G.decks) pc = hopStep(G, ox, oz, pc, 1.9 * mechDef.scale, dt, powered);
  stopSkidAt(G, pc[0] - G.px, pc[1] - G.pz);
  G.px = pc[0]; G.pz = pc[1];
  G.turbo = run > 1 && !G.air ? clamp((groundPace(G) / topSpeed - 1) / 0.5, 0, 1) : 0; /* o koľko je so Shiftom nad ňou, znie to (updateServo) */
  G.destructibles.forEach(function (d) {
    if (d.dead || d.type !== "tree") return;
    var dx = G.px - d.x, dz = G.pz - d.z, rr = d.radius + 1.7 * mechDef.scale,
        dd = Math.hypot(dx, dz);
    if (dd > 0.01 && dd < rr) {
      /* kráčajúci mech strom prevalí (aj cúvaním); len stojaci mech
         sa oň oprie — ten ho nemá čím tlačiť */
      if (pace > 0.5) ramTree(d, G.velX / pace, G.velZ / pace, true);
      else { G.px = d.x + dx / dd * rr; G.pz = d.z + dz / dd * rr; }
    }
  });
  if (pace > 0.5) stompCars(G.px, G.pz, 1.4 * mechDef.scale, true);
  groundH = terrainH(G.px, G.pz);
  inWater = isWater(G.px, G.pz); G.inWater = inWater;
  skidSpray(G, G.px, G.pz, dt);

  /* chôdza + presľapovanie pri točení na mieste (A/D, joystick, WW):
     nohy sa hýbu a kroky znejú aj bez jazdy dopredu */
  var yawRate = dt > 0 ? (G.heading - heading0) / dt : 0;
  var gaitSpeed = G.air ? 0 : Math.hypot(G.speed, G.side) + Math.abs(turnStepSpeed(yawRate, mechDef.scale, G.speed));
  G.gaitSpeed = gaitSpeed;
  G.walk += gaitAdvance(playerRefs, gaitSpeed, dt, G.side);
  if (footfall(playerRefs) && gaitSpeed > 1.2) {
    var runAmt = clamp((Math.abs(G.speed) / Math.max(1, mechDef.speed * 0.25) - 1) / 0.5, 0, 1);
    sndStep(Math.min(1, Math.abs(gaitSpeed) / 8), inWater, runAmt);
    spawnDust(G.px, splashY(G, G.px, G.pz), G.pz, splashKind(G, G.px, G.pz), 3, 1.2);
    if (inWater && waterMesh && !G.sunk) {
      var ripple = B.MeshBuilder.CreateTorus("ripple",
        { diameter: 2.2, thickness: 0.07, tessellation: 28 }, scene);
      ripple.position.set(G.px, 0.84, G.pz);
      var rm = new B.StandardMaterial("rippleMat", scene);
      rm.emissiveColor = B.Color3.FromHexString("#bfe4f2");
      rm.diffuseColor = new B.Color3(0, 0, 0); rm.alpha = 0.55;
      rm.disableLighting = true; rm._own = true;
      ripple.material = rm; ripple.isPickable = false;
      addEffect(ripple, "ripple", 0.9);
    }
  }

  /* TEPLO A JEHO NÁSLEDKY. Chladenie = mechDef.heat * 0.5 za sekundu
     (Locust 7, Jenner 6,5, Wolverine 8, BattleMaster 10). Predtým to bolo
     * 0.9 a mech sa prakticky nedal prehriať: BattleMaster držanou SK1
     za ~51 s, Locust nikdy. Teraz držaná paľba z nuly vypne zbrane asi za:
     SK1 — Wolverine 7,5 s, BattleMaster 9,6 s, Jenner 15,4 s, Locust 16,5 s;
     ALPHA — 5,9 / 7,7 / 11,0 / 16,5 s. Krátke dávky a pauzy teplo zhodia,
     jedna zbraň (okrem AC/10) je udržateľná. Vypnutý reaktor chladne
     rýchlejšie, voda chladenie násobí 1,5× — aj núdzové vypnutie
     (ventilovanie 16/s zo 100 na 28, asi 4,5 s) vo vode skončí skôr. */
  var coolRate = G.overheated ? 16 : mechDef.heat * 0.5;
  if (G.power === "off") coolRate = Math.max(coolRate, 20);
  coolRate = inGear("cooler", coolRate) * wetCool(inWater);
  G.heat = Math.max(0, G.heat - coolRate * dt);
  if (G.overheated && G.heat <= 28) {
    G.overheated = false;
    showMsg(T.sim_zbrane_online, "", 1200);
    tone(880, .16, "sine", .05, 1320);
  }
  if (G.heat >= 70 && !G.overheated && G.power === "on") {
    G.heatWarnT -= dt;
    if (G.heatWarnT <= 0) {
      G.heatWarnT = 8;
      showMsg(G.heat >= 80 ? T.sim_kriticke_teplo : T.input_vysoke_teplo, "");
      /* žiadne digitálne pípanie: teplo počuť ako hučanie/syčanie/pískanie */
    }
  }
  if (G.heat < 60) { G.heatWarnT = 0; G.loadout.forEach(function (w, i) { G.hot[i] = false; }); }
  /* paru robí steam.js; poškodenie zbraní beží pri vypnutí naplno a nad 90 % pomaly */
  var hotRate = G.overheated ? 1 : G.heat >= 90 ? 0.35 : 0;
  if (hotRate > 0) {
    G.ohT += hotRate * dt;
    if (G.ohT >= 1) {
      G.ohT = 0;
      var anyHot = false;
      G.loadout.forEach(function (w, i) {
        if (w && G.hot[i] && G.wInt[i] > 0) {
          anyHot = true;
          hurtWeapon(i, 4 + Math.random() * 3);
        }
      });
      if (anyHot && performance.now() - (updatePlayer._heatMsg || 0) > 6000) {
        updatePlayer._heatMsg = performance.now();
        showMsg(T.input_teplo_poskodzuje_zbrane, "");
      }
    }
  } else G.ohT = Math.max(0, G.ohT - 0.5 * dt);

  /* transform + animácia; vo vode mech brodí po kolená/stehná
     (mechBaseY), chodidlá nie sú na hladine a čupnutie pri vypnutí
     zníži len trup — ďalej neklesá, panva sa nastavuje absolútne */
  mechRoot.position.set(G.px, footY(G), G.pz);
  mechRoot.rotation.y = G.heading;
  mechRoot.rotation.x = -Math.atan(clamp(
    groundRise(G.px, G.pz, Math.sin(G.heading), Math.cos(G.heading), 4) / 8,
    -0.8, 0.8)) * 0.5; /* naklonenie do svahu */
  G.recoil = Math.max(0, (G.recoil || 0) - dt * 0.22);
  /* vypnutý/štartujúci mech: trup aj ruky zvesené, hlava sklonená */
  animateMech(playerRefs, G.walk, gaitSpeed, G.legWear, -G.torso,
    G.pitch - G.droop * 0.20, G.recoil, 0,
    1 - G.parts.la + G.droop * 0.85, 1 - G.parts.ra + G.droop * 0.85, dt,
    hopBend(G, G.crouchAmt, dt), { move: G.speed, side: G.side, yaw: yawRate, sag: G.droop * 0.22 });
  levelCockpit();
  if (playerRefs && playerRefs.head)
    playerRefs.head.rotation.x = playerRefs.fixedCab ? 0 : G.droop * 0.32;
  mech.weapons.forEach(function (w) {
    if (w.recoil > 0) w.recoil = Math.max(0, w.recoil - dt * 7);
    w.elbow.position.z = w.baseZ - w.recoil * 0.22;
    if (w.flash) {
      var on = w.recoil > 0.55;
      w.flash.setEnabled(on);
      if (on) w.flash.scaling.setAll(0.8 + Math.random() * 0.7);
    }
  });
  /* žeravenie laserových šošoviek a PPC cievok podľa tepla */
  var heatF = clamp(G.heat / 100, 0, 1);
  MECH.laserLens.emissiveColor = B.Color3.FromHexString("#ff3b2a").scale(1.2 + heatF * 1.6);
  if (modelLens) modelLens.glow.scaleToRef(1 + heatF * 2.5, modelLens.mat.emissiveColor);
  MECH.heat.emissiveColor = B.Color3.FromHexString("#ff5a1a").scale(0.25 + heatF * 2.2);
  /* dym/ohnisko podľa stavu trupu */
  emitterRates(playerRef, "torso", G.hp / G.hpMax);
  if (playerRef) playerRef.baseY = footY(G);
  return { groundH: groundH, inWater: inWater };
}

/* ---------- nepriatelia: AI a boj padnutého ---------- */
/* Poškodenie nepriateľskej zbrane: level Mk tej konkrétnej zbrane
   mení poškodenie rovnako ako hráčov upgrade (+30 % za level), nie
   len zvuk. V dueli strieľa protivník skutočným poškodením svojej
   zbrane z definícií. Bežní nepriatelia majú základ salvy ako
   doteraz, ale rozdelený podľa zbrane: PPC jedna ťažká rana,
   AC/10 dávka troch, guľomet šiestich, SRM/LRM salva rakiet —
   každá strela nesie svoj diel, nie celú salvu naraz. */
var ENEMY_DMG_MUL = { laser: 1, ppc: 1.65, ac10: 0.55, mg: 0.32, srm: 0.66, lrm: 0.483 };
function enemyWeaponDmg(e, wp, legacyBase) {
  var lvl = wp.level != null ? wp.level : (e.weaponLevel || 0);
  var wMul = wp.int <= 40 ? 0.65 : 1;
  var base = e.duel ? WEAPONS[wp.key].dmg
    : legacyBase * (ENEMY_DMG_MUL[wp.key] || 1);
  return base * (1 + lvl * 0.3) * wMul * (e.ai ? e.ai.dmgMul : 1)
    * (e.pilotMul || 1); /* pilot na preferovanom mechovi: +10 % */
}
function enemyWeaponReady(w) {
  return w.int > 0 && (w.ammo == null || w.ammo > 0);
}
function enemyUsableWeapons(e, dist) {
  if (e.overheated) return []; /* OFFLINE ako hráč: zbrane mlčia, kým nevychladne */
  return e.weapons.filter(function (w) {
    if (!enemyWeaponReady(w)) return false;
    var wd = WEAPONS[w.key];
    if (!wd) return false;
    if (dist > w.range) return false;
    if (wd.minRange && dist < wd.minRange + 4) return false;
    return waterLets(e, w);
  });
}
/* TEPLO NEPRIATEĽA — rovnaké peklo ako hráč: rovnaké prahy (para od
   80 %, poškodenie horúcich zbraní nad 90 %, pri 100 % automatické
   vypnutie zbraní OFFLINE, kým teplo neklesne na 28 %), rovnaké
   chladenie podľa mecha (def.heat * 0,5/s, vo vode +50 %, ventilovanie
   16/s). Nepriateľ strieľa dávkami a salvami, nie jednotlivými
   výstrelmi, takže teplo salvy sa počíta celé (násobok oproti
   jednému stlačeniu spúšte hráča) — inak by pri jeho kadencii
   teplo nikdy nič neznamenalo. Pilot rozhoduje, ako s teplom
   hospodári: heat-manager drží paľbu od ~62 %, trigger-happy ide
   až do núdzového vypnutia. */
var ENEMY_HEAT_MUL = 3.6;
function enemySpendShot(e, wp) {
  if (wp.ammo != null) wp.ammo = Math.max(0, wp.ammo - 1);
  var statsLive = G && !G.over && !G.pilotStatsFinalized;
  if (e.statRec && statsLive) { /* životné štatistiky: každá salva pilota */
    e.statRec.shots++;
    pilotStatsOf(e.pilot.name).shots++;
  }
  e.heat += (WEAPONS[wp.key] ? WEAPONS[wp.key].heat : 3) * ENEMY_HEAT_MUL;
  if (e.heat >= 80) wp.hot = true; /* od 80 % je strieľajúca zbraň v ohrození teplom */
  if (e.heat >= 100) {
    e.heat = 100;
    if (!e.overheated && e.statRec && statsLive) {
      e.statRec.overheats++;
      pilotStatsOf(e.pilot.name).overheats++;
    }
    e.overheated = true;
    e.lights = false; /* núdzové vypnutie zhasne aj reflektory, ako u hráča */
  }
}
function updateEnemyHeat(e, dt) {
  var coolRate = e.overheated ? 16 : (e.def.heat || 14) * 0.5;
  coolRate *= (e.strat ? e.strat.coolingMul : 1) * (e.pilotMul || 1);
  coolRate *= wetCool(isWater(e.x, e.z)); /* voda a dážď chladia aj nepriateľa, rovnako ako hráča */
  e.heat = Math.max(0, e.heat - coolRate * dt);
  if (e.overheated && e.heat <= 28) {
    e.overheated = false;
    /* svetlá sa samé nerozsvietia — pilot si ich zapne, ak ich
       situácia žiada (útok/hliadka), po chvíli, nie okamžite */
    e.lightsT = Math.max(e.lightsT || 0, 0.8 + Math.random() * 0.9);
  }
  if (e.heat < 60) e.weapons.forEach(function (w) { w.hot = false; });
  /* teplo poškodzuje zbrane, ktoré pri ňom strieľali — ako u hráča */
  var hotRate = e.overheated ? 1 : e.heat >= 90 ? 0.35 : 0;
  if (hotRate > 0) {
    e.ohT += hotRate * dt;
    if (e.ohT >= 1) {
      e.ohT = 0;
      e.weapons.forEach(function (w) {
        if (w.hot && w.int > 0) {
          w.int = Math.max(0, w.int - (4 + Math.random() * 3));
          if (w.int <= 0) explodeEnemyWeapon(e, w, null);
        }
      });
    }
  } else e.ohT = Math.max(0, e.ohT - 0.5 * dt);
}
/* Projektilová salva nepriateľa podľa skutočnej zbrane: PPC jeden
   ťažký výstrel, AC/10 krátka dávka, guľomet dlhá dávka, SRM plochá
   salva, LRM oblúk na vzdialenosť cieľa ako u hráča. Laser rieši
   volajúci (pravdepodobnostný zásah). */
function enemyBurst(e, wp, from, dir, dmg, aim, dist) {
  var key = wp.key, lvl = wp.level != null ? wp.level : (e.weaponLevel || 0), gid = gameId;
  /* guľomet a AC znejú po jednotlivých výstreloch dávky, nie jedným
     zvukom na celú salvu; PPC a rakety majú jeden zvuk salvy */
  if (key !== "mg" && key !== "ac10") sndWeapon(key, from, lvl);
  if (key === "srm" || key === "lrm") {
    setTimeout(function () {
      /* mŕtvy pod nenabíja: zničený ani vyprázdnený pod zvuk
         nabíjania nevydá; poloha je aktuálna, takže kryt aj
         vzdialenosť platia v čase zvuku, nie výstrelu */
      if (gid !== gameId || !G || !G.running || G.over || e.dead) return;
      if (wp.int <= 0 || (wp.ammo != null && wp.ammo <= 0)) return;
      var reloadPos = wp.muzzle ? wp.muzzle.getAbsolutePosition() : from;
      sndRocketReload(key, reloadPos, 0, false);
    }, 1500);
  }
  var kind = key === "ac10" ? "ac" : key === "lrm" ? "missile" : key;
  var n = key === "mg" ? 6 : key === "ac10" ? 3
    : key === "srm" || key === "lrm" ? (WEAPONS[key].count || 4) : 1;
  var blind = nightBlindMul(e); /* noc + rozbité lampy = horšia presnosť */
  var spr = clamp(8.5 / Math.max(40, dist), 0.022, 0.05) * (e.ai ? e.ai.spreadMul : 1)
    * (e.strat ? e.strat.spreadMul : 1) / (e.pilotMul || 1)
    * (1 + (e.coverW || 0) * 0.3) / blind; /* stromy medzi vami rozptyľujú paľbu */
  /* o koľko vyššie než rovno na cieľ treba mieriť, aby tam strela dopadla */
  var elev = shotElev(key, from, aim, wp.reach);
  var lift = elev - Math.atan2(aim.y - from.y, Math.hypot(aim.x - from.x, aim.z - from.z));
  for (var i = 0; i < n; i++) (function (i) {
    setTimeout(function () {
      if (gid !== gameId || !G || !G.running || G.over || e.dead) return;
      if (wp.int <= 0) return; /* zbraň zničená uprostred salvy dostrieľa */
      if (key === "mg" || key === "ac10") sndWeapon(key, from, lvl);
      var d;
      if (key === "lrm") {
        var az = Math.atan2(aim.x - from.x, aim.z - from.z)
          + (Math.random() - .5) * .05 * (e.ai ? e.ai.spreadMul : 1) / blind;
        var el = elev + (Math.random() - .5) * .04 / blind;
        d = new B.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el),
          Math.cos(az) * Math.cos(el));
      } else {
        d = dir.clone();
        d.x += (Math.random() - .5) * spr * 1.6;
        d.z += (Math.random() - .5) * spr * 1.6;
        d.y += lift + (Math.random() - .5) * 0.025 / blind;
        d.normalize();
      }
      spawnProjectile(kind, from.clone(), d, dmg, true, lvl, e, wp.reach);
    }, i * (key === "lrm" ? 90 : key === "mg" ? 55 : 80));
  })(i);
}
/* Bojová vzdialenosť podľa triedy a živej výzbroje: ľahký mech tlačí
   bližšie, ťažký si drží odstup a strieľa z diaľky. Keď mu zostane len
   krátka zbraň (guľomet/SRM), musí prísť bližšie — inak by čakal mimo
   vlastného dostrelu. */
function enemyPreferredRange(e) {
  if (e.sunk) return -6; /* cez vodu ďaleko nič nedoletí: ide až na 12 m */
  var alive = e.weapons.filter(function (w) {
    return enemyWeaponReady(w) && WEAPONS[w.key];
  });
  if (!alive.length) return 40; /* bez zbraní/munície tlačí nablízko */
  var longest = Math.max.apply(null, alive.map(function (w) { return w.range; }));
  var pref = (e.cls === "heavy" ? 175 : e.cls === "medium" ? 145 : 105)
    * (e.strat ? e.strat.prefMul : 1);
  /* bojová vzdialenosť nikdy za tracking radar (2x senzor) */
  var trackCap = enemySensor(e) * 2 - 12;
  return clamp(Math.min(pref, Math.max(55, longest * 0.62)), 34, Math.max(60, trackCap));
}
/* Kam nepriateľ naposledy strieľal: bod to na cieli who (null = hráč). Hlavne
   ho sledujú, aj keď sa cieľ hýbe; o koľko nie je veža dotočená, o toľko
   ukazujú vedľa, presne ako jeho strely. */
function markShot(e, to, who) {
  var at = who || { x: G.px, z: G.pz };
  e.shotAt = { t: G.elapsed, who: who, x: to.x - at.x, y: to.y, z: to.z - at.z };
}
function aimEnemyGuns(e, dt) {
  var s = e.shotAt, hot = !!s && G.elapsed - s.t < AIM_HOLD && !e.overheated, x, z, off;
  if (s) {
    x = s.who ? s.who.x : G.px; z = s.who ? s.who.z : G.pz;
    off = e.heading + e.torsoAng - Math.atan2(x - e.x, z - e.z);
  }
  aimGuns(e.refs, hot, dt, function (mount) {
    var w = e.weapons.filter(function (v) { return v.mount === mount; })[0];
    if (!s || !w || w.int <= 0) return null;
    var from = w.muzzle.getAbsolutePosition(), to = { x: x + s.x, y: s.y, z: z + s.z };
    return elevDir(Math.atan2(to.x - from.x, to.z - from.z) + off, shotElev(w.key, from, to, w.reach));
  });
}
function enemyFire(e, dist) {
  if (e.strat.noAttack) return; /* DUMMY: mieri, ale nestrieľa */
  var dx = G.px - e.x, dz = G.pz - e.z;
  var barrelYaw = e.heading + (e.torsoAng || 0);
  var wantYaw = Math.atan2(dx, dz);
  var mis = Math.abs(((barrelYaw - wantYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  /* nestrieľa naslepo bokom, kým sa veža/trup natočia — skúsi znova
     o chvíľu, nie až po celom cooldown-e */
  if (dist > 35 && mis > (e.torsoJam ? 0.20 : 0.30)) { e.fireCd = 0.22; return; }
  if (e.overheated) { e.fireCd = 0.5; return; } /* ventiluje ako hráč */
  var alive = enemyUsableWeapons(e, dist);
  if (!alive.length) { e.fireCd = 0.7; return; }
  /* hospodárenie s teplom podľa pilota: nad jeho prahom drží paľbu
     a chladne (guľomet s minimálnym teplom smie ďalej); heat-manager
     zastaví skoro, trigger-happy až pri núdzovom vypnutí */
  var heatHold = e.strat ? e.strat.heatHold : 84;
  if (e.heat > heatHold) {
    var coolPool = alive.filter(function (w) { return WEAPONS[w.key].heat <= 0.5; });
    if (!coolPool.length) { e.fireCd = 0.55; return; }
    alive = coolPool;
  } else if (e.heat > 55 && e.strat && e.strat.weaponPref === "lowheat") {
    var lowPool = alive.filter(function (w) { return WEAPONS[w.key].heat <= 4; });
    if (lowPool.length) alive = lowPool;
  }
  /* z diaľky si vyberie zbraň, ktorá tam reálne dostrelí s rezervou
     (nie SRM na hranici dosahu, keď má laser/AC/PPC/LRM) */
  var pool = alive;
  if (dist > 165) {
    var longPool = alive.filter(function (w) { return w.range >= dist + 45; });
    if (longPool.length) pool = longPool;
  }
  if (dist > 300) {
    var vLongPool = pool.filter(function (w) { return w.range >= 420; });
    if (vLongPool.length) pool = vLongPool;
  }
  /* preferencia zbrane podľa stratégie pilota */
  var wp = null;
  var wpref = e.strat ? e.strat.weaponPref : null;
  if (wpref === "missile" && Math.random() < 0.7) {
    var mPool = pool.filter(function (w) { return isRocketKey(w.key); });
    if (mPool.length) wp = mPool[Math.floor(Math.random() * mPool.length)];
  } else if (wpref === "long") {
    wp = pool.slice().sort(function (a, b) {
      return WEAPONS[b.key].range - WEAPONS[a.key].range;
    })[0];
  } else if (wpref === "close" && dist < 95) {
    var cPool = pool.filter(function (w) {
      return w.key === "srm" || w.key === "mg" || w.key === "ac10";
    });
    if (cPool.length && Math.random() < 0.75)
      wp = cPool[Math.floor(Math.random() * cPool.length)];
  } else if (wpref === "rapid") { /* trigger-happy: tatatata pred laserom */
    var rPool = pool.filter(function (w) {
      return w.key === "mg" || w.key === "ac10" || w.key === "srm";
    });
    if (rPool.length && Math.random() < 0.8)
      wp = rPool[Math.floor(Math.random() * rPool.length)];
  } else if (wpref === "energy") { /* zakrádač: tichá energia z krytu */
    var enPool = pool.filter(function (w) {
      return w.key === "laser" || w.key === "ppc";
    });
    if (enPool.length && Math.random() < 0.75)
      wp = enPool[Math.floor(Math.random() * enPool.length)];
  }
  if (!wp) wp = pool[Math.floor(Math.random() * pool.length)];
  if (wp.int <= 40 && Math.random() < jamChance(WEAPONS[wp.key].cd)) {
    e.fireCd = 0.8; return;
  }
  enemySpendShot(e, wp); /* teplo aj munícia salvy, ako hráč */
  e._shotAtT = G.elapsed; /* strieľa na teba: menovka chvíľu svieti aj mimo senzora */
  /* kadencia: jedna zbraň, ale často — nie raz za ~3 s. Rýchle zbrane
     (guľomet/AC/SRM) strieľajú častejšie, PPC/LRM pomalšie; obtiažnosť
     to škáluje cez fireCdMul (KADET pomalšie, ESO rýchlejšie). */
  var cadMul = wp.key === "mg" ? 0.62 : wp.key === "ac10" ? 0.78
    : wp.key === "srm" ? 0.85 : wp.key === "laser" ? 0.9
    : wp.key === "ppc" ? 1.25 : 1.3;
  var berserk = e.strat && e.pilot.strat === "berserker" && e.hp < e.maxHp * 0.4;
  e.fireCd = (e.duel ? 1.35 + Math.random() * 0.75 : 1.15 + Math.random() * 0.7)
    * cadMul * (dist > 220 ? 1.1 : 1)
    * (e.ai ? e.ai.fireCdMul : 1) * (wp.int <= 40 ? 1.4 : 1)
    * (e.strat ? e.strat.fireCdMul : 1) / (e.pilotMul || 1)
    * (berserk ? 0.7 : 1); /* berserker pod 40 % panciera zrýchli */
  var from = wp.muzzle.getAbsolutePosition();
  /* hlaveň sa zbieha na vybrané miesto tvojho mecha; o koľko veža
     ešte nedotočila, o toľko strela minie */
  var keg = pickKeg(e, wp), aim = keg || pickEnemyAim(e);
  markShot(e, aim, null);
  var shotYaw = Math.atan2(aim.x - from.x, aim.z - from.z) + barrelYaw - wantYaw;
  var bf = { x: Math.sin(shotYaw), z: Math.cos(shotYaw) };
  var slope = clamp((aim.y - from.y) / Math.max(1, Math.hypot(aim.x - from.x, aim.z - from.z)), Math.tan(PITCH_MIN), Math.tan(PITCH_MAX));
  var blind = nightBlindMul(e);
  var spr = clamp(7 / Math.max(40, dist), 0.02, 0.06) * (e.ai ? e.ai.spreadMul : 1)
    * (e.strat ? e.strat.spreadMul : 1) / (e.pilotMul || 1)
    * (1 + (e.coverW || 0) * 0.3) / blind;
  var dir = new B.Vector3(
    bf.x + (Math.random() - .5) * spr, slope + (Math.random() - .5) * 0.03 / blind,
    bf.z + (Math.random() - .5) * spr).normalize();
  if (wp.key === "laser") {
    sndWeapon("laser", from, wp.level || 0);
    var range = wp.range;
    var hit = pickShootable(from, dir, range);
    var end = hit ? hit.pickedPoint : from.add(dir.scale(range));
    /* zásah hráča: vzdialenosť od lúča + pravdepodobnosť podľa diaľky */
    var toP = aim.subtract(from);
    var along = B.Vector3.Dot(toP, dir);
    var perp = along > 0 ? toP.subtract(dir.scale(along)).length() : 999;
    var blocked = !!keg || (!e.clear && segmentBuilding(from.x, from.z, G.px, G.pz))
      || (hit && hit.pickedMesh.name === "rock" && hit.distance < along); /* kameň kryje ako pred strelou */
    var struck = hit && (hit.pickedMesh.metadata || {}).prop; /* sud alebo debna v dráhe lúča */
    if (struck && hit.distance < along) blocked = true;
    var tree = hit && hit.distance < along && (hit.pickedMesh.metadata || {}).destRef;
    if (tree && tree.type === "tree") { blocked = true; damageObject(tree, enemyWeaponDmg(e, wp, WEAPONS.laser.dmg), end, true); }
    var pHit = (dist < 45 ? 0.55 : dist < 100 ? 0.42 : dist < 180 ? 0.34 : dist < 260 ? 0.27 : 0.22) + (e.ai ? e.ai.pHitAdd : 0)
      + (e.strat ? e.strat.pHitAdd : 0) + (e.pilotMatch ? 0.03 : 0);
    if (groundPace(G) > 6) pHit -= 0.12;
    if (G.crouchAmt > 0.5) pHit -= 0.08; /* čupiaci mech = menší profil */
    pHit = clamp(pHit, 0.05, 0.85) * blind; /* slepý v noci trafí laserom polovične */
    /* skutočný bod dopadu = bod lúča pri hráčovi, orezaný na obrys
       mecha — zóna aj strana sa odvodia z neho; lúč nad hlavou minie */
    var impact = from.add(dir.scale(Math.max(0, along)));
    var topY = playerBodyPoint(7.7, 0).y;
    var wet = wetBeam(from, impact);
    if (!blocked && perp < 3.2 && impact.y < topY && Math.random() < pHit * wet.aim) {
      var mh = mechHit(playerRef, from, dir, along + 8);
      if (mh) impact = mh.point;
      var psc = (G.mech && G.mech.scale) || 1;
      var ihx = impact.x - G.px, ihz = impact.z - G.pz;
      var ihd = Math.hypot(ihx, ihz), maxR = 2.35 * psc;
      if (ihd > maxR) {
        impact.x = G.px + ihx / ihd * maxR;
        impact.z = G.pz + ihz / ihd * maxR;
      }
      var pgy = terrainH(G.px, G.pz);
      impact.y = clamp(impact.y, pgy + 0.35, topY);
      damagePlayer(enemyWeaponDmg(e, wp, 4 + Math.random() * 4) * wet.power,
        e.x, e.z, "laser", wp.level || 0, impact, e, false, mh && mh.meta);
      end = impact; struck = null;
    } else if (end) sndNearImpact(end, "laser");
    if (struck) propDamage(struck, enemyWeaponDmg(e, wp, WEAPONS.laser.dmg), dir, hit.pickedPoint, e);
    spawnTracer(from, end, ensureTracerMats().laserEnemy, 0.045, 0.15);
  } else {
    enemyBurst(e, wp, from, dir,
      enemyWeaponDmg(e, wp, 5 + Math.random() * 4),
      aim, dist);
  }
  flash.position.copyFrom(from);
  flash.intensity = Math.max(flash.intensity, 90);
}
function updateFallenFight(e, dt) {
  updateFall(e.ref, dt);
  var f = e.fight;
  if (!f || !e.ref.fall) return;
  var dx = G.px - e.x, dz = G.pz - e.z, dist = Math.hypot(dx, dz);
  var hullYaw = e.heading;
  var want = Math.atan2(dx, dz);
  var diff = ((want - hullYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  /* padnutý mech bojoval a na hráča vidí — vypnutie pred jeho
     hlavňami nezachráni ani tu; kryt (budova/hrebeň) áno */
  var inArc = dist < 46 && Math.abs(diff) < 0.95
    && !segmentBuilding(e.x, e.z, G.px, G.pz)
    && !segmentTerrain(e.x, e.z, G.px, G.pz);
  var targetYaw = inArc ? clamp(diff, -0.55, 0.55) : 0;
  f.yaw += clamp(targetYaw - f.yaw, -0.3 * dt, 0.3 * dt);
  f.raise += ((inArc ? 1 : 0) - f.raise) * Math.min(1, dt * 2.2);
  e.refs.torso.rotation.y = f.yaw - e.refs.pelvis.rotation.y;
  if (e.refs.armR.shoulder) e.refs.armR.shoulder.rotation.x = -0.55 * f.raise;
  if (e.refs.armL.shoulder) e.refs.armL.shoulder.rotation.x = -0.35 * f.raise;
  f.timer -= dt;
  if (inArc && f.timer <= 0 && !e.strat.noAttack && G.elapsed > G.graceUntil && !G.over) {
    if (e.overheated) { f.timer = 0.6; return; }
    var alive = e.weapons.filter(enemyWeaponReady);
    if (!alive.length) { f.timer = 2.5; return; }
    if (Math.abs(diff - f.yaw) > 0.16) { f.timer = 0.4; return; }
    f.timer = (1.6 + Math.random() * 0.9) * (e.ai ? e.ai.fireCdMul : 1);
    var usable = enemyUsableWeapons(e, dist);
    var wp = usable.length ? usable[Math.floor(Math.random() * usable.length)] : alive[0];
    enemySpendShot(e, wp);
    e._shotAtT = G.elapsed;
    var from = wp.muzzle.getAbsolutePosition();
    var spread = 1.7 / nightBlindMul(e);
    /* padnutý mech mieri nepresne aj na výšku — bod dopadu je
       skutočný cieľový bod, zóna zásahu sa odvodí z neho */
    var aim = pickEnemyAim(e);
    var tx = aim.x + (Math.random() - .5) * 2 * spread,
        ty = Math.max(terrainH(G.px, G.pz) + .5, aim.y + (Math.random() - .5) * 2 * spread),
        tz = aim.z + (Math.random() - .5) * 2 * spread;
    var dir = new B.Vector3(tx - from.x, ty - from.y, tz - from.z).normalize();
    if (wp.key === "laser") {
      sndWeapon("laser", from, wp.level || 0);
      var blocked = segmentBuilding(from.x, from.z, tx, tz);
      var end = new B.Vector3(tx, ty, tz);
      var hitF = !blocked && pickShootable(from, dir, B.Vector3.Distance(from, end));
      var struckF = hitF && (hitF.pickedMesh.metadata || {}).prop;
      if (struckF) {
        end = hitF.pickedPoint;
        propDamage(struckF, enemyWeaponDmg(e, wp, WEAPONS.laser.dmg), dir, end, e);
      } else if (!blocked && ty < playerBodyPoint(7.7, 0).y && Math.hypot(tx - G.px, tz - G.pz) < 3.2)
      {
        var mhF = mechHit(playerRef, from, dir, dist + 12);
        if (mhF) end = mhF.point;
        damagePlayer(enemyWeaponDmg(e, wp, 4 + Math.random() * 4) * wetBeam(from, end).power,
          e.x, e.z, "laser", wp.level || 0, end, e, false, mhF && mhF.meta);
      }
      spawnTracer(from, end, ensureTracerMats().laserEnemy, 0.045, 0.15);
    } else {
      enemyBurst(e, wp, from, dir,
        enemyWeaponDmg(e, wp, 5 + Math.random() * 4),
        new B.Vector3(tx, terrainH(tx, tz) + 3.2, tz), dist);
    }
  }
}
/* ---------- nepriatelia: senzory, nie vševidiaci radar ----------
   patrol: mech o hráčovi nevie, potuluje sa okolo miesta spawnu
   a vežou skenuje okolie; senzor ho nájde len na 156–200 m, očami
   len zblízka a spredu (v noci menej, zapnuté reflektory a čerstvý
   výstrel prezradia ďalej). alert: niečo počul alebo stratil kontakt,
   ide preskúmať poslednú známu polohu a cieľ si vizuálne potvrdí aj
   za senzorom. combat: senzorový/vizuálny kontakt, prípadne zásah —
   zásah prezradí strelca aj z 200+ m a obeť odpovedá na skutočný
   dosah svojej zbrane, nie len po senzor — ale cieľ drží tracking
   radar len po 2x dosah senzora a len na dohľad; kryt (budova,
   hrebeň, hustý les) ho po čase podľa veľkosti cieľa stratí.
   Hluk paľby posiela hliadky preskúmať miesto výstrelu. */
function enemyAlert(e, x, z) {
  if (e.powerState === "dark") {
    /* hluk paľby zblízka zálohu prebudí, zdiaľky nie; kto čaká na hráča
       vo svojej ulici (wakeZ), nečujne vyčká */
    if (e.wakeZ == null && Math.hypot(e.x - x, e.z - z) < 55) rouse(e);
    return;
  }
  if (e.powerState === "boot" || e.state === "combat" || e.state === "raid") return;
  if (e.den && e.state === "patrol") { denLook(e, x, z); return; }
  var spot = streetSpot(x, z);
  e.state = "alert"; e.knownX = spot[0]; e.knownZ = spot[1];
  e.searchT = 0; e.searchBase = null;
}
/* zobudí posádku odstaveného mecha: reaktor naštartuje, až keď sa pilot preberie */
function rouse(e) {
  e.aggroPlayer = true;
  if (!(e.bootDelay > 0)) e.bootDelay = pilotNap(e) || 0.01;
}
function enemyCombat(e, fromHit) {
  if (e.statRec) e.statRec.enteredCombat = true;
  if (e.powerState === "dark") { rouse(e); return; }
  if (e.powerState === "boot") { e.aggroPlayer = true; return; }
  if (fromHit && e.perch) {
    e.hitT = G.elapsed;
    if (e.state === "patrol") { if (e.napT == null) e.napT = pilotNap(e); return; }
  }
  if (e.state !== "combat") /* ide do útoku: o chvíľu si rozsvieti */
    e.lightsT = Math.min(e.lightsT != null ? e.lightsT : 0,
      0.3 + Math.random() * 0.5);
  if (e.state !== "combat")
    /* reakčný čas je skutočné čakanie na prvý výstrel — nie max() so
       spawn cooldown-om, kvôli ktorému mech po kontakte/zásahu len čakal */
    e.fireCd = (fromHit ? 0.45 + Math.random() * 0.45
      : 0.65 + Math.random() * 0.55) * (e.ai ? e.ai.reactMul : 1)
      * (e.strat ? e.strat.reactMul : 1) / (e.pilotMul || 1);
  e.state = "combat"; e.knownX = G.px; e.knownZ = G.pz;
  e.loseT = trackLoseTime(e);
}
/* Ako dlho tracking drží cieľ v kryte: podľa veľkosti skrývaného
   (hráčovho) mecha — skaut 20 s, BattleMaster 5 s — pilot tracker
   drží dlhšie, pilot na preferovanom mechovi +10 %. */
function trackLoseTime(e) {
  return trackLoseTimeForTons(G && G.mech ? G.mech.tons : 55)
    * (e.strat ? e.strat.trackMul : 1) * (e.pilotMul || 1);
}
/* je medzi dvoma bodmi čisto? (na rozdiel od los ráta aj výšku domov) */
function clearLine(x1, y1, z1, x2, y2, z2) {
  var n = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 3);
  for (var i = 1; i < n; i++) {
    var k = i / n, px = x1 + (x2 - x1) * k, pz = z1 + (z2 - z1) * k, py = y1 + (y2 - y1) * k;
    if (py < terrainH(px, pz) || pointInBuilding(px, py, pz, 0)) return false;
  }
  return true;
}
/* z hlavní e na trup hráča */
function clearShot(e) {
  var to = playerBodyPoint(4.65, 0);
  return clearLine(e.x, terrainH(e.x, e.z) + e.barTop * 0.75, e.z, to.x, to.y, to.z);
}
/* POSLEDNÁ MOŽNOSŤ: kto nemá čím strieľať alebo má menej než štvrtinu
   panciera, nebojuje ďalej, akoby sa nič nestalo. Opatrný pilot uteká ku
   krabici s opravou, ktorú zachytil senzorom, alebo ju ide hľadať preč od
   hráča; po 25 s to vzdá. Bez zbraní mu potom ostáva už len náraz, a
   tvrdohlavému (bold) hneď. Vráti "run", "ram" alebo nič. */
var RUN_HP = 0.25, RUN_TIME = 25;
function lastStand(e, dt) {
  if (e.state !== "combat" && e.state !== "alert" || e.strat.noAttack || e.perch) return e.runTo = null;
  var armed = e.weapons.some(enemyWeaponReady);
  if (armed && e.hp > e.maxHp * RUN_HP) return e.runTo = null;
  if (!e.strat.bold && !e.den && !e.sunk && e.hp < e.maxHp * BONUS_HURT && G.bonuses.length && (e.runT += dt) < RUN_TIME) {
    var near = enemySensor(e), box = null;
    G.bonuses.forEach(function (b) {
      var d = Math.hypot(b.x - e.x, b.z - e.z);
      if (d < near) { near = d; box = b; }
    });
    if (box) e.runTo = [box.x, box.z];
    else if (!e.runTo || (e.runLeg -= dt) <= 0 || Math.hypot(e.runTo[0] - e.x, e.runTo[1] - e.z) < 7) {
      e.runTo = awayFrom(e, G.px, G.pz); e.runLeg = 9;
    }
    if (e.runTo) return "run";
  }
  e.runTo = null;
  return armed ? null : "ram";
}
/* kam utiecť: čo najďalej od x, z, najradšej za dom či kopec */
function awayFrom(e, x, z) {
  var best = -1e9, to = null;
  for (var i = 0; i < 14; i++) {
    var a = Math.random() * 6.283, r = 45 + Math.random() * 60;
    var px = clamp(e.x + Math.sin(a) * r, -MAP.w / 2 + 22, MAP.w / 2 - 22);
    var pz = clamp(e.z + Math.cos(a) * r, -MAP.d / 2 + 22, MAP.d / 2 - 22), h = terrainH(px, pz);
    if (h < 1.05 || h > 38 || buildingBlock(px, pz, 2.2) || (MAP.faults && !cliffClear(e.x, e.z, px, pz))) continue;
    var gain = Math.hypot(px - x, pz - z) + (segmentBuilding(px, pz, x, z) || segmentTerrain(px, pz, x, z) ? 40 : 0);
    if (gain > best) { best = gain; to = [px, pz]; }
  }
  return to;
}
function pickPatrol(e) {
  if (e.den) { e.patrolX = e.den.x; e.patrolZ = e.den.z; e.patrolT = 99; return; } /* Goliáš sa vracia do brlohu */
  for (var att = 0; att < 8; att++) {
    var a = Math.random() * Math.PI * 2;
    var rMul = e.pilot && e.pilot.strat === "guardian" ? 0.5
      : e.pilot && e.pilot.strat === "tracker" ? 1.35 : 1;
    var r = (40 + Math.random() * 75) * rMul;
    var x = clamp(e.homeX + Math.sin(a) * r, -MAP.w / 2 + 22, MAP.w / 2 - 22);
    var z = clamp(e.homeZ + Math.cos(a) * r, -MAP.d / 2 + 22, MAP.d / 2 - 22);
    if (terrainH(x, z) < 1.05 || terrainH(x, z) > 38 || buildingBlock(x, z, 2.2)) continue;
    if (MAP.faults && !cliffClear(e.homeX, e.homeZ, x, z)) continue; /* hliadka ostáva na svojej strane zlomu */
    e.patrolX = x; e.patrolZ = z; e.patrolT = 24; return;
  }
  e.patrolX = e.homeX; e.patrolZ = e.homeZ; e.patrolT = 24;
}
function updateEnemies(dt) {
  for (var i = G.enemies.length - 1; i >= 0; i--) {
    var e = G.enemies[i];
    e.flashT = Math.max(0, e.flashT - dt);
    updateEnemyLights(e, dt); /* pilot si svetlá ovláda sám */
    var dx = G.px - e.x, dz = G.pz - e.z, dist = Math.hypot(dx, dz);
    if (e.fallen) {
      updateEnemyHeat(e, dt);
      updateFallenFight(e, dt);
      emitterRates(e.ref, "torso", e.hp / e.maxHp);
      continue;
    }
    /* ZÁLOHA: vypnutý mech čupí, nesvieti, nestrieľa, senzor ho
       identifikuje až pod 30 m, čupiaceho pod asi 22 m — rovnako ako vypnutého hráča. Štart reaktora trvá 1,8 s: torzo sa
       zdvíha z čupnutia, reflektory blikajú, výboj je na radare. */
    if (e.powerState === "dark" || e.powerState === "boot") {
      if (e.powerState === "dark" && e.bootDelay > 0) {
        e.bootDelay -= dt;
        if (e.bootDelay <= 0) startEnemyPowerup(e, e.aggroPlayer);
      }
      if (e.powerState === "boot") {
        e.bootT -= dt;
        e.flareT = Math.max(0, (e.flareT || 0) - dt);
        e.droop = clamp(e.bootT / 1.8, 0, 1);
        if (e.bootT <= 0) {
          e.powerState = "on"; e.droop = 0;
          e.lights = false; /* po štarte tma, pilot rozhodne sám */
          e.lightsT = 0.6 + Math.random() * 0.8;
          e.fireCd = Math.max(e.fireCd, 0.8);
          if (e.aggroPlayer || !e.convoyRaid) {
            e.state = "combat"; e.knownX = G.px; e.knownZ = G.pz;
            e.loseT = trackLoseTime(e);
          } else e.state = "raid";
        }
      } else e.droop = 1;
      var dgy = mechBaseY(e.x, e.z, e.esc);
      e.refs.pivot.position.set(e.x, dgy, e.z);
      e.refs.root.rotation.y = e.heading;
      e.ref.x = e.x; e.ref.z = e.z; e.ref.heading = e.heading; e.ref.baseY = dgy;
      updateEnemyHeat(e, dt); /* vypnutý reaktor chladne, para ustáva */
      animateMech(e.refs, e.walk + e.phase, 0, e.legWear, 0,
        -0.2 * e.droop, 0, 0, 0.85 * e.droop, 0.85 * e.droop, dt, 0.8 * e.droop);
      if (e.refs.head && !e.refs.fixedCab) e.refs.head.rotation.x = e.droop * 0.32;
      emitterRates(e.ref, "torso", e.hp / e.maxHp);
      continue;
    }
    if (e.flareT > 0) e.flareT = Math.max(0, e.flareT - dt);
    /* senzor: dosah per mech + priama viditeľnosť; pod 60 m zachytí aj
       cez kryt (seizmika / blízkosť). Vypnutý hráč (power down) nemá
       signatúru: radar ho identifikuje až pod 30 m, čupiaceho pod asi 22 m. Keď už je nepriateľ
       v boji a na vypnutého hráča priamo vidí, drží si ho vizuálne —
       vypnutie pred hlavňami nezachráni, za krytom áno (loseT → alert). */
    /* dohľad sa počíta len tak ďaleko, ako ho stav potrebuje: hliadka
       senzor (+ reflektory), alert vizuálne potvrdenie, combat dosah
       zbraní. Kryt (budova/hrebeň) platí na každej vzdialenosti. */
    var losRange = e.state === "combat" ? Math.max(300, enemySensor(e) * 2 + 24)
      : e.state === "alert" ? 360 : Math.max(denSight(e), enemySensor(e) * 1.45 + 40);
    var los = dist < losRange && !segmentBuilding(e.x, e.z, G.px, G.pz)
      && !segmentTerrain(e.x, e.z, G.px, G.pz); /* hrebeň kryje ako budova */
    var dark = playerDark();
    var sig = playerSig(e); /* čupiaci mech: −25 % detekovateľnosť */
    /* TRACKING RADAR: raz získaný cieľ drží až na 2x dosah hlavného
       senzora, kým je na dohľad. Budova, hrebeň alebo hustý les
       (váha stromov >= 3) obnovovanie zastavia a cieľ sa stratí po
       čase podľa veľkosti tvojho mecha (skaut 20 s, BattleMaster
       5 s). Za 2x senzorom tracking cieľ neudrží, aj keď je na
       dohľad — nepriateľ ide na poslednú známu polohu a hľadá. */
    e.coverT -= dt;
    if (e.coverT <= 0) {
      e.coverT = 0.2;
      e.coverW = treeCoverWeight(e.x, e.z, G.px, G.pz);
      e.clear = !!e.perch && G.elapsed - e.hitT < 5 && clearShot(e);
    }
    var denseCover = e.coverW >= 3;
    /* strop trackingu je 2x senzor aj so zapnutými reflektormi —
       svetlá predlžujú len zachytenie hlavným senzorom, nie tracking.
       Vypnutého hráča v boji drží vizuálne (visualHold), takže
       power down pred hlavňami paľbu nezastaví; za krytom kontakt
       po loseT vyprší ako doteraz. */
    var trackRange = trackRangeFor(enemySensor(e), sig);
    var tracked = los && !denseCover
      && ((!dark && dist <= trackRange) || visualHold(e, dist, los, denseCover));
    if (e.napT != null && (e.napT -= dt) <= 0) {
      e.napT = null; e.hitT = G.elapsed; e.coverT = 0;
      if (e.state === "patrol" && !G.over) enemyCombat(e);
    }
    /* stráž z plošiny za strelcom nezíde: kto ju trafil, na toho ešte
       5 s mieri aj za dosahom sledovania a ponad nízke domy */
    if (e.clear && e.perch && e.state === "combat" && !denseCover) tracked = true;
    /* za rohom stratil cieľ vlastným pohybom: nech sa tam o chvíľu nevráti
       tým istým cúvnutím či úkrokom, inak na hrane domu kmitá sem a tam */
    if (e.tracked && !tracked && e.state === "combat") {
      e.holdT = G.elapsed + 5; e.strafeDir *= -1; e.strafeT = 2 + Math.random() * 2;
    }
    e.tracked = tracked;
    updateEnemyHeat(e, dt);
    var contact = dark ? dist < 30 * sig
      : ((dist < enemySensor(e) * sig && los) || dist < 60 * sig);
    if (!G.over && contact && (e.state !== "raid" || dist < 38)) enemyCombat(e);
    else if (!G.over && !dark && los && !denseCover && e.state !== "raid"
        && (e.state === "alert" || e.state === "patrol")) {
      /* vizuálne potvrdenie za senzorom: alertovaný mech hľadá cieľ,
         hliadka si všimne len blízky pohyb spredu; čerstvý výstrel
         (muzzle flash/tracer) a zapnuté reflektory v noci vidno ďalej */
      var recentShot = G.elapsed - (G.lastShotT != null ? G.lastShotT : -99) < 2.5;
      var visualRange = e.state === "alert"
        ? (nightFactor() > 0.55 ? 140 : 285)
        : (nightFactor() > 0.55 ? 85 : 165);
      visualRange = Math.max(visualRange, denSight(e));
      if (playerLightsOn() && nightFactor() > 0.3) visualRange = Math.max(visualRange, 300);
      if (recentShot) visualRange = Math.max(visualRange, e.state === "alert" ? 335 : 300);
      visualRange *= (1 - 0.25 * (G.crouchAmt || 0)) * weatherMul(e.def, "sight")
        * (G.sunk ? 0.45 * sunkSig(G, e) : 1); /* v kalnej vode ho nevidno */
      var torsoYawV = e.heading + (e.torsoAng || 0);
      var facing = dist > 0.01
        ? (dx * Math.sin(torsoYawV) + dz * Math.cos(torsoYawV)) / dist : 1;
      var facingOk = e.state === "alert"
        ? (facing > 0.2 || dist < enemySensor(e) * 1.3 || recentShot)
        : (facing > 0.55 || (recentShot && facing > 0));
      if (dist < visualRange && facingOk) enemyCombat(e);
    }
    else if (!G.over && e.state !== "combat" && bootFlareMul() > 1.02
        && e.flareSeen !== G.flareId && dist < enemySensor(e) * bootFlareMul()) {
      /* výboj štartu reaktora: vidno ho ďalej než bežnú signatúru,
         aj cez kryt — mech v okolí pôjde miesto preskúmať */
      e.flareSeen = G.flareId;
      enemyAlert(e, G.px + (Math.random() - .5) * 16,
        G.pz + (Math.random() - .5) * 16);
    }
    else if (e.state === "combat") {
      if (tracked) {
        e.knownX = G.px; e.knownZ = G.pz; e.loseT = trackLoseTime(e);
      }
      else if ((e.loseT -= dt) <= 0) {
        e.state = "alert"; e.searchT = 0; e.searchBase = null;
      }
    }
    if ((e.duel || e.hunt) && e.state === "patrol" && !G.over) {
      e.huntT -= dt;
      if (e.huntT <= 0) {
        e.huntT = 16 + Math.random() * 8;
        if (!G.sunk) enemyAlert(e, G.px + (Math.random() - .5) * 140,
          G.pz + (Math.random() - .5) * 140);
      }
    }
    if (G.sunk && !e.sunk) waitAshore(e);
    var legMul = Math.max(0.35, 1 - e.legWear)
      * waterSpeedMul(e.x, e.z, e.esc) /* voda spomaľuje podľa veľkosti aj nepriateľa */
      * wreckSpeedMul(e.x, e.z) * (1 + e.boost)
      * loadoutSpeedMul(e.weapons.map(function (w) { return w.key; }), e.def,
          e.weapons.map(function (w) { return w.int > 0; })); /* náklad -10/+30 % symetricky */
    var slowMul = legMul * slopeSpeedMul(e.x, e.z, Math.sin(e.heading), Math.cos(e.heading));
    var mv = 0, strafe = 0, headTarget = e.heading, torsoTarget, aim, around = false, look = null; /* look = [x, výška, z], kam sklopí trup */
    var last = lastStand(e, dt);
    e.strafeT -= dt;
    if (e.strafeT <= 0) {
      e.strafeT = (2 + Math.random() * 3)
        * (e.strat && e.strat.strafeMul > 1.5 ? 0.45 : 1); /* flanker mení smer často */
      e.strafeDir *= -1;
    }
    if (e.state === "combat") {
      var tx = tracked ? G.px : e.knownX, tz = tracked ? G.pz : e.knownZ;
      var td = Math.hypot(tx - e.x, tz - e.z);
      aim = headTarget = tracked ? Math.atan2(tx - e.x, tz - e.z) : enemyHeadTo(e, tx, tz);
      look = [tx, tracked ? playerBodyPoint(4.65, 0).y : terrainH(tx, tz) + 5, tz];
      if (tracked) {
        /* drží si bojovú vzdialenosť podľa triedy/výzbroje a strafuje —
           z 200 m strieľa a približuje sa len po svoj preferred range,
           nie rovno pred hlavne */
        var pref = enemyPreferredRange(e);
        if (dist > pref + 18) mv = e.speed * slowMul;
        else if (dist < pref - 55 && G.elapsed > e.holdT)
          mv = -e.speed * (e.pilot && e.pilot.strat === "kiter" ? 0.8 : 0.45) * slowMul;
        strafe = (dist > pref ? 1.7 : 3.2) * slowMul * e.strafeDir
          * (e.strat ? e.strat.strafeMul : 1);
        if (G.decks && mv > 0) { /* vidí ho cez rieku či ponad plošinu: nohy obchádzajú, veža mieri */
          headTarget = enemyHeadTo(e, tx, tz);
          around = e.way && e.way[0] !== tx;
          if (around) strafe = 0;
        }
        /* NÁRAZ: RAM-MASTER (BARAN, KLADIVO) občas vyrazí rovno do
           teba — a mech bez funkčných zbraní nemá čo iné. Charge
           je rýchlejší než chôdza, ale riadi ho otáčanie nôh, takže
           úkrok nabok ho minie; končí ho až náraz (applyRamDamage)
           alebo minutie. Potom nasleduje pauza, počas ktorej bojuje
           normálne na svoju vzdialenosť; kto nemá čím, ide hneď znova.
           Keď stojí priblízko, najprv si na rozbeh cúvne. */
        if (e.ramCdT == null) e.ramCdT = 3.5 + Math.random() * 4;
        e.ramCdT -= dt;
        var facingP = dist > 0.01
          ? (dx * Math.sin(e.heading) + dz * Math.cos(e.heading)) / dist : 1;
        var ramming = last === "ram" || (e.pilot.strat === "ram" && e.ramCdT <= 0 && e.legWear < 0.7);
        if (e.chargeT > 0) {
          e.chargeT -= dt;
          if (facingP < 0.1 || e.chargeT <= 0) e.chargeT = 0;
          else { mv = Math.min(e.speed * 1.22, e.def.speed * 0.375) * slowMul; strafe = 0; }
        } else if (ramming && dist < 18 && e.backT < 3) {
          e.backT += dt; mv = -e.speed * 0.45 * slowMul; strafe = 0;
        } else if (ramming && dist < 80 && G.elapsed > G.graceUntil && facingP > 0.72) {
          e.chargeT = Math.min(6, dist / Math.max(2, e.speed) + 1.2);
          e.ramCdT = e.chargeT + 8 + Math.random() * 5; e.backT = 0;
          mv = Math.min(e.speed * 1.22, e.def.speed * 0.375) * slowMul; strafe = 0;
        } else if (last === "ram") strafe = 0;
      } else if (td > 14) mv = e.speed * slowMul; /* za krytom: na poslednú známu polohu */
      torsoTarget = e.torsoJam ? e.torsoJamAng
        : clamp(((aim - e.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI,
            -e.twist, e.twist);
    } else if (e.state === "alert") {
      var ad = Math.hypot(e.knownX - e.x, e.knownZ - e.z);
      if (ad > 9) {
        headTarget = enemyHeadTo(e, e.knownX, e.knownZ);
        mv = e.speed * 0.85 * slowMul;
        e.searchBase = null;
      } else { /* na mieste: rozhliadanie, potom späť na hliadku */
        if (e.searchBase == null) e.searchBase = e.heading;
        e.searchT += dt;
        headTarget = e.searchBase + Math.sin(e.searchT * 0.65) * 1.15;
        if (e.searchT > 7 * (e.strat ? e.strat.trackMul : 1)) {
          e.state = "patrol"; e.homeX = e.x; e.homeZ = e.z;
          pickPatrol(e); e.waitT = 1 + Math.random() * 2;
        }
      }
      torsoTarget = e.torsoJam ? e.torsoJamAng
        : Math.sin(G.elapsed * 0.45 + e.phase) * 0.8 * e.twist;
    } else if (e.state === "raid" && nearestConvoyVehicle(e)) {
      /* ÚTOK NA KONVOJ: ide po vozidlách, nie po hráčovi — kým ho
         hráč netrafí alebo sa nepriblíži pod 38 m (vtedy combat) */
      var raidV = nearestConvoyVehicle(e);
      var rvd = Math.hypot(raidV.x - e.x, raidV.z - e.z);
      headTarget = Math.atan2(raidV.x - e.x, raidV.z - e.z);
      look = [raidV.x, terrainH(raidV.x, raidV.z) + 2.2, raidV.z];
      if (rvd > 48) mv = e.speed * 0.92 * slowMul;
      else strafe = 1.9 * slowMul * e.strafeDir;
      torsoTarget = e.torsoJam ? e.torsoJamAng
        : clamp(((headTarget - e.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI,
            -e.twist, e.twist);
      e.raidCd -= dt;
      if (rvd <= 68 && e.raidCd <= 0 && G.elapsed > G.graceUntil && !G.over
          && !segmentBuilding(e.x, e.z, raidV.x, raidV.z)
          && !segmentTerrain(e.x, e.z, raidV.x, raidV.z)) {
        enemyConvoyFire(e, raidV);
        e.raidCd = 2.6 + Math.random() * 1.3;
      }
    } else if (e.raid && nearestCityBuilding(e)) {
      /* ÚTOK NA MESTO: bez kontaktu s hráčom ide po najbližšej budove
         a strieľa do nej; zásah, hluk paľby aj senzor ho prepnú na
         hráča ako doteraz (combat / alert majú prednosť) */
      var raidB = nearestCityBuilding(e);
      var rd = Math.hypot(raidB.x - e.x, raidB.z - e.z);
      aim = headTarget = Math.atan2(raidB.x - e.x, raidB.z - e.z);
      look = [raidB.x, terrainH(raidB.x, raidB.z) + Math.min(raidB.h * 0.55, 7), raidB.z];
      if (rd > 44) { mv = e.speed * 0.92 * slowMul; headTarget = enemyHeadTo(e, raidB.x, raidB.z); }
      else strafe = 1.9 * slowMul * e.strafeDir;
      torsoTarget = e.torsoJam ? e.torsoJamAng
        : clamp(((aim - e.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI,
            -e.twist, e.twist);
      e.raidCd -= dt;
      if (rd <= 60 && e.raidCd <= 0 && G.elapsed > G.graceUntil && !G.over
          && !segmentBuilding(e.x, e.z, raidB.x, raidB.z, raidB)
          && !(MAP.faults && segmentTerrain(e.x, e.z, raidB.x, raidB.z))) {
        enemyRaidFire(e, raidB);
        e.raidCd = 2.8 + Math.random() * 1.4;
      }
    } else { /* patrol */
      if (e.den && Math.hypot(e.den.x - e.x, e.den.z - e.z) < 8) headTarget = denFace(e);
      else if (e.waitT > 0) {
        e.waitT -= dt;
      } else {
        var pd = Math.hypot(e.patrolX - e.x, e.patrolZ - e.z);
        headTarget = enemyHeadTo(e, e.patrolX, e.patrolZ);
        mv = e.speed * (e.rush ? 0.85 : 0.42) * slowMul; /* rush: beží po stratenú vlajku */
        e.patrolT -= dt;
        if (pd < (e.crate ? 1 : 7) || e.patrolT <= 0) { /* na krabicu treba vojsť */
          pickPatrol(e);
          e.waitT = (1.5 + Math.random() * 3.5)
            * (e.pilot && e.pilot.strat === "ambusher" ? 2.4 : 1); /* ambusher číha */
        }
      }
      torsoTarget = e.torsoJam ? e.torsoJamAng
        : Math.sin(G.elapsed * 0.35 + e.phase) * 0.75 * e.twist;
    }
    if (last === "run") {
      headTarget = enemyHeadTo(e, e.runTo[0], e.runTo[1]);
      mv = e.speed * slowMul; strafe = e.chargeT = 0; around = true;
    }
    if (e.perch) { mv = strafe = e.chargeT = 0; headTarget = perchTurn(e, dt); }
    if (e.torsoJam && e.state === "combat") headTarget -= e.torsoJamAng;
    if (e.detourT > 0) { /* obchádzka: najprv od prekážky, potom popri nej */
      e.detourT -= dt;
      headTarget += e.detourDir * (e.detourT > 2 ? 2.1 : 1.2);
    }
    var dh = ((headTarget - e.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    /* otáčanie nôh podľa štatistiky mecha presne ako u hráča
       (turn × 0,85, poškodené nohy spomaľujú rovnako); veža má
       twistRate z definícií tiež spoločnú. Rozdiel robí len pilot
       na preferovanom mechovi (+10 %). */
    var turnRate = (e.turn || 0.85) * 0.85 * (1 - e.legWear * 0.25)
      * (e.pilotMul || 1);
    var dHead = clamp(dh, -turnRate * dt, turnRate * dt);
    e.heading += dHead;
    if (G.decks && (!MAP.faults || G.deckNear[deckKey(e.x, e.z)]) && (!tracked || around) && Math.abs(dh) > 0.7) mv *= 0.25; /* v úzkych uliciach sa najprv otočí */
    var efx = Math.sin(e.heading), efz = Math.cos(e.heading);
    var erx = Math.cos(e.heading), erz = -Math.sin(e.heading);
    if (strafe) { /* pilot rozhodne, či a ako rýchlo uskočí; strop má podľa mecha ako ty */
      var sideMax = SIDE_PACE * e.def.speed * 0.25 * legMul
        * slopeSpeedMul(e.x, e.z, erx * Math.sign(strafe), erz * Math.sign(strafe));
      strafe = clamp(strafe, -sideMax, sideMax);
    }
    moveOnGround(e, e.def, efx * mv + erx * strafe, efz * mv + erz * strafe, dt);
    var ox = e.x, oz = e.z;
    e.x = clamp(e.x + e.velX * dt, -MAP.w / 2 + 16, MAP.w / 2 - 16);
    e.z = clamp(e.z + e.velZ * dt, -MAP.d / 2 + 16, MAP.d / 2 - 16);
    var pc = collideSolids(e.x, e.z, 1.7 * bigMechMul(e.esc), ox, oz);
    if (G.decks) pc = hopStep(e, ox, oz, pc, 1.7 * bigMechMul(e.esc), dt, e.hopT > G.elapsed);
    /* zaprel sa (kapsa medzi kameňmi, stena domu)? Nakráčal 5 m a skoro
       sa nepohol: skúsi to bokom, nabudúce z druhej strany a väčším
       oblúkom. Po snímkach sa to merať nedá, v kapse sa mech chveje. */
    e.tryD = (e.tryD || 0) + Math.hypot(efx * mv + erx * strafe, efz * mv + erz * strafe) * dt;
    if (pc[0] !== e.x || pc[1] !== e.z) {
      if (!tracked || !G.decks || !deckEdges(e.x, e.z, 1.7 * bigMechMul(e.esc))) e.tryHit = true;
      else if (!(e.edgeT > G.elapsed)) { e.edgeT = G.elapsed + 1.5; e.strafeDir *= -1; } /* zábradlie mosta: úkrok na druhú stranu */
    }
    if (e.tryD > 5 || e.detourT > 2) {
      if (e.tryD > 5 && e.tryHit && Math.hypot(pc[0] - e.tryX, pc[1] - e.tryZ) < 1.5) {
        e.detourN = G.elapsed - (e.detourAt || -99) < 20 ? Math.min(4, e.detourN + 1) : 0;
        e.detourAt = G.elapsed;
        e.detourT = 4.5 + e.detourN * 2;
        e.detourDir = -(e.detourDir || e.strafeDir);
      }
      e.tryD = 0; e.tryHit = false; e.tryX = pc[0]; e.tryZ = pc[1];
    }
    var pace = groundPace(e);
    stopSkidAt(e, pc[0] - e.x, pc[1] - e.z);
    e.x = pc[0]; e.z = pc[1];
    G.destructibles.forEach(function (d) {
      if (d.dead || d.type !== "tree") return;
      var ddx = e.x - d.x, ddz = e.z - d.z, rr = d.radius + 1.5, dd = Math.hypot(ddx, ddz);
      if (dd > 0.01 && dd < rr) {
        /* symetricky: aj nepriateľský mech strom prevalí, nezasekne sa oň */
        if (pace > 0.5) ramTree(d, e.velX / pace, e.velZ / pace);
        else { e.x = d.x + ddx / dd * rr; e.z = d.z + ddz / dd * rr; }
      }
    });
    if (pace > 0.5) stompCars(e.x, e.z, 1.4 * e.esc);
    /* aj nepriateľ pri točení na mieste presľapuje a kroky mu znejú */
    var yawRate = dt > 0 ? dHead / dt : 0;
    var gaitSpeed = e.air ? 0 : Math.hypot(mv, strafe) + Math.abs(turnStepSpeed(yawRate, e.esc, mv));
    e.walk += gaitAdvance(e.refs, gaitSpeed, dt, strafe);
    if (footfall(e.refs) && gaitSpeed > 1.2) sndEnemyStep(e, gaitSpeed);
    e.torsoAng += clamp(torsoTarget - e.torsoAng, -e.twistRate * dt, e.twistRate * dt);
    /* sklon trupu: rovnaké medze aj rýchlosť ako hráč */
    var tilt = look ? clamp(Math.atan2(look[1] - terrainH(e.x, e.z) - e.barTop * 0.75,
      Math.max(6, Math.hypot(look[0] - e.x, look[2] - e.z))), PITCH_MIN, PITCH_MAX) : 0;
    e.pitch += clamp(tilt - e.pitch, -PITCH_RATE * dt, PITCH_RATE * dt);
    /* paľba len na trackingom držaný cieľ (2x senzor, na dohľad,
       nie cez hustý les); vzdialenosť potom rozhoduje dosah
       konkrétnej zbrane (enemyUsableWeapons) */
    e.fireCd -= dt;
    if (e.fireCd < 0 && e.state === "combat" && tracked
        && G.elapsed > G.graceUntil && !G.over)
      enemyFire(e, dist);
    /* transform + animácia; vo vode brodí ako hráč (mechBaseY) */
    var gy = footY(e);
    skidSpray(e, e.x, e.z, dt);
    e.refs.pivot.position.set(e.x, gy, e.z);
    e.refs.root.rotation.y = e.heading;
    e.refs.root.rotation.x = -Math.atan(clamp(
      groundRise(e.x, e.z, Math.sin(e.heading), Math.cos(e.heading), 4) / 8,
      -0.8, 0.8)) * 0.5; /* naklonenie do svahu */
    e.ref.x = e.x; e.ref.z = e.z; e.ref.heading = e.heading; e.ref.baseY = gy;
    animateMech(e.refs, e.walk + e.phase, gaitSpeed, e.legWear, e.torsoAng, e.pitch,
      e.flashT * 0.12, 0, 1 - e.parts.la, 1 - e.parts.ra, dt, hopBend(e, 0, dt),
      { move: mv, side: strafe, yaw: yawRate });
    aimEnemyGuns(e, dt);
    var hpF = clamp(e.hp / e.maxHp, 0, 1);
    var tint = 0.45 + 0.55 * hpF;
    if (e.refs.mats) Object.keys(e.refs.mats).forEach(function (k) {
      if (/^armor(:|$)/.test(k)) e.refs.baseMats[k].albedoColor.scaleToRef(tint, e.refs.mats[k].albedoColor);
    });
    emitterRates(e.ref, "torso", hpF);
    if (Math.abs(mv) > 4 && Math.random() < dt * 1.6) {
      spawnDust(e.x, splashY(e, e.x, e.z), e.z, splashKind(e, e.x, e.z), 2, 1);
    }
  }
}

/* ---------- kamery ---------- */
var camPos = new B.Vector3(0, 10, -150), camTarget = new B.Vector3(0, 4, -120), camSunk = false;
function updateCamera(dt) {
  /* výška mecha, nie dna: vo vode mech brodí (mechBaseY), kamera aj
     pohľad sa držia jeho trupu, nie 6 m hlbokého dna jazera */
  var baseY = footY(G);
  var desired, look;
  /* po zapnutí sa kamera sama plynule vráti za mech (orbit → 0);
     so zaseknutým pásom vo vonkajšom pohľade rozhliadanie drží,
     kým ho pilot sám nevráti — vracia sa len zvislá odchýlka
     z vypnutého stavu, sklon tam patrí zbraniam */
  if (G.power !== "off" && (G.camOrbit || G.camOrbitPitch)) {
    var decay = Math.exp(-dt * 2.8);
    if (!jamFreeLook()) {
      G.camOrbit *= decay;
      if (Math.abs(G.camOrbit) < 0.002) G.camOrbit = 0;
    }
    G.camOrbitPitch *= decay;
    if (Math.abs(G.camOrbitPitch) < 0.002) G.camOrbitPitch = 0;
  }
  if (G.camMode === 2) {
    /* kokpit: kamera v oku, interiér ukotvený na torzo; vypnutý pilot
       otáča hlavou (orbit), torzo aj interiér stoja */
    if (typeof cockpit !== "undefined" && cockpit) {
      cockpit.computeWorldMatrix(true);
      desired = cockpit.getAbsolutePosition();
      camera.position.copyFrom(desired);
      /* TLUMENÝ BOBBING: orientácia kamery sa neberie celá
         z hojdajúceho sa torza — panva pri chôdzi protirotuje a roluje,
         takže svet pod pevným mieridlom v strede obrazovky utekal
         do strán a zásah nesedel s mieridlom. Základ je smer veže
         (heading − torso, pitch) a z hojdania torza sa do pohľadu
         primieša len asi tretina (slerp podľa rýchlosti chôdze),
         zvislé hojdanie oka sa tlmí asi o polovicu: bobbing cítiť,
         ale mieridlo sa pri kráčaní hýbe len mierne. Spätný ráz
         paľby, sklon zveseného trupu pri vypnutí a rozhliadanie
         vypnutého pilota zostávajú celé. */
      var aimYaw = G.heading - G.torso + (G.camOrbit || 0);
      /* sklon kamery zrkadlí trup: zvesenie pri vypnutí aj náklon
         čupnutia (+0,10 v animateMech). Bez čupnutia sa rám kabíny
         voči kamere pootočil a strecha pri powerdown ušla z obrazu. */
      var aimPitch = G.pitch - (G.droop || 0) * 0.20
        - (G.crouchAmt || 0) * 0.10 - (G.recoil || 0)
        + (G.camOrbitPitch || 0);
      var aimQ = B.Quaternion.RotationAxis(B.Axis.Y, aimYaw)
        .multiply(B.Quaternion.RotationAxis(B.Axis.X, -aimPitch));
      var gaitAmp = Math.tanh(Math.abs(G.gaitSpeed != null ? G.gaitSpeed : G.speed) / 3.2) * (1 - (G.legWear || 0) * 0.45);
      var torsoQ = cockpit.absoluteRotationQuaternion;
      camera.rotationQuaternion = torsoQ
        ? B.Quaternion.Slerp(aimQ, torsoQ, 0.35 * gaitAmp) : aimQ;
      /* zvislý bob oka okolo jeho strednej výšky: nechaj asi 45 % */
      camera.position.y -= 0.55 * (Math.abs(Math.cos(G.walk)) - 0.5) * 0.17 * gaitAmp
        * (playerRefs.motion ? playerRefs.motion.bob / 0.12 : 1);
      var sh = shake * 0.35;
      camera.position.x += (Math.random() - .5) * sh;
      camera.position.y += (Math.random() - .5) * sh;
      camPos.copyFrom(camera.position);
    }
    shake = Math.max(0, shake - dt * 1.6);
    return;
  }
  camera.rotationQuaternion = null;
  camera.upVector.set(0, 1, 0); /* po kokpite by ostalo naklonené podľa trupu, Babylon ho sám nevráti */
  var scale = G.mech.scale;
  /* KAMERA CEZ RAMENO, smer = smer mierenia. Kamera obieha okolo
     bodu pri ramene mecha (posunutá doprava a nad hlavu), takže mech
     je vľavo dole od mieridla a neprekrýva ho — vidíš cez neho aj
     v blízkom pohľade. Pohľad kamery je presne rovnobežný so smerom
     veže (yaw + pitch), takže stred obrazovky je bod, do ktorého sa
     zbrane zbiehajú; platí rovnako pre blízku aj vzdialenú kameru,
     vzdialená je len ďalej a vyššie. V portréte sa posun zmenší a
     kamera cúvne, nech mech nezíde z úzkeho záberu. */
  var far = G.camMode === 1;
  var portrait = window.innerWidth < window.innerHeight;
  var dist = ((far ? 29 : 13.5) * scale + (far ? 6 : 2.5)) * (portrait ? 1.22 : 1);
  var side = (far ? 3.0 : 2.4) * scale * (portrait ? 0.6 : 1);
  var lift = (far ? 9.0 : 2.7) * scale;
  /* pody nad kabínou by inak stáli rovno vedľa mieridla */
  if (playerRefs.fixedCab && !far) lift = Math.max(lift, (playerRefs.topY - 4.4) * scale);
  /* vypnutý mech: kamera obieha okolo neho (camOrbit), mech sa neotáča;
     zapnutý: orbit je 0 a kamera je za vežou ako doteraz */
  var yaw = G.heading - G.torso + G.camOrbit;
  var lookPitch = clamp(G.pitch + G.camOrbitPitch, -0.75, 0.85);
  var end = G.endCam, midY = 4.9 - playerRefs.crouchDrop * (G.crouchAmt || 0);
  if (end) { /* krúži okolo mecha: vrak leží, víťaz stojí */
    yaw = end.yaw; lookPitch = end.dead ? -0.38 : -0.2; side = lift = 0; midY = end.dead ? 1.6 : 3.9;
    dist = (6 + (end.dead ? 9 : 11) * scale) * (portrait ? 1.3 : 1);
  }
  var dir = new B.Vector3(Math.sin(yaw) * Math.cos(lookPitch),
    Math.sin(lookPitch), Math.cos(yaw) * Math.cos(lookPitch));
  var right = new B.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  var pivot = new B.Vector3(G.px,
    baseY + midY * scale, G.pz);
  desired = pivot.add(right.scale(side)).subtract(dir.scale(dist));
  desired.y += lift;
  /* kamera sa neponorí do terénu, vody ani budovy za mechom; k mechovi
     celému pod hladinou ide za ním */
  for (var cc = 0; MAP.faults && cc < 7 && rough(desired.x, desired.z, 1.5) && terrainH(desired.x, desired.z) + 1.6 > desired.y; cc++)
    desired = pivot.add(desired.subtract(pivot).scale(0.8)); /* stena za chrbtom: kamera príde bližšie, nevylezie na ňu */
  if (!!G.sunk !== !!camSunk) { camSunk = G.sunk; G.camSnap = true; }
  if (G.sunk) desired = deepCam(pivot, desired);
  else {
    var minY = terrainH(desired.x, desired.z) + 1.6;
    if (G.inWater) minY = Math.max(minY, WATER_Y + 0.6);
    if (desired.y < minY) desired.y = minY;
  }
  for (var ci = 0; ci < 8 && pointInBuilding(desired.x, desired.y, desired.z, 0.4); ci++)
    desired = pivot.add(desired.subtract(pivot).scale(0.82));
  if (end) for (ci = 0; ci < 5 && segmentBuilding(G.px, G.pz, desired.x, desired.z); ci++) /* dom pred mechom: bližšie k nemu */
    desired = pivot.add(desired.subtract(pivot).scale(0.82));
  if (G.camSnap) { camPos.copyFrom(desired); G.camSnap = false; }
  else {
    var lerpF = 1 - Math.exp(-dt * (far ? 3.4 : 6.0));
    camPos.x += (desired.x - camPos.x) * lerpF;
    camPos.y += (desired.y - camPos.y) * lerpF;
    camPos.z += (desired.z - camPos.z) * lerpF;
  }
  camera.position.copyFrom(camPos);
  var sh2 = shake * 0.5;
  camera.position.x += (Math.random() - .5) * sh2;
  camera.position.y += (Math.random() - .5) * sh2;
  if (end) camTarget.copyFrom(pivot);
  else camTarget.copyFrom(camera.position).addInPlace(dir.scale(100));
  camera.setTarget(camTarget);
  shake = Math.max(0, shake - dt * 1.6);
  /* auto-priehľadnosť: menší nepriateľ priamo za hráčom nesmie zmiznúť */
  var occluded = false;
  G.enemies.forEach(function (e) {
    if (e.fallen) return;
    var ex = e.x - G.px, ez = e.z - G.pz, ed = Math.hypot(ex, ez);
    if (ed > 26 || ed < 0.01) return;
    var cx = camera.position.x - G.px, cz = camera.position.z - G.pz;
    var cd = Math.hypot(cx, cz) || 1;
    if ((ex * cx + ez * cz) / (ed * cd) > 0.93 && e.esc < G.mech.scale * 1.02)
      occluded = true;
  });
  var fadeTarget = occluded ? 0.16 : 1;
  G.fadeCur += (fadeTarget - G.fadeCur) * Math.min(1, dt * 7);
  if (playerRefs && playerRefs.mats) {
    Object.keys(playerRefs.mats).forEach(function (k) {
      if (!/^(armor|armorDark|accent)(:|$)/.test(k)) return; /* aj materiály zbraní (modelPartMat) */
      var m = playerRefs.mats[k];
      m.alpha = G.fadeCur; m.transparencyMode = G.fadeCur < 0.99 ? 2 : 0;
    });
  }
}

/* ---------- HUD aktualizácia ---------- */
function ensureHpEl(e) {
  if (e.hpEl) return;
  var el = document.createElement("div");
  el.className = "hpbar";
  el.innerHTML = "<div class='track'><div class='fill'></div></div>";
  document.getElementById("hpBars").appendChild(el);
  e.hpEl = el;
  e.fillEl = el.querySelector(".fill");
}
function updateHealthBars(dt) {
  G.enemies.forEach(function (e) {
    ensureHpEl(e);
    var dist = Math.hypot(e.x - G.px, e.z - G.pz);
    var topY = footY(e) + (e.fallen ? 3.4 : e.barTop + 1.1);
    var p = projectToScreen(e.x, topY, e.z);
    /* nad nepriateľom je len pás zdravia, detail má panel cieľa a pravý
       displej. Pás len pri kontakte senzora/trackingu (výnimky: paľba na
       teba na dohľad, powerup) — strop je tracking dosah, nie pevných
       300 m, inak by kontakt na 350 m menovku nemal */
    var contact = sensorContact(e);
    var plateCap = Math.max(320, playerSensorRange() * 2);
    var known = dist <= plateCap && nameplateShown(e, contact);
    /* za domom či kopcom namiesto pásu silueta mecha (silhouette.js) */
    if (updateShade(e, known, dt) || !known || p.behind || p.x < -80 || p.x > innerWidth + 80 || p.y < -60) {
      e.hpEl.style.display = "none"; return;
    }
    e.hpEl.style.display = "block";
    e.hpEl.style.left = p.x + "px";
    e.hpEl.style.top = p.y + "px";
    e.hpEl.style.opacity = dist > plateCap - 80
      ? Math.max(0.35, 1 - (dist - (plateCap - 80)) / 80) : 1;
    e.hpEl.style.transform = "translate(-50%,-100%) scale(" +
      clamp(105 / Math.max(30, dist), 0.92, 1.12).toFixed(2) + ")";
    var hpF = clamp(e.hp / e.maxHp, 0, 1);
    e.fillEl.style.width = Math.round(hpF * 100) + "%";
    e.fillEl.style.background = partColor(hpF);
    e.hpEl.classList.toggle("tgt", e === G.target); /* ktorého ukazuje panel cieľa */
  });
  for (var i = dmgNums.length - 1; i >= 0; i--) {
    var n = dmgNums[i];
    n.life -= dt; n.y += dt * 2.4;
    if (n.life <= 0) {
      if (n.el.parentNode) n.el.parentNode.removeChild(n.el);
      dmgNums.splice(i, 1); continue;
    }
    var pp = projectToScreen(n.x, n.y, n.z);
    n.el.style.display = pp.behind ? "none" : "block";
    n.el.style.left = pp.x + "px";
    n.el.style.top = pp.y + "px";
    n.el.style.opacity = clamp(n.life / 0.5, 0, 1);
  }
}
function updateHUD(dt, inWater) {
  var groundH = terrainH(G.px, G.pz);
  var bio = biomeAt(G.px, G.pz, groundH);
  document.getElementById("speedo").innerHTML =
    Math.round(groundPace(G) * 3.6) + " <small>km/h" +
    (G.crouchAmt > 0.5 ? " · ⬇" : "") + "</small>";
  var heatPct = clamp(G.heat, 0, 100);
  var heatCol = G.overheated || heatPct >= 90 ? "#ff5347" : heatPct >= 80 ? "#ff7a1a"
    : heatPct >= 60 ? "#ffb000" : "#3ecf5a";
  var heatBarEl = document.getElementById("heatBar"), heatMiniBarEl = document.getElementById("heatMiniBar");
  heatBarEl.style.width = heatPct + "%"; heatBarEl.style.backgroundColor = heatCol;
  if (heatMiniBarEl) { heatMiniBarEl.style.width = heatPct + "%"; heatMiniBarEl.style.backgroundColor = heatCol; }
  document.getElementById("heatWrap").classList.toggle("over", G.overheated);
  var heatMiniEl = document.getElementById("heatMini");
  if (heatMiniEl) heatMiniEl.classList.toggle("over", G.overheated);
  var hl = document.getElementById("heatLabel");
  hl.innerHTML = (G.overheated ? T.sim_offline : heatPct >= 80 ? T.sim_teplo : T.input_teplo) +
    Math.round(heatPct) + T.percent +
    (inWater ? ' <span style="color:var(--cyan);font-size:11px">· ' + T.input_voda_50 + '</span>' : "");
  hl.style.color = G.overheated || heatPct >= 90 ? "var(--red)" : heatPct >= 60 ? "var(--amber)" : "var(--text)";
  document.getElementById("warn").textContent = G.power === "off"
    ? T.sim_vypnuty_pasivny_radar + playerPassive() + " M"
    : G.power === "boot" ? T.input_start_reaktora
    : G.overheated ? T.input_offline
    : G.torsoJam != null ? T.sim_pas_mier_mechom_a_d
    : G.heat >= 90 ? T.input_teplo_poskodzuje_zbrane
    : G.heat >= 80 ? T.input_blizko_prehriatia
    : G.legWear >= .3 ? T.input_nohy_2 +
        Math.round((1 - Math.max(.38, 1 - G.legWear)) * 100) + T.percent
    : G.hp < G.hpMax * .3 ? T.input_kriticky_pancier : "";
  /* vzdialenosť pod zameriavačom = cieľ v kuželi mierenia, nie terén
     za ním (285 m pod zameriavačom pri mechovi na 34 m bolo na nič).
     Bez stupňov sklonu — tie nikto nečíta. */
  var rangeEl = document.getElementById("rangeLbl");
  var _ray = aimRay(), aimD = _ray.dir, aimF = _ray.from, nearEnemy = null, nearDist = 1e9;
  G.enemies.forEach(function (e) {
    if (e.dead) return;
    var dx = e.x - aimF.x, dy = terrainH(e.x, e.z) + 3.1 * (e.esc || 1) - aimF.y,
        dz = e.z - aimF.z, d = Math.hypot(dx, dy, dz);
    if (d < 1 || d > AIM_MAX) return; /* celý dosah LRM */
    var cosA = (dx * aimD.x + dy * aimD.y + dz * aimD.z) / d;
    if (cosA > Math.cos(Math.atan(4.6 / d) + 0.035) && d < nearDist) {
      nearEnemy = e;
      nearDist = Math.hypot(e.x - G.px, e.z - G.pz); /* od mecha, ako aimDist */
    }
  });
  /* číslo = vzdialenosť bodu zameriavača, do ktorého sa zbrane
     zbiehajú; oranžové, keď ten bod leží na nepriateľovi */
  var aimD2 = aimDist();
  rangeEl.textContent = G.power !== "on" ? "—" : Math.round(aimD2) + " m";
  /* rozhliadnutá kamera pri zaseknutom páse: mieridlo zosivie,
     zbrane mieria trupom, nie stredom obrazovky */
  var chEl = document.getElementById("crosshair");
  if (chEl) chEl.classList.toggle("lookaway",
    G.torsoJam != null && G.camMode !== 2 && Math.abs(G.camOrbit || 0) > 0.02);
  /* oranžové len keď bod mieridla naozaj leží na tele nepriateľa,
     nie na zemi vedľa neho v rovnakej vzdialenosti */
  var aimP2 = aimPointVec();
  rangeEl.style.color = nearEnemy && G.power === "on" && aimP2 &&
    Math.abs(nearDist - aimD2) < 10 &&
    Math.hypot(aimP2.x - nearEnemy.x, aimP2.z - nearEnemy.z)
      <= 2.35 * (nearEnemy.esc || 1) + 0.5 ? "#ff8c6a" : "";
  updateMissileHUD();
  updateRocketLock(dt, nearEnemy, nearDist, aimD2);
  updateTargetPanel(dt);
  updateCockpitMfd(dt);
  updateHealthBars(dt);
  updateTorsoDial(false);
  paintStatRows("ar", G.parts, lampStats(playerRefs));
  paintDoll(ownDollRefs[0], ownDollParts());
  var armorPct = Math.round(G.hp / G.hpMax * 100);
  document.querySelector("#armorPanel h4").textContent = G.mech.name + " · " + armorPct + T.percent; /* v čom idem — názov mecha priamo v paneli, aj v kokpite */
  var alphaHud = G.alphaFire || G.keys["KeyG"], f1Hud = G.firing || G.keys["Space"];
  G.loadout.forEach(function (w, i) {
    if (!w) return;
    var grp = G.groups[i] || 0, integ = G.wInt[i];
    var emptyPod = G.ammo && G.ammo[i] != null && G.ammo[i] <= 0;
    var act = !G.overheated && G.power === "on" && integ > 0 && !emptyPod &&
      (alphaHud || slotKeyDown(i) || (grp === 0 && f1Hud) || (grp === 1 && G.firing2));
    var cls = "wrow" + (i === G.selW ? " sel" : "") + (G.cds[i] > 0 ? " hot" : "") +
      (act ? " act" : "") + (integ <= 0 ? " dead" : integ <= 40 ? " dmgd" : "") +
      (emptyPod && integ > 0 ? " empty" : "");
    var stTxt = integ <= 0 ? T.sim_znicena : integ <= 40 ? T.sim_poskodena + Math.round(integ) + "%"
      : integ < 100 ? Math.round(integ) + "%" : "OK";
    var cdTxt = integ <= 0 ? "—" : emptyPod ? T.sim_bez_rakiet
      : (G.overheated || G.power !== "on") ? T.sim_offline_2
      : G.cds[i] > 0 ? G.cds[i].toFixed(1) + " s" : T.sim_ready;
    [["wr_", "wc_", "ws_"], ["mw_", "mc_", "ms_"]].forEach(function (p) {
      var row = document.getElementById(p[0] + i);
      if (!row) return;
      row.className = cls;
      var cd = document.getElementById(p[1] + i), st = document.getElementById(p[2] + i);
      if (st) st.textContent = stTxt;
      if (cd) cd.textContent = cdTxt;
    });
    var chip = document.getElementById("mchip_" + i);
    if (chip) {
      var chipTxt = slotSideLabel(i) + " " + (WSHORT[w] || WEAPONS[w].name) + " " +
        (integ <= 0 ? "✕" : Math.round(integ) + "%") +
        (G.ammo && G.ammo[i] != null ? " · 🚀" + G.ammo[i] : "");
      if (chip.textContent !== chipTxt) chip.textContent = chipTxt;
      chip.className = "wchip" + (integ <= 0 ? " dead" : integ <= 40 ? " dmgd" : "");
    }
  });
  updateRocketAmmoHUD();
  updateRadar(dt);
}


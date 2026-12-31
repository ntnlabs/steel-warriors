/* ============================================================
   STEEL LEGION '89 — js/combat.js
   Boj: mierenie, paľba, projektily, poškodenie nepriateľa aj hráča, náraz mech–mech, špeciálne misie, výhra/prehra.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- mierenie: konvergencia do zameriavača, žiadny aimbot ----------
   Zbrane sa zbiehajú do bodu, na ktorý ukazuje zameriavač (priesečník
   mieridla s terénom / budovou / mechom), takže zásah pristane tam,
   kam ukazuješ — aj na blízko, kde predtým rovnobežné hlavne cieľ
   obchádzali podľa posunu mountu. Žiadne prilepovanie na cieľ, žiadny
   zámok, žiadne predmierenie: bod je čisto geometrický priesečník
   tvojho mieridla, pohybujúcemu sa cieľu predmieruješ ručne ako doteraz. */
function aimDirVec() {
  var yaw = G.heading - G.torso, cp = Math.cos(G.pitch);
  return new B.Vector3(Math.sin(yaw) * cp, Math.sin(G.pitch), Math.cos(yaw) * cp).normalize();
}
function aimFromVec() {
  return new B.Vector3(G.px,
    footY(G)
      + (4.6 - playerRefs.crouchDrop * (G.crouchAmt || 0)) * G.mech.scale, G.pz);
}
function pickShootable(from, dir, range) {
  var ray = new B.Ray(from, dir, range);
  var hit = scene.pickWithRay(ray, function (m) {
    return m.metadata && m.metadata.shootable && m.isPickable !== false
      && m.isEnabled(); /* zničená zbraň je len skrytá */
  });
  return hit && hit.hit ? hit : null;
}
/* Lúč zameriavača: vo VŠETKÝCH pohľadoch priamo z kamery jej
   skutočným smerom — teda presne cez stred obrazovky, kde je
   mieridlo. V kokpite sa predtým mierilo lúčom z trupu (aimFromVec,
   asi 2,5 m pod okom pilota): bod konvergencie ležal pod krížom a
   laser — ktorý nemá balistický pokles — dopadal pod zameriavač,
   na blízko o metre. Teraz je mieridlo pravda aj v kokpite a zbrane
   sa do jeho bodu zbiehajú ako doteraz; rakety si oblúk a pokles
   držia ďalej. Kamera sa aktualizuje pred paľbou (frame), takže
   lúč sedí s obrazom toho istého framu vrátane bobbing a spätného
   rázu. */
function aimRay() {
  /* zaseknutý pás a kamera rozhliadnutá nabok: zbrane, číslo pod
     mieridlom aj pípanie zámku patria smeru zaseknutého trupu,
     nie pohľadu kamery — rozhliadanie nesmie mieriť za vežu */
  if (G && G.torsoJam != null && G.camMode !== 2
      && Math.abs(G.camOrbit || 0) > 0.02)
    return { from: aimFromVec(), dir: aimDirVec() };
  if (G && typeof camera !== "undefined" && camera)
    return { from: camera.position.clone(),
      dir: camera.getDirection(B.Vector3.Forward()).normalize() };
  return { from: aimFromVec(), dir: aimDirVec() };
}
/* dosah zameriavača: musí stačiť aj na najdlhší dostrel (LRM na CATAPULTE 720 m) */
var AIM_MAX = 760;
/* za okrajom mapy už terén nie je vidieť: strela ani mieridlo sa oň neoprú */
function onMap(x, z) { return Math.abs(x) <= MAP.w / 2 && Math.abs(z) <= MAP.d / 2; }
function aimRange(from, dir) {
  /* analytický pochod lúča nad terénom — pickWithRay proti 28k
     trojuholníkom každý frame by bol zbytočne drahý */
  var prevD = 0, prevGap = from.y - terrainH(from.x, from.z);
  for (var d = 4; d <= AIM_MAX; d += 4) {
    var x = from.x + dir.x * d, y = from.y + dir.y * d, z = from.z + dir.z * d;
    if (!onMap(x, z)) break;
    var gap = y - terrainH(x, z);
    if (gap <= 0) {
      var lo = prevD, hi = d;
      for (var i = 0; i < 8; i++) {
        var mid = (lo + hi) / 2;
        var mx = from.x + dir.x * mid, my = from.y + dir.y * mid, mz = from.z + dir.z * mid;
        if (my - terrainH(mx, mz) > 0) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    }
    prevD = d; prevGap = gap;
  }
  return 0; /* do neba */
}
/* Vzdialenosť bodu zameriavača: najbližší priesečník mieridla
   s terénom, budovou, stromom alebo mechom. Mech sa meria presne podľa
   dielov (mechHit): zbrane v rukách trčia mimo trupu a lúče by sa inak
   zbiehali až na zemi za ním. Volá sa každý frame pre HUD aj pri každom
   výstrele pre konvergenciu, výsledok sa cachuje na frame. */
var frameNo = 0, aimCache = { f: -1, d: 320, p: null, sky: false };
function rayCylDist(from, dir, cx, cz, r, y0, y1) {
  var ox = from.x - cx, oz = from.z - cz;
  var a = dir.x * dir.x + dir.z * dir.z;
  if (a < 1e-6) return 0;
  var b = 2 * (ox * dir.x + oz * dir.z), c = ox * ox + oz * oz - r * r;
  var disc = b * b - 4 * a * c;
  if (disc < 0) return 0;
  var t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 1.5) t = (-b + Math.sqrt(disc)) / (2 * a); /* vnútri valca: výstupná stena */
  if (t < 1.5) return 0;
  var y = from.y + dir.y * t;
  return (y >= y0 && y <= y1) ? t : 0;
}
function aimDist() {
  if (aimCache.f === frameNo) return aimCache.d;
  var ray = aimRay(), from = ray.from, dir = ray.dir;
  /* zameriavač aj číslo pod ním musia dosiahnuť celý dosah podu,
     inak lock na diaľku nikdy nepípne */
  var land = aimRange(from, dir), best = clamp(land || 320, 4, AIM_MAX);
  G.enemies.forEach(function (e) {
    if (e.dead) return;
    var gy = footY(e), esc = e.esc || 1;
    var ex = e.x - from.x, ez = e.z - from.z, flat = Math.hypot(dir.x, dir.z) || 1;
    if (Math.abs(ex * dir.z - ez * dir.x) / flat < (4.2 * esc + (e.fallen ? e.barTop : 0))
        && ex * dir.x + ez * dir.z > -4 * esc) {
      var mh = mechHit(e.ref, from, dir, best);
      if (mh) { best = Math.max(1, mh.point.subtract(from).length()); return; }
    }
    /* mieridlo medzi nohami či pod rukou: zbiehať sa pri trupe */
    var t = rayCylDist(from, dir, e.x, e.z, 2.0 * esc,
      gy - 0.5, gy + (e.fallen ? 3.2 : e.barTop + 0.4));
    if (t && t < best) best = t;
  });
  (G.convoy || []).forEach(function (v) {
    if (v.dead) return;
    var gy = terrainH(v.x, v.z);
    var t = rayCylDist(from, dir, v.x, v.z, 2.3, gy - 0.5, gy + 4.2);
    if (t && t < best) best = t;
  });
  G.destructibles.forEach(function (d) {
    if (d.dead || d.type !== "tree") return;
    var gy = terrainH(d.x, d.z);
    var t = rayCylDist(from, dir, d.x, d.z, Math.max(0.7, d.radius * 0.55),
      gy - 0.5, gy + d.top);
    if (t && t < best) best = t;
  });
  /* budovy: pochod po lúči + bisekcia na stenu (ďaleký bod hrubším
     krokom, bisekcia stenu aj tak doladí) */
  var step = best > 420 ? 4 : 2.5, prev = 0;
  for (var t2 = step; t2 < best; t2 += step) {
    var x = from.x + dir.x * t2, y = from.y + dir.y * t2, z = from.z + dir.z * t2;
    if (pointInBuilding(x, y, z, 0)) {
      var lo = prev, hi = t2;
      for (var i = 0; i < 7; i++) {
        var mid = (lo + hi) / 2;
        if (pointInBuilding(from.x + dir.x * mid, from.y + dir.y * mid,
            from.z + dir.z * mid, 0)) hi = mid; else lo = mid;
      }
      best = Math.max(4, hi);
      break;
    }
    prev = t2;
  }
  aimCache.f = frameNo;
  aimCache.sky = !land && best === 320;
  aimCache.p = from.add(dir.scale(best));
  /* vzdialenosť pre HUD a LRM sa meria od mecha, nie od kamery za ním */
  aimCache.d = Math.max(1, aimCache.p.subtract(aimFromVec()).length());
  return aimCache.d;
}
function aimPointVec() {
  aimDist();
  return aimCache.p;
}
function playerWeapon(idx) {
  return mech.weapons.filter(function (w) { return w.idx === idx; })[0] || null;
}
function mountPosPlayer(idx) {
  var w = playerWeapon(idx);
  if (w) return w.muzzle.getAbsolutePosition();
  return aimFromVec();
}
function isRocketKey(k) { return k === "lrm" || k === "srm"; }
/* Pozície funkčných raketových podov so salvami: mech bez rakiet — aj
   ten, ktorému pod v boji vybuchol (integrita 0) alebo sa vyprázdnil —
   varovanie o minimálnom dosahu ani pípanie locku nesmie dostať. */
function rocketPods() {
  return G.loadout.map(function (k, i) { return i; }).filter(function (i) {
    return isRocketKey(G.loadout[i]) && (G.wInt[i] == null || G.wInt[i] > 0)
      && !(G.ammo && G.ammo[i] != null && G.ammo[i] <= 0);
  });
}
function updateMissileHUD() {
  var hud = document.getElementById("lockHud"), mk = document.getElementById("lockMarker");
  mk.style.display = "none";
  var pods = rocketPods();
  if (!pods.length || G.over || G.power !== "on") { hud.style.display = "none"; return; }
  var minR = Math.min.apply(null, pods.map(function (i) { return WEAPONS[G.loadout[i]].minRange || 0; }));
  var yaw = G.heading - G.torso, fx = Math.sin(yaw), fz = Math.cos(yaw),
      near = null, nearD = 1e9;
  G.enemies.forEach(function (e) {
    if (e.dead) return;
    var dx = e.x - G.px, dz = e.z - G.pz, d = Math.hypot(dx, dz);
    if (d < minR && d < nearD && (d < .01 || (dx * fx + dz * fz) / d > Math.cos(.55))
        /* varovanie neprezradí, čo pilot nevie: nič spoza domu či hrebeňa,
           mech bez kontaktu senzora len keď naň sám mieri krížom */
        && (sensorContact(e) || Math.abs(dx * fz - dz * fx) < 2.5 * e.esc)
        && !segmentBuilding(G.px, G.pz, e.x, e.z) && !segmentTerrain(G.px, G.pz, e.x, e.z)) {
      near = e; nearD = d;
    }
  });
  if (!near) { hud.style.display = "none"; return; }
  hud.style.display = "block";
  var txt = document.getElementById("lockTxt"), bar = document.getElementById("lockBar");
  txt.innerHTML = T.combat_prilis_blizko + Math.round(nearD) + T.combat_m_min_dosah_rakiet + minR + " m";
  txt.style.color = "#ff4fd8";
  bar.style.width = Math.max(8, Math.min(100, Math.round(nearD / Math.max(1, minR) * 100))) + "%";
  bar.style.background = "#ff4fd8";
}

/* ---------- čísla poškodenia ---------- */
function spawnDmgNum(x, y, z, txt, kind) {
  if (!hpBarLayer) hpBarLayer = document.getElementById("hpBars");
  if (!hpBarLayer) return;
  if (dmgNums.length > 14) {
    var old = dmgNums.shift();
    if (old.el.parentNode) old.el.parentNode.removeChild(old.el);
  }
  var el = document.createElement("div"); el.className = "dmgnum"; el.textContent = txt;
  if (kind === "head") { el.style.color = "#ff8c3a"; el.style.fontSize = "21px"; }
  else if (kind === "legs") { el.style.color = "#a8c8e8"; el.style.fontSize = "13px"; }
  else if (kind === "heal") { el.style.color = "#8dff6a"; el.style.fontSize = "18px"; }
  else if (kind === "rear") { el.style.color = "#ff7a3a"; el.style.fontSize = "19px"; }
  hpBarLayer.appendChild(el);
  dmgNums.push({ el: el, x: x, y: y, z: z, life: .85 });
}
function projectToScreen(x, y, z) {
  var rw = engine.getRenderWidth(), rh = engine.getRenderHeight();
  var transform = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
  var p = B.Vector3.Project(new B.Vector3(x, y, z), B.Matrix.Identity(),
    transform, camera.viewport.toGlobal(rw, rh));
  return { x: p.x / rw * window.innerWidth, y: p.y / rh * window.innerHeight,
    behind: !(p.z > 0 && p.z < 1) };
}

/* ---------- paľba hráča: skupiny SK1 / SK2 / ALPHA ---------- */
function hurtWeapon(i, amount) {
  if (!G || !G.loadout[i] || G.wInt[i] == null || G.wInt[i] <= 0) return;
  var old = G.wInt[i];
  G.wInt[i] = Math.max(0, old - amount);
  var nm = WEAPONS[G.loadout[i]].name;
  if (G.wInt[i] <= 0) {
    var w = playerWeapon(i);
    if (w && playerRef) explodeWeapon(playerRef, w.mount, aimDirVec());
  } else if (old > 40 && G.wInt[i] <= 40) {
    showMsg(T.combat_zbran_poskodena, nm); /* len názov — čo to znamená, vie pilot */
    tone(196, .22, "sawtooth", .07, 110);
  }
}
function cookOffPlayerSide(side) {
  G.partDead = G.partDead || {};
  if (G.partDead[side]) return;
  G.partDead[side] = true;
  cookOffPartWeapons(playerRef, partOfSide(side), aimDirVec());
}
/* by = nepriateľ, ktorý vec trafil; bez neho hráč */
function propDamage(prop, dmg, dir, point, by) {
  if (!prop || props.indexOf(prop) < 0) return;
  lastHit = prop;
  if (BOOMS[prop.kind]) { explode(prop, by); return; }
  prop.hp -= dmg / 7;
  if (prop.kind === "barrel") dentProp(prop, dir);
  if (prop.agg) prop.agg.body.applyImpulse(dir.scale(750), point);
  if (prop.hp <= 0 && (prop.kind === "crate" || prop.kind === "block")) {
    fractureProp(prop, dir, 2.6);
    if (prop.kind === "block") sndWreck("hitNear", point, 14); else sndWreck("crunch", point, 9);
  }
  if (prop.hp <= 0 && prop.kind === "car") crushCar(prop, true, !by);
}
/* je bod strely v debne, sude alebo aute? */
function insideProp(pr, at) {
  var pos = pr.mesh.getAbsolutePosition();
  if (pr.kind !== "car") return Math.hypot(pos.x - at.x, pos.z - at.z) < 1.1 && Math.abs(pos.y - at.y) < 1.3;
  var l = toLocal(pr, at.x, at.z);
  return Math.abs(l[0]) < pr.w / 2 && Math.abs(l[1]) < pr.d / 2 && at.y < pos.y + pr.h;
}
function tryFire(dt) {
  /* záporný zvyšok = o koľko snímka prešla koniec prebíjania; započíta sa do
     ďalšieho (fireWeapon), inak by kadencia závisela od počtu snímok */
  G.loadout.forEach(function (w, i) { G.cds[i] = G.cds[i] > 0 ? G.cds[i] - dt : 0; });
  if (G.overheated || G.over || G.power !== "on") return; /* vypnutý/štartujúci mech nestrieľa */
  var alpha = G.alphaFire || G.keys["KeyG"];
  var f1 = G.firing || G.keys["Space"], f2 = G.firing2;
  /* 1–4: paľba jednotlivej zbrane podľa čísla v paneli ZBRANE,
     bez ohľadu na skupinu; držanie strieľa opakovane */
  var single = G.loadout.map(function (w, i) { return slotKeyDown(i); });
  if (!alpha && !f1 && !f2 && single.indexOf(true) < 0) return;
  G.loadout.forEach(function (w, i) {
    if (!w) return;
    var grp = G.groups[i] || 0;
    if (!alpha && !single[i] && !((grp === 0 && f1) || (grp === 1 && f2))) return;
    if (G.wInt[i] <= 0) return;
    if (G.ammo[i] != null && G.ammo[i] <= 0) return; /* prázdny raketový pod nestrieľa */
    if (G.cds[i] > 0) return;
    fireWeapon(i);
  });
}
/* Odkiaľ a ktorým smerom by zbraň hráča práve teraz vystrelila.
   Konvergencia: hlavne mieria do bodu zameriavača, nie rovnobežne
   s ním — zásah pristane tam, kam ukazuješ, aj na blízko. Bod je
   priesečník mieridla so svetom, nie zámok na cieľ. Sklon hlavne
   dopočíta počítač: do účinného dostrelu strela dopadne na kríž, ďalej
   už padá pod neho a mieridlo treba nadvihnúť. */
function playerShot(idx) {
  var key = G.loadout[idx], from = mountPosPlayer(idx), ray = aimRay();
  var mt = G.mech.mounts[idx], reach = mt.reach || 1, range = weaponRange(key, mt);
  var aimP = aimPointVec();
  if (aimCache.sky) aimP = ray.from.add(ray.dir.scale(range));
  /* cieľ bližšie než ústie (hlaveň opretá o mecha): strela vyjde pred ním */
  var lead = B.Vector3.Dot(aimP.subtract(from), ray.dir);
  if (lead < 1) from = from.add(ray.dir.scale(lead - 1));
  var dir = aimP.subtract(from);
  dir = dir.length() > 0.5 ? dir.normalize() : aimDirVec();
  if (WEAPONS[key].arc) dir = elevDir(Math.atan2(dir.x, dir.z), shotElev(key, from, aimP, reach));
  return { from: from, dir: dir, range: range, reach: reach };
}
function aimPlayerGuns(dt) {
  aimGuns(playerRefs, G.elapsed - G.lastShotT < AIM_HOLD && G.power === "on" && !G.overheated, dt, function (mount) {
    var w = mech.weapons.filter(function (v) { return v.mount === mount; })[0];
    return w && G.loadout[w.idx] && G.wInt[w.idx] > 0 ? playerShot(w.idx).dir : null;
  });
}
function fireWeapon(idx) {
  var key = G.loadout[idx], w = WEAPONS[key];
  if (!key || !w) return;
  var integ = G.wInt[idx];
  if (integ <= 0) return;
  if (G.ammo[idx] != null && G.ammo[idx] <= 0) return; /* bez rakiet */
  if (integ <= 40 && Math.random() < jamChance(w.cd)) {
    G.cds[idx] = jamDuration(w.cd); notifyPlayerJam(w.name); return; /* zaseknutie salvu neminie */
  }
  if (G.ammo[idx] != null) G.ammo[idx]--; /* jedna salva z podu, nie po rakete */
  G.cds[idx] = w.cd * (integ <= 40 ? 1.5 : 1) + Math.min(0, G.cds[idx]);
  var dmg = w.dmg * (1 + G.upg[idx] * .3) * (integ <= 40 ? .65 : 1);
  G.heat += w.heat;
  if (G.heat >= 80) G.hot[idx] = true; /* od 80 % je strielajuca zbran v ohrozeni teplom */
  if (G.heat >= 100) {
    G.heat = 100;
    if (!G.overheated) {
      G.overheated = true;
      G.lights = false; syncLightsBtn(); /* núdzové vypnutie zhasne aj reflektory */
      showMsg(T.combat_prehriatie, "");
      tone(392, .35, "sawtooth", .08, 164);
    }
  }
  /* hluk výstrelu: hliadky v dosahu zvuku pôjdu miesto preskúmať.
     Viac zbraní naraz hádže viac: výkony výstrelov v krátkom okne
     (salva, ALPHA, obe skupiny) sa sčítavajú a dosah rastie s odmocninou
     súčtu — dve rovnaké zbrane hádžu asi 1,41× ďalej než jedna.
     Zapnutý čupiaci mech hádže len polovicu (crouchNoiseMul). */
  var baseR = key === "laser" ? 65 : key === "mg" ? 95
    : key === "ppc" ? 165 : key === "ac10" ? 140 : 150;
  if (!G.salvo) G.salvo = { until: -1, power: 0, shots: 0 };
  if (G.elapsed > G.salvo.until) {
    G.salvo.power = 0; G.salvo.shots = 0; G.salvo.until = G.elapsed + 0.18;
  }
  G.salvo.power += baseR * baseR; G.salvo.shots++; G.lastShotT = G.elapsed;
  var noiseR = Math.min(290, Math.sqrt(G.salvo.power)) * crouchNoiseMul();
  G.enemies.forEach(function (en) {
    if (en.fallen || en.state === "combat") return;
    if (Math.hypot(en.x - G.px, en.z - G.pz) < noiseR)
      enemyAlert(en, G.px + (Math.random() - .5) * 18,
        G.pz + (Math.random() - .5) * 18);
  });
  var pw = playerWeapon(idx);
  var shot = playerShot(idx), from = shot.from, dir = shot.dir, reach = shot.reach, range = shot.range;
  if (pw) pw.recoil = 1;
  G.recoil = Math.min(.06, (G.recoil || 0) +
    (key === "ppc" ? .05 : key === "ac10" ? .04 : key === "laser" ? .014 : key === "mg" ? .007 : .026));
  flash.position.copyFrom(from);
  flash.intensity = Math.max(flash.intensity, 120);
  var ownPan = slotSide(idx) === "ra" ? 0.3 : -0.3;
  if (key === "laser") {
    sndWeapon("laser", null, G.upg[idx], { pan: ownPan });
    var beam = fireBeam(from, dir, range), hit = beam.hit;
    dmg *= beam.power;
    if (hit) {
      var meta = hit.pickedMesh.metadata || {};
      if (meta.enemyRef) damageEnemy(meta.enemyRef, dmg, hit.pickedPoint, null, "laser", meta);
      else if (meta.convoyRef) damageConvoy(meta.convoyRef, dmg, true, hit.pickedPoint);
      else if (meta.destRef) damageObject(meta.destRef, dmg, hit.pickedPoint);
      else if (meta.prop) propDamage(meta.prop, dmg, dir, hit.pickedPoint);
      else explodeFx(hit.pickedPoint.x, hit.pickedPoint.y, hit.pickedPoint.z, .5, false);
    }
    drawBeam(beam, ensureTracerMats().laser, 0.05);
    burst(from, 8, new B.Color4(1, 0.3, 0.18, 1), new B.Color4(1, 0.45, 0.12, 1), 3, 0.5, 0.16, 0);
  } else if (key === "ppc") { sndWeapon("ppc", null, G.upg[idx], { pan: ownPan }); spawnProjectile("ppc", from, dir, dmg, false, G.upg[idx]); }
  else if (key === "ac10") { sndWeapon("ac10", null, G.upg[idx], { pan: ownPan, slot: idx }); spawnProjectile("ac", from, dir, dmg, false, G.upg[idx]); }
  else if (key === "mg") { sndWeapon("mg", null, G.upg[idx], { pan: ownPan, slot: idx }); spawnProjectile("mg", from, dir, dmg, false, G.upg[idx]); }
  else if (key === "lrm") {
    sndWeapon("lrm", null, G.upg[idx], { pan: ownPan });
    scheduleRocketSounds(idx, "lrm", G.cds[idx]);
    var yaw2 = Math.atan2(dir.x, dir.z), elev = Math.asin(dir.y); /* z hlavne podu do kríža, nie zo stredu mecha */
    var gid = gameId, lvl = G.upg[idx];
    for (var i = 0; i < w.count; i++) (function (i) {
      setTimeout(function () {
        if (gid !== gameId || !G || !G.running || G.over) return;
        if (G.wInt[idx] <= 0) return; /* pod zničený uprostred salvy */
        var el = elev + (Math.random() - .5) * .035, az = yaw2 + (Math.random() - .5) * .045;
        spawnProjectile("missile", from.clone(), elevDir(az, el), dmg, false, lvl, null, reach);
      }, i * 90);
    })(i);
  } else if (key === "srm") {
    sndWeapon("srm", null, G.upg[idx], { pan: ownPan });
    scheduleRocketSounds(idx, "srm", G.cds[idx]);
    for (var j = 0; j < w.count; j++) {
      var d3 = dir.clone();
      d3.x += (Math.random() - .5) * .07; d3.z += (Math.random() - .5) * .07;
      d3.y += (Math.random() - .5) * .03; d3.normalize();
      spawnProjectile("srm", from.clone(), d3, dmg, false, G.upg[idx], null, reach);
    }
  }
}

/* ---------- projektily ---------- */
/* Guľky aj rakety padajú po oblúku (arc) a letia, kým do niečoho
   nenarazia; PPC je energia, letí rovno a za dostrelom sa rozplynie.
   shotElev = sklon (rad), pri ktorom strela z from dopadne do bodu to.
   Ďalej než na účinný dostrel počítač sklon nepridáva: strela pretne
   zámernú práve na dostrele a potom padá pod ňu. */
var GRAV = 9.81, PPC_FADE = .15;
function shotElev(key, from, to, reach) {
  var w = WEAPONS[key], x = Math.hypot(to.x - from.x, to.z - from.z), y = to.y - from.y;
  if (!w.arc || x < .5) return Math.atan2(y, x);
  var k = Math.min(1, w.range * reach / Math.hypot(x, y)), v2 = w.speed * w.speed * reach;
  x *= k; y *= k;
  var q = v2 * v2 - GRAV * (GRAV * x * x + 2 * y * v2); /* < 0: tam už nedoletí, sklon na najväčší dolet */
  return Math.atan((v2 - Math.sqrt(Math.max(0, q))) / (GRAV * x));
}
function elevDir(az, el) {
  return new B.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
}
/* Sila strely po dist metroch: do účinného dostrelu plná, na jeho
   dvojnásobku polovičná; PPC sa krátko za dostrelom rozplynie. */
function rangePower(p, dist) {
  if (dist <= p.range) return 1;
  return p.kind === "ppc" ? Math.max(0, 1 - (dist / p.range - 1) / PPC_FADE) : p.range / dist;
}
var projMats = null;
function ensureProjMats() {
  if (!projMats) projMats = {
    ppc: emissive("projPpc", "#7ad4ff", 2.6),
    ppcHalo: (function () { var m = emissive("projPpcHalo", "#5ab8ff", 1.2); m.alpha = 0.3; return m; })(),
    missile: pbr("projMissile", "#e2e6e8", 0.4, 0.4),
    flame: emissive("projFlame", "#ffb347", 3),
    ac: MAT.tracer,
    mg: emissive("projMg", "#ff5a3a", 2.6)
  };
  return projMats;
}
function spawnProjectile(kind, from, dir, dmg, fromEnemy, level, attacker, reach) {
  reach = reach || 1; /* mount s dlhším dostrelom: raketa má silnejší motor */
  var def = WEAPONS[kind === "missile" ? "lrm" : kind === "ac" ? "ac10" : kind];
  var mats = ensureProjMats();
  var grp = node(worldRoot, "projectile", from.x, from.y, from.z);
  if (kind === "ppc") {
    var core = B.MeshBuilder.CreateSphere("ppcCore", { diameter: 0.8, segments: 12 }, scene);
    core.material = mats.ppc; core.parent = grp; core.isPickable = false;
    var halo = B.MeshBuilder.CreateSphere("ppcHalo", { diameter: 1.35, segments: 12 }, scene);
    halo.material = mats.ppcHalo; halo.parent = grp; halo.isPickable = false;
  } else if (kind === "missile" || kind === "srm") {
    var body = B.MeshBuilder.CreateCylinder("missileBody",
      { height: 0.95, diameterTop: 0.06, diameterBottom: 0.3, tessellation: 10 }, scene);
    body.rotation.x = Math.PI / 2; body.material = mats.missile;
    body.parent = grp; body.isPickable = false;
    var flame = B.MeshBuilder.CreateCylinder("missileFlame",
      { height: 0.6, diameterTop: 0.16, diameterBottom: 0.03, tessellation: 10 }, scene);
    flame.rotation.x = Math.PI / 2; flame.position.z = -0.75;
    flame.material = mats.flame; flame.parent = grp; flame.isPickable = false;
  } else {
    var tr = B.MeshBuilder.CreateBox("tracerProj",
      { width: 0.11, height: 0.11, depth: 1.5 }, scene);
    tr.material = kind === "mg" ? mats.mg : mats.ac;
    tr.parent = grp; tr.isPickable = false;
  }
  grp.lookAt(from.add(dir));
  burst(from.clone().add(dir.scale(1.2)), 7,
    new B.Color4(1, 0.72, 0.3, 1), new B.Color4(1, 0.45, 0.12, 1), 3, 0.55, 0.18, 0);
  var minR = def.minRange || 0;
  projectiles.push({ mesh: grp, vel: dir.scale(def.speed * Math.sqrt(reach)), dmg: dmg, dmg0: dmg,
    fromEnemy: fromEnemy, kind: kind, range: def.range * reach,
    speed0: def.speed * Math.sqrt(reach), wet: kind !== "ppc" && underWater(from),
    grav: def.arc ? GRAV : 0, t: 0, trailT: 0, minRange: minR, traveled: 0,
    armed: minR <= 0, ox: from.x, oz: from.z, level: level || 0,
    attacker: attacker || null }); /* kto strieľal — pre životné štatistiky pilota */
}
/* Strela letí 78–300 m/s, za jeden snímok teda aj 5–15 m. Keby sa zásah
   testoval len na konci snímku, preskočila by strom, sud aj mecha — tým
   skôr, čím nižšie FPS. Dráha snímku sa preto prejde po krokoch najviac
   PROJ_STEP metrov (najmenší cieľ, debna, má polomer 1,1 m). */
var PROJ_STEP = 1;
/* Stromy, budovy a props v dosahu jednej strely v tomto snímku: jeden
   prechod celým zoznamom, kroky potom testujú už len týchto pár. */
var projNear = { trees: [], props: [], building: false };
function collectProjNear(p, reach) {
  var x = p.mesh.position.x, z = p.mesh.position.z;
  projNear.trees.length = 0; projNear.props.length = 0; projNear.building = false;
  G.destructibles.forEach(function (d) {
    if (d.dead) return;
    var tree = d.type === "tree";
    var dx = d.x - x, dz = d.z - z;
    var r = reach + (tree ? d.radius : (d.w + d.d) / 2 + 1);
    if (dx * dx + dz * dz > r * r) return;
    if (tree) projNear.trees.push(d); else projNear.building = true;
  });
  props.forEach(function (pr) {
    var pos = pr.mesh.getAbsolutePosition();
    var dx = pos.x - x, dz = pos.z - z, r = reach + (pr.d || 1.1);
    if (dx * dx + dz * dz <= r * r) projNear.props.push(pr);
  });
}
function updateProjectiles(dt) {
  for (var pi = projectiles.length - 1; pi >= 0; pi--) {
    var p = projectiles[pi];
    p.t += dt;
    p.trailT -= dt;
    if (p.trailT <= 0 && !p.wet && (p.kind === "missile" || p.kind === "srm" || p.kind === "ppc")) {
      p.trailT = p.kind === "ppc" ? .05 : .07;
      var isPpc = p.kind === "ppc";
      burst(p.mesh.position.clone(), isPpc ? 3 : 4,
        isPpc ? new B.Color4(0.42, 0.77, 1, 0.7) : new B.Color4(0.85, 0.83, 0.8, 0.55),
        new B.Color4(0.5, 0.47, 0.43, 0.4), 0.55, isPpc ? 0.7 : 0.6,
        isPpc ? 0.3 : 0.7, 0.7, isPpc ? undefined : "standard");
    }
    var swims = p.wet && isRocketKey(p.kind === "missile" ? "lrm" : p.kind), grav = swims ? 0 : p.grav;
    var spent = swims && swimRocket(p, dt);
    /* stred kroku: oblúk je rovnaký pri každom FPS */
    p.vel.y -= grav * dt / 2;
    var speed = p.vel.length(), frameLen = speed * dt;
    if (speed > 0.01) p.mesh.lookAt(p.mesh.position.add(p.vel));
    collectProjNear(p, frameLen);
    var steps = Math.max(1, Math.ceil(frameLen / PROJ_STEP));
    var hit = spent;
    for (var si = 0; si < steps && !hit; si++) {
      p.mesh.position.addInPlace(p.vel.scale(dt / steps)); /* voda ju brzdí aj uprostred snímku */
      if (deepRiver() && shotInWater(p, frameLen / steps)) { hit = true; break; }
      if (p.minRange) {
        p.traveled += frameLen / steps;
        if (!p.armed && p.traveled >= p.minRange) p.armed = true;
      }
      hit = onMap(p.mesh.position.x, p.mesh.position.z) ? projectileHit(p)
        : p.mesh.position.y < 0; /* zapadla za okrajové hory */
    }
    p.vel.y -= grav * dt / 2;
    var pp = p.mesh.position, power = rangePower(p, Math.hypot(pp.x - p.ox, pp.z - p.oz));
    p.dmg = p.dmg0 * power;
    if (p.kind === "ppc") p.mesh.scaling.setAll(power);
    if (hit && p.armed && (p.kind === "missile" || p.kind === "srm")) blastTrees(pp, p.dmg, !p.fromEnemy);
    if (hit || !power || Math.hypot(pp.x - G.px, pp.z - G.pz) > VIEW_FAR) {
      p.mesh.dispose(false, false); /* materiály projektilov sú zdieľané z cache */
      projectiles.splice(pi, 1);
    }
  }
}
/* Prvý diel mecha, ktorý priamka naozaj pretne: bod a jeho metadata
   (part, mount zbrane, lampIndex). null = minie všetky. Rovnako pre
   nepriateľa (e.ref) aj hráča (playerRef); hlava skrytá v kokpite platí
   ďalej, zničená zbraň nie. */
function mechHit(ref, from, dir, len) {
  var ray = new B.Ray(from, dir, len), best = null, refs = ref.refs;
  if (!refs.hitMeshes) refs.hitMeshes = refs.root.getChildMeshes().filter(function (m) {
    return m.metadata && m.metadata.part && !m.metadata.beam && !/flash/i.test(m.name);
  });
  refs.hitMeshes.forEach(function (m) {
    var ws = m.metadata.mount && ref.weaponState[m.metadata.mount];
    if (m.isDisposed() || (ws && ws.destroyed)) return;
    if (!m.isEnabled()) m.computeWorldMatrix(true);
    var h = ray.intersectsMesh(m, false);
    if (h.hit && (!best || h.distance < best.distance)) best = h;
  });
  return best && { point: best.pickedPoint, meta: best.pickedMesh.metadata };
}
/* Strela pri mechovi: raz na mecha sa jej dráha premeria presne. Ramená
   a zbrane na pleciach veľkých mechov siahajú ďalej než valec 2,9 m,
   ktorý potom pustí aj tesnú minelu ako zásah do trupu. */
function projMechHit(p, ref, reach) {
  var dir = p.vel.clone().normalize();
  return mechHit(ref, p.mesh.position.subtract(dir), dir, reach * 2 + 1);
}
/* Raketa pod minimálnym dosahom: hlavica ešte nie je odistená, o pancier
   sa len rozbije, bez výbuchu a bez škody. Trafený o strelcovi vie. */
function dudHit(at, e) {
  explodeFx(at.x, at.y, at.z, .3, false);
  sndEnemyImpact(at, "mg", "torso", false, 2, null);
  if (e) enemyCombat(e, true);
}
/* Zásah strely v jej aktuálnom bode: spôsobí škodu a vráti true, keď
   strela končí. Okolie jej pripraví collectProjNear(). */
function projectileHit(p) {
  var pArmed = p.minRange ? !!p.armed : true;
  var pp = p.mesh.position, ph = terrainH(pp.x, pp.z), hit = false;
  var wKey = p.kind === "missile" ? "lrm" : p.kind === "srm" ? "srm"
    : p.kind === "ac" ? "ac10" : p.kind, rocket = wKey === "lrm" || wKey === "srm";
  if (pp.y <= ph + .2) {
    hit = true;
    if (p.fromEnemy) sndNearImpact(pp, wKey);
    if (pArmed) {
      var low = ph - pp.y > 1.5 && (onDeck(pp.x, pp.z) || rough(pp.x, pp.z, 2)); /* do boku plošiny či steny, nie na jej vrch */
      explodeFx(pp.x, low ? pp.y : ph + .4, pp.z, p.kind === "missile" ? .8 : .6, false);
      addCrater(pp.x, pp.z, p.kind === "missile" ? 2.4 : 1.6);
      if (!p.fromEnemy) {
        G.destructibles.forEach(function (d) {
          if (rocket && d.type === "tree") return; /* rieši blastTrees */
          if (!d.dead && Math.hypot(d.x - pp.x, d.z - pp.z) < d.radius + 2.4)
            damageObject(d, p.dmg * .7, pp);
        });
        G.enemies.slice().forEach(function (e) {
          if (Math.hypot(e.x - pp.x, e.z - pp.z) < 4.5 && !(low && terrainH(e.x, e.z) - pp.y > 4))
            damageEnemy(e, p.dmg * .7,
              new B.Vector3(e.x, terrainH(e.x, e.z) + 3.4, e.z), "torso", wKey);
        });
        (G.convoy || []).forEach(function (v) {
          if (!v.dead && Math.hypot(v.x - pp.x, v.z - pp.z) < 5)
            damageConvoy(v, p.dmg * .7, true, pp);
        });
      } else if (Math.hypot(G.px - pp.x, G.pz - pp.z) < 5 && !(low && terrainH(G.px, G.pz) - pp.y > 4)) {
        damagePlayer(p.dmg * .7, pp.x, pp.z, wKey, p.level || 0, pp.clone(), p.attacker, true);
      }
      props.slice().forEach(function (pr) {
        var prp = pr.mesh.getAbsolutePosition();
        if (Math.hypot(prp.x - pp.x, prp.z - pp.z) < 4.5)
          propDamage(pr, p.dmg * .7, new B.Vector3(prp.x - pp.x, 0, prp.z - pp.z).normalize(), pp, p.attacker);
      });
    } else explodeFx(pp.x, ph + .4, pp.z, .3, false);
  }
  if (!hit && !p.fromEnemy) {
    for (var ei = 0; ei < G.enemies.length; ei++) {
      var e2 = G.enemies[ei], hitE = false;
      var reach2 = 4.2 * e2.esc + (e2.fallen ? e2.barTop : 0);
      if (Math.hypot(e2.x - pp.x, e2.z - pp.z) > reach2) continue;
      var eb2 = terrainH(e2.x, e2.z);
      if (pp.y < eb2 + e2.barTop * 1.25 && (p.passed || (p.passed = [])).indexOf(e2) < 0) {
        p.passed.push(e2);
        var mh2 = projMechHit(p, e2.ref, reach2);
        if (mh2) {
          if (pArmed) damageEnemy(e2, p.dmg, mh2.point, null, wKey, mh2.meta); else dudHit(mh2.point, e2);
          hit = true; break;
        }
      }
      if (e2.fallen && e2.ref.fall) {
        var fx2 = e2.x + e2.ref.fall.dir.x * e2.barTop * .8,
            fz2 = e2.z + e2.ref.fall.dir.z * e2.barTop * .8;
        var abx = fx2 - e2.x, abz = fz2 - e2.z;
        var tt = clamp(((pp.x - e2.x) * abx + (pp.z - e2.z) * abz) /
          Math.max(.01, abx * abx + abz * abz), 0, 1);
        hitE = Math.hypot(pp.x - (e2.x + abx * tt), pp.z - (e2.z + abz * tt)) < 2.6 &&
          pp.y > eb2 - .4 && pp.y < eb2 + 3.2;
      } else {
        hitE = Math.hypot(e2.x - pp.x, e2.z - pp.z) < 2.9 &&
          pp.y > eb2 - .4 && pp.y < eb2 + e2.barTop + .5;
      }
      if (hitE) {
        if (pArmed) damageEnemy(e2, p.dmg, pp.clone(), null, wKey); else dudHit(pp, e2);
        hit = true; break;
      }
    }
    if (!hit) {
      for (var vi2 = 0; vi2 < (G.convoy || []).length; vi2++) {
        var vv = G.convoy[vi2];
        if (!vv.dead && Math.hypot(vv.x - pp.x, vv.z - pp.z) < 3.4 &&
            pp.y > terrainH(vv.x, vv.z) - .4 && pp.y < terrainH(vv.x, vv.z) + 4.4) {
          if (pArmed) damageConvoy(vv, p.dmg, true, pp.clone()); else dudHit(pp);
          hit = true; break;
        }
      }
    }
    if (!hit && projNear.building) {
      var bd = pointInBuilding(pp.x, pp.y, pp.z, .25);
      if (bd) {
        if (pArmed) damageObject(bd, p.dmg, pp);
        explodeFx(pp.x, pp.y, pp.z, pArmed ? .5 : .3, false);
        hit = true;
      }
    }
  }
  /* sudy, debny, autá aj stromy zastavia strely oboch strán */
  if (!hit && pArmed) {
    for (var qi = 0; qi < projNear.props.length; qi++) {
      if (insideProp(projNear.props[qi], pp)) {
        propDamage(projNear.props[qi], p.dmg, p.vel.clone().normalize(), pp, p.attacker);
        if (p.fromEnemy) sndNearImpact(pp, wKey);
        explodeFx(pp.x, pp.y, pp.z, .45, false);
        hit = true; break;
      }
    }
  }
  for (var di = 0; di < projNear.trees.length && !hit; di++) {
    var d2 = projNear.trees[di];
    if (!d2.dead && Math.hypot(d2.x - pp.x, d2.z - pp.z) < d2.radius && pp.y < terrainH(d2.x, d2.z) + d2.top) {
      if (pArmed) damageObject(d2, p.dmg, pp, p.fromEnemy);
      if (p.fromEnemy) sndNearImpact(pp, wKey);
      explodeFx(pp.x, pp.y, pp.z, pArmed ? .5 : .3, false);
      hit = true;
    }
  }
  if (!hit && p.fromEnemy && projNear.building) {
    var bdE = pointInBuilding(pp.x, pp.y, pp.z, .25);
    if (bdE) {
      if (G.mission.guard) damageObject(bdE, p.dmg, pp, true, p.attacker);
      sndNearImpact(pp, wKey);
      explodeFx(pp.x, pp.y, pp.z, .5, false); hit = true;
    }
  }
  if (!hit && p.fromEnemy) {
    for (var vi3 = 0; vi3 < (G.convoy || []).length; vi3++) {
      var ve = G.convoy[vi3];
      if (!ve.dead && Math.hypot(ve.x - pp.x, ve.z - pp.z) < 3.4 &&
          pp.y > terrainH(ve.x, ve.z) - .4 && pp.y < terrainH(ve.x, ve.z) + 4.4) {
        damageConvoy(ve, p.dmg, false, pp.clone(), p.attacker); hit = true; break;
      }
    }
  }
  if (!hit && p.fromEnemy) {
    var toYou = Math.hypot(G.px - pp.x, G.pz - pp.z), reachP = 4.2 * G.mech.scale;
    var topP = playerBodyPoint(7.7, 0).y, mhP = null;
    if (!p.passed && toYou < reachP && pp.y < topP + 2) {
      p.passed = [playerRef];
      mhP = projMechHit(p, playerRef, reachP);
    }
    if (mhP || (toYou < 3.4 && pp.y < topP && pp.y > terrainH(G.px, G.pz) - .4)) {
      var at = mhP ? mhP.point : pp.clone();
      if (pArmed) {
        damagePlayer(p.dmg, p.ox, p.oz, wKey, p.level || 0, at, p.attacker, false, mhP && mhP.meta);
        explodeFx(at.x, at.y, at.z, .5, false);
      } else dudHit(at);
      hit = true;
    }
  }
  return hit;
}

/* ---------- poškodenie nepriateľa ---------- */
/* JEDNO pravidlo zásahových zón pre obe strany. ly = výška dopadu na
   mechovi prepočítaná na mech vysoký 7,7 (do 3,3 nohy, od 6,0 hlava),
   off = o koľko dráha strely míňa os mecha (v mierke 1): pody na
   pleciach sú vo výške hlavy, ale hlava nie sú. meta = zasiahnutý diel:
   zbraň, hlava a noha platia vždy, aj keď hlava trčí dopredu a nohy
   sú dlhšie; bez dielu (tesná minela, výbuch) sa hlava nepočíta.
   fixedCab = mech bez hlavy (CATAPULT): kabína je v trupe a trup aj pody
   sú nad ňou, hlava je preto len kabína sama. */
function bodyZone(ly, off, meta, fixedCab) {
  if (meta && meta.mount) return { zone: "weapon", mult: 1 };
  if (meta && (meta.part === "head" || (!fixedCab && ly >= 6.0 && off <= 1.2))) return { zone: "head", mult: 2 };
  if (ly < 3.3 || (meta && /^leg/.test(meta.part))) return { zone: "legs", mult: .6 };
  return { zone: "torso", mult: 1 };
}
/* vodorovná vzdialenosť osi mecha (x, z) od dráhy zo strelca do bodu */
function axisOffset(x, z, srcX, srcZ, point) {
  var dx = point.x - srcX, dz = point.z - srcZ;
  return Math.abs((x - srcX) * dz - (z - srcZ) * dx) / Math.max(.01, Math.hypot(dx, dz));
}
function hitZoneOf(e, point, srcX, srcZ, meta) {
  if (!point) return { zone: "torso", mult: 1 };
  var esc = (e.barTop || 7.7) / 7.7;
  return bodyZone((point.y - terrainH(e.x, e.z)) / esc,
    axisOffset(e.x, e.z, srcX, srcZ, point) / e.esc, meta, e.refs.fixedCab);
}
function isJointHit(e, point) {
  if (!point) return false;
  var esc = (e.barTop || 7.7) / 7.7;
  var ly = (point.y - terrainH(e.x, e.z)) / esc;
  /* dlhonohý mech má bedrá nad 3,3, pás je o toľko vyššie */
  ly -= Math.max(0, (e.refs.pelvisY - 0.3) * e.esc / esc - 3.3);
  return ly >= 2.95 && ly <= 3.8;
}
function hitSideOf(e, point, yaw) {
  if (!point) return null;
  var rx = Math.cos(yaw), rz = -Math.sin(yaw);
  var lat = (point.x - e.x) * rx + (point.z - e.z) * rz;
  return lat > 0.65 ? "ra" : lat < -0.65 ? "la" : null;
}
function explodeEnemyWeapon(e, wp, point) {
  if (!wp || wp.boom) return;
  wp.boom = true; wp.int = 0;
  var dir = new B.Vector3(e.x - G.px, 0, e.z - G.pz);
  if (dir.length() < 0.01) dir.set(0, 0, 1);
  dir.normalize();
  explodeWeapon(e.ref, wp.mount, dir);
  /* bez hlásenia: výbuch, horiaci mount a percentá nad mechom hovoria dosť */
}
function cookOffEnemySide(e, side) {
  e.partDead = e.partDead || {};
  if (e.partDead[side]) return;
  e.partDead[side] = true;
  var dir = new B.Vector3(e.x - G.px, 0, e.z - G.pz);
  if (dir.length() < 0.01) dir.set(0, 0, 1);
  dir.normalize();
  /* zbrane na zničenej strane vzplanú postupne; int sa nuluje hneď,
     aby medzitým nestrieľali */
  e.weapons.forEach(function (wp) {
    if (wp.side === side && wp.int > 0) {
      var mount = wp.mount;
      pendingWeaponBooms.push({ ref: e.ref, mount: mount, dir: dir,
        at: performance.now() + 260 + Math.random() * 300 });
      wp.int = 0; wp.boom = true;
    }
  });
}
/* mount = strela trafila priamo túto zbraň; inak zásah do boku trupu
   načne najbližšiu na tej strane */
function damageEnemyWeapon(e, fin, point, side, mount) {
  var alive = e.weapons.filter(function (w) { return w.int > 0; });
  var wp = mount ? alive.filter(function (w) { return w.mount === mount; })[0] : null;
  if (!alive.length || (mount && !wp)) return;
  if (!wp && side) wp = alive.filter(function (w) { return w.side === side; })
    .sort(function (a, b) {
      return B.Vector3.DistanceSquared(a.muzzle.getAbsolutePosition(), point)
        - B.Vector3.DistanceSquared(b.muzzle.getAbsolutePosition(), point);
    })[0] || null;
  if (!wp) wp = alive[Math.floor(Math.random() * alive.length)];
  var pool = WEAPON_HP[wp.key] || 35;
  var amount = fin / pool * 100 * (mount ? .75 : side ? .5 : .225);
  var old = wp.int;
  wp.int = Math.max(0, wp.int - amount);
  var px = point ? point.x : e.x, py = point ? point.y : terrainH(e.x, e.z) + 5.4,
      pz = point ? point.z : e.z;
  if (wp.int <= 0) explodeEnemyWeapon(e, wp, point);
}
function startFallEnemy(e, cause, point) {
  if (e.fallen || e.dead) return;
  e.fallen = true; e.air = null;
  e.lights = false; /* padnutý mech nesvieti */
  e.fight = { yaw: 0, timer: 2.2, raise: 0 };
  e.ref.heading = e.heading;
  e.ref.baseY = mechBaseY(e.x, e.z, e.esc);
  var dir = new B.Vector3(e.x - G.px, 0, e.z - G.pz);
  if (dir.length() < 0.01) dir.set(0, 0, 1);
  dir.normalize();
  var part = cause === "head" ? "head" : (e.parts.ll < e.parts.rl ? "legL" : "legR");
  startFall(e.ref, part, dir, point || new B.Vector3(e.x, terrainH(e.x, e.z) + 4, e.z));
  e.fall = e.ref.fall;
  spawnDmgNum(e.x, terrainH(e.x, e.z) + e.barTop + 1, e.z, T.combat_padnuty, "head");
}
/* Poškodenie reflektora nepriateľa: presný zásah do lampy (laser cez
   metadata.lampIndex, projektil podľa blízkosti bodu zásahu) berie
   plné poškodenie zbrane; bežný zásah do predku trupu lampu na tej
   strane občas škrabne. Rozbitá lampa = +10 bodov a o jeden kužeľ
   v tme menej — symetricky to platí aj pre hráčove lampy. */
/* JEDNO pravidlo lámania lámp pre obe strany — symetricky:
   presný zásah do lampy (laser cez metadata.lampIndex, projektil
   bodom zásahu do 1,05 m od lampy) berie plné poškodenie zbrane;
   inak predný zásah do trupu lampu na zasiahnutej strane s 30 %
   šancou škrabne za 40 % poškodenia. Žiadna náhoda navyše pre
   hráča, žiadny bonus za svietiacu lampu — rovnaké čísla obom. */
function lampHitResolve(refs, point, lampIdx, dmg, fin, side, torsoZone, rear) {
  if (!refs || !refs.lamps || rear) return null;
  var lampHit = null;
  if (lampIdx != null && refs.lamps[lampIdx] && refs.lamps[lampIdx].alive)
    lampHit = refs.lamps[lampIdx];
  if (!lampHit && point) {
    var bestLampD = 1.05;
    refs.lamps.forEach(function (l) {
      if (!l.alive) return;
      l.rig.computeWorldMatrix(true);
      var lp = l.rig.getAbsolutePosition();
      var ld = Math.hypot(lp.x - point.x, lp.y - point.y, lp.z - point.z);
      if (ld < bestLampD) { bestLampD = ld; lampHit = l; }
    });
  }
  if (lampHit) return { lamp: lampHit, amount: dmg };
  if (torsoZone && Math.random() < 0.30) {
    var cand = refs.lamps.filter(function (l) {
      return l.alive && (side === "la" ? l.x <= 0 : side === "ra" ? l.x >= 0 : true);
    });
    if (cand.length)
      return { lamp: cand[Math.floor(Math.random() * cand.length)],
        amount: fin * 0.4 };
  }
  return null;
}
function hurtEnemyLamp(e, lamp, amount, point, scored) {
  if (!lamp || !lamp.alive || amount <= 0) return;
  lamp.hp -= amount;
  if (lamp.hp <= 0 && breakLamp(e.refs, lamp, point)) {
    if (scored) addScore(10);
    /* hláška len v noci — cez deň aj za súmraku lampa zhasne
       potichu (iskry a nakrivo visiacu lampu vidno aj tak) */
    if (lampNight()) {
      spawnDmgNum(point ? point.x : e.x,
        (point ? point.y : terrainH(e.x, e.z) + 5.6) + 0.7,
        point ? point.z : e.z, T.combat_reflektor_rozbity_10, "head");
      sndLampBreak(point || new B.Vector3(e.x, footY(e) + 5.6, e.z));
    }
  }
}
function damageEnemy(e, dmg, point, forceZone, weaponKey, meta, ramFrom) {
  if (!e || e.dead || !G || G.over || G.pilotStatsFinalized) return;
  /* ramFrom = {sky} pri blesku: strelca niet, nikto sa nepoplaší a nie sú
     zaň body. ramFrom = {x, z, enemy} pri náraze iného AI mecha alebo pri
     sude, ktorý odpálil (vtedy aj boom, zásah nie je tvoj): chrbát aj
     hlásenie spojencom sa počítajú od neho, nie od hráča, a zabitie
     nárazom cudzieho mecha hráčovi nedá body ani opravu */
  var bySky = !!(ramFrom && ramFrom.sky);
  e.hurtBy = ramFrom; /* dodatočný výbuch jeho zbraní ide na toho istého */
  if (bySky) { /* zhora nie je zásah do chrbta */
    ramFrom.x = e.x + Math.sin(e.heading + (e.torsoAng || 0)); ramFrom.z = e.z + Math.cos(e.heading + (e.torsoAng || 0));
  }
  var srcX = ramFrom ? ramFrom.x : G.px, srcZ = ramFrom ? ramFrom.z : G.pz;
  /* zásah prezradí strelca aj spoza senzora: obeť pozná polohu, odkiaľ paľba
     prišla. Hliadka, ktorá zakopla o sud, tým hráča nenašla. */
  var tripped = ramFrom && ramFrom.boom && ramFrom.enemy && ramFrom.enemy.state !== "combat";
  if (!bySky && !tripped) enemyCombat(e, true);
  if (!bySky) G.enemies.forEach(function (o) {
    var allyD = Math.hypot(o.x - e.x, o.z - e.z);
    if (o !== e && !o.fallen && allyD < 260) {
      /* spojenci v dosahu rádia/počutia dostanú približnú polohu strelca
         a prídu ju preskúmať; boj začnú až vizuálnym/senzorovým kontaktom */
      var jitter = allyD < 96 ? 12 : 36;
      enemyAlert(o, srcX + (Math.random() - .5) * jitter,
        srcZ + (Math.random() - .5) * jitter);
    }
  });
  var mount = !forceZone && meta && meta.mount; /* priamy zásah do zbrane */
  var zn = e.fallen ? { zone: mount ? "weapon" : "torso", mult: 1 }
    : forceZone ? { zone: forceZone, mult: 1 } : hitZoneOf(e, point, srcX, srcZ, meta);
  var torsoYaw0 = e.heading + (e.torsoAng || 0);
  var rear = zn.zone === "torso" && isRearArc(e.x, e.z, torsoYaw0, srcX, srcZ);
  var fin = dmg * zn.mult * (rear ? (e.rear || 1.4) : 1);
  if (e.statRec) { /* životné štatistiky: prijaté poškodenie bez overkillu */
    var takenCapped = Math.min(fin, Math.max(0, e.hp));
    e.statRec.dmgTaken += takenCapped;
    pilotStatsOf(e.pilot.name).dmgTaken += takenCapped;
  }
  e.hp -= fin; e.flashT = .3;
  if (!bySky && !(ramFrom && ramFrom.boom)) showHitmarker(zn.zone === "head" ? "head" : rear ? "rear" : null);
  if (point) {
    sndEnemyImpact(point, weaponKey, zn.zone, rear, fin,
      hitSideOf(e, point, zn.zone === "legs" ? e.heading : torsoYaw0));
    burst(point, 18, new B.Color4(1, 0.82, 0.45, 1),
      new B.Color4(0.9, 0.45, 0.16, 0.95), 6, 0.38, 0.45, -9);
  }
  if (zn.zone === "legs")
    e.legWear = Math.min(1, (e.legWear || 0) + fin / Math.max(1, e.maxHp) * 1.7);
  var side = mount ? e.weapons.filter(function (w) { return w.mount === mount; })[0].side
    : hitSideOf(e, point, zn.zone === "legs" ? e.heading : torsoYaw0);
  var wear = fin / Math.max(1, e.maxHp) * 1.7;
  function hurtPart(k, amt) { e.parts[k] = Math.max(0, e.parts[k] - amt); }
  if (zn.zone === "head") hurtPart("head", wear);
  else if (zn.zone === "legs") {
    if (side === "la") hurtPart("ll", wear);
    else if (side === "ra") hurtPart("rl", wear);
    else { hurtPart("ll", wear / 2); hurtPart("rl", wear / 2); }
  } else if (rear) hurtPart("ct", wear);
  else if (side) { hurtPart(side, wear / 3); hurtPart("ct", wear * .35); }
  else hurtPart("ct", wear);
  if (side && (side === "la" || side === "ra") && e.parts[side] <= 0)
    cookOffEnemySide(e, side);
  if (e.parts.ct <= 0) { cookOffEnemySide(e, "la"); cookOffEnemySide(e, "ra"); }
  if (point && !forceZone) {
    if (zn.zone === "torso" || mount) damageEnemyWeapon(e, fin, point, side, mount);
    /* reflektory: spoločné symetrické pravidlo (lampHitResolve) */
    if (!e.fallen) {
      var lh = lampHitResolve(e.refs, point, meta ? meta.lampIndex : null, dmg, fin, side,
        zn.zone === "torso", rear);
      if (lh) hurtEnemyLamp(e, lh.lamp, lh.amount, point, !bySky);
    }
    if (!e.torsoJam && !mount && isJointHit(e, point) && Math.random() < .28) {
      e.torsoJam = true;
      var severeJ = Math.random() < .15;
      e.torsoJamAng = severeJ ? (Math.random() < .5 ? -1 : 1) * (e.twist || .8) : (e.torsoAng || 0);
      spawnDmgNum(point.x, point.y, point.z,
        severeJ ? T.combat_pas_zniceny_veza_nabok : T.combat_pas_zaseknuty, "head");
      tone(140, .3, "sawtooth", .07, 60);
    }
  }
  if (point) {
    var plateKey = zn.zone === "legs" ? (side || "legs")
      : zn.zone === "head" ? "head" : (side || "ct");
    var plateVal = zn.zone === "head" ? e.parts.head
      : zn.zone === "legs" ? Math.min(e.parts.ll, e.parts.rl)
      : side ? e.parts[side] : e.parts.ct;
    if (plateVal < .48 && !e.plateFallen[plateKey]) {
      e.plateFallen[plateKey] = true;
      var pdir = new B.Vector3(point.x - srcX, 0, point.z - srcZ);
      if (pdir.length() < 0.01) pdir.set(0, 0, 1);
      pdir.normalize();
      plateFall(e.ref, plateKey === "ct" ? "torso" : plateKey === "la" ? "armL"
        : plateKey === "ra" ? "armR" : plateKey === "ll" ? "legL"
        : plateKey === "rl" ? "legR" : "torso", point, pdir);
    }
  }
  var lbl = zn.zone === "head" ? T.combat_hlava
    : rear ? T.combat_chrbat + fmtMult(e.rear || 1.4) + " -"
    : zn.zone === "legs" ? T.combat_nohy : mount ? T.combat_zbran : "-";
  spawnDmgNum(point ? point.x : e.x,
    point ? point.y : terrainH(e.x, e.z) + 5.2,
    point ? point.z : e.z, lbl + Math.round(fin), rear ? "rear" : zn.zone);
  if (point) explodeFx(point.x, point.y, point.z, zn.zone === "head" ? .6 : .45, false);
  if (!e.fallen && e.hp > 0 && point && !forceZone) {
    var heavy = weaponKey === "ppc" || weaponKey === "lrm" || weaponKey === "srm";
    if (zn.zone === "head" && weaponKey === "ppc") startFallEnemy(e, "head", point);
    else if (zn.zone === "legs" && heavy && (e.legWear || 0) >= .55 &&
        Math.min(e.parts.ll, e.parts.rl) <= .15) startFallEnemy(e, "legs", point);
  }
  if (e.hp <= 0 && !e.dead) {
    if (e.air) { e.air = null; e.refs.pivot.position.y = footY(e); }
    e.dead = true; e.ref.dead = true; G.kills++;
    if (e.statRec) { /* životné štatistiky: úmrtie a čas v boji */
      e.statRec.alive = false;
      e.statRec.deathT = G.elapsed || 0;
      e.statRec.timeAlive = Math.max(0, e.statRec.deathT - e.statRec.spawnT);
      var deadSt = pilotStatsOf(e.pilot.name);
      deadSt.deaths++;
      deadSt.timeAlive += e.statRec.timeAlive;
    }
    if (e.boss) G.bossDown = true;
    /* body podľa triedy; zabitie z čupnutia +25 %, GOLIÁŠ navyše +300.
       Mech zničený nárazom iného AI mecha sa počíta do misie, ale
       body ani oprava zaň hráčovi nepatria */
    var playerKill = !(ramFrom && (ramFrom.enemy || bySky));
    var killPts = e.cls === "light" ? 100 : e.cls === "heavy" ? 240 : 160;
    if (G.crouchAmt > 0.5) killPts = Math.round(killPts * 1.25);
    if (e.boss) killPts += 300;
    if (playerKill) {
      addScore(killPts);
      spawnDmgNum(e.x, footY(e) + 8.4, e.z,
        "★ +" + killPts, "heal");
    }
    var healBase = e.cls === "light" ? 8 : e.cls === "heavy" ? 22 : 14;
    var healWant = healBase + (G.wave || 0) * 2;
    var healed = 0;
    /* celé HP: hp je desatinné (násobiče poškodenia), takže bez
       zaokrúhlenia svietilo „+13.7293847561 HP OPRAVA“ */
    if (playerKill && !G.over && G.hp > 0)
      healed = Math.max(0, Math.round(Math.min(healWant, G.hpMax - G.hp)));
    if (healed > 0) {
      G.hp = Math.min(G.hpMax, G.hp + healed);
      spawnDmgNum(e.x, footY(e) + 6.6, e.z, "+" + healed + T.combat_hp_oprava, "heal");
      tone(660, .16, "sine", .05, 990);
    }
    var boomSize = (e.def.tons || 55) * (e.esc / (e.def.scale || 1))
      * (e.boss ? 1.25 : 1);
    explodeFx(e.x, terrainH(e.x, e.z) + 3, e.z,
      Math.min(3.1, 1.45 + boomSize / 70), true, boomSize);
    sndWreck("mechDown", new B.Vector3(e.x, terrainH(e.x, e.z) + 3, e.z), boomSize);
    addCrater(e.x, e.z, 3.2 + boomSize / 28);
    var idx = G.enemies.indexOf(e);
    if (idx >= 0) G.enemies.splice(idx, 1);
    breakApart(e.ref);
    disposeEnemy(e);
    checkWin(); updateObjective();
  }
}

/* ---------- poškodenie hráča ---------- */
function jamPlayerTorso() {
  var severe = Math.random() < .15;
  G.torsoJam = severe ? (Math.random() < .5 ? -1 : 1) * torsoLimit() : G.torso;
  showMsg(severe ? T.combat_pas_zniceny : T.combat_pas_zaseknuty_2, T.combat_mier_mechom_a_d);
  tone(120, .35, "sawtooth", .09, 55); sndOwn("creakShort", .6);
}
/* o koľko metrov ťa zníži čupnutie */
function playerDrop() {
  return playerRefs.crouchDrop * (G.crouchAmt || 0) * G.mech.scale;
}
/* koľko metrov má na tvojom mechovi jeden diel výšky z bodyZone */
function playerBodyUnit() {
  return mech.topWorldY / 7.7;
}
/* Bod na tele hráčovho mecha: výška v dieloch bodyZone (7,7 = vrch) a
   posun do strany, + = vpravo od veže. */
function playerBodyPoint(height, lat) {
  var sc = G.mech.scale, yaw = G.heading - G.torso, ground = terrainH(G.px, G.pz);
  return new B.Vector3(G.px + Math.cos(yaw) * lat * sc,
    Math.max(ground + .5, ground + height * playerBodyUnit() - playerDrop()),
    G.pz - Math.sin(yaw) * lat * sc);
}
function playerBodyZone(point, fromX, fromZ, meta) {
  return bodyZone((point.y - terrainH(G.px, G.pz) + playerDrop()) / playerBodyUnit(),
    axisOffset(G.px, G.pz, fromX, fromZ, point) / G.mech.scale, meta, playerRefs.fixedCab);
}
/* Kam nepriateľ tentoraz mieri: podľa povahy pilota (PILOT_STRATS.aim).
   Zo zbraní si vyberá len tie, ktoré ti ešte fungujú. */
function pickEnemyAim(e) {
  var a = e.strat.aim, r = Math.random(), rnd = Math.random() - .5;
  if ((r -= a.legs) < 0) return playerBodyPoint(2 + rnd, Math.random() < .5 ? -.6 : .6);
  if ((r -= a.guns) < 0) {
    var guns = G.loadout.map(function (w, i) { return i; }).filter(function (i) {
      return G.loadout[i] && G.wInt[i] > 0;
    });
    var gun = guns.length && playerWeapon(guns[Math.floor(Math.random() * guns.length)]);
    if (gun) return B.Vector3.Center(gun.node.getAbsolutePosition(), gun.muzzle.getAbsolutePosition());
  } else if (r - a.head < 0) return playerRefs.head.getAbsolutePosition().add(new B.Vector3(0, rnd * .4, 0));
  return playerBodyPoint(4.65 + rnd * 1.6, 0);
}
/* Stojíš pri výbušnom sude: pilot občas strelí radšej doň. Musí mať naň
   výhľad, dostrel, skoro rovnaký smer ako na teba a sám stáť mimo výbuchu. */
var KEG_SHOT = 0.4;
function pickKeg(e, wp) {
  if (Math.random() > KEG_SHOT) return null;
  var best = null, most = 0, minR = WEAPONS[wp.key].minRange || 0;
  props.forEach(function (p) {
    var how = BOOMS[p.kind];
    if (!how || p.doomed) return;
    var at = p.mesh.getAbsolutePosition(), near = Math.hypot(G.px - at.x, G.pz - at.z);
    var far = Math.hypot(e.x - at.x, e.z - at.z), harm = how.dmg * (1 - near / how.r);
    if (near > how.r * 0.6 || harm <= most || far < how.r + 3 || far < minR + 2 || far > wp.range) return;
    if (((at.x - e.x) * (G.px - e.x) + (at.z - e.z) * (G.pz - e.z)) / far / Math.hypot(G.px - e.x, G.pz - e.z) < 0.95) return;
    if (segmentBuilding(e.x, e.z, at.x, at.z) || segmentTerrain(e.x, e.z, at.x, at.z)) return;
    best = at; most = harm;
  });
  return best && best.clone();
}
/* Zóna pre zvuk a výber časti: zone = výsledok bodyZone, trup zo
   zadného oblúka = chrbát, nabok od trupu = ruka. Keď bod chýba (sud),
   rozhodne časť, ktorá poškodenie naozaj dostala. */
function playerHitZone(point, rear, pk, zone) {
  if (point && G) {
    var sc = (G.mech && G.mech.scale) || 1;
    if (zone === "head") return "cockpit";
    if (zone === "legs") return "leg";
    if (zone === "weapon") return "weapon";
    if (rear) return "back";
    var yaw = G.heading - G.torso;
    var lat = (point.x - G.px) * Math.cos(yaw) - (point.z - G.pz) * Math.sin(yaw);
    if (Math.abs(lat) > 1.55 * sc) return "weapon";
  }
  if (pk === "ll" || pk === "rl") return "leg";
  if (pk === "la" || pk === "ra") return "weapon";
  return "torso";
}
/* strana skutočného dopadu voči veži: "ra" vpravo, "la" vľavo,
   null = stred trupu. Rovnaká konvencia ako hitSideOf u nepriateľa. */
function playerHitLatSide(point) {
  if (!point || !G) return null;
  var sc = (G.mech && G.mech.scale) || 1;
  var yaw = G.heading - G.torso;
  var lat = (point.x - G.px) * Math.cos(yaw) - (point.z - G.pz) * Math.sin(yaw);
  return lat > 0.65 * sc ? "ra" : lat < -0.65 * sc ? "la" : null;
}
/* splash = výbuch vedľa teba: zóna nenásobí, rovnako ako u nepriateľa;
   meta = zasiahnutý diel z mechHit */
function damagePlayer(dmg, fromX, fromZ, weaponKey, level, point, attacker, splash, meta) {
  if (!G || G.over) return;
  if (fromX != null) G.hitFrom = [fromX, fromZ]; /* vrak padá od strelca */
  if (attacker) attacker._shotAtT = G.elapsed; /* zásah potvrdí strelca aj pre menovku */
  var rear = fromX != null && isRearArc(G.px, G.pz, G.heading - G.torso, fromX, fromZ);
  /* násobky ako u nepriateľa: hlava ×2, nohy ×0,6, chrbát len pri trupe */
  var bodyHit = point ? playerBodyZone(point, fromX, fromZ, meta) : null;
  if (point && !splash) {
    if (bodyHit.zone !== "torso") rear = false;
    dmg *= bodyHit.mult;
    if (bodyHit.zone === "head") {
      if (performance.now() - (damagePlayer._ht || 0) > 4000) {
        damagePlayer._ht = performance.now();
        showMsg(T.combat_kokpit + fmtMult(bodyHit.mult), "");
      }
      spawnDmgNum(G.px, terrainH(G.px, G.pz) + 7.4 * G.mech.scale, G.pz,
        T.combat_hlava + Math.round(dmg), "head");
    }
  }
  if (rear) {
    dmg *= G.mech.rear || 1.35;
    if (performance.now() - (damagePlayer._rt || 0) > 4000) {
      damagePlayer._rt = performance.now();
      showMsg(T.combat_chrbat_2 + fmtMult(G.mech.rear || 1.35), "");
    }
    spawnDmgNum(G.px, terrainH(G.px, G.pz) + 7.4 * G.mech.scale, G.pz,
      T.combat_chrbat + fmtMult(G.mech.rear || 1.35) + " -" + Math.round(dmg), "rear");
  }
  if (attacker && attacker.statRec) {
    /* životné štatistiky: zásah, spôsobené poškodenie bez overkillu
       a prípadné zabitie hráča konkrétnemu pilotovi */
    var dealtCapped = Math.min(dmg, Math.max(0, G.hp));
    attacker.statRec.hits++;
    attacker.statRec.dmgDealt += dealtCapped;
    var atkSt = pilotStatsOf(attacker.pilot.name);
    atkSt.hits++;
    atkSt.dmgDealt += dealtCapped;
    if (G.hp - dmg <= 0 && !G.killerName) {
      G.killerName = attacker.pilot.name;
      attacker.statRec.kills++;
      atkSt.kills++;
    }
  }
  var wIntBefore = G.wInt.slice(), jamBefore = G.torsoJam;
  var partDeadBefore = Object.assign({}, G.partDead || {});
  G.hp -= dmg;
  /* časť, ktorá poškodenie dostane, určuje SKUTOČNÝ BOD DOPADU,
     nie náhoda: nízko = tá noha, nabok = tá ruka/zbraň, vysoko =
     kokpit (u hráča súčasť ct), stred/chrbát = trup. Bez bodu
     (výbuch suda) rozhoduje náhoda ako doteraz. */
  var gun = meta && meta.mount && playerRef.weaponState[meta.mount];
  var zone0 = point ? playerHitZone(point, rear, null, bodyHit.zone) : null;
  var latSide = gun ? slotSide(gun.idx) : point ? playerHitLatSide(point) : null;
  var partKeys = ["ct", "la", "ra", "ll", "rl"];
  var pk;
  if (rear || !point)
    pk = rear ? "ct" : partKeys[Math.floor(Math.random() * partKeys.length)];
  else if (zone0 === "leg") pk = latSide === "ra" ? "rl" : "ll";
  else if (zone0 === "weapon")
    pk = latSide || (Math.random() < .5 ? "la" : "ra");
  else pk = "ct";
  var baseWear = dmg / G.hpMax * 1.7;
  function hurtPlayerPart(k, amt) {
    G.parts[k] = Math.max(0, G.parts[k] - amt);
    if ((k === "la" || k === "ra") && G.parts[k] <= 0) cookOffPlayerSide(k);
  }
  if (pk === "la" || pk === "ra") hurtPlayerPart(pk, baseWear / 3);
  else if (pk === "ct" && zone0 === "torso" && latSide) {
    /* zásah do boku trupu: väčšinu nesie trup, časť ruka na tej
       strane — ako u nepriateľa */
    hurtPlayerPart("ct", baseWear * 0.65);
    hurtPlayerPart(latSide, baseWear * 0.35 / 3);
  } else hurtPlayerPart(pk, baseWear);
  if (G.parts.ct <= 0) { cookOffPlayerSide("la"); cookOffPlayerSide("ra"); }
  if (gun) hurtWeapon(gun.idx, dmg * .9); /* priamy zásah do zbrane */
  else if ((pk === "ct" || pk === "la" || pk === "ra") && Math.random() < .3) {
    var weaponSide = (pk === "la" || pk === "ra") ? pk : latSide;
    var cand = G.loadout.map(function (w, i) { return i; }).filter(function (i) {
      return G.loadout[i] && (!weaponSide || slotSide(i) === weaponSide)
        && G.wInt[i] > 0;
    });
    if (cand.length) hurtWeapon(cand[Math.floor(Math.random() * cand.length)], dmg * .9);
  }
  if (pk === "ll" || pk === "rl") G.legWear = Math.min(1, G.legWear + .04 + dmg * .004);
  if (pk === "ct" && G.torsoJam == null && Math.random() < .03) jamPlayerTorso();
  /* reflektory sa dajú rozstrieľať aj tebe — presne tým istým
     pravidlom ako nepriateľovi (lampHitResolve): presný zásah do
     lampy plné poškodenie, inak 30 % škrabnutie za 40 % pri
     prednom zásahu do trupu/ruky. Výbuch suda lampy neláme, rovnako
     ako splash nepriateľovi. */
  if (weaponKey !== "explosion" && playerRefs && playerRefs.lamps) {
    var lh2 = lampHitResolve(playerRefs, point || null, meta ? meta.lampIndex : null, dmg, dmg,
      (pk === "la" || pk === "ra") ? pk : latSide,
      pk === "ct" || pk === "la" || pk === "ra", rear);
    if (lh2) {
      lh2.lamp.hp -= lh2.amount;
      if (lh2.lamp.hp <= 0 && breakLamp(playerRefs, lh2.lamp, point || null)) {
        /* hláška len v noci — cez deň aj za súmraku bez oznamovania,
           stav na tlačidle a v paneli panciera zostáva vždy */
        if (lampNight()) {
          var aliveNow = lampAliveCount(playerRefs),
              totalNow = playerRefs.lamps.length;
          showMsg(T.combat_reflektor_rozbity, aliveNow + " / " + totalNow);
          tone(220, .25, "sawtooth", .07, 90); sndLampBreak(null);
        }
        syncLightsBtn();
      }
    }
  }
  var fl = document.getElementById("dmgFlash");
  fl.style.opacity = .75;
  setTimeout(function () { fl.style.opacity = 0; }, 110);
  var hitZone = rear ? "back" : playerHitZone(point, false, pk, bodyHit && bodyHit.zone);
  /* extra poškodenie: chrbát/kokpit, zbraň práve poškodená alebo
     zničená, zaseknutý pás, odstrelená časť — to znie ťažšie */
  var extraHit = rear || hitZone === "cockpit"
    || (jamBefore == null && G.torsoJam != null)
    || G.wInt.some(function (v, i) {
        return v < wIntBefore[i] && ((wIntBefore[i] > 40 && v <= 40) || v <= 0);
      })
    || Object.keys(G.partDead || {}).some(function (k) {
        return G.partDead[k] && !partDeadBefore[k];
      });
  sndHitByWeapon(weaponKey, level, fromX, fromZ,
    { zone: hitZone, extra: extraHit, side: pk, heavy: rear || dmg >= 14 });
  shake = Math.min(0.45, shake + 0.08);
  if (G.hp <= 0) { G.hp = 0; gameOver(false); }
}
/* ---------- NÁRAZ MECH–MECH (RAMMING) ----------
   Telo mecha je pevné: mechy cez seba neprechádzajú, pri kontakte
   sa rozdelia podľa hmotnosti (ľahší ustúpi viac) a pomalé tlačenie
   len posúva. Rýchly náraz poškodzuje OBIDVOCH: obeť podľa hmotnosti
   a rýchlosti útočníka, útočník spätným poškodením — o to väčším,
   čím ťažší je mech, do ktorého narazil. Jenner v behu do stojaceho
   Wolverine asi 42 obeti a 25 sebe, BattleMaster v behu do Locusta
   asi 46 a 14, Locust v behu do BattleMastera len 31 a sebe 25 —
   ľahký mech sa o ťažkého skôr rozbije, než ho zloží. Poškodenie
   ide cez tie isté cesty ako paľba (damageEnemy/damagePlayer, bod
   dopadu na trupe), takže platí chrbát, zbrane a lampy na zasiahnutej
   strane, pás aj diagram; navyše obom trochu trpia nohy a náraz ich
   odhodí od seba. Platí symetricky hráč–AI aj AI–AI; padnutý mech
   je nehybná prekážka, ale poškodenie berie ďalej. */
function ramDeal(tonsA, tonsB, effSpeed) {
  var ex = Math.max(0, effSpeed - 2.0);
  if (ex <= 0) return 0;
  return 0.30 * Math.pow(tonsA, 0.75) * Math.pow(ex, 1.15)
    * Math.pow(70 / (70 + tonsB), 0.4);
}
function ramRecoil(tonsA, tonsB, effSpeed) {
  return ramDeal(tonsA, tonsB, effSpeed) * 0.5 * Math.pow(tonsB / tonsA, 0.35);
}
function applyRamDamage(victim, attacker, dmg, point) {
  if (dmg < 0.5 || !G || G.over) return;
  if (victim.player) {
    damagePlayer(dmg, attacker.x, attacker.z, "ram", 0, point,
      attacker.e || null);
    G.legWear = Math.min(1, G.legWear + dmg / Math.max(1, G.hpMax) * 0.5);
    G.speed *= 0.25; G.side *= 0.25; /* náraz ťa zastaví, nech si útočník či obeť */
  } else {
    var ramFrom = attacker.player ? null
      : { x: attacker.x, z: attacker.z, enemy: attacker.e };
    damageEnemy(victim.e, dmg, point, null, "ram", null, ramFrom);
    if (!victim.e.dead) {
      victim.e.legWear = Math.min(1,
        (victim.e.legWear || 0) + dmg / Math.max(1, victim.e.maxHp) * 0.5);
      victim.e.fireCd = Math.max(victim.e.fireCd, 0.55);
      victim.e.chargeT = 0; /* náraz charge spotreboval */
    }
  }
}
/* Kto o výbušný sud zavadí, ten ho odpáli: ty aj nepriateľ rovnako. */
function kegReach(scale) { return 1.4 * scale + 0.5; } /* noha + polomer suda */
function kickKegs() {
  if (!G || G.over) return;
  var kegs = props.filter(function (p) { return BOOMS[p.kind]; });
  if (!kegs.length) return;
  function step(x, z, scale, by) {
    kegs.forEach(function (p) { /* predošlý výbuch ho už mohol odstrániť */
      if (props.indexOf(p) < 0) return;
      var at = p.mesh.position;
      if (Math.hypot(at.x - x, at.z - z) < kegReach(scale)) explode(p, by);
    });
  }
  step(G.px, G.pz, G.mech.scale, null);
  G.enemies.slice().forEach(function (e) { if (!e.dead) step(e.x, e.z, e.esc, e); });
}
/* NOHY A HAVOK: fyzika mechov nepozná, preto veci na zemi odkopnú tu, ty aj
   nepriateľ rovnako. Debna pod kráčajúcim mechom praskne na dosky; blok, sud
   aj diely vrakov odletia od nohy o niečo rýchlejšie, než ide mech. */
function shoveProps() {
  if (!physicsReady) return;
  function feet(o, x, z, scale) {
    var r = 1.4 * scale, y = footY(o), pace = groundPace(o);
    /* half = polovičné rozmery telesa v jeho osiach, číslo = guľa */
    function shove(mesh, body, half, prop) {
      var at = mesh.getAbsolutePosition(), dx = at.x - x, dz = at.z - z, d = Math.hypot(dx, dz);
      if (d > r + 2.5 || at.y > y + 2.2 * scale || at.y < y - 2) return;
      var gap = d - half;
      if (half.x) {
        var world = mesh.computeWorldMatrix(true), l = B.Vector3.TransformCoordinates(new B.Vector3(x, at.y, z), B.Matrix.Invert(world));
        l.set(clamp(l.x, -half.x, half.x), clamp(l.y, -half.y, half.y), clamp(l.z, -half.z, half.z));
        l = B.Vector3.TransformCoordinates(l, world);
        gap = Math.hypot(l.x - x, l.z - z);
      }
      if (gap >= r) return;
      if (d < 0.05) { dx = Math.sin(o.heading); dz = Math.cos(o.heading); d = 1; }
      dx /= d; dz /= d;
      if (prop && prop.kind === "crate" && pace > 0.5) {
        fractureProp(prop, new B.Vector3(dx, 0, dz), 1.5 + pace * 0.3);
        sndWreck("crunch", at, 9);
        return;
      }
      if (buildingBlock(at.x + dx, at.z + dz, 1)) { var t = dx; dx = -dz; dz = t; } /* domy telesá nemajú: popri stene */
      var v = body.getLinearVelocity(), dv = Math.max(2.5, (o.velX || 0) * dx + (o.velZ || 0) * dz + 1.5) - v.x * dx - v.z * dz;
      if (dv <= 0) return;
      dv *= body.getMassProperties().mass;
      body.applyImpulse(new B.Vector3(dx * dv, dv * 0.12, dz * dv), new B.Vector3(at.x, at.y + 0.15, at.z));
      if (prop && !(G.elapsed - prop.kickT < 0.8)) sndWreck(prop.kind === "block" ? "hitNear" : "clang", at, 6);
      if (prop) prop.kickT = G.elapsed;
    }
    props.slice().forEach(function (p) { if (p.agg) shove(p.mesh, p.agg.body, p.mesh.getBoundingInfo().boundingBox.extendSize, p); });
    debrisBodies.forEach(function (b) { if (b.deep && b.agg) shove(b.mesh, b.agg.body, Math.min(1, b.deep / 3)); });
  }
  if (!G.over) feet(G, G.px, G.pz, G.mech.scale);
  G.enemies.forEach(function (e) { if (!e.dead && !e.fallen) feet(e, e.x, e.z, e.esc); });
}
/* tam, kde sa objaví nepriateľ, sud nestojí, inak by si hneď vybuchol pod nohami */
function clearKegs(x, z, scale) {
  props.slice().forEach(function (p) {
    if (BOOMS[p.kind] && Math.hypot(p.mesh.position.x - x, p.mesh.position.z - z) < kegReach(scale) + 1.5) removeProp(p);
  });
}
var ramBidSeq = 0;
function updateMechCollisions(dt) {
  if (!G || G.over || !G.enemies) return;
  var bodies = [{ player: true, e: null, obj: G, x: G.px, z: G.pz,
    tons: G.mech.tons, scale: G.mech.scale, fallen: false }];
  G.enemies.forEach(function (e) {
    if (e.dead) return;
    bodies.push({ player: false, e: e, obj: e, x: e.x, z: e.z,
      tons: e.def.tons, scale: e.esc, fallen: !!e.fallen });
  });
  bodies.forEach(function (b) {
    var o = b.obj;
    if (o._bid == null) o._bid = b.player ? 0 : ++ramBidSeq;
    b.ox = b.x; b.oz = b.z;
    /* odhodenie z predchádzajúceho nárazu doznieva trením */
    if (o._kvx || o._kvz) {
      b.x += o._kvx * dt; b.z += o._kvz * dt;
      var dec = Math.exp(-dt * 2.3);
      o._kvx *= dec; o._kvz *= dec;
      if (Math.hypot(o._kvx, o._kvz) < 0.03) { o._kvx = 0; o._kvz = 0; }
    }
    /* skutočná rýchlosť z posunu za frame — pohyb, strafing aj
       odhodenie v nej sú; prvý frame po spawne rýchlosť nemá */
    b.vx = o._ramPx != null ? (b.x - o._ramPx) / dt : 0;
    b.vz = o._ramPz != null ? (b.z - o._ramPz) / dt : 0;
    var sp2 = Math.hypot(b.vx, b.vz);
    if (sp2 > 22) { b.vx *= 22 / sp2; b.vz *= 22 / sp2; }
    b.r = 1.78 * b.scale;
  });
  if (!G._ramPairs) G._ramPairs = {};
  for (var i = 0; i < bodies.length; i++)
    for (var j = i + 1; j < bodies.length; j++) {
      var a = bodies[i], b = bodies[j];
      var dx = b.x - a.x, dz = b.z - a.z;
      var dist = Math.hypot(dx, dz), minD = a.r + b.r;
      if (dist >= minD || a.obj.air || b.obj.air || (G.decks && Math.abs(terrainH(a.x, a.z) - terrainH(b.x, b.z)) > 3)) continue; /* jeden na plošine, druhý pod ňou */
      var nx = dist > 0.01 ? dx / dist : 1, nz = dist > 0.01 ? dz / dist : 0;
      var overlap = minD - dist;
      /* rozdelenie podľa hmotnosti; padnutý mech sa nehýbe */
      var wa = a.fallen ? 0 : (b.tons * b.tons) / (a.tons * a.tons + b.tons * b.tons);
      var wb = b.fallen ? 0 : (a.tons * a.tons) / (a.tons * a.tons + b.tons * b.tons);
      if (a.fallen && !b.fallen) wb = 1;
      if (b.fallen && !a.fallen) wa = 1;
      a.x -= nx * overlap * wa; a.z -= nz * overlap * wa;
      b.x += nx * overlap * wb; b.z += nz * overlap * wb;
      var va = a.vx * nx + a.vz * nz;   /* rýchlosť a smerom k b */
      var vb = -(b.vx * nx + b.vz * nz); /* rýchlosť b smerom k a */
      var closing = va + vb;
      if (closing <= 2.0) continue; /* pomalé tlačenie len posúva */
      /* efektívna rýchlosť nárazu: útek obete náraz zmäkčí,
         čelný stret sa počíta každému jeho vlastnou rýchlosťou */
      var vaEff = va > 0 ? va * clamp(closing / va, 0, 1) : 0;
      var vbEff = vb > 0 ? vb * clamp(closing / vb, 0, 1) : 0;
      if (Math.max(vaEff, vbEff) <= 2.4) continue;
      var pairKey = a.obj._bid + "_" + b.obj._bid;
      if (G._ramPairs[pairKey] > G.elapsed) continue;
      G._ramPairs[pairKey] = G.elapsed + 2.0; /* žiadne mletie o seba */
      var sumT = a.tons + b.tons;
      var dmgToB = ramDeal(a.tons, b.tons, vaEff) + ramRecoil(b.tons, a.tons, vbEff);
      var dmgToA = ramDeal(b.tons, a.tons, vbEff) + ramRecoil(a.tons, b.tons, vaEff);
      /* odhodenie: obeť odletí podľa hybnosti útočníka, útočník
         sa odrazí podľa hmotnosti obete */
      var kvA = -(vbEff * b.tons / sumT * 0.95 + vaEff * b.tons / sumT * 0.5);
      var kvB = (vaEff * a.tons / sumT * 0.95 + vbEff * a.tons / sumT * 0.5);
      kvA = clamp(kvA, -4.8, 4.8); kvB = clamp(kvB, -4.8, 4.8);
      if (!a.fallen) {
        a.obj._kvx = (a.obj._kvx || 0) + nx * kvA;
        a.obj._kvz = (a.obj._kvz || 0) + nz * kvA;
      }
      if (!b.fallen) {
        b.obj._kvx = (b.obj._kvx || 0) + nx * kvB;
        b.obj._kvz = (b.obj._kvz || 0) + nz * kvB;
      }
      var cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
      var pointA = new B.Vector3(cx, terrainH(a.x, a.z) + 4.3 * a.scale, cz);
      var pointB = new B.Vector3(cx, terrainH(b.x, b.z) + 4.3 * b.scale, cz);
      var power = Math.max(dmgToA, dmgToB);
      burst(pointB, 22, new B.Color4(1, 0.85, 0.5, 1),
        new B.Color4(0.9, 0.5, 0.2, 0.95), 6.5, 0.4, 0.45, -9);
      sndRamImpact(pointB, power, a.player || b.player);
      if (a.player || b.player) {
        shake = Math.min(0.5, shake + 0.12 + power / 160);
        if (power >= 8 && G.elapsed - (G._ramMsgT || -9) > 2.5) {
          G._ramMsgT = G.elapsed;
          showMsg(T.combat_naraz, "", 1400);
        }
      }
      applyRamDamage(a, b, dmgToA, pointA);
      applyRamDamage(b, a, dmgToB, pointB);
      if (G.over) return;
    }
  bodies.forEach(function (b) {
    b.x = clamp(b.x, -MAP.w / 2 + 14, MAP.w / 2 - 14);
    b.z = clamp(b.z, -MAP.d / 2 + 14, MAP.d / 2 - 14);
    var pc = b.obj.air ? [b.ox, b.oz] : collideSolids(b.x, b.z, b.player ? 1.9 * b.scale : 1.7 * bigMechMul(b.scale), b.ox, b.oz);
    b.x = pc[0]; b.z = pc[1];
    if (b.player) {
      G.px = b.x; G.pz = b.z;
      if (mechRoot) { mechRoot.position.x = b.x; mechRoot.position.z = b.z; }
    } else if (!b.e.dead) {
      b.e.x = b.x; b.e.z = b.z;
      if (b.e.refs && b.e.refs.pivot) {
        b.e.refs.pivot.position.x = b.x;
        b.e.refs.pivot.position.z = b.z;
      }
      if (b.e.ref) { b.e.ref.x = b.x; b.e.ref.z = b.z; }
    }
    b.obj._ramPx = b.x; b.obj._ramPz = b.z;
  });
}

/* ---------- ŠPECIÁLNE MISIE: ČIERNA SKRINKA + CARNAGE ----------
   Splnenie oboch odomkne špeciálny mech (mechUnlocked).
   Ciele značia jantárové majáky vo svete aj značky na radare. */
function makeBeacon(x, z, hex) {
  var mat = ownWorldMat(new B.StandardMaterial("beaconMat", scene));
  mat.emissiveColor = B.Color3.FromHexString(hex || "#ffb000");
  mat.diffuseColor = new B.Color3(0, 0, 0);
  mat.alpha = 0.3; mat.disableLighting = true; mat.disableDepthWrite = true;
  mat.fogEnabled = false;
  var m = B.MeshBuilder.CreateCylinder("beacon",
    { height: 80, diameterTop: 1.6, diameterBottom: 3.2, tessellation: 12,
      cap: B.Mesh.NO_CAP }, scene);
  m.position.set(x, terrainH(x, z) + 40, z);
  m.material = mat; m.parent = worldRoot; m.isPickable = false;
  m.metadata = { shootable: false, beam: true };
  return m;
}
function setupSpecial() {
  G.special = { phase: 0, x: MAP.box[0], z: MAP.box[1],
    homeX: MAP.start[0], homeZ: MAP.start[1], objT: 0 };
  G.special.beacon = makeBeacon(G.special.x, G.special.z);
  if (!propModelsReady) return;
  var at = node(worldRoot, "wreckAt", MAP.box[0] - 4, terrainH(MAP.box[0] - 4, MAP.box[1]), MAP.box[1]); /* vrak so záznamom */
  at.rotation.y = 0.7;
  hangProp("wreck", at, "", {}).forEach(function (m) { shadows.addShadowCaster(m); });
  G.rocks.push({ x: at.position.x, z: at.position.z, r: 2.4 });
}
function updateSpecial(dt) {
  var sp = G && G.special;
  if (!sp || G.over) return;
  sp.objT -= dt;
  if (sp.objT <= 0) { sp.objT = 0.5; updateObjective(); }
  if (G.mission.id === "centipede") { updateCentipede(); return; }
  if (G.mission.id === "minefield") { updateMinefield(); return; }
  if (sp.flags) { updateFlags(dt); return; }
  if (G.mission.id === "dubai") { updateDubai(dt); return; }
  if (G.mission.id === "derby") { updateDerby(dt); return; }
  if (G.mission.id === "defense") { updateLine(dt); return; }
  var tx = sp.phase ? sp.homeX : sp.x, tz = sp.phase ? sp.homeZ : sp.z;
  if (Math.hypot(tx - G.px, tz - G.pz) > (sp.phase ? 28 : 11)) return;
  if (sp.phase === 0) {
    sp.phase = 1;
    addScore(150);
    showMsg(T.combat_skrinka_najdena, T.combat_navrat_na_start, 2600);
    tone(880, .18, "sine", .06, 1320);
    if (sp.beacon) {
      sp.beacon.position.set(sp.homeX, terrainH(sp.homeX, sp.homeZ) + 40, sp.homeZ);
      sp.beacon.material.emissiveColor = B.Color3.FromHexString("#8dff6a");
    }
    /* posily vedia, kde si */
    G.enemies.forEach(function (e) {
      if (e.dead || e.powerState === "dark" || e.state === "combat") return;
      e.state = "alert"; e.knownX = G.px; e.knownZ = G.pz;
    });
    G.spawnQueue += 2;
    G.spawnT = Math.min(G.spawnT || 6, 6);
    updateObjective();
  } else if (sp.phase === 1) {
    sp.phase = 2;
    addScore(150);
    updateObjective(); checkWin();
  }
}
function checkWin() {
  var m = G.mission;
  if (m.id === "free" || m.id === "centipede" || m.id === "flags" || m.id === "dubai" || m.id === "derby" || G.over) return; /* nestačí všetko zničiť */
  if (m.id === "minefield") {
    if (G.bldDestroyed) { G.loseReason = "house"; gameOver(false); }
    return;
  }
  if (m.guard) {
    if (G.cityTotal && G.cityLost > G.cityTotal / 2) {
      G.loseReason = "city"; gameOver(false);
    } else if (G.kills >= m.enemies) gameOver(true);
  } else if (m.id === "convoy") {
    if (G.convoyAlive < 2) { G.loseReason = "convoy"; gameOver(false); }
    else if (G.convoyAlive >= 2 && G.convoy.length &&
        G.convoy.filter(function (v) { return v.arrived && !v.dead; }).length >= G.convoyAlive) {
      if (!G.convoyBonus) {
        G.convoyBonus = true;
        addScore(G.convoyAlive * 100); /* +100 za každé dovezené vozidlo */
      }
      gameOver(true);
    }
  } else if (m.id === "boss") {
    if (G.bossDown) gameOver(true);
  } else if (m.id === "duel") {
    if (G.kills >= 1) {
      if (!G.duelBonus) { G.duelBonus = true; addScore(DIFFS[G.duelDiffIdx].bonus); }
      gameOver(true);
    }
  } else if (m.id === "blackbox") {
    if (G.special && G.special.phase >= 2) gameOver(true);
  } else if (m.id === "city") {
    if (G.kills >= m.enemies && G.bldDestroyed >= (m.buildings || 0)) gameOver(true);
  } else if (G.kills >= m.enemies) gameOver(true);
}
/* pochvala podľa toho, v akom stave sa mech vrátil */
function wonText(armor) {
  return armor >= 0.9 ? T.combat_ciel_splneny_cely : armor >= 0.6 ? T.combat_ciel_splneny_zaplaty
    : armor >= 0.25 ? T.combat_ciel_splneny_diery : T.combat_ciel_splneny_zdrapy;
}
/* ZÁVEREČNÁ KAMERA: po výhre aj po zničení krúži okolo mecha hráča
   (updateCamera). Tabuľka príde o END_CAM_T sekúnd alebo po klávese či kliknutí;
   prvú sekundu a pol sa nepreskakuje, hráč ešte strieľa. */
var END_CAM_T = 5, END_CAM_TURN = 0.5; /* s, rad/s */
function startEndCam(dead) {
  G.keys = {}; G.joy.x = G.joy.y = G.torsoTouch = G.pitchTouch = 0;
  G.endCam = { t: 0, yaw: G.heading - G.torso + (G.camOrbit || 0), dead: dead };
  G.camMode = 0; applyCamMode();
  document.getElementById("game").classList.add("endcam");
  skyT = 0; /* v noci si kamera prisvieti (updateSky) */
  if (dead) startWreck(); else clearEndView(false);
}
/* stromy, ktoré by na dráhe kamery stáli pred víťazom, zmiznú pri strihu; za ním
   les ostane. round = kamera obíde celý kruh, zmiznú všetky okolo mecha. */
function clearEndView(round) {
  G.destructibles.forEach(function (d) {
    var dx = d.x - G.px, dz = d.z - G.pz;
    if (d.dead || d.type !== "tree" || Math.hypot(dx, dz) > 11 + 11 * G.mech.scale) return;
    var a = Math.atan2(-dx, -dz) - G.endCam.yaw, sweep = END_CAM_T * END_CAM_TURN;
    a = (a + 0.5 + 4 * Math.PI) % (2 * Math.PI) - 0.5;
    if (round || a < sweep + 0.5) { uproot(d); d.mesh.setEnabled(false); }
  });
}
function updateEndCam(dt) {
  var c = G.endCam;
  c.t += dt; c.yaw += dt * END_CAM_TURN;
  if (c.t > END_CAM_T && !c.stay) showEnd();
  if (!c.dead) return updatePlayer(dt); /* víťaz ešte dokráča a zastane */
  updateFall(playerRef, dt);
  emitterRates(playerRef, "torso", 0);
  return { inWater: G.inWater };
}
function skipEndCam() { if (G && G.endCam && G.endCam.t > 1.5) showEnd(); }
/* zničený mech hráča sa zvalí ako nepriateľský (startFall) a horí */
function startWreck() {
  var a = G.hitFrom, dir = a ? new B.Vector3(G.px - a[0], 0, G.pz - a[1]) : aimDirVec(), ref = playerRef;
  G.air = null; G.lights = false;
  ref.x = G.px; ref.z = G.pz; ref.heading = G.heading; ref.baseY = footY(G);
  ref.refs.pivot = mechRoot; ref.refs.root.rotation.y = G.heading;
  mechRoot.rotation.set(0, 0, 0);
  startFall(ref, "head", dir, new B.Vector3(G.px, ref.baseY + 4 * G.mech.scale, G.pz));
  /* očadený pancier, veľký oheň a kráter; stromy okolo výbuch zvalí, inak by vrak zakryli */
  Object.keys(ref.refs.mats).forEach(function (k) {
    if (/^(armor|accent)/.test(k)) ref.refs.baseMats[k].albedoColor.scaleToRef(0.35, ref.refs.mats[k].albedoColor);
  });
  var fires = ensureEmitters(ref, "torso"), big = 1.3 + G.mech.scale;
  [fires.fire, fires.smoke].forEach(function (ps) {
    ps.minSize *= big; ps.maxSize *= big; ps.maxLifeTime *= 1.5;
    ps.minEmitBox.scaleInPlace(4); ps.maxEmitBox.scaleInPlace(4);
  });
  addCrater(G.px, G.pz, 3.2 + G.mech.tons / 28);
  G.destructibles.forEach(function (d) {
    var dx = d.x - G.px, dz = d.z - G.pz;
    if (d.dead || d.type !== "tree" || Math.hypot(dx, dz) > 9 + 9 * G.mech.scale) return;
    d.dead = true; fallTree(d, dx, dz);
  });
}
function showEnd() {
  var end = document.getElementById("endOverlay");
  if (!end.classList.contains("hidden") && !end.classList.contains("mini")) return;
  end.classList.remove("hidden", "mini");
  if (document.pointerLockElement) document.exitPointerLock();
}
/* Zbalí tabuľku a nechá krúžiť záverečnú kameru, kým hráč neklikne alebo
   nestlačí kláves (skipEndCam). Po prehratom meste či konvoji kamera ešte
   nebežala, spustí sa až tu. */
function hideEnd() {
  if (!G || !G.over) return;
  if (!G.endCam) startEndCam(false);
  if (!G.endCam.dead) clearEndView(true);
  G.endCam.stay = true; G.endCam.t = END_CAM_T;
  document.getElementById("endOverlay").classList.add("mini");
}
/* ako misia dopadla: nadpis na konci aj v histórii v hangári */
function endTitle(won, why, mission) {
  return won ? T.combat_misia_splnena
    : why === "city" ? (mission === "defense" ? T.combat_osada_padla : T.combat_mesto_padlo)
    : why === "house" ? T.combat_dom_spadol
    : why === "convoy" ? T.combat_konvoj_strateny : T.combat_mech_zniceny;
}
function gameOver(won) {
  if (G.over) return;
  G.over = true; G.firing = false; G.firing2 = false; G.alphaFire = false;
  if (!won && G.loseReason !== "house") {
    explodeFx(G.px, terrainH(G.px, G.pz) + 3, G.pz,
      Math.min(3.1, 1.6 + G.mech.tons / 60), true, G.mech.tons);
    sndWreck("mechDown", null, G.mech.tons);
    if (G.hp <= 0) startEndCam(true);
  }
  commitDriver(won);
  var secs = Math.round(G.elapsed); /* herný čas: pauza sa nepočíta */
  var payParts = [], fines = G.fines + G.carFines;
  if (G.contract) payParts.push(T.combat_zmluva + money(G.contract));
  if (G.mkCut) payParts.push("Mk " + ["", "II", "III"][G.topMk] + " " + signedMoney(-G.mkCut));
  if (fines) payParts.push(T.combat_pokuty + signedMoney(-fines));
  document.getElementById("endTitle").textContent = endTitle(won, G.loseReason, G.mission.id);
  document.getElementById("endTitle").style.color = won ? "var(--amber)" : "var(--red)";
  document.getElementById("endBarTitle").textContent = document.getElementById("endTitle").textContent;
  document.getElementById("endStats").innerHTML =
    (won && G.mission.id === "convoy"
        ? T.combat_konvoj_je_v_mestecku + G.convoyAlive + T.combat_4_vozidiel_dovezenych +
          G.convoyAlive * 100 + T.combat_bodov_zaloha_pri_ceste_to_skusala_nevyslo_jej_to
      : won && G.mission.id === "derby" ? T.combat_derby_koniec + G.special.houses + T.combat_derby_rekord + DRIVER.derby + "</b>."
      : won ? wonText(G.hp / G.hpMax)
      : G.loseReason === "city"
        ? (G.mission.id === "defense" ? T.combat_osada_stoji_len : T.combat_nova_bana_padla_z_mesta_stoji_uz_len) + (G.cityTotal - G.cityLost) +
          T.combat_z + G.cityTotal + T.combat_budov_utocnikov_treba_zastavit_skor_nez_sa_dostanu_k
      : G.loseReason === "house" ? T.combat_dom_spadol_popis
      : G.loseReason === "convoy"
        ? T.combat_z_konvoja_zostalo_len + G.convoyAlive + T.combat_vozidlo_zaloha_pri_ceste_urobila_svoje_nabuduce_chod
        : T.combat_tvoj + G.mech.name + T.combat_zostal_v_udoli_ako_pamatnik_nabuduce_menej_hrdinstva) +
    T.combat_cas_v_boji + Math.floor(secs / 60) + ":" + ("0" + secs % 60).slice(-2) + "</b><br>" +
    T.combat_znicene_mechy + G.kills + T.combat_budovy + G.bldDestroyed +
    T.combat_stromy + G.treesDestroyed + "</b><br>" +
    T.combat_zostavajuci_pancier + Math.max(0, Math.round(G.hp / G.hpMax * 100)) + T.percent + "</b><br><br>" +
    T.combat_body_za_misiu + G.score + "</b>" +
    (G.winBonus ? T.combat_vratane_bonusu + G.winBonus + T.combat_za_splnenie_a_pancier : "") + "<br>" +
    T.combat_odmena + signedMoney(G.pay) + "</b>" + (payParts.length ? " (" + payParts.join(" · ") + ")" : "") +
    T.combat_na_ucte + money(DRIVER.credits) + "</b><br>" +
    (G.justUnlocked ? T.combat_novy_mech_catapult_v_hangari_je_odomknuty : "") +
    T.combat_profil + DRIVER.name + ": <b>" + DRIVER.points + T.combat_bodov_hodnost +
    driverRank(DRIVER.points).name + T.combat_rekord_misie +
    (DRIVER.byMission[G.mission.id] || 0) + "</b>" +
    (G.killerName ? T.combat_zabil_ta_pilot + pilotName(G.killerName) + "</b>." : "") +
    pilotEndStatsHtml();
  if (G.endCam) return; /* tabuľku ukáže updateEndCam */
  var gid = gameId;
  setTimeout(function () {
    if (gid !== gameId) return;
    if (won) startEndCam(false); /* sekunda na to, aby bolo vidno posledný výbuch */
    else showEnd();
  }, won ? 1000 : 1400);
}


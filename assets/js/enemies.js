/* ============================================================
   STEEL LEGION '89 — js/enemies.js
   Nepriatelia: spawn, vlny a posily, konvoj, powerup, záloha.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
var ENEMY_AMMO = { ac10: 80, mg: 36 };
function enemyAmmoFor(e, key) {
  var base = isRocketKey(key)
    ? rocketSalvosFor(e && e.def ? e.def.tons : 55, key)
    : ENEMY_AMMO[key];
  if (base == null) return null; /* energia: bez munície, len teplo */
  var mul = (e.strat ? e.strat.ammoMul : 1) * (e.pilotMul || 1)
    * (e.duel ? 1.4 : 1) * (e.boss ? 1.6 : 1);
  return Math.max(1, Math.round(base * mul));
}
/* CATAPULT medzi nepriateľmi bežných misií: v priemere jeden z 20.
   Kým ho hráč neodomkne, všade je to len NEZNÁMY (enemyMechName). */
var SPECIAL_CHANCE = 1 / 20;
function spawnEnemy(x, z, alerted, opts) {
  opts = opts || {};
  var ai = DIFFS[opts.diff != null ? opts.diff : 1]; /* PILOT = doterajšie správanie */
  var def, cls, hp;
  if (opts.mechIdx != null) { /* duel: rovnocenný mech — plný pancier
       zvoleného stroja, žiadny skrytý koeficient; obtiažnosť škáluje
       len deklarovane cez ai.hpMul (PILOT = presne armor) */
    def = MECHS[opts.mechIdx];
    /* v dueli špeciálny mech len keď ho hráč už odomkol a sám si ho vybral */
    if (def.unlock && def.unlock.type !== "start"
        && !(opts.duel && mechUnlocked(def))) def = MECHS[3];
    cls = def.tons <= 35 ? "light" : def.tons <= 60 ? "medium" : "heavy";
    hp = def.armor * ai.hpMul;
  } else { /* bežné misie: štyri štartovacie mechy, vzácne špeciálny */
    hp = (opts.cls === "heavy" ? 310 + Math.random() * 50
      : 140 + Math.random() * 120 + G.wave * 30) * ai.hpMul;
    cls = opts.cls || (hp < 190 ? "light" : hp < 275 ? "medium" : "heavy");
    def = cls === "light" ? MECHS[Math.random() < .5 ? 0 : 1] : cls === "heavy" ? MECHS[3] : MECHS[2];
    if (!opts.cls && Math.random() < SPECIAL_CHANCE) {
      def = MECHS[4]; cls = "heavy";
      hp = (275 + Math.random() * 50) * ai.hpMul; /* pancier ako iné ťažké mechy v misiách */
    }
  }
  /* Pilot sa vyberá pred stavbou mecha, lebo loadout je jeho:
     stratégia + limity mecha, na preferovanom mechovi podpísané
     kombo. Platí pre duel aj bežné misie — žiadny pevný loadout
     a žiadna zbraň, ktorú by hangár tomu mechovi nedovolil.
     Duel má navyše presnú mierku zvoleného mecha. */
  var pilot = pickPilot(def, opts);
  var load = enemyLoadoutFor(def, pilot);
  var levels = enemyWeaponLevels(def, load.keys, cls, ai, opts, load.combo);
  var levelByMount = {}, mountById = {};
  def.mounts.forEach(function (m, i) { levelByMount[m.id] = levels[i]; mountById[m.id] = m; });
  var esc = opts.duel ? def.scale : def.scale * (0.92 + Math.random() * 0.16);
  var loadMap = {};
  def.mounts.forEach(function (m, i) {
    if (load.keys[i]) loadMap[m.id] = load.keys[i];
  });
  clearKegs(x, z, esc);
  BUILD_LITE = true;
  var refs = buildMech(def, loadMap, true);
  BUILD_LITE = false;
  var pivot = node(worldRoot, def.id + "Pivot", x, mechBaseY(x, z, esc), z);
  refs.pivot = pivot;
  refs.root.parent = pivot;
  refs.root.position.set(0, 0, 0);
  refs.root.scaling.set(esc, esc, esc);
  refs.gaitL = (refs.thighLen + refs.shinLen) * esc;
  var names = ENEMY_NAMES[cls];
  /* hliadka nevie, kde hráč je: natočenie náhodné; vlna v obrane
     pozná len približnú polohu pozície, ktorú útočí */
  var startHeading = alerted && G
    ? Math.atan2(G.px - x, G.pz - z) + (Math.random() - .5) * .8
    : Math.random() * Math.PI * 2;
  refs.root.rotation.y = startHeading;
  var e = { refs: refs, def: def, x: x, z: z, heading: startHeading, torso: 0,
    hp: hp, maxHp: hp,
    /* rovnaká základná rýchlosť ako hráč (speed × 0,25) pre každého:
       rovnaký mech a rovnaký loadout = rovnaká rýchlosť; rozdiel
       robí až stratégia, pilot na preferovanom mechovi a obtiažnosť
       duelu, náklad −10/+30 % sa počíta symetricky pri pohybe */
    speed: def.speed * .25 * ai.speedMul,
    fireCd: (2.5 + Math.random() * 2) * ai.fireCdMul, ai: ai, duel: !!opts.duel,
    hunt: !!opts.hunt, huntT: 3 + Math.random() * 4,
    walk: 0, phase: Math.random() * 6,
    /* senzory a stav vedomia o hráčovi: patrol / alert / combat */
    state: alerted ? "alert" : "patrol",
    sensor: (def.sensor || 176) * ai.sensorMul, /* per-mech senzor z definícií, nie podľa triedy */
    knownX: alerted && G ? G.px + (Math.random() - .5) * 36 : x,
    knownZ: alerted && G ? G.pz + (Math.random() - .5) * 36 : z,
    loseT: 0, searchT: 0, searchBase: null,
    homeX: x, homeZ: z, patrolX: x, patrolZ: z, patrolT: 0,
    waitT: Math.random() * 2.5,
    strafeDir: Math.random() < .5 ? 1 : -1, strafeT: 2 + Math.random() * 3,
    name: opts.name || (def.unlock.type !== "start" ? enemyMechName(def)
      : names[Math.floor(Math.random() * names.length)]), cls: cls,
    boss: !!opts.boss, raid: !!opts.raid, raidCd: 2 + Math.random() * 2, flareSeen: 0,
    weaponLevel: Math.max.apply(null, levels.concat([0])),
    loadoutKeys: load.keys, combo: load.combo,
    stepSide: 1,
    barTop: refs.topY * esc, esc: esc, torsoAng: 0,
    twist: def.twist * Math.PI / 180, twistRate: def.twistRate, rear: def.rear,
    turn: def.turn, /* otáčanie nôh podľa štatistiky mecha, ako hráč */
    flashT: 0, hpEl: null, fillEl: null, vx: 0, vz: 0, legWear: 0,
    torsoJam: false, torsoJamAng: 0, boost: 0, crate: null, /* bonus.js */
    parts: { head: 1, ct: 1, la: 1, ra: 1, ll: 1, rl: 1 },
    weapons: [], fallen: false, fall: null, fight: null, plateFallen: {},
    partDead: {}, dead: false,
    powerState: opts.dark ? "dark" : "on", droop: opts.dark ? 1 : 0,
    bootT: 0, bootDelay: 0, flareT: 0, aggroPlayer: false,
    convoyRaid: !!opts.convoyRaid,
    /* reflektory si pilot ovláda sám: lights = jeho vypínač,
       lightsT = kedy sa znova rozhodne, lightsNightAt = jeho
       prah súmraku (každý trochu iný, cez deň všetci zhasnutí) */
    lights: false, lightsT: Math.random() * 0.6,
    lightsNightAt: 0.22 + Math.random() * 0.16,
    /* teplo a munícia ako hráč: rovnaké prahy, rovnaké peklo */
    heat: 0, overheated: false, ohT: 0, coverW: 0, coverT: 0 };
  /* AI pilot: vybraný pred stavbou (loadout je jeho); na
     preferovanom mechovi +10 % ku všetkému a podpísané kombo */
  e.pilot = pilot;
  e.pilotMatch = e.pilot.pref === def.id;
  e.pilotMul = e.pilotMatch ? 1.1 : 1;
  e.strat = PILOT_STRATS[e.pilot.strat];
  e.speed *= e.strat.speedMul * e.pilotMul;
  e.sensor *= e.pilotMul; /* počasie pridáva enemySensor() */
  e.lights = enemyLightsWant(e); /* hliadka v noci svieti od spawnu, záloha potme */
  if (e.pilotMatch) { e.hp *= 1.1; e.maxHp *= 1.1; }
  e.statRec = registerPilotDeployment(e, def, opts); /* životné štatistiky: účasť od spawnu */
  var weaponState = {};
  refs.weapons.forEach(function (w) {
    var side = sideOfPart(w.part) || (w.side < 0 ? "la" : "ra");
    var type = w.weapon === "ac10" ? "ac" : w.weapon;
    var ammo0 = enemyAmmoFor(e, w.weapon);
    e.weapons.push({ type: type, key: w.weapon, int: 100, side: side,
      label: (WEAPONS[w.weapon] || {}).name || w.weapon.toUpperCase(),
      mount: w.mount, muzzle: w.muzzle, boom: false,
      level: levelByMount[w.mount] || 0, reach: mountById[w.mount].reach || 1,
      range: weaponRange(w.weapon, mountById[w.mount]),
      ammo: ammo0, ammoMax: ammo0, hot: false });
    weaponState[w.mount] = { weapon: w.weapon, part: w.part, side: w.side,
      node: w.node, muzzle: w.muzzle, label: w.label,
      hp: WEAPON_HP[w.weapon] || 35, max: WEAPON_HP[w.weapon] || 35, destroyed: false };
  });
  e.ref = { def: def, refs: refs, x: x, z: z, heading: startHeading,
    baseY: mechBaseY(x, z, esc), dead: false,
    emitters: {}, mountEmitters: {}, weaponState: weaponState,
    partNodes: { head: refs.head, torso: refs.torso, armL: refs.armL.shoulder,
      armR: refs.armR.shoulder, legL: refs.legL.hip, legR: refs.legR.hip },
    onCook: function (cook, pos, dir, ws) {
      var side = sideOfPart(ws.part) || (ws.side < 0 ? "la" : "ra");
      if (e.parts) e.parts[side] = Math.max(0, e.parts[side] - cook / 150);
      e.hp -= cook;
      if (e.parts && e.parts[side] <= 0) cookOffEnemySide(e, side);
      if (e.hp <= 0 && !e.dead) damageEnemy(e, .01, pos, "torso", null, null, e.hurtBy);
    } };
  refs.root.getChildMeshes().forEach(function (mesh) {
    var bb = mesh.getBoundingInfo().boundingBox;
    var ext = bb.maximum.subtract(bb.minimum);
    if (Math.max(ext.x, ext.y, ext.z) < 0.85) shadows.removeShadowCaster(mesh);
    mesh.metadata = mesh.metadata || {};
    if (mesh.metadata.beam) { mesh.metadata.shootable = false; return; }
    mesh.metadata.shootable = true;
    mesh.metadata.enemyRef = e;
    if (!mesh.metadata.part) mesh.metadata.part = "torso";
  });
  if (G.spawnPts) { /* pamätaj si, kde sa spawnovalo — ďalší bod bude inde */
    G.spawnPts.push([x, z]);
    if (G.spawnPts.length > 8) G.spawnPts.shift();
  }
  G.enemies.push(e);
  return e;
}
/* Posily a vlny nechodia ako hodiny: po prvej várke pri štarte misie
   čaká ďalší mech náhodne 10 s až 2 min. Spawn bod je ďaleko od hráča
   aj od minulých spawn bodov; keď by vyšiel pri hráčovi alebo na
   starom mieste, posunie sa náhodným smerom (vždy vnútri mapy). */
function spawnDelay() { return 10 + Math.random() * 110; }
function lastSpawnDist(x, z) {
  var pts = (G && G.spawnPts) || [], bd = 1e9;
  pts.forEach(function (pt) {
    bd = Math.min(bd, Math.hypot(pt[0] - x, pt[1] - z));
  });
  return bd;
}
/* GARANCIA SPAWNU: bod aspoň 310 m od hráča, vždy. Náhodné pokusy
   vedia pri hráčovi na okraji mapy vrátiť aj 290–309 m (clamp na
   hranicu mapy vzdialenosť skráti), preto posledná poistka prejde
   mapu mriežkou a vyberie najlepší platný bod ≥310 m — smer vlny,
   vzdialenosť od minulých spawnov a od ostatných mechov rozhodujú
   len medzi bodmi, ktoré garanciu spĺňajú. Mapy sú 630–1350 m,
   takže taký bod existuje vždy; keby terén/budovy všetky zakázali,
   vráti najvzdialenejší bod mapy vôbec. */
function guaranteedSpawnPoint(bearing) {
  var bx = MAP.w / 2 - 24, bz = MAP.d / 2 - 24, cand = [];
  for (var x = -bx; x <= bx; x += 18) {
    for (var z = -bz; z <= bz; z += 18) {
      var dist = Math.hypot(x - G.px, z - G.pz);
      if (dist < 310) continue;
      var th = terrainH(x, z);
      if (th < 1.05 || th > 34 || rough(x, z, 4)) continue;
      var score = Math.min(dist, 620) * 0.35
        + Math.min(lastSpawnDist(x, z), 360) * 0.8;
      if (bearing != null)
        score += Math.cos(Math.atan2(x - G.px, z - G.pz) - bearing) * 130;
      if (G.enemies.some(function (e) {
        return Math.hypot(e.x - x, e.z - z) < 20;
      })) score -= 150;
      cand.push([score, x, z]);
    }
  }
  cand.sort(function (a, b) { return b[0] - a[0]; });
  for (var i = 0; i < cand.length; i++)
    if (!buildingBlock(cand[i][1], cand[i][2], 2.4))
      return [cand[i][1], cand[i][2]];
  if (cand.length) return [cand[0][1], cand[0][2]];
  var corners = [[-bx, -bz], [bx, -bz], [-bx, bz], [bx, bz],
    [0, -bz], [0, bz], [-bx, 0], [bx, 0]], bestC = corners[0], bd = -1;
  corners.forEach(function (c) {
    var dd = Math.hypot(c[0] - G.px, c[1] - G.pz);
    if (dd > bd) { bd = dd; bestC = c; }
  });
  return bestC;
}
function shiftSpawnPoint(x, z) {
  var bx = MAP.w / 2 - 24, bz = MAP.d / 2 - 24, best = null, bs = -1;
  for (var att = 0; att < 28; att++) {
    var a = Math.random() * Math.PI * 2, d = 180 + Math.random() * 220;
    var nx = clamp(x + Math.sin(a) * d, -bx, bx);
    var nz = clamp(z + Math.cos(a) * d, -bz, bz);
    if (terrainH(nx, nz) < 1.05 || terrainH(nx, nz) > 34 || buildingBlock(nx, nz, 2.4) || rough(nx, nz, 4)) continue;
    var pd = Math.hypot(nx - G.px, nz - G.pz), ld = lastSpawnDist(nx, nz);
    if (pd < 310) continue; /* garancia platí aj pre posunutý bod */
    var score = Math.min(pd, 520) + Math.min(ld, 360);
    if (score > bs) { bs = score; best = [nx, nz]; }
    if (ld >= 220) return [nx, nz];
  }
  return best || guaranteedSpawnPoint(null);
}
function findSpawnPoint(bearingOff, spread, absBearing) {
  var best = null, bs = -1;
  var bx = MAP.w / 2 - 24, bz = MAP.d / 2 - 24;
  for (var att = 0; att < 36; att++) {
    var b = (absBearing != null ? absBearing : G.heading + bearingOff)
      + (Math.random() * 2 - 1) * spread;
    var d = 350 + Math.random() * 280;
    var x = clamp(G.px + Math.sin(b) * d, -bx, bx);
    var z = clamp(G.pz + Math.cos(b) * d, -bz, bz);
    var dist = Math.hypot(x - G.px, z - G.pz);
    if (terrainH(x, z) < 1.05 || terrainH(x, z) > 34 || buildingBlock(x, z, 2.4) || rough(x, z, 4)) continue;
    var nearEnemy = G.enemies.some(function (e) {
      return Math.hypot(e.x - x, e.z - z) < 20;
    });
    var ld = lastSpawnDist(x, z);
    if (dist >= 310 && !nearEnemy && ld >= 220) return [x, z];
    var score = Math.min(dist, 600) + Math.min(ld, 360) * 0.8 - (nearEnemy ? 120 : 0);
    if (score > bs) { bs = score; best = [x, z]; }
  }
  if (best && Math.hypot(best[0] - G.px, best[1] - G.pz) >= 310) {
    /* bod na starom mieste: posunúť preč, ale nikdy pod 310 m —
       keď posun garanciu nesplní, platí pôvodný bod */
    if (lastSpawnDist(best[0], best[1]) < 190) {
      var shifted = shiftSpawnPoint(best[0], best[1]);
      if (Math.hypot(shifted[0] - G.px, shifted[1] - G.pz) >= 310)
        return shifted;
    }
    return best;
  }
  /* náhodné pokusy garanciu nesplnili (hráč na okraji mapy):
     mriežková poistka v smere vlny */
  return guaranteedSpawnPoint(
    absBearing != null ? absBearing : G.heading + bearingOff);
}
function spawnEnemyAtRange() {
  var p = findSpawnPoint(0, Math.PI); /* náhodný smer, nie stále spredu */
  spawnEnemy(p[0], p[1], false); G.spawned++;
}
/* posily podľa misie: v meste prichádzajú z mesta, inde z diaľky */
function spawnQueuedEnemy() {
  if (G.mission.id === "city") spawnCityEnemy();
  else spawnEnemyAtRange();
}
/* obrancovia obsadeného mesta: spawnujú sa medzi budovami, ale vždy
   aspoň 310 m od hráča ako ostatné spawny — vnútri senzora (156–200 m)
   by to bol okamžitý kontakt. Keď je hráč v meste a taký bod v meste
   neexistuje, posila príde z diaľky ako bežný spawn. */
function spawnCityEnemy() {
  var city = MAP.city, half = cityHalf();
  for (var att = 0; att < 60; att++) {
    var x = city.x + (Math.random() * 2 - 1) * (half - 8);
    var z = city.z + (Math.random() * 2 - 1) * (half - 8);
    if (Math.hypot(x - G.px, z - G.pz) < 310) continue;
    if (lastSpawnDist(x, z) < 55) continue; /* nie znova na tom istom mieste */
    if (terrainH(x, z) < 1.05 || buildingBlock(x, z, 2.6)) continue;
    if (G.enemies.some(function (e) { return Math.hypot(e.x - x, e.z - z) < 18; })) continue;
    spawnEnemy(x, z, false); G.spawned++;
    return;
  }
  spawnEnemyAtRange();
}
function spawnWave(n) {
  for (var i = 0; i < n; i++) {
    var off = n === 1 ? 0 : -0.95 + (i / (n - 1)) * 1.9;
    /* koridor: vlny vždy zo severného konca, nech sa hráč otočí kamkoľvek */
    var p = MAP.waveDir != null
      ? findSpawnPoint(0, 0.6, MAP.waveDir + off)
      : findSpawnPoint(off, 0.6);
    spawnEnemy(p[0], p[1], true);
  }
  G.wave++;
  showMsg(T.enemies_vlna + G.wave, "");
}
/* OCHRAŇ MESTO: útočníci prichádzajú z lesov okolo mesta a idú po
   budovách, nie po hráčovi — kým ich hráč neprezradí zásahom, hlukom
   alebo kontaktom senzora. Spawn ďaleko od mesta aj od hráča. */
function spawnRaidWave(n) {
  var city = MAP.city, half = cityHalf();
  var angles = [-2.3, -1.5, -0.7, 0, 0.7, 1.5, 2.3, 3.1];
  for (var i = 0; i < n; i++) {
    var placed = false;
    for (var att = 0; att < 40 && !placed; att++) {
      var a = angles[Math.floor(Math.random() * angles.length)]
        + (Math.random() - .5) * 0.5;
      var dist = half + 150 + Math.random() * 60;
      var x = clamp(city.x + Math.sin(a) * dist, -MAP.w / 2 + 24, MAP.w / 2 - 24);
      var z = clamp(city.z + Math.cos(a) * dist, -MAP.d / 2 + 24, MAP.d / 2 - 24);
      if (terrainH(x, z) < 1.05 || buildingBlock(x, z, 2.6) || lakeQ(x, z) < 1.05) continue;
      if (Math.hypot(x - G.px, z - G.pz) < 310) continue; /* mimo senzora, ako ostatné spawny */
      if (lastSpawnDist(x, z) < 110) continue;
      if (G.enemies.some(function (e) { return Math.hypot(e.x - x, e.z - z) < 24; })) continue;
      spawnEnemy(x, z, false, { raid: true }); G.spawned++;
      placed = true;
    }
    if (!placed) { var p = findSpawnPoint(0, 2.6); spawnEnemy(p[0], p[1], false, { raid: true }); G.spawned++; }
  }
  G.wave++;
  showMsg(T.enemies_vlna + G.wave, "");
}
function nearestCityBuilding(e) {
  var best = null, bd = 1e9;
  G.destructibles.forEach(function (d) {
    if (!d.city || d.dead) return;
    var dd = Math.hypot(d.x - e.x, d.z - e.z);
    if (dd < bd) { bd = dd; best = d; }
  });
  return best;
}
/* paľba útočníka do budovy: laser rovno, AC projektilom (ten budovu
   v tejto misii naozaj poškodzuje, viď updateProjectiles) */
function enemyRaidFire(e, bld) {
  if (e.overheated) return;
  var alive = e.weapons.filter(enemyWeaponReady);
  if (!alive.length) return;
  var wp = alive[Math.floor(Math.random() * alive.length)];
  enemySpendShot(e, wp);
  var from = wp.muzzle.getAbsolutePosition();
  var ty = terrainH(bld.x, bld.z) + Math.min(bld.h * 0.55, 7);
  var blind = nightBlindMul(e);
  var to = new B.Vector3(bld.x + (Math.random() - .5) * 3 / blind, ty,
    bld.z + (Math.random() - .5) * 3 / blind);
  if (wp.key === "laser") {
    sndWeapon("laser", from, wp.level || 0);
    spawnTracer(from, to, ensureTracerMats().laserEnemy, 0.045, 0.15);
    if (Math.random() < blind)
      damageObject(bld, enemyWeaponDmg(e, wp, 10 + Math.random() * 6), to, true, e);
  } else {
    enemyBurst(e, wp, from, to.subtract(from).normalize(),
      enemyWeaponDmg(e, wp, 10 + Math.random() * 5), to,
      Math.hypot(bld.x - e.x, bld.z - e.z));
  }
  flash.position.copyFrom(from);
  flash.intensity = Math.max(flash.intensity, 90);
}

/* ---------- KONVOJ + POWERUP NEPRIATEĽOV ----------
   SPRIEVOD KONVOJA: štyri vozidlá idú po ceste (MAP.route) na sever.
   V polovici cesty čakajú vypnuté mechy v zálohe: bez signatúry,
   čupiace, tmavé. Keď konvoj vojde do pasce (alebo ich hráč nájde /
   trafí), powerupnú sa — a z hráčovho pohľadu to nie je tiché:
   stúpajúci zvuk štartu reaktora, oranžový výboj na radare aj
   okolo mecha, para, zdvihnutie torza z čupnutia a v noci blikajúce
   reflektory, kým systémy nenabehnú (1,8 s, ako tvoj vlastný štart).
   Potom idú po vozidlách, nie po hráčovi — kým ich hráč neprezradí
   zásahom alebo sa nepriblíži. */
function routeLengths() {
  var lens = [0], total = 0;
  for (var i = 0; i < MAP.route.length - 1; i++) {
    var a = MAP.route[i], b = MAP.route[i + 1];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
    lens.push(total);
  }
  return { lens: lens, total: total };
}
function routePointAt(sDist) {
  var rl = routeLengths(), total = rl.total;
  var sd = clamp(sDist, 0, total);
  var i = 0;
  while (i < rl.lens.length - 2 && rl.lens[i + 1] < sd) i++;
  var a = MAP.route[i], b = MAP.route[i + 1];
  var segLen = Math.max(0.01, rl.lens[i + 1] - rl.lens[i]);
  var t = clamp((sd - rl.lens[i]) / segLen, 0, 1);
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t,
    yaw: Math.atan2(b[0] - a[0], b[1] - a[1]), total: total };
}
/* bod v súradniciach cesty: s = metre pozdĺž, side = metre vpravo od osi */
function routeCoords(x, z) {
  var rl = routeLengths(), n = MAP.route.length - 1, best = null;
  for (var i = 0; i < n; i++) {
    var a = MAP.route[i], b = MAP.route[i + 1], len = rl.lens[i + 1] - rl.lens[i];
    var dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len, px = x - a[0], pz = z - a[1];
    var along = px * dx + pz * dz, side = px * dz - pz * dx;
    var t = clamp(along, i ? 0 : -1e9, i < n - 1 ? len : 1e9), dist = Math.hypot(side, along - t);
    if (!best || dist < best.dist) best = { dist: dist, s: rl.lens[i] + t, side: side < 0 ? -dist : dist };
  }
  return best;
}
/* Hala oproti koncu cesty, bránou k nej: konvoj ide od juhu cez prvú
   ulicu mestečka rovno dnu. gate = x stredu brány, front = z priečelia,
   street = z, kde sa končí vozovka ulice. */
function convoyHall() {
  if (!MAP.route || !MAP.city || !buildingModelsReady) return null;
  var c = MAP.city, col = Math.round((MAP.route[MAP.route.length - 1][0] - c.x) / 24 + (c.cols - 1) / 2);
  var x = c.x + (col - (c.cols - 1) / 2) * 24 + 1.5, z = c.z - (c.rows - 1) * 12;
  return { col: col, row: 0, x: x, z: z, gate: x - GATE_HALL.x, front: z - HOUSES[GATE_HALL.model][1] / 2, street: z - 9.4 };
}
/* Posledný úsek od konca cesty do haly: oblúk k bráne a rovno dnu,
   kým sa auto celé nestratí v tme. Body po pol metri. */
function convoyTail() {
  var hall = convoyHall(), from = routePointAt(1e9), pts = [], last = null, gone = 0;
  if (!hall) return null;
  var z1 = hall.front - 5, z2 = hall.front + 0.5 + GATE_HALL.deep + 4, L = z1 - from.z;
  function add(x, z) {
    if (last) gone += Math.hypot(x - last[0], z - last[1]);
    if (!last || gone >= pts.length * 0.5) pts.push({ x: x, z: z, yaw: last ? Math.atan2(x - last[0], z - last[1]) : from.yaw });
    last = [x, z];
  }
  for (var i = 0; i <= 400; i++) {
    var t = i / 400, a = t * t * (3 - 2 * t), b = t * (1 - t) * (1 - t);
    add(from.x + (hall.gate - from.x) * a + Math.tan(from.yaw) * L * b, from.z + L * t);
  }
  for (var z = z1; z <= z2; z += 0.05) add(hall.gate, z);
  return pts;
}
function convoyPoint(s) {
  var total = routeLengths().total, tail = G.convoyTail;
  if (!tail || s <= total) return routePointAt(s);
  var i = clamp((s - total) * 2, 0, tail.length - 1), a = tail[Math.floor(i)], b = tail[Math.min(tail.length - 1, Math.floor(i) + 1)], k = i % 1;
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + (b.yaw - a.yaw) * k };
}
/* Kde má auto dôjsť: do haly. Keď ju niekto zbúral alebo je brána
   zatarasená vrakom, zastavia autá pred ňou v rade za sebou. */
function convoyBlocked(w) { return w.dead && w.s > G.convoyIn - 29; }
function convoyStop() {
  var hall = G.convoyHall, end = G.convoyIn - (hall && hall.dead ? 14 : 0);
  G.convoy.forEach(function (w) { if (convoyBlocked(w)) end = Math.min(end, w.s - 9); });
  if (hall && end === G.convoyIn) return end;
  return end - 9 * G.convoy.filter(function (w) { return w.arrived && !w.dead && !w.inside; }).length;
}

/* Pruh, ktorým auto obíde vraky: o koľko metrov vpravo od osi. Každý
   pruh si vopred prejde a berie najbližší k osi, v ktorom o vrak
   neškrtne; keď taký niet, ten s najväčšou medzerou. */
var STEER = 0.42; /* vybočenie na meter jazdy */
/* odstup od osi vraku: dve polovice auta a pol metra, šikmý vrak je širší */
function wreckRoom(w) { return 2.15 + 1.65 * Math.cos(w.turn) + 3.8 * Math.abs(Math.sin(w.turn)); }
function convoyLane(v) {
  var wrecks = G.convoy.filter(function (w) { return w.dead && Math.abs(w.s - v.s) < 32 && !convoyBlocked(w); });
  if (!wrecks.length) return 0;
  var lanes = [0], best = null;
  wrecks.forEach(function (w) { lanes.push(w.side + wreckRoom(w), w.side - wreckRoom(w)); });
  lanes.forEach(function (o) {
    var room = -0.2; /* koľko chýba (záporné) k plnému odstupu */
    for (var d = 0; d < 32; d++) {
      var side = v.side + clamp(o - v.side, -STEER * d, STEER * d);
      wrecks.forEach(function (w) {
        if (Math.abs(v.s + d - w.s) < 9) room = Math.min(room, Math.abs(side - w.side) - wreckRoom(w));
      });
    }
    var cost = Math.abs(o) + Math.abs(o - v.side) * 0.01 - room * 100;
    if (!best || cost < best.cost) best = { cost: cost, side: o };
  });
  return best.side;
}
/* auto na ceste: poloha podľa v.s a v.side, predok podľa smeru jazdy */
function placeConvoy(v, turn) {
  var rp = convoyPoint(v.s);
  v.x = rp.x + Math.cos(rp.yaw) * v.side; v.z = rp.z - Math.sin(rp.yaw) * v.side;
  v.yaw = rp.yaw + (turn || 0);
  v.mesh.position.set(v.x, terrainH(v.x, v.z), v.z);
  v.mesh.rotation.y = v.yaw;
}
function buildConvoyWorld() {
  G.convoy = []; G.convoyAlive = 4; G.convoyProgress = 0;
  if (!MAP.route) return;
  G.convoyTail = convoyTail();
  G.convoyIn = routeLengths().total + (G.convoyTail ? (G.convoyTail.length - 1) / 2 : -6);
  if (G.mission.id !== "convoy") return; /* duel na ceste: cesta áno, vozidlá nie */
  var cargoCols = ["#6e7a4a", "#7a6248", "#5d6e7a", "#86684e"];
  for (var vi = 0; vi < 4; vi++) {
    var grp = node(worldRoot, "convoyTruck", 0, 0, 0);
    var v = { mesh: grp, x: 0, z: 0, yaw: 0, s: 58 - vi * 19, side: 0, turn: 0,
      hp: 175, maxHp: 175, dead: false, arrived: false, beams: [], smokeT: 0 };
    function part(mesh, cast) {
      mesh.parent = grp; mesh.metadata = mesh.metadata || {};
      mesh.metadata.shootable = true; mesh.metadata.convoyRef = v;
      if (cast) shadows.addShadowCaster(mesh);
      mesh.receiveShadows = true;
      return mesh;
    }
    if (propModelsReady) modelTruck(); else blockTruck();
    placeConvoy(v);
    G.convoy.push(v);
    function modelTruck() {
      v.body = node(grp, "truck", 0, 0, 0);
      hangProp("truck", v.body, cargoCols[vi], { convoyRef: v }).forEach(function (m) { shadows.addShadowCaster(m); });
      [-1, 1].forEach(function (side) {
        /* kužeľ vychádza zo svetlometu a mieri mierne k ceste */
        var beam = beamCone(grp, 46, 0.3, 9.5, side * 1.13, 0.98, 3.75, beamMat);
        beam.rotation.x += 0.04;
        var tail = box(grp, "truckTail", 0.36, 0.14, 0.03, side * 1.18, 1.27, -3.8, MAT.lampRed);
        tail.isPickable = false; tail.metadata = { shootable: false, beam: true };
        v.beams.push(beam, tail);
      });
    }
    function blockTruck() {
      part(box(null, "truckChassis", 3.2, 0.7, 7.6, 0, 1.0, 0, MAT.dark), true);
      part(box(null, "truckCab", 3.0, 1.75, 2.1, 0, 2.05, 2.65,
        worldMat("truckCab" + vi, function (n) { return pbr(n, cargoCols[vi], 0.55, 0.35); })), true);
      part(box(null, "truckGlass", 2.7, 0.75, 0.12, 0, 2.45, 3.72, MECH.glass), false);
      part(box(null, "truckCargo", 3.35, 2.65, 4.7, 0, 2.5, -1.25,
        worldMat("truckCargo" + vi, function (n) { return pbr(n, cargoCols[(vi + 1) % 4], 0.8, 0.1); })), true);
      part(box(null, "truckStripe", 3.4, 0.28, 4.75, 0, 3.55, -1.25, MAT.lampAmber), false);
      [-1, 1].forEach(function (side) {
        [2.55, -2.55].forEach(function (wz) {
          var wheel = B.MeshBuilder.CreateCylinder("truckWheel",
            { height: 0.5, diameter: 1.24, tessellation: 14 }, scene);
          wheel.position.set(side * 1.55, 0.62, wz);
          wheel.rotation.z = Math.PI / 2;
          wheel.material = MAT.rubber;
          part(wheel, false);
        });
        var lamp = B.MeshBuilder.CreateSphere("truckLamp", { diameter: 0.34, segments: 8 }, scene);
        lamp.position.set(side * 1.15, 1.55, 3.78);
        lamp.material = lampGlowMat;
        lamp.isPickable = false; lamp.parent = grp;
        lamp.metadata = { shootable: false, beam: true };
        var beam = beamCone(grp, 46, 0.3, 9.5, side * 1.15, 0.35, 4.4, beamMat);
        beam.rotation.x += 0.04;
        v.beams.push(beam, lamp);
        var tail = B.MeshBuilder.CreateBox("truckTail",
          { width: 0.4, height: 0.22, depth: 0.1 }, scene);
        tail.position.set(side * 1.25, 1.35, -3.85);
        tail.material = MAT.lampRed; tail.isPickable = false; tail.parent = grp;
        tail.metadata = { shootable: false, beam: true };
        v.beams.push(tail);
      });
    }
  }
}
function damageConvoy(v, dmg, byPlayer, point, attacker) {
  if (!v || v.dead || v.inside || !G || G.over || G.pilotStatsFinalized) return;
  if (attacker && attacker.statRec) {
    var convCapped = Math.min(dmg, Math.max(0, v.hp));
    attacker.statRec.objDmg += convCapped;
    pilotStatsOf(attacker.pilot.name).objDmg += convCapped;
  }
  v.hp -= dmg;
  var px = point ? point.x : v.x, py = point ? point.y : terrainH(v.x, v.z) + 2,
      pz = point ? point.z : v.z;
  burst(new B.Vector3(px, py, pz), 16, new B.Color4(1, 0.82, 0.45, 1),
    new B.Color4(0.85, 0.5, 0.25, 0.9), 5.5, 0.4, 0.45, -9);
  sndArmorHit(new B.Vector3(px, py, pz), dmg >= 20);
  spawnDmgNum(v.x, terrainH(v.x, v.z) + 5.2, v.z,
    T.enemies_konvoj + Math.round(dmg), "legs");
  if (v.hp <= 0) {
    v.dead = true; G.convoyAlive--;
    explodeFx(v.x, terrainH(v.x, v.z) + 2, v.z, 1.7, true, 38);
    if (v.body) { /* na mieste auta ostane vyhorený vrak */
      v.body.dispose(); v.body = null;
      hangProp("wreck", v.mesh, "", { convoyRef: v }).forEach(function (m) { shadows.addShadowCaster(m); });
    } else v.mesh.rotation.z = 0.16;
    v.beams.forEach(function (b) { b.setEnabled(false); });
    if (byPlayer) {
      addScore(-150);
      showMsg(T.enemies_vozidlo_konvoja, "−150 · " + G.convoyAlive + " / 4");
      tone(196, .4, "sawtooth", .08, 98);
    } else {
      showMsg(T.enemies_vozidlo_konvoja_znicene, G.convoyAlive + " / 4");
      tone(220, .35, "sawtooth", .07, 110);
    }
    updateObjective(); checkWin();
  }
}
function nearestConvoyVehicle(e) {
  var best = null, bd = 1e9;
  (G.convoy || []).forEach(function (v) {
    if (v.dead || v.arrived) return;
    var dd = Math.hypot(v.x - e.x, v.z - e.z);
    if (dd < bd) { bd = dd; best = v; }
  });
  return best;
}
function enemyConvoyFire(e, v) {
  if (e.overheated) return;
  var alive = e.weapons.filter(enemyWeaponReady);
  if (!alive.length) return;
  var wp = alive[Math.floor(Math.random() * alive.length)];
  enemySpendShot(e, wp);
  var from = wp.muzzle.getAbsolutePosition();
  var blind = nightBlindMul(e);
  var to = new B.Vector3(v.x + (Math.random() - .5) * 2.4 / blind,
    terrainH(v.x, v.z) + 2.2, v.z + (Math.random() - .5) * 3.4 / blind);
  if (wp.key === "laser") {
    sndWeapon("laser", from, wp.level || 0);
    spawnTracer(from, to, ensureTracerMats().laserEnemy, 0.045, 0.15);
    if (Math.random() < blind)
      damageConvoy(v, enemyWeaponDmg(e, wp, 8 + Math.random() * 6), false, to, e);
  } else {
    enemyBurst(e, wp, from, to.subtract(from).normalize(),
      enemyWeaponDmg(e, wp, 9 + Math.random() * 5), to,
      Math.hypot(v.x - e.x, v.z - e.z));
  }
  flash.position.copyFrom(from);
  flash.intensity = Math.max(flash.intensity, 90);
}
/* oranžový výboj okolo štartujúceho mecha */
function spawnFlareRing(x, z) {
  if (!G || !worldRoot) return;
  var mat = new B.StandardMaterial("flareRingMat", scene);
  mat.emissiveColor = B.Color3.FromHexString("#ff8c28").scale(1.8);
  mat.diffuseColor = new B.Color3(0, 0, 0);
  mat.alpha = 0.75; mat.disableLighting = true; mat.disableDepthWrite = true;
  mat.fogEnabled = false; mat.alphaMode = B.Engine.ALPHA_ADD; mat._own = true;
  var ring = B.MeshBuilder.CreateTorus("flareRing",
    { diameter: 5, thickness: 0.22, tessellation: 36 }, scene);
  ring.position.set(x, terrainH(x, z) + 0.5, z);
  ring.material = mat; ring.isPickable = false; ring.parent = worldRoot;
  var t0 = performance.now();
  G.anims.push(function () {
    var k = (performance.now() - t0) / 1600;
    if (k >= 1) { ring.dispose(false, false); mat.dispose(); return false; }
    var sc = 1 + k * 7;
    ring.scaling.set(sc, 1, sc);
    mat.alpha = 0.75 * (1 - k);
    return true;
  });
}
var lastPowerupMsg = 0;
function startEnemyPowerup(e, aggroPlayer) {
  if (!e || e.powerState !== "dark") return;
  e.powerState = "boot"; e.bootT = 1.8; e.flareT = 4.2;
  e.aggroPlayer = !!aggroPlayer;
  var pos = new B.Vector3(e.x, terrainH(e.x, e.z) + 3.4, e.z);
  sndReactorStart(pos);
  spawnFlareRing(e.x, e.z);
  burst(pos, 26, new B.Color4(0.92, 0.95, 0.97, 0.6),
    new B.Color4(0.8, 0.85, 0.88, 0.4), 1.4, 1.5, 1.1, 2.0, "standard");
  var now = performance.now();
  if (now - lastPowerupMsg > 2600) {
    lastPowerupMsg = now;
    var dist = Math.round(Math.hypot(e.x - G.px, e.z - G.pz));
    showMsg(T.enemies_start_reaktora, dist + " m");
  }
}
function triggerAmbush() {
  if (!G || G.ambushTriggered) return;
  G.ambushTriggered = true;
  var n = 0;
  G.enemies.forEach(function (e) {
    if (e.powerState === "dark") e.bootDelay = 0.25 + (n++) * 0.45;
  });
  if (n) {
    showMsg(T.enemies_zaloha_pri_ceste, "");
    tone(392, .18, "square", .05); 
    setTimeout(function () { tone(392, .18, "square", .05); }, 240);
  }
}
function updateConvoy(dt) {
  if (!G || G.mission.id !== "convoy" || !MAP.route || G.over) return;
  var total = routeLengths().total;
  var anyThreat = G.enemies.some(function (e) {
    return !e.dead && e.powerState !== "dark";
  });
  var speed = !anyThreat && G.ambushTriggered ? 13
    : G.ambushTriggered ? 3.4 : 7.2;
  var leadS = 0, arrived = 0, hall = G.convoyHall;
  if (hall && !hall.dead) { /* brána sa otvorí pred prvým autom a ostane tak */
    var near = hall.gateOpen > 0 || G.convoy.some(function (v) { return !v.dead && v.s > G.convoyIn - 60; });
    if (near && hall.gateOpen < 1) slideGate(hall, Math.min(1, hall.gateOpen + dt / 2.5));
  }
  G.convoy.forEach(function (v) {
    if (v.dead) return;
    if (!v.arrived) {
      var stop = convoyStop(), had = v.s;
      v.s += speed * dt;
      if (v.s >= stop) {
        v.s = Math.max(had, stop); v.arrived = true;
        if (hall && stop === G.convoyIn) { v.inside = true; v.mesh.setEnabled(false); }
        showMsg(T.enemies_vozidlo_v_cieli, G.convoy.filter(function (o) {
          return o.arrived && !o.dead;
        }).length + " / " + G.convoyAlive);
        tone(660, .16, "sine", .05, 990);
      }
    }
    var go = v.arrived ? 0 : speed * dt, was = v.side;
    v.side += clamp(convoyLane(v) - v.side, -STEER * go, STEER * go);
    if (go) v.turn += (Math.atan2(v.side - was, go) - v.turn) * Math.min(1, go * 0.6);
    placeConvoy(v, v.turn);
    if (v.s > leadS) leadS = v.s;
    if (v.arrived) arrived++;
    if (v.hp < v.maxHp * 0.55 && !v.inside) {
      v.smokeT -= dt;
      if (v.smokeT <= 0) {
        v.smokeT = 0.22;
        burst(new B.Vector3(v.x, terrainH(v.x, v.z) + 3.4, v.z), 4,
          new B.Color4(0.3, 0.28, 0.26, 0.7), new B.Color4(0.16, 0.14, 0.12, 0.6),
          1.2, 1.4, 1.2, 1.6, "standard");
      }
    }
  });
  G.convoyProgress = clamp(leadS / G.convoyIn, 0, 1);
  if (!G.ambushTriggered && G.elapsed > 6 &&
      (leadS > total * 0.42 || Math.hypot(G.px - 0, G.pz - 55) < 78))
    triggerAmbush();
  updateConvoy._t = (updateConvoy._t || 0) - dt;
  if (updateConvoy._t <= 0) { updateConvoy._t = 0.5; updateObjective(); }
  if (arrived >= G.convoyAlive && G.convoyAlive >= 2) checkWin();
}


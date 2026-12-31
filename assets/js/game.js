/* ============================================================
   STEEL LEGION '89 — js/game.js
   Hra: čistenie a štart misie, spawn hráča a nepriateľov na štarte.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- HRA V2: misie, nepriatelia, paľba, poškodenie ----------
   Pravidlá sú z ostrej verzie (skupiny SK1/SK2/ALPHA, integrita zbraní,
   teplo, zaseknutia, chrbát, pás, pád a boj padnutého), modely, efekty
   a fyzika z Babylon laboratória. */
var projectiles = [], dmgNums = [], hpBarLayer = null, gameId = 0;
var mouseLockFailed = false, mouseLast = { x: null, y: null };
function enableMouseFallback() {
  // Pointer lock sa nepodaril — nič sa nedeje: myš mieri aj strieľa bez neho,
  // len sa zámok nebude skúšať pri každom kliku znova (ďalšia misia ho skúsi).
  mouseLockFailed = true; mouseLast.x = null; mouseLast.y = null;
}
function requestMouseLock() {
  if (!canvas) return;
  if (document.pointerLockElement === canvas) return;
  if (mouseLockFailed) return; // zámok už raz zlyhal — myš funguje bez neho, neskúšame pri každom kliku znova
  try {
    var p = canvas.requestPointerLock();
    if (p && typeof p.catch === "function") p.catch(function () { enableMouseFallback(); });
  } catch (e) { enableMouseFallback(); return; }
  setTimeout(function () {
    if (G && G.running && !G.paused && document.pointerLockElement !== canvas)
      enableMouseFallback();
  }, 750);
}
document.addEventListener("pointerlockchange", function () {
  if (document.pointerLockElement) mouseLockFailed = false;
  else { mouseLast.x = null; mouseLast.y = null; }
});
document.addEventListener("pointerlockerror", function () { enableMouseFallback(); });

function disposeRefSystems(ref) {
  if (!ref) return;
  [ref.emitters, ref.mountEmitters].forEach(function (bag) {
    if (!bag) return;
    Object.keys(bag).forEach(function (k) {
      var slot = bag[k];
      if (slot.smoke) slot.smoke.dispose(false); /* false = neničiť zdieľaný sparkTex */
      if (slot.fire) slot.fire.dispose(false);
    });
  });
}
function disposeEnemy(e) {
  cancelWeaponBooms(e.ref); /* naplánovaný cook-off nesmie vybuchnúť na odstránenom mechovi */
  disposeRefSystems(e.ref);
  if (e.hpEl) { e.hpEl.remove(); e.hpEl = null; }
  /* len mesh, NIE materiály/textúry — sú zdieľané s ostatnými mechmi
     (dispose(false, true) tu robil z ostatných bielych/neviditeľných);
     vlastné klony tohto mecha uprace disposeMechMats */
  if (e.refs && e.refs.pivot) e.refs.pivot.dispose(false, false);
  disposeMechMats(e.refs);
}
function cleanupGame() {
  gameId++;
  if (G && G.enemies) G.enemies.forEach(disposeEnemy);
  projectiles.forEach(function (p) { p.mesh.dispose(false, false); }); /* materiály z ensureProjMats cache */
  projectiles = [];
  dmgNums.forEach(function (n) { if (n.el.parentNode) n.el.parentNode.removeChild(n.el); });
  dmgNums = [];
  document.getElementById("hpBars").innerHTML = "";
  document.getElementById("game").classList.remove("endcam");
  document.getElementById("loadOverlay").classList.add("hidden");
  disposeRefSystems(playerRef);
  cleanupWorld();
}
function toHangar() {
  if (G && G.running && !G.over) commitDriver(false, true); /* odchod uprostred misie: zarobené body sa zapíšu, piloti majú nedokončené */
  if (G) G.running = false;
  cleanupGame();
  document.getElementById("game").classList.remove("cockpit-on");
  document.getElementById("game").classList.add("hidden");
  document.getElementById("menu").classList.remove("hidden");
  document.getElementById("pauseOverlay").classList.add("hidden");
  document.getElementById("endOverlay").classList.add("hidden");
  if (document.pointerLockElement) document.exitPointerLock();
  renderHangar();
  syncMusic();
}

function startGame() {
  try { startGameInner(); }
  catch (err) {
    if (G) G.running = false;
    var eb = document.getElementById("errBox");
    if (eb) { eb.textContent = T.game_chyba_pri_starte_misie + (err && err.stack || err); eb.classList.remove("hidden"); }
    if (window.console) console.error(err);
  }
}
function startGameInner() {
  cleanupGame();
  document.getElementById("menu").classList.add("hidden");
  document.getElementById("game").classList.remove("hidden");
  syncMusic();
  document.getElementById("endOverlay").classList.add("hidden");
  document.getElementById("pauseOverlay").classList.add("hidden");
  var mechDef = MECHS[selMech], mission = MISSIONS[selMission];
  MAP = mission.id === "duel" ? MAPS[duelMap] : (MAPS[mission.id] || MAPS.patrol); /* každá misia vlastná mapa, duel podľa voľby */
  if (document.activeElement && document.activeElement.blur)
    document.activeElement.blur(); /* medzerník má strieľať, nie klikať na fokusované tlačidlo */
  G = { running: true, paused: false, over: false, loading: true, /* loading: pozri holdStart */
    mech: mechDef, mission: mission,
    px: MAP.start[0], pz: MAP.start[1], heading: MAP.heading,
    torso: 0, torsoJam: null, legWear: 0, pitch: 0, pitchTouch: 0,
    recoil: 0, partDead: {},
    speed: 0, side: 0, walk: 0,
    hp: mechDef.armor, hpMax: mechDef.armor, parts: { ct: 1, la: 1, ra: 1, ll: 1, rl: 1 },
    heat: 0, overheated: false, selW: 0, cds: [], wInt: [], hot: [], ammo: [], ohT: 0, heatWarnT: 0, /* ammo = zostávajúce raketové salvy podľa veľkosti mecha, null = bez munície */
    power: "on", bootT: 0, droop: 0, /* power down/up: on | off | boot; droop = zvesenie trupu/rúk */
    bootFlareT: 0, flareId: 0, /* výboj signatúry pri štarte reaktora */
    salvo: { until: -1, power: 0, shots: 0 }, lastShotT: -99, /* salvy + čas posledného výstrelu (muzzle flash vidno ďalej než senzor) */
    crouch: false, crouchAmt: 0, centerTorso: false, centerLegsAmt: 0, /* čupnutie (X), torzo na nohy (QQ/EE), nohy pod torzo (WW) */
    lights: false, /* reflektory (L): pri štarte misie vždy zhasnuté, aj v noci */
    convoy: [], convoyAlive: 4, convoyProgress: 0, ambushTriggered: false, convoyBonus: false,
    time: mission.startHour!=null?mission.startHour:startHour, timeSpeed: 1, timePaused: false,
    weather: startWeather(), /* jasno / opar / hmla / dážď, mení sa počas misie */
    kills: 0, fines: 0, carFines: 0, bldDestroyed: 0, treesDestroyed: 0, wave: 0, spawned: 0,
    score: 0, committed: false, winBonus: 0, bossDown: false, /* body a profil pilota */
    boost: 0, turbo: 0, bonuses: [], /* bonusové krabice: zrýchlenie a tie, čo ešte stoja */
    cars: [], /* zaparkované autá, aj rozšliapnuté */
    cityTotal: 0, cityLost: 0, loseReason: null, toSpawn: 0,
    elapsed: 0, graceUntil: 6, spawnQueue: 0, spawnT: 0,
    spawnPts: [], waveT: null, /* posledné spawn body + čakanie na ďalšiu vlnu */
    enemies: [], destructibles: [], rocks: [], craters: [], anims: [], keys: {},
    pilotRecs: [], killerName: null, pilotStatsFinalized: false, /* životné štatistiky pilotov tejto misie */
    firing: false, firing2: false, alphaFire: false, joy: { x: 0, y: 0 },
    torsoTouch: 0, camMode: startCam, fadeCur: 1, mfdT: 0, inWater: false,
    camOrbit: 0, camOrbitPitch: 0 /* vypnutý mech: pilot sa rozhliada kamerou okolo mecha, mech sa neotáča */
  };
  G.loadout = loadout.slice(0, mechDef.slots);
  G.gear = Object.assign({}, hangarState(mechDef).gear); G.gearT = gearWeight(mechDef);
  G.hp = G.hpMax = inGear("plates", mechDef.armor);
  zoomMag = zoomMax();
  G.upg = upgrades.slice(0, mechDef.slots);
  G.topMk = Math.max.apply(null, G.upg.map(function (lvl, i) { return G.loadout[i] ? lvl : 0; })); /* zníži odmenu (MK_CUT); vylepšenie z krabice sa neráta */
  G.groups = groups.slice(0, mechDef.slots);
  G.loadout.forEach(function (w, i) { G.cds[i] = 0; G.wInt[i] = 100; G.hot[i] = false; G.ammo[i] = rocketSalvosFor(mechDef.tons, w); if (G.ammo[i] != null) G.ammo[i] = inGear("racks", G.ammo[i]); });
  G.selW = Math.max(0, G.loadout.findIndex(function (w) { return !!w; }));

  buildWorld();
  buildPlayerMech(mechDef, G.loadout, G.groups);
  camPos.set(G.px, terrainH(G.px, G.pz) + 8, G.pz - 19);
  camTarget.set(G.px, terrainH(G.px, G.pz) + 4, G.pz + 30);
  mechRoot.position.set(G.px, mechBaseY(G.px, G.pz, mechDef.scale), G.pz);
  mechRoot.rotation.y = G.heading;
  applyCamMode();
  updateCamera(0.016); /* kamera hneď na svojom mieste, nie z hangára */
  engine.resize();

  if (mission.startDark) { /* ZÁLOHA: štart vypnutý a čupiaci, pasívny radar */
    G.power = "off"; G.crouch = true; G.crouchAmt = 1; G.droop = 1;
  }
  if (mission.id === "duel") {
    /* jeden protivník na opačnom konci mapy; vie o dueli a hľadá ťa,
       boj však začne až kontaktom senzora. Náhodný aj zvolený
       protivník len z odomknutých mechov — špeciálny až po odomknutí */
    var unlockedIdx = MECHS.map(function (m, i) { return i; })
      .filter(function (i) { return mechUnlocked(MECHS[i]); });
    var oppIdx = duelMech >= 0 && mechUnlocked(MECHS[duelMech]) ? duelMech
      : unlockedIdx[Math.floor(Math.random() * unlockedIdx.length)];
    var oppDef = MECHS[oppIdx];
    G.duelName = oppDef.name; G.duelDiffName = DIFFS[duelDiff].name; G.duelDiffIdx = duelDiff;
    var bx = clamp(-MAP.start[0], -MAP.w / 2 + 40, MAP.w / 2 - 40);
    var bz = clamp(-MAP.start[1], -MAP.d / 2 + 40, MAP.d / 2 - 40);
    var bestPos = [bx, bz], bestDist = -1, placed = false;
    for (var ring = 0; ring < 6 && !placed; ring++) {
      for (var ai2 = 0; ai2 < 10 && !placed; ai2++) {
        var ang = ai2 / 10 * Math.PI * 2 + ring * 0.7;
        var cx = clamp(bx + Math.sin(ang) * ring * 55, -MAP.w / 2 + 30, MAP.w / 2 - 30);
        var cz = clamp(bz + Math.cos(ang) * ring * 55, -MAP.d / 2 + 30, MAP.d / 2 - 30);
        var dd = Math.hypot(cx - G.px, cz - G.pz);
        if (dd > bestDist) { bestDist = dd; bestPos = [cx, cz]; }
        var th = terrainH(cx, cz);
        if (dd >= 310 && th >= 1.05 && th <= 34 && lakeQ(cx, cz) > 1.05 && !rough(cx, cz, 4)
            && !buildingBlock(cx, cz, 2.6)) { bestPos = [cx, cz]; placed = true; }
      }
    }
    spawnEnemy(bestPos[0], bestPos[1], true,
      { mechIdx: oppIdx, diff: duelDiff, duel: true, name: oppDef.name });
    G.spawned = 1;
  }
  else if (mission.id === "convoy") {
    spawnEnemyAtRange(); spawnEnemyAtRange(); G.spawned += 2;
    /* záloha v polovici cesty: vypnuté mechy v lesoch pri ceste */
    [[-105, -60], [93, 51], [-87, 129], [87, 192]].forEach(function (pos) {
      var e = spawnEnemy(pos[0], pos[1], false, { dark: true, convoyRaid: true });
      e.heading = Math.atan2(12 - pos[0], 83 - pos[1]);
      e.homeX = pos[0]; e.homeZ = pos[1];
      e.patrolX = pos[0]; e.patrolZ = pos[1];
      e.refs.root.rotation.y = e.heading;
      e.ref.heading = e.heading;
      G.spawned++;
    });
  }
  else if (mission.id === "free") { spawnEnemyAtRange(); spawnEnemyAtRange(); G.spawnQueue = 1; G.spawnT = spawnDelay(); }
  else if (mission.id === "defense") spawnLine();
  else if (mission.id === "protect") { G.toSpawn = mission.enemies; spawnRaidWave(2); G.toSpawn -= 2; }
  else if (mission.id === "city") {
    spawnCityEnemy(); spawnCityEnemy();
    G.spawnQueue = mission.enemies - 2; G.spawnT = spawnDelay();
  }
  else if (mission.id === "boss") spawnGoliath();
  else if (mission.id === "centipede") spawnCentipede();
  else if (mission.id === "minefield") spawnMinefield();
  else if (mission.id === "flags") spawnFlags();
  else if (mission.id === "dubai") spawnDubai();
  else if (mission.id === "derby") spawnDerby();
  else if (mission.id === "blackbox") {
    /* dvaja pri skrinke, jeden nad druhým svahom, jeden medzi zlomami */
    [[160, 215], [70, 285], [MAP.faults[1].at[0] + 25, 135], [70, 10]].forEach(function (p) {
      p = cellAt(freeCell(p[0], p[1]));
      spawnEnemy(p[0], p[1], false); G.spawned++;
    });
    G.spawnQueue = mission.enemies - 4; G.spawnT = spawnDelay();
  }
  else if (mission.id === "carnage") {
    /* ty v strede úzkeho koridoru, na oboch dlhších koncoch
       skupina 6 Locustov — všetci lovia teba */
    [-1, 1].forEach(function (side) {
      for (var ci = 0; ci < 6; ci++) {
        var cx2 = -67.5 + (ci % 3) * 67.5 + (Math.random() - .5) * 18;
        var cz2 = side * (470 + Math.floor(ci / 3) * 60) + (Math.random() - .5) * 18;
        var ce = spawnEnemy(cx2, cz2, true, { mechIdx: 0, hunt: true });
        ce.heading = Math.atan2(-cx2, -cz2);
        ce.refs.root.rotation.y = ce.heading;
        ce.ref.heading = ce.heading;
        ce.knownX = G.px; ce.knownZ = G.pz;
        G.spawned++;
      }
    });
  }
  else {
    var firstN = Math.min(2, mission.enemies);
    for (var k = 0; k < firstN; k++) spawnEnemyAtRange();
    G.spawnQueue = mission.enemies - firstN; G.spawnT = spawnDelay();
  }
  if (mission.id === "blackbox") setupSpecial();
  buildArmorHUD(); buildWeapHUD(); updateObjective(); updateTorsoDial(true);
  syncPowerBtn(); syncCrouchBtn(); syncSndBtn(); syncLightsBtn();
  rocketLock.target = null; rocketLock.t = 0; rocketLock.locked = false;
  showMsg(mission.name, ""); /* cieľ je v paneli hore vľavo, netreba ho písať dvakrát */
  audio();
  mouseLockFailed = false; mouseLast.x = null; mouseLast.y = null; mouseEdgeDir = 0;
}


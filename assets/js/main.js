/* ============================================================
   STEEL LEGION '89 — js/main.js
   Hlavná slučka, inicializácia (hangár, fyzika Havok). Načítava sa ako posledný.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- hlavná slučka ---------- */
var lastFrame = performance.now(), skyT = 0;
/* KVALITA OBRAZU: keď hra trvalo nestíha 24 snímok, uberie po jednom
   kroku. Ráta sa medián, takže ojedinelé záseky obraz nezhoršia. Kým prvýkrát
   nestíha dosť, meria krátko (24 snímok), aby sa slabší stroj netrápil celú
   prvú misiu; potom zo 72 snímok. */
var qualityMs = [], qualityStep = -1, qualityWait = 0, qualityFits = false;
function checkQuality(ms) {
  if (qualityStep > 2 || document.hidden) return;
  if (qualityWait > 0) { qualityWait--; return; } /* po štarte a po každom kroku */
  if (qualityMs.push(ms) < (qualityFits ? 72 : 24)) return;
  var median = qualityMs.sort(function (a, b) { return a - b; })[qualityMs.length >> 1];
  qualityMs = [];
  if (median < 1000 / 24) { qualityFits = true; return; }
  qualityStep++; qualityWait = 15; /* zmena kroku sama zasekne pár snímok */
  if (qualityStep === 1) engine.setHardwareScalingLevel(1);
  else if (qualityStep === 2) { bloomOn = false; applyBloom(); }
  else engine.setHardwareScalingLevel(1.35);
}
/* ŠTART MISIE: svet stojí, kým grafická karta nemá preložené všetky programy
   (shadery). Inak sa prekladali až v boji a prvá misia trhala. V ďalších
   misiách sú už hotové a čakanie nie je vidno (nápis má v CSS oneskorenie). */
function holdStart(now) {
  if (!G.loadT) {
    G.loadT = now;
    if (qualityStep < 0) { qualityStep = 0; applyBloom(); }
    warmDebris();
    document.getElementById("loadOverlay").classList.remove("hidden");
  }
  if (!(warmTreeShadows() && scene.isReady()) && now - G.loadT < 8000) return;
  G.loading = false; qualityWait = 15; qualityMs = [];
  document.getElementById("loadOverlay").classList.add("hidden");
}
/* ?meraj (len testovacia verzia): kto brzdí. CPU = práca skriptu na snímke,
   GPU = práca grafickej karty (prehliadač ju nemusí prezradiť), v ms.
   Pod 20 a pod 10 FPS = koľko percent času tejto misie; pod 10 sa hra spomaľuje. */
var meter = testParam("meraj") === null ? null : (function () {
  var box = document.createElement("div"), card = new B.EngineInstrumentation(engine), calls = new B.SceneInstrumentation(scene), log = [], round = null, all, slow, crawl;
  card.captureGPUFrameTime = true;
  box.style.cssText = "position:fixed;left:8px;top:32%;z-index:99;width:215px;padding:6px 10px;background:#000c;color:#9f9;font:12px monospace;white-space:pre-wrap;pointer-events:none";
  document.body.appendChild(box);
  function share(t) { return all ? (100 * t / all).toFixed(1).replace(".", ",") + " %" : "–"; }
  return function (ms, js) {
    if (round !== G) { round = G; all = slow = crawl = 0; }
    if (gameOn() && !G.over && ms < 3000) { all += ms; if (ms > 50) slow += ms; if (ms > 100) crawl += ms; } /* dlhšie = skrytá karta */
    if (log.push([ms, js, card.gpuFrameTimeCounter.current / 1e6]) < 60) return;
    var mid = [0, 1, 2].map(function (k) { return log.map(function (l) { return l[k]; }).sort(function (a, b) { return a - b; }); });
    box.textContent = "FPS " + Math.round(1000 / mid[0][30]) + "   najdlhšia " + Math.round(mid[0][59]) + " ms\nCPU " + mid[1][30].toFixed(1)
      + " ms   GPU " + (mid[2][30] > 0 ? mid[2][30].toFixed(1) + " ms" : "?") + "\npod 20 FPS " + share(slow) + "\npod 10 FPS " + share(crawl) + "\nkreslení " + calls.drawCallsCounter.current + "   stromov " + forest.trees.length
      + "   kvalita -" + Math.max(0, qualityStep) + "\n" + engine.getRenderWidth() + "×" + engine.getRenderHeight() + "\n" + engine.getGlInfo().renderer;
    log = [];
  };
})();
/* HERNÝ ČAS beží rovnako rýchlo pri každom FPS: snímka dlhšia než STEP_MAX
   sa odohrá na viac krokov. Zo záseku dlhšieho než FRAME_MAX sa zvyšok
   zahodí: hra sa radšej trochu spomalí, než by hráča prekvapila skokom. */
var STEP_MAX = 0.05, FRAME_MAX = 0.1;
function gameOn() { return G && G.running && !G.paused && !G.loading; }
function frame() {
  var now = performance.now(), rawMs = now - lastFrame;
  lastFrame = now;
  if (waterMat) waterMat.setFloat("time", now / 1000);
  if (G && G.running && G.loading) holdStart(now);
  var time = clamp(rawMs / 1000, 0.001, FRAME_MAX), steps = Math.ceil(time / STEP_MAX - 0.001), inWater = false;
  for (var i = 0; i < steps; i++) {
    /* medzi krokmi sa nekreslí; bez tohto by ústia hlavní a zásahové diely
       ostali tam, kde ich videla posledná snímka */
    if (i) scene.incrementRenderId();
    inWater = advance(time / steps);
  }
  if (gameOn()) { updateHUD(time, inWater); checkQuality(rawMs); }
  updateRainSound();
  updateSiren();
  scene.render();
  if (meter) meter(rawMs, performance.now() - now);
}
/* jeden krok sveta; vráti, či hráč stojí vo vode */
function advance(dt) {
  var pu = null;
  frameNo++;
  if (gameOn()) {
    G.elapsed += dt;
    if (!G.timePaused) G.time = (G.time + dt * G.timeSpeed / 150) % 24;
    /* posily podľa misie */
    if (G.spawnQueue > 0) {
      G.spawnT -= dt;
      if (G.spawnT <= 0) {
        /* hliadky sa nehrnú na hráča, takže vo Free Roam drž počet
           na uzde, inak by sa mapa časom zaplnila patrolami */
        if (G.mission.id === "free" && G.enemies.length >= 6) {
          G.spawnT = spawnDelay();
        } else {
          spawnQueuedEnemy();
          G.spawnQueue--;
          G.spawnT = spawnDelay(); /* ďalší mech o náhodných 10 s až 2 min */
          if (G.mission.id === "free" && G.kills < 40) G.spawnQueue++;
        }
      }
    }
    if (G.mission.id === "protect" && G.toSpawn > 0 && G.enemies.length === 0 && !G.over) {
      /* ďalšia vlna nie hneď: náhodné čakanie 10 s až 2 min */
      if (G.waveT == null) G.waveT = spawnDelay();
      G.waveT -= dt;
      if (G.waveT <= 0) {
        G.waveT = null;
        var n = Math.min(2, G.toSpawn);
        G.toSpawn -= n;
        spawnRaidWave(n);
      }
    } else if (G.enemies.length > 0) G.waveT = null;
    pu = G.endCam ? updateEndCam(dt) : updatePlayer(dt);
    updateCamera(dt); /* pred paľbou: zameriavač = stred aktuálneho obrazu */
    if (!G.endCam) { aimPlayerGuns(dt); tryFire(dt); }
    updateEnemies(dt);
    updateMechCollisions(dt); /* pevné telá mechov + nárazové poškodenie */
    kickKegs();
    shoveProps();
    if (typeof updateConvoy === "function") updateConvoy(dt);
    updateSpecial(dt);
    updateBonuses();
    updateLights();
    hazeFires();
    updatePassivePing(dt);
    updateProjectiles(dt);
    if (G.anims) G.anims = G.anims.filter(function (fn) { return fn(); });
    skyT -= dt;
    moveWeather(dt);
    if (moveStorm(dt) || skyT <= 0) { skyT = 0.25; updateSky(); }
    else if (skyDome) skyDome.position.set(camera.position.x, 0, camera.position.z);
    updateSunFlare(dt);
    moveClouds(dt);
    moveRain(dt);
    fill.position.copyFrom(camera.position);
    fill.direction = (G.camMode === 2 ? aimDirVec()
      : camTarget.subtract(camera.position)).normalize();
  }
  updateDeep(dt);
  updateSteam(dt);
  updateEffects(dt);
  for (var ti = tracers.length - 1; ti >= 0; ti--) {
    tracers[ti].ttl -= dt;
    if (tracers[ti].ttl <= 0) { tracers[ti].mesh.dispose(); tracers.splice(ti, 1); }
  }
  if (flash.intensity > 0) flash.intensity = Math.max(0, flash.intensity - dt * 2600);
  updateServo(dt);
  updateHeatSound(dt);
  updateZoom(dt); /* aj v pauze/hangári: zoom sa plynule vráti na 1× */
  return !!pu && pu.inWater;
}
engine.runRenderLoop(function () {
  try { frame(); }
  catch (err) {
    var eb = document.getElementById("errBox");
    if (eb) { eb.textContent = T.main_chyba_v_slucke + (err && err.message || err); eb.classList.remove("hidden"); }
    if (window.console) console.error(err);
  }
});

/* ---------- inicializácia ---------- */
addEventListener("resize", function () {
  engine.resize();
  setCamFov();
  if (typeof layoutCockpit === "function") layoutCockpit();
});
camera.position.set(0, 12, -158);
camera.setTarget(new B.Vector3(0, 4, -110));
loadProfile();
renderHangar();
audio(); /* kde prehliadač dovolí zvuk bez kliknutia, hudba hrá hneď; inde ju spustí prvé kliknutie */
(function initPhysics() {
  var btn = document.getElementById("launchBtn");
  /* na modely sa čaká, kým sa sťahujú (loading.js); čo nepríde, to hra postaví z kociek */
  var models = Promise.all([loadModels(), loadTreeModels(), loadBuildingModels(), loadPropModels(), loadDubaiModels()]);
  function ready(ok) {
    physicsReady = ok;
    models.then(warmMechs).then(function () {
      if (btn) { btn.disabled = false; btn.innerHTML = T.launch_ready; }
      endLoading();
    });
  }
  if (typeof HavokPhysics === "undefined") { ready(false); return; }
  HavokPhysics({ locateFile: function (f) { return "assets/vendor/" + f; } }).then(function (hk) {
    var plugin = new B.HavokPlugin(true, hk);
    scene.enablePhysics(new B.Vector3(0, -9.81, 0), plugin);
    ready(true);
  }).catch(function () { ready(false); });
})();

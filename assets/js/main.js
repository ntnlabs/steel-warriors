/* ============================================================
   STEEL LEGION '89 — js/main.js
   Hlavná slučka, inicializácia (hangár, fyzika Havok) a minimapa. Načítava sa ako posledný.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- hlavná slučka ---------- */
var lastFrame = performance.now(), skyT = 0;
/* KVALITA OBRAZU: keď hra trvalo nestíha 24 snímok, uberie po jednom
   kroku. Ráta sa medián zo 72 snímok, takže záseky pri načítaní,
   kompilácii shaderov či prepnutí okna obraz nezhoršia. */
var qualityMs = [], qualityStep = -1, qualityWait = 60;
function checkQuality(ms) {
  if (qualityStep > 2 || document.hidden) return;
  if (qualityWait > 0) { qualityWait--; return; } /* po štarte a po každom kroku */
  if (qualityStep < 0) { qualityStep = 0; qualityWait = 60; applyBloom(); return; }
  if (qualityMs.push(ms) < 72) return;
  var median = qualityMs.sort(function (a, b) { return a - b; })[36];
  qualityMs = [];
  if (median < 1000 / 24) return;
  qualityStep++; qualityWait = 60;
  if (qualityStep === 1) engine.setHardwareScalingLevel(1);
  else if (qualityStep === 2) { bloomOn = false; applyBloom(); }
  else engine.setHardwareScalingLevel(1.35);
}
/* ?meraj (len testovacia verzia): kto brzdí. CPU = práca skriptu na snímke,
   GPU = práca grafickej karty (prehliadač ju nemusí prezradiť), v ms. */
var meter = testParam("meraj") === null ? null : (function () {
  var box = document.createElement("div"), card = new B.EngineInstrumentation(engine), calls = new B.SceneInstrumentation(scene), log = [];
  card.captureGPUFrameTime = true;
  box.style.cssText = "position:fixed;left:8px;top:32%;z-index:99;width:215px;padding:6px 10px;background:#000c;color:#9f9;font:12px monospace;white-space:pre-wrap;pointer-events:none";
  document.body.appendChild(box);
  return function (ms, js) {
    if (log.push([ms, js, card.gpuFrameTimeCounter.current / 1e6]) < 60) return;
    var mid = [0, 1, 2].map(function (k) { return log.map(function (l) { return l[k]; }).sort(function (a, b) { return a - b; }); });
    box.textContent = "FPS " + Math.round(1000 / mid[0][30]) + "   najdlhšia " + Math.round(mid[0][59]) + " ms\nCPU " + mid[1][30].toFixed(1)
      + " ms   GPU " + (mid[2][30] > 0 ? mid[2][30].toFixed(1) + " ms" : "?") + "\nkreslení " + calls.drawCallsCounter.current + "   stromov " + forest.trees.length
      + "   kvalita -" + Math.max(0, qualityStep) + "\n" + engine.getRenderWidth() + "×" + engine.getRenderHeight() + "\n" + engine.getGlInfo().renderer;
    log = [];
  };
})();
function frame() {
  frameNo++;
  var now = performance.now();
  var rawMs = now - lastFrame, dt = clamp(rawMs / 1000, 0.001, 0.05);
  lastFrame = now;
  if (waterMat) waterMat.setFloat("time", now / 1000);
  if (G && G.running && !G.paused) {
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
    if ((G.mission.id === "defense" || G.mission.id === "protect")
        && G.toSpawn > 0 && G.enemies.length === 0 && !G.over) {
      /* ďalšia vlna nie hneď: náhodné čakanie 10 s až 2 min */
      if (G.waveT == null) G.waveT = spawnDelay();
      G.waveT -= dt;
      if (G.waveT <= 0) {
        G.waveT = null;
        var n = Math.min(2, G.toSpawn);
        G.toSpawn -= n;
        if (G.mission.id === "protect") spawnRaidWave(n); else spawnWave(n);
      }
    } else if (G.enemies.length > 0) G.waveT = null;
    var pu = updatePlayer(dt);
    updateCamera(dt); /* pred paľbou: zameriavač = stred aktuálneho obrazu */
    tryFire(dt);
    updateEnemies(dt);
    updateMechCollisions(dt); /* pevné telá mechov + nárazové poškodenie */
    kickKegs();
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
    updateHUD(dt, pu.inWater);
    checkQuality(rawMs);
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
  updateRainSound();
  updateZoom(dt); /* aj v pauze/hangári: zoom sa plynule vráti na 1× */
  scene.render();
  if (meter) meter(rawMs, performance.now() - now);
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
mmCtx = document.getElementById("minimap").getContext("2d");
camera.position.set(0, 12, -158);
camera.setTarget(new B.Vector3(0, 4, -110));
renderHangar();
(function initPhysics() {
  var btn = document.getElementById("launchBtn");
  /* štart čaká aj na modely mechov, stromov, domov a drobností, ale najviac 20 s — potom sa hrá so starými */
  var models = Promise.race([Promise.all([loadModels(), loadTreeModels(), loadBuildingModels(), loadPropModels(), loadDubaiModels()]),
    new Promise(function (done) { setTimeout(done, 20000); })]);
  function ready(ok) {
    physicsReady = ok;
    models.then(function () {
      if (btn) { btn.disabled = false; btn.innerHTML = T.launch_ready; }
    });
  }
  if (typeof HavokPhysics === "undefined") { ready(false); return; }
  HavokPhysics({ locateFile: function (f) { return "assets/vendor/" + f; } }).then(function (hk) {
    var plugin = new B.HavokPlugin(true, hk);
    scene.enablePhysics(new B.Vector3(0, -9.81, 0), plugin);
    ready(true);
  }).catch(function () { ready(false); });
})();
function drawMinimap(){
  /* minimapa podľa aktuálnej mapy misie: jednotná mierka (koridor je
     úzky pás v strede, nie roztiahnutý štvorec) */
  var c=mmCtx, S=150, sc=Math.min(S/MAP.w,S/MAP.d);
  var ox=(S-MAP.w*sc)/2, oy=(S-MAP.d*sc)/2;
  function X(x){return ox+(x+MAP.w/2)*sc;}
  function Z(z){return oy+(MAP.d/2-z)*sc;}
  c.fillStyle="#10160f"; c.fillRect(0,0,S,S);
  var grd=c.createLinearGradient(0,oy,0,oy+MAP.d*sc);
  grd.addColorStop(0,"#2c4a2e"); grd.addColorStop(1,"#223a24");
  c.fillStyle=grd; c.fillRect(ox,oy,MAP.w*sc,MAP.d*sc);
  if(MAP.desert){ c.fillStyle=MAP.hot?"rgba(208,175,104,.8)":"rgba(146,140,82,.7)";
    c.fillRect(X(MAP.desert.x-MAP.desert.hw),Z(MAP.desert.z+MAP.desert.hd),
      MAP.desert.hw*2*sc,MAP.desert.hd*2*sc); }
  (MAP.forests||[]).forEach(function(f){
    c.fillStyle="rgba(46,94,44,.55)"; c.beginPath();
    c.ellipse(X(f[0]),Z(f[1]),f[2]*sc,f[2]*sc,0,0,7); c.fill(); });
  if(MAP.lake&&!MAP.lake.river){ c.fillStyle="rgba(47,116,171,.88)"; c.beginPath();
    c.ellipse(X(MAP.lake.x),Z(MAP.lake.z),MAP.lake.rx*sc,MAP.lake.rz*sc,0,0,7); c.fill();
    c.strokeStyle="rgba(232,221,176,.5)"; c.lineWidth=1; c.stroke(); }
  (MAP.ridges||[]).forEach(function(r){
    c.strokeStyle="rgba(150,140,128,.75)"; c.lineWidth=Math.max(2,r.w*sc*.55);
    c.lineCap="round"; c.beginPath();
    c.moveTo(X(r.x1),Z(r.z1)); c.lineTo(X(r.x2),Z(r.z2)); c.stroke(); });
  if(MAP.peak){ c.fillStyle=MAP.hot?"rgba(150,140,128,.9)":"rgba(238,243,248,.9)"; c.beginPath();
    c.ellipse(X(MAP.peak.x),Z(MAP.peak.z),MAP.peak.r*.62*sc,MAP.peak.r*.62*sc,0,0,7); c.fill(); }
  (MAP.peaks||[]).forEach(function(pk){
    c.fillStyle="rgba(238,243,248,.85)"; c.beginPath();
    c.ellipse(X(pk.x),Z(pk.z),pk.r*.58*sc,pk.r*.58*sc,0,0,7); c.fill(); });
  if(MAP.route){ c.strokeStyle="rgba(230,220,190,.85)"; c.lineWidth=2.4;
    c.beginPath();
    MAP.route.forEach(function(pt,i){ if(i===0)c.moveTo(X(pt[0]),Z(pt[1])); else c.lineTo(X(pt[0]),Z(pt[1])); });
    c.stroke(); }
  if(MAP.city){ var half=cityHalf(), halfZ=cityHalf(MAP,true);
    c.fillStyle="rgba(76,81,87,.85)";
    c.fillRect(X(MAP.city.x-half),Z(MAP.city.z+halfZ),half*2*sc,halfZ*2*sc); }
  if(MAP.plan){ /* rieka cez mesto, plošiny a most, strážne veže */
    c.fillStyle="#2a5f8c"; c.fillRect(X(-MAP.w/2),Z(MAP.lake.z+MAP.lake.rz),MAP.w*sc,MAP.lake.rz*2*sc);
    c.fillStyle="#a9bcc8";
    DUBAI_PLATFORMS.forEach(function(p){ c.fillRect(X(p[0]-12),Z(p[1]+12),24*sc,24*sc); });
    DUBAI_RAMPS.concat(DUBAI_BRIDGES).forEach(function(p){ var len=p.length<3?12:6; c.fillRect(X(p[0]-6),Z(p[1]+len),12*sc,len*2*sc); });
    c.fillStyle="#ff5347";
    G.guards.forEach(function(d){ if(!d.dead)c.fillRect(X(d.x)-2,Z(d.z)-2,4,4); });
  }
  c.strokeStyle="rgba(255,255,255,.2)"; c.lineWidth=1;
  c.strokeRect(ox+1,oy+1,MAP.w*sc-2,MAP.d*sc-2);
  c.fillStyle="#ffe9a0";
  G.destructibles.forEach(function(d){
    if(d.type==="building"&&!d.dead)c.fillRect(X(d.x)-2,Z(d.z)-2,4,4); });
  /* ciele špeciálnych misií: jantárové značky */
  if(G.special&&G.special.flags)G.special.flags.forEach(function(f){
    /* vlajka: farba majiteľa, bliká, kým ju niekto berie */
    if(f.busy&&performance.now()%600<250)return;
    c.fillStyle=f.mine?FLAG_LOOK.mine[1]:FLAG_LOOK.theirs[1];
    c.beginPath(); c.arc(X(f.x),Z(f.z),6,0,7); c.fill();
    c.fillStyle="#10160f"; c.font="bold 9px sans-serif"; c.textAlign="center"; c.fillText(f.name,X(f.x),Z(f.z)+3.2);
  });
  else if(G.special){
    var bx2=X(G.special.phase?G.special.homeX:G.special.x),
        bz2=Z(G.special.phase?G.special.homeZ:G.special.z);
    c.fillStyle="#ffb000";
    c.save(); c.translate(bx2,bz2); c.rotate(Math.PI/4);
    c.fillRect(-4,-4,8,8); c.restore();
  }
  /* kontakty len v dosahu senzora tvojho mecha (kruh = dosah); vypnutý
     mech má pasívny radar na polovičný dosah — jantárový kruh, kontakty
     vidí, ale nič nevysiela, takže ho to neprezradí */
  var pxm=X(G.px), pzm=Z(G.pz);
  if(G.power!=="boot"){
    var passive=G.power==="off";
    c.save(); c.strokeStyle=passive?"rgba(255,176,0,.65)":"rgba(55,224,200,.55)"; c.lineWidth=1.4;
    c.setLineDash([4,3]); c.beginPath(); c.arc(pxm,pzm,playerSensorRange()*sc,0,7); c.stroke(); c.restore();
    /* vonkajší slabý kruh = tracking radar: získaný kontakt drží po 2x senzor */
    c.save(); c.strokeStyle="rgba(255,176,0,.32)"; c.lineWidth=1;
    c.setLineDash([2,4]); c.beginPath(); c.arc(pxm,pzm,playerSensorRange()*2*sc,0,7); c.stroke(); c.restore();
    G.bonuses.forEach(function(b){ /* bonusová krabica v dosahu senzora */
      if(Math.hypot(b.x-G.px,b.z-G.pz)>playerSensorRange())return;
      c.fillStyle="#53ff9a"; c.fillRect(X(b.x)-2.5,Z(b.z)-2.5,5,5); });
    G.enemies.forEach(function(e){ if(!sensorContact(e))return;
      c.fillStyle=e.fallen?"#ffb000":"#ff5347"; c.beginPath();
      c.arc(X(e.x),Z(e.z),3.4,0,7); c.fill(); });
    /* výboj štartu reaktora nepriateľa: oranžový kruh okolo neho */
    G.enemies.forEach(function(e){
      if(e.powerState!=="boot"&&!(e.flareT>0))return;
      c.strokeStyle="rgba(255,140,40,.9)"; c.lineWidth=2;
      c.beginPath(); c.arc(X(e.x),Z(e.z),
        (10+(4.2-Math.max(0,e.flareT||0))*14)*sc+4,0,7); c.stroke(); });
    (G.convoy||[]).forEach(function(v){
      c.fillStyle=v.dead?"#5a3a34":v.arrived?"#8dff6a":"#ffe9a0";
      c.fillRect(X(v.x)-3,Z(v.z)-3,6,6); });
  }
  /* výboj štartu reaktora: jantárový kruh ukazuje, ako ďaleko štart
     svieti (asi dvojnásobok senzora, potom slabne na normál) */
  var flareMul=bootFlareMul();
  if(flareMul>1.02){
    c.save(); c.strokeStyle="rgba(255,140,40,.85)"; c.lineWidth=2;
    c.beginPath(); c.arc(pxm,pzm,playerSensor()*flareMul*sc,0,7); c.stroke(); c.restore();
  }
  var mmCap=document.querySelector("#minimapWrap .cap");
  if(mmCap){ var capTxt=G.power==="off"?T.main_pasivny+playerPassive()+" m"
      :flareMul>1.02?T.main_vyboj+Math.round(playerSensor()*flareMul)+" m"
      :T.input_senzor+playerSensor()+" m";
    if(mmCap.textContent!==capTxt)mmCap.textContent=capTxt; }
  c.save(); c.translate(pxm,pzm);
  c.save(); c.rotate(G.heading); c.strokeStyle=G.power==="on"?"#8dff6a":"#7a8a94"; c.lineWidth=2.4;
  c.beginPath(); c.moveTo(0,0); c.lineTo(0,-8); c.stroke(); c.restore();
  c.rotate(G.heading-G.torso);
  c.fillStyle=G.power==="on"?"#fff":"#7a8a94"; c.beginPath(); c.moveTo(0,-6); c.lineTo(4,5); c.lineTo(-4,5); c.closePath(); c.fill(); c.restore();
  if(G.power==="boot"){
    c.fillStyle="rgba(4,8,10,.55)"; c.fillRect(0,0,S,S);
    /* kruh výboja aj nad stmavením — vidíš, koho štart priláka */
    c.save(); c.strokeStyle="rgba(255,140,40,.95)"; c.lineWidth=2.2;
    c.beginPath(); c.arc(pxm,pzm,playerSensor()*bootFlareMul()*sc,0,7); c.stroke(); c.restore();
    c.fillStyle="#ffb000";
    c.font="bold 15px sans-serif"; c.textAlign="center";
    c.fillText(T.main_start,S/2,S/2+5);
  }
}


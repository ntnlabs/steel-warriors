/* ============================================================
   STEEL LEGION '89 — js/audio.js
   Zvuky: nahrávky z assets/sounds, priestorové prehrávanie, servá, teplo, dážď, radar. Sem patria aj zvuk štartu reaktora a nárazu mech–mech (presunuté z enemies/combat).
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- audio: nahrávky + konvolučný reverb ----------
   Master: bus → highpass → basová polica → saturácia → kompresor →
   limiter, takže paľba + výbuch + zásahy naraz neklipujú a basy majú
   váhu 85 ton. Priestorový zvuk má hlasitosť, stmavenie (lowpass)
   a panorámu podľa vzdialenosti a smeru; čím ďalej, tým viac dozvuku
   krajiny. Pípanie radaru, zameriavača a hlásení sú tóny (tone). */
var AC = null, masterGain = null, servoNodes = null, muffler = null;
var sndMuted = false, sndErr = "";
var sfxBus = null, hitBus = null, verbIn = null, SND = {};

/* NAHRÁVKY assets/sounds/<zvuk>_<číslo>.flac: [počet variantov, hlasitosť].
   Hlasitosť platí všade, kde sa zvuk hrá. */
var SOUND_FILES = {
  ac: [4, 1.7], ppc: [3, 0.97], mg: [4, 1.06], laser: [3, 1.5], srm: [3, 0.5], lrm: [3, 0.5],
  rocketLoad: [2, 1.35], rocketReady: [2, 1.4],
  hitLaser: [2, 1.3], hitAc: [3, 1.4], hitMg: [4, 1.3], hitPpc: [2, 0.75], hitSrm: [2, 1.4], hitLrm: [2, 1.15],
  hitCockpit: [2, 1.7], hitBack: [2, 1.8], hitWeaponSide: [2, 2.1], hitLeg: [2, 1.55], hitExtra: [2, 1], hitNear: [3, 1.05],
  armor: [4, 1.15], armorHeavy: [3, 0.95],
  step0: [4, 0.85], step1: [4, 0.65], step2: [4, 0.52], step3: [4, 0.64],
  stepWater0: [2, 0.6], stepWater1: [2, 0.45], stepWater2: [2, 0.42], stepWater3: [2, 0.45],
  servoLoop: [1, 0.85], idleLoop: [1, 1.1], turboLoop: [1, 0.22], clunk: [2, 1.4], creakShort: [3, 0.8], creak: [2, 0.85],
  explosion: [3, 1.36], slam: [2, 1.3], mechDown: [3, 1.1], clang: [3, 1.7], crunch: [3, 1.5],
  treeFall: [3, 0.75], houseFall: [2, 1], carCrush: [3, 0.9], splash: [2, 1.3],
  thunder: [2, 2.1], reactorStart: [1, 0.35], sonar: [1, 1], rainLoop: [1, 1], steamLoop: [1, 1], fanLoop: [1, 1], alarm: [1, 0.5]
};
function loadSounds() {
  SND = {};
  Object.keys(SOUND_FILES).forEach(function (key) {
    var files = [];
    for (var i = 1; i <= SOUND_FILES[key][0]; i++) files.push(fetch("assets/sounds/" + key + "_" + i + ".flac" + MODEL_VER)
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(function (data) { return AC.decodeAudioData(data); }));
    Promise.all(files).then(function (bufs) {
      bufs.forEach(function (b) { b.level = SOUND_FILES[key][1]; });
      SND[key] = bufs;
    }).catch(function (e) { sndErr = T.audio_zvuk_3 + key + ": " + (e && e.message || e); syncSndBtn(); });
  });
}
function syncSndBtn() {
  var b = document.getElementById("sndBtn"); if (!b) return;
  var running = AC && AC.state === "running";
  b.textContent = sndMuted ? T.audio_ticho : running ? T.audio_zvuk : T.audio_zvuk_2;
  b.className = "hudbtn" + (!sndMuted && AC && !running ? " snd-bad" : "");
  b.title = sndMuted ? T.audio_zvuk_je_vypnuty_klikni_pre_zapnutie_a_test
    : running ? T.audio_zvuk_bezi_klikni_pre_vypnutie
    : T.audio_zvuk_este_nebezi + (sndErr ? " (" + sndErr + ")" : "") +
      T.audio_klikni_rozbehne_sa_a_zapipa_na_test;
}
/* HUDBA: na úvodnej obrazovke hrá loading.mp3, v hangári hangar.mp3,
   v misii skladba z MISSIONS (music, inak patrol), tichšie, pod zvukmi boja.
   loop je presná dĺžka slučky v sekundách; mp3 má na oboch
   koncoch pol sekundy navyše (koniec slučky pred začiatkom a začiatok za
   koncom), aby na spoji nebola medzera. rise = ako rýchlo skladba nabehne.
   level = hlasitosť skladby v misii. Rozbalená má okolo 60 MB, preto sa
   po misii zahodí a nabudúce sa vezme z pamäte prehliadača. */
var MUSIC = {
  loading: { loop: 50, rise: 0.1, data: loadFile("assets/music/loading.mp3" + MODEL_VER) },
  hangar: { loop: 3275851 / 48000, rise: 0.7 },
  patrol: { loop: 7759811 / 48000, rise: 1.5, level: 0.23 },
  combat: { loop: 7295982 / 48000, rise: 1.5, level: 0.23 },
  dubai: { loop: 7603200 / 48000, rise: 1.5, level: 0.23 }
};
var MUSIC_GAIN = 0.12, musicOn = true, music = { now: null, src: null, g: null };
MUSIC.loading.data.catch(function () {}); /* chybu ohlási syncMusic */
function syncMusic() {
  var on = musicOn && !sndMuted, fight = document.getElementById("menu").classList.contains("hidden");
  document.querySelectorAll(".musicBtn").forEach(function (b) {
    b.classList.toggle("rtx-on", on); b.setAttribute("aria-pressed", on);
  });
  var name = !on || document.hidden ? null : fight ? MISSIONS[selMission].music || "patrol" : loading.over ? "hangar" : "loading";
  if (!AC || AC.state !== "running" || name === music.now) return;
  var m = MUSIC[name];
  if (m && !m.buf) { /* predošlá skladba hrá, kým sa táto nestiahne */
    if (m.wait) return;
    m.wait = true;
    (m.data || fetch("assets/music/" + name + ".mp3" + MODEL_VER).then(function (r) { if (!r.ok) throw new Error(r.status); return r; }))
      .then(function (r) { return r.arrayBuffer(); })
      .then(function (data) { return AC.decodeAudioData(data); })
      .then(function (buf) { m.wait = false; m.buf = buf; syncMusic(); })
      .catch(function (e) { m.wait = false; sndErr = T.audio_zvuk_3 + name + ".mp3: " + (e && e.message || e); });
    return;
  }
  var t = AC.currentTime;
  if (music.src) {
    music.g.gain.cancelScheduledValues(t);
    music.g.gain.setTargetAtTime(0, t, 0.4);
    music.src.stop(t + 2.5); music.src = null;
  }
  music.now = name;
  Object.keys(MUSIC).forEach(function (k) { if (k !== name && MUSIC[k].level) MUSIC[k].buf = null; });
  if (!m) return;
  var src = music.src = AC.createBufferSource();
  src.buffer = m.buf; src.loop = true; src.loopStart = 0.25; src.loopEnd = 0.25 + m.loop;
  music.g = AC.createGain(); music.g.gain.value = 0; music.g.gain.setTargetAtTime(m.level || MUSIC_GAIN, t, m.rise);
  src.connect(music.g); music.g.connect(masterGain);
  src.start(0, 0.5);
}
document.addEventListener("visibilitychange", syncMusic);
function audio() {
  if (!AC) {
    try {
      try { AC = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" }); }
      catch (e0) { AC = new (window.AudioContext || window.webkitAudioContext)(); }
      /* master reťazec: saturácia + kompresia + limiter */
      var limiter = AC.createDynamicsCompressor();
      limiter.threshold.value = -2.5; limiter.knee.value = 0;
      limiter.ratio.value = 20; limiter.attack.value = 0.001;
      limiter.release.value = 0.12;
      limiter.connect(AC.destination);
      var comp = AC.createDynamicsCompressor();
      comp.threshold.value = -13; comp.knee.value = 18; comp.ratio.value = 3;
      comp.attack.value = 0.004; comp.release.value = 0.22;
      comp.connect(limiter);
      var shaper = AC.createWaveShaper();
      var curve = new Float32Array(1024);
      for (var i = 0; i < 1024; i++) {
        var x = i / 511.5 - 1;
        curve[i] = Math.tanh(1.6 * x) / Math.tanh(1.6);
      }
      shaper.curve = curve; shaper.oversample = "2x";
      shaper.connect(comp);
      var shelf = AC.createBiquadFilter();
      shelf.type = "lowshelf"; shelf.frequency.value = 85; shelf.gain.value = 2.5;
      /* prítomnosť pre malé reproduktory: basy telefón neprehrá,
         stredy a výšky áno — bez nich znel zvuk ticho, aj keď nebol */
      var pres = AC.createBiquadFilter();
      pres.type = "highshelf"; pres.frequency.value = 3200; pres.gain.value = 3.5;
      shelf.connect(pres); pres.connect(shaper);
      var hp = AC.createBiquadFilter();
      hp.type = "highpass"; hp.frequency.value = 16; hp.Q.value = 0.5;
      hp.connect(shelf);
      masterGain = AC.createGain(); masterGain.gain.value = sndMuted ? 0 : 1.12;
      muffler = AC.createBiquadFilter(); /* pod vodou tlmí všetko (deep.js) */
      muffler.type = "lowpass"; muffler.frequency.value = AC.sampleRate / 2;
      masterGain.connect(muffler); muffler.connect(hp);
      muffleSound(deep.on);
      sfxBus = AC.createGain(); sfxBus.gain.value = 1;
      sfxBus.connect(masterGain);
      hitBus = AC.createGain(); hitBus.connect(masterGain); /* zásahy do hráča, duck() ich nestíši */
      /* konvolučný reverb: generovaná impulzná odozva krajiny.
         Ak na zariadení zlyhá, wet sendy idú do prázdna a suchý
         zvuk hrá ďalej — reverb nesmie zabiť všetko audio. */
      verbIn = AC.createGain(); verbIn.gain.value = 1;
      try {
        var verb = AC.createConvolver();
        verb.buffer = makeIR(3.0);
        var verbRet = AC.createGain(); verbRet.gain.value = 0.55;
        verb.connect(verbRet); verbRet.connect(masterGain);
        verbIn.connect(verb);
      } catch (e1) { sndErr = T.audio_reverb + (e1 && e1.message || e1); }
      loading.done.then(loadSounds); /* modely majú na sieti prednosť */
      syncMusic();
      if (AC.addEventListener) AC.addEventListener("statechange", function () { syncSndBtn(); syncMusic(); });
    } catch (e) {
      /* kontext alebo master reťazec nešiel vytvoriť: nechaj AC null,
         ďalšie gesto to skúsi znova, a dôvod ukáž na tlačidle ZVUK */
      sndErr = String(e && e.message || e);
      AC = null; masterGain = null; sfxBus = null; hitBus = null; verbIn = null; SND = {};
      syncSndBtn();
      return null;
    }
  }
  if (AC && AC.state !== "running") {
    var pr = AC.resume();
    if (pr && pr.catch) pr.catch(function () {});
  }
  if (masterGain && !sndMuted && masterGain.gain.value === 0)
    masterGain.gain.value = 1.12;
  return AC;
}
/* Webview vie AudioContext nechať visieť v stave suspended aj po
   kliknutí, ktoré ho vytvorilo — potom je ticho, hoci zvuky bežia.
   Každé gesto používateľa ho preto skúsi znova rozbehnúť; ak kontext
   ešte neexistuje (alebo jeho vytvorenie predtým zlyhalo), gesto ho
   vytvorí rovno v sebe — to je najspoľahlivejší unlock, aký web má.
   K tomu tichý 1-vzorkový buffer, klasický trik na odomknutie
   niektorých mobilných webview. */
["pointerdown", "touchstart", "keydown"].forEach(function (ev) {
  addEventListener(ev, function () {
    if (!AC) { audio(); syncSndBtn(); return; }
    if (AC.state !== "running") {
      var pr = AC.resume();
      if (pr && pr.catch) pr.catch(function () {});
      try {
        var ub = AC.createBuffer(1, 1, AC.sampleRate);
        var us = AC.createBufferSource();
        us.buffer = ub; us.connect(AC.destination); us.start(0);
      } catch (e) {}
      setTimeout(syncSndBtn, 250);
    }
  }, { capture: true, passive: true });
});
/* Impulzná odozva: exponenciálne doznievajúci šum, postupne stmavovaný.
   Musí mať frekvenciu prehrávača: inú ConvolverNode odmietne a hra
   ostane bez ozveny. */
function makeIR(dur) {
  var rate = AC.sampleRate, len = Math.floor(rate * dur);
  var buf = AC.createBuffer(2, len, rate);
  for (var ch = 0; ch < 2; ch++) {
    var d = buf.getChannelData(ch);
    var lp = 0, lp2 = 0;
    for (var i = 0; i < len; i++) {
      var t = i / rate;
      var a = 1 - Math.pow(1 - 0.55 / (1 + t * 9), 48000 / rate); /* stmavovanie v čase, rovnaké pri každej frekvencii */
      var w = Math.random() * 2 - 1;
      lp += a * (w - lp);
      lp2 += a * (lp - lp2);
      d[i] = lp2 * Math.exp(-t * 1.9) * 2.4;
    }
    /* ŽIADNE diskrétne odrazy: oneskorené kópie začiatku (0,11–0,47 s)
       zneli po každom výstrele ako klopkanie kladivkom o drevo, aj keď
       mech stál — stíchlo to až keď dostrieľal. Len difúzny dozvuk. */
  }
  return buf;
}
/* Priestorový zvuk od kamery. KRYT TLMÍ ZVUK: budova alebo hrebeň
   medzi tvojím mechom a zdrojom zvuk výrazne stíši a stemní (len
   basy cez kryt prejdú), hustý les tlmí miernejšie. occl = násobiteľ
   hlasitosti pre volajúcich, ktorí si gain počítajú sami (paľba
   zbraní); ostatným je už započítaný v gain/dark/wet. */
function spatial(pos) {
  if (!pos || typeof camera === "undefined")
    return { gain: 1, pan: 0, dark: 14000, wet: 0.16, dist: 0, occl: 1 };
  var dx = pos.x - camera.position.x, dy = pos.y - camera.position.y,
      dz = pos.z - camera.position.z;
  var dist = Math.hypot(dx, dy, dz) || 0.001;
  var fwd = camera.getDirection(B.Vector3.Forward());
  var right = B.Vector3.Cross(B.Vector3.Up(), fwd).normalize();
  var pan = (dx * right.x + dy * right.y + dz * right.z) / dist;
  var occl = 1, darkCap = 16000;
  if (typeof G !== "undefined" && G && G.destructibles
      && Math.hypot(pos.x - G.px, pos.z - G.pz) > 9) {
    if (segmentBuilding(G.px, G.pz, pos.x, pos.z)
        || segmentTerrain(G.px, G.pz, pos.x, pos.z)) {
      occl = 0.32; darkCap = 850;
    } else if (treeCoverWeight(G.px, G.pz, pos.x, pos.z) >= 3) {
      occl = 0.62; darkCap = 2600;
    }
  }
  return {
    gain: Math.pow(22 / (22 + dist), 1.1) * occl,
    pan: pan,
    dark: Math.min(darkCap,
      Math.max(450, Math.min(16000, 16000 * Math.exp(-dist / 55)))),
    wet: Math.min(0.8, 0.14 + dist / 130 + (occl < 1 ? 0.18 : 0)),
    dist: dist,
    occl: occl
  };
}
/* Strana zvuku ako v hlave: bližšie ucho počuje výrazne viac a o zlomok
   milisekundy skôr. pan -1 vľavo, 1 vpravo. */
function toSide(node, pan) {
  var k = Math.min(1, Math.abs(pan)), far = pan > 0 ? 0 : 1;
  var p = AC.createStereoPanner(), ears = AC.createChannelSplitter(2),
      out = AC.createChannelMerger(2), late = AC.createDelay(0.01);
  p.pan.value = Math.sign(pan) * 0.88 * Math.pow(k, 0.7);
  late.delayTime.value = 0.00065 * k;
  node.connect(p); p.connect(ears);
  ears.connect(late, far); late.connect(out, 0, far);
  ears.connect(out, 1 - far, 1 - far);
  return out;
}
/* zásah do hráča na okamih stíši ostatné zvuky, aby v nich nezanikol */
function duck(k) {
  var g = sfxBus.gain, t = AC.currentTime;
  g.cancelScheduledValues(t);
  g.setTargetAtTime(k, t, 0.012);
  g.setTargetAtTime(1, t + 0.14, 0.18);
}
/* Dávka má pravidelný rytmus: výstrel padne vždy až na snímku, takže by
   rozostupy skákali o celú snímku. Zvuk sa oneskorí najviac o 70 ms
   a drží priemerný rozostup dávky. */
var fireBeat = {};
function steadyAt(slot, cd) {
  var now = AC.currentTime, b = fireBeat[slot], lag = 0.035, at = now + lag;
  if (b && now - b.now < b.gap * 1.8) {
    b.gap += (now - b.now - b.gap) * 0.12;
    var next = b.at + b.gap;
    at = clamp(next + (at - next) * 0.1, now, now + 2 * lag);
  } else b = fireBeat[slot] = { gap: cd };
  b.now = now; b.at = at;
  return at - now;
}
/* prehratie bufferu: gain → stmavenie → panoráma → bus + reverb send */
function playBuf(buf, o) {
  if (!buf) return;
  o = o || {};
  var src = AC.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = o.rate || 1;
  var g = AC.createGain();
  g.gain.value = (o.gain != null ? o.gain : 1) * buf.level;
  var f = AC.createBiquadFilter();
  f.type = "lowpass"; f.Q.value = 0.4;
  f.frequency.value = o.dark || 16000;
  src.connect(g); g.connect(f);
  var tail = f;
  if (o.pan && AC.createStereoPanner) tail = toSide(f, o.pan);
  tail.connect(o.bus || sfxBus);
  if (o.wet) {
    var send = AC.createGain(); send.gain.value = o.wet;
    tail.connect(send); send.connect(verbIn);
  }
  src.start(AC.currentTime + (o.at || 0));
}
function pick(arr) { return arr ? arr[Math.floor(Math.random() * arr.length)] : null; }
function jit(amt) { return 1 + (Math.random() * 2 - 1) * amt; }

/* zvuk vlastného stroja, bez smeru */
function sndOwn(key, gain) {
  if (audio()) playBuf(pick(SND[key]), { gain: gain, dark: 12000, rate: jit(0.04) });
}
function sndLampBreak(pos) {
  if (!audio()) return;
  var sp = spatial(pos);
  playBuf(pick(SND.hitCockpit), { gain: 0.3 * sp.gain, pan: sp.pan, dark: sp.dark, wet: sp.wet, rate: 1.5 * jit(0.05) });
}
/* Každá zbraň má vlastný zvuk a level (Mk I/II/III = 0/1/2) ho
   mierne modifikuje: energetické zbrane s vyšším levelom ostrejšie
   a vyššie (laser) resp. hlbšie a ťažšie (PPC), balistika a rakety
   hlbšie a silnejšie, guľomet rýchlejšie. */
function weaponLevelParams(type, level) {
  level = clamp(level || 0, 0, 2);
  var table = {
    laser: { rate: [1, 1.07, 1.15], gain: [1, 1.09, 1.18], dark: [1, 1.12, 1.25] },
    ppc:   { rate: [1, 0.94, 0.88], gain: [1, 1.13, 1.27], dark: [1, 1.05, 1.1] },
    ac10:  { rate: [1, 0.95, 0.9],  gain: [1, 1.12, 1.25], dark: [1, 1.04, 1.08] },
    mg:    { rate: [1, 1.05, 1.11], gain: [1, 1.1, 1.2],   dark: [1, 1.08, 1.16] },
    srm:   { rate: [1, 0.95, 0.9],  gain: [1, 1.12, 1.24], dark: [1, 1.04, 1.08] },
    lrm:   { rate: [1, 0.94, 0.88], gain: [1, 1.13, 1.26], dark: [1, 1.05, 1.1] }
  };
  var t = table[type] || table.ac10;
  return { level: level, rate: t.rate[level], gain: t.gain[level], dark: t.dark[level] };
}
/* Každá zbraň sa počuje z inej vzdialenosti a inak znie, keď je
   tvoja, než keď strieľa niekto iný. hear = dosah počuteľnosti cudzej
   paľby v metroch (za ním ticho, nie len tichšie): laser je takmer
   nehlučný — cudzí laser počuješ len zblízka, guľomet praská na
   strednú vzdialenosť, AC/10 duní ďaleko, PPC najďalej ako hrom.
   ref = vzdialenosť, na ktorej hlasitosť klesne na polovicu-ish;
   veľké zbrane nesú ďalej, lebo ich basy vzduch tak rýchlo nezje.
   darkDist/darkFloor = ako rýchlo zvuk s diaľkou stmavne. */
var WEAPON_SND = {
  laser: { hear: 85,  ref: 12, ownGain: 0.3,  farGain: 0.5,  darkDist: 42,  darkFloor: 1100 },
  mg:    { hear: 240, ref: 30, ownGain: 0.82, farGain: 0.88, darkDist: 95,  darkFloor: 1500 },
  srm:   { hear: 330, ref: 40, ownGain: 1.0,  farGain: 1.0,  darkDist: 85,  darkFloor: 750 },
  ac10:  { hear: 520, ref: 56, ownGain: 1.16, farGain: 1.12, darkDist: 160, darkFloor: 520 },
  lrm:   { hear: 560, ref: 60, ownGain: 1.05, farGain: 1.06, darkDist: 115, darkFloor: 560 },
  ppc:   { hear: 640, ref: 70, ownGain: 1.2,  farGain: 1.26, darkDist: 190, darkFloor: 470 }
};
function weaponSndProfile(type) {
  if (type === "ac") type = "ac10";
  return WEAPON_SND[type] || WEAPON_SND.ac10;
}
/* hlasitosť cudzej paľby na vzdialenosti dist: 0 za dosahom počuteľnosti */
function weaponFireGain(type, dist) {
  var p = weaponSndProfile(type);
  if (dist >= p.hear) return 0;
  var fade = 1 - dist / p.hear;
  fade = fade * fade * (3 - 2 * fade);
  return p.farGain * Math.pow(p.ref / (p.ref + dist), 0.92) * fade;
}
var weaponVoiceT = [];
/* streľba podľa typu zbrane a levelu; pos=null znamená vlastná zbraň.
   Vlastná zbraň znie zblízka a sucho, s panorámou podľa strany mountu
   a dunením cez trup (AC/PPC/rakety); cudzia priestorovo, tmavšie
   a s dozvukom krajiny podľa vzdialenosti. opts: {pan, gainMul}. */
function sndWeapon(type, pos, level, opts) {
  if (!audio()) return;
  if (type === "ac") type = "ac10";
  opts = opts || {};
  var prof = weaponSndProfile(type);
  var lp = weaponLevelParams(type, level);
  var own = !pos;
  var sp = own ? { gain: 1, pan: opts.pan || 0, dist: 0 } : spatial(pos);
  var gain, dark, wet, rate;
  if (own) {
    gain = prof.ownGain;
    dark = 15000;
    wet = type === "ppc" ? 0.16 : type === "laser" || type === "mg" ? 0.05 : 0.1;
    rate = 1;
  } else {
    gain = weaponFireGain(type, sp.dist) * (sp.occl || 1);
    if (gain < 0.006) return; /* za dosahom počuteľnosti tejto zbrane je ticho */
    /* poistka proti zahlteniu: cudzia paľba viacerých mechov naraz
       nesmie zabiť mix — vlastná zbraň hrá vždy */
    var nowV = AC.currentTime;
    weaponVoiceT = weaponVoiceT.filter(function (t) { return nowV - t < 0.12; });
    if (weaponVoiceT.length > 16) return;
    weaponVoiceT.push(nowV);
    var dk = sp.dist / prof.hear;
    dark = clamp(16000 * Math.exp(-sp.dist / prof.darkDist), prof.darkFloor, 16000);
    /* kryt medzi vami paľbu stemní ako ostatné zvuky (spatial occl) */
    if (sp.occl <= 0.32) dark = Math.min(dark, 850);
    else if (sp.occl < 1) dark = Math.min(dark, 2600);
    wet = Math.min(0.8, 0.1 + 0.55 * dk + (type === "ppc" ? 0.1 : 0)
      + (sp.occl < 1 ? 0.15 : 0));
    rate = (1 - 0.09 * dk) * (type === "mg" ? 0.98 : 1);
  }
  gain *= lp.gain * (opts.gainMul || 1);
  rate *= lp.rate * jit(type === "mg" ? 0.05 : 0.025);
  dark = Math.min(16000, dark * lp.dark);
  playBuf(pick(SND[type === "ac10" ? "ac" : type]), { gain: gain, pan: sp.pan, dark: dark, wet: wet, rate: rate,
    at: own && opts.slot != null ? steadyAt(opts.slot, WEAPONS[type].cd) : 0 });
  if (own) {
    /* vlastný laser: len tichý výboj kondenzátora nad syčaním */
    if (type === "laser") tone(920, 0.16, "sine", 0.02, 460);
    /* ťažká vlastná zbraň kopne do trupu — dunenie cítiš cez pancier */
    else if (type !== "mg") tone(76, 0.2, "sine", { ppc: 0.34, ac10: 0.2, srm: 0.2, lrm: 0.2 }[type] * (1 + 0.3 * lp.level), 34);
  }
}
/* ZNIČENIE POČUŤ PODĽA VEĽKOSTI A VZDIALENOSTI.
   size = tonážny ekvivalent: strom ~9, sud ~20, vozidlo ~38,
   mech 20–85 t, budova podľa objemu 30–105. Väčšia vec = silnejší,
   hlbší (nižší playbackRate) a ďalej počuteľný výbuch; za dosahom
   je ticho, nie len tichšie. Zvuk navyše dorazí oneskorene podľa
   vzdialenosti (rýchlosť zvuku), takže ďaleký výbuch vidíš skôr,
   než ho počuješ. */
function boomParams(pos, size) {
  size = clamp(size || 24, 4, 120);
  var sp = spatial(pos);
  var dist = pos ? sp.dist : 0;
  var range = 105 + size * 2.3;
  if (dist >= range) return null;
  var att = 1 - dist / range;
  att = att * att * (3 - 2 * att);
  var gain = sp.gain * att * (0.5 + size / 75);
  if (gain < 0.008) return null;
  return { gain: gain, pan: sp.pan, dist: dist, range: range,
    dark: Math.min(sp.dark, 14000 - size * 60),
    wet: Math.min(0.85, sp.wet + 0.1 + size / 300),
    rate: clamp(1.1 - size / 400, 0.82, 1.1),
    at: dist / 343 };
}
var lastBoomSnd = 0;
function sndExplosion(pos, size) {
  if (!audio()) return;
  var now = AC.currentTime;
  /* veľké zničenie nesmie zhltnúť škrcenie malých výbuchov */
  if ((size || 24) < 35 && now - lastBoomSnd < 0.07) return;
  lastBoomSnd = now;
  var bp = boomParams(pos, size);
  if (!bp) return;
  playBuf(pick(SND.explosion), { gain: bp.gain, pan: bp.pan,
    dark: bp.dark, wet: bp.wet, rate: bp.rate * jit(0.03), at: bp.at });
}
/* zásah do panciera; škrcené, aby guľomet neznel ako zvonkohra.
   hear = dosah počuteľnosti zbrane, ktorá zásah spôsobila: za ním
   je ticho aj pre pancierovú vrstvu (laserový zásah na 600 m
   nepočuť). Bez hear platí všeobecný strop pre cudzie zásahy. */
var lastArmorSnd = 0;
function sndArmorHit(pos, heavy, hear) {
  if (!audio()) return;
  var sp = spatial(pos);
  if (pos && sp.dist >= (hear || 380)) return;
  var now = AC.currentTime;
  if (now - lastArmorSnd < 0.09) return;
  lastArmorSnd = now;
  playBuf(pick(heavy ? SND.armorHeavy : SND.armor),
    { gain: (heavy ? 0.6 : 0.38) * sp.gain, pan: sp.pan,
      dark: pos ? sp.dark : 14000, wet: sp.wet, rate: jit(0.05) });
}
/* Zásah do teba znie podľa zbrane aj levelu útočníka a podľa bodu
   dopadu: kokpit, chrbát, zbraň, noha alebo trup majú vlastnú vrstvu
   nad zvukom zbrane, a zásah s extra poškodením (chrbát, kokpit,
   zničená/poškodená zbraň, zaseknutý pás, odstrelená časť) pridá
   ťažké drvenie navyše. Strana zvuku hovorí, odkiaľ zásah prišiel (podľa
   pohľadu od mecha, nie od kamery za ním: tá by stranu zrazila k stredu);
   zasiahnutá časť posúva len svoju vrstvu.
   Hlasitosť nezávisí od vzdialenosti strelca — energia dopadla na
   tvoj pancier. opts: {zone, extra, side, heavy} alebo staré heavy. */
var lastHitSnd = 0;
function sndHitByWeapon(type, level, fromX, fromZ, opts) {
  if (!audio()) return;
  if (type === "ac") type = "ac10";
  if (type === "missile") type = "lrm";
  var o = (opts && typeof opts === "object") ? opts : { heavy: !!opts };
  var pan = 0;
  if (fromX != null) {
    var right = camera.getDirection(B.Vector3.Right()), dx = fromX - G.px, dz = fromZ - G.pz;
    pan = (dx * right.x + dz * right.z) / (Math.hypot(dx, dz) * Math.hypot(right.x, right.z) || 1);
  }
  if (type === "explosion" || type === "barrel") {
    duck(0.6);
    playBuf(pick(SND.explosion), { gain: 0.45, pan: pan, dark: 12000, wet: 0.3, rate: 1.06 * jit(0.03), bus: hitBus });
    playBuf(pick(SND.armorHeavy), { gain: 0.6, pan: pan, dark: 14000, wet: 0.16, rate: jit(0.05), bus: hitBus });
    if (o.extra || o.zone === "back" || o.zone === "cockpit")
      playBuf(pick(SND.hitExtra), { gain: 0.85, pan: pan, dark: 12000, wet: 0.14, rate: jit(0.03), bus: hitBus });
    return;
  }
  var keys = { laser: "hitLaser", ac10: "hitAc", mg: "hitMg",
    ppc: "hitPpc", srm: "hitSrm", lrm: "hitLrm", ram: "slam" };
  var key = keys[type];
  if (!key) { sndArmorHit(null, o.heavy); return; }
  var now = AC.currentTime;
  var minGap = type === "mg" ? 0.045 : 0.06;
  if (now - lastHitSnd < (o.extra ? Math.min(minGap, 0.03) : minGap)) return;
  lastHitSnd = now;
  var lp = weaponLevelParams(type, level);
  var zonePan = pan * 0.7 + (o.zone !== "weapon" && o.zone !== "leg" ? 0
    : o.side === "ra" || o.side === "rl" ? 0.3 : o.side === "la" || o.side === "ll" ? -0.3 : 0);
  var base = { laser: 0.85, ac10: 0.95, mg: 0.55, ppc: 1.25, srm: 1.05, lrm: 1.2, ram: 1.15 }[type];
  playBuf(pick(SND[key]), {
    gain: base * (1 + lp.level * 0.16) * (o.heavy ? 1.15 : 1),
    pan: pan, dark: o.zone === "back" ? 9500 : 14000,
    wet: 0.12 + lp.level * 0.03, rate: lp.rate * jit(0.03), bus: hitBus });
  duck(1 - 0.4 * Math.min(1, base));
  var zoneKey = { cockpit: "hitCockpit", back: "hitBack",
    weapon: "hitWeaponSide", leg: "hitLeg" }[o.zone];
  if (zoneKey) {
    var zg = { cockpit: 0.8, back: 0.9, weapon: 0.62, leg: 0.68 }[o.zone];
    playBuf(pick(SND[zoneKey]), { gain: zg * (o.heavy ? 1.12 : 1),
      pan: zonePan, dark: o.zone === "cockpit" ? 14000 : 12000,
      wet: 0.1, rate: jit(0.04), bus: hitBus });
  }
  if (o.extra)
    playBuf(pick(SND.hitExtra), { gain: 0.82, pan: pan * 0.7,
      dark: 12000, wet: 0.16, rate: jit(0.03), bus: hitBus });
}
/* Dopad cudzej paľby blízko teba — nie zásah, ale zem/budova vedľa
   teba: laser len zasyčí, guľomet praskne do hliny, AC/PPC/rakety
   zadunia. Čím bližšie dopad, tým hlasnejšie. */
var lastNearSnd = 0;
function sndNearImpact(pos, type) {
  if (!audio() || !pos || typeof G === "undefined" || !G) return;
  if (type === "ac") type = "ac10";
  if (type === "missile") type = "lrm";
  var d = Math.hypot(pos.x - G.px, pos.z - G.pz);
  if (d > 26 || d < 3.6) return; /* priamy zásah rieši sndHitByWeapon */
  var now = AC.currentTime;
  if (now - lastNearSnd < 0.08) return;
  lastNearSnd = now;
  var k = 1 - d / 26;
  var prof = { laser: [0.16, 1.5, 12000], mg: [0.34, 1.25, 12000],
    srm: [0.85, 1, 10000], lrm: [0.95, 0.95, 9500],
    ac10: [0.8, 1, 10000], ppc: [1.0, 0.92, 9000] }[type] || [0.7, 1, 10000];
  var sp = spatial(pos);
  playBuf(pick(SND.hitNear),
    { gain: prof[0] * (0.25 + 0.75 * k * k) * (sp.occl || 1),
      pan: sp.pan, dark: sp.occl < 1 ? Math.min(prof[2], sp.dark) : prof[2],
      wet: 0.16 + (sp.occl < 1 ? 0.15 : 0), rate: prof[1] * jit(0.05) });
}
/* Tvoj zásah do nepriateľa: pancier + vrstva podľa zóny (hlava jasne,
   chrbát hlboko, zbraň kovovo, nohy tupo), hlasitosť podľa vzdialenosti
   a dosahu počuteľnosti zbrane — laserový zásah z diaľky nepočuť. */
var lastEnemyImpactSnd = 0;
function sndEnemyImpact(pos, type, zone, rear, fin, side) {
  if (!audio() || !pos) return;
  if (type === "ac") type = "ac10";
  if (type === "missile") type = "lrm";
  /* dosah počuteľnosti platí pre celý zásah vrátane pancierovej
     vrstvy — tá ho predtým obchádzala a laserový zásah bolo
     počuť aj na 600 m */
  var sp = spatial(pos);
  var hear = type && WEAPON_SND[type] ? WEAPON_SND[type].hear : 330;
  if (sp.dist >= hear) return;
  sndArmorHit(pos, zone === "head" || rear || fin >= 25, hear);
  var now = AC.currentTime;
  if (now - lastEnemyImpactSnd < 0.08) return;
  lastEnemyImpactSnd = now;
  var zoneKey = rear ? "hitBack" : zone === "head" ? "hitCockpit"
    : zone === "legs" ? "hitLeg" : side ? "hitWeaponSide" : null;
  if (!zoneKey) return;
  var fade = 1 - sp.dist / hear;
  playBuf(pick(SND[zoneKey]), {
    gain: 0.55 * sp.gain * (0.3 + 0.7 * fade) * (rear || zone === "head" ? 1.25 : 1),
    pan: sp.pan, dark: Math.min(sp.dark, zone === "head" ? 14000 : 11000),
    wet: sp.wet, rate: jit(0.04) });
}
/* Nabíjanie raketového podu. Vlastný pod: panoráma podľa strany
   mountu, mechanika + potvrdenie pripravenosti. Cudzí pod: len keď
   je dosť blízko, priestorovo a ticho — počuješ, že sa chystá ďalšia
   salva. ready=true znamená pod je nabitý. */
function sndRocketReload(type, pos, pan, ready) {
  if (!audio()) return;
  var long = type === "lrm";
  var buf = pick(ready ? SND.rocketReady : SND.rocketLoad);
  if (pos) {
    var sp = spatial(pos);
    if (sp.dist > 170) return;
    playBuf(buf, { gain: (ready ? 0.3 : 0.42) * sp.gain * (1 - sp.dist / 220),
      pan: sp.pan, dark: Math.min(sp.dark, 9000), wet: sp.wet,
      rate: (long ? 0.95 : 1.05) * jit(0.03) });
  } else {
    playBuf(buf, { gain: ready ? 0.5 : 0.58, pan: pan || 0,
      dark: 12000, wet: 0.06, rate: (long ? 0.95 : 1.05) * jit(0.03) });
  }
}
/* Po vlastnej salve: pod sa nabíja počas cooldownu a na konci
   potvrdí pripravenosť. Keď medzitým vypneš mech, pod vybuchne,
   vyprázdni sa (posledná salva) alebo sa prehreješ, potvrdenie
   nepríde — zbraň pripravená nie je a prázdny pod nenabíja. */
function scheduleRocketSounds(idx, type, cd) {
  var gid = gameId, pan = slotSide(idx) === "ra" ? 0.34 : -0.34;
  setTimeout(function () {
    if (gid !== gameId || !G || !G.running || G.over || G.power !== "on") return;
    if (G.wInt[idx] <= 0 || (G.ammo && G.ammo[idx] != null && G.ammo[idx] <= 0)) return;
    sndRocketReload(type, null, pan, false);
  }, Math.max(180, cd * 420));
  setTimeout(function () {
    if (gid !== gameId || !G || !G.running || G.over || G.power !== "on") return;
    if (G.wInt[idx] <= 0 || G.overheated
        || (G.ammo && G.ammo[idx] != null && G.ammo[idx] <= 0)) return;
    sndRocketReload(type, null, pan, true);
  }, Math.max(300, cd * 1000 - 70));
}
/* Zameranie rakiet: zameriavač pípa len na VIDITEĽNÝ ZÍSKANÝ
   KONTAKT v celom dosahu funkčného podu (LRM 45–600 m, SRM
   18–200 m) a po chvíli potvrdí zameranie. Nie je to detektor:
   cez budovu, hrebeň ani hustý les nepípa, na vypnutého mecha bez
   identifikácie senzorom (pod 30 m, čupiaceho 22 m) nepípa, v tme na nesvietiaceho
   mimo senzorového kontaktu nepípa a na zem vedľa necha v rovnakej
   vzdialenosti tiež nie — zameriavač musí ležať priamo na tele
   mecha. Kontakt je buď senzor/tracking, alebo si ho zameriavač
   získa presným držaním na viditeľnom tele (cez deň, resp. na
   svietiaceho v noci) — inak by LRM za tracking dosahom
   (312–400 m) nikdy nezamerala, hoci dostrelí 600 m. Je to len
   zvuk zameriavača — rakety letia ďalej balisticky bez navádzania. */
function rocketLockEligible(pods, dist) {
  return pods.some(function (i) {
    var k = G.loadout[i];
    return dist >= (WEAPONS[k].minRange || 0) && dist <= weaponRange(k, G.mech.mounts[i]);
  });
}
function rocketLockContact(e, dist, aimD) {
  if (!e || e.dead || !G) return false;
  /* zameriavač priamo na tele, nie na zemi vedľa v rovnakej
     vzdialenosti: bod mieridla musí ležať v obryse mecha */
  var ap = aimPointVec();
  if (!ap) return false;
  var esc = e.esc || 1, base = footY(e);
  if (Math.hypot(ap.x - e.x, ap.z - e.z) > 2.35 * esc + 0.5) return false;
  if (ap.y < base - 0.6
      || ap.y > base + (e.fallen ? 3.4 : (e.barTop || 7.7)) + 0.7)
    return false;
  if (Math.abs(dist - aimD) > 10) return false;
  /* viditeľný: tvrdý kryt aj hustý les zameranie rušia */
  if (segmentBuilding(G.px, G.pz, e.x, e.z)
      || segmentTerrain(G.px, G.pz, e.x, e.z)) return false;
  if (treeCoverWeight(G.px, G.pz, e.x, e.z) >= 3) return false;
  var contact = sensorContact(e);
  if (e.powerState === "dark") return contact; /* len identifikovaný */
  if (contact) return true;
  /* vizuálne získanie mimo senzora: v tme len svietiaci cieľ,
     inak by pípanie v noci prezradilo neviditeľného nepriateľa */
  if (nightFactor() > 0.55 && !enemyLightsOn(e))
    return false;
  return true;
}
var rocketLock = { target: null, t: 0, locked: false, beepT: 0, tickT: 0 };
function updateRocketLock(dt, enemy, dist, aimD) {
  var ok = enemy && typeof G !== "undefined" && G && G.running && !G.over
    && G.power === "on" && rocketLockContact(enemy, dist, aimD)
    && rocketLockEligible(rocketPods(), dist);
  if (!ok) {
    rocketLock.target = null; rocketLock.t = 0; rocketLock.locked = false;
    return;
  }
  if (rocketLock.target !== enemy) {
    rocketLock.target = enemy; rocketLock.t = 0;
    rocketLock.locked = false; rocketLock.beepT = 0;
  }
  rocketLock.t += dt;
  if (!rocketLock.locked) {
    rocketLock.beepT -= dt;
    if (rocketLock.beepT <= 0) {
      var k = Math.min(1, rocketLock.t / 0.55);
      tone(1240 + 520 * k, 0.05, "sine", 0.032);
      rocketLock.beepT = 0.34 - 0.2 * k;
    }
    if (rocketLock.t >= 0.55) {
      rocketLock.locked = true; rocketLock.tickT = 1.6;
      tone(1560, 0.07, "sine", 0.05);
      setTimeout(function () { tone(2090, 0.09, "sine", 0.045); }, 75);
    }
  } else {
    rocketLock.tickT -= dt;
    if (rocketLock.tickT <= 0) {
      rocketLock.tickT = 1.6;
      tone(1560, 0.04, "sine", 0.016);
    }
  }
}
function sndClang(pos, scale) {
  if (!audio()) return;
  var sp = spatial(pos);
  playBuf(pick(SND.clang), { gain: 0.4 * (scale || 1) * sp.gain, pan: sp.pan,
    dark: sp.dark, wet: sp.wet + 0.05, rate: jit(0.06) });
}
/* skaza podľa veľkosti a vzdialenosti (boomParams); key zo SOUND_FILES */
function sndWreck(key, pos, size) {
  if (!audio()) return;
  var bp = boomParams(pos, size);
  if (bp) playBuf(pick(SND[key]), { gain: bp.gain, pan: bp.pan,
    dark: bp.dark, wet: bp.wet, rate: bp.rate * jit(0.04), at: bp.at });
}
function sndFallCreak(pos) {
  if (!audio()) return;
  var sp = spatial(pos);
  playBuf(pick(SND.creak), { gain: 0.8 * sp.gain, pan: sp.pan,
    dark: sp.dark, wet: sp.wet + 0.05, rate: jit(0.03) });
}
/* Kroky podľa mecha: každá váhová trieda má vlastné nahrávky, ťažší je
   hlasnejší. Beh (runAmt 0..1) je hlasnejší a rýchlejší dopad; kadenciu
   zrýchľuje samotná chôdza. Čupnutie kroky stlmí, poškodené nohy
   krívajú aj zvukom (striedanie silnejšej a slabšej nohy). */
function stepProfile(def, water) {
  var tons = (def && def.tons) || 55;
  return { bufs: SND[(water ? "stepWater" : "step") + (tons <= 25 ? 0 : tons <= 45 ? 1 : tons <= 70 ? 2 : 3)],
    gain: 0.2 + tons / 70, rate: 1.06 - tons / 1000, wet: 0.02 + tons / 400 };
}
/* kroky sa ozývajú len medzi domami, v lese a na poli nie */
function stepEcho(x, z) { return inCity(x, z, 12) ? 1 : 0; }
var stepPanSide = 1;
function sndStep(vol, inWater, runAmt) {
  if (!audio()) return;
  stepPanSide = -stepPanSide;
  var prof = stepProfile(playerDef, inWater);
  var run = clamp(runAmt || 0, 0, 1), echo = stepEcho(G.px, G.pz);
  var crouch = (typeof G !== "undefined" && G) ? (G.crouchAmt || 0) : 0;
  var limp = (typeof G !== "undefined" && G) ? (G.legWear || 0) : 0;
  var legMul = limp > 0.3 && stepPanSide < 0 ? 1 - 0.3 * limp : 1;
  var gain = prof.gain * (0.35 + 0.65 * Math.min(1, vol))
    * (1 + 0.42 * run) * (1 - 0.32 * crouch) * legMul;
  var rate = prof.rate * (0.88 + 0.12 * Math.min(1, vol))
    * (1 + 0.09 * run) * jit(0.03); /* pomalý krok = pomalší, hlbší dopad */
  playBuf(pick(prof.bufs), { gain: gain, pan: stepPanSide * 0.1, dark: 12000,
    wet: prof.wet * (1 - 0.3 * run) * echo, rate: rate });
}
/* Kroky nepriateľa: rovnaké profily, ale priestorovo — ťažký mech
   počuť dunieť oveľa ďalej než skauta, za dosahom ticho. */
function sndEnemyStep(e, speed) {
  if (!audio() || !e || !e.def) return;
  var prof = stepProfile(e.def, isWater(e.x, e.z));
  var pos = new B.Vector3(e.x, terrainH(e.x, e.z) + 1, e.z);
  var sp = spatial(pos);
  var range = 60 + (e.def.tons || 55) * 1.15;
  if (sp.dist >= range) return;
  var att = 1 - sp.dist / range;
  att = att * att * (3 - 2 * att);
  var vol = clamp(Math.abs(speed) / Math.max(1, e.def.speed * 0.25), 0, 1.5);
  var run = clamp((vol - 1) / 0.5, 0, 1);
  var gain = prof.gain * 0.85 * sp.gain * att
    * (0.45 + 0.55 * Math.min(1, vol)) * (1 + 0.35 * run);
  if (gain < 0.018) return;
  e.stepSide = -(e.stepSide || 1);
  playBuf(pick(prof.bufs), { gain: gain, pan: sp.pan, dark: Math.min(sp.dark, 12000),
    wet: Math.min(0.7, sp.wet + prof.wet * 0.5) * stepEcho(e.x, e.z),
    rate: prof.rate * (0.88 + 0.12 * Math.min(1, vol)) * (1 + 0.08 * run) * jit(0.03) });
}
/* ---------- servá veže ----------
   Motor hrá presne vtedy, keď sa veža hýbe: naskočí s prvým pohybom
   a stíchne hneď po ňom. Sú to dve vrstvy tej istej slučky: hlboké
   vrčanie znie pri každom pohybe a k nemu sa s rýchlosťou plynule
   pridáva vyššie kvílenie rýchleho chodu. Ťažší mech = nižší tón.
   K tomu občasné škrípanie pri rýchlom otáčaní a tupé klepnutie
   pri zmene smeru. */
var servoPrevYaw = 0, servoPrevPitch = 0, servoPrevZoom = 0;
var servoSpeed = 0;        /* rýchlosť otáčania v rad/s; vyhladená, lebo myš chodí po skokoch */
var servoStill = 1;        /* koľko sekúnd veža stojí */
var servoGame = 0;         /* v novej misii veža skočí do stredu, to nie je otáčanie */
var servoVelYaw = 0;       /* vyhladená uhlová rýchlosť (znamienko = smer) */
var servoCreakT = 0;
var SERVO_SLOW = 1.35, SERVO_FAST = 2.2; /* hlasitosť vrstiev */
function updateServo(dt) {
  if (!AC) return;
  if (!SND.servoLoop || !SND.idleLoop || !SND.turboLoop) { /* slučky sa ešte sťahujú */
    servoPrevYaw = servoYawNow(); servoPrevPitch = servoPitchNow();
    return;
  }
  if (!servoNodes) {
    servoNodes = { slow: loopLayer("servoLoop", "lowpass", 700, 0.6), fast: loopLayer("servoLoop", "bandpass", 1900, 0.7),
      idle: loopLayer("idleLoop", "lowpass", 165, 0.5),
      turbo: loopLayer("turboLoop", "lowpass", 5000, 0.5), zoom: loopLayer("servoLoop", "bandpass", 2600, 0.8) };
    servoPrevYaw = servoYawNow(); servoPrevPitch = servoPitchNow();
  }
  dt = Math.max(0.001, Math.min(0.1, dt || 0.016));
  if (servoGame !== gameId) { servoGame = gameId; servoPrevYaw = servoYawNow(); servoPrevPitch = servoPitchNow(); }
  var dYaw = servoYawNow() - servoPrevYaw;
  var dPitch = servoPitchNow() - servoPrevPitch;
  servoPrevYaw = servoYawNow(); servoPrevPitch = servoPitchNow();
  var tons = (typeof playerDef !== "undefined" && playerDef) ? playerDef.tons : 55;
  var load = Math.max(0, Math.min(1, (tons - 20) / 65)); /* 0 scout .. 1 BattleMaster */
  var raw = servoRunning() ? Math.min(6, Math.hypot(dYaw, dPitch) / dt) : 0;
  servoSpeed += (raw - servoSpeed) * (1 - Math.exp(-dt / 0.05));
  servoStill = raw ? 0 : servoStill + dt;
  var t = AC.currentTime;
  /* pomalá myš posiela pohyb len v niektorých snímkach: krátka medzera ešte nie je zastavenie */
  var on = servoStill < 0.06 ? Math.min(1, servoSpeed / 0.08) : 0;
  var fast = Math.pow(clamp((servoSpeed - 0.2) / 1.8, 0, 1), 0.7);
  var vol = 0.045 + load * 0.03, tone0 = 0.86 - load * 0.16, tau = on ? 0.012 : 0.03;
  servoNodes.slow.g.gain.setTargetAtTime(SERVO_SLOW * vol * on, t, tau);
  servoNodes.fast.g.gain.setTargetAtTime(SERVO_FAST * vol * on * fast, t, 0.03);
  if (on) {
    servoNodes.slow.src.playbackRate.setTargetAtTime(tone0 * (0.8 + 0.3 * fast), t, 0.05);
    servoNodes.fast.src.playbackRate.setTargetAtTime(tone0 * (1.3 + 0.7 * fast), t, 0.05);
  }
  var k = Math.min(1, servoSpeed / 0.85);
  /* voľnobeh reaktora: nabehne po štarte, výška jemne s teplom */
  var idleOn = servoRunning() ? 1 : 0;
  servoNodes.idle.g.gain.setTargetAtTime(0.02 * idleOn, t, 0.6);
  servoNodes.idle.src.playbackRate.setTargetAtTime(
    1 + Math.min(0.12, ((typeof G !== "undefined" && G) ? G.heat : 0) * 0.0012), t, 0.4);
  /* turbo: turbína sa roztočí, len keď je mech so Shiftom naozaj rýchlejší než bez neho */
  var turbo = servoRunning() ? G.turbo : 0;
  servoNodes.turbo.g.gain.setTargetAtTime(turbo > 0.04 ? 0.4 + 0.6 * turbo : 0, t, turbo > 0.04 ? 0.12 : 0.22);
  servoNodes.turbo.src.playbackRate.setTargetAtTime((1.1 - load * 0.25) * (0.75 + 0.5 * turbo), t, 0.15);
  /* zoom: motorček optiky vrčí, kým sa priblíženie mení; dnu vyššie, von nižšie */
  var zoomNow = Math.log(zoomCur), zoomV = (zoomNow - servoPrevZoom) / dt, zoomK = servoRunning() ? Math.min(1, Math.abs(zoomV) / 4) : 0;
  servoPrevZoom = zoomNow;
  servoNodes.zoom.g.gain.setTargetAtTime(0.35 * zoomK, t, zoomK > 0.3 ? 0.012 : 0.07);
  if (zoomK > 0.05) servoNodes.zoom.src.playbackRate.setTargetAtTime(2.1 + (zoomV > 0 ? 0.6 : -0.3) * zoomK, t, 0.03);
  /* zmena smeru pod záťažou: vôľa v prevodoch klepne */
  var velYaw = dYaw / dt;
  if (servoVelYaw * velYaw < 0 && Math.abs(servoVelYaw) > 0.3 && k > 0.22)
    playBuf(pick(SND.clunk), { gain: 0.015 + 0.035 * k, dark: 3500,
      wet: 0.08, rate: (0.85 - load * 0.15) * jit(0.05) });
  servoVelYaw += (velYaw - servoVelYaw) * (1 - Math.exp(-dt / 0.09));
  /* pomalé škrípanie konštrukcie pri rýchlom otáčaní ťažkej veže */
  servoCreakT -= dt;
  if (k > 0.55 && servoCreakT <= 0 && Math.random() < dt * 0.5) {
    servoCreakT = 1.2 + Math.random() * 1.4;
    playBuf(pick(SND.creakShort), { gain: 0.045 * k * (0.6 + load * 0.7),
      pan: Math.random() * 0.5 - 0.25, dark: 6000, wet: 0.1,
      rate: (0.8 - load * 0.18) * jit(0.06) });
  }
}

/* --- napojenie serv na stav ostrej verzie --- */
function servoYawNow(){ return (typeof G!=="undefined"&&G)?G.torso:0; }
function servoPitchNow(){ return (typeof G!=="undefined"&&G)?G.pitch:0; }
function servoRunning(){ return typeof G!=="undefined"&&!!G&&G.running&&!G.paused&&!G.over&&G.power==="on"; }
function tone(f,d,type,g,slide){
  var ac=audio(); if(!ac)return;
  var o=ac.createOscillator(),gn=ac.createGain();
  o.type=type||"square"; o.frequency.setValueAtTime(f,ac.currentTime);
  if(slide)o.frequency.exponentialRampToValueAtTime(Math.max(20,slide),ac.currentTime+d);
  gn.gain.setValueAtTime(g||.06,ac.currentTime);
  gn.gain.exponentialRampToValueAtTime(.0001,ac.currentTime+d);
  o.connect(gn); gn.connect(sfxBus||ac.destination); o.start(); o.stop(ac.currentTime+d);
}
function sndClick(){tone(660,.05,"square",.055);}
function sndTick(g){tone(1900,.02,"square",g,700);} /* hangár: cvaknutie prepínača */
function sndBuy(){ /* hangár: zaplatené */
  tone(880,.07,"square",.05);
  setTimeout(function(){tone(1320,.18,"square",.05);},80);
}
function sndDenied(){ /* hangár: odmietnuté — dve hlboké zabzučania, druhé nižšie a dlhšie */
  tone(190,.16,"sawtooth",.13,175);
  setTimeout(function(){tone(130,.34,"sawtooth",.15,115);},150);
}
/* SONAR: na radare sa objavil nový nepriateľ. Znie zo strany, na ktorej je,
   a rovnako hlasno na každú vzdialenosť; zásah ho nestíši. Každý má vlastný
   ping: keď ich pribudne viac naraz, zaznejú po sebe, nech sa dajú spočítať. */
var SONAR_GAP = 0.4, sonarFree = 0;
function sndSonar(pos) {
  if (!audio()) return;
  var now = AC.currentTime, at = Math.max(now, sonarFree);
  sonarFree = at + SONAR_GAP;
  playBuf(pick(SND.sonar), { pan: spatial(pos).pan, bus: hitBus, at: at - now });
}
/* PASÍVNY RADAR PÍPA — ponorkový sonar / motion tracker z Votrelca:
   len keď si vypnutý a pasívny radar niečo zachytí. Čím bližší je
   najbližší kontakt, tým rýchlejšie a vyššie pípa; na okraji dosahu
   pomalé osamelé pípnutie, pod 30 m už skoro súvislé varovanie.
   Pípanie počuješ len ty v kokpite — von nič nevysielaš, signatúra
   zostáva nulová a nepriateľ ťa ďalej identifikuje až pod 30 m. */
function passivePingParams(d,range){
  var t=clamp(d/Math.max(1,range),0,1); /* 1 = okraj dosahu, 0 = pri tebe */
  return {interval:0.18+1.5*t*t, freq:1150+750*(1-t), gain:0.045+0.05*(1-t)};
}
var passivePingT=0, passivePingLast=-9;
function updatePassivePing(dt){
  if(!G||G.power!=="off"||G.over||sndMuted||!AC){ passivePingT=0; return; }
  var near=1e9;
  G.enemies.forEach(function(e){ if(sensorContact(e))near=Math.min(near,Math.hypot(e.x-G.px,e.z-G.pz)); });
  if(near>1e8){ passivePingT=0; return; }
  var prm=passivePingParams(near,playerPassive());
  passivePingT-=dt;
  if(passivePingT>prm.interval)passivePingT=prm.interval; /* blížiaci sa kontakt pípanie zrýchli hneď, nie až po ďalšom */
  if(passivePingT>0)return;
  if(G.elapsed-passivePingLast<0.16){ passivePingT=0.16-(G.elapsed-passivePingLast); return; } /* poistka proti blikaniu kontaktu na okraji dohľadu */
  passivePingLast=G.elapsed;
  passivePingT=prm.interval;
  tone(prm.freq,.09,"sine",prm.gain,prm.freq*0.92);
  tone(prm.freq*2,.05,"triangle",prm.gain*0.35);
}
/* TEPLO ZNIE ANALÓGOVO, rovnako pre každý stroj. Prvá tretina
   (0–33 %) ticho, potom plynule nabehne hučanie chladenia, od
   ~50 % sa primieša syčanie pary a od 85 % píska pretlak — všetko
   spojité vrstvy, ktoré sa prelievajú podľa teploty, žiadne
   digitálne pípanie ani skoky. Pri chladnutí (aj ventilovaní po
   vypnutí) vrstvy v opačnom poradí dohasínajú. Vrstvy musia byť
   výrazné aj na reproduktore telefónu a cez paľbu: preto okrem
   basového hučania a vysokého syčania hrá aj stredné pásmo
   (para/ventilátory okolo 1 kHz, to telefón prehrá najlepšie)
   a pískanie má harmonickú. Syčanie berie jasný šum — pôvodný
   zdroj bol lowpassovaný a vo výškach z neho skoro nič nezostalo,
   preto znelo prehrievanie nevýrazne aj po zosilnení. */
/* nekonečný šum: alpha blízko 0 = tmavý, blízko 1 = biely */
function noiseLoop(alpha, amp) {
  var len = Math.floor(AC.sampleRate * 4);
  var buf = AC.createBuffer(1, len, AC.sampleRate);
  var d = buf.getChannelData(0), lp = 0;
  for (var i = 0; i < len; i++) {
    var w = Math.random() * 2 - 1;
    lp += alpha * (w - lp);
    d[i] = lp * amp;
  }
  var fade = Math.floor(AC.sampleRate * 0.8);
  for (var j = 0; j < fade; j++) {
    var k = j / fade;
    d[j] = d[j] * k + d[len - fade + j] * (1 - k);
  }
  return buf;
}
function noiseLayer(buf, type, freq, q, rate) {
  var src = AC.createBufferSource();
  src.buffer = buf; src.loop = true;
  if (rate) src.playbackRate.value = rate;
  var f = AC.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  var g = AC.createGain(); g.gain.value = 0;
  src.connect(f); f.connect(g); g.connect(sfxBus);
  src.start();
  return { src: src, f: f, g: g };
}
/* nekonečná nahrávka; hlasitosť zo SOUND_FILES sa násobí až za g */
function loopLayer(key, type, freq, q) {
  var n = noiseLayer(SND[key][0], type, freq, q), level = AC.createGain();
  level.gain.value = SND[key][0].level;
  n.g.disconnect(); n.g.connect(level); level.connect(sfxBus);
  return n;
}
/* hrom: čím ďalej blesk udrel, tým neskôr, tichšie a temnejšie */
function sndThunder(pos) {
  if (!audio()) return;
  var sp = spatial(pos), far = clamp(sp.dist / 450, 0, 1);
  playBuf(pick(SND.thunder), { gain: 1.1 - 0.75 * far, pan: sp.pan * 0.7, dark: 9000 - 7800 * Math.sqrt(far),
    wet: 0.2 + 0.3 * far, rate: jit(0.12), at: sp.dist / 343 });
}
/* dážď podľa sily, v kokpite tlmený; šmyk hráčovho mecha je počuť */
var rainNodes = null;
function updateRainSound() {
  if (!AC || !SND.rainLoop || sndMuted) return;
  var on = typeof G !== "undefined" && G && G.running && !G.paused && !G.over;
  var rain = on && hazeNow().rain || 0;
  if (!rainNodes) {
    if (!rain) return;
    try {
      rainNodes = { fall: loopLayer("rainLoop", "lowpass", 12000, 0.4),
        skid: noiseLayer(noiseLoop(0.5, 1.5), "bandpass", 620, 0.7, 0.8) };
    } catch (e) { rainNodes = { dead: true }; }
  }
  if (rainNodes.dead) return;
  var t = AC.currentTime, inside = on && G.camMode === 2;
  rainNodes.fall.g.gain.setTargetAtTime((inside ? 0.19 : 0.25) * rain, t, 0.3);
  rainNodes.fall.f.frequency.setTargetAtTime(inside ? 1500 : 12000, t, 0.1);
  rainNodes.skid.g.gain.setTargetAtTime(
    on ? 0.3 * smooth01(((G.skid || 0) - 0.6) / 4) : 0, t, 0.08);
}
var heatNodes = null;
function smooth01(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
function updateHeatSound(dt) {
  if (!AC || !SND.fanLoop || !SND.steamLoop || sndMuted) return;
  if (!heatNodes) {
    try {
      var hum = loopLayer("fanLoop", "lowpass", 600, 0.6);
      var mid = loopLayer("fanLoop", "bandpass", 1050, 0.8);
      var hiss = loopLayer("steamLoop", "bandpass", 3600, 0.65);
      function whistleOsc(mult) {
        var osc = AC.createOscillator();
        osc.type = "sine"; osc.frequency.value = 950 * mult;
        var og = AC.createGain(); og.gain.value = 0;
        osc.connect(og); og.connect(sfxBus);
        osc.start();
        return { osc: osc, og: og, mult: mult };
      }
      heatNodes = { hum: hum, mid: mid, hiss: hiss,
        whistles: [whistleOsc(1), whistleOsc(2.01)] };
    } catch (e) { heatNodes = { dead: true }; return; }
  }
  if (heatNodes.dead) return;
  var inGame = (typeof G !== "undefined" && G && G.running && !G.paused && !G.over);
  var heat = inGame ? G.heat : 0;
  var humK = smooth01((heat - 33) / 27);          /* 33–60 % hučanie */
  var hissK = smooth01((heat - 50) / 32);         /* 50–82 % para */
  var whistleK = smooth01((heat - 85) / 15);      /* 85–100 % pískanie */
  /* prehriaty OFFLINE: pretlak píska, kým reaktor nevychladne — stav počuješ
     aj bez pozerania na pruh. S teplom slabne a potom ešte rovnomerne vyprchá;
     pískanie dohasne prvé, lebo znamená vypnuté zbrane. */
  if (inGame && G.overheated) {
    var press = clamp((heat - 28) / 72, 0, 1);
    hissK = Math.max(hissK, 0.6 + 0.25 * press);
    whistleK = Math.max(whistleK, 0.55 + 0.25 * press);
  }
  if (inGame) {
    hissK = Math.max(hissK, (heatNodes.hissK || 0) - dt * 0.16);
    whistleK = Math.max(whistleK, (heatNodes.whistleK || 0) - dt * 0.5);
  }
  heatNodes.hissK = hissK; heatNodes.whistleK = whistleK;
  var t = AC.currentTime;
  heatNodes.hum.g.gain.setTargetAtTime(0.26 * humK, t, 0.22);
  heatNodes.hum.f.frequency.setTargetAtTime(400 + 700 * humK + 400 * hissK, t, 0.25);
  heatNodes.mid.g.gain.setTargetAtTime(
    0.7 * Math.pow(hissK, 1.3) + 0.2 * whistleK, t, 0.2);
  heatNodes.mid.f.frequency.setTargetAtTime(
    850 + 700 * hissK + 450 * whistleK, t, 0.25);
  heatNodes.hiss.g.gain.setTargetAtTime(
    0.73 * hissK + 0.43 * whistleK, t, 0.2);
  heatNodes.hiss.f.frequency.setTargetAtTime(
    3000 + 2600 * hissK + 1400 * whistleK, t, 0.25);
  var wGain = Math.pow(whistleK, 1.4);
  heatNodes.whistles.forEach(function (w, i) {
    w.og.gain.setTargetAtTime((i === 0 ? 0.115 : 0.045) * wGain, t, 0.12);
    w.osc.frequency.setTargetAtTime((950 + 800 * whistleK) * w.mult, t, 0.14);
  });
}
var lastSmallBoom=0;
function sndBoom(big,pos,size){
  if(!audio())return;
  if(big||(size||0)>=30){ sndExplosion(pos||null,size||38); return; }
  var now=AC.currentTime;
  if(now-lastSmallBoom<0.09)return;
  lastSmallBoom=now;
  var bp=boomParams(pos||null,size||12);
  if(!bp)return;
  playBuf(pick(SND.explosion),{gain:0.5*bp.gain,pan:bp.pan,dark:bp.dark,wet:bp.wet,rate:bp.rate*1.05*jit(0.04),at:bp.at});
}

/* roztočenie turbíny a cvaknutie na konci (pos = null = vlastný mech) */
function sndReactorStart(pos) {
  if (!audio()) return;
  var sp = spatial(pos || null);
  playBuf(pick(SND.reactorStart), { gain: pos ? 0.05 + sp.gain : 0.8, pan: sp.pan, dark: sp.dark, wet: pos ? sp.wet : 0.05 });
  playBuf(pick(SND.clunk), { gain: pos ? 0.5 * sp.gain + 0.05 : 0.35, pan: sp.pan, dark: Math.min(sp.dark, 5000), wet: 0.08, at: 1.5 });
}
/* Poplach v Dubaji: slučka z miesta krádeže, kým G.special.siren > 0.
   Reproduktory má po celom meste, preto ju za domami ani v diaľke celkom
   nestratíš; ozvenu medzi domami dá reverb. */
var sirenNodes = null;
function updateSiren() {
  if (!AC || !SND.alarm) return;
  var sp = G && G.running && !G.over && G.special, on = !!sp && sp.siren > 0, t = AC.currentTime, n = sirenNodes;
  if (!on) {
    if (n) { n.g.gain.cancelScheduledValues(t); n.g.gain.setTargetAtTime(0, t, 0.03); n.src.stop(t + 0.3); sirenNodes = null; }
    return;
  }
  if (!n) {
    n = sirenNodes = { src: AC.createBufferSource(), f: AC.createBiquadFilter(), g: AC.createGain(), pan: AC.createStereoPanner(), at: 0 };
    var wet = AC.createGain(); wet.gain.value = 0.7;
    n.src.buffer = SND.alarm[0]; n.src.loop = true;
    n.f.type = "lowpass"; n.f.Q.value = 0.4; n.g.gain.value = 0;
    n.src.connect(n.f); n.f.connect(n.g); n.g.connect(n.pan); n.pan.connect(sfxBus);
    n.pan.connect(wet); wet.connect(verbIn);
    n.src.start();
  }
  if (t < n.at) return;
  var s = spatial(sp.sirenAt), soft = n.at ? 0.2 : 0.02;
  n.at = t + 0.1;
  n.g.gain.setTargetAtTime(G.paused ? 0 : SND.alarm[0].level * (0.25 + 0.75 * s.gain), t, soft);
  n.f.frequency.setTargetAtTime(Math.max(2200, s.dark), t, soft);
  n.pan.pan.setTargetAtTime(s.pan * 0.8, t, soft);
}
function sndRamImpact(point, power, playerInvolved) {
  if (!audio() || !point) return;
  var sp = spatial(point);
  if (sp.dist > 240) return;
  var k = clamp(power / 45, 0.25, 1.3);
  playBuf(pick(SND.clang), { gain: 0.85 * k * sp.gain, pan: sp.pan,
    dark: sp.dark, wet: sp.wet, rate: 0.9 * jit(0.05) });
  /* hráčov vlastný zásah už hrá slam cez sndHitByWeapon("ram") */
  if (!playerInvolved)
    playBuf(pick(SND.slam), { gain: 0.95 * k * sp.gain, pan: sp.pan,
      dark: Math.min(sp.dark, 10000), wet: sp.wet, rate: jit(0.04) });
  if (power > 26)
    playBuf(pick(SND.carCrush), { gain: 0.5 * k * sp.gain, pan: sp.pan,
      dark: sp.dark, wet: sp.wet, rate: 0.9 * jit(0.05) });
}

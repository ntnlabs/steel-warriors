/* ============================================================
   STEEL LEGION '89 — js/audio.js
   Zvuky: predrenderované buffery, DSP recepty jednotlivých zvukov, priestorové prehrávanie, servá, teplo, radar. Sem patria aj zvuk štartu reaktora a nárazu mech–mech (presunuté z enemies/combat).
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- audio: predrenderované buffery + konvolučný reverb ----------
   Zvuky sa pri prvom zapnutí vyrenderujú vzorku po vzorke do bufferov
   (vrstvenie: tranzient + telo + basový sub-drop + dozvukové trosky,
   saturácia, viac variantov na zvuk), nie živé oscilátory — tie zneli
   tenko a píšťalkovo. Master: bus → highpass → basová polica →
   saturácia → kompresor → limiter, takže paľba + výbuch + zásahy
   naraz neklipujú a basy majú váhu 85 ton. Priestorový zvuk má
   hlasitosť, stmavenie (lowpass) a panorámu podľa vzdialenosti a
   smeru; čím ďalej, tým viac konvolučného reverbu prostredia
   (otvorená krajina s odrazmi od hôr). Servá veže sú hlboké
   hydraulické vrčanie s analógovou krivkou: hlasitosť aj výška
   plynule sledujú rýchlosť otáčania, s nábehom a doznievaním —
   žiadne digitálne zapínanie/vypínanie ani bzučanie. */
var AC = null, masterGain = null, noiseBuf = null, servoNodes = null, muffler = null;
var sndMuted = false, sndErr = "";
var sfxBus = null, hitBus = null, verbIn = null, SND = null, SR = 48000;

/* NAHRÁVKY (assets/sounds/<zvuk>_<číslo>.flac): keď sa stiahnu, nahradia
   v banke zvuk z kódu. Doladenie platí všade, kde sa zvuk hrá: n = počet
   variantov, gain, rate a dark násobia hlasitosť, výšku a stmavenie
   (recepty z kódu hra stmavovala a spomaľovala viac, než nahrávky znesú). */
var SOUND_FILES = {
  ac: { n: 3, gain: 1.8, rate: 1.05, dark: 1.3 }, ppc: { n: 3, dark: 1.3 }, explosion: { n: 3, gain: 1.35, dark: 1.5 },
  step3: { n: 4, gain: 0.7, rate: 1.3, dark: 2.2 }, slam: { n: 2, gain: 1.3, rate: 1.3, dark: 2 }
};
function loadSounds(bank) {
  Object.keys(SOUND_FILES).forEach(function (key) {
    var tune = SOUND_FILES[key], files = [];
    for (var i = 1; i <= tune.n; i++) files.push(fetch("assets/sounds/" + key + "_" + i + ".flac" + MODEL_VER)
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(function (data) { return AC.decodeAudioData(data); }));
    Promise.all(files).then(function (bufs) {
      bufs.forEach(function (b) { b.tune = tune; });
      /* zamknúť: dorábanie banky na pozadí (renderBank) by ich inak prepísalo zvukom z kódu */
      Object.defineProperty(bank, key, { value: Object.freeze(bufs), writable: false });
    }).catch(function () {}); /* ostane zvuk z kódu */
  });
}

/* Náhradná banka: keby render predrenderovaných zvukov na zariadení
   zlyhal, hra nesmie ostať potichu bez vysvetlenia — jednoduché
   šumové/tónové buffery vyrobené priamo cez AudioBuffer fungujú vždy. */
function fallbackBuf(dur, toneHz, decay) {
  var len = Math.max(1, Math.floor(AC.sampleRate * dur));
  var buf = AC.createBuffer(1, len, AC.sampleRate);
  var d = buf.getChannelData(0), lp = 0;
  for (var i = 0; i < len; i++) {
    var t = i / AC.sampleRate;
    var w = Math.random() * 2 - 1;
    lp += 0.32 * (w - lp);
    var v = toneHz ? Math.sin(2 * Math.PI * toneHz * t) * 0.8 + lp * 0.5 : lp * 1.6;
    d[i] = v * Math.exp(-t * (decay || 9)) * 0.9;
  }
  return buf;
}
function ensureBankKeys(bank) {
  var spec = { step: [0.3, 55, 11], stepWater: [0.35, 0, 8], ac: [0.4, 90, 10],
    mg: [0.18, 140, 16], laser: [0.35, 880, 7], ppc: [0.8, 70, 5],
    srm: [0.7, 0, 4], lrm: [0.9, 0, 3.5], explosion: [1.4, 45, 3],
    armor: [0.25, 220, 14], armorHeavy: [0.4, 130, 9], clang: [0.5, 420, 7],
    crunch: [0.35, 0, 9], gear: [0.08, 500, 30], clunk: [0.2, 110, 14],
    creak: [0.9, 80, 3], creakShort: [0.4, 95, 6], slam: [1.2, 40, 3.5],
    mechDown: [1.4, 50, 3], thunder: [3, 40, 1.5],
    hitLaser: [0.5, 720, 8], hitAc: [0.55, 130, 9], hitMg: [0.3, 260, 14],
    hitPpc: [1.0, 70, 5], hitSrm: [0.85, 55, 5], hitLrm: [1.15, 45, 4],
    hitCockpit: [0.6, 640, 9], hitBack: [0.9, 62, 5], hitWeaponSide: [0.55, 300, 10],
    hitLeg: [0.6, 84, 8], hitNear: [0.7, 70, 6], hitExtra: [0.9, 58, 5],
    rocketLoad: [0.7, 120, 6], rocketReady: [0.45, 520, 9],
    step0: [0.45, 82, 12], step1: [0.55, 68, 11], step2: [0.7, 55, 10],
    step3: [0.95, 42, 8], stepWater0: [0.55, 70, 9], stepWater1: [0.65, 60, 8],
    stepWater2: [0.8, 50, 7], stepWater3: [1.0, 40, 6] };
  Object.keys(spec).forEach(function (k) {
    if (!bank[k] || !bank[k].length) {
      try { bank[k] = [fallbackBuf(spec[k][0], spec[k][1], spec[k][2])]; }
      catch (e) { bank[k] = []; }
    }
  });
  if (!bank.servoLoop) { try { bank.servoLoop = fallbackBuf(1.2, 58, 0.01); } catch (e) {} }
  if (!bank.idleLoop) { try { bank.idleLoop = fallbackBuf(1.6, 44, 0.01); } catch (e) {} }
  return bank;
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
function audio() {
  if (!AC) {
    try {
      try { AC = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" }); }
      catch (e0) { AC = new (window.AudioContext || window.webkitAudioContext)(); }
      SR = Math.min(AC.sampleRate, 26000); /* render na 26 kHz: rýchle, basom ani tranzientom to nevadí */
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
      /* zdieľaný šum pre prípadné drobné efekty */
      try {
        var n = AC.sampleRate * 2;
        noiseBuf = AC.createBuffer(1, n, AC.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var j = 0; j < n; j++) d[j] = Math.random() * 2 - 1;
      } catch (e2) { noiseBuf = null; }
      /* banka zvukov: jeden zlý recept nesmie potichu zabiť celé
         audio (presne tak vyzeralo „zvuky žiadne“ bez jedinej chyby).
         Čo sa nevyrenderuje, doplní náhradná banka. */
      try { SND = ensureBankKeys(renderBank()); loadSounds(SND); }
      catch (e3) {
        sndErr = T.audio_banka + (e3 && e3.message || e3);
        SND = ensureBankKeys({});
      }
      if (AC.addEventListener) AC.addEventListener("statechange", syncSndBtn);
    } catch (e) {
      /* kontext alebo master reťazec nešiel vytvoriť: nechaj AC null,
         ďalšie gesto to skúsi znova, a dôvod ukáž na tlačidle ZVUK */
      sndErr = String(e && e.message || e);
      AC = null; masterGain = null; sfxBus = null; hitBus = null; verbIn = null; SND = null;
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
   Musí mať frekvenciu prehrávača, nie SR: inú ConvolverNode odmietne
   a hra ostane bez ozveny. */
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
  var tune = buf.tune || {};
  var src = AC.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = (o.rate || 1) * (tune.rate || 1);
  var g = AC.createGain();
  g.gain.value = (o.gain != null ? o.gain : 1) * (tune.gain || 1);
  var f = AC.createBiquadFilter();
  f.type = "lowpass"; f.Q.value = 0.4;
  f.frequency.value = Math.min(20000, (o.dark || 16000) * (tune.dark || 1));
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

/* ---------- DSP primitívy na renderovanie bufferov ---------- */
function dspRnd(a, b) { return a + Math.random() * (b - a); }
var rngState = 22222;
function dspRng() {
  rngState = (Math.imul(rngState, 1664525) + 1013904223) | 0;
  return ((rngState >>> 9) / 4194304) - 1;
}
function mkArr(dur, stereo) {
  var len = Math.max(1, Math.floor(dur * SR));
  return { L: new Float32Array(len), R: stereo ? new Float32Array(len) : null,
           len: len, dur: dur };
}
function envAt(x, o) {
  if (x < 0 || x >= o.dur) return 0;
  var a = o.attack != null ? o.attack : 0.002;
  var v;
  if (x < a) v = Math.sin(Math.PI / 2 * x / a);
  else {
    var tau = o.tau || o.dur / 4.2;
    v = Math.exp(-(x - a) / tau);
    if (o.sustain) v = Math.max(v, o.sustain * (1 - x / o.dur));
  }
  var tail = o.dur - x;
  if (tail < 0.006 && !o.loop) v *= tail / 0.006;
  return v * (o.gain != null ? o.gain : 1);
}
function bqCoeffs(type, freq, q) {
  freq = Math.max(24, Math.min(SR * 0.45, freq));
  var w = 2 * Math.PI * freq / SR, cw = Math.cos(w), sw = Math.sin(w);
  var alpha = sw / (2 * (q || 0.707));
  var b0, b1, b2, a0, a1, a2;
  if (type === "highpass") {
    b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2;
  } else if (type === "bandpass") {
    b0 = alpha; b1 = 0; b2 = -alpha;
  } else { /* lowpass */
    b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2;
  }
  a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
/* obálka po blokoch 32 vzoriek s interpoláciou — render musí byť rýchly */
function envBlocks(o, count) {
  var blocks = new Float32Array(Math.ceil(count / 32) + 2);
  for (var i = 0; i < blocks.length; i++) blocks[i] = envAt(i * 32 / SR, o);
  return blocks;
}
/* šumová vrstva s posúvaným filtrom; color: white/pink/brown */
function addNoise(buf, o) {
  var start = Math.floor((o.at || 0) * SR);
  var count = Math.min(buf.len - start, Math.floor(o.dur * SR));
  if (count <= 0) return;
  var env = envBlocks(o, count);
  var chans = buf.R ? [buf.L, buf.R] : [buf.L];
  chans.forEach(function (ch) {
    var x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    var p0 = 0, p1 = 0, p2 = 0, brown = 0;
    var co = bqCoeffs(o.type || "lowpass", o.f0, o.q);
    var crackle = 1, i = 0;
    for (var bi = 0; i < count; bi++) {
      if ((bi & 7) === 0) {
        if (o.f1) co = bqCoeffs(o.type || "lowpass",
          o.f0 * Math.pow(o.f1 / o.f0, i / count), o.q);
        if (o.crackle) crackle = dspRng() < o.crackle * 2 - 1 ? 1 : 0.12;
      }
      var e = env[bi], estep = (env[bi + 1] - e) / 32;
      var n = Math.min(32, count - i);
      for (var j = 0; j < n; j++, i++) {
        var w = dspRng(), v;
        if (o.color === "pink") {
          p0 = 0.997 * p0 + 0.029 * w;
          p1 = 0.985 * p1 + 0.032 * w;
          p2 = 0.95 * p2 + 0.048 * w;
          v = (p0 + p1 + p2 + w * 0.05) * 3.2;
        } else if (o.color === "brown") {
          brown = (brown + 0.02 * w) / 1.02;
          v = brown * 3.5;
        } else v = w;
        var y = co[0] * v + co[1] * x1 + co[2] * x2 - co[3] * y1 - co[4] * y2;
        x2 = x1; x1 = v; y2 = y1; y1 = y;
        ch[start + i] += y * e * crackle;
        e += estep;
      }
    }
  });
}
/* tón cez wavetable harmonických — rýchle aj s poklesom výšky */
var waveCache = {};
function waveTable(harm) {
  var key = harm.map(function (h) { return h[0] + ":" + h[1]; }).join(",");
  if (waveCache[key]) return waveCache[key];
  var N = 2048, tab = new Float32Array(N + 1);
  for (var i = 0; i <= N; i++) {
    var v = 0;
    for (var h = 0; h < harm.length; h++)
      v += Math.sin(2 * Math.PI * harm[h][0] * i / N) * harm[h][1];
    tab[i] = v;
  }
  waveCache[key] = tab;
  return tab;
}
function addTone(buf, o) {
  var start = Math.floor((o.at || 0) * SR);
  var count = Math.min(buf.len - start, Math.floor(o.dur * SR));
  if (count <= 0) return;
  var harm = o.harm;
  if (!harm) {
    if (o.type === "saw") harm = [[1, 1], [2, 0.5], [3, 0.33], [4, 0.25], [5, 0.2], [6, 0.16], [8, 0.12]];
    else if (o.type === "square") harm = [[1, 1], [3, 0.33], [5, 0.2], [7, 0.14]];
    else if (o.type === "tri") harm = [[1, 1], [3, -0.11], [5, 0.04]];
    else harm = [[1, 1], [2, 0.28], [3, 0.1]]; /* sine + jemné harmonické pre malé reproduktory */
  }
  var tab = waveTable(harm);
  var env = envBlocks(o, count);
  var chans = buf.R ? [buf.L, buf.R] : [buf.L];
  var sweepTau = o.sweepTau || o.dur * 0.35;
  chans.forEach(function (ch, ci) {
    var phase = ci * 228; /* stereo posun fázy */
    var x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    var co = o.ff ? bqCoeffs("lowpass", o.ff, 0.7) : null;
    var inc = o.f0 * 2048 / SR, i = 0;
    for (var bi = 0; i < count; bi++) {
      if ((bi & 3) === 0 && o.f1 != null) {
        var f = o.f1 + (o.f0 - o.f1) * Math.exp(-(i / SR) / sweepTau);
        inc = f * 2048 / SR;
      }
      var e = env[bi], estep = (env[bi + 1] - e) / 32;
      var n = Math.min(32, count - i);
      for (var j = 0; j < n; j++, i++) {
        phase += inc;
        if (phase >= 2048) phase -= 2048;
        var idx = phase | 0, frac = phase - idx;
        var v = tab[idx] + (tab[idx + 1] - tab[idx]) * frac;
        if (co) {
          var y = co[0] * v + co[1] * x1 + co[2] * x2 - co[3] * y1 - co[4] * y2;
          x2 = x1; x1 = v; y2 = y1; y1 = y; v = y;
        }
        ch[start + i] += v * e;
        e += estep;
      }
    }
  });
}
/* kovové parciály: neharmonické pomery, každý vlastný dozvuk */
function addMetal(buf, o) {
  var ratios = o.ratios || [1, 2.32, 3.9, 5.7, 8.2];
  var gains = o.gains || [1, 0.62, 0.4, 0.22, 0.1];
  for (var i = 0; i < ratios.length; i++) {
    var f = o.base * ratios[i] * dspRnd(0.985, 1.015);
    if (f > 9000) continue;
    addTone(buf, { at: o.at || 0, dur: (o.dur || 0.5) * Math.pow(0.62, i),
      f0: f, f1: f * 0.985, sweepTau: 0.4,
      gain: (o.gain || 0.3) * gains[i], attack: 0.001,
      harm: [[1, 1]] });
  }
}
var satCache = {};
function saturate(buf, drive) {
  var key = drive.toFixed(2), tab = satCache[key];
  if (!tab) {
    tab = new Float32Array(2049);
    var norm = 1 / Math.tanh(drive);
    for (var i = 0; i <= 2048; i++) {
      var x = i / 512 - 2;
      tab[i] = Math.tanh(drive * x) * norm;
    }
    satCache[key] = tab;
  }
  [buf.L, buf.R].forEach(function (ch) {
    if (!ch) return;
    for (var i = 0; i < ch.length; i++) {
      var x = ch[i];
      if (x > 2) x = 2; else if (x < -2) x = -2;
      ch[i] = tab[Math.floor((x + 2) * 512)];
    }
  });
}
function finish(buf, peak) {
  if (buf.dur < 3) { /* odstráň subsonické dunenie pod ~18 Hz, uvoľní headroom */
    var a = 1 / (1 + 2 * Math.PI * 18 / SR);
    [buf.L, buf.R].forEach(function (ch) {
      if (!ch) return;
      var y = 0, xp = 0;
      for (var i = 0; i < ch.length; i++) {
        y = a * (y + ch[i] - xp); xp = ch[i]; ch[i] = y;
      }
    });
  }
  var max = 0.0001, i;
  [buf.L, buf.R].forEach(function (ch) {
    if (!ch) return;
    for (i = 0; i < ch.length; i++) max = Math.max(max, Math.abs(ch[i]));
  });
  var g = (peak || 0.92) / max;
  var ab = AC.createBuffer(buf.R ? 2 : 1, buf.len, SR);
  [buf.L, buf.R].forEach(function (ch, ci) {
    if (!ch) return;
    var d = ab.getChannelData(ci);
    for (i = 0; i < ch.length; i++) d[i] = ch[i] * g;
  });
  return ab;
}
function variants(n, fn) {
  var out = [];
  for (var i = 0; i < n; i++) out.push(fn());
  return out;
}

/* ---------- recepty jednotlivých zvukov ----------
   Každý zvuk: tranzient (prasknutie) + telo (filtrovaný šum) +
   sub-drop (váha) + mechanika/trosky v dozvuku. */
function rAC() { /* AC/10: duní — hlboký úder, dlhý basový dozvuk, tlaková vlna */
  var b = mkArr(0.58);
  addNoise(b, { dur: 0.05, type: "highpass", f0: 2600, gain: 0.7, attack: 0.0005, tau: 0.012 });
  addNoise(b, { dur: 0.38, f0: 3200, f1: 130, gain: 1.2, attack: 0.001, tau: 0.095, color: "pink" });
  addTone(b, { dur: 0.5, f0: 98, f1: 29, sweepTau: 0.055, gain: 1.55, attack: 0.001, tau: 0.14 });
  addNoise(b, { at: 0.05, dur: 0.5, f0: 120, f1: 48, gain: 0.75, attack: 0.03, tau: 0.2, color: "brown" });
  /* žiadny 210 Hz "drevený" tón — ten pri kadencii klopkal ako kladivko */
  /* žiadne cvaknutia záveru po výstrele: pri kadencii AC zneli ako
     kladivko na drevo, aj keď mech stál — len telo výstrelu */
  saturate(b, 1.7);
  return finish(b, 0.94);
}
function rMG() { /* guľomet ako guľomet: ostrý praskot každého výstrelu, málo basov */
  var b = mkArr(0.17);
  addNoise(b, { dur: 0.03, type: "highpass", f0: 3600, gain: 0.95, attack: 0.0004, tau: 0.008 });
  addNoise(b, { dur: 0.1, f0: 4600, f1: 620, gain: 1.05, attack: 0.0008, tau: 0.024, color: "pink" });
  addTone(b, { dur: 0.11, f0: 195, f1: 72, sweepTau: 0.024, gain: 0.8, attack: 0.0008, tau: 0.03 });
  /* bez kovového cvaknutia záveru — rovnaký dôvod ako pri AC */
  saturate(b, 1.6);
  return finish(b, 0.92);
}
function rLaser() { /* laser je takmer nehlučný: len syčanie výboja a tichý bzukot
   kondenzátora — žiadne dunenie, žiadna píšťalka */
  var b = mkArr(0.38);
  addNoise(b, { dur: 0.05, type: "highpass", f0: 4200, gain: 0.6, attack: 0.0005, tau: 0.011 });
  addTone(b, { type: "saw", dur: 0.32, f0: dspRnd(360, 420), f1: 96, sweepTau: 0.08,
    gain: 0.42, attack: 0.004, tau: 0.1, ff: 1600 });
  addTone(b, { dur: 0.3, f0: 84, f1: 46, sweepTau: 0.1, gain: 0.34, attack: 0.003, tau: 0.1 });
  addNoise(b, { dur: 0.3, type: "bandpass", f0: 2600, f1: 800, q: 1.1,
    gain: 0.85, attack: 0.002, tau: 0.085, crackle: 0.6 });
  saturate(b, 1.9);
  return finish(b, 0.93);
}
function rPPC() { /* časticový kanón: hrom, tlaková vlna, oblúky */
  var b = mkArr(1.5, true);
  addNoise(b, { dur: 0.09, type: "highpass", f0: 2400, gain: 0.9, attack: 0.0005, tau: 0.02 });
  addNoise(b, { dur: 0.95, f0: 2300, f1: 75, gain: 1.5, attack: 0.002, tau: 0.22, color: "pink" });
  addTone(b, { dur: 1.25, f0: 96, f1: 23, sweepTau: 0.09, gain: 1.6, attack: 0.002, tau: 0.34 });
  addTone(b, { type: "saw", dur: 0.6, f0: 520, f1: 65, sweepTau: 0.1,
    gain: 0.4, attack: 0.003, tau: 0.16, ff: 1800 });
  addNoise(b, { dur: 0.7, type: "bandpass", f0: 3200, f1: 1100, q: 0.9,
    gain: 0.55, attack: 0.002, tau: 0.18, crackle: 0.3 });
  addNoise(b, { at: 0.25, dur: 1.1, f0: 130, f1: 55, gain: 0.85, attack: 0.05, tau: 0.4, color: "brown" });
  saturate(b, 2.1);
  return finish(b, 0.97);
}
function rRocket(long) { /* odpálenie rakiet: zážih, motor, salvy */
  var b = mkArr(long ? 1.7 : 1.15, true);
  var shots = long ? 4 : 3;
  for (var s = 0; s < shots; s++) {
    var at = s * dspRnd(0.09, 0.15);
    addNoise(b, { at: at, dur: 0.16, f0: 1500, f1: 260, gain: 0.85, attack: 0.002, tau: 0.045, color: "pink" });
    addTone(b, { at: at, dur: 0.3, f0: 88, f1: 36, sweepTau: 0.05, gain: 0.95, attack: 0.002, tau: 0.09 });
    addMetal(b, { at: at + 0.02, base: dspRnd(380, 480), dur: 0.1, gain: 0.05,
      ratios: [1, 2.6, 4.4], gains: [1, 0.5, 0.25] });
  }
  /* ťah motorov: ružový šum, ktorý sa vzďaľuje a stmavuje */
  addNoise(b, { at: 0.03, dur: long ? 1.55 : 1.0, type: "bandpass",
    f0: 480, f1: 1500, q: 0.55, gain: 0.95, attack: 0.09,
    tau: long ? 0.55 : 0.36, color: "pink", crackle: 0.8 });
  addNoise(b, { at: 0.03, dur: long ? 1.4 : 0.9, f0: 620, f1: 130,
    gain: 0.8, attack: 0.07, tau: 0.42, color: "pink" });
  addTone(b, { dur: 0.7, f0: 58, f1: 30, sweepTau: 0.2, gain: 0.8, attack: 0.02, tau: 0.25 });
  saturate(b, 1.7);
  return finish(b, 0.95);
}
function rExplosion() { /* sud: prasknutie, tlaková vlna, trosky, dunenie */
  var b = mkArr(2.2, true);
  addNoise(b, { dur: 0.07, type: "highpass", f0: 2000, gain: 1.15, attack: 0.0005, tau: 0.016 });
  addNoise(b, { dur: 1.15, f0: 3600, f1: 52, gain: 1.65, attack: 0.0015, tau: 0.26, color: "pink" });
  addTone(b, { dur: 1.7, f0: 74, f1: 19, sweepTau: 0.11, gain: 1.75, attack: 0.002, tau: 0.45 });
  addNoise(b, { at: 0.18, dur: 1.8, f0: 110, f1: 48, gain: 0.95, attack: 0.06, tau: 0.6, color: "brown" });
  for (var i = 0; i < 3; i++) /* padajúce trosky — tiché a nízke, žiadne klopkanie */
    addMetal(b, { at: dspRnd(0.3, 1.3), base: dspRnd(180, 420), dur: dspRnd(0.1, 0.3),
      gain: dspRnd(0.02, 0.05), ratios: [1, 2.5], gains: [1, 0.4] });
  saturate(b, 2.2);
  return finish(b, 0.97);
}
function rThunder() { /* blesk: suché prasknutie a dlhé kotúľajúce sa dunenie */
  var b = mkArr(5.5, true);
  addNoise(b, { dur: 0.09, type: "highpass", f0: 2600, gain: 1.2, attack: 0.0005, tau: 0.02 });
  addNoise(b, { at: 0.03, dur: 0.5, f0: 5200, f1: 300, gain: 1.3, attack: 0.002, tau: 0.12, color: "pink" });
  for (var i = 0, at = 0.12; i < 7; i++, at += dspRnd(0.3, 0.75))
    addNoise(b, { at: at, dur: 2, f0: dspRnd(150, 420), f1: 45, gain: 1.2 * Math.pow(0.8, i) * dspRnd(0.7, 1.2),
      attack: 0.05, tau: 0.5, color: "brown" });
  saturate(b, 1.8);
  return finish(b, 0.95);
}
function rArmor(heavy) { /* zásah do panciera: nízky kovový úder, nie zvonček */
  var b = mkArr(heavy ? 0.65 : 0.42);
  addNoise(b, { dur: 0.045, type: "bandpass", f0: dspRnd(1200, 1700), q: 0.9,
    gain: 0.5, attack: 0.0005, tau: 0.011 });
  addNoise(b, { dur: 0.16, f0: 950, f1: 220, gain: 0.8, attack: 0.001, tau: 0.04, color: "pink" });
  /* kovový dozvuk zámerne krátky a tichý: pri súvislej paľbe do
     panciera z neho bol zvonivý clang pri každom zásahu */
  addMetal(b, { base: dspRnd(150, 210), dur: heavy ? 0.32 : 0.14,
    gain: heavy ? 0.22 : 0.12, ratios: [1, 2.3], gains: [1, 0.4] });
  addTone(b, { dur: heavy ? 0.4 : 0.22, f0: heavy ? 104 : 128, f1: 42,
    sweepTau: 0.04, gain: heavy ? 1.15 : 0.7, attack: 0.001, tau: 0.09 });
  saturate(b, 1.8);
  return finish(b, 0.93);
}
/* Zásah do vlastného panciera podľa zbrane, ktorá ťa trafila — vnútri
   kokpitu: laser syčí a taví, AC/10 udrie kovom, guľomet krátko
   zarachotí, PPC je hrom s oblúkmi, rakety výbuch s črepinami.
   Každá zbraň sa tak pozná aj so zavretými očami. */
function rHitWeapon(kind) {
  var dur = kind === "lrm" ? 1.2 : kind === "ppc" ? 1.1 : kind === "srm" ? 0.9
    : kind === "mg" ? 0.32 : kind === "laser" ? 0.55 : 0.6;
  var b = mkArr(dur, kind === "ppc" || kind === "lrm");
  if (kind === "laser") {
    addNoise(b, { dur: 0.42, type: "bandpass", f0: 3400, f1: 750, q: 1.0,
      gain: 1.0, attack: 0.002, tau: 0.11, color: "pink", crackle: 0.7 });
    addTone(b, { type: "saw", dur: 0.4, f0: dspRnd(580, 660), f1: 120,
      sweepTau: 0.08, gain: 0.5, attack: 0.003, tau: 0.11, ff: 1700 });
    addTone(b, { dur: 0.42, f0: 96, f1: 45, sweepTau: 0.07, gain: 0.9,
      attack: 0.002, tau: 0.1 });
    addMetal(b, { base: dspRnd(240, 290), dur: 0.3, gain: 0.18,
      ratios: [1, 2.6], gains: [1, 0.4] });
  } else if (kind === "mg") {
    addNoise(b, { dur: 0.14, f0: 2800, f1: 520, gain: 1.0, attack: 0.001,
      tau: 0.032, color: "pink" });
    addTone(b, { dur: 0.16, f0: 152, f1: 58, sweepTau: 0.03, gain: 1.0,
      attack: 0.001, tau: 0.04 });
    addMetal(b, { base: dspRnd(300, 360), dur: 0.14, gain: 0.3,
      ratios: [1, 2.8, 4.6], gains: [1, 0.45, 0.2] });
  } else if (kind === "ppc") {
    addNoise(b, { dur: 0.08, type: "highpass", f0: 2200, gain: 0.9,
      attack: 0.0005, tau: 0.018 });
    addNoise(b, { dur: 0.8, f0: 2400, f1: 70, gain: 1.5, attack: 0.002,
      tau: 0.19, color: "pink", crackle: 0.45 });
    addTone(b, { type: "saw", dur: 0.55, f0: 540, f1: 62, sweepTau: 0.09,
      gain: 0.45, attack: 0.003, tau: 0.15, ff: 1800 });
    addTone(b, { dur: 1.0, f0: 88, f1: 20, sweepTau: 0.09, gain: 1.6,
      attack: 0.002, tau: 0.3 });
    addMetal(b, { base: dspRnd(135, 170), dur: 0.7, gain: 0.55 });
  } else if (kind === "srm" || kind === "lrm") {
    var big = kind === "lrm";
    addNoise(b, { dur: 0.07, type: "highpass", f0: 1900, gain: 0.85,
      attack: 0.0005, tau: 0.016 });
    addNoise(b, { dur: big ? 0.95 : 0.7, f0: 3200, f1: 58, gain: 1.55,
      attack: 0.002, tau: big ? 0.24 : 0.18, color: "pink" });
    addTone(b, { dur: big ? 1.15 : 0.85, f0: big ? 66 : 78, f1: 19,
      sweepTau: 0.1, gain: 1.65, attack: 0.002, tau: big ? 0.38 : 0.28 });
    addMetal(b, { base: dspRnd(170, 230), dur: 0.5, gain: 0.4,
      ratios: [1, 2.4, 4.1], gains: [1, 0.5, 0.22] });
    addNoise(b, { at: 0.14, dur: big ? 0.95 : 0.65, f0: 105, f1: 46,
      gain: 0.8, attack: 0.05, tau: 0.42, color: "brown" });
  } else { /* ac10 */
    addNoise(b, { dur: 0.05, type: "highpass", f0: 2000, gain: 0.75,
      attack: 0.0005, tau: 0.013 });
    addNoise(b, { dur: 0.34, f0: 1800, f1: 190, gain: 1.15, attack: 0.001,
      tau: 0.075, color: "pink" });
    addTone(b, { dur: 0.45, f0: 112, f1: 34, sweepTau: 0.05, gain: 1.45,
      attack: 0.001, tau: 0.11 });
    addMetal(b, { base: dspRnd(145, 180), dur: 0.5, gain: 0.65,
      ratios: [1, 2.24, 3.71, 5.5], gains: [1, 0.6, 0.36, 0.18] });
  }
  saturate(b, kind === "ppc" || kind === "lrm" ? 2.1 : 1.8);
  return finish(b, 0.96);
}
/* Zásah podľa bodu dopadu — vrstva nad zvukom zbrane, ktorá ťa trafila:
   zbraň poznáš zo základného zvuku, miesto zásahu z tejto vrstvy.
   kokpit = praskanie rámu a skla tesne pri hlave, chrbát = hlboký úder
   do reaktora so syčaním chladenia, zbraň = kovový clang a drvenie
   mechaniky na strane, noha = tupý úder a hydraulika, extra = ťažké
   drvenie navyše, keď zásah spôsobí extra poškodenie. */
function rHitZone(kind) {
  var b;
  if (kind === "cockpit") {
    b = mkArr(0.65);
    addNoise(b, { dur: 0.07, type: "highpass", f0: 3400, gain: 1.0, attack: 0.0005, tau: 0.016 });
    addNoise(b, { dur: 0.4, type: "bandpass", f0: 2800, f1: 900, q: 0.9,
      gain: 0.8, attack: 0.001, tau: 0.09, crackle: 0.75 });
    addMetal(b, { base: dspRnd(620, 760), dur: 0.55, gain: 0.55,
      ratios: [1, 2.41, 4.13, 6.7], gains: [1, 0.55, 0.3, 0.14] });
    addTone(b, { dur: 0.4, f0: 150, f1: 52, sweepTau: 0.05, gain: 1.0, attack: 0.001, tau: 0.09 });
  } else if (kind === "back") {
    b = mkArr(1.0, true);
    addNoise(b, { dur: 0.6, f0: 1100, f1: 90, gain: 1.25, attack: 0.002, tau: 0.16, color: "pink" });
    addTone(b, { dur: 0.9, f0: 76, f1: 24, sweepTau: 0.09, gain: 1.7, attack: 0.002, tau: 0.3 });
    addMetal(b, { base: dspRnd(120, 150), dur: 0.8, gain: 0.6,
      ratios: [1, 2.24, 3.71], gains: [1, 0.55, 0.3] });
    addNoise(b, { at: 0.08, dur: 0.85, type: "bandpass", f0: 1900, f1: 620, q: 0.8,
      gain: 0.55, attack: 0.03, tau: 0.3, color: "pink", crackle: 0.5 });
  } else if (kind === "weapon") {
    b = mkArr(0.6);
    addNoise(b, { dur: 0.05, type: "highpass", f0: 2600, gain: 0.85, attack: 0.0005, tau: 0.013 });
    addMetal(b, { base: dspRnd(330, 420), dur: 0.5, gain: 0.85,
      ratios: [1, 2.36, 4.02, 6.1], gains: [1, 0.6, 0.34, 0.16] });
    addNoise(b, { dur: 0.3, f0: 900, f1: 180, gain: 0.9, attack: 0.001, tau: 0.07, color: "pink", crackle: 0.45 });
    addTone(b, { dur: 0.32, f0: 118, f1: 42, sweepTau: 0.04, gain: 1.05, attack: 0.001, tau: 0.08 });
  } else if (kind === "leg") {
    b = mkArr(0.7);
    addNoise(b, { dur: 0.3, f0: 750, f1: 140, gain: 1.1, attack: 0.001, tau: 0.08, color: "pink" });
    addTone(b, { dur: 0.55, f0: 88, f1: 30, sweepTau: 0.06, gain: 1.5, attack: 0.001, tau: 0.16 });
    addMetal(b, { base: dspRnd(160, 200), dur: 0.4, gain: 0.4,
      ratios: [1, 2.3], gains: [1, 0.45] });
    addNoise(b, { at: 0.05, dur: 0.55, type: "bandpass", f0: 1500, f1: 480, q: 0.9,
      gain: 0.45, attack: 0.02, tau: 0.2, color: "pink" });
  } else if (kind === "near") { /* dopad blízko teba: zem, hlina a črepiny */
    b = mkArr(0.8, true);
    addNoise(b, { dur: 0.5, f0: 1500, f1: 80, gain: 1.35, attack: 0.001, tau: 0.13, color: "pink" });
    addTone(b, { dur: 0.7, f0: 70, f1: 24, sweepTau: 0.08, gain: 1.55, attack: 0.001, tau: 0.22 });
    for (var i = 0; i < 4; i++)
      addNoise(b, { at: dspRnd(0.04, 0.45), dur: dspRnd(0.03, 0.08), type: "bandpass",
        f0: dspRnd(700, 1900), q: 2.0, gain: dspRnd(0.06, 0.16), attack: 0.001, tau: 0.018 });
  } else { /* extra: ťažké drvenie, keď zásah bolí viac než bežne */
    b = mkArr(1.05, true);
    addNoise(b, { dur: 0.07, type: "highpass", f0: 2100, gain: 0.9, attack: 0.0005, tau: 0.018 });
    addNoise(b, { dur: 0.7, f0: 1900, f1: 60, gain: 1.5, attack: 0.002, tau: 0.2, color: "pink", crackle: 0.4 });
    addTone(b, { dur: 0.95, f0: 82, f1: 20, sweepTau: 0.1, gain: 1.75, attack: 0.002, tau: 0.32 });
    addMetal(b, { base: dspRnd(135, 175), dur: 0.85, gain: 0.75,
      ratios: [1, 2.24, 3.71, 5.5], gains: [1, 0.6, 0.36, 0.18] });
    addNoise(b, { at: 0.12, dur: 0.85, f0: 105, f1: 44, gain: 0.8, attack: 0.04, tau: 0.35, color: "brown" });
  }
  saturate(b, kind === "back" || kind === "extra" ? 2.1 : 1.8);
  return finish(b, 0.96);
}
/* Nabíjanie raketového podu: servo podáva rakety, západky cvakajú,
   na konci ťažké dosadnutie. LRM hlbšie a pomalšie, SRM ľahšie. */
function rRocketLoad(long) {
  var b = mkArr(long ? 0.85 : 0.6);
  addTone(b, { type: "saw", dur: long ? 0.7 : 0.48, f0: long ? 58 : 74,
    f1: long ? 118 : 142, sweepTau: 0.3, gain: 0.34, attack: 0.06,
    tau: 0.3, ff: 520 });
  addNoise(b, { dur: long ? 0.7 : 0.48, type: "bandpass", f0: 420, f1: 760,
    q: 1.2, gain: 0.4, attack: 0.05, tau: 0.28, color: "pink" });
  var clicks = long ? 4 : 3;
  for (var i = 0; i < clicks; i++)
    addMetal(b, { at: 0.1 + i * (long ? 0.16 : 0.12), base: dspRnd(300, 390),
      dur: 0.09, gain: 0.2, ratios: [1, 2.7], gains: [1, 0.4] });
  addTone(b, { at: long ? 0.68 : 0.46, dur: 0.22, f0: long ? 82 : 98, f1: 40,
    sweepTau: 0.04, gain: 0.95, attack: 0.001, tau: 0.06 });
  saturate(b, 1.55);
  return finish(b, 0.92);
}
/* Pod je nabitý a pripravený: západka + krátke potvrdenie v kokpite. */
function rRocketReady(long) {
  var b = mkArr(0.5);
  addMetal(b, { base: dspRnd(400, 470), dur: 0.16, gain: 0.42,
    ratios: [1, 2.65, 4.4], gains: [1, 0.5, 0.24] });
  addTone(b, { dur: 0.2, f0: long ? 92 : 108, f1: 46, sweepTau: 0.04,
    gain: 0.85, attack: 0.001, tau: 0.055 });
  addTone(b, { at: 0.16, dur: 0.11, f0: 1180, gain: 0.13, attack: 0.004,
    tau: 0.045, harm: [[1, 1], [2, 0.3]] });
  addTone(b, { at: 0.27, dur: 0.14, f0: 1560, gain: 0.11, attack: 0.004,
    tau: 0.055, harm: [[1, 1], [2, 0.3]] });
  saturate(b, 1.5);
  return finish(b, 0.92);
}
function rClang() { /* padajúci plát / kovový náraz */
  var b = mkArr(0.85);
  addNoise(b, { dur: 0.09, f0: 1300, f1: 300, gain: 0.7, attack: 0.001, tau: 0.025, color: "pink" });
  addMetal(b, { base: dspRnd(165, 230), dur: 0.75, gain: 0.8,
    ratios: [1, 2.18, 3.64, 5.31, 7.9], gains: [1, 0.66, 0.42, 0.24, 0.11] });
  addTone(b, { dur: 0.3, f0: 82, f1: 38, sweepTau: 0.05, gain: 0.75, attack: 0.001, tau: 0.08 });
  /* bez sekundárnych kovových klepnutí v dozvuku */
  saturate(b, 1.6);
  return finish(b, 0.92);
}
function rCrunch() { /* rozpad debny / bloku */
  var b = mkArr(0.8);
  addNoise(b, { dur: 0.34, f0: 850, f1: 150, gain: 1.15, attack: 0.002, tau: 0.1, color: "pink" });
  addTone(b, { dur: 0.34, f0: 92, f1: 36, sweepTau: 0.05, gain: 1.0, attack: 0.002, tau: 0.09 });
  for (var i = 0; i < 3; i++)
    addNoise(b, { at: dspRnd(0.03, 0.4), dur: dspRnd(0.03, 0.09), type: "bandpass",
      f0: dspRnd(400, 1100), q: 2.2, gain: dspRnd(0.05, 0.13), attack: 0.001, tau: 0.02 });
  saturate(b, 1.8);
  return finish(b, 0.93);
}
function rCreak(long) { /* namáhaný kov: hlboké vŕzganie, praskanie, žiadne bzučanie */
  var dur = long ? 2.0 : 0.9;
  var b = mkArr(dur);
  addTone(b, { type: "saw", dur: dur, f0: dspRnd(52, 62), f1: long ? 34 : 44,
    sweepTau: dur * 0.6, gain: 0.55, attack: dur * 0.22, tau: dur * 0.42, ff: 340 });
  addTone(b, { type: "saw", dur: dur, f0: dspRnd(79, 92), f1: long ? 51 : 63,
    sweepTau: dur * 0.55, gain: 0.34, attack: dur * 0.28, tau: dur * 0.4, ff: 420 });
  addNoise(b, { dur: dur, type: "bandpass", f0: dspRnd(260, 340), f1: 150, q: 5,
    gain: 0.5, attack: dur * 0.25, tau: dur * 0.4, color: "pink" });
  var pops = long ? 8 : 3;
  for (var i = 0; i < pops; i++)
    addNoise(b, { at: dspRnd(0.05, dur * 0.85), dur: 0.05, type: "bandpass",
      f0: dspRnd(500, 1100), q: 3.5, gain: dspRnd(0.04, 0.1), attack: 0.001, tau: 0.014 });
  saturate(b, 1.5);
  return finish(b, 0.9);
}
function rSlam() { /* dopad mecha na zem: seizmický úder + rachot + odrazy */
  var b = mkArr(2.4, true);
  addNoise(b, { dur: 0.08, type: "highpass", f0: 1500, gain: 0.8, attack: 0.0005, tau: 0.018 });
  addNoise(b, { dur: 1.2, f0: 1800, f1: 46, gain: 1.6, attack: 0.002, tau: 0.3, color: "pink" });
  addTone(b, { dur: 1.9, f0: 58, f1: 17, sweepTau: 0.12, gain: 1.85, attack: 0.002, tau: 0.5 });
  addMetal(b, { base: dspRnd(120, 155), dur: 1.1, gain: 0.7,
    ratios: [1, 2.24, 3.71, 5.5], gains: [1, 0.6, 0.36, 0.18] });
  addNoise(b, { at: 0.15, dur: 2.0, f0: 95, f1: 42, gain: 0.95, attack: 0.05, tau: 0.65, color: "brown" });
  [0.38, 0.72].forEach(function (at, k) { /* sekundárne dopady končatín */
    addTone(b, { at: at, dur: 0.5, f0: 64 - k * 12, f1: 24, sweepTau: 0.06,
      gain: 0.65 - k * 0.22, attack: 0.002, tau: 0.14 });
    addNoise(b, { at: at, dur: 0.35, f0: 700, f1: 120, gain: 0.55 - k * 0.18,
      attack: 0.002, tau: 0.09, color: "pink" });
  });
  for (var i = 0; i < 3; i++)
    addMetal(b, { at: dspRnd(0.2, 1.4), base: dspRnd(180, 450), dur: dspRnd(0.08, 0.3),
      gain: dspRnd(0.02, 0.06), ratios: [1, 2.5], gains: [1, 0.4] });
  saturate(b, 2.2);
  return finish(b, 0.97);
}
function rMechDown() { /* dorazený mech: výbuch + umierajúca hydraulika */
  var b = mkArr(1.9, true);
  addNoise(b, { dur: 0.07, type: "highpass", f0: 1900, gain: 0.85, attack: 0.0005, tau: 0.016 });
  addNoise(b, { dur: 0.85, f0: 2600, f1: 65, gain: 1.45, attack: 0.002, tau: 0.2, color: "pink" });
  addTone(b, { dur: 1.3, f0: 68, f1: 21, sweepTau: 0.1, gain: 1.55, attack: 0.002, tau: 0.36 });
  addMetal(b, { base: dspRnd(145, 185), dur: 0.9, gain: 0.62 });
  /* hydraulika stráca tlak: hlboký zostupný povzdych */
  addNoise(b, { at: 0.12, dur: 1.3, type: "bandpass", f0: 620, f1: 130, q: 1.4,
    gain: 0.55, attack: 0.05, tau: 0.42, color: "pink" });
  addTone(b, { type: "saw", at: 0.1, dur: 1.2, f0: 96, f1: 29, sweepTau: 0.4,
    gain: 0.4, attack: 0.04, tau: 0.4, ff: 380 });
  for (var i = 0; i < 2; i++)
    addMetal(b, { at: dspRnd(0.25, 1.2), base: dspRnd(180, 420), dur: dspRnd(0.08, 0.26),
      gain: dspRnd(0.02, 0.05), ratios: [1, 2.5], gains: [1, 0.4] });
  saturate(b, 2.0);
  return finish(b, 0.96);
}
/* Krok podľa mecha: load 0 = LOCUST (ľahký, vyšší, krátky, mierny),
   1 = BATTLEMASTER (ťažký, hlboký, dlhý, dunivý), medzi tým JENNER
   a WOLVERINE. Každý mech má vlastné buffery step0–3 / stepWater0–3,
   nie len jeden zvuk posunutý hlasitosťou. */
function rStep(water, load) {
  load = load == null ? 0.5 : load;
  var b = mkArr(water ? 0.7 + 0.3 * load : 0.48 + 0.42 * load);
  addTone(b, { dur: 0.34 + 0.3 * load, f0: water ? 66 - 24 * load : 88 - 38 * load,
    f1: 30 - 10 * load, sweepTau: 0.06, gain: 1.15 + 0.5 * load,
    attack: 0.002, tau: 0.09 + 0.08 * load });
  if (water) {
    addNoise(b, { dur: 0.45 + 0.25 * load, type: "bandpass",
      f0: 1150 - 350 * load, f1: 380, q: 0.75,
      gain: 0.85 + 0.4 * load, attack: 0.012, tau: 0.13 + 0.07 * load, color: "pink" });
    addNoise(b, { dur: 0.3, f0: 420, f1: 130, gain: 0.65 + 0.3 * load,
      attack: 0.004, tau: 0.09, color: "pink" });
    /* bez kvapkových klepnutí po čľapnutí */
  } else {
    addNoise(b, { dur: 0.24 + 0.16 * load, f0: 950 - 480 * load, f1: 160 - 70 * load,
      gain: 0.9 + 0.4 * load, attack: 0.002, tau: 0.05 + 0.04 * load, color: "pink" });
    addNoise(b, { at: 0.02, dur: 0.3, type: "bandpass",
      f0: 3000 - 900 * load, f1: 900, q: 0.8,
      gain: 0.3 - 0.14 * load, attack: 0.01, tau: 0.09 }); /* štrk: ľahký ostrejší, ťažký tupší */
    /* bez štrkových klepnutí po dopade */
  }
  if (load > 0.35) /* dunenie zeme pod ťažkým mechom */
    addNoise(b, { at: 0.04, dur: 0.55 + 0.4 * load, f0: 95, f1: 42,
      gain: 0.55 * load, attack: 0.03, tau: 0.3, color: "brown" });
  /* kĺb a hydraulika pri prenose váhy */
  addTone(b, { type: "saw", at: 0.03, dur: 0.34 + 0.18 * load,
    f0: dspRnd(58, 66) - 18 * load, f1: 42 - 10 * load,
    sweepTau: 0.2, gain: 0.2 + 0.25 * load, attack: 0.05, tau: 0.16,
    ff: 380 - 140 * load });
  addMetal(b, { at: 0.01, base: dspRnd(225, 265) - 125 * load,
    dur: 0.13 + 0.14 * load, gain: 0.1 + 0.14 * load,
    ratios: [1, 2.4, 4.2], gains: [1, 0.5, 0.24] });
  saturate(b, 1.5 + 0.5 * load);
  return finish(b, 0.94);
}
function rGearClick() { /* zub prevodu / západka: nízke kovové cvaknutie */
  var b = mkArr(0.14);
  addNoise(b, { dur: 0.05, f0: 1100, f1: 320, gain: 0.85, attack: 0.0005, tau: 0.013, color: "pink" });
  addTone(b, { dur: 0.1, f0: dspRnd(135, 165), f1: 74, sweepTau: 0.025,
    gain: 0.8, attack: 0.0005, tau: 0.028 });
  addMetal(b, { base: dspRnd(290, 370), dur: 0.07, gain: 0.16,
    ratios: [1, 2.8], gains: [1, 0.4] });
  saturate(b, 1.6);
  return finish(b, 0.9);
}
function rClunk() { /* zmena smeru veže: vôľa v prevodoch */
  var b = mkArr(0.32);
  addNoise(b, { dur: 0.12, f0: 750, f1: 180, gain: 0.95, attack: 0.001, tau: 0.035, color: "pink" });
  addTone(b, { dur: 0.26, f0: 88, f1: 40, sweepTau: 0.04, gain: 1.05, attack: 0.001, tau: 0.07 });
  addMetal(b, { base: dspRnd(190, 250), dur: 0.24, gain: 0.5,
    ratios: [1, 2.35, 4.1], gains: [1, 0.55, 0.28] });
  saturate(b, 1.7);
  return finish(b, 0.92);
}
/* slučka serv: hlboké hydraulické vrčanie, bez vysokých zložiek.
   4 s, zložky s celým počtom cyklov + crossfade šumu = bezšvová. */
function rServoLoop() {
  var dur = 4, b = mkArr(dur);
  var f0 = 44; /* 176 cyklov za 4 s */
  addTone(b, { dur: dur, f0: f0, gain: 0.95, attack: 0.001, tau: 99, loop: true,
    harm: [[1, 1], [2, 0.62], [3, 0.34], [4, 0.17], [5, 0.08], [7, 0.03]] });
  addTone(b, { dur: dur, f0: f0 * 1.5, gain: 0.3, attack: 0.001, tau: 99, loop: true,
    harm: [[1, 1], [2, 0.4], [3, 0.16]] });
  addNoise(b, { dur: dur, f0: 240, gain: 0.85, attack: 0.001, tau: 99, loop: true, color: "brown" });
  addNoise(b, { dur: dur, type: "bandpass", f0: 310, q: 1.6, gain: 0.3,
    attack: 0.001, tau: 99, loop: true, color: "pink" });
  /* pomalé dýchanie záťaže + crossfade koncov */
  var ch = b.L, fade = Math.floor(0.6 * SR);
  for (var i = 0; i < ch.length; i++) {
    var t = i / SR;
    var swell = 0.82 + 0.18 * Math.sin(2 * Math.PI * 0.5 * t)
                     + 0.07 * Math.sin(2 * Math.PI * 1.25 * t + 1.3);
    ch[i] *= swell;
  }
  for (var j = 0; j < fade; j++) {
    var k = j / fade;
    ch[j] = ch[j] * k + ch[ch.length - fade + j] * (1 - k);
  }
  b.L = ch.slice(0, ch.length - fade); /* skráť o crossfade: bezšvová slučka */
  b.len = b.L.length; b.dur = b.len / SR;
  saturate(b, 1.45);
  return finish(b, 0.9);
}
/* voľnobeh reaktora: sotva citeľné dunenie pod všetkým */
function rIdleLoop() {
  var dur = 4, b = mkArr(dur);
  addTone(b, { dur: dur, f0: 31, gain: 0.8, attack: 0.001, tau: 99, loop: true,
    harm: [[1, 1], [2, 0.5], [3, 0.2], [4, 0.08]] });
  addNoise(b, { dur: dur, f0: 150, gain: 0.7, attack: 0.001, tau: 99, loop: true, color: "brown" });
  var ch = b.L, fade = Math.floor(0.8 * SR);
  for (var i = 0; i < ch.length; i++) {
    var t = i / SR;
    ch[i] *= 0.88 + 0.12 * Math.sin(2 * Math.PI * 0.25 * t + 0.6);
  }
  for (var j = 0; j < fade; j++) {
    var k = j / fade;
    ch[j] = ch[j] * k + ch[ch.length - fade + j] * (1 - k);
  }
  b.L = ch.slice(0, ch.length - fade);
  b.len = b.L.length; b.dur = b.len / SR;
  saturate(b, 1.3);
  return finish(b, 0.85);
}
function renderBank() {
  /* krátke zvuky hneď, dlhé (výbuchy, slučky serv) a ďalšie varianty
     sa dorenderujú na pozadí po jednom — prvé kliknutie nezamrzne hru
     a o sekundu je banka kompletná */
  var syncJobs = [
    ["step", function () { return rStep(false, 0.62); }],
    ["ac", rAC], ["mg", rMG], ["laser", rLaser],
    ["armor", function () { return rArmor(false); }],
    ["armorHeavy", function () { return rArmor(true); }],
    ["stepWater", function () { return rStep(true, 0.62); }],
    ["clang", rClang], ["crunch", rCrunch],
    ["gear", rGearClick], ["clunk", rClunk]
  ];
  var bank = {};
  syncJobs.forEach(function (job) {
    try { bank[job[0]] = [job[1]()]; }
    catch (e) { sndErr = T.audio_zvuk_3 + job[0] + ": " + (e && e.message || e); }
  });
  /* slučky serv a voľnobehu sú čisto basové — render na polovičnej
     vzorkovacej frekvencii, prehliadač si ich prevzorkuje */
  function renderLow(fn) {
    var keep = SR; SR = 13000;
    try { return fn(); } finally { SR = keep; }
  }
  var queue = [
    function () { bank.servoLoop = renderLow(rServoLoop); },
    function () { bank.idleLoop = renderLow(rIdleLoop); },
    function () { bank.ppc = [rPPC()]; },
    function () { bank.explosion = [rExplosion()]; },
    function () { bank.thunder = [rThunder()]; },
    function () { bank.slam = [rSlam()]; },
    function () { bank.mechDown = [rMechDown()]; },
    function () { bank.srm = [rRocket(false)]; },
    function () { bank.lrm = [rRocket(true)]; },
    function () { bank.creak = [rCreak(true)]; },
    function () { bank.creakShort = [rCreak(false)]; },
    function () { bank.step0 = [rStep(false, 0)]; },
    function () { bank.step1 = [rStep(false, 0.3)]; },
    function () { bank.step2 = [rStep(false, 0.62)]; },
    function () { bank.step3 = [rStep(false, 1)]; },
    function () { bank.stepWater0 = [rStep(true, 0)]; },
    function () { bank.stepWater1 = [rStep(true, 0.3)]; },
    function () { bank.stepWater2 = [rStep(true, 0.62)]; },
    function () { bank.stepWater3 = [rStep(true, 1)]; },
    function () { bank.hitCockpit = [rHitZone("cockpit")]; },
    function () { bank.hitBack = [rHitZone("back")]; },
    function () { bank.hitWeaponSide = [rHitZone("weapon")]; },
    function () { bank.hitLeg = [rHitZone("leg")]; },
    function () { bank.hitNear = [rHitZone("near")]; },
    function () { bank.hitExtra = [rHitZone("extra")]; },
    function () { bank.rocketLoad = [rRocketLoad(true)]; },
    function () { bank.rocketReady = [rRocketReady(true)]; },
    function () { bank.hitLaser = [rHitWeapon("laser")]; },
    function () { bank.hitAc = [rHitWeapon("ac10")]; },
    function () { bank.hitMg = [rHitWeapon("mg")]; },
    function () { bank.hitPpc = [rHitWeapon("ppc")]; },
    function () { bank.hitSrm = [rHitWeapon("srm")]; },
    function () { bank.hitLrm = [rHitWeapon("lrm")]; }
  ];
  var extra = [
    ["step", 3, function () { return rStep(false, 0.62); }],
    ["step0", 2, function () { return rStep(false, 0); }],
    ["step1", 2, function () { return rStep(false, 0.3); }],
    ["step2", 2, function () { return rStep(false, 0.62); }],
    ["step3", 2, function () { return rStep(false, 1); }],
    ["ac", 3, rAC], ["mg", 3, rMG], ["laser", 2, rLaser],
    ["armor", 3, function () { return rArmor(false); }],
    ["explosion", 2, rExplosion],
    ["stepWater", 2, function () { return rStep(true, 0.62); }],
    ["stepWater0", 1, function () { return rStep(true, 0); }],
    ["stepWater1", 1, function () { return rStep(true, 0.3); }],
    ["stepWater2", 1, function () { return rStep(true, 0.62); }],
    ["stepWater3", 1, function () { return rStep(true, 1); }],
    ["hitCockpit", 1, function () { return rHitZone("cockpit"); }],
    ["hitBack", 1, function () { return rHitZone("back"); }],
    ["hitWeaponSide", 1, function () { return rHitZone("weapon"); }],
    ["hitLeg", 1, function () { return rHitZone("leg"); }],
    ["hitNear", 1, function () { return rHitZone("near"); }],
    ["hitExtra", 1, function () { return rHitZone("extra"); }],
    ["rocketLoad", 1, function () { return rRocketLoad(false); }],
    ["rocketReady", 1, function () { return rRocketReady(false); }],
    ["hitLaser", 1, function () { return rHitWeapon("laser"); }],
    ["hitAc", 1, function () { return rHitWeapon("ac10"); }],
    ["hitMg", 1, function () { return rHitWeapon("mg"); }],
    ["hitPpc", 1, function () { return rHitWeapon("ppc"); }],
    ["hitSrm", 1, function () { return rHitWeapon("srm"); }],
    ["hitLrm", 1, function () { return rHitWeapon("lrm"); }],
    ["ppc", 1, rPPC],
    ["srm", 1, function () { return rRocket(false); }],
    ["lrm", 1, function () { return rRocket(true); }],
    ["armorHeavy", 2, function () { return rArmor(true); }],
    ["clang", 2, rClang], ["crunch", 2, rCrunch],
    ["gear", 3, rGearClick], ["clunk", 1, rClunk],
    ["creak", 1, function () { return rCreak(true); }],
    ["creakShort", 2, function () { return rCreak(false); }],
    ["slam", 1, rSlam], ["mechDown", 1, rMechDown]
  ];
  extra.forEach(function (job) {
    for (var i = 0; i < job[1]; i++)
      queue.push((function (j) {
        return function () { if (bank[j[0]]) bank[j[0]].push(j[2]()); };
      })(job));
  });
  (function next() {
    var job = queue.shift();
    if (!job) return;
    try { job(); } catch (e) { /* zvuk navyše nie je kritický */ }
    setTimeout(next, 16);
  })();
  return bank;
}

/* ---------- verejné zvukové funkcie (rovnaké API ako predtým) ---------- */
function noiseBurst(dur, freq, gain) {
  if (!audio()) return;
  playBuf(pick(SND.crunch), { gain: gain, rate: Math.max(0.5, freq / 800), wet: 0.1 });
}
function thump(freq, dur, gain) {
  if (!audio()) return;
  playBuf(pick(SND.step), { gain: gain, rate: Math.max(0.6, freq / 60), wet: 0.15 });
}
/* Každá zbraň má vlastný zvuk a level (Mk I/II/III = 0/1/2) ho
   mierne modifikuje: energetické zbrane s vyšším levelom ostrejšie
   a vyššie (laser) resp. hlbšie a ťažšie (PPC), balistika a rakety
   hlbšie a silnejšie, guľomet rýchlejšie. Mk II/III dostane navyše
   tichú vrstvu — harmonickú pri laseri, sub-dunenie pri ostatných
   (okrem guľometu, tam by pri kadencii mudlilo). */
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
  ac10:  { hear: 520, ref: 56, ownGain: 1.16, farGain: 1.12, darkDist: 125, darkFloor: 520 },
  lrm:   { hear: 560, ref: 60, ownGain: 1.05, farGain: 1.06, darkDist: 115, darkFloor: 560 },
  ppc:   { hear: 640, ref: 70, ownGain: 1.2,  farGain: 1.26, darkDist: 145, darkFloor: 470 }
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
    dark = type === "laser" || type === "mg" ? 14500 : 11800;
    wet = type === "ppc" ? 0.16 : type === "laser" || type === "mg" ? 0.05 : 0.1;
    rate = type === "mg" ? 1.05 : type === "laser" ? 1.04 : type === "ac10" ? 0.95 : 1;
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
  var buf = type === "laser" ? pick(SND.laser) : type === "ppc" ? pick(SND.ppc)
    : type === "mg" ? pick(SND.mg) : type === "srm" || type === "lrm" ? pick(SND[type])
    : pick(SND.ac);
  gain *= lp.gain * (opts.gainMul || 1);
  rate *= lp.rate * jit(type === "mg" ? 0.05 : 0.025);
  dark = Math.min(16000, dark * lp.dark);
  playBuf(buf, { gain: gain, pan: sp.pan, dark: dark, wet: wet, rate: rate,
    at: own && opts.slot != null ? steadyAt(opts.slot, WEAPONS[type].cd) : 0 });
  if (own) {
    /* vlastný laser: len tichý výboj kondenzátora nad syčaním */
    if (type === "laser") tone(920, 0.16, "sine", 0.02, 460);
    /* ťažká vlastná zbraň kopne do trupu — dunenie cítiš cez pancier */
    else if (type === "ac10" || type === "ppc" || type === "lrm" || type === "srm")
      playBuf(pick(SND.step), { gain: type === "ppc" ? 0.42 : type === "ac10" ? 0.36 : 0.26,
        pan: sp.pan * 0.6, dark: 1500, wet: 0.06, rate: 0.44 });
  }
  if (lp.level > 0 && buf) {
    if (type === "laser")
      playBuf(buf, { gain: gain * 0.14 * lp.level, pan: sp.pan,
        dark: Math.min(16000, dark * 1.5), wet: wet, rate: rate * 1.5 });
    else if (type !== "mg")
      playBuf(pick(SND.step), { gain: (0.1 + 0.09 * lp.level)
          * (own ? 1 : gain / Math.max(0.01, prof.farGain))
          * (type === "ppc" ? 1.3 : 1),
        pan: sp.pan, dark: 2400, wet: wet + 0.05, rate: 0.52 });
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
    dark: Math.min(sp.dark, 8200 - size * 42),
    wet: Math.min(0.85, sp.wet + 0.1 + size / 300),
    rate: clamp(1.2 - size / 170, 0.6, 1.16),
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
      dark: pos ? sp.dark : 11000, wet: sp.wet, rate: jit(0.07) });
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
    playBuf(pick(SND.explosion), { gain: 0.45, pan: pan, dark: 7200, wet: 0.3, rate: 1.06 * jit(0.03), bus: hitBus });
    playBuf(pick(SND.armorHeavy), { gain: 0.6, pan: pan, dark: 11000, wet: 0.16, rate: jit(0.07), bus: hitBus });
    if (o.extra || o.zone === "back" || o.zone === "cockpit")
      playBuf(pick(SND.hitExtra), { gain: 0.85, pan: pan, dark: 9000, wet: 0.14, rate: jit(0.03), bus: hitBus });
    return;
  }
  var keys = { laser: "hitLaser", ac10: "hitAc", mg: "hitMg",
    ppc: "hitPpc", srm: "hitSrm", lrm: "hitLrm", ram: "slam" };
  var key = keys[type];
  if (!key || !SND[key]) { sndArmorHit(null, o.heavy); return; }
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
    pan: pan, dark: o.zone === "back" ? 7500 : 12500,
    wet: 0.12 + lp.level * 0.03, rate: lp.rate * jit(0.03), bus: hitBus });
  duck(1 - 0.4 * Math.min(1, base));
  var zoneKey = { cockpit: "hitCockpit", back: "hitBack",
    weapon: "hitWeaponSide", leg: "hitLeg" }[o.zone];
  if (zoneKey && SND[zoneKey]) {
    var zg = { cockpit: 0.8, back: 0.9, weapon: 0.62, leg: 0.68 }[o.zone];
    playBuf(pick(SND[zoneKey]), { gain: zg * (o.heavy ? 1.12 : 1),
      pan: zonePan, dark: o.zone === "cockpit" ? 14000 : 9500,
      wet: 0.1, rate: jit(0.04), bus: hitBus });
  }
  if (o.extra && SND.hitExtra)
    playBuf(pick(SND.hitExtra), { gain: 0.82, pan: pan * 0.7,
      dark: 8200, wet: 0.16, rate: 0.94 * jit(0.03), bus: hitBus });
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
  var prof = { laser: [0.16, 1.65, 9500], mg: [0.34, 1.25, 8000],
    srm: [0.85, 0.85, 6000], lrm: [0.95, 0.78, 5200],
    ac10: [0.8, 0.82, 5600], ppc: [1.0, 0.72, 4800] }[type] || [0.7, 0.9, 6000];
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
  if (!zoneKey || !SND[zoneKey]) return;
  var fade = 1 - sp.dist / hear;
  playBuf(pick(SND[zoneKey]), {
    gain: 0.55 * sp.gain * (0.3 + 0.7 * fade) * (rear || zone === "head" ? 1.25 : 1),
    pan: sp.pan, dark: Math.min(sp.dark, zone === "head" ? 12000 : 8000),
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
  if (!buf) return;
  if (pos) {
    var sp = spatial(pos);
    if (sp.dist > 170) return;
    playBuf(buf, { gain: (ready ? 0.3 : 0.42) * sp.gain * (1 - sp.dist / 220),
      pan: sp.pan, dark: Math.min(sp.dark, 5200), wet: sp.wet,
      rate: (long ? 0.92 : 1.08) * jit(0.03) });
  } else {
    playBuf(buf, { gain: ready ? 0.5 : 0.58, pan: pan || 0,
      dark: 9000, wet: 0.06, rate: (long ? 0.92 : 1.1) * jit(0.03) });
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
function sndCrunch(pos, size) {
  if (!audio()) return;
  if (size) { /* zničenie / kolaps: veľkosť a vzdialenosť ako výbuch */
    var bp = boomParams(pos, size);
    if (!bp) return;
    playBuf(pick(SND.crunch), { gain: 0.8 * bp.gain, pan: bp.pan,
      dark: bp.dark, wet: bp.wet, rate: bp.rate * 1.08 * jit(0.05), at: bp.at });
    return;
  }
  var sp = spatial(pos);
  playBuf(pick(SND.crunch), { gain: 0.75 * sp.gain, pan: sp.pan,
    dark: sp.dark, wet: sp.wet, rate: jit(0.06) });
}
function sndFallCreak(pos) {
  if (!audio()) return;
  var sp = spatial(pos);
  playBuf(pick(SND.creak), { gain: 0.8 * sp.gain, pan: sp.pan,
    dark: sp.dark, wet: sp.wet + 0.05, rate: jit(0.03) });
}
function sndGroundSlam(pos, tons) {
  if (!audio()) return;
  var bp = boomParams(pos, tons || 55);
  if (!bp) return;
  playBuf(pick(SND.slam), { gain: 1.05 * bp.gain, pan: bp.pan,
    dark: bp.dark, wet: bp.wet, rate: bp.rate * jit(0.03), at: bp.at });
}
function sndMechDown(pos, tons) {
  if (!audio()) return;
  var bp = boomParams(pos, tons || 55);
  if (!bp) return;
  playBuf(pick(SND.mechDown), { gain: 0.95 * bp.gain, pan: bp.pan,
    dark: bp.dark, wet: bp.wet, rate: bp.rate * jit(0.03), at: bp.at });
}
/* Kroky podľa mecha: LOCUST ľahký a mierny, JENNER o niečo ťažší,
   WOLVERINE plný, BATTLEMASTER ťažký a dunivý (vlastný buffer +
   sub-dunenie). Beh (runAmt 0..1) je tvrdší, ostrejší a hlasnejší
   dopad s vrstvou štrku/čľapnutia navyše; kadenciu zrýchľuje
   samotná chôdza. Čupnutie kroky stlmí, poškodené nohy krívajú aj
   zvukom (striedanie silnejšej a slabšej nohy). */
function stepProfile(def) {
  var table = {
    locust:       { i: 0, gain: 0.52, rate: 1.16, dark: 6800, wet: 0.08, sub: 0 },
    jenner:       { i: 1, gain: 0.74, rate: 1.05, dark: 7800, wet: 0.11, sub: 0.07 },
    wolverine:    { i: 2, gain: 1.0,  rate: 0.93, dark: 8600, wet: 0.16, sub: 0.2 },
    battlemaster: { i: 3, gain: 1.42, rate: 0.76, dark: 5200, wet: 0.24, sub: 0.36 }
  };
  if (def && table[def.id]) return table[def.id];
  var tons = (def && def.tons) || 55;
  return { i: tons <= 25 ? 0 : tons <= 45 ? 1 : tons <= 70 ? 2 : 3,
    gain: 0.45 + tons / 70, rate: 1.24 - tons / 180,
    dark: 8200 - tons * 35, wet: 0.06 + tons / 400,
    sub: clamp((tons - 30) / 90, 0, 0.55) };
}
var stepPanSide = 1;
function sndStep(vol, inWater, runAmt) {
  if (!audio()) return;
  stepPanSide = -stepPanSide;
  var prof = stepProfile(playerDef);
  var run = clamp(runAmt || 0, 0, 1);
  var crouch = (typeof G !== "undefined" && G) ? (G.crouchAmt || 0) : 0;
  var limp = (typeof G !== "undefined" && G) ? (G.legWear || 0) : 0;
  var legMul = limp > 0.3 && stepPanSide < 0 ? 1 - 0.3 * limp : 1;
  var buf = pick(SND[(inWater ? "stepWater" : "step") + prof.i])
    || pick(inWater ? SND.stepWater : SND.step);
  var gain = prof.gain * (0.35 + 0.65 * Math.min(1, vol))
    * (1 + 0.42 * run) * (1 - 0.32 * crouch) * legMul;
  var rate = prof.rate * (0.8 + 0.2 * Math.min(1, vol))
    * (1 + 0.09 * run) * jit(0.03); /* pomalý krok = pomalší, hlbší dopad */
  playBuf(buf, { gain: gain, pan: stepPanSide * 0.1,
    dark: Math.min(12000, prof.dark * (1 + 0.4 * run) * (inWater ? 1.25 : 1)),
    wet: prof.wet * (1 - 0.3 * run), rate: rate });
  if (prof.sub > 0) /* dunenie zeme, hlavne BattleMaster */
    playBuf(pick(SND.step), { gain: prof.sub * (0.4 + 0.6 * Math.min(1, vol))
        * (1 + 0.3 * run) * legMul,
      pan: stepPanSide * 0.08, dark: 2600, wet: prof.wet + 0.08, rate: 0.52 });
  if (run > 0.15) /* beh: ostrejší štrk / väčšie čľapnutie */
    playBuf(pick(inWater ? SND.stepWater : SND.crunch),
      { gain: (inWater ? 0.24 : 0.1) * run * prof.gain,
        pan: stepPanSide * 0.16, dark: inWater ? 9000 : 5200,
        wet: 0.08, rate: inWater ? 1.3 : 1.45 });
}
/* Kroky nepriateľa: rovnaké profily, ale priestorovo — ťažký mech
   počuť dunieť oveľa ďalej než skauta, za dosahom ticho. */
function sndEnemyStep(e, speed) {
  if (!audio() || !e || !e.def) return;
  var prof = stepProfile(e.def);
  var inWater = isWater(e.x, e.z);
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
  var buf = pick(SND[(inWater ? "stepWater" : "step") + prof.i])
    || pick(inWater ? SND.stepWater : SND.step);
  playBuf(buf, { gain: gain, pan: sp.pan,
    dark: Math.min(sp.dark, prof.dark * (1 + 0.3 * run)),
    wet: Math.min(0.7, sp.wet + prof.wet * 0.5),
    rate: prof.rate * (0.82 + 0.18 * Math.min(1, vol)) * (1 + 0.08 * run) * jit(0.03) });
  if (prof.sub > 0)
    playBuf(pick(SND.step), { gain: gain * prof.sub * 0.8, pan: sp.pan,
      dark: 2400, wet: Math.min(0.7, sp.wet + 0.1), rate: 0.52 });
}
/* ---------- servá veže: analógová krivka, nie vypínač ----------
   Slučka hlbokého hydraulického vrčania beží stále; jej hlasitosť,
   výška (playbackRate) a otvorenie lowpassu plynule sledujú
   vyhladenú rýchlosť otáčania. Nábeh je rýchlejší než doznievanie,
   takže pri zastavení zvuk prirodzene dohasína a pri jemnom
   mierení len ticho vrčí. Ťažší mech = nižšia výška, pomalší
   nábeh, väčšia záťaž. K tomu cvakanie prevodov podľa prejdeného
   uhla (hlasitosť tiež podľa rýchlosti), občasné škrípanie pri
   rýchlom otáčaní a tupé klepnutie pri zmene smeru. */
var servoPrevYaw = 0, servoPrevPitch = 0;
var servoSpeed = 0;        /* vyhladená rýchlosť otáčania 0..1 */
var servoVelYaw = 0;       /* vyhladená uhlová rýchlosť (znamienko = smer) */
var servoGearAcc = 0;      /* akumulovaný uhol pre cvakanie prevodov */
var servoCreakT = 0;
function updateServo(dt) {
  if (!AC || !SND) return;
  if (!SND.servoLoop || !SND.idleLoop) { /* slučky sa ešte renderujú */
    servoPrevYaw = servoYawNow(); servoPrevPitch = servoPitchNow();
    return;
  }
  if (!servoNodes) {
    var src = AC.createBufferSource();
    src.buffer = SND.servoLoop; src.loop = true;
    var lp = AC.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 260; lp.Q.value = 0.6;
    var g = AC.createGain(); g.gain.value = 0;
    src.connect(lp); lp.connect(g); g.connect(sfxBus);
    var send = AC.createGain(); send.gain.value = 0.1;
    g.connect(send); send.connect(verbIn);
    src.start();
    var idle = AC.createBufferSource();
    idle.buffer = SND.idleLoop; idle.loop = true;
    /* voľnobeh reaktora má byť len cítiť ako dunenie, nie počuť ako
       šum: nízky lowpass odreže syčivú zložku slučky a zisk je malý */
    var ilp = AC.createBiquadFilter();
    ilp.type = "lowpass"; ilp.frequency.value = 165; ilp.Q.value = 0.5;
    var ig = AC.createGain(); ig.gain.value = 0;
    idle.connect(ilp); ilp.connect(ig); ig.connect(sfxBus);
    idle.start();
    servoNodes = { src: src, lp: lp, gain: g, idle: idle, idleGain: ig };
    servoPrevYaw = servoYawNow(); servoPrevPitch = servoPitchNow();
  }
  dt = Math.max(0.001, Math.min(0.1, dt || 0.016));
  var dYaw = servoYawNow() - servoPrevYaw;
  var dPitch = servoPitchNow() - servoPrevPitch;
  servoPrevYaw = servoYawNow(); servoPrevPitch = servoPitchNow();
  var tons = (typeof playerDef !== "undefined" && playerDef) ? playerDef.tons : 55;
  var load = Math.max(0, Math.min(1, (tons - 20) / 65)); /* 0 scout .. 1 BattleMaster */
  var rawSpeed = Math.hypot(dYaw, dPitch) / dt;          /* rad/s */
  var target = servoRunning()
    ? Math.min(1, rawSpeed / 0.85) : 0;
  /* analógové vyhladenie: nábeh podľa záťaže, dlhšie doznievanie */
  var tau = target > servoSpeed ? 0.1 + load * 0.14 : 0.42;
  servoSpeed += (target - servoSpeed) * (1 - Math.exp(-dt / tau));
  if (servoSpeed < 0.0005 && target === 0) servoSpeed = 0;
  var k = servoSpeed;
  var t = AC.currentTime;
  /* plynulá krivka hlasitosti a výšky — žiadne skoky */
  var gain = (0.045 + load * 0.03) * Math.pow(k, 1.5) * 2.4;
  servoNodes.gain.gain.setTargetAtTime(gain, t, 0.05);
  servoNodes.src.playbackRate.setTargetAtTime(
    (0.86 - load * 0.16) * (0.72 + 0.58 * k), t, 0.09);
  servoNodes.lp.frequency.setTargetAtTime(230 + 620 * k, t, 0.09);
  /* voľnobeh reaktora: nabehne po štarte, výška jemne s teplom */
  var idleOn = servoRunning() ? 1 : 0;
  servoNodes.idleGain.gain.setTargetAtTime(0.02 * idleOn, t, 0.6);
  servoNodes.idle.playbackRate.setTargetAtTime(
    1 + Math.min(0.12, ((typeof G !== "undefined" && G) ? G.heat : 0) * 0.0012), t, 0.4);
  /* cvakanie prevodov podľa prejdeného uhla — zámerne tiché, tupé a
     riedke: predtým každých 0,14 rad hlasné klopkanie znelo ako
     kladivko na drevo a nebolo jasné, čo znamená. Teraz je to len
     jemný mechanický šum pod vrčaním serv, pri pomalom mierení
     vôbec. */
  /* cvakanie prevodov je preč úplne: aj tiché a riedke znelo pri
     mierení počas paľby ako kladivko na drevo. Servá hovoria len
     plynulým vrčaním slučky podľa rýchlosti otáčania. */
  servoGearAcc = 0;
  /* zmena smeru pod záťažou: vôľa v prevodoch klepne */
  var velYaw = dYaw / dt;
  if (servoVelYaw * velYaw < 0 && Math.abs(servoVelYaw) > 0.3 && k > 0.22)
    playBuf(pick(SND.clunk), { gain: 0.03 + 0.07 * k, dark: 1100,
      wet: 0.08, rate: (0.85 - load * 0.15) * jit(0.05) });
  servoVelYaw += (velYaw - servoVelYaw) * (1 - Math.exp(-dt / 0.09));
  /* pomalé škrípanie konštrukcie pri rýchlom otáčaní ťažkej veže */
  servoCreakT -= dt;
  if (k > 0.55 && servoCreakT <= 0 && Math.random() < dt * 0.5) {
    servoCreakT = dspRnd(1.2, 2.6);
    playBuf(pick(SND.creakShort), { gain: 0.09 * k * (0.6 + load * 0.7),
      pan: dspRnd(-0.25, 0.25), dark: 2600, wet: 0.1,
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
/* nekonečný šum pre teplo a dážď: alpha blízko 0 = tmavý, blízko 1 = biely */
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
/* hrom: čím ďalej blesk udrel, tým neskôr, tichšie a temnejšie */
function sndThunder(pos) {
  if (!audio()) return;
  var sp = spatial(pos), far = clamp(sp.dist / 450, 0, 1);
  playBuf(pick(SND.thunder), { gain: 1.1 - 0.75 * far, pan: sp.pan * 0.7, dark: 9000 - 7800 * Math.sqrt(far),
    wet: 0.2 + 0.3 * far, rate: jit(0.12), at: sp.dist / 343 });
}
/* dážď: šum podľa sily, v kokpite tlmený; šmyk hráčovho mecha je počuť */
var rainNodes = null;
function updateRainSound() {
  if (!AC || !SND || sndMuted) return;
  var on = typeof G !== "undefined" && G && G.running && !G.paused && !G.over;
  var rain = on && hazeNow().rain || 0;
  if (!rainNodes) {
    if (!rain) return;
    try {
      rainNodes = { fall: noiseLayer(noiseLoop(0.8, 1), "lowpass", 6000, 0.4, 1.3),
        drum: noiseLayer(noiseLoop(0.3, 1.9), "lowpass", 420, 0.5, 0.9),
        skid: noiseLayer(noiseLoop(0.5, 1.5), "bandpass", 620, 0.7, 0.8) };
    } catch (e) { rainNodes = { dead: true }; }
  }
  if (rainNodes.dead) return;
  var t = AC.currentTime, inside = on && G.camMode === 2;
  rainNodes.fall.g.gain.setTargetAtTime(0.13 * rain, t, 0.3);
  rainNodes.fall.f.frequency.setTargetAtTime(inside ? 1500 : 6000, t, 0.1);
  rainNodes.drum.g.gain.setTargetAtTime((inside ? 0.16 : 0.07) * rain, t, 0.3);
  rainNodes.skid.g.gain.setTargetAtTime(
    on ? 0.3 * smooth01(((G.skid || 0) - 0.6) / 4) : 0, t, 0.08);
}
var heatNodes = null;
function smooth01(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
function updateHeatSound(dt) {
  if (!AC || !SND || sndMuted) return;
  if (!heatNodes) {
    try {
      var darkBuf = noiseLoop(0.35, 1.9);   /* hučanie: mäkký tmavý šum */
      var brightBuf = noiseLoop(0.92, 1.05); /* para: skoro biely šum */
      var hum = noiseLayer(darkBuf, "lowpass", 260, 0.6, 1);
      var mid = noiseLayer(brightBuf, "bandpass", 1050, 0.8, 1.23);
      var hiss = noiseLayer(brightBuf, "bandpass", 3600, 0.65, 1.61);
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
  /* prehriaty OFFLINE: pretlak píska, kým reaktor nevychladne —
     stav počuješ aj bez pozerania na pruh, aj keď teplo už klesá */
  if (inGame && G.overheated) {
    hissK = Math.max(hissK, 0.85);
    whistleK = Math.max(whistleK, 0.8);
  }
  var t = AC.currentTime;
  heatNodes.hum.g.gain.setTargetAtTime(0.24 * humK, t, 0.22);
  heatNodes.hum.f.frequency.setTargetAtTime(220 + 340 * humK + 200 * hissK, t, 0.25);
  heatNodes.mid.g.gain.setTargetAtTime(
    0.20 * Math.pow(hissK, 1.3) + 0.06 * whistleK, t, 0.2);
  heatNodes.mid.f.frequency.setTargetAtTime(
    850 + 700 * hissK + 450 * whistleK, t, 0.25);
  heatNodes.hiss.g.gain.setTargetAtTime(
    0.27 * hissK + 0.16 * whistleK, t, 0.2);
  heatNodes.hiss.f.frequency.setTargetAtTime(
    3000 + 2600 * hissK + 1400 * whistleK, t, 0.25);
  var wGain = Math.pow(whistleK, 1.4);
  heatNodes.whistles.forEach(function (w, i) {
    w.og.gain.setTargetAtTime((i === 0 ? 0.115 : 0.045) * wGain, t, 0.12);
    w.osc.frequency.setTargetAtTime((950 + 800 * whistleK) * w.mult, t, 0.14);
  });
}
function sndUpg(){tone(520,.08,"square",.08); setTimeout(function(){tone(880,.1,"square",.08);},70);}
function sndLaser(){sndWeapon("laser",null);}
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

/* zvuk štartu reaktora: stúpajúce vrčanie + cvaknutie na konci,
   priestorovo podľa vzdialenosti (pos=null = vlastný mech) */
function sndReactorStart(pos) {
  var ac = audio(); if (!ac) return;
  var sp = spatial(pos || null);
  var g0 = (pos ? 0.16 * sp.gain + 0.02 : 0.11);
  var t0 = ac.currentTime;
  var lp = ac.createBiquadFilter(); lp.type = "lowpass";
  lp.frequency.setValueAtTime(420, t0);
  lp.frequency.exponentialRampToValueAtTime(1600, t0 + 1.5);
  var gn = ac.createGain();
  gn.gain.setValueAtTime(0.0001, t0);
  gn.gain.exponentialRampToValueAtTime(g0, t0 + 0.25);
  gn.gain.setValueAtTime(g0, t0 + 1.25);
  gn.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.65);
  lp.connect(gn);
  var tail = gn;
  if (sp.pan && ac.createStereoPanner) {
    var pn = ac.createStereoPanner(); pn.pan.value = sp.pan;
    gn.connect(pn); tail = pn;
  }
  tail.connect(sfxBus || ac.destination);
  [[52, 215, "sawtooth", 1], [104, 430, "sine", 0.45]].forEach(function (cfg) {
    var o = ac.createOscillator(); o.type = cfg[2];
    o.frequency.setValueAtTime(cfg[0], t0);
    o.frequency.exponentialRampToValueAtTime(cfg[1], t0 + 1.5);
    var og = ac.createGain(); og.gain.value = cfg[3];
    o.connect(og); og.connect(lp);
    o.start(t0); o.stop(t0 + 1.7);
  });
  setTimeout(function () {
    if (SND && SND.clunk) playBuf(pick(SND.clunk),
      { gain: (pos ? 0.5 * sp.gain + 0.05 : 0.35), pan: sp.pan, dark: 1400, wet: 0.08 });
  }, 1380);
}
function sndRamImpact(point, power, playerInvolved) {
  if (!audio() || !point) return;
  var sp = spatial(point);
  if (sp.dist > 240) return;
  var k = clamp(power / 45, 0.25, 1.3);
  playBuf(pick(SND.clang), { gain: 0.85 * k * sp.gain, pan: sp.pan,
    dark: Math.min(sp.dark, 9000), wet: sp.wet, rate: 0.82 * jit(0.05) });
  /* hráčov vlastný zásah už hrá slam cez sndHitByWeapon("ram") */
  if (!playerInvolved)
    playBuf(pick(SND.slam), { gain: 0.95 * k * sp.gain, pan: sp.pan,
      dark: Math.min(sp.dark, 5200), wet: sp.wet, rate: 0.9 * jit(0.04) });
  if (power > 26)
    playBuf(pick(SND.crunch), { gain: 0.5 * k * sp.gain, pan: sp.pan,
      dark: Math.min(sp.dark, 6500), wet: sp.wet, rate: 0.85 * jit(0.05) });
}

/* ============================================================
   STEEL LEGION '89 — js/loading.js
   Sťahovanie modelov a úvodná obrazovka s pásikom a hudbou (tú hrá audio.js).
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).

   Modely sú zbalené: assets/models/<skupina>/<meno>.glb.gz. Vnútri .glb
   ostáva meno textúry s príponou .png, na serveri je rovnaký obrázok
   ako bezstratový .webp. Každý súbor sa stiahne práve raz.
   ============================================================ */
"use strict";
var LOAD_SIZE = 15281944;    /* bajty, ktoré sa stiahnu pred hangárom; nové číslo napíše testovacia verzia do konzoly */
var LOAD_STALL = 200;        /* desatiny sekundy bez jediného bajtu: spojenie je mŕtve, hrá sa s tým, čo prišlo */
var loading = { got: 0, idle: 0, stop: new AbortController(), pictures: {} };
loading.done = new Promise(function (ok) { loading.finish = ok; });

/* stiahne súbor a po kúskoch ho pripočítava do pásika; jeden výpadok odpustí */
function loadFile(url) {
  function once() {
    var mine = 0, parts = [];
    return fetch(url, { signal: loading.stop.signal }).then(function (r) {
      if (!r.ok) throw new Error(r.status + " " + url);
      var reader = r.body.getReader();
      function next() {
        return reader.read().then(function (s) {
          if (s.done) return new Blob(parts);
          parts.push(s.value); mine += s.value.length;
          loading.got += s.value.length; loading.idle = 0;
          return next();
        });
      }
      return next();
    }).catch(function (err) { loading.got -= mine; throw err; });
  }
  return once().catch(function (err) {
    if (loading.stop.signal.aborted) throw err;
    return once();
  });
}
/* niektoré servery .gz rozbalia samy, preto rozhoduje začiatok súboru */
function unpack(blob) {
  return blob.slice(0, 2).arrayBuffer().then(function (b) {
    var m = new Uint8Array(b);
    if (m[0] !== 0x1f || m[1] !== 0x8b) return blob.arrayBuffer();
    return new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  });
}
/* model z assets/models/<dir><name>.glb.gz; volajúci si chybu ošetrí sám */
function loadModel(dir, name) {
  return loadFile(MODEL_DIR + dir + name + ".glb.gz" + MODEL_VER).then(unpack).then(function (data) {
    return B.SceneLoader.LoadAssetContainerAsync(MODEL_DIR + dir, new Uint8Array(data), scene, null, ".glb", name + ".glb");
  });
}
B.SceneLoader.OnPluginActivatedObservable.add(function (loader) {
  loader.preprocessUrlAsync = function (url) {
    var p = loading.pictures;
    return p[url] || (p[url] = loadFile(url.replace(/\.png$/, ".webp") + MODEL_VER).then(function (b) { return URL.createObjectURL(b); }));
  };
});

/* ---------- úvodná obrazovka ---------- */
function drawProgress() {
  var part = Math.min(1, loading.got / LOAD_SIZE);
  function mb(n) { return (n / 1e6).toFixed(1).replace(".", T.decimal); }
  document.getElementById("splashFill").style.width = part * 100 + "%";
  document.getElementById("splashPart").textContent = Math.floor(part * 100) + T.percent;
  document.getElementById("splashSize").textContent = mb(Math.min(loading.got, LOAD_SIZE)) + " / " + mb(LOAD_SIZE) + " MB";
}
loading.timer = setInterval(function () {
  drawProgress();
  if (++loading.idle > LOAD_STALL) loading.stop.abort();
}, 100);
function endLoading() {
  clearInterval(loading.timer);
  if (TEST_BUILD && testParam("stary") === null && loading.got !== LOAD_SIZE && window.console) console.warn("LOAD_SIZE má byť " + loading.got);
  loading.got = Math.max(loading.got, LOAD_SIZE); drawProgress();
  Object.keys(loading.pictures).forEach(function (k) {
    loading.pictures[k].then(URL.revokeObjectURL, function () {});
  });
  var s = document.getElementById("splash");
  s.classList.add("gone");
  setTimeout(function () { s.remove(); }, 700);
  loading.over = true; loading.finish(); syncMusic();
}

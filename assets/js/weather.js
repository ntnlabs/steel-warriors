/* ============================================================
   POČASIE POČAS MISIE
   Každé počasie chvíľu vydrží, potom sa žrebuje znova s rovnakými šancami
   ako na začiatku (HAZES v data.js). Zmena je plynulá: G.weather.now sú
   práve platné hodnoty a číta ich všetko, čo od počasia závisí — obloha,
   opar, dážď, zvuk, šmyk, chladenie aj senzory oboch strán.
   Pred dažďom sa najprv zatiahne, po daždi sa vyjasní až nakoniec.
   Zem mokne a schne pomalšie: kým sa leskne, tak sa aj šmýka.
   ============================================================ */
/* sekundy: výdrž (v testovacej verzii krátka, nech sa dá skúšať) a prechod */
var WEATHER_HOLD = TEST_BUILD ? [60, 180] : [180, 420], WEATHER_SHIFT = [40, 70];
var SOAK_TIME = 25, DRY_TIME = 75;                      /* za koľko zem premokne a uschne */
var weatherTest = (testParam("opar") || "").length > 1; /* ?opar=15: striedať v poradí a rýchlo */

function between(r) { return r[0] + Math.random() * (r[1] - r[0]); }
/* riadok z HAZES doplnený o hodnoty, ktoré sa dajú miešať */
function weatherState(hz) {
  return { hz: hz, fog: hz.fog, mist: hz.mist, sensor: hz.sensor, sight: hz.sight,
    rain: hz.rain || 0, cool: hz.cool || 1, slip: hz.grip ? 1 / hz.grip : 0, cover: between(hz.clouds) };
}
function soaked(rain) { return rain ? 0.5 + 0.5 * rain : 0; }
function startWeather() {
  var st = weatherState(rollHaze(0));
  storm.charge = 0; storm.next = between(BOLT_SPREAD); storm.light = 0; storm.bolts = [];
  return { from: st, to: st, now: Object.assign({}, st), k: 0, t: 0, turn: 0,
    left: weatherTest ? 12 : between(WEATHER_HOLD), span: 0,
    wet: soaked(st.rain), slip: st.slip };
}
function moveWeather(dt) {
  var w = G.weather;
  if (w.span) {
    w.t += dt / w.span;
    if (w.t >= 1) { w.from = w.to; w.t = w.span = 0; w.left = weatherTest ? 12 : between(WEATHER_HOLD); }
  } else if ((w.left -= dt) <= 0) {
    var next = rollHaze(++w.turn);
    if (next === w.from.hz) w.left = between(WEATHER_HOLD);
    else { w.to = weatherState(next); w.t = 0; w.span = weatherTest ? 25 : between(WEATHER_SHIFT); }
  }
  var wetter = w.to.rain - w.from.rain;
  function part(a, b) { return smooth01((w.t - a) / (b - a)); }
  w.k = wetter > 0 ? part(0.35, 1) : wetter < 0 ? part(0, 0.65) : part(0, 1);
  var sky = wetter > 0 ? part(0, 0.5) : wetter < 0 ? part(0.5, 1) : w.k;
  ["fog", "mist", "sensor", "sight", "rain", "cool", "slip", "cover"].forEach(function (key) {
    w.now[key] = w.from[key] + (w.to[key] - w.from[key]) * (key === "cover" ? sky : w.k);
  });
  function follow(v, to, full) {
    return v < to ? Math.min(to, v + full * dt / SOAK_TIME) : Math.max(to, v - full * dt / DRY_TIME);
  }
  w.wet = follow(w.wet, Math.min(1, w.now.rain * 4) * soaked(w.now.rain), 1);
  w.slip = follow(w.slip, w.now.slip, 0.36);
}
/* ktorému dažďu z HAZES je práve padajúci silou najbližšie; null = neprší */
function rainKind() {
  var rain = hazeNow().rain || 0, best = null;
  if (rain >= 0.12) HAZES.forEach(function (hz) {
    if (hz.rain && (!best || Math.abs(hz.rain - rain) < Math.abs(best.rain - rain))) best = hz;
  });
  return best;
}
function weatherLabel() { /* nápis pri hodinách */
  var kind = rainKind();
  return kind ? T[kind.label] : hazeNow().mist > 0.5 ? T.phase_fog : "";
}

/* ---------- BÚRKA ----------
   Blesky podľa sily dažďa (bolts v HAZES): v slabom žiadne, v lejaku
   najčastejšie. Väčšina udrie do krajiny, každý štvrtý si vyberie mecha — ktoréhokoľvek na mape, hráč aj nepriatelia majú rovnakú
   šancu aj rovnaké poškodenie. Blesk nikoho nepošle po stope hráča a zaň
   nie sú body. Hrom príde podľa vzdialenosti. */
var BOLT_SPREAD = [0.5, 1.5], BOLT_HITS_MECH = 0.25, BOLT_DMG = 45;
var storm = { charge: 0, next: 1, light: 0, bolts: [] }; /* pri charge = next udrie blesk */
var boltMat = new B.StandardMaterial("boltMat", scene);
boltMat.disableLighting = true; boltMat.backFaceCulling = false; boltMat.fogEnabled = false;
boltMat.emissiveColor = new B.Color3(1.6, 1.8, 2.2);
boltMat.alphaMode = B.Engine.ALPHA_ADD; boltMat.disableDepthWrite = true;

/* lomená čiara z oblakov do cieľa s vetvami: pás otočený ku kamere,
   v strede biele jadro, po krajoch modrá žiara do stratena */
var BOLT_BAND = [[-9, 0], [-1.3, 0.3], [-1, 1], [1, 1], [1.3, 0.3], [9, 0]]; /* [šírka, krytie] */
function boltMesh(end) {
  var pos = [], col = [], idx = [], eye = camera.position;
  function strip(line, size) {
    line.forEach(function (p, i) {
      var along = line[Math.min(i + 1, line.length - 1)].subtract(line[Math.max(i - 1, 0)]), view = p.subtract(eye);
      var side = B.Vector3.Cross(along, view).normalize();
      var w = size * (1 - 0.4 * i / line.length) * Math.max(0.1, view.length() * 0.0022), n = pos.length / 3;
      BOLT_BAND.forEach(function (b, k) {
        pos.push(p.x + side.x * b[0] * w, p.y + side.y * b[0] * w, p.z + side.z * b[0] * w);
        if (b[1] === 1) col.push(1, 1, 1, 1); else col.push(0.45, 0.6, 1, b[1]);
        if (i && k) idx.push(n + k - 1, n + k, n + k - 7, n + k, n + k - 6, n + k - 7);
      });
    });
  }
  function jag(a, b, n, amp) {
    var line = [a], dx = 0, dz = 0;
    for (var i = 1; i < n; i++) {
      dx += (Math.random() - 0.5) * amp; dz += (Math.random() - 0.5) * amp;
      var p = B.Vector3.Lerp(a, b, i / n), free = Math.min(1, (n - i) / 5); /* pri cieli sa stiahne k nemu */
      line.push(new B.Vector3(p.x + dx * free, p.y, p.z + dz * free));
    }
    line.push(b);
    /* drobné zalomenie, aby ani zblízka nebol rovný ako laser */
    return line.reduce(function (out, p, i) {
      if (i) [0.3, 0.65].forEach(function (k) {
        out.push(B.Vector3.Lerp(line[i - 1], p, k).add(new B.Vector3((Math.random() - 0.5) * 2.2, 0, (Math.random() - 0.5) * 2.2)));
      });
      return out.concat([p]);
    }, []);
  }
  var top = end.add(new B.Vector3((Math.random() - 0.5) * 90, 210, (Math.random() - 0.5) * 90));
  var main = jag(top, end, 26, 13);
  strip(main, 1);
  for (var i = 0; i < 4; i++) {
    var from = main[12 + Math.floor(Math.random() * 42)], a = Math.random() * 6.28, len = 25 + Math.random() * 45;
    strip(jag(from, from.add(new B.Vector3(Math.sin(a) * len, -len * 0.8, Math.cos(a) * len)), 8, 9), 0.5);
  }
  var mesh = new B.Mesh("bolt", scene), vd = new B.VertexData();
  vd.positions = pos; vd.colors = col; vd.indices = idx; vd.applyToMesh(mesh);
  mesh.hasVertexAlpha = true;
  mesh.material = boltMat; mesh.parent = worldRoot; mesh.isPickable = false;
  return mesh;
}
function strikeBolt(at) {
  var d = Math.hypot(at.x - G.px, at.z - G.pz);
  storm.bolts.push({ mesh: boltMesh(at), age: 0, power: clamp(1.15 - d / 650, 0.45, 1) });
  sndThunder(at);
  if (d < 90) shake = Math.min(0.5, shake + 0.4 * (1 - d / 90));
  burst(at, 40, new B.Color4(0.8, 0.9, 1, 1), new B.Color4(0.4, 0.6, 1, 0.9), 11, 0.5, 0.5, -12);
}
/* vrch mecha: blesk si berie najvyššie miesto */
function mechTop(e) {
  if (!e) return playerBodyPoint(7.4, 0);
  return new B.Vector3(e.x, mechBaseY(e.x, e.z, e.esc) + (e.fallen ? 2 : e.barTop * 0.96), e.z);
}
function strikeMech() {
  var all = [null].concat(G.enemies.filter(function (e) { return !e.dead; })); /* null = hráč */
  var e = all[Math.floor(Math.random() * all.length)], at = mechTop(e);
  strikeBolt(at);
  if (e) damageEnemy(e, BOLT_DMG, at, null, "ppc", null, { sky: true });
  else damagePlayer(BOLT_DMG, null, null, "ppc", 0, at, null, true);
}
function strikeGround() {
  for (var i = 0; i < 12; i++) {
    var a = Math.random() * 6.28, d = 60 + Math.random() * 360;
    var x = G.px + Math.sin(a) * d, z = G.pz + Math.cos(a) * d;
    if (Math.abs(x) > MAP.w / 2 || Math.abs(z) > MAP.d / 2) continue;
    if (G.enemies.some(function (e) { return Math.hypot(e.x - x, e.z - z) < 25; })) continue;
    return strikeBolt(new B.Vector3(x, Math.max(terrainH(x, z), WATER_Y), z));
  }
}
/* true = obloha práve bliká, treba ju prekresliť hneď */
function moveStorm(dt) {
  var was = storm.light;
  storm.light = 0;
  storm.bolts = storm.bolts.filter(function (b) {
    b.age += dt;
    /* dva záblesky, druhý slabší */
    var glowNow = Math.exp(-b.age / 0.06) + (b.age > 0.15 ? 0.7 * Math.exp(-(b.age - 0.15) / 0.1) : 0);
    b.mesh.setEnabled(glowNow > 0.25);
    storm.light = Math.max(storm.light, glowNow * b.power);
    if (b.age < 0.6) return true;
    b.mesh.dispose();
    return false;
  });
  if (!storm.bolts.length) storm.light = 0;
  var kind = rainKind();
  if (kind && kind.bolts && !G.over && (storm.charge += dt / kind.bolts) >= storm.next) {
    storm.charge = 0; storm.next = between(BOLT_SPREAD);
    if (Math.random() < BOLT_HITS_MECH) strikeMech(); else strikeGround();
  }
  return was > 0 || storm.light > 0;
}

/* ============================================================
   STEEL LEGION '89 — js/flags.js
   Misia CAPTURE THE FLAG: tri vlajky v hustom lese. Klasický skript
   (globálny rozsah), poradie načítania určuje index.html.

   Na začiatku ich držia nepriatelia. Hráč vlajku obsadí, keď na jej
   čistinke vydrží FLAG_TAKE sekúnd, nepriateľ ju oslobodí za FLAG_FREE.
   Keď tam stoja obaja, čas stojí; keď tam nie je, kto ju berie, vracia
   sa späť. Vyhrá sa, keď sú naraz všetky tri hráčove.
   ============================================================ */
"use strict";
var FLAG_R = 12, FLAG_TAKE = 10, FLAG_FREE = 30;
var FLAG_LOOK = { mine: ["#2f7d3c", "#8dff6a"], theirs: ["#a3261c", "#ff5a3c"] }; /* [vlajka, maják] */

function nearFlag(x, z, r) {
  return (MAP.flags || []).some(function (f) { return Math.hypot(x - f[0], z - f[1]) < r; });
}
function spawnFlags() {
  G.special = { objT: 0, orderT: 0, flags: MAP.flags.map(function (p, i) {
    G.rocks.push({ x: p[0], z: p[1], r: 0.6 }); /* cez stožiar sa nechodí */
    return { name: "ABC".charAt(i), x: p[0], z: p[1], mine: false, t: 0, paid: false,
      cloth: raiseMast(p[0], p[1], FLAG_LOOK.theirs[0]), beacon: makeBeacon(p[0], p[1], FLAG_LOOK.theirs[1]) };
  }) };
  G.special.flags.forEach(function (f, i) { flagSoldier(f.x + 9, f.z + 7, i); });
  G.spawnQueue = G.mission.enemies - G.spawned; G.spawnT = spawnDelay();
}
function flagSoldier(x, z, post) {
  spawnEnemy(x, z, false).post = post;
  G.spawned++;
}
function updateFlags(dt) {
  var sp = G.special;
  sp.flags.forEach(function (f) {
    var me = Math.hypot(G.px - f.x, G.pz - f.z) < FLAG_R, them = G.enemies.some(function (e) {
      return !e.fallen && e.powerState === "on" && Math.hypot(e.x - f.x, e.z - f.z) < FLAG_R;
    });
    f.busy = f.mine ? them && !me : me && !them; /* práve mení majiteľa */
    if (f.busy) f.t += dt;
    else if (!(me && them)) f.t = Math.max(0, f.t - dt);
    if (f.t >= (f.mine ? FLAG_FREE : FLAG_TAKE)) turnFlag(f);
    if (!f.cloth) return;
    /* vlajka klesá, kým ju niekto berie; nová vyletí hore */
    var y = 13.72 - 8.5 * f.t / (f.mine ? FLAG_FREE : FLAG_TAKE);
    f.cloth.position.y += clamp(y - f.cloth.position.y, -4 * dt, 4 * dt);
    waveFlag(f.cloth);
  });
  if ((sp.orderT -= dt) <= 0) { sp.orderT = 1; flagPosts(); }
  G.enemies.forEach(flagOrder);
}
function flagsMine() { return G.special.flags.filter(function (f) { return f.mine; }).length; }
function turnFlag(f) {
  f.mine = !f.mine; f.t = 0;
  var look = f.mine ? FLAG_LOOK.mine : FLAG_LOOK.theirs;
  if (f.cloth) f.cloth.material.albedoColor = B.Color3.FromHexString(look[0]).toLinearSpace();
  f.beacon.material.emissiveColor = B.Color3.FromHexString(look[1]);
  if (f.mine && !f.paid) { f.paid = true; addScore(100); }
  showMsg(T.flags_vlajka + f.name + (f.mine ? T.flags_obsadena : T.flags_stratena), flagsMine() + " / " + G.special.flags.length);
  if (f.mine) tone(660, 0.16, "sine", 0.06, 990); else tone(330, 0.3, "sawtooth", 0.06, 165);
  updateObjective();
  if (flagsMine() === G.special.flags.length) gameOver(true);
}
function flagsText() {
  var here = G.special && G.special.flags.filter(function (f) { return f.busy && !f.mine; })[0];
  return T.data_vlajky + (G.special ? flagsMine() : 0) + " / 3" + (here ? " · " + here.name + " " + Math.ceil(FLAG_TAKE - here.t) + " s" : "");
}

/* ---------- čo robia nepriatelia, kým o hráčovi nevedia ---------- */
/* Každý má svoju vlajku (post). Posila ide tam, kde je ich najmenej, na
   stratenú prednostne; po stratenú sa vyberie aj ten, koho inde zastúpia. */
function flagPosts() {
  var men = G.enemies.filter(function (e) { return !e.fallen; }), flags = G.special.flags;
  function at(i) { return men.filter(function (e) { return e.post === i; }).length; }
  men.forEach(function (e) {
    if (e.post != null) return;
    var best = 0, score = 1e9;
    flags.forEach(function (f, i) {
      var s = at(i) - (f.mine ? 0.5 : 0) + Math.hypot(f.x - e.x, f.z - e.z) / 1e4;
      if (s < score) { score = s; best = i; }
    });
    e.post = best;
  });
  flags.forEach(function (f, i) {
    if (!f.mine || at(i)) return;
    var spare = men.filter(function (e) { return e.state === "patrol" && at(e.post) > 1; });
    spare.sort(function (a, b) { return Math.hypot(a.x - f.x, a.z - f.z) - Math.hypot(b.x - f.x, b.z - f.z); });
    if (spare[0]) spare[0].post = i;
  });
  /* stráž vidí, že jej vlajka klesá, a ide sa k nej pozrieť */
  men.forEach(function (e) {
    var f = flags[e.post];
    if (!f.busy || f.mine || e.powerState !== "on") return;
    if (e.state !== "combat") enemyAlert(e, f.x, f.z);
    else if (!e.tracked) { e.knownX = f.x; e.knownZ = f.z; }
  });
}
function flagOrder(e) {
  e.rush = false;
  if (e.state !== "patrol" || e.post == null || e.fallen) return;
  var f = G.special.flags[e.post], d = Math.hypot(f.x - e.x, f.z - e.z);
  if (f.mine && d < FLAG_R - 4) { e.waitT = 0.5; return; } /* stojí a oslobodzuje */
  if (!f.mine && e.crate) return; /* ide si po krabicu */
  if (!f.mine && d < 45) { e.homeX = f.x; e.homeZ = f.z; return; } /* stráži okolie */
  e.patrolX = f.x + Math.sin(e.phase) * 5; e.patrolZ = f.z + Math.cos(e.phase) * 5;
  e.patrolT = 24; e.waitT = 0; e.rush = f.mine || d > 90;
}

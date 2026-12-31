/* ============================================================
   STEEL LEGION '89 — js/lastline.js
   Misia POSLEDNÁ LÍNIA: osada na hrane zlomu, vlny z juhu. Klasický
   skript (globálny rozsah), poradie načítania určuje index.html.

   Útočníci idú po domoch (e.raid) ako v OCHRAŇ MESTO, ale všetci
   z jednej strany a hore sa dostanú len svahmi. Nová vlna príde krátko
   po zničení starej, a keď ju hráč naťahuje, príde aj tak.
   ============================================================ */
"use strict";
var LINE_WAVES = [2, 2, 2, 2];
var LINE_REST = [8, 15];  /* s po zničení celej vlny */
var LINE_PUSH = 85;       /* s od poslednej vlny, aj keď ešte žije */
var LINE_MOST = 4;        /* viac ich naraz nebude */

function spawnLine() {
  G.special = { objT: 0, wave: 0, push: 0, rest: null };
  sendLine();
}
function sendLine() {
  var sp = G.special, n = LINE_WAVES[sp.wave++];
  for (var i = 0; i < n; i++) {
    var p = linePoint();
    spawnEnemy(p[0], p[1], false, { raid: true });
    G.spawnPts.push(p); G.spawned++;
  }
  sp.push = LINE_PUSH; sp.rest = null;
  G.wave++;
  showMsg(T.enemies_vlna + G.wave, "");
}
/* na juhu mapy, čo najďalej od osady, no nie bližšie než 310 m od hráča */
function linePoint() {
  var best = [0, -MAP.d / 2 + 40], low = 1e9;
  for (var i = 0; i < 60; i++) {
    var x = (Math.random() - 0.5) * (MAP.w - 130), z = -MAP.d / 2 + 30 + Math.random() * 380;
    if (Math.hypot(x - G.px, z - G.pz) < 310 || terrainH(x, z) < 1.05 || lakeQ(x, z) < 1.1 || rough(x, z, 4) || buildingBlock(x, z, 2.6)) continue;
    if (G.enemies.some(function (e) { return Math.hypot(e.x - x, e.z - z) < 45; })) continue;
    var s = z + Math.random() * 130;
    if (s < low) { low = s; best = [x, z]; }
  }
  return best;
}
function updateLine(dt) {
  var sp = G.special;
  if (sp.wave >= LINE_WAVES.length) return;
  sp.push -= dt;
  if (!G.enemies.length) {
    if (sp.rest == null) sp.rest = LINE_REST[0] + Math.random() * (LINE_REST[1] - LINE_REST[0]);
    if ((sp.rest -= dt) <= 0) sendLine();
  } else if (sp.push <= 0 && G.enemies.length + LINE_WAVES[sp.wave] <= LINE_MOST) sendLine();
}

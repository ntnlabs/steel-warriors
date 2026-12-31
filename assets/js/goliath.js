/* ============================================================
   STEEL LEGION '89 — js/goliath.js
   Misia LOV NA GOLIÁŠA: brloh medzi skalnými masívmi (MAP.den).
   Klasický skript (globálny rozsah), poradie načítania určuje index.html.

   Kým Goliáš o hráčovi nevie, stojí v brlohu a pozerá do kaňona, kde
   vidí ďalej než bežná hliadka. Za hlukom sa len otočí. V boji sa
   správa ako každý iný a keď hráča stratí, vráti sa. Sprievod stráži
   jeden bok (raz ľavý, raz pravý), druhým sa dá prejsť dozadu.
   Pancier má plný ako BATTLEMASTER hráča (mechIdx), nie skrátený ako
   ostatní nepriatelia.
   ============================================================ */
"use strict";
var DEN_SIGHT = [290, 180]; /* m vo dne a v noci, len pred seba */
function spawnGoliath() {
  var side = Math.random() < 0.5 ? 1 : -1;
  function add(x, z, opts) {
    var p = cellAt(freeCell(x, z));
    G.spawned++;
    return spawnEnemy(p[0], p[1], false, opts);
  }
  var g = add(MAP.den[0], MAP.den[1], { mechIdx: 3, boss: true, name: T.boss_name });
  g.den = { x: g.x, z: g.z, face: Math.PI, look: 0, lookT: -1 };
  g.heading = g.ref.heading = g.refs.root.rotation.y = g.den.face;
  add(side * 195, -10);
  add(side * 185, 225);
}
/* niečo počul: na chvíľu sa tam pozrie */
function denLook(e, x, z) {
  e.den.look = Math.atan2(x - e.x, z - e.z);
  e.den.lookT = G.elapsed + 7 + Math.random() * 5;
}
function denSight(e) { return e.den && e.state === "patrol" ? DEN_SIGHT[nightFactor() > 0.55 ? 1 : 0] : 0; }
function denFace(e) { return G.elapsed < e.den.lookT ? e.den.look : e.den.face; }

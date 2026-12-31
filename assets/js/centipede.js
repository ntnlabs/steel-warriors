/* ============================================================
   STEEL LEGION '89 — js/centipede.js
   Misia CENTIPEDE: prejsť dlhým mestom z juhu na sever. Klasický
   skript (globálny rozsah), poradie načítania určuje index.html.

   V bočných uliciach stoja vypnuté mechy, striedavo vľavo a vpravo.
   Každý sa zobudí, keď hráč príde k jeho ulici, a ide po ňom; koho
   hráč obíde, ten ho prenasleduje. V meste (city.narrow) chodia
   nepriatelia po uliciach, inde nie je čo obchádzať.
   ============================================================ */
"use strict";
/* [priečna ulica od juhu, mech]: 0 LOCUST, 1 JENNER, 2 WOLVERINE */
var CENTIPEDE = [[2, 0], [4, 0], [5, 1], [7, 0], [8, 1], [10, 0], [10, 0], [11, 2], [13, 1], [15, 2], [17, 1], [17, 2]];

function cityEnd() { return MAP.city.z + MAP.city.rows * 12 + 3; } /* za poslednou ulicou */
function spawnCentipede() {
  var c = MAP.city, side = Math.random() < 0.5 ? 1 : -1;
  CENTIPEDE.forEach(function (who) {
    side = -side;
    /* medzi dvoma križovatkami: z hlavných ulíc ho domy kryjú */
    var x = c.x + side * (Math.random() < 0.5 ? 36 : 60), z = c.z + (who[0] - c.rows / 2) * 24;
    var e = spawnEnemy(x, z, false, { dark: true, mechIdx: who[1], hunt: true });
    e.heading = e.ref.heading = e.refs.root.rotation.y = -side * Math.PI / 2;
    e.wakeZ = z - 26 - Math.random() * 14;
    G.spawned++;
  });
  cityGoal();
}
/* cieľ misií, v ktorých treba prejsť mestom: maják a vlajka na jeho severnom konci */
function cityGoal() {
  var x = MAP.city.x, z = cityEnd();
  G.special = { objT: 0, x: x, z: z + 6, beacon: makeBeacon(x, z + 6, "#8dff6a"),
    flag: raiseMast(x + 6, z + 5, "#2f7d3c") };
}
function updateCentipede() {
  G.enemies.forEach(function (e) {
    if (e.powerState === "dark" && G.pz > e.wakeZ) startEnemyPowerup(e, true);
    /* vypnutého mecha ďalej za domami netreba kresliť */
    e.refs.pivot.setEnabled(e.powerState !== "dark" || Math.abs(e.z - G.pz) < 90
      || !segmentBuilding(e.x, e.z, G.px, G.pz));
  });
  waveFlag(G.special.flag);
  if (G.pz > cityEnd()) gameOver(true);
}

/* ---------- chôdza po uliciach ---------- */
/* najbližšia os ulice k súradnici v; mid = stred mesta, n = počet blokov */
function streetLine(v, mid, n) {
  return mid + (clamp(Math.round((v - mid) / 24 + n / 2), 0, n) - n / 2) * 24;
}
/* bod vnútri domu nahradí najbližšou križovatkou */
function streetSpot(x, z) {
  var c = MAP.city;
  return c && c.narrow && buildingBlock(x, z, 3) ? [streetLine(x, c.x, c.cols), streetLine(z, c.z, c.rows)] : [x, z];
}
/* prejde mech od (x1, z1) k (x2, z2) rovno, aj so svojou šírkou? */
function clearWay(x1, z1, x2, z2) {
  var l = Math.hypot(x2 - x1, z2 - z1) || 1, sx = (z2 - z1) / l * 2.2, sz = -(x2 - x1) / l * 2.2;
  return !segmentBuilding(x1 + sx, z1 + sz, x2 + sx, z2 + sz) && !segmentBuilding(x1 - sx, z1 - sz, x2 - sx, z2 - sz);
}
/* Smer, ktorým má nepriateľ vykročiť k bodu: rovno, a keď mu v meste
   stoja v ceste domy, cez najbližšiu križovatku tým smerom. */
function enemyHeadTo(e, tx, tz) {
  var c = MAP.city;
  if (c && c.narrow) {
    if (!e.way || G.elapsed > e.wayT || Math.hypot(e.way[0] - e.x, e.way[1] - e.z) < 3) {
      e.wayT = G.elapsed + 0.5;
      e.way = (G.decks ? clearPath : clearWay)(e.x, e.z, tx, tz) ? [tx, tz]
        : G.decks ? deckWay(e, tx, tz) : nextCrossing(e, tx - e.x, tz - e.z);
    }
    tx = e.way[0]; tz = e.way[1];
  } else if (MAP.faults) {
    if (!e.way || G.elapsed > e.wayT || Math.hypot(e.way[0] - e.x, e.way[1] - e.z) < 3) {
      e.wayT = G.elapsed + 0.5;
      e.way = cliffClear(e.x, e.z, tx, tz) ? [tx, tz] : cliffWay(e, tx, tz);
    }
    tx = e.way[0]; tz = e.way[1];
  }
  return Math.atan2(tx - e.x, tz - e.z);
}
function nextCrossing(e, dx, dz) {
  var c = MAP.city, gx = streetLine(e.x, c.x, c.cols), gz = streetLine(e.z, c.z, c.rows);
  var onX = Math.abs(e.x - gx) < 5, onZ = Math.abs(e.z - gz) < 5; /* stojí na ulici pozdĺž z / naprieč */
  function ahead(v, g, d, mid, n) { /* ďalšia os v smere d; tá, na ktorej už stojí, sa neráta */
    if (Math.abs(d) < 8 || (g - v) * d > 0 && Math.abs(g - v) > 5) return g;
    return streetLine(g + (d > 0 ? 24 : -24), mid, n);
  }
  if (onX && (!onZ || Math.abs(dz) >= Math.abs(dx))) return [gx, ahead(e.z, gz, dz, c.z, c.rows)];
  if (onZ) return [ahead(e.x, gx, dx, c.x, c.cols), gz];
  return [gx, gz];
}

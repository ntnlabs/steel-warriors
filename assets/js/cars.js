/* ============================================================
   STEEL LEGION '89 — js/cars.js
   Zaparkované autá v uliciach. Klasický skript (globálny rozsah),
   poradie načítania určuje index.html.

   Auto je vec ako debna (props, propDamage), len stojí na mieste a má
   vlastný obdĺžnikový pôdorys. Mech, ktorý naň stúpi, výbuch alebo pár
   zásahov z neho spravia placku, tá už ničomu neprekáža. Platí to pre
   hráča aj nepriateľov. Auto zničené hráčom je pokuta CAR_FINE kreditov,
   bodov sa netýka.
   ============================================================ */
"use strict";
/* [šírka, dĺžka, výška, výdrž] */
var CARS = { car_01: [1.65, 4.2, 1.4, 4], car_02: [1.65, 4.4, 1.45, 4], van_01: [1.9, 4.6, 2.1, 6], bus_01: [2.5, 11, 3.1, 12],
  dxb_01: [2, 4.8, 1.47, 4], dxb_02: [2.28, 5.32, 2.03, 5] };
var CAR_PAINTS = ["#d9d3c2", "#c7a86a", "#9c3a2a", "#4f7290", "#5f7a56", "#8a5a3a", "#8f9496", "#d8b04a"];
var BUS_PAINTS = ["#b8452f", "#cdb27a"];
var DUBAI_PAINTS = ["#e8edf0", "#1d2126", "#b9c2c8", "#c89b3c", "#8f1d2c", "#2f4f7a"];
var CAR_FINE = 1;
var CAR_CHANCE = 0.13; /* koľko obrubníkov medzi dvoma križovatkami je obsadených */

function parkCar(model, x, z, turn) {
  var size = CARS[model], paints = model === "bus_01" ? BUS_PAINTS : /^dxb/.test(model) ? DUBAI_PAINTS : CAR_PAINTS;
  var at = node(worldRoot, "car", x, terrainH(x, z) + 0.05, z);
  at.rotation.y = turn;
  var car = { mesh: at, kind: "car", model: model, x: x, z: z, w: size[0], d: size[1], h: size[2], hp: size[3],
    paint: paints[Math.floor(Math.random() * paints.length)] };
  hangProp(model + ".car", at, car.paint, { prop: car });
  freezeHouse(at);
  props.push(car); G.cars.push(car);
}
/* Dvoma kolesami na chodníku, v smere jazdy vpravo; stred ulice ostane voľný. */
function parkCars() {
  var c = MAP.city, line, block;
  if (!c || !(MAP.plan ? dubaiReady : carModelsReady)) return;
  function curb(alongX, side) {
    if (Math.random() > CAR_CHANCE) return;
    var pick = Math.random(), model = pick < 0.4 ? "car_01" : pick < 0.72 ? "car_02" : pick < 0.93 ? "van_01" : "bus_01";
    if (MAP.plan) model = pick < 0.6 ? "dxb_01" : "dxb_02";
    var across = side * 3.1, along = (Math.random() - 0.5) * (15 - CARS[model][1]);
    var x = c.x, z = c.z;
    if (alongX) { x += (block - (c.cols - 1) / 2) * 24 + along; z += (line - c.rows / 2) * 24 + across; }
    else { x += (line - c.cols / 2) * 24 + across; z += (block - (c.rows - 1) / 2) * 24 + along; }
    if (routeDist(x, z) < 9 || !dryStreet(x, z)) return; /* konvoj musí prejsť */
    if (props.some(function (p) {
      return Math.hypot(p.mesh.position.x - x, p.mesh.position.z - z) < CARS[model][1] / 2 + 2.5;
    })) return;
    parkCar(model, x, z, (alongX ? -side : side < 0 ? 2 : 0) * Math.PI / 2 + (Math.random() - 0.5) * 0.08);
  }
  for (line = 0; line <= c.cols; line++) for (block = 0; block < c.rows; block++) { curb(false, 1); curb(false, -1); }
  for (line = 0; line <= c.rows; line++) for (block = 0; block < c.cols; block++) { curb(true, 1); curb(true, -1); }
}
/* blast = rozstrieľané, inak rozšliapnuté; mine = zničil ho hráč */
function crushCar(car, blast, mine) {
  props.splice(props.indexOf(car), 1);
  car.crushed = true;
  car.mesh.getChildMeshes().forEach(function (m) { m.dispose(); });
  hangProp(car.model + ".crushed", car.mesh, car.paint);
  freezeHouse(car.mesh);
  if (car.casts) castTree(car, true);
  var at = new B.Vector3(car.x, car.mesh.position.y + 0.8, car.z);
  burst(at, 26, new B.Color4(0.75, 0.85, 0.9, 0.9), new B.Color4(0.4, 0.42, 0.42, 0.7), 5, 0.5, 0.35, -9);
  burst(at, 14, new B.Color4(0.5, 0.47, 0.42, 0.6), new B.Color4(0.36, 0.34, 0.3, 0.5), 3, 2.2, 1.6, 0.4, "dust");
  sndWreck("carCrush", at, car.d * 3);
  if (blast) explodeFx(at.x, at.y, at.z, 0.7 + car.d * 0.09, true);
  if (mine && !G.over) {
    G.carFines += CAR_FINE;
    spawnDmgNum(at.x, at.y + 1.6, at.z, "−" + money(CAR_FINE), "legs");
  }
}
/* mech s chodidlami do r od stredu (x, z) rozšliape, čo má pod nohami */
function stompCars(x, z, r, mine) {
  G.cars.forEach(function (car) {
    if (car.crushed || Math.hypot(x - car.x, z - car.z) > car.d / 2 + r + 1) return;
    var l = toLocal(car, x, z);
    if (Math.abs(l[0]) < car.w / 2 + r && Math.abs(l[1]) < car.d / 2 + r) crushCar(car, false, mine);
  });
}

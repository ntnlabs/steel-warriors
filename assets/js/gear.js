/* ============================================================
   STEEL LEGION '89 — js/gear.js
   Market: výbava mechov za kredity. Klasický skript (globálny rozsah),
   poradie načítania určuje index.html. Texty pre hráča sú
   v assets/i18n/ (T.gear_*).

   Kus sa kupuje raz pre celý hangár (DRIVER.gear) a osádza na každého
   mecha zvlášť (hangarState(m).gear). Váži rovnako ako zbrane: ráta sa do
   nosnosti aj do rýchlosti. Odmenu za misiu neznižuje.
   ============================================================ */
"use strict";
var ZOOM_BASE = 2.6; /* najväčšie priblíženie bez optiky */
/* gain: optika = nové maximum, radar = metre navyše, ostatné = násobok */
var GEAR = [
  { id: "optics", price: 15000, weight: 0.5, gain: 4,
    icon: "<circle cx='20' cy='20' r='12'/><path d='M29 29l12 12M20 13v14M13 20h14'/>" },
  { id: "cooler", price: 18000, weight: 3, gain: 1.25,
    icon: "<path d='M24 5v38M8 14l32 20M8 34l32-20M18 8l6 6 6-6M18 40l6-6 6 6'/>" },
  { id: "radar", price: 20000, weight: 1, gain: 100,
    icon: "<circle cx='24' cy='24' r='19'/><circle cx='24' cy='24' r='10'/><path d='M24 24L37 11'/><circle cx='15' cy='17' r='1.5'/>" },
  { id: "racks", price: 16000, weight: 2, gain: 1.5,
    icon: "<path d='M8 42V17l4-9 4 9v25zM20 42V17l4-9 4 9v25zM32 42V17l4-9 4 9v25zM8 34h8M20 34h8M32 34h8'/>" },
  { id: "legs", price: 17000, weight: 1.5, gain: 1.2,
    icon: "<path d='M39 27a16 16 0 1 1-3-14M37 5v9h-9'/><circle cx='24' cy='24' r='4'/>" },
  { id: "plates", price: 25000, weight: 4, gain: 1.15,
    icon: "<path d='M24 5l16 6v11c0 11-7 17-16 21C15 39 8 33 8 22V11zM24 5v38M8 22h32'/>" }
];
function gearOf(id) { return GEAR.filter(function (g) { return g.id === id; })[0]; }
function gearOwned(id) { return DRIVER.gear[id] === true; }
/* váha výbavy osadenej na mechovi */
function gearWeight(m) {
  var on = hangarState(m).gear;
  return GEAR.reduce(function (sum, g) { return sum + (on[g.id] ? g.weight : 0); }, 0);
}
/* Hodnota s výbavou: base bez nej. on = osadená výbava, v misii G.gear. */
function geared(on, id, base) {
  if (!on || !on[id]) return base;
  var gain = gearOf(id).gain;
  return id === "optics" ? gain : id === "radar" ? base + gain : id === "racks" ? Math.round(base * gain) : base * gain;
}
function inGear(id, base) { return geared(G && G.gear, id, base); }

/* ---------- panel v hangári ---------- */
/* čo kus urobí s práve vybraným mechom: [teraz, s výbavou] */
function gearEffect(id, m) {
  var base = { optics: ZOOM_BASE, cooler: m.heat, radar: m.sensor, racks: rocketSalvosFor(m.tons, "srm"),
    legs: m.turn * 0.85 * 180 / Math.PI, plates: m.armor }[id];
  var unit = { optics: "×", radar: " m", legs: " °/s" }[id] || "", all = {};
  all[id] = true;
  function show(v) { return String(Math.round(v * (id === "optics" || id === "cooler" ? 10 : 1)) / (id === "optics" || id === "cooler" ? 10 : 1)).replace(".", T.decimal); }
  return show(base) + " → " + show(geared(all, id, base)) + unit;
}
function renderMarket() {
  var box = document.getElementById("market"), m = MECHS[selMech], st = hangarState(m);
  if (!box) return;
  box.innerHTML = GEAR.map(function (g) {
    var own = gearOwned(g.id), on = !!st.gear[g.id];
    return "<div class='gear" + (on ? " on" : own ? " own" : "") + "'>"
      + "<svg viewBox='0 0 48 48' aria-hidden='true'>" + g.icon + "</svg>"
      + "<div class='gtext'><b>" + T["gear_" + g.id] + "</b><span>" + T["gear_" + g.id + "_popis"] + "</span>"
      + "<em>" + gearEffect(g.id, m) + "</em><span class='gkg'>+" + String(g.weight).replace(".", T.decimal) + " t</span></div>"
      + "<button type='button' class='upg' data-gear='" + g.id + "' aria-pressed='" + on + "'>"
      + (on ? T.gear_osadene : own ? T.gear_osadit : T.gear_kupit + "<small>" + money(g.price) + "</small>") + "</button></div>";
  }).join("");
  box.querySelectorAll("[data-gear]").forEach(function (b) {
    b.onclick = function () {
      var g = gearOf(b.getAttribute("data-gear"));
      function fits() { return validateLoadout(m, loadout, gearWeight(m) + g.weight).ok; }
      if (!gearOwned(g.id)) {
        var price = TEST_BUILD ? 0 : g.price;
        if (price > DRIVER.credits) { denyUpgrade(b, T.hangar_bez_penazi); return; }
        DRIVER.credits -= price; DRIVER.gear[g.id] = true;
        if (fits()) st.gear[g.id] = true;
        sndBuy();
      } else if (st.gear[g.id]) delete st.gear[g.id];
      else if (fits()) st.gear[g.id] = true;
      else { denyUpgrade(b, T.gear_tazke); return; }
      renderHangar();
      var again = document.querySelector("[data-gear='" + g.id + "']");
      if (again) again.focus({ preventScroll: true });
    };
  });
}

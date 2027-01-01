/* ============================================================
   STEEL LEGION '89 — js/profile.js
   Peniaze (odmeny, ceny vylepšení) a uloženie profilu v prehliadači.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- PENIAZE ----------
   Zárobok z misie = kredit za každý bod + zmluvná odmena (pay v MISSIONS,
   pri dueli v DIFFS), ak je misia splnená, − pokuta za autá. Kto narobil
   viac škody než osohu, dopláca, na účte však nejde pod nulu. Lepšie zbrane
   uberú z odmeny MK_CUT; pokuty sa platia celé. Vylepšenie platí pre typ
   zbrane na všetkých mechoch a dá sa predať za plnú cenu. */
var MK_PRICE = { /* [Mk II, Mk III] */
  mg: [600, 1200], laser: [800, 1600], srm: [1000, 2000],
  lrm: [1200, 2400], ac10: [1400, 2800], ppc: [1600, 3200]
};
var MK_CUT = [0, 0.05, 0.1]; /* podľa najlepšej zbrane, s ktorou hráč vyrazil: Mk I, II, III */
function money(n) { return String(n).replace(/\B(?=(\d{3})+$)/g, T.thousand) + " CR"; }
function signedMoney(n) { return (n < 0 ? "−" : "+") + money(Math.abs(n)); }
function missionPay(mi) { return mi.duel ? DIFFS[duelDiff].pay : mi.pay || 0; }
function payDriver(won) {
  G.contract = won ? missionPay(G.mission) : 0;
  var fines = G.fines + G.carFines, earned = G.score + G.fines + G.contract;
  G.mkCut = Math.round(Math.max(0, earned) * MK_CUT[G.topMk]);
  G.pay = earned - G.mkCut - fines;
  if (G.mission.duel && DIFFS[duelDiff].dummy) G.pay = G.mkCut = G.fines = G.carFines = 0; /* cvičný cieľ neplatí */
  DRIVER.credits = Math.max(0, DRIVER.credits + G.pay);
}
/* Level zbrane (0 = Mk I). Patrí typu zbrane: kto má laser Mk II, má ho na
   každom mechovi a každom mounte. */
function mkOf(k) { return DRIVER.mk[k] || 0; }
/* Zmena levelu o +1 / −1; false = hráč na to nemá. */
function tradeMk(k, dir) {
  var lvl = mkOf(k), price = TEST_BUILD ? 0 : MK_PRICE[k][dir > 0 ? lvl : lvl - 1];
  if (dir > 0 && price > DRIVER.credits) return false;
  DRIVER.credits -= dir * price;
  DRIVER.mk[k] = lvl + dir;
  return true;
}
/* Starší profil mal vylepšenia zvlášť na každom mechovi a mounte: ostane
   najvyšší level z nich a za ostatné sa vrátia peniaze. */
function joinOldMk(mechs) {
  function cost(k, lvl) { return (lvl > 0 ? MK_PRICE[k][0] : 0) + (lvl > 1 ? MK_PRICE[k][1] : 0); }
  var back = 0;
  MECHS.forEach(function (m) {
    var all = mechs && mechs[m.id] && mechs[m.id].mk;
    if (Array.isArray(all)) all.forEach(function (at) {
      WKEYS.forEach(function (k) {
        var lvl = at && at[k];
        if (lvl !== 1 && lvl !== 2) return;
        back += cost(k, Math.min(lvl, mkOf(k)));
        DRIVER.mk[k] = Math.max(lvl, mkOf(k));
      });
    });
  });
  if (!TEST_BUILD) DRIVER.credits += back;
}

/* ---------- ULOŽENIE ----------
   Profil, štatistiky pilotov a výzbroj všetkých mechov žijú v localStorage
   tohto prehliadača. Keď úložisko nejde, hra beží ďalej, len si nepamätá. */
var PROFILE_KEY = "sl89-profil";
function saveProfile() {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ v: 1, driver: DRIVER,
      pilots: PILOT_STATS, mechs: hangarLoadouts, mech: MECHS[selMech].id, mission: MISSIONS[selMission].id }));
  } catch (e) { /* bez úložiska */ }
}
/* Z uloženého sa berie len to, čo hra pozná a čo má správny typ: medzi dvoma
   návštevami sa mohli zmeniť mechy, zbrane aj limity. */
function mergeSaved(to, from) {
  Object.keys(to).forEach(function (k) {
    if (k !== "name" && from && from[k] != null && typeof from[k] === typeof to[k]
      && Array.isArray(from[k]) === Array.isArray(to[k])) to[k] = from[k];
  });
}
function loadProfile() {
  var p = null;
  try { p = JSON.parse(localStorage.getItem(PROFILE_KEY)); } catch (e) { /* poškodené alebo zakázané: nový profil */ }
  if (!p || p.v !== 1) return;
  mergeSaved(DRIVER, p.driver);
  WKEYS.forEach(function (k) { if (DRIVER.mk[k] !== 1 && DRIVER.mk[k] !== 2) delete DRIVER.mk[k]; });
  if (!p.driver || !p.driver.mk) joinOldMk(p.mechs);
  Object.keys(PILOT_STATS).forEach(function (n) {
    mergeSaved(PILOT_STATS[n], p.pilots && p.pilots[n]);
    PILOT_STATS[n].lastMissionSeq = 0; /* misie sa po načítaní číslujú od začiatku */
  });
  MECHS.forEach(function (m, i) {
    var s = p.mechs && p.mechs[m.id], st = hangarState(m);
    if (m.id === p.mech && mechUnlocked(m)) selMech = i;
    if (!s || !Array.isArray(s.loadout) || !Array.isArray(s.groups)) return;
    var keys = m.mounts.map(function (mt, j) { return WEAPONS[s.loadout[j]] ? s.loadout[j] : null; });
    var gear = {};
    GEAR.forEach(function (g) { if (s.gear && s.gear[g.id] === true && gearOwned(g.id)) gear[g.id] = true; });
    if (validateLoadout(m, keys).ok) { st.loadout = keys; st.gear = gear; }
    if (!validateLoadout(m, st.loadout, gearWeight(m)).ok) st.gear = {}; /* s výbavou by neuniesol zbrane */
    m.mounts.forEach(function (mt, j) {
      st.groups[j] = s.groups[j] ? 1 : 0;
    });
  });
  pickMech(selMech);
  MISSIONS.forEach(function (mi, i) { if (mi.id === p.mission) selMission = i; });
}
function resetProfile() {
  try { localStorage.removeItem(PROFILE_KEY); } catch (e) { /* nič uložené nebolo */ }
  location.reload();
}

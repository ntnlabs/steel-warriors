/* ============================================================
   STEEL LEGION '89 — js/pilots.js
   AI piloti: roster, stratégie, kombá pilot+mech, životné štatistiky, ocenenia na konci misie. Mená pre hráča sú v jazykovom súbore (defs.pilots).
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- nepriatelia ---------- */
var ENEMY_NAMES = { "light": ["STINGER", "WASP", "HORNET"],
  "medium": ["VALKYRIE", "MARAUDER", "WARHOUND"], "heavy": ["CRUSADER", "ATLAS", "GOLIATH"] };
/* ---------- AI PILOTI ----------
   Interný roster ~20 pilotov: meno, preferovaný mech a stratégia.
   Pred každou misiou sa prideľujú náhodne a v rámci misie sa
   neopakujú, kým sa roster neminie — pilot teda nemusí skončiť na
   svojom preferovanom mechovi. Keď na ňom skončí, má +10 % ku
   všetkému (pancier, rýchlosť, senzor/tracking, poškodenie,
   kadencia, presnosť, chladenie aj munícia). Na hard obtiažnosti
   duelu (VETERÁN a ESO) a u GOLIÁŠA vždy sedí správny pilot na
   správnom mechovi, takže bonus má istý.
   aim = ako často pilot mieri na nohy (spomalí ťa), trup, zbrane a
   kokpit; súčet je 1. Či tam aj trafí, rozhodne rozptyl.
   bold = bez zbraní radšej narazí, než by utekal (sim.js lastStand). */
var PILOT_STRATS = {
  ram:       { get label() { return T.pilots_ram_master; },    prefMul: 0.45, strafeMul: 0.4, fireCdMul: 0.9,
               spreadMul: 1.15, pHitAdd: 0, heatHold: 90, speedMul: 1.06,
               reactMul: 0.9, trackMul: 0.85, ammoMul: 1, coolingMul: 1, weaponPref: "close",
               bold: true, aim: { legs: 0.6, torso: 0.4, guns: 0, head: 0 } },
  trigger:   { get label() { return T.pilots_trigger_happy; }, prefMul: 0.85, strafeMul: 1.0, fireCdMul: 0.72,
               spreadMul: 1.25, pHitAdd: -0.03, heatHold: 98, speedMul: 1.02,
               reactMul: 0.8, trackMul: 0.9, ammoMul: 0.8, coolingMul: 1, weaponPref: "rapid",
               bold: true, aim: { legs: 0.2, torso: 0.55, guns: 0.15, head: 0.1 } },
  sniper:    { get label() { return T.pilots_sniper; },        prefMul: 1.4, strafeMul: 0.5, fireCdMul: 1.35,
               spreadMul: 0.55, pHitAdd: 0.12, heatHold: 75, speedMul: 0.94,
               reactMul: 1.15, trackMul: 1.25, ammoMul: 1.1, coolingMul: 1, weaponPref: "long",
               aim: { legs: 0, torso: 0.2, guns: 0.35, head: 0.45 } },
  heat:      { get label() { return T.pilots_heat_manager; },  prefMul: 1.05, strafeMul: 0.9, fireCdMul: 1.05,
               spreadMul: 0.9, pHitAdd: 0.02, heatHold: 62, speedMul: 1.0,
               reactMul: 1.0, trackMul: 1.0, ammoMul: 1, coolingMul: 1.25, weaponPref: "lowheat",
               aim: { legs: 0, torso: 0.6, guns: 0.3, head: 0.1 } },
  brawler:   { get label() { return T.pilots_brawler; },       prefMul: 0.7, strafeMul: 1.3, fireCdMul: 0.9,
               spreadMul: 1.05, pHitAdd: 0.02, heatHold: 88, speedMul: 1.03,
               reactMul: 0.9, trackMul: 0.95, ammoMul: 1.05, coolingMul: 1, weaponPref: "close",
               bold: true, aim: { legs: 0.1, torso: 0.5, guns: 0.4, head: 0 } },
  flanker:   { get label() { return T.pilots_flanker; },       prefMul: 0.95, strafeMul: 1.9, fireCdMul: 0.95,
               spreadMul: 1.0, pHitAdd: 0, heatHold: 84, speedMul: 1.05,
               reactMul: 0.95, trackMul: 1.0, ammoMul: 1, coolingMul: 1, weaponPref: null,
               bold: true, aim: { legs: 0.45, torso: 0.35, guns: 0.2, head: 0 } },
  kiter:     { get label() { return T.pilots_kiter; },         prefMul: 1.25, strafeMul: 1.1, fireCdMul: 1.1,
               spreadMul: 0.85, pHitAdd: 0.04, heatHold: 80, speedMul: 1.04,
               reactMul: 1.0, trackMul: 1.1, ammoMul: 1.1, coolingMul: 1.05, weaponPref: "long",
               aim: { legs: 0.6, torso: 0.3, guns: 0.1, head: 0 } },
  tracker:   { get label() { return T.pilots_tracker; },       prefMul: 1.0, strafeMul: 0.9, fireCdMul: 1.0,
               spreadMul: 0.9, pHitAdd: 0.03, heatHold: 84, speedMul: 1.04,
               reactMul: 0.9, trackMul: 1.4, ammoMul: 1, coolingMul: 1, weaponPref: null,
               aim: { legs: 0.5, torso: 0.4, guns: 0.1, head: 0 } },
  missileer: { get label() { return T.pilots_missileer; },     prefMul: 1.2, strafeMul: 0.7, fireCdMul: 1.15,
               spreadMul: 0.95, pHitAdd: 0, heatHold: 82, speedMul: 0.97,
               reactMul: 1.05, trackMul: 1.05, ammoMul: 1.5, coolingMul: 1, weaponPref: "missile",
               aim: { legs: 0.1, torso: 0.8, guns: 0.1, head: 0 } },
  duelist:   { get label() { return T.pilots_duelist; },       prefMul: 1.0, strafeMul: 1.15, fireCdMul: 0.92,
               spreadMul: 0.8, pHitAdd: 0.06, heatHold: 88, speedMul: 1.02,
               reactMul: 0.85, trackMul: 1.05, ammoMul: 1.05, coolingMul: 1.05, weaponPref: null,
               bold: true, aim: { legs: 0, torso: 0.3, guns: 0.5, head: 0.2 } },
  ambusher:  { get label() { return T.pilots_ambusher; },      prefMul: 0.8, strafeMul: 0.6, fireCdMul: 0.95,
               spreadMul: 0.85, pHitAdd: 0.05, heatHold: 86, speedMul: 0.98,
               reactMul: 0.6, trackMul: 1.15, ammoMul: 1, coolingMul: 1, weaponPref: "energy",
               aim: { legs: 0, torso: 0.4, guns: 0.2, head: 0.4 } },
  berserker: { get label() { return T.pilots_berserker; },     prefMul: 0.65, strafeMul: 1.2, fireCdMul: 0.85,
               spreadMul: 1.2, pHitAdd: -0.02, heatHold: 100, speedMul: 1.05,
               reactMul: 0.85, trackMul: 0.8, ammoMul: 0.9, coolingMul: 0.95, weaponPref: "close",
               bold: true, aim: { legs: 0.1, torso: 0.9, guns: 0, head: 0 } },
  guardian:  { get label() { return T.pilots_guardian; },      prefMul: 1.1, strafeMul: 0.8, fireCdMul: 1.05,
               spreadMul: 0.9, pHitAdd: 0.03, heatHold: 80, speedMul: 0.96,
               reactMul: 1.0, trackMul: 1.1, ammoMul: 1.15, coolingMul: 1.1, weaponPref: null,
               aim: { legs: 0.1, torso: 0.5, guns: 0.4, head: 0 } },
  /* cvičný cieľ: noAttack = nevystrelí (ani poležiačky) a úmyselne nenaráža */
  dummy:     { get label() { return T.pilots_dummy; },         prefMul: 1.0, strafeMul: 1.0, fireCdMul: 1.0,
               spreadMul: 1.0, pHitAdd: 0, heatHold: 84, speedMul: 1.0,
               reactMul: 1.0, trackMul: 1.0, ammoMul: 1, coolingMul: 1, weaponPref: null,
               aim: { legs: 0, torso: 1, guns: 0, head: 0 }, noAttack: true }
};
/* nap = ako dlho (s) pilot spí ďalej, keď ho v odstavenom mechovi zobudí
   zásah či hluk, alebo keď ho trafia na strážnej plošine */
var PILOTS = [
  { name: "LÍŠKA",    pref: "locust",       strat: "ambusher", nap: 0 },
  { name: "VIETOR",   pref: "locust",       strat: "flanker", nap: 1 },
  { name: "PAVÚK",    pref: "locust",       strat: "tracker", nap: 0.5 },
  { name: "PIN",     pref: "locust",       strat: "sniper", nap: 2 },
  { name: "SRŠEŇ",    pref: "locust",       strat: "trigger", nap: 0 },
  { name: "BARAN",    pref: "jenner",       strat: "ram", nap: 3 },
  { name: "KOVÁČ",    pref: "jenner",       strat: "brawler", nap: 2.5 },
  { name: "BLESK",    pref: "jenner",       strat: "trigger", nap: 0 },
  { name: "TIGER",    pref: "jenner",       strat: "duelist", nap: 0.5 },
  { name: "VLK",      pref: "jenner",       strat: "tracker", nap: 0.5 },
  { name: "MEDVEĎ",   pref: "wolverine",    strat: "guardian", nap: 6 },
  { name: "BULLS-EYE",    pref: "wolverine",    strat: "sniper", nap: 1.5 },
  { name: "ICE",      pref: "wolverine",    strat: "heat", nap: 3 },
  { name: "ROCKET-MAN", pref: "wolverine",    strat: "missileer", nap: 4 },
  { name: "RYS",      pref: "wolverine",    strat: "flanker", nap: 0.5 },
  { name: "KLADIVO",  pref: "battlemaster", strat: "ram", nap: 4 },
  { name: "DOKTOR",   pref: "battlemaster", strat: "heat", nap: 2 },
  { name: "GUNNER",    pref: "battlemaster", strat: "trigger", nap: 1 },
  { name: "GENERÁL",  pref: "battlemaster", strat: "duelist", nap: 1 },
  { name: "KRÁĽ",     pref: "battlemaster", strat: "guardian", nap: 5 }
];
/* Nie je v rosteri, takže sa do bežných misií ani štatistík nedostane. */
var DUMMY_PILOT = { name: "DUMMY", pref: null, strat: "dummy" };
function pilotNap(e) { return (e.pilot.nap || 0) * (0.75 + Math.random() * 0.5); }
function pickPilot(def, opts) {
  if (opts.diff != null && DIFFS[opts.diff].dummy) return DUMMY_PILOT;
  if (!G.usedPilots) G.usedPilots = {};
  var hardMatch = !!opts.boss || (opts.duel && opts.diff != null && opts.diff >= 2);
  var pool = PILOTS.filter(function (pl) {
    return !G.usedPilots[pl.name] && (!hardMatch || pl.pref === def.id);
  });
  if (!pool.length) { /* roster minutý (dlhý FREE ROAM): začne odznova */
    G.usedPilots = {};
    pool = PILOTS.filter(function (pl) { return !hardMatch || pl.pref === def.id; });
  }
  if (!pool.length) /* mech bez preferovaného pilota (špeciálny mech v dueli
       po odomknutí): sadne si ktokoľvek voľný, bez ★ bonusu */
    pool = PILOTS.filter(function (pl) { return !G.usedPilots[pl.name]; });
  if (!pool.length) pool = PILOTS.slice();
  var pilot = pool[Math.floor(Math.random() * pool.length)];
  G.usedPilots[pilot.name] = true;
  return pilot;
}
/* ---------- LOADOUT NEPRIATEĽA PODĽA PILOTA ----------
   Žiadny pevný loadout: zbrane si vyberá pilot podľa stratégie a mech
   mu do toho hovorí limitmi mountov, váhy a energie — rovnaká
   validácia ako v hangári (validateLoadout), takže ani Locust už
   nenesie AC/10, ktoré by mu hangár nikdy nedovolil.
   Chuť stratégie: trigger-happy chce tatatata (guľomet, AC/10, SRM)
   a lasery skoro vôbec; zakrádač (ambusher) naopak tiché energetické
   zbrane na prvú salvu z krytu; sniper PPC/LRM z diaľky; missileer
   rakety na každom mount-e, čo unesie; ram/brawler/berserker krátky
   dosah; heat-manager chladné zbrane; kiter dlhý dosah; flanker
   ľahké a rýchle; tracker/guardian/duelist vyvážené.
   Mech pridáva vlastný charakter: Jenner silný zdroj = viac energie,
   Wolverine nosnosť = viac rakiet, BattleMaster ťažké zbrane.
   Opakovanie tej istej zbrane je možné, ale každá ďalšia má menšiu
   váhu výberu — variácie, nie kópie. Prázdny mount občas ostane
   (ľahší mech = rýchlejší podľa nákladu −10/+30 %), nikdy však
   menej než dve zbrane a aspoň jedna s dosahom 200+ m. */
var STRAT_TASTE = {
  ram:       { mg: 5,   ac10: 4,   srm: 6,   laser: 1.5, ppc: 0.5, lrm: 0.3 },
  trigger:   { mg: 6,   ac10: 6,   srm: 3,   laser: 0.6, ppc: 0.4, lrm: 1.5 },
  sniper:    { mg: 0.2, ac10: 2,   srm: 0.3, laser: 3,   ppc: 6,   lrm: 4 },
  heat:      { mg: 4,   ac10: 4,   srm: 3,   laser: 1.2, ppc: 0.3, lrm: 3 },
  brawler:   { mg: 4,   ac10: 5,   srm: 5,   laser: 2,   ppc: 1,   lrm: 0.5 },
  flanker:   { mg: 3,   ac10: 2,   srm: 4,   laser: 4,   ppc: 1,   lrm: 1 },
  kiter:     { mg: 0.5, ac10: 2,   srm: 0.5, laser: 4,   ppc: 3,   lrm: 5 },
  tracker:   { mg: 2,   ac10: 3,   srm: 2,   laser: 4,   ppc: 1.5, lrm: 3 },
  missileer: { mg: 1,   ac10: 1,   srm: 6,   laser: 1.5, ppc: 0.5, lrm: 7 },
  duelist:   { mg: 2,   ac10: 3,   srm: 2.5, laser: 3,   ppc: 3,   lrm: 2 },
  ambusher:  { mg: 1.5, ac10: 0.8, srm: 3,   laser: 6,   ppc: 3,   lrm: 0.5 },
  berserker: { mg: 5,   ac10: 5,   srm: 4,   laser: 1,   ppc: 1.5, lrm: 0.3 },
  guardian:  { mg: 1.5, ac10: 4,   srm: 2,   laser: 3,   ppc: 2,   lrm: 4 }
};
/* Špeciálne kombá dvojíc pilot + preferovaný mech (★): podpísaný
   loadout, ktorý si ten pilot na svojom mechovi vždy osadí, a každá
   zbraň v ňom má o level Mk navyše (strop Mk III). Všetky kombá
   prechádzajú rovnakou validáciou ako hangár — keby niektoré po
   úprave definícií prestalo sedieť, generátor ho ticho nahradí
   bežným výberom podľa stratégie. */
var PILOT_COMBOS = {
  "LÍŠKA":    { get label() { return T.pilots_dvojity_laser; },    mounts: { torsoR: "laser", torsoL: "laser" } },
  "VIETOR":   { get label() { return T.pilots_rychly_uder; },      mounts: { torsoR: "mg", torsoL: "srm" } },
  "PAVÚK":    { get label() { return T.pilots_stopar; },           mounts: { torsoR: "laser", torsoL: "mg" } },
  "PIN":     { get label() { return T.pilots_presna_salva; },     mounts: { torsoR: "laser", torsoL: "srm" } },
  "SRŠEŇ":    { get label() { return T.pilots_tatatata; },         mounts: { torsoR: "mg", torsoL: "mg" } },
  "BARAN":    { get label() { return T.pilots_dvojity_srm; },      mounts: { armR: "srm", armL: "mg", shoulderR: "srm" } },
  "KOVÁČ":    { get label() { return T.pilots_tazka_ruka; },       mounts: { armR: "ac10", armL: "mg", shoulderR: "srm" } },
  "BLESK":    { get label() { return T.pilots_tatatata; },         mounts: { armR: "ac10", armL: "mg", shoulderR: "mg" } },
  "TIGER":    { get label() { return T.pilots_laserova_stena; },   mounts: { armR: "laser", armL: "laser", shoulderR: "lrm" } },
  "VLK":      { get label() { return T.pilots_vlci_lov; },         mounts: { armR: "laser", armL: "srm", shoulderR: "lrm" } },
  "MEDVEĎ":   { get label() { return T.pilots_strazna_veza; },     mounts: { armR: "ac10", armL: "laser", shoulderR: "lrm" } },
  "BULLS-EYE":    { get label() { return T.pilots_jedna_rana; },       mounts: { armR: "ppc", armL: "mg" } },
  "ICE":      { get label() { return T.pilots_chladna_palba; },    mounts: { armR: "ac10", armL: "ac10", shoulderR: "lrm" } },
  "ROCKET-MAN": { get label() { return T.pilots_dvojity_lrm; },      mounts: { armR: "lrm", armL: "srm", shoulderR: "lrm" } },
  "RYS":      { get label() { return T.pilots_dvojity_srm; },      mounts: { armR: "laser", armL: "srm", shoulderR: "srm" } },
  "KLADIVO":  { get label() { return T.pilots_baranidlo; },        mounts: { armR: "ac10", armL: "mg", shoulderR: "srm", shoulderL: "srm" } },
  "DOKTOR":   { get label() { return T.pilots_chladna_palba; },    mounts: { armR: "ac10", armL: "ac10", shoulderR: "lrm", shoulderL: "lrm" } },
  "GUNNER":    { get label() { return T.pilots_tatatata; },         mounts: { armR: "ac10", armL: "ac10", shoulderR: "mg", shoulderL: "mg" } },
  "GENERÁL":  { get label() { return T.pilots_velitelsky_set; },   mounts: { armR: "ppc", armL: "laser", shoulderR: "lrm", shoulderL: "srm" } },
  "KRÁĽ":     { get label() { return T.pilots_dvojity_lrm; },      mounts: { armR: "ppc", armL: "ac10", shoulderR: "lrm", shoulderL: "lrm" } }
};
/* Meno pilota pre hráča. Roster, štatistiky aj kombá držia pôvodné meno
   ako kľúč, preklad z jazykového súboru (defs.pilots) sa berie až pri
   výpise — prepnutie jazyka tak štatistiky nerozdelí. */
function pilotName(name) { return SL_TEXTS.defs.pilots[name] || name; }
function enemyLoadoutFor(def, pilot) {
  /* cvičný cieľ nesie vždy základnú výzbroj mecha, nech je test opakovateľný */
  if (pilot === DUMMY_PILOT) return { keys: defaultLoadout(def), combo: null };
  if (pilot && pilot.pref === def.id && PILOT_COMBOS[pilot.name]) {
    var combo = PILOT_COMBOS[pilot.name];
    var ckeys = def.mounts.map(function (m) { return combo.mounts[m.id] || null; });
    var cv = validateLoadout(def, ckeys);
    if (cv.ok && cv.count >= 2) return { keys: ckeys, combo: combo.label };
  }
  var taste = STRAT_TASTE[pilot ? pilot.strat : "duelist"] || STRAT_TASTE.duelist;
  var flavor = { laser: 1, ppc: 1, ac10: 1, lrm: 1, srm: 1, mg: 1 };
  if (def.id === "jenner") { flavor.laser = 1.35; flavor.ppc = 1.35; }
  else if (def.id === "wolverine") { flavor.lrm = 1.35; flavor.srm = 1.35; }
  else if (def.id === "battlemaster") { flavor.ppc = 1.15; flavor.lrm = 1.15; }
  else if (def.id === "locust") { flavor.mg = 1.2; }
  var keys = def.mounts.map(function () { return null; });
  var chosen = {}, chosenCount = 0, hasLong = false;
  def.mounts.forEach(function (mt, i) {
    var remaining = def.mounts.length - i; /* vrátane tohto mountu */
    var cands = [];
    WKEYS.forEach(function (k) {
      var trial = keys.slice(); trial[i] = k;
      if (!validateLoadout(def, trial).ok) return;
      if (remaining === 1 && !hasLong && WEAPONS[k].range < 200) return;
      var w = (taste[k] || 1) * (flavor[k] || 1)
        * Math.pow(0.45, chosen[k] || 0);
      cands.push([k, w]);
    });
    /* prázdny mount len ak aj potom ostanú aspoň dve zbrane a
       posledný mount nesmie zostať prázdny bez dlhej zbrane */
    if (chosenCount + remaining > 2 && (remaining > 1 || hasLong))
      cands.push([null, 0.3]);
    if (!cands.length) return;
    var total = 0;
    cands.forEach(function (c) { total += c[1]; });
    var roll = Math.random() * total, pick = cands[cands.length - 1][0];
    for (var j = 0; j < cands.length; j++) {
      roll -= cands[j][1];
      if (roll <= 0) { pick = cands[j][0]; break; }
    }
    keys[i] = pick;
    if (pick) {
      chosen[pick] = (chosen[pick] || 0) + 1;
      chosenCount++;
      if (WEAPONS[pick].range >= 200) hasLong = true;
    }
  });
  if (chosenCount < 2 || !validateLoadout(def, keys).ok)
    return { keys: defaultLoadout(def), combo: null };
  return { keys: keys, combo: null };
}
/* Level Mk každej zbrane zvlášť: základ podľa triedy a obtiažnosti
   (ľahký Mk I, stredný Mk II, ťažký/boss Mk III, VETERÁN +1), ale
   každá zbraň si hodí vlastnú variáciu −1/0/+1 — dva rovnaké mechy
   nemajú rovnakú výzbroj ani rovnaké levely. KADET a ESO majú základ
   pevný, variácia je tam len občasná (15 %). Kombo dvojice
   pilot+mech pridáva +1 každej podpísanej zbrani. */
function enemyWeaponLevels(def, keys, cls, ai, opts, combo) {
  var base = ai.weaponLevel != null ? ai.weaponLevel
    : Math.min(2, (opts.boss || cls === "heavy" ? 2 : cls === "medium" ? 1 : 0)
      + (ai.wlAdd || 0));
  return keys.map(function (k) {
    if (!k) return 0;
    var r = Math.random(), d = 0;
    if (ai.weaponLevel === 0) d = r < 0.15 ? 1 : 0;
    else if (ai.weaponLevel === 2) d = r < 0.15 ? -1 : 0;
    else d = r < 0.25 ? -1 : r < 0.75 ? 0 : 1;
    return clamp(base + d + (combo ? 1 : 0), 0, 2);
  });
}
/* ---------- ŽIVOTNÉ ŠTATISTIKY PILOTOV ----------
   Každému z 20 AI pilotov sa interne eviduje celý život: misie,
   výhry/prehry, úmrtia a prežitia, zabitia hráča, spôsobené a prijaté
   poškodenie, škoda na meste/konvoji, salvy, zásahy, prehriatia,
   nasadenia na preferovanom mechovi a čas v boji. Na konci misie
   z toho vzniknú ocenenia v štýle Worms a tabuľka pilotov misie;
   celý roster je v hangári pod profilom pilota.
   Perzistencia: jeden objekt PILOT_STATS, ukladá sa spolu s profilom
   hráča (profile.js). */
function blankPilotStats() {
  return { missions: 0, deployments: 0, wins: 0, losses: 0, unfinished: 0,
    deaths: 0, survived: 0, kills: 0, shots: 0, hits: 0,
    dmgDealt: 0, dmgTaken: 0, objDmg: 0, overheats: 0,
    prefDeployments: 0, timeAlive: 0, streak: 0, bestStreak: 0,
    lastMissionSeq: 0, byMech: {}, byMission: {} };
}
var PILOT_STATS = {};
PILOTS.forEach(function (pl) { PILOT_STATS[pl.name] = blankPilotStats(); });
var pilotMissionSeq = 0;
var pilotStatsOpen = false;
function pilotStatsOf(name) {
  if (!PILOT_STATS[name]) PILOT_STATS[name] = blankPilotStats();
  return PILOT_STATS[name];
}
function pilotMechName(id) {
  for (var i = 0; i < MECHS.length; i++)
    if (MECHS[i].id === id) return enemyMechName(MECHS[i]);
  return String(id || "").toUpperCase();
}
function fmtPilotTime(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  return Math.floor(sec / 60) + ":" + ("0" + sec % 60).slice(-2);
}
/* Nasadenie pilota do misie: účasť sa počíta hneď pri spawne, takže
   aj odchod uprostred misie má pilota zapísaného. Misie sa počítajú
   raz na misiu aj keď sa pilot v dlhom FREE ROAM nasadí viackrát. */
function registerPilotDeployment(e, def, opts) {
  if (!G.pilotSeq) G.pilotSeq = ++pilotMissionSeq;
  /* spawn po konci misie sa do životných štatistík nepíše */
  var statsLive = !G.over && !G.pilotStatsFinalized;
  var st = pilotStatsOf(e.pilot.name);
  if (statsLive) {
    st.deployments++;
    if (st.lastMissionSeq !== G.pilotSeq) {
      st.lastMissionSeq = G.pilotSeq;
      st.missions++;
      st.byMission[G.mission.id] = (st.byMission[G.mission.id] || 0) + 1;
    }
    st.byMech[def.id] = (st.byMech[def.id] || 0) + 1;
    if (e.pilotMatch) st.prefDeployments++;
  }
  var rec = { name: e.pilot.name, strat: e.pilot.strat, mechId: def.id,
    mechName: opts.duel ? def.name : enemyMechName(def), match: !!e.pilotMatch, boss: !!opts.boss,
    duel: !!opts.duel, spawnT: G.elapsed || 0, deathT: null, alive: true,
    shots: 0, hits: 0, dmgDealt: 0, dmgTaken: 0, objDmg: 0,
    overheats: 0, kills: 0, enteredCombat: false, timeAlive: 0 };
  if (!G.pilotRecs) G.pilotRecs = [];
  G.pilotRecs.push(rec);
  return rec;
}
/* Výsledok misie z pohľadu pilotov, práve raz (volá commitDriver):
   výhra/prehra raz na pilota a misiu, prežitie a čas v boji za
   každé nasadenie, ktoré na konci ešte stojí. */
function finalizePilotStats(result) {
  if (!G || G.pilotStatsFinalized || !G.pilotRecs) return;
  G.pilotStatsFinalized = true;
  var seen = {};
  G.pilotRecs.forEach(function (rec) {
    var st = pilotStatsOf(rec.name);
    if (rec.alive) {
      rec.timeAlive = Math.max(0, (G.elapsed || 0) - rec.spawnT);
      st.survived++;
      st.timeAlive += rec.timeAlive;
    }
    if (seen[rec.name]) return;
    seen[rec.name] = true;
    if (result === "win") {
      st.wins++;
      st.streak++;
      st.bestStreak = Math.max(st.bestStreak, st.streak);
    } else if (result === "loss") {
      st.losses++;
      st.streak = 0;
    } else st.unfinished++;
  });
}
function pilotStatNums(st) {
  return "<span><b>" + st.missions + T.pilots_misii
    + "<span class='hot'><b>" + st.wins + "–" + st.losses + T.pilots_vyhry_prehry
    + "<span><b>" + st.deaths + " / " + st.survived + T.pilots_padol_prezil
    + "<span class='hot'><b>" + st.kills + T.pilots_zabiti + DRIVER.name + "</span>"
    + "<span><b>" + Math.round(st.dmgDealt) + T.pilots_dmg_hraca + DRIVER.name + "</span>"
    + "<span><b>" + Math.round(st.dmgTaken) + T.pilots_dmg_prijal
    + (st.objDmg > 0 ? "<span><b>" + Math.round(st.objDmg) + T.pilots_dmg_ciel : "")
    + "<span><b>" + st.shots + T.pilots_salv
    + "<span><b>" + st.overheats + T.pilots_prehriati;
}
function renderPilotStats() {
  var el = document.getElementById("pilotStatsPanel");
  if (!el) return;
  var played = PILOTS.filter(function (pl) {
    return PILOT_STATS[pl.name].missions > 0;
  });
  function leader(key) {
    var best = null;
    PILOTS.forEach(function (pl) {
      var v = PILOT_STATS[pl.name][key];
      if (v > 0 && (!best || v > best.v)) best = { name: pilotName(pl.name), v: v };
    });
    return best;
  }
  var lw = leader("wins"), lk = leader("kills"), ld = leader("dmgDealt");
  var sum = played.length
    ? T.pilots_odohranych_misii + DRIVER.missions + "</b>"
      + (lw ? T.pilots_najviac_vyhier + lw.name + " (" + lw.v + ")</b>" : "")
      + (lk ? T.pilots_zabil + DRIVER.name + " <b>" + lk.name + " (" + lk.v + "×)</b>" : "")
      + (ld ? T.pilots_najvacsia_hrozba + ld.name + " (" + Math.round(ld.v) + T.pilots_dmg : "")
    : T.pilots_20_pilotov_caka_na_prvu_misiu_statistiky_sa_zacnu_pi;
  var html = "<button type='button' class='ps-toggle' id='pilotStatsToggle' aria-expanded='"
    + (pilotStatsOpen ? "true" : "false") + "'>"
    + T.pilots_piloti_zivotne_statistiky
    + "<span class='ps-sum'>" + sum + "</span>"
    + "<span class='ps-arrow'>" + (pilotStatsOpen ? T.input_zbalit : T.input_rozbalit) + "</span></button>";
  if (pilotStatsOpen) {
    var rows = PILOTS.map(function (pl, i) {
      return { pl: pl, st: PILOT_STATS[pl.name], i: i };
    }).sort(function (a, b) {
      return b.st.wins - a.st.wins || b.st.missions - a.st.missions
        || b.st.dmgDealt - a.st.dmgDealt || a.i - b.i;
    }).map(function (r) {
      var pl = r.pl, st = r.st;
      return "<div class='ps-row'><div class='ps-id'><b>" + pilotName(pl.name) + "</b><span>"
        + PILOT_STRATS[pl.strat].label + T.pilots_preferuje + pilotMechName(pl.pref)
        + (st.prefDeployments ? T.pilots_nasadeny_na_nom + st.prefDeployments + "×" : "")
        + (st.bestStreak > 1 ? T.pilots_najlepsia_seria + st.bestStreak + T.pilots_vyhier : "")
        + "</span></div><div class='ps-nums'>" + pilotStatNums(st) + "</div></div>";
    }).join("");
    html += "<div class='ps-rows'>" + rows + "</div>"
      + T.pilots_vyhra_pilota_tvoja_prehra_aj_pad_mesta_ci_konvoja_od
      + "</div>";
  }
  el.innerHTML = html;
  var btn = document.getElementById("pilotStatsToggle");
  if (btn) btn.onclick = function () {
    pilotStatsOpen = !pilotStatsOpen;
    renderPilotStats();
    var b2 = document.getElementById("pilotStatsToggle");
    if (b2 && b2.focus) { try { b2.focus({ preventScroll: true }); } catch (err) { b2.focus(); } }
  };
}
/* Koniec misie v štýle Worms: ocenenia boja + piloti tejto misie
   s ich životnými číslami po zapísaní výsledku. */
function pilotEndStatsHtml() {
  if (!G || !G.pilotRecs || !G.pilotRecs.length) return "";
  var agg = {}, order = [];
  G.pilotRecs.forEach(function (rec) {
    if (!agg[rec.name]) {
      agg[rec.name] = { name: rec.name, shots: 0, hits: 0, dmgDealt: 0,
        dmgTaken: 0, objDmg: 0, overheats: 0, kills: 0, alive: false,
        deathT: null, timeAlive: 0, deployments: 0 };
      order.push(rec.name);
    }
    var a = agg[rec.name];
    a.shots += rec.shots; a.hits += rec.hits;
    a.dmgDealt += rec.dmgDealt; a.dmgTaken += rec.dmgTaken;
    a.objDmg += rec.objDmg; a.overheats += rec.overheats;
    a.kills += rec.kills; a.deployments++;
    if (rec.alive) a.alive = true;
    if (rec.deathT != null && (a.deathT == null || rec.deathT < a.deathT))
      a.deathT = rec.deathT;
    a.timeAlive += rec.timeAlive || 0;
  });
  var list = order.map(function (n) { return agg[n]; });
  function top(key, min) {
    var best = null;
    list.forEach(function (a) {
      if (a[key] >= min && (!best || a[key] > best[key])) best = a;
    });
    return best;
  }
  var awards = [];
  if (G.killerName)
    awards.push([T.pilots_zabijak + DRIVER.name, G.killerName, T.pilots_posledny_zasah_bol_jeho]);
  var t;
  if ((t = top("dmgDealt", 1)))
    awards.push([T.pilots_najvacsia_hrozba_2, t.name,
      Math.round(t.dmgDealt) + T.pilots_poskodenia_do_tvojho_mecha]);
  if ((t = top("objDmg", 1)))
    awards.push([T.pilots_demolator, t.name,
      Math.round(t.objDmg) + T.pilots_poskodenia_na_meste_konvoji]);
  if ((t = top("dmgTaken", 40)))
    awards.push([T.pilots_zelezny_muz, t.name,
      T.pilots_zniesol + Math.round(t.dmgTaken) + T.pilots_poskodenia
      + (t.alive ? T.pilots_a_stale_stoji : "")]);
  if ((t = top("shots", 3)))
    awards.push([T.pilots_trigger_happy_2, t.name,
      t.shots + T.pilots_salv_2 + t.hits + T.pilots_zasahov_do_teba]);
  if ((t = top("overheats", 1)))
    awards.push([T.pilots_horuca_hlava, t.name,
      t.overheats + T.pilots_nudzove_vypnutie_z_prehriatia]);
  if (G.pilotRecs.length >= 3) {
    var first = null;
    list.forEach(function (a) {
      if (a.deathT != null && (!first || a.deathT < first.deathT)) first = a;
    });
    if (first)
      awards.push([T.pilots_prvy_padly, first.name,
        T.pilots_dole_po + fmtPilotTime(first.deathT - (G.pilotRecs[0].spawnT || 0)) + T.pilots_boja]);
    var ghost = list.filter(function (a) {
      return a.alive && a.shots === 0;
    })[0];
    if (ghost)
      awards.push([T.pilots_duch, ghost.name, T.pilots_ani_raz_nevystrelil_a_prezil]);
  }
  if (G.pilotRecs.length >= 2) {
    var last = null;
    list.forEach(function (a) {
      if (a.alive && (!last || a.timeAlive > last.timeAlive)) last = a;
    });
    if (last)
      awards.push([T.pilots_posledny_stojaci, last.name,
        T.pilots_v_boji + fmtPilotTime(last.timeAlive) + T.pilots_a_stale_na_nohach]);
  }
  awards = awards.slice(0, 6);
  var awardsHtml = awards.length
    ? "<div class='awards'><h3>" + T.pilots_ocenenia_boja + "</h3><div class='award-grid'>"
      + awards.map(function (a) {
          return "<div class='award'><span class='a-title'>" + a[0]
            + "</span><span class='a-name'>" + pilotName(a[1])
            + "</span><span class='a-detail'>" + a[2] + "</span></div>";
        }).join("")
      + "</div></div>"
    : "";
  var rows = G.pilotRecs.slice().sort(function (a, b) {
    return (b.dmgDealt + b.objDmg) - (a.dmgDealt + a.objDmg)
      || b.dmgTaken - a.dmgTaken;
  }).map(function (rec) {
    var st = pilotStatsOf(rec.name);
    return "<div class='ps-row'><div class='ps-id'><b>"
      + (rec.match ? "★ " : "") + pilotName(rec.name) + "</b><span>"
      + PILOT_STRATS[rec.strat].label + " · " + rec.mechName
      + (rec.boss ? T.pilots_golias : "")
      + " · " + (rec.alive ? T.pilots_prezil : T.pilots_padol)
      + "</span></div><div class='ps-nums'>"
      + "<span><b>" + Math.round(rec.dmgDealt) + T.pilots_dmg_hraca + DRIVER.name + "</span>"
      + (rec.objDmg > 0 ? "<span><b>" + Math.round(rec.objDmg) + T.pilots_dmg_ciel : "")
      + "<span><b>" + Math.round(rec.dmgTaken) + T.pilots_dmg_prijal
      + "<span><b>" + rec.shots + " / " + rec.hits + T.pilots_salv_zasahov
      + (rec.overheats ? "<span class='hot'><b>" + rec.overheats + T.pilots_prehriati : "")
      + "<span class='hot'><b>" + st.missions + " · " + st.wins + "–" + st.losses
      + T.pilots_zivot_misii_v_p
      + "</div></div>";
  }).join("");
  return awardsHtml
    + T.pilots_piloti_v_misii_zivotne_statistiky
    + rows + "</div>";
}

/* Munícia nepriateľa: energetické zbrane (laser/PPC) sú obmedzené
   len teplom, balistika a rakety majú konečné zásoby — salvy/dávky,
   nie jednotlivé projektily. Rakety podľa veľkosti mecha rovnakou
   tabuľkou ako hráč (rocketSalvosFor), pilot/stratégia/duel/boss
   majú svoje násobky navyše. */

/* ============================================================
   STEEL LEGION — SPOLOČNÉ DEFINÍCIE MECHOV A ZBRANÍ (shared resource)
   (assets/js/mech-defs.js)

   Texty tu (name/cls/desc/profile, labely mountov) sú slovenský
   základ; hra ich pri štarte prekryje jazykovým súborom
   assets/i18n/sk.js (sekcia defs), takže preklad patrí tam.

   Tento súbor je jediný zdroj pravdy pre demo aj ostrú verziu hry.
   Obe hry ho načítajú ako klasický skript a čítajú z neho:
   štatistiky, proporcie a siluetu, kokpit, rozloženie zbraní
   (vrátane asymetrie) aj vlastnosti. Keď sa v deme doladí mech,
   ostrá verzia ho prevezme s tými istými hodnotami — stačí
   skopírovať tento súbor, nič sa neprepisuje ručne.

   Začíname 4 mechami (unlock.type = "start"). Ďalšie mechy
   pribudnú ako bonus za vyhratú bonus misiu:
     unlock: { type: "bonus-mission", mission: "id-misie" }
   Profil, body, odmeny, rebríček a multiplayer sa zatiaľ
   neriešia — štruktúra je na ne pripravená, nič viac.

   Mount pointy (mounts[]): každý mech má vlastné montážne body
   (armL/armR ruky, shoulderL/shoulderR plecia, torsoL/torsoR boky
   trupu u mechov bez rúk) a každý mount má vlastný limit váhy
   (maxWeight). Mech ako celok má limity limits.weight (celková
   váha zbraní v tonách) a limits.energy (odber energie). Počet
   mountov JE počet pozícií v paneli zbraní (slots = mounts.length):
   mech s 3 mountmi ukazuje presne 3 pozície, žiadnu štvrtú, do
   ktorej sa už nič nezmestí. Výber zbraní limity vynucuje:
   napríklad scoutovi sa na plece rakety dať nedajú — nemá plecný
   mount a LRM je na jeho bok trupu príliš ťažké. Najväčší mech
   má dva mounty na rukách a dva na pleciach a limity tak vysoké,
   že si môže zobrať akúkoľvek kombináciu. Asymetria je preto
   hlavne na ňom, na ostatných minimálna.
   loadout = predvolené osadenie mountov zbraňami.
   Mechy nie sú lineárne: mech 2 (JENNER) a mech 3 (WOLVERINE) sú
   vyrovnaná dvojica rovnakej triedy s iným profilom — JENNER má
   silnejší energetický zdroj, takže unesie viac laserov, WOLVERINE
   má vyššiu nosnosť a stabilitu, takže unesie viac rakiet.
   ============================================================ */
window.STEEL_LEGION = (function () {
  "use strict";

  var WEAPONS = {
    laser: { name: "Medium Laser", type: "ENERGIA",   dmg: 13, heat: 4,   cd: 0.55, range: 320, weight: 2, energy: 3, mag: 0,   desc: "Okamžitý lúč. Spoľahlivý ako východ slnka." },
    ppc:   { name: "PPC Kanón",    type: "ENERGIA",   dmg: 30, heat: 11,  cd: 1.6,  range: 520, weight: 7, energy: 7, mag: 0,   desc: "Časticová búrka v trubici. Veľa tepla, veľa rešpektu." },
    ac10:  { name: "AC/10 Autokanón", type: "BALISTIKA", dmg: 7, heat: 3,  cd: 0.22, range: 420, weight: 6, energy: 2, mag: 240, desc: "Rýchlopalné staré železo. Drž spúšť a sype tatatata." },
    lrm:   { name: "LRM-10 Rakety", type: "RAKETY",   dmg: 7,  heat: 5,   cd: 2.2,  range: 600, weight: 5, energy: 2, mag: 0, minRange: 45, desc: "Šesť rakiet dlhého dosahu po vysokom oblúku, bez navádzania." },
    srm:   { name: "SRM-4 Rakety",  type: "RAKETY",   dmg: 11, heat: 4,   cd: 1.3,  range: 200, weight: 3.5, energy: 2, mag: 0, minRange: 18, desc: "Krátky dosah, plochá dráha a rozptyl okolo mieridla." },
    mg:    { name: "Guľomet",       type: "BALISTIKA", dmg: 3, heat: 0.5, cd: 0.09, range: 150, weight: 1, energy: 1, mag: 600, desc: "Sype, kým držíš spúšť — zastaví ho až prehriatie." }
  };

  /* twist  = o koľko stupňov sa veža (torzo) otočí na každú stranu od nôh.
     rear   = násobiteľ poškodenia pri zásahu do chrbta (reaktor); čím väčší
              mech, tým menej citlivý chrbát. Platí symetricky.
     sensor = dosah senzora v metroch, každý mech vlastný (skaut najlepší,
              najväčší najkratší). Platí symetricky pre hráča aj nepriateľov:
              kontakt na radare/minimape len v tomto dosahu a na dohľad.
     lights = reflektory podľa veľkosti: go = lampy na trupe svietia kam mech
              ide (smer nôh, široký kužeľ, slabšie; BattleMaster 4 do prednej
              pologule), aim = lampy po stranách hlavy svietia kam sa mieri,
              track = lampy, ktoré stále sledujú cieľ (kardan nezávislý
              od veže, úzky kužeľ, silnejšie). Wolverine má namiesto aim
              jednu track lampu na ramene, Locust 1+1. Každá
              lampa má vlastné hp a dá sa rozstrieľať. Platí symetricky.
              Go lampy modelov sú na panve, idú s nohami.
              goTilt = sklon go lámp nadol v radiánoch, inak 0,055 ≈ 3°.
              Závisí od výšky lampy: nižšia lampa potrebuje menší sklon,
              aby svietila rovnako ďaleko.
              aimTilt = to isté pre aim lampy, inak 0 (rovno s mieridlom);
              záporné svieti vyššie (Locust o 1°).
              goAngle = šírka kužeľa go lampy v radiánoch (inak 0,85).
              goFan = natočenie krajnej go lampy do strany v radiánoch
              (BattleMaster 1,17 ≈ 67°, štyri lampy tak pokryjú 180°).
              trackTo = kam sa track lampa dotočí voči veži, [vľavo, vpravo]
              v radiánoch; ďalej jej bráni vlastný mech (slepý uhol).
              goHp, goPower = vlastné hp a násobok jasu go lámp,
              ak sa líšia od ostatných (Jenner, Locust).
     build  = proporcie siluety; cockpit = rám a displeje kabíny.
              hunch = predklon trupu v stoji (rad).
              motion = pohyb trupu podľa rýchlosti (LOCUST, CATAPULT): top =
              rýchlosť v m/s pre plný účinok, lean = predklon navyše v
              behu, brake = záklon pri prudkom brzdení, step = výška kroku
              (inak 0,34), lift = o koľko vyššie dvíha nohy v behu, bob =
              zvislé hojdanie (inak 0,12), roll = násobok kolísania do
              strán, rigid = zbrane sú pevne na trupe a nekývu sa.
     rainproof = dážď mu nevadí: nešmýka sa, senzor a pilot vidia ako
              za sucha (chladí ho ako každého).
     mounts[].only = zbrane, ktoré mount vezme (inak všetky),
     mounts[].reach = násobok ich dostrelu (horné pody CATAPULTA 1,2). */
  var MECHS = [
    {
      id: "locust", name: "LOCUST", desig: "LCT-1V", tons: 20, cls: "ĽAHKÝ · SKAUT",
      armor: 120, speed: 33, heat: 14, slots: 2, scale: 0.82,
      twist: 170, twistRate: 1.7, rear: 1.8, turn: 1.15, sensor: 200, rainproof: true,
      colHex: "#7a8c5a", col2Hex: "#4c5c3a", accent: "#c96a2c", marking: "03",
      desc: "20 ton papiera a odvahy. Najrýchlejší v hangári, ale jeden zásah z PPC a píšeš domov z nemocnice.",
      profile: "rýchlosť a veža ±170° — limity sú tesné vo všetkom",
      unlock: { type: "start" },
      primary: "laser",
      limits: { weight: 6, energy: 6 },
      mounts: [
        { id: "torsoL", kind: "torso", label: "ĽAVÝ BOK TRUPU", maxWeight: 3.5 },
        { id: "torsoR", kind: "torso", label: "PRAVÝ BOK TRUPU", maxWeight: 3.5 }
      ],
      loadout: { torsoR: "laser", torsoL: "mg" },
      build: {
        legStyle: "reverse", legLen: 1.434, legThick: 0.6, stance: 0.78, foot: 1.25,
        torsoW: 0.66, torsoH: 0.88, torsoD: 0.82, shoulder: 0.5, armLen: 0.9,
        arms: false, head: "sensor", hunch: 0.157, pack: 0.65, tanks: 0, antenna: 2.3,
        /* beží ako velociraptor: 9° predklon v stoji, 20° v šprinte */
        motion: { top: 14, lean: 0.192, brake: 0.244, lift: 0.5, bob: 0.09, rigid: true }
      },
      cockpit: { style: "wide", pillar: 0.55, screens: 1, dash: 0.8, accent: "#37e0c8" },
      /* jedna pod nosom na cestu, jedna pri kabíne mieri. Bežec potrebuje
         vidieť ďaleko pred seba: cestná je užšia, jasnejšia a drží sklon,
         aj keď sa trup v šprinte nakláňa */
      lights: { hp: 13, go: 1, aim: 1, aimTilt: -0.01745, goPower: 2, goTilt: 0.075, goAngle: 0.55 }
    },
    {
      id: "jenner", name: "JENNER", desig: "JR7-D", tons: 35, cls: "ĽAHKÝ · ÚTOČNÝ",
      armor: 210, speed: 29, heat: 13, slots: 3, scale: 0.92,
      twist: 120, twistRate: 1.45, rear: 1.55, turn: 1.0, sensor: 188,
      colHex: "#8c7a4a", col2Hex: "#5c4c2e", accent: "#a03a2a", marking: "11",
      desc: "Rýchly bitkár na krátku vzdialenosť. Silný energetický zdroj: unesie lasery tam, kde Wolverine musí šetriť.",
      profile: "silný energetický zdroj — lasery áno, ťažké rakety nie",
      unlock: { type: "start" },
      primary: "laser",
      limits: { weight: 11, energy: 15 },
      mounts: [
        { id: "armL", kind: "arm", label: "ĽAVÁ RUKA", maxWeight: 6 },
        { id: "armR", kind: "arm", label: "PRAVÁ RUKA", maxWeight: 6 },
        { id: "shoulderR", kind: "shoulder", label: "PRAVÉ PLECE", maxWeight: 5.5 }
      ],
      loadout: { armL: "laser", armR: "mg", shoulderR: "lrm" },
      build: {
        legStyle: "reverse", legLen: 1.14, legThick: 0.78, stance: 0.9, foot: 1.1,
        torsoW: 0.86, torsoH: 0.96, torsoD: 0.98, shoulder: 0.85, armLen: 0.95,
        arms: true, head: "standard", hunch: 0.12, pack: 0.85, tanks: 1, antenna: 1.4
      },
      cockpit: { style: "angled", pillar: 0.8, screens: 2, dash: 0.9, accent: "#ffb347" },
      /* jedna široká pod nosom na cestu, dve po stranách hlavy mieria;
         spodná je len jedna, preto svieti aj vydrží o polovicu viac
         a je sklopená na cestu (inak by jas na zemi nebolo vidno) */
      lights: { hp: 12, go: 1, aim: 2, goHp: 18, goPower: 1.8, goTilt: 0.115 }
    },
    {
      id: "wolverine", name: "WOLVERINE", desig: "WVR-6R", tons: 55, cls: "STREDNÝ · UNIVERZÁL",
      armor: 340, speed: 23, heat: 16, slots: 3, scale: 1.05,
      twist: 80, twistRate: 1.15, rear: 1.35, turn: 0.85, sensor: 176,
      colHex: "#5a707c", col2Hex: "#36444c", accent: "#c9862e", marking: "07",
      desc: "Stabilná platforma na rakety. Nosnosť má na rozdávanie, ale energetický zdroj je slabší — lasery si musí dávkovať.",
      profile: "nosnosť a stabilita — viac rakiet, energia len na jeden laser",
      unlock: { type: "start" },
      primary: "ac10",
      limits: { weight: 22, energy: 8 },
      mounts: [
        { id: "armL", kind: "arm", label: "ĽAVÁ RUKA", maxWeight: 8 },
        { id: "armR", kind: "arm", label: "PRAVÁ RUKA", maxWeight: 8 },
        { id: "shoulderR", kind: "shoulder", label: "PRAVÉ PLECE", maxWeight: 6 }
      ],
      loadout: { armL: "ac10", armR: "laser", shoulderR: "srm" },
      build: {
        legStyle: "humanoid", legLen: 1.0, legThick: 1.0, stance: 1.0, foot: 1.0,
        torsoW: 1.0, torsoH: 1.0, torsoD: 1.0, shoulder: 1.0, armLen: 1.0,
        arms: true, head: "standard", hunch: 0, pack: 1.0, tanks: 2, antenna: 1.65
      },
      cockpit: { style: "standard", pillar: 1.0, screens: 2, dash: 1.0, accent: "#37e0c8" },
      /* dve na cestu a jedna otočná na ľavom ramene, ktorá sleduje cieľ;
         doprava jej od 40° bráni vlastná hlava a zbraňový pod */
      lights: { hp: 14, go: 2, aim: 0, track: 1, goTilt: 0.03, trackTo: [-1.5, 0.7] }
    },
    {
      id: "battlemaster", name: "BATTLEMASTER", desig: "BLR-1G", tons: 85, cls: "ŤAŽKÝ · VELITELSKÝ",
      armor: 520, speed: 18, heat: 20, slots: 4, scale: 1.40,
      twist: 45, twistRate: 0.85, rear: 1.15, turn: 0.62, sensor: 156,
      colHex: "#7c5a4a", col2Hex: "#4c3428", accent: "#8f2f24", marking: "01",
      desc: "85 ton argumentov. Pomalý, ale keď dorazí, diskusia sa končí. Štyri mounty: dve ruky, dve plecia.",
      profile: "váha ani energia ho prakticky neobmedzujú — akákoľvek kombinácia",
      unlock: { type: "start" },
      primary: "ppc",
      limits: { weight: 40, energy: 40 },
      mounts: [
        { id: "armL", kind: "arm", label: "ĽAVÁ RUKA", maxWeight: 12 },
        { id: "armR", kind: "arm", label: "PRAVÁ RUKA", maxWeight: 12 },
        { id: "shoulderL", kind: "shoulder", label: "ĽAVÉ PLECE", maxWeight: 12 },
        { id: "shoulderR", kind: "shoulder", label: "PRAVÉ PLECE", maxWeight: 12 }
      ],
      loadout: { armR: "ppc", armL: "mg", shoulderL: "lrm", shoulderR: "laser" },
      build: {
        legStyle: "humanoid", legLen: 0.88, legThick: 1.35, stance: 1.18, foot: 1.15,
        torsoW: 1.28, torsoH: 1.08, torsoD: 1.18, shoulder: 1.45, armLen: 1.05,
        arms: true, head: "command", hunch: -0.02, pack: 1.25, tanks: 2, antenna: 0.75
      },
      cockpit: { style: "armored", pillar: 1.7, screens: 2, dash: 1.25, accent: "#ff7a5c" },
      /* svetelná rampa so štyrmi lampami pod hlavou: veliteľský stroj
         svieti aj po dvoch zásahoch, každá lampa zvlášť je krehkejšia */
      lights: { hp: 11, go: 4, aim: 2, goTilt: 0.3, goFan: 1.17 }
    },
    {
      /* extra mech: odomkne sa až po splnení oboch špeciálnych
         misií (ČIERNA SKRINKA + CARNAGE) */
      id: "catapult", name: "CATAPULT", desig: "CPLT-C1", tons: 65, cls: "ŤAŽKÝ · RAKETOVÝ",
      armor: 430, speed: 21, heat: 18, slots: 4, scale: 1.16,
      twist: 105, twistRate: 1.0, rear: 1.25, turn: 0.72, sensor: 184,
      colHex: "#6a5a7c", col2Hex: "#453a52", accent: "#d98a2b", marking: "13",
      desc: "65 ton a dva raketové pody na pleciach. Z diaľky dážď rakiet, zblízka lasery — a nohy ako vták, čo sa práve rozhodol neodletieť.",
      profile: "horné pody sú len na rakety a dostrelia o 20 % ďalej",
      unlock: { type: "special-pair", missions: ["blackbox", "carnage"] },
      primary: "laser",
      limits: { weight: 26, energy: 14 },
      mounts: [
        { id: "armL", kind: "arm", label: "ĽAVÁ RUKA", maxWeight: 7 },
        { id: "armR", kind: "arm", label: "PRAVÁ RUKA", maxWeight: 7 },
        { id: "shoulderL", kind: "shoulder", label: "ĽAVÉ PLECE", maxWeight: 8, only: ["lrm", "srm"], reach: 1.2 },
        { id: "shoulderR", kind: "shoulder", label: "PRAVÉ PLECE", maxWeight: 8, only: ["lrm", "srm"], reach: 1.2 }
      ],
      loadout: { armR: "laser", armL: "laser", shoulderR: "lrm", shoulderL: "lrm" },
      build: {
        legStyle: "reverse", legLen: 1.05, legThick: 1.1, stance: 1.05, foot: 1.05,
        torsoW: 1.12, torsoH: 1.02, torsoD: 1.08, shoulder: 1.25, armLen: 0.9,
        arms: true, head: "standard", hunch: 0.04, pack: 1.1, tanks: 2, antenna: 1.1,
        /* 65 ton: nízky ťažký krok, trup sa takmer nehýbe (2° v stoji, 5° v behu) */
        motion: { top: 7, lean: 0.047, step: 0.24, lift: 0.12, bob: 0.09, roll: 0.35 }
      },
      cockpit: { style: "angled", pillar: 0.9, screens: 2, dash: 1.05, accent: "#d98a2b" },
      lights: { hp: 12, go: 2, aim: 2, goTilt: 0.03 }
    }
    /* Ďalšie mechy sem pribudnú ako bonus za bonus misie, napr.:
    ,{
      id: "bonus-…", name: "…", unlock: { type: "bonus-mission", mission: "…" },
      … rovnaké polia ako vyššie …
    }
    */
  ];

  return { version: 1, MECHS: MECHS, WEAPONS: WEAPONS };
})();

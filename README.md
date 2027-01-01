# STEEL LEGION '89

Retro mech bojová hra v prehliadači — Babylon.js, flat shading, žiadne
textúry, vlastné zvuky. Vyber si mecha, osad' zbrane na mounty,
vyber misiu a vyraz do boja: senzor a tracking radar, teplo, komponentné
poškodenie, AI piloti s vlastnými stratégiami, deň/noc, reflektory,
ničiteľný svet a dve špeciálne misie, za ktorými čaká zamknutý mech.

## Spustenie

Hra je čisto statická — stačí servovať tento priečinok akýmkoľvek
statickým serverom, napr.:

```sh
python3 -m http.server 8000
# potom otvor http://localhost:8000/
```

Otvorenie `index.html` priamo zo súboru (file://) väčšinou tiež funguje,
ale fyzika Havok (WebAssembly) sa cez file:// nemusí načítať — hra vtedy
beží bez nej.

## Štruktúra projektu

```
index.html                  kostra stránky (hangár + HUD), nič viac
assets/
  css/game.css              všetky štýly (hangár aj herné HUD)
  i18n/sk.js                VŠETKY texty pre hráča po slovensky
  i18n/en.js                to isté po anglicky
  js/i18n.js                výber jazyka, naplnenie textov do stránky
  js/boot.js                gamepad guard (musí bežať pred Babylonom)
  js/mech-defs.js           definície mechov a zbraní (čísla, mounty, siluety)
  js/engine.js              Babylon engine, scéna, svetlá, post-processing
  js/loading.js             sťahovanie modelov a úvodná obrazovka s pásikom
  js/data.js                mapy, misie, senzorové pravidlá, profil pilota
  js/gear.js                market: výbava mechov za kredity, ceny a účinky
  js/hangar.js              hangár (výber mecha / výzbroje / misie, DUEL)
  js/mech-models.js         hotové 3D modely mechov a zbraní (glTF) — načítanie a zavesenie na kĺby
  js/tree-models.js         hotové 3D modely stromov a kríkov (glTF)
  js/building-models.js     hotové 3D modely domov, zrúcanín a sutín (glTF)
  js/prop-models.js         hotové 3D modely skál, debien, sudov, blokov, lámp, nákladiaka a áut (glTF)
  js/cars.js                zaparkované autá: kde stoja a kedy z nich je placka
  js/decks.js               plošiny, rampy a mosty: výšky, hrany a cesta nepriateľov po nich
  js/cliffs.js              zlomy terénu, skalné steny a masívy: tvar, balvany a cesta nepriateľov okolo nich
  js/graphics.js            grafika: materiály, procedurálne textúry, stavba mechov
  js/player-view.js         hráčov mech, kamery, interiér kokpitu, reflektory
  js/audio.js               zvuky: zoznam nahrávok + priestorové prehrávanie
  js/effects.js             efekty, pád mecha, výbuchy, trosky
  js/world.js               stavba sveta podľa misie (terén, mesto, lesy)
  js/weather.js             zmeny počasia počas misie, búrka a blesky
  js/bonus.js               bonusová krabica: vylepšenie zbrane, oprava, rýchlosť
  js/hud.js                 HUD panely, paper-doll diagramy, hlášky
  js/input.js               klávesy, myš, dotyk, tlačidlá HUD
  js/game.js                štart a čistenie misie
  js/pilots.js              AI piloti, stratégie, kombá, štatistiky
  js/enemies.js             spawn nepriateľov, vlny, konvoj, záloha
  js/centipede.js           misia CENTIPEDE: mechy v bočných uliciach a chôdza ulicami
  js/minefield.js           misia MÍNOVÉ POLE: rozloženie sudov a cesta, ktorou sa vždy dá prejsť
  js/demolition.js          misia DEMOLITION DERBY: čas, posily, žlté sudy v meste
  js/lastline.js            misia POSLEDNÁ LÍNIA: vlny z juhu na osadu
  js/goliath.js             misia LOV NA GOLIÁŠA: brloh a sprievod
  js/flags.js               misia CAPTURE THE FLAG: vlajky a čo pri nich robia nepriatelia
  js/dubai.js               misia DUBAJ: plán mesta, modely, strážne veže, krádež jadra
  js/combat.js              paľba, projektily, poškodenie, náraz, špeciály
  js/sim.js                 simulácia: pohyb, AI, kamery, aktualizácia HUD
  js/forest.js              kreslenie lesa po dávkach
  js/culling.js             šetrenie grafiky: mechy za domami, tiene mimo dosahu, obrysy mechov
  js/silhouette.js          silueta mecha, o ktorom senzor vie, ale stojí za domom či kopcom
  js/steam.js               para z prehriateho mecha
  js/deep.js                hlboká rieka: pohľad pod vodou, bubliny, zbrane vo vode
  js/radar.js               radar: kruh dosahu senzora, mimo neho len smery na okraji
  js/profile.js             peniaze (odmeny, ceny vylepšení), uloženie profilu v prehliadači
  js/main.js                hlavná slučka, inicializácia
  models/mechs/             3D modely mechov bez zbraní: <id mecha>.glb.gz
  models/mechs/textures/    spoločné textúry mechov
  models/weapons/           3D modely zbraní, nezávislé od mechov: <id zbrane>.glb.gz
  models/weapons/textures/  spoločné textúry všetkých zbraní
  models/trees/             stromy, kríky a pne, spoločná textúra forest.webp
  models/buildings/         domy (house + ruin v jednom súbore), debris.glb.gz, spoločná textúra buildings.webp
  models/rocks/             skaly a kopy skál, spoločná textúra rocks.webp
  models/props/             debna, sud a jeho úlomky (shards), blok, lampa, nákladiak (truck + wreck v jednom súbore),
                            bonusová krabica (supply), stožiar s vlajkou (mast), spoločná textúra props.webp
  models/cars/              zaparkované autá (car + crushed v jednom súbore), spoločná textúra cars.webp
  sounds/                   zvuky <názov>_<variant>.flac ; zoznam a hlasitosti sú v js/audio.js
  music/                    hudba: loading na úvodnú obrazovku, hangar do hangára, patrol, combat a dubai do misií (slučky s presahom, dĺžky sú v js/audio.js, skladbu misie určuje music v js/data.js)
  models/dubai/             mrakodrapy, strážna veža, plošiny, rampa, most, reaktor a autá, spoločná textúra dubai.webp
  vendor/                   Babylon.js, jeho glTF loader (rovnaká verzia!) + Havok Physics (cudzí kód s vlastnými licenciami)
  img/                      obrázky (loading = úvodná obrazovka, nahlad = náhľad odkazu pri zdieľaní)
  img/missions/             obrázky na dlaždiciach misií, <id misie>.webp 480 × 270, odfotené z hry
```

Skripty sú klasické (globálny rozsah, žiadne moduly ani build krok)
a načítavajú sa v poradí uvedenom v `index.html` — poradie je dôležité,
neskoršie súbory používajú veci z skorších. Po úprave niektorého
súboru zvýš verziu `?v=` v odkazoch v `index.html`, inak si prehliadač
môže držať starý súbor z cache.

## 3D modely

Mechy a zbrane sú samostatné súbory: `assets/models/mechs/<id>.glb.gz` a
`assets/models/weapons/<id>.glb.gz`. Každá zbraň visí na hociktorom mechovi.
Model mení len vzhľad; kĺby, lampy, zásahy a poškodenie robí hra.
Všetky zbrane majú spoločnú sadu textúr vo `weapons/textures/`.

Nový model: pridať súbor a jeho id do `MODEL_MECHS` alebo `MODEL_WEAPONS`
v `assets/js/mech-models.js`. Pravidlá pre `.glb` (mená kĺbov, úchyt a
ústie zbrane, materiály) sú na začiatku toho súboru.

Modely sú kvôli sťahovaniu zbalené, bez straty kvality. Nový `.glb` a jeho
textúru `.png` treba pred pridaním previesť:

```bash
gzip -9 -n model.glb
```

```bash
python3 -c "from PIL import Image; Image.open('atlas.png').save('atlas.webp', lossless=True, quality=100, method=6, exact=True)"
```

Meno textúry vnútri `.glb` ostáva `.png`, príponu vymení `loading.js`. Potom
v ňom treba opraviť `LOAD_SIZE`: správne číslo vypíše testovacia verzia do
konzoly prehliadača. Hangár sa otvorí, až keď je všetko stiahnuté; keď
20 sekúnd nepríde ani bajt, hra ide ďalej s tým, čo má.

- Id mechov: `locust`, `jenner`, `wolverine`, `battlemaster`, `catapult`.
  V hre sa `locust` volá RAPTOR a `jenner` VIPER; id, názvy súborov a komentáre ostali pôvodné.
- Id zbraní: `ac10`, `laser`, `srm`, `lrm`, `ppc`, `mg`.
- Čo model nemá alebo sa nenačíta (chýba súbor, otvorenie cez file://),
  postaví hra po starom z kociek a beží ďalej.

## Testovacia a ostrá verzia

Hra to pozná sama podľa adresy (`TEST_BUILD` na začiatku `assets/js/data.js`),
pred vydaním netreba nič prepínať:

- **`http://localhost`** je testovacia verzia: všetky mechy sú odomknuté,
  vylepšenie zbraní je zadarmo, pilot je NTN a fungujú parametre nižšie.
- **Každá iná adresa** je ostrá verzia: beta pre pilota GUEST, mechy, ktoré si
  hráč musí získať, sú zamknuté, vylepšenie zbraní stojí kredity a parametre
  v adrese nerobia nič.

Náhľad odkazu pri zdieľaní má v `index.html` (značky `og:`) napevno adresu
`https://ntnlabs.github.io/steel-warriors/`; pri inej adrese ju treba zmeniť tam.

Ostrú verziu si doma pozrieš cez `http://127.0.0.1:8000/` namiesto `localhost`.

V testovacej verzii počasie vydrží len 1 až 3 minúty (v ostrej 3 až 7) a fungujú:

- `?meraj` — vľavo na obraze snímky za sekundu, čas procesora a grafickej karty
  a koľko percent misie šlo pod 20 a pod 10 FPS
- `?stary` — starý vzhľad na porovnanie
- `?mesiac=14` — deň mesačného cyklu (0 nov, 7 prvá štvrť, 14 spln)
- `?opar=2` — počasie (0 jasno, 1 bežný opar, 2 hmla, 3 slabý dážď, 4 dážď, 5 lejak);
  viac číslic ich strieda v rýchlom slede, napr. `?opar=15`

## Peniaze a uloženie profilu

Misia vynesie kredit za každý bod a pri splnení aj zmluvnú odmenu: `pay`
pri misiách a obtiažnostiach duelu v `js/data.js`. Civilná budova stojí
50 kreditov (`fine` v `js/data.js`), auto `CAR_FINE` v `js/cars.js`.
Lepšie zbrane odmenu znižujú (`MK_CUT` v `js/profile.js`). Výbava z marketu
(`GEAR` v `js/gear.js`) nie. Ceny vylepšení sú
v `MK_PRICE` v `js/profile.js`.

Profil, história misií, štatistiky pilotov a výzbroj mechov sú v `localStorage`
prehliadača (`sl89-profil`), nič sa nikam neposiela. Prežijú Ctrl-F5
aj zatvorenie prehliadača, nie však vymazanie údajov stránky. Zmaže ich
aj tlačidlo NOVÝ PROFIL v hangári. Naposledy zvolený pohľad kamery a úroveň zoomu
sú osobitne (`sl89-cam`, `sl89-zoom`), tie nový profil nezmaže.

## Jazyky

Hra je po slovensky a po anglicky. Slovenský prehliadač dostane
slovenčinu, každý iný angličtinu. Jazyk sa prepína vlajkami v hlavičke
hangára, bez načítania stránky, a prehliadač si voľbu pamätá.

Všetky texty, ktoré hráč vidí, sú v `assets/i18n/sk.js` a `en.js`:
popisky hangára a HUD (`ui.*`), ovládanie a popis game enginu
(`help.*`), texty mechov, zbraní, mountov a pilotov (`defs.*`) aj
hlášky a názvy z kódu hry (`str.*`, kód ich číta ako `T.<kľúč>`).
Nový text patrí vždy do oboch súborov, pod rovnaký kľúč.

Kód má `T.<kľúč>` čítať až pri výpise. Text uložený do premennej pri
načítaní skriptu by po prepnutí zostal v starom jazyku; názvy misií,
máp a stratégií sú preto gettery (`get name(){return T.…}`).

Ďalší jazyk: skopíruj `sk.js` (napr. na `de.js`), nastav `SL_LANGS.de`,
prelož hodnoty a v `index.html` pridaj odkaz na súbor a tlačidlo
s vlajkou (`data-lang="de"`). Kľúče nemeň; v textoch nechaj HTML
značky, `id` atribúty a zástupné miesta — niektoré texty sú
fragmenty, medzi ktoré kód vkladá čísla a mená.

## Poznámky pre vývoj

- `assets/js/mech-defs.js` je jediný zdroj pravdy pre mechy a zbrane
  (štatistiky, siluety, mounty, limity, predvolené loadouty). Texty
  v ňom sú slovenský základ; hra ich pri štarte prekryje jazykovým
  súborom.
- Zvuky sú nahrávky v `assets/sounds/`, prehráva ich `assets/js/audio.js`
  priestorovo (vzdialenosť, panoráma, kryt tlmí zvuk).
- Grafika je procedurálna: pancierové textúry, decaly aj terén sa
  generujú kódom v `assets/js/graphics.js` a `assets/js/world.js`.
- Profil pilota a štatistiky pilotov sú jeden dátový objekt,
  pripravený na neskoršie uloženie na server.

## Licencia

CC BY-SA 4.0 — pozri súbor `LICENSE`. Neplatí pre cudzí kód
v `assets/vendor/`, ten má vlastné licencie:

| Súbor | Verzia | Licencia |
|---|---|---|
| `babylon.js` (upravený: `LoadScript` nespúšťa stiahnutý kód) | 9.39.0 | Apache 2.0 — `babylonjs-LICENSE.md`, `babylonjs-NOTICE.md` |
| `babylon.glTF2FileLoader.js` | 9.39.0 | Apache 2.0 — to isté |
| `HavokPhysics_umd.js`, `HavokPhysics.wasm` | 1.3.12 až 1.3.13 (totožné súbory) | MIT — `havok-LICENSE.md` |

Pri výmene verzie vymeň aj licenčné súbory.

Zvuky v `assets/sounds/` vznikli z textových opisov generátorom OpenAI,
hudba v `assets/music/` sú skladby „SL Night Shift“, „SL Going Up“ a tri
skladby do misií; všetko aj
s obrázkami `loading.webp` a `nahlad.jpg` v `assets/img/` pripravila Adriana (ChatGPT). Platí pre ne CC BY-SA 4.0 v rozsahu práv, ktoré k výstupu umelej
inteligencie vznikajú.

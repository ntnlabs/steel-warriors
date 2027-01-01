/* ============================================================
   STEEL LEGION '89 — js/data.js
   Dáta hry: definície mechov/zbraní (z mech-defs.js), senzorové pravidlá, mapy, misie, obtiažnosti, profil pilota.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ============================================================
   STEEL LEGION '89 — retro mech hra. Flat shading, žiadne textúry.
   ============================================================ */

/* TESTOVACIA VERZIA: jediný vypínač všetkého, čo hráč nesmie dostať. Hra ho
   nastaví sama podľa adresy, pred vydaním netreba nič prepínať.
   http://localhost = všetky mechy odomknuté, platia parametre v adrese
           (testParam), počasie sa mení častejšie, pilot NTN
   čokoľvek iné = ostrá verzia pre hostí: nič z toho neexistuje. Ako hosť sa
           dá pozrieť aj doma, cez http://127.0.0.1 namiesto localhost. */
var TEST_BUILD=location.hostname==="localhost";
/* hodnota ?parametra z adresy; null = nie je tam alebo je to ostrá verzia.
   Adresu nikde inde nečítať, inak by parameter obišiel vypínač. */
function testParam(name){
  if(!TEST_BUILD)return null;
  var m=new RegExp("[?&]"+name+"(?:=([^&]*))?(?:&|$)").exec(location.search);
  return m?m[1]||"":null;
}

/* ---------- DÁTA ---------- */
/* twist = o koľko stupňov sa veža (torzo) otočí na každú stranu od nôh:
   skaut LOCUST takmer dozadu (±170°), najväčší BATTLEMASTER len ±55°, ostatní medzi tým.
   rear = násobiteľ poškodenia pri zásahu do chrbta (reaktor) — čím väčší mech, tým
   menej citlivý chrbát, aby obehnutie ťažkého mecha nebolo extra ľahké. Platí symetricky
   pre hráča aj nepriateľov (nepriateľ: ľahký ×1,8 · stredný ×1,4 · ťažký ×1,15). */
/* Spoločné definície z assets/js/mech-defs.js — ten istý súbor číta aj Babylon
   demo (laboratórium), takže doladený mech sa prenesie sem bez prepisovania:
   štatistiky, proporcie siluety (build), kokpit, mount pointy, limity váhy
   a energie aj predvolené loadouty. Tu sa len dopĺňa to, čo je špecifické
   pre ostrú verziu (rýchlosť projektilov, počet rakiet v salve, farby ako
   čísla pre Three.js). Mechy nie sú lineárne: JENNER má silný energetický
   zdroj na lasery (11 t / 15 energie), WOLVERINE nosnosť a stabilitu na
   rakety (22 t / 8 energie), asymetria je hlavne na BATTLEMASTEROVI
   (2 ruky + 2 plecia, akákoľvek kombinácia), scout raketový pod nedostane. */
var DEFS=window.STEEL_LEGION||{MECHS:[],WEAPONS:{}};
var WEAPON_EXTRA={laser:{speed:0},ppc:{speed:190},ac10:{speed:260,arc:true},lrm:{speed:80,arc:true,count:6},srm:{speed:125,arc:true,count:4},mg:{speed:300,arc:true}}; /* arc = padá po oblúku */
/* Rakety su konecne na kazdom mechovi a zasoba sa riadi velkostou:
   maly mech mala zasoba, velky mech vela rakiet. Pocita sa v salvach
   na jeden pod (SRM salva = 4 rakety, LRM salva = 6), rovnaky zaklad
   pre hraca aj nepriatela. LOCUST 20 t: SRM 6 / LRM 5, JENNER 35 t:
   SRM 9 / LRM 8, WOLVERINE 55 t: SRM 12 / LRM 11, BATTLEMASTER 85 t:
   SRM 18 / LRM 16. */
function rocketSalvosFor(tons,key){
  if(key!=="srm"&&key!=="lrm")return null;
  var t=tons||55;
  if(t<=25)return key==="srm"?6:5;
  if(t<=40)return key==="srm"?9:8;
  if(t<=65)return key==="srm"?12:11;
  return key==="srm"?18:16;
}
var WEAPONS={};
Object.keys(DEFS.WEAPONS).forEach(function(k){ WEAPONS[k]=Object.assign({},DEFS.WEAPONS[k],WEAPON_EXTRA[k]||{}); });
var MECHS=DEFS.MECHS.map(function(d){
  var m=Object.assign({},d);
  m.col=parseInt(d.colHex.slice(1),16); m.col2=parseInt(d.col2Hex.slice(1),16);
  m.slots=d.mounts.length; /* počet pozícií v paneli zbraní = počet mountov */
  return m;
});
var WKEYS=Object.keys(WEAPONS).sort(function(a,b){ return WEAPONS[a].weight-WEAPONS[b].weight; }); /* od najľahšej: poradie v hangári */
/* Texty mechov, zbraní a mountov z jazykového súboru (assets/i18n/,
   sekcia defs) prekryjú slovenské texty v mech-defs.js — definície tak
   zostávajú čisto číselné/štrukturálne a preklad je na jednom mieste.
   Volá sa znova pri zmene jazyka. Ostatné názvy v tomto súbore sú gettery
   (get name(){return T.…}), takže sa pri nej zmenia samy. */
function applyDefTexts(){
  var d=SL_TEXTS.defs;
  MECHS.forEach(function(m){
    var t=(d.mechs||{})[m.id]; if(t){ if(t.cls)m.cls=t.cls; if(t.desc)m.desc=t.desc; if(t.profile)m.profile=t.profile; }
    (m.mounts||[]).forEach(function(mt){ var l=(d.mounts||{})[mt.id]; if(l)mt.label=l; });
  });
  Object.keys(WEAPONS).forEach(function(k){
    var t=(d.weapons||{})[k]; if(!t)return;
    if(t.name)WEAPONS[k].name=t.name; if(t.type)WEAPONS[k].type=t.type; if(t.desc)WEAPONS[k].desc=t.desc;
  });
}
applyDefTexts();
/* Účinný dostrel zbrane v metroch na danom mounte: mount.reach (horné
   pody CATAPULTA 1,2) ho predlžuje, rovnako hráčovi aj nepriateľovi. */
function weaponRange(key,mt){ return Math.round(WEAPONS[key].range*(mt&&mt.reach||1)); }
function mountTakes(mt,key){ return !mt.only||mt.only.indexOf(key)>=0; }
function defaultLoadout(mech){ return mech.mounts.map(function(mt){ return mech.loadout[mt.id]||null; }); }
/* Validácia osadenia voči mountom a limitom — rovnaké pravidlá ako v deme:
   každý mount má vlastný limit váhy, mech celkové limity váhy a energie. */
/* gear = váha výbavy z marketu (gearWeight), len hráč */
function validateLoadout(mech,keys,gear){
  var weight=gear||0,energy=0,count=0,ok=true;
  mech.mounts.forEach(function(mt,i){
    var k=keys[i]; if(!k)return;
    var w=WEAPONS[k]; if(!w)return;
    count++; weight+=w.weight; energy+=w.energy;
    if(!mountTakes(mt,k)||w.weight>mt.maxWeight)ok=false;
  });
  if(weight>mech.limits.weight||energy>mech.limits.energy)ok=false;
  return {ok:ok,weight:weight,energy:energy,count:count};
}
/* Naklad hybe rychlostou o -10/+30 %: podla vahy nesenych zbrani voci
   nosnosti mecha (limits.weight). Prazdny mech +30 %, tri stvrtiny
   nosnosti neutral, plna povolena nosnost -10 %, linearne medzi tym
   (penalizacia -20 % bola prilis velka).
   Lahky loadout robota zrychli, tazky (aj ked stale povoleny) ho
   spomali. alive = volitelne pole, ktore zbrane este existuju:
   znicena zbran prestane vazit. Plati symetricky hracovi aj
   nepriatelom podla zbrani, ktore skutocne nesu. */
function loadoutSpeedMul(keys,mech,alive,gear){
  if(!mech||!mech.limits||!mech.limits.weight)return 1;
  var weight=gear||0;
  (keys||[]).forEach(function(k,i){
    if(!k||!WEAPONS[k])return;
    if(alive&&!alive[i])return;
    weight+=WEAPONS[k].weight||0;
  });
  var u=Math.max(0,Math.min(1,weight/mech.limits.weight));
  return 1.3-0.4*u; /* +30 % prazdny ... -10 % plna nosnost */
}
/* MONTÁŽ ZBRANÍ — jediný zdroj pravdy pre hangár, model, kokpit, HUD, diagram aj paľbu:
   1 = ľavá ruka, 2 = pravá ruka, 3 = ľavé rameno, 4 = pravé rameno.
   Keď si v hangári prehodíš zbrane, ich tvar sa presunie s nimi na príslušnú stranu —
   laser na pravej ruke vyzerá v kokpite aj za mechom ako laser, nie ako autokanón. */
function mountSide(mt){ return mt.id.slice(-1)==="L"?"la":"ra"; }
function slotSide(i){ return mountSide(G.mech.mounts[i]); }
function slotSideLabel(i){ return slotSide(i)==="ra"?T.slot_right:T.slot_left; }
/* Číslo zbrane = klávesa: 1 a 3 vľavo, 2 a 4 vpravo, 3 a 4 sú plecia.
   Mech s jediným podom na pravom pleci má 1, 2, 4. */
function slotKey(mt){ return (mt.kind==="shoulder"?3:1)+(mountSide(mt)==="ra"?1:0); }
function slotKeyDown(i){ var n=slotKey(G.mech.mounts[i]); return !!(G.keys["Digit"+n]||G.keys["Numpad"+n]); }
/* Limit veže hráčovho mecha v radiánoch — jediný zdroj pre myš, Q/E aj dotyk. */
function torsoLimit(){ return (G&&G.mech?G.mech.twist:80)*Math.PI/180; }
/* SENZOR PER MECH — symetricky: každý mech má vlastný dosah z definícií
   (LOCUST 200 · JENNER 188 · WOLVERINE 176 · BATTLEMASTER 156 m). Hráčov
   kontakt (radar, displej cieľa, menovka aj detail nad mechom) platí len v dosahu
   jeho mecha a na dohľad (budovy kryjú); pod 60 m zachytí aj cez kryt —
   rovnaké pravidlo, akým nepriatelia zisťujú hráča.
   POWER DOWN: vypnutý mech (G.power==="off") nemá signatúru — nepriateľský
   radar ho identifikuje až pod 30 m. Pasívny radar ale beží ďalej: len
   počúva, nič nevysiela, takže je stále neviditeľný — dosah polovičný
   (LOCUST 100 · JENNER 94 · WOLVERINE 88 · BATTLEMASTER 78 m), rovnaké
   pravidlá dohľadu ako aktívny. Počas štartu (G.power==="boot") je
   signatúra už späť, systémy (aj senzor) nabehnú až po dobehnutí bootT. */
function playerSensor(){ return Math.round(inGear("radar",(G&&G.mech&&G.mech.sensor)||176)*weatherMul(G&&G.mech,"sensor")); }
/* POČASIE: jasno, bežný opar, hmla alebo dážď; žrebuje sa na začiatku misie
   a počas nej sa mení (weather.js).
   fog = násobok hustoty oparu, mist = o koľko je zatiahnutá obloha.
   Počasie platí pre všetkých rovnako: sensor skracuje senzory hráča aj
   nepriateľov, sight to, ako ďaleko ťa ich piloti vidia očami.
   clouds = koľko oblohy zakryjú oblaky (od–do).
   Dážď má tri sily (rain 0..1): grip = o koľko m/s za sekundu vedia nohy
   najviac zmeniť pohyb mecha, zvyšok sa šmýka (moveOnGround); cool =
   násobok chladenia; bolts = blesk v priemere raz za toľko sekúnd.
   Mech s rainproof sa nešmýka a vidí ako za sucha.
   V testovacej verzii natvrdo: ?opar=0 jasno, 1 bežný, 2 hmla,
   3 slabý dážď, 4 dážď, 5 lejak; ?opar=15 strieda bežný opar s lejakom */
var HAZES=[
  {chance:0.25,fog:0.5,mist:0,clouds:[0.12,0.35],sensor:1,sight:1},
  {chance:0.43,fog:1,mist:0,clouds:[0.35,0.7],sensor:1,sight:1},
  {chance:0.17,fog:3,mist:1,clouds:[0,0],sensor:0.7,sight:0.5},
  {chance:0.06,fog:1.4,mist:0.5,clouds:[0.85,0.95],sensor:0.95,sight:0.85,rain:0.35,grip:7,cool:1.01},
  {chance:0.05,fog:1.9,mist:0.75,clouds:[1,1],sensor:0.88,sight:0.7,rain:0.65,grip:4.2,cool:1.02,bolts:60},
  {chance:0.04,fog:2.6,mist:0.95,clouds:[1,1],sensor:0.8,sight:0.55,rain:1,grip:2.8,cool:1.05,bolts:20}];
function rollHaze(turn){ /* turn = koľké žrebovanie v misii */
  var fix=testParam("opar");
  if(fix&&HAZES[+fix[turn%fix.length]])return HAZES[+fix[turn%fix.length]];
  var r=Math.random(), i=0;
  while(i<HAZES.length-1&&(r-=HAZES[i].chance)>=0)i++;
  return HAZES[i];
}
function hazeNow(){ return G&&G.weather?G.weather.now:HAZES[1]; }
/* vplyv počasia (sensor, sight, fog) na konkrétneho mecha */
function weatherMul(def,key){
  var w=G&&G.weather;
  if(!w)return HAZES[1][key];
  function one(st){ return st.rain&&def&&def.rainproof?1:st[key]; }
  return one(w.from)+(one(w.to)-one(w.from))*w.k;
}
function enemySensor(e){ return e.sensor*weatherMul(e.def,"sensor"); }
/* mokrý mech chladne rýchlejšie: voda 1,5×, dážď podľa sily */
function wetCool(inWater){ return Math.max(inWater?1.5:1,hazeNow().cool||1); }
function playerPassive(){ return Math.round(playerSensor()/2); }
function playerSensorRange(){ return G&&G.power==="off"?playerPassive():playerSensor(); }
function playerDark(){ return !!G&&G.power==="off"; }
/* ČUPNUTIE: čupiaci mech má o 25 % menšiu signatúru/detekovateľnosť.
   Faktor sa škáluje s animáciou čupnutia (crouchAmt 0..1): plne čupiaci
   0,75 — nepriateľský senzor, blízkosť cez kryt aj identifikácia
   vypnutého mecha sa skracujú o štvrtinu. Vypnutý + čupiaci mech teda
   radar identifikuje až pod 30 × 0,75 ≈ 22 m.
   HLUK PAĽBY je iná vec: zapnutý čupiaci mech (nie power off — ten
   nestrieľa) hádže výstrelom len polovicu — crouchNoiseMul 0,5. */
/* Reflektory hráča skutočne svietia len so zapnutým reaktorom:
   vypnutý mech, štart reaktora aj núdzové vypnutie z prehriatia
   znamenajú tmu — kužele, skutočné svetlo aj signatúra. */
function playerLightsOn(){
  return !!(G&&G.lights&&G.power==="on"&&!G.overheated&&!G.over);
}
function playerSig(by){
  var sig=1-0.25*((G&&G.crouchAmt)||0);
  /* zapnuté reflektory v noci: vidíš ďalej, ale aj teba vidno ďalej —
     nepriateľský senzor ťa zachytí asi o 35 % ďalej; rozbitá lampa
     nesvieti, takže ani neprezrádza (podiel živých lámp) */
  if(playerLightsOn()&&nightFactor()>0.3)
    sig*=1+0.35*(typeof lampFrac==="function"?lampFrac(playerRefs):1);
  return sig*sunkSig(G,by);
}
function nightFactorForHour(h){
  var elev=Math.sin(((h-6)/12)*Math.PI);
  return clamp(-elev+0.35,0,1);
}
function nightFactor(){ return G?nightFactorForHour(G.time):0; }
function crouchNoiseMul(){ return 1-0.5*((G&&G.crouchAmt)||0); }
/* VÝBOJ PRI ŠTARTE REAKTORA: powerup je vidno ďalej než bežnú signatúru.
   Počas štartu (1,8 s) zachytí štart nepriateľský senzor na dvojnásobný
   dosah a okolité mechy idú miesto preskúmať (alert, nie rovno combat —
   boj nastane až pri bežnom kontakte). Po nabehnutí systémov výboj ešte
   asi 2,4 s slabne z dvojnásobku na normál. Vypnutie výboj zruší, ale
   mechy, ktoré ho už zachytili, si miesto pamätajú a prídu sa pozrieť. */
function bootFlareMul(){
  if(!G||G.power==="off"||!(G.bootFlareT>0))return 1;
  return 1+Math.min(1,G.bootFlareT/2.4);
}
/* TRACKING RADAR: hlavný senzor cieľ najprv získa, tracking ho potom
   drží až na dvojnásobok dosahu senzora (LOCUST 400 · JENNER 376 ·
   WOLVERINE 352 · BATTLEMASTER 312 m), kým je na dohľad. Kryt —
   budova, hrebeň alebo hustý les — obnovovanie zastaví a cieľ sa
   stratí po čase podľa veľkosti skrývaného mecha: skaut (20 t) sa
   v kryte stratí až po 20 s, BattleMaster (85 t) už po 5 s, medzi
   tým lineárne (Jenner ~16,5 s, Wolverine ~11,9 s). Platí
   symetricky: nepriateľ takto drží teba, tvoj senzor takto drží jeho. */
function trackLoseTimeForTons(tons){
  return clamp(20-(tons-20)*(15/65),5,20);
}
/* Hustota stromov na úsečke medzi dvoma mechmi: strom, ktorého koruna
   pretína spojnicu, počíta 1, blízky okraj koruny 0,5. Váha >= 3 =
   hustý les, cez ktorý tracking cieľ neobnoví a vizuálne potvrdenie
   neprejde — jeden-dva stromy kryt nerobia, treba ich veľa. */
function treeCoverWeight(x1,z1,x2,z2){
  if(!G||!G.destructibles)return 0;
  var dx=x2-x1,dz=z2-z1,len2=dx*dx+dz*dz;
  if(len2<1)return 0;
  var w=0;
  for(var i=0;i<G.destructibles.length;i++){
    var d=G.destructibles[i];
    if(d.dead||d.type!=="tree")continue;
    var t=((d.x-x1)*dx+(d.z-z1)*dz)/len2;
    if(t<0.04||t>0.96)continue; /* strom priamo pri mechovi nie je kryt medzi nimi */
    var px=x1+dx*t,pz=z1+dz*t;
    var dist=Math.hypot(d.x-px,d.z-pz);
    var r=(d.radius||1.6)+1.1;
    if(dist<r)w+=1; else if(dist<r+1.8)w+=0.5;
    if(w>=4)break;
  }
  return w;
}
/* Signatúra nepriateľa pre tvoj senzor — symetricky k playerSig:
   zapnuté reflektory v noci ho prezradia asi o 35 % ďalej (podiel
   živých lámp; padnutý mech nesvieti). Platí len pre zachytenie
   hlavným senzorom, tracking svetlá nikdy nepredĺžia za 2x dosah.
   Svetlá si nepriateľský pilot ovláda sám (e.lights = jeho vypínač,
   nie automatika noci): hliadka a hľadanie svietia naplno, presun
   na konvoj či mesto ide potme a pri útoku si rozsvieti; zakrádač
   (ambusher) drží tmu až do boja. Cez deň majú všetci zhasnuté —
   prah súmraku má každý pilot trochu iný a rozhodnutie chvíľu
   trvá, nech to nie je strojové prepínanie podľa stavu. */
function enemyLightsOn(e){
  return !!(e&&e.lights&&!e.dead&&!e.fallen&&!e.overheated
    &&e.powerState==="on"
    &&typeof lampFrac==="function"&&lampFrac(e.refs)>0);
}
function enemyLightsWant(e){
  if(!e||e.dead||e.fallen||e.overheated||e.powerState!=="on")return false;
  if(nightFactor()<=(e.lightsNightAt!=null?e.lightsNightAt:0.26))return false;
  if(e.state==="combat")return true; /* útok: rozsvieti si */
  if(e.state==="raid"){ /* na konvoj potme, rozsvieti pri útoku na vozidlá */
    var v=typeof nearestConvoyVehicle==="function"?nearestConvoyVehicle(e):null;
    return !!(v&&Math.hypot(v.x-e.x,v.z-e.z)<=82);
  }
  if(e.raid&&e.state==="patrol"){ /* na mesto potme, rozsvieti pri útoku na budovy */
    var b=(G&&G.destructibles&&typeof nearestCityBuilding==="function")
      ?nearestCityBuilding(e):null;
    return !!(b&&Math.hypot(b.x-e.x,b.z-e.z)<=72);
  }
  if(e.pilot&&e.pilot.strat==="ambusher")return false; /* zakrádač čaká potme */
  return true; /* hliadka, hľadanie aj lov: plne osvetlený */
}
function updateEnemyLights(e,dt){
  if(!e)return;
  if(e.dead||e.fallen||e.overheated||e.powerState!=="on"){
    e.lights=false; return; /* bez reaktora / po prehriatí tma, ako u hráča */
  }
  e.lightsT=(e.lightsT!=null?e.lightsT:0)-dt;
  if(e.lightsT<=0){
    e.lights=enemyLightsWant(e);
    e.lightsT=0.35+Math.random()*0.55; /* pilot sa rozhoduje, nie stroj */
  }
}
function enemySig(e){
  if(enemyLightsOn(e)&&nightFactor()>0.3)
    return sunkSig(e,G)*(1+0.35*(typeof lampFrac==="function"?lampFrac(e.refs):1));
  return sunkSig(e,G);
}
/* Mech celý pod vodou (deep.js) sa stráca senzoru aj očiam: kto stojí nad
   hladinou, o ňom nevie, kým sa neprezradí výstrelom; pod vodou sa nájdu
   zblízka. Rovnako pre hráča aj nepriateľov. by = kto sa pozerá */
function sunkSig(o,by){
  if(!o||!o.sunk)return 1;
  var shot=o===G?G.lastShotT:o._shotAtT;
  return by&&by.sunk||shot!=null&&G.elapsed-shot<3?0.45:0;
}
/* Dosah tracking radaru: strop je vždy 2x senzor. Väčšia signatúra
   (reflektory) tracking nepredĺži, menšia (čupnutie) ho skráti. */
function trackRangeFor(sensor,sig){ return sensor*2*Math.min(1,sig); }
/* Vizuálne držanie cieľa v boji: nepriateľ, ktorý už bojuje a na
   vypnutého ťa priamo vidí, si ťa drží očami a strieľa ďalej —
   vypnutie pred hlavňami nezachráni, za krytom áno. Dosah ako
   vizuálne potvrdenie alertovaného mecha (deň 285 m, noc 140 m,
   s vlastnými reflektormi v noci 210 m). Hliadka ani alert
   vypnutý mech takto nenájdu — to je jeho stealth. */
function visualHold(e,dist,los,denseCover){
  if(!e||e.state!=="combat"||!los||denseCover)return false;
  var r=nightFactor()>0.55?(enemyLightsOn(e)?210:140):285;
  return dist<=r*weatherMul(e.def,"sight")*(G.sunk?0.45*sunkSig(G,e):1);
}
function sensorContact(e){
  if(!G||G.power==="boot"||!e||e.dead)return false;
  var d=Math.hypot(e.x-G.px,e.z-G.pz);
  /* vypnutý mech v zálohe nemá signatúru — senzor ho identifikuje až
     pod 30 m, čupiaceho pod asi 22 m: presne rovnako, ako nepriateľ
     identifikuje vypnutého teba, žiadny benefit navyše. Počas štartu
     reaktora je to naopak výboj, vidno ho na dvojnásobný dosah
     senzora aj cez kryt, ako tvoj vlastný powerup. Výboj kontakt aj
     získa, takže po nabehnutí ho tracking drží. */
  if(e.powerState==="dark")return d<30*(1-0.25*(e.droop||0));
  if(e.powerState==="boot"){
    if(d<playerSensorRange()*2){ e._ptSeen=G.elapsed; return true; }
    return false;
  }
  var range=playerSensorRange();
  var hardLos=!segmentBuilding(G.px,G.pz,e.x,e.z)
    &&!segmentTerrain(G.px,G.pz,e.x,e.z);
  if(d<60*sunkSig(e,G)||(d<range*enemySig(e)&&hardLos)){ e._ptSeen=e._ctT=G.elapsed; return true; }
  /* tracking: raz získaný kontakt drží senzor až na 2x dosah, kým je
     na dohľad a nie je medzi vami hustý les; za krytom sa neobnovuje
     a po čase podľa veľkosti cieľa (skaut 20 s, BattleMaster 5 s)
     vyprší — potom ho musí hlavný senzor získať znova, nie že sa
     kontakt sám vráti aj po desiatich minútach za budovou */
  if(e._ptSeen!=null
      &&G.elapsed-e._ptSeen>trackLoseTimeForTons((e.def&&e.def.tons)||55))
    e._ptSeen=null;
  if(e._ptSeen!=null&&d<range*2&&hardLos&&sunkSig(e,G)
      &&treeCoverWeight(G.px,G.pz,e.x,e.z)<3){
    e._ptSeen=e._ctT=G.elapsed; return true;
  }
  /* strom či hrebeň medzi vami len na okamih: kontakt ešte chvíľu drží,
     aby pás zdravia, panel cieľa ani bod na radare neblikali */
  return e._ctT!=null&&G.elapsed-e._ctT<1.5;
}
/* MENOVKA nie je homing signal: meno + pruh zdravia vidíš len pri
   kontakte senzora/trackingu. Výnimky: chvíľa po tom, čo na teba
   strieľa (na dohľad — cez kryt nie), a jeho powerup (výboj je
   súčasť sensorContact). Detail pod menovkou len pri kontakte. */
function nameplateShown(e,contact){
  if(contact)return true;
  if(!e||e._shotAtT==null||!G||G.elapsed-e._shotAtT>=5)return false;
  return !segmentBuilding(G.px,G.pz,e.x,e.z)
    &&!segmentTerrain(G.px,G.pz,e.x,e.z);
}
/* Je strelec v zadnom oblúku torza? Porovnáva smer, ktorým torzo mieri (torsoYaw),
   so smerom od mecha k strelcovi: cos < -0,5 znamená strelec viac než 120° od smeru
   torza, teda za chrbtom (60° kužeľ dozadu). Rozhoduje natočenie VEŽE, nie nôh —
   keď vežu otočíš k útočníkovi, chrbát si kryješ. */
function isRearArc(cx,cz,torsoYaw,sx,sz){
  var dx=sx-cx, dz=sz-cz, d=Math.hypot(dx,dz);
  if(d<.01)return false;
  return (dx*Math.sin(torsoYaw)+dz*Math.cos(torsoYaw))/d < -0.5;
}
function fmtMult(m){ return String(m).replace(".",T.decimal); }
/* ---------- MAPY: každá misia má vlastné rozloženie ----------
   w × d = veľkosť terénu v metroch (doteraz bolo všetko 400 × 400).
   lake = eliptické jazero, city = mriežka budov (cols × rows, rozstup
   24 m), peak = snežný vrch, desert = obdĺžnik suchej stepi,
   hot = horúca mapa: púšť všade, oáza pri jazere, bez snehu, ridges = horské
   hrebene (úsečky), forests = centrá lesov [x, z, polomer] — stromy sa
   sadia v zhlukoch okolo nich a mimo mesta ich je výrazne viac než
   predtým, bonuses = počet bonusových krabíc (inak 2), farms = osamotené budovy mimo mesta, forest = hustota stromov. */
var MAPS={
 patrol:{get name(){return T.data_udolie_kamenice},w:900,d:900,start:[0,-353],heading:0,
   lake:{x:-263,z:-233,rx:132,rz:108},city:{x:263,z:248,cols:4,rows:4},
   peak:{x:-293,z:278,r:150,h:32},desert:{x:293,z:-293,hw:188,hd:188},ridges:[],
   forests:[[-180,90,105],[60,-90,120],[180,-210,98],[-90,293,113],[323,60,90],[-323,-45,98]],
   farms:[[0,90],[54,-138],[-225,45],[180,-45],[45,225]],forest:1.65},
 city:{get name(){return T.data_nova_bana_a_okolie},w:780,d:780,start:[-105,-293],heading:0.42,
   lake:{x:-248,z:-45,rx:108,rz:87},city:{x:90,z:143,cols:5,rows:4},
   peak:{x:-278,z:293,r:135,h:30},desert:{x:293,z:-293,hw:135,hd:135},
   ridges:[{x1:-368,z1:-360,x2:-323,z2:360,h:24,w:105}],
   forests:[[-225,-210,120],[-83,53,105],[263,-105,113],[53,-270,120],[-278,165,98]],
   farms:[[-180,-135],[255,225],[-45,285]],forest:1.7},
 /* osada stojí na hrane zlomu, hore sa dá len vľavo a vpravo; vlny idú z juhu */
 defense:{get name(){return T.data_kamenicky_koridor},w:600,d:900,start:[0,118],heading:Math.PI,
   lake:{x:-120,z:-285,rx:56,rz:40},city:{x:0,z:250,cols:5,rows:3},peak:null,desert:null,snowLine:99,rockLine:34,treeLine:40,
   ridges:[{x1:-290,z1:-450,x2:-290,z2:450,h:26,w:110},{x1:290,z1:-450,x2:290,z2:450,h:26,w:110}],
   faults:[{z:60,up:9,pass:[-125,125]}],
   walls:[[[-38,86],[-14,91]],[[26,90],[48,84]],[[-58,-62],[-22,-78],[8,-74]],[[105,-120],[138,-98]],[[-190,-140],[-160,-158]]],
   forests:[[-190,-60,85],[180,-240,90],[60,-200,70],[-185,250,80],[190,240,80],[20,-370,90]],
   farms:[[-70,-150],[95,-20],[150,-330]],forest:2,treeCap:520},
 ambush:{get name(){return T.data_lesy_pri_jazere},w:840,d:840,start:[-83,-308],heading:0.25,
   lake:{x:-105,z:53,rx:147,rz:117},city:{x:278,z:-203,cols:3,rows:3},
   peak:{x:-285,z:293,r:135,h:28},desert:null,
   ridges:[{x1:-398,z1:323,x2:180,z2:383,h:24,w:108}],
   forests:[[-233,-128,135],[128,188,143],[233,-53,120],[-60,-278,128],[293,263,105],[-323,90,105]],
   farms:[[30,-210],[-225,-308]],forest:1.95},
 stealth:{get name(){return T.data_horske_hrebene},w:1020,d:840,start:[-393,-288],heading:0.65,
   lake:{x:323,z:-15,rx:81,rz:60},city:{x:-297,z:-57,cols:3,rows:2},
   peak:{x:-87,z:288,r:144,h:60},desert:null,snowLine:34,rockLine:20,
   peaks:[{x:318,z:258,r:138,h:52},{x:-378,z:321,r:123,h:46},{x:381,z:-294,r:129,h:44}],
   ridges:[{x1:-462,z1:57,x2:117,z2:348,h:52,w:87},
           {x1:-63,z1:-393,x2:483,z2:-27,h:44,w:78},
           {x1:177,z1:393,x2:498,z2:87,h:48,w:83}],
   forests:[[-192,42,123],[108,-78,132],[267,144,108],[-342,192,99],[-9,-252,117],[357,-129,96]],
   farms:[[87,63],[-177,-264]],forest:1.9},
 /* Goliášov brloh (den) je medzi dvoma masívmi: z juhu doň vedie kaňon, na ktorý pozerá,
    zozadu sa dá prísť okolo; mesas = {os masívu, polovica jeho šírky} */
 boss:{get name(){return T.data_pustna_arena},w:800,d:860,start:[0,-352],heading:0,
   lake:{x:-262,z:268,rx:66,rz:52},city:null,peak:null,desert:{x:0,z:0,hw:400,hd:430},hot:true,rockLine:13,treeLine:12,ridges:[],
   faults:[],mesas:[{line:[[-52,-205],[-80,-95],[-112,10],[-104,95],[-62,150]],r:33},{line:[[50,-190],[82,-95],[112,10],[104,95],[62,150]],r:33},
     {line:[[-8,222],[10,222]],r:20},{line:[[-262,-150],[-232,-118]],r:26},{line:[[250,-100],[272,-60]],r:27},{line:[[-250,60],[-232,96]],r:21},
     {line:[[238,150],[262,182]],r:25},{line:[[-150,-292],[-128,-280]],r:15},{line:[[168,-270],[190,-262]],r:17}],
   den:[0,98],
   forests:[[-262,205,80],[-205,300,70],[290,40,60]],
   farms:[[-315,-40],[310,-220],[150,300]],forest:0.55,bonuses:3},
 protect:{get name(){return T.data_nova_bana_obrana},w:900,d:900,start:[18,-87],heading:0,
   lake:{x:-278,z:-248,rx:117,rz:93},city:{x:0,z:60,cols:5,rows:4},
   peak:{x:-308,z:308,r:135,h:30},desert:{x:308,z:-308,hw:143,hd:143},
   ridges:[{x1:-398,z1:-398,x2:-398,z2:398,h:22,w:99},{x1:398,z1:-398,x2:398,z2:398,h:22,w:99}],
   forests:[[-278,45,120],[278,75,120],[-240,-225,113],[248,-210,113],[0,372,128],[-348,288,98],[348,303,98]],
   farms:[[-180,-143],[203,-90]],forest:1.8},
 convoy:{get name(){return T.data_cesta_cez_udolie},w:810,d:1350,start:[-93,-498],heading:0,
   lake:{x:-267,z:177,rx:96,rz:132},city:{x:0,z:588,cols:3,rows:2},
   peak:{x:-297,z:-477,r:138,h:32},desert:null,snowLine:30,rockLine:18,
   peaks:[{x:303,z:429,r:132,h:34}],
   ridges:[{x1:-357,z1:-630,x2:-294,z2:630,h:30,w:96},
           {x1:357,z1:-630,x2:294,z2:630,h:30,w:96}],
   route:[[-60,-552],[-39,-282],[21,-66],[45,168],[-18,387],[0,543]],
   forests:[[-192,-357,117],[189,-222,123],[-177,42,129],[198,294,120],[-213,438,105],[144,-477,99]],
   farms:[[-138,-126],[156,81]],forest:1.85},
 /* dva zlomy naprieč (cliffs.js): hore sa dá raz vpravo, raz vľavo, dole hocikde; faults = {z, o koľko
    je sever vyššie, kde sa dá vyjsť}, walls = skalné steny. Skrinka (box) leží na poli za stenou v tvare C */
 blackbox:{get name(){return T.data_lesy_pri_vraku},w:660,d:780,start:[-190,-330],heading:0.55,
   lake:{x:25,z:-262,rx:70,rz:42},city:null,peak:null,desert:null,snowLine:99,rockLine:48,treeLine:44,ridges:[],
   faults:[{z:-120,up:9,pass:[170]},{z:80,up:9,pass:[-170]}],
   walls:[[[18,-72],[2,-28],[10,14],[28,34]],[[-62,150],[-44,190],[-52,232]],wallArc(105,235,33,Math.PI/2,0.52)],
   box:[105,235],
   forests:[[-120,-240,95],[190,-230,90],[-60,-60,80],[110,-20,85],[-190,20,85],[-110,190,80],[200,150,80],[10,270,85]],
   farms:[[-95,-190],[130,-190],[215,-300],[75,-60],[-75,20],[-215,-40],[150,60],[-215,170],[-20,130],[215,235]],
   forest:2.4,treeCap:620,treeCapMobile:420,clear:[105,235,24]},
 carnage:{get name(){return T.data_uzky_koridor},w:420,d:1260,start:[0,0],heading:0,
   lake:{x:-130,z:200,rx:55,rz:80},city:null,peak:null,
   desert:{x:0,z:0,hw:210,hd:630},hot:true,
   ridges:[{x1:-195,z1:-630,x2:-195,z2:630,h:30,w:90},{x1:195,z1:-630,x2:195,z2:630,h:30,w:90}],
   forests:[[-120,-300,70],[120,320,70],[-110,480,60],[110,-480,60]],
   farms:[[-90,90],[95,-140]],forest:0.7},
 /* dlhé mesto vyplní celé dno doliny: narrow = rovina a kraj mesta podľa
    skutočných strán mriežky, nie štvorec; nepriatelia v ňom chodia ulicami */
 centipede:{get name(){return T.data_sidlisko_stonozka},w:232,d:544,start:[0,-238],heading:0,
   lake:null,city:{x:0,z:0,cols:6,rows:18,narrow:true},peak:null,desert:null,snowLine:99,rockLine:17,
   ridges:[],forests:[[-102,-150,45],[102,-60,45],[-102,60,45],[102,170,45]],farms:[],forest:1.8,bonuses:3},
 /* mined = zamínované rady blokov [od, do]; úzka mapa, nech sa mesto nedá obísť */
 minefield:{get name(){return T.data_sidlisko_prachovna},w:200,d:376,start:[0,-154],heading:0,
   lake:null,city:{x:0,z:0,cols:6,rows:11,narrow:true},peak:null,desert:null,snowLine:99,rockLine:17,
   ridges:[],forests:[[-94,-150,30],[94,150,30]],farms:[],forest:1.8,bonuses:0,mined:[[1,2],[4,5],[7,9]]},
 /* samý les, žiadny dom; flags = tri čistinky s vlajkami */
 flags:{get name(){return T.data_tri_cistinky},w:700,d:700,start:[0,-300],heading:0,
   lake:{x:-235,z:225,rx:62,rz:48},city:null,peak:null,desert:null,snowLine:99,rockLine:26,
   ridges:[{x1:-330,z1:-250,x2:-250,z2:60,h:15,w:85},{x1:120,z1:60,x2:300,z2:300,h:13,w:80}],
   flags:[[-200,-20],[195,20],[-10,235]],
   forests:[[-200,-20,95],[195,20,95],[-10,235,95],[0,-60,120],[-95,120,100],[115,140,100],[-120,-190,105],[130,-170,105]],
   farms:[],forest:20,treeCap:4000,treeCapMobile:900,deep:true},
 /* rieka tečie naprieč celou mapou, mesto stojí podľa plánu v dubai.js; flat = rovná zem, plošiny na ňu nadväzujú */
 dubai:{get name(){return T.data_dubaj_mapa},w:330,d:500,start:[0,-228],heading:0,plan:DUBAI_PLAN,
   lake:{x:0,z:0,rx:165,rz:30,river:true,deep:8.8},city:{x:0,z:0,cols:10,rows:17,narrow:true,flat:1.3},peak:null,
   desert:{x:0,z:0,hw:165,hd:250},hot:true,snowLine:99,rockLine:17,ridges:[],forests:[],farms:[],trees:22,bonuses:2},
 /* mesto na zbúranie: ulice do štvorca, okolo voľno, aby posily prišli zo všetkých strán */
 derby:{get name(){return T.data_derby_mapa},w:560,d:560,start:[0,-146],heading:0,
   lake:null,city:{x:0,z:0,cols:10,rows:10,narrow:true},peak:null,desert:null,snowLine:99,rockLine:17,
   ridges:[],forests:[[-215,-60,55],[215,60,55],[-60,215,55],[90,-215,55]],farms:[],forest:1.8,treeCap:420,bonuses:3},
 free:{get name(){return T.data_velke_udolie},w:1080,d:1080,start:[0,-450],heading:0,
   lake:{x:-323,z:-300,rx:147,rz:123},city:{x:293,z:293,cols:4,rows:4},
   peak:{x:-360,z:360,r:165,h:34},desert:{x:360,z:-360,hw:210,hd:210},ridges:[],
   forests:[[-120,90,143],[135,-128,135],[-293,-53,120],[90,353,128],[368,53,113],[-60,-285,120]],
   farms:[[-90,225],[225,-60],[-390,90],[60,-390]],forest:1.7}
};
var MAP=MAPS.patrol; /* aktuálna mapa; nastaví sa pri štarte misie */
/* polovica mesta aj s okrajom, naprieč (x) alebo pozdĺž (alongZ) */
function cityHalf(m,alongZ){
  var c=(m||MAP).city; if(!c)return 0;
  return (!c.narrow?Math.max(c.cols,c.rows):alongZ?c.rows:c.cols)*12+14;
}
function inCity(x,z,pad){
  if(!MAP.city)return false;
  return Math.abs(x-MAP.city.x)<cityHalf()+(pad||0)&&Math.abs(z-MAP.city.z)<cityHalf(MAP,true)+(pad||0);
}
function lakeQ(x,z){
  if(!MAP.lake)return 99;
  if(MAP.lake.river)return Math.abs(z-MAP.lake.z)/MAP.lake.rz; /* rieka naprieč celou mapou */
  var dx=(x-MAP.lake.x)/MAP.lake.rx,dz=(z-MAP.lake.z)/MAP.lake.rz;
  return Math.hypot(dx,dz);
}
function segDist(x,z,x1,z1,x2,z2){
  var dx=x2-x1,dz=z2-z1,L2=dx*dx+dz*dz||1;
  var t=Math.max(0,Math.min(1,((x-x1)*dx+(z-z1)*dz)/L2));
  return Math.hypot(x-(x1+dx*t),z-(z1+dz*t));
}
function routeDist(x,z){
  if(!MAP.route)return 9999;
  var best=9999;
  for(var i=0;i<MAP.route.length-1;i++){
    var a=MAP.route[i],b=MAP.route[i+1];
    best=Math.min(best,segDist(x,z,a[0],a[1],b[0],b[1]));
  }
  return best;
}
/* SVETY: karty nad misiami v hangári. Misia bez world patrí do prvého.
   Obrázok misie je assets/img/missions/<id>.webp (480 × 270). */
var WORLDS=[
 {id:"cs",get name(){return T.world_cs}},
 {id:"dubai",get name(){return T.world_dubai}}
];
function worldOf(mi){ return mi.world||WORLDS[0].id; }
var MISSIONS=[
 {id:"patrol",get name(){return T.data_hliadka_v_udoli},icon:"◈",pay:400,enemies:4,get desc(){return T.data_velke_udolie_900_900_m_jazero_pust_snezny_vrch_aj_me},obj:function(g){return T.data_mechy+g.kills+" / 4"}},
 {id:"city",get name(){return T.data_boj_o_novu_banu},icon:"▦",music:"combat",pay:600,enemies:5,buildings:6,get desc(){return T.data_nepriatel_obsadil_mestecko_a_drzi_sa_medzi_budovami},obj:function(g){return T.data_mechy+g.kills+T.data_5_budovy+g.bldDestroyed+" / 6"}},
 {id:"protect",get name(){return T.data_ochran_mesto},icon:"⛨",music:"combat",pay:800,enemies:8,guard:true,get desc(){return T.data_utocnici_idu_po_budovach_novej_bane_nie_po_tebe_vlny},obj:function(g){var st=g.cityTotal?g.cityTotal-(g.cityLost||0):0;return T.data_utocnici+g.kills+T.data_8_mesto+st+" / "+(g.cityTotal||0)+T.data_budov}},
 {id:"defense",get name(){return T.data_posledna_linia},icon:"⚑",music:"combat",pay:800,enemies:8,guard:true,get desc(){return T.data_dlhy_horsky_koridor_630_1260_m_vlny_utocnikov_sa_val},obj:function(g){return T.data_utocnici+g.kills+" / "+g.mission.enemies+T.data_osada+(g.cityTotal-g.cityLost)+" / "+g.cityTotal+T.data_budov}},
 {id:"ambush",get name(){return T.data_zaloha},icon:"⏻",pay:500,enemies:4,startDark:true,get desc(){return T.data_huste_lesy_pri_velkom_jazere_zacinas_vypnuty_a_cupia},obj:function(g){return T.data_znicene+g.kills+" / 4"}},
 {id:"stealth",get name(){return T.data_tichy_lov},icon:"⬇",pay:700,enemies:5,get desc(){return T.data_skutocne_hory_hrebene_a_stity_desiatky_metrov_vysoke},obj:function(g){return T.data_znicene+g.kills+" / 5"}},
 {id:"boss",get name(){return T.data_lov_na_goliasa},icon:"♞",music:"combat",pay:900,enemies:3,get desc(){return T.data_pustna_arena_960_960_m_s_oazou_tazky_mech_golias_so},obj:function(g){return g.bossDown?T.data_golias_dole:T.data_znic_goliasa_sprievod_zniceny+g.kills}},
 {id:"convoy",get name(){return T.data_sprievod_konvoja},icon:"🚛",pay:800,enemies:6,get desc(){return T.data_styri_nakladne_vozidla_idu_cestou_cez_udolie_na_seve},obj:function(g){return T.data_konvoj+(g.convoyAlive==null?4:g.convoyAlive)+" / 4 · "+Math.round((g.convoyProgress||0)*100)+T.percent}},
 {id:"centipede",get name(){return T.data_centipede},icon:"⇈",music:"combat",pay:1200,enemies:12,get desc(){return T.data_centipede_popis},obj:function(g){return T.data_koniec_mesta+Math.max(0,Math.round(cityEnd()-g.pz))+" m · "+T.data_mechy+g.kills+" / "+g.mission.enemies}},
 {id:"minefield",get name(){return T.data_minove_pole},icon:"✹",pay:600,enemies:0,get desc(){return T.data_minove_pole_popis},obj:function(g){return T.data_koniec_mesta+Math.max(0,Math.round(cityEnd()-g.pz))+" m"}},
 {id:"flags",get name(){return T.data_flags},icon:"⚐",pay:1000,enemies:9,get desc(){return T.data_flags_popis},obj:function(g){return flagsText()+" · "+T.data_mechy+g.kills}},
 {id:"dubai",world:"dubai",get name(){return T.data_dubaj},icon:"◭",music:"dubai",pay:1300,enemies:7,startHour:22,get desc(){return T.data_dubaj_popis},obj:function(g){var sp=g.special||{};return (sp.phase?T.data_dubaj_spat:T.data_dubaj_jadro)+Math.round(Math.hypot((sp.phase?sp.homeX:sp.x||0)-g.px,(sp.phase?sp.homeZ:sp.z||0)-g.pz))+" m"}},
 {id:"derby",get name(){return T.data_derby},icon:"✺",music:"combat",pay:300,enemies:0,get desc(){return T.data_derby_popis},obj:function(){return derbyText()}},
 {id:"blackbox",get name(){return T.data_cierna_skrinka},icon:"✦",pay:1200,enemies:5,special:true,startHour:22.5,get desc(){return T.data_specialna_misia_v_lesoch_na_severovychode_lezi_vrak},obj:function(g){var sp=g.special||{};var tx=sp.phase?sp.homeX:sp.x,tz=sp.phase?sp.homeZ:sp.z;var d=Math.round(Math.hypot((tx||0)-g.px,(tz||0)-g.pz));return sp.phase>=2?T.data_skrinka_doma:sp.phase?T.data_navrat_so_skrinkou+d+" m":T.data_cierna_skrinka_2+d+" m"}},
 {id:"carnage",get name(){return T.data_carnage},icon:"☠",music:"combat",pay:1300,enemies:12,special:true,startHour:22.5,get desc(){return T.data_specialna_misia_uzky_koridor_a_ty_presne_v_strede_na},obj:function(g){return T.data_raptory+g.kills+" / 12"}},
 {id:"duel",get name(){return T.data_duel_1_1},icon:"⚔",music:"combat",enemies:1,duel:true,get desc(){return T.data_jeden_proti_jednemu_vyber_si_mapu_protivnikoveho_mec},obj:function(g){return T.data_duel_1_1_2+(g.duelName||T.data_protivnik)+" · "+(g.duelDiffName||"")+(g.kills?T.data_dole:"")}},
 {id:"free",get name(){return T.data_free_roam},icon:"∞",enemies:0,get desc(){return T.data_najvacsia_mapa_1080_1080_m_vsetky_biomy_lesy_aj_mest},obj:function(g){return T.data_body+(g.score||0)}}
];
/* ---------- OBTIAŽNOSŤ DUELU 1:1 ----------
   PILOT je presne doterajšie správanie nepriateľov; ostatné úrovne
   škálujú pancier, poškodenie, kadenciu, presnosť, reakčný čas,
   senzor, rýchlosť a level zbraní protivníka. bonus = body navyše
   za výhru, pay = zmluvná odmena v kreditoch (profile.js). */
var DIFFS=[
 {get name(){return T.rank_cadet},get desc(){return T.data_trening_pomala_a_nepresna_palba_slabsi_pancier_zbran},
  hpMul:.8,dmgMul:.7,fireCdMul:1.5,pHitAdd:-.15,spreadMul:1.6,reactMul:1.6,sensorMul:.85,speedMul:.9,weaponLevel:0,wlAdd:0,bonus:0,pay:200},
 {get name(){return T.rank_pilot},get desc(){return T.data_normalny_protivnik_ako_v_ostatnych_misiach},
  hpMul:1,dmgMul:1,fireCdMul:1,pHitAdd:0,spreadMul:1,reactMul:1,sensorMul:1,speedMul:1,weaponLevel:null,wlAdd:0,bonus:50,pay:400},
 {get name(){return T.rank_veteran},get desc(){return T.data_rychlejsia_a_presnejsia_palba_lepsi_senzor_zbrane_o},
  hpMul:1.15,dmgMul:1.15,fireCdMul:.8,pHitAdd:.08,spreadMul:.75,reactMul:.7,sensorMul:1.1,speedMul:1.05,weaponLevel:null,wlAdd:1,bonus:150,pay:800},
 {get name(){return T.rank_ace},get desc(){return T.data_lovec_rychla_presna_palba_mk_iii_zbrane_vidi_ta_skor},
  hpMul:1.3,dmgMul:1.3,fireCdMul:.62,pHitAdd:.16,spreadMul:.55,reactMul:.45,sensorMul:1.25,speedMul:1.12,weaponLevel:2,wlAdd:0,bonus:300,pay:1200},
 /* cvičný cieľ na testovanie: pohybuje sa ako PILOT, ale neútočí (pickPilot) */
 {get name(){return T.data_dummy},get desc(){return T.data_dummy_popis},dummy:true,
  hpMul:1,dmgMul:1,fireCdMul:1,pHitAdd:0,spreadMul:1,reactMul:1,sensorMul:1,speedMul:1,weaponLevel:0,wlAdd:0,bonus:0,pay:0}
];
/* ---------- PROFIL PILOTA (driver) a body ----------
   Body: ľahký mech 100, stredný 160, ťažký 240, GOLIÁŠ navyše +300,
   strom 5, zabitie z čupnutia +25 %, splnená misia
   Budova je civilný cieľ: −50 bodov aj kreditov, okrem misie BOJ O NOVÚ BAŇU
   (demolícia je rozkaz), FREE ROAM a DEMOLITION DERBY, kde je +50. Vozidlo konvoja
   zničené hráčom −150, každé dovezené vozidlo +100.
   +250 a bonus za zostávajúci pancier (až +200).
   Profil sa ukladá v prehliadači (profile.js). Dátový tvar je zámerne
   jeden objekt, aby sa neskôr dal celý uložiť na server (rebríček,
   multiplayer) bez prepisovania hry. */
var DRIVER={get name(){return TEST_BUILD?"NTN":T.pilot_guest},points:0,credits:0,kills:0,missions:0,wins:0,best:0,derby:0,byMission:{},byMech:{},won:{},gear:{},mk:{},log:[]};
var LOG_MAX=100; /* koľko posledných misií si história pamätá */
/* Špeciálny mech sa odomkne po splnení oboch špeciálnych misií;
   do odomknutia sa v textoch hry nespomína — ani meno, ani nič. */
function mechUnlocked(m){ return TEST_BUILD||mechEarned(m); }
/* naozaj získaný mech, bez testovacieho prepínača */
function mechEarned(m){
  if(!m||!m.unlock||m.unlock.type==="start")return true;
  if(m.unlock.type==="special-pair")
    return (m.unlock.missions||[]).every(function(id){return !!DRIVER.won[id];});
  return false; /* neznámy typ: radšej zamknutý než zadarmo */
}
/* Meno mecha nepriateľa: špeciálny mech je tajomstvo, kým ho hráč
   nezíska. Každý výpis typu nepriateľa ide cez túto funkciu. */
function enemyMechName(m){ return mechEarned(m)?m.name:T.data_neznamy_mech; }
var RANKS=[[0,"rank_cadet"],[2000,"rank_pilot"],[8000,"rank_veteran"],[25000,"rank_ace"],[60000,"rank_legend"]]; /* misia vynesie 1 000 až 2 000 */
function driverRank(p){
  var cur=RANKS[0],next=null;
  for(var i=0;i<RANKS.length;i++){ if(p>=RANKS[i][0])cur=RANKS[i]; else {next=RANKS[i];break;} }
  return {name:T[cur[1]],from:cur[0],next:next?T[next[1]]:null,nextAt:next?next[0]:null};
}
/* škoda, ktorú hráč narobil civilom: dole idú body a s nimi aj kredity */
function fine(n){
  if(!G||G.committed)return;
  G.fines+=n;
  addScore(-n);
}
function addScore(n){
  if(!G||G.committed)return;
  G.score=(G.score||0)+n;
  updateObjective();
}
/* Zapíše výsledok misie do profilu práve raz — pri konci misie aj pri
   odchode do hangára uprostred nej (body za zničené veci sú zarobené). */
function commitDriver(won,aborted){
  if(!G||G.committed)return;
  G.committed=true;
  /* životné štatistiky pilotov: výsledok z ich strany — tvoja výhra
     je ich prehra, tvoja prehra (aj pád mesta/konvoja) ich výhra,
     odchod uprostred misie a voľná jazda bez výsledku sú nedokončené */
  finalizePilotStats(aborted?"unfinished":won?"loss":"win");
  G.winBonus=won?250+Math.round(Math.max(0,G.hp)/G.hpMax*200):0;
  G.score=(G.score||0)+G.winBonus;
  DRIVER.points+=G.score;
  DRIVER.kills+=G.kills;
  DRIVER.missions++;
  if(won)DRIVER.wins++;
  DRIVER.best=Math.max(DRIVER.best,G.score);
  var mid=G.mission.id;
  if(won){
    var wasLocked=!mechEarned(MECHS[MECHS.length-1]);
    DRIVER.won[mid]=true;
    if(wasLocked&&mechEarned(MECHS[MECHS.length-1]))G.justUnlocked=true;
  }
  DRIVER.byMission[mid]=Math.max(DRIVER.byMission[mid]||0,G.score);
  DRIVER.byMech[G.mech.id]=(DRIVER.byMech[G.mech.id]||0)+G.kills;
  payDriver(won);
  /* zápis do histórie v hangári (renderMissionLog), najnovší prvý */
  DRIVER.log.unshift({m:mid,t:Date.now(),r:aborted?"left":won?"won":"lost",why:G.loseReason,mech:G.mech.id,
    diff:G.mission.duel?G.duelDiffIdx:null,score:G.score,pay:G.pay,kills:G.kills,houses:G.bldDestroyed,sec:Math.round(G.elapsed)});
  DRIVER.log.length=Math.min(DRIVER.log.length,LOG_MAX);
  saveProfile();
}

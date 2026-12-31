/* ============================================================
   STEEL LEGION '89 — js/input.js
   Vstup: klávesy, myš, dotyk, tlačidlá HUD, kamera/power/crouch/zoom prepínače, displeje kokpitu (MFD).
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
/* ---------- VSTUP ---------- */
var lastTapQ=0, lastTapE=0, lastTapW=0; /* dvojité QQ/EE = torzo na nohy, WW = nohy pod torzo */
/* WW: nohy sa otočia tam, kam pozeráš — opak QQ/EE. Mierenie zostáva
   na mieste, otáča sa celý mech pod vežou; druhé W zároveň kráča
   dopredu, takže mech vyrazí smerom pohľadu. So zaseknutým pásom
   sa otáča celý mech ako jeden celok: nohy sa dostanú do pôvodného
   smeru pohľadu a zaseknuté torzo sa otočí s nimi — voči nohám
   zostáva v zaseknutom uhle (napr. 30° doľava aj po WW), mieridlo
   sa preto posunie o ten uhol ďalej. WW torzo neodblokuje ani
   nevycentruje. Myš, Q/E, ◀/▶ aj A/D to zrušia. */
function startCenterLegs(){
  if(!G||G.power!=="on"||Math.abs(G.torso)<=0.01)return false;
  G.centerTorso=false;
  G.centerLegsAmt=G.torso;
  if(G.torsoJam!=null)
    showMsg(T.input_nohy_pas,"",900);
  else showMsg(T.input_nohy,"",700);
  sndClick();
  return true;
}
addEventListener("keydown",function(e){
  if(!G||!G.running)return;
  if(G.endCam){ if(!e.repeat)skipEndCam(); return; }
  G.keys[e.code]=true;
  /* 1–4 = paľba jednotlivej zbrane (tryFire číta držané klávesy);
     tu len zvýrazníme jej riadok v paneli ZBRANE */
  if(e.code.indexOf("Digit")===0||e.code.indexOf("Numpad")===0){
    var n=parseInt(e.code.slice(e.code.indexOf("Digit")===0?5:6));
    G.mech.mounts.forEach(function(mt,i){ if(slotKey(mt)===n)G.selW=i; });
  }
  if(e.code==="KeyP"&&!e.repeat){ toggleTimePause(); }
  if(e.code==="KeyC"&&!e.repeat){ cycleCam(); }
  if(e.code==="KeyT"&&!e.repeat){ toggleBloom(); }
  if(e.code==="KeyV"&&!e.repeat){ togglePower(); }
  if(e.code==="KeyX"&&!e.repeat){ toggleCrouch(); }
  if(e.code==="KeyL"&&!e.repeat){ toggleLights(); }
  /* Z = zoom len kým držíš. Slovenská klávesnica má Z hore (QWERTZ),
     americká dole — berieme písmeno aj fyzickú pozíciu, funguje oboje */
  if(e.code==="KeyZ"||(e.key&&(e.key==="z"||e.key==="Z"))) zoomSrc.key=true;
  /* QQ / EE: rýchle vycentrovanie torza na nohy */
  if((e.code==="KeyQ"||e.code==="KeyE")&&!e.repeat){
    var nowTap=performance.now(), lastTap=e.code==="KeyQ"?lastTapQ:lastTapE;
    if(nowTap-lastTap<380){
      if(e.code==="KeyQ")lastTapQ=0; else lastTapE=0;
      if(G.power!=="off"&&G.torsoJam==null&&Math.abs(G.torso)>0.01){
        G.centerTorso=true; G.centerLegsAmt=0; showMsg(T.input_stred,"",700); sndClick();
      }
    }else if(e.code==="KeyQ")lastTapQ=nowTap; else lastTapE=nowTap;
  }
  /* WW: nohy pod torzo — vycentrovať nohy tam, kde sa pozeráš */
  if(e.code==="KeyW"&&!e.repeat){
    var nowTapW=performance.now();
    if(nowTapW-lastTapW<380){ lastTapW=0; startCenterLegs(); }
    else lastTapW=nowTapW;
  }
  if(e.code==="Equal"||e.code==="NumpadAdd"){ G.timeSpeed=Math.min(20,G.timeSpeed*2); showMsg(T.input_cas+G.timeSpeed,""); }
  if(e.code==="Minus"||e.code==="NumpadSubtract"){ G.timeSpeed=Math.max(.25,G.timeSpeed/2); showMsg(T.input_cas+G.timeSpeed,""); }
  if(e.code==="Escape"&&!G.over){ togglePause(true); }
  if(["Space","ArrowUp","ArrowDown"].indexOf(e.code)>=0)e.preventDefault();
});
addEventListener("keyup",function(e){ if(G)G.keys[e.code]=false;
  if(e.code==="KeyZ"||(e.key&&(e.key==="z"||e.key==="Z"))) zoomSrc.key=false; });
var mouseEdgeDir=0; /* kurzor pri okraji obrazovky bez pointer locku:
   +1 = ľavý okraj (veža točí ďalej doľava), -1 = pravý, 0 = vnútri.
   Bez toho myš na okraji dôjde a plný limit veže (napr. ±90°) sa
   myšou nedá dosiahnuť — pocitovo to vyzerá ako oveľa menší limit. */
function resetMouseLast(){ mouseLast.x=null; mouseLast.y=null; mouseEdgeDir=0; }
/* Myš mieri a strieľa hneď, bez podmienky zachytenia kurzora.
   Pointer lock je len bonus (neobmedzené otáčanie veže): klik do plátna
   ho skúsi zapnúť, ale keď ho prehliadač nedovolí, mierenie pohybom myši
   aj paľba klikom fungujú rovnako ďalej — žiadna brána, ktorá by myš
   nechala mŕtvu, kým sa zámok nepodarí. Počúvame pointer aj mouse eventy:
   Babylon predvolene rušil pointerdown, čím prehliadač potláčal mousedown
   a myš nestrieľala vôbec (pozri preventDefaultOnPointerDown pri scéne).
   Ak prehliadač posiela pointer eventy, mouse duplicity ignorujeme, aby
   sa pohyb nepočítal dvakrát. */
var sawPointerMouse=false;
/* Zaseknutý pás vo vonkajšom pohľade (za mechom aj zhora): veža sa
   nehýbe, ale kamera áno — pilot sa rozhliada okolo mecha ako pri
   vypnutom mechovi. Zbrane pritom ďalej mieria smerom zaseknutého
   trupu (aimRay), nie za kamerou; sklon zbraní myšou/R/F funguje
   ďalej. V kokpite hlava drží s trupom. */
function jamFreeLook(){
  return !!(G && G.torsoJam != null && G.camMode !== 2 && G.power !== "off");
}
function applyMouseDelta(dx,dy){
  /* v zoome myš mieri jemnejšie o priblíženie — obraz sa hýbe rovnako
     rýchlo ako bez zoomu, inak by mieridlo lietalo */
  dx/=zoomCur; dy/=zoomCur;
  if(G.power==="off"){
    /* vypnutý mech: veža ani mech sa nehýbu, pilot sa len rozhliada —
       myš otáča kamerou okolo mecha, ako keď sa pozerá okolo seba */
    G.camOrbit+=dx*.0032;
    G.camOrbitPitch=clamp(G.camOrbitPitch-dy*.0032,-0.9,0.9);
    return;
  }
  if(jamFreeLook()){
    /* zaseknutý pás: vodorovne rozhliadanie kamerou, zvisle sklon zbraní */
    if(dx){ G.centerTorso=false; G.centerLegsAmt=0; G.camOrbit+=dx*.0032; }
    if(dy)G.pitch=clamp(G.pitch-dy*.0032,PITCH_MIN,PITCH_MAX);
    return;
  }
  if(dx){ G.centerTorso=false; G.centerLegsAmt=0; G.torso=clamp(G.torso-dx*.0032,-torsoLimit(),torsoLimit()); } // limit veže podľa mecha: skaut ±170°, najväčší ±55°
  if(dy)G.pitch=clamp(G.pitch-dy*.0032,PITCH_MIN,PITCH_MAX);
}
function mouseAim(e){
  if(!G||!G.running||G.paused||G.over){ resetMouseLast(); return; } // počas pauzy / po skončení sa poloha nesleduje — po návrate sa prvá poloha len zaseeduje, torzo neskočí
  if(document.pointerLockElement){
    mouseEdgeDir=0; /* zachytený kurzor okraj nemá — otáčanie je neobmedzené */
    var mx=clamp(e.movementX||0,-140,140), my=clamp(e.movementY||0,-140,140); // ochrana pred jednorazovým skokom movementX pri zachytení/uvoľnení myši
    applyMouseDelta(mx,my);
    mouseLast.x=e.clientX; mouseLast.y=e.clientY;
    return;
  }
  if(e.target!==canvas){ resetMouseLast(); return; } // kurzor je nad HUD tlačidlami / overlayom — delta cez ne sa nesmie započítať; po návrate na plátno sa poloha zaseeduje
  /* kurzor pri okraji plátna: veža točí ďalej sama (aplikuje updatePlayer),
     kým kurzor od okraja neodíde — inak myš na okraji dôjde pred limitom */
  mouseEdgeDir=e.clientX<=12?1:(e.clientX>=innerWidth-13?-1:0);
  /* Mierenie bez zámku je RELATÍVNE (podľa pohybu myši), nie absolútne podľa
     polohy kurzora — torzo sa mení len o skutočný pohyb a paľba ho nikdy
     neprepíše ani neresetuje. */
  if(mouseLast.x===null){ mouseLast.x=e.clientX; mouseLast.y=e.clientY; return; }
  var rawDx=e.clientX-mouseLast.x, rawDy=e.clientY-mouseLast.y;
  mouseLast.x=e.clientX; mouseLast.y=e.clientY;
  /* Jednorazový veľký skok polohy nie je plynulý pohyb myši, ale návrat kurzora
     na plátno (cez tlačidlá, po pauze, po opustení okna) — vtedy sa torzo
     nehýbe, len sa zaseeduje poloha. */
  if(Math.abs(rawDx)>90||Math.abs(rawDy)>90)return;
  var dx=clamp(rawDx,-40,40), dy=clamp(rawDy,-40,40);
  applyMouseDelta(dx,dy);
}
function mouseFireDown(e){
  if(!G||!G.running||G.paused||G.over||e.target!==canvas)return;
  if(e.button===1){ /* držanie kolieska (stredné tlačidlo) = zoom, kým ho nepustíš */
    zoomSrc.wheel=true;
    if(e.preventDefault)e.preventDefault(); /* žiadny autoscroll prehliadača */
  }
  if(G.power!=="off"){ // vypnutý mech nestrieľa; klik len zachytí kurzor pre rozhliadanie
    if(e.button===0)G.firing=true;  // ľavý klik = SK1
    if(e.button===2)G.firing2=true; // pravý klik = SK2
  }
  requestMouseLock(); // bonus: zachytenie kurzora pre neobmedzené otáčanie; keď zlyhá, myš funguje ďalej bez neho
}
function mouseFireUp(e){
  if(e.button===1)zoomSrc.wheel=false;
  if(!G)return;
  if(e.button===0)G.firing=false;
  if(e.button===2)G.firing2=false;
}
/* Kým je jedno tlačidlo dole, prehliadač ďalšie neohlási cez pointerdown a
   pointerup, ale ako pohyb s číslom tlačidla (inak má -1). Bez toho by pri
   držanom ľavom pravé nestrieľalo. */
var BUTTON_BIT=[1,4,2];
addEventListener("pointermove",function(e){ if(e.pointerType==="touch")return; sawPointerMouse=true;
  if(e.button>=0){ if(e.buttons&BUTTON_BIT[e.button])mouseFireDown(e); else mouseFireUp(e); }
  mouseAim(e); });
addEventListener("pointerdown",function(e){ skipEndCam(); if(e.pointerType==="touch")return; sawPointerMouse=true; mouseFireDown(e); });
addEventListener("pointerup",function(e){ if(e.pointerType==="touch")return; mouseFireUp(e); });
addEventListener("pointercancel",function(){ if(G){G.firing=false;G.firing2=false;} zoomSrc.wheel=false; resetMouseLast(); });
addEventListener("mousemove",function(e){ if(!sawPointerMouse)mouseAim(e); });
addEventListener("mousedown",function(e){ if(!sawPointerMouse)mouseFireDown(e); });
addEventListener("mouseup",function(e){ if(!sawPointerMouse)mouseFireUp(e); });
/* Prechody, po ktorých sa posledná poloha myši musí zabudnúť, aby mierenie neskočilo:
   opustenie / návrat do okna, strata fokusu, zmena viditeľnosti, opustenie plátna. */
document.addEventListener("mouseleave",resetMouseLast);
document.addEventListener("mouseout",function(e){ if(!e.relatedTarget)resetMouseLast(); });
document.addEventListener("pointerout",function(e){ if(!e.relatedTarget)resetMouseLast(); });
/* Okno stratilo fokus (Alt+Tab): keyup ani mouseup už nepríde, preto
   sa pustí všetko držané — inak mech po návrate kráča a strieľa sám. */
addEventListener("blur",function(){ resetMouseLast();
  if(G){ G.keys={}; G.firing=G.firing2=G.alphaFire=false; G.torsoTouch=0; G.pitchTouch=0; G.joy.x=0; G.joy.y=0; }
  zoomSrc.key=false; zoomSrc.wheel=false; zoomSrc.btn=false; });
document.addEventListener("visibilitychange",function(){ if(document.hidden)resetMouseLast(); });
addEventListener("wheel",function(e){ if(!G||!G.running||G.paused||G.over||IS_MOBILE)return;
  /* počas držaného zoomu koliesko mení priblíženie, inak ako doteraz sklon */
  if(zoomHeld()){ zoomMag=clamp(zoomMag*(e.deltaY<0?1.25:0.8),1.6,zoomMax()); return; }
  if(G.power==="off")G.camOrbitPitch=clamp(G.camOrbitPitch+(e.deltaY<0?.07:-.07),-0.9,0.9); else G.pitch=clamp(G.pitch+(e.deltaY<0?.07:-.07),PITCH_MIN,PITCH_MAX); },{passive:true});
addEventListener("contextmenu",function(e){ if(G&&G.running)e.preventDefault(); }); // pravý klik = paľba SK2, nie kontextové menu

/* Pomoc v hangári začína zrolovaná — výber mecha, výzbroje, misie a tlačidlo ŠTART sú vidieť bez skrolovania cez celú A4 textu; klik pomoc rozbalí/zbalí */
function syncHelpArrow(btnId,arrowId){
  var open=document.getElementById(btnId).getAttribute("aria-expanded")==="true";
  document.getElementById(arrowId).textContent=open?T.input_zbalit:T.input_rozbalit;
}
function wireHelpToggle(btnId,panelId,arrowId){
  var btn=document.getElementById(btnId), panel=document.getElementById(panelId);
  btn.onclick=function(){
    btn.setAttribute("aria-expanded",panel.classList.toggle("hidden")?"false":"true");
    syncHelpArrow(btnId,arrowId);
  };
}
wireHelpToggle("helpToggle","controlsHelp","helpArrow");
wireHelpToggle("engineToggle","engineHelp","engineArrow"); /* hangár je tichý: žiadne klikanie pri výbere */
document.getElementById("launchBtn").onclick=function(){ if(validateLoadout(MECHS[selMech],loadout).count===0){ hangarMsg=T.input_mech_nema_ziadnu_zbran_osad_aspon_jednu; renderHangar(); document.getElementById("loadout").scrollIntoView({behavior:"smooth",block:"center"}); return; } audio(); startGame(); };
document.getElementById("endHide").onclick=function(){ hideEnd(); };
document.getElementById("endShow").onclick=function(){ showEnd(); };
document.getElementById("againBtn").onclick=function(){ startGame(); };
document.getElementById("hangarBtn").onclick=function(){ toHangar(); };
document.getElementById("hangarBtn2").onclick=function(){ toHangar(); };
document.getElementById("resumeBtn").onclick=function(){ togglePause(false); };
document.getElementById("escBtn").onclick=function(){ if(G&&!G.over)togglePause(true); };
var CAM_NAMES=["cam_behind","cam_top","cam_cockpit"];
var CAM_BTN=["cam_btn_behind","cam_btn_top","cam_btn_cockpit"];
function cycleCam(){
  if(!G||!G.running)return;
  G.camMode=G.camMode===0?2:G.camMode===2?1:0; // odzadu -> kokpit -> zhora -> odzadu
  applyCamMode();
  setStartCam(G.camMode); // ďalšia misia začne týmto pohľadom
  showMsg(T[CAM_NAMES[G.camMode]],"",1200); // len jedno slovo, krátko — žiadny popis
  sndClick();
}
/* Pohľad na začiatku misie: naposledy zvolený v hangári alebo klávesom C.
   Prehliadač si ho pamätá osobitne, nový profil ho nezmení. */
function setStartCam(mode){
  startCam=mode;
  try{ localStorage.setItem("sl89-cam",mode); }catch(e){} // bez úložiska platí do zatvorenia stránky
  var b=document.getElementById("camOptBehind"), c=document.getElementById("camOptCockpit"),
      t=document.getElementById("camOptTop");
  b.classList.toggle("sel",mode===0); b.setAttribute("aria-pressed",mode===0?"true":"false");
  c.classList.toggle("sel",mode===2); c.setAttribute("aria-pressed",mode===2?"true":"false");
  t.classList.toggle("sel",mode===1); t.setAttribute("aria-pressed",mode===1?"true":"false");
}
document.getElementById("camOptBehind").onclick=function(){ setStartCam(0); };
document.getElementById("camOptCockpit").onclick=function(){ setStartCam(2); };
document.getElementById("camOptTop").onclick=function(){ setStartCam(1); };
(function(){
  var saved=null;
  try{ saved=localStorage.getItem("sl89-cam"); }catch(e){}
  if(saved==="1"||saved==="2")setStartCam(+saved);
})();
/* DISPLEJE V KOKPITE — vľavo vlastný mech, vpravo najbližší kontakt.
   Aktualizujú sa ~8× za sekundu, len v kokpite. */
function mfdBar(id,pct){
  var el=document.getElementById(id); if(!el)return;
  pct=clamp(pct,0,1);
  el.style.width=Math.round(pct*100)+"%";
  el.style.background=pct>.5?"#5dd94a":pct>.25?"#ffb000":"#ff5347";
}
function updateCockpitMfd(dt){
  if(!G||G.camMode!==2)return;
  G.mfdT-=dt; if(G.mfdT>0)return; G.mfdT=.12;
  function txt(id,v){ var el=document.getElementById(id); if(el)el.textContent=v; }
  /* vlastný mech */
  txt("mfdMechName",G.mech.name);
  mfdBar("mfdHpBar",G.hp/G.hpMax);
  txt("mfdHpTxt",Math.max(0,Math.round(G.hp))+" / "+G.hpMax);
  var heatEl=document.getElementById("mfdHeatBar");
  if(heatEl){ heatEl.style.width=Math.round(clamp(G.heat,0,100))+"%"; heatEl.style.background=G.overheated||G.heat>=90?"#ff5347":G.heat>=80?"#ff7a1a":G.heat>=60?"#ffb000":"#3ecf5a"; }
  txt("mfdHeatTxt",Math.round(G.heat)+T.percent);
  paintDoll(ownDollRefs[1],ownDollParts()); // diagram vlastného mecha: červené nohy / zbrane vidíš na prvý pohľad
  txt("mfdSpeed",Math.round(Math.hypot(G.speed,G.side)*3.6)+" km/h");
  txt("mfdTorso",torsoArrows(G.torso*57.3));
  var alive=0, ready=0;
  G.loadout.forEach(function(w,i){ if(w&&G.wInt[i]>0){ alive++; if(G.cds[i]<=0&&!G.overheated&&G.power==="on"&&!(G.ammo&&G.ammo[i]!=null&&G.ammo[i]<=0))ready++; } });
  txt("mfdWeapons",alive?ready+"/"+alive:T.input_ziadna); // integritu každej zbrane ukazujú čipy nad tým
  txt("mfdOwnNote",G.power==="off"?T.input_vypnuty_pasivny+playerPassive()+" M":G.power==="boot"?T.input_start_reaktora:G.overheated?T.input_offline:G.torsoJam!=null?T.input_pas_a_d:G.hp<G.hpMax*.3?T.input_kriticky_pancier:G.legWear>=.3?T.input_nohy_2+Math.round((1-Math.max(.38,1-G.legWear))*100)+T.percent:G.heat>=90?T.input_teplo_poskodzuje_zbrane:G.heat>=80?T.input_blizko_prehriatia:G.heat>=70?T.input_vysoke_teplo:G.inWater?T.input_voda_50:T.input_senzor+playerSensor()+" M");
  /* kontrolky na stĺpikoch kabíny: vľavo teplo, vpravo blízkosť nepriateľa
     pod minimálnym dosahom rakiet (zámok rakiet už neexistuje) */
  var hl=document.getElementById("cockHeatLight");
  if(hl)hl.setAttribute("fill",G.power!=="on"?"#3a4a5a":G.overheated?"#ff5347":G.heat>75?"#ffb000":"#4caf3c");
  var ll=document.getElementById("cockLockLight");
  if(ll){ var nearD=1e9; G.enemies.forEach(function(en){ if(sensorContact(en))nearD=Math.min(nearD,Math.hypot(en.x-G.px,en.z-G.pz)); });
    ll.setAttribute("fill",nearD<18?"#ff4fd8":nearD<45?"#ffb000":"#3a4a5a"); }
  var view=G.targetView, e=view&&view.live?G.target:null; /* pickTarget */
  if(!e){
    txt("mfdTgtState",T.input_bez_ciela); txt("mfdTgtName",T.input_ziadny_kontakt);
    mfdBar("mfdTgtHpBar",0); txt("mfdTgtHpTxt","—");
    var lb0=document.getElementById("mfdLockBar"); if(lb0)lb0.style.width="0%";
    txt("mfdLockTxt","—"); txt("mfdTgtDist","—"); txt("mfdTgtBear","—"); txt("mfdTgtCls","—");
    mfdBar("mfdTgtLaserBar",0); mfdBar("mfdTgtAcBar",0); mfdBar("mfdTgtLegsBar",0);
    txt("mfdTgtLaserTxt","—"); txt("mfdTgtAcTxt","—"); txt("mfdTgtLegsTxt","—"); txt("mfdTgtWaistTxt","—");
    paintDoll(tgtDollRefs,{head:0,ct:0,la:0,ra:0,wl:0,wr:0,waist:0,ll:0,rl:0});
    txt("mfdTgtNote",G.power==="off"?T.input_pasivny_radar+playerPassive()+" M":G.power==="boot"?T.input_start_reaktora:T.input_senzor+playerSensor()+" M");
    drawCockpitScreens3D(view);
    return;
  }
  var dist=Math.hypot(e.x-G.px,e.z-G.pz);
  txt("mfdTgtState",e.fallen?T.input_padnuty:T.input_kontakt);
  txt("mfdTgtName",(e.pilotMatch?"★ ":"")+(e.pilot?pilotName(e.pilot.name)+" · ":"")+e.name);
  txt("mfdTgtCls",T["cls_"+e.cls]||e.cls);
  mfdBar("mfdTgtHpBar",e.hp/e.maxHp);
  txt("mfdTgtHpTxt",Math.max(0,Math.round(e.hp))+" / "+Math.round(e.maxHp));
  var lb=document.getElementById("mfdLockBar");
  if(lb){ lb.style.width=Math.round(clamp(dist/45,0,1)*100)+"%"; lb.style.background=dist<18?"#ff4fd8":dist<45?"#ffb000":"#5dd94a"; }
  txt("mfdLockTxt",dist<18?T.input_pod_min_srm:dist<45?T.input_pod_min_lrm:T.input_min_dosah_ok);
  txt("mfdTgtDist",Math.round(dist)+" m");
  var yaw=G.heading-G.torso, dx=e.x-G.px, dz=e.z-G.pz;
  var rel=Math.atan2(dx*Math.cos(yaw)-dz*Math.sin(yaw),dx*Math.sin(yaw)+dz*Math.cos(yaw))*57.3; // + = cieľ vpravo od zameriavača
  txt("mfdTgtBear",Math.abs(rel)<=3?T.input_pred_tebou:(rel>0?"▶ ":"◀ ")+Math.abs(Math.round(rel))+"°");
  /* detailné poškodenie cieľa: diagram po častiach + každá zbraň, nohy a pás zvlášť */
  paintDoll(tgtDollRefs,enemyDollParts(e));
  var w0=e.weapons&&e.weapons[0], w1=e.weapons&&e.weapons[1];
  var laserInt=w0?w0.int:100, acInt=w1?w1.int:100;
  function weapTxt(v){ return v<=0?T.input_zniceny:v<=40?T.input_posk+Math.round(v)+"%":Math.round(v)+"%"; }
  function wNm(w){ return w?((WSHORT[w.key]||w.key.toUpperCase())+[""," II"," III"][w.level||0]+" "+(w.side==="la"?T.slot_left:T.slot_right)):"—"; }
  txt("mfdTgtW0Nm",wNm(w0)); txt("mfdTgtW1Nm",wNm(w1));
  mfdBar("mfdTgtLaserBar",laserInt/100); txt("mfdTgtLaserTxt",weapTxt(laserInt));
  mfdBar("mfdTgtAcBar",acInt/100); txt("mfdTgtAcTxt",weapTxt(acInt));
  var legLeft=1-(e.legWear||0);
  mfdBar("mfdTgtLegsBar",legLeft);
  txt("mfdTgtLegsTxt",Math.round(legLeft*100)+"%"+(e.legWear>.05?" · −"+Math.round((1-Math.max(.35,legLeft))*100)+T.input_rychl:""));
  txt("mfdTgtWaistTxt",e.torsoJam?T.input_zaseknuty:"OK");
  var waistEl=document.getElementById("mfdTgtWaistTxt");
  if(waistEl)waistEl.style.color=e.torsoJam?"#ff5347":"#c9f5bd";
  var notes=[];
  if(G.power==="off")notes.push(T.input_pasivny_radar+playerPassive()+" M");
  if(e.pilot)notes.push(T.input_pilot+pilotName(e.pilot.name)+" · "+e.strat.label
    +(e.pilotMatch?" · ★ +10"+T.percent:""));
  if(e.overheated)notes.push(T.input_offline);
  else if((e.heat||0)>=70)notes.push(T.input_teplo+Math.round(e.heat)+T.percent);
  var emptyW=(e.weapons||[]).filter(function(w){return w.int>0&&w.ammo!=null&&w.ammo<=0;});
  if(emptyW.length)notes.push(emptyW.map(function(w){
    return (WSHORT[w.key]||w.key.toUpperCase())+T.input_bez_municie;}).join(" · "));
  if(e.fallen)notes.push(T.input_padnuty);
  var aliveW=(e.weapons||[]).filter(function(w){return w.int>0;});
  var deadW=(e.weapons||[]).filter(function(w){return w.int<=0;});
  if(!aliveW.length)notes.push(T.input_bez_zbrani);
  else if(deadW.length)notes.push(deadW.map(function(w){return (WSHORT[w.key]||w.key.toUpperCase())+T.input_zniceny_2;}).join(" · "));
  else if(aliveW.some(function(w){return w.int<=40;}))notes.push(T.input_zbran_poskodena);
  if(e.combo)notes.push(T.input_kombo+e.combo);
  if((e.weapons||[]).length>2)notes.push(T.input_zbrane+e.weapons.map(function(w){return (WSHORT[w.key]||w.key.toUpperCase())+[""," II"," III"][w.level||0]+" "+Math.round(w.int)+"%";}).join(" · "));
  if((e.legWear||0)>.45)notes.push(T.input_kriva);
  else if((e.legWear||0)>.15)notes.push(T.input_nohy_poskodene);
  if(e.torsoJam)notes.push(T.input_pas);
  if(isRearArc(e.x,e.z,e.heading+(e.torsoAng||0),G.px,G.pz))notes.push(T.input_chrbat_vystaveny+fmtMult(e.rear||1.4));
  if(e.parts&&e.parts.head<.45)notes.push(T.input_hlava_kriticka);
  txt("mfdTgtNote",notes.join(" · "));
  drawCockpitScreens3D(view);
}
/* POWER DOWN / POWER UP — tlačidlo ⏻ hore vľavo alebo klávesa V.
   Vypnutý mech nerobí nič: zostane v polohe, v ktorej ho vypneš —
   stojaci stojí, čupiaci čupí; ani čupnúť, ani vstať sa vypnutý
   nedá a poloha sa nemení ani pri štarte. Nemá signatúru (radar
   ho identifikuje až pod asi 30 m, čupiaceho 22 m), pasívny radar
   beží na polovičný dosah a nič nevysiela, ale nehýbe sa, veža ani
   zbrane nefungujú a teplo klesá rýchlejšie.
   Štart trvá 1,8 s: signatúra je späť hneď,
   vežou už mieriť vieš, pohyb a paľba až po nabehnutí systémov. */
function syncPowerBtn(){
  var b=document.getElementById("powerBtn"); if(!b)return;
  var st=G?G.power:"on";
  b.textContent=st==="on"?T.input_power_on:st==="boot"?T.input_start:T.input_power_off;
  b.className="hudbtn "+(st==="on"?"pwr-on":st==="boot"?"pwr-boot":"pwr-off");
  b.setAttribute("aria-pressed",st==="on"?"true":"false");
}
function togglePower(){
  if(!G||!G.running||G.paused||G.over)return;
  audio(); /* gesto: audio kontext sa rozbehne, aj keby visel suspended */
  if(G.power==="on"){
    G.power="off"; G.firing=G.firing2=G.alphaFire=false;
    G.lights=false; /* vypnutý mech nesvieti a po štarte sa svetlá samé nerozsvietia */
    G.bootFlareT=0; /* vypnutie výboj zruší — kto ho už zachytil, si miesto pamätá */
    /* poloha sa nemení: stojaci zostane stáť, čupiaci čupieť */
    G.camOrbit=0; G.camOrbitPitch=0; /* rozhliadanie začne tam, kde kamera je — bez skoku (odchýlky od mierenia) */
    showMsg(T.input_vypnuty,T.input_pasivny_radar+playerPassive()+" m",1800);
    tone(320,.5,"sawtooth",.05,60); sndOwn("clunk",.4);
  }else if(G.power==="off"){
    G.power="boot"; G.bootT=1.8;
    G.bootFlareT=4.2; G.flareId=(G.flareId||0)+1; /* výboj: štart vidno na dvojnásobný dosah senzora, potom slabne */
    /* ani pri štarte sa nepostaví — vstane až sám po zapnutí (X) */
    G.camOrbit=Math.atan2(Math.sin(G.camOrbit),Math.cos(G.camOrbit)); /* návrat kamery najkratšou cestou */
    showMsg(T.input_start_reaktora,"",1400);
    sndReactorStart(null);
    spawnFlareRing(G.px, G.pz);
  }
  syncPowerBtn(); syncCrouchBtn(); syncLightsBtn();
}
document.getElementById("powerBtn").onclick=function(){ togglePower(); };
/* ČUPNUTIE — osobitná funkcia (X / tlačidlo ⬇), len zapnutý mech:
   vypnutý ani čupnúť, ani vstať nemôže a vypnutie/štart polohu
   nemení. Čupiaci mech: −25 % signatúra a
   detekovateľnosť (senzor, blízkosť cez kryt, identifikácia vypnutého),
   hluk paľby na polovicu, menší profil pre nepriateľskú paľbu, ale
   pohyb pomalší o polovicu. */
function syncCrouchBtn(){
  var b=document.getElementById("crouchBtn"); if(!b)return;
  var on=!!(G&&G.crouch);
  b.textContent=on?T.input_vstat:T.input_cupnut;
  b.className="hudbtn"+(on?" crouch-on":"");
  b.setAttribute("aria-pressed",on?"true":"false");
  /* vypnutý/štartujúci mech sa nehýbe: tlačidlo zhasne, kým systémy nenabehnú */
  b.disabled=!(G&&G.power==="on");
}
function toggleCrouch(){
  if(!G||!G.running||G.paused||G.over||G.power!=="on")return; /* vypnutý mech nerobí nič */
  audio();
  G.crouch=!G.crouch;
  showMsg(G.crouch?T.input_cupim:T.input_stojim,"",900);
  sndOwn("clunk",.3); tone(G.crouch?110:80,.45,"sawtooth",.035,G.crouch?55:150);
  syncCrouchBtn();
}
document.getElementById("crouchBtn").onclick=function(){ toggleCrouch(); };
document.getElementById("camBtn").onclick=function(){ cycleCam(); };
/* 🔍 ZOOM tlačidlo: zoom len kým ho držíš (myš aj prst), pustenie = späť */
(function(){
  var zb=document.getElementById("zoomBtn");
  function on(e){ e.preventDefault(); zoomSrc.btn=true; }
  function off(){ zoomSrc.btn=false; }
  zb.addEventListener("pointerdown",on);
  zb.addEventListener("pointerup",off);
  zb.addEventListener("pointerleave",off);
  zb.addEventListener("pointercancel",off);
  zb.addEventListener("contextmenu",function(e){ e.preventDefault(); });
})();
document.getElementById("lightsBtn").onclick=function(){ toggleLights(); };
document.getElementById("rtxBtn").onclick=function(){ toggleBloom(); };
document.getElementById("sndBtn").onclick=function(){
  /* Klik na ZVUK je zároveň test: ak zvuk nebeží (muted alebo
     suspended kontext), klik ho zapne/rozbehne a zapípa dve tóny —
     počuť ich = audio cesta je živá. Vypne až klik, keď zvuk beží. */
  var running=AC&&AC.state==="running";
  if(sndMuted||!running){
    sndMuted=false;
    audio();
    if(masterGain)masterGain.gain.value=1.12;
    tone(660,.14,"sine",.14); setTimeout(function(){tone(990,.18,"sine",.14);},150);
    showMsg(T.audio_zvuk,"",900);
  }else{
    sndMuted=true;
    if(masterGain)masterGain.gain.value=0;
  }
  syncMusic();
  syncSndBtn();
  setTimeout(syncSndBtn,350);
};
document.querySelectorAll(".musicBtn").forEach(function(b){ b.onclick=function(){
  musicOn=!(musicOn&&!sndMuted);
  if(musicOn&&sndMuted){ sndMuted=false; if(masterGain)masterGain.gain.value=1.12; syncSndBtn(); }
  syncMusic();
}; });
document.getElementById("pauseTimeBtn").onclick=function(){ toggleTimePause(); };
function toggleTimePause(){ if(!G)return; G.timePaused=!G.timePaused; document.getElementById("pauseTimeBtn").textContent=G.timePaused?T.input_cas_2:T.input_cas_3; showMsg(G.timePaused?T.input_cas_4:T.input_cas_5,"",900); }
/* pod tlačidlami pauzy: čo je úlohou misie a koľko z nej je hotové */
function pauseBrief(){
  var mi=G.mission;
  document.getElementById("pauseBrief").innerHTML="<h3>"+mi.icon+" "+mi.name+"</h3><p>"
    +(mi.duel?DIFFS[G.duelDiffIdx].name+": "+DIFFS[G.duelDiffIdx].desc+".":mi.desc)+"</p><b>"+mi.obj(G)+"</b>";
}
function togglePause(on){ if(!G)return; if(on)pauseBrief(); G.paused=on; resetMouseLast(); document.getElementById("pauseOverlay").classList.toggle("hidden",!on); if(on&&document.pointerLockElement)document.exitPointerLock(); }
/* dotyk */
document.getElementById("fireBtn").addEventListener("touchstart",function(e){e.preventDefault(); if(G)G.firing=true;},{passive:false});
document.getElementById("fireBtn").addEventListener("touchend",function(){ if(G)G.firing=false; });
document.getElementById("fireBtn").addEventListener("touchcancel",function(){ if(G)G.firing=false; });
/* PAĽ 2 = skupina 2, ALPHA = všetky zbrane naraz — podržanie funguje ako spúšť (opakovačky sypú ďalej) */
function bindFireHold(id,prop){
  var el=document.getElementById(id);
  el.addEventListener("touchstart",function(e){e.preventDefault(); if(G)G[prop]=true; el.classList.add("held");},{passive:false});
  function off(){ if(G)G[prop]=false; el.classList.remove("held"); }
  el.addEventListener("touchend",off); el.addEventListener("touchcancel",off);
  el.addEventListener("mousedown",function(){ if(G)G[prop]=true; el.classList.add("held"); });
  addEventListener("mouseup",function(){ if(el.classList.contains("held"))off(); }) /* nie pri pustení myši nad hrou, tam pravé drží ďalej */;
}
bindFireHold("fire2Btn","firing2");
bindFireHold("alphaBtn","alphaFire");
/* veža: podržanie = plynulé otáčanie (smer sa aplikuje v hlavnej slučke cez G.torsoTouch) */
function bindTorsoHold(id,dir){
  var el=document.getElementById(id), myId=null, lastTap=0;
  el.addEventListener("touchstart",function(e){ e.preventDefault();
    /* dvojité ťuknutie ◀/▶ = vycentrovať torzo na nohy, ako QQ/EE */
    var nowTap=performance.now();
    if(G&&nowTap-lastTap<380){ lastTap=0; G.torsoTouch=0;
      if(G.power!=="off"&&G.torsoJam==null&&Math.abs(G.torso)>0.01){
        G.centerTorso=true; G.centerLegsAmt=0; showMsg(T.input_stred,"",700); sndClick(); }
      return; }
    lastTap=nowTap;
    myId=e.changedTouches[0].identifier; if(G){G.centerTorso=false; G.centerLegsAmt=0; G.torsoTouch=dir;} el.classList.add("held"); },{passive:false});
  function release(e){ for(var i=0;i<e.changedTouches.length;i++) if(e.changedTouches[i].identifier===myId){ myId=null; if(G&&G.torsoTouch===dir)G.torsoTouch=0; el.classList.remove("held"); } }
  el.addEventListener("touchend",release); el.addEventListener("touchcancel",release);
  el.addEventListener("mousedown",function(){ if(G)G.torsoTouch=dir; el.classList.add("held"); });
  addEventListener("mouseup",function(){ if(G&&G.torsoTouch===dir)G.torsoTouch=0; el.classList.remove("held"); });
}
bindTorsoHold("torsoL",1); bindTorsoHold("torsoR",-1);
/* sklon zbraní: podržanie ▲ / ▼ = plynulé mierenie hore/dole (aplikuje sa v slučke cez G.pitchTouch) */
function bindPitchHold(id,dir){
  var el=document.getElementById(id), myId=null;
  el.addEventListener("touchstart",function(e){ e.preventDefault(); myId=e.changedTouches[0].identifier; if(G)G.pitchTouch=dir; el.classList.add("held"); },{passive:false});
  function release(e){ for(var i=0;i<e.changedTouches.length;i++) if(e.changedTouches[i].identifier===myId){ myId=null; if(G&&G.pitchTouch===dir)G.pitchTouch=0; el.classList.remove("held"); } }
  el.addEventListener("touchend",release); el.addEventListener("touchcancel",release);
  el.addEventListener("mousedown",function(){ if(G)G.pitchTouch=dir; el.classList.add("held"); });
  addEventListener("mouseup",function(){ if(G&&G.pitchTouch===dir)G.pitchTouch=0; el.classList.remove("held"); });
}
bindPitchHold("pitchUp",1); bindPitchHold("pitchDn",-1);
/* ťahanie prstom po pravej polovici obrazovky (mimo tlačidiel) = jemné mierenie vežou aj sklonom */
(function(){
  var aimId=null,lx=0,ly=0;
  document.addEventListener("touchstart",function(e){
    if(!G||aimId!==null)return;
    for(var i=0;i<e.changedTouches.length;i++){ var t=e.changedTouches[i];
      if(t.target===canvas&&t.clientX>innerWidth*.38){ aimId=t.identifier; lx=t.clientX; ly=t.clientY; } }
  },{passive:true});
  document.addEventListener("touchmove",function(e){
    if(aimId===null||!G)return;
    for(var i=0;i<e.changedTouches.length;i++){ var t=e.changedTouches[i]; if(t.identifier!==aimId)continue;
      var aimK=.005/zoomCur; /* v zoome ťahanie mieri jemnejšie, ako myš */
      if(G.power==="off"){ /* vypnutý: ťahanie otáča kamerou okolo mecha, nie vežou */
        G.camOrbit+=(t.clientX-lx)*aimK;
        G.camOrbitPitch=clamp(G.camOrbitPitch-(t.clientY-ly)*aimK,-0.9,0.9);
      }else if(jamFreeLook()){ /* zaseknutý pás: ťahanie rozhliada kamerou, sklon zbraní ďalej zvisle */
        G.camOrbit+=(t.clientX-lx)*aimK;
        G.pitch=clamp(G.pitch-(t.clientY-ly)*aimK,PITCH_MIN,PITCH_MAX);
      }else{
        G.torso=clamp(G.torso-(t.clientX-lx)*aimK,-torsoLimit(),torsoLimit());
        G.pitch=clamp(G.pitch-(t.clientY-ly)*aimK,PITCH_MIN,PITCH_MAX);
      }
      lx=t.clientX; ly=t.clientY; }
  },{passive:true});
  function endAim(e){ for(var i=0;i<e.changedTouches.length;i++) if(e.changedTouches[i].identifier===aimId)aimId=null; }
  document.addEventListener("touchend",endAim); document.addEventListener("touchcancel",endAim);
})();
/* Tlačidlo ZBRAŇ je zrušené: od zavedenia skupín strieľajú PAĽ 1 / PAĽ 2 / ALPHA a výber
   jednej zbrane (G.selW) už nič herné nemení. Stav skupín
   a integrity zbraní na mobile ukazuje kompaktný panel #mobWeapPanel (buildWeapHUD). */
(function(){
  var stick=document.getElementById("stick"),knob=document.getElementById("stickKnob"),active=null,lastStickFwdTap=0;
  stick.addEventListener("touchstart",function(e){active=e.changedTouches[0].identifier;
    /* dvojité ťuknutie hornej polovice joysticku = WW: nohy pod torzo */
    var t=e.changedTouches[0], r=stick.getBoundingClientRect();
    if(t.clientY<r.top+r.height/2){
      var nowTap=performance.now();
      if(nowTap-lastStickFwdTap<380){ lastStickFwdTap=0; startCenterLegs(); }
      else lastStickFwdTap=nowTap;
    }else lastStickFwdTap=0;
  },{passive:true});
  addEventListener("touchmove",function(e){
    if(active===null||!G)return;
    for(var i=0;i<e.changedTouches.length;i++){ var t=e.changedTouches[i]; if(t.identifier!==active)continue;
      var r=stick.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
      var dx=clamp((t.clientX-cx)/44,-1,1), dy=clamp((t.clientY-cy)/44,-1,1);
      G.joy.x=dx; G.joy.y=dy;
      var kb=(stick.offsetWidth-knob.offsetWidth)/2, kt=Math.max(10,kb-3); // stred gombíka sa počíta z aktuálnej veľkosti sticku (v landscape je menší)
      knob.style.left=(kb+dx*kt)+"px"; knob.style.top=(kb+dy*kt)+"px"; }
  },{passive:true});
  addEventListener("touchend",function(e){ for(var i=0;i<e.changedTouches.length;i++)if(e.changedTouches[i].identifier===active){active=null; if(G){G.joy.x=0;G.joy.y=0;} var kb2=(stick.offsetWidth-knob.offsetWidth)/2; knob.style.left=kb2+"px"; knob.style.top=kb2+"px";} });
})();

function jamChance(cd){ return Math.min(.30, 1-Math.exp(-.18*Math.max(.05,cd||.5))); }
function jamDuration(cd){ return clamp(cd*2.2,.45,2.2); }
/* Hlásenia o zaseknutí hráča sa zlučujú: správa sa ukáže najviac raz za 4,5 s a pripočíta,
   koľko ďalších zaseknutí medzitým prebehlo potichu — guľomet už nespamuje obrazovku. */
function notifyPlayerJam(nm){
  var now=performance.now();
  if(now-(notifyPlayerJam._t||0)<4500){ notifyPlayerJam._n=(notifyPlayerJam._n||0)+1; return; }
  var extra=notifyPlayerJam._n||0; notifyPlayerJam._n=0; notifyPlayerJam._t=now;
  showMsg(T.input_zbran_zaseknuta,nm+(extra?" (+"+extra+")":""));
  tone(150,.13,"square",.055,85);
}

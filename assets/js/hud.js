/* ============================================================
   STEEL LEGION '89 — js/hud.js
   HUD: paper-doll diagramy, panel zbraní, počítadlo rakiet, cieľ misie, hlášky.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
function partColor(p){
  p=clamp(p,0,1);
  if(p<=0.005)return "#262b2f"; // zničené / mimo prevádzky
  var stops=[[0,[255,46,31]],[.28,[255,83,71]],[.5,[255,150,40]],[.72,[255,205,60]],[1,[93,217,74]]];
  for(var i=1;i<stops.length;i++){
    if(p<=stops[i][0]){
      var a=stops[i-1], b=stops[i], t=(p-a[0])/(b[0]-a[0]);
      var c=a[1].map(function(v,k){return Math.round(v+(b[1][k]-v)*t);});
      return "rgb("+c[0]+","+c[1]+","+c[2]+")";
    }
  }
  return "#5dd94a";
}
function dollSVG(mini,facing){ // facing = nepriateľ oproti tebe: popisky strán pod nohami sú zrkadlovo (P vľavo, Ľ vpravo)
  var s='stroke="#0a0e12" stroke-width="1.6" stroke-linejoin="round"';
  return '<svg class="mechDoll" viewBox="0 0 64 96" aria-hidden="true" focusable="false">'
  +'<rect data-p="head" x="26" y="2" width="12" height="10" rx="2" fill="#5dd94a" '+s+'/>'
  +'<rect x="28.5" y="6" width="7" height="2.4" fill="#0a0e12"/>'
  +'<polygon data-p="la" points="7,17 19,13 17,39 8,41" fill="#5dd94a" '+s+'/>'
  +'<polygon data-p="ra" points="57,17 45,13 47,39 56,41" fill="#5dd94a" '+s+'/>'
  +'<polygon data-p="ct" points="20,13 44,13 47,39 17,39" fill="#5dd94a" '+s+'/>'
  +'<rect x="27" y="20" width="10" height="7" fill="rgba(10,14,18,.45)"/>'
  +'<rect data-p="la" x="5" y="41" width="9" height="17" fill="#5dd94a" '+s+'/>'
  +'<rect data-p="ra" x="50" y="41" width="9" height="17" fill="#5dd94a" '+s+'/>'
  +'<rect data-p="wl" x="1.5" y="57" width="6" height="15" fill="#5dd94a" '+s+'/>'
  +'<rect data-p="wr" x="56.5" y="57" width="6" height="15" fill="#5dd94a" '+s+'/>'
  +'<rect data-p="waist" x="20" y="41" width="24" height="7" fill="#5dd94a" '+s+'/>'
  +'<polygon data-p="ct" points="18,50 46,50 44,57 20,57" fill="#5dd94a" '+s+'/>'
  +'<polygon data-p="ll" points="20,57 30,57 29,79 21,79" fill="#5dd94a" '+s+'/>'
  +'<polygon data-p="rl" points="34,57 44,57 43,79 35,79" fill="#5dd94a" '+s+'/>'
  +'<path d="M20.5 68 H29.5 M34.5 68 H43.5" stroke="rgba(10,14,18,.55)" stroke-width="1.6"/>'
  +'<rect data-p="ll" x="17" y="80" width="15" height="5" fill="#5dd94a" '+s+'/>'
  +'<rect data-p="rl" x="32" y="80" width="15" height="5" fill="#5dd94a" '+s+'/>'
  +(mini?'':'<text x="24" y="94" text-anchor="middle" font-size="8" fill="#9db0bd" font-family="Courier New,monospace">'+(facing?T.slot_right:T.slot_left)+'</text><text x="40" y="94" text-anchor="middle" font-size="8" fill="#9db0bd" font-family="Courier New,monospace">'+(facing?T.slot_left:T.slot_right)+'</text>')
  +'</svg>';
}
function dollRefs(box){
  if(!box)return null;
  var refs={};
  box.querySelectorAll("[data-p]").forEach(function(el){
    var k=el.getAttribute("data-p");
    (refs[k]=refs[k]||[]).push(el);
  });
  return refs;
}
function paintDoll(refs,parts){
  if(!refs||!parts)return;
  for(var k in refs){
    var col=partColor(parts[k]==null?1:parts[k]);
    refs[k].forEach(function(el){ if(el._fc!==col){ el._fc=col; el.setAttribute("fill",col); } });
  }
}
var ownDollRefs=[], tgtDollRefs=null, targetDollRefs=null;
function initDolls(){
  var armor=document.getElementById("armorDoll"), own=document.getElementById("mfdOwnDoll"), tgt=document.getElementById("mfdTgtDoll");
  if(armor&&!armor.innerHTML)armor.innerHTML=dollSVG(false);
  if(own&&!own.innerHTML)own.innerHTML=dollSVG(false);
  if(tgt&&!tgt.innerHTML)tgt.innerHTML=dollSVG(false,true); // cieľ stojí oproti tebe — strany zrkadlovo, ako ho vidíš
  var target=document.getElementById("targetDoll");
  if(!target.innerHTML)target.innerHTML=dollSVG(false,true);
  targetDollRefs=dollRefs(target);
  ownDollRefs=[dollRefs(armor),dollRefs(own)];
  tgtDollRefs=dollRefs(tgt);
}
/* Stav vlastných častí pre diagram: ramená a nohy ukazujú horší z panciera časti
   a toho, čo časť robí — integritu zbraní na danej strane (párne sloty strieľajú
   z pravej strany, nepárne z ľavej, ako pri paľbe) a trvalé opotrebenie nôh.
   Hlava zdieľa stav trupu (zásahy do hráča sa nerozlišujú na hlavu), pás je
   zelený, kým sa aktuátor nezasekne — vtedy svieti červený. */
function ownDollParts(){
  var sideInt={la:null,ra:null};
  G.loadout.forEach(function(w,i){
    if(!w)return;
    var side=slotSide(i);
    sideInt[side]=sideInt[side]==null?G.wInt[i]:Math.min(sideInt[side],G.wInt[i]);
  });
  function arm(side){ return Math.min(G.parts[side],sideInt[side]==null?1:sideInt[side]/100); }
  function barrel(side){ return sideInt[side]==null?G.parts[side]:sideInt[side]/100; }
  var legCap=1-(G.legWear||0);
  return {head:G.parts.ct,ct:G.parts.ct,la:arm("la"),ra:arm("ra"),wl:barrel("la"),wr:barrel("ra"),
    waist:G.torsoJam!=null?.08:.92,ll:Math.min(G.parts.ll,legCap),rl:Math.min(G.parts.rl,legCap)};
}
/* Stav častí nepriateľa pre diagram: zbrane má podľa pilota, ramená
   ukazujú horší z panciera ruky a integrity zbraní na tej strane.
   Diagram je kreslený z tvojho pohľadu na nepriateľa oproti tebe,
   preto sú strany v ňom zrkadlovo: ľavá strana diagramu (kľúče
   la/wl/ll) nesie nepriateľovu pravú stranu, pravá jeho ľavú. Zásah
   do ruky/nohy na ľavej strane obrazovky tak červená vľavo na
   paneli cieľa. */
function enemyDollParts(e){
  var p=e.parts||{head:1,ct:1,la:1,ra:1,ll:1,rl:1};
  /* integrita zbraní podľa strany — duel protivník ich má na oboch
     stranách viac (ruky aj plecia), diagram ukazuje horšiu z nich */
  var sideInt={la:null,ra:null};
  (e.weapons||[]).forEach(function(w){
    if(sideInt[w.side]==null||w.int<sideInt[w.side])sideInt[w.side]=w.int;
  });
  var wl=sideInt.ra==null?1:sideInt.ra/100; /* vľavo v diagrame = jeho pravá strana */
  var wr=sideInt.la==null?1:sideInt.la/100;
  var legCap=1-(e.legWear||0);
  return {head:p.head,ct:p.ct,la:Math.min(p.ra,wl),ra:Math.min(p.la,wr),wl:wl,wr:wr,
    waist:e.torsoJam?.08:.92,ll:Math.min(p.rl,legCap),rl:Math.min(p.ll,legCap)};
}
/* Riadky častí sú rovnaké pre vlastného mecha (id s predponou "ar") aj
   pre cieľ nad ním ("tg"). */
function statRowsHTML(pre){
  return [[T.part_torso,"ct"],[T.hud_l_ruka,"la"],[T.hud_p_ruka,"ra"],[T.hud_l_noha,"ll"],[T.hud_p_noha,"rl"],[T.playerview_svetla,"lamp"]].map(function(r){
    return "<div class='arow'><span class='nm'>"+r[0]+"</span><span class='bar'><i id='"+pre+"_"+r[1]+"' style='width:100%'></i></span><span class='pct' id='"+pre+"p_"+r[1]+"'>100%</span></div>";}).join("");
}
function lampStats(refs){
  var all=refs&&refs.lamps?refs.lamps.length:0;
  return {all:all,alive:all?lampAliveCount(refs):0,hp:all?lampHpFrac(refs):0};
}
function paintStatRows(pre,parts,lamps){
  function row(key,frac,txt,col){
    var bar=document.getElementById(pre+"_"+key), pct=document.getElementById(pre+"p_"+key);
    if(!bar||!pct)return;
    bar.style.width=Math.round(frac*100)+"%"; bar.style.background=col;
    if(pct.textContent!==txt)pct.textContent=txt;
    pct.style.color=frac>0?col:"#ff5347"; /* zničená časť má v diagrame čiernu, číslo musí byť vidno */
  }
  ["ct","la","ra","ll","rl"].forEach(function(k){ row(k,parts[k],Math.round(parts[k]*100)+"%",partColor(parts[k])); });
  /* reflektory: pruh = zdravie lámp, údaj = živé/celkom */
  row("lamp",lamps.hp,lamps.alive+"/"+lamps.all,!lamps.alive?"#ff5347":lamps.hp<.6?"#ffb000":"#ffe9a0");
}
function buildArmorHUD(){
  initDolls();
  document.getElementById("armorRows").innerHTML=statRowsHTML("ar");
  document.getElementById("targetRows").innerHTML=statRowsHTML("tg");
}
/* CIEĽ = mech, na ktorého si naposledy zamieril; drží sa, kým nezamieriš
   na iného. Kým si nezamieril na nikoho, je to najbližší kontakt.
   G.targetView je to, čo o ňom vieš: bez kontaktu senzora ostáva
   posledný známy stav (live: false). Spoločné pre panel cieľa aj
   pravý displej v kokpite. */
function pickTarget(){
  var yaw=G.heading-G.torso, near=null, nd=1e9, aimed=null, bestOff=1e9;
  var seen=G.enemies.filter(sensorContact);
  seen.forEach(function(en){
    var dx=en.x-G.px, dz=en.z-G.pz, d=Math.max(1,Math.hypot(dx,dz)), a=Math.atan2(dx,dz)-yaw;
    var off=Math.abs(Math.atan2(Math.sin(a),Math.cos(a)));
    if(d<nd){ nd=d; near=en; }
    if(off<.03+2.5/d&&off<bestOff){ bestOff=off; aimed=en; }
  });
  if(aimed)G.targetAimed=true;
  if(aimed||!G.targetAimed)G.target=aimed||near;
  var e=G.target, v=G.targetView;
  if(!e){ G.targetView=null; return; }
  if(seen.indexOf(e)>=0||(e.dead&&v&&v.e===e&&!v.dead))
    G.targetView={ e:e, live:!e.dead, dead:e.dead, name:e.name, pilot:e.pilot?pilotName(e.pilot.name):"", star:!!e.pilotMatch,
      hp:e.dead?0:clamp(e.hp/e.maxHp,0,1), dist:e.dead?"":Math.round(Math.hypot(e.x-G.px,e.z-G.pz))+" m",
      parts:Object.assign({},e.parts), doll:enemyDollParts(e), lamps:e.dead?v.lamps:lampStats(e.refs),
      weapons:targetWeapons(e), state:e.dead?T.hud_ciel_zniceny:targetState(e) };
  else if(v&&v.live){ v.live=false; v.dist=""; v.state=T.hud_ciel_bez_kontaktu; }
}
/* Zbrane cieľa po riadkoch tak, ako visia: plecia hore, ruky (boky
   trupu) pod nimi; vľavo jeho pravá strana, ako v diagrame. Kde nič
   nevisí, ostáva miesto prázdne. */
function targetWeapons(e){
  var names={laser:T.sim_las,ppc:"PPC",ac10:"AC",lrm:"LRM",srm:"SRM",mg:"MG"};
  return [true,false].map(function(high){
    return ["ra","la"].map(function(side){
      var w=e.weapons.filter(function(w){ return w.side===side&&(w.mount.indexOf("shoulder")===0)===high; })[0];
      return w?[names[w.key],w.int>0?Math.ceil(w.int)+"%":"✕",
        w.int<40?"#ff7a5c":w.int<70?"#ffb000":undefined]:["",""];
    });
  }).filter(function(r){ return r[0][0]||r[1][0]; });
}
function targetState(e){
  return e.overheated?T.sim_offline_teplo:e.fallen?T.input_padnuty:e.torsoJam?T.input_pas
    :isRearArc(e.x,e.z,e.heading+(e.torsoAng||0),G.px,G.pz)?T.combat_chrbat+fmtMult(e.rear||1.4)
    :(e.heat||0)>=70?T.input_teplo+Math.round(e.heat)+T.percent:"OK";
}
/* panel cieľa nad stavom vlastného mecha, v rovnakej podobe; zbrane
   a stav má v kokpite pravý displej, tu sú len v pohľade zvonka */
var tgtPanelT=0;
function updateTargetPanel(dt){
  tgtPanelT-=dt; if(tgtPanelT>0)return; tgtPanelT=.12;
  pickTarget();
  var v=G.targetView, box=document.getElementById("targetPanel");
  box.hidden=!v;
  document.getElementById("game").classList.toggle("has-target",!!v);
  if(!v)return;
  function txt(el,s){ if(el.textContent!==s)el.textContent=s; }
  box.classList.toggle("lost",!v.live);
  txt(box.querySelector("h4"),v.name+" · "+Math.ceil(v.hp*100)+T.percent);
  txt(document.getElementById("targetInfo"),(v.star?"★ ":"")+[v.pilot,v.live?v.dist:v.state].filter(Boolean).join(" · "));
  paintStatRows("tg",v.parts,v.lamps);
  paintDoll(targetDollRefs,v.doll);
  var html=[].concat.apply([],v.weapons).filter(function(w){ return w[0]; }).concat(!v.live||v.state==="OK"?[]:[["",v.state,"#ffb000"]]).map(function(w){
    return "<span"+(w[2]?" style='color:"+w[2]+"'":"")+">"+(w[0]+" "+w[1]).trim()+"</span>";}).join("");
  var we=document.getElementById("targetWeaps");
  if(we._h!==html){ we._h=html; we.innerHTML=html; }
}
var WSHORT={get laser(){return T.wshort_laser},ppc:"PPC",ac10:"AC/10",lrm:"LRM-10",srm:"SRM-4",get mg(){return T.wshort_mg}};
/* Tvar hlavne v diagrame podľa zbrane na ruke danej strany: laser krátky a úzky,
   AC dlhý, raketový pod široký a krátky — diagram neklame o tom, čo kde visí. */
function shapeDollBarrel(refs,key,left){
  if(!refs)return;
  var spec={laser:[5,9],ppc:[8,13],ac10:[5,17],mg:[7,11],lrm:[9,10],srm:[9,9]}[key]||[0,0]; // prázdny mount = žiadna hlaveň v diagrame
  var cx=left?4.5:59.5;
  (refs[left?"wl":"wr"]||[]).forEach(function(el){
    el.setAttribute("x",(cx-spec[0]/2).toFixed(1)); el.setAttribute("width",spec[0]);
    el.setAttribute("y",57); el.setAttribute("height",spec[1]);
  });
}
function buildWeapHUD(){
  ownDollRefs.forEach(function(refs){ shapeDollBarrel(refs,G.loadout[0],true); shapeDollBarrel(refs,G.loadout[1],false); });
  shapeDollBarrel(tgtDollRefs,"ac10",true); shapeDollBarrel(tgtDollRefs,"laser",false); // cieľ oproti tebe: vľavo jeho AC/10, vpravo laser
  document.getElementById("weapRows").innerHTML=G.loadout.map(function(w,i){
    var wd=WEAPONS[w];
    if(!wd)return "<div class='wrow dead' id='wr_"+i+"'><span>"+slotKey(G.mech.mounts[i])+" · "+G.mech.mounts[i].label+"</span><span class='st' id='ws_"+i+T.hud_prazdny_span_class_cd_id_wc+i+"'>—</span></div>";
    return "<div class='wrow' id='wr_"+i+"'><span><span class='grp g"+((G.groups[i]||0)+1)+"'>"+T.hud_sk+((G.groups[i]||0)+1)+"</span>"+slotKey(G.mech.mounts[i])+" · "+slotSideLabel(i)+" "+wd.name+T.hud_mk+"I II III".split(" ")[G.upg[i]]+"</span><span class='st' id='ws_"+i+"'>OK</span><span class='cd' id='wc_"+i+"'>"+T.sim_ready+"</span></div>";
  }).join("");
  /* kompaktná mobilná verzia toho istého panela: skupina + integrita každej zbrane */
  document.getElementById("mobWeapRows").innerHTML=G.loadout.map(function(w,i){
    if(!w)return "<div class='wrow dead' id='mw_"+i+"'><span>"+slotSideLabel(i)+T.hud_prazdny_span_class_st_id_ms+i+"'>—</span><span class='cd' id='mc_"+i+"'>—</span></div>";
    return "<div class='wrow' id='mw_"+i+"'><span><span class='grp g"+((G.groups[i]||0)+1)+"'>"+T.hud_sk+((G.groups[i]||0)+1)+"</span>"+slotSideLabel(i)+" "+(WSHORT[w]||WEAPONS[w].name)+"</span><span class='st' id='ms_"+i+"'>OK</span><span class='cd' id='mc_"+i+"'>"+T.sim_ready+"</span></div>";
  }).join("");
  /* čipy zbraní na displeji vlastného mecha v kokpite: názov + integrita, farba podľa stavu */
  document.getElementById("mfdOwnWeaps").innerHTML=G.loadout.map(function(w,i){
    return "<span class='wchip' id='mchip_"+i+"'>"+(slotSideLabel(i)+" ")+(w?(WSHORT[w]||WEAPONS[w].name)+" 100%":T.hud_prazdny)+"</span>";
  }).join("");
  updateRocketAmmoHUD();
}
/* Počet zostávajúcich raketových sálv veľkým číslom v pravom hornom
   rohu, v paneli nad radarom — každý pod vlastný riadok, viditeľné
   vždy, aj na mobile a v kokpite. Mech bez rakiet panel nemá. */
function updateRocketAmmoHUD(){
  var el=document.getElementById("rocketAmmo");
  if(!el)return;
  if(!G||!G.loadout){ el.style.display="none"; return; }
  var parts=[];
  G.loadout.forEach(function(w,i){
    if(!isRocketKey(w))return;
    var n=(G.ammo&&G.ammo[i]!=null)?G.ammo[i]:0;
    /* zničený pod: salvy v ňom už nikto nespočíta — ∞ :) */
    var dead=G.wInt&&G.wInt[i]<=0;
    parts.push("<span class='rammo"+(dead?" dead":n<=0?" empty":n<=3?" low":"")+"'><span>🚀 "
      +slotSideLabel(i)+" "+(WSHORT[w]||w.toUpperCase())+"</span><span><b>"+(dead?"∞":n)+T.hud_salv);
  });
  if(!parts.length){ el.style.display="none"; el.innerHTML=""; el._html=""; return; }
  el.style.display="block";
  var html=parts.join("");
  if(el._html!==html){ el.innerHTML=html; el._html=html; }
}
function updateObjective(){
  if(!G)return;
  document.getElementById("objPill").innerHTML="<b>"+G.mission.name+"</b><br><span class='g'>"+G.mission.obj(G)+"</span>";
  document.getElementById("scorePill").innerHTML=T.hud_body+(G.score||0)+T.hud_mechy+G.kills+T.hud_budovy+G.bldDestroyed+T.hud_stromy+G.treesDestroyed+"</b>";
}
function showMsg(t,sub,ms){
  var el=document.getElementById("msgCenter"); el.innerHTML=t+(sub?"<small>"+sub+"</small>":"");
  el.style.opacity=1; clearTimeout(showMsg._t); showMsg._t=setTimeout(function(){el.style.opacity=0;},ms||3400);
}


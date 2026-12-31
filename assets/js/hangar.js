/* ============================================================
   STEEL LEGION '89 — js/hangar.js
   Hangár: výber mecha, výzbroj, misie, DUEL konfigurácia, čas štartu.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
function renderDriver(){
  var el=document.getElementById("driverPanel"); if(!el)return;
  var r=driverRank(DRIVER.points);
  var pct=r.nextAt?Math.max(0,Math.min(100,(DRIVER.points-r.from)/(r.nextAt-r.from)*100)):100;
  el.innerHTML="<div class='drow'>"
    +"<div class='rank'><small>"+T.input_pilot+DRIVER.name+T.hangar_hodnost+r.name+"</div>"
    +"<div class='dstat'><b>"+DRIVER.points+T.hangar_bodov_2
    +"<div class='dstat'><b>"+DRIVER.credits+T.hangar_kreditov
    +"<div class='dstat'><b>"+DRIVER.kills+T.hangar_znicenych
    +"<div class='dstat'><b>"+DRIVER.wins+" / "+DRIVER.missions+T.hangar_misii
    +"<div class='dstat'><b>"+DRIVER.best+T.hangar_rekord
    +"<div class='dbar'><div class='lbl'>"+(r.next?T.hangar_dalsia_hodnost+r.next+T.hangar_od+r.nextAt+T.hangar_bodov:T.hangar_najvyssia_hodnost)+"</div>"
    +"<div class='track'><i style='width:"+pct+"%'></i></div></div>"
    +(DRIVER.missions?"<button type='button' class='newpilot' id='newPilot'>"+T.hangar_novy_profil+"</button>":"")+"</div>";
  var np=document.getElementById("newPilot");
  if(np)np.onclick=function(){ /* prvý klik sa spýta, druhý maže */
    if(np.classList.contains("sure")){ resetProfile(); return; }
    np.classList.add("sure"); np.textContent=T.hangar_naozaj_zmazat;
    setTimeout(function(){ np.classList.remove("sure"); np.textContent=T.hangar_novy_profil; },3000);
  };
  document.getElementById("credits").textContent=money(DRIVER.credits);
  document.getElementById("systemState").textContent=TEST_BUILD?T.system_online:T.system_beta;
  document.getElementById("pilotName").textContent=DRIVER.name;
  var dp=document.getElementById("driverPoints");
  if(dp)dp.textContent=DRIVER.points;
}

/* ---------- ROZBAĽOVACIE PANELY POD PROFILOM ----------
   Lišta so zhrnutím; body() skladá obsah, len keď je panel otvorený. */
var openPanels={};
function foldPanel(id,title,sum,body){
  var el=document.getElementById(id), open=!!openPanels[id];
  if(!el)return;
  el.innerHTML="<button type='button' class='ps-toggle' aria-expanded='"+open+"'>"+title
    +"<span class='ps-sum'>"+sum+"</span>"
    +"<span class='ps-arrow'>"+(open?T.input_zbalit:T.input_rozbalit)+"</span></button>"+(open?body():"");
  el.firstChild.onclick=function(){
    openPanels[id]=!open;
    foldPanel(id,title,sum,body);
    el.firstChild.focus({preventScroll:true});
  };
}
/* História misií: čo, kedy, na čom a ako to dopadlo (DRIVER.log). */
function renderMissionLog(){
  function named(list,id){ return list.filter(function(x){return x.id===id;})[0]; }
  function title(r){
    var mi=named(MISSIONS,r.m), d=r.diff!=null&&DIFFS[r.diff];
    return (mi?mi.name:r.m)+(d?" · "+d.name:"");
  }
  function when(r){
    return new Date(r.t).toLocaleString(SL_LANG==="sk"?"sk-SK":"en-GB",
      {day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});
  }
  function result(r){ return r.r==="left"?T.log_odchod:endTitle(r.r==="won",r.why,r.m); }
  var log=DRIVER.log, last=log[0];
  foldPanel("missionLogPanel",T.log_nadpis,
    last?T.log_posledna+title(last)+"</b> · "+result(last)+" · "+when(last):T.log_prazdna,
    function(){
      if(!last)return "<div class='ps-note'>"+T.log_prazdna+"</div>";
      return "<div class='ps-rows ps-log'>"+log.map(function(r){
        var mech=named(MECHS,r.mech);
        return "<div class='ps-row'><div class='ps-id'><b>"+title(r)+"</b><span>"+when(r)+(mech?" · "+mech.name:"")+"</span></div>"
          +"<div class='ps-end "+r.r+"'>"+result(r)+"</div>"
          +"<div class='ps-nums'><span><b>"+String(r.score).replace("-","−")+T.log_body
          +"<span><b>"+signedMoney(r.pay)+T.log_zarobok
          +"<span><b>"+r.kills+T.log_mechy
          +"<span><b>"+r.houses+T.log_budovy
          +"<span><b>"+fmtPilotTime(r.sec)+T.log_cas+"</div></div>";
      }).join("")+"</div>";
    });
}

/* Na vylepšenie hráč nemá peniaze alebo by ho mech neuniesol: tlačidlo na chvíľu sčervenie
   a zabzučí. V testovacej verzii je vylepšenie zadarmo. */
function denyUpgrade(b,why){
  sndDenied();
  if(b.classList.contains("denied"))return;
  var was=b.innerHTML;
  b.style.width=b.offsetWidth+"px"; /* dlhší text nesmie rozhýbať panel */
  b.classList.add("denied"); b.textContent=why||T.hangar_bez_penazi;
  setTimeout(function(){ b.classList.remove("denied"); b.style.width=""; b.innerHTML=was; },1600);
}

/* ---------- STAV HANGÁRA ---------- */
var selMech=2, selMission=0, hangarMsg=null;
var duelMap="patrol", duelMech=-1, duelDiff=1; /* DUEL 1:1: mapa, protivník (-1 = náhodný), obtiažnosť */
/* Osadenie si pamätá každý mech zvlášť (ako v deme): prepnutie mecha
   v hangári ti nerozhádže zbrane, skupiny ani upgrady ostatných.
   mk = level každej zbrane, ktorá na danom mounte kedy bola: vymenená zbraň
   ide do skladu aj s vylepšením. upgrades = level tých práve osadených. */
var hangarLoadouts={};
function hangarState(mech){
  if(!hangarLoadouts[mech.id]){
    var lo=defaultLoadout(mech);
    hangarLoadouts[mech.id]={gear:{},loadout:lo,upgrades:lo.map(function(){return 0;}),mk:lo.map(function(){return {};}),
      groups:lo.map(function(k){return (k==="lrm"||k==="srm")?1:0;})}; // predvolene priame zbrane SK1, rakety SK2
  }
  return hangarLoadouts[mech.id];
}
var _hs0=hangarState(MECHS[selMech]);
var loadout=_hs0.loadout, upgrades=_hs0.upgrades, groups=_hs0.groups; // groups: palebná skupina mountu (0 = SK1, 1 = SK2)
function pickMech(i){ selMech=i; var hs=hangarState(MECHS[i]); loadout=hs.loadout; upgrades=hs.upgrades; groups=hs.groups; }
var startHour=9.5, startCam=0; // 0 = za mechom, 1 = zhora, 2 = v kokpite (vyberá sa v hangári, v hre prepína C; pamätá si ho setStartCam)

/* Silueta na karte: všetky mechy sú rovnako vysoké (ART_H px), líšia sa
   len proporciami. Skutočnú veľkosť ukáže až bojisko. */
var ART_H=88;
function mechArt(m){
 var b=m.build||{}, th=38*(b.torsoH||1), s=(ART_H-7)/(th+26*(b.legLen||1));
 var h=Math.round(th*s), w=Math.round(34*s*(b.torsoW||1)), lh=ART_H-7-h;
 var stance=Math.round(w*.28*(b.stance||1)), legW=Math.max(6,Math.round(11*(b.legThick||1)));
 var arms=b.arms===false?"":'<div class="arm" style="left:-13px;width:10px;height:'+Math.round(h*.8*(b.armLen||1))+'px"></div>'
   +'<div class="arm" style="right:-13px;width:10px;height:'+Math.round(h*.8*(b.armLen||1))+'px"></div>';
 /* svietiace body na siluete = kde má mech reflektory (každý inak) */
 var goN=m.lights&&m.lights.go!=null?m.lights.go:2, aimN=m.lights&&m.lights.aim!=null?m.lights.aim:2, lampDots="";
 for(var gi=0;gi<goN;gi++){ var gt=goN===1?0:gi/(goN-1)*2-1;
   lampDots+='<div class="lampdot" style="left:'+Math.round(50+gt*30)+'%;top:46%"></div>'; }
 for(var ai=0;ai<aimN;ai++){ var at=aimN===1?0:ai===0?-1:1;
   lampDots+='<div class="lampdot" style="left:'+Math.round(50+at*36)+'%;top:'+(aimN===1?2:14)+'%"></div>'; }
 if(m.lights&&m.lights.track) lampDots+='<div class="lampdot" style="left:8%;top:6%"></div>';
 return '<div class="m" style="width:'+(w+22)+'px">'
 +'<div class="head" style="width:'+(b.head==="sensor"?8:b.head==="command"?14:10)+'px;height:7px"></div>'
 +'<div class="torso" style="width:'+w+'px;height:'+h+'px">'+arms+lampDots+'</div>'
 +'<div class="legs" style="width:'+w+'px;margin:0 auto;padding:0 '+stance+'px;box-sizing:border-box;display:flex;justify-content:space-between">'
 +'<div class="leg" style="width:'+legW+'px;height:'+lh+'px"></div><div class="leg" style="width:'+legW+'px;height:'+lh+'px"></div></div></div>';
}
function renderHangar(){
 /* Prestavba hangára (innerHTML="") na chvíľu scvrkne stránku a
    prehliadač pri tom stratí pozíciu scrollu — okno vyskočí hore.
    Preto si pozíciu pamätáme a po prestavbe ju vrátime. */
 var _sy=window.scrollY||0;
 renderDriver();
 renderMissionLog();
 renderPilotStats();
 var g=document.getElementById("mechGrid"); g.innerHTML="";
 MECHS.forEach(function(m,i){
   var on=hangarState(m).gear, _sm=loadoutSpeedMul(hangarState(m).loadout,m,null,gearWeight(m)), _sp=Math.round((_sm-1)*100);
   var locked=!mechUnlocked(m);
   var b=document.createElement("button"); b.className="card"+(i===selMech?" sel":"")+(locked?" locked":"");
   if(locked){
     /* špeciálne pole: stuha a za ňou len obrys mecha */
     b.setAttribute("aria-label",T.hangar_zamknuty_specialny_mech);
     b.innerHTML=T.hangar_special
      +"<div class='mech-art'>"+mechArt(m)+"</div>"
      +T.hangar_cierna_skrinka+(DRIVER.won.blackbox?"✓":"✕")
      +"<br>"+T.data_carnage+" "+(DRIVER.won.carnage?"✓":"✕")+"</div>";
   }else{
     b.innerHTML="<h3>"+m.name+" <span style='color:var(--muted);font-size:12px'>"+m.desig+"</span></h3><div class='cls'>"+m.cls+" · "+m.tons+" t</div>"
      +"<div class='mech-art'>"+mechArt(m)+"</div><p>"+m.desc+"</p>"
      +stat(T.armor,geared(on,"plates",m.armor)/520*100,Math.round(geared(on,"plates",m.armor)),"")
      +stat(T.hangar_rychlost,m.speed*_sm/43*100,Math.round(m.speed*_sm)+(_sp?" ("+(_sp>0?"+":"")+_sp+"%)":""),"amber")
      +stat(T.hangar_chladenie,geared(on,"cooler",m.heat)/20*100,String(Math.round(geared(on,"cooler",m.heat)*10)/10).replace(".",T.decimal),"cyan")
      +stat(T.hangar_mounty,m.slots/4*100,m.slots,"")
      +stat(T.hangar_nosnost,m.limits.weight/40*100,m.limits.weight+" t","")
      +stat(T.energy,m.limits.energy/40*100,m.limits.energy,"cyan")
      +stat(T.hangar_veza,m.twist/170*100,"±"+m.twist+"°","amber")
      +stat(T.hangar_senzor,geared(on,"radar",m.sensor)/200*100,geared(on,"radar",m.sensor)+" m","cyan")
      +(m.profile?"<p class='profile'>"+m.profile+"</p>":"");
   }
   b.onclick=function(){
     if(!mechUnlocked(MECHS[i])){ hangarMsg=T.hangar_specialny_mech_spln_obe_specialne_misie; renderHangar(); return; }
     pickMech(i); hangarMsg=null; renderHangar();
   };
   g.appendChild(b);
 });
 function stat(nm,pct,val,cls){return "<div class='stat'><span class='nm'>"+nm+"</span><span class='bar "+cls+"'><i style='width:"+Math.min(100,pct)+"%'></i></span><span class='val'>"+val+"</span></div>";}

 var lo=document.getElementById("loadout"); lo.innerHTML="";
 var mech=MECHS[selMech], st=hangarState(mech), MK=["","II","III"];
 /* cena pod nápisom tlačidla; v testovacej verzii sa neplatí */
 function price(sign,k,lvl){ return k&&!TEST_BUILD?"<small>"+sign+money(MK_PRICE[k][lvl])+"</small>":""; }
 /* Presne toľko pozícií, koľko má mech mountov — Wolverine ukazuje 3,
    žiadny štvrtý prázdny slot, do ktorého sa nič nedá dať. */
 for(var s=0;s<mech.mounts.length;s++){
   (function(s){
     var mt=mech.mounts[s], w=loadout[s]?WEAPONS[loadout[s]]:null, up=upgrades[s];
     var row=document.createElement("div"); row.className="slot";
     /* zbraň, s ktorou by mech prekročil váhu mountu, svoju váhu alebo energiu, je v zozname sivá */
     function fits(k){ var trial=loadout.slice(); trial[s]=k; return k===loadout[s]||validateLoadout(mech,trial,gearWeight(mech)).ok; }
     var opts="<option value=''"+(!loadout[s]?" selected":"")+T.hangar_prazdny_mount
       +WKEYS.filter(function(k){return mountTakes(mt,k);}).map(function(k){var wk=WEAPONS[k], lvl=st.mk[s][k]||0;return "<option value='"+k+"'"+(k===loadout[s]?" selected":"")+(fits(k)?"":" disabled")+">"+wk.name+(lvl?T.hud_mk+MK[lvl]:"")+T.hangar_dmg+Math.round(wk.dmg*(1+lvl*.3))+(wk.count?" ×"+wk.count:"")+(rocketSalvosFor(mech.tons,k)!=null?" · "+rocketSalvosFor(mech.tons,k)+T.hangar_salv:"")+T.hangar_dosah+weaponRange(k,mt)+T.hangar_m_teplo+wk.heat+" · "+wk.weight+T.hangar_t_energia+wk.energy+"</option>";}).join("");
     row.innerHTML="<div class='lbl'>"+mt.label+"<small>"+(mt.only?T.hangar_len_rakety:"")+(mt.reach?T.hangar_dostrel+Math.round((mt.reach-1)*100)+T.percent+" · ":"")+T.hangar_mount_max+mt.maxWeight+T.hangar_t_klavesa+slotKey(mt)+"</small></div>"
       +"<div><select"+T.hangar_aria_label_zbran_na_mounte+mt.label+"'>"+opts+"</select>"
       +(w?"<div class='wstats'><span class='dmgstat'>"+T.hangar_dmg_2+" <b>"+Math.round(w.dmg*(1+up*.3))+(w.count?" ×"+w.count:"")+"</b></span><span>"+T.heat+" <b>"+w.heat+"</b></span><span>"+T.hangar_dosah_2+" <b>"+weaponRange(loadout[s],mt)+T.hangar_m_vaha+w.weight+" t</b></span>"+(rocketSalvosFor(mech.tons,loadout[s])!=null?"<span>"+T.hangar_salvy+" <b>"+rocketSalvosFor(mech.tons,loadout[s])+"</b></span>":"")+"<span>"+T.energy+" <b>"+w.energy+"</b></span></div>"
          :"<div class='wstats'><span>—</span></div>")+"</div>"
       +"<div class='slotbtns'><button class='grpbtn g"+((groups[s]||0)+1)+T.hangar_title_palebna_skupina_sk1_sk2_skupina+((groups[s]||0)+1)+"</button>"
       +"<button class='upg'>"+(up===0?T.hangar_upgrade_mk_ii:up===1?T.hangar_upgrade_mk_iii:T.hangar_mk_iii_max)+(up<2?price("−",loadout[s],up):"")+"</button>"
       +"<button class='dng'"+(up===0?" disabled":"")+">"+(up===0?T.hangar_mk_i_min:up===1?T.hangar_downgrade_mk_i:T.hangar_downgrade_mk_ii)+(up?price("+",loadout[s],up-1):"")+"</button></div>";
     row.querySelector("select").onchange=function(e){
       loadout[s]=e.target.value||null; upgrades[s]=st.mk[s][loadout[s]]||0; hangarMsg=null; renderHangar();
     };
     row.querySelector(".grpbtn").onclick=function(){ if(!loadout[s])return; groups[s]=groups[s]===0?1:0; renderHangar(); };
     row.querySelector(".upg").onclick=function(){ if(!loadout[s]||upgrades[s]>1)return; if(tradeMk(st,s,1)){sndBuy(); renderHangar();}else denyUpgrade(this); };
     row.querySelector(".dng").onclick=function(){ if(!loadout[s]||!upgrades[s])return; tradeMk(st,s,-1); renderHangar(); };
     lo.appendChild(row);
   })(s);
 }
 var lv=validateLoadout(mech,loadout,gearWeight(mech));
 var lim=document.createElement("div"); lim.className="limits";
 function lrow(nm,val,limit,unit,tickPct,tickTitle){
   return "<div class='lrow"+(val>limit?" over":"")+"'><span class='lnm'>"+nm+"</span>"
     +"<span class='lbar'"+(tickTitle?" title='"+tickTitle+"'":"")+"><i style='width:"+Math.min(100,val/limit*100)+"%'></i>"
     +(tickPct!=null?"<span class='tick' style='left:"+tickPct+"%'></span>":"")+"</span>"
     +"<span class='lval'>"+val+" / "+limit+unit+"</span></div>";
 }
 /* odporúčaná váha = 75 % nosnosti: tam je rýchlosť neutrálna (±0 %),
    ľahší náklad zrýchľuje, ťažší spomaľuje (loadoutSpeedMul) */
 var recW=Math.round(mech.limits.weight*0.75*100)/100;
 var recTxt=(""+recW).replace(".",T.decimal);
 var _lm=loadoutSpeedMul(loadout,mech,null,gearWeight(mech)), _lp=Math.round((_lm-1)*100);
 lim.innerHTML=lrow(T.hangar_vaha_zbrani,lv.weight,mech.limits.weight," t",75,T.hangar_odporucana_vaha+recTxt+T.hangar_t_rychlost_0)
   +lrow(T.energy,lv.energy,mech.limits.energy,"")
   +lrow(T.hangar_mounty,lv.count,mech.mounts.length,"")
   +"<div id='loadSpeed' class='"+(_lp>0?"fast":_lp<0?"slow":"")+T.hangar_naklad+lv.weight+" / "+mech.limits.weight+T.hangar_t_rychlost+(_lp>0?"+":"")+_lp+T.hangar_odporucana+recTxt+" t</div>"
   +"<div id='loadoutMsg' class='"+(hangarMsg?"":"ok")+"'>"
   +(hangarMsg||(lv.count===0?T.hangar_ziadna_zbran:"OK"))+"</div>";
 lo.appendChild(lim);
 var sc=document.getElementById("specialCount");
 if(sc)sc.textContent=T.hangar_specialne_misie+((DRIVER.won.blackbox?1:0)+(DRIVER.won.carnage?1:0))+" / 2"
;
 renderMarket();
 renderMissions();
 syncStartTimeCtl();
 renderDuelCfg();
 saveProfile();
 if((window.scrollY||0)!==_sy)window.scrollTo(0,_sy);
}
/* ---------- VÝBER MISIE ----------
   Karty svetov a pod nimi dlaždice s obrázkom. Podrobnosti ukáže okno
   (missionTip): po TIP_WAIT ms nad dlaždicou, pásik na jej spodku ukazuje,
   koľko chýba; kliknutie alebo ťuknutie misiu vyberie a okno otvorí hneď. */
var selWorld=null, TIP_WAIT=1500, TIP_NEXT=450; /* TIP_NEXT = keď už jedno okno svietilo */
var tip={el:document.getElementById("missionTip"), timer:0, seen:0};
function renderMissions(){
 var tabs=document.getElementById("worldTabs"), grid=document.getElementById("missionGrid");
 selWorld=selWorld||worldOf(MISSIONS[selMission]);
 hideTip();
 tabs.innerHTML=WORLDS.map(function(w){
   var all=MISSIONS.filter(function(mi){ return worldOf(mi)===w.id&&mi.id!=="free"; }); /* voľná jazda sa splniť nedá */
   return "<button type='button' class='worldtab"+(w.id===selWorld?" sel":"")+"' aria-pressed='"+(w.id===selWorld)+"' data-world='"+w.id+"'>"
     +w.name+"<small>★ "+all.filter(function(mi){ return DRIVER.won[mi.id]; }).length+" / "+all.length+"</small></button>";
 }).join("");
 tabs.querySelectorAll("button").forEach(function(b){ b.onclick=function(){ selWorld=b.getAttribute("data-world"); renderMissions(); }; });
 grid.innerHTML="";
 MISSIONS.forEach(function(mi,i){
   if(worldOf(mi)!==selWorld)return;
   var b=document.createElement("button"), pay=missionPay(mi);
   b.type="button"; b.className="mtile"+(i===selMission?" sel":"")+(mi.special?" special":"");
   b.innerHTML="<img src='assets/img/missions/"+mi.id+".webp"+MODEL_VER+"' alt='' width='480' height='270'>"
     +(mi.special?T.hangar_special:"")+(DRIVER.won[mi.id]?"<span class='mwon'>★</span>":"")
     +"<span class='mname'>"+mi.name+"</span><i class='hold'></i>";
   b.onclick=function(){
     selMission=i;
     grid.querySelectorAll(".mtile").forEach(function(o){ o.classList.toggle("sel",o===b); });
     syncStartTimeCtl(); renderDuelCfg(); syncLaunch(); saveProfile(); showTip(b,mi);
   };
   b.addEventListener("pointerenter",function(e){ if(e.pointerType==="mouse")holdTip(b,mi); });
   b.addEventListener("pointerleave",function(e){ if(e.pointerType==="mouse")hideTip(); });
   b.addEventListener("focus",function(){ if(b.matches(":focus-visible"))holdTip(b,mi); });
   b.addEventListener("blur",hideTip);
   grid.appendChild(b);
 });
 syncLaunch();
}
/* na tlačidle štartu je aj misia: vybraná môže byť v inom svete, než je otvorený */
function syncLaunch(){
 var b=document.getElementById("launchBtn");
 if(!b.disabled)b.innerHTML=T.launch_ready+"<small>"+MISSIONS[selMission].name+"</small>";
}
function holdTip(tile,mi){
 var wait=performance.now()-tip.seen<400?TIP_NEXT:TIP_WAIT;
 hideTip();
 tip.tile=tile;
 tile.querySelector(".hold").style.transitionDuration=wait+"ms";
 tile.classList.add("holding");
 tip.timer=setTimeout(function(){ showTip(tile,mi); },wait);
}
function hideTip(){
 clearTimeout(tip.timer);
 if(tip.tile){ tip.tile.classList.remove("holding"); tip.tile.querySelector(".hold").style.transitionDuration=""; }
 if(!tip.el.classList.contains("hidden"))tip.seen=performance.now();
 tip.el.classList.add("hidden"); tip.tile=null;
}
function showTip(tile,mi){
 hideTip();
 var map=mi.duel?MAPS[duelMap]:MAPS[mi.id], pay=missionPay(mi), rec=DRIVER.byMission[mi.id]||0;
 function row(name,val){ return "<div><span>"+name+"</span><b>"+val+"</b></div>"; }
 tip.el.innerHTML="<h3>"+mi.icon+" "+mi.name+"</h3><p>"+mi.desc+"</p><div class='tiprows'>"
   +row(T.tip_mapa,map.name+" · "+map.w+" × "+map.d+" m")
   +(mi.enemies?row(T.tip_nepriatelia,mi.enemies):"")
   +(mi.startHour!=null?row(T.tip_cas,fmtHour(mi.startHour)):"")
   +(pay?row(T.tip_odmena,money(pay)):"")
   +(rec?row(T.tip_rekord,rec+T.hangar_bodov):"")
   +(DRIVER.won[mi.id]?row(T.tip_stav,"★ "+T.tip_splnena):"")+"</div>";
 tip.tile=tile;
 tip.el.classList.remove("hidden");
 /* vedľa dlaždice, na úzkej obrazovke pod ňou; vždy celé v okne */
 var r=tile.getBoundingClientRect(), w=tip.el.offsetWidth, h=tip.el.offsetHeight, gap=10, vw=document.documentElement.clientWidth;
 var x=r.right+gap, y=r.top;
 if(x+w>vw-gap)x=r.left-gap-w;
 if(x<gap){ x=Math.max(gap,Math.min(r.left,vw-gap-w)); y=r.bottom+gap; if(y+h>innerHeight-gap&&r.top-gap-h>gap)y=r.top-gap-h; }
 else y=Math.max(gap,Math.min(y,innerHeight-gap-h));
 tip.el.style.left=x+scrollX+"px"; tip.el.style.top=y+scrollY+"px";
}
addEventListener("pointerdown",function(e){ if(tip.tile&&!(e.target.closest&&e.target.closest(".mtile")))hideTip(); });
addEventListener("keydown",function(e){ if(e.key==="Escape")hideTip(); });
/* DUEL 1:1 — voľba mapy, protivníka a obtiažnosti. Panel sa ukáže,
   keď je vybraná misia DUEL; voľby držia v premenných duelMap /
   duelMech / duelDiff a startGame ich použije. */
function renderDuelCfg(){
 var box=document.getElementById("duelCfg"); if(!box)return;
 var _sy=window.scrollY||0; /* panel sa prestavuje — scroll nech zostane */
 var mi=MISSIONS[selMission];
 if(!mi||mi.id!=="duel"){ box.classList.add("hidden"); box.innerHTML="";
   if((window.scrollY||0)!==_sy)window.scrollTo(0,_sy); return; }
 box.classList.remove("hidden");
 /* Špeciálny mech je vo výbere protivníka až keď ho hráč odomkne —
    dovtedy ho AI pilot nedostane ani v 1:1 (filter nižšie) */
 if(duelMech>=0&&!mechUnlocked(MECHS[duelMech]))duelMech=-1;
 var mapKeys=["patrol","city","defense","ambush","stealth","boss","protect","convoy","centipede","flags","dubai","derby","blackbox","carnage","free"];
 function opts(items,cur,attr){
   return items.map(function(it){
     return "<button type='button' class='duelopt"+(it.v===cur?" sel":"")+"' data-"+attr+"='"+it.v+"'>"+it.t+(it.s?"<small>"+it.s+"</small>":"")+"</button>";
   }).join("");
 }
 box.innerHTML="<h3>"+T.hangar_duel_1_1_nastavenie+"</h3>"
  +T.hangar_jeden_protivnik_ziadne_posily_rovnocenny_mech_s_plny
  +"<div class='duelrow'><span class='dlbl'>"+T.hangar_mapa_2+"</span><div class='duelopts'>"
  +opts(mapKeys.map(function(k){var m=MAPS[k];return{v:k,t:m.name,s:m.w+" × "+m.d+" m"};}),duelMap,"map")
  +"</div></div>"
  +T.hangar_protivnik
  +opts([{v:-1,t:T.hangar_nahodny,s:T.hangar_prekvapenie}].concat(MECHS.map(function(m,i){return{v:i,t:m.name,s:m.tons+" t · "+m.cls};}).filter(function(it){return mechUnlocked(MECHS[it.v]);})),duelMech,"mech")
  +"</div></div>"
  +T.hangar_obtiaznost
  +opts(DIFFS.map(function(d,i){return{v:i,t:d.name,s:money(d.pay)+" · +"+d.bonus+T.hangar_bodov};}),duelDiff,"diff")
  +"</div></div>"
  +"<div class='dnote2'><b>"+DIFFS[duelDiff].name+":</b> "+DIFFS[duelDiff].desc+".</div>";
 box.querySelectorAll("[data-map]").forEach(function(b){ b.onclick=function(){ duelMap=b.getAttribute("data-map"); renderDuelCfg(); }; });
 box.querySelectorAll("[data-mech]").forEach(function(b){ b.onclick=function(){ duelMech=parseInt(b.getAttribute("data-mech"),10); renderDuelCfg(); }; });
 box.querySelectorAll("[data-diff]").forEach(function(b){ b.onclick=function(){ duelDiff=parseInt(b.getAttribute("data-diff"),10); renderDuelCfg(); }; });
 if((window.scrollY||0)!==_sy)window.scrollTo(0,_sy);
}
var timeOut=document.getElementById("startTimeOut");
function fmtHour(h){var hh=Math.floor(h),mm=Math.floor((h-hh)*60);return (hh<10?"0":"")+hh+":"+(mm<10?"0":"")+mm;}
function phaseName(h){return h<5?T.phase_night:h<7?T.phase_dawn:h<17.5?T.phase_day:h<19.5?T.phase_dusk:T.phase_night;}
/* Špeciálne misie štartujú vždy v noci o 22:30 — posuvník sa pri ich
   výbere nastaví na 22:30 a zamkne; pri inej misii sa vráti tvoj čas. */
var prevStartHour=null;
function syncStartTimeCtl(){
 var slider=document.getElementById("startTime"), lock=document.getElementById("startTimeLock");
 if(!slider||!timeOut)return;
 var mi=MISSIONS[selMission];
 if(mi&&mi.startHour!=null){
   if(prevStartHour==null)prevStartHour=startHour;
   startHour=mi.startHour; slider.disabled=true;
   if(lock)lock.classList.remove("hidden");
 }else{
   if(prevStartHour!=null){ startHour=prevStartHour; prevStartHour=null; }
   slider.disabled=false;
   if(lock)lock.classList.add("hidden");
 }
 slider.value=startHour;
 timeOut.textContent=fmtHour(startHour)+" · "+phaseName(startHour);
}
/* CVAKANIE V HANGÁRI: ticho pri prechode na inú položku, hlasnejšie pri voľbe.
   Tlačidlo štartu mlčí. */
(function(){
 var menu=document.getElementById("menu"), over=null, last=0;
 function tick(e,g){
   var el=e.target.closest&&e.target.closest("button,select,input"), now=performance.now();
   if(!AC||!el||el.id==="launchBtn")return;
   if(g<0.03&&(el===over||now-last<120)){ over=el; return; } /* voľba prestaví zoznam pod myšou, to nie je prechod */
   over=el; last=now; sndTick(g);
 }
 menu.addEventListener("click",function(e){ if(e.target.tagName!=="SELECT")tick(e,.05); });
 menu.addEventListener("change",function(e){ tick(e,.05); });
 menu.addEventListener("pointerover",function(e){ if(e.pointerType==="mouse")tick(e,.018); });
 menu.addEventListener("focusin",function(e){ tick(e,.018); });
})();
document.getElementById("startTime").addEventListener("input",function(e){startHour=parseFloat(e.target.value); timeOut.textContent=fmtHour(startHour)+" · "+phaseName(startHour);});
timeOut.textContent=fmtHour(startHour)+" · "+phaseName(startHour);
/* ---------- JAZYK (vlajky) ----------
   Prepína sa bez načítania stránky: body, výzbroj aj voľby zostávajú.
   Texty, ktoré si tlačidlá menia samy, sa po setLang nastavia nanovo. */
function switchLang(lang){
 if(lang===SL_LANG)return;
 try{ localStorage.setItem("sl89-lang",lang); }catch(e){} /* bez úložiska platí voľba do zatvorenia stránky */
 setLang(lang);
 applyDefTexts();
 hangarMsg=null;
 syncHelpArrow("helpToggle","helpArrow");
 syncHelpArrow("engineToggle","engineArrow");
 syncBloomBtn();
 renderHangar();
}
document.querySelectorAll("[data-lang]").forEach(function(b){
 b.onclick=function(){ switchLang(b.getAttribute("data-lang")); };
});

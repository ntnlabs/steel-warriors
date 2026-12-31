/* ============================================================
   STEEL LEGION '89 — js/effects.js
   Efekty a poškodenie v prehliadke: výbuchy, trosky, pád mecha, cook-off zbraní, sudy.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
var lastHit = null, shake = 0;
var effects = [];       /* shockwave / fireball / scorch / ripples / debris */
var pendingBooms = [];  /* reťazové výbuchy sudov s oneskorením */
var pendingWeaponBooms = []; /* zbrane na zničenej časti vybuchujú postupne */
var debrisBodies = [];  /* fyzikálne trosky s TTL */

/* vlastný materiál ohnivej gule či tlakovej vlny */
function boomMat(name, col, alpha) { return quietMats(function () {
  var m = new B.StandardMaterial(name, scene);
  m.emissiveColor = col; m.diffuseColor = new B.Color3(0, 0, 0);
  m.alpha = alpha; m.disableLighting = true; m.backFaceCulling = false; m._own = true;
  return m;
}); }
/* Úlomky výbuchov majú vlastné shadery. Od každého druhu je na mape od začiatku
   jeden skrytý, nech sa preložia pri načítaní misie, nie pri prvom výbuchu. */
function warmDebris() {
  if (!propModelsReady) return;
  var seat = node(worldRoot, "warmDebris", 0, 0, 0), bit = propChunk("crate", 0.1, 0.1, 0.1);
  bit.parent = seat; reg(bit, true, true, false);
  hangProp("shard_01", seat, BOOMS.barrelBoom.dye).forEach(function (m) { shadows.addShadowCaster(m); });
  seat.setEnabled(false);
}
function addEffect(mesh, kind, life, vel, spin) {
  effects.push({ mesh: mesh, kind: kind, ttl: life, life: life, vel: vel || null, spin: spin || null });
}
/* Efektový mesh má buď vlastný (_own) materiál — ohnivá guľa, tlaková
   vlna, scorch, ripple, kráter — alebo zdieľaný (trosky z panciera/suda).
   Vlastný treba zničiť spolu s meshom, inak uniká pri každom reštarte
   misie uprostred efektu; zdieľaný sa nesmie zničiť nikdy (pozri
   cloneMatShared vyššie — biele/neviditeľné mechy). */
function disposeEffectMesh(mesh) {
  if (mesh.material && mesh.material._own) mesh.material.dispose();
  mesh.dispose();
}
/* Zruší naplánované cook-off výbuchy zbraní daného mecha. Bez toho by
   po zabití nepriateľa vybuchli na už odstránenom mechovi a vytvorili
   mountEmitters (dym/oheň), ktoré po disposeEnemy už nikto neuprace. */
function cancelWeaponBooms(ref) {
  for (var i = pendingWeaponBooms.length - 1; i >= 0; i--)
    if (pendingWeaponBooms[i].ref === ref) pendingWeaponBooms.splice(i, 1);
}
function updateEffects(dt) {
  for (var i = effects.length - 1; i >= 0; i--) {
    var e = effects[i];
    e.ttl -= dt;
    var k = Math.max(0, e.ttl / e.life);
    if (e.kind === "shock") {
      var s = 1 + (1 - k) * 10;
      e.mesh.scaling.set(s, s * 0.55, s);
      e.mesh.material.alpha = 0.34 * k;
    } else if (e.kind === "fireball") {
      var fs = 1 + (1 - k) * 3.4;
      e.mesh.scaling.set(fs, fs * 0.85, fs);
      e.mesh.position.y += dt * 1.6;
      e.mesh.material.alpha = 0.75 * k;
    } else if (e.kind === "scorch") {
      e.mesh.material.alpha = 0.5 * Math.min(1, k * 4);
    } else if (e.kind === "ripple") {
      var rs = 1 + (1 - k) * 2.6;
      e.mesh.scaling.set(rs, 1, rs);
      e.mesh.material.alpha = 0.4 * k;
    } else if (e.kind === "debris") {
      if (e.vel) {
        e.vel.y -= 9.81 * dt;
        e.mesh.position.addInPlace(e.vel.scale(dt));
        if (e.mesh.position.y < 0.12) {
          e.mesh.position.y = 0.12;
          e.vel.y = Math.abs(e.vel.y) * 0.32;
          e.vel.x *= 0.6; e.vel.z *= 0.6;
          if (e.spin) e.spin.scaleInPlace(0.5);
        }
        if (e.spin) {
          e.mesh.rotation.x += e.spin.x * dt;
          e.mesh.rotation.y += e.spin.y * dt;
          e.mesh.rotation.z += e.spin.z * dt;
        }
      }
    }
    if (e.ttl <= 0) {
      effects.splice(i, 1);
      disposeEffectMesh(e.mesh);
      freeOrphan(e.refs);
    }
  }
  for (var j = debrisBodies.length - 1; j >= 0; j--) {
    var d = debrisBodies[j];
    d.ttl -= dt;
    if (d.ttl <= 0) dropDebris(debrisBodies.splice(j, 1)[0]);
    else if (d.deep && d.ttl < WRECK_SINK) { /* diel mecha nezmizne, zapadne do zeme */
      if (d.agg) { d.agg.dispose(); d.agg = null; }
      d.mesh.position.y -= d.deep / WRECK_SINK * dt;
    }
  }
  var now = performance.now();
  for (var b = pendingBooms.length - 1; b >= 0; b--) {
    if (now >= pendingBooms[b].at) {
      var next = pendingBooms.splice(b, 1)[0];
      if (next.run) next.run();
      else if (props.indexOf(next.prop) >= 0) explode(next.prop, next.by);
    }
  }
  for (var wb = pendingWeaponBooms.length - 1; wb >= 0; wb--) {
    /* explodeWeapon môže cez onCook zabiť nepriateľa a cancelWeaponBooms
       vtedy počas tejto slučky skráti pole — index môže byť mimo neho.
       Preskočený záznam zachytí ďalší frame, mŕtvy ref zastaví poistka
       v explodeWeapon. */
    var boom = pendingWeaponBooms[wb];
    if (boom && now >= boom.at) {
      pendingWeaponBooms.splice(wb, 1);
      explodeWeapon(boom.ref, boom.mount, boom.dir);
    }
  }
}

function removeProp(prop) {
  if (prop.agg) prop.agg.dispose();
  prop.mesh.dispose();
  var idx = props.indexOf(prop);
  if (idx >= 0) props.splice(idx, 1);
  bodiesLabel();
}

/* Rozpad telesa na trosky: kusy dostanú vlastné Havok telesá (ak beží
   fyzika), inak letia balisticky. Energia je zámerne polovičná oproti
   pôvodnému výbuchu — veci sa rozpadnú a popadajú, nie letia do oblakov. */
function fractureProp(prop, dir, power) {
  var pos = prop.mesh.getAbsolutePosition().clone();
  var bb = prop.mesh.getBoundingInfo().boundingBox;
  var size = bb.maximumWorld.subtract(bb.minimumWorld);
  var planks = propModelsReady && prop.kind === "crate"; /* debna sa rozletí na dosky */
  var chunks = planks ? 10 : prop.kind === "crate" ? 6 : 5;
  for (var i = 0; i < chunks; i++) {
    var cw = Math.max(0.22, size.x * (0.3 + Math.random() * 0.35));
    var ch = Math.max(0.16, size.y * (0.25 + Math.random() * 0.4));
    var cd = Math.max(0.22, size.z * (0.3 + Math.random() * 0.35));
    if (planks) { cw = 0.6 + Math.random() * 0.6; ch = 0.07; cd = 0.15 + Math.random() * 0.1; }
    var chunk = propModelsReady ? propChunk(prop.kind, cw, ch, cd)
      : B.MeshBuilder.CreateBox("chunk", { width: cw, height: ch, depth: cd }, scene);
    chunk.position.set(
      pos.x + (Math.random() - 0.5) * size.x * 0.6,
      pos.y + (Math.random() - 0.5) * size.y * 0.6,
      pos.z + (Math.random() - 0.5) * size.z * 0.6);
    chunk.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    if (!propModelsReady) chunk.material = prop.mesh.material;
    reg(chunk, true, true, false);
    var vel = new B.Vector3(
      dir.x * power * (0.5 + Math.random() * 0.7) + (Math.random() - 0.5) * 2.4,
      1.6 + Math.random() * 2.2,
      dir.z * power * (0.5 + Math.random() * 0.7) + (Math.random() - 0.5) * 2.4);
    if (physicsReady) {
      var agg = new B.PhysicsAggregate(chunk, B.PhysicsShapeType.BOX,
        { mass: 14, restitution: 0.08, friction: 0.9 }, scene);
      agg.body.setLinearVelocity(vel);
      agg.body.setAngularVelocity(new B.Vector3(
        (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7));
      debrisBodies.push({ mesh: chunk, agg: agg, ttl: 7 });
    } else {
      addEffect(chunk, "debris", 7, vel,
        new B.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8));
    }
  }
  burst(pos, 30, new B.Color4(0.62, 0.52, 0.4, 0.85), new B.Color4(0.4, 0.32, 0.24, 0.7), 4.5, 0.9, 0.9, -3, "standard");
  removeProp(prop);
}

/* Deformácia: sud sa po zásahu preliači a nakloní, namiesto aby odletel. */
function dentProp(prop, dir) {
  prop.dents = (prop.dents || 0) + 1;
  var k = Math.min(3, prop.dents);
  prop.mesh.scaling.y = 1 - 0.07 * k;
  prop.mesh.scaling.x = 1 + 0.05 * k;
  prop.mesh.scaling.z = 1 + 0.04 * k;
  prop.mesh.rotation.z += (Math.random() - 0.5) * 0.1 + dir.x * 0.05;
  prop.mesh.rotation.x += (Math.random() - 0.5) * 0.08 - dir.z * 0.04;
}

/* ---------- poškodenie mechov v prehliadke ---------- */
function partAnchor(ref, part) {
  if (ref.emitters[part] && ref.emitters[part].anchor) return ref.emitters[part].anchor;
  var anchor = B.MeshBuilder.CreateSphere("dmgAnchor", { diameter: 0.1, segments: 6 }, scene);
  anchor.isVisible = false; anchor.isPickable = false;
  anchor.parent = ref.partNodes[part];
  var off = { head: [0, 0.15, 0.45], torso: [0.4, 1.9, 0.8], armL: [0, -0.7, 0.7],
              armR: [0, -0.7, 0.7], legL: [0, -1.1, 0.45], legR: [0, -1.1, 0.45] }[part];
  anchor.position.set(off[0], off[1], off[2]);
  ref.emitters[part] = ref.emitters[part] || {};
  ref.emitters[part].anchor = anchor;
  return anchor;
}
function makeEmitter(anchor, fire) {
  var ps = new B.ParticleSystem(fire ? "fire" : "smoke", fire ? 90 : 130, scene);
  ps.particleTexture = sparkTex;
  ps.emitter = anchor;
  ps.minEmitBox = new B.Vector3(-0.22, -0.1, -0.22);
  ps.maxEmitBox = new B.Vector3(0.22, 0.15, 0.22);
  if (fire) {
    ps.color1 = new B.Color4(1, 0.62, 0.18, 0.9); /* krytie riadi hazeFires */
    ps.color2 = new B.Color4(0.95, 0.3, 0.06, 0.85);
    ps.colorDead = new B.Color4(0.3, 0.08, 0.02, 0);
    ps.minSize = 0.45; ps.maxSize = 1.05;
    ps.minLifeTime = 0.32; ps.maxLifeTime = 0.68;
    ps.direction1 = new B.Vector3(-0.35, 1, -0.35);
    ps.direction2 = new B.Vector3(0.35, 1.5, 0.35);
    ps.minEmitPower = 1.1; ps.maxEmitPower = 2.1;
    ps.gravity = new B.Vector3(0, 1.4, 0);
    ps.blendMode = B.ParticleSystem.BLENDMODE_ADD;
  } else {
    ps.color1 = new B.Color4(0.32, 0.29, 0.26, 0.5);
    ps.color2 = new B.Color4(0.16, 0.14, 0.12, 0.55);
    ps.colorDead = new B.Color4(0.2, 0.18, 0.16, 0);
    ps.minSize = 0.8; ps.maxSize = 2.3;
    ps.minLifeTime = 1.5; ps.maxLifeTime = 2.7;
    ps.direction1 = new B.Vector3(-0.3, 1, -0.3);
    ps.direction2 = new B.Vector3(0.3, 1.4, 0.3);
    ps.minEmitPower = 0.7; ps.maxEmitPower = 1.5;
    ps.gravity = new B.Vector3(0, 0.75, 0);
    ps.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
    ps.applyFog = true;
  }
  ps.emitRate = 0;
  ps.start();
  return ps;
}
function ensureEmitters(ref, part) {
  var anchor = partAnchor(ref, part);
  var slot = ref.emitters[part];
  if (!slot.smoke) slot.smoke = makeEmitter(anchor, false);
  if (!slot.fire) slot.fire = makeEmitter(anchor, true);
  return slot;
}
/* ---------- DIELY MECHA ----------
   Čo z mecha odletí, je vždy jeho vlastný diel: plát vyrezaný z panciera,
   vybuchnutá zbraň a po zničení celý mech vrátane zbraní, ktoré ešte mal.
   Diely ležia WRECK_TIME sekúnd a potom zapadnú do zeme. Nesú materiály
   svojho mecha (tie, čo stmavli zásahmi), preto sa zničia až po nich. */
var WRECK_TIME = 30, WRECK_SINK = 3, WRECK_MOST = 40;
function dropDebris(d) {
  if (d.agg) d.agg.dispose();
  d.mesh.dispose();
  freeOrphan(d.refs);
}
function freeOrphan(refs) { if (refs && refs.orphan) disposeMechMats(refs); }
/* kváder okolo uzla v jeho vlastných osiach, v metroch */
function nodeBox(at) {
  var inv = B.Matrix.Invert(at.computeWorldMatrix(true)), k = at.absoluteScaling.x;
  var lo = new B.Vector3(1e9, 1e9, 1e9), hi = lo.scale(-1);
  at.getChildMeshes(false).concat(at.geometry ? [at] : []).forEach(function (m) {
    if (!m.getTotalVertices() || m.name === "dmgAnchor") return;
    m.computeWorldMatrix(true);
    m.getBoundingInfo().boundingBox.vectorsWorld.forEach(function (v) {
      v = B.Vector3.TransformCoordinates(v, inv).scale(k);
      lo.minimizeInPlace(v); hi.maximizeInPlace(v);
    });
  });
  return hi.x < lo.x ? null : { mid: lo.add(hi).scale(0.5), size: hi.subtract(lo) };
}
/* uvoľní diel do sveta s telesom vo fyzike; bez fyziky ho niet čo niesť */
function tossPart(at, refs, vel, spin) {
  at.getChildMeshes().forEach(function (m) {
    if (m.isShade || m.name === "beam" || /^flash/.test(m.name)) { m.dispose(); return; }
    m.ofMech = null; m.noGlow = true; m.isPickable = false; m.metadata = { shootable: false };
  });
  var b = nodeBox(at);
  if (!b || !physicsReady) { at.dispose(); return; }
  at.setParent(null);
  var pos = at.getAbsolutePosition();
  if (buildingBlock(pos.x + vel.x, pos.z + vel.z, 1.5)) { vel.x *= -0.6; vel.z *= -0.6; } /* domy telesá nemajú */
  var body = new B.PhysicsBody(at, B.PhysicsMotionType.DYNAMIC, false, scene);
  var shape = new B.PhysicsShapeBox(b.mid, B.Quaternion.Identity(), b.size.scale(0.86), scene);
  shape.material = { friction: 0.9, restitution: 0.06 };
  shape.filterMembershipMask = 2; shape.filterCollideMask = ~2; /* na začiatku sú v sebe, navzájom by sa vystrelili */
  body.shape = shape;
  body.setMassProperties({ mass: 12 + 60 * b.size.x * b.size.y * b.size.z });
  body.setLinearVelocity(vel); body.setAngularVelocity(spin);
  debrisBodies.push({ mesh: at, refs: refs, ttl: WRECK_TIME * (0.9 + Math.random() * 0.2),
    deep: Math.max(b.size.x, b.size.y, b.size.z) + 0.3,
    agg: { body: body, dispose: function () { body.dispose(); shape.dispose(); } } });
  var parts = debrisBodies.filter(function (d) { return d.deep; });
  for (var i = 0; i < parts.length - WRECK_MOST; i++) parts[i].ttl = Math.min(parts[i].ttl, WRECK_SINK); /* najstaršie */
}
function spinOf(k) { return new B.Vector3((Math.random() - 0.5) * k, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k); }
/* zničený mech: trup, panva, hlava, ruky, stehná, píšťaly s chodidlami a každá zbraň zvlášť */
function breakApart(ref) {
  var r = ref.refs, core = r.torso.getAbsolutePosition().clone(), guns = [];
  r.pivot.computeWorldMatrix(true);
  r.root.getDescendants().forEach(function (n) { n.computeWorldMatrix(true); });
  Object.keys(ref.weaponState).forEach(function (k) { if (!ref.weaponState[k].destroyed) guns.push(ref.weaponState[k].node); });
  Object.keys(r.mats).forEach(function (k) { /* vyhasnutý a ohorený */
    var m = r.mats[k];
    if (!m || m === r.baseMats[k]) return;
    if (k === "glass") m.emissiveColor.set(0, 0, 0);
    if (m.albedoColor) m.albedoColor.scaleToRef(0.6, m.albedoColor);
  });
  r.lamps.forEach(function (l) { if (l.lensMat) l.lensMat.emissiveColor.set(0, 0, 0); });
  guns.concat(r.head, r.armL.shoulder, r.armR.shoulder, r.legL.knee, r.legR.knee, r.legL.hip, r.legR.hip, r.torso, r.pelvis)
    .forEach(function (at) {
      var p = at.getAbsolutePosition(), a = Math.atan2(p.x - core.x, p.z - core.z) + (Math.random() - 0.5) * 1.4;
      var big = at === r.torso || at === r.pelvis, v = big ? 0.8 + Math.random() : 2 + Math.random() * 3;
      if (guns.indexOf(at) >= 0) v += 1.5;
      tossPart(at, r, new B.Vector3(Math.sin(a) * v, (big ? 1.5 : 2) + Math.random() * 2.2, Math.cos(a) * v), spinOf(big ? 2.5 : 7));
    });
}
/* kópia vybuchnutej zbrane: na mechovi ostáva jej uzol, len prázdny */
function tornWeapon(ws) {
  var w = ws.node, inv = B.Matrix.Invert(w.computeWorldMatrix(true)), at = new B.TransformNode("tornWeapon", scene);
  var casts = shadows.getShadowMap().renderList;
  function place(n, world) {
    n.rotationQuaternion = new B.Quaternion();
    world.decompose(n.scaling, n.rotationQuaternion, n.position);
  }
  place(at, w.getWorldMatrix());
  w.getChildMeshes().forEach(function (m) {
    if (m.isShade || m.name === "beam" || /^flash/.test(m.name) || !m.geometry) return;
    var c = copyPart(m, m.name, at);
    place(c, m.computeWorldMatrix(true).multiply(inv));
    c.material = m.material; c.isOutline = m.isOutline;
    reg(c, casts.indexOf(m) >= 0, m.receiveShadows, false);
  });
  return at;
}
function plateFall(ref, part, hitPoint, dir) {
  var plate = armorPlate(ref, part);
  if (!plate) { sndClang(hitPoint, 0.8); return; }
  plate.position.copyFrom(hitPoint);
  plate.rotation.set(Math.random() * 2, Math.random() * 2, Math.random() * 2);
  reg(plate, true, true, false);
  tossPart(plate, ref.refs, new B.Vector3(dir.x * 2.2 + (Math.random() - 0.5), 1.4, dir.z * 2.2 + (Math.random() - 0.5)),
    new B.Vector3(3, 1, 2));
  sndClang(hitPoint, 0.8);
}
/* ---------- pád mecha: výnimočný, a ani potom nie je koniec ----------
   Pád má byť vzácny: zvalí ho len priamy zásah PPC do hlavy (jeden
   zásah ≥78 integrity hlavy) alebo noha dorazená ťažkou zbraňou
   (integrita 0 a dorážajúci zásah ≥22 — v praxi PPC do už rozstrieľanej
   nohy; nohy navyše berú len 55 % poškodenia). Hlava rozstrieľaná
   postupne mech len vyradí (kľakne), noha zničená ľahkými zbraňami ho
   nechá stáť o jednej nohe s ťažkým krívaním. Nespadne ako rigidná
   socha: pivot na zemi sa pretáča gravitáciou (uhlové zrýchlenie rastie
   so sinom uhla, ťažší mech padá pomalšie), končatiny sa pri páde
   lámu/podlamujú, dopad zdvihne prach, odtrhne pláty do Havok trosiek
   a tlaková vlna postrčí okolité fyzikálne telesá. Po dopade mech
   zostáva ležať, ale nie je mŕtvy: ak mu stojíš pred zbraňami, vie
   obmedzene otáčať torzo a strieľať ďalej (updateFallenFight) — doraz
   ho do trupu alebo hlavy. Postaví ho až RESET. Zničený trup naopak
   ďalej len kľakne, ako doteraz. */
function startFall(ref, cause, dir, hitPoint) {
  ref.fallen = true;
  ref.fight = { yaw: 0, timer: 1.6, raise: 0 };
  ref.fallCause = cause;
  var fallDir;
  if (cause === "legL" || cause === "legR") {
    /* padá na stranu zničenej nohy a mierne dopredu — voči vlastnému
       natočeniu trupu (heading), nie voči svetu */
    var hd = ref.heading || 0, sideSign = cause === "legL" ? -1 : 1;
    fallDir = new B.Vector3(Math.cos(hd) * sideSign + Math.sin(hd) * 0.34, 0,
      -Math.sin(hd) * sideSign + Math.cos(hd) * 0.34).normalize();
  } else {
    /* hlava: tlak zásahu ho zvalí v smere strely */
    fallDir = new B.Vector3(dir.x, 0, dir.z);
    if (fallDir.length() < 0.2) fallDir.set(0, 0, 1);
    fallDir.normalize();
  }
  ref.fall = {
    angle: 0.02, vel: 0.22, bounces: 0, settled: false,
    axis: B.Vector3.Cross(B.Vector3.Up(), fallDir).normalize(),
    dir: fallDir,
    final: 1.47 - Math.min(0.05, ref.def.scale * 0.025),
    /* pivot sa pri páde dvíha a posúva v smere pádu (pretáča sa cez
       hranu chodidla), trup potom leží na boku/chrbte, nie v zemi */
    restY: (ref.baseY || 0) + (Math.abs(fallDir.x) > 0.6 ? 1.32 : 1.08) * ref.def.scale
  };
  if (cause === "head") ref.refs.mats.glass.emissiveColor.set(0.01, 0.02, 0.02);
  burst(hitPoint, 42, new B.Color4(1, 0.8, 0.42, 1), new B.Color4(0.92, 0.42, 0.14, 0.95), 7, 0.45, 0.55, -9);
  burst(hitPoint, 22, new B.Color4(0.42, 0.38, 0.33, 0.75), new B.Color4(0.22, 0.19, 0.16, 0.65), 3.2, 1.1, 1.3, 1.4, "standard");
  sndFallCreak(hitPoint);
}
function groundSlam(ref) {
  var pos = ref.refs.torso.getAbsolutePosition().clone();
  pos.y = (ref.baseY || 0) + 0.45;
  burst(pos, 64, new B.Color4(0.66, 0.54, 0.4, 0.85), new B.Color4(0.44, 0.35, 0.25, 0.7), 6.5, 1.5, 1.5, -2.5, "standard");
  burst(pos, 26, new B.Color4(1, 0.78, 0.4, 1), new B.Color4(0.9, 0.45, 0.16, 0.9), 7.5, 0.4, 0.5, -9);
  plateFall(ref, "torso", pos.clone().set(pos.x, 1.1, pos.z), ref.fall.dir);
  plateFall(ref, "torso", pos.clone().set(pos.x + ref.fall.dir.x * 1.6, 0.8, pos.z + ref.fall.dir.z * 1.6), ref.fall.dir);
  /* dopad je fyzikálny: okolité debny/sudy Havok postrčí */
  if (physicsReady) props.forEach(function (p) {
    if (!p.agg) return;
    var pp = p.mesh.getAbsolutePosition();
    var dx = pp.x - pos.x, dz = pp.z - pos.z, d = Math.hypot(dx, dz);
    if (d > 0.1 && d < 8 && pp.y < 3.4)
      p.agg.body.applyImpulse(new B.Vector3(dx / d * 420 * (1 - d / 8), 90 * (1 - d / 8), dz / d * 420 * (1 - d / 8)), pp);
  });
  var distPlayer = B.Vector3.Distance(playerPosVec(), pos);
  shake = Math.min(0.5, shake + Math.max(0.05, 0.34 - distPlayer * 0.011));
  sndWreck("slam", pos, ref.def && ref.def.tons || 55);
}
function updateFall(ref, dt) {
  var f = ref.fall, refs = ref.refs;
  if (!f.settled) {
    var accel = (2.15 / Math.max(0.72, ref.def.scale)) * Math.sin(Math.min(f.angle, 1.5) + 0.06);
    f.vel += accel * dt;
    f.angle += f.vel * dt;
    if (f.angle >= f.final) {
      f.angle = f.final;
      groundSlam(ref);
      if (f.bounces < 1 && f.vel > 0.6) {
        /* jeden ťažký odraz trupu, potom už len leží */
        f.bounces++; f.vel = -f.vel * 0.14; f.angle = f.final - 0.015;
      } else { f.settled = true; f.vel = 0; }
    }
  }
  var p = Math.min(1, f.angle / f.final), e = p * p * (3 - 2 * p);
  var q = B.Quaternion.RotationAxis(f.axis, f.angle);
  var twist = B.Quaternion.RotationAxis(B.Vector3.Up(),
    Math.sin(p * Math.PI) * 0.07 * (f.dir.x >= 0 ? 1 : -1));
  refs.pivot.rotationQuaternion = twist.multiply(q);
  var roll = Math.sin(Math.min(f.angle, Math.PI / 2));
  refs.pivot.position.y = (ref.baseY || 0) + roll * (f.restY - (ref.baseY || 0)) - (f.settled ? 0.04 : 0);
  refs.pivot.position.x = ref.x + f.dir.x * roll * 0.85 * ref.def.scale;
  refs.pivot.position.z = ref.z + f.dir.z * roll * 0.85 * ref.def.scale;
  /* končatiny sa lámu pod váhou — žiadna socha, žiadne vstávanie */
  refs.pelvis.rotation.y = 0;
  refs.torso.rotation.y = 0.16 * e * (f.dir.x >= 0 ? 1 : -1);
  var lean = refs.gait && refs.gait.leanX != null ? 1 - e : 0; /* náklon z behu dobehne počas pádu */
  var tilt = (refs.tilt || 0) * (1 - e); /* aj sklon, v ktorom mieril */
  refs.torso.rotation.x = refs.hunch + 0.4 * e + (lean && lean * refs.gait.leanX) - tilt;
  if (lean) refs.torso.rotation.z = lean * refs.gait.leanZ;
  if (!refs.fixedCab) refs.head.rotation.x = 0.52 * e;
  if (!refs.fixedCab) refs.head.rotation.z = 0.38 * e * (f.dir.x >= 0 ? -1 : 1);
  refs.armL.shoulder.rotation.x = refs.armL.baseShoulderX + 0.9 * e - 0.65 * tilt;
  refs.armR.shoulder.rotation.x = refs.armR.baseShoulderX + 0.62 * e - 0.65 * tilt;
  refs.armL.shoulder.rotation.z = 0.05 + 0.55 * e;
  refs.armR.shoulder.rotation.z = -0.05 - 0.4 * e;
  var badLeg = ref.fallCause === "legL" ? refs.legL : ref.fallCause === "legR" ? refs.legR : null;
  [refs.legL, refs.legR].forEach(function (leg) {
    var crumple = leg === badLeg ? 1 : 0.62;
    leg.hip.rotation.x = refs.baseHip - refs.kneeDir * 0.42 * crumple * e;
    leg.knee.rotation.x = refs.baseKnee + refs.kneeDir * 0.95 * crumple * e;
    leg.foot.rotation.x = -leg.hip.rotation.x - leg.knee.rotation.x + 0.02;
    /* pád z úkroku: rozkročené nohy sa počas pádu narovnajú */
    leg.hip.rotation.z *= 1 - e; leg.foot.rotation.y *= 1 - e; leg.foot.rotation.z *= 1 - e;
  });
  refs.pelvis.position.y = refs.pelvisY - 0.28 * e;
}
function explodeWeapon(ref, mount, dir) {
  if (!ref || ref.dead) return; /* mŕtvy/odstránený mech už nevybuchuje — emitters by nikto neupratal */
  var ws = ref.weaponState && ref.weaponState[mount];
  if (!ws || ws.destroyed) return;
  ws.destroyed = true; ws.hp = 0;
  var ammo = ws.weapon === "srm" || ws.weapon === "lrm" || ws.weapon === "ac10" || ws.weapon === "mg";
  var big = ws.weapon === "srm" || ws.weapon === "lrm" ? 1.25 : ammo ? 1 : 0.8;
  var pos = ws.muzzle.getAbsolutePosition().clone()
    .add(ws.node.getAbsolutePosition()).scale(0.5);
  var torn = tornWeapon(ws);
  ws.node.setEnabled(false);
  /* ohnivá guľa + jadro + tlaková vlna, ako pri sude, len menšie */
  function ball(diam, col, alpha, life) {
    var mesh = B.MeshBuilder.CreateSphere("wpnBoom", { diameter: diam, segments: 16 }, scene);
    mesh.position.copyFrom(pos); mesh.material = boomMat("wpnBoomMat", col, alpha); mesh.isPickable = false;
    addEffect(mesh, life > 0.45 ? "shock" : "fireball", life);
  }
  ball(1.25 * big, new B.Color3(1, 0.5, 0.14), 0.78, 0.42);
  ball(0.7 * big, new B.Color3(1, 0.84, 0.48), 0.85, 0.32);
  ball(0.85 * big, new B.Color3(1, 0.72, 0.42), 0.3, 0.5);
  burst(pos, Math.round(70 * big), new B.Color4(1, 0.74, 0.3, 1),
    new B.Color4(1, 0.34, 0.08, 1), 8.5 * big, 0.85, 0.7, -4);
  burst(pos, 42, new B.Color4(0.34, 0.29, 0.24, 0.75),
    new B.Color4(0.15, 0.12, 0.1, 0.68), 4.2, 1.7, 1.9, 1.6, "standard");
  /* zbraň odletí celá, ako fyzikálna troska */
  var ang = Math.random() * Math.PI * 2, spd = 2.5 + Math.random() * 2.5;
  tossPart(torn, ref.refs, new B.Vector3(Math.cos(ang) * spd + (dir ? dir.x * 2.2 : 0), 3 + Math.random() * 2,
    Math.sin(ang) * spd + (dir ? dir.z * 2.2 : 0)), spinOf(9));
  /* mount zostane horieť a dymiť, kým ho RESET neopraví */
  if (!ref.mountEmitters[mount]) {
    var anchor = B.MeshBuilder.CreateSphere("mountAnchor", { diameter: 0.1, segments: 6 }, scene);
    anchor.isVisible = false; anchor.isPickable = false;
    anchor.parent = ws.node.parent;
    anchor.position.copyFrom(ws.node.position);
    ref.mountEmitters[mount] = { anchor: anchor,
      smoke: makeEmitter(anchor, false), fire: makeEmitter(anchor, true) };
  }
  ref.mountEmitters[mount].smoke.emitRate = 15 * big;
  ref.mountEmitters[mount].fire.emitRate = 10 * big;
  flash.position.copyFrom(pos); flash.intensity = Math.max(flash.intensity, 420 * big);
  sndExplosion(pos, (ws.weapon === "srm" || ws.weapon === "lrm" ? 30
    : ws.weapon === "ac10" ? 24 : ws.weapon === "ppc" ? 22
    : ws.weapon === "mg" ? 16 : 14)
    * (0.8 + ((ref.def && ref.def.tons) || 55) / 200));
  sndClang(pos, 1.1);
  var distPlayer = B.Vector3.Distance(playerPosVec(), pos);
  shake = Math.min(0.5, shake + Math.max(0.04, 0.3 * big - distPlayer * 0.01));
  if (ref.onPlate) ref.onPlate();
  /* vzplanutie munície poškodí časť, na ktorej zbraň visela —
     bez mountu, aby sa výbuch nereťazil sám do seba; ďalšie zbrane
     na tej časti odpáli až jej prípadný pád na nulu, postupne */
  var cook = ws.weapon === "srm" || ws.weapon === "lrm" ? 17
    : ws.weapon === "ac10" || ws.weapon === "mg" ? 12
    : ws.weapon === "ppc" ? 10 : 7;
  if (ref.onCook) ref.onCook(cook, pos, dir || new B.Vector3(0, 0, 1), ws);
}
/* časť padla na nulu: jej zbrane vzplanú jedna po druhej */
function cookOffPartWeapons(ref, part, dir) {
  var delay = 140;
  Object.keys(ref.weaponState || {}).forEach(function (mount) {
    var ws = ref.weaponState[mount];
    if (ws.part === part && !ws.destroyed) {
      pendingWeaponBooms.push({ ref: ref, mount: mount,
        dir: dir, at: performance.now() + delay });
      delay += 260 + Math.random() * 220;
    }
  });
}
/* ---------- výbuch suda: tlaková vlna, oheň, trosky, reťaz ---------- */
/* VÝBUŠNÉ SUDY. size = veľkosť efektov; mech dostane dmg + 4 pri sude,
   lineárne k 4 na okraji r, potom nič — ty aj nepriateľ rovnako. push =
   dosah na debny a ďalšie sudy (reťaz). Žltý sud navyše búra domy
   (house HP pri stene, na dosah r nič) a kladie stromy. dye = lak suda. */
var BOOMS = {
  barrelBoom: { size: 1, r: 13, dmg: 42, push: 11, snd: 20, dye: "#b03222" },
  barrelMega: { size: 2.5, r: 30, dmg: 150, push: 27, snd: 115, house: 210, dye: "#e0a80e" }
};
/* by = nepriateľ, ktorý sud odpálil: body, straty aj domy idú na neho */
function explode(prop, by) {
  var pos = prop.mesh.getAbsolutePosition().clone(), how = BOOMS[prop.kind], big = how.size;
  /* ohnivá guľa + tlaková vlna + dymový stĺp */
  var fb = B.MeshBuilder.CreateSphere("fireball", { diameter: 2.3 * big, segments: 16 }, scene);
  fb.position.copyFrom(pos); fb.position.y += 0.4; fb.material = boomMat("fireballMat", new B.Color3(1, 0.5, 0.14), 0.75); fb.isPickable = false;
  addEffect(fb, "fireball", 0.3 + 0.25 * big);
  var fb2 = B.MeshBuilder.CreateSphere("fireballCore", { diameter: 1.3 * big, segments: 14 }, scene);
  fb2.position.copyFrom(pos); fb2.position.y += 0.4;
  fb2.material = boomMat("fireballCoreMat", new B.Color3(1, 0.82, 0.45), 0.75); fb2.isPickable = false;
  addEffect(fb2, "fireball", 0.2 + 0.2 * big);
  var sw = B.MeshBuilder.CreateSphere("shockwave", { diameter: 2 * big, segments: 20 }, scene);
  sw.position.copyFrom(pos); sw.position.y = Math.max(0.5, pos.y);
  sw.material = boomMat("shockMat", new B.Color3(1, 0.72, 0.42), 0.34); sw.isPickable = false;
  addEffect(sw, "shock", 0.3 + 0.2 * big);
  var scorchMat = quietMats(function () {
    var m = new B.StandardMaterial("scorchMat", scene);
    m.diffuseColor = new B.Color3(0.05, 0.04, 0.03); m.alpha = 0.5;
    m.disableLighting = true; m._own = true;
    return m;
  });
  var scorch = makeGroundDisc(pos.x, pos.z, 2.7 * big, scorchMat);
  scorch.isPickable = false;
  addEffect(scorch, "scorch", 26);
  burst(pos, 90 * big, new B.Color4(1, 0.72, 0.3, 1), new B.Color4(1, 0.34, 0.08, 1), 8 * big, 1.3 * big, 0.75 * Math.sqrt(big), -2);
  burst(pos, 55 * big, new B.Color4(0.34, 0.29, 0.24, 0.72), new B.Color4(0.15, 0.12, 0.1, 0.65), 4.2 * big, 2.4 * big, 2.1 * Math.sqrt(big), 1.7, "standard");
  /* kovové úlomky suda */
  for (var i = 0; i < 7 * big; i++) {
    var shard = B.MeshBuilder.CreateBox("shard", propModelsReady
      ? { width: 0.6, height: 0.5, depth: 0.25 } : { width: 0.42, height: 0.55, depth: 0.05 }, scene);
    shard.position.copyFrom(pos);
    shard.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    shard.material = how.house ? MAT.barrelYellow : MAT.barrelRed;
    if (propModelsReady) { /* kváder je len teleso pre fyziku */
      shard.isVisible = false;
      hangProp("shard_0" + (1 + i % 3), shard, how.dye).forEach(function (m) { shadows.addShadowCaster(m); });
    }
    reg(shard, true, true, false);
    var ang = Math.random() * Math.PI * 2, spd = (3.5 + Math.random() * 4) * Math.sqrt(big);
    var vel = new B.Vector3(Math.cos(ang) * spd, (2.6 + Math.random() * 2.6) * Math.sqrt(big), Math.sin(ang) * spd);
    if (physicsReady) {
      var agg = new B.PhysicsAggregate(shard, B.PhysicsShapeType.BOX,
        { mass: 6, restitution: 0.12, friction: 0.8 }, scene);
      agg.body.setLinearVelocity(vel);
      agg.body.setAngularVelocity(new B.Vector3(6, 3, 5));
      debrisBodies.push({ mesh: shard, agg: agg, ttl: 8 });
    } else {
      addEffect(shard, "debris", 8, vel, new B.Vector3(6, 3, 5));
    }
  }
  flash.position.copyFrom(pos); flash.intensity = 650 * big;
  sndExplosion(pos, how.snd);
  var distPlayer = Math.hypot(G ? G.px - pos.x : 999, G ? G.pz - pos.z : 999);
  shake = Math.min(big > 1 ? 0.9 : 0.5, shake + Math.max(0.06, 0.42 * big - distPlayer * 0.012));
  if (how.house) megaBlast(pos, how, by);
  else if (G && G.mission.id === "minefield") shakeHouses(pos, how.r, MINE_HOUSE, by);
  function hurt(d) { return how.dmg * (1 - d / how.r) + 4; }
  if (distPlayer < how.r && G && !G.over)
    damagePlayer(hurt(distPlayer), pos.x, pos.z, "explosion", 0, null, by);
  /* polovičná sila oproti pôvodnej verzii + deštrukcia okolia */
  props.slice().forEach(function (p) {
    if (p === prop) return;
    var pp = p.mesh.getAbsolutePosition();
    var dist = B.Vector3.Distance(pp, pos);
    if (dist > how.push) return;
    var dir = pp.subtract(pos); dir.y = 0;
    if (dir.length() < 0.01) dir.set(1, 0, 0);
    dir.normalize();
    var fall = 1 - dist / how.push;
    if (BOOMS[p.kind] && !p.doomed) {
      p.doomed = true;
      pendingBooms.push({ prop: p, by: by, at: performance.now() + 130 + dist * 45 });
      return;
    }
    var dmg = (5.5 * fall + 0.6) * big;
    if (p.kind === "boulder") dmg = 0;
    p.hp -= dmg;
    if (p.hp <= 0 && (p.kind === "crate" || p.kind === "block")) {
      fractureProp(p, dir, 2.2 + fall * 2.6);
      return;
    }
    if (p.kind === "car") { if (p.hp <= 0) crushCar(p, true, !by); return; }
    if (p.kind === "barrel") dentProp(p, dir);
    if (p.agg) {
      var imp = dir.scale(1250 * fall + 240);
      imp.y = 300 * fall + 60;
      p.agg.body.applyImpulse(imp, pp);
    }
  });
  if (G) G.enemies.slice().forEach(function (e) {
    var d = Math.hypot(e.x - pos.x, e.z - pos.z);
    if (d < how.r) damageEnemy(e, hurt(d),
      new B.Vector3(e.x, terrainH(e.x, e.z) + 3.4, e.z), "torso", null, null,
      by && { x: pos.x, z: pos.z, enemy: by, boom: true });
  });
  if (G) (G.convoy || []).forEach(function (v) {
    var d = Math.hypot(v.x - pos.x, v.z - pos.z);
    if (d < how.r && !v.dead) damageConvoy(v, hurt(d), false, pos, by);
  });
  removeProp(prop);
}
/* Vlna (90 m/s) ublíži domom: pri stene power, na dosah r nič. */
function shakeHouses(pos, r, power, by) {
  G.destructibles.forEach(function (d) {
    if (d.dead || d.type === "tree") return;
    var dist = Math.max(0, Math.hypot(d.x - pos.x, d.z - pos.z) - Math.min(d.w, d.d) / 2); /* k stene, nie k stredu */
    if (dist < r) pendingBooms.push({ at: performance.now() + 60 + dist * 11,
      run: function () { damageObject(d, power * (1 - dist / r), null, !!by, by); } });
  });
}
/* Žltý sud: vlna od neho postupne (90 m/s) zvalí domy a stromy, po zemi
   sa valí prach a nad miestom ostane stáť dymový hríb. */
function megaBlast(pos, how, by) {
  var now = performance.now();
  function later(dist, run) { pendingBooms.push({ run: run, at: now + 60 + dist * 11 }); }
  addCrater(pos.x, pos.z, 6);
  shakeHouses(pos, how.r, how.house, by);
  G.destructibles.forEach(function (d) {
    if (d.dead || d.type !== "tree") return;
    var dx = d.x - pos.x, dz = d.z - pos.z, dist = Math.hypot(dx, dz);
    if (dist < how.r * 0.85) later(dist, function () { ramTree(d, dx, dz, !by); });
  });
  for (var a = 0; a < 14; a++) {
    var s = Math.sin(a * 0.449), c = Math.cos(a * 0.449), q = 9 + (a % 2) * 7;
    dustPuff(pos.x + s * q, pos.z + c * q, 120 + q * 14);
  }
  for (var u = 0; u < 11; u++) smokePuff(u);
  function dustPuff(x, z, at) {
    pendingBooms.push({ at: now + at, run: function () {
      burst(new B.Vector3(x, terrainH(x, z) + 1.2, z), 22, new B.Color4(0.6, 0.55, 0.46, 0.7),
        new B.Color4(0.42, 0.38, 0.32, 0.6), 5, 6.5, 2.6, 0.4, "dust");
    } });
  }
  function smokePuff(n) { /* stĺp sa rozšíri do klobúka */
    var cap = n > 7, grey = 0.2 + Math.random() * 0.14;
    pendingBooms.push({ at: now + 150 + n * 110, run: function () {
      burst(new B.Vector3(pos.x + (Math.random() - 0.5) * 3.4, pos.y + 2 + n * 1.9 + Math.random(), pos.z + (Math.random() - 0.5) * 3.4),
        cap ? 26 : 14, new B.Color4(grey * 1.25, grey * 1.1, grey, 0.6), new B.Color4(grey * 0.7, grey * 0.62, grey * 0.56, 0.5),
        cap ? 7 : 3.4, cap ? 10 : 7.5, cap ? 6.5 : 4 + n * 0.3, 1.1, "dust");
    } });
  }
}

var tracerMats = null;
function ensureTracerMats() {
  if (!tracerMats) {
    tracerMats = {
      laser: emissive("tracerLaser", "#ff3b26", 3.4),
      ppc: emissive("tracerPpc", "#7fd0ff", 3.4),
      ac: MAT.tracer
    };
  }
  return tracerMats;
}


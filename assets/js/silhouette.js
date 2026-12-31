/* ============================================================
   STEEL LEGION '89 — js/silhouette.js
   Silueta mecha, o ktorom senzor vie, ale stojí za domom či kopcom.
   Klasický skript (globálny rozsah), poradie načítania určuje index.html.

   Kreslí sa až po celej scéne, a to len tam, kde mecha niečo zakrýva
   (opačný test hĺbky). Šablóna (stencil) si pritom pamätá, kde už
   kresliť netreba: kokpit, vlastný mech, viditeľná časť cieľa a body,
   ktoré silueta už zafarbila. Farba je stav panciera ako na páse
   zdravia, zameraný cieľ je sýtejší. Kto je na dohľad, má ďalej pás.
   ============================================================ */
"use strict";
var SHADE_NEAR = 3.5; /* m od oka: bližšie je len kokpit a vlastné hlavne */
scene.setRenderingAutoClearDepthStencil(1, false, false, false);
function shadeMat(name, order, vertex, visible) {
  var C = B.Constants, m = new B.ShaderMaterial(name, scene, {
    vertexSource: "precision highp float; attribute vec3 position; uniform mat4 world; uniform mat4 viewProjection; uniform vec2 pz;" +
      "void main(){ " + vertex + " }",
    fragmentSource: "precision highp float; uniform vec4 tint; void main(){ gl_FragColor = tint; }"
  }, { attributes: ["position"], uniforms: ["world", "viewProjection", "pz", "tint"], needAlphaBlending: true });
  m.backFaceCulling = false; m.disableDepthWrite = true; m.disableColorWrite = !visible;
  m.depthFunction = order === 1 ? C.LEQUAL : C.GREATER;
  m.stencil.enabled = true;
  m.stencil.func = visible ? C.NOTEQUAL : C.ALWAYS; m.stencil.funcRef = 1;
  m.stencil.opStencilDepthPass = C.REPLACE;
  m.setVector2("pz", new B.Vector2(0, 0)); m.setColor4("tint", new B.Color4(0, 0, 0, 0));
  m.order = order;
  return m;
}
/* 0 = všetko pri oku, 1 = čo z mecha vidno (o 0,6 m bližšie, nech doň
   spadnú aj sklá a svetlá na pancieri), 2 = samotná silueta */
var shadeEye = shadeMat("shadeEye", 0, "gl_Position = vec4(position.xy, pz.x + pz.y / " + SHADE_NEAR.toFixed(1) + ", 1.0);");
var shadeSeen = shadeMat("shadeSeen", 1, "vec4 p = viewProjection * world * vec4(position, 1.0);" +
  " float w = max(p.w - 0.6, 0.1); gl_Position = vec4(p.xy, (pz.x + pz.y / w) * p.w, p.w);");
var shadeFill = shadeMat("shadeFill", 2, "gl_Position = viewProjection * world * vec4(position, 1.0);", true);
shadeFill.onBindObservable.add(function (m) { shadeFill.getEffect().setDirectColor4("tint", m.shadeOf.shade.tint); });
function shadeMesh(m, mat) {
  m.material = mat; m.alphaIndex = mat.order; m.renderingGroupId = 1;
  m.isShade = m.noGlow = true; m.isPickable = false; m.layerMask = 0x0FFFFFFF;
  m.setEnabled(false);
  return m;
}
var shadeQuad = shadeMesh(B.MeshBuilder.CreatePlane("shadeEye", { size: 2 }, scene), shadeEye);
shadeQuad.alwaysSelectAsActiveMesh = true;
function shadeCopies(refs, mat, e) { /* pod obrysmi, takže s nimi aj kráčajú, padnú či zmiznú */
  return refs.root.getChildMeshes().filter(function (m) { return m.isOutline; }).map(function (o) {
    var m = shadeMesh(copyPart(o, "shade", o), mat);
    m.shadeOf = e;
    return m;
  });
}
function showShade(list, on) { list.forEach(function (m) { if (!m.isDisposed()) m.setEnabled(on); }); }
/* Volá sa každú snímku; vráti, či má mech namiesto pásu siluetu. */
function updateShade(e, known, dt) {
  var s = e.shade || (e.shade = { a: 0, t: 0, hid: false, tint: new B.Color4(0, 0, 0, 0) });
  if (!known) s.hid = false;
  else if ((s.t -= dt) <= 0) {
    var eye = camera.globalPosition;
    s.t = 0.1;
    s.hid = e.unseen || !clearLine(eye.x, eye.y, eye.z, e.x, footY(e) + (e.fallen ? 1.6 : e.barTop * 0.7), e.z);
  }
  s.a = clamp(s.a + (s.hid ? dt : -dt) * 6, 0, 1);
  if (s.a > 0) {
    if (!s.fill) { s.fill = shadeCopies(e.refs, shadeFill, e); s.seen = shadeCopies(e.refs, shadeSeen, e); }
    var c = partColor(clamp(e.hp / e.maxHp, 0.01, 1)), k = c.charAt(0) === "#" ? [93, 217, 74] : c.match(/\d+/g);
    k = [0, 1, 2].map(function (i) { return Math.pow(k[i] / 255, 2.2); }); /* obraz sa farbí až v postprocese */
    s.tint.set(k[0], k[1], k[2], s.a * (e === G.target ? 0.75 : 0.5));
  }
  if (s.fill) { showShade(s.fill, s.a > 0); showShade(s.seen, s.a > 0 && !e.unseen); }
  return s.hid;
}
/* spoločné masky len vtedy, keď je čo kresliť */
scene.onBeforeRenderObservable.add(function () {
  var on = !!G && G.enemies.some(function (e) { return e.shade && e.shade.a > 0; });
  shadeQuad.setEnabled(on);
  if (on) {
    var pr = camera.getProjectionMatrix().m;
    [shadeEye, shadeSeen].forEach(function (m) { m.setVector2("pz", new B.Vector2(pr[10], pr[14])); });
    if (!playerRefs.shade) playerRefs.shade = shadeCopies(playerRefs, shadeSeen, null);
  }
  if (playerRefs && playerRefs.shade) showShade(playerRefs.shade, on);
});

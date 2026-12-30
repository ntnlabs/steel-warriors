/* ============================================================
   STEEL LEGION '89 — js/engine.js
   Motor a scéna: Babylon engine, kamera, svetlá, tiene, post-processing.
   Klasický skript (globálny rozsah), poradie načítania určuje
   index.html. Texty pre hráča sú v assets/i18n/sk.js (T.*).
   ============================================================ */
"use strict";
var errBox = document.getElementById("errBox");
function showErr(msg) { errBox.textContent = msg; errBox.classList.remove("hidden"); }
window.addEventListener("error", function (e) { showErr(T.err_prefix + (e.message || e.type)); });
window.addEventListener("unhandledrejection", function (e) { showErr(T.err_prefix + (e.reason && e.reason.message || e.reason)); });

var B = window.BABYLON;
/* Zhasnuté reflektory a záblesk ostávajú v scéne s nulovou silou (player-view.js)
   a shader by ich aj tak počítal v každom bode obrazu. Takto ich preskočí. */
(function skipDarkLights() {
  var store = B.ShaderStore.IncludesShadersStore, src = store.lightFragment;
  var lamp = "\n#if (defined(SPOTLIGHT{X}) || defined(POINTLIGHT{X})) && !defined(SHADOWONLY)\n";
  var head = src.indexOf("\n", src.indexOf("#define CUSTOM_LIGHT{X}_COLOR")), tail = src.lastIndexOf("#endif");
  if (head < 0 || tail < 0) return;
  store.lightFragment = src.slice(0, head) + lamp + "if (dot(diffuse{X}.rgb, vec3(1.)) > 0.) {\n#endif\n"
    + src.slice(head + 1, tail) + lamp + "} else { aggShadow += 1.; numLights += 1.; }\n#endif\n" + src.slice(tail);
})();
var canvas = document.getElementById("renderCanvas");
var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* hrany vyhladí FXAA v pipe nižšie; vyhladzovať ešte aj plátno by grafiku len brzdilo */
var engine = new B.Engine(canvas, false, { preserveDrawingBuffer: true, stencil: true, powerPreference: "high-performance" });
var dpr = Math.min(window.devicePixelRatio || 1, 1.25);
if (dpr > 1) engine.setHardwareScalingLevel(1 / dpr);
var scene = new B.Scene(engine);
/* Babylon má predvolene preventDefaultOnPointerDown/Up = true: InputManager
   na plátne zruší pointerdown/pointerup, čím prehliadač potlačí kompatibilné
   mousedown/mouseup — myš potom vôbec nestrieľa ani neaktivuje zachytenie.
   Hra si myš obsluhuje sama, takže Babylonu rušenie zakážeme. */
scene.preventDefaultOnPointerDown = false;
scene.preventDefaultOnPointerUp = false;
scene.clearColor = new B.Color4(0.36, 0.24, 0.18, 1);
scene.fogMode = B.Scene.FOGMODE_EXP2;
scene.fogDensity = 0.0016;
scene.fogColor = new B.Color3(0.48, 0.30, 0.20);
scene.ambientColor = new B.Color3(0.44, 0.40, 0.36);

var camera = new B.FreeCamera("cam", new B.Vector3(0, 6.8, -18.5), scene);
var VIEW_FAR = 1500;
camera.minZ = 0.08; camera.maxZ = VIEW_FAR; camera.fov = 1.08;
scene.activeCamera = camera;

/* ---------- environment reflections (procedural sunset) ---------- */
try {
  var ec = document.createElement("canvas"); ec.width = 512; ec.height = 256;
  var ex = ec.getContext("2d");
  var g = ex.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#2c3e5e"); g.addColorStop(0.42, "#8a5a44");
  g.addColorStop(0.52, "#ffb066"); g.addColorStop(0.58, "#5e4230"); g.addColorStop(1, "#241a12");
  ex.fillStyle = g; ex.fillRect(0, 0, 512, 256);
  var sg = ex.createRadialGradient(360, 128, 4, 360, 128, 90);
  sg.addColorStop(0, "rgba(255,230,190,1)"); sg.addColorStop(0.25, "rgba(255,170,90,.75)"); sg.addColorStop(1, "rgba(255,150,70,0)");
  ex.fillStyle = sg; ex.fillRect(0, 0, 512, 256);
  if (B.EquirectangularReflectionTexture) {
    scene.environmentTexture = new B.EquirectangularReflectionTexture(ec.toDataURL(), scene, 256);
    scene.environmentIntensity = 1.18;
  }
} catch (e) { /* reflections are a bonus */ }

/* ---------- lights & shadows ---------- */
var hemi = new B.HemisphericLight("hemi", new B.Vector3(0.3, 1, 0.2), scene);
hemi.intensity = 0.45;
hemi.diffuse = new B.Color3(1.0, 0.82, 0.66);
hemi.groundColor = new B.Color3(0.38, 0.28, 0.20);

var sun = new B.DirectionalLight("sun", new B.Vector3(-0.55, -0.62, 0.45), scene);
sun.position = new B.Vector3(55, 62, -45);
sun.intensity = 2.6;
sun.diffuse = new B.Color3(1.0, 0.72, 0.48);
sun.specular = new B.Color3(1.0, 0.85, 0.65);
sun.autoCalcShadowZBounds = true;
var shadows = new B.ShadowGenerator(window.innerWidth < 900 ? 1024 : 1536, sun);
try { sun.autoUpdateExtends = false; sun.orthoLeft = -95; sun.orthoRight = 95; sun.orthoTop = 95; sun.orthoBottom = -95; sun.shadowMinZ = 20; sun.shadowMaxZ = 520; } catch (e) {}
/* PCF: rozmazaný exponenciálny filter (ESM) tiene mechov na teréne úplne zmazal */
shadows.usePercentageCloserFiltering = true;
shadows.filteringQuality = window.innerWidth < 900 ? B.ShadowGenerator.QUALITY_LOW : B.ShadowGenerator.QUALITY_MEDIUM;
shadows.bias = 0.0006; shadows.normalBias = 0.02;
shadows.setDarkness(0.1);

/* camera-side fill so the side facing the player (incl. the mech's front,
   which the sun never reaches) never falls into a black silhouette;
   its direction follows the camera every frame */
var fill = new B.DirectionalLight("fill", new B.Vector3(0, -0.4, 1), scene);
fill.intensity = 1.2;
fill.diffuse = new B.Color3(1.0, 0.88, 0.74);
fill.specular = new B.Color3(0.35, 0.32, 0.28);

var glow = new B.GlowLayer("glow", scene);
glow.intensity = 0.26;
glow.isEnabled = false; /* zapne ho checkQuality po rozbehu hry */

var renderPipe = null;
try {
  var pipe = new B.DefaultRenderingPipeline("pipe", true, scene, [camera]);
  renderPipe = pipe;
  pipe.bloomEnabled = false; pipe.bloomThreshold = 0.72; /* zapne ho checkQuality */ pipe.bloomWeight = 0.22; pipe.bloomKernel = 32;
  pipe.fxaaEnabled = true;
  pipe.imageProcessing.toneMappingEnabled = true;
  pipe.imageProcessing.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
  pipe.imageProcessing.exposure = 1.04;
  pipe.imageProcessing.contrast = 1.08;
} catch (e) { /* post-processing is a bonus */ }


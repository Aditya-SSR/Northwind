import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { applyReveal } from "./reveal";
import { buildNX900 } from "./airliner-engine";
import { createPlume } from "./rocket-plume";

const LENGTH = 10;
// Source model ("regional jet", CC0): nose +X, wings along Z, Y up, length ~30.45.
const SRC = { halfLength: 15.2249, axisY: 3.55, engineY: 3.63, engineX: -8.5, engineZ: 2.59 };
const HULL = 0xe8ebef;
const GRAPHITE = 0x2a2e35;

const norm = (name) => name.replace(/_/g, " ");
const HIDE = [
  /^Main (wheel|oleo|through|torque|seated|diagonal)/,
  /^Main gear (finite door|door seated)/,
  /^(Finite )?[Nn]ose (wheel|fork|oleo|through|drag|well door|gear)/,
  /^Turbofan -?1 (fan blade|exhaust|rear stator|seated rotating|tapered fan spinner)/,
];
const COWL = [/finite open nacelle/, /rounded metallic intake rim/, /Rear engine structural pylon/];

/**
 * Northwind airliner with twin NX-900 turbofans. Airframe = stripped/re-skinned
 * regional-jet GLB (landing gear and original engine internals removed), engines
 * are fully procedural. The nacelle cowlings dissolve to reveal them.
 */
export async function createAirliner(opts = {}) {
  const { url = "/models/airliner-v1.glb" } = opts;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const s = LENGTH / (SRC.halfLength * 2);

  const root = new THREE.Group();
  root.name = "NorthwindAirliner";
  const holder = new THREE.Group();
  holder.rotation.y = -Math.PI / 2; // source +X (nose) -> +Z
  holder.scale.setScalar(s);
  const air = gltf.scene;
  air.position.set(0, -SRC.axisY, 0);
  holder.add(air);
  root.add(holder);

  // ---- materials (original textures/livery stripped) --------------------
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: HULL,
    roughness: 0.48,
    metalness: 0.03,
    clearcoat: 0.45,
    clearcoatRoughness: 0.32,
  });
  const hullDark = new THREE.MeshStandardMaterial({ color: 0xcdd2d8, roughness: 0.5, metalness: 0.15 });
  const graphiteMat = new THREE.MeshPhysicalMaterial({ color: 0x3d434c, roughness: 0.42, metalness: 0.3, clearcoat: 0.3 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xaeb4bc, roughness: 0.3, metalness: 1 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a0d12,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
  });
  const fuselageMat = hullMat.clone();
  patchCheatLine(fuselageMat);
  const owned = [hullMat, hullDark, graphiteMat, steelMat, glassMat, fuselageMat];

  const matFor = (m, mesh) => {
    const n = (m.name || "").toLowerCase();
    if (/lofted fuselage/i.test(norm(mesh.name))) return fuselageMat;
    if (n.includes("glazing")) return glassMat;
    if (n.includes("blue")) return graphiteMat; // tail fin: graphite instead of livery blue
    if (n.includes("black")) return graphiteMat;
    if (n.includes("steel")) return steelMat;
    if (n.includes("aluminium")) return hullDark;
    if (n.includes("red optical") || n.includes("green navigation")) return m; // regulatory nav lenses, kept
    return hullMat;
  };

  const cowl = new THREE.Group();
  cowl.name = "cowling";
  const doomed = [];
  const moveToCowl = [];
  const textures = new Set();
  const sourceMats = new Set();
  air.traverse((o) => {
    if (!o.isMesh) return;
    const nm = norm(o.name);
    if (HIDE.some((re) => re.test(nm))) {
      doomed.push(o);
      return;
    }
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const next = list.map((m) => {
      sourceMats.add(m);
      for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap", "transmissionMap"]) {
        if (m[k]) textures.add(m[k]);
      }
      return matFor(m, o);
    });
    o.material = Array.isArray(o.material) ? next : next[0];
    if (COWL.some((re) => re.test(nm))) {
      // intake rim is polished metal, nacelle/pylon stay hull coloured
      if (/intake rim/.test(nm)) o.material = steelMat;
      moveToCowl.push(o);
    }
  });
  doomed.forEach((o) => o.parent && o.parent.remove(o));
  doomed.forEach((o) => o.geometry && o.geometry.dispose());
  moveToCowl.forEach((o) => cowl.add(o));
  air.add(cowl);
  textures.forEach((t) => t.dispose());
  sourceMats.forEach((m) => {
    if (![...owned].includes(m)) m.dispose();
  });

  // ---- engines ----------------------------------------------------------
  const engines = new THREE.Group();
  engines.name = "NX-900";
  air.add(engines);
  const engA = buildNX900({ outwardPhi: Math.PI }); // source z = -2.59 -> root +X
  engA.group.position.set(SRC.engineX, SRC.engineY, -SRC.engineZ);
  const engB = buildNX900({ outwardPhi: 0 });
  engB.group.position.set(SRC.engineX, SRC.engineY, SRC.engineZ);
  engines.add(engA.group, engB.group);
  const engineList = [engA, engB];

  root.updateMatrixWorld(true);
  const toRoot = (eng, v) => v.clone().applyMatrix4(eng.lathe.matrixWorld);

  const anchor = new THREE.Object3D();
  anchor.position.copy(engA.group.position).add(new THREE.Vector3(-0.1, 0, 0));
  air.add(anchor);

  // ---- faint exhaust shimmer --------------------------------------------
  const plumes = engineList.map((e, i) => {
    const pl = createPlume({ radius: 0.034, length: 1.7, seed: 0.5 + i });
    pl.group.position.copy(toRoot(e, e.anchorsLathe.exhaust));
    root.add(pl.group);
    return pl;
  });

  // ---- reveal: dissolve the nacelle cowlings (+ pylons) ------------------
  const reveal = applyReveal(cowl, {
    axis: [0, 0, 1],
    range: [-3.34, -2.2],
    root,
    noiseScale: 5,
    mix: 0.6,
    edgeWidth: 0.09,
    edgeIntensity: 4,
  });

  const labels = [
    { name: "Fan", position: toRoot(engA, engA.anchorsLathe.fan), text: "20 swept titanium blades, 2.4 m class" },
    { name: "Compressor", position: toRoot(engA, engA.anchorsLathe.compressor), text: "6-stage axial compressor" },
    { name: "Combustor", position: toRoot(engA, engA.anchorsLathe.combustor), text: "Annular combustor, 16 injectors" },
    { name: "Turbine", position: toRoot(engA, engA.anchorsLathe.turbine), text: "3-stage high-pressure turbine" },
  ];

  return {
    root,
    engine: engines,
    engineAnchor: anchor,
    length: LENGTH,
    labels,
    setReveal(p) {
      reveal.setProgress(p);
    },
    setThrust(p) {
      const k = THREE.MathUtils.clamp(p, 0, 1);
      engineList.forEach((e) => e.setThrust(k));
      plumes.forEach((pl) => pl.setThrust(k * 0.28));
    },
    update(dt, t) {
      reveal.update();
      engineList.forEach((e) => e.update(dt, t));
      plumes.forEach((pl) => pl.update(t));
    },
    dispose() {
      reveal.dispose();
      engineList.forEach((e) => e.dispose());
      plumes.forEach((pl) => pl.dispose());
      owned.forEach((m) => m.dispose());
      air.traverse((o) => o.geometry && o.geometry.dispose());
    },
  };
}

/** Subtle Northwind-orange cheat line along the fuselage flanks (source-space coords). */
function patchCheatLine(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSrcPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSrcPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSrcPos;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
float nwLine = 0.0;
{
  float side = smoothstep(0.9, 1.2, abs(vSrcPos.z));
  float inY = 1.0 - smoothstep(0.03, 0.05, abs(vSrcPos.y - 3.43));
  float inX = smoothstep(-12.0, -10.5, vSrcPos.x) * (1.0 - smoothstep(11.0, 12.5, vSrcPos.x));
  nwLine = side * inY * inX;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.075, 0.0), nwLine);
}`
      )
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.3, 0.0) * nwLine * 0.35;");
  };
  mat.customProgramCacheKey = () => "northwind-airliner-fuselage";
}

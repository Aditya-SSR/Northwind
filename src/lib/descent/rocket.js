import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { applyReveal } from "./reveal";
import { buildAurora } from "./rocket-engine";
import { createVacuumPlume, createPlumeGlowTexture } from "./rocket-vacuum-plume";
import { createPlume } from "./rocket-plume";

const LENGTH = 10;
// Source model (NASA Saturn V, Y-up). Axis of the stack is x=0, z=0.74.
const SRC = { yMin: -0.14089, yMax: 12.84592, axisX: 0, axisZ: 0.74 };
const HULL = 0xe8ebef;
const GRAPHITE = 0x2a2e35;

/**
 * Northwind rocket "NX-X1 Aurora". Hull = stripped/re-skinned Saturn V shell,
 * engine = fully procedural 5-bell cluster, plume = additive shader shells.
 */
export async function createRocket(opts = {}) {
  const { url = "/models/rocket-v1.glb" } = opts;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);

  const s = LENGTH / (SRC.yMax - SRC.yMin);
  const zExit = -LENGTH / 2;

  const root = new THREE.Group();
  root.name = "NorthwindRocket";
  const shell = new THREE.Group();
  shell.name = "rocket-shell";
  root.add(shell);

  // ---- hull: strip textures/branding, hide source engines -------------
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: HULL,
    roughness: 0.52,
    metalness: 0.04,
    clearcoat: 0.35,
    clearcoatRoughness: 0.4,
  });
  const graphiteMat = new THREE.MeshStandardMaterial({ color: GRAPHITE, roughness: 0.55, metalness: 0.35 });
  const toRemove = [];
  const srcMaterials = new Set();
  const srcTextures = new Set();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    // the source F-1 engines (polySurf*) are replaced by our own cluster
    if (/^polySurf/i.test(o.name) || /^polySurf/i.test(o.parent?.name || "")) {
      toRemove.push(o);
      return;
    }
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const next = list.map((m) => {
      srcMaterials.add(m);
      for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap"]) if (m[k]) srcTextures.add(m[k]);
      return hullMat;
    });
    o.material = Array.isArray(o.material) ? next : next[0];
    // gltf geometry has uvs for the stripped livery; drop them so no texture can sneak back
    o.geometry.deleteAttribute("uv");
    o.geometry.deleteAttribute("uv1");
    o.castShadow = o.receiveShadow = false;
  });
  toRemove.forEach((o) => o.parent && o.parent.remove(o));
  srcTextures.forEach((t) => t.dispose());
  srcMaterials.forEach((m) => m.dispose());

  const holder = new THREE.Group();
  holder.rotation.x = Math.PI / 2; // source +Y (nose) -> +Z
  holder.scale.setScalar(s);
  gltf.scene.position.set(-SRC.axisX, -(SRC.yMin + SRC.yMax) / 2, -SRC.axisZ);
  holder.add(gltf.scene);
  shell.add(holder);


  // ---- engine ---------------------------------------------------------
  const aurora = buildAurora({ zExit });
  const engine = aurora.group;
  root.add(engine);
  const engineAnchor = aurora.anchor;

  // ---- plumes (vacuum: no smoke, no shock diamonds; see rocket-vacuum-plume.js) --
  const glowTex = createPlumeGlowTexture();
  const plumes = aurora.bellPositions.map((pos, i) => {
    const pl = createVacuumPlume({ radius: aurora.bellExitRadius, length: i === 0 ? 8.5 : 7.5, seed: i * 0.37, glowTex });
    pl.group.position.copy(pos);
    root.add(pl.group);
    return pl;
  });
  // red-orange flame cores with shock-diamond beads (the original look) burn out of every bell; the
  // wide blue-white vacuum halo above expands beyond them, so the flame reads as the hot heart of the plume
  const flames = aurora.bellPositions.map((pos, i) => {
    const fl = createPlume({ radius: aurora.bellExitRadius * 1.25, length: i === 0 ? 6.4 : 5.6, seed: i * 0.37 + 0.2 });
    fl.group.position.copy(pos);
    root.add(fl.group);
    return fl;
  });
  const burn = { k: 0, prev: 0, flare: 0 };

  // ---- reveal: dissolve the aft skin to expose the cluster -------------
  const reveal = applyReveal(shell, {
    axis: [0, 0, 1],
    range: [zExit - 0.1, -2.35],
    root,
    noiseScale: 1.7,
    mix: 0.6,
    edgeWidth: 0.09,
  });

  patchSkin(shell, s);

  const labels = [
    { name: "NX-X1 Aurora", position: aurora.anchors.nozzle.clone(), text: "5 x regeneratively cooled bell nozzles" },
    { name: "Turbopump", position: aurora.anchors.turbopump.clone().add(new THREE.Vector3(0, 0, 0.1)), text: "Staged-combustion oxidiser pump" },
    { name: "Manifold", position: aurora.anchors.manifold.clone(), text: "Propellant feed + injector manifold" },
    { name: "Gimbal actuator", position: aurora.anchors.gimbal.clone(), text: "Dual-axis thrust vectoring" },
  ];

  return {
    root,
    engine,
    engineAnchor,
    length: LENGTH,
    labels,
    setReveal(p) {
      reveal.setProgress(p);
    },
    setThrust(p) {
      const k = THREE.MathUtils.clamp(p, 0, 1);
      aurora.setThrust(k);
      plumes.forEach((pl) => pl.setThrust(k));
      flames.forEach((fl) => fl.setThrust(k));
    },
    update(dt, t) {
      reveal.update();
      aurora.update(dt, t);
      plumes.forEach((pl) => pl.update(t));
      flames.forEach((fl) => fl.update(t));
    },
    dispose() {
      reveal.dispose();
      aurora.dispose();
      plumes.forEach((pl) => pl.dispose());
      flames.forEach((fl) => fl.dispose());
      glowTex.dispose();
      hullMat.dispose();
      graphiteMat.dispose();
      gltf.scene.traverse((o) => o.geometry && o.geometry.dispose());
    },
  };
}

/**
 * Adds machined panel seams, per-panel tone variation, graphite hoop bands and
 * a fine orange line to the (already reveal-patched) hull materials. All of it
 * is computed in rocket-local space from the reveal helper's world-position
 * varying, so it needs no UVs and hugs the surface exactly.
 */
function patchSkin(shell, s) {
  const zOf = (y) => ((y - (SRC.yMin + SRC.yMax) / 2) * s).toFixed(4);
  const bands = [
    [2.05, 2.3, 2.34, 2.38],
    [4.42, 4.64, 4.68, 4.71],
    [7.2, 7.42, 7.46, 7.49],
  ];
  const bandGlsl = bands
    .map(
      ([g0, g1, o0, o1]) =>
        `nwBand = max(nwBand, smoothstep(${zOf(g0)}, ${zOf(g0 + 0.01)}, rq.z) * (1.0 - smoothstep(${zOf(g1 - 0.01)}, ${zOf(g1)}, rq.z)));
  nwOrange = max(nwOrange, step(${zOf(o0)}, rq.z) * step(rq.z, ${zOf(o1)}));`
    )
    .join("\n  ");
  const color = `
float nwOrange = 0.0;
{
  vec3 rq = (uRevealInv * vec4(vRevealWorld, 1.0)).xyz;
  float rr = length(rq.xy);
  float onBarrel = smoothstep(0.43, 0.46, rr) * (1.0 - smoothstep(0.525, 0.55, rr));
  float ang = atan(rq.y, rq.x) / 6.2831853;
  float aa = ang * 24.0;
  float dx = abs(fract(aa + 0.5) - 0.5);
  float zz = rq.z * 1.15;
  float dz = abs(fract(zz + 0.5) - 0.5);
  float seam = (1.0 - smoothstep(0.012, 0.03, dx)) + (1.0 - smoothstep(0.006, 0.016, dz)) * 0.8;
  vec2 cell = vec2(floor(aa + 0.5), floor(zz + 0.5));
  float tone = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
  float nwBand = 0.0;
  ${bandGlsl}
  diffuseColor.rgb *= 1.0 + (tone - 0.5) * 0.045 * onBarrel;
  diffuseColor.rgb *= 1.0 - clamp(seam, 0.0, 1.0) * 0.22 * onBarrel;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.026, 0.034), nwBand * onBarrel);
  nwOrange *= onBarrel;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.07, 0.0), nwOrange);
}`;
  shell.traverse((o) => {
    if (!o.isMesh) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    list.forEach((m) => {
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (shader, renderer) => {
        prev(shader, renderer);
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <color_fragment>", "#include <color_fragment>" + color)
          .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.35, 0.0) * nwOrange * 2.2;");
      };
      m.customProgramCacheKey = () => "northwind-reveal-rocket-skin";
      m.needsUpdate = true;
    });
  });
}

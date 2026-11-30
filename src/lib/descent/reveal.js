import * as THREE from "three";

/**
 * Shared "skin peel" shader used by every vehicle.
 *
 * Patches every MeshStandard/Physical material under `shell` so that a region
 * of the hull dissolves away (noise + sweep along an axis) with a glowing
 * Northwind-orange burn edge, exposing whatever lives inside (the engine).
 * Back faces are painted a dark "inner hull" colour so the hollow shell reads
 * as a solid cut-away.
 *
 * Usage:
 *   const reveal = applyReveal(shellGroup, { axis: [0,0,1], range: [-4,-1] });
 *   reveal.setProgress(0.5);   // 0 = intact, 1 = fully dissolved in range
 *   reveal.update();           // call once per frame (root moves in world space)
 *
 * Apply it ONLY to the hull/shell, never to the engine group.
 */
export function applyReveal(shell, opts = {}) {
  const {
    axis = [0, 0, 1], // direction (in `root` local space) the sweep travels along
    range = [-5, 5], // [min, max] of dot(localPos, axis) that can dissolve
    noiseScale = 1.4,
    mix = 0.55, // 0 = pure noise order, 1 = pure sweep order along the axis
    edgeWidth = 0.08,
    edgeColor = 0xff5a00,
    edgeIntensity = 5.0,
    innerColor = 0x0b0d10,
    root = shell, // object whose local space `axis` and `range` live in
  } = opts;

  const uniforms = {
    uRevealP: { value: 0 },
    uRevealAxis: { value: new THREE.Vector3(...axis).normalize() },
    uRevealRange: { value: new THREE.Vector2(range[0], range[1]) },
    uRevealInv: { value: new THREE.Matrix4() },
    uRevealNoise: { value: noiseScale },
    uRevealMix: { value: mix },
    uRevealEdge: { value: edgeWidth },
    uRevealEdgeColor: { value: new THREE.Color(edgeColor) },
    uRevealEdgeI: { value: edgeIntensity },
    uRevealInner: { value: new THREE.Color(innerColor) },
  };

  const materials = new Set();

  shell.traverse((obj) => {
    if (!obj.isMesh) return;
    const list = Array.isArray(obj.material) ? obj.material : [obj.material];
    const next = list.map((m) => {
      if (!m || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial)) return m;
      const mat = m.clone();
      mat.side = THREE.DoubleSide;
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);

        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vRevealWorld;")
          .replace(
            "#include <project_vertex>",
            "#include <project_vertex>\nvRevealWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;"
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            `#include <common>
uniform float uRevealP;
uniform vec3 uRevealAxis;
uniform vec2 uRevealRange;
uniform mat4 uRevealInv;
uniform float uRevealNoise;
uniform float uRevealMix;
uniform float uRevealEdge;
uniform vec3 uRevealEdgeColor;
uniform float uRevealEdgeI;
uniform vec3 uRevealInner;
varying vec3 vRevealWorld;
float rvHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rvNoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(rvHash(i + vec3(0,0,0)), rvHash(i + vec3(1,0,0)), f.x), mix(rvHash(i + vec3(0,1,0)), rvHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(rvHash(i + vec3(0,0,1)), rvHash(i + vec3(1,0,1)), f.x), mix(rvHash(i + vec3(0,1,1)), rvHash(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}`
          )
          .replace(
            "#include <clipping_planes_fragment>",
            `#include <clipping_planes_fragment>
float rvEdge = 0.0;
if (uRevealP > 0.0) {
  vec3 rp = (uRevealInv * vec4(vRevealWorld, 1.0)).xyz;
  float t = dot(rp, uRevealAxis);
  if (t > uRevealRange.x && t < uRevealRange.y) {
    float s = (t - uRevealRange.x) / (uRevealRange.y - uRevealRange.x);
    float n = rvNoise(rp * uRevealNoise) * 0.6 + rvNoise(rp * uRevealNoise * 2.7) * 0.4;
    float d = mix(n, s, uRevealMix);
    float thr = uRevealP * (1.0 + uRevealEdge);
    if (d < thr - uRevealEdge) discard;
    rvEdge = 1.0 - clamp((d - (thr - uRevealEdge)) / uRevealEdge, 0.0, 1.0);
    if (uRevealP >= 1.0) rvEdge = 0.0;
  }
}`
          )
          .replace(
            "#include <color_fragment>",
            `#include <color_fragment>
if (uRevealP > 0.0 && !gl_FrontFacing) diffuseColor.rgb = uRevealInner;`
          )
          .replace(
            "#include <emissivemap_fragment>",
            `#include <emissivemap_fragment>
totalEmissiveRadiance += uRevealEdgeColor * rvEdge * uRevealEdgeI;`
          );
      };
      mat.customProgramCacheKey = () => "northwind-reveal";
      materials.add(mat);
      return mat;
    });
    obj.material = Array.isArray(obj.material) ? next : next[0];
  });

  return {
    uniforms,
    setProgress(p) {
      uniforms.uRevealP.value = THREE.MathUtils.clamp(p, 0, 1);
    },
    /** Call once per frame (after the vehicle's world matrix is current). */
    update() {
      root.updateWorldMatrix(true, false);
      uniforms.uRevealInv.value.copy(root.matrixWorld).invert();
    },
    dispose() {
      materials.forEach((m) => m.dispose());
    },
  };
}

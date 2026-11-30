import * as THREE from "three";

/**
 * Vacuum exhaust plume of one nozzle (methalox, exosphere).
 *
 * Physics (why it looks like this):
 *  - No ambient pressure: the exhaust is not confined, it expands almost
 *    ballistically, so the cone is very wide right at the nozzle (edge half-angle
 *    30-60 deg) and keeps widening. There is no recompression, hence NO shock
 *    diamonds, and there is no air to condense into smoke or vapour, so NO smoke.
 *  - Methane/LOX burns nearly soot-free: a bright blue-white core with only a
 *    faint warm fringe where it is thinnest.
 *  - Density (and so brightness) of freely expanding gas falls roughly with 1/r^2.
 *  - A few ice / particulate glints catch the sunlight in the expanding gas.
 *
 * The plume runs toward -Z from its origin (the nozzle exit plane).
 */

const vacVert = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying float vA;
varying vec3 vP;
varying float vDepth;
void main(){
  vA = uv.y;
  vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const vacFrag = /* glsl */ `
uniform float uTime;
uniform float uThrust;
uniform float uFlare;
uniform float uLayer;     // 0 halo, 1 cone, 2 core
uniform float uLen;
uniform float uRs;        // length scale of the 1/r^2 falloff
uniform float uGain;
uniform float uSeed;
uniform vec3 uHot;
uniform vec3 uMid;
uniform vec3 uEdge;
uniform vec2 uNear;       // view-depth range over which the shell fades in (camera inside the plume sees nothing)
varying float vDepth;
varying vec3 vN;
varying vec3 vV;
varying float vA;
varying vec3 vP;
float h31(vec3 p){ p = fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){
  vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);
}
void main(){
  float ndv = abs(dot(normalize(vN), normalize(vV)));
  float a = vA;
  float d = a * uLen;                                     // distance from the nozzle (world units)
  // translucent volume: densest where the view ray passes through its middle
  float soft = pow(ndv, mix(1.1, 2.6, uLayer * 0.5));
  // 1/r^2 expansion, forced to zero at the open tail
  float fall = 1.0 / (1.0 + (d / uRs) * (d / uRs));
  fall *= 1.0 - smoothstep(0.45, 1.0, a);
  float head = smoothstep(0.0, 0.02, a);
  // radial streaks carried outward by the flow (continuous: unit direction, not an angle)
  vec2 dir = normalize(vP.xy + 1e-5);
  float flow = uTime * (5.0 + 4.0 * uThrust);
  float n = vn(vec3(dir * 3.2, d * 0.9 - flow + uSeed * 9.0)) * 0.6 + vn(vec3(dir * 7.0, d * 2.1 - flow * 1.4 + 3.0)) * 0.4;
  float streak = mix(0.8, 0.45 + 1.1 * n, 0.5 + 0.35 * (1.0 - uLayer * 0.5));
  // combustion pulse
  float pulse = 1.0 + 0.05 * sin(uTime * 47.0 + uSeed * 6.0) + 0.04 * sin(uTime * 23.0 + 1.3) + 0.02 * sin(uTime * 91.0);
  float I = fall * soft * head * streak * pulse * smoothstep(uNear.x, uNear.y, vDepth);
  float rim = 1.0 - ndv;
  vec3 col = mix(uMid, uHot, clamp(fall * 1.3 - 0.1, 0.0, 1.0));
  col = mix(col, uEdge, smoothstep(0.6, 1.0, rim) * 0.7 * (1.0 - uLayer * 0.5) * clamp(a * 3.0, 0.0, 1.0));
  float k = uThrust * (1.0 + uFlare * 0.9);
  gl_FragColor = vec4(col * I * k * uGain, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const sparkVert = /* glsl */ `
uniform float uTime;
uniform float uLen;
uniform float uR0;
uniform float uSize;
attribute vec4 aSeed;
varying float vAlpha;
void main(){
  float u = fract(aSeed.x + uTime * (0.05 + 0.09 * aSeed.y));
  float ang = aSeed.z * 6.2831853;
  float R = uR0 * (1.0 + 22.0 * pow(u, 0.5)) * (1.0 - 0.25 * u * u) * (0.25 + 0.7 * aSeed.w) * 1.5;
  vec3 p = vec3(cos(ang) * R, sin(ang) * R, -u * uLen);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * (0.6 + aSeed.y) / max(-mv.z, 0.1), 1.0, 5.0);
  float tw = pow(0.5 + 0.5 * sin(uTime * (3.0 + aSeed.y * 9.0) + aSeed.x * 40.0), 6.0);
  vAlpha = tw * (1.0 - u) * smoothstep(0.0, 0.08, u);
}`;

const sparkFrag = /* glsl */ `
uniform float uThrust;
varying float vAlpha;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float r = dot(c, c) * 4.0;
  float a = smoothstep(1.0, 0.0, r) * vAlpha * uThrust;
  gl_FragColor = vec4(vec3(0.75, 0.88, 1.0) * a * 1.6, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function vacShell(r0, length, wide, close, curve, segs = 40) {
  const pts = [];
  const n = 40;
  for (let i = 0; i <= n; i++) {
    const a = i / n;
    const r = r0 * (1 + wide * Math.pow(a, curve)) * (1 - close * a * a);
    pts.push(new THREE.Vector2(Math.max(r, 0.0001), -a * length));
  }
  const geo = new THREE.LatheGeometry(pts, segs);
  geo.rotateX(Math.PI / 2); // plume runs toward -Z; lathe uv.y == normalised distance
  return geo;
}

/** Soft radial glow sprite texture; share one between all nozzles of a cluster. */
export function createPlumeGlowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.12, "rgba(255,255,255,0.7)");
  grd.addColorStop(0.4, "rgba(255,255,255,0.14)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createVacuumPlume({ radius = 0.15, length = 7.5, seed = 0, glowTex } = {}) {
  const group = new THREE.Group();
  const mats = [];
  const shells = [];
  const make = (layer, r, len, wide, close, curve, rs, gain, hot, mid, edge, near) => {
    const mat = new THREE.ShaderMaterial({
      vertexShader: vacVert,
      fragmentShader: vacFrag,
      uniforms: {
        uTime: { value: 0 },
        uThrust: { value: 0 },
        uFlare: { value: 0 },
        uLayer: { value: layer },
        uLen: { value: len },
        uRs: { value: rs },
        uGain: { value: gain },
        uSeed: { value: seed },
        uHot: { value: new THREE.Color(...hot) },
        uMid: { value: new THREE.Color(...mid) },
        uEdge: { value: new THREE.Color(...edge) },
        uNear: { value: new THREE.Vector2(...near) },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    mats.push(mat);
    const mesh = new THREE.Mesh(vacShell(r, len, wide, close, curve), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    group.add(mesh);
    shells.push(mesh);
  };
  // hot red-orange at the bell exit (the flame), cooling into a pale blue-white expanding halo
  make(0, radius, length, 22, 0.15, 0.5, 0.8, 0.24, [0.55, 0.7, 1.0], [0.22, 0.36, 0.95], [1.0, 0.5, 0.2], [3, 14]);
  make(1, radius * 0.95, length * 0.9, 10, 0.3, 0.5, 1.2, 0.24, [1.0, 0.5, 0.26], [0.3, 0.55, 1.1], [1.0, 0.55, 0.25], [2, 8]);
  make(2, radius * 0.5, length * 0.7, 1.2, 0.5, 0.7, 2.2, 0.55, [1.0, 0.58, 0.24], [0.55, 0.78, 1.25], [0.6, 0.8, 1.2], [0.8, 3]);

  // drifting ice / particulate glints
  const N = 180;
  const seeds = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) seeds[i] = Math.random();
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  sparkGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  const sparkMat = new THREE.ShaderMaterial({
    vertexShader: sparkVert,
    fragmentShader: sparkFrag,
    uniforms: {
      uTime: { value: 0 },
      uThrust: { value: 0 },
      uLen: { value: length },
      uR0: { value: radius },
      uSize: { value: 38 },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  sparks.renderOrder = 11;
  group.add(sparks);

  // nozzle bloom: tight white-blue core + wide soft halo so the flame reads from far away
  const ownTex = !glowTex;
  const tex = glowTex || createPlumeGlowTexture();
  const mkGlow = (color, scale, z) => {
    const m = new THREE.SpriteMaterial({ map: tex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, toneMapped: false });
    const s = new THREE.Sprite(m);
    s.scale.setScalar(scale);
    s.position.z = z;
    s.renderOrder = 12;
    group.add(s);
    return s;
  };
  const glowCore = mkGlow(new THREE.Color(1.0, 0.55, 0.26), radius * 5.5, -radius * 0.8);
  const glowHalo = mkGlow(new THREE.Color(0.35, 0.5, 1.0), radius * 14, -radius * 6);

  let thrust = 0;
  let flare = 0;
  const apply = () => {
    const k = THREE.MathUtils.clamp(thrust, 0, 1);
    group.visible = k > 0.005;
    const k15 = Math.pow(k, 1.25);
    mats.forEach((m) => {
      m.uniforms.uThrust.value = k15;
      m.uniforms.uFlare.value = flare;
    });
    sparkMat.uniforms.uThrust.value = k15;
    // a throttled vacuum plume is shorter, dimmer and a little narrower
    const len = 0.3 + 0.7 * k;
    const wid = 0.55 + 0.45 * k + flare * 0.15;
    shells.forEach((s) => s.scale.set(wid, wid, len * (1 + flare * 0.1)));
    glowCore.material.opacity = Math.min(1, k * 1.2) * (0.85 + flare * 0.5);
    glowHalo.material.opacity = Math.min(1, k * 1.2) * (0.14 + flare * 0.2);
    glowHalo.scale.setScalar(radius * 14 * (0.7 + 0.3 * k));
    sparkMat.uniforms.uLen.value = length * len;
  };
  apply();

  return {
    group,
    setThrust(p) {
      thrust = p;
      apply();
    },
    /** transient throttle-up flare 0..1 */
    setFlare(f) {
      flare = f;
      apply();
    },
    update(t) {
      mats.forEach((m) => (m.uniforms.uTime.value = t));
      sparkMat.uniforms.uTime.value = t;
    },
    dispose() {
      shells.forEach((s) => s.geometry.dispose());
      sparkGeo.dispose();
      mats.forEach((m) => m.dispose());
      sparkMat.dispose();
      glowCore.material.dispose();
      glowHalo.material.dispose();
      if (ownTex) tex.dispose();
    },
  };
}

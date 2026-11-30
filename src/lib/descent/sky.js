import * as THREE from "three";
import { createNoiseVolume } from "./sky-noise";
import { createEarth, EARTH_R, ATMO_H } from "./sky-earth";
import { createCloudDeck } from "./sky-clouds";
import { createStars } from "./sky-stars";
import { createGlowVeil } from "./sky-glow";

/**
 * Environment for the descent: colour script, sky dome, stars, Earth (NASA Blue
 * Marble + atmosphere + cloud shell, see sky-earth.js), the volumetric cloud
 * deck (sky-clouds.js, clouds2-style raymarch) and the PMREM environments.
 *
 * Everything here is driven by one number: global descent progress `p`.
 * `sampleScript(p)` is the single colour/lighting table; the director reads it
 * too (lights, fog) so the whole shot stays on one palette.
 *
 * Colours given as hex are DISPLAY colours (what the viewer sees after ACES
 * tone mapping + sRGB). They are inverted through the tone mapper once so the
 * final sky matches the Vanta palette exactly when the canvas fades out.
 */

/* -------------------------------------------------------------------------- */
/* ACES inversion (mirrors three's ACESFilmicToneMapping, exposure = 1)        */
/* -------------------------------------------------------------------------- */

const ACES_IN = [
  [0.59719, 0.35458, 0.04823],
  [0.076, 0.90834, 0.01566],
  [0.0284, 0.13383, 0.83777],
];
const ACES_OUT = [
  [1.60475, -0.53108, -0.07367],
  [-0.10208, 1.10813, -0.00605],
  [-0.00327, -0.07276, 1.07602],
];

function mul3(m, v, out) {
  out[0] = m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2];
  out[1] = m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2];
  out[2] = m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2];
  return out;
}

const _t0 = [0, 0, 0];
const _t1 = [0, 0, 0];
function acesForward(l, exposure, out) {
  const k = exposure / 0.6;
  _t0[0] = l[0] * k;
  _t0[1] = l[1] * k;
  _t0[2] = l[2] * k;
  mul3(ACES_IN, _t0, _t1);
  for (let i = 0; i < 3; i++) {
    const v = Math.max(_t1[i], 0);
    const a = v * (v + 0.0245786) - 0.000090537;
    const b = v * (0.983729 * v + 0.432951) + 0.238081;
    _t1[i] = a / b;
  }
  mul3(ACES_OUT, _t1, out);
  for (let i = 0; i < 3; i++) out[i] = Math.min(1, Math.max(0, out[i]));
  return out;
}

function solve3(a, b, c) {
  // Solve 3x3 A x = b with Cramer's rule; a = [[],[],[]]
  const det =
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
    a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
    a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  c[0] =
    inv *
    (b[0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
      a[0][1] * (b[1] * a[2][2] - a[1][2] * b[2]) +
      a[0][2] * (b[1] * a[2][1] - a[1][1] * b[2]));
  c[1] =
    inv *
    (a[0][0] * (b[1] * a[2][2] - a[1][2] * b[2]) -
      b[0] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
      a[0][2] * (a[1][0] * b[2] - b[1] * a[2][0]));
  c[2] =
    inv *
    (a[0][0] * (a[1][1] * b[2] - b[1] * a[2][1]) -
      a[0][1] * (a[1][0] * b[2] - b[1] * a[2][0]) +
      b[0] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]));
  return c;
}

/**
 * Linear scene-referred colour that, after ACES (exposure 1) and sRGB encode,
 * displays as `hex`. Returns a THREE.Color (linear).
 */
export function displayColor(hex) {
  const target = new THREE.Color(hex); // linear (display-referred, pre-OETF)
  const T = [target.r, target.g, target.b];
  let L = [T[0], T[1], T[2]];
  const f = [0, 0, 0];
  const f2 = [0, 0, 0];
  const d = [0, 0, 0];
  for (let it = 0; it < 24; it++) {
    acesForward(L, 1, f);
    const err = [T[0] - f[0], T[1] - f[1], T[2] - f[2]];
    if (Math.abs(err[0]) + Math.abs(err[1]) + Math.abs(err[2]) < 1e-5) break;
    // numeric Jacobian
    const J = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const h = 1e-4;
    for (let j = 0; j < 3; j++) {
      const Lh = [L[0], L[1], L[2]];
      Lh[j] += h;
      acesForward(Lh, 1, f2);
      for (let i = 0; i < 3; i++) J[i][j] = (f2[i] - f[i]) / h;
    }
    if (!solve3(J, err, d)) break;
    for (let i = 0; i < 3; i++) L[i] = Math.min(8, Math.max(0, L[i] + d[i] * 0.8));
  }
  return new THREE.Color(L[0], L[1], L[2]);
}

/* -------------------------------------------------------------------------- */
/* Colour script                                                               */
/* -------------------------------------------------------------------------- */

// Vanta clouds palette (the hand-off target)
export const VANTA = {
  sky: 0x68b8d7,
  cloud: 0xadc1de,
  shadow: 0x183550,
  sun: 0xff9919,
  glare: 0xff6633,
};

const COLOR_FIELDS = ["cloudTop", "cloudBot", "zen", "hor", "bel", "sunCol", "fillSky", "fillGround", "rimCol", "whiteHi", "whiteLo"];
const NUM_FIELDS = [
  "sunEl", // sun elevation (rad) above the horizon
  "sunDisc", // sun disc brightness in the dome
  "glare",
  "scatter",
  "sunI", // directional key intensity
  "fillI",
  "rimI",
  "env", // scene.environmentIntensity
  "envSet", // 0 space, 1 stratosphere, 2 gold
  "stars",
  "earth", // Earth visibility
  "atmo", // Rayleigh limb / aerial perspective strength
  "hazeK", // Earth distance haze
  "glow", // reentry glow
  "white", // whiteout
  "fog", // scene fog density (read by the director)
  "cloud", // volumetric cloud deck visibility
  "cover", // cloud deck coverage 0..1
  "shell", // Earth cloud shell visibility
  "horBand",
  "alt", // camera altitude above the Earth surface (world units at planet scale 1)
  "scale", // planet scale (the "plunge": Earth + atmosphere grow around the camera)
  "tilt", // degrees: tips the Earth towards -Z so the limb rises into frame (limb = dip(alt) - tilt)
  "air", // airglow layer strength (thin bright atmosphere rim / reentry band)
  "veil", // reentry plasma veil around the camera
  "lock", // 0 = Earth follows the camera, 1 = Earth sits under the cloud deck (world-fixed)
];

const D = (hex) => displayColor(hex);

const NUM_DEFAULT = {
  sunEl: 0.3, sunDisc: 3, glare: 0.5, scatter: 0, sunI: 3.4, fillI: 0.42, rimI: 1.6, env: 0.35, envSet: 0, stars: 1,
  earth: 1, atmo: 1, hazeK: 0.0002, glow: 0, white: 0, fog: 0, cloud: 0, cover: 0.6, shell: 1, horBand: 0, alt: 240,
  scale: 1, tilt: 0, lock: 0, air: 0.12, veil: 0,
};

const SPACE = {
  zen: 0x000000, hor: 0x02050c, bel: 0x000000, sunCol: 0xfff3e2, fillSky: 0x141a2c, fillGround: 0x35476b, rimCol: 0xa9c4ff,
  whiteHi: 0xdfe8f2, whiteLo: 0xdfe8f2, cloudTop: 0xdde6f2, cloudBot: 0x8aa0c0,
};
const REENTRY = {
  zen: 0x03060f, hor: 0x2a1410, bel: 0x120806, sunCol: 0xfff1e2, fillSky: 0x8a93a3, fillGround: 0x4e5663, rimCol: 0xb4c8ee,
  whiteHi: 0xdfe8f2, whiteLo: 0xdfe8f2, cloudTop: 0xe8d8c8, cloudBot: 0x7a7088,
};
const DEEP = {
  zen: 0x040f2c, hor: 0x1b4a86, bel: 0x14335f, sunCol: 0xf2f4fa, fillSky: 0x8a93a3, fillGround: 0x4e5663, rimCol: 0xb4c8ee,
  whiteHi: 0xdfe8f2, whiteLo: 0xdfe8f2, cloudTop: 0xe6edf8, cloudBot: 0x7f96bd,
};
const DEEP2 = { ...DEEP, zen: 0x061e55, hor: 0x3f7bbd, bel: 0x2e5f99 };
const GOLD1 = {
  zen: 0x1f67ad, hor: 0xf1c888, bel: 0xc9a574, sunCol: 0xffd9a0, fillSky: 0x6f93c4, fillGround: 0xc79a66, rimCol: 0xffb36a,
  whiteHi: 0xdfe8f2, whiteLo: 0xdfe8f2, cloudTop: 0xffd98f, cloudBot: 0x6a759c,
};
const GOLD2 = {
  zen: 0x2a7cc0, hor: 0xf4cc90, bel: 0xd2b184, sunCol: 0xffd09a, fillSky: 0x7ba5d6, fillGround: 0xd2ac80, rimCol: 0xffb070,
  whiteHi: 0xdfe8f2, whiteLo: 0xdfe8f2, cloudTop: 0xffdc98, cloudBot: 0x6c779d,
};

// Each key = full description at progress p. Fields interpolate with smoothstep.
// Acts: intro .00-.12 | earth .12-.24 | rocket .24-.40 | atmo .40-.50 | fighter .50-.66 | descent .66-.72 | airliner .72-.88 | finale .88-1
const RAW_KEYS = [
  // black space, hard sun, Earth below the frame (limb ~24 deg below the horizon)
  { p: 0.0, ...SPACE, sunEl: 0.36, sunI: 3.4, alt: 240, tilt: -1.4 },
  // limb rises into frame as the camera pushes forward
  { p: 0.12, ...SPACE, sunEl: 0.36, sunI: 3.4, alt: 225, tilt: 6.8 },
  { p: 0.24, ...SPACE, sunEl: 0.36, sunI: 3.3, alt: 190, tilt: 12, atmo: 1.1 },
  { p: 0.4, ...SPACE, sunEl: 0.4, sunI: 3.3, alt: 150, tilt: 12.9, atmo: 1.1, air: 0.18 },
  // reentry: warm plasma glow, sky still near-black, the planet swells around the camera
  {
    p: 0.44, ...REENTRY, sunEl: 0.45, sunDisc: 6, glare: 1.0, scatter: 0.3, sunI: 4.2, rimI: 1.5, env: 0.22, stars: 0.5, atmo: 0.9,
    hazeK: 0.0008, glow: 0.22, horBand: 0.6, alt: 100, scale: 2.5, tilt: 10, air: 1.5, veil: 1, cloud: 0.35, cover: 0.55, shell: 0.9,
  },
  // mauve transition: the warm plasma cools towards deep blue
  {
    p: 0.47, ...REENTRY, zen: 0x050d2a, hor: 0x5a4670, bel: 0x2a1c34, sunCol: 0xfff4ea, fillSky: 0x8a93a3, fillGround: 0x4e5663,
    cloudTop: 0xf0e2da, cloudBot: 0x6c6488, sunEl: 0.45, sunDisc: 8, glare: 1.0, scatter: 0.4, sunI: 3.6, rimI: 1.6, env: 0.3, envSet: 0,
    stars: 0.2, atmo: 0.7, hazeK: 0.0022, glow: 0.16, horBand: 0.8, alt: 70, scale: 4.5, tilt: 7, air: 0.7, veil: 0.55, cloud: 0.7, cover: 0.55, shell: 0.8, lock: 0.15,
  },
  // deep blue stratosphere arrives; first cloud deck far below
  {
    p: 0.5, ...DEEP, sunEl: 0.42, sunDisc: 12, glare: 0.9, scatter: 0.5, sunI: 3.0, fillI: 0.45, rimI: 1.7, env: 0.38, envSet: 1,
    stars: 0.05, atmo: 0.35, hazeK: 0.0045, glow: 0.12, cloud: 0.95, cover: 0.55, shell: 0.4, horBand: 1, alt: 40, scale: 6, tilt: 4, lock: 0.5, air: 0.1, veil: 0.55,
  },
  {
    p: 0.58, ...DEEP2, sunEl: 0.4, sunDisc: 12, glare: 0.9, scatter: 0.6, sunI: 3.0, fillI: 0.45, rimI: 1.6, env: 0.4, envSet: 1,
    stars: 0, atmo: 0.1, hazeK: 0.0075, cloud: 1, cover: 0.62, shell: 0.12, horBand: 1, alt: 16, scale: 8, tilt: 2, lock: 1,
  },
  // descent: shifting to warm gold
  {
    p: 0.66, ...DEEP2, hor: 0x8ea6cc, sunCol: 0xffe4bc, cloudTop: 0xffe9c4, cloudBot: 0xa8917f, sunEl: 0.24, sunDisc: 10, glare: 1.0, scatter: 0.6, sunI: 3.2, fillI: 0.5, rimI: 1.55, env: 0.7, envSet: 1,
    stars: 0, atmo: 0, hazeK: 0.007, cloud: 1, cover: 0.68, shell: 0, horBand: 0.8, alt: 10, scale: 8, tilt: 0, lock: 1,
  },
  {
    p: 0.72, ...GOLD1, sunEl: 0.2, sunDisc: 8, glare: 0.9, scatter: 0.7, sunI: 3.1, fillI: 0.55, rimI: 1.5, env: 0.95, envSet: 2,
    stars: 0, earth: 0.85, atmo: 0, hazeK: 0.007, cloud: 1, cover: 0.78, shell: 0, horBand: 0.8, alt: 10, scale: 8, lock: 1,
  },
  // airliner: golden light above a cloud sea
  {
    p: 0.8, ...GOLD2, sunEl: 0.16, sunDisc: 8, glare: 1.2, scatter: 0.9, sunI: 3.6, fillI: 0.6, rimI: 1.4, env: 1.0, envSet: 2,
    stars: 0, earth: 0, atmo: 0, hazeK: 0.007, fog: 0.001, cloud: 1, cover: 0.85, shell: 0, horBand: 1.1, alt: 10, scale: 8, lock: 1,
  },
  // finale: the cloud tops rise, we drop in, whiteout, Vanta
  {
    p: 0.87, zen: 0x4d9fd0, hor: 0xf0c888, bel: 0xc3c6d0, sunCol: 0xffbe86, fillSky: 0x9fbfe2, fillGround: 0xc9cfdc, rimCol: 0xffb070,
    whiteHi: 0xc5d6ea, whiteLo: 0xc7cfdd, cloudTop: 0xffd896, cloudBot: 0x6f7fa6,
    sunEl: 0.14, sunDisc: 6, glare: 1.4, scatter: 1.0, sunI: 3.8, fillI: 0.8, rimI: 1.0, env: 1.0, envSet: 2, stars: 0, earth: 0, atmo: 0,
    hazeK: 0.007, white: 0.05, fog: 0.002, cloud: 1, cover: 0.9, shell: 0, horBand: 1.0, alt: 10, scale: 8, lock: 1,
  },
  {
    p: 0.915, zen: 0x68b8d7, hor: 0xadc1de, bel: 0xadc1de, sunCol: 0xffb98a, fillSky: 0xb8c9e3, fillGround: 0xadc1de, rimCol: 0xffc9a0,
    whiteHi: 0x9cc6df, whiteLo: 0xbccbe2, cloudTop: 0xc9d7e8, cloudBot: 0xadc1de,
    sunEl: 0.14, sunDisc: 4, glare: 1.0, scatter: 0.3, sunI: 2.4, fillI: 1.2, rimI: 0.6, env: 1.0, envSet: 2, stars: 0, earth: 0, atmo: 0,
    hazeK: 0.011, white: 1, fog: 0.14, cloud: 1, cover: 1, shell: 0, horBand: 0, alt: 10, scale: 8, lock: 1,
  },
  // the whiteness resolves into the real Vanta render (blue sky above, lavender-mauve cloud below)
  {
    p: 0.945, zen: 0x68b8d7, hor: 0xadc1de, bel: 0xadc1de, sunCol: 0xffb98a, fillSky: 0xb8c9e3, fillGround: 0xadc1de, rimCol: 0xffc9a0,
    whiteHi: 0x7bb0d4, whiteLo: 0xb3b3c8, cloudTop: 0xc9d7e8, cloudBot: 0xadc1de,
    sunEl: 0.14, sunDisc: 2, glare: 0.5, scatter: 0.1, sunI: 2.2, fillI: 1.2, rimI: 0.5, env: 1.0, envSet: 2, stars: 0, earth: 0, atmo: 0,
    hazeK: 0.011, white: 1, fog: 0.14, cloud: 1, cover: 1, shell: 0, horBand: 0, alt: 10, scale: 8, lock: 1,
  },
  // hand-off: matches what the Vanta clouds actually render (canvas fades to transparent here)
  {
    p: 1.0, zen: 0x68b8d7, hor: 0xadc1de, bel: 0xadc1de, sunCol: 0xff9919, fillSky: 0xb8c9e3, fillGround: 0xadc1de, rimCol: 0xffc9a0,
    whiteHi: 0x5592bf, whiteLo: 0x948aa0, cloudTop: 0xadc1de, cloudBot: 0xadc1de,
    sunEl: 0.14, sunDisc: 0, glare: 0.0, scatter: 0, sunI: 2.0, fillI: 1.2, rimI: 0.4, env: 1.0, envSet: 2, stars: 0, earth: 0, atmo: 0,
    hazeK: 0.011, white: 1, fog: 0.14, cloud: 1, cover: 1, shell: 0, horBand: 0, alt: 10, scale: 8, lock: 1,
  },
];

const KEYS = RAW_KEYS.map((k) => {
  const o = { p: k.p };
  for (const f of COLOR_FIELDS) o[f] = D(k[f]);
  for (const f of NUM_FIELDS) o[f] = k[f] ?? NUM_DEFAULT[f];
  return o;
});

function makeOut() {
  const o = { sunDir: new THREE.Vector3() };
  for (const f of COLOR_FIELDS) o[f] = new THREE.Color();
  for (const f of NUM_FIELDS) o[f] = 0;
  return o;
}

const SUN_AZ = THREE.MathUtils.degToRad(68); // azimuth of the sun from camera-forward (-Z) towards +X

/** Interpolated colour/lighting parameters for progress p. Reuses `out`. */
export function sampleScript(p, out = makeOut()) {
  p = Math.min(1, Math.max(0, p));
  let i = 0;
  while (i < KEYS.length - 2 && p > KEYS[i + 1].p) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  let u = (p - a.p) / (b.p - a.p);
  u = Math.min(1, Math.max(0, u));
  u = u * u * (3 - 2 * u);
  for (const f of COLOR_FIELDS) out[f].copy(a[f]).lerp(b[f], u);
  for (const f of NUM_FIELDS) out[f] = a[f] + (b[f] - a[f]) * u;
  const el = out.sunEl;
  out.sunDir.set(Math.cos(el) * Math.sin(SUN_AZ), Math.sin(el), -Math.cos(el) * Math.cos(SUN_AZ)).normalize();
  return out;
}

export function createScriptState() {
  return makeOut();
}

/* -------------------------------------------------------------------------- */
/* Sky system                                                                  */
/* -------------------------------------------------------------------------- */

const GLSL_NOISE = /* glsl */ `
float nzHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float nzNoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(
    mix(mix(nzHash(i+vec3(0,0,0)), nzHash(i+vec3(1,0,0)), f.x), mix(nzHash(i+vec3(0,1,0)), nzHash(i+vec3(1,1,0)), f.x), f.y),
    mix(mix(nzHash(i+vec3(0,0,1)), nzHash(i+vec3(1,0,1)), f.x), mix(nzHash(i+vec3(0,1,1)), nzHash(i+vec3(1,1,1)), f.x), f.y),
    f.z);
}
float nzFbm(vec3 p){
  float a = 0.5; float s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * nzNoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s;
}
`;

export function createSky({ renderer, scene }) {
  const disposables = [];
  const track = (o) => {
    disposables.push(o);
    return o;
  };
  const state = makeOut();
  const group = new THREE.Group();
  group.name = "sky";
  scene.add(group);

  const noiseTex = track(createNoiseVolume());

  /* ---- dome ---- */
  const domeMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      uniforms: {
        uZen: { value: new THREE.Color() },
        uHor: { value: new THREE.Color() },
        uBel: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 0, -1) },
        uSunCol: { value: new THREE.Color() },
        uWhiteHi: { value: new THREE.Color() },
        uWhiteLo: { value: new THREE.Color() },
        uGlowCol: { value: new THREE.Color(0xff6a20) },
        uSunDisc: { value: 1 },
        uGlare: { value: 1 },
        uScatter: { value: 0 },
        uWhite: { value: 0 },
        uGlow: { value: 0 },
        uHorBand: { value: 0 },
        uStars: { value: 1 },
        uTime: { value: 0 },
        uCamUp: { value: new THREE.Vector3(0, 1, 0) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main(){
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${GLSL_NOISE}
        uniform vec3 uZen, uHor, uBel, uSunDir, uSunCol, uWhiteHi, uWhiteLo, uGlowCol;
        uniform float uSunDisc, uGlare, uScatter, uWhite, uGlow, uHorBand, uStars, uTime;
        uniform vec3 uCamUp;
        varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float y = d.y;
          float up = pow(clamp(y, 0.0, 1.0), 0.5);
          vec3 col = mix(uHor, uZen, smoothstep(0.0, 1.0, up));
          col = mix(col, uBel, smoothstep(0.0, -0.3, y));
          col += uHor * 0.5 * exp(-abs(y) * 14.0) * uHorBand;
          // faint milky way (same band as the star points)
          if (uStars > 0.01) {
            float b = dot(d, normalize(vec3(0.0, 0.8525, 0.5227)));
            float band = exp(-b * b / 0.022);
            float dust = nzFbm(d * 5.0) * 0.8 + nzFbm(d * 13.0 + 3.0) * 0.5;
            float lanes = smoothstep(0.35, 0.75, nzFbm(d * 9.0 + 7.0));
            float mw = band * (0.25 + dust) * (1.0 - 0.55 * lanes) * (0.35 + 0.65 * exp(-b * b / 0.004));
            vec3 mwc = mix(vec3(0.33, 0.40, 0.62), vec3(0.75, 0.58, 0.42), smoothstep(0.1, 0.9, nzFbm(d * 3.0 + 1.0)));
            col += mwc * mw * 0.085 * uStars;
          }
          float sd = max(dot(d, uSunDir), 0.0);
          float disc = smoothstep(0.99955, 0.99985, sd);
          col += uSunCol * (disc * uSunDisc + pow(sd, 90.0) * uGlare * 0.9 + pow(sd, 10.0) * uScatter * 0.22 + pow(sd, 3.0) * uScatter * 0.05 + pow(sd, 30.0) * uScatter * 0.2);
          col += uGlowCol * uGlow * (0.18 + 0.9 * smoothstep(0.3, -0.9, y));
          // whiteout gradient follows the SCREEN vertical so it still reads top = sky, bottom = cloud when the camera looks down
          vec3 wh = mix(uWhiteLo, uWhiteHi, smoothstep(-0.32, 0.34, dot(d, uCamUp)));
          col = mix(col, wh, uWhite);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  );
  const domeGeo = track(new THREE.SphereGeometry(3200, 48, 24));
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  group.add(dome);

  /* ---- stars, Earth, cloud deck ---- */
  const stars = createStars(group);
  const earthSys = createEarth({ renderer, group, noiseTex });
  const deck = createCloudDeck({ group, noiseTex });
  const veil = createGlowVeil({ group, noiseTex });

  /* ---- environment maps (PMREM) ---- */
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTextures = [makeEnv(pmrem, 0), makeEnv(pmrem, 1), makeEnv(pmrem, 2)];
  pmrem.dispose();

  /* ---- per-frame ---- */
  let envIdx = -1;
  let cloudTopY = -392;
  let cloudThick = 60;
  const cloudAnchor = { x: 0, z: 0 };
  let override = null;
  const _center = new THREE.Vector3();
  const _ambient = new THREE.Color();
  const _white = new THREE.Color(1, 1, 1);
  const D2R = Math.PI / 180;

  const api = {
    group,
    state,
    envTextures,
    /**
     * @param p       descent progress 0..1
     * @param t       elapsed seconds
     * @param camera  active camera
     * @param pathVel unused (kept for API compatibility; the speed streaks were removed)
     * @param pxRatio device pixel ratio (star sizing)
     */
    update(p, t, camera, pathVel, pxRatio) {
      sampleScript(p, state);
      const s = state;
      const cam = camera.position;

      group.position.set(0, 0, 0);
      dome.position.copy(cam);
      stars.points.position.copy(cam);
      deck.mesh.position.copy(cam);

      /* Earth placement: the camera sits `altW` above the surface; the planet tips by `tilt` towards -Z */
      const alt = override?.alt ?? s.alt;
      const tilt = (override?.tilt ?? s.tilt) * D2R;
      let S = override?.scale ?? s.scale;
      let altW = alt * S;
      if (s.lock > 0.001) {
        const locked = Math.max(cam.y - (cloudTopY - cloudThick - 3), 4);
        altW += (locked - altW) * s.lock;
        const Sn = Math.max(S, altW / (ATMO_H * 0.8));
        S += (Sn - S) * s.lock;
      }
      const dist = EARTH_R * S + altW;
      _center.set(cam.x, cam.y - Math.cos(tilt) * dist, cam.z - Math.sin(tilt) * dist);
      _ambient.copy(s.fillSky).multiplyScalar(0.6);
      earthSys.update({
        center: _center,
        scale: S,
        sunDir: s.sunDir,
        sunCol: s.sunCol,
        haze: s.hor,
        ambient: _ambient,
        hazeK: s.hazeK,
        vis: s.earth,
        atmo: s.atmo,
        shell: s.shell,
        cloudCov: 0.68 + 0.2 * s.cover,
        spin: 2.1 + p * 0.55 + t * 0.0015,
        tilt: 1.2,
        t,
        alt: altW,
        sunI: 9,
        air: s.air,
      });

      // dome
      const du = domeMat.uniforms;
      du.uZen.value.copy(s.zen);
      du.uHor.value.copy(s.hor);
      du.uBel.value.copy(s.bel);
      du.uSunDir.value.copy(s.sunDir);
      du.uSunCol.value.copy(s.sunCol);
      du.uWhiteHi.value.copy(s.whiteHi);
      du.uWhiteLo.value.copy(s.whiteLo);
      du.uSunDisc.value = s.sunDisc;
      du.uGlare.value = s.glare;
      du.uScatter.value = s.scatter;
      du.uWhite.value = s.white;
      du.uGlow.value = s.glow;
      du.uHorBand.value = s.horBand;
      du.uStars.value = s.stars;
      du.uTime.value = t;
      du.uCamUp.value.setFromMatrixColumn(camera.matrixWorld, 1);

      // stars
      stars.mat.uniforms.uTime.value = t;
      stars.mat.uniforms.uVis.value = s.stars;
      stars.mat.uniforms.uPx.value = pxRatio;
      stars.points.visible = s.stars > 0.004;

      // volumetric cloud deck
      const cu = deck.mat.uniforms;
      deck.mesh.visible = s.cloud > 0.004;
      if (deck.mesh.visible) {
        cu.uTime.value = t;
        cu.uVis.value = s.cloud;
        cu.uCover.value = s.cover;
        // before the world-lock the deck rides on the Earth's surface (scaled with the planet), then settles at the airliner's cloud tops
        const surfY = cam.y - altW;
        cu.uTop.value = surfY + 10 * S + (cloudTopY - (surfY + 10 * S)) * s.lock;
        cu.uThick.value = 7 * S + (cloudThick - 7 * S) * s.lock;
        const Rw = EARTH_R * S;
        cu.uLimb.value = Math.sin(tilt - Math.acos(Rw / (Rw + altW)));
        cu.uLimbFade.value = 1 - s.lock;
        cu.uScale.value = 1 / (340 * (S + (8 - S) * s.lock) / 8);
        cu.uAnchor.value.set(cloudAnchor.x, cloudAnchor.z);
        cu.uSunDir.value.copy(s.sunDir);
        cu.uSunCol.value.copy(s.sunCol).lerp(_white, 0.35).multiplyScalar(1.15);
        cu.uColTop.value.copy(s.cloudTop);
        cu.uColBot.value.copy(s.cloudBot);
        cu.uAmb.value.copy(s.fillSky);
        cu.uHaze.value.copy(s.hor);
        cu.uWhiteHi.value.copy(s.whiteHi);
        cu.uWhiteLo.value.copy(s.whiteLo);
        cu.uWhite.value = s.white;
        cu.uCamUp.value.setFromMatrixColumn(camera.matrixWorld, 1);
        // golden-hour grade: keeps the bright warm clouds gold instead of tone-mapping to pink
        const gold = smooth01(0.6, 0.68, p) * (1 - smooth01(0.84, 0.9, p));
        cu.uTint.value.setRGB(1 - 0.01 * gold, 1 - 0.05 * gold, 1 - 0.14 * gold).multiplyScalar(1 - 0.06 * gold);
      }

      // re-entry plasma veil
      const veilK = smooth01(0.425, 0.445, p); // never before the entry itself (keeps the rocket and the departure clean blue-white / black)
      veil.mesh.visible = s.veil * veilK > 0.004;
      if (veil.mesh.visible) {
        veil.mesh.position.copy(cam);
        camera.getWorldDirection(veil.mat.uniforms.uFwd.value);
        veil.mat.uniforms.uRight.value.setFromMatrixColumn(camera.matrixWorld, 0);
        veil.mat.uniforms.uUp.value.setFromMatrixColumn(camera.matrixWorld, 1);
        veil.mat.uniforms.uTime.value = t;
        veil.mat.uniforms.uStr.value = s.veil * 1.5 * veilK;
        veil.mat.uniforms.uBlue.value = smooth01(0.455, 0.5, p);
      }

      // environment (swap during a dip to hide the pop)
      const target = Math.round(s.envSet);
      if (target !== envIdx) {
        envIdx = target;
        scene.environment = envTextures[envIdx];
      }
      scene.environmentIntensity = s.env * envDip(s.envSet);
      return s;
    },
    /** Speed streaks were removed (thin white lines). Kept as a no-op for the director. */
    setStreakStrength() {},
    /** World Y of the cloud tops (+ optional anchor of the noise field). */
    setCloudTop(y, anchorX = 0, anchorZ = 0) {
      cloudTopY = y;
      cloudAnchor.x = anchorX;
      cloudAnchor.z = anchorZ;
    },
    /** Optional: cloud deck thickness (world units, default 60). */
    setCloudThickness(v) {
      cloudThick = v;
    },
    /** Optional: override Earth placement {alt, tilt, scale}; pass null to return to the script. */
    setEarthOverride(o) {
      override = o;
    },
    dispose() {
      scene.remove(group);
      stars.dispose();
      earthSys.dispose();
      deck.dispose();
      veil.dispose();
      disposables.forEach((d) => d.dispose && d.dispose());
      envTextures.forEach((t) => t && t.dispose());
      if (scene.environment && envTextures.includes(scene.environment)) scene.environment = null;
    },
  };

  return api;
}

function smooth01(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// intensity dip around env set switches (set interpolates 0->1->2 by smoothstep, swap at x.5)
function envDip(set) {
  const f = set - Math.floor(set);
  const d = Math.abs(f - 0.5) * 2; // 1 at integer, 0 at half
  return set % 1 === 0 ? 1 : 0.55 + 0.45 * d * d;
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeEnv(pmrem, kind) {
  const envScene = new THREE.Scene();
  const palettes = [
    // space: black, cold earthshine below, hard sun
    { zen: [0.0, 0.0, 0.004], hor: [0.015, 0.03, 0.08], bel: [0.08, 0.1, 0.16], sun: [8, 7.5, 6.5], sunPow: 120, sunDir: [0.55, 0.25, -0.8] },
    // stratosphere: deep blue
    { zen: [0.03, 0.06, 0.14], hor: [0.3, 0.4, 0.55], bel: [0.14, 0.18, 0.26], sun: [6, 6.4, 7.6], sunPow: 90, sunDir: [0.55, 0.4, -0.7] },
    // troposphere: golden
    { zen: [0.09, 0.25, 0.5], hor: [1.0, 0.7, 0.4], bel: [0.55, 0.45, 0.35], sun: [6, 4, 2], sunPow: 70, sunDir: [0.55, 0.2, -0.8] },
  ];
  const P = palettes[kind];
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      zen: { value: new THREE.Color(...P.zen) },
      hor: { value: new THREE.Color(...P.hor) },
      bel: { value: new THREE.Color(...P.bel) },
      sunCol: { value: new THREE.Color(...P.sun) },
      sunDir: { value: new THREE.Vector3(...P.sunDir).normalize() },
      sunPow: { value: P.sunPow },
    },
    vertexShader: "varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: /* glsl */ `
      uniform vec3 zen, hor, bel, sunCol, sunDir; uniform float sunPow; varying vec3 vD;
      void main(){
        vec3 d = normalize(vD);
        vec3 c = mix(hor, zen, pow(clamp(d.y,0.0,1.0), 0.6));
        c = mix(c, bel, smoothstep(0.0, -0.5, d.y));
        c += sunCol * pow(max(dot(d, sunDir), 0.0), sunPow);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), mat);
  envScene.add(mesh);
  const rt = pmrem.fromScene(envScene, 0, 0.1, 100);
  mesh.geometry.dispose();
  mat.dispose();
  return rt.texture;
}

import * as THREE from "three";
import { descentStore } from "./store";
import { ACTS, MAX_SPEED } from "./acts";
import { createSky } from "./sky";
import { createPost } from "./post";
import { createStubVehicle } from "./stubVehicle";
import { createRocket } from "./rocket";
import { createFighter } from "./fighter";
import { createAirliner } from "./airliner";
import { createTitleCard } from "./titlecard";
import { createContrail } from "./contrail";
import { createIntro3D, INTRO_LAYOUT } from "./intro3d";

/**
 * The descent director: one scene, one camera, one unbroken shot.
 *
 * - DISPLAYED progress follows the raw scroll (store.scroll) with light smoothing only.
 * - World layout (vehicle length = 10 units):
 *     ROCKET   rest y =    0  nose up (away from Earth), climbs and eases to a stop
 *     FIGHTER  y      = -230  heading -Z, always in motion, contrail
 *     AIRLINER y      = -380  heading -Z, steady cruise
 * - The sky/Earth follow the camera (sky.js); the camera path is a keyframed
 *   Hermite spline through points BAKED from vehicle-relative offsets.
 */

const D2R = Math.PI / 180;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const bump = (p, a, b) => (p <= a || p >= b ? 0 : Math.sin((Math.PI * (p - a)) / (b - a)));
const act = (id) => ACTS.find((a) => a.id === id);

// smoothing tuned by feel (see report): position time constant ~0.45 s, velocity smoothing ~0.3 s
const SMOOTH_K = 2.2; // 1/s
const SMOOTH_TAU_V = 0.3; // s

/** Cumulative integral of fn over [0,1] as a fast lookup. */
function makeIntegral(fn, n = 600) {
  const t = new Float64Array(n + 1);
  const h = 1 / n;
  for (let i = 1; i <= n; i++) t[i] = t[i - 1] + 0.5 * (fn((i - 1) * h) + fn(i * h)) * h;
  return (p) => {
    const x = clamp01(p) * n;
    const i = Math.min(n - 1, Math.floor(x));
    return t[i] + (t[i + 1] - t[i]) * (x - i);
  };
}

/* -------------------------------------------------------------------------- */
/* Vehicle motion                                                              */
/* -------------------------------------------------------------------------- */

// The rocket climbs away from Earth and decelerates with a quintic-style ease-out (position ~ (1-t)^4, velocity ~ (1-t)^3)
// to a COMPLETE stop (zero velocity, zero acceleration) at p = ROCKET_STOP, where the camera begins its hold.
const ROCKET_START = 0.11;
const ROCKET_STOP = 0.29;
const ROCKET_D0 = 110; // distance below the rest position at ROCKET_START (world units)
const rocketT = (p) => clamp01((p - ROCKET_START) / (ROCKET_STOP - ROCKET_START));
const rocketY = (p) => -ROCKET_D0 * Math.pow(1 - rocketT(p), 4); // <= 0, 0 once stopped

const fighterI = makeIntegral((p) => 360 + 1300 * ss(0.66, 0.705, p));
const airlinerI = makeIntegral((p) => 105 + 520 * ss(0.89, 0.99, p));

const RIG_DEF = {
  rocket: { y: 0, heading: 0, tilt: -Math.PI / 2, show: [-1, 0.52] },
  fighter: { y: -230, heading: Math.PI, tilt: 0, show: [0.44, 0.78] },
  airliner: { y: -380, heading: Math.PI, tilt: 0, show: [0.6, 1.2] },
};
// Title plates never sit under the left HUD column (~270px): rocket/fighter are biased right of centre;
// the airliner plate moves to the open-sky side, or stays centred (narrow enough to clear the HUD) when that side is the left.
const CARD_CFG = {
  rocket: { behind: 13, w: 0.62, off: 0.07, adaptive: false },
  fighter: { behind: 13, w: 0.62, off: 0.07, offY: -0.27, adaptive: false }, // below the jet, in the cloud space (the side-on fuselage spans the frame)
  airliner: { behind: 9, w: 0.42, off: 0.3, adaptive: true },
};
const CLOUD_TOP_OFFSET = -12; // cloud tops sit this far below the airliner

/* -------------------------------------------------------------------------- */
/* Camera script                                                               */
/* -------------------------------------------------------------------------- */

// Offsets are in the vehicle's "outer" frame: x = right, y = up, z = nose direction (behind = -z).
// spec = { v: vehicle, a: anchor (c centre | e engine | n nose), o: [x,y,z], live }
// For the rocket, camera specs are measured from its REST position (so the camera path does not
// ride along with the climb); `live` specs (look-at targets) follow where the rocket actually is.
const S = (v, a, x, y, z) => ({ v, a, o: [x, y, z] });
const Lv = (v, a, x, y, z) => ({ v, a, o: [x, y, z], live: true });
const O = (v, a, r, az, el) => {
  const A = az * D2R;
  const E = el * D2R;
  return S(v, a, r * Math.cos(E) * Math.sin(A), r * Math.sin(E), -r * Math.cos(E) * Math.cos(A));
};

// The intro frame: the 3D header lives in a group whose origin is the start camera, looking down -Z.
// Intro camera keys are written in that frame (local x right, y up, -z forward) and baked to world space.
const INTRO_ORIGIN = new THREE.Vector3(0, 30, 240);
const INTRO_END = 0.15; // the intro act ends here (acts.js)
const A = (x, y, z) => ({ abs: [x, y, z] });
const IA = (x, y, z) => A(INTRO_ORIGIN.x + x, INTRO_ORIGIN.y + y, INTRO_ORIGIN.z + z);
/** intro key: camera position (local), pitch/yaw in degrees (look-at is 100 units along that direction) */
const IK = (p, [x, y, z], pitch, yaw, fov = 34, roll = 0, opts) => {
  const cp = Math.cos(pitch * D2R);
  return [p, IA(x, y, z), IA(x + 100 * Math.sin(yaw * D2R) * cp, y + 100 * Math.sin(pitch * D2R), z - 100 * Math.cos(yaw * D2R) * cp), fov, roll, opts];
};
const INTRO_KEYS = [
  IK(0.0, [0, 0, 0], 0, 0, 34, 0, { stop: true }), // poster: both title lines head-on and sharp
  IK(0.012, [0.1, 0.05, -2.5], 0, 0),
  IK(0.03, [0.5, 0.15, -22], 0.4, -0.4),
  IK(0.046, [0.9, 0.1, -46], 0.5, -0.8, 34, 0.6), // between the two title lines
  IK(0.058, [0.9, 0.2, -70], 0.8, -0.5, 34, 0.3),
  IK(0.068, [0.5, 0.3, -84], 1, 0),
  IK(0.082, [0.4, 0.6, -90], 1.3, 0), // hold: the credit line, legible
  IK(0.098, [0.4, 1.0, -96], 1.2, 0),
  IK(0.11, [0.6, 1.7, -112], 1.4, 0.2),
  IK(0.122, [1.6, 1.9, -127], -1.5, 0.6, 34, 1), // sweep over the credit (it leaves the frame at the bottom)
  IK(0.136, [6, -3, -134], -14, 0.6),
];

// Earth script: the sky's colour/limb script was written for an intro ending at 0.12; remap so the limb
// rises over 0.12..0.24 -> 0.15..0.24 without touching sky*.js
const skyP = (p) => (p < INTRO_END ? (p * 0.12) / INTRO_END : 0.12 + ((p - INTRO_END) * 0.12) / (0.24 - INTRO_END));

// [progress, camera, look-at, fov, roll(deg), opts]
const SHOT = [
  /* INTRO 0-0.15: head-on at the 3D title (poster), dolly through the gap between the two title lines,
     hold on the credit, then tilt down as the Earth limb rises. Keys are in the intro frame (see INTRO_ORIGIN). */
  ...INTRO_KEYS,

  /* EARTH 0.15-0.24: push toward the limb; the rocket climbs away, small in frame */
  [0.15, S("rocket", "c", 12, 16, 100), S("rocket", "c", 3, -36, 0), 33, 0],
  [0.18, S("rocket", "c", 10, 9, 68), S("rocket", "c", 1, -18, 0), 32, 0],
  [0.24, S("rocket", "c", 8, 3, 34), S("rocket", "c", 0, -4, 0), 32, 0],

  /* ROCKET 0.24-0.40: alongside, motion eases to a stop, hold, dissolve, title, ignite, hold, pull back */
  [0.285, S("rocket", "c", 7.5, 0.5, 24), Lv("rocket", "c", 0, -0.4, 0), 33, 1],
  [0.315, S("rocket", "c", 6.8, -0.5, 21), Lv("rocket", "c", 0, -1.2, 0), 33, 1],
  [0.345, O("rocket", "e", 8.5, -22, 6), S("rocket", "e", 0, 0.6, 0), 34, -1],
  [0.37, O("rocket", "e", 8.5, 20, 16), S("rocket", "e", 0, -0.2, 0), 34, 1],
  [0.395, O("rocket", "e", 14, 55, 30), S("rocket", "e", 0, 2.5, 0), 35, 0], // above the exit plane, clear of the wide vacuum plume

  /* ATMO 0.40-0.50: leave the rocket above, plunge */
  [0.435, S("rocket", "e", -38, -60, 36), S("rocket", "e", 0, -95, 0), 40, 6], // well off the exhaust axis: the vacuum plume is a wide cone
  [0.475, S("fighter", "c", 30, 70, -90), Lv("fighter", "c", 0, -4, 12), 40, 6],

  /* FIGHTER 0.50-0.66: close in, match speed, hold alongside, dissolve, title, afterburner */
  [0.525, S("fighter", "c", 18, 14, -38), Lv("fighter", "c", 0, 0, 3), 36, 2],
  [0.555, S("fighter", "c", 15, 3, -12), Lv("fighter", "c", 0, 0, -1), 34, 0],
  [0.585, S("fighter", "c", 14.5, 2.2, -2.5), S("fighter", "e", 0, 0, 3.5), 34, 0],
  [0.615, O("fighter", "e", 8.5, 50, 9), S("fighter", "e", 0, 0, 1), 34, 1],
  [0.64, O("fighter", "e", 7.5, -8, 11), S("fighter", "e", 0, 0, 0.5), 34, 0],
  [0.66, O("fighter", "e", 10, -40, 12), S("fighter", "e", 0, 0, 0), 35, -2],

  /* DESCENT 0.66-0.72: fighter streaks away; drop toward the airliner above the cloud sea */
  [0.666, S("fighter", "c", 22, 14, -34), Lv("fighter", "c", 0, 0, -8), 36, 3],
  [0.676, S("airliner", "c", 36, 62, -96), S("airliner", "c", 0, 14, 6), 36, 4],
  [0.69, S("airliner", "c", 26, 30, -70), S("airliner", "c", 0, 12, 6), 35, 3],
  [0.715, S("airliner", "c", 16, 12, -44), S("airliner", "c", 0, 1.5, 2), 33, 1],

  /* AIRLINER 0.72-0.88: approach, nacelle dissolves, title card, orbit the engine */
  [0.745, O("airliner", "e", 9, 120, 12), S("airliner", "e", 0, 0, 0.3), 32, 0],
  [0.775, O("airliner", "e", 3.0, 148, 9), S("airliner", "e", 0, 0, 0.1), 30, -2],
  [0.805, O("airliner", "e", 2.7, 112, 4), S("airliner", "e", 0, 0, 0), 30, 0],
  [0.835, O("airliner", "e", 3.0, 70, 5), S("airliner", "e", 0, 0, -0.2), 30, 1],
  [0.865, O("airliner", "e", 6.5, 40, 8), S("airliner", "e", 0, 0, -0.4), 32, 2],

  /* FINALE 0.88-1.0: it carries on; tilt down and drop through the cloud deck */
  [0.895, S("airliner", "c", -17, 7, -30), S("airliner", "c", 0, 0, 3), 34, 3],
  [0.925, S("airliner", "c", -13, -4, -38), S("airliner", "c", 0, 1, 12), 36, 2],
  [0.96, S("airliner", "c", -10, -17, -46), S("airliner", "c", 0, -4, 16), 38, 1],
  [1.0, S("airliner", "c", -8, -34, -52), S("airliner", "c", 0, -70, 10), 40, 0, { stop: true }],
];

/** Non-uniform Hermite track through [p -> 8 channels]; finite-difference tangents. */
class Track {
  constructor(keys) {
    this.n = keys.length;
    this.t = new Float64Array(this.n);
    this.v = new Float64Array(this.n * 8);
    this.m = new Float64Array(this.n * 8);
    this.stop = keys.map((k) => !!k.stop);
    keys.forEach((k, i) => {
      this.t[i] = k.p;
      for (let c = 0; c < 8; c++) this.v[i * 8 + c] = k.v[c];
    });
    for (let i = 0; i < this.n; i++) {
      for (let c = 0; c < 8; c++) {
        if (i === 0 || i === this.n - 1 || this.stop[i]) {
          this.m[i * 8 + c] = 0;
        } else {
          this.m[i * 8 + c] = ((this.v[(i + 1) * 8 + c] - this.v[(i - 1) * 8 + c]) / (this.t[i + 1] - this.t[i - 1])) * 0.92;
        }
      }
    }
  }
  eval(p, out) {
    p = clamp01(p);
    let i = 0;
    while (i < this.n - 2 && p > this.t[i + 1]) i++;
    const t0 = this.t[i];
    const h = this.t[i + 1] - t0;
    const s = clamp01((p - t0) / h);
    const s2 = s * s;
    const s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = s3 - s2;
    for (let c = 0; c < 8; c++) {
      out[c] = h00 * this.v[i * 8 + c] + h10 * h * this.m[i * 8 + c] + h01 * this.v[(i + 1) * 8 + c] + h11 * h * this.m[(i + 1) * 8 + c];
    }
    return out;
  }
}

/* -------------------------------------------------------------------------- */
/* Near-field star dust: gives the intro (and the climb) real parallax          */
/* -------------------------------------------------------------------------- */

function createStarDust(disposables) {
  const N = 1600;
  const pos = new Float32Array(N * 3);
  const seed = new Float32Array(N);
  let s = 90210;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < N; i++) {
    pos[i * 3] = rnd();
    pos[i * 3 + 1] = rnd();
    pos[i * 3 + 2] = rnd();
    seed[i] = rnd();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uCam: { value: new THREE.Vector3() },
      uDrift: { value: 0 },
      uVis: { value: 1 },
      uPx: { value: 1 },
      uBox: { value: 320 },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform vec3 uCam; uniform float uDrift, uVis, uPx, uBox;
      varying float vA;
      void main(){
        vec3 base = position * uBox;
        // everything streams toward the viewer along +Z as progress advances
        base.z += uDrift;
        vec3 rel = mod(base - uCam + uBox * 0.5, uBox) - uBox * 0.5;
        vec3 w = uCam + rel;
        float d = length(rel);
        float near = smoothstep(2.0, 14.0, d);
        float far = 1.0 - smoothstep(uBox * 0.28, uBox * 0.5, d);
        vA = near * far * (0.25 + 0.75 * aSeed) * uVis;
        gl_PointSize = (1.2 + aSeed * 2.4) * uPx * (1.0 + 26.0 / (d + 6.0));
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d); a *= a;
        gl_FragColor = vec4(vec3(0.75, 0.85, 1.0) * a * vA * 1.4, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  disposables.push(geo, mat);
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = -800;
  return { pts, mat };
}

/* -------------------------------------------------------------------------- */
/* Director                                                                    */
/* -------------------------------------------------------------------------- */

export function createDirector(canvas, options = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      stencil: false,
    });
  } catch (err) {
    console.warn("[descent] WebGL unavailable", err);
    descentStore.set({ ready: false, loadProgress: 0 });
    return null;
  }

  const dprCap = options.dprCap ?? 2;
  // render scale (1 = full DPR, capped at dprCap) is lowered by the frame-time governor on slow GPUs
  let renderScale = 1;
  const pixelRatio = () => Math.min(window.devicePixelRatio || 1, dprCap) * renderScale;
  renderer.setPixelRatio(pixelRatio());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xadc1de, 0);
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.05, 6500);
  camera.position.set(16, 34, 150);

  const sky = createSky({ renderer, scene });
  const extraDisposables = [];
  const dust = createStarDust(extraDisposables);
  scene.add(dust.pts);

  /* ---- lights ---- */
  const keyLight = new THREE.DirectionalLight(0xffffff, 4);
  const rimLight = new THREE.DirectionalLight(0x7da8ff, 1.5);
  const hemi = new THREE.HemisphereLight(0x1b2d63, 0x0a3b86, 0.35);
  const heroLight = new THREE.DirectionalLight(0xfff0dc, 0);
  scene.add(keyLight, rimLight, hemi, heroLight, heroLight.target);
  const engineLights = {};
  for (const name of Object.keys(RIG_DEF)) {
    const l = new THREE.PointLight(0xff7a30, 0, 60, 2);
    scene.add(l);
    engineLights[name] = l;
  }

  /* ---- state ---- */
  const rigs = {};
  const vehicles = {};
  const cards = {};
  let contrail = null;
  let intro = null;
  let disposed = false;
  let ready = false;
  let displayed = clamp01(descentStore.get().scroll || 0);
  let vel = 0;
  let elapsed = 0;
  let baked = false;
  let track = null;
  let post = null;
  let firstFrame = false;
  let width = 1;
  let height = 1;

  for (const [name, def] of Object.entries(RIG_DEF)) {
    const outer = new THREE.Group();
    const inner = new THREE.Group();
    const tilt = new THREE.Group();
    tilt.rotation.x = def.tilt;
    outer.add(inner);
    inner.add(tilt);
    outer.visible = false;
    scene.add(outer);
    rigs[name] = { outer, inner, tilt, def };
  }

  const loaders = { rocket: createRocket, fighter: createFighter, airliner: createAirliner };
  const loadFrac = { rocket: 0, fighter: 0, airliner: 0 };
  const reportLoad = () => {
    const f = (loadFrac.rocket + loadFrac.fighter + loadFrac.airliner) / 3;
    descentStore.set({ loadProgress: Math.min(0.99, f) });
  };
  descentStore.set({ intro3dFailed: false });
  // the 3D intro header (typeface comes from the asset prefetcher's blob); failure falls back to the DOM header
  const introLoad = createIntro3D().catch((err) => {
    console.warn("[descent] 3D intro unavailable, using the DOM header", err);
    return null;
  });
  const vehicleLoad = Promise.all(
    Object.keys(loaders).map(async (name) => {
      let v;
      try {
        v = await loaders[name]({
          onProgress: (f) => {
            loadFrac[name] = Math.max(loadFrac[name], Math.min(0.95, f));
            reportLoad();
          },
        });
      } catch (err) {
        console.warn(`[descent] ${name} failed to load, using placeholder`, err);
        v = createStubVehicle();
      }
      loadFrac[name] = 1;
      reportLoad();
      return [name, v];
    })
  );
  const loadAll = Promise.all([vehicleLoad, introLoad]).then(([list, introRes]) => {
    if (disposed) {
      list.forEach(([, v]) => v.dispose && v.dispose());
      introRes?.dispose();
      return;
    }
    if (introRes) {
      intro = introRes;
      intro.root.position.copy(INTRO_ORIGIN);
      scene.add(intro.root);
    } else {
      descentStore.set({ intro3dFailed: true });
    }
    for (const [name, v] of list) {
      vehicles[name] = v;
      rigs[name].tilt.add(v.root);
    }
    // glass title cards (behind the vehicle) + the fighter's contrail
    try {
      for (const name of ["rocket", "fighter", "airliner"]) {
        const card = createTitleCard(act(name)?.title || "", { width: 10 });
        card.root.visible = false;
        scene.add(card.root);
        cards[name] = card;
      }
      contrail = createContrail({ emitters: [new THREE.Vector3(0.5, 0, -5.0), new THREE.Vector3(-0.5, 0, -5.0)] });
      scene.add(contrail.root);
    } catch (err) {
      console.warn("[descent] title cards / contrail unavailable", err);
    }
    place(0.5);
    bake();
    baked = true;
    ready = true;
    descentStore.set({ loadProgress: 1 });
  });

  /* ---- placement ---- */
  function place(p) {
    for (const [name, rig] of Object.entries(rigs)) {
      const d = rig.def;
      if (name === "rocket") {
        rig.outer.position.set(0, d.y + rocketY(p), 0);
        rig.inner.rotation.set(0, 0.6 + 2.2 * (1 - Math.pow(1 - rocketT(p), 3)), 0); // roll eases to a stop with the climb
      } else if (name === "fighter") {
        rig.outer.position.set(0, d.y, -fighterI(p));
        rig.inner.rotation.set(Math.sin(p * 31) * 0.012, 0, Math.sin(p * 23 + 1) * 0.045);
      } else {
        rig.outer.position.set(0, d.y, -airlinerI(p));
        rig.inner.rotation.set(0.01 + Math.sin(p * 17) * 0.006, 0, Math.sin(p * 13) * 0.025);
      }
      rig.outer.rotation.set(0, d.heading, 0);
      rig.outer.updateMatrixWorld(true);
    }
  }

  const _v = new THREE.Vector3();
  const _v2 = new THREE.Vector3();
  const _q = new THREE.Quaternion();

  function anchorWorld(name, anchor, out) {
    const rig = rigs[name];
    const veh = vehicles[name];
    if (anchor === "c" || !veh) return out.copy(rig.outer.position);
    if (anchor === "e") return veh.engineAnchor.getWorldPosition(out);
    if (anchor === "n") return veh.root.localToWorld(out.set(0, 0, veh.length / 2));
    return out.copy(rig.outer.position);
  }

  const sideSign = { rocket: 1, fighter: 1, airliner: 1 };

  function resolve(spec, p, out) {
    if (spec.abs) return out.set(spec.abs[0], spec.abs[1], spec.abs[2]);
    place(p);
    anchorWorld(spec.v, spec.a, out);
    if (spec.v === "rocket" && !spec.live) out.y -= rocketY(p); // measure from the rest position
    rigs[spec.v].outer.getWorldQuaternion(_q);
    let [ox, oy, oz] = spec.o;
    if (spec.a === "e") ox *= sideSign[spec.v];
    _v2.set(ox, oy, oz).applyQuaternion(_q);
    return out.add(_v2);
  }

  function bake() {
    for (const name of Object.keys(rigs)) {
      place(0.5);
      anchorWorld(name, "e", _v);
      rigs[name].outer.worldToLocal(_v);
      sideSign[name] = name === "airliner" && Math.abs(_v.x) > 0.5 ? Math.sign(_v.x) : 1;
    }
    const keys = SHOT.map(([p, cam, look, fov, roll, opts]) => {
      const c = new THREE.Vector3();
      const l = new THREE.Vector3();
      resolve(cam, p, c);
      resolve(look, p, l);
      return { p, v: [c.x, c.y, c.z, l.x, l.y, l.z, fov, roll * D2R], stop: opts?.stop };
    });
    track = new Track(keys);
    place(0.9);
    sky.setCloudTop(RIG_DEF.airliner.y + CLOUD_TOP_OFFSET, rigs.airliner.outer.position.x, rigs.airliner.outer.position.z);
  }

  /* ---- per-act automation ---- */
  const state = {
    thrust: { rocket: 0, fighter: 0, airliner: 0 },
    reveal: { rocket: 0, fighter: 0, airliner: 0 },
    card: { rocket: 0, fighter: 0, airliner: 0 },
    flare: 0,
    contrail: 0,
  };

  function automate(p) {
    // rocket: burning all along -> hold -> dissolve + throttle-up -> title -> hold on engines -> pull back, still burning
    state.reveal.rocket = ss(0.295, 0.34, p);
    // The engine burns THROUGHOUT (the camera matches the rocket's velocity, so it seems to stop beside it; the
    // engine never cuts off): high thrust through the climb, a throttle-up flare as the skin dissolves
    // (rocket.js turns the rising thrust into a transient flare), steady full burn, fading only as it is left behind.
    state.thrust.rocket = (0.82 + 0.18 * ss(0.3, 0.35, p)) * (1 - 0.5 * ss(0.5, 0.52, p));
    state.card.rocket = ss(0.305, 0.335, p) * (1 - ss(0.368, 0.388, p));
    // fighter: cruise burn, dissolve, afterburner, then streaks away
    const burner = ss(0.6, 0.618, p);
    state.reveal.fighter = ss(0.57, 0.61, p);
    state.thrust.fighter = 0.42 * (1 - burner) + burner;
    state.card.fighter = ss(0.575, 0.6, p) * (1 - ss(0.628, 0.65, p));
    state.contrail = ss(0.47, 0.51, p) * (1 - ss(0.745, 0.775, p));
    // airliner: calm; nacelle dissolves then re-forms as we pull away
    state.reveal.airliner = ss(0.745, 0.79, p) * (1 - ss(0.865, 0.89, p));
    state.thrust.airliner = 0.28 + 0.35 * ss(0.72, 0.8, p);
    state.card.airliner = ss(0.755, 0.785, p) * (1 - ss(0.855, 0.875, p));
    state.flare = 0.7 * bump(p, 0.335, 0.37) + 0.3 * bump(p, 0.37, 0.4) + 0.1 * bump(p, 0.6, 0.625) + 0.1 * bump(p, 0.77, 0.84);
  }

  /* ---- camera ---- */
  const _cam = new Float64Array(8);
  const _prev = new Float64Array(8);
  const camVel = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  let aspectFov = 1;

  function updateCamera(p) {
    if (!track) {
      camera.position.set(16, 34, 150);
      camera.lookAt(-4, 105, 0);
      lookAt.set(-4, 105, 0);
      return;
    }
    track.eval(p, _cam);
    track.eval(Math.max(0, p - 0.004), _prev);
    camVel.set(_cam[0] - _prev[0], _cam[1] - _prev[1], _cam[2] - _prev[2]).multiplyScalar(1 / 0.004);
    camera.position.set(_cam[0], _cam[1], _cam[2]);
    lookAt.set(_cam[3], _cam[4], _cam[5]);
    camera.fov = _cam[6] * aspectFov;
    camera.updateProjectionMatrix();
    camera.up.set(0, 1, 0);
    camera.lookAt(lookAt);

    // roll + handheld drift + engine rumble
    const t = elapsed;
    const nearThrust = Math.max(
      state.thrust.rocket * ss(0.33, 0.36, p) * (1 - ss(0.4, 0.43, p)),
      state.thrust.fighter * ss(0.58, 0.61, p) * (1 - ss(0.65, 0.68, p))
    );
    const drift = 0.0026;
    const rumble = 0.0016 * nearThrust;
    const sx = Math.sin(t * 0.61) * 0.6 + Math.sin(t * 1.37 + 1.2) * 0.4;
    const sy = Math.sin(t * 0.47 + 2.0) * 0.6 + Math.sin(t * 1.11) * 0.4;
    const rz = Math.sin(t * 0.33 + 0.7) * 0.5;
    camera.rotateZ(_cam[7] + rz * drift * 0.8);
    camera.rotateX(sx * drift + Math.sin(t * 47.3) * rumble);
    camera.rotateY(sy * drift + Math.sin(t * 39.1 + 1) * rumble);
    camera.position.x += Math.sin(t * 0.8) * 0.012;
    camera.position.y += Math.sin(t * 0.63 + 1) * 0.012;
  }

  const _tmpCol = new THREE.Color();
  const _vel = new THREE.Vector3();
  const _lv = new THREE.Vector3();
  const _lv2 = new THREE.Vector3();
  const _hd = new THREE.Vector3();
  const _hu = new THREE.Vector3();
  const _hy = new THREE.Vector3();

  function updateLights(p, s) {
    keyLight.color.copy(s.sunCol);
    keyLight.intensity = s.sunI;
    keyLight.position.copy(s.sunDir).multiplyScalar(100);
    rimLight.color.copy(s.rimCol);
    rimLight.intensity = s.rimI;
    rimLight.position.set(-0.7, 0.3, -0.6).multiplyScalar(100);
    hemi.color.copy(s.fillSky);
    hemi.groundColor.copy(s.fillGround);
    hemi.intensity = s.fillI;
    // soft neutral "hero" light from the camera side so engines read clearly in their reveal moments
    const hero = Math.max(
      ss(0.27, 0.31, p) * (1 - ss(0.4, 0.43, p)) * 0.8,
      ss(0.55, 0.58, p) * (1 - ss(0.65, 0.68, p)) * 0.15,
      ss(0.735, 0.76, p) * (1 - ss(0.865, 0.89, p)) * 0.9
    );
    heroLight.intensity = hero * 2.6;
    camera.getWorldDirection(_hd);
    _hu.set(0, 1, 0).cross(_hd).normalize();
    heroLight.target.position.copy(lookAt);
    heroLight.position.copy(lookAt).addScaledVector(_hd, -60).addScaledVector(_hu, 25).add(_hy.set(0, 22, 0));
    scene.fog.color.copy(_tmpCol.copy(s.whiteLo).lerp(s.whiteHi, 0.5 - 0.35 * s.white));
    scene.fog.density = s.fog * 0.15; // keep the airliner readable in the finale
  }

  /* ---- 3D intro header: visibility, credit reveal, focus rack ---- */
  const _ip = new THREE.Vector3();
  const _if = new THREE.Vector3();
  const introLens = { focus: 10, aperture: 0.008, maxCoc: 0.005 };
  function failIntro(err) {
    console.warn("[descent] 3D intro failed at runtime, using the DOM header", err);
    if (intro) {
      scene.remove(intro.root);
      intro.dispose();
      intro = null;
    }
    descentStore.set({ intro3dFailed: true });
  }
  function updateIntro(p, dt) {
    introLens.aperture = 0.008;
    introLens.maxCoc = 0.005;
    if (!intro) return false;
    const on = p < INTRO_END + 0.02;
    intro.root.visible = on;
    if (!on) return false;
    try {
      intro.setProgress(p / INTRO_END);
      intro.setCreditReveal(ss(0.04, 0.075, p));
      intro.update(dt, elapsed);
    } catch (err) {
      failIntro(err);
      return false;
    }
    // rack focus: line 1 -> line 2 -> credit -> the Earth-act subject. The nearest letters blur as they sweep past.
    camera.getWorldDirection(_if);
    const depth = (l) => Math.max(0.5, _ip.set(0, l.y, l.z).add(INTRO_ORIGIN).sub(camera.position).dot(_if));
    const [l1, l2, l3] = intro.lines;
    const f12 = THREE.MathUtils.lerp(depth(l1), depth(l2), ss(0.03, 0.056, p));
    const f123 = THREE.MathUtils.lerp(f12, depth(l3), ss(0.062, 0.08, p));
    introLens.focus = THREE.MathUtils.lerp(f123, camera.position.distanceTo(lookAt), ss(0.125, 0.15, p));
    const ap = 0.0005 + 0.0105 * ss(0.012, 0.045, p);
    introLens.aperture = THREE.MathUtils.lerp(ap, 0.008, ss(0.1, 0.14, p));
    introLens.maxCoc = THREE.MathUtils.lerp(0.005, 0.0085, ss(0.02, 0.05, p) * (1 - ss(0.1, 0.14, p)));
    return true;
  }

  function updateVehicles(p, dt) {
    for (const [name, v] of Object.entries(vehicles)) {
      const rig = rigs[name];
      const [a, b] = rig.def.show;
      const vis = p >= a && p <= b;
      rig.outer.visible = vis;
      const L = engineLights[name];
      if (!vis) {
        L.intensity = 0;
        continue;
      }
      v.setReveal(state.reveal[name]);
      v.setThrust(state.thrust[name]);
      v.update(dt, elapsed);
      v.engineAnchor.getWorldPosition(_lv);
      _lv2.set(0, 0, -1.4).transformDirection(v.root.matrixWorld);
      L.position.copy(_lv).addScaledVector(_lv2, 2.4);
      L.intensity = state.thrust[name] * (name === "rocket" ? 9 : name === "fighter" ? 2.5 : 2) * (1 + state.flare * 0.5);
      L.distance = name === "rocket" ? 40 : 28;
    }
    // contrail follows the fighter
    if (contrail) {
      contrail.setIntensity(state.contrail);
      if (vehicles.fighter) contrail.update(dt, vehicles.fighter.root);
    }
    // title cards: huge glass plate behind each vehicle (along the camera -> vehicle axis), facing the camera
    for (const [name, card] of Object.entries(cards)) {
      const o = state.card[name];
      const on = o > 0.002 && rigs[name].outer.visible;
      card.root.visible = on;
      card.setOpacity(on ? o : 0);
      if (!on) continue;
      const C = rigs[name].outer.position;
      const dCam = _hd.copy(C).sub(camera.position).length();
      // centre the plate on the view axis (so the title sits in the middle of the frame), just behind the vehicle
      _hd.copy(lookAt).sub(camera.position).normalize();
      const cfg = CARD_CFG[name];
      const dCard = dCam + cfg.behind;
      const frameW = 2 * Math.tan((camera.fov * D2R) / 2) * camera.aspect * dCard;
      card.root.position.copy(camera.position).addScaledVector(_hd, dCard);
      let off = cfg.off;
      if (cfg.adaptive) {
        // toward the open sky beyond the engine, if that is the right-hand side of the frame; otherwise centred
        _lv.copy(C).project(camera);
        vehicles[name].engineAnchor.getWorldPosition(_lv2).project(camera);
        const dx = _lv2.x - _lv.x;
        off = dx > -0.02 ? cfg.off : 0;
      }
      _hu.setFromMatrixColumn(camera.matrixWorld, 0);
      card.root.position.addScaledVector(_hu, off * frameW);
      if (cfg.offY) card.root.position.addScaledVector(_hy.setFromMatrixColumn(camera.matrixWorld, 1), cfg.offY * (frameW / camera.aspect));
      card.root.lookAt(camera.position);
      card.root.scale.setScalar((frameW * cfg.w) / 10);
      card.update(dt, elapsed);
    }
  }

  /* ---- sizing ---- */
  function resize() {
    if (disposed) return;
    const w = Math.max(2, canvas.clientWidth || canvas.parentElement?.clientWidth || window.innerWidth);
    const h = Math.max(2, canvas.clientHeight || canvas.parentElement?.clientHeight || window.innerHeight);
    width = w;
    height = h;
    const pr = pixelRatio();
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    aspectFov = Math.max(1, 1.55 / camera.aspect);
    camera.updateProjectionMatrix();
    post?.resize(w, h, pr);
  }

  // the cinematic lens is always on
  resize();
  try {
    post = createPost({ renderer, scene, camera, width, height, pixelRatio: pixelRatio() });
  } catch (err) {
    console.warn("[descent] post-processing failed to initialise", err);
    renderer.dispose();
    descentStore.set({ ready: false });
    return null;
  }

  /* ---- screen anchor (optional HUD callout data) ---- */
  const _proj = new THREE.Vector3();
  function updateAnchor(p) {
    const st = descentStore.get();
    const name = p < 0.46 ? "rocket" : p < 0.7 ? "fighter" : "airliner";
    const v = vehicles[name];
    const a = st.anchor || (st.anchor = { x: 0, y: 0, visible: false, vehicle: name });
    if (!v) {
      a.visible = false;
      return;
    }
    v.engineAnchor.getWorldPosition(_proj);
    _proj.project(camera);
    a.vehicle = name;
    a.x = (_proj.x * 0.5 + 0.5) * width;
    a.y = (-_proj.y * 0.5 + 0.5) * height;
    a.visible = _proj.z > -1 && _proj.z < 1 && a.x > 0 && a.x < width && a.y > 0 && a.y < height;
  }

  /* ---- displayed progress: light exponential smoothing of the scroll (no speed cap, no leash) ---- */
  function stepProgress(dt) {
    const st = descentStore.get();
    if (st.override != null) {
      // frozen / scrubbed (lab, screenshots)
      displayed = clamp01(st.override);
      vel = 0;
      return;
    }
    const T = clamp01(st.scroll);
    if (st.guided) {
      // GUIDED: critically damped chase with a hard rate limit (never faster than MAX_SPEED, either direction)
      const err = T - displayed;
      const vdes = clamp(err * SMOOTH_K, -MAX_SPEED, MAX_SPEED);
      vel += (vdes - vel) * (1 - Math.exp(-dt / SMOOTH_TAU_V));
      vel = clamp(vel, -MAX_SPEED, MAX_SPEED);
      let next = displayed + vel * dt;
      if ((T - displayed) * (T - next) <= 0 || Math.abs(T - next) < 1e-5) {
        next = T;
        vel = 0;
      }
      displayed = clamp01(next);
      return;
    }
    // FREE: light exponential chase, no cap
    const next = displayed + (T - displayed) * (1 - Math.exp(-dt * SMOOTH_K));
    displayed = Math.abs(T - next) < 1e-5 ? T : clamp01(next);
    vel = 0;
  }

  /* ---- frame-time governor: lower the render scale in small steps when frames stay slow, restore slowly ---- */
  const GOV = { time: 0, frames: 0, cool: 10, lastDown: -1e9, lastUp: -1e9, ceil: 1, calm: 0, trial: false, preAvg: 0, prevScale: 1, noDownUntil: 0, slow: 0, dpr: window.devicePixelRatio || 1 };
  function governor(dt) {
    // the window moved to a display with another pixel ratio (or the browser zoom changed)
    const dprNow = window.devicePixelRatio || 1;
    if (dprNow !== GOV.dpr) {
      GOV.dpr = dprNow;
      resize();
    }
    if (dt <= 0 || dt > 0.25) return; // ignore hitches (tab switches, shader compiles)
    GOV.time += dt;
    GOV.frames++;
    if (GOV.time < 1.5) return; // evaluate over ~1.5 s windows
    const avg = GOV.time / GOV.frames;
    GOV.time = 0;
    GOV.frames = 0;
    if (elapsed < GOV.cool) return;
    if (GOV.trial) {
      // we stepped down last time: keep it only if it actually made frames faster. If the frame time did not
      // improve we are CPU-bound (or paced by the browser), so lower resolution just costs quality: undo it.
      GOV.trial = false;
      if (avg > GOV.preAvg * 0.93) {
        renderScale = GOV.prevScale;
        GOV.noDownUntil = elapsed + 120;
        GOV.cool = elapsed + 4;
        resize();
        return;
      }
    }
    GOV.slow = avg > 0.027 ? GOV.slow + 1 : 0; // slow for two windows in a row (~3 s) before acting
    if (GOV.slow >= 2 && renderScale > 0.76 && elapsed > GOV.noDownUntil) {
      GOV.slow = 0;
      // slow for ~1.5 s: step down; if we had just stepped up, remember that level is too much and never go back above it
      if (elapsed - GOV.lastUp < 25) GOV.ceil = Math.min(GOV.ceil, renderScale - 0.001);
      GOV.prevScale = renderScale;
      GOV.preAvg = avg;
      GOV.trial = true;
      renderScale = Math.max(0.75, renderScale - 0.08);
      GOV.lastDown = elapsed;
      GOV.cool = elapsed + 4;
      GOV.calm = 0;
      resize();
    } else if (avg < 0.0185 && renderScale < GOV.ceil) {
      GOV.calm++;
      // headroom for ~12 s in a row before stepping back up
      if (GOV.calm >= 8 && elapsed - GOV.lastDown > 15) {
        renderScale = Math.min(GOV.ceil, 1, renderScale + 0.04);
        GOV.lastUp = elapsed;
        GOV.cool = elapsed + 6;
        GOV.calm = 0;
        resize();
      }
    } else {
      GOV.calm = 0;
    }
  }

  /* ---- main ---- */
  const api = {
    get ready() {
      return ready && firstFrame;
    },
    get loaded() {
      return ready;
    },
    get progress() {
      return displayed;
    },
    camera,
    scene,
    resize,
    /** Advance the displayed progress (cheap; call every frame even when not rendering). */
    advance(dt = 1 / 60) {
      if (disposed) return displayed;
      dt = Math.min(Math.max(dt, 0), 0.1);
      stepProgress(dt);
      if (Math.abs(descentStore.get().progress - displayed) > 1e-9) descentStore.set({ progress: displayed });
      return displayed;
    },
    render(dt = 1 / 60) {
      if (disposed) return;
      dt = Math.min(Math.max(dt, 0), 0.1);
      elapsed += dt;
      const p = displayed;
      governor(dt);

      automate(p);
      place(p);
      updateCamera(p);
      const introOn = updateIntro(p, dt);

      // near-field dust: strong forward parallax in the intro and the climb, gone once we reach the rocket
      const dustVis = 1 - ss(0.2, 0.3, p);
      dust.mat.uniforms.uCam.value.copy(camera.position);
      dust.mat.uniforms.uDrift.value = p * 900;
      dust.mat.uniforms.uVis.value = dustVis;
      dust.mat.uniforms.uPx.value = pixelRatio();
      dust.pts.visible = dustVis > 0.003;

      const tension = Math.min(1, camVel.length() / 900);
      sky.setStreakStrength(baked ? ss(0.3, 0.9, tension) * 0.55 * (1 - ss(0.84, 0.9, p)) : 0);
      _vel.copy(camVel).multiplyScalar(0.07);
      const s = sky.update(skyP(p), elapsed, camera, _vel, pixelRatio());
      updateLights(p, s);
      updateVehicles(p, dt);

      post.setParams({
        focus: introOn ? introLens.focus : camera.position.distanceTo(lookAt),
        aperture: introLens.aperture,
        maxCoc: introLens.maxCoc,
        flare: state.flare,
        fade: 1 - ss(0.93, 0.985, p),
        whiteout: s.white,
        damp: Math.max(ss(0.49, 0.53, p) * (1 - ss(0.655, 0.675, p)), 0.8 * ss(0.33, 0.345, p) * (1 - ss(0.39, 0.41, p))), // fighter act, and the close rocket-engine frames (keep the five bells readable)
      });
      post.render(dt);

      updateAnchor(p);
      if (!firstFrame && ready) {
        firstFrame = true;
        descentStore.set({ ready: true, loadProgress: 1 });
        options.onReady?.();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      post?.dispose();
      sky.dispose();
      Object.values(cards).forEach((c) => c.dispose?.());
      contrail?.dispose?.();
      intro?.dispose();
      extraDisposables.forEach((d) => d.dispose?.());
      for (const v of Object.values(vehicles)) v.dispose && v.dispose();
      scene.traverse((o) => {
        if (o.isMesh || o.isPoints || o.isLine) o.geometry?.dispose?.();
      });
      Object.values(engineLights).forEach((l) => l.dispose?.());
      renderer.dispose();
      renderer.forceContextLoss?.();
      descentStore.set({ ready: false });
    },
  };

  loadAll.catch((err) => console.warn("[descent] load error", err));
  return api;
}

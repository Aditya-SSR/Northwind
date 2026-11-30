import * as THREE from "three";
import { applyReveal } from "./reveal";
import {
  buildFuselage,
  buildCanopy,
  canopyRing,
  buildWing,
  buildTail,
  buildStabilator,
  buildPod,
  buildDuct,
  buildNozzleSleeve,
  fusProfile,
  fusUpperY,
} from "./fighter-geometry";
import { makeFighterTextures } from "./fighter-textures";
import { createEngine, createPlume } from "./fighter-engine";

/**
 * Northwind NX-F "Tempest" air-superiority fighter (fictional, procedural).
 * Root-local space: +Z nose, +Y up, length 10 (nose z=+5, nozzles z=-5).
 */

const ENGINE_X = 0.5;
const ENGINE_Z = -1.45; // fan face
const REVEAL_RANGE = [-4.95, -1.3];

export async function createFighter(opts = {}) {
  const tex = makeFighterTextures();
  const disposables = [];
  const track = (o) => {
    disposables.push(o);
    return o;
  };

  const root = new THREE.Group();
  root.name = "fighter";

  /* ------------------------------ materials ------------------------------ */
  const hull = (map, bump, extra = {}) =>
    track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map,
        bumpMap: bump,
        bumpScale: 2.2,
        roughness: 0.56,
        metalness: 0.14,
        ...extra,
      })
    );
  const topMat = hull(tex.topMap, tex.topBump);
  const bellyMat = hull(tex.bellyMap, tex.bellyBump);
  const wingMat = hull(tex.wingMap, tex.wingBump);
  const tailMat = hull(tex.tailMap, tex.tailBump);
  const stabMat = hull(tex.stabMap, tex.stabBump);
  const podMat = hull(tex.podMap, tex.podBump);
  const graphite = track(new THREE.MeshStandardMaterial({ color: 0x2a2e35, roughness: 0.62, metalness: 0.35 }));
  const graphiteDS = track(new THREE.MeshStandardMaterial({ color: 0x2a2e35, roughness: 0.62, metalness: 0.35, side: THREE.DoubleSide }));
  const ductMat = track(new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.75, metalness: 0.3, side: THREE.DoubleSide }));
  const frameMat = track(new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.55, metalness: 0.7 }));
  const orangeMat = track(new THREE.MeshStandardMaterial({ color: 0xff5a00, roughness: 0.4, metalness: 0.3 }));
  const lightMat = track(new THREE.MeshStandardMaterial({ color: 0xff5a00, emissive: 0xff5a00, emissiveIntensity: 2.5, roughness: 0.4 }));
  const canopyMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x1a232e,
      metalness: 0.0,
      roughness: 0.04,
      transmission: 0.82,
      thickness: 0.25,
      ior: 1.5,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      attenuationColor: new THREE.Color(0x0a1118),
      attenuationDistance: 0.6,
      envMapIntensity: 1.6,
      specularIntensity: 1,
    })
  );

  const mesh = (geo, mat, parent, name) => {
    track(geo);
    const m = new THREE.Mesh(geo, mat);
    if (name) m.name = name;
    if (parent) parent.add(m);
    return m;
  };
  const mirrored = (m, parent) => {
    const c = m.clone();
    c.scale.x *= -1;
    c.position.x *= -1;
    (parent || m.parent).add(c);
    return c;
  };

  /* -------------------------------- fuselage ------------------------------ */
  const shell = new THREE.Group();
  shell.name = "fighter-shell";
  root.add(shell);

  const fus = buildFuselage();
  mesh(fus.upper, topMat, shell, "fuselage-upper");
  mesh(fus.lower, bellyMat, shell, "fuselage-lower");
  mesh(fus.cap, graphiteDS, shell, "aft-cap");

  const sleeveGeo = buildNozzleSleeve();
  track(sleeveGeo);
  const sleeveMat = track(new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.7, metalness: 0.25 }));
  [1, -1].forEach((sx) => {
    const m = new THREE.Mesh(sleeveGeo, sleeveMat);
    m.position.x = sx * ENGINE_X;
    m.name = "nozzle-sleeve";
    shell.add(m);
  });

  /* ------------------------------ side bodies ----------------------------- */
  const hullFixed = new THREE.Group();
  hullFixed.name = "fighter-hull";
  root.add(hullFixed);

  const pod = buildPod();
  const podMesh = mesh(pod.geo, podMat, hullFixed, "intake-pod");
  mirrored(podMesh);

  const duct = buildDuct(pod.lip, [ENGINE_X, 0], 0.335, ENGINE_Z, 1.3);
  const ductMesh = mesh(duct, ductMat, hullFixed, "intake-duct");
  mirrored(ductMesh);

  // diamond (DSI) bump on the inboard wall of each intake
  {
    const g = new THREE.ConeGeometry(0.2, 0.62, 4, 1, false);
    g.rotateX(Math.PI / 2);
    g.rotateZ(Math.PI / 4);
    g.scale(0.85, 1, 1);
    const m = mesh(g, hull(tex.podMap, tex.podBump, { map: null, bumpMap: null, color: 0xc9ced6 }), hullFixed, "dsi");
    m.position.set(0.45, -0.24, 1.18);
    mirrored(m);
  }

  /* ------------------------- wings, tails, stabilators -------------------- */
  const wingMesh = mesh(buildWing(), wingMat, hullFixed, "wing");
  mirrored(wingMesh);
  const tailMesh = mesh(buildTail(), tailMat, hullFixed, "tail");
  mirrored(tailMesh);
  const stabMesh = mesh(buildStabilator(), stabMat, hullFixed, "stabilator");
  mirrored(stabMesh);

  // nav / accent lights
  {
    const g = new THREE.SphereGeometry(0.024, 12, 8);
    const m = mesh(g, lightMat, hullFixed, "nav-wingtip");
    m.position.set(3.56, 0.17, -2.2);
    mirrored(m);
    const m2 = mesh(g, lightMat, hullFixed, "nav-stab");
    m2.position.set(2.93, 0.27, -4.7);
    mirrored(m2);
  }

  /* --------------------------- canopy + cockpit --------------------------- */
  const canopy = mesh(buildCanopy(), canopyMat, hullFixed, "canopy");
  {
    // arches
    [2.78, 1.45].forEach((z) => {
      const pts = canopyRing(z, 18, 1.0, 1.0, 0.004);
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.011, 6);
      mesh(g, graphite, hullFixed, "canopy-arch");
    });
    // sill
    const sillPts = [];
    for (let i = 0; i <= 30; i++) {
      const z = 3.15 - (3.15 - 0.8) * (i / 30);
      const w = Math.max(0.005, Math.min(0.3, 0.3 * Math.sin(((3.15 - z) / 2.35) * Math.PI) ** 0.55 + 0.02));
      sillPts.push(new THREE.Vector3(w, fusUpperY(z, w) - 0.02, z));
    }
    const left = sillPts.map((p) => new THREE.Vector3(-p.x, p.y, p.z));
    [sillPts, left].forEach((pts) => {
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.016, 6);
      mesh(g, graphite, hullFixed, "canopy-sill");
    });
    // cockpit interior (seen through the glass)
    const top = (z) => fusProfile.top(z) - 0.02;
    const tub = mesh(new THREE.BoxGeometry(0.26, 0.05, 1.2), graphite, hullFixed, "cockpit-floor");
    tub.position.set(0, top(2.0) + 0.04, 1.9);
    const seat = mesh(new THREE.BoxGeometry(0.22, 0.22, 0.26), graphite, hullFixed, "seat");
    seat.position.set(0, top(1.65) + 0.1, 1.6);
    const head = mesh(new THREE.BoxGeometry(0.14, 0.1, 0.08), frameMat, hullFixed, "headrest");
    head.position.set(0, top(1.65) + 0.2, 1.46);
    const hud = mesh(new THREE.BoxGeometry(0.12, 0.01, 0.08), orangeMat, hullFixed, "hud-glow");
    hud.position.set(0, top(2.6) + 0.2, 2.5);
  }

  /* ------------------------ internal airframe structure ------------------- */
  const internals = new THREE.Group();
  internals.name = "fighter-internals";
  root.add(internals);
  {
    const ringPts = (z) => {
      const W = fusProfile.W(z);
      const top = fusProfile.top(z);
      const bot = fusProfile.bot(z);
      const c = fusProfile.chine(z);
      const pts = [];
      for (let k = 0; k <= 14; k++) {
        const x = W * (1 - (2 * k) / 14);
        pts.push([x, c + (top - c) * (1 - Math.pow(Math.abs(x) / W, 2.0))]);
      }
      for (let k = 1; k < 10; k++) {
        const x = W * (-1 + (2 * k) / 10);
        pts.push([x, c - (c - bot) * (1 - Math.pow(Math.abs(x) / W, 2.4))]);
      }
      return pts;
    };
    [-1.7, -2.6, -3.5, -4.3].forEach((z) => {
      const pts = ringPts(z);
      const outer = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0] * 0.985, p[1] * 0.985 - 0.005)));
      const hole = new THREE.Path(pts.map((p) => new THREE.Vector2(p[0] * 0.93, p[1] * 0.92 - 0.005)).reverse());
      outer.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(outer, { depth: 0.03, bevelEnabled: false });
      const m = mesh(g, frameMat, internals, "frame");
      m.position.z = z;
      // engine saddles
      [1, -1].forEach((sx) => {
        const rg = new THREE.RingGeometry(0.35, 0.4, 36);
        const r = mesh(rg, frameMat, internals, "saddle");
        r.material = frameMat;
        r.position.set(sx * ENGINE_X, 0, z + 0.015);
      });
    });
    // longerons
    [
      [0.86, 0.02],
      [0.86, -0.14],
      [-0.86, 0.02],
      [-0.86, -0.14],
    ].forEach(([x, y]) => {
      const m = mesh(new THREE.BoxGeometry(0.04, 0.04, 3.4), frameMat, internals, "longeron");
      m.position.set(x, y, -3.0);
    });
    // keel web between the engines
    const keel = mesh(new THREE.BoxGeometry(0.035, 0.7, 3.4), frameMat, internals, "keel");
    keel.position.set(0, 0.0, -3.0);
    const bridge = mesh(new THREE.BoxGeometry(0.2, 0.025, 3.4), frameMat, internals, "keel-top");
    bridge.position.set(0, 0.3, -3.0);
    // orange bus-bar accent running the keel
    const bus = mesh(new THREE.BoxGeometry(0.012, 0.012, 3.3), orangeMat, internals, "bus");
    bus.position.set(0.022, 0.08, -3.0);
  }

  /* -------------------------------- engines ------------------------------- */
  const engine = new THREE.Group();
  engine.name = "fighter-engines";
  root.add(engine);

  const engines = [1, -1].map((sx) => {
    const e = createEngine(tex);
    e.group.position.set(sx * ENGINE_X, 0, ENGINE_Z);
    if (sx < 0) e.group.scale.x = -1;
    engine.add(e.group);
    const plume = createPlume(0.2);
    plume.group.position.set(sx * ENGINE_X, 0, ENGINE_Z - 2.6);
    engine.add(plume.group);
    return { e, plume };
  });

  const engineAnchor = new THREE.Object3D();
  engineAnchor.name = "engine-anchor";
  engineAnchor.position.set(0, 0.04, -3.2);
  root.add(engineAnchor);

  const bayLight = new THREE.PointLight(0xff6a1a, 0, 4.5, 2);
  bayLight.position.set(0, 0.0, -3.9);
  root.add(bayLight);

  /* --------------------------------- reveal ------------------------------- */
  const reveal = applyReveal(shell, {
    axis: [0, 0, 1],
    range: REVEAL_RANGE,
    root,
    noiseScale: 1.5,
    mix: 0.5,
    edgeWidth: 0.1,
    edgeIntensity: 5,
  });
  root.updateMatrixWorld(true);
  reveal.update();

  /* ----------------------------- state / control -------------------------- */
  let revealP = 0;
  let thrustTarget = 0.0;
  let thrust = 0;

  const applyThrust = () => {
    engines.forEach(({ e, plume }) => {
      e.setThrust(thrust);
      void plume;
    });
  };
  applyThrust();

  const labels = [
    { name: "canopy", position: new THREE.Vector3(0, 0.82, 2.1), text: "Frameless bubble canopy" },
    { name: "intake", position: new THREE.Vector3(1.05, -0.2, 1.3), text: "Diamond-section side intakes" },
    { name: "engine", position: new THREE.Vector3(0.5, 0.35, -3.0), text: 'NX-F120 "Tempest" afterburning turbofan x2' },
    { name: "weapons-bay", position: new THREE.Vector3(0, -0.5, -0.3), text: "Internal weapons bay" },
    { name: "nozzle", position: new THREE.Vector3(-0.5, 0.1, -5.0), text: "2D vectoring nozzle" },
  ];

  const api = {
    root,
    engine,
    engineAnchor,
    length: 10,
    labels,
    shell,
    setReveal(p) {
      revealP = THREE.MathUtils.clamp(p, 0, 1);
      reveal.setProgress(revealP);
    },
    setThrust(p) {
      thrustTarget = THREE.MathUtils.clamp(p, 0, 1);
      if (opts.instantThrust !== false) {
        thrust = thrustTarget;
        applyThrust();
      }
    },
    update(dt = 0.016, t = 0) {
      if (thrust !== thrustTarget) {
        thrust += (thrustTarget - thrust) * Math.min(1, dt * 8);
        if (Math.abs(thrust - thrustTarget) < 0.002) thrust = thrustTarget;
        applyThrust();
      }
      const flick = 0.92 + 0.08 * Math.sin(t * 53) * Math.sin(t * 17.3 + 1);
      engines.forEach(({ e, plume }, i) => {
        e.update(dt, thrust);
        plume.set(t + i * 0.37, thrust, flick);
      });
      bayLight.intensity = 5 * Math.pow(thrust, 1.2) * THREE.MathUtils.smoothstep(revealP, 0.05, 0.6) * flick;
      reveal.update();
    },
    dispose() {
      reveal.dispose();
      engines.forEach(({ e, plume }) => {
        e.dispose();
        plume.dispose();
      });
      disposables.forEach((d) => d.dispose && d.dispose());
      tex.list.forEach((t) => t.dispose());
      root.traverse((o) => {
        if (o.isMesh && o.geometry) o.geometry.dispose();
      });
    },
  };
  return api;
}

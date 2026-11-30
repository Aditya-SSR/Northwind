import * as THREE from "three";

/* ---------------------------------------------------------------------------
 * NX-F120 "Tempest" afterburning turbofan.
 * Engine-local space: fan face at origin, axis along -Z (aft). s = distance aft.
 * Total length 3.5 (fan face -> nozzle exit).
 * ------------------------------------------------------------------------- */

export const ENGINE_LENGTH = 3.5;
const TAU = Math.PI * 2;

const HEAT_STOPS = [
  [0.0, [0.74, 0.75, 0.78]],
  [0.28, [0.72, 0.7, 0.66]],
  [0.44, [0.78, 0.6, 0.3]],
  [0.58, [0.42, 0.4, 0.66]],
  [0.7, [0.26, 0.32, 0.55]],
  [0.84, [0.33, 0.21, 0.16]],
  [1.0, [0.6, 0.26, 0.08]],
];

function heatColor(t, out) {
  t = THREE.MathUtils.clamp(t, 0, 1);
  for (let i = 0; i < HEAT_STOPS.length - 1; i++) {
    const a = HEAT_STOPS[i];
    const b = HEAT_STOPS[i + 1];
    if (t <= b[0]) {
      const k = (t - a[0]) / (b[0] - a[0]);
      return out.setRGB(
        a[1][0] + (b[1][0] - a[1][0]) * k,
        a[1][1] + (b[1][1] - a[1][1]) * k,
        a[1][2] + (b[1][2] - a[1][2]) * k
      );
    }
  }
  return out.setRGB(...HEAT_STOPS[HEAT_STOPS.length - 1][1]);
}

function colorize(geo, heatFrom = 0, heatTo = 1) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const s = -pos.getZ(i);
    heatColor(heatFrom + (heatTo - heatFrom) * (s / ENGINE_LENGTH), c);
    col[i * 3] = c.r * 0.78;
    col[i * 3 + 1] = c.g * 0.78;
    col[i * 3 + 2] = c.b * 0.78;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Lathe about the engine axis. profile = [[radius, s], ...] */
function lathe(profile, seg = 48) {
  const g = new THREE.LatheGeometry(profile.map(([r, s]) => new THREE.Vector2(r, s)), seg);
  g.rotateX(-Math.PI / 2); // lathe +Y -> -Z (aft)
  return g;
}

function bladeGeometry({ r0, r1, chord, stag0, stag1, segs = 5 }) {
  const pos = [];
  const idx = [];
  const uv = [];
  for (let j = 0; j <= segs; j++) {
    const t = j / segs;
    const r = r0 + (r1 - r0) * t;
    const a = stag0 + (stag1 - stag0) * t;
    const hy = (Math.sin(a) * chord) / 2;
    const hz = (Math.cos(a) * chord) / 2;
    // slight camber so blades catch highlights
    const camber = Math.sin(t * Math.PI) * 0.0;
    pos.push(r, -hy, -hz + camber, r, hy, hz + camber);
    uv.push(0, t, 1, t);
  }
  for (let j = 0; j < segs; j++) {
    const a = j * 2;
    idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function bladeRow(geo, mat, count, s, phase = 0) {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const d = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    d.position.set(0, 0, -s);
    d.rotation.set(0, 0, phase + (i / count) * TAU);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

function ringOf(geo, mat, count, r, s, rotFn) {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const d = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    d.position.set(Math.cos(a) * r, Math.sin(a) * r, -s);
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 1, 1);
    if (rotFn) rotFn(d, a);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

// interpolation helpers over a [[s, r], ...] table
function tab(points) {
  return (s) => {
    if (s <= points[0][0]) return points[0][1];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (s <= b[0]) return a[1] + ((s - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
    }
    return points[points.length - 1][1];
  };
}

const casingR = tab([
  [0, 0.335], [0.36, 0.335], [1.1, 0.268], [1.2, 0.3], [1.7, 0.3], [1.75, 0.28], [2.3, 0.3], [2.35, 0.31], [3.0, 0.31],
]);
const hubR = tab([[0.1, 0.09], [0.4, 0.095], [1.05, 0.15], [1.15, 0.13], [1.7, 0.125], [1.8, 0.15], [2.25, 0.17]]);

export function createEngine(tex) {
  const group = new THREE.Group();
  group.name = "engine-nxf120";
  const disposables = [];
  const track = (o) => {
    disposables.push(o);
    return o;
  };
  const glowMats = []; // { mat, base, gain }
  const glow = (mat, base, gain) => {
    glowMats.push({ mat, base, gain });
    return mat;
  };

  /* ---------------- materials ---------------- */
  const titanium = track(new THREE.MeshStandardMaterial({ color: 0xc2c4c9, metalness: 1, roughness: 0.3, side: THREE.DoubleSide }));
  const steel = track(new THREE.MeshStandardMaterial({ color: 0x80848b, metalness: 1, roughness: 0.42 }));
  const darkSteel = track(new THREE.MeshStandardMaterial({ color: 0x41454c, metalness: 0.9, roughness: 0.5 }));
  const bladeMat = track(new THREE.MeshStandardMaterial({ color: 0xd2d4d8, metalness: 1, roughness: 0.24, side: THREE.DoubleSide }));
  const hotBlade = glow(
    track(new THREE.MeshStandardMaterial({ color: 0x8d6f5c, metalness: 1, roughness: 0.38, side: THREE.DoubleSide, emissive: 0xff4a00, emissiveIntensity: 0.1 })),
    0.1,
    0.9
  );
  const orangeAnod = track(new THREE.MeshStandardMaterial({ color: 0xff5a00, metalness: 0.55, roughness: 0.35 }));
  const spinnerMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex.spinner.clone(), metalness: 0.75, roughness: 0.22 }));
  spinnerMat.map.repeat.set(3, 1);
  spinnerMat.map.needsUpdate = true;
  disposables.push(spinnerMat.map);

  const caseMat = (len, heatA, heatB, glowGain = 0, useWindows = true) => {
    const m = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      metalness: 0.95,
      roughness: 0.38,
      side: THREE.DoubleSide,
    });
    if (useWindows) {
      const a = tex.windows.clone();
      a.repeat.set(1, Math.max(1, Math.round(len / 0.34)));
      a.needsUpdate = true;
      m.alphaMap = a;
      m.alphaTest = 0.5;
      disposables.push(a);
    }
    if (glowGain > 0) {
      const g = tex.glowRamp.clone();
      g.needsUpdate = true;
      m.emissiveMap = g;
      m.emissive = new THREE.Color(0xffffff);
      m.emissiveIntensity = 0;
      glow(m, 0.04, glowGain);
      disposables.push(g);
    }
    m.userData.heat = [heatA, heatB];
    return track(m);
  };

  const addCase = (parent, s0, s1, glowGain, windows = true) => {
    const pts = [];
    const n = 6;
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      pts.push([casingR(s), s]);
    }
    const g = colorize(lathe(pts, 64), 0, 1);
    const m = caseMat(s1 - s0, s0 / ENGINE_LENGTH, s1 / ENGINE_LENGTH, glowGain, windows);
    const mesh = new THREE.Mesh(g, m);
    disposables.push(g);
    parent.add(mesh);
    return mesh;
  };

  const torus = (r, tube, s, mat = steel, seg = 56) => {
    const g = new THREE.TorusGeometry(r, tube, 8, seg);
    disposables.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.z = -s;
    return m;
  };

  /* ---------------- static structure ---------------- */
  const stat = new THREE.Group();
  group.add(stat);

  // casing sections with cut-away windows
  addCase(stat, 0.0, 0.07, 0, false);
  addCase(stat, 0.07, 0.36, 0, true);
  addCase(stat, 0.36, 1.1, 0, true);
  addCase(stat, 1.1, 1.7, 0.5, true);
  addCase(stat, 1.7, 2.3, 0.9, true);
  addCase(stat, 2.3, 3.0, 1.5, true);
  [0.0, 0.07, 0.36, 1.1, 1.7, 2.3, 3.0].forEach((s) => {
    const r = casingR(s) + 0.004;
    const t = torus(r, s === 0 ? 0.016 : 0.011, s, s > 1.6 ? darkSteel : steel, 64);
    stat.add(t);
  });

  // hub / shaft core
  {
    const core = colorize(lathe([[0.001, 0.1], ...[0.1, 0.4, 1.05, 1.15, 1.7, 1.8, 2.25].map((s) => [hubR(s), s]), [0.17, 2.3], [0.15, 2.45], [0.095, 2.7], [0.035, 2.92], [0.001, 3.0]], 40), 0.1, 0.9);
    disposables.push(core);
    const mat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: 1, roughness: 0.4 }));
    stat.add(new THREE.Mesh(core, mat));
  }

  // fan outlet guide vanes + compressor stators
  const statorGeo = (r0, r1, chord, st) => track(bladeGeometry({ r0, r1, chord, stag0: st, stag1: st * 0.7 }));
  stat.add(bladeRow(statorGeo(0.1, 0.33, 0.07, -0.55), steel, 26, 0.27));
  [0.55, 0.73, 0.91].forEach((s, i) => {
    const r1 = casingR(s) - 0.004;
    stat.add(bladeRow(statorGeo(hubR(s) - 0.004, r1, 0.055, -0.6 + i * 0.05), steel, 30, s, 0.05 * i));
  });

  // annular combustor: dome, liners, injectors
  {
    const dots = tex.dots.clone();
    dots.repeat.set(6, 2);
    dots.needsUpdate = true;
    disposables.push(dots);
    const lm = glow(
      track(new THREE.MeshStandardMaterial({ color: 0x3a3a3f, metalness: 0.9, roughness: 0.55, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: dots, emissiveIntensity: 0 })),
      0.03,
      2.2
    );
    const outer = lathe([[0.246, 1.22], [0.248, 1.45], [0.236, 1.66]], 56);
    const inner = lathe([[0.15, 1.22], [0.152, 1.45], [0.14, 1.66]], 56);
    disposables.push(outer, inner);
    stat.add(new THREE.Mesh(outer, lm), new THREE.Mesh(inner, lm));
    const dome = torus(0.2, 0.05, 1.22, lm, 56);
    stat.add(dome);
    const injGeo = track(new THREE.CylinderGeometry(0.012, 0.007, 0.1, 8));
    injGeo.rotateX(Math.PI / 2);
    stat.add(ringOf(injGeo, orangeAnod, 16, 0.2, 1.15));
    // fuel manifold
    stat.add(torus(0.31, 0.012, 1.12, orangeAnod, 64));
  }

  // turbine static: NGV + LPT stators + exit frame struts
  stat.add(bladeRow(statorGeo(0.15, 0.265, 0.06, 0.6), hotBlade, 24, 1.66));
  [1.98, 2.1].forEach((s, i) => stat.add(bladeRow(statorGeo(0.16, 0.285, 0.055, 0.55 + i * 0.04), hotBlade, 28, s)));
  {
    const strutGeo = track(new THREE.BoxGeometry(0.014, 0.14, 0.11));
    const mesh = ringOf(strutGeo, darkSteel, 8, 0.235, 2.3, (d, a) => {
      d.rotation.z = a - Math.PI / 2;
    });
    stat.add(mesh);
  }

  // afterburner spray rings, spray bars, flame-holders
  {
    const hot = glow(
      track(new THREE.MeshStandardMaterial({ color: 0x5a4034, metalness: 0.9, roughness: 0.45, emissive: 0xff4a00, emissiveIntensity: 0 })),
      0.05,
      2.4
    );
    [0.1, 0.18, 0.26].forEach((r) => stat.add(torus(r, 0.008, 2.42, steel, 48)));
    const barGeo = track(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 6));
    // radial bars: cylinder along local Y rotated to point outward
    stat.add(
      ringOf(barGeo, steel, 12, 0.19, 2.42, (d, a) => {
        d.rotation.z = a - Math.PI / 2; // cylinder Y axis -> radial
      })
    );
    const flameGeo = track(new THREE.TorusGeometry(1, 0.02, 4, 56));
    [0.13, 0.22].forEach((r, i) => {
      const m = new THREE.Mesh(flameGeo, hot);
      m.scale.set(r, r, 1.6);
      m.position.z = -(2.55 + i * 0.1);
      stat.add(m);
    });
    const spokeGeo = track(new THREE.BoxGeometry(0.014, 0.19, 0.012));
    stat.add(
      ringOf(spokeGeo, hot, 6, 0.2, 2.6, (d, a) => {
        d.rotation.z = a - Math.PI / 2;
      })
    );
  }

  // plumbing along the casing
  {
    const pipeMat = steel;
    const make = (ang, rad, mat, s0 = 0.4, s1 = 2.2) => {
      const pts = [];
      for (let i = 0; i <= 14; i++) {
        const s = s0 + ((s1 - s0) * i) / 14;
        const wob = Math.sin(i * 0.9 + ang * 3) * 0.012;
        const r = casingR(s) + rad + wob;
        pts.push(new THREE.Vector3(Math.cos(ang) * r, Math.sin(ang) * r, -s));
      }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 50, 0.0085, 6);
      disposables.push(g);
      stat.add(new THREE.Mesh(g, mat));
    };
    make(0.45, 0.026, pipeMat);
    make(1.85, 0.03, orangeAnod, 0.2, 1.3);
    make(3.5, 0.026, pipeMat, 0.5, 2.6);
    make(5.0, 0.03, darkSteel, 0.3, 2.0);
    // gearbox
    const gb = new THREE.Mesh(track(new THREE.BoxGeometry(0.2, 0.07, 0.3)), darkSteel);
    gb.position.set(0, -0.375, -0.5);
    stat.add(gb);
    const gb2 = new THREE.Mesh(track(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 12)), titanium);
    gb2.rotation.x = Math.PI / 2;
    gb2.position.set(0, -0.375, -0.72);
    stat.add(gb2);
  }

  /* ---------------- rotating spools ---------------- */
  const lp = new THREE.Group(); // fan + LPT
  const hp = new THREE.Group(); // compressor + HPT
  group.add(lp, hp);

  // spinner
  {
    const g = lathe([[0.002, -0.17], [0.03, -0.13], [0.062, -0.07], [0.086, -0.01], [0.095, 0.06]], 36);
    disposables.push(g);
    lp.add(new THREE.Mesh(g, spinnerMat));
  }
  // fan blades (wide-chord, 22)
  lp.add(bladeRow(track(bladeGeometry({ r0: 0.085, r1: 0.33, chord: 0.11, stag0: 1.1, stag1: 0.68, segs: 6 })), bladeMat, 22, 0.1));
  // compressor rotors
  [0.46, 0.64, 0.82, 1.0].forEach((s, i) => {
    const r1 = casingR(s) - 0.012;
    hp.add(bladeRow(track(bladeGeometry({ r0: hubR(s) - 0.004, r1, chord: 0.062, stag0: 0.95, stag1: 0.6 })), bladeMat, 34 + i * 2, s, 0.1 * i));
  });
  // HP turbine
  hp.add(bladeRow(track(bladeGeometry({ r0: 0.15, r1: 0.27, chord: 0.075, stag0: 0.9, stag1: 0.5 })), hotBlade, 30, 1.74));
  // LP turbine
  [1.92, 2.04, 2.16].forEach((s, i) => {
    lp.add(bladeRow(track(bladeGeometry({ r0: 0.16, r1: 0.275 + i * 0.01, chord: 0.07, stag0: 0.85, stag1: 0.5 })), hotBlade, 34 + i * 4, s, 0.07 * i));
  });
  // rotor discs (thin plates that also give the fan a solid look)
  {
    const discGeo = track(new THREE.CylinderGeometry(1, 1, 0.012, 40));
    discGeo.rotateX(Math.PI / 2);
    const disc = (r, s, mat) => {
      const m = new THREE.Mesh(discGeo, mat);
      m.scale.set(r, r, 1);
      m.position.z = -s;
      return m;
    };
    lp.add(disc(0.12, 0.1, steel));
    [0.46, 0.64, 0.82, 1.0].forEach((s) => hp.add(disc(hubR(s) + 0.02, s, steel)));
    hp.add(disc(0.17, 1.74, hotBlade));
    [1.92, 2.04, 2.16].forEach((s) => lp.add(disc(0.18, s, hotBlade)));
  }

  /* ---------------- variable-geometry nozzle ---------------- */
  const PETALS = 16;
  const nozzle = new THREE.Group();
  group.add(nozzle);
  const petalGeos = [];
  const mkPetal = (w0, w1, len) => {
    const g = new THREE.BufferGeometry();
    const rows = 5;
    const pos = [];
    const uv = [];
    const idx = [];
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const w = w0 + (w1 - w0) * t;
      for (let i = 0; i <= 2; i++) {
        const x = (i - 1) * w * 0.5;
        pos.push(x, -x * x * 1.6, -len * t); // slight cylindrical curvature
        uv.push(i / 2, t);
      }
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < 2; i++) {
        const a = j * 3 + i;
        idx.push(a, a + 1, a + 4, a, a + 4, a + 3);
      }
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // heat tint along the petal (hinge cooler, tip hotter)
    const c = new THREE.Color();
    const col = [];
    for (let i = 0; i < pos.length / 3; i++) {
      const s = -pos[i * 3 + 2] / len;
      heatColor(0.52 + s * 0.46, c);
      col.push(c.r, c.g, c.b);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    petalGeos.push(g);
    return g;
  };
  const petalMatInner = glow(
    track(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: 1, roughness: 0.4, side: THREE.DoubleSide, emissive: 0xff3a00, emissiveIntensity: 0 })),
    0.04,
    0.55
  );
  const petalMatOuter = glow(
    track(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: 1, roughness: 0.5, side: THREE.DoubleSide, emissive: 0xff3a00, emissiveIntensity: 0 })),
    0.02,
    0.3
  );
  const PETAL_LEN = 0.52;
  const innerPetals = new THREE.InstancedMesh(mkPetal(0.145, 0.095, PETAL_LEN), petalMatInner, PETALS);
  const outerPetals = new THREE.InstancedMesh(mkPetal(0.17, 0.115, PETAL_LEN + 0.04), petalMatOuter, PETALS);
  innerPetals.frustumCulled = outerPetals.frustumCulled = false;
  nozzle.add(innerPetals, outerPetals);
  nozzle.add(torus(0.318, 0.02, 3.0, darkSteel, 64));
  // actuators
  {
    const g = track(new THREE.CylinderGeometry(0.008, 0.008, 0.46, 6));
    g.rotateX(Math.PI / 2);
    const m = ringOf(g, titanium, 8, 0.345, 2.92, (d, a) => {
      d.rotation.x = 0;
      d.position.set(Math.cos(a) * 0.345, Math.sin(a) * 0.345, -2.92);
    });
    nozzle.add(m);
  }

  const dummy = new THREE.Object3D();
  let nozzleBeta = -1;
  function setNozzle(beta) {
    if (Math.abs(beta - nozzleBeta) < 0.002) return;
    nozzleBeta = beta;
    const layers = [
      { mesh: innerPetals, r0: 0.305, phase: 0, s: 3.0 },
      { mesh: outerPetals, r0: 0.325, phase: Math.PI / PETALS, s: 2.99 },
    ];
    layers.forEach((L) => {
      for (let i = 0; i < PETALS; i++) {
        const a = L.phase + (i / PETALS) * TAU;
        dummy.position.set(Math.cos(a) * L.r0, Math.sin(a) * L.r0, -L.s);
        dummy.rotation.set(-beta, 0, a - Math.PI / 2, "ZYX");
        dummy.updateMatrix();
        L.mesh.setMatrixAt(i, dummy.matrix);
      }
      L.mesh.instanceMatrix.needsUpdate = true;
    });
  }
  setNozzle(0.3);

  /* ---------------- state / update ---------------- */
  let thrust = 0;
  function applyThrust(p) {
    thrust = p;
    glowMats.forEach(({ mat, base, gain }) => {
      mat.emissiveIntensity = base + gain * Math.pow(p, 1.4);
    });
    // idle: throat nearly closed ... afterburner: wide open
    setNozzle(0.34 - 0.27 * p);
  }
  applyThrust(0);

  return {
    group,
    exitRadius: (p = thrust) => 0.305 - PETAL_LEN * Math.sin(0.34 - 0.27 * p),
    setThrust: applyThrust,
    update(dt, p) {
      lp.rotation.z -= dt * (3 + 11 * p);
      hp.rotation.z += dt * (4.5 + 13 * p);
    },
    dispose() {
      disposables.forEach((d) => d.dispose && d.dispose());
      petalGeos.forEach((g) => g.dispose());
      [innerPetals, outerPetals].forEach((m) => m.dispose && m.dispose());
    },
  };
}

/* ---------------------------------------------------------------------------
 * Afterburner plume (additive shader cone with shock diamonds)
 * ------------------------------------------------------------------------- */

const PLUME_VERT = /* glsl */ `
uniform float uTime;
uniform float uLen;
uniform float uThrust;
varying float vT;
varying vec3 vN;
varying vec3 vV;
void main() {
  vT = uv.y;
  float dist = vT * uLen;
  // diamonds pinch / swell the plume column
  float cell = 0.62 + 0.25 * uThrust;
  float wob = sin(dist / cell * 6.2831853) * 0.07 * uThrust * exp(-dist * 0.28);
  vec3 p = position;
  p.xy *= (1.0 + wob);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const PLUME_FRAG = /* glsl */ `
uniform float uTime;
uniform float uLen;
uniform float uThrust;
uniform float uIntensity;
uniform float uCore;     // 0 = outer glow layer, 1 = inner hot core layer
uniform float uSeed;
varying float vT;
varying vec3 vN;
varying vec3 vV;

float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
}

void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vV);
  float facing = clamp(abs(dot(n, v)), 0.0, 1.0);
  float dist = vT * uLen;
  float edge = pow(facing, mix(1.1, 2.6, uCore));

  float fadeTail = pow(clamp(1.0 - vT, 0.0, 1.0), mix(1.6, 0.85, uThrust + uCore * 0.3));
  float fadeHead = smoothstep(0.0, 0.03, vT);

  // turbulent flicker travelling down the column
  float tt = uTime * (9.0 + 14.0 * uThrust);
  float nz = vn(vec2(dist * 2.4 - tt, uSeed)) * 0.6 + vn(vec2(dist * 6.1 - tt * 1.7, uSeed + 4.0)) * 0.4;
  float flick = 0.7 + 0.55 * nz + 0.1 * sin(uTime * 61.0 + uSeed);

  // shock diamonds
  float cell = 0.62 + 0.25 * uThrust;
  float c = fract(dist / cell);
  float dia = exp(-pow((c - 0.5) * 3.6, 2.0)) * uThrust * exp(-dist * 0.2) * smoothstep(0.35, 0.9, uThrust);
  dia *= smoothstep(0.1, 0.5, dist);

  float a = edge * fadeTail * fadeHead * flick;
  a *= (0.5 + 2.2 * dia * uCore + 0.8 * uCore * facing);

  vec3 hot   = vec3(1.0, 0.8, 0.5);
  vec3 blue  = vec3(0.55, 0.72, 1.0);
  vec3 orng  = vec3(1.0, 0.36, 0.05);
  vec3 red   = vec3(0.9, 0.1, 0.02);
  vec3 outer = mix(red, orng, smoothstep(0.0, 0.5, fadeTail + dia));
  vec3 core  = mix(orng, hot, smoothstep(0.0, 0.7, fadeTail + dia * 1.2));
  core = mix(core, blue, (1.0 - uThrust) * 0.8 * smoothstep(0.0, 0.5, fadeTail));
  vec3 col = mix(outer, core, uCore) * (1.0 + dia * 1.5);

  gl_FragColor = vec4(col, clamp(a * uIntensity, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createPlume(geometryRadius = 0.2) {
  const group = new THREE.Group();
  group.name = "plume";
  // unit-length lathe: profile radius vs normalised length
  const pts = [];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const x = i / N;
    const r = geometryRadius * (1 + 0.55 * Math.pow(x, 0.7)) * Math.pow(Math.max(1 - Math.pow(x, 1.9), 0), 0.55);
    pts.push(new THREE.Vector2(r, x));
  }
  const geo = new THREE.LatheGeometry(pts, 40);
  geo.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uLen: { value: 4 },
    uThrust: { value: 0 },
    uIntensity: { value: 0 },
    uCore: { value: 0 },
    uSeed: { value: 0 },
  };
  const mk = (core, seed, scale) => {
    const u = THREE.UniformsUtils.clone(uniforms);
    u.uCore.value = core;
    u.uSeed.value = seed;
    const mat = new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: PLUME_VERT,
      fragmentShader: PLUME_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    mat.toneMapped = false;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.set(scale, scale, 1);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    group.add(mesh);
    return { mesh, mat, u };
  };
  const layers = [mk(0, 1.3, 1.0), mk(1, 7.7, 0.58)];

  return {
    group,
    set(time, thrust, flicker = 1) {
      const len = THREE.MathUtils.lerp(0.9, 4.8, Math.pow(thrust, 0.85));
      const w = THREE.MathUtils.lerp(0.7, 1.28, thrust);
      const intensity = (0.1 + 0.62 * Math.pow(thrust, 1.1)) * flicker;
      layers.forEach((L, i) => {
        L.u.uTime.value = time;
        L.u.uLen.value = len;
        L.u.uThrust.value = thrust;
        L.u.uIntensity.value = intensity * (i === 0 ? 0.9 : 1.1);
        L.mesh.scale.set(w * (i === 0 ? 1 : 0.58), w * (i === 0 ? 1 : 0.58), len);
      });
    },
    dispose() {
      geo.dispose();
      layers.forEach((L) => L.mat.dispose());
    },
  };
}

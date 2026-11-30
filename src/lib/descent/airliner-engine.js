import * as THREE from "three";

/**
 * NX-900 high-bypass turbofan (fictional). Built in the airliner source model's
 * own units (nacelle diameter ~1.7, axis along source +X), so it drops straight
 * into the nacelle of the GLB.  Internally the engine is built in a "lathe
 * frame": axis = +Y (forward), radial = XZ.  The outer group is rotated so that
 * the lathe +Y maps onto source +X.
 */

const ORANGE = 0xff5a00;
const TAU = Math.PI * 2;

const SPLINE = (pts, n) => new THREE.SplineCurve(pts.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(n);

/** Swept, twisted fan blade (lathe frame: radial +X, tangential +Z, axial +Y). */
function fanBladeGeometry(r0, r1) {
  const S = 12; // radial stations
  const C = 10; // chord samples
  const pos = [];
  const idx = [];
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i <= S; i++) {
      const t = i / S;
      const r = r0 + (r1 - r0) * t;
      const chord = 0.11 + 0.1 * Math.pow(t, 0.8);
      const tw = THREE.MathUtils.lerp(1.2, 0.5, Math.pow(t, 0.8)); // pitch from rotation plane
      const sweep = -0.1 * t * t;
      const th = 0.036 * (1 - 0.72 * t);
      for (let j = 0; j <= C; j++) {
        const s = j / C - 0.5;
        const shape = Math.sqrt(Math.max(0, 1 - 4 * s * s));
        const camber = 0.014 * Math.sin((s + 0.5) * Math.PI) * (1 - 0.5 * t);
        // chord direction (tangential cos, axial sin), normal perpendicular
        const cz = Math.cos(tw);
        const cy = Math.sin(tw);
        const nz = -cy;
        const ny = cz;
        const off = (side ? -0.5 : 0.5) * th * shape + camber;
        pos.push(r, s * chord * cy + off * ny, s * chord * cz + sweep + off * nz);
      }
    }
  }
  const row = C + 1;
  const sideOff = (S + 1) * row;
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i < S; i++) {
      for (let j = 0; j < C; j++) {
        const a = side * sideOff + i * row + j;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        if (side) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function bladeRing({ count, y, rHub, rTip, chord = 0.045, thick = 0.007, pitch = 0.5, material, phase = 0 }) {
  const geo = new THREE.BoxGeometry(1, chord, thick);
  const mesh = new THREE.InstancedMesh(geo, material, count);
  const m = new THREE.Matrix4();
  const len = rTip - rHub;
  for (let i = 0; i < count; i++) {
    const a = phase + (i / count) * TAU;
    m.makeRotationY(a);
    m.multiply(new THREE.Matrix4().makeTranslation(rHub + len / 2, y, 0));
    m.multiply(new THREE.Matrix4().makeRotationX(pitch));
    m.multiply(new THREE.Matrix4().makeScale(len, 1, 1));
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

export function buildNX900({ outwardPhi = 0, nacelleInnerR = 0.675 } = {}) {
  const outer = new THREE.Group(); // source frame: axis +X
  outer.rotation.z = -Math.PI / 2;
  const g = new THREE.Group(); // lathe frame
  outer.add(g);
  const own = [];
  const track = (o) => (own.push(o), o);

  // ---- materials -------------------------------------------------------
  const steel = track(new THREE.MeshStandardMaterial({ color: 0xb4bac2, metalness: 1, roughness: 0.28 }));
  const bladeMat = track(
    new THREE.MeshStandardMaterial({ color: 0xd3d7dd, metalness: 1, roughness: 0.2, side: THREE.DoubleSide })
  );
  const titan = track(new THREE.MeshStandardMaterial({ color: 0x6b717a, metalness: 1, roughness: 0.34 }));
  const graphite = track(new THREE.MeshStandardMaterial({ color: 0x2a2e35, metalness: 0.75, roughness: 0.48 }));
  const casing = track(
    new THREE.MeshStandardMaterial({ color: 0x8e949d, metalness: 1, roughness: 0.3, side: THREE.DoubleSide })
  );
  const casingIn = track(
    new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.8, roughness: 0.5, side: THREE.BackSide })
  );
  const hot = track(
    new THREE.MeshStandardMaterial({ color: 0x3a2a20, metalness: 1, roughness: 0.42, emissive: ORANGE, emissiveIntensity: 0.0 })
  );
  const glow = track(
    new THREE.MeshStandardMaterial({ color: 0x401400, emissive: ORANGE, emissiveIntensity: 0.5, roughness: 0.55 })
  );
  const copper = track(new THREE.MeshStandardMaterial({ color: 0xc2692a, metalness: 1, roughness: 0.3 }));
  const spinnerMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4048, metalness: 0.9, roughness: 0.28 }));

  [steel, titan, graphite, hot, glow, copper, spinnerMat].forEach((m) => (m.side = THREE.DoubleSide));

  // ---- fan + spinner ---------------------------------------------------
  const yFan = 0.9;
  const fan = new THREE.Group();
  fan.position.y = yFan;
  g.add(fan);
  const bladeGeo = track(fanBladeGeometry(0.19, 0.64));
  const NB = 20;
  const blades = new THREE.InstancedMesh(bladeGeo, bladeMat, NB);
  {
    const m = new THREE.Matrix4();
    for (let i = 0; i < NB; i++) {
      m.makeRotationY((i / NB) * TAU);
      blades.setMatrixAt(i, m);
    }
  }
  fan.add(blades);
  const hub = new THREE.Mesh(track(new THREE.CylinderGeometry(0.215, 0.22, 0.12, 40)), spinnerMat);
  fan.add(hub);
  {
    const pts = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28; // 0 tip .. 1 base
      pts.push(new THREE.Vector2(0.222 * Math.pow(Math.sin((t * Math.PI) / 2), 0.9) + 0.0005, yFan + 0.06 + 0.42 * (1 - t)));
    }
    const sp = new THREE.Mesh(track(new THREE.LatheGeometry(pts, 48)), spinnerMat);
    fan.add(sp);
    sp.position.y = -yFan; // geometry already in lathe-frame y; offset because fan group is positioned
    // spinner stripes: 3 thin orange spiral-ish bands as emissive rings
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.2, 0.0065, 8, 56)), glow);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.1;
    fan.add(ring);
  }

  // fan case + OGV ring
  const caseRing = new THREE.Mesh(
    track(new THREE.CylinderGeometry(nacelleInnerR - 0.01, nacelleInnerR - 0.01, 0.26, 72, 1, true)),
    casing
  );
  caseRing.position.y = yFan + 0.02;
  g.add(caseRing);
  const caseRim = new THREE.Mesh(track(new THREE.TorusGeometry(nacelleInnerR - 0.01, 0.008, 8, 80)), glow);
  caseRim.rotation.x = Math.PI / 2;
  caseRim.position.y = yFan + 0.15;
  g.add(caseRim);
  const ogv = track(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.15, 0.012), titan, 26));
  {
    const m = new THREE.Matrix4();
    const rIn = 0.265;
    const rOut = nacelleInnerR - 0.012;
    for (let i = 0; i < 26; i++) {
      m.makeRotationY((i / 26) * TAU + 0.07);
      m.multiply(new THREE.Matrix4().makeTranslation((rIn + rOut) / 2, 0.64, 0));
      m.multiply(new THREE.Matrix4().makeRotationX(0.32));
      m.multiply(new THREE.Matrix4().makeScale(rOut - rIn, 1, 1));
      ogv.setMatrixAt(i, m);
    }
  }
  g.add(ogv);

  // ---- core cowl with outward cut-away window --------------------------
  const wWin = 2.3; // radians
  const coreProfile = SPLINE(
    [
      [0.17, 0.62],
      [0.235, 0.56],
      [0.268, 0.45],
      [0.272, 0.2],
      [0.292, -0.02],
      [0.3, -0.12],
      [0.285, -0.34],
      [0.248, -0.52],
      [0.2, -0.78],
      [0.158, -1.08],
    ],
    80
  );
  const cowlOpen = new THREE.Mesh(
    track(new THREE.LatheGeometry(coreProfile, 72, outwardPhi + wWin / 2, TAU - wWin)),
    casing
  );
  g.add(cowlOpen);
  const cowlInner = new THREE.Mesh(
    track(new THREE.LatheGeometry(coreProfile.map((p) => new THREE.Vector2(p.x - 0.012, p.y)), 72, outwardPhi + wWin / 2, TAU - wWin)),
    casingIn
  );
  g.add(cowlInner);
  // window edge rails
  for (const sgn of [-1, 1]) {
    const phi = outwardPhi + (sgn * wWin) / 2;
    const rail = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, 1.7, 8)), glow);
    // follow the cowl mid-radius roughly (straight rail slightly inside the casing)
    rail.position.set(Math.sin(phi) * 0.285, -0.2, Math.cos(phi) * 0.285);
    g.add(rail);
  }

  // ---- rotor stack (compressor, shaft, combustor, turbine) --------------
  const rotor = new THREE.Group();
  g.add(rotor);
  const shaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.052, 0.052, 1.9, 20)), steel);
  shaft.position.y = -0.05;
  rotor.add(shaft);
  // compressor drum
  const drumPts = SPLINE(
    [
      [0.1, 0.56],
      [0.12, 0.48],
      [0.15, 0.32],
      [0.185, 0.12],
      [0.2, 0.0],
    ],
    30
  );
  const drum = new THREE.Mesh(track(new THREE.LatheGeometry(drumPts, 40)), titan);
  rotor.add(drum);
  const compR = (y) => THREE.MathUtils.lerp(0.1, 0.2, THREE.MathUtils.clamp((0.56 - y) / 0.56, 0, 1));
  const compStages = [0.5, 0.42, 0.34, 0.26, 0.18, 0.1];
  compStages.forEach((y, k) => {
    const hubR = compR(y) - 0.005;
    const tipR = THREE.MathUtils.lerp(0.255, 0.255 + 0.0, 1) - 0.012 - k * 0.0;
    rotor.add(bladeRing({ count: 34 + k * 2, y, rHub: hubR, rTip: Math.min(tipR, 0.268), material: bladeMat, pitch: 0.55, chord: 0.05 }));
  });
  // static vanes between rotor stages (fixed to casing)
  const stator = new THREE.Group();
  g.add(stator);
  compStages.slice(0, -1).forEach((y, k) => {
    const ym = y - 0.04;
    stator.add(
      bladeRing({ count: 30, y: ym, rHub: compR(ym) + 0.003, rTip: 0.264, material: titan, pitch: -0.45, chord: 0.036, phase: 0.1 + k * 0.05 })
    );
  });
  // combustor annulus (glowing)
  {
    const rI = 0.205;
    const rO = 0.268;
    const y0 = -0.05;
    const y1 = -0.4;
    // simple closed pill: build lathe of an ellipse
    const ell = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * TAU;
      ell.push(new THREE.Vector2((rI + rO) / 2 + Math.cos(a) * 0.5 * (rO - rI), (y0 + y1) / 2 + Math.sin(a) * 0.5 * (y0 - y1)));
    }
    const ring = new THREE.Mesh(track(new THREE.LatheGeometry(ell, 56)), glow);
    g.add(ring);
    // cooling-hole ribs over the liner
    for (let i = 0; i < 4; i++) {
      const t = new THREE.Mesh(track(new THREE.TorusGeometry((rI + rO) / 2 + 0.034, 0.005, 6, 56)), copper);
      t.rotation.x = Math.PI / 2;
      t.position.y = y1 + 0.06 + i * 0.075;
      g.add(t);
    }
  }
  // fuel injectors
  const inj = track(new THREE.InstancedMesh(new THREE.ConeGeometry(0.012, 0.06, 8), copper, 16));
  {
    const m = new THREE.Matrix4();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      m.makeTranslation(Math.sin(a) * 0.236, -0.02, Math.cos(a) * 0.236);
      inj.setMatrixAt(i, m);
    }
  }
  g.add(inj);
  // fuel manifold ring + feed line
  const manifold = new THREE.Mesh(track(new THREE.TorusGeometry(0.296, 0.014, 10, 72)), copper);
  manifold.rotation.x = Math.PI / 2;
  manifold.position.y = 0.08;
  g.add(manifold);
  const manifoldGlow = new THREE.Mesh(track(new THREE.TorusGeometry(0.296, 0.005, 8, 72)), glow);
  manifoldGlow.rotation.x = Math.PI / 2;
  manifoldGlow.position.y = 0.105;
  g.add(manifoldGlow);

  // turbine stages
  const turbStages = [-0.5, -0.6, -0.7];
  const turbHub = new THREE.Mesh(
    track(new THREE.LatheGeometry(SPLINE([[0.17, -0.44], [0.17, -0.6], [0.15, -0.8], [0.1, -0.92]], 20), 40)),
    hot
  );
  rotor.add(turbHub);
  turbStages.forEach((y, k) => {
    rotor.add(
      bladeRing({ count: 44 + k * 4, y, rHub: 0.165, rTip: 0.225 - k * 0.012, material: hot, pitch: -0.5, chord: 0.05 })
    );
  });

  // ---- exhaust nozzle + plug ------------------------------------------
  const noz = new THREE.Mesh(
    track(new THREE.LatheGeometry(SPLINE([[0.245, -0.52], [0.215, -0.8], [0.172, -1.02], [0.158, -1.1]], 24), 64)),
    casing
  );
  g.add(noz);
  const nozRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.152, 0.012, 8, 64)), glow);
  nozRing.rotation.x = Math.PI / 2;
  nozRing.position.y = -1.1;
  g.add(nozRing);
  const plugPts = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    plugPts.push(new THREE.Vector2(0.158 * Math.pow(1 - t, 0.85) * (1 + 0.0), -0.74 - 0.88 * t));
  }
  plugPts.reverse();
  const plug = new THREE.Mesh(track(new THREE.LatheGeometry(plugPts, 48)), hot);
  g.add(plug);
  const plugBand = new THREE.Mesh(track(new THREE.TorusGeometry(0.15, 0.007, 8, 48)), glow);
  plugBand.rotation.x = Math.PI / 2;
  plugBand.position.y = -1.05;
  g.add(plugBand);

  // ---- bypass duct skeleton + pylon struts -----------------------------
  const hoopMat = graphite;
  // nacelle liner radius vs axial y (matches the source nacelle's inner wall)
  const duct = (y) => {
    const tbl = [
      [0.9, nacelleInnerR],
      [-0.3, 0.669],
      [-0.5, 0.656],
      [-0.7, 0.639],
      [-0.9, 0.593],
      [-1.1, 0.56],
      [-1.3, 0.43],
    ];
    if (y >= tbl[0][0]) return tbl[0][1] - 0.03;
    for (let i = 0; i < tbl.length - 1; i++) {
      const [y0, r0] = tbl[i];
      const [y1, r1] = tbl[i + 1];
      if (y <= y0 && y >= y1) return THREE.MathUtils.lerp(r0, r1, (y0 - y) / (y0 - y1)) - 0.03;
    }
    return tbl[tbl.length - 1][1] - 0.03;
  };
  [-0.1, -0.7, -1.2].forEach((y) => {
    const h = new THREE.Mesh(track(new THREE.TorusGeometry(duct(y), 0.011, 8, 80)), hoopMat);
    h.rotation.x = Math.PI / 2;
    h.position.y = y;
    g.add(h);
  });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + 0.15;
    const pts = [];
    for (let k = 0; k <= 14; k++) {
      const y = 0.78 - (k / 14) * 2.0;
      const r = duct(y);
      pts.push(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r));
    }
    const rib = new THREE.Mesh(track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.006, 6)), hoopMat);
    g.add(rib);
  }
  for (const sgn of [-1, 1]) {
    const strut = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 0.4, 0.014)), casing);
    strut.position.set(sgn * 0.46, -0.5, 0);
    strut.rotation.z = sgn * 0.0;
    g.add(strut);
  }

  // ---- lights + anchors ------------------------------------------------
  const light = new THREE.PointLight(ORANGE, 0, 1.2, 2);
  light.position.set(Math.sin(outwardPhi) * 0.15, -0.2, Math.cos(outwardPhi) * 0.15);
  g.add(light);

  // anchor points in lathe frame -> converted by caller via `outer.localToWorld` etc.
  const anchorsLathe = {
    fan: new THREE.Vector3(0, yFan + 0.1, 0),
    compressor: new THREE.Vector3(Math.sin(outwardPhi) * 0.25, 0.28, Math.cos(outwardPhi) * 0.25),
    combustor: new THREE.Vector3(Math.sin(outwardPhi) * 0.25, -0.22, Math.cos(outwardPhi) * 0.25),
    turbine: new THREE.Vector3(Math.sin(outwardPhi) * 0.22, -0.6, Math.cos(outwardPhi) * 0.22),
    exhaust: new THREE.Vector3(0, -1.55, 0),
    centre: new THREE.Vector3(0, -0.1, 0),
  };

  const st = { p: 0, fanA: 0, rotA: 0 };
  const apply = (p) => {
    st.p = p;
    glow.emissiveIntensity = 0.5 + p * 5;
    hot.emissiveIntensity = p * 0.9;
    light.intensity = p * 0.55;
  };
  apply(0);

  return {
    group: outer,
    anchorsLathe,
    lathe: g,
    setThrust: apply,
    update(dt, t) {
      const rpm = 1.0 + st.p * 5.0;
      st.fanA += dt * rpm;
      st.rotA += dt * rpm * 1.25;
      fan.rotation.y = st.fanA;
      rotor.rotation.y = st.rotA;
      const fl = 1 + 0.08 * Math.sin(t * 29) * Math.sin(t * 13.1);
      light.intensity = st.p * 0.55 * fl;
      glow.emissiveIntensity = 0.5 + st.p * 5 * fl;
    },
    dispose() {
      own.forEach((o) => o.dispose && o.dispose());
      g.traverse((o) => o.geometry && o.geometry.dispose());
    },
  };
}

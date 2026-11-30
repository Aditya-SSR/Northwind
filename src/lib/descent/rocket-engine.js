import * as THREE from "three";

/**
 * NX-X1 "Aurora" - fictional 5-bell staged-combustion cluster.
 * Built directly in rocket root-local space (nose +Z, +Y up). Nozzle exit
 * plane sits at z = zExit; the cluster extends forward (+Z) into the hull.
 */

const ORANGE = 0xff5a00;
const COPPER = 0xc2692a;
const STEEL = 0xb9bec6;
const GRAPHITE = 0x2a2e35;

function canvasTex(w, h, draw, { repeat = false } = {}) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Hot-wall gradient for the inside of a bell: dark at exit, white-orange at throat. */
function heatTexture() {
  return canvasTex(4, 128, (g, w, h) => {
    for (let j = 0; j < h; j++) {
      const v = 1 - j / (h - 1); // canvas top = lathe top
      const hot = Math.exp(-(((v - 0.74) / 0.22) ** 2)) * 0.95 + 0.05 * (1 - v);
      g.fillStyle = `rgb(${Math.round(255 * hot)},${Math.round(105 * hot * hot)},${Math.round(10 * hot * hot * hot)})`;
      g.fillRect(0, j, w, 1);
    }
  });
}

/** Vertical cooling-tube flutes + hoop bands, used as a bump map on the bell exterior. */
function fluteTexture() {
  return canvasTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = "#808080";
      g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 4) {
        const grd = g.createLinearGradient(x, 0, x + 4, 0);
        grd.addColorStop(0, "#5a5a5a");
        grd.addColorStop(0.5, "#d8d8d8");
        grd.addColorStop(1, "#5a5a5a");
        g.fillStyle = grd;
        g.fillRect(x, 0, 4, h);
      }
      g.fillStyle = "#1a1a1a";
      for (const y of [30, 96, 170, 226]) g.fillRect(0, y, w, 5);
    },
    { repeat: true }
  );
}

export function buildAurora({ zExit = -5, ringR = 0.34, ringPhase = (53 * Math.PI) / 180 } = {}) {
  const group = new THREE.Group();
  group.name = "NX-X1 Aurora";
  const disposables = [];
  const track = (o) => (disposables.push(o), o);

  // ---- materials -------------------------------------------------------
  const heatTex = track(heatTexture());
  const fluteTex = track(fluteTexture());
  fluteTex.repeat.set(1, 1);

  const bellOuter = track(
    new THREE.MeshStandardMaterial({
      color: 0xc7ccd3,
      metalness: 1,
      roughness: 0.32,
      bumpMap: fluteTex,
      bumpScale: 1.2,
      side: THREE.DoubleSide,
    })
  );
  const bellInner = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b1d21,
      metalness: 0.9,
      roughness: 0.45,
      emissive: 0xffffff,
      emissiveMap: heatTex,
      emissiveIntensity: 0.15,
      side: THREE.DoubleSide,
    })
  );
  const copper = track(new THREE.MeshStandardMaterial({ color: COPPER, metalness: 1, roughness: 0.28 }));
  const channelGlow = track(
    new THREE.MeshStandardMaterial({ color: 0x401500, emissive: ORANGE, emissiveIntensity: 0.4, metalness: 0.6, roughness: 0.4 })
  );
  const steel = track(new THREE.MeshStandardMaterial({ color: STEEL, metalness: 1, roughness: 0.25 }));
  const graphite = track(new THREE.MeshStandardMaterial({ color: GRAPHITE, metalness: 0.7, roughness: 0.5 }));
  const darkMetal = track(new THREE.MeshStandardMaterial({ color: 0x14161a, metalness: 0.9, roughness: 0.38 }));
  const emberMat = track(
    new THREE.MeshStandardMaterial({ color: 0x200800, emissive: ORANGE, emissiveIntensity: 0.6, roughness: 0.6 })
  );

  // ---- bell profile (units: root space; a = height above nozzle exit) ---
  const aT = 0.95; // throat
  const rt = 0.045;
  const re = 0.152;
  const rc = 0.092;
  const aConv = aT + 0.26;
  const aTop = 1.5;
  const bellR = (a) => {
    if (a <= aT) {
      const u = (aT - a) / aT;
      return rt + (re - rt) * Math.pow(u, 0.58);
    }
    if (a <= aConv) {
      const v = (a - aT) / (aConv - aT);
      return rt + (rc - rt) * (0.5 - 0.5 * Math.cos(Math.PI * v));
    }
    return rc;
  };
  const profile = (a0, a1, n, off = 0) => {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push(new THREE.Vector2(bellR(a) + off, a));
    }
    return pts;
  };
  // outer shell incl. chamber + dome
  const outerPts = profile(0, aTop, 90, 0.012);
  for (let i = 1; i <= 6; i++) {
    const t = i / 6;
    outerPts.push(new THREE.Vector2((rc + 0.012) * Math.cos((t * Math.PI) / 2), aTop + 0.07 * Math.sin((t * Math.PI) / 2)));
  }
  const outerGeo = track(new THREE.LatheGeometry(outerPts, 56));
  const innerGeo = track(new THREE.LatheGeometry(profile(0, aConv + 0.05, 40), 56));
  const lipGeo = track(new THREE.TorusGeometry(re + 0.012, 0.014, 8, 56));
  lipGeo.rotateX(Math.PI / 2);

  // cooling-channel bands (raised copper + glowing seam), as thin lathe strips
  const bandGeos = [];
  const seamGeos = [];
  const bands = [0.12, 0.3, 0.5, 0.68, 0.86];
  for (const a of bands) {
    bandGeos.push(track(new THREE.LatheGeometry(profile(a, a + 0.05, 6, 0.019), 56)));
    seamGeos.push(track(new THREE.LatheGeometry(profile(a + 0.055, a + 0.065, 2, 0.016), 56)));
  }
  // chamber hoops
  const hoopGeos = [1.28, 1.38, 1.46].map((a) => track(new THREE.LatheGeometry(profile(a, a + 0.035, 3, 0.02), 40)));

  const flangeGeo = track(new THREE.CylinderGeometry(0.135, 0.135, 0.035, 36));
  const boltGeo = track(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 8));

  const engines = [];
  const placeBell = (x, y) => {
    const g = new THREE.Group();
    g.position.set(x, y, zExit);
    g.rotation.x = Math.PI / 2; // lathe +Y (up the bell) -> +Z (forward)
    g.add(new THREE.Mesh(outerGeo, bellOuter));
    g.add(new THREE.Mesh(innerGeo, bellInner));
    const lip = new THREE.Mesh(lipGeo, steel);
    g.add(lip);
    bandGeos.forEach((geo) => g.add(new THREE.Mesh(geo, copper)));
    seamGeos.forEach((geo) => g.add(new THREE.Mesh(geo, channelGlow)));
    hoopGeos.forEach((geo) => g.add(new THREE.Mesh(geo, steel)));
    const fl = new THREE.Mesh(flangeGeo, graphite);
    fl.position.y = aTop + 0.03;
    g.add(fl);
    const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.06, 0.075, 0.07, 20)), darkMetal);
    cap.position.y = aTop + 0.085;
    g.add(cap);
    group.add(g);
    engines.push(g);
    return g;
  };

  const posList = [[0, 0]];
  for (let k = 0; k < 4; k++) {
    const th = ringPhase + (k * Math.PI) / 2;
    posList.push([Math.cos(th) * ringR, Math.sin(th) * ringR]);
  }
  posList.forEach(([x, y]) => placeBell(x, y));

  // bolts on injector flanges
  const bolts = track(new THREE.InstancedMesh(boltGeo, steel, posList.length * 10));
  {
    const m = new THREE.Matrix4();
    let i = 0;
    for (const [x, y] of posList) {
      for (let b = 0; b < 10; b++) {
        const th = (b / 10) * Math.PI * 2;
        m.makeTranslation(x + Math.cos(th) * 0.112, y + Math.sin(th) * 0.112, zExit + aTop + 0.055);
        m.multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
        bolts.setMatrixAt(i++, m);
      }
    }
    group.add(bolts);
  }
  const A = (a) => zExit + a;

  // ---- thrust structure / bay framing ---------------------------------
  const frame = new THREE.Group();
  group.add(frame);
  const plateZ = A(2.32);
  const hoop = (a, r, tube, mat) => {
    const m = new THREE.Mesh(track(new THREE.TorusGeometry(r, tube, 10, 72)), mat);
    m.position.z = A(a);
    frame.add(m);
    return m;
  };
  hoop(2.32, 0.46, 0.03, graphite);
  hoop(1.86, 0.465, 0.018, graphite);
  hoop(1.86 + 0.0, 0.452, 0.006, emberMat);
  // thrust plate (ring + radial beams)
  const plate = new THREE.Mesh(track(new THREE.CylinderGeometry(0.455, 0.455, 0.05, 64, 1, false)), graphite);
  plate.rotation.x = Math.PI / 2;
  plate.position.z = plateZ + 0.03;
  frame.add(plate);
  const beamGeo = track(new THREE.BoxGeometry(0.94, 0.045, 0.09));
  for (let k = 0; k < 4; k++) {
    const b = new THREE.Mesh(beamGeo, darkMetal);
    b.position.z = plateZ - 0.05;
    b.rotation.z = (k * Math.PI) / 4;
    frame.add(b);
  }
  // longerons between ring and plate
  const postGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 8));
  for (let k = 0; k < 12; k++) {
    const th = (k / 12) * Math.PI * 2;
    const p = new THREE.Mesh(postGeo, steel);
    p.rotation.x = Math.PI / 2;
    p.position.set(Math.cos(th) * 0.462, Math.sin(th) * 0.462, A(2.07));
    frame.add(p);
  }

  // ---- turbopumps + plumbing manifold ---------------------------------
  const pumpBody = track(new THREE.CylinderGeometry(0.058, 0.066, 0.24, 24));
  const volute = track(new THREE.TorusGeometry(0.07, 0.034, 12, 28));
  const intake = track(new THREE.CylinderGeometry(0.032, 0.04, 0.14, 16));
  const pumpPositions = [];
  for (let k = 0; k < 4; k++) {
    const th = ringPhase + Math.PI / 4 + (k * Math.PI) / 2;
    const px = Math.cos(th) * 0.27;
    const py = Math.sin(th) * 0.27;
    pumpPositions.push([px, py, th]);
    const pump = new THREE.Group();
    pump.position.set(px, py, A(1.78));
    pump.rotation.x = Math.PI / 2;
    const body = new THREE.Mesh(pumpBody, steel);
    pump.add(body);
    const vol = new THREE.Mesh(volute, copper);
    vol.rotation.x = Math.PI / 2;
    vol.position.y = -0.1;
    pump.add(vol);
    const inl = new THREE.Mesh(intake, graphite);
    inl.position.y = 0.19;
    pump.add(inl);
    const band = new THREE.Mesh(track(new THREE.TorusGeometry(0.063, 0.008, 8, 28)), channelGlow);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.05;
    pump.add(band);
    group.add(pump);
  }
  const tube = (pts, r, mat, closed = false) => {
    const curve = new THREE.CatmullRomCurve3(pts, closed, "catmullrom", 0.4);
    const m = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 40, r, 10, closed)), mat);
    group.add(m);
    return m;
  };
  // ring manifold
  const manifold = new THREE.Mesh(track(new THREE.TorusGeometry(0.27, 0.021, 12, 80)), copper);
  manifold.position.z = A(2.02);
  group.add(manifold);
  const manifoldGlow = new THREE.Mesh(track(new THREE.TorusGeometry(0.27, 0.0075, 8, 80)), channelGlow);
  manifoldGlow.position.z = A(2.02);
  manifoldGlow.scale.set(1.0, 1.0, 1.0);
  group.add(manifoldGlow);
  // feed lines pump -> manifold -> injector domes
  pumpPositions.forEach(([px, py, th], k) => {
    tube(
      [new THREE.Vector3(px, py, A(1.95)), new THREE.Vector3(px * 0.98, py * 0.98, A(2.02)), new THREE.Vector3(px, py, A(2.02))],
      0.016,
      steel
    );
    // to the two neighbouring ring-engine domes
    for (const dk of [0, 1]) {
      const eIdx = 1 + ((k + dk) % 4);
      const [ex, ey] = posList[eIdx];
      tube(
        [
          new THREE.Vector3(px, py, A(1.66)),
          new THREE.Vector3((px + ex) * 0.5 + (ex - px) * 0.05, (py + ey) * 0.5, A(1.72)),
          new THREE.Vector3(ex * 0.95, ey * 0.95, A(aTop + 0.12)),
        ],
        0.013,
        dk ? copper : steel
      );
    }
    // inward line to the centre engine dome
    tube(
      [new THREE.Vector3(px, py, A(1.58)), new THREE.Vector3(px * 0.5, py * 0.5, A(1.74)), new THREE.Vector3(0, 0, A(aTop + 0.14))],
      0.011,
      graphite
    );
  });
  // centre fuel dome cluster
  const hub = new THREE.Mesh(track(new THREE.CylinderGeometry(0.09, 0.11, 0.12, 24)), graphite);
  hub.rotation.x = Math.PI / 2;
  hub.position.z = A(aTop + 0.2);
  group.add(hub);
  const hubGlow = new THREE.Mesh(track(new THREE.TorusGeometry(0.1, 0.008, 8, 40)), channelGlow);
  hubGlow.position.z = A(aTop + 0.26);
  group.add(hubGlow);
  tube([new THREE.Vector3(0, 0, A(aTop + 0.24)), new THREE.Vector3(0, 0, A(2.1))], 0.03, steel);

  // ---- gimbal actuators (2 per ring engine) ---------------------------
  const actBody = track(new THREE.CylinderGeometry(0.02, 0.02, 1, 12));
  const actRod = track(new THREE.CylinderGeometry(0.01, 0.01, 1, 10));
  const up = new THREE.Vector3(0, 1, 0);
  const strut = (p0, p1, geo, mat, frac = 1, off = 0) => {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(1, len * frac, 1);
    m.position.copy(p0).addScaledVector(dir.clone().normalize(), off + (len * frac) / 2);
    m.quaternion.setFromUnitVectors(up, dir.normalize());
    group.add(m);
    return m;
  };
  posList.slice(1).forEach(([ex, ey], k) => {
    const th = ringPhase + (k * Math.PI) / 2;
    for (const s of [-1, 1]) {
      const tang = th + (s * Math.PI) / 2;
      const base = new THREE.Vector3(Math.cos(th) * 0.43 + Math.cos(tang) * 0.12, Math.sin(th) * 0.43 + Math.sin(tang) * 0.12, A(2.25));
      const top = new THREE.Vector3(ex + Math.cos(tang) * 0.1, ey + Math.sin(tang) * 0.1, A(1.52));
      strut(base, top, actBody, graphite, 0.55, 0);
      strut(base, top, actRod, steel, 0.5, base.distanceTo(top) * 0.5);
      const clevis = new THREE.Mesh(track(new THREE.SphereGeometry(0.024, 12, 10)), steel);
      clevis.position.copy(top);
      group.add(clevis);
    }
  });

  // ---- lights / anchors -----------------------------------------------
  const bayLight = new THREE.PointLight(ORANGE, 0, 3.2, 2);
  bayLight.position.set(0, 0, A(1.0));
  group.add(bayLight);

  const anchor = new THREE.Object3D();
  anchor.position.set(0, 0, A(1.25));
  group.add(anchor);

  const state = { p: 0 };
  return {
    group,
    anchor,
    bellPositions: posList.map(([x, y]) => new THREE.Vector3(x, y, zExit)),
    bellExitRadius: re,
    anchors: {
      nozzle: new THREE.Vector3(ringPhase ? Math.cos(ringPhase) * ringR : 0, Math.sin(ringPhase) * ringR, A(0.55)),
      turbopump: new THREE.Vector3(pumpPositions[0][0], pumpPositions[0][1], A(1.78)),
      manifold: new THREE.Vector3(0.27, 0, A(2.02)),
      gimbal: new THREE.Vector3(0.3, 0.3, A(1.9)),
    },
    setThrust(p) {
      state.p = p;
      bellInner.emissiveIntensity = 0.15 + p * 2.6;
      channelGlow.emissiveIntensity = 0.4 + p * 4.5;
      emberMat.emissiveIntensity = 0.6 + p * 4;
      bayLight.intensity = p * 7;
    },
    update(dt, t) {
      const flick = 0.92 + 0.08 * Math.sin(t * 31) * Math.sin(t * 17.3);
      bayLight.intensity = state.p * 7 * flick;
      bellInner.emissiveIntensity = 0.15 + state.p * 2.6 * flick;
    },
    dispose() {
      disposables.forEach((d) => d.dispose && d.dispose());
      group.traverse((o) => o.geometry && o.geometry.dispose());
    },
  };
}

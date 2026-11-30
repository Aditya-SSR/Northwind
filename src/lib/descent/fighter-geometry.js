import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/* ---------------------------------------------------------------------------
 * Procedural geometry helpers for the Northwind fighter.
 * ------------------------------------------------------------------------- */

/** Cubic Hermite (Catmull-Rom style) interpolation through (xs, ys). xs ascending. */
export function curve1(xs, ys) {
  const n = xs.length;
  const m = new Array(n);
  for (let i = 0; i < n; i++) {
    if (i === 0) m[i] = (ys[1] - ys[0]) / (xs[1] - xs[0]);
    else if (i === n - 1) m[i] = (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2]);
    else m[i] = (ys[i + 1] - ys[i - 1]) / (xs[i + 1] - xs[i - 1]);
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let k = 0;
    while (x > xs[k + 1]) k++;
    const h = xs[k + 1] - xs[k];
    const t = (x - xs[k]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[k] +
      (t3 - 2 * t2 + t) * h * m[k] +
      (-2 * t3 + 3 * t2) * ys[k + 1] +
      (t3 - t2) * h * m[k + 1]
    );
  };
}

/** Piecewise-linear interpolation through [[x, y], ...]. */
export function plin(pts) {
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (x <= b[0]) return a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
    }
    return pts[pts.length - 1][1];
  };
}

/**
 * Loft a surface through `rings` (arrays of Vector3 of equal length).
 * opts.closed : ring wraps around (last point joins first)
 * opts.flat   : each quad gets its own vertices (faceted look)
 * opts.uv     : (ringIndex, pointIndex) => [u, v]
 * opts.center : Vector3 | (ringIndex) => Vector3, used to orient normals outward
 */
export function loft(rings, opts = {}) {
  const { closed = false, flat = false, uv = null, center = null } = opts;
  const R = rings.length;
  const M = rings[0].length;
  const uvf = uv || ((i, j) => [i / (R - 1), j / (closed ? M : M - 1)]);
  const verts = [];
  const uvs = [];
  const tris = [];
  const triRing = [];

  if (flat) {
    const segs = closed ? M : M - 1;
    for (let i = 0; i < R - 1; i++) {
      for (let j = 0; j < segs; j++) {
        const j1 = (j + 1) % M;
        const b = verts.length;
        verts.push(rings[i][j], rings[i][j1], rings[i + 1][j1], rings[i + 1][j]);
        uvs.push(uvf(i, j), uvf(i, j + 1), uvf(i + 1, j + 1), uvf(i + 1, j));
        tris.push([b, b + 1, b + 2], [b, b + 2, b + 3]);
        triRing.push(i, i);
      }
    }
  } else {
    for (let i = 0; i < R; i++) for (let j = 0; j < M; j++) {
      verts.push(rings[i][j]);
      uvs.push(uvf(i, j));
    }
    for (let i = 0; i < R - 1; i++) {
      for (let j = 0; j < M - 1; j++) {
        const a = i * M + j;
        const b = a + 1;
        const c = (i + 1) * M + j + 1;
        const d = (i + 1) * M + j;
        tris.push([a, b, c], [a, c, d]);
        triRing.push(i, i);
      }
    }
  }

  // orientation test (outward normals)
  const ringCenter = (i) => {
    if (center) return typeof center === "function" ? center(i) : center;
    const c = new THREE.Vector3();
    rings[i].forEach((p) => c.add(p));
    return c.multiplyScalar(1 / M);
  };
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const cen = new THREE.Vector3();
  let score = 0;
  tris.forEach((t, k) => {
    const a = verts[t[0]];
    const b = verts[t[1]];
    const c = verts[t[2]];
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    nrm.crossVectors(ab, ac);
    cen.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(ringCenter(triRing[k]));
    score += nrm.dot(cen);
  });
  const flip = score < 0;

  const pos = new Float32Array(verts.length * 3);
  verts.forEach((v, i) => v.toArray(pos, i * 3));
  const uvArr = new Float32Array(uvs.length * 2);
  uvs.forEach((u, i) => {
    uvArr[i * 2] = u[0];
    uvArr[i * 2 + 1] = u[1];
  });
  const idx = [];
  tris.forEach((t) => (flip ? idx.push(t[0], t[2], t[1]) : idx.push(t[0], t[1], t[2])));

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Ring of 8 points around 4 chamfered corners ([x,y] pairs) at depth z. */
export function chamferRing(corners, z, c = 0.2, zFn = null) {
  const out = [];
  const n = corners.length;
  for (let i = 0; i < n; i++) {
    const p = corners[i];
    const a = corners[(i + n - 1) % n];
    const b = corners[(i + 1) % n];
    const pz = zFn ? zFn(i) : z;
    out.push(new THREE.Vector3(p[0] + (a[0] - p[0]) * c, p[1] + (a[1] - p[1]) * c, pz));
    out.push(new THREE.Vector3(p[0] + (b[0] - p[0]) * c, p[1] + (b[1] - p[1]) * c, pz));
  }
  return out;
}

/** Sample a convex polygon [[x,y],...] at n angles around its centroid. */
export function polyRing(poly, n, z, offset = 0) {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  const pts = [];
  for (let k = 0; k < n; k++) {
    const a = offset + (k / n) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let best = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const ex = q[0] - p[0];
      const ey = q[1] - p[1];
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((p[0] - cx) * ey - (p[1] - cy) * ex) / den;
      const u = ((p[0] - cx) * dy - (p[1] - cy) * dx) / den;
      if (t > 0 && u >= 0 && u <= 1 && t < best) best = t;
    }
    pts.push(new THREE.Vector3(cx + dx * best, cy + dy * best, z));
  }
  return pts;
}

/* ---------------------------------------------------------------------------
 * Fuselage
 * ------------------------------------------------------------------------- */

export const Z_NOSE = 5.0;
export const Z_AFT = -4.8;

const FUS = {
  z: [-4.8, -4.4, -3.6, -3.0, -2.0, -1.0, 0.0, 1.2, 2.0, 2.8, 3.4, 4.0, 4.6, 5.0],
  W: [0.9, 0.91, 0.92, 0.93, 0.95, 0.98, 1.0, 0.99, 0.78, 0.52, 0.36, 0.22, 0.09, 0.012],
  top: [0.5, 0.52, 0.55, 0.56, 0.57, 0.54, 0.5, 0.47, 0.42, 0.33, 0.22, 0.13, 0.05, -0.02],
  bot: [-0.42, -0.43, -0.45, -0.46, -0.47, -0.49, -0.5, -0.5, -0.46, -0.38, -0.29, -0.21, -0.12, -0.06],
  chine: [0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.03, 0.0, -0.03, -0.05, -0.05, -0.04],
};

export const fusProfile = {
  W: curve1(FUS.z, FUS.W),
  top: curve1(FUS.z, FUS.top),
  bot: curve1(FUS.z, FUS.bot),
  chine: curve1(FUS.z, FUS.chine),
};

const PU = 2.0; // upper cross-section exponent
const PL = 2.4; // lower cross-section exponent

/** y of the upper fuselage surface at station z and lateral |x|. */
export function fusUpperY(z, x) {
  const W = fusProfile.W(z);
  const r = Math.min(Math.abs(x) / W, 1);
  const c = fusProfile.chine(z);
  return c + (fusProfile.top(z) - c) * (1 - Math.pow(r, PU));
}

function fusRings(nUp, nLo, zs) {
  const up = [];
  const lo = [];
  for (const z of zs) {
    const W = fusProfile.W(z);
    const top = fusProfile.top(z);
    const bot = fusProfile.bot(z);
    const c = fusProfile.chine(z);
    const u = [];
    for (let k = 0; k <= nUp; k++) {
      const x = W * (1 - (2 * k) / nUp);
      const r = Math.abs(x) / W;
      u.push(new THREE.Vector3(x, c + (top - c) * (1 - Math.pow(r, PU)), z));
    }
    const l = [];
    for (let k = 0; k <= nLo; k++) {
      const x = W * (-1 + (2 * k) / nLo);
      const r = Math.abs(x) / W;
      l.push(new THREE.Vector3(x, c - (c - bot) * (1 - Math.pow(r, PL)), z));
    }
    up.push(u);
    lo.push(l);
  }
  return { up, lo };
}

export function buildFuselage() {
  const zs = [];
  const N = 90;
  for (let i = 0; i <= N; i++) {
    // denser near the nose
    const t = i / N;
    zs.push(Z_NOSE - (Z_NOSE - Z_AFT) * (t * t * 0.35 + t * 0.65));
  }
  const { up, lo } = fusRings(14, 10, zs);
  const uv = (i, j, M) => [(Z_NOSE - zs[i]) / (Z_NOSE - Z_AFT), j / (M - 1)];
  const centerFn = (i) => new THREE.Vector3(0, 0, zs[i]);
  const upper = loft(up, { uv: (i, j) => uv(i, j, 15), center: centerFn });
  const lower = loft(lo, { uv: (i, j) => uv(i, j, 11), center: centerFn });

  // aft closure plate (ring outline with two nozzle holes)
  const endU = up[up.length - 1];
  const endL = lo[lo.length - 1];
  const shape = new THREE.Shape();
  const pts = [...endU, ...endL];
  shape.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i].x, pts[i].y);
  shape.closePath();
  [0.5, -0.5].forEach((x) => {
    const h = new THREE.Path();
    h.absarc(x, 0, 0.37, 0, Math.PI * 2, true);
    shape.holes.push(h);
  });
  const cap = new THREE.ShapeGeometry(shape, 24);
  cap.translate(0, 0, Z_AFT + 0.004);
  return { upper, lower, cap, zs };
}

/* ---------------------------------------------------------------------------
 * Canopy
 * ------------------------------------------------------------------------- */

const CAN = {
  z: [0.78, 1.0, 1.3, 1.7, 2.1, 2.4, 2.7, 3.0, 3.18],
  w: [0.14, 0.22, 0.27, 0.3, 0.3, 0.27, 0.22, 0.13, 0.05],
  h: [0.0, 0.1, 0.23, 0.33, 0.37, 0.32, 0.21, 0.08, 0.0],
};
export const canopyProfile = { w: curve1(CAN.z, CAN.w), h: curve1(CAN.z, CAN.h) };

export function canopyRing(z, n = 16, hScale = 1, wScale = 1, lift = 0) {
  const w = Math.max(canopyProfile.w(z), 0.004) * wScale;
  const h = Math.max(canopyProfile.h(z), 0) * hScale;
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI;
    const x = w * Math.cos(a);
    const base = fusUpperY(z, x) - 0.035;
    pts.push(new THREE.Vector3(x, base + lift + h * Math.pow(Math.sin(a), 0.82), z));
  }
  return pts;
}

export function buildCanopy() {
  const zs = [];
  const N = 40;
  for (let i = 0; i <= N; i++) zs.push(3.18 - (3.18 - 0.78) * (i / N));
  const rings = zs.map((z) => canopyRing(z, 18, 1, 1, 0));
  return loft(rings, { center: (i) => new THREE.Vector3(0, fusProfile.top(zs[i]) - 0.1, zs[i]) });
}

/* ---------------------------------------------------------------------------
 * Foils (wings, tails, stabilators)
 * ------------------------------------------------------------------------- */

const FOIL_V = [0, 0.05, 0.14, 0.28, 0.42, 0.55, 0.7, 0.84, 0.94, 1];
const FOIL_H = [0, 0.38, 0.7, 0.95, 1.0, 0.9, 0.7, 0.45, 0.2, 0];

/**
 * sections: [{le: Vector3, te: Vector3, t: number, n: Vector3}]
 * returns a single merged geometry (upper + lower + tip cap). UV = (span, chord).
 */
export function buildFoil(sections) {
  const S = sections.length;
  const upper = [];
  const lower = [];
  sections.forEach((s) => {
    const chord = new THREE.Vector3().subVectors(s.te, s.le);
    const u = [];
    const l = [];
    for (let k = 0; k < FOIL_V.length; k++) {
      const base = s.le.clone().addScaledVector(chord, FOIL_V[k]);
      const h = FOIL_H[k] * s.t * 0.5;
      u.push(base.clone().addScaledVector(s.n, h));
      l.push(base.clone().addScaledVector(s.n, -h));
    }
    upper.push(u);
    lower.push(l);
  });
  const mid = (i) => sections[i].le.clone().add(sections[i].te).multiplyScalar(0.5);
  const uv = (i, j) => [i / (S - 1), FOIL_V[j]];
  const gu = loft(upper, { uv, center: mid });
  const gl = loft(lower, { uv, center: mid });

  // tip cap
  const last = S - 1;
  const poly = [...upper[last], ...[...lower[last]].reverse()];
  const capPos = [];
  const capUv = [];
  const capIdx = [];
  const c = mid(last);
  capPos.push(c.x, c.y, c.z);
  capUv.push(1, 0.5);
  poly.forEach((p, i) => {
    capPos.push(p.x, p.y, p.z);
    capUv.push(1, FOIL_V[i < FOIL_V.length ? i : poly.length - 1 - i]);
  });
  for (let i = 0; i < poly.length; i++) capIdx.push(0, 1 + i, 1 + ((i + 1) % poly.length));
  const cap = new THREE.BufferGeometry();
  cap.setAttribute("position", new THREE.Float32BufferAttribute(capPos, 3));
  cap.setAttribute("uv", new THREE.Float32BufferAttribute(capUv, 2));
  cap.setIndex(capIdx);
  cap.computeVertexNormals();
  // orient cap outward along the span direction
  const outDir = new THREE.Vector3().subVectors(mid(last), mid(last - 1)).normalize();
  const n0 = new THREE.Vector3(cap.attributes.normal.getX(0), cap.attributes.normal.getY(0), cap.attributes.normal.getZ(0));
  if (n0.dot(outDir) < 0) {
    const ix = cap.index.array;
    for (let i = 0; i < ix.length; i += 3) {
      const t = ix[i + 1];
      ix[i + 1] = ix[i + 2];
      ix[i + 2] = t;
    }
    cap.computeVertexNormals();
  }
  const merged = mergeGeometries([gu, gl, cap], false);
  gu.dispose();
  gl.dispose();
  cap.dispose();
  return merged;
}

export function buildWing() {
  const LE = plin([[0.88, 1.35], [3.35, -1.3], [3.55, -1.62]]);
  const TE = plin([[0.88, -3.7], [3.55, -2.75]]);
  const xs = [0.88, 1.35, 1.9, 2.45, 3.0, 3.35, 3.55];
  const sections = xs.map((x) => {
    const k = (x - 0.88) / 2.67;
    const y = 0.07 + k * 0.1;
    return {
      le: new THREE.Vector3(x, y, LE(x)),
      te: new THREE.Vector3(x, y, TE(x)),
      t: 0.19 - 0.145 * Math.pow(k, 0.85),
      n: new THREE.Vector3(0, 1, 0),
    };
  });
  return buildFoil(sections);
}

export const TAIL_CANT = (27 * Math.PI) / 180;
export const TAIL_BASE = new THREE.Vector3(1.08, 0.42, 0);
export const TAIL_HEIGHT = 1.75;

export function buildTail() {
  const up = new THREE.Vector3(Math.sin(TAIL_CANT), Math.cos(TAIL_CANT), 0);
  const nrm = new THREE.Vector3(Math.cos(TAIL_CANT), -Math.sin(TAIL_CANT), 0);
  const LE = plin([[0, -2.9], [TAIL_HEIGHT, -3.75]]);
  const TE = plin([[0, -4.78], [TAIL_HEIGHT, -4.6]]);
  const ss = [0, 0.4, 0.8, 1.2, 1.5, 1.68, TAIL_HEIGHT];
  const sections = ss.map((s) => {
    const k = s / TAIL_HEIGHT;
    const c = TAIL_BASE.clone().addScaledVector(up, s);
    return {
      le: new THREE.Vector3(c.x, c.y, LE(s)),
      te: new THREE.Vector3(c.x, c.y, TE(s)),
      t: 0.12 - 0.075 * k,
      n: nrm,
    };
  });
  return buildFoil(sections);
}

export function buildStabilator() {
  const LE = plin([[1.15, -3.4], [2.9, -4.4]]);
  const TE = plin([[1.15, -4.86], [2.9, -4.95]]);
  const xs = [1.15, 1.6, 2.05, 2.5, 2.8, 2.92];
  const sections = xs.map((x) => {
    const k = (x - 1.15) / 1.77;
    return {
      le: new THREE.Vector3(x, 0.2 + k * 0.07, LE(x)),
      te: new THREE.Vector3(x, 0.2 + k * 0.07, TE(x)),
      t: 0.11 - 0.07 * k,
      n: new THREE.Vector3(0, 1, 0),
    };
  });
  return buildFoil(sections);
}

/* ---------------------------------------------------------------------------
 * Side bodies: intake pod blending into the tail boom
 * ------------------------------------------------------------------------- */

const POD = [
  { z: 1.3, c: [[0.45, -0.02], [1.0, -0.05], [0.95, -0.4], [0.46, -0.46]] },
  { z: 0.4, c: [[0.42, -0.04], [1.08, -0.04], [1.0, -0.42], [0.43, -0.49]] },
  { z: -0.6, c: [[0.55, 0.1], [1.16, 0.1], [1.08, -0.36], [0.55, -0.47]] },
  { z: -1.6, c: [[0.9, 0.4], [1.22, 0.45], [1.16, -0.16], [0.9, -0.34]] },
  { z: -3.0, c: [[0.9, 0.55], [1.2, 0.52], [1.14, -0.08], [0.9, -0.28]] },
  { z: -4.2, c: [[0.9, 0.53], [1.18, 0.5], [1.12, -0.06], [0.9, -0.24]] },
  { z: -4.8, c: [[0.92, 0.5], [1.14, 0.47], [1.1, -0.05], [0.92, -0.2]] },
];

export const POD_Z0 = 1.5;
export const POD_Z1 = -4.8;

/** Intermediate stations are interpolated so the flat-shaded facets stay smooth along z. */
export function buildPod() {
  const zs = POD.map((p) => p.z);
  const cx = (ci, k) => curve1(zs, POD.map((p) => p.c[ci][k]));
  const fns = [0, 1, 2, 3].map((ci) => [cx(ci, 0), cx(ci, 1)]);
  const stations = [];
  const N = 26;
  for (let i = 0; i <= N; i++) stations.push(1.3 - (1.3 + 4.8) * (i / N));
  const rake = [0.2, -0.18, -0.18, 0.2]; // swept lip: inboard corners reach further forward
  const rings = stations.map((z, i) => {
    const corners = fns.map((f) => [f[0](z), f[1](z)]);
    return chamferRing(corners, z, 0.24, i === 0 ? (k) => z + rake[k] : null);
  });
  const geo = loft(rings, {
    closed: true,
    flat: true,
    uv: (i, j) => [i / (rings.length - 1), j / 8],
    center: (i) => {
      const c = new THREE.Vector3();
      rings[i].forEach((p) => c.add(p));
      return c.multiplyScalar(1 / 8);
    },
  });
  const lip = rings[0].map((p) => [p.x, p.y]);
  return { geo, lip, lipZ: rings[0].map((p) => p.z) };
}

/** Dark duct from the intake mouth to a circular engine face. */
export function buildDuct(lipCorners, faceCenter, faceRadius, faceZ, lipZ) {
  const poly = lipCorners;
  const n = 20;
  const rings = [];
  const steps = 12;
  const circle = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    circle.push([faceCenter[0] + Math.cos(a) * faceRadius, faceCenter[1] + Math.sin(a) * faceRadius]);
  }
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const e = t * t * (3 - 2 * t);
    const z = lipZ + (faceZ - lipZ) * t;
    const poly0 = polyRing(poly, n, z);
    const ring = poly0.map((p, k) => new THREE.Vector3(
      p.x + (circle[k][0] - p.x) * e,
      p.y + (circle[k][1] - p.y) * e,
      z
    ));
    rings.push(ring);
  }
  rings.unshift(polyRing(poly, n, lipZ + 0.22));
  return loft(rings, { closed: true, center: (i) => {
    const c = new THREE.Vector3();
    rings[i].forEach((p) => c.add(p));
    return c.multiplyScalar(1 / n);
  } });
}

/* ---------------------------------------------------------------------------
 * Nozzle sleeve (2D vectoring housing): rounded-rectangle collar around the petals
 * ------------------------------------------------------------------------- */

export function buildNozzleSleeve() {
  const rings = [];
  const zs = [-4.05, -4.35, -4.7, -4.9];
  const hw = [0.4, 0.4, 0.385, 0.37];
  const hh = [0.4, 0.4, 0.375, 0.35];
  zs.forEach((z, i) => {
    const corners = [[-hw[i], hh[i]], [hw[i], hh[i]], [hw[i], -hh[i]], [-hw[i], -hh[i]]];
    rings.push(chamferRing(corners, z, 0.28));
  });
  return loft(rings, {
    closed: true,
    flat: true,
    uv: (i, j) => [i / (rings.length - 1), j / 8],
    center: (i) => new THREE.Vector3(0, 0, zs[i]),
  });
}

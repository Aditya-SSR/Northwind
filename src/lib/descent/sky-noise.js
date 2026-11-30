import * as THREE from "three";

/**
 * Small tileable 3D noise volume, generated in code (no network, no asset).
 * Used by the Earth detail layer, the Earth cloud shell and the volumetric
 * cloud deck (the Vanta "clouds2" idea: fbm sampled from a noise texture, but
 * with a real 3D texture so trilinear + mipmaps give free anti-aliasing).
 *
 *   R  periodic value-noise fbm (soft, "perlin-ish")
 *   G  inverted worley, 4 cells / tile   (big billows)
 *   B  inverted worley, 8 cells / tile
 *   A  inverted worley, 16 cells / tile (fine erosion)
 */

export const NOISE_SIZE = 64;

function rngFactory(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// periodic value noise lattice of `f` cells (f^3 random values)
function makeLattice(f, rnd) {
  const a = new Float32Array(f * f * f);
  for (let i = 0; i < a.length; i++) a[i] = rnd();
  return a;
}

function valueNoise(lat, f, x, y, z) {
  // x,y,z in [0,1) tile coords
  const fx = x * f;
  const fy = y * f;
  const fz = z * f;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const iz = Math.floor(fz);
  let ux = fx - ix;
  let uy = fy - iy;
  let uz = fz - iz;
  ux = ux * ux * (3 - 2 * ux);
  uy = uy * uy * (3 - 2 * uy);
  uz = uz * uz * (3 - 2 * uz);
  const x0 = ix % f;
  const y0 = iy % f;
  const z0 = iz % f;
  const x1 = (x0 + 1) % f;
  const y1 = (y0 + 1) % f;
  const z1 = (z0 + 1) % f;
  const at = (a, b, c) => lat[(c * f + b) * f + a];
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(at(x0, y0, z0), at(x1, y0, z0), ux), l(at(x0, y1, z0), at(x1, y1, z0), ux), uy),
    l(l(at(x0, y0, z1), at(x1, y0, z1), ux), l(at(x0, y1, z1), at(x1, y1, z1), ux), uy),
    uz
  );
}

function makeWorley(f, rnd) {
  const pts = new Float32Array(f * f * f * 3);
  for (let i = 0; i < pts.length; i++) pts[i] = rnd();
  return pts;
}

function worley(pts, f, x, y, z) {
  const fx = x * f;
  const fy = y * f;
  const fz = z * f;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const iz = Math.floor(fz);
  let best = 8;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const cz = iz + dz;
        const wx = ((cx % f) + f) % f;
        const wy = ((cy % f) + f) % f;
        const wz = ((cz % f) + f) % f;
        const k = ((wz * f + wy) * f + wx) * 3;
        const px = cx + pts[k] - fx;
        const py = cy + pts[k + 1] - fy;
        const pz = cz + pts[k + 2] - fz;
        const d = px * px + py * py + pz * pz;
        if (d < best) best = d;
      }
    }
  }
  return Math.min(1, Math.sqrt(best)); // 0 at a feature point, ~1 far
}

export function createNoiseVolume(size = NOISE_SIZE) {
  const rnd = rngFactory(20240611);
  const lat = [makeLattice(4, rnd), makeLattice(8, rnd), makeLattice(16, rnd), makeLattice(32, rnd)];
  const fr = [4, 8, 16, 32];
  const w4 = makeWorley(4, rnd);
  const w8 = makeWorley(8, rnd);
  const w16 = makeWorley(16, rnd);
  const data = new Uint8Array(size * size * size * 4);
  let o = 0;
  for (let z = 0; z < size; z++) {
    const zz = (z + 0.5) / size;
    for (let y = 0; y < size; y++) {
      const yy = (y + 0.5) / size;
      for (let x = 0; x < size; x++) {
        const xx = (x + 0.5) / size;
        const n =
          valueNoise(lat[0], fr[0], xx, yy, zz) * 0.5 +
          valueNoise(lat[1], fr[1], xx, yy, zz) * 0.28 +
          valueNoise(lat[2], fr[2], xx, yy, zz) * 0.15 +
          valueNoise(lat[3], fr[3], xx, yy, zz) * 0.07;
        data[o++] = Math.min(255, Math.round(n * 255));
        data[o++] = Math.round((1 - worley(w4, 4, xx, yy, zz)) * 255);
        data[o++] = Math.round((1 - worley(w8, 8, xx, yy, zz)) * 255);
        data[o++] = Math.round((1 - worley(w16, 16, xx, yy, zz)) * 255);
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

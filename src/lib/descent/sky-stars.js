import * as THREE from "three";

/** Dense, varied starfield: magnitude power-law, colour temperature, twinkle, a few diffraction-spiked hero stars. */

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

export const STAR_RADIUS = 2900;

export function createStars(group) {
  const N = 9000;
  const pos = new Float32Array(N * 3);
  const dat = new Float32Array(N * 4); // size, phase, brightness, hero
  const tmp = new Float32Array(N); // temperature
  const rnd = mulberry(1337);
  for (let i = 0; i < N; i++) {
    let x, y, z;
    const band = rnd() < 0.4;
    if (band) {
      const a = rnd() * Math.PI * 2;
      const spread = (rnd() + rnd() + rnd() + rnd() - 2) * 0.2;
      x = Math.cos(a);
      z = Math.sin(a);
      y = spread;
      const tilt = 0.55;
      const ny = y * Math.cos(tilt) - z * Math.sin(tilt);
      const nz = y * Math.sin(tilt) + z * Math.cos(tilt);
      y = ny;
      z = nz;
    } else {
      const u = rnd() * 2 - 1;
      const t = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      x = r * Math.cos(t);
      y = u;
      z = r * Math.sin(t);
    }
    const l = Math.hypot(x, y, z) || 1;
    pos[i * 3] = (x / l) * STAR_RADIUS;
    pos[i * 3 + 1] = (y / l) * STAR_RADIUS;
    pos[i * 3 + 2] = (z / l) * STAR_RADIUS;
    const mag = Math.pow(rnd(), 4.2); // few bright, many faint
    const hero = mag > 0.9 && rnd() < 0.55 ? 1 : 0;
    dat[i * 4] = 1.0 + mag * 3.4 + (hero ? 3.2 : 0);
    dat[i * 4 + 1] = rnd() * 100;
    dat[i * 4 + 2] = (0.22 + mag * 1.1) * (band ? 0.7 : 1);
    dat[i * 4 + 3] = hero;
    tmp[i] = rnd();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aData", new THREE.BufferAttribute(dat, 4));
  geo.setAttribute("aTemp", new THREE.BufferAttribute(tmp, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uTime: { value: 0 }, uVis: { value: 1 }, uPx: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 aData;
      attribute float aTemp;
      uniform float uTime, uPx;
      varying float vB;
      varying vec3 vTint;
      varying float vHero;
      void main(){
        float ph = aData.y;
        float tw = 0.78 + 0.16 * sin(uTime * (1.1 + fract(ph * 0.37) * 2.2) + ph * 7.0)
                        + 0.06 * sin(uTime * 5.3 + ph * 13.0);
        float size = aData.x * uPx;
        // sub-pixel stars: keep energy constant by dimming instead of shrinking
        float k = clamp(size / 1.6, 0.35, 1.0);
        vB = aData.z * tw * k * k;
        size = max(size, 1.6 * uPx);
        // colour temperature: blue-white -> white -> yellow -> orange
        vec3 cold = vec3(0.66, 0.78, 1.0);
        vec3 mid = vec3(1.0, 0.97, 0.92);
        vec3 warm = vec3(1.0, 0.76, 0.52);
        float t = aTemp;
        vTint = t < 0.55 ? mix(cold, mid, t / 0.55) : mix(mid, warm, (t - 0.55) / 0.45);
        vHero = aData.w;
        gl_PointSize = size * (1.0 + aData.w * 3.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uVis;
      varying float vB;
      varying vec3 vTint;
      varying float vHero;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        float core = exp(-d * d * 60.0 * (1.0 + vHero * 1.5));
        float halo = exp(-d * 7.0) * 0.12;
        float spike = vHero * (exp(-abs(c.x) * 70.0) * exp(-abs(c.y) * 9.0) + exp(-abs(c.y) * 70.0) * exp(-abs(c.x) * 9.0)) * 0.5;
        float a = core + halo * smoothstep(0.5, 0.0, d) + spike;
        gl_FragColor = vec4(vTint * vB * a * uVis * 1.5, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = -900;
  group.add(points);
  return {
    points,
    mat,
    dispose() {
      group.remove(points);
      geo.dispose();
      mat.dispose();
    },
  };
}

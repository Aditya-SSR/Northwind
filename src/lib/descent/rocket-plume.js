import * as THREE from "three";

/**
 * Additive volumetric-ish exhaust plume: nested open shells with a
 * view-dependent soft edge, scrolling noise, and shock diamonds.
 * Each plume extends toward -Z from its origin (the nozzle exit).
 */

const vert = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying float vA;
varying vec3 vP;
void main(){
  vA = uv.y;                       // 0 at nozzle, 1 at tail
  vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const frag = /* glsl */ `
uniform float uTime;
uniform float uThrust;
uniform float uCore;      // 1 = hot core shell, 0 = outer glow shell
uniform float uLen;
uniform vec3 uHot;
uniform vec3 uMid;
uniform vec3 uCool;
uniform float uSeed;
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
  float soft = pow(ndv, mix(1.2, 2.4, uCore));        // soft silhouette edge
  float a = vA;
  // turbulence travelling down the plume
  vec3 q = vec3(vP.x, vP.y, vP.z) * vec3(9.0, 9.0, 2.2);
  q.z += uTime * -7.0 * (0.6 + uThrust) + uSeed * 17.0;
  float n = vn(q) * 0.6 + vn(q * 2.3 + 4.0) * 0.4;
  float fade = pow(1.0 - a, mix(1.4, 2.2, uCore));
  float head = smoothstep(0.0, 0.025, a);                // avoid hard lip at the nozzle
  // shock diamonds: bright, tapering beads along the core
  float dia = pow(0.5 + 0.5 * cos(a * uLen * 3.1 * 6.2831853 / 5.0 + 0.6), 7.0);
  dia *= smoothstep(0.02, 0.12, a) * (1.0 - smoothstep(0.35, 0.8, a));
  float heat = clamp(1.0 - a * 1.25 + (n - 0.5) * 0.45, 0.0, 1.0);
  vec3 col = mix(uCool, uMid, smoothstep(0.0, 0.5, heat));
  col = mix(col, uHot, smoothstep(0.5, 1.0, heat) * (0.5 + 0.5 * uCore));
  float I = fade * soft * head * (0.55 + 0.9 * n);
  I += uCore * dia * soft * 1.4;
  col *= 1.0 + uCore * dia * 1.5;
  gl_FragColor = vec4(col * I * uThrust * mix(0.3, 0.55, uCore), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function shellGeometry(r0, length, widen, taper, segs = 40) {
  const pts = [];
  const uvs = [];
  const n = 36;
  for (let i = 0; i <= n; i++) {
    const a = i / n;
    const r = r0 * (1 + widen * Math.pow(a, 0.55)) * (1 - taper * Math.pow(a, 2.0));
    pts.push(new THREE.Vector2(Math.max(r, 0.0001), -a * length));
    uvs.push(a);
  }
  const geo = new THREE.LatheGeometry(pts, segs);
  // LatheGeometry uv.y = i/n along the profile == our "a"
  geo.rotateX(Math.PI / 2); // lathe -Y (down the plume) -> -Z? rotateX(+90): y->z, so -y -> -z
  return geo;
}

export function createPlume({ radius = 0.15, length = 4.5, seed = 0 } = {}) {
  const group = new THREE.Group();
  const mats = [];
  const make = (r, len, widen, taper, core, hot, mid, cool) => {
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uTime: { value: 0 },
        uThrust: { value: 0 },
        uCore: { value: core },
        uLen: { value: len },
        uHot: { value: new THREE.Color(...hot) },
        uMid: { value: new THREE.Color(...mid) },
        uCool: { value: new THREE.Color(...cool) },
        uSeed: { value: seed },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    mats.push(mat);
    const mesh = new THREE.Mesh(shellGeometry(r, len, widen, taper), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    group.add(mesh);
    return mesh;
  };
  const outer = make(radius * 1.0, length, 0.5, 0.92, 0, [1.0, 0.55, 0.2], [1.0, 0.3, 0.03], [0.4, 0.06, 0.0]);
  const core = make(radius * 0.42, length * 0.6, 0.25, 0.9, 1, [1.0, 0.82, 0.55], [1.0, 0.5, 0.15], [1.0, 0.3, 0.05]);

  // hot glow disc right at the exit
  const glowMat = new THREE.SpriteMaterial({
    color: new THREE.Color(1.0, 0.45, 0.1),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    opacity: 0,
    map: (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, "rgba(255,255,255,1)");
      grd.addColorStop(0.35, "rgba(255,255,255,0.35)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })(),
  });
  const glow = new THREE.Sprite(glowMat);
  glow.scale.setScalar(radius * 5);
  glow.position.z = -radius * 0.6;
  group.add(glow);

  let thrust = 0;
  const apply = () => {
    group.visible = thrust > 0.005;
    const k = THREE.MathUtils.clamp(thrust, 0, 1);
    mats.forEach((m) => (m.uniforms.uThrust.value = k));
    const len = 0.25 + 0.75 * k;
    outer.scale.set(0.7 + 0.3 * k, 0.7 + 0.3 * k, len);
    core.scale.set(0.7 + 0.3 * k, 0.7 + 0.3 * k, len);
    glowMat.opacity = Math.min(1, k * 1.2) * 0.45;
  };
  apply();

  return {
    group,
    setThrust(p) {
      thrust = p;
      apply();
    },
    update(t) {
      mats.forEach((m) => (m.uniforms.uTime.value = t));
    },
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
      mats.forEach((m) => m.dispose());
      glowMat.map.dispose();
      glowMat.dispose();
    },
  };
}
